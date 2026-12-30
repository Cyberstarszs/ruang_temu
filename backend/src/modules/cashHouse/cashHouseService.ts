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
  if (input.checkBalance !== false) {
    const balance = await getAccountBalance(client, input.sourceAccountId);
    if (balance < input.amount) throw { statusCode: 400, message: `Saldo akun sumber tidak mencukupi. Saldo tersedia Rp ${balance.toLocaleString('id-ID')}.` };
  }
  const transfer = await client.query(
    `INSERT INTO cash_transfers (source_account_id, destination_account_id, amount, category, description, performed_by, receipt_url, reference_type, reference_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [input.sourceAccountId, input.destinationAccountId, input.amount, input.category, input.description, input.performedBy || null, input.receiptUrl || null, input.referenceType || null, input.referenceId || null]
  );
  const id = transfer.rows[0].id;
  await client.query(`INSERT INTO cash_ledger_entries (account_id, direction, amount, category, description, transfer_id, performed_by, receipt_url) VALUES ($1,'OUT',$2,$3,$4,$5,$6,$7),($8,'IN',$2,$3,$4,$5,$6,$7)`, [input.sourceAccountId, input.amount, input.category, input.description, id, input.performedBy || null, input.receiptUrl || null, input.destinationAccountId]);
  return transfer.rows[0];
}
