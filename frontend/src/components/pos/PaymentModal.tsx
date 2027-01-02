'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import QRCode from 'qrcode';
import { rupiah, formatThousands, parseThousands } from '@/lib/utils';
import { useCloseButtonNudge } from '@/lib/useCloseButtonNudge';
import { Icon } from '@/components/common/Icons';
import { api } from '@/lib/api';
import { isNetworkOrServerDownError } from '@/lib/offlineQueue';
import { useSocket } from '@/context/SocketContext';
import { useOfflineSync } from '@/context/OfflineSyncContext';
import {
  DEFAULT_QRIS_STATIC,
  extractMerchantNameFromQris,
  parseLocalBankNotification,
  toDynamicQris,
} from '@/lib/qris';

interface QrisIntentState {
  id: string;
  baseAmount: number;
  uniqueCode: number;
  totalAmount: number;
  qrString: string;
  merchantName: string;
  status: 'PENDING' | 'PAID' | 'EXPIRED' | 'CANCELLED';
  matchedApp?: string | null;
  matchedAt?: string | null;
  expiresAt: string;
  isLocalFallback?: boolean;
}

const LOCAL_QRIS_RESERVATIONS_KEY = 'ruang_temu_local_qris_reservations';

interface LocalQrisReservation {
  id: string;
  totalAmount: number;
  expiresAt: string;
}

function readLocalQrisReservations(): LocalQrisReservation[] {
  try {
    const stored = JSON.parse(localStorage.getItem(LOCAL_QRIS_RESERVATIONS_KEY) || '[]');
    const active = Array.isArray(stored)
      ? stored.filter((item) => item?.id && Number(item.totalAmount) > 0 && new Date(item.expiresAt).getTime() > Date.now())
      : [];
    localStorage.setItem(LOCAL_QRIS_RESERVATIONS_KEY, JSON.stringify(active));
    return active;
  } catch {
    return [];
  }
}

function removeLocalQrisReservation(id: string): void {
  try {
    const remaining = readLocalQrisReservations().filter((item) => item.id !== id);
    localStorage.setItem(LOCAL_QRIS_RESERVATIONS_KEY, JSON.stringify(remaining));
  } catch {}
}

interface PaymentModalProps {
  grandTotal: number;
  onClose: () => void;
  onProcessPayment: (paymentData: {
    payments: Array<{
      method: 'CASH' | 'QRIS' | 'DEBIT_CARD' | 'BANK_TRANSFER';
      amount: number;
      cashReceived?: number;
      cashChange?: number;
      referenceNumber?: string;
    }>;
    paymentMethod: 'CASH' | 'QRIS' | 'DEBIT_CARD' | 'BANK_TRANSFER';
    cashReceived?: number;
    cashChange?: number;
    referenceNumber?: string;
  }) => Promise<void>;
  claimedDownPayment?: number;
  orderNote?: string;
  orderType?: string;
  tableNumber?: string | null;
  ignoreStockEnabled: boolean;
  stockOverrideToken: string | null;
  onRequireOwnerReauth: () => void;
}

export function PaymentModal({
  grandTotal,
  onClose,
  onProcessPayment,
  claimedDownPayment = 0,
  orderNote,
  orderType,
  tableNumber,
  ignoreStockEnabled,
  stockOverrideToken,
  onRequireOwnerReauth,
}: PaymentModalProps) {
  const [method, setMethod] = useState<'CASH' | 'QRIS' | 'DEBIT_CARD' | 'BANK_TRANSFER' | 'SPLIT'>('CASH');
  const [cashReceived, setCashReceived] = useState<number>(Math.ceil(grandTotal / 10000) * 10000 || grandTotal);
  const [refNumber, setRefNumber] = useState('');
  const [splitCash, setSplitCash] = useState<number>(Math.round(grandTotal / 2));
  const [splitQris, setSplitQris] = useState<number>(grandTotal - Math.round(grandTotal / 2));
  const { socket } = useSocket();
  const { isOnline } = useOfflineSync();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { isNudged, triggerNudge } = useCloseButtonNudge();
  const [errorMessage, setErrorMessage] = useState('');
  const [qrisIntent, setQrisIntent] = useState<QrisIntentState | null>(null);
  const [qrisImageUrl, setQrisImageUrl] = useState('');
  const [qrisLoading, setQrisLoading] = useState(false);
  const [qrisError, setQrisError] = useState('');
  const [qrisCountdownSec, setQrisCountdownSec] = useState(0);
  const [allowManualQrisConfirm, setAllowManualQrisConfirm] = useState(false);
  const [qrisDynamicEnabled, setQrisDynamicEnabled] = useState(true);
  const [stockOverrideValidated, setStockOverrideValidated] = useState(false);
  const [stockOverrideValidating, setStockOverrideValidating] = useState(false);
  const canUseQrisWithStockOverride = !ignoreStockEnabled || stockOverrideValidated;
  const autoCompletedRef = useRef(false);
  const activeIntentIdRef = useRef<string | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem('ruang_temu_store_settings_cache');
      const cached = raw ? JSON.parse(raw) : null;
      setQrisDynamicEnabled(cached?.qris_dynamic_enabled !== false);
    } catch {
      setQrisDynamicEnabled(true);
    }
  }, []);

  useEffect(() => {
    if (cashReceived < grandTotal) {
      setCashReceived(grandTotal);
    }
    const half = Math.round(grandTotal / 2);
    setSplitCash(half);
    setSplitQris(grandTotal - half);
  }, [grandTotal]);

  const cashChange = Math.max(0, cashReceived - grandTotal);
  const normalizedSplitQris = Math.min(grandTotal, Math.max(0, splitQris));
  const remainingCashDueAfterQris = Math.max(0, grandTotal - normalizedSplitQris);
  const normalizedSplitCash = Math.min(splitCash, remainingCashDueAfterQris);
  const splitCashChange = Math.max(0, splitCash - remainingCashDueAfterQris);
  const splitTotal = splitCash + normalizedSplitQris;
  const isSplitValid = normalizedSplitQris <= grandTotal && splitTotal >= grandTotal;

  const cashDenominations = [1000, 2000, 5000, 10000, 20000, 50000, 100000];

  const activeQrisAmount =
    method === 'QRIS'
      ? grandTotal
      : method === 'SPLIT' && isSplitValid && normalizedSplitQris > 0
      ? normalizedSplitQris
      : 0;

  useEffect(() => {
    if (activeQrisAmount <= 0 || !ignoreStockEnabled) {
      setStockOverrideValidated(!ignoreStockEnabled || activeQrisAmount <= 0);
      setStockOverrideValidating(false);
      return;
    }
    let active = true;
    setStockOverrideValidated(false);
    setStockOverrideValidating(true);
    if (!stockOverrideToken) {
      setStockOverrideValidating(false);
      setQrisError('Otorisasi Abaikan Stok tidak tersedia. Minta otorisasi Owner ulang sebelum pembayaran QRIS.');
      onRequireOwnerReauth();
      return;
    }
    api.qris.validateStockOverride(stockOverrideToken)
      .then((res) => {
        if (!active) return;
        setStockOverrideValidated(res.success);
        if (!res.success) {
          setQrisError(res.message || 'Otorisasi Owner perlu diperbarui sebelum membuat QRIS.');
          onRequireOwnerReauth();
        }
      })
      .catch((err: any) => {
        if (!active) return;
        setQrisError(err.message || 'Gagal memeriksa otorisasi Owner sebelum membuat QRIS.');
        if (err.statusCode === 403 || err.statusCode === 409) onRequireOwnerReauth();
      })
      .finally(() => { if (active) setStockOverrideValidating(false); });
    return () => { active = false; };
  }, [activeQrisAmount, ignoreStockEnabled, stockOverrideToken, onRequireOwnerReauth]);

  const generateQrisIntent = useCallback(async (targetAmount: number) => {
    if (targetAmount <= 0 || !qrisDynamicEnabled) return;

    if (activeIntentIdRef.current && !activeIntentIdRef.current.startsWith('LOCAL-QRIS-')) {
      api.qris.cancelIntent(activeIntentIdRef.current).catch(() => {});
      activeIntentIdRef.current = null;
    }

    setQrisLoading(true);
    setQrisError('');
    setQrisImageUrl('');
    setAllowManualQrisConfirm(false);
    autoCompletedRef.current = false;

    const buildLocalOfflineIntent = async (): Promise<QrisIntentState> => {
      let cachedSettings: any = null;
      try {
        const raw = localStorage.getItem('ruang_temu_store_settings_cache');
        if (raw) cachedSettings = JSON.parse(raw);
      } catch {}

      const staticStr = (cachedSettings?.qris_static_string || '').trim() || DEFAULT_QRIS_STATIC;
      const baseAmount = Math.round(targetAmount);
      const id = `LOCAL-QRIS-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const activeTotals = new Set(readLocalQrisReservations().map((item) => Number(item.totalAmount)));
      let uniqueCode = 0;
      if (activeTotals.has(baseAmount)) {
        const offset = Math.floor(Math.random() * 99);
        for (let i = 0; i < 99; i++) {
          const candidateCode = ((i + offset) % 99) + 1;
          if (!activeTotals.has(baseAmount + candidateCode)) {
            uniqueCode = candidateCode;
            break;
          }
        }
        if (uniqueCode === 0) throw new Error('Semua nominal pembeda lokal sedang dipakai. Tunggu tagihan lain selesai atau kedaluwarsa.');
      }
      const totalAmount = baseAmount + uniqueCode;
      const qrString = toDynamicQris(staticStr, totalAmount);
      const merchantName = extractMerchantNameFromQris(staticStr);
      localStorage.setItem(
        LOCAL_QRIS_RESERVATIONS_KEY,
        JSON.stringify([...readLocalQrisReservations(), { id, totalAmount, expiresAt }]),
      );

      return {
        id,
        baseAmount,
        uniqueCode,
        totalAmount,
        qrString,
        merchantName,
        status: 'PENDING',
        expiresAt,
        isLocalFallback: true,
      };
    };

    try {
      if (ignoreStockEnabled) {
        if (!stockOverrideToken) throw { statusCode: 403, message: 'Otorisasi Abaikan Stok tidak tersedia. Minta otorisasi Owner ulang.' };
        const validation = await api.qris.validateStockOverride(stockOverrideToken);
        if (!validation.success) throw { statusCode: 409, message: validation.message || 'Otorisasi Owner perlu diperbarui.' };
      }
      let data: QrisIntentState;
      if (!isOnline) {
        data = await buildLocalOfflineIntent();
      } else {
        try {
          const res = await api.qris.createIntent({ amount: targetAmount });
          if (!res?.data?.id || !res.data.qrString) {
            throw new Error('Server tidak mengembalikan data QRIS yang valid.');
          }
          data = res.data;
        } catch (err: any) {
          if (err.statusCode === 403 || err.statusCode === 409) onRequireOwnerReauth();
          if (isNetworkOrServerDownError(err)) {
            data = await buildLocalOfflineIntent();
          } else {
            setQrisIntent(null);
            setQrisError(err?.message || 'Server menolak pembuatan QRIS. Periksa pengaturan atau nominal transaksi.');
            return;
          }
        }
      }

      activeIntentIdRef.current = data.id;
      setQrisIntent(data);
      const dataUrl = await QRCode.toDataURL(data.qrString, {
        width: 220,
        margin: 1,
        errorCorrectionLevel: 'M',
      });
      setQrisImageUrl(dataUrl);
      const diffSec = Math.max(0, Math.floor((new Date(data.expiresAt).getTime() - Date.now()) / 1000));
      setQrisCountdownSec(diffSec);
    } catch (err: any) {
      if (err.statusCode === 403 || err.statusCode === 409) onRequireOwnerReauth();
      setQrisError(err.message || 'Gagal membuat QRIS dinamis.');
      setQrisIntent(null);
    } finally {
      setQrisLoading(false);
    }
  }, [isOnline, qrisDynamicEnabled, ignoreStockEnabled, stockOverrideToken, onRequireOwnerReauth]);

  useEffect(() => {
    return () => {
      if (activeIntentIdRef.current && !activeIntentIdRef.current.startsWith('LOCAL-QRIS-')) {
        api.qris.cancelIntent(activeIntentIdRef.current).catch(() => {});
        activeIntentIdRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (activeQrisAmount <= 0 || !qrisDynamicEnabled || (ignoreStockEnabled && !stockOverrideValidated)) {
      if (activeIntentIdRef.current && !activeIntentIdRef.current.startsWith('LOCAL-QRIS-')) {
        api.qris.cancelIntent(activeIntentIdRef.current).catch(() => {});
        activeIntentIdRef.current = null;
      }
      setQrisIntent(null);
      setQrisImageUrl('');
      return;
    }

    const delayMs = method === 'SPLIT' ? 500 : 50;
    const timer = setTimeout(() => {
      generateQrisIntent(activeQrisAmount);
    }, delayMs);

    return () => clearTimeout(timer);
  }, [method, activeQrisAmount, generateQrisIntent, qrisDynamicEnabled, ignoreStockEnabled, stockOverrideValidated]);

  useEffect(() => {
    if (!socket) return;

    const handleQrisPaid = (payload: any) => {
      if (!payload?.intentId) return;
      setQrisIntent((prev) => {
        if (!prev || prev.id !== payload.intentId) return prev;
        return {
          ...prev,
          status: 'PAID',
          matchedApp: payload.matchedApp || prev.matchedApp,
          matchedAt: payload.matchedAt || new Date().toISOString(),
        };
      });
    };

    socket.on('qris:paid', handleQrisPaid);
    return () => {
      socket.off('qris:paid', handleQrisPaid);
    };
  }, [socket]);

  // Listener lokal dari Android BankNotificationListenerService.
  // Ini juga menjadi fallback ketika intent sudah dibuat di VPS tetapi koneksi VPS
  // terputus tepat saat notifikasi pembayaran diterima di HP kasir.
  useEffect(() => {
    if (typeof window === 'undefined' || !qrisIntent || qrisIntent.status !== 'PENDING') {
      return;
    }

    const handleLocalBankNotif = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail) return;
      let allowedAppsCsv: string | undefined;
      try {
        const cached = JSON.parse(localStorage.getItem('ruang_temu_store_settings_cache') || 'null');
        if (cached?.qris_allowed_apps) allowedAppsCsv = cached.qris_allowed_apps;
      } catch {}

      const parsed = parseLocalBankNotification({
        appSource: String(detail.app || detail.packageName || ''),
        rawText: `${detail.title || ''} ${detail.text || ''}`.trim(),
        allowedAppsCsv,
      });

      if (!parsed.ignored && parsed.amount && Math.round(parsed.amount) === Math.round(qrisIntent.totalAmount)) {
        if (qrisIntent.isLocalFallback) removeLocalQrisReservation(qrisIntent.id);
        setQrisIntent((prev) =>
          prev && prev.id === qrisIntent.id
            ? {
                ...prev,
                status: 'PAID',
                matchedApp: `${detail.app || 'Bank HP Kasir'} (Offline)`,
                matchedAt: new Date().toISOString(),
              }
            : prev
        );
      }
    };

    window.addEventListener('ruang-temu:local-bank-notif', handleLocalBankNotif);
    return () => {
      window.removeEventListener('ruang-temu:local-bank-notif', handleLocalBankNotif);
    };
  }, [qrisIntent]);

  useEffect(() => {
    if (!qrisIntent || qrisIntent.status !== 'PENDING' || qrisIntent.isLocalFallback) return;

    const pollInterval = setInterval(async () => {
      try {
        const res = await api.qris.getIntentStatus(qrisIntent.id);
        const latest = res.data;
        if (latest.status === 'PAID' || latest.status === 'EXPIRED' || latest.status === 'CANCELLED') {
          setQrisIntent((prev) =>
            prev && prev.id === latest.id
              ? {
                  ...prev,
                  status: latest.status,
                  matchedApp: latest.matchedApp,
                  matchedAt: latest.matchedAt,
                }
              : prev
          );
        }
      } catch {
        // Ignore transient poll failure
      }
    }, 1000);

    return () => clearInterval(pollInterval);
  }, [qrisIntent?.id, qrisIntent?.status]);

  useEffect(() => {
    if (!qrisIntent || qrisIntent.status !== 'PENDING') return;

    const tick = setInterval(() => {
      const remaining = Math.max(0, Math.floor((new Date(qrisIntent.expiresAt).getTime() - Date.now()) / 1000));
      setQrisCountdownSec(remaining);
      if (remaining <= 0) {
        if (qrisIntent.isLocalFallback) removeLocalQrisReservation(qrisIntent.id);
        setQrisIntent((prev) => (prev && prev.status === 'PENDING' ? { ...prev, status: 'EXPIRED' } : prev));
      }
    }, 1000);

    return () => clearInterval(tick);
  }, [qrisIntent?.id, qrisIntent?.status, qrisIntent?.expiresAt]);

  const submitPayment = useCallback(
    async (overrideRef?: string) => {
      setErrorMessage('');
      const isQrisPayment = method === 'QRIS' || (method === 'SPLIT' && normalizedSplitQris > 0);
      if (isQrisPayment && ignoreStockEnabled && !stockOverrideValidated) {
        setErrorMessage('Otorisasi Owner belum tervalidasi. QRIS belum dapat digunakan.');
        return;
      }
      if (qrisDynamicEnabled && isQrisPayment && qrisIntent?.status !== 'PAID' && allowManualQrisConfirm && !qrisIntent) {
        setErrorMessage('QRIS belum berhasil dibuat oleh server. Perbaiki koneksi atau pengaturan sebelum mengonfirmasi pembayaran.');
        return;
      }
      if (qrisDynamicEnabled && isQrisPayment && qrisIntent?.status !== 'PAID' && allowManualQrisConfirm && !refNumber.trim()) {
        setErrorMessage('Masukkan nomor referensi dari bukti pembayaran QRIS sebelum konfirmasi manual.');
        return;
      }
      setIsSubmitting(true);
      const effectiveRef = (overrideRef ?? refNumber).trim() || undefined;

      try {
        if (method === 'CASH') {
          if (cashReceived < grandTotal) {
            setErrorMessage('Uang tunai yang diterima kurang dari total pembayaran.');
            setIsSubmitting(false);
            return;
          }

          await onProcessPayment({
            paymentMethod: 'CASH',
            cashReceived,
            cashChange,
            payments: [
              {
                method: 'CASH',
                amount: grandTotal,
                cashReceived,
                cashChange,
              },
            ],
          });
        } else if (method === 'SPLIT') {
          if (splitQris > grandTotal) {
            setErrorMessage('Nominal QRIS pada pembayaran gabungan tidak boleh melebihi total belanja.');
            setIsSubmitting(false);
            return;
          }
          if (!isSplitValid) {
            setErrorMessage('Jumlah pembayaran gabungan (Tunai + QRIS) belum mencukupi total belanja.');
            setIsSubmitting(false);
            return;
          }

          const splitLegs: any[] = [];
          if (normalizedSplitCash > 0 || normalizedSplitQris === 0) {
            splitLegs.push({
              method: 'CASH',
              amount: normalizedSplitCash,
              cashReceived: splitCash,
              cashChange: splitCashChange,
            });
          }
          if (normalizedSplitQris > 0) {
            splitLegs.push({
              method: 'QRIS',
              amount: normalizedSplitQris,
              referenceNumber: effectiveRef,
            });
          }

          await onProcessPayment({
            paymentMethod: normalizedSplitCash > 0 ? 'CASH' : 'QRIS',
            cashReceived: splitCash > 0 ? splitCash : undefined,
            cashChange: splitCashChange,
            referenceNumber: effectiveRef,
            payments: splitLegs,
          });
        } else {
          await onProcessPayment({
            paymentMethod: method,
            referenceNumber: effectiveRef,
            payments: [
              {
                method,
                amount: grandTotal,
                referenceNumber: effectiveRef,
              },
            ],
          });
        }
        if (qrisIntent?.isLocalFallback) removeLocalQrisReservation(qrisIntent.id);
      } catch (err: any) {
        setErrorMessage(err.message || 'Terjadi kesalahan pemrosesan pembayaran.');
        setIsSubmitting(false);
      }
    },
    [
      method,
      cashReceived,
      grandTotal,
      cashChange,
      splitQris,
      isSplitValid,
      normalizedSplitCash,
      normalizedSplitQris,
      splitCash,
      splitCashChange,
      refNumber,
      qrisIntent?.status,
      qrisIntent,
      allowManualQrisConfirm,
      qrisDynamicEnabled,
      ignoreStockEnabled,
      stockOverrideValidated,
      onProcessPayment,
    ]
  );

  useEffect(() => {
    if (!qrisIntent || qrisIntent.status !== 'PAID' || autoCompletedRef.current || isSubmitting) return;
    if (method !== 'QRIS' && !(method === 'SPLIT' && isSplitValid && normalizedSplitQris > 0)) return;

    autoCompletedRef.current = true;
    activeIntentIdRef.current = null;
    const autoRef =
      refNumber.trim() ||
      `QRIS-AUTO-${qrisIntent.id.slice(0, 8)}${qrisIntent.uniqueCode > 0 ? ` (+${qrisIntent.uniqueCode})` : ''}`;

    void submitPayment(autoRef);
  }, [qrisIntent, method, isSplitValid, normalizedSplitQris, isSubmitting, refNumber, submitPayment]);

  const handleSubmit = () => submitPayment();

  const formatCountdown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div
      className="bo-modal-layer"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) triggerNudge();
      }}
    >
      <div
        className="bo-modal rt-payment-modal"
        role="dialog"
        aria-modal="true"
        style={{ maxWidth: '580px', width: '92%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="bo-modal-head">
          <h2>Pembayaran</h2>
          <button
            type="button"
            className={isNudged() ? 'close-attention-ring' : undefined}
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup"
          >
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="rt-payment-modal-body" style={{ flex: '1 1 auto', overflowY: 'auto', padding: '16px 18px' }}>
          {/* Total Tagihan */}
          <div
            className="rt-payment-methods"
            style={{
              padding: '14px 16px',
              backgroundColor: '#f6f8f5',
              borderRadius: '10px',
              border: '1px solid #dcdfd5',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '14px',
            }}
          >
            <div>
              <span style={{ fontSize: '11.5px', color: '#57695b', fontWeight: 700, letterSpacing: '0.03em' }}>TOTAL BAYAR</span>
              {claimedDownPayment > 0 && (
                <small style={{ display: 'block', color: '#15803d', fontSize: '11px', marginTop: '2px' }}>
                  Potongan DP: {rupiah(claimedDownPayment)}
                </small>
              )}
            </div>
            <b style={{ fontSize: '24px', color: '#1c2826', fontWeight: 800 }}>{rupiah(grandTotal)}</b>
          </div>

          {/* Catatan Khusus Pesanan (Global Order Note) */}
          {orderNote && (
            <div
              style={{
                padding: '9px 12px',
                backgroundColor: '#fffbeb',
                border: '1px solid #fde68a',
                borderRadius: '8px',
                marginBottom: '14px',
              }}
            >
              <span style={{ fontSize: '11px', fontWeight: 700, color: '#92400e', textTransform: 'uppercase' }}>
                Catatan {orderType === 'TAKEAWAY' ? '(Takeaway)' : tableNumber ? `(Meja ${tableNumber})` : ''}:{' '}
              </span>
              <span style={{ fontSize: '12.5px', color: '#78350f', fontWeight: 600 }}>
                &quot;{orderNote}&quot;
              </span>
            </div>
          )}

          {/* Payment Method Tabs */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(90px, 1fr))',
              gap: '6px',
              marginBottom: '16px',
            }}
          >
            {[
              { id: 'CASH', label: 'Tunai' },
              { id: 'QRIS', label: 'QRIS' },
              { id: 'DEBIT_CARD', label: 'Debit EDC' },
              { id: 'BANK_TRANSFER', label: 'Transfer' },
              { id: 'SPLIT', label: 'Gabungan' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMethod(m.id as any)}
                style={{
                  padding: '10px 8px',
                  borderRadius: '8px',
                  border: method === m.id ? '1.5px solid #57695b' : '1px solid #dcdfd5',
                  backgroundColor: method === m.id ? '#57695b' : '#ffffff',
                  color: method === m.id ? '#ffffff' : '#374151',
                  cursor: 'pointer',
                  fontWeight: 600,
                  fontSize: '12.5px',
                  transition: 'all 0.12s ease',
                }}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* CASH Form */}
          {method === 'CASH' && (
            <div className="cash-payment-panel">
              <label className="bo-field">
                <span style={{ fontWeight: 600 }}>Nominal Uang Tunai Diterima</span>
                <div style={{ position: 'relative' }}>
                  <span
                    style={{
                      position: 'absolute',
                      left: '14px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      fontSize: '18px',
                      fontWeight: 700,
                      color: '#57695b',
                      pointerEvents: 'none',
                    }}
                  >
                    Rp
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="0"
                    value={formatThousands(cashReceived)}
                    onChange={(e) => setCashReceived(parseThousands(e.target.value))}
                    autoFocus
                    style={{
                      fontSize: '18px',
                      fontWeight: 700,
                      padding: '10px 14px 10px 48px',
                      width: '100%',
                      border: '1.5px solid #57695b',
                      borderRadius: '8px',
                      outline: 'none',
                    }}
                  />
                </div>
              </label>

              {/* Tombol pecahan menambahkan uang ke nominal yang sudah diinput */}
              <div className="quick-cash" style={{ marginTop: '8px', marginBottom: '14px' }}>
                <button
                  type="button"
                  onClick={() => setCashReceived(grandTotal)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '6px',
                    border: '1px solid #b8cdbb',
                    backgroundColor: cashReceived === grandTotal ? '#eef6ef' : '#fff',
                    color: '#57695b',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Uang Pas
                </button>
                {cashDenominations.map((denomination) => (
                  <button
                    key={denomination}
                    type="button"
                    onClick={() => setCashReceived((current) => current + denomination)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      border: '1px solid #d1d1d1',
                      backgroundColor: '#fff',
                      color: '#333',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {rupiah(denomination)}
                  </button>
                ))}
              </div>

              {/* Change / Kembalian */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '12px 16px',
                  backgroundColor: '#f9f6ee',
                  border: '1px solid #e0d9cd',
                  borderRadius: '8px',
                }}
              >
                <span style={{ fontSize: '14px', fontWeight: 600, color: '#4a4a4a' }}>Uang Kembalian Kasir</span>
                <b style={{ fontSize: '20px', color: '#272727', fontWeight: 700 }}>{rupiah(cashChange)}</b>
              </div>
            </div>
          )}

          {/* QRIS Panel */}
          {method === 'QRIS' && qrisDynamicEnabled && (
            <div style={{ textAlign: 'center', padding: '12px 0' }}>
              <div
                style={{
                  display: 'inline-flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  padding: '14px',
                  borderRadius: '14px',
                  border: qrisIntent?.status === 'PAID' ? '2px solid #16a34a' : '1.5px solid #d7dfd9',
                  backgroundColor: '#ffffff',
                  boxShadow: '0 4px 14px rgba(0,0,0,0.05)',
                  marginBottom: '12px',
                  minWidth: '240px',
                }}
              >
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#57695b', letterSpacing: '0.06em', marginBottom: '6px' }}>
                  {qrisIntent?.merchantName ? `QRIS DINAMIS • ${qrisIntent.merchantName.toUpperCase()}` : 'QRIS DINAMIS'}
                </div>

                {qrisLoading ? (
                  <div style={{ width: '200px', height: '200px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6b7280', fontSize: '13px' }}>
                    Membuat QRIS Dinamis...
                  </div>
                ) : qrisError ? (
                  <div style={{ width: '200px', padding: '24px 12px', color: '#b91c1c', fontSize: '12px' }}>
                    {qrisError}
                    <button
                      type="button"
                      onClick={() => generateQrisIntent(grandTotal)}
                      style={{ display: 'block', margin: '10px auto 0', padding: '6px 12px', borderRadius: '6px', backgroundColor: '#57695b', color: '#fff', border: 'none', fontSize: '12px', cursor: 'pointer' }}
                    >
                      Coba Lagi
                    </button>
                  </div>
                ) : qrisImageUrl ? (
                  <div style={{ position: 'relative' }}>
                    <img
                      src={qrisImageUrl}
                      alt="QRIS Dinamis"
                      style={{
                        width: '200px',
                        height: '200px',
                        display: 'block',
                        opacity: qrisIntent?.status === 'EXPIRED' ? 0.3 : 1,
                      }}
                    />
                    {qrisIntent?.status === 'PAID' && (
                      <div
                        style={{
                          position: 'absolute',
                          inset: 0,
                          backgroundColor: 'rgba(22, 163, 74, 0.9)',
                          borderRadius: '8px',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#fff',
                          fontWeight: 700,
                          fontSize: '14px',
                        }}
                      >
                        <Icon name="check" size={36} />
                        <span>LUNAS TERDETEKSI</span>
                      </div>
                    )}
                  </div>
                ) : null}

                {qrisIntent && (
                  <div style={{ marginTop: '8px', width: '100%', borderTop: '1px dashed #e5e7eb', paddingTop: '8px' }}>
                    <div style={{ fontSize: '12px', color: '#6b7280' }}>
                      Nominal Tagihan: <b>{rupiah(qrisIntent.baseAmount)}</b>
                      {qrisIntent.uniqueCode > 0 && (
                        <span> + Kode Unik <b style={{ color: '#b45309' }}>{qrisIntent.uniqueCode}</b></span>
                      )}
                    </div>
                    <div style={{ fontSize: '17px', fontWeight: 800, color: '#1f2937', marginTop: '2px' }}>
                      Scan: {rupiah(qrisIntent.totalAmount)}
                    </div>
                  </div>
                )}
              </div>

              {/* Status Listener Bank HP Kasir */}
              <div style={{ maxWidth: '380px', margin: '0 auto 10px' }}>
                {qrisIntent?.status === 'PAID' ? (
                  <div style={{ padding: '8px 12px', borderRadius: '8px', backgroundColor: '#dcfce7', color: '#166534', fontSize: '12.5px', fontWeight: 700 }}>
                    Pembayaran QRIS terdeteksi ({qrisIntent.matchedApp || 'Bank Mitra'})! Menyelesaikan order...
                  </div>
                ) : qrisIntent?.status === 'EXPIRED' ? (
                  <div style={{ padding: '8px 12px', borderRadius: '8px', backgroundColor: '#fee2e2', color: '#991b1b', fontSize: '12.5px', fontWeight: 600 }}>
                    QRIS kedaluwarsa.{' '}
                    <button
                      type="button"
                      onClick={() => generateQrisIntent(grandTotal)}
                      style={{ textDecoration: 'underline', fontWeight: 700, background: 'none', border: 'none', color: '#991b1b', cursor: 'pointer' }}
                    >
                      Buat QR Baru
                    </button>
                  </div>
                ) : (
                  <div style={{ padding: '8px 12px', borderRadius: '8px', backgroundColor: qrisIntent?.isLocalFallback ? '#fffbeb' : '#f3f6f4', color: qrisIntent?.isLocalFallback ? '#92400e' : '#374151', fontSize: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <span>
                      {qrisIntent?.isLocalFallback
                        ? `Mode Offline VPS (${formatCountdown(qrisCountdownSec)}) · Cek mutasi HP kasir`
                        : `Menunggu notifikasi bank HP kasir... (${formatCountdown(qrisCountdownSec)})`}
                    </span>
                    <button
                      type="button"
                      onClick={() => generateQrisIntent(grandTotal)}
                      style={{ fontSize: '11.5px', fontWeight: 700, color: '#57695b', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}
                    >
                      Refresh QR
                    </button>
                  </div>
                )}
              </div>

              <div style={{ maxWidth: '340px', margin: '0 auto', textAlign: 'left' }}>
                <label style={{ display: 'block', marginBottom: '6px' }}>
                  <span style={{ fontSize: '12px', color: '#666', display: 'block', marginBottom: '4px' }}>
                    Nomor Referensi Transaksi (Opsional)
                  </span>
                  <input
                    type="text"
                    value={refNumber}
                    onChange={(e) => setRefNumber(e.target.value)}
                    placeholder="Referensi"
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      border: '1px solid #d1d1d1',
                      borderRadius: '6px',
                      fontSize: '13px',
                    }}
                  />
                </label>
                {qrisIntent?.status !== 'PAID' && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: '#6b7280', cursor: 'pointer', marginTop: '6px' }}>
                    <input
                      type="checkbox"
                      checked={allowManualQrisConfirm}
                      disabled={!qrisIntent || qrisLoading}
                      onChange={(e) => setAllowManualQrisConfirm(e.target.checked)}
                    />
                    <span>Konfirmasi setelah dana terlihat di aplikasi bank. Isi referensi transaksi terlebih dahulu.</span>
                  </label>
                )}
              </div>
            </div>
          )}

          {method === 'QRIS' && !qrisDynamicEnabled && !canUseQrisWithStockOverride && (
            <div style={{ padding: '18px 12px', borderRadius: '8px', backgroundColor: '#fffbeb', color: '#92400e', fontSize: '12.5px', textAlign: 'center' }}>
              {stockOverrideValidating ? 'Memeriksa otorisasi Owner sebelum menampilkan QRIS...' : qrisError || 'Otorisasi Owner perlu diperbarui sebelum QRIS ditampilkan.'}
            </div>
          )}
          {method === 'QRIS' && !qrisDynamicEnabled && canUseQrisWithStockOverride && (
            <div style={{ padding: '14px 12px', borderRadius: '8px', backgroundColor: '#f6f8f5', color: '#374151', fontSize: '12.5px', textAlign: 'center' }}>
              <img
                src="/ruang-temu-qris-static.jpeg"
                alt="QRIS statis Ruang Temu"
                style={{ display: 'block', width: 'min(100%, 280px)', height: 'auto', margin: '0 auto 12px', objectFit: 'contain', borderRadius: '8px' }}
              />
              Scan QRIS Ruang Temu, lalu pastikan pembayaran masuk sebelum menyelesaikan transaksi.
            </div>
          )}

          {/* DEBIT / EDC */}
          {method === 'DEBIT_CARD' && (
            <div style={{ padding: '14px 0' }}>
              <p style={{ fontSize: '13px', color: '#555', marginBottom: '14px' }}>
                Gesek atau tap kartu debit pada mesin EDC kasir sebesar <b style={{ color: '#57695b' }}>{rupiah(grandTotal)}</b>.
              </p>
              <label style={{ display: 'block' }}>
                <span style={{ fontSize: '13px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>
                  Nomor Approval Code / No. Kartu Terakhir
                </span>
                <input
                  type="text"
                  value={refNumber}
                  onChange={(e) => setRefNumber(e.target.value)}
                  placeholder="Referensi"
                  autoFocus
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    border: '1px solid #d1d1d1',
                    borderRadius: '8px',
                    fontSize: '14px',
                  }}
                />
              </label>
            </div>
          )}

          {/* BANK TRANSFER */}
          {method === 'BANK_TRANSFER' && (
            <div style={{ padding: '14px 0' }}>
              <p style={{ fontSize: '13px', color: '#555', marginBottom: '14px' }}>
                Verifikasi mutasi rekening kas RUANG TEMU (BCA / Mandiri) sebesar{' '}
                <b style={{ color: '#57695b' }}>{rupiah(grandTotal)}</b>.
              </p>
              <label style={{ display: 'block' }}>
                <span style={{ fontSize: '13px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>
                  Nama Pengirim / Referensi Bank
                </span>
                <input
                  type="text"
                  value={refNumber}
                  onChange={(e) => setRefNumber(e.target.value)}
                  placeholder="Pengirim"
                  autoFocus
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    border: '1px solid #d1d1d1',
                    borderRadius: '8px',
                    fontSize: '14px',
                  }}
                />
              </label>
            </div>
          )}

          {/* SPLIT PAYMENT */}
          {method === 'SPLIT' && (
            <div style={{ padding: '10px 0' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '12px' }}>
                <label>
                  <span style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>
                    Porsi Tunai (CASH)
                  </span>
                  <div style={{ position: 'relative' }}>
                    <span
                      style={{
                        position: 'absolute',
                        left: '10px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        fontSize: '12.5px',
                        fontWeight: 700,
                        color: '#57695b',
                        pointerEvents: 'none',
                      }}
                    >
                      Rp
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="0"
                      value={formatThousands(splitCash)}
                      onChange={(e) => {
                        const val = parseThousands(e.target.value);
                        setSplitCash(val);
                        if (splitQris === 0 && val <= grandTotal) {
                          setSplitQris(Math.max(0, grandTotal - val));
                        }
                      }}
                      style={{
                        width: '100%',
                        padding: '8px 12px 8px 34px',
                        border: '1px solid #d1d1d1',
                        borderRadius: '6px',
                        fontSize: '14px',
                        fontWeight: 700,
                        outline: 'none',
                      }}
                    />
                  </div>
                </label>
                <label>
                  <span style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '4px' }}>
                    Porsi QRIS / Non-Tunai
                  </span>
                  <div style={{ position: 'relative' }}>
                    <span
                      style={{
                        position: 'absolute',
                        left: '10px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        fontSize: '12.5px',
                        fontWeight: 700,
                        color: '#57695b',
                        pointerEvents: 'none',
                      }}
                    >
                      Rp
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="0"
                      value={formatThousands(splitQris)}
                      onChange={(e) => {
                        const val = Math.min(grandTotal, parseThousands(e.target.value));
                        setSplitQris(val);
                        setSplitCash(Math.max(0, grandTotal - val));
                      }}
                      style={{
                        width: '100%',
                        padding: '8px 12px 8px 34px',
                        border: '1px solid #d1d1d1',
                        borderRadius: '6px',
                        fontSize: '14px',
                        fontWeight: 700,
                        outline: 'none',
                      }}
                    />
                  </div>
                </label>
              </div>
              <div
                style={{
                  fontSize: '12px',
                  color: isSplitValid ? '#2d6a4f' : '#a32424',
                  fontWeight: 600,
                  backgroundColor: isSplitValid ? '#eef6ef' : '#fde8e8',
                  padding: '8px 12px',
                  borderRadius: '6px',
                }}
              >
                <div>
                  Tagihan {rupiah(grandTotal)} — Tunai masuk {rupiah(normalizedSplitCash)} + QRIS {rupiah(normalizedSplitQris)}
                  {!isSplitValid && ` (Kurang ${rupiah(grandTotal - splitTotal)})`}
                </div>
                {splitCashChange > 0 && (
                  <div style={{ marginTop: '3px', color: '#1b4332', fontWeight: 700 }}>
                    Kembalian Tunai: {rupiah(splitCashChange)} (Tunai diterima {rupiah(splitCash)})
                  </div>
                )}
              </div>

              {isSplitValid && normalizedSplitQris > 0 && (
                <div style={{ marginTop: '10px', padding: '12px', borderRadius: '10px', border: '1px solid #dce4de', backgroundColor: '#f8faf9', textAlign: 'center' }}>
                  {qrisError && <div style={{ color: '#b91c1c', fontSize: '12px', marginBottom: '8px' }}>{qrisError}</div>}
                  {qrisLoading ? (
                    <div style={{ fontSize: '12px', color: '#6b7280', padding: '16px 0' }}>Membuat QRIS Dinamis untuk porsi {rupiah(normalizedSplitQris)}...</div>
                  ) : qrisImageUrl && qrisIntent ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', textAlign: 'left' }}>
                      <img src={qrisImageUrl} alt="QRIS Split" style={{ width: '110px', height: '110px', borderRadius: '8px', border: '1px solid #e5e7eb', backgroundColor: '#fff' }} />
                      <div style={{ flex: 1, fontSize: '12px' }}>
                        <div style={{ fontWeight: 700, color: '#1f2937' }}>
                          Scan QRIS: {rupiah(qrisIntent.totalAmount)}
                        </div>
                        {qrisIntent.uniqueCode > 0 && (
                          <div style={{ color: '#6b7280', marginTop: '2px' }}>
                            Porsi {rupiah(qrisIntent.baseAmount)} + Kode Unik <b style={{ color: '#b45309' }}>{qrisIntent.uniqueCode}</b>
                          </div>
                        )}
                        <div style={{ marginTop: '6px', fontWeight: 600, color: qrisIntent.status === 'PAID' ? '#166534' : qrisIntent.isLocalFallback ? '#92400e' : '#4b5563' }}>
                          {qrisIntent.status === 'PAID'
                            ? `Lunas (${qrisIntent.matchedApp || 'Bank Mitra'})! Memproses...`
                            : qrisIntent.isLocalFallback
                            ? `Mode Offline (${formatCountdown(qrisCountdownSec)})`
                            : `Menunggu notifikasi bank (${formatCountdown(qrisCountdownSec)})`}
                        </div>
                        {qrisIntent.status !== 'PAID' && (
                          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: '#6b7280', cursor: 'pointer', marginTop: '6px' }}>
                            <input
                              type="checkbox"
                              checked={allowManualQrisConfirm}
                              disabled={!qrisIntent || qrisLoading}
                              onChange={(e) => setAllowManualQrisConfirm(e.target.checked)}
                            />
                            <span>Konfirmasi setelah dana terlihat di aplikasi bank. Isi referensi transaksi terlebih dahulu.</span>
                          </label>
                        )}
                      </div>
                    </div>
                  ) : null}
                  <label style={{ display: 'block', textAlign: 'left', marginTop: '8px', fontSize: '11px', color: '#666' }}>
                    Referensi Transaksi QRIS{allowManualQrisConfirm && qrisIntent?.status !== 'PAID' ? ' (wajib)' : ' (opsional)'}
                    <input
                      type="text"
                      value={refNumber}
                      onChange={(e) => setRefNumber(e.target.value)}
                      placeholder="Referensi dari aplikasi bank"
                      style={{ width: '100%', marginTop: '4px', padding: '7px 9px', border: '1px solid #d1d1d1', borderRadius: '6px', fontSize: '12px' }}
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          {errorMessage && (
            <div
              style={{
                marginTop: '12px',
                padding: '8px 12px',
                backgroundColor: '#fde8e8',
                color: '#a32424',
                borderRadius: '6px',
                fontSize: '13px',
              }}
            >
              {errorMessage}
            </div>
          )}
        </div>

        <footer className="modal-actions rt-payment-actions" style={{ padding: '14px 20px', borderTop: '1px solid #eee' }}>
          <button type="button" onClick={onClose} disabled={isSubmitting}>
            Kembali ke Kasir
          </button>
          <button
            type="button"
            className="bo-primary"
            disabled={
              isSubmitting ||
              (method === 'CASH' && cashReceived < grandTotal) ||
              ((method === 'QRIS' || (method === 'SPLIT' && normalizedSplitQris > 0)) && !canUseQrisWithStockOverride) ||
              (method === 'QRIS' && qrisDynamicEnabled && qrisIntent?.status !== 'PAID' && (!allowManualQrisConfirm || !qrisIntent)) ||
              (method === 'SPLIT' && (!isSplitValid || (qrisDynamicEnabled && normalizedSplitQris > 0 && qrisIntent?.status !== 'PAID' && (!allowManualQrisConfirm || !qrisIntent))))
            }
            onClick={handleSubmit}
          >
            {isSubmitting ? (
              'Memproses Transaksi...'
            ) : qrisDynamicEnabled && (method === 'QRIS' || (method === 'SPLIT' && normalizedSplitQris > 0)) && qrisIntent?.status !== 'PAID' && (!allowManualQrisConfirm || !qrisIntent) ? (
              'Menunggu Notifikasi Bank...'
            ) : (
              <>
                <Icon name="check" size={18} />
                Selesaikan Transaksi ({rupiah(grandTotal)})
              </>
            )}
          </button>
        </footer>
      </div>
    </div>
  );
}
