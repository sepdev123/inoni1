import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, BarChart3, Boxes, ClipboardList, DollarSign, Edit3, Package, Plus, Printer, Search, Trash2, TrendingDown, X } from 'lucide-react';
import ChartPair from '../components/ChartPair';
import DataTable from '../components/DataTable';
import api from '../lib/api';

const money = (value) => `${Number(value || 0).toLocaleString()} RWF`;
const managerRoles = ['admin', 'super_admin', 'school_director', 'school_admin', 'dos', 'accountant'];

export default function InventoryPage({ user, t, onBack, initialCategory = '', workspaceTitle = 'Inventory dashboard' }) {
    const canManage = managerRoles.includes(user?.role);
    const [products, setProducts] = useState([]);
    const [transactions, setTransactions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [activeSection, setActiveSection] = useState('dashboard');
    const [search, setSearch] = useState('');
    const [category, setCategory] = useState(initialCategory);
    const [productModal, setProductModal] = useState(null);
    const [stockModal, setStockModal] = useState(null);
    const [saving, setSaving] = useState(false);

    const load = async () => {
        setLoading(true); setError('');
        try {
            const [itemsResponse, transactionsResponse] = await Promise.all([api.get('/inventory'), api.get('/inventory/transactions')]);
            setProducts(itemsResponse.data.items || []);
            setTransactions(transactionsResponse.data.transactions || []);
        } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to load inventory records.'); }
        finally { setLoading(false); }
    };

    useEffect(() => { load(); }, [user?.role]);
    const scopedProducts = useMemo(() => initialCategory ? products.filter((product) => product.category === initialCategory) : products, [products, initialCategory]);
    const categories = useMemo(() => [...new Set([initialCategory, ...scopedProducts.map((product) => product.category)].filter(Boolean))].sort(), [scopedProducts, initialCategory]);
    const scopedTransactions = useMemo(() => initialCategory ? transactions.filter((transaction) => scopedProducts.some((product) => String(product.id) === String(transaction.itemId ?? transaction.productId) || product.name === transaction.productName)) : transactions, [transactions, scopedProducts, initialCategory]);
    const filteredProducts = useMemo(() => scopedProducts.filter((product) => (!category || product.category === category) && (!search.trim() || `${product.name} ${product.category}`.toLowerCase().includes(search.toLowerCase()))), [scopedProducts, search, category]);
    const stats = useMemo(() => ({ totalProducts: scopedProducts.length, totalStock: scopedProducts.reduce((sum, product) => sum + Number(product.quantity || 0), 0), lowStock: scopedProducts.filter((product) => Number(product.quantity || 0) <= Number(product.reorderLevel || 0)).length, stockValue: scopedProducts.reduce((sum, product) => sum + Number(product.unitCost || 0) * Number(product.quantity || 0), 0) }), [scopedProducts]);
    const saveProduct = async (event) => { event.preventDefault(); setSaving(true); const data = Object.fromEntries(new FormData(event.currentTarget)); const payload = { name: data.name, category: data.category, quantity: Number(data.quantity), reorderLevel: Number(data.reorderLevel), unitCost: Number(data.unitCost), location: data.location }; try { await (productModal && productModal !== 'new' ? api.patch(`/inventory/${productModal.id}`, payload) : api.post('/inventory', payload)); setProductModal(null); await load(); } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to save product.'); } finally { setSaving(false); } };
    const saveMovement = async (event) => { event.preventDefault(); setSaving(true); const data = Object.fromEntries(new FormData(event.currentTarget)); try { await api.post('/inventory/movements', { itemId: Number(data.itemId), type: data.type, quantity: Number(data.quantity), note: data.note }); setStockModal(null); await load(); } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to save stock movement.'); } finally { setSaving(false); } };
    const deleteProduct = async (product) => { if (!window.confirm(`Delete "${product.name}"?`)) return; try { await api.delete(`/inventory/${product.id}`); await load(); } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to delete product.'); } };

    return <div className="inventory-page space-y-7">
        <button onClick={onBack} className="flex items-center gap-2 text-sm font-bold text-cyan-700 transition hover:text-cyan-900"><ArrowLeft size={17} />{t.overview}</button>
        <section className="inoni-page-heading relative overflow-hidden rounded-3xl p-6 text-white shadow-xl sm:p-8"><div className="pointer-events-none absolute -right-12 -top-16 h-60 w-60 rounded-full border-[36px] border-white/5" /><div className="relative flex flex-col justify-between gap-5 md:flex-row md:items-center"><div className="flex items-center gap-4"><div className="inoni-page-heading-icon grid h-16 w-16 place-items-center rounded-2xl"><Boxes size={30} /></div><div><p className="inoni-page-heading-eyebrow">Inventory management</p><h1 className="inoni-page-heading-title font-display">{workspaceTitle}</h1><p className="inoni-page-heading-description">Manage products, stock levels and movement history.</p></div></div><div className="flex flex-wrap gap-2"><button onClick={() => window.print()} className="flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-sm font-bold transition hover:bg-white/20"><Printer size={17} /> Print</button>{canManage && <button onClick={() => setProductModal('new')} className="flex items-center gap-2 rounded-xl bg-cyan-300 px-4 py-3 text-sm font-bold text-[#17333d] transition hover:bg-cyan-200"><Plus size={17} /> Add product</button>}</div></div></section>
        {error && <div role="alert" className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"><span>{error}</span><button aria-label="Dismiss error" onClick={() => setError('')} className="rounded-lg p-1 transition hover:bg-amber-100"><X size={17} /></button></div>}
        <div className="flex flex-wrap gap-1 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm"><button onClick={() => setActiveSection('dashboard')} className={`rounded-xl px-4 py-3 text-sm font-bold transition ${activeSection === 'dashboard' ? 'bg-cyan-700 text-white shadow-sm' : 'text-slate-600 hover:bg-cyan-50 hover:text-cyan-800'}`}><BarChart3 className="mr-2 inline" size={17} />Dashboard</button><button onClick={() => setActiveSection('products')} className={`rounded-xl px-4 py-3 text-sm font-bold transition ${activeSection === 'products' ? 'bg-cyan-700 text-white shadow-sm' : 'text-slate-600 hover:bg-cyan-50 hover:text-cyan-800'}`}><Package className="mr-2 inline" size={17} />Products</button><button onClick={() => setActiveSection('transactions')} className={`rounded-xl px-4 py-3 text-sm font-bold transition ${activeSection === 'transactions' ? 'bg-cyan-700 text-white shadow-sm' : 'text-slate-600 hover:bg-cyan-50 hover:text-cyan-800'}`}><ClipboardList className="mr-2 inline" size={17} />Transactions</button></div>
        {activeSection === 'dashboard' && <><section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><Metric title="Total products" value={stats.totalProducts} icon={<Package size={19} />} /><Metric title="Total stock" value={stats.totalStock} icon={<Boxes size={19} />} /><Metric title="Low stock" value={stats.lowStock} icon={<AlertTriangle size={19} />} /><Metric title="Stock value" value={money(stats.stockValue)} icon={<DollarSign size={19} />} /></section><section className="grid gap-5 xl:grid-cols-[1.4fr_0.6fr]"><Panel title="Daily usage this month (stock out)" icon={<TrendingDown size={18} />}><DailyUsageChart transactions={scopedTransactions} products={scopedProducts} /></Panel><Panel title="Low stock products" icon={<TrendingDown size={18} />}>{scopedProducts.filter((item) => Number(item.quantity) <= Number(item.reorderLevel)).map((item) => <div key={item.id} className="flex items-center justify-between border-b border-slate-100 py-3 text-xs last:border-0"><span className="font-bold text-slate-700">{item.name}</span><span className="rounded-full bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-700">{item.quantity} left</span></div>)}{!stats.lowStock && <Empty text="All stock levels are good." />}</Panel></section><Panel title="Recent transactions" icon={<ClipboardList size={18} />}>{scopedTransactions.slice(0, 5).map((item) => <div key={item.id} className="flex items-center justify-between border-b border-slate-100 py-3 text-xs last:border-0"><div><b className="text-slate-700">{item.productName}</b><p className="mt-1 text-[10px] text-slate-400">{item.createdAt || item.movedAt}</p></div><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${item.type === 'in' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>{item.type === 'in' ? 'Stock in' : 'Stock out'} · {item.quantity}</span></div>)}{!scopedTransactions.length && <Empty text="No transactions yet." />}</Panel></>}
        {activeSection === 'products' && <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="mb-5 flex flex-col gap-4 sm:flex-row"><label className="relative flex-1"><Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={19} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search product..." className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3.5 pl-12 pr-4 text-base outline-none transition placeholder:text-slate-400 focus:border-cyan-600 focus:bg-white focus:ring-4 focus:ring-cyan-600/10" /></label>{!initialCategory && <select aria-label="Filter by category" value={category} onChange={(event) => setCategory(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-base outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10"><option value="">All categories</option>{categories.map((item) => <option key={item}>{item}</option>)}</select>}</div><DataTable largeText columns={[{ key: 'id', label: 'ID', render: (row) => `#${row.id}` }, { key: 'name', label: 'Product' }, { key: 'category', label: 'Category' }, { key: 'unitCost', label: 'Price', render: (row) => money(row.unitCost) }, { key: 'quantity', label: 'Stock' }, { key: 'monthlyAdded', label: 'Added this month' }, { key: 'status', label: 'Status', render: (row) => <StockBadge product={row} /> }, { key: 'actions', label: 'Actions', render: (row) => <div className="flex gap-1">{canManage && <><button title="Stock in" aria-label={`Stock in ${row.name}`} onClick={() => setStockModal({ itemId: row.id, type: 'in' })} className="rounded-lg bg-emerald-100 p-2 text-emerald-700 transition hover:bg-emerald-200">+</button><button title="Stock out" aria-label={`Stock out ${row.name}`} onClick={() => setStockModal({ itemId: row.id, type: 'out' })} className="rounded-lg bg-amber-100 p-2 text-amber-700 transition hover:bg-amber-200">-</button><button title="Edit" aria-label={`Edit ${row.name}`} onClick={() => setProductModal(row)} className="rounded-lg bg-cyan-100 p-2 text-cyan-800 transition hover:bg-cyan-200"><Edit3 size={15} /></button><button title="Delete" aria-label={`Delete ${row.name}`} onClick={() => deleteProduct(row)} className="rounded-lg bg-rose-100 p-2 text-rose-700 transition hover:bg-rose-200"><Trash2 size={15} /></button></>}</div> }]} rows={filteredProducts} emptyLabel="No products found." /></section>}
        {activeSection === 'transactions' && <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-display text-xl font-bold text-[#17333d]">Stock movement history</h2><p className="mt-1 text-sm text-slate-500">Review inventory additions and usage.</p></div><div className="flex flex-wrap gap-2">{canManage && <button onClick={() => setStockModal({ itemId: '', type: 'out' })} className="flex items-center gap-2 rounded-xl bg-cyan-700 px-4 py-3 text-sm font-bold text-white transition hover:bg-cyan-800"><Plus size={17} /> New transaction</button>}<button onClick={() => window.print()} className="flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-600 transition hover:bg-slate-50"><Printer size={17} /> Print</button></div></div><DataTable largeText columns={[{ key: 'createdAt', label: 'Date' }, { key: 'productName', label: 'Product' }, { key: 'type', label: 'Type', render: (row) => row.type === 'in' ? 'Stock in' : 'Stock out' }, { key: 'quantity', label: 'Removed/added' }, { key: 'remainingStock', label: 'Remaining' }, { key: 'stockStatus', label: 'Status', render: (row) => <StockStatus status={row.stockStatus} /> }, { key: 'note', label: 'Description' }]} rows={scopedTransactions} emptyLabel="No transactions yet." /></section>}
        {productModal && <ProductModal product={productModal === 'new' ? null : productModal} defaultCategory={category} saving={saving} onClose={() => setProductModal(null)} onSubmit={saveProduct} />}
        {stockModal && <StockModal item={scopedProducts.find((product) => product.id === stockModal.itemId)} products={scopedProducts} type={stockModal.type} saving={saving} onClose={() => setStockModal(null)} onSubmit={saveMovement} />}
    </div>;
}

function Metric({ title, value, icon }) {
    const tones = {
        'Total products': ['border-blue-200 from-blue-50/80 to-white', 'bg-blue-50 text-blue-700 ring-blue-100', 'bg-blue-500', 'bg-blue-50 text-blue-700'],
        'Total stock': ['border-orange-200 from-orange-50/80 to-white', 'bg-orange-50 text-orange-700 ring-orange-100', 'bg-orange-500', 'bg-orange-50 text-orange-700'],
        'Low stock': ['border-violet-200 from-violet-50/80 to-white', 'bg-violet-50 text-violet-700 ring-violet-100', 'bg-violet-500', 'bg-violet-50 text-violet-700'],
        'Stock value': ['border-emerald-200 from-emerald-50/80 to-white', 'bg-emerald-50 text-emerald-700 ring-emerald-100', 'bg-emerald-500', 'bg-emerald-50 text-emerald-700'],
    };
    const [cardTone, iconTone, accentTone, badgeTone] = tones[title] || tones['Total products'];
    return <div className={`group relative min-h-48 overflow-hidden rounded-3xl border bg-gradient-to-br p-5 pt-6 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-lg ${cardTone}`}><span className={`absolute inset-x-0 top-0 h-1.5 ${accentTone}`} /><div className="flex items-center justify-between gap-3"><span className={`grid h-14 w-14 place-items-center rounded-2xl ring-1 ${iconTone}`}>{icon}</span><span className={`rounded-full border border-white/80 px-3 py-2 text-[10px] font-extrabold tracking-[0.12em] shadow-sm ${badgeTone}`}>OVERVIEW</span></div><p className="mt-6 text-sm font-semibold text-slate-600">{title}</p><p className="mt-2 font-display text-3xl font-black leading-tight text-[#17333d]">{value}</p></div>;
}
function Panel({ title, icon, children }) { return <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="mb-5 flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-cyan-50 text-cyan-800">{icon}</span><h2 className="font-display text-lg font-bold text-[#17333d]">{title}</h2></div>{children}</div>; }
function Empty({ text }) { return <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-8 text-center text-sm text-slate-500">{text}</p>; }
function DailyUsageChart({ transactions, products }) {
    const now = new Date();
    const currentMonth = now.toISOString().slice(0, 7);
    const monthDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const productMap = new Map((products || []).map((product) => [Number(product.id), product]));
    const itemUsage = new Map();
    const monthlyAdded = new Map();
    for (const product of products || []) {
        monthlyAdded.set(Number(product.id), Number(product.monthlyAdded || 0));
    }
    for (const item of transactions || []) {
        if (item.type !== 'out' || String(item.createdAt || '').slice(0, 7) !== currentMonth) continue;
        const itemId = Number(item.itemId ?? item.productId ?? item.id);
        if (!itemUsage.has(itemId)) {
            const product = productMap.get(itemId) || { name: item.productName || 'Unknown item' };
            itemUsage.set(itemId, { name: product.name, totalUsed: 0, daily: {} });
        }
        const usage = itemUsage.get(itemId);
        const day = String(item.createdAt).slice(0, 10);
        if (!usage.daily[day]) usage.daily[day] = { quantity: 0, count: 0 };
        usage.daily[day].quantity += Number(item.quantity || 0);
        usage.daily[day].count += 1;
        usage.totalUsed += Number(item.quantity || 0);
    }

    const rows = [...itemUsage.entries()].map(([itemId, usage]) => ({
        id: itemId,
        name: usage.name,
        totalUsed: usage.totalUsed,
        monthlyAdded: monthlyAdded.get(itemId) || 0,
        daily: Object.entries(usage.daily).sort(([first], [second]) => first.localeCompare(second)),
    })).sort((first, second) => second.totalUsed - first.totalUsed || first.name.localeCompare(second.name));

    if (!rows.length) return <ChartPair rows={[]}><Empty text="No stock-out usage recorded this month." /></ChartPair>;
    const maxQuantity = Math.max(...rows.flatMap((row) => row.daily.map(([, value]) => value.quantity)), 1);

    return <ChartPair rows={rows.map((row, index) => ({ label: row.name, value: row.totalUsed, color: ['#1768a9', '#20a8d7', '#16b79c', '#8b4ef7', '#f4c900'][index % 5] }))}>
      <div className="space-y-4">{rows.map((row) => {
        const dateBars = Array.from({ length: monthDays }, (_, idx) => {
            const dayNumber = idx + 1;
            const dayKey = `${currentMonth}-${String(dayNumber).padStart(2, '0')}`;
            const value = row.daily.find(([date]) => date === dayKey)?.[1] || { quantity: 0, count: 0 };
            const height = value.quantity > 0 ? Math.max((value.quantity / maxQuantity) * 72, 10) : 0;
            return { dayNumber, dayKey, value, height };
        });
        return <div key={row.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="mb-2 flex items-center justify-between gap-3"><div><p className="text-[11px] font-bold text-slate-700">{row.name}</p><p className="text-[9px] text-slate-400">Added this month: {row.monthlyAdded}</p></div><span className="rounded-full bg-rose-100 px-2 py-1 text-[10px] font-bold text-rose-700">Used: {row.totalUsed}</span></div>
            <div className="flex items-end gap-1 overflow-x-auto pb-1">
                {dateBars.map(({ dayNumber, dayKey, value, height }) => <div key={dayKey} className="flex min-w-[18px] flex-1 flex-col items-center justify-end gap-1" title={`${dayKey}: ${value.count} stock-out${value.count === 1 ? '' : 's'} · ${value.quantity} used`}>
                    <span className="text-[8px] font-bold text-slate-500">{value.count || ''}</span>
                    <div className="w-full rounded-t-md bg-cyan-700 transition-all" style={{ height: `${height}px`, opacity: value.quantity > 0 ? 1 : 0.18 }} />
                    <span className="text-[8px] font-semibold text-slate-500">{dayNumber}</span>
                </div>)}
            </div>
        </div>;
      })}</div>
    </ChartPair>;
}
function StockStatus({ status }) { const labels = { in_stock: 'In stock', low_stock: 'Low stock', out_of_stock: 'Out of stock' }; const styles = { in_stock: 'bg-cyan-100 text-cyan-800', low_stock: 'bg-amber-100 text-amber-800', out_of_stock: 'bg-rose-100 text-rose-700' }; return <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${styles[status] || styles.in_stock}`}>{labels[status] || 'In stock'}</span>; }
function StockBadge({ product }) { const quantity = Number(product.quantity || 0); const reorder = Number(product.reorderLevel || 0); const label = quantity === 0 ? 'Out of stock' : quantity <= reorder ? 'Low stock' : 'In stock'; const style = quantity === 0 ? 'bg-rose-100 text-rose-700' : quantity <= reorder ? 'bg-amber-100 text-amber-800' : 'bg-cyan-100 text-cyan-800'; return <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${style}`}>{label}</span>; }
function ProductModal({ product, defaultCategory, saving, onClose, onSubmit }) { return <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4"><form onSubmit={onSubmit} className="w-full max-w-xl rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl"><div className="flex items-center justify-between"><h2 className="font-display text-2xl font-bold text-[#17333d]">{product ? 'Edit product' : 'Add product'}</h2><button type="button" onClick={onClose} aria-label="Close"><X className="text-slate-400" size={20} /></button></div><div className="mt-5 grid gap-4 sm:grid-cols-2"><input name="name" required defaultValue={product?.name || ''} placeholder="Product name" className="rounded-xl border border-slate-200 px-4 py-3 text-base" /><input name="category" required defaultValue={product?.category || defaultCategory || ''} placeholder="Category" className="rounded-xl border border-slate-200 px-4 py-3 text-base" /><input name="unitCost" required type="number" min="0" step="0.01" defaultValue={product?.unitCost || 0} placeholder="Price" className="rounded-xl border border-slate-200 px-4 py-3 text-base" /><input name="quantity" required type="number" min="0" defaultValue={product?.quantity || 0} placeholder="Stock quantity" className="rounded-xl border border-slate-200 px-4 py-3 text-base" /><input name="reorderLevel" required type="number" min="0" defaultValue={product?.reorderLevel || 0} placeholder="Minimum stock" className="rounded-xl border border-slate-200 px-4 py-3 text-base" /><input name="location" defaultValue={product?.location || ''} placeholder="Location" className="rounded-xl border border-slate-200 px-4 py-3 text-base" /></div><button disabled={saving} className="mt-5 rounded-xl bg-cyan-700 px-5 py-3 text-sm font-bold text-white transition hover:bg-cyan-800">{saving ? 'Saving...' : 'Save product'}</button></form></div>; }
function StockModal({ item, products, type, saving, onClose, onSubmit }) { const [selectedId, setSelectedId] = useState(item?.id || ''); const selected = products.find((product) => product.id === Number(selectedId)) || item; const remaining = selected ? Number(selected.quantity || 0) : 0; const status = remaining === 0 ? 'out_of_stock' : remaining <= Number(selected?.reorderLevel || 0) ? 'low_stock' : 'in_stock'; return <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4"><form onSubmit={onSubmit} className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl"><div className="flex items-center justify-between"><h2 className="font-display text-2xl font-bold text-[#17333d]">{type === 'in' ? 'Stock in' : 'Stock out'}</h2><button type="button" onClick={onClose} aria-label="Close"><X className="text-slate-400" size={20} /></button></div><label className="mt-5 block text-xs font-bold uppercase tracking-[0.16em] text-slate-500">Product</label><select name="itemId" required value={selectedId} onChange={(event) => setSelectedId(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 text-base"><option value="">Select product</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name} · {product.category}</option>)}</select><input type="hidden" name="type" value={type} /><div className="mt-3 flex items-center justify-between rounded-xl bg-cyan-50 px-4 py-3 text-sm"><span className="text-slate-600">Current remaining: <b className="text-slate-800">{remaining}</b></span><StockStatus status={status} /></div><input name="quantity" required min="1" max={type === 'out' ? remaining || undefined : undefined} type="number" placeholder={type === 'out' ? 'Quantity removed' : 'Quantity added'} className="mt-3 w-full rounded-xl border border-slate-200 px-4 py-3 text-base" /><textarea name="note" placeholder="Description / reason" className="mt-3 min-h-24 w-full rounded-xl border border-slate-200 px-4 py-3 text-base" /><button disabled={saving || !selectedId} className="mt-5 rounded-xl bg-cyan-700 px-5 py-3 text-sm font-bold text-white transition hover:bg-cyan-800 disabled:opacity-50">{saving ? 'Saving...' : 'Save movement'}</button></form></div>; }
