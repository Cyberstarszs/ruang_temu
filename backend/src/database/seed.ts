import bcrypt from 'bcryptjs';
import { pool } from '../config/database';

export async function runSeed() {
  console.log('[Seed] Seeding clean initial data (users & default settings only)...');
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 0. RESET SEMUA TABEL AGAR BERSIH DARI DATA DEMO / TRANSAKSI / PRODUK / RESEP
    console.log('[Seed] Cleaning all existing data...');
    await client.query(`
      TRUNCATE TABLE
        order_payments,
        order_items,
        print_queue,
        orders,
        cash_movements,
        cashier_shifts,
        employee_attendances,
        audit_logs,
        purchase_order_items,
        purchase_orders,
        suppliers,
        modifier_options,
        product_recipes,
        product_variants,
        products,
        stock_movements,
        ingredients,
        reservations,
        dining_tables,
        customers,
        promos,
        store_settings,
        users
      CASCADE;
    `);

    // 1. DEFAULT STORE SETTINGS (MINIMAL)
    console.log('[Seed] Seeding default store settings...');
    await client.query(`
      INSERT INTO store_settings (store_name)
      VALUES ('RUANG TEMU');
    `);

    // 2. USER LOGIN AWAL (OWNER & KASIR)
    console.log('[Seed] Seeding login users...');
    const salt = await bcrypt.genSalt(10);
    const ownerPass = await bcrypt.hash('owner123', salt);
    const cashierPass = await bcrypt.hash('kasir123', salt);

    await client.query(
      `
      INSERT INTO users (name, username, password_hash, role, pin_code)
      VALUES
        ('Owner Ruang Temu', 'owner', $1, 'OWNER', '123456'),
        ('Kasir Ruang Temu', 'kasir', $2, 'CASHIER', NULL);
      `,
      [ownerPass, cashierPass]
    );

    await client.query('COMMIT');
    console.log('[Seed] ========================================================');
    console.log('[Seed] CLEAN INITIAL DATABASE READY!');
    console.log('[Seed] - Users: owner (owner123, PIN 123456), kasir (kasir123)');
    console.log('[Seed] - Produk, resep, bahan, meja & transaksi: KOSONG (0 data)');
    console.log('[Seed] ========================================================');
  } catch (err: any) {
    await client.query('ROLLBACK');
    console.error('[Seed] Seeding failed:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runSeed()
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
}
