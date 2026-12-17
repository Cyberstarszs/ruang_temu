import { PoolClient } from 'pg';
import { pool } from '../config/database';

const REFERRAL_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeCandidateReferralCode(): string {
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    const idx = Math.floor(Math.random() * REFERRAL_ALPHABET.length);
    suffix += REFERRAL_ALPHABET[idx];
  }
  return `RT-${suffix}`;
}

/**
 * Generates a unique referral code across both `customers.referral_code` and `promos.code`.
 */
export async function generateUniqueReferralCode(db: Pick<PoolClient, 'query'>): Promise<string> {
  for (let attempt = 0; attempt < 25; attempt++) {
    const code = makeCandidateReferralCode();
    const conflict = await db.query(
      `SELECT 1
       FROM (
         SELECT UPPER(referral_code) AS code FROM customers WHERE referral_code IS NOT NULL
         UNION ALL
         SELECT UPPER(code) AS code FROM promos WHERE code IS NOT NULL
       ) used
       WHERE used.code = $1
       LIMIT 1`,
      [code]
    );
    if (conflict.rows.length === 0) {
      return code;
    }
  }
  return `RT-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

/**
 * Ensures referral program settings, customer referral codes, order attribution,
 * held_order attributes, and `referral_transactions` ledger exist safely.
 */
export async function ensureReferralSchema(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(`
      ALTER TABLE store_settings
        ADD COLUMN IF NOT EXISTS referral_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        ADD COLUMN IF NOT EXISTS referral_discount_type VARCHAR(20) NOT NULL DEFAULT 'PERCENT',
        ADD COLUMN IF NOT EXISTS referral_discount_value NUMERIC(12, 2) NOT NULL DEFAULT 10,
        ADD COLUMN IF NOT EXISTS referral_max_discount NUMERIC(12, 2) NOT NULL DEFAULT 15000,
        ADD COLUMN IF NOT EXISTS referral_min_spend NUMERIC(12, 2) NOT NULL DEFAULT 30000,
        ADD COLUMN IF NOT EXISTS referral_points_per_10k INT NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS referral_max_points_per_order INT NULL,
        ADD COLUMN IF NOT EXISTS loyalty_earn_spend_unit NUMERIC(12, 2) NOT NULL DEFAULT 10000,
        ADD COLUMN IF NOT EXISTS loyalty_point_value_idr NUMERIC(12, 2) NOT NULL DEFAULT 100;
    `);

    await client.query(`
      ALTER TABLE customers
        ADD COLUMN IF NOT EXISTS referral_code VARCHAR(30) NULL,
        ADD COLUMN IF NOT EXISTS referred_by_customer_id UUID NULL REFERENCES customers(id) ON DELETE SET NULL;
    `);

    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_referral_code_unique
      ON customers (UPPER(referral_code))
      WHERE referral_code IS NOT NULL AND referral_code <> '';
    `);

    await client.query(`
      ALTER TABLE orders
        ADD COLUMN IF NOT EXISTS referrer_customer_id UUID NULL REFERENCES customers(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS referral_code_used VARCHAR(30) NULL,
        ADD COLUMN IF NOT EXISTS referral_discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS referral_points_awarded INT NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS loyalty_points_earned INT NULL;
    `);

    await client.query(`
      ALTER TABLE held_orders
        ADD COLUMN IF NOT EXISTS referral_code VARCHAR(30) NULL,
        ADD COLUMN IF NOT EXISTS referrer_customer_id UUID NULL REFERENCES customers(id) ON DELETE SET NULL;
    `);

    await client.query(`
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
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_referral_transactions_referrer_created
      ON referral_transactions (referrer_customer_id, created_at DESC);
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_referral_transactions_referred
      ON referral_transactions (referred_customer_id);
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_referral_transactions_status_created
      ON referral_transactions (status, created_at DESC);
    `);

    // Backfill referral codes for existing customers without one
    const missingCodesRes = await client.query(
      `SELECT id FROM customers WHERE referral_code IS NULL OR TRIM(referral_code) = ''`
    );
    for (const row of missingCodesRes.rows) {
      const code = await generateUniqueReferralCode(client);
      await client.query(
        `UPDATE customers SET referral_code = $1 WHERE id = $2`,
        [code, row.id]
      );
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
