'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Product, DiningTable, Customer, CartItem, CartCustomization, Order, HeldOrder, HeldOrderPrintResult } from '@/types';
import { api, isAndroidApkRuntime } from '@/lib/api';
import {
  buildCheckerEscPos,
  buildCustomerReceiptEscPos,
  getApkCashierPrinterConfig,
  hasApkCashierBluetoothPrinter,
  printEscPosViaApkBluetooth,
  printEscPosViaApkTcp,
} from '@/lib/rawbt';
import { useSocket } from '@/context/SocketContext';
import { useShift } from '@/context/ShiftContext';
import { useCart } from '@/context/CartContext';
import { useOfflineSync } from '@/context/OfflineSyncContext';
import { playPrintFailureBeep } from '@/lib/printAlerts';
import {
  saveOfflineOrder,
  cacheCatalogData,
  getCachedCatalogData,
  markOfflineOrderPrintedLocally,
  isNetworkOrServerDownError,
} from '@/lib/offlineQueue';
import { PosHeader } from './PosHeader';
import { ProductCard } from './ProductCard';
import { ProductCustomizationModal } from './ProductCustomizationModal';
import { CartSidebar } from './CartSidebar';
import { CustomerModal } from './CustomerModal';
import { PaymentModal } from './PaymentModal';
import { ReceiptModal } from './ReceiptModal';
import { OpenShiftModal, ShiftRecapModal, CashMovementModal, CloseShiftModal, DepositRequestModal } from './ShiftModals';
import { OrderHistoryModal } from './OrderHistoryModal';
import { PrinterStatusModal } from './PrinterStatusModal';
import { MenuMatrixModal } from './MenuMatrixModal';
import { HeldOrdersModal } from './HeldOrdersModal';
import { Icon } from '@/components/common/Icons';
import { rupiah } from '@/lib/utils';

interface PosScreenProps {
  onSwitchToAdmin?: () => void;
}

/** Maps POS product category labels (exact or keyword) to domain-specific icons. */
function getCategoryIconName(category: string): string {
  const key = category.trim().toLowerCase();
  if (key === 'semua' || key === 'all') return 'grid';
  if (key === 'favorit' || key === 'favorite') return 'star';
  if (key.includes('non-kopi') || key.includes('non coffee') || key.includes('non-coffee')) return 'cupSoda';
  if (key.includes('cold') || key.includes('ice') || key.startsWith('es ')) return 'snowflake';
  if (key.includes('hot') || key.includes('kopi') || key.includes('coffee') || key.includes('espresso')) return 'coffee';
  if (key.includes('matcha')) return 'sprout';
  if (key.includes('tea') || key.includes('teh')) return 'leaf';
  if (key.includes('milk') || key.includes('susu') || key.includes('choco') || key.includes('coklat')) return 'milk';
  if (key.includes('refresh') || key.includes('mojito') || key.includes('mocktail') || key.includes('juice') || key.includes('jus')) return 'citrus';
  if (key.includes('main') || key.includes('makan') || key.includes('food') || key.includes('rice') || key.includes('nasi')) return 'utensils';
  if (key.includes('dessert') || key.includes('cake') || key.includes('pastry')) return 'cakeSlice';
  if (key.includes('snack') || key.includes('camil')) return 'cookie';
  if (key.includes('add-on') || key.includes('addon') || key.includes('extra') || key.includes('topping')) return 'circlePlus';
  if (key.includes('drink') || key.includes('minum')) return 'cupSoda';
  return 'grid';
}

export function PosScreen({ onSwitchToAdmin }: PosScreenProps = {}) {
  const { shift, hasActiveShift, isLoading: shiftLoading, refreshShift } = useShift();
  const { isOnline, refreshPendingCount } = useOfflineSync();
  const { socket } = useSocket();

  // State: Data from Backend
  const [products, setProducts] = useState<Product[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [printerOnline, setPrinterOnline] = useState(true);

  // State: Filters
  const [activeCategory, setActiveCategory] = useState<string>('Semua');
  const [searchQuery, setSearchQuery] = useState('');

  // State: Cart from CartContext (Persistent across App Router navigation)
  const {
    cart,
    setCart,
    orderType,
    setOrderType,
    selectedTable,
    setSelectedTable,
    customer,
    setCustomer,
    orderNote,
    setOrderNote,
    takeawayName,
    setTakeawayName,
    discountAmount,
    setDiscountAmount,
    promoId,
    setPromoId,
    promoCode,
    setPromoCode,
    referralCode,
    setReferralCode,
    referrerName,
    setReferrerName,
    promoError,
    setPromoError,
    promoSuccess,
    setPromoSuccess,
    claimedDownPayment,
    setClaimedDownPayment,
    effectiveDownPayment,
    reservationId,
    setReservationId,
    activeHeldOrderId,
    heldCustomerName,
    heldOrders,
    isLoadingHeldOrders,
    refreshHeldOrders,
    updateHeldOrders,
    subtotal,
    redeemPoints,
    pointsDiscountAmount,
    taxRate,
    taxAmount,
    serviceChargeRate,
    serviceChargeAmount,
    roundingAmount,
    grandTotal,
    handleQuickAdd: cartQuickAdd,
    handleCustomizationConfirm: cartCustomizationConfirm,
    handleUpdateQuantity: cartUpdateQuantity,
    handleRemoveItem: cartRemoveItem,
    handleClearCart: cartClearCart,
    handleHoldOrder: cartHoldOrder,
    handlePrintHeldOrder: cartPrintHeldOrder,
    handleRecallHeldOrder: cartRecallHeldOrder,
    handleDeleteHeldOrder: cartDeleteHeldOrder,
    handleSetManualTable: cartSetManualTable,
  } = useCart();

  // State: Modals
  const [customizingProductId, setCustomizingProductId] = useState<string | null>(null);
  const customizingProduct = products.find((product) => product.id === customizingProductId);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [receiptData, setReceiptData] = useState<any | null>(null);
  const [receiptCheckerOnly, setReceiptCheckerOnly] = useState(false);
  const [receiptAutoPrint, setReceiptAutoPrint] = useState(false);
  const [activeShiftModal, setActiveShiftModal] = useState<'open' | 'recap' | 'cash' | 'deposit' | 'close' | null>(null);
  const [orderHistoryOpen, setOrderHistoryOpen] = useState(false);
  const [printerStatusOpen, setPrinterStatusOpen] = useState(false);
  const [menuMatrixOpen, setMenuMatrixOpen] = useState(false);
  const [heldOrdersModalOpen, setHeldOrdersModalOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(true);
  const [splitBillOpen, setSplitBillOpen] = useState(false);
  const [splitCount, setSplitCount] = useState(2);
  const [tableWarningNonce, setTableWarningNonce] = useState(0);
  const [tableWarningIntent, setTableWarningIntent] = useState<'payment' | 'split'>('payment');
  const [ignoreStockEnabled, setIgnoreStockEnabled] = useState(false);
  const [stockOverrideToken, setStockOverrideToken] = useState<string | null>(null);
  const [ignoreStockStateReady, setIgnoreStockStateReady] = useState(false);

  useEffect(() => {
    try {
      const savedToken = localStorage.getItem('ruang_temu_stock_override_token');
      const isEnabled =
        localStorage.getItem('ruang_temu_ignore_stock_mode') === 'true' && Boolean(savedToken);
      setStockOverrideToken(isEnabled ? savedToken : null);
      setIgnoreStockEnabled(isEnabled);
      if (!isEnabled) {
        localStorage.setItem('ruang_temu_ignore_stock_mode', 'false');
        localStorage.removeItem('ruang_temu_stock_override_token');
      }
    } catch {
      setStockOverrideToken(null);
      setIgnoreStockEnabled(false);
    } finally {
      setIgnoreStockStateReady(true);
    }
  }, []);

  const toPosProduct = useCallback((product: Product) => {
    if (!ignoreStockEnabled || product.is_force_sold_out) return product;
    return {
      ...product,
      is_auto_sold_out: false,
      is_base_auto_sold_out: false,
      variants: product.variants?.map((variant) => ({ ...variant, is_auto_sold_out: false })),
    };
  }, [ignoreStockEnabled]);

  const triggerTableWarning = (intent: 'payment' | 'split' = 'payment') => {
    if (orderType !== 'DINE_IN') return;
    setIsCartOpen(true);
    setTableWarningIntent(intent);
    setTableWarningNonce((n) => n + 1);
    setTimeout(() => {
      const el = document.getElementById('pos-table-number-input') as HTMLInputElement | null;
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.focus();
    }, 30);
    showToast('Mohon isi nomor meja terlebih dahulu');
  };


  // Toast Notification
  const [toastMessage, setToastMessage] = useState('');
  const [categoryNames, setCategoryNames] = useState<string[]>([]);
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 2500);
  };

  const requireStockOverrideReauthorization = useCallback(() => {
    setIgnoreStockEnabled(false);
    setStockOverrideToken(null);
    setPaymentModalOpen(false);
    try {
      localStorage.setItem('ruang_temu_ignore_stock_mode', 'false');
      localStorage.removeItem('ruang_temu_stock_override_token');
    } catch {}
    setToastMessage('Otorisasi Abaikan Stok perlu diperbarui. Aktifkan kembali dan minta persetujuan Owner sebelum membuat QRIS.');
    setTimeout(() => setToastMessage(''), 5000);
  }, []);

  const validateOrderDetails = (intent: 'payment' | 'split' = 'payment') => {
    if (orderType === 'TAKEAWAY') {
      if (takeawayName.trim()) return true;
      setIsCartOpen(true);
      setTimeout(() => document.getElementById('pos-takeaway-name-input')?.focus(), 30);
      showToast('Nama pesanan Takeaway wajib diisi');
      return false;
    }
    if (!selectedTable?.number?.trim()) {
      triggerTableWarning(intent);
      return false;
    }
    return true;
  };

  const searchInputRef = useRef<HTMLInputElement>(null);
  const catalogRequest = useRef(0);
  const catalogLoaded = useRef(false);
  const checkoutIdempotencyRef = useRef<string | null>(null);

  // Fetch initial products, tables, and pending QR count (dengan caching offline IndexedDB)
  const loadData = useCallback(async (background = false) => {
    const silentRefresh = background && catalogLoaded.current;
    const requestId = ++catalogRequest.current;
    try {
      if (!silentRefresh) setLoadingData(true);
      const [prodRes, tableRes, catRes] = await Promise.all([
        api.products.getAll(),
        api.tables.getAll(),
        api.products.getCategories().catch(() => ({ success: false, data: [] })),
      ]);

      if (requestId !== catalogRequest.current) return;
      const cacheWrites: Promise<void>[] = [];
      if (prodRes.success && prodRes.data) {
        setProducts(prodRes.data);
        catalogLoaded.current = true;
        cacheWrites.push(cacheCatalogData('products', prodRes.data));
      }
      if (tableRes.success && tableRes.data) {
        setTables(tableRes.data);
        cacheWrites.push(cacheCatalogData('tables', tableRes.data));
      }
      if (catRes.success && Array.isArray(catRes.data) && catRes.data.length > 0) {
        const names = catRes.data.map((c: any) => c.name).filter(Boolean);
        setCategoryNames(names);
        cacheWrites.push(cacheCatalogData('categories', names));
      }
      await Promise.allSettled(cacheWrites);
    } catch (err) {
      if (requestId !== catalogRequest.current || silentRefresh) return;
      console.warn('Error loading master data, fallback to IndexedDB cache:', err);
      const [cachedProds, cachedTables, cachedCats] = await Promise.all([
        getCachedCatalogData<Product[]>('products'),
        getCachedCatalogData<DiningTable[]>('tables'),
        getCachedCatalogData<string[]>('categories'),
      ]);
      if (requestId !== catalogRequest.current) return;

      if (cachedCats && cachedCats.length > 0) {
        setCategoryNames(cachedCats);
      }

      if (cachedProds && cachedProds.length > 0) {
        setProducts(cachedProds);
        showToast('Mode Offline: Memuat menu dari memori lokal perangkat.');
      } else {
        showToast('Gagal memuat data dari server backend.');
      }

      if (cachedTables && cachedTables.length > 0) {
        setTables(cachedTables);
      }
    } finally {
      if (requestId === catalogRequest.current) setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleSyncDone = () => {
      void loadData(true);
      void refreshShift();
    };
    window.addEventListener('ruang-temu:sync-completed', handleSyncDone);
    return () => {
      window.removeEventListener('ruang-temu:sync-completed', handleSyncDone);
    };
  }, [loadData, refreshShift]);

  useEffect(() => {
    loadData();
    api.print
      .getStatus()
      .then((res) => {
        if (res?.success && res.data) {
          const d = res.data;
          const isOk =
            d.mode === 'CASHIER_ONLY' ||
            (d.pendingOrFailedCount === 0 && (d.mode !== 'RELAY_AGENT' || d.agentOnline));
          setPrinterOnline(Boolean(isOk));
        }
      })
      .catch(() => {});
  }, [loadData]);

  // WebSocket real-time updates
  useEffect(() => {
    if (!socket) return;

    const refreshCatalog = () => { void loadData(true); };

    const handleTableChange = (data: { tableId: string; tableNumber: string; status: any }) => {
      setTables((prev) =>
        prev.map((t) => (t.id === data.tableId ? { ...t, status: data.status } : t))
      );
    };

    const handlePrinterError = (failure?: { station?: string; errorMessage?: string; ip?: string; port?: number }) => {
      setPrinterOnline(false);
      playPrintFailureBeep();
      const stationLabel =
        failure?.station === 'BAR' ? 'Bar' :
        failure?.station === 'KITCHEN' ? 'Dapur' :
        failure?.station === 'CASHIER' ? 'Kasir' :
        'printer';
      const detail = failure?.errorMessage ? `: ${failure.errorMessage}` : ' tidak merespons.';
      showToast(`Cetak ${stationLabel} gagal${detail}`);
    };

    const handleAgentStatus = (data: { online: boolean }) => {
      setPrinterOnline(Boolean(data?.online));
    };

    socket.on('table:status_change', handleTableChange);
    socket.on('printer:error', handlePrinterError);
    socket.on('printer:offline', handlePrinterError);
    socket.on('printer:agent_status', handleAgentStatus);
    socket.on('catalog:products_changed', refreshCatalog);
    socket.on('connect', refreshCatalog);

    return () => {
      socket.off('table:status_change', handleTableChange);
      socket.off('printer:error', handlePrinterError);
      socket.off('printer:offline', handlePrinterError);
      socket.off('printer:agent_status', handleAgentStatus);
      socket.off('catalog:products_changed', refreshCatalog);
      socket.off('connect', refreshCatalog);
    };
  }, [socket, loadData]);

  // Keyboard Shortcuts (F2: search, F4: pay, Escape: close)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'F4') {
        if (cart.length > 0 && !paymentModalOpen) {
          e.preventDefault();
          setIsCartOpen(true);
          if (orderType === 'TAKEAWAY' && !takeawayName.trim()) {
            setTimeout(() => document.getElementById('pos-takeaway-name-input')?.focus(), 30);
            showToast('Nama pesanan Takeaway wajib diisi');
          } else if (orderType === 'DINE_IN' && !selectedTable?.number?.trim()) {
            triggerTableWarning('payment');
          } else setPaymentModalOpen(true);
        }
      } else if (e.key === 'Escape') {
        setCustomizingProductId(null);
        setCustomerModalOpen(false);
        setPaymentModalOpen(false);
        setReceiptData(null);
        setActiveShiftModal(null);
        setOrderHistoryOpen(false);
        setPrinterStatusOpen(false);
        setMenuMatrixOpen(false);
        setHeldOrdersModalOpen(false);
        setSplitBillOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [cart.length, paymentModalOpen, orderType, selectedTable, takeawayName]);

  // Auto-revalidate promo or referral code if cart items, subtotal, or buyer change
  useEffect(() => {
    if (subtotal === 0) return;

    let isMounted = true;
    if (promoCode) {
      api.promos
        .validate(promoCode, subtotal)
        .then((res) => {
          if (!isMounted) return;
          if (res.success && res.data) {
            setDiscountAmount(res.data.discountAmount);
            setPromoSuccess(`${res.data.name}: Potongan ${rupiah(res.data.discountAmount)}`);
            setPromoError('');
          } else {
            setDiscountAmount(0);
            setPromoCode('');
            setPromoSuccess('');
            setPromoError(res.message || 'Promo dibatalkan karena syarat minimum belanja tidak terpenuhi.');
          }
        })
        .catch((err) => {
          if (!isMounted) return;
          setDiscountAmount(0);
          setPromoCode('');
          setPromoSuccess('');
          setPromoError(err.message || 'Syarat kupon promo tidak lagi terpenuhi.');
        });
    } else if (referralCode) {
      api.referrals
        .validate({ code: referralCode, subtotal, customerId: customer?.id || null })
        .then((res) => {
          if (!isMounted) return;
          if (res.success && res.data) {
            setDiscountAmount(res.data.discountAmount);
            setReferrerName(res.data.referrerName || '');
            setPromoSuccess(
              `Referal ${res.data.referralCode} (${res.data.referrerName}): Hemat ${rupiah(res.data.discountAmount)} · +${res.data.estimatedReferrerPoints} pts untuk referrer`
            );
            setPromoError('');
          } else {
            setDiscountAmount(0);
            setReferralCode('');
            setReferrerName('');
            setPromoSuccess('');
            setPromoError(res.message || 'Syarat kode referal tidak terpenuhi.');
          }
        })
        .catch((err) => {
          if (!isMounted) return;
          setDiscountAmount(0);
          setReferralCode('');
          setReferrerName('');
          setPromoSuccess('');
          setPromoError(err.message || 'Syarat kode referal tidak terpenuhi.');
        });
    }

    return () => {
      isMounted = false;
    };
  }, [subtotal, promoCode, referralCode, customer?.id]);

  // Cart handlers delegating to CartContext
  const handleQuickAdd = (product: Product) => {
    if (cartQuickAdd(product, (selected) => setCustomizingProductId(selected.id))) {
      showToast(`${product.name} ditambahkan ke pesanan.`);
    }
  };

  const handleCustomizationConfirm = (
    product: Product,
    quantity: number,
    customization: CartCustomization
  ) => {
    cartCustomizationConfirm(product, quantity, customization);
    showToast(`${product.name} ditambahkan ke pesanan.`);
  };

  const handleUpdateQuantity = (index: number, newQty: number) => {
    cartUpdateQuantity(index, newQty);
  };

  const handleRemoveItem = (index: number) => {
    cartRemoveItem(index);
  };

  const handleClearCart = () => {
    checkoutIdempotencyRef.current = null;
    cartClearCart();
    showToast('Keranjang belanja dikosongkan.');
  };

  const handleHeldPrintFeedback = (res?: HeldOrderPrintResult) => {
    if (res?.success && !res.alreadyPrinted && res.data?.mode === 'CASHIER_ONLY' && res.data?.printableTicket) {
      setReceiptCheckerOnly(true);
      setReceiptData(res.data.printableTicket);
    }
  };

  // Tahan Pesanan (Park Order to Database) + opsional langsung cetak ke Bar & Dapur
  const handleHoldOrder = async (holdMeta?: {
    customerName?: string;
    orderNote?: string;
    printToStations?: boolean;
  }) => {
    const res = await cartHoldOrder(holdMeta);
    showToast(res.message);
    if (res.printResult) {
      handleHeldPrintFeedback(res.printResult);
    }
    return { success: res.success, message: res.message };
  };

  // Cetak Checker Bar & Dapur untuk Pesanan Ditahan (Hanya item tambahan / belum tercetak)
  const handlePrintHeldOrderCheckers = async (id: string) => {
    const res = await cartPrintHeldOrder(id);
    showToast(res.message);
    handleHeldPrintFeedback(res);
    return res;
  };

  // Muat Pesanan Tahanan (Recall Held Order)
  const handleRecallHeldOrder = (heldOrder: HeldOrder) => {
    const ok = cartRecallHeldOrder(heldOrder, true, products);
    if (ok) {
      setIsCartOpen(true);
      setHeldOrdersModalOpen(false);
      showToast(`Pesanan ${heldOrder.holdCode || '#' + heldOrder.id.slice(0, 8)} dimuat ke kasir.`);
    }
  };

  // Hapus Pesanan Tahanan (Memerlukan PIN Otorisasi Owner)
  const handleDeleteHeldOrder = async (id: string, managerPin: string) => {
    const res = await cartDeleteHeldOrder(id, managerPin);
    if (res?.success) {
      showToast(res.message || 'Pesanan ditahan dihapus.');
    }
    return res;
  };

  // Input Manual Nomor Meja (Hanya Angka)
  const handleSetManualTable = (tableNumber: string) => {
    cartSetManualTable(tableNumber, tables);
  };

  const handleSetOrderType = (type: 'DINE_IN' | 'TAKEAWAY') => {
    setOrderType(type);
    if (type === 'TAKEAWAY') handleSetManualTable('');
  };

  // Clear table handler
  const handleClearTable = async (tableId: string) => {
    try {
      const res = await api.tables.clear(tableId);
      if (res.success) {
        setTables((prev) =>
          prev.map((t) => (t.id === tableId ? { ...t, status: 'AVAILABLE', occupied_at: null } : t))
        );
        showToast(res.message);
      }
    } catch (err: any) {
      showToast(err.message || 'Gagal mengosongkan meja.');
    }
  };

  // Promo or Referral code validation
  const handleValidatePromo = async (code: string) => {
    setPromoError('');
    setPromoSuccess('');
    try {
      const res = await api.promos.validate(code, subtotal);
      if (res.success && res.data) {
        setReferralCode('');
        setReferrerName('');
        setDiscountAmount(res.data.discountAmount);
        setPromoId(res.data.id || null);
        setPromoCode(res.data.code);
        setPromoSuccess(`${res.data.name} diterapkan: Potongan ${rupiah(res.data.discountAmount)}`);
        return;
      }
    } catch (promoErr: any) {
      if (promoErr?.statusCode !== 404) {
        setPromoId(null);
        setPromoCode('');
        setReferralCode('');
        setReferrerName('');
        setDiscountAmount(0);
        setPromoError(promoErr.message || 'Kode promo tidak valid.');
        return;
      }
    }

    // Fallback: Check if entered code is a customer referral code
    try {
      const refRes = await api.referrals.validate({
        code,
        subtotal,
        customerId: customer?.id || null,
      });
      if (refRes.success && refRes.data) {
        setPromoId(null);
        setPromoCode('');
        setDiscountAmount(refRes.data.discountAmount);
        setReferralCode(refRes.data.referralCode);
        setReferrerName(refRes.data.referrerName || '');
        setPromoSuccess(
          `Referal ${refRes.data.referralCode} (${refRes.data.referrerName}): Hemat ${rupiah(refRes.data.discountAmount)} · +${refRes.data.estimatedReferrerPoints} pts untuk referrer`
        );
      } else {
        setPromoId(null);
        setPromoCode('');
        setReferralCode('');
        setReferrerName('');
        setDiscountAmount(0);
        setPromoError(refRes.message || 'Kode promo atau referal tidak valid.');
      }
    } catch (refErr: any) {
      setPromoId(null);
      setPromoCode('');
      setReferralCode('');
      setReferrerName('');
      setDiscountAmount(0);
      setPromoError(refErr.message || 'Kode promo atau referal tidak valid.');
    }
  };

  // Direct Checkout Execution (Online dengan Failover Otomatis ke IndexedDB Offline Queue)
  const handleProcessPayment = async (paymentData: any) => {
    if (!validateOrderDetails('payment')) {
      setPaymentModalOpen(false);
      return;
    }
    if (!hasActiveShift || !shift) {
      setActiveShiftModal('open');
      throw new Error('Sif kasir belum dibuka. Silakan masukkan modal awal kasir.');
    }

    if (!checkoutIdempotencyRef.current) {
      checkoutIdempotencyRef.current = `POS-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
    }
    const checkoutIdempotencyId = checkoutIdempotencyRef.current;
    let localCashierAutoPrint = true;
    try {
      const cachedSettings = localStorage.getItem('ruang_temu_store_settings_cache');
      if (cachedSettings) localCashierAutoPrint = JSON.parse(cachedSettings).auto_print_receipt !== false;
    } catch {}
    const hasLocalApkCashierPrinter =
      localCashierAutoPrint && isAndroidApkRuntime() &&
      (Boolean(getApkCashierPrinterConfig()) || hasApkCashierBluetoothPrinter());
    const payload = {
      clientOfflineId: checkoutIdempotencyId,
      suppressCashierPrint: hasLocalApkCashierPrinter,
      shiftId: shift.id,
      tableId: orderType === 'DINE_IN' ? selectedTable?.id || null : null,
      tableNumberFallback: orderType === 'DINE_IN' ? selectedTable?.number || null : null,
      orderType,
      customerId: customer?.id || null,
      reservationId: reservationId || null,
      items: cart.map((item) => ({
        productId: item.product.id,
        variantId: item.customization?.variantId || null,
        variantName: item.customization?.variantName || undefined,
        quantity: item.quantity,
        notes: item.customization?.notes || undefined,
        modifiers: item.customization?.selectedOptions || undefined,
        unitPriceAdjustment: item.customization?.unitPriceAdjustment || 0,
      })),
      ignoreStock: ignoreStockEnabled,
      stockOverrideToken: ignoreStockEnabled ? stockOverrideToken || undefined : undefined,
      payments: paymentData.payments,
      paymentMethod: paymentData.paymentMethod,
      cashReceived: paymentData.cashReceived,
      cashChange: paymentData.cashChange,
      referenceNumber: paymentData.referenceNumber,
      promoId: promoId || null,
      promoCode: promoCode || null,
      referralCode: referralCode || null,
      discountAmount,
      redeemPoints,
      claimedDownPayment: effectiveDownPayment,
      heldOrderId: activeHeldOrderId || null,
      notes: orderNote.trim() || (orderType === 'TAKEAWAY' && takeawayName ? `Takeaway: ${takeawayName}` : undefined),
    };

    // Fungsi pembantu jika checkout harus dialihkan ke antrean offline kasir
    const executeOfflineFallback = async () => {
      const offlineReceipt = {
        orderNumber: `RT-OFF-${Date.now().toString().slice(-6)}`,
        orderType,
        tableNumber: orderType === 'DINE_IN' ? selectedTable?.number || null : null,
        cashierName: shift?.cashier_name || 'Kasir',
        customerName: customer?.name || (orderType === 'TAKEAWAY' ? takeawayName || heldCustomerName : heldCustomerName || undefined),
        createdAt: new Date().toISOString(),
        items: cart.map((item) => ({
          productName: item.customization?.variantName
            ? `${item.product.name} (${item.customization.variantName})`
            : item.product.name,
          quantity: item.quantity,
          unitPrice: item.customization
            ? (item.customization.variantPrice ?? item.product.price) + (item.customization.unitPriceAdjustment || 0)
            : item.product.price,
          subtotal: item.itemSubtotal,
          printTarget: item.product.print_target,
          notes: item.customization?.notes || item.customization?.selectedOptions?.join(', '),
        })),
        subtotal,
        discountAmount: discountAmount + pointsDiscountAmount,
        taxRate,
        taxAmount,
        serviceChargeRate,
        serviceChargeAmount,
        roundingAmount,
        claimedDownPayment: effectiveDownPayment,
        totalAmount: grandTotal,
        paymentMethod: paymentData.paymentMethod,
        cashReceived: paymentData.cashReceived,
        cashChange: paymentData.cashChange,
        payments: paymentData.payments,
        isOffline: true,
        notes: orderNote.trim() || (orderType === 'TAKEAWAY' && takeawayName ? `Takeaway: ${takeawayName}` : undefined),
      };

      const saved = await saveOfflineOrder(payload, offlineReceipt, checkoutIdempotencyId);
      await refreshPendingCount();

      setReceiptCheckerOnly(false);
      setReceiptAutoPrint(true);
      setReceiptData(saved.receiptData);
      checkoutIdempotencyRef.current = null;
      handleClearCart();
      setPaymentModalOpen(false);
      showToast(`⚡ Mode Offline: Transaksi #${saved.orderNumber} disimpan di kasir. Struk siap dicetak!`);

      // Jika berjalan di APK Android, tetap cetak langsung ke printer WiFi/LAN lokal (kasir, bar, dapur) tanpa VPS!
      if (isAndroidApkRuntime()) {
        void (async () => {
          try {
            let cachedSettings: any = null;
            try {
              const raw = localStorage.getItem('ruang_temu_store_settings_cache');
              if (raw) cachedSettings = JSON.parse(raw);
            } catch {}

            const paperSize = cachedSettings?.paper_size;
            const mode = cachedSettings?.printer_dispatch_mode || 'RELAY_AGENT';
            const printJobs: Promise<{ station: string; success: boolean; error?: string }>[] = [];

            const cashierPrinter = getApkCashierPrinterConfig();
            const cashierBluetooth = hasApkCashierBluetoothPrinter();
            if ((cashierPrinter || cashierBluetooth) && cachedSettings?.auto_print_receipt !== false) {
              const cashierEscPos = buildCustomerReceiptEscPos(saved.receiptData, cachedSettings);
              const cashierPrint = cashierBluetooth
                ? printEscPosViaApkBluetooth(cashierEscPos)
                : printEscPosViaApkTcp(cashierPrinter!.ip, cashierPrinter!.port, cashierEscPos);
              printJobs.push(cashierPrint.then((r) => ({ station: 'KASIR', ...r })));
            }

            const hasBar = offlineReceipt.items.some((i) => i.printTarget === 'BAR_PRINTER');
            const hasKitchen = offlineReceipt.items.some((i) => i.printTarget === 'KITCHEN_PRINTER');
            let stationCheckerCount = 0;

            if (mode !== 'CASHIER_ONLY') {
              if (hasBar && cachedSettings?.auto_print_bar !== false && cachedSettings?.bar_printer_ip) {
                stationCheckerCount++;
                printJobs.push(
                  printEscPosViaApkTcp(
                    cachedSettings.bar_printer_ip,
                    Number(cachedSettings.bar_printer_port) || 9100,
                    buildCheckerEscPos(saved.receiptData, 'BAR', paperSize)
                  ).then((r) => ({ station: 'BAR', ...r }))
                );
              }
              if (hasKitchen && cachedSettings?.auto_print_kitchen !== false && cachedSettings?.kitchen_printer_ip) {
                stationCheckerCount++;
                printJobs.push(
                  printEscPosViaApkTcp(
                    cachedSettings.kitchen_printer_ip,
                    Number(cachedSettings.kitchen_printer_port) || 9100,
                    buildCheckerEscPos(saved.receiptData, 'KITCHEN', paperSize)
                  ).then((r) => ({ station: 'DAPUR', ...r }))
                );
              }
            }

            if (printJobs.length === 0) return;
            const results = await Promise.all(printJobs);
            const checkerSuccessCount = results.filter(
              (r) => (r.station === 'BAR' || r.station === 'DAPUR') && r.success
            ).length;

            if (stationCheckerCount > 0 && checkerSuccessCount === stationCheckerCount) {
              await markOfflineOrderPrintedLocally(saved.id);
              showToast('Struk & checker Bar/Dapur tercetak langsung via jaringan lokal.');
            } else {
              const failedStations = results.filter((r) => !r.success).map((r) => r.station);
              if (failedStations.length > 0) {
                showToast(
                  `Printer (${failedStations.join(', ')}) belum terjangkau. Periksa koneksi printer dan pengaturan APK.`
                );
              }
            }
            if (results.length > 0 && results.every((result) => result.success)) {
              setReceiptData(null);
              setReceiptAutoPrint(false);
            }
          } catch {}
        })();
      }
    };

    // Jika perangkat mendeteksi sedang offline, langsung simpan ke IndexedDB
    if (!isOnline) {
      await executeOfflineFallback();
      return;
    }

    try {
      const res = await api.orders.checkoutDirect(payload);

      if (res.success && res.data) {
        const createdOrder = res.data.order;
        checkoutIdempotencyRef.current = null;
        setReceiptCheckerOnly(false);
        setReceiptAutoPrint(true);
        setReceiptData({
          orderId: createdOrder.id,
          orderNumber: createdOrder.order_number,
          orderType: createdOrder.order_type,
          tableNumber: orderType === 'DINE_IN' ? selectedTable?.number || null : null,
          cashierName: shift.cashier_name || 'Kasir',
          customerName: customer?.name || (orderType === 'TAKEAWAY' ? takeawayName || heldCustomerName : heldCustomerName || undefined),
          createdAt: createdOrder.created_at,
          items: cart.map((item) => ({
            productName: item.customization?.variantName
              ? `${item.product.name} (${item.customization.variantName})`
              : item.product.name,
            quantity: item.quantity,
            unitPrice: item.customization
              ? (item.customization.variantPrice ?? item.product.price) + (item.customization.unitPriceAdjustment || 0)
              : item.product.price,
            subtotal: item.itemSubtotal,
            printTarget: item.product.print_target,
            notes: item.customization?.notes || item.customization?.selectedOptions?.join(', '),
          })),
          subtotal: Number(createdOrder.subtotal ?? subtotal),
          discountAmount: Number(createdOrder.discount_amount ?? discountAmount),
          referralCodeUsed: createdOrder.referral_code_used || referralCode || null,
          taxRate: Number(createdOrder.tax_rate ?? taxRate),
          taxAmount: Number(createdOrder.tax_amount ?? taxAmount),
          serviceChargeRate: Number(createdOrder.service_charge_rate ?? serviceChargeRate),
          serviceChargeAmount: Number(createdOrder.service_charge_amount ?? serviceChargeAmount),
          roundingAmount: Number(createdOrder.rounding_amount ?? roundingAmount),
          claimedDownPayment: Number(createdOrder.claimed_down_payment ?? effectiveDownPayment),
          totalAmount: Number(createdOrder.total_amount ?? grandTotal),
          paymentMethod: paymentData.paymentMethod,
          cashReceived: paymentData.cashReceived,
          cashChange: paymentData.cashChange,
          payments: paymentData.payments,
          isOffline: false,
          notes: createdOrder.notes || orderNote.trim() || (orderType === 'TAKEAWAY' && takeawayName ? `Takeaway: ${takeawayName}` : undefined),
        });

        // Clear cart & refresh held orders
        handleClearCart();
        setPaymentModalOpen(false);
        showToast('Transaksi Berhasil! Tiket otomatis dikirim ke stasiun cetak.');
        void Promise.allSettled([loadData(), refreshShift(), refreshHeldOrders()]);
      } else {
        throw new Error(res.message || 'Gagal menyelesaikan checkout.');
      }
    } catch (err: any) {
      // Deteksi kegagalan jaringan (Wi-Fi putus / timeout / server offline)
      const isNetworkIssue = !isOnline || isNetworkOrServerDownError(err);

      if (isNetworkIssue) {
        console.warn('[POS] Jaringan terputus saat checkout, menyimpan transaksi ke antrean offline...');
        await executeOfflineFallback();
      } else {
        throw err;
      }
    }
  };

  // Reprint Receipt from Order History
  const handleReprintReceipt = (order: Order) => {
    const payment = order.payments?.[0];
    // Close the history layer first so it cannot cover the receipt preview modal.
    setOrderHistoryOpen(false);
    setReceiptCheckerOnly(false);
    setReceiptAutoPrint(false);
    setReceiptData({
      orderId: order.id,
      orderNumber: order.order_number,
      orderType: order.order_type,
      tableNumber: order.table_number || null,
      cashierName: order.cashier_name || 'Kasir',
      customerName: order.customer_name || undefined,
      createdAt: order.created_at,
      items: (order.items || []).map((i) => ({
        productName: i.productName,
        quantity: i.quantity,
        unitPrice: Number(i.unitPrice),
        subtotal: Number(i.subtotal),
        printTarget: i.printTarget,
        notes: i.notes,
      })),
      subtotal: Number(order.subtotal),
      discountAmount: Number(order.discount_amount),
      referralCodeUsed: order.referral_code_used || null,
      taxRate: Number(order.tax_rate || 0),
      taxAmount: Number(order.tax_amount || 0),
      serviceChargeRate: Number(order.service_charge_rate || 0),
      serviceChargeAmount: Number(order.service_charge_amount || 0),
      roundingAmount: Number(order.rounding_amount || 0),
      claimedDownPayment: Number(order.claimed_down_payment),
      totalAmount: Number(order.total_amount),
      paymentMethod: payment?.method || 'CASH',
      cashReceived: payment?.cashReceived,
      cashChange: payment?.cashChange,
      payments: order.payments,
      notes: order.notes,
    });
  };

  // Toggle product favorite status
  const handleToggleFavorite = async (product: Product) => {
    const newStatus = !product.is_favorite;
    // Optimistic UI update
    setProducts((prev) =>
      prev.map((p) => (p.id === product.id ? { ...p, is_favorite: newStatus } : p))
    );
    showToast(newStatus ? `"${product.name}" ditandai favorit ⭐` : `"${product.name}" dihapus dari favorit`);

    try {
      await api.products.update(product.id, { is_favorite: newStatus });
    } catch {
      // Revert on error
      setProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, is_favorite: !newStatus } : p))
      );
      showToast('Gagal memperbarui status favorit.');
    }
  };

  // Filter products by category & search query
  const filteredProducts = products.filter((p) => {
    const matchesCategory =
      activeCategory === 'Semua'
        ? true
        : activeCategory === 'Favorit'
        ? Boolean(p.is_favorite)
        : p.category === activeCategory;
    const matchesSearch =
      !searchQuery.trim() ||
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.sku.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const dynamicCats = Array.from(
    new Set([
      ...(categoryNames.length > 0
        ? categoryNames
        : ['Kopi', 'Non-Kopi', 'Makanan', 'Camilan', 'Add-on']),
      ...products.map((p) => p.category).filter(Boolean),
    ])
  );
  const categories = ['Semua', 'Favorit', ...dynamicCats];

  return (
    <div className="new-pos">
      {/* Top Navbar */}
      <PosHeader
        ignoreStockEnabled={ignoreStockEnabled}
        ignoreStockReady={ignoreStockStateReady}
        onIgnoreStockChange={(enabled, authorizationToken) => {
          if (enabled && authorizationToken) {
            setStockOverrideToken(authorizationToken);
            localStorage.setItem('ruang_temu_stock_override_token', authorizationToken);
            setIgnoreStockEnabled(true);
            localStorage.setItem('ruang_temu_ignore_stock_mode', 'true');
          } else if (!enabled) {
            setIgnoreStockEnabled(false);
            localStorage.setItem('ruang_temu_ignore_stock_mode', 'false');
            setStockOverrideToken(null);
            localStorage.removeItem('ruang_temu_stock_override_token');
          } else {
            setIgnoreStockEnabled(false);
            localStorage.setItem('ruang_temu_ignore_stock_mode', 'false');
            setStockOverrideToken(null);
            localStorage.removeItem('ruang_temu_stock_override_token');
          }
        }}
        onOpenHistory={() => setOrderHistoryOpen(true)}
        onOpenPrinter={() => setPrinterStatusOpen(true)}
        onOpenMatrix={() => setMenuMatrixOpen(true)}
        onOpenShiftModal={(modal) => setActiveShiftModal(modal)}
        onOpenHeldOrders={() => {
          refreshHeldOrders();
          setHeldOrdersModalOpen(true);
        }}
        onSwitchToAdmin={onSwitchToAdmin}
        heldOrdersCount={heldOrders.length}
        printerOnline={printerOnline}
        isCartOpen={isCartOpen}
        onToggleCart={() => setIsCartOpen(!isCartOpen)}
        cartItemCount={cart.reduce((s, i) => s + i.quantity, 0)}
        cartGrandTotal={grandTotal}
      />

      {/* Main Layout: Products Catalog + Cart */}
      <main
        className={isCartOpen ? '' : 'cart-closed'}
        style={{
          gridTemplateColumns: isCartOpen ? 'minmax(0, 1fr) 410px' : '1fr',
          transition: 'grid-template-columns 0.25s ease',
        }}
      >
        {/* Catalog Section */}
        <section className="new-pos-products">
          <div className="pos-catalog-tools">
            {/* Search Input with F2 shortcut badge */}
            <div style={{ position: 'relative', flex: 1, minWidth: '260px' }}>
              <input
                ref={searchInputRef}
                id="pos-product-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari"
                style={{
                  width: '100%',
                  padding: '12px 40px 12px 40px',
                  borderRadius: '10px',
                  border: '1px solid #d1d1d1',
                  fontSize: '14px',
                  backgroundColor: '#ffffff',
                }}
              />
              <span
                style={{
                  position: 'absolute',
                  left: '14px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#777',
                }}
              >
                <Icon name="search" size={18} />
              </span>
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  style={{
                    position: 'absolute',
                    right: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    color: '#888',
                    cursor: 'pointer',
                  }}
                >
                  <Icon name="close" size={16} />
                </button>
              ) : (
                <span
                  style={{
                    position: 'absolute',
                    right: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    backgroundColor: '#eee',
                    padding: '2px 6px',
                    borderRadius: '4px',
                    fontSize: '11px',
                    fontWeight: 700,
                    color: '#666',
                  }}
                >
                  F2
                </span>
              )}
            </div>

            {/* Category Tabs */}
            <div className="pos-category-tabs">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={activeCategory === cat ? 'active' : ''}
                  onClick={() => setActiveCategory(cat)}
                >
                  <Icon name={getCategoryIconName(cat)} size={16} />
                  <span>{cat}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Product Grid */}
          <div className="new-product-grid" style={{ marginTop: '16px', alignItems: 'start' }}>
            {loadingData ? (
              <p style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '40px', color: '#888' }}>
                Memuat daftar menu RUANG TEMU...
              </p>
            ) : filteredProducts.length === 0 ? (
              <div
                style={{
                  gridColumn: '1 / -1',
                  textAlign: 'center',
                  padding: '50px 20px',
                  backgroundColor: '#ffffff',
                  borderRadius: '12px',
                  border: '1px dashed #d1d1d1',
                }}
              >
                <Icon name="coffee" size={36} className="text-[#888] mx-auto mb-2 opacity-50" />
                <b style={{ color: '#555', display: 'block' }}>Menu tidak ditemukan</b>
                <p style={{ color: '#888', fontSize: '13px', margin: '4px 0 0' }}>
                  Tidak ada menu dengan kategori "{activeCategory}" atau kata kunci "{searchQuery}".
                </p>
              </div>
            ) : (
              filteredProducts.map((p) => {
                const inCart = cart
                  .filter((item) => item.product.id === p.id)
                  .reduce((sum, item) => sum + item.quantity, 0);

                return (
                  <ProductCard
                    key={p.id}
                    product={toPosProduct(p)}
                    quantityInCart={inCart}
                    onSelect={handleQuickAdd}
                    onQuickAdd={handleQuickAdd}
                    onToggleFavorite={handleToggleFavorite}
                    ignoreStock={ignoreStockEnabled}
                  />
                );
              })
            )}
          </div>
        </section>

        {/* Right Cart Sidebar */}
        {isCartOpen && (
          <CartSidebar
            cart={cart}
            orderType={orderType}
            selectedTable={selectedTable}
            customer={customer}
            orderNote={orderNote}
            takeawayName={takeawayName}
            discountAmount={discountAmount}
            promoCode={promoCode}
            claimedDownPayment={claimedDownPayment}
            onUpdateQuantity={handleUpdateQuantity}
            onRemoveItem={handleRemoveItem}
            onClearCart={handleClearCart}
            onHoldOrder={handleHoldOrder}
            onSetOrderType={handleSetOrderType}
            onSetManualTable={handleSetManualTable}
            onOpenCustomerModal={() => setCustomerModalOpen(true)}
            onSetOrderNote={setOrderNote}
            onSetTakeawayName={setTakeawayName}
            tableWarningNonce={tableWarningNonce}
            tableWarningIntent={tableWarningIntent}
            onTriggerTableWarning={triggerTableWarning}
            onOpenPayment={() => {
              if (validateOrderDetails('payment')) setPaymentModalOpen(true);
            }}
            onOpenSplitBill={() => {
              if (validateOrderDetails('split')) setSplitBillOpen(true);
            }}
            onValidatePromo={handleValidatePromo}
            onClearPromo={() => {
              setPromoId(null);
              setPromoCode('');
              setReferralCode('');
              setReferrerName('');
              setDiscountAmount(0);
              setPromoSuccess('');
              setPromoError('');
            }}
            promoError={promoError}
            promoSuccess={promoSuccess}
            mobileOpen={mobileCartOpen}
            onCloseMobile={() => setMobileCartOpen(false)}
            onCloseCart={() => setIsCartOpen(false)}
          />
        )}
      </main>

      {/* Floating Open Cart Pill when Cart is Closed (Desktop) */}
      {!isCartOpen && (
        <button
          type="button"
          onClick={() => setIsCartOpen(true)}
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            zIndex: 60,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '12px 20px',
            backgroundColor: '#57695b',
            color: '#ffffff',
            border: 'none',
            borderRadius: '999px',
            boxShadow: '0 8px 24px rgba(87, 105, 91, 0.35)',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: '13.5px',
            transition: 'all 0.15s ease',
          }}
          title="Buka Panel Keranjang Pesanan (F4)"
        >
          <Icon name="bag" size={18} />
          <span>Buka Keranjang</span>
          {cart.length > 0 && (
            <span
              style={{
                backgroundColor: '#ffffff',
                color: '#57695b',
                padding: '2px 8px',
                borderRadius: '999px',
                fontSize: '12px',
                fontWeight: 800,
              }}
            >
              {cart.reduce((s, i) => s + i.quantity, 0)} item · {rupiah(grandTotal)}
            </span>
          )}
        </button>
      )}

      {/* Floating Bottom Cart Bar for Mobile View */}
      <button className="pos-mobile-cart-bar" onClick={() => setMobileCartOpen(true)}>
        <Icon name="shoppingBag" size={20} />
        <span>
          Lihat Pesanan · {cart.reduce((s, i) => s + i.quantity, 0)} item
        </span>
        <b>{rupiah(grandTotal)}</b>
      </button>

      {/* Toast Alert */}
      {toastMessage && (
        <div className="pos-warm-toast">
          <Icon name="circleCheck" size={20} />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* MODALS */}

      {/* Product Customization Modal */}
      {customizingProduct && (
        <ProductCustomizationModal
          key={customizingProduct.id}
          product={customizingProduct}
          ignoreStock={ignoreStockEnabled}
          onClose={() => setCustomizingProductId(null)}
          onConfirm={handleCustomizationConfirm}
        />
      )}

      {/* Customer CRM Modal */}
      {customerModalOpen && (
        <CustomerModal
          onSelectCustomer={(c) => {
            setCustomer(c);
            if (c) {
              showToast(`Pelanggan aktif: ${c.name} (${c.tier})`);
            }
          }}
          onClose={() => setCustomerModalOpen(false)}
        />
      )}

      {/* Payment Modal */}
      {paymentModalOpen && (
        <PaymentModal
          grandTotal={grandTotal}
          onClose={() => setPaymentModalOpen(false)}
          onProcessPayment={handleProcessPayment}
          ignoreStockEnabled={ignoreStockEnabled}
          stockOverrideToken={stockOverrideToken}
          onRequireOwnerReauth={requireStockOverrideReauthorization}
          claimedDownPayment={claimedDownPayment}
          orderNote={orderNote}
          orderType={orderType}
          tableNumber={orderType === 'DINE_IN' ? selectedTable?.number : null}
        />
      )}

      {/* Thermal Receipt / Checker Preview Modal */}
      {receiptData && (
        <ReceiptModal
          orderData={receiptData}
          checkerOnly={receiptCheckerOnly}
          autoPrintOnCheckout={receiptAutoPrint}
          zIndex={receiptCheckerOnly ? 1150 : undefined}
          onClose={() => {
            setReceiptData(null);
            setReceiptCheckerOnly(false);
            setReceiptAutoPrint(false);
          }}
        />
      )}

      {/* Shift Management Modals: Mandatory on first login */}
      {!hasActiveShift && !shiftLoading && activeShiftModal !== 'close' && (
        <OpenShiftModal isMandatory={true} onClose={() => {}} />
      )}
      {activeShiftModal === 'open' && hasActiveShift && (
        <OpenShiftModal onClose={() => setActiveShiftModal(null)} />
      )}
      {activeShiftModal === 'recap' && (
        <ShiftRecapModal onClose={() => setActiveShiftModal(null)} />
      )}
      {activeShiftModal === 'cash' && (
        <CashMovementModal onClose={() => setActiveShiftModal(null)} />
      )}
      {activeShiftModal === 'deposit' && (
        <DepositRequestModal onClose={() => setActiveShiftModal(null)} />
      )}
      {activeShiftModal === 'close' && (
        <CloseShiftModal onClose={() => setActiveShiftModal(null)} />
      )}

      {/* Held Orders Modal (Tahan Pesanan) */}
      {heldOrdersModalOpen && (
        <HeldOrdersModal
          heldOrders={heldOrders}
          activeHeldOrderId={activeHeldOrderId}
          hasActiveUnsavedCart={cart.length > 0 && !activeHeldOrderId}
          isLoading={isLoadingHeldOrders}
          onRefresh={refreshHeldOrders}
          onRecall={handleRecallHeldOrder}
          onPrintCheckers={handlePrintHeldOrderCheckers}
          onDelete={handleDeleteHeldOrder}
          onClose={() => setHeldOrdersModalOpen(false)}
        />
      )}

      {/* Order History & Void Modal */}
      {orderHistoryOpen && (
        <OrderHistoryModal
          onClose={() => setOrderHistoryOpen(false)}
          onReprintReceipt={handleReprintReceipt}
          onRefreshOrders={() => Promise.all([loadData(), refreshShift()])}
        />
      )}

      {/* Printer Stations & Print Queue Modal */}
      {printerStatusOpen && (
        <PrinterStatusModal onClose={() => setPrinterStatusOpen(false)} />
      )}

      {/* Menu Matrix BCG Decision Analytics Modal */}
      {menuMatrixOpen && (
        <MenuMatrixModal onClose={() => setMenuMatrixOpen(false)} />
      )}

      {/* Split Bill Modal */}
      {splitBillOpen && (
        <div className="bo-modal-layer" onClick={() => setSplitBillOpen(false)}>
          <div
            className="bo-modal"
            role="dialog"
            aria-modal="true"
            style={{ maxWidth: '440px', width: '92%' }}
            onClick={(e) => e.stopPropagation()}
          >
            <header className="bo-modal-head">
              <h2>Pisah Tagihan</h2>
              <button onClick={() => setSplitBillOpen(false)} aria-label="Tutup">
                <Icon name="close" size={18} />
              </button>
            </header>

            <div style={{ flex: '1 1 auto', overflowY: 'auto', padding: '18px 20px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 16px',
                  backgroundColor: '#f3f6f3',
                  borderRadius: '8px',
                  marginBottom: '16px',
                }}
              >
                <span>Jumlah Orang:</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <button
                    type="button"
                    onClick={() => setSplitCount(Math.max(2, splitCount - 1))}
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '50%',
                      border: '1px solid #ccc',
                      background: '#fff',
                      cursor: 'pointer',
                    }}
                  >
                    −
                  </button>
                  <b style={{ fontSize: '18px', minWidth: '24px', textAlign: 'center' }}>{splitCount}</b>
                  <button
                    type="button"
                    onClick={() => setSplitCount(splitCount + 1)}
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '50%',
                      border: '1px solid #ccc',
                      background: '#fff',
                      cursor: 'pointer',
                    }}
                  >
                    +
                  </button>
                </div>
              </div>

              <div
                style={{
                  padding: '14px',
                  border: '1px solid #d1d1d1',
                  borderRadius: '8px',
                  textAlign: 'center',
                }}
              >
                <span style={{ fontSize: '12px', color: '#666', display: 'block', marginBottom: '4px' }}>
                  Nominal per orang:
                </span>
                <b style={{ fontSize: '22px', color: '#57695b' }}>
                  {rupiah(Math.round(grandTotal / splitCount))}
                </b>
              </div>
            </div>

            <footer className="modal-actions" style={{ padding: '14px 20px', borderTop: '1px solid #eee' }}>
              <button type="button" onClick={() => setSplitBillOpen(false)}>
                Batal
              </button>
              <button
                type="button"
                className="bo-primary"
                onClick={() => {
                  if (!validateOrderDetails('payment')) return;
                  setSplitBillOpen(false);
                  setPaymentModalOpen(true);
                }}
              >
                Lanjutkan Pembayaran
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}
