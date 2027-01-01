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
export type CashierConnectionMode = 'RAWBT' | 'WIFI_BRIDGE' | 'USB_BROWSER';
export type PrintStationFilter = 'ALL' | 'BAR' | 'KITCHEN' | 'CASHIER';
export type PrintDocType =
  | 'CHECKER_BAR'
  | 'CHECKER_KITCHEN'
  | 'VOID_BAR'
  | 'VOID_KITCHEN'
  | 'RECEIPT_CASHIER'
  | 'CASH_DRAWER';

export interface CustomerReceiptPrintData {
  orderNumber: string;
  queueNumber?: number | null;
  orderType: string;
  tableNumber?: string | null;
  cashierName?: string;
  customerName?: string | null;
  createdAt?: string;
  items: Array<{
    productName: string;
    quantity: number;
    subtotal: number;
    notes?: string | null;
  }>;
  subtotal: number;
  discountAmount: number;
  referralCodeUsed?: string | null;
  claimedDownPayment: number;
  taxRate?: number;
  taxAmount?: number;
  serviceChargeRate?: number;
  serviceChargeAmount?: number;
  roundingAmount?: number;
  totalAmount: number;
  paymentMethod: string;
  cashReceived?: number | null;
  cashChange?: number | null;
  payments?: Array<{
    method: string;
    amountPaid?: number;
    amount?: number;
    cashChange?: number | null;
  }>;
  notes?: string | null;
}

export interface PrintJobData {
  orderId: string | null;
  heldOrderId?: string | null;
  orderNumber: string;
  queueNumber?: number | null;
  orderCreatedAt?: string | null;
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
  tagline: string;
  address: string;
  phone: string;
  receiptFooter: string;
  wifiSsid: string;
  wifiPassword: string;
  instagram: string;
  paperSize: '58mm' | '80mm';
  mode: PrinterDispatchMode;
  cashierConnectionMode: CashierConnectionMode;
  autoPrintReceipt: boolean;
  autoPrintBar: boolean;
  autoPrintKitchen: boolean;
  openCashDrawerOnCash: boolean;
  cashierPrinterIp: string;
  cashierPrinterPort: number;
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
  station: 'BAR' | 'KITCHEN' | 'CASHIER';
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

export interface LocalPrinterStatus {
  station: 'BAR' | 'KITCHEN' | 'CASHIER';
  online: boolean;
  transport: string;
  message: string | null;
  checkedAt: string;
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
const localPrinterStatuses = new Map<'BAR' | 'KITCHEN' | 'CASHIER', LocalPrinterStatus>();

function formatWibTime(value?: string | null): string {
  const date = value ? new Date(value) : new Date();
  return date.toLocaleTimeString('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function formatQueueNumber(value?: number | null): string | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? String(Math.trunc(n)).padStart(3, '0') : null;
}

function sanitizeEscPosText(input: string): string {
  return (input || '')
    .replace(/[—–−]/g, '-')
    .replace(/[•·]/g, '*')
    .replace(/[^\x20-\x7E\n\r\t]/g, '');
}

export function resolveStationFromDocType(docType: string): 'BAR' | 'KITCHEN' | 'CASHIER' {
  if (docType === 'RECEIPT_CASHIER' || docType === 'CASH_DRAWER') return 'CASHIER';
  return docType.includes('KITCHEN') ? 'KITCHEN' : 'BAR';
}

function getThermalWidth(paperSize?: '58mm' | '80mm'): number {
  return paperSize === '58mm' ? 32 : 48;
}

function formatRupiahThermal(val: number): string {
  return `Rp ${Math.round(Number(val) || 0).toLocaleString('id-ID')}`;
}

function formatThermalRow(left: string, right: string, width: number): string {
  const l = sanitizeEscPosText(left);
  const r = sanitizeEscPosText(right);
  if (l.length + r.length + 1 <= width) {
    return `${l}${' '.repeat(width - l.length - r.length)}${r}\n`;
  }
  const truncatedLeft = l.slice(0, Math.max(1, width - r.length - 1));
  return `${truncatedLeft} ${r}\n`;
}

export function buildOpenCashDrawerBuffer(): Buffer {
  // ESC @ (init) + ESC p 0 25 250 (RJ11 Pin 2 solenoid kick for VSC TM-80UW)
  return Buffer.from('\x1B@\x1Bp\x00\x19\xFA', 'binary');
}

export async function getActivePrinterConfig(): Promise<ActivePrinterConfig> {
  const envCashierIp = (process.env.PRINTER_CASHIER_IP || '192.168.1.199').trim();
  const envCashierPort = parseInt(process.env.PRINTER_CASHIER_PORT || '9100', 10) || 9100;
  const envBarIp = (process.env.PRINTER_BAR_IP || '192.168.1.200').trim();
  const envBarPort = parseInt(process.env.PRINTER_BAR_PORT || '9100', 10) || 9100;
  const envKitchenIp = (process.env.PRINTER_KITCHEN_IP || '192.168.1.201').trim();
  const envKitchenPort = parseInt(process.env.PRINTER_KITCHEN_PORT || '9100', 10) || 9100;
  const envToken = (process.env.PRINT_AGENT_TOKEN || '').trim();

  try {
    const res = await pool.query(`
      SELECT store_name, tagline, address, phone, receipt_footer, wifi_ssid, wifi_password, instagram,
             paper_size, printer_dispatch_mode, cashier_connection_mode,
             auto_print_receipt, auto_print_bar, auto_print_kitchen, open_cash_drawer_on_cash,
             cashier_printer_ip, cashier_printer_port,
             bar_printer_ip, bar_printer_port, kitchen_printer_ip, kitchen_printer_port,
             print_webhook_url, print_agent_token
      FROM store_settings
      LIMIT 1
    `);

    if (res.rows.length === 0) {
      return {
        storeName: 'RUANG TEMU',
        tagline: 'Coffee, Eatery, Community',
        address: '',
        phone: '',
        receiptFooter: 'Terima kasih atas kunjungan Anda!',
        wifiSsid: '',
        wifiPassword: '',
        instagram: '',
        paperSize: '80mm',
        mode: 'RELAY_AGENT',
        cashierConnectionMode: 'RAWBT',
        autoPrintReceipt: true,
        autoPrintBar: true,
        autoPrintKitchen: true,
        openCashDrawerOnCash: true,
        cashierPrinterIp: envCashierIp,
        cashierPrinterPort: envCashierPort,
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
    const cashierMode = (['RAWBT', 'WIFI_BRIDGE', 'USB_BROWSER'].includes(r.cashier_connection_mode)
      ? r.cashier_connection_mode
      : 'RAWBT') as CashierConnectionMode;

    return {
      storeName: r.store_name || 'RUANG TEMU',
      tagline: r.tagline || '',
      address: r.address || '',
      phone: r.phone || '',
      receiptFooter: r.receipt_footer || 'Terima kasih atas kunjungan Anda!',
      wifiSsid: r.wifi_ssid || '',
      wifiPassword: r.wifi_password || '',
      instagram: r.instagram || '',
      paperSize: r.paper_size === '58mm' ? '58mm' : '80mm',
      mode,
      cashierConnectionMode: cashierMode,
      autoPrintReceipt: r.auto_print_receipt !== false,
      autoPrintBar: r.auto_print_bar !== false,
      autoPrintKitchen: r.auto_print_kitchen !== false,
      openCashDrawerOnCash: r.open_cash_drawer_on_cash !== false,
      cashierPrinterIp: (r.cashier_printer_ip || envCashierIp).trim(),
      cashierPrinterPort: Number(r.cashier_printer_port) || envCashierPort,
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
      tagline: 'Coffee, Eatery, Community',
      address: '',
      phone: '',
      receiptFooter: 'Terima kasih atas kunjungan Anda!',
      wifiSsid: '',
      wifiPassword: '',
      instagram: '',
      paperSize: '80mm',
      mode: 'RELAY_AGENT',
      cashierConnectionMode: 'RAWBT',
      autoPrintReceipt: true,
      autoPrintBar: true,
      autoPrintKitchen: true,
      openCashDrawerOnCash: true,
      cashierPrinterIp: envCashierIp,
      cashierPrinterPort: envCashierPort,
      barPrinterIp: envBarIp,
      barPrinterPort: envBarPort,
      kitchenPrinterIp: envKitchenIp,
      kitchenPrinterPort: envKitchenPort,
      webhookUrl: null,
      agentToken: envToken,
    };
  }
}

export function formatPlainTextChecker(
  job: PrintJobData,
  storeName = 'RUANG TEMU',
  paperSize: '58mm' | '80mm' = '80mm'
): string {
  const width = getThermalWidth(paperSize);
  const dash = '-'.repeat(width);
  const eq = '='.repeat(width);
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
  lines.push(dash);
  const queueNumber = formatQueueNumber(job.queueNumber);
  if (queueNumber) lines.push(`NO. URUT    : ${queueNumber}`);
  lines.push(`No. Pesanan : ${job.orderNumber}`);
  lines.push(`Waktu       : ${formatWibTime(job.orderCreatedAt)} WIB`);
  lines.push(`Tipe / Meja : ${job.orderType} / ${job.tableNumber}`);
  if (job.customerName) {
    lines.push(`Pelanggan   : ${job.customerName}`);
  }
  lines.push(dash);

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
    lines.push(dash);
    lines.push(`Catatan Pesanan: ${job.specialNotes}`);
  }
  lines.push(eq);
  return sanitizeEscPosText(lines.join('\n'));
}

export function formatEscPosChecker(
  job: PrintJobData,
  storeName = 'RUANG TEMU',
  paperSize: '58mm' | '80mm' = '80mm'
): Buffer {
  const ESC = '\x1B';
  const GS = '\x1D';
  const width = getThermalWidth(paperSize);
  const dash = '-'.repeat(width);
  const eq = '='.repeat(width);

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

  text += `${dash}\n`;
  text += `${ESC}a\x00`;
  text += `${ESC}!\x00`;
  const queueNumber = formatQueueNumber(job.queueNumber);
  if (queueNumber) {
    text += `${ESC}!\x18NO. URUT    : ${queueNumber}\n${ESC}!\x00`;
  }
  text += `No. Pesanan : ${sanitizeEscPosText(job.orderNumber)}\n`;
  text += `Waktu       : ${sanitizeEscPosText(formatWibTime(job.orderCreatedAt))} WIB\n`;
  text += `Tipe / Meja : ${sanitizeEscPosText(job.orderType)} / ${sanitizeEscPosText(job.tableNumber)}\n`;
  if (job.customerName) {
    text += `Pelanggan   : ${sanitizeEscPosText(job.customerName)}\n`;
  }
  text += `${dash}\n`;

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
    text += `${dash}\n`;
    text += `Catatan Pesanan: ${sanitizeEscPosText(job.specialNotes)}\n`;
  }

  text += `${eq}\n\n\n\n`;
  text += `${GS}V\x42\x00`;

  return Buffer.from(text, 'binary');
}

export function formatEscPosCustomerReceipt(
  data: CustomerReceiptPrintData,
  cfg: ActivePrinterConfig,
  openCashDrawer = false,
  copies = 2
): { buffer: Buffer; plainText: string } {
  const ESC = '\x1B';
  const GS = '\x1D';
  const width = getThermalWidth(cfg.paperSize);
  const dash = '-'.repeat(width) + '\n';
  const eq = '='.repeat(width) + '\n';

  let out = `${ESC}@${ESC}a\x01`;
  out += `${ESC}!\x18${sanitizeEscPosText((cfg.storeName || 'RUANG TEMU').toUpperCase())}\n`;
  out += `${ESC}!\x00`;
  if (cfg.tagline) out += `${sanitizeEscPosText(cfg.tagline)}\n`;
  if (cfg.address) out += `${sanitizeEscPosText(cfg.address)}\n`;
  if (cfg.phone) out += `Telp: ${sanitizeEscPosText(cfg.phone)}\n`;
  out += dash;

  out += `${ESC}a\x00`;
  const tgl = new Date(data.createdAt || Date.now()).toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const receiptQueueNumber = formatQueueNumber(data.queueNumber);
  if (receiptQueueNumber) out += `No. Urut: ${receiptQueueNumber}\n`;
  out += `No   : ${sanitizeEscPosText(data.orderNumber)}\n`;
  out += `Tgl  : ${sanitizeEscPosText(tgl)}\n`;
  out += `Kasir: ${sanitizeEscPosText(data.cashierName || 'Kasir')}\n`;
  out += `Tipe : ${data.orderType === 'DINE_IN' ? 'Dine In' : 'Takeaway'}${
    data.tableNumber ? ` | Meja: ${sanitizeEscPosText(data.tableNumber)}` : ''
  }\n`;
  if (data.customerName) {
    out += `Tamu : ${sanitizeEscPosText(data.customerName)}\n`;
  }
  out += dash;

  for (const item of data.items) {
    out += formatThermalRow(`${item.quantity}x ${item.productName}`, formatRupiahThermal(item.subtotal), width);
    if (item.notes) {
      out += `  * ${sanitizeEscPosText(item.notes)}\n`;
    }
  }
  out += dash;

  out += formatThermalRow('Subtotal', formatRupiahThermal(data.subtotal), width);
  if (Number(data.discountAmount || 0) > 0) {
    const discLabel = data.referralCodeUsed ? `Diskon Referal (${data.referralCodeUsed})` : 'Diskon';
    out += formatThermalRow(discLabel, `-${formatRupiahThermal(data.discountAmount)}`, width);
  }
  if (Number(data.serviceChargeAmount || 0) > 0) {
    out += formatThermalRow(
      `Servis (${Number(data.serviceChargeRate || 0)}%)`,
      formatRupiahThermal(Number(data.serviceChargeAmount)),
      width
    );
  }
  if (Number(data.taxAmount || 0) > 0) {
    out += formatThermalRow(
      `PB1 (${Number(data.taxRate || 0)}%)`,
      formatRupiahThermal(Number(data.taxAmount)),
      width
    );
  }
  if (Number(data.claimedDownPayment || 0) > 0) {
    out += formatThermalRow('Potongan DP', `-${formatRupiahThermal(data.claimedDownPayment)}`, width);
  }
  if (Number(data.roundingAmount || 0) !== 0) {
    const rAmt = Number(data.roundingAmount);
    out += formatThermalRow('Pembulatan', `${rAmt > 0 ? '+' : '-'}${formatRupiahThermal(Math.abs(rAmt))}`, width);
  }

  out += eq;
  out += `${ESC}E\x01`;
  out += formatThermalRow('TOTAL', formatRupiahThermal(data.totalAmount), width);
  out += `${ESC}E\x00`;

  if (data.payments && data.payments.length > 0) {
    for (const p of data.payments) {
      const leg = Number(p.amountPaid ?? p.amount ?? 0);
      out += formatThermalRow(`Bayar (${p.method})`, formatRupiahThermal(leg), width);
      if (p.cashChange && Number(p.cashChange) > 0) {
        out += formatThermalRow('Kembalian', formatRupiahThermal(Number(p.cashChange)), width);
      }
    }
  } else {
    out += formatThermalRow(
      `Bayar (${data.paymentMethod})`,
      formatRupiahThermal(data.cashReceived || data.totalAmount),
      width
    );
    if (data.cashChange !== undefined && data.cashChange !== null) {
      out += formatThermalRow('Kembalian', formatRupiahThermal(data.cashChange), width);
    }
  }

  out += dash;
  if (data.notes) {
    out += `Catatan: ${sanitizeEscPosText(data.notes)}\n`;
    out += dash;
  }

  out += `${ESC}a\x01`;
  out += `${sanitizeEscPosText(cfg.receiptFooter || 'Terima kasih atas kunjungan Anda!')}\n`;
  if (cfg.wifiSsid) {
    out += `WiFi: ${sanitizeEscPosText(cfg.wifiSsid)}${
      cfg.wifiPassword ? ` / ${sanitizeEscPosText(cfg.wifiPassword)}` : ''
    }\n`;
  }
  if (cfg.instagram) {
    out += `IG: ${sanitizeEscPosText(cfg.instagram)}\n`;
  }

  const safeCopies = Math.max(1, Math.min(3, Math.floor(Number(copies) || 2)));
  const oneReceipt = `${out}\n\n\n\n${GS}V\x42\x00`;
  out = oneReceipt.repeat(safeCopies);
  if (openCashDrawer) {
    out += `${ESC}p\x00\x19\xFA`;
  }

  const buffer = Buffer.from(out, 'binary');
  const plainText = sanitizeEscPosText(out);
  return { buffer, plainText };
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
    localPrinterStatuses: Array.from(localPrinterStatuses.values()),
  };
}

export function recordLocalPrinterStatus(
  station: 'BAR' | 'KITCHEN' | 'CASHIER',
  online: boolean,
  transport: string,
  message?: string | null
) {
  localPrinterStatuses.set(station, {
    station,
    online,
    transport: transport.trim().slice(0, 40) || 'APK',
    message: message?.trim().slice(0, 240) || null,
    checkedAt: new Date().toISOString(),
  });
}

function hasAgentForStation(station: 'BAR' | 'KITCHEN' | 'CASHIER'): { anyOnline: boolean; socketOnline: boolean; httpOnline: boolean } {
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
      emitToClients('printer:offline', { jobId: payload.jobId, station: payload.station, ip: payload.targetIp, port: payload.targetPort, errorMessage: errMsg });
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
      emitToClients('printer:offline', { jobId: payload.jobId, station: payload.station, ip: payload.targetIp, port: payload.targetPort, errorMessage: errMsg });
    }
    return { success: false, message: errMsg };
  }
}

export function dispatchSocketPrint(
  jobId: string,
  station: 'BAR' | 'KITCHEN' | 'CASHIER',
  ip: string,
  port: number,
  payload: Buffer
) {
  const client = new net.Socket();
  client.setTimeout(3500);

  let settled = false;

  const markFailed = async (errorMessage: string) => {
    if (settled) return;
    settled = true;
    client.destroy();
    console.error(`[Printer Warning] Unable to reach printer at ${ip}:${port} (${errorMessage}). Stored in queue.`);
    await pool.query(
      `UPDATE print_queue
       SET status = 'FAILED', retry_count = retry_count + 1, error_message = $1, claimed_at = NULL, updated_at = NOW()
       WHERE id = $2`,
      [errorMessage, jobId]
    ).catch(() => {});

    emitToClients('printer:offline', {
      jobId,
      station,
      ip,
      port,
      errorMessage,
    });
  };

  client.connect(port, ip, () => {
    client.write(payload, (error) => {
      if (error) {
        void markFailed(error.message);
        return;
      }
      if (settled) return;
      settled = true;
      client.end();
      void pool.query(
        `UPDATE print_queue SET status = 'SENT', error_message = NULL, claimed_at = NULL, updated_at = NOW() WHERE id = $1`,
        [jobId]
      ).catch(() => {});
    });
  });

  client.on('error', (err) => {
    void markFailed(err.message);
  });

  client.on('timeout', () => {
    void markFailed('Printer connection timed out');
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
    if (payload.station) {
      recordLocalPrinterStatus(
        payload.station,
        Boolean(success),
        'APK_AGENT',
        success ? null : (errorMessage || 'Agent gagal mencetak tiket uji coba.')
      );
    }
    const waiter = testAckWaiters.get(jobId);
    if (waiter) {
      testAckWaiters.delete(jobId);
      waiter({
        success: Boolean(success),
        message: success
          ? 'Agent Printer berhasil mencetak tiket uji coba ke printer!'
          : errorMessage || 'Agent Printer gagal mencetak ke printer tujuan.',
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
    const errText = errorMessage || 'Gagal mencetak melalui Agent Printer.';
    const updated = await pool.query(
      `UPDATE print_queue
       SET status = 'FAILED', retry_count = retry_count + 1, error_message = $1, claimed_at = NULL, updated_at = NOW()
       WHERE id = $2
      RETURNING target_ip, target_port, doc_type`,
      [errText, jobId]
    );
    const row = updated.rows[0];
    emitToClients('printer:offline', {
      jobId,
      station: row?.doc_type ? resolveStationFromDocType(row.doc_type) : payload.station,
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
    dispatchSocketPrint(jobId, station, targetIp, targetPort, payloadBuffer);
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
    const errMsg = `Agent Printer (APK / ESP32) untuk stasion ${station} sedang offline. Job ditahan sampai agent terhubung.`;
    await pool.query(
      `UPDATE print_queue
       SET status = 'PENDING', error_message = $1, claimed_at = NULL, claimed_by = NULL, updated_at = NOW()
       WHERE id = $2`,
      [errMsg, jobId]
    );
    emitToClients('printer:offline', { jobId, station, ip: targetIp, port: targetPort, errorMessage: errMsg });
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

  const payload = formatEscPosChecker(jobData, config.storeName, config.paperSize);
  const plainText = formatPlainTextChecker(jobData, config.storeName, config.paperSize);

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

export async function queueAndSendCashierBuffer(
  orderId: string | null,
  orderNumber: string | null,
  docType: 'RECEIPT_CASHIER' | 'CASH_DRAWER',
  payloadBuffer: Buffer,
  plainText: string,
  cfg?: ActivePrinterConfig
): Promise<void> {
  const config = cfg || (await getActivePrinterConfig());
  if (config.mode === 'CASHIER_ONLY') {
    return;
  }

  const insertRes = await pool.query(
    `INSERT INTO print_queue (order_id, held_order_id, reference_number, doc_type, target_ip, target_port, payload_escpos, status)
     VALUES ($1, NULL, $2, $3, $4, $5, $6, 'PENDING')
     RETURNING id`,
    [
      orderId || null,
      orderNumber || null,
      docType,
      config.cashierPrinterIp,
      config.cashierPrinterPort,
      payloadBuffer,
    ]
  );

  const jobId = insertRes.rows[0].id;
  await dispatchJobByActiveMode(
    jobId,
    docType,
    config.cashierPrinterIp,
    config.cashierPrinterPort,
    payloadBuffer,
    plainText,
    config
  );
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
        -- Keep the lease longer than the native/Termux ACK retry window so a
        -- slow ACK cannot make a second agent print the same ticket.
        AND (claimed_at IS NULL OR claimed_at < NOW() - INTERVAL '45 seconds')
        AND (
          $1 = 'ALL'
          OR ($1 = 'BAR' AND doc_type IN ('CHECKER_BAR', 'VOID_BAR'))
          OR ($1 = 'KITCHEN' AND doc_type IN ('CHECKER_KITCHEN', 'VOID_KITCHEN'))
          OR ($1 = 'CASHIER' AND doc_type IN ('RECEIPT_CASHIER', 'CASH_DRAWER'))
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

async function sendEscPosViaActiveDispatch(
  station: 'BAR' | 'KITCHEN' | 'CASHIER',
  docType: PrintDocType,
  targetIp: string,
  targetPort: number,
  payloadBuf: Buffer,
  plainText: string,
  cfg: ActivePrinterConfig
): Promise<TestAckResult> {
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

  const availability = hasAgentForStation(station);
  if (!availability.anyOnline) {
    return {
      success: false,
      message: `Agent Printer (APK / ESP32) untuk stasion ${station} belum terhubung. Aktifkan agent lalu tunggu status Online.`,
    };
  }

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      transientTestJobs.delete(testJobId);
      testAckWaiters.delete(testJobId);
      resolve({
        success: false,
        message: `Perintah dikirim ke Agent Printer, tetapi tidak ada konfirmasi balik dalam 7 detik.`,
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

export async function dispatchOpenCashDrawerJob(): Promise<TestAckResult & { rawEscPosBase64?: string }> {
  const cfg = await getActivePrinterConfig();
  const drawerBuf = buildOpenCashDrawerBuffer();
  const rawEscPosBase64 = drawerBuf.toString('base64');

  if (cfg.mode === 'CASHIER_ONLY' || cfg.cashierConnectionMode !== 'WIFI_BRIDGE') {
    return {
      success: true,
      message: 'Perintah buka laci RJ11 (ESC/POS) siap dikirim via RawBT.',
      rawEscPosBase64,
    };
  }

  const res = await sendEscPosViaActiveDispatch(
    'CASHIER',
    'CASH_DRAWER',
    cfg.cashierPrinterIp,
    cfg.cashierPrinterPort,
    drawerBuf,
    '[OPEN CASH DRAWER RJ11]',
    cfg
  );
  return { ...res, rawEscPosBase64 };
}

export async function dispatchTestPrintJob(station: 'BAR' | 'KITCHEN' | 'CASHIER' | 'DRAWER'): Promise<TestAckResult> {
  const cfg = await getActivePrinterConfig();

  if (cfg.mode === 'CASHIER_ONLY') {
    return {
      success: false,
      message: 'Mode printer saat ini CASHIER_ONLY. Pilih mode Agent Printer atau TCP langsung terlebih dahulu.',
    };
  }

  if (station === 'DRAWER') {
    return sendEscPosViaActiveDispatch(
      'CASHIER',
      'CASH_DRAWER',
      cfg.cashierPrinterIp,
      cfg.cashierPrinterPort,
      buildOpenCashDrawerBuffer(),
      '[TES BUKA LACI KASIR RJ11]',
      cfg
    );
  }

  if (station === 'CASHIER') {
    const sampleReceipt = formatEscPosCustomerReceipt(
      {
        orderNumber: `TEST-KASIR-${new Date().toTimeString().slice(0, 5).replace(':', '')}`,
        orderType: 'DINE_IN',
        tableNumber: 'UJI VSC TM-80UW',
        cashierName: 'Owner / Kasir',
        items: [{ productName: 'Es Kopi Susu Gula Aren', quantity: 1, subtotal: 22000 }],
        subtotal: 22000,
        discountAmount: 0,
        claimedDownPayment: 0,
        totalAmount: 22000,
        paymentMethod: 'CASH',
        cashReceived: 50000,
        cashChange: 28000,
        notes: `Kertas ${cfg.paperSize} | RJ11 & Auto Cutter Siap`,
      },
      cfg,
      false,
      1
    );

    return sendEscPosViaActiveDispatch(
      'CASHIER',
      'RECEIPT_CASHIER',
      cfg.cashierPrinterIp,
      cfg.cashierPrinterPort,
      sampleReceipt.buffer,
      sampleReceipt.plainText,
      cfg
    );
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
        name: station === 'BAR' ? 'Tes Printer Bar (VSC TM-80UW)' : 'Tes Printer Dapur (VSC TM-80UW)',
        quantity: 1,
        notes: `Target ${targetIp}:${targetPort} (${cfg.paperSize})`,
      },
    ],
    specialNotes: 'Jika struk ini tercetak dan terpotong rapi, koneksi berhasil!',
  };

  const payloadBuf = formatEscPosChecker(testJobData, cfg.storeName, cfg.paperSize);
  const plainText = formatPlainTextChecker(testJobData, cfg.storeName, cfg.paperSize);

  return sendEscPosViaActiveDispatch(station, docType, targetIp, targetPort, payloadBuf, plainText, cfg);
}

export function initializePrintAckSubscription() {
  registerPrintAckHandler(acknowledgePrintJob);
}
