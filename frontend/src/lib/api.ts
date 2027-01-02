import type { ShiftSummary } from '@/types';
import {
  saveApiSnapshot,
  getApiSnapshot,
  isNetworkOrServerDownError,
} from '@/lib/offlineQueue';

const RUNTIME_API_ORIGIN_KEY = 'ruang_temu_api_origin';

function getWindowGatewayOrigin(): string {
  if (typeof window === 'undefined') return '';
  try {
    const lsOrigin = (localStorage.getItem(RUNTIME_API_ORIGIN_KEY) || '').trim().replace(/\/+$/, '');
    if (lsOrigin) return lsOrigin;

    const gw = (window as any).AndroidGateway;
    if (gw && typeof gw.getServerUrl === 'function') {
      const gwUrl = String(gw.getServerUrl() || '').trim().replace(/\/+$/, '');
      if (gwUrl) return gwUrl;
    }

    const cfg = (window as any).__RUANG_TEMU_CONFIG__;
    if (cfg && typeof cfg.apiOrigin === 'string' && cfg.apiOrigin.trim()) {
      return cfg.apiOrigin.trim().replace(/\/+$/, '');
    }
  } catch {}
  return '';
}

export function isAndroidApkRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    (window as any).AndroidGateway ||
      (window as any).__RUANG_TEMU_CONFIG__?.isAndroidApk ||
      window.location.hostname === 'appassets.androidplatform.net'
  );
}

export function getRuntimeServerUrl(): string {
  return resolveApiOrigin();
}

export function setRuntimeServerUrl(url: string): void {
  if (typeof window === 'undefined') return;
  const clean = url.trim().replace(/\/+$/, '').replace(/\/api\/v1$/, '');
  if (clean) {
    localStorage.setItem(RUNTIME_API_ORIGIN_KEY, clean);
  } else {
    localStorage.removeItem(RUNTIME_API_ORIGIN_KEY);
  }
  try {
    const gw = (window as any).AndroidGateway;
    if (gw && typeof gw.setServerUrl === 'function') {
      gw.setServerUrl(clean);
    }
  } catch {}
}

/** Normalize runtime server URL, NEXT_PUBLIC_API_URL, or fall back to same-origin /api/v1 proxy. */
export function resolveApiBase(): string {
  const origin = resolveApiOrigin();
  if (!origin) {
    return '/api/v1';
  }
  return origin.endsWith('/api/v1') ? origin : `${origin}/api/v1`;
}

const DEFAULT_APK_API_ORIGIN = 'https://ruangtemu.cc';

/** Return API origin without /api/v1 suffix (empty string when using same-origin proxy). */
export function resolveApiOrigin(): string {
  const runtimeOrigin = getWindowGatewayOrigin();
  if (runtimeOrigin) {
    return runtimeOrigin.replace(/\/api\/v1$/, '');
  }
  const configured = (process.env.NEXT_PUBLIC_API_URL || '').trim().replace(/\/+$/, '');
  if (configured) {
    return configured.replace(/\/api\/v1$/, '');
  }
  if (isAndroidApkRuntime()) {
    return DEFAULT_APK_API_ORIGIN;
  }
  return '';
}

export class ApiError extends Error {
  statusCode: number;
  data?: any;
  isNetworkError: boolean;

  constructor(message: string, statusCode: number, data?: any, isNetworkError = false) {
    super(message);
    this.statusCode = statusCode;
    this.data = data;
    this.isNetworkError = isNetworkError;
    this.name = 'ApiError';
  }
}

function shouldUseGetSnapshotCache(endpoint: string): boolean {
  if (endpoint.startsWith('/qris/intent/')) return false;
  if (endpoint === '/shifts/current') return false;
  if (endpoint.startsWith('/print/status') || endpoint.startsWith('/print/queue')) return false;
  return true;
}

function buildSnapshotKey(endpoint: string): string {
  let userTag = 'anon';
  if (typeof window !== 'undefined') {
    try {
      const u = JSON.parse(localStorage.getItem('ruang_temu_user') || 'null');
      if (u?.id) userTag = String(u.id);
    } catch {}
  }
  return `${userTag}:${endpoint}`;
}

function notifyServerStatus(online: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('ruang-temu:server-status', { detail: { online } }));
  } catch {}
}

async function fetchWithTimeout(url: string, options: RequestInit, timeoutMs = 8500): Promise<Response> {
  if (options.signal) {
    return fetch(url, options);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});

  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  // Retrieve token from localStorage in browser environment
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('ruang_temu_token');
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const url = `${resolveApiBase()}${endpoint}`;
  const method = (options.method || 'GET').toUpperCase();
  const canCacheGet = method === 'GET' && shouldUseGetSnapshotCache(endpoint);
  const snapshotKey = canCacheGet ? buildSnapshotKey(endpoint) : '';

  const fallbackFromSnapshotOrThrow = async (err: any): Promise<T> => {
    notifyServerStatus(false);
    if (canCacheGet && isNetworkOrServerDownError(err)) {
      const snap = await getApiSnapshot<any>(snapshotKey);
      if (snap && snap.data !== undefined) {
        return {
          ...snap.data,
          _isCachedSnapshot: true,
          _cachedAt: snap.cachedAt,
        } as T;
      }
    }
    throw err;
  };

  let response: Response;
  try {
    response = await fetchWithTimeout(url, { ...options, headers });
  } catch (networkErr: any) {
    const apiErr = new ApiError(
      'Tidak dapat terhubung ke server VPS. Beralih ke memori lokal.',
      0,
      null,
      true
    );
    return fallbackFromSnapshotOrThrow(apiErr);
  }

  let data = await response.json().catch(() => null);

  // Retry once on transient proxy network failure (e.g. ECONNRESET / server restart -> non-JSON 500/502/503/504) for idempotent GET calls
  if (!response.ok && !data && response.status >= 500 && method === 'GET') {
    try {
      await new Promise((resolve) => setTimeout(resolve, 250));
      response = await fetchWithTimeout(url, { ...options, headers });
      data = await response.json().catch(() => null);
    } catch {
      const apiErr = new ApiError('Koneksi server terputus.', response.status || 503, null, true);
      return fallbackFromSnapshotOrThrow(apiErr);
    }
  }

  if (!response.ok) {
    const isProxyDown = response.status === 502 || response.status === 503 || response.status === 504 || (!data && response.status >= 500);
    if (isProxyDown) {
      const downErr = new ApiError(
        `Server VPS sedang offline (${response.status}).`,
        response.status,
        data,
        true
      );
      return fallbackFromSnapshotOrThrow(downErr);
    }

    // Server actually responded with business/auth JSON error -> VPS is reachable
    notifyServerStatus(true);
    const message = data?.message || `Terjadi kesalahan server (${response.status})`;
    if (typeof window !== 'undefined') {
      const isLoginEndpoint = endpoint.startsWith('/auth/login');
      const isAccountDeactivated =
        response.status === 403 &&
        typeof message === 'string' &&
        message.toLowerCase().includes('dinonaktifkan');

      if ((response.status === 401 && !isLoginEndpoint) || isAccountDeactivated) {
        localStorage.removeItem('ruang_temu_token');
        localStorage.removeItem('ruang_temu_user');
        window.dispatchEvent(
          new CustomEvent('ruang-temu:auth-revoked', {
            detail: { status: response.status, message },
          })
        );
      }
    }
    throw new ApiError(message, response.status, data, false);
  }

  notifyServerStatus(true);

  if (canCacheGet && data && data.success !== false) {
    void saveApiSnapshot(snapshotKey, data);
  }

  return data;
}

export const api = {
  // Auth
  auth: {
    login: (username: string, password: string) =>
      request<{ success: boolean; data: { token: string; user: any }; message: string }>(
        '/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ username, password }),
        }
      ),
    verifyPin: (pin: string) =>
      request<{ success: boolean; data: { authorizedId: string; authorizedName: string; stockOverrideToken?: string }; message: string }>(
        '/auth/verify-pin',
        {
          method: 'POST',
          body: JSON.stringify({ pin }),
        }
      ),
  },

  // Products
  products: {
    getAll: (options?: { includeInactive?: boolean }) =>
      request<{ success: boolean; data: any[] }>(
        options?.includeInactive ? '/products?includeInactive=true' : '/products'
      ),
    getCategories: () => request<{ success: boolean; data: any[] }>('/products/categories'),
    createCategory: (payload: { name: string; default_print_target?: 'BAR_PRINTER' | 'KITCHEN_PRINTER' | 'NONE' }) =>
      request<{ success: boolean; data: any; message: string }>('/products/categories', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    deleteCategory: (id: string) =>
      request<{ success: boolean; message: string }>(`/products/categories/${id}`, {
        method: 'DELETE',
      }),
    toggleSoldOut: (id: string, isForceSoldOut: boolean) =>
      request<{ success: boolean; data: any; message: string }>(`/products/${id}/toggle-soldout`, {
        method: 'PATCH',
        body: JSON.stringify({ isForceSoldOut }),
      }),
    uploadImage: (image: string, filename?: string) =>
      request<{ success: boolean; data: { url: string; filename: string; size: number }; message: string }>('/products/upload-image', {
        method: 'POST',
        body: JSON.stringify({ image, filename }),
      }),
    create: (payload: { sku: string; name: string; category: string; price: number; print_target?: string; is_favorite?: boolean; image_url?: string | null }) =>
      request<{ success: boolean; data: any; message: string }>('/products', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (id: string, payload: any) =>
      request<{ success: boolean; data: any; message: string }>(`/products/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    delete: (id: string) =>
      request<{ success: boolean; data: any; message: string }>(`/products/${id}`, {
        method: 'DELETE',
      }),
    reactivate: (id: string) =>
      request<{ success: boolean; data: any; message: string }>(`/products/${id}/reactivate`, {
        method: 'PATCH',
      }),
    getRecipes: (id: string, variantId?: string | null) =>
      request<{ success: boolean; data: { recipes: any[]; totalHpp: number; variantId?: string | null } }>(
        variantId ? `/products/${id}/recipes?variantId=${encodeURIComponent(variantId)}` : `/products/${id}/recipes`
      ),
    updateRecipes: (
      id: string,
      recipes: Array<{ ingredient_id: string; quantity: number; is_packaging_only?: boolean }>,
      variantId?: string | null
    ) =>
      request<{ success: boolean; message: string }>(`/products/${id}/recipes`, {
        method: 'PUT',
        body: JSON.stringify({ recipes, variantId: variantId || null }),
      }),
    createVariant: (productId: string, payload: { name: string; price: number }) =>
      request<{ success: boolean; data: any; message: string }>(`/products/${productId}/variants`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateVariant: (productId: string, variantId: string, payload: { name: string; price: number }) =>
      request<{ success: boolean; data: any; message: string }>(`/products/${productId}/variants/${variantId}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    deleteVariant: (productId: string, variantId: string) =>
      request<{ success: boolean; data: any; message: string }>(`/products/${productId}/variants/${variantId}`, {
        method: 'DELETE',
      }),
  },

  // Inventory
  inventory: {
    getAll: () => request<{ success: boolean; data: any[] }>('/inventory'),
    getIngredientMenuUsage: (id: string) => request<{
      success: boolean;
      data: {
        ingredient: { id: string; code: string; name: string; usage_unit: string };
        usages: Array<{
          product_id: string;
          product_name: string;
          sku: string;
          category: string;
          product_is_active: boolean;
          variant_id: string | null;
          variant_name: string | null;
          variant_is_active: boolean | null;
          quantity: number;
          is_packaging_only: boolean;
        }>;
      };
    }>(`/inventory/${id}/usage`),
    employeeView: (pin: string) => request<{ success: boolean; data: { ingredients: any[]; products: any[] } }>('/inventory/employee-view', {
      method: 'POST',
      body: JSON.stringify({ pin }),
    }),
    employeeUpdate: (payload: { pin: string; ingredientId: string; actualCount: number; systemCountSnapshot: number }) =>
      request<{ success: boolean; data: { ingredientId: string; stock_actual: number; difference: number }; message: string }>('/inventory/employee-update', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    create: (payload: any) =>
      request<{ success: boolean; data: any; message: string }>('/inventory', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (id: string, payload: any) =>
      request<{ success: boolean; data: any; message: string }>(`/inventory/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    toggleActive: (id: string) =>
      request<{ success: boolean; data: any; message: string }>(`/inventory/${id}/toggle-active`, {
        method: 'PATCH',
      }),
    delete: (id: string) =>
      request<{ success: boolean; data?: any; message: string }>(`/inventory/${id}`, {
        method: 'DELETE',
      }),
    recordWastage: (payload: { ingredientId: string; quantity: number; reason: string }) =>
      request<{ success: boolean; data: any; message: string }>('/inventory/wastage', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    submitStocktake: (items: Array<{ ingredientId: string; actualCount: number; systemCountSnapshot?: number; notes?: string }>) =>
      request<{ success: boolean; data: any; message: string }>('/inventory/stocktake', {
        method: 'POST',
        body: JSON.stringify({ items }),
      }),
  },

  // Purchasing & Suppliers
  purchasing: {
    getSuppliers: () => request<{ success: boolean; data: any[] }>('/purchasing/suppliers'),
    createSupplier: (payload: { name: string; phone: string; email?: string; address?: string; payment_terms?: string }) =>
      request<{ success: boolean; data: any; message: string }>('/purchasing/suppliers', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateSupplier: (id: string, payload: { name: string; phone: string; email?: string; address?: string; payment_terms?: string }) =>
      request<{ success: boolean; data: any; message: string }>(`/purchasing/suppliers/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    deleteSupplier: (id: string) =>
      request<{ success: boolean; data?: any; message: string }>(`/purchasing/suppliers/${id}`, {
        method: 'DELETE',
      }),
    getOrders: (status?: string) =>
      request<{ success: boolean; data: any[] }>(`/purchasing/orders${status ? `?status=${status}` : ''}`),
    getOrderById: (id: string) =>
      request<{ success: boolean; data: any }>(`/purchasing/orders/${id}`),
    createOrder: (payload: { supplierId: string; notes?: string; items: Array<{ ingredientId: string; quantity: number; unitCost: number }> }) =>
      request<{ success: boolean; data: any; message: string }>('/purchasing/orders', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    receiveOrder: (id: string) =>
      request<{ success: boolean; data: any; message: string }>(`/purchasing/orders/${id}/receive`, {
        method: 'POST',
      }),
    payOrder: (id: string, payload?: { paymentMethod?: string; notes?: string; deductFromActiveShift?: boolean; sourceAccountId?: string; paymentAmount?: number }) =>
      request<{ success: boolean; data: any; message: string }>(`/purchasing/orders/${id}/pay`, {
        method: 'POST',
        body: JSON.stringify(payload || {}),
      }),
    cancelOrder: (id: string) =>
      request<{ success: boolean; data?: any; message: string }>(`/purchasing/orders/${id}/cancel`, {
        method: 'POST',
      }),
  },

  cashHouse: {
    getOverview: () => request<{ success: boolean; data: any }>('/cash-house/overview'),
    uploadReceipt: (image: string) => request<{ success: boolean; data: { url: string }; message: string }>('/cash-house/receipts/upload', { method: 'POST', body: JSON.stringify({ image }) }),
    createEntry: (payload: { accountId: string; type: 'CASH_IN' | 'CASH_OUT'; amount: number; category: string; description: string; receiptUrl?: string }) =>
      request<{ success: boolean; message: string }>('/cash-house/entries', { method: 'POST', body: JSON.stringify(payload) }),
    transfer: (payload: { sourceAccountId: string; destinationAccountId: string; amount: number; description: string; receiptUrl?: string }) =>
      request<{ success: boolean; message: string }>('/cash-house/transfers', { method: 'POST', body: JSON.stringify(payload) }),
  },

  payroll: {
    getOverview: (month: string) => request<{ success: boolean; data: any }>(`/payroll/overview?month=${encodeURIComponent(month)}`),
    setHourlyRate: (userId: string, hourlyRate: number) =>
      request<{ success: boolean; message: string }>(`/payroll/employees/${userId}/rate`, {
        method: 'PUT', body: JSON.stringify({ hourlyRate }),
      }),
    createPeriod: (month: string) =>
      request<{ success: boolean; data: any; message: string }>('/payroll/periods', {
        method: 'POST', body: JSON.stringify({ month }),
      }),
    updateItem: (periodId: string, itemId: string, payload: { commissionAmount: number; advanceDeduction: number }) =>
      request<{ success: boolean; message: string }>(`/payroll/periods/${periodId}/items/${itemId}`, {
        method: 'PATCH', body: JSON.stringify(payload),
      }),
    payPeriod: (periodId: string) =>
      request<{ success: boolean; message: string }>(`/payroll/periods/${periodId}/pay`, { method: 'POST' }),
    createAdvance: (payload: { employeeId: string; amount: number; description: string }) =>
      request<{ success: boolean; message: string }>('/payroll/advances', {
        method: 'POST', body: JSON.stringify(payload),
      }),
  },

  // Shifts
  shifts: {
    getCurrent: () =>
      request<{ success: boolean; data: { shift: any; summary: ShiftSummary } | null }>(
        '/shifts/current'
      ),
    getHandoverInfo: () =>
      request<{ success: boolean; data: any }>('/shifts/handover-info'),
    open: (payload: number | { countedOpeningCash: number; openingNotes?: string; managerPin?: string }) => {
      const bodyPayload =
        typeof payload === 'number'
          ? { openingCash: payload, countedOpeningCash: payload }
          : { openingCash: payload.countedOpeningCash, ...payload };
      return request<{
        success: boolean;
        data?: any;
        message: string;
        requiresManagerPin?: boolean;
        expectedOpeningCash?: number;
        difference?: number;
      }>('/shifts/open', {
        method: 'POST',
        body: JSON.stringify(bodyPayload),
      });
    },
    close: (payload: { shiftId: string; blindCountedCash: number; notes?: string; managerPin?: string; clientOfflineId?: string }) =>
      request<{
        success: boolean;
        message: string;
        data?: {
          shift: any;
          reconciliation: {
            openingCash: number;
            cashSales: number;
            cashIn: number;
            cashOut: number;
            systemExpected: number;
            openingNonCash?: number;
            nonCashSales?: number;
            nonCashIn?: number;
            nonCashOut?: number;
            expectedNonCash?: number;
            blindCountedCash: number;
            difference: number;
            status: string;
          };
        };
        requiresManagerPin?: boolean;
        expectedCash?: number;
        blindCountedCash?: number;
        difference?: number;
      }>('/shifts/close', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    uploadReceipt: (payload: { image: string; filename?: string }) =>
      request<{ success: boolean; data: { url: string; filename: string; size: number }; message: string }>('/shifts/upload-receipt', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    recordMovement: (payload: {
      shiftId: string;
      type: 'CASH_IN' | 'CASH_OUT';
      paymentChannel?: 'CASH' | 'NON_CASH';
      category: string;
      description?: string;
      amount: number;
      receipt_url?: string | null;
      recipientOwnerId?: string | null;
    }) =>
      request<{ success: boolean; data: any; message: string }>('/shifts/cash-movements', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    getMovements: (shiftId: string) =>
      request<{
        success: boolean;
        data: any[];
        summary?: {
          totalCashIn: number;
          totalCashOut: number;
          netMovement: number;
          totalNonCashIn?: number;
          totalNonCashOut?: number;
          netNonCashMovement?: number;
          cashInCount: number;
          cashOutCount: number;
          totalCount: number;
        };
      }>(`/shifts/cash-movements?shiftId=${shiftId}`),
    getDepositRequests: () => request<{ success: boolean; data: any[] }>('/shifts/deposit-requests'),
    getDepositOwners: () => request<{ success: boolean; data: any[] }>('/shifts/deposit-owners'),
    createDepositRequest: (payload: { shiftId: string; amount: number; depositType: 'SETORAN_HARIAN'; recipientOwnerId: string; note?: string; receipt_url: string }) =>
      request<{ success: boolean; data: any; message: string }>('/shifts/deposit-requests', { method: 'POST', body: JSON.stringify(payload) }),
    approveDepositRequest: (id: string) => request<{ success: boolean; data: any; message: string }>(`/shifts/deposit-requests/${id}/approve`, { method: 'POST', body: '{}' }),
    rejectDepositRequest: (id: string, reason: string) => request<{ success: boolean; message: string }>(`/shifts/deposit-requests/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
    getDepositSummary: (params?: { from?: string; to?: string }) => {
      const q = new URLSearchParams(); if (params?.from) q.append('from', params.from); if (params?.to) q.append('to', params.to);
      return request<{ success: boolean; data: any[] }>(`/shifts/deposit-summary${q.toString() ? `?${q}` : ''}`);
    },
    getCashJournal: (params?: { from?: string; to?: string; cashierId?: string; type?: string; category?: string; recipientOwnerId?: string }) => {
      const q = new URLSearchParams();
      if (params?.from) q.append('from', params.from);
      if (params?.to) q.append('to', params.to);
      if (params?.cashierId && params.cashierId !== 'ALL') q.append('cashierId', params.cashierId);
      if (params?.type && params.type !== 'ALL') q.append('type', params.type);
      if (params?.category && params.category !== 'ALL') q.append('category', params.category);
      if (params?.recipientOwnerId && params.recipientOwnerId !== 'ALL') q.append('recipientOwnerId', params.recipientOwnerId);
      const queryStr = q.toString() ? `?${q.toString()}` : '';
      return request<{ success: boolean; data: any }>(`/shifts/cash-journal${queryStr}`);
    },
    getHistory: (params?: { limit?: number; from?: string; to?: string } | number) => {
      if (typeof params === 'number') {
        return request<{ success: boolean; data: any[] }>(`/shifts/history?limit=${params}`);
      }
      const q = new URLSearchParams();
      if (params?.limit) q.append('limit', params.limit.toString());
      if (params?.from) q.append('from', params.from);
      if (params?.to) q.append('to', params.to);
      const queryStr = q.toString() ? `?${q.toString()}` : '';
      return request<{ success: boolean; data: any[] }>(`/shifts/history${queryStr}`);
    },
    forceClose: (shiftId: string, payload?: { actualCash?: number; notes?: string }) =>
      request<{ success: boolean; data: any; message: string }>(`/shifts/${shiftId}/force-close`, {
        method: 'POST',
        body: JSON.stringify(payload || {}),
      }),
  },

  // Promos
  promos: {
    getAll: () => request<{ success: boolean; data: any[] }>('/promos'),
    getAdminList: () => request<{ success: boolean; data: any[] }>('/promos/admin'),
    validate: (code: string, subtotal: number) =>
      request<{ success: boolean; data: { id: string; code: string; name: string; discountAmount: number }; message: string }>(
        '/promos/validate',
        {
          method: 'POST',
          body: JSON.stringify({ code, subtotal }),
        }
      ),
    create: (payload: any) =>
      request<{ success: boolean; data: any; message: string }>('/promos', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (id: string, payload: any) =>
      request<{ success: boolean; data: any; message: string }>(`/promos/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    toggle: (id: string, is_active: boolean) =>
      request<{ success: boolean; data: any; message: string }>(`/promos/${id}/toggle`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active }),
      }),
    delete: (id: string, force = false) =>
      request<{ success: boolean; message: string; canForce?: boolean }>(`/promos/${id}${force ? '?force=true' : ''}`, {
        method: 'DELETE',
      }),
  },

  // Store Settings
  settings: {
    get: () =>
      request<{
        success: boolean;
        data: any;
        meta?: { clientIp: string; suggestedSubnet: string };
      }>('/settings'),
    update: (payload: any) =>
      request<{ success: boolean; data: any; message: string }>('/settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
  },

  // Audit Logs
  audit: {
    getLogs: (params?: { action?: string; limit?: number; from?: string; to?: string }) => {
      const q = new URLSearchParams();
      if (params?.action) q.append('action', params.action);
      if (params?.limit) q.append('limit', params.limit.toString());
      if (params?.from) q.append('from', params.from);
      if (params?.to) q.append('to', params.to);
      const queryStr = q.toString() ? `?${q.toString()}` : '';
      return request<{ success: boolean; data: any[] }>(`/audit-logs${queryStr}`);
    },
  },

  // Users & Staff
  users: {
    getAll: () => request<{ success: boolean; data: any[] }>('/auth/users'),
    create: (payload: {
      name: string;
      username: string;
      password: string;
      role: string;
      pin_code?: string;
      stock_access_enabled?: boolean;
      stock_access_pin?: string;
      face_descriptor?: number[];
      face_photo?: string;
    }) =>
      request<{ success: boolean; data: any; message: string }>('/auth/users', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (
      id: string,
      payload: {
        name?: string;
        username?: string;
        role?: string;
        pin_code?: string | null;
        password?: string;
        face_descriptor?: number[];
        face_photo?: string;
        stock_access_enabled?: boolean;
        stock_access_pin?: string | null;
        stock_access_pin_mode?: 'keep' | 'change' | 'reset';
        clear_face?: boolean;
      }
    ) =>
      request<{ success: boolean; data: any; message: string }>(`/auth/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    toggleActive: (id: string, is_active: boolean) =>
      request<{ success: boolean; data: any; message: string }>(`/auth/users/${id}/toggle-active`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active }),
      }),
  },

  // Employee Attendance
  attendance: {
    getToday: () =>
      request<{
        success: boolean;
        data: any | null;
        meta?: {
          workDate: string;
          config: any;
          networkCheck?: { clientIp: string; isAllowed: boolean; requireCafeWifi: boolean };
          hasFace: boolean;
          facePhotoUrl: string | null;
          faceDescriptor: number[] | null;
          myRecent: any[];
        };
      }>('/attendance/today'),
    clockIn: (payload: {
      latitude: number;
      longitude: number;
      gpsAccuracy?: number;
      gpsAltitude?: number | null;
      gpsSpeed?: number | null;
      gpsTimestamp?: number;
      prevGpsSample?: { lat: number; lng: number; timestamp: number } | null;
      photoBase64: string;
      faceDescriptor: number[];
      notes?: string;
      shiftNumber: 1 | 2 | 3 | 4;
    }) =>
      request<{ success: boolean; data: any; message: string }>('/attendance/clock-in', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    clockOut: (payload: {
      latitude: number;
      longitude: number;
      gpsAccuracy?: number;
      gpsAltitude?: number | null;
      gpsSpeed?: number | null;
      gpsTimestamp?: number;
      prevGpsSample?: { lat: number; lng: number; timestamp: number } | null;
      photoBase64: string;
      faceDescriptor: number[];
      notes?: string;
    }) =>
      request<{ success: boolean; data: any; message: string }>('/attendance/clock-out', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    getList: (params?: { startDate?: string; endDate?: string; userId?: string; status?: string; role?: string; shiftNumber?: string }) => {
      const q = new URLSearchParams();
      if (params?.startDate) q.append('startDate', params.startDate);
      if (params?.endDate) q.append('endDate', params.endDate);
      if (params?.userId && params.userId !== 'ALL') q.append('userId', params.userId);
      if (params?.status && params.status !== 'ALL') q.append('status', params.status);
      if (params?.role && params.role !== 'ALL') q.append('role', params.role);
      if (params?.shiftNumber && params.shiftNumber !== 'ALL') q.append('shiftNumber', params.shiftNumber);
      const qs = q.toString();
      return request<{
        success: boolean;
        data: any[];
        meta?: { total: number; presentCount: number; lateCount: number; completedCount: number; avgHours: number };
      }>(`/attendance/list${qs ? `?${qs}` : ''}`);
    },
  },

  // Tables
  tables: {
    getAll: () => request<{ success: boolean; data: any[] }>('/tables'),
    clear: (id: string) =>
      request<{ success: boolean; data: any; message: string }>(`/tables/${id}/clear`, {
        method: 'POST',
      }),
    updateStatus: (id: string, status: string) =>
      request<{ success: boolean; data: any; message: string }>(`/tables/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
  },

  // Customers
  customers: {
    search: (query = '') =>
      request<{ success: boolean; data: any[] }>(`/customers${query ? `?search=${encodeURIComponent(query)}` : ''}`),
    getAll: (params?: { search?: string; tier?: string; sortBy?: string; limit?: number; offset?: number }) => {
      const q = new URLSearchParams();
      if (params?.search) q.append('search', params.search);
      if (params?.tier && params.tier !== 'ALL') q.append('tier', params.tier);
      if (params?.sortBy) q.append('sortBy', params.sortBy);
      if (params?.limit) q.append('limit', String(params.limit));
      if (params?.offset) q.append('offset', String(params.offset));
      const qs = q.toString();
      return request<{ success: boolean; data: any[]; meta?: any }>(`/customers${qs ? `?${qs}` : ''}`);
    },
    getStats: () =>
      request<{ success: boolean; data: any }>('/customers/stats'),
    getById: (id: string) =>
      request<{ success: boolean; data: any }>(`/customers/${id}`),
    create: (payload: { name: string; phoneNumber: string; tier?: string; loyaltyPoints?: number; referralCode?: string }) =>
      request<{ success: boolean; data: any; message: string }>('/customers', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (id: string, payload: { name: string; phoneNumber: string; tier?: string; loyaltyPoints?: number; referralCode?: string }) =>
      request<{ success: boolean; data: any; message: string }>(`/customers/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    delete: (id: string) =>
      request<{ success: boolean; message: string; data?: any }>(`/customers/${id}`, {
        method: 'DELETE',
      }),
  },

  // WhatsApp follow-up bot (Owner only)
  whatsapp: {
    getOverview: () => request<{ success: boolean; data: any }>('/whatsapp/overview'),
    saveSettings: (payload: Record<string, unknown>) => request<{ success: boolean; message: string }>('/whatsapp/settings', { method: 'PATCH', body: JSON.stringify(payload) }),
    saveFeature: (id: string, payload: Record<string, unknown>) => request<{ success: boolean; data: any; message: string }>(`/whatsapp/features/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    createAccount: (payload: Record<string, unknown>) => request<{ success: boolean; data: any; message: string }>('/whatsapp/accounts', { method: 'POST', body: JSON.stringify(payload) }),
    updateAccount: (id: string, payload: Record<string, unknown>) => request<{ success: boolean; data: any }>(`/whatsapp/accounts/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    deleteAccount: (id: string) => request<{ success: boolean; message: string }>(`/whatsapp/accounts/${id}`, { method: 'DELETE' }),
    connectAccount: (id: string, pairingPhone?: string) => request<{ success: boolean; message: string }>(`/whatsapp/accounts/${id}/connect`, { method: 'POST', body: JSON.stringify({ pairingPhone }) }),
    getConnection: (id: string) => request<{ success: boolean; data: any }>(`/whatsapp/accounts/${id}/connection`),
    disconnectAccount: (id: string, logout = false) => request<{ success: boolean; message: string }>(`/whatsapp/accounts/${id}/disconnect`, { method: 'POST', body: JSON.stringify({ logout }) }),
    getLogs: (params: Record<string, string>) => { const q = new URLSearchParams(params); return request<{ success: boolean; data: any[] }>(`/whatsapp/logs?${q.toString()}`); },
    getCustomers: (search = '') => request<{ success: boolean; data: any[] }>(`/whatsapp/customers?search=${encodeURIComponent(search)}`),
    updateConsent: (id: string, optIn: boolean, categories: string[], source?: string) => request<{ success: boolean; data: any }>(`/whatsapp/customers/${id}/consent`, { method: 'PATCH', body: JSON.stringify({ optIn, categories, source }) }),
    launchCampaign: (payload: Record<string, unknown>) => request<{ success: boolean; data: { queued: number }; message: string }>('/whatsapp/campaigns', { method: 'POST', body: JSON.stringify(payload) }),
  },

  // Referrals
  referrals: {
    getConfig: () => request<{ success: boolean; data: any }>('/referrals/config'),
    validate: (payload: { code: string; subtotal: number; customerId?: string | null }) =>
      request<{ success: boolean; message: string; data: any }>('/referrals/validate', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    getReport: (params?: { from?: string; to?: string; status?: string; search?: string; referrerId?: string }) => {
      const q = new URLSearchParams();
      if (params?.from) q.append('from', params.from);
      if (params?.to) q.append('to', params.to);
      if (params?.status && params.status !== 'ALL') q.append('status', params.status);
      if (params?.search) q.append('search', params.search);
      if (params?.referrerId) q.append('referrerId', params.referrerId);
      const qs = q.toString();
      return request<{ success: boolean; data: any }>(`/referrals/report${qs ? `?${qs}` : ''}`);
    },
  },

  liveMusic: {
    getEvents: () => request<{ success: boolean; data: any[] }>('/live-music'),
    createEvent: (payload: { performerName: string; startsAt: string; endsAt: string; shareRate: number }) =>
      request<{ success: boolean; data: any }>('/live-music', { method: 'POST', body: JSON.stringify(payload) }),
    payEvent: (id: string, payload: { amount: number; paymentChannel: 'CASH' | 'NON_CASH'; receiptUrl: string }) =>
      request<{ success: boolean; data: any }>(`/live-music/${id}/pay`, { method: 'POST', body: JSON.stringify(payload) }),
    cancelEvent: (id: string) =>
      request<{ success: boolean }>(`/live-music/${id}/cancel`, { method: 'POST', body: '{}' }),
  },

  // Reservations
  reservations: {
    getAll: () => request<{ success: boolean; data: any[] }>('/reservations'),
    create: (payload: {
      customerName: string;
      phoneNumber: string;
      tableId: string;
      reservationTime: string;
      guestCount?: number;
      downPaymentAmount?: number;
    }) =>
      request<{ success: boolean; data: any; message?: string }>('/reservations', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    cancel: (id: string, payload?: { reason?: string; refundDp?: boolean }) =>
      request<{ success: boolean; data: any; message?: string }>(`/reservations/${id}/cancel`, {
        method: 'PATCH',
        body: JSON.stringify(payload || {}),
      }),
  },

  // Reports & Analytics
  reports: {
    getMenuMatrix: (params?: { from?: string; to?: string; date?: string }) => {
      let q = '';
      if (params) {
        const urlParams = new URLSearchParams();
        if (params.from) urlParams.append('from', params.from);
        if (params.to) urlParams.append('to', params.to);
        if (params.date) urlParams.append('date', params.date);
        q = urlParams.toString() ? `?${urlParams.toString()}` : '';
      }
      return request<{ success: boolean; data: any }>(`/reports/menu-matrix${q}`);
    },
    getDailySummary: (dateOrParams?: string | { date?: string; from?: string; to?: string }) => {
      let q = '';
      if (typeof dateOrParams === 'string') {
        q = dateOrParams ? `?date=${encodeURIComponent(dateOrParams)}` : '';
      } else if (dateOrParams) {
        const params = new URLSearchParams();
        if (dateOrParams.date) params.append('date', dateOrParams.date);
        if (dateOrParams.from) params.append('from', dateOrParams.from);
        if (dateOrParams.to) params.append('to', dateOrParams.to);
        q = params.toString() ? `?${params.toString()}` : '';
      }
      return request<{ success: boolean; data: any }>(`/reports/daily-summary${q}`);
    },
    getProfitLoss: (params?: { date?: string; from?: string; to?: string }) => {
      const query = new URLSearchParams();
      if (params?.date) query.append('date', params.date);
      if (params?.from) query.append('from', params.from);
      if (params?.to) query.append('to', params.to);
      const suffix = query.toString() ? `?${query.toString()}` : '';
      return request<{ success: boolean; data: any }>(`/reports/profit-loss${suffix}`);
    },
    getHourlyHeatmap: (dateOrParams?: string | { date?: string; from?: string; to?: string }) => {
      let q = '';
      if (typeof dateOrParams === 'string') {
        q = dateOrParams ? `?date=${encodeURIComponent(dateOrParams)}` : '';
      } else if (dateOrParams) {
        const params = new URLSearchParams();
        if (dateOrParams.date) params.append('date', dateOrParams.date);
        if (dateOrParams.from) params.append('from', dateOrParams.from);
        if (dateOrParams.to) params.append('to', dateOrParams.to);
        q = params.toString() ? `?${params.toString()}` : '';
      }
      return request<{ success: boolean; data: any }>(`/reports/hourly-heatmap${q}`);
    },
  },

  // Orders
  orders: {
    checkoutDirect: (payload: any) =>
      request<{ success: boolean; data: any; message: string }>('/orders/checkout-direct', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    getOrders: (params?: { date?: string; from?: string; to?: string; status?: string; limit?: number; offset?: number }) => {
      const q = new URLSearchParams();
      if (params?.date) q.append('date', params.date);
      if (params?.from) q.append('from', params.from);
      if (params?.to) q.append('to', params.to);
      if (params?.status) q.append('status', params.status);
      if (params?.limit !== undefined) q.append('limit', params.limit.toString());
      if (params?.offset !== undefined) q.append('offset', params.offset.toString());
      const queryStr = q.toString() ? `?${q.toString()}` : '';
      return request<{
        success: boolean;
        data: any[];
        meta?: {
          total: number;
          limit: number;
          offset: number;
          summary?: {
            paidCount: number;
            voidCount: number;
            totalRevenue: number;
            totalVoidAmount: number;
            dineInCount: number;
            takeawayCount: number;
            aov: number;
            paymentSummary?: {
              cash: { count: number; amount: number };
              nonCashTotal: { count: number; amount: number };
              qris: { count: number; amount: number };
              bankTransfer: { count: number; amount: number };
              debitCard: { count: number; amount: number };
              otherNonCash: { count: number; amount: number };
            };
          };
        };
      }>(`/orders${queryStr}`);
    },
    voidOrder: (id: string, payload: { managerPin: string; reason: string; restock?: boolean }) =>
      request<{ success: boolean; data: any; message: string }>(`/orders/${id}/void`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    changePaymentMethod: (id: string, payload: { paymentMethod: 'CASH' | 'QRIS' | 'DEBIT_CARD' | 'BANK_TRANSFER'; reason: string }) =>
      request<{ success: boolean; data: any; message: string }>(`/orders/${id}/payment-method`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
  },

  // Held Orders (Persistent DB Parked Orders)
  heldOrders: {
    getAll: () => request<{ success: boolean; data: any[] }>('/held-orders'),
    create: (payload: any) =>
      request<{ success: boolean; data: any; message: string }>('/held-orders', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (id: string, payload: any) =>
      request<{ success: boolean; data: any; message: string }>(`/held-orders/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    printCheckers: (id: string) =>
      request<{
        success: boolean;
        alreadyPrinted?: boolean;
        message: string;
        data?: {
          heldOrder: any;
          mode: string;
          barCount: number;
          kitchenCount: number;
          isAddition: boolean;
          printableTicket: any | null;
        };
      }>(`/held-orders/${id}/print-checkers`, {
        method: 'POST',
      }),
    delete: (id: string, managerPin: string) =>
      request<{ success: boolean; message: string; data?: { id: string } }>(`/held-orders/${id}`, {
        method: 'DELETE',
        body: JSON.stringify({ managerPin }),
      }),
  },

  // Printing
  print: {
    getStatus: () => request<{ success: boolean; data: any }>('/print/status'),
    getQueue: () => request<{ success: boolean; data: any[] }>('/print/queue'),
    retry: (id: string) =>
      request<{ success: boolean; message: string }>(`/print/retry/${id}`, {
        method: 'POST',
      }),
    fallback: (id: string) =>
      request<{ success: boolean; data: any; message: string }>(`/print/fallback/${id}`, {
        method: 'POST',
      }),
    testStation: (station: 'BAR' | 'KITCHEN' | 'CASHIER' | 'DRAWER') =>
      request<{ success: boolean; message: string }>('/print/test', {
        method: 'POST',
        body: JSON.stringify({ station }),
      }),
    openDrawer: () =>
      request<{ success: boolean; message: string; data?: { rawEscPosBase64?: string } }>('/print/open-drawer', {
        method: 'POST',
      }),
    printCashierReceipt: (payload: any) =>
      request<{ success: boolean; message: string }>('/print/cashier-receipt', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },

  // Dynamic QRIS & Bank Notification Listener
  qris: {
    validateStockOverride: (stockOverrideToken: string) =>
      request<{ success: boolean; data: { remainingSeconds: number }; message?: string }>('/qris/validate-stock-override', {
        method: 'POST', body: JSON.stringify({ stockOverrideToken }),
      }),
    createIntent: (payload: { amount: number; shiftId?: string | null }) =>
      request<{
        success: boolean;
        data: {
          id: string;
          baseAmount: number;
          uniqueCode: number;
          totalAmount: number;
          qrString: string;
          merchantName: string;
          status: 'PENDING' | 'PAID' | 'EXPIRED' | 'CANCELLED';
          expiresAt: string;
        };
      }>('/qris/intent', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    getIntentStatus: (id: string) =>
      request<{
        success: boolean;
        data: {
          id: string;
          baseAmount: number;
          uniqueCode: number;
          totalAmount: number;
          status: 'PENDING' | 'PAID' | 'EXPIRED' | 'CANCELLED';
          matchedApp: string | null;
          matchedAt: string | null;
          expiresAt: string;
        };
      }>(`/qris/intent/${id}`),
    cancelIntent: (id: string) =>
      request<{ success: boolean; message: string }>(`/qris/intent/${id}/cancel`, {
        method: 'POST',
      }),
    getLogs: () => request<{ success: boolean; data: any[] }>('/qris/logs'),
    simulate: (payload: { appSource?: string; rawText?: string; amount?: number }) =>
      request<{ success: boolean; matched?: boolean; ignored?: boolean; reason?: string; message?: string }>('/qris/simulate', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },
};
