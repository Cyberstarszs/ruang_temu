import { Request, Response, NextFunction } from 'express';
import { pool } from '../../config/database';
import { ensureOwnerAccount, getAccountBalance, recordCashLedgerEntry, recordCashTransfer } from './cashHouseService';
import { saveValidatedBase64Image } from '../../utils/imageUpload';

const CATEGORIES = ['RESTOK_DAPUR', 'RESTOK_BAR', 'PEMBELIAN_PO', 'OPERASIONAL', 'DIVIDEN', 'LAIN_LAIN', 'PENGELUARAN_OWNER'] as const;

export async function uploadCashReceipt(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const image = req.body?.image;
    if (typeof image !== 'string' || !image) {
      res.status(400).json({ success: false, message: 'Foto bukti wajib dikirimkan.' });
      return;
    }
    const saved = await saveValidatedBase64Image({ dataUrl: image, targetSubdir: 'receipts', prefix: 'cash_entry' });
    res.json({ success: true, message: 'Bukti foto berhasil diunggah.', data: saved });
  } catch (err: any) {
    if (err?.statusCode) { res.status(err.statusCode).json({ success: false, message: err.message }); return; }
    next(err);
  }
}

function isValidExpenseCategory(value: unknown): value is (typeof CATEGORIES)[number] {
  return typeof value === 'string' && (CATEGORIES as readonly string[]).includes(value);
}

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
    if (typeof receiptUrl !== 'string' || !/^\/uploads\/receipts\/[a-zA-Z0-9_-]+\.(jpg|png|webp)$/i.test(receiptUrl)) {
      res.status(400).json({ success: false, message: 'Bukti foto kas masuk/keluar wajib dilampirkan.' }); return;
    }
    if (type === 'CASH_OUT' && !CATEGORIES.includes(category)) { res.status(400).json({ success: false, message: 'Kategori pengeluaran tidak valid.' }); return; }
    await client.query('BEGIN');
    await client.query(`SELECT id FROM cash_accounts WHERE id = $1 FOR UPDATE`, [accountId]);
    const balanceBefore = await getAccountBalance(client, accountId);
    if (type === 'CASH_OUT') {
      if (balanceBefore < numericAmount) throw { statusCode: 400, message: 'Saldo akun tidak mencukupi.' };
    }
    const entry = await client.query(`INSERT INTO cash_ledger_entries (account_id, direction, amount, category, description, performed_by, receipt_url) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [accountId, type === 'CASH_IN' ? 'IN' : 'OUT', numericAmount, category, String(description).trim(), req.user?.id, receiptUrl || null]);
    const balanceAfter = type === 'CASH_IN' ? balanceBefore + numericAmount : balanceBefore - numericAmount;
    await client.query(`INSERT INTO audit_logs (user_id, action, target_table, target_id, details) VALUES ($1,'CASH_HOUSE_ENTRY','cash_ledger_entries',$2,$3::jsonb)`, [req.user?.id, entry.rows[0].id, JSON.stringify({ accountId, direction: type === 'CASH_IN' ? 'IN' : 'OUT', amount: numericAmount, category, description: String(description).trim(), balance: { before: balanceBefore, after: balanceAfter } })]);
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

export async function getExpenseRequests(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : '';
    const params: unknown[] = [];
    const conditions: string[] = [];
    if (['PENDING', 'APPROVED', 'REJECTED'].includes(status)) {
      params.push(status);
      conditions.push(`cer.status = $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await pool.query(
      `SELECT cer.*, requester.name AS requester_name, approver.name AS approver_name,
              account.name AS source_account_name
       FROM cash_expense_requests cer
       JOIN users requester ON requester.id = cer.requested_by
       LEFT JOIN users approver ON approver.id = cer.approved_by
       JOIN cash_accounts account ON account.id = cer.source_account_id
       ${where}
       ORDER BY cer.created_at DESC LIMIT 100`,
      params
    );
    res.json({ success: true, data: result.rows });
  } catch (err) { next(err); }
}

export async function createExpenseRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const amount = Number(req.body?.amount);
    const category = req.body?.category;
    const description = String(req.body?.description || '').trim();
    if (!Number.isFinite(amount) || amount <= 0 || !isValidExpenseCategory(category) || !description) {
      res.status(400).json({ success: false, message: 'Nominal, kategori, dan keterangan pengeluaran wajib diisi.' });
      return;
    }
    const requestedAccount = typeof req.body?.sourceAccountId === 'string' ? req.body.sourceAccountId.trim() : '';
    const account = requestedAccount
      ? await pool.query(`SELECT id FROM cash_accounts WHERE id = $1 AND is_active = TRUE`, [requestedAccount])
      : await pool.query(`SELECT id FROM cash_accounts WHERE code = 'HOUSE' AND is_active = TRUE LIMIT 1`);
    if (!account.rows[0]) {
      res.status(400).json({ success: false, message: 'Akun sumber pengeluaran tidak ditemukan.' });
      return;
    }
    const inserted = await pool.query(
      `INSERT INTO cash_expense_requests (requested_by, source_account_id, amount, category, description, receipt_url)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [req.user?.id, account.rows[0].id, amount, category, description, req.body?.receiptUrl || null]
    );
    await pool.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'EXPENSE_REQUESTED', 'cash_expense_requests', $2, $3::jsonb)`,
      [req.user?.id, inserted.rows[0].id, JSON.stringify({ amount, category, description, sourceAccountId: account.rows[0].id })]
    );
    res.status(201).json({ success: true, message: 'Pengajuan pengeluaran dikirim untuk persetujuan Owner.', data: inserted.rows[0] });
  } catch (err) { next(err); }
}

export async function approveExpenseRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const request = await client.query(
      `SELECT * FROM cash_expense_requests WHERE id = $1 FOR UPDATE`,
      [req.params.id]
    );
    if (!request.rows[0]) throw { statusCode: 404, message: 'Pengajuan pengeluaran tidak ditemukan.' };
    const expense = request.rows[0];
    if (expense.status !== 'PENDING') throw { statusCode: 409, message: 'Pengajuan ini sudah diproses.' };
    const ledger = await recordCashLedgerEntry(client, {
      accountId: expense.source_account_id,
      direction: 'OUT',
      amount: Number(expense.amount),
      category: expense.category,
      description: expense.description,
      performedBy: req.user?.id,
      receiptUrl: expense.receipt_url,
    });
    await client.query(
      `UPDATE cash_expense_requests
       SET status = 'APPROVED', approved_by = $1, approved_at = CURRENT_TIMESTAMP, cash_ledger_entry_id = $2
       WHERE id = $3`,
      [req.user?.id, ledger.rows[0].id, expense.id]
    );
    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'EXPENSE_APPROVED', 'cash_expense_requests', $2, $3::jsonb)`,
      [req.user?.id, expense.id, JSON.stringify({ amount: Number(expense.amount), category: expense.category, cashLedgerEntryId: ledger.rows[0].id })]
    );
    await client.query('COMMIT');
    res.json({ success: true, message: 'Pengajuan disetujui dan dicatat sebagai pengeluaran Rumah Kas.' });
  } catch (err: any) {
    await client.query('ROLLBACK').catch(() => {});
    if (err?.statusCode) { res.status(err.statusCode).json({ success: false, message: err.message }); return; }
    next(err);
  } finally { client.release(); }
}

export async function rejectExpenseRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 3) {
      res.status(400).json({ success: false, message: 'Alasan penolakan wajib diisi.' });
      return;
    }
    const result = await pool.query(
      `UPDATE cash_expense_requests
       SET status = 'REJECTED', approved_by = $1, approved_at = CURRENT_TIMESTAMP, rejection_reason = $2
       WHERE id = $3 AND status = 'PENDING' RETURNING *`,
      [req.user?.id, reason, req.params.id]
    );
    if (!result.rows[0]) { res.status(409).json({ success: false, message: 'Pengajuan tidak ditemukan atau sudah diproses.' }); return; }
    await pool.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'EXPENSE_REJECTED', 'cash_expense_requests', $2, $3::jsonb)`,
      [req.user?.id, req.params.id, JSON.stringify({ amount: Number(result.rows[0].amount), category: result.rows[0].category, reason })]
    );
    res.json({ success: true, message: 'Pengajuan pengeluaran ditolak.' });
  } catch (err) { next(err); }
}
