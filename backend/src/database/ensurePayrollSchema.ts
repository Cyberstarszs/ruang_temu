import { pool } from '../config/database';

export async function ensurePayrollSchema(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      CREATE TABLE IF NOT EXISTS employee_pay_rates (
        user_id UUID PRIMARY KEY REFERENCES users(id),
        hourly_rate NUMERIC(12,2) NOT NULL CHECK (hourly_rate > 0),
        updated_by UUID NULL REFERENCES users(id),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS payroll_periods (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        period_month DATE NOT NULL UNIQUE,
        status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PAID')),
        created_by UUID NULL REFERENCES users(id),
        paid_by UUID NULL REFERENCES users(id),
        paid_at TIMESTAMPTZ NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS payroll_items (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        payroll_period_id UUID NOT NULL REFERENCES payroll_periods(id),
        user_id UUID NOT NULL REFERENCES users(id),
        total_hours NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (total_hours >= 0),
        hourly_rate_snapshot NUMERIC(12,2) NOT NULL CHECK (hourly_rate_snapshot > 0),
        base_amount NUMERIC(14,2) NOT NULL CHECK (base_amount >= 0),
        commission_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (commission_amount >= 0),
        advance_deduction NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (advance_deduction >= 0),
        net_amount NUMERIC(14,2) NOT NULL CHECK (net_amount >= 0),
        cash_ledger_entry_id UUID NULL REFERENCES cash_ledger_entries(id),
        UNIQUE (payroll_period_id, user_id)
      );
      ALTER TABLE payroll_items ADD COLUMN IF NOT EXISTS cash_ledger_entry_id UUID NULL REFERENCES cash_ledger_entries(id);

      CREATE TABLE IF NOT EXISTS employee_cash_advances (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id),
        amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
        outstanding_amount NUMERIC(14,2) NOT NULL CHECK (outstanding_amount >= 0 AND outstanding_amount <= amount),
        description TEXT NOT NULL,
        cash_ledger_entry_id UUID NULL REFERENCES cash_ledger_entries(id),
        created_by UUID NULL REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS payroll_advance_deductions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        payroll_item_id UUID NOT NULL REFERENCES payroll_items(id),
        cash_advance_id UUID NOT NULL REFERENCES employee_cash_advances(id),
        amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (payroll_item_id, cash_advance_id)
      );

      CREATE INDEX IF NOT EXISTS idx_payroll_items_period ON payroll_items(payroll_period_id, user_id);
      CREATE INDEX IF NOT EXISTS idx_employee_advances_user_date ON employee_cash_advances(user_id, created_at, id);
      CREATE INDEX IF NOT EXISTS idx_payroll_deductions_advance ON payroll_advance_deductions(cash_advance_id);
    `);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
