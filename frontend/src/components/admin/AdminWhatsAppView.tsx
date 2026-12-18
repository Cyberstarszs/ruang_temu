'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { Check, CircleAlert, Clock3, Link2, LoaderCircle, MessageCircle, Plus, RefreshCw, Send, Settings2, Smartphone, Trash2, UsersRound } from 'lucide-react';
import QRCode from 'qrcode';
import { useAuth } from '@/context/AuthContext';

type Tab = 'overview' | 'accounts' | 'features' | 'members' | 'history';
const tabs: Array<{ id: Tab; label: string; icon: typeof MessageCircle }> = [
  { id: 'overview', label: 'Ringkasan', icon: MessageCircle },
  { id: 'accounts', label: 'Nomor', icon: Smartphone },
  { id: 'features', label: 'Fitur & pesan', icon: Settings2 },
  { id: 'members', label: 'Persetujuan member', icon: UsersRound },
  { id: 'history', label: 'Riwayat', icon: Clock3 },
];
const fieldStyle: React.CSSProperties = { width: '100%', padding: '10px 12px', border: '1px solid #dce2db', borderRadius: 9, background: '#fff', color: '#26352d', font: 'inherit', boxSizing: 'border-box' };
const primaryButton: React.CSSProperties = { border: 0, borderRadius: 9, padding: '10px 14px', color: '#fff', background: '#57695b', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 7 };

function formatDate(value?: string | null) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' }).format(new Date(value));
}

export function AdminWhatsAppView() {
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>('overview');
  const [data, setData] = useState<any>({ accounts: [], features: [], stats: {}, settings: {} });
  const [logs, setLogs] = useState<any[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [period, setPeriod] = useState('today');
  const [logStatus, setLogStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedAccount, setSelectedAccount] = useState('');
  const [connection, setConnection] = useState<any>(null);
  const [newLabel, setNewLabel] = useState('');
  const [authMode, setAuthMode] = useState('QR');
  const [pairingPhone, setPairingPhone] = useState('');
  const [campaignFeature, setCampaignFeature] = useState('');
  const [campaignText, setCampaignText] = useState('');
  const [consentSource, setConsentSource] = useState('');
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);

  const refresh = useCallback(async () => {
    const result = await api.whatsapp.getOverview();
    setData(result.data || { accounts: [], features: [], stats: {}, settings: {} });
  }, []);

  const refreshLogs = useCallback(async () => {
    const result = await api.whatsapp.getLogs({ period, status: logStatus, search, limit: '100' });
    setLogs(result.data || []);
  }, [period, logStatus, search]);

  const refreshMembers = useCallback(async () => {
    const result = await api.whatsapp.getCustomers(search);
    setMembers(result.data || []);
  }, [search]);

  useEffect(() => { void refresh().catch((e) => setNotice(e.message)); }, [refresh]);
  useEffect(() => { if (tab === 'history') void refreshLogs().catch((e) => setNotice(e.message)); }, [tab, refreshLogs]);
  useEffect(() => { if (tab === 'members') void refreshMembers().catch((e) => setNotice(e.message)); }, [tab, refreshMembers]);
  useEffect(() => {
    if (!selectedAccount) { setConnection(null); return; }
    let active = true;
    const poll = async () => { try { const result = await api.whatsapp.getConnection(selectedAccount); if (active) setConnection(result.data); } catch {} };
    void poll();
    const timer = window.setInterval(poll, 2500);
    return () => { active = false; window.clearInterval(timer); };
  }, [selectedAccount]);

  const run = async (fn: () => Promise<any>, success?: string) => {
    setBusy(true); setNotice('');
    try { const result = await fn(); if (success) setNotice(success); await refresh(); return result; }
    catch (e: any) { setNotice(e?.message || 'Permintaan gagal.'); return null; }
    finally { setBusy(false); }
  };
  const settings = data.settings || {};
  const activeAccounts = useMemo(() => (data.accounts || []).filter((a: any) => a.status === 'CONNECTED').length, [data.accounts]);

  const createAccount = async () => {
    if (!newLabel.trim()) return setNotice('Nama nomor wajib diisi.');
    const result = await run(() => api.whatsapp.createAccount({ label: newLabel.trim(), authMode: authMode === 'PAIRING_CODE' ? authMode : 'QR', pairingPhone: authMode === 'PAIRING_CODE' ? pairingPhone : undefined }), 'Nomor ditambahkan.');
    if (result?.data?.id) setSelectedAccount(result.data.id);
    setNewLabel('');
  };

  const startConnection = async (id: string) => {
    setSelectedAccount(id);
    await run(() => api.whatsapp.connectAccount(id), 'Proses koneksi dimulai.');
  };

  const changeConsent = async (member: any, optIn: boolean) => {
    if (optIn && !consentSource) return setNotice('Pilih sumber persetujuan yang sudah diberikan pelanggan.');
    const categories = optIn ? (member.wa_opt_in_categories?.length ? member.wa_opt_in_categories : ['PROMO']) : [];
    await run(() => api.whatsapp.updateConsent(member.id, optIn, categories, optIn ? consentSource : undefined));
    await refreshMembers();
  };

  const sendCampaign = async () => {
    if (!campaignFeature || !selectedMembers.length) return setNotice('Pilih fitur pesan dan setidaknya satu member yang menyetujui.');
    if (!window.confirm(`Jadwalkan pesan ${campaignFeature} kepada ${selectedMembers.length} member terpilih yang telah menyetujui?`)) return;
    const result = await run(() => api.whatsapp.launchCampaign({ featureKey: campaignFeature, messageTemplate: campaignText || undefined, customerIds: selectedMembers, accountId: selectedAccount || undefined, confirmOptInOnly: true }));
    if (result) { setNotice(`${result.data?.queued || 0} pesan masuk antrean untuk member yang menyetujui.`); setSelectedMembers([]); setCampaignText(''); }
  };

  const card: React.CSSProperties = { background: '#fff', border: '1px solid #e6eae5', borderRadius: 14, padding: 18, boxShadow: '0 3px 12px rgba(32,48,38,.035)' };
  const label: React.CSSProperties = { display: 'block', fontSize: 12, fontWeight: 700, color: '#55635a', marginBottom: 6 };
  const activeFeature = data.features?.find((f: any) => f.feature_key === campaignFeature);

  if (user?.role !== 'OWNER') return <main style={{ padding: 32, color: '#26352d' }}>Halaman ini hanya dapat diakses Owner.</main>;

  return <main style={{ maxWidth: 1320, margin: '0 auto', padding: '28px clamp(16px, 3vw, 34px) 48px', color: '#26352d' }}>
    <header style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, marginBottom: 22 }}>
      <div><div style={{ color: '#68786d', fontSize: 12, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase' }}>Otomasi pelanggan</div><h1 style={{ fontSize: 26, margin: '5px 0 7px', letterSpacing: '-.03em' }}>Bot WhatsApp</h1><p style={{ margin: 0, color: '#748078', fontSize: 14 }}>Kelola nomor tertaut, persetujuan follow-up, template, dan riwayat pesan.</p></div>
      <button type="button" onClick={() => void run(refresh)} style={{ ...primaryButton, background: '#fff', color: '#435449', border: '1px solid #dce2db' }} aria-label="Muat ulang data"><RefreshCw size={16} /> Muat ulang</button>
    </header>
    <section style={{ background: '#fff9e9', border: '1px solid #f0dfaf', color: '#725b23', borderRadius: 11, padding: '11px 14px', fontSize: 12.5, lineHeight: 1.55, marginBottom: 18 }}><b>Catatan akun:</b> Baileys menghubungkan perangkat melalui WhatsApp Web dan bukan API resmi WhatsApp Business. Hubungi hanya member yang sudah menyetujui pesan; hentikan pengiriman saat ada permintaan berhenti atau kegagalan berulang.</section>
    {notice && <div role="status" style={{ ...card, padding: '11px 14px', marginBottom: 14, display: 'flex', gap: 9, alignItems: 'center', color: notice.includes('gagal') || notice.includes('wajib') || notice.includes('Pilih') ? '#963f36' : '#365542', fontSize: 13 }}><CircleAlert size={16} />{notice}</div>}
    <nav aria-label="Menu bot WhatsApp" style={{ display: 'flex', gap: 6, overflowX: 'auto', borderBottom: '1px solid #e3e8e2', marginBottom: 20 }}>
      {tabs.map((item) => { const Icon = item.icon; return <button type="button" key={item.id} onClick={() => setTab(item.id)} style={{ flex: '0 0 auto', display: 'flex', alignItems: 'center', gap: 7, border: 0, borderBottom: tab === item.id ? '2px solid #57695b' : '2px solid transparent', background: 'transparent', color: tab === item.id ? '#435449' : '#78837c', padding: '11px 12px', fontWeight: 700, cursor: 'pointer' }}><Icon size={16} />{item.label}</button>; })}
    </nav>
    {tab === 'members' && <div style={{ marginBottom: 12, maxWidth: 240 }}><label style={label}>Sumber persetujuan pelanggan</label><select aria-label="Sumber persetujuan" value={consentSource} onChange={(e) => setConsentSource(e.target.value)} style={fieldStyle}><option value="">Pilih sumber izin</option><option value="IN_STORE">Di toko</option><option value="QR_FORM">Form QR</option><option value="WEBSITE">Website</option><option value="WHATSAPP">Chat WhatsApp</option><option value="OTHER">Lainnya</option></select></div>}
    {tab === 'history' && <div style={{ marginBottom: 12, maxWidth: 200 }}><label style={label}>Status pesan</label><select aria-label="Filter status pesan" value={logStatus} onChange={(e) => setLogStatus(e.target.value)} style={fieldStyle}><option value="ALL">Semua status</option><option value="SENT">Terkirim</option><option value="QUEUED">Antrean</option><option value="FAILED">Gagal</option><option value="SKIPPED">Dilewati</option></select></div>}
    {tab === 'overview' && <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 12, marginBottom: 18 }}>
        {[['Nomor terhubung', `${activeAccounts} / ${data.accounts?.length || 0}`], ['Terkirim hari ini', data.stats?.today || 0], ['Dalam antrean', data.stats?.queued || 0], ['Gagal 7 hari', data.stats?.failed || 0]].map(([title, value]) => <div key={title} style={card}><div style={{ color: '#7b877e', fontSize: 12 }}>{title}</div><strong style={{ display: 'block', fontSize: 25, marginTop: 7 }}>{value}</strong></div>)}
      </div>
      <div style={{ ...card, marginBottom: 14 }}><h2 style={{ fontSize: 16, margin: '0 0 14px' }}>Status pengiriman</h2><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 12 }}><div><span style={label}>Bot aktif</span><select value={String(settings.bot_enabled ?? true)} onChange={(e) => void run(() => api.whatsapp.saveSettings({ bot_enabled: e.target.value === 'true' }), 'Pengaturan disimpan.')} style={fieldStyle}><option value="true">Aktif</option><option value="false">Dijeda</option></select></div><div><span style={label}>Jam tenang</span><select value={String(settings.quiet_hours_enabled ?? true)} onChange={(e) => void run(() => api.whatsapp.saveSettings({ quiet_hours_enabled: e.target.value === 'true' }), 'Pengaturan disimpan.')} style={fieldStyle}><option value="true">Aktif (21.00–08.30 WIB)</option><option value="false">Nonaktif</option></select></div><div><span style={label}>Batas jeda antar pesan (detik)</span><div style={{ display: 'flex', gap: 8 }}><input aria-label="Jeda minimum detik" type="number" min="1" max="3600" defaultValue={settings.min_delay_seconds || 12} id="wa-min-delay" style={fieldStyle} /><input aria-label="Jeda maksimum detik" type="number" min="1" max="3600" defaultValue={settings.max_delay_seconds || 25} id="wa-max-delay" style={fieldStyle} /><button type="button" style={primaryButton} onClick={() => { const min = Number((document.getElementById('wa-min-delay') as HTMLInputElement)?.value); const max = Number((document.getElementById('wa-max-delay') as HTMLInputElement)?.value); void run(() => api.whatsapp.saveSettings({ min_delay_seconds: min, max_delay_seconds: max }), 'Jeda tersimpan.'); }}>Simpan</button></div></div></div></div>
      <div style={card}><h2 style={{ fontSize: 16, margin: '0 0 12px' }}>Fitur tersedia</h2>{data.features?.map((feature: any) => <div key={feature.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: '1px solid #edf0ec' }}><div><b style={{ fontSize: 13 }}>{feature.title}</b><div style={{ color: '#7b877e', fontSize: 12, marginTop: 3 }}>{feature.description}</div></div><span style={{ borderRadius: 99, background: feature.is_enabled ? '#e9f4ec' : '#f1f2f0', color: feature.is_enabled ? '#3b704d' : '#727b74', padding: '5px 9px', fontSize: 11, fontWeight: 700 }}>{feature.is_enabled ? 'Aktif' : 'Nonaktif'}</span></div>)}</div>
    </>}
    {tab === 'accounts' && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 350px), 1fr))', gap: 14 }}>
      <section style={card}><h2 style={{ fontSize: 16, margin: '0 0 14px' }}>Tambah nomor</h2><label style={label}>Nama nomor</label><input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="Contoh: WhatsApp Kafe" style={fieldStyle} /><label style={{ ...label, marginTop: 13 }}>Metode masuk</label><select value={authMode} onChange={(e) => setAuthMode(e.target.value)} style={fieldStyle}><option value="QR">Pindai QR</option><option value="PAIRING_CODE">Kode pairing</option></select>{authMode === 'PAIRING_CODE' && <><label style={{ ...label, marginTop: 13 }}>Nomor WhatsApp</label><input value={pairingPhone} onChange={(e) => setPairingPhone(e.target.value)} placeholder="628xxxxxxxxxx" style={fieldStyle} /> <small style={{ color: '#7a857e' }}>Gunakan kode negara, tanpa tanda +.</small></>}<button type="button" disabled={busy} onClick={() => void createAccount()} style={{ ...primaryButton, marginTop: 16 }}><Plus size={16} /> Tambahkan nomor</button><p style={{ color: '#768178', fontSize: 12, lineHeight: 1.55 }}>Setiap nomor memiliki batas kirim harian sendiri. Data sesi tersimpan di database aplikasi.</p></section>
      <section style={card}><h2 style={{ fontSize: 16, margin: '0 0 14px' }}>Nomor tertaut</h2>{(data.accounts || []).length === 0 && <p style={{ color: '#7b877e', fontSize: 13 }}>Belum ada nomor WhatsApp.</p>}{data.accounts?.map((account: any) => <article key={account.id} style={{ border: '1px solid #e8ece7', borderRadius: 11, padding: 13, marginBottom: 10 }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}><div><b>{account.label}</b><div style={{ color: '#78847b', fontSize: 12, marginTop: 4 }}>{account.phone_number || 'Belum ditautkan'} · {account.sent_today || 0}/{account.daily_limit} hari ini</div></div><span style={{ color: account.status === 'CONNECTED' ? '#34734b' : '#8b7560', fontSize: 11, fontWeight: 800 }}>{account.status}</span></div><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}><button type="button" style={primaryButton} onClick={() => void startConnection(account.id)}><Link2 size={15} />{account.status === 'CONNECTED' ? 'Lihat koneksi' : 'Hubungkan'}</button><button type="button" style={{ ...primaryButton, background: '#eef1ed', color: '#4d5b51' }} onClick={() => { setSelectedAccount(account.id); void run(() => api.whatsapp.disconnectAccount(account.id)); }}>Putuskan</button><button type="button" aria-label={`Hapus ${account.label}`} style={{ ...primaryButton, background: '#fff0ed', color: '#a34a40' }} onClick={() => { if (window.confirm(`Hapus koneksi ${account.label} dan kredensial tertaut?`)) void run(() => api.whatsapp.deleteAccount(account.id), 'Nomor dihapus.'); }}><Trash2 size={15} /></button></div>{selectedAccount === account.id && connection && <div style={{ marginTop: 13, borderTop: '1px solid #e8ece7', paddingTop: 12 }}>{connection.qr && <QRCodeImage value={connection.qr} />}{connection.pairingCode && <div><small>Kode pairing</small><strong style={{ display: 'block', fontSize: 24, letterSpacing: '.12em', marginTop: 5 }}>{connection.pairingCode}</strong><small>Masukkan kode ini pada menu Perangkat tertaut di WhatsApp.</small></div>}{connection.last_error && <p style={{ color: '#a34a40', fontSize: 12 }}>{connection.last_error}</p>}</div>}</article>)}</section>
    </div>}
    {tab === 'features' && <><p style={{ color: '#6f7c72', fontSize: 12, margin: '0 0 2px' }}>Follow-up member pasif dan auto-reply sudah berjalan. Sambutan member baru, poin transaksi, dan pengingat reservasi masih berupa template dan nonaktif.</p><div style={{ display: 'grid', gap: 12 }}>{data.features?.map((feature: any) => <FeatureEditor key={feature.id} feature={feature} onSave={(payload) => run(() => api.whatsapp.saveFeature(feature.id, payload), 'Fitur dan template disimpan.')} />)}</div></>}
    {tab === 'members' && <section style={card}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}><div><h2 style={{ fontSize: 16, margin: 0 }}>Persetujuan WhatsApp member</h2><p style={{ color: '#7b877e', fontSize: 12, margin: '5px 0 0' }}>Status awal nonaktif. Catat izin yang diberikan pelanggan sebelum mengaktifkan.</p></div><div style={{ display: 'flex', gap: 8 }}><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari nama atau nomor" style={{ ...fieldStyle, maxWidth: 280 }} /><button type="button" style={{ ...primaryButton, whiteSpace: 'nowrap' }} onClick={() => setTab('overview')}>Pilih {selectedMembers.length} member</button></div></div><div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}><thead><tr>{['Pilih', 'Member', 'Nomor', 'Kategori', 'Persetujuan', 'Tindakan'].map((h) => <th key={h} style={{ textAlign: 'left', padding: 10, color: '#748078', borderBottom: '1px solid #e8ece7' }}>{h}</th>)}</tr></thead><tbody>{members.map((m) => { const optedIn = m.wa_opt_in && !m.wa_opt_out; return <tr key={m.id}><td style={{ padding: 10, borderBottom: '1px solid #edf0ec' }}><input aria-label={`Pilih ${m.name}`} type="checkbox" disabled={!optedIn} checked={selectedMembers.includes(m.id)} onChange={(e) => setSelectedMembers((prev) => e.target.checked ? [...new Set([...prev, m.id])] : prev.filter((id) => id !== m.id))} /></td><td style={{ padding: 10, borderBottom: '1px solid #edf0ec' }}>{m.name}<small style={{ display: 'block', color: '#89938c' }}>{m.tier}</small></td><td style={{ padding: 10, borderBottom: '1px solid #edf0ec' }}>{m.phone_number}</td><td style={{ padding: 10, borderBottom: '1px solid #edf0ec' }}>{(m.wa_opt_in_categories || []).join(', ') || '—'}</td><td style={{ padding: 10, borderBottom: '1px solid #edf0ec' }}>{optedIn ? 'Aktif' : 'Belum setuju'}<small style={{ display: 'block', color: '#89938c' }}>{formatDate(m.wa_opt_in_at)}</small></td><td style={{ padding: 10, borderBottom: '1px solid #edf0ec' }}><button type="button" onClick={() => void changeConsent(m, !optedIn)} style={{ ...primaryButton, padding: '7px 10px', background: optedIn ? '#f5ebe8' : '#e8f2eb', color: optedIn ? '#914d42' : '#3f704e' }}>{optedIn ? 'Cabut izin' : 'Catat izin'}</button></td></tr>; })}</tbody></table>{members.length === 0 && <p style={{ textAlign: 'center', color: '#7b877e', padding: 20 }}>Tidak ada member yang cocok.</p>}</div></section>}
    {tab === 'history' && <section style={card}><div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}><select aria-label="Filter periode" value={period} onChange={(e) => setPeriod(e.target.value)} style={{ ...fieldStyle, maxWidth: 180 }}><option value="today">Hari ini</option><option value="week">7 hari terakhir</option><option value="month">30 hari terakhir</option></select><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari member, nomor, isi pesan" style={{ ...fieldStyle, maxWidth: 340 }} /></div><div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 760, fontSize: 12.5 }}><thead><tr>{['Waktu', 'Member / nomor', 'Fitur', 'Status', 'Pesan'].map((h) => <th key={h} style={{ textAlign: 'left', padding: 10, color: '#748078', borderBottom: '1px solid #e8ece7' }}>{h}</th>)}</tr></thead><tbody>{logs.map((log) => <tr key={log.id}><td style={{ padding: 10, borderBottom: '1px solid #edf0ec', whiteSpace: 'nowrap' }}>{formatDate(log.sent_at || log.created_at)}</td><td style={{ padding: 10, borderBottom: '1px solid #edf0ec' }}>{log.customer_name_snapshot || '—'}<small style={{ display: 'block', color: '#89938c' }}>{log.target_phone}</small></td><td style={{ padding: 10, borderBottom: '1px solid #edf0ec' }}>{log.feature_key}</td><td style={{ padding: 10, borderBottom: '1px solid #edf0ec' }}>{log.status}{log.error_message && <small style={{ display: 'block', color: '#a34a40' }}>{log.error_message}</small>}</td><td style={{ padding: 10, borderBottom: '1px solid #edf0ec', maxWidth: 380, whiteSpace: 'pre-wrap' }}>{log.message_body}</td></tr>)}</tbody></table>{logs.length === 0 && <p style={{ textAlign: 'center', color: '#7b877e', padding: 20 }}>Belum ada riwayat pada periode ini.</p>}</div></section>}
    {tab === 'overview' && <section style={{ ...card, marginTop: 14 }}><h2 style={{ fontSize: 16, margin: '0 0 14px' }}>Kirim follow-up ke member yang menyetujui</h2><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 12 }}><div><label style={label}>Fitur pesan</label><select value={campaignFeature} onChange={(e) => { setCampaignFeature(e.target.value); const f = data.features?.find((x: any) => x.feature_key === e.target.value); setCampaignText(f?.message_template || ''); }} style={fieldStyle}><option value="">Pilih fitur</option>{data.features?.filter((f: any) => f.category === 'BROADCAST' && f.is_enabled).map((f: any) => <option key={f.id} value={f.feature_key}>{f.title}</option>)}</select></div><div><label style={label}>Nomor pengirim</label><select value={selectedAccount} onChange={(e) => setSelectedAccount(e.target.value)} style={fieldStyle}><option value="">Pilih nomor aktif otomatis</option>{data.accounts?.filter((a: any) => a.is_active && a.status === 'CONNECTED').map((a: any) => <option key={a.id} value={a.id}>{a.label} · {a.phone_number}</option>)}</select></div></div>{activeFeature && <><label style={{ ...label, marginTop: 13 }}>Pratinjau dan edit pesan</label><textarea value={campaignText} onChange={(e) => setCampaignText(e.target.value)} rows={5} style={{ ...fieldStyle, resize: 'vertical' }} /><p style={{ fontSize: 11, color: '#78847b' }}>Variabel: {'{{nama}}'}, {'{{tier}}'}, {'{{poin}}'}, {'{{kode_referal}}'}.</p><button type="button" disabled={busy} onClick={() => void sendCampaign()} style={primaryButton}><Send size={15} /> Jadwalkan ke {selectedMembers.length} member terpilih</button><button type="button" onClick={() => setTab('members')} style={{ ...primaryButton, marginLeft: 8, background: '#edf1ec', color: '#4d5b51' }}>Pilih member</button></>}</section>}
    {busy && <div aria-live="polite" style={{ position: 'fixed', right: 20, bottom: 20, background: '#26352d', color: '#fff', borderRadius: 10, padding: '10px 14px', display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}><LoaderCircle size={15} /> Menyimpan…</div>}
  </main>;
}

function FeatureEditor({ feature, onSave }: { feature: any; onSave: (payload: Record<string, unknown>) => Promise<any> }) {
  const [enabled, setEnabled] = useState(Boolean(feature.is_enabled));
  const [template, setTemplate] = useState(feature.message_template || '');
  const [keywords, setKeywords] = useState((feature.trigger_config?.keywords || []).join(', '));
  const [saving, setSaving] = useState(false);
  useEffect(() => { setEnabled(Boolean(feature.is_enabled)); setTemplate(feature.message_template || ''); setKeywords((feature.trigger_config?.keywords || []).join(', ')); }, [feature]);
  const save = async () => { setSaving(true); await onSave({ is_enabled: enabled, message_template: template, trigger_config: { ...(feature.trigger_config || {}), ...(feature.category === 'AUTOREPLY' ? { keywords: keywords.split(',').map((x: string) => x.trim()).filter(Boolean) } : {}) } }); setSaving(false); };
  return <article style={{ background: '#fff', border: '1px solid #e6eae5', borderRadius: 14, padding: 18 }}><div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}><div><h2 style={{ fontSize: 15, margin: 0 }}>{feature.title}</h2><p style={{ margin: '5px 0 12px', fontSize: 12, color: '#77837a' }}>{feature.description}</p></div><label style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Aktif</label></div>{feature.category === 'AUTOREPLY' && <><label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6 }}>Kata kunci, pisahkan dengan koma</label><input value={keywords} onChange={(e) => setKeywords(e.target.value)} style={{ width: '100%', padding: 10, border: '1px solid #dce2db', borderRadius: 9, marginBottom: 10, boxSizing: 'border-box' }} /></>}<label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6 }}>Template pesan</label><textarea value={template} onChange={(e) => setTemplate(e.target.value)} rows={feature.category === 'BROADCAST' ? 5 : 4} style={{ width: '100%', padding: 10, border: '1px solid #dce2db', borderRadius: 9, resize: 'vertical', font: 'inherit', boxSizing: 'border-box' }} /><div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', marginTop: 9 }}><small style={{ color: '#77837a' }}>Variabel tersedia: {'{{nama}}'}, {'{{tier}}'}, {'{{poin}}'}, {'{{kode_referal}}'}.</small><button disabled={saving} type="button" onClick={() => void save()} style={primaryButton}><Check size={15} />{saving ? 'Menyimpan' : 'Simpan'}</button></div></article>;
}

function QRCodeImage({ value }: { value: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => { let current = true; void QRCode.toDataURL(value, { width: 240, margin: 2 }).then((url) => { if (current) setSrc(url); }); return () => { current = false; }; }, [value]);
  return <div style={{ textAlign: 'center' }}><p style={{ fontSize: 12 }}>Pindai QR dari WhatsApp → Perangkat tertaut → Tautkan perangkat</p>{src ? <img alt="QR untuk menautkan WhatsApp" src={src} width="240" height="240" style={{ maxWidth: '100%' }} /> : <span style={{ color: '#78847b', fontSize: 12 }}>Menyiapkan QR…</span>}</div>;
}
