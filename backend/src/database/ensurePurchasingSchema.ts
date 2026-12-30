import { pool } from '../config/database';

export async function ensurePurchasingSchema(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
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
      UPDATE purchase_orders SET paid_amount = total_amount, payment_state = 'PAID' WHERE payment_status = 'PAID' AND paid_amount = 0;
      UPDATE purchase_orders SET payment_state = CASE WHEN paid_amount >= total_amount THEN 'PAID' WHEN paid_amount > 0 THEN 'PARTIAL' ELSE 'UNPAID' END;
    `);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
