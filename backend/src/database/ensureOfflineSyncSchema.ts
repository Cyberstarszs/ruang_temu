import { pool } from '../config/database';

/**
 * Menambahkan kolom client_offline_id pada tabel transaksional agar sinkronisasi
 * antrean offline dari APK / browser dijamin idempoten (anti duplikat).
 */
export async function ensureOfflineSyncSchema(): Promise<void> {
  await pool.query(`
    ALTER TABLE orders
      ADD COLUMN IF NOT EXISTS client_offline_id VARCHAR(100),
      ADD COLUMN IF NOT EXISTS table_number_snapshot VARCHAR(50);

    CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_client_offline_id
      ON orders (client_offline_id)
      WHERE client_offline_id IS NOT NULL;

    ALTER TABLE cashier_shifts
      ADD COLUMN IF NOT EXISTS client_offline_id VARCHAR(100);

    CREATE UNIQUE INDEX IF NOT EXISTS idx_cashier_shifts_client_offline_id
      ON cashier_shifts (client_offline_id)
      WHERE client_offline_id IS NOT NULL;

    ALTER TABLE cash_movements
      ADD COLUMN IF NOT EXISTS client_offline_id VARCHAR(100);

    CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_movements_client_offline_id
      ON cash_movements (client_offline_id)
      WHERE client_offline_id IS NOT NULL;
  `);
}
