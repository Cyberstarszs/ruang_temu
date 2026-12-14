import { pool } from '../config/database';

export async function ensureLiveMusicSchema(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS live_music_events (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      performer_name VARCHAR(160) NOT NULL,
      starts_at TIMESTAMPTZ NOT NULL,
      ends_at TIMESTAMPTZ NOT NULL,
      share_rate NUMERIC(5, 2) NOT NULL CHECK (share_rate > 0 AND share_rate <= 100),
      status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'PAID', 'CANCELLED')),
      payout_basis_amount NUMERIC(12, 2) NULL,
      payout_amount NUMERIC(12, 2) NULL,
      payout_cash_movement_id UUID NULL REFERENCES cash_movements(id) ON DELETE SET NULL,
      receipt_url TEXT NULL,
      created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
      paid_at TIMESTAMPTZ NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CHECK (ends_at > starts_at)
    );
    CREATE INDEX IF NOT EXISTS idx_live_music_events_period ON live_music_events (starts_at, ends_at);
  `);
}
