import { pool } from '../config/database';

export async function ensureDepositSchema(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      CREATE TABLE IF NOT EXISTS cash_deposit_requests (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        shift_id UUID NOT NULL REFERENCES cashier_shifts(id),
        amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
        deposit_type VARCHAR(30) NOT NULL CHECK (deposit_type IN ('SETORAN_HARIAN', 'DIVIDEN_HARIAN')),
        recipient_owner_id UUID NOT NULL REFERENCES users(id),
        requested_by UUID NOT NULL REFERENCES users(id),
        approved_by UUID NULL REFERENCES users(id),
        status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
        note TEXT NULL,
        rejection_reason TEXT NULL,
        cash_movement_id UUID NULL REFERENCES cash_movements(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        decided_at TIMESTAMPTZ NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cash_deposit_requests_status_created
        ON cash_deposit_requests(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_cash_deposit_requests_owner
        ON cash_deposit_requests(recipient_owner_id, status, created_at DESC);
    `);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally { client.release(); }
}
