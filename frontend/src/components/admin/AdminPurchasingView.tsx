'use client';

import React, { useEffect, useState, useMemo } from 'react';
import { api } from '@/lib/api';
import { useCloseButtonNudge } from '@/lib/useCloseButtonNudge';
import { Supplier, PurchaseOrder, Ingredient } from '@/types';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Combobox } from '@/components/ui/combobox';
import { NumberInput } from '@/components/ui/number-input';
import {
  Plus,
  Search,
  CheckCircle2,
  X,
  AlertCircle,
  Building2,
  Pencil,
  Trash2,
} from 'lucide-react';

export function AdminPurchasingView() {
  const [activeTab, setActiveTab] = useState<'PO' | 'SUPPLIERS'>('PO');
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [filterPoStatus, setFilterPoStatus] = useState<'ALL' | 'ORDERED' | 'RECEIVED' | 'CANCELLED'>('ALL');

  // Detail Modal
  const [selectedPo, setSelectedPo] = useState<PurchaseOrder | null>(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);

  // Pay PO Modal
  const [payPoTarget, setPayPoTarget] = useState<PurchaseOrder | null>(null);
  const [payMethod, setPayMethod] = useState<'BANK_TRANSFER' | 'CASH' | 'QRIS' | 'DEBIT_CARD'>('BANK_TRANSFER');
  const [payAmount, setPayAmount] = useState('');
  const [payDeductDrawer, setPayDeductDrawer] = useState(false);
  const [payNotes, setPayNotes] = useState('');
  const [payError, setPayError] = useState('');
  const [isSubmittingPay, setIsSubmittingPay] = useState(false);
  const [cashAccounts, setCashAccounts] = useState<any[]>([]);
  const [paySourceAccountId, setPaySourceAccountId] = useState('');

  // Create PO Modal
  const [isCreatePoOpen, setIsCreatePoOpen] = useState(false);
  const [poSupplierId, setPoSupplierId] = useState('');
  const [poNotes, setPoNotes] = useState('');
  const [poItems, setPoItems] = useState<Array<{
    ingredientId: string;
    quantity: number;
    unitCost: number;
    unitType: 'PURCHASE_UNIT' | 'USAGE_UNIT';
  }>>([]);
  const [poError, setPoError] = useState('');
  const [isSubmittingPo, setIsSubmittingPo] = useState(false);

  // Memoized options for Combobox
  const supplierOptions = useMemo(() => {
    return suppliers.map((s) => ({
      value: s.id,
      label: s.name,
      subLabel: `${s.phone ? s.phone + ' • ' : ''}${s.payment_terms || 'CASH'}`,
      badge: s.payment_terms || 'CASH',
      keywords: [s.name, s.phone || '', s.payment_terms || '', s.email || ''],
    }));
  }, [suppliers]);

  const ingredientOptions = useMemo(() => {
    return ingredients.map((ing) => ({
      value: ing.id,
      label: ing.name,
      subLabel: `${ing.code ? ing.code + ' • ' : ''}Biaya: Rp ${Number(ing.unit_cost).toLocaleString('id-ID')} / ${ing.usage_unit}`,
      badge: ing.usage_unit,
      keywords: [ing.name, ing.code || '', ing.usage_unit || '', ing.purchase_unit || ''],
    }));
  }, [ingredients]);

  // Add / Edit Supplier Modal
  const [isSupplierModalOpen, setIsSupplierModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supTerms, setSupTerms] = useState('CASH');
  const [supError, setSupError] = useState('');
  const [isSubmittingSup, setIsSubmittingSup] = useState(false);
  const { isNudged, triggerNudge } = useCloseButtonNudge();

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
      const [poRes, supRes, ingRes, cashRes] = await Promise.all([
        api.purchasing.getOrders(),
        api.purchasing.getSuppliers(),
        api.inventory.getAll(),
        api.cashHouse.getOverview(),
      ]);

      if (poRes.success && poRes.data) setPurchaseOrders(poRes.data);
      if (supRes.success && supRes.data) setSuppliers(supRes.data);
      if (ingRes.success && ingRes.data) setIngredients(ingRes.data);
      if (cashRes.success && cashRes.data) setCashAccounts((cashRes.data.accounts || []).filter((account: any) => ['HOUSE', 'OWNER', 'BANK', 'QRIS'].includes(account.account_type)));
    } catch (err) {
      console.error('Failed to load purchasing data:', err);
      showToast('Gagal memuat data pengadaan & supplier.', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleOpenPoDetail = async (id: string) => {
    setIsDetailLoading(true);
    try {
      const res = await api.purchasing.getOrderById(id);
      if (res.success && res.data) {
        setSelectedPo(res.data);
      }
    } catch (err) {
      console.error('Failed to load PO detail:', err);
      showToast('Gagal memuat rincian PO.', 'error');
    } finally {
      setIsDetailLoading(false);
    }
  };

  const handleReceivePo = async (poId: string) => {
    if (!confirm('Konfirmasi penerimaan barang untuk PO ini? Stok bahan baku di halaman /stok akan otomatis bertambah ke sistem.')) {
      return;
    }

    try {
      const res = await api.purchasing.receiveOrder(poId);
      if (res.success) {
        showToast(res.message || 'Barang PO berhasil diterima! Stok inventaris telah otomatis ditambahkan.');
        setSelectedPo(null);
        loadData();
      }
    } catch (err: any) {
      alert(err.message || 'Gagal memproses penerimaan PO.');
    }
  };

  const handleCancelPo = async (poId: string) => {
    if (!confirm('Apakah Anda yakin ingin membatalkan Purchase Order ini?')) {
      return;
    }

    try {
      const res = await api.purchasing.cancelOrder(poId);
      if (res.success) {
        showToast(res.message || 'Purchase Order berhasil dibatalkan.');
        setSelectedPo(null);
        loadData();
      }
    } catch (err: any) {
      alert(err.message || 'Gagal membatalkan PO.');
    }
  };

  const openPayPoModal = (po: PurchaseOrder) => {
    setPayPoTarget(po);
    setPayMethod('BANK_TRANSFER');
    setPayAmount(String(Math.max(0, Number(po.total_amount || 0) - Number(po.paid_amount || 0))));
    setPayDeductDrawer(false);
    setPaySourceAccountId('');
    setPayNotes('');
    setPayError('');
  };

  const handleConfirmPayPo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payPoTarget) return;
    setPayError('');
    setIsSubmittingPay(true);
    try {
      const res = await api.purchasing.payOrder(payPoTarget.id, {
        paymentMethod: payMethod,
        paymentAmount: Number(payAmount),
        deductFromActiveShift: payMethod === 'CASH' ? payDeductDrawer : false,
        sourceAccountId: paySourceAccountId || undefined,
        notes: payNotes.trim() || undefined,
      });
      if (res.success) {
        showToast(res.message || `PO ${payPoTarget.po_number} berhasil dilunasi.`);
        setPayPoTarget(null);
        setSelectedPo(null);
        loadData();
      } else {
        setPayError(res.message || 'Gagal mencatat pelunasan PO.');
      }
    } catch (err: any) {
      setPayError(err.message || 'Gagal mencatat pelunasan PO.');
    } finally {
      setIsSubmittingPay(false);
    }
  };

  const handleAddPoItemRow = () => {
    const firstIng = ingredients[0];
    if (!firstIng) return;
    const convRate = Number(firstIng.conversion_rate) > 0 ? Number(firstIng.conversion_rate) : 1000;
    const defaultPricePerPurchaseUnit = Math.round((Number(firstIng.unit_cost) || 100) * convRate);
    setPoItems([
      ...poItems,
      {
        ingredientId: firstIng.id,
        quantity: 1,
        unitCost: defaultPricePerPurchaseUnit || 50000,
        unitType: 'PURCHASE_UNIT',
      },
    ]);
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!poSupplierId) {
      setPoError('Pilih supplier pengadaan.');
      return;
    }
    if (poItems.length === 0) {
      setPoError('Tambahkan minimal satu bahan baku pada Purchase Order.');
      return;
    }

    for (const item of poItems) {
      if (!item.ingredientId || item.quantity <= 0 || item.unitCost < 0) {
        setPoError('Setiap item pesanan harus memiliki jumlah (> 0) dan harga yang valid.');
        return;
      }
    }

    setIsSubmittingPo(true);
    try {
      const res = await api.purchasing.createOrder({
        supplierId: poSupplierId,
        notes: poNotes.trim() || undefined,
        items: poItems,
      });

      if (res.success) {
        showToast('Purchase Order berhasil diterbitkan!');
        setIsCreatePoOpen(false);
        setPoItems([]);
        setPoNotes('');
        loadData();
      }
    } catch (err: any) {
      setPoError(err.message || 'Gagal membuat Purchase Order.');
    } finally {
      setIsSubmittingPo(false);
    }
  };

  const openAddSupplierModal = () => {
    setEditingSupplier(null);
    setSupName('');
    setSupPhone('');
    setSupEmail('');
    setSupAddress('');
    setSupTerms('CASH');
    setSupError('');
    setIsSupplierModalOpen(true);
  };

  const openEditSupplierModal = (s: Supplier) => {
    setEditingSupplier(s);
    setSupName(s.name);
    setSupPhone(s.phone);
    setSupEmail(s.email || '');
    setSupAddress(s.address || '');
    setSupTerms(s.payment_terms || 'CASH');
    setSupError('');
    setIsSupplierModalOpen(true);
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supName.trim() || !supPhone.trim()) {
      setSupError('Nama supplier dan nomor telepon wajib diisi.');
      return;
    }

    setIsSubmittingSup(true);
    try {
      const payload = {
        name: supName.trim(),
        phone: supPhone.trim(),
        email: supEmail.trim() || undefined,
        address: supAddress.trim() || undefined,
        payment_terms: supTerms,
      };

      if (editingSupplier) {
        const res = await api.purchasing.updateSupplier(editingSupplier.id, payload);
        if (res.success) {
          showToast(`Supplier "${payload.name}" berhasil diperbarui.`);
          setIsSupplierModalOpen(false);
          loadData();
        }
      } else {
        const res = await api.purchasing.createSupplier(payload);
        if (res.success) {
          showToast(`Supplier "${payload.name}" berhasil ditambahkan.`);
          setIsSupplierModalOpen(false);
          loadData();
        }
      }
    } catch (err: any) {
      setSupError(err.message || 'Gagal menyimpan supplier.');
    } finally {
      setIsSubmittingSup(false);
    }
  };

  const handleDeleteSupplier = async (supplierId: string, name: string) => {
    if (!confirm(`Hapus supplier "${name}"?`)) return;

    try {
      const res = await api.purchasing.deleteSupplier(supplierId);
      if (res.success) {
        showToast(res.message || `Supplier "${name}" berhasil dihapus.`);
        loadData();
      }
    } catch (err: any) {
      alert(err.message || 'Gagal menghapus supplier.');
    }
  };

  // Metrics Calculations
  const metrics = useMemo(() => {
    const totalPoCount = purchaseOrders.length;
    let pendingPoCount = 0;
    let receivedPoCount = 0;
    let cancelledPoCount = 0;
    let totalSpend = 0;
    let unpaidAmount = 0;
    let unpaidCount = 0;

    purchaseOrders.forEach((po) => {
      if (po.status === 'RECEIVED') {
        receivedPoCount++;
        totalSpend += Number(po.total_amount) || 0;
      } else if (po.status === 'CANCELLED') {
        cancelledPoCount++;
      } else {
        pendingPoCount++;
      }

      if (po.status !== 'CANCELLED' && po.payment_state !== 'PAID' && po.payment_status !== 'PAID') {
        unpaidCount++;
        unpaidAmount += Math.max(0, Number(po.total_amount || 0) - Number(po.paid_amount || 0));
      }
    });

    return {
      totalPoCount,
      pendingPoCount,
      receivedPoCount,
      cancelledPoCount,
      totalSpend,
      unpaidAmount,
      unpaidCount,
      supplierCount: suppliers.length,
    };
  }, [purchaseOrders, suppliers]);

  // Filtered POs
  const filteredPurchaseOrders = useMemo(() => {
    return purchaseOrders.filter((po) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        po.po_number.toLowerCase().includes(q) ||
        po.supplier_name.toLowerCase().includes(q);

      const matchesStatus =
        filterPoStatus === 'ALL' ||
        (filterPoStatus === 'ORDERED' && po.status === 'ORDERED') ||
        (filterPoStatus === 'RECEIVED' && po.status === 'RECEIVED') ||
        (filterPoStatus === 'CANCELLED' && po.status === 'CANCELLED');

      return matchesSearch && matchesStatus;
    });
  }, [purchaseOrders, searchQuery, filterPoStatus]);

  // Filtered Suppliers
  const filteredSuppliers = useMemo(() => {
    return suppliers.filter((s) => {
      const q = searchQuery.toLowerCase().trim();
      return (
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q) ||
        (s.email && s.email.toLowerCase().includes(q)) ||
        (s.address && s.address.toLowerCase().includes(q))
      );
    });
  }, [suppliers, searchQuery]);

  const totalPoEstimated = poItems.reduce((sum, item) => sum + item.quantity * item.unitCost, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', paddingBottom: '80px' }}>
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
          {toastMessage.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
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

      {/* 4 KPI Ringkasan Metrik Pengadaan */}
      <div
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
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>Total Pengadaan</span>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#1c2826' }}>
            {metrics.totalPoCount} <span style={{ fontSize: '13px', fontWeight: 500, color: '#64746b' }}>PO</span>
          </div>
          <div style={{ fontSize: '11px', color: '#8b968f' }}>
            {metrics.receivedPoCount} Diterima • {metrics.pendingPoCount} Menunggu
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
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>Menunggu Kiriman</span>
          <div
            style={{
              fontSize: '22px',
              fontWeight: 800,
              color: metrics.pendingPoCount > 0 ? '#b45309' : '#15803d',
            }}
          >
            {metrics.pendingPoCount}{' '}
            <span style={{ fontSize: '13px', fontWeight: 500, color: '#64746b' }}>
              {metrics.pendingPoCount > 0 ? 'Pending' : 'Selesai'}
            </span>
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
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>Total Belanja Selesai</span>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#1c2826' }}>
            Rp {Math.round(metrics.totalSpend).toLocaleString('id-ID')}
          </div>
          {metrics.unpaidCount > 0 && (
            <div style={{ fontSize: '11px', color: '#b45309', fontWeight: 600 }}>
              Hutang ({metrics.unpaidCount}): Rp {Math.round(metrics.unpaidAmount).toLocaleString('id-ID')}
            </div>
          )}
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
          <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#71717a', textTransform: 'uppercase' }}>Mitra Supplier</span>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#1c2826' }}>
            {metrics.supplierCount}{' '}
            <span style={{ fontSize: '13px', fontWeight: 500, color: '#64746b' }}>Pemasok</span>
          </div>
        </div>
      </div>

      {/* Filter & Action Bar */}
      <div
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
        {/* Left Side: Tabs, Status Filter & Search */}
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          {/* Main Tab Switcher */}
          <div
            style={{
              display: 'inline-flex',
              background: '#f4f5f1',
              borderRadius: '8px',
              padding: '2px',
              gap: '2px',
            }}
          >
            <button
              onClick={() => {
                setActiveTab('PO');
                setSearchQuery('');
              }}
              style={{
                padding: '5px 12px',
                borderRadius: '6px',
                border: 'none',
                background: activeTab === 'PO' ? '#57695b' : 'transparent',
                color: activeTab === 'PO' ? '#ffffff' : '#64746b',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Purchase Orders ({purchaseOrders.length})
            </button>
            <button
              onClick={() => {
                setActiveTab('SUPPLIERS');
                setSearchQuery('');
              }}
              style={{
                padding: '5px 12px',
                borderRadius: '6px',
                border: 'none',
                background: activeTab === 'SUPPLIERS' ? '#57695b' : 'transparent',
                color: activeTab === 'SUPPLIERS' ? '#ffffff' : '#64746b',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Mitra Supplier ({suppliers.length})
            </button>
          </div>

          {/* Status Filter (Only in PO Tab) (Shadcn UI) */}
          {activeTab === 'PO' && (
            <div style={{ width: '175px' }}>
              <Select value={filterPoStatus} onValueChange={(val) => setFilterPoStatus(val as any)}>
                <SelectTrigger style={{ height: '30px', background: '#ffffff', fontSize: '11.5px' }}>
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Semua Status PO</SelectItem>
                  <SelectItem value="ORDERED">Menunggu Kiriman</SelectItem>
                  <SelectItem value="RECEIVED">Selesai Diterima</SelectItem>
                  <SelectItem value="CANCELLED">Dibatalkan</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Search Box */}
          <div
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
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            onClick={openAddSupplierModal}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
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
            <Building2 size={13} />
            + Supplier Baru
          </button>

          <button
            onClick={() => {
              setIsCreatePoOpen(true);
              setPoSupplierId(suppliers[0]?.id || '');
              setPoItems([]);
              setPoError('');
            }}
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
            Buat PO
          </button>
        </div>
      </div>

      {/* TAB 1: PURCHASE ORDERS */}
      {activeTab === 'PO' && (
        <div
          style={{
            background: '#ffffff',
            borderRadius: '14px',
            border: '1px solid #e7e8e3',
            overflow: 'hidden',
          }}
        >
          <div style={{ overflowX: 'auto' }}>
            <table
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
                  <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>No. PO</th>
                  <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Tanggal</th>
                  <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Supplier</th>
                  <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Dibuat Oleh</th>
                  <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Total Biaya</th>
                  <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Status Barang</th>
                  <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Pembayaran</th>
                  <th style={{ padding: '9px 14px', fontWeight: 600, fontSize: '11.5px', textAlign: 'right' }}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td colSpan={8} style={{ padding: '36px', textAlign: 'center', color: '#64746b' }}>
                      Memuat daftar Purchase Order...
                    </td>
                  </tr>
                ) : filteredPurchaseOrders.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ padding: '36px', textAlign: 'center', color: '#8b968f' }}>
                      Tidak ada Purchase Order yang sesuai.
                    </td>
                  </tr>
                ) : (
                  filteredPurchaseOrders.map((po) => {
                    const isReceived = po.status === 'RECEIVED';
                    const isCancelled = po.status === 'CANCELLED';
                    const dateFormatted = new Date(po.created_at).toLocaleDateString('id-ID', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    });

                    return (
                      <tr
                        key={po.id}
                        style={{
                          borderBottom: '1px solid #f0f0eb',
                          height: '42px',
                          opacity: isCancelled ? 0.6 : 1,
                        }}
                      >
                        {/* 1. No. PO */}
                        <td style={{ padding: '8px 12px', verticalAlign: 'middle' }}>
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
                            {po.po_number}
                          </span>
                        </td>

                        {/* 2. Tanggal */}
                        <td style={{ padding: '8px 12px', verticalAlign: 'middle', color: '#6b7280' }}>
                          {dateFormatted}
                        </td>

                        {/* 3. Supplier */}
                        <td style={{ padding: '8px 12px', verticalAlign: 'middle' }}>
                          <div style={{ display: 'flex', flexDirection: 'column' }}>
                            <strong style={{ color: '#1c2826', fontSize: '12px' }}>{po.supplier_name}</strong>
                            {po.supplier_phone && (
                              <span style={{ fontSize: '10.5px', color: '#8b968f' }}>{po.supplier_phone}</span>
                            )}
                          </div>
                        </td>

                        {/* 4. Dibuat Oleh */}
                        <td style={{ padding: '8px 12px', verticalAlign: 'middle', color: '#4b5563' }}>
                          {po.ordered_by_name || 'Owner'}
                        </td>

                        {/* 5. Total Biaya */}
                        <td style={{ padding: '8px 12px', verticalAlign: 'middle', fontWeight: 700, color: '#1c2826' }}>
                          Rp {Number(po.total_amount).toLocaleString('id-ID')}
                        </td>

                        {/* 6. Status Barang */}
                        <td style={{ padding: '8px 12px', verticalAlign: 'middle' }}>
                          {isReceived ? (
                            <span
                              style={{
                                padding: '2px 7px',
                                borderRadius: '5px',
                                background: '#dcfce7',
                                color: '#15803d',
                                fontWeight: 700,
                                fontSize: '10.5px',
                                display: 'inline-block',
                              }}
                            >
                              Diterima
                            </span>
                          ) : isCancelled ? (
                            <span
                              style={{
                                padding: '2px 7px',
                                borderRadius: '5px',
                                background: '#fee2e2',
                                color: '#b91c1c',
                                fontWeight: 700,
                                fontSize: '10.5px',
                                display: 'inline-block',
                              }}
                            >
                              Dibatalkan
                            </span>
                          ) : (
                            <span
                              style={{
                                padding: '2px 7px',
                                borderRadius: '5px',
                                background: '#fef3c7',
                                color: '#b45309',
                                fontWeight: 700,
                                fontSize: '10.5px',
                                display: 'inline-block',
                              }}
                            >
                              Menunggu Kiriman
                            </span>
                          )}
                        </td>

                        {/* 7. Status Pembayaran */}
                        <td style={{ padding: '8px 12px', verticalAlign: 'middle' }}>
                          {isCancelled ? (
                            <span style={{ fontSize: '10.5px', color: '#9ca3af' }}>-</span>
                          ) : po.payment_status === 'PAID' ? (
                            <span
                              style={{
                                padding: '2px 7px',
                                borderRadius: '5px',
                                background: '#dcfce7',
                                color: '#15803d',
                                fontWeight: 700,
                                fontSize: '10.5px',
                                display: 'inline-block',
                              }}
                              title={po.payment_method ? `Metode: ${po.payment_method}` : 'Lunas'}
                            >
                              Lunas{po.payment_method ? ` (${po.payment_method})` : ''}
                            </span>
                          ) : (
                            <span
                              style={{
                                padding: '2px 7px',
                                borderRadius: '5px',
                                background: '#fff1f2',
                                color: '#be123c',
                                fontWeight: 700,
                                fontSize: '10.5px',
                                display: 'inline-block',
                              }}
                            >
                              Belum Bayar
                            </span>
                          )}
                        </td>

                        {/* 8. Aksi */}
                        <td style={{ padding: '8px 14px', verticalAlign: 'middle', textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                            <button
                              type="button"
                              onClick={() => handleOpenPoDetail(po.id)}
                              style={{
                                padding: '4px 8px',
                                background: '#f7f7f5',
                                color: '#4b5563',
                                border: '1px solid #e2e4dc',
                                borderRadius: '5px',
                                fontWeight: 600,
                                fontSize: '11px',
                                cursor: 'pointer',
                              }}
                            >
                              Detail
                            </button>

                            {!isCancelled && po.payment_status !== 'PAID' && (
                              <button
                                type="button"
                                onClick={() => openPayPoModal(po)}
                                style={{
                                  padding: '4px 9px',
                                  background: '#eff6ff',
                                  color: '#1d4ed8',
                                  border: '1px solid #bfdbfe',
                                  borderRadius: '5px',
                                  fontWeight: 700,
                                  fontSize: '11px',
                                  cursor: 'pointer',
                                }}
                                title="Catat pelunasan hutang/pembayaran PO ini"
                              >
                                Bayar
                              </button>
                            )}

                            {!isReceived && !isCancelled && (
                              <button
                                type="button"
                                onClick={() => handleReceivePo(po.id)}
                                style={{
                                  padding: '4px 10px',
                                  background: '#57695b',
                                  color: '#ffffff',
                                  border: 'none',
                                  borderRadius: '5px',
                                  fontWeight: 600,
                                  fontSize: '11px',
                                  cursor: 'pointer',
                                }}
                                title="Konfirmasi penerimaan barang"
                              >
                                Terima
                              </button>
                            )}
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
      )}

      {/* TAB 2: MITRA SUPPLIER */}
      {activeTab === 'SUPPLIERS' && (
        <div
          style={{
            background: '#ffffff',
            borderRadius: '14px',
            border: '1px solid #e7e8e3',
            overflow: 'hidden',
          }}
        >
          <div style={{ overflowX: 'auto' }}>
            <table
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
                  <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Nama Supplier</th>
                  <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Telepon / WhatsApp</th>
                  <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Email</th>
                  <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Alamat Gudang / Kantor</th>
                  <th style={{ padding: '9px 12px', fontWeight: 600, fontSize: '11.5px' }}>Syarat Bayar</th>
                  <th style={{ padding: '9px 14px', fontWeight: 600, fontSize: '11.5px', textAlign: 'right' }}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredSuppliers.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: '36px', textAlign: 'center', color: '#8b968f' }}>
                      Tidak ada data supplier yang sesuai.
                    </td>
                  </tr>
                ) : (
                  filteredSuppliers.map((s) => {
                    const poCount = purchaseOrders.filter((po) => po.supplier_id === s.id).length;

                    return (
                      <tr
                        key={s.id}
                        style={{
                          borderBottom: '1px solid #f0f0eb',
                          height: '42px',
                        }}
                      >
                        <td style={{ padding: '8px 12px', verticalAlign: 'middle', fontWeight: 700, color: '#1c2826' }}>
                          <div>{s.name}</div>
                          <span style={{ fontSize: '10.5px', color: '#8b968f', fontWeight: 500 }}>
                            {poCount} PO Terkait
                          </span>
                        </td>
                        <td style={{ padding: '8px 12px', verticalAlign: 'middle', color: '#4b5563' }}>
                          {s.phone}
                        </td>
                        <td style={{ padding: '8px 12px', verticalAlign: 'middle', color: '#64746b' }}>
                          {s.email || '-'}
                        </td>
                        <td style={{ padding: '8px 12px', verticalAlign: 'middle', color: '#64746b', maxWidth: '240px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {s.address || '-'}
                        </td>
                        <td style={{ padding: '8px 12px', verticalAlign: 'middle' }}>
                          <span
                            style={{
                              padding: '2px 7px',
                              borderRadius: '5px',
                              background: '#f2f4ef',
                              color: '#57695b',
                              fontWeight: 600,
                              fontSize: '11px',
                              display: 'inline-block',
                            }}
                          >
                            {s.payment_terms || 'CASH'}
                          </span>
                        </td>
                        <td style={{ padding: '8px 14px', verticalAlign: 'middle', textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                            <button
                              type="button"
                              onClick={() => openEditSupplierModal(s)}
                              style={{
                                padding: '4px 7px',
                                background: '#f7f7f5',
                                color: '#4b5563',
                                border: '1px solid #e2e4dc',
                                borderRadius: '5px',
                                cursor: 'pointer',
                              }}
                              title="Edit Supplier"
                            >
                              <Pencil size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSupplier(s.id, s.name)}
                              style={{
                                padding: '4px 7px',
                                background: '#fff5f5',
                                color: '#dc2626',
                                border: '1px solid #fed7d7',
                                borderRadius: '5px',
                                cursor: 'pointer',
                              }}
                              title="Hapus Supplier"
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
      )}

      {/* MODAL 1: RINCIAN PURCHASE ORDER */}
      {selectedPo && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedPo(null);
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
              maxWidth: '560px',
              width: '100%',
              maxHeight: '88vh',
              overflowY: 'auto',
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
              <div>
                <h3 style={{ fontSize: '14.5px', fontWeight: 700, color: '#1c2826', margin: 0 }}>
                  {selectedPo.po_number}
                </h3>
                <span style={{ fontSize: '11.5px', color: '#71717a' }}>
                  {selectedPo.supplier_name} ({selectedPo.supplier_phone || '-'})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPo(null)}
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

            <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div
                style={{
                  display: 'inline-block',
                  alignSelf: 'flex-start',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  background:
                    selectedPo.status === 'RECEIVED'
                      ? '#dcfce7'
                      : selectedPo.status === 'CANCELLED'
                      ? '#fee2e2'
                      : '#fef3c7',
                  color:
                    selectedPo.status === 'RECEIVED'
                      ? '#15803d'
                      : selectedPo.status === 'CANCELLED'
                      ? '#b91c1c'
                      : '#b45309',
                  fontSize: '11.5px',
                  fontWeight: 700,
                }}
              >
                {selectedPo.status === 'RECEIVED'
                  ? `Diterima (${selectedPo.received_at ? new Date(selectedPo.received_at).toLocaleDateString('id-ID') : 'Selesai'})`
                  : selectedPo.status === 'CANCELLED'
                  ? 'Dibatalkan'
                  : 'Menunggu Kiriman'}
              </div>

              {/* Items Table */}
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', whiteSpace: 'nowrap' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #e7e8e3', color: '#64746b', height: '32px' }}>
                      <th style={{ textAlign: 'left', padding: '0 6px', fontWeight: 600 }}>Bahan Baku</th>
                      <th style={{ textAlign: 'center', padding: '0 6px', fontWeight: 600 }}>Jumlah</th>
                      <th style={{ textAlign: 'right', padding: '0 6px', fontWeight: 600 }}>Harga Satuan</th>
                      <th style={{ textAlign: 'right', padding: '0 6px', fontWeight: 600 }}>Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedPo.items?.map((item) => (
                      <tr key={item.id} style={{ borderBottom: '1px solid #f0f0eb', height: '36px' }}>
                        <td style={{ padding: '0 6px', verticalAlign: 'middle', fontWeight: 600, color: '#1c2826' }}>
                          {item.ingredient_name}
                        </td>
                        <td style={{ textAlign: 'center', padding: '0 6px', verticalAlign: 'middle' }}>
                          {item.unit_type === 'PURCHASE_UNIT' ? (
                            <div>
                              <span style={{ fontWeight: 600 }}>{Number(item.quantity).toLocaleString('id-ID')} {item.purchase_unit || 'satuan beli'}</span>
                              <span style={{ fontSize: '10.5px', color: '#64746b', display: 'block' }}>
                                (= {(Number(item.quantity) * Number(item.ingredient_conversion_rate || item.conversion_rate || 1)).toLocaleString('id-ID')} {item.usage_unit || 'gram'})
                              </span>
                            </div>
                          ) : (
                            <span>{Number(item.quantity).toLocaleString('id-ID')} {item.usage_unit || 'gram'}</span>
                          )}
                        </td>
                        <td style={{ textAlign: 'right', padding: '0 6px', verticalAlign: 'middle', color: '#64746b' }}>
                          Rp {Number(item.unit_cost).toLocaleString('id-ID')} / {item.unit_type === 'PURCHASE_UNIT' ? (item.purchase_unit || 'satuan beli') : (item.usage_unit || 'satuan pakai')}
                        </td>
                        <td style={{ textAlign: 'right', padding: '0 6px', verticalAlign: 'middle', fontWeight: 700, color: '#1c2826' }}>
                          Rp {Number(item.subtotal).toLocaleString('id-ID')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Total Summary */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '12px 14px',
                  background: '#fbfbf9',
                  borderRadius: '10px',
                  border: '1px solid #e7e8e3',
                }}
              >
                <div>
                  <span style={{ fontWeight: 600, color: '#4b5563', fontSize: '12.5px', display: 'block' }}>
                    Total Biaya Pengadaan
                  </span>
                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      color: selectedPo.payment_status === 'PAID' ? '#15803d' : '#be123c',
                    }}
                  >
                    {selectedPo.payment_status === 'PAID'
                      ? `Status Bayar: LUNAS (${selectedPo.payment_method || 'PAID'})${selectedPo.paid_at ? ` · ${new Date(selectedPo.paid_at).toLocaleDateString('id-ID')}` : ''}`
                      : 'Status Bayar: BELUM DIBAYAR (Hutang PO)'}
                  </span>
                </div>
                <span style={{ fontSize: '16px', fontWeight: 800, color: '#1c2826' }}>
                  Rp {Number(selectedPo.total_amount).toLocaleString('id-ID')}
                </span>
              </div>

              {selectedPo.payment_notes && (
                <div style={{ fontSize: '11.5px', color: '#15803d' }}>
                  Catatan Pelunasan: <em>{selectedPo.payment_notes}</em>
                </div>
              )}

              {selectedPo.notes && (
                <div style={{ fontSize: '11.5px', color: '#64746b' }}>
                  Catatan: <em>{selectedPo.notes}</em>
                </div>
              )}
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '8px',
                padding: '12px 20px',
                borderTop: '1px solid #e7e8e3',
                background: '#fbfbf9',
              }}
            >
              <button
                type="button"
                onClick={() => setSelectedPo(null)}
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
                Tutup
              </button>

              {selectedPo.status !== 'CANCELLED' && selectedPo.payment_status !== 'PAID' && (
                <button
                  type="button"
                  onClick={() => openPayPoModal(selectedPo)}
                  style={{
                    padding: '7px 14px',
                    background: '#eff6ff',
                    color: '#1d4ed8',
                    border: '1px solid #bfdbfe',
                    borderRadius: '8px',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Catat Pelunasan PO
                </button>
              )}

              {selectedPo.status === 'ORDERED' && (
                <>
                  <button
                    type="button"
                    onClick={() => handleCancelPo(selectedPo.id)}
                    style={{
                      padding: '7px 14px',
                      background: '#fff5f5',
                      color: '#dc2626',
                      border: '1px solid #fed7d7',
                      borderRadius: '8px',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Batalkan PO
                  </button>

                  <button
                    type="button"
                    onClick={() => handleReceivePo(selectedPo.id)}
                    style={{
                      padding: '7px 16px',
                      background: '#57695b',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '8px',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Konfirmasi Terima Barang
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: BUAT PURCHASE ORDER BARU */}
      {isCreatePoOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSubmittingPo) triggerNudge('createPo');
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
              maxWidth: '600px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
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
                Buat Purchase Order
              </h3>
              <button
                type="button"
                className={isNudged('createPo') ? 'close-attention-ring' : undefined}
                disabled={isSubmittingPo}
                onClick={() => setIsCreatePoOpen(false)}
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

            <form onSubmit={handleCreatePo} style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {poError && (
                <div style={{ padding: '8px 12px', borderRadius: '7px', background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: '12px' }}>
                  {poError}
                </div>
              )}

              {/* Supplier Selection */}
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                  Pilih Supplier <span style={{ color: '#b91c1c' }}>*</span>
                </label>
                <Combobox
                  options={supplierOptions}
                  value={poSupplierId}
                  onChange={setPoSupplierId}
                  placeholder="Supplier"
                  searchPlaceholder="Cari"
                  emptyMessage="Supplier tidak ditemukan."
                />
              </div>

              {/* PO Items */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <label style={{ fontSize: '11.5px', fontWeight: 600, color: '#374151' }}>
                    Daftar Item Bahan Baku
                  </label>
                  <button
                    type="button"
                    onClick={handleAddPoItemRow}
                    style={{
                      padding: '3px 8px',
                      background: '#f2f4ef',
                      color: '#57695b',
                      border: '1px solid #dcdfd5',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    + Tambah Bahan
                  </button>
                </div>

                {poItems.length === 0 ? (
                  <div
                    style={{
                      padding: '20px',
                      textAlign: 'center',
                      background: '#fbfbf9',
                      border: '1px dashed #d1d5db',
                      borderRadius: '8px',
                      color: '#8b968f',
                      fontSize: '12px',
                    }}
                  >
                    Klik &quot;+ Tambah Bahan&quot; untuk menyusun item pesanan.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {poItems.map((item, idx) => {
                      const selectedIng = ingredients.find((i) => i.id === item.ingredientId);
                      const subtotal = item.quantity * item.unitCost;

                      return (
                        <div
                          key={idx}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '6px',
                            background: '#fbfbf9',
                            padding: '8px 10px',
                            borderRadius: '8px',
                            border: '1px solid #e7e8e3',
                          }}
                        >
                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: '2fr 1.1fr 1.2fr 1.3fr 1.4fr auto',
                              gap: '6px',
                              alignItems: 'center',
                            }}
                          >
                            <Combobox
                              options={ingredientOptions}
                              value={item.ingredientId}
                              size="sm"
                              onChange={(val) => {
                                const newItems = [...poItems];
                                newItems[idx].ingredientId = val;
                                const ing = ingredients.find((i) => i.id === val);
                                if (ing) {
                                  const cRate = Number(ing.conversion_rate) > 0 ? Number(ing.conversion_rate) : 1000;
                                  newItems[idx].unitCost = newItems[idx].unitType === 'PURCHASE_UNIT'
                                    ? Math.round((Number(ing.unit_cost) || 100) * cRate)
                                    : (Number(ing.unit_cost) || 100);
                                }
                                setPoItems(newItems);
                              }}
                              placeholder="Bahan"
                              searchPlaceholder="Cari"
                              emptyMessage="Bahan tidak ditemukan."
                            />

                            {/* Satuan Selector */}
                            <select
                              value={item.unitType}
                              onChange={(e) => {
                                const newItems = [...poItems];
                                const newType = e.target.value as 'PURCHASE_UNIT' | 'USAGE_UNIT';
                                const ing = ingredients.find((i) => i.id === item.ingredientId);
                                const cRate = ing && Number(ing.conversion_rate) > 0 ? Number(ing.conversion_rate) : 1000;
                                if (newType === 'PURCHASE_UNIT' && item.unitType === 'USAGE_UNIT') {
                                  newItems[idx].unitCost = Math.round(item.unitCost * cRate);
                                } else if (newType === 'USAGE_UNIT' && item.unitType === 'PURCHASE_UNIT') {
                                  newItems[idx].unitCost = Math.round(item.unitCost / cRate);
                                }
                                newItems[idx].unitType = newType;
                                setPoItems(newItems);
                              }}
                              style={{
                                padding: '6px 4px',
                                borderRadius: '6px',
                                border: '1px solid #d1d5db',
                                fontSize: '11px',
                                background: '#fff',
                                outline: 'none',
                                fontWeight: 600,
                                color: '#374151',
                              }}
                            >
                              <option value="PURCHASE_UNIT">{selectedIng?.purchase_unit || 'Satuan Beli'}</option>
                              <option value="USAGE_UNIT">{selectedIng?.usage_unit || 'Satuan Pakai'}</option>
                            </select>

                            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                              <NumberInput
                                allowDecimal
                                placeholder="Qty"
                                value={item.quantity}
                                onChange={(e) => {
                                  const newItems = [...poItems];
                                  newItems[idx].quantity = Number(e.target.value);
                                  setPoItems(newItems);
                                }}
                                style={{
                                  width: '100%',
                                  padding: '6px',
                                  paddingRight: '28px',
                                  borderRadius: '6px',
                                  border: '1px solid #d1d5db',
                                  fontSize: '12px',
                                  outline: 'none',
                                }}
                              />
                              <span style={{ position: 'absolute', right: '6px', fontSize: '10px', color: '#888' }}>
                                {item.unitType === 'PURCHASE_UNIT' ? selectedIng?.purchase_unit : selectedIng?.usage_unit}
                              </span>
                            </div>

                            <NumberInput
                              allowDecimal
                              placeholder="Harga"
                              value={item.unitCost}
                              onChange={(e) => {
                                const newItems = [...poItems];
                                newItems[idx].unitCost = Number(e.target.value);
                                setPoItems(newItems);
                              }}
                              style={{
                                width: '100%',
                                padding: '6px',
                                borderRadius: '6px',
                                border: '1px solid #d1d5db',
                                fontSize: '12px',
                                outline: 'none',
                              }}
                            />

                            <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#1c2826', textAlign: 'right' }}>
                              Rp {Math.round(subtotal).toLocaleString('id-ID')}
                            </div>

                            <button
                              type="button"
                              onClick={() => setPoItems(poItems.filter((_, i) => i !== idx))}
                              style={{
                                background: '#fee2e2',
                                color: '#b91c1c',
                                border: 'none',
                                borderRadius: '6px',
                                padding: '6px',
                                cursor: 'pointer',
                              }}
                            >
                              <X size={13} />
                            </button>
                          </div>

                          {selectedIng && (
                            <div style={{ fontSize: '11px', color: '#64746b', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                              {item.unitType === 'PURCHASE_UNIT' ? (
                                <>
                                  <span style={{ background: '#edf3ee', color: '#57695b', padding: '1px 6px', borderRadius: '4px', fontWeight: 700 }}>
                                    Konversi: {item.quantity || 0} {selectedIng.purchase_unit} = {((Number(item.quantity) || 0) * (Number(selectedIng.conversion_rate) || 1)).toLocaleString('id-ID')} {selectedIng.usage_unit}
                                  </span>
                                  <span>
                                    (HPP Masuk: Rp {Math.round((Number(item.unitCost) || 0) / (Number(selectedIng.conversion_rate) || 1)).toLocaleString('id-ID')} / {selectedIng.usage_unit})
                                  </span>
                                </>
                              ) : (
                                <span style={{ background: '#f1f5f9', color: '#475569', padding: '1px 6px', borderRadius: '4px', fontWeight: 600 }}>
                                  Input langsung satuan pakai ({selectedIng.usage_unit})
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Total Calculation */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '10px 14px',
                  background: '#f4f6f2',
                  borderRadius: '8px',
                  border: '1px solid #e2e6de',
                  fontWeight: 700,
                  fontSize: '13px',
                }}
              >
                <span style={{ color: '#4b5563' }}>Estimasi Total PO</span>
                <span style={{ color: '#57695b' }}>Rp {totalPoEstimated.toLocaleString('id-ID')}</span>
              </div>

              {/* Notes */}
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                  Catatan Pengadaan
                </label>
                <input
                  type="text"
                  placeholder="Catatan"
                  value={poNotes}
                  onChange={(e) => setPoNotes(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: '1px solid #d1d5db',
                    fontSize: '12px',
                    outline: 'none',
                  }}
                />
              </div>

              {/* Buttons */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => setIsCreatePoOpen(false)}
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
                  disabled={isSubmittingPo}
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
                  {isSubmittingPo ? 'Menerbitkan...' : 'Terbitkan PO'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: TAMBAH / EDIT SUPPLIER */}
      {isSupplierModalOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSubmittingSup) triggerNudge('supplier');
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
              maxWidth: '440px',
              width: '100%',
              boxShadow: '0 16px 36px rgba(0, 0, 0, 0.14)',
              overflow: 'hidden',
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
                {editingSupplier ? 'Edit Supplier' : 'Tambah Supplier'}
              </h3>
              <button
                type="button"
                className={isNudged('supplier') ? 'close-attention-ring' : undefined}
                disabled={isSubmittingSup}
                onClick={() => setIsSupplierModalOpen(false)}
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

            <form onSubmit={handleSaveSupplier} style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {supError && (
                <div style={{ padding: '8px 12px', borderRadius: '7px', background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: '12px' }}>
                  {supError}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                    Nama Supplier <span style={{ color: '#b91c1c' }}>*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Nama"
                    value={supName}
                    onChange={(e) => setSupName(e.target.value)}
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
                    Telepon / WA <span style={{ color: '#b91c1c' }}>*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Telepon"
                    value={supPhone}
                    onChange={(e) => setSupPhone(e.target.value)}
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

              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                    Email Kantor
                  </label>
                  <input
                    type="email"
                    placeholder="Email"
                    value={supEmail}
                    onChange={(e) => setSupEmail(e.target.value)}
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
                    Syarat Bayar
                  </label>
                  <Select value={supTerms} onValueChange={setSupTerms}>
                    <SelectTrigger style={{ width: '100%', height: '36px', background: '#ffffff', borderRadius: '8px', border: '1px solid #d1d5db' }}>
                      <SelectValue placeholder="Syarat" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CASH">CASH (Tunai)</SelectItem>
                      <SelectItem value="TOP 7 Hari">TOP 7 Hari</SelectItem>
                      <SelectItem value="TOP 14 Hari">TOP 14 Hari</SelectItem>
                      <SelectItem value="TOP 30 Hari">TOP 30 Hari</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                  Alamat Gudang / Kantor
                </label>
                <input
                  type="text"
                  placeholder="Alamat"
                  value={supAddress}
                  onChange={(e) => setSupAddress(e.target.value)}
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

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => setIsSupplierModalOpen(false)}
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
                  disabled={isSubmittingSup}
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
                  {isSubmittingSup ? 'Menyimpan...' : editingSupplier ? 'Perbarui Supplier' : 'Simpan Supplier'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: PELUNASAN HUTANG / PEMBAYARAN PO */}
      {payPoTarget && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSubmittingPay) triggerNudge('payPo');
          }}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 22, 0.42)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
            padding: '16px',
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '12px',
              border: '1px solid #e7e8e3',
              maxWidth: '440px',
              width: '100%',
              boxShadow: '0 16px 36px rgba(0, 0, 0, 0.14)',
              overflow: 'hidden',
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
              <div>
                <h3 style={{ fontSize: '14.5px', fontWeight: 700, color: '#1c2826', margin: 0 }}>
                  Pelunasan {payPoTarget.po_number}
                </h3>
                <span style={{ fontSize: '11.5px', color: '#71717a' }}>
                  {payPoTarget.supplier_name} · Rp {Number(payPoTarget.total_amount).toLocaleString('id-ID')}
                </span>
              </div>
              <button
                type="button"
                className={isNudged('payPo') ? 'close-attention-ring' : undefined}
                disabled={isSubmittingPay}
                onClick={() => setPayPoTarget(null)}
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

            <form onSubmit={handleConfirmPayPo} style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {payError && (
                <div style={{ padding: '8px 12px', borderRadius: '7px', background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: '12px' }}>
                  {payError}
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                  Nominal Pembayaran
                </label>
                <NumberInput required min={1} allowDecimal value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder="Nominal pembayaran" style={{ height: 36, width: '100%', boxSizing: 'border-box', border: '1px solid #d1d5db', borderRadius: 8, padding: '0 10px' }} />
                <small style={{ display: 'block', marginTop: 4, color: '#64746b', fontSize: 10.5 }}>Pembayaran sebagian diperbolehkan. Sisa hutang akan tetap tercatat.</small>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                  Metode Pembayaran Pelunasan
                </label>
                <Select value={payMethod} onValueChange={(v) => setPayMethod(v as any)}>
                  <SelectTrigger style={{ width: '100%', height: '36px', background: '#ffffff', borderRadius: '8px', border: '1px solid #d1d5db' }}>
                    <SelectValue placeholder="Metode" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BANK_TRANSFER">Transfer Bank / Rekening Usaha</SelectItem>
                    <SelectItem value="CASH">Tunai (Cash)</SelectItem>
                    <SelectItem value="QRIS">QRIS</SelectItem>
                    <SelectItem value="DEBIT_CARD">Kartu Debit</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                  Sumber Dana Rumah Kas (opsional)
                </label>
                <Select value={paySourceAccountId} onValueChange={setPaySourceAccountId} disabled={payDeductDrawer}>
                  <SelectTrigger style={{ width: '100%', height: '36px', background: '#ffffff', borderRadius: '8px', border: '1px solid #d1d5db' }}>
                    <SelectValue placeholder="Tidak dicatat dari Rumah Kas" />
                  </SelectTrigger>
                  <SelectContent>
                    {cashAccounts.map((account) => <SelectItem key={account.id} value={account.id}>{account.name} · Rp {Number(account.balance || 0).toLocaleString('id-ID')}</SelectItem>)}
                  </SelectContent>
                </Select>
                <small style={{ display: 'block', marginTop: 4, color: '#64746b', fontSize: 10.5 }}>Jika dipilih, saldo akun berkurang dan tercatat sebagai PEMBELIAN_PO.</small>
              </div>

              {payMethod === 'CASH' && (
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '8px',
                    padding: '10px 12px',
                    background: '#fffbeb',
                    border: '1px solid #fde68a',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#92400e',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={payDeductDrawer}
                    disabled={Boolean(paySourceAccountId)}
                    onChange={(e) => { setPayDeductDrawer(e.target.checked); if (e.target.checked) setPaySourceAccountId(''); }}
                    style={{ marginTop: '2px' }}
                  />
                  <span>
                    <strong>Potong langsung dari Laci Kasir Aktif</strong> (catat sebagai <code>CASH_OUT</code> sif saat ini). Biarkan tidak dicentang jika dibayar dari kas besar / dompet Owner.
                  </span>
                </label>
              )}

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 600, color: '#374151', marginBottom: '4px' }}>
                  Catatan / No. Referensi Transfer
                </label>
                <input
                  type="text"
                  placeholder="Referensi"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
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

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => setPayPoTarget(null)}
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
                  disabled={isSubmittingPay}
                  style={{
                    padding: '7px 18px',
                    background: '#1d4ed8',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '8px',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: isSubmittingPay ? 'not-allowed' : 'pointer',
                    opacity: isSubmittingPay ? 0.7 : 1,
                  }}
                >
                  {isSubmittingPay ? 'Menyimpan...' : 'Konfirmasi Lunas'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
