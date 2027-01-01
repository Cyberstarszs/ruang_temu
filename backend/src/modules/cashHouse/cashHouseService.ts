import { PoolClient } from 'pg';

export async function ensureOwnerAccount(client: PoolClient, ownerId: string): Promise<string> {
  const result = await client.query(
    `INSERT INTO cash_accounts (code, name, account_type, owner_id)
     SELECT 'OWNER_' || id::text, 'Kas ' || name, 'OWNER', id FROM users WHERE id = $1 AND role = 'OWNER'
     ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, is_active = TRUE
     RETURNING id`,
    [ownerId]
  );
  if (!result.rows[0]) throw { statusCode: 400, message: 'Akun kas Owner tidak ditemukan.' };
  return result.rows[0].id;
}

export async function ensureShiftAccount(client: PoolClient, shiftId: string): Promise<string> {
  const result = await client.query(
    `INSERT INTO cash_accounts (code, name, account_type, shift_id)
     SELECT 'SHIFT_' || s.id::text, 'Laci ' || u.name, 'CASHIER', s.id
     FROM cashier_shifts s JOIN users u ON u.id = s.cashier_id WHERE s.id = $1
     ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, is_active = TRUE
     RETURNING id`,
    [shiftId]
  );
  if (!result.rows[0]) throw { statusCode: 400, message: 'Akun laci kasir tidak ditemukan.' };
  return result.rows[0].id;
}

export async function ensureNonCashAccount(client: PoolClient, paymentMethod: string): Promise<string> {
  const method = String(paymentMethod || '').toUpperCase();
  const isQris = method === 'QRIS';
  const code = isQris ? 'NONCASH_QRIS' : `NONCASH_${method || 'OTHER'}`;
  const name = isQris ? 'QRIS Ruang Temu' : `Non-Tunai ${method || 'Lainnya'}`;
  const accountType = isQris ? 'QRIS' : 'BANK';
  const result = await client.query(
    `INSERT INTO cash_accounts (code, name, account_type)
     VALUES ($1, $2, $3)
     ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, is_active = TRUE
     RETURNING id`,
    [code, name, accountType]
  );
  return result.rows[0].id;
}

export async function getAccountBalance(client: PoolClient, accountId: string): Promise<number> {
  const result = await client.query(
    `SELECT a.opening_balance + COALESCE(SUM(CASE WHEN l.direction = 'IN' THEN l.amount ELSE -l.amount END), 0) AS balance
     FROM cash_accounts a LEFT JOIN cash_ledger_entries l ON l.account_id = a.id
     WHERE a.id = $1 GROUP BY a.id`,
    [accountId]
  );
  return Number(result.rows[0]?.balance || 0);
}

export async function recordCashLedgerEntry(client: PoolClient, input: { accountId: string; direction: 'IN' | 'OUT'; amount: number; category: string; description: string; performedBy?: string | null; receiptUrl?: string | null }) {
  if (input.direction === 'OUT') {
    await client.query(`SELECT id FROM cash_accounts WHERE id = $1 FOR UPDATE`, [input.accountId]);
    const balance = await getAccountBalance(client, input.accountId);
    if (balance < input.amount) throw { statusCode: 400, message: `Saldo akun sumber tidak mencukupi. Saldo tersedia Rp ${balance.toLocaleString('id-ID')}.` };
  }
  return client.query(`INSERT INTO cash_ledger_entries (account_id, direction, amount, category, description, performed_by, receipt_url) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`, [input.accountId, input.direction, input.amount, input.category, input.description, input.performedBy || null, input.receiptUrl || null]);
}

export async function recordCashTransfer(client: PoolClient, input: {
  sourceAccountId: string; destinationAccountId: string; amount: number; category: string;
  description: string; performedBy?: string | null; receiptUrl?: string | null;
  referenceType?: string | null; referenceId?: string | null; checkBalance?: boolean;
}) {
  await client.query(
    `SELECT id FROM cash_accounts WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`,
    [[input.sourceAccountId, input.destinationAccountId]]
  );
  const sourceBalanceBefore = await getAccountBalance(client, input.sourceAccountId);
  if (input.checkBalance !== false) {
    if (sourceBalanceBefore < input.amount) throw { statusCode: 400, message: `Saldo akun sumber tidak mencukupi. Saldo tersedia Rp ${sourceBalanceBefore.toLocaleString('id-ID')}.` };
  }
  const destinationBalanceBefore = await getAccountBalance(client, input.destinationAccountId);
  const transfer = await client.query(
    `INSERT INTO cash_transfers (source_account_id, destination_account_id, amount, category, description, performed_by, receipt_url, reference_type, reference_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [input.sourceAccountId, input.destinationAccountId, input.amount, input.category, input.description, input.performedBy || null, input.receiptUrl || null, input.referenceType || null, input.referenceId || null]
  );
  const id = transfer.rows[0].id;
  await client.query(`INSERT INTO cash_ledger_entries (account_id, direction, amount, category, description, transfer_id, performed_by, receipt_url) VALUES ($1,'OUT',$2,$3,$4,$5,$6,$7),($8,'IN',$2,$3,$4,$5,$6,$7)`, [input.sourceAccountId, input.amount, input.category, input.description, id, input.performedBy || null, input.receiptUrl || null, input.destinationAccountId]);
  await client.query(
    `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
     VALUES ($1, 'CASH_TRANSFER', 'cash_transfers', $2, $3::jsonb)`,
    [input.performedBy || null, id, JSON.stringify({
      amount: input.amount,
      category: input.category,
      sourceAccountId: input.sourceAccountId,
      destinationAccountId: input.destinationAccountId,
      sourceBalance: { before: sourceBalanceBefore, after: sourceBalanceBefore - input.amount },
      destinationBalance: { before: destinationBalanceBefore, after: destinationBalanceBefore + input.amount },
      referenceType: input.referenceType || null,
      referenceId: input.referenceId || null,
    })]
  );
  return transfer.rows[0];
}
