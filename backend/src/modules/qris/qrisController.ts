import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { pool } from '../../config/database';
import { getJwtSecret } from '../../middlewares/auth';
import { emitToClients, safeTokenEqual } from '../../services/websocketService';
import {
  DEFAULT_QRIS_STATIC,
  extractMerchantNameFromQris,
  isJashubTestQris,
  parseBankNotification,
  toDynamicQris,
} from '../../utils/qrisEngine';

export async function validateStockOverrideForQris(req: Request, res: Response): Promise<void> {
  const token = typeof req.body?.stockOverrideToken === 'string' ? req.body.stockOverrideToken : '';
  try {
    const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] }) as { sub?: string; purpose?: string; exp?: number };
    if (decoded.purpose !== 'STOCK_OVERRIDE' || !decoded.sub || !decoded.exp) {
      res.status(403).json({ success: false, message: 'Otorisasi Abaikan Stok tidak valid. Minta otorisasi Owner ulang.' });
      return;
    }
    const owner = await pool.query(`SELECT id FROM users WHERE id=$1 AND role='OWNER' AND is_active=TRUE`, [decoded.sub]);
    if (!owner.rows[0]) {
      res.status(403).json({ success: false, message: 'Owner yang memberi otorisasi sudah tidak aktif. Minta otorisasi ulang.' });
      return;
    }
    const remainingSeconds = decoded.exp - Math.floor(Date.now() / 1000);
    if (remainingSeconds < 15 * 60) {
      res.status(409).json({ success: false, message: 'Otorisasi Abaikan Stok akan segera kedaluwarsa. Minta otorisasi Owner ulang sebelum QRIS dibuat.', data: { remainingSeconds } });
      return;
    }
    res.json({ success: true, data: { remainingSeconds } });
  } catch {
    res.status(403).json({ success: false, message: 'Otorisasi Abaikan Stok sudah kedaluwarsa atau tidak valid. Minta otorisasi Owner ulang.' });
  }
}

async function getQrisConfig() {
  const res = await pool.query(
    `SELECT qris_static_string, qris_notify_secret, qris_allowed_apps, qris_dynamic_enabled
     FROM store_settings
     LIMIT 1`
  );
  const row = res.rows[0] || {};
  const staticStr = (row.qris_static_string || '').trim() || DEFAULT_QRIS_STATIC;
  return {
    staticString: staticStr.startsWith('000201') ? staticStr : DEFAULT_QRIS_STATIC,
    notifySecret: (row.qris_notify_secret || process.env.QRIS_NOTIFY_SECRET || '').trim(),
    allowedApps: (row.qris_allowed_apps || 'dana,bca,merchant,mybca,brimo,livin,bni,qris,gopay').trim(),
    dynamicEnabled: row.qris_dynamic_enabled !== false,
  };
}

function allocateUniqueAmount(
  baseAmount: number,
  activeSet: Set<number>,
): { uniqueCode: number; totalAmount: number } | null {
  const offset = Math.floor(Math.random() * 99);
  for (let i = 0; i < 99; i++) {
    const uniqueCode = ((i + offset) % 99) + 1;
    const totalAmount = baseAmount + uniqueCode;
    if (!activeSet.has(totalAmount)) return { uniqueCode, totalAmount };
  }
  return null;
}

export async function createQrisIntent(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user?.id || null;
    const rawAmount = Number(req.body?.amount);
    const shiftId = typeof req.body?.shiftId === 'string' && req.body.shiftId.trim() ? req.body.shiftId.trim() : null;

    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      res.status(400).json({ success: false, message: 'Nominal tagihan QRIS harus lebih dari 0.' });
      return;
    }

    const cfg = await getQrisConfig();
    if (!cfg.dynamicEnabled) {
      res.status(409).json({
        success: false,
        message: 'QRIS dinamis dan notifikasi sedang dimatikan. Gunakan barcode QRIS statis di kasir.',
      });
      return;
    }
    if (process.env.NODE_ENV === 'production' && isJashubTestQris(cfg.staticString)) {
      res.status(409).json({
        success: false,
        message: 'QRIS masih memakai akun contoh testing Jashub. Ganti dengan payload QRIS resmi Ruang Temu sebelum menerima pembayaran produksi.',
      });
      return;
    }
    const baseAmount = Math.round(rawAmount);

    const client = await pool.connect();
    let insertRes;
    let uniqueCode = 0;
    let totalAmount = baseAmount;
    try {
      await client.query('BEGIN');
      // Serialize allocation across API processes to avoid duplicate amounts.
      await client.query('SELECT pg_advisory_xact_lock($1, $2)', [742019, 1]);
      await client.query(
        `UPDATE qris_payment_intents SET status = 'EXPIRED' WHERE status = 'PENDING' AND expires_at <= NOW()`
      );
      const activeRes = await client.query(`
        SELECT DISTINCT ROUND(total_amount)::int AS amt
        FROM qris_payment_intents
        WHERE status = 'PENDING' AND expires_at > NOW()
      `);
      const activeSet = new Set<number>(activeRes.rows.map((row) => Number(row.amt)));
      const allocation = activeSet.has(baseAmount)
        ? allocateUniqueAmount(baseAmount, activeSet)
        : { uniqueCode: 0, totalAmount: baseAmount };
      if (!allocation) {
        await client.query('ROLLBACK');
        res.status(409).json({
          success: false,
          message: 'Tagihan dengan nominal sama sedang aktif dan tidak ada nominal pembeda yang tersedia. Coba lagi setelah salah satu tagihan selesai.',
        });
        return;
      }
      uniqueCode = allocation.uniqueCode;
      totalAmount = allocation.totalAmount;
      const qrString = toDynamicQris(cfg.staticString, totalAmount);
      insertRes = await client.query(
        `INSERT INTO qris_payment_intents (
           shift_id, cashier_id, base_amount, unique_code, total_amount, qr_string, status, expires_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'PENDING', NOW() + INTERVAL '10 minutes')
         RETURNING *`,
        [shiftId, userId, baseAmount, uniqueCode, totalAmount, qrString]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    const merchantName = extractMerchantNameFromQris(cfg.staticString);

    const row = insertRes.rows[0];
    res.status(201).json({
      success: true,
      data: {
        id: row.id,
        baseAmount: Number(row.base_amount),
        uniqueCode: Number(row.unique_code),
        totalAmount: Number(row.total_amount),
        qrString: row.qr_string,
        merchantName,
        status: row.status,
        expiresAt: row.expires_at,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getQrisIntentStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const result = await pool.query(`SELECT * FROM qris_payment_intents WHERE id = $1`, [id]);
    if (result.rows.length === 0) {
      res.status(404).json({ success: false, message: 'Tagihan QRIS tidak ditemukan.' });
      return;
    }

    let row = result.rows[0];
    if (row.status === 'PENDING' && new Date(row.expires_at).getTime() <= Date.now()) {
      const upd = await pool.query(
        `UPDATE qris_payment_intents SET status = 'EXPIRED' WHERE id = $1 AND status = 'PENDING' RETURNING *`,
        [id]
      );
      if (upd.rows.length > 0) row = upd.rows[0];
    }

    res.json({
      success: true,
      data: {
        id: row.id,
        baseAmount: Number(row.base_amount),
        uniqueCode: Number(row.unique_code),
        totalAmount: Number(row.total_amount),
        status: row.status,
        matchedApp: row.matched_app || null,
        matchedAt: row.matched_at || null,
        expiresAt: row.expires_at,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function cancelQrisIntent(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    await pool.query(
      `UPDATE qris_payment_intents SET status = 'CANCELLED' WHERE id = $1 AND status = 'PENDING'`,
      [id]
    );
    res.json({ success: true, message: 'Tagihan QRIS dibatalkan.' });
  } catch (err) {
    next(err);
  }
}

export async function getQrisLogs(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const resLogs = await pool.query(
      `SELECT * FROM qris_notification_logs ORDER BY created_at DESC LIMIT 30`
    );
    res.json({ success: true, data: resLogs.rows });
  } catch (err) {
    next(err);
  }
}

async function processIncomingNotification(opts: {
  appSource: string;
  rawText: string;
  explicitAmount?: unknown;
  allowedApps: string;
}) {
  const { appSource, rawText, explicitAmount, allowedApps } = opts;

  const parsed = parseBankNotification({
    appSource,
    rawText,
    explicitAmount,
    allowedAppsCsv: allowedApps,
  });

  if (parsed.ignored || !parsed.amount) {
    await pool.query(
      `INSERT INTO qris_notification_logs (app_source, raw_text, parsed_amount, status, reason)
       VALUES ($1, $2, NULL, 'IGNORED', $3)`,
      [appSource || null, rawText.slice(0, 500), parsed.reason || 'Diabaikan']
    );
    return {
      success: true,
      matched: false,
      ignored: true,
      reason: parsed.reason,
    };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const matchRes = await client.query(
      `SELECT *
       FROM qris_payment_intents
       WHERE status = 'PENDING'
         AND expires_at > NOW()
         AND ROUND(total_amount) = $1
       ORDER BY created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [parsed.amount]
    );

    if (matchRes.rows.length === 0) {
      await client.query(
        `INSERT INTO qris_notification_logs (app_source, raw_text, parsed_amount, status, reason)
         VALUES ($1, $2, $3, 'UNMATCHED', $4)`,
        [
          appSource || null,
          rawText.slice(0, 500),
          parsed.amount,
          `Tidak ada tagihan QRIS PENDING senilai Rp ${parsed.amount.toLocaleString('id-ID')}.`,
        ]
      );
      await client.query('COMMIT');
      return {
        success: true,
        matched: false,
        amount: parsed.amount,
        message: `Nominal Rp ${parsed.amount.toLocaleString('id-ID')} dicatat, tetapi belum ada tagihan QRIS aktif yang cocok.`,
      };
    }

    const intent = matchRes.rows[0];
    const updRes = await client.query(
      `UPDATE qris_payment_intents
       SET status = 'PAID',
           matched_app = $1,
           matched_notification_text = $2,
           matched_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [appSource || 'Bank/QRIS', rawText.slice(0, 500), intent.id]
    );
    const updated = updRes.rows[0];

    await client.query(
      `INSERT INTO qris_notification_logs (app_source, raw_text, parsed_amount, matched_intent_id, status, reason)
       VALUES ($1, $2, $3, $4, 'MATCHED', $5)`,
      [
        appSource || null,
        rawText.slice(0, 500),
        parsed.amount,
        updated.id,
        `Cocok dengan tagihan Rp ${Number(updated.total_amount).toLocaleString('id-ID')}.`,
      ]
    );

    await client.query('COMMIT');

    emitToClients('qris:paid', {
      intentId: updated.id,
      baseAmount: Number(updated.base_amount),
      uniqueCode: Number(updated.unique_code),
      totalAmount: Number(updated.total_amount),
      matchedApp: updated.matched_app,
      matchedAt: updated.matched_at,
    });

    return {
      success: true,
      matched: true,
      intentId: updated.id,
      amount: parsed.amount,
      message: `Pembayaran QRIS Rp ${parsed.amount.toLocaleString('id-ID')} berhasil dikonfirmasi otomatis!`,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function receiveBankNotification(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const cfg = await getQrisConfig();
    const providedSecret =
      req.header('x-qris-secret') ||
      (typeof req.body?.secret === 'string' ? req.body.secret : '') ||
      (typeof req.query?.secret === 'string' ? req.query.secret : '');

    if (!safeTokenEqual(providedSecret, cfg.notifySecret)) {
      res.status(401).json({ success: false, message: 'Unauthorized: Secret key notifikasi QRIS tidak valid.' });
      return;
    }

    if (!cfg.dynamicEnabled) {
      res.status(409).json({
        success: false,
        message: 'Notifikasi QRIS sedang dimatikan oleh Owner.',
      });
      return;
    }

    const body = req.body || {};
    const q = req.query || {};

    const appSource = String(
      body.app || body.appName || body.packageName || body.pkg || q.app || q.packageName || ''
    ).trim();
    const title = String(body.title || body.not_title || q.title || q.not_title || '').trim();
    const textBody = String(
      body.text ||
        body.message ||
        body.content ||
        body.not_text ||
        body.notification ||
        body.not_body ||
        body.body ||
        q.text ||
        q.message ||
        q.content ||
        q.not_text ||
        q.body ||
        ''
    ).trim();
    const rawText = [title, textBody].filter(Boolean).join(' ').trim();
    const explicitAmount = body.amount ?? q.amount;

    const lowerTrim = rawText.toLowerCase();
    if (body.test === true || body.ping === true || q.test === 'true' || q.ping === 'true' || lowerTrim === 'test' || lowerTrim === 'ping') {
      await pool.query(
        `INSERT INTO qris_notification_logs (app_source, raw_text, status, reason)
         VALUES ($1, $2, 'PING', 'Tes koneksi listener notifikasi HP kasir berhasil.')`,
        [appSource || 'MacroDroid', rawText || 'PING']
      );
      res.json({
        success: true,
        status: 'connected',
        message: 'Koneksi Notifikasi Bank HP Kasir ke Ruang Temu POS berhasil terhubung!',
      });
      return;
    }

    if (!rawText && (explicitAmount === undefined || explicitAmount === null || explicitAmount === '')) {
      res.json({ success: true, matched: false, message: 'Payload diterima, namun teks notifikasi kosong.' });
      return;
    }

    const result = await processIncomingNotification({
      appSource,
      rawText: rawText || `Nominal ${explicitAmount}`,
      explicitAmount,
      allowedApps: cfg.allowedApps,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function simulateBankNotification(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const cfg = await getQrisConfig();
    const appSource = String(req.body?.appSource || 'BCA Merchant').trim();
    const rawText = String(req.body?.rawText || '').trim();
    const explicitAmount = req.body?.amount;

    if (!rawText && !explicitAmount) {
      res.status(400).json({ success: false, message: 'Teks notifikasi atau nominal simulasi wajib diisi.' });
      return;
    }

    const result = await processIncomingNotification({
      appSource,
      rawText: rawText || `Pembayaran QRIS masuk sebesar Rp ${Number(explicitAmount).toLocaleString('id-ID')}`,
      explicitAmount,
      allowedApps: cfg.allowedApps,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
}
