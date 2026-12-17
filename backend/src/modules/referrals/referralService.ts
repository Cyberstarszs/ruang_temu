import { PoolClient } from 'pg';
import { pool } from '../../config/database';

export interface ReferralConfig {
  enabled: boolean;
  discountType: 'PERCENT' | 'FIXED_AMOUNT';
  discountValue: number;
  maxDiscount: number | null;
  minSpend: number;
  pointsPer10k: number;
  maxPointsPerOrder: number | null;
}

export interface ValidatedReferralResult {
  config: ReferralConfig;
  referrer: {
    id: string;
    name: string;
    phone_number: string;
    referral_code: string;
    tier: string;
    loyalty_points: number;
  };
  buyer: {
    id: string;
    name: string;
    phone_number: string;
    referred_by_customer_id: string | null;
    tier: string;
    loyalty_points: number;
  };
  discountAmount: number;
  estimatedPoints: number;
}

export function normalizeReferralCode(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '') : '';
}

export async function getReferralConfig(db: Pick<PoolClient, 'query'> = pool): Promise<ReferralConfig> {
  const res = await db.query(
    `SELECT
       referral_enabled,
       referral_discount_type,
       referral_discount_value,
       referral_max_discount,
       referral_min_spend,
       referral_points_per_10k,
       referral_max_points_per_order
     FROM store_settings
     LIMIT 1`
  );
  const row = res.rows[0];
  if (!row) {
    return {
      enabled: true,
      discountType: 'PERCENT',
      discountValue: 10,
      maxDiscount: 15000,
      minSpend: 30000,
      pointsPer10k: 1,
      maxPointsPerOrder: null,
    };
  }

  return {
    enabled: row.referral_enabled !== false,
    discountType: row.referral_discount_type === 'FIXED_AMOUNT' ? 'FIXED_AMOUNT' : 'PERCENT',
    discountValue: Math.max(0, Number(row.referral_discount_value ?? 10)),
    maxDiscount:
      row.referral_max_discount !== null && row.referral_max_discount !== undefined
        ? Math.max(0, Number(row.referral_max_discount))
        : null,
    minSpend: Math.max(0, Number(row.referral_min_spend ?? 30000)),
    pointsPer10k: Math.max(0, Math.floor(Number(row.referral_points_per_10k ?? 1))),
    maxPointsPerOrder:
      row.referral_max_points_per_order !== null && row.referral_max_points_per_order !== undefined
        ? Math.max(0, Math.floor(Number(row.referral_max_points_per_order)))
        : null,
  };
}

export function calculateReferralDiscount(subtotal: number, config: ReferralConfig): number {
  const safeSubtotal = Math.max(0, Number(subtotal) || 0);
  if (safeSubtotal <= 0 || config.discountValue <= 0) return 0;

  let discount = 0;
  if (config.discountType === 'PERCENT') {
    discount = (config.discountValue / 100) * safeSubtotal;
    if (config.maxDiscount !== null && config.maxDiscount > 0 && discount > config.maxDiscount) {
      discount = config.maxDiscount;
    }
  } else {
    discount = Math.min(config.discountValue, safeSubtotal);
  }
  return Math.min(safeSubtotal, Math.round(discount));
}

export function calculateReferralPoints(netSpend: number, config: ReferralConfig): number {
  const safeNetSpend = Math.max(0, Number(netSpend) || 0);
  if (safeNetSpend <= 0 || config.pointsPer10k <= 0) return 0;
  let pts = Math.floor(safeNetSpend / 10000) * config.pointsPer10k;
  if (config.maxPointsPerOrder !== null && config.maxPointsPerOrder > 0) {
    pts = Math.min(pts, config.maxPointsPerOrder);
  }
  return Math.max(0, pts);
}

/**
 * Validates referral code eligibility, self-referral prevention, 1x buyer usage,
 * and minimum spend. Optionally locks both referrer and buyer rows in UUID order
 * to avoid deadlocks during checkout transactions.
 */
export async function validateReferralEligibility(params: {
  db?: Pick<PoolClient, 'query'>;
  referralCode: string;
  buyerCustomerId?: string | null;
  subtotal: number;
  lockRows?: boolean;
}): Promise<ValidatedReferralResult> {
  const db = params.db || pool;
  const code = normalizeReferralCode(params.referralCode);
  if (!code) {
    throw { statusCode: 400, message: 'Kode referal wajib diisi.' };
  }

  const config = await getReferralConfig(db);
  if (!config.enabled) {
    throw { statusCode: 422, message: 'Program kode referal saat ini sedang dinonaktifkan oleh Owner.' };
  }

  const refLookup = await db.query(
    `SELECT id FROM customers WHERE UPPER(referral_code) = $1 LIMIT 1`,
    [code]
  );
  if (refLookup.rows.length === 0) {
    throw { statusCode: 404, message: `Kode referal "${code}" tidak ditemukan.` };
  }
  const referrerId: string = refLookup.rows[0].id;

  if (!params.buyerCustomerId) {
    throw {
      statusCode: 400,
      message: 'Penggunaan kode referal wajib memilih atau mendaftarkan pelanggan pembeli terlebih dahulu.',
    };
  }
  const buyerId = params.buyerCustomerId;

  if (referrerId === buyerId) {
    throw { statusCode: 422, message: 'Pelanggan tidak dapat menggunakan kode referalnya sendiri.' };
  }

  // Fetch (and lock in deterministic UUID order when requested)
  const lockIds = [referrerId, buyerId].sort((a, b) => a.localeCompare(b));
  const custRowsRes = await db.query(
    `SELECT id, name, phone_number, referral_code, referred_by_customer_id, tier, loyalty_points
     FROM customers
     WHERE id = ANY($1::uuid[])
     ORDER BY id ASC
     ${params.lockRows ? 'FOR UPDATE' : ''}`,
    [lockIds]
  );

  const referrerRow = custRowsRes.rows.find((r: any) => r.id === referrerId);
  const buyerRow = custRowsRes.rows.find((r: any) => r.id === buyerId);

  if (!referrerRow) {
    throw { statusCode: 404, message: `Pemilik kode referal "${code}" tidak ditemukan.` };
  }
  if (!buyerRow) {
    throw { statusCode: 404, message: 'Data pelanggan pembeli tidak ditemukan.' };
  }

  if (referrerRow.phone_number && buyerRow.phone_number && referrerRow.phone_number === buyerRow.phone_number) {
    throw { statusCode: 422, message: 'Pelanggan tidak dapat menggunakan kode referalnya sendiri.' };
  }

  // Enforce 1x referral usage per buyer
  const priorUsageRes = await db.query(
    `SELECT id FROM orders WHERE customer_id = $1 AND referrer_customer_id IS NOT NULL AND status = 'PAID' LIMIT 1`,
    [buyerId]
  );
  if (buyerRow.referred_by_customer_id || priorUsageRes.rows.length > 0) {
    throw {
      statusCode: 422,
      message: `Pelanggan "${buyerRow.name}" sudah pernah menggunakan kode referal sebelumnya (maksimal 1x per pelanggan).`,
    };
  }

  const subtotalNum = Number(params.subtotal || 0);
  if (Number.isNaN(subtotalNum) || subtotalNum < 0) {
    throw { statusCode: 400, message: 'Subtotal belanja tidak valid.' };
  }

  if (subtotalNum < config.minSpend) {
    throw {
      statusCode: 422,
      message: `Minimal belanja untuk kode referal adalah Rp ${config.minSpend.toLocaleString('id-ID')}.`,
    };
  }

  const discountAmount = calculateReferralDiscount(subtotalNum, config);
  const estimatedNetSpend = Math.max(0, subtotalNum - discountAmount);
  const estimatedPoints = calculateReferralPoints(estimatedNetSpend, config);

  return {
    config,
    referrer: {
      id: referrerRow.id,
      name: referrerRow.name,
      phone_number: referrerRow.phone_number,
      referral_code: referrerRow.referral_code,
      tier: referrerRow.tier,
      loyalty_points: Number(referrerRow.loyalty_points || 0),
    },
    buyer: {
      id: buyerRow.id,
      name: buyerRow.name,
      phone_number: buyerRow.phone_number,
      referred_by_customer_id: buyerRow.referred_by_customer_id || null,
      tier: buyerRow.tier,
      loyalty_points: Number(buyerRow.loyalty_points || 0),
    },
    discountAmount,
    estimatedPoints,
  };
}
