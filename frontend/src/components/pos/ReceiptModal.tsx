'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { rupiah, formatDateTime } from '@/lib/utils';
import { Icon } from '@/components/common/Icons';
import { api, isAndroidApkRuntime } from '@/lib/api';
import {
  buildCheckerEscPos,
  buildCustomerReceiptEscPos,
  buildOpenCashDrawerEscPos,
  getApkCashierPrinterConfig,
  hasApkCashierBluetoothPrinter,
  printEscPosViaApkBluetooth,
  printEscPosViaApkTcp,
  openCashDrawerViaRawBt,
  sendToRawBt,
  triggerSystemPrint,
} from '@/lib/rawbt';
import { StoreSettings } from '@/types';
import { playPrintFailureBeep } from '@/lib/printAlerts';

interface ReceiptModalProps {
  orderData: {
    orderId?: string;
    orderNumber: string;
    orderType: string;
    tableNumber?: string | null;
    cashierName?: string;
    customerName?: string;
    createdAt?: string;
    items: Array<{
      productName: string;
      quantity: number;
      unitPrice: number;
      subtotal: number;
      printTarget?: string;
      notes?: string | null;
      modifiers?: any;
    }>;
    subtotal: number;
    discountAmount: number;
    referralCodeUsed?: string | null;
    claimedDownPayment: number;
    taxRate?: number;
    taxAmount?: number;
    serviceChargeRate?: number;
    serviceChargeAmount?: number;
    roundingAmount?: number;
    totalAmount: number;
    paymentMethod: string;
    cashReceived?: number | null;
    cashChange?: number | null;
    payments?: Array<{
      method: string;
      amountPaid?: number;
      amount?: number;
      cashReceived?: number | null;
      cashChange?: number | null;
      referenceNumber?: string | null;
    }>;
    isOffline?: boolean;
    notes?: string | null;
    ticketSubtitle?: string;
  };
  checkerOnly?: boolean;
  autoPrintOnCheckout?: boolean;
  zIndex?: number;
  onClose: () => void;
}

export function ReceiptModal({
  orderData,
  checkerOnly = false,
  autoPrintOnCheckout = false,
  zIndex,
  onClose,
}: ReceiptModalProps) {
  const [activeTab, setActiveTab] = useState<'CUSTOMER' | 'BAR' | 'KITCHEN'>(() => {
    if (checkerOnly) {
      return orderData.items.some((i) => i.printTarget === 'BAR_PRINTER') ? 'BAR' : 'KITCHEN';
    }
    return 'CUSTOMER';
  });
  const [storeSettings, setStoreSettings] = useState<Partial<StoreSettings> | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const cached = localStorage.getItem('ruang_temu_store_settings_cache');
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [printFeedback, setPrintFeedback] = useState<{ text: string; isError?: boolean } | null>(null);
  const [sendingWifi, setSendingWifi] = useState(false);
  const [isPrintActionBusy, setIsPrintActionBusy] = useState(false);
  const autoPrintedRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (printFeedback?.isError) playPrintFailureBeep();
  }, [printFeedback]);

  useEffect(() => {
    let isMounted = true;
    api.settings
      .get()
      .then((res) => {
        if (isMounted && res.success && res.data) {
          setStoreSettings(res.data);
          try {
            localStorage.setItem('ruang_temu_store_settings_cache', JSON.stringify(res.data));
          } catch {}
        }
      })
      .catch(() => {})
      .finally(() => {
        if (isMounted) setSettingsLoaded(true);
      });
    return () => {
      isMounted = false;
    };
  }, []);

  const [isPrintingTcp, setIsPrintingTcp] = useState(false);
  const browserPrintCopyRef = useRef<HTMLElement | null>(null);

  const activePaperSize: '58mm' | '80mm' = storeSettings?.paper_size === '58mm' ? '58mm' : '80mm';
  const cashierConnMode = storeSettings?.cashier_connection_mode || 'RAWBT';
  const hasCashPayment =
    Array.isArray(orderData.payments) && orderData.payments.length > 0
      ? orderData.payments.some((p) => String(p.method || '').toUpperCase() === 'CASH')
      : String(orderData.paymentMethod || '').toUpperCase() === 'CASH';
  const shouldKickDrawerOnPrint = Boolean(
    storeSettings?.open_cash_drawer_on_cash !== false && hasCashPayment
  );

  const barItems = orderData.items.filter((i) => i.printTarget === 'BAR_PRINTER');
  const kitchenItems = orderData.items.filter((i) => i.printTarget === 'KITCHEN_PRINTER');

  const getCurrentEscPos = () => {
    if (activeTab === 'BAR') {
      return buildCheckerEscPos(orderData, 'BAR', activePaperSize);
    }
    if (activeTab === 'KITCHEN') {
      return buildCheckerEscPos(orderData, 'KITCHEN', activePaperSize);
    }
    return buildCustomerReceiptEscPos(orderData, { ...storeSettings, paper_size: activePaperSize }, {
      openCashDrawer: shouldKickDrawerOnPrint,
    });
  };

  const getCurrentTcpTarget = (): { ip: string; port: number } | null => {
    if (!isAndroidApkRuntime()) return null;
    if (activeTab === 'BAR') {
      const ip = String(storeSettings?.bar_printer_ip || '').trim();
      return ip ? { ip, port: Number(storeSettings?.bar_printer_port) || 9100 } : null;
    }
    if (activeTab === 'KITCHEN') {
      const ip = String(storeSettings?.kitchen_printer_ip || '').trim();
      return ip ? { ip, port: Number(storeSettings?.kitchen_printer_port) || 9100 } : null;
    }
    return getApkCashierPrinterConfig();
  };

  const currentTcpTarget = getCurrentTcpTarget();
  const currentBluetoothPrinter = isAndroidApkRuntime() && activeTab === 'CUSTOMER' && hasApkCashierBluetoothPrinter();

  const printCurrentPage = useCallback(() => {
    browserPrintCopyRef.current?.remove();
    browserPrintCopyRef.current = null;
    const receiptRoot = activeTab === 'CUSTOMER'
      ? document.getElementById('printable-receipt')
      : null;
    if (receiptRoot) {
      const secondCopy = document.createElement('div');
      secondCopy.className = 'receipt-print-copy';
      secondCopy.setAttribute('aria-hidden', 'true');
      secondCopy.style.display = 'none';
      secondCopy.innerHTML = receiptRoot.innerHTML;
      receiptRoot.appendChild(secondCopy);
      browserPrintCopyRef.current = secondCopy;
    }

    const cleanup = () => {
      browserPrintCopyRef.current?.remove();
      browserPrintCopyRef.current = null;
      setIsPrintActionBusy(false);
      onCloseRef.current();
    };
    window.addEventListener('afterprint', cleanup, { once: true });
    setTimeout(triggerSystemPrint, 250);
  }, [activeTab]);

  const handlePrint = () => {
    if (isPrintActionBusy || sendingWifi || isPrintingTcp) return;
    if (isAndroidApkRuntime()) {
      if (currentBluetoothPrinter) {
        void handleBluetoothPrint();
        return;
      }
      if (currentTcpTarget) {
        void handleTcpPrint();
      } else {
        setPrintFeedback({
          text: 'Printer lokal belum diatur. Isi IP dan port printer di Pengaturan APK.',
          isError: true,
        });
        setIsPrintActionBusy(false);
      }
      return;
    }
    setIsPrintActionBusy(true);
    printCurrentPage();
  };

  const handleBluetoothPrint = async () => {
    if (isPrintActionBusy || sendingWifi || isPrintingTcp) return;
    setIsPrintActionBusy(true);
    setPrintFeedback(null);
    try {
      const result = await printEscPosViaApkBluetooth(getCurrentEscPos());
      setPrintFeedback(result.success
        ? { text: 'Struk kasir berhasil dikirim melalui Bluetooth.' }
        : { text: result.error || 'Gagal mencetak melalui Bluetooth kasir.', isError: true });
    } finally {
      setIsPrintActionBusy(false);
    }
  };

  const handleRawBtPrint = () => {
    if (isPrintActionBusy || sendingWifi || isPrintingTcp) return;
    setIsPrintActionBusy(true);
    setPrintFeedback(null);
    const launched = sendToRawBt(getCurrentEscPos());
    if (launched) onClose();
    else {
      setPrintFeedback({
        text: 'Aplikasi RawBT belum terpasang di HP ini. Install RawBT dari Play Store atau atur IP Printer WiFi/LAN di Pengaturan APK.',
        isError: true,
      });
      setIsPrintActionBusy(false);
    }
  };

  const handleTcpPrint = async () => {
    if (!currentTcpTarget) return;
    setIsPrintingTcp(true);
    setPrintFeedback(null);
    try {
      const res = await printEscPosViaApkTcp(
        currentTcpTarget.ip,
        currentTcpTarget.port,
        getCurrentEscPos()
      );
      if (res.success) {
        onClose();
      } else {
        setPrintFeedback({
          text: res.error || `Gagal menghubungi printer ${currentTcpTarget.ip}:${currentTcpTarget.port}`,
          isError: true,
        });
      }
    } finally {
      setIsPrintingTcp(false);
    }
  };

  const handleWifiPrint = async () => {
    if (sendingWifi) return;
    setSendingWifi(true);
    setPrintFeedback(null);
    try {
      const res = await api.print.printCashierReceipt({
        ...orderData,
        openCashDrawer: shouldKickDrawerOnPrint,
      });
      setPrintFeedback({ text: res.message || 'Struk dikirim ke printer WiFi.' });
    } catch (err: any) {
      setPrintFeedback({
        text: err?.message || 'Gagal mengirim struk ke Printer WiFi Kasir.',
        isError: true,
      });
    } finally {
      setSendingWifi(false);
    }
  };

  const handleOpenCashDrawer = async () => {
    setPrintFeedback(null);
    if (cashierConnMode === 'WIFI_BRIDGE') {
      try {
        setSendingWifi(true);
        const res = await api.print.openDrawer();
        setPrintFeedback({ text: res.message || 'Perintah buka laci RJ11 dikirim.' });
      } catch (err: any) {
        setPrintFeedback({ text: err?.message || 'Gagal membuka laci kasir.', isError: true });
      } finally {
        setSendingWifi(false);
      }
      return;
    }
    if (isAndroidApkRuntime() && currentBluetoothPrinter) {
      const result = await printEscPosViaApkBluetooth(buildOpenCashDrawerEscPos());
      setPrintFeedback(result.success
        ? { text: 'Perintah buka laci dikirim melalui Bluetooth.' }
        : { text: result.error || 'Gagal membuka laci melalui Bluetooth.', isError: true });
      return;
    }
    if (isAndroidApkRuntime()) {
      setPrintFeedback({
        text: 'Printer kasir lokal belum diatur. Isi IP dan port printer di Pengaturan APK.',
        isError: true,
      });
      return;
    }
    openCashDrawerViaRawBt();
    setPrintFeedback({
      text:
        cashierConnMode === 'USB_BROWSER'
          ? 'Perintah buka laci dikirim (RawBT). Untuk USB Windows, pastikan opsi Open Cash Drawer aktif di driver VSC TM-80UW.'
          : 'Perintah buka laci RJ11 dikirim via RawBT.',
    });
  };

  useEffect(() => {
    if (!autoPrintOnCheckout || checkerOnly || orderData.isOffline || autoPrintedRef.current || !settingsLoaded) return;
    if (storeSettings?.auto_print_receipt === false) return;
    autoPrintedRef.current = true;

    // The native APK Bluetooth printer is the local source of truth for the
    // cashier receipt. A stale server mode (for example WIFI_BRIDGE) must not
    // suppress automatic printing when a Bluetooth printer is selected.
    if (currentBluetoothPrinter) {
      const escPos = buildCustomerReceiptEscPos(
        orderData,
        { ...storeSettings, paper_size: activePaperSize },
        { openCashDrawer: shouldKickDrawerOnPrint },
      );
      void printEscPosViaApkBluetooth(escPos).then((result) => {
        setPrintFeedback(result.success
          ? { text: 'Struk kasir berhasil dikirim melalui Bluetooth.' }
          : { text: result.error || 'Gagal mencetak melalui Bluetooth kasir.', isError: true });
      });
      return;
    }

    if (cashierConnMode === 'WIFI_BRIDGE' && !orderData.isOffline) {
      // The paid-order listener owns automatic Wi-Fi cashier printing. The
      // server queues one job containing both receipt copies.
      return;
    }

    if (cashierConnMode === 'RAWBT') {
      const escPos = buildCustomerReceiptEscPos(
        orderData,
        { ...storeSettings, paper_size: activePaperSize },
        { openCashDrawer: shouldKickDrawerOnPrint },
      );
      if (currentTcpTarget) {
        void printEscPosViaApkTcp(currentTcpTarget.ip, currentTcpTarget.port, escPos).then((result) => {
          setPrintFeedback(result.success
            ? { text: `Struk kasir berhasil dikirim ke ${currentTcpTarget.ip}:${currentTcpTarget.port}.` }
            : {
                text: result.error || `Gagal mencetak ke printer WiFi ${currentTcpTarget.ip}:${currentTcpTarget.port}.`,
                isError: true,
              });
        });
      } else {
        if (isAndroidApkRuntime()) {
          setPrintFeedback({
            text: 'Auto-cetak dilewati: printer kasir Bluetooth atau IP lokal belum diatur di Pengaturan APK.',
            isError: true,
          });
        } else {
          if (sendToRawBt(escPos)) {
            setPrintFeedback({ text: 'Struk dikirim ke aplikasi RawBT.' });
          } else {
            setPrintFeedback({
              text: 'Printer kasir belum terhubung. Gunakan APK native atau pasang RawBT.',
              isError: true,
            });
          }
        }
      }
      return;
    }

    if (cashierConnMode === 'USB_BROWSER') {
      const timer = setTimeout(() => {
        printCurrentPage();
      }, 250);
      return () => {
        clearTimeout(timer);
      };
    }
  }, [
    autoPrintOnCheckout,
    checkerOnly,
    settingsLoaded,
    storeSettings,
    cashierConnMode,
    activePaperSize,
    shouldKickDrawerOnPrint,
    currentTcpTarget,
    currentBluetoothPrinter,
    orderData,
    activeTab,
    printCurrentPage,
  ]);

  return (
    <div className="bo-modal-layer" style={zIndex ? { zIndex } : undefined} onClick={onClose}>
      <div
        className="bo-modal"
        role="dialog"
        aria-modal="true"
        style={{ maxWidth: '640px', width: '92%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="bo-modal-head">
          <h2>
            {checkerOnly
              ? `Tiket Bar & Dapur · ${orderData.orderNumber}`
              : `Struk #${orderData.orderNumber}`}
          </h2>
          <button onClick={onClose} aria-label="Tutup">
            <Icon name="close" size={18} />
          </button>
        </header>

        {/* Offline Notification Banner */}
        {orderData.isOffline && (
          <div
            style={{
              margin: '12px 18px 0',
              padding: '8px 12px',
              backgroundColor: '#fffbeb',
              border: '1px solid #fde68a',
              borderRadius: '8px',
              color: '#92400e',
              fontSize: '12px',
              lineHeight: 1.4,
            }}
          >
            <strong>Mode Offline:</strong> tersimpan lokal, otomatis sinkron saat online.
          </div>
        )}

        {/* Global Order Note Banner */}
        {orderData.notes && (
          <div
            style={{
              margin: '12px 18px 0',
              padding: '8px 12px',
              backgroundColor: '#fefce8',
              border: '1px solid #fef08a',
              borderRadius: '8px',
              color: '#854d0e',
              fontSize: '12px',
              lineHeight: 1.4,
            }}
          >
            <strong style={{ fontSize: '11px', color: '#a16207', textTransform: 'uppercase' }}>
              Catatan:{' '}
            </strong>
            <span>&quot;{orderData.notes}&quot;</span>
          </div>
        )}

        {/* Tab switchers */}
        <div className="pos-type-tabs" style={{ margin: '12px 20px 0' }}>
          {!checkerOnly && (
            <button
              type="button"
              className={activeTab === 'CUSTOMER' ? 'active' : ''}
              onClick={() => setActiveTab('CUSTOMER')}
            >
              <Icon name="receipt" size={16} />
              <span>Struk Pelanggan</span>
            </button>
          )}
          {barItems.length > 0 && (
            <button
              type="button"
              className={activeTab === 'BAR' ? 'active' : ''}
              onClick={() => setActiveTab('BAR')}
            >
              <Icon name="coffee" size={16} />
              <span>Checker Bar ({barItems.length})</span>
            </button>
          )}
          {kitchenItems.length > 0 && (
            <button
              type="button"
              className={activeTab === 'KITCHEN' ? 'active' : ''}
              onClick={() => setActiveTab('KITCHEN')}
            >
              <Icon name="utensils" size={16} />
              <span>Checker Dapur ({kitchenItems.length})</span>
            </button>
          )}
        </div>

        {/* Print feedback banner */}
        {printFeedback && (
          <div
            style={{
              margin: '12px 18px 0',
              padding: '8px 12px',
              backgroundColor: printFeedback.isError ? '#fef2f2' : '#f0fdf4',
              border: `1px solid ${printFeedback.isError ? '#fecaca' : '#bbf7d0'}`,
              borderRadius: '8px',
              color: printFeedback.isError ? '#b91c1c' : '#15803d',
              fontSize: '12px',
              fontWeight: 600,
              lineHeight: 1.4,
            }}
          >
            {printFeedback.text}
          </div>
        )}

        {/* Printable Paper Preview */}
        <div style={{ flex: '1 1 auto', overflowY: 'auto', padding: '16px 20px' }}>
          <style type="text/css">{`@media print { @page { size: ${activePaperSize} auto; margin: 0; } }`}</style>
          <div
            id="printable-receipt"
            style={
              {
                '--receipt-paper-width': activePaperSize,
                width: activePaperSize === '80mm' ? '360px' : '270px',
                margin: '0 auto',
                backgroundColor: '#fff',
                border: '1px solid #d1d1d1',
                boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                padding: '20px 16px',
                fontFamily: 'monospace',
                fontSize: activePaperSize === '80mm' ? '12.5px' : '11.5px',
                color: '#111',
                lineHeight: 1.4,
              } as React.CSSProperties
            }
          >
            {activeTab === 'CUSTOMER' && (
              <>
                <div style={{ textAlign: 'center', marginBottom: '14px' }}>
                  <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '6px' }}>
                    <img
                      src="/brand/ruang-temu-logo-black.png"
                      alt={storeSettings?.store_name || 'ruang temu.'}
                      style={{
                        height: '32px',
                        width: 'auto',
                        maxWidth: '160px',
                        objectFit: 'contain',
                        display: 'block',
                      }}
                      onError={(e) => {
                        (e.currentTarget as HTMLElement).style.display = 'none';
                        const fallback = e.currentTarget.nextElementSibling as HTMLElement;
                        if (fallback) fallback.style.display = 'block';
                      }}
                    />
                    <b style={{ fontSize: '16px', letterSpacing: '1px', display: 'none' }}>
                      {storeSettings?.store_name || 'RUANG TEMU'}
                    </b>
                  </div>
                  {(storeSettings?.tagline || !storeSettings) && (
                    <span style={{ fontSize: '11px', display: 'block' }}>
                      {storeSettings?.tagline || 'Coffee, Eatery, Community'}
                    </span>
                  )}
                  <span style={{ fontSize: '10px', color: '#555', display: 'block' }}>
                    {storeSettings?.address || 'Jl. Raya Pamekasan No. 24, Madura'}
                  </span>
                  {storeSettings?.phone && (
                    <span style={{ fontSize: '10px', color: '#555', display: 'block' }}>
                      Telp: {storeSettings.phone}
                    </span>
                  )}
                  {orderData.isOffline && (
                    <div
                      style={{
                        margin: '6px 0 2px',
                        padding: '3px 0',
                        border: '1px dashed #111',
                        fontSize: '11px',
                        fontWeight: 700,
                        letterSpacing: '0.5px',
                      }}
                    >
                      [ STRUK TRANSAKSI OFFLINE ]
                    </div>
                  )}
                  <div style={{ margin: '8px 0', borderBottom: '1px dashed #888' }} />
                </div>

                <div style={{ fontSize: '11px', marginBottom: '10px' }}>
                  <div>No : {orderData.orderNumber}</div>
                  <div>Tgl: {formatDateTime(orderData.createdAt || new Date().toISOString())}</div>
                  <div>Kasir: {orderData.cashierName || 'Kasir'}</div>
                  <div>
                    Tipe: {orderData.orderType === 'DINE_IN' ? 'Dine In' : 'Takeaway'}
                    {orderData.tableNumber ? ` | Meja: ${orderData.tableNumber}` : ''}
                  </div>
                  {orderData.customerName && <div>Tamu: {orderData.customerName}</div>}
                  <div style={{ margin: '8px 0', borderBottom: '1px dashed #888' }} />
                </div>

                {/* Items */}
                <div style={{ marginBottom: '10px' }}>
                  {orderData.items.map((item, idx) => (
                    <div key={idx} style={{ marginBottom: '6px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>
                          {item.quantity}x {item.productName}
                        </span>
                        <span>{rupiah(item.subtotal)}</span>
                      </div>
                      {item.notes && (
                        <div style={{ fontSize: '10px', color: '#555', paddingLeft: '14px' }}>
                          * {item.notes}
                        </div>
                      )}
                    </div>
                  ))}
                  <div style={{ margin: '8px 0', borderBottom: '1px dashed #888' }} />
                </div>

                {/* Totals */}
                <div style={{ fontSize: '11px', marginBottom: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Subtotal:</span>
                    <span>{rupiah(orderData.subtotal)}</span>
                  </div>
                  {orderData.discountAmount > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#2d6a4f' }}>
                      <span>
                        {orderData.referralCodeUsed
                          ? `Diskon Referal (${orderData.referralCodeUsed}):`
                          : 'Diskon:'}
                      </span>
                      <span>− {rupiah(orderData.discountAmount)}</span>
                    </div>
                  )}
                  {Number(orderData.serviceChargeAmount || 0) > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#444' }}>
                      <span>Servis ({Number(orderData.serviceChargeRate ?? storeSettings?.service_charge_rate ?? 0)}%):</span>
                      <span>{rupiah(Number(orderData.serviceChargeAmount))}</span>
                    </div>
                  )}
                  {Number(orderData.taxAmount || 0) > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#444' }}>
                      <span>PB1 ({Number(orderData.taxRate ?? storeSettings?.tax_rate ?? 0)}%):</span>
                      <span>{rupiah(Number(orderData.taxAmount))}</span>
                    </div>
                  )}
                  {orderData.claimedDownPayment > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#2d6a4f' }}>
                      <span>Potongan DP:</span>
                      <span>− {rupiah(orderData.claimedDownPayment)}</span>
                    </div>
                  )}
                  {Number(orderData.roundingAmount || 0) !== 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#444' }}>
                      <span>Pembulatan:</span>
                      <span>
                        {Number(orderData.roundingAmount) > 0 ? '+' : '− '}
                        {rupiah(Math.abs(Number(orderData.roundingAmount)))}
                      </span>
                    </div>
                  )}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontWeight: 700,
                      fontSize: '13px',
                      marginTop: '4px',
                      borderTop: '1px solid #111',
                      paddingTop: '4px',
                    }}
                  >
                    <span>TOTAL:</span>
                    <span>{rupiah(orderData.totalAmount)}</span>
                  </div>
                  {orderData.payments && orderData.payments.length > 0 ? (
                    <div style={{ marginTop: '6px' }}>
                      {orderData.payments.map((p, pIdx) => {
                        const legAmount = Number(p.amountPaid ?? p.amount ?? 0);
                        return (
                          <div key={pIdx} style={{ marginTop: pIdx > 0 ? '3px' : 0 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span>Bayar ({p.method}):</span>
                              <span>{rupiah(legAmount)}</span>
                            </div>
                            {p.cashReceived !== undefined && p.cashReceived !== null && Number(p.cashReceived) > legAmount && (
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#555' }}>
                                <span>Tunai Diterima:</span>
                                <span>{rupiah(Number(p.cashReceived))}</span>
                              </div>
                            )}
                            {p.cashChange !== undefined && p.cashChange !== null && Number(p.cashChange) > 0 && (
                              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                <span>Kembalian:</span>
                                <span>{rupiah(Number(p.cashChange))}</span>
                              </div>
                            )}
                            {p.referenceNumber && (
                              <div style={{ fontSize: '10px', color: '#555' }}>Ref: {p.referenceNumber}</div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px' }}>
                        <span>Bayar ({orderData.paymentMethod}):</span>
                        <span>{rupiah(orderData.cashReceived || orderData.totalAmount)}</span>
                      </div>
                      {orderData.cashChange !== undefined && orderData.cashChange !== null && (
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span>Kembalian:</span>
                          <span>{rupiah(orderData.cashChange)}</span>
                        </div>
                      )}
                    </>
                  )}
                  <div style={{ margin: '8px 0', borderBottom: '1px dashed #888' }} />
                </div>

                {/* Global Order Note on Customer Receipt */}
                {orderData.notes && (
                  <div
                    style={{
                      marginBottom: '10px',
                      padding: '6px 8px',
                      border: '1px dashed #888',
                      backgroundColor: '#fafafa',
                      fontSize: '11px',
                    }}
                  >
                    <b>Catatan Pesanan:</b>
                    <div style={{ marginTop: '2px', fontStyle: 'italic' }}>"{orderData.notes}"</div>
                  </div>
                )}

                <div style={{ textAlign: 'center', fontSize: '10px', color: '#444' }}>
                  <div>
                    {Number(orderData.taxAmount || 0) > 0 || Number(orderData.serviceChargeAmount || 0) > 0
                      ? `Harga termasuk PB1 ${Number(orderData.taxRate ?? storeSettings?.tax_rate ?? 0)}% & Servis ${Number(orderData.serviceChargeRate ?? storeSettings?.service_charge_rate ?? 0)}%`
                      : 'Harga Nett (0% Pajak, 0% Layanan)'}
                  </div>
                  <div>{storeSettings?.receipt_footer || 'Terima kasih atas kunjungan Anda!'}</div>
                  {storeSettings?.wifi_ssid && (
                    <div style={{ marginTop: '4px', fontWeight: 700 }}>
                      WiFi: {storeSettings.wifi_ssid}
                      {storeSettings.wifi_password ? ` / ${storeSettings.wifi_password}` : ''}
                    </div>
                  )}
                  {storeSettings?.instagram && (
                    <div style={{ marginTop: '2px', color: '#666' }}>IG: {storeSettings.instagram}</div>
                  )}
                </div>
              </>
            )}

            {activeTab === 'BAR' && (
              <>
                <div style={{ textAlign: 'center', marginBottom: '12px', borderBottom: '2px solid #111', paddingBottom: '6px' }}>
                  <b style={{ fontSize: '15px' }}>CHECKER: BAR KOPI</b>
                  {orderData.ticketSubtitle && (
                    <div style={{ fontSize: '11px', fontWeight: 800, marginTop: '2px', color: '#92400e' }}>
                      [ {orderData.ticketSubtitle} ]
                    </div>
                  )}
                  {orderData.isOffline && (
                    <div style={{ fontSize: '10px', fontWeight: 700, marginTop: '2px' }}>
                      [ OFFLINE - TERSIMPAN LOKAL ]
                    </div>
                  )}
                  <div style={{ fontSize: '11px', marginTop: '4px' }}>
                    {orderData.tableNumber ? `MEJA: ${orderData.tableNumber}` : 'TAKEAWAY'}
                    {orderData.customerName ? ` · ${orderData.customerName}` : ''}
                  </div>
                  <div style={{ fontSize: '10px', color: '#555' }}>
                    {orderData.orderNumber} · {formatDateTime(orderData.createdAt || new Date().toISOString())}
                  </div>
                </div>
                <div style={{ fontSize: '13px' }}>
                  {barItems.map((item, idx) => (
                    <div key={idx} style={{ marginBottom: '8px', borderBottom: '1px dotted #ccc', paddingBottom: '4px' }}>
                      <div style={{ fontWeight: 700 }}>
                        [ ] {item.quantity}x {item.productName}
                      </div>
                      {item.notes && <div style={{ fontSize: '11px', color: '#333' }}>Catatan: {item.notes}</div>}
                    </div>
                  ))}
                </div>
                {orderData.notes && (
                  <div style={{ marginTop: '10px', paddingTop: '6px', borderTop: '2px solid #111', fontSize: '11px' }}>
                    <b>CATATAN PESANAN:</b>
                    <div style={{ marginTop: '2px' }}>"{orderData.notes}"</div>
                  </div>
                )}
              </>
            )}

            {activeTab === 'KITCHEN' && (
              <>
                <div style={{ textAlign: 'center', marginBottom: '12px', borderBottom: '2px solid #111', paddingBottom: '6px' }}>
                  <b style={{ fontSize: '15px' }}>CHECKER: DAPUR MAKANAN</b>
                  {orderData.ticketSubtitle && (
                    <div style={{ fontSize: '11px', fontWeight: 800, marginTop: '2px', color: '#92400e' }}>
                      [ {orderData.ticketSubtitle} ]
                    </div>
                  )}
                  {orderData.isOffline && (
                    <div style={{ fontSize: '10px', fontWeight: 700, marginTop: '2px' }}>
                      [ OFFLINE - TERSIMPAN LOKAL ]
                    </div>
                  )}
                  <div style={{ fontSize: '11px', marginTop: '4px' }}>
                    {orderData.tableNumber ? `MEJA: ${orderData.tableNumber}` : 'TAKEAWAY'}
                    {orderData.customerName ? ` · ${orderData.customerName}` : ''}
                  </div>
                  <div style={{ fontSize: '10px', color: '#555' }}>
                    {orderData.orderNumber} · {formatDateTime(orderData.createdAt || new Date().toISOString())}
                  </div>
                </div>
                <div style={{ fontSize: '13px' }}>
                  {kitchenItems.map((item, idx) => (
                    <div key={idx} style={{ marginBottom: '8px', borderBottom: '1px dotted #ccc', paddingBottom: '4px' }}>
                      <div style={{ fontWeight: 700 }}>
                        [ ] {item.quantity}x {item.productName}
                      </div>
                      {item.notes && <div style={{ fontSize: '11px', color: '#333' }}>Catatan: {item.notes}</div>}
                    </div>
                  ))}
                </div>
                {orderData.notes && (
                  <div style={{ marginTop: '10px', paddingTop: '6px', borderTop: '2px solid #111', fontSize: '11px' }}>
                    <b>CATATAN PESANAN:</b>
                    <div style={{ marginTop: '2px' }}>"{orderData.notes}"</div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <footer className="modal-actions" style={{ padding: '14px 20px', borderTop: '1px solid #eee', flexWrap: 'wrap', gap: '8px' }}>
          {!isAndroidApkRuntime() && (
            <button type="button" disabled={isPrintActionBusy || sendingWifi || isPrintingTcp} onClick={handlePrint} title="Cetak lewat Browser / Driver USB Windows VSC TM-80UW">
              <Icon name="printer" size={16} />
              Cetak USB / Browser
            </button>
          )}
          {cashierConnMode === 'WIFI_BRIDGE' && !checkerOnly && !orderData.isOffline && (
            <button
              type="button"
              disabled={sendingWifi || isPrintActionBusy || isPrintingTcp}
              onClick={handleWifiPrint}
              title="Kirim struk 80mm ke VSC TM-80UW via WiFi Bridge"
              style={{
                backgroundColor: '#edf3ee',
                color: '#2d4334',
                borderColor: '#b7c7b9',
              }}
            >
              <Icon name="printer" size={16} />
              {sendingWifi ? 'Mengirim...' : 'Cetak WiFi (ESC/POS)'}
            </button>
          )}
          {!isAndroidApkRuntime() && (
            <button
              type="button"
              disabled={isPrintActionBusy || sendingWifi || isPrintingTcp}
              onClick={handleRawBtPrint}
              title="Kirim ESC/POS 80mm ke printer 80-VIII-UELW via RawBT (Bluetooth / WiFi)"
              style={{
                backgroundColor: '#edf3ee',
                color: '#2d4334',
                borderColor: '#b7c7b9',
              }}
            >
              <Icon name="printer" size={16} />
              Cetak BT / WiFi (RawBT)
            </button>
          )}
          {currentBluetoothPrinter && (
            <button
              type="button"
              disabled={isPrintActionBusy || sendingWifi || isPrintingTcp}
              onClick={() => void handleBluetoothPrint()}
              title="Cetak langsung melalui Bluetooth printer kasir"
              style={{
                backgroundColor: '#edf3ee',
                color: '#2d4334',
                borderColor: '#b7c7b9',
              }}
            >
              <Icon name="printer" size={16} />
              Cetak Bluetooth Kasir
            </button>
          )}
          {currentTcpTarget && (
            <button
              type="button"
              disabled={isPrintingTcp || isPrintActionBusy || sendingWifi}
              onClick={handleTcpPrint}
              title={`Cetak langsung ke printer jaringan ${currentTcpTarget.ip}:${currentTcpTarget.port}`}
              style={{
                backgroundColor: '#eff6ff',
                color: '#1d4ed8',
                borderColor: '#bfdbfe',
              }}
            >
              <Icon name="printer" size={16} />
              {isPrintingTcp ? 'Mencetak...' : 'Cetak WiFi / LAN'}
            </button>
          )}
          {isAndroidApkRuntime() && !currentTcpTarget && !currentBluetoothPrinter && (
            <span style={{ color: '#92400e', fontSize: '11px', alignSelf: 'center' }}>
              Atur IP printer di Pengaturan APK untuk mencetak langsung.
            </span>
          )}
          {!checkerOnly && (
            <button
              type="button"
              disabled={sendingWifi}
              onClick={handleOpenCashDrawer}
              title="Buka laci uang yang terhubung ke port RJ11 VSC TM-80UW"
              style={{
                backgroundColor: '#fffbeb',
                color: '#92400e',
                borderColor: '#fde68a',
              }}
            >
              Buka Laci (RJ11)
            </button>
          )}
          <button type="button" className="bo-primary" onClick={onClose}>
            <Icon name="check" size={16} />
            {checkerOnly ? 'Selesai' : 'Pesanan Baru Selesai'}
          </button>
        </footer>
      </div>
    </div>
  );
}
