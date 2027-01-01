'use client';

import React, { useEffect, useState, useMemo } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useOfflineSync } from '@/context/OfflineSyncContext';
import { NO_SAVE_PASSWORD_ATTRS } from '@/lib/noPasswordPopup';
import { useCloseButtonNudge } from '@/lib/useCloseButtonNudge';
import { Order, StoreSettings } from '@/types';
import { DateRangePicker, DateRange } from '@/components/ui/date-range-picker';
import * as XLSX from '@e965/xlsx';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Search,
  RotateCcw,
  Printer,
  Download,
  X,
  ChevronDown,
  Eye,
} from 'lucide-react';

// Helper to safely format modifiers (can be array of objects or strings)
const formatModifiers = (modifiers: any): string => {
  if (!modifiers) return '';
  if (Array.isArray(modifiers)) {
    return modifiers
      .map((m: any) => {
        if (!m) return '';
        if (typeof m === 'string') return m;
        return m.name || '';
      })
      .filter(Boolean)
      .join(', ');
  }
  if (typeof modifiers === 'string') return modifiers;
  return '';
};

const PAGE_SIZE = 100;

export function AdminOrdersView() {
  const { user } = useAuth();
  const { offlineOrders } = useOfflineSync();
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [totalOrders, setTotalOrders] = useState(0);
  const [serverSummary, setServerSummary] = useState<{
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
  } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PAID' | 'CANCELLED'>('ALL');
  const [paymentFilter, setPaymentFilter] = useState<string>('ALL');
  const [cashierFilter, setCashierFilter] = useState<string>('ALL');
  const [cashJournalSummary, setCashJournalSummary] = useState<{
    totalCashSales: number;
    totalCashInMovements: number;
    totalCashOutMovements: number;
    netCashFlow: number;
  } | null>(null);
  const [depositRequests, setDepositRequests] = useState<any[]>([]);

  // Filter States: Default tanggal adalah hari ini (Asia/Jakarta)
  const [dateRange, setDateRange] = useState<DateRange>(() => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    return { from: today, to: today };
  });

  // Modals
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [voidingOrder, setVoidingOrder] = useState<Order | null>(null);
  const [managerPin, setManagerPin] = useState('');
  const [voidReason, setVoidReason] = useState('Kesalahan Pesanan Pelanggan');
  const [restockStock, setRestockStock] = useState(true);
  const [voidError, setVoidError] = useState('');
  const [isVoiding, setIsVoiding] = useState(false);
  const [isChangingPayment, setIsChangingPayment] = useState(false);
  const [paymentEditOrder, setPaymentEditOrder] = useState<Order | null>(null);
  const [paymentEditMethod, setPaymentEditMethod] = useState<'CASH' | 'QRIS' | 'DEBIT_CARD' | 'BANK_TRANSFER'>('CASH');
  const [paymentEditReason, setPaymentEditReason] = useState('');
  const [paymentEditError, setPaymentEditError] = useState('');
  const [toastMessage, setToastMessage] = useState('');
  const { isNudged, triggerNudge } = useCloseButtonNudge();
  const [storeSettings, setStoreSettings] = useState<Partial<StoreSettings> | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const cached = localStorage.getItem('ruang_temu_store_settings_cache');
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    let isMounted = true;
    api.settings
      .get()
      .then((res) => {
        if (isMounted && res.success && res.data) {
          setStoreSettings(res.data);
          try {
            localStorage.setItem('ruang_temu_store_settings_cache', JSON.stringify(res.data));
          } catch {}
        }
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    let isMounted = true;
    api.shifts
      .getCashJournal({
        from: dateRange.from || undefined,
        to: dateRange.to || undefined,
        cashierId: cashierFilter,
      })
      .then((res) => {
        if (isMounted && res.success) {
          setCashJournalSummary(res.data?.summary || null);
        }
      })
      .catch(() => {
        if (isMounted) setCashJournalSummary(null);
      });
    return () => {
      isMounted = false;
    };
  }, [dateRange.from, dateRange.to, cashierFilter]);

  useEffect(() => {
    let isMounted = true;
    api.shifts.getDepositRequests()
      .then((res) => {
        if (isMounted && res.success) setDepositRequests(res.data || []);
      })
      .catch(() => {
        if (isMounted) setDepositRequests([]);
      });
    return () => {
      isMounted = false;
    };
  }, [dateRange.from, dateRange.to]);

  // Floating Popover for multi-item menu details
  const [popover, setPopover] = useState<{
    orderNumber: string;
    items: Array<{ name: string; qty: number; subtotal: number; modifiers?: string; notes?: string | null }>;
    totalQty: number;
    totalAmount: number;
    order: Order;
    rect: { top: number; left: number };
  } | null>(null);

  const setQuickRange = (type: 'today' | '7days' | '30days') => {
    const today = new Date();
    const formatDate = (d: Date) =>
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d);

    if (type === 'today') {
      const t = formatDate(today);
      setDateRange({ from: t, to: t });
    } else if (type === '7days') {
      const past = new Date(today);
      past.setDate(past.getDate() - 6);
      setDateRange({ from: formatDate(past), to: formatDate(today) });
    } else if (type === '30days') {
      const past = new Date(today);
      past.setDate(past.getDate() - 29);
      setDateRange({ from: formatDate(past), to: formatDate(today) });
    }
  };

  const isCurrentPreset = (type: 'today' | '7days' | '30days') => {
    if (!dateRange.from || !dateRange.to) return false;
    const today = new Date();
    const formatDate = (d: Date) =>
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d);

    if (type === 'today') {
      return dateRange.from === dateRange.to && dateRange.from === formatDate(today);
    }
    if (type === '7days') {
      const past = new Date(today);
      past.setDate(past.getDate() - 6);
      return dateRange.from === formatDate(past) && dateRange.to === formatDate(today);
    }
    if (type === '30days') {
      const past = new Date(today);
      past.setDate(past.getDate() - 29);
      return dateRange.from === formatDate(past) && dateRange.to === formatDate(today);
    }
    return false;
  };

  const handleOpenMenuPopover = (e: React.MouseEvent, o: Order) => {
    e.stopPropagation();
    const target = e.currentTarget as HTMLElement;
    const rect = target.getBoundingClientRect();
    const orderItems = o.items || [];
    const totalQty = orderItems.reduce((sum, it) => sum + (it.quantity || 1), 0);
    const totalAmount = orderItems.reduce((sum, it) => sum + Number(it.subtotal || 0), 0);

    setPopover({
      orderNumber: o.order_number,
      items: orderItems.map((i) => ({
        name: i.productName,
        qty: i.quantity,
        subtotal: Number(i.subtotal),
        modifiers: formatModifiers(i.modifiers),
        notes: i.notes,
      })),
      totalQty,
      totalAmount,
      order: o,
      rect: { top: rect.bottom, left: rect.left },
    });
  };

  const fetchOrdersPage = async (append = false) => {
    if (append) {
      setIsLoadingMore(true);
    } else {
      setIsLoading(true);
    }
    try {
      const nextOffset = append ? orders.length : 0;
      const params: { limit?: number; offset?: number; from?: string; to?: string } = {
        limit: PAGE_SIZE,
        offset: nextOffset,
      };
      if (dateRange.from) params.from = dateRange.from;
      if (dateRange.to) params.to = dateRange.to;

      const res = await api.orders.getOrders(params);
      const localPendingOrders: Order[] = !append
        ? (offlineOrders || [])
            .filter((o) => o.status === 'PENDING' || o.status === 'FAILED')
            .map((o) => ({
              id: o.id,
              order_number: o.orderNumber,
              order_type: o.receiptData?.orderType || o.payload?.orderType || 'DINE_IN',
              table_number: o.receiptData?.tableNumber || o.payload?.tableNumberFallback || null,
              cashier_name: o.receiptData?.cashierName || 'Kasir (Offline)',
              customer_name: o.receiptData?.customerName || undefined,
              subtotal: Number(o.receiptData?.subtotal || 0),
              discount_amount: Number(o.receiptData?.discountAmount || 0),
              tax_rate: Number(o.receiptData?.taxRate || 0),
              tax_amount: Number(o.receiptData?.taxAmount || 0),
              service_charge_rate: Number(o.receiptData?.serviceChargeRate || 0),
              service_charge_amount: Number(o.receiptData?.serviceChargeAmount || 0),
              rounding_amount: Number(o.receiptData?.roundingAmount || 0),
              claimed_down_payment: Number(o.receiptData?.claimedDownPayment || 0),
              total_amount: Number(o.receiptData?.totalAmount || 0),
              status: 'PAID',
              notes: `[ANTREAN OFFLINE] ${o.payload?.notes || ''}`.trim(),
              created_at: o.createdAt,
              items: o.receiptData?.items || [],
              payments: o.receiptData?.payments || [],
            })) as any
        : [];

      if (res.success && res.data) {
        let dateRangeOrders = res.data;
        // Muat seluruh transaksi pada rentang tanggal aktif agar daftar dan CSV
        // tidak berhenti pada halaman pertama saja.
        if (!append && res.meta && res.data.length < Number(res.meta.total || 0)) {
          const allOrders = [...res.data];
          let nextOffset = allOrders.length;
          const totalForRange = Number(res.meta.total || 0);
          while (nextOffset < totalForRange) {
            const nextRes = await api.orders.getOrders({
              limit: PAGE_SIZE,
              offset: nextOffset,
              from: dateRange.from || undefined,
              to: dateRange.to || undefined,
            });
            if (!nextRes.success || !nextRes.data?.length) break;
            allOrders.push(...nextRes.data);
            nextOffset += nextRes.data.length;
          }
          dateRangeOrders = allOrders;
        }

        if (append) {
          setOrders((prev) => {
            const seen = new Set(prev.map((o) => o.id));
            const uniqueNext = res.data.filter((o) => !seen.has(o.id));
            return [...prev, ...uniqueNext];
          });
        } else {
          setOrders([...localPendingOrders, ...dateRangeOrders]);
        }
        if (res.meta) {
          setTotalOrders(Number(res.meta.total || res.data.length));
          if (res.meta.summary) {
            setServerSummary(res.meta.summary);
          }
        } else {
          setTotalOrders((prev) => (append ? prev : res.data.length));
        }
      } else if (!append && localPendingOrders.length > 0) {
        setOrders(localPendingOrders);
      }
    } catch (err) {
      console.error('Failed to load orders ledger:', err);
    } finally {
      setIsLoading(false);
      setIsLoadingMore(false);
    }
  };

  const loadOrders = () => fetchOrdersPage(false);

  useEffect(() => {
    loadOrders();
  }, [dateRange.from, dateRange.to]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onSynced = () => loadOrders();
    window.addEventListener('ruang-temu:sync-completed', onSynced);
    return () => window.removeEventListener('ruang-temu:sync-completed', onSynced);
  }, [dateRange.from, dateRange.to]);

  const handleExecuteVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidingOrder || !managerPin.trim() || !voidReason.trim()) {
      setVoidError('PIN Owner dan alasan pembatalan (void) wajib diisi.');
      return;
    }

    setIsVoiding(true);
    try {
      const res = await api.orders.voidOrder(voidingOrder.id, {
        managerPin: managerPin.trim(),
        reason: voidReason.trim(),
        restock: restockStock,
      });

      if (res.success) {
        setToastMessage(res.message || 'Transaksi berhasil dibatalkan (void).');
        setTimeout(() => setToastMessage(''), 3500);
        setVoidingOrder(null);
        setSelectedOrder(null);
        setManagerPin('');
        loadOrders();
      }
    } catch (err: any) {
      setVoidError(err.message || 'Gagal membatalkan transaksi.');
    } finally {
      setIsVoiding(false);
    }
  };

  const handleChangePaymentMethod = async () => {
    if (!paymentEditOrder || user?.role !== 'OWNER') return;
    if (paymentEditReason.trim().length < 3) {
      setPaymentEditError('Alasan perubahan wajib diisi minimal 3 karakter.');
      return;
    }
    setIsChangingPayment(true);
    try {
      const res = await api.orders.changePaymentMethod(paymentEditOrder.id, { paymentMethod: paymentEditMethod, reason: paymentEditReason.trim() });
      setToastMessage(res.message || 'Metode pembayaran berhasil diubah.');
      setTimeout(() => setToastMessage(''), 3500);
      setPaymentEditOrder(null);
      setPaymentEditReason('');
      setPaymentEditError('');
      setSelectedOrder(null);
      loadOrders();
    } catch (err: any) {
      setToastMessage(err.message || 'Gagal mengubah metode pembayaran.');
      setTimeout(() => setToastMessage(''), 3500);
    } finally {
      setIsChangingPayment(false);
    }
  };

  // Unique Cashier List
  const cashierList = useMemo(() => {
    const names = new Set<string>();
    for (const o of orders) {
      if (o.cashier_name) names.add(o.cashier_name);
    }
    return Array.from(names).sort();
  }, [orders]);

  // Filtered Orders logic
  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (cashierFilter !== 'ALL' && o.cashier_name !== cashierFilter) {
        return false;
      }

      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        o.order_number.toLowerCase().includes(q) ||
        (o.table_number && o.table_number.toLowerCase().includes(q)) ||
        (o.customer_name && o.customer_name.toLowerCase().includes(q)) ||
        (o.cashier_name && o.cashier_name.toLowerCase().includes(q)) ||
        (o.items && o.items.some((item) => item.productName?.toLowerCase().includes(q)));

      const matchesStatus = statusFilter === 'ALL' || o.status === statusFilter;

      let matchesPayment = true;
      if (paymentFilter !== 'ALL') {
        matchesPayment = Boolean(
          o.payments &&
            o.payments.some((p) => {
              const m = String(p.method || '').toUpperCase();
              if (paymentFilter === 'DEBIT_CARD') {
                return m === 'DEBIT_CARD' || m === 'DEBIT';
              }
              if (paymentFilter === 'BANK_TRANSFER') {
                return m === 'BANK_TRANSFER' || m === 'TRANSFER';
              }
              return m === paymentFilter;
            })
        );
      }

      return matchesSearch && matchesStatus && matchesPayment;
    });
  }, [orders, cashierFilter, searchQuery, statusFilter, paymentFilter]);

  // KPI Calculations (prioritize full server aggregation over paginated slice)
  const localPaidOrders = useMemo(() => orders.filter((o) => o.status === 'PAID'), [orders]);
  const localVoidOrders = useMemo(() => orders.filter((o) => o.status === 'CANCELLED'), [orders]);
  const paidOrders = useMemo(
    () => (serverSummary ? { length: serverSummary.paidCount } : localPaidOrders),
    [serverSummary, localPaidOrders]
  );
  const voidOrders = useMemo(
    () => (serverSummary ? { length: serverSummary.voidCount } : localVoidOrders),
    [serverSummary, localVoidOrders]
  );
  const totalRevenue = useMemo(
    () =>
      serverSummary
        ? serverSummary.totalRevenue
        : localPaidOrders.reduce((sum, o) => sum + Number(o.total_amount || 0), 0),
    [serverSummary, localPaidOrders]
  );
  const totalVoidAmount = useMemo(
    () =>
      serverSummary
        ? serverSummary.totalVoidAmount
        : localVoidOrders.reduce((sum, o) => sum + Number(o.total_amount || 0), 0),
    [serverSummary, localVoidOrders]
  );
  const dineInCount = useMemo(
    () =>
      serverSummary
        ? serverSummary.dineInCount
        : localPaidOrders.filter((o) => o.order_type === 'DINE_IN').length,
    [serverSummary, localPaidOrders]
  );
  const takeawayCount = useMemo(
    () =>
      serverSummary
        ? serverSummary.takeawayCount
        : localPaidOrders.filter((o) => o.order_type === 'TAKEAWAY').length,
    [serverSummary, localPaidOrders]
  );
  const aov = useMemo(
    () =>
      serverSummary
        ? serverSummary.aov
        : localPaidOrders.length > 0
          ? Math.round(totalRevenue / localPaidOrders.length)
          : 0,
    [serverSummary, localPaidOrders, totalRevenue]
  );

  const paymentSummary = useMemo(() => {
    // Saat kasir dipilih, gunakan transaksi kasir tersebut agar rincian pembayaran
    // tidak tetap menampilkan agregasi seluruh kasir dari server.
    if (cashierFilter === 'ALL' && serverSummary?.paymentSummary) {
      return serverSummary.paymentSummary;
    }
    const stats = {
      cash: { count: 0, amount: 0 },
      nonCashTotal: { count: 0, amount: 0 },
      qris: { count: 0, amount: 0 },
      bankTransfer: { count: 0, amount: 0 },
      debitCard: { count: 0, amount: 0 },
      otherNonCash: { count: 0, amount: 0 },
    };
    const sourceOrders = cashierFilter === 'ALL'
      ? localPaidOrders
      : orders.filter((o) => o.status === 'PAID' && o.cashier_name === cashierFilter);
    for (const o of sourceOrders) {
      const pays = o.payments || [];
      if (pays.length === 0) {
        stats.cash.count += 1;
        stats.cash.amount += Number(o.total_amount || 0);
        continue;
      }
      let hasNonCash = false;
      for (const p of pays) {
        const m = String(p.method || 'CASH').toUpperCase();
        const amt = Number(p.amountPaid || 0);
        if (m === 'CASH') {
          stats.cash.count += 1;
          stats.cash.amount += amt;
        } else {
          hasNonCash = true;
          stats.nonCashTotal.amount += amt;
          if (m === 'QRIS') {
            stats.qris.count += 1;
            stats.qris.amount += amt;
          } else if (m === 'BANK_TRANSFER' || m === 'TRANSFER') {
            stats.bankTransfer.count += 1;
            stats.bankTransfer.amount += amt;
          } else if (m === 'DEBIT_CARD' || m === 'DEBIT') {
            stats.debitCard.count += 1;
            stats.debitCard.amount += amt;
          } else {
            stats.otherNonCash.count += 1;
            stats.otherNonCash.amount += amt;
          }
        }
      }
      if (hasNonCash) stats.nonCashTotal.count += 1;
    }
    return stats;
  }, [serverSummary, localPaidOrders, orders, cashierFilter]);

  const nonCashDepositSummary = useMemo(() => {
    const inRange = depositRequests.filter((request) => {
      if (request.deposit_type !== 'SETORAN_NON_TUNAI') return false;
      const requestDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(request.created_at));
      return (!dateRange.from || requestDate >= dateRange.from) && (!dateRange.to || requestDate <= dateRange.to);
    });
    return inRange.reduce(
      (summary, request) => {
        const amount = Number(request.amount || 0);
        if (request.status === 'APPROVED') {
          summary.approvedAmount += amount;
          summary.approvedCount += 1;
        } else if (request.status === 'PENDING') {
          summary.pendingAmount += amount;
          summary.pendingCount += 1;
        }
        return summary;
      },
      { approvedAmount: 0, approvedCount: 0, pendingAmount: 0, pendingCount: 0 },
    );
  }, [depositRequests, dateRange.from, dateRange.to]);

  const cashierReportSummary = useMemo(() => {
    if (cashierFilter === 'ALL') return { paidCount: paidOrders.length, revenue: totalRevenue };
    const selectedPaidOrders = orders.filter((o) => o.status === 'PAID' && o.cashier_name === cashierFilter);
    return {
      paidCount: selectedPaidOrders.length,
      revenue: selectedPaidOrders.reduce((sum, o) => sum + Number(o.total_amount || 0), 0),
    };
  }, [cashierFilter, orders, paidOrders.length, totalRevenue]);

  const getExportRows = () => filteredOrders.map((o) => {
    const d = new Date(o.paid_at || o.created_at);
    const itemsSummary = o.items
      ? o.items.map((i) => {
          const mods = formatModifiers(i.modifiers);
          return `${i.quantity}x ${i.productName}${mods ? ` (${mods})` : ''}${i.notes ? ` [${i.notes}]` : ''}`;
        }).join('; ')
      : '-';
    const methods = o.payments && o.payments.length > 0
      ? Array.from(new Set(o.payments.map((p) => p.method))).join(' + ')
      : '-';
    return {
      'No Order': o.order_number,
      Tanggal: d.toLocaleDateString('id-ID'),
      Jam: d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
      'Tipe Layanan': o.order_type,
      Meja: o.table_number || '-',
      Pelanggan: o.customer_name || 'Umum',
      Kasir: o.cashier_name || '-',
      'Total Belanja (Rp)': Number(o.total_amount),
      Status: o.status,
      'Metode Bayar': methods,
      'Daftar Menu': itemsSummary,
    };
  });

  const handleExportExcel = () => {
    if (filteredOrders.length === 0) {
      alert('Tidak ada data transaksi untuk diekspor.');
      return;
    }
    const dateSuffix = dateRange.from
      ? `${dateRange.from}${dateRange.to && dateRange.to !== dateRange.from ? `_sd_${dateRange.to}` : ''}`
      : 'Semua';
    const worksheet = XLSX.utils.json_to_sheet(getExportRows());
    worksheet['!cols'] = [{ wch: 20 }, { wch: 14 }, { wch: 10 }, { wch: 16 }, { wch: 10 }, { wch: 22 }, { wch: 22 }, { wch: 20 }, { wch: 14 }, { wch: 20 }, { wch: 60 }];
    for (let row = 2; row <= filteredOrders.length + 1; row++) {
      const cell = worksheet[`H${row}`];
      if (cell) cell.z = '"Rp" #,##0';
    }
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Transaksi');
    XLSX.writeFile(workbook, `Ruang_Temu_Transaksi_${dateSuffix}.xlsx`);
  };

  const handlePrintReport = () => {
    if (filteredOrders.length === 0) {
      alert('Tidak ada data transaksi untuk dicetak.');
      return;
    }
    const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char));
    const rows = getExportRows();
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;
    printWindow.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Laporan Transaksi</title><style>body{font:12px Arial,sans-serif;margin:24px;color:#17211b}h1{font-size:20px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #dce3dd;padding:6px;text-align:left}th{background:#eef2ee}@media print{@page{size:landscape;margin:12mm}}</style></head><body><h1>Laporan Transaksi Ruang Temu</h1><p>${escapeHtml(dateRange.from || 'Semua')} s.d. ${escapeHtml(dateRange.to || dateRange.from || 'Semua')} · ${rows.length} transaksi</p><table><thead><tr><th>No Order</th><th>Tanggal</th><th>Kasir</th><th>Total (Rp)</th><th>Status</th><th>Pembayaran</th></tr></thead><tbody>${rows.map((row) => `<tr><td>${escapeHtml(row['No Order'])}</td><td>${escapeHtml(row.Tanggal)} ${escapeHtml(row.Jam)}</td><td>${escapeHtml(row.Kasir)}</td><td>${escapeHtml(row['Total Belanja (Rp)'].toLocaleString('id-ID'))}</td><td>${escapeHtml(row.Status)}</td><td>${escapeHtml(row['Metode Bayar'])}</td></tr>`).join('')}</tbody></table><script>window.onload=()=>window.print();window.onafterprint=()=>window.close();</script></body></html>`);
    printWindow.document.close();
  };

  const handlePrintReceipt = () => {
    window.print();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {toastMessage && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: '10px',
            background: '#edf3ee',
            border: '1px solid #c8d6ca',
            color: '#2e4733',
            fontSize: '12.5px',
            fontWeight: 600,
          }}
        >
          {toastMessage}
        </div>
      )}
      {/* 1. TOP BAR KONTROL: Rentang Tanggal & Tombol Aksi */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
          background: '#ffffff',
          padding: '12px 18px',
          borderRadius: '12px',
          border: '1px solid #e7e8e3',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '14px', fontWeight: 700, color: '#1c2826' }}>
            Riwayat Transaksi
          </span>
          <span
            style={{
              fontSize: '11px',
              padding: '2px 8px',
              borderRadius: '6px',
              background: '#f2f4ef',
              color: '#57695b',
              fontWeight: 700,
            }}
          >
            {filteredOrders.length} Struk
          </span>
        </div>

        {/* Presets & Actions */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <button
            onClick={() => setQuickRange('today')}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: isCurrentPreset('today') ? '1px solid #57695b' : '1px solid #e2e4dc',
              background: isCurrentPreset('today') ? '#57695b' : '#f7f7f5',
              color: isCurrentPreset('today') ? '#ffffff' : '#4b5563',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.12s ease',
            }}
          >
            Hari Ini
          </button>

          <button
            onClick={() => setQuickRange('7days')}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: isCurrentPreset('7days') ? '1px solid #57695b' : '1px solid #e2e4dc',
              background: isCurrentPreset('7days') ? '#57695b' : '#f7f7f5',
              color: isCurrentPreset('7days') ? '#ffffff' : '#4b5563',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.12s ease',
            }}
          >
            7 Hari
          </button>

          <button
            onClick={() => setQuickRange('30days')}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: isCurrentPreset('30days') ? '1px solid #57695b' : '1px solid #e2e4dc',
              background: isCurrentPreset('30days') ? '#57695b' : '#f7f7f5',
              color: isCurrentPreset('30days') ? '#ffffff' : '#4b5563',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.12s ease',
            }}
          >
            30 Hari
          </button>

          <div style={{ width: '1px', height: '20px', background: '#e5e7eb', margin: '0 2px' }} />

          <DateRangePicker
            value={dateRange}
            onChange={(r) => setDateRange(r)}
            placeholder="Tanggal"
            align="right"
            showApplyButton={false}
          />

          <button
            onClick={handleExportExcel}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '0 12px',
              background: '#f7f7f5',
              color: '#374151',
              border: '1px solid #dcdfd5',
              borderRadius: '8px',
              fontWeight: 600,
              fontSize: '12px',
              cursor: 'pointer',
              height: '36px',
              transition: 'all 0.12s ease',
              whiteSpace: 'nowrap',
            }}
            title="Ekspor laporan transaksi ke Excel"
          >
            <Download size={13} />
            Ekspor Excel
          </button>

          <button onClick={handlePrintReport} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '0 12px', background: '#f7f7f5', color: '#374151', border: '1px solid #dcdfd5', borderRadius: '8px', fontWeight: 600, fontSize: '12px', cursor: 'pointer', height: '36px', whiteSpace: 'nowrap' }} title="Cetak atau simpan laporan transaksi sebagai PDF">
            <Printer size={13} /> PDF / Cetak
          </button>

          <button
            onClick={loadOrders}
            disabled={isLoading}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '0 14px',
              background: '#57695b',
              color: '#ffffff',
              border: 'none',
              borderRadius: '8px',
              fontWeight: 600,
              fontSize: '12px',
              cursor: 'pointer',
              height: '36px',
              transition: 'background 0.12s ease',
              whiteSpace: 'nowrap',
            }}
            title="Segarkan data transaksi"
            onMouseEnter={(e) => (e.currentTarget.style.background = '#46554a')}
            onMouseLeave={(e) => (e.currentTarget.style.background = '#57695b')}
          >
            <RotateCcw size={13} className={isLoading ? 'animate-spin' : ''} />
            Perbarui
          </button>
        </div>
      </div>

      {/* 2. 4 KARTU METRIK UTAMA (Simpel, Minimalis & Elegan Sama Seperti Dasbor) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))',
          gap: '14px',
        }}
      >
        {/* Card 1: Total Omzet Lunas */}
        <div
          style={{
            background: '#ffffff',
            padding: '16px 18px',
            borderRadius: '12px',
            border: '1px solid #e7e8e3',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>
            Penjualan Lunas
          </span>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#2e7d32' }}>
            Rp {totalRevenue.toLocaleString('id-ID')}
          </div>
          <div style={{ fontSize: '12px', color: '#71717a' }}>
            {paidOrders.length} transaksi berhasil
          </div>
        </div>

        {/* Card 2: Total Struk */}
        <div
          style={{
            background: '#ffffff',
            padding: '16px 18px',
            borderRadius: '12px',
            border: '1px solid #e7e8e3',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>
            Total Struk
          </span>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#1c2826' }}>
            {paidOrders.length} Struk
          </div>
          <div style={{ fontSize: '12px', color: '#71717a' }}>
            {dineInCount} Dine In • {takeawayCount} Takeaway
          </div>
        </div>

        {/* Card 3: Nilai Rata-rata Keranjang (AOV) */}
        <div
          style={{
            background: '#ffffff',
            padding: '16px 18px',
            borderRadius: '12px',
            border: '1px solid #e7e8e3',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>
            Rata-rata Keranjang
          </span>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#1c2826' }}>
            Rp {aov.toLocaleString('id-ID')}
          </div>
          <div style={{ fontSize: '12px', color: '#71717a' }}>
            Rata-rata per struk belanja
          </div>
        </div>

        {/* Card 4: Transaksi Void */}
        <div
          style={{
            background: voidOrders.length > 0 ? '#fff8f6' : '#ffffff',
            padding: '16px 18px',
            borderRadius: '12px',
            border: voidOrders.length > 0 ? '1px solid #ffccbc' : '1px solid #e7e8e3',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: voidOrders.length > 0 ? '#c62828' : '#71717a', textTransform: 'uppercase' }}>
            Dibatalkan (Void)
          </span>
          <div style={{ fontSize: '22px', fontWeight: 800, color: voidOrders.length > 0 ? '#c62828' : '#1c2826' }}>
            {voidOrders.length} Order
          </div>
          <div style={{ fontSize: '12px', color: voidOrders.length > 0 ? '#c62828' : '#71717a' }}>
            {voidOrders.length > 0 ? `Total Rp ${totalVoidAmount.toLocaleString('id-ID')}` : 'Nol pembatalan'}
          </div>
        </div>
      </div>

      {/* 2B. LAPORAN TRANSAKSI NON-TUNAI & TOTAL PER METODE PEMBAYARAN */}
      <div
        style={{
          background: '#ffffff',
          padding: '14px 18px',
          borderRadius: '12px',
          border: '1px solid #e7e8e3',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <span style={{ fontSize: '13px', fontWeight: 700, color: '#1c2826' }}>
              Laporan Transaksi Tunai &amp; Non-Tunai per Metode Pembayaran
            </span>
            <span style={{ fontSize: '11.5px', color: '#71717a', marginLeft: '8px' }}>
              ({cashierFilter === 'ALL' ? 'Total Keseluruhan' : `Kasir ${cashierFilter}`}: {cashierReportSummary.paidCount} transaksi lunas)
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '12px', fontWeight: 700 }}>
            <span style={{ color: '#57695b' }}>
              Penjualan Tunai (bruto): {paymentSummary.cash.count} trx (Rp {paymentSummary.cash.amount.toLocaleString('id-ID')})
            </span>
            <span style={{ color: '#cbd5e1' }}>|</span>
            <span style={{ color: '#2563eb' }}>
              Total Non-Tunai: {paymentSummary.nonCashTotal.count} trx (Rp {paymentSummary.nonCashTotal.amount.toLocaleString('id-ID')})
            </span>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 165px), 1fr))',
            gap: '10px',
          }}
        >
          {[
            {
              key: 'ALL',
              label: 'Semua Metode',
              count: cashierReportSummary.paidCount,
              amount: cashierReportSummary.revenue,
              accent: '#1c2826',
              bg: '#f8fafc',
            },
            {
              key: 'CASH',
              label: 'Penjualan Tunai (Bruto)',
              count: paymentSummary.cash.count,
              amount: paymentSummary.cash.amount,
              accent: '#57695b',
              bg: '#f2f6f3',
            },
            {
              key: 'QRIS',
              label: 'Non-Tunai: QRIS',
              count: paymentSummary.qris.count,
              amount: paymentSummary.qris.amount,
              accent: '#2563eb',
              bg: '#eff6ff',
            },
            {
              key: 'BANK_TRANSFER',
              label: 'Non-Tunai: Transfer Bank',
              count: paymentSummary.bankTransfer.count,
              amount: paymentSummary.bankTransfer.amount,
              accent: '#0284c7',
              bg: '#f0f9ff',
            },
            {
              key: 'DEBIT_CARD',
              label: 'Non-Tunai: Debit / EDC',
              count: paymentSummary.debitCard.count,
              amount: paymentSummary.debitCard.amount,
              accent: '#7c3aed',
              bg: '#f5f3ff',
            },
          ].map((item) => {
            const isSelected = paymentFilter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setPaymentFilter(isSelected && item.key !== 'ALL' ? 'ALL' : item.key)}
                style={{
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: isSelected ? `1.5px solid ${item.accent}` : '1px solid #e7e8e3',
                  background: isSelected ? item.bg : '#fafbf9',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3px',
                  transition: 'all 0.12s ease',
                }}
                title={`Klik untuk filter transaksi ${item.label}`}
              >
                <span style={{ fontSize: '11px', fontWeight: 700, color: item.accent }}>{item.label}</span>
                <b style={{ fontSize: '14.5px', color: '#1c2826' }}>
                  Rp {Number(item.amount || 0).toLocaleString('id-ID')}
                </b>
                <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>
                  {item.count} transaksi
                </span>
              </button>
            );
          })}
          <div
            style={{
              textAlign: 'left',
              padding: '10px 12px',
              borderRadius: '10px',
              border: '1.5px solid #15803d',
              background: '#f0fdf4',
              display: 'flex',
              flexDirection: 'column',
              gap: '3px',
            }}
          >
            <span style={{ fontSize: '11px', fontWeight: 700, color: '#15803d' }}>Tunai Bersih</span>
            <b style={{ fontSize: '14.5px', color: '#166534' }}>
              Rp {Number(cashJournalSummary?.netCashFlow || 0).toLocaleString('id-ID')}
            </b>
            <span style={{ fontSize: '11px', color: '#4d7c5a', fontWeight: 600 }}>
              Penjualan tunai + kas masuk − pengeluaran/setoran
            </span>
          </div>
          <div
            style={{
              textAlign: 'left',
              padding: '10px 12px',
              borderRadius: '10px',
              border: '1.5px solid #2563eb',
              background: '#eff6ff',
              display: 'flex',
              flexDirection: 'column',
              gap: '3px',
            }}
          >
            <span style={{ fontSize: '11px', fontWeight: 700, color: '#2563eb' }}>Non-Tunai Disetorkan</span>
            <b style={{ fontSize: '14.5px', color: '#1d4ed8' }}>
              Rp {nonCashDepositSummary.approvedAmount.toLocaleString('id-ID')}
            </b>
            <span style={{ fontSize: '11px', color: '#1e40af', fontWeight: 600 }}>
              {nonCashDepositSummary.approvedCount} pengajuan disetujui · Pending Rp {nonCashDepositSummary.pendingAmount.toLocaleString('id-ID')}
            </span>
          </div>
        </div>
      </div>

      {/* 3. BAR FILTER & PENCARIAN (Ramping, Responsif & To-The-Point) */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          background: '#ffffff',
          padding: '12px 18px',
          borderRadius: '12px',
          border: '1px solid #e7e8e3',
        }}
      >
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          {/* Status Tabs */}
          <div
            style={{
              display: 'flex',
              background: '#f4f5f1',
              padding: '2px',
              borderRadius: '8px',
              border: '1px solid #e5e7e0',
            }}
          >
            {(['ALL', 'PAID', 'CANCELLED'] as const).map((s) => {
              const active = statusFilter === s;
              const label =
                s === 'ALL'
                  ? `Semua (${orders.length})`
                  : s === 'PAID'
                  ? `Lunas (${paidOrders.length})`
                  : `Void (${voidOrders.length})`;
              return (
                <button
                  key={s}
                  onClick={() => setStatusFilter(s)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    border: 'none',
                    background: active ? '#57695b' : 'transparent',
                    color: active ? '#ffffff' : '#4b5563',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    transition: 'all 0.12s ease',
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Payment Method Select (Shadcn UI) */}
          <div style={{ width: '180px' }}>
            <Select value={paymentFilter} onValueChange={setPaymentFilter}>
              <SelectTrigger style={{ height: '34px', background: '#f7f7f5' }}>
                <SelectValue placeholder="Metode" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Semua Pembayaran</SelectItem>
                <SelectItem value="CASH">Tunai (CASH)</SelectItem>
                <SelectItem value="QRIS">QRIS</SelectItem>
                <SelectItem value="DEBIT_CARD">Debit / EDC</SelectItem>
                <SelectItem value="BANK_TRANSFER">Transfer Bank</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Cashier Filter Dropdown (Shadcn UI) */}
          <div style={{ width: '180px' }}>
            <Select value={cashierFilter} onValueChange={setCashierFilter}>
              <SelectTrigger style={{ height: '34px', background: '#f7f7f5' }}>
                <SelectValue placeholder="Kasir" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Semua Kasir ({cashierList.length})</SelectItem>
                {cashierList.map((cName) => (
                  <SelectItem key={cName} value={cName}>
                    Kasir: {cName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Search Box */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: '#f7f7f5',
              padding: '0 12px',
              borderRadius: '8px',
              border: '1px solid #e2e4dc',
              height: '34px',
              flex: '1 1 180px',
              minWidth: '160px',
            }}
          >
            <Search size={13} color="#71717a" />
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
                color: '#1c2826',
                width: '100%',
              }}
            />
            {searchQuery && (
              <span
                onClick={() => setSearchQuery('')}
                style={{ cursor: 'pointer', color: '#9ca3af', display: 'flex' }}
                title="Hapus pencarian"
              >
                <X size={12} />
              </span>
            )}
          </div>

          {/* Reset Filter Button */}
          {(searchQuery || statusFilter !== 'ALL' || paymentFilter !== 'ALL' || cashierFilter !== 'ALL') && (
            <button
              onClick={() => {
                setStatusFilter('ALL');
                setPaymentFilter('ALL');
                setCashierFilter('ALL');
                setSearchQuery('');
              }}
              style={{
                fontSize: '11px',
                padding: '4px 10px',
                borderRadius: '6px',
                background: '#fee2e2',
                border: 'none',
                color: '#b91c1c',
                fontWeight: 600,
                cursor: 'pointer',
                height: '32px',
              }}
            >
              Reset Filter
            </button>
          )}
        </div>
      </div>

      {/* 4. TABEL TRANSAKSI KASIR (Bersih, Rapi & Responsif) */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: '12px',
          border: '1px solid #e7e8e3',
          overflow: 'hidden',
        }}
      >
        <div style={{ overflowX: 'auto' }}>
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              textAlign: 'left',
              fontSize: '12px',
              whiteSpace: 'nowrap',
            }}
          >
            <thead>
              <tr style={{ background: '#fafbf9', borderBottom: '1px solid #e7e8e3', color: '#71717a' }}>
                <th style={{ padding: '10px 12px', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>
                  No. Order
                </th>
                <th style={{ padding: '10px 12px', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>
                  Waktu
                </th>
                <th style={{ padding: '10px 12px', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>
                  Layanan
                </th>
                <th style={{ padding: '10px 12px', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>
                  Pelanggan / Kasir
                </th>
                <th style={{ padding: '10px 12px', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>
                  Menu Dipesan
                </th>
                <th style={{ padding: '10px 12px', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>
                  Metode
                </th>
                <th style={{ padding: '10px 12px', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase', textAlign: 'right' }}>
                  Total
                </th>
                <th style={{ padding: '10px 12px', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>
                  Status
                </th>
                <th style={{ padding: '10px 12px', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase', textAlign: 'right' }}>
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={9} style={{ padding: '36px', textAlign: 'center', color: '#71717a' }}>
                    Memuat data transaksi...
                  </td>
                </tr>
              ) : filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ padding: '36px', textAlign: 'center', color: '#9ca3af' }}>
                    Tidak ada transaksi pada periode atau filter yang dipilih.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((o) => {
                  const isPaid = o.status === 'PAID';
                  const isVoid = o.status === 'CANCELLED';
                  const paymentMethods =
                    o.payments && o.payments.length > 0
                      ? Array.from(new Set(o.payments.map((p) => p.method))).join(' + ')
                      : '-';

                  const d = new Date(o.paid_at || o.created_at);
                  const timeFormatted = `${d.toLocaleDateString('id-ID', {
                    day: 'numeric',
                    month: 'short',
                  })}, ${d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`;
                  const orderItems = o.items || [];
                  const firstItem = orderItems[0];
                  const hasMultipleItems = orderItems.length > 1;
                  const remainingCount = orderItems.length - 1;
                  const fullMenuSummary = orderItems.map((i) => `${i.quantity}x ${i.productName}`).join(', ');

                  return (
                    <tr key={o.id} style={{ borderBottom: '1px solid #f2f4ef', height: '44px' }}>
                      {/* 1. No. Order */}
                      <td style={{ padding: '8px 12px', verticalAlign: 'middle' }}>
                        <span style={{ fontWeight: 700, color: '#1c2826', fontFamily: 'monospace', fontSize: '12px' }}>
                          {o.order_number}
                        </span>
                      </td>

                      {/* 2. Waktu */}
                      <td style={{ padding: '8px 12px', verticalAlign: 'middle', color: '#6b7280', fontSize: '11.5px' }}>
                        {timeFormatted}
                      </td>

                      {/* 3. Layanan */}
                      <td style={{ padding: '8px 12px', verticalAlign: 'middle' }}>
                        <span style={{ fontWeight: 600, color: '#1c2826', fontSize: '11.5px' }}>
                          {o.order_type === 'DINE_IN' ? `Dine In • ${o.table_number || '-'}` : 'Takeaway'}
                        </span>
                      </td>

                      {/* 4. Pelanggan & Kasir */}
                      <td style={{ padding: '8px 12px', verticalAlign: 'middle' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                          <span
                            style={{
                              fontSize: '11.5px',
                              fontWeight: 600,
                              color: '#1c2826',
                              maxWidth: '150px',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={o.customer_name || 'Pelanggan Umum'}
                          >
                            {o.customer_name || 'Umum'}
                          </span>
                          <span
                            style={{
                              fontSize: '10px',
                              color: '#71717a',
                              whiteSpace: 'nowrap',
                            }}
                            title={`Kasir: ${o.cashier_name || 'Kasir'}`}
                          >
                            Kasir: {o.cashier_name || 'Kasir'}
                          </span>
                        </div>
                      </td>

                      {/* 5. Rincian Menu */}
                      <td style={{ padding: '8px 12px', verticalAlign: 'middle' }}>
                        {orderItems.length === 0 ? (
                          <span style={{ fontSize: '11px', color: '#9ca3af' }}>-</span>
                        ) : !hasMultipleItems ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                            <span
                              style={{
                                fontSize: '11.5px',
                                fontWeight: 600,
                                color: '#1c2826',
                                maxWidth: '180px',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={`${firstItem.quantity}x ${firstItem.productName}`}
                            >
                              {firstItem.quantity}x {firstItem.productName}
                            </span>
                            {firstItem.modifiers && formatModifiers(firstItem.modifiers) && (
                              <span
                                style={{
                                  fontSize: '10px',
                                  color: '#57695b',
                                  maxWidth: '180px',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                                title={formatModifiers(firstItem.modifiers)}
                              >
                                + {formatModifiers(firstItem.modifiers)}
                              </span>
                            )}
                          </div>
                        ) : (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span
                              style={{
                                fontSize: '11.5px',
                                fontWeight: 600,
                                color: '#1c2826',
                                maxWidth: '120px',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={fullMenuSummary}
                            >
                              {firstItem.quantity}x {firstItem.productName}
                            </span>

                            <button
                              onClick={(e) => handleOpenMenuPopover(e, o)}
                              title={`Total ${orderItems.length} menu dipesan`}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                padding: '2px 6px',
                                fontSize: '10px',
                                fontWeight: 600,
                                borderRadius: '5px',
                                background: '#f2f4ef',
                                border: '1px solid #dcdfd5',
                                color: '#3f5243',
                                cursor: 'pointer',
                                lineHeight: '13px',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              <span>+{remainingCount}</span>
                              <ChevronDown size={10} color="#57695b" />
                            </button>
                          </div>
                        )}
                      </td>

                      {/* 6. Metode Bayar */}
                      <td style={{ padding: '8px 12px', verticalAlign: 'middle' }}>
                        {paymentMethods !== '-' ? (
                          <span
                            style={{
                              display: 'inline-block',
                              padding: '2px 8px',
                              borderRadius: '6px',
                              background:
                                paymentMethods === 'CASH'
                                  ? '#f0f5f1'
                                  : paymentMethods.includes('QRIS')
                                  ? '#eff6ff'
                                  : '#faf5ff',
                              color:
                                paymentMethods === 'CASH'
                                  ? '#57695b'
                                  : paymentMethods.includes('QRIS')
                                  ? '#2563eb'
                                  : '#7c3aed',
                              fontWeight: 700,
                              fontSize: '11px',
                            }}
                          >
                            {paymentMethods}
                          </span>
                        ) : (
                          <span style={{ fontSize: '11px', color: '#9ca3af' }}>-</span>
                        )}
                      </td>

                      {/* 7. Total Tagihan */}
                      <td
                        style={{
                          padding: '8px 12px',
                          verticalAlign: 'middle',
                          fontWeight: 800,
                          color: '#1c2826',
                          fontSize: '12.5px',
                          textAlign: 'right',
                        }}
                      >
                        Rp {Number(o.total_amount).toLocaleString('id-ID')}
                      </td>

                      {/* 8. Status */}
                      <td style={{ padding: '8px 12px', verticalAlign: 'middle' }}>
                        {isPaid ? (
                          <span
                            style={{
                              padding: '2px 8px',
                              borderRadius: '6px',
                              background: '#dcfce7',
                              color: '#15803d',
                              fontWeight: 700,
                              fontSize: '11px',
                            }}
                          >
                            Lunas
                          </span>
                        ) : isVoid ? (
                          <span
                            style={{
                              padding: '2px 8px',
                              borderRadius: '6px',
                              background: '#fee2e2',
                              color: '#b91c1c',
                              fontWeight: 700,
                              fontSize: '11px',
                            }}
                          >
                            Void
                          </span>
                        ) : (
                          <span
                            style={{
                              padding: '2px 8px',
                              borderRadius: '6px',
                              background: '#fef3c7',
                              color: '#b45309',
                              fontWeight: 700,
                              fontSize: '11px',
                            }}
                          >
                            Pending
                          </span>
                        )}
                      </td>

                      {/* 9. Aksi */}
                      <td style={{ padding: '8px 12px', verticalAlign: 'middle', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <button
                            onClick={() => setSelectedOrder(o)}
                            style={{
                              padding: '4px 8px',
                              background: '#f2f4ef',
                              color: '#57695b',
                              border: '1px solid #dcdfd5',
                              borderRadius: '6px',
                              fontWeight: 600,
                              fontSize: '11px',
                              cursor: 'pointer',
                              transition: 'all 0.12s ease',
                            }}
                            title="Lihat detail transaksi"
                          >
                            Detail
                          </button>

                          <button
                            onClick={() => setReceiptOrder(o)}
                            style={{
                              padding: '4px 6px',
                              background: '#ffffff',
                              color: '#374151',
                              border: '1px solid #d1d5db',
                              borderRadius: '6px',
                              fontSize: '11px',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                            }}
                            title="Cetak ulang struk kasir"
                          >
                            <Printer size={12} />
                          </button>

                          {isPaid && (
                            <button
                              onClick={() => {
                                setVoidingOrder(o);
                                setManagerPin('');
                                setVoidError('');
                              }}
                              style={{
                                padding: '4px 8px',
                                background: '#fff1f0',
                                color: '#cf1322',
                                border: '1px solid #ffa39e',
                                borderRadius: '6px',
                                fontWeight: 600,
                                fontSize: '11px',
                                cursor: 'pointer',
                              }}
                              title="Batalkan pesanan (Void)"
                            >
                              Void
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {(totalOrders > orders.length || orders.length > 0) && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 16px',
              borderTop: '1px solid #eef0eb',
              background: '#fafbf9',
              fontSize: '12px',
              color: '#64746b',
            }}
          >
            <span>
              Menampilkan <strong>{orders.length}</strong> dari <strong>{Math.max(totalOrders, orders.length)}</strong> transaksi
              {filteredOrders.length !== orders.length ? ` (${filteredOrders.length} cocok dengan filter)` : ''}
            </span>
            {orders.length < totalOrders && (
              <button
                type="button"
                onClick={() => fetchOrdersPage(true)}
                disabled={isLoadingMore}
                style={{
                  padding: '6px 14px',
                  borderRadius: '8px',
                  border: '1px solid #57695b',
                  background: '#ffffff',
                  color: '#57695b',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: isLoadingMore ? 'not-allowed' : 'pointer',
                  opacity: isLoadingMore ? 0.6 : 1,
                }}
              >
                {isLoadingMore ? 'Memuat...' : `Muat ${Math.min(PAGE_SIZE, totalOrders - orders.length)} Berikutnya`}
              </button>
            )}
          </div>
        )}
      </div>

      {/* 5. ORDER DETAIL MODAL */}
      {selectedOrder && (
        <div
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
          onClick={() => setSelectedOrder(null)}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '12px',
              border: '1px solid #e7e8e3',
              maxWidth: '500px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxShadow: '0 16px 36px rgba(0, 0, 0, 0.14)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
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
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <h3 style={{ fontSize: '14.5px', fontWeight: 700, color: '#1c2826', margin: 0, fontFamily: 'monospace' }}>
                    {selectedOrder.order_number}
                  </h3>
                  <span
                    style={{
                      padding: '2px 7px',
                      borderRadius: '999px',
                      fontSize: '10.5px',
                      fontWeight: 700,
                      background: selectedOrder.status === 'PAID' ? '#dcfce7' : '#fee2e2',
                      color: selectedOrder.status === 'PAID' ? '#15803d' : '#b91c1c',
                    }}
                  >
                    {selectedOrder.status === 'PAID' ? 'Lunas' : 'Void'}
                  </span>
                </div>
                <div style={{ fontSize: '11.5px', color: '#71717a', marginTop: '2px' }}>
                  {new Date(selectedOrder.paid_at || selectedOrder.created_at).toLocaleString('id-ID')} ·{' '}
                  {selectedOrder.order_type === 'DINE_IN' ? `Meja ${selectedOrder.table_number || '-'}` : 'Takeaway'}
                </div>
              </div>

              <button
                onClick={() => setSelectedOrder(null)}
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

            {/* Body */}
            <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* Order Info Pills */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '8px',
                  background: '#f8f8f6',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  fontSize: '12px',
                }}
              >
                <div>
                  <span style={{ color: '#71717a' }}>Pelanggan: </span>
                  <strong style={{ color: '#1c2826' }}>{selectedOrder.customer_name || 'Umum'}</strong>
                </div>
                <div>
                  <span style={{ color: '#71717a' }}>Kasir: </span>
                  <strong style={{ color: '#1c2826' }}>{selectedOrder.cashier_name || '-'}</strong>
                </div>
              </div>

              {/* Items List */}
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#374151', marginBottom: '6px' }}>
                  Menu Dipesan ({selectedOrder.items?.length || 0}):
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {selectedOrder.items?.map((item, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 12px',
                        background: '#fafaf8',
                        borderRadius: '8px',
                        border: '1px solid #eeece6',
                        fontSize: '12.5px',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, color: '#1c2826' }}>
                          {item.quantity}x {item.productName}
                        </div>
                        {formatModifiers(item.modifiers) && (
                          <div style={{ fontSize: '11px', color: '#57695b', fontWeight: 600 }}>
                            {formatModifiers(item.modifiers)}
                          </div>
                        )}
                        {item.notes && (
                          <div style={{ fontSize: '11px', color: '#71717a', fontStyle: 'italic' }}>
                            Catatan: {item.notes}
                          </div>
                        )}
                      </div>
                      <div style={{ fontWeight: 700, color: '#1c2826' }}>
                        Rp {Number(item.subtotal).toLocaleString('id-ID')}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Price Breakdown */}
              <div
                style={{
                  padding: '12px 14px',
                  background: '#f9f9f7',
                  borderRadius: '8px',
                  border: '1px solid #e7e8e3',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '5px',
                  fontSize: '12.5px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64746b' }}>
                  <span>Subtotal</span>
                  <span>Rp {Number(selectedOrder.subtotal).toLocaleString('id-ID')}</span>
                </div>
                {Number(selectedOrder.discount_amount) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#15803d', fontWeight: 600 }}>
                    <span>Potongan Diskon</span>
                    <span>-Rp {Number(selectedOrder.discount_amount).toLocaleString('id-ID')}</span>
                  </div>
                )}
                {Number(selectedOrder.service_charge_amount || 0) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                    <span>Biaya Layanan ({Number(selectedOrder.service_charge_rate || 0)}%)</span>
                    <span>Rp {Number(selectedOrder.service_charge_amount).toLocaleString('id-ID')}</span>
                  </div>
                )}
                {Number(selectedOrder.tax_amount || 0) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                    <span>Pajak PB1 ({Number(selectedOrder.tax_rate || 0)}%)</span>
                    <span>Rp {Number(selectedOrder.tax_amount).toLocaleString('id-ID')}</span>
                  </div>
                )}
                {Number(selectedOrder.claimed_down_payment) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#0369a1', fontWeight: 600 }}>
                    <span>Klaim DP</span>
                    <span>-Rp {Number(selectedOrder.claimed_down_payment).toLocaleString('id-ID')}</span>
                  </div>
                )}
                {Number(selectedOrder.rounding_amount || 0) !== 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64746b' }}>
                    <span>Pembulatan</span>
                    <span>
                      {Number(selectedOrder.rounding_amount) > 0 ? '+' : '-'}Rp{' '}
                      {Math.abs(Number(selectedOrder.rounding_amount)).toLocaleString('id-ID')}
                    </span>
                  </div>
                )}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontWeight: 800,
                    fontSize: '14.5px',
                    color: '#1c2826',
                    borderTop: '1px solid #e0ded8',
                    paddingTop: '6px',
                    marginTop: '2px',
                  }}
                >
                  <span>Total Bayar</span>
                  <span>Rp {Number(selectedOrder.total_amount).toLocaleString('id-ID')}</span>
                </div>
              </div>

              {/* Payment Details */}
              {selectedOrder.payments && selectedOrder.payments.length > 0 && (
                <div>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#374151', marginBottom: '6px' }}>
                    Pembayaran:
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {selectedOrder.payments.map((p, pIdx) => (
                      <div
                        key={pIdx}
                        style={{
                          padding: '6px 12px',
                          background: '#eef4ef',
                          color: '#57695b',
                          borderRadius: '6px',
                          fontSize: '12px',
                          fontWeight: 600,
                        }}
                      >
                        {p.method}: Rp {Number(p.amountPaid).toLocaleString('id-ID')}
                        {p.cashChange ? ` (Kembalian: Rp ${Number(p.cashChange).toLocaleString('id-ID')})` : ''}
                        {p.referenceNumber ? ` · Ref: ${p.referenceNumber}` : ''}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer Actions */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 20px',
                borderTop: '1px solid #e7e8e3',
                background: '#fafaf8',
              }}
            >
              <button
                onClick={() => {
                  setReceiptOrder(selectedOrder);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  background: '#ffffff',
                  color: '#374151',
                  border: '1px solid #d1d5db',
                  borderRadius: '7px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Printer size={14} />
                Cetak Struk
              </button>
              {user?.role === 'OWNER' && selectedOrder.status === 'PAID' && (
                <button
                  onClick={() => {
                    setPaymentEditOrder(selectedOrder);
                    setPaymentEditMethod(selectedOrder.payments?.[0]?.method || 'CASH');
                    setPaymentEditReason('');
                    setPaymentEditError('');
                  }}
                  disabled={isChangingPayment}
                  style={{ padding: '7px 14px', background: '#fff7ed', color: '#9a3412', border: '1px solid #fed7aa', borderRadius: '7px', fontSize: '12.5px', fontWeight: 600 }}
                >
                  {isChangingPayment ? 'Menyimpan...' : 'Ubah Metode Bayar'}
                </button>
              )}

              <div style={{ display: 'flex', gap: '8px' }}>
                {selectedOrder.status === 'PAID' && (
                  <button
                    onClick={() => {
                      setVoidingOrder(selectedOrder);
                      setManagerPin('');
                      setVoidError('');
                    }}
                    style={{
                      padding: '7px 14px',
                      background: '#fff1f0',
                      color: '#cf1322',
                      border: '1px solid #ffa39e',
                      borderRadius: '7px',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Void Transaksi
                  </button>
                )}

                <button
                  onClick={() => setSelectedOrder(null)}
                  style={{
                    padding: '7px 16px',
                    background: '#57695b',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '7px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {paymentEditOrder && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 11000, background: 'rgba(17, 24, 22, 0.42)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <div style={{ background: '#fff', borderRadius: '12px', width: '100%', maxWidth: '460px', boxShadow: '0 16px 36px rgba(0,0,0,.14)', overflow: 'hidden' }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid #e7e8e3' }}>
              <div style={{ fontSize: '16px', fontWeight: 800, color: '#1c2826' }}>Ubah Metode Pembayaran</div>
              <div style={{ marginTop: '4px', fontSize: '12px', color: '#64746b' }}>Transaksi #{paymentEditOrder.order_number} · hanya untuk koreksi administrasi OWNER</div>
            </div>
            <div style={{ padding: '18px 20px', display: 'grid', gap: '14px' }}>
              <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#fff7ed', color: '#9a3412', fontSize: '12px', lineHeight: 1.5 }}>
                Total transaksi tidak berubah. Perubahan ini akan tercatat pada audit log.
              </div>
              <div>
                <label style={{ display: 'block', marginBottom: '5px', fontSize: '12px', fontWeight: 700, color: '#374151' }}>Metode pembayaran baru</label>
                <Select value={paymentEditMethod} onValueChange={(value) => setPaymentEditMethod(value as typeof paymentEditMethod)}>
                  <SelectTrigger style={{ width: '100%', height: '40px', background: '#fff', borderRadius: '7px', border: '1px solid #d1d5db' }}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CASH">Tunai</SelectItem>
                    <SelectItem value="QRIS">QRIS</SelectItem>
                    <SelectItem value="DEBIT_CARD">Debit / EDC</SelectItem>
                    <SelectItem value="BANK_TRANSFER">Transfer Bank</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label style={{ display: 'block', marginBottom: '5px', fontSize: '12px', fontWeight: 700, color: '#374151' }}>Alasan perubahan</label>
                <textarea value={paymentEditReason} onChange={(e) => { setPaymentEditReason(e.target.value); setPaymentEditError(''); }} placeholder="Contoh: Salah input metode pembayaran oleh kasir" rows={3} style={{ width: '100%', resize: 'vertical', padding: '9px 11px', borderRadius: '7px', border: `1px solid ${paymentEditError ? '#ef4444' : '#d1d5db'}`, fontSize: '13px', outline: 'none' }} />
                {paymentEditError && <div style={{ marginTop: '5px', fontSize: '12px', color: '#dc2626' }}>{paymentEditError}</div>}
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', padding: '14px 20px', borderTop: '1px solid #e7e8e3', background: '#fafaf8' }}>
              <button type="button" onClick={() => setPaymentEditOrder(null)} disabled={isChangingPayment} style={{ padding: '8px 14px', background: '#fff', color: '#374151', border: '1px solid #d1d5db', borderRadius: '7px', fontSize: '12.5px', fontWeight: 600 }}>Batal</button>
              <button type="button" onClick={handleChangePaymentMethod} disabled={isChangingPayment} style={{ padding: '8px 14px', background: '#1b4332', color: '#fff', border: '1px solid #1b4332', borderRadius: '7px', fontSize: '12.5px', fontWeight: 700 }}>{isChangingPayment ? 'Menyimpan...' : 'Simpan Perubahan'}</button>
            </div>
          </div>
        </div>
      )}

      {/* 6. RECEIPT PRINT MODAL */}
      {receiptOrder && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 22, 0.48)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
            padding: '16px',
          }}
          onClick={() => setReceiptOrder(null)}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '12px',
              border: '1px solid #e7e8e3',
              maxWidth: '380px',
              width: '100%',
              overflow: 'hidden',
              boxShadow: '0 16px 36px rgba(0, 0, 0, 0.16)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Action Bar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 18px',
                background: '#ffffff',
                borderBottom: '1px solid #f0f0eb',
              }}
            >
              <span style={{ fontSize: '13.5px', fontWeight: 700, color: '#1c2826' }}>
                Struk #{receiptOrder.order_number}
              </span>
              <button
                onClick={() => setReceiptOrder(null)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  cursor: 'pointer',
                  color: '#71717a',
                  width: '28px',
                  height: '28px',
                  borderRadius: '6px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <X size={16} />
              </button>
            </div>

            {/* Printable Paper Body */}
            <div
              id="printable-receipt"
              style={{
                padding: '24px 20px',
                background: '#ffffff',
                fontFamily: 'monospace',
                fontSize: '12px',
                color: '#111827',
                lineHeight: 1.5,
              }}
            >
              {/* Header */}
              <div style={{ textAlign: 'center', marginBottom: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '6px' }}>
                  <img
                    src="/brand/ruang-temu-logo-black.png"
                    alt={storeSettings?.store_name || 'ruang temu.'}
                    style={{
                      height: '32px',
                      width: 'auto',
                      maxWidth: '160px',
                      objectFit: 'contain',
                      display: 'block',
                    }}
                    onError={(e) => {
                      (e.currentTarget as HTMLElement).style.display = 'none';
                      const fallback = e.currentTarget.nextElementSibling as HTMLElement;
                      if (fallback) fallback.style.display = 'block';
                    }}
                  />
                  <div style={{ fontSize: '16px', fontWeight: 800, letterSpacing: '1px', display: 'none' }}>
                    {storeSettings?.store_name || 'RUANG TEMU'}
                  </div>
                </div>
                {(storeSettings?.tagline || !storeSettings) && (
                  <div style={{ fontSize: '11px', color: '#4b5563' }}>
                    {storeSettings?.tagline || 'Coffee, Eatery, Community'}
                  </div>
                )}
                <div style={{ fontSize: '10.5px', color: '#6b7280' }}>
                  {storeSettings?.address || 'Jl. Raya Pamekasan No. 24, Madura'}
                </div>
                {storeSettings?.phone && (
                  <div style={{ fontSize: '10.5px', color: '#6b7280' }}>
                    Telp: {storeSettings.phone}
                  </div>
                )}
                <div style={{ borderBottom: '1px dashed #9ca3af', margin: '10px 0' }} />
              </div>

              {/* Meta */}
              <div style={{ fontSize: '11px', marginBottom: '10px', color: '#374151' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>No: {receiptOrder.order_number}</span>
                  <span>{receiptOrder.order_type}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>
                    {new Date(receiptOrder.paid_at || receiptOrder.created_at).toLocaleDateString('id-ID')}{' '}
                    {new Date(receiptOrder.paid_at || receiptOrder.created_at).toLocaleTimeString('id-ID', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                  <span>Meja: {receiptOrder.table_number || '-'}</span>
                </div>
                <div>Kasir: {receiptOrder.cashier_name || 'Kasir'}</div>
                <div style={{ borderBottom: '1px dashed #9ca3af', margin: '8px 0' }} />
              </div>

              {/* Items */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '10px' }}>
                {receiptOrder.items?.map((item, idx) => (
                  <div key={idx}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                      <span>
                        {item.quantity}x {item.productName}
                      </span>
                      <span>Rp {Number(item.subtotal).toLocaleString('id-ID')}</span>
                    </div>
                    {formatModifiers(item.modifiers) && (
                      <div style={{ fontSize: '10px', color: '#4b5563', paddingLeft: '8px' }}>
                        + {formatModifiers(item.modifiers)}
                      </div>
                    )}
                    {item.notes && (
                      <div style={{ fontSize: '10px', color: '#6b7280', fontStyle: 'italic', paddingLeft: '8px' }}>
                        * {item.notes}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div style={{ borderBottom: '1px dashed #9ca3af', margin: '8px 0' }} />

              {/* Calculation */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '11.5px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Subtotal:</span>
                  <span>Rp {Number(receiptOrder.subtotal).toLocaleString('id-ID')}</span>
                </div>
                {Number(receiptOrder.discount_amount) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>
                      {receiptOrder.referral_code_used
                        ? `Diskon Referal (${receiptOrder.referral_code_used}):`
                        : 'Diskon Promo:'}
                    </span>
                    <span>-Rp {Number(receiptOrder.discount_amount).toLocaleString('id-ID')}</span>
                  </div>
                )}
                {Number(receiptOrder.service_charge_amount || 0) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Servis ({Number(receiptOrder.service_charge_rate || 0)}%):</span>
                    <span>Rp {Number(receiptOrder.service_charge_amount).toLocaleString('id-ID')}</span>
                  </div>
                )}
                {Number(receiptOrder.tax_amount || 0) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>PB1 ({Number(receiptOrder.tax_rate || 0)}%):</span>
                    <span>Rp {Number(receiptOrder.tax_amount).toLocaleString('id-ID')}</span>
                  </div>
                )}
                {Number(receiptOrder.claimed_down_payment) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Klaim DP:</span>
                    <span>-Rp {Number(receiptOrder.claimed_down_payment).toLocaleString('id-ID')}</span>
                  </div>
                )}
                {Number(receiptOrder.rounding_amount || 0) !== 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Pembulatan:</span>
                    <span>
                      {Number(receiptOrder.rounding_amount) > 0 ? '+' : '-'}Rp{' '}
                      {Math.abs(Number(receiptOrder.rounding_amount)).toLocaleString('id-ID')}
                    </span>
                  </div>
                )}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontWeight: 800,
                    fontSize: '13px',
                    borderTop: '1px solid #111827',
                    paddingTop: '4px',
                    marginTop: '2px',
                  }}
                >
                  <span>TOTAL:</span>
                  <span>Rp {Number(receiptOrder.total_amount).toLocaleString('id-ID')}</span>
                </div>
              </div>

              {/* Payment */}
              {receiptOrder.payments && receiptOrder.payments.length > 0 && (
                <div style={{ marginTop: '8px', fontSize: '11px', color: '#374151' }}>
                  <div style={{ borderBottom: '1px dashed #9ca3af', margin: '6px 0' }} />
                  {receiptOrder.payments.map((p, pIdx) => (
                    <div key={pIdx}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Bayar ({p.method}):</span>
                        <span>Rp {Number(p.amountPaid).toLocaleString('id-ID')}</span>
                      </div>
                      {p.cashChange && Number(p.cashChange) > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span>Kembalian:</span>
                          <span>Rp {Number(p.cashChange).toLocaleString('id-ID')}</span>
                        </div>
                      )}
                      {p.referenceNumber && (
                        <div style={{ fontSize: '10px', color: '#6b7280' }}>
                          Ref: {p.referenceNumber}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Footer */}
              <div style={{ textAlign: 'center', marginTop: '16px', fontSize: '10.5px', color: '#6b7280' }}>
                <div style={{ borderBottom: '1px dashed #9ca3af', marginBottom: '8px' }} />
                <div>
                  {Number(receiptOrder.tax_amount || 0) > 0 || Number(receiptOrder.service_charge_amount || 0) > 0
                    ? `Termasuk PB1 ${Number(receiptOrder.tax_rate || 0)}% & Servis ${Number(receiptOrder.service_charge_rate || 0)}%`
                    : 'Harga Nett (0% Pajak & Layanan)'}
                </div>
                <div>{storeSettings?.receipt_footer || 'Terima kasih atas kunjungan Anda!'}</div>
                {storeSettings?.wifi_ssid && (
                  <div>
                    Wifi: {storeSettings.wifi_ssid}
                    {storeSettings.wifi_password ? ` / Password: ${storeSettings.wifi_password}` : ''}
                  </div>
                )}
              </div>
            </div>

            {/* Footer Buttons */}
            <div
              style={{
                display: 'flex',
                gap: '8px',
                padding: '12px 18px',
                background: '#fafaf8',
                borderTop: '1px solid #e7e8e3',
              }}
            >
              <button
                onClick={handlePrintReceipt}
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '9px 14px',
                  background: '#57695b',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '8px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Printer size={14} />
                Cetak ke Printer
              </button>
              <button
                onClick={() => setReceiptOrder(null)}
                style={{
                  padding: '9px 16px',
                  background: '#ffffff',
                  color: '#4b5563',
                  border: '1px solid #d1d5db',
                  borderRadius: '8px',
                  fontSize: '12.5px',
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

      {/* 7. VOID CONFIRMATION MODAL */}
      {voidingOrder && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isVoiding) triggerNudge('void');
          }}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 22, 0.42)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
            padding: '16px',
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '12px',
              border: '1px solid #e7e8e3',
              maxWidth: '420px',
              width: '100%',
              boxShadow: '0 16px 36px rgba(0, 0, 0, 0.14)',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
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
                <h3 style={{ fontSize: '14.5px', fontWeight: 700, margin: 0, color: '#b91c1c' }}>
                  Void #{voidingOrder.order_number}
                </h3>
                <div style={{ fontSize: '11.5px', color: '#71717a', marginTop: '2px' }}>
                  Rp {Number(voidingOrder.total_amount).toLocaleString('id-ID')} · Perlu PIN Owner
                </div>
              </div>
              <button
                type="button"
                className={isNudged('void') ? 'close-attention-ring' : undefined}
                disabled={isVoiding}
                onClick={() => setVoidingOrder(null)}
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

            <form onSubmit={handleExecuteVoid} autoComplete="off" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>

              {voidError && (
                <div
                  style={{
                    padding: '8px 12px',
                    borderRadius: '6px',
                    background: '#fef2f2',
                    border: '1px solid #fecaca',
                    color: '#b91c1c',
                    fontSize: '12px',
                  }}
                >
                  {voidError}
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                  PIN Owner (4 - 6 Digit)
                </label>
                <input
                  {...NO_SAVE_PASSWORD_ATTRS}
                  className="masked-secret-input"
                  inputMode="numeric"
                  required
                  minLength={4}
                  maxLength={6}
                  placeholder="******"
                  value={managerPin}
                  onChange={(e) => setManagerPin(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '7px',
                    border: '1px solid #d1d5db',
                    fontSize: '15px',
                    letterSpacing: '4px',
                    textAlign: 'center',
                    fontWeight: 800,
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                  Alasan Pembatalan
                </label>
                <Select value={voidReason} onValueChange={setVoidReason}>
                  <SelectTrigger style={{ width: '100%', height: '38px', background: '#ffffff', borderRadius: '7px', border: '1px solid #d1d5db' }}>
                    <SelectValue placeholder="Alasan" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Kesalahan Pesanan Pelanggan">Kesalahan Pesanan Pelanggan</SelectItem>
                    <SelectItem value="Salah Input Meja / Menu Kasir">Salah Input Meja / Menu Kasir</SelectItem>
                    <SelectItem value="Pelanggan Batal Beli / Pergi">Pelanggan Batal Beli / Pergi</SelectItem>
                    <SelectItem value="Menu Dapur / Bar Habis Mendadak">Menu Dapur / Bar Habis Mendadak</SelectItem>
                    <SelectItem value="Transaksi Ganda (Double Payment)">Transaksi Ganda (Double Payment)</SelectItem>
                    <SelectItem value="Uji Coba Sistem">Uji Coba Sistem</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 0' }}>
                <input
                  type="checkbox"
                  id="admin-void-restock"
                  checked={restockStock}
                  onChange={(e) => setRestockStock(e.target.checked)}
                  style={{ width: '16px', height: '16px', accentColor: '#1b4332', cursor: 'pointer' }}
                />
                <label
                  htmlFor="admin-void-restock"
                  style={{ fontSize: '12.5px', fontWeight: 600, color: '#374151', cursor: 'pointer', userSelect: 'none' }}
                >
                  Kembalikan bahan baku ke stok (Restock)
                </label>
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: '8px',
                  marginTop: '6px',
                }}
              >
                <button
                  type="button"
                  disabled={isVoiding}
                  onClick={() => setVoidingOrder(null)}
                  style={{
                    padding: '8px 16px',
                    background: '#f4f4f0',
                    border: '1px solid #dcdfd5',
                    borderRadius: '7px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    color: '#4b5563',
                    cursor: 'pointer',
                  }}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isVoiding}
                  style={{
                    padding: '8px 18px',
                    background: '#dc2626',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '7px',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {isVoiding ? 'Memproses...' : 'Setujui & Void'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 8. QUICK DETAILS POPOVER FOR MULTI-ITEM ORDERS */}
      {popover && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99990,
            background: 'transparent',
          }}
          onClick={() => setPopover(null)}
        >
          <div
            style={{
              position: 'fixed',
              top: Math.min(popover.rect.top + 6, typeof window !== 'undefined' ? window.innerHeight - 340 : 400),
              left: Math.max(16, Math.min(popover.rect.left - 30, typeof window !== 'undefined' ? window.innerWidth - 350 : 400)),
              width: '330px',
              background: '#ffffff',
              borderRadius: '12px',
              border: '1px solid #e2e4dc',
              boxShadow: '0 16px 36px rgba(0,0,0,0.18)',
              padding: '14px 16px',
              zIndex: 99991,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottom: '1px solid #f0f0eb',
                paddingBottom: '8px',
                marginBottom: '10px',
              }}
            >
              <div>
                <strong style={{ fontSize: '13px', color: '#1c2826', display: 'block' }}>
                  Rincian Menu ({popover.items.length} Item)
                </strong>
                <span style={{ fontSize: '10.5px', color: '#71717a', fontFamily: 'monospace' }}>
                  Pesanan #{popover.orderNumber}
                </span>
              </div>
              <button
                onClick={() => setPopover(null)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  color: '#888',
                  padding: '4px',
                  display: 'flex',
                  alignItems: 'center',
                  borderRadius: '4px',
                }}
                title="Tutup rincian menu"
              >
                <X size={15} />
              </button>
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                maxHeight: '210px',
                overflowY: 'auto',
                paddingRight: '4px',
              }}
            >
              {popover.items.map((it, idx) => (
                <div
                  key={idx}
                  style={{
                    fontSize: '12px',
                    borderBottom: idx === popover.items.length - 1 ? 'none' : '1px dashed #f0f0eb',
                    paddingBottom: idx === popover.items.length - 1 ? '0' : '6px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <span style={{ fontWeight: 600, color: '#1c2826', flex: 1 }}>
                      {it.qty}x {it.name}
                    </span>
                    <span style={{ fontWeight: 700, color: '#1c2826', whiteSpace: 'nowrap' }}>
                      Rp {it.subtotal.toLocaleString('id-ID')}
                    </span>
                  </div>
                  {it.modifiers && (
                    <div style={{ fontSize: '11px', color: '#57695b', marginTop: '2px' }}>
                      + {it.modifiers}
                    </div>
                  )}
                  {it.notes && (
                    <div style={{ fontSize: '10.5px', color: '#71717a', fontStyle: 'italic', marginTop: '1px' }}>
                      Catatan: {it.notes}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div
              style={{
                marginTop: '10px',
                paddingTop: '8px',
                borderTop: '1px solid #f0f0eb',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: '11.5px',
              }}
            >
              <span style={{ color: '#71717a' }}>Total {popover.totalQty} Pesanan</span>
              <span style={{ fontWeight: 800, color: '#1c2826', fontSize: '12.5px' }}>
                Rp {popover.totalAmount.toLocaleString('id-ID')}
              </span>
            </div>

            {popover.order && (
              <button
                onClick={() => {
                  setSelectedOrder(popover.order);
                  setPopover(null);
                }}
                style={{
                  marginTop: '10px',
                  width: '100%',
                  padding: '7px 12px',
                  background: '#57695b',
                  color: '#ffffff',
                  borderRadius: '7px',
                  border: 'none',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  transition: 'background 0.15s ease',
                }}
              >
                <Eye size={13} />
                Buka Detail Struk &amp; Bayar
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
