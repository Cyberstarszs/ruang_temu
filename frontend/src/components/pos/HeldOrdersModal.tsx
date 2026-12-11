'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { HeldOrder } from '@/types';
import { rupiah, formatDateTime } from '@/lib/utils';
import { Icon } from '@/components/common/Icons';

interface HeldOrdersModalProps {
  heldOrders: HeldOrder[];
  activeHeldOrderId?: string | null;
  hasActiveUnsavedCart?: boolean;
  isLoading?: boolean;
  onRefresh?: () => Promise<void> | void;
  onRecall: (order: HeldOrder) => void;
  onDelete: (id: string) => Promise<{ success: boolean; message?: string } | void> | void;
  onClose: () => void;
}

function formatHeldAgeLabel(isoDate: string): string {
  const heldTime = new Date(isoDate).getTime();
  if (Number.isNaN(heldTime)) return '';
  const diffMs = Math.max(0, Date.now() - heldTime);
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return 'Hari ini';
  if (diffDays === 1) return 'Kemarin';
  if (diffDays < 7) return `${diffDays} hari lalu`;
  const weeks = Math.floor(diffDays / 7);
  if (weeks < 5) return `${weeks} minggu lalu`;
  const months = Math.floor(diffDays / 30);
  return `${months} bulan lalu`;
}

export function HeldOrdersModal({
  heldOrders,
  activeHeldOrderId,
  hasActiveUnsavedCart = false,
  isLoading = false,
  onRefresh,
  onRecall,
  onDelete,
  onClose,
}: HeldOrdersModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [orderToDelete, setOrderToDelete] = useState<HeldOrder | null>(null);
  const [orderToReplaceConfirm, setOrderToReplaceConfirm] = useState<HeldOrder | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    onRefresh?.();
  }, [onRefresh]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return heldOrders;
    return heldOrders.filter((order) => {
      const tableText = order.selectedTable?.number ? `meja ${order.selectedTable.number}` : '';
      const itemNames = (order.items || []).map((i) => i.product?.name || '').join(' ');
      const target = [
        order.holdCode || '',
        order.customerName || '',
        order.customer?.name || '',
        order.customer?.phone_number || '',
        order.takeawayName || '',
        order.orderNote || '',
        order.heldByName || '',
        tableText,
        itemNames,
      ]
        .join(' ')
        .toLowerCase();
      return target.includes(q);
    });
  }, [heldOrders, searchQuery]);

  const handleRecallClick = (order: HeldOrder) => {
    setActionError('');
    if (hasActiveUnsavedCart && activeHeldOrderId !== order.id) {
      setOrderToReplaceConfirm(order);
      return;
    }
    onRecall(order);
  };

  const handleConfirmDelete = async () => {
    if (!orderToDelete || isDeleting) return;
    setActionError('');
    setIsDeleting(true);
    try {
      const res = await onDelete(orderToDelete.id);
      if (res && res.success === false) {
        setActionError(res.message || 'Gagal menghapus pesanan ditahan.');
        return;
      }
      setOrderToDelete(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="bo-modal-layer" onClick={onClose}>
      <div
        className="bo-modal"
        role="dialog"
        aria-modal="true"
        style={{ maxWidth: '660px', width: '94%', maxHeight: '86vh', display: 'flex', flexDirection: 'column' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="bo-modal-head">
          <div>
            <h2>Pesanan Ditahan ({heldOrders.length})</h2>
            <p style={{ fontSize: '11.5px', color: '#64748b', margin: '2px 0 0' }}>
              Tersimpan di database — aman lintas shift, hari, dan perangkat kasir.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            {onRefresh && (
              <button
                type="button"
                onClick={() => onRefresh()}
                disabled={isLoading}
                title="Muat ulang daftar pesanan ditahan"
                aria-label="Muat ulang"
              >
                <Icon name="rotateCcw" size={16} className={isLoading ? 'spin' : ''} />
              </button>
            )}
            <button type="button" onClick={onClose} aria-label="Tutup">
              <Icon name="close" size={18} />
            </button>
          </div>
        </header>

        {/* Search Bar */}
        {heldOrders.length > 0 && (
          <div style={{ padding: '12px 20px 0' }}>
            <div style={{ position: 'relative' }}>
              <span
                style={{
                  position: 'absolute',
                  left: '11px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#6b7280',
                  display: 'flex',
                }}
              >
                <Icon name="search" size={15} />
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama pelanggan, meja, takeaway, atau kode HOLD..."
                style={{
                  width: '100%',
                  padding: '8px 32px 8px 34px',
                  borderRadius: '8px',
                  border: '1px solid #dcdfd5',
                  fontSize: '12.5px',
                  backgroundColor: '#fafaf8',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  style={{
                    position: 'absolute',
                    right: '8px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    border: 'none',
                    background: 'transparent',
                    color: '#6b7280',
                    cursor: 'pointer',
                    display: 'flex',
                  }}
                  aria-label="Hapus pencarian"
                >
                  <Icon name="close" size={14} />
                </button>
              )}
            </div>
          </div>
        )}

        {actionError && (
          <div
            style={{
              margin: '10px 20px 0',
              padding: '8px 12px',
              borderRadius: '8px',
              backgroundColor: '#fee2e2',
              border: '1px solid #fecaca',
              color: '#991b1b',
              fontSize: '12px',
            }}
          >
            {actionError}
          </div>
        )}

        {/* Content Body */}
        <div style={{ padding: '14px 20px', overflowY: 'auto', flex: 1 }}>
          {isLoading && heldOrders.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '44px 20px', color: '#71717a', fontSize: '13px' }}>
              Memuat pesanan ditahan dari database...
            </div>
          ) : heldOrders.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '44px 20px', color: '#71717a', fontSize: '13px' }}>
              Belum ada pesanan ditahan.
            </div>
          ) : filteredOrders.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '36px 20px', color: '#71717a', fontSize: '13px' }}>
              Tidak ada pesanan ditahan yang cocok dengan &quot;{searchQuery}&quot;.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {filteredOrders.map((order) => {
                const totalQty = (order.items || []).reduce((s, i) => s + i.quantity, 0);
                const isCurrentlyLoaded = activeHeldOrderId === order.id;
                const displayCustomerName =
                  order.customerName?.trim() ||
                  order.customer?.name?.trim() ||
                  '';
                const orderLabel =
                  order.orderType === 'DINE_IN'
                    ? order.selectedTable
                      ? `Meja ${order.selectedTable.number}`
                      : 'Dine-In (Tanpa Meja)'
                    : `Takeaway (${order.takeawayName || displayCustomerName || 'Tanpa Nama'})`;
                const ageLabel = formatHeldAgeLabel(order.heldAt);

                return (
                  <div
                    key={order.id}
                    style={{
                      border: isCurrentlyLoaded ? '1.5px solid #57695b' : '1px solid #e7e5dc',
                      borderRadius: '10px',
                      backgroundColor: isCurrentlyLoaded ? '#f8fbf8' : '#ffffff',
                      padding: '14px 16px',
                      boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {/* Card Header */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                        gap: '8px',
                        flexWrap: 'wrap',
                        borderBottom: '1px solid #f3f2ee',
                        paddingBottom: '10px',
                        marginBottom: '10px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        {order.holdCode && (
                          <span
                            style={{
                              padding: '2px 7px',
                              borderRadius: '4px',
                              fontSize: '10.5px',
                              fontWeight: 700,
                              fontFamily: 'monospace',
                              backgroundColor: '#f3f4f6',
                              color: '#374151',
                            }}
                          >
                            {order.holdCode}
                          </span>
                        )}
                        <span
                          style={{
                            padding: '3px 8px',
                            borderRadius: '4px',
                            fontSize: '11px',
                            fontWeight: 700,
                            letterSpacing: '0.3px',
                            backgroundColor: order.orderType === 'DINE_IN' ? '#eef4ef' : '#f3f1e9',
                            color: order.orderType === 'DINE_IN' ? '#2d6a4f' : '#6b5e3f',
                          }}
                        >
                          {orderLabel}
                        </span>
                        {displayCustomerName && (
                          <span
                            style={{
                              padding: '3px 8px',
                              borderRadius: '4px',
                              fontSize: '11px',
                              fontWeight: 700,
                              backgroundColor: '#f0f3f6',
                              color: '#3d5a80',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <Icon name="user" size={11} />
                            <span>Pelanggan: {displayCustomerName}</span>
                          </span>
                        )}
                        {isCurrentlyLoaded && (
                          <span
                            style={{
                              padding: '2px 7px',
                              borderRadius: '4px',
                              fontSize: '10.5px',
                              fontWeight: 700,
                              backgroundColor: '#fef3c7',
                              color: '#92400e',
                            }}
                          >
                            Sedang di Kasir
                          </span>
                        )}
                      </div>

                      <div style={{ textAlign: 'right', fontSize: '11px', color: '#6b7280' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '5px' }}>
                          <Icon name="clock" size={12} />
                          <span>{formatDateTime(order.heldAt)}</span>
                          {ageLabel && (
                            <span
                              style={{
                                padding: '1px 6px',
                                borderRadius: '999px',
                                fontSize: '10px',
                                fontWeight: 700,
                                backgroundColor: ageLabel === 'Hari ini' ? '#edf3ee' : '#fef3c7',
                                color: ageLabel === 'Hari ini' ? '#57695b' : '#92400e',
                              }}
                            >
                              {ageLabel}
                            </span>
                          )}
                        </div>
                        {order.heldByName && (
                          <div style={{ fontSize: '10.5px', color: '#9ca3af', marginTop: '2px' }}>
                            Kasir: {order.heldByName}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Items Summary */}
                    <div style={{ marginBottom: '12px' }}>
                      <div
                        style={{
                          fontSize: '12px',
                          color: '#555',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '4px',
                          maxHeight: '120px',
                          overflowY: 'auto',
                        }}
                      >
                        {(order.items || []).map((item, idx) => (
                          <div
                            key={idx}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              padding: '2px 0',
                            }}
                          >
                            <span>
                              <b>{item.quantity}x</b> {item.product?.name}
                              {item.customization && (item.customization.variantName || item.customization.size) && (
                                <span style={{ color: '#888', fontSize: '11px', marginLeft: '4px' }}>
                                  ({item.customization.variantName || item.customization.size}
                                  {item.customization.iceLevel ? `, ${item.customization.iceLevel}` : ''})
                                </span>
                              )}
                            </span>
                            <span style={{ fontWeight: 600 }}>{rupiah(item.itemSubtotal)}</span>
                          </div>
                        ))}
                      </div>

                      {order.orderNote && (
                        <p
                          style={{
                            fontSize: '11px',
                            color: '#777',
                            margin: '8px 0 0',
                            fontStyle: 'italic',
                            backgroundColor: '#fafaf8',
                            padding: '4px 8px',
                            borderRadius: '4px',
                          }}
                        >
                          Catatan: {order.orderNote}
                        </p>
                      )}
                    </div>

                    {/* Footer / Total & Actions */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        borderTop: '1px solid #f3f2ee',
                        paddingTop: '12px',
                      }}
                    >
                      <div>
                        <span style={{ fontSize: '11px', color: '#888', display: 'block' }}>
                          Total ({totalQty} item)
                        </span>
                        <b style={{ fontSize: '16px', color: '#272727' }}>
                          {rupiah(order.grandTotal)}
                        </b>
                      </div>

                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button
                          type="button"
                          onClick={() => setOrderToDelete(order)}
                          style={{
                            padding: '7px 12px',
                            borderRadius: '6px',
                            border: '1px solid #f5c2c7',
                            backgroundColor: '#fff',
                            color: '#a32424',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          <Icon name="trash" size={14} />
                          <span>Hapus</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRecallClick(order)}
                          style={{
                            padding: '7px 14px',
                            borderRadius: '6px',
                            border: 'none',
                            backgroundColor: '#57695b',
                            color: '#ffffff',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            boxShadow: '0 1px 2px rgba(87,105,91,0.2)',
                          }}
                        >
                          <Icon name="rotateCcw" size={14} />
                          <span>Muat ke Kasir</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <footer
          style={{
            padding: '12px 20px',
            borderTop: '1px solid #eeece6',
            backgroundColor: '#fafaf8',
            display: 'flex',
            justifyContent: 'flex-end',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '8px 16px',
              borderRadius: '6px',
              border: '1px solid #d1d1d1',
              backgroundColor: '#ffffff',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Tutup
          </button>
        </footer>
      </div>

      {/* Confirm replacing unsaved cart items */}
      {orderToReplaceConfirm && (
        <div
          className="bo-modal-layer"
          style={{ zIndex: 1100 }}
          onClick={() => setOrderToReplaceConfirm(null)}
        >
          <div
            className="bo-confirm"
            role="alertdialog"
            onClick={(e) => e.stopPropagation()}
          >
            <h2>Ganti Keranjang Aktif?</h2>
            <p>
              Keranjang kasir saat ini berisi item yang belum ditahan atau dibayar. Memuat pesanan{' '}
              <strong>{orderToReplaceConfirm.holdCode || 'ditahan'}</strong> akan mengganti isi keranjang aktif saat ini.
            </p>
            <div>
              <button
                type="button"
                onClick={() => setOrderToReplaceConfirm(null)}
              >
                Batal
              </button>
              <button
                type="button"
                className="bo-primary"
                onClick={() => {
                  const target = orderToReplaceConfirm;
                  setOrderToReplaceConfirm(null);
                  onRecall(target);
                }}
              >
                Muat ke Kasir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dialog Konfirmasi Hapus Pesanan Tahanan Kustom */}
      {orderToDelete && (
        <div
          className="bo-modal-layer"
          style={{ zIndex: 1100 }}
          onClick={() => {
            if (!isDeleting) setOrderToDelete(null);
          }}
        >
          <div
            className="bo-confirm"
            role="alertdialog"
            onClick={(e) => e.stopPropagation()}
          >
            <h2>Hapus Pesanan Ditahan?</h2>
            <p>
              <strong>
                {orderToDelete.customerName || orderToDelete.customer?.name
                  ? `${orderToDelete.customerName || orderToDelete.customer?.name}`
                  : orderToDelete.orderType === 'DINE_IN'
                  ? orderToDelete.selectedTable?.number
                    ? `Meja ${orderToDelete.selectedTable.number}`
                    : 'Dine-In'
                  : orderToDelete.takeawayName
                  ? `Takeaway (${orderToDelete.takeawayName})`
                  : 'Takeaway'}
              </strong>{' '}
              ({rupiah(orderToDelete.grandTotal)}) akan dihapus dari daftar pesanan ditahan.
            </p>
            <div>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setOrderToDelete(null)}
              >
                Batal
              </button>
              <button
                type="button"
                className="danger"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
              >
                {isDeleting ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
