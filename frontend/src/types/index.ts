export type UserRole = 'OWNER' | 'CASHIER' | 'EMPLOYEE' | 'MANAGER' | 'STAFF';

export interface User {
  id: string;
  name: string;
  username: string;
  role: UserRole;
  hasPin?: boolean;
  hasFace?: boolean;
  canViewStock?: boolean;
  facePhotoUrl?: string | null;
}

export interface AuthState {
  token: string | null;
  user: User | null;
  isAuthenticated: boolean;
}

export interface ShiftSummary {
  openingCash: number;
  cashSalesTotal?: number;
  totalCashIn?: number;
  totalCashOut?: number;
  expectedCash?: number;
  openingNonCash?: number;
  nonCashSalesTotal?: number;
  qrisSalesTotal?: number;
  debitCardSalesTotal?: number;
  bankTransferSalesTotal?: number;
  totalNonCashIn?: number;
  totalNonCashOut?: number;
  expectedNonCash?: number;
  orderCount: number;
}

export interface CashierShift {
  id: string;
  cashier_id: string;
  cashier_name?: string;
  shift_sequence?: number;
  previous_shift_id?: string | null;
  opened_at: string;
  closed_at?: string | null;
  opening_cash: number | string;
  expected_opening_cash?: number | string | null;
  opening_cash_difference?: number | string | null;
  opening_notes?: string | null;
  system_expected_cash?: number | string | null;
  blind_counted_cash?: number | string | null;
  cash_difference?: number | string | null;
  closing_notes?: string | null;
  status: 'OPEN' | 'CLOSED';
}

export interface ShiftHandoverInfo {
  isHandoverRequired: boolean;
  nextShiftSequence: number;
  expectedOpeningCash: number | null;
  previousShift: {
    id: string;
    shift_sequence: number;
    cashier_name: string;
    opened_at: string;
    closed_at: string | null;
    system_expected_cash: number;
    blind_counted_cash: number;
    cash_difference: number;
  } | null;
  activeOtherShift: {
    id: string;
    shift_sequence: number;
    cashier_name: string;
    opened_at: string;
  } | null;
  lastHistoricalClosedShift: {
    id: string;
    shift_sequence: number;
    cashier_name: string;
    closed_at: string | null;
    blind_counted_cash: number;
  } | null;
}

export interface CashJournalEntry extends CashMovement {
  shift_sequence?: number;
  shift_opened_at?: string;
  shift_status?: 'OPEN' | 'CLOSED';
  cashier_name?: string;
  cashier_id?: string;
}

export interface CashJournalData {
  summary: {
    shiftCount: number;
    totalOpeningCash: number;
    totalCashSales: number;
    totalNonCashSales: number;
    totalCashInMovements: number;
    totalCashInAll: number;
    totalCashOutMovements: number;
    totalNonCashInMovements?: number;
    totalNonCashOutMovements?: number;
    netCashFlow: number;
    cashInCount: number;
    cashOutCount: number;
    totalMovementCount: number;
  };
  movements: CashJournalEntry[];
}

export interface CashMovement {
  id: string;
  shift_id: string;
  type: 'CASH_IN' | 'CASH_OUT';
  payment_channel?: 'CASH' | 'NON_CASH';
  category: string;
  description?: string;
  amount: number | string;
  receipt_url?: string | null;
  recipient_owner_name?: string | null;
  created_at: string;
}

export interface ModifierOption {
  id: string;
  optionName: string;
  priceAdjustment: number;
  actionType: 'NONE' | 'REPLACE' | 'ADD' | 'REMOVE';
}

export interface ProductRecipeSummary {
  ingredient_id: string;
  name: string;
  code: string;
  quantity: number;
  unit: string;
  unit_cost: number;
  stock_actual?: number;
  safe_stock?: number;
  item_hpp: number;
  is_packaging_only: boolean;
}

export interface ProductVariant {
  id: string;
  product_id: string;
  name: string;
  price: number;
  sort_order: number;
  is_active: boolean;
  recipe_hpp?: number;
  recipe_count?: number;
  is_auto_sold_out?: boolean;
  recipes?: ProductRecipeSummary[];
}

export interface ProductCategoryItem {
  id?: string;
  name: string;
  default_print_target?: 'BAR_PRINTER' | 'KITCHEN_PRINTER' | 'NONE';
  sort_order?: number;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  original_price?: number;
  has_promo?: boolean;
  promo_badge?: string;
  recipe_hpp?: number;
  recipe_count?: number;
  recipes?: ProductRecipeSummary[];
  variants?: ProductVariant[];
  image_url?: string | null;
  print_target: 'BAR_PRINTER' | 'KITCHEN_PRINTER' | 'NONE';
  is_active: boolean;
  is_force_sold_out: boolean;
  is_base_auto_sold_out?: boolean;
  is_auto_sold_out?: boolean;
  isSoldOut?: boolean;
  is_favorite?: boolean;
  modifiers?: ModifierOption[];
}

export type TableStatus = 'AVAILABLE' | 'OCCUPIED' | 'RESERVED' | 'CLEANING';

export interface DiningTable {
  id: string;
  table_number: string;
  area: 'Indoor' | 'Outdoor' | string;
  capacity: number;
  status: TableStatus;
  occupied_at?: string | null;
  occupied_minutes?: number;
  active_orders?: Array<{
    orderId: string;
    orderNumber: string;
    status: string;
    totalAmount: number;
    itemCount: number;
  }> | null;
}

export type CustomerTier = 'CLASSIC' | 'SILVER' | 'GOLD' | 'PLATINUM';

export interface Customer {
  id: string;
  name: string;
  phone_number: string;
  tier: CustomerTier;
  loyalty_points: number;
  referral_code?: string | null;
  referred_by_customer_id?: string | null;
  referred_by_name?: string | null;
  referral_count?: number;
  referral_points_earned?: number;
  created_at: string;
  total_orders?: number;
  total_spent?: number | string;
  last_visit?: string | null;
}

export interface CustomerReferralHistoryItem {
  id: string;
  orderId: string;
  orderNumber: string;
  referredCustomerId?: string | null;
  referredName: string;
  referredPhone?: string | null;
  referralCode: string;
  orderSubtotal: number;
  netSpend: number;
  discountAmount: number;
  pointsAwarded: number;
  status: 'AWARDED' | 'REVERSED';
  reversedAt?: string | null;
  reversedReason?: string | null;
  createdAt: string;
}

export interface ReferralProgramConfig {
  enabled: boolean;
  discountType: 'PERCENT' | 'FIXED_AMOUNT';
  discountValue: number;
  maxDiscount: number | null;
  minSpend: number;
  pointsPer10k: number;
  maxPointsPerOrder: number | null;
}

export interface ReferralReportTransaction extends CustomerReferralHistoryItem {
  referrerCustomerId?: string | null;
  referrerName: string;
  referrerPhone?: string | null;
}

export interface ReferralReportLeaderboardItem {
  customerId?: string | null;
  referrerName: string;
  referrerPhone?: string | null;
  referralCode: string;
  tier: string;
  currentLoyaltyPoints: number;
  totalReferrals: number;
  totalReversed: number;
  totalPointsEarned: number;
  totalRevenueGenerated: number;
  lastReferralAt?: string | null;
}

export interface ReferralReportData {
  config: ReferralProgramConfig;
  summary: {
    totalAwardedOrders: number;
    totalReversedOrders: number;
    activeReferrers: number;
    totalPointsAwarded: number;
    totalPointsReversed: number;
    totalDiscountGiven: number;
    totalNetRevenue: number;
  };
  leaderboard: ReferralReportLeaderboardItem[];
  transactions: ReferralReportTransaction[];
}

export interface CustomerStats {
  totalCustomers: number;
  totalLoyaltyPoints: number;
  activeCustomers30d: number;
  totalCustomerRevenue: number;
  totalCustomerOrders: number;
  averageOrderValue: number;
  tierCounts: {
    CLASSIC: number;
    SILVER: number;
    GOLD: number;
    PLATINUM: number;
  };
}

export interface CustomerDetailOrderItem {
  id: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

export interface CustomerDetailPayment {
  id: string;
  method: string;
  amountPaid: number | string;
}

export interface CustomerDetailOrder {
  id: string;
  order_number: string;
  order_type: 'DINE_IN' | 'TAKEAWAY';
  subtotal: number | string;
  discount_amount: number | string;
  total_amount: number | string;
  status: 'PENDING_PAYMENT_AT_CASHIER' | 'PAID' | 'CANCELLED' | 'EXPIRED';
  created_at: string;
  paid_at?: string | null;
  table_number?: string | null;
  items: CustomerDetailOrderItem[];
  payments: CustomerDetailPayment[];
}

export interface CustomerDetail extends Customer {
  referred_by_code?: string | null;
  recentOrders: CustomerDetailOrder[];
  referralSummary?: {
    totalReferrals: number;
    totalReversed: number;
    totalPointsEarned: number;
    totalRevenueGenerated: number;
  };
  referralHistory?: CustomerReferralHistoryItem[];
}

export interface Promo {
  id: string;
  code: string;
  name: string;
  description?: string;
  discount_type: 'PERCENT' | 'FIXED_AMOUNT';
  discount_value: number | string;
  min_spend: number | string;
  max_discount?: number | string | null;
  start_date: string;
  end_date: string;
  quota?: number | null;
  used_count: number;
  is_active: boolean;
  created_at?: string;
}

export interface CartCustomization {
  variantId?: string;
  variantName?: string;
  variantPrice?: number;
  size: 'Reguler' | 'Besar' | string;
  unitPriceAdjustment: number;
  sugarLevel?: 'Normal (100%)' | 'Less Sugar (70%)' | 'Half Sugar (50%)' | 'No Sugar (0%)';
  iceLevel?: 'Normal Ice' | 'Less Ice' | 'No Ice' | 'Hot';
  milkType?: 'Fresh Milk' | 'Oat Milk (+Rp 6.000)' | 'Almond Milk (+Rp 8.000)';
  extraShot?: boolean;
  notes?: string;
  selectedOptions: string[];
}

export interface CartItem {
  product: Product;
  quantity: number;
  printedQuantity?: number;
  customization?: CartCustomization;
  itemSubtotal: number;
}

export interface OrderItem {
  id: string;
  productId: string;
  variantId?: string | null;
  variantName?: string | null;
  productName: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  printTarget: 'BAR_PRINTER' | 'KITCHEN_PRINTER' | 'NONE';
  notes?: string | null;
  modifiers?: any;
}

export interface OrderPayment {
  id: string;
  method: 'CASH' | 'QRIS' | 'DEBIT_CARD' | 'BANK_TRANSFER';
  amountPaid: number;
  cashReceived?: number | null;
  cashChange?: number | null;
  referenceNumber?: string | null;
}

export interface Order {
  id: string;
  order_number: string;
  shift_id: string;
  cashier_id?: string | null;
  cashier_name?: string | null;
  table_id?: string | null;
  table_number?: string | null;
  customer_id?: string | null;
  customer_name?: string | null;
  reservation_id?: string | null;
  promo_id?: string | null;
  referrer_customer_id?: string | null;
  referrer_name?: string | null;
  referral_code_used?: string | null;
  referral_discount_amount?: number | string;
  referral_points_awarded?: number;
  order_type: 'DINE_IN' | 'TAKEAWAY';
  subtotal: number | string;
  discount_amount: number | string;
  claimed_down_payment: number | string;
  tax_rate?: number | string;
  tax_amount?: number | string;
  service_charge_rate?: number | string;
  service_charge_amount?: number | string;
  rounding_amount?: number | string;
  total_amount: number | string;
  status: 'PENDING_PAYMENT_AT_CASHIER' | 'PAID' | 'CANCELLED' | 'EXPIRED';
  notes?: string | null;
  created_at: string;
  paid_at?: string | null;
  items?: OrderItem[];
  payments?: OrderPayment[];
}

export interface PrintJob {
  id: string;
  order_id: string;
  order_number: string;
  order_type: string;
  table_number?: string | null;
  doc_type: 'CHECKER_BAR' | 'CHECKER_KITCHEN' | 'VOID_BAR' | 'VOID_KITCHEN';
  target_ip: string;
  target_port: number;
  status: 'PENDING' | 'SENT' | 'FAILED';
  retry_count: number;
  error_message?: string | null;
  created_at: string;
  updated_at: string;
}

export interface MenuMatrixItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  cost: number;
  hasRecipe?: boolean;
  isEstimatedCost?: boolean;
  margin: number;
  quantity: number;
  revenue: number;
  quadrant: 'BINTANG' | 'POTENSIAL' | 'PEKERJA_KERAS' | 'EVALUASI';
  popularityPercentage: number;
}

export interface MenuMatrixResponse {
  products: MenuMatrixItem[];
  benchmarks: {
    averageMargin: number;
    averageQuantity: number;
    maxQuantity: number;
    totalProducts: number;
    unrecipiedCount?: number;
  };
}

export interface DirectCheckoutPayload {
  shiftId: string;
  tableId?: string | null;
  tableNumberFallback?: string | null;
  orderType: 'DINE_IN' | 'TAKEAWAY';
  customerId?: string | null;
  reservationId?: string | null;
  items: Array<{
    productId: string;
    variantId?: string | null;
    variantName?: string;
    quantity: number;
    notes?: string;
    modifiers?: string[];
  }>;
  payments?: Array<{
    method: 'CASH' | 'QRIS' | 'DEBIT_CARD' | 'BANK_TRANSFER';
    amount: number;
    cashReceived?: number;
    cashChange?: number;
    referenceNumber?: string;
  }>;
  paymentMethod?: 'CASH' | 'QRIS' | 'DEBIT_CARD' | 'BANK_TRANSFER';
  cashReceived?: number;
  cashChange?: number;
  referenceNumber?: string;
  discountAmount?: number;
  discountAuthorizerPin?: string;
  promoId?: string | null;
  promoCode?: string | null;
  referralCode?: string | null;
  redeemPoints?: number;
  claimedDownPayment?: number;
  heldOrderId?: string | null;
  notes?: string;
}

export interface HeldOrderPrintResult {
  success: boolean;
  alreadyPrinted?: boolean;
  message: string;
  data?: {
    heldOrder: HeldOrder | null;
    mode: 'RELAY_AGENT' | 'DIRECT_TCP' | 'CASHIER_ONLY' | string;
    barCount: number;
    kitchenCount: number;
    isAddition: boolean;
    printableTicket: any | null;
  };
}

export interface HeldOrder {
  id: string;
  holdCode?: string;
  heldAt: string;
  updatedAt?: string;
  orderType: 'DINE_IN' | 'TAKEAWAY';
  selectedTable: { id?: string; number: string } | null;
  customer: Customer | null;
  customerName?: string;
  takeawayName: string;
  orderNote: string;
  items: CartItem[];
  subtotal: number;
  discountAmount: number;
  promoId?: string | null;
  promoCode: string;
  referralCode?: string;
  referrerCustomerId?: string | null;
  redeemPoints?: number;
  claimedDownPayment: number;
  reservationId?: string | null;
  grandTotal: number;
  heldByUserId?: string | null;
  heldByName?: string | null;
}

// ==========================================
// ADMIN & OWNER REPORT / BACKOFFICE TYPES
// ==========================================

export interface DailySummary {
  date: string;
  fromDate?: string;
  toDate?: string;
  totalTransactions: number;
  grossSales?: number;
  netSales: number;
  totalCogs: number;
  totalDiscounts?: number;
  totalTax?: number;
  totalServiceCharge?: number;
  totalRounding?: number;
  totalDownPaymentClaimed?: number;
  totalCollected?: number;
  grossProfit: number;
  grossMarginPercentage: string;
  averageBasketSize: number;
  topProducts: Array<{
    name: string;
    total_qty: string | number;
    total_revenue: string | number;
  }>;
  dailyTrend?: Array<{
    date: string;
    revenue: number;
    count: number;
  }>;
  paymentBreakdown?: {
    cashAmount: number;
    cashCount: number;
    nonCashAmount: number;
    nonCashCount: number;
    byMethod?: Record<string, { amount: number; count: number }>;
    nonCashChannels?: Array<{ method: string; label: string; amount: number; count: number }>;
  };
  orderTypeBreakdown?: {
    dineInCount: number;
    takeawayCount: number;
  };
}

export interface HourlyHeatmapItem {
  hour: number;
  transactionCount: number;
  salesVolume: number;
}

export interface Ingredient {
  id: string;
  code: string;
  name: string;
  usage_unit: 'gram' | 'ml' | 'pcs';
  purchase_unit: string;
  conversion_rate: number;
  stock_actual: number;
  safe_stock: number;
  unit_cost: number;
  station?: 'BAR' | 'KITCHEN' | 'SHARED' | 'UNASSIGNED';
  is_active: boolean;
  is_low_stock?: boolean;
  is_out_of_stock?: boolean;
  updated_at?: string;
}

export interface ProductRecipeItem {
  id: string;
  product_id: string;
  variant_id?: string | null;
  ingredient_id: string;
  ingredient_name: string;
  ingredient_code: string;
  usage_unit: string;
  unit_cost: number;
  quantity: number;
  item_hpp: number;
  is_packaging_only: boolean;
}

export interface ProductRecipesResponse {
  recipes: ProductRecipeItem[];
  totalHpp: number;
  variantId?: string | null;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  email?: string | null;
  address?: string | null;
  payment_terms: string;
  is_active: boolean;
  created_at: string;
}

export interface PurchaseOrderItem {
  id: string;
  ingredient_id: string;
  ingredient_name: string;
  ingredient_code?: string;
  usage_unit?: string;
  purchase_unit?: string;
  unit_type?: string;
  conversion_rate?: number;
  ingredient_conversion_rate?: number;
  quantity: number;
  unit_cost: number;
  subtotal: number;
}

export interface PurchaseOrder {
  id: string;
  po_number: string;
  supplier_id: string;
  supplier_name: string;
  supplier_phone?: string;
  supplier_address?: string;
  status: 'DRAFT' | 'ORDERED' | 'RECEIVED' | 'CANCELLED';
  total_amount: number;
  payment_status: 'UNPAID' | 'PAID';
  payment_state?: 'UNPAID' | 'PARTIAL' | 'PAID';
  paid_amount?: number;
  due_date?: string | null;
  paid_at?: string | null;
  payment_method?: string | null;
  payment_notes?: string | null;
  paid_by_name?: string | null;
  notes?: string | null;
  ordered_by_user_id: string;
  ordered_by_name?: string;
  received_at?: string | null;
  created_at: string;
  items?: PurchaseOrderItem[];
}

export type PrinterDispatchMode = 'RELAY_AGENT' | 'DIRECT_TCP' | 'CASHIER_ONLY';
export type CashierConnectionMode = 'RAWBT' | 'WIFI_BRIDGE' | 'USB_BROWSER';

export interface PrintBridgeStatus {
  mode: PrinterDispatchMode;
  paperSize?: '58mm' | '80mm';
  cashierConnectionMode?: CashierConnectionMode;
  cashierPrinterIp?: string;
  cashierPrinterPort?: number;
  autoPrintReceipt?: boolean;
  openCashDrawerOnCash?: boolean;
  autoPrintBar: boolean;
  autoPrintKitchen: boolean;
  barPrinterIp: string;
  barPrinterPort: number;
  kitchenPrinterIp: string;
  kitchenPrinterPort: number;
  webhookConfigured: boolean;
  agentOnline: boolean;
  agentCount: number;
  agents: Array<{
    id: string;
    agentName: string;
    station: 'ALL' | 'BAR' | 'KITCHEN' | 'CASHIER';
    transport: 'SOCKET_IO' | 'HTTP_LONG_POLL';
    lastSeenAt: string;
  }>;
  printerStatuses?: Record<'BAR' | 'KITCHEN' | 'CASHIER', {
    station: 'BAR' | 'KITCHEN' | 'CASHIER';
    status: 'ONLINE' | 'ERROR' | 'AGENT_ONLINE' | 'OFFLINE' | 'UNKNOWN';
    online: boolean;
    agentOnline: boolean;
    transport: string;
    message: string | null;
    checkedAt: string | null;
  }>;
  pendingOrFailedCount: number;
}

export interface StoreSettings {
  id: string;
  store_name: string;
  tagline?: string;
  address?: string;
  phone?: string;
  receipt_footer?: string;
  rounding_rule: number;
  paper_size?: '58mm' | '80mm';
  tax_rate?: number;
  service_charge_rate?: number;
  auto_print_receipt?: boolean;
  auto_print_bar?: boolean;
  auto_print_kitchen?: boolean;
  cashier_printer_name?: string;
  cashier_connection_mode?: CashierConnectionMode;
  cashier_printer_ip?: string;
  cashier_printer_port?: number;
  open_cash_drawer_on_cash?: boolean;
  bar_printer_name?: string;
  kitchen_printer_name?: string;
  printer_dispatch_mode?: PrinterDispatchMode;
  bar_printer_ip?: string;
  bar_printer_port?: number;
  kitchen_printer_ip?: string;
  kitchen_printer_port?: number;
  print_webhook_url?: string | null;
  print_agent_token?: string;
  wifi_ssid?: string;
  wifi_password?: string;
  instagram?: string;
  attendance_lat?: number | null;
  attendance_lng?: number | null;
  attendance_radius_meters?: number;
  attendance_clock_in_time?: string;
  attendance_clock_out_time?: string;
  attendance_late_tolerance_minutes?: number;
  attendance_require_cafe_wifi?: boolean;
  attendance_allowed_ips?: string;
  attendance_min_face_match_pct?: number;
  attendance_max_gps_accuracy_meters?: number;
  referral_enabled?: boolean;
  referral_discount_type?: 'PERCENT' | 'FIXED_AMOUNT';
  referral_discount_value?: number;
  referral_max_discount?: number | null;
  referral_min_spend?: number;
  referral_points_per_10k?: number;
  referral_max_points_per_order?: number | null;
  loyalty_earn_spend_unit?: number;
  loyalty_point_value_idr?: number;
  qris_static_string?: string;
  qris_nmid?: string;
  qris_allowed_apps?: string;
  qris_use_unique_code?: boolean;
  qris_dynamic_enabled?: boolean;
  qris_notify_secret?: string;
  updated_at?: string;
}

export interface AuditLog {
  id: string;
  user_id?: string | null;
  actor_name?: string | null;
  actor_role?: string | null;
  action: string;
  target_table: string;
  target_id: string;
  details: any;
  created_at: string;
}

export interface ShiftAuditItem {
  id: string;
  cashier_id: string;
  cashier_name: string;
  shift_sequence?: number;
  previous_shift_id?: string | null;
  previous_cashier_name?: string | null;
  previous_shift_sequence?: number | null;
  opened_at: string;
  closed_at?: string | null;
  opening_cash: number;
  expected_opening_cash?: number | null;
  opening_cash_difference?: number | null;
  opening_notes?: string | null;
  opening_approved_by_name?: string | null;
  system_expected_cash?: number | null;
  blind_counted_cash?: number | null;
  cash_difference?: number | null;
  closing_notes?: string | null;
  approved_by_name?: string | null;
  status: 'OPEN' | 'CLOSED';
  total_orders: number;
  total_sales: number;
  cash_sales?: number;
  non_cash_sales?: number;
  total_cash_in?: number;
  total_cash_out?: number;
  total_non_cash_in?: number;
  total_non_cash_out?: number;
  movement_count: number;
  void_orders_count?: number;
  post_close_void_cash?: number;
  post_close_void_sales?: number;
}

export interface StaffUser {
  id: string;
  name: string;
  username: string;
  role: UserRole;
  has_pin: boolean;
  stock_access_enabled?: boolean;
  has_stock_pin?: boolean;
  has_face?: boolean;
  face_photo_url?: string | null;
  is_active: boolean;
  created_at: string;
}

export interface AttendanceConfig {
  storeName: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  clockInTime: string;
  clockOutTime: string;
  lateToleranceMinutes: number;
  requireCafeWifi?: boolean;
  minFaceMatchPct?: number;
  maxGpsAccuracyMeters?: number;
  shifts?: Array<{ number: 1 | 2 | 3 | 4; clockIn: string; clockOut: string }>;
  shiftWindowBeforeMinutes?: number;
  shiftWindowAfterMinutes?: number;
}

export interface AttendanceRecord {
  id: string;
  user_id: string;
  employee_name?: string;
  employee_username?: string;
  employee_role?: UserRole;
  registered_face_url?: string | null;
  work_date: string;
  clock_in: string;
  clock_out?: string | null;
  total_hours?: number | null;
  status: 'PRESENT' | 'LATE' | 'PERMIT' | 'SICK';
  shift_number?: 1 | 2 | 3 | 4 | null;
  scheduled_clock_in_time?: string | null;
  scheduled_clock_out_time?: string | null;
  late_minutes?: number;
  notes?: string | null;
  clock_in_photo?: string | null;
  clock_out_photo?: string | null;
  clock_in_lat?: number | null;
  clock_in_lng?: number | null;
  clock_out_lat?: number | null;
  clock_out_lng?: number | null;
  clock_in_distance_meters?: number | null;
  clock_out_distance_meters?: number | null;
  clock_in_within_radius?: boolean;
  clock_out_within_radius?: boolean | null;
  face_match_score?: number | null;
  clock_out_face_match_score?: number | null;
  clock_in_ip?: string | null;
  clock_out_ip?: string | null;
  clock_in_gps_accuracy?: number | null;
  clock_out_gps_accuracy?: number | null;
  is_gps_suspicious?: boolean;
  gps_anomaly_notes?: string | null;
}

