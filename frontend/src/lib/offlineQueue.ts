/**
 * Ruang Temu POS — IndexedDB Offline Queue & Snapshot Cache Engine
 * Menyediakan kapabilitas offline-first untuk operasional kasir & pemantauan owner:
 * 1. Menyimpan antrean transaksi order + operasi shift (Buka Shift / Kas / Tutup Shift) saat VPS offline.
 * 2. Meng-cache snapshot GET API (produk, kategori, laporan, transaksi, pengaturan, shift) ke IndexedDB.
 * 3. Sinkronisasi FIFO terurut & idempoten otomatis saat server VPS online kembali.
 */

export interface OfflineOrderRecord {
  id: string; // e.g. OFFLINE-1795712345678-abcd (sekaligus clientOfflineId)
  orderNumber: string; // e.g. RT-OFF-123456
  payload: any; // Full directCheckout payload
  receiptData: any; // Pre-calculated receipt data for instant printing
  status: 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED';
  createdAt: string;
  syncedAt?: string | null;
  serverOrderId?: string | null;
  errorMessage?: string | null;
  retryCount: number;
}

export type OfflineShiftOpType = 'OPEN_SHIFT' | 'CASH_MOVEMENT' | 'CLOSE_SHIFT';

export interface OfflineShiftOpRecord {
  id: string; // e.g. OFFLINE-OP-1795712345678-abcd
  type: OfflineShiftOpType;
  userId: string;
  localShiftId: string; // UUID server atau OFFLINE-SHIFT-...
  payload: any;
  status: 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED';
  createdAt: string;
  syncedAt?: string | null;
  errorMessage?: string | null;
  retryCount: number;
}

export interface ApiSnapshotEntry<T = any> {
  key: string;
  data: T;
  cachedAt: string;
}

const DB_NAME = 'ruang_temu_pos_offline';
const DB_VERSION = 2;
const STORE_ORDERS = 'offline_orders';
const STORE_CACHE = 'catalog_cache';
const STORE_SHIFT_OPS = 'offline_shift_ops';
const STORE_SNAPSHOTS = 'api_snapshots';

const FALLBACK_ORDERS_KEY = 'ruang_temu_offline_orders_fallback';
const FALLBACK_SHIFT_OPS_KEY = 'ruang_temu_offline_shift_ops_fallback';
const SHIFT_ID_MAP_KEY = 'ruang_temu_offline_shift_map_v1';
const LAST_SYNC_SNAPSHOT_KEY = 'ruang_temu_last_snapshot_at_v1';
const OFFLINE_AUTH_KEY = 'ruang_temu_offline_auth_v1';

/**
 * Menentukan apakah error berasal dari jaringan/VPS mati (bukan error bisnis 400/401/403/404/409).
 */
export function isNetworkOrServerDownError(err: any): boolean {
  if (!err) return false;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (err.isNetworkError === true) return true;
  if (err.name === 'AbortError' || err.name === 'TypeError') return true;
  const status = Number(err.statusCode);
  if (status === 0 || status === 502 || status === 503 || status === 504) return true;
  if (status === 500 && !err.data?.message) return true;
  const msg = String(err.message || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('timeout') ||
    msg.includes('aborted') ||
    msg.includes('tidak dapat terhubung ke server')
  );
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function getDB(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = (e) => {
        const db = (e.target as IDBOpenDBRequest).result;

        if (!db.objectStoreNames.contains(STORE_ORDERS)) {
          const orderStore = db.createObjectStore(STORE_ORDERS, { keyPath: 'id' });
          orderStore.createIndex('status', 'status', { unique: false });
          orderStore.createIndex('createdAt', 'createdAt', { unique: false });
        }

        if (!db.objectStoreNames.contains(STORE_CACHE)) {
          db.createObjectStore(STORE_CACHE, { keyPath: 'key' });
        }

        if (!db.objectStoreNames.contains(STORE_SHIFT_OPS)) {
          const shiftStore = db.createObjectStore(STORE_SHIFT_OPS, { keyPath: 'id' });
          shiftStore.createIndex('status', 'status', { unique: false });
          shiftStore.createIndex('createdAt', 'createdAt', { unique: false });
        }

        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'key' });
        }
      };

      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        console.warn('[IndexedDB] Gagal membuka database offline, menggunakan fallback localStorage:', req.error);
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

export function getOfflineShiftIdMap(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(SHIFT_ID_MAP_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function setOfflineShiftIdMapping(localShiftId: string, serverShiftId: string): void {
  if (typeof window === 'undefined' || !localShiftId || !serverShiftId) return;
  try {
    const map = getOfflineShiftIdMap();
    map[localShiftId] = serverShiftId;
    localStorage.setItem(SHIFT_ID_MAP_KEY, JSON.stringify(map));
  } catch {}
}

export function resolveMappedShiftId(shiftId?: string | null): string | undefined {
  if (!shiftId) return undefined;
  if (!shiftId.startsWith('OFFLINE-SHIFT-')) return shiftId;
  const map = getOfflineShiftIdMap();
  return map[shiftId];
}

function readFallbackList<T>(storageKey: string): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(storageKey) || '[]';
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeFallbackList<T>(storageKey: string, list: T[]): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(storageKey, JSON.stringify(list));
}

/**
 * Menyimpan transaksi offline baru ke antrean IndexedDB
 */
export async function saveOfflineOrder(
  payload: any,
  receiptData: any,
  idempotencyId?: string
): Promise<OfflineOrderRecord> {
  const db = await getDB();
  const timestamp = Date.now();
  const randomSuffix = Math.random().toString(36).substring(2, 6).toUpperCase();
  const id = idempotencyId || `OFFLINE-${timestamp}-${randomSuffix}`;
  const orderNumber = `RT-OFF-${timestamp.toString().slice(-6)}`;

  const enrichedPayload = {
    ...payload,
    clientOfflineId: id,
    notes: payload.notes
      ? `[OFFLINE SYNC] ${payload.notes}`
      : `[OFFLINE SYNC #${orderNumber}]`,
  };

  const record: OfflineOrderRecord = {
    id,
    orderNumber,
    payload: enrichedPayload,
    receiptData: {
      ...receiptData,
      orderNumber,
      isOffline: true,
      offlineStoredAt: new Date().toISOString(),
    },
    status: 'PENDING',
    createdAt: new Date().toISOString(),
    retryCount: 0,
  };

  if (!db) {
    try {
      const existing = readFallbackList<OfflineOrderRecord>(FALLBACK_ORDERS_KEY);
      existing.push(record);
      writeFallbackList(FALLBACK_ORDERS_KEY, existing);
    } catch (e) {
      console.error('LocalStorage fallback error:', e);
      throw new Error('Transaksi belum tersimpan di perangkat. Periksa ruang penyimpanan.');
    }
    return record;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_ORDERS], 'readwrite');
    const store = tx.objectStore(STORE_ORDERS);
    const req = store.add(record);

    tx.oncomplete = () => resolve(record);
    tx.onabort = () => reject(tx.error ?? new Error('Penyimpanan transaksi offline dibatalkan.'));
    req.onerror = () => {
      console.error('[IndexedDB] Gagal menyimpan pesanan offline:', req.error);
      reject(req.error);
    };
  });
}

/**
 * Mengambil seluruh pesanan offline yang belum berhasil disinkronkan ke server (PENDING atau FAILED)
 */
export async function getPendingOfflineOrders(): Promise<OfflineOrderRecord[]> {
  const all = await getAllOfflineOrders();
  const pending = all.filter((o) => o.status === 'PENDING' || o.status === 'FAILED');
  pending.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  return pending;
}

export async function getPendingOfflineCount(): Promise<number> {
  const pending = await getPendingOfflineOrders();
  return pending.length;
}

/**
 * Memperbarui status pesanan offline
 */
export async function updateOfflineOrderStatus(
  id: string,
  status: 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED',
  errorMessage?: string | null,
  serverOrderId?: string | null
): Promise<void> {
  const db = await getDB();
  if (!db) {
    const list = readFallbackList<OfflineOrderRecord>(FALLBACK_ORDERS_KEY);
    const next = list.map((record) => {
      if (record.id !== id) return record;
      return {
        ...record,
        status,
        retryCount: (record.retryCount || 0) + 1,
        syncedAt: status === 'SYNCED' ? new Date().toISOString() : record.syncedAt,
        serverOrderId: status === 'SYNCED' ? serverOrderId || null : record.serverOrderId,
        errorMessage: status === 'SYNCED' ? null : status === 'FAILED' ? errorMessage || 'Gagal sinkronisasi' : record.errorMessage,
      };
    });
    writeFallbackList(FALLBACK_ORDERS_KEY, next);
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_ORDERS], 'readwrite');
    const store = tx.objectStore(STORE_ORDERS);
    const getReq = store.get(id);

    getReq.onsuccess = () => {
      const record: OfflineOrderRecord = getReq.result;
      if (!record) {
        resolve();
        return;
      }

      record.status = status;
      record.retryCount = (record.retryCount || 0) + 1;
      if (status === 'SYNCED') {
        record.syncedAt = new Date().toISOString();
        record.serverOrderId = serverOrderId || null;
        record.errorMessage = null;
      }
      if (status === 'FAILED') {
        record.errorMessage = errorMessage || 'Gagal sinkronisasi';
      }

      const putReq = store.put(record);
      putReq.onsuccess = () => resolve();
      putReq.onerror = () => reject(putReq.error);
    };

    getReq.onerror = () => reject(getReq.error);
  });
}

export async function markOfflineOrderPrintedLocally(id: string): Promise<void> {
  const db = await getDB();
  if (!db) {
    const list = readFallbackList<OfflineOrderRecord>(FALLBACK_ORDERS_KEY);
    writeFallbackList(
      FALLBACK_ORDERS_KEY,
      list.map((r) =>
        r.id === id ? { ...r, payload: { ...r.payload, suppressPrint: true } } : r
      )
    );
    return;
  }

  return new Promise((resolve) => {
    const tx = db.transaction([STORE_ORDERS], 'readwrite');
    const store = tx.objectStore(STORE_ORDERS);
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const record: OfflineOrderRecord = getReq.result;
      if (!record) {
        resolve();
        return;
      }
      record.payload = { ...record.payload, suppressPrint: true };
      const putReq = store.put(record);
      putReq.onsuccess = () => resolve();
      putReq.onerror = () => resolve();
    };
    getReq.onerror = () => resolve();
  });
}

export async function deleteOfflineOrder(id: string): Promise<void> {
  const db = await getDB();
  if (!db) {
    const list = readFallbackList<OfflineOrderRecord>(FALLBACK_ORDERS_KEY);
    writeFallbackList(
      FALLBACK_ORDERS_KEY,
      list.filter((r) => r.id !== id)
    );
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_ORDERS], 'readwrite');
    const store = tx.objectStore(STORE_ORDERS);
    const req = store.delete(id);

    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function clearSyncedOfflineOrders(): Promise<void> {
  const db = await getDB();
  if (!db) {
    const list = readFallbackList<OfflineOrderRecord>(FALLBACK_ORDERS_KEY);
    writeFallbackList(
      FALLBACK_ORDERS_KEY,
      list.filter((r) => r.status !== 'SYNCED')
    );
    return;
  }

  return new Promise((resolve) => {
    const tx = db.transaction([STORE_ORDERS], 'readwrite');
    const store = tx.objectStore(STORE_ORDERS);
    const req = store.getAll();

    req.onsuccess = () => {
      const all: OfflineOrderRecord[] = req.result || [];
      all.forEach((record) => {
        if (record.status === 'SYNCED') {
          store.delete(record.id);
        }
      });
      resolve();
    };

    req.onerror = () => resolve();
  });
}

export async function cacheCatalogData(key: string, data: any): Promise<void> {
  const db = await getDB();
  if (!db) {
    try {
      localStorage.setItem(`ruang_temu_cache_${key}`, JSON.stringify(data));
    } catch {}
    return;
  }

  return new Promise((resolve) => {
    const tx = db.transaction([STORE_CACHE], 'readwrite');
    const store = tx.objectStore(STORE_CACHE);
    const req = store.put({ key, data, cachedAt: new Date().toISOString() });

    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
  });
}

export async function getCachedCatalogData<T>(key: string): Promise<T | null> {
  const db = await getDB();
  if (!db) {
    try {
      const str = localStorage.getItem(`ruang_temu_cache_${key}`);
      return str ? JSON.parse(str) : null;
    } catch {
      return null;
    }
  }

  return new Promise((resolve) => {
    const tx = db.transaction([STORE_CACHE], 'readonly');
    const store = tx.objectStore(STORE_CACHE);
    const req = store.get(key);

    req.onsuccess = () => {
      if (req.result && req.result.data !== undefined) {
        resolve(req.result.data as T);
      } else {
        resolve(null);
      }
    };

    req.onerror = () => resolve(null);
  });
}

/**
 * Snapshot cache untuk seluruh endpoint GET (Dashboard Owner, Transaksi, Stok, Menu, Pelanggan, dll.)
 */
export async function saveApiSnapshot(key: string, data: any): Promise<void> {
  const cachedAt = new Date().toISOString();
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(LAST_SYNC_SNAPSHOT_KEY, cachedAt);
    } catch {}
  }

  const db = await getDB();
  if (!db) {
    try {
      localStorage.setItem(`ruang_temu_snap_${key}`, JSON.stringify({ key, data, cachedAt }));
    } catch {}
    return;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_SNAPSHOTS], 'readwrite');
      const store = tx.objectStore(STORE_SNAPSHOTS);
      const req = store.put({ key, data, cachedAt });
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getApiSnapshot<T = any>(key: string): Promise<ApiSnapshotEntry<T> | null> {
  const db = await getDB();
  if (!db) {
    try {
      const raw = localStorage.getItem(`ruang_temu_snap_${key}`);
      return raw ? (JSON.parse(raw) as ApiSnapshotEntry<T>) : null;
    } catch {
      return null;
    }
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_SNAPSHOTS], 'readonly');
      const store = tx.objectStore(STORE_SNAPSHOTS);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as ApiSnapshotEntry<T>) || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function getLastSnapshotTimestamp(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(LAST_SYNC_SNAPSHOT_KEY);
  } catch {
    return null;
  }
}

export async function getAllOfflineOrders(): Promise<OfflineOrderRecord[]> {
  const db = await getDB();
  if (!db) {
    const all = readFallbackList<OfflineOrderRecord>(FALLBACK_ORDERS_KEY);
    all.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return all;
  }

  return new Promise((resolve) => {
    const tx = db.transaction([STORE_ORDERS], 'readonly');
    const store = tx.objectStore(STORE_ORDERS);
    const req = store.getAll();

    req.onsuccess = () => {
      const all: OfflineOrderRecord[] = req.result || [];
      all.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      resolve(all);
    };

    req.onerror = () => resolve([]);
  });
}

/**
 * Antrean Operasi Shift Offline (OPEN_SHIFT, CASH_MOVEMENT, CLOSE_SHIFT)
 */
export async function enqueueOfflineShiftOp(opts: {
  type: OfflineShiftOpType;
  userId: string;
  localShiftId: string;
  payload: any;
  id?: string;
}): Promise<OfflineShiftOpRecord> {
  const db = await getDB();
  const ts = Date.now();
  const rnd = Math.random().toString(36).substring(2, 6).toUpperCase();
  const id = opts.id || `OFFLINE-OP-${ts}-${rnd}`;
  const record: OfflineShiftOpRecord = {
    id,
    type: opts.type,
    userId: opts.userId,
    localShiftId: opts.localShiftId,
    payload: { ...opts.payload, clientOfflineId: id },
    status: 'PENDING',
    createdAt: new Date().toISOString(),
    retryCount: 0,
  };

  if (!db) {
    const list = readFallbackList<OfflineShiftOpRecord>(FALLBACK_SHIFT_OPS_KEY);
    list.push(record);
    writeFallbackList(FALLBACK_SHIFT_OPS_KEY, list);
    return record;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_SHIFT_OPS], 'readwrite');
    const store = tx.objectStore(STORE_SHIFT_OPS);
    const req = store.add(record);
    tx.oncomplete = () => resolve(record);
    tx.onabort = () => reject(tx.error ?? new Error('Gagal menyimpan operasi shift offline.'));
    req.onerror = () => reject(req.error);
  });
}

export async function getAllOfflineShiftOps(): Promise<OfflineShiftOpRecord[]> {
  const db = await getDB();
  if (!db) {
    const all = readFallbackList<OfflineShiftOpRecord>(FALLBACK_SHIFT_OPS_KEY);
    all.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    return all;
  }

  return new Promise((resolve) => {
    const tx = db.transaction([STORE_SHIFT_OPS], 'readonly');
    const store = tx.objectStore(STORE_SHIFT_OPS);
    const req = store.getAll();
    req.onsuccess = () => {
      const all: OfflineShiftOpRecord[] = req.result || [];
      all.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      resolve(all);
    };
    req.onerror = () => resolve([]);
  });
}

export async function getPendingOfflineShiftOps(): Promise<OfflineShiftOpRecord[]> {
  const all = await getAllOfflineShiftOps();
  return all.filter((o) => o.status === 'PENDING' || o.status === 'FAILED');
}

async function updateOfflineShiftOpStatus(
  id: string,
  status: 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED',
  errorMessage?: string | null
): Promise<void> {
  const db = await getDB();
  if (!db) {
    const list = readFallbackList<OfflineShiftOpRecord>(FALLBACK_SHIFT_OPS_KEY);
    writeFallbackList(
      FALLBACK_SHIFT_OPS_KEY,
      list.map((op) =>
        op.id === id
          ? {
              ...op,
              status,
              retryCount: (op.retryCount || 0) + 1,
              syncedAt: status === 'SYNCED' ? new Date().toISOString() : op.syncedAt,
              errorMessage: status === 'SYNCED' ? null : errorMessage || op.errorMessage,
            }
          : op
      )
    );
    return;
  }

  return new Promise((resolve) => {
    const tx = db.transaction([STORE_SHIFT_OPS], 'readwrite');
    const store = tx.objectStore(STORE_SHIFT_OPS);
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const op: OfflineShiftOpRecord = getReq.result;
      if (!op) {
        resolve();
        return;
      }
      op.status = status;
      op.retryCount = (op.retryCount || 0) + 1;
      if (status === 'SYNCED') {
        op.syncedAt = new Date().toISOString();
        op.errorMessage = null;
      } else if (status === 'FAILED') {
        op.errorMessage = errorMessage || 'Gagal sinkronisasi operasi shift';
      }
      const putReq = store.put(op);
      putReq.onsuccess = () => resolve();
      putReq.onerror = () => resolve();
    };
    getReq.onerror = () => resolve();
  });
}

export async function clearSyncedOfflineShiftOps(): Promise<void> {
  const db = await getDB();
  if (!db) {
    const list = readFallbackList<OfflineShiftOpRecord>(FALLBACK_SHIFT_OPS_KEY);
    writeFallbackList(
      FALLBACK_SHIFT_OPS_KEY,
      list.filter((op) => op.status !== 'SYNCED')
    );
    return;
  }

  return new Promise((resolve) => {
    const tx = db.transaction([STORE_SHIFT_OPS], 'readwrite');
    const store = tx.objectStore(STORE_SHIFT_OPS);
    const req = store.getAll();
    req.onsuccess = () => {
      const all: OfflineShiftOpRecord[] = req.result || [];
      all.forEach((op) => {
        if (op.status === 'SYNCED') store.delete(op.id);
      });
      resolve();
    };
    req.onerror = () => resolve();
  });
}

function prepareOrderPayloadForSync(rawPayload: any, orderId: string): any {
  const payload = { ...rawPayload, clientOfflineId: rawPayload.clientOfflineId || orderId };
  if (typeof payload.shiftId === 'string' && payload.shiftId.startsWith('OFFLINE-SHIFT-')) {
    const mapped = resolveMappedShiftId(payload.shiftId);
    if (mapped) {
      payload.shiftId = mapped;
    } else {
      // Biarkan backend resolve ke shift aktif kasir saat ini via req.user.id
      delete payload.shiftId;
    }
  }
  return payload;
}

export async function retryOfflineOrder(
  id: string,
  checkoutApi: (payload: any) => Promise<any>
): Promise<{ success: boolean; message: string }> {
  const all = await getAllOfflineOrders();
  const record = all.find((o) => o.id === id);
  if (!record) {
    return { success: false, message: 'Pesanan offline tidak ditemukan.' };
  }

  try {
    await updateOfflineOrderStatus(id, 'SYNCING');
    const payloadToSend = prepareOrderPayloadForSync(record.payload, record.id);
    const res = await checkoutApi(payloadToSend);
    if (res && (res.success || res.data)) {
      const serverOrderId = res.data?.order?.id || res.data?.id;
      await updateOfflineOrderStatus(id, 'SYNCED', null, serverOrderId);
      return { success: true, message: `Pesanan ${record.orderNumber} berhasil disinkronkan ke server!` };
    } else {
      const msg = res?.message || 'Gagal sinkronisasi ke server.';
      await updateOfflineOrderStatus(id, 'FAILED', msg);
      return { success: false, message: msg };
    }
  } catch (err: any) {
    const msg = err.message || 'Koneksi terputus saat mencoba sinkronisasi.';
    await updateOfflineOrderStatus(id, 'FAILED', msg);
    return { success: false, message: msg };
  }
}

export async function removePromoAndRetryOfflineOrder(
  id: string,
  checkoutApi: (payload: any) => Promise<any>
): Promise<{ success: boolean; message: string }> {
  const all = await getAllOfflineOrders();
  const record = all.find((o) => o.id === id);
  if (!record) {
    return { success: false, message: 'Pesanan offline tidak ditemukan.' };
  }

  const cleanedPayload = {
    ...record.payload,
    promoId: null,
    promoCode: null,
    discountAmount: 0,
    notes: `${record.payload.notes || ''} [Resolusi Manual: Promo Dihapus]`.trim(),
  };

  const db = await getDB();
  if (!db) {
    const list = readFallbackList<OfflineOrderRecord>(FALLBACK_ORDERS_KEY);
    writeFallbackList(
      FALLBACK_ORDERS_KEY,
      list.map((r) => (r.id === id ? { ...r, payload: cleanedPayload } : r))
    );
  } else {
    record.payload = cleanedPayload;
    await new Promise<void>((resolve) => {
      const tx = db.transaction([STORE_ORDERS], 'readwrite');
      tx.objectStore(STORE_ORDERS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  try {
    await updateOfflineOrderStatus(id, 'SYNCING');
    const res = await checkoutApi(prepareOrderPayloadForSync(cleanedPayload, record.id));
    if (res && (res.success || res.data)) {
      const serverOrderId = res.data?.order?.id || res.data?.id;
      await updateOfflineOrderStatus(id, 'SYNCED', null, serverOrderId);
      return { success: true, message: `Pesanan ${record.orderNumber} berhasil disinkronkan tanpa promo!` };
    } else {
      const msg = res?.message || 'Gagal sinkronisasi ke server.';
      await updateOfflineOrderStatus(id, 'FAILED', msg);
      return { success: false, message: msg };
    }
  } catch (err: any) {
    const msg = err.message || 'Koneksi terputus saat sinkronisasi.';
    await updateOfflineOrderStatus(id, 'FAILED', msg);
    return { success: false, message: msg };
  }
}

export interface SyncShiftCallbacks {
  openShiftApi: (payload: any) => Promise<any>;
  recordCashMovementApi: (payload: any) => Promise<any>;
  closeShiftApi: (payload: any) => Promise<any>;
  getCurrentShiftApi?: () => Promise<any>;
}

/**
 * Sinkronisasi penuh terurut (FIFO):
 * 1. OPEN_SHIFT -> mapping localShiftId ke UUID server
 * 2. PENDING Offline Orders (substitusi shiftId + clientOfflineId idempoten)
 * 3. CASH_MOVEMENT -> CLOSE_SHIFT
 */
export async function syncAllOfflineActions(
  checkoutApi: (payload: any) => Promise<any>,
  shiftCallbacks?: SyncShiftCallbacks
): Promise<{ syncedCount: number; failedCount: number; errors: string[] }> {
  let syncedCount = 0;
  let failedCount = 0;
  const errors: string[] = [];

  const pendingShiftOps = await getPendingOfflineShiftOps();

  // Fase 1: OPEN_SHIFT ops terlebih dahulu
  if (shiftCallbacks) {
    for (const op of pendingShiftOps.filter((o) => o.type === 'OPEN_SHIFT')) {
      try {
        await updateOfflineShiftOpStatus(op.id, 'SYNCING');
        const res = await shiftCallbacks.openShiftApi({ ...op.payload, clientOfflineId: op.id });
        if (res?.success && res?.data?.id) {
          setOfflineShiftIdMapping(op.localShiftId, res.data.id);
          await updateOfflineShiftOpStatus(op.id, 'SYNCED');
          syncedCount++;
        } else if (res?.message?.toLowerCase().includes('sudah memiliki sif')) {
          // Kasir sudah punya shift terbuka di server -> ikat ke shift terbuka tsb
          const cur = await shiftCallbacks.getCurrentShiftApi?.().catch(() => null);
          if (cur?.data?.shift?.id) {
            setOfflineShiftIdMapping(op.localShiftId, cur.data.shift.id);
            await updateOfflineShiftOpStatus(op.id, 'SYNCED');
            syncedCount++;
          } else {
            await updateOfflineShiftOpStatus(op.id, 'FAILED', res?.message || 'Gagal sinkron buka shift.');
            failedCount++;
            errors.push(`Buka Shift: ${res?.message}`);
          }
        } else {
          await updateOfflineShiftOpStatus(op.id, 'FAILED', res?.message || 'Gagal sinkron buka shift.');
          failedCount++;
          errors.push(`Buka Shift: ${res?.message || 'Gagal'}`);
        }
      } catch (err: any) {
        if (err?.statusCode === 409 && shiftCallbacks.getCurrentShiftApi) {
          const cur = await shiftCallbacks.getCurrentShiftApi().catch(() => null);
          if (cur?.data?.shift?.id) {
            setOfflineShiftIdMapping(op.localShiftId, cur.data.shift.id);
            await updateOfflineShiftOpStatus(op.id, 'SYNCED');
            syncedCount++;
            continue;
          }
        }
        const msg = err.message || 'Gagal sinkron buka shift.';
        await updateOfflineShiftOpStatus(op.id, 'FAILED', msg);
        failedCount++;
        errors.push(`Buka Shift: ${msg}`);
      }
    }
  }

  // Fase 2: Offline Orders FIFO
  const pendingOrders = await getPendingOfflineOrders();
  for (const order of pendingOrders) {
    try {
      await updateOfflineOrderStatus(order.id, 'SYNCING');
      const payloadToSend = prepareOrderPayloadForSync(order.payload, order.id);
      const res = await checkoutApi(payloadToSend);

      if (res && (res.success || res.data)) {
        const serverOrderId = res.data?.order?.id || res.data?.id;
        await updateOfflineOrderStatus(order.id, 'SYNCED', null, serverOrderId);
        syncedCount++;
      } else {
        const msg = res?.message || 'Gagal sinkronisasi ke server';
        await updateOfflineOrderStatus(order.id, 'FAILED', msg);
        failedCount++;
        errors.push(`${order.orderNumber}: ${msg}`);
      }
    } catch (err: any) {
      const msg = err.message || 'Koneksi terputus saat mencoba sinkronisasi';
      await updateOfflineOrderStatus(order.id, 'FAILED', msg);
      failedCount++;
      errors.push(`${order.orderNumber}: ${msg}`);
    }
  }

  // Fase 3: CASH_MOVEMENT lalu CLOSE_SHIFT
  if (shiftCallbacks) {
    for (const op of pendingShiftOps.filter((o) => o.type === 'CASH_MOVEMENT')) {
      try {
        await updateOfflineShiftOpStatus(op.id, 'SYNCING');
        const mappedShiftId = resolveMappedShiftId(op.payload.shiftId || op.localShiftId) || op.payload.shiftId;
        const res = await shiftCallbacks.recordCashMovementApi({
          ...op.payload,
          shiftId: mappedShiftId,
          clientOfflineId: op.id,
        });
        if (res?.success) {
          await updateOfflineShiftOpStatus(op.id, 'SYNCED');
          syncedCount++;
        } else {
          await updateOfflineShiftOpStatus(op.id, 'FAILED', res?.message || 'Gagal sinkron mutasi kas.');
          failedCount++;
          errors.push(`Mutasi Kas: ${res?.message}`);
        }
      } catch (err: any) {
        const msg = err.message || 'Gagal sinkron mutasi kas.';
        await updateOfflineShiftOpStatus(op.id, 'FAILED', msg);
        failedCount++;
        errors.push(`Mutasi Kas: ${msg}`);
      }
    }

    for (const op of pendingShiftOps.filter((o) => o.type === 'CLOSE_SHIFT')) {
      try {
        await updateOfflineShiftOpStatus(op.id, 'SYNCING');
        const mappedShiftId = resolveMappedShiftId(op.payload.shiftId || op.localShiftId) || op.payload.shiftId;
        const res = await shiftCallbacks.closeShiftApi({
          ...op.payload,
          shiftId: mappedShiftId,
          clientOfflineId: op.id,
        });
        if (res?.success) {
          await updateOfflineShiftOpStatus(op.id, 'SYNCED');
          syncedCount++;
        } else {
          await updateOfflineShiftOpStatus(op.id, 'FAILED', res?.message || 'Gagal sinkron tutup shift.');
          failedCount++;
          errors.push(`Tutup Shift: ${res?.message}`);
        }
      } catch (err: any) {
        const msg = err.message || 'Gagal sinkron tutup shift.';
        await updateOfflineShiftOpStatus(op.id, 'FAILED', msg);
        failedCount++;
        errors.push(`Tutup Shift: ${msg}`);
      }
    }
  }

  if (syncedCount > 0) {
    await Promise.all([clearSyncedOfflineOrders(), clearSyncedOfflineShiftOps()]);
  }

  return { syncedCount, failedCount, errors };
}

export async function syncAllOfflineOrders(
  checkoutApi: (payload: any) => Promise<any>
): Promise<{ syncedCount: number; failedCount: number; errors: string[] }> {
  return syncAllOfflineActions(checkoutApi);
}

/**
 * Verifier Login Offline Berbasis Hash Salted SHA-256 (Tidak menyimpan password plaintext)
 */
async function sha256Hex(text: string): Promise<string> {
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const data = new TextEncoder().encode(text);
    const digest = await window.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback FNV-1a double-hash deterministic jika crypto.subtle tidak tersedia
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (c + i) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

interface OfflineAuthRecord {
  username: string;
  salt: string;
  digest: string;
  user: any;
  token: string;
  savedAt: string;
}

export async function saveOfflineAuthVerifier(opts: {
  username: string;
  password: string;
  user: any;
  token: string;
}): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const cleanUser = opts.username.trim().toLowerCase();
    const salt = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    const digest = await sha256Hex(`${salt}:${cleanUser}:${opts.password}`);

    const raw = localStorage.getItem(OFFLINE_AUTH_KEY);
    const store: Record<string, OfflineAuthRecord> = raw ? JSON.parse(raw) : {};
    store[cleanUser] = {
      username: cleanUser,
      salt,
      digest,
      user: opts.user,
      token: opts.token,
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(OFFLINE_AUTH_KEY, JSON.stringify(store));
  } catch (e) {
    console.warn('[OfflineAuth] Gagal menyimpan verifier offline:', e);
  }
}

export async function verifyOfflineAuthCredentials(
  username: string,
  password: string
): Promise<{ valid: true; user: any; token: string } | { valid: false }> {
  if (typeof window === 'undefined') return { valid: false };
  try {
    const cleanUser = username.trim().toLowerCase();
    const raw = localStorage.getItem(OFFLINE_AUTH_KEY);
    if (!raw) return { valid: false };
    const store: Record<string, OfflineAuthRecord> = JSON.parse(raw);
    const entry = store[cleanUser];
    if (!entry || !entry.salt || !entry.digest || !entry.user || !entry.token) {
      return { valid: false };
    }
    const check = await sha256Hex(`${entry.salt}:${cleanUser}:${password}`);
    if (check === entry.digest) {
      return { valid: true, user: entry.user, token: entry.token };
    }
    return { valid: false };
  } catch {
    return { valid: false };
  }
}
