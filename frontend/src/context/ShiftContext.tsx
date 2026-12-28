'use client';

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { CashierShift, ShiftSummary } from '@/types';
import { api } from '@/lib/api';
import { useAuth } from './AuthContext';
import { useSocket } from './SocketContext';
import {
  enqueueOfflineShiftOp,
  getAllOfflineOrders,
  getPendingOfflineShiftOps,
  isNetworkOrServerDownError,
  resolveMappedShiftId,
} from '@/lib/offlineQueue';

interface ShiftContextType {
  shift: CashierShift | null;
  summary: ShiftSummary | null;
  hasActiveShift: boolean;
  isLoading: boolean;
  refreshShift: () => Promise<void>;
  openShift: (
    payload: number | { countedOpeningCash: number; openingNotes?: string; managerPin?: string }
  ) => Promise<{
    success: boolean;
    message?: string;
    requiresManagerPin?: boolean;
    expectedOpeningCash?: number;
    difference?: number;
  }>;
  closeShift: (payload: {
    blindCountedCash: number;
    notes?: string;
    managerPin?: string;
  }) => Promise<{
    success: boolean;
    message?: string;
    requiresManagerPin?: boolean;
    expectedCash?: number;
    difference?: number;
    reconciliation?: any;
  }>;
  recordCashMovement: (payload: {
    type: 'CASH_IN' | 'CASH_OUT';
    paymentChannel?: 'CASH' | 'NON_CASH';
    category: string;
    description?: string;
    amount: number;
    receipt_url?: string | null;
    recipientOwnerId?: string | null;
  }) => Promise<{ success: boolean; message?: string }>;
}

const ShiftContext = createContext<ShiftContextType | undefined>(undefined);

function getShiftCacheKey(userId: string): string {
  return `ruang_temu_shift_cache_${userId}`;
}

function saveShiftCache(userId: string, shift: CashierShift | null, summary: ShiftSummary | null) {
  if (typeof window === 'undefined' || !userId) return;
  try {
    if (!shift) {
      localStorage.removeItem(getShiftCacheKey(userId));
    } else {
      localStorage.setItem(getShiftCacheKey(userId), JSON.stringify({ shift, summary }));
    }
  } catch {}
}

function loadShiftCache(userId: string): { shift: CashierShift | null; summary: ShiftSummary | null } {
  if (typeof window === 'undefined' || !userId) return { shift: null, summary: null };
  try {
    const raw = localStorage.getItem(getShiftCacheKey(userId));
    if (!raw) return { shift: null, summary: null };
    const parsed = JSON.parse(raw);
    return {
      shift: parsed?.shift || null,
      summary: parsed?.summary || null,
    };
  } catch {
    return { shift: null, summary: null };
  }
}

async function computeSummaryWithOfflineDeltas(
  shift: CashierShift,
  baseSummary: ShiftSummary | null
): Promise<ShiftSummary> {
  const openingCash = Number(baseSummary?.openingCash ?? shift.opening_cash ?? 0);
  let cashSalesTotal = Number(baseSummary?.cashSalesTotal ?? 0);
  let totalCashIn = Number(baseSummary?.totalCashIn ?? 0);
  let totalCashOut = Number(baseSummary?.totalCashOut ?? 0);
  const openingNonCash = Number(baseSummary?.openingNonCash ?? 0);
  let nonCashSalesTotal = Number(baseSummary?.nonCashSalesTotal ?? 0);
  let qrisSalesTotal = Number(baseSummary?.qrisSalesTotal ?? 0);
  let debitCardSalesTotal = Number(baseSummary?.debitCardSalesTotal ?? 0);
  let bankTransferSalesTotal = Number(baseSummary?.bankTransferSalesTotal ?? 0);
  let totalNonCashIn = Number(baseSummary?.totalNonCashIn ?? 0);
  let totalNonCashOut = Number(baseSummary?.totalNonCashOut ?? 0);
  let orderCount = Number(baseSummary?.orderCount ?? 0);

  const [orders, ops] = await Promise.all([
    getAllOfflineOrders(),
    getPendingOfflineShiftOps(),
  ]);

  const pendingOrders = orders.filter((o) => o.status === 'PENDING' || o.status === 'FAILED');
  for (const o of pendingOrders) {
    const payloadShift = o.payload?.shiftId;
    const mappedShift = resolveMappedShiftId(payloadShift) || payloadShift;
    if (!payloadShift || mappedShift === shift.id || payloadShift === shift.id) {
      orderCount += 1;
      const payments = Array.isArray(o.payload?.payments) ? o.payload.payments : [];
      for (const p of payments) {
        const method = String(p.method || '').toUpperCase();
        const amount = Number(p.amount || 0);
        if (method === 'CASH') cashSalesTotal += amount;
        else {
          nonCashSalesTotal += amount;
          if (method === 'QRIS') qrisSalesTotal += amount;
          else if (method === 'DEBIT_CARD' || method === 'DEBIT') debitCardSalesTotal += amount;
          else if (method === 'BANK_TRANSFER' || method === 'TRANSFER') bankTransferSalesTotal += amount;
        }
      }
    }
  }

  for (const op of ops) {
    if (op.type === 'CASH_MOVEMENT') {
      const opShift = resolveMappedShiftId(op.payload?.shiftId || op.localShiftId) || op.localShiftId;
      if (opShift === shift.id) {
        const amt = Number(op.payload?.amount || 0);
        if (op.payload?.type === 'CASH_IN') totalCashIn += amt;
        if (op.payload?.type === 'CASH_OUT') totalCashOut += amt;
        if (op.payload?.paymentChannel === 'NON_CASH') {
          if (op.payload?.type === 'CASH_IN') totalNonCashIn += amt;
          if (op.payload?.type === 'CASH_OUT') totalNonCashOut += amt;
        }
      }
    }
  }

  const expectedCash = openingCash + cashSalesTotal + totalCashIn - totalCashOut;
  const expectedNonCash = openingNonCash + nonCashSalesTotal + totalNonCashIn - totalNonCashOut;
  return {
    openingCash,
    cashSalesTotal,
    totalCashIn,
    totalCashOut,
    expectedCash,
    openingNonCash,
    nonCashSalesTotal,
    qrisSalesTotal,
    debitCardSalesTotal,
    bankTransferSalesTotal,
    totalNonCashIn,
    totalNonCashOut,
    expectedNonCash,
    orderCount,
  };
}

export function ShiftProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const { socket } = useSocket();
  const [shift, setShift] = useState<CashierShift | null>(null);
  const [summary, setSummary] = useState<ShiftSummary | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const restoreFromOfflineCache = useCallback(async () => {
    if (!user?.id) return;
    const cached = loadShiftCache(user.id);
    if (cached.shift && cached.shift.status === 'OPEN') {
      const pendingOps = await getPendingOfflineShiftOps();
      const closedPending = pendingOps.some(
        (op) => op.type === 'CLOSE_SHIFT' && (op.localShiftId === cached.shift?.id || op.payload?.shiftId === cached.shift?.id)
      );
      if (closedPending) {
        setShift(null);
        setSummary(null);
        return;
      }
      const enrichedSummary = await computeSummaryWithOfflineDeltas(cached.shift, cached.summary);
      setShift(cached.shift);
      setSummary(enrichedSummary);
    } else {
      setShift(null);
      setSummary(null);
    }
  }, [user?.id]);

  const shiftRef = React.useRef<CashierShift | null>(null);
  shiftRef.current = shift;

  const refreshShift = useCallback(async () => {
    if (!isAuthenticated || !user || user.role === 'EMPLOYEE') {
      setShift(null);
      setSummary(null);
      return;
    }

    // Cek terlebih dahulu apakah ada cached offline shift aktif sebelum memanggil API agar UI cepat & stabil
    const cachedBefore = loadShiftCache(user.id);
    if (cachedBefore.shift?.status === 'OPEN' && !shiftRef.current) {
      setShift(cachedBefore.shift);
      setSummary(await computeSummaryWithOfflineDeltas(cachedBefore.shift, cachedBefore.summary));
    }

    try {
      setIsLoading(true);
      const res = await api.shifts.getCurrent();
      if (res.success && res.data && res.data.shift) {
        const liveShift = res.data.shift;
        const baseSum = res.data.summary;
        saveShiftCache(user.id, liveShift, baseSum);
        const enrichedSummary = await computeSummaryWithOfflineDeltas(liveShift, baseSum);
        setShift(liveShift);
        setSummary(enrichedSummary);
      } else {
        // Jangan hapus shift offline lokal bila ada antrean OPEN_SHIFT yang belum tersinkron ke server
        const pendingOps = await getPendingOfflineShiftOps();
        const hasPendingOpen = pendingOps.some((op) => op.type === 'OPEN_SHIFT' && op.userId === user.id);
        const hasPendingClose = pendingOps.some((op) => op.type === 'CLOSE_SHIFT' && op.userId === user.id);
        if (hasPendingOpen && !hasPendingClose && cachedBefore.shift?.status === 'OPEN') {
          setShift(cachedBefore.shift);
          setSummary(await computeSummaryWithOfflineDeltas(cachedBefore.shift, cachedBefore.summary));
        } else {
          saveShiftCache(user.id, null, null);
          setShift(null);
          setSummary(null);
        }
      }
    } catch (err: any) {
      if (isNetworkOrServerDownError(err)) {
        await restoreFromOfflineCache();
      } else if (err?.statusCode !== 401 && err?.statusCode !== 403) {
        console.warn('Unable to fetch current shift:', err?.message || err);
        await restoreFromOfflineCache();
      } else {
        setShift(null);
        setSummary(null);
      }
    } finally {
      setIsLoading(false);
    }
  }, [isAuthenticated, user, restoreFromOfflineCache]);

  useEffect(() => {
    void refreshShift();
  }, [isAuthenticated, user?.id, user?.role]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onSyncCompleted = () => {
      void refreshShift();
    };
    window.addEventListener('ruang-temu:sync-completed', onSyncCompleted);
    return () => {
      window.removeEventListener('ruang-temu:sync-completed', onSyncCompleted);
    };
  }, [refreshShift]);

  useEffect(() => {
    if (!socket) return;
    const handleFinancialChange = (payload?: { shiftId?: string }) => {
      if (!payload?.shiftId || payload.shiftId === shiftRef.current?.id) void refreshShift();
    };
    socket.on('shift:financials_changed', handleFinancialChange);
    return () => { socket.off('shift:financials_changed', handleFinancialChange); };
  }, [socket, refreshShift]);

  const openShift = async (
    payload: number | { countedOpeningCash: number; openingNotes?: string; managerPin?: string }
  ) => {
    const normalizedPayload =
      typeof payload === 'number' ? { countedOpeningCash: payload } : payload;

    const createLocalOfflineShift = async () => {
      const localShiftId = `OFFLINE-SHIFT-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const opening = Number(normalizedPayload.countedOpeningCash || 0);
      const localShift: CashierShift = {
        id: localShiftId,
        cashier_id: user?.id || '',
        cashier_name: user?.name || 'Kasir',
        opened_at: new Date().toISOString(),
        opening_cash: opening,
        shift_sequence: 1,
        status: 'OPEN',
      };
      const localSummary: ShiftSummary = {
        openingCash: opening,
        cashSalesTotal: 0,
        totalCashIn: 0,
        totalCashOut: 0,
        expectedCash: opening,
        orderCount: 0,
      };

      await enqueueOfflineShiftOp({
        type: 'OPEN_SHIFT',
        userId: user?.id || '',
        localShiftId,
        payload: normalizedPayload,
      });

      if (user?.id) saveShiftCache(user.id, localShift, localSummary);
      setShift(localShift);
      setSummary(localSummary);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('ruang-temu:offline-queue-updated'));
      }
      return {
        success: true,
        message: 'Sif dibuka dalam Mode Offline. Data akan disinkronkan otomatis saat VPS kembali online.',
      };
    };

    try {
      const res = await api.shifts.open(payload);
      if (res.success) {
        await refreshShift();
        return { success: true, message: res.message };
      }
      return {
        success: false,
        message: res.message || 'Gagal membuka sif.',
        requiresManagerPin: res.requiresManagerPin,
        expectedOpeningCash: res.expectedOpeningCash,
        difference: res.difference,
      };
    } catch (err: any) {
      if (isNetworkOrServerDownError(err)) {
        return await createLocalOfflineShift();
      }
      return {
        success: false,
        message: err.message || 'Gagal membuka sif kasir.',
        requiresManagerPin: err.data?.requiresManagerPin,
        expectedOpeningCash: err.data?.expectedOpeningCash,
        difference: err.data?.difference,
      };
    }
  };

  const closeShift = async (payload: {
    blindCountedCash: number;
    notes?: string;
    managerPin?: string;
  }) => {
    if (!shift) return { success: false, message: 'Tidak ada sif aktif.' };

    const executeLocalClose = async () => {
      const latestSum = await computeSummaryWithOfflineDeltas(shift, summary);
      const opening = Number(latestSum.openingCash || 0);
      const cashSales = Number(latestSum.cashSalesTotal || 0);
      const cashIn = Number(latestSum.totalCashIn || 0);
      const cashOut = Number(latestSum.totalCashOut || 0);
      const systemExpected = opening + cashSales + cashIn - cashOut;
      const counted = Number(payload.blindCountedCash || 0);
      const diff = counted - systemExpected;

      await enqueueOfflineShiftOp({
        type: 'CLOSE_SHIFT',
        userId: user?.id || '',
        localShiftId: shift.id,
        id: `SHIFT-CLOSE-${shift.id}`,
        payload: {
          shiftId: shift.id,
          ...payload,
        },
      });

      if (user?.id) saveShiftCache(user.id, null, null);
      setShift(null);
      setSummary(null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('ruang-temu:offline-queue-updated'));
      }

      return {
        success: true,
        message: 'Sif kasir ditutup dalam Mode Offline & masuk antrean sinkronisasi.',
        reconciliation: {
          openingCash: opening,
          cashSales,
          cashIn,
          cashOut,
          systemExpected,
          blindCountedCash: counted,
          difference: diff,
          status: diff === 0 ? 'SEIMBANG' : diff > 0 ? 'LEBIH' : 'KURANG',
        },
      };
    };

    if (shift.id.startsWith('OFFLINE-SHIFT-') || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return await executeLocalClose();
    }

    try {
      const res = await api.shifts.close({
        shiftId: shift.id,
        clientOfflineId: `SHIFT-CLOSE-${shift.id}`,
        ...payload,
      });

      if (res.success && res.data) {
        await refreshShift();
        return {
          success: true,
          message: res.message,
          reconciliation: res.data.reconciliation,
        };
      }
      return {
        success: false,
        message: res.message,
        requiresManagerPin: res.requiresManagerPin,
        expectedCash: res.expectedCash,
        difference: res.difference,
      };
    } catch (err: any) {
      if (isNetworkOrServerDownError(err)) {
        return await executeLocalClose();
      }
      return {
        success: false,
        message: err.message,
        requiresManagerPin: err.data?.requiresManagerPin,
        expectedCash: err.data?.expectedCash,
        difference: err.data?.difference,
      };
    }
  };

  const recordCashMovement = async (payload: {
    type: 'CASH_IN' | 'CASH_OUT';
    paymentChannel?: 'CASH' | 'NON_CASH';
    category: string;
    description?: string;
    amount: number;
    receipt_url?: string | null;
  }) => {
    if (!shift) return { success: false, message: 'Tidak ada sif aktif.' };

    const executeLocalMovement = async () => {
      await enqueueOfflineShiftOp({
        type: 'CASH_MOVEMENT',
        userId: user?.id || '',
        localShiftId: shift.id,
        payload: {
          shiftId: shift.id,
          ...payload,
        },
      });
      const updatedSum = await computeSummaryWithOfflineDeltas(shift, summary);
      setSummary(updatedSum);
      if (user?.id) saveShiftCache(user.id, shift, summary);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('ruang-temu:offline-queue-updated'));
      }
      return {
        success: true,
        message: `Kas operasional (${payload.type}) dicatat offline & menunggu sinkronisasi VPS.`,
      };
    };

    if (shift.id.startsWith('OFFLINE-SHIFT-') || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return await executeLocalMovement();
    }

    try {
      const res = await api.shifts.recordMovement({
        shiftId: shift.id,
        ...payload,
      });
      if (res.success) {
        await refreshShift();
        return { success: true, message: res.message };
      }
      return { success: false, message: res.message };
    } catch (err: any) {
      if (isNetworkOrServerDownError(err)) {
        return await executeLocalMovement();
      }
      return { success: false, message: err.message };
    }
  };

  return (
    <ShiftContext.Provider
      value={{
        shift,
        summary,
        hasActiveShift: !!shift && shift.status === 'OPEN',
        isLoading,
        refreshShift,
        openShift,
        closeShift,
        recordCashMovement,
      }}
    >
      {children}
    </ShiftContext.Provider>
  );
}

export function useShift() {
  const context = useContext(ShiftContext);
  if (!context) {
    throw new Error('useShift must be used within a ShiftProvider');
  }
  return context;
}
