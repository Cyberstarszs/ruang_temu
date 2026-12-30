import { Request, Response, NextFunction } from 'express';
import { pool } from '../../config/database';
import { generateUniqueReferralCode } from '../../database/ensureReferralSchema';
import { normalizeReferralCode } from '../referrals/referralService';

export async function getCustomers(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { search, tier, sortBy, limit = 100, offset = 0 } = req.query;
    const params: any[] = [];
    const whereConditions: string[] = [];

    if (search && typeof search === 'string' && search.trim() !== '') {
      params.push(`%${search.trim()}%`);
      whereConditions.push(
        `(c.name ILIKE $${params.length} OR c.phone_number ILIKE $${params.length} OR COALESCE(c.referral_code, '') ILIKE $${params.length})`
      );
    }

    if (tier && typeof tier === 'string' && tier !== 'ALL') {
      params.push(tier.toUpperCase());
      whereConditions.push(`c.tier = $${params.length}`);
    }

    const whereClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(' AND ')}` : '';

    let orderClause = 'ORDER BY c.created_at DESC';
    if (sortBy === 'spent') {
      orderClause = 'ORDER BY total_spent DESC, total_orders DESC';
    } else if (sortBy === 'visits') {
      orderClause = 'ORDER BY total_orders DESC, total_spent DESC';
    } else if (sortBy === 'points') {
      orderClause = 'ORDER BY c.loyalty_points DESC';
    } else if (sortBy === 'recent') {
      orderClause = 'ORDER BY last_visit DESC NULLS LAST, c.created_at DESC';
    } else if (sortBy === 'name') {
      orderClause = 'ORDER BY c.name ASC';
    } else if (sortBy === 'newest') {
      orderClause = 'ORDER BY c.created_at DESC';
    }

    params.push(Number(limit) || 100);
    const limitParam = `$${params.length}`;
    params.push(Number(offset) || 0);
    const offsetParam = `$${params.length}`;

    const queryStr = `
      SELECT 
        c.id,
        c.name,
        c.phone_number,
        c.tier,
        c.loyalty_points,
        c.referral_code,
        c.referred_by_customer_id,
        ref_by.name AS referred_by_name,
        c.created_at,
        COUNT(DISTINCT o.id) FILTER (WHERE o.status = 'PAID')::int AS total_orders,
        COALESCE(SUM(o.total_amount) FILTER (WHERE o.status = 'PAID'), 0)::numeric AS total_spent,
        MAX(o.paid_at) FILTER (WHERE o.status = 'PAID') AS last_visit,
        COALESCE(ref_stats.referral_count, 0)::int AS referral_count,
        COALESCE(ref_stats.referral_points_earned, 0)::int AS referral_points_earned
      FROM customers c
      LEFT JOIN customers ref_by ON c.referred_by_customer_id = ref_by.id
      LEFT JOIN orders o ON o.customer_id = c.id
      LEFT JOIN (
        SELECT
          referrer_customer_id,
          COUNT(*) FILTER (WHERE status = 'AWARDED')::int AS referral_count,
          COALESCE(SUM(points_awarded) FILTER (WHERE status = 'AWARDED'), 0)::int AS referral_points_earned
        FROM referral_transactions
        GROUP BY referrer_customer_id
      ) ref_stats ON ref_stats.referrer_customer_id = c.id
      ${whereClause}
      GROUP BY c.id, ref_by.name, ref_stats.referral_count, ref_stats.referral_points_earned
      ${orderClause}
      LIMIT ${limitParam} OFFSET ${offsetParam}
    `;

    const result = await pool.query(queryStr, params);

    res.json({
      success: true,
      data: result.rows,
      meta: {
        total: result.rowCount,
        limit: Number(limit) || 100,
        offset: Number(offset) || 0,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getCustomerStats(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const customerStatsQuery = `
      SELECT 
        COUNT(*)::int AS total_customers,
        COALESCE(SUM(loyalty_points), 0)::int AS total_loyalty_points,
        COUNT(*) FILTER (WHERE tier = 'CLASSIC')::int AS classic_count,
        COUNT(*) FILTER (WHERE tier = 'SILVER')::int AS silver_count,
        COUNT(*) FILTER (WHERE tier = 'GOLD')::int AS gold_count,
        COUNT(*) FILTER (WHERE tier = 'PLATINUM')::int AS platinum_count
      FROM customers
    `;
    const customerStatsResult = await pool.query(customerStatsQuery);

    const orderStatsQuery = `
      SELECT
        COUNT(DISTINCT customer_id) FILTER (
          WHERE COALESCE(paid_at, created_at) >= (NOW() - INTERVAL '30 days')
        )::int AS active_customers_30d,
        COALESCE(SUM(total_amount), 0)::numeric AS total_customer_revenue,
        COUNT(id)::int AS total_customer_orders
      FROM orders
      WHERE customer_id IS NOT NULL AND status = 'PAID'
    `;
    const orderStatsResult = await pool.query(orderStatsQuery);

    const cRow = customerStatsResult.rows[0] || {};
    const oRow = orderStatsResult.rows[0] || {};

    const totalRevenue = Number(oRow.total_customer_revenue) || 0;
    const totalOrders = Number(oRow.total_customer_orders) || 0;
    const averageOrderValue = totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0;

    res.json({
      success: true,
      data: {
        totalCustomers: Number(cRow.total_customers) || 0,
        totalLoyaltyPoints: Number(cRow.total_loyalty_points) || 0,
        activeCustomers30d: Number(oRow.active_customers_30d) || 0,
        totalCustomerRevenue: totalRevenue,
        totalCustomerOrders: totalOrders,
        averageOrderValue,
        tierCounts: {
          CLASSIC: Number(cRow.classic_count) || 0,
          SILVER: Number(cRow.silver_count) || 0,
          GOLD: Number(cRow.gold_count) || 0,
          PLATINUM: Number(cRow.platinum_count) || 0,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getCustomerDetail(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;

    const customerQuery = `
      SELECT 
        c.id,
        c.name,
        c.phone_number,
        c.tier,
        c.loyalty_points,
        c.referral_code,
        c.referred_by_customer_id,
        ref_by.name AS referred_by_name,
        ref_by.referral_code AS referred_by_code,
        c.created_at,
        COUNT(o.id) FILTER (WHERE o.status = 'PAID')::int AS total_orders,
        COALESCE(SUM(o.total_amount) FILTER (WHERE o.status = 'PAID'), 0)::numeric AS total_spent,
        MAX(o.paid_at) FILTER (WHERE o.status = 'PAID') AS last_visit
      FROM customers c
      LEFT JOIN customers ref_by ON c.referred_by_customer_id = ref_by.id
      LEFT JOIN orders o ON o.customer_id = c.id
      WHERE c.id = $1
      GROUP BY c.id, ref_by.name, ref_by.referral_code
    `;
    const customerResult = await pool.query(customerQuery, [id]);

    if (customerResult.rows.length === 0) {
      res.status(404).json({ success: false, message: 'Pelanggan tidak ditemukan.' });
      return;
    }

    const customer = customerResult.rows[0];

    const ordersQuery = `
      SELECT 
        o.id,
        o.order_number,
        o.order_type,
        o.subtotal,
        o.discount_amount,
        o.total_amount,
        o.status,
        o.created_at,
        o.paid_at,
        t.table_number,
        COALESCE(
          (
            SELECT json_agg(json_build_object(
              'id', oi.id,
              'productName', oi.product_name_snapshot,
              'quantity', oi.quantity,
              'unitPrice', oi.unit_price_snapshot,
              'subtotal', oi.subtotal
            ))
            FROM order_items oi
            WHERE oi.order_id = o.id
          ),
          '[]'::json
        ) AS items,
        COALESCE(
          (
            SELECT json_agg(json_build_object(
              'id', op.id,
              'method', op.payment_method,
              'amountPaid', op.amount_paid
            ))
            FROM order_payments op
            WHERE op.order_id = o.id
          ),
          '[]'::json
        ) AS payments
      FROM orders o
      LEFT JOIN dining_tables t ON t.id = o.table_id
      WHERE o.customer_id = $1
      ORDER BY o.created_at DESC
      LIMIT 25
    `;
    const ordersResult = await pool.query(ordersQuery, [id]);

    const [referralSummaryRes, referralHistoryRes] = await Promise.all([
      pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'AWARDED')::int AS total_referrals,
           COUNT(*) FILTER (WHERE status = 'REVERSED')::int AS total_reversed,
           COALESCE(SUM(points_awarded) FILTER (WHERE status = 'AWARDED'), 0)::int AS total_points_earned,
           COALESCE(SUM(net_spend) FILTER (WHERE status = 'AWARDED'), 0)::numeric AS total_revenue_generated
         FROM referral_transactions
         WHERE referrer_customer_id = $1`,
        [id]
      ),
      pool.query(
        `SELECT
           rt.*,
           COALESCE(c_buy.name, rt.referred_name_snapshot) AS referred_name,
           c_buy.phone_number AS referred_phone
         FROM referral_transactions rt
         LEFT JOIN customers c_buy ON rt.referred_customer_id = c_buy.id
         WHERE rt.referrer_customer_id = $1
         ORDER BY rt.created_at DESC
         LIMIT 30`,
        [id]
      ),
    ]);

    const rs = referralSummaryRes.rows[0] || {};

    res.json({
      success: true,
      data: {
        ...customer,
        recentOrders: ordersResult.rows,
        referralSummary: {
          totalReferrals: Number(rs.total_referrals || 0),
          totalReversed: Number(rs.total_reversed || 0),
          totalPointsEarned: Number(rs.total_points_earned || 0),
          totalRevenueGenerated: Number(rs.total_revenue_generated || 0),
        },
        referralHistory: referralHistoryRes.rows.map((r: any) => ({
          id: r.id,
          orderId: r.order_id,
          orderNumber: r.order_number,
          referredCustomerId: r.referred_customer_id,
          referredName: r.referred_name || 'Pelanggan',
          referredPhone: r.referred_phone || null,
          referralCode: r.referral_code,
          orderSubtotal: Number(r.order_subtotal || 0),
          netSpend: Number(r.net_spend || 0),
          discountAmount: Number(r.discount_amount || 0),
          pointsAwarded: Number(r.points_awarded || 0),
          status: r.status,
          reversedAt: r.reversed_at || null,
          reversedReason: r.reversed_reason || null,
          createdAt: r.created_at,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function createCustomer(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { name, phoneNumber, tier = 'CLASSIC', loyaltyPoints = 0, referralCode } = req.body;
    if (!name || !phoneNumber) {
      res.status(400).json({ success: false, message: 'Nama dan nomor telepon pelanggan wajib diisi.' });
      return;
    }

    const cleanPhone = phoneNumber.trim().replace(/\D/g, '');
    if (cleanPhone.length < 8 || cleanPhone.length > 15) {
      res.status(400).json({ success: false, message: 'Nomor telepon harus terdiri dari 8 hingga 15 digit angka.' });
      return;
    }

    const validTier = ['CLASSIC', 'SILVER', 'GOLD', 'PLATINUM'].includes(tier?.toUpperCase())
      ? tier.toUpperCase()
      : 'CLASSIC';
    const points = Math.max(0, parseInt(loyaltyPoints, 10) || 0);

    let resolvedReferralCode = normalizeReferralCode(referralCode);
    if (resolvedReferralCode) {
      if (resolvedReferralCode.length < 4 || resolvedReferralCode.length > 20) {
        res.status(400).json({ success: false, message: 'Kode referal harus terdiri dari 4 hingga 20 karakter (huruf/angka).' });
        return;
      }
      const conflict = await pool.query(
        `SELECT 1 FROM (
           SELECT UPPER(referral_code) AS code, phone_number FROM customers WHERE referral_code IS NOT NULL
           UNION ALL
           SELECT UPPER(code) AS code, NULL::varchar AS phone_number FROM promos WHERE code IS NOT NULL
         ) u
         WHERE u.code = $1 AND (u.phone_number IS NULL OR u.phone_number <> $2)
         LIMIT 1`,
        [resolvedReferralCode, cleanPhone]
      );
      if (conflict.rows.length > 0) {
        res.status(409).json({ success: false, message: `Kode referal "${resolvedReferralCode}" sudah digunakan.` });
        return;
      }
    } else {
      resolvedReferralCode = await generateUniqueReferralCode(pool);
    }

    const result = await pool.query(
      `INSERT INTO customers (name, phone_number, tier, loyalty_points, referral_code)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (phone_number) 
       DO UPDATE SET 
         name = EXCLUDED.name,
         tier = CASE WHEN EXCLUDED.tier <> 'CLASSIC' THEN EXCLUDED.tier ELSE customers.tier END,
         referral_code = COALESCE(NULLIF(customers.referral_code, ''), EXCLUDED.referral_code)
       RETURNING *`,
      [name.trim(), cleanPhone, validTier, points, resolvedReferralCode]
    );

    res.status(201).json({
      success: true,
      message: 'Data pelanggan berhasil disimpan.',
      data: result.rows[0],
    });
  } catch (err) {
    next(err);
  }
}

export async function updateCustomer(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { name, phoneNumber, tier, loyaltyPoints, referralCode } = req.body;

    if (!name || !phoneNumber) {
      res.status(400).json({ success: false, message: 'Nama dan nomor telepon wajib diisi.' });
      return;
    }

    const cleanPhone = phoneNumber.trim().replace(/\D/g, '');
    if (cleanPhone.length < 8 || cleanPhone.length > 15) {
      res.status(400).json({ success: false, message: 'Nomor telepon harus terdiri dari 8 hingga 15 digit angka.' });
      return;
    }

    const validTier = ['CLASSIC', 'SILVER', 'GOLD', 'PLATINUM'].includes(tier?.toUpperCase())
      ? tier.toUpperCase()
      : 'CLASSIC';
    const points = Math.max(0, parseInt(loyaltyPoints, 10) || 0);

    let nextReferralCode: string | null = null;
    if (referralCode !== undefined && String(referralCode).trim() !== '') {
      nextReferralCode = normalizeReferralCode(referralCode);
      if (nextReferralCode.length < 4 || nextReferralCode.length > 20) {
        res.status(400).json({ success: false, message: 'Kode referal harus terdiri dari 4 hingga 20 karakter (huruf/angka).' });
        return;
      }
      const conflict = await pool.query(
        `SELECT 1 FROM (
           SELECT id::text AS owner_id, UPPER(referral_code) AS code FROM customers WHERE referral_code IS NOT NULL
           UNION ALL
           SELECT NULL::text AS owner_id, UPPER(code) AS code FROM promos WHERE code IS NOT NULL
         ) u
         WHERE u.code = $1 AND (u.owner_id IS NULL OR u.owner_id <> $2)
         LIMIT 1`,
        [nextReferralCode, id]
      );
      if (conflict.rows.length > 0) {
        res.status(409).json({ success: false, message: `Kode referal "${nextReferralCode}" sudah digunakan.` });
        return;
      }
    }

    await client.query('BEGIN');

    const existing = await client.query(
      `SELECT id, name, phone_number, tier, loyalty_points, referral_code
       FROM customers
       WHERE id = $1
       FOR UPDATE`,
      [id]
    );
    if (existing.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'Pelanggan tidak ditemukan.' });
      return;
    }

    const previous = existing.rows[0];
    const result = await client.query(
      `UPDATE customers
       SET name = $1,
           phone_number = $2,
           tier = $3,
           loyalty_points = $4,
           referral_code = COALESCE($5, referral_code)
       WHERE id = $6
       RETURNING *`,
      [name.trim(), cleanPhone, validTier, points, nextReferralCode, id]
    );

    if (Number(previous.loyalty_points || 0) !== points) {
      await client.query(
        `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
         VALUES ($1, 'UPDATE_CUSTOMER_POINTS', 'customers', $2, $3::jsonb)`,
        [
          req.user?.id || null,
          id,
          JSON.stringify({
            source: 'MANUAL_CUSTOMER_EDIT',
            customerName: result.rows[0].name,
            customerPhone: result.rows[0].phone_number,
            before: { loyaltyPoints: Number(previous.loyalty_points || 0) },
            after: { loyaltyPoints: points },
            delta: points - Number(previous.loyalty_points || 0),
          }),
        ]
      );
    }

    await client.query('COMMIT');

    res.json({
      success: true,
      message: 'Data pelanggan berhasil diperbarui.',
      data: result.rows[0],
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

export async function deleteCustomer(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    const id = req.params.id as string;

    await client.query('BEGIN');

    const custRes = await client.query(
      `SELECT id, name, phone_number, tier, loyalty_points FROM customers WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (custRes.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'Pelanggan tidak ditemukan.' });
      return;
    }

    const cust = custRes.rows[0];

    // Unlink customer from historical orders to keep financial reports clean
    await client.query(`UPDATE orders SET customer_id = NULL WHERE customer_id = $1`, [id]);

    await client.query(`DELETE FROM customers WHERE id = $1`, [id]);

    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'DELETE_CUSTOMER', 'customers', $2, $3)`,
      [
        req.user?.id || null,
        id,
        JSON.stringify({
          deletedName: cust.name,
          deletedPhone: cust.phone_number,
          tier: cust.tier,
          loyaltyPoints: cust.loyalty_points,
        }),
      ]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      message: `Pelanggan ${cust.name} berhasil dihapus.`,
      data: { id: cust.id, name: cust.name },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}
