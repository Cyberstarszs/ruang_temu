'use client';

import React, { useState, useEffect } from 'react';
import { PrintBridgeStatus, PrintJob } from '@/types';
import { api, isAndroidApkRuntime } from '@/lib/api';
import { useOfflineSync } from '@/context/OfflineSyncContext';
import {
  buildOpenCashDrawerEscPos,
  buildTestTicketEscPos,
  getApkCashierPrinterConfig,
  hasApkCashierBluetoothPrinter,
  openCashDrawerViaRawBt,
  printEscPosViaApkBluetooth,
  printEscPosViaApkTcp,
  sendToRawBt,
} from '@/lib/rawbt';
import { formatDateTime } from '@/lib/utils';
import { Icon } from '@/components/common/Icons';

interface PrinterStatusModalProps {
  onClose: () => void;
}

const MODE_LABELS: Record<string, string> = {
  RELAY_AGENT: 'Print Agent (APK Native / ESP32)',
  DIRECT_TCP: 'Direct TCP (LAN / VPN)',
  CASHIER_ONLY: 'Tablet Kasir Saja',
};

export function PrinterStatusModal({ onClose }: PrinterStatusModalProps) {
  const { isOnline } = useOfflineSync();
  const [queue, setQueue] = useState<PrintJob[]>([]);
  const [bridgeStatus, setBridgeStatus] = useState<PrintBridgeStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionMessage, setActionMessage] = useState<{ text: string; isError?: boolean } | null>(null);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [testingStation, setTestingStation] = useState<'BAR' | 'KITCHEN' | 'CASHIER' | 'DRAWER' | null>(null);

  const getCachedSettings = () => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem('ruang_temu_store_settings_cache');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };

  const fetchQueue = async () => {
    try {
      setLoading(true);
      if (!isOnline) {
        const cached = getCachedSettings();
        if (cached) {
          setBridgeStatus({
            mode: cached.printer_dispatch_mode || 'RELAY_AGENT',
            agentOnline: false,
            agentCount: 0,
            agents: [],
            autoPrintBar: cached.auto_print_bar !== false,
            autoPrintKitchen: cached.auto_print_kitchen !== false,
            barPrinterIp: cached.bar_printer_ip || '192.168.1.200',
            barPrinterPort: Number(cached.bar_printer_port) || 9100,
            kitchenPrinterIp: cached.kitchen_printer_ip || '192.168.1.201',
            kitchenPrinterPort: Number(cached.kitchen_printer_port) || 9100,
            webhookConfigured: Boolean(cached.print_webhook_url),
            pendingOrFailedCount: 0,
          });
        }
        return;
      }
      const [queueRes, statusRes] = await Promise.all([
        api.print.getQueue(),
        api.print.getStatus().catch(() => null),
      ]);
      if (queueRes.success && queueRes.data) {
        setQueue(queueRes.data);
      }
      if (statusRes?.success && statusRes.data) {
        setBridgeStatus(statusRes.data);
      }
    } catch (err) {
      console.error('Error fetching print queue:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchQueue();
  }, []);

  const handleRetry = async (jobId: string) => {
    try {
      setProcessingId(jobId);
      setActionMessage(null);
      const res = await api.print.retry(jobId);
      setActionMessage({ text: res.message });
      await fetchQueue();
    } catch (err: any) {
      setActionMessage({ text: err.message || 'Gagal mencoba kirim ulang tiket.', isError: true });
    } finally {
      setProcessingId(null);
    }
  };

  const handleFallback = async (jobId: string) => {
    try {
      setProcessingId(jobId);
      setActionMessage(null);
      await api.print.fallback(jobId);
      setActionMessage({ text: 'Tiket berhasil dialihkan ke Printer Kasir! Silakan sobek struk checker kasir.' });
      await fetchQueue();
    } catch (err: any) {
      setActionMessage({ text: err.message || 'Gagal mengalihkan tiket.', isError: true });
    } finally {
      setProcessingId(null);
    }
  };

  const handleTestStation = async (station: 'BAR' | 'KITCHEN' | 'CASHIER' | 'DRAWER') => {
    try {
      setTestingStation(station);
      setActionMessage(null);
      if (isAndroidApkRuntime() && station === 'CASHIER') {
        await handleTestCashierLocal();
        return;
      }
      if (!isOnline) {
        if (station === 'CASHIER') {
          await handleTestCashierLocal();
          return;
        }
        if (station === 'DRAWER') {
          const cashierTcp = getApkCashierPrinterConfig();
          const cashierBluetooth = isAndroidApkRuntime() && hasApkCashierBluetoothPrinter();
          if (cashierBluetooth) {
            const r = await printEscPosViaApkBluetooth(buildOpenCashDrawerEscPos());
            setActionMessage({
              text: r.success ? 'Perintah buka laci RJ11 dikirim melalui Bluetooth kasir.' : r.error || 'Gagal membuka laci Bluetooth.',
              isError: !r.success,
            });
          } else if (isAndroidApkRuntime() && cashierTcp) {
            const r = await printEscPosViaApkTcp(
              cashierTcp.ip,
              cashierTcp.port,
              buildOpenCashDrawerEscPos()
            );
            setActionMessage({
              text: r.success
                ? `Perintah buka laci RJ11 dikirim ke ${cashierTcp.ip}:${cashierTcp.port}.`
                : r.error || `Gagal membuka laci kasir (${cashierTcp.ip}:${cashierTcp.port}).`,
              isError: !r.success,
            });
          } else {
            if (isAndroidApkRuntime()) {
              setActionMessage({
                text: 'IP printer kasir belum diatur untuk membuka laci. Atur IP dan port di Pengaturan Server APK.',
                isError: true,
              });
            } else {
              openCashDrawerViaRawBt();
              setActionMessage({ text: 'Perintah buka laci kasir RJ11 dikirim via RawBT.' });
            }
          }
          return;
        }
        const cached = getCachedSettings();
        const ip = station === 'BAR' ? cached?.bar_printer_ip : cached?.kitchen_printer_ip;
        const port = Number(station === 'BAR' ? cached?.bar_printer_port : cached?.kitchen_printer_port) || 9100;
        const escPos = buildTestTicketEscPos(station, cached);
        if (isAndroidApkRuntime() && ip) {
          const r = await printEscPosViaApkTcp(ip, port, escPos);
          setActionMessage({
            text: r.success
              ? `Tes cetak lokal (Mode Offline) terkirim langsung ke printer ${station} (${ip}:${port}).`
              : r.error || `Printer ${station} (${ip}:${port}) tidak terjangkau.`,
            isError: !r.success,
          });
        } else {
          if (isAndroidApkRuntime()) {
            setActionMessage({
              text: `IP printer ${station} belum diatur untuk cetak lokal. Atur IP dan port di Pengaturan Server APK.`,
              isError: true,
            });
          } else {
            const ok = sendToRawBt(escPos);
            setActionMessage({
              text: ok
                ? `Tes cetak ${station} dikirim via Bluetooth (RawBT).`
                : 'RawBT belum terpasang di HP ini.',
              isError: !ok,
            });
          }
        }
        return;
      }
      if (station === 'DRAWER' && bridgeStatus?.cashierConnectionMode !== 'WIFI_BRIDGE') {
        if (isAndroidApkRuntime() && hasApkCashierBluetoothPrinter()) {
          const r = await printEscPosViaApkBluetooth(buildOpenCashDrawerEscPos());
          setActionMessage({
            text: r.success ? 'Perintah buka laci RJ11 dikirim melalui Bluetooth kasir.' : r.error || 'Gagal membuka laci Bluetooth.',
            isError: !r.success,
          });
        } else if (isAndroidApkRuntime()) {
          setActionMessage({
            text: 'IP printer kasir belum diatur untuk membuka laci. Atur IP dan port di Pengaturan Server APK.',
            isError: true,
          });
        } else {
          openCashDrawerViaRawBt();
          setActionMessage({ text: 'Perintah buka laci kasir RJ11 dikirim via RawBT.' });
        }
        return;
      }
      const res = await api.print.testStation(station);
      setActionMessage({ text: res.message, isError: !res.success });
      await fetchQueue();
    } catch (err: any) {
      setActionMessage({ text: err.message || `Gagal tes printer ${station}.`, isError: true });
    } finally {
      setTestingStation(null);
    }
  };

  const handleTestCashierLocal = async () => {
    setActionMessage(null);
    const cached = getCachedSettings();
    const cashierTcp = getApkCashierPrinterConfig();
    const cashierBluetooth = isAndroidApkRuntime() && hasApkCashierBluetoothPrinter();
    const escPos = buildTestTicketEscPos('CASHIER', cached);
    if (cashierBluetooth) {
      const r = await printEscPosViaApkBluetooth(escPos);
      setActionMessage({
        text: r.success ? 'Tes cetak berhasil dikirim melalui Bluetooth kasir.' : r.error || 'Printer Bluetooth kasir tidak terjangkau.',
        isError: !r.success,
      });
      return;
    }
    if (cashierTcp) {
      const r = await printEscPosViaApkTcp(cashierTcp.ip, cashierTcp.port, escPos);
      setActionMessage({
        text: r.success
          ? `Tes cetak berhasil terkirim ke Printer Kasir WiFi/LAN (${cashierTcp.ip}:${cashierTcp.port}).`
          : r.error || 'Printer Kasir WiFi/LAN tidak terjangkau.',
        isError: !r.success,
      });
      return;
    }
    if (isAndroidApkRuntime()) {
      setActionMessage({
        text: 'IP printer kasir belum diatur. Atur IP dan port di Pengaturan Server APK.',
        isError: true,
      });
      return;
    }
    const ok = sendToRawBt(escPos);
    setActionMessage({
      text: ok
        ? 'Tes cetak Printer Kasir dikirim ke aplikasi RawBT Bluetooth.'
        : 'Aplikasi RawBT belum terpasang. Install RawBT atau atur IP Printer WiFi/LAN di Pengaturan APK.',
      isError: !ok,
    });
  };

  return (
    <div className="bo-modal-layer" onClick={onClose}>
      <div
        className="bo-modal"
        role="dialog"
        aria-modal="true"
        style={{ maxWidth: '640px', width: '92%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="bo-modal-head">
          <h2>Status Printer & Antrean</h2>
          <button onClick={onClose} aria-label="Tutup">
            <Icon name="close" size={18} />
          </button>
        </header>

        <div style={{ flex: '1 1 auto', overflowY: 'auto', padding: '16px 18px' }}>
          {actionMessage && (
            <div
              style={{
                padding: '9px 12px',
                backgroundColor: actionMessage.isError ? '#fef2f2' : '#f0fdf4',
                color: actionMessage.isError ? '#b91c1c' : '#15803d',
                border: `1px solid ${actionMessage.isError ? '#fecaca' : '#bbf7d0'}`,
                borderRadius: '8px',
                fontSize: '12.5px',
                fontWeight: 600,
                marginBottom: '14px',
              }}
            >
              {actionMessage.text}
            </div>
          )}

          {!isOnline && (
            <div
              style={{
                padding: '9px 12px',
                backgroundColor: '#fffbeb',
                color: '#92400e',
                border: '1px solid #fde68a',
                borderRadius: '8px',
                fontSize: '12px',
                fontWeight: 600,
                marginBottom: '12px',
              }}
            >
              Mode Offline VPS: Printer Kasir (Bluetooth RawBT / WiFi) serta Printer Bar & Dapur (WiFi/LAN langsung dari APK) tetap aktif dipakai!
            </div>
          )}

          {/* Mode & Bridge Banner */}
          {bridgeStatus && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '8px',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid #e2e8f0',
                backgroundColor: '#f8fafc',
                marginBottom: '12px',
                fontSize: '12px',
              }}
            >
              <div>
                <span style={{ color: '#64748b' }}>Mode Aktif: </span>
                <strong style={{ color: '#1e293b' }}>
                  {MODE_LABELS[bridgeStatus.mode] || bridgeStatus.mode}
                </strong>
              </div>
              {bridgeStatus.mode === 'RELAY_AGENT' && (
                <span
                  style={{
                    padding: '2px 8px',
                    borderRadius: '999px',
                    fontSize: '11px',
                    fontWeight: 700,
                    backgroundColor: bridgeStatus.agentOnline ? '#dcfce7' : '#fee2e2',
                    color: bridgeStatus.agentOnline ? '#166534' : '#991b1b',
                  }}
                >
                  {bridgeStatus.agentOnline
                    ? `Bridge Online (${bridgeStatus.agentCount})`
                    : 'Bridge Offline'}
                </span>
              )}
            </div>
          )}

          {/* Station Status Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', marginBottom: '18px' }}>
            <div
              style={{
                padding: '12px',
                borderRadius: '8px',
                border: '1px solid #d4e0d5',
                backgroundColor: '#f3f6f3',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#2d6a4f' }} />
                <b style={{ fontSize: '13px' }}>Printer Kasir ({bridgeStatus?.paperSize || '80mm'})</b>
              </div>
              <small style={{ color: '#555', display: 'block', marginBottom: '6px' }}>
                {bridgeStatus?.cashierConnectionMode === 'WIFI_BRIDGE'
                  ? `WiFi ${bridgeStatus.cashierPrinterIp || '192.168.1.199'}:${bridgeStatus.cashierPrinterPort || 9100}`
                  : bridgeStatus?.cashierConnectionMode === 'USB_BROWSER'
                  ? 'USB Windows / Browser'
                  : getApkCashierPrinterConfig()
                  ? `WiFi/LAN Lokal (${getApkCashierPrinterConfig()!.ip})`
                  : 'RawBT (BT / WiFi)'}
              </small>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '10.5px', color: '#2d6a4f', fontWeight: 700 }}>STANDBY AKTIF</span>
                <div style={{ display: 'inline-flex', gap: '4px' }}>
                  {bridgeStatus?.cashierConnectionMode === 'WIFI_BRIDGE' && isOnline ? (
                    <button
                      type="button"
                      disabled={testingStation !== null}
                      onClick={() => handleTestStation('CASHIER')}
                      style={{
                        padding: '2px 7px',
                        borderRadius: '5px',
                        border: '1px solid #cbd5e1',
                        background: '#fff',
                        fontSize: '10.5px',
                        fontWeight: 600,
                        cursor: testingStation ? 'wait' : 'pointer',
                      }}
                    >
                      {testingStation === 'CASHIER' ? 'Tes...' : 'Tes'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleTestCashierLocal}
                      style={{
                        padding: '2px 7px',
                        borderRadius: '5px',
                        border: '1px solid #cbd5e1',
                        background: '#fff',
                        fontSize: '10.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Tes Lokal
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={testingStation !== null}
                    onClick={() => handleTestStation('DRAWER')}
                    style={{
                      padding: '2px 7px',
                      borderRadius: '5px',
                      border: '1px solid #fde68a',
                      background: '#fffbeb',
                      color: '#92400e',
                      fontSize: '10.5px',
                      fontWeight: 600,
                      cursor: testingStation ? 'wait' : 'pointer',
                    }}
                    title="Buka Laci Kasir (RJ11)"
                  >
                    {testingStation === 'DRAWER' ? '...' : 'Laci'}
                  </button>
                </div>
              </div>
            </div>

            {(['BAR', 'KITCHEN'] as const).map((station) => {
              const isBar = station === 'BAR';
              const enabled = bridgeStatus
                ? bridgeStatus.mode !== 'CASHIER_ONLY' &&
                  (isBar ? bridgeStatus.autoPrintBar : bridgeStatus.autoPrintKitchen)
                : true;
              const stationOnline =
                enabled &&
                (!bridgeStatus ||
                  bridgeStatus.mode !== 'RELAY_AGENT' ||
                  bridgeStatus.agents.some((a) => a.station === 'ALL' || a.station === station));
              const ip = bridgeStatus
                ? isBar
                  ? `${bridgeStatus.barPrinterIp}:${bridgeStatus.barPrinterPort}`
                  : `${bridgeStatus.kitchenPrinterIp}:${bridgeStatus.kitchenPrinterPort}`
                : 'Port 9100';

              return (
                <div
                  key={station}
                  style={{
                    padding: '12px',
                    borderRadius: '8px',
                    border: `1px solid ${stationOnline ? '#d4e0d5' : '#fecaca'}`,
                    backgroundColor: stationOnline ? '#f3f6f3' : '#fef2f2',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                    <span
                      style={{
                        width: '8px',
                        height: '8px',
                        borderRadius: '50%',
                        backgroundColor: !enabled ? '#94a3b8' : stationOnline ? '#2d6a4f' : '#dc2626',
                      }}
                    />
                    <b style={{ fontSize: '13px' }}>{isBar ? 'Printer Bar' : 'Printer Dapur'}</b>
                  </div>
                  <small style={{ color: '#555', display: 'block', marginBottom: '6px' }}>{ip}</small>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                    <span
                      style={{
                        fontSize: '10.5px',
                        color: !enabled ? '#64748b' : stationOnline ? '#2d6a4f' : '#b91c1c',
                        fontWeight: 700,
                      }}
                    >
                      {!enabled
                        ? 'MODE KASIR'
                        : stationOnline
                          ? 'SIAP CETAK'
                          : 'BRIDGE OFFLINE'}
                    </span>
                    {enabled && (
                      <button
                        type="button"
                        disabled={testingStation !== null}
                        onClick={() => handleTestStation(station)}
                        style={{
                          padding: '2px 7px',
                          borderRadius: '5px',
                          border: '1px solid #cbd5e1',
                          background: '#fff',
                          fontSize: '10.5px',
                          fontWeight: 600,
                          cursor: testingStation ? 'wait' : 'pointer',
                        }}
                      >
                        {testingStation === station ? 'Tes...' : 'Tes'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pending or Failed Queue */}
          <h3 style={{ fontSize: '14px', margin: '0 0 10px', color: '#272727' }}>
            Daftar Antrean Tiket Tertunda / Gagal ({queue.length})
          </h3>

          <div style={{ maxHeight: '240px', overflowY: 'auto' }}>
            {loading ? (
              <p style={{ textAlign: 'center', color: '#888', padding: '20px' }}>Memeriksa antrean cetak...</p>
            ) : queue.length === 0 ? (
              <div
                style={{
                  textAlign: 'center',
                  padding: '24px',
                  backgroundColor: '#f9f6ee',
                  borderRadius: '8px',
                  border: '1px dashed #d1d1d1',
                }}
              >
                <Icon name="checkCheck" size={28} className="text-[#2d6a4f] mx-auto mb-1" />
                <b style={{ color: '#2d6a4f', display: 'block' }}>Seluruh Tiket Berhasil Terkirim</b>
                <p style={{ fontSize: '12px', color: '#666', margin: '4px 0 0' }}>
                  Tidak ada tiket checker pesanan yang tertunda di antrean background worker.
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {queue.map((job) => (
                  <div
                    key={job.id}
                    style={{
                      padding: '12px',
                      borderRadius: '8px',
                      border: '1px solid #f8b4b4',
                      backgroundColor: '#fdf2f2',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '8px',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <b style={{ fontSize: '13px', color: '#a32424' }}>
                          {job.doc_type} · Order #{job.order_number}
                        </b>
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 700,
                            padding: '1px 6px',
                            borderRadius: '4px',
                            backgroundColor: '#a32424',
                            color: '#fff',
                          }}
                        >
                          {job.status}
                        </span>
                      </div>
                      <small style={{ color: '#666', display: 'block' }}>
                        Tujuan: {job.target_ip}:{job.target_port} · Retry: {job.retry_count}x
                      </small>
                      {job.error_message && (
                        <small style={{ color: '#a32424', display: 'block', fontStyle: 'italic' }}>
                          Eror: {job.error_message}
                        </small>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        type="button"
                        disabled={processingId === job.id}
                        onClick={() => handleRetry(job.id)}
                        style={{
                          padding: '6px 10px',
                          borderRadius: '6px',
                          border: '1px solid #d1d1d1',
                          backgroundColor: '#fff',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        {processingId === job.id ? 'Mengirim...' : 'Cetak Ulang'}
                      </button>
                      <button
                        type="button"
                        disabled={processingId === job.id}
                        onClick={() => handleFallback(job.id)}
                        className="bo-primary"
                        style={{ padding: '6px 10px', fontSize: '12px' }}
                      >
                        Alihkan ke Kasir
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <footer className="modal-actions" style={{ padding: '14px 20px', borderTop: '1px solid #eee' }}>
          <button type="button" onClick={fetchQueue}>
            <Icon name="rotateCcw" size={16} />
            Perbarui Status
          </button>
          <button type="button" className="bo-primary" onClick={onClose}>
            Tutup
          </button>
        </footer>
      </div>
    </div>
  );
}
