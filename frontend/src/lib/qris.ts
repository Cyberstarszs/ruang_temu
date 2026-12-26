export const DEFAULT_QRIS_STATIC =
  '00020101021126610014COM.GO-JEK.WWW01189360091433946749580210G3946749580303UMI51440014ID.CO.QRIS.WWW0215ID10266744470690303UMI5204581253033605802ID5917Ruang Temu Coffee6009PAMEKASAN61056931162140703A011103621630413E3';

interface TlvTag {
  tag: string;
  value: string;
}

export function crc16(str: string): string {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function parseTLV(str: string): TlvTag[] {
  const tags: TlvTag[] = [];
  let i = 0;
  while (i < str.length) {
    if (i + 4 > str.length) throw new Error('Payload QRIS terpotong.');
    const tag = str.substring(i, i + 2);
    const lenText = str.substring(i + 2, i + 4);
    const len = Number(lenText);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenText) || i + 4 + len > str.length) {
      throw new Error('Format TLV QRIS tidak valid.');
    }
    const value = str.substring(i + 4, i + 4 + len);
    tags.push({ tag, value });
    i += 4 + len;
  }
  return tags;
}

export function extractQrisNmid(staticQris: string): string {
  try {
    const account = parseTLV((staticQris || '').trim()).find((tag) => tag.tag === '51');
    return parseTLV(account?.value || '').find((tag) => tag.tag === '02')?.value || '';
  } catch {
    return '';
  }
}

export function extractMerchantNameFromQris(staticQris: string): string {
  try {
    const clean = (staticQris || '').trim() || DEFAULT_QRIS_STATIC;
    const tags = parseTLV(clean);
    const tag59 = tags.find((t) => t.tag === '59');
    return tag59?.value || 'Merchant QRIS';
  } catch {
    return 'Merchant QRIS';
  }
}

export function toDynamicQris(staticQris: string, amount: number): string {
  const cleanStatic = (staticQris || '').trim();
  const baseQris = cleanStatic.startsWith('000201') ? cleanStatic : DEFAULT_QRIS_STATIC;

  let tags = parseTLV(baseQris);
  const crcTag = tags[tags.length - 1];
  if (
    crcTag?.tag !== '63' ||
    !/^[A-Fa-f0-9]{4}$/.test(crcTag.value) ||
    crc16(baseQris.slice(0, -4)) !== crcTag.value.toUpperCase()
  ) {
    throw new Error('CRC QRIS tidak cocok; periksa pengaturan QRIS.');
  }
  const merchantTemplate = tags.find((tag) => tag.tag === '51');
  const merchantFields = parseTLV(merchantTemplate?.value || '');
  const tag01 = tags.find((tag) => tag.tag === '01');
  const nmid = merchantFields.find((tag) => tag.tag === '02')?.value || '';
  if (
    tags.find((tag) => tag.tag === '00')?.value !== '01' ||
    !tag01 ||
    !['11', '12'].includes(tag01.value) ||
    merchantFields.find((tag) => tag.tag === '00')?.value !== 'ID.CO.QRIS.WWW' ||
    !/^[A-Z0-9]{15}$/.test(nmid) ||
    tags.find((tag) => tag.tag === '53')?.value !== '360' ||
    tags.find((tag) => tag.tag === '58')?.value !== 'ID' ||
    !tags.find((tag) => tag.tag === '59')?.value.trim()
  ) {
    throw new Error('Struktur QRIS merchant/NMID tidak valid.');
  }
  const roundedAmount = Math.round(Number(amount));
  if (!Number.isSafeInteger(roundedAmount) || roundedAmount <= 0) {
    throw new Error('Nominal QRIS tidak valid.');
  }
  tags = tags.filter((t) => t.tag !== '63');

  let t01 = tags.find((t) => t.tag === '01');
  if (t01) {
    t01.value = '12';
  } else {
    tags.splice(1, 0, { tag: '01', value: '12' });
  }

  const amtStr = roundedAmount.toString();
  const idx54 = tags.findIndex((t) => t.tag === '54');
  if (idx54 !== -1) {
    tags[idx54].value = amtStr;
  } else {
    const idx53 = tags.findIndex((t) => t.tag === '53');
    if (idx53 !== -1) {
      tags.splice(idx53 + 1, 0, { tag: '54', value: amtStr });
    } else {
      tags.push({ tag: '54', value: amtStr });
    }
  }

  let res = '';
  for (const t of tags) {
    const len = t.value.length.toString().padStart(2, '0');
    res += t.tag + len + t.value;
  }

  res += '6304';
  const checksum = crc16(res);
  return res + checksum;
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

const PROMO_KEYWORDS = ['cashback', 'voucher', 'promo', 'hemat', 'diskon', 'ajak teman', 'klaim'];

export function parseLocalBankNotification(opts: {
  appSource: string;
  rawText: string;
  allowedAppsCsv?: string;
}): { ignored: boolean; amount: number | null; reason?: string } {
  const { appSource, rawText, allowedAppsCsv = 'dana,bca,merchant,mybca,brimo,livin,bni,qris,gopay,ovo,shopee,bsi,seabank' } = opts;

  const allowedTokens = allowedAppsCsv
    .split(/[\n,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const normalizedSource = appSource.toLowerCase();
  const appMatched = allowedTokens.length > 0 && allowedTokens.some((tok) => normalizedSource.includes(tok));
  if (!appMatched) {
    return { ignored: true, amount: null, reason: 'Bukan aplikasi bank/merchant mitra.' };
  }

  const lowerRaw = rawText.toLowerCase();
  if (
    OUTGOING_KEYWORDS.some((kw) => lowerRaw.includes(kw)) ||
    (lowerRaw.includes('pembayaran ke ') && !lowerRaw.includes('diterima'))
  ) {
    return { ignored: true, amount: null, reason: 'Transaksi keluar diabaikan.' };
  }

  if (PROMO_KEYWORDS.some((kw) => lowerRaw.includes(kw))) {
    return { ignored: true, amount: null, reason: 'Promosi diabaikan.' };
  }

  const hasIncomingIndicator = INCOMING_KEYWORDS.some((kw) => lowerRaw.includes(kw));

  const match =
    rawText.match(/(?:sebesar|masuk|terima|menerima|bertambah|pembayaran|total|nominal|senilai|kredit|received|incoming|credit)(?:[\s\w]*?)\s*(?:Rp\.?|IDR)\s*([\d\.,]+)/i) ||
    rawText.match(/(?:Rp\.?|IDR)\s*([\d\.,]+)/i) ||
    rawText.match(/(?:sebesar|masuk|terima|menerima|bertambah|nominal|senilai|received)\s*([\d\.,]+)/i);

  if (match && match[1] && hasIncomingIndicator) {
    let cleaned = match[1].replace(/[\.,\s]+$/, '');
    if (/\.00$/.test(cleaned) || /,00$/.test(cleaned)) {
      cleaned = cleaned.slice(0, -3);
    }
    const digits = cleaned.replace(/[^\d]/g, '');
    if (digits) {
      const parsed = parseInt(digits, 10);
      if (!isNaN(parsed) && parsed > 0) {
        return { ignored: false, amount: parsed };
      }
    }
  }

  return { ignored: true, amount: null, reason: 'Nominal tidak terbaca.' };
}
