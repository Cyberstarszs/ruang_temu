import { pool } from '../config/database';

/**
 * Ensures `cashier_shifts` handover columns and unique active-shift index
 * exist cleanly on existing databases before serving shift endpoints.
 */
export async function ensureShiftSchema(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(`
      ALTER TABLE cashier_shifts
        ADD COLUMN IF NOT EXISTS shift_sequence INT NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS previous_shift_id UUID NULL REFERENCES cashier_shifts(id),
        ADD COLUMN IF NOT EXISTS expected_opening_cash NUMERIC(12, 2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS opening_cash_difference NUMERIC(12, 2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS opening_notes TEXT NULL,
        ADD COLUMN IF NOT EXISTS opening_approved_by_manager_id UUID NULL REFERENCES users(id);
    `);

    await client.query(`
      DO $$ BEGIN
        CREATE UNIQUE INDEX idx_cashier_shifts_one_open_per_cashier
          ON cashier_shifts (cashier_id)
          WHERE status = 'OPEN';
      EXCEPTION
        WHEN duplicate_table OR duplicate_object THEN null;
        WHEN unique_violation THEN null;
      END $$;
    `);

    await client.query(`
      ALTER TABLE cash_movements
        ADD COLUMN IF NOT EXISTS payment_channel VARCHAR(20) NOT NULL DEFAULT 'CASH';
    `);

    await client.query(`
      DO $$ BEGIN
        ALTER TABLE cash_movements
          ADD CONSTRAINT cash_movements_payment_channel_check
          CHECK (payment_channel IN ('CASH', 'NON_CASH'));
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
