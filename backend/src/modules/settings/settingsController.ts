import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { pool } from '../../config/database';
import { extractClientIp } from '../attendance/attendanceController';
import { DEFAULT_QRIS_STATIC, extractQrisNmid, toDynamicQris, withQrisNmid } from '../../utils/qrisEngine';

export const VALID_PRINTER_DISPATCH_MODES = [
  'RELAY_AGENT',
  'WEBHOOK',
  'DIRECT_TCP',
  'CASHIER_ONLY',
] as const;
export type PrinterDispatchMode = (typeof VALID_PRINTER_DISPATCH_MODES)[number];

export const VALID_CASHIER_CONNECTION_MODES = [
  'RAWBT',
  'WIFI_BRIDGE',
  'USB_BROWSER',
] as const;
export type CashierConnectionMode = (typeof VALID_CASHIER_CONNECTION_MODES)[number];

function isValidCashierConnectionMode(val: unknown): val is CashierConnectionMode {
  return typeof val === 'string' && (VALID_CASHIER_CONNECTION_MODES as readonly string[]).includes(val);
}

function isValidPrinterMode(val: unknown): val is PrinterDispatchMode {
  return typeof val === 'string' && (VALID_PRINTER_DISPATCH_MODES as readonly string[]).includes(val);
}

function parsePrinterPort(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const num = Number(val);
  if (!Number.isInteger(num) || num < 1 || num > 65535) {
    throw new Error('Port printer harus berupa angka bulat antara 1 sampai 65535.');
  }
  return num;
}

function parsePrinterIp(val: unknown, label: string): string | undefined {
  if (val === undefined) return undefined;
  if (typeof val !== 'string') throw new Error(`Alamat IP/host ${label} tidak valid.`);
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 64 || /\s/.test(trimmed)) {
    throw new Error(`Alamat IP/host ${label} tidak boleh kosong atau mengandung spasi.`);
  }
  return trimmed;
}

function parseWebhookUrl(val: unknown): string | null | undefined {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val !== 'string') throw new Error('URL Webhook printer tidak valid.');
  const trimmed = val.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Format URL Webhook printer tidak valid.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('URL Webhook printer harus diawali http:// atau https://.');
  }
  const host = parsed.hostname.toLowerCase();
  if (host.startsWith('169.254.') || host === 'metadata.google.internal') {
    throw new Error('URL Webhook printer tidak boleh mengarah ke alamat metadata internal.');
  }
  return trimmed;
}

// 1. GET STORE SETTINGS
export async function getSettings(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    let result = await pool.query(`SELECT * FROM store_settings LIMIT 1`);
    
    // Auto-create default settings if table is empty
    if (result.rows.length === 0) {
      const initialToken = crypto.randomBytes(24).toString('hex');
      result = await pool.query(`
        INSERT INTO store_settings (store_name, tagline, address, phone, receipt_footer, rounding_rule, print_agent_token)
        VALUES ('RUANG TEMU', 'Coffee, Eatery, Community', 'Jl. Raya Pamekasan No. 24, Madura', '081234567890', 'Terima kasih telah berkunjung ke Ruang Temu! Follow IG: @ruangtemu.cafe', 100, $1)
        RETURNING *
      `, [initialToken]);
    }

    const row = result.rows[0];
    row.qris_nmid = extractQrisNmid(row.qris_static_string || DEFAULT_QRIS_STATIC);
    const role = req.user?.role;

    if (role === 'OWNER') {
      const clientIp = extractClientIp(req);
      const ipParts = clientIp.split('.');
      const suggestedSubnet = ipParts.length === 4 ? `${ipParts[0]}.${ipParts[1]}.${ipParts[2]}.` : clientIp;
      res.json({
        success: true,
        data: row,
        meta: {
          clientIp,
          suggestedSubnet,
        },
      });
      return;
    }

    const publicSafeData: Record<string, any> = {
      id: row.id,
      store_name: row.store_name,
      tagline: row.tagline,
      address: row.address,
      phone: row.phone,
      instagram: row.instagram,
      tax_rate: row.tax_rate,
      service_charge_rate: row.service_charge_rate,
      rounding_rule: row.rounding_rule,
      paper_size: row.paper_size,
      receipt_footer: row.receipt_footer,
      wifi_ssid: row.wifi_ssid,
      cashier_printer_name: row.cashier_printer_name,
      cashier_connection_mode: row.cashier_connection_mode || 'RAWBT',
      cashier_printer_ip: row.cashier_printer_ip || '192.168.1.199',
      cashier_printer_port: Number(row.cashier_printer_port || 9100),
      open_cash_drawer_on_cash: row.open_cash_drawer_on_cash !== false,
      bar_printer_name: row.bar_printer_name,
      kitchen_printer_name: row.kitchen_printer_name,
      printer_dispatch_mode: row.printer_dispatch_mode,
      referral_enabled: row.referral_enabled !== false,
      referral_discount_type: row.referral_discount_type || 'PERCENT',
      referral_discount_value: Number(row.referral_discount_value ?? 10),
      referral_max_discount:
        row.referral_max_discount !== null && row.referral_max_discount !== undefined
          ? Number(row.referral_max_discount)
          : null,
      referral_min_spend: Number(row.referral_min_spend ?? 30000),
      referral_points_per_10k: Number(row.referral_points_per_10k ?? 1),
      referral_max_points_per_order:
        row.referral_max_points_per_order !== null && row.referral_max_points_per_order !== undefined
          ? Number(row.referral_max_points_per_order)
          : null,
      loyalty_earn_spend_unit:
        row.loyalty_earn_spend_unit !== null && row.loyalty_earn_spend_unit !== undefined
          ? Number(row.loyalty_earn_spend_unit)
          : 10000,
      loyalty_point_value_idr:
        row.loyalty_point_value_idr !== null && row.loyalty_point_value_idr !== undefined
          ? Number(row.loyalty_point_value_idr)
          : 100,
      qris_dynamic_enabled: row.qris_dynamic_enabled !== false,
    };

    if (role === 'CASHIER') {
      Object.assign(publicSafeData, {
        wifi_password: row.wifi_password,
        auto_print_receipt: row.auto_print_receipt,
        auto_print_bar: row.auto_print_bar,
        auto_print_kitchen: row.auto_print_kitchen,
        cashier_printer_name: row.cashier_printer_name,
        cashier_connection_mode: row.cashier_connection_mode || 'RAWBT',
        cashier_printer_ip: row.cashier_printer_ip || '192.168.1.199',
        cashier_printer_port: Number(row.cashier_printer_port || 9100),
        open_cash_drawer_on_cash: row.open_cash_drawer_on_cash !== false,
        bar_printer_name: row.bar_printer_name,
        kitchen_printer_name: row.kitchen_printer_name,
        printer_dispatch_mode: row.printer_dispatch_mode,
      });
    }

    res.json({
      success: true,
      data: publicSafeData,
    });
  } catch (err) {
    next(err);
  }
}

// 2. UPDATE STORE SETTINGS (Owner/Manager only)
export async function updateSettings(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const {
      store_name,
      tagline,
      address,
      phone,
      receipt_footer,
      rounding_rule,
      paper_size,
      tax_rate,
      service_charge_rate,
      auto_print_receipt,
      auto_print_bar,
      auto_print_kitchen,
      cashier_printer_name,
      bar_printer_name,
      kitchen_printer_name,
      wifi_ssid,
      wifi_password,
      instagram,
      attendance_lat,
      attendance_lng,
      attendance_radius_meters,
      attendance_clock_in_time,
      attendance_clock_out_time,
      attendance_late_tolerance_minutes,
      attendance_shift1_clock_in_time,
      attendance_shift1_clock_out_time,
      attendance_shift2_clock_in_time,
      attendance_shift2_clock_out_time,
      attendance_shift3_clock_in_time,
      attendance_shift3_clock_out_time,
      attendance_shift4_clock_in_time,
      attendance_shift4_clock_out_time,
      attendance_shift_window_before_minutes,
      attendance_shift_window_after_minutes,
      attendance_require_cafe_wifi,
      attendance_allowed_ips,
      attendance_min_face_match_pct,
      attendance_max_gps_accuracy_meters,
      printer_dispatch_mode,
      cashier_connection_mode,
      cashier_printer_ip,
      cashier_printer_port,
      open_cash_drawer_on_cash,
      bar_printer_ip,
      bar_printer_port,
      kitchen_printer_ip,
      kitchen_printer_port,
      print_webhook_url,
      regenerate_agent_token,
      qris_static_string,
      qris_nmid,
      qris_allowed_apps,
      qris_use_unique_code,
      regenerate_qris_secret,
      referral_enabled,
      referral_discount_type,
      referral_discount_value,
      referral_max_discount,
      referral_min_spend,
      referral_points_per_10k,
      referral_max_points_per_order,
      loyalty_earn_spend_unit,
      loyalty_point_value_idr,
      qris_dynamic_enabled,
    } = req.body;
    const userId = req.user?.id;

    if (printer_dispatch_mode !== undefined && !isValidPrinterMode(printer_dispatch_mode)) {
      res.status(400).json({
        success: false,
        message: `Mode pengiriman printer harus salah satu dari: ${VALID_PRINTER_DISPATCH_MODES.join(', ')}.`,
      });
      return;
    }

    if (tax_rate !== undefined && (!Number.isFinite(Number(tax_rate)) || Number(tax_rate) < 0 || Number(tax_rate) > 100)) {
      res.status(400).json({ success: false, message: 'Tarif pajak harus antara 0% sampai 100%.' });
      return;
    }
    if (service_charge_rate !== undefined && (!Number.isFinite(Number(service_charge_rate)) || Number(service_charge_rate) < 0 || Number(service_charge_rate) > 100)) {
      res.status(400).json({ success: false, message: 'Service charge harus antara 0% sampai 100%.' });
      return;
    }
    if (rounding_rule !== undefined && ![1, 100, 500, 1000].includes(Number(rounding_rule))) {
      res.status(400).json({ success: false, message: 'Aturan pembulatan harus 1, 100, 500, atau 1000.' });
      return;
    }
    if (paper_size !== undefined && !['58mm', '80mm'].includes(String(paper_size))) {
      res.status(400).json({ success: false, message: 'Ukuran kertas struk harus 58mm atau 80mm.' });
      return;
    }

    if (cashier_connection_mode !== undefined && !isValidCashierConnectionMode(cashier_connection_mode)) {
      res.status(400).json({
        success: false,
        message: `Mode koneksi printer kasir harus salah satu dari: ${VALID_CASHIER_CONNECTION_MODES.join(', ')}.`,
      });
      return;
    }

    let parsedCashierIp: string | undefined;
    let parsedCashierPort: number | undefined;
    let parsedBarIp: string | undefined;
    let parsedBarPort: number | undefined;
    let parsedKitchenIp: string | undefined;
    let parsedKitchenPort: number | undefined;
    let parsedWebhookUrl: string | null | undefined;
    try {
      parsedCashierIp = parsePrinterIp(cashier_printer_ip, 'Printer Kasir');
      parsedCashierPort = parsePrinterPort(cashier_printer_port);
      parsedBarIp = parsePrinterIp(bar_printer_ip, 'Printer Bar');
      parsedBarPort = parsePrinterPort(bar_printer_port);
      parsedKitchenIp = parsePrinterIp(kitchen_printer_ip, 'Printer Dapur');
      parsedKitchenPort = parsePrinterPort(kitchen_printer_port);
      parsedWebhookUrl = parseWebhookUrl(print_webhook_url);
    } catch (validationErr: any) {
      res.status(400).json({ success: false, message: validationErr.message });
      return;
    }

    const validClockIn =
      typeof attendance_clock_in_time === 'string' && /^\d{2}:\d{2}$/.test(attendance_clock_in_time.trim())
        ? attendance_clock_in_time.trim()
        : undefined;
    const validClockOut =
      typeof attendance_clock_out_time === 'string' && /^\d{2}:\d{2}$/.test(attendance_clock_out_time.trim())
        ? attendance_clock_out_time.trim()
        : undefined;
    const validShiftTimes = [
      attendance_shift1_clock_in_time, attendance_shift1_clock_out_time,
      attendance_shift2_clock_in_time, attendance_shift2_clock_out_time,
      attendance_shift3_clock_in_time, attendance_shift3_clock_out_time,
      attendance_shift4_clock_in_time, attendance_shift4_clock_out_time,
    ].map((value) => typeof value === 'string' && /^\d{2}:\d{2}$/.test(value.trim()) ? value.trim() : undefined);
    const parsedShiftWindowBefore = attendance_shift_window_before_minutes !== undefined && Number.isFinite(Number(attendance_shift_window_before_minutes))
      ? Math.max(0, Math.min(720, Math.round(Number(attendance_shift_window_before_minutes)))) : undefined;
    const parsedShiftWindowAfter = attendance_shift_window_after_minutes !== undefined && Number.isFinite(Number(attendance_shift_window_after_minutes))
      ? Math.max(0, Math.min(720, Math.round(Number(attendance_shift_window_after_minutes)))) : undefined;
    const parsedLat =
      attendance_lat !== undefined && attendance_lat !== null && attendance_lat !== '' && Number.isFinite(Number(attendance_lat))
        ? Number(attendance_lat)
        : undefined;
    const parsedLng =
      attendance_lng !== undefined && attendance_lng !== null && attendance_lng !== '' && Number.isFinite(Number(attendance_lng))
        ? Number(attendance_lng)
        : undefined;
    const parsedRadius =
      attendance_radius_meters !== undefined && Number.isFinite(Number(attendance_radius_meters))
        ? Math.max(10, Math.round(Number(attendance_radius_meters)))
        : undefined;
    const parsedTolerance =
      attendance_late_tolerance_minutes !== undefined && Number.isFinite(Number(attendance_late_tolerance_minutes))
        ? Math.max(0, Math.round(Number(attendance_late_tolerance_minutes)))
        : undefined;
    const parsedMinFacePct =
      attendance_min_face_match_pct !== undefined && Number.isFinite(Number(attendance_min_face_match_pct))
        ? Math.min(95, Math.max(60, Math.round(Number(attendance_min_face_match_pct))))
        : undefined;
    const parsedMaxGpsAccuracy =
      attendance_max_gps_accuracy_meters !== undefined && Number.isFinite(Number(attendance_max_gps_accuracy_meters))
        ? Math.min(1000, Math.max(10, Math.round(Number(attendance_max_gps_accuracy_meters))))
        : undefined;

    const validMode = isValidPrinterMode(printer_dispatch_mode) ? printer_dispatch_mode : undefined;
    const nextAgentToken = regenerate_agent_token ? crypto.randomBytes(24).toString('hex') : undefined;
    const nextQrisSecret = regenerate_qris_secret ? crypto.randomBytes(20).toString('hex') : undefined;

    let validatedQrisStatic: string | undefined;
    if (qris_static_string !== undefined) {
      const cleaned = typeof qris_static_string === 'string' ? qris_static_string.trim() : '';
      if (cleaned) {
        try {
          toDynamicQris(cleaned, 1000);
          validatedQrisStatic = cleaned;
        } catch (qrisErr: any) {
          res.status(400).json({ success: false, message: qrisErr.message || 'String QRIS Statis tidak valid.' });
          return;
        }
      } else {
        validatedQrisStatic = DEFAULT_QRIS_STATIC;
      }
    }

    if (qris_nmid !== undefined) {
      try {
        validatedQrisStatic = withQrisNmid(
          validatedQrisStatic ?? (typeof qris_static_string === 'string' && qris_static_string.trim()
            ? qris_static_string.trim()
            : DEFAULT_QRIS_STATIC),
          String(qris_nmid),
        );
        toDynamicQris(validatedQrisStatic, 1000);
      } catch (qrisErr: any) {
        res.status(400).json({ success: false, message: qrisErr.message || 'NMID QRIS tidak valid.' });
        return;
      }
    }

    // Validate referral settings if provided
    let parsedRefDiscountType: 'PERCENT' | 'FIXED_AMOUNT' | undefined;
    if (referral_discount_type !== undefined) {
      if (referral_discount_type !== 'PERCENT' && referral_discount_type !== 'FIXED_AMOUNT') {
        res.status(400).json({ success: false, message: 'Tipe diskon referal harus PERCENT atau FIXED_AMOUNT.' });
        return;
      }
      parsedRefDiscountType = referral_discount_type;
    }

    let parsedRefDiscountVal: number | undefined;
    if (referral_discount_value !== undefined) {
      const n = Number(referral_discount_value);
      if (!Number.isFinite(n) || n < 0) {
        res.status(400).json({ success: false, message: 'Nilai diskon referal tidak valid.' });
        return;
      }
      if ((parsedRefDiscountType || 'PERCENT') === 'PERCENT' && n > 100) {
        res.status(400).json({ success: false, message: 'Diskon referal persentase maksimal 100%.' });
        return;
      }
      parsedRefDiscountVal = n;
    }

    let parsedRefMaxDiscount: number | null | undefined;
    if (referral_max_discount !== undefined) {
      if (referral_max_discount === null || referral_max_discount === '') {
        parsedRefMaxDiscount = null;
      } else {
        const n = Number(referral_max_discount);
        if (!Number.isFinite(n) || n < 0) {
          res.status(400).json({ success: false, message: 'Batas maksimal diskon referal tidak valid.' });
          return;
        }
        parsedRefMaxDiscount = n;
      }
    }

    let parsedRefMinSpend: number | undefined;
    if (referral_min_spend !== undefined) {
      const n = Number(referral_min_spend);
      if (!Number.isFinite(n) || n < 0) {
        res.status(400).json({ success: false, message: 'Minimal belanja referal tidak valid.' });
        return;
      }
      parsedRefMinSpend = n;
    }

    let parsedRefPointsPer10k: number | undefined;
    if (referral_points_per_10k !== undefined) {
      const n = Math.floor(Number(referral_points_per_10k));
      if (!Number.isFinite(n) || n < 0) {
        res.status(400).json({ success: false, message: 'Poin referal per Rp 10.000 harus >= 0.' });
        return;
      }
      parsedRefPointsPer10k = n;
    }

    let parsedRefMaxPoints: number | null | undefined;
    if (referral_max_points_per_order !== undefined) {
      if (referral_max_points_per_order === null || referral_max_points_per_order === '') {
        parsedRefMaxPoints = null;
      } else {
        const n = Math.floor(Number(referral_max_points_per_order));
        if (!Number.isFinite(n) || n < 1) {
          res.status(400).json({ success: false, message: 'Batas maksimal poin referal per transaksi harus >= 1 atau dikosongkan.' });
          return;
        }
        parsedRefMaxPoints = n;
      }
    }

    let parsedLoyaltyEarnSpendUnit: number | undefined;
    if (loyalty_earn_spend_unit !== undefined) {
      const n = Number(loyalty_earn_spend_unit);
      if (!Number.isFinite(n) || n < 0) {
        res.status(400).json({ success: false, message: 'Nominal belanja per 1 poin harus >= 0.' });
        return;
      }
      parsedLoyaltyEarnSpendUnit = n;
    }

    let parsedLoyaltyPointValueIdr: number | undefined;
    if (loyalty_point_value_idr !== undefined) {
      const n = Number(loyalty_point_value_idr);
      if (!Number.isFinite(n) || n < 0) {
        res.status(400).json({ success: false, message: 'Nilai tukar 1 poin (Rp) harus >= 0.' });
        return;
      }
      parsedLoyaltyPointValueIdr = n;
    }

    // Check if exists
    let existing = await pool.query(
      `SELECT id, print_webhook_url, referral_discount_type, referral_max_discount, referral_max_points_per_order FROM store_settings LIMIT 1`
    );
    let result;

    if (existing.rows.length === 0) {
      result = await pool.query(`
        INSERT INTO store_settings (
          store_name, tagline, address, phone, receipt_footer, rounding_rule,
          paper_size, tax_rate, service_charge_rate,
          auto_print_receipt, auto_print_bar, auto_print_kitchen,
          cashier_printer_name, bar_printer_name, kitchen_printer_name,
          wifi_ssid, wifi_password, instagram,
          attendance_lat, attendance_lng, attendance_radius_meters,
          attendance_clock_in_time, attendance_clock_out_time, attendance_late_tolerance_minutes,
          attendance_require_cafe_wifi, attendance_allowed_ips,
          attendance_min_face_match_pct, attendance_max_gps_accuracy_meters,
          printer_dispatch_mode, bar_printer_ip, bar_printer_port,
          kitchen_printer_ip, kitchen_printer_port, print_webhook_url, print_agent_token,
          referral_enabled, referral_discount_type, referral_discount_value,
          referral_max_discount, referral_min_spend, referral_points_per_10k,
          referral_max_points_per_order, loyalty_earn_spend_unit, loyalty_point_value_idr,
          cashier_connection_mode, cashier_printer_ip, cashier_printer_port, open_cash_drawer_on_cash,
          qris_static_string, qris_allowed_apps, qris_use_unique_code, qris_notify_secret,
          updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36, $37, $38, $39, $40, $41, $42, $43, $44, $45, $46, $47, $48, $49, $50, $51, $52, CURRENT_TIMESTAMP)
        RETURNING *
      `, [
        store_name || 'RUANG TEMU',
        tagline || '',
        address || '',
        phone || '',
        receipt_footer || '',
        Number(rounding_rule) || 100,
        paper_size || '80mm',
        tax_rate !== undefined ? Number(tax_rate) : 0,
        service_charge_rate !== undefined ? Number(service_charge_rate) : 0,
        auto_print_receipt !== undefined ? Boolean(auto_print_receipt) : true,
        auto_print_bar !== undefined ? Boolean(auto_print_bar) : true,
        auto_print_kitchen !== undefined ? Boolean(auto_print_kitchen) : true,
        cashier_printer_name || 'VSC TM-80UW 80mm',
        bar_printer_name || 'Printer Bar Checker',
        kitchen_printer_name || 'Printer Dapur Checker',
        wifi_ssid || 'Ruang Temu Cafe',
        wifi_password || '',
        instagram || '@ruangtemu.cafe',
        parsedLat ?? -7.160500,
        parsedLng ?? 113.479500,
        parsedRadius ?? 100,
        validClockIn ?? '09:00',
        validClockOut ?? '17:00',
        parsedTolerance ?? 15,
        attendance_require_cafe_wifi !== undefined ? Boolean(attendance_require_cafe_wifi) : true,
        typeof attendance_allowed_ips === 'string' && attendance_allowed_ips.trim()
          ? attendance_allowed_ips.trim()
          : '192.168.0.,192.168.1.,127.0.0.1,::1',
        parsedMinFacePct ?? 78,
        parsedMaxGpsAccuracy ?? 100,
        validMode ?? 'RELAY_AGENT',
        parsedBarIp ?? '192.168.1.200',
        parsedBarPort ?? 9100,
        parsedKitchenIp ?? '192.168.1.201',
        parsedKitchenPort ?? 9100,
        parsedWebhookUrl ?? null,
        nextAgentToken ?? crypto.randomBytes(24).toString('hex'),
        referral_enabled !== undefined ? Boolean(referral_enabled) : true,
        parsedRefDiscountType ?? 'PERCENT',
        parsedRefDiscountVal ?? 10,
        parsedRefMaxDiscount !== undefined ? parsedRefMaxDiscount : 15000,
        parsedRefMinSpend ?? 30000,
        parsedRefPointsPer10k ?? 1,
        parsedRefMaxPoints !== undefined ? parsedRefMaxPoints : null,
        parsedLoyaltyEarnSpendUnit ?? 10000,
        parsedLoyaltyPointValueIdr ?? 100,
        isValidCashierConnectionMode(cashier_connection_mode) ? cashier_connection_mode : 'RAWBT',
        parsedCashierIp ?? '192.168.1.199',
        parsedCashierPort ?? 9100,
        open_cash_drawer_on_cash !== undefined ? Boolean(open_cash_drawer_on_cash) : true,
        validatedQrisStatic ?? DEFAULT_QRIS_STATIC,
        typeof qris_allowed_apps === 'string' && qris_allowed_apps.trim()
          ? qris_allowed_apps.trim()
          : 'dana,bca,merchant,mybca,brimo,livin,bni,qris,gopay',
        false,
        nextQrisSecret ?? crypto.randomBytes(20).toString('hex'),
      ]);
    } else {
      const effectiveWebhookUrl =
        parsedWebhookUrl === undefined ? existing.rows[0].print_webhook_url : parsedWebhookUrl;
      const effectiveRefMaxDiscount =
        parsedRefMaxDiscount === undefined ? existing.rows[0].referral_max_discount : parsedRefMaxDiscount;
      const effectiveRefMaxPoints =
        parsedRefMaxPoints === undefined ? existing.rows[0].referral_max_points_per_order : parsedRefMaxPoints;

      if (
        parsedRefDiscountType === undefined &&
        existing.rows[0].referral_discount_type === 'PERCENT' &&
        parsedRefDiscountVal !== undefined &&
        parsedRefDiscountVal > 100
      ) {
        res.status(400).json({ success: false, message: 'Diskon referal persentase maksimal 100%.' });
        return;
      }

      result = await pool.query(`
        UPDATE store_settings
        SET store_name = COALESCE($1, store_name),
            tagline = COALESCE($2, tagline),
            address = COALESCE($3, address),
            phone = COALESCE($4, phone),
            receipt_footer = COALESCE($5, receipt_footer),
            rounding_rule = COALESCE($6, rounding_rule),
            paper_size = COALESCE($7, paper_size),
            tax_rate = COALESCE($8, tax_rate),
            service_charge_rate = COALESCE($9, service_charge_rate),
            auto_print_receipt = COALESCE($10, auto_print_receipt),
            auto_print_bar = COALESCE($11, auto_print_bar),
            auto_print_kitchen = COALESCE($12, auto_print_kitchen),
            cashier_printer_name = COALESCE($13, cashier_printer_name),
            bar_printer_name = COALESCE($14, bar_printer_name),
            kitchen_printer_name = COALESCE($15, kitchen_printer_name),
            wifi_ssid = COALESCE($16, wifi_ssid),
            wifi_password = COALESCE($17, wifi_password),
            instagram = COALESCE($18, instagram),
            attendance_lat = COALESCE($19, attendance_lat),
            attendance_lng = COALESCE($20, attendance_lng),
            attendance_radius_meters = COALESCE($21, attendance_radius_meters),
            attendance_clock_in_time = COALESCE($22, attendance_clock_in_time),
            attendance_clock_out_time = COALESCE($23, attendance_clock_out_time),
            attendance_late_tolerance_minutes = COALESCE($24, attendance_late_tolerance_minutes),
            attendance_require_cafe_wifi = COALESCE($25, attendance_require_cafe_wifi),
            attendance_allowed_ips = COALESCE($26, attendance_allowed_ips),
            attendance_min_face_match_pct = COALESCE($27, attendance_min_face_match_pct),
            attendance_max_gps_accuracy_meters = COALESCE($28, attendance_max_gps_accuracy_meters),
            printer_dispatch_mode = COALESCE($29, printer_dispatch_mode),
            bar_printer_ip = COALESCE($30, bar_printer_ip),
            bar_printer_port = COALESCE($31, bar_printer_port),
            kitchen_printer_ip = COALESCE($32, kitchen_printer_ip),
            kitchen_printer_port = COALESCE($33, kitchen_printer_port),
            print_webhook_url = $34,
            print_agent_previous_token = CASE WHEN $35::text IS NOT NULL THEN print_agent_token ELSE print_agent_previous_token END,
            print_agent_previous_expires_at = CASE WHEN $35 IS NOT NULL THEN NOW() + INTERVAL '10 minutes' ELSE print_agent_previous_expires_at END,
            print_agent_token = COALESCE($35::text, print_agent_token),
            qris_static_string = COALESCE($36, qris_static_string),
            qris_allowed_apps = COALESCE($37, qris_allowed_apps),
            qris_use_unique_code = COALESCE($38, qris_use_unique_code),
            qris_notify_secret = COALESCE($39, qris_notify_secret),
            referral_enabled = COALESCE($40, referral_enabled),
            referral_discount_type = COALESCE($41, referral_discount_type),
            referral_discount_value = COALESCE($42, referral_discount_value),
            referral_max_discount = $43,
            referral_min_spend = COALESCE($44, referral_min_spend),
            referral_points_per_10k = COALESCE($45, referral_points_per_10k),
            referral_max_points_per_order = $46,
            loyalty_earn_spend_unit = COALESCE($47, loyalty_earn_spend_unit),
            loyalty_point_value_idr = COALESCE($48, loyalty_point_value_idr),
            cashier_connection_mode = COALESCE($49, cashier_connection_mode),
            cashier_printer_ip = COALESCE($50, cashier_printer_ip),
            cashier_printer_port = COALESCE($51, cashier_printer_port),
            open_cash_drawer_on_cash = COALESCE($52, open_cash_drawer_on_cash),
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $53
        RETURNING *
      `, [
        store_name,
        tagline,
        address,
        phone,
        receipt_footer,
        rounding_rule !== undefined ? Number(rounding_rule) : undefined,
        paper_size,
        tax_rate !== undefined ? Number(tax_rate) : undefined,
        service_charge_rate !== undefined ? Number(service_charge_rate) : undefined,
        auto_print_receipt !== undefined ? Boolean(auto_print_receipt) : undefined,
        auto_print_bar !== undefined ? Boolean(auto_print_bar) : undefined,
        auto_print_kitchen !== undefined ? Boolean(auto_print_kitchen) : undefined,
        cashier_printer_name,
        bar_printer_name,
        kitchen_printer_name,
        wifi_ssid,
        wifi_password,
        instagram,
        parsedLat,
        parsedLng,
        parsedRadius,
        validClockIn,
        validClockOut,
        parsedTolerance,
        attendance_require_cafe_wifi !== undefined ? Boolean(attendance_require_cafe_wifi) : undefined,
        typeof attendance_allowed_ips === 'string' ? attendance_allowed_ips.trim() : undefined,
        parsedMinFacePct,
        parsedMaxGpsAccuracy,
        validMode,
        parsedBarIp,
        parsedBarPort,
        parsedKitchenIp,
        parsedKitchenPort,
        effectiveWebhookUrl,
        nextAgentToken,
        validatedQrisStatic,
        typeof qris_allowed_apps === 'string' && qris_allowed_apps.trim() ? qris_allowed_apps.trim() : undefined,
        false,
        nextQrisSecret,
        referral_enabled !== undefined ? Boolean(referral_enabled) : undefined,
        parsedRefDiscountType,
        parsedRefDiscountVal,
        effectiveRefMaxDiscount,
        parsedRefMinSpend,
        parsedRefPointsPer10k,
        effectiveRefMaxPoints,
        parsedLoyaltyEarnSpendUnit,
        parsedLoyaltyPointValueIdr,
        isValidCashierConnectionMode(cashier_connection_mode) ? cashier_connection_mode : undefined,
        parsedCashierIp,
        parsedCashierPort,
        open_cash_drawer_on_cash !== undefined ? Boolean(open_cash_drawer_on_cash) : undefined,
        existing.rows[0].id,
      ]);
    }

    // Keep this toggle independent from the legacy settings statement so its
    // value is persisted without changing the existing parameter contract.
    if (qris_dynamic_enabled !== undefined) {
      const qrisToggleResult = await pool.query(
        `UPDATE store_settings
         SET qris_dynamic_enabled = $1, updated_at = CURRENT_TIMESTAMP
         WHERE id = $2
         RETURNING *`,
        [Boolean(qris_dynamic_enabled), result.rows[0].id]
      );
      result = qrisToggleResult;
    }

    if (validShiftTimes.some(Boolean) || parsedShiftWindowBefore !== undefined || parsedShiftWindowAfter !== undefined) {
      const shiftResult = await pool.query(
        `UPDATE store_settings SET
          attendance_shift1_clock_in_time = COALESCE($1, attendance_shift1_clock_in_time),
          attendance_shift1_clock_out_time = COALESCE($2, attendance_shift1_clock_out_time),
          attendance_shift2_clock_in_time = COALESCE($3, attendance_shift2_clock_in_time),
          attendance_shift2_clock_out_time = COALESCE($4, attendance_shift2_clock_out_time),
          attendance_shift3_clock_in_time = COALESCE($5, attendance_shift3_clock_in_time),
          attendance_shift3_clock_out_time = COALESCE($6, attendance_shift3_clock_out_time),
          attendance_shift4_clock_in_time = COALESCE($7, attendance_shift4_clock_in_time),
          attendance_shift4_clock_out_time = COALESCE($8, attendance_shift4_clock_out_time),
          attendance_shift_window_before_minutes = COALESCE($9, attendance_shift_window_before_minutes),
          attendance_shift_window_after_minutes = COALESCE($10, attendance_shift_window_after_minutes),
          updated_at = CURRENT_TIMESTAMP WHERE id = $11 RETURNING *`,
        [...validShiftTimes, parsedShiftWindowBefore, parsedShiftWindowAfter, result.rows[0].id]
      );
      result = shiftResult;
    }

    // Log audit (redact sensitive credentials such as wifi_password)
    const sanitizedAuditBody = { ...req.body };
    if ('wifi_password' in sanitizedAuditBody) {
      sanitizedAuditBody.wifi_password = '[REDACTED]';
    }
    await pool.query(`
      INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
      VALUES ($1, 'UPDATE_SETTINGS', 'store_settings', $2, $3)
    `, [userId, result.rows[0].id, JSON.stringify(sanitizedAuditBody)]);

    res.json({
      success: true,
      message: 'Pengaturan toko berhasil diperbarui.',
      data: { ...result.rows[0], qris_nmid: extractQrisNmid(result.rows[0].qris_static_string || DEFAULT_QRIS_STATIC) },
    });
  } catch (err) {
    next(err);
  }
}
