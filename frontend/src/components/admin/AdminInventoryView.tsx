'use client';

import React, { useEffect, useState, useMemo } from 'react';
import { api } from '@/lib/api';
import { useCloseButtonNudge } from '@/lib/useCloseButtonNudge';
import { Ingredient } from '@/types';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Combobox } from '@/components/ui/combobox';
import { NumberInput, formatThousand } from '@/components/ui/number-input';
import {
  Plus,
  Search,
  Trash2,
  Pencil,
  AlertTriangle,
  X,
  CheckCircle2,
  Power,
  BookOpen,
} from 'lucide-react';

const cleanNumStr = (val: any, fallback = '0') => {
  if (val === null || val === undefined || val === '') return fallback;
  const num = Number(val);
  if (isNaN(num)) return fallback;
  return String(Number(num.toFixed(4)));
};

const parseCleanNumber = (val: string | number) => {
  if (val === '' || val === null || val === undefined) return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;

  let normalized = String(val).trim().replace(/\s/g, '');
  if (!normalized) return 0;

  // NumberInput emits canonical decimal values with a dot (e.g. "0.25").
  // Accept Indonesian-formatted pasted values too (e.g. "1.234,50").
  if (normalized.includes(',') && normalized.includes('.')) {
    normalized = normalized.lastIndexOf(',') > normalized.lastIndexOf('.')
      ? normalized.replace(/\./g, '').replace(',', '.')
      : normalized.replace(/,/g, '');
  } else if (normalized.includes(',')) {
    normalized = normalized.replace(',', '.');
  }

  const number = Number(normalized);
  return Number.isFinite(number) ? number : 0;
};

export function AdminInventoryView() {
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'OUT' | 'LOW' | 'SAFE'>('ALL');
  const [lifecycleFilter, setLifecycleFilter] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [filterUnit, setFilterUnit] = useState<string>('ALL');
  const [filterStation, setFilterStation] = useState<'ALL' | 'BAR' | 'KITCHEN' | 'SHARED' | 'UNASSIGNED'>('ALL');

  // Stock Opname Modal State
  const [isOpnameModalOpen, setIsOpnameModalOpen] = useState(false);
  const [opnameSearch, setOpnameSearch] = useState('');
  const [opnameStatusFilter, setOpnameStatusFilter] = useState<'ALL' | 'CRITICAL' | 'SAFE'>('ALL');
  const [opnameStationFilter, setOpnameStationFilter] = useState<'ALL' | 'BAR' | 'KITCHEN' | 'SHARED'>('ALL');
  const [opnameCounts, setOpnameCounts] = useState<{ [id: string]: string }>({});
  const [opnameSnapshots, setOpnameSnapshots] = useState<{ [id: string]: number }>({});
  const [opnameNotes, setOpnameNotes] = useState<{ [id: string]: string }>({});
  const [isSubmittingOpname, setIsSubmittingOpname] = useState(false);

  // Wastage Modal State
  const [isWastageModalOpen, setIsWastageModalOpen] = useState(false);
  const [wasteIngredientId, setWasteIngredientId] = useState('');
  const [wasteQuantity, setWasteQuantity] = useState('');
  const [wasteReason, setWasteReason] = useState('Kedaluwarsa / Rusak');
  const [wasteError, setWasteError] = useState('');
  const [isSubmittingWastage, setIsSubmittingWastage] = useState(false);

  // Add / Edit Ingredient Modal State
  const [isIngModalOpen, setIsIngModalOpen] = useState(false);
  const [editingIng, setEditingIng] = useState<Ingredient | null>(null);
  const [ingCode, setIngCode] = useState('');
  const [ingName, setIngName] = useState('');
  const [ingUsageUnit, setIngUsageUnit] = useState<'gram' | 'ml' | 'pcs'>('gram');
  const [ingPurchaseUnit, setIngPurchaseUnit] = useState('kg');
  const [ingStation, setIngStation] = useState<'BAR' | 'KITCHEN' | 'SHARED' | 'UNASSIGNED'>('UNASSIGNED');
  const [ingConversionRate, setIngConversionRate] = useState('1000');
  const [ingPurchasePrice, setIngPurchasePrice] = useState('150000');
  const [ingUnitCost, setIngUnitCost] = useState('150');
  const [ingStockActual, setIngStockActual] = useState('0');
  const [ingSafeStock, setIngSafeStock] = useState('500');
  const [ingError, setIngError] = useState('');
  const [isSubmittingIng, setIsSubmittingIng] = useState(false);

  // Delete Confirmation Modal State
  const [deleteIngTarget, setDeleteIngTarget] = useState<Ingredient | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [isDeletingIng, setIsDeletingIng] = useState(false);
  const [usageIngredient, setUsageIngredient] = useState<Ingredient | null>(null);
  const [ingredientUsages, setIngredientUsages] = useState<Array<{
    product_id: string;
    product_name: string;
    sku: string;
    category: string;
    product_is_active: boolean;
    variant_id: string | null;
    variant_name: string | null;
    variant_is_active: boolean | null;
    quantity: number;
    is_packaging_only: boolean;
  }>>([]);
  const [isLoadingUsage, setIsLoadingUsage] = useState(false);
  const [usageError, setUsageError] = useState('');
  const { isNudged, triggerNudge } = useCloseButtonNudge();

  const openIngredientUsage = async (ingredient: Ingredient) => {
    setUsageIngredient(ingredient);
    setIngredientUsages([]);
    setUsageError('');
    setIsLoadingUsage(true);
    try {
      const response = await api.inventory.getIngredientMenuUsage(ingredient.id);
      setIngredientUsages(response.data?.usages || []);
    } catch (err: any) {
      setUsageError(err?.message || 'Gagal memuat daftar menu pemakai bahan.');
    } finally {
      setIsLoadingUsage(false);
    }
  };

  // Memoized options for Combobox
  const ingredientOptions = useMemo(() => {
    return ingredients.filter((ing) => ing.is_active !== false).map((ing) => ({
      value: ing.id,
      label: ing.name,
      subLabel: `${ing.code ? ing.code + ' • ' : ''}Saldo: ${Number(ing.stock_actual).toLocaleString('id-ID')} ${ing.usage_unit}`,
      badge: ing.usage_unit,
      keywords: [ing.name, ing.code || '', ing.usage_unit || '', ing.purchase_unit || ''],
    }));
  }, [ingredients]);

  // Toast Notification
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMessage({ type, text });
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  const loadData = async () => {
    setIsLoading(true);
    try {
      const res = await api.inventory.getAll();
      if (res.success && res.data) {
        setIngredients(res.data);
      }
    } catch (err) {
      console.error('Failed to load ingredients:', err);
      showToast('Gagal memuat data inventaris.', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Dual-sync handlers for Harga Beli & HPP
  const handlePurchasePriceChange = (val: string) => {
    setIngPurchasePrice(val);
    const p = parseCleanNumber(val);
    const rate = parseCleanNumber(ingConversionRate) || 1;
    setIngUnitCost(cleanNumStr(p / rate, '0'));
  };

  const handleUnitCostChange = (val: string) => {
    setIngUnitCost(val);
    const u = parseCleanNumber(val);
    const rate = parseCleanNumber(ingConversionRate) || 1;
    setIngPurchasePrice(cleanNumStr(u * rate, '0'));
  };

  const handleConversionRateChange = (val: string) => {
    setIngConversionRate(val);
    const rate = parseCleanNumber(val) || 1;
    const p = parseCleanNumber(ingPurchasePrice);
    if (p > 0) {
      setIngUnitCost(cleanNumStr(p / rate, '0'));
    }
  };

  const handleUsageUnitChange = (unit: 'gram' | 'ml' | 'pcs') => {
    setIngUsageUnit(unit);
    let purch = 'kg';
    let rate = 1000;
    if (unit === 'ml') {
      purch = 'liter';
      rate = 1000;
    } else if (unit === 'pcs') {
      purch = 'pcs';
      rate = 1;
    }
    setIngPurchaseUnit(purch);
    setIngConversionRate(String(rate));
    const p = parseCleanNumber(ingPurchasePrice);
    if (p > 0) {
      setIngUnitCost(cleanNumStr(p / rate, '0'));
    }
  };

  // Opname Handlers
  const openOpnameModal = () => {
    const initialCounts: { [id: string]: string } = {};
    const initialSnapshots: { [id: string]: number } = {};
    const initialNotes: { [id: string]: string } = {};
    ingredients.filter((ing) => ing.is_active !== false).forEach((ing) => {
      initialCounts[ing.id] = cleanNumStr(ing.stock_actual, '0');
      initialSnapshots[ing.id] = Number(ing.stock_actual || 0);
      initialNotes[ing.id] = '';
    });
    setOpnameCounts(initialCounts);
    setOpnameSnapshots(initialSnapshots);
    setOpnameNotes(initialNotes);
    setOpnameSearch('');
    setOpnameStatusFilter('ALL');
    setOpnameStationFilter('ALL');
    setIsOpnameModalOpen(true);
  };

  const handleSubmitOpname = async () => {
    setIsSubmittingOpname(true);
    try {
      const items = ingredients.filter((ing) => ing.is_active !== false).map((ing) => ({
        ingredientId: ing.id,
        actualCount: parseCleanNumber(opnameCounts[ing.id] ?? ing.stock_actual),
        systemCountSnapshot: opnameSnapshots[ing.id] ?? Number(ing.stock_actual || 0),
        notes: opnameNotes[ing.id]?.trim() || 'Stok Opname Rutin',
      }));

      const res = await api.inventory.submitStocktake(items);
      if (res.success) {
        showToast('Stok opname berhasil disimpan.');
        setIsOpnameModalOpen(false);
        loadData();
      }
    } catch (err: any) {
      showToast(err.message || 'Gagal menyimpan stok opname.', 'error');
    } finally {
      setIsSubmittingOpname(false);
    }
  };

  // Wastage Handlers
  const openWastageModal = (preselectedId?: string) => {
    const activeIngredients = ingredients.filter((ing) => ing.is_active !== false);
    setWasteIngredientId(preselectedId || (activeIngredients[0]?.id ?? ''));
    setWasteQuantity('');
    setWasteReason('Kedaluwarsa / Rusak');
    setWasteError('');
    setIsWastageModalOpen(true);
  };

  const handleSubmitWastage = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = parseCleanNumber(wasteQuantity);
    if (!wasteIngredientId || qty <= 0) {
      setWasteError('Pilih bahan dan masukkan jumlah yang valid (> 0).');
      return;
    }

    setIsSubmittingWastage(true);
    try {
      const res = await api.inventory.recordWastage({
        ingredientId: wasteIngredientId,
        quantity: qty,
        reason: wasteReason,
      });

      if (res.success) {
        showToast('Limbah bahan berhasil dicatat.');
        setIsWastageModalOpen(false);
        loadData();
      }
    } catch (err: any) {
      setWasteError(err.message || 'Gagal mencatat limbah.');
    } finally {
      setIsSubmittingWastage(false);
    }
  };

  // Add / Edit Handlers
  const openAddModal = () => {
    setEditingIng(null);
    setIngCode(`ING-${Math.floor(1000 + Math.random() * 9000)}`);
    setIngName('');
    setIngUsageUnit('gram');
    setIngPurchaseUnit('kg');
    setIngStation('UNASSIGNED');
    setIngConversionRate('1000');
    setIngPurchasePrice('150000');
    setIngUnitCost('150');
    setIngStockActual('0');
    setIngSafeStock('500');
    setIngError('');
    setIsIngModalOpen(true);
  };

  const openEditModal = (ing: Ingredient) => {
    setEditingIng(ing);
    setIngCode(ing.code);
    setIngName(ing.name);
    setIngUsageUnit(ing.usage_unit);
    setIngPurchaseUnit(ing.purchase_unit);
    setIngStation(ing.station || 'UNASSIGNED');
    const conv = Number(ing.conversion_rate) || 1000;
    const unitC = Number(ing.unit_cost) || 0;
    const purchPrice = Math.round(unitC * conv);

    setIngConversionRate(cleanNumStr(conv, '1000'));
    setIngUnitCost(cleanNumStr(unitC, '150'));
    setIngPurchasePrice(cleanNumStr(purchPrice, '150000'));
    setIngStockActual(cleanNumStr(ing.stock_actual, '0'));
    setIngSafeStock(cleanNumStr(ing.safe_stock, '500'));
    setIngError('');
    setIsIngModalOpen(true);
  };

  const handleSaveIngredient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ingCode.trim() || !ingName.trim()) {
      setIngError('Kode dan nama bahan baku wajib diisi.');
      return;
    }
    if (!ingPurchaseUnit.trim()) {
      setIngError('Satuan beli wajib diisi.');
      return;
    }
    if (ingStation === 'UNASSIGNED') {
      setIngError('Pilih kelompok bahan: Bar, Dapur, atau Bersama.');
      return;
    }
    const convRateVal = parseCleanNumber(ingConversionRate);
    if (!Number.isFinite(convRateVal) || convRateVal <= 0) {
      setIngError('Isi konversi per satuan beli harus lebih dari 0.');
      return;
    }

    setIsSubmittingIng(true);
    try {
      const payload = {
        code: ingCode.trim().toUpperCase(),
        name: ingName.trim(),
        usage_unit: ingUsageUnit,
        purchase_unit: ingPurchaseUnit.trim(),
        station: ingStation,
        conversion_rate: parseCleanNumber(ingConversionRate),
        stock_actual: parseCleanNumber(ingStockActual),
        safe_stock: parseCleanNumber(ingSafeStock),
        unit_cost: parseCleanNumber(ingUnitCost),
      };

      if (editingIng) {
        const res = await api.inventory.update(editingIng.id, payload);
        if (res.success) {
          showToast(`Bahan baku "${payload.name}" diperbarui.`);
          setIsIngModalOpen(false);
          loadData();
        }
      } else {
        const res = await api.inventory.create(payload);
        if (res.success) {
          showToast(`Bahan baku "${payload.name}" ditambahkan.`);
          setIsIngModalOpen(false);
          loadData();
        }
      }
    } catch (err: any) {
      setIngError(err.message || 'Gagal menyimpan bahan.');
    } finally {
      setIsSubmittingIng(false);
    }
  };

  // Delete Handler
  const handleDeleteIngredient = async () => {
    if (!deleteIngTarget) return;
    setIsDeletingIng(true);
    setDeleteError('');
    try {
      const res = await api.inventory.delete(deleteIngTarget.id);
      if (res.success) {
        showToast(res.message || `Bahan baku "${deleteIngTarget.name}" dihapus.`);
        setDeleteIngTarget(null);
        loadData();
      }
    } catch (err: any) {
      setDeleteError(err.message || 'Gagal menghapus bahan.');
    } finally {
      setIsDeletingIng(false);
    }
  };

  const handleToggleIngredientActive = async (ingredient: Ingredient) => {
    try {
      const res = await api.inventory.toggleActive(ingredient.id);
      if (res.success) {
        showToast(res.message || (ingredient.is_active === false ? 'Bahan diaktifkan kembali.' : 'Bahan dinonaktifkan.'));
        loadData();
      }
    } catch (err: any) {
      showToast(err.message || 'Gagal mengubah status bahan.', 'error');
    }
  };

  // Metrics Calculations
  const metrics = useMemo(() => {
    const totalIngredients = ingredients.length;
    let outOfStock = 0;
    let lowStock = 0;
    let safeCount = 0;
    let totalValue = 0;

    let gramCount = 0;
    let mlCount = 0;
    let pcsCount = 0;

    ingredients.forEach((ing) => {
      const actual = Number(ing.stock_actual);
      const safe = Number(ing.safe_stock);
      const cost = Number(ing.unit_cost);

      totalValue += actual * cost;

      if (actual <= 0) {
        outOfStock++;
      } else if (actual <= safe) {
        lowStock++;
      } else {
        safeCount++;
      }

      if (ing.usage_unit === 'gram') gramCount++;
      else if (ing.usage_unit === 'ml') mlCount++;
      else if (ing.usage_unit === 'pcs') pcsCount++;
    });

    const criticalCount = outOfStock + lowStock;
    const safePercentage = totalIngredients > 0 ? Math.round((safeCount / totalIngredients) * 100) : 100;

    return {
      totalIngredients,
      outOfStock,
      lowStock,
      criticalCount,
      safeCount,
      safePercentage,
      totalValue,
      gramCount,
      mlCount,
      pcsCount,
    };
  }, [ingredients]);

  // Filtered ingredients
  const filteredIngredients = useMemo(() => {
    return ingredients.filter((ing) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesLifecycle = lifecycleFilter === 'ACTIVE' ? ing.is_active !== false : ing.is_active === false;
      const matchesSearch =
        !q ||
        ing.name.toLowerCase().includes(q) ||
        ing.code.toLowerCase().includes(q);

      const actual = Number(ing.stock_actual);
      const safe = Number(ing.safe_stock);
      const isOut = actual === 0;
      const isLow = actual > 0 && actual <= safe;

      const matchesStatus =
        filterStatus === 'ALL' ||
        (filterStatus === 'OUT' && isOut) ||
        (filterStatus === 'LOW' && isLow) ||
        (filterStatus === 'SAFE' && !isOut && !isLow);

      const matchesUnit = filterUnit === 'ALL' || ing.usage_unit === filterUnit;
      const matchesStation = filterStation === 'ALL' || (ing.station || 'UNASSIGNED') === filterStation;

      return matchesLifecycle && matchesSearch && matchesStatus && matchesUnit && matchesStation;
    });
  }, [ingredients, searchQuery, filterStatus, filterUnit, filterStation, lifecycleFilter]);

  const filteredOpnameIngredients = useMemo(() => {
    const q = opnameSearch.toLowerCase().trim();
    return ingredients.filter((ing) => {
      if (ing.is_active === false) return false;
      const actual = Number(ing.stock_actual);
      const safe = Number(ing.safe_stock);
      const isCritical = actual <= safe;
      const matchesSearch = !q || ing.name.toLowerCase().includes(q) || ing.code.toLowerCase().includes(q);
      const matchesStatus = opnameStatusFilter === 'ALL' || (opnameStatusFilter === 'CRITICAL' ? isCritical : !isCritical);
      const matchesStation = opnameStationFilter === 'ALL' || (ing.station || 'UNASSIGNED') === opnameStationFilter;
      return matchesSearch && matchesStatus && matchesStation;
    });
  }, [ingredients, opnameSearch, opnameStatusFilter, opnameStationFilter]);

  // Selected wastage item info
  const selectedWasteIng = useMemo(() => {
    return ingredients.find((i) => i.id === wasteIngredientId);
  }, [ingredients, wasteIngredientId]);

  return (
    <div className="inventory-view" style={{ display: 'flex', flexDirection: 'column', gap: '20px', paddingBottom: '80px' }}>
      <style jsx>{`
        .inventory-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: 14px; }
        .inventory-filter-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
        .inventory-filter-controls, .inventory-action-buttons { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
        .inventory-status-tabs { display: inline-flex; max-width: 100%; overflow-x: auto; }
        .inventory-search { flex: 1 1 180px; min-width: 150px; }
        .inventory-table-scroll { overflow-x: auto; }
        .inventory-table { min-width: 1040px; }
        .inventory-opname-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
        .inventory-opname-search { width: 240px; max-width: 100%; }
        @media (max-width: 720px) {
          .inventory-view { gap: 12px !important; padding-bottom: 24px !important; }
          .inventory-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
          .inventory-kpis > div { padding: 11px 12px !important; min-width: 0; }
          .inventory-kpis > div > div { font-size: 18px !important; }
          .inventory-filter-bar { padding: 10px !important; align-items: stretch; }
          .inventory-filter-controls, .inventory-action-buttons { width: 100%; }
          .inventory-filter-controls > div { flex: 1 1 140px; width: auto !important; min-width: 0; }
          .inventory-status-tabs { width: 100%; }
          .inventory-status-tabs button { flex: 0 0 auto; }
          .inventory-search { flex-basis: 100%; }
          .inventory-action-buttons { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
          .inventory-action-buttons button { justify-content: center; width: 100%; }
          .inventory-action-buttons button:last-child { grid-column: 1 / -1; }
          .inventory-table-scroll { overflow: visible; }
          .inventory-table { min-width: 0 !important; display: block; white-space: normal !important; }
          .inventory-table thead { display: none; }
          .inventory-table tbody, .inventory-table tr, .inventory-table td { display: block; width: 100%; }
          .inventory-table tr { padding: 12px; border: 1px solid #e7e8e3; border-radius: 10px; margin: 8px; background: #fff; height: auto !important; }
          .inventory-table td { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 5px 0 !important; border: 0; white-space: normal; text-align: right; }
          .inventory-table td::before { content: attr(data-label); color: #64746b; font-size: 10.5px; font-weight: 700; text-align: left; flex: 0 0 42%; }
          .inventory-table td:first-child { padding-top: 0 !important; }
          .inventory-table td:last-child { padding-bottom: 0 !important; }
          .inventory-opname-toolbar { align-items: stretch; }
          .inventory-opname-search { width: 100%; }
          .inventory-opname-filters { display: grid !important; grid-template-columns: 1fr 1fr; width: 100%; }
          .inventory-opname-filters > div { width: auto !important; }
          .inventory-opname-table-scroll { overflow-x: auto; }
        }
      `}</style>
      {/* Toast Alert Banner */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            top: '20px',
            right: '24px',
            zIndex: 99999,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '12px 18px',
            borderRadius: '10px',
            background: toastMessage.type === 'success' ? '#15803d' : '#b91c1c',
            color: '#ffffff',
            boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
            fontSize: '13px',
            fontWeight: 600,
          }}
        >
          {toastMessage.type === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          <span>{toastMessage.text}</span>
          <button
            onClick={() => setToastMessage(null)}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#ffffff',
              cursor: 'pointer',
              padding: 0,
              marginLeft: '6px',
            }}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* 4 KPI Ringkasan Metrik Riil */}
      <div
        className="inventory-kpis"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))',
          gap: '14px',
        }}
      >
        <div
          style={{
            background: '#ffffff',
            padding: '14px 16px',
            borderRadius: '12px',
            border: '1px solid #e7e8e3',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>Total Bahan Baku</span>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#1c2826' }}>
            {metrics.totalIngredients} <span style={{ fontSize: '13px', fontWeight: 500, color: '#64746b' }}>Bahan</span>
          </div>
          <div style={{ fontSize: '11px', color: '#8b968f' }}>
            {metrics.gramCount} gram • {metrics.mlCount} ml • {metrics.pcsCount} pcs
          </div>
        </div>

        <div
          style={{
            background: '#ffffff',
            padding: '14px 16px',
            borderRadius: '12px',
            border: '1px solid #e7e8e3',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>Perlu Restok</span>
          <div
            style={{
              fontSize: '22px',
              fontWeight: 800,
              color: metrics.criticalCount > 0 ? '#b91c1c' : '#15803d',
            }}
          >
            {metrics.criticalCount}{' '}
            <span style={{ fontSize: '13px', fontWeight: 500, color: '#64746b' }}>
              {metrics.criticalCount > 0 ? 'Kritis' : 'Aman'}
            </span>
          </div>
          <div style={{ fontSize: '11px', color: '#8b968f' }}>
            {metrics.outOfStock} Habis • {metrics.lowStock} Menipis
          </div>
        </div>

        <div
          style={{
            background: '#ffffff',
            padding: '14px 16px',
            borderRadius: '12px',
            border: '1px solid #e7e8e3',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>Total Nilai Aset</span>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#1c2826' }}>
            Rp {Math.round(metrics.totalValue).toLocaleString('id-ID')}
          </div>
          <div style={{ fontSize: '11px', color: '#8b968f' }}>
            Saldo fisik × HPP
          </div>
        </div>

        <div
          style={{
            background: '#ffffff',
            padding: '14px 16px',
            borderRadius: '12px',
            border: '1px solid #e7e8e3',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>Status Stok</span>
          <div
            style={{
              fontSize: '22px',
              fontWeight: 800,
              color: metrics.safePercentage >= 80 ? '#15803d' : '#b45309',
            }}
          >
            {metrics.safePercentage}%{' '}
            <span style={{ fontSize: '13px', fontWeight: 500, color: '#64746b' }}>Aman</span>
          </div>
          <div style={{ fontSize: '11px', color: '#8b968f' }}>
            {metrics.safeCount} dari {metrics.totalIngredients} bahan aman
          </div>
        </div>
      </div>

      {/* Filter & Action Bar */}
      <div
        className="inventory-filter-bar"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          background: '#ffffff',
          padding: '10px 16px',
          borderRadius: '12px',
          border: '1px solid #e7e8e3',
        }}
      >
        {/* Left Side: Filter Status & Search */}
        <div className="inventory-filter-controls" style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <div
            className="inventory-status-tabs"
            style={{
              display: 'inline-flex',
              background: '#f4f5f1',
              borderRadius: '8px',
              padding: '2px',
              gap: '2px',
            }}
          >
            <button
              type="button"
              onClick={() => setLifecycleFilter('ACTIVE')}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: 'none',
                background: lifecycleFilter === 'ACTIVE' ? '#57695b' : 'transparent',
                color: lifecycleFilter === 'ACTIVE' ? '#ffffff' : '#64746b',
                fontSize: '11.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Aktif ({ingredients.filter((ing) => ing.is_active !== false).length})
            </button>
            <button
              type="button"
              onClick={() => setLifecycleFilter('INACTIVE')}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: 'none',
                background: lifecycleFilter === 'INACTIVE' ? '#b45309' : 'transparent',
                color: lifecycleFilter === 'INACTIVE' ? '#ffffff' : '#64746b',
                fontSize: '11.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Nonaktif ({ingredients.filter((ing) => ing.is_active === false).length})
            </button>
          </div>

          <div
            className="inventory-status-tabs"
            style={{
              display: 'inline-flex',
              background: '#f4f5f1',
              borderRadius: '8px',
              padding: '2px',
              gap: '2px',
            }}
          >
            <button
              type="button"
              onClick={() => setFilterStatus('ALL')}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: 'none',
                background: filterStatus === 'ALL' ? '#57695b' : 'transparent',
                color: filterStatus === 'ALL' ? '#ffffff' : '#64746b',
                fontSize: '11.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Semua ({metrics.totalIngredients})
            </button>
            <button
              onClick={() => setFilterStatus('OUT')}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: 'none',
                background: filterStatus === 'OUT' ? '#b91c1c' : 'transparent',
                color: filterStatus === 'OUT' ? '#ffffff' : '#64746b',
                fontSize: '11.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Habis ({ingredients.filter((ing) => Number(ing.stock_actual) === 0).length})
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus('LOW')}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: 'none',
                background: filterStatus === 'LOW' ? '#d97706' : 'transparent',
                color: filterStatus === 'LOW' ? '#ffffff' : '#64746b',
                fontSize: '11.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Menipis ({ingredients.filter((ing) => Number(ing.stock_actual) > 0 && Number(ing.stock_actual) <= Number(ing.safe_stock)).length})
            </button>
            <button
              onClick={() => setFilterStatus('SAFE')}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: 'none',
                background: filterStatus === 'SAFE' ? '#15803d' : 'transparent',
                color: filterStatus === 'SAFE' ? '#ffffff' : '#64746b',
                fontSize: '11.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Aman ({metrics.safeCount})
            </button>
          </div>

          <div style={{ width: '140px' }}>
            <Select value={filterUnit} onValueChange={setFilterUnit}>
              <SelectTrigger style={{ height: '30px', background: '#ffffff', fontSize: '11.5px' }}>
                <SelectValue placeholder="Satuan" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Semua Satuan</SelectItem>
                <SelectItem value="gram">gram</SelectItem>
                <SelectItem value="ml">ml</SelectItem>
                <SelectItem value="pcs">pcs</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div style={{ width: '145px' }}>
            <Select value={filterStation} onValueChange={(value) => setFilterStation(value as typeof filterStation)}>
              <SelectTrigger style={{ height: '30px', background: '#ffffff', fontSize: '11.5px' }}>
                <SelectValue placeholder="Bagian" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Semua Bagian</SelectItem>
                <SelectItem value="BAR">Bar</SelectItem>
                <SelectItem value="KITCHEN">Dapur</SelectItem>
                <SelectItem value="SHARED">Bersama</SelectItem>
                <SelectItem value="UNASSIGNED">Belum diatur</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div
            className="inventory-search"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              background: '#f7f7f5',
              padding: '0 10px',
              borderRadius: '8px',
              border: '1px solid #e2e4dc',
              flex: '1 1 180px',
              minWidth: '150px',
              height: '30px',
            }}
          >
            <Search size={13} color="#64746b" />
            <input
              type="text"
              placeholder="Cari"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                border: 'none',
                background: 'transparent',
                outline: 'none',
                fontSize: '11.5px',
                color: '#1c2826',
                width: '100%',
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                style={{ background: 'transparent', border: 'none', color: '#9ca3af', cursor: 'pointer', padding: 0 }}
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        {/* Right Side: Action Buttons */}
        <div className="inventory-action-buttons" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            onClick={openOpnameModal}
            style={{
              padding: '6px 12px',
              background: '#f2f4ef',
              color: '#57695b',
              border: '1px solid #dcdfd5',
              borderRadius: '8px',
              fontWeight: 600,
              fontSize: '12px',
              cursor: 'pointer',
            }}
          >
            Opname
          </button>

          <button
            onClick={() => openWastageModal()}
            style={{
              padding: '6px 12px',
              background: '#fff1f0',
              color: '#cf1322',
              border: '1px solid #ffa39e',
              borderRadius: '8px',
              fontWeight: 600,
              fontSize: '12px',
              cursor: 'pointer',
            }}
          >
            Limbah
          </button>

          <button
            onClick={openAddModal}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              padding: '6px 14px',
              background: '#57695b',
              color: '#ffffff',
              border: 'none',
              borderRadius: '8px',
              fontWeight: 600,
              fontSize: '12px',
              cursor: 'pointer',
            }}
          >
            <Plus size={14} />
            Tambah Bahan
          </button>
        </div>
      </div>

      {/* Table: Bahan Baku */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: '14px',
          border: '1px solid #e7e8e3',
          overflow: 'hidden',
        }}
      >
        <div className="inventory-table-scroll" style={{ overflowX: 'auto' }}>
          <table
            className="inventory-table"
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              textAlign: 'left',
              fontSize: '12px',
              whiteSpace: 'nowrap',
            }}
          >
            <thead>
              <tr style={{ background: '#fbfbf9', borderBottom: '1px solid #e7e8e3', color: '#71717a' }}>
                <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Kode</th>
                <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Nama Bahan Baku</th>
                <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Bagian</th>
                <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Satuan & Konversi</th>
                <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Stok Aktual</th>
                <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Batas Aman</th>
                <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>HPP / Satuan</th>
                <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Total Nilai</th>
                <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Status</th>
                <th style={{ padding: '9px 14px', fontWeight: 600, fontSize: '11.5px', textAlign: 'right' }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={10} style={{ padding: '36px', textAlign: 'center', color: '#64746b' }}>
                    Memuat data inventaris...
                  </td>
                </tr>
              ) : filteredIngredients.length === 0 ? (
                <tr>
                  <td colSpan={10} style={{ padding: '36px', textAlign: 'center', color: '#8b968f' }}>
                    Tidak ada bahan baku yang sesuai.
                  </td>
                </tr>
              ) : (
                filteredIngredients.map((ing) => {
                  const actual = Number(ing.stock_actual);
                  const safe = Number(ing.safe_stock);
                  const cost = Number(ing.unit_cost);
                  const totalAssetVal = actual * cost;
                  const isOut = actual <= 0;
                  const isLow = !isOut && actual <= safe;

                  return (
                    <tr
                      key={ing.id}
                      style={{
                        borderBottom: '1px solid #f0f0eb',
                        height: '42px',
                      }}
                    >
                      <td data-label="Kode" style={{ padding: '8px 12px', verticalAlign: 'middle' }}>
                        <span
                          style={{
                            fontFamily: 'monospace',
                            fontWeight: 700,
                            color: '#1c2826',
                            fontSize: '11.5px',
                            background: '#f2f4ef',
                            padding: '2px 5px',
                            borderRadius: '4px',
                          }}
                        >
                          {ing.code}
                        </span>
                      </td>

                      <td data-label="Nama bahan" style={{ padding: '8px 12px', verticalAlign: 'middle', fontWeight: 700, color: '#1c2826' }}>
                        {ing.name}
                      </td>

                      <td data-label="Bagian" style={{ padding: '8px 12px', verticalAlign: 'middle' }}>
                        <span style={{ display: 'inline-block', padding: '3px 8px', borderRadius: '999px', background: ing.station === 'KITCHEN' ? '#fff3df' : ing.station === 'SHARED' ? '#edf2ff' : ing.station === 'BAR' ? '#eaf5ed' : '#f1f2ef', color: ing.station === 'KITCHEN' ? '#9a5b00' : ing.station === 'SHARED' ? '#3e5792' : ing.station === 'BAR' ? '#27633b' : '#68736b', fontSize: '10.5px', fontWeight: 700 }}>
                          {ing.station === 'KITCHEN' ? 'Dapur' : ing.station === 'SHARED' ? 'Bersama' : ing.station === 'BAR' ? 'Bar' : 'Belum diatur'}
                        </span>
                      </td>

                      <td data-label="Satuan & konversi" style={{ padding: '8px 12px', verticalAlign: 'middle', color: '#4b5563' }}>
                        <span>{ing.usage_unit}</span>
                        <span style={{ fontSize: '10.5px', color: '#8b968f', marginLeft: '6px' }}>
                          (1 {ing.purchase_unit} = {Number(ing.conversion_rate).toLocaleString('id-ID')} {ing.usage_unit})
                        </span>
                      </td>

                      <td data-label="Stok aktual"
                        style={{
                          padding: '8px 12px',
                          verticalAlign: 'middle',
                          fontWeight: 800,
                          color: isOut ? '#b91c1c' : isLow ? '#b45309' : '#15803d',
                        }}
                      >
                        {actual.toLocaleString('id-ID')} {ing.usage_unit}
                      </td>

                      <td data-label="Batas aman" style={{ padding: '8px 12px', verticalAlign: 'middle', color: '#6b7280' }}>
                        {safe.toLocaleString('id-ID')} {ing.usage_unit}
                      </td>

                      <td data-label="HPP / satuan" style={{ padding: '8px 12px', verticalAlign: 'middle', fontWeight: 600, color: '#1c2826' }}>
                        Rp {cost.toLocaleString('id-ID')} / {ing.usage_unit}
                      </td>

                      <td data-label="Total nilai" style={{ padding: '8px 12px', verticalAlign: 'middle', fontWeight: 700, color: '#1c2826' }}>
                        Rp {Math.round(totalAssetVal).toLocaleString('id-ID')}
                      </td>

                      <td data-label="Status" style={{ padding: '8px 12px', verticalAlign: 'middle' }}>
                        {ing.is_active === false ? (
                          <span
                            style={{
                              padding: '2px 6px',
                              borderRadius: '5px',
                              background: '#f3f4f6',
                              color: '#6b7280',
                              fontWeight: 700,
                              fontSize: '10.5px',
                            }}
                          >
                            Nonaktif
                          </span>
                        ) : isOut ? (
                          <span
                            style={{
                              padding: '2px 6px',
                              borderRadius: '5px',
                              background: '#fee2e2',
                              color: '#b91c1c',
                              fontWeight: 700,
                              fontSize: '10.5px',
                            }}
                          >
                            Habis
                          </span>
                        ) : isLow ? (
                          <span
                            style={{
                              padding: '2px 6px',
                              borderRadius: '5px',
                              background: '#fef3c7',
                              color: '#b45309',
                              fontWeight: 700,
                              fontSize: '10.5px',
                            }}
                          >
                            Menipis
                          </span>
                        ) : (
                          <span
                            style={{
                              padding: '2px 6px',
                              borderRadius: '5px',
                              background: '#dcfce7',
                              color: '#15803d',
                              fontWeight: 700,
                              fontSize: '10.5px',
                            }}
                          >
                            Aman
                          </span>
                        )}
                      </td>

                      <td data-label="Aksi" style={{ padding: '8px 14px', verticalAlign: 'middle', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                          <button
                            type="button"
                            onClick={() => void openIngredientUsage(ing)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '4px 7px',
                              background: '#eff6ff',
                              color: '#1d4ed8',
                              border: '1px solid #bfdbfe',
                              borderRadius: '5px',
                              fontSize: '11px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                            title={`Lihat menu yang memakai ${ing.name}`}
                            aria-label={`Lihat menu yang memakai ${ing.name}`}
                          >
                            <BookOpen size={12} />
                            Menu
                          </button>
                          <button
                            type="button"
                            onClick={() => openWastageModal(ing.id)}
                            disabled={ing.is_active === false}
                            style={{
                              padding: '3px 8px',
                              background: ing.is_active === false ? '#f3f4f6' : '#fff1f0',
                              color: ing.is_active === false ? '#9ca3af' : '#cf1322',
                              border: '1px solid #ffa39e',
                              borderRadius: '5px',
                              fontSize: '11px',
                              fontWeight: 600,
                              cursor: ing.is_active === false ? 'not-allowed' : 'pointer',
                            }}
                            title="Catat limbah"
                          >
                            Limbah
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleIngredientActive(ing)}
                            style={{
                              padding: '4px 7px',
                              background: ing.is_active === false ? '#ecfdf5' : '#fffbeb',
                              color: ing.is_active === false ? '#15803d' : '#b45309',
                              border: `1px solid ${ing.is_active === false ? '#bbf7d0' : '#fde68a'}`,
                              borderRadius: '5px',
                              cursor: 'pointer',
                            }}
                            title={ing.is_active === false ? 'Aktifkan bahan' : 'Nonaktifkan bahan'}
                            aria-label={ing.is_active === false ? `Aktifkan ${ing.name}` : `Nonaktifkan ${ing.name}`}
                          >
                            <Power size={12} />
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditModal(ing)}
                            style={{
                              padding: '4px 7px',
                              background: '#f7f7f5',
                              color: '#4b5563',
                              border: '1px solid #e2e4dc',
                              borderRadius: '5px',
                              cursor: 'pointer',
                            }}
                            title="Edit bahan"
                          >
                            <Pencil size={12} />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setDeleteIngTarget(ing);
                              setDeleteError('');
                            }}
                            style={{
                              padding: '4px 7px',
                              background: '#fff5f5',
                              color: '#dc2626',
                              border: '1px solid #fed7d7',
                              borderRadius: '5px',
                              cursor: 'pointer',
                            }}
                            title="Hapus bahan"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {usageIngredient && (
        <div
          role="presentation"
          onClick={(event) => { if (event.target === event.currentTarget && !isLoadingUsage) setUsageIngredient(null); }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10000,
            background: 'rgba(17, 24, 22, 0.48)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="ingredient-usage-title"
            style={{ width: '100%', maxWidth: 620, maxHeight: '85vh', overflow: 'hidden', display: 'flex', flexDirection: 'column', background: '#fff', borderRadius: 14, border: '1px solid #e7e8e3', boxShadow: '0 20px 50px rgba(0,0,0,.2)' }}
          >
            <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '16px 18px', borderBottom: '1px solid #edf0eb' }}>
              <div>
                <h2 id="ingredient-usage-title" style={{ margin: 0, fontSize: 17, color: '#1c2826' }}>Pemakaian Bahan di Menu</h2>
                <div style={{ marginTop: 4, fontSize: 12, color: '#64746b' }}>{usageIngredient.name} · {usageIngredient.code || 'Tanpa kode'}</div>
              </div>
              <button type="button" onClick={() => setUsageIngredient(null)} aria-label="Tutup detail pemakaian" style={{ display: 'grid', placeItems: 'center', width: 32, height: 32, border: '1px solid #e5e7eb', borderRadius: 8, background: '#fff', color: '#64746b', cursor: 'pointer' }}>
                <X size={16} />
              </button>
            </header>
            <div style={{ padding: 18, overflowY: 'auto' }}>
              {!isLoadingUsage && !usageError && ingredientUsages.length > 0 && (
                <div style={{ marginBottom: 12, padding: '10px 12px', borderRadius: 9, background: '#f3f6f3', color: '#334437', fontSize: 12 }}>
                  Dipakai di <b>{new Set(ingredientUsages.map((usage) => usage.product_id)).size} menu</b> dalam <b>{ingredientUsages.length} resep</b>.
                </div>
              )}
              {isLoadingUsage ? (
                <div style={{ padding: 28, textAlign: 'center', color: '#64746b', fontSize: 13 }}>Memuat daftar menu...</div>
              ) : usageError ? (
                <div role="alert" style={{ padding: 12, borderRadius: 8, background: '#fef2f2', color: '#b91c1c', fontSize: 13 }}>{usageError}</div>
              ) : ingredientUsages.length === 0 ? (
                <div style={{ padding: 28, textAlign: 'center', border: '1px dashed #d7ded8', borderRadius: 10, color: '#64746b', fontSize: 13 }}>
                  Bahan ini belum tercatat di resep menu mana pun.
                </div>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {ingredientUsages.map((usage, index) => (
                    <div key={`${usage.product_id}-${usage.variant_id || 'base'}-${index}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '11px 12px', border: '1px solid #e7e8e3', borderRadius: 9 }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap', color: '#1c2826', fontWeight: 700, fontSize: 13 }}>
                          <span>{usage.product_name}</span>
                          {!usage.product_is_active && <span style={{ padding: '2px 6px', borderRadius: 5, background: '#f3f4f6', color: '#6b7280', fontSize: 10 }}>Menu nonaktif</span>}
                        </div>
                        <div style={{ marginTop: 4, color: '#64746b', fontSize: 11.5 }}>
                          {usage.variant_name ? `Varian: ${usage.variant_name}` : 'Resep dasar'}
                          {usage.variant_id && usage.variant_is_active === false ? ' · Varian nonaktif' : ''}
                          {usage.is_packaging_only ? ' · Kemasan' : ''}
                        </div>
                        {!usage.variant_name && <div style={{ marginTop: 3, color: '#89938b', fontSize: 10.5 }}>Dipakai sebagai resep default pada menu tanpa resep varian khusus.</div>}
                      </div>
                      <div style={{ flexShrink: 0, textAlign: 'right', color: '#1b4332' }}>
                        <b style={{ display: 'block', fontSize: 14 }}>{Number(usage.quantity).toLocaleString('id-ID')} {usageIngredient.usage_unit}</b>
                        <span style={{ fontSize: 10.5, color: '#64746b' }}>per porsi</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* MODAL: TAMBAH / EDIT BAHAN BAKU (SUPER SIMPLE & MINIMALIS) */}
      {isIngModalOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSubmittingIng) triggerNudge('ing');
          }}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 22, 0.42)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px',
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '12px',
              border: '1px solid #e7e8e3',
              maxWidth: '500px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 16px 36px rgba(0, 0, 0, 0.14)',
            }}
          >
            {/* Header */}
            <div
              className="inventory-opname-toolbar"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 18px',
                borderBottom: '1px solid #f0f0eb',
              }}
            >
              <h3 style={{ fontSize: '14.5px', fontWeight: 700, color: '#1c2826', margin: 0 }}>
                {editingIng ? 'Edit Bahan Baku' : 'Tambah Bahan Baku'}
              </h3>
              <button
                type="button"
                className={isNudged('ing') ? 'close-attention-ring' : undefined}
                disabled={isSubmittingIng}
                onClick={() => setIsIngModalOpen(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#71717a',
                  cursor: 'pointer',
                  width: '28px',
                  height: '28px',
                  borderRadius: '6px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <X size={16} />
              </button>
            </div>

            <form
              onSubmit={handleSaveIngredient}
              style={{
                padding: '16px 18px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              {ingError && (
                <div
                  style={{
                    padding: '8px 12px',
                    borderRadius: '8px',
                    background: '#fef2f2',
                    border: '1px solid #fecaca',
                    color: '#b91c1c',
                    fontSize: '12px',
                  }}
                >
                  {ingError}
                </div>
              )}

              {/* Baris 1: Kode & Nama */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                    Kode SKU
                  </label>
                  <input
                    type="text"
                    required
                    value={ingCode}
                    onChange={(e) => setIngCode(e.target.value.toUpperCase())}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid #d1d5db',
                      fontSize: '12.5px',
                      fontFamily: 'monospace',
                      fontWeight: 700,
                      outline: 'none',
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                    Nama Bahan Baku <span style={{ color: '#b91c1c' }}>*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Nama"
                    value={ingName}
                    onChange={(e) => setIngName(e.target.value)}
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
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>Kelompok Bahan</label>
                <Select value={ingStation} onValueChange={(value) => setIngStation(value as typeof ingStation)}>
                  <SelectTrigger style={{ width: '100%', height: '36px', background: '#ffffff', borderRadius: '8px', border: '1px solid #d1d5db' }}>
                    <SelectValue placeholder="Pilih bagian" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BAR">Bar</SelectItem>
                    <SelectItem value="KITCHEN">Dapur</SelectItem>
                    <SelectItem value="SHARED">Dipakai bersama</SelectItem>
                    <SelectItem value="UNASSIGNED">Belum diatur</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Baris 2: Satuan Pakai, Satuan Beli & Rasio */}
              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1.2fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                    Satuan Pakai (POS)
                  </label>
                  <Select value={ingUsageUnit} onValueChange={(val) => handleUsageUnitChange(val as any)}>
                    <SelectTrigger style={{ width: '100%', height: '36px', background: '#ffffff', borderRadius: '8px', border: '1px solid #d1d5db' }}>
                      <SelectValue placeholder="Satuan" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="gram">gram (gr)</SelectItem>
                      <SelectItem value="ml">mililiter (ml)</SelectItem>
                      <SelectItem value="pcs">pieces (pcs)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                    Satuan Beli
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Satuan"
                    value={ingPurchaseUnit}
                    onChange={(e) => setIngPurchaseUnit(e.target.value)}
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
                    Isi per {ingPurchaseUnit || 'Beli'}
                  </label>
                  <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <NumberInput
                      allowDecimal
                      required
                      value={ingConversionRate}
                      onChange={(e) => handleConversionRateChange(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        paddingRight: '45px',
                        borderRadius: '8px',
                        border: '1px solid #d1d5db',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        outline: 'none',
                      }}
                    />
                    <span style={{ position: 'absolute', right: '8px', fontSize: '11px', color: '#6b7280', fontWeight: 600 }}>
                      {ingUsageUnit}
                    </span>
                  </div>
                  <span style={{ display: 'block', fontSize: '10.5px', color: '#6b7280', marginTop: '3px' }}>
                    1 {ingPurchaseUnit || 'satuan beli'} = {formatThousand(ingConversionRate, true) || 1} {ingUsageUnit} (konversi resep & stok)
                  </span>
                </div>
              </div>

              {/* Baris 3: Harga Beli & HPP Otomatis */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                    Harga Beli per {ingPurchaseUnit || 'Satuan'} (Rp)
                  </label>
                  <NumberInput
                    placeholder="Harga"
                    value={ingPurchasePrice}
                    onChange={(e) => handlePurchasePriceChange(e.target.value)}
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
                    Biaya HPP per {ingUsageUnit} (Rp)
                  </label>
                  <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <NumberInput
                      allowDecimal
                      required
                      value={ingUnitCost}
                      onChange={(e) => handleUnitCostChange(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        paddingRight: '60px',
                        borderRadius: '8px',
                        border: '1px solid #57695b',
                        background: '#fcfdfb',
                        fontSize: '12.5px',
                        fontWeight: 700,
                        color: '#1c2826',
                        outline: 'none',
                      }}
                    />
                    <span style={{ position: 'absolute', right: '8px', fontSize: '10px', color: '#15803d', fontWeight: 700 }}>
                      Otomatis
                    </span>
                  </div>
                </div>
              </div>

              {/* Baris 4: Batas Aman & Stok Awal */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                    Batas Stok Aman ({ingUsageUnit})
                  </label>
                  <NumberInput
                    allowDecimal
                    required
                    placeholder="500"
                    value={ingSafeStock}
                    onChange={(e) => setIngSafeStock(e.target.value)}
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
                    {editingIng ? 'Stok Fisik Gudang' : 'Stok Awal'} ({ingUsageUnit})
                  </label>
                  <NumberInput
                    allowDecimal
                    required
                    placeholder="0"
                    value={ingStockActual}
                    onChange={(e) => setIngStockActual(e.target.value)}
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

              {/* Rangkuman 1 Baris Minimalis */}
              <div
                style={{
                  background: '#f4f6f2',
                  padding: '7px 12px',
                  borderRadius: '7px',
                  border: '1px solid #e2e6de',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '11.5px',
                  color: '#47564a',
                }}
              >
                <span>
                  1 {ingPurchaseUnit} = {Number(ingConversionRate).toLocaleString('id-ID')} {ingUsageUnit}
                </span>
                <strong>
                  HPP: Rp {Math.round(parseCleanNumber(ingUnitCost)).toLocaleString('id-ID')} / {ingUsageUnit}
                </strong>
              </div>

              {/* Tombol Aksi */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                <button
                  type="button"
                  onClick={() => setIsIngModalOpen(false)}
                  style={{
                    padding: '7px 14px',
                    background: '#f0f0eb',
                    border: '1px solid #dcdfd5',
                    borderRadius: '8px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    color: '#4b5563',
                    cursor: 'pointer',
                  }}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingIng}
                  style={{
                    padding: '7px 18px',
                    background: '#57695b',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '8px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {isSubmittingIng ? 'Menyimpan...' : editingIng ? 'Perbarui Bahan' : 'Simpan Bahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: STOK OPNAME FISIK (MINIMALIS) */}
      {isOpnameModalOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSubmittingOpname) triggerNudge('opname');
          }}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 22, 0.42)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px',
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '12px',
              border: '1px solid #e7e8e3',
              maxWidth: '760px',
              width: '100%',
              maxHeight: '88vh',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 16px 36px rgba(0, 0, 0, 0.14)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 18px',
                borderBottom: '1px solid #f0f0eb',
              }}
            >
              <h3 style={{ fontSize: '14.5px', fontWeight: 700, color: '#1c2826', margin: 0 }}>
                Stok Opname
              </h3>
              <button
                type="button"
                className={isNudged('opname') ? 'close-attention-ring' : undefined}
                disabled={isSubmittingOpname}
                onClick={() => setIsOpnameModalOpen(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#71717a',
                  cursor: 'pointer',
                  width: '28px',
                  height: '28px',
                  borderRadius: '6px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <X size={16} />
              </button>
            </div>

            <div
              style={{
                padding: '10px 20px',
                background: '#fbfbf9',
                borderBottom: '1px solid #e7e8e3',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: '#ffffff',
                  padding: '0 10px',
                  borderRadius: '7px',
                  border: '1px solid #e2e4dc',
                  width: '240px',
                  height: '30px',
                }}
              >
                <Search size={13} color="#64746b" />
                <input
                  type="text"
                  placeholder="Cari"
                  value={opnameSearch}
                  onChange={(e) => setOpnameSearch(e.target.value)}
                  style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: '11.5px', width: '100%' }}
                />
              </div>
              <div className="inventory-opname-filters" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <div style={{ width: '140px' }}>
                  <Select value={opnameStationFilter} onValueChange={(value) => setOpnameStationFilter(value as typeof opnameStationFilter)}>
                    <SelectTrigger style={{ height: '30px', background: '#ffffff', fontSize: '11.5px' }}>
                      <SelectValue placeholder="Bagian" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">Semua Bagian</SelectItem>
                      <SelectItem value="BAR">Bar</SelectItem>
                      <SelectItem value="KITCHEN">Dapur</SelectItem>
                      <SelectItem value="SHARED">Bersama</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div style={{ width: '145px' }}>
                  <Select value={opnameStatusFilter} onValueChange={(value) => setOpnameStatusFilter(value as typeof opnameStatusFilter)}>
                    <SelectTrigger style={{ height: '30px', background: '#ffffff', fontSize: '11.5px' }}>
                      <SelectValue placeholder="Status stok" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">Semua Status</SelectItem>
                      <SelectItem value="CRITICAL">Perlu diisi</SelectItem>
                      <SelectItem value="SAFE">Stok aman</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <span style={{ fontSize: '11.5px', color: '#64746b', whiteSpace: 'nowrap' }}>{filteredOpnameIngredients.length} bahan</span>
              </div>
            </div>

            <div className="inventory-opname-table-scroll" style={{ padding: '16px 20px', overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', whiteSpace: 'nowrap' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #e7e8e3', color: '#64746b' }}>
                    <th style={{ textAlign: 'left', padding: '8px', fontSize: '11.5px', fontWeight: 600 }}>Bahan</th>
                    <th style={{ textAlign: 'right', padding: '8px', fontSize: '11.5px', fontWeight: 600 }}>Stok Sistem</th>
                    <th style={{ textAlign: 'center', padding: '8px', width: '130px', fontSize: '11.5px', fontWeight: 600 }}>Hitung Fisik</th>
                    <th style={{ textAlign: 'right', padding: '8px', fontSize: '11.5px', fontWeight: 600 }}>Selisih</th>
                    <th style={{ textAlign: 'left', padding: '8px', fontSize: '11.5px', fontWeight: 600 }}>Catatan</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOpnameIngredients.map((ing) => {
                      const sysVal = Number(ing.stock_actual);
                      const countVal = parseCleanNumber(opnameCounts[ing.id] ?? sysVal);
                      const diff = countVal - sysVal;

                      return (
                        <tr key={ing.id} style={{ borderBottom: '1px solid #f0f0eb' }}>
                          <td style={{ padding: '8px', fontWeight: 600, color: '#1c2826' }}>
                            {ing.name}{' '}
                            <span style={{ fontSize: '10.5px', color: '#8b968f' }}>({ing.usage_unit})</span>
                          </td>
                          <td style={{ textAlign: 'right', padding: '8px', color: '#64746b' }}>
                            {sysVal.toLocaleString('id-ID')}
                          </td>
                          <td style={{ textAlign: 'center', padding: '8px' }}>
                            <NumberInput
                              allowDecimal
                              value={opnameCounts[ing.id] ?? cleanNumStr(sysVal, '0')}
                              onChange={(e) => setOpnameCounts({ ...opnameCounts, [ing.id]: e.target.value })}
                              style={{
                                width: '100%',
                                padding: '5px 8px',
                                borderRadius: '6px',
                                border: '1px solid #ccd1c4',
                                textAlign: 'center',
                                fontWeight: 700,
                                fontSize: '12.5px',
                                outline: 'none',
                              }}
                            />
                          </td>
                          <td
                            style={{
                              textAlign: 'right',
                              padding: '8px',
                              fontWeight: 700,
                              color: diff === 0 ? '#15803d' : diff > 0 ? '#0284c7' : '#b91c1c',
                            }}
                          >
                            {diff === 0 ? '0' : diff > 0 ? `+${diff.toLocaleString('id-ID')}` : diff.toLocaleString('id-ID')}
                          </td>
                          <td style={{ padding: '8px' }}>
                            <input
                              type="text"
                              placeholder="Alasan"
                              value={opnameNotes[ing.id] ?? ''}
                              onChange={(e) => setOpnameNotes({ ...opnameNotes, [ing.id]: e.target.value })}
                              style={{
                                width: '100%',
                                padding: '5px 8px',
                                borderRadius: '6px',
                                border: '1px solid #e2e4dc',
                                fontSize: '11.5px',
                                outline: 'none',
                              }}
                            />
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
                gap: '8px',
                padding: '12px 20px',
                borderTop: '1px solid #e7e8e3',
                background: '#fbfbf9',
              }}
            >
              <button
                type="button"
                className={isNudged('opname') ? 'close-attention-ring' : undefined}
                disabled={isSubmittingOpname}
                onClick={() => setIsOpnameModalOpen(false)}
                style={{
                  padding: '7px 14px',
                  background: '#f0f0eb',
                  border: '1px solid #dcdfd5',
                  borderRadius: '8px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  color: '#4b5563',
                  cursor: 'pointer',
                }}
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSubmitOpname}
                disabled={isSubmittingOpname}
                style={{
                  padding: '7px 18px',
                  background: '#57695b',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '8px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {isSubmittingOpname ? 'Menyimpan...' : 'Terapkan Hasil Opname'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PENCATATAN LIMBAH (MINIMALIS) */}
      {isWastageModalOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSubmittingWastage) triggerNudge('wastage');
          }}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 22, 0.42)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px',
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '12px',
              border: '1px solid #e7e8e3',
              maxWidth: '420px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 16px 36px rgba(0, 0, 0, 0.14)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 18px',
                borderBottom: '1px solid #f0f0eb',
              }}
            >
              <h3 style={{ fontSize: '14.5px', fontWeight: 700, color: '#1c2826', margin: 0 }}>
                Catat Limbah Bahan
              </h3>
              <button
                type="button"
                className={isNudged('wastage') ? 'close-attention-ring' : undefined}
                disabled={isSubmittingWastage}
                onClick={() => setIsWastageModalOpen(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#71717a',
                  cursor: 'pointer',
                  width: '28px',
                  height: '28px',
                  borderRadius: '6px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmitWastage} style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {wasteError && (
                <div style={{ padding: '8px 12px', borderRadius: '7px', background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: '12px' }}>
                  {wasteError}
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                  Pilih Bahan Baku <span style={{ color: '#b91c1c' }}>*</span>
                </label>
                <Combobox
                  options={ingredientOptions}
                  value={wasteIngredientId}
                  onChange={setWasteIngredientId}
                  placeholder="Bahan"
                  searchPlaceholder="Cari"
                  emptyMessage="Bahan baku tidak ditemukan."
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                  Jumlah Terbuang ({selectedWasteIng?.usage_unit || 'satuan'}) <span style={{ color: '#b91c1c' }}>*</span>
                </label>
                <NumberInput
                  allowDecimal
                  required
                  placeholder="Jumlah"
                  value={wasteQuantity}
                  onChange={(e) => setWasteQuantity(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: '1px solid #d1d5db',
                    fontSize: '12.5px',
                    outline: 'none',
                  }}
                />
                {selectedWasteIng && parseCleanNumber(wasteQuantity) > 0 && (
                  <span style={{ display: 'block', fontSize: '11px', color: '#b91c1c', marginTop: '4px' }}>
                    Kerugian: Rp {Math.round(parseCleanNumber(wasteQuantity) * Number(selectedWasteIng.unit_cost)).toLocaleString('id-ID')}
                  </span>
                )}
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                  Alasan Limbah
                </label>
                <Select value={wasteReason} onValueChange={setWasteReason}>
                  <SelectTrigger style={{ width: '100%', height: '36px', background: '#ffffff', borderRadius: '8px', border: '1px solid #d1d5db' }}>
                    <SelectValue placeholder="Alasan" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Kedaluwarsa / Rusak">Kedaluwarsa / Rusak</SelectItem>
                    <SelectItem value="Tumpah saat Barista Brewing">Tumpah saat Barista Brewing</SelectItem>
                    <SelectItem value="Salah Takaran / Reject QC">Salah Takaran / Reject QC</SelectItem>
                    <SelectItem value="Kemasan Rusak / Bocor">Kemasan Rusak / Bocor</SelectItem>
                    <SelectItem value="Kalibrasi Mesin & Trial">Kalibrasi Mesin & Trial</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => setIsWastageModalOpen(false)}
                  style={{
                    padding: '7px 14px',
                    background: '#f0f0eb',
                    border: '1px solid #dcdfd5',
                    borderRadius: '8px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    color: '#4b5563',
                    cursor: 'pointer',
                  }}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingWastage}
                  style={{
                    padding: '7px 16px',
                    background: '#dc2626',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '8px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {isSubmittingWastage ? 'Mencatat...' : 'Catat & Kurangi Stok'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: KONFIRMASI HAPUS */}
      {deleteIngTarget && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isDeletingIng) triggerNudge('deleteIng');
          }}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 22, 0.42)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px',
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '12px',
              border: '1px solid #e7e8e3',
              maxWidth: '380px',
              width: '100%',
              boxShadow: '0 16px 36px rgba(0, 0, 0, 0.14)',
              padding: '20px',
            }}
          >
            <div style={{ marginBottom: '8px' }}>
              <h3 style={{ fontSize: '14.5px', fontWeight: 700, color: '#1c2826', margin: 0 }}>
                Hapus Bahan Baku?
              </h3>
            </div>

            <p style={{ fontSize: '12.5px', color: '#64746b', lineHeight: '1.45', margin: '0 0 14px 0' }}>
              <strong style={{ color: '#1c2826' }}>{deleteIngTarget.name}</strong> ({deleteIngTarget.code}) akan dihapus permanen.
            </p>

            {deleteError && (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: '7px',
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#b91c1c',
                  fontSize: '11.5px',
                  lineHeight: '1.4',
                  marginBottom: '14px',
                }}
              >
                {deleteError}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className={isNudged('deleteIng') ? 'close-attention-ring' : undefined}
                disabled={isDeletingIng}
                onClick={() => {
                  setDeleteIngTarget(null);
                  setDeleteError('');
                }}
                style={{
                  padding: '6px 14px',
                  background: '#f0f0eb',
                  border: '1px solid #dcdfd5',
                  borderRadius: '7px',
                  fontSize: '12px',
                  fontWeight: 600,
                  color: '#4b5563',
                  cursor: 'pointer',
                }}
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDeleteIngredient}
                disabled={isDeletingIng}
                style={{
                  padding: '6px 16px',
                  background: '#dc2626',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '7px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {isDeletingIng ? 'Menghapus...' : 'Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
