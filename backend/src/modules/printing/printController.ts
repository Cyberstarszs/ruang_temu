import { Request, Response, NextFunction } from 'express';
import { pool } from '../../config/database';
import {
  acknowledgePrintJob,
  dispatchJobByActiveMode,
  dispatchOpenCashDrawerJob,
  dispatchTestPrintJob,
  formatEscPosCustomerReceipt,
  getActivePrinterConfig,
  getPrintBridgeStatus,
  PrintDocType,
  PrintStationFilter,
  pullNextPrintJob,
  queueAndSendCashierBuffer,
  recordHttpAgentHeartbeat,
  recordLocalPrinterStatus,
  resolveStationFromDocType,
} from '../../services/printService';
import { safeTokenEqual } from '../../services/websocketService';

export async function getPrintStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const [cfg, bridgeStatus, queueStats, latestJobs] = await Promise.all([
      getActivePrinterConfig(),
      Promise.resolve(getPrintBridgeStatus()),
      pool.query(`
        SELECT COUNT(*)::int AS pending_or_failed
        FROM print_queue
        WHERE status IN ('PENDING', 'FAILED')
      `),
      pool.query(`
        SELECT station, status, error_message, updated_at, created_at
        FROM (
          SELECT CASE
                   WHEN doc_type IN ('CHECKER_BAR', 'VOID_BAR') THEN 'BAR'
                   WHEN doc_type IN ('CHECKER_KITCHEN', 'VOID_KITCHEN') THEN 'KITCHEN'
                   ELSE 'CASHIER'
                 END AS station,
                 status, error_message, updated_at, created_at,
                 ROW_NUMBER() OVER (
                   PARTITION BY CASE
                     WHEN doc_type IN ('CHECKER_BAR', 'VOID_BAR') THEN 'BAR'
                     WHEN doc_type IN ('CHECKER_KITCHEN', 'VOID_KITCHEN') THEN 'KITCHEN'
                     ELSE 'CASHIER'
                   END
                   ORDER BY updated_at DESC NULLS LAST, created_at DESC
                 ) AS row_number
          FROM print_queue
        ) latest
        WHERE row_number = 1
      `),
    ]);

    const localByStation = new Map(
      (bridgeStatus.localPrinterStatuses || [])
        .filter((item) => Date.now() - new Date(item.checkedAt).getTime() <= 90000)
        .map((item) => [item.station, item])
    );
    const jobByStation = new Map(latestJobs.rows.map((item) => [item.station, item]));
    const stations = ['BAR', 'KITCHEN', 'CASHIER'] as const;
    const printerStatuses = Object.fromEntries(stations.map((station) => {
      const local = localByStation.get(station);
      const job = jobByStation.get(station);
      const agentOnline = bridgeStatus.agents.some(
        (agent) => agent.station === 'ALL' || agent.station === station
      );
      const isCashier = station === 'CASHIER';
      const status = local
        ? (local.online ? 'ONLINE' : 'ERROR')
        : job?.status === 'SENT'
        ? (agentOnline && !isCashier ? 'ONLINE' : 'OFFLINE')
        : job?.status === 'FAILED'
        ? 'ERROR'
        : agentOnline && !isCashier
        ? 'AGENT_ONLINE'
        : 'OFFLINE';
      return [station, {
        station,
        status,
        online: status === 'ONLINE',
        agentOnline,
        transport: local?.transport || (isCashier ? 'BLUETOOTH_APK' : 'APK_AGENT'),
        message: local?.message || job?.error_message || (
          status === 'AGENT_ONLINE'
            ? 'Agent terhubung; belum ada hasil cetak terbaru.'
            : status === 'OFFLINE'
            ? 'APK atau printer belum terhubung.'
            : null
        ),
        checkedAt: local?.checkedAt || job?.updated_at || job?.created_at || null,
      }];
    }));

    res.json({
      success: true,
      data: {
        mode: cfg.mode,
        paperSize: cfg.paperSize,
        cashierConnectionMode: cfg.cashierConnectionMode,
        cashierPrinterIp: cfg.cashierPrinterIp,
        cashierPrinterPort: cfg.cashierPrinterPort,
        autoPrintReceipt: cfg.autoPrintReceipt,
        openCashDrawerOnCash: cfg.openCashDrawerOnCash,
        autoPrintBar: cfg.autoPrintBar,
        autoPrintKitchen: cfg.autoPrintKitchen,
        barPrinterIp: cfg.barPrinterIp,
        barPrinterPort: cfg.barPrinterPort,
        kitchenPrinterIp: cfg.kitchenPrinterIp,
        kitchenPrinterPort: cfg.kitchenPrinterPort,
        webhookConfigured: Boolean(cfg.webhookUrl),
        agentOnline: bridgeStatus.agentOnline,
        agentCount: bridgeStatus.agentCount,
        agents: bridgeStatus.agents,
        printerStatuses,
        pendingOrFailedCount: queueStats.rows[0]?.pending_or_failed || 0,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function verifyAgentToken(req: Request): Promise<boolean> {
  const providedToken = req.header('x-agent-token');
  if (!providedToken) return false;
  const result = await pool.query(`
    SELECT print_agent_token, print_agent_previous_token, print_agent_previous_expires_at
    FROM store_settings LIMIT 1
  `);
  const row = result.rows[0];
  return Boolean(
    safeTokenEqual(providedToken, row?.print_agent_token) ||
    (row?.print_agent_previous_expires_at &&
      new Date(row.print_agent_previous_expires_at).getTime() > Date.now() &&
      safeTokenEqual(providedToken, row?.print_agent_previous_token))
  );
}

export async function refreshAgentToken(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!(await verifyAgentToken(req))) {
      res.status(401).json({ success: false, message: 'Token Print Agent tidak valid atau sudah kedaluwarsa.' });
      return;
    }
    const result = await pool.query(`SELECT print_agent_token FROM store_settings LIMIT 1`);
    res.json({ success: true, data: { token: result.rows[0]?.print_agent_token || '' } });
  } catch (err) {
    next(err);
  }
}

export async function reportLocalPrinterStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!(await verifyAgentToken(req))) {
      res.status(401).json({ success: false, message: 'Token Print Agent tidak valid.' });
      return;
    }
    const station = String(req.body?.station || '').toUpperCase();
    if (station !== 'BAR' && station !== 'KITCHEN' && station !== 'CASHIER') {
      res.status(400).json({ success: false, message: 'Station printer tidak valid.' });
      return;
    }
    recordLocalPrinterStatus(
      station,
      Boolean(req.body?.online),
      String(req.body?.transport || 'APK'),
      typeof req.body?.message === 'string' ? req.body.message : null
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
}

export async function getPrintQueue(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await pool.query(`
      SELECT pq.*,
             COALESCE(o.order_number, ho.hold_code, pq.reference_number) AS order_number,
             COALESCE(o.order_type::text, ho.order_type::text, 'DINE_IN') AS order_type,
             COALESCE(t.table_number, ho.selected_table->>'number') AS table_number
      FROM print_queue pq
      LEFT JOIN orders o ON pq.order_id = o.id
      LEFT JOIN dining_tables t ON o.table_id = t.id
      LEFT JOIN held_orders ho ON pq.held_order_id = ho.id
      WHERE pq.status IN ('PENDING', 'FAILED')
      ORDER BY pq.created_at DESC
    `);

    res.json({
      success: true,
      data: result.rows,
    });
  } catch (err) {
    next(err);
  }
}

export async function retryPrintJob(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const jobRes = await pool.query(`SELECT * FROM print_queue WHERE id = $1`, [id]);

    if (jobRes.rows.length === 0) {
      res.status(404).json({ success: false, message: 'Tiket antrean cetak tidak ditemukan.' });
      return;
    }

    const job = jobRes.rows[0];
    const cfg = await getActivePrinterConfig();
    if (cfg.mode === 'CASHIER_ONLY') {
      res.status(400).json({
        success: false,
        message: 'Mode saat ini CASHIER_ONLY. Alihkan ke Kasir atau ubah mode printer di Pengaturan.',
      });
      return;
    }

    const station = resolveStationFromDocType(job.doc_type);
    const targetIp =
      station === 'CASHIER'
        ? cfg.cashierPrinterIp
        : station === 'KITCHEN'
        ? cfg.kitchenPrinterIp
        : cfg.barPrinterIp;
    const targetPort =
      station === 'CASHIER'
        ? cfg.cashierPrinterPort
        : station === 'KITCHEN'
        ? cfg.kitchenPrinterPort
        : cfg.barPrinterPort;

    await pool.query(
      `UPDATE print_queue
       SET status = 'PENDING', claimed_at = NULL, claimed_by = NULL, error_message = NULL,
           target_ip = $1, target_port = $2, updated_at = NOW()
       WHERE id = $3`,
      [targetIp, targetPort, job.id]
    );

    const buf = Buffer.isBuffer(job.payload_escpos)
      ? job.payload_escpos
      : Buffer.from(job.payload_escpos || '');
    const plainText = buf.toString('binary').replace(/[^\x20-\x7E\n]/g, '');

    await dispatchJobByActiveMode(
      job.id,
      job.doc_type as PrintDocType,
      targetIp,
      targetPort,
      buf,
      plainText,
      cfg
    );

    res.json({
      success: true,
      message: `Mencoba mengirim ulang tiket ke ${targetIp}:${targetPort} (${cfg.mode}).`,
    });
  } catch (err) {
    next(err);
  }
}

export async function fallbackPrintJob(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;

    const updated = await pool.query(`
      UPDATE print_queue 
      SET status = 'SENT', claimed_at = NULL, error_message = 'Dialihkan ke Printer Kasir (Fallback)', updated_at = NOW()
      WHERE id = $1
      RETURNING *
    `, [id]);

    if (updated.rows.length === 0) {
      res.status(404).json({ success: false, message: 'Tiket antrean cetak tidak ditemukan.' });
      return;
    }

    res.json({
      success: true,
      message: 'Tiket berhasil dialihkan untuk dicetak pada printer thermal kasir.',
      data: updated.rows[0],
    });
  } catch (err) {
    next(err);
  }
}

export async function testPrinterStation(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const rawStation = String(req.body?.station || '').toUpperCase();
    if (rawStation !== 'BAR' && rawStation !== 'KITCHEN' && rawStation !== 'CASHIER' && rawStation !== 'DRAWER') {
      res.status(400).json({ success: false, message: 'Parameter station harus BAR, KITCHEN, CASHIER, atau DRAWER.' });
      return;
    }

    const result = await dispatchTestPrintJob(rawStation);
    res.status(result.success ? 200 : 400).json({
      success: result.success,
      message: result.message,
    });
  } catch (err) {
    next(err);
  }
}

export async function openCashDrawerEndpoint(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await dispatchOpenCashDrawerJob();
    res.status(result.success ? 200 : 400).json({
      success: result.success,
      message: result.message,
      data: {
        rawEscPosBase64: result.rawEscPosBase64,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function printCashierReceiptEndpoint(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const cfg = await getActivePrinterConfig();
    if (cfg.mode === 'CASHIER_ONLY' || cfg.cashierConnectionMode !== 'WIFI_BRIDGE') {
      res.status(400).json({
        success: false,
        message: 'Cetak WiFi server hanya aktif jika Mode Koneksi Kasir disetel ke WiFi Bridge dan arsitektur bukan Cashier Only.',
      });
      return;
    }

    const body = req.body || {};
    if (!body.orderNumber || !Array.isArray(body.items) || body.items.length === 0) {
      res.status(400).json({ success: false, message: 'Data struk tidak lengkap untuk dicetak.' });
      return;
    }

    const openDrawer = Boolean(body.openCashDrawer);
    const formatted = formatEscPosCustomerReceipt(body, cfg, openDrawer);
    await queueAndSendCashierBuffer(
      body.orderId || null,
      String(body.orderNumber),
      'RECEIPT_CASHIER',
      formatted.buffer,
      formatted.plainText,
      cfg
    );

    res.json({
      success: true,
      message: `Struk #${body.orderNumber} dikirim ke Printer Kasir (${cfg.cashierPrinterIp}:${cfg.cashierPrinterPort}).`,
    });
  } catch (err) {
    next(err);
  }
}

export async function agentPullJob(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!(await verifyAgentToken(req))) {
      res.status(401).json({ success: false, message: 'Unauthorized: Token Print Agent tidak valid.' });
      return;
    }

    const rawStation = String(req.query.station || 'ALL').toUpperCase();
    const station: PrintStationFilter =
      rawStation === 'BAR' || rawStation === 'KITCHEN' || rawStation === 'CASHIER' ? rawStation : 'ALL';
    const rawWait = parseInt(String(req.query.waitMs ?? '15000'), 10);
    const waitMs = Number.isFinite(rawWait) ? Math.min(Math.max(rawWait, 0), 18000) : 15000;
    const agentName = String(
      req.header('x-agent-name') || req.query.agentName || `Bridge-${station}`
    ).slice(0, 60);

    const abortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    const job = await pullNextPrintJob(station, waitMs, agentName, abortController.signal);
    if (res.writableEnded) return;

    res.json({
      success: true,
      hasJob: Boolean(job),
      job,
    });
  } catch (err) {
    next(err);
  }
}

export async function agentAckJob(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!(await verifyAgentToken(req))) {
      res.status(401).json({ success: false, message: 'Unauthorized: Token Print Agent tidak valid.' });
      return;
    }

    const { jobId, success, errorMessage, isTest } = req.body || {};
    if (typeof jobId !== 'string' || !jobId.trim()) {
      res.status(400).json({ success: false, message: 'jobId wajib diisi.' });
      return;
    }

    const agentName = String(req.header('x-agent-name') || req.body?.agentName || 'ESP32-Bridge').slice(0, 60);
    const rawStation = String(req.body?.station || req.query.station || 'ALL').toUpperCase();
    const station: PrintStationFilter =
      rawStation === 'BAR' || rawStation === 'KITCHEN' || rawStation === 'CASHIER' ? rawStation : 'ALL';

    await acknowledgePrintJob({
      jobId: jobId.trim(),
      success: Boolean(success),
      errorMessage: typeof errorMessage === 'string' ? errorMessage : undefined,
      isTest: Boolean(isTest),
      station: station === 'ALL' ? undefined : station,
    });

    // Keep heartbeat fresh
    recordHttpAgentHeartbeat(agentName, station);

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
}
