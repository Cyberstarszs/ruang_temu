'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { ReferralReportData } from '@/types';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Award, Copy, RotateCcw, Search, X } from 'lucide-react';

interface AdminReferralReportPanelProps {
  onNotify: (msg: string) => void;
}

export function AdminReferralReportPanel({ onNotify }: AdminReferralReportPanelProps) {
  const [report, setReport] = useState<ReferralReportData | null>(null);
  const [pointValueIdr, setPointValueIdr] = useState<number>(100);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'AWARDED' | 'REVERSED'>('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedReferrerId, setSelectedReferrerId] = useState<string>('');

  const loadReport = useCallback(
    async (quiet = false) => {
      if (!quiet) setIsLoading(true);
      try {
        const [res, settingsRes] = await Promise.all([
          api.referrals.getReport({
            from: fromDate || undefined,
            to: toDate || undefined,
            status: statusFilter,
            search: searchQuery.trim() || undefined,
            referrerId: selectedReferrerId || undefined,
          }),
          api.settings.get().catch(() => null),
        ]);
        if (res.success && res.data) {
          setReport(res.data);
        }
        if (settingsRes?.success && settingsRes.data?.loyalty_point_value_idr !== undefined) {
          setPointValueIdr(Math.max(0, Number(settingsRes.data.loyalty_point_value_idr)));
        }
      } catch (err: any) {
        console.error('Failed to load referral report:', err);
        onNotify(err?.message || 'Gagal memuat laporan & riwayat referal.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [fromDate, toDate, statusFilter, searchQuery, selectedReferrerId, onNotify]
  );

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const formatRupiah = (val: number | string | undefined) => {
    const num = Number(val) || 0;
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(num);
  };

  const formatDateTime = (dateStr?: string | null) => {
    if (!dateStr) return '—';
    try {
      return new Intl.DateTimeFormat('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(dateStr));
    } catch {
      return dateStr;
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      onNotify(`Kode referal ${code} disalin.`);
    } catch {
      onNotify('Gagal menyalin kode referal.');
    }
  };

  const handleExportCsv = () => {
    const rows = report?.transactions || [];
    if (rows.length === 0) {
      onNotify('Tidak ada riwayat referal untuk diekspor.');
      return;
    }

    const headers = [
      'Waktu',
      'No Order',
      'Kode Referal',
      'Pemilik Kode',
      'Pelanggan Pembeli',
      'Subtotal (Rp)',
      'Diskon Referal (Rp)',
      'Belanja Bersih (Rp)',
      'Poin Bonus Referrer',
      'Status',
      'Alasan Pembatalan',
    ];

    const csvRows = rows.map((t) => [
      `"${formatDateTime(t.createdAt)}"`,
      `"${t.orderNumber}"`,
      `"${t.referralCode}"`,
      `"${(t.referrerName || '').replace(/"/g, '""')}"`,
      `"${(t.referredName || '').replace(/"/g, '""')}"`,
      t.orderSubtotal,
      t.discountAmount,
      t.netSpend,
      t.pointsAwarded,
      t.status,
      `"${(t.reversedReason || '').replace(/"/g, '""')}"`,
    ]);

    const csvContent =
      'data:text/csv;charset=utf-8,\uFEFF' +
      [headers.join(','), ...csvRows.map((r) => r.join(','))].join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    link.setAttribute('download', `ruang_temu_laporan_referal_${today}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    onNotify('Laporan referal berhasil diunduh dalam format CSV!');
  };

  const summary = report?.summary;
  const config = report?.config;
  const leaderboard = report?.leaderboard || [];
  const transactions = report?.transactions || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Active Rule Banner */}
      {config && (
        <div
          style={{
            background: config.enabled ? '#f0fdf4' : '#f8fafc',
            border: config.enabled ? '1px solid #bbf7d0' : '1px solid #e2e8f0',
            borderRadius: '10px',
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            fontSize: '12px',
            color: config.enabled ? '#166534' : '#475569',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <Award size={15} />
            <span>
              <strong>Program Referal {config.enabled ? 'Aktif' : 'Nonaktif'}:</strong>{' '}
              Diskon pembeli{' '}
              <b>
                {config.discountType === 'PERCENT'
                  ? `${config.discountValue}%${config.maxDiscount ? ` (maks. ${formatRupiah(config.maxDiscount)})` : ''}`
                  : formatRupiah(config.discountValue)}
              </b>
              {' · '}Min. belanja <b>{formatRupiah(config.minSpend)}</b>
              {' · '}Bonus pemilik kode{' '}
              <b>+{config.pointsPer10k} poin / Rp 10.000</b>
            </span>
          </div>
          <span style={{ fontSize: '11px', opacity: 0.85 }}>
            Dapat diubah Owner di Pengaturan → Program Referal
          </span>
        </div>
      )}

      {/* 4 Summary KPI Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))',
          gap: '12px',
        }}
      >
        <div
          style={{
            background: '#ffffff',
            borderRadius: '12px',
            padding: '14px 16px',
            border: '1px solid #e7e8e3',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>
            Transaksi Referal Valid
          </span>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#1c2826' }}>
            {summary ? summary.totalAwardedOrders.toLocaleString('id-ID') : '—'}
          </div>
          {summary && summary.totalReversedOrders > 0 && (
            <span style={{ fontSize: '11px', color: '#dc2626' }}>
              {summary.totalReversedOrders} dibatalkan (Void)
            </span>
          )}
        </div>

        <div
          style={{
            background: '#ffffff',
            borderRadius: '12px',
            padding: '14px 16px',
            border: '1px solid #e7e8e3',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>
            Poin Referal Diberikan
          </span>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#b45309' }}>
            {summary ? `${summary.totalPointsAwarded.toLocaleString('id-ID')} pts` : '—'}
          </div>
          {summary && (
            <span style={{ fontSize: '11px', color: '#71717a' }}>
              Senilai {formatRupiah(summary.totalPointsAwarded * pointValueIdr)} · {summary.activeReferrers} referrer aktif
            </span>
          )}
        </div>

        <div
          style={{
            background: '#ffffff',
            borderRadius: '12px',
            padding: '14px 16px',
            border: '1px solid #e7e8e3',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>
            Total Diskon Referal
          </span>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#1c2826' }}>
            {summary ? formatRupiah(summary.totalDiscountGiven) : '—'}
          </div>
        </div>

        <div
          style={{
            background: '#ffffff',
            borderRadius: '12px',
            padding: '14px 16px',
            border: '1px solid #e7e8e3',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>
            Omzet Bersih Referal
          </span>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#15803d' }}>
            {summary ? formatRupiah(summary.totalNetRevenue) : '—'}
          </div>
        </div>
      </div>

      {/* Filters Bar */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: '12px',
          padding: '10px 14px',
          border: '1px solid #e7e8e3',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flex: '1 1 360px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '0 10px',
              background: '#fbfbf9',
              border: '1px solid #dcdfd5',
              borderRadius: '8px',
              height: '34px',
              flex: '1 1 200px',
              maxWidth: '280px',
            }}
          >
            <Search size={14} color="#71717a" style={{ flexShrink: 0 }} />
            <input
              type="text"
              placeholder="Cari kode, referrer, pembeli, order..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                border: 'none',
                background: 'transparent',
                outline: 'none',
                fontSize: '12px',
                width: '100%',
                color: '#1c2826',
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#9ca3af', padding: 0 }}
              >
                <X size={13} />
              </button>
            )}
          </div>

          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            title="Dari Tanggal"
            style={{
              height: '34px',
              padding: '0 10px',
              borderRadius: '8px',
              border: '1px solid #dcdfd5',
              background: '#fbfbf9',
              fontSize: '12px',
              color: '#1c2826',
            }}
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            title="Sampai Tanggal"
            style={{
              height: '34px',
              padding: '0 10px',
              borderRadius: '8px',
              border: '1px solid #dcdfd5',
              background: '#fbfbf9',
              fontSize: '12px',
              color: '#1c2826',
            }}
          />

          <div style={{ width: '165px' }}>
            <Select value={statusFilter} onValueChange={(v: any) => setStatusFilter(v)}>
              <SelectTrigger style={{ height: '34px', background: '#f7f7f5', fontSize: '12px', fontWeight: 600 }}>
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Semua Status</SelectItem>
                <SelectItem value="AWARDED">Diberikan (Valid)</SelectItem>
                <SelectItem value="REVERSED">Dibatalkan (Void)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {selectedReferrerId && (
            <button
              type="button"
              onClick={() => setSelectedReferrerId('')}
              style={{
                height: '34px',
                padding: '0 10px',
                borderRadius: '8px',
                border: '1px solid #bbf7d0',
                background: '#f0fdf4',
                color: '#15803d',
                fontSize: '11.5px',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              Filter Referrer Aktif <X size={13} />
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={handleExportCsv}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '0 12px',
              height: '34px',
              background: '#f7f7f5',
              color: '#374151',
              border: '1px solid #dcdfd5',
              borderRadius: '8px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Ekspor CSV
          </button>

          <button
            type="button"
            onClick={() => {
              setIsRefreshing(true);
              loadReport(true);
            }}
            disabled={isRefreshing}
            title="Muat ulang"
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '8px',
              border: '1px solid #dcdfd5',
              background: '#fbfbf9',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#4b5563',
              cursor: 'pointer',
            }}
          >
            <RotateCcw size={14} className={isRefreshing ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Leaderboard Top Referrer */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: '12px',
          border: '1px solid #e7e8e3',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '12px 16px',
            borderBottom: '1px solid #f0f0eb',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span style={{ fontSize: '13px', fontWeight: 800, color: '#1c2826' }}>
            Peringkat Pemilik Kode Referal
          </span>
          <span style={{ fontSize: '11px', color: '#71717a' }}>
            Klik baris member untuk memfilter riwayat
          </span>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12px', whiteSpace: 'nowrap' }}>
            <thead>
              <tr style={{ background: '#fafbf9', borderBottom: '1px solid #e7e8e3', color: '#71717a', height: '38px' }}>
                <th style={{ padding: '0 14px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>#</th>
                <th style={{ padding: '0 12px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>Member Referrer</th>
                <th style={{ padding: '0 12px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>Kode Referal</th>
                <th style={{ padding: '0 12px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', textAlign: 'right' }}>Berhasil Mengajak</th>
                <th style={{ padding: '0 12px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', textAlign: 'right' }}>Poin Referal Didapat</th>
                <th style={{ padding: '0 14px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', textAlign: 'right' }}>Omzet Dihasilkan</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={6} style={{ padding: '24px', textAlign: 'center', color: '#64746b' }}>
                    Memuat peringkat referal...
                  </td>
                </tr>
              ) : leaderboard.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: '24px', textAlign: 'center', color: '#71717a' }}>
                    Belum ada transaksi referal yang tercatat.
                  </td>
                </tr>
              ) : (
                leaderboard.map((row, idx) => {
                  const isActiveFilter = row.customerId && selectedReferrerId === row.customerId;
                  return (
                    <tr
                      key={`${row.referralCode}-${idx}`}
                      onClick={() => {
                        if (row.customerId) {
                          setSelectedReferrerId((prev) => (prev === row.customerId ? '' : row.customerId!));
                        }
                      }}
                      style={{
                        borderBottom: '1px solid #f0f0eb',
                        height: '44px',
                        cursor: row.customerId ? 'pointer' : 'default',
                        backgroundColor: isActiveFilter ? '#f0fdf4' : '#ffffff',
                      }}
                    >
                      <td style={{ padding: '8px 14px', fontWeight: 800, color: idx < 3 ? '#b45309' : '#71717a' }}>
                        {idx + 1}
                      </td>
                      <td style={{ padding: '8px 12px' }}>
                        <div style={{ fontWeight: 700, color: '#1c2826' }}>{row.referrerName}</div>
                        <div style={{ fontSize: '11px', color: '#71717a' }}>
                          {row.referrerPhone || '—'} · Saldo saat ini: {row.currentLoyaltyPoints} pts
                        </div>
                      </td>
                      <td style={{ padding: '8px 12px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '2px 8px',
                            borderRadius: '6px',
                            background: '#f2f4ef',
                            border: '1px solid #dcdfd5',
                            fontFamily: 'monospace',
                            fontWeight: 700,
                            fontSize: '11.5px',
                            color: '#374151',
                          }}
                        >
                          {row.referralCode}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCopyCode(row.referralCode);
                            }}
                            style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, color: '#57695b', display: 'inline-flex' }}
                            title="Salin kode"
                          >
                            <Copy size={11} />
                          </button>
                        </span>
                      </td>
                      <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: 700, color: '#1c2826' }}>
                        {row.totalReferrals}x
                      </td>
                      <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: 800, color: '#b45309' }}>
                        +{row.totalPointsEarned.toLocaleString('id-ID')} pts
                      </td>
                      <td style={{ padding: '8px 14px', textAlign: 'right', fontWeight: 700, color: '#15803d' }}>
                        {formatRupiah(row.totalRevenueGenerated)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Ledger Riwayat Poin & Transaksi Referal */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: '12px',
          border: '1px solid #e7e8e3',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '12px 16px',
            borderBottom: '1px solid #f0f0eb',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span style={{ fontSize: '13px', fontWeight: 800, color: '#1c2826' }}>
            Riwayat Poin & Penggunaan Kode Referal
          </span>
          <span style={{ fontSize: '11.5px', color: '#71717a' }}>
            {transactions.length} transaksi
          </span>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12px', whiteSpace: 'nowrap' }}>
            <thead>
              <tr style={{ background: '#fafbf9', borderBottom: '1px solid #e7e8e3', color: '#71717a', height: '38px' }}>
                <th style={{ padding: '0 14px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>Waktu</th>
                <th style={{ padding: '0 12px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>No. Order</th>
                <th style={{ padding: '0 12px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>Pemilik Kode</th>
                <th style={{ padding: '0 12px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>Pelanggan Pembeli</th>
                <th style={{ padding: '0 12px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', textAlign: 'right' }}>Belanja Bersih</th>
                <th style={{ padding: '0 12px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', textAlign: 'right' }}>Diskon</th>
                <th style={{ padding: '0 12px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', textAlign: 'right' }}>Poin Bonus</th>
                <th style={{ padding: '0 14px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={8} style={{ padding: '28px', textAlign: 'center', color: '#64746b' }}>
                    Memuat riwayat poin referal...
                  </td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ padding: '28px', textAlign: 'center', color: '#71717a' }}>
                    Tidak ada riwayat penggunaan kode referal untuk filter saat ini.
                  </td>
                </tr>
              ) : (
                transactions.map((t) => {
                  const isReversed = t.status === 'REVERSED';
                  return (
                    <tr key={t.id} style={{ borderBottom: '1px solid #f0f0eb', height: '46px' }}>
                      <td style={{ padding: '8px 14px', color: '#52525b' }}>
                        {formatDateTime(t.createdAt)}
                      </td>
                      <td style={{ padding: '8px 12px', fontFamily: 'monospace', fontWeight: 700, color: '#1c2826' }}>
                        #{t.orderNumber}
                      </td>
                      <td style={{ padding: '8px 12px' }}>
                        <div style={{ fontWeight: 700, color: '#1c2826' }}>{t.referrerName}</div>
                        <div style={{ fontSize: '11px', fontFamily: 'monospace', color: '#57695b' }}>
                          {t.referralCode}
                        </div>
                      </td>
                      <td style={{ padding: '8px 12px' }}>
                        <div style={{ fontWeight: 600, color: '#1c2826' }}>{t.referredName}</div>
                        {t.referredPhone && (
                          <div style={{ fontSize: '11px', color: '#71717a' }}>{t.referredPhone}</div>
                        )}
                      </td>
                      <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: 600, color: '#1c2826' }}>
                        {formatRupiah(t.netSpend)}
                      </td>
                      <td style={{ padding: '8px 12px', textAlign: 'right', color: '#15803d', fontWeight: 600 }}>
                        -{formatRupiah(t.discountAmount)}
                      </td>
                      <td
                        style={{
                          padding: '8px 12px',
                          textAlign: 'right',
                          fontWeight: 800,
                          color: isReversed ? '#9ca3af' : '#b45309',
                          textDecoration: isReversed ? 'line-through' : 'none',
                        }}
                      >
                        +{t.pointsAwarded} pts
                      </td>
                      <td
                        style={{ padding: '8px 14px' }}
                        title={isReversed && t.reversedReason ? `Alasan Void: ${t.reversedReason}` : undefined}
                      >
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '2px 8px',
                            borderRadius: '999px',
                            fontSize: '11px',
                            fontWeight: 700,
                            background: isReversed ? '#fef2f2' : '#dcfce7',
                            color: isReversed ? '#dc2626' : '#15803d',
                            border: isReversed ? '1px solid #fecaca' : '1px solid #bbf7d0',
                          }}
                        >
                          {isReversed ? 'Dibatalkan (Void)' : 'Poin Masuk'}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
