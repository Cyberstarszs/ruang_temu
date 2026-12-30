'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useShift } from '@/context/ShiftContext';
import { useOfflineSync } from '@/context/OfflineSyncContext';
import { isAndroidApkRuntime } from '@/lib/api';
import { OfflineOrdersModal } from '@/components/pos/OfflineOrdersModal';
import { Icon } from '@/components/common/Icons';
import { AlertTriangle } from 'lucide-react';
import { useCloseButtonNudge } from '@/lib/useCloseButtonNudge';
import { rupiah, formatTime } from '@/lib/utils';
import { api } from '@/lib/api';

function getCashierInitials(name?: string | null): string {
  const value = String(name || 'Kasir').trim();
  const parts = value.split(/\s+/).filter(Boolean);
  return (parts.length > 1 ? `${parts[0][0]}${parts[parts.length - 1][0]}` : value.slice(0, 2)).toUpperCase();
}

interface PosHeaderProps {
  onOpenHistory: () => void;
  onOpenPrinter: () => void;
  onOpenMatrix: () => void;
  onOpenShiftModal: (modal: 'open' | 'recap' | 'cash' | 'deposit' | 'close') => void;
  onOpenHeldOrders: () => void;
  onSwitchToAdmin?: () => void;
  heldOrdersCount?: number;
  printerOnline?: boolean;
  isCartOpen?: boolean;
  onToggleCart?: () => void;
  cartItemCount?: number;
  cartGrandTotal?: number;
  ignoreStockEnabled?: boolean;
  ignoreStockReady?: boolean;
  onIgnoreStockChange?: (enabled: boolean, stockOverrideToken?: string) => void;
}

export function PosHeader({
  onOpenHistory,
  onOpenPrinter,
  onOpenMatrix,
  onOpenShiftModal,
  onOpenHeldOrders,
  onSwitchToAdmin,
  heldOrdersCount = 0,
  printerOnline = true,
  isCartOpen = true,
  onToggleCart,
  cartItemCount = 0,
  cartGrandTotal = 0,
  ignoreStockEnabled = false,
  ignoreStockReady = true,
  onIgnoreStockChange,
}: PosHeaderProps) {
  const { user, logout } = useAuth();
  const { shift, summary, hasActiveShift, refreshShift } = useShift();
  const { isOnline, pendingOfflineCount, failedCount, isSyncing, triggerSync } = useOfflineSync();
  const [offlineModalOpen, setOfflineModalOpen] = useState(false);
  const [shiftDropdownOpen, setShiftDropdownOpen] = useState(false);
  const [shiftMinutes, setShiftMinutes] = useState(0);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [isApk, setIsApk] = useState(false);
  const [ignoreStockPinOpen, setIgnoreStockPinOpen] = useState(false);
  const [ignoreStockPin, setIgnoreStockPin] = useState('');
  const [ignoreStockPinError, setIgnoreStockPinError] = useState('');
  const [verifyingIgnoreStockPin, setVerifyingIgnoreStockPin] = useState(false);

  const handleIgnoreStockToggle = async () => {
    if (ignoreStockEnabled) {
      onIgnoreStockChange?.(false);
      return;
    }
    setIgnoreStockPin('');
    setIgnoreStockPinError('');
    setIgnoreStockPinOpen(true);
  };

  const confirmIgnoreStock = async () => {
    if (!/^\d{4,6}$/.test(ignoreStockPin.trim())) {
      setIgnoreStockPinError('PIN Owner harus berisi 4 sampai 6 angka.');
      return;
    }
    setVerifyingIgnoreStockPin(true);
    setIgnoreStockPinError('');
    try {
      const res = await api.auth.verifyPin(ignoreStockPin.trim());
      if (res.success) {
      onIgnoreStockChange?.(true, res.data?.stockOverrideToken);
        setIgnoreStockPinOpen(false);
      } else {
        setIgnoreStockPinError(res.message || 'PIN Owner tidak valid.');
      }
    } catch (err: any) {
      setIgnoreStockPinError(err.message || 'PIN Owner tidak valid.');
    } finally {
      setVerifyingIgnoreStockPin(false);
    }
  };

  useEffect(() => {
    setIsApk(isAndroidApkRuntime());
  }, []);
  const { isNudged, triggerNudge } = useCloseButtonNudge();

  const shiftRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!shift?.opened_at) return;
    const updateDuration = () => {
      const opened = new Date(shift.opened_at).getTime();
      const now = Date.now();
      const mins = Math.max(0, Math.floor((now - opened) / 60000));
      setShiftMinutes(mins);
    };
    updateDuration();
    const interval = setInterval(updateDuration, 60000);
    return () => clearInterval(interval);
  }, [shift?.opened_at]);

  // Click outside & Escape listeners to close popovers smoothly on both mouse and touchscreen
  useEffect(() => {
    const handleCloseOutside = (e: MouseEvent | PointerEvent) => {
      const target = e.target as Node;
      if (shiftRef.current && !shiftRef.current.contains(target)) {
        setShiftDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShiftDropdownOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleCloseOutside);
    document.addEventListener('mousedown', handleCloseOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handleCloseOutside);
      document.removeEventListener('mousedown', handleCloseOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const hours = Math.floor(shiftMinutes / 60);
  const mins = shiftMinutes % 60;

  return (
    <>
      <header className="pos-navbar">
        {/* Left: Cashier Profile & Shift Trigger + Fitur Pengeluaran */}
        <div className="pos-navbar-left">
          <div ref={shiftRef} style={{ position: 'relative' }}>
            <button
              className={`pos-shift ${shiftDropdownOpen ? 'pos-shift-open' : ''}`}
            onClick={() => {
              const nextOpen = !shiftDropdownOpen;
              setShiftDropdownOpen(nextOpen);
              if (nextOpen && hasActiveShift) {
                refreshShift();
              }
            }}
            title={shiftDropdownOpen ? 'Tutup Menu Sif Kasir (Esc)' : 'Buka Menu Sif & Profil Kasir'}
            aria-expanded={shiftDropdownOpen}
            style={{
              height: '34px',
              width: 'fit-content',
              minWidth: 'unset',
              maxWidth: 'fit-content',
              display: 'inline-flex',
              alignItems: 'center',
              padding: '0 9px 0 4px',
              gap: '6px',
              borderRadius: '9999px',
              background: 'rgba(255, 255, 255, 0.12)',
              border: '1px solid rgba(255, 255, 255, 0.22)',
              backdropFilter: 'blur(8px)',
              WebkitBackdropFilter: 'blur(8px)',
              boxShadow: '0 1px 2px rgba(0, 0, 0, 0.12)',
            }}
          >
            <div style={{ position: 'relative', width: '24px', height: '24px', flexShrink: 0 }}>
              <span
                className="shift-photo pos-cashier-initials"
                aria-label={user?.name || 'Kasir'}
                style={{
                  width: '24px',
                  height: '24px',
                  borderRadius: '50%',
                  border: '1.5px solid #d4a373',
                  display: 'block',
                }}
              >
                {getCashierInitials(user?.name)}
              </span>
              {hasActiveShift && (
                <span
                  style={{
                    position: 'absolute',
                    bottom: '-1px',
                    right: '-1px',
                    width: '7px',
                    height: '7px',
                    backgroundColor: '#22c55e',
                    borderRadius: '50%',
                    border: '1.5px solid #324036',
                  }}
                  title="Sif Aktif"
                />
              )}
            </div>
            <span style={{ textAlign: 'left', lineHeight: '1.15' }}>
              <b style={{ fontSize: '12px', fontWeight: 600, color: '#ffffff', display: 'block' }}>
                {user?.name || 'Kasir RUANG TEMU'}
              </b>
              <small style={{ fontSize: '10px', color: 'rgba(255, 255, 255, 0.82)', display: 'block' }}>
                {hasActiveShift ? (
                  <>Shift {shift?.shift_sequence || 1} Aktif · {hours > 0 ? `${hours}j ` : ''}{mins}m</>
                ) : (
                  <span style={{ color: '#ffb4b4', fontWeight: 600 }}>Sif Belum Dibuka</span>
                )}
              </small>
            </span>
            <span className={`pos-shift-chevron ${shiftDropdownOpen ? 'is-open' : ''}`} aria-hidden="true" style={{ color: '#ffffff' }}>
              <Icon name="chevronDown" size={12} />
            </span>
          </button>

          {/* Shift Popover Dropdown - Modern, Professional, Clean Presentation */}
          {shiftDropdownOpen && (
            <aside
              className="shift-popover"
              style={{
                width: '340px',
                maxHeight: '86vh',
                overflowY: 'auto',
                padding: '16px',
                borderRadius: '16px',
                boxShadow: '0 20px 40px rgba(0, 0, 0, 0.16), 0 4px 12px rgba(0, 0, 0, 0.08)',
                border: '1px solid #e2e8f0',
                background: '#ffffff',
              }}
            >
              {/* Header: User Profile Info + Close Button */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingBottom: '12px',
                  borderBottom: '1px solid #f1f5f9',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                  <span
                    className="pos-cashier-initials"
                    aria-label={user?.name || 'Kasir'}
                    style={{
                      width: '40px',
                      height: '40px',
                      borderRadius: '50%',
                      border: '2px solid #57695b',
                      objectFit: 'cover',
                      flexShrink: 0,
                    }}
                  >
                    {getCashierInitials(user?.name)}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <b
                      style={{
                        fontSize: '14px',
                        fontWeight: 700,
                        color: '#1e293b',
                        display: 'block',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {user?.name || 'Kasir'}
                    </b>
                    <span
                      style={{
                        display: 'inline-block',
                        fontSize: '11px',
                        fontWeight: 600,
                        color: '#57695b',
                        backgroundColor: '#edf3ee',
                        padding: '1.5px 7px',
                        borderRadius: '999px',
                        marginTop: '2px',
                      }}
                    >
                      {user?.role === 'OWNER' ? 'Owner / Pengelola' : 'Kasir Operasional'}
                      {hasActiveShift ? ` · Shift ${shift?.shift_sequence || 1}` : ''}
                    </span>
                  </div>
                </div>

                {/* Circular Clean Close Button */}
                <button
                  type="button"
                  className="shift-popover-close"
                  onClick={() => setShiftDropdownOpen(false)}
                  title="Tutup Menu Sif (Esc)"
                  aria-label="Tutup Menu Sif"
                  style={{
                    width: '28px',
                    height: '28px',
                    minWidth: '28px',
                    maxWidth: '28px',
                    minHeight: '28px',
                    maxHeight: '28px',
                    padding: 0,
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: '#f1f5f9',
                    border: '1px solid #e2e8f0',
                    color: '#64748b',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  <Icon name="close" size={14} />
                </button>
              </div>

              {/* Shift Metrics 2x2 Grid */}
              {hasActiveShift && shift ? (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, 1fr)',
                    gap: '8px',
                    padding: '12px 0',
                    borderBottom: '1px dashed #e2e8f0',
                  }}
                >
                  <div
                    style={{
                      padding: '8px 10px',
                      backgroundColor: '#f8faf9',
                      borderRadius: '10px',
                      border: '1px solid #edf2ee',
                    }}
                  >
                    <span style={{ fontSize: '11px', color: '#64748b', display: 'block' }}>Mulai Sif</span>
                    <b style={{ fontSize: '13px', fontWeight: 700, color: '#1e293b', marginTop: '2px', display: 'block' }}>
                      {formatTime(shift.opened_at)}
                    </b>
                  </div>
                  <div
                    style={{
                      padding: '8px 10px',
                      backgroundColor: '#f8faf9',
                      borderRadius: '10px',
                      border: '1px solid #edf2ee',
                    }}
                  >
                    <span style={{ fontSize: '11px', color: '#64748b', display: 'block' }}>Durasi Sif</span>
                    <b style={{ fontSize: '13px', fontWeight: 700, color: '#1e293b', marginTop: '2px', display: 'block' }}>
                      {hours}j {mins}m
                    </b>
                  </div>
                  <div
                    style={{
                      padding: '8px 10px',
                      backgroundColor: '#f8faf9',
                      borderRadius: '10px',
                      border: '1px solid #edf2ee',
                    }}
                  >
                    <span style={{ fontSize: '11px', color: '#64748b', display: 'block' }}>Modal Awal</span>
                    <b style={{ fontSize: '13px', fontWeight: 700, color: '#1e293b', marginTop: '2px', display: 'block' }}>
                      {rupiah(shift.opening_cash)}
                    </b>
                  </div>
                  <div
                    style={{
                      padding: '8px 10px',
                      backgroundColor: '#f8faf9',
                      borderRadius: '10px',
                      border: '1px solid #edf2ee',
                    }}
                  >
                    <span style={{ fontSize: '11px', color: '#64748b', display: 'block' }}>Transaksi</span>
                    <b style={{ fontSize: '13px', fontWeight: 700, color: '#1e293b', marginTop: '2px', display: 'block' }}>
                      {summary?.orderCount || 0} struk
                    </b>
                  </div>

                  {/* Keterangan Kas Tunai Akhir */}
                  {(() => {
                    const openingCashVal = Number(summary?.openingCash ?? shift.opening_cash ?? 0);
                    const cashInVal = Number(summary?.totalCashIn || 0);
                    const cashOutVal = Number(summary?.totalCashOut || 0);
                    const cashSalesVal = Number(summary?.cashSalesTotal || 0);
                    const expectedCashVal = Number(
                      summary?.expectedCash ?? (openingCashVal + cashInVal - cashOutVal + cashSalesVal)
                    );

                    const openingNonCashVal = Number(summary?.openingNonCash || 0);
                    const nonCashInVal = Number(summary?.totalNonCashIn || 0);
                    const nonCashOutVal = Number(summary?.totalNonCashOut || 0);
                    const nonCashSalesVal = Number(summary?.nonCashSalesTotal || 0);
                    const expectedNonCashVal = Number(
                      summary?.expectedNonCash ?? (openingNonCashVal + nonCashInVal - nonCashOutVal + nonCashSalesVal)
                    );

                    return (
                      <>
                        <div
                          style={{
                            gridColumn: 'span 2',
                            padding: '9px 10px',
                            backgroundColor: '#f0fdf4',
                            borderRadius: '10px',
                            border: '1px solid #bbf7d0',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 700, color: '#166534' }}>
                              Kas Tunai Akhir
                            </span>
                            <b style={{ fontSize: '13.5px', fontWeight: 800, color: '#15803d' }}>
                              {rupiah(expectedCashVal)}
                            </b>
                          </div>
                          <span style={{ fontSize: '10px', color: '#166534', opacity: 0.9, display: 'block', marginTop: '3px', lineHeight: 1.35 }}>
                            Awal {rupiah(openingCashVal)} + Masuk {rupiah(cashInVal)} - Keluar {rupiah(cashOutVal)} + Jual {rupiah(cashSalesVal)}
                          </span>
                        </div>

                        <div
                          style={{
                            gridColumn: 'span 2',
                            padding: '9px 10px',
                            backgroundColor: '#f0f9ff',
                            borderRadius: '10px',
                            border: '1px solid #bae6fd',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 700, color: '#0369a1' }}>
                              Rekap Non-Tunai Akhir
                            </span>
                            <b style={{ fontSize: '13.5px', fontWeight: 800, color: '#0284c7' }}>
                              {rupiah(expectedNonCashVal)}
                            </b>
                          </div>
                          <span style={{ fontSize: '10px', color: '#0369a1', opacity: 0.9, display: 'block', marginTop: '3px', lineHeight: 1.35 }}>
                            Awal {rupiah(openingNonCashVal)} + Masuk {rupiah(nonCashInVal)} - Keluar {rupiah(nonCashOutVal)} + Jual {rupiah(nonCashSalesVal)}
                          </span>
                        </div>
                      </>
                    );
                  })()}
                </div>
              ) : (
                <div
                  style={{
                    padding: '10px 12px',
                    background: '#fffbeb',
                    color: '#92400e',
                    border: '1px solid #fef3c7',
                    borderRadius: '10px',
                    fontSize: '12px',
                    margin: '10px 0',
                    lineHeight: '1.4',
                  }}
                >
                  Kasir belum membuka sif hari ini. Silakan buka sif untuk mulai melayani transaksi.
                </div>
              )}

              {/* Action Buttons List */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', marginTop: '8px' }}>
                {!hasActiveShift ? (
                  <button
                    type="button"
                    className="shift-action-btn"
                    onClick={() => {
                      setShiftDropdownOpen(false);
                      onOpenShiftModal('open');
                    }}
                    style={{
                      color: '#57695b',
                      fontWeight: 600,
                      backgroundColor: '#edf3ee',
                      borderRadius: '8px',
                      padding: '8px 10px',
                      border: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      cursor: 'pointer',
                      fontSize: '13px',
                      width: '100%',
                    }}
                  >
                    <Icon name="wallet" size={17} />
                    Buka Sif Kasir Baru
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="shift-action-btn"
                      onClick={() => {
                        setShiftDropdownOpen(false);
                        onOpenShiftModal('recap');
                      }}
                      style={{
                        padding: '8px 10px',
                        border: 'none',
                        background: 'transparent',
                        borderRadius: '8px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        color: '#334155',
                        fontSize: '13px',
                        fontWeight: 500,
                        cursor: 'pointer',
                        width: '100%',
                        textAlign: 'left',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#f1f5f9')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                    >
                      <Icon name="receipt" size={17} className="text-slate-500" />
                      Rekap Sif Kasir
                    </button>
                    <button
                      type="button"
                      className="shift-action-btn"
                      onClick={() => {
                        setShiftDropdownOpen(false);
                        onOpenShiftModal('cash');
                      }}
                      style={{
                        padding: '8px 10px',
                        border: 'none',
                        background: 'transparent',
                        borderRadius: '8px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        color: '#334155',
                        fontSize: '13px',
                        fontWeight: 500,
                        cursor: 'pointer',
                        width: '100%',
                        textAlign: 'left',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#f1f5f9')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                    >
                      <Icon name="wallet" size={17} className="text-slate-500" />
                      Kas Masuk / Kas Keluar Operasional
                    </button>
                    <button
                      type="button"
                      className="shift-action-btn"
                      onClick={() => {
                        setShiftDropdownOpen(false);
                        onOpenShiftModal('deposit');
                      }}
                      style={{
                        padding: '8px 10px',
                        border: 'none',
                        background: 'transparent',
                        borderRadius: '8px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        color: '#334155',
                        fontSize: '13px',
                        fontWeight: 500,
                        cursor: 'pointer',
                        width: '100%',
                        textAlign: 'left',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#f1f5f9')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                    >
                      <Icon name="send" size={17} className="text-slate-500" />
                      Ajukan Setoran Harian
                    </button>
                    <button
                      type="button"
                      className="shift-action-btn"
                      onClick={() => {
                        setShiftDropdownOpen(false);
                        onOpenShiftModal('close');
                      }}
                      style={{
                        padding: '8px 10px',
                        border: 'none',
                        background: 'transparent',
                        borderRadius: '8px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        color: '#dc2626',
                        fontSize: '13px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        width: '100%',
                        textAlign: 'left',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#fef2f2')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                    >
                      <Icon name="calculator" size={17} className="text-red-600" />
                      Tutup Sif Kasir (Blind Cash Close)
                    </button>
                  </>
                )}

                {/* Secondary tools & shortcuts */}
                <div style={{ padding: '6px 0 2px 0', borderTop: '1px solid #f1f5f9', marginTop: '6px' }}>
                  <button
                    type="button"
                    disabled={!ignoreStockReady}
                    onClick={() => void handleIgnoreStockToggle()}
                    style={{
                      padding: '9px 10px',
                      border: `1px solid ${ignoreStockEnabled ? '#f59e0b' : '#e2e8f0'}`,
                      background: ignoreStockEnabled ? '#fffbeb' : '#ffffff',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: ignoreStockEnabled ? '#92400e' : '#475569',
                      fontWeight: 700,
                      width: '100%',
                      textAlign: 'left',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: ignoreStockReady ? 'pointer' : 'wait',
                      opacity: ignoreStockReady ? 1 : 0.65,
                      marginBottom: '6px',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}><AlertTriangle size={14} /> Abaikan Stok</span>
                    <span>{ignoreStockEnabled ? 'Aktif' : 'Nonaktif'}</span>
                  </button>
                  {user?.role === 'OWNER' && (
                    <button
                      type="button"
                      onClick={() => {
                        setShiftDropdownOpen(false);
                        onOpenMatrix();
                      }}
                      style={{
                        padding: '7px 10px',
                        border: 'none',
                        background: 'transparent',
                        borderRadius: '8px',
                        fontSize: '12.5px',
                        color: '#475569',
                        width: '100%',
                        textAlign: 'left',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        cursor: 'pointer',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#f1f5f9')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                    >
                      <Icon name="trendingUp" size={15} />
                      Matriks Keputusan Menu (BCG)
                    </button>
                  )}

                  {user?.role === 'OWNER' && onSwitchToAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setShiftDropdownOpen(false);
                        onSwitchToAdmin();
                      }}
                      style={{
                        padding: '7px 10px',
                        border: 'none',
                        background: 'transparent',
                        borderRadius: '8px',
                        fontSize: '12.5px',
                        color: '#57695b',
                        fontWeight: 600,
                        width: '100%',
                        textAlign: 'left',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        cursor: 'pointer',
                        marginTop: '2px',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#edf3ee')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                    >
                      <Icon name="dashboard" size={15} />
                      Masuk Mode Backoffice
                    </button>
                  )}

                  {isApk && (
                    <button
                      type="button"
                      onClick={() => {
                        setShiftDropdownOpen(false);
                        (window as any).AndroidGateway?.openSettings?.();
                      }}
                      style={{
                        padding: '7px 10px',
                        border: 'none',
                        background: 'transparent',
                        borderRadius: '8px',
                        fontSize: '12.5px',
                        color: '#475569',
                        fontWeight: 600,
                        width: '100%',
                        textAlign: 'left',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        cursor: 'pointer',
                        marginTop: '2px',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#f1f5f9')}
                      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                    >
                      <Icon name="settings" size={15} />
                      Pengaturan Server APK
                    </button>
                  )}
                </div>

                {/* Logout Button */}
                <button
                  type="button"
                  onClick={() => {
                    setShiftDropdownOpen(false);
                    setLogoutConfirmOpen(true);
                  }}
                  style={{
                    padding: '8px 10px',
                    border: 'none',
                    borderTop: '1px solid #f1f5f9',
                    background: 'transparent',
                    borderRadius: '8px',
                    fontSize: '12.5px',
                    color: '#dc2626',
                    fontWeight: 600,
                    width: '100%',
                    textAlign: 'left',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    cursor: 'pointer',
                    marginTop: '4px',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#fef2f2')}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                >
                  <Icon name="logout" size={15} />
                  Keluar Sesi Kasir
                </button>
              </div>
            </aside>
          )}
        </div>

        {/* Fitur Pengeluaran Kas Operasional (Beli Es Batu, Gas LPG, dll) */}
        <button
          type="button"
          onClick={() => {
            if (!hasActiveShift) {
              onOpenShiftModal('open');
            } else {
              onOpenShiftModal('cash');
            }
          }}
          className="pos-nav-btn pos-nav-expense-btn"
          title="Catat Pengeluaran Kas Operasional (Beli Es Batu, Gas LPG, Bahan Baku, dll)"
          aria-label="Catat Pengeluaran Kas Operasional"
        >
          <Icon name="wallet" size={13} />
          <span className="pos-nav-text">Pengeluaran</span>
        </button>

        {/* Status Offline Badge (Berdampingan dengan Pengeluaran di Kiri) */}
        {!isOnline && (
          <button
            type="button"
            onClick={() => setOfflineModalOpen(true)}
            className="pos-nav-btn"
            style={{
              backgroundColor: 'rgba(239, 68, 68, 0.18)',
              border: '1px solid #ef4444',
              color: '#ef4444',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '0 8px',
              cursor: 'pointer',
            }}
            title="Koneksi terputus! Mode Offline aktif. Klik untuk melihat antrean transaksi offline."
          >
            <span
              style={{
                width: '7px',
                height: '7px',
                borderRadius: '50%',
                backgroundColor: '#ef4444',
                boxShadow: '0 0 6px #ef4444',
              }}
            />
            <span className="pos-nav-text">Offline</span>
          </button>
        )}

        {/* Pending Offline Orders Sync Button */}
        {pendingOfflineCount > 0 && (
          <button
            type="button"
            onClick={() => setOfflineModalOpen(true)}
            className="pos-nav-btn"
            style={{
              backgroundColor:
                failedCount > 0
                  ? 'rgba(239, 68, 68, 0.18)'
                  : isSyncing
                  ? 'rgba(59, 130, 246, 0.2)'
                  : 'rgba(245, 158, 11, 0.2)',
              border:
                failedCount > 0
                  ? '1.5px solid #ef4444'
                  : isSyncing
                  ? '1px solid #3b82f6'
                  : '1px solid #f59e0b',
              color:
                failedCount > 0
                  ? '#dc2626'
                  : isSyncing
                  ? '#2563eb'
                  : '#b45309',
              fontWeight: 700,
              cursor: 'pointer',
            }}
            title="Klik untuk membuka pengelola dan resolusi transaksi offline"
          >
            <Icon name="rotateCcw" size={13} className={isSyncing ? 'spin' : ''} />
            <span className="pos-nav-text">
              {failedCount > 0
                ? `Sinkron Bermasalah (${failedCount})`
                : isSyncing
                ? 'Sinkron...'
                : `Sinkron (${pendingOfflineCount})`}
            </span>
          </button>
        )}
      </div>

      {/* Center: Brand Wordmark (Mathematically Centered, Safe Zone Protected) */}
        <div className="pos-brand-center" aria-label="Ruang Temu Brand">
          <img
            src="/brand/ruang-temu-navbar.png"
            alt="ruang temu."
            className="brand-wordmark"
            style={{
              height: '32px',
              maxHeight: '34px',
              width: 'auto',
              objectFit: 'contain',
              display: 'block',
              filter: 'drop-shadow(0 1px 2px rgba(0, 0, 0, 0.22))',
              transition: 'all 0.2s ease',
            }}
          />
        </div>

        {/* Right: Quick Operational Tools */}
        <div className="pos-navbar-actions">
          {/* Held Orders (Pesanan Ditahan) */}
          <button
            type="button"
            onClick={onOpenHeldOrders}
            className={`pos-nav-btn ${heldOrdersCount > 0 ? 'pos-nav-btn-active' : ''}`}
            title="Daftar Pesanan Ditahan (Tersimpan di Database)"
            aria-label="Pesanan Ditahan"
          >
            <Icon name="pause" size={13} />
            <span className="pos-nav-text">Tahan</span>
            {heldOrdersCount > 0 && (
              <span className="pos-nav-badge">
                {heldOrdersCount}
              </span>
            )}
          </button>

          {/* Order History */}
          <button
            onClick={onOpenHistory}
            className="pos-nav-btn"
            title="Riwayat Transaksi POS & Cetak Ulang Struk"
            aria-label="Riwayat Transaksi"
          >
            <Icon name="history" size={13} />
            <span className="pos-nav-text">Riwayat</span>
          </button>

          {/* Printer Status */}
          <button
            onClick={onOpenPrinter}
            className="pos-nav-btn"
            title={`Status Printer: ${printerOnline ? 'Dapur & Bar Online' : 'Printer Offline'}`}
            aria-label="Status Printer"
          >
            <Icon name="printer" size={13} />
            <span className="pos-nav-text">Printer</span>
            <span className="pos-printer-dots">
              <i style={{ backgroundColor: printerOnline ? '#2e7d32' : '#c62828' }} />
              <i style={{ backgroundColor: printerOnline ? '#2e7d32' : '#c62828' }} />
            </span>
          </button>

          {/* Cart Indicator / Toggle Button */}
          {onToggleCart && (
            <button
              onClick={onToggleCart}
              className={`pos-nav-btn pos-nav-cart-btn ${isCartOpen ? 'pos-nav-cart-open' : ''}`}
              title={isCartOpen ? 'Sembunyikan Panel Keranjang' : 'Buka Panel Keranjang'}
              aria-label="Toggle Keranjang"
            >
              <Icon name="bag" size={13} />
              <span className="pos-nav-text">Keranjang</span>
              {cartItemCount > 0 && (
                <span className="pos-nav-badge-accent">
                  {cartItemCount}
                </span>
              )}
            </button>
          )}

          {/* Quick Logout Button */}
          <button
            onClick={() => setLogoutConfirmOpen(true)}
            className="pos-nav-btn pos-nav-icon-btn"
            title="Keluar dari Akun Kasir"
            aria-label="Keluar"
          >
            <Icon name="logout" size={13} />
          </button>
        </div>
      </header>

      {ignoreStockPinOpen && (
        <div className="bo-modal-layer" onClick={(e) => e.target === e.currentTarget && setIgnoreStockPinOpen(false)}>
          <div className="bo-confirm" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h2>Aktifkan Abaikan Stok</h2>
            <p>Masukkan PIN Owner untuk mengizinkan kasir menjual menu meskipun stok sistem belum diperbarui.</p>
            {ignoreStockPinError && <div style={{ color: '#b91c1c', background: '#fef2f2', padding: '8px 10px', borderRadius: '8px', fontSize: '12px' }}>{ignoreStockPinError}</div>}
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={ignoreStockPin}
              onChange={(e) => setIgnoreStockPin(e.target.value.replace(/\D/g, ''))}
              placeholder="PIN Owner"
              autoFocus
              style={{ width: '100%', marginTop: '12px', padding: '10px 12px', border: '1px solid #cbd5e1', borderRadius: '8px', boxSizing: 'border-box' }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' }}>
              <button type="button" onClick={() => setIgnoreStockPinOpen(false)} disabled={verifyingIgnoreStockPin}>Batal</button>
              <button type="button" className="bo-primary" onClick={() => void confirmIgnoreStock()} disabled={verifyingIgnoreStockPin}>{verifyingIgnoreStockPin ? 'Memeriksa...' : 'Aktifkan'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Logout Confirmation Dialog */}
      {logoutConfirmOpen && (
        <div
          className="bo-modal-layer"
          onClick={(e) => {
            if (e.target === e.currentTarget) triggerNudge();
          }}
        >
          <div className="bo-confirm pos-logout-confirm" role="alertdialog" onClick={(e) => e.stopPropagation()}>
            <h2>Keluar dari Akun Kasir?</h2>
            <p>
              {hasActiveShift
                ? 'Sif kasir aktif harus ditutup dan direkonsiliasi sebelum logout.'
                : 'Pastikan transaksi aktif sudah selesai.'}
            </p>
            <div>
              <button
                type="button"
                className={isNudged() ? 'close-attention-ring' : undefined}
                onClick={() => setLogoutConfirmOpen(false)}
              >
                Batal
              </button>
              <button
                className="bo-primary"
                onClick={() => {
                  setLogoutConfirmOpen(false);
                  if (hasActiveShift) {
                    onOpenShiftModal('close');
                  } else {
                    logout();
                  }
                }}
              >
                {hasActiveShift ? 'Tutup sif & lanjutkan' : 'Keluar'}
              </button>
            </div>
          </div>
        </div>
      )}
      {offlineModalOpen && (
        <OfflineOrdersModal onClose={() => setOfflineModalOpen(false)} />
      )}
    </>
  );
}
