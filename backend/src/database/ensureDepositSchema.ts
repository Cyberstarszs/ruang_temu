import { pool } from '../config/database';

export async function ensureDepositSchema(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      ALTER TABLE cash_movements
        ADD COLUMN IF NOT EXISTS recipient_owner_id UUID NULL REFERENCES users(id);
      CREATE TABLE IF NOT EXISTS cash_deposit_requests (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        shift_id UUID NOT NULL REFERENCES cashier_shifts(id),
        amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
        deposit_type VARCHAR(30) NOT NULL CHECK (deposit_type IN ('SETORAN_HARIAN', 'DIVIDEN_HARIAN', 'SETORAN_NON_TUNAI')),
        payment_channel VARCHAR(20) NOT NULL DEFAULT 'CASH' CHECK (payment_channel IN ('CASH', 'NON_CASH')),
        payment_method VARCHAR(30) NULL,
        order_id UUID NULL REFERENCES orders(id) ON DELETE SET NULL,
        recipient_owner_id UUID NOT NULL REFERENCES users(id),
        requested_by UUID NOT NULL REFERENCES users(id),
        approved_by UUID NULL REFERENCES users(id),
        status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
        note TEXT NULL,
        receipt_url TEXT NULL,
        rejection_reason TEXT NULL,
        cash_movement_id UUID NULL REFERENCES cash_movements(id) ON DELETE SET NULL,
        cash_transfer_id UUID NULL REFERENCES cash_transfers(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        decided_at TIMESTAMPTZ NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cash_deposit_requests_status_created
        ON cash_deposit_requests(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_cash_deposit_requests_owner
        ON cash_deposit_requests(recipient_owner_id, status, created_at DESC);
      ALTER TABLE cash_deposit_requests ADD COLUMN IF NOT EXISTS receipt_url TEXT NULL;
      ALTER TABLE cash_deposit_requests ADD COLUMN IF NOT EXISTS payment_channel VARCHAR(20) NOT NULL DEFAULT 'CASH';
      ALTER TABLE cash_deposit_requests ADD COLUMN IF NOT EXISTS payment_method VARCHAR(30) NULL;
      ALTER TABLE cash_deposit_requests ADD COLUMN IF NOT EXISTS order_id UUID NULL REFERENCES orders(id) ON DELETE SET NULL;
      ALTER TABLE cash_deposit_requests ADD COLUMN IF NOT EXISTS cash_transfer_id UUID NULL REFERENCES cash_transfers(id) ON DELETE SET NULL;
      ALTER TABLE cash_deposit_requests DROP CONSTRAINT IF EXISTS cash_deposit_requests_deposit_type_check;
      ALTER TABLE cash_deposit_requests ADD CONSTRAINT cash_deposit_requests_deposit_type_check CHECK (deposit_type IN ('SETORAN_HARIAN', 'DIVIDEN_HARIAN', 'SETORAN_NON_TUNAI'));
      ALTER TABLE cash_deposit_requests DROP CONSTRAINT IF EXISTS cash_deposit_requests_payment_channel_check;
      ALTER TABLE cash_deposit_requests ADD CONSTRAINT cash_deposit_requests_payment_channel_check CHECK (payment_channel IN ('CASH', 'NON_CASH'));
      UPDATE cash_movements cm
      SET recipient_owner_id = (
        SELECT (al.details->>'recipientOwnerId')::uuid FROM audit_logs al
        WHERE target_table = 'cash_movements' AND target_id = cm.id::text
          AND al.action = 'CASH_MOVEMENT' AND al.details->>'recipientOwnerId' IS NOT NULL
        ORDER BY al.created_at DESC LIMIT 1
      )
      WHERE cm.category = 'SETORAN_OWNER' AND cm.recipient_owner_id IS NULL
        AND EXISTS (SELECT 1 FROM audit_logs al WHERE al.target_table = 'cash_movements' AND al.target_id = cm.id::text
          AND al.action = 'CASH_MOVEMENT' AND al.details->>'recipientOwnerId' IS NOT NULL);
      UPDATE cash_movements cm
      SET recipient_owner_id = d.recipient_owner_id,
          receipt_url = COALESCE(cm.receipt_url, d.receipt_url)
      FROM cash_deposit_requests d
      WHERE d.cash_movement_id = cm.id AND d.status = 'APPROVED';
    `);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally { client.release(); }
}
