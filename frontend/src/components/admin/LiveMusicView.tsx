'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Music2, Plus, RefreshCw, Banknote, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { DatePicker } from '@/components/ui/date-picker';

const money = (value: unknown) => `Rp ${Number(value || 0).toLocaleString('id-ID')}`;
const dateTime = (value: string) => new Date(value).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
const localDateInput = (date: Date) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
const localTimeInput = (date: Date) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
const jakartaIso = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`).toISOString();

export function LiveMusicView() {
  const [events, setEvents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [performerName, setPerformerName] = useState('');
  const [startDate, setStartDate] = useState(() => localDateInput(new Date()));
  const [startTime, setStartTime] = useState(() => localTimeInput(new Date()));
  const [endDate, setEndDate] = useState(() => localDateInput(new Date(Date.now() + 2 * 60 * 60 * 1000)));
  const [endTime, setEndTime] = useState(() => localTimeInput(new Date(Date.now() + 2 * 60 * 60 * 1000)));
  const [shareRate, setShareRate] = useState('');
  const [paying, setPaying] = useState<any>(null);
  const [channel, setChannel] = useState<'CASH' | 'NON_CASH'>('CASH');
  const [receiptUrl, setReceiptUrl] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await api.liveMusic.getEvents();
      setEvents(result.data || []);
      setMessage('');
    } catch (err: any) { setMessage(err.message || 'Gagal memuat acara.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!startDate || !startTime || !endDate || !endTime) {
      setMessage('Tanggal dan jam mulai serta selesai wajib diisi.');
      return;
    }
    setBusy(true); setMessage('');
    try {
      await api.liveMusic.createEvent({ performerName, startsAt: jakartaIso(startDate, startTime), endsAt: jakartaIso(endDate, endTime), shareRate: Number(shareRate) });
      setPerformerName(''); setShareRate(''); await load(); setMessage('Acara berhasil dibuat.');
    } catch (err: any) { setMessage(err.message || 'Gagal membuat acara.'); }
    finally { setBusy(false); }
  };

  const uploadReceipt = async (file?: File) => {
    if (!file) return;
    setBusy(true); setMessage('Mengunggah bukti pembayaran…');
    try {
      const image = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('Berkas tidak dapat dibaca.')); reader.readAsDataURL(file);
      });
      const result = await api.shifts.uploadReceipt({ image, filename: file.name });
      setReceiptUrl(result.data.url); setMessage('Bukti pembayaran siap.');
    } catch (err: any) { setMessage(err.message || 'Gagal mengunggah bukti.'); }
    finally { setBusy(false); }
  };

  const pay = async () => {
    if (!paying || !receiptUrl) return;
    setBusy(true); setMessage('');
    try {
      await api.liveMusic.payEvent(paying.id, { amount: Number(paying.current_share_amount), paymentChannel: channel, receiptUrl });
      setPaying(null); setReceiptUrl(''); await load(); setMessage('Pembayaran dicatat sebagai pengeluaran kas dan hasil acara dikunci.');
    } catch (err: any) { setMessage(err.message || 'Gagal mencatat pembayaran.'); await load(); }
    finally { setBusy(false); }
  };

  const cancel = async (event: any) => {
    if (!window.confirm(`Batalkan acara live music ${event.performer_name}?`)) return;
    setBusy(true);
    try { await api.liveMusic.cancelEvent(event.id); await load(); }
    catch (err: any) { setMessage(err.message || 'Gagal membatalkan acara.'); }
    finally { setBusy(false); }
  };

  const inputStyle = { width: '100%', height: 36, padding: '0 10px', border: '1px solid #d1d5db', borderRadius: 8, background: '#fff', color: '#1c2826', fontSize: '12.5px', boxSizing: 'border-box' as const };
  const labelStyle = { display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: 6 };
  const cardStyle = { background: '#fff', border: '1px solid #e3e8e1', borderRadius: 16, padding: 20 };

  return <main style={{ padding: '28px 30px', maxWidth: 1200, margin: '0 auto', width: '100%' }}>
    <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, marginBottom: 24 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}><Music2 size={28} color="#57695b" /><div><h1 style={{ margin: 0, fontSize: 25 }}>Live Music</h1><p style={{ margin: '5px 0 0', color: '#69756d' }}>Atur acara, lihat dasar bagi hasil, dan catat pembayarannya.</p></div></div>
      <button onClick={() => { setLoading(true); void load(); }} style={{ ...inputStyle, width: 'auto', display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}><RefreshCw size={16} /> Muat ulang</button>
    </header>

    <section style={{ ...cardStyle, marginBottom: 22 }}>
      <h2 style={{ fontSize: 18, margin: '0 0 16px' }}>Buat acara</h2>
      <form onSubmit={create} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 14, alignItems: 'end' }}>
        <div>
          <label style={labelStyle}>Nama performer</label>
          <input required maxLength={160} value={performerName} onChange={e => setPerformerName(e.target.value)} style={inputStyle} />
        </div>
        <div>
          <label style={labelStyle}>Mulai</label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 96px', gap: 6 }}>
            <DatePicker value={startDate} onChange={setStartDate} placeholder="Tanggal" fullWidth align="left" />
            <input required type="time" value={startTime} onChange={e => setStartTime(e.target.value)} style={inputStyle} />
          </div>
        </div>
        <div>
          <label style={labelStyle}>Selesai</label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 96px', gap: 6 }}>
            <DatePicker value={endDate} onChange={setEndDate} placeholder="Tanggal" fullWidth align="left" />
            <input required type="time" value={endTime} onChange={e => setEndTime(e.target.value)} style={inputStyle} />
          </div>
        </div>
        <div>
          <label style={labelStyle}>Bagi hasil (%)</label>
          <input required type="number" min="0.01" max="100" step="0.01" value={shareRate} onChange={e => setShareRate(e.target.value)} style={inputStyle} />
        </div>
        <button disabled={busy} type="submit" style={{ height: 36, padding: '0 14px', background: '#57695b', border: 0, color: '#fff', borderRadius: 8, display: 'flex', gap: 8, justifyContent: 'center', alignItems: 'center', cursor: 'pointer', fontSize: '13px', fontWeight: 600 }}><Plus size={17} /> Simpan acara</button>
      </form>
      <p style={{ color: '#69756d', fontSize: 12, margin: '12px 0 0' }}>Waktu acara menggunakan WIB (Asia/Jakarta).</p>
      <p style={{ color: '#69756d', fontSize: 12, lineHeight: 1.6, marginBottom: 0 }}>Dasar hitung: nilai transaksi PAID dalam periode acara, setelah diskon dan termasuk pajak/biaya layanan sebagaimana tersimpan. Transaksi yang dibayar di luar periode tidak dihitung; transaksi VOID dibuang seluruhnya.</p>
    </section>

    {message && <p role="status" style={{ padding: 12, background: '#f0f4ef', borderRadius: 10, color: '#344738' }}>{message}</p>}
    <section style={{ display: 'grid', gap: 14 }}>
      {loading ? <p>Memuat acara…</p> : events.length === 0 ? <div style={cardStyle}>Belum ada acara live music.</div> : events.map(event => <article key={event.id} style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 14 }}>
          <div><h2 style={{ margin: '0 0 5px', fontSize: 19 }}>{event.performer_name}</h2><div style={{ color: '#69756d', fontSize: 13 }}>{dateTime(event.starts_at)} – {dateTime(event.ends_at)}</div><div style={{ marginTop: 7, fontSize: 13 }}>Status: <b>{event.status === 'OPEN' ? 'Belum dibayar' : event.status === 'PAID' ? 'Sudah dibayar' : 'Dibatalkan'}</b> · Bagi hasil {Number(event.share_rate)}%</div></div>
          <div style={{ textAlign: 'right' }}><div style={{ fontSize: 12, color: '#69756d' }}>Omzet dasar · {event.order_count} transaksi</div><strong>{money(event.status === 'PAID' ? event.payout_basis_amount : event.current_basis_amount)}</strong><div style={{ fontSize: 12, color: '#69756d', marginTop: 8 }}>{event.status === 'PAID' ? 'Dibayarkan' : 'Estimasi bagi hasil'}</div><strong style={{ fontSize: 20, color: '#57695b' }}>{money(event.status === 'PAID' ? event.payout_amount : event.current_share_amount)}</strong></div>
        </div>
        {event.status === 'PAID' && Number(event.basis_adjustment_after_payout) !== 0 && <p style={{ color: '#8a5a14', marginBottom: 0 }}>Perubahan transaksi setelah pembayaran mengubah basis sebesar {money(event.basis_adjustment_after_payout)}. Pembayaran tetap terkunci; selisih memerlukan tindak lanjut owner.</p>}
        {event.status === 'OPEN' && <div style={{ display: 'flex', gap: 10, marginTop: 16 }}><button onClick={() => { setPaying(event); setReceiptUrl(''); }} disabled={busy} style={{ padding: '9px 13px', border: 0, borderRadius: 9, background: '#57695b', color: '#fff', display: 'flex', gap: 7, alignItems: 'center', cursor: 'pointer' }}><Banknote size={16} /> Catat pembayaran</button><button onClick={() => void cancel(event)} disabled={busy} style={{ padding: '9px 13px', border: '1px solid #ead7d5', borderRadius: 9, background: '#fff', color: '#9d4038', display: 'flex', gap: 7, alignItems: 'center', cursor: 'pointer' }}><XCircle size={16} /> Batalkan acara</button></div>}
      </article>)}
    </section>

    {paying && <div role="dialog" aria-modal="true" aria-label="Catat pembayaran bagi hasil" style={{ position: 'fixed', inset: 0, zIndex: 100, background: '#13201dcc', display: 'grid', placeItems: 'center', padding: 18 }}><div style={{ ...cardStyle, width: 'min(100%, 480px)' }}>
      <h2 style={{ marginTop: 0 }}>Pembayaran bagi hasil</h2><p>{paying.performer_name} · {Number(paying.share_rate)}%</p><p>Omzet dasar: <b>{money(paying.current_basis_amount)}</b><br />Jumlah dibayar: <b>{money(paying.current_share_amount)}</b></p>
      <label>Saluran pembayaran<select value={channel} onChange={e => setChannel(e.target.value as 'CASH' | 'NON_CASH')} style={{ ...inputStyle, display: 'block', marginTop: 6 }}><option value="CASH">Tunai (mengurangi saldo laci)</option><option value="NON_CASH">Non-tunai</option></select></label>
      <label style={{ display: 'block', marginTop: 14 }}>Foto bukti pembayaran<input type="file" accept="image/*" onChange={e => void uploadReceipt(e.target.files?.[0])} style={{ display: 'block', marginTop: 7 }} /></label>
      {receiptUrl && <p style={{ color: '#2e6d42', fontSize: 13 }}>Bukti berhasil diunggah.</p>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 9, marginTop: 22 }}><button onClick={() => setPaying(null)} style={{ padding: '10px 14px', borderRadius: 9, border: '1px solid #d9dfd7', background: '#fff' }}>Kembali</button><button disabled={busy || !receiptUrl} onClick={() => void pay()} style={{ padding: '10px 14px', borderRadius: 9, border: 0, background: '#57695b', color: '#fff', opacity: busy || !receiptUrl ? .5 : 1 }}>Konfirmasi & catat kas keluar</button></div>
    </div></div>}
  </main>;
}
