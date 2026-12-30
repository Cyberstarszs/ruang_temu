import { pool } from '../config/database';

export async function ensureCashHouseSchema(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      CREATE TABLE IF NOT EXISTS cash_accounts (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        code VARCHAR(100) UNIQUE NOT NULL,
        name VARCHAR(150) NOT NULL,
        account_type VARCHAR(20) NOT NULL CHECK (account_type IN ('HOUSE', 'OWNER', 'CASHIER', 'BANK', 'QRIS')),
        owner_id UUID NULL REFERENCES users(id),
        shift_id UUID NULL REFERENCES cashier_shifts(id),
        opening_balance NUMERIC(14,2) NOT NULL DEFAULT 0,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS cash_transfers (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        source_account_id UUID NOT NULL REFERENCES cash_accounts(id),
        destination_account_id UUID NOT NULL REFERENCES cash_accounts(id),
        amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
        category VARCHAR(50) NOT NULL DEFAULT 'TRANSFER_INTERNAL',
        description TEXT NOT NULL,
        performed_by UUID NULL REFERENCES users(id),
        receipt_url TEXT NULL,
        reference_type VARCHAR(50) NULL,
        reference_id VARCHAR(150) NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CHECK (source_account_id <> destination_account_id),
        UNIQUE (reference_type, reference_id)
      );
      CREATE TABLE IF NOT EXISTS cash_ledger_entries (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        account_id UUID NOT NULL REFERENCES cash_accounts(id),
        direction VARCHAR(10) NOT NULL CHECK (direction IN ('IN', 'OUT')),
        amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
        category VARCHAR(50) NOT NULL,
        description TEXT NOT NULL,
        transfer_id UUID NULL REFERENCES cash_transfers(id) ON DELETE SET NULL,
        performed_by UUID NULL REFERENCES users(id),
        receipt_url TEXT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_cash_accounts_type ON cash_accounts(account_type, is_active);
      CREATE INDEX IF NOT EXISTS idx_cash_ledger_account_date ON cash_ledger_entries(account_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_cash_transfers_date ON cash_transfers(created_at DESC);
      INSERT INTO cash_accounts (code, name, account_type)
      VALUES ('HOUSE', 'Rumah Kas', 'HOUSE')
      ON CONFLICT (code) DO NOTHING;
      INSERT INTO cash_accounts (code, name, account_type, owner_id)
      SELECT 'OWNER_' || u.id::text, 'Kas ' || u.name, 'OWNER', u.id
      FROM users u
      WHERE u.role = 'OWNER' AND u.is_active = TRUE
      ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, owner_id = EXCLUDED.owner_id, is_active = TRUE, updated_at = CURRENT_TIMESTAMP;

      -- Backfill setoran Owner lama secara idempotent ke ledger Rumah Kas.
      -- Laci kasir sengaja tidak dihitung dalam total Rumah Kas karena histori
      -- penjualan lama belum seluruhnya dimirror ke ledger kasir.
      INSERT INTO cash_accounts (code, name, account_type, shift_id)
      SELECT 'SHIFT_' || s.id::text, 'Laci ' || u.name, 'CASHIER', s.id
      FROM cashier_shifts s
      JOIN users u ON u.id = s.cashier_id
      WHERE EXISTS (
        SELECT 1 FROM cash_movements cm
        WHERE cm.shift_id = s.id AND cm.type = 'CASH_OUT' AND cm.category = 'SETORAN_OWNER' AND cm.recipient_owner_id IS NOT NULL
      )
      ON CONFLICT (code) DO NOTHING;

      INSERT INTO cash_transfers (source_account_id, destination_account_id, amount, category, description, performed_by, receipt_url, reference_type, reference_id, created_at)
      SELECT source.id, destination.id, cm.amount, 'SETORAN_OWNER', COALESCE(cm.description, 'Setoran Owner lama'), NULL, cm.receipt_url, 'CASH_MOVEMENT', cm.id::text, cm.created_at
      FROM cash_movements cm
      JOIN cash_accounts source ON source.code = 'SHIFT_' || cm.shift_id::text
      JOIN cash_accounts destination ON destination.code = 'OWNER_' || cm.recipient_owner_id::text
      WHERE cm.type = 'CASH_OUT' AND cm.category = 'SETORAN_OWNER' AND cm.recipient_owner_id IS NOT NULL
      ON CONFLICT (reference_type, reference_id) DO NOTHING;

      INSERT INTO cash_ledger_entries (account_id, direction, amount, category, description, transfer_id, performed_by, receipt_url, created_at)
      SELECT t.source_account_id, 'OUT', t.amount, t.category, t.description, t.id, t.performed_by, t.receipt_url, t.created_at
      FROM cash_transfers t
      WHERE t.reference_type = 'CASH_MOVEMENT'
        AND NOT EXISTS (SELECT 1 FROM cash_ledger_entries l WHERE l.transfer_id = t.id AND l.account_id = t.source_account_id AND l.direction = 'OUT');

      INSERT INTO cash_ledger_entries (account_id, direction, amount, category, description, transfer_id, performed_by, receipt_url, created_at)
      SELECT t.destination_account_id, 'IN', t.amount, t.category, t.description, t.id, t.performed_by, t.receipt_url, t.created_at
      FROM cash_transfers t
      WHERE t.reference_type = 'CASH_MOVEMENT'
        AND NOT EXISTS (SELECT 1 FROM cash_ledger_entries l WHERE l.transfer_id = t.id AND l.account_id = t.destination_account_id AND l.direction = 'IN');
    `);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
