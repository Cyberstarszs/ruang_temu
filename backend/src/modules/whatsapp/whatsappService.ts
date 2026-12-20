import makeWASocket, { Browsers, BufferJSON, DisconnectReason, fetchLatestBaileysVersion, initAuthCreds, proto } from '@whiskeysockets/baileys';
import type { WASocket } from '@whiskeysockets/baileys';
import { pool } from '../../config/database';
import { clearPgAuthState, usePgAuthState } from './waAuthStore';
import { createSilentWaLogger, extractPhoneFromJid, getJakartaDateString, isWithinQuietHours, normalizeIndoPhone, phoneToJid, randomInt, renderWaTemplate, sleep, computeHumanTypingDurationMs } from './waUtils';

const sockets = new Map<string, WASocket>();
const qrCodes = new Map<string, string>();
const accountLocks = new Set<string>();
const intentionalStops = new Set<string>();
const reconnectTimers = new Map<string, NodeJS.Timeout>();
const reconnectAttempts = new Map<string, number>();
let worker: NodeJS.Timeout | undefined;
let passiveScheduler: NodeJS.Timeout | undefined;

function baileysHelpers() {
  return { initAuthCreds, BufferJSON, proto };
}

export function getWaQr(accountId: string): string | null { return qrCodes.get(accountId) || null; }

let passiveFollowupRunning = false;

async function schedulePassiveFollowups(): Promise<void> {
  if (passiveFollowupRunning) return;
  passiveFollowupRunning = true;
  try {
    const [settings, feature] = await Promise.all([
      pool.query('SELECT * FROM wa_bot_settings WHERE id = 1'),
      pool.query("SELECT * FROM wa_feature_templates WHERE feature_key = 'WINBACK_PASSIVE' AND is_enabled = TRUE"),
    ]);
    const config = settings.rows[0];
    const template = feature.rows[0];
    if (!config?.bot_enabled || !template || (config.quiet_hours_enabled && isWithinQuietHours(config.quiet_start_hour, config.quiet_end_hour))) return;
    const connected = await pool.query(`SELECT a.*, CASE WHEN sent_today_date = (NOW() AT TIME ZONE 'Asia/Jakarta')::date THEN sent_today ELSE 0 END AS effective_sent_today
      FROM wa_accounts a WHERE a.is_active = TRUE AND a.status = 'CONNECTED' AND a.role_scope IN ('ALL','FOLLOWUP')
      ORDER BY effective_sent_today, a.sort_order`);
    const account = connected.rows.find((row: any) => sockets.has(row.id) && Number(row.effective_sent_today) < Number(row.daily_limit));
    if (!account) return;
    const queuedToday = (await pool.query(`SELECT COUNT(*)::int AS count FROM wa_message_logs
      WHERE account_id = $1 AND direction = 'OUTBOUND' AND status IN ('QUEUED','PROCESSING')
      AND created_at >= date_trunc('day', NOW() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'`, [account.id])).rows[0].count;
    const remaining = Math.max(0, Number(account.daily_limit) - Number(account.effective_sent_today) - Number(queuedToday));
    if (!remaining) return;
    const limit = Math.min(10, remaining);
    const customers = await pool.query(`SELECT c.id,c.name,c.phone_number,c.tier,c.loyalty_points,c.referral_code,
        FLOOR(EXTRACT(EPOCH FROM (NOW() - visits.last_visit)) / 86400)::int AS passive_days
      FROM customers c
      JOIN LATERAL (SELECT MAX(o.paid_at) AS last_visit FROM orders o WHERE o.customer_id = c.id AND o.status = 'PAID') visits ON visits.last_visit IS NOT NULL
      WHERE c.wa_opt_in = TRUE AND c.wa_opt_out = FALSE AND c.wa_opt_in_categories @> ARRAY['PROMO']::TEXT[] AND c.phone_number IS NOT NULL
        AND visits.last_visit <= NOW() - ($1::text || ' days')::interval
        AND (c.wa_last_followup_at IS NULL OR c.wa_last_followup_at <= NOW() - ($2::text || ' hours')::interval)
        AND NOT EXISTS (SELECT 1 FROM wa_message_logs l WHERE l.customer_id = c.id AND l.feature_key = 'WINBACK_PASSIVE'
          AND ((l.status IN ('QUEUED','PROCESSING')) OR (l.status = 'SENT' AND l.sent_at > NOW() - interval '30 days')))
      ORDER BY visits.last_visit, c.id LIMIT $3`, [config.passive_days_threshold, config.customer_cooldown_hours, limit]);
    const monthKey = getJakartaDateString().slice(0, 7);
    let scheduledAt = Date.now();
    for (const customer of customers.rows) {
      const phone = normalizeIndoPhone(customer.phone_number);
      if (!phone) continue;
      const body = renderWaTemplate(template.message_template, {
        nama: customer.name, tier: customer.tier, poin: customer.loyalty_points,
        kode_referal: customer.referral_code, hari_pasif: customer.passive_days,
      });
      await queueMessage({
        accountId: account.id, customerId: customer.id, customerName: customer.name,
        phone, featureKey: 'WINBACK_PASSIVE', body,
        metadata: { dedupe_key: `winback:${customer.id}:${monthKey}` },
        scheduledFor: new Date(scheduledAt),
      });
      scheduledAt += randomInt(config.min_delay_seconds, config.max_delay_seconds) * 1000;
    }
  } catch (error) {
    console.error('[WA] scheduler follow-up pasif gagal:', error);
  } finally {
    passiveFollowupRunning = false;
  }
}

export async function connectWaAccount(accountId: string, pairingPhone?: string): Promise<void> {
  if (sockets.has(accountId)) return;
  const accountResult = await pool.query('SELECT * FROM wa_accounts WHERE id = $1', [accountId]);
  const account = accountResult.rows[0];
  if (!account) throw new Error('Akun WhatsApp tidak ditemukan.');
  await pool.query("UPDATE wa_accounts SET status = 'CONNECTING', last_error = NULL WHERE id = $1", [accountId]);
  const baileys = await import('@whiskeysockets/baileys');
  const { state, saveCreds } = await usePgAuthState(accountId, baileysHelpers() as any);
  let version: [number, number, number] | undefined;
  try { version = (await fetchLatestBaileysVersion()).version; } catch { /* use library default */ }
  const sock = makeWASocket({ auth: state, version, logger: createSilentWaLogger() as any, browser: Browsers.ubuntu('Ruang Temu'), printQRInTerminal: false, markOnlineOnConnect: false, syncFullHistory: false });
  sockets.set(accountId, sock);
  sock.ev.on('creds.update', () => { void saveCreds().catch((e) => console.error('[WA] gagal menyimpan kredensial:', e)); });
  sock.ev.on('connection.update', (update) => {
    if (update.qr) { qrCodes.set(accountId, update.qr); void pool.query("UPDATE wa_accounts SET status = 'PAIRING' WHERE id = $1", [accountId]); }
    if (update.connection === 'open') {
      const retryTimer = reconnectTimers.get(accountId);
      if (retryTimer) clearTimeout(retryTimer);
      reconnectTimers.delete(accountId);
      reconnectAttempts.delete(accountId);
      qrCodes.delete(accountId);
      const phone = extractPhoneFromJid(sock.user?.id || '');
      void pool.query("UPDATE wa_accounts SET status = 'CONNECTED', phone_number = COALESCE($2, phone_number), last_connected_at = NOW(), last_error = NULL WHERE id = $1", [accountId, phone || null]);
    }
    if (update.connection === 'close') {
      sockets.delete(accountId); qrCodes.delete(accountId);
      if (intentionalStops.delete(accountId)) return;
      const code = (update.lastDisconnect?.error as any)?.output?.statusCode;
      const loggedOut = code === DisconnectReason.loggedOut;
      const attempt = reconnectAttempts.get(accountId) || 0;
      const reconnect = !loggedOut && attempt < 5;
      void pool.query('UPDATE wa_accounts SET status = $2, last_error = $3 WHERE id = $1', [accountId, loggedOut ? 'LOGGED_OUT' : reconnect ? 'RECONNECTING' : 'DISCONNECTED', loggedOut ? 'Perangkat tertaut telah keluar.' : reconnect ? `Koneksi terputus; mencoba menyambungkan kembali (${attempt + 1}/5).` : 'Koneksi terputus. Hubungkan ulang dari menu Bot WhatsApp.']);
      if (reconnect) {
        const delay = Math.min(60000, 5000 * (2 ** attempt));
        reconnectAttempts.set(accountId, attempt + 1);
        const timer = setTimeout(() => {
          reconnectTimers.delete(accountId);
          void connectWaAccount(accountId).catch((error) => console.error('[WA] reconnect gagal:', error));
        }, delay);
        reconnectTimers.set(accountId, timer);
      }
    }
  });
  sock.ev.on('messages.upsert', ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const message of messages) void handleIncoming(accountId, message).catch((e) => console.error('[WA] inbound error:', e));
  });
  if (account.auth_mode === 'PAIRING_CODE' && (pairingPhone || account.pairing_phone)) {
    const normalized = normalizeIndoPhone(pairingPhone || account.pairing_phone);
    if (!normalized) throw new Error('Nomor pairing tidak valid. Gunakan format 628xxxxxxxxxx.');
    await pool.query('UPDATE wa_accounts SET pairing_phone = $2 WHERE id = $1', [accountId, normalized]);
    setTimeout(async () => {
      if (!sockets.has(accountId) || sock.authState.creds.registered) return;
      try {
        const code = await sock.requestPairingCode(normalized);
        await pool.query("UPDATE wa_accounts SET status = 'PAIRING', last_error = $2 WHERE id = $1", [accountId, `PAIRING_CODE:${code}`]);
      } catch (error: any) {
        await pool.query("UPDATE wa_accounts SET status = 'ERROR', last_error = $2 WHERE id = $1", [accountId, String(error?.message || error)]);
      }
    }, 1500);
  }
}

export async function disconnectWaAccount(accountId: string, logout = false): Promise<void> {
  const retryTimer = reconnectTimers.get(accountId);
  if (retryTimer) clearTimeout(retryTimer);
  reconnectTimers.delete(accountId);
  reconnectAttempts.delete(accountId);
  const sock = sockets.get(accountId);
  if (sock) { intentionalStops.add(accountId); sockets.delete(accountId); qrCodes.delete(accountId); if (logout) await sock.logout(); else sock.end(undefined); }
  if (logout) await clearPgAuthState(accountId);
  await pool.query("UPDATE wa_accounts SET status = 'DISCONNECTED', last_error = NULL WHERE id = $1", [accountId]);
}

export async function resumeWaAccounts(): Promise<void> {
  const rows = await pool.query("SELECT id FROM wa_accounts WHERE is_active = TRUE AND EXISTS (SELECT 1 FROM wa_auth_states s WHERE s.account_id = wa_accounts.id AND s.key_id = 'creds')");
  for (const row of rows.rows) { try { await connectWaAccount(row.id); } catch (e) { console.error('[WA] resume gagal:', e); } }
  if (!worker) worker = setInterval(() => { void processQueue(); }, 2500);
  void schedulePassiveFollowups();
  if (!passiveScheduler) passiveScheduler = setInterval(() => { void schedulePassiveFollowups(); }, 15 * 60 * 1000);
}

export async function stopWaService(): Promise<void> {
  if (worker) clearInterval(worker);
  if (passiveScheduler) clearInterval(passiveScheduler);
  worker = undefined;
  passiveScheduler = undefined;
  for (const id of sockets.keys()) await disconnectWaAccount(id);
}

async function handleIncoming(accountId: string, message: any): Promise<void> {
  if (!message?.key?.remoteJid || message.key.fromMe || message.key.remoteJid.endsWith('@g.us')) return;
  const jid = message.key.remoteJid;
  const phone = extractPhoneFromJid(jid);
  const text = String(message.message?.conversation || message.message?.extendedTextMessage?.text || '').trim();
  if (!text) return;
  const customer = (await pool.query(`SELECT id, name, tier, loyalty_points, referral_code, wa_opt_in FROM customers
    WHERE CASE
      WHEN regexp_replace(phone_number, '[^0-9]', '', 'g') LIKE '0%' THEN '62' || substr(regexp_replace(phone_number, '[^0-9]', '', 'g'), 2)
      WHEN regexp_replace(phone_number, '[^0-9]', '', 'g') LIKE '8%' THEN '62' || regexp_replace(phone_number, '[^0-9]', '', 'g')
      ELSE regexp_replace(phone_number, '[^0-9]', '', 'g')
    END = $1 LIMIT 1`, [phone])).rows[0];
  const account = (await pool.query('SELECT label, phone_number FROM wa_accounts WHERE id = $1', [accountId])).rows[0];
  const inbound = await pool.query(`INSERT INTO wa_message_logs (account_id, account_label_snapshot, account_phone_snapshot, target_phone, feature_key, direction, message_body, status, customer_id, customer_name_snapshot, wa_message_id)
    VALUES ($1,$2,$3,$4,'INBOUND_REPLY','INBOUND_REPLY',$5,'SENT',$6,$7,$8)
    ON CONFLICT (wa_message_id) WHERE wa_message_id IS NOT NULL DO NOTHING RETURNING id`, [accountId, account?.label || null, account?.phone_number || null, phone, text.slice(0, 4000), customer?.id || null, customer?.name || null, message.key.id || null]);
  if (!inbound.rowCount) return;
  if (/^(STOP|BERHENTI|UNSUBSCRIBE)$/i.test(text)) {
    if (customer) await pool.query('UPDATE customers SET wa_opt_out = TRUE, wa_opt_out_at = NOW() WHERE id = $1', [customer.id]);
    await queueMessage({ accountId, phone, featureKey: 'OPT_OUT_CONFIRM', body: 'Baik, permintaan berhenti berlangganan sudah dicatat. Anda tidak akan menerima pesan follow-up lagi.' });
    return;
  }
  const feature = (await pool.query("SELECT * FROM wa_feature_templates WHERE feature_key = 'AUTO_REPLY_INFO' AND is_enabled = TRUE")).rows[0];
  if (!feature || !customer?.wa_opt_in || customer?.wa_opt_out) return;
  const keywords = feature.trigger_config?.keywords || [];
  if (!keywords.some((word: string) => text.toUpperCase().includes(String(word).toUpperCase()))) return;
  const cooldown = Number(feature.trigger_config?.cooldownMinutes || 5);
  const recent = await pool.query("SELECT 1 FROM wa_message_logs WHERE target_phone = $1 AND feature_key = 'AUTO_REPLY_INFO' AND direction = 'OUTBOUND' AND created_at > NOW() - ($2::text || ' minutes')::interval LIMIT 1", [phone, cooldown]);
  if (recent.rowCount) return;
  const body = renderWaTemplate(feature.message_template, { nama: customer.name, tier: customer.tier, poin: customer.loyalty_points, kode_referal: customer.referral_code });
  await queueMessage({ accountId, phone, customerId: customer.id, customerName: customer.name, featureKey: 'AUTO_REPLY_INFO', body, metadata: { replyTo: message.key.id } });
}

async function queueMessage(input: { accountId?: string; phone: string; customerId?: string; customerName?: string; featureKey: string; body: string; metadata?: object; scheduledFor?: Date }): Promise<void> {
  const account = input.accountId ? (await pool.query('SELECT label, phone_number FROM wa_accounts WHERE id = $1', [input.accountId])).rows[0] : null;
  await pool.query(`INSERT INTO wa_message_logs (account_id, account_label_snapshot, account_phone_snapshot, customer_id, customer_name_snapshot, target_phone, feature_key, message_body, status, metadata, scheduled_for)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'QUEUED',$9::jsonb,$10)
    ON CONFLICT ((metadata->>'dedupe_key')) WHERE metadata ? 'dedupe_key' DO NOTHING`, [input.accountId || null, account?.label || null, account?.phone_number || null, input.customerId || null, input.customerName || null, input.phone, input.featureKey, input.body, JSON.stringify(input.metadata || {}), input.scheduledFor || new Date()]);
}

async function processQueue(): Promise<void> {
  if (accountLocks.has('worker')) return;
  accountLocks.add('worker');
  try {
    const setting = (await pool.query('SELECT * FROM wa_bot_settings WHERE id = 1')).rows[0];
    if (!setting?.bot_enabled) return;
    if (setting.quiet_hours_enabled && isWithinQuietHours(setting.quiet_start_hour, setting.quiet_end_hour)) return;
    await pool.query(`UPDATE wa_message_logs SET status = CASE WHEN attempts >= 3 THEN 'FAILED' ELSE 'QUEUED' END,
      error_message = CASE WHEN attempts >= 3 THEN 'Pesan dihentikan setelah beberapa percobaan koneksi.' ELSE error_message END,
      scheduled_for = CASE WHEN attempts >= 3 THEN scheduled_for ELSE NOW() + interval '10 seconds' END
      WHERE status = 'PROCESSING' AND created_at < NOW() - interval '5 minutes'`);
    const claimed = (await pool.query(`WITH next_job AS (
      SELECT l.id FROM wa_message_logs l WHERE l.status = 'QUEUED' AND l.scheduled_for <= NOW()
        AND (l.account_id IS NULL OR EXISTS (SELECT 1 FROM wa_accounts a WHERE a.id = l.account_id AND a.is_active = TRUE AND a.status = 'CONNECTED'))
      ORDER BY scheduled_for, created_at FOR UPDATE SKIP LOCKED LIMIT 1
    ) UPDATE wa_message_logs l SET status = 'PROCESSING', attempts = attempts + 1
      FROM next_job WHERE l.id = next_job.id RETURNING l.*`)).rows[0];
    const job = claimed ? (await pool.query(`SELECT l.*, c.wa_opt_in, c.wa_opt_out, c.wa_opt_in_categories,
      a.status AS account_status, a.daily_limit, a.sent_today, a.sent_today_date, a.role_scope
      FROM wa_message_logs l LEFT JOIN customers c ON c.id = l.customer_id
      LEFT JOIN wa_accounts a ON a.id = l.account_id WHERE l.id = $1`, [claimed.id])).rows[0] : undefined;
    if (!job) return;
    if (job.customer_id && (!job.wa_opt_in || job.wa_opt_out || (job.feature_key !== 'AUTO_REPLY_INFO' && !(job.wa_opt_in_categories || []).includes('PROMO')))) {
      await pool.query("UPDATE wa_message_logs SET status = 'SKIPPED', skip_reason = 'Persetujuan pesan tidak aktif atau kategori tidak sesuai.' WHERE id = $1", [job.id]);
      return;
    }
    const available = sockets.get(job.account_id) || (!job.account_id ? [...sockets.values()][0] : undefined);
    if (!available) return;
    const sentToday = job.sent_today_date === getJakartaDateString() ? Number(job.sent_today) : 0;
    if (job.account_id && job.sent_today_date !== getJakartaDateString()) await pool.query("UPDATE wa_accounts SET sent_today = 0, sent_today_date = (NOW() AT TIME ZONE 'Asia/Jakarta')::date WHERE id = $1", [job.account_id]);
    if (job.account_id && sentToday >= Number(job.daily_limit)) {
      await pool.query("UPDATE wa_message_logs SET status = 'QUEUED', scheduled_for = NOW() + interval '1 day' WHERE id = $1", [job.id]); return;
    }
    const settings = setting;
    const range = Math.max(1000, randomInt(settings.min_delay_seconds, settings.max_delay_seconds) * 1000);
    const nextTime = await pool.query("SELECT MAX(sent_at) AS last_sent FROM wa_message_logs WHERE status = 'SENT' AND direction = 'OUTBOUND'");
    const lastSent = nextTime.rows[0]?.last_sent ? new Date(nextTime.rows[0].last_sent).getTime() : 0;
    if (Date.now() - lastSent < range) {
      await pool.query("UPDATE wa_message_logs SET status = 'QUEUED', scheduled_for = $2 WHERE id = $1", [job.id, new Date(lastSent + range)]); return;
    }
    const jid = phoneToJid(job.target_phone);
    try {
      const isReply = Boolean(job.metadata?.replyTo);
      if (isReply) {
        await available.readMessages([{ remoteJid: jid, id: job.metadata.replyTo, fromMe: false } as any]).catch(() => {});
        await sleep(randomInt(settings.read_delay_min_ms, settings.read_delay_max_ms));
        await available.sendPresenceUpdate('composing', jid);
        await sleep(computeHumanTypingDurationMs(job.message_body, settings.typing_min_ms, settings.typing_max_ms));
      }
      const sent = await available.sendMessage(jid, { text: job.message_body });
      if (isReply) await available.sendPresenceUpdate('paused', jid).catch(() => {});
      await pool.query("UPDATE wa_message_logs SET status = 'SENT', wa_message_id = $2, sent_at = NOW() WHERE id = $1", [job.id, sent?.key?.id || null]);
      if (job.account_id) await pool.query("UPDATE wa_accounts SET sent_today = CASE WHEN sent_today_date = (NOW() AT TIME ZONE 'Asia/Jakarta')::date THEN sent_today + 1 ELSE 1 END, sent_today_date = (NOW() AT TIME ZONE 'Asia/Jakarta')::date, last_sent_at = NOW() WHERE id = $1", [job.account_id]);
      if (job.customer_id) await pool.query('UPDATE customers SET wa_last_followup_at = NOW() WHERE id = $1', [job.customer_id]);
    } catch (error: any) {
      if (job.metadata?.replyTo) await available.sendPresenceUpdate('paused', jid).catch(() => {});
      await pool.query("UPDATE wa_message_logs SET status = 'FAILED', error_message = $2 WHERE id = $1", [job.id, String(error?.message || error).slice(0, 500)]);
    }
  } catch (error) { console.error('[WA] queue error:', error); }
  finally { accountLocks.delete('worker'); }
}

export async function sendCampaign(featureKey: string, messageTemplate: string, customerIds?: string[], accountId?: string): Promise<number> {
  const feature = (await pool.query('SELECT * FROM wa_feature_templates WHERE feature_key = $1 AND category = \'BROADCAST\' AND is_enabled = TRUE', [featureKey])).rows[0];
  if (!feature) throw new Error('Fitur broadcast tidak aktif atau tidak ditemukan.');
  if (!customerIds?.length || customerIds.length > 5000) throw new Error('Pilih setidaknya satu member.');
  const settings = (await pool.query('SELECT * FROM wa_bot_settings WHERE id = 1')).rows[0];
  const accountResult = accountId
    ? await pool.query("SELECT *, CASE WHEN sent_today_date = (NOW() AT TIME ZONE 'Asia/Jakarta')::date THEN sent_today ELSE 0 END AS effective_sent_today FROM wa_accounts WHERE id = $1 AND is_active = TRUE AND status = 'CONNECTED'", [accountId])
    : await pool.query("SELECT *, CASE WHEN sent_today_date = (NOW() AT TIME ZONE 'Asia/Jakarta')::date THEN sent_today ELSE 0 END AS effective_sent_today FROM wa_accounts WHERE is_active = TRUE AND status = 'CONNECTED' AND role_scope IN ('ALL','FOLLOWUP') ORDER BY effective_sent_today ASC, sort_order LIMIT 1");
  const account = accountResult.rows[0];
  if (!account || !sockets.has(account.id)) throw new Error('Hubungkan nomor WhatsApp follow-up yang aktif terlebih dahulu.');
  if (!['ALL', 'FOLLOWUP'].includes(account.role_scope)) throw new Error('Nomor ini tidak diizinkan untuk follow-up pelanggan.');
  if (Number(account.effective_sent_today) >= Number(account.daily_limit)) throw new Error('Batas kirim harian nomor ini sudah tercapai.');
  const args: any[] = [];
  let where = "c.wa_opt_in = TRUE AND c.wa_opt_out = FALSE AND c.wa_opt_in_categories @> ARRAY['PROMO']::TEXT[] AND c.phone_number IS NOT NULL AND (c.wa_last_followup_at IS NULL OR c.wa_last_followup_at < NOW() - ($1::text || ' hours')::interval)";
  args.push(settings.customer_cooldown_hours || 24);
  args.push(customerIds); where += ` AND c.id = ANY($${args.length}::uuid[])`;
  const customers = await pool.query(`SELECT c.id,c.name,c.phone_number,c.tier,c.loyalty_points,c.referral_code FROM customers c WHERE ${where} ORDER BY c.id`, args);
  const dayCount = (await pool.query(`SELECT COUNT(*)::int AS count FROM wa_message_logs
    WHERE account_id = $1 AND direction = 'OUTBOUND' AND status IN ('QUEUED','PROCESSING','SENT')
      AND created_at >= date_trunc('day', NOW() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'`, [account.id])).rows[0].count;
  if (Number(dayCount) + customers.rowCount! > Math.min(500, Number(account.daily_limit))) throw new Error(`Batas kampanye hari ini tercapai (${account.daily_limit} pesan per nomor).`);
  let queued = 0;
  let schedule = Date.now();
  for (const customer of customers.rows) {
    const phone = normalizeIndoPhone(customer.phone_number);
    if (!phone) continue;
    const body = renderWaTemplate(messageTemplate || feature.message_template, { nama: customer.name, tier: customer.tier, poin: customer.loyalty_points, kode_referal: customer.referral_code });
    const scheduled = new Date(schedule);
    await queueMessage({ accountId: account.id, phone, customerId: customer.id, customerName: customer.name, featureKey, body, scheduledFor: scheduled });
    schedule += randomInt(settings.min_delay_seconds, settings.max_delay_seconds) * 1000;
    queued++;
  }
  return queued;
}
