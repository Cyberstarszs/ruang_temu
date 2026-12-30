'use client';

import React, { useEffect, useState, useMemo } from 'react';
import { api } from '@/lib/api';
import { AuditLog } from '@/types';
import { DateRangePicker, DateRange } from '@/components/ui/date-range-picker';
import {
  Search,
  RotateCcw,
  Clock,
  X,
  AlertTriangle,
  ClipboardCheck,
  Trash2,
  PackageCheck,
  ShoppingCart,
  Sliders,
  BadgePercent,
  Coffee,
  CheckCircle2,
  Info,
  Wallet,
} from 'lucide-react';

// Kamus Penerjemah Aksi Sistem -> Bahasa Bisnis Ramah Pemilik/Manajer
interface ActionMeta {
  title: string;
  category: string;
  categoryKey: 'SALES' | 'INVENTORY' | 'PURCHASING' | 'SETTINGS' | 'OTHER';
  color: string;
  bg: string;
  icon: React.ElementType;
  formatSummary: (details: any, targetId?: string) => string;
}

const ACTION_DICTIONARY: { [key: string]: ActionMeta } = {
  VOID_ORDER: {
    title: 'Pembatalan Transaksi (Void)',
    category: 'Kasir & Penjualan',
    categoryKey: 'SALES',
    color: '#b91c1c',
    bg: '#fee2e2',
    icon: AlertTriangle,
    formatSummary: (d) => {
      const num = d?.orderNumber || 'Pesanan Kasir';
      const amt = d?.totalAmount ? `Rp ${Number(d.totalAmount).toLocaleString('id-ID')}` : '';
      const rsn = d?.reason ? ` • Alasan: "${d.reason}"` : '';
      return `${num} dibatalkan ${amt ? `senilai ${amt}` : ''}${rsn}`;
    },
  },
  ORDER_VOID: {
    title: 'Pembatalan Transaksi (Void)',
    category: 'Kasir & Penjualan',
    categoryKey: 'SALES',
    color: '#b91c1c',
    bg: '#fee2e2',
    icon: AlertTriangle,
    formatSummary: (d) => {
      const num = d?.orderNumber || 'Pesanan';
      const rsn = d?.reason ? ` • Alasan: "${d.reason}"` : '';
      return `${num} dibatalkan${rsn}`;
    },
  },
  DELETE_HELD_ORDER: {
    title: 'Hapus Pesanan Ditahan',
    category: 'Kasir & Penjualan',
    categoryKey: 'SALES',
    color: '#b91c1c',
    bg: '#fee2e2',
    icon: Trash2,
    formatSummary: (d) => {
      const code = d?.holdCode || 'Pesanan Ditahan';
      const cust = d?.customerName || d?.takeawayName ? ` (${d.customerName || d.takeawayName})` : '';
      const amt = d?.grandTotal ? ` senilai Rp ${Number(d.grandTotal).toLocaleString('id-ID')}` : '';
      const auth = d?.approvedByOwnerName ? ` • Otorisasi: ${d.approvedByOwnerName}` : '';
      return `${code}${cust} dihapus${amt}${auth}`;
    },
  },
  RECORD_WASTAGE: {
    title: 'Bahan Rusak / Terbuang (Limbah)',
    category: 'Stok & Gudang',
    categoryKey: 'INVENTORY',
    color: '#c2410c',
    bg: '#ffedd5',
    icon: Trash2,
    formatSummary: (d) => {
      const ing = d?.ingredient || 'Bahan baku';
      const qty = d?.quantityLost !== undefined ? `${d.quantityLost} ${d?.unit || ''}` : '';
      const loss = d?.estimatedCostLoss ? ` • Beban rugi: Rp ${Number(d.estimatedCostLoss).toLocaleString('id-ID')}` : '';
      const rsn = d?.reason ? ` • Alasan: "${d.reason}"` : '';
      return `${ing} terbuang ${qty}${loss}${rsn}`;
    },
  },
  STOCKTAKE_SUBMIT: {
    title: 'Pencatatan Stock Opname Fisik',
    category: 'Stok & Gudang',
    categoryKey: 'INVENTORY',
    color: '#047857',
    bg: '#d1fae5',
    icon: ClipboardCheck,
    formatSummary: (d) => {
      if (Array.isArray(d)) {
        return `Penyesuaian saldo fisik untuk ${d.length} item bahan di gudang kafe`;
      }
      return 'Penyesuaian saldo fisik riil inventaris gudang';
    },
  },
  RECEIVE_PO: {
    title: 'Penerimaan Barang Pemasok (PO Masuk)',
    category: 'Pengadaan & Pemasok',
    categoryKey: 'PURCHASING',
    color: '#15803d',
    bg: '#dcfce7',
    icon: PackageCheck,
    formatSummary: (d) => {
      const po = d?.po_number || 'Pengadaan';
      const items = d?.received_items ? ` (${d.received_items} jenis bahan)` : '';
      return `Barang ${po} tiba di gudang dan stok fisik bertambah${items}`;
    },
  },
  CREATE_PO: {
    title: 'Pembuatan Pesanan Pengadaan (PO)',
    category: 'Pengadaan & Pemasok',
    categoryKey: 'PURCHASING',
    color: '#0369a1',
    bg: '#e0f2fe',
    icon: ShoppingCart,
    formatSummary: (d) => {
      const po = d?.po_number || 'Order baru';
      const amt = d?.total_amount ? ` senilai Rp ${Number(d.total_amount).toLocaleString('id-ID')}` : '';
      return `Pesanan pengadaan ${po} diterbitkan ke supplier${amt}`;
    },
  },
  CANCEL_PO: {
    title: 'Pembatalan Pesanan Pengadaan (PO)',
    category: 'Pengadaan & Pemasok',
    categoryKey: 'PURCHASING',
    color: '#b91c1c',
    bg: '#fee2e2',
    icon: X,
    formatSummary: (d) => {
      const po = d?.po_number || 'Pengadaan';
      return `Pesanan pembelian ${po} telah dibatalkan oleh pemilik`;
    },
  },
  UPDATE_SETTINGS: {
    title: 'Pembaruan Pengaturan Kafe',
    category: 'Pengaturan & Profil',
    categoryKey: 'SETTINGS',
    color: '#57695b',
    bg: '#f2f4ef',
    icon: Sliders,
    formatSummary: (d) => {
      const keys = Object.keys(d || {});
      if (keys.length > 0) {
        return `Memperbarui konfigurasi kafe (${keys.slice(0, 3).join(', ')}${keys.length > 3 ? '...' : ''})`;
      }
      return 'Perubahan data profil outlet, printer, atau pembulatan kasir';
    },
  },
  UPDATE_CUSTOMER_POINTS: {
    title: 'Poin Member Diubah Manual',
    category: 'Pelanggan & Loyalitas',
    categoryKey: 'OTHER',
    color: '#7c3aed',
    bg: '#f5f3ff',
    icon: Wallet,
    formatSummary: (d) => {
      const before = Number(d?.before?.loyaltyPoints || 0);
      const after = Number(d?.after?.loyaltyPoints || 0);
      const delta = after - before;
      const sign = delta >= 0 ? '+' : '';
      return `${d?.customerName || 'Member'}: ${before.toLocaleString('id-ID')} menjadi ${after.toLocaleString('id-ID')} poin (${sign}${delta.toLocaleString('id-ID')})`;
    },
  },
  CREATE_PRODUCT: {
    title: 'Penambahan Menu Baru',
    category: 'Katalog Menu & Resep',
    categoryKey: 'SETTINGS',
    color: '#4338ca',
    bg: '#e0e7ff',
    icon: Coffee,
    formatSummary: (d) => `Menu "${d?.after?.name || d?.name || 'Baru'}" ditambahkan ke daftar katalog kasir`,
  },
  UPDATE_PRODUCT: {
    title: 'Perubahan Data Menu',
    category: 'Katalog Menu & Resep',
    categoryKey: 'SETTINGS',
    color: '#4338ca',
    bg: '#e0e7ff',
    icon: Coffee,
    formatSummary: (d) => `Perubahan informasi atau harga jual pada menu "${d?.after?.name || d?.name || ''}"`,
  },
  TOGGLE_PRODUCT_SOLD_OUT: {
    title: 'Status Ketersediaan Menu Berubah', category: 'Katalog Menu & Resep', categoryKey: 'SETTINGS', color: '#b45309', bg: '#fef3c7', icon: Coffee,
    formatSummary: (d) => `Menu "${d?.after?.name || 'Menu'}" ${d?.after?.isForceSoldOut ? 'ditandai habis' : 'kembali tersedia'}`,
  },
  DEACTIVATE_PRODUCT: {
    title: 'Menu Dinonaktifkan', category: 'Katalog Menu & Resep', categoryKey: 'SETTINGS', color: '#b91c1c', bg: '#fee2e2', icon: Coffee,
    formatSummary: (d) => `Menu "${d?.after?.name || 'Menu'}" dinonaktifkan`,
  },
  REACTIVATE_PRODUCT: {
    title: 'Menu Diaktifkan Kembali', category: 'Katalog Menu & Resep', categoryKey: 'SETTINGS', color: '#15803d', bg: '#dcfce7', icon: Coffee,
    formatSummary: (d) => `Menu "${d?.after?.name || 'Menu'}" diaktifkan kembali`,
  },
  CREATE_USER: {
    title: 'Pengguna Baru', category: 'Pengguna & Akses', categoryKey: 'SETTINGS', color: '#4338ca', bg: '#e0e7ff', icon: Info,
    formatSummary: (d) => `${d?.after?.name || 'Pengguna'} dibuat dengan peran ${d?.after?.role || 'staf'}`,
  },
  UPDATE_USER: {
    title: 'Perubahan Akun Pengguna', category: 'Pengguna & Akses', categoryKey: 'SETTINGS', color: '#4338ca', bg: '#e0e7ff', icon: Info,
    formatSummary: (d) => `Data atau akses ${d?.after?.name || d?.before?.name || 'pengguna'} diperbarui`,
  },
  TOGGLE_USER_ACTIVE: {
    title: 'Status Akun Berubah', category: 'Pengguna & Akses', categoryKey: 'SETTINGS', color: '#b45309', bg: '#fef3c7', icon: Info,
    formatSummary: (d) => `Akun ${d?.after?.name || 'pengguna'} ${d?.after?.isActive ? 'diaktifkan' : 'dinonaktifkan'}`,
  },
  CREATE_PRODUCT_CATEGORY: {
    title: 'Kategori Menu Ditambahkan', category: 'Katalog Menu & Resep', categoryKey: 'SETTINGS', color: '#15803d', bg: '#dcfce7', icon: Coffee,
    formatSummary: (d) => `Kategori "${d?.after?.name || 'Menu'}" ditambahkan`,
  },
  DELETE_PRODUCT_CATEGORY: {
    title: 'Kategori Menu Dihapus', category: 'Katalog Menu & Resep', categoryKey: 'SETTINGS', color: '#b91c1c', bg: '#fee2e2', icon: Coffee,
    formatSummary: (d) => `Kategori "${d?.before?.name || 'Menu'}" dihapus`,
  },
  CREATE_PRODUCT_VARIANT: {
    title: 'Varian Menu Ditambahkan', category: 'Katalog Menu & Resep', categoryKey: 'SETTINGS', color: '#15803d', bg: '#dcfce7', icon: Coffee,
    formatSummary: (d) => `Varian "${d?.after?.name || 'Menu'}" ditambahkan`,
  },
  UPDATE_PRODUCT_VARIANT: {
    title: 'Varian Menu Diubah', category: 'Katalog Menu & Resep', categoryKey: 'SETTINGS', color: '#4338ca', bg: '#e0e7ff', icon: Coffee,
    formatSummary: (d) => `Varian "${d?.after?.name || d?.before?.name || 'Menu'}" diperbarui`,
  },
  DELETE_PRODUCT_VARIANT: {
    title: 'Varian Menu Dihapus', category: 'Katalog Menu & Resep', categoryKey: 'SETTINGS', color: '#b91c1c', bg: '#fee2e2', icon: Coffee,
    formatSummary: (d) => `Varian "${d?.before?.name || 'Menu'}" dihapus`,
  },
  CREATE_SUPPLIER: {
    title: 'Supplier Ditambahkan', category: 'Pengadaan & Pemasok', categoryKey: 'PURCHASING', color: '#15803d', bg: '#dcfce7', icon: ShoppingCart,
    formatSummary: (d) => `Supplier "${d?.after?.name || 'Supplier'}" ditambahkan`,
  },
  UPDATE_SUPPLIER: {
    title: 'Supplier Diperbarui', category: 'Pengadaan & Pemasok', categoryKey: 'PURCHASING', color: '#0369a1', bg: '#e0f2fe', icon: ShoppingCart,
    formatSummary: (d) => `Data supplier "${d?.after?.name || d?.before?.name || 'Supplier'}" diperbarui`,
  },
  DELETE_SUPPLIER: {
    title: 'Supplier Dihapus', category: 'Pengadaan & Pemasok', categoryKey: 'PURCHASING', color: '#b91c1c', bg: '#fee2e2', icon: ShoppingCart,
    formatSummary: (d) => `Supplier "${d?.before?.name || 'Supplier'}" dihapus`,
  },
  PAY_RATE_UPDATED: {
    title: 'Tarif Payroll Diubah', category: 'Pengguna & Akses', categoryKey: 'SETTINGS', color: '#b45309', bg: '#fef3c7', icon: Wallet,
    formatSummary: (d) => `Tarif per jam ${d?.employeeName || 'karyawan'} berubah dari ${d?.before?.hourlyRate == null ? 'belum diatur' : `Rp ${Number(d.before.hourlyRate).toLocaleString('id-ID')}`} menjadi Rp ${Number(d?.after?.hourlyRate || 0).toLocaleString('id-ID')}`,
  },
  PAYROLL_ITEM_UPDATED: {
    title: 'Komponen Payroll Diubah', category: 'Pengguna & Akses', categoryKey: 'SETTINGS', color: '#b45309', bg: '#fef3c7', icon: Wallet,
    formatSummary: (d) => `Komisi/potongan payroll berubah; gaji bersih kini Rp ${Number(d?.after?.netAmount || 0).toLocaleString('id-ID')}`,
  },
  UPDATE_RECIPE: {
    title: 'Formulasi Resep & HPP',
    category: 'Katalog Menu & Resep',
    categoryKey: 'SETTINGS',
    color: '#0284c7',
    bg: '#e0f2fe',
    icon: Coffee,
    formatSummary: (d) => `Pembaruan takaran bahan baku resep & kalkulasi HPP`,
  },
  CREATE_PROMO: {
    title: 'Pembuatan Voucher Promo Baru',
    category: 'Program Promosi',
    categoryKey: 'SETTINGS',
    color: '#b45309',
    bg: '#fef3c7',
    icon: BadgePercent,
    formatSummary: (d) => `Voucher promo "${d?.name || d?.code || ''}" mulai didaftarkan`,
  },
  UPDATE_PROMO: {
    title: 'Perubahan Voucher Promo',
    category: 'Program Promosi',
    categoryKey: 'SETTINGS',
    color: '#b45309',
    bg: '#fef3c7',
    icon: BadgePercent,
    formatSummary: (d) => `Pembaruan syarat atau potongan diskon pada voucher "${d?.name || ''}"`,
  },
  OPEN_SHIFT: {
    title: 'Buka Sif Kasir Baru',
    category: 'Kasir & Penjualan',
    categoryKey: 'SALES',
    color: '#15803d',
    bg: '#dcfce7',
    icon: Clock,
    formatSummary: (d) => `Kasir ${d?.cashierName || ''} membuka sif kerja baru dengan modal awal Rp ${Number(d?.countedOpeningCash || 0).toLocaleString('id-ID')}`,
  },
  CLOSE_SHIFT: {
    title: 'Tutup Sif & Rekonsiliasi Kas',
    category: 'Kasir & Penjualan',
    categoryKey: 'SALES',
    color: '#b45309',
    bg: '#fef3c7',
    icon: CheckCircle2,
    formatSummary: (d) => {
      const diff = Number(d?.difference || 0);
      const cashier = d?.cashierName ? ` (${d.cashierName})` : '';
      if (diff !== 0) {
        const diffLabel = diff > 0 ? `+Rp ${diff.toLocaleString('id-ID')} (Lebih)` : `-Rp ${Math.abs(diff).toLocaleString('id-ID')} (Kurang)`;
        return `Tutup sif${cashier} dengan selisih ${diffLabel} · Seharusnya Rp ${Number(d?.systemExpected || 0).toLocaleString('id-ID')}`;
      }
      return `Sif kasir${cashier} ditutup seimbang (Rp 0 selisih)`;
    },
  },
  CASH_HOUSE_ENTRY: {
    title: 'Mutasi Rumah Kas', category: 'Keuangan', categoryKey: 'OTHER', color: '#0369a1', bg: '#e0f2fe', icon: Wallet,
    formatSummary: (d) => `${d?.direction === 'IN' ? 'Kas masuk' : 'Kas keluar'} Rp ${Number(d?.amount || 0).toLocaleString('id-ID')} · ${d?.category || 'Mutasi'}`,
  },
  CASH_TRANSFER: {
    title: 'Transfer Antar Akun Kas', category: 'Keuangan', categoryKey: 'OTHER', color: '#0369a1', bg: '#e0f2fe', icon: Wallet,
    formatSummary: (d) => `Transfer Rp ${Number(d?.amount || 0).toLocaleString('id-ID')} dari akun ${d?.sourceAccountId || '-'} ke ${d?.destinationAccountId || '-'}`,
  },
  SHIFT_OPEN: {
    title: 'Buka Sif Kasir Baru',
    category: 'Kasir & Penjualan',
    categoryKey: 'SALES',
    color: '#15803d',
    bg: '#dcfce7',
    icon: Clock,
    formatSummary: () => `Kasir membuka sif kerja baru dengan modal awal kas`,
  },
  SHIFT_CLOSE: {
    title: 'Tutup Sif & Rekonsiliasi Kas',
    category: 'Kasir & Penjualan',
    categoryKey: 'SALES',
    color: '#15803d',
    bg: '#dcfce7',
    icon: CheckCircle2,
    formatSummary: () => `Sif kasir ditutup dan rekonsiliasi setoran kas telah dicatat`,
  },
};

// Fallback jika ada aksi baru di masa depan
function getActionMeta(rawAction: string, targetTable?: string): ActionMeta {
  if (ACTION_DICTIONARY[rawAction]) {
    return ACTION_DICTIONARY[rawAction];
  }

  // Auto-format format nama aksi Title Case ramah pengguna
  const formatted = rawAction
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

  let cat = 'Operasional Kafe';
  let catKey: ActionMeta['categoryKey'] = 'OTHER';

  if (targetTable?.includes('order')) {
    cat = 'Kasir & Penjualan';
    catKey = 'SALES';
  } else if (targetTable?.includes('ingredient') || targetTable?.includes('stock')) {
    cat = 'Stok & Gudang';
    catKey = 'INVENTORY';
  } else if (targetTable?.includes('purchase') || targetTable?.includes('supplier')) {
    cat = 'Pengadaan & Pemasok';
    catKey = 'PURCHASING';
  } else if (targetTable?.includes('setting') || targetTable?.includes('product')) {
    cat = 'Pengaturan & Menu';
    catKey = 'SETTINGS';
  }

  return {
    title: formatted,
    category: cat,
    categoryKey: catKey,
    color: '#475569',
    bg: '#f1f5f9',
    icon: Info,
    formatSummary: () => `Aktivitas sistem pada bagian ${cat.toLowerCase()}`,
  };
}

// Terjemahan Peran Karyawan
function getRoleLabel(role?: string | null): { label: string; bg: string; color: string } {
  const r = (role || '').toUpperCase();
  if (r === 'OWNER') {
    return { label: 'Pemilik (Owner)', bg: '#fef3c7', color: '#92400e' };
  }
  if (r === 'MANAGER') {
    return { label: 'Manajer Outlet', bg: '#e0f2fe', color: '#0369a1' };
  }
  if (r === 'CASHIER') {
    return { label: 'Kasir', bg: '#dcfce7', color: '#15803d' };
  }
  if (r === 'BARISTA') {
    return { label: 'Barista', bg: '#f3e8ff', color: '#6b21a8' };
  }
  if (r === 'KITCHEN') {
    return { label: 'Staf Dapur', bg: '#ffedd5', color: '#c2410c' };
  }
  return { label: role || 'Staf', bg: '#f1f5f9', color: '#475569' };
}

export function AdminAuditView() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | 'SALES' | 'INVENTORY' | 'PURCHASING' | 'SETTINGS'>('ALL');
  const [viewJsonMode, setViewJsonMode] = useState(false);
  const [dateRange, setDateRange] = useState<DateRange>(() => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    return { from: today, to: today };
  });

  const formatJakartaDate = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(date);
  const setQuickRange = (type: 'today' | '7days' | '30days') => {
    const today = new Date();
    const to = formatJakartaDate(today);
    if (type === 'today') return setDateRange({ from: to, to });
    const fromDate = new Date(today);
    fromDate.setDate(fromDate.getDate() - (type === '7days' ? 6 : 29));
    setDateRange({ from: formatJakartaDate(fromDate), to });
  };
  const isCurrentPreset = (type: 'today' | '7days' | '30days') => {
    if (!dateRange.from || !dateRange.to) return false;
    const today = formatJakartaDate(new Date());
    if (type === 'today') return dateRange.from === today && dateRange.to === today;
    const past = new Date();
    past.setDate(past.getDate() - (type === '7days' ? 6 : 29));
    return dateRange.from === formatJakartaDate(past) && dateRange.to === today;
  };

  const loadLogs = async () => {
    setIsLoading(true);
    try {
      const res = await api.audit.getLogs({ limit: 200, from: dateRange.from || undefined, to: dateRange.to || undefined });
      if (res.success && res.data) {
        setLogs(res.data);
      }
    } catch (err) {
      console.error('Failed to load audit logs:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, [dateRange.from, dateRange.to]);

  useEffect(() => {
    if (!selectedLog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedLog(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedLog]);

  // Metrik Ringkasan Cepat
  const metrics = useMemo(() => {
    let voidCount = 0;
    let inventoryOps = 0;
    let purchasingOps = 0;

    logs.forEach((l) => {
      const meta = getActionMeta(l.action, l.target_table);
      if (l.action.includes('VOID')) voidCount++;
      if (meta.categoryKey === 'INVENTORY') inventoryOps++;
      if (meta.categoryKey === 'PURCHASING') purchasingOps++;
    });

    return {
      total: logs.length,
      voidCount,
      inventoryOps,
      purchasingOps,
    };
  }, [logs]);

  // Filter Log
  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      const meta = getActionMeta(log.action, log.target_table);
      const summary = meta.formatSummary(log.details, log.target_id);
      const q = searchQuery.toLowerCase().trim();

      const matchSearch =
        !q ||
        meta.title.toLowerCase().includes(q) ||
        meta.category.toLowerCase().includes(q) ||
        (log.actor_name && log.actor_name.toLowerCase().includes(q)) ||
        summary.toLowerCase().includes(q);

      if (!matchSearch) return false;

      if (categoryFilter === 'SALES') return meta.categoryKey === 'SALES';
      if (categoryFilter === 'INVENTORY') return meta.categoryKey === 'INVENTORY';
      if (categoryFilter === 'PURCHASING') return meta.categoryKey === 'PURCHASING';
      if (categoryFilter === 'SETTINGS') return meta.categoryKey === 'SETTINGS';

      return true;
    });
  }, [logs, searchQuery, categoryFilter]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* 4 TOP KPI CARDS */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))',
          gap: '14px',
        }}
      >
        {/* Card 1: Total Riwayat */}
        <div
          style={{
            background: '#ffffff',
            padding: '14px 16px',
            borderRadius: '12px',
            border: '1px solid #e7e8e3',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>Total Catatan</span>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#1c2826' }}>
            {metrics.total}
          </div>
        </div>

        <div
          style={{
            background: '#ffffff',
            padding: '14px 16px',
            borderRadius: '12px',
            border: '1px solid #e7e8e3',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>Pembatalan (Void)</span>
          <div style={{ fontSize: '22px', fontWeight: 800, color: metrics.voidCount > 0 ? '#b91c1c' : '#1c2826' }}>
            {metrics.voidCount}
          </div>
        </div>

        <div
          style={{
            background: '#ffffff',
            padding: '14px 16px',
            borderRadius: '12px',
            border: '1px solid #e7e8e3',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>Stok & Gudang</span>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#1c2826' }}>
            {metrics.inventoryOps}
          </div>
        </div>

        <div
          style={{
            background: '#ffffff',
            padding: '14px 16px',
            borderRadius: '12px',
            border: '1px solid #e7e8e3',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>Pengadaan (PO)</span>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#1c2826' }}>
            {metrics.purchasingOps}
          </div>
        </div>
      </div>

      {/* FILTER & PENCARIAN RAMAH PENGGUNA */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          background: '#ffffff',
          padding: '12px 16px',
          borderRadius: '12px',
          border: '1px solid #e7e8e3',
        }}
      >
        {/* Rentang tanggal, mengikuti pola halaman Transaksi */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', width: '100%', paddingBottom: '10px', borderBottom: '1px solid #f0f0eb' }}>
          {(['today', '7days', '30days'] as const).map((preset) => {
            const labels = { today: 'Hari Ini', '7days': '7 Hari', '30days': '30 Hari' };
            const active = isCurrentPreset(preset);
            return <button key={preset} type="button" onClick={() => setQuickRange(preset)} style={{ padding: '6px 12px', borderRadius: '8px', border: active ? '1px solid #57695b' : '1px solid #e2e4dc', background: active ? '#57695b' : '#f7f7f5', color: active ? '#fff' : '#4b5563', fontSize: '12px', fontWeight: 600, cursor: 'pointer', transition: 'all 0.12s ease' }}>{labels[preset]}</button>;
          })}
          <div style={{ width: '1px', height: '20px', background: '#e5e7eb', margin: '0 2px' }} />
          <DateRangePicker value={dateRange} onChange={setDateRange} placeholder="Tanggal" align="left" showApplyButton={false} />
          <span style={{ marginLeft: '4px', color: '#64746b', fontSize: '11px' }}>Waktu mengikuti Asia/Jakarta</span>
        </div>
        {/* Left: Search Box & Category Tabs */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
          {/* Kotak Pencarian */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: '#fbfbf9',
              border: '1px solid #dcdfd5',
              borderRadius: '8px',
              padding: '0 10px',
              height: '34px',
              flex: '1 1 180px',
              minWidth: '150px',
            }}
          >
            <Search size={14} color="#71717a" style={{ flexShrink: 0 }} />
            <input
              type="text"
              placeholder="Cari"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                border: 'none',
                background: 'transparent',
                outline: 'none',
                fontSize: '12px',
                width: '100%',
                color: '#1c2826',
              }}
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                style={{ background: 'transparent', border: 'none', color: '#9ca3af', cursor: 'pointer', padding: 0 }}
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* Filter Tab Sederhana */}
          <div style={{ display: 'flex', gap: '4px', background: '#f5f6f2', padding: '3px', borderRadius: '8px' }}>
            {(
              [
                { id: 'ALL', label: 'Semua Aktivitas' },
                { id: 'SALES', label: 'Kasir & Penjualan' },
                { id: 'INVENTORY', label: 'Stok & Gudang' },
                { id: 'PURCHASING', label: 'Pengadaan (PO)' },
                { id: 'SETTINGS', label: 'Menu & Sistem' },
              ] as const
            ).map((tab) => {
              const isSelected = categoryFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setCategoryFilter(tab.id)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    border: 'none',
                    background: isSelected ? '#ffffff' : 'transparent',
                    color: isSelected ? '#1c2826' : '#64746b',
                    fontWeight: isSelected ? 700 : 500,
                    fontSize: '11.5px',
                    cursor: 'pointer',
                    boxShadow: isSelected ? '0 1px 3px rgba(0,0,0,0.06)' : 'none',
                    transition: 'all 0.1s ease',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Tombol Segarkan */}
        <button
          onClick={loadLogs}
          disabled={isLoading}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '0 12px',
            height: '34px',
            background: '#fbfbf9',
            border: '1px solid #dcdfd5',
            borderRadius: '8px',
            fontSize: '12px',
            fontWeight: 600,
            color: '#4b5563',
            cursor: 'pointer',
          }}
        >
          <RotateCcw size={13} className={isLoading ? 'animate-spin' : ''} />
          <span>Segarkan Data</span>
        </button>
      </div>

      {/* TABEL CATATAN AKTIVITAS (BAHASA MANUSIA) */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: '12px',
          border: '1px solid #e7e8e3',
          boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
          overflow: 'hidden',
        }}
      >
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12px', whiteSpace: 'nowrap' }}>
            <thead>
              <tr style={{ background: '#fbfbf9', borderBottom: '1px solid #e7e8e3', color: '#64746b', height: '40px' }}>
                <th style={{ padding: '0 14px', fontWeight: 600, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Waktu & Tanggal
                </th>
                <th style={{ padding: '0 12px', fontWeight: 600, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Pelaksana (Staf)
                </th>
                <th style={{ padding: '0 12px', fontWeight: 600, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Aktivitas yang Terjadi
                </th>
                <th style={{ padding: '0 12px', fontWeight: 600, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Bagian / Kategori
                </th>
                <th style={{ padding: '0 12px', fontWeight: 600, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Rangkuman Kejadian
                </th>
                <th style={{ padding: '0 14px', fontWeight: 600, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em', textAlign: 'right' }}>
                  Rincian
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={6} style={{ padding: '36px', textAlign: 'center', color: '#8b968f' }}>
                    Memuat catatan aktivitas kafe...
                  </td>
                </tr>
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: '40px 16px', textAlign: 'center', color: '#8b968f' }}>
                    <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#4b5563' }}>
                      {searchQuery ? 'Tidak ada catatan aktivitas yang cocok.' : 'Belum ada catatan aktivitas.'}
                    </div>
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => {
                  const meta = getActionMeta(log.action, log.target_table);
                  const role = getRoleLabel(log.actor_role);
                  const summary = meta.formatSummary(log.details, log.target_id);

                  const dateObj = new Date(log.created_at);
                  const dateStr = dateObj.toLocaleDateString('id-ID', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  });
                  const timeStr = dateObj.toLocaleTimeString('id-ID', {
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  return (
                    <tr
                      key={log.id}
                      style={{
                        borderBottom: '1px solid #f0f0eb',
                        height: '46px',
                        transition: 'background 0.1s ease',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = '#fafbf9')}
                      onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                    >
                      {/* 1. Waktu & Tanggal */}
                      <td style={{ padding: '0 14px', verticalAlign: 'middle', color: '#4b5563', fontSize: '11.5px' }}>
                        <div style={{ fontWeight: 600, color: '#1c2826' }}>{dateStr}</div>
                        <div style={{ fontSize: '10.5px', color: '#8b968f' }}>{timeStr} WIB</div>
                      </td>

                      {/* 2. Pelaksana / Staf */}
                      <td style={{ padding: '0 12px', verticalAlign: 'middle' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontWeight: 600, color: '#1c2826' }}>
                            {log.actor_name || 'Sistem Otomatis'}
                          </span>
                          <span
                            style={{
                              fontSize: '9.5px',
                              padding: '1px 5px',
                              borderRadius: '4px',
                              background: role.bg,
                              color: role.color,
                              fontWeight: 700,
                            }}
                          >
                            {role.label}
                          </span>
                        </div>
                      </td>

                      {/* 3. Aktivitas yang Terjadi */}
                      <td style={{ padding: '0 12px', verticalAlign: 'middle' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '3px 8px',
                            borderRadius: '5px',
                            background: meta.bg,
                            color: meta.color,
                            fontWeight: 700,
                            fontSize: '11px',
                          }}
                        >
                          {meta.title}
                        </span>
                      </td>

                      {/* 4. Bagian / Kategori */}
                      <td style={{ padding: '0 12px', verticalAlign: 'middle', color: '#64746b', fontSize: '11.5px' }}>
                        {meta.category}
                      </td>

                      {/* 5. Rangkuman Kejadian (Bahasa Manusia) */}
                      <td style={{ padding: '0 12px', verticalAlign: 'middle', maxWidth: '360px' }}>
                        <div
                          style={{
                            color: '#1c2826',
                            fontSize: '11.5px',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={summary}
                        >
                          {summary}
                        </div>
                      </td>

                      {/* 6. Tombol Rincian */}
                      <td style={{ padding: '0 14px', verticalAlign: 'middle', textAlign: 'right' }}>
                        <button
                          onClick={() => {
                            setSelectedLog(log);
                            setViewJsonMode(false);
                          }}
                          style={{
                            padding: '4px 10px',
                            background: '#f2f5f1',
                            color: '#57695b',
                            border: '1px solid #dce2da',
                            borderRadius: '6px',
                            fontSize: '11px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            transition: 'all 0.1s ease',
                          }}
                        >
                          Rincian
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL RINCIAN AKTIVITAS RAMAH PENGGUNA (BUKAN LAYAR HITAM JSON) */}
      {selectedLog && (() => {
        const meta = getActionMeta(selectedLog.action, selectedLog.target_table);
        const role = getRoleLabel(selectedLog.actor_role);
        const details = selectedLog.details;

        return (
          <div
            onClick={() => setSelectedLog(null)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(17, 24, 22, 0.42)',
              backdropFilter: 'blur(2px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 9999,
              padding: '16px',
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                background: '#ffffff',
                borderRadius: '12px',
                border: '1px solid #e7e8e3',
                maxWidth: '520px',
                width: '100%',
                maxHeight: '85vh',
                display: 'flex',
                flexDirection: 'column',
                boxShadow: '0 16px 36px rgba(0, 0, 0, 0.14)',
                overflow: 'hidden',
              }}
            >
              {/* Header Modal */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '14px 18px',
                  borderBottom: '1px solid #f0f0eb',
                  background: '#ffffff',
                }}
              >
                <div>
                  <h3 style={{ fontSize: '14.5px', fontWeight: 700, color: '#1c2826', margin: 0 }}>
                    {meta.title}
                  </h3>
                  <div style={{ fontSize: '11px', color: '#71717a', marginTop: '2px' }}>
                    {meta.category}
                  </div>
                </div>

                <button
                  onClick={() => setSelectedLog(null)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    borderRadius: '6px',
                    width: '28px',
                    height: '28px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    color: '#71717a',
                  }}
                >
                  <X size={16} />
                </button>
              </div>

              {/* Body Modal */}
              <div style={{ padding: '16px 18px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {/* Kartu Informasi Pelaksana */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: '10px',
                    background: '#f8f9f6',
                    padding: '12px 14px',
                    borderRadius: '8px',
                    border: '1px solid #e2e5dc',
                  }}
                >
                  <div>
                    <span style={{ fontSize: '10.5px', color: '#71717a', textTransform: 'uppercase', fontWeight: 600 }}>
                      Waktu Kejadian
                    </span>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#1c2826', marginTop: '2px' }}>
                      {new Date(selectedLog.created_at).toLocaleString('id-ID', {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}{' '}
                      WIB
                    </div>
                  </div>

                  <div>
                    <span style={{ fontSize: '10.5px', color: '#71717a', textTransform: 'uppercase', fontWeight: 600 }}>
                      Pelaksana / Penanggung Jawab
                    </span>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#1c2826', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                      <span>{selectedLog.actor_name || 'Sistem Otomatis'}</span>
                      <span style={{ fontSize: '9.5px', padding: '1px 5px', borderRadius: '4px', background: role.bg, color: role.color }}>
                        {role.label}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Tampilan Manusia (Default) */}
                {!viewJsonMode ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#1c2826' }}>
                      Rincian Informasi Aktivitas:
                    </div>

                    {/* Jika Stock Opname Array */}
                    {Array.isArray(details) ? (
                      <div style={{ border: '1px solid #e7e8e3', borderRadius: '8px', overflow: 'hidden' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' }}>
                          <thead>
                            <tr style={{ background: '#fbfbf9', borderBottom: '1px solid #e7e8e3', color: '#64746b' }}>
                              <th style={{ padding: '6px 10px', textAlign: 'left', fontWeight: 600 }}>Bahan Baku</th>
                              <th style={{ padding: '6px 8px', textAlign: 'center', fontWeight: 600 }}>Stok Sistem</th>
                              <th style={{ padding: '6px 8px', textAlign: 'center', fontWeight: 600 }}>Stok Fisik Riil</th>
                              <th style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 600 }}>Selisih</th>
                            </tr>
                          </thead>
                          <tbody>
                            {details.map((item: any, idx: number) => {
                              const diff = Number(item.difference || 0);
                              return (
                                <tr key={idx} style={{ borderBottom: '1px solid #f0f0eb' }}>
                                  <td style={{ padding: '6px 10px', fontWeight: 600, color: '#1c2826' }}>
                                    {item.name || item.ingredient_name || 'Bahan'}
                                  </td>
                                  <td style={{ padding: '6px 8px', textAlign: 'center', color: '#64746b' }}>
                                    {Number(item.previousStock || 0).toLocaleString('id-ID')} {item.unit}
                                  </td>
                                  <td style={{ padding: '6px 8px', textAlign: 'center', fontWeight: 600, color: '#1c2826' }}>
                                    {Number(item.physicalStock || 0).toLocaleString('id-ID')} {item.unit}
                                  </td>
                                  <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 700, color: diff < 0 ? '#b91c1c' : diff > 0 ? '#15803d' : '#64746b' }}>
                                    {diff > 0 ? `+${diff}` : diff} {item.unit}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : typeof details === 'object' && details !== null ? (
                      /* Jika Object Details */
                      <div
                        style={{
                          background: '#ffffff',
                          border: '1px solid #e7e8e3',
                          borderRadius: '8px',
                          padding: '12px 14px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                        }}
                      >
                        {/* 1. Alasan / Keterangan Khusus (Jika ada) */}
                        {(details.reason || details.notes) && (
                          <div style={{ background: details.reason ? '#fef2f2' : '#fffbeb', padding: '8px 10px', borderRadius: '6px', border: `1px solid ${details.reason ? '#fecaca' : '#fde68a'}`, fontSize: '11.5px', color: details.reason ? '#991b1b' : '#92400e' }}>
                            <strong>{details.reason ? 'Alasan Tercatat:' : 'Catatan Tutup Sif:'}</strong> &quot;{details.reason || details.notes}&quot;
                          </div>
                        )}

                        {/* 2. Daftar Pasangan Keterangan Ramah */}
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '6px', fontSize: '12px' }}>
                          {details.cashierName && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f0eb', paddingBottom: '4px' }}>
                              <span style={{ color: '#64746b' }}>Kasir:</span>
                              <strong style={{ color: '#1c2826' }}>{details.cashierName}</strong>
                            </div>
                          )}
                          {details.systemExpected !== undefined && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f0eb', paddingBottom: '4px' }}>
                              <span style={{ color: '#64746b' }}>Nominal Seharusnya (Kas Tunai Akhir):</span>
                              <strong style={{ color: '#1c2826' }}>Rp {Number(details.systemExpected).toLocaleString('id-ID')}</strong>
                            </div>
                          )}
                          {details.blindCountedCash !== undefined && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f0eb', paddingBottom: '4px' }}>
                              <span style={{ color: '#64746b' }}>Hitung Fisik Kasir:</span>
                              <strong style={{ color: '#1c2826' }}>Rp {Number(details.blindCountedCash).toLocaleString('id-ID')}</strong>
                            </div>
                          )}
                          {details.difference !== undefined && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f0eb', paddingBottom: '4px' }}>
                              <span style={{ color: '#64746b' }}>Selisih Kas:</span>
                              <strong style={{ color: Number(details.difference) < 0 ? '#b91c1c' : Number(details.difference) > 0 ? '#b45309' : '#15803d' }}>
                                {Number(details.difference) === 0
                                  ? 'Rp 0 (Seimbang)'
                                  : Number(details.difference) > 0
                                  ? `+Rp ${Number(details.difference).toLocaleString('id-ID')} (Lebih)`
                                  : `-Rp ${Math.abs(Number(details.difference)).toLocaleString('id-ID')} (Kurang)`}
                              </strong>
                            </div>
                          )}
                          {details.expectedNonCash !== undefined && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f0eb', paddingBottom: '4px' }}>
                              <span style={{ color: '#64746b' }}>Rekap Non-Tunai Akhir:</span>
                              <strong style={{ color: '#0369a1' }}>Rp {Number(details.expectedNonCash).toLocaleString('id-ID')}</strong>
                            </div>
                          )}
                          {details.orderNumber && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f0eb', paddingBottom: '4px' }}>
                              <span style={{ color: '#64746b' }}>Nomor Pesanan:</span>
                              <strong style={{ color: '#1c2826', fontFamily: 'monospace' }}>{details.orderNumber}</strong>
                            </div>
                          )}
                          {details.totalAmount !== undefined && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f0eb', paddingBottom: '4px' }}>
                              <span style={{ color: '#64746b' }}>Nominal Transaksi:</span>
                              <strong style={{ color: '#1c2826' }}>Rp {Number(details.totalAmount).toLocaleString('id-ID')}</strong>
                            </div>
                          )}
                          {details.authorizedBy && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f0eb', paddingBottom: '4px' }}>
                              <span style={{ color: '#64746b' }}>Disetujui Oleh:</span>
                              <strong style={{ color: '#1c2826' }}>{details.authorizedBy}</strong>
                            </div>
                          )}
                          {details.ingredient && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f0eb', paddingBottom: '4px' }}>
                              <span style={{ color: '#64746b' }}>Nama Bahan Baku:</span>
                              <strong style={{ color: '#1c2826' }}>{details.ingredient}</strong>
                            </div>
                          )}
                          {details.quantityLost !== undefined && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f0eb', paddingBottom: '4px' }}>
                              <span style={{ color: '#64746b' }}>Jumlah Terbuang / Rusak:</span>
                              <strong style={{ color: '#c2410c' }}>
                                {details.quantityLost} {details.unit || ''}
                              </strong>
                            </div>
                          )}
                          {details.estimatedCostLoss !== undefined && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f0eb', paddingBottom: '4px' }}>
                              <span style={{ color: '#64746b' }}>Beban Kerugian Biaya:</span>
                              <strong style={{ color: '#b91c1c' }}>
                                Rp {Number(details.estimatedCostLoss).toLocaleString('id-ID')}
                              </strong>
                            </div>
                          )}
                          {details.po_number && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f0eb', paddingBottom: '4px' }}>
                              <span style={{ color: '#64746b' }}>Nomor Dokumen PO:</span>
                              <strong style={{ color: '#1c2826', fontFamily: 'monospace' }}>{details.po_number}</strong>
                            </div>
                          )}
                          {details.items_count !== undefined && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f0eb', paddingBottom: '4px' }}>
                              <span style={{ color: '#64746b' }}>Total Jenis Bahan:</span>
                              <strong style={{ color: '#1c2826' }}>{details.items_count} Jenis Bahan</strong>
                            </div>
                          )}
                          {details.received_items !== undefined && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f0eb', paddingBottom: '4px' }}>
                              <span style={{ color: '#64746b' }}>Bahan Diterima Masuk Stok:</span>
                              <strong style={{ color: '#15803d' }}>{details.received_items} Jenis Bahan</strong>
                            </div>
                          )}
                          {details.total_amount !== undefined && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f0eb', paddingBottom: '4px' }}>
                              <span style={{ color: '#64746b' }}>Nilai Total Pengadaan:</span>
                              <strong style={{ color: '#1c2826' }}>Rp {Number(details.total_amount).toLocaleString('id-ID')}</strong>
                            </div>
                          )}
                          {details.store_name && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f0eb', paddingBottom: '4px' }}>
                              <span style={{ color: '#64746b' }}>Nama Outlet:</span>
                              <strong style={{ color: '#1c2826' }}>{details.store_name}</strong>
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div style={{ color: '#8b968f', fontSize: '11.5px', fontStyle: 'italic', padding: '12px', textAlign: 'center' }}>
                        Tidak ada data tambahan khusus untuk aktivitas ini.
                      </div>
                    )}
                  </div>
                ) : (
                  /* Tampilan Teknis JSON (Hanya jika dibutuhkan tim IT/auditor teknis) */
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ fontSize: '11.5px', color: '#64746b' }}>Data Mentah Sistem (Database Payload):</div>
                    <pre
                      style={{
                        background: '#1c2826',
                        color: '#a7f3d0',
                        padding: '12px 14px',
                        borderRadius: '8px',
                        fontSize: '11.5px',
                        overflowX: 'auto',
                        maxHeight: '260px',
                        fontFamily: 'monospace',
                        margin: 0,
                      }}
                    >
                      {JSON.stringify(details, null, 2)}
                    </pre>
                  </div>
                )}
              </div>

              {/* Footer Modal */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 18px',
                  borderTop: '1px solid #e7e8e3',
                  background: '#fbfbf9',
                }}
              >
                <button
                  type="button"
                  onClick={() => setViewJsonMode(!viewJsonMode)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#57695b',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textDecoration: 'underline',
                  }}
                >
                  {viewJsonMode ? 'Tampilkan Mode Ringkasan Ramah' : 'Lihat Data Teknis (JSON)'}
                </button>

                <button
                  onClick={() => setSelectedLog(null)}
                  style={{
                    padding: '6px 16px',
                    background: '#57695b',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '6px',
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
        );
      })()}
    </div>
  );
}
