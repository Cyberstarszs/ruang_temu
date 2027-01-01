'use client';

import React, { useEffect, useState } from 'react';
import { api, resolveApiOrigin } from '@/lib/api';
import { buildTestTicketEscPos } from '@/lib/rawbt';
import { playPrintFailureBeep } from '@/lib/printAlerts';
import { CashierConnectionMode, PrintBridgeStatus, PrinterDispatchMode, StoreSettings } from '@/types';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { NumberInput } from '@/components/ui/number-input';
import { DEFAULT_QRIS_STATIC, extractQrisNmid } from '@/lib/qris';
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
  const [printAgentToken, setPrintAgentToken] = useState('');
  const [bridgeStatus, setBridgeStatus] = useState<PrintBridgeStatus | null>(null);
  const [testingRemoteStation, setTestingRemoteStation] = useState<'BAR' | 'KITCHEN' | 'CASHIER' | 'DRAWER' | null>(null);

  const syncNativePrintAgent = (token: string) => {
    if (typeof window === 'undefined' || !token.trim()) return;
    try {
      const gateway = (window as any).AndroidGateway;
      gateway?.configurePrintAgent?.(token.trim(), 'ALL', resolveApiOrigin() || '');
    } catch {
      // Browser/Desktop tidak memiliki native Print Agent.
    }
  };

  const syncNativeCashierPrinter = (ip: string, port: number | string) => {
    if (typeof window === 'undefined' || !ip.trim()) return;
    try {
      const gateway = (window as any).AndroidGateway;
      gateway?.configureCashierPrinter?.(ip.trim(), Number(port) || 9100);
    } catch {
      // Browser/Desktop tidak memiliki konfigurasi printer native.
    }
  };

  // Form Fields: Absensi & GPS
  const [attendanceLat, setAttendanceLat] = useState('-7.160500');
  const [attendanceLng, setAttendanceLng] = useState('113.479500');
  const [attendanceRadius, setAttendanceRadius] = useState('100');
  const [attendanceClockInTime, setAttendanceClockInTime] = useState('09:00');
  const [attendanceClockOutTime, setAttendanceClockOutTime] = useState('17:00');
  const [attendanceLateTolerance, setAttendanceLateTolerance] = useState('15');
  const [attendanceShift1In, setAttendanceShift1In] = useState('08:00');
  const [attendanceShift1Out, setAttendanceShift1Out] = useState('16:00');
  const [attendanceShift2In, setAttendanceShift2In] = useState('17:00');
  const [attendanceShift2Out, setAttendanceShift2Out] = useState('00:00');
  const [attendanceShift3In, setAttendanceShift3In] = useState('19:00');
  const [attendanceShift3Out, setAttendanceShift3Out] = useState('02:00');
  const [attendanceShift4In, setAttendanceShift4In] = useState('11:00');
  const [attendanceShift4Out, setAttendanceShift4Out] = useState('18:00');
  const [attendanceShiftWindowBefore, setAttendanceShiftWindowBefore] = useState('60');
  const [attendanceShiftWindowAfter, setAttendanceShiftWindowAfter] = useState('60');
  const [attendanceRequireCafeWifi, setAttendanceRequireCafeWifi] = useState(false);
  const [attendanceAllowedIps, setAttendanceAllowedIps] = useState('192.168.0.,192.168.1.,127.0.0.1,::1');
  const [attendanceMinFaceMatchPct, setAttendanceMinFaceMatchPct] = useState('78');
  const [attendanceMaxGpsAccuracy, setAttendanceMaxGpsAccuracy] = useState('100');
  const [detectedNetwork, setDetectedNetwork] = useState<{ clientIp: string; suggestedSubnet: string } | null>(null);
  const [isGettingGps, setIsGettingGps] = useState(false);

  // Form Fields: QRIS Dinamis & Notifikasi Bank HP Kasir
  const [qrisStaticString, setQrisStaticString] = useState(DEFAULT_QRIS_STATIC);
  const [qrisNmid, setQrisNmid] = useState('');
  const [qrisAllowedApps, setQrisAllowedApps] = useState('dana,bca,merchant,mybca,brimo,livin,bni,qris,gopay');
  const [qrisDynamicEnabled, setQrisDynamicEnabled] = useState(true);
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
        // Ruang Temu uses the native APK path for the Bluetooth cashier printer.
        setCashierConnectionMode('RAWBT');
        setCashierPrinterIp(d.cashier_printer_ip || '192.168.1.199');
        setCashierPrinterPort(String(d.cashier_printer_port || 9100));
        syncNativeCashierPrinter(d.cashier_printer_ip || '', d.cashier_printer_port || 9100);
        setOpenCashDrawerOnCash(d.open_cash_drawer_on_cash !== false);
        setBarPrinterName(d.bar_printer_name || 'Printer Bar Checker');
        setKitchenPrinterName(d.kitchen_printer_name || 'Printer Dapur Checker');
        // Bar and Kitchen always use the local APK Agent in this deployment.
        setPrinterDispatchMode('RELAY_AGENT');
        setBarPrinterIp(d.bar_printer_ip || '192.168.1.200');
        setBarPrinterPort(String(d.bar_printer_port || 9100));
        setKitchenPrinterIp(d.kitchen_printer_ip || '192.168.1.201');
        setKitchenPrinterPort(String(d.kitchen_printer_port || 9100));
        setPrintAgentToken(d.print_agent_token || '');
        syncNativePrintAgent(d.print_agent_token || '');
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
        setAttendanceShift1In(d.attendance_shift1_clock_in_time || '08:00');
        setAttendanceShift1Out(d.attendance_shift1_clock_out_time || '16:00');
        setAttendanceShift2In(d.attendance_shift2_clock_in_time || '17:00');
        setAttendanceShift2Out(d.attendance_shift2_clock_out_time || '00:00');
        setAttendanceShift3In(d.attendance_shift3_clock_in_time || '19:00');
        setAttendanceShift3Out(d.attendance_shift3_clock_out_time || '02:00');
        setAttendanceShift4In(d.attendance_shift4_clock_in_time || '11:00');
        setAttendanceShift4Out(d.attendance_shift4_clock_out_time || '18:00');
        setAttendanceShiftWindowBefore(String(d.attendance_shift_window_before_minutes ?? 60));
        setAttendanceShiftWindowAfter(String(d.attendance_shift_window_after_minutes ?? 60));
        setAttendanceLateTolerance(
          d.attendance_late_tolerance_minutes !== null && d.attendance_late_tolerance_minutes !== undefined
            ? String(d.attendance_late_tolerance_minutes)
            : '15'
        );
        setAttendanceRequireCafeWifi(d.attendance_require_cafe_wifi === true);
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
        const savedQris = (d.qris_static_string || '').trim() || DEFAULT_QRIS_STATIC;
        setQrisStaticString(savedQris);
        setQrisNmid(extractQrisNmid(savedQris) || (d.qris_nmid || '').trim());
        setQrisAllowedApps(d.qris_allowed_apps || 'dana,bca,merchant,mybca,brimo,livin,bni,qris,gopay');
        setQrisDynamicEnabled(d.qris_dynamic_enabled !== false);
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

  useEffect(() => {
    if (activeTab !== 'PRINTERS') return;
    const refreshPrinterStatus = () => {
      api.print
        .getStatus()
        .then((ps) => {
          if (ps?.success && ps.data) setBridgeStatus(ps.data);
        })
        .catch(() => {});
    };
    const timer = window.setInterval(refreshPrinterStatus, 15000);
    return () => window.clearInterval(timer);
  }, [activeTab]);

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
        cashier_connection_mode: 'RAWBT',
        cashier_printer_ip: cashierPrinterIp.trim() || '192.168.1.199',
        cashier_printer_port: Number(cashierPrinterPort) || 9100,
        open_cash_drawer_on_cash: openCashDrawerOnCash,
        bar_printer_name: barPrinterName.trim(),
        kitchen_printer_name: kitchenPrinterName.trim(),
        printer_dispatch_mode: 'RELAY_AGENT',
        bar_printer_ip: barPrinterIp.trim() || '192.168.1.200',
        bar_printer_port: Number(barPrinterPort) || 9100,
        kitchen_printer_ip: kitchenPrinterIp.trim() || '192.168.1.201',
        kitchen_printer_port: Number(kitchenPrinterPort) || 9100,
        attendance_lat: attendanceLat.trim() !== '' ? Number(attendanceLat) : undefined,
        attendance_lng: attendanceLng.trim() !== '' ? Number(attendanceLng) : undefined,
        attendance_radius_meters: Math.max(10, Number(attendanceRadius) || 100),
        attendance_clock_in_time: attendanceClockInTime || '09:00',
        attendance_clock_out_time: attendanceClockOutTime || '17:00',
        attendance_late_tolerance_minutes: Math.max(0, Number(attendanceLateTolerance) || 0),
        attendance_shift1_clock_in_time: attendanceShift1In,
        attendance_shift1_clock_out_time: attendanceShift1Out,
        attendance_shift2_clock_in_time: attendanceShift2In,
        attendance_shift2_clock_out_time: attendanceShift2Out,
        attendance_shift3_clock_in_time: attendanceShift3In,
        attendance_shift3_clock_out_time: attendanceShift3Out,
        attendance_shift4_clock_in_time: attendanceShift4In,
        attendance_shift4_clock_out_time: attendanceShift4Out,
        attendance_shift_window_before_minutes: Math.max(0, Number(attendanceShiftWindowBefore) || 60),
        attendance_shift_window_after_minutes: Math.max(0, Number(attendanceShiftWindowAfter) || 60),
        attendance_require_cafe_wifi: attendanceRequireCafeWifi,
        attendance_allowed_ips: attendanceAllowedIps.trim() || '192.168.0.,192.168.1.,127.0.0.1,::1',
        attendance_min_face_match_pct: Math.min(95, Math.max(60, Number(attendanceMinFaceMatchPct) || 78)),
        attendance_max_gps_accuracy_meters: Math.min(1000, Math.max(10, Number(attendanceMaxGpsAccuracy) || 100)),
        qris_static_string: qrisStaticString.trim() || DEFAULT_QRIS_STATIC,
        qris_nmid: qrisNmid.trim() ? qrisNmid.trim().toUpperCase() : undefined,
        qris_allowed_apps: qrisAllowedApps.trim() || 'dana,bca,merchant,mybca,brimo,livin,bni,qris,gopay',
        qris_use_unique_code: false,
        qris_dynamic_enabled: qrisDynamicEnabled,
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
          syncNativePrintAgent(res.data.print_agent_token);
        }
        if (res.data?.cashier_printer_ip) {
          syncNativeCashierPrinter(res.data.cashier_printer_ip, res.data.cashier_printer_port || 9100);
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

  const handleCopyToken = async () => {
    if (!printAgentToken) return;
    try {
      await navigator.clipboard.writeText(printAgentToken);
      showToast('Token Agent Printer disalin ke clipboard.');
    } catch {
      showToast('Gagal menyalin otomatis, silakan salin manual.', 'error');
    }
  };

  const handleRegenerateToken = async () => {
    try {
      const res = await api.settings.update({ regenerate_agent_token: true });
      if (res.success && res.data?.print_agent_token) {
        setPrintAgentToken(res.data.print_agent_token);
        syncNativePrintAgent(res.data.print_agent_token);
        showToast('Token baru dibuat. APK akan menyinkronkannya otomatis saat tersambung.');
      }
    } catch (err: any) {
      showToast(err.message || 'Gagal mereset token Print Bridge.', 'error');
    }
  };

  const handleRemoteStationTest = async (station: 'BAR' | 'KITCHEN' | 'CASHIER' | 'DRAWER') => {
    setTestingRemoteStation(station);
    try {
      if (station === 'DRAWER' && cashierConnectionMode !== 'WIFI_BRIDGE') {
        showToast('Aktifkan mode WiFi Bridge untuk menguji laci kasir melalui printer jaringan.', 'error');
        return;
      }
      const res = await api.print.testStation(station);
      if (!res.success) playPrintFailureBeep();
      showToast(res.message, res.success ? 'success' : 'error');
    } catch (err: any) {
      playPrintFailureBeep();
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

  const printerStatusLabel = (station: 'BAR' | 'KITCHEN' | 'CASHIER') => {
    const status = bridgeStatus?.printerStatuses?.[station];
    if (!status || status.status === 'UNKNOWN') return { label: 'Belum dicek', color: '#64748b', background: '#f1f5f9' };
    if (status.status === 'ERROR') return { label: 'Error', color: '#b91c1c', background: '#fee2e2' };
    if (status.status === 'OFFLINE') return { label: 'Tidak aktif', color: '#b91c1c', background: '#fee2e2' };
    if (status.status === 'ONLINE') return { label: 'Aktif', color: '#166534', background: '#dcfce7' };
    return { label: 'Agent aktif', color: '#92400e', background: '#fef3c7' };
  };

  const formatPrinterCheckedAt = (station: 'BAR' | 'KITCHEN' | 'CASHIER') => {
    const value = bridgeStatus?.printerStatuses?.[station]?.checkedAt;
    if (!value) return 'Belum ada pemeriksaan';
    return `Cek terakhir ${new Date(value).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })}`;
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
    <div className="rt-settings-page" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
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
          <div className="rt-settings-subtitle" style={{ fontSize: '11.5px', color: '#71717a', marginTop: '2px' }}>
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
        className="rt-settings-layout"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))',
          gap: '20px',
          alignItems: 'start',
        }}
      >
        {/* LEFT COLUMN: SETTINGS TABS & FORM */}
        <div
          className="rt-settings-card"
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
            className="rt-settings-tabs"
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
                { id: 'PROFILE', label: 'Profil', icon: Store },
                { id: 'CASHIER', label: 'Kasir', icon: Receipt },
                { id: 'REFERRAL', label: 'Poin', icon: Gift },
                { id: 'PRINTERS', label: 'Printer', icon: Printer },
                { id: 'ATTENDANCE', label: 'Absensi', icon: MapPin },
                { id: 'QRIS', label: 'QRIS', icon: QrCode },
              ] as const
            ).map((t) => {
              const isSelected = activeTab === t.id;
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className="rt-settings-tab"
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
          <form className="rt-settings-form" onSubmit={handleSave} style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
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
                    Ukuran Kertas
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
                          {sz === '58mm' ? '58 mm' : '80 mm'}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Stasion 1: Kasir (VSC TM-80UW 80mm + RJ11 Cash Drawer) */}
                <div style={{ background: '#fbfbf9', padding: '12px', borderRadius: '8px', border: '1px solid #e7e8e3', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                    <strong style={{ fontSize: '12px', color: '#1c2826' }}>Printer Kasir</strong>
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
                          {testingRemoteStation === 'CASHIER' ? 'Menguji...' : 'Tes'}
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
                          {testingRemoteStation === 'DRAWER' ? 'Menguji...' : 'Tes Laci'}
                      </button>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', color: '#415245', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={autoPrintReceipt}
                          onChange={(e) => setAutoPrintReceipt(e.target.checked)}
                        />
                        Otomatis
                      </label>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 0.6fr', gap: '6px' }}>
                    {cashierConnectionMode === 'WIFI_BRIDGE' && (
                      <>
                        <input
                          type="text"
                          value={cashierPrinterIp}
                          onChange={(e) => setCashierPrinterIp(e.target.value)}
                          aria-label="IP printer kasir"
                          placeholder="IP printer"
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
                          aria-label="Port printer kasir"
                          placeholder="Port 9100"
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
                      Cara Cetak Struk Kasir
                    </label>
                    <div style={{ padding: '8px 10px', borderRadius: '7px', border: '1px solid #57695b', background: '#f2f5f1', color: '#1c2826' }}>
                      <div style={{ fontSize: '11px', fontWeight: 700 }}>Bluetooth dari APK</div>
                      <div style={{ fontSize: '9.5px', color: '#64746b', marginTop: '2px' }}>Printer Kasir Woya terhubung ke HP kasir</div>
                    </div>
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: '#374151', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={openCashDrawerOnCash}
                      onChange={(e) => setOpenCashDrawerOnCash(e.target.checked)}
                    />
                    <span>Buka laci otomatis saat bayar tunai</span>
                  </label>
                </div>

                {/* Mode Pengiriman Checker Bar & Dapur */}
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                      Cetak Bar & Dapur
                  </label>
                  <div style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #57695b', background: '#f2f5f1', color: '#1c2826' }}>
                    <div style={{ fontSize: '11.5px', fontWeight: 700 }}>Agent Printer dari APK</div>
                    <div style={{ fontSize: '10px', color: '#64746b', marginTop: '2px' }}>Bar dan Dapur mencetak melalui WiFi cafe</div>
                  </div>
                </div>

                {/* Panel Token & Status Bridge untuk RELAY_AGENT */}
                {printerDispatchMode === 'RELAY_AGENT' && (
                  <div style={{ background: '#f4f7f4', padding: '10px 12px', borderRadius: '8px', border: '1px solid #d5e0d6' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px', gap: '8px', flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '12px', color: '#1c2826' }}>Koneksi Printer</strong>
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
                          : 'Belum terhubung'}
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
                      Token ini dipakai untuk menghubungkan APK dengan printer Bar dan Dapur.
                    </small>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px', marginTop: '10px' }}>
                      {(['CASHIER', 'BAR', 'KITCHEN'] as const).map((station) => {
                        const status = printerStatusLabel(station);
                        const detail = bridgeStatus?.printerStatuses?.[station];
                        const name = station === 'CASHIER' ? 'Kasir' : station === 'BAR' ? 'Bar' : 'Dapur';
                        return (
                          <div key={station} style={{ padding: '7px 8px', borderRadius: '7px', background: '#fff', border: '1px solid #e2e8f0', minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                              <strong style={{ fontSize: '11px', color: '#1c2826' }}>{name}</strong>
                              <span style={{ padding: '2px 5px', borderRadius: '999px', fontSize: '9px', fontWeight: 700, color: status.color, background: status.background }}>
                                {status.label}
                              </span>
                            </div>
                            <div style={{ marginTop: '4px', fontSize: '9.5px', color: detail?.message ? '#b91c1c' : '#64748b', lineHeight: 1.3 }}>
                              {detail?.message || formatPrinterCheckedAt(station)}
                            </div>
                            {detail?.message && <div style={{ marginTop: '2px', fontSize: '9px', color: '#64748b' }}>{formatPrinterCheckedAt(station)}</div>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}


                {/* Stasion 2: Bar Checker */}
                <div style={{ background: '#fbfbf9', padding: '10px 12px', borderRadius: '8px', border: '1px solid #e7e8e3' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <strong style={{ fontSize: '12px', color: '#1c2826' }}>Printer Bar · Minuman</strong>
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
                          {testingRemoteStation === 'BAR' ? 'Menguji...' : 'Tes'}
                        </button>
                      )}
                      <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', color: '#415245', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={autoPrintBar}
                          onChange={(e) => setAutoPrintBar(e.target.checked)}
                        />
                        Otomatis
                      </label>
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: printerDispatchMode === 'RELAY_AGENT' || printerDispatchMode === 'DIRECT_TCP' ? '1fr 0.6fr' : '1fr', gap: '6px' }}>
                    {(printerDispatchMode === 'RELAY_AGENT' || printerDispatchMode === 'DIRECT_TCP') && (
                      <>
                        <input
                          type="text"
                          value={barPrinterIp}
                          onChange={(e) => setBarPrinterIp(e.target.value)}
                          aria-label="IP printer Bar"
                          placeholder="IP printer"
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
                          aria-label="Port printer Bar"
                          placeholder="Port 9100"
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
                    <strong style={{ fontSize: '12px', color: '#1c2826' }}>Printer Dapur · Makanan</strong>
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
                          {testingRemoteStation === 'KITCHEN' ? 'Menguji...' : 'Tes'}
                        </button>
                      )}
                      <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', color: '#415245', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={autoPrintKitchen}
                          onChange={(e) => setAutoPrintKitchen(e.target.checked)}
                        />
                        Otomatis
                      </label>
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: printerDispatchMode === 'RELAY_AGENT' || printerDispatchMode === 'DIRECT_TCP' ? '1fr 0.6fr' : '1fr', gap: '6px' }}>
                    {(printerDispatchMode === 'RELAY_AGENT' || printerDispatchMode === 'DIRECT_TCP') && (
                      <>
                        <input
                          type="text"
                          value={kitchenPrinterIp}
                          onChange={(e) => setKitchenPrinterIp(e.target.value)}
                          aria-label="IP printer Dapur"
                          placeholder="IP printer"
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
                          aria-label="Port printer Dapur"
                          placeholder="Port 9100"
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

                <div style={{ background: '#fbfbf9', padding: '12px', borderRadius: '8px', border: '1px solid #e7e8e3', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <strong style={{ fontSize: '12px', color: '#1c2826' }}>Jadwal Absensi 4 Shift</strong>
                  {[
                    ['Shift 1', attendanceShift1In, setAttendanceShift1In, attendanceShift1Out, setAttendanceShift1Out],
                    ['Shift 2', attendanceShift2In, setAttendanceShift2In, attendanceShift2Out, setAttendanceShift2Out],
                    ['Shift 3', attendanceShift3In, setAttendanceShift3In, attendanceShift3Out, setAttendanceShift3Out],
                    ['Shift 4', attendanceShift4In, setAttendanceShift4In, attendanceShift4Out, setAttendanceShift4Out],
                  ].map(([label, inTime, setIn, outTime, setOut]: any) => (
                    <div key={label} style={{ display: 'grid', gridTemplateColumns: '90px 1fr 1fr', gap: '8px', alignItems: 'center' }}>
                      <strong style={{ fontSize: '11px', color: '#4b5563' }}>{label}</strong>
                      <input type="time" value={inTime} onChange={(e) => setIn(e.target.value)} style={{ width: '100%', padding: '7px 9px', borderRadius: '7px', border: '1px solid #d1d5db', fontSize: '12px' }} />
                      <input type="time" value={outTime} onChange={(e) => setOut(e.target.value)} style={{ width: '100%', padding: '7px 9px', borderRadius: '7px', border: '1px solid #d1d5db', fontSize: '12px' }} />
                    </div>
                  ))}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '11px', color: '#4b5563', fontWeight: 600 }}>
                      Sebelum jadwal (menit)
                      <NumberInput min={0} value={attendanceShiftWindowBefore} onValueChange={setAttendanceShiftWindowBefore} placeholder="60" />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '11px', color: '#4b5563', fontWeight: 600 }}>
                      Sesudah jadwal (menit)
                      <NumberInput min={0} value={attendanceShiftWindowAfter} onValueChange={setAttendanceShiftWindowAfter} placeholder="60" />
                    </label>
                  </div>
                  <small style={{ color: '#64746b', fontSize: '11px' }}>Jendela absen sebelum dan sesudah jadwal (menit). Shift 2/3 dapat melewati tengah malam.</small>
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
                      <strong style={{ fontSize: '12px', color: '#1c2826' }}>Kunci Jaringan WiFi (Opsional)</strong>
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
                    Aktifkan hanya jika VPS dapat melihat IP publik/subnet jaringan kafe. Untuk penggunaan umum, GPS + wajah tetap menjadi pemeriksaan utama.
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
                  <strong>QRIS Ruang Temu siap digunakan.</strong> Saat aktif, aplikasi membuat QR sesuai nominal transaksi dan mencocokkan notifikasi pembayaran masuk secara otomatis.
                </div>

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: '1px solid #d7e2d8',
                    background: qrisDynamicEnabled ? '#f0fdf4' : '#fbfbf9',
                    cursor: 'pointer',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#1c2826' }}>
                      QRIS Dinamis & Notifikasi Pembayaran
                    </div>
                    <div style={{ fontSize: '11px', color: '#64746b' }}>
                      ON: tampilkan barcode dan deteksi notifikasi. OFF: gunakan barcode statis di kasir tanpa barcode otomatis.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={qrisDynamicEnabled}
                    onChange={(e) => setQrisDynamicEnabled(e.target.checked)}
                  />
                </label>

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
                    NMID diambil dari payload QRIS yang Anda isi. Pastikan payload berasal dari QR resmi merchant Ruang Temu.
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
                        setQrisStaticString(DEFAULT_QRIS_STATIC);
                        setQrisNmid(extractQrisNmid(DEFAULT_QRIS_STATIC));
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
                      Pulihkan QR Ruang Temu
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={qrisStaticString}
                    onChange={(e) => {
                      const nextQris = e.target.value;
                      setQrisStaticString(nextQris);
                      setQrisNmid(extractQrisNmid(nextQris));
                    }}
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

                <div style={{ padding: '10px 12px', borderRadius: '8px', border: '1px solid #d7e2d8', background: '#f4f7f4', color: '#2e4733', fontSize: '12px' }}>
                  Nominal QRIS sama dengan total pesanan. Tambahan Rp1–Rp99 hanya muncul jika ada tagihan aktif dengan total yang sama.
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                    Kata Kunci Bank / Aplikasi Mitra Diizinkan (pisahkan koma)
                  </label>
                  <input
                    type="text"
                    value={qrisAllowedApps}
                    onChange={(e) => setQrisAllowedApps(e.target.value)}
                    placeholder="dana,bca,merchant,mybca,brimo,livin,bni,qris,gopay"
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
                      Endpoint Notifikasi QRIS Android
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
                        showToast('URL notifikasi QRIS disalin.');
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
          className="rt-settings-preview"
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
