'use client';

import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import {
  OfflineOrderRecord,
  OfflineShiftOpRecord,
  getAllOfflineOrders,
  getAllOfflineShiftOps,
  syncAllOfflineActions,
  retryOfflineOrder,
  removePromoAndRetryOfflineOrder,
  deleteOfflineOrder,
  getLastSnapshotTimestamp,
} from '@/lib/offlineQueue';
import { api, resolveApiOrigin } from '@/lib/api';

interface OfflineSyncContextType {
  isOnline: boolean;
  pendingOfflineCount: number;
  pendingOrderCount: number;
  pendingShiftOpCount: number;
  failedCount: number;
  offlineOrders: OfflineOrderRecord[];
  offlineShiftOps: OfflineShiftOpRecord[];
  isSyncing: boolean;
  lastSyncTime: Date | null;
  lastSnapshotTime: string | null;
  triggerSync: () => Promise<{ syncedCount: number; failedCount: number }>;
  refreshPendingCount: () => Promise<number>;
  refreshOrders: () => Promise<void>;
  retryOrder: (id: string) => Promise<{ success: boolean; message: string }>;
  removePromoAndRetry: (id: string) => Promise<{ success: boolean; message: string }>;
  deleteOrder: (id: string) => Promise<void>;
}

const OfflineSyncContext = createContext<OfflineSyncContextType | undefined>(undefined);

export function OfflineSyncProvider({ children }: { children: React.ReactNode }) {
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [pendingOfflineCount, setPendingOfflineCount] = useState<number>(0);
  const [pendingOrderCount, setPendingOrderCount] = useState<number>(0);
  const [pendingShiftOpCount, setPendingShiftOpCount] = useState<number>(0);
  const [failedCount, setFailedCount] = useState<number>(0);
  const [offlineOrders, setOfflineOrders] = useState<OfflineOrderRecord[]>([]);
  const [offlineShiftOps, setOfflineShiftOps] = useState<OfflineShiftOpRecord[]>([]);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(null);
  const [lastSnapshotTime, setLastSnapshotTime] = useState<string | null>(null);

  const isSyncingRef = useRef<boolean>(false);
  const isOnlineRef = useRef<boolean>(true);

  const refreshOrders = useCallback(async (): Promise<void> => {
    try {
      const [orders, shiftOps] = await Promise.all([
        getAllOfflineOrders(),
        getAllOfflineShiftOps(),
      ]);
      setOfflineOrders(orders);
      setOfflineShiftOps(shiftOps);

      const pendingOrders = orders.filter((o) => o.status === 'PENDING' || o.status === 'FAILED');
      const pendingOps = shiftOps.filter((o) => o.status === 'PENDING' || o.status === 'FAILED');

      setPendingOrderCount(pendingOrders.length);
      setPendingShiftOpCount(pendingOps.length);
      setPendingOfflineCount(pendingOrders.length + pendingOps.length);
      setFailedCount(
        orders.filter((o) => o.status === 'FAILED').length +
          shiftOps.filter((o) => o.status === 'FAILED').length
      );
      setLastSnapshotTime(getLastSnapshotTimestamp());
    } catch {
      setOfflineOrders([]);
      setOfflineShiftOps([]);
    }
  }, []);

  const refreshPendingCount = useCallback(async (): Promise<number> => {
    try {
      await refreshOrders();
      const [orders, ops] = await Promise.all([
        getAllOfflineOrders(),
        getAllOfflineShiftOps(),
      ]);
      return (
        orders.filter((o) => o.status === 'PENDING' || o.status === 'FAILED').length +
        ops.filter((o) => o.status === 'PENDING' || o.status === 'FAILED').length
      );
    } catch {
      return 0;
    }
  }, [refreshOrders]);

  const triggerSync = useCallback(async (): Promise<{ syncedCount: number; failedCount: number }> => {
    if (isSyncingRef.current) {
      return { syncedCount: 0, failedCount: 0 };
    }

    try {
      isSyncingRef.current = true;
      setIsSyncing(true);

      const result = await syncAllOfflineActions(
        (payload) => api.orders.checkoutDirect(payload),
        {
          openShiftApi: (payload) => api.shifts.open(payload),
          recordCashMovementApi: (payload) => api.shifts.recordMovement(payload),
          closeShiftApi: (payload) => api.shifts.close(payload),
          getCurrentShiftApi: () => api.shifts.getCurrent(),
        }
      );

      await refreshOrders();
      setLastSyncTime(new Date());

      if (result.syncedCount > 0 && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('ruang-temu:sync-completed', { detail: result }));
      }

      return {
        syncedCount: result.syncedCount,
        failedCount: result.failedCount,
      };
    } catch (err) {
      console.error('[OfflineSync] Gagal menjalankan sinkronisasi:', err);
      return { syncedCount: 0, failedCount: 0 };
    } finally {
      isSyncingRef.current = false;
      setIsSyncing(false);
    }
  }, [refreshOrders]);

  const retryOrder = useCallback(async (id: string) => {
    const res = await retryOfflineOrder(id, (payload) => api.orders.checkoutDirect(payload));
    await refreshOrders();
    if (res.success && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ruang-temu:sync-completed', { detail: { syncedCount: 1 } }));
    }
    return res;
  }, [refreshOrders]);

  const removePromoAndRetry = useCallback(async (id: string) => {
    const res = await removePromoAndRetryOfflineOrder(id, (payload) => api.orders.checkoutDirect(payload));
    await refreshOrders();
    if (res.success && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ruang-temu:sync-completed', { detail: { syncedCount: 1 } }));
    }
    return res;
  }, [refreshOrders]);

  const deleteOrder = useCallback(async (id: string) => {
    await deleteOfflineOrder(id);
    await refreshOrders();
  }, [refreshOrders]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Register Service Worker hanya pada web origin (bukan Android WebView bundled asset handler)
    const isBundledApk = window.location.hostname === 'appassets.androidplatform.net';
    if ('serviceWorker' in navigator && !isBundledApk) {
      navigator.serviceWorker
        .register('/sw.js')
        .then((reg) => {
          console.log('[OfflineSync] Service Worker aktif:', reg.scope);
        })
        .catch((err) => {
          console.warn('[OfflineSync] Gagal mendaftarkan Service Worker:', err);
        });
    }

    const updateOnlineState = (nextOnline: boolean) => {
      const prev = isOnlineRef.current;
      isOnlineRef.current = nextOnline;
      setIsOnline(nextOnline);
      if (!prev && nextOnline) {
        setTimeout(() => {
          void triggerSync();
        }, 700);
      }
    };

    updateOnlineState(navigator.onLine);
    void refreshPendingCount();

    const handleOnline = () => updateOnlineState(true);
    const handleOffline = () => updateOnlineState(false);

    const handleServerStatusEvent = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (typeof detail?.online === 'boolean') {
        updateOnlineState(detail.online);
      }
    };

    const handleQueueUpdated = () => {
      void refreshOrders();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('ruang-temu:server-status', handleServerStatusEvent);
    window.addEventListener('ruang-temu:offline-queue-updated', handleQueueUpdated);

    const checkHealthHeartbeat = async () => {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4500);
        const origin = resolveApiOrigin();
        const healthUrl = origin ? `${origin}/health` : '/health';
        const res = await fetch(healthUrl, {
          method: 'GET',
          signal: controller.signal,
          cache: 'no-store',
        });
        clearTimeout(timeoutId);

        if (res.ok) {
          updateOnlineState(true);
        } else {
          updateOnlineState(false);
        }
      } catch {
        updateOnlineState(false);
      }
      void refreshOrders();
    };

    // Immediate startup health verification + periodic 15s heartbeat
    void checkHealthHeartbeat();
    const interval = setInterval(() => {
      void checkHealthHeartbeat();
    }, 15000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('ruang-temu:server-status', handleServerStatusEvent);
      window.removeEventListener('ruang-temu:offline-queue-updated', handleQueueUpdated);
      clearInterval(interval);
    };
  }, [triggerSync, refreshPendingCount, refreshOrders]);

  return (
    <OfflineSyncContext.Provider
      value={{
        isOnline,
        pendingOfflineCount,
        pendingOrderCount,
        pendingShiftOpCount,
        failedCount,
        offlineOrders,
        offlineShiftOps,
        isSyncing,
        lastSyncTime,
        lastSnapshotTime,
        triggerSync,
        refreshPendingCount,
        refreshOrders,
        retryOrder,
        removePromoAndRetry,
        deleteOrder,
      }}
    >
      {children}
    </OfflineSyncContext.Provider>
  );
}

export function useOfflineSync() {
  const context = useContext(OfflineSyncContext);
  if (!context) {
    throw new Error('useOfflineSync must be used within an OfflineSyncProvider');
  }
  return context;
}
