import { StoreSettings } from '@/types';
import { formatDateTime, rupiah } from '@/lib/utils';

const ESC = '\x1B';
const GS = '\x1D';

export interface PrintableOrderItem {
  productName: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  printTarget?: string;
  notes?: string | null;
}

export interface PrintableOrderData {
  orderId?: string;
  orderNumber: string;
  orderType: string;
  tableNumber?: string | null;
  cashierName?: string;
  customerName?: string;
  createdAt?: string;
  items: PrintableOrderItem[];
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
    cashReceived?: number | null;
    cashChange?: number | null;
    referenceNumber?: string | null;
  }>;
  isOffline?: boolean;
  notes?: string | null;
  ticketSubtitle?: string;
}

function cleanThermalText(input: string | null | undefined): string {
  return String(input || '')
    .replace(/[—–−]/g, '-')
    .replace(/[•·]/g, '*')
    .replace(/[^\x20-\x7E\n]/g, '');
}

function lineWidth(paperSize?: '58mm' | '80mm'): number {
  return paperSize === '58mm' ? 32 : 48;
}

function dashLine(width: number, ch = '-'): string {
  return `${ch.repeat(width)}\n`;
}

function formatRow(left: string, right: string, width: number): string {
  const l = cleanThermalText(left);
  const r = cleanThermalText(right);
  if (l.length + r.length + 1 <= width) {
    return `${l}${' '.repeat(width - l.length - r.length)}${r}\n`;
  }
  const truncatedLeft = l.slice(0, Math.max(1, width - r.length - 1));
  return `${truncatedLeft} ${r}\n`;
}

export function toBase64Bytes(rawBinary: string): string {
  const bytes = new Uint8Array(rawBinary.length);
  for (let i = 0; i < rawBinary.length; i++) {
    bytes[i] = rawBinary.charCodeAt(i) & 0xff;
  }
  let binaryStr = '';
  for (let i = 0; i < bytes.length; i++) {
    binaryStr += String.fromCharCode(bytes[i]);
  }
  return btoa(binaryStr);
}

export function getApkCashierPrinterConfig(): { ip: string; port: number } | null {
  if (typeof window === 'undefined') return null;
  try {
    const gw = (window as any).AndroidGateway;
    if (!gw || typeof gw.getCashierPrinterIp !== 'function') return null;
    const ip = String(gw.getCashierPrinterIp() || '').trim();
    if (!ip) return null;
    const port = typeof gw.getCashierPrinterPort === 'function' ? Number(gw.getCashierPrinterPort()) || 9100 : 9100;
    return { ip, port };
  } catch {
    return null;
  }
}

export function hasApkCashierBluetoothPrinter(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const gw = (window as any).AndroidGateway;
    if (!gw || typeof gw.getCashierBluetoothPrinter !== 'function') return false;
    const config = JSON.parse(String(gw.getCashierBluetoothPrinter() || '{}'));
    return Boolean(String(config.address || '').trim());
  } catch {
    return false;
  }
}

export function printEscPosViaApkBluetooth(rawEscPosString: string): Promise<{ success: boolean; error?: string }> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve({ success: false, error: 'Bluetooth hanya tersedia di aplikasi Android APK.' });
      return;
    }
    const gw = (window as any).AndroidGateway;
    if (!gw || typeof gw.printBluetoothBase64 !== 'function') {
      resolve({ success: false, error: 'Dukungan Bluetooth native belum tersedia di APK ini.' });
      return;
    }
    const requestId = `bt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const base64 = toBase64Bytes(rawEscPosString);
    let done = false;
    const cleanup = () => window.removeEventListener('ruang-temu:apk-print-result', handleResult);
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      cleanup();
      resolve({ success: false, error: 'Timeout menghubungi printer Bluetooth kasir.' });
    }, 9000);
    const handleResult = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail || detail.requestId !== requestId || done) return;
      done = true;
      clearTimeout(timer);
      cleanup();
      resolve({ success: Boolean(detail.success), error: detail.error || undefined });
    };
    window.addEventListener('ruang-temu:apk-print-result', handleResult);
    try {
      gw.printBluetoothBase64(base64, requestId);
    } catch (err: any) {
      done = true;
      clearTimeout(timer);
      cleanup();
      resolve({ success: false, error: err?.message || 'Gagal memanggil Bluetooth printer APK.' });
    }
  });
}

export function printEscPosViaApkTcp(
  host: string,
  port: number,
  rawEscPosString: string
): Promise<{ success: boolean; error?: string }> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve({ success: false, error: 'Browser tidak mendukung socket lokal.' });
      return;
    }
    const gw = (window as any).AndroidGateway;
    if (!gw || typeof gw.printTcpBase64 !== 'function') {
      resolve({ success: false, error: 'Fitur TCP langsung hanya tersedia di aplikasi Android APK.' });
      return;
    }

    const cleanHost = (host || '').trim();
    const cleanPort = Number(port) > 0 ? Number(port) : 9100;
    if (!cleanHost) {
      resolve({ success: false, error: 'Alamat IP printer WiFi/LAN belum diatur.' });
      return;
    }

    const requestId = `prt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const base64 = toBase64Bytes(rawEscPosString);

    let done = false;
    const cleanup = () => {
      window.removeEventListener('ruang-temu:apk-print-result', handleResult);
    };

    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      cleanup();
      resolve({ success: false, error: `Timeout menghubungi printer ${cleanHost}:${cleanPort}` });
    }, 5500);

    const handleResult = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail || detail.requestId !== requestId || done) return;
      done = true;
      clearTimeout(timer);
      cleanup();
      resolve({
        success: Boolean(detail.success),
        error: detail.error || undefined,
      });
    };

    window.addEventListener('ruang-temu:apk-print-result', handleResult);
    try {
      gw.printTcpBase64(cleanHost, cleanPort, base64, requestId);
    } catch (err: any) {
      if (!done) {
        done = true;
        clearTimeout(timer);
        cleanup();
        resolve({ success: false, error: err?.message || 'Gagal memanggil jembatan cetak APK.' });
      }
    }
  });
}

export function triggerSystemPrint(): void {
  if (typeof window === 'undefined') return;
  try {
    const gw = (window as any).AndroidGateway;
    if (gw && typeof gw.printCurrentPage === 'function') {
      gw.printCurrentPage();
      return;
    }
  } catch {}
  window.print();
}

/**
 * Sends raw ESC/POS bytes to RawBT Android app via rawbt:base64 intent URI.
 * Returns false if running inside APK and RawBT app is confirmed not installed.
 */
export function sendToRawBt(rawEscPosString: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const gw = (window as any).AndroidGateway;
    if (gw && typeof gw.isRawBtInstalled === 'function' && !gw.isRawBtInstalled()) {
      return false;
    }
  } catch {}

  const base64 = toBase64Bytes(rawEscPosString);
  const link = document.createElement('a');
  link.href = `rawbt:base64,${base64}`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    document.body.removeChild(link);
  }, 300);
  return true;
}

/**
 * ESC/POS command to kick an RJ11 cash drawer connected to VSC TM-80UW.
 * ESC p 0 25 250 (Pin 2 pulse: 50ms ON, 500ms OFF)
 */
export function buildOpenCashDrawerEscPos(): string {
  return `${ESC}@${ESC}p\x00\x19\xFA`;
}

/**
 * Triggers RJ11 cash drawer kick via RawBT Android app.
 */
export function openCashDrawerViaRawBt(): void {
  sendToRawBt(buildOpenCashDrawerEscPos());
}

export function buildCustomerReceiptEscPos(
  orderData: PrintableOrderData,
  storeSettings?: Partial<StoreSettings> | null,
  options?: { openCashDrawer?: boolean; copies?: number }
): string {
  const width = lineWidth(storeSettings?.paper_size);
  let out = `${ESC}@${ESC}a\x01`;

  out += `${ESC}!\x18${cleanThermalText((storeSettings?.store_name || 'RUANG TEMU').toUpperCase())}\n`;
  out += `${ESC}!\x00`;
  if (storeSettings?.tagline) {
    out += `${cleanThermalText(storeSettings.tagline)}\n`;
  }
  if (storeSettings?.address) {
    out += `${cleanThermalText(storeSettings.address)}\n`;
  }
  if (storeSettings?.phone) {
    out += `Telp: ${cleanThermalText(storeSettings.phone)}\n`;
  }
  if (orderData.isOffline) {
    out += `[ STRUK TRANSAKSI OFFLINE ]\n`;
  }
  out += dashLine(width);

  out += `${ESC}a\x00`;
  out += `No   : ${cleanThermalText(orderData.orderNumber)}\n`;
  out += `Tgl  : ${cleanThermalText(formatDateTime(orderData.createdAt || new Date().toISOString()))}\n`;
  out += `Kasir: ${cleanThermalText(orderData.cashierName || 'Kasir')}\n`;
  out += `Tipe : ${orderData.orderType === 'DINE_IN' ? 'Dine In' : 'Takeaway'}${
    orderData.tableNumber ? ` | Meja: ${cleanThermalText(orderData.tableNumber)}` : ''
  }\n`;
  if (orderData.customerName) {
    out += `Tamu : ${cleanThermalText(orderData.customerName)}\n`;
  }
  out += dashLine(width);

  for (const item of orderData.items) {
    out += formatRow(`${item.quantity}x ${item.productName}`, rupiah(item.subtotal), width);
    if (item.notes) {
      out += `  * ${cleanThermalText(item.notes)}\n`;
    }
  }
  out += dashLine(width);

  out += formatRow('Subtotal', rupiah(orderData.subtotal), width);
  if (orderData.discountAmount > 0) {
    const discLabel = orderData.referralCodeUsed
      ? `Diskon Referal (${orderData.referralCodeUsed})`
      : 'Diskon';
    out += formatRow(discLabel, `-${rupiah(orderData.discountAmount)}`, width);
  }
  if (Number(orderData.serviceChargeAmount || 0) > 0) {
    out += formatRow(
      `Servis (${Number(orderData.serviceChargeRate ?? storeSettings?.service_charge_rate ?? 0)}%)`,
      rupiah(Number(orderData.serviceChargeAmount)),
      width
    );
  }
  if (Number(orderData.taxAmount || 0) > 0) {
    out += formatRow(
      `PB1 (${Number(orderData.taxRate ?? storeSettings?.tax_rate ?? 0)}%)`,
      rupiah(Number(orderData.taxAmount)),
      width
    );
  }
  if (orderData.claimedDownPayment > 0) {
    out += formatRow('Potongan DP', `-${rupiah(orderData.claimedDownPayment)}`, width);
  }
  if (Number(orderData.roundingAmount || 0) !== 0) {
    const rAmt = Number(orderData.roundingAmount);
    out += formatRow('Pembulatan', `${rAmt > 0 ? '+' : '-'}${rupiah(Math.abs(rAmt))}`, width);
  }

  out += dashLine(width, '=');
  out += `${ESC}E\x01`;
  out += formatRow('TOTAL', rupiah(orderData.totalAmount), width);
  out += `${ESC}E\x00`;

  if (orderData.payments && orderData.payments.length > 0) {
    for (const p of orderData.payments) {
      const leg = Number(p.amountPaid ?? p.amount ?? 0);
      out += formatRow(`Bayar (${p.method})`, rupiah(leg), width);
      if (p.cashChange && Number(p.cashChange) > 0) {
        out += formatRow('Kembalian', rupiah(Number(p.cashChange)), width);
      }
    }
  } else {
    out += formatRow(`Bayar (${orderData.paymentMethod})`, rupiah(orderData.cashReceived || orderData.totalAmount), width);
    if (orderData.cashChange !== undefined && orderData.cashChange !== null) {
      out += formatRow('Kembalian', rupiah(orderData.cashChange), width);
    }
  }

  out += dashLine(width);
  if (orderData.notes) {
    out += `Catatan: ${cleanThermalText(orderData.notes)}\n`;
    out += dashLine(width);
  }

  out += `${ESC}a\x01`;
  out += `${cleanThermalText(storeSettings?.receipt_footer || 'Terima kasih atas kunjungan Anda!')}\n`;
  if (storeSettings?.wifi_ssid) {
    out += `WiFi: ${cleanThermalText(storeSettings.wifi_ssid)}${
      storeSettings.wifi_password ? ` / ${cleanThermalText(storeSettings.wifi_password)}` : ''
    }\n`;
  }
  if (storeSettings?.instagram) {
    out += `IG: ${cleanThermalText(storeSettings.instagram)}\n`;
  }
  const copies = Math.max(1, Math.min(3, Math.floor(Number(options?.copies) || 2)));
  const oneReceipt = `${out}\n\n\n\n${GS}V\x42\x00`;
  out = oneReceipt.repeat(copies);
  if (options?.openCashDrawer) {
    out += `${ESC}p\x00\x19\xFA`;
  }
  return out;
}

export function buildCheckerEscPos(
  orderData: PrintableOrderData,
  station: 'BAR' | 'KITCHEN',
  paperSize?: '58mm' | '80mm'
): string {
  const width = lineWidth(paperSize);
  const items = orderData.items.filter(
    (i) => i.printTarget === (station === 'BAR' ? 'BAR_PRINTER' : 'KITCHEN_PRINTER')
  );

  let out = `${ESC}@${ESC}a\x01`;
  out += `${ESC}!\x18${station === 'BAR' ? 'CHECKER: BAR KOPI' : 'CHECKER: DAPUR MAKANAN'}\n`;
  out += `${ESC}!\x00`;
  if (orderData.ticketSubtitle) {
    out += `[ ${cleanThermalText(orderData.ticketSubtitle)} ]\n`;
  }
  if (orderData.isOffline) {
    out += `[ OFFLINE - TERSIMPAN LOKAL ]\n`;
  }
  out += `${orderData.tableNumber ? `MEJA: ${cleanThermalText(orderData.tableNumber)}` : 'TAKEAWAY'}\n`;
  if (orderData.customerName) {
    out += `Pelanggan: ${cleanThermalText(orderData.customerName)}\n`;
  }
  out += `${cleanThermalText(orderData.orderNumber)} * ${cleanThermalText(
    formatDateTime(orderData.createdAt || new Date().toISOString())
  )}\n`;
  out += dashLine(width, '=');
  out += `${ESC}a\x00`;

  for (const item of items) {
    out += `${ESC}!\x10[ ] ${item.quantity}x ${cleanThermalText(item.productName)}\n${ESC}!\x00`;
    if (item.notes) {
      out += `  Catatan: ${cleanThermalText(item.notes)}\n`;
    }
  }
  if (orderData.notes) {
    out += dashLine(width);
    out += `CATATAN: ${cleanThermalText(orderData.notes)}\n`;
  }
  out += `${dashLine(width, '=')}\n\n\n\n${GS}V\x42\x00`;
  return out;
}

export function buildTestTicketEscPos(
  station: 'CASHIER' | 'BAR' | 'KITCHEN',
  storeSettings?: Partial<StoreSettings> | null
): string {
  const paper = storeSettings?.paper_size || '80mm';
  const width = lineWidth(paper);
  let out = `${ESC}@${ESC}a\x01`;
  out += `${ESC}!\x18${cleanThermalText((storeSettings?.store_name || 'RUANG TEMU').toUpperCase())}\n`;
  out += `${ESC}!\x00`;
  out += `TES CETAK VSC TM-80UW (${station})\n`;
  out += dashLine(width);
  out += `${ESC}a\x00`;
  out += `Waktu  : ${cleanThermalText(formatDateTime(new Date().toISOString()))}\n`;
  out += `Kertas : ${paper} (${width} kolom/baris)\n`;
  out += formatRow('1x Es Kopi Susu Gula Aren', rupiah(22000), width);
  out += formatRow('1x Croissant Butter', rupiah(25000), width);
  out += dashLine(width, '=');
  out += `${ESC}a\x01Printer ${paper} Auto-Cutter Siap!\n\n\n\n${GS}V\x42\x00`;
  return out;
}
