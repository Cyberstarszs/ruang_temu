import { pool } from '../config/database';

/**
 * Ensures `held_orders` table and index exist safely for persistent cross-shift,
 * multi-kasir held (parked/pay-later) orders across weeks/months.
 */
export async function ensureHeldOrderSchema(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(`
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
    `);

    await client.query(`
      ALTER TABLE held_orders
        ADD COLUMN IF NOT EXISTS customer_name VARCHAR(100) NULL;
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_held_orders_status_held_at
      ON held_orders (status, held_at DESC);
    `);

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
