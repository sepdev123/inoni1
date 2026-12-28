import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, BadgeCheck, Banknote, CalendarClock, ChartNoAxesCombined, CircleAlert, Clock3, CreditCard, FileClock, History, LayoutDashboard, Plus, RefreshCw, Save, ShieldCheck, Wallet } from 'lucide-react';
import BrandLogo from '../../components/BrandLogo';
import OverviewMetricCard from '../../components/OverviewMetricCard';
import api from '../../lib/api';

const navigation = [
  ['overview', 'Overview', LayoutDashboard],
  ['balances', 'Collection balances', Wallet],
  ['settings', 'Frequency & fees', CalendarClock],
  ['accounts', 'Settlement accounts', CreditCard],
  ['pending', 'Pending settlements', Clock3],
  ['history', 'Settlement history', History],
  ['failed', 'Failed transfers', CircleAlert],
  ['reports', 'Reports', ChartNoAxesCombined],
];
const frequencies = [
  ['daily', 'Daily'],
  ['weekly', 'Weekly'],
  ['biweekly', 'Every 14 days'],
  ['monthly', 'Monthly'],
];
const currency = (value) => `${Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} RWF`;
const displayDate = (value) => value ? new Date(value).toLocaleString() : '—';
const today = new Date();
const monthStart = new Date(Date.UTC(today.getFullYear(), today.getMonth(), 1)).toISOString().slice(0, 10);
const currentDate = today.toISOString().slice(0, 10);

export default function SchoolSettlementManagementPage({ onExit }) {
  const [page, setPage] = useState('overview');
  const [dashboard, setDashboard] = useState({ totals: {}, schools: [], history: [] });
  const [accounts, setAccounts] = useState([]);
  const [settlements, setSettlements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [selectedSchool, setSelectedSchool] = useState(null);
  const [frequency, setFrequency] = useState('weekly');
  const [platformFee, setPlatformFee] = useState('0');
  const [providerFee, setProviderFee] = useState('0');
  const [accountForm, setAccountForm] = useState({
    providerName: '',
    accountHolderName: '',
    providerAccountReference: '',
    payoutRail: 'mtn',
    payoutAccountIdentifier: '',
    maskedAccount: '',
  });
  const [settlementPeriod, setSettlementPeriod] = useState({ periodStart: monthStart, periodEnd: currentDate });

  const load = useCallback(async () => {
    try {
      const [dashboardResult, accountsResult, historyResult] = await Promise.all([
        api.get('/platform-admin/settlements/dashboard'),
        api.get('/platform-admin/settlements/accounts'),
        api.get('/platform-admin/settlements/history'),
      ]);
      setDashboard(dashboardResult.data);
      setAccounts(accountsResult.data.accounts || []);
      setSettlements(historyResult.data.settlements || []);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load school settlement data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.get('/platform-admin/settlements/dashboard'),
      api.get('/platform-admin/settlements/accounts'),
      api.get('/platform-admin/settlements/history'),
    ]).then(([dashboardResult, accountsResult, historyResult]) => {
      if (active) {
        setDashboard(dashboardResult.data);
        setAccounts(accountsResult.data.accounts || []);
        setSettlements(historyResult.data.settlements || []);
      }
    }).catch((requestError) => {
      if (active) setError(requestError.response?.data?.error || 'Unable to load school settlement data.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const selectedSchoolData = dashboard.schools.find((school) => Number(school.schoolId) === Number(selectedSchool));
  const schoolsByBalance = useMemo(
    () => [...dashboard.schools].sort((a, b) => Number(b.collectionBalance) - Number(a.collectionBalance)),
    [dashboard.schools],
  );
  const pendingAccounts = accounts.filter((account) => account.status === 'pending');
  const pendingSettlements = settlements.filter((settlement) => settlement.status === 'pending');

  const runAction = async (key, action, successPage = page) => {
    setBusy(key);
    setError('');
    try {
      await action();
      setLoading(true);
      await load();
      setPage(successPage);
      return true;
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'The settlement action could not be completed.');
      return false;
    } finally {
      setBusy('');
    }
  };

  const selectSchool = (schoolId) => {
    const school = dashboard.schools.find((item) => Number(item.schoolId) === Number(schoolId));
    setSelectedSchool(schoolId);
    setFrequency(school?.frequency || 'weekly');
    setPlatformFee(String((Number(school?.platformFeeBps || 0) / 100).toFixed(2)));
    setProviderFee(String((Number(school?.providerFeeBps || 0) / 100).toFixed(2)));
    setPage('settings');
  };

  const saveSettings = () => {
    if (!selectedSchool) return setError('Select a school before saving settings.');
    const platformFeeBps = Math.round(Number(platformFee) * 100);
    const providerFeeBps = Math.round(Number(providerFee) * 100);
    if (![platformFeeBps, providerFeeBps].every((value) => Number.isInteger(value) && value >= 0 && value <= 10000)
      || platformFeeBps + providerFeeBps > 10000) {
      return setError('Fee rates must be between 0% and 100%, and must not exceed 100% combined.');
    }
    return runAction('settings', () => api.put(`/platform-admin/settlements/schools/${selectedSchool}/settings`, {
      frequency, platformFeeBps, providerFeeBps,
    }));
  };

  const addAccount = (event) => {
    event.preventDefault();
    if (!selectedSchool) return setError('Select a school before adding its payout account.');
    return runAction('account', () => api.post(`/platform-admin/settlements/schools/${selectedSchool}/accounts`, accountForm), 'accounts')
      .then((succeeded) => {
        if (succeeded) setAccountForm({ providerName: '', accountHolderName: '', providerAccountReference: '', payoutRail: 'mtn', payoutAccountIdentifier: '', maskedAccount: '' });
      });
  };

  const prepareSettlement = (schoolId) => runAction(`prepare-${schoolId}`, () => api.post(
    `/platform-admin/settlements/schools/${schoolId}/settlements`,
    settlementPeriod,
  ), 'history');

  const reviewAccount = (accountId, status) => runAction(`account-${accountId}`, () => api.patch(
    `/platform-admin/settlements/accounts/${accountId}/status`, { status },
  ));

  const confirmSettlement = async (settlement, status) => {
    let payoutReference = '';
    let failureReason = '';
    if (status === 'succeeded') {
      payoutReference = window.prompt('Enter the provider/bank confirmation reference. Do not mark as successful without verified receipt.');
      if (!payoutReference?.trim()) return;
    } else {
      failureReason = window.prompt('Why did the transfer fail?') || '';
    }
    await runAction(`settlement-${settlement.id}`, () => api.patch(
      `/platform-admin/settlements/${settlement.id}/confirm`,
      { status, payoutReference: payoutReference.trim(), failureReason },
    ));
  };

  const paySettlement = (settlement) => runAction(`pay-${settlement.id}`, () => api.post(
    `/platform-admin/settlements/${settlement.id}/pay`,
    {},
  ), 'history');

  return <div className="min-h-screen bg-slate-50 text-slate-800">
    <aside className="inoni-sidebar fixed inset-y-0 left-0 z-30 hidden w-[264px] flex-col border-r px-0 py-0 lg:flex">
      <div className="inoni-sidebar-brand flex min-h-[86px] items-center px-4">
        <BrandLogo tone="light" />
      </div>
      <div className="flex min-h-0 flex-1 flex-col px-4 pb-0 pt-5">
        <div className="inoni-sidebar-user mt-4 flex items-center gap-3 rounded-xl border p-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/20 bg-white/10 text-white"><Banknote size={19} /></span>
          <div className="min-w-0 flex-1"><span className="inoni-sidebar-user-muted block text-[9px] font-bold uppercase tracking-[0.14em]">Super Admin management</span><p className="mt-0.5 truncate text-xs font-bold text-white">School Settlement</p><span className="inoni-sidebar-user-muted mt-0.5 block text-[10px]">INONI · Finance</span></div>
        </div>
        <div className="inoni-sidebar-section mt-4 flex items-center">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.18em]">Workspace</p>
        </div>
        <nav className="inoni-sidebar-nav mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain pr-1 scroll-smooth">
        {navigation.map(([id, label, Icon]) => <button key={id} type="button" onClick={() => setPage(id)} className={`inoni-sidebar-item flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${page === id ? 'is-active' : ''}`}>
          <Icon size={17} />{label}
          {id === 'accounts' && pendingAccounts.length > 0 && <span className="ml-auto rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-800">{pendingAccounts.length}</span>}
        </button>)}
        </nav>
        <div className="inoni-sidebar-footer mt-auto">
          <button type="button" onClick={onExit} className="flex min-h-10 w-full items-center gap-3 rounded-lg px-1 text-left text-xs font-medium transition hover:bg-white/10"><ArrowLeft size={16} />Back to platform admin</button>
        </div>
      </div>
    </aside>
    <main className="min-h-screen lg:pl-[264px]">
      <header className="sticky top-0 z-20 flex min-h-[68px] items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-7">
        <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-800">Settlement control center</p><h2 className="mt-1 text-sm font-extrabold">{navigation.find(([id]) => id === page)?.[1]}</h2></div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onExit} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 lg:hidden"><ArrowLeft size={14} />Platform</button>
          <select aria-label="Settlement section" value={page} onChange={(event) => setPage(event.target.value)} className="max-w-36 rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs lg:hidden">
            {navigation.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <button type="button" onClick={() => { setLoading(true); setError(''); void load(); }} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold hover:border-cyan-500 disabled:opacity-60"><RefreshCw size={14} className={loading ? 'animate-spin' : ''} />Refresh</button>
        </div>
      </header>
      <div className="mx-auto max-w-[1500px] space-y-5 p-4 sm:p-7">
        {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><CircleAlert size={17} className="mt-0.5 shrink-0" />{error}</div>}
        {page === 'overview' && <Overview dashboard={dashboard} schoolsByBalance={schoolsByBalance} loading={loading} onSelectSchool={selectSchool} pendingAccounts={pendingAccounts.length} pendingSettlements={pendingSettlements.length} />}
        {page === 'balances' && <CollectionBalances schools={schoolsByBalance} onSelectSchool={selectSchool} />}
        {page === 'settings' && <SchoolSettings schools={dashboard.schools} selectedSchool={selectedSchool} setSelectedSchool={(id) => {
          setSelectedSchool(id);
          const school = dashboard.schools.find((item) => Number(item.schoolId) === Number(id));
          setFrequency(school?.frequency || 'weekly');
          setPlatformFee(String((Number(school?.platformFeeBps || 0) / 100).toFixed(2)));
          setProviderFee(String((Number(school?.providerFeeBps || 0) / 100).toFixed(2)));
        }} selectedSchoolData={selectedSchoolData} frequency={frequency} setFrequency={setFrequency} platformFee={platformFee} setPlatformFee={setPlatformFee} providerFee={providerFee} setProviderFee={setProviderFee} saveSettings={saveSettings} accountForm={accountForm} setAccountForm={setAccountForm} addAccount={addAccount} busy={busy} settlementPeriod={settlementPeriod} setSettlementPeriod={setSettlementPeriod} prepareSettlement={prepareSettlement} />}
        {page === 'accounts' && <Accounts accounts={accounts} busy={busy} reviewAccount={reviewAccount} onSelectSchool={selectSchool} />}
        {['pending', 'history', 'failed'].includes(page) && <HistoryList settlements={settlements} schools={dashboard.schools} busy={busy} confirmSettlement={confirmSettlement} paySettlement={paySettlement} filterStatus={page === 'pending' ? 'pending' : page === 'failed' ? 'failed' : ''} />}
        {page === 'reports' && <Reports dashboard={dashboard} settlements={settlements} onSelectSchool={(id) => selectSchool(id)} />}
      </div>
    </main>
  </div>;
}

function CollectionBalances({ schools, onSelectSchool }) {
  return <section className="inoni-card overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="border-b border-slate-100 p-5"><h3 className="font-bold">School collection and available balances</h3></div>
    <div className="divide-y divide-slate-100">{schools.map((school, index) => <button key={school.schoolId} onClick={() => onSelectSchool(school.schoolId)} className="grid w-full gap-3 p-4 text-left hover:bg-slate-50 sm:grid-cols-[40px_minmax(0,1.3fr)_repeat(3,minmax(120px,1fr))] sm:items-center sm:px-5">
      <span className="text-xs font-bold text-slate-400">#{index + 1}</span><span><strong className="block text-sm">{school.schoolName}</strong><span className="text-[10px] text-slate-500">{school.frequency} settlement · {school.accountStatus === 'active' ? 'verified payout account' : 'account approval required'}</span></span><span><small className="block text-[10px] text-slate-400">Available collections</small><strong className="text-xs">{currency(school.collectionBalance)}</strong></span><span><small className="block text-[10px] text-slate-400">Pending transfer</small><strong className="text-xs">{currency(school.pendingAmount)}</strong></span><span><small className="block text-[10px] text-slate-400">Total received</small><strong className="text-xs">{currency(school.paidAmount)}</strong></span>
    </button>)}</div>
    {!schools.length && <EmptyState text="No active schools found." />}
  </section>;
}

function Overview({ dashboard, schoolsByBalance, loading, onSelectSchool, pendingAccounts, pendingSettlements }) {
  const totals = dashboard.totals || {};
  const maxBalance = Math.max(1, ...schoolsByBalance.map((school) => Number(school.collectionBalance || 0)));
  const maxHistory = Math.max(1, ...dashboard.history.map((item) => Number(item.amount || 0)));
  return <div className="space-y-6">
    <section className="inoni-page-heading relative overflow-hidden rounded-3xl p-4 text-white shadow-lg sm:px-7 sm:py-5">
      <div className="relative flex flex-wrap items-end justify-between gap-5">
        <div><p className="inoni-page-heading-eyebrow">Payout operations</p><h3 className="inoni-page-heading-title font-display">School settlement dashboard</h3></div>
        <div className="rounded-2xl border border-white/20 bg-white/10 px-4 py-3 text-xs"><ShieldCheck size={16} className="mb-2 text-emerald-200" />Manual confirmation enabled<br /><span className="text-cyan-100">No automatic bank transfer configured</span></div>
      </div>
    </section>
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      <Metric title="Unallocated collection balance" value={currency(totals.collectionBalance)} icon={Wallet} tone="cyan" loading={loading} />
      <Metric title="Pending settlements" value={currency(totals.pendingAmount)} detail={`${totals.pendingCount || 0} pending`} icon={Clock3} tone="amber" loading={loading} />
      <Metric title="Confirmed to schools" value={currency(totals.paidAmount)} detail={`${totals.paidCount || 0} confirmed`} icon={Banknote} tone="emerald" loading={loading} />
      <Metric title="Failed transfers" value={totals.failedCount || 0} icon={CircleAlert} tone="rose" loading={loading} />
      <Metric title="Accounts awaiting review" value={pendingAccounts} detail={`${pendingSettlements} pending settlement(s)`} icon={CreditCard} tone="violet" loading={loading} />
    </section>
    <section className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
      <article className="inoni-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-5 flex items-center justify-between"><div><h4 className="font-bold">Monthly settlement trend</h4></div><ChartNoAxesCombined size={19} className="text-cyan-700" /></div>
        {dashboard.history.length ? <div className="flex h-44 items-end gap-2 border-b border-slate-100 pb-1">{dashboard.history.map((item) => <div key={String(item.date)} className="group flex h-full flex-1 flex-col items-center justify-end gap-2" title={`${currency(item.amount)} · ${item.count} settlements`}><div className="w-full max-w-9 rounded-t-md bg-cyan-600 transition hover:bg-teal-500" style={{ height: `${Math.max(4, Number(item.amount || 0) / maxHistory * 100)}%` }} /><span className="text-[9px] text-slate-400">{new Date(item.date).toLocaleDateString(undefined, { month: 'short' })}</span></div>)}</div> : <EmptyState text="No completed settlements to chart yet." />}
      </article>
      <article className="inoni-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <ol className="mt-5 space-y-4">{[['1', 'Set frequency and contract fees'], ['2', 'Review and activate a payout account'], ['3', 'Prepare period settlement from recorded fees'], ['4', 'Transfer through the contracted provider'], ['5', 'Confirm only after verified provider receipt']].map(([number, text]) => <li key={number} className="flex items-center gap-3 text-xs"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-cyan-50 font-black text-cyan-800">{number}</span><span>{text}</span></li>)}</ol>
      </article>
    </section>
    <section className="inoni-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4"><h4 className="font-bold">Schools ranked by available collection balance</h4></div>
      <div className="space-y-3">{schoolsByBalance.slice(0, 8).map((school, index) => <button key={school.schoolId} type="button" onClick={() => onSelectSchool(school.schoolId)} className="grid w-full grid-cols-[26px_minmax(0,1fr)_auto] items-center gap-3 text-left">
        <span className="text-xs font-bold text-slate-400">{index + 1}</span><span className="min-w-0"><span className="mb-1 flex justify-between gap-2 text-xs"><span className="truncate font-semibold">{school.schoolName}</span><span>{currency(school.collectionBalance)}</span></span><span className="block h-2 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-gradient-to-r from-cyan-600 to-teal-500" style={{ width: `${Math.max(1, Number(school.collectionBalance || 0) / maxBalance * 100)}%` }} /></span><span className="mt-1 block text-[9px] text-slate-400">{currency(school.paidAmount)} confirmed · {currency(school.pendingAmount)} pending</span></span><span className={`rounded-full px-2 py-1 text-[9px] font-bold ${school.accountStatus === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{school.accountStatus === 'active' ? 'Account active' : 'Needs account'}</span>
      </button>)}</div>
      {!schoolsByBalance.length && <EmptyState text="No active schools found." />}
    </section>
  </div>;
}

function Metric({ title, value, detail, icon: Icon, tone, loading }) {
  return <OverviewMetricCard label={title} value={value} detail={detail} icon={Icon} tone={tone} loading={loading} />;
}

function SchoolSettings({ schools, selectedSchool, setSelectedSchool, selectedSchoolData, frequency, setFrequency, platformFee, setPlatformFee, providerFee, setProviderFee, saveSettings, accountForm, setAccountForm, addAccount, busy, settlementPeriod, setSettlementPeriod, prepareSettlement }) {
  const changeAccount = (key, value) => setAccountForm((form) => ({ ...form, [key]: value }));
  return <div className="space-y-5">
    <section className="inoni-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="font-bold">School settlement settings</h3>
      <label className="mt-5 block max-w-xl text-xs font-semibold text-slate-600">School
        <select value={selectedSchool || ''} onChange={(event) => setSelectedSchool(event.target.value)} className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm">
          <option value="">Select a school</option>{schools.map((school) => <option key={school.schoolId} value={school.schoolId}>{school.schoolName}</option>)}
        </select>
      </label>
      {selectedSchoolData && <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <label className="text-xs font-semibold text-slate-600">Settlement frequency<select value={frequency} onChange={(event) => setFrequency(event.target.value)} className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm">{frequencies.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="text-xs font-semibold text-slate-600">Platform commission (%)<input type="number" min="0" max="100" step="0.01" value={platformFee} onChange={(event) => setPlatformFee(event.target.value)} className="mt-2 block w-full rounded-xl border border-slate-200 px-3 py-3 text-sm" /></label>
        <label className="text-xs font-semibold text-slate-600">Provider fee (%)<input type="number" min="0" max="100" step="0.01" value={providerFee} onChange={(event) => setProviderFee(event.target.value)} className="mt-2 block w-full rounded-xl border border-slate-200 px-3 py-3 text-sm" /></label>
        <div className="flex items-end"><button type="button" disabled={busy === 'settings'} onClick={saveSettings} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-800 px-4 py-3 text-xs font-bold text-white disabled:opacity-60"><Save size={15} />{busy === 'settings' ? 'Saving…' : 'Save agreement settings'}</button></div>
        <p className="text-xs text-slate-500 sm:col-span-2 xl:col-span-4">Available unallocated collections: <strong className="text-slate-800">{currency(selectedSchoolData.collectionBalance)}</strong> · Account: <strong>{selectedSchoolData.accountStatus === 'active' ? `${selectedSchoolData.providerName} ${selectedSchoolData.maskedAccount || ''}` : 'No approved account'}</strong></p>
      </div>}
    </section>
    {selectedSchoolData && <div className="grid gap-5 xl:grid-cols-2">
      <form onSubmit={addAccount} className="inoni-card space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div><h3 className="font-bold">Add settlement account</h3></div>
        {[['providerName', 'Bank / payment provider'], ['accountHolderName', 'Account holder name'], ['providerAccountReference', 'Provider-issued account token/reference'], ['maskedAccount', 'Masked account display (e.g. •••• 1234)']].map(([key, label]) => <label key={key} className="block text-xs font-semibold text-slate-600">{label}<input required maxLength={key === 'providerAccountReference' ? 240 : 180} value={accountForm[key]} onChange={(event) => changeAccount(key, event.target.value)} className="mt-1.5 block w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label>)}
        <label className="block text-xs font-semibold text-slate-600">KitovuPay payout rail<select required value={accountForm.payoutRail} onChange={(event) => changeAccount('payoutRail', event.target.value)} className="mt-1.5 block w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"><option value="mtn">MTN Mobile Money</option><option value="airtel">Airtel Money</option><option value="bk">BK / Bank</option></select></label>
        <label className="block text-xs font-semibold text-slate-600">KitovuPay account identifier<input required maxLength={240} value={accountForm.payoutAccountIdentifier} onChange={(event) => changeAccount('payoutAccountIdentifier', event.target.value)} placeholder="MTN/Airtel number or bank account number" className="mt-1.5 block w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label>
        <button type="submit" disabled={busy === 'account'} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-60"><Plus size={15} />Submit account for approval</button>
      </form>
      <section className="rounded-2xl border border-amber-200 bg-amber-50/60 p-5">
        <h3 className="font-bold text-amber-950">Prepare a settlement</h3><p className="mt-1 text-xs leading-5 text-amber-900">This creates a pending record from verified, unallocated school-fee payments. It does not send money or schedule a provider transfer.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-amber-950">Period from<input type="date" value={settlementPeriod.periodStart} onChange={(event) => setSettlementPeriod((period) => ({ ...period, periodStart: event.target.value }))} className="mt-1.5 block w-full rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm" /></label><label className="text-xs font-semibold text-amber-950">Period through<input type="date" value={settlementPeriod.periodEnd} onChange={(event) => setSettlementPeriod((period) => ({ ...period, periodEnd: event.target.value }))} className="mt-1.5 block w-full rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm" /></label></div>
        <button type="button" disabled={busy === `prepare-${selectedSchool.schoolId}` || selectedSchoolData.accountStatus !== 'active'} onClick={() => prepareSettlement(selectedSchool.schoolId)} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-amber-800 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50"><CalendarClock size={15} />Prepare pending settlement</button>
      </section>
    </div>}
  </div>;
}

function Accounts({ accounts, busy, reviewAccount, onSelectSchool }) {
  return <section className="inoni-card overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="border-b border-slate-100 p-5"><h3 className="font-bold">School bank / wallet accounts</h3></div>
    <div className="divide-y divide-slate-100">{accounts.map((account) => <article key={account.id} className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5">
      <div className="flex min-w-[220px] items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-cyan-50 text-cyan-800"><CreditCard size={18} /></span><div><h4 className="text-sm font-bold">{account.schoolName}</h4><p className="mt-1 text-xs text-slate-500">{account.providerName} · {account.maskedAccount} · {account.accountHolderName}</p><p className="mt-1 text-[10px] text-slate-400">Added {displayDate(account.createdAt)}{account.verifiedAt ? ` · Reviewed ${displayDate(account.verifiedAt)}` : ''}</p></div></div>
      <div className="flex items-center gap-2"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${account.status === 'active' ? 'bg-emerald-50 text-emerald-700' : account.status === 'pending' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600'}`}>{account.status}</span><button type="button" onClick={() => onSelectSchool(account.schoolId)} className="rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-bold">Settings</button>{account.status === 'pending' && <><button type="button" disabled={busy === `account-${account.id}`} onClick={() => reviewAccount(account.id, 'active')} className="rounded-lg bg-emerald-700 px-3 py-2 text-[10px] font-bold text-white disabled:opacity-50"><BadgeCheck size={13} className="mr-1 inline" />Approve</button><button type="button" disabled={busy === `account-${account.id}`} onClick={() => reviewAccount(account.id, 'rejected')} className="rounded-lg bg-rose-50 px-3 py-2 text-[10px] font-bold text-rose-700 disabled:opacity-50">Reject</button></>}{account.status === 'active' && <button type="button" disabled={busy === `account-${account.id}`} onClick={() => reviewAccount(account.id, 'inactive')} className="rounded-lg bg-slate-100 px-3 py-2 text-[10px] font-bold text-slate-700 disabled:opacity-50">Deactivate</button>}</div>
    </article>)}</div>
    {!accounts.length && <EmptyState text="No school settlement accounts have been submitted." />}
  </section>;
}

function HistoryList({ settlements, schools, busy, confirmSettlement, paySettlement, filterStatus }) {
  const [schoolId, setSchoolId] = useState('');
  const rows = settlements.filter((settlement) => (!filterStatus || settlement.status === filterStatus)
    && (!schoolId || String(settlement.schoolId) === schoolId));
  return <section className="inoni-card overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-100 p-5"><div><h3 className="font-bold">{filterStatus === 'pending' ? 'Pending settlements' : filterStatus === 'failed' ? 'Failed transfers' : 'Settlement history and reconciliation'}</h3></div><label className="text-[10px] font-semibold text-slate-500">School<select value={schoolId} onChange={(event) => setSchoolId(event.target.value)} className="mt-1 block min-w-48 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"><option value="">All schools</option>{schools.map((school) => <option key={school.schoolId} value={school.schoolId}>{school.schoolName}</option>)}</select></label></div>
    <div className="divide-y divide-slate-100">{rows.map((settlement) => <article key={settlement.id} className="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-5">
      <div><div className="flex flex-wrap items-center gap-2"><h4 className="text-sm font-bold">{settlement.schoolName}</h4><Status status={settlement.status} /></div>      <p className="mt-1 text-xs text-slate-500">{new Date(settlement.periodStart).toLocaleDateString()} – {new Date(settlement.periodEnd).toLocaleDateString()} · {settlement.providerName} {settlement.maskedAccount}</p><p className="mt-1 text-xs text-slate-500">Collected {currency(settlement.grossAmount)} · refunds {currency(settlement.refundsAmount)} · provider {currency(settlement.providerFeeAmount)} · platform {currency(settlement.platformFeeAmount)} · <strong className="text-slate-800">net {currency(settlement.netAmount)}</strong></p><p className="mt-1 text-[10px] text-slate-400">Created {displayDate(settlement.createdAt)}{settlement.payoutReference ? ` · Reference ${settlement.payoutReference}` : ''}{settlement.failureReason ? ` · ${settlement.failureReason}` : ''}</p></div>
      {settlement.status === 'pending' && <div className="flex flex-wrap gap-2"><button type="button" disabled={Boolean(busy)} onClick={() => paySettlement(settlement)} className="rounded-lg bg-cyan-800 px-3 py-2 text-[10px] font-bold text-white disabled:opacity-50">Pay via KitovuPay</button><button type="button" disabled={busy === `settlement-${settlement.id}`} onClick={() => confirmSettlement(settlement, 'failed')} className="rounded-lg border border-rose-200 px-3 py-2 text-[10px] font-bold text-rose-700 disabled:opacity-50">Mark failed</button><button type="button" disabled={busy === `settlement-${settlement.id}`} onClick={() => confirmSettlement(settlement, 'succeeded')} className="rounded-lg bg-emerald-700 px-3 py-2 text-[10px] font-bold text-white disabled:opacity-50">Confirm received</button></div>}
    </article>)}</div>
    {!rows.length && <EmptyState text={filterStatus === 'failed' ? 'No failed transfers.' : filterStatus === 'pending' ? 'No pending settlements.' : 'No settlement records yet.'} />}
  </section>;
}

function Reports({ dashboard, settlements, onSelectSchool }) {
  const totals = dashboard.totals || {};
  const highest = [...dashboard.schools].sort((a, b) => Number(b.collectionBalance) - Number(a.collectionBalance));
  const mostPaid = [...dashboard.schools].sort((a, b) => Number(b.paidAmount) - Number(a.paidAmount)).slice(0, 5);
  const leastPaid = [...dashboard.schools].filter((school) => Number(school.paidAmount || 0) > 0)
    .sort((a, b) => Number(a.paidAmount) - Number(b.paidAmount)).slice(0, 5);
  return <div className="space-y-5">
    <section className="grid gap-3 sm:grid-cols-3"><Metric title="Available collections" value={currency(totals.collectionBalance)} icon={Wallet} tone="cyan" /><Metric title="Pending net settlements" value={currency(totals.pendingAmount)} icon={FileClock} tone="amber" /><Metric title="Confirmed net transfers" value={currency(totals.paidAmount)} icon={Banknote} tone="emerald" /></section>
    <div className="grid gap-5 xl:grid-cols-2">
      <section className="inoni-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h3 className="font-bold">Schools with the highest available collection balance</h3><div className="mt-4 divide-y divide-slate-100">{highest.slice(0, 10).map((school, index) => <button key={school.schoolId} onClick={() => onSelectSchool(school.schoolId)} className="flex w-full items-center justify-between py-3 text-left text-xs"><span><span className="mr-3 text-slate-400">{index + 1}.</span>{school.schoolName}</span><strong>{currency(school.collectionBalance)}</strong></button>)}</div></section>
      <section className="inoni-card rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h3 className="font-bold">School payouts by total received</h3><div className="mt-4 grid gap-5 md:grid-cols-2"><div><p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Most received</p>{mostPaid.map((school) => <div key={`high-${school.schoolId}`} className="flex items-center justify-between gap-2 border-b border-slate-100 py-2.5 text-xs"><span>{school.schoolName}</span><strong>{currency(school.paidAmount)}</strong></div>)}</div><div><p className="text-[10px] font-bold uppercase tracking-wider text-amber-700">Least received</p>{leastPaid.map((school) => <div key={`low-${school.schoolId}`} className="flex items-center justify-between gap-2 border-b border-slate-100 py-2.5 text-xs"><span>{school.schoolName}</span><strong>{currency(school.paidAmount)}</strong></div>)}</div></div>{!settlements.length && <p className="mt-3 text-xs text-slate-400">No settlement history found.</p>}</section>
    </div>
  </div>;
}

function Status({ status }) {
  const style = status === 'succeeded' ? 'bg-emerald-50 text-emerald-700' : status === 'pending' ? 'bg-amber-50 text-amber-700' : 'bg-rose-50 text-rose-700';
  return <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${style}`}>{status}</span>;
}

function EmptyState({ text }) {
  return <div className="p-8 text-center text-xs text-slate-500">{text}</div>;
}
