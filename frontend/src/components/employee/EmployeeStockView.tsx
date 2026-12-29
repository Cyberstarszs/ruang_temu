'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, LockKeyhole, LogOut, Search } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import { ShadcnSelect } from '@/components/ui/select';

type Ingredient = {
  id: string; code?: string; name: string; usage_unit?: string; stock_actual: number;
  safe_stock: number; station?: 'BAR' | 'KITCHEN' | 'SHARED' | 'UNASSIGNED'; is_low_stock?: boolean; is_out_of_stock?: boolean;
};
type Product = {
  id: string; sku?: string; name: string; category?: string; print_target?: string;
  is_active: boolean; is_force_sold_out?: boolean; is_auto_sold_out?: boolean;
  unavailable_ingredients?: Array<{ id: string; name: string; usageUnit?: string; stockActual: number; requiredQuantity: number }>;
};

const numberValue = (value: unknown) => Number(value || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 });
const inputNumberValue = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) ? String(number) : '0';
};

export default function EmployeeStockView() {
  const { user, isAuthenticated, isLoading: authLoading, logout } = useAuth();
  const router = useRouter();
  const [pin, setPin] = useState('');
  const [accessPin, setAccessPin] = useState('');
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [countDrafts, setCountDrafts] = useState<Record<string, string>>({});
  const [products, setProducts] = useState<Product[]>([]);
  const [opened, setOpened] = useState(false);
  const [activeTab, setActiveTab] = useState<'ingredients' | 'products'>('ingredients');
  const [query, setQuery] = useState('');
  const [productStatusFilter, setProductStatusFilter] = useState<'ALL' | 'AVAILABLE' | 'UNAVAILABLE'>('ALL');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [savingIngredientId, setSavingIngredientId] = useState('');
  const [stationFilter, setStationFilter] = useState<'ALL' | 'BAR' | 'KITCHEN' | 'SHARED' | 'UNASSIGNED'>('ALL');
  const [stockStatusFilter, setStockStatusFilter] = useState<'ALL' | 'SAFE' | 'LOW' | 'OUT'>('ALL');

  useEffect(() => {
    if (!authLoading && (!isAuthenticated || !user)) router.replace('/absensi/login');
    if (!authLoading && user && (user.role !== 'EMPLOYEE' || !user.canViewStock)) router.replace('/absensi');
  }, [authLoading, isAuthenticated, user, router]);

  const openStock = async (event: FormEvent) => {
    event.preventDefault();
    if (!/^\d{4,6}$/.test(pin)) {
      setError('Masukkan PIN cek stok 4–6 angka.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await api.inventory.employeeView(pin);
      if (!response.success) throw new Error('Stok belum dapat dibuka.');
      setIngredients(response.data.ingredients || []);
      setCountDrafts(Object.fromEntries((response.data.ingredients || []).map((item: Ingredient) => [item.id, inputNumberValue(item.stock_actual)])));
      setProducts(response.data.products || []);
      setAccessPin(pin);
      setOpened(true);
      setPin('');
    } catch (err: any) {
      setError(err?.message || 'PIN salah atau data stok tidak dapat dimuat.');
    } finally {
      setLoading(false);
    }
  };

  const saveStockCount = async (ingredient: Ingredient) => {
    const rawCount = countDrafts[ingredient.id] ?? String(ingredient.stock_actual);
    const actualCount = Number(String(rawCount).replace(',', '.'));
    if (!Number.isFinite(actualCount) || actualCount < 0) {
      setError('Jumlah stok harus angka nol atau lebih.');
      return;
    }
    setSavingIngredientId(ingredient.id);
    setError('');
    try {
      const response = await api.inventory.employeeUpdate({
        pin: accessPin,
        ingredientId: ingredient.id,
        actualCount,
        systemCountSnapshot: Number(ingredient.stock_actual),
      });
      const updated = Number(response.data.stock_actual);
      setIngredients((current) => current.map((item) => item.id === ingredient.id ? {
        ...item,
        stock_actual: updated,
        is_out_of_stock: updated === 0,
        is_low_stock: updated <= Number(item.safe_stock),
      } : item));
      setCountDrafts((current) => ({ ...current, [ingredient.id]: inputNumberValue(updated) }));
    } catch (err: any) {
      setError(err?.message || 'Stok gagal diperbarui.');
    } finally {
      setSavingIngredientId('');
    }
  };

  const filteredIngredients = useMemo(() => ingredients.filter((item) =>
    `${item.name} ${item.code || ''}`.toLowerCase().includes(query.toLowerCase()) &&
    (stationFilter === 'ALL' || (item.station || 'UNASSIGNED') === stationFilter) &&
    (stockStatusFilter === 'ALL' ||
      (stockStatusFilter === 'OUT' && (item.is_out_of_stock || Number(item.stock_actual) <= 0)) ||
      (stockStatusFilter === 'LOW' && !item.is_out_of_stock && item.is_low_stock) ||
      (stockStatusFilter === 'SAFE' && !item.is_out_of_stock && !item.is_low_stock))
  ), [ingredients, query, stationFilter, stockStatusFilter]);
  const filteredProducts = useMemo(() => products.filter((item) => {
    const matchesQuery = `${item.name} ${item.sku || ''} ${item.category || ''}`.toLowerCase().includes(query.toLowerCase());
    const unavailable = !item.is_active || item.is_force_sold_out || item.is_auto_sold_out;
    const matchesStatus = productStatusFilter === 'ALL' || (productStatusFilter === 'UNAVAILABLE' ? unavailable : !unavailable);
    return matchesQuery && matchesStatus;
  }), [products, query, productStatusFilter]);
  const outCount = ingredients.filter((item) => item.is_out_of_stock || Number(item.stock_actual) <= 0).length;
  const lowCountOnly = ingredients.filter((item) => !item.is_out_of_stock && item.is_low_stock).length;
  const safeCount = ingredients.length - outCount - lowCountOnly;
  const lowCount = ingredients.filter((item) => item.is_low_stock).length;
  const soldOutCount = products.filter((item) => item.is_force_sold_out || item.is_auto_sold_out).length;
  const unavailableProductCount = products.filter((item) => !item.is_active || item.is_force_sold_out || item.is_auto_sold_out).length;
  const availableProductCount = products.length - unavailableProductCount;

  const getProductUnavailableReason = (item: Product) => {
    if (!item.is_active) return 'Menu nonaktif';
    if (item.is_force_sold_out) return 'Ditandai habis oleh Owner';
    if (item.unavailable_ingredients?.length) {
      return `Bahan tidak tersedia: ${item.unavailable_ingredients.map((ingredient) => ingredient.name).join(', ')}`;
    }
    return 'Bahan baku belum mencukupi';
  };

  if (authLoading || !user || user.role !== 'EMPLOYEE' || !user.canViewStock) return null;

  return (
    <main style={{ minHeight: '100vh', background: '#f6f8f5', color: '#1c2826', padding: '20px 16px 36px' }}>
      <div style={{ width: '100%', maxWidth: '960px', margin: '0 auto' }}>
        <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '20px' }}>
          <div>
            <div style={{ color: '#57695b', fontSize: '12px', fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase' }}>Ruang Temu</div>
            <h1 style={{ margin: '4px 0 0', fontSize: 'clamp(22px, 5vw, 30px)', lineHeight: 1.1 }}>Cek Stok</h1>
            <p style={{ margin: '7px 0 0', color: '#64746b', fontSize: '13px' }}>Halo, {user.name}. Periksa dan sesuaikan jumlah stok fisik.</p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Link href="/absensi" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minHeight: '42px', padding: '0 13px', borderRadius: '9px', border: '1px solid #d4ded6', color: '#334437', background: '#fff', textDecoration: 'none', fontSize: '13px', fontWeight: 700 }}><ArrowLeft size={16} /> Absensi</Link>
            <button type="button" onClick={logout} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minHeight: '42px', padding: '0 13px', borderRadius: '9px', border: '1px solid #f2c4c4', color: '#b91c1c', background: '#fff', fontSize: '13px', fontWeight: 700 }}><LogOut size={16} /> Keluar</button>
          </div>
        </header>

        {!opened ? (
          <section style={{ maxWidth: '430px', margin: '50px auto 0', background: '#fff', border: '1px solid #e1e8e2', borderRadius: '16px', padding: '24px', boxShadow: '0 10px 30px rgba(50,70,55,.06)' }}>
            <div style={{ width: '44px', height: '44px', display: 'grid', placeItems: 'center', borderRadius: '12px', background: '#edf3ee', color: '#57695b', marginBottom: '14px' }}><LockKeyhole size={21} /></div>
            <h2 style={{ margin: 0, fontSize: '20px' }}>Buka stok</h2>
            <p style={{ color: '#64746b', fontSize: '13px', lineHeight: 1.5, margin: '8px 0 18px' }}>Masukkan PIN dari Owner untuk melihat dan memperbarui jumlah stok.</p>
            <form onSubmit={openStock}>
              <label htmlFor="stock-pin" style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '6px' }}>PIN cek stok</label>
              <input id="stock-pin" inputMode="numeric" autoComplete="off" maxLength={6} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))} placeholder="4–6 angka" style={{ width: '100%', boxSizing: 'border-box', minHeight: '46px', padding: '0 13px', border: '1px solid #cfd9d1', borderRadius: '9px', fontSize: '18px', letterSpacing: '.18em', color: '#1c2826' }} />
              {error && <div role="alert" style={{ color: '#b91c1c', background: '#fff1f1', border: '1px solid #fecaca', borderRadius: '8px', padding: '9px 11px', marginTop: '10px', fontSize: '12px' }}>{error}</div>}
              <button type="submit" disabled={loading} style={{ width: '100%', minHeight: '46px', marginTop: '14px', border: 0, borderRadius: '9px', background: '#57695b', color: '#fff', fontWeight: 800, fontSize: '14px', opacity: loading ? .65 : 1 }}>{loading ? 'Memuat stok...' : 'Lihat Stok'}</button>
            </form>
          </section>
        ) : (
          <>
            <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', marginBottom: '14px' }}>
              <div style={{ background: '#fff', border: '1px solid #e1e8e2', borderRadius: '12px', padding: '14px' }}><div style={{ color: '#64746b', fontSize: '12px' }}>Bahan</div><strong style={{ fontSize: '24px' }}>{ingredients.length}</strong></div>
              <div style={{ background: '#fff', border: '1px solid #e1e8e2', borderRadius: '12px', padding: '14px' }}><div style={{ color: '#64746b', fontSize: '12px' }}>Perlu dicek</div><strong style={{ color: lowCount ? '#b45309' : '#15803d', fontSize: '24px' }}>{lowCount}</strong></div>
              <div style={{ background: '#fff', border: '1px solid #e1e8e2', borderRadius: '12px', padding: '14px' }}><div style={{ color: '#64746b', fontSize: '12px' }}>Menu habis</div><strong style={{ color: soldOutCount ? '#b91c1c' : '#15803d', fontSize: '24px' }}>{soldOutCount}</strong></div>
            </section>
            <section style={{ background: '#fff', border: '1px solid #e1e8e2', borderRadius: '14px', overflow: 'hidden' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', padding: '14px', borderBottom: '1px solid #edf0eb' }}>
                <div style={{ display: 'flex', background: '#f1f4f0', borderRadius: '9px', padding: '3px', gap: '2px' }}>
                  <button type="button" onClick={() => setActiveTab('ingredients')} style={{ border: 0, borderRadius: '7px', padding: '8px 12px', background: activeTab === 'ingredients' ? '#fff' : 'transparent', color: '#334437', fontWeight: 700 }}>Bahan</button>
                  <button type="button" onClick={() => setActiveTab('products')} style={{ border: 0, borderRadius: '7px', padding: '8px 12px', background: activeTab === 'products' ? '#fff' : 'transparent', color: '#334437', fontWeight: 700 }}>Menu</button>
                </div>
                {activeTab === 'ingredients' && (
                  <ShadcnSelect
                    value={stationFilter}
                    onChange={(value) => setStationFilter(value as typeof stationFilter)}
                    options={[
                      { value: 'ALL', label: 'Semua bagian' },
                      { value: 'BAR', label: 'Bar' },
                      { value: 'KITCHEN', label: 'Dapur' },
                      { value: 'SHARED', label: 'Bersama' },
                      { value: 'UNASSIGNED', label: 'Belum diatur' },
                    ]}
                    style={{ width: '170px', minHeight: '40px' }}
                  />
                )}
                {activeTab === 'ingredients' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '3px', padding: '3px', borderRadius: '9px', background: '#f1f4f0', overflowX: 'auto', maxWidth: '100%' }} aria-label="Filter status stok">
                    {[
                      { value: 'ALL', label: 'Semua', count: ingredients.length, color: '#57695b' },
                      { value: 'SAFE', label: 'Aman', count: safeCount, color: '#15803d' },
                      { value: 'LOW', label: 'Menipis', count: lowCountOnly, color: '#b45309' },
                      { value: 'OUT', label: 'Habis', count: outCount, color: '#b91c1c' },
                    ].map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setStockStatusFilter(option.value as typeof stockStatusFilter)}
                        style={{ minHeight: '34px', padding: '0 10px', border: 0, borderRadius: '7px', background: stockStatusFilter === option.value ? option.color : 'transparent', color: stockStatusFilter === option.value ? '#fff' : '#64746b', fontSize: '12px', fontWeight: 700, whiteSpace: 'nowrap' }}
                      >
                        {option.label} <span style={{ opacity: .8 }}>({option.count})</span>
                      </button>
                    ))}
                  </div>
                )}
                {activeTab === 'products' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '3px', padding: '3px', borderRadius: '9px', background: '#f1f4f0', overflowX: 'auto', maxWidth: '100%' }} aria-label="Filter status menu">
                    {[
                      { value: 'ALL', label: 'Semua', count: products.length, color: '#57695b' },
                      { value: 'AVAILABLE', label: 'Tersedia', count: availableProductCount, color: '#15803d' },
                      { value: 'UNAVAILABLE', label: 'Tidak tersedia', count: unavailableProductCount, color: '#b91c1c' },
                    ].map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setProductStatusFilter(option.value as typeof productStatusFilter)}
                        style={{ minHeight: '34px', padding: '0 10px', border: 0, borderRadius: '7px', background: productStatusFilter === option.value ? option.color : 'transparent', color: productStatusFilter === option.value ? '#fff' : '#64746b', fontSize: '12px', fontWeight: 700, whiteSpace: 'nowrap' }}
                      >
                        {option.label} <span style={{ opacity: .8 }}>({option.count})</span>
                      </button>
                    ))}
                  </div>
                )}
                <div style={{ position: 'relative', flex: '1 1 220px' }}><Search size={16} color="#64746b" style={{ position: 'absolute', left: '11px', top: '12px' }} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari nama..." style={{ width: '100%', boxSizing: 'border-box', minHeight: '40px', padding: '0 12px 0 34px', border: '1px solid #d4ded6', borderRadius: '8px', color: '#1c2826' }} /></div>
              </div>
              <div style={{ overflowX: 'auto' }}>
                {activeTab === 'ingredients' ? (
                  <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '720px' }}>
                    <thead>
                      <tr style={{ background: '#f8faf8', textAlign: 'left' }}>
                        <th style={{ padding: '11px 14px', fontSize: '12px' }}>Bahan</th>
                        <th style={{ padding: '11px 14px', fontSize: '12px' }}>Bagian</th>
                        <th style={{ padding: '11px 14px', fontSize: '12px' }}>Stok sekarang</th>
                        <th style={{ padding: '11px 14px', fontSize: '12px' }}>Stok fisik</th>
                        <th style={{ padding: '11px 14px', fontSize: '12px' }}>Batas aman</th>
                        <th style={{ padding: '11px 14px', fontSize: '12px' }}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredIngredients.map((item) => {
                        const draft = countDrafts[item.id] ?? inputNumberValue(item.stock_actual);
                        const isChanged = Number(String(draft).replace(',', '.')) !== Number(item.stock_actual);
                        return (
                          <tr key={item.id} style={{ borderTop: '1px solid #edf0eb' }}>
                            <td style={{ padding: '12px 14px' }}><strong>{item.name}</strong><div style={{ color: '#7a877f', fontSize: '11px' }}>{item.code || 'Tanpa kode'}</div></td>
                            <td style={{ padding: '12px 14px', color: '#64746b' }}>{item.station === 'KITCHEN' ? 'Dapur' : item.station === 'SHARED' ? 'Bersama' : item.station === 'BAR' ? 'Bar' : 'Belum diatur'}</td>
                            <td style={{ padding: '12px 14px', fontWeight: 800 }}>{numberValue(item.stock_actual)} {item.usage_unit || ''}</td>
                            <td style={{ padding: '8px 12px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <input aria-label={`Stok fisik ${item.name}`} inputMode="decimal" value={draft} onChange={(event) => setCountDrafts((current) => ({ ...current, [item.id]: event.target.value.replace(/[^\d.,]/g, '') }))} style={{ width: '100px', minHeight: '38px', boxSizing: 'border-box', padding: '0 8px', border: `1px solid ${isChanged ? '#57695b' : '#cfd9d1'}`, borderRadius: '7px', color: '#1c2826' }} />
                                <button type="button" disabled={savingIngredientId === item.id || !isChanged} onClick={() => saveStockCount(item)} style={{ minHeight: '38px', padding: '0 10px', border: 0, borderRadius: '7px', background: '#57695b', color: '#fff', fontSize: '12px', fontWeight: 700, opacity: savingIngredientId === item.id || !isChanged ? .45 : 1 }}>{savingIngredientId === item.id ? '...' : 'Simpan'}</button>
                              </div>
                            </td>
                            <td style={{ padding: '12px 14px', color: '#64746b' }}>{numberValue(item.safe_stock)} {item.usage_unit || ''}</td>
                            <td style={{ padding: '12px 14px' }}>{item.is_out_of_stock ? <span style={{ color: '#b91c1c', fontWeight: 700 }}>Habis</span> : item.is_low_stock ? <span style={{ color: '#b45309', fontWeight: 700 }}>Menipis</span> : <span style={{ color: '#15803d', fontWeight: 700 }}>Aman</span>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '560px' }}>
                    <thead><tr style={{ background: '#f8faf8', textAlign: 'left' }}><th style={{ padding: '11px 14px', fontSize: '12px' }}>Menu</th><th style={{ padding: '11px 14px', fontSize: '12px' }}>Kategori</th><th style={{ padding: '11px 14px', fontSize: '12px' }}>Status</th></tr></thead>
                    <tbody>{filteredProducts.map((item) => {
                      const unavailable = !item.is_active || item.is_force_sold_out || item.is_auto_sold_out;
                      return <tr key={item.id} style={{ borderTop: '1px solid #edf0eb' }}>
                        <td style={{ padding: '12px 14px' }}><strong>{item.name}</strong><div style={{ color: '#7a877f', fontSize: '11px' }}>{item.sku || 'Tanpa SKU'}</div></td>
                        <td style={{ padding: '12px 14px', color: '#64746b' }}>{item.category || '-'}</td>
                        <td style={{ padding: '12px 14px' }}>
                          {unavailable ? <><span style={{ color: '#b91c1c', fontWeight: 700 }}>Tidak tersedia</span><div style={{ marginTop: '4px', maxWidth: '360px', color: '#9a5b00', fontSize: '11px', lineHeight: 1.4 }}>{getProductUnavailableReason(item)}</div></> : <span style={{ color: '#15803d', fontWeight: 700 }}>Tersedia</span>}
                        </td>
                      </tr>;
                    })}</tbody>
                  </table>
                )}
                {((activeTab === 'ingredients' && filteredIngredients.length === 0) || (activeTab === 'products' && filteredProducts.length === 0)) && <div style={{ padding: '34px', textAlign: 'center', color: '#64746b', fontSize: '13px' }}>Data tidak ditemukan.</div>}
              </div>
            </section>
          </>
        )}
        {error && opened && <div role="alert" style={{ marginTop: '12px', color: '#b91c1c', fontSize: '12px' }}>{error}</div>}
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', color: '#7a877f', fontSize: '11px', marginTop: '14px' }}><CheckCircle2 size={14} /> Setiap perubahan jumlah stok tercatat di riwayat inventaris.</div>
      </div>
    </main>
  );
}
