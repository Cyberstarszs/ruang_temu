import { Request, Response, NextFunction } from 'express';
import { pool } from '../../config/database';

const EVENT_SALES = `
  SELECT COALESCE(SUM(o.total_amount), 0)::numeric(12,2) AS basis_amount,
         COUNT(o.id)::int AS order_count
  FROM orders o
  WHERE o.status = 'PAID'
    AND COALESCE(o.paid_at, o.created_at) >= $1
    AND COALESCE(o.paid_at, o.created_at) < $2`;

export async function getEvents(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await pool.query(
      `SELECT e.*, s.basis_amount AS current_basis_amount, s.order_count,
              ROUND(s.basis_amount * e.share_rate / 100, 2) AS current_share_amount,
              CASE WHEN e.status = 'PAID' THEN s.basis_amount - e.payout_basis_amount ELSE 0 END AS basis_adjustment_after_payout
       FROM live_music_events e
       CROSS JOIN LATERAL (${EVENT_SALES.replace('$1', 'e.starts_at').replace('$2', 'e.ends_at')}) s
       ORDER BY e.starts_at DESC`,
      []
    );
    res.json({ success: true, data: result.rows });
  } catch (err) { next(err); }
}

export async function createEvent(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { performerName, startsAt, endsAt, shareRate } = req.body;
    const rate = Number(shareRate);
    const start = new Date(startsAt);
    const end = new Date(endsAt);
    if (typeof performerName !== 'string' || !performerName.trim() || performerName.trim().length > 160 ||
        !Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start ||
        !Number.isFinite(rate) || rate <= 0 || rate > 100) {
      res.status(400).json({ success: false, message: 'Nama performer, periode acara, dan persentase (lebih dari 0 sampai 100) harus valid.' });
      return;
    }
    const result = await pool.query(
      `INSERT INTO live_music_events (performer_name, starts_at, ends_at, share_rate, created_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [performerName.trim(), start.toISOString(), end.toISOString(), rate, req.user?.id || null]
    );
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (err) { next(err); }
}

export async function payEvent(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    const amount = Number(req.body.amount);
    const channel = String(req.body.paymentChannel || 'CASH').toUpperCase();
    const receiptUrl = typeof req.body.receiptUrl === 'string' ? req.body.receiptUrl.trim() : '';
    if (!Number.isFinite(amount) || amount < 0 || !['CASH', 'NON_CASH'].includes(channel) || !receiptUrl) {
      res.status(400).json({ success: false, message: 'Nominal, saluran pembayaran, dan foto bukti pembayaran wajib valid.' });
      return;
    }

    await client.query('BEGIN');
    const eventResult = await client.query('SELECT * FROM live_music_events WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (!eventResult.rows.length) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'Acara tidak ditemukan.' });
      return;
    }
    const event = eventResult.rows[0];
    if (event.status !== 'OPEN') {
      await client.query('ROLLBACK');
      res.status(409).json({ success: false, message: 'Acara sudah dibayar atau dibatalkan.' });
      return;
    }
    if (new Date(event.ends_at).getTime() > Date.now()) {
      await client.query('ROLLBACK');
      res.status(400).json({ success: false, message: 'Bagi hasil baru dapat dibayarkan setelah periode acara berakhir.' });
      return;
    }

    await client.query(
      `SELECT id FROM orders WHERE status='PAID'
       AND COALESCE(paid_at, created_at) >= $1 AND COALESCE(paid_at, created_at) < $2
       ORDER BY id FOR UPDATE`,
      [event.starts_at, event.ends_at]
    );
    const sales = await client.query(EVENT_SALES, [event.starts_at, event.ends_at]);
    const basisAmount = Number(sales.rows[0].basis_amount || 0);
    const payoutAmount = Math.round((basisAmount * Number(event.share_rate) / 100) * 100) / 100;
    if (Math.abs(amount - payoutAmount) > 0.01) {
      await client.query('ROLLBACK');
      res.status(409).json({ success: false, message: 'Nominal pembayaran berbeda dari perhitungan terbaru. Muat ulang rincian acara.', data: { basisAmount, payoutAmount } });
      return;
    }
    const shifts = await client.query(`SELECT id, status, opening_cash FROM cashier_shifts WHERE status = 'OPEN' ORDER BY opened_at DESC LIMIT 1 FOR UPDATE`);
    if (!shifts.rows.length) {
      await client.query('ROLLBACK');
      res.status(400).json({ success: false, message: 'Buka sif kasir terlebih dahulu untuk mencatat pembayaran bagi hasil.' });
      return;
    }
    const shift = shifts.rows[0];
    if (channel === 'CASH') {
      const balance = await client.query(
        `SELECT COALESCE($2::numeric, 0)
          + COALESCE((SELECT SUM(op.amount_paid) FROM orders o JOIN order_payments op ON op.order_id=o.id WHERE o.shift_id=$1 AND o.status='PAID' AND op.payment_method='CASH'),0)
          + COALESCE((SELECT SUM(amount) FROM cash_movements WHERE shift_id=$1 AND type='CASH_IN' AND COALESCE(payment_channel,'CASH')='CASH'),0)
          - COALESCE((SELECT SUM(amount) FROM cash_movements WHERE shift_id=$1 AND type='CASH_OUT' AND COALESCE(payment_channel,'CASH')='CASH'),0) AS available`,
        [shift.id, shift.opening_cash]
      );
      if (Number(balance.rows[0].available) < amount) {
        await client.query('ROLLBACK');
        res.status(400).json({ success: false, message: 'Saldo kas tunai sif aktif tidak mencukupi.' });
        return;
      }
    }
    const movement = await client.query(
      `INSERT INTO cash_movements (shift_id, type, payment_channel, category, description, amount, receipt_url)
       VALUES ($1, 'CASH_OUT', $2, 'LIVE_MUSIC_SHARE', $3, $4, $5) RETURNING id`,
      [shift.id, channel, `Bagi hasil live music — ${event.performer_name}`, payoutAmount, receiptUrl]
    );
    await client.query(
      `UPDATE live_music_events SET status='PAID', payout_basis_amount=$2, payout_amount=$3,
        payout_cash_movement_id=$4, receipt_url=$5, paid_at=NOW(), updated_at=NOW() WHERE id=$1`,
      [event.id, basisAmount, payoutAmount, movement.rows[0].id, receiptUrl]
    );
    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'LIVE_MUSIC_PAYOUT', 'live_music_events', $2, $3)`,
      [req.user?.id || null, event.id, JSON.stringify({ performerName: event.performer_name, basisAmount, shareRate: event.share_rate, payoutAmount, cashMovementId: movement.rows[0].id })]
    );
    await client.query('COMMIT');
    res.json({ success: true, data: { eventId: event.id, basisAmount, shareRate: Number(event.share_rate), payoutAmount, cashMovementId: movement.rows[0].id } });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally { client.release(); }
}

export async function cancelEvent(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await pool.query(
      `UPDATE live_music_events SET status='CANCELLED', updated_at=NOW()
       WHERE id=$1 AND status='OPEN' RETURNING id`, [req.params.id]
    );
    if (!result.rows.length) {
      res.status(409).json({ success: false, message: 'Acara tidak ditemukan atau sudah diproses.' });
      return;
    }
    res.json({ success: true });
  } catch (err) { next(err); }
}
