/**
 * QRIS Dynamic Engine (EMVCo Tag-Length-Value + CRC16)
 * Mengubah QRIS Statis menjadi QRIS Dinamis bernominal tetap,
 * sekaligus mem-parsing notifikasi bank mitra / DANA dari HP kasir.
 */

export const DEFAULT_QRIS_STATIC =
  '00020101021126610014COM.GO-JEK.WWW01189360091433946749580210G3946749580303UMI51440014ID.CO.QRIS.WWW0215ID10266744470690303UMI5204581253033605802ID5917Ruang Temu Coffee6009PAMEKASAN61056931162140703A011103621630413E3';

const LEGACY_JASHUB_QRIS_STATIC =
  '00020101021126570011ID.DANA.WWW011893600915396426270802099642627080303UMI51440014ID.CO.QRIS.WWW0215ID10254224831030303UMI5204899953033605802ID5921Jashub store, Service6012Kab. Sampang6105692816304764D';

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
  if (typeof str !== 'string') throw new Error('Payload QRIS harus berupa teks.');
  const tags: TlvTag[] = [];
  let i = 0;
  while (i < str.length) {
    if (i + 4 > str.length) throw new Error('Payload QRIS terpotong.');
    const tag = str.substring(i, i + 2);
    const lenText = str.substring(i + 2, i + 4);
    const len = Number(lenText);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenText)) throw new Error('Format TLV QRIS tidak valid.');
    if (i + 4 + len > str.length) throw new Error(`Panjang nilai Tag ${tag} QRIS tidak valid.`);
    const val = str.substring(i + 4, i + 4 + len);
    tags.push({ tag, val });
    i += 4 + len;
  }
  return tags;
}

/** Read the NMID stored in merchant account information template 51 / subtag 02. */
export function extractQrisNmid(staticQris: string): string {
  try {
    const accountInfo = parseTLV(parseTLV((staticQris || '').trim()).find((tag) => tag.tag === '51')?.val || '');
    return accountInfo.find((tag) => tag.tag === '02')?.val || '';
  } catch {
    return '';
  }
}

/** Detect the sample DANA merchant account copied from Jashub, even after NMID edits. */
export function isJashubTestQris(staticQris: string): boolean {
  try {
    const account = parseTLV((staticQris || '').trim()).find((tag) => tag.tag === '26');
    const sampleAccount = parseTLV(LEGACY_JASHUB_QRIS_STATIC).find((tag) => tag.tag === '26');
    return Boolean(account && sampleAccount && account.val === sampleAccount.val);
  } catch {
    return false;
  }
}

/** Replace only the QRIS NMID and rebuild the outer template length and CRC. */
export function withQrisNmid(staticQris: string, nmid: string): string {
  const cleanStatic = (staticQris || '').trim();
  const cleanNmid = (nmid || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{15}$/.test(cleanNmid)) {
    throw new Error('NMID harus terdiri dari 15 karakter huruf atau angka.');
  }
  toDynamicQris(cleanStatic, 1000);
  const tags = parseTLV(cleanStatic);
  const account = tags.find((tag) => tag.tag === '51');
  if (!account) throw new Error('Template merchant QRIS Tag 51 tidak ditemukan.');
  const nested = parseTLV(account.val);
  const merchantId = nested.find((tag) => tag.tag === '02');
  if (!merchantId) throw new Error('NMID tidak ditemukan pada Tag 51 / subtag 02.');
  merchantId.val = cleanNmid;
  account.val = nested.map(({ tag, val }) => tag + String(val.length).padStart(2, '0') + val).join('');

  let raw = '';
  for (const tag of tags) {
    if (tag.tag === '63') continue;
    raw += tag.tag + String(tag.val.length).padStart(2, '0') + tag.val;
  }
  raw += '6304';
  return raw + crc16(raw);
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
  const crcTag = tags[tags.length - 1];
  if (crcTag.tag !== '63' || !/^[A-Fa-f0-9]{4}$/.test(crcTag.val)) {
    throw new Error('Payload QRIS harus diakhiri CRC Tag 63 yang valid.');
  }
  if (crc16(cleanStatic.slice(0, -4)) !== crcTag.val.toUpperCase()) {
    throw new Error('CRC QRIS tidak cocok; periksa kembali payload statis.');
  }

  const tag00 = tags.find((tag) => tag.tag === '00');
  const tag01 = tags.find((tag) => tag.tag === '01');
  const tag53 = tags.find((tag) => tag.tag === '53');
  const tag58 = tags.find((tag) => tag.tag === '58');
  const tag59 = tags.find((tag) => tag.tag === '59');
  const merchantTemplate = tags.find((tag) => tag.tag === '51');
  const merchantFields = parseTLV(merchantTemplate?.val || '');
  const nmid = merchantFields.find((tag) => tag.tag === '02')?.val || '';
  if (tag00?.val !== '01' || !tag01 || !['11', '12'].includes(tag01.val)) {
    throw new Error('Header QRIS EMVCo tidak valid.');
  }
  if (
    merchantFields.find((tag) => tag.tag === '00')?.val !== 'ID.CO.QRIS.WWW' ||
    !/^[A-Z0-9]{15}$/.test(nmid)
  ) {
    throw new Error('Tag QRIS merchant atau NMID tidak valid.');
  }
  if (tag53?.val !== '360' || tag58?.val !== 'ID' || !tag59?.val?.trim()) {
    throw new Error('Mata uang, negara, atau nama merchant QRIS tidak valid.');
  }

  const roundedAmount = Math.round(Number(amount));
  if (!Number.isSafeInteger(roundedAmount) || roundedAmount <= 0) {
    throw new Error('Nominal QRIS tidak valid.');
  }

  // 1. Tag 01 (Point of Initiation Method): '11' (Statis) -> '12' (Dinamis)
  const t01 = tags.find((t) => t.tag === '01');
  if (t01) {
    t01.val = '12';
  } else {
    tags.splice(1, 0, { tag: '01', val: '12' });
  }

  // 2. Tag 54 (Transaction Amount)
  const amtStr = String(roundedAmount);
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

const INCOMING_KEYWORDS = [
  'menerima',
  'diterima',
  'uang masuk',
  'transaksi masuk',
  'transfer masuk',
  'saldo bertambah',
  'pembayaran berhasil',
  'pembayaran diterima',
  'payment received',
  'incoming',
  'received',
  'credit',
  'qris',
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

  const normalizedSource = appSource.toLowerCase();
  const appMatched =
    allowedTokens.length > 0 && allowedTokens.some((token) => normalizedSource.includes(token));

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

  const hasIncomingIndicator = INCOMING_KEYWORDS.some((kw) => lowerRaw.includes(kw));

  let amount: number | null = null;
  if (explicitAmount !== undefined && explicitAmount !== null && explicitAmount !== '') {
    const cleanedExplicit = String(explicitAmount).replace(/[.,]00$/, '').replace(/[^\d]/g, '');
    const parsedAmt = parseInt(cleanedExplicit, 10);
    if (!isNaN(parsedAmt) && parsedAmt > 0) {
      amount = parsedAmt;
    }
  }

  if (!amount && !hasIncomingIndicator) {
    return {
      ignored: true,
      appMatched: true,
      amount: null,
      reason: 'Nominal tidak disertai indikator pembayaran masuk.',
    };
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
