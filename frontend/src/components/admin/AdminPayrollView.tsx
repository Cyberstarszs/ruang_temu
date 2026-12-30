'use client';

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { Input } from '@/components/ui/input';
import { ShadcnSelect } from '@/components/ui/select';
import { Check, CircleAlert, LoaderCircle, RefreshCw, WalletCards } from 'lucide-react';

const money = (value: unknown) => `Rp ${Number(value || 0).toLocaleString('id-ID')}`;
const currentMonth = () => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  return `${parts.find((part) => part.type === 'year')?.value}-${parts.find((part) => part.type === 'month')?.value}`;
};
const monthLabel = (value: string) => {
  const [year, month] = value.slice(0, 7).split('-').map(Number);
  return new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' }).format(new Date(Date.UTC(year, month - 1, 1)));
};

export function AdminPayrollView() {
  const [month, setMonth] = useState(currentMonth);
  const [data, setData] = useState<any>({ employees: [], advances: [], periods: [], period: null, houseAccount: null });
  const [rates, setRates] = useState<Record<string, string>>({});
  const [edits, setEdits] = useState<Record<string, { commission: string; deduction: string }>>({});
  const [advanceEmployeeId, setAdvanceEmployeeId] = useState('');
  const [advanceAmount, setAdvanceAmount] = useState('');
  const [advanceDescription, setAdvanceDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    const result = await api.payroll.getOverview(month);
    const next = result.data || { employees: [], advances: [], periods: [], period: null, houseAccount: null };
    setData(next);
    setRates((previous) => {
      const updated = { ...previous };
      for (const employee of next.employees || []) {
        if (updated[employee.id] === undefined) updated[employee.id] = employee.hourly_rate == null ? '' : String(employee.hourly_rate);
      }
      return updated;
    });
    setEdits(Object.fromEntries((next.period?.items || []).map((item: any) => [item.id, {
      commission: String(item.commission_amount || 0),
      deduction: String(item.advance_deduction || 0),
    }])));
  }, [month]);

  useEffect(() => { void load().catch((error: any) => setNotice({ type: 'error', text: error.message || 'Gagal memuat data payroll.' })); }, [load]);
  useEffect(() => {
    if (!advanceEmployeeId && data.employees?.length) {
      setAdvanceEmployeeId(data.employees.find((employee: any) => employee.is_active)?.id || '');
    }
  }, [advanceEmployeeId, data.employees]);

  const run = async (action: () => Promise<any>, successText?: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await action();
      setNotice({ type: 'success', text: successText || result.message || 'Perubahan tersimpan.' });
      await load();
      return result;
    } catch (error: any) {
      setNotice({ type: 'error', text: error.message || 'Permintaan gagal.' });
      return null;
    } finally { setBusy(false); }
  };

  const saveRate = (employee: any) => {
    const rate = Number(rates[employee.id]);
    if (!Number.isFinite(rate) || rate <= 0) {
      setNotice({ type: 'error', text: `Tarif per jam ${employee.name} harus lebih dari 0.` });
      return;
    }
    void run(() => api.payroll.setHourlyRate(employee.id, rate), `Tarif ${employee.name} tersimpan.`);
  };

  const createPeriod = () => {
    if (!window.confirm(`Buat draft payroll ${monthLabel(month)} dari total jam absensi tersimpan?`)) return;
    void run(() => api.payroll.createPeriod(month), 'Draft payroll berhasil dibuat.');
  };

  const saveItem = (item: any) => {
    const values = edits[item.id] || { commission: '0', deduction: '0' };
    void run(() => api.payroll.updateItem(data.period.id, item.id, {
      commissionAmount: Number(values.commission),
      advanceDeduction: Number(values.deduction),
    }), `Komponen payroll ${item.employee_name} tersimpan.`);
  };

  const payoutTotal = useMemo(() => (data.period?.items || []).reduce((sum: number, item: any) => sum + Number(item.net_amount || 0), 0), [data.period]);

  const payPeriod = () => {
    if (!data.period) return;
    if (!window.confirm(`Bayar payroll ${monthLabel(month)} sebesar ${money(payoutTotal)} dari Rumah Kas? Pembayaran tidak dapat diulang.`)) return;
    void run(() => api.payroll.payPeriod(data.period.id), 'Payroll sudah dibayar melalui Rumah Kas.');
  };

  const createAdvance = (event: FormEvent) => {
    event.preventDefault();
    if (!advanceEmployeeId || Number(advanceAmount) <= 0 || !advanceDescription.trim()) {
      setNotice({ type: 'error', text: 'Pilih karyawan dan isi nominal serta keterangan kasbon.' });
      return;
    }
    if (!window.confirm(`Catat kasbon ${money(advanceAmount)} dan keluarkan dananya dari Rumah Kas sekarang?`)) return;
    void run(() => api.payroll.createAdvance({
      employeeId: advanceEmployeeId,
      amount: Number(advanceAmount),
      description: advanceDescription.trim(),
    }), 'Kasbon berhasil dicatat dan dikeluarkan dari Rumah Kas.');
    setAdvanceAmount('');
    setAdvanceDescription('');
  };

  const card: CSSProperties = { background: '#fff', border: '1px solid #e6eae5', borderRadius: 14, padding: 18 };
  const label: CSSProperties = { display: 'block', fontSize: 12, fontWeight: 700, color: '#55635a', marginBottom: 6 };
  const button: CSSProperties = { border: 0, borderRadius: 9, padding: '9px 13px', color: '#fff', background: '#57695b', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7 };
  const paid = data.period?.status === 'PAID';

  return <main style={{ maxWidth: 1320, margin: '0 auto', padding: '28px clamp(16px, 3vw, 34px) 48px', color: '#26352d' }}>
    <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, marginBottom: 20 }}>
      <div><div style={{ color: '#68786d', fontSize: 12, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase' }}>Karyawan</div><h1 style={{ fontSize: 26, margin: '5px 0 7px', letterSpacing: '-.03em' }}>Payroll & Kasbon</h1><p style={{ margin: 0, color: '#748078', fontSize: 14 }}>Hitung gaji dari absensi, catat komisi dan potongan, lalu bayar melalui Rumah Kas.</p></div>
      <button type="button" onClick={() => void load()} style={{ ...button, background: '#fff', color: '#435449', border: '1px solid #dce2db' }}><RefreshCw size={15} /> Muat ulang</button>
    </header>
    {notice && <div role="status" style={{ ...card, padding: '11px 14px', marginBottom: 14, display: 'flex', gap: 9, alignItems: 'center', color: notice.type === 'error' ? '#963f36' : '#365542', fontSize: 13 }}>{notice.type === 'success' ? <Check size={16} /> : <CircleAlert size={16} />}{notice.text}</div>}

    <section style={{ ...card, marginBottom: 14 }}>
      <h2 style={{ fontSize: 16, margin: '0 0 6px' }}>Tarif per jam</h2>
      <p style={{ margin: '0 0 14px', color: '#78847b', fontSize: 12 }}>Tetapkan tarif setiap karyawan aktif. Tarif akan disalin ke draft payroll sebagai snapshot.</p>
      <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 620, fontSize: 13 }}><thead><tr>{['Karyawan', 'Peran', 'Tarif per jam', 'Aksi'].map((title) => <th key={title} style={{ textAlign: title === 'Aksi' ? 'right' : 'left', padding: '9px 8px', color: '#748078', borderBottom: '1px solid #e8ece7' }}>{title}</th>)}</tr></thead><tbody>{(data.employees || []).map((employee: any) => { const canSetRate = employee.is_active || Number(employee.total_hours) > 0; return <tr key={employee.id} style={{ opacity: employee.is_active ? 1 : .62 }}><td style={{ padding: 8, borderBottom: '1px solid #edf0ec' }}>{employee.name}{!employee.is_active && <small style={{ display: 'block', color: '#8a938d' }}>Nonaktif · ada data absensi pada periode terpilih</small>}</td><td style={{ padding: 8, borderBottom: '1px solid #edf0ec' }}>{employee.role}</td><td style={{ padding: 8, borderBottom: '1px solid #edf0ec', maxWidth: 240 }}><Input aria-label={`Tarif per jam ${employee.name}`} type="number" min="1" step="100" value={rates[employee.id] ?? ''} onChange={(event) => setRates((previous) => ({ ...previous, [employee.id]: event.target.value }))} disabled={!canSetRate || Boolean(data.period)} /></td><td style={{ padding: 8, borderBottom: '1px solid #edf0ec', textAlign: 'right' }}><button type="button" disabled={busy || !canSetRate || Boolean(data.period)} onClick={() => saveRate(employee)} style={{ ...button, padding: '7px 10px', opacity: busy || !canSetRate || data.period ? .55 : 1 }}>Simpan tarif</button></td></tr>; })}</tbody></table>{data.employees?.length === 0 && <p style={{ color: '#78847b', textAlign: 'center', padding: 16 }}>Belum ada karyawan aktif.</p>}</div>
    </section>

    <section style={{ ...card, marginBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', gap: 12, flexWrap: 'wrap' }}><div><h2 style={{ fontSize: 16, margin: '0 0 6px' }}>Periode payroll</h2><p style={{ margin: 0, color: '#78847b', fontSize: 12 }}>Gaji pokok = total jam absensi selesai × tarif per jam snapshot. Komisi dan potongan kasbon diisi Owner.</p></div><div style={{ display: 'flex', alignItems: 'end', gap: 8, flexWrap: 'wrap' }}><label style={{ ...label, margin: 0 }}>Bulan<Input type="month" value={month} onChange={(event) => setMonth(event.target.value)} style={{ marginTop: 5 }} /></label>{!data.period && <button type="button" disabled={busy || !data.employees?.length} onClick={createPeriod} style={{ ...button, opacity: busy || !data.employees?.length ? .55 : 1 }}>Buat draft</button>}</div></div>
      {data.period ? <>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', margin: '16px 0 10px', padding: 12, background: paid ? '#eef6ef' : '#f6f7f4', borderRadius: 10 }}><div><b>{monthLabel(month)}</b><span style={{ marginLeft: 10, color: paid ? '#35704a' : '#84652e', fontWeight: 700 }}>{paid ? 'SUDAH DIBAYAR' : 'DRAFT'}</span></div>{!paid && <button type="button" disabled={busy || !data.houseAccount} onClick={payPeriod} style={{ ...button, opacity: busy || !data.houseAccount ? .55 : 1 }}><WalletCards size={15} /> Bayar {money(payoutTotal)} dari Rumah Kas</button>}</div>
        <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 920, fontSize: 12.5 }}><thead><tr>{['Karyawan', 'Jam', 'Tarif snapshot', 'Gaji pokok', 'Komisi', 'Potongan kasbon', 'Dibayar bersih', ...(!paid ? ['Aksi'] : [])].map((title) => <th key={title} style={{ textAlign: 'left', padding: 8, color: '#748078', borderBottom: '1px solid #e8ece7' }}>{title}</th>)}</tr></thead><tbody>{data.period.items?.map((item: any) => { const edit = edits[item.id] || { commission: String(item.commission_amount || 0), deduction: String(item.advance_deduction || 0) }; const net = Number(item.base_amount) + Number(edit.commission || 0) - Number(edit.deduction || 0); return <tr key={item.id}><td style={{ padding: 8, borderBottom: '1px solid #edf0ec', fontWeight: 700 }}>{item.employee_name}<small style={{ display: 'block', fontWeight: 400, color: '#879189' }}>Kasbon terbuka: {money(item.outstanding_advances)}</small></td><td style={{ padding: 8, borderBottom: '1px solid #edf0ec' }}>{Number(item.total_hours).toFixed(2)}</td><td style={{ padding: 8, borderBottom: '1px solid #edf0ec' }}>{money(item.hourly_rate_snapshot)}</td><td style={{ padding: 8, borderBottom: '1px solid #edf0ec', whiteSpace: 'nowrap' }}>{money(item.base_amount)}</td><td style={{ padding: 8, borderBottom: '1px solid #edf0ec', minWidth: 130 }}>{paid ? money(item.commission_amount) : <Input aria-label={`Komisi ${item.employee_name}`} type="number" min="0" step="1000" value={edit.commission} onChange={(event) => setEdits((previous) => ({ ...previous, [item.id]: { ...edit, commission: event.target.value } }))} />}</td><td style={{ padding: 8, borderBottom: '1px solid #edf0ec', minWidth: 145 }}>{paid ? money(item.advance_deduction) : <Input aria-label={`Potongan kasbon ${item.employee_name}`} type="number" min="0" step="1000" max={item.outstanding_advances} value={edit.deduction} onChange={(event) => setEdits((previous) => ({ ...previous, [item.id]: { ...edit, deduction: event.target.value } }))} />}</td><td style={{ padding: 8, borderBottom: '1px solid #edf0ec', whiteSpace: 'nowrap', fontWeight: 700, color: net < 0 ? '#b91c1c' : '#26352d' }}>{money(net)}</td>{!paid && <td style={{ padding: 8, borderBottom: '1px solid #edf0ec' }}><button type="button" disabled={busy || net < 0} onClick={() => saveItem(item)} style={{ ...button, padding: '7px 10px', opacity: busy || net < 0 ? .55 : 1 }}>Simpan</button></td>}</tr>; })}</tbody></table></div>
      </> : <p style={{ margin: '16px 0 0', padding: 14, borderRadius: 10, color: '#78847b', background: '#f7f8f5', fontSize: 13 }}>Belum ada draft untuk {monthLabel(month)}. Simpan tarif semua karyawan aktif, lalu buat draft.</p>}
    </section>

    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%, 340px),1fr))', gap: 14 }}>
      <section style={card}><h2 style={{ fontSize: 16, margin: '0 0 6px' }}>Catat kasbon</h2><p style={{ color: '#78847b', fontSize: 12, margin: '0 0 14px' }}>Kasbon langsung menjadi kas keluar Rumah Kas. Pelunasannya dapat dimasukkan sebagai potongan pada draft payroll.</p><form onSubmit={createAdvance} style={{ display: 'grid', gap: 11 }}><label style={label}>Karyawan<ShadcnSelect value={advanceEmployeeId} onChange={setAdvanceEmployeeId} placeholder="Pilih karyawan" className="mt-1" options={(data.employees || []).filter((employee: any) => employee.is_active).map((employee: any) => ({ value: employee.id, label: `${employee.name} · ${employee.role}` }))} /></label><label style={label}>Nominal kasbon<Input type="number" min="1" step="1000" value={advanceAmount} onChange={(event) => setAdvanceAmount(event.target.value)} placeholder="Rp" style={{ marginTop: 5 }} /></label><label style={label}>Keterangan<Input value={advanceDescription} onChange={(event) => setAdvanceDescription(event.target.value)} maxLength={500} placeholder="Contoh: keperluan keluarga" style={{ marginTop: 5 }} /></label><div style={{ fontSize: 12, color: '#66746a' }}>Saldo Rumah Kas: <b>{money(data.houseAccount?.balance)}</b></div><button type="submit" disabled={busy || !data.houseAccount} style={{ ...button, opacity: busy || !data.houseAccount ? .55 : 1 }}>Catat dan keluarkan kasbon</button></form></section>
      <section style={card}><h2 style={{ fontSize: 16, margin: '0 0 6px' }}>Sisa kasbon</h2><p style={{ color: '#78847b', fontSize: 12, margin: '0 0 10px' }}>Potongan payroll dialokasikan ke kasbon yang paling lama terlebih dahulu.</p><div style={{ maxHeight: 360, overflowY: 'auto' }}>{(data.advances || []).map((advance: any) => <div key={advance.id} style={{ padding: '10px 0', borderBottom: '1px solid #edf0ec' }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><b style={{ fontSize: 13 }}>{advance.employee_name}</b><b style={{ fontSize: 13, color: '#a34a40' }}>{money(advance.outstanding_amount)}</b></div><div style={{ color: '#78847b', fontSize: 11, marginTop: 3 }}>{new Date(advance.created_at).toLocaleDateString('id-ID')} · {advance.description} · awal {money(advance.amount)}</div></div>)}{data.advances?.length === 0 && <p style={{ textAlign: 'center', color: '#78847b', padding: 16 }}>Tidak ada kasbon yang masih terbuka.</p>}</div></section>
    </div>

    <section style={{ ...card, marginTop: 14 }}><h2 style={{ fontSize: 16, margin: '0 0 10px' }}>Riwayat payroll</h2>{data.periods?.length ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{data.periods.map((period: any) => <button key={period.id} type="button" onClick={() => setMonth(String(period.period_month).slice(0, 7))} style={{ padding: '8px 11px', borderRadius: 9, border: '1px solid #e1e6df', background: period.id === data.period?.id ? '#eef2eb' : '#fff', color: '#435449', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>{monthLabel(String(period.period_month).slice(0, 7))} · {period.status}</button>)}</div> : <p style={{ color: '#78847b', fontSize: 13 }}>Belum ada payroll yang dibuat.</p>}</section>
    {busy && <div aria-live="polite" style={{ position: 'fixed', right: 20, bottom: 20, background: '#26352d', color: '#fff', borderRadius: 10, padding: '10px 14px', display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}><LoaderCircle size={15} className="animate-spin" /> Memproses…</div>}
  </main>;
}
