import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Activity, ArrowRight, ArrowRightLeft, Banknote, Bell, Building2, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck, CreditCard, FileBarChart2, History, LayoutDashboard, LogOut, Mail, MapPin, Menu, Phone, Plus, RefreshCw, RotateCcw, Search, Settings2, Shield, SlidersHorizontal, UserRound, Users, X } from 'lucide-react';
import BrandLogo from '../../components/BrandLogo';
import api from '../../lib/api';

const FinancePaymentSummaryPage = lazy(() => import('../FinancePaymentSummaryPage'));
const FinancePaymentHistoryPage = lazy(() => import('../FinancePaymentHistoryPage'));
const FinancePaymentCategoryChangePage = lazy(() => import('../FinancePaymentCategoryChangePage'));

const sections = [
  ['dashboard', 'Dashboard', LayoutDashboard],
  ['schools', 'All schools', Building2],
  ['applications', 'School applications', ClipboardCheck],
  ['users', 'All users', Users],
  ['reports', 'Platform reports', FileBarChart2],
  ['notifications', 'Notifications', Bell],
  ['audit', 'Audit logs', Activity],
  ['settings', 'System settings', Settings2],
];
const financeSections = [
  ['finance-overview', 'Overview', Banknote],
  ['finance-school-fees', 'School Fees', Banknote],
  ['finance-school-feeding', 'School Feeding', Banknote],
  ['finance-transport', 'Transport', Banknote],
  ['finance-school-uniform', 'School Uniform', Banknote],
  ['finance-school-material', 'School Material', Banknote],
];
const paymentSections = [
  ['payment-summary', 'Payment Dashboard', CreditCard],
  ['payment-history', 'Payment History', History],
  ['payment-category-change', 'Change Payment Category', ArrowRightLeft],
];
const sectionLabels = Object.fromEntries([
  ...sections.map(([id, label]) => [id, label]),
  ...financeSections.map(([id, label]) => [id, label]),
  ...paymentSections.map(([id, label]) => [id, label]),
]);
const emptyDashboard = {
  schools: { total: 0, active: 0, inactive: 0, pending: 0, rejected: 0 },
  users: { total: 0, students: 0, teachers: 0, directors: 0, admins: 0, accountants: 0, parents: 0 },
  schoolsByProvince: [], schoolsByDistrict: [], recentSchools: [], pendingSchools: [], recentActivity: [],
};
const roles = ['school_director', 'school_admin', 'teacher', 'accountant', 'student', 'parent'];
const statusStyle = {
  active: 'bg-emerald-50 text-emerald-700',
  approved: 'bg-emerald-50 text-emerald-700',
  pending: 'bg-amber-50 text-amber-700',
  paid: 'bg-emerald-50 text-emerald-700',
  successful: 'bg-emerald-50 text-emerald-700',
  failed: 'bg-rose-50 text-rose-700',
  cancelled: 'bg-slate-100 text-slate-600',
  review_required: 'bg-orange-50 text-orange-700',
  inactive: 'bg-slate-100 text-slate-600',
  suspended: 'bg-rose-50 text-rose-700',
  rejected: 'bg-rose-50 text-rose-700',
  archived: 'bg-slate-100 text-slate-600',
};
const metricToneStyle = {
  cyan: 'from-cyan-50 to-cyan-100/80 text-cyan-700 ring-cyan-200/80',
  emerald: 'from-emerald-50 to-emerald-100/80 text-emerald-700 ring-emerald-200/80',
  amber: 'from-amber-50 to-amber-100/80 text-amber-700 ring-amber-200/80',
  rose: 'from-rose-50 to-rose-100/80 text-rose-700 ring-rose-200/80',
  violet: 'from-violet-50 to-violet-100/80 text-violet-700 ring-violet-200/80',
  blue: 'from-blue-50 to-blue-100/80 text-blue-700 ring-blue-200/80',
  orange: 'from-orange-50 to-orange-100/80 text-orange-700 ring-orange-200/80',
  teal: 'from-teal-50 to-teal-100/80 text-teal-700 ring-teal-200/80',
};
const metricCardToneStyle = {
  cyan: { accent: 'bg-cyan-500', glow: 'bg-cyan-100/70' },
  emerald: { accent: 'bg-emerald-500', glow: 'bg-emerald-100/70' },
  amber: { accent: 'bg-amber-500', glow: 'bg-amber-100/70' },
  rose: { accent: 'bg-rose-500', glow: 'bg-rose-100/70' },
  violet: { accent: 'bg-violet-500', glow: 'bg-violet-100/70' },
  blue: { accent: 'bg-blue-500', glow: 'bg-blue-100/70' },
  orange: { accent: 'bg-orange-500', glow: 'bg-orange-100/70' },
  teal: { accent: 'bg-teal-500', glow: 'bg-teal-100/70' },
};
const dateTime = (value) => value ? new Date(value).toLocaleString() : '—';
const number = (value) => Number(value || 0).toLocaleString();

export default function SuperAdminPlatform({ user, onLogout }) {
  const [section, setSection] = useState('dashboard');
  const [mobileMenu, setMobileMenu] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      {mobileMenu && <button type="button" aria-label="Close navigation" onClick={() => setMobileMenu(false)} className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden" />}
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-slate-200 bg-gradient-to-b from-[#dfeff6] via-[#eaf5ff] to-[#f7fbff] px-3 py-5 shadow-[0_20px_40px_rgba(9,90,120,0.15)] backdrop-blur-lg transition-all duration-200 ${collapsed ? 'lg:w-[90px]' : ''} ${mobileMenu ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}>
        <div className={`flex items-center gap-3 px-1 ${collapsed ? 'lg:justify-center' : ''}`}>
          {!collapsed && <BrandLogo tone="light" />}
          {collapsed && <BrandLogo tone="light" showName={false} className="hidden lg:inline-flex" />}
          <button type="button" className="ml-auto hidden rounded-lg p-2 text-slate-400 transition hover:bg-white/70 hover:text-slate-700 lg:inline-flex" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setCollapsed((value) => !value)}>{collapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}</button>
          <button type="button" className="ml-auto rounded-lg p-2 text-slate-400 transition hover:bg-white/70 hover:text-slate-700 lg:hidden" aria-label="Close navigation" onClick={() => setMobileMenu(false)}><X size={18} /></button>
        </div>
        <div className="mt-5 h-px w-full bg-gradient-to-r from-slate-200 via-slate-300 to-slate-200" />
        <div className={`mt-5 flex items-center gap-3 rounded-xl border border-white/70 bg-white/60 p-3 shadow-sm backdrop-blur ${collapsed ? 'justify-center px-2' : ''}`}>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-cyan-100 bg-white text-cyan-800 shadow-sm"><Shield size={19} /></span>
          {!collapsed && <div className="min-w-0 flex-1"><span className="block text-[9px] font-bold uppercase tracking-[0.14em] text-cyan-700">Platform control</span><p className="mt-0.5 truncate text-xs font-bold text-slate-800">{user?.name || 'Super Administrator'}</p><span className="mt-0.5 block text-[10px] text-slate-500">Super Admin</span></div>}
        </div>
        {!collapsed && <p className="mb-2 mt-6 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Workspace</p>}
        <nav className="mt-2 flex-1 space-y-1 overflow-y-auto overscroll-contain pr-1">
          {sections.map(([id, label, Icon]) => (
            <button key={id} type="button" title={collapsed ? label : undefined} onClick={() => { setSection(id); setMobileMenu(false); }} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 ${collapsed ? 'justify-center px-2' : ''} ${section === id ? 'bg-[#0f6a8a] text-white shadow-sm shadow-cyan-900/10' : 'text-slate-600 hover:bg-white/60 hover:text-slate-800'}`}>
              <Icon size={17} className={section === id ? 'text-white' : 'text-slate-500'} />{!collapsed && <span>{label}</span>}
              {id === 'applications' && !collapsed && <span className={`ml-auto rounded-full px-2 py-0.5 text-[9px] ${section === id ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'}`}>Review</span>}
            </button>
          ))}
          <button type="button" title={collapsed ? 'Finance' : undefined} onClick={() => { setSection('finance-overview'); setMobileMenu(false); }} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 ${collapsed ? 'justify-center px-2' : ''} ${section.startsWith('finance-') ? 'bg-[#0f6a8a] text-white shadow-sm shadow-cyan-900/10' : 'text-slate-600 hover:bg-white/60 hover:text-slate-800'}`}>
            <Banknote size={17} className={section.startsWith('finance-') ? 'text-white' : 'text-slate-500'} />{!collapsed && <span>Finance</span>}
          </button>
          {section.startsWith('finance-') && !collapsed && <div className="ml-4 space-y-1 border-l border-cyan-200 pl-2">
            {financeSections.map(([id, label, Icon]) => <button key={id} type="button" onClick={() => { setSection(id); setMobileMenu(false); }} className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[11px] font-semibold transition ${section === id ? 'bg-cyan-100 text-cyan-900' : 'text-slate-500 hover:bg-white/70 hover:text-slate-800'}`}>
              <Icon size={14} /><span>{label}</span>
            </button>)}
          </div>}
          <button type="button" title={collapsed ? 'Payment' : undefined} onClick={() => { setSection('payment-summary'); setMobileMenu(false); }} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 ${collapsed ? 'justify-center px-2' : ''} ${section.startsWith('payment-') ? 'bg-[#0f6a8a] text-white shadow-sm shadow-cyan-900/10' : 'text-slate-600 hover:bg-white/60 hover:text-slate-800'}`}>
            <CreditCard size={17} className={section.startsWith('payment-') ? 'text-white' : 'text-slate-500'} />{!collapsed && <span>Payment</span>}
          </button>
          {section.startsWith('payment-') && !collapsed && <div className="ml-4 space-y-1 border-l border-cyan-200 pl-2">
            {paymentSections.map(([id, label, Icon]) => <button key={id} type="button" onClick={() => { setSection(id); setMobileMenu(false); }} className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[11px] font-semibold transition ${section === id ? 'bg-cyan-100 text-cyan-900' : 'text-slate-500 hover:bg-white/70 hover:text-slate-800'}`}>
              <Icon size={14} /><span>{label}</span>
            </button>)}
          </div>}
        </nav>
        <div className="mt-4 h-px w-full bg-gradient-to-r from-slate-200 via-slate-300 to-slate-200" />
        <button type="button" onClick={onLogout} title={collapsed ? 'Log out' : undefined} className={`mt-3 flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 ${collapsed ? 'justify-center px-2' : ''}`}><LogOut size={17} />{!collapsed && 'Log out'}</button>
      </aside>
      <main className={`min-h-screen transition-all ${collapsed ? 'lg:pl-[90px]' : 'lg:pl-72'}`}>
        <header className="sticky top-0 z-20 flex h-[72px] items-center justify-between border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-7">
          <div className="flex items-center gap-3">
            <button type="button" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" aria-label="Open navigation" onClick={() => setMobileMenu(true)}><Menu size={20} /></button>
            <div><p className="text-[9px] font-bold uppercase tracking-[0.18em] text-cyan-700">INONI · Platform administration</p><h1 className="mt-0.5 text-sm font-extrabold">{sectionLabels[section]}</h1></div>
          </div>
          <div className="hidden items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500 sm:flex"><Shield size={15} className="text-emerald-600" /> Super Admin</div>
        </header>
        <div className="mx-auto max-w-[1500px] p-4 sm:p-7">
          {section === 'dashboard' && <DashboardSection user={user} onSection={setSection} />}
          {section === 'schools' && <SchoolsSection />}
          {section === 'applications' && <SchoolsSection applicationsOnly />}
          {section === 'users' && <UsersSection />}
          {section === 'reports' && <ReportsSection />}
          {section === 'notifications' && <NotificationsSection />}
          {section === 'audit' && <AuditSection />}
          {section === 'settings' && <SettingsSection />}
          {section.startsWith('finance-') && <FinanceSection key={section} category={section === 'finance-overview' ? '' : section.replace('finance-', '')} />}
          {section === 'payment-summary' && <Suspense fallback={<PaymentSectionLoading />}><FinancePaymentSummaryPage /></Suspense>}
          {section === 'payment-history' && <Suspense fallback={<PaymentSectionLoading />}><FinancePaymentHistoryPage user={user} /></Suspense>}
          {section === 'payment-category-change' && <Suspense fallback={<PaymentSectionLoading />}><FinancePaymentCategoryChangePage /></Suspense>}
        </div>
      </main>
    </div>
  );
}

function PaymentSectionLoading() {
  return <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm font-semibold text-slate-500">Loading payment tools…</div>;
}

const financeCategoryLabels = {
  'school-fees': 'School Fees',
  'school-feeding': 'School Feeding',
  transport: 'Transport',
  'school-uniform': 'School Uniform',
  'school-material': 'School Material',
};

function FinanceSection({ category }) {
  const [summary, setSummary] = useState(null);
  const [payments, setPayments] = useState({ payments: [], total: 0, filteredPaid: 0, page: 1, pageSize: 20 });
  const [schools, setSchools] = useState({ schools: [], total: 0, page: 1, pageSize: 20 });
  const [filters, setFilters] = useState({ status: '', channel: '', dateFrom: '', dateTo: '', search: '', school: '' });
  const [appliedFilters, setAppliedFilters] = useState(filters);
  const [schoolSearch, setSchoolSearch] = useState('');
  const [schoolSearchInput, setSchoolSearchInput] = useState('');
  const [page, setPage] = useState(1);
  const [schoolPage, setSchoolPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const currentRequestId = ++requestId.current;
    try {
      const categoryParams = category ? { category } : {};
      const [summaryResult, paymentResult, schoolResult] = await Promise.all([
        api.get('/platform-admin/finance/summary', { params: categoryParams }),
        api.get('/platform-admin/finance/payments', {
          params: { ...categoryParams, ...appliedFilters, page, pageSize: 20 },
        }),
        api.get('/platform-admin/finance/schools', {
          params: { ...categoryParams, search: schoolSearch, page: schoolPage, pageSize: 20 },
        }),
      ]);
      if (currentRequestId !== requestId.current) return;
      setSummary(summaryResult.data);
      setPayments(paymentResult.data);
      setSchools(schoolResult.data);
      setError('');
    } catch (requestError) {
      if (currentRequestId !== requestId.current) return;
      setError(requestError.response?.data?.error || 'Unable to load platform finance records.');
    } finally {
      if (currentRequestId === requestId.current) setLoading(false);
    }
  }, [category, appliedFilters, page, schoolPage, schoolSearch]);

  useEffect(() => { void load(); }, [load]);
  const refresh = () => { setLoading(true); setError(''); void load(); };
  const changePage = (nextPage) => { setLoading(true); setError(''); setPage(nextPage); };
  const changeSchoolPage = (nextPage) => { setLoading(true); setError(''); setSchoolPage(nextPage); };

  const heading = category ? financeCategoryLabels[category] : 'Finance overview';
  const totals = summary?.totals || {};
  const channelTotals = new Map((summary?.channels || []).map((item) => [item.channel, item]));
  const pageCount = Math.max(1, Math.ceil(payments.total / payments.pageSize));
  const schoolPageCount = Math.max(1, Math.ceil(schools.total / schools.pageSize));

  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="text-xs font-bold uppercase tracking-wider text-cyan-800">Cross-school collections</p><h2 className="mt-2 font-display text-2xl font-black">{heading}</h2><p className="mt-1 text-sm text-slate-500">Payments by school, category, student, payer and recording or cancellation activity.</p></div>
      <button type="button" onClick={refresh} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold hover:border-cyan-500 disabled:opacity-60"><RefreshCw size={15} className={loading ? 'animate-spin' : ''} />Refresh</button>
    </div>
    {error && <ErrorBox message={error} onRetry={refresh} />}

    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      {[
        ['Collected today', totals.todayPaid, 'bg-cyan-50 text-cyan-800'],
        ['Collected this week', totals.weekPaid, 'bg-emerald-50 text-emerald-800'],
        ['Total collected', totals.allTimePaid, 'bg-violet-50 text-violet-800'],
        ['Pending checkouts', totals.pending, 'bg-amber-50 text-amber-800', true],
        ['Cancelled / removed', totals.cancelled, 'bg-slate-100 text-slate-700', true],
      ].map(([label, value, tone, isCount]) => <article key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <p className="text-xs font-semibold text-slate-500">{label}</p><p className={`mt-3 inline-flex rounded-lg px-3 py-1.5 text-lg font-black ${tone}`}>{loading ? '—' : `${number(value)}${isCount ? '' : ' RWF'}`}</p>
      </article>)}
    </section>

    <div className="grid gap-5 xl:grid-cols-[1.2fr_.8fr]">
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <SectionHeading title="Collections by category" />
        {loading ? <Loading /> : <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {Object.entries(financeCategoryLabels).filter(([key]) => !category || key === category).map(([key, label]) => {
            const row = summary?.categories?.find((item) => item.category === key);
            return <div key={key} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3"><div><p className="text-xs font-bold text-slate-700">{label}</p><p className="mt-1 text-[10px] text-slate-500">{number(row?.paidCount)} completed payments</p></div><strong className="text-sm text-slate-900">{number(row?.paidAmount)} RWF</strong></div>;
          })}
        </div>}
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <SectionHeading title="Payment channels" />
        {loading ? <Loading /> : <div className="mt-4 space-y-2">
          <ChannelSummary label="Web · Africa’s Talking" data={channelTotals.get('web')} />
          <ChannelSummary label="Manually recorded at school" data={channelTotals.get('manual')} />
          <ChannelSummary label="USSD · Africa’s Talking" data={channelTotals.get('ussd')} />
          <div className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 ${summary?.ussdConfigured ? 'border-sky-200 bg-sky-50' : 'border-dashed border-amber-300 bg-amber-50'}`}><div><p className={`text-xs font-bold ${summary?.ussdConfigured ? 'text-sky-900' : 'text-amber-900'}`}>USSD</p><p className={`mt-1 text-[10px] ${summary?.ussdConfigured ? 'text-sky-800' : 'text-amber-800'}`}>{summary?.ussdConfigured ? 'Africa’s Talking USSD callback is configured.' : 'Set the USSD callback token and service code in backend/.env.'}</p></div><span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700">{summary?.ussdConfigured ? 'Configured' : 'Not configured'}</span></div>
        </div>}
      </section>
    </div>

    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-100 p-5">
        <div><h3 className="font-display text-lg font-bold">School collection totals</h3><p className="mt-1 text-xs text-slate-500">Every school, with today, this week and all-time totals.</p></div>
        <form onSubmit={(event) => { event.preventDefault(); setLoading(true); setError(''); setSchoolSearch(schoolSearchInput.trim()); setSchoolPage(1); }} className="flex gap-2">
          <label className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input aria-label="Search schools in finance report" value={schoolSearchInput} onChange={(event) => setSchoolSearchInput(event.target.value)} placeholder="Find a school" className="rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-xs" /></label>
          <button type="submit" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700">Search</button>
        </form>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-left text-xs">
          <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">School</th><th className="px-4 py-3">Today</th><th className="px-4 py-3">This week</th><th className="px-4 py-3">Total collected</th><th className="px-4 py-3">Payments</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{schools.schools.map((school) => <tr key={school.id} className="hover:bg-slate-50"><td className="px-4 py-3"><p className="font-bold text-slate-800">{school.schoolName}</p><p className="mt-1 text-[10px] text-slate-500">{school.schoolCode} · {school.district || 'District not specified'}</p></td><td className="px-4 py-3 font-semibold">{number(school.todayPaid)} RWF</td><td className="px-4 py-3 font-semibold">{number(school.weekPaid)} RWF</td><td className="px-4 py-3 font-bold text-emerald-800">{number(school.allTimePaid)} RWF</td><td className="px-4 py-3">{number(school.paymentCount)}</td></tr>)}
            {!loading && !schools.schools.length && <tr><td colSpan="5" className="px-4 py-10 text-center text-xs text-slate-500">No schools match this search.</td></tr>}
          </tbody>
        </table>
      </div>
      <Pagination page={schools.page} pageCount={schoolPageCount} total={schools.total} onPage={changeSchoolPage} />
    </section>

    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="border-b border-slate-100 p-5"><h3 className="font-display text-lg font-bold">Payment activity</h3><p className="mt-1 text-xs text-slate-500">Includes completed collections, active checkout attempts and cancellation records. Only completed payments count toward totals.</p></div>
      <form onSubmit={(event) => { event.preventDefault(); setLoading(true); setError(''); setPage(1); setAppliedFilters({ ...filters }); }} className="grid gap-2 border-b border-slate-100 bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-7">
        <select aria-label="Payment status" value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs"><option value="">All statuses</option><option value="paid">Paid</option><option value="pending">Pending</option><option value="failed">Failed</option><option value="cancelled">Cancelled</option><option value="review_required">Needs review</option></select>
        <select aria-label="Payment channel" value={filters.channel} onChange={(event) => setFilters((current) => ({ ...current, channel: event.target.value }))} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs"><option value="">All channels</option><option value="web">Web / Mobile Money</option><option value="manual">Manual</option><option value="ussd">USSD</option></select>
        <input aria-label="Payments from date" type="date" value={filters.dateFrom} onChange={(event) => setFilters((current) => ({ ...current, dateFrom: event.target.value }))} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs" />
        <input aria-label="Payments to date" type="date" value={filters.dateTo} onChange={(event) => setFilters((current) => ({ ...current, dateTo: event.target.value }))} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs" />
        <input aria-label="Filter by school name" value={filters.school} onChange={(event) => setFilters((current) => ({ ...current, school: event.target.value }))} placeholder="School name" className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs" />
        <input aria-label="Search payment activity" value={filters.search} onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))} placeholder="Student, payer, reference" className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs" />
        <button type="submit" className="rounded-xl bg-[#0e728b] px-4 py-2.5 text-xs font-bold text-white">Apply filters</button>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs text-slate-500"><span>{number(payments.total)} records · {number(payments.filteredPaid)} RWF paid in this result</span><span>USSD total: {number(channelTotals.get('ussd')?.paidAmount)} RWF</span></div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1350px] text-left text-xs">
          <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-3">Date</th><th className="px-3 py-3">School</th><th className="px-3 py-3">Category</th><th className="px-3 py-3">Student</th><th className="px-3 py-3">Payer / linked parent</th><th className="px-3 py-3">Amount</th><th className="px-3 py-3">Channel</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Recorded by</th><th className="px-3 py-3">Cancelled by</th><th className="px-3 py-3">Reference / provider status</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{payments.payments.map((payment) => <tr key={payment.id} className="align-top hover:bg-slate-50">
            <td className="whitespace-nowrap px-3 py-3 text-slate-600">{dateTime(payment.occurredAt)}</td>
            <td className="px-3 py-3"><p className="font-bold">{payment.schoolName || 'School unavailable'}</p><p className="mt-1 text-[10px] text-slate-500">ID {payment.schoolId}</p></td>
            <td className="px-3 py-3">{financeCategoryLabels[payment.category] || payment.category}</td>
            <td className="px-3 py-3"><p className="font-semibold">{payment.studentName || 'Student unavailable'}</p><p className="mt-1 text-[10px] text-slate-500">{payment.admissionNumber || '—'}</p></td>
            <td className="px-3 py-3"><p>{payment.payerName || 'Not recorded'}</p><p className="mt-1 text-[10px] text-slate-500">{payment.payerPhone || 'Payer identity not captured'}</p></td>
            <td className="whitespace-nowrap px-3 py-3 font-bold">{number(payment.amount)} {payment.currency}</td>
            <td className="px-3 py-3">{payment.channel === 'web' ? 'Web · Mobile Money' : payment.channel === 'ussd' ? 'USSD' : 'Manual'}</td>
            <td className="px-3 py-3"><StatusBadge status={payment.status} /></td>
            <td className="px-3 py-3">{payment.recordedBy || 'Not captured'}</td>
            <td className="px-3 py-3">{payment.cancelledBy || '—'}</td>
            <td className="px-3 py-3"><p>{payment.reference || '—'}</p>{payment.providerStatus && <p className="mt-1 text-[10px] text-slate-500">{payment.providerStatus}</p>}</td>
          </tr>)}
            {!loading && !payments.payments.length && <tr><td colSpan="11" className="px-4 py-10 text-center text-xs text-slate-500">No payment activity matches these filters.</td></tr>}
          </tbody>
        </table>
      </div>
      <Pagination page={payments.page} pageCount={pageCount} total={payments.total} onPage={changePage} />
    </section>
  </div>;
}

function ChannelSummary({ label, data }) {
  return <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3"><div><p className="text-xs font-bold text-slate-700">{label}</p><p className="mt-1 text-[10px] text-slate-500">{number(data?.paidCount)} paid · {number(data?.pending)} pending</p></div><strong className="text-sm text-slate-900">{number(data?.paidAmount)} RWF</strong></div>;
}

function Pagination({ page, pageCount, total, onPage }) {
  return <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3">
    <span className="text-[10px] text-slate-500">Page {page} of {pageCount} · {number(total)} total</span>
    <div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold disabled:opacity-40">Previous</button><button type="button" disabled={page >= pageCount} onClick={() => onPage(page + 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold disabled:opacity-40">Next</button></div>
  </div>;
}

function DashboardSection({ user, onSection }) {
  const [data, setData] = useState(emptyDashboard);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  async function load() {
    setLoading(true); setError('');
    try { const response = await api.get('/platform-admin/dashboard'); setData({ ...emptyDashboard, ...response.data }); }
    catch (requestError) { setError(requestError.response?.data?.error || 'Unable to load the platform overview.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  const metrics = [
    ['Registered schools', data.schools.total, Building2, 'cyan', 'All schools on the platform', 'schools'],
    ['Active schools', data.schools.active, CheckCircle2, 'emerald', 'Schools currently operating', 'schools'],
    ['Inactive schools', data.schools.inactive, Building2, 'blue', 'Schools that need follow-up', 'schools'],
    ['Pending approvals', data.schools.pending, ClipboardCheck, 'amber', 'Applications waiting for review', 'applications'],
    ['Rejected applications', data.schools.rejected, X, 'rose', 'Applications not approved', 'schools'],
    ['Platform users', data.users.total, Users, 'violet', 'Accounts across all schools', 'users'],
    ['Students', data.users.students, UserRound, 'blue', 'Student accounts', 'users'],
    ['Teachers', data.users.teachers, Users, 'orange', 'Teacher accounts', 'users'],
    ['School directors', data.users.directors, Shield, 'teal', 'Director accounts', 'users'],
    ['School admins', data.users.admins, Shield, 'cyan', 'Administrator accounts', 'users'],
    ['Accountants', data.users.accountants, UserRound, 'orange', 'Accountant accounts', 'users'],
    ['Parents', data.users.parents, Users, 'violet', 'Parent accounts', 'users'],
  ];
  return <div className="space-y-6">
    <section className="relative isolate overflow-hidden rounded-3xl bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] px-6 py-7 text-white shadow-lg sm:px-8 sm:py-9">
      <span aria-hidden="true" className="pointer-events-none absolute -right-20 -top-28 -z-10 h-72 w-72 rounded-full border-[36px] border-white/[0.04]" />
      <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-16 -z-10 h-52 w-52 rounded-full border-[24px] border-teal-200/[0.06]" />
      <div className="relative flex flex-wrap items-end justify-between gap-5">
        <div className="max-w-3xl">
          <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-teal-200">Platform overview</p>
          <h2 className="mt-2 font-display text-3xl font-bold tracking-tight sm:text-4xl">Super Admin Dashboard</h2>
          <p className="mt-2 text-sm leading-6 text-slate-200 sm:text-base">Welcome back, {user?.name || 'Super Admin'}. Monitor schools and communities across the platform.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => onSection('schools')} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-[#175365] shadow-sm transition hover:bg-teal-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#175365]"><Plus size={17} />Register school</button>
          <button type="button" onClick={load} disabled={loading} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-white/20 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"><RefreshCw size={16} className={loading ? 'animate-spin' : ''} />Refresh</button>
        </div>
      </div>
    </section>
    {error && <ErrorBox message={error} onRetry={load} />}
    <section aria-label="Platform overview metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{metrics.map(([label, value, Icon, tone, note, target]) => {
      const cardTone = metricCardToneStyle[tone] || metricCardToneStyle.cyan;
      return <button key={label} type="button" onClick={() => onSection(target)} aria-label={`${label}: ${loading ? 'loading' : number(value)}. Open ${target === 'applications' ? 'school applications' : target}.`} className="group relative isolate min-h-[190px] overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition duration-200 hover:-translate-y-1 hover:border-slate-300 hover:shadow-[0_12px_28px_rgba(15,23,42,0.10)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 focus-visible:ring-offset-2">
        <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-1 ${cardTone.accent}`} />
        <span aria-hidden="true" className={`absolute -right-8 -top-10 -z-10 h-28 w-28 rounded-full ${cardTone.glow} opacity-60 blur-2xl transition group-hover:scale-125`} />
        <span className="flex items-center justify-between gap-3">
          <span aria-hidden="true" className={`relative grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-2xl bg-gradient-to-br ring-1 shadow-sm transition duration-200 group-hover:scale-110 group-hover:-rotate-3 group-active:scale-95 ${metricToneStyle[tone] || metricToneStyle.cyan}`}>
            <span className="absolute -right-2 -top-2 h-8 w-8 rounded-full bg-white/60 transition-transform duration-300 group-hover:scale-150" />
            <Icon className="relative z-10 drop-shadow-[0_1px_1px_rgba(15,23,42,0.12)]" size={22} strokeWidth={2.2} />
          </span>
          <span className="rounded-full border border-slate-100 bg-slate-50 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[0.12em] text-slate-400">Platform</span>
        </span>
        <span className="mt-5 block text-sm font-semibold text-slate-600">{label}</span>
        <strong className="mt-1 block truncate font-display text-4xl font-extrabold tracking-tight text-slate-800">{loading ? '—' : number(value)}</strong>
        <span className="mt-2 flex items-center gap-1.5 text-xs font-medium text-slate-500"><i aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${cardTone.accent}`} /><span className="truncate">{note}</span><ArrowRight size={14} className="ml-auto shrink-0 text-slate-400 transition-transform group-hover:translate-x-1 group-hover:text-cyan-700" /></span>
      </button>;
    })}</section>
    <div className="grid gap-5 xl:grid-cols-2">
      <section className="rounded-2xl border border-slate-200 bg-white p-5"><SectionHeading title="Pending school applications" action="Review all" onAction={() => onSection('applications')} />{loading ? <Loading /> : data.pendingSchools.length ? <div className="mt-4 divide-y divide-slate-100">{data.pendingSchools.map((school) => <div key={school.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><b className="text-sm">{school.schoolName}</b><p className="mt-1 text-xs text-slate-500">{school.district || 'District not specified'} · {school.email || 'No email'}</p></div><StatusBadge status={school.status} /></div>)}</div> : <EmptyState title="No pending applications" body="New school applications will appear here for review." />}</section>
      <section className="rounded-2xl border border-slate-200 bg-white p-5"><SectionHeading title="Recently registered schools" action="All schools" onAction={() => onSection('schools')} />{loading ? <Loading /> : data.recentSchools.length ? <div className="mt-4 divide-y divide-slate-100">{data.recentSchools.map((school) => <div key={school.id} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><b className="block truncate text-sm">{school.schoolName}</b><p className="mt-1 text-xs text-slate-500">{school.schoolCode} · {dateTime(school.createdAt)}</p></div><StatusBadge status={school.status} /></div>)}</div> : <EmptyState title="No schools registered yet" body="Schools will be listed after registration." />}</section>
      <DistributionCard title="Schools by province" rows={data.schoolsByProvince} loading={loading} />
      <DistributionCard title="Schools by district" rows={data.schoolsByDistrict} loading={loading} />
      <section className="rounded-2xl border border-slate-200 bg-white p-5 xl:col-span-2"><SectionHeading title="Recent administrative activity" action="Open audit logs" onAction={() => onSection('audit')} />{loading ? <Loading /> : data.recentActivity.length ? <div className="mt-3 grid gap-2 sm:grid-cols-2">{data.recentActivity.map((entry) => <div key={entry.id} className="rounded-xl bg-slate-50 p-3"><p className="text-xs font-bold">{entry.action.replaceAll('_', ' ')}</p><p className="mt-1 text-[10px] text-slate-500">{entry.resourceType} {entry.resourceId || ''} · {dateTime(entry.createdAt)}</p></div>)}</div> : <EmptyState title="No platform actions recorded" body="Administrative activity will be listed after platform actions are performed." />}</section>
    </div>
  </div>;
}

function SchoolsSection({ applicationsOnly = false }) {
  const [data, setData] = useState({ schools: [], total: 0, page: 1, pageSize: 20, provinces: [], districts: [] });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(applicationsOnly ? 'pending' : '');
  const [province, setProvince] = useState('');
  const [district, setDistrict] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editor, setEditor] = useState(null);
  const [profile, setProfile] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [notice, setNotice] = useState('');

  async function load() {
    setLoading(true); setError('');
    try {
      const response = await api.get('/platform-admin/schools', { params: { search, status, province, district, sort, page, pageSize: 20 } });
      setData(response.data);
    } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to load schools.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, [search, status, province, district, sort, page]);

  async function changeStatus(school, nextStatus) {
    let reason = '';
    if (nextStatus === 'rejected') {
      reason = window.prompt('Enter the reason for rejecting this school application:') || '';
      if (reason.trim().length < 5) return;
    } else if (!window.confirm(`Are you sure you want to mark ${school.schoolName} as ${nextStatus}?`)) return;
    setBusyId(school.id);
    try {
      await api.patch(`/platform-admin/schools/${school.id}/status`, { status: nextStatus, reason });
      setNotice(`School ${nextStatus}.`); await load();
    } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to update school status.'); }
    finally { setBusyId(null); }
  }
  const title = applicationsOnly ? 'School applications' : 'All schools';
  const hasFilters = Boolean(search || status || province || district || sort !== 'newest');
  const clearFilters = () => {
    setSearch('');
    setStatus(applicationsOnly ? 'pending' : '');
    setProvince('');
    setDistrict('');
    setSort('newest');
    setPage(1);
  };
  return <div className="space-y-5">
    <section className="relative isolate overflow-hidden rounded-3xl bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] px-6 py-7 text-white shadow-lg sm:px-8 sm:py-9">
      <span aria-hidden="true" className="pointer-events-none absolute -right-20 -top-28 -z-10 h-72 w-72 rounded-full border-[36px] border-white/[0.04]" />
      <div className="relative flex flex-wrap items-end justify-between gap-5">
        <div className="max-w-3xl">
          <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-teal-200">Platform directory</p>
          <h2 className="mt-2 font-display text-3xl font-bold tracking-tight sm:text-4xl">{title}</h2>
          <p className="mt-2 text-sm leading-6 text-slate-200 sm:text-base">{applicationsOnly ? 'Review school applications and record platform approval decisions.' : 'Find, review and manage schools registered across the platform.'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-bold">{loading ? 'Loading schools…' : `${number(data.total)} ${applicationsOnly ? 'applications' : 'schools'}`}</span>
          {!applicationsOnly && <button type="button" onClick={() => setEditor({})} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-[#175365] shadow-sm transition hover:bg-teal-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#175365]"><Plus size={17} />Register school</button>}
        </div>
      </div>
    </section>
    {notice && <Notice message={notice} />}
    {error && <ErrorBox message={error} onRetry={load} />}
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-cyan-50 text-cyan-800"><SlidersHorizontal size={18} /></span><div><h3 className="text-sm font-bold text-slate-800">Find a school</h3><p className="mt-0.5 text-xs text-slate-500">Search and refine the platform directory.</p></div></div>
        {hasFilters && <button type="button" onClick={clearFilters} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold text-cyan-800 transition hover:bg-cyan-50"><RotateCcw size={14} />Clear filters</button>}
      </div>
      <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-5">
        <label className="relative sm:col-span-2 xl:col-span-1"><span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wide text-slate-500">Search</span><Search size={15} className="absolute bottom-3 left-3 text-slate-400" /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Name, code, email…" aria-label="Search schools by name, code or email" className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs outline-none transition placeholder:text-slate-400 focus:border-cyan-600 focus:bg-white focus:ring-2 focus:ring-cyan-100" /></label>
        <label><span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wide text-slate-500">Status</span><select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs outline-none transition focus:border-cyan-600 focus:bg-white focus:ring-2 focus:ring-cyan-100"><option value="">All statuses</option>{['pending', 'active', 'approved', 'inactive', 'rejected', 'suspended', 'archived'].map((item) => <option key={item} value={item}>{item.replaceAll('_', ' ')}</option>)}</select></label>
        <label><span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wide text-slate-500">Province</span><select value={province} onChange={(event) => { setProvince(event.target.value); setPage(1); }} className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs outline-none transition focus:border-cyan-600 focus:bg-white focus:ring-2 focus:ring-cyan-100"><option value="">All provinces</option>{data.provinces.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label><span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wide text-slate-500">District</span><select value={district} onChange={(event) => { setDistrict(event.target.value); setPage(1); }} className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs outline-none transition focus:border-cyan-600 focus:bg-white focus:ring-2 focus:ring-cyan-100"><option value="">All districts</option>{data.districts.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label><span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wide text-slate-500">Sort by</span><select value={sort} onChange={(event) => { setSort(event.target.value); setPage(1); }} className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs outline-none transition focus:border-cyan-600 focus:bg-white focus:ring-2 focus:ring-cyan-100"><option value="newest">Newest first</option><option value="name">School name A–Z</option></select></label>
      </div>
    </section>
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4"><div><h3 className="text-sm font-bold text-slate-800">{applicationsOnly ? 'Applications' : 'Registered schools'}</h3><p className="mt-0.5 text-xs text-slate-500">{loading ? 'Updating directory…' : `${number(data.total)} result${data.total === 1 ? '' : 's'} found`}</p></div><span className="rounded-lg bg-slate-50 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-500">Page {page}</span></div>
      {loading ? <Loading /> : !data.schools.length ? <EmptyState title="No schools found" body="Try a different search or filter." /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] text-left text-xs">
            <thead className="bg-slate-50/80 text-[10px] uppercase tracking-wider text-slate-500"><tr>{['School', 'School code', 'Location', 'Contact', 'Registered', 'Status', 'Actions'].map((heading) => <th key={heading} className="px-4 py-3.5 font-extrabold">{heading}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {data.schools.map((school) => <tr key={school.id} className="group transition-colors hover:bg-cyan-50/30">
                <td className="px-4 py-4">
                  <div className="flex items-center gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-cyan-100 bg-gradient-to-br from-white to-cyan-50 text-cyan-800 shadow-sm transition group-hover:scale-105"><Building2 size={18} /></span>
                    <span className="min-w-0">
                  <button type="button" className="max-w-[230px] truncate text-left font-bold text-slate-800 transition hover:text-cyan-700 focus-visible:outline-none focus-visible:underline" onClick={async () => {
                    setProfile({ loading: true });
                    try { const response = await api.get(`/platform-admin/schools/${school.id}`); setProfile(response.data); }
                    catch (requestError) { setProfile(null); setError(requestError.response?.data?.error || 'Unable to load school profile.'); }
                  }}>{school.schoolName}</button>
                  <span className="mt-1 block max-w-[230px] truncate text-[11px] text-slate-500">{school.email || 'No email provided'}</span>
                    </span>
                  </div>
                </td>
                <td className="px-4 py-4"><span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] font-bold text-slate-700">{school.schoolCode}</span></td>
                <td className="px-4 py-4"><span className="flex items-start gap-1.5 text-slate-600"><MapPin size={14} className="mt-0.5 shrink-0 text-cyan-700" /><span>{[school.district, school.province].filter(Boolean).join(', ') || 'Location not specified'}</span></span></td>
                <td className="px-4 py-4"><div className="space-y-1.5">{school.email && <span className="flex max-w-[190px] items-center gap-1.5 truncate text-slate-600"><Mail size={13} className="shrink-0 text-slate-400" /><span className="truncate">{school.email}</span></span>}{school.phone && <span className="flex items-center gap-1.5 text-slate-600"><Phone size={13} className="shrink-0 text-slate-400" />{school.phone}</span>}{!school.email && !school.phone && <span className="text-slate-400">No contact details</span>}</div></td>
                <td className="px-4 py-4"><span className="flex items-center gap-1.5 whitespace-nowrap text-slate-600"><CalendarDays size={13} className="text-slate-400" />{dateTime(school.createdAt)}</span></td>
                <td className="px-4 py-3"><StatusBadge status={school.status} /></td>
                <td className="px-4 py-4"><div className="flex flex-wrap gap-1.5">
                  {school.status === 'pending' && <>
                    <button type="button" disabled={busyId === school.id} onClick={() => changeStatus(school, 'active')} className="rounded-lg bg-emerald-50 px-2.5 py-1.5 font-bold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50">{busyId === school.id ? 'Saving…' : 'Approve'}</button>
                    <button type="button" disabled={busyId === school.id} onClick={() => changeStatus(school, 'rejected')} className="rounded-lg bg-rose-50 px-2.5 py-1.5 font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50">Reject</button>
                  </>}
                  {['suspended', 'inactive'].includes(school.status) && <button type="button" disabled={busyId === school.id} onClick={() => changeStatus(school, 'active')} className="rounded-lg bg-emerald-50 px-2.5 py-1.5 font-bold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50">Reactivate</button>}
                  {['active', 'approved'].includes(school.status) && <button type="button" disabled={busyId === school.id} onClick={() => changeStatus(school, 'suspended')} className="rounded-lg bg-amber-50 px-2.5 py-1.5 font-bold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50">Suspend</button>}
                  {school.status !== 'archived' && <button type="button" disabled={busyId === school.id} onClick={() => changeStatus(school, 'archived')} className="rounded-lg bg-slate-100 px-2.5 py-1.5 font-bold text-slate-600 transition hover:bg-slate-200 disabled:opacity-50">Archive</button>}
                  <button type="button" onClick={() => setEditor(school)} className="rounded-lg bg-slate-100 px-2.5 py-1.5 font-bold text-slate-600 transition hover:bg-cyan-100 hover:text-cyan-900">Edit</button>
                </div></td>
              </tr>)}
            </tbody>
          </table>
        </div>
      )}
      {!loading && data.total > data.pageSize && <Paginator page={page} pageSize={data.pageSize} total={data.total} onChange={setPage} />}
    </section>
    {editor && <SchoolEditor school={editor.id ? editor : null} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); load(); }} />}
    {profile && <SchoolProfileModal profile={profile} onClose={() => setProfile(null)} />}
  </div>;
}

function SchoolEditor({ school, onClose, onSaved }) {
  const [form, setForm] = useState(() => Object.fromEntries(['schoolName', 'schoolCode', 'registrationNumber', 'province', 'district', 'sector', 'cell', 'village', 'address', 'email', 'phone', 'schoolType', 'contactPerson', 'logoUrl'].map((key) => [key, school?.[key] || ''])));
  const [levels, setLevels] = useState(Array.isArray(school?.educationLevels) ? school.educationLevels.join(', ') : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function update(event) { setForm((current) => ({ ...current, [event.target.name]: event.target.value })); }
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    const payload = { ...form, educationLevels: levels.split(',').map((value) => value.trim()).filter(Boolean) };
    try {
      if (school) await api.patch(`/platform-admin/schools/${school.id}`, payload);
      else await api.post('/platform-admin/schools', payload);
      onSaved();
    } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to save school details.'); }
    finally { setBusy(false); }
  }
  const labels = { schoolName: 'Official school name', schoolCode: 'School code', registrationNumber: 'Registration number', province: 'Province', district: 'District', sector: 'Sector', cell: 'Cell', village: 'Village', address: 'Physical address', email: 'School email', phone: 'School phone', schoolType: 'School type', contactPerson: 'Contact person', logoUrl: 'School logo URL (HTTPS)' };
  return <Modal title={school ? 'Edit school information' : 'Register a school'} onClose={onClose} wide>
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">{Object.entries(labels).map(([key, label]) => <label key={key} className="grid gap-1.5 text-[11px] font-bold text-slate-600">{label}<input name={key} value={form[key]} onChange={update} required={['schoolName', 'schoolCode'].includes(key)} type={key === 'email' ? 'email' : 'text'} className="rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-normal outline-none focus:border-cyan-600" /></label>)}</div>
      <label className="grid gap-1.5 text-[11px] font-bold text-slate-600">Education levels (comma separated)<input value={levels} onChange={(event) => setLevels(event.target.value)} placeholder="Nursery, Primary, Secondary" className="rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-normal outline-none focus:border-cyan-600" /></label>
      {error && <ErrorBox message={error} />}
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold">Cancel</button><button disabled={busy} className="rounded-xl bg-[#0e728b] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-60">{busy ? 'Saving...' : school ? 'Save changes' : 'Create application'}</button></div>
    </form>
  </Modal>;
}

function SchoolProfileModal({ profile, onClose }) {
  if (profile.loading) return <Modal title="School profile" onClose={onClose}><Loading /></Modal>;
  const { school, users, statistics } = profile;
  return <Modal title={school.schoolName} onClose={onClose} wide>
    <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-mono text-xs text-slate-500">{school.schoolCode} · ID {school.id}</p><p className="mt-1 text-xs text-slate-500">{[school.sector, school.district, school.province].filter(Boolean).join(', ')}</p></div><StatusBadge status={school.status} /></div>
    <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">{[['Users', statistics.users], ['Students', statistics.students], ['Teachers', statistics.teachers], ['Parents', statistics.parents], ['Classes', statistics.classes], ['Subjects', statistics.subjects], ['Attendance rate', `${statistics.attendancePercent}%`], ['Fees recorded', `${number(statistics.totalFeesRecorded)} RWF`]].map(([label, value]) => <div key={label} className="rounded-xl bg-slate-50 p-3"><span className="text-[10px] text-slate-500">{label}</span><b className="mt-1 block text-lg">{value}</b></div>)}</div>
    <div className="mt-5 grid gap-2 text-xs sm:grid-cols-2">{[['Email', school.email], ['Phone', school.phone], ['Type', school.schoolType], ['Registered', dateTime(school.createdAt)], ['Approval date', dateTime(school.approvalDate)], ['Review note', school.reviewReason]].map(([label, value]) => <p key={label} className="rounded-lg bg-slate-50 p-3"><span className="font-bold text-slate-500">{label}: </span>{value || '—'}</p>)}</div>
    <h3 className="mt-5 font-display text-sm font-bold">School users</h3><div className="mt-2 max-h-56 overflow-auto rounded-xl border border-slate-100">{users.length ? users.map((item) => <div key={item.id} className="flex items-center justify-between border-b border-slate-100 px-3 py-2.5 text-xs last:border-0"><span>{item.fullName}<small className="ml-2 text-slate-400">{item.email}</small></span><span className="text-slate-500">{item.role}</span></div>) : <EmptyState title="No school users" body="No associated users were found." />}</div>
    <h3 className="mt-5 font-display text-sm font-bold">Approval and administrative activity</h3><div className="mt-2 max-h-44 overflow-auto rounded-xl border border-slate-100">{profile.activity.length ? profile.activity.map((entry) => <div key={entry.id} className="border-b border-slate-100 px-3 py-2.5 text-xs last:border-0"><b>{entry.action.replaceAll('_', ' ')}</b><span className="ml-2 text-slate-400">{dateTime(entry.createdAt)}</span>{entry.metadata?.reason && <p className="mt-1 text-slate-500">{entry.metadata.reason}</p>}</div>) : <EmptyState title="No school review history" body="School approvals and administrative reviews will be recorded here." />}</div>
  </Modal>;
}

function UsersSection() {
  const [data, setData] = useState({ users: [], total: 0, pageSize: 20 });
  const [schools, setSchools] = useState([]);
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedUser, setSelectedUser] = useState(null);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    api.get('/platform-admin/schools', { params: { pageSize: 50 } })
      .then(({ data: result }) => setSchools(result.schools))
      .catch((requestError) => setError(requestError.response?.data?.error || 'Unable to load the school filter.'));
  }, []);
  async function load() {
    setLoading(true); setError('');
    try { const response = await api.get('/platform-admin/users', { params: { search, role, schoolId, page, pageSize: 20 } }); setData(response.data); }
    catch (requestError) { setError(requestError.response?.data?.error || 'Unable to load platform users.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, [search, role, schoolId, page]);
  async function toggleStatus(person) {
    const action = person.isActive ? 'deactivate' : 'activate';
    if (!window.confirm(`Are you sure you want to ${action} ${person.fullName}?`)) return;
    try { await api.patch(`/platform-admin/users/${person.id}/status`, { isActive: !person.isActive }); setNotice(`User ${action}d.`); setSelectedUser(null); await load(); }
    catch (requestError) { setError(requestError.response?.data?.error || 'Unable to update user status.'); }
  }
  async function sendResetCode(person) {
    if (!window.confirm(`Send a password reset code to ${person.email}?`)) return;
    setError(''); setNotice('');
    try {
      const response = await api.post('/auth/forgot-password', { identifier: person.email });
      setNotice(`Password reset code sent to ${response.data.destination}.`);
    } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to request a secure password reset.'); }
  }
  return <div className="space-y-5"><div><p className="text-xs font-bold uppercase tracking-wider text-cyan-800">Platform directory</p><h2 className="mt-2 font-display text-2xl font-black">All users</h2><p className="mt-1 text-sm text-slate-500">Review role and school membership. Super Admin accounts are protected.</p></div>
    {error && <ErrorBox message={error} onRetry={load} />}{notice && <Notice message={notice} />}
    <div className="flex flex-wrap gap-3 rounded-2xl border border-slate-200 bg-white p-4"><label className="relative min-w-56 flex-1"><Search size={15} className="absolute left-3 top-3 text-slate-400" /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search name, email or username" className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-xs outline-none focus:border-cyan-600" /></label><select value={role} onChange={(event) => { setRole(event.target.value); setPage(1); }} className="rounded-xl border border-slate-200 px-3 py-2.5 text-xs"><option value="">All school roles</option>{roles.map((item) => <option key={item} value={item}>{item.replace('_', ' ')}</option>)}</select><select value={schoolId} onChange={(event) => { setSchoolId(event.target.value); setPage(1); }} className="max-w-56 rounded-xl border border-slate-200 px-3 py-2.5 text-xs"><option value="">All schools</option>{schools.map((school) => <option key={school.id} value={school.id}>{school.schoolName}</option>)}</select></div>
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">{loading ? <Loading /> : data.users.length ? <div className="overflow-x-auto"><table className="w-full min-w-[800px] text-left text-xs"><thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500"><tr>{['User', 'Role', 'School', 'Added', 'Status', 'Action'].map((heading) => <th key={heading} className="px-4 py-3">{heading}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{data.users.map((person) => <tr key={person.id}><td className="px-4 py-3"><button type="button" onClick={() => setSelectedUser(person)} className="text-left font-bold hover:text-cyan-700">{person.fullName}</button><span className="mt-1 block text-[10px] text-slate-400">{person.email} · {person.username}</span></td><td className="px-4 py-3 capitalize">{person.role.replace('_', ' ')}</td><td className="px-4 py-3">{person.schoolName || '—'}</td><td className="px-4 py-3">{dateTime(person.createdAt)}</td><td className="px-4 py-3"><StatusBadge status={person.isActive ? 'active' : 'inactive'} /></td><td className="px-4 py-3"><button type="button" onClick={() => toggleStatus(person)} className={`rounded-lg px-3 py-1.5 font-bold ${person.isActive ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>{person.isActive ? 'Deactivate' : 'Activate'}</button></td></tr>)}</tbody></table></div> : <EmptyState title="No users found" body="Try another search or role filter." />}{!loading && data.total > data.pageSize && <Paginator page={page} pageSize={data.pageSize} total={data.total} onChange={setPage} />}</div>
    {selectedUser && <Modal title="Platform user profile" onClose={() => setSelectedUser(null)}><div className="space-y-2 text-xs">{[['Name', selectedUser.fullName], ['Email', selectedUser.email], ['Username', selectedUser.username], ['Phone', selectedUser.phone], ['Role', selectedUser.role.replaceAll('_', ' ')], ['School', selectedUser.schoolName], ['Joined', dateTime(selectedUser.createdAt)], ['Status', selectedUser.isActive ? 'Active' : 'Inactive']].map(([label, value]) => <p key={label} className="rounded-lg bg-slate-50 p-3"><b className="text-slate-500">{label}: </b>{value || '—'}</p>)}</div><div className="mt-4 flex flex-wrap justify-end gap-2"><button type="button" onClick={() => sendResetCode(selectedUser)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold">Send password reset code</button><button type="button" onClick={() => toggleStatus(selectedUser)} className="rounded-xl bg-[#0e728b] px-4 py-2.5 text-xs font-bold text-white">{selectedUser.isActive ? 'Deactivate account' : 'Activate account'}</button></div></Modal>}
  </div>;
}

function ReportsSection() {
  const [data, setData] = useState(null);
  const [filters, setFilters] = useState({ fromDate: '', toDate: '', province: '', district: '', search: '' });
  const [appliedFilters, setAppliedFilters] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async (params = appliedFilters) => {
    setLoading(true); setError('');
    try { const response = await api.get('/platform-admin/reports', { params }); setData(response.data); }
    catch (requestError) { setError(requestError.response?.data?.error || 'Unable to load platform reports.'); }
    finally { setLoading(false); }
  }, [appliedFilters]);
  useEffect(() => { load(); }, [load]);
  function exportCsv() {
    if (!data) return;
    const rows = [['Report', 'Name', 'Total'], ...Object.entries(data.summary).map(([name, total]) => ['School summary', name, total]), ...data.schoolsByProvince.map((item) => ['Schools by province', item.name, item.total]), ...data.schoolsByDistrict.map((item) => ['Schools by district', item.name, item.total]), ...data.usersByRole.map((item) => ['Users by role', item.role, item.total]), ...data.registrationTrend.map((item) => ['Registration trend', item.month, item.total])];
    const csv = rows.map((row) => row.map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = 'inoni-platform-report.csv'; link.click(); URL.revokeObjectURL(url);
  }
  return <div className="space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wider text-cyan-800">Real platform data</p><h2 className="mt-2 font-display text-2xl font-black">Platform reports</h2></div><div className="flex gap-2"><button type="button" onClick={() => window.print()} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold">Print</button><button type="button" disabled={!data} onClick={exportCsv} className="rounded-xl bg-[#0e728b] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">Export CSV</button></div></div>
    <form onSubmit={(event) => { event.preventDefault(); setAppliedFilters({ ...filters }); }} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-6">
      <input aria-label="From date" type="date" value={filters.fromDate} onChange={(event) => setFilters((current) => ({ ...current, fromDate: event.target.value }))} className="rounded-xl border border-slate-200 px-3 py-2.5 text-xs" />
      <input aria-label="To date" type="date" value={filters.toDate} onChange={(event) => setFilters((current) => ({ ...current, toDate: event.target.value }))} className="rounded-xl border border-slate-200 px-3 py-2.5 text-xs" />
      <select aria-label="Province" value={filters.province} onChange={(event) => setFilters((current) => ({ ...current, province: event.target.value, district: '' }))} className="rounded-xl border border-slate-200 px-3 py-2.5 text-xs"><option value="">All provinces</option>{(data?.provinces || []).map((item) => <option key={item}>{item}</option>)}</select>
      <select aria-label="District" value={filters.district} onChange={(event) => setFilters((current) => ({ ...current, district: event.target.value }))} className="rounded-xl border border-slate-200 px-3 py-2.5 text-xs"><option value="">All districts</option>{(data?.districts || []).map((item) => <option key={item}>{item}</option>)}</select>
      <input aria-label="School search" value={filters.search} onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))} placeholder="School name or code" className="rounded-xl border border-slate-200 px-3 py-2.5 text-xs" />
      <button type="submit" className="rounded-xl bg-[#0e728b] px-4 py-2.5 text-xs font-bold text-white">Apply filters</button>
    </form>
    {error && <ErrorBox message={error} onRetry={() => load(appliedFilters)} />}
    {loading ? <Loading /> : data && <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[['Schools', data.summary.total], ['Active', data.summary.active], ['Pending', data.summary.pending], ['Inactive', data.summary.inactive]].map(([label, value]) => <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">{label}</p><p className="mt-2 text-2xl font-black">{number(value)}</p></div>)}</div>
      <div className="grid gap-5 lg:grid-cols-2"><DistributionCard title="Schools by province" rows={data.schoolsByProvince} /><DistributionCard title="Schools by district" rows={data.schoolsByDistrict} /><DistributionCard title="Users by role" rows={data.usersByRole.map((row) => ({ ...row, name: row.role.replace('_', ' ') }))} /><DistributionCard title="School registrations (last 12 months)" rows={data.registrationTrend.map((row) => ({ ...row, name: new Date(row.month).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) }))} /></div>
    </>}
  </div>;
}

function NotificationsSection() {
  const [items, setItems] = useState([]);
  const [schools, setSchools] = useState([]);
  const [schoolIds, setSchoolIds] = useState([]);
  const [form, setForm] = useState({ title: '', message: '', audience: 'all_schools' });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function load() {
    setLoading(true); setError('');
    try {
      const [history, schoolList] = await Promise.all([
        api.get('/platform-admin/notifications'),
        api.get('/platform-admin/schools', { params: { pageSize: 50 } }),
      ]);
      setItems(history.data.notifications);
      setSchools(schoolList.data.schools);
    }
    catch (requestError) { setError(requestError.response?.data?.error || 'Unable to load platform notifications.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const response = await api.post('/platform-admin/notifications', { ...form, schoolIds });
      setNotice(`In-app announcement added for ${number(response.data.recipientCount)} recipients.`);
      setForm({ title: '', message: '', audience: form.audience }); setSchoolIds([]); await load();
    } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to send announcement.'); }
    finally { setBusy(false); }
  }
  return <div className="grid gap-5 xl:grid-cols-[.9fr_1.1fr]"><section className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-display text-lg font-bold">Send in-app announcement</h2><p className="mt-1 text-xs text-slate-500">Only active school directors and admins receive platform announcements.</p>{error && <div className="mt-4"><ErrorBox message={error} /></div>}{notice && <div className="mt-4"><Notice message={notice} /></div>}<form onSubmit={submit} className="mt-5 grid gap-3"><label className="grid gap-1.5 text-[11px] font-bold">Audience<select value={form.audience} onChange={(event) => setForm((current) => ({ ...current, audience: event.target.value }))} className="rounded-xl border border-slate-200 px-3 py-2.5 text-xs"><option value="all_schools">All school directors and admins</option><option value="school_directors">School directors only</option><option value="school_admins">School admins only</option><option value="selected_schools">Selected schools</option></select></label>{form.audience === 'selected_schools' && <fieldset className="max-h-40 overflow-auto rounded-xl border border-slate-200 p-3"><legend className="px-1 text-[10px] font-bold">Select schools</legend>{schools.map((school) => <label key={school.id} className="flex items-center gap-2 py-1.5 text-xs"><input type="checkbox" checked={schoolIds.includes(school.id)} onChange={(event) => setSchoolIds((current) => event.target.checked ? [...current, school.id] : current.filter((id) => id !== school.id))} />{school.schoolName}</label>)}</fieldset>}<label className="grid gap-1.5 text-[11px] font-bold">Title<input required maxLength={180} value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} className="rounded-xl border border-slate-200 px-3 py-2.5 text-xs" /></label><label className="grid gap-1.5 text-[11px] font-bold">Message<textarea required maxLength={5000} rows={6} value={form.message} onChange={(event) => setForm((current) => ({ ...current, message: event.target.value }))} className="resize-y rounded-xl border border-slate-200 px-3 py-2.5 text-xs" /></label><button disabled={busy} className="rounded-xl bg-[#0e728b] px-4 py-3 text-xs font-bold text-white disabled:opacity-60">{busy ? 'Sending...' : 'Send announcement'}</button></form></section><section className="rounded-2xl border border-slate-200 bg-white p-5"><SectionHeading title="Announcement history" action="Refresh" onAction={load} />{loading ? <Loading /> : items.length ? <div className="mt-4 max-h-[640px] divide-y divide-slate-100 overflow-auto">{items.map((item) => <article key={item.id} className="py-4"><div className="flex items-start justify-between gap-3"><div><h3 className="text-sm font-bold">{item.title}</h3><p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-slate-600">{item.message}</p></div><StatusBadge status="active" /></div><p className="mt-2 text-[10px] text-slate-400">To {item.recipient} · {item.schoolName || 'School'} · {dateTime(item.sentAt)}</p></article>)}</div> : <EmptyState title="No announcements yet" body="Announcements you send will appear here." />}</section></div>;
}

function AuditSection() {
  const [data, setData] = useState({ entries: [], total: 0, pageSize: 20 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  async function load() {
    setLoading(true); setError('');
    try { const response = await api.get('/platform-admin/audit', { params: { page, pageSize: 20 } }); setData(response.data); }
    catch (requestError) { setError(requestError.response?.data?.error || 'Unable to load audit records.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, [page]);
  return <div className="space-y-5"><div><p className="text-xs font-bold uppercase tracking-wider text-cyan-800">Read-only record</p><h2 className="mt-2 font-display text-2xl font-black">Administrative audit logs</h2><p className="mt-1 text-sm text-slate-500">Records platform administration actions and profile access.</p></div>{error && <ErrorBox message={error} onRetry={load} />}<div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">{loading ? <Loading /> : data.entries.length ? <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-xs"><thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500"><tr>{['When', 'Actor', 'Action', 'Resource', 'School', 'Details'].map((item) => <th key={item} className="px-4 py-3">{item}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{data.entries.map((entry) => <tr key={entry.id}><td className="px-4 py-3">{dateTime(entry.createdAt)}</td><td className="px-4 py-3">{entry.actorName || `User ${entry.actorId || 'removed'}`}</td><td className="px-4 py-3 font-bold">{entry.action}</td><td className="px-4 py-3">{entry.resourceType} {entry.resourceId || ''}</td><td className="px-4 py-3">{entry.schoolName || '—'}</td><td className="max-w-64 truncate px-4 py-3 text-slate-500">{JSON.stringify(entry.metadata || {})}</td></tr>)}</tbody></table></div> : <EmptyState title="No administrative activity yet" body="Changes made in this platform panel will be recorded here." />}{!loading && data.total > data.pageSize && <Paginator page={page} pageSize={data.pageSize} total={data.total} onChange={setPage} />}</div></div>;
}

function SettingsSection() {
  const [form, setForm] = useState({ platformName: 'INONI', contactEmail: '', contactPhone: '', address: '', defaultLanguage: 'en', timeZone: 'Africa/Kigali', dateFormat: 'dd/MM/yyyy', maintenanceMode: false });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    api.get('/platform-admin/settings').then(({ data }) => { if (active) setForm((current) => ({ ...current, ...data.settings })); }).catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load platform settings.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try { const response = await api.put('/platform-admin/settings', { settings: form }); setForm((current) => ({ ...current, ...response.data.settings })); setNotice('Platform settings saved.'); }
    catch (requestError) { setError(requestError.response?.data?.error || 'Unable to save platform settings.'); }
    finally { setBusy(false); }
  }
  return <div className="max-w-3xl space-y-5"><div><p className="text-xs font-bold uppercase tracking-wider text-cyan-800">Platform-wide only</p><h2 className="mt-2 font-display text-2xl font-black">System settings</h2><p className="mt-1 text-sm text-slate-500">These settings do not overwrite individual school profiles.</p></div>{error && <ErrorBox message={error} />}{notice && <Notice message={notice} />}{loading ? <Loading /> : <form onSubmit={submit} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">{[['platformName', 'Platform name'], ['contactEmail', 'Contact email'], ['contactPhone', 'Contact phone'], ['address', 'Platform address'], ['defaultLanguage', 'Default language'], ['timeZone', 'Time zone'], ['dateFormat', 'Date format']].map(([key, label]) => <label key={key} className="grid gap-1.5 text-[11px] font-bold text-slate-600">{label}<input type={key === 'contactEmail' ? 'email' : 'text'} value={form[key]} onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.value }))} className="rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-normal outline-none focus:border-cyan-600" /></label>)}<label className="flex items-center gap-3 rounded-xl bg-amber-50 p-3 text-xs font-bold text-amber-900 sm:col-span-2"><input type="checkbox" checked={Boolean(form.maintenanceMode)} onChange={(event) => setForm((current) => ({ ...current, maintenanceMode: event.target.checked }))} />Maintenance mode setting (informational; it does not block school access)</label><div className="sm:col-span-2"><button disabled={busy} className="rounded-xl bg-[#0e728b] px-5 py-3 text-xs font-bold text-white disabled:opacity-60">{busy ? 'Saving...' : 'Save platform settings'}</button></div></form>}</div>;
}

function DistributionCard({ title, rows = [], loading = false }) {
  const max = Math.max(1, ...rows.map((row) => Number(row.total || 0)));
  return <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-display text-sm font-bold">{title}</h3>{loading ? <Loading /> : rows.length ? <div className="mt-4 space-y-3">{rows.slice(0, 10).map((row) => <div key={row.name}><div className="flex justify-between gap-3 text-xs"><span className="truncate text-slate-600">{row.name}</span><b>{number(row.total)}</b></div><div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-cyan-600" style={{ width: `${Math.max(3, Number(row.total || 0) * 100 / max)}%` }} /></div></div>)}</div> : <EmptyState title="No records available" body="There is no data for this breakdown yet." />}</section>;
}

function SectionHeading({ title, action, onAction }) {
  return <div className="flex items-center justify-between gap-3"><h3 className="font-display text-sm font-bold">{title}</h3>{action && <button type="button" onClick={onAction} className="text-[10px] font-bold text-cyan-800 hover:underline">{action}</button>}</div>;
}
function StatusBadge({ status }) { return <span className={`inline-flex rounded-full px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-wide ${statusStyle[status] || statusStyle.inactive}`}>{status}</span>; }
function Loading() { return <div className="grid min-h-28 place-items-center text-xs font-semibold text-slate-500"><span className="inline-flex items-center gap-2"><RefreshCw size={15} className="animate-spin" />Loading live data...</span></div>; }
function EmptyState({ title, body }) { return <div className="grid min-h-28 place-items-center px-4 text-center"><div><p className="text-xs font-bold text-slate-700">{title}</p><p className="mt-1 text-[11px] text-slate-500">{body}</p></div></div>; }
function ErrorBox({ message, onRetry }) { return <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"><span>{message}</span>{onRetry && <button type="button" onClick={onRetry} className="font-bold underline">Retry</button>}</div>; }
function Notice({ message }) { return <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">{message}</div>; }
function Paginator({ page, pageSize, total, onChange }) { const pages = Math.ceil(total / pageSize); return <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-[11px] text-slate-500"><span>Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {number(total)}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)} className="rounded-lg border border-slate-200 p-2 disabled:opacity-40"><ChevronLeft size={15} /></button><span className="self-center">Page {page} / {pages}</span><button type="button" disabled={page >= pages} onClick={() => onChange(page + 1)} className="rounded-lg border border-slate-200 p-2 disabled:opacity-40"><ChevronRight size={15} /></button></div></div>; }
function Modal({ title, onClose, children, wide = false }) { return <div className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-slate-950/50 p-3 sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section role="dialog" aria-modal="true" aria-label={title} className={`my-auto max-h-[92vh] w-full overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6 ${wide ? 'max-w-3xl' : 'max-w-lg'}`}><div className="mb-5 flex items-center justify-between gap-3"><h2 className="font-display text-lg font-bold">{title}</h2><button type="button" onClick={onClose} aria-label="Close dialog" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button></div>{children}</section></div>; }
