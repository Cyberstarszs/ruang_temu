import { pool } from '../config/database';

export async function ensureStockAccessSchema(): Promise<void> {
  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS stock_access_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS stock_access_pin_hash VARCHAR(255) NULL;
  `);
}
