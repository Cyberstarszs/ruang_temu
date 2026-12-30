import { pool } from '../config/database';

/** Ensures the expense request workflow used before a Rumah Kas cash-out. */
export async function ensureExpenseApprovalSchema(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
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
      CREATE INDEX IF NOT EXISTS idx_cash_expense_requests_requester
        ON cash_expense_requests(requested_by, created_at DESC);
    `);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
