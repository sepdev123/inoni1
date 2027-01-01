import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, CheckCircle2, Copy, Power, RefreshCw, ShieldCheck } from 'lucide-react';
import ChartPair from '../../components/ChartPair';
import GroupedBarChart from '../../components/GroupedBarChart';
import OverviewMetricCard from '../../components/OverviewMetricCard';
import api, { API_ORIGIN } from '../../lib/api';

const emptyData = {
  enabled: false,
  configured: false,
  endpoint: '/api/kitovu-ussd',
  totals: {},
  daily: [],
};
const paymentSeries = [
  { key: 'successful', label: 'Successful', color: '#17bd78' },
  { key: 'pending', label: 'Pending', color: '#f4b323' },
  { key: 'failed', label: 'Failed / review', color: '#f04452' },
];
const formatNumber = (value) => Number(value || 0).toLocaleString();
const formatMoney = (value) => `${formatNumber(value)} RWF`;

export default function ApiIntegrationOverview() {
  const [data, setData] = useState(emptyData);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [showAuthForm, setShowAuthForm] = useState(false);
  const [authSecret, setAuthSecret] = useState('');
  const [enableAfterSave, setEnableAfterSave] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data: result } = await api.get('/platform-admin/integrations/kitovu-ussd');
      setData({ ...emptyData, ...result });
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Kitovu USSD integration status could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const endpointUrl = useMemo(() => `${API_ORIGIN}${data.endpoint}`, [data.endpoint]);
  const chartRows = useMemo(() => (data.daily || []).map((row) => ({
    label: new Date(`${row.date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    values: {
      successful: Number(row.successful || 0),
      pending: Number(row.pending || 0),
      failed: Number(row.failed || 0),
    },
  })), [data.daily]);
  const maxDaily = Math.max(1, ...chartRows.map((row) => Object.values(row.values).reduce((sum, value) => sum + value, 0)));
  const totalRows = [
    { label: 'Successful', value: Number(data.totals.successfulPayments || 0), color: '#17bd78' },
    { label: 'Pending', value: Number(data.totals.pendingPayments || 0), color: '#f4b323' },
    { label: 'Failed / review', value: Number(data.totals.failedPayments || 0), color: '#f04452' },
  ];

  const toggleIntegration = async () => {
    if (!data.enabled && !data.configured) {
      setEnableAfterSave(true);
      setShowAuthForm(true);
      return;
    }
    setSaving(true);
    setError('');
    try {
      const { data: result } = await api.patch('/platform-admin/integrations/kitovu-ussd', {
        enabled: !data.enabled,
      });
      setData((current) => ({ ...current, ...result }));
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'The integration status could not be changed.');
    } finally {
      setSaving(false);
    }
  };

  const saveAuthorization = async (event) => {
    event.preventDefault();
    const secret = authSecret.trim();
    if (!secret) {
      setError('Enter the Authorization value provided by Kitovu.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const { data: result } = await api.patch('/platform-admin/integrations/kitovu-ussd', {
        enabled: enableAfterSave ? true : data.enabled,
        authSecret: secret,
      });
      setData((current) => ({ ...current, ...result }));
      setAuthSecret('');
      setShowAuthForm(false);
      setEnableAfterSave(false);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'The Kitovu authorization value could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const copyEndpoint = async () => {
    setCopied(false);
    setError('');
    try {
      await navigator.clipboard.writeText(endpointUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Could not copy automatically. Select and copy the callback URL above.');
    }
  };

  const cards = [
    ['API status', data.enabled ? 'ON' : 'OFF', Power, data.enabled ? 'emerald' : 'rose', data.enabled ? 'Kitovu callback is accepting sessions' : 'Callback is switched off'],
    ['Payment attempts', formatNumber(data.totals.paymentAttempts), Activity, 'blue', 'Kitovu school-fee USSD'],
    ['Successful payments', formatNumber(data.totals.successfulPayments), CheckCircle2, 'emerald', 'Verified successful transactions'],
    ['Amount collected', formatMoney(data.totals.amountCollected), ShieldCheck, 'violet', 'Successful Kitovu USSD payments'],
  ];

  return <div className="space-y-5">
    <header className="relative isolate overflow-hidden rounded-3xl bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] px-5 py-6 text-white shadow-lg sm:px-7">
      <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 -z-10 h-64 w-64 rounded-full border-[32px] border-white/[0.04]" />
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-teal-100">Super Admin · API Integration</p>
          <h2 className="mt-2 font-display text-2xl font-bold tracking-tight sm:text-3xl">Kitovu USSD</h2>
          <p className="mt-2 max-w-2xl text-xs leading-5 text-white/75">Manage the School menu callback, copy its URL, and review school-fee payment activity.</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2 text-xs font-bold transition hover:bg-white/20 disabled:opacity-60">
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />Refresh
        </button>
      </div>
    </header>

    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">{error}</div>}

    <section aria-label="Kitovu API overview cards" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map(([label, value, Icon, tone, detail]) => <OverviewMetricCard
        key={label}
        label={label}
        value={loading ? '—' : value}
        icon={Icon}
        tone={tone}
        detail={detail}
      />)}
    </section>

    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.65fr)]">
      <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-extrabold text-[#17345e]">Callback endpoint</h3>
            <p className="mt-1 text-[11px] leading-5 text-slate-500">Share this URL with Kitovu for the existing School menu item. No extension is used.</p>
          </div>
          <button type="button" onClick={() => void toggleIntegration()} disabled={loading || saving} aria-pressed={data.enabled} className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold text-white shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${data.enabled ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-600 hover:bg-emerald-700'}`}>
            <Power size={15} />{saving ? 'Saving…' : data.enabled ? 'Turn API off' : 'Turn API on'}
          </button>
        </div>
        <div className="mt-4 flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center">
          <code className="min-w-0 flex-1 break-all text-xs font-semibold text-slate-800">{endpointUrl}</code>
          <button type="button" onClick={() => void copyEndpoint()} className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-100">
            <Copy size={14} />{copied ? 'Copied' : 'Copy API'}
          </button>
        </div>
        {!data.configured && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[11px] font-semibold leading-5 text-amber-900">The callback Authorization value is not configured. Turn the API on to enter the value Kitovu gave you.</p>}
        <div className="mt-4 flex flex-wrap items-center gap-2 text-[11px]">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-bold ${data.configured ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}><span className={`h-1.5 w-1.5 rounded-full ${data.configured ? 'bg-emerald-500' : 'bg-amber-500'}`} />{data.configured ? 'Authorization configured' : 'Authorization missing'}</span>
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-bold ${data.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}><span className={`h-1.5 w-1.5 rounded-full ${data.enabled ? 'bg-emerald-500' : 'bg-slate-400'}`} />{data.enabled ? 'Live' : 'Disabled'}</span>
        </div>
        {data.configured && !showAuthForm && <button type="button" onClick={() => { setEnableAfterSave(false); setShowAuthForm(true); }} className="mt-3 text-[11px] font-bold text-cyan-800 underline decoration-cyan-300 underline-offset-2">Change Authorization value</button>}
        {showAuthForm && <form onSubmit={saveAuthorization} className="mt-4 rounded-xl border border-cyan-200 bg-cyan-50/60 p-3">
          <label htmlFor="kitovu-ussd-auth" className="block text-[11px] font-bold text-slate-800">Kitovu Authorization value</label>
          <input
            id="kitovu-ussd-auth"
            type="password"
            autoComplete="new-password"
            maxLength={2048}
            value={authSecret}
            onChange={(event) => setAuthSecret(event.target.value)}
            placeholder="Bearer …"
            className="mt-2 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 outline-none focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100"
            required
          />
          <p className="mt-2 text-[10px] leading-4 text-slate-600">This value is encrypted on the backend and is never returned to the dashboard.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="submit" disabled={saving} className="min-h-9 rounded-lg bg-cyan-800 px-3 text-[11px] font-bold text-white disabled:opacity-60">{saving ? 'Saving…' : enableAfterSave ? 'Save & turn API on' : 'Save Authorization'}</button>
            <button type="button" disabled={saving} onClick={() => { setShowAuthForm(false); setAuthSecret(''); setEnableAfterSave(false); }} className="min-h-9 rounded-lg border border-slate-300 bg-white px-3 text-[11px] font-bold text-slate-700 disabled:opacity-60">Cancel</button>
          </div>
        </form>}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <h3 className="font-display text-sm font-extrabold text-[#17345e]">How to use it</h3>
        <ol className="mt-3 space-y-3">
          {[
            ['1', 'Copy API URL', 'Give the URL above to Kitovu and ask them to connect it to *743# → School.'],
            ['2', 'Set authorization', 'Enter Kitovu’s Authorization value in this dashboard when you turn the API on.'],
            ['3', 'Enable and test', 'Switch the API on, then test in Kitovu UAT before enabling real payments.'],
            ['4', 'Pay fees', 'Caller enters admission number and amount; the Mobile Money prompt goes to their phone.'],
          ].map(([step, title, description]) => <li key={step} className="flex gap-3 text-[11px] leading-5 text-slate-600">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-cyan-50 font-extrabold text-cyan-800">{step}</span>
            <span><strong className="text-slate-800">{title}.</strong> {description}</span>
          </li>)}
        </ol>
        <p className="mt-3 border-t border-slate-100 pt-3 text-[10px] leading-4 text-slate-500">Registered parent phones can view the balance. Other callers can see the student’s name and pay, but the balance stays hidden.</p>
      </section>
    </div>

    <div className="grid gap-5 xl:grid-cols-2">
      <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <h3 className="font-display text-sm font-extrabold text-[#17345e]">USSD payment activity · last 14 days</h3>
        <GroupedBarChart
          className="mt-3"
          rows={chartRows}
          series={paymentSeries}
          maxValue={maxDaily}
          emptyText="No Kitovu USSD school-fee payments recorded in this period."
        />
      </section>
      <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <h3 className="font-display text-sm font-extrabold text-[#17345e]">Payment status breakdown</h3>
        <ChartPair rows={totalRows} formatValue={formatNumber} className="mt-3">
          <div className="grid min-h-36 content-center gap-3 text-xs text-slate-600">
            <p><strong className="text-slate-900">{formatNumber(data.totals.paymentAttempts)}</strong> total payment attempts through Kitovu USSD.</p>
            <p><strong className="text-emerald-700">{formatMoney(data.totals.amountCollected)}</strong> in successfully verified school-fee payments.</p>
            <p className="text-[10px] text-slate-400">Only transactions tagged as Kitovu USSD are included.</p>
          </div>
        </ChartPair>
      </section>
    </div>
  </div>;
}
