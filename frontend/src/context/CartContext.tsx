'use client';

import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { CartItem, CartCustomization, Customer, DiningTable, HeldOrder, HeldOrderPrintResult, Product } from '@/types';
import { getProductOptions } from '@/lib/productOptions';
import { api } from '@/lib/api';
import { useAuth } from './AuthContext';
import { useSocket } from './SocketContext';

interface CartContextValue {
  // State
  cart: CartItem[];
  orderType: 'DINE_IN' | 'TAKEAWAY';
  selectedTable: { id?: string; number: string } | null;
  customer: Customer | null;
  orderNote: string;
  takeawayName: string;
  discountAmount: number;
  promoId: string | null;
  promoCode: string;
  referralCode: string;
  referrerName: string;
  promoError: string;
  promoSuccess: string;
  redeemPoints: number;
  pointsDiscountAmount: number;
  maxRedeemablePoints: number;
  loyaltyEarnSpendUnit: number;
  loyaltyPointValueIdr: number;
  claimedDownPayment: number;
  reservationId: string | null;
  activeHeldOrderId: string | null;
  heldCustomerName: string;
  heldOrders: HeldOrder[];
  isLoadingHeldOrders: boolean;

  // Computations
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  serviceChargeRate: number;
  serviceChargeAmount: number;
  roundingAmount: number;
  effectiveDownPayment: number;
  grandTotal: number;
  itemCount: number;

  // Setters
  setCart: React.Dispatch<React.SetStateAction<CartItem[]>>;
  setOrderType: React.Dispatch<React.SetStateAction<'DINE_IN' | 'TAKEAWAY'>>;
  setSelectedTable: React.Dispatch<React.SetStateAction<{ id?: string; number: string } | null>>;
  setCustomer: React.Dispatch<React.SetStateAction<Customer | null>>;
  setOrderNote: React.Dispatch<React.SetStateAction<string>>;
  setTakeawayName: React.Dispatch<React.SetStateAction<string>>;
  setDiscountAmount: React.Dispatch<React.SetStateAction<number>>;
  setPromoId: React.Dispatch<React.SetStateAction<string | null>>;
  setPromoCode: React.Dispatch<React.SetStateAction<string>>;
  setReferralCode: React.Dispatch<React.SetStateAction<string>>;
  setReferrerName: React.Dispatch<React.SetStateAction<string>>;
  setPromoError: React.Dispatch<React.SetStateAction<string>>;
  setPromoSuccess: React.Dispatch<React.SetStateAction<string>>;
  setRedeemPoints: React.Dispatch<React.SetStateAction<number>>;
  setClaimedDownPayment: React.Dispatch<React.SetStateAction<number>>;
  setReservationId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveHeldOrderId: React.Dispatch<React.SetStateAction<string | null>>;
  setHeldCustomerName: React.Dispatch<React.SetStateAction<string>>;

  // Cart Operations
  handleQuickAdd: (product: Product, onNeedsCustomization?: (product: Product) => void) => boolean;
  handleCustomizationConfirm: (product: Product, quantity: number, customization: CartCustomization) => void;
  handleUpdateQuantity: (index: number, newQty: number) => void;
  handleRemoveItem: (index: number) => void;
  handleClearCart: () => void;

  // Held Orders Operations (Persisted in PostgreSQL DB)
  refreshHeldOrders: () => Promise<void>;
  updateHeldOrders: (newOrders: HeldOrder[]) => void;
  handleHoldOrder: (meta?: { customerName?: string; orderNote?: string; printToStations?: boolean }) => Promise<{
    success: boolean;
    message: string;
    heldOrder?: HeldOrder;
    printResult?: HeldOrderPrintResult;
  }>;
  handlePrintHeldOrder: (id: string) => Promise<HeldOrderPrintResult>;
  handleRecallHeldOrder: (heldOrder: HeldOrder, confirmReplace?: boolean, liveProducts?: Product[]) => boolean;
  handleDeleteHeldOrder: (id: string, managerPin: string) => Promise<{ success: boolean; message?: string }>;

  // Table Helpers
  handleSetManualTable: (tableNumber: string, tables?: DiningTable[]) => void;
}

const ACTIVE_CART_STORAGE_KEY = 'ruang_temu_active_cart_v1';
const LEGACY_HELD_ORDERS_KEY = 'ruang_temu_held_orders_v2';
const HELD_ORDERS_CACHE_KEY = 'ruang_temu_held_orders_cache_v1';

const CartContext = createContext<CartContextValue | undefined>(undefined);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const { socket } = useSocket();

  const [cart, setCart] = useState<CartItem[]>([]);
  const [orderType, setOrderType] = useState<'DINE_IN' | 'TAKEAWAY'>('DINE_IN');
  const [selectedTable, setSelectedTable] = useState<{ id?: string; number: string } | null>(null);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [orderNote, setOrderNote] = useState('');
  const [takeawayName, setTakeawayName] = useState('');
  const [discountAmount, setDiscountAmount] = useState(0);
  const [promoId, setPromoId] = useState<string | null>(null);
  const [promoCode, setPromoCode] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [referrerName, setReferrerName] = useState('');
  const [promoError, setPromoError] = useState('');
  const [promoSuccess, setPromoSuccess] = useState('');
  const [redeemPoints, setRedeemPoints] = useState(0);
  const [claimedDownPayment, setClaimedDownPayment] = useState(0);
  const [reservationId, setReservationId] = useState<string | null>(null);
  const [activeHeldOrderId, setActiveHeldOrderId] = useState<string | null>(null);
  const [heldCustomerName, setHeldCustomerName] = useState<string>('');
  const [heldOrders, setHeldOrders] = useState<HeldOrder[]>([]);
  const [isLoadingHeldOrders, setIsLoadingHeldOrders] = useState(false);
  const [isCartHydrated, setIsCartHydrated] = useState(false);
  const prevCustomerIdRef = useRef<string | undefined>(undefined);
  const legacyMigratedRef = useRef<boolean>(false);

  // Load active cart & cached held orders on initial client mount
  useEffect(() => {
    try {
      const cachedHeld = localStorage.getItem(HELD_ORDERS_CACHE_KEY);
      if (cachedHeld) {
        const parsed = JSON.parse(cachedHeld);
        if (Array.isArray(parsed)) setHeldOrders(parsed);
      }
    } catch (e) {
      console.error('Error loading cached held orders:', e);
    }

    try {
      const savedCartRaw = localStorage.getItem(ACTIVE_CART_STORAGE_KEY);
      if (savedCartRaw) {
        const parsed = JSON.parse(savedCartRaw);
        if (parsed && typeof parsed === 'object') {
          if (Array.isArray(parsed.cart)) setCart(parsed.cart);
          if (parsed.orderType === 'DINE_IN' || parsed.orderType === 'TAKEAWAY') {
            setOrderType(parsed.orderType);
          }
          if (parsed.selectedTable !== undefined) setSelectedTable(parsed.selectedTable);
          if (parsed.customer !== undefined) {
            setCustomer(parsed.customer);
            prevCustomerIdRef.current = parsed.customer?.id;
          }
          if (typeof parsed.orderNote === 'string') setOrderNote(parsed.orderNote);
          if (typeof parsed.takeawayName === 'string') setTakeawayName(parsed.takeawayName);
          if (typeof parsed.discountAmount === 'number') setDiscountAmount(parsed.discountAmount);
          if (parsed.promoId !== undefined) setPromoId(parsed.promoId);
          if (typeof parsed.promoCode === 'string') setPromoCode(parsed.promoCode);
          if (typeof parsed.referralCode === 'string') setReferralCode(parsed.referralCode);
          if (typeof parsed.referrerName === 'string') setReferrerName(parsed.referrerName);
          if (typeof parsed.promoSuccess === 'string') setPromoSuccess(parsed.promoSuccess);
          if (typeof parsed.redeemPoints === 'number') setRedeemPoints(parsed.redeemPoints);
          if (typeof parsed.claimedDownPayment === 'number') setClaimedDownPayment(parsed.claimedDownPayment);
          if (parsed.reservationId !== undefined) setReservationId(parsed.reservationId);
          if (parsed.activeHeldOrderId !== undefined) setActiveHeldOrderId(parsed.activeHeldOrderId);
          if (typeof parsed.heldCustomerName === 'string') setHeldCustomerName(parsed.heldCustomerName);
        }
      }
    } catch (e) {
      console.error('Error loading persisted cart:', e);
    } finally {
      setIsCartHydrated(true);
    }
  }, []);

  const refreshHeldOrders = useCallback(async () => {
    if (!isAuthenticated || !user || user.role === 'EMPLOYEE') {
      setHeldOrders([]);
      return;
    }

    try {
      setIsLoadingHeldOrders(true);

      // Migrate any legacy browser-only held orders once into PostgreSQL
      if (!legacyMigratedRef.current && typeof window !== 'undefined') {
        legacyMigratedRef.current = true;
        try {
          const legacyRaw = localStorage.getItem(LEGACY_HELD_ORDERS_KEY);
          if (legacyRaw) {
            const legacyItems = JSON.parse(legacyRaw);
            if (Array.isArray(legacyItems) && legacyItems.length > 0) {
              const failed: HeldOrder[] = [];
              for (const oldOrder of legacyItems) {
                if (Array.isArray(oldOrder?.items) && oldOrder.items.length > 0) {
                  try {
                    await api.heldOrders.create({ ...oldOrder, isLegacyMigration: true });
                  } catch {
                    failed.push(oldOrder);
                  }
                }
              }
              if (failed.length === 0) {
                localStorage.removeItem(LEGACY_HELD_ORDERS_KEY);
              } else {
                localStorage.setItem(LEGACY_HELD_ORDERS_KEY, JSON.stringify(failed));
              }
            } else {
              localStorage.removeItem(LEGACY_HELD_ORDERS_KEY);
            }
          }
        } catch {
          // Ignore malformed legacy storage
        }
      }

      const res = await api.heldOrders.getAll();
      if (res.success && Array.isArray(res.data)) {
        setHeldOrders(res.data);
        try {
          localStorage.setItem(HELD_ORDERS_CACHE_KEY, JSON.stringify(res.data));
        } catch {}
      }
    } catch (err) {
      console.warn('Gagal mengambil pesanan ditahan dari server, memakai cache lokal:', err);
      try {
        const cached = localStorage.getItem(HELD_ORDERS_CACHE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed)) setHeldOrders(parsed);
        }
      } catch {}
    } finally {
      setIsLoadingHeldOrders(false);
    }
  }, [isAuthenticated, user]);

  useEffect(() => {
    refreshHeldOrders();
  }, [refreshHeldOrders]);

  useEffect(() => {
    if (!socket) return;
    const handleHeldChanged = () => {
      refreshHeldOrders();
    };
    socket.on('held_orders:changed', handleHeldChanged);
    return () => {
      socket.off('held_orders:changed', handleHeldChanged);
    };
  }, [socket, refreshHeldOrders]);

  // Reset redeemed points only when the selected customer actually changes after hydration
  useEffect(() => {
    if (!isCartHydrated) return;
    if (prevCustomerIdRef.current !== customer?.id) {
      prevCustomerIdRef.current = customer?.id;
      setRedeemPoints(0);
    }
  }, [customer?.id, isCartHydrated]);

  // Persist active cart across browser refreshes
  useEffect(() => {
    if (!isCartHydrated) return;
    try {
      const hasContent =
        cart.length > 0 ||
        Boolean(selectedTable) ||
        Boolean(customer) ||
        Boolean(orderNote) ||
        Boolean(takeawayName) ||
        Boolean(promoCode) ||
        Boolean(referralCode) ||
        claimedDownPayment > 0 ||
        Boolean(reservationId) ||
        Boolean(activeHeldOrderId) ||
        Boolean(heldCustomerName);

      if (!hasContent) {
        localStorage.removeItem(ACTIVE_CART_STORAGE_KEY);
        return;
      }

      localStorage.setItem(
        ACTIVE_CART_STORAGE_KEY,
        JSON.stringify({
          cart,
          orderType,
          selectedTable,
          customer,
          orderNote,
          takeawayName,
          discountAmount,
          promoId,
          promoCode,
          referralCode,
          referrerName,
          promoSuccess,
          redeemPoints,
          claimedDownPayment,
          reservationId,
          activeHeldOrderId,
          heldCustomerName,
        })
      );
    } catch (e) {
      console.error('Error saving persisted cart:', e);
    }
  }, [
    isCartHydrated,
    cart,
    orderType,
    selectedTable,
    customer,
    orderNote,
    takeawayName,
    discountAmount,
    promoId,
    promoCode,
    referralCode,
    referrerName,
    promoSuccess,
    redeemPoints,
    claimedDownPayment,
    reservationId,
    activeHeldOrderId,
    heldCustomerName,
  ]);

  const updateHeldOrders = useCallback((newOrders: HeldOrder[]) => {
    setHeldOrders(newOrders);
    try {
      localStorage.setItem(HELD_ORDERS_CACHE_KEY, JSON.stringify(newOrders));
    } catch (e) {
      console.error('Error caching held orders:', e);
    }
  }, []);

  const [storeSettings, setStoreSettings] = useState<{
    tax_rate?: number;
    service_charge_rate?: number;
    rounding_rule?: number;
    loyalty_earn_spend_unit?: number;
    loyalty_point_value_idr?: number;
  } | null>(null);

  useEffect(() => {
    let isMounted = true;
    api.settings.get()
      .then((res) => {
        if (isMounted && res.success && res.data) {
          setStoreSettings(res.data);
          try {
            localStorage.setItem('ruang_temu_store_settings_cache', JSON.stringify(res.data));
          } catch {}
        }
      })
      .catch(() => {
        try {
          const cached = localStorage.getItem('ruang_temu_store_settings_cache');
          if (cached && isMounted) setStoreSettings(JSON.parse(cached));
        } catch {}
      });
    return () => { isMounted = false; };
  }, []);

  const taxRate = Number(storeSettings?.tax_rate) || 0;
  const serviceChargeRate = Number(storeSettings?.service_charge_rate) || 0;
  const roundingRule = Number(storeSettings?.rounding_rule) || 1;
  const loyaltyEarnSpendUnit =
    storeSettings?.loyalty_earn_spend_unit !== undefined
      ? Math.max(0, Number(storeSettings.loyalty_earn_spend_unit))
      : 10000;
  const loyaltyPointValueIdr =
    storeSettings?.loyalty_point_value_idr !== undefined
      ? Math.max(0, Number(storeSettings.loyalty_point_value_idr))
      : 100;

  // Price calculations (DPP = Subtotal - Diskon - Poin; Servis & PB1 dihitung sebelum pemotongan DP)
  const subtotal = useMemo(() => {
    return cart.reduce((acc, item) => acc + item.itemSubtotal, 0);
  }, [cart]);

  const maxRedeemablePoints = useMemo(() => {
    if (!customer || Number(customer.loyalty_points || 0) <= 0 || loyaltyPointValueIdr <= 0) return 0;
    const remainingAfterPromo = Math.max(0, subtotal - discountAmount);
    return Math.min(Number(customer.loyalty_points || 0), Math.floor(remainingAfterPromo / loyaltyPointValueIdr));
  }, [customer, subtotal, discountAmount, loyaltyPointValueIdr]);

  const activeRedeemPoints = useMemo(() => {
    return Math.min(Math.max(0, redeemPoints), maxRedeemablePoints);
  }, [redeemPoints, maxRedeemablePoints]);

  const pointsDiscountAmount = activeRedeemPoints * loyaltyPointValueIdr;

  const afterDiscount = useMemo(() => {
    return Math.max(0, subtotal - discountAmount - pointsDiscountAmount);
  }, [subtotal, discountAmount, pointsDiscountAmount]);

  const serviceChargeAmount = useMemo(() => {
    return serviceChargeRate > 0 ? Math.round((afterDiscount * serviceChargeRate) / 100) : 0;
  }, [afterDiscount, serviceChargeRate]);

  const taxAmount = useMemo(() => {
    return taxRate > 0 ? Math.round(((afterDiscount + serviceChargeAmount) * taxRate) / 100) : 0;
  }, [afterDiscount, serviceChargeAmount, taxRate]);

  const grossBillBeforeDp = useMemo(() => {
    return afterDiscount + serviceChargeAmount + taxAmount;
  }, [afterDiscount, serviceChargeAmount, taxAmount]);

  const effectiveDownPayment = useMemo(() => {
    return Math.min(claimedDownPayment, grossBillBeforeDp);
  }, [claimedDownPayment, grossBillBeforeDp]);

  const { grandTotal, roundingAmount } = useMemo(() => {
    const raw = Math.max(0, grossBillBeforeDp - effectiveDownPayment);
    if (roundingRule > 1 && raw > 0) {
      const rounded = Math.round(raw / roundingRule) * roundingRule;
      return { grandTotal: Math.max(0, rounded), roundingAmount: rounded - raw };
    }
    return { grandTotal: Math.max(0, raw), roundingAmount: 0 };
  }, [grossBillBeforeDp, effectiveDownPayment, roundingRule]);

  const itemCount = useMemo(() => {
    return cart.reduce((acc, item) => acc + item.quantity, 0);
  }, [cart]);

  const handleQuickAdd = useCallback((product: Product, onNeedsCustomization?: (product: Product) => void) => {
    const options = getProductOptions(product);
    if (options.every((option) => option.soldOut)) return false;
    if (options.length > 1 && onNeedsCustomization) {
      onNeedsCustomization(product);
      return false;
    }

    setCart((prev) => {
      const existingIdx = prev.findIndex((i) => i.product.id === product.id && !i.customization);
      if (existingIdx > -1) {
        const next = [...prev];
        const item = next[existingIdx];
        const newQty = item.quantity + 1;
        next[existingIdx] = {
          ...item,
          product,
          quantity: newQty,
          itemSubtotal: product.price * newQty,
        };
        return next;
      }
      return [
        ...prev,
        {
          product,
          quantity: 1,
          itemSubtotal: product.price,
        },
      ];
    });
    return true;
  }, []);

  const handleCustomizationConfirm = useCallback((
    product: Product,
    quantity: number,
    customization: CartCustomization
  ) => {
    const basePrice = customization.variantPrice ?? product.price;
    const finalUnitPrice = basePrice + (customization.unitPriceAdjustment || 0);
    setCart((prev) => [
      ...prev,
      {
        product,
        quantity,
        customization,
        itemSubtotal: finalUnitPrice * quantity,
      },
    ]);
  }, []);

  const handleUpdateQuantity = useCallback((index: number, newQty: number) => {
    setCart((prev) => {
      const next = [...prev];
      const item = next[index];
      if (!item) return prev;
      const basePrice = item.customization?.variantPrice ?? item.product.price;
      const unitPrice = item.customization
        ? basePrice + (item.customization.unitPriceAdjustment || 0)
        : item.product.price;
      next[index] = {
        ...item,
        quantity: newQty,
        printedQuantity: item.printedQuantity !== undefined ? Math.min(item.printedQuantity, newQty) : undefined,
        itemSubtotal: unitPrice * newQty,
      };
      return next;
    });
  }, []);

  const handleRemoveItem = useCallback((index: number) => {
    setCart((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const handleClearCart = useCallback(() => {
    setCart([]);
    setSelectedTable(null);
    setCustomer(null);
    setOrderNote('');
    setTakeawayName('');
    setDiscountAmount(0);
    setPromoId(null);
    setPromoCode('');
    setReferralCode('');
    setReferrerName('');
    setPromoError('');
    setPromoSuccess('');
    setRedeemPoints(0);
    setClaimedDownPayment(0);
    setReservationId(null);
    setActiveHeldOrderId(null);
    setHeldCustomerName('');
    try {
      localStorage.removeItem(ACTIVE_CART_STORAGE_KEY);
    } catch {}
  }, []);

  const handleHoldOrder = useCallback(
    async (meta?: {
      customerName?: string;
      orderNote?: string;
      printToStations?: boolean;
    }): Promise<{
      success: boolean;
      message: string;
      heldOrder?: HeldOrder;
      printResult?: HeldOrderPrintResult;
    }> => {
      if (cart.length === 0) {
        return { success: false, message: 'Keranjang masih kosong, tidak ada pesanan untuk ditahan.' };
      }

      const resolvedCustomerName = (
        meta?.customerName ??
        heldCustomerName ??
        customer?.name ??
        takeawayName ??
        ''
      ).trim();

      if (!resolvedCustomerName) {
        return { success: false, message: 'Nama pelanggan wajib diisi saat menahan pesanan.' };
      }

      const resolvedOrderNote = meta?.orderNote !== undefined ? meta.orderNote.trim() : orderNote;
      const resolvedTakeawayName =
        takeawayName.trim() || (orderType === 'TAKEAWAY' ? resolvedCustomerName : '');

      const payload = {
        orderType,
        selectedTable,
        customerId: customer?.id || null,
        customer,
        customerName: resolvedCustomerName,
        takeawayName: resolvedTakeawayName,
        orderNote: resolvedOrderNote,
        items: cart,
        subtotal,
        discountAmount,
        promoId,
        promoCode,
        referralCode,
        redeemPoints: activeRedeemPoints,
        claimedDownPayment,
        reservationId,
        grandTotal,
      };

      try {
        let res;
        if (activeHeldOrderId) {
          try {
            res = await api.heldOrders.update(activeHeldOrderId, payload);
          } catch (err: any) {
            if (err?.statusCode === 404) {
              res = await api.heldOrders.create(payload);
            } else {
              throw err;
            }
          }
        } else {
          res = await api.heldOrders.create(payload);
        }

        if (res.success) {
          let printResult: HeldOrderPrintResult | undefined;
          let finalHeldOrder: HeldOrder | undefined = res.data;
          let finalMessage = res.message || `Pesanan atas nama ${resolvedCustomerName} berhasil ditahan.`;

          if (meta?.printToStations && res.data?.id) {
            try {
              const pRes = await api.heldOrders.printCheckers(res.data.id);
              printResult = {
                success: Boolean(pRes.success),
                alreadyPrinted: pRes.alreadyPrinted,
                message: pRes.message,
                data: pRes.data,
              };
              if (pRes.data?.heldOrder) {
                finalHeldOrder = pRes.data.heldOrder;
              }
              if (pRes.message) {
                finalMessage = `${finalMessage} ${pRes.message}`;
              }
            } catch (printErr: any) {
              printResult = {
                success: false,
                message: printErr?.message || 'Gagal mengirim tiket ke printer Bar & Dapur.',
              };
              finalMessage = `${finalMessage} (Namun cetak Bar/Dapur gagal: ${printResult.message})`;
            }
          }

          handleClearCart();
          await refreshHeldOrders();
          return {
            success: true,
            message: finalMessage,
            heldOrder: finalHeldOrder,
            printResult,
          };
        }
        return { success: false, message: res.message || 'Gagal menahan pesanan.' };
      } catch (err: any) {
        return {
          success: false,
          message: err?.message || 'Gagal menyimpan pesanan ditahan ke server.',
        };
      }
    },
    [
      cart,
      orderType,
      selectedTable,
      customer,
      heldCustomerName,
      takeawayName,
      orderNote,
      subtotal,
      discountAmount,
      promoId,
      promoCode,
      referralCode,
      activeRedeemPoints,
      claimedDownPayment,
      reservationId,
      grandTotal,
      activeHeldOrderId,
      handleClearCart,
      refreshHeldOrders,
    ]
  );

  const handlePrintHeldOrder = useCallback(
    async (id: string): Promise<HeldOrderPrintResult> => {
      try {
        const res = await api.heldOrders.printCheckers(id);
        await refreshHeldOrders();
        return {
          success: Boolean(res.success),
          alreadyPrinted: res.alreadyPrinted,
          message: res.message,
          data: res.data,
        };
      } catch (err: any) {
        return {
          success: false,
          message: err?.message || 'Gagal mengirim tiket Bar & Dapur.',
        };
      }
    },
    [refreshHeldOrders]
  );

  const handleRecallHeldOrder = useCallback(
    (heldOrder: HeldOrder, confirmReplace = true, liveProducts?: Product[]): boolean => {
      if (cart.length > 0 && !confirmReplace) {
        return false;
      }

      const hydratedItems = (heldOrder.items || []).map((item) => {
        const liveProd = liveProducts?.find((p) => p.id === item.product?.id);
        if (!liveProd) return item;

        const nextCustomization = item.customization
          ? { ...item.customization }
          : undefined;

        if (nextCustomization?.variantId && Array.isArray(liveProd.variants)) {
          const liveVariant = liveProd.variants.find(
            (v) => v.id === nextCustomization.variantId
          );
          if (liveVariant) {
            nextCustomization.variantPrice = Number(liveVariant.price);
            nextCustomization.variantName = liveVariant.name;
          }
        }

        const basePrice = nextCustomization?.variantPrice ?? Number(liveProd.price);
        const unitPrice = nextCustomization
          ? basePrice + (nextCustomization.unitPriceAdjustment || 0)
          : Number(liveProd.price);

        return {
          ...item,
          product: liveProd,
          printedQuantity: Number(item.printedQuantity || 0),
          customization: nextCustomization,
          itemSubtotal: unitPrice * item.quantity,
        };
      });

      prevCustomerIdRef.current = heldOrder.customer?.id;
      setCart(hydratedItems);
      setOrderType(heldOrder.orderType);
      setSelectedTable(heldOrder.selectedTable || null);
      setCustomer(heldOrder.customer || null);
      setTakeawayName(heldOrder.takeawayName || '');
      setOrderNote(heldOrder.orderNote || '');
      setDiscountAmount(Number(heldOrder.discountAmount || 0));
      setPromoId(heldOrder.promoId || null);
      setPromoCode(heldOrder.promoCode || '');
      setReferralCode(heldOrder.referralCode || '');
      setReferrerName('');
      setPromoError('');
      setPromoSuccess('');
      setRedeemPoints(Number(heldOrder.redeemPoints || 0));
      setClaimedDownPayment(Number(heldOrder.claimedDownPayment || 0));
      setReservationId(heldOrder.reservationId || null);
      setActiveHeldOrderId(heldOrder.id);
      setHeldCustomerName(
        heldOrder.customerName || heldOrder.customer?.name || heldOrder.takeawayName || ''
      );

      return true;
    },
    [cart.length]
  );

  const handleDeleteHeldOrder = useCallback(
    async (id: string, managerPin: string): Promise<{ success: boolean; message?: string }> => {
      try {
        const res = await api.heldOrders.delete(id, managerPin);
        if (activeHeldOrderId === id) {
          setActiveHeldOrderId(null);
        }
        await refreshHeldOrders();
        return { success: true, message: res.message };
      } catch (err: any) {
        return {
          success: false,
          message: err?.message || 'Gagal menghapus pesanan ditahan.',
        };
      }
    },
    [activeHeldOrderId, refreshHeldOrders]
  );

  const handleSetManualTable = useCallback((tableNumber: string, tables: DiningTable[] = []) => {
    const digitsOnly = tableNumber.replace(/\D/g, '');
    if (!digitsOnly) {
      setSelectedTable(null);
      return;
    }

    const intVal = parseInt(digitsOnly, 10);
    const matched = tables.find((t) => {
      const tableDigits = t.table_number.replace(/\D/g, '');
      return (
        t.table_number.toLowerCase() === digitsOnly.toLowerCase() ||
        t.table_number.toLowerCase() === `m${digitsOnly.padStart(2, '0')}`.toLowerCase() ||
        (tableDigits && parseInt(tableDigits, 10) === intVal)
      );
    });

    if (matched) {
      setSelectedTable({ id: matched.id, number: digitsOnly });
    } else {
      setSelectedTable({ number: digitsOnly });
    }
  }, []);

  return (
    <CartContext.Provider
      value={{
        cart,
        orderType,
        selectedTable,
        customer,
        orderNote,
        takeawayName,
        discountAmount,
        promoId,
        promoCode,
        referralCode,
        referrerName,
        promoError,
        promoSuccess,
        redeemPoints: activeRedeemPoints,
        pointsDiscountAmount,
        maxRedeemablePoints,
        loyaltyEarnSpendUnit,
        loyaltyPointValueIdr,
        claimedDownPayment,
        reservationId,
        activeHeldOrderId,
        heldCustomerName,
        heldOrders,
        isLoadingHeldOrders,

        subtotal,
        taxRate,
        taxAmount,
        serviceChargeRate,
        serviceChargeAmount,
        roundingAmount,
        effectiveDownPayment,
        grandTotal,
        itemCount,

        setCart,
        setOrderType,
        setSelectedTable,
        setCustomer,
        setOrderNote,
        setTakeawayName,
        setDiscountAmount,
        setPromoId,
        setPromoCode,
        setReferralCode,
        setReferrerName,
        setPromoError,
        setPromoSuccess,
        setRedeemPoints,
        setClaimedDownPayment,
        setReservationId,
        setActiveHeldOrderId,
        setHeldCustomerName,

        handleQuickAdd,
        handleCustomizationConfirm,
        handleUpdateQuantity,
        handleRemoveItem,
        handleClearCart,

        refreshHeldOrders,
        updateHeldOrders,
        handleHoldOrder,
        handlePrintHeldOrder,
        handleRecallHeldOrder,
        handleDeleteHeldOrder,
        handleSetManualTable,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export const useCart = () => {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
};
