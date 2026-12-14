import crypto from 'crypto';
import { pool } from '../config/database';

/**
 * Ensures dynamic WiFi/Bluetooth printer dispatch columns on `store_settings`
 * and atomic claim lease columns on `print_queue` exist safely.
 */
export async function ensurePrinterSchema(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(`
      ALTER TABLE store_settings
        ADD COLUMN IF NOT EXISTS printer_dispatch_mode VARCHAR(20) NOT NULL DEFAULT 'RELAY_AGENT',
        ADD COLUMN IF NOT EXISTS bar_printer_ip VARCHAR(64) NOT NULL DEFAULT '192.168.1.200',
        ADD COLUMN IF NOT EXISTS bar_printer_port INT NOT NULL DEFAULT 9100,
        ADD COLUMN IF NOT EXISTS kitchen_printer_ip VARCHAR(64) NOT NULL DEFAULT '192.168.1.201',
        ADD COLUMN IF NOT EXISTS kitchen_printer_port INT NOT NULL DEFAULT 9100,
        ADD COLUMN IF NOT EXISTS print_webhook_url TEXT NULL,
        ADD COLUMN IF NOT EXISTS print_agent_token VARCHAR(64) NULL;
    `);

    // Ensure existing settings rows receive a secret agent token if still empty
    const rowsWithoutToken = await client.query(`
      SELECT id FROM store_settings WHERE print_agent_token IS NULL OR print_agent_token = ''
    `);
    for (const row of rowsWithoutToken.rows) {
      const token = (process.env.PRINT_AGENT_TOKEN || '').trim() || crypto.randomBytes(24).toString('hex');
      await client.query(
        `UPDATE store_settings SET print_agent_token = $1 WHERE id = $2`,
        [token, row.id]
      );
    }

    // Atomic lease columns & nullable held_order_id for print_queue
    await client.query(`
      ALTER TABLE print_queue
        ALTER COLUMN order_id DROP NOT NULL,
        ADD COLUMN IF NOT EXISTS held_order_id UUID NULL REFERENCES held_orders(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS reference_number VARCHAR(50) NULL,
        ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMP WITH TIME ZONE NULL,
        ADD COLUMN IF NOT EXISTS claimed_by VARCHAR(64) NULL;
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_print_queue_pending_claim
      ON print_queue (status, claimed_at, created_at)
      WHERE status = 'PENDING';
    `);

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
