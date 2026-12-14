import crypto from 'crypto';
import { EventEmitter } from 'events';
import net from 'net';
import { pool } from '../config/database';
import {
  AgentAckPayload,
  dispatchToSocketAgents,
  emitToClients,
  getConnectedSocketAgents,
  registerPrintAckHandler,
} from './websocketService';

export type PrinterDispatchMode = 'RELAY_AGENT' | 'WEBHOOK' | 'DIRECT_TCP' | 'CASHIER_ONLY';
export type PrintStationFilter = 'ALL' | 'BAR' | 'KITCHEN';
export type PrintDocType = 'CHECKER_BAR' | 'CHECKER_KITCHEN' | 'VOID_BAR' | 'VOID_KITCHEN';

export interface PrintJobData {
  orderId: string | null;
  heldOrderId?: string | null;
  orderNumber: string;
  tableNumber: string;
  orderType: string;
  customerName?: string | null;
  ticketLabel?: string | null;
  items: Array<{
    name: string;
    quantity: number;
    notes?: string;
    modifiers?: string[];
  }>;
  docType: PrintDocType;
  specialNotes?: string;
}

export interface ActivePrinterConfig {
  storeName: string;
  mode: PrinterDispatchMode;
  autoPrintBar: boolean;
  autoPrintKitchen: boolean;
  barPrinterIp: string;
  barPrinterPort: number;
  kitchenPrinterIp: string;
  kitchenPrinterPort: number;
  webhookUrl: string | null;
  agentToken: string;
}

export interface DispatchedPrintPayload {
  jobId: string;
  docType: PrintDocType;
  station: 'BAR' | 'KITCHEN';
  targetIp: string;
  targetPort: number;
  payloadBase64: string;
  plainText: string;
  isTest: boolean;
  createdAt: string;
}

interface HttpAgentHeartbeat {
  key: string;
  agentName: string;
  station: PrintStationFilter;
  lastSeenAtMs: number;
  lastSeenAt: string;
}

interface TransientTestJob extends DispatchedPrintPayload {
  expiresAtMs: number;
}

interface TestAckResult {
  success: boolean;
  message: string;
}

const AGENT_ONLINE_TTL_MS = 45000;
const printWakeupBus = new EventEmitter();
printWakeupBus.setMaxListeners(50);

const httpAgents = new Map<string, HttpAgentHeartbeat>();
const transientTestJobs = new Map<string, TransientTestJob>();
const testAckWaiters = new Map<string, (res: TestAckResult) => void>();

function sanitizeEscPosText(input: string): string {
  return (input || '')
    .replace(/[—–−]/g, '-')
    .replace(/[•·]/g, '*')
    .replace(/[^\x20-\x7E\n\r\t]/g, '');
}

export function resolveStationFromDocType(docType: string): 'BAR' | 'KITCHEN' {
  return docType.includes('KITCHEN') ? 'KITCHEN' : 'BAR';
}

export async function getActivePrinterConfig(): Promise<ActivePrinterConfig> {
  const envBarIp = (process.env.PRINTER_BAR_IP || '192.168.1.200').trim();
  const envBarPort = parseInt(process.env.PRINTER_BAR_PORT || '9100', 10) || 9100;
  const envKitchenIp = (process.env.PRINTER_KITCHEN_IP || '192.168.1.201').trim();
  const envKitchenPort = parseInt(process.env.PRINTER_KITCHEN_PORT || '9100', 10) || 9100;
  const envToken = (process.env.PRINT_AGENT_TOKEN || '').trim();

  try {
    const res = await pool.query(`
      SELECT store_name, printer_dispatch_mode, auto_print_bar, auto_print_kitchen,
             bar_printer_ip, bar_printer_port, kitchen_printer_ip, kitchen_printer_port,
             print_webhook_url, print_agent_token
      FROM store_settings
      LIMIT 1
    `);

    if (res.rows.length === 0) {
      return {
        storeName: 'RUANG TEMU',
        mode: 'RELAY_AGENT',
        autoPrintBar: true,
        autoPrintKitchen: true,
        barPrinterIp: envBarIp,
        barPrinterPort: envBarPort,
        kitchenPrinterIp: envKitchenIp,
        kitchenPrinterPort: envKitchenPort,
        webhookUrl: null,
        agentToken: envToken,
      };
    }

    const r = res.rows[0];
    const mode = (['RELAY_AGENT', 'WEBHOOK', 'DIRECT_TCP', 'CASHIER_ONLY'].includes(r.printer_dispatch_mode)
      ? r.printer_dispatch_mode
      : 'RELAY_AGENT') as PrinterDispatchMode;

    return {
      storeName: r.store_name || 'RUANG TEMU',
      mode,
      autoPrintBar: r.auto_print_bar !== false,
      autoPrintKitchen: r.auto_print_kitchen !== false,
      barPrinterIp: (r.bar_printer_ip || envBarIp).trim(),
      barPrinterPort: Number(r.bar_printer_port) || envBarPort,
      kitchenPrinterIp: (r.kitchen_printer_ip || envKitchenIp).trim(),
      kitchenPrinterPort: Number(r.kitchen_printer_port) || envKitchenPort,
      webhookUrl: r.print_webhook_url ? String(r.print_webhook_url).trim() : null,
      agentToken: (r.print_agent_token || envToken).trim(),
    };
  } catch {
    return {
      storeName: 'RUANG TEMU',
      mode: 'RELAY_AGENT',
      autoPrintBar: true,
      autoPrintKitchen: true,
      barPrinterIp: envBarIp,
      barPrinterPort: envBarPort,
      kitchenPrinterIp: envKitchenIp,
      kitchenPrinterPort: envKitchenPort,
      webhookUrl: null,
      agentToken: envToken,
    };
  }
}

export function formatPlainTextChecker(job: PrintJobData, storeName = 'RUANG TEMU'): string {
  const lines: string[] = [];
  if (job.docType.startsWith('VOID')) {
    lines.push('!!! BATAL / VOID !!!');
    lines.push('JANGAN DIRACIK / STOP PRODUKSI');
  } else {
    lines.push(storeName.toUpperCase());
    lines.push(`TIKET ${job.docType === 'CHECKER_BAR' ? 'BAR KOPI & MINUMAN' : 'DAPUR MAKANAN'}`);
    if (job.ticketLabel) {
      lines.push(`[ ${job.ticketLabel} ]`);
    }
  }
  lines.push('--------------------------------');
  lines.push(`No. Pesanan : ${job.orderNumber}`);
  lines.push(`Waktu       : ${new Date().toLocaleTimeString('id-ID')}`);
  lines.push(`Tipe / Meja : ${job.orderType} / ${job.tableNumber}`);
  if (job.customerName) {
    lines.push(`Pelanggan   : ${job.customerName}`);
  }
  lines.push('--------------------------------');

  for (const item of job.items) {
    lines.push(`[ ] ${item.quantity} x ${item.name}`);
    if (item.modifiers && item.modifiers.length > 0) {
      for (const mod of item.modifiers) {
        lines.push(`    * ${mod}`);
      }
    }
    if (item.notes) {
      lines.push(`    Catatan: ${item.notes}`);
    }
  }

  if (job.specialNotes) {
    lines.push('--------------------------------');
    lines.push(`Catatan Pesanan: ${job.specialNotes}`);
  }
  lines.push('================================');
  return sanitizeEscPosText(lines.join('\n'));
}

export function formatEscPosChecker(job: PrintJobData, storeName = 'RUANG TEMU'): Buffer {
  const ESC = '\x1B';
  const GS = '\x1D';

  let text = '';
  text += `${ESC}@`;
  text += `${ESC}a\x01`;

  if (job.docType.startsWith('VOID')) {
    text += `${ESC}!\x38`;
    text += `!!! BATAL / VOID !!!\n`;
    text += `${ESC}!\x00`;
    text += `JANGAN DIRACIK / STOP PRODUKSI\n`;
  } else {
    text += `${ESC}!\x18`;
    text += `${sanitizeEscPosText(storeName.toUpperCase())}\n`;
    text += `${ESC}!\x08`;
    text += `TIKET ${job.docType === 'CHECKER_BAR' ? 'BAR KOPI & MINUMAN' : 'DAPUR MAKANAN'}\n`;
    if (job.ticketLabel) {
      text += `[ ${sanitizeEscPosText(job.ticketLabel)} ]\n`;
    }
  }

  text += `--------------------------------\n`;
  text += `${ESC}a\x00`;
  text += `${ESC}!\x00`;
  text += `No. Pesanan : ${sanitizeEscPosText(job.orderNumber)}\n`;
  text += `Waktu       : ${sanitizeEscPosText(new Date().toLocaleTimeString('id-ID'))}\n`;
  text += `Tipe / Meja : ${sanitizeEscPosText(job.orderType)} / ${sanitizeEscPosText(job.tableNumber)}\n`;
  if (job.customerName) {
    text += `Pelanggan   : ${sanitizeEscPosText(job.customerName)}\n`;
  }
  text += `--------------------------------\n`;

  for (const item of job.items) {
    text += `${ESC}!\x10`;
    text += `[ ] ${item.quantity} x ${sanitizeEscPosText(item.name)}\n`;
    text += `${ESC}!\x00`;

    if (item.modifiers && item.modifiers.length > 0) {
      for (const mod of item.modifiers) {
        text += `    * ${sanitizeEscPosText(String(mod))}\n`;
      }
    }
    if (item.notes) {
      text += `    Catatan: ${sanitizeEscPosText(item.notes)}\n`;
    }
    text += `\n`;
  }

  if (job.specialNotes) {
    text += `--------------------------------\n`;
    text += `Catatan Pesanan: ${sanitizeEscPosText(job.specialNotes)}\n`;
  }

  text += `================================\n\n\n\n`;
  text += `${GS}V\x00`;

  return Buffer.from(text, 'binary');
}

function pruneStaleHttpAgentsAndTests(nowMs = Date.now()) {
  for (const [k, v] of httpAgents.entries()) {
    if (nowMs - v.lastSeenAtMs > AGENT_ONLINE_TTL_MS) {
      httpAgents.delete(k);
    }
  }
  for (const [k, job] of transientTestJobs.entries()) {
    if (nowMs > job.expiresAtMs) {
      transientTestJobs.delete(k);
    }
  }
}

export function getPrintBridgeStatus() {
  const nowMs = Date.now();
  pruneStaleHttpAgentsAndTests(nowMs);

  const socketAgents = getConnectedSocketAgents().map((a) => ({
    id: a.socketId,
    agentName: a.agentName,
    station: a.station,
    transport: 'SOCKET_IO',
    lastSeenAt: a.lastSeenAt,
  }));

  const pollAgents = Array.from(httpAgents.values()).map((a) => ({
    id: a.key,
    agentName: a.agentName,
    station: a.station,
    transport: 'HTTP_LONG_POLL',
    lastSeenAt: a.lastSeenAt,
  }));

  const agents = [...socketAgents, ...pollAgents];
  return {
    agentOnline: agents.length > 0,
    agentCount: agents.length,
    agents,
  };
}

function hasAgentForStation(station: 'BAR' | 'KITCHEN'): { anyOnline: boolean; socketOnline: boolean; httpOnline: boolean } {
  const status = getPrintBridgeStatus();
  const matching = status.agents.filter((a) => a.station === 'ALL' || a.station === station);
  const socketOnline = matching.some((a) => a.transport === 'SOCKET_IO');
  const httpOnline = matching.some((a) => a.transport === 'HTTP_LONG_POLL');
  return {
    anyOnline: matching.length > 0,
    socketOnline,
    httpOnline,
  };
}

export function recordHttpAgentHeartbeat(agentName: string, station: PrintStationFilter) {
  const nowMs = Date.now();
  const prevOnline = getPrintBridgeStatus().agentOnline;
  const key = `${agentName}:${station}`;
  httpAgents.set(key, {
    key,
    agentName,
    station,
    lastSeenAtMs: nowMs,
    lastSeenAt: new Date(nowMs).toISOString(),
  });
  if (!prevOnline) {
    const status = getPrintBridgeStatus();
    emitToClients('printer:agent_status', { online: status.agentOnline, agentCount: status.agentCount });
  }
}

async function dispatchWebhookPrint(
  webhookUrl: string | null,
  agentToken: string,
  payload: DispatchedPrintPayload,
  isPersistedJob: boolean
): Promise<TestAckResult> {
  if (!webhookUrl) {
    const errMsg = 'URL Webhook Printer belum dikonfigurasi di Pengaturan.';
    if (isPersistedJob) {
      await pool.query(
        `UPDATE print_queue SET status = 'FAILED', retry_count = retry_count + 1, error_message = $1, updated_at = NOW() WHERE id = $2`,
        [errMsg, payload.jobId]
      );
      emitToClients('printer:offline', { jobId: payload.jobId, ip: payload.targetIp, port: payload.targetPort, errorMessage: errMsg });
    }
    return { success: false, message: errMsg };
  }

  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(agentToken ? { 'X-Agent-Token': agentToken } : {}),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      throw new Error(`Webhook merespons HTTP ${res.status}`);
    }

    if (isPersistedJob) {
      await pool.query(
        `UPDATE print_queue SET status = 'SENT', error_message = NULL, updated_at = NOW() WHERE id = $1`,
        [payload.jobId]
      );
    }
    return { success: true, message: `Tiket ${payload.station} berhasil dikirim ke Webhook.` };
  } catch (err: any) {
    const errMsg = err?.message || 'Gagal mengirim ke Webhook printer.';
    if (isPersistedJob) {
      await pool.query(
        `UPDATE print_queue SET status = 'FAILED', retry_count = retry_count + 1, error_message = $1, updated_at = NOW() WHERE id = $2`,
        [errMsg, payload.jobId]
      );
      emitToClients('printer:offline', { jobId: payload.jobId, ip: payload.targetIp, port: payload.targetPort, errorMessage: errMsg });
    }
    return { success: false, message: errMsg };
  }
}

export function dispatchSocketPrint(jobId: string, ip: string, port: number, payload: Buffer) {
  const client = new net.Socket();
  client.setTimeout(3500);

  client.connect(port, ip, () => {
    client.write(payload, () => {
      client.end();
    });
  });

  client.on('close', async () => {
    await pool.query(
      `UPDATE print_queue SET status = 'SENT', error_message = NULL, claimed_at = NULL, updated_at = NOW() WHERE id = $1`,
      [jobId]
    ).catch(() => {});
  });

  client.on('error', async (err) => {
    client.destroy();
    console.error(`[Printer Warning] Unable to reach printer at ${ip}:${port} (${err.message}). Stored in queue.`);
    await pool.query(
      `UPDATE print_queue 
       SET status = 'FAILED', retry_count = retry_count + 1, error_message = $1, claimed_at = NULL, updated_at = NOW() 
       WHERE id = $2`,
      [err.message, jobId]
    ).catch(() => {});

    emitToClients('printer:offline', {
      jobId,
      ip,
      port,
      errorMessage: err.message,
    });
  });

  client.on('timeout', () => {
    client.destroy();
    client.emit('error', new Error('Printer connection timed out'));
  });
}

function sendTransientTcpTest(ip: string, port: number, payload: Buffer): Promise<TestAckResult> {
  return new Promise((resolve) => {
    const client = new net.Socket();
    let settled = false;
    const finish = (res: TestAckResult) => {
      if (settled) return;
      settled = true;
      client.destroy();
      resolve(res);
    };

    client.setTimeout(3500);
    client.connect(port, ip, () => {
      client.write(payload, () => {
        client.end();
        finish({ success: true, message: `Tes cetak TCP langsung ke ${ip}:${port} berhasil dikirim.` });
      });
    });

    client.on('error', (err) => {
      finish({ success: false, message: `Gagal terhubung ke ${ip}:${port} (${err.message}).` });
    });

    client.on('timeout', () => {
      finish({ success: false, message: `Koneksi ke ${ip}:${port} timed out.` });
    });
  });
}

export async function acknowledgePrintJob(payload: AgentAckPayload): Promise<void> {
  const { jobId, success, errorMessage, isTest } = payload;

  if (isTest || jobId.startsWith('test-')) {
    const waiter = testAckWaiters.get(jobId);
    if (waiter) {
      testAckWaiters.delete(jobId);
      waiter({
        success: Boolean(success),
        message: success
          ? 'Print Bridge berhasil mencetak tiket uji coba ke printer!'
          : errorMessage || 'Print Bridge gagal mencetak ke printer tujuan.',
      });
    }
    return;
  }

  if (success) {
    await pool.query(
      `UPDATE print_queue
       SET status = 'SENT', error_message = NULL, claimed_at = NULL, updated_at = NOW()
       WHERE id = $1`,
      [jobId]
    );
  } else {
    const errText = errorMessage || 'Gagal mencetak melalui Print Bridge.';
    const updated = await pool.query(
      `UPDATE print_queue
       SET status = 'FAILED', retry_count = retry_count + 1, error_message = $1, claimed_at = NULL, updated_at = NOW()
       WHERE id = $2
       RETURNING target_ip, target_port`,
      [errText, jobId]
    );
    const row = updated.rows[0];
    emitToClients('printer:offline', {
      jobId,
      ip: row?.target_ip || '',
      port: row?.target_port || 9100,
      errorMessage: errText,
    });
  }
}

export async function dispatchJobByActiveMode(
  jobId: string,
  docType: PrintDocType,
  targetIp: string,
  targetPort: number,
  payloadBuffer: Buffer,
  plainText: string,
  cfg?: ActivePrinterConfig
): Promise<void> {
  const config = cfg || (await getActivePrinterConfig());
  const station = resolveStationFromDocType(docType);

  if (config.mode === 'CASHIER_ONLY') {
    return;
  }

  if (config.mode === 'DIRECT_TCP') {
    dispatchSocketPrint(jobId, targetIp, targetPort, payloadBuffer);
    return;
  }

  const dispatchPayload: DispatchedPrintPayload = {
    jobId,
    docType,
    station,
    targetIp,
    targetPort,
    payloadBase64: payloadBuffer.toString('base64'),
    plainText,
    isTest: false,
    createdAt: new Date().toISOString(),
  };

  if (config.mode === 'WEBHOOK') {
    await dispatchWebhookPrint(config.webhookUrl, config.agentToken, dispatchPayload, true);
    return;
  }

  // RELAY_AGENT mode
  const availability = hasAgentForStation(station);
  if (!availability.anyOnline) {
    const errMsg = `Print Bridge (ESP32 / Agent) untuk stasion ${station} sedang offline.`;
    await pool.query(
      `UPDATE print_queue
       SET status = 'FAILED', retry_count = retry_count + 1, error_message = $1, claimed_at = NULL, updated_at = NOW()
       WHERE id = $2`,
      [errMsg, jobId]
    );
    emitToClients('printer:offline', { jobId, ip: targetIp, port: targetPort, errorMessage: errMsg });
    return;
  }

  // Prefer HTTP Long-Poll claim when HTTP/ESP32 agents are active; otherwise push via Socket.IO
  if (availability.httpOnline) {
    printWakeupBus.emit('wake', station);
  }
  if (availability.socketOnline) {
    // Claim before emitting via Socket.IO so concurrent HTTP polls don't double-print
    const claimRes = await pool.query(
      `UPDATE print_queue
       SET claimed_at = NOW(), claimed_by = 'SOCKET_IO', updated_at = NOW()
       WHERE id = $1 AND status = 'PENDING' AND claimed_at IS NULL
       RETURNING id`,
      [jobId]
    );
    if (claimRes.rows.length > 0) {
      dispatchToSocketAgents(dispatchPayload);
    }
  }
}

export async function queueAndSendPrintJob(
  orderId: string | null,
  docType: PrintDocType,
  targetIp: string,
  targetPort: number,
  jobData: PrintJobData,
  cfg?: ActivePrinterConfig
): Promise<void> {
  const config = cfg || (await getActivePrinterConfig());
  if (config.mode === 'CASHIER_ONLY') {
    return;
  }

  const payload = formatEscPosChecker(jobData, config.storeName);
  const plainText = formatPlainTextChecker(jobData, config.storeName);

  const insertRes = await pool.query(
    `INSERT INTO print_queue (order_id, held_order_id, reference_number, doc_type, target_ip, target_port, payload_escpos, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING')
     RETURNING id`,
    [
      orderId || null,
      jobData.heldOrderId || null,
      jobData.orderNumber || null,
      docType,
      targetIp,
      targetPort,
      payload,
    ]
  );

  const jobId = insertRes.rows[0].id;
  await dispatchJobByActiveMode(jobId, docType, targetIp, targetPort, payload, plainText, config);
}

/**
 * Atomically claims next pending print job (or transient test job) for ESP32 / HTTP Long-Poll agents.
 */
async function tryClaimNextJob(
  station: PrintStationFilter,
  agentName: string
): Promise<DispatchedPrintPayload | null> {
  pruneStaleHttpAgentsAndTests();

  // 1. Prioritize transient test print jobs (isolated from print_queue FK)
  for (const [key, testJob] of transientTestJobs.entries()) {
    if (station === 'ALL' || testJob.station === station) {
      transientTestJobs.delete(key);
      return {
        jobId: testJob.jobId,
        docType: testJob.docType,
        station: testJob.station,
        targetIp: testJob.targetIp,
        targetPort: testJob.targetPort,
        payloadBase64: testJob.payloadBase64,
        plainText: testJob.plainText,
        isTest: true,
        createdAt: testJob.createdAt,
      };
    }
  }

  // 2. Atomically claim 1 PENDING row using FOR UPDATE SKIP LOCKED
  const claimRes = await pool.query(
    `
    WITH next_job AS (
      SELECT id
      FROM print_queue
      WHERE status = 'PENDING'
        AND (claimed_at IS NULL OR claimed_at < NOW() - INTERVAL '15 seconds')
        AND (
          $1 = 'ALL'
          OR ($1 = 'BAR' AND doc_type IN ('CHECKER_BAR', 'VOID_BAR'))
          OR ($1 = 'KITCHEN' AND doc_type IN ('CHECKER_KITCHEN', 'VOID_KITCHEN'))
        )
      ORDER BY created_at ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    UPDATE print_queue pq
    SET claimed_at = NOW(), claimed_by = $2, updated_at = NOW()
    FROM next_job
    WHERE pq.id = next_job.id
    RETURNING pq.id, pq.doc_type, pq.target_ip, pq.target_port, pq.payload_escpos, pq.created_at;
    `,
    [station, agentName.slice(0, 60)]
  );

  if (claimRes.rows.length === 0) {
    return null;
  }

  const row = claimRes.rows[0];
  const buf = Buffer.isBuffer(row.payload_escpos)
    ? row.payload_escpos
    : Buffer.from(row.payload_escpos || '');

  return {
    jobId: row.id,
    docType: row.doc_type,
    station: resolveStationFromDocType(row.doc_type),
    targetIp: row.target_ip,
    targetPort: Number(row.target_port) || 9100,
    payloadBase64: buf.toString('base64'),
    plainText: buf.toString('binary').replace(/[^\x20-\x7E\n]/g, ''),
    isTest: false,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function pullNextPrintJob(
  station: PrintStationFilter,
  waitMs: number,
  agentName: string,
  abortSignal?: AbortSignal
): Promise<DispatchedPrintPayload | null> {
  recordHttpAgentHeartbeat(agentName, station);

  const immediate = await tryClaimNextJob(station, agentName);
  if (immediate || waitMs <= 0) {
    return immediate;
  }

  const clampedWaitMs = Math.min(Math.max(waitMs, 0), 18000);

  return new Promise((resolve) => {
    let settled = false;
    let timer: NodeJS.Timeout | null = null;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      printWakeupBus.off('wake', onWake);
      if (abortSignal) {
        abortSignal.removeEventListener('abort', onAbort);
      }
    };

    const finish = (job: DispatchedPrintPayload | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(job);
    };

    const onWake = async (wokenStation?: string) => {
      if (wokenStation && station !== 'ALL' && wokenStation !== station) {
        return;
      }
      try {
        const claimed = await tryClaimNextJob(station, agentName);
        if (claimed) {
          finish(claimed);
        }
      } catch {
        // Keep waiting until timeout or next wake
      }
    };

    const onAbort = () => finish(null);

    timer = setTimeout(() => finish(null), clampedWaitMs);
    printWakeupBus.on('wake', onWake);
    if (abortSignal) {
      if (abortSignal.aborted) {
        finish(null);
        return;
      }
      abortSignal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

export async function dispatchTestPrintJob(station: 'BAR' | 'KITCHEN'): Promise<TestAckResult> {
  const cfg = await getActivePrinterConfig();

  if (cfg.mode === 'CASHIER_ONLY') {
    return {
      success: false,
      message: 'Mode printer saat ini CASHIER_ONLY. Pilih mode RELAY_AGENT, WEBHOOK, atau DIRECT_TCP terlebih dahulu.',
    };
  }

  const targetIp = station === 'BAR' ? cfg.barPrinterIp : cfg.kitchenPrinterIp;
  const targetPort = station === 'BAR' ? cfg.barPrinterPort : cfg.kitchenPrinterPort;
  const docType: PrintDocType = station === 'BAR' ? 'CHECKER_BAR' : 'CHECKER_KITCHEN';

  const testJobData: PrintJobData = {
    orderId: 'TEST',
    orderNumber: `TEST-${station}-${new Date().toTimeString().slice(0, 5).replace(':', '')}`,
    tableNumber: 'UJI KONEKSI',
    orderType: cfg.mode,
    docType,
    items: [
      {
        name: station === 'BAR' ? 'Tes Printer WiFi/BT Bar' : 'Tes Printer WiFi/BT Dapur',
        quantity: 1,
        notes: `Target ${targetIp}:${targetPort}`,
      },
    ],
    specialNotes: 'Jika struk ini tercetak, koneksi VPS <-> Printer berhasil!',
  };

  const payloadBuf = formatEscPosChecker(testJobData, cfg.storeName);
  const plainText = formatPlainTextChecker(testJobData, cfg.storeName);

  if (cfg.mode === 'DIRECT_TCP') {
    return sendTransientTcpTest(targetIp, targetPort, payloadBuf);
  }

  const testJobId = `test-${crypto.randomUUID()}`;
  const dispatchPayload: DispatchedPrintPayload = {
    jobId: testJobId,
    docType,
    station,
    targetIp,
    targetPort,
    payloadBase64: payloadBuf.toString('base64'),
    plainText,
    isTest: true,
    createdAt: new Date().toISOString(),
  };

  if (cfg.mode === 'WEBHOOK') {
    return dispatchWebhookPrint(cfg.webhookUrl, cfg.agentToken, dispatchPayload, false);
  }

  // RELAY_AGENT
  const availability = hasAgentForStation(station);
  if (!availability.anyOnline) {
    return {
      success: false,
      message: `Print Bridge (ESP32 / Termux Agent) untuk stasion ${station} belum terhubung. Jalankan bridge lalu tunggu status Online.`,
    };
  }

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      transientTestJobs.delete(testJobId);
      testAckWaiters.delete(testJobId);
      resolve({
        success: false,
        message: `Tiket tes dikirim ke Print Bridge, tetapi tidak ada konfirmasi balik dalam 7 detik.`,
      });
    }, 7000);

    testAckWaiters.set(testJobId, (res) => {
      clearTimeout(timer);
      transientTestJobs.delete(testJobId);
      resolve(res);
    });

    if (availability.httpOnline) {
      transientTestJobs.set(testJobId, {
        ...dispatchPayload,
        expiresAtMs: Date.now() + 20000,
      });
      printWakeupBus.emit('wake', station);
    } else if (availability.socketOnline) {
      dispatchToSocketAgents(dispatchPayload);
    }
  });
}

export function initializePrintAckSubscription() {
  registerPrintAckHandler(acknowledgePrintJob);
}
