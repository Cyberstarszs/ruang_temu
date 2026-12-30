'use client';

import React, { useState, useRef, useEffect } from 'react';
import { useShift } from '@/context/ShiftContext';
import { useAuth } from '@/context/AuthContext';
import { rupiah, formatDateTime, formatThousands, parseThousands } from '@/lib/utils';
import { Icon } from '@/components/common/Icons';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Camera,
  Check,
  Coins,
  Droplets,
  Flame,
  Image as ImageIcon,
  Milk,
  Snowflake,
  Sparkles,
} from 'lucide-react';
import { api } from '@/lib/api';
import { NO_SAVE_PASSWORD_ATTRS } from '@/lib/noPasswordPopup';
import { useCloseButtonNudge } from '@/lib/useCloseButtonNudge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

// 1. OPEN SHIFT MODAL (MANDATORY ON FIRST LOGIN + SAME-DAY SHIFT HANDOVER CONTROL)
export function OpenShiftModal({
  onClose,
  isMandatory = false,
}: {
  onClose: () => void;
  isMandatory?: boolean;
}) {
  const { openShift } = useShift();
  const { user, logout } = useAuth();
  const [openingCash, setOpeningCash] = useState<number>(500000);
  const [handoverInfo, setHandoverInfo] = useState<any>(null);
  const [loadingHandover, setLoadingHandover] = useState<boolean>(true);
  const [openingNotes, setOpeningNotes] = useState<string>('');
  const [managerPin, setManagerPin] = useState<string>('');
  const [serverRequiresPin, setServerRequiresPin] = useState<boolean>(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { isNudged, triggerNudge } = useCloseButtonNudge();

  const quickFloats = [200000, 300000, 500000, 1000000];

  useEffect(() => {
    let mounted = true;
    setLoadingHandover(true);
    api.shifts
      .getHandoverInfo()
      .then((res) => {
        if (!mounted || !res.success || !res.data) return;
        setHandoverInfo(res.data);
        if (res.data.isHandoverRequired) {
          // Kasir Shift 2+ wajib menghitung fisik sendiri mulai dari 0 (tidak otomatis terisi agar benar-benar dicek)
          setOpeningCash(0);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoadingHandover(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const isHandover = Boolean(handoverInfo?.isHandoverRequired);
  const expectedOpeningCash =
    isHandover && handoverInfo?.expectedOpeningCash !== null && handoverInfo?.expectedOpeningCash !== undefined
      ? Number(handoverInfo.expectedOpeningCash)
      : null;

  const countedPhysicalCash = openingCash;
  const handoverDiff = expectedOpeningCash !== null ? countedPhysicalCash - expectedOpeningCash : 0;
  const needsOwnerPin = (isHandover && handoverDiff !== 0) || serverRequiresPin;

  // A previous submit can set serverRequiresPin while the cashier is still
  // correcting the counted amount. Once the live reconciliation is balanced,
  // clear that stale flag so Rp0 vs Rp0 can be opened without authorization.
  useEffect(() => {
    if (serverRequiresPin && (!isHandover || handoverDiff === 0)) {
      setServerRequiresPin(false);
      setError('');
    }
  }, [serverRequiresPin, isHandover, handoverDiff]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (countedPhysicalCash < 0) {
      setError('Nominal uang kas fisik tidak boleh minus.');
      return;
    }

    if (needsOwnerPin) {
      if (!managerPin.trim() || managerPin.trim().length < 4) {
        setError('Terdeteksi selisih saldo serah terima. PIN Owner (minimal 4 digit) wajib diisi.');
        return;
      }
      if (!openingNotes.trim()) {
        setError('Catatan alasan selisih saldo serah terima wajib diisi.');
        return;
      }
    }

    try {
      setLoading(true);
      const res = await openShift({
        countedOpeningCash: countedPhysicalCash,
        openingNotes: openingNotes.trim() || undefined,
        managerPin: needsOwnerPin ? managerPin.trim() || undefined : undefined,
      });
      if (res.success) {
        onClose();
      } else {
        if (res.requiresManagerPin) {
          setServerRequiresPin(true);
        }
        setError(res.message || 'Gagal membuka sif kasir.');
      }
    } catch (err: any) {
      setError(err.message || 'Gagal membuka sif kasir.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="bo-modal-layer"
      style={{ zIndex: 1200 }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isMandatory && !loading) triggerNudge();
      }}
    >
      <div
        className="bo-modal"
        role="dialog"
        aria-modal="true"
        style={{ maxWidth: isHandover ? '560px' : '480px', width: '92%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="bo-modal-head">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h2>{isMandatory ? 'Buka Sif Kasir' : 'Buka Sif Baru'}</h2>
              {handoverInfo?.nextShiftSequence && (
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: '999px',
                    backgroundColor: '#edf3ee',
                    color: '#57695b',
                  }}
                >
                  Shift {handoverInfo.nextShiftSequence}
                </span>
              )}
            </div>
            {isMandatory && (
              <p>
                Halo {user?.name || 'Kasir'},{' '}
                {isHandover
                  ? 'hitung uang fisik di laci untuk serah terima dari shift sebelumnya.'
                  : 'masukkan modal awal laci kasir.'}
              </p>
            )}
          </div>
          {!isMandatory && (
            <button
              type="button"
              className={isNudged() ? 'close-attention-ring' : undefined}
              disabled={loading}
              onClick={onClose}
              aria-label="Tutup"
            >
              <Icon name="close" size={18} />
            </button>
          )}
        </header>

        <form onSubmit={handleSubmit} autoComplete="off" style={{ flex: '1 1 auto', overflowY: 'auto', padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {error && (
            <div
              style={{
                padding: '10px 12px',
                backgroundColor: '#fde8e8',
                color: '#a32424',
                borderRadius: '8px',
                fontSize: '12.5px',
                border: '1px solid #fecaca',
              }}
            >
              {error}
            </div>
          )}

          {loadingHandover ? (
            <div style={{ padding: '14px', textAlign: 'center', fontSize: '12.5px', color: '#64748b' }}>
              Memeriksa saldo akhir shift sebelumnya...
            </div>
          ) : (
            <>
              {/* Peringatan jika ada shift kasir lain hari ini yang belum ditutup */}
              {handoverInfo?.activeOtherShift && (
                <div
                  style={{
                    padding: '10px 12px',
                    backgroundColor: '#fffbeb',
                    border: '1px solid #fde68a',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#92400e',
                    lineHeight: 1.4,
                  }}
                >
                  ⚠️ <b>Perhatian:</b> Shift {handoverInfo.activeOtherShift.shift_sequence} atas nama{' '}
                  <b>{handoverInfo.activeOtherShift.cashier_name}</b> masih berstatus <b>AKTIF</b>. Pastikan shift tersebut
                  ditutup terlebih dahulu agar saldo akhir serah terima terbaca otomatis.
                </div>
              )}

              {/* KONTROL SALDO ANTAR-SHIFT (Jika sudah ada shift tutup di hari yang sama) */}
              {isHandover && handoverInfo?.previousShift ? (
                <>
                  <div
                    style={{
                      padding: '12px 14px',
                      backgroundColor: '#f3f6f3',
                      border: '1.5px solid #cbd9cd',
                      borderRadius: '10px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#57695b', textTransform: 'uppercase' }}>
                        Kontrol Saldo Antar-Shift
                      </span>
                      <span style={{ fontSize: '11px', color: '#64748b' }}>
                        Tutup: {handoverInfo.previousShift.closed_at ? formatDateTime(handoverInfo.previousShift.closed_at) : '-'}
                      </span>
                    </div>
                    <div style={{ fontSize: '12px', color: '#334155' }}>
                      Serah terima dari <b>Shift {handoverInfo.previousShift.shift_sequence}</b> ({handoverInfo.previousShift.cashier_name})
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        paddingTop: '6px',
                        borderTop: '1px dashed #cbd9cd',
                      }}
                    >
                      <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#1e293b' }}>
                        Saldo Akhir Shift Sebelumnya (Otomatis Saldo Awal):
                      </span>
                      <b style={{ fontSize: '16px', color: '#1e293b' }}>
                        {rupiah(expectedOpeningCash || 0)}
                      </b>
                    </div>
                  </div>

                  {/* Input Total Uang Fisik di Laci */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '13px', fontWeight: 700, color: '#1e293b' }}>
                      Input & Cek Uang Fisik di Laci (Wajib)
                    </span>
                  </div>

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
                      value={formatThousands(openingCash)}
                      onChange={(e) => {
                        setOpeningCash(parseThousands(e.target.value));
                        setError('');
                      }}
                      autoFocus
                      required
                      placeholder="0"
                      style={{
                        width: '100%',
                        padding: '12px 14px 12px 48px',
                        border: '1.5px solid #57695b',
                        borderRadius: '8px',
                        fontSize: '20px',
                        fontWeight: 700,
                        color: '#272727',
                        outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>

                  {/* Perhitungan Selisih Live */}
                  <div
                    style={{
                      padding: '10px 14px',
                      borderRadius: '10px',
                      backgroundColor: handoverDiff === 0 ? '#f0fdf4' : handoverDiff > 0 ? '#eff6ff' : '#fef2f2',
                      border: `1.5px solid ${handoverDiff === 0 ? '#86efac' : handoverDiff > 0 ? '#93c5fd' : '#fca5a5'}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                      fontSize: '12.5px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                      <span>Total Uang Fisik Diinput:</span>
                      <b>{rupiah(countedPhysicalCash)}</b>
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontWeight: 700,
                        color: handoverDiff === 0 ? '#15803d' : handoverDiff > 0 ? '#1d4ed8' : '#b91c1c',
                      }}
                    >
                      <span>Selisih dengan Saldo Shift Sebelumnya:</span>
                      <span>
                        {handoverDiff === 0
                          ? 'Rp 0 (Cocok / Seimbang)'
                          : handoverDiff > 0
                          ? `+${rupiah(handoverDiff)} (Lebih)`
                          : `-${rupiah(Math.abs(handoverDiff))} (Kurang)`}
                      </span>
                    </div>
                  </div>

                  {/* Panel Otorisasi PIN Owner + Catatan jika ada selisih */}
                  {needsOwnerPin && (
                    <div
                      style={{
                        padding: '12px 14px',
                        backgroundColor: '#fffbeb',
                        border: '1.5px solid #f59e0b',
                        borderRadius: '8px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <b style={{ fontSize: '12.5px', color: '#92400e' }}>
                        ⚠️ Otorisasi PIN Owner & Catatan Selisih Diperlukan
                      </b>
                      <p style={{ fontSize: '11.5px', color: '#78350f', margin: 0 }}>
                        Jumlah uang fisik berbeda dengan saldo akhir shift sebelumnya. Panggil Owner untuk memasukkan PIN dan isi alasan selisih di bawah.
                      </p>
                      <input
                        {...NO_SAVE_PASSWORD_ATTRS}
                        className="masked-secret-input"
                        inputMode="numeric"
                        maxLength={6}
                        value={managerPin}
                        onChange={(e) => setManagerPin(e.target.value)}
                        placeholder="PIN"
                        style={{
                          width: '100%',
                          padding: '8px 12px',
                          border: '1.5px solid #d97706',
                          borderRadius: '6px',
                          fontSize: '14px',
                          fontWeight: 700,
                          letterSpacing: '2px',
                          backgroundColor: '#ffffff',
                          outline: 'none',
                          boxSizing: 'border-box',
                        }}
                      />
                      <input
                        type="text"
                        value={openingNotes}
                        onChange={(e) => setOpeningNotes(e.target.value)}
                        placeholder="Alasan"
                        style={{
                          width: '100%',
                          padding: '8px 12px',
                          border: '1px solid #f59e0b',
                          borderRadius: '6px',
                          fontSize: '12.5px',
                          backgroundColor: '#ffffff',
                          outline: 'none',
                          boxSizing: 'border-box',
                        }}
                      />
                    </div>
                  )}
                </>
              ) : (
                <>
                  {/* SHIFT 1 HARI INI: Input Modal Awal Standar */}
                  {handoverInfo?.lastHistoricalClosedShift && (
                    <div
                      style={{
                        padding: '8px 12px',
                        backgroundColor: '#f8fafc',
                        border: '1px solid #e2e8f0',
                        borderRadius: '8px',
                        fontSize: '11.5px',
                        color: '#475569',
                      }}
                    >
                      ℹ️ Shift pertama hari ini. (Referensi saldo tutup shift hari sebelumnya:{' '}
                      <b>{rupiah(handoverInfo.lastHistoricalClosedShift.blind_counted_cash)}</b>)
                    </div>
                  )}

                  <label style={{ display: 'block' }}>
                    <span style={{ fontSize: '13px', fontWeight: 600, color: '#4a4a4a', display: 'block', marginBottom: '6px' }}>
                      Modal Uang Awal di Laci Kasir (Cek Fisik)
                    </span>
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
                        value={formatThousands(openingCash)}
                        onChange={(e) => setOpeningCash(parseThousands(e.target.value))}
                        autoFocus
                        required
                        placeholder="0"
                        style={{
                          width: '100%',
                          padding: '12px 14px 12px 48px',
                          border: '1.5px solid #57695b',
                          borderRadius: '8px',
                          fontSize: '20px',
                          fontWeight: 700,
                          color: '#272727',
                          outline: 'none',
                          boxSizing: 'border-box',
                        }}
                      />
                    </div>
                  </label>

                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {quickFloats.map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setOpeningCash(val)}
                        style={{
                          padding: '6px 12px',
                          borderRadius: '6px',
                          border: '1px solid #d1d1d1',
                          backgroundColor: openingCash === val ? '#eef6ef' : '#fff',
                          color: openingCash === val ? '#57695b' : '#333',
                          fontWeight: 600,
                          fontSize: '12px',
                          cursor: 'pointer',
                        }}
                      >
                        {rupiah(val)}
                      </button>
                    ))}
                  </div>

                  <p style={{ fontSize: '12px', color: '#666', lineHeight: 1.4, margin: 0 }}>
                    Uang modal awal ini wajib dihitung fisik saat mulai bertugas dan akan menjadi acuan saat tutup sif serta serah terima sif berikutnya di hari yang sama.
                  </p>
                </>
              )}
            </>
          )}

          <div className="modal-actions" style={{ marginTop: '8px' }}>
            {isMandatory ? (
              <button
                type="button"
                onClick={() => logout()}
                style={{ color: '#a32424' }}
              >
                Batal & Keluar Akun
              </button>
            ) : (
              <button type="button" onClick={onClose} disabled={loading}>
                Batal
              </button>
            )}

            <button type="submit" className="bo-primary" disabled={loading || loadingHandover}>
              {loading
                ? 'Membuka Sif...'
                : needsOwnerPin
                ? 'Verifikasi PIN & Buka Sif'
                : 'Konfirmasi Buka Sif Kasir'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// 2. SHIFT RECAP MODAL
export function ShiftRecapModal({ onClose }: { onClose: () => void }) {
  const { shift, summary, refreshShift } = useShift();
  const [movements, setMovements] = useState<any[]>([]);
  const [loadingMovements, setLoadingMovements] = useState(false);
  const [viewingReceipt, setViewingReceipt] = useState<string | null>(null);

  useEffect(() => {
    if (!shift?.id) return;
    refreshShift();
    setLoadingMovements(true);
    api.shifts
      .getMovements(shift.id)
      .then((res) => {
        if (res.success && res.data) {
          setMovements(res.data);
        }
      })
      .catch((err) => console.error('Failed to load movements:', err))
      .finally(() => setLoadingMovements(false));
  }, [shift?.id, refreshShift]);

  const openingCashVal = Number(summary?.openingCash ?? shift?.opening_cash ?? 0);
  const cashInVal = Number(
    summary?.totalCashIn ??
      movements
        .filter((m) => m.type === 'CASH_IN' && (m.payment_channel || 'CASH') === 'CASH')
        .reduce((s, m) => s + Number(m.amount || 0), 0)
  );
  const cashOutVal = Number(
    summary?.totalCashOut ??
      movements
        .filter((m) => m.type === 'CASH_OUT' && (m.payment_channel || 'CASH') === 'CASH')
        .reduce((s, m) => s + Number(m.amount || 0), 0)
  );
  const cashSalesVal = Number(summary?.cashSalesTotal || 0);
  const expectedCashVal = Number(
    summary?.expectedCash ?? (openingCashVal + cashInVal - cashOutVal + cashSalesVal)
  );

  const openingNonCashVal = Number(summary?.openingNonCash || 0);
  const nonCashInVal = Number(
    summary?.totalNonCashIn ??
      movements
        .filter((m) => m.type === 'CASH_IN' && m.payment_channel === 'NON_CASH')
        .reduce((s, m) => s + Number(m.amount || 0), 0)
  );
  const nonCashOutVal = Number(
    summary?.totalNonCashOut ??
      movements
        .filter((m) => m.type === 'CASH_OUT' && m.payment_channel === 'NON_CASH')
        .reduce((s, m) => s + Number(m.amount || 0), 0)
  );
  const nonCashSalesVal = Number(summary?.nonCashSalesTotal || 0);
  const qrisSalesVal = Number(summary?.qrisSalesTotal || 0);
  const debitCardSalesVal = Number(summary?.debitCardSalesTotal || 0);
  const bankTransferSalesVal = Number(summary?.bankTransferSalesTotal || 0);
  const expectedNonCashVal = Number(
    summary?.expectedNonCash ?? (openingNonCashVal + nonCashInVal - nonCashOutVal + nonCashSalesVal)
  );

  return (
    <div className="bo-modal-layer" onClick={onClose}>
      <div
        className="bo-modal"
        role="dialog"
        aria-modal="true"
        style={{ maxWidth: '660px', width: '94%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="bo-modal-head">
          <div>
            <h2>Rekap Sif {shift?.shift_sequence ? `(${`Shift ${shift.shift_sequence}`})` : ''}</h2>
            <p>{shift ? formatDateTime(shift.opened_at) : '—'}</p>
          </div>
          <button onClick={onClose} aria-label="Tutup">
            <Icon name="close" size={18} />
          </button>
        </header>

        <div style={{ flex: '1 1 auto', overflowY: 'auto', padding: '18px 20px' }}>
          <div className="shift-recap-grid">
            <span>
              Modal Awal Laci
              <b>{rupiah(shift?.opening_cash)}</b>
            </span>
            <span>
              Total Transaksi Selesai
              <b>{summary?.orderCount || 0} struk</b>
            </span>
            <span>
              Kasir Penanggung Jawab
              <b>{shift?.cashier_name || 'Kasir'}</b>
            </span>
            <span>
              Status Sif
              <b style={{ color: '#2d6a4f' }}>AKTIF BERJALAN</b>
            </span>
          </div>

          {/* Keterangan Kas Tunai Akhir & Rekap Non-Tunai */}
          <div
            style={{
              marginTop: '14px',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
              gap: '10px',
            }}
          >
            {/* Card 1: Kas Tunai Akhir */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '10px',
                background: '#f0fdf4',
                border: '1px solid #bbf7d0',
                display: 'flex',
                flexDirection: 'column',
                gap: '5px',
                fontSize: '12px',
              }}
            >
              <div style={{ fontSize: '12px', fontWeight: 800, color: '#166534', marginBottom: '2px' }}>
                Keterangan Kas Tunai Akhir
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#334155' }}>
                <span>Kas Awal</span>
                <b>{rupiah(openingCashVal)}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#15803d' }}>
                <span>(+) Kas Masuk (Tunai)</span>
                <b>+{rupiah(cashInVal)}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#b91c1c' }}>
                <span>(-) Kas Keluar (Tunai)</span>
                <b>-{rupiah(cashOutVal)}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#15803d' }}>
                <span>(+) Hasil Penjualan Produk</span>
                <b>+{rupiah(cashSalesVal)}</b>
              </div>
              <div style={{ height: '1px', background: '#bbf7d0', margin: '3px 0' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 800, color: '#14532d' }}>Kas Tunai Akhir</span>
                <b style={{ fontSize: '14.5px', fontWeight: 800, color: '#15803d' }}>{rupiah(expectedCashVal)}</b>
              </div>
            </div>

            {/* Card 2: Rekap Non-Tunai */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '10px',
                background: '#f0f9ff',
                border: '1px solid #bae6fd',
                display: 'flex',
                flexDirection: 'column',
                gap: '5px',
                fontSize: '12px',
              }}
            >
              <div style={{ fontSize: '12px', fontWeight: 800, color: '#0369a1', marginBottom: '2px' }}>
                Rekap Non-Tunai
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#334155' }}>
                <span>Kas Awal (Non-Tunai)</span>
                <b>{rupiah(openingNonCashVal)}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#0284c7' }}>
                <span>(+) Kas Masuk (Non-Tunai)</span>
                <b>+{rupiah(nonCashInVal)}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#b91c1c' }}>
                <span>(-) Kas Keluar (Non-Tunai)</span>
                <b>-{rupiah(nonCashOutVal)}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#0284c7' }}>
                <span>(+) Hasil Penjualan Produk</span>
                <b>+{rupiah(nonCashSalesVal)}</b>
              </div>
              {(qrisSalesVal > 0 || debitCardSalesVal > 0 || bankTransferSalesVal > 0) && (
                <div style={{ fontSize: '10.5px', color: '#475569', paddingLeft: '6px', lineHeight: 1.35 }}>
                  {qrisSalesVal > 0 && `QRIS: ${rupiah(qrisSalesVal)} `}
                  {debitCardSalesVal > 0 && `· Debit/EDC: ${rupiah(debitCardSalesVal)} `}
                  {bankTransferSalesVal > 0 && `· Transfer: ${rupiah(bankTransferSalesVal)}`}
                </div>
              )}
              <div style={{ height: '1px', background: '#bae6fd', margin: '3px 0' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 800, color: '#0c4a6e' }}>Kas Non-Tunai Akhir</span>
                <b style={{ fontSize: '14.5px', fontWeight: 800, color: '#0369a1' }}>{rupiah(expectedNonCashVal)}</b>
              </div>
            </div>
          </div>

          {/* Ringkasan Jurnal Mutasi Kas Sif Ini */}
          <div
            style={{
              marginTop: '10px',
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: '8px',
            }}
          >
            <div style={{ padding: '8px 10px', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
              <span style={{ fontSize: '10.5px', color: '#166534', display: 'block', fontWeight: 600 }}>Total Mutasi Masuk</span>
              <b style={{ fontSize: '12.5px', color: '#15803d' }}>
                +{rupiah(movements.filter((m) => m.type === 'CASH_IN').reduce((s, m) => s + Number(m.amount || 0), 0))}
              </b>
            </div>
            <div style={{ padding: '8px 10px', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
              <span style={{ fontSize: '10.5px', color: '#991b1b', display: 'block', fontWeight: 600 }}>Total Mutasi Keluar</span>
              <b style={{ fontSize: '12.5px', color: '#b91c1c' }}>
                -{rupiah(movements.filter((m) => m.type === 'CASH_OUT').reduce((s, m) => s + Number(m.amount || 0), 0))}
              </b>
            </div>
            <div style={{ padding: '8px 10px', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
              <span style={{ fontSize: '10.5px', color: '#475569', display: 'block', fontWeight: 600 }}>Frekuensi Mutasi</span>
              <b style={{ fontSize: '12.5px', color: '#1e293b' }}>{movements.length} catatan</b>
            </div>
          </div>

          {/* Riwayat Mutasi Kas Sif Ini (Pengeluaran & Kas Masuk) */}
          <div style={{ marginTop: '16px' }}>
            <span style={{ fontSize: '13px', fontWeight: 700, color: '#1e293b', display: 'block', marginBottom: '8px' }}>
              Riwayat Kas Masuk & Kas Keluar (Petty Cash):
            </span>
            {loadingMovements ? (
              <p style={{ fontSize: '12px', color: '#64748b', margin: '6px 0' }}>Memuat mutasi kas...</p>
            ) : movements.length === 0 ? (
              <p style={{ fontSize: '12px', color: '#94a3b8', fontStyle: 'italic', margin: '6px 0' }}>
                Belum ada mutasi kas masuk / pengeluaran tercatat pada sif ini.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '180px', overflowY: 'auto' }}>
                {movements.map((m) => {
                  const isCashIn = m.type === 'CASH_IN';
                  const isNonCash = (m.payment_channel || 'CASH') === 'NON_CASH';
                  return (
                    <div
                      key={m.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 10px',
                        background: '#f8fafc',
                        border: '1px solid #e2e8f0',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                        <span
                          style={{
                            padding: '2px 6px',
                            borderRadius: '4px',
                            background: isCashIn ? '#dcfce7' : '#fee2e2',
                            color: isCashIn ? '#15803d' : '#b91c1c',
                            fontWeight: 700,
                            fontSize: '10.5px',
                            flexShrink: 0,
                          }}
                        >
                          {isCashIn ? '+ Masuk' : '- Keluar'}
                        </span>
                        <span
                          style={{
                            padding: '2px 6px',
                            borderRadius: '4px',
                            background: isNonCash ? '#e0f2fe' : '#edf3ee',
                            color: isNonCash ? '#0369a1' : '#57695b',
                            fontWeight: 700,
                            fontSize: '10px',
                            flexShrink: 0,
                          }}
                        >
                          {isNonCash ? 'Non-Tunai' : 'Tunai'}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <b style={{ color: '#1e293b', display: 'block', fontSize: '12px' }}>{m.category}</b>
                          {m.recipient_owner_name && <small style={{ color: '#57695b', display: 'block', fontWeight: 600 }}>Disetor ke: {m.recipient_owner_name}</small>}
                          <small style={{ color: '#64748b', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {m.description || '-'}
                          </small>
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                        {m.receipt_url && (
                          <button
                            type="button"
                            onClick={() => setViewingReceipt(m.receipt_url)}
                            style={{
                              padding: '2px 7px',
                              borderRadius: '4px',
                              background: '#edf3ee',
                              border: '1px solid #cbd5e1',
                              color: '#57695b',
                              fontSize: '11px',
                              fontWeight: 600,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px',
                            }}
                            title="Lihat foto nota"
                          >
                            <Icon name="receipt" size={11} />
                            Foto
                          </button>
                        )}
                        <b style={{ color: isCashIn ? '#15803d' : '#b91c1c', fontSize: '12.5px' }}>
                          {isCashIn ? '+' : '-'}{rupiah(m.amount)}
                        </b>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div
            style={{
              marginTop: '14px',
              padding: '11px 12px',
              backgroundColor: '#f3f6f3',
              borderRadius: '8px',
              fontSize: '11.5px',
              color: '#4a4a4a',
              lineHeight: 1.45,
            }}
          >
            Akumulasi <b>Kas Tunai Akhir</b> dan <b>Rekap Non-Tunai</b> dihitung otomatis dari{' '}
            <b>Kas Awal + Kas Masuk - Kas Keluar + Hasil Penjualan Produk</b> pada sif aktif ini. Saat menutup sif,
            hitung dan masukkan jumlah uang tunai riil di laci kasir untuk rekonsiliasi fisik.
          </div>
        </div>

        <footer className="modal-actions" style={{ padding: '14px 20px', borderTop: '1px solid #eee' }}>
          <button type="button" onClick={onClose}>
            Tutup
          </button>
          <button type="button" className="bo-primary" onClick={() => window.print()}>
            <Icon name="printer" size={16} />
            Cetak Rekap Sif
          </button>
        </footer>
      </div>

      {/* Lightbox Pratinjau Foto Bukti Nota */}
      {viewingReceipt && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.75)',
            backdropFilter: 'blur(4px)',
            zIndex: 10000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
          onClick={() => setViewingReceipt(null)}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '16px',
              overflow: 'hidden',
              maxWidth: '520px',
              width: '100%',
              boxShadow: '0 25px 50px rgba(0,0,0,0.3)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 18px',
                borderBottom: '1px solid #f1f5f9',
              }}
            >
              <b style={{ fontSize: '14px', color: '#1e293b' }}>Foto Bukti Nota Pembelian</b>
              <button
                onClick={() => setViewingReceipt(null)}
                style={{
                  background: '#f1f5f9',
                  border: 'none',
                  borderRadius: '50%',
                  width: '28px',
                  height: '28px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Icon name="close" size={15} />
              </button>
            </div>
            <div style={{ padding: '16px', textAlign: 'center', background: '#0f172a', maxHeight: '65vh', overflowY: 'auto' }}>
              <img
                src={viewingReceipt}
                alt="Foto Bukti Nota"
                style={{
                  maxWidth: '100%',
                  maxHeight: '55vh',
                  objectFit: 'contain',
                  borderRadius: '8px',
                  margin: '0 auto',
                  display: 'block',
                }}
              />
            </div>
            <div style={{ padding: '12px 18px', display: 'flex', justifyContent: 'flex-end', background: '#fafaf8' }}>
              <button
                onClick={() => setViewingReceipt(null)}
                style={{
                  padding: '6px 14px',
                  borderRadius: '6px',
                  border: 'none',
                  background: '#57695b',
                  color: '#ffffff',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// 3. CASH MOVEMENT MODAL (CASH IN / OUT - PENGELUARAN KASIR)
export function CashMovementModal({ onClose }: { onClose: () => void }) {
  const { recordCashMovement, hasActiveShift, summary } = useShift();
  const [type, setType] = useState<'CASH_IN' | 'CASH_OUT'>('CASH_OUT');
  const [paymentChannel, setPaymentChannel] = useState<'CASH' | 'NON_CASH'>('CASH');
  const [category, setCategory] = useState('Bahan Baku Darurat');
  const [amount, setAmount] = useState<number>(0);
  const [description, setDescription] = useState('');
  const [recipientOwnerId, setRecipientOwnerId] = useState('');
  const [owners, setOwners] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { isNudged: isCashNudged, triggerNudge: triggerCashNudge } = useCloseButtonNudge();
  const [receiptImage, setReceiptImage] = useState<string | null>(null);
  const [receiptFileName, setReceiptFileName] = useState<string>('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const isOwnerDeposit = type === 'CASH_OUT' && category === 'SETORAN_OWNER';
  const cashFloatReserve = 200_000;
  const automaticDepositAmount = Math.max(0, Number(summary?.expectedCash || 0) - cashFloatReserve);

  useEffect(() => {
    api.shifts.getDepositOwners().then((res) => {
      if (res.success && Array.isArray(res.data)) setOwners(res.data);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (isOwnerDeposit) {
      setAmount(automaticDepositAmount);
      setPaymentChannel('CASH');
      setDescription('Setoran ke owner');
    }
  }, [isOwnerDeposit, automaticDepositAmount]);

  const stopNotaCamera = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      cameraStreamRef.current = null;
    }
    if (cameraVideoRef.current) {
      cameraVideoRef.current.srcObject = null;
    }
    setCameraOpen(false);
    setCameraStarting(false);
  };

  useEffect(() => {
    return () => {
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {}
        });
      }
    };
  }, []);

  const handleOpenNotaCamera = async () => {
    setError('');
    if (typeof window === 'undefined' || !window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      cameraInputRef.current?.click();
      return;
    }
    setCameraStarting(true);
    setCameraOpen(true);
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      cameraStreamRef.current = stream;
      if (cameraVideoRef.current) {
        cameraVideoRef.current.srcObject = stream;
        await cameraVideoRef.current.play().catch(() => {});
      }
    } catch {
      stopNotaCamera();
      cameraInputRef.current?.click();
    } finally {
      setCameraStarting(false);
    }
  };

  const handleCaptureNotaSnapshot = () => {
    const video = cameraVideoRef.current;
    if (!video || video.readyState < 2) return;
    const canvas = document.createElement('canvas');
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    const maxW = 1024;
    const scale = vw > maxW ? maxW / vw : 1;
    canvas.width = Math.round(vw * scale);
    canvas.height = Math.round(vh * scale);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    }
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    setReceiptImage(dataUrl);
    setReceiptFileName(`kamera_nota_${Date.now()}.jpg`);
    stopNotaCamera();
  };

  const categories =
    type === 'CASH_OUT'
      ? ['Bahan Baku Darurat', 'Kembalian Kasir', 'Operasional Toko', 'Lain-lain']
      : ['Setoran Tambahan Modal', 'Pengembalian Uang', 'Lain-lain'];

  const quickExpenseTemplates = [
    { label: 'Beli Es Batu', icon: Snowflake, desc: 'Beli es batu kristal', cat: 'Bahan Baku Darurat', defaultAmount: 15000 },
    { label: 'Air Galon', icon: Droplets, desc: 'Beli air galon isi ulang', cat: 'Bahan Baku Darurat', defaultAmount: 20000 },
    { label: 'Gas LPG', icon: Flame, desc: 'Beli tabung gas LPG', cat: 'Operasional Toko', defaultAmount: 25000 },
    { label: 'Bahan Darurat', icon: Milk, desc: 'Beli bahan baku darurat', cat: 'Bahan Baku Darurat', defaultAmount: 30000 },
    { label: 'Perlengkapan Toko', icon: Sparkles, desc: 'Beli kantong plastik / tissue / kebersihan', cat: 'Operasional Toko', defaultAmount: 20000 },
    { label: 'Uang Pecahan Kasir', icon: Coins, desc: 'Tukar uang receh kasir', cat: 'Kembalian Kasir', defaultAmount: 50000 },
  ];

  const handleApplyTemplate = (tpl: typeof quickExpenseTemplates[0]) => {
    setDescription(tpl.desc);
    setCategory(tpl.cat);
    if (amount <= 0) {
      setAmount(tpl.defaultAmount);
    }
  };

  const handleAddAmount = (addVal: number) => {
    setAmount((prev) => (prev || 0) + addVal);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError('File harus berupa foto atau gambar (JPG, PNG, WebP).');
      return;
    }

    if (isOwnerDeposit && !recipientOwnerId) {
      setError('Pilih owner penerima setoran terlebih dahulu.');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setError('Ukuran foto bukti tidak boleh melebihi 5MB.');
      return;
    }

    setError('');
    setReceiptFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      setReceiptImage(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (amount <= 0) {
      setError('Nominal pengeluaran kas harus lebih dari Rp 0.');
      return;
    }

    if (type === 'CASH_OUT' && !receiptImage) {
      setError('Foto bukti nota atau struk wajib dilampirkan untuk setiap transaksi pengeluaran.');
      return;
    }

    try {
      setLoading(true);
      let receiptUrl: string | null = null;
      if (receiptImage) {
        const upRes = await api.shifts.uploadReceipt({
          image: receiptImage,
          filename: receiptFileName,
        });
        if (upRes.success && upRes.data?.url) {
          receiptUrl = upRes.data.url;
        } else {
          setError('Gagal mengunggah foto bukti nota. Silakan coba lagi.');
          return;
        }
      }

      const res = await recordCashMovement({
        type,
        paymentChannel,
        category,
        description: description.trim() || category,
        amount,
        receipt_url: receiptUrl,
        recipientOwnerId: isOwnerDeposit ? recipientOwnerId : null,
      });
      if (res.success) {
        onClose();
      } else {
        setError(res.message || 'Gagal mencatat mutasi kas.');
      }
    } catch (err: any) {
      setError(err.message || 'Gagal mencatat mutasi kas.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="bo-modal-layer"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) triggerCashNudge();
      }}
    >
      <div
        className="bo-modal"
        role="dialog"
        aria-modal="true"
        style={{
          maxWidth: '520px',
          width: '92%',
          borderRadius: '16px',
          overflow: 'hidden',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="bo-modal-head">
          <h2>{type === 'CASH_OUT' ? 'Catat Kas Keluar' : 'Catat Kas Masuk'}</h2>
          <button
            type="button"
            className={isCashNudged() ? 'close-attention-ring' : undefined}
            onClick={onClose}
            disabled={loading}
            aria-label="Tutup"
          >
            <Icon name="close" size={18} />
          </button>
        </header>

        <form onSubmit={handleSubmit} style={{ flex: '1 1 auto', overflowY: 'auto', padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {error && (
            <div
              style={{
                padding: '10px 14px',
                backgroundColor: '#fef2f2',
                color: '#b91c1c',
                border: '1px solid #fecaca',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: 500,
              }}
            >
              {error}
            </div>
          )}

          {!hasActiveShift && (
            <div
              style={{
                padding: '10px 14px',
                backgroundColor: '#fffbeb',
                color: '#92400e',
                border: '1px solid #fde68a',
                borderRadius: '8px',
                fontSize: '12.5px',
                lineHeight: 1.4,
                display: 'flex',
                alignItems: 'flex-start',
                gap: '8px',
              }}
            >
              <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>Kasir belum membuka sesi sif. Harap buka sif terlebih dahulu agar pencatatan ini masuk ke rekap kas kasir.</span>
            </div>
          )}

          {/* Type Switcher Tabs */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '6px',
              background: '#f1f5f9',
              padding: '4px',
              borderRadius: '10px',
            }}
          >
            <button
              type="button"
              onClick={() => {
                setType('CASH_OUT');
                setCategory('Bahan Baku Darurat');
              }}
              style={{
                padding: '8px 12px',
                borderRadius: '8px',
                border: 'none',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'all 0.2s',
                background: type === 'CASH_OUT' ? '#ffffff' : 'transparent',
                color: type === 'CASH_OUT' ? '#b91c1c' : '#64748b',
                boxShadow: type === 'CASH_OUT' ? '0 1px 3px rgba(0, 0, 0, 0.1)' : 'none',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
              }}
            >
              <ArrowUpRight size={15} />
              <span>Kas Keluar (Pengeluaran)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setType('CASH_IN');
                setCategory('Setoran Tambahan Modal');
              }}
              style={{
                padding: '8px 12px',
                borderRadius: '8px',
                border: 'none',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'all 0.2s',
                background: type === 'CASH_IN' ? '#ffffff' : 'transparent',
                color: type === 'CASH_IN' ? '#57695b' : '#64748b',
                boxShadow: type === 'CASH_IN' ? '0 1px 3px rgba(0, 0, 0, 0.1)' : 'none',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
              }}
            >
              <ArrowDownLeft size={15} />
              <span>Kas Masuk (Modal / Setor)</span>
            </button>
          </div>

          {/* Saluran Kas Switcher: Tunai vs Non-Tunai */}
          <div>
            <span style={{ fontSize: '12px', fontWeight: 600, color: '#475569', display: 'block', marginBottom: '6px' }}>
              Saluran / Metode Kas
            </span>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '6px',
                background: '#f1f5f9',
                padding: '4px',
                borderRadius: '10px',
              }}
            >
              <button
                type="button"
                onClick={() => setPaymentChannel('CASH')}
                style={{
                  padding: '7px 10px',
                  borderRadius: '8px',
                  border: 'none',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  transition: 'all 0.15s',
                  background: paymentChannel === 'CASH' ? '#ffffff' : 'transparent',
                  color: paymentChannel === 'CASH' ? '#15803d' : '#64748b',
                  boxShadow: paymentChannel === 'CASH' ? '0 1px 3px rgba(0, 0, 0, 0.08)' : 'none',
                }}
              >
                Tunai (Laci Kasir)
              </button>
              <button
                type="button"
                onClick={() => setPaymentChannel('NON_CASH')}
                style={{
                  padding: '7px 10px',
                  borderRadius: '8px',
                  border: 'none',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  transition: 'all 0.15s',
                  background: paymentChannel === 'NON_CASH' ? '#ffffff' : 'transparent',
                  color: paymentChannel === 'NON_CASH' ? '#0369a1' : '#64748b',
                  boxShadow: paymentChannel === 'NON_CASH' ? '0 1px 3px rgba(0, 0, 0, 0.08)' : 'none',
                }}
              >
                Non-Tunai (QRIS / Transfer)
              </button>
            </div>
          </div>

          {/* Quick Expense Suggestion Chips (Only for Cash Out) */}
          {type === 'CASH_OUT' && (
            <div>
              <span style={{ fontSize: '12px', fontWeight: 600, color: '#475569', display: 'block', marginBottom: '6px' }}>
                Pengeluaran Cepat Operasional:
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {quickExpenseTemplates.map((tpl) => {
                  const TplIcon = tpl.icon;
                  return (
                    <button
                      key={tpl.label}
                      type="button"
                      onClick={() => handleApplyTemplate(tpl)}
                      style={{
                        padding: '5px 10px',
                        borderRadius: '8px',
                        border: '1px solid #e2e8f0',
                        background: description === tpl.desc ? '#edf3ee' : '#ffffff',
                        borderColor: description === tpl.desc ? '#57695b' : '#e2e8f0',
                        color: description === tpl.desc ? '#57695b' : '#334155',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        transition: 'all 0.15s',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <TplIcon size={13.5} />
                      <span>{tpl.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {isOwnerDeposit && (
            <div style={{ padding: '12px 14px', borderRadius: '10px', background: '#f3f6f3', border: '1px solid #cbd9cd' }}>
              <span style={{ fontSize: '13px', fontWeight: 600, display: 'block', marginBottom: '6px', color: '#1e293b' }}>Owner penerima</span>
              <Select
                value={recipientOwnerId}
                onValueChange={(value) => {
                  setRecipientOwnerId(value);
                  const owner = owners.find((item) => item.id === value);
                  setDescription(owner?.name ? `Setoran ke Owner ${owner.name}` : 'Setoran ke owner');
                }}
              >
                <SelectTrigger style={{ width: '100%', height: '42px', background: '#ffffff', borderRadius: '10px', border: '1.5px solid #cbd5e1', fontSize: '14px' }}>
                  <SelectValue placeholder="Pilih owner" />
                </SelectTrigger>
                <SelectContent>
                  {owners.map((owner) => <SelectItem key={owner.id} value={owner.id}>{owner.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <div style={{ marginTop: '8px', fontSize: '12px', color: '#57695b' }}>Sistem menyisakan petty cash Rp 200.000 di laci. Nominal setoran adalah kas tunai tersedia dikurangi petty cash.</div>
            </div>
          )}

          {/* Nominal Input & Live Preview */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#1e293b' }}>
                Nominal {type === 'CASH_OUT' ? 'Pengeluaran' : 'Kas Masuk'}
              </span>
              {amount > 0 && (
                <b style={{ fontSize: '13px', color: type === 'CASH_OUT' ? '#b91c1c' : '#57695b' }}>
                  {rupiah(amount)}
                </b>
              )}
            </div>
            <div style={{ position: 'relative' }}>
              <span
                style={{
                  position: 'absolute',
                  left: '14px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  fontSize: '15px',
                  fontWeight: 700,
                  color: '#94a3b8',
                  pointerEvents: 'none',
                }}
              >
                Rp
              </span>
              <input
                type="text"
                inputMode="numeric"
                value={formatThousands(amount)}
                onChange={(e) => { if (!isOwnerDeposit) setAmount(parseThousands(e.target.value)); }}
                readOnly={isOwnerDeposit}
                placeholder="0"
                required
                style={{
                  width: '100%',
                  padding: '10px 14px 10px 42px',
                  border: '1.5px solid #cbd5e1',
                  borderRadius: '10px',
                  fontSize: '17px',
                  fontWeight: 700,
                  color: '#0f172a',
                  outline: 'none',
                  backgroundColor: isOwnerDeposit ? '#f3f6f3' : '#ffffff',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            {/* Quick Add Nominal Pills */}
            {!isOwnerDeposit && <div style={{ display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap' }}>
              {[10000, 20000, 50000, 100000].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => handleAddAmount(val)}
                  style={{
                    padding: '4px 9px',
                    borderRadius: '6px',
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    color: '#475569',
                    cursor: 'pointer',
                  }}
                >
                  +{val / 1000}rb
                </button>
              ))}
              {amount > 0 && (
                <button
                  type="button"
                  onClick={() => setAmount(0)}
                  style={{
                    padding: '4px 9px',
                    borderRadius: '6px',
                    background: '#fef2f2',
                    border: '1px solid #fecaca',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    color: '#b91c1c',
                    cursor: 'pointer',
                  }}
                >
                  Reset
                </button>
              )}
            </div>}
          </div>

          {/* Kategori Select */}
          <div>
            <span style={{ fontSize: '13px', fontWeight: 600, display: 'block', marginBottom: '4px', color: '#1e293b' }}>
              Kategori
            </span>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger style={{ width: '100%', height: '42px', background: '#ffffff', borderRadius: '10px', border: '1.5px solid #cbd5e1', fontSize: '14px' }}>
                <SelectValue placeholder="Kategori" />
              </SelectTrigger>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c === 'SETORAN_OWNER' ? 'Setoran ke Owner' : c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Keterangan / Catatan */}
          <div>
            <span style={{ fontSize: '13px', fontWeight: 600, display: 'block', marginBottom: '4px', color: '#1e293b' }}>
              Keterangan Pengeluaran
            </span>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Keterangan"
              style={{
                width: '100%',
                padding: '10px 14px',
                border: '1.5px solid #cbd5e1',
                borderRadius: '10px',
                fontSize: '14px',
                color: '#0f172a',
                outline: 'none',
                backgroundColor: '#ffffff',
                boxSizing: 'border-box',
              }}
            />
          </div>

          {/* Upload Bukti Nota / Struk Fisik (Wajib untuk Pengeluaran) */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#1e293b' }}>
                Foto Bukti Nota / Struk Pembelian {type === 'CASH_OUT' && <span style={{ color: '#dc2626' }}>*</span>}
              </span>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: type === 'CASH_OUT' ? 700 : 500,
                  padding: type === 'CASH_OUT' ? '2px 7px' : undefined,
                  borderRadius: '4px',
                  background: type === 'CASH_OUT' ? '#fef2f2' : undefined,
                  color: type === 'CASH_OUT' ? '#dc2626' : '#64748b',
                }}
              >
                {type === 'CASH_OUT' ? 'Wajib Dilampirkan' : 'Opsional'}
              </span>
            </div>

            <input
              type="file"
              ref={fileInputRef}
              accept="image/*"
              onChange={handleFileChange}
              style={{ display: 'none' }}
            />
            <input
              type="file"
              ref={cameraInputRef}
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              style={{ display: 'none' }}
            />

            {cameraOpen ? (
              <div
                style={{
                  border: '1.5px solid #57695b',
                  borderRadius: '10px',
                  overflow: 'hidden',
                  background: '#0f172a',
                }}
              >
                <video
                  ref={cameraVideoRef}
                  autoPlay
                  playsInline
                  muted
                  style={{ width: '100%', maxHeight: '220px', objectFit: 'cover', display: 'block' }}
                />
                <div style={{ display: 'flex', gap: '8px', padding: '8px 10px', background: '#1e293b', justifyContent: 'space-between' }}>
                  <button
                    type="button"
                    onClick={stopNotaCamera}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '7px',
                      border: '1px solid #475569',
                      background: 'transparent',
                      color: '#e2e8f0',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={cameraStarting}
                    onClick={handleCaptureNotaSnapshot}
                    style={{
                      padding: '6px 16px',
                      borderRadius: '7px',
                      border: 'none',
                      background: '#22c55e',
                      color: '#ffffff',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: cameraStarting ? 'wait' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    {!cameraStarting && <Camera size={14} />}
                    <span>{cameraStarting ? 'Menyiapkan Kamera...' : 'Ambil Foto Nota'}</span>
                  </button>
                </div>
              </div>
            ) : !receiptImage ? (
              <div
                style={{
                  border: type === 'CASH_OUT' ? '1.5px dashed #fca5a5' : '1.5px dashed #cbd5e1',
                  borderRadius: '10px',
                  padding: '12px',
                  textAlign: 'center',
                  backgroundColor: type === 'CASH_OUT' ? '#fffbfb' : '#f8fafc',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ fontSize: '11.5px', color: '#475569' }}>
                  Pilih cara melampirkan bukti nota / struk {type === 'CASH_OUT' ? '(Wajib)' : '(Opsional)'}:
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={handleOpenNotaCamera}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: '1px solid #57695b',
                      background: '#edf3ee',
                      color: '#2b3b2e',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                    }}
                  >
                    <Camera size={15} />
                    <span>Foto Nota</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      background: '#ffffff',
                      color: '#1e293b',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                    }}
                  >
                    <ImageIcon size={15} />
                    <span>Pilih Foto Nota</span>
                  </button>
                </div>
              </div>
            ) : (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  padding: '8px 12px',
                  border: '1.5px solid #86efac',
                  backgroundColor: '#f0fdf4',
                  borderRadius: '10px',
                }}
              >
                <img
                  src={receiptImage}
                  alt="Bukti Nota"
                  style={{
                    width: '52px',
                    height: '52px',
                    borderRadius: '8px',
                    objectFit: 'cover',
                    border: '1px solid #bbf7d0',
                    flexShrink: 0,
                  }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#15803d', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                    <Check size={14} strokeWidth={2.5} />
                    <span>Bukti Nota Terlampir</span>
                  </span>
                  <span
                    style={{
                      fontSize: '11.5px',
                      color: '#334155',
                      display: 'block',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      marginTop: '2px',
                    }}
                    title={receiptFileName}
                  >
                    {receiptFileName || 'nota_pengeluaran.jpg'}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '5px' }}>
                  <button
                    type="button"
                    onClick={handleOpenNotaCamera}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      background: '#ffffff',
                      fontSize: '11px',
                      fontWeight: 600,
                      color: '#475569',
                      cursor: 'pointer',
                    }}
                  >
                    Foto Ulang
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      background: '#ffffff',
                      fontSize: '11px',
                      fontWeight: 600,
                      color: '#475569',
                      cursor: 'pointer',
                    }}
                  >
                    Pilih File
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReceiptImage(null);
                      setReceiptFileName('');
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      border: '1px solid #fecaca',
                      background: '#fef2f2',
                      fontSize: '11px',
                      fontWeight: 600,
                      color: '#dc2626',
                      cursor: 'pointer',
                    }}
                  >
                    Hapus
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div
            className="modal-actions"
            style={{
              display: 'flex',
              gap: '10px',
              justifyContent: 'flex-end',
              marginTop: '6px',
              paddingTop: '12px',
              borderTop: '1px solid #f1f5f9',
            }}
          >
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              style={{
                padding: '9px 18px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                color: '#475569',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={loading || amount <= 0 || (type === 'CASH_OUT' && !receiptImage)}
              style={{
                padding: '9px 20px',
                borderRadius: '8px',
                border: 'none',
                background: type === 'CASH_OUT' ? '#b91c1c' : '#57695b',
                color: '#ffffff',
                fontSize: '13px',
                fontWeight: 600,
                cursor: loading || amount <= 0 || (type === 'CASH_OUT' && !receiptImage) ? 'not-allowed' : 'pointer',
                opacity: loading || amount <= 0 || (type === 'CASH_OUT' && !receiptImage) ? 0.55 : 1,
                boxShadow: '0 2px 6px rgba(0, 0, 0, 0.15)',
              }}
              title={type === 'CASH_OUT' && !receiptImage ? 'Lampirkan foto bukti transaksi terlebih dahulu' : undefined}
            >
              {loading
                ? 'Menyimpan...'
                : type === 'CASH_OUT'
                ? 'Simpan Pengeluaran'
                : 'Simpan Kas Masuk'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function DepositRequestModal({ onClose }: { onClose: () => void }) {
  const { shift, summary } = useShift();
  const [owners, setOwners] = useState<any[]>([]);
  const depositType = 'SETORAN_HARIAN' as const;
  const [recipientOwnerId, setRecipientOwnerId] = useState('');
  const [amount, setAmount] = useState(0);
  const [note, setNote] = useState('');
  const [receiptImage, setReceiptImage] = useState<string | null>(null);
  const [receiptFileName, setReceiptFileName] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'environment' | 'user'>('environment');
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [pendingRequests, setPendingRequests] = useState<any[]>([]);
  const [checkingPending, setCheckingPending] = useState(true);
  const [pendingStatusError, setPendingStatusError] = useState('');
  useEffect(() => { api.shifts.getDepositOwners().then((r) => { if (r.success) { setOwners(r.data); setRecipientOwnerId(r.data[0]?.id || ''); } }).catch((e) => setError(e.message)); }, []);
  const loadPendingRequests = async () => {
    if (!shift?.id) {
      setPendingRequests([]);
      setCheckingPending(false);
      return [];
    }
    setCheckingPending(true);
    setPendingStatusError('');
    try {
      const response = await api.shifts.getDepositRequests();
      if (!response.success) throw new Error('Gagal memeriksa status pengajuan setoran.');
      const requests = (response.data || []).filter((request: any) => request.shift_id === shift.id && request.status === 'PENDING');
      setPendingRequests(requests);
      return requests;
    } catch (e: any) {
      setPendingStatusError(e.message || 'Status pengajuan setoran belum dapat diperiksa.');
      throw e;
    } finally {
      setCheckingPending(false);
    }
  };
  useEffect(() => { void loadPendingRequests().catch(() => {}); }, [shift?.id]);
  const pendingAmount = pendingRequests.reduce((total, request) => total + Number(request.amount || 0), 0);
  const maxAmount = Math.max(0, Number(summary?.expectedCash || 0) - pendingAmount - 200_000);
  const pendingMessage = pendingRequests.length > 0
    ? `Sudah ada ${pendingRequests.length} pengajuan setoran yang masih menunggu persetujuan dengan total ${rupiah(pendingAmount)}. Selesaikan pengajuan tersebut di menu Owner sebelum membuat pengajuan baru.`
    : '';
  useEffect(() => { setAmount(maxAmount); }, [maxAmount]);
  const stopCamera = () => {
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraStreamRef.current = null;
    if (cameraVideoRef.current) cameraVideoRef.current.srcObject = null;
    setCameraOpen(false);
    setCameraStarting(false);
  };
  useEffect(() => () => stopCamera(), []);
  const startCamera = async (facing: 'environment' | 'user') => {
    setError('');
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError('Kamera hanya dapat digunakan melalui HTTPS atau localhost.');
      return;
    }
    setCameraStarting(true);
    setCameraOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      });
      cameraStreamRef.current = stream;
      if (cameraVideoRef.current) {
        cameraVideoRef.current.srcObject = stream;
        await cameraVideoRef.current.play().catch(() => {});
      }
    } catch {
      stopCamera();
      setError('Kamera tidak dapat dibuka. Izinkan akses kamera pada browser lalu coba lagi.');
    } finally {
      setCameraStarting(false);
    }
  };
  const openCamera = async () => startCamera(cameraFacing);
  const switchCamera = async () => {
    const nextFacing = cameraFacing === 'environment' ? 'user' : 'environment';
    stopCamera();
    setCameraFacing(nextFacing);
    await startCamera(nextFacing);
  };
  const captureCamera = () => {
    const video = cameraVideoRef.current;
    if (!video || video.readyState < 2) return;
    const canvas = document.createElement('canvas');
    const width = video.videoWidth || 640;
    const height = video.videoHeight || 480;
    const scale = width > 1024 ? 1024 / width : 1;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
    setReceiptImage(canvas.toDataURL('image/jpeg', 0.85));
    setReceiptFileName(`bukti_setoran_${Date.now()}.jpg`);
    stopCamera();
  };
  const submit = async () => {
    if (!shift) { setError('Shift kasir tidak ditemukan.'); return; }
    if (checkingPending) { setError('Tunggu sampai status pengajuan setoran selesai diperiksa.'); return; }
    if (pendingStatusError) { setError('Status pengajuan belum dapat diverifikasi. Muat ulang status lalu coba lagi.'); return; }
    setLoading(true); setError('');
    try {
      const latestPendingRequests = await loadPendingRequests();
      if (latestPendingRequests.length > 0) throw new Error(`Sudah ada pengajuan setoran pending sebesar ${rupiah(latestPendingRequests.reduce((total, request) => total + Number(request.amount || 0), 0))} untuk shift ini.`);
      if (!recipientOwnerId || amount <= 0 || amount !== maxAmount || !receiptImage) throw new Error(`Pilih owner dan lampirkan bukti. Nominal setoran harus ${rupiah(maxAmount)} agar Rp 200.000 tetap di laci.`);
      const uploaded = await api.shifts.uploadReceipt({ image: receiptImage, filename: receiptFileName });
      if (!uploaded.success || !uploaded.data?.url) throw new Error('Gagal mengunggah bukti setoran.');
      const r = await api.shifts.createDepositRequest({ shiftId: shift.id, amount, depositType, recipientOwnerId, note: note.trim() || undefined, receipt_url: uploaded.data.url });
      if (!r.success) throw new Error(r.message);
      onClose();
    } catch (e: any) { setError(e.message || 'Gagal membuat pengajuan setoran.'); } finally { setLoading(false); }
  };
  return <div className="bo-modal-layer" onClick={(e) => e.target === e.currentTarget && !loading && onClose()}><div className="bo-modal deposit-request-modal" style={{ maxWidth: 480, width: '92%', maxHeight: 'calc(100dvh - 24px)', overscrollBehavior: 'contain' }} onClick={(e) => e.stopPropagation()}>
    <header className="bo-modal-head"><h2>Ajukan Setoran Harian</h2><button type="button" onClick={onClose} disabled={loading}><Icon name="close" size={18} /></button></header>
    <div style={{ padding: 18, display: 'grid', gap: 12 }}>
      {error && <div style={{ padding: 10, borderRadius: 8, color: '#b91c1c', background: '#fef2f2', fontSize: 12 }}>{error}</div>}
      {checkingPending && <div style={{ padding: 10, borderRadius: 8, color: '#475569', background: '#f8fafc', fontSize: 12 }}>Memeriksa pengajuan setoran yang masih pending...</div>}
      {pendingStatusError && <div style={{ padding: 10, borderRadius: 8, color: '#b45309', background: '#fffbeb', fontSize: 12, display: 'grid', gap: 8 }}><span>{pendingStatusError}</span><button type="button" onClick={() => void loadPendingRequests().catch(() => {})} disabled={loading || checkingPending} style={{ justifySelf: 'start', border: '1px solid #f59e0b', borderRadius: 7, background: '#fff', color: '#92400e', padding: '6px 10px', fontWeight: 700 }}>Coba lagi</button></div>}
      {pendingRequests.length > 0 && <div style={{ padding: 10, borderRadius: 8, color: '#92400e', background: '#fffbeb', border: '1px solid #fcd34d', fontSize: 12, display: 'grid', gap: 4 }}><b>Pengajuan setoran pending</b><span>{pendingMessage}</span><span>Nominal baru dinonaktifkan sampai Owner menyetujui atau menolak pengajuan ini.</span></div>}
      <div style={{ padding: 10, borderRadius: 8, background: '#f3f6f3', fontSize: 12 }}>Saldo laci tersedia: <b>{rupiah(summary?.expectedCash || 0)}</b> · Petty cash Rp 200.000 tetap di laci</div>
      <div style={{ padding: 10, borderRadius: 8, background: '#f8faf9', border: '1px solid #dce4dd', fontSize: 12, color: '#334437' }}>Jenis transaksi: <b>Setoran Harian</b></div>
      <label style={{ fontSize: 12, fontWeight: 700, display: 'grid', gap: 5 }}>Owner penerima<Select value={recipientOwnerId} onValueChange={setRecipientOwnerId}><SelectTrigger style={{ width: '100%', height: '42px', background: '#ffffff', borderRadius: '10px', border: '1.5px solid #cbd5e1', fontSize: '14px' }}><SelectValue placeholder="Pilih owner penerima" /></SelectTrigger><SelectContent>{owners.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent></Select></label>
      <label style={{ fontSize: 12, fontWeight: 700 }}>Nominal setoran (otomatis)<input inputMode="numeric" value={formatThousands(amount)} readOnly style={{ display: 'block', width: '100%', marginTop: 5, padding: 10, border: '1px solid #d1d5db', borderRadius: 8, fontWeight: 700, background: '#f3f6f3', color: '#1b4332' }} /><span style={{ display: 'block', marginTop: 4, fontSize: 11, color: '#64746b', fontWeight: 500 }}>Nominal = saldo laci dikurangi petty cash Rp 200.000.</span></label>
      <div style={{ fontSize: 12, fontWeight: 700 }}>Foto bukti setoran
        {!cameraOpen && <button type="button" onClick={() => void openCamera()} disabled={cameraStarting || loading} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, width: '100%', minHeight: 42, marginTop: 5, border: '1px solid #cbd5e1', borderRadius: 10, background: '#f8faf9', color: '#334437', fontWeight: 700 }}>{cameraStarting ? 'Membuka kamera...' : <><Camera size={16} /> Buka Kamera</>}</button>}
        {cameraOpen && <div style={{ marginTop: 8, display: 'grid', gap: 8 }}><video ref={cameraVideoRef} playsInline muted style={{ width: '100%', maxHeight: 240, objectFit: 'cover', borderRadius: 10, background: '#111827' }} /><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button type="button" onClick={captureCamera} disabled={cameraStarting} style={{ flex: '1 1 140px', minHeight: 40, border: 0, borderRadius: 9, background: '#1b4332', color: '#fff', fontWeight: 800 }}>Ambil Foto</button><button type="button" onClick={() => void switchCamera()} disabled={cameraStarting} style={{ minHeight: 40, padding: '0 12px', border: '1px solid #cbd5e1', borderRadius: 9, background: '#fff', color: '#475569', fontWeight: 700 }}>Ganti Kamera</button><button type="button" onClick={stopCamera} style={{ minHeight: 40, padding: '0 14px', border: '1px solid #cbd5e1', borderRadius: 9, background: '#fff', color: '#475569', fontWeight: 700 }}>Batal</button></div></div>}
        {receiptImage && !cameraOpen && <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 8, color: '#1b4332', fontWeight: 600 }}><img src={receiptImage} alt="Pratinjau bukti setoran" style={{ width: 72, height: 54, objectFit: 'cover', borderRadius: 7 }} /> Bukti siap diunggah</div>}
      </div>
      <label style={{ fontSize: 12, fontWeight: 700 }}>Catatan (opsional)<textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} style={{ display: 'block', width: '100%', marginTop: 5, padding: 10, border: '1px solid #d1d5db', borderRadius: 8, resize: 'vertical' }} /></label>
    </div><footer className="modal-actions"><button type="button" onClick={onClose} disabled={loading}>Batal</button><button type="button" className="bo-primary" onClick={submit} disabled={loading || checkingPending || Boolean(pendingStatusError) || pendingRequests.length > 0}>{loading ? 'Mengirim...' : checkingPending ? 'Memeriksa...' : pendingRequests.length > 0 ? 'Menunggu persetujuan' : 'Ajukan Setoran'}</button></footer>
  </div></div>;
}

// 4. CLOSE SHIFT MODAL (PERINGATAN SELISIH + NOMINAL SEHARUSNYA TANPA PIN OWNER + TERCATAT DI OWNER)
export function CloseShiftModal({ onClose }: { onClose: () => void }) {
  const { closeShift, summary, refreshShift } = useShift();
  const { logout } = useAuth();

  const [manualPhysicalCash, setManualPhysicalCash] = useState<number>(0);
  const [notes, setNotes] = useState('');
  const [varianceConfirmed, setVarianceConfirmed] = useState(false);
  const [serverExpectedCash, setServerExpectedCash] = useState<number | null>(null);
  const [closedReconciliation, setClosedReconciliation] = useState<{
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
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { isNudged: isCloseNudged, triggerNudge: triggerCloseNudge } = useCloseButtonNudge();

  const physicalCash = manualPhysicalCash;

  useEffect(() => {
    refreshShift();
  }, [refreshShift]);

  const effectiveExpectedCash =
    serverExpectedCash !== null
      ? serverExpectedCash
      : typeof summary?.expectedCash === 'number'
      ? summary.expectedCash
      : null;
  const liveDifference =
    effectiveExpectedCash !== null ? physicalCash - effectiveExpectedCash : null;

  // Aksi Reset: Kosongkan Hitungan Kas
  const handleResetCash = () => {
    setManualPhysicalCash(0);
    setVarianceConfirmed(false);
    setError('');
  };

  const handleFinishAndLogout = () => {
    onClose();
    logout();
  };

  const handleClose = async () => {
    setError('');
    if (physicalCash < 0) {
      setError('Nominal uang fisik di laci tidak boleh negatif.');
      return;
    }

    if (liveDifference !== null && liveDifference !== 0 && !varianceConfirmed) {
      setVarianceConfirmed(true);
      return;
    }

    setLoading(true);

    try {
      const res = await closeShift({
        blindCountedCash: physicalCash,
        notes: notes.trim() || undefined,
      });

      if (res.success && res.reconciliation) {
        setClosedReconciliation(res.reconciliation);
        setLoading(false);
      } else if (res.success) {
        handleFinishAndLogout();
      } else {
        if (typeof res.expectedCash === 'number') {
          setServerExpectedCash(res.expectedCash);
        }
        setError(res.message || 'Gagal menutup sif kasir.');
        setLoading(false);
      }
    } catch (err: any) {
      setError(err.message || 'Gagal menutup sif kasir.');
      setLoading(false);
    }
  };

  // View setelah sif berhasil ditutup: tampilkan hasil rekonsiliasi final lalu logout
  if (closedReconciliation) {
    const isBalanced = closedReconciliation.difference === 0;
    const isOver = closedReconciliation.difference > 0;
    return (
      <div
        className="bo-modal-layer"
        onClick={(e) => {
          if (e.target === e.currentTarget) triggerCloseNudge('recapLogout');
        }}
      >
        <div
          className="bo-modal"
          role="dialog"
          aria-modal="true"
          style={{ maxWidth: '520px', width: '92%' }}
          onClick={(e) => e.stopPropagation()}
        >
          <header className="bo-modal-head">
            <h2>Rekap Akhir Sif</h2>
            <button
              type="button"
              className={isCloseNudged('recapLogout') ? 'close-attention-ring' : undefined}
              onClick={handleFinishAndLogout}
              aria-label="Tutup & Keluar"
            >
              <Icon name="close" size={18} />
            </button>
          </header>

          <div style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '10px',
                backgroundColor: isBalanced ? '#f0fdf4' : isOver ? '#eff6ff' : '#fef2f2',
                border: `1.5px solid ${isBalanced ? '#86efac' : isOver ? '#93c5fd' : '#fca5a5'}`,
                color: isBalanced ? '#166534' : isOver ? '#1e40af' : '#991b1b',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontWeight: 700,
                fontSize: '14px',
              }}
            >
              <span>Status Rekonsiliasi: {closedReconciliation.status}</span>
              <span>
                {closedReconciliation.difference === 0
                  ? 'Rp 0'
                  : closedReconciliation.difference > 0
                  ? `+${rupiah(closedReconciliation.difference)}`
                  : `-${rupiah(Math.abs(closedReconciliation.difference))}`}
              </span>
            </div>

            <div
              style={{
                background: '#f8faf9',
                borderRadius: '10px',
                border: '1px solid #dce4dd',
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                fontSize: '13px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#4b5563' }}>Modal Awal Laci:</span>
                <b>{rupiah(closedReconciliation.openingCash)}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#15803d' }}>
                <span>(+) Penjualan Tunai:</span>
                <b>+{rupiah(closedReconciliation.cashSales)}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#166534' }}>
                <span>(+) Kas Masuk Operasional:</span>
                <b>+{rupiah(closedReconciliation.cashIn)}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#b91c1c' }}>
                <span>(-) Kas Keluar Operasional:</span>
                <b>-{rupiah(closedReconciliation.cashOut)}</b>
              </div>
              <div style={{ height: '1px', background: '#dce4dd', margin: '4px 0' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 700 }}>Ekspektasi Kas Sistem:</span>
                <b>{rupiah(closedReconciliation.systemExpected)}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#2d6a4f' }}>
                <span style={{ fontWeight: 700 }}>Hitung Fisik Kasir:</span>
                <b>{rupiah(closedReconciliation.blindCountedCash)}</b>
              </div>
            </div>

            {/* Ringkasan Rekap Non-Tunai Sif */}
            <div
              style={{
                background: '#f0f9ff',
                borderRadius: '10px',
                border: '1px solid #bae6fd',
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                fontSize: '13px',
              }}
            >
              <div style={{ fontWeight: 700, color: '#0369a1', marginBottom: '2px' }}>
                Rekap Non-Tunai Sif
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#4b5563' }}>
                <span>Kas Awal (Non-Tunai):</span>
                <b>{rupiah(closedReconciliation.openingNonCash || 0)}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#0284c7' }}>
                <span>(+) Kas Masuk (Non-Tunai):</span>
                <b>+{rupiah(closedReconciliation.nonCashIn || 0)}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#b91c1c' }}>
                <span>(-) Kas Keluar (Non-Tunai):</span>
                <b>-{rupiah(closedReconciliation.nonCashOut || 0)}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#0284c7' }}>
                <span>(+) Hasil Penjualan Produk (Non-Tunai):</span>
                <b>+{rupiah(closedReconciliation.nonCashSales || 0)}</b>
              </div>
              <div style={{ height: '1px', background: '#bae6fd', margin: '4px 0' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#0c4a6e' }}>
                <span style={{ fontWeight: 700 }}>Kas Non-Tunai Akhir:</span>
                <b>
                  {rupiah(
                    closedReconciliation.expectedNonCash ??
                      (Number(closedReconciliation.openingNonCash || 0) +
                        Number(closedReconciliation.nonCashIn || 0) -
                        Number(closedReconciliation.nonCashOut || 0) +
                        Number(closedReconciliation.nonCashSales || 0))
                  )}
                </b>
              </div>
            </div>
          </div>

          <footer className="modal-actions" style={{ padding: '14px 20px', borderTop: '1px solid #eee' }}>
            <button type="button" className="bo-primary" onClick={handleFinishAndLogout}>
              Selesai & Keluar Akun (Logout)
            </button>
          </footer>
        </div>
      </div>
    );
  }

  return (
    <div
      className="bo-modal-layer"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) triggerCloseNudge('closeShift');
      }}
    >
      <div
        className="bo-modal"
        role="dialog"
        aria-modal="true"
        style={{ maxWidth: '600px', width: '92%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="bo-modal-head">
          <h2>Tutup Sif Kasir</h2>
          <button
            type="button"
            className={isCloseNudged('closeShift') ? 'close-attention-ring' : undefined}
            onClick={onClose}
            disabled={loading}
            aria-label="Tutup"
          >
            <Icon name="close" size={18} />
          </button>
        </header>

        <div style={{ flex: '1 1 auto', overflowY: 'auto', padding: '16px 18px' }}>
          {error && (
            <div
              style={{
                padding: '9px 12px',
                backgroundColor: '#fef2f2',
                color: '#b91c1c',
                borderRadius: '8px',
                fontSize: '12.5px',
                marginBottom: '14px',
                lineHeight: 1.4,
                border: '1px solid #fecaca',
              }}
            >
              {error}
            </div>
          )}

          {/* 2. INPUT TOTAL UANG FISIK LACI */}
          <div style={{ marginBottom: '14px' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                marginBottom: '6px',
              }}
            >
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#374151' }}>
                Total Uang Tunai Fisik di Laci
              </span>
              <button
                type="button"
                onClick={handleResetCash}
                style={{
                  height: '28px',
                  padding: '0 10px',
                  borderRadius: '6px',
                  border: '1px solid #dcdfd5',
                  background: '#fbfbf9',
                  color: '#64746b',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
                title="Kosongkan hitungan kas fisik"
              >
                Reset
              </button>
            </div>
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
                value={formatThousands(manualPhysicalCash)}
                onChange={(e) => {
                  setManualPhysicalCash(parseThousands(e.target.value));
                  if (varianceConfirmed) setVarianceConfirmed(false);
                  if (error) setError('');
                }}
                autoFocus
                placeholder="0"
                style={{
                  width: '100%',
                  padding: '10px 14px 10px 48px',
                  border: '1.5px solid #57695b',
                  borderRadius: '8px',
                  fontSize: '18px',
                  fontWeight: 700,
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>
          </div>

          {/* 3. TOTAL UANG FISIK LACI */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '10px 14px',
              backgroundColor: '#f3f6f3',
              borderRadius: '8px',
              border: '1px solid #d4e0d5',
              marginBottom: '12px',
            }}
          >
            <span style={{ fontSize: '13px', color: '#57695b', fontWeight: 600 }}>Total Uang Fisik Dihitung:</span>
            <b style={{ fontSize: '18px', color: '#57695b' }}>{rupiah(physicalCash)}</b>
          </div>

          {/* 3B. PERINGATAN SELISIH & NOMINAL SEHARUSNYA */}
          {effectiveExpectedCash !== null && liveDifference !== null && (
            <div
              role={liveDifference !== 0 ? 'alert' : undefined}
              style={{
                padding: '11px 14px',
                borderRadius: '10px',
                backgroundColor:
                  liveDifference === 0 ? '#f0fdf4' : liveDifference > 0 ? '#fffbeb' : '#fef2f2',
                border: `1.5px solid ${
                  liveDifference === 0 ? '#86efac' : liveDifference > 0 ? '#f59e0b' : '#fca5a5'
                }`,
                marginBottom: '12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '5px',
                fontSize: '12.5px',
              }}
            >
              {liveDifference !== 0 ? (
                <div
                  style={{
                    fontWeight: 800,
                    color: liveDifference > 0 ? '#92400e' : '#b91c1c',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <span>⚠️ Peringatan: Terdeteksi Selisih Kas Tutup Sif!</span>
                </div>
              ) : (
                <div style={{ fontWeight: 700, color: '#15803d' }}>
                  ✓ Hitungan fisik sesuai dengan nominal kas tunai sistem
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#334155' }}>
                <span>Nominal Seharusnya (Kas Tunai Akhir):</span>
                <b>{rupiah(effectiveExpectedCash)}</b>
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontWeight: 800,
                  color:
                    liveDifference === 0 ? '#15803d' : liveDifference > 0 ? '#b45309' : '#b91c1c',
                }}
              >
                <span>Selisih Kas:</span>
                <span>
                  {liveDifference === 0
                    ? 'Rp 0 (Seimbang)'
                    : liveDifference > 0
                    ? `+${rupiah(liveDifference)} (Lebih)`
                    : `-${rupiah(Math.abs(liveDifference))} (Kurang)`}
                </span>
              </div>

              {liveDifference !== 0 && (
                <div
                  style={{
                    fontSize: '11.5px',
                    color: varianceConfirmed ? '#991b1b' : '#475569',
                    fontWeight: varianceConfirmed ? 700 : 500,
                    marginTop: '3px',
                    lineHeight: 1.45,
                  }}
                >
                  {varianceConfirmed
                    ? `Konfirmasi: Sif akan ditutup dengan selisih ${liveDifference > 0 ? `+${rupiah(liveDifference)} (Lebih)` : `-${rupiah(Math.abs(liveDifference))} (Kurang)`} dari nominal seharusnya ${rupiah(effectiveExpectedCash)}. Klik "Ya, Tetap Tutup Sif" untuk melanjutkan (tanpa PIN Owner, tercatat di akun Owner).`
                    : 'Periksa kembali uang fisik di laci jika perlu. Tidak memerlukan PIN otorisasi Owner, namun selisih & nominal ini akan tetap tercatat di laporan akun Owner.'}
                </div>
              )}
            </div>
          )}

          {/* 4. CATATAN TUTUP SIF */}
          <label style={{ display: 'block', marginBottom: '14px' }}>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: '#444',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '4px',
              }}
            >
              <span>
                {liveDifference !== 0 ? 'Catatan Alasan Selisih Kas (Opsional)' : 'Catatan Tutup Sif (Opsional)'}
              </span>
              {liveDifference !== 0 && (
                <span style={{ color: '#64748b', fontSize: '11px' }}>Akan tampil di laporan Owner</span>
              )}
            </span>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={liveDifference !== 0 ? 'Contoh: Kembalian kurang pecahan / kelebihan hitung' : 'Catatan'}
              style={{
                width: '100%',
                padding: '8px 12px',
                border: '1px solid #d1d1d1',
                borderRadius: '6px',
                fontSize: '13px',
                backgroundColor: '#ffffff',
                outline: 'none',
              }}
            />
          </label>

          <p style={{ fontSize: '12px', color: '#777', margin: 0 }}>
            * Setelah sif dikunci dan direkonsiliasi, hasil laporan akhir akan ditampilkan sebelum sesi keluar otomatis.
          </p>
        </div>

        <footer className="modal-actions" style={{ padding: '14px 20px', borderTop: '1px solid #eee' }}>
          <button type="button" onClick={onClose} disabled={loading}>
            Batal
          </button>
          <button
            type="button"
            className="bo-primary danger"
            disabled={loading}
            onClick={handleClose}
          >
            {loading
              ? 'Menyimpan & Menutup Sif...'
              : varianceConfirmed && liveDifference !== 0
              ? 'Ya, Tetap Tutup Sif (Tercatat Selisih)'
              : 'Tutup Sif & Rekonsiliasi'}
          </button>
        </footer>
      </div>
    </div>
  );
}
