'use client';

import React, { useEffect, useState } from 'react';
import { api, resolveApiOrigin } from '@/lib/api';
import { buildTestTicketEscPos, sendToRawBt } from '@/lib/rawbt';
import { CashierConnectionMode, PrintBridgeStatus, PrinterDispatchMode, StoreSettings } from '@/types';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { NumberInput } from '@/components/ui/number-input';
import {
  Store,
  Printer,
  Receipt,
  Save,
  CheckCircle2,
  RotateCcw,
  Coffee,
  MapPin,
  ShieldCheck,
  Wifi,
  Copy,
  RefreshCw,
  QrCode,
  BellRing,
  Gift,
} from 'lucide-react';

const DEFAULT_JASHUB_QRIS_STATIC =
  '00020101021126570011ID.DANA.WWW011893600915396426270802099642627080303UMI51440014ID.CO.QRIS.WWW0215ID10254224831030303UMI5204899953033605802ID5921Jashub store, Service6012Kab. Sampang6105692816304764D';

export function AdminSettingsView() {
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<'PROFILE' | 'CASHIER' | 'PRINTERS' | 'ATTENDANCE' | 'REFERRAL' | 'QRIS'>('PROFILE');
  const [previewStation, setPreviewStation] = useState<'CASHIER' | 'BAR' | 'KITCHEN'>('CASHIER');

  // Form Fields: Profil
  const [storeName, setStoreName] = useState('RUANG TEMU');
  const [tagline, setTagline] = useState('Coffee, Eatery, Community');
  const [address, setAddress] = useState('Jl. Raya Pamekasan No. 24, Madura');
  const [phone, setPhone] = useState('081234567890');
  const [instagram, setInstagram] = useState('@ruangtemu.cafe');
  const [wifiSsid, setWifiSsid] = useState('Ruang Temu Cafe');
  const [wifiPassword, setWifiPassword] = useState('temudulu123');

  // Form Fields: Kasir & Struk
  const [receiptFooter, setReceiptFooter] = useState('Terima kasih telah berkunjung ke Ruang Temu! Follow IG: @ruangtemu.cafe');
  const [roundingRule, setRoundingRule] = useState('100');
  const [taxRate, setTaxRate] = useState('0');
  const [serviceChargeRate, setServiceChargeRate] = useState('0');

  // Form Fields: Printer Stasion
  const [paperSize, setPaperSize] = useState<'58mm' | '80mm'>('80mm');
  const [autoPrintReceipt, setAutoPrintReceipt] = useState(true);
  const [autoPrintBar, setAutoPrintBar] = useState(true);
  const [autoPrintKitchen, setAutoPrintKitchen] = useState(true);
  const [cashierPrinterName, setCashierPrinterName] = useState('VSC TM-80UW 80mm');
  const [cashierConnectionMode, setCashierConnectionMode] = useState<CashierConnectionMode>('RAWBT');
  const [cashierPrinterIp, setCashierPrinterIp] = useState('192.168.1.199');
  const [cashierPrinterPort, setCashierPrinterPort] = useState('9100');
  const [openCashDrawerOnCash, setOpenCashDrawerOnCash] = useState(true);
  const [barPrinterName, setBarPrinterName] = useState('Printer Bar Checker');
  const [kitchenPrinterName, setKitchenPrinterName] = useState('Printer Dapur Checker');
  const [printerDispatchMode, setPrinterDispatchMode] = useState<PrinterDispatchMode>('RELAY_AGENT');
  const [barPrinterIp, setBarPrinterIp] = useState('192.168.1.200');
  const [barPrinterPort, setBarPrinterPort] = useState('9100');
  const [kitchenPrinterIp, setKitchenPrinterIp] = useState('192.168.1.201');
  const [kitchenPrinterPort, setKitchenPrinterPort] = useState('9100');
  const [printWebhookUrl, setPrintWebhookUrl] = useState('');
  const [printAgentToken, setPrintAgentToken] = useState('');
  const [bridgeStatus, setBridgeStatus] = useState<PrintBridgeStatus | null>(null);
  const [testingRemoteStation, setTestingRemoteStation] = useState<'BAR' | 'KITCHEN' | 'CASHIER' | 'DRAWER' | null>(null);

  // Form Fields: Absensi & GPS
  const [attendanceLat, setAttendanceLat] = useState('-7.160500');
  const [attendanceLng, setAttendanceLng] = useState('113.479500');
  const [attendanceRadius, setAttendanceRadius] = useState('100');
  const [attendanceClockInTime, setAttendanceClockInTime] = useState('09:00');
  const [attendanceClockOutTime, setAttendanceClockOutTime] = useState('17:00');
  const [attendanceLateTolerance, setAttendanceLateTolerance] = useState('15');
  const [attendanceRequireCafeWifi, setAttendanceRequireCafeWifi] = useState(true);
  const [attendanceAllowedIps, setAttendanceAllowedIps] = useState('192.168.0.,192.168.1.,127.0.0.1,::1');
  const [attendanceMinFaceMatchPct, setAttendanceMinFaceMatchPct] = useState('78');
  const [attendanceMaxGpsAccuracy, setAttendanceMaxGpsAccuracy] = useState('100');
  const [detectedNetwork, setDetectedNetwork] = useState<{ clientIp: string; suggestedSubnet: string } | null>(null);
  const [isGettingGps, setIsGettingGps] = useState(false);

  // Form Fields: QRIS Dinamis & Notifikasi Bank HP Kasir
  const [qrisStaticString, setQrisStaticString] = useState(DEFAULT_JASHUB_QRIS_STATIC);
  const [qrisNmid, setQrisNmid] = useState('');
  const [qrisAllowedApps, setQrisAllowedApps] = useState('dana,bca,merchant,mybca,brimo,livin,bni,qris');
  const [qrisUseUniqueCode, setQrisUseUniqueCode] = useState(true);
  const [qrisNotifySecret, setQrisNotifySecret] = useState('');
  const [qrisLogs, setQrisLogs] = useState<any[]>([]);
  const [isLoadingQrisLogs, setIsLoadingQrisLogs] = useState(false);
  const [simApp, setSimApp] = useState('BCA Merchant');
  const [simAmount, setSimAmount] = useState('');
  const [simText, setSimText] = useState('');
  const [isSimulatingQris, setIsSimulatingQris] = useState(false);

  // Form Fields: Program Referal Member
  const [referralEnabled, setReferralEnabled] = useState(true);
  const [referralDiscountType, setReferralDiscountType] = useState<'PERCENT' | 'FIXED_AMOUNT'>('PERCENT');
  const [referralDiscountValue, setReferralDiscountValue] = useState('10');
  const [referralMaxDiscount, setReferralMaxDiscount] = useState('15000');
  const [referralMinSpend, setReferralMinSpend] = useState('30000');
  const [referralPointsPer10k, setReferralPointsPer10k] = useState('1');
  const [referralMaxPointsPerOrder, setReferralMaxPointsPerOrder] = useState('');
  const [loyaltyEarnSpendUnit, setLoyaltyEarnSpendUnit] = useState('10000');
  const [loyaltyPointValueIdr, setLoyaltyPointValueIdr] = useState('100');

  // Feedback Toast
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  const loadSettings = async () => {
    setIsLoading(true);
    try {
      const res = await api.settings.get();
      if (res.success && res.data) {
        const d = res.data;
        setSettings(d);
        setStoreName(d.store_name || 'RUANG TEMU');
        setTagline(d.tagline || 'Coffee, Eatery, Community');
        setAddress(d.address || 'Jl. Raya Pamekasan No. 24, Madura');
        setPhone(d.phone || '081234567890');
        setInstagram(d.instagram || '@ruangtemu.cafe');
        setWifiSsid(d.wifi_ssid || 'Ruang Temu Cafe');
        setWifiPassword(d.wifi_password || '');
        setReceiptFooter(d.receipt_footer || 'Terima kasih telah berkunjung ke Ruang Temu!');
        setRoundingRule(d.rounding_rule?.toString() || '100');
        setTaxRate(d.tax_rate?.toString() || '0');
        setServiceChargeRate(d.service_charge_rate?.toString() || '0');
        setPaperSize(d.paper_size || '80mm');
        setAutoPrintReceipt(d.auto_print_receipt !== false);
        setAutoPrintBar(d.auto_print_bar !== false);
        setAutoPrintKitchen(d.auto_print_kitchen !== false);
        setCashierPrinterName(d.cashier_printer_name || 'VSC TM-80UW 80mm');
        setCashierConnectionMode((d.cashier_connection_mode as CashierConnectionMode) || 'RAWBT');
        setCashierPrinterIp(d.cashier_printer_ip || '192.168.1.199');
        setCashierPrinterPort(String(d.cashier_printer_port || 9100));
        setOpenCashDrawerOnCash(d.open_cash_drawer_on_cash !== false);
        setBarPrinterName(d.bar_printer_name || 'Printer Bar Checker');
        setKitchenPrinterName(d.kitchen_printer_name || 'Printer Dapur Checker');
        setPrinterDispatchMode((d.printer_dispatch_mode as PrinterDispatchMode) || 'RELAY_AGENT');
        setBarPrinterIp(d.bar_printer_ip || '192.168.1.200');
        setBarPrinterPort(String(d.bar_printer_port || 9100));
        setKitchenPrinterIp(d.kitchen_printer_ip || '192.168.1.201');
        setKitchenPrinterPort(String(d.kitchen_printer_port || 9100));
        setPrintWebhookUrl(d.print_webhook_url || '');
        setPrintAgentToken(d.print_agent_token || '');
        api.print
          .getStatus()
          .then((ps) => {
            if (ps?.success && ps.data) setBridgeStatus(ps.data);
          })
          .catch(() => {});
        setAttendanceLat(
          d.attendance_lat !== null && d.attendance_lat !== undefined ? String(d.attendance_lat) : '-7.160500'
        );
        setAttendanceLng(
          d.attendance_lng !== null && d.attendance_lng !== undefined ? String(d.attendance_lng) : '113.479500'
        );
        setAttendanceRadius(
          d.attendance_radius_meters !== null && d.attendance_radius_meters !== undefined
            ? String(d.attendance_radius_meters)
            : '100'
        );
        setAttendanceClockInTime(d.attendance_clock_in_time || '09:00');
        setAttendanceClockOutTime(d.attendance_clock_out_time || '17:00');
        setAttendanceLateTolerance(
          d.attendance_late_tolerance_minutes !== null && d.attendance_late_tolerance_minutes !== undefined
            ? String(d.attendance_late_tolerance_minutes)
            : '15'
        );
        setAttendanceRequireCafeWifi(d.attendance_require_cafe_wifi !== false);
        setAttendanceAllowedIps(d.attendance_allowed_ips || '192.168.0.,192.168.1.,127.0.0.1,::1');
        setAttendanceMinFaceMatchPct(
          d.attendance_min_face_match_pct !== null && d.attendance_min_face_match_pct !== undefined
            ? String(d.attendance_min_face_match_pct)
            : '78'
        );
        setAttendanceMaxGpsAccuracy(
          d.attendance_max_gps_accuracy_meters !== null && d.attendance_max_gps_accuracy_meters !== undefined
            ? String(d.attendance_max_gps_accuracy_meters)
            : '100'
        );
        setQrisStaticString((d.qris_static_string || '').trim() || DEFAULT_JASHUB_QRIS_STATIC);
        setQrisNmid((d.qris_nmid || '').trim());
        setQrisAllowedApps(d.qris_allowed_apps || 'dana,bca,merchant,mybca,brimo,livin,bni,qris');
        setQrisUseUniqueCode(d.qris_use_unique_code !== false);
        setQrisNotifySecret(d.qris_notify_secret || '');
        api.qris
          .getLogs()
          .then((lr) => {
            if (lr?.success && Array.isArray(lr.data)) setQrisLogs(lr.data);
          })
          .catch(() => {});
        setReferralEnabled(d.referral_enabled !== false);
        setReferralDiscountType(d.referral_discount_type === 'FIXED_AMOUNT' ? 'FIXED_AMOUNT' : 'PERCENT');
        setReferralDiscountValue(
          d.referral_discount_value !== null && d.referral_discount_value !== undefined
            ? String(d.referral_discount_value)
            : '10'
        );
        setReferralMaxDiscount(
          d.referral_max_discount !== null && d.referral_max_discount !== undefined
            ? String(d.referral_max_discount)
            : ''
        );
        setReferralMinSpend(
          d.referral_min_spend !== null && d.referral_min_spend !== undefined
            ? String(d.referral_min_spend)
            : '30000'
        );
        setReferralPointsPer10k(
          d.referral_points_per_10k !== null && d.referral_points_per_10k !== undefined
            ? String(d.referral_points_per_10k)
            : '1'
        );
        setReferralMaxPointsPerOrder(
          d.referral_max_points_per_order !== null && d.referral_max_points_per_order !== undefined
            ? String(d.referral_max_points_per_order)
            : ''
        );
        setLoyaltyEarnSpendUnit(
          d.loyalty_earn_spend_unit !== null && d.loyalty_earn_spend_unit !== undefined
            ? String(d.loyalty_earn_spend_unit)
            : '10000'
        );
        setLoyaltyPointValueIdr(
          d.loyalty_point_value_idr !== null && d.loyalty_point_value_idr !== undefined
            ? String(d.loyalty_point_value_idr)
            : '100'
        );
        if (res.meta) {
          setDetectedNetwork(res.meta);
        }
      }
    } catch (err: any) {
      console.error('Failed to load store settings:', err);
      showToast('Gagal memuat pengaturan toko.', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);

    try {
      const payload = {
        store_name: storeName.trim(),
        tagline: tagline.trim(),
        address: address.trim(),
        phone: phone.trim(),
        instagram: instagram.trim(),
        wifi_ssid: wifiSsid.trim(),
        wifi_password: wifiPassword.trim(),
        receipt_footer: receiptFooter.trim(),
        rounding_rule: Number(roundingRule) || 100,
        tax_rate: Number(taxRate) || 0,
        service_charge_rate: Number(serviceChargeRate) || 0,
        paper_size: paperSize,
        auto_print_receipt: autoPrintReceipt,
        auto_print_bar: autoPrintBar,
        auto_print_kitchen: autoPrintKitchen,
        cashier_printer_name: cashierPrinterName.trim(),
        cashier_connection_mode: cashierConnectionMode,
        cashier_printer_ip: cashierPrinterIp.trim() || '192.168.1.199',
        cashier_printer_port: Number(cashierPrinterPort) || 9100,
        open_cash_drawer_on_cash: openCashDrawerOnCash,
        bar_printer_name: barPrinterName.trim(),
        kitchen_printer_name: kitchenPrinterName.trim(),
        printer_dispatch_mode: printerDispatchMode,
        bar_printer_ip: barPrinterIp.trim() || '192.168.1.200',
        bar_printer_port: Number(barPrinterPort) || 9100,
        kitchen_printer_ip: kitchenPrinterIp.trim() || '192.168.1.201',
        kitchen_printer_port: Number(kitchenPrinterPort) || 9100,
        print_webhook_url: printWebhookUrl.trim() || null,
        attendance_lat: attendanceLat.trim() !== '' ? Number(attendanceLat) : undefined,
        attendance_lng: attendanceLng.trim() !== '' ? Number(attendanceLng) : undefined,
        attendance_radius_meters: Math.max(10, Number(attendanceRadius) || 100),
        attendance_clock_in_time: attendanceClockInTime || '09:00',
        attendance_clock_out_time: attendanceClockOutTime || '17:00',
        attendance_late_tolerance_minutes: Math.max(0, Number(attendanceLateTolerance) || 0),
        attendance_require_cafe_wifi: attendanceRequireCafeWifi,
        attendance_allowed_ips: attendanceAllowedIps.trim() || '192.168.0.,192.168.1.,127.0.0.1,::1',
        attendance_min_face_match_pct: Math.min(95, Math.max(60, Number(attendanceMinFaceMatchPct) || 78)),
        attendance_max_gps_accuracy_meters: Math.min(1000, Math.max(10, Number(attendanceMaxGpsAccuracy) || 100)),
        qris_static_string: qrisStaticString.trim() || DEFAULT_JASHUB_QRIS_STATIC,
        qris_nmid: qrisNmid.trim() ? qrisNmid.trim().toUpperCase() : undefined,
        qris_allowed_apps: qrisAllowedApps.trim() || 'dana,bca,merchant,mybca,brimo,livin,bni,qris',
        qris_use_unique_code: qrisUseUniqueCode,
        referral_enabled: referralEnabled,
        referral_discount_type: referralDiscountType,
        referral_discount_value: Math.max(0, Number(referralDiscountValue) || 0),
        referral_max_discount:
          referralDiscountType === 'PERCENT' && referralMaxDiscount.trim() !== ''
            ? Math.max(0, Number(referralMaxDiscount) || 0)
            : null,
        referral_min_spend: Math.max(0, Number(referralMinSpend) || 0),
        referral_points_per_10k: Math.max(0, Math.floor(Number(referralPointsPer10k) || 0)),
        referral_max_points_per_order:
          referralMaxPointsPerOrder.trim() !== ''
            ? Math.max(1, Math.floor(Number(referralMaxPointsPerOrder) || 1))
            : null,
        loyalty_earn_spend_unit: Math.max(0, Number(loyaltyEarnSpendUnit) || 0),
        loyalty_point_value_idr: Math.max(0, Number(loyaltyPointValueIdr) || 0),
      };

      const res = await api.settings.update(payload);
      if (res.success) {
        showToast('Pengaturan kafe & printer berhasil disimpan!');
        setSettings(res.data);
        if (typeof window !== 'undefined' && res.data) {
          localStorage.setItem('ruang_temu_store_settings_cache', JSON.stringify(res.data));
        }
        if (res.data?.print_agent_token) {
          setPrintAgentToken(res.data.print_agent_token);
        }
        api.print
          .getStatus()
          .then((ps) => {
            if (ps?.success && ps.data) setBridgeStatus(ps.data);
          })
          .catch(() => {});
      }
    } catch (err: any) {
      showToast(err.message || 'Gagal menyimpan pengaturan.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) {
      showToast('Browser tidak mendukung geolokasi GPS.', 'error');
      return;
    }
    setIsGettingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setAttendanceLat(pos.coords.latitude.toFixed(6));
        setAttendanceLng(pos.coords.longitude.toFixed(6));
        setIsGettingGps(false);
        showToast('Koordinat lokasi kafe saat ini berhasil diambil.');
      },
      (err) => {
        setIsGettingGps(false);
        showToast(`Gagal mengambil lokasi GPS: ${err.message}`, 'error');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleRawBtTestPrint = () => {
    const bytes = buildTestTicketEscPos(previewStation, {
      store_name: storeName,
      paper_size: paperSize,
    });
    sendToRawBt(bytes);
  };

  const handleCopyToken = async () => {
    if (!printAgentToken) return;
    try {
      await navigator.clipboard.writeText(printAgentToken);
      showToast('Token Print Bridge disalin ke clipboard.');
    } catch {
      showToast('Gagal menyalin otomatis, silakan salin manual.', 'error');
    }
  };

  const handleRegenerateToken = async () => {
    try {
      const res = await api.settings.update({ regenerate_agent_token: true });
      if (res.success && res.data?.print_agent_token) {
        setPrintAgentToken(res.data.print_agent_token);
        showToast('Token Print Bridge baru berhasil dibuat. Perbarui token di ESP32/Termux!');
      }
    } catch (err: any) {
      showToast(err.message || 'Gagal mereset token Print Bridge.', 'error');
    }
  };

  const handleRemoteStationTest = async (station: 'BAR' | 'KITCHEN' | 'CASHIER' | 'DRAWER') => {
    setTestingRemoteStation(station);
    try {
      if (station === 'DRAWER' && cashierConnectionMode !== 'WIFI_BRIDGE') {
        const { openCashDrawerViaRawBt } = await import('@/lib/rawbt');
        openCashDrawerViaRawBt();
        showToast('Perintah buka laci kasir RJ11 dikirim via RawBT.');
        return;
      }
      const res = await api.print.testStation(station);
      showToast(res.message, res.success ? 'success' : 'error');
    } catch (err: any) {
      showToast(err.message || `Gagal tes cetak printer ${station}.`, 'error');
    } finally {
      setTestingRemoteStation(null);
      api.print
        .getStatus()
        .then((ps) => {
          if (ps?.success && ps.data) setBridgeStatus(ps.data);
        })
        .catch(() => {});
    }
  };

  // Test Print active preview
  const handleTestPrint = () => {
    const printWindow = window.open('', '_blank', 'width=380,height=600');
    if (!printWindow) {
      alert('Izinkan pop-up peramban untuk melihat pratinjau cetak printer.');
      return;
    }

    const previewElement = document.getElementById('thermal-ticket-preview');
    if (!previewElement) return;

    printWindow.document.write(`
      <html>
        <head>
          <title>Test Print - ${previewStation}</title>
          <style>
            @page { margin: 0; size: ${paperSize === '80mm' ? '80mm' : '58mm'} auto; }
            body {
              font-family: monospace;
              font-size: 11px;
              line-height: 1.4;
              margin: 4px;
              color: #000;
              width: ${paperSize === '80mm' ? '280px' : '200px'};
            }
            .dashed { border-bottom: 1px dashed #000; margin: 6px 0; }
          </style>
        </head>
        <body>
          ${previewElement.innerHTML}
          <script>
            window.onload = function() {
              window.print();
              setTimeout(function() { window.close(); }, 500);
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Toast Notification */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            top: '20px',
            right: '24px',
            zIndex: 99999,
            background: toastMessage.type === 'success' ? '#2e7d32' : '#c62828',
            color: '#ffffff',
            padding: '10px 18px',
            borderRadius: '8px',
            boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
            fontSize: '13px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <CheckCircle2 size={16} />
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* ACTION & HEADER BAR */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          background: '#ffffff',
          padding: '14px 18px',
          borderRadius: '12px',
          border: '1px solid #e7e8e3',
        }}
      >
        <div>
          <h2 style={{ fontSize: '16px', fontWeight: 700, color: '#1c2826', margin: 0 }}>
            Pengaturan Kafe & Format Printer
          </h2>
          <div style={{ fontSize: '11.5px', color: '#71717a', marginTop: '2px' }}>
            Atur identitas outlet, format struk kasir, serta target tiket pesanan stasion Bar dan Dapur
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={loadSettings}
            disabled={isLoading}
            title="Muat ulang pengaturan"
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '8px',
              border: '1px solid #dcdfd5',
              background: '#fbfbf9',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#4b5563',
              cursor: 'pointer',
            }}
          >
            <RotateCcw size={14} className={isLoading ? 'animate-spin' : ''} />
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '0 16px',
              height: '34px',
              background: '#57695b',
              color: '#ffffff',
              border: 'none',
              borderRadius: '8px',
              fontWeight: 600,
              fontSize: '12.5px',
              cursor: isSaving ? 'wait' : 'pointer',
              transition: 'background 0.1s ease',
            }}
          >
            <Save size={14} />
            <span>{isSaving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
          </button>
        </div>
      </div>

      {/* 2-COLUMN GRID: FORM CONFIG (LEFT) & LIVE TICKET PREVIEW (RIGHT) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))',
          gap: '20px',
          alignItems: 'start',
        }}
      >
        {/* LEFT COLUMN: SETTINGS TABS & FORM */}
        <div
          style={{
            background: '#ffffff',
            borderRadius: '12px',
            border: '1px solid #e7e8e3',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            overflow: 'hidden',
          }}
        >
          {/* Tab Switcher */}
          <div
            style={{
              display: 'flex',
              borderBottom: '1px solid #e7e8e3',
              background: '#fbfbf9',
              padding: '4px 6px',
              gap: '4px',
            }}
          >
            {(
              [
                { id: 'PROFILE', label: 'Profil Kafe', icon: Store },
                { id: 'CASHIER', label: 'Kasir & Struk', icon: Receipt },
                { id: 'REFERRAL', label: 'Poin & Referal', icon: Gift },
                { id: 'PRINTERS', label: 'Stasion Printer', icon: Printer },
                { id: 'ATTENDANCE', label: 'Absensi & GPS', icon: MapPin },
                { id: 'QRIS', label: 'QRIS Bank', icon: QrCode },
              ] as const
            ).map((t) => {
              const isSelected = activeTab === t.id;
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '8px 12px',
                    borderRadius: '7px',
                    border: 'none',
                    background: isSelected ? '#ffffff' : 'transparent',
                    color: isSelected ? '#1c2826' : '#64746b',
                    fontWeight: isSelected ? 700 : 500,
                    fontSize: '12px',
                    cursor: 'pointer',
                    boxShadow: isSelected ? '0 1px 3px rgba(0,0,0,0.06)' : 'none',
                    transition: 'all 0.1s ease',
                  }}
                >
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* Form Fields by Active Tab */}
          <form onSubmit={handleSave} style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {/* TAB 1: PROFIL KAFE */}
            {activeTab === 'PROFILE' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                      Nama Outlet / Kafe <span style={{ color: '#b91c1c' }}>*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={storeName}
                      onChange={(e) => setStoreName(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid #d1d5db',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        outline: 'none',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                      Slogan / Tagline
                    </label>
                    <input
                      type="text"
                      value={tagline}
                      onChange={(e) => setTagline(e.target.value)}
                      placeholder="Tagline"
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid #d1d5db',
                        fontSize: '12.5px',
                        outline: 'none',
                      }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                    Alamat Lengkap Outlet
                  </label>
                  <textarea
                    rows={2}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid #d1d5db',
                      fontSize: '12px',
                      outline: 'none',
                      fontFamily: 'inherit',
                    }}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                      No. Telepon / WhatsApp
                    </label>
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Telepon"
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid #d1d5db',
                        fontSize: '12.5px',
                        outline: 'none',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                      Instagram Kafe
                    </label>
                    <input
                      type="text"
                      value={instagram}
                      onChange={(e) => setInstagram(e.target.value)}
                      placeholder="Instagram"
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid #d1d5db',
                        fontSize: '12.5px',
                        outline: 'none',
                      }}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                      Nama WiFi Kafe (SSID)
                    </label>
                    <input
                      type="text"
                      value={wifiSsid}
                      onChange={(e) => setWifiSsid(e.target.value)}
                      placeholder="SSID"
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid #d1d5db',
                        fontSize: '12.5px',
                        outline: 'none',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                      Password WiFi
                    </label>
                    <input
                      type="text"
                      value={wifiPassword}
                      onChange={(e) => setWifiPassword(e.target.value)}
                      placeholder="Password"
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid #d1d5db',
                        fontSize: '12.5px',
                        outline: 'none',
                      }}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: KASIR & STRUK */}
            {activeTab === 'CASHIER' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                      Pembulatan Tunai Kasir
                    </label>
                    <Select value={roundingRule} onValueChange={setRoundingRule}>
                      <SelectTrigger style={{ width: '100%', height: '36px', background: '#ffffff', borderRadius: '8px', border: '1px solid #d1d5db' }}>
                        <SelectValue placeholder="Pembulatan" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1">Tanpa Pembulatan (Rp 1)</SelectItem>
                        <SelectItem value="100">Bulat ke Rp 100 terdekat</SelectItem>
                        <SelectItem value="500">Bulat ke Rp 500 terdekat</SelectItem>
                        <SelectItem value="1000">Bulat ke Rp 1.000 terdekat</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                      Pajak Resto / PB1 (%)
                    </label>
                    <NumberInput
                      allowDecimal
                      value={taxRate}
                      onChange={(e) => setTaxRate(e.target.value)}
                      placeholder="0"
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid #d1d5db',
                        fontSize: '12.5px',
                        outline: 'none',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                      Service Charge (%)
                    </label>
                    <NumberInput
                      allowDecimal
                      value={serviceChargeRate}
                      onChange={(e) => setServiceChargeRate(e.target.value)}
                      placeholder="0"
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid #d1d5db',
                        fontSize: '12.5px',
                        outline: 'none',
                      }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                    Pesan Kaki Struk (Receipt Footer)
                  </label>
                  <textarea
                    rows={2}
                    value={receiptFooter}
                    onChange={(e) => setReceiptFooter(e.target.value)}
                    placeholder="Footer"
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid #d1d5db',
                      fontSize: '12px',
                      outline: 'none',
                      fontFamily: 'inherit',
                    }}
                  />
                </div>
              </div>
            )}

            {/* TAB 2B: POIN LOYALITAS & PROGRAM REFERAL MEMBER */}
            {activeTab === 'REFERRAL' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div
                  style={{
                    padding: '12px',
                    borderRadius: '10px',
                    background: '#f8faf8',
                    border: '1px solid #e7e8e3',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#1c2826' }}>
                    Aturan Poin Loyalitas Umum
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                        Belanja per 1 Poin (Rp)
                      </label>
                      <NumberInput
                        value={loyaltyEarnSpendUnit}
                        onChange={(e) => setLoyaltyEarnSpendUnit(e.target.value)}
                        placeholder="10000"
                        style={{
                          width: '100%',
                          padding: '8px 10px',
                          borderRadius: '8px',
                          border: '1px solid #d1d5db',
                          fontSize: '12.5px',
                          outline: 'none',
                          background: '#ffffff',
                        }}
                      />
                      <span style={{ display: 'block', fontSize: '10.5px', color: '#64748b', marginTop: '3px' }}>
                        Default Rp 10.000 = 1 poin pembeli (isi 0 untuk menonaktifkan)
                      </span>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                        Nilai Tukar 1 Poin (Rp)
                      </label>
                      <NumberInput
                        value={loyaltyPointValueIdr}
                        onChange={(e) => setLoyaltyPointValueIdr(e.target.value)}
                        placeholder="100"
                        style={{
                          width: '100%',
                          padding: '8px 10px',
                          borderRadius: '8px',
                          border: '1px solid #d1d5db',
                          fontSize: '12.5px',
                          outline: 'none',
                          background: '#ffffff',
                        }}
                      />
                      <span style={{ display: 'block', fontSize: '10.5px', color: '#64748b', marginTop: '3px' }}>
                        Default 1 poin = Rp 100 potongan saat ditukar di kasir
                      </span>
                    </div>
                  </div>
                </div>

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: referralEnabled ? '1px solid #bbf7d0' : '1px solid #e7e8e3',
                    background: referralEnabled ? '#f0fdf4' : '#fafaf8',
                    cursor: 'pointer',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#1c2826' }}>
                      Aktifkan Program Kode Referal
                    </div>
                    <div style={{ fontSize: '11px', color: '#64746b', marginTop: '2px' }}>
                      Pembeli mendapat diskon & pemilik kode referal mendapat poin otomatis
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={referralEnabled}
                    onChange={(e) => setReferralEnabled(e.target.checked)}
                    style={{ width: '18px', height: '18px', accentColor: '#57695b', cursor: 'pointer' }}
                  />
                </label>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                      Jenis Diskon Pelanggan
                    </label>
                    <Select
                      value={referralDiscountType}
                      onValueChange={(v) => setReferralDiscountType(v === 'FIXED_AMOUNT' ? 'FIXED_AMOUNT' : 'PERCENT')}
                    >
                      <SelectTrigger style={{ width: '100%', height: '36px', background: '#ffffff', borderRadius: '8px', border: '1px solid #d1d5db' }}>
                        <SelectValue placeholder="Pilih tipe" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="PERCENT">Persentase (%)</SelectItem>
                        <SelectItem value="FIXED_AMOUNT">Nominal Tetap (Rp)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                      {referralDiscountType === 'PERCENT' ? 'Besaran Diskon (%)' : 'Nominal Diskon (Rp)'}
                    </label>
                    <NumberInput
                      allowDecimal={referralDiscountType === 'PERCENT'}
                      value={referralDiscountValue}
                      onChange={(e) => setReferralDiscountValue(e.target.value)}
                      placeholder={referralDiscountType === 'PERCENT' ? '10' : '5000'}
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid #d1d5db',
                        fontSize: '12.5px',
                        outline: 'none',
                      }}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                      Minimal Belanja (Rp)
                    </label>
                    <NumberInput
                      value={referralMinSpend}
                      onChange={(e) => setReferralMinSpend(e.target.value)}
                      placeholder="30000"
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid #d1d5db',
                        fontSize: '12.5px',
                        outline: 'none',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                      Maks. Diskon (Rp, opsional)
                    </label>
                    <NumberInput
                      value={referralMaxDiscount}
                      disabled={referralDiscountType !== 'PERCENT'}
                      onChange={(e) => setReferralMaxDiscount(e.target.value)}
                      placeholder={referralDiscountType === 'PERCENT' ? '15000' : 'Hanya untuk %'}
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid #d1d5db',
                        fontSize: '12.5px',
                        outline: 'none',
                        opacity: referralDiscountType === 'PERCENT' ? 1 : 0.6,
                      }}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                      Poin Referrer per Rp 10.000
                    </label>
                    <NumberInput
                      value={referralPointsPer10k}
                      onChange={(e) => setReferralPointsPer10k(e.target.value)}
                      placeholder="1"
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid #d1d5db',
                        fontSize: '12.5px',
                        outline: 'none',
                      }}
                    />
                      <span style={{ display: 'block', fontSize: '10.5px', color: '#64748b', marginTop: '3px' }}>
                        1 poin bernilai Rp {Math.max(0, Number(loyaltyPointValueIdr) || 0).toLocaleString('id-ID')} saat ditukar kasir
                      </span>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                      Batas Maks. Poin / Transaksi
                    </label>
                    <NumberInput
                      value={referralMaxPointsPerOrder}
                      onChange={(e) => setReferralMaxPointsPerOrder(e.target.value)}
                      placeholder="Kosong = tanpa batas"
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid #d1d5db',
                        fontSize: '12.5px',
                        outline: 'none',
                      }}
                    />
                    <span style={{ display: 'block', fontSize: '10.5px', color: '#64748b', marginTop: '3px' }}>
                      Kosongkan jika tidak perlu pembatasan poin per order
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: STASION PRINTER & CHECKER */}
            {activeTab === 'PRINTERS' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                    Lebar Kertas Thermal Standar
                  </label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    {(['58mm', '80mm'] as const).map((sz) => {
                      const isSel = paperSize === sz;
                      return (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setPaperSize(sz)}
                          style={{
                            flex: 1,
                            padding: '8px 12px',
                            borderRadius: '8px',
                            border: `1px solid ${isSel ? '#57695b' : '#d1d5db'}`,
                            background: isSel ? '#f2f5f1' : '#ffffff',
                            color: isSel ? '#2d4334' : '#4b5563',
                            fontWeight: isSel ? 700 : 500,
                            fontSize: '12px',
                            cursor: 'pointer',
                          }}
                        >
                          {sz === '58mm' ? '58 mm (32 Kolom POS)' : '80 mm (VSC TM-80UW · 48 Kolom)'}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Stasion 1: Kasir (VSC TM-80UW 80mm + RJ11 Cash Drawer) */}
                <div style={{ background: '#fbfbf9', padding: '12px', borderRadius: '8px', border: '1px solid #e7e8e3', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                    <strong style={{ fontSize: '12px', color: '#1c2826' }}>Printer Kasir (VSC TM-80UW 80mm)</strong>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {cashierConnectionMode === 'WIFI_BRIDGE' && printerDispatchMode !== 'CASHIER_ONLY' && (
                        <button
                          type="button"
                          disabled={testingRemoteStation !== null}
                          onClick={() => handleRemoteStationTest('CASHIER')}
                          style={{
                            padding: '3px 8px',
                            borderRadius: '5px',
                            border: '1px solid #cbd5e1',
                            background: '#fff',
                            fontSize: '11px',
                            fontWeight: 600,
                            cursor: testingRemoteStation ? 'wait' : 'pointer',
                          }}
                        >
                          {testingRemoteStation === 'CASHIER' ? 'Menguji...' : 'Tes Kasir WiFi'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={testingRemoteStation !== null}
                        onClick={() => handleRemoteStationTest('DRAWER')}
                        style={{
                          padding: '3px 8px',
                          borderRadius: '5px',
                          border: '1px solid #fde68a',
                          background: '#fffbeb',
                          color: '#92400e',
                          fontSize: '11px',
                          fontWeight: 600,
                          cursor: testingRemoteStation ? 'wait' : 'pointer',
                        }}
                        title="Uji pulsa RJ11 pembuka laci uang"
                      >
                        {testingRemoteStation === 'DRAWER' ? 'Menguji...' : 'Tes Buka Laci'}
                      </button>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', color: '#415245', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={autoPrintReceipt}
                          onChange={(e) => setAutoPrintReceipt(e.target.checked)}
                        />
                        Auto-Cetak
                      </label>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: cashierConnectionMode === 'WIFI_BRIDGE' ? '1.3fr 1fr 0.6fr' : '1fr', gap: '6px' }}>
                    <input
                      type="text"
                      value={cashierPrinterName}
                      onChange={(e) => setCashierPrinterName(e.target.value)}
                      placeholder="Nama Printer Kasir (VSC TM-80UW)"
                      style={{
                        width: '100%',
                        padding: '6px 10px',
                        borderRadius: '6px',
                        border: '1px solid #d1d5db',
                        fontSize: '12px',
                        outline: 'none',
                      }}
                    />
                    {cashierConnectionMode === 'WIFI_BRIDGE' && (
                      <>
                        <input
                          type="text"
                          value={cashierPrinterIp}
                          onChange={(e) => setCashierPrinterIp(e.target.value)}
                          placeholder="IP: 192.168.1.199"
                          style={{
                            width: '100%',
                            padding: '6px 8px',
                            borderRadius: '6px',
                            border: '1px solid #d1d5db',
                            fontSize: '12px',
                            outline: 'none',
                          }}
                        />
                        <input
                          type="number"
                          value={cashierPrinterPort}
                          onChange={(e) => setCashierPrinterPort(e.target.value)}
                          placeholder="9100"
                          style={{
                            width: '100%',
                            padding: '6px 8px',
                            borderRadius: '6px',
                            border: '1px solid #d1d5db',
                            fontSize: '12px',
                            outline: 'none',
                          }}
                        />
                      </>
                    )}
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: '#4b5563', marginBottom: '4px' }}>
                      Koneksi Printer Kasir (80-VIII-UELW: WiFi, LAN, Bluetooth &amp; USB; ESC/POS)
                    </label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                      {(
                        [
                          { id: 'RAWBT', label: 'Android Lokal (Bluetooth/WiFi)', hint: 'Disarankan: IP WiFi DHCP printer di Setelan APK' },
                          { id: 'WIFI_BRIDGE', label: 'WiFi Bridge (TCP 9100)', hint: 'ESC/POS ke IP printer melalui Print Bridge' },
                          { id: 'USB_BROWSER', label: 'USB Windows (Browser)', hint: 'Via driver Windows 80mm' },
                        ] as const
                      ).map((cm) => {
                        const active = cashierConnectionMode === cm.id;
                        return (
                          <button
                            key={cm.id}
                            type="button"
                            onClick={() => setCashierConnectionMode(cm.id)}
                            style={{
                              textAlign: 'left',
                              padding: '7px 8px',
                              borderRadius: '7px',
                              border: `1px solid ${active ? '#57695b' : '#d1d5db'}`,
                              background: active ? '#f2f5f1' : '#ffffff',
                              color: active ? '#1c2826' : '#4b5563',
                              cursor: 'pointer',
                            }}
                          >
                            <div style={{ fontSize: '11px', fontWeight: active ? 700 : 600 }}>{cm.label}</div>
                            <div style={{ fontSize: '9.5px', color: '#6b7280', marginTop: '2px' }}>{cm.hint}</div>
                          </button>
                        );
                      })}
                    </div>
                    <div style={{ marginTop: '6px', fontSize: '10.5px', color: '#64748b' }}>
                      Untuk WiFi langsung dari tablet, pilih Android Lokal, sambungkan printer dan tablet ke jaringan yang sama, lalu isi IP serta port printer di Pengaturan Server APK. Auto-cetak memakai TCP lokal.
                    </div>
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: '#374151', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={openCashDrawerOnCash}
                      onChange={(e) => setOpenCashDrawerOnCash(e.target.checked)}
                    />
                    <span>Otomatis buka laci uang (RJ11) saat transaksi <b>Tunai</b></span>
                  </label>
                </div>

                {/* Mode Pengiriman Checker Bar & Dapur */}
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                    Arsitektur Cetak Bar & Dapur (Backend VPS)
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    {(
                      [
                        { id: 'RELAY_AGENT', label: 'Print Bridge (ESP32 / Termux)', hint: 'Disarankan untuk VPS + Printer WiFi/BT' },
                        { id: 'WEBHOOK', label: 'Webhook (MacroDroid)', hint: 'Kirim POST JSON ke URL eksternal' },
                        { id: 'DIRECT_TCP', label: 'Direct TCP LAN / VPN', hint: 'VPS/Router tersambung VPN ke kafe' },
                        { id: 'CASHIER_ONLY', label: 'Tablet Kasir Saja', hint: 'Cetak manual checker dari tablet' },
                      ] as const
                    ).map((m) => {
                      const active = printerDispatchMode === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setPrinterDispatchMode(m.id)}
                          style={{
                            textAlign: 'left',
                            padding: '8px 10px',
                            borderRadius: '8px',
                            border: `1px solid ${active ? '#57695b' : '#d1d5db'}`,
                            background: active ? '#f2f5f1' : '#ffffff',
                            color: active ? '#1c2826' : '#4b5563',
                            cursor: 'pointer',
                          }}
                        >
                          <div style={{ fontSize: '11.5px', fontWeight: active ? 700 : 600 }}>{m.label}</div>
                          <div style={{ fontSize: '10px', color: '#6b7280', marginTop: '2px' }}>{m.hint}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Panel Token & Status Bridge untuk RELAY_AGENT */}
                {printerDispatchMode === 'RELAY_AGENT' && (
                  <div style={{ background: '#f4f7f4', padding: '10px 12px', borderRadius: '8px', border: '1px solid #d5e0d6' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', gap: '8px', flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '12px', color: '#1c2826' }}>Status & Token Print Bridge</strong>
                      <span
                        style={{
                          padding: '2px 8px',
                          borderRadius: '999px',
                          fontSize: '10.5px',
                          fontWeight: 700,
                          background: bridgeStatus?.agentOnline ? '#dcfce7' : '#fee2e2',
                          color: bridgeStatus?.agentOnline ? '#166534' : '#991b1b',
                        }}
                      >
                        {bridgeStatus?.agentOnline
                          ? `Online (${bridgeStatus.agentCount} Bridge)`
                          : 'Belum Terhubung'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      <input
                        type="text"
                        readOnly
                        value={printAgentToken}
                        style={{
                          flex: 1,
                          padding: '6px 8px',
                          borderRadius: '6px',
                          border: '1px solid #cbd5e1',
                          background: '#fff',
                          fontSize: '11px',
                          fontFamily: 'monospace',
                        }}
                      />
                      <button
                        type="button"
                        onClick={handleCopyToken}
                        title="Salin Token"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '6px 9px',
                          borderRadius: '6px',
                          border: '1px solid #cbd5e1',
                          background: '#fff',
                          fontSize: '11px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        <Copy size={12} /> Salin
                      </button>
                      <button
                        type="button"
                        onClick={handleRegenerateToken}
                        title="Reset Token Baru"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '6px 9px',
                          borderRadius: '6px',
                          border: '1px solid #fecaca',
                          background: '#fef2f2',
                          color: '#b91c1c',
                          fontSize: '11px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        <RefreshCw size={12} /> Reset
                      </button>
                    </div>
                    <small style={{ display: 'block', fontSize: '10.5px', color: '#4b5563', marginTop: '6px' }}>
                      Masukkan token ini ke firmware ESP32 atau env `AGENT_TOKEN` Termux. Jangan lupa klik Simpan Pengaturan jika mengubah IP printer di bawah.
                    </small>
                  </div>
                )}

                {/* Input Webhook URL untuk mode WEBHOOK */}
                {printerDispatchMode === 'WEBHOOK' && (
                  <div style={{ background: '#fbfbf9', padding: '10px 12px', borderRadius: '8px', border: '1px solid #e7e8e3' }}>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#1c2826', marginBottom: '4px' }}>
                      URL Webhook Printer / MacroDroid
                    </label>
                    <input
                      type="url"
                      value={printWebhookUrl}
                      onChange={(e) => setPrintWebhookUrl(e.target.value)}
                      placeholder="https://trigger.macrodroid.com/..."
                      style={{
                        width: '100%',
                        padding: '7px 10px',
                        borderRadius: '6px',
                        border: '1px solid #d1d5db',
                        fontSize: '12px',
                        outline: 'none',
                      }}
                    />
                  </div>
                )}

                {/* Stasion 2: Bar Checker */}
                <div style={{ background: '#fbfbf9', padding: '10px 12px', borderRadius: '8px', border: '1px solid #e7e8e3' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <strong style={{ fontSize: '12px', color: '#1c2826' }}>Printer Bar (Checker Minuman)</strong>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {printerDispatchMode !== 'CASHIER_ONLY' && (
                        <button
                          type="button"
                          disabled={testingRemoteStation !== null}
                          onClick={() => handleRemoteStationTest('BAR')}
                          style={{
                            padding: '3px 8px',
                            borderRadius: '5px',
                            border: '1px solid #cbd5e1',
                            background: '#fff',
                            fontSize: '11px',
                            fontWeight: 600,
                            cursor: testingRemoteStation ? 'wait' : 'pointer',
                          }}
                        >
                          {testingRemoteStation === 'BAR' ? 'Menguji...' : 'Tes Bar'}
                        </button>
                      )}
                      <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', color: '#415245', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={autoPrintBar}
                          onChange={(e) => setAutoPrintBar(e.target.checked)}
                        />
                        Auto-Cetak
                      </label>
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: printerDispatchMode === 'RELAY_AGENT' || printerDispatchMode === 'DIRECT_TCP' ? '1.3fr 1fr 0.6fr' : '1fr', gap: '6px' }}>
                    <input
                      type="text"
                      value={barPrinterName}
                      onChange={(e) => setBarPrinterName(e.target.value)}
                      placeholder="Nama Printer Bar"
                      style={{
                        width: '100%',
                        padding: '6px 10px',
                        borderRadius: '6px',
                        border: '1px solid #d1d5db',
                        fontSize: '12px',
                        outline: 'none',
                      }}
                    />
                    {(printerDispatchMode === 'RELAY_AGENT' || printerDispatchMode === 'DIRECT_TCP') && (
                      <>
                        <input
                          type="text"
                          value={barPrinterIp}
                          onChange={(e) => setBarPrinterIp(e.target.value)}
                          placeholder="IP: 192.168.1.200"
                          style={{
                            width: '100%',
                            padding: '6px 8px',
                            borderRadius: '6px',
                            border: '1px solid #d1d5db',
                            fontSize: '12px',
                            outline: 'none',
                          }}
                        />
                        <input
                          type="number"
                          value={barPrinterPort}
                          onChange={(e) => setBarPrinterPort(e.target.value)}
                          placeholder="9100"
                          style={{
                            width: '100%',
                            padding: '6px 8px',
                            borderRadius: '6px',
                            border: '1px solid #d1d5db',
                            fontSize: '12px',
                            outline: 'none',
                          }}
                        />
                      </>
                    )}
                  </div>
                </div>

                {/* Stasion 3: Dapur Checker */}
                <div style={{ background: '#fbfbf9', padding: '10px 12px', borderRadius: '8px', border: '1px solid #e7e8e3' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <strong style={{ fontSize: '12px', color: '#1c2826' }}>Printer Dapur (Checker Makanan)</strong>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {printerDispatchMode !== 'CASHIER_ONLY' && (
                        <button
                          type="button"
                          disabled={testingRemoteStation !== null}
                          onClick={() => handleRemoteStationTest('KITCHEN')}
                          style={{
                            padding: '3px 8px',
                            borderRadius: '5px',
                            border: '1px solid #cbd5e1',
                            background: '#fff',
                            fontSize: '11px',
                            fontWeight: 600,
                            cursor: testingRemoteStation ? 'wait' : 'pointer',
                          }}
                        >
                          {testingRemoteStation === 'KITCHEN' ? 'Menguji...' : 'Tes Dapur'}
                        </button>
                      )}
                      <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', color: '#415245', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={autoPrintKitchen}
                          onChange={(e) => setAutoPrintKitchen(e.target.checked)}
                        />
                        Auto-Cetak
                      </label>
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: printerDispatchMode === 'RELAY_AGENT' || printerDispatchMode === 'DIRECT_TCP' ? '1.3fr 1fr 0.6fr' : '1fr', gap: '6px' }}>
                    <input
                      type="text"
                      value={kitchenPrinterName}
                      onChange={(e) => setKitchenPrinterName(e.target.value)}
                      placeholder="Nama Printer Dapur"
                      style={{
                        width: '100%',
                        padding: '6px 10px',
                        borderRadius: '6px',
                        border: '1px solid #d1d5db',
                        fontSize: '12px',
                        outline: 'none',
                      }}
                    />
                    {(printerDispatchMode === 'RELAY_AGENT' || printerDispatchMode === 'DIRECT_TCP') && (
                      <>
                        <input
                          type="text"
                          value={kitchenPrinterIp}
                          onChange={(e) => setKitchenPrinterIp(e.target.value)}
                          placeholder="IP: 192.168.1.201"
                          style={{
                            width: '100%',
                            padding: '6px 8px',
                            borderRadius: '6px',
                            border: '1px solid #d1d5db',
                            fontSize: '12px',
                            outline: 'none',
                          }}
                        />
                        <input
                          type="number"
                          value={kitchenPrinterPort}
                          onChange={(e) => setKitchenPrinterPort(e.target.value)}
                          placeholder="9100"
                          style={{
                            width: '100%',
                            padding: '6px 8px',
                            borderRadius: '6px',
                            border: '1px solid #d1d5db',
                            fontSize: '12px',
                            outline: 'none',
                          }}
                        />
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: ABSENSI KARYAWAN (GPS & JADWAL) */}
            {activeTab === 'ATTENDANCE' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div
                  style={{
                    background: '#fbfbf9',
                    padding: '12px',
                    borderRadius: '8px',
                    border: '1px solid #e7e8e3',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '12px', color: '#1c2826' }}>Titik Lokasi GPS Kafe</strong>
                    <button
                      type="button"
                      disabled={isGettingGps}
                      onClick={handleUseCurrentGps}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '5px 10px',
                        borderRadius: '6px',
                        border: '1px solid #ccd5cd',
                        background: '#ffffff',
                        color: '#57695b',
                        fontSize: '11.5px',
                        fontWeight: 600,
                        cursor: isGettingGps ? 'wait' : 'pointer',
                      }}
                    >
                      <MapPin size={12} />
                      <span>{isGettingGps ? 'Mengambil GPS...' : 'Gunakan Lokasi Saat Ini'}</span>
                    </button>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: '#4b5563', marginBottom: '4px' }}>
                        Latitude
                      </label>
                      <input
                        type="text"
                        value={attendanceLat}
                        onChange={(e) => setAttendanceLat(e.target.value)}
                        placeholder="-7.160500"
                        style={{
                          width: '100%',
                          padding: '7px 9px',
                          borderRadius: '7px',
                          border: '1px solid #d1d5db',
                          fontSize: '12px',
                          fontFamily: 'monospace',
                          outline: 'none',
                          background: '#ffffff',
                        }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: '#4b5563', marginBottom: '4px' }}>
                        Longitude
                      </label>
                      <input
                        type="text"
                        value={attendanceLng}
                        onChange={(e) => setAttendanceLng(e.target.value)}
                        placeholder="113.479500"
                        style={{
                          width: '100%',
                          padding: '7px 9px',
                          borderRadius: '7px',
                          border: '1px solid #d1d5db',
                          fontSize: '12px',
                          fontFamily: 'monospace',
                          outline: 'none',
                          background: '#ffffff',
                        }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: '#4b5563', marginBottom: '4px' }}>
                        Radius (meter)
                      </label>
                      <NumberInput
                        min={10}
                        value={attendanceRadius}
                        onValueChange={(v) => setAttendanceRadius(v)}
                        placeholder="100"
                        style={{
                          width: '100%',
                          padding: '7px 9px',
                          borderRadius: '7px',
                          border: '1px solid #d1d5db',
                          fontSize: '12px',
                          background: '#ffffff',
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    background: '#fbfbf9',
                    padding: '12px',
                    borderRadius: '8px',
                    border: '1px solid #e7e8e3',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <strong style={{ fontSize: '12px', color: '#1c2826' }}>Jadwal Jam Kerja & Toleransi</strong>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: '#4b5563', marginBottom: '4px' }}>
                        Jam Masuk
                      </label>
                      <input
                        type="time"
                        value={attendanceClockInTime}
                        onChange={(e) => setAttendanceClockInTime(e.target.value)}
                        style={{
                          width: '100%',
                          padding: '7px 9px',
                          borderRadius: '7px',
                          border: '1px solid #d1d5db',
                          fontSize: '12px',
                          outline: 'none',
                          background: '#ffffff',
                        }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: '#4b5563', marginBottom: '4px' }}>
                        Jam Pulang
                      </label>
                      <input
                        type="time"
                        value={attendanceClockOutTime}
                        onChange={(e) => setAttendanceClockOutTime(e.target.value)}
                        style={{
                          width: '100%',
                          padding: '7px 9px',
                          borderRadius: '7px',
                          border: '1px solid #d1d5db',
                          fontSize: '12px',
                          outline: 'none',
                          background: '#ffffff',
                        }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: '#4b5563', marginBottom: '4px' }}>
                        Toleransi (menit)
                      </label>
                      <NumberInput
                        min={0}
                        value={attendanceLateTolerance}
                        onValueChange={(v) => setAttendanceLateTolerance(v)}
                        placeholder="15"
                        style={{
                          width: '100%',
                          padding: '7px 9px',
                          borderRadius: '7px',
                          border: '1px solid #d1d5db',
                          fontSize: '12px',
                          background: '#ffffff',
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* Keamanan Anti-Fake GPS: Validasi WiFi Kafe */}
                <div
                  style={{
                    background: '#f3f6f3',
                    padding: '12px',
                    borderRadius: '8px',
                    border: '1px solid #d4dfd5',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <ShieldCheck size={14} color="#57695b" />
                      <strong style={{ fontSize: '12px', color: '#1c2826' }}>Proteksi Anti-Fake GPS (Wajib WiFi Kafe)</strong>
                    </div>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, color: '#1c2826', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={attendanceRequireCafeWifi}
                        onChange={(e) => setAttendanceRequireCafeWifi(e.target.checked)}
                      />
                      <span>Aktifkan Kunci Jaringan WiFi</span>
                    </label>
                  </div>

                  <p style={{ margin: 0, fontSize: '11.5px', color: '#4b5563', lineHeight: 1.4 }}>
                    Karyawan yang tidak terhubung ke IP/subnet WiFi resmi kafe otomatis ditolak meskipun memakai aplikasi Fake GPS di HP.
                  </p>

                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px', gap: '8px', flexWrap: 'wrap' }}>
                      <label style={{ fontSize: '11px', fontWeight: 600, color: '#4b5563' }}>
                        IP / Subnet WiFi Kafe yang Diizinkan (pisahkan dengan koma)
                      </label>
                      {detectedNetwork?.suggestedSubnet && (
                        <button
                          type="button"
                          onClick={() => {
                            const list = attendanceAllowedIps
                              .split(',')
                              .map((x) => x.trim())
                              .filter(Boolean);
                            if (!list.includes(detectedNetwork.suggestedSubnet)) {
                              setAttendanceAllowedIps([...list, detectedNetwork.suggestedSubnet].join(','));
                            }
                            showToast(`Subnet ${detectedNetwork.suggestedSubnet} ditambahkan.`);
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '3px 8px',
                            borderRadius: '6px',
                            border: '1px solid #ccd5cd',
                            background: '#ffffff',
                            color: '#57695b',
                            fontSize: '11px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          <Wifi size={11} />
                          <span>Tambah IP Saat Ini ({detectedNetwork.clientIp})</span>
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={attendanceAllowedIps}
                      onChange={(e) => setAttendanceAllowedIps(e.target.value)}
                      placeholder="Subnet"
                      style={{
                        width: '100%',
                        padding: '7px 9px',
                        borderRadius: '7px',
                        border: '1px solid #d1d5db',
                        fontSize: '12px',
                        fontFamily: 'monospace',
                        outline: 'none',
                        background: '#ffffff',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>
                </div>

                {/* Batas Akurasi Wajah & Lokasi GPS */}
                <div
                  style={{
                    background: '#fbfbf9',
                    padding: '12px',
                    borderRadius: '8px',
                    border: '1px solid #e7e8e3',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <strong style={{ fontSize: '12px', color: '#1c2826' }}>
                    Batas Akurasi Kamera Wajah &amp; Lokasi GPS
                  </strong>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: '#4b5563', marginBottom: '4px' }}>
                        Minimal Kecocokan Wajah (%)
                      </label>
                      <NumberInput
                        min={60}
                        max={95}
                        value={attendanceMinFaceMatchPct}
                        onValueChange={(v) => setAttendanceMinFaceMatchPct(v)}
                        placeholder="78"
                        style={{
                          width: '100%',
                          padding: '7px 9px',
                          borderRadius: '7px',
                          border: '1px solid #d1d5db',
                          fontSize: '12px',
                          background: '#ffffff',
                        }}
                      />
                      <div style={{ display: 'flex', gap: '4px', marginTop: '5px', flexWrap: 'wrap' }}>
                        {[
                          { label: '74% Longgar', val: '74' },
                          { label: '78% Ideal', val: '78' },
                          { label: '84% Ketat', val: '84' },
                        ].map((p) => (
                          <button
                            key={p.val}
                            type="button"
                            onClick={() => setAttendanceMinFaceMatchPct(p.val)}
                            style={{
                              padding: '2px 7px',
                              borderRadius: '5px',
                              border: '1px solid #d1d5db',
                              background: attendanceMinFaceMatchPct === p.val ? '#edf3ee' : '#ffffff',
                              color: attendanceMinFaceMatchPct === p.val ? '#57695b' : '#4b5563',
                              fontSize: '10.5px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: '#4b5563', marginBottom: '4px' }}>
                        Akurasi Lokasi GPS Maksimal (±meter)
                      </label>
                      <NumberInput
                        min={10}
                        max={1000}
                        value={attendanceMaxGpsAccuracy}
                        onValueChange={(v) => setAttendanceMaxGpsAccuracy(v)}
                        placeholder="100"
                        style={{
                          width: '100%',
                          padding: '7px 9px',
                          borderRadius: '7px',
                          border: '1px solid #d1d5db',
                          fontSize: '12px',
                          background: '#ffffff',
                        }}
                      />
                      <span style={{ display: 'block', fontSize: '10.5px', color: '#64748b', marginTop: '4px' }}>
                        Standar HP di dalam kafe: ±50 – 100 m
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 5: QRIS DINAMIS & NOTIFIKASI BANK MITRA */}
            {activeTab === 'QRIS' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ background: '#f4f7f4', border: '1px solid #d7e2d8', borderRadius: '8px', padding: '10px 12px', fontSize: '12px', color: '#2e4733' }}>
                  <strong>QRIS statis sebagai dasar pembayaran:</strong> Sistem mengunci nominal dan kode unik pada QR pembayaran, lalu menghitung ulang CRC. Payload awal meniru contoh Jashub untuk pengujian; ganti NMID dan payload dengan data merchant Ruang Temu sebelum menerima pembayaran nyata.
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                    NMID (Tag 51 / subtag 02)
                  </label>
                  <input
                    type="text"
                    value={qrisNmid}
                    maxLength={15}
                    onChange={(e) => setQrisNmid(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                    placeholder="15 karakter NMID"
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '12px', fontFamily: 'monospace', outline: 'none' }}
                  />
                  <span style={{ display: 'block', fontSize: '10.5px', color: '#64748b', marginTop: '4px' }}>
                    NMID saja tidak mengganti akun penerima pada payload QRIS. Untuk produksi, tempel payload lengkap resmi dari PJP agar NMID dan akun penerima cocok. Payload contoh Jashub diblokir backend pada mode produksi.
                  </span>
                </div>

                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <label style={{ fontSize: '11.5px', fontWeight: 600, color: '#374151' }}>
                      String QRIS Statis EMVCo (diawali 000201...)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setQrisStaticString(DEFAULT_JASHUB_QRIS_STATIC);
                        setQrisNmid('ID1025422483103');
                      }}
                      style={{
                        fontSize: '11px',
                        fontWeight: 600,
                        color: '#57695b',
                        background: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        textDecoration: 'underline',
                      }}
                    >
                      Reset ke Default Jashub
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={qrisStaticString}
                    onChange={(e) => setQrisStaticString(e.target.value)}
                    placeholder="000201..."
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid #d1d5db',
                      fontSize: '11.5px',
                      fontFamily: 'monospace',
                      outline: 'none',
                    }}
                  />
                </div>

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: '1px solid #e2e4dc',
                    background: '#fbfbf9',
                    cursor: 'pointer',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#1c2826' }}>
                      Gunakan Kode Unik Anti-Bentrok (+Rp 1 s.d. +Rp 99)
                    </div>
                    <div style={{ fontSize: '11px', color: '#64746b' }}>
                      Menjamin notifikasi bank selalu cocok akurat meski ada 2 pelanggan membayar bersamaan
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={qrisUseUniqueCode}
                    onChange={(e) => setQrisUseUniqueCode(e.target.checked)}
                  />
                </label>

                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                    Kata Kunci Bank / Aplikasi Mitra Diizinkan (pisahkan koma)
                  </label>
                  <input
                    type="text"
                    value={qrisAllowedApps}
                    onChange={(e) => setQrisAllowedApps(e.target.value)}
                    placeholder="dana,bca,merchant,mybca,brimo,livin,bni,qris"
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid #d1d5db',
                      fontSize: '12px',
                      fontFamily: 'monospace',
                      outline: 'none',
                    }}
                  />
                  <span style={{ display: 'block', fontSize: '10.5px', color: '#64748b', marginTop: '4px' }}>
                    Hanya notifikasi dari aplikasi bank/merchant di atas pada HP kasir yang diproses. Chat WhatsApp / SMS biasa otomatis diabaikan.
                  </span>
                </div>

                <div style={{ background: '#fbfbf9', padding: '10px 12px', borderRadius: '8px', border: '1px solid #e7e8e3', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#1c2826' }}>
                      Endpoint Webhook Listener (MacroDroid HP Kasir)
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const r = await api.settings.update({ regenerate_qris_secret: true });
                          if (r.success && r.data?.qris_notify_secret) {
                            setQrisNotifySecret(r.data.qris_notify_secret);
                            showToast('Secret key notifikasi QRIS baru berhasil dibuat.');
                          }
                        } catch (err: any) {
                          showToast(err.message || 'Gagal membuat ulang secret key.', 'error');
                        }
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '4px 8px',
                        borderRadius: '6px',
                        border: '1px solid #d1d5db',
                        background: '#ffffff',
                        fontSize: '11px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      <RefreshCw size={11} />
                      Reset Secret
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    <code style={{ flex: 1, fontSize: '11px', background: '#ffffff', padding: '6px 8px', borderRadius: '6px', border: '1px solid #e5e7eb', overflowX: 'auto' }}>
                      {resolveApiOrigin()
                        ? `${resolveApiOrigin()}/api/v1/qris/notify`
                        : typeof window !== 'undefined'
                        ? `${window.location.origin}/api/v1/qris/notify`
                        : '/api/v1/qris/notify'}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        const origin = resolveApiOrigin() || (typeof window !== 'undefined' ? window.location.origin : '');
                        const url = `${origin}/api/v1/qris/notify`;
                        navigator.clipboard?.writeText(url);
                        showToast('URL Webhook QRIS disalin.');
                      }}
                      style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #d1d5db', background: '#fff', cursor: 'pointer' }}
                      title="Salin URL"
                    >
                      <Copy size={12} />
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    <code style={{ flex: 1, fontSize: '11px', background: '#ffffff', padding: '6px 8px', borderRadius: '6px', border: '1px solid #e5e7eb', overflowX: 'auto' }}>
                      Header x-qris-secret: {qrisNotifySecret || '(tersimpan otomatis)'}
                    </code>
                    {qrisNotifySecret && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(qrisNotifySecret);
                          showToast('Secret Key disalin.');
                        }}
                        style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #d1d5db', background: '#fff', cursor: 'pointer' }}
                        title="Salin Secret"
                      >
                        <Copy size={12} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </form>
        </div>

        {/* RIGHT COLUMN: INTERACTIVE PRINT PREVIEWS, REFERRAL SIMULATION, OR ATTENDANCE / QRIS SUMMARY */}
        {activeTab === 'QRIS' ? (
          <div
            style={{
              background: '#ffffff',
              borderRadius: '12px',
              border: '1px solid #e7e8e3',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              overflow: 'hidden',
            }}
          >
            <div style={{ padding: '14px 18px', borderBottom: '1px solid #e7e8e3', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#fbfbf9' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <BellRing size={16} color="#57695b" />
                <strong style={{ fontSize: '13px', color: '#1c2826' }}>Uji &amp; Log Notifikasi Bank HP Kasir</strong>
              </div>
              <button
                type="button"
                onClick={async () => {
                  setIsLoadingQrisLogs(true);
                  try {
                    const lr = await api.qris.getLogs();
                    if (lr?.success) setQrisLogs(lr.data || []);
                  } finally {
                    setIsLoadingQrisLogs(false);
                  }
                }}
                style={{ fontSize: '11.5px', fontWeight: 600, color: '#57695b', background: 'transparent', border: 'none', cursor: 'pointer' }}
              >
                {isLoadingQrisLogs ? 'Memuat...' : 'Segarkan'}
              </button>
            </div>
            <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <input
                  type="text"
                  value={simApp}
                  onChange={(e) => setSimApp(e.target.value)}
                  placeholder="Bank"
                  style={{ padding: '7px 9px', borderRadius: '7px', border: '1px solid #d1d5db', fontSize: '12px' }}
                />
                <input
                  type="number"
                  value={simAmount}
                  onChange={(e) => setSimAmount(e.target.value)}
                  placeholder="Nominal"
                  style={{ padding: '7px 9px', borderRadius: '7px', border: '1px solid #d1d5db', fontSize: '12px' }}
                />
              </div>
              <input
                type="text"
                value={simText}
                onChange={(e) => setSimText(e.target.value)}
                placeholder="Teks notifikasi"
                style={{ padding: '7px 9px', borderRadius: '7px', border: '1px solid #d1d5db', fontSize: '12px' }}
              />
              <button
                type="button"
                disabled={isSimulatingQris}
                onClick={async () => {
                  setIsSimulatingQris(true);
                  try {
                    const r = await api.qris.simulate({
                      appSource: simApp,
                      amount: simAmount ? Number(simAmount) : undefined,
                      rawText: simText.trim() || undefined,
                    });
                    showToast(r.message || r.reason || 'Simulasi terkirim.');
                    const lr = await api.qris.getLogs();
                    if (lr?.success) setQrisLogs(lr.data || []);
                  } catch (err: any) {
                    showToast(err.message || 'Gagal simulasi.', 'error');
                  } finally {
                    setIsSimulatingQris(false);
                  }
                }}
                style={{
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#57695b',
                  color: '#ffffff',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {isSimulatingQris ? 'Mengirim...' : 'Simulasi Notifikasi Bank Masuk'}
              </button>

              <div style={{ borderTop: '1px solid #e7e8e3', paddingTop: '10px', maxHeight: '260px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {qrisLogs.length === 0 ? (
                  <div style={{ fontSize: '12px', color: '#71717a', textAlign: 'center', padding: '16px' }}>
                    Belum ada log notifikasi masuk.
                  </div>
                ) : (
                  qrisLogs.map((log) => (
                    <div key={log.id} style={{ padding: '8px 10px', borderRadius: '8px', background: '#fbfbf9', border: '1px solid #efeee8', fontSize: '11.5px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px' }}>
                        <strong style={{ color: '#1c2826' }}>{log.app_source || 'Listener'}</strong>
                        <span
                          style={{
                            fontWeight: 700,
                            color: log.status === 'MATCHED' ? '#15803d' : log.status === 'IGNORED' ? '#71717a' : '#b45309',
                          }}
                        >
                          {log.status}
                        </span>
                      </div>
                      <div style={{ color: '#4b5563' }}>{log.raw_text}</div>
                      {log.reason && <div style={{ color: '#64748b', fontSize: '10.5px', marginTop: '2px' }}>{log.reason}</div>}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        ) : activeTab === 'REFERRAL' ? (
          <div
            style={{
              background: '#ffffff',
              borderRadius: '12px',
              border: '1px solid #e7e8e3',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                padding: '12px 16px',
                borderBottom: '1px solid #e7e8e3',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <strong style={{ fontSize: '13px', color: '#1c2826' }}>Simulasi &amp; Aturan Referal</strong>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: '999px',
                  background: referralEnabled ? '#dcfce7' : '#f4f4f5',
                  color: referralEnabled ? '#15803d' : '#71717a',
                }}
              >
                {referralEnabled ? 'Aktif' : 'Nonaktif'}
              </span>
            </div>
            <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '12.5px' }}>
              {(() => {
                const sampleSubtotal = 100000;
                const dVal = Math.max(0, Number(referralDiscountValue) || 0);
                const dMax = referralMaxDiscount.trim() !== '' ? Math.max(0, Number(referralMaxDiscount) || 0) : null;
                const ptsPer10k = Math.max(0, Math.floor(Number(referralPointsPer10k) || 0));
                const maxPts = referralMaxPointsPerOrder.trim() !== '' ? Math.max(1, Math.floor(Number(referralMaxPointsPerOrder) || 1)) : null;
                const spendUnit = Math.max(0, Number(loyaltyEarnSpendUnit) || 0);
                const ptValIdr = Math.max(0, Number(loyaltyPointValueIdr) || 0);

                let sampleDiscount =
                  referralDiscountType === 'PERCENT'
                    ? (dVal / 100) * sampleSubtotal
                    : Math.min(dVal, sampleSubtotal);
                if (referralDiscountType === 'PERCENT' && dMax && dMax > 0) {
                  sampleDiscount = Math.min(sampleDiscount, dMax);
                }
                sampleDiscount = Math.round(sampleDiscount);
                const netSpend = Math.max(0, sampleSubtotal - sampleDiscount);
                let samplePoints = Math.floor(netSpend / 10000) * ptsPer10k;
                if (maxPts && maxPts > 0) samplePoints = Math.min(samplePoints, maxPts);
                const pointsRupiahValue = samplePoints * ptValIdr;
                const buyerEarnedSamplePts = spendUnit > 0 ? Math.floor(netSpend / spendUnit) : 0;
                const buyerEarnedValue = buyerEarnedSamplePts * ptValIdr;

                return (
                  <>
                    <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#57695b' }}>
                      Contoh Simulasi Transaksi Rp 100.000
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: '#fbfbf9', borderRadius: '8px', border: '1px solid #efeee8' }}>
                      <span style={{ color: '#64746b' }}>Potongan Pelanggan Baru</span>
                      <b style={{ color: '#15803d' }}>Rp {sampleDiscount.toLocaleString('id-ID')}</b>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: '#fbfbf9', borderRadius: '8px', border: '1px solid #efeee8' }}>
                      <span style={{ color: '#64746b' }}>Belanja Bersih Setelah Diskon</span>
                      <b style={{ color: '#1c2826' }}>Rp {netSpend.toLocaleString('id-ID')}</b>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: '#fbfbf9', borderRadius: '8px', border: '1px solid #efeee8' }}>
                      <span style={{ color: '#64746b' }}>Poin Loyalitas Pembeli</span>
                      <b style={{ color: '#1c2826' }}>+{buyerEarnedSamplePts} pts (senilai Rp {buyerEarnedValue.toLocaleString('id-ID')})</b>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: '#f0fdf4', borderRadius: '8px', border: '1px solid #bbf7d0' }}>
                      <span style={{ color: '#166534' }}>Poin Bonus Pemilik Kode Referal</span>
                      <b style={{ color: '#15803d' }}>+{samplePoints} pts (senilai Rp {pointsRupiahValue.toLocaleString('id-ID')})</b>
                    </div>
                    <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#f8faf8', border: '1px solid #e7e8e3', fontSize: '11.5px', color: '#4b5563', lineHeight: 1.55 }}>
                      <strong style={{ color: '#1c2826', display: 'block', marginBottom: '4px' }}>Aturan Keamanan Aktif:</strong>
                      • Pelanggan pembeli wajib dipilih/didaftarkan di kasir.<br />
                      • Tidak bisa dipakai oleh pemilik kode sendiri (blokir self-referral).<br />
                      • Berlaku maksimal 1x per pelanggan pembeli.<br />
                      • Tidak dapat digabung dengan kupon promo lain.<br />
                      • Jika pesanan di-Void, poin referal otomatis ditarik kembali.
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        ) : activeTab === 'ATTENDANCE' ? (
          <div
            style={{
              background: '#ffffff',
              borderRadius: '12px',
              border: '1px solid #e7e8e3',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                padding: '12px 16px',
                borderBottom: '1px solid #e7e8e3',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <strong style={{ fontSize: '13px', color: '#1c2826' }}>Ringkasan Aturan Absensi</strong>
              <a
                href={`https://maps.google.com/?q=${attendanceLat},${attendanceLng}`}
                target="_blank"
                rel="noopener noreferrer"
                style={{ fontSize: '11.5px', fontWeight: 600, color: '#57695b', textDecoration: 'underline' }}
              >
                Lihat di Maps
              </a>
            </div>
            <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '12.5px' }}>
              {(() => {
                const [h, m] = (attendanceClockInTime || '09:00').split(':').map(Number);
                const tol = Number(attendanceLateTolerance) || 0;
                const totalMin = (Number.isFinite(h) ? h : 9) * 60 + (Number.isFinite(m) ? m : 0) + tol;
                const dH = String(Math.floor(totalMin / 60) % 24).padStart(2, '0');
                const dM = String(totalMin % 60).padStart(2, '0');
                return (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: '#fbfbf9', borderRadius: '8px', border: '1px solid #efeee8' }}>
                      <span style={{ color: '#64746b' }}>Koordinat Pusat Kafe</span>
                      <strong style={{ fontFamily: 'monospace', color: '#1c2826' }}>{attendanceLat}, {attendanceLng}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: '#fbfbf9', borderRadius: '8px', border: '1px solid #efeee8' }}>
                      <span style={{ color: '#64746b' }}>Radius Valid Absensi</span>
                      <strong style={{ color: '#15803d' }}>{attendanceRadius || 100} meter</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: '#fbfbf9', borderRadius: '8px', border: '1px solid #efeee8' }}>
                      <span style={{ color: '#64746b' }}>Jadwal Masuk & Pulang</span>
                      <strong style={{ color: '#1c2826' }}>{attendanceClockInTime || '09:00'} – {attendanceClockOutTime || '17:00'} WIB</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: '#fbfbf9', borderRadius: '8px', border: '1px solid #efeee8' }}>
                      <span style={{ color: '#64746b' }}>Batas Tepat Waktu</span>
                      <strong style={{ color: '#b45309' }}>{dH}:{dM} WIB (+{tol} mnt)</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: attendanceRequireCafeWifi ? '#f0fdf4' : '#fbfbf9', borderRadius: '8px', border: attendanceRequireCafeWifi ? '1px solid #bbf7d0' : '1px solid #efeee8' }}>
                      <span style={{ color: '#64746b' }}>Proteksi Anti-Fake GPS (WiFi)</span>
                      <strong style={{ color: attendanceRequireCafeWifi ? '#15803d' : '#64746b' }}>
                        {attendanceRequireCafeWifi ? 'Aktif (Wajib WiFi Kafe)' : 'Nonaktif'}
                      </strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: '#fbfbf9', borderRadius: '8px', border: '1px solid #efeee8' }}>
                      <span style={{ color: '#64746b' }}>Batas Akurasi Wajah &amp; GPS</span>
                      <strong style={{ color: '#1c2826' }}>
                        ≥ {attendanceMinFaceMatchPct || 78}% · Maks ±{attendanceMaxGpsAccuracy || 100}m
                      </strong>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        ) : (
        <div
          style={{
            background: '#ffffff',
            borderRadius: '12px',
            border: '1px solid #e7e8e3',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            overflow: 'hidden',
          }}
        >
          {/* Header Preview & Station Switcher */}
          <div
            style={{
              padding: '12px 16px',
              borderBottom: '1px solid #e7e8e3',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
            }}
          >
            <strong style={{ fontSize: '13px', color: '#1c2826' }}>Pratinjau Cetak Tiket ({paperSize})</strong>

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleTestPrint}
                style={{
                  padding: '4px 10px',
                  background: '#f2f5f1',
                  color: '#57695b',
                  border: '1px solid #dcdfd5',
                  borderRadius: '6px',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Uji Coba Cetak
              </button>
              <button
                type="button"
                onClick={handleRawBtTestPrint}
                title="Tes cetak langsung via aplikasi RawBT (Tablet Android Bluetooth)"
                style={{
                  padding: '4px 10px',
                  background: '#edf3ee',
                  color: '#2d4334',
                  border: '1px solid #b7c7b9',
                  borderRadius: '6px',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Tes RawBT
              </button>
            </div>
          </div>

          {/* 3 Station Segmented Control */}
          <div
            style={{
              display: 'flex',
              padding: '6px 12px',
              background: '#fbfbf9',
              borderBottom: '1px solid #e7e8e3',
              gap: '6px',
            }}
          >
            {(
              [
                { id: 'CASHIER', label: 'Struk Kasir' },
                { id: 'BAR', label: 'Checker Bar' },
                { id: 'KITCHEN', label: 'Checker Dapur' },
              ] as const
            ).map((s) => {
              const isSelected = previewStation === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setPreviewStation(s.id)}
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '6px 8px',
                    borderRadius: '6px',
                    border: 'none',
                    background: isSelected ? '#57695b' : '#f0f0eb',
                    color: isSelected ? '#ffffff' : '#64746b',
                    fontWeight: isSelected ? 700 : 500,
                    fontSize: '11px',
                    cursor: 'pointer',
                    transition: 'all 0.1s ease',
                  }}
                >
                  <span>{s.label}</span>
                </button>
              );
            })}
          </div>

          {/* Thermal Ticket Container */}
          <div style={{ padding: '18px', display: 'flex', justifyContent: 'center', background: '#f5f6f2' }}>
            <div
              id="thermal-ticket-preview"
              style={{
                width: paperSize === '80mm' ? '340px' : '260px',
                background: '#ffffff',
                border: '1px solid #e2e4dc',
                borderRadius: '4px',
                boxShadow: '0 4px 16px rgba(0,0,0,0.06)',
                padding: '16px 14px',
                fontFamily: 'monospace',
                fontSize: '11px',
                lineHeight: '1.45',
                color: '#1e293b',
                transition: 'width 0.2s ease',
              }}
            >
              {/* VIEW 1: STRUK PEMBAYARAN KASIR */}
              {previewStation === 'CASHIER' && (
                <>
                  <div style={{ textAlign: 'center', borderBottom: '1px dashed #94a3b8', paddingBottom: '10px', marginBottom: '10px' }}>
                    <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '6px' }}>
                      <img
                        src="/brand/ruang-temu-logo-black.png"
                        alt={storeName || 'ruang temu.'}
                        style={{
                          height: '28px',
                          width: 'auto',
                          maxWidth: '150px',
                          objectFit: 'contain',
                          display: 'block',
                        }}
                        onError={(e) => {
                          (e.currentTarget as HTMLElement).style.display = 'none';
                          const fallback = e.currentTarget.nextElementSibling as HTMLElement;
                          if (fallback) fallback.style.display = 'block';
                        }}
                      />
                      <div style={{ fontSize: '14px', fontWeight: 800, color: '#000000', display: 'none' }}>
                        {storeName || 'RUANG TEMU'}
                      </div>
                    </div>
                    <div style={{ fontSize: '10px', color: '#475569' }}>{tagline}</div>
                    <div style={{ fontSize: '9.5px', color: '#64748b', marginTop: '2px' }}>{address}</div>
                    <div style={{ fontSize: '9.5px', color: '#64748b' }}>Telp: {phone}</div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#475569' }}>
                    <span>26/11/2026 14:35</span>
                    <span>RT-20261126-0042</span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '10px',
                      color: '#475569',
                      borderBottom: '1px dashed #cbd5e1',
                      paddingBottom: '6px',
                      marginBottom: '8px',
                    }}
                  >
                    <span>Kasir: Rian</span>
                    <span>Meja: 04 (Dine-in)</span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', borderBottom: '1px dashed #94a3b8', paddingBottom: '10px', marginBottom: '10px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>2x Iced Americano Klasik</span>
                      <span>44.000</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>1x Hot Matcha Latte Oat</span>
                      <span>32.000</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>1x Beef Rice Bowl Sambal Matah</span>
                      <span>38.000</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>1x Truffle Fries Crispy</span>
                      <span>24.000</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', borderBottom: '1px dashed #94a3b8', paddingBottom: '10px', marginBottom: '10px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Subtotal:</span>
                      <span>138.000</span>
                    </div>
                    {Number(taxRate) > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                        <span>PB1 Resto ({taxRate}%):</span>
                        <span>{Math.round((138000 * Number(taxRate)) / 100).toLocaleString('id-ID')}</span>
                      </div>
                    )}
                    {Number(serviceChargeRate) > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                        <span>Service Charge ({serviceChargeRate}%):</span>
                        <span>{Math.round((138000 * Number(serviceChargeRate)) / 100).toLocaleString('id-ID')}</span>
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '12.5px', marginTop: '2px' }}>
                      <span>TOTAL:</span>
                      <span>Rp 138.000</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b' }}>
                      <span>Pembulatan:</span>
                      <span>Rp 0</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Metode Pembayaran:</span>
                      <span>QRIS (LUNAS)</span>
                    </div>
                  </div>

                  {/* WiFi & Instagram Banner */}
                  {(wifiSsid || instagram) && (
                    <div style={{ textAlign: 'center', fontSize: '9.5px', color: '#475569', marginBottom: '8px' }}>
                      {wifiSsid && <div>WiFi: {wifiSsid} {wifiPassword ? `| Pass: ${wifiPassword}` : ''}</div>}
                      {instagram && <div>Instagram: {instagram}</div>}
                    </div>
                  )}

                  <div style={{ textAlign: 'center', fontSize: '9.5px', color: '#64748b', whiteSpace: 'pre-wrap' }}>
                    {receiptFooter || 'Terima kasih telah berkunjung ke Ruang Temu!'}
                  </div>
                </>
              )}

              {/* VIEW 2: TIKET CHECKER BAR (MINUMAN) */}
              {previewStation === 'BAR' && (
                <>
                  <div style={{ textAlign: 'center', borderBottom: '1px dashed #000000', paddingBottom: '8px', marginBottom: '8px' }}>
                    <div style={{ fontSize: '13px', fontWeight: 800, color: '#000000' }}>*** TIKET CHECKER BAR ***</div>
                    <div style={{ fontSize: '10px', color: '#475569' }}>Pesanan Minuman (Bar Station)</div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', fontWeight: 700 }}>
                    <span>ORDER: RT-20261126-0042</span>
                    <span>14:35 WIB</span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '11px',
                      fontWeight: 800,
                      borderBottom: '1px dashed #000000',
                      paddingBottom: '6px',
                      marginBottom: '8px',
                    }}
                  >
                    <span>DINE IN • MEJA 04</span>
                    <span>Waiter: Rian</span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', borderBottom: '1px dashed #000000', paddingBottom: '10px', marginBottom: '10px' }}>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '12px' }}>
                        <span>2x Iced Americano Klasik</span>
                        <span>[BAR]</span>
                      </div>
                      <div style={{ fontSize: '10px', color: '#475569', paddingLeft: '8px' }}>
                        - Less Ice, Normal Sugar
                      </div>
                    </div>

                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '12px' }}>
                        <span>1x Hot Matcha Latte Oat</span>
                        <span>[BAR]</span>
                      </div>
                      <div style={{ fontSize: '10px', color: '#475569', paddingLeft: '8px' }}>
                        - Oatmilk Barista (Plant-based)
                      </div>
                    </div>
                  </div>

                  <div style={{ background: '#f1f5f9', padding: '6px', borderRadius: '4px', fontSize: '9.5px', marginBottom: '8px' }}>
                    <strong>Catatan Bar:</strong> Semua gelas take away double cup
                  </div>

                  <div style={{ textAlign: 'center', fontSize: '9px', color: '#64748b' }}>
                    Target: {barPrinterName} • Status: ANTRIAN BAR
                  </div>
                </>
              )}

              {/* VIEW 3: TIKET CHECKER DAPUR (MAKANAN) */}
              {previewStation === 'KITCHEN' && (
                <>
                  <div style={{ textAlign: 'center', borderBottom: '1px dashed #000000', paddingBottom: '8px', marginBottom: '8px' }}>
                    <div style={{ fontSize: '13px', fontWeight: 800, color: '#000000' }}>*** TIKET CHECKER DAPUR ***</div>
                    <div style={{ fontSize: '10px', color: '#475569' }}>Pesanan Makanan (Kitchen Station)</div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', fontWeight: 700 }}>
                    <span>ORDER: RT-20261126-0042</span>
                    <span>14:35 WIB</span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '11px',
                      fontWeight: 800,
                      borderBottom: '1px dashed #000000',
                      paddingBottom: '6px',
                      marginBottom: '8px',
                    }}
                  >
                    <span>DINE IN • MEJA 04</span>
                    <span>Waiter: Rian</span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', borderBottom: '1px dashed #000000', paddingBottom: '10px', marginBottom: '10px' }}>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '12px' }}>
                        <span>1x Beef Rice Bowl Sambal Matah</span>
                        <span>[DAPUR]</span>
                      </div>
                      <div style={{ fontSize: '10px', color: '#475569', paddingLeft: '8px' }}>
                        - Pedas Level 2
                        <br />- Telur Setengah Matang
                      </div>
                    </div>

                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '12px' }}>
                        <span>1x Truffle Fries Crispy</span>
                        <span>[DAPUR]</span>
                      </div>
                      <div style={{ fontSize: '10px', color: '#475569', paddingLeft: '8px' }}>
                        - Saus Keju Dipisah
                      </div>
                    </div>
                  </div>

                  <div style={{ background: '#f1f5f9', padding: '6px', borderRadius: '4px', fontSize: '9.5px', marginBottom: '8px' }}>
                    <strong>Catatan Dapur:</strong> Sambal matah jangan terlalu asin
                  </div>

                  <div style={{ textAlign: 'center', fontSize: '9px', color: '#64748b' }}>
                    Target: {kitchenPrinterName} • Status: MASUK DAPUR
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
