import crypto from 'crypto';
import { pool } from '../config/database';
import { DEFAULT_QRIS_STATIC, isJashubTestQris } from '../utils/qrisEngine';

/**
 * Ensures dynamic QRIS settings columns on `store_settings` and
 * `qris_payment_intents` / `qris_notification_logs` tables exist.
 */
export async function ensureQrisSchema(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(
      `ALTER TABLE store_settings
         ADD COLUMN IF NOT EXISTS qris_static_string TEXT NOT NULL DEFAULT '${DEFAULT_QRIS_STATIC}',
         ADD COLUMN IF NOT EXISTS qris_notify_secret VARCHAR(64) NULL,
         ADD COLUMN IF NOT EXISTS qris_allowed_apps TEXT NOT NULL DEFAULT 'dana,bca,merchant,mybca,brimo,livin,bni,qris,gopay',
         ADD COLUMN IF NOT EXISTS qris_use_unique_code BOOLEAN NOT NULL DEFAULT FALSE,
         ADD COLUMN IF NOT EXISTS qris_dynamic_enabled BOOLEAN NOT NULL DEFAULT TRUE;`
    );

    await client.query(`ALTER TABLE store_settings ALTER COLUMN qris_static_string SET DEFAULT '${DEFAULT_QRIS_STATIC}'`);
    await client.query(`ALTER TABLE store_settings ALTER COLUMN qris_use_unique_code SET DEFAULT FALSE`);
    await client.query(`UPDATE store_settings SET qris_use_unique_code = FALSE WHERE qris_use_unique_code IS DISTINCT FROM FALSE`);

    const settingsRows = await client.query(`SELECT id, qris_static_string FROM store_settings`);
    for (const row of settingsRows.rows) {
      if (isJashubTestQris(row.qris_static_string || '')) {
        await client.query(`UPDATE store_settings SET qris_static_string = $1 WHERE id = $2`, [DEFAULT_QRIS_STATIC, row.id]);
      }
    }
    await client.query(
      `UPDATE store_settings
       SET qris_allowed_apps = qris_allowed_apps || ',gopay'
       WHERE qris_allowed_apps = 'dana,bca,merchant,mybca,brimo,livin,bni,qris'`,
    );

    const rowsWithoutSecret = await client.query(
      `SELECT id FROM store_settings WHERE qris_notify_secret IS NULL OR qris_notify_secret = ''`
    );
    for (const row of rowsWithoutSecret.rows) {
      const secret = (process.env.QRIS_NOTIFY_SECRET || '').trim() || crypto.randomBytes(20).toString('hex');
      await client.query(`UPDATE store_settings SET qris_notify_secret = $1 WHERE id = $2`, [
        secret,
        row.id,
      ]);
    }

    await client.query(`
      CREATE TABLE IF NOT EXISTS qris_payment_intents (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        shift_id UUID REFERENCES cashier_shifts(id) ON DELETE SET NULL,
        cashier_id UUID REFERENCES users(id) ON DELETE SET NULL,
        base_amount NUMERIC(12,2) NOT NULL,
        unique_code INT NOT NULL DEFAULT 0,
        total_amount NUMERIC(12,2) NOT NULL,
        qr_string TEXT NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
        matched_app VARCHAR(120) NULL,
        matched_notification_text TEXT NULL,
        matched_at TIMESTAMP WITH TIME ZONE NULL,
        expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_qris_intents_pending_amount
      ON qris_payment_intents (total_amount, status, expires_at)
      WHERE status = 'PENDING';
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS qris_notification_logs (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        app_source VARCHAR(120) NULL,
        raw_text TEXT NOT NULL,
        parsed_amount NUMERIC(12,2) NULL,
        matched_intent_id UUID REFERENCES qris_payment_intents(id) ON DELETE SET NULL,
        status VARCHAR(30) NOT NULL,
        reason TEXT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
