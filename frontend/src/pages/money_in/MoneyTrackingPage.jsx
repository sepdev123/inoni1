import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, BarChart3, BellRing, CheckCircle2, ChevronLeft, ChevronRight, CircleDollarSign, Download, LoaderCircle, Phone, RefreshCw, Save, Search, TrendingUp, Users, Wallet, X } from 'lucide-react';
import ChartPair from '../../components/ChartPair';
import api from '../../lib/api';

const money = (amount) => `${Number(amount || 0).toLocaleString()} RWF`;

function ChartCard({ id, title, description, icon: Icon, children }) {
  return (
    <section id={id} className="scroll-mt-6 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_24px_rgba(15,23,42,0.045)] sm:p-6">
      <div className="mb-5 flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-800"><Icon size={19} /></span>
        <div><h2 className="font-display text-base font-bold text-slate-900">{title}</h2><p className="mt-1 text-xs leading-5 text-slate-500">{description}</p></div>
      </div>
      {children}
    </section>
  );
}

function PaymentStatusBars({ below, meeting }) {
  const total = below + meeting;
  return <div className="space-y-4">
    {[
      ['Below target', below, '#f0444d'],
      ['At or above target', meeting, '#16b79c'],
    ].map(([label, value, color]) => <div key={label}>
      <div className="mb-1.5 flex justify-between text-xs"><span className="font-semibold text-slate-700">{label}</span><strong className="text-slate-900">{value}</strong></div>
      <div className="h-3 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${total ? value / total * 100 : 0}%`, backgroundColor: color }} /></div>
    </div>)}
    {!total && <p className="text-center text-xs text-slate-500">Set a threshold to view payment progress.</p>}
  </div>;
}

function CategoryChart({ trend }) {
  const totals = useMemo(() => {
    const byCategory = new Map();
    for (const item of trend) {
      byCategory.set(item.category, (byCategory.get(item.category) || 0) + Number(item.amount || 0));
    }
    return [
      ['school-fees', 'School Fees'],
      ['school-feeding', 'School Feeding'],
      ['school-material', 'School Material'],
      ['transport', 'Transport'],
    ].map(([category, label]) => ({ category, label, amount: byCategory.get(category) || 0 }));
  }, [trend]);
  const maximum = Math.max(...totals.map((item) => item.amount), 1);

  return (
    <ChartPair rows={totals.map((item, index) => ({ label: item.label, value: item.amount, color: ['#1768a9', '#20a8d7', '#8b4ef7', '#f4c900'][index] }))} formatValue={money}>
      <div className="space-y-4">
      {totals.map((item, index) => (
        <div key={item.category}>
          <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
            <span className="font-semibold text-slate-700">{item.label}</span>
            <span className="font-bold tabular-nums text-slate-900">{money(item.amount)}</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
            <div className={`h-full rounded-full ${['bg-blue-700', 'bg-cyan-600', 'bg-violet-600', 'bg-amber-500'][index]}`} style={{ width: `${item.amount ? Math.max((item.amount / maximum) * 100, 2) : 0}%` }} />
          </div>
        </div>
      ))}
      {!totals.some((item) => item.amount > 0) && <p className="pt-2 text-center text-xs text-slate-500">No payments recorded in the last 30 days.</p>}
      <p className="border-t border-slate-100 pt-3 text-center text-[11px] text-slate-500">Collected by category · last 30 days</p>
      </div>
    </ChartPair>
  );
}

function LineChart({ trend }) {
  const daily = useMemo(() => {
    const totals = new Map();
    for (const item of trend) {
      const date = String(item.paidDate).slice(0, 10);
      const amount = Number(item.amount || 0);
      totals.set(date, (totals.get(date) || 0) + (Number.isFinite(amount) ? amount : 0));
    }
    return [...totals.entries()].sort(([left], [right]) => left.localeCompare(right));
  }, [trend]);
  if (!daily.length) return <ChartPair rows={[]}><p className="py-10 text-center text-sm text-slate-500">No payments recorded in the last 30 days.</p></ChartPair>;

  const width = 720;
  const height = 200;
  const padding = 28;
  const maximum = Math.max(...daily.map(([, amount]) => amount), 1);
  const points = daily.map(([date, amount], index) => ({
    date,
    amount,
    x: daily.length === 1
      ? width / 2
      : padding + (index * (width - padding * 2)) / (daily.length - 1),
    y: height - padding - (amount / maximum) * (height - padding * 2),
  }));
  return (
    <ChartPair rows={daily.map(([date, amount], index) => ({ label: date, value: amount, color: ['#1768a9', '#20a8d7', '#16b79c', '#8b4ef7', '#f4c900'][index % 5] }))} formatValue={money} otherLabel="Other days">
      <div>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Daily payment collections over the last 30 days" className="h-44 w-full overflow-visible">
        {[0, 1, 2, 3].map((line) => {
          const y = padding + line * ((height - padding * 2) / 3);
          return <line key={line} x1={padding} x2={width - padding} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray="4 5" />;
        })}
        <polyline points={points.map(({ x, y }) => `${x},${y}`).join(' ')} fill="none" stroke="#0e7490" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        {points.map(({ x, y, date, amount }) => <circle key={date} cx={x} cy={y} r="4" fill="#0e7490"><title>{date}: {money(amount)}</title></circle>)}
      </svg>
      <div className="flex justify-between text-[10px] text-slate-500">
        <span>{daily[0][0]}</span><span>{daily.at(-1)[0]}</span>
      </div>
      <p className="mt-3 text-center text-xs text-slate-500">Daily collections · last 30 days</p>
      </div>
    </ChartPair>
  );
}

export default function MoneyTrackingPage() {
  const [dashboard, setDashboard] = useState(null);
  const [settings, setSettings] = useState([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadDashboard = async (page = currentPage, syncSettings = false, search = appliedSearch) => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/money-tracking/overview', { params: { page, search } });
      setDashboard(data.dashboard);
      setCurrentPage(data.dashboard.page || page);
      if (syncSettings) {
        setSettings(data.dashboard.categories.map((category) => ({
          category: category.category,
          enabled: Boolean(category.threshold),
          thresholdType: category.threshold?.thresholdType || 'amount',
          thresholdValue: category.threshold?.thresholdValue ?? '',
        })));
      }
      return data.dashboard;
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not load Money Tracking.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    api.get('/money-tracking/overview', { params: { page: 1 } })
      .then(({ data }) => {
        if (!active) return;
        setDashboard(data.dashboard);
        setCurrentPage(data.dashboard.page || 1);
        setSettings(data.dashboard.categories.map((category) => ({
          category: category.category,
          enabled: Boolean(category.threshold),
          thresholdType: category.threshold?.thresholdType || 'amount',
          thresholdValue: category.threshold?.thresholdValue ?? '',
        })));
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.error || 'Could not load Money Tracking.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const summary = useMemo(() => {
    const categories = dashboard?.categories || [];
    const below = categories.reduce((sum, category) => sum + category.belowCount, 0);
    const meeting = categories.reduce((sum, category) => sum + category.aboveCount, 0);
    const collected = (dashboard?.trend || []).reduce((sum, item) => sum + Number(item.amount || 0), 0);
    return { below, meeting, collected };
  }, [dashboard]);

  const updateSetting = (category, change) => {
    setSettings((current) => current.map((setting) => setting.category === category
      ? { ...setting, ...change }
      : setting));
  };

  const saveSettings = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await api.put('/money-tracking/settings', {
        settings: settings.map((setting) => ({
          ...setting,
          thresholdValue: setting.enabled ? Number(setting.thresholdValue) : null,
        })),
      });
      const refreshedDashboard = await loadDashboard(currentPage, true);
      if (!refreshedDashboard) {
        setError('Threshold settings were saved, but the dashboard could not be refreshed.');
        return;
      }
      if (refreshedDashboard.eligibleParents > 0) {
        try {
          const { data } = await api.post('/money-tracking/reminders');
          setNotice(`Threshold settings saved. ${data.message}`);
        } catch (requestError) {
          setError(`Threshold settings were saved, but reminders could not be sent: ${requestError.response?.data?.error || 'Check the school website and email/WhatsApp configuration.'}`);
        }
      } else {
        setNotice('Threshold settings saved. No linked parents are currently below the configured thresholds.');
      }
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not save the threshold settings.');
    } finally {
      setSaving(false);
    }
  };

  const sendReminders = async () => {
    const recipientCount = dashboard?.eligibleParents || 0;
    if (!recipientCount) {
      setNotice('There are no linked parent accounts for students currently below the configured thresholds.');
      return;
    }
    if (!window.confirm(`Send payment reminders by email and WhatsApp to parents of students below the configured threshold? Up to ${recipientCount} parent accounts may be contacted.`)) return;
    setSending(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.post('/money-tracking/reminders');
      setNotice(data.message);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not send payment reminders.');
    } finally {
      setSending(false);
    }
  };

  const submitSearch = (event) => {
    event.preventDefault();
    const nextSearch = searchTerm.trim();
    setAppliedSearch(nextSearch);
    setCurrentPage(1);
    void loadDashboard(1, false, nextSearch);
  };
  const clearSearch = () => {
    setSearchTerm('');
    setAppliedSearch('');
    setCurrentPage(1);
    void loadDashboard(1, false, '');
  };
  const downloadList = async () => {
    setDownloading(true);
    setError('');
    try {
      const { data } = await api.get('/money-tracking/export', {
        params: { search: appliedSearch },
        responseType: 'blob',
      });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `money-tracking-below-threshold-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not download the student list.');
    } finally {
      setDownloading(false);
    }
  };

  const totalRecords = dashboard?.filteredAtRiskTotal ?? dashboard?.atRiskTotal ?? 0;
  const pageSize = dashboard?.pageSize || 30;
  const pageCount = Math.max(1, Math.ceil(totalRecords / pageSize));
  const firstPage = Math.max(1, Math.min(currentPage - 2, pageCount - 4));
  const visiblePages = Array.from({ length: Math.min(pageCount, 5) }, (_value, index) => firstPage + index);
  const summaryCards = [
    { label: 'Below target', value: summary.below.toLocaleString(), note: 'Student/category balances', icon: AlertTriangle, tone: 'rose', target: 'money-students-list' },
    { label: 'At or above target', value: summary.meeting.toLocaleString(), note: 'Balances meeting their target', icon: CheckCircle2, tone: 'emerald', target: 'money-chart-status' },
    { label: 'Collected · 30 days', value: money(summary.collected), note: 'Across tracked categories', icon: CircleDollarSign, tone: 'blue', target: 'money-chart-category' },
    { label: 'Parents to remind', value: Number(dashboard?.eligibleParents || 0).toLocaleString(), note: 'Linked parent accounts', icon: Users, tone: 'amber', target: 'money-students-list' },
  ];
  const viewSection = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  if (loading && !dashboard) return <div className="grid min-h-64 place-items-center"><LoaderCircle className="animate-spin text-cyan-800" /></div>;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-8">
      <section className="money-tracking-hero relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#12356f] via-[#0f4e91] to-[#087caa] p-6 text-white shadow-[0_18px_40px_rgba(17,61,115,0.22)] sm:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-24 h-72 w-72 rounded-full border-[36px] border-white/5" />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-200">School finance</p>
            <h1 className="mt-2 font-display text-3xl font-extrabold">Money Tracking</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-blue-100">Track school payments, identify families that need support, and follow collection progress.</p>
          </div>
          <button type="button" onClick={() => void loadDashboard(currentPage, true)} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/20 disabled:opacity-60"><RefreshCw size={15} className={loading ? 'animate-spin' : ''} />Refresh</button>
        </div>
      </section>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}

      <section aria-label="Finance summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {summaryCards.map(({ label, value, note, icon: Icon, tone, target }) => {
          const tones = {
            rose: { icon: 'bg-rose-50 text-rose-600', value: 'text-rose-700' },
            emerald: { icon: 'bg-emerald-50 text-emerald-700', value: 'text-emerald-700' },
            blue: { icon: 'bg-blue-50 text-blue-700', value: 'text-slate-900' },
            amber: { icon: 'bg-amber-50 text-amber-700', value: 'text-slate-900' },
          };
          return (
            <button
              key={label}
              type="button"
              onClick={() => viewSection(target)}
              aria-label={`${label}: ${value}. View details`}
              className="group relative min-h-44 overflow-hidden rounded-2xl border border-slate-200 border-t-4 border-t-cyan-600 bg-white p-5 text-left shadow-[0_4px_14px_rgba(15,23,42,0.045)] transition duration-200 hover:-translate-y-1 hover:border-cyan-200 hover:border-t-cyan-600 hover:shadow-[0_14px_30px_rgba(15,70,110,0.13)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cyan-100"
            >
              <span aria-hidden="true" className="pointer-events-none absolute -right-7 -top-8 h-28 w-28 rounded-full bg-slate-50 transition duration-300 group-hover:scale-125 group-hover:bg-cyan-50/80" />
              <span className="relative flex items-start justify-between gap-3">
                <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl transition duration-200 group-hover:scale-105 ${tones[tone].icon}`}><Icon size={21} strokeWidth={2.2} /></span>
                <span className="inline-flex items-center gap-1 pt-1 text-xs font-semibold text-cyan-800 transition group-hover:gap-2">View more<ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" /></span>
              </span>
              <span className="relative mt-4 block text-xs font-semibold text-slate-500">{label}</span>
              <span className={`relative mt-1 block truncate text-2xl font-extrabold tracking-tight tabular-nums ${tones[tone].value}`}>{value}</span>
              <span className="relative mt-1 block text-[11px] text-slate-500">{note}</span>
            </button>
          );
        })}
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        <ChartCard id="money-chart-thresholds" title="Threshold status by category" description="Students below the target compared with those who have met it." icon={BarChart3}>
          <ChartPair
            rows={(dashboard?.categories || []).map((category) => ({ label: category.label, values: { below: category.belowCount, met: category.aboveCount } }))}
            series={[{ key: 'below', label: 'Below target', color: '#f0444d' }, { key: 'met', label: 'At or above target', color: '#16b79c' }]}
          >
            <div>
              <div className="mb-4 flex flex-wrap gap-4 text-[11px] font-semibold text-slate-600"><span className="flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-full bg-rose-500" />Below target</span><span className="flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-full bg-emerald-500" />At or above target</span></div>
              <div className="space-y-5">
                {(dashboard?.categories || []).map((category) => {
                  const total = category.trackedCount || 1;
                  return <div key={category.category}>
                    <div className="mb-2 flex justify-between gap-3 text-xs"><span className="font-semibold text-slate-700">{category.label}</span><span className="text-slate-500">{category.threshold ? `${category.belowCount} below · ${category.aboveCount} met` : 'Set a threshold'}</span></div>
                    <div role="img" aria-label={`${category.label}: ${category.belowCount} below target, ${category.aboveCount} at or above`} className="flex h-3.5 overflow-hidden rounded-full bg-slate-100">
                      <span className="bg-rose-500 transition-all" style={{ width: `${category.threshold ? (category.belowCount / total) * 100 : 0}%` }} />
                      <span className="bg-emerald-500 transition-all" style={{ width: `${category.threshold ? (category.aboveCount / total) * 100 : 0}%` }} />
                    </div>
                  </div>;
                })}
              </div>
            </div>
          </ChartPair>
        </ChartCard>

        <ChartCard id="money-chart-status" title="Overall payment status" description="Share of tracked student and category balances." icon={CircleDollarSign}>
          <ChartPair rows={[
            { label: 'Below target', value: summary.below, color: '#f0444d' },
            { label: 'At or above target', value: summary.meeting, color: '#16b79c' },
          ]}>
            <PaymentStatusBars below={summary.below} meeting={summary.meeting} />
          </ChartPair>
        </ChartCard>

        <ChartCard id="money-chart-trend" title="Payment trend" description="Daily payments received during the last 30 days." icon={TrendingUp}>
          <LineChart trend={dashboard?.trend || []} />
        </ChartCard>

        <ChartCard id="money-chart-category" title="Collections by category" description="Compare how much each finance area collected in the last 30 days." icon={Wallet}>
          <CategoryChart trend={dashboard?.trend || []} />
        </ChartCard>
      </section>

      <form onSubmit={saveSettings} className="space-y-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_24px_rgba(15,23,42,0.045)] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="font-display text-lg font-bold text-slate-900">Payment threshold settings</h2><p className="mt-1 max-w-3xl text-xs leading-5 text-slate-500">Choose a minimum amount paid or percentage of each student’s assigned charge. Saving sends a reminder to parents currently below the saved thresholds.</p></div>
          <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-blue-800 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-900 disabled:opacity-50">{saving ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />}Save settings</button>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {settings.map((setting) => {
            const category = dashboard?.categories.find((item) => item.category === setting.category);
            return (
              <div key={setting.category} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-sm font-bold text-slate-800">
                    <input type="checkbox" checked={setting.enabled} onChange={(event) => updateSetting(setting.category, { enabled: event.target.checked })} className="h-4 w-4 accent-blue-800" />
                    {category?.label || setting.category}
                  </label>
                  <span className="rounded-full bg-rose-50 px-2.5 py-1 text-[10px] font-bold text-rose-700">{category?.belowCount || 0} below target</span>
                </div>
                {setting.enabled && <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <select aria-label={`${category?.label} threshold type`} value={setting.thresholdType} onChange={(event) => updateSetting(setting.category, { thresholdType: event.target.value, thresholdValue: '' })} className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs">
                    <option value="amount">Amount paid (RWF)</option>
                    <option value="percentage">Percent of total charge</option>
                  </select>
                  <input aria-label={`${category?.label} threshold value`} required min="1" max={setting.thresholdType === 'percentage' ? '100' : '100000000'} step={setting.thresholdType === 'percentage' ? '0.1' : '1'} type="number" value={setting.thresholdValue} onChange={(event) => updateSetting(setting.category, { thresholdValue: event.target.value })} placeholder={setting.thresholdType === 'percentage' ? 'e.g. 50' : 'e.g. 50000'} className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs" />
                </div>}
                {setting.enabled && <p className="mt-2 text-[10px] leading-4 text-slate-500">{setting.thresholdType === 'percentage' ? `Below ${setting.thresholdValue || '—'}% of the total assigned amount` : `Below ${money(setting.thresholdValue || 0)} paid`}</p>}
              </div>
            );
          })}
        </div>
      </form>

      <section id="money-students-list" className="scroll-mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5 sm:p-6">
          <div className="min-w-0"><h2 className="font-display text-lg font-bold text-slate-900">Students below threshold</h2><p className="mt-1 text-xs text-slate-500">{Number(totalRecords).toLocaleString()}{appliedSearch ? ' matching' : ''} student/category records · Sorted by highest remaining balance</p></div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <form onSubmit={submitSearch} role="search" className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-white p-1.5 transition focus-within:border-blue-400 focus-within:ring-4 focus-within:ring-blue-50 sm:w-80">
              <Search size={16} className="ml-2 shrink-0 text-slate-400" />
              <input value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} aria-label="Search students below threshold" placeholder="Search student, parent, phone…" className="min-w-0 flex-1 bg-transparent py-1.5 text-xs text-slate-700 outline-none placeholder:text-slate-400" />
              {searchTerm && <button type="button" onClick={clearSearch} aria-label="Clear search" className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><X size={14} /></button>}
              <button type="submit" disabled={loading} className="rounded-lg bg-blue-800 px-3 py-2 text-xs font-bold text-white transition hover:bg-blue-900 disabled:opacity-60">Search</button>
            </form>
            <div className="flex shrink-0 gap-2">
              <button type="button" onClick={() => void downloadList()} disabled={downloading || !totalRecords} className="inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-xs font-bold text-blue-800 transition hover:border-blue-300 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50">{downloading ? <LoaderCircle size={15} className="animate-spin" /> : <Download size={15} />}Download</button>
              <button type="button" onClick={() => void sendReminders()} disabled={sending || !dashboard?.atRiskTotal} className="inline-flex items-center justify-center gap-2 rounded-xl bg-rose-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50">{sending ? <LoaderCircle size={15} className="animate-spin" /> : <BellRing size={15} />}Send reminders</button>
            </div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1050px] text-left text-xs">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">Student</th><th className="px-5 py-3">Category</th><th className="px-5 py-3">Paid / expected</th><th className="px-5 py-3">Remaining</th><th className="px-5 py-3">Parent / guardian</th><th className="px-5 py-3">Phone number</th><th className="px-5 py-3">Threshold</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {(dashboard?.atRiskStudents || []).map((student) => <tr key={`${student.studentId}-${student.category}`} className="transition-colors hover:bg-blue-50/50">
                <td className="px-5 py-3"><p className="font-bold text-slate-900">{student.studentName}</p><p className="mt-1 text-[10px] text-slate-500">{student.admissionNumber || 'No admission number'} · {student.className || 'No class'}</p></td>
                <td className="px-5 py-3 font-semibold text-slate-700">{student.categoryLabel}</td>
                <td className="px-5 py-3 text-slate-700">{money(student.paid)} / {money(student.expected)}</td>
                <td className="px-5 py-3 font-bold text-rose-700">{money(student.remaining)}</td>
                <td className="px-5 py-3"><div className="space-y-1">{student.parents?.length ? student.parents.map((parent) => <p key={`${parent.fullName}-${parent.phone}`} className="font-medium text-slate-700">{parent.fullName || 'Parent name unavailable'}</p>) : <span className="text-slate-400">No parent linked</span>}</div></td>
                <td className="px-5 py-3"><div className="space-y-1">{student.parents?.length ? student.parents.map((parent) => <p key={`${parent.fullName}-${parent.phone}`} className="flex items-center gap-1.5 text-slate-600"><Phone size={12} className="shrink-0 text-slate-400" />{parent.phone || 'No phone number'}</p>) : <span className="text-slate-400">—</span>}</div></td>
                <td className="px-5 py-3 text-slate-600">{student.thresholdType === 'percentage' ? `${student.thresholdValue}%` : money(student.thresholdValue)}</td>
              </tr>)}
              {!dashboard?.atRiskStudents?.length && <tr><td colSpan="7" className="px-5 py-12 text-center text-sm text-slate-500">{loading ? 'Loading students…' : appliedSearch ? 'No students or parents match your search.' : 'No students are below the configured thresholds.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-4">
          <span className="text-xs text-slate-500">{totalRecords ? `Showing ${(currentPage - 1) * pageSize + 1}–${Math.min(currentPage * pageSize, totalRecords)} of ${Number(totalRecords).toLocaleString()} records` : 'No records to display'}{totalRecords ? ' · Students can appear in more than one category.' : ''}</span>
          {Boolean(totalRecords) && <div className="flex items-center gap-1.5">
            <button type="button" aria-label="Previous page" disabled={loading || currentPage <= 1} onClick={() => void loadDashboard(currentPage - 1)} className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-blue-300 hover:text-blue-800 disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft size={17} /></button>
            {visiblePages.map((page) => <button key={page} type="button" aria-label={`Page ${page}`} aria-current={page === currentPage ? 'page' : undefined} disabled={loading} onClick={() => void loadDashboard(page)} className={`grid h-9 min-w-9 place-items-center rounded-lg border px-2.5 text-xs font-bold transition disabled:cursor-wait ${page === currentPage ? 'border-blue-800 bg-blue-800 text-white shadow-md shadow-blue-900/15' : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:text-blue-800'}`}>{page}</button>)}
            <button type="button" aria-label="Next page" disabled={loading || currentPage >= pageCount} onClick={() => void loadDashboard(currentPage + 1)} className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-blue-300 hover:text-blue-800 disabled:cursor-not-allowed disabled:opacity-40"><ChevronRight size={17} /></button>
          </div>}
        </footer>
      </section>
    </div>
  );
}
