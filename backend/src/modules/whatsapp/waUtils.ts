export function randomInt(min: number, max: number): number {
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

/** Normalize Indonesian / international mobile numbers into digits without '+' (e.g. 628123456789). */
export function normalizeIndoPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = String(raw).trim().replace(/\D/g, '');
  if (!digits) return null;

  if (digits.startsWith('0062')) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0')) {
    digits = '62' + digits.slice(1);
  } else if (digits.startsWith('8')) {
    digits = '62' + digits;
  }

  if (digits.length < 9 || digits.length > 15) {
    return null;
  }
  return digits;
}

export function phoneToJid(phone: string): string {
  const clean = normalizeIndoPhone(phone) || String(phone).replace(/\D/g, '');
  return `${clean}@s.whatsapp.net`;
}

export function extractPhoneFromJid(jid: string | null | undefined): string {
  if (!jid) return '';
  return String(jid).split('@')[0].split(':')[0].replace(/\D/g, '');
}

export function formatRupiahId(amount: number | string | null | undefined): string {
  const num = Math.round(Number(amount || 0));
  return `Rp ${num.toLocaleString('id-ID')}`;
}

export function getJakartaDateString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function getJakartaMinutesOfDay(date: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const h = Number(parts.find((p) => p.type === 'hour')?.value || 0) % 24;
  const m = Number(parts.find((p) => p.type === 'minute')?.value || 0);
  return h * 60 + m;
}

function parseHHMMToMinutes(hhmm: string, fallbackMinutes: number): number {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec((hhmm || '').trim());
  if (!match) return fallbackMinutes;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function isWithinQuietHours(startHHMM: string, endHHMM: string, now: Date = new Date()): boolean {
  const start = parseHHMMToMinutes(startHHMM, 21 * 60);
  const end = parseHHMMToMinutes(endHHMM, 8 * 60 + 30);
  if (start === end) return false;
  const current = getJakartaMinutesOfDay(now);
  if (start > end) {
    return current >= start || current < end;
  }
  return current >= start && current < end;
}

export function nextActiveWindowDate(startHHMM: string, endHHMM: string, now: Date = new Date()): Date {
  if (!isWithinQuietHours(startHHMM, endHHMM, now)) {
    return now;
  }
  const endMin = parseHHMMToMinutes(endHHMM, 8 * 60 + 30);
  const hh = String(Math.floor(endMin / 60)).padStart(2, '0');
  const mm = String(endMin % 60).padStart(2, '0');
  const todayJakarta = getJakartaDateString(now);

  let target = new Date(`${todayJakarta}T${hh}:${mm}:00+07:00`);
  if (target.getTime() <= now.getTime()) {
    target = new Date(target.getTime() + 24 * 60 * 60 * 1000);
  }
  // Spread wake-up with random jitter (1-8 minutes) to avoid burst traffic right at opening hour
  return new Date(target.getTime() + randomInt(60, 480) * 1000);
}

export function renderWaTemplate(
  template: string,
  variables: Record<string, string | number | null | undefined>
): string {
  if (!template) return '';
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, rawKey: string) => {
    const val = variables[rawKey];
    return val === undefined || val === null ? '' : String(val);
  }).replace(/\n{3,}/g, '\n\n').trim();
}

export function computeHumanTypingDurationMs(
  messageText: string,
  minMs: number,
  maxMs: number
): number {
  const safeMin = Math.max(800, Number(minMs) || 1800);
  const safeMax = Math.max(safeMin + 400, Number(maxMs) || 4200);
  const len = Math.max(10, (messageText || '').length);
  const scaled = Math.round((len / 32) * 1000) + randomInt(350, 950);
  return Math.max(safeMin, Math.min(safeMax, scaled));
}

export function createSilentWaLogger() {
  const logger = {
    level: 'silent',
    child: () => logger,
    trace: () => {},
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  };
  return logger;
}
