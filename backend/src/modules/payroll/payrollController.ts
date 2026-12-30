import { Request, Response, NextFunction } from 'express';
import { pool } from '../../config/database';
import { getAccountBalance, recordCashLedgerEntry } from '../cashHouse/cashHouseService';

function parseMonth(value: unknown): { month: string; start: string; end: string } | null {
  const month = typeof value === 'string' ? value : '';
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) return null;
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  const end = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10);
  return { month, start: `${month}-01`, end };
}

function currentJakartaMonth(): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  return `${parts.find((part) => part.type === 'year')?.value}-${parts.find((part) => part.type === 'month')?.value}`;
}

function numeric(value: unknown): number {
  const result = Number(value || 0);
  return Number.isFinite(result) ? result : 0;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export async function getPayrollOverview(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = parseMonth(req.query.month || currentJakartaMonth());
    if (!parsed) {
      res.status(400).json({ success: false, message: 'Periode harus menggunakan format YYYY-MM.' });
      return;
    }

    const [staffRes, periodRes, advancesRes, accountRes, periodsRes] = await Promise.all([
      pool.query(
        `SELECT u.id, u.name, u.username, u.role, u.is_active,
                pr.hourly_rate, (pr.user_id IS NOT NULL) AS has_rate,
                COALESCE(att.total_hours, 0) AS total_hours
         FROM users u
         LEFT JOIN employee_pay_rates pr ON pr.user_id = u.id
         LEFT JOIN (
           SELECT user_id, SUM(total_hours) AS total_hours
           FROM employee_attendances
           WHERE work_date >= $1::date AND work_date < $2::date
             AND clock_out IS NOT NULL AND status IN ('PRESENT', 'LATE')
           GROUP BY user_id
         ) att ON att.user_id = u.id
         WHERE u.role IN ('CASHIER', 'EMPLOYEE')
           AND (u.is_active = TRUE OR COALESCE(att.total_hours, 0) > 0)
         ORDER BY u.is_active DESC, u.name ASC`,
        [parsed.start, parsed.end]
      ),
      pool.query(
        `SELECT id, period_month, status, created_at, paid_at
         FROM payroll_periods WHERE period_month = $1::date LIMIT 1`,
        [parsed.start]
      ),
      pool.query(
        `SELECT a.id, a.user_id, u.name AS employee_name, a.amount, a.outstanding_amount,
                a.description, a.created_at
         FROM employee_cash_advances a JOIN users u ON u.id = a.user_id
         WHERE a.outstanding_amount > 0 ORDER BY a.created_at, a.id LIMIT 150`
      ),
      pool.query(
        `SELECT a.id, a.name,
                a.opening_balance + COALESCE(SUM(CASE WHEN l.direction = 'IN' THEN l.amount ELSE -l.amount END), 0) AS balance
         FROM cash_accounts a LEFT JOIN cash_ledger_entries l ON l.account_id = a.id
         WHERE a.code = 'HOUSE' AND a.is_active = TRUE GROUP BY a.id LIMIT 1`
      ),
      pool.query(`SELECT id, period_month, status, created_at, paid_at FROM payroll_periods ORDER BY period_month DESC LIMIT 12`),
    ]);

    let period: any = periodRes.rows[0] || null;
    if (period) {
      const itemsRes = await pool.query(
        `SELECT pi.*, u.name AS employee_name, u.role AS employee_role,
                COALESCE((SELECT SUM(a.outstanding_amount) FROM employee_cash_advances a WHERE a.user_id = pi.user_id), 0) AS outstanding_advances
         FROM payroll_items pi JOIN users u ON u.id = pi.user_id
         WHERE pi.payroll_period_id = $1 ORDER BY u.name`,
        [period.id]
      );
      period = { ...period, items: itemsRes.rows.map((item) => ({
        ...item,
        total_hours: numeric(item.total_hours),
        hourly_rate_snapshot: numeric(item.hourly_rate_snapshot),
        base_amount: numeric(item.base_amount),
        commission_amount: numeric(item.commission_amount),
        advance_deduction: numeric(item.advance_deduction),
        net_amount: numeric(item.net_amount),
        outstanding_advances: numeric(item.outstanding_advances),
      })) };
    }

    res.json({
      success: true,
      data: {
        month: parsed.month,
        employees: staffRes.rows.map((employee) => ({
          ...employee,
          hourly_rate: employee.hourly_rate === null ? null : numeric(employee.hourly_rate),
          total_hours: numeric(employee.total_hours),
          is_active: Boolean(employee.is_active),
          has_rate: Boolean(employee.has_rate),
        })),
        period,
        periods: periodsRes.rows,
        advances: advancesRes.rows.map((advance) => ({ ...advance, amount: numeric(advance.amount), outstanding_amount: numeric(advance.outstanding_amount) })),
        houseAccount: accountRes.rows[0] || null,
      },
    });
  } catch (err) { next(err); }
}

export async function updateEmployeePayRate(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    const rate = roundMoney(Number(req.body?.hourlyRate));
    if (!Number.isFinite(rate) || rate <= 0 || rate > 100000000) {
      res.status(400).json({ success: false, message: 'Tarif per jam harus lebih dari 0 dan maksimal Rp100.000.000.' });
      return;
    }
    await client.query('BEGIN');
    const userRes = await client.query(
      `SELECT id, name FROM users WHERE id = $1 AND role IN ('CASHIER', 'EMPLOYEE') FOR UPDATE`,
      [req.params.userId]
    );
    if (userRes.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'Karyawan aktif tidak ditemukan.' });
      return;
    }
    const previousRate = await client.query(
      `SELECT hourly_rate FROM employee_pay_rates WHERE user_id = $1 FOR UPDATE`,
      [req.params.userId]
    );
    await client.query(
      `INSERT INTO employee_pay_rates (user_id, hourly_rate, updated_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET hourly_rate = EXCLUDED.hourly_rate, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP`,
      [req.params.userId, rate, req.user?.id]
    );
    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'PAY_RATE_UPDATED', 'employee_pay_rates', $2, $3::jsonb)`,
      [req.user?.id, req.params.userId, JSON.stringify({ employeeName: userRes.rows[0].name, before: { hourlyRate: previousRate.rows[0]?.hourly_rate ?? null }, after: { hourlyRate: rate } })]
    );
    await client.query('COMMIT');
    res.json({ success: true, message: `Tarif per jam ${userRes.rows[0].name} berhasil disimpan.` });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally { client.release(); }
}

export async function createPayrollPeriod(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    const parsed = parseMonth(req.body?.month);
    if (!parsed) {
      res.status(400).json({ success: false, message: 'Periode harus menggunakan format YYYY-MM.' });
      return;
    }
    await client.query('BEGIN');

    const missingRates = await client.query(
      `SELECT u.name FROM users u LEFT JOIN employee_pay_rates pr ON pr.user_id = u.id
       WHERE u.role IN ('CASHIER', 'EMPLOYEE') AND pr.hourly_rate IS NULL
         AND (u.is_active = TRUE OR EXISTS (
           SELECT 1 FROM employee_attendances ea
           WHERE ea.user_id = u.id AND ea.work_date >= $1::date AND ea.work_date < $2::date
             AND ea.clock_out IS NOT NULL AND ea.status IN ('PRESENT', 'LATE')
         ))
       ORDER BY u.name`,
      [parsed.start, parsed.end]
    );
    if (missingRates.rows.length > 0) {
      await client.query('ROLLBACK');
      res.status(400).json({
        success: false,
        message: `Tarif per jam belum diatur untuk: ${missingRates.rows.map((row) => row.name).join(', ')}.`,
      });
      return;
    }

    const inserted = await client.query(
      `INSERT INTO payroll_periods (period_month, created_by) VALUES ($1::date, $2)
       ON CONFLICT (period_month) DO NOTHING RETURNING id, period_month, status`,
      [parsed.start, req.user?.id]
    );
    if (inserted.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(409).json({ success: false, message: 'Payroll untuk bulan ini sudah pernah dibuat.' });
      return;
    }
    const period = inserted.rows[0];
    const items = await client.query(
      `WITH hours AS (
         SELECT user_id, SUM(total_hours) AS total_hours
         FROM employee_attendances
         WHERE work_date >= $2::date AND work_date < $3::date
           AND clock_out IS NOT NULL AND status IN ('PRESENT', 'LATE')
         GROUP BY user_id
       )
       INSERT INTO payroll_items (payroll_period_id, user_id, total_hours, hourly_rate_snapshot, base_amount, net_amount)
       SELECT $1, u.id, COALESCE(hours.total_hours, 0), pr.hourly_rate,
              ROUND(COALESCE(hours.total_hours, 0) * pr.hourly_rate, 2),
              ROUND(COALESCE(hours.total_hours, 0) * pr.hourly_rate, 2)
       FROM users u JOIN employee_pay_rates pr ON pr.user_id = u.id
       LEFT JOIN hours ON hours.user_id = u.id
       WHERE u.role IN ('CASHIER', 'EMPLOYEE')
         AND (u.is_active = TRUE OR COALESCE(hours.total_hours, 0) > 0)
       RETURNING id`,
      [period.id, parsed.start, parsed.end]
    );
    if (items.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(400).json({ success: false, message: 'Belum ada karyawan aktif untuk dibuatkan payroll.' });
      return;
    }
    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'PAYROLL_PERIOD_CREATED', 'payroll_periods', $2, $3::jsonb)`,
      [req.user?.id, period.id, JSON.stringify({ month: parsed.month, employeeCount: items.rows.length })]
    );
    await client.query('COMMIT');
    res.status(201).json({ success: true, message: 'Draft payroll bulanan berhasil dibuat.', data: period });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally { client.release(); }
}

export async function updatePayrollItem(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    const commission = roundMoney(Number(req.body?.commissionAmount));
    const deduction = roundMoney(Number(req.body?.advanceDeduction));
    if (!Number.isFinite(commission) || commission < 0 || commission > 999999999999.99 ||
        !Number.isFinite(deduction) || deduction < 0 || deduction > 999999999999.99) {
      res.status(400).json({ success: false, message: 'Komisi dan potongan kasbon harus berupa nominal 0 atau lebih.' });
      return;
    }
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT pi.*, p.status FROM payroll_items pi
       JOIN payroll_periods p ON p.id = pi.payroll_period_id
       WHERE pi.id = $1 AND pi.payroll_period_id = $2 FOR UPDATE OF pi, p`,
      [req.params.itemId, req.params.periodId]
    );
    if (result.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'Baris payroll tidak ditemukan.' });
      return;
    }
    const item = result.rows[0];
    if (item.status !== 'DRAFT') {
      await client.query('ROLLBACK');
      res.status(409).json({ success: false, message: 'Payroll yang sudah dibayar tidak dapat diubah.' });
      return;
    }
    const outstanding = await client.query(
      `SELECT COALESCE(SUM(outstanding_amount), 0) AS total FROM employee_cash_advances WHERE user_id = $1`,
      [item.user_id]
    );
    if (deduction > numeric(outstanding.rows[0]?.total)) {
      await client.query('ROLLBACK');
      res.status(400).json({ success: false, message: 'Potongan melebihi total kasbon karyawan yang masih terbuka.' });
      return;
    }
    const base = numeric(item.base_amount);
    const net = base + commission - deduction;
    if (net < 0) {
      await client.query('ROLLBACK');
      res.status(400).json({ success: false, message: 'Potongan tidak boleh melebihi gaji pokok dan komisi.' });
      return;
    }
    await client.query(
      `UPDATE payroll_items SET commission_amount = $1, advance_deduction = $2, net_amount = $3 WHERE id = $4`,
      [commission, deduction, net, item.id]
    );
    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'PAYROLL_ITEM_UPDATED', 'payroll_items', $2, $3::jsonb)`,
      [req.user?.id, item.id, JSON.stringify({
        before: { commissionAmount: numeric(item.commission_amount), advanceDeduction: numeric(item.advance_deduction), netAmount: numeric(item.net_amount) },
        after: { commissionAmount: commission, advanceDeduction: deduction, netAmount: net },
      })]
    );
    await client.query('COMMIT');
    res.json({ success: true, message: 'Komisi dan potongan kasbon berhasil disimpan.' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally { client.release(); }
}

export async function createCashAdvance(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    const employeeId = String(req.body?.employeeId || '');
    const amount = roundMoney(Number(req.body?.amount));
    const description = String(req.body?.description || '').trim();
    if (!employeeId || !Number.isFinite(amount) || amount <= 0 || amount > 999999999999.99 || !description || description.length > 500) {
      res.status(400).json({ success: false, message: 'Karyawan, nominal kasbon, dan keterangan wajib diisi.' });
      return;
    }
    await client.query('BEGIN');
    const employee = await client.query(
      `SELECT id, name FROM users WHERE id = $1 AND role IN ('CASHIER', 'EMPLOYEE') AND is_active = TRUE`,
      [employeeId]
    );
    if (employee.rows.length === 0) throw { statusCode: 404, message: 'Karyawan aktif tidak ditemukan.' };

    const account = await client.query(`SELECT id FROM cash_accounts WHERE code = 'HOUSE' AND is_active = TRUE FOR UPDATE`);
    if (account.rows.length === 0) throw { statusCode: 400, message: 'Akun Rumah Kas belum tersedia.' };
    if (await getAccountBalance(client, account.rows[0].id) < amount) {
      throw { statusCode: 400, message: 'Saldo Rumah Kas tidak mencukupi untuk kasbon ini.' };
    }

    const advance = await client.query(
      `INSERT INTO employee_cash_advances (user_id, amount, outstanding_amount, description, created_by)
       VALUES ($1, $2, $2, $3, $4) RETURNING id`,
      [employeeId, amount, description, req.user?.id]
    );
    const ledger = await recordCashLedgerEntry(client, {
      accountId: account.rows[0].id,
      direction: 'OUT',
      amount,
      category: 'KASBON',
      description: `Kasbon ${employee.rows[0].name}: ${description}`,
      performedBy: req.user?.id,
    });
    await client.query(`UPDATE employee_cash_advances SET cash_ledger_entry_id = $1 WHERE id = $2`, [ledger.rows[0].id, advance.rows[0].id]);
    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'EMPLOYEE_CASH_ADVANCE_CREATED', 'employee_cash_advances', $2, $3::jsonb)`,
      [req.user?.id, advance.rows[0].id, JSON.stringify({ employeeId, amount, description, cashLedgerEntryId: ledger.rows[0].id })]
    );
    await client.query('COMMIT');
    res.status(201).json({ success: true, message: `Kasbon ${employee.rows[0].name} berhasil dicatat.` });
  } catch (err: any) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.statusCode) { res.status(err.statusCode).json({ success: false, message: err.message }); return; }
    next(err);
  } finally { client.release(); }
}

export async function payPayrollPeriod(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const periodRes = await client.query(`SELECT id, status, period_month FROM payroll_periods WHERE id = $1 FOR UPDATE`, [req.params.periodId]);
    if (periodRes.rows.length === 0) throw { statusCode: 404, message: 'Periode payroll tidak ditemukan.' };
    const period = periodRes.rows[0];
    if (period.status !== 'DRAFT') throw { statusCode: 409, message: 'Payroll ini sudah pernah dibayar.' };

    const account = await client.query(`SELECT id FROM cash_accounts WHERE code = 'HOUSE' AND is_active = TRUE FOR UPDATE`);
    if (account.rows.length === 0) throw { statusCode: 400, message: 'Akun Rumah Kas belum tersedia.' };
    const items = await client.query(
      `SELECT pi.*, u.name AS employee_name FROM payroll_items pi
       JOIN users u ON u.id = pi.user_id
       WHERE pi.payroll_period_id = $1 ORDER BY pi.user_id FOR UPDATE OF pi`,
      [period.id]
    );
    if (items.rows.length === 0) throw { statusCode: 400, message: 'Payroll ini tidak memiliki karyawan.' };

    const payoutTotal = items.rows.reduce((sum, item) => sum + numeric(item.net_amount), 0);
    const balance = await getAccountBalance(client, account.rows[0].id);
    if (balance < payoutTotal) {
      throw { statusCode: 400, message: `Saldo Rumah Kas tidak mencukupi. Tersedia Rp ${balance.toLocaleString('id-ID')}, payroll Rp ${payoutTotal.toLocaleString('id-ID')}.` };
    }

    for (const item of items.rows) {
      const deduction = numeric(item.advance_deduction);
      if (deduction > 0) {
        const advances = await client.query(
          `SELECT id, outstanding_amount FROM employee_cash_advances
           WHERE user_id = $1 AND outstanding_amount > 0 ORDER BY created_at, id FOR UPDATE`,
          [item.user_id]
        );
        const available = advances.rows.reduce((sum, advance) => sum + numeric(advance.outstanding_amount), 0);
        if (available < deduction) {
          const userRes = await client.query(`SELECT name FROM users WHERE id = $1`, [item.user_id]);
          throw { statusCode: 409, message: `Saldo kasbon ${userRes.rows[0]?.name || 'karyawan'} berubah dan tidak lagi mencukupi potongan draft. Perbarui payroll lalu coba lagi.` };
        }
        let remaining = deduction;
        for (const advance of advances.rows) {
          if (remaining <= 0) break;
          const applied = Math.min(remaining, numeric(advance.outstanding_amount));
          await client.query(`UPDATE employee_cash_advances SET outstanding_amount = outstanding_amount - $1 WHERE id = $2`, [applied, advance.id]);
          await client.query(`INSERT INTO payroll_advance_deductions (payroll_item_id, cash_advance_id, amount) VALUES ($1, $2, $3)`, [item.id, advance.id, applied]);
          remaining -= applied;
        }
      }
      const net = numeric(item.base_amount) + numeric(item.commission_amount) - deduction;
      if (net < 0) throw { statusCode: 400, message: 'Potongan payroll melebihi nilai gaji bersih.' };
      if (net > 0) {
        const ledger = await recordCashLedgerEntry(client, {
          accountId: account.rows[0].id,
          direction: 'OUT',
          amount: net,
          category: 'PAYROLL',
          description: `Gaji ${String(period.period_month).slice(0, 7)} - ${item.employee_name}`,
          performedBy: req.user?.id,
        });
        await client.query(`UPDATE payroll_items SET cash_ledger_entry_id = $1 WHERE id = $2`, [ledger.rows[0].id, item.id]);
      }
    }
    await client.query(`UPDATE payroll_periods SET status = 'PAID', paid_by = $1, paid_at = CURRENT_TIMESTAMP WHERE id = $2`, [req.user?.id, period.id]);
    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'PAYROLL_PERIOD_PAID', 'payroll_periods', $2, $3::jsonb)`,
      [req.user?.id, period.id, JSON.stringify({ totalPaid: payoutTotal, employeeCount: items.rows.length, accountId: account.rows[0].id })]
    );
    await client.query('COMMIT');
    res.json({ success: true, message: `Payroll dibayar dari Rumah Kas sebesar Rp ${payoutTotal.toLocaleString('id-ID')}.` });
  } catch (err: any) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.statusCode) { res.status(err.statusCode).json({ success: false, message: err.message }); return; }
    next(err);
  } finally { client.release(); }
}
