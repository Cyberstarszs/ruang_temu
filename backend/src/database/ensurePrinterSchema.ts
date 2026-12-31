import crypto from 'crypto';
import { pool } from '../config/database';

/**
 * Ensures dynamic WiFi/Bluetooth printer dispatch columns on `store_settings`
 * and atomic claim lease columns on `print_queue` exist safely.
 */
export async function ensurePrinterSchema(): Promise<void> {
  // Extend enum outside explicit transaction block for broad PostgreSQL compatibility
  for (const val of ['RECEIPT_CASHIER', 'CASH_DRAWER']) {
    try {
      await pool.query(`ALTER TYPE print_doc_type ADD VALUE IF NOT EXISTS '${val}'`);
    } catch {
      // Ignore if already exists or enum missing during bootstrap
    }
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(`
      ALTER TABLE store_settings
        ADD COLUMN IF NOT EXISTS printer_dispatch_mode VARCHAR(20) NOT NULL DEFAULT 'RELAY_AGENT',
        ADD COLUMN IF NOT EXISTS cashier_connection_mode VARCHAR(20) NOT NULL DEFAULT 'RAWBT',
        ADD COLUMN IF NOT EXISTS cashier_printer_ip VARCHAR(64) NOT NULL DEFAULT '192.168.1.199',
        ADD COLUMN IF NOT EXISTS cashier_printer_port INT NOT NULL DEFAULT 9100,
        ADD COLUMN IF NOT EXISTS open_cash_drawer_on_cash BOOLEAN NOT NULL DEFAULT TRUE,
        ADD COLUMN IF NOT EXISTS vsc_tm80uw_default_applied BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS bar_printer_ip VARCHAR(64) NOT NULL DEFAULT '192.168.1.200',
        ADD COLUMN IF NOT EXISTS bar_printer_port INT NOT NULL DEFAULT 9100,
        ADD COLUMN IF NOT EXISTS kitchen_printer_ip VARCHAR(64) NOT NULL DEFAULT '192.168.1.201',
        ADD COLUMN IF NOT EXISTS kitchen_printer_port INT NOT NULL DEFAULT 9100,
        ADD COLUMN IF NOT EXISTS print_webhook_url TEXT NULL,
        ADD COLUMN IF NOT EXISTS print_agent_token VARCHAR(64) NULL,
        ADD COLUMN IF NOT EXISTS print_agent_previous_token VARCHAR(64) NULL,
        ADD COLUMN IF NOT EXISTS print_agent_previous_expires_at TIMESTAMP WITH TIME ZONE NULL;
    `);

    // Apply VSC TM-80UW 80mm defaults once for existing factory setups
    await client.query(`
      UPDATE store_settings
      SET paper_size = CASE WHEN paper_size = '58mm' THEN '80mm' ELSE paper_size END,
          cashier_printer_name = CASE
            WHEN cashier_printer_name IS NULL OR cashier_printer_name = '' OR cashier_printer_name = 'Printer Kasir'
              THEN 'VSC TM-80UW 80mm'
            ELSE cashier_printer_name
          END,
          vsc_tm80uw_default_applied = TRUE
      WHERE COALESCE(vsc_tm80uw_default_applied, FALSE) = FALSE;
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

    // Daily queue number (nomor urut nota), resets every Asia/Jakarta calendar day.
    await client.query(`
      ALTER TABLE orders
        ADD COLUMN IF NOT EXISTS queue_date DATE NULL,
        ADD COLUMN IF NOT EXISTS daily_queue_number INT NULL;
    `);
    await client.query(`
      UPDATE orders
      SET queue_date = (created_at AT TIME ZONE 'Asia/Jakarta')::date
      WHERE queue_date IS NULL;
    `);
    await client.query(`
      WITH numbered AS (
        SELECT id,
               ROW_NUMBER() OVER (
                 PARTITION BY queue_date
                 ORDER BY created_at ASC, id ASC
               )::int AS rn
        FROM orders
        WHERE daily_queue_number IS NULL
      )
      UPDATE orders o
      SET daily_queue_number = numbered.rn
      FROM numbered
      WHERE o.id = numbered.id;
    `);
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_daily_queue_number
      ON orders (queue_date, daily_queue_number)
      WHERE queue_date IS NOT NULL AND daily_queue_number IS NOT NULL;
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
