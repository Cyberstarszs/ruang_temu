import { Request, Response, NextFunction } from 'express';
import { pool } from '../../config/database';
import {
  getReferralConfig,
  validateReferralEligibility,
} from './referralService';

/**
 * POST /api/v1/referrals/validate
 * Validates a customer referral code for the POS checkout flow.
 */
export async function validateReferralCode(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { code, subtotal, customerId } = req.body;
    if (!code || subtotal === undefined) {
      res.status(400).json({
        success: false,
        message: 'Kode referal dan subtotal belanja wajib diisi.',
      });
      return;
    }

    const result = await validateReferralEligibility({
      referralCode: String(code),
      buyerCustomerId: customerId || null,
      subtotal: Number(subtotal),
      lockRows: false,
    });

    const discountLabel =
      result.config.discountType === 'PERCENT'
        ? `${result.config.discountValue}%`
        : `Rp ${result.config.discountValue.toLocaleString('id-ID')}`;

    res.json({
      success: true,
      message: `Kode referal ${result.referrer.referral_code} milik ${result.referrer.name} diterapkan (${discountLabel}).`,
      data: {
        referralCode: result.referrer.referral_code,
        referrerId: result.referrer.id,
        referrerName: result.referrer.name,
        referrerTier: result.referrer.tier,
        buyerId: result.buyer.id,
        buyerName: result.buyer.name,
        discountType: result.config.discountType,
        discountValue: result.config.discountValue,
        discountAmount: result.discountAmount,
        estimatedReferrerPoints: result.estimatedPoints,
      },
    });
  } catch (err: any) {
    if (err?.statusCode) {
      res.status(err.statusCode).json({
        success: false,
        message: err.message,
      });
      return;
    }
    next(err);
  }
}

/**
 * GET /api/v1/referrals/config
 * Returns current referral program configuration from store_settings.
 */
export async function getReferralProgramConfig(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const config = await getReferralConfig();
    res.json({ success: true, data: config });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/v1/referrals/report
 * Returns aggregated referral KPIs, top referrers leaderboard, and full referral ledger history.
 */
export async function getReferralReport(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { from, to, status, search, referrerId, limit = 100, offset = 0 } = req.query;

    const params: any[] = [];
    const conditions: string[] = [];

    if (from && typeof from === 'string' && from.trim()) {
      params.push(from.trim());
      conditions.push(`DATE(rt.created_at AT TIME ZONE 'Asia/Jakarta') >= $${params.length}`);
    }
    if (to && typeof to === 'string' && to.trim()) {
      params.push(to.trim());
      conditions.push(`DATE(rt.created_at AT TIME ZONE 'Asia/Jakarta') <= $${params.length}`);
    }
    if (status && typeof status === 'string' && status !== 'ALL') {
      params.push(status.trim().toUpperCase());
      conditions.push(`rt.status = $${params.length}`);
    }
    if (referrerId && typeof referrerId === 'string' && referrerId.trim()) {
      params.push(referrerId.trim());
      conditions.push(`rt.referrer_customer_id = $${params.length}`);
    }
    if (search && typeof search === 'string' && search.trim()) {
      params.push(`%${search.trim()}%`);
      conditions.push(
        `(rt.order_number ILIKE $${params.length} OR rt.referral_code ILIKE $${params.length} OR COALESCE(c_ref.name, rt.referrer_name_snapshot) ILIKE $${params.length} OR COALESCE(c_buy.name, rt.referred_name_snapshot) ILIKE $${params.length})`
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const [summaryRes, leaderboardRes, transactionsRes, config] = await Promise.all([
      pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE rt.status = 'AWARDED')::int AS total_awarded_orders,
           COUNT(*) FILTER (WHERE rt.status = 'REVERSED')::int AS total_reversed_orders,
           COUNT(DISTINCT rt.referrer_customer_id) FILTER (WHERE rt.status = 'AWARDED')::int AS active_referrers,
           COALESCE(SUM(rt.points_awarded) FILTER (WHERE rt.status = 'AWARDED'), 0)::int AS total_points_awarded,
           COALESCE(SUM(rt.points_awarded) FILTER (WHERE rt.status = 'REVERSED'), 0)::int AS total_points_reversed,
           COALESCE(SUM(rt.discount_amount) FILTER (WHERE rt.status = 'AWARDED'), 0)::numeric AS total_discount_given,
           COALESCE(SUM(rt.net_spend) FILTER (WHERE rt.status = 'AWARDED'), 0)::numeric AS total_net_revenue
         FROM referral_transactions rt
         LEFT JOIN customers c_ref ON rt.referrer_customer_id = c_ref.id
         LEFT JOIN customers c_buy ON rt.referred_customer_id = c_buy.id
         ${whereClause}`,
        params
      ),
      pool.query(
        `SELECT
           COALESCE(c_ref.id::text, '') AS customer_id,
           COALESCE(c_ref.name, MAX(rt.referrer_name_snapshot)) AS referrer_name,
           c_ref.phone_number AS referrer_phone,
           COALESCE(c_ref.referral_code, rt.referral_code) AS referral_code,
           COALESCE(c_ref.tier, 'CLASSIC') AS tier,
           COALESCE(c_ref.loyalty_points, 0)::int AS current_loyalty_points,
           COUNT(*) FILTER (WHERE rt.status = 'AWARDED')::int AS total_referrals,
           COUNT(*) FILTER (WHERE rt.status = 'REVERSED')::int AS total_reversed,
           COALESCE(SUM(rt.points_awarded) FILTER (WHERE rt.status = 'AWARDED'), 0)::int AS total_points_earned,
           COALESCE(SUM(rt.net_spend) FILTER (WHERE rt.status = 'AWARDED'), 0)::numeric AS total_revenue_generated,
           MAX(rt.created_at) FILTER (WHERE rt.status = 'AWARDED') AS last_referral_at
         FROM referral_transactions rt
         LEFT JOIN customers c_ref ON rt.referrer_customer_id = c_ref.id
         LEFT JOIN customers c_buy ON rt.referred_customer_id = c_buy.id
         ${whereClause}
         GROUP BY c_ref.id, c_ref.name, c_ref.phone_number, c_ref.referral_code, c_ref.tier, c_ref.loyalty_points, rt.referral_code
         ORDER BY total_points_earned DESC, total_referrals DESC, total_revenue_generated DESC
         LIMIT 20`,
        params
      ),
      pool.query(
        `SELECT
           rt.*,
           COALESCE(c_ref.name, rt.referrer_name_snapshot) AS referrer_name,
           c_ref.phone_number AS referrer_phone,
           COALESCE(c_buy.name, rt.referred_name_snapshot) AS referred_name,
           c_buy.phone_number AS referred_phone
         FROM referral_transactions rt
         LEFT JOIN customers c_ref ON rt.referrer_customer_id = c_ref.id
         LEFT JOIN customers c_buy ON rt.referred_customer_id = c_buy.id
         ${whereClause}
         ORDER BY rt.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, Number(limit) || 100, Number(offset) || 0]
      ),
      getReferralConfig(),
    ]);

    const s = summaryRes.rows[0] || {};
    res.json({
      success: true,
      data: {
        config,
        summary: {
          totalAwardedOrders: Number(s.total_awarded_orders || 0),
          totalReversedOrders: Number(s.total_reversed_orders || 0),
          activeReferrers: Number(s.active_referrers || 0),
          totalPointsAwarded: Number(s.total_points_awarded || 0),
          totalPointsReversed: Number(s.total_points_reversed || 0),
          totalDiscountGiven: Number(s.total_discount_given || 0),
          totalNetRevenue: Number(s.total_net_revenue || 0),
        },
        leaderboard: leaderboardRes.rows.map((r: any) => ({
          customerId: r.customer_id || null,
          referrerName: r.referrer_name,
          referrerPhone: r.referrer_phone || null,
          referralCode: r.referral_code,
          tier: r.tier,
          currentLoyaltyPoints: Number(r.current_loyalty_points || 0),
          totalReferrals: Number(r.total_referrals || 0),
          totalReversed: Number(r.total_reversed || 0),
          totalPointsEarned: Number(r.total_points_earned || 0),
          totalRevenueGenerated: Number(r.total_revenue_generated || 0),
          lastReferralAt: r.last_referral_at || null,
        })),
        transactions: transactionsRes.rows.map((t: any) => ({
          id: t.id,
          orderId: t.order_id,
          orderNumber: t.order_number,
          referrerCustomerId: t.referrer_customer_id,
          referrerName: t.referrer_name,
          referrerPhone: t.referrer_phone || null,
          referredCustomerId: t.referred_customer_id,
          referredName: t.referred_name || 'Pelanggan',
          referredPhone: t.referred_phone || null,
          referralCode: t.referral_code,
          orderSubtotal: Number(t.order_subtotal || 0),
          netSpend: Number(t.net_spend || 0),
          discountAmount: Number(t.discount_amount || 0),
          pointsAwarded: Number(t.points_awarded || 0),
          status: t.status,
          reversedAt: t.reversed_at || null,
          reversedReason: t.reversed_reason || null,
          createdAt: t.created_at,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
}
