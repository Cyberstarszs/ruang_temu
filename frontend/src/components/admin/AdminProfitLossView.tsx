'use client';

import React, { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { DateRangePicker, DateRange } from '@/components/ui/date-range-picker';
import { Download, Printer, RefreshCw, TrendingUp } from 'lucide-react';
import * as XLSX from '@e965/xlsx';

const money = (value: unknown) => `Rp ${Number(value || 0).toLocaleString('id-ID')}`;

export function AdminProfitLossView() {
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
  const [dateRange, setDateRange] = useState<DateRange>(() => ({ from: today(), to: today() }));
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setNotice(null);
    try {
      const response = await api.reports.getProfitLoss({ from: dateRange.from, to: dateRange.to });
      if (!response.success) throw new Error('Laporan laba/rugi gagal dimuat.');
      setData(response.data);
    } catch (error: any) {
      setNotice(error.message || 'Laporan laba/rugi gagal dimuat.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, [dateRange.from, dateRange.to]);

  const setQuickRange = (days: number) => {
    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - (days - 1));
    setDateRange({ from: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(start), to: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(end) });
  };

  const exportExcel = () => {
    if (!data) return;
    const rows = [
      ['Laporan Laba/Rugi', ''],
      ['Periode', `${data.fromDate} s.d. ${data.toDate}`],
      ['Komponen', 'Nilai'],
      ['Transaksi PAID', data.totalTransactions],
      ['Penjualan Bersih', data.netSales],
      ['Total Terkumpul', data.totalCollected],
      ['HPP Produk Terjual', data.totalCogs],
      ['Laba Kotor', data.grossProfit],
      ['Biaya Operasional (termasuk payroll)', data.operationalExpenses],
      ['Payroll', data.payrollExpenses],
      ['Laba Bersih Operasional', data.netProfit],
      ['Pembelian/Restok', data.inventoryPurchases],
      ['Setoran/Dividen/Pengeluaran Owner', data.ownerWithdrawals],
    ];
    const worksheet = XLSX.utils.aoa_to_sheet(rows);
    worksheet['!cols'] = [{ wch: 42 }, { wch: 24 }];
    for (let row = 5; row <= 13; row++) {
      const cell = worksheet[`B${row}`];
      if (cell) cell.z = '"Rp" #,##0';
    }
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Laba Rugi');
    XLSX.writeFile(workbook, `Laporan_Laba_Rugi_${data.fromDate}_sd_${data.toDate}.xlsx`);
  };

  const exportPdf = () => {
    if (!data) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      setNotice('Jendela cetak diblokir browser. Izinkan pop-up untuk mengekspor PDF.');
      return;
    }
    const rows: Array<[string, string]> = [
      ['Transaksi PAID', String(data.totalTransactions || 0)],
      ['Penjualan Bersih', money(data.netSales)],
      ['Total Terkumpul', money(data.totalCollected)],
      ['HPP Produk Terjual', money(data.totalCogs)],
      ['Laba Kotor', money(data.grossProfit)],
      ['Biaya Operasional', money(data.operationalExpenses)],
      ['Payroll', money(data.payrollExpenses)],
      ['Laba Bersih Operasional', money(data.netProfit)],
      ['Pembelian/Restok', money(data.inventoryPurchases)],
      ['Setoran/Dividen/Pengeluaran Owner', money(data.ownerWithdrawals)],
    ];
    printWindow.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Laporan Laba Rugi</title><style>body{font:14px Arial,sans-serif;color:#17211b;margin:36px}h1{font-size:22px;margin-bottom:4px}.period{color:#53645a;margin:0 0 22px}table{width:100%;border-collapse:collapse}td{padding:10px;border-bottom:1px solid #dce3dd}td:last-child{text-align:right;font-weight:700}@media print{body{margin:18mm}}</style></head><body><h1>Laporan Laba/Rugi</h1><p class="period">Periode ${data.fromDate} s.d. ${data.toDate}</p><table>${rows.map(([label, value]) => `<tr><td>${label}</td><td>${value}</td></tr>`).join('')}</table><script>window.onload=()=>window.print();window.onafterprint=()=>window.close();</script></body></html>`);
    printWindow.document.close();
  };

  const cards = [
    ['Penjualan Bersih', data?.netSales, '#1c2826'],
    ['HPP Produk Terjual', data?.totalCogs, '#b45309'],
    ['Laba Kotor', data?.grossProfit, '#15803d'],
    ['Laba Bersih Operasional', data?.netProfit, Number(data?.netProfit || 0) >= 0 ? '#15803d' : '#b91c1c'],
  ];

  return <div style={{ display: 'flex', flexDirection: 'column', gap: 16, paddingBottom: 60 }}>
    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
      <div><h1 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Laporan Laba/Rugi</h1><p style={{ margin: '5px 0 0', color: '#64746b', fontSize: 12.5 }}>Keuntungan usaha berdasarkan transaksi PAID dan biaya operasional.</p></div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button type="button" onClick={exportExcel} disabled={!data || loading} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 38, padding: '0 12px', border: '1px solid #dcdfd5', borderRadius: 8, background: '#fff', color: '#57695b', fontWeight: 700 }}><Download size={14} /> Excel (.xlsx)</button><button type="button" onClick={exportPdf} disabled={!data || loading} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 38, padding: '0 12px', border: '1px solid #dcdfd5', borderRadius: 8, background: '#fff', color: '#57695b', fontWeight: 700 }}><Printer size={14} /> PDF / Cetak</button><button type="button" onClick={() => void load()} disabled={loading} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 38, padding: '0 12px', border: 0, borderRadius: 8, background: '#57695b', color: '#fff', fontWeight: 700 }}><RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Perbarui</button></div>
    </div>
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', background: '#fff', border: '1px solid #e7e8e3', borderRadius: 12, padding: 12 }}>
      {[['Hari Ini', 1], ['7 Hari', 7], ['30 Hari', 30]].map(([label, days]) => <button key={String(label)} type="button" onClick={() => setQuickRange(Number(days))} style={{ minHeight: 34, padding: '0 12px', borderRadius: 8, border: '1px solid #e2e4dc', background: '#f7f7f5', color: '#4b5563', fontSize: 12, fontWeight: 700 }}>{label}</button>)}
      <DateRangePicker value={dateRange} onChange={setDateRange} placeholder="Tanggal" align="left" showApplyButton={false} />
    </div>
    {notice && <div style={{ padding: 12, borderRadius: 9, border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', fontSize: 12, fontWeight: 600 }}>{notice}</div>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>{cards.map(([label, value, color]) => <div key={String(label)} style={{ background: '#fff', border: '1px solid #e7e8e3', borderRadius: 12, padding: 16 }}><div style={{ color: '#64746b', fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>{label}</div><strong style={{ display: 'block', marginTop: 7, fontSize: 21, color: String(color) }}>{loading ? 'Memuat...' : money(value)}</strong></div>)}</div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
      <div style={{ background: '#fff', border: '1px solid #e7e8e3', borderRadius: 12, padding: 16 }}><h2 style={{ margin: '0 0 12px', fontSize: 15 }}>Rincian Periode</h2><div style={{ display: 'grid', gap: 9, fontSize: 12.5 }}>{[['Transaksi PAID', data?.totalTransactions || 0], ['Total terkumpul', money(data?.totalCollected)], ['Margin kotor', `${data?.grossMarginPercentage || 0}%`], ['Biaya operasional', money(data?.operationalExpenses)], ['Termasuk payroll', money(data?.payrollExpenses)]].map(([label, value]) => <div key={String(label)} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, borderBottom: '1px solid #f0f0eb', paddingBottom: 8 }}><span style={{ color: '#64746b' }}>{label}</span><b>{value}</b></div>)}</div></div>
      <div style={{ background: '#f7faf7', border: '1px solid #dbe9dd', borderRadius: 12, padding: 16 }}><h2 style={{ display: 'flex', alignItems: 'center', gap: 7, margin: '0 0 9px', fontSize: 15, color: '#1b4332' }}><TrendingUp size={17} /> Cara membaca laporan</h2><p style={{ margin: 0, color: '#526359', fontSize: 12, lineHeight: 1.6 }}>Laba kotor = penjualan bersih dikurangi HPP bahan yang terpakai. Laba bersih operasional = laba kotor dikurangi biaya operasional. Restok, setoran, dividen, dan pengeluaran Owner ditampilkan terpisah karena bukan seluruhnya biaya laba pada hari pembelian.</p><div style={{ marginTop: 12, fontSize: 12, color: '#526359' }}><b>Pembelian/restok:</b> {money(data?.inventoryPurchases)}<br /><b>Setoran/dividen Owner:</b> {money(data?.ownerWithdrawals)}</div></div>
    </div>
  </div>;
}
