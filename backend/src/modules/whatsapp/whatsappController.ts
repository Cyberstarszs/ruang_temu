import { Request, Response, NextFunction } from 'express';
import { pool } from '../../config/database';
import { connectWaAccount, disconnectWaAccount, getWaQr, sendCampaign } from './whatsappService';
import { normalizeIndoPhone } from './waUtils';

const SETTINGS_FIELDS = new Set(['bot_enabled','min_delay_seconds','max_delay_seconds','batch_size','batch_cooldown_seconds','typing_min_ms','typing_max_ms','read_delay_min_ms','read_delay_max_ms','online_only_when_active','rotate_accounts','quiet_hours_enabled','quiet_start_hour','quiet_end_hour','customer_cooldown_hours','passive_days_threshold','reservation_reminder_hours']);

export async function getOverview(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const [accounts, settings, features, stats] = await Promise.all([
      pool.query(`SELECT id,label,phone_number,role_scope,auth_mode,pairing_phone,status,daily_limit,
        CASE WHEN sent_today_date = (NOW() AT TIME ZONE 'Asia/Jakarta')::date THEN sent_today ELSE 0 END AS sent_today,
        last_sent_at,last_connected_at,CASE WHEN last_error LIKE 'PAIRING_CODE:%' THEN NULL ELSE last_error END AS last_error,is_active,sort_order
        FROM wa_accounts ORDER BY sort_order,created_at`),
      pool.query('SELECT * FROM wa_bot_settings WHERE id = 1'),
      pool.query('SELECT * FROM wa_feature_templates ORDER BY sort_order'),
      pool.query(`SELECT COUNT(*) FILTER (WHERE status = 'SENT' AND sent_at >= date_trunc('day', NOW() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta')::int AS today,
        COUNT(*) FILTER (WHERE status = 'QUEUED')::int AS queued,
        COUNT(*) FILTER (WHERE status = 'FAILED' AND created_at >= NOW() - interval '7 days')::int AS failed
        FROM wa_message_logs WHERE direction = 'OUTBOUND'`),
    ]);
    res.json({ success: true, data: { accounts: accounts.rows, settings: settings.rows[0], features: features.rows, stats: stats.rows[0] } });
  } catch (err) { next(err); }
}

export async function saveSettings(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const entries = Object.entries(req.body || {}).filter(([key]) => SETTINGS_FIELDS.has(key));
    if (!entries.length) { res.status(400).json({ success: false, message: 'Tidak ada pengaturan yang valid.' }); return; }
    for (const [key, value] of entries) {
      if (key.endsWith('_hour') && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(value))) { res.status(400).json({ success: false, message: `Format ${key} harus HH:MM.` }); return; }
      if (typeof value === 'number' && (!Number.isFinite(value) || value < 0 || value > 86400)) { res.status(400).json({ success: false, message: `Nilai ${key} di luar batas.` }); return; }
      if (typeof value === 'string' && !key.endsWith('_hour')) { res.status(400).json({ success: false, message: `Tipe ${key} tidak valid.` }); return; }
      if (typeof value !== 'boolean' && typeof value !== 'number' && typeof value !== 'string') { res.status(400).json({ success: false, message: `Tipe ${key} tidak valid.` }); return; }
    }
    const columns = entries.map(([key], i) => `${key} = $${i + 1}`).join(', ');
    await pool.query(`UPDATE wa_bot_settings SET ${columns}, updated_at = NOW() WHERE id = 1`, entries.map(([, value]) => value));
    res.json({ success: true, message: 'Pengaturan bot disimpan.' });
  } catch (err) { next(err); }
}

export async function saveFeature(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const { is_enabled, message_template, trigger_config } = req.body || {};
    if (typeof is_enabled !== 'boolean' || typeof message_template !== 'string' || message_template.length > 8000 || !trigger_config || typeof trigger_config !== 'object' || Array.isArray(trigger_config)) {
      res.status(400).json({ success: false, message: 'Status, template (maks. 8.000 karakter), dan konfigurasi fitur harus valid.' }); return;
    }
    const result = await pool.query(`UPDATE wa_feature_templates SET is_enabled=CASE WHEN feature_key IN ('WELCOME_MEMBER','ORDER_LOYALTY','RESERVATION_REMINDER') THEN FALSE ELSE $2 END,message_template=$3,trigger_config=$4::jsonb,updated_at=NOW() WHERE id=$1 RETURNING *`, [id, is_enabled, message_template, JSON.stringify(trigger_config)]);
    if (!result.rowCount) { res.status(404).json({ success: false, message: 'Fitur tidak ditemukan.' }); return; }
    res.json({ success: true, data: result.rows[0], message: 'Template fitur disimpan.' });
  } catch (err) { next(err); }
}

export async function createAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const label = String(req.body?.label || '').trim();
    const authMode = req.body?.authMode === 'PAIRING_CODE' ? 'PAIRING_CODE' : 'QR';
    const phone = req.body?.pairingPhone ? normalizeIndoPhone(req.body.pairingPhone) : null;
    if (!label || label.length > 100 || (authMode === 'PAIRING_CODE' && !phone)) { res.status(400).json({ success: false, message: 'Nama akun wajib diisi; pairing code memerlukan nomor format 628xxxxxxxxxx.' }); return; }
    const result = await pool.query(`INSERT INTO wa_accounts (label,auth_mode,pairing_phone,role_scope,daily_limit,sort_order) VALUES ($1,$2,$3,$4,$5,(SELECT COALESCE(MAX(sort_order),0)+1 FROM wa_accounts)) RETURNING id,label,auth_mode,status`, [label, authMode, phone, req.body?.roleScope === 'TRANSACTIONAL' ? 'TRANSACTIONAL' : 'FOLLOWUP', Math.min(200, Math.max(1, Number(req.body?.dailyLimit) || 60))]);
    res.status(201).json({ success: true, data: result.rows[0], message: 'Akun dibuat. Hubungkan untuk menampilkan QR atau pairing code.' });
  } catch (err) { next(err); }
}

export async function updateAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { label, isActive, dailyLimit, roleScope, authMode, pairingPhone } = req.body || {};
    const phone = pairingPhone ? normalizeIndoPhone(pairingPhone) : null;
    if (label !== undefined && (typeof label !== 'string' || !label.trim() || label.length > 100)) { res.status(400).json({ success: false, message: 'Nama akun tidak valid.' }); return; }
    const result = await pool.query(`UPDATE wa_accounts SET label=COALESCE($2,label), is_active=COALESCE($3,is_active), daily_limit=COALESCE($4,daily_limit), role_scope=COALESCE($5,role_scope), auth_mode=COALESCE($6,auth_mode), pairing_phone=COALESCE($7,pairing_phone), updated_at=NOW() WHERE id=$1 RETURNING id,label,phone_number,role_scope,auth_mode,pairing_phone,status,daily_limit,is_active`, [req.params.id, label?.trim() || null, typeof isActive === 'boolean' ? isActive : null, Number.isInteger(dailyLimit) && dailyLimit >= 1 && dailyLimit <= 200 ? dailyLimit : null, ['ALL','TRANSACTIONAL','FOLLOWUP'].includes(roleScope) ? roleScope : null, ['QR','PAIRING_CODE'].includes(authMode) ? authMode : null, phone]);
    if (!result.rowCount) { res.status(404).json({ success: false, message: 'Akun tidak ditemukan.' }); return; }
    res.json({ success: true, data: result.rows[0] });
  } catch (err) { next(err); }
}

export async function deleteAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { const id = String(req.params.id); await disconnectWaAccount(id, true); const result = await pool.query('DELETE FROM wa_accounts WHERE id=$1', [id]); if (!result.rowCount) { res.status(404).json({ success: false, message: 'Akun tidak ditemukan.' }); return; } res.json({ success: true, message: 'Akun dan kredensial tertaut dihapus.' }); }
  catch (err) { next(err); }
}

export async function connectAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { await connectWaAccount(String(req.params.id), req.body?.pairingPhone); res.json({ success: true, data: { status: 'CONNECTING' }, message: 'Proses koneksi dimulai.' }); }
  catch (err: any) { res.status(400).json({ success: false, message: err?.message || 'Tidak dapat memulai koneksi.' }); }
}

export async function getConnection(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { const id = String(req.params.id); const row = (await pool.query('SELECT status,last_error,phone_number,auth_mode FROM wa_accounts WHERE id=$1', [id])).rows[0]; if (!row) { res.status(404).json({ success: false, message: 'Akun tidak ditemukan.' }); return; } const code = String(row.last_error || '').startsWith('PAIRING_CODE:') ? String(row.last_error).slice(13) : null; res.json({ success: true, data: { ...row, qr: getWaQr(id), pairingCode: code, last_error: code ? null : row.last_error } }); }
  catch (err) { next(err); }
}

export async function disconnectAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { await disconnectWaAccount(String(req.params.id), Boolean(req.body?.logout)); res.json({ success: true, message: 'Koneksi WhatsApp diputus.' }); } catch (err) { next(err); }
}

export async function getLogs(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const period = String(req.query.period || 'today');
    let since: Date;
    if (req.query.from) since = new Date(String(req.query.from));
    else if (period === 'week') since = new Date(Date.now() - 7 * 86400000);
    else if (period === 'month') since = new Date(Date.now() - 30 * 86400000);
    else since = new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())}T00:00:00+07:00`);
    const until = req.query.to ? new Date(String(req.query.to)) : new Date();
    if (!Number.isFinite(since.getTime()) || !Number.isFinite(until.getTime()) || since > until) { res.status(400).json({ success: false, message: 'Rentang tanggal tidak valid.' }); return; }
    const params: any[] = [since.toISOString(), until.toISOString()];
    let filter = 'created_at >= $1 AND created_at <= $2';
    if (req.query.status && req.query.status !== 'ALL') { params.push(String(req.query.status)); filter += ` AND status=$${params.length}`; }
    if (req.query.search) { params.push(`%${String(req.query.search).slice(0,80)}%`); filter += ` AND (target_phone ILIKE $${params.length} OR customer_name_snapshot ILIKE $${params.length} OR message_body ILIKE $${params.length})`; }
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const result = await pool.query(`SELECT id,account_id,account_label_snapshot,customer_id,customer_name_snapshot,target_phone,feature_key,direction,message_body,status,error_message,skip_reason,scheduled_for,sent_at,created_at FROM wa_message_logs WHERE ${filter} ORDER BY created_at DESC LIMIT ${limit}`, params);
    res.json({ success: true, data: result.rows });
  } catch (err) { next(err); }
}

export async function getConsentCustomers(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { const result = await pool.query(`SELECT id,name,phone_number,tier,wa_opt_in,wa_opt_out,wa_opt_in_categories,wa_opt_in_at,wa_opt_in_source FROM customers WHERE name ILIKE $1 OR phone_number ILIKE $1 ORDER BY name LIMIT 100`, [`%${String(req.query.search || '').slice(0,80)}%`]); res.json({ success: true, data: result.rows }); } catch (err) { next(err); }
}

export async function updateConsent(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { const { optIn, categories, source } = req.body || {}; if (typeof optIn !== 'boolean' || !Array.isArray(categories) || categories.some((c: unknown) => !['TRANSACTIONAL','PROMO'].includes(String(c))) || (optIn && (!categories.length || !['IN_STORE','QR_FORM','WEBSITE','WHATSAPP','OTHER'].includes(source)))) { res.status(400).json({ success: false, message: 'Pilih kategori dan sumber persetujuan yang valid.' }); return; }
    const result = await pool.query(`UPDATE customers SET wa_opt_in=$2, wa_opt_out=NOT $2, wa_opt_in_at=CASE WHEN $2 THEN NOW() ELSE NULL END, wa_opt_in_source=CASE WHEN $2 THEN $4 ELSE NULL END, wa_opt_in_recorded_by=CASE WHEN $2 THEN $5 ELSE NULL END, wa_opt_out_at=CASE WHEN $2 THEN NULL ELSE NOW() END, wa_opt_in_categories=$3 WHERE id=$1 RETURNING id,name,wa_opt_in,wa_opt_out,wa_opt_in_categories,wa_opt_in_at,wa_opt_in_source`, [req.params.id,optIn,categories,source || null,req.user?.id || null]);
    if (!result.rowCount) { res.status(404).json({ success: false, message: 'Pelanggan tidak ditemukan.' }); return; } res.json({ success: true, data: result.rows[0] });
  } catch (err) { next(err); }
}

export async function launchCampaign(req: Request, res: Response, next: NextFunction): Promise<void> {
  try { const { featureKey, messageTemplate, customerIds, accountId, confirmOptInOnly } = req.body || {}; if (confirmOptInOnly !== true || !Array.isArray(customerIds) || customerIds.length === 0 || customerIds.length > 5000 || (messageTemplate !== undefined && (typeof messageTemplate !== 'string' || messageTemplate.length > 8000))) { res.status(400).json({ success: false, message: 'Pilih member, gunakan template maksimal 8.000 karakter, dan konfirmasi hanya member yang menyetujui.' }); return; }
    const queued = await sendCampaign(String(featureKey || ''), messageTemplate, customerIds, accountId || undefined); res.status(202).json({ success: true, data: { queued }, message: `${queued} pesan masuk antrean untuk member yang menyetujui.` });
  } catch (err: any) { res.status(400).json({ success: false, message: err?.message || 'Kampanye gagal dibuat.' }); }
}
