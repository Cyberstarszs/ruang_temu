import { Request, Response, NextFunction } from 'express';
import { pool } from '../../config/database';
import { ensureOwnerAccount, getAccountBalance, recordCashTransfer } from './cashHouseService';

const CATEGORIES = ['RESTOK_DAPUR', 'RESTOK_BAR', 'PEMBELIAN_PO', 'OPERASIONAL', 'DIVIDEN', 'LAIN_LAIN', 'PENGELUARAN_OWNER'] as const;

export async function getCashHouseOverview(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await pool.query(`
      INSERT INTO cash_accounts (code, name, account_type, owner_id)
      SELECT 'OWNER_' || u.id::text, 'Kas ' || u.name, 'OWNER', u.id
      FROM users u WHERE u.role = 'OWNER' AND u.is_active = TRUE
      ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, is_active = TRUE, updated_at = CURRENT_TIMESTAMP
    `);
    const accounts = await pool.query(`SELECT a.*, u.name AS owner_name FROM cash_accounts a LEFT JOIN users u ON u.id = a.owner_id WHERE a.is_active = TRUE ORDER BY CASE a.account_type WHEN 'HOUSE' THEN 1 WHEN 'OWNER' THEN 2 WHEN 'CASHIER' THEN 3 ELSE 4 END, a.name`);
    const balances = await Promise.all(accounts.rows.map(async (account) => ({ ...account, balance: await getAccountBalance(pool as any, account.id) })));
    const ledger = await pool.query(`SELECT l.*, a.name AS account_name, u.name AS performed_by_name FROM cash_ledger_entries l JOIN cash_accounts a ON a.id = l.account_id LEFT JOIN users u ON u.id = l.performed_by ORDER BY l.created_at DESC LIMIT 100`);
    // Laci kasir adalah akun operasional yang dipindahkan melalui fitur setoran.
    // Jangan memasukkannya ke total Rumah Kas agar saldo tidak terdistorsi oleh
    // histori kasir lama yang belum dimirror sebagai ledger Rumah Kas.
    const totalBalance = balances
      .filter((account) => ['HOUSE', 'OWNER', 'BANK', 'QRIS'].includes(account.account_type))
      .reduce((sum, account) => sum + Number(account.balance || 0), 0);
    res.json({ success: true, data: { accounts: balances, totalBalance, categories: CATEGORIES, ledger: ledger.rows } });
  } catch (err) { next(err); }
}

export async function createCashEntry(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    const { accountId, type, amount, category = 'LAIN_LAIN', description, receiptUrl } = req.body || {};
    const numericAmount = Number(amount);
    if (!accountId || !['CASH_IN', 'CASH_OUT'].includes(type) || !Number.isFinite(numericAmount) || numericAmount <= 0 || !String(description || '').trim()) {
      res.status(400).json({ success: false, message: 'Akun, jenis, nominal, dan keterangan wajib diisi.' }); return;
    }
    if (type === 'CASH_OUT' && !CATEGORIES.includes(category)) { res.status(400).json({ success: false, message: 'Kategori pengeluaran tidak valid.' }); return; }
    await client.query('BEGIN');
    if (type === 'CASH_OUT' && (await getAccountBalance(client, accountId)) < numericAmount) throw { statusCode: 400, message: 'Saldo akun tidak mencukupi.' };
    await client.query(`INSERT INTO cash_ledger_entries (account_id, direction, amount, category, description, performed_by, receipt_url) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [accountId, type === 'CASH_IN' ? 'IN' : 'OUT', numericAmount, category, String(description).trim(), req.user?.id, receiptUrl || null]);
    await client.query(`INSERT INTO audit_logs (user_id, action, target_table, target_id, details) VALUES ($1,'CASH_HOUSE_ENTRY','cash_ledger_entries',$2,$3::jsonb)`, [req.user?.id, accountId, JSON.stringify({ type, amount: numericAmount, category })]);
    await client.query('COMMIT');
    res.status(201).json({ success: true, message: 'Mutasi Rumah Kas berhasil dicatat.' });
  } catch (err: any) { await client.query('ROLLBACK').catch(() => {}); if (err.statusCode) { res.status(err.statusCode).json({ success: false, message: err.message }); return; } next(err); } finally { client.release(); }
}

export async function createCashTransfer(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    const { sourceAccountId, destinationAccountId, amount, description, receiptUrl } = req.body || {};
    const numericAmount = Number(amount);
    if (!sourceAccountId || !destinationAccountId || sourceAccountId === destinationAccountId || !Number.isFinite(numericAmount) || numericAmount <= 0 || !String(description || '').trim()) { res.status(400).json({ success: false, message: 'Akun sumber, tujuan, nominal, dan keterangan wajib diisi.' }); return; }
    await client.query('BEGIN');
    await recordCashTransfer(client, { sourceAccountId, destinationAccountId, amount: numericAmount, category: 'TRANSFER_INTERNAL', description: String(description).trim(), performedBy: req.user?.id, receiptUrl });
    await client.query('COMMIT');
    res.status(201).json({ success: true, message: 'Transfer antar akun berhasil dicatat.' });
  } catch (err: any) { await client.query('ROLLBACK').catch(() => {}); if (err.statusCode) { res.status(err.statusCode).json({ success: false, message: err.message }); return; } next(err); } finally { client.release(); }
}
