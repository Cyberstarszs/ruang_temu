-- SCHEMA DEFINITION FOR RUANG TEMU INTEGRATED CAFE MANAGEMENT SYSTEM
-- Target: PostgreSQL 16+

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. PENGGUNA & PERAN (OWNER, CASHIER, EMPLOYEE)
DO $$ BEGIN
    CREATE TYPE user_role AS ENUM ('OWNER', 'CASHIER', 'EMPLOYEE');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(100) NOT NULL,
    username VARCHAR(50) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role user_role NOT NULL DEFAULT 'CASHIER',
    pin_code VARCHAR(6) NULL, -- PIN 6 angka untuk otorisasi void & diskon oleh Owner
    face_descriptor JSONB NULL,
    face_photo_url TEXT NULL,
      stock_access_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      stock_access_pin_hash VARCHAR(255) NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 2. SIF KASIR & BLIND CLOSE RECONCILIATION
CREATE TABLE IF NOT EXISTS cashier_shifts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    cashier_id UUID NOT NULL REFERENCES users(id),
    shift_sequence INT NOT NULL DEFAULT 1,
    previous_shift_id UUID NULL REFERENCES cashier_shifts(id),
    opened_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    closed_at TIMESTAMP WITH TIME ZONE NULL,
    opening_cash NUMERIC(12, 2) NOT NULL DEFAULT 0,
    expected_opening_cash NUMERIC(12, 2) NOT NULL DEFAULT 0,
    opening_cash_difference NUMERIC(12, 2) NOT NULL DEFAULT 0,
    opening_notes TEXT NULL,
    opening_approved_by_manager_id UUID NULL REFERENCES users(id),
    system_expected_cash NUMERIC(12, 2) NULL,
    blind_counted_cash NUMERIC(12, 2) NULL,
    cash_difference NUMERIC(12, 2) NULL,
    closing_notes TEXT NULL,
    approved_by_manager_id UUID NULL REFERENCES users(id),
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED'))
);

-- 3. MEJA KAFE
DO $$ BEGIN
    CREATE TYPE table_status AS ENUM ('AVAILABLE', 'OCCUPIED', 'RESERVED', 'CLEANING');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS dining_tables (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    table_number VARCHAR(20) UNIQUE NOT NULL,
    area VARCHAR(50) NOT NULL DEFAULT 'Indoor',
    capacity INT NOT NULL DEFAULT 4,
    status table_status NOT NULL DEFAULT 'AVAILABLE',
    occupied_at TIMESTAMP WITH TIME ZONE NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 4. MASTER BAHAN BAKU
DO $$ BEGIN
    CREATE TYPE ingredient_unit AS ENUM ('gram', 'ml', 'pcs');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS ingredients (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code VARCHAR(50) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    usage_unit ingredient_unit NOT NULL,
    purchase_unit VARCHAR(50) NOT NULL,
    conversion_rate NUMERIC(10, 4) NOT NULL DEFAULT 1000,
    stock_actual NUMERIC(12, 3) NOT NULL DEFAULT 0,
    safe_stock NUMERIC(12, 3) NOT NULL DEFAULT 0,
    unit_cost NUMERIC(12, 4) NOT NULL DEFAULT 0,
    station VARCHAR(16) NOT NULL DEFAULT 'UNASSIGNED' CHECK (station IN ('BAR', 'KITCHEN', 'SHARED', 'UNASSIGNED')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 5. MASTER PRODUK & TARGET PRINTER
DO $$ BEGIN
    CREATE TYPE target_station_printer AS ENUM ('BAR_PRINTER', 'KITCHEN_PRINTER', 'NONE');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS product_categories (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(50) UNIQUE NOT NULL,
    default_print_target target_station_printer NOT NULL DEFAULT 'BAR_PRINTER',
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    sku VARCHAR(50) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    category VARCHAR(50) NOT NULL,
    price NUMERIC(12, 2) NOT NULL, -- Harga Bersih (Nett)
    image_url TEXT NULL,
    print_target target_station_printer NOT NULL DEFAULT 'BAR_PRINTER',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_force_sold_out BOOLEAN NOT NULL DEFAULT FALSE,
    is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 5B. VARIAN / PORSI PRODUK (HARGA & RESEP MASING-MASING VARIAN)
CREATE TABLE IF NOT EXISTS product_variants (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    name VARCHAR(60) NOT NULL,
    price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
    sort_order INT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 6. RESEP PRODUK (MEMBEDAKAN BAHAN RESEP VS KEMASAN TAKEAWAY, PER PRODUK / PER VARIAN)
CREATE TABLE IF NOT EXISTS product_recipes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    variant_id UUID NULL REFERENCES product_variants(id) ON DELETE CASCADE,
    ingredient_id UUID NOT NULL REFERENCES ingredients(id),
    quantity NUMERIC(10, 3) NOT NULL,
    is_packaging_only BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_recipes_base_unique
    ON product_recipes (product_id, ingredient_id) WHERE variant_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_product_recipes_variant_unique
    ON product_recipes (product_id, variant_id, ingredient_id) WHERE variant_id IS NOT NULL;

-- 7. KUSTOMISASI MODIFIERS
CREATE TABLE IF NOT EXISTS modifier_options (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id UUID NULL REFERENCES products(id) ON DELETE CASCADE,
    option_name VARCHAR(100) NOT NULL,
    price_adjustment NUMERIC(12, 2) NOT NULL DEFAULT 0,
    action_type VARCHAR(20) NOT NULL DEFAULT 'NONE', -- 'REPLACE', 'ADD', 'REMOVE'
    target_ingredient_id UUID NULL REFERENCES ingredients(id),
    substitute_ingredient_id UUID NULL REFERENCES ingredients(id),
    quantity_delta NUMERIC(10, 3) NOT NULL DEFAULT 0
);

-- 8. PELANGGAN & CRM
CREATE TABLE IF NOT EXISTS customers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    phone_number VARCHAR(20) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    tier VARCHAR(20) NOT NULL DEFAULT 'CLASSIC',
    loyalty_points INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 9. RESERVASI & UANG MUKA (DOWN PAYMENT)
CREATE TABLE IF NOT EXISTS reservations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    customer_name VARCHAR(100) NOT NULL,
    phone_number VARCHAR(20) NOT NULL,
    table_id UUID NOT NULL REFERENCES dining_tables(id),
    reservation_time TIMESTAMP WITH TIME ZONE NOT NULL,
    guest_count INT NOT NULL DEFAULT 2,
    down_payment_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    is_dp_claimed BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(20) NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN ('CONFIRMED', 'COMPLETED', 'CANCELLED')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 16. PROMOSI & VOUCHER LOYALITAS (Ditempatkan sebelum orders untuk relasi FK promo_id)
CREATE TABLE IF NOT EXISTS promos (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code VARCHAR(50) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    discount_type VARCHAR(20) NOT NULL CHECK (discount_type IN ('PERCENT', 'FIXED_AMOUNT', 'BOGO')),
    discount_value NUMERIC(12, 2) NOT NULL DEFAULT 0,
    min_spend NUMERIC(12, 2) NOT NULL DEFAULT 0,
    max_discount NUMERIC(12, 2) NULL,
    quota INT NULL,
    used_count INT NOT NULL DEFAULT 0,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 10. TRANSAKSI PESANAN
DO $$ BEGIN
    CREATE TYPE order_type AS ENUM ('DINE_IN', 'TAKEAWAY');
    CREATE TYPE order_status AS ENUM ('PENDING_PAYMENT_AT_CASHIER', 'PAID', 'CANCELLED', 'EXPIRED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS orders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_number VARCHAR(50) UNIQUE NOT NULL,
    queue_date DATE NULL,
    daily_queue_number INT NULL,
    shift_id UUID NOT NULL REFERENCES cashier_shifts(id),
    cashier_id UUID NULL REFERENCES users(id),
    table_id UUID NULL REFERENCES dining_tables(id),
    table_number_snapshot VARCHAR(50) NULL,
    customer_id UUID NULL REFERENCES customers(id),
    reservation_id UUID NULL REFERENCES reservations(id),
    promo_id UUID NULL REFERENCES promos(id) ON DELETE SET NULL,
    order_type order_type NOT NULL DEFAULT 'DINE_IN',
    subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0,
    discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    redeemed_points INT NOT NULL DEFAULT 0,
    points_discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    claimed_down_payment NUMERIC(12, 2) NOT NULL DEFAULT 0,
    tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 0,
    tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    service_charge_rate NUMERIC(5, 2) NOT NULL DEFAULT 0,
    service_charge_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    rounding_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_hpp NUMERIC(12, 2) NOT NULL DEFAULT 0,
    status order_status NOT NULL DEFAULT 'PENDING_PAYMENT_AT_CASHIER',
    notes TEXT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    paid_at TIMESTAMP WITH TIME ZONE NULL
);

-- 10B. PESANAN DITAHAN (HELD / PARKED ORDERS LINTAS SHIFT & LINTAS HARI)
CREATE TABLE IF NOT EXISTS held_orders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    hold_code VARCHAR(30) UNIQUE NOT NULL,
    order_type order_type NOT NULL DEFAULT 'DINE_IN',
    selected_table JSONB NULL,
    customer_id UUID NULL REFERENCES customers(id) ON DELETE SET NULL,
    customer_name VARCHAR(100) NULL,
    customer_snapshot JSONB NULL,
    takeaway_name VARCHAR(100) NULL,
    order_note TEXT NULL,
    items JSONB NOT NULL,
    subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0,
    discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    promo_id UUID NULL REFERENCES promos(id) ON DELETE SET NULL,
    promo_code VARCHAR(50) NULL,
    redeem_points INT NOT NULL DEFAULT 0,
    claimed_down_payment NUMERIC(12, 2) NOT NULL DEFAULT 0,
    reservation_id UUID NULL REFERENCES reservations(id) ON DELETE SET NULL,
    grand_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'HELD' CHECK (status IN ('HELD', 'PAID', 'CANCELLED')),
    paid_order_id UUID NULL REFERENCES orders(id) ON DELETE SET NULL,
    held_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    held_by_name VARCHAR(100) NULL,
    held_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    paid_at TIMESTAMP WITH TIME ZONE NULL
);

CREATE INDEX IF NOT EXISTS idx_held_orders_status_held_at
    ON held_orders (status, held_at DESC);

CREATE TABLE IF NOT EXISTS order_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES products(id),
    variant_id UUID NULL REFERENCES product_variants(id) ON DELETE SET NULL,
    variant_name_snapshot VARCHAR(60) NULL,
    product_name_snapshot VARCHAR(100) NOT NULL,
    quantity INT NOT NULL CHECK (quantity > 0),
    unit_price_snapshot NUMERIC(12, 2) NOT NULL,
    unit_hpp_snapshot NUMERIC(12, 2) NOT NULL,
    subtotal NUMERIC(12, 2) NOT NULL,
    print_target target_station_printer NOT NULL,
    item_notes TEXT NULL,
    selected_modifiers JSONB NULL
);

-- 11. PEMBAYARAN TRANSAKSI (MENDUKUNG SPLIT PAYMENT)
DO $$ BEGIN
    CREATE TYPE payment_method_enum AS ENUM ('CASH', 'QRIS', 'DEBIT_CARD', 'BANK_TRANSFER');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS order_payments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    payment_method payment_method_enum NOT NULL,
    amount_paid NUMERIC(12, 2) NOT NULL,
    cash_received NUMERIC(12, 2) NULL,
    cash_change NUMERIC(12, 2) NULL,
    reference_number VARCHAR(100) NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 12. ANTREAN CETAK TAHAN GAGAL (PRINT QUEUE)
DO $$ BEGIN
    CREATE TYPE print_job_status AS ENUM ('PENDING', 'SENT', 'FAILED');
    CREATE TYPE print_doc_type AS ENUM ('CHECKER_BAR', 'CHECKER_KITCHEN', 'VOID_BAR', 'VOID_KITCHEN', 'RECEIPT_CASHIER', 'CASH_DRAWER');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS print_queue (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    doc_type print_doc_type NOT NULL,
    target_ip VARCHAR(50) NOT NULL,
    target_port INT NOT NULL DEFAULT 9100,
    payload_escpos BYTEA NOT NULL,
    status print_job_status NOT NULL DEFAULT 'PENDING',
    retry_count INT NOT NULL DEFAULT 0,
    error_message TEXT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 13. MUTASI STOK
CREATE TABLE IF NOT EXISTS stock_movements (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    ingredient_id UUID NOT NULL REFERENCES ingredients(id),
    movement_type VARCHAR(30) NOT NULL,
    quantity_change NUMERIC(12, 3) NOT NULL,
    resulting_balance NUMERIC(12, 3) NOT NULL,
    reference_id VARCHAR(100) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 14. BUKU KAS OPERASIONAL (PETTY CASH & MUTASI NON-TUNAI)
CREATE TABLE IF NOT EXISTS cash_movements (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    shift_id UUID NOT NULL REFERENCES cashier_shifts(id),
    type VARCHAR(20) NOT NULL CHECK (type IN ('CASH_IN', 'CASH_OUT')),
    payment_channel VARCHAR(20) NOT NULL DEFAULT 'CASH' CHECK (payment_channel IN ('CASH', 'NON_CASH')),
    category VARCHAR(50) NOT NULL,
    description TEXT NOT NULL,
    amount NUMERIC(12, 2) NOT NULL,
    receipt_url TEXT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 14B. RUMAH KAS / LEDGER AKUN KAS
CREATE TABLE IF NOT EXISTS cash_accounts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code VARCHAR(100) UNIQUE NOT NULL,
    name VARCHAR(150) NOT NULL,
    account_type VARCHAR(20) NOT NULL CHECK (account_type IN ('HOUSE', 'OWNER', 'CASHIER', 'BANK', 'QRIS')),
    owner_id UUID NULL REFERENCES users(id),
    shift_id UUID NULL REFERENCES cashier_shifts(id),
    opening_balance NUMERIC(14,2) NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS cash_transfers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    source_account_id UUID NOT NULL REFERENCES cash_accounts(id),
    destination_account_id UUID NOT NULL REFERENCES cash_accounts(id),
    amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
    category VARCHAR(50) NOT NULL DEFAULT 'TRANSFER_INTERNAL',
    description TEXT NOT NULL,
    performed_by UUID NULL REFERENCES users(id),
    receipt_url TEXT NULL,
    reference_type VARCHAR(50) NULL,
    reference_id VARCHAR(150) NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (source_account_id <> destination_account_id),
    UNIQUE (reference_type, reference_id)
);
CREATE TABLE IF NOT EXISTS cash_ledger_entries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    account_id UUID NOT NULL REFERENCES cash_accounts(id),
    direction VARCHAR(10) NOT NULL CHECK (direction IN ('IN', 'OUT')),
    amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
    category VARCHAR(50) NOT NULL,
    description TEXT NOT NULL,
    transfer_id UUID NULL REFERENCES cash_transfers(id) ON DELETE SET NULL,
    performed_by UUID NULL REFERENCES users(id),
    receipt_url TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cash_expense_requests (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    requested_by UUID NOT NULL REFERENCES users(id),
    source_account_id UUID NOT NULL REFERENCES cash_accounts(id),
    amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
    category VARCHAR(50) NOT NULL,
    description TEXT NOT NULL,
    receipt_url TEXT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    approved_by UUID NULL REFERENCES users(id),
    approved_at TIMESTAMPTZ NULL,
    rejection_reason TEXT NULL,
    cash_ledger_entry_id UUID NULL REFERENCES cash_ledger_entries(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_cash_expense_requests_status_created
    ON cash_expense_requests(status, created_at DESC);

-- 14C. PAYROLL DAN KASBON KARYAWAN
CREATE TABLE IF NOT EXISTS employee_pay_rates (
    user_id UUID PRIMARY KEY REFERENCES users(id),
    hourly_rate NUMERIC(12,2) NOT NULL CHECK (hourly_rate > 0),
    updated_by UUID NULL REFERENCES users(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS payroll_periods (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    period_month DATE NOT NULL UNIQUE,
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PAID')),
    created_by UUID NULL REFERENCES users(id),
    paid_by UUID NULL REFERENCES users(id),
    paid_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS payroll_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    payroll_period_id UUID NOT NULL REFERENCES payroll_periods(id),
    user_id UUID NOT NULL REFERENCES users(id),
    total_hours NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (total_hours >= 0),
    hourly_rate_snapshot NUMERIC(12,2) NOT NULL CHECK (hourly_rate_snapshot > 0),
    base_amount NUMERIC(14,2) NOT NULL CHECK (base_amount >= 0),
    commission_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (commission_amount >= 0),
    advance_deduction NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (advance_deduction >= 0),
    net_amount NUMERIC(14,2) NOT NULL CHECK (net_amount >= 0),
    cash_ledger_entry_id UUID NULL REFERENCES cash_ledger_entries(id),
    UNIQUE (payroll_period_id, user_id)
);
CREATE TABLE IF NOT EXISTS employee_cash_advances (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id),
    amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
    outstanding_amount NUMERIC(14,2) NOT NULL CHECK (outstanding_amount >= 0 AND outstanding_amount <= amount),
    description TEXT NOT NULL,
    cash_ledger_entry_id UUID NULL REFERENCES cash_ledger_entries(id),
    created_by UUID NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS payroll_advance_deductions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    payroll_item_id UUID NOT NULL REFERENCES payroll_items(id),
    cash_advance_id UUID NOT NULL REFERENCES employee_cash_advances(id),
    amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (payroll_item_id, cash_advance_id)
);
CREATE INDEX IF NOT EXISTS idx_payroll_items_period ON payroll_items(payroll_period_id, user_id);
CREATE INDEX IF NOT EXISTS idx_employee_advances_user_date ON employee_cash_advances(user_id, created_at, id);
CREATE INDEX IF NOT EXISTS idx_payroll_deductions_advance ON payroll_advance_deductions(cash_advance_id);

-- 15. AUDIT LOG LENGKAP
CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NULL REFERENCES users(id),
    action VARCHAR(50) NOT NULL,
    target_table VARCHAR(50) NOT NULL,
    target_id VARCHAR(100) NOT NULL,
    details JSONB NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 17. PEMASOK & PEMBELIAN (PURCHASING)
CREATE TABLE IF NOT EXISTS suppliers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(100) NOT NULL,
    phone VARCHAR(20) NOT NULL,
    email VARCHAR(100) NULL,
    address TEXT NULL,
    payment_terms VARCHAR(50) DEFAULT 'CASH',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS purchase_orders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    po_number VARCHAR(50) UNIQUE NOT NULL,
    supplier_id UUID NOT NULL REFERENCES suppliers(id),
    status VARCHAR(20) NOT NULL DEFAULT 'ORDERED' CHECK (status IN ('DRAFT', 'ORDERED', 'RECEIVED', 'CANCELLED')),
    total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    payment_status VARCHAR(20) NOT NULL DEFAULT 'UNPAID' CHECK (payment_status IN ('UNPAID', 'PAID')),
    paid_at TIMESTAMP WITH TIME ZONE NULL,
    payment_method VARCHAR(30) NULL,
    paid_by_user_id UUID NULL REFERENCES users(id),
    payment_notes TEXT NULL,
    notes TEXT NULL,
    ordered_by_user_id UUID NOT NULL REFERENCES users(id),
    received_at TIMESTAMP WITH TIME ZONE NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS purchase_order_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    ingredient_id UUID NOT NULL REFERENCES ingredients(id),
    quantity NUMERIC(10, 3) NOT NULL,
    unit_cost NUMERIC(12, 4) NOT NULL,
    subtotal NUMERIC(12, 2) NOT NULL,
    unit_type VARCHAR(20) NOT NULL DEFAULT 'PURCHASE_UNIT',
    conversion_rate NUMERIC(10, 4) NOT NULL DEFAULT 1,
    conversion_rate_snapshot NUMERIC(10, 4) NOT NULL DEFAULT 1
);

-- 18. ABSENSI KARYAWAN
CREATE TABLE IF NOT EXISTS employee_attendances (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id),
    work_date DATE NOT NULL DEFAULT CURRENT_DATE,
    clock_in TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    clock_out TIMESTAMP WITH TIME ZONE NULL,
    total_hours NUMERIC(5, 2) NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PRESENT' CHECK (status IN ('PRESENT', 'LATE', 'PERMIT', 'SICK')),
    shift_number SMALLINT NULL,
    scheduled_clock_in_time VARCHAR(5) NULL,
    scheduled_clock_out_time VARCHAR(5) NULL,
    notes TEXT NULL,
    clock_in_photo TEXT NULL,
    clock_out_photo TEXT NULL,
    clock_in_lat NUMERIC(10, 7) NULL,
    clock_in_lng NUMERIC(10, 7) NULL,
    clock_out_lat NUMERIC(10, 7) NULL,
    clock_out_lng NUMERIC(10, 7) NULL,
    clock_in_distance_meters NUMERIC(8, 2) NULL,
    clock_out_distance_meters NUMERIC(8, 2) NULL,
    clock_in_within_radius BOOLEAN NOT NULL DEFAULT TRUE,
    clock_out_within_radius BOOLEAN NULL,
    late_minutes INT NOT NULL DEFAULT 0,
    face_match_score NUMERIC(5, 3) NULL,
    clock_out_face_match_score NUMERIC(5, 3) NULL,
    UNIQUE(user_id, work_date)
);

-- 19. PENGATURAN TOKO (STORE SETTINGS)
CREATE TABLE IF NOT EXISTS store_settings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    store_name VARCHAR(100) NOT NULL DEFAULT 'RUANG TEMU',
    tagline VARCHAR(100) DEFAULT 'Coffee, Eatery, Community',
    address TEXT DEFAULT 'Jl. Raya Pamekasan No. 24, Madura',
    phone VARCHAR(20) DEFAULT '081234567890',
    instagram VARCHAR(100) DEFAULT '@ruangtemu.cafe',
    wifi_ssid VARCHAR(100) DEFAULT 'Ruang Temu Cafe',
    wifi_password VARCHAR(100) DEFAULT '',
    receipt_footer TEXT DEFAULT 'Terima kasih telah berkunjung ke Ruang Temu! Follow IG: @ruangtemu.cafe',
    rounding_rule INT NOT NULL DEFAULT 100,
    paper_size VARCHAR(10) NOT NULL DEFAULT '80mm',
    tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 0,
    service_charge_rate NUMERIC(5, 2) NOT NULL DEFAULT 0,
    auto_print_receipt BOOLEAN NOT NULL DEFAULT TRUE,
    auto_print_bar BOOLEAN NOT NULL DEFAULT TRUE,
    auto_print_kitchen BOOLEAN NOT NULL DEFAULT TRUE,
    cashier_printer_name VARCHAR(100) DEFAULT 'VSC TM-80UW 80mm',
    bar_printer_name VARCHAR(100) DEFAULT 'Printer Bar Checker',
    kitchen_printer_name VARCHAR(100) DEFAULT 'Printer Dapur Checker',
    attendance_lat NUMERIC(10, 7) NULL DEFAULT -7.160500,
    attendance_lng NUMERIC(10, 7) NULL DEFAULT 113.479500,
    attendance_radius_meters INT NOT NULL DEFAULT 100,
    attendance_clock_in_time VARCHAR(5) NOT NULL DEFAULT '09:00',
    attendance_clock_out_time VARCHAR(5) NOT NULL DEFAULT '17:00',
    attendance_late_tolerance_minutes INT NOT NULL DEFAULT 15,
    attendance_shift1_clock_in_time VARCHAR(5) NOT NULL DEFAULT '08:00',
    attendance_shift1_clock_out_time VARCHAR(5) NOT NULL DEFAULT '16:00',
    attendance_shift2_clock_in_time VARCHAR(5) NOT NULL DEFAULT '17:00',
    attendance_shift2_clock_out_time VARCHAR(5) NOT NULL DEFAULT '00:00',
    attendance_shift3_clock_in_time VARCHAR(5) NOT NULL DEFAULT '19:00',
    attendance_shift3_clock_out_time VARCHAR(5) NOT NULL DEFAULT '02:00',
    attendance_shift4_clock_in_time VARCHAR(5) NOT NULL DEFAULT '11:00',
    attendance_shift4_clock_out_time VARCHAR(5) NOT NULL DEFAULT '18:00',
    attendance_shift_window_before_minutes INT NOT NULL DEFAULT 60,
    attendance_shift_window_after_minutes INT NOT NULL DEFAULT 60,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Schema Additions & Upgrades
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS instagram VARCHAR(100) DEFAULT '@ruangtemu.cafe';
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS wifi_ssid VARCHAR(100) DEFAULT 'Ruang Temu Cafe';
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS wifi_password VARCHAR(100) DEFAULT '';
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS paper_size VARCHAR(10) NOT NULL DEFAULT '58mm';
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 0;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS service_charge_rate NUMERIC(5, 2) NOT NULL DEFAULT 0;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS auto_print_receipt BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS auto_print_bar BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS auto_print_kitchen BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE cash_movements ADD COLUMN IF NOT EXISTS receipt_url TEXT NULL;
ALTER TABLE promos ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS promo_id UUID NULL REFERENCES promos(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS service_charge_rate NUMERIC(5, 2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS service_charge_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS rounding_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS paid_at TIMESTAMP WITH TIME ZONE NULL;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS payment_method VARCHAR(30) NULL;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS paid_by_user_id UUID NULL REFERENCES users(id);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS payment_notes TEXT NULL;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS due_date DATE NULL;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS payment_state VARCHAR(20) NOT NULL DEFAULT 'UNPAID';

CREATE TABLE IF NOT EXISTS purchase_order_payments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    payment_method VARCHAR(30) NOT NULL,
    paid_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    paid_by_user_id UUID NULL REFERENCES users(id),
    notes TEXT NULL,
    receipt_url TEXT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_purchase_order_payments_po ON purchase_order_payments(purchase_order_id, paid_at DESC);
ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS unit_type VARCHAR(20) NOT NULL DEFAULT 'PURCHASE_UNIT';
ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS conversion_rate NUMERIC(10, 4) NOT NULL DEFAULT 1;
ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS conversion_rate_snapshot NUMERIC(10, 4) NOT NULL DEFAULT 1;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS cashier_printer_name VARCHAR(100) DEFAULT 'Printer Kasir';
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS bar_printer_name VARCHAR(100) DEFAULT 'Printer Bar Checker';
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS kitchen_printer_name VARCHAR(100) DEFAULT 'Printer Dapur Checker';

ALTER TABLE orders ADD COLUMN IF NOT EXISTS promo_id UUID NULL REFERENCES promos(id);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS service_charge_rate NUMERIC(5, 2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS service_charge_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS rounding_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;

ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS unit_type VARCHAR(20) NOT NULL DEFAULT 'PURCHASE_UNIT';
ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS conversion_rate NUMERIC(10, 3) NOT NULL DEFAULT 1;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS redeemed_points INT NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS points_discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;

-- Kontrol Saldo Antar-Shift (Handover Shift 1 -> Shift 2)
ALTER TABLE cashier_shifts ADD COLUMN IF NOT EXISTS shift_sequence INT NOT NULL DEFAULT 1;
ALTER TABLE cashier_shifts ADD COLUMN IF NOT EXISTS previous_shift_id UUID NULL REFERENCES cashier_shifts(id);
ALTER TABLE cashier_shifts ADD COLUMN IF NOT EXISTS expected_opening_cash NUMERIC(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE cashier_shifts ADD COLUMN IF NOT EXISTS opening_cash_difference NUMERIC(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE cashier_shifts ADD COLUMN IF NOT EXISTS opening_notes TEXT NULL;
ALTER TABLE cashier_shifts ADD COLUMN IF NOT EXISTS opening_approved_by_manager_id UUID NULL REFERENCES users(id);
ALTER TABLE cash_movements ADD COLUMN IF NOT EXISTS payment_channel VARCHAR(20) NOT NULL DEFAULT 'CASH';

-- Kontrol Keamanan Absensi Anti-Fake GPS & Akurasi Presensi
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS attendance_require_cafe_wifi BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS attendance_allowed_ips TEXT NOT NULL DEFAULT '192.168.0.,192.168.1.,127.0.0.1,::1';
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS attendance_min_face_match_pct INT NOT NULL DEFAULT 78;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS attendance_max_gps_accuracy_meters INT NOT NULL DEFAULT 100;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS qris_dynamic_enabled BOOLEAN NOT NULL DEFAULT TRUE;

-- Guard against duplicate concurrent OPEN shifts per cashier while staying safe on legacy DBs
DO $$ BEGIN
    CREATE UNIQUE INDEX idx_cashier_shifts_one_open_per_cashier
        ON cashier_shifts (cashier_id)
        WHERE status = 'OPEN';
EXCEPTION
    WHEN duplicate_table OR duplicate_object THEN null;
    WHEN unique_violation THEN null;
END $$;

-- Program Referal Member & Riwayat Poin Referal
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS referral_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS referral_discount_type VARCHAR(20) NOT NULL DEFAULT 'PERCENT';
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS referral_discount_value NUMERIC(12, 2) NOT NULL DEFAULT 10;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS referral_max_discount NUMERIC(12, 2) NOT NULL DEFAULT 15000;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS referral_min_spend NUMERIC(12, 2) NOT NULL DEFAULT 30000;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS referral_points_per_10k INT NOT NULL DEFAULT 1;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS referral_max_points_per_order INT NULL;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS loyalty_earn_spend_unit NUMERIC(12, 2) NOT NULL DEFAULT 10000;
ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS loyalty_point_value_idr NUMERIC(12, 2) NOT NULL DEFAULT 100;

ALTER TABLE customers ADD COLUMN IF NOT EXISTS referral_code VARCHAR(30) NULL;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS referred_by_customer_id UUID NULL REFERENCES customers(id) ON DELETE SET NULL;

ALTER TABLE orders ADD COLUMN IF NOT EXISTS referrer_customer_id UUID NULL REFERENCES customers(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS referral_code_used VARCHAR(30) NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS referral_discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS referral_points_awarded INT NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS loyalty_points_earned INT NULL;

ALTER TABLE held_orders ADD COLUMN IF NOT EXISTS referral_code VARCHAR(30) NULL;
ALTER TABLE held_orders ADD COLUMN IF NOT EXISTS referrer_customer_id UUID NULL REFERENCES customers(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS referral_transactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    order_number VARCHAR(30) NOT NULL,
    referrer_customer_id UUID NULL REFERENCES customers(id) ON DELETE SET NULL,
    referrer_name_snapshot VARCHAR(100) NOT NULL,
    referred_customer_id UUID NULL REFERENCES customers(id) ON DELETE SET NULL,
    referred_name_snapshot VARCHAR(100) NULL,
    referral_code VARCHAR(30) NOT NULL,
    order_subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0,
    net_spend NUMERIC(12, 2) NOT NULL DEFAULT 0,
    discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    points_awarded INT NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'AWARDED' CHECK (status IN ('AWARDED', 'REVERSED')),
    reversed_at TIMESTAMP WITH TIME ZONE NULL,
    reversed_reason TEXT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(order_id)
);

-- Live music revenue share events and their locked payout snapshot.
CREATE TABLE IF NOT EXISTS live_music_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    performer_name VARCHAR(160) NOT NULL,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    share_rate NUMERIC(5, 2) NOT NULL CHECK (share_rate > 0 AND share_rate <= 100),
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'PAID', 'CANCELLED')),
    payout_basis_amount NUMERIC(12, 2) NULL,
    payout_amount NUMERIC(12, 2) NULL,
    payout_cash_movement_id UUID NULL REFERENCES cash_movements(id) ON DELETE SET NULL,
    receipt_url TEXT NULL,
    created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    paid_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_live_music_events_period ON live_music_events (starts_at, ends_at);
