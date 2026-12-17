/**
 * QRIS Dynamic Engine (EMVCo Tag-Length-Value + CRC16)
 * Mengubah QRIS Statis menjadi QRIS Dinamis bernominal tetap,
 * sekaligus mem-parsing notifikasi bank mitra / DANA dari HP kasir.
 */

export const DEFAULT_QRIS_STATIC =
  '00020101021126570011ID.DANA.WWW011893600915396426270802099642627080303UMI51440014ID.CO.QRIS.WWW0215ID10254224831030303UMI5204899953033605802ID5910Jashub pay6012Kab. Sampang6105692816304B22C';

export interface TlvTag {
  tag: string;
  val: string;
}

export function crc16(str: string): string {
  let crc = 0xffff;
  for (let c = 0; c < str.length; c++) {
    crc ^= str.charCodeAt(c) << 8;
    for (let i = 0; i < 8; i++) {
      if (crc & 0x8000) {
        crc = (crc << 1) ^ 0x1021;
      } else {
        crc = crc << 1;
      }
    }
  }
  return (crc & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

export function parseTLV(str: string): TlvTag[] {
  const tags: TlvTag[] = [];
  let i = 0;
  while (i < str.length) {
    if (i + 4 > str.length) break;
    const tag = str.substring(i, i + 2);
    const len = parseInt(str.substring(i + 2, i + 4), 10);
    if (isNaN(len) || len < 0) break;
    const val = str.substring(i + 4, i + 4 + len);
    tags.push({ tag, val });
    i += 4 + len;
  }
  return tags;
}

export function toDynamicQris(staticQris: string, amount: number): string {
  const cleanStatic = (staticQris || '').trim();
  if (!cleanStatic || !cleanStatic.startsWith('000201')) {
    throw new Error('Format QRIS statis tidak valid (harus diawali 000201).');
  }

  const tags = parseTLV(cleanStatic);
  if (!tags || tags.length === 0) {
    throw new Error('Gagal mem-parsing payload QRIS EMVCo.');
  }

  // 1. Tag 01 (Point of Initiation Method): '11' (Statis) -> '12' (Dinamis)
  const t01 = tags.find((t) => t.tag === '01');
  if (t01) {
    t01.val = '12';
  } else {
    tags.splice(1, 0, { tag: '01', val: '12' });
  }

  // 2. Tag 54 (Transaction Amount)
  const amtStr = String(Math.max(1, Math.round(Number(amount) || 0)));
  const t54 = tags.find((t) => t.tag === '54');
  if (t54) {
    t54.val = amtStr;
  } else {
    const idxTarget = tags.findIndex((t) => parseInt(t.tag, 10) >= 58);
    const newTag54: TlvTag = { tag: '54', val: amtStr };
    if (idxTarget !== -1) {
      tags.splice(idxTarget, 0, newTag54);
    } else {
      tags.push(newTag54);
    }
  }

  // 3. Rekonstruksi tanpa Tag 63 (CRC) lalu hitung CRC16 baru
  let raw = '';
  for (const t of tags) {
    if (t.tag === '63') continue;
    const lenStr = String(t.val.length).padStart(2, '0');
    raw += t.tag + lenStr + t.val;
  }
  raw += '6304';

  return raw + crc16(raw);
}

/**
 * Ekstrak nama merchant dari Tag 59 pada string QRIS statis untuk ditampilkan di UI.
 */
export function extractMerchantNameFromQris(staticQris: string): string {
  try {
    const tags = parseTLV((staticQris || '').trim());
    const t59 = tags.find((t) => t.tag === '59');
    return t59?.val?.trim() || 'Merchant QRIS';
  } catch {
    return 'Merchant QRIS';
  }
}

export interface ParsedNotificationResult {
  ignored: boolean;
  reason?: string;
  amount: number | null;
  appMatched: boolean;
}

const OUTGOING_KEYWORDS = [
  'berhasil dikirim',
  'mengirim uang',
  'kirim uang',
  'berhasil transfer ke',
  'kamu telah membayar',
  'kamu berhasil kirim',
  'tarik saldo',
  'kirim ke bank',
  'pembayaran kamu sebesar',
  'debit rekening',
  'uang keluar',
  'transaksi keluar',
  'you sent',
  'successfully sent',
  'debited',
];

const PROMO_KEYWORDS = [
  'cashback',
  'voucher',
  'promo',
  'hemat',
  'diskon',
  'ajak teman',
  'klaim',
];

/**
 * Mem-parsing notifikasi bank mitra / DANA dari HP kasir dengan filter anti-false-positive.
 */
export function parseBankNotification(opts: {
  appSource: string;
  rawText: string;
  explicitAmount?: unknown;
  allowedAppsCsv: string;
}): ParsedNotificationResult {
  const { appSource, rawText, explicitAmount, allowedAppsCsv } = opts;

  const allowedTokens = (allowedAppsCsv || '')
    .split(/[\n,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const combinedSource = `${appSource} ${rawText}`.toLowerCase();
  const appMatched =
    allowedTokens.length === 0 ||
    allowedTokens.some((token) => combinedSource.includes(token));

  if (!appMatched) {
    return {
      ignored: true,
      appMatched: false,
      amount: null,
      reason: `Sumber aplikasi (${appSource || 'tidak dikenal'}) bukan bank/merchant mitra terdaftar.`,
    };
  }

  const lowerRaw = rawText.toLowerCase();

  if (
    OUTGOING_KEYWORDS.some((kw) => lowerRaw.includes(kw)) ||
    (lowerRaw.includes('pembayaran ke ') && !lowerRaw.includes('diterima'))
  ) {
    return {
      ignored: true,
      appMatched: true,
      amount: null,
      reason: 'Notifikasi transaksi keluar (pengeluaran) diabaikan.',
    };
  }

  if (PROMO_KEYWORDS.some((kw) => lowerRaw.includes(kw))) {
    return {
      ignored: true,
      appMatched: true,
      amount: null,
      reason: 'Notifikasi promosi/marketing diabaikan.',
    };
  }

  let amount: number | null = null;
  if (explicitAmount !== undefined && explicitAmount !== null && explicitAmount !== '') {
    const cleanedExplicit = String(explicitAmount).replace(/[.,]00$/, '').replace(/[^\d]/g, '');
    const parsedAmt = parseInt(cleanedExplicit, 10);
    if (!isNaN(parsedAmt) && parsedAmt > 0) {
      amount = parsedAmt;
    }
  }

  if (!amount) {
    const match =
      rawText.match(/(?:sebesar|masuk|terima|menerima|bertambah|pembayaran|total|nominal|senilai|kredit|received|incoming|credit)(?:[\s\w]*?)\s*(?:Rp\.?|IDR)\s*([\d\.,]+)/i) ||
      rawText.match(/(?:Rp\.?|IDR)\s*([\d\.,]+)/i) ||
      rawText.match(/(?:sebesar|masuk|terima|menerima|bertambah|nominal|senilai|received)\s*([\d\.,]+)/i);

    if (match && match[1]) {
      let cleaned = match[1].replace(/[\.,\s]+$/, '');
      if (/\.00$/.test(cleaned) || /,00$/.test(cleaned)) {
        cleaned = cleaned.slice(0, -3);
      }
      const digits = cleaned.replace(/[^\d]/g, '');
      if (digits) {
        const parsed = parseInt(digits, 10);
        if (!isNaN(parsed) && parsed > 0) amount = parsed;
      }
    }
  }

  if (!amount) {
    return {
      ignored: true,
      appMatched: true,
      amount: null,
      reason: 'Nominal pembayaran tidak ditemukan pada teks notifikasi.',
    };
  }

  return {
    ignored: false,
    appMatched: true,
    amount,
  };
}
