import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, BarChart3, Building2, CheckCircle2, CreditCard, Database, Eye, FileText, HardDrive, History, Image as ImageIcon, LifeBuoy, LoaderCircle, RefreshCw, Search, Settings2, ShieldCheck, Trash2, Video, Wallet, X } from 'lucide-react';
import api from '../../lib/api';
import RichTextEditor from '../../components/RichTextEditor';
import OverviewMetricCard from '../../components/OverviewMetricCard';

const sections = [
  ['storage-dashboard', 'Dashboard', BarChart3],
  ['storage-limits', 'Storage Limit Settings', Settings2],
  ['storage-income', 'Income Pay', Wallet],
  ['storage-payments', 'Storage Payments', CreditCard],
  ['storage-included', 'Info Include', CheckCircle2],
  ['storage-optimization', 'Storage Optimization', Trash2],
  ['storage-history', 'Storage History', History],
  ['storage-support', 'Storage Support', LifeBuoy],
];
const categories = [
  ['data', 'Database data', Database, 'School records and structured database data (estimated logical row size).'],
  ['pdf', 'PDF files', FileText, 'PDF files referenced by school records.'],
  ['documents', 'Documents', FileText, 'Office documents and other text files referenced by school records.'],
  ['images', 'Photos and images', ImageIcon, 'Images referenced by school records.'],
  ['video', 'Videos', Video, 'Video files referenced by school records.'],
  ['other', 'Other files', HardDrive, 'Other supported files referenced by school records.'],
];
const periods = ['daily', 'weekly', 'monthly', 'yearly'];
const number = (value) => Number(value || 0).toLocaleString();
const gb = (value) => `${(Number(value || 0) / (1024 ** 3)).toFixed(2)} GB`;
const dateLabel = (value) => value ? new Date(value).toLocaleDateString() : '—';
const currency = (value) => `${number(value)} RWF`;

async function loadStorageSchools(search = '') {
  const schools = [];
  let total = 0;
  let page = 1;
  do {
    const { data } = await api.get('/platform-admin/storage/schools', { params: { page, pageSize: 50, search } });
    schools.push(...(data.schools || []));
    total = Number(data.total || 0);
    page += 1;
  } while (schools.length < total);
  return schools;
}

export default function StorageMonitoringPage({ activePage, onNavigate }) {
  return <div className="space-y-5">
    <section className="rounded-3xl bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] px-6 py-6 text-white shadow-lg sm:px-8">
      <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-teal-200">Platform Administration</p>
      <h2 className="mt-2 font-display text-2xl font-bold sm:text-3xl">Storage Monitoring</h2>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-200">Monitor estimated school storage, configure limits and pricing, review usage history, and record storage payments.</p>
    </section>
    <nav aria-label="Storage Monitoring" className="flex gap-2 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
      {sections.map(([id, label, Icon]) => <button key={id} type="button" onClick={() => onNavigate(id)} className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold transition ${activePage === id ? 'bg-[#0f6a8a] text-white shadow-sm' : 'text-slate-600 hover:bg-cyan-50 hover:text-cyan-900'}`}>
        <Icon size={15} />{label}
      </button>)}
    </nav>
    {activePage === 'storage-dashboard' && <StorageDashboard />}
    {activePage === 'storage-limits' && <StorageLimitSettings />}
    {activePage === 'storage-income' && <StorageIncome />}
    {activePage === 'storage-payments' && <StoragePayments />}
    {activePage === 'storage-included' && <IncludedInfo />}
    {activePage === 'storage-optimization' && <StorageOptimization />}
    {activePage === 'storage-history' && <StorageHistory />}
    {activePage === 'storage-support' && <StorageSupportAdmin />}
  </div>;
}

function ErrorNotice({ children, retry }) {
  return <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"><span>{children}</span>{retry && <button type="button" onClick={retry} className="font-bold underline">Retry</button>}</div>;
}

function Loading() {
  return <div className="grid min-h-32 place-items-center text-xs font-semibold text-slate-500"><span className="flex items-center gap-2"><LoaderCircle size={16} className="animate-spin" />Loading storage data…</span></div>;
}

function StorageDashboard() {
  const [data, setData] = useState(null);
  const [period, setPeriod] = useState('daily');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [viewSchool, setViewSchool] = useState(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const { data: overview } = await api.get('/platform-admin/storage/overview');
      setData(overview);
    } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to load storage monitoring data.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    let active = true;
    api.get('/platform-admin/storage/overview')
      .then(({ data: overview }) => { if (active) setData(overview); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load storage monitoring data.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const summary = data?.summary || {};
  const currentRows = data?.analytics?.[period] || [];
  const totalConfigured = (data?.policies || []).reduce((sum, item) => sum + Number(item.limitBytes || 0), 0);
  const cards = [
    ['Schools below Storage Limit', summary.belowLimit, ShieldCheck, 'emerald'],
    ['Schools above Storage Limit', summary.aboveLimit, AlertTriangle, 'rose'],
    ['Storage Limit set by Super Admin', `${(totalConfigured / (1024 ** 3)).toFixed(2)} GB`, HardDrive, 'cyan'],
    ['Storage Alerts', data?.alerts?.length || 0, AlertTriangle, 'amber'],
  ];
  return <div className="space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><h3 className="font-display text-xl font-bold">Storage overview</h3></div><button type="button" onClick={load} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold hover:border-cyan-500 disabled:opacity-50"><RefreshCw size={14} className={loading ? 'animate-spin' : ''} />Refresh measurements</button></div>
    {error && <ErrorNotice retry={load}>{error}</ErrorNotice>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{cards.map(([label, value, Icon, tone]) => <OverviewMetricCard key={label} label={label} value={loading ? '—' : typeof value === 'number' ? number(value) : value} icon={Icon} tone={tone} loading={loading} />)}</div>
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h3 className="font-display text-base font-bold">Storage Analytics</h3></div><div className="flex rounded-xl bg-slate-100 p-1">{periods.map((item) => <button key={item} type="button" onClick={() => setPeriod(item)} className={`rounded-lg px-3 py-2 text-[10px] font-bold capitalize ${period === item ? 'bg-white text-cyan-900 shadow-sm' : 'text-slate-500'}`}>{item}</button>)}</div></div>
      {loading ? <Loading /> : currentRows.length ? <div className="mt-5 space-y-4">{currentRows.map((school, index) => <div key={school.schoolId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 items-center gap-2"><Donut value={school.usedBytes} max={Number(school.limitBytes) || Number(school.usedBytes) || 1} label={school.schoolName} /><span className="truncate text-xs font-bold text-slate-700"><span className="mr-2 text-slate-400">{index + 1}.</span>{school.schoolName}</span></div>
        <div className="flex items-center gap-2"><span className="text-right text-[10px] font-bold text-slate-600">{gb(school.usedBytes)}</span><button type="button" onClick={() => setViewSchool(school)} aria-label={`View storage details for ${school.schoolName}`} className="rounded-lg bg-cyan-50 p-2 text-cyan-800 hover:bg-cyan-100"><Eye size={15} /></button></div>
        <div className="col-span-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${school.limitBytes && Number(school.usedBytes) > Number(school.limitBytes) ? 'bg-rose-500' : 'bg-cyan-600'}`} style={{ width: `${Math.max(2, Math.min(100, Number(school.usedBytes) * 100 / Math.max(Number(school.limitBytes) || Number(school.usedBytes), 1)))}%` }} /></div>
      </div>)}</div> : <Empty title="No storage measurements" body="Configure storage limits or refresh measurements to start the analytics." />}
    </section>
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 p-4"><h3 className="font-display text-base font-bold">Storage Alerts</h3></div>{loading ? <Loading /> : data?.alerts?.length ? <div className="divide-y divide-slate-100">{data.alerts.map((alert) => <div key={alert.id} className="flex flex-wrap items-center justify-between gap-2 p-4">    <div className="flex items-center gap-3"><span className={`grid h-9 w-9 place-items-center rounded-xl ${alert.alertType === 'over_limit' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'}`}><AlertTriangle size={17} /></span><div><b className="text-xs">{alert.schoolName}</b><p className="mt-1 text-[10px] text-slate-500">{alert.alertType === 'over_limit' ? 'Over storage limit' : 'Reached 80% threshold'} · {dateLabel(alert.createdAt)}</p></div></div><span className="text-xs font-bold">{gb(alert.usedBytes)} / {gb(alert.limitBytes)}</span></div>)}</div> : <Empty title="No storage alerts" />}</section>
    {viewSchool && <StorageSchoolModal school={viewSchool} onClose={() => setViewSchool(null)} />}
  </div>;
}

function Donut({ value, max, label }) {
  const ratio = Math.max(0, Math.min(1, Number(value || 0) / Math.max(1, Number(max || 0))));
  const circumference = 2 * Math.PI * 18;
  return <span role="img" aria-label={`${label}: ${Math.round(ratio * 100)}%`} className="relative block h-11 w-11 shrink-0">
    <svg viewBox="0 0 44 44" className="-rotate-90"><circle cx="22" cy="22" r="18" fill="none" stroke="#e2e8f0" strokeWidth="5" /><circle cx="22" cy="22" r="18" fill="none" stroke="#0e7490" strokeWidth="5" strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={circumference * (1 - ratio)} /></svg>
    <span className="absolute inset-0 grid place-items-center text-[9px] font-black">{Math.round(ratio * 100)}%</span>
  </span>;
}

function StorageLimitSettings() {
  const [schools, setSchools] = useState([]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [limit, setLimit] = useState('');
  const [rate, setRate] = useState('');
  const [isActive, setIsActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    setError('');
    try {
      setSchools(await loadStorageSchools(search));
    } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to load school storage policies.'); }
  }, [search]);
  useEffect(() => {
    let active = true;
    loadStorageSchools(search)
      .then((nextSchools) => { if (active) setSchools(nextSchools); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load school storage policies.'); });
    return () => { active = false; };
  }, [search]);
  function choose(school) {
    setSelected(school); setLimit(school.limitBytes ? (Number(school.limitBytes) / (1024 ** 3)).toFixed(2) : '');
    setRate(school.pricePerGb ?? ''); setIsActive(Boolean(school.isActive)); setNotice(''); setError('');
  }
  async function save(event) {
    event.preventDefault(); if (!selected) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api.put(`/platform-admin/storage/schools/${selected.schoolId}/policy`, { limitGb: Number(limit), pricePerGb: Number(rate), isActive });
      setNotice(isActive ? 'Storage Monitoring is active for this school.' : 'Storage policy saved; monitoring is currently inactive.');
      await load();
    } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to save storage policy.'); }
    finally { setBusy(false); }
  }
  const used = Number(selected?.usedBytes || 0);
  const overageGb = limit && used > Number(limit) * (1024 ** 3) ? Math.ceil((used - Number(limit) * (1024 ** 3)) / (1024 ** 3)) : 0;
  return <div className="grid gap-5 xl:grid-cols-[minmax(250px,.8fr)_minmax(0,1.4fr)]">
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 p-4"><h3 className="font-display text-sm font-bold">Choose a school</h3><label className="relative mt-3 block"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search schools" className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs" /></label></div><div className="max-h-[65vh] overflow-y-auto p-2">{schools.map((school) => <button key={school.schoolId} type="button" onClick={() => choose(school)} className={`mb-1 w-full rounded-xl p-3 text-left ${selected?.schoolId === school.schoolId ? 'bg-cyan-50 ring-1 ring-cyan-200' : 'hover:bg-slate-50'}`}><b className="block truncate text-xs">{school.schoolName}</b><span className="mt-1 block text-[10px] text-slate-500">{gb(school.usedBytes)} used · {school.limitBytes ? `${gb(school.limitBytes)} limit` : 'No limit set'}</span></button>)}</div></section>
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-4"><h3 className="font-display text-base font-bold">Storage limit settings</h3></div>{error && <ErrorNotice retry={load}>{error}</ErrorNotice>}{notice && <SuccessNotice>{notice}</SuccessNotice>}
      {!selected ? <Empty title="Select a school" body="Choose a school to set its storage limit and overage price." /> : <form onSubmit={save} className="space-y-4">
        <div className="rounded-xl bg-cyan-50 p-4"><p className="text-[10px] font-bold uppercase tracking-wide text-cyan-800">Selected school</p><b className="mt-1 block text-sm">{selected.schoolName}</b><p className="mt-1 text-xs text-slate-600">Current measured usage: {gb(used)}</p><p className={`mt-2 inline-flex rounded-full px-2 py-1 text-[9px] font-bold ${selected.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}`}>Monitoring {selected.isActive ? 'active' : 'inactive'}</p></div>
        <label className="grid gap-1.5 text-xs font-bold text-slate-700">Storage limit (GB)<input required min="0.01" step="0.01" type="number" value={limit} onChange={(event) => setLimit(event.target.value)} className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal" /><span className="text-[10px] font-normal text-slate-500">1 GB is measured as 1,073,741,824 bytes.</span></label>
        <label className="grid gap-1.5 text-xs font-bold text-slate-700">Price per excess GB (RWF)<input required min="0" step="1" type="number" value={rate} onChange={(event) => setRate(event.target.value)} className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal" /></label>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900"><b>Current estimate:</b> {overageGb} excess GB × {currency(rate || 0)} = <b>{currency(overageGb * Number(rate || 0))}</b>. Charges are estimated from the monthly peak and rounded up to a whole GB.</div>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-4"><input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} className="mt-0.5" /><span><b className="block text-xs">Activate Storage Monitoring for this school</b><small className="mt-1 block text-[10px] leading-4 text-slate-500">When active, the school’s director/admin can verify access by email OTP, view their usage, and pay storage invoices.</small></span></label>
        <button disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-cyan-800 px-4 py-2.5 text-xs font-bold text-white hover:bg-cyan-900 disabled:opacity-50"><Settings2 size={15} />{busy ? 'Saving…' : 'Save storage policy'}</button>
      </form>}
    </section>
  </div>;
}

function IncludedInfo() {
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { const { data } = await api.get('/platform-admin/storage/included-categories'); setSelected(data.categories || []); }
    catch (requestError) { setError(requestError.response?.data?.error || 'Unable to load storage inclusion settings.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    let active = true;
    api.get('/platform-admin/storage/included-categories')
      .then(({ data }) => { if (active) setSelected(data.categories || []); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load storage inclusion settings.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  function chooseAll(enabled) { setSelected(enabled ? categories.map(([id]) => id) : []); }
  async function save() {
    setBusy(true); setError(''); setNotice('');
    try { await api.put('/platform-admin/storage/included-categories', { categories: selected }); setNotice('Storage information selection saved for all schools.'); }
    catch (requestError) { setError(requestError.response?.data?.error || 'Unable to save storage information selection.'); }
    finally { setBusy(false); }
  }
  if (loading) return <Loading />;
  return <section className="max-w-4xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="flex items-start gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-cyan-50 text-cyan-800"><Database size={19} /></span><div><h3 className="font-display text-lg font-bold">Information counted as storage</h3></div></div>
    {error && <div className="mt-4"><ErrorNotice retry={load}>{error}</ErrorNotice></div>}{notice && <div className="mt-4"><SuccessNotice>{notice}</SuccessNotice></div>}
    <div className="mt-5 flex flex-wrap gap-2"><button type="button" onClick={() => chooseAll(true)} className="rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-2 text-[10px] font-bold text-cyan-900">All info</button><button type="button" onClick={() => chooseAll(false)} className="rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-bold text-slate-600">Not all — choose items</button></div>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">{categories.map(([id, label, Icon, description]) => <label key={id} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition ${selected.includes(id) ? 'border-cyan-300 bg-cyan-50/60' : 'border-slate-200 hover:bg-slate-50'}`}><input type="checkbox" checked={selected.includes(id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, id] : current.filter((item) => item !== id))} className="mt-1" /><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white text-cyan-800"><Icon size={17} /></span><span><b className="block text-xs">{label}</b><small className="mt-1 block text-[10px] leading-4 text-slate-500">{description}</small></span></label>)}</div>
    <div className="mt-5 flex flex-wrap items-center justify-between gap-3"><p className="text-[10px] text-slate-500">{selected.length} of {categories.length} categories included</p><button type="button" disabled={busy || !selected.length} onClick={save} className="rounded-xl bg-cyan-800 px-4 py-2.5 text-xs font-bold text-white hover:bg-cyan-900 disabled:opacity-50">{busy ? 'Saving…' : 'Save inclusion settings'}</button></div>
  </section>;
}

function StorageIncome() {
  const [period, setPeriod] = useState('monthly');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [school, setSchool] = useState(null);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { const { data: result } = await api.get('/platform-admin/storage/income', { params: { period } }); setData(result); }
    catch (requestError) { setError(requestError.response?.data?.error || 'Unable to load storage income.'); }
    finally { setLoading(false); }
  }, [period]);
  useEffect(() => {
    let active = true;
    api.get('/platform-admin/storage/income', { params: { period } })
      .then(({ data: result }) => { if (active) setData(result); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load storage income.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [period]);
  const received = data?.received || [];
  const outstanding = data?.outstanding || [];
  const dates = [...new Set([...received, ...outstanding].map((item) => item.date))].sort();
  const series = dates.map((date) => ({
    date,
    received: Number(received.find((item) => item.date === date)?.amount || 0),
    due: Number(outstanding.find((item) => item.date === date)?.amountDue || 0),
  }));
  const max = Math.max(1, ...series.flatMap((item) => [item.received, item.due]));
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-display text-xl font-bold">Income Pay</h3></div><div className="flex rounded-xl bg-slate-100 p-1">{periods.map((item) => <button key={item} type="button" onClick={() => setPeriod(item)} className={`rounded-lg px-3 py-2 text-[10px] font-bold capitalize ${period === item ? 'bg-white text-cyan-900 shadow-sm' : 'text-slate-500'}`}>{item}</button>)}</div></div>
    {error && <ErrorNotice retry={load}>{error}</ErrorNotice>}
    <div className="grid gap-3 sm:grid-cols-3"><Metric label={`Income received (${period})`} value={currency(data?.totals?.amountReceived)} icon={Wallet} tone="emerald" loading={loading} /><Metric label={`Amount due (${period})`} value={currency(data?.totals?.amountDue)} icon={AlertTriangle} tone="amber" loading={loading} /><Metric label="Schools with a payment" value={number(data?.totals?.payingSchools)} icon={Building2} tone="cyan" loading={loading} /></div>
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h3 className="font-display text-sm font-bold">Storage billing · {period}</h3><div className="mt-3 flex flex-wrap gap-4 text-[10px] font-bold"><span className="inline-flex items-center gap-2 text-emerald-800"><i className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />Income received</span><span className="inline-flex items-center gap-2 text-amber-800"><i className="h-2.5 w-2.5 rounded-sm bg-amber-500" />Amount due</span></div>{loading ? <Loading /> : series.length ? <div className="mt-5 flex min-h-48 items-end gap-2 overflow-x-auto border-b border-slate-200 pb-2">{series.map((item) => <div key={item.date} className="flex min-w-12 flex-1 flex-col items-center justify-end gap-2"><div className="flex h-36 w-full max-w-12 items-end justify-center gap-1"><div title={`Received: ${currency(item.received)}`} className="w-1/2 rounded-t-md bg-emerald-500" style={{ height: `${item.received ? Math.max(4, item.received * 130 / max) : 0}px` }} /><div title={`Due: ${currency(item.due)}`} className="w-1/2 rounded-t-md bg-amber-500" style={{ height: `${item.due ? Math.max(4, item.due * 130 / max) : 0}px` }} /></div><span className="text-[9px] text-slate-500">{dateLabel(item.date)}</span></div>)}</div> : <Empty title="No billing activity" body="Due amounts will appear after invoices are generated; received income appears after payments are recorded." />}</section>
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 p-4"><h3 className="font-display text-sm font-bold">School billing status</h3><p className="mt-1 text-[10px] text-slate-500">Received totals reflect the selected period; the outstanding balance is for the current month. Click a school to review invoices and record a verified payment.</p></div>{loading ? <Loading /> : data?.schools?.length ? <div className="divide-y divide-slate-100">{data.schools.map((item) => <button key={item.schoolId} type="button" onClick={() => setSchool(item)} className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50"><span><b className="block text-xs">{item.schoolName}</b><small className="mt-1 block text-[10px] text-slate-500">Current month due {currency(item.amountDue)}</small></span><span className="text-right"><b className="block text-xs text-emerald-800">{currency(item.amountReceived)}</b><small className="text-[10px] text-slate-500">received ({period})</small></span></button>)}</div> : <Empty title="No school billing records" body="Storage invoices appear after a limit and price are configured." />}</section>
    {school && <BillingModal school={school} onClose={() => setSchool(null)} onSaved={load} />}
  </div>;
}

function StoragePayments() {
  const [search, setSearch] = useState('');
  const [payments, setPayments] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const { data } = await api.get('/platform-admin/storage/payments', { params: { page: 1, pageSize: 50, search } });
      setPayments(data.payments || []); setTotal(Number(data.total || 0));
    } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to load storage payments.'); }
    finally { setLoading(false); }
  }, [search]);
  useEffect(() => {
    let active = true;
    api.get('/platform-admin/storage/payments', { params: { page: 1, pageSize: 50, search } })
      .then(({ data }) => {
        if (active) {
          setPayments(data.payments || []);
          setTotal(Number(data.total || 0));
        }
      })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load storage payments.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [search]);
  const totalReceived = payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  return <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-100 p-4 sm:p-5"><div><h3 className="font-display text-lg font-bold">Storage payments received</h3></div><label className="relative block"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search school or reference" className="h-10 w-64 rounded-xl border border-slate-200 pl-9 pr-3 text-xs" /></label></div>
    <p className="border-b border-cyan-100 bg-cyan-50 px-4 py-3 text-[10px] leading-4 text-cyan-950">Collection and settlement are handled by the Africa’s Talking merchant product configured on the backend (AFRICASTALKING_PRODUCT_NAME). Set or change the actual payout account with Africa’s Talking; FKAMS does not store merchant credentials or route funds to an arbitrary account number.</p>
    <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2"><Metric label="Payment records" value={number(total)} icon={CreditCard} tone="cyan" loading={loading} /><Metric label="Received in this list" value={currency(totalReceived)} icon={Wallet} tone="emerald" loading={loading} /></div>
    {error && <div className="p-4"><ErrorNotice retry={load}>{error}</ErrorNotice></div>}
    {loading ? <Loading /> : payments.length ? <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left"><thead className="bg-slate-50 text-[10px] uppercase text-slate-500"><tr><th className="px-4 py-3">School</th><th className="px-4 py-3">Amount received</th><th className="px-4 py-3">Payer phone</th><th className="px-4 py-3">Provider/reference</th><th className="px-4 py-3">Date</th></tr></thead><tbody className="divide-y divide-slate-100 text-xs">{payments.map((payment) => <tr key={payment.id}><td className="px-4 py-3 font-bold">{payment.schoolName}</td><td className="px-4 py-3 font-bold text-emerald-800">{currency(payment.amount)}</td><td className="px-4 py-3">{payment.phoneNumber || 'Manual record'}</td><td className="px-4 py-3"><span className="block">{payment.reference}</span>{payment.providerTransactionId && <small className="text-[9px] text-slate-500">AT: {payment.providerTransactionId}</small>}</td><td className="px-4 py-3">{dateLabel(payment.paidAt)}</td></tr>)}</tbody></table></div> : <div className="p-4"><Empty title="No storage payments yet" body="Confirmed mobile-money receipts and manually recorded payments will appear here." /></div>}
  </section>;
}

function StorageSupportAdmin() {
  const [support, setSupport] = useState([]);
  const [requests, setRequests] = useState([]);
  const [form, setForm] = useState({ resourceType: 'video', title: '', videoUrl: '', supportPhone: '', contentHtml: '' });
  const [editingId, setEditingId] = useState(null);
  const [activeTab, setActiveTab] = useState('resources');
  const [replyDrafts, setReplyDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const loadSupport = useCallback(async () => {
    setLoading(true); setError('');
    try { const { data } = await api.get('/platform-admin/storage/support'); setSupport(data.support || []); }
    catch (requestError) { setError(requestError.response?.data?.error || 'Unable to load storage support content.'); }
    finally { setLoading(false); }
  }, []);
  const loadRequests = useCallback(async () => {
    setLoading(true); setError('');
    try { const { data } = await api.get('/platform-admin/storage/support-requests'); setRequests(data.requests || []); }
    catch (requestError) { setError(requestError.response?.data?.error || 'Unable to load support requests.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    let active = true;
    api.get('/platform-admin/storage/support')
      .then(({ data }) => { if (active) setSupport(data.support || []); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load storage support content.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  async function saveResource(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const request = editingId
        ? api.put(`/platform-admin/storage/support/${editingId}`, form)
        : api.post('/platform-admin/storage/support', form);
      await request;
      setForm({ resourceType: 'video', title: '', videoUrl: '', supportPhone: '', contentHtml: '' });
      setEditingId(null);
      setNotice(form.resourceType === 'article'
        ? `Support guide ${editingId ? 'updated' : 'published'}.`
        : `Support video ${editingId ? 'updated' : 'added and published'}.`);
      await loadSupport();
    } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to save this support resource.'); }
    finally { setBusy(false); }
  }
  async function setPublished(item, isPublished) {
    setError('');
    try { await api.patch(`/platform-admin/storage/support/${item.id}`, { isPublished }); await loadSupport(); }
    catch (requestError) { setError(requestError.response?.data?.error || 'Unable to update this support video.'); }
  }
  async function remove(item) {
    setError('');
    try { await api.delete(`/platform-admin/storage/support/${item.id}`); setNotice('Support resource deleted.'); await loadSupport(); }
    catch (requestError) { setError(requestError.response?.data?.error || 'Unable to delete this support video.'); }
  }
  async function updateRequest(item, status, adminReply = '') {
    setBusy(true); setError(''); setNotice('');
    try {
      await api.patch(`/platform-admin/storage/support-requests/${item.id}`, { status, adminReply });
      setNotice(status === 'answered' ? 'Reply sent to the school leader.' : 'Support request status updated.');
      await loadRequests();
    } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to update this support request.'); }
    finally { setBusy(false); }
  }
  function editResource(item) {
    setEditingId(item.id);
    setForm({
      resourceType: item.resourceType || 'video',
      title: item.title,
      videoUrl: item.videoUrl || '',
      supportPhone: item.supportPhone || '',
      contentHtml: item.contentHtml || '',
    });
    setNotice('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  const refresh = activeTab === 'requests' ? loadRequests : loadSupport;
  return <div className="space-y-4">
    <nav aria-label="Storage support administration" className="flex gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
      {['resources', 'requests'].map((tab) => <button key={tab} type="button" onClick={() => { setActiveTab(tab); setError(''); setNotice(''); if (tab === 'requests') void loadRequests(); }} className={`rounded-xl px-4 py-2.5 text-xs font-bold capitalize ${activeTab === tab ? 'bg-cyan-800 text-white' : 'text-slate-600 hover:bg-cyan-50'}`}>{tab === 'resources' ? 'Guides & videos' : `Help requests${requests.length ? ` (${requests.filter((item) => item.status === 'open').length} open)` : ''}`}</button>)}
    </nav>
    {error && <ErrorNotice retry={refresh}>{error}</ErrorNotice>}
    {notice && <SuccessNotice>{notice}</SuccessNotice>}
    {activeTab === 'resources' ? <div className="grid gap-5 xl:grid-cols-[minmax(280px,.8fr)_minmax(0,1.2fr)]">
      <form onSubmit={saveResource} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div><h3 className="font-display text-lg font-bold">{editingId ? 'Edit support resource' : 'Storage Support'}</h3></div>
        <div className="flex gap-2 rounded-xl bg-slate-100 p-1">{[['video', 'Video'], ['article', 'Write a guide']].map(([type, label]) => <button key={type} type="button" onClick={() => setForm({ ...form, resourceType: type })} className={`flex-1 rounded-lg px-3 py-2 text-xs font-bold ${form.resourceType === type ? 'bg-white text-cyan-900 shadow-sm' : 'text-slate-600'}`}>{label}</button>)}</div>
        <label className="grid gap-1.5 text-xs font-bold">Title<input required maxLength="180" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal" /></label>
        {form.resourceType === 'video' ? <label className="grid gap-1.5 text-xs font-bold">Video URL (HTTPS)<input required type="url" pattern="https://.*" placeholder="https://…" value={form.videoUrl} onChange={(event) => setForm({ ...form, videoUrl: event.target.value })} className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal" /><small className="font-normal text-slate-500">Use a direct MP4 link or a secure video page URL.</small></label> : <div className="space-y-1.5"><p className="text-xs font-bold">Guide content</p><RichTextEditor label="Storage support guide" minHeight={360} value={form.contentHtml} onChange={(contentHtml) => setForm((current) => ({ ...current, contentHtml }))} /><small className="text-[10px] text-slate-500">Supports headings, text styles, fonts, colors, tables, links and resizable images.</small></div>}
        <label className="grid gap-1.5 text-xs font-bold">Support phone<input maxLength="30" type="tel" placeholder="+250…" value={form.supportPhone} onChange={(event) => setForm({ ...form, supportPhone: event.target.value })} className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal" /></label>
        <div className="flex flex-wrap gap-2"><button disabled={busy} className="rounded-xl bg-cyan-800 px-4 py-3 text-xs font-bold text-white hover:bg-cyan-900 disabled:opacity-50">{busy ? 'Saving…' : editingId ? 'Save changes' : form.resourceType === 'article' ? 'Publish guide' : 'Add support video'}</button>{editingId && <button type="button" onClick={() => { setEditingId(null); setForm({ resourceType: 'video', title: '', videoUrl: '', supportPhone: '', contentHtml: '' }); }} className="rounded-xl border border-slate-200 px-4 py-3 text-xs font-bold">Cancel edit</button>}</div>
      </form>
      <section className="space-y-3">{loading ? <Loading /> : support.length ? support.map((item) => <article key={item.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><span className="text-[9px] font-extrabold uppercase tracking-wide text-cyan-800">{item.resourceType === 'article' ? 'Written guide' : 'Video'}</span><h4 className="mt-1 text-sm font-bold">{item.title}</h4>{item.resourceType === 'article' ? <div className="prose prose-sm mt-3 max-h-60 max-w-none overflow-auto rounded-xl bg-slate-50 p-4" dangerouslySetInnerHTML={{ __html: item.contentHtml || '' }} /> : <><a href={item.videoUrl} target="_blank" rel="noreferrer" className="mt-1 block truncate text-xs text-cyan-800 underline">{item.videoUrl}</a><p className="mt-2 text-xs text-slate-500">Support: {item.supportPhone || 'No phone provided'}</p></>}</div><span className={`rounded-full px-2 py-1 text-[9px] font-bold ${item.isPublished ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{item.isPublished ? 'Published' : 'Hidden'}</span></div>
        <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => editResource(item)} className="rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-bold">Edit</button><button type="button" onClick={() => void setPublished(item, !item.isPublished)} className="rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-bold">{item.isPublished ? 'Hide' : 'Publish'}</button><button type="button" onClick={() => void remove(item)} className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[10px] font-bold text-rose-800">Delete</button></div>
      </article>) : <Empty title="No support guides or videos yet" body="Write a guide or add a video to help school leaders." />}</section>
    </div> : <section className="space-y-3"><div className="flex items-center justify-between gap-2"><h3 className="font-display text-base font-bold">Messages from school leaders</h3><button type="button" onClick={() => void loadRequests()} disabled={loading} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-bold disabled:opacity-50"><RefreshCw size={12} className={loading ? 'animate-spin' : ''} />Refresh</button></div>{loading ? <Loading /> : requests.length ? requests.map((item) => <article key={item.id} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-sm font-bold">{item.subject}</h3><p className="mt-1 text-[10px] text-slate-500">{item.schoolName} · {item.requesterName} · {item.requesterEmail} · {dateLabel(item.createdAt)}</p></div><span className={`rounded-full px-2.5 py-1 text-[9px] font-bold ${item.status === 'open' ? 'bg-amber-50 text-amber-800' : item.status === 'answered' ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>{item.status.replace('_', ' ')}</span></div>
      <p className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-700">{item.message}</p>
      {item.adminReply && <div className="rounded-xl border border-cyan-100 bg-cyan-50 p-3"><p className="text-[9px] font-extrabold uppercase tracking-wide text-cyan-900">Your previous reply</p><p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-slate-700">{item.adminReply}</p></div>}
      <label className="grid gap-1.5 text-[10px] font-bold">Reply to school<textarea rows="3" maxLength="10000" value={replyDrafts[item.id] ?? item.adminReply ?? ''} onChange={(event) => setReplyDrafts({ ...replyDrafts, [item.id]: event.target.value })} placeholder="Write a helpful response…" className="rounded-xl border border-slate-200 p-3 text-xs font-normal" /></label>
      <div className="flex flex-wrap gap-2"><button type="button" disabled={busy || !(replyDrafts[item.id] ?? item.adminReply ?? '').trim()} onClick={() => void updateRequest(item, 'answered', replyDrafts[item.id] ?? item.adminReply)} className="rounded-lg bg-cyan-800 px-3 py-2 text-[10px] font-bold text-white disabled:opacity-50">Send reply</button>{item.status !== 'in_progress' && <button type="button" disabled={busy} onClick={() => void updateRequest(item, 'in_progress')} className="rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-bold">Mark in progress</button>}{item.status !== 'closed' && <button type="button" disabled={busy} onClick={() => void updateRequest(item, 'closed')} className="rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-bold">Close request</button>}</div>
    </article>) : <Empty title="No help requests" body="Messages from school leaders will appear here." />}</section>}
  </div>;
}

function BillingModal({ school, onClose, onSaved }) {
  const [detail, setDetail] = useState(null);
  const [invoiceId, setInvoiceId] = useState('');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { const { data } = await api.get(`/platform-admin/storage/schools/${school.schoolId}`); setDetail(data); }
    catch (requestError) { setError(requestError.response?.data?.error || 'Unable to load school invoices.'); }
  }, [school.schoolId]);
  useEffect(() => {
    let active = true;
    api.get(`/platform-admin/storage/schools/${school.schoolId}`)
      .then(({ data }) => { if (active) setDetail(data); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load school invoices.'); });
    return () => { active = false; };
  }, [school.schoolId]);
  async function recordPayment(event) {
    event.preventDefault(); if (!invoiceId) return;
    setBusy(true); setError('');
    try {
      await api.post(`/platform-admin/storage/invoices/${invoiceId}/payments`, { amount: Number(amount), reference });
      setAmount(''); setReference(''); setInvoiceId('');
      await load(); await onSaved();
    } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to record storage payment.'); }
    finally { setBusy(false); }
  }
  return <Dialog title={`Storage billing · ${school.schoolName}`} onClose={onClose}>
    {error && <ErrorNotice>{error}</ErrorNotice>}
    {!detail ? <Loading /> : <>
      <div className="space-y-2">{detail.invoices.length ? detail.invoices.map((invoice) => {
        const balance = Math.max(0, Number(invoice.amountDue) - Number(invoice.amountPaid));
        return <article key={invoice.id} className="rounded-xl border border-slate-200 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><b className="text-xs">{dateLabel(invoice.billingPeriod)}</b><span className={`rounded-full px-2 py-1 text-[9px] font-bold ${invoice.paymentStatus === 'paid' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{invoice.paymentStatus}</span></div><p className="mt-2 text-[10px] text-slate-500">Peak usage {gb(invoice.peakUsedBytes)} · {number(invoice.overageGb)} excess GB</p><p className="mt-1 text-xs">Due {currency(invoice.amountDue)} · Paid {currency(invoice.amountPaid)} · Balance <b>{currency(balance)}</b></p>{balance > 0 && <button type="button" onClick={() => { setInvoiceId(String(invoice.id)); setAmount(String(balance)); }} className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-[10px] font-bold text-emerald-800">Record payment</button>}</article>;
      }) : <Empty title="No invoices" body="An invoice will be created when the school is over its configured storage limit." />}</div>
      {invoiceId && <form onSubmit={recordPayment} className="mt-4 space-y-3 rounded-xl bg-slate-50 p-3"><h4 className="text-xs font-bold">Record verified payment</h4><label className="grid gap-1 text-[10px] font-semibold">Amount (RWF)<input required min="0.01" step="0.01" type="number" value={amount} onChange={(event) => setAmount(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs" /></label><label className="grid gap-1 text-[10px] font-semibold">Payment reference (optional)<input maxLength="180" value={reference} onChange={(event) => setReference(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs" /></label><button disabled={busy} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Confirm payment recorded'}</button></form>}
    </>}
  </Dialog>;
}

function StorageOptimization() {
  const [schools, setSchools] = useState([]);
  const [schoolId, setSchoolId] = useState('');
  const [data, setData] = useState(null);
  const [selectedFiles, setSelectedFiles] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const loadOptimization = useCallback(async () => {
    if (!schoolId) { setData(null); return; }
    setLoading(true); setError('');
    try {
      const { data: result } = await api.get(`/platform-admin/storage/schools/${schoolId}/optimization`);
      setData(result);
      setSelectedFiles({});
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to analyze school storage.');
    } finally { setLoading(false); }
  }, [schoolId]);
  useEffect(() => {
    loadStorageSchools()
      .then(setSchools)
      .catch((requestError) => setError(requestError.response?.data?.error || 'Unable to load school list.'))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    let active = true;
    if (!schoolId) return () => { active = false; };
    api.get(`/platform-admin/storage/schools/${schoolId}/optimization`)
      .then(({ data: result }) => {
        if (active) {
          setData(result);
          setSelectedFiles({});
        }
      })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to analyze school storage.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [schoolId]);
  function toggleFile(file, kind) {
    setSelectedFiles((current) => {
      const next = { ...current };
      if (next[file.filename]) delete next[file.filename];
      else next[file.filename] = { filename: file.filename, kind };
      return next;
    });
  }
  async function quarantineSelected() {
    const files = Object.values(selectedFiles);
    if (!files.length || !window.confirm(`Move ${files.length} selected file${files.length === 1 ? '' : 's'} to quarantine? Database records will remain, but the files will be unavailable until restored.`)) return;
    setBusy(true); setError(''); setNotice('');
    const quarantined = [];
    try {
      for (const file of files) {
        await api.post(`/platform-admin/storage/schools/${schoolId}/optimization/quarantine`, file);
        quarantined.push(file.filename);
      }
      setSelectedFiles({});
      setNotice(`${quarantined.length} file${quarantined.length === 1 ? '' : 's'} moved to quarantine. School records were preserved.`);
      await loadOptimization();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to move the selected file to quarantine.');
      if (quarantined.length) {
        setSelectedFiles((current) => Object.fromEntries(Object.entries(current).filter(([filename]) => !quarantined.includes(filename))));
        setNotice(`${quarantined.length} file${quarantined.length === 1 ? '' : 's'} moved to quarantine before the next file failed.`);
        await loadOptimization();
      }
    } finally { setBusy(false); }
  }
  async function restoreQuarantinedFile(file) {
    setBusy(true); setError(''); setNotice('');
    try {
      const { data: result } = await api.post(`/platform-admin/storage/schools/${schoolId}/optimization/quarantine/${file.id}/restore`);
      setNotice(result.message || 'File restored.');
      await loadOptimization();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to restore this file.');
    } finally { setBusy(false); }
  }
  const optimization = data?.optimization;
  const renderFile = (file, kind, description) => {
    const selected = Boolean(selectedFiles[file.filename]);
    return <div key={`${kind}-${file.filename}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <label className={`flex min-w-0 flex-1 items-start gap-3 ${file.canQuarantine ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}>
        <input type="checkbox" checked={selected} disabled={busy || !file.canQuarantine} onChange={() => toggleFile(file, kind)} className="mt-0.5" />
        <span className="min-w-0"><b className="block truncate text-xs">{file.filename}</b><small className="mt-1 block text-[10px] capitalize text-slate-500">{file.category} · modified {dateLabel(file.modifiedAt)} · {description}</small>{!file.canQuarantine && <small className="mt-1 block text-[10px] font-semibold text-amber-700">{kind === 'duplicate' && !file.isRedundantDuplicate ? 'Kept as the original copy.' : 'Referenced by another school; cannot be quarantined.'}</small>}</span>
      </label>
      <span className="text-xs font-bold">{gb(file.bytes)}</span>
    </div>;
  };
  return <div className="space-y-5">
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex flex-wrap items-end justify-between gap-3"><div><h3 className="font-display text-lg font-bold">Storage Optimization</h3><p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">Select large files or redundant duplicate copies to move to quarantine. Database records are preserved; restore a file at any time.</p></div><label className="grid gap-1 text-[10px] font-bold text-slate-600">School<select value={schoolId} onChange={(event) => { setSchoolId(event.target.value); setSelectedFiles({}); setNotice(''); }} className="min-w-64 rounded-xl border border-slate-200 px-3 py-2.5 text-xs"><option value="">Select a school</option>{schools.map((school) => <option key={school.schoolId} value={school.schoolId}>{school.schoolName}</option>)}</select></label></div></section>
    {error && <ErrorNotice retry={loadOptimization}>{error}</ErrorNotice>}
    {notice && <SuccessNotice>{notice}</SuccessNotice>}
    {schoolId && (loading ? <Loading /> : optimization && <>
      <div className="grid gap-3 sm:grid-cols-3"><Metric label="Largest referenced files" value={number(optimization.largestFiles.length)} icon={HardDrive} tone="cyan" /><Metric label="Duplicate files" value={number(optimization.duplicateFileCount)} icon={ImageIcon} tone="amber" /><Metric label="Potential duplicate space" value={gb(optimization.duplicateBytes)} icon={Database} tone="violet" /></div>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4"><div><h4 className="font-display text-sm font-bold">Largest files</h4><p className="mt-1 text-[10px] text-slate-500">Files are ordered by size; select only those you intend to move.</p></div><button type="button" disabled={busy || !Object.keys(selectedFiles).length} onClick={quarantineSelected} className="rounded-xl bg-rose-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-rose-800 disabled:opacity-50">{busy ? 'Moving…' : `Move selected to quarantine (${Object.keys(selectedFiles).length})`}</button></div>
        {optimization.largestFiles.length ? <div className="divide-y divide-slate-100">{optimization.largestFiles.map((file) => renderFile(file, 'large', 'Large file'))}</div> : <Empty title="No referenced files found" body="Storage files will be listed when school database records reference local uploads." />}
      </section>
      {!!optimization.duplicateFiles?.length && <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 p-4"><h4 className="font-display text-sm font-bold">Exact duplicate files</h4><p className="mt-1 text-[10px] text-slate-500">Only redundant copies can be selected; the first copy is kept.</p></div><div className="divide-y divide-slate-100">{optimization.duplicateFiles.map((file) => renderFile(file, 'duplicate', file.isRedundantDuplicate ? `Duplicate of ${file.duplicateOf}` : 'Original copy'))}</div></section>}
      {!!data.quarantinedFiles?.length && <section className="overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-sm"><div className="border-b border-amber-100 p-4"><h4 className="font-display text-sm font-bold">Quarantined files</h4><p className="mt-1 text-[10px] text-slate-500">The school database references remain unchanged. Restore a file to make its upload available again.</p></div><div className="divide-y divide-slate-100">{data.quarantinedFiles.map((file) => <div key={file.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"><span><b className="block text-xs">{file.originalFilename}</b><small className="mt-1 block text-[10px] capitalize text-slate-500">{file.category} · {gb(file.fileSize)} · moved {dateLabel(file.quarantinedAt)}</small></span><button type="button" disabled={busy} onClick={() => restoreQuarantinedFile(file)} className="rounded-lg bg-emerald-50 px-3 py-2 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50">{busy ? 'Restoring…' : 'Restore file'}</button></div>)}</div></section>}
      <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-900"><b>Important:</b> moving an upload to quarantine can make it unavailable in school records until it is restored. Files referenced by another school cannot be moved. Unused-file detection is unavailable; no files are removed automatically.</p>
    </>)}
  </div>;
}

function StorageHistory() {
  const [schools, setSchools] = useState([]);
  const [schoolId, setSchoolId] = useState('');
  const [period, setPeriod] = useState('daily');
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    loadStorageSchools()
      .then(setSchools)
      .catch((requestError) => setError(requestError.response?.data?.error || 'Unable to load schools.'))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (!schoolId) return;
    let active = true;
    api.get(`/platform-admin/storage/schools/${schoolId}/history`, { params: { period } })
      .then(({ data }) => { if (active) setHistory(data.history || []); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load storage history.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [schoolId, period]);
  const max = Math.max(1, ...history.map((item) => Number(item.usedBytes)));
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex flex-wrap items-end justify-between gap-3"><div><h3 className="font-display text-lg font-bold">Storage History</h3></div><div className="flex flex-wrap gap-2"><select aria-label="Select school" value={schoolId} onChange={(event) => { setError(''); setLoading(true); setSchoolId(event.target.value); }} className="rounded-xl border border-slate-200 px-3 py-2.5 text-xs"><option value="">Select a school</option>{schools.map((school) => <option key={school.schoolId} value={school.schoolId}>{school.schoolName}</option>)}</select><select aria-label="Storage history interval" value={period} onChange={(event) => { setError(''); setLoading(true); setPeriod(event.target.value); }} className="rounded-xl border border-slate-200 px-3 py-2.5 text-xs">{periods.map((item) => <option key={item} value={item}>{item}</option>)}</select></div></div>
    {error && <div className="mt-4"><ErrorNotice>{error}</ErrorNotice></div>}
    {!schoolId ? <div className="mt-5"><Empty title="Select a school" body="Choose a school and time interval to view its storage history." /></div> : loading ? <Loading /> : history.length ? <div className="mt-6 flex min-h-56 items-end gap-1 overflow-x-auto border-b border-slate-200 pb-2">{history.map((item) => <div key={item.date} title={`${dateLabel(item.date)} · ${gb(item.usedBytes)}`} className="flex min-w-6 flex-1 flex-col items-center justify-end gap-2"><div className="w-full max-w-10 rounded-t-md bg-gradient-to-t from-cyan-700 to-teal-400" style={{ height: `${Math.max(4, Number(item.usedBytes) * 180 / max)}px` }} /><span className="whitespace-nowrap text-[8px] text-slate-500">{dateLabel(item.date)}</span></div>)}</div> : <div className="mt-5"><Empty title="No history yet" body="A daily snapshot will appear after storage monitoring runs." /></div>}
  </section>;
}

function StorageSchoolModal({ school, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api.get(`/platform-admin/storage/schools/${school.schoolId}`)
      .then(({ data: response }) => { if (active) setData(response); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load storage breakdown.'); });
    return () => { active = false; };
  }, [school.schoolId]);
  return <Dialog title={`Storage details · ${school.schoolName}`} onClose={onClose}>{error && <ErrorNotice>{error}</ErrorNotice>}{!data ? <Loading /> : <><div className="grid gap-2 sm:grid-cols-2"><Metric label="Current usage" value={gb(data.school.usedBytes)} icon={HardDrive} tone="cyan" /><Metric label="Storage limit" value={data.school.limitBytes ? gb(data.school.limitBytes) : 'Not set'} icon={ShieldCheck} tone="emerald" /></div><p className="mt-3 text-[10px] text-slate-500">Last measured: {dateLabel(data.school.measuredAt)} · {number(data.school.fileCount)} referenced files</p><div className="mt-4 space-y-2">{categories.map(([id, label, Icon]) => <div key={id} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3"><span className="flex items-center gap-2 text-xs font-semibold"><Icon size={14} className="text-cyan-700" />{label}</span><span className="text-right text-xs font-bold">{gb(data.school.breakdown?.[id]?.bytes)}<small className="ml-2 text-[9px] font-normal text-slate-500">{number(data.school.breakdown?.[id]?.count)} items</small></span></div>)}</div></>}</Dialog>;
}

function Metric({ label, value, icon: Icon, tone = 'cyan', loading = false }) {
  const tones = { cyan: 'bg-cyan-50 text-cyan-800', emerald: 'bg-emerald-50 text-emerald-800', amber: 'bg-amber-50 text-amber-800', violet: 'bg-violet-50 text-violet-800' };
  return <article className="rounded-xl border border-slate-200 bg-white p-4"><span className={`grid h-9 w-9 place-items-center rounded-lg ${tones[tone] || tones.cyan}`}><Icon size={17} /></span><p className="mt-3 text-[10px] font-semibold text-slate-500">{label}</p><b className="mt-1 block truncate text-lg">{loading ? '—' : value}</b></article>;
}

function Empty({ title, body }) {
  return <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center"><p className="text-xs font-bold text-slate-700">{title}</p><p className="mt-1 text-[10px] leading-4 text-slate-500">{body}</p></div>;
}

function SuccessNotice({ children }) {
  return <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">{children}</div>;
}

function Dialog({ title, onClose, children }) {
  return <div className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-slate-950/50 p-3 sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section role="dialog" aria-modal="true" aria-label={title} className="my-auto max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6"><div className="mb-5 flex items-center justify-between gap-3"><h2 className="font-display text-lg font-bold">{title}</h2><button type="button" onClick={onClose} aria-label="Close dialog" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button></div>{children}</section></div>;
}
