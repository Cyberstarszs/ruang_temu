'use client';

import React, { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { NumberInput } from '@/components/ui/number-input';
import { ArrowDownToLine, ArrowLeftRight, Camera, ImagePlus, LoaderCircle, RefreshCw, WalletCards } from 'lucide-react';

const money = (value: unknown) => `Rp ${Number(value || 0).toLocaleString('id-ID')}`;
const categories = [
  ['RESTOK_DAPUR', 'Restok Dapur'],
  ['RESTOK_BAR', 'Restok Bar'],
  ['PEMBELIAN_PO', 'Pembelian PO'],
  ['OPERASIONAL', 'Operasional'],
  ['DIVIDEN', 'Dividen'],
  ['PENGELUARAN_OWNER', 'Pengeluaran Owner'],
  ['LAIN_LAIN', 'Lain-lain'],
];

export function AdminCashHouseView() {
  const [data, setData] = useState<any>({ accounts: [], ledger: [], totalBalance: 0 });
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [entryType, setEntryType] = useState<'CASH_IN' | 'CASH_OUT'>('CASH_OUT');
  const [entryAccount, setEntryAccount] = useState('');
  const [entryAmount, setEntryAmount] = useState('');
  const [entryCategory, setEntryCategory] = useState('OPERASIONAL');
  const [entryDescription, setEntryDescription] = useState('');
  const [entryReceipt, setEntryReceipt] = useState<File | null>(null);
  const [sourceAccount, setSourceAccount] = useState('');
  const [destinationAccountId, setDestinationAccountId] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferDescription, setTransferDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const response = await api.cashHouse.getOverview();
      if (response.success) {
        setData(response.data);
        const accounts = response.data.accounts || [];
        if (!entryAccount) setEntryAccount(accounts.find((a: any) => a.account_type === 'HOUSE')?.id || accounts[0]?.id || '');
        if (!sourceAccount) setSourceAccount(accounts.find((a: any) => a.account_type === 'HOUSE')?.id || accounts[0]?.id || '');
      }
    } catch (err: any) { setNotice({ type: 'error', text: err.message || 'Gagal memuat Rumah Kas.' }); }
    finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, []);
  const accounts = data.accounts || [];
  const canSubmitEntry = Boolean(entryAccount && Number(entryAmount) > 0 && entryDescription.trim() && entryReceipt);
  const canSubmitTransfer = Boolean(sourceAccount && destinationAccountId && Number(transferAmount) > 0 && transferDescription.trim());

  const readImageDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Gagal membaca foto.'));
    reader.onerror = () => reject(new Error('Gagal membaca foto.'));
    reader.readAsDataURL(file);
  });

  const submitEntry = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!entryReceipt) { setNotice({ type: 'error', text: 'Bukti foto wajib dilampirkan.' }); return; }
    setSaving(true); setNotice(null);
    try {
      if (entryReceipt.size > 5 * 1024 * 1024) throw new Error('Ukuran foto maksimal 5 MB.');
      const upload = await api.cashHouse.uploadReceipt(await readImageDataUrl(entryReceipt));
      if (!upload.success || !upload.data?.url) throw new Error(upload.message || 'Gagal mengunggah bukti foto.');
      const receiptUrl = upload.data.url;
      const response = await api.cashHouse.createEntry({ accountId: entryAccount, type: entryType, amount: Number(entryAmount), category: entryType === 'CASH_IN' ? 'LAIN_LAIN' : entryCategory, description: entryDescription, receiptUrl });
      if (!response.success) throw new Error(response.message);
      setEntryAmount(''); setEntryDescription(''); setEntryReceipt(null); setNotice({ type: 'success', text: response.message }); await load();
    } catch (err: any) { setNotice({ type: 'error', text: err.message || 'Gagal mencatat kas.' }); }
    finally { setSaving(false); }
  };

  const submitTransfer = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true); setNotice(null);
    try {
      const response = await api.cashHouse.transfer({ sourceAccountId: sourceAccount, destinationAccountId, amount: Number(transferAmount), description: transferDescription });
      if (!response.success) throw new Error(response.message);
      setTransferAmount(''); setTransferDescription(''); setNotice({ type: 'success', text: response.message }); await load();
    } catch (err: any) { setNotice({ type: 'error', text: err.message || 'Gagal memindahkan saldo.' }); }
    finally { setSaving(false); }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, paddingBottom: 60 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div><h1 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Rumah Kas</h1><p style={{ margin: '5px 0 0', color: '#64746b', fontSize: 12.5 }}>Kelola saldo, setoran, pengeluaran, dan transfer antar akun.</p></div>
        <button type="button" onClick={() => void load()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 40, padding: '0 12px', border: '1px solid #dcdfd5', borderRadius: 8, background: '#fff', color: '#57695b', fontWeight: 700 }}><RefreshCw size={14} /> Muat ulang</button>
      </div>
      {notice && <div style={{ padding: '10px 12px', borderRadius: 9, background: notice.type === 'success' ? '#f0fdf4' : '#fef2f2', color: notice.type === 'success' ? '#15803d' : '#b91c1c', border: `1px solid ${notice.type === 'success' ? '#bbf7d0' : '#fecaca'}`, fontSize: 12, fontWeight: 600 }}>{notice.text}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
        <div style={{ background: '#57695b', color: '#fff', borderRadius: 12, padding: 16 }}><WalletCards size={18} /><div style={{ marginTop: 8, fontSize: 11, opacity: .8 }}>Total Rumah Kas & Owner</div><strong style={{ fontSize: 22 }}>{money(data.totalBalance)}</strong></div>
        {accounts.filter((a: any) => ['HOUSE', 'OWNER'].includes(a.account_type)).map((account: any) => <div key={account.id} style={{ background: '#fff', border: '1px solid #e7e8e3', borderRadius: 12, padding: 16 }}><div style={{ color: '#64746b', fontSize: 11 }}>{account.name}</div><strong style={{ display: 'block', marginTop: 6, fontSize: 19, color: Number(account.balance) < 0 ? '#b91c1c' : '#1c2826' }}>{money(account.balance)}</strong></div>)}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
        <form onSubmit={submitEntry} style={{ background: '#fff', border: '1px solid #e7e8e3', borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 15 }}>Catat Kas {entryType === 'CASH_IN' ? 'Masuk' : 'Keluar'}</h2>
          <Select value={entryType} onValueChange={(v) => setEntryType(v as any)}><SelectTrigger className="border-2 border-[#aeb8aa] bg-white"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="CASH_OUT">Kas Keluar</SelectItem><SelectItem value="CASH_IN">Kas Masuk</SelectItem></SelectContent></Select>
          <Select value={entryAccount} onValueChange={setEntryAccount}><SelectTrigger className="border-2 border-[#aeb8aa] bg-white"><SelectValue placeholder="Pilih akun" /></SelectTrigger><SelectContent>{accounts.map((a: any) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent></Select>
          {entryType === 'CASH_OUT' && <Select value={entryCategory} onValueChange={setEntryCategory}><SelectTrigger className="border-2 border-[#aeb8aa] bg-white"><SelectValue placeholder="Kategori" /></SelectTrigger><SelectContent>{categories.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent></Select>}
          <NumberInput required allowDecimal value={entryAmount} onChange={(e) => setEntryAmount(e.target.value)} placeholder="Nominal" style={{ height: 40, width: '100%', boxSizing: 'border-box', border: '1px solid #d1d5db', borderRadius: 8, padding: '0 10px' }} />
          <input required value={entryDescription} onChange={(e) => setEntryDescription(e.target.value)} placeholder="Keterangan transaksi" style={{ height: 40, border: '1px solid #d1d5db', borderRadius: 8, padding: '0 10px' }} />
          <div style={{ display: 'grid', gap: 7 }}>
            <span style={{ color: '#475569', fontSize: 11.5, fontWeight: 700 }}>Bukti foto wajib <span style={{ color: '#94a3b8', fontWeight: 500 }}>· JPG, PNG, atau WebP · maks. 5 MB</span></span>
            <label htmlFor="cash-entry-receipt" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 9, minHeight: 48, padding: '0 14px', border: '1.5px solid #aeb8aa', borderRadius: 10, background: entryReceipt ? '#f0fdf4' : '#f8faf8', color: entryReceipt ? '#166534' : '#334155', fontSize: 12.5, fontWeight: 750, cursor: 'pointer', transition: 'background 140ms ease, border-color 140ms ease' }}>
              {entryReceipt ? <ImagePlus size={17} /> : <Camera size={17} />}
              <span>{entryReceipt ? 'Ganti bukti foto' : 'Ambil atau pilih bukti foto'}</span>
              <input id="cash-entry-receipt" required type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => setEntryReceipt(event.target.files?.[0] || null)} style={{ position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap', border: 0 }} />
            </label>
            {entryReceipt && <span style={{ color: '#64746b', fontSize: 11.5, overflowWrap: 'anywhere' }}>Foto dipilih: {entryReceipt.name}</span>}
          </div>
          <button type="submit" disabled={saving || loading || !canSubmitEntry} aria-busy={saving} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, padding: '0 16px', border: 0, borderRadius: 10, background: entryType === 'CASH_OUT' ? '#b45309' : '#15803d', color: '#fff', fontWeight: 800, cursor: saving || loading || !canSubmitEntry ? 'not-allowed' : 'pointer', opacity: saving || loading || !canSubmitEntry ? 0.6 : 1, boxShadow: saving || loading || !canSubmitEntry ? 'none' : '0 4px 10px rgba(180, 83, 9, 0.18)', transition: 'opacity 160ms ease, transform 160ms ease, box-shadow 160ms ease' }}>
            {saving ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowDownToLine size={16} />}
            {saving ? 'Menyimpan...' : entryType === 'CASH_OUT' ? 'Simpan Kas Keluar' : 'Simpan Kas Masuk'}
          </button>
        </form>
        <form onSubmit={submitTransfer} style={{ background: '#fff', border: '1px solid #e7e8e3', borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 15 }}>Transfer Antar Akun</h2>
          <Select value={sourceAccount} onValueChange={setSourceAccount}><SelectTrigger className="border-2 border-[#aeb8aa] bg-white"><SelectValue placeholder="Dari akun" /></SelectTrigger><SelectContent>{accounts.filter((a: any) => ['HOUSE', 'OWNER', 'BANK', 'QRIS'].includes(a.account_type)).map((a: any) => <SelectItem key={a.id} value={a.id}>{a.name} · {money(a.balance)}</SelectItem>)}</SelectContent></Select>
          <Select value={destinationAccountId} onValueChange={setDestinationAccountId}><SelectTrigger className="border-2 border-[#aeb8aa] bg-white"><SelectValue placeholder="Ke akun" /></SelectTrigger><SelectContent>{accounts.filter((a: any) => ['HOUSE', 'OWNER', 'BANK', 'QRIS'].includes(a.account_type) && a.id !== sourceAccount).map((a: any) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent></Select>
          <NumberInput required allowDecimal value={transferAmount} onChange={(e) => setTransferAmount(e.target.value)} placeholder="Nominal" style={{ height: 40, width: '100%', boxSizing: 'border-box', border: '1px solid #d1d5db', borderRadius: 8, padding: '0 10px' }} />
          <input required value={transferDescription} onChange={(e) => setTransferDescription(e.target.value)} placeholder="Contoh: Setor Owner B ke Owner A" style={{ height: 40, border: '1px solid #d1d5db', borderRadius: 8, padding: '0 10px' }} />
          <button type="submit" disabled={saving || loading || !canSubmitTransfer} aria-busy={saving} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, padding: '0 16px', border: 0, borderRadius: 10, background: '#57695b', color: '#fff', fontWeight: 800, cursor: saving || loading || !canSubmitTransfer ? 'not-allowed' : 'pointer', opacity: saving || loading || !canSubmitTransfer ? 0.6 : 1, boxShadow: saving || loading || !canSubmitTransfer ? 'none' : '0 4px 10px rgba(87, 105, 91, 0.2)', transition: 'opacity 160ms ease, transform 160ms ease, box-shadow 160ms ease' }}>
            {saving ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowLeftRight size={16} />}
            {saving ? 'Memindahkan...' : 'Transfer Saldo'}
          </button>
        </form>
      </div>
      <div style={{ background: '#fff', border: '1px solid #e7e8e3', borderRadius: 12, overflow: 'hidden' }}><div style={{ padding: '14px 16px', borderBottom: '1px solid #f0f0eb', fontWeight: 800, fontSize: 15 }}>Riwayat Mutasi Rumah Kas</div>{loading ? <div style={{ padding: 24, color: '#64746b' }}>Memuat data...</div> : <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}><thead><tr style={{ background: '#fbfbf9', textAlign: 'left' }}><th style={{ padding: 10 }}>Waktu</th><th style={{ padding: 10 }}>Akun</th><th style={{ padding: 10 }}>Jenis</th><th style={{ padding: 10 }}>Kategori</th><th style={{ padding: 10 }}>Keterangan</th><th style={{ padding: 10, textAlign: 'right' }}>Nominal</th></tr></thead><tbody>{(data.ledger || []).map((row: any) => <tr key={row.id} style={{ borderTop: '1px solid #f0f0eb' }}><td style={{ padding: 10 }}>{new Date(row.created_at).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })}</td><td style={{ padding: 10, fontWeight: 700 }}>{row.account_name}</td><td style={{ padding: 10, color: row.direction === 'IN' ? '#15803d' : '#b91c1c', fontWeight: 700 }}>{row.direction === 'IN' ? 'Masuk' : 'Keluar'}</td><td style={{ padding: 10 }}>{row.category}</td><td style={{ padding: 10 }}>{row.description}</td><td style={{ padding: 10, textAlign: 'right', fontWeight: 700 }}>{row.direction === 'IN' ? '+' : '-'}{money(row.amount)}</td></tr>)}</tbody></table></div>}</div>
    </div>
  );
}
