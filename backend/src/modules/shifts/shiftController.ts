import { Request, Response, NextFunction } from 'express';
import { pool } from '../../config/database';
import { saveValidatedBase64Image } from '../../utils/imageUpload';
import { ensureNonCashAccount, ensureOwnerAccount, ensureShiftAccount, recordCashLedgerEntry, recordCashTransfer } from '../cashHouse/cashHouseService';

interface Queryable {
  query: (text: string, params?: any[]) => Promise<{ rows: any[] }>;
}

interface ShiftFinancials {
  openingCash: number;
  cashSalesTotal: number;
  totalCashIn: number;
  totalCashOut: number;
  expectedCash: number;
  openingNonCash: number;
  nonCashSalesTotal: number;
  qrisSalesTotal: number;
  debitCardSalesTotal: number;
  bankTransferSalesTotal: number;
  totalNonCashIn: number;
  totalNonCashOut: number;
  expectedNonCash: number;
  orderCount: number;
}

const REQUIRED_CASH_FLOAT = 200_000;

async function autoApproveNonCashDeposits(client: Queryable, shiftId: string, approvedBy: string | null, cashRequestId: string) {
  const pending = await client.query(
    `SELECT * FROM cash_deposit_requests
     WHERE shift_id = $1 AND status = 'PENDING' AND deposit_type = 'SETORAN_NON_TUNAI'
     ORDER BY created_at ASC
     FOR UPDATE`,
    [shiftId]
  );
  for (const request of pending.rows) {
    const sourceAccountId = await ensureNonCashAccount(client as any, request.payment_method);
    await recordCashLedgerEntry(client as any, {
      accountId: sourceAccountId,
      direction: 'IN',
      amount: Number(request.amount),
      category: 'PENJUALAN_NON_TUNAI',
      description: `Penerimaan ${request.payment_method || 'non-tunai'} untuk pesanan ${request.order_id || '-'}`,
      performedBy: approvedBy,
    });
    const destinationAccountId = await ensureOwnerAccount(client as any, request.recipient_owner_id);
    const transfer = await recordCashTransfer(client as any, {
      sourceAccountId,
      destinationAccountId,
      amount: Number(request.amount),
      category: 'SETORAN_NON_TUNAI',
      description: `Setoran ${request.payment_method || 'non-tunai'} ke Owner dari pesanan ${request.order_id || '-'}`,
      performedBy: approvedBy,
      referenceType: 'NON_CASH_DEPOSIT_REQUEST',
      referenceId: request.id,
      checkBalance: true,
    });
    await client.query(
      `UPDATE cash_deposit_requests
       SET status = 'APPROVED', approved_by = $1, cash_transfer_id = $2, decided_at = CURRENT_TIMESTAMP
       WHERE id = $3`,
      [approvedBy, transfer.id, request.id]
    );
    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'DEPOSIT_NON_CASH_AUTO_APPROVED', 'cash_deposit_requests', $2, $3::jsonb)`,
      [approvedBy, request.id, JSON.stringify({ amount: request.amount, paymentMethod: request.payment_method, recipientOwnerId: request.recipient_owner_id, cashRequestId, cashTransferId: transfer.id })]
    );
  }
}

async function autoRejectNonCashDeposits(client: Queryable, shiftId: string, rejectedBy: string | null, reason: string, cashRequestId: string) {
  const rejected = await client.query(
    `UPDATE cash_deposit_requests
     SET status = 'REJECTED', approved_by = $1, rejection_reason = $2, decided_at = CURRENT_TIMESTAMP
     WHERE shift_id = $3 AND status = 'PENDING' AND deposit_type = 'SETORAN_NON_TUNAI'
     RETURNING id, amount, payment_method, recipient_owner_id`,
    [rejectedBy, `Setoran tunai ditolak: ${reason}`, shiftId]
  );
  for (const request of rejected.rows) {
    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'DEPOSIT_NON_CASH_AUTO_REJECTED', 'cash_deposit_requests', $2, $3::jsonb)`,
      [rejectedBy, request.id, JSON.stringify({ amount: request.amount, paymentMethod: request.payment_method, recipientOwnerId: request.recipient_owner_id, reason, cashRequestId })]
    );
  }
}

/** Computes live Tunai & Non-Tunai shift totals using consistent payment_channel filtering. */
async function computeShiftFinancials(
  db: Queryable,
  shiftId: string,
  openingCashRaw: unknown
): Promise<ShiftFinancials> {
  const salesRes = await db.query(
    `SELECT
       COALESCE(SUM(CASE WHEN op.payment_method = 'CASH' THEN op.amount_paid ELSE 0 END), 0) as cash_sales_total,
       COALESCE(SUM(CASE WHEN op.payment_method != 'CASH' THEN op.amount_paid ELSE 0 END), 0) as non_cash_sales_total,
       COALESCE(SUM(CASE WHEN op.payment_method = 'QRIS' THEN op.amount_paid ELSE 0 END), 0) as qris_sales_total,
       COALESCE(SUM(CASE WHEN op.payment_method = 'DEBIT_CARD' THEN op.amount_paid ELSE 0 END), 0) as debit_card_sales_total,
       COALESCE(SUM(CASE WHEN op.payment_method = 'BANK_TRANSFER' THEN op.amount_paid ELSE 0 END), 0) as bank_transfer_sales_total,
       COUNT(DISTINCT o.id) as order_count
     FROM orders o
     LEFT JOIN order_payments op ON o.id = op.order_id
     WHERE o.shift_id = $1 AND o.status = 'PAID'`,
    [shiftId]
  );

  const pettyRes = await db.query(
    `SELECT
       COALESCE(SUM(CASE WHEN type = 'CASH_IN' AND COALESCE(payment_channel, 'CASH') = 'CASH' THEN amount ELSE 0 END), 0) as total_cash_in,
       COALESCE(SUM(CASE WHEN type = 'CASH_OUT' AND COALESCE(payment_channel, 'CASH') = 'CASH' THEN amount ELSE 0 END), 0) as total_cash_out,
       COALESCE(SUM(CASE WHEN type = 'CASH_IN' AND payment_channel = 'NON_CASH' THEN amount ELSE 0 END), 0) as total_non_cash_in,
       COALESCE(SUM(CASE WHEN type = 'CASH_OUT' AND payment_channel = 'NON_CASH' THEN amount ELSE 0 END), 0) as total_non_cash_out
     FROM cash_movements
     WHERE shift_id = $1`,
    [shiftId]
  );

  const openingCash = Number(openingCashRaw || 0);
  const cashSalesTotal = Number(salesRes.rows[0]?.cash_sales_total || 0);
  const totalCashIn = Number(pettyRes.rows[0]?.total_cash_in || 0);
  const totalCashOut = Number(pettyRes.rows[0]?.total_cash_out || 0);
  const expectedCash = openingCash + totalCashIn - totalCashOut + cashSalesTotal;

  const openingNonCash = 0;
  const nonCashSalesTotal = Number(salesRes.rows[0]?.non_cash_sales_total || 0);
  const qrisSalesTotal = Number(salesRes.rows[0]?.qris_sales_total || 0);
  const debitCardSalesTotal = Number(salesRes.rows[0]?.debit_card_sales_total || 0);
  const bankTransferSalesTotal = Number(salesRes.rows[0]?.bank_transfer_sales_total || 0);
  const totalNonCashIn = Number(pettyRes.rows[0]?.total_non_cash_in || 0);
  const totalNonCashOut = Number(pettyRes.rows[0]?.total_non_cash_out || 0);
  const expectedNonCash = openingNonCash + totalNonCashIn - totalNonCashOut + nonCashSalesTotal;

  return {
    openingCash,
    cashSalesTotal,
    totalCashIn,
    totalCashOut,
    expectedCash,
    openingNonCash,
    nonCashSalesTotal,
    qrisSalesTotal,
    debitCardSalesTotal,
    bankTransferSalesTotal,
    totalNonCashIn,
    totalNonCashOut,
    expectedNonCash,
    orderCount: Number(salesRes.rows[0]?.order_count || 0),
  };
}

export async function getCurrentShift(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user?.id;
    const shiftRes = await pool.query(
      `SELECT s.*, u.name as cashier_name
       FROM cashier_shifts s
       JOIN users u ON s.cashier_id = u.id
       WHERE s.cashier_id = $1 AND s.status = 'OPEN'
       ORDER BY s.opened_at DESC LIMIT 1`,
      [userId]
    );

    if (shiftRes.rows.length === 0) {
      res.json({
        success: true,
        data: null,
        message: 'Tidak ada sif aktif untuk kasir ini.',
      });
      return;
    }

    const shift = shiftRes.rows[0];
    const summary = await computeShiftFinancials(pool, shift.id, shift.opening_cash);

    res.json({
      success: true,
      data: {
        shift,
        summary,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getShiftHandoverInfo(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user?.id;

    // Fetch shifts opened or closed today (Asia/Jakarta) so overnight shifts closed this morning still trigger handover
    const todayShiftsRes = await pool.query(
      `SELECT s.*, u.name as cashier_name
       FROM cashier_shifts s
       JOIN users u ON s.cashier_id = u.id
       WHERE DATE(COALESCE(s.closed_at, s.opened_at) AT TIME ZONE 'Asia/Jakarta') = DATE(NOW() AT TIME ZONE 'Asia/Jakarta')
       ORDER BY COALESCE(s.closed_at, s.opened_at) DESC, s.opened_at DESC`
    );

    const todayShifts = todayShiftsRes.rows;
    const nextShiftSequence = todayShifts.length + 1;
    const activeOtherShift = todayShifts.find((s) => s.status === 'OPEN' && s.cashier_id !== userId) || null;
    const previousClosedShift = todayShifts.find((s) => s.status === 'CLOSED') || null;

    const isHandoverRequired = Boolean(previousClosedShift);
    const expectedOpeningCash = previousClosedShift
      ? Number(previousClosedShift.blind_counted_cash ?? previousClosedShift.system_expected_cash ?? 0)
      : null;

    let lastHistoricalClosedShift: any = null;
    if (!previousClosedShift) {
      const histRes = await pool.query(
        `SELECT s.id, s.shift_sequence, s.opened_at, s.closed_at, s.blind_counted_cash, s.system_expected_cash, u.name as cashier_name
         FROM cashier_shifts s
         JOIN users u ON s.cashier_id = u.id
         WHERE s.status = 'CLOSED'
         ORDER BY COALESCE(s.closed_at, s.opened_at) DESC
         LIMIT 1`
      );
      lastHistoricalClosedShift = histRes.rows[0] || null;
    }

    res.json({
      success: true,
      data: {
        isHandoverRequired,
        nextShiftSequence,
        expectedOpeningCash,
        previousShift: previousClosedShift
          ? {
              id: previousClosedShift.id,
              shift_sequence: Number(previousClosedShift.shift_sequence || 1),
              cashier_name: previousClosedShift.cashier_name,
              opened_at: previousClosedShift.opened_at,
              closed_at: previousClosedShift.closed_at,
              system_expected_cash: Number(previousClosedShift.system_expected_cash || 0),
              blind_counted_cash: Number(previousClosedShift.blind_counted_cash || 0),
              cash_difference: Number(previousClosedShift.cash_difference || 0),
            }
          : null,
        activeOtherShift: activeOtherShift
          ? {
              id: activeOtherShift.id,
              shift_sequence: Number(activeOtherShift.shift_sequence || 1),
              cashier_name: activeOtherShift.cashier_name,
              opened_at: activeOtherShift.opened_at,
            }
          : null,
        lastHistoricalClosedShift: lastHistoricalClosedShift
          ? {
              id: lastHistoricalClosedShift.id,
              shift_sequence: Number(lastHistoricalClosedShift.shift_sequence || 1),
              cashier_name: lastHistoricalClosedShift.cashier_name,
              closed_at: lastHistoricalClosedShift.closed_at,
              blind_counted_cash: Number(lastHistoricalClosedShift.blind_counted_cash ?? lastHistoricalClosedShift.system_expected_cash ?? 0),
            }
          : null,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function openShift(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    const userId = req.user?.id;
    const { openingCash, countedOpeningCash, openingNotes, managerPin, clientOfflineId } = req.body;
    const cleanClientOfflineId = clientOfflineId ? String(clientOfflineId).trim() : null;
    const rawCash = countedOpeningCash !== undefined ? countedOpeningCash : openingCash;

    if (rawCash === undefined || Number(rawCash) < 0 || isNaN(Number(rawCash))) {
      res.status(400).json({ success: false, message: 'Nominal uang kas fisik wajib diisi (minimal 0).' });
      return;
    }

    const counted = Number(rawCash);

    await client.query('BEGIN');

    if (cleanClientOfflineId) {
      const dupShift = await client.query(
        `SELECT * FROM cashier_shifts WHERE client_offline_id = $1`,
        [cleanClientOfflineId]
      );
      if (dupShift.rows.length > 0) {
        await client.query('COMMIT');
        res.status(200).json({
          success: true,
          message: 'Sif kasir offline sudah tersinkron sebelumnya.',
          data: dupShift.rows[0],
        });
        return;
      }
    }

    // Lock the cashier row so concurrent double-clicks / multi-tab calls serialize cleanly
    const userLock = await client.query(
      `SELECT id, name FROM users WHERE id = $1 FOR UPDATE`,
      [userId]
    );
    if (userLock.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'Akun kasir tidak ditemukan.' });
      return;
    }

    // Check if cashier already has an open shift
    const existing = await client.query(
      `SELECT id FROM cashier_shifts WHERE cashier_id = $1 AND status = 'OPEN' FOR UPDATE`,
      [userId]
    );

    if (existing.rows.length > 0) {
      await client.query('ROLLBACK');
      res.status(409).json({ success: false, message: 'Anda sudah memiliki sif kasir yang sedang aktif.' });
      return;
    }

    // Lock shifts opened or closed today (Asia/Jakarta) to compute same-day handover & shift sequence
    const todayShiftsRes = await client.query(
      `SELECT s.*, u.name as cashier_name
       FROM cashier_shifts s
       JOIN users u ON s.cashier_id = u.id
       WHERE DATE(COALESCE(s.closed_at, s.opened_at) AT TIME ZONE 'Asia/Jakarta') = DATE(NOW() AT TIME ZONE 'Asia/Jakarta')
       ORDER BY COALESCE(s.closed_at, s.opened_at) DESC, s.opened_at DESC
       FOR UPDATE OF s`
    );

    const todayShifts = todayShiftsRes.rows;
    const nextShiftSequence = todayShifts.length + 1;
    const previousClosedShift = todayShifts.find((s) => s.status === 'CLOSED') || null;

    let previousShiftId: string | null = null;
    let expectedOpeningCash = counted;
    let openingCashDifference = 0;
    let openingManagerId: string | null = null;
    let openingManagerName: string | null = null;

    if (previousClosedShift) {
      previousShiftId = previousClosedShift.id;
      expectedOpeningCash = Number(
        previousClosedShift.blind_counted_cash ?? previousClosedShift.system_expected_cash ?? 0
      );
      openingCashDifference = counted - expectedOpeningCash;

      if (openingCashDifference !== 0) {
        const cleanPin = managerPin ? String(managerPin).trim() : '';
        if (!cleanPin) {
          await client.query('ROLLBACK');
          res.status(403).json({
            success: false,
            requiresManagerPin: true,
            expectedOpeningCash,
            difference: openingCashDifference,
            message:
              'Terdeteksi selisih uang fisik dengan saldo akhir shift sebelumnya. Panggil Owner untuk memasukkan PIN otorisasi dan isi catatan selisih.',
          });
          return;
        }

        const mgrRes = await client.query(
          `SELECT id, name FROM users WHERE role = 'OWNER' AND pin_code = $1 AND is_active = TRUE`,
          [cleanPin]
        );
        if (mgrRes.rows.length === 0) {
          await client.query('ROLLBACK');
          res.status(403).json({
            success: false,
            requiresManagerPin: true,
            expectedOpeningCash,
            difference: openingCashDifference,
            message: 'PIN Owner tidak valid untuk otorisasi selisih serah terima kas.',
          });
          return;
        }

        if (!openingNotes || !String(openingNotes).trim()) {
          await client.query('ROLLBACK');
          res.status(400).json({
            success: false,
            requiresManagerPin: true,
            expectedOpeningCash,
            difference: openingCashDifference,
            message: 'Catatan alasan selisih saldo serah terima wajib diisi sebelum membuka sif.',
          });
          return;
        }

        openingManagerId = mgrRes.rows[0].id;
        openingManagerName = mgrRes.rows[0].name;
      }
    }

    const insertRes = await client.query(
      `INSERT INTO cashier_shifts (
         cashier_id,
         client_offline_id,
         opening_cash,
         shift_sequence,
         previous_shift_id,
         expected_opening_cash,
         opening_cash_difference,
         opening_notes,
         opening_approved_by_manager_id,
         status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'OPEN')
       RETURNING *`,
      [
        userId,
        cleanClientOfflineId,
        counted,
        nextShiftSequence,
        previousShiftId,
        expectedOpeningCash,
        openingCashDifference,
        openingNotes?.trim() || null,
        openingManagerId,
      ]
    );

    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'OPEN_SHIFT', 'cashier_shifts', $2, $3)`,
      [
        openingManagerId || userId,
        insertRes.rows[0].id,
        JSON.stringify({
          cashierName: userLock.rows[0].name,
          shiftSequence: nextShiftSequence,
          previousShiftId,
          expectedOpeningCash,
          countedOpeningCash: counted,
          openingCashDifference,
          approvedByOwner: openingManagerName,
          openingNotes: openingNotes?.trim() || null,
        }),
      ]
    );

    await client.query('COMMIT');

    res.status(201).json({
      success: true,
      message: previousShiftId
        ? `Shift ${nextShiftSequence} berhasil dibuka dengan serah terima kas.`
        : `Shift ${nextShiftSequence} berhasil dibuka.`,
      data: insertRes.rows[0],
    });
  } catch (err: any) {
    await client.query('ROLLBACK').catch(() => {});
    if (err?.code === '23505') {
      res.status(409).json({ success: false, message: 'Anda sudah memiliki sif kasir yang sedang aktif.' });
      return;
    }
    next(err);
  } finally {
    client.release();
  }
}

export async function closeShift(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    const userId = req.user?.id;
    const { shiftId, blindCountedCash, notes, managerPin, clientOfflineId } = req.body;
    const cleanClientOfflineId = clientOfflineId ? String(clientOfflineId).trim() : null;

    if (!shiftId || blindCountedCash === undefined || Number(blindCountedCash) < 0 || isNaN(Number(blindCountedCash))) {
      res.status(400).json({ success: false, message: 'ID Sif dan jumlah uang fisik hasil hitung (minimal 0) wajib diisi.' });
      return;
    }

    await client.query('BEGIN');

    const shiftRes = await client.query(
      `SELECT s.*, u.name as cashier_name
       FROM cashier_shifts s
       JOIN users u ON s.cashier_id = u.id
       WHERE s.id = $1 AND s.cashier_id = $2
       FOR UPDATE OF s`,
      [shiftId, userId]
    );

    if (shiftRes.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'Sif aktif tidak ditemukan.' });
      return;
    }

    const shift = shiftRes.rows[0];
    if (shift.status === 'CLOSED') {
      const replayFinancials = cleanClientOfflineId && shift.client_offline_id === cleanClientOfflineId
        ? await computeShiftFinancials(client, shift.id, shift.opening_cash)
        : null;
      await client.query('ROLLBACK');
      if (replayFinancials) {
        const counted = Number(shift.blind_counted_cash || 0);
        const difference = Number(shift.cash_difference || 0);
        res.json({
          success: true,
          message: 'Sif sudah berhasil ditutup sebelumnya. Permintaan sinkronisasi dikenali sebagai transaksi yang sama.',
          data: {
            shift,
            reconciliation: {
              openingCash: replayFinancials.openingCash,
              cashSales: replayFinancials.cashSalesTotal,
              cashIn: replayFinancials.totalCashIn,
              cashOut: replayFinancials.totalCashOut,
              systemExpected: Number(shift.system_expected_cash || replayFinancials.expectedCash),
              openingNonCash: replayFinancials.openingNonCash,
              nonCashSales: replayFinancials.nonCashSalesTotal,
              nonCashIn: replayFinancials.totalNonCashIn,
              nonCashOut: replayFinancials.totalNonCashOut,
              expectedNonCash: replayFinancials.expectedNonCash,
              blindCountedCash: counted,
              difference,
              status: difference === 0 ? 'SEIMBANG' : difference > 0 ? 'LEBIH' : 'KURANG',
            },
          },
        });
        return;
      }
      res.status(404).json({ success: false, message: 'Sif aktif tidak ditemukan.' });
      return;
    }
    if (cleanClientOfflineId && shift.client_offline_id && shift.client_offline_id !== cleanClientOfflineId) {
      await client.query('ROLLBACK');
      res.status(409).json({ success: false, message: 'Sif ini sudah diproses dengan kunci tutup yang berbeda.' });
      return;
    }

    const fin = await computeShiftFinancials(client, shift.id, shift.opening_cash);
    const opening = fin.openingCash;
    const cashSales = fin.cashSalesTotal;
    const cashIn = fin.totalCashIn;
    const cashOut = fin.totalCashOut;

    const systemExpected = fin.expectedCash;
    const counted = Number(blindCountedCash);
    const diff = counted - systemExpected;

    const managerId: string | null = null;
    const managerName: string | null = null;
    const varianceStatus = diff === 0 ? 'SEIMBANG' : diff > 0 ? 'LEBIH' : 'KURANG';
    const diffAbsLabel = `Rp ${Math.abs(diff).toLocaleString('id-ID')}`;
    const expectedLabel = `Rp ${systemExpected.toLocaleString('id-ID')}`;
    const diffSummary = diff > 0 ? `Lebih ${diffAbsLabel}` : `Kurang ${diffAbsLabel}`;

    const updated = await client.query(
      `UPDATE cashier_shifts
       SET closed_at = NOW(),
           system_expected_cash = $1,
           blind_counted_cash = $2,
           cash_difference = $3,
           closing_notes = $4,
           approved_by_manager_id = $5,
           client_offline_id = COALESCE(client_offline_id, $7),
           status = 'CLOSED'
       WHERE id = $6
       RETURNING *`,
      [systemExpected, counted, diff, notes?.trim() || null, managerId, shiftId, cleanClientOfflineId]
    );

    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'CLOSE_SHIFT', 'cashier_shifts', $2, $3)`,
      [
        managerId || userId,
        shiftId,
        JSON.stringify({
          cashierId: shift.cashier_id,
          cashierName: shift.cashier_name || req.user?.name || null,
          shiftSequence: shift.shift_sequence || 1,
          openingCash: opening,
          cashSales,
          cashIn,
          cashOut,
          systemExpected,
          nonCashSales: fin.nonCashSalesTotal,
          nonCashIn: fin.totalNonCashIn,
          nonCashOut: fin.totalNonCashOut,
          expectedNonCash: fin.expectedNonCash,
          blindCountedCash: counted,
          difference: diff,
          hasVariance: diff !== 0,
          varianceStatus,
          requiresOwnerAuthorization: false,
          approvedByOwner: managerName,
          notes: notes?.trim() || null,
        }),
      ]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      message:
        diff === 0
          ? 'Sif kasir berhasil ditutup dan direkonsiliasi.'
          : `Sif kasir berhasil ditutup dengan selisih kas (${diffSummary}, seharusnya ${expectedLabel}) dan tercatat untuk Owner.`,
      data: {
        shift: updated.rows[0],
        reconciliation: {
          openingCash: opening,
          cashSales,
          cashIn,
          cashOut,
          systemExpected,
          openingNonCash: fin.openingNonCash,
          nonCashSales: fin.nonCashSalesTotal,
          nonCashIn: fin.totalNonCashIn,
          nonCashOut: fin.totalNonCashOut,
          expectedNonCash: fin.expectedNonCash,
          blindCountedCash: counted,
          difference: diff,
          status: varianceStatus,
        },
      },
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

export async function recordCashMovement(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    const userId = req.user?.id;
    const { shiftId, type, paymentChannel, payment_channel, category, description, amount, receipt_url, clientOfflineId, recipientOwnerId } = req.body;
    const cleanClientOfflineId = clientOfflineId ? String(clientOfflineId).trim() : null;
    const numericAmount = Number(amount);
    const channel = String(paymentChannel || payment_channel || 'CASH').toUpperCase();

    if (!['CASH', 'NON_CASH'].includes(channel)) {
      res.status(400).json({ success: false, message: 'Saluran pembayaran harus CASH (Tunai) atau NON_CASH (Non-Tunai).' });
      return;
    }

    if (!shiftId || !type || !category || amount === undefined || isNaN(numericAmount) || numericAmount <= 0) {
      res.status(400).json({ success: false, message: 'ID Sif, jenis (CASH_IN/CASH_OUT), kategori, dan nominal (> 0) wajib diisi.' });
      return;
    }

    if (!['CASH_IN', 'CASH_OUT'].includes(type)) {
      res.status(400).json({ success: false, message: 'Jenis pergerakan kas harus CASH_IN atau CASH_OUT.' });
      return;
    }

    if (category === 'SETORAN_OWNER') {
      res.status(400).json({ success: false, message: 'Gunakan menu Ajukan Setoran Harian untuk menyetor hasil penjualan ke Owner.' });
      return;
    }

    if (type === 'CASH_OUT' && category === 'SETORAN_OWNER' && !recipientOwnerId) {
      res.status(400).json({ success: false, message: 'Owner penerima wajib dipilih untuk setoran owner.' });
      return;
    }
    if (type === 'CASH_OUT' && category === 'SETORAN_OWNER' && channel !== 'CASH') {
      res.status(400).json({ success: false, message: 'Setoran owner hanya dapat diambil dari kas tunai di laci.' });
      return;
    }

    // Mandatory receipt proof photo for every expense transaction (CASH_OUT), including owner deposits.
    if (type === 'CASH_OUT' && (!receipt_url || !String(receipt_url).trim())) {
      res.status(400).json({
        success: false,
        message: 'Foto bukti nota atau struk wajib dilampirkan untuk setiap transaksi pengeluaran.',
      });
      return;
    }

    await client.query('BEGIN');

    if (cleanClientOfflineId) {
      const dupMov = await client.query(
        `SELECT * FROM cash_movements WHERE client_offline_id = $1`,
        [cleanClientOfflineId]
      );
      if (dupMov.rows.length > 0) {
        await client.query('COMMIT');
        res.status(200).json({
          success: true,
          message: 'Pencatatan kas operasional sudah tersinkron sebelumnya.',
          data: dupMov.rows[0],
        });
        return;
      }
    }

    // Verify shift exists and is currently OPEN with row lock
    const shiftCheck = await client.query(
      `SELECT id, status, opening_cash FROM cashier_shifts WHERE id = $1 FOR UPDATE`,
      [shiftId]
    );
    if (shiftCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'Sif kasir tidak ditemukan.' });
      return;
    }
    const shift = shiftCheck.rows[0];
    if (shift.status !== 'OPEN') {
      await client.query('ROLLBACK');
      res.status(400).json({ success: false, message: 'Tidak dapat mencatat mutasi kas pada sif yang sudah ditutup.' });
      return;
    }

    if (type === 'CASH_OUT' && category === 'SETORAN_OWNER') {
      const ownerRes = await client.query(
        `SELECT id FROM users WHERE id = $1 AND role = 'OWNER' AND is_active = TRUE`,
        [recipientOwnerId || null]
      );
      if (ownerRes.rows.length === 0) {
        await client.query('ROLLBACK');
        res.status(400).json({ success: false, message: 'Owner penerima tidak valid atau tidak aktif.' });
        return;
      }
    }

    // Balance Check for physical drawer CASH_OUT only (NON_CASH bank/QRIS accounts may carry non-zero external balance)
    if (type === 'CASH_OUT' && channel === 'CASH') {
      const fin = await computeShiftFinancials(client, shiftId, shift.opening_cash);
      const availableDrawerCash = fin.expectedCash;

      if (category === 'SETORAN_OWNER' && (numericAmount > Math.max(0, Number(availableDrawerCash) - REQUIRED_CASH_FLOAT) ||
          Math.abs(numericAmount - Math.max(0, Number(availableDrawerCash) - REQUIRED_CASH_FLOAT)) > 0.01)) {
        await client.query('ROLLBACK');
        res.status(400).json({ success: false, message: `Nominal setoran harus menyisakan petty cash Rp ${REQUIRED_CASH_FLOAT.toLocaleString('id-ID')}. Nominal setoran yang benar Rp ${Math.max(0, Number(availableDrawerCash) - REQUIRED_CASH_FLOAT).toLocaleString('id-ID')}.` });
        return;
      }

      if (numericAmount > availableDrawerCash) {
        await client.query('ROLLBACK');
        res.status(400).json({
          success: false,
          message: `Saldo kas tunai di laci tidak mencukupi untuk pengeluaran ini (tersedia Rp ${Math.max(0, availableDrawerCash).toLocaleString('id-ID')}, diminta Rp ${numericAmount.toLocaleString('id-ID')}).`,
        });
        return;
      }
    }

    const insertRes = await client.query(
      `INSERT INTO cash_movements (shift_id, client_offline_id, type, payment_channel, category, description, amount, receipt_url, recipient_owner_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [shiftId, cleanClientOfflineId, type, channel, category, description || category, numericAmount, receipt_url || null, category === 'SETORAN_OWNER' ? recipientOwnerId : null]
    );

    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'CASH_MOVEMENT', 'cash_movements', $2, $3)`,
      [
        userId || null,
        insertRes.rows[0].id,
        JSON.stringify({ shiftId, type, paymentChannel: channel, category, amount: numericAmount, recipientOwnerId: recipientOwnerId || null, hasReceipt: Boolean(receipt_url) }),
      ]
    );

    await client.query('COMMIT');

    res.status(201).json({
      success: true,
      message: `Pencatatan kas operasional (${type}) berhasil disimpan.`,
      data: insertRes.rows[0],
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

const DEPOSIT_TYPES = ['SETORAN_HARIAN'] as const;

export async function getDepositOwners(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await pool.query(`SELECT id, name, username FROM users WHERE role = 'OWNER' AND is_active = TRUE ORDER BY name`);
    res.json({ success: true, data: result.rows });
  } catch (err) { next(err); }
}

export async function getDepositRequests(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const isOwner = req.user?.role === 'OWNER';
    const result = await pool.query(`
      SELECT d.*, s.shift_sequence, u.name AS requested_by_name, ro.name AS recipient_owner_name,
             a.name AS approved_by_name
      FROM cash_deposit_requests d
      JOIN cashier_shifts s ON s.id = d.shift_id
      JOIN users u ON u.id = d.requested_by
      JOIN users ro ON ro.id = d.recipient_owner_id
      LEFT JOIN users a ON a.id = d.approved_by
      WHERE ($1::boolean = TRUE OR d.requested_by = $2 OR d.shift_id = (SELECT id FROM cashier_shifts WHERE cashier_id = $2 AND status = 'OPEN' LIMIT 1))
      ORDER BY d.created_at DESC LIMIT 200
    `, [isOwner, req.user?.id || null]);
    res.json({ success: true, data: result.rows });
  } catch (err) { next(err); }
}

export async function createDepositRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    const { shiftId, amount, depositType, recipientOwnerId, note, receipt_url } = req.body;
    const numericAmount = Number(amount);
    if (!shiftId || !Number.isFinite(numericAmount) || numericAmount <= 0 || !DEPOSIT_TYPES.includes(depositType) || !recipientOwnerId || !receipt_url || !String(receipt_url).trim()) {
      res.status(400).json({ success: false, message: 'Shift, nominal, jenis setoran, Owner penerima, dan foto bukti wajib valid.' }); return;
    }
    await client.query('BEGIN');
    const shiftRes = await client.query(`SELECT id, status, opening_cash FROM cashier_shifts WHERE id = $1 FOR UPDATE`, [shiftId]);
    if (!shiftRes.rows[0] || shiftRes.rows[0].status !== 'OPEN') throw { statusCode: 400, message: 'Setoran hanya dapat dibuat dari shift yang masih terbuka.' };
    const ownerRes = await client.query(`SELECT id FROM users WHERE id = $1 AND role = 'OWNER' AND is_active = TRUE`, [recipientOwnerId]);
    if (!ownerRes.rows[0]) throw { statusCode: 400, message: 'Owner penerima tidak valid atau tidak aktif.' };
    const fin = await computeShiftFinancials(client, shiftId, shiftRes.rows[0].opening_cash);
    const pendingRes = await client.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM cash_deposit_requests WHERE shift_id = $1 AND status = 'PENDING' AND deposit_type = 'SETORAN_HARIAN'`, [shiftId]);
    const pendingTotal = Number(pendingRes.rows[0].total || 0);
    if (pendingTotal > 0) throw { statusCode: 409, message: `Sudah ada pengajuan setoran yang masih menunggu persetujuan sebesar Rp ${pendingTotal.toLocaleString('id-ID')}. Selesaikan pengajuan tersebut sebelum membuat pengajuan baru.` };
    const availableAfterReserve = Number(fin.expectedCash);
    const automaticAmount = Math.max(0, availableAfterReserve - REQUIRED_CASH_FLOAT);
    if (Math.abs(numericAmount - automaticAmount) > 0.01) throw { statusCode: 400, message: `Nominal setoran otomatis harus Rp ${automaticAmount.toLocaleString('id-ID')} agar petty cash Rp ${REQUIRED_CASH_FLOAT.toLocaleString('id-ID')} tetap di laci.` };
    const inserted = await client.query(`INSERT INTO cash_deposit_requests (shift_id, amount, deposit_type, recipient_owner_id, requested_by, note, receipt_url) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`, [shiftId, numericAmount, depositType, recipientOwnerId, req.user?.id, note || null, receipt_url]);
    await client.query(`INSERT INTO audit_logs (user_id, action, target_table, target_id, details) VALUES ($1, 'DEPOSIT_REQUESTED', 'cash_deposit_requests', $2, $3::jsonb)`, [req.user?.id, inserted.rows[0].id, JSON.stringify({ amount: numericAmount, depositType, recipientOwnerId })]);
    await client.query('COMMIT');
    res.status(201).json({ success: true, message: 'Pengajuan setoran berhasil dibuat dan menunggu persetujuan Owner.', data: inserted.rows[0] });
  } catch (err: any) { await client.query('ROLLBACK').catch(() => {}); if (err.statusCode) { res.status(err.statusCode).json({ success: false, message: err.message }); return; } next(err); } finally { client.release(); }
}

export async function approveDepositRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const d = await client.query(`SELECT * FROM cash_deposit_requests WHERE id = $1 FOR UPDATE`, [req.params.id]);
    if (!d.rows[0]) throw { statusCode: 404, message: 'Pengajuan setoran tidak ditemukan.' };
    const request = d.rows[0];
    if (request.status !== 'PENDING') throw { statusCode: 409, message: 'Pengajuan setoran sudah diproses.' };
    if (request.deposit_type === 'SETORAN_NON_TUNAI') throw { statusCode: 409, message: 'Setoran non-tunai diproses otomatis saat setoran tunai pada shift yang sama disetujui.' };
    if (request.deposit_type === 'SETORAN_HARIAN' && request.recipient_owner_id !== req.user?.id) {
      throw { statusCode: 403, message: 'Hanya Owner penerima setoran yang dapat menyetujui setoran tunai ini.' };
    }
    const shift = await client.query(`SELECT id, status, opening_cash FROM cashier_shifts WHERE id = $1 FOR UPDATE`, [request.shift_id]);
    if (!shift.rows[0] || shift.rows[0].status !== 'OPEN') throw { statusCode: 400, message: 'Shift asal setoran sudah tidak terbuka.' };
    const fin = await computeShiftFinancials(client, request.shift_id, shift.rows[0].opening_cash);
    const expectedDeposit = Math.max(0, Number(fin.expectedCash) - REQUIRED_CASH_FLOAT);
    if (Math.abs(expectedDeposit - Number(request.amount)) > 0.01) throw { statusCode: 409, message: `Saldo berubah setelah pengajuan. Ajukan ulang setoran Rp ${expectedDeposit.toLocaleString('id-ID')} agar petty cash tetap tersedia.` };
    const movement = await client.query(`INSERT INTO cash_movements (shift_id, type, payment_channel, category, description, amount, receipt_url, recipient_owner_id) VALUES ($1, 'CASH_OUT', 'CASH', 'SETORAN_OWNER', $2, $3, $4, $5) RETURNING id`, [request.shift_id, `Setoran harian ke owner`, request.amount, request.receipt_url, request.recipient_owner_id]);
    const sourceAccountId = await ensureShiftAccount(client, request.shift_id);
    const destinationAccountId = await ensureOwnerAccount(client, request.recipient_owner_id);
    await recordCashTransfer(client, {
      sourceAccountId,
      destinationAccountId,
      amount: Number(request.amount),
      category: 'SETORAN_OWNER',
      description: `Setoran harian ke owner dari shift ${request.shift_id}`,
      performedBy: req.user?.id,
      receiptUrl: request.receipt_url,
      referenceType: 'CASH_MOVEMENT',
      referenceId: movement.rows[0].id,
      checkBalance: false,
    });
    await client.query(`UPDATE cash_deposit_requests SET status='APPROVED', approved_by=$1, cash_movement_id=$2, decided_at=CURRENT_TIMESTAMP WHERE id=$3`, [req.user?.id, movement.rows[0].id, request.id]);
    await client.query(`INSERT INTO audit_logs (user_id, action, target_table, target_id, details) VALUES ($1, 'DEPOSIT_APPROVED', 'cash_deposit_requests', $2, $3::jsonb)`, [req.user?.id, request.id, JSON.stringify({ amount: request.amount, depositType: request.deposit_type, cashMovementId: movement.rows[0].id })]);
    if (request.deposit_type === 'SETORAN_HARIAN') {
      await autoApproveNonCashDeposits(client as any, request.shift_id, req.user?.id || null, request.id);
    }
    await client.query('COMMIT');
    res.json({ success: true, message: request.deposit_type === 'SETORAN_HARIAN' ? 'Setoran tunai berhasil disetujui. Setoran non-tunai pada shift ini juga otomatis masuk ke Owner default.' : 'Setoran berhasil disetujui dan masuk jurnal kas.', data: { id: request.id, cashMovementId: movement.rows[0].id } });
  } catch (err: any) { await client.query('ROLLBACK').catch(() => {}); if (err.statusCode) { res.status(err.statusCode).json({ success: false, message: err.message }); return; } next(err); } finally { client.release(); }
}

export async function rejectDepositRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    const requestId = String(req.params.id);
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 3) { res.status(400).json({ success: false, message: 'Alasan penolakan wajib diisi.' }); return; }
    await client.query('BEGIN');
    const pending = await client.query(`SELECT id, shift_id, deposit_type, recipient_owner_id FROM cash_deposit_requests WHERE id=$1 AND status='PENDING' AND deposit_type <> 'SETORAN_NON_TUNAI' FOR UPDATE`, [requestId]);
    if (!pending.rows[0]) { await client.query('ROLLBACK'); res.status(409).json({ success: false, message: 'Pengajuan tidak ditemukan atau sudah diproses.' }); return; }
    if (pending.rows[0].deposit_type === 'SETORAN_HARIAN' && pending.rows[0].recipient_owner_id !== req.user?.id) {
      await client.query('ROLLBACK');
      res.status(403).json({ success: false, message: 'Hanya Owner penerima setoran yang dapat menolak setoran tunai ini.' });
      return;
    }
    const result = await client.query(`UPDATE cash_deposit_requests SET status='REJECTED', approved_by=$1, rejection_reason=$2, decided_at=CURRENT_TIMESTAMP WHERE id=$3 RETURNING id, shift_id, deposit_type`, [req.user?.id, reason, requestId]);
    await client.query(`INSERT INTO audit_logs (user_id, action, target_table, target_id, details) VALUES ($1, 'DEPOSIT_REJECTED', 'cash_deposit_requests', $2, $3::jsonb)`, [req.user?.id, requestId, JSON.stringify({ reason })]);
    if (result.rows[0].deposit_type === 'SETORAN_HARIAN') {
      await autoRejectNonCashDeposits(client as any, result.rows[0].shift_id, req.user?.id || null, reason, requestId);
    }
    await client.query('COMMIT');
    res.json({ success: true, message: result.rows[0].deposit_type === 'SETORAN_HARIAN' ? 'Pengajuan setoran tunai dan setoran non-tunai pada shift ini ditolak.' : 'Pengajuan setoran ditolak.' });
  } catch (err) { await client.query('ROLLBACK').catch(() => {}); next(err); } finally { client.release(); }
}

export async function getDepositSummary(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await pool.query(`SELECT ro.id AS owner_id, ro.name AS owner_name, COUNT(*)::int AS count, COALESCE(SUM(cm.amount),0) AS amount FROM cash_movements cm JOIN users ro ON ro.id=cm.recipient_owner_id WHERE cm.type='CASH_OUT' AND cm.category='SETORAN_OWNER' AND ($1::date IS NULL OR (cm.created_at AT TIME ZONE 'Asia/Jakarta')::date >= $1) AND ($2::date IS NULL OR (cm.created_at AT TIME ZONE 'Asia/Jakarta')::date <= $2) GROUP BY ro.id, ro.name ORDER BY ro.name`, [req.query.from || null, req.query.to || null]);
    res.json({ success: true, data: result.rows });
  } catch (err) { next(err); }
}

export async function uploadReceiptImage(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { image } = req.body;
    if (!image || typeof image !== 'string') {
      res.status(400).json({ success: false, message: 'Data bukti foto (base64) wajib dikirimkan.' });
      return;
    }

    const saved = await saveValidatedBase64Image({
      dataUrl: image,
      targetSubdir: 'receipts',
      prefix: 'receipt',
      allowGif: false,
    });

    res.json({
      success: true,
      message: 'Foto bukti pengeluaran berhasil diunggah.',
      data: saved,
    });
  } catch (err: any) {
    if (err?.statusCode) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    next(err);
  }
}

export async function getCashMovements(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { shiftId } = req.query;
    if (!shiftId) {
      res.status(400).json({ success: false, message: 'shiftId wajib disertakan.' });
      return;
    }

    const result = await pool.query(
      `SELECT cm.*, COALESCE(cm.payment_channel, 'CASH') AS payment_channel,
        owner.name AS recipient_owner_name
       FROM cash_movements cm
       LEFT JOIN users owner ON owner.id = cm.recipient_owner_id
       WHERE cm.shift_id = $1 ORDER BY cm.created_at DESC`,
      [shiftId]
    );

    let totalCashIn = 0;
    let totalCashOut = 0;
    let totalNonCashIn = 0;
    let totalNonCashOut = 0;
    let cashInCount = 0;
    let cashOutCount = 0;
    for (const row of result.rows) {
      const amt = Number(row.amount || 0);
      const isNonCash = row.payment_channel === 'NON_CASH';
      if (row.type === 'CASH_IN') {
        if (isNonCash) {
          totalNonCashIn += amt;
        } else {
          totalCashIn += amt;
        }
        cashInCount += 1;
      } else if (row.type === 'CASH_OUT') {
        if (isNonCash) {
          totalNonCashOut += amt;
        } else {
          totalCashOut += amt;
        }
        cashOutCount += 1;
      }
    }

    res.json({
      success: true,
      data: result.rows,
      summary: {
        totalCashIn,
        totalCashOut,
        netMovement: totalCashIn - totalCashOut,
        totalNonCashIn,
        totalNonCashOut,
        netNonCashMovement: totalNonCashIn - totalNonCashOut,
        cashInCount,
        cashOutCount,
        totalCount: result.rows.length,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getCashJournalSummary(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { from, to, cashierId, type, category, recipientOwnerId } = req.query;
    const shiftParams: any[] = [];
    const shiftConditions: string[] = [];

    if (from && to) {
      shiftParams.push(String(to));
      const pTo = shiftParams.length;
      shiftParams.push(String(from));
      const pFrom = shiftParams.length;
      shiftConditions.push(
        `(DATE(s.opened_at AT TIME ZONE 'Asia/Jakarta') <= $${pTo} AND (s.closed_at IS NULL OR DATE(s.closed_at AT TIME ZONE 'Asia/Jakarta') >= $${pFrom}))`
      );
    } else if (from) {
      shiftParams.push(String(from));
      shiftConditions.push(
        `(s.closed_at IS NULL OR DATE(s.closed_at AT TIME ZONE 'Asia/Jakarta') >= $${shiftParams.length} OR DATE(s.opened_at AT TIME ZONE 'Asia/Jakarta') >= $${shiftParams.length})`
      );
    } else if (to) {
      shiftParams.push(String(to));
      shiftConditions.push(`DATE(s.opened_at AT TIME ZONE 'Asia/Jakarta') <= $${shiftParams.length}`);
    }

    if (cashierId && String(cashierId) !== 'ALL') {
      shiftParams.push(String(cashierId));
      shiftConditions.push(`s.cashier_id = $${shiftParams.length}`);
    }

    const shiftWhereClause = shiftConditions.length > 0 ? `WHERE ${shiftConditions.join(' AND ')}` : '';

    const summaryRes = await pool.query(
      `SELECT
         COUNT(*)::int as shift_count,
         COALESCE(SUM(s.opening_cash), 0) as total_opening_cash,
         COALESCE(SUM(
           (SELECT COALESCE(SUM(op.amount_paid), 0)
            FROM orders o
            JOIN order_payments op ON o.id = op.order_id
            WHERE o.shift_id = s.id AND o.status = 'PAID' AND op.payment_method = 'CASH')
         ), 0) as total_cash_sales,
         COALESCE(SUM(
           (SELECT COALESCE(SUM(op.amount_paid), 0)
            FROM orders o
            JOIN order_payments op ON o.id = op.order_id
            WHERE o.shift_id = s.id AND o.status = 'PAID' AND op.payment_method != 'CASH')
         ), 0) as total_non_cash_sales,
         COALESCE(SUM(
           (SELECT COALESCE(SUM(CASE WHEN cm.type = 'CASH_IN' AND COALESCE(cm.payment_channel, 'CASH') = 'CASH' THEN cm.amount ELSE 0 END), 0)
            FROM cash_movements cm WHERE cm.shift_id = s.id)
         ), 0) as total_cash_in_movements,
         COALESCE(SUM(
           (SELECT COALESCE(SUM(CASE WHEN cm.type = 'CASH_OUT' AND COALESCE(cm.payment_channel, 'CASH') = 'CASH' THEN cm.amount ELSE 0 END), 0)
            FROM cash_movements cm WHERE cm.shift_id = s.id)
         ), 0) as total_cash_out_movements,
         COALESCE(SUM(
           (SELECT COALESCE(SUM(CASE WHEN cm.type = 'CASH_IN' AND cm.payment_channel = 'NON_CASH' THEN cm.amount ELSE 0 END), 0)
            FROM cash_movements cm WHERE cm.shift_id = s.id)
         ), 0) as total_non_cash_in_movements,
         COALESCE(SUM(
           (SELECT COALESCE(SUM(CASE WHEN cm.type = 'CASH_OUT' AND cm.payment_channel = 'NON_CASH' THEN cm.amount ELSE 0 END), 0)
            FROM cash_movements cm WHERE cm.shift_id = s.id)
         ), 0) as total_non_cash_out_movements,
         COALESCE(SUM(
           (SELECT COUNT(*) FROM cash_movements cm WHERE cm.shift_id = s.id AND cm.type = 'CASH_IN')
         ), 0)::int as cash_in_count,
         COALESCE(SUM(
           (SELECT COUNT(*) FROM cash_movements cm WHERE cm.shift_id = s.id AND cm.type = 'CASH_OUT')
         ), 0)::int as cash_out_count
       FROM cashier_shifts s
       ${shiftWhereClause}`,
      shiftParams
    );

    const movParams = [...shiftParams];
    const movConditions = [...shiftConditions];
    if (type && ['CASH_IN', 'CASH_OUT'].includes(String(type))) {
      movParams.push(String(type));
      movConditions.push(`cm.type = $${movParams.length}`);
    }
    if (category && String(category) !== 'ALL') {
      movParams.push(String(category));
      movConditions.push(`cm.category = $${movParams.length}`);
    }
    if (recipientOwnerId && String(recipientOwnerId) !== 'ALL') {
      movParams.push(String(recipientOwnerId));
      movConditions.push(`cm.recipient_owner_id = $${movParams.length}`);
    }
    const movWhereClause = movConditions.length > 0 ? `WHERE ${movConditions.join(' AND ')}` : '';

    const movementsRes = await pool.query(
      `SELECT
         cm.*,
         s.shift_sequence,
         s.opened_at as shift_opened_at,
         s.status as shift_status,
         u.name as cashier_name,
         u.id as cashier_id,
         owner.name AS recipient_owner_name
       FROM cash_movements cm
       JOIN cashier_shifts s ON cm.shift_id = s.id
       JOIN users u ON s.cashier_id = u.id
       LEFT JOIN users owner ON owner.id = cm.recipient_owner_id
       ${movWhereClause}
       ORDER BY cm.created_at DESC
       LIMIT 300`,
      movParams
    );

    const s = summaryRes.rows[0] || {};
    const totalOpeningCash = Number(s.total_opening_cash || 0);
    const totalCashSales = Number(s.total_cash_sales || 0);
    const totalNonCashSales = Number(s.total_non_cash_sales || 0);
    const totalCashInMovements = Number(s.total_cash_in_movements || 0);
    const totalCashOutMovements = Number(s.total_cash_out_movements || 0);
    const totalNonCashInMovements = Number(s.total_non_cash_in_movements || 0);
    const totalNonCashOutMovements = Number(s.total_non_cash_out_movements || 0);
    const totalCashInAll = totalCashSales + totalCashInMovements;
    const netCashFlow = totalCashInAll - totalCashOutMovements;

    res.json({
      success: true,
      data: {
        summary: {
          shiftCount: Number(s.shift_count || 0),
          totalOpeningCash,
          totalCashSales,
          totalNonCashSales,
          totalCashInMovements,
          totalCashInAll,
          totalCashOutMovements,
          totalNonCashInMovements,
          totalNonCashOutMovements,
          netCashFlow,
          cashInCount: Number(s.cash_in_count || 0),
          cashOutCount: Number(s.cash_out_count || 0),
          totalMovementCount: Number(s.cash_in_count || 0) + Number(s.cash_out_count || 0),
        },
        movements: movementsRes.rows,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getShiftHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { limit = 50, from, to } = req.query;
    const params: any[] = [];
    const conditions: string[] = [];

    if (from && to) {
      params.push(String(to));
      const pTo = params.length;
      params.push(String(from));
      const pFrom = params.length;
      conditions.push(`(DATE(s.opened_at AT TIME ZONE 'Asia/Jakarta') <= $${pTo} AND (s.closed_at IS NULL OR DATE(s.closed_at AT TIME ZONE 'Asia/Jakarta') >= $${pFrom}))`);
    } else if (from) {
      params.push(String(from));
      conditions.push(`(s.closed_at IS NULL OR DATE(s.closed_at AT TIME ZONE 'Asia/Jakarta') >= $${params.length} OR DATE(s.opened_at AT TIME ZONE 'Asia/Jakarta') >= $${params.length})`);
    } else if (to) {
      params.push(String(to));
      conditions.push(`DATE(s.opened_at AT TIME ZONE 'Asia/Jakarta') <= $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    params.push(Number(limit));

    const result = await pool.query(`
      SELECT 
        s.*,
        u.name as cashier_name,
        m.name as approved_by_name,
        om.name as opening_approved_by_name,
        prev_u.name as previous_cashier_name,
        prev_s.shift_sequence as previous_shift_sequence,
        (SELECT COUNT(*) FROM orders o WHERE o.shift_id = s.id AND o.status = 'PAID') as total_orders,
        (SELECT COALESCE(SUM(total_amount), 0) FROM orders o WHERE o.shift_id = s.id AND o.status = 'PAID') as total_sales,
        (SELECT COALESCE(SUM(op.amount_paid), 0) FROM orders o JOIN order_payments op ON o.id = op.order_id WHERE o.shift_id = s.id AND o.status = 'PAID' AND op.payment_method = 'CASH') as cash_sales,
        (SELECT COALESCE(SUM(op.amount_paid), 0) FROM orders o JOIN order_payments op ON o.id = op.order_id WHERE o.shift_id = s.id AND o.status = 'PAID' AND op.payment_method != 'CASH') as non_cash_sales,
        (SELECT COALESCE(SUM(CASE WHEN type = 'CASH_IN' AND COALESCE(payment_channel, 'CASH') = 'CASH' THEN amount ELSE 0 END), 0) FROM cash_movements cm WHERE cm.shift_id = s.id) as total_cash_in,
        (SELECT COALESCE(SUM(CASE WHEN type = 'CASH_OUT' AND COALESCE(payment_channel, 'CASH') = 'CASH' THEN amount ELSE 0 END), 0) FROM cash_movements cm WHERE cm.shift_id = s.id) as total_cash_out,
        (SELECT COALESCE(SUM(CASE WHEN type = 'CASH_IN' AND payment_channel = 'NON_CASH' THEN amount ELSE 0 END), 0) FROM cash_movements cm WHERE cm.shift_id = s.id) as total_non_cash_in,
        (SELECT COALESCE(SUM(CASE WHEN type = 'CASH_OUT' AND payment_channel = 'NON_CASH' THEN amount ELSE 0 END), 0) FROM cash_movements cm WHERE cm.shift_id = s.id) as total_non_cash_out,
        (SELECT COUNT(*) FROM cash_movements cm WHERE cm.shift_id = s.id) as movement_count,
        (SELECT COUNT(*) FROM orders o WHERE o.shift_id = s.id AND o.status = 'CANCELLED') as void_orders_count,
        (SELECT COALESCE(SUM(op.amount_paid), 0) FROM orders o JOIN order_payments op ON o.id = op.order_id WHERE o.shift_id = s.id AND o.status = 'CANCELLED' AND s.closed_at IS NOT NULL AND o.updated_at > s.closed_at AND op.payment_method = 'CASH') as post_close_void_cash,
        (SELECT COALESCE(SUM(o.total_amount), 0) FROM orders o WHERE o.shift_id = s.id AND o.status = 'CANCELLED' AND s.closed_at IS NOT NULL AND o.updated_at > s.closed_at) as post_close_void_sales
      FROM cashier_shifts s
      JOIN users u ON s.cashier_id = u.id
      LEFT JOIN users m ON s.approved_by_manager_id = m.id
      LEFT JOIN users om ON s.opening_approved_by_manager_id = om.id
      LEFT JOIN cashier_shifts prev_s ON s.previous_shift_id = prev_s.id
      LEFT JOIN users prev_u ON prev_s.cashier_id = prev_u.id
      ${whereClause}
      ORDER BY s.opened_at DESC
      LIMIT $${params.length}
    `, params);

    res.json({
      success: true,
      data: result.rows,
    });
  } catch (err) {
    next(err);
  }
}

export async function forceCloseShift(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    const ownerId = req.user?.id;
    const { id: shiftId } = req.params;
    const { actualCash, notes } = req.body;

    const hasActualCash = actualCash !== undefined && actualCash !== null && actualCash !== '';
    if (hasActualCash && (!Number.isFinite(Number(actualCash)) || Number(actualCash) < 0)) {
      res.status(400).json({ success: false, message: 'Nominal uang fisik tidak valid atau bernilai negatif.' });
      return;
    }

    await client.query('BEGIN');

    const shiftRes = await client.query(
      `SELECT s.*, u.name as cashier_name 
       FROM cashier_shifts s 
       JOIN users u ON s.cashier_id = u.id 
       WHERE s.id = $1 AND s.status = 'OPEN'
       FOR UPDATE OF s`,
      [shiftId]
    );

    if (shiftRes.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'Sif aktif tidak ditemukan atau sudah ditutup sebelumnya.' });
      return;
    }

    const shift = shiftRes.rows[0];

    const fin = await computeShiftFinancials(pool, shift.id, shift.opening_cash);
    const opening = fin.openingCash;
    const cashSales = fin.cashSalesTotal;
    const nonCashSales = fin.nonCashSalesTotal;
    const cashIn = fin.totalCashIn;
    const cashOut = fin.totalCashOut;

    const systemExpected = fin.expectedCash;
    const counted = actualCash !== undefined && actualCash !== null && actualCash !== '' ? Number(actualCash) : systemExpected;
    const diff = counted - systemExpected;

    const closingReason = notes && notes.trim()
      ? `Ditutup paksa oleh Owner: ${notes.trim()}`
      : 'Ditutup paksa oleh Owner (penutupan administratif sif terbengkalai)';

    const updated = await client.query(
      `UPDATE cashier_shifts
       SET closed_at = NOW(),
           system_expected_cash = $1,
           blind_counted_cash = $2,
           cash_difference = $3,
           closing_notes = $4,
           approved_by_manager_id = $5,
           status = 'CLOSED'
       WHERE id = $6 AND status = 'OPEN'
       RETURNING *`,
      [systemExpected, counted, diff, closingReason, ownerId, shiftId]
    );

    // Audit log
    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        ownerId,
        'FORCE_CLOSE_SHIFT',
        'cashier_shifts',
        shiftId,
        JSON.stringify({
          cashierId: shift.cashier_id,
          cashierName: shift.cashier_name,
          openingCash: opening,
          cashSales,
          nonCashSales,
          nonCashIn: fin.totalNonCashIn,
          nonCashOut: fin.totalNonCashOut,
          expectedNonCash: fin.expectedNonCash,
          cashIn,
          cashOut,
          systemExpected,
          blindCountedCash: counted,
          difference: diff,
          notes: closingReason,
        }),
      ]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      message: `Sif kasir ${shift.cashier_name} berhasil ditutup paksa oleh Owner.`,
      data: {
        shift: updated.rows[0],
        reconciliation: {
          openingCash: opening,
          cashSales,
          nonCashSales,
          openingNonCash: fin.openingNonCash,
          nonCashIn: fin.totalNonCashIn,
          nonCashOut: fin.totalNonCashOut,
          expectedNonCash: fin.expectedNonCash,
          cashIn,
          cashOut,
          systemExpected,
          blindCountedCash: counted,
          difference: diff,
          status: diff === 0 ? 'SEIMBANG' : diff > 0 ? 'LEBIH' : 'KURANG',
        },
      },
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}
