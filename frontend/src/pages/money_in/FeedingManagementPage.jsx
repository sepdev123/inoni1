import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, Apple, ArrowDownToLine, ArrowLeft, ArrowUpFromLine,
  BarChart3, CalendarDays, Check, CheckCircle2, ChevronLeft, ChevronRight,
  Coins, Edit3, FileText, Package, Plus, RefreshCw, Search, Trash2, Truck,
  Utensils, Users, WalletCards, Landmark, TrendingDown, TrendingUp, X,
} from 'lucide-react';
import api from '../../lib/api';

const MEALS = ['Breakfast', 'Lunch', 'Dinner'];
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const CATEGORIES = ['Food Purchase', 'Transportation', 'Cooking', 'Kitchen Supplies', 'Other'];
const NAV_ITEMS = [
  ['feeding-parent', "My Children's Meals", Utensils],
  ['feeding-parent-finance', 'School Feeding', WalletCards],
  ['feeding-parent-plans', 'Meal Plan', CalendarDays],
  ['feeding-dashboard', 'Dashboard', BarChart3],
  ['feeding-daily', 'Daily Feeding', Utensils],
  ['feeding-meal-plans', 'Meal Plans', CalendarDays],
  ['feeding-stock', 'Food Stock', Package],
  ['feeding-food-items', 'Food Items', Apple],
  ['feeding-suppliers', 'Suppliers', Truck],
  ['feeding-finance', 'Finance Dashboard', Landmark],
  ['feeding-payments', 'Payments', WalletCards],
  ['feeding-invoices', 'Invoices', FileText],
  ['feeding-expenses', 'Feeding Expenses', Coins],
  ['feeding-budgets', 'Budgets', BarChart3],
  ['feeding-reports', 'Reports', FileText],
];
const baseInput = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100';
const today = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Kigali',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
};
const daysAgo = (days) => {
  const date = new Date(`${today()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
};
const addDays = (dateString, days) => {
  const date = new Date(`${dateString}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const mondayOfWeek = (dateString = today()) => {
  const date = new Date(`${dateString}T00:00:00Z`);
  const dayFromMonday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - dayFromMonday);
  return date.toISOString().slice(0, 10);
};
const currentAcademicYear = () => {
  const [year, month] = today().split('-').map(Number);
  const startYear = year - (month < 7 ? 1 : 0);
  return `${startYear}/${startYear + 1}`;
};
const money = (amount) => `${Number(amount || 0).toLocaleString()} RWF`;
const stockTotalsLabel = (totals = []) => totals.length
  ? totals.map(({ unit, quantity }) => `${Number(quantity || 0).toLocaleString()} ${unit}`).join(' · ')
  : '0';
const errorMessage = (error, fallback) => error.response?.data?.error || fallback;

function Input({ label, children, className = '' }) {
  return <label className={`block space-y-1.5 text-xs font-semibold text-slate-700 ${className}`}>
    <span>{label}</span>{children}
  </label>;
}

function MetricCard({ icon: Icon, label, value, note, tone = 'cyan' }) {
  const tones = {
    cyan: 'bg-cyan-50 text-cyan-700',
    emerald: 'bg-emerald-50 text-emerald-700',
    amber: 'bg-amber-50 text-amber-700',
    rose: 'bg-rose-50 text-rose-700',
    violet: 'bg-violet-50 text-violet-700',
    blue: 'bg-blue-50 text-blue-700',
  };
  return <article className="feeding-metric relative overflow-hidden rounded-2xl border border-cyan-100 bg-white p-5 shadow-sm transition hover:shadow-md sm:p-6">
    <span className="absolute inset-x-0 top-0 h-1 bg-cyan-700" />
    <div className="flex items-center justify-between gap-3">
      <span className={`grid h-12 w-12 place-items-center rounded-xl ${tones[tone]}`}><Icon size={21} /></span>
      <span className="text-right text-xs font-semibold uppercase tracking-wide text-slate-500">{note}</span>
    </div>
    <p className="mt-5 break-words text-2xl font-black tracking-tight text-[#17333d] sm:text-3xl">{value}</p>
    <p className="mt-1 text-sm font-semibold text-slate-600">{label}</p>
  </article>;
}

function FeedingFinanceChart({ expected, paid, overdue, label = 'Expected total' }) {
  const total = Math.max(Number(expected) || 0, 0);
  const paidAmount = Math.min(Math.max(Number(paid) || 0, 0), total);
  const overdueAmount = Math.min(Math.max(Number(overdue) || 0, 0), total - paidAmount);
  const plannedAmount = Math.max(total - paidAmount - overdueAmount, 0);
  const paidPercent = total ? paidAmount / total * 100 : 0;
  const plannedEnd = paidPercent + (total ? plannedAmount / total * 100 : 0);
  const background = total
    ? `conic-gradient(#16a34a 0 ${paidPercent}%, #2563eb ${paidPercent}% ${plannedEnd}%, #dc2626 ${plannedEnd}% 100%)`
    : '#e2e8f0';

  return <section className="grid gap-7 rounded-2xl border border-cyan-100 bg-white p-5 shadow-sm md:grid-cols-[minmax(220px,0.8fr)_1.2fr] md:items-center sm:p-6">
    <div className="flex flex-col items-center justify-center">
      <div role="img" aria-label={`Feeding finance: expected ${money(total)}, paid ${money(paidAmount)}, planned ${money(plannedAmount)}, overdue ${money(overdueAmount)}`} className="grid h-52 w-52 place-items-center rounded-full p-5 shadow-[0_12px_30px_rgba(15,23,42,0.10)] sm:h-56 sm:w-56" style={{ background }}>
        <div className="grid h-full w-full place-items-center rounded-full bg-white text-center shadow-inner">
          <span><strong className="block text-xl font-extrabold text-slate-900 sm:text-2xl">{money(total)}</strong><span className="mt-1 block text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">{label}</span></span>
        </div>
      </div>
      <p className="mt-4 text-center text-xs text-slate-500">School feeding finance distribution</p>
    </div>
    <div className="space-y-3">
      {[
        ['Planned (not yet due)', plannedAmount, 'bg-blue-600', 'text-blue-800', 'Expected amount not yet paid or overdue'],
        ['Paid', paidAmount, 'bg-green-600', 'text-green-800', 'Payments received for feeding'],
        ['Overdue', overdueAmount, 'bg-red-600', 'text-rose-800', 'Unpaid feeding invoices past their due date'],
      ].map(([title, amount, dot, textColor, note]) => <div key={title} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3 sm:p-4">
        <div className="flex min-w-0 items-center gap-3"><span className={`h-3.5 w-3.5 shrink-0 rounded-full ${dot}`} /><div><p className="text-sm font-bold text-slate-800">{title}</p><p className="mt-0.5 text-[11px] text-slate-500">{note}</p></div></div>
        <strong className={`shrink-0 text-sm font-extrabold tabular-nums ${textColor}`}>{money(amount)}</strong>
      </div>)}
      {Number(paid) > total && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Advance payments / future use: <strong>{money(Number(paid) - total)}</strong>. The chart caps paid at expected fees.</p>}
    </div>
  </section>;
}

function ExpenseUsageMetrics({ summary = {} }) {
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
    <MetricCard icon={Coins} label="Today's expenses · stock used" value={money(summary.todayIssuedCost)} note={`Stock out × unit cost · ${summary.currentDate || today()}`} tone="amber" />
    <MetricCard icon={Coins} label="This week's stock usage" value={money(summary.weekExpenses)} note={`${summary.currentWeekStart || 'Current Monday'} – ${summary.currentWeekEnd || 'Sunday'}`} tone="violet" />
    <MetricCard icon={Coins} label="This month's stock usage" value={money(summary.monthExpenses)} note={`${summary.currentMonthStart || 'Month start'} – ${summary.currentMonthEnd || 'Month end'}`} tone="cyan" />
    <MetricCard icon={BarChart3} label="Total expenses" value={money(summary.totalExpenses)} note="All stock-out × unit cost" tone="rose" />
  </div>;
}

function StockSummaryCards({ summary = {} }) {
  const cards = [
    { icon: ArrowDownToLine, label: 'Total stock in', note: 'Received + opening stock', values: summary.stockInByUnit || [], tone: 'emerald' },
    { icon: ArrowUpFromLine, label: 'Total stock out', note: 'Issued to the kitchen', values: summary.stockOutByUnit || [], tone: 'amber' },
    { icon: Package, label: 'Remaining stock', note: 'Stock in minus stock out', values: summary.remainingByUnit || [], tone: 'cyan' },
  ];
  const tones = { emerald: 'bg-emerald-50 text-emerald-700', amber: 'bg-amber-50 text-amber-700', cyan: 'bg-cyan-50 text-cyan-700' };
  return <div className="grid gap-3 sm:grid-cols-3">
    {cards.map(({ icon: Icon, label, note, values, tone }) => <article key={label} className="feeding-metric relative overflow-hidden rounded-2xl border border-cyan-100 bg-white p-5 shadow-sm sm:p-6">
      <span className="absolute inset-x-0 top-0 h-1 bg-cyan-700" />
      <div className="flex items-center justify-between gap-3">
        <span className={`grid h-10 w-10 place-items-center rounded-xl ${tones[tone]}`}><Icon size={19} /></span>
        <span className="text-right text-[10px] font-semibold text-slate-400">{note}</span>
      </div>
      <p className="mt-4 text-xs font-bold text-slate-500">{label}</p>
      <div className="mt-2 flex min-h-8 flex-wrap gap-1.5">
        {values.length ? values.map(({ unit, quantity }) => <span key={unit} className="rounded-lg bg-slate-50 px-2 py-1 text-sm font-bold text-slate-800">
          {Number(quantity || 0).toLocaleString()} <span className="text-[10px] font-semibold text-slate-500">{unit}</span>
        </span>) : <span className="text-sm font-bold text-slate-800">{stockTotalsLabel(values)}</span>}
      </div>
    </article>)}
  </div>;
}

function StatusBadge({ status }) {
  const palette = status === 'In Stock' || status === 'Complete' || status === 'Served' || status === 'active'
    ? 'bg-emerald-50 text-emerald-700'
    : status === 'inactive'
      ? 'bg-slate-100 text-slate-600'
      : status === 'Low Stock' || status === 'In progress' || status === 'Not recorded'
        ? 'bg-amber-50 text-amber-700'
        : 'bg-rose-50 text-rose-700';
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-bold ${palette}`}>{status || 'Out of Stock'}</span>;
}

function EmptyState({ title, detail }) {
  return <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center">
    <Package className="mx-auto text-slate-300" size={28} />
    <p className="mt-3 text-sm font-bold text-slate-700">{title}</p>
    <p className="mt-1 text-xs text-slate-500">{detail}</p>
  </div>;
}

function Table({ columns, rows, empty = 'No records found.' }) {
  if (!rows.length) return <EmptyState title="Nothing to show yet" detail={empty} />;
  return <div className="overflow-x-auto rounded-2xl border border-cyan-100 bg-white shadow-sm">
    <table className="w-full min-w-[720px] text-left text-sm">
      <thead className="bg-cyan-50 text-xs uppercase tracking-wide text-cyan-950">
        <tr><th className="px-4 py-4 font-bold">No.</th>{columns.map((column) => <th key={column.key} className="px-4 py-4 font-bold">{column.label}</th>)}</tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((row, index) => <tr key={row.rowKey ?? row.id ?? `${row.date}-${row.mealType}-${index}`} className={`transition hover:bg-cyan-50 ${index % 2 === 0 ? 'bg-cyan-50/40' : ''}`}>
          <td className="whitespace-nowrap px-4 py-4 font-bold text-cyan-800">{index + 1}</td>
          {columns.map((column) => <td key={column.key} className="px-4 py-4 align-middle text-slate-700">
            {column.render ? column.render(row) : row[column.key] ?? '—'}
          </td>)}
        </tr>)}
      </tbody>
    </table>
  </div>;
}

function Actions({ onEdit, onDelete }) {
  return <div className="flex gap-1">
    {onEdit && <button type="button" onClick={onEdit} aria-label="Edit" className="rounded-lg p-2 text-slate-500 hover:bg-cyan-50 hover:text-cyan-700"><Edit3 size={15} /></button>}
    {onDelete && <button type="button" onClick={onDelete} aria-label="Delete" className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-700"><Trash2 size={15} /></button>}
  </div>;
}

function EntityForm({
  title, fields, initial, onSubmit, onClose, busy, showFoodTotal = false,
  foodTotalTitle = 'Total cost', stockItems = [], stockInMode = false,
}) {
  const [values, setValues] = useState(() => ({ ...initial }));
  const [formError, setFormError] = useState('');
  const change = (key, value) => setValues((current) => {
    const next = { ...current, [key]: value };
    if (stockInMode && key === 'foodItemId') {
      const selectedItem = stockItems.find((item) => String(item.id) === String(value));
      const previousItem = stockItems.find((item) => String(item.id) === String(current.foodItemId));
      const usingItemDefault = Number(current.purchasePrice || 0) === 0
        || Number(current.purchasePrice || 0) === Number(previousItem?.unitCost || 0);
      if (usingItemDefault) next.purchasePrice = selectedItem?.unitCost ?? 0;
    }
    return next;
  });
  const foodTotal = Number(values.currentQuantity || 0) * Number(values.unitCost || 0);
  const submit = async (event) => {
    event.preventDefault();
    setFormError('');
    const result = await onSubmit(values);
    if (result?.error) setFormError(result.error);
  };
  return <div className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-slate-950/40 p-4">
    <form onSubmit={submit} className="my-auto w-full max-w-2xl space-y-5 rounded-3xl bg-white p-5 shadow-2xl sm:p-7">
      <div className="flex items-start justify-between gap-3">
        <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-700">Feeding management</p><h2 className="mt-1 text-xl font-bold text-slate-800">{title}</h2></div>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((field) => <Input key={field.key} label={field.label} className={field.wide ? 'sm:col-span-2' : ''}>
          {field.type === 'textarea'
            ? <textarea className={`${baseInput} min-h-24 resize-y`} required={field.required} maxLength={field.maxLength} value={values[field.key] ?? ''} placeholder={field.placeholder} onChange={(event) => change(field.key, event.target.value)} />
            : field.type === 'select'
              ? <select className={baseInput} required={field.required} value={values[field.key] ?? ''} onChange={(event) => change(field.key, event.target.value)}>
                {field.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              : <input className={baseInput} type={field.type || 'text'} required={field.required} min={field.min} step={field.step} maxLength={field.maxLength} value={values[field.key] ?? ''} placeholder={field.placeholder} onChange={(event) => change(field.key, event.target.value)} />}
        </Input>)}
      </div>
      {showFoodTotal && <div className="flex items-center justify-between rounded-2xl border border-cyan-100 bg-cyan-50/70 px-4 py-3">
        <div><p className="text-xs font-bold text-cyan-900">{foodTotalTitle}</p><p className="mt-1 text-[11px] text-cyan-800">Quantity × unit cost</p></div>
        <p className="text-lg font-extrabold text-cyan-900">{money(foodTotal)}</p>
      </div>}
      {formError && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2.5 text-xs text-rose-700">{formError}</p>}
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <button type="button" onClick={onClose} className="rounded-xl px-4 py-2.5 text-xs font-bold text-slate-500 hover:bg-slate-50">Cancel</button>
        <button disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-[#147c8f] px-5 py-2.5 text-xs font-bold text-white disabled:opacity-60">{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </form>
  </div>;
}

function WeeklyPlanForm({ weekStart, plans, onSubmit, onClose, busy }) {
  const [meals, setMeals] = useState(() => {
    const initial = Object.fromEntries(
      WEEKDAYS.map((_, index) => [addDays(weekStart, index), Object.fromEntries(MEALS.map((meal) => [meal, '']))]),
    );
    plans.forEach((plan) => {
      if (initial[plan.planDate] && MEALS.includes(plan.mealType)) initial[plan.planDate][plan.mealType] = plan.menu;
    });
    return initial;
  });
  return <div className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-slate-950/50 p-3 sm:p-6">
    <form onSubmit={(event) => { event.preventDefault(); void onSubmit({ weekStart, meals }); }} className="my-auto w-full max-w-7xl space-y-5 rounded-3xl bg-white p-4 shadow-2xl sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-700">Weekly meal planner</p>
          <h2 className="mt-1 text-xl font-bold text-slate-800 sm:text-2xl">{plans.length ? 'Update meal plan' : 'Create meal plan'}</h2>
          <p className="mt-1 text-xs text-slate-500">Enter the menu for each meal. Leave a cell blank if no meal is planned.</p>
          <p className="mt-2 inline-flex items-center gap-2 rounded-lg bg-cyan-50 px-3 py-1.5 text-xs font-bold text-cyan-900">
            <CalendarDays size={14} />Week of {new Date(`${weekStart}T00:00:00`).toLocaleDateString()}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-slate-200">
        <table className="w-full min-w-[900px] table-fixed text-left">
          <thead><tr className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
            <th className="w-36 px-4 py-3 font-bold">Day</th>
            {MEALS.map((meal) => <th key={meal} className="px-4 py-3 font-bold">{meal}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {WEEKDAYS.map((day, index) => {
              const date = addDays(weekStart, index);
              return <tr key={day} className="align-top">
                <th className="bg-slate-50/70 px-4 py-3 text-left">
                  <span className="block text-xs font-bold text-slate-800">{day}</span>
                  <span className="mt-1 block text-[10px] font-medium text-slate-500">{new Date(`${date}T00:00:00`).toLocaleDateString()}</span>
                </th>
                {MEALS.map((meal) => <td key={meal} className="p-2">
                  <textarea
                    className="min-h-20 w-full resize-y rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-700 outline-none transition placeholder:text-slate-300 focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100"
                    maxLength={5000}
                    aria-label={`${day} ${meal} menu`}
                    placeholder={`${meal} menu…`}
                    value={meals[date]?.[meal] || ''}
                    onChange={(event) => setMeals((current) => ({
                      ...current, [date]: { ...current[date], [meal]: event.target.value },
                    }))}
                  />
                </td>)}
              </tr>;
            })}
          </tbody>
        </table>
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <button type="button" onClick={onClose} className="rounded-xl px-4 py-2.5 text-xs font-bold text-slate-500 hover:bg-slate-50">Cancel</button>
        <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-[#147c8f] px-5 py-2.5 text-xs font-bold text-white disabled:opacity-60">
          <Check size={15} />{busy ? 'Saving…' : plans.length ? 'Update weekly plan' : 'Save weekly plan'}
        </button>
      </div>
    </form>
  </div>;
}

export default function FeedingManagementPage({ user, t, onBack, activePage, onNavigate }) {
  const isParent = user?.role === 'parent';
  const isTeacher = user?.role === 'teacher';
  const canManageFinance = ['admin', 'school_admin', 'school_director', 'dos', 'accountant'].includes(user?.role);
  const initialSection = isParent
    ? ['feeding-parent', 'feeding-parent-finance', 'feeding-parent-plans'].includes(activePage) ? activePage : 'feeding-parent'
    : activePage === 'feeding' && isTeacher ? 'feeding-daily'
    : NAV_ITEMS.some(([id]) => id === activePage) ? activePage : 'feeding-dashboard';
  const [section, setSection] = useState(initialSection);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [data, setData] = useState({});
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState(null);
  const [dailyDate, setDailyDate] = useState(today);
  const [dailyMeal, setDailyMeal] = useState('Lunch');
  const [dailyClass, setDailyClass] = useState('');
  const [dailyStatus, setDailyStatus] = useState('all');
  const [dailyNotes, setDailyNotes] = useState('');
  const [reportFrom, setReportFrom] = useState(today);
  const [reportTo, setReportTo] = useState(today);
  const [reportFilters, setReportFilters] = useState({ mealType: '', className: '', foodItemId: '', supplierId: '' });
  const [stockMode, setStockMode] = useState('in');
  const [expenseFrom, setExpenseFrom] = useState(today);
  const [expenseTo, setExpenseTo] = useState(today);
  const [expenseCategory, setExpenseCategory] = useState('');
  const [showFinanceSettings, setShowFinanceSettings] = useState(false);
  const [selectedFinanceClass, setSelectedFinanceClass] = useState('');
  const [financeFeeForm, setFinanceFeeForm] = useState({ scope: 'class', className: '', studentId: '', amount: '', academicYear: currentAcademicYear() });
  const [planWeekStart, setPlanWeekStart] = useState(() => mondayOfWeek());
  const [parentFrom, setParentFrom] = useState(() => daysAgo(6));
  const [parentTo, setParentTo] = useState(today);
  const [parentPlanWeekStart, setParentPlanWeekStart] = useState(() => mondayOfWeek());
  const [parentChildId, setParentChildId] = useState('');
  const [parentClassName, setParentClassName] = useState('');

  const navigate = useCallback((next) => {
    setSection(next);
    setSearch('');
    setError('');
    setNotice('');
    if (onNavigate) onNavigate(next);
  }, [onNavigate]);

  useEffect(() => {
    if (activePage && activePage !== 'feeding' && NAV_ITEMS.some(([id]) => id === activePage)) {
      setSection(isParent
        ? ['feeding-parent', 'feeding-parent-finance', 'feeding-parent-plans'].includes(activePage) ? activePage : 'feeding-parent'
        : activePage === 'feeding-parent' || activePage === 'feeding-parent-plans' ? 'feeding-dashboard' : activePage);
    }
  }, [activePage, isParent]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (section === 'feeding-parent' || section === 'feeding-parent-finance' || section === 'feeding-parent-plans') {
        const from = section === 'feeding-parent-plans' ? parentPlanWeekStart : parentFrom;
        const to = section === 'feeding-parent-plans' ? addDays(parentPlanWeekStart, 6) : parentTo;
        const { data: result } = await api.get('/feeding/parent', {
          params: { from, to },
        });
        setData((current) => ({ ...current, parentFeeding: result }));
      } else if (section === 'feeding-dashboard') {
        const dashboardRequest = api.get('/feeding/dashboard');
        if (canManageFinance) {
          const [dashboardResult, paymentResult, invoiceResult, budgetResult, settingsResult, studentResult] = await Promise.all([
            dashboardRequest,
            api.get('/feeding/finance/payments'),
            api.get('/feeding/finance/invoices'),
            api.get('/feeding/finance/budgets'),
            api.get('/feeding/finance/settings'),
            api.get('/feeding/finance/students'),
          ]);
          setData({
            ...dashboardResult.data,
            financePayments: paymentResult.data.payments || [],
            financeInvoices: invoiceResult.data.invoices || [],
            financeBudgets: budgetResult.data.budgets || [],
            financeSettings: settingsResult.data.settings || [],
            financeStudents: studentResult.data.students || [],
          });
        } else {
          const { data: result } = await dashboardRequest;
          setData(result);
        }
      } else if (section === 'feeding-daily') {
        const classRequest = isParent ? Promise.resolve(null) : api.get('/feeding/classes');
        if (!isParent && !dailyClass) {
          const classResult = await classRequest;
          setData((current) => ({ ...current, students: [], classes: classResult.data.classes || [] }));
          return;
        }
        const [dailyResult, classResult] = await Promise.all([
          api.get('/feeding/daily', { params: { date: dailyDate, mealType: dailyMeal, className: dailyClass || undefined } }),
          classRequest,
        ]);
        setData((current) => ({ ...current, students: dailyResult.data.students || [], classes: classResult?.data.classes || current.classes || [] }));
        setDailyNotes(dailyResult.data.students?.find((student) => student.notes)?.notes || '');
      } else if (section === 'feeding-meal-plans') {
        const [{ data: planData }, { data: itemData }] = await Promise.all([
          api.get('/feeding/meal-plans', { params: { from: planWeekStart, to: addDays(planWeekStart, 6) } }),
          api.get('/feeding/food-items'),
        ]);
        setData((current) => ({ ...current, plans: planData.plans || [], items: itemData.items || [] }));
      } else if (section === 'feeding-food-items') {
        const [{ data: itemData }, { data: supplierData }] = await Promise.all([api.get('/feeding/food-items'), api.get('/feeding/suppliers')]);
        setData((current) => ({ ...current, items: itemData.items || [], suppliers: supplierData.suppliers || [] }));
      } else if (section === 'feeding-stock') {
        const [{ data: stockData }, { data: transactionData }, { data: supplierData }] = await Promise.all([
          api.get('/feeding/stock'), api.get('/feeding/stock/transactions'), api.get('/feeding/suppliers'),
        ]);
        setData((current) => ({ ...current, stock: stockData.stock || [], stockSummary: stockData.summary || {}, transactions: transactionData.transactions || [], suppliers: supplierData.suppliers || [] }));
      } else if (section === 'feeding-suppliers') {
        const { data: result } = await api.get('/feeding/suppliers');
        setData((current) => ({ ...current, suppliers: result.suppliers || [] }));
      } else if (section === 'feeding-expenses') {
        const [{ data: expenseData }, { data: supplierData }, { data: transactionData }] = await Promise.all([
          api.get('/feeding/expenses', { params: { from: expenseFrom, to: expenseTo, category: expenseCategory || undefined } }),
          api.get('/feeding/suppliers'),
          api.get('/feeding/stock/transactions', { params: { from: expenseFrom, to: expenseTo } }),
        ]);
        setData((current) => ({
          ...current,
          expenses: expenseData.expenses || [],
          expenseSummary: expenseData.summary || {},
          expenseFoodItems: expenseData.foodItems || [],
          expenseOperations: transactionData.transactions || [],
          expenseOperationSummary: transactionData.summary || {},
          suppliers: supplierData.suppliers || [],
        }));
      } else if (['feeding-finance', 'feeding-payments', 'feeding-invoices', 'feeding-budgets'].includes(section)) {
        const [paymentResult, invoiceResult, budgetResult, studentResult, expenseResult, settingsResult] = await Promise.all([
          api.get('/feeding/finance/payments'),
          api.get('/feeding/finance/invoices'),
          api.get('/feeding/finance/budgets'),
          api.get('/feeding/finance/students'),
          api.get('/feeding/expenses'),
          api.get('/feeding/finance/settings'),
        ]);
        setData((current) => ({
          ...current,
          financePayments: paymentResult.data.payments || [],
          financeInvoices: invoiceResult.data.invoices || [],
          financeBudgets: budgetResult.data.budgets || [],
          financeSettings: settingsResult.data.settings || [],
          financeStudents: studentResult.data.students || [],
          expenses: expenseResult.data.expenses || [],
          financeExpenseSummary: expenseResult.data.summary || {},
        }));
      } else if (section === 'feeding-reports') {
        const { data: result } = await api.get('/feeding/reports', {
          params: { from: reportFrom, to: reportTo, ...reportFilters },
        });
        const [{ data: itemData }, { data: supplierData }, { data: classData }] = await Promise.all([
          api.get('/feeding/food-items'), api.get('/feeding/suppliers'), api.get('/feeding/classes'),
        ]);
        setData((current) => ({
          ...current, report: result, items: itemData.items || [],
          suppliers: supplierData.suppliers || [], classes: classData.classes || [],
        }));
      }
    } catch (requestError) {
      setError(errorMessage(requestError, 'Could not load Feeding data. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, [section, dailyDate, dailyMeal, dailyClass, isParent, canManageFinance, reportFrom, reportTo, reportFilters, expenseFrom, expenseTo, expenseCategory, planWeekStart, parentFrom, parentTo, parentPlanWeekStart]);

  useEffect(() => { void load(); }, [load]);

  const act = async (request, fallback, onSuccess) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await request();
      onSuccess?.(response.data);
      setNotice(response.data.message || 'Feeding information saved.');
      setModal(null);
      await load();
      return true;
    } catch (requestError) {
      const message = errorMessage(requestError, fallback || 'Could not complete this action.');
      setError(message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const deleteRecord = async (endpoint, label) => {
    if (!window.confirm(`Delete this ${label}? This action cannot be undone.`)) return;
    await act(() => api.delete(endpoint), `Could not delete ${label}.`);
  };

  const removeFoodItem = async (row) => {
    const confirmed = window.confirm(
      `Remove ${row.foodName} from the food catalogue? Items with stock history will be archived instead so their operations and reports stay intact.`,
    );
    if (!confirmed) return;
    await act(() => api.delete(`/feeding/food-items/${row.id}`), 'Could not remove this food item.');
  };

  const openForm = (type, row = null) => setModal({ type, row });
  const filterRows = (rows, fields) => {
    const query = search.trim().toLowerCase();
    return query ? rows.filter((row) => fields.some((key) => String(row[key] ?? '').toLowerCase().includes(query))) : rows;
  };
  const navItems = isParent ? NAV_ITEMS.filter(([id]) => ['feeding-parent', 'feeding-parent-finance', 'feeding-parent-plans'].includes(id))
    : isTeacher ? NAV_ITEMS.filter(([id]) => id === 'feeding-daily')
      : NAV_ITEMS.filter(([id]) => id !== 'feeding-parent');

  const dailyStudents = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (data.students || []).filter((student) => {
      const matchesSearch = !query || `${student.studentName} ${student.admissionNumber} ${student.className}`.toLowerCase().includes(query);
      const matchesStatus = dailyStatus === 'all'
        || (dailyStatus === 'served' && student.served)
        || (dailyStatus === 'not-served' && !student.served);
      return matchesSearch && matchesStatus;
    });
  }, [data.students, search, dailyStatus]);

  const saveDaily = async () => {
    if (!dailyClass) {
      setError('Select a class before saving daily feeding.');
      return;
    }
    await act(() => api.post('/feeding/daily', {
      date: dailyDate,
      mealType: dailyMeal,
      className: dailyClass,
      notes: dailyNotes,
      records: (data.students || []).map((student) => ({ studentId: student.studentId, served: Boolean(student.served) })),
    }), 'Could not save daily feeding records.');
  };

  const saveFeedingFinanceSetting = async (event) => {
    event.preventDefault();
    const payload = {
      scope: financeFeeForm.scope,
      className: financeFeeForm.className,
      studentId: financeFeeForm.scope === 'student' ? Number(financeFeeForm.studentId) : undefined,
      academicYear: financeFeeForm.academicYear.trim(),
      amount: Number(financeFeeForm.amount),
    };
    if (!payload.className || !payload.academicYear || !Number.isFinite(payload.amount) || payload.amount <= 0
      || (payload.scope === 'student' && !payload.studentId)) {
      setError('Select a class, choose whether the fee applies to the class or one student, and enter a valid fee.');
      return;
    }
    const saved = await act(
      () => api.put('/feeding/finance/settings', payload),
      'Could not save school feeding settings.',
    );
    if (saved) {
      setShowFinanceSettings(false);
      setFinanceFeeForm((current) => ({ ...current, scope: 'class', className: '', studentId: '', amount: '' }));
    }
  };

  const saveWeeklyPlan = async (payload) => {
    const meals = Object.fromEntries(Object.entries(payload.meals).map(([date, dailyMeals]) => [
      date,
      Object.fromEntries(MEALS.map((meal) => [meal, String(dailyMeals[meal] || '').trim()])),
    ]));
    await act(
      () => api.post('/feeding/meal-plans/week', { weekStart: payload.weekStart, meals }),
      'Could not save the weekly meal plan.',
      (result) => setData((current) => ({ ...current, plans: result.plans || [] })),
    );
  };

  const saveEntity = async (values) => {
    if (!modal) {
      const message = 'Could not save because the form is no longer open.';
      setError(message);
      return { error: message };
    }
    const { type, row } = modal;
    let operation;
    switch (type) {
      case 'plan':
        operation = {
          url: row ? `/feeding/meal-plans/${row.id}` : '/feeding/meal-plans',
          method: row ? 'put' : 'post',
          body: { ...values, foodItems: String(values.foodItems || '').split(',').map((item) => item.trim()).filter(Boolean) },
        };
        break;
      case 'item':
        operation = { url: row ? `/feeding/food-items/${row.id}` : '/feeding/food-items', method: row ? 'put' : 'post', body: values };
        break;
      case 'supplier':
        operation = { url: row ? `/feeding/suppliers/${row.id}` : '/feeding/suppliers', method: row ? 'put' : 'post', body: values };
        break;
      case 'expense':
        operation = { url: row ? `/feeding/expenses/${row.id}` : '/feeding/expenses', method: row ? 'put' : 'post', body: values };
        break;
      case 'finance-invoice':
        operation = { url: row ? `/feeding/finance/invoices/${row.id}` : '/feeding/finance/invoices', method: row ? 'put' : 'post', body: values };
        break;
      case 'finance-payment':
        operation = { url: row ? `/feeding/finance/payments/${row.id}` : '/feeding/finance/payments', method: row ? 'put' : 'post', body: values };
        break;
      case 'finance-budget':
        operation = { url: row ? `/feeding/finance/budgets/${row.id}` : '/feeding/finance/budgets', method: row ? 'put' : 'post', body: values };
        break;
      case 'stock':
        operation = { url: `/feeding/stock/${stockMode}`, method: 'post', body: values };
        break;
      case 'transaction':
        if (!row?.id) {
          const message = 'Select a stock operation before saving.';
          setError(message);
          return { error: message };
        }
        operation = { url: `/feeding/stock/transactions/${row.id}`, method: 'put', body: values };
        break;
      default: {
        const message = `Cannot save unsupported Feeding form: ${type}.`;
        setError(message);
        return { error: message };
      }
    }
    const action = () => api[operation.method](operation.url, operation.body);
    const success = await act(action, `Could not save ${type}.`);
    return success ? null : { error: `Could not save ${type}. See the message above and check the entered values.` };
  };

  const renderModal = () => {
    if (!modal) return null;
    const { type, row } = modal;
    if (type === 'plan') {
      return <WeeklyPlanForm
        weekStart={planWeekStart}
        plans={data.plans || []}
        onSubmit={saveWeeklyPlan}
        onClose={() => setModal(null)}
        busy={busy}
      />;
    }
    const supplierOptions = [['', 'No supplier'], ...(data.suppliers || []).map((item) => [String(item.id), item.supplierName])];
    const studentOptions = [['', 'Select student'], ...(data.financeStudents || []).map((student) => [
      String(student.id),
      `${student.fullName} · ${student.className || 'Unassigned'}${student.admissionNumber ? ` · ${student.admissionNumber}` : ''}`,
    ])];
    let title;
    let fields;
    let initial;
    if (type === 'item') {
      title = row ? 'Edit food item' : 'Add food item';
      fields = [
        { key: 'foodName', label: 'Food name', required: true, maxLength: 160 },
        { key: 'category', label: 'Category', required: true, maxLength: 100 },
        { key: 'unit', label: 'Unit', required: true, maxLength: 30, placeholder: 'kg, litre, bag…' },
        ...(!row ? [{ key: 'currentQuantity', label: 'Opening quantity', type: 'number', min: '0', step: '0.01', required: true }] : [{ key: 'currentQuantity', label: 'Current quantity', type: 'number', min: '0', step: '0.01', required: true }]),
        { key: 'minimumStock', label: 'Minimum stock', type: 'number', min: '0', step: '0.01', required: true },
        { key: 'maximumStock', label: 'Maximum stock', type: 'number', min: '0', step: '0.01' },
        { key: 'unitCost', label: 'Unit cost (RWF)', type: 'number', min: '0', step: '0.01' },
        { key: 'supplierId', label: 'Supplier', type: 'select', options: supplierOptions },
        { key: 'expiryDate', label: 'Expiry date', type: 'date' },
        { key: 'status', label: 'Status', type: 'select', options: [['active', 'Active'], ['inactive', 'Inactive']] },
        { key: 'notes', label: 'Notes', type: 'textarea', wide: true },
      ];
      initial = row
        ? { ...row, currentQuantity: Number(row.currentQuantity), minimumStock: Number(row.minimumStock), maximumStock: row.maximumStock ?? '', unitCost: Number(row.unitCost), supplierId: row.supplierId ? String(row.supplierId) : '' }
        : { foodName: '', category: 'Other', unit: 'kg', currentQuantity: 0, minimumStock: 0, maximumStock: '', unitCost: 0, supplierId: '', expiryDate: '', status: 'active', notes: '' };
    } else if (type === 'supplier') {
      title = row ? 'Edit supplier' : 'Add supplier';
      fields = [
        { key: 'supplierName', label: 'Supplier name', required: true, maxLength: 180 },
        { key: 'company', label: 'Company' },
        { key: 'phone', label: 'Phone' },
        { key: 'email', label: 'Email', type: 'email' },
        { key: 'address', label: 'Address', type: 'textarea', wide: true },
        { key: 'foodCategories', label: 'Food categories supplied', type: 'textarea', wide: true },
        { key: 'status', label: 'Status', type: 'select', options: [['active', 'Active'], ['inactive', 'Inactive']] },
        { key: 'notes', label: 'Notes', type: 'textarea', wide: true },
      ];
      initial = row || { supplierName: '', company: '', phone: '', email: '', address: '', foodCategories: '', notes: '', status: 'active' };
    } else if (type === 'expense') {
      title = row ? 'Edit feeding expense' : 'Record feeding expense';
      fields = [
        { key: 'date', label: 'Date', type: 'date', required: true },
        { key: 'category', label: 'Category', type: 'select', required: true, options: CATEGORIES.map((category) => [category, category]) },
        { key: 'description', label: 'Description', required: true, maxLength: 240 },
        { key: 'amount', label: 'Amount (RWF)', type: 'number', min: '0.01', step: '0.01', required: true },
        { key: 'paymentMethod', label: 'Payment method', required: true },
        { key: 'supplierId', label: 'Supplier', type: 'select', options: supplierOptions },
        { key: 'referenceNumber', label: 'Reference number' },
        { key: 'notes', label: 'Notes', type: 'textarea', wide: true },
      ];
      initial = row ? { ...row, supplierId: row.supplierId ? String(row.supplierId) : '' }
        : { date: today(), category: 'Food Purchase', description: '', amount: '', paymentMethod: 'Cash', supplierId: '', referenceNumber: '', notes: '' };
    } else if (type === 'finance-invoice') {
      title = row ? 'Edit feeding invoice' : 'Create feeding invoice';
      fields = [
        { key: 'studentId', label: 'Student', type: 'select', required: true, options: studentOptions },
        { key: 'invoiceNumber', label: 'Invoice number', required: true, maxLength: 60 },
        { key: 'description', label: 'Description', required: true, maxLength: 180 },
        { key: 'amount', label: 'Amount (RWF)', type: 'number', min: '0.01', step: '0.01', required: true },
        { key: 'dueDate', label: 'Due date', type: 'date', required: true },
      ];
      initial = row ? { ...row, studentId: String(row.studentId), dueDate: String(row.dueDate).slice(0, 10) }
        : { studentId: '', invoiceNumber: '', description: 'School feeding', amount: '', dueDate: today() };
    } else if (type === 'finance-payment') {
      title = row ? 'Edit feeding payment' : 'Record feeding payment';
      fields = [
        { key: 'studentId', label: 'Student', type: 'select', required: true, options: studentOptions },
        { key: 'amount', label: 'Amount (RWF)', type: 'number', min: '0.01', step: '0.01', required: true },
        { key: 'reference', label: 'Payment reference', required: true, maxLength: 120 },
        { key: 'paidAt', label: 'Payment date', type: 'date', required: true },
      ];
      initial = row ? { ...row, studentId: String(row.studentId), paidAt: String(row.paidAt).slice(0, 10) }
        : { studentId: '', amount: '', reference: '', paidAt: today() };
    } else if (type === 'finance-budget') {
      title = row ? 'Edit feeding budget' : 'Create feeding budget';
      fields = [
        { key: 'name', label: 'Budget name', required: true, maxLength: 120 },
        { key: 'fiscalYear', label: 'Fiscal year', required: true, maxLength: 20 },
        { key: 'amount', label: 'Amount (RWF)', type: 'number', min: '0.01', step: '0.01', required: true },
        { key: 'status', label: 'Status', type: 'select', options: [['draft', 'Draft'], ['approved', 'Approved'], ['closed', 'Closed']] },
        { key: 'description', label: 'Description', type: 'textarea', wide: true, maxLength: 10000 },
      ];
      initial = row || { name: '', fiscalYear: '2026/2027', amount: '', status: 'draft', description: '' };
    } else if (type === 'transaction') {
      title = 'Edit stock operation';
      fields = [
        { key: 'transactionType', label: 'Operation', type: 'select', required: true, options: [['in', 'Stock in'], ['out', 'Stock out']] },
        { key: 'quantity', label: 'Quantity', type: 'number', min: '0.01', step: '0.01', required: true },
        { key: 'date', label: 'Operation date', type: 'date', required: true },
        { key: 'unitCost', label: 'Unit cost (RWF)', type: 'number', min: '0', step: '0.01', required: true },
        { key: 'supplierId', label: 'Supplier', type: 'select', options: supplierOptions },
        { key: 'paymentMethod', label: 'Payment method' },
        { key: 'mealType', label: 'Meal', type: 'select', options: [['', 'Not specified'], ...MEALS.map((meal) => [meal, meal])] },
        { key: 'expiryDate', label: 'Expiry date', type: 'date' },
        { key: 'referenceNumber', label: 'Batch / reference number' },
        { key: 'reason', label: 'Reason', required: true, maxLength: 240 },
        { key: 'notes', label: 'Notes', type: 'textarea', wide: true },
      ];
      initial = {
        ...row,
        transactionType: row.transactionType,
        quantity: Number(row.quantity),
        date: String(row.date).slice(0, 10),
        unitCost: Number(row.unitCost),
        supplierId: row.supplierId ? String(row.supplierId) : '',
        mealType: row.mealType || '',
        expiryDate: row.expiryDate ? String(row.expiryDate).slice(0, 10) : '',
        paymentMethod: row.paymentMethod || 'Other',
      };
    } else {
      title = stockMode === 'in' ? 'Receive food stock' : 'Record food usage';
      fields = [
        { key: 'foodItemId', label: 'Food item', type: 'select', required: true, options: [['', 'Select food item'], ...(data.stock || []).map((item) => [String(item.id), `${item.foodName} · ${item.quantity} ${item.unit}`])] },
        { key: 'quantity', label: 'Quantity', type: 'number', min: '0.01', step: '0.01', required: true },
        { key: stockMode === 'in' ? 'dateReceived' : 'date', label: stockMode === 'in' ? 'Date received' : 'Date used', type: 'date', required: true },
        ...(stockMode === 'in' ? [
          { key: 'supplierId', label: 'Supplier', type: 'select', options: supplierOptions },
          { key: 'purchasePrice', label: 'Unit purchase price (RWF)', type: 'number', min: '0', step: '0.01' },
          { key: 'expiryDate', label: 'Expiry date', type: 'date' },
          { key: 'referenceNumber', label: 'Batch / reference number' },
          { key: 'paymentMethod', label: 'Payment method' },
        ] : [
          { key: 'mealType', label: 'Meal', type: 'select', options: [['', 'Select meal'], ...MEALS.map((meal) => [meal, meal])] },
          { key: 'reason', label: 'Reason', required: true },
        ]),
        { key: 'notes', label: 'Notes', type: 'textarea', wide: true },
      ];
      initial = stockMode === 'in'
        ? { foodItemId: '', quantity: '', dateReceived: today(), supplierId: '', purchasePrice: 0, expiryDate: '', referenceNumber: '', paymentMethod: 'Cash', notes: '' }
        : { foodItemId: '', quantity: '', date: today(), mealType: '', reason: '', notes: '' };
    }
    return <EntityForm
      title={title}
      fields={fields}
      initial={initial}
      onSubmit={saveEntity}
      onClose={() => setModal(null)}
      busy={busy}
      showFoodTotal={type === 'item'}
      foodTotalTitle={row && type === 'item' ? 'Current stock value' : 'Total cost'}
      stockItems={data.stock || []}
      stockInMode={type === 'stock' && stockMode === 'in'}
    />;
  };

  const title = NAV_ITEMS.find(([id]) => id === section)?.[1] || 'Feeding Dashboard';
  const toolbar = (heading, description, actionLabel, action) => <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
    <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-700">Feeding management</p><h2 className="mt-1 font-display text-2xl font-bold text-slate-800">{heading}</h2><p className="mt-1 text-sm text-slate-500">{description}</p></div>
    {actionLabel && <button type="button" onClick={action} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#147c8f] px-4 py-3 text-xs font-bold text-white shadow-sm hover:bg-[#106a79]"><Plus size={15} />{actionLabel}</button>}
  </div>;
  const searchBox = <label className="relative block w-full max-w-sm">
    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
    <input className={`${baseInput} pl-9`} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search records…" />
  </label>;

  const renderFinanceDashboard = () => {
    const invoices = data.financeInvoices || [];
    const payments = data.financePayments || [];
    const expenses = data.expenses || [];
    const budgets = data.financeBudgets || [];
    const students = data.financeStudents || [];
    const settings = data.financeSettings || [];
    const academicYear = financeFeeForm.academicYear;
    const classes = [...new Set(students.map((student) => student.className || 'Unassigned'))].sort();
    const feeForStudent = (student, className = student.className || 'Unassigned') => {
      const studentSetting = settings.find((item) => item.scope === 'student'
        && Number(item.studentId) === Number(student.id) && item.academicYear === academicYear);
      if (studentSetting) return Number(studentSetting.amount || 0);
      const classSetting = settings.find((item) => item.scope === 'class'
        && item.className === className && item.academicYear === academicYear);
      return Number(classSetting?.amount || 0);
    };
    const classSummaries = classes.map((className) => {
      const classStudents = students.filter((student) => (student.className || 'Unassigned') === className);
      const studentIds = new Set(classStudents.map((student) => Number(student.id)));
      const classInvoices = invoices.filter((invoice) => studentIds.has(Number(invoice.studentId)));
      const classPayments = payments.filter((payment) => studentIds.has(Number(payment.studentId)));
      const expectedFees = classStudents.reduce((sum, student) => sum + feeForStudent(student, className), 0);
      const totalInvoiced = classInvoices.reduce((sum, item) => sum + Number(item.amount || 0), 0);
      const totalPaid = classPayments.reduce((sum, item) => sum + Number(item.amount || 0), 0);
      const futureUse = classStudents.reduce((sum, student) => {
        const fee = feeForStudent(student, className);
        const studentPaid = payments
          .filter((payment) => Number(payment.studentId) === Number(student.id))
          .reduce((value, payment) => value + Number(payment.amount || 0), 0);
        return sum + Math.max(studentPaid - fee, 0);
      }, 0);
      return {
        className,
        students: classStudents,
        totalStudents: classStudents.length,
        expectedFees,
        totalInvoiced,
        totalPaid,
        outstanding: Math.max(expectedFees - totalPaid, 0),
        futureUse,
      };
    });
    const invoiced = classSummaries.reduce((sum, item) => sum + item.totalInvoiced, 0);
    const paid = classSummaries.reduce((sum, item) => sum + item.totalPaid, 0);
    const expectedFees = classSummaries.reduce((sum, item) => sum + item.expectedFees, 0);
    const outstanding = classSummaries.reduce((sum, item) => sum + item.outstanding, 0);
    const futureUse = classSummaries.reduce((sum, item) => sum + item.futureUse, 0);
    const expenseTotal = expenses.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const budgetTotal = budgets.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const overdueAmount = (rows) => rows.reduce((sum, invoice) => (
      String(invoice.dueDate || '').slice(0, 10) < today() && invoice.status !== 'paid'
        ? sum + Number(invoice.remainingAmount ?? invoice.amount ?? 0)
        : sum
    ), 0);

    if (selectedFinanceClass) {
      const selectedSummary = classSummaries.find((item) => item.className === selectedFinanceClass);
      const selectedStudents = selectedSummary?.students || [];
      const selectedStudentIds = new Set(selectedStudents.map((student) => Number(student.id)));
      const selectedOverdue = overdueAmount(invoices.filter((invoice) => selectedStudentIds.has(Number(invoice.studentId))));
      return <div className="space-y-6">
        <button type="button" onClick={() => setSelectedFinanceClass('')} className="inline-flex items-center gap-2 text-xs font-bold text-cyan-700 hover:text-cyan-900"><ArrowLeft size={16} />Back to Feeding Finance</button>
        <section className="rounded-3xl bg-gradient-to-r from-[#17333d] to-[#0f6a8a] p-6 text-white shadow-xl">
          <p className="text-[10px] uppercase tracking-[0.2em] text-cyan-100">{academicYear} · School Feeding</p>
          <h2 className="mt-2 font-display text-2xl font-bold">{selectedFinanceClass} · feeding fee records</h2>
        </section>
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard icon={WalletCards} label="Expected fees" value={money(selectedSummary?.expectedFees)} note="Configured class fee × active students" tone="blue" />
          <MetricCard icon={TrendingUp} label="Payments" value={money(selectedSummary?.totalPaid)} note="Payments received" tone="emerald" />
          <MetricCard icon={TrendingDown} label="Outstanding" value={money(selectedSummary?.outstanding)} note="Expected fees less payments" tone="rose" />
          <MetricCard icon={Landmark} label="Future use" value={money(selectedSummary?.futureUse)} note="Overpayments carried forward" tone="amber" />
        </section>
        <FeedingFinanceChart expected={selectedSummary?.expectedFees} paid={selectedSummary?.totalPaid} overdue={selectedOverdue} label={`${selectedSummary?.className || 'Class'} expected`} />
        <Table columns={[
          { key: 'studentName', label: 'Student' },
          { key: 'expected', label: 'Expected fees', render: (row) => money(row.expected) },
          { key: 'paid', label: 'Paid', render: (row) => money(row.paid) },
          { key: 'unpaid', label: 'Unpaid', render: (row) => money(row.unpaid) },
          { key: 'overdue', label: 'Overdue', render: (row) => money(row.overdue) },
          { key: 'future', label: 'Future use', render: (row) => money(row.future) },
          { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
        ]} rows={selectedStudents.map((student) => {
          const expected = feeForStudent(student, selectedFinanceClass);
          const paidForStudent = payments
            .filter((payment) => Number(payment.studentId) === Number(student.id))
            .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
          const unpaid = Math.max(expected - paidForStudent, 0);
          return {
            id: student.id,
            studentName: student.fullName,
            expected,
            paid: paidForStudent,
            unpaid,
            overdue: overdueAmount(invoices.filter((invoice) => Number(invoice.studentId) === Number(student.id))),
            future: Math.max(paidForStudent - expected, 0),
            status: expected > 0 && paidForStudent >= expected ? 'Complete' : paidForStudent > 0 ? 'In progress' : 'Not recorded',
          };
        })} empty="No active students are assigned to this class." />
      </div>;
    }

    return <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-700">School feeding finance</p><h2 className="mt-1 font-display text-2xl font-bold text-slate-800">Feeding Finance Dashboard</h2><p className="mt-1 text-sm text-slate-500">Review fee settings, class balances, payments, invoices, expenses and budgets.</p></div>
        <div className="flex gap-2">
          {canManageFinance && <button type="button" onClick={() => setShowFinanceSettings((open) => !open)} className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-3 text-xs font-bold text-cyan-800 shadow-sm ring-1 ring-cyan-100 hover:bg-cyan-50"><Plus size={15} />Setting school feeding</button>}
          <button type="button" onClick={() => void load()} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-bold text-slate-600"><RefreshCw size={15} className={loading ? 'animate-spin' : ''} />Refresh</button>
        </div>
      </div>
      {showFinanceSettings && canManageFinance && <form onSubmit={saveFeedingFinanceSetting} className="rounded-2xl border border-cyan-100 bg-cyan-50/50 p-5 shadow-sm">
        <div className="flex items-center justify-between gap-4">
          <div><h3 className="font-display text-lg font-bold text-slate-800">School feeding fee setup</h3><p className="mt-1 text-xs text-slate-500">Set one fee for all students in a class, or a different fee for an individual student.</p></div>
          <button type="button" onClick={() => setShowFinanceSettings(false)} className="text-xs font-bold text-slate-400">Close</button>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <select required value={financeFeeForm.className} onChange={(event) => setFinanceFeeForm((current) => ({ ...current, className: event.target.value, studentId: '' }))} className={baseInput}>
            <option value="">Select class</option>{classes.map((className) => <option key={className}>{className}</option>)}
          </select>
          <select value={financeFeeForm.scope} onChange={(event) => setFinanceFeeForm((current) => ({ ...current, scope: event.target.value, studentId: '' }))} className={baseInput}>
            <option value="class">All students in class</option><option value="student">One student</option>
          </select>
          {financeFeeForm.scope === 'student' && <select required value={financeFeeForm.studentId} onChange={(event) => setFinanceFeeForm((current) => ({ ...current, studentId: event.target.value }))} disabled={!financeFeeForm.className} className={baseInput}>
            <option value="">Select student</option>
            {students.filter((student) => (student.className || 'Unassigned') === financeFeeForm.className).map((student) => <option key={student.id} value={student.id}>{student.fullName}{student.admissionNumber ? ` · ${student.admissionNumber}` : ''}</option>)}
          </select>}
          <input required type="number" min="0.01" step="0.01" value={financeFeeForm.amount} onChange={(event) => setFinanceFeeForm((current) => ({ ...current, amount: event.target.value }))} placeholder="Feeding fee per student (RWF)" className={baseInput} />
          <input required maxLength={20} value={financeFeeForm.academicYear} onChange={(event) => setFinanceFeeForm((current) => ({ ...current, academicYear: event.target.value }))} placeholder="Academic year" className={baseInput} />
          <button type="submit" disabled={busy || !classes.length} className="rounded-xl bg-[#1d7b91] px-4 py-3 text-xs font-bold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save feeding fee'}</button>
        </div>
      </form>}
      {canManageFinance && settings.length > 0 && <Table columns={[
        { key: 'scope', label: 'Applies to', render: (row) => row.scope === 'student' ? 'One student' : 'All students in class' },
        { key: 'className', label: 'Class' },
        { key: 'studentName', label: 'Student', render: (row) => row.studentName || 'All students' },
        { key: 'academicYear', label: 'Academic year' },
        { key: 'amount', label: 'Fee per student', render: (row) => money(row.amount) },
        { key: 'actions', label: 'Actions', render: (row) => <div className="flex gap-2">
          <button type="button" onClick={() => {
            setFinanceFeeForm({
              scope: row.scope,
              className: row.className,
              studentId: row.studentId ? String(row.studentId) : '',
              amount: String(row.amount),
              academicYear: row.academicYear,
            });
            setShowFinanceSettings(true);
          }} className="rounded-lg border border-slate-200 px-3 py-1.5 text-[10px] font-bold text-slate-600 hover:bg-slate-50">Edit</button>
          <button type="button" onClick={() => void deleteRecord(`/feeding/finance/settings/${row.scope}/${row.id}`, 'feeding fee setting')} className="rounded-lg border border-rose-100 px-3 py-1.5 text-[10px] font-bold text-rose-600 hover:bg-rose-50">Delete</button>
        </div> },
      ]} rows={settings.map((setting) => ({ ...setting, rowKey: `${setting.scope}-${setting.id}` }))} empty="No feeding fee settings have been saved." />}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard icon={WalletCards} label="Expected feeding fees" value={money(expectedFees)} note={academicYear} tone="blue" />
        <MetricCard icon={WalletCards} label="Payments received" value={money(paid)} note={`${payments.length} payments`} tone="emerald" />
        <MetricCard icon={TrendingDown} label="Outstanding balance" value={money(outstanding)} note="Expected fees less payments" tone="rose" />
        <MetricCard icon={Landmark} label="Future use" value={money(futureUse)} note="Overpayments carried forward" tone="amber" />
        <MetricCard icon={FileText} label="Total invoiced" value={money(invoiced)} note={`${invoices.length} invoices`} tone="blue" />
        <MetricCard icon={Coins} label="Recorded expenses" value={money(expenseTotal)} note={`${expenseFrom} – ${expenseTo}`} tone="amber" />
        <MetricCard icon={Landmark} label="Total budgets" value={money(budgetTotal)} note={`${budgets.length} budgets`} tone="violet" />
        <MetricCard icon={ArrowUpFromLine} label="Stock-use expenses" value={money(data.financeExpenseSummary?.totalExpenses)} note="All stock-out × unit cost" tone="cyan" />
      </div>
      <FeedingFinanceChart expected={expectedFees} paid={paid} overdue={overdueAmount(invoices)} />
      <section className="grid gap-4 xl:grid-cols-[1.4fr_0.6fr]">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-5 flex items-center gap-2"><BarChart3 size={18} className="text-cyan-700" /><h3 className="font-display text-base font-bold text-slate-800">Class feeding fee collection</h3></div>
          <div className="space-y-4">{classSummaries.map((item) => {
            const percent = item.expectedFees ? Math.min(item.totalPaid / item.expectedFees * 100, 100) : 0;
            return <div key={item.className}>
              <div className="mb-2 flex items-center justify-between gap-3 text-xs font-semibold text-slate-600">
                <button type="button" onClick={() => setSelectedFinanceClass(item.className)} className="font-bold text-cyan-700 hover:text-cyan-900">{item.className}</button>
                <span>{money(item.totalPaid)} / {money(item.expectedFees)}</span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${percent >= 75 ? 'bg-emerald-500' : percent >= 40 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${Math.max(percent, 6)}%` }} /></div>
            </div>;
          })}{!classSummaries.length && <p className="text-xs text-slate-400">No active classes found.</p>}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-5 flex items-center gap-2"><Users size={18} className="text-cyan-700" /><h3 className="font-display text-base font-bold text-slate-800">By class</h3></div>
          <div className="space-y-3">{classSummaries.map((item) => <button key={item.className} type="button" onClick={() => setSelectedFinanceClass(item.className)} className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-left hover:border-cyan-200 hover:bg-cyan-50">
            <span className="text-xs font-bold text-slate-700">{item.className}</span><span className="text-[10px] font-bold text-cyan-700">View</span>
          </button>)}</div>
        </div>
      </section>
      <div className="grid gap-4 md:grid-cols-3">
        {[
          ['feeding-invoices', 'Invoices', 'Create and review feeding invoices.'],
          ['feeding-payments', 'Payments', 'Record and review student payments.'],
          ['feeding-expenses', 'Expenses', 'Review stock costs and feeding expenses.'],
          ['feeding-budgets', 'Budgets', 'Plan and track feeding budgets.'],
        ].map(([target, label, description]) => <button key={target} type="button" onClick={() => navigate(target)} className="rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-cyan-300 hover:bg-cyan-50/40">
          <span className="text-sm font-bold text-slate-800">{label}</span><p className="mt-1 text-xs text-slate-500">{description}</p>
        </button>)}
      </div>
      <section className="space-y-3">
        <h3 className="text-sm font-bold text-slate-800">Recent feeding payments</h3>
        <Table columns={[
          { key: 'studentName', label: 'Student' }, { key: 'amount', label: 'Amount', render: (row) => money(row.amount) },
          { key: 'reference', label: 'Reference' }, { key: 'paidAt', label: 'Date', render: (row) => String(row.paidAt || '').slice(0, 10) },
        ]} rows={payments.slice(0, 5)} empty="Feeding payments will appear here." />
      </section>
    </div>;
  };

  const renderFinancePayments = () => <div className="space-y-5">
    {toolbar('Feeding Payments', 'Record and review payments for school feeding.', 'Record payment', () => openForm('finance-payment'))}
    <Table columns={[
      { key: 'studentName', label: 'Student' }, { key: 'className', label: 'Class' },
      { key: 'amount', label: 'Amount', render: (row) => money(row.amount) }, { key: 'reference', label: 'Reference' },
      { key: 'paidAt', label: 'Date', render: (row) => String(row.paidAt || '').slice(0, 10) },
      { key: 'actions', label: 'Actions', render: (row) => <Actions
        onEdit={() => openForm('finance-payment', row)}
        onDelete={() => void deleteRecord(`/feeding/finance/payments/${row.id}`, 'payment')}
      /> },
    ]} rows={filterRows(data.financePayments || [], ['studentName', 'className', 'reference', 'paidAt'])} empty="Record feeding payments to see them here." />
  </div>;

  const renderFinanceInvoices = () => <div className="space-y-5">
    {toolbar('Feeding Invoices', 'Create invoices and track student feeding balances.', 'Create invoice', () => openForm('finance-invoice'))}
    <Table columns={[
      { key: 'invoiceNumber', label: 'Invoice' }, { key: 'studentName', label: 'Student' },
      { key: 'className', label: 'Class' }, { key: 'description', label: 'Description' },
      { key: 'amount', label: 'Amount', render: (row) => money(row.amount) },
      { key: 'dueDate', label: 'Due date', render: (row) => String(row.dueDate || '').slice(0, 10) },
      { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status === 'paid' ? 'Complete' : row.status === 'partially_paid' ? 'In progress' : row.status === 'overdue' ? 'Overdue' : 'Not recorded'} /> },
      { key: 'actions', label: 'Actions', render: (row) => <Actions
        onEdit={() => openForm('finance-invoice', row)}
        onDelete={() => void deleteRecord(`/feeding/finance/invoices/${row.id}`, 'invoice')}
      /> },
    ]} rows={filterRows(data.financeInvoices || [], ['invoiceNumber', 'studentName', 'className', 'description', 'status'])} empty="Create feeding invoices to see them here." />
  </div>;

  const renderFinanceBudgets = () => <div className="space-y-5">
    {toolbar('Feeding Budgets', 'Plan and monitor the school feeding budget.', 'Create budget', () => openForm('finance-budget'))}
    <Table columns={[
      { key: 'name', label: 'Budget' }, { key: 'fiscalYear', label: 'Fiscal year' },
      { key: 'description', label: 'Description' }, { key: 'amount', label: 'Amount', render: (row) => money(row.amount) },
      { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status === 'approved' ? 'Complete' : row.status === 'closed' ? 'inactive' : 'In progress'} /> },
      { key: 'actions', label: 'Actions', render: (row) => <Actions
        onEdit={() => openForm('finance-budget', row)}
        onDelete={() => void deleteRecord(`/feeding/finance/budgets/${row.id}`, 'budget')}
      /> },
    ]} rows={filterRows(data.financeBudgets || [], ['name', 'fiscalYear', 'description', 'status'])} empty="Create a feeding budget to see it here." />
  </div>;

  const renderDashboard = () => {
    const summary = data.summary || {};
    const financeInvoices = data.financeInvoices || [];
    const financePayments = data.financePayments || [];
    const feedingInvoiced = financeInvoices.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const feedingPaid = financePayments.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    return <div className="space-y-7">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-700">School operations</p><h2 className="mt-1 font-display text-2xl font-bold text-slate-800 sm:text-3xl">Feeding Dashboard</h2><p className="mt-2 text-sm text-slate-500">A live overview of meals, stock and feeding costs.</p></div>
        <button type="button" onClick={() => void load()} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-bold text-slate-600"><RefreshCw size={15} className={loading ? 'animate-spin' : ''} />Refresh</button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <MetricCard icon={Users} label="Total students" value={summary.totalStudents ?? 0} note="Active roster" tone="blue" />
        <MetricCard icon={CalendarDays} label="Expected meals today" value={summary.expectedToday ?? 0} note={`${summary.scheduledMeals ?? 0} scheduled meal types`} tone="violet" />
        <MetricCard icon={CheckCircle2} label="Students served today" value={summary.servedToday ?? 0} note="Recorded servings" tone="emerald" />
        <MetricCard icon={AlertTriangle} label="Not served / unrecorded" value={summary.notServedToday ?? 0} note="Across recorded meals" tone="amber" />
        <MetricCard icon={Utensils} label="Meals recorded today" value={`${summary.mealsRecorded ?? 0} / ${summary.scheduledMeals ?? 0}`} note="Based on today's database schedule" tone="cyan" />
        <MetricCard icon={Apple} label="Available food items" value={summary.availableFoodItems ?? 0} note="In active inventory" tone="emerald" />
        <MetricCard icon={Package} label="Low / out of stock" value={summary.lowStockItems ?? 0} note="Needs attention" tone="rose" />
      </div>
      {canManageFinance && <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard icon={FileText} label="Feeding invoices" value={money(feedingInvoiced)} note={`${financeInvoices.length} invoices`} tone="blue" />
        <MetricCard icon={WalletCards} label="Feeding payments" value={money(feedingPaid)} note={`${financePayments.length} payments`} tone="emerald" />
        <MetricCard icon={Coins} label="Feeding balance due" value={money(Math.max(feedingInvoiced - feedingPaid, 0))} note="Invoices less payments" tone="rose" />
        <MetricCard icon={Landmark} label="Feeding budgets" value={money((data.financeBudgets || []).reduce((sum, item) => sum + Number(item.amount || 0), 0))} note={`${(data.financeBudgets || []).length} budgets`} tone="violet" />
      </section>}
      <ExpenseUsageMetrics summary={summary} />
      <section className="space-y-3">
        <div><h3 className="text-sm font-bold text-slate-800">Food stock movement</h3><p className="mt-1 text-xs text-slate-500">Totals from recorded stock-in and stock-out transactions.</p></div>
        <StockSummaryCards summary={summary} />
      </section>
      <section className="space-y-3">
        <div><h3 className="text-sm font-bold text-slate-800">Today’s meal summary</h3><p className="mt-1 text-xs text-slate-500">Coverage by meal and student roster.</p></div>
        <div className="grid gap-3 lg:grid-cols-3">{(data.meals || []).map((meal) => <article key={meal.mealType} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between"><div><p className="text-xs font-bold uppercase tracking-wide text-cyan-700">{meal.mealType}</p><p className="mt-2 text-2xl font-bold text-slate-800">{meal.percentServed}%</p></div><StatusBadge status={meal.status} /></div>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${meal.percentServed}%` }} /></div>
          <div className="mt-3 flex justify-between text-xs text-slate-500"><span>Expected {meal.expected}</span><span>Served {meal.served}</span><span>Not served {meal.notServed}</span></div>
        </article>)}</div>
      </section>
      <div className="grid gap-5 xl:grid-cols-2">
        <section className="space-y-3"><div><h3 className="text-sm font-bold text-slate-800">Food stock overview</h3><p className="mt-1 text-xs text-slate-500">Items closest to their minimum quantity.</p></div>
          <Table columns={[
            { key: 'foodName', label: 'Food item' },
            { key: 'stockIn', label: 'Stock in', render: (row) => `${Number(row.stockIn || 0).toLocaleString()} ${row.unit}` },
            { key: 'stockOut', label: 'Stock out', render: (row) => `${Number(row.stockOut || 0).toLocaleString()} ${row.unit}` },
            { key: 'remainingQuantity', label: 'Remaining', render: (row) => `${Number(row.remainingQuantity ?? row.currentQuantity ?? 0).toLocaleString()} ${row.unit}` },
            { key: 'minimumStock', label: 'Minimum', render: (row) => `${row.minimumStock} ${row.unit}` }, { key: 'stockStatus', label: 'Status', render: (row) => <StatusBadge status={row.stockStatus} /> },
          ]} rows={(data.foodStock || []).slice(0, 8).map((item) => ({
            ...item,
            stockIn: Number(item.stockIn || 0),
            stockOut: Number(item.stockOut || 0),
            remainingQuantity: Math.max(Number(item.remainingQuantity ?? item.currentQuantity ?? 0), 0),
          }))} empty="Add food items to see your inventory." />
        </section>
        <section className="space-y-3"><div><h3 className="text-sm font-bold text-slate-800">Alerts</h3><p className="mt-1 text-xs text-slate-500">Items requiring attention today.</p></div>
          {(data.alerts || []).length ? <div className="space-y-2">{data.alerts.map((alert, index) => <div key={`${alert.type}-${index}`} className="flex items-start gap-3 rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-xs text-amber-900"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{alert.message}</div>)}</div>
            : <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-4 text-xs text-emerald-800"><CheckCircle2 className="mb-2" size={18} />No feeding alerts right now.</div>}
        </section>
      </div>
      <section className="space-y-3"><div><h3 className="text-sm font-bold text-slate-800">Recent feeding activity</h3><p className="mt-1 text-xs text-slate-500">Latest saved class and meal summaries.</p></div>
        <Table columns={[
          { key: 'date', label: 'Date', render: (row) => new Date(row.date).toLocaleDateString() }, { key: 'mealType', label: 'Meal' },
          { key: 'className', label: 'Class' }, { key: 'expectedStudents', label: 'Expected' }, { key: 'studentsServed', label: 'Served' },
          { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> }, { key: 'recordedBy', label: 'Recorded by' },
        ]} rows={data.recentActivity || []} empty="Daily feeding activity will appear here." />
      </section>
      <section className="space-y-3"><div><h3 className="text-sm font-bold text-slate-800">Recent expenses</h3><p className="mt-1 text-xs text-slate-500">Latest costs recorded for school feeding.</p></div>
        <Table columns={[
          { key: 'date', label: 'Date', render: (row) => new Date(row.date).toLocaleDateString() }, { key: 'description', label: 'Description' },
          { key: 'amount', label: 'Amount', render: (row) => money(row.amount) }, { key: 'paymentMethod', label: 'Payment method' }, { key: 'recordedBy', label: 'Recorded by' },
        ]} rows={data.recentExpenses || []} empty="Recorded feeding expenses will appear here." />
      </section>
    </div>;
  };

  const renderDaily = () => <div className="space-y-5">
    {toolbar('Daily Feeding', isParent ? 'View meal records for your linked children.' : 'Choose a class and meal, then mark every student served or not served.', null, null)}
    <div className="grid gap-3 rounded-2xl border border-cyan-100 bg-cyan-50/60 p-4 sm:grid-cols-2 lg:grid-cols-4">
      <Input label="Feeding date"><input type="date" className={baseInput} value={dailyDate} onChange={(event) => setDailyDate(event.target.value)} /></Input>
      <Input label="Meal"><select className={baseInput} value={dailyMeal} onChange={(event) => setDailyMeal(event.target.value)}>{MEALS.map((meal) => <option key={meal}>{meal}</option>)}</select></Input>
      {!isParent && <Input label="Class"><select className={baseInput} value={dailyClass} onChange={(event) => setDailyClass(event.target.value)}><option value="">Select a class</option>{(data.classes || []).map((item) => <option key={item.name}>{item.name}</option>)}</select></Input>}
      <Input label="Serving status"><select className={baseInput} value={dailyStatus} onChange={(event) => setDailyStatus(event.target.value)}><option value="all">All statuses</option><option value="served">Served</option><option value="not-served">Not served</option></select></Input>
    </div>
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">{searchBox}
      {!isParent && <button type="button" onClick={() => setData((current) => ({ ...current, students: (current.students || []).map((student) => ({ ...student, served: true })) }))} className="rounded-xl border border-emerald-200 bg-white px-4 py-2.5 text-xs font-bold text-emerald-700">Mark all served</button>}
    </div>
    {loading ? <div className="rounded-2xl bg-white p-10 text-center text-sm text-slate-500">Loading daily feeding…</div>
      : <Table columns={[
        { key: 'studentName', label: 'Student' }, { key: 'admissionNumber', label: 'Student ID' }, { key: 'className', label: 'Class' },
        { key: 'mealType', label: 'Meal' }, { key: 'feedingDate', label: 'Date' },
        { key: 'served', label: 'Status', render: (row) => isParent
          ? <StatusBadge status={row.recordId ? (row.served ? 'Served' : 'Not served') : 'Not recorded'} />
          : <button type="button" onClick={() => setData((current) => ({ ...current, students: current.students.map((student) => student.studentId === row.studentId ? { ...student, served: !student.served } : student) }))} className={`rounded-full px-3 py-1.5 text-[10px] font-bold ${row.served ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{row.served ? 'Served' : 'Not served'}</button> },
        { key: 'recordedBy', label: 'Recorded by', render: (row) => row.recordedBy || '—' },
        ...(!isParent && !isTeacher ? [{
          key: 'actions',
          label: '',
          render: (row) => row.recordId
            ? <Actions onDelete={() => void deleteRecord(`/feeding/daily/${row.recordId}`, 'feeding record')} />
            : '—',
        }] : []),
      ]} rows={dailyStudents} empty={isParent ? 'Your linked children have no feeding records for this date.' : dailyClass ? 'No active students found in this class.' : 'Choose a class to load its active students.'} />}
    {!isParent && <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-end">
      <Input label="Notes for this meal" className="flex-1"><textarea className={`${baseInput} min-h-11 resize-y`} maxLength="2000" value={dailyNotes} onChange={(event) => setDailyNotes(event.target.value)} placeholder="Optional notes for the class and meal" /></Input>
      <button type="button" disabled={!dailyClass || !data.students?.length || busy} onClick={() => void saveDaily()} className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-3 text-xs font-bold text-white disabled:opacity-50"><Check size={15} />{busy ? 'Saving…' : 'Save feeding records'}</button>
    </div>}
  </div>;

  const renderParentFeedingNavigation = () => <nav aria-label="Parent feeding navigation" className="flex flex-wrap gap-2 rounded-2xl border border-cyan-100 bg-white p-3 shadow-sm">
    {[
      ['feeding-parent', "My Children's Meals", Utensils],
      ['feeding-parent-finance', 'School Feeding', WalletCards],
      ['feeding-parent-plans', 'Meal Plan', CalendarDays],
    ].map(([id, label, Icon]) => <button key={id} type="button" onClick={() => navigate(id)} className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition ${section === id ? 'bg-[#0f6a8a] text-white shadow-sm' : 'bg-slate-50 text-slate-600 hover:bg-cyan-50 hover:text-cyan-800'}`}>
      <Icon size={15} />{label}
    </button>)}
  </nav>;

  const renderParentFeeding = () => {
    const feeding = data.parentFeeding || {};
    const children = feeding.children || [];
    const plans = feeding.plans || [];
    const selectedChild = children.find((child) => String(child.studentId) === parentChildId);
    const records = (feeding.records || []).filter((record) => (
      !selectedChild || String(record.studentId) === String(selectedChild.studentId)
    ));
    const servedCount = records.filter((record) => record.served).length;
    const selectedLabel = selectedChild?.studentName || 'All linked children';
    return <div className="space-y-6">
      {toolbar('My children’s meals', 'See meal plans and recorded meals for children linked to your account.', null, null)}
      {renderParentFeedingNavigation()}
      <section className="rounded-3xl border border-cyan-100 bg-gradient-to-br from-cyan-50 via-white to-emerald-50 p-4 sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-800">Family meal portal</p>
            <h3 className="mt-1 text-lg font-bold text-slate-800">Choose a child and date range</h3>
            <p className="mt-1 text-xs text-slate-500">Meal information is loaded from your school’s feeding records.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="From date"><input type="date" className={baseInput} value={parentFrom} max={parentTo} onChange={(event) => setParentFrom(event.target.value)} /></Input>
            <Input label="To date"><input type="date" className={baseInput} value={parentTo} min={parentFrom} onChange={(event) => setParentTo(event.target.value)} /></Input>
          </div>
        </div>
        {children.length > 0 && <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" onClick={() => setParentChildId('')} className={`rounded-xl border px-3 py-2 text-left text-xs font-bold transition ${!parentChildId ? 'border-cyan-700 bg-cyan-800 text-white' : 'border-white bg-white text-slate-600 hover:border-cyan-200'}`}>
            All linked children <span className="ml-1 opacity-75">({children.length})</span>
          </button>
          {children.map((child) => <button key={child.studentId} type="button" onClick={() => setParentChildId(String(child.studentId))} className={`rounded-xl border px-3 py-2 text-left transition ${parentChildId === String(child.studentId) ? 'border-cyan-700 bg-cyan-800 text-white' : 'border-white bg-white text-slate-600 hover:border-cyan-200'}`}>
            <span className="block text-xs font-bold">{child.studentName}</span>
            <span className={`mt-0.5 block text-[10px] ${parentChildId === String(child.studentId) ? 'text-cyan-100' : 'text-slate-400'}`}>{child.className || 'Class not set'} · {child.admissionNumber || 'No student ID'}</span>
          </button>)}
        </div>}
      </section>

      {children.length === 0
        ? <EmptyState title="No linked children found" detail="There are no active students linked to this parent account yet." />
        : <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard icon={Users} label="Children shown" value={selectedChild ? 1 : children.length} note={selectedLabel} tone="blue" />
            <MetricCard icon={Utensils} label="Meals recorded" value={records.length} note="Selected date range" tone="cyan" />
            <MetricCard icon={CheckCircle2} label="Meals served" value={servedCount} note="Confirmed by school" tone="emerald" />
            <MetricCard icon={CalendarDays} label="Meal plans" value={plans.length} note="Published for this range" tone="violet" />
          </div>

          <section className="space-y-3">
            <div><h3 className="text-sm font-bold text-slate-800">Recorded meals</h3><p className="mt-1 text-xs text-slate-500">Meal serving records saved for {selectedLabel.toLowerCase()}.</p></div>
            <Table columns={[
              { key: 'date', label: 'Date', render: (row) => new Date(`${row.date}T00:00:00`).toLocaleDateString() },
              { key: 'studentName', label: 'Child' },
              { key: 'className', label: 'Class' },
              { key: 'mealType', label: 'Meal' },
              { key: 'served', label: 'Serving status', render: (row) => <StatusBadge status={row.served ? 'Served' : 'Not served'} /> },
            ]} rows={records} empty="No meal serving records have been saved for this child and date range." />
          </section>
        </>}
    </div>;
  };

  const renderParentFeedingFinance = () => {
    const children = data.parentFeeding?.children || [];
    const classNames = [...new Set(children.map((child) => child.className || 'Unassigned'))].sort();
    const classSummaries = classNames.map((className) => {
      const classChildren = children.filter((child) => (child.className || 'Unassigned') === className);
      return {
        className,
        children: classChildren,
        expected: classChildren.reduce((sum, child) => sum + Number(child.expected || 0), 0),
        paid: classChildren.reduce((sum, child) => sum + Number(child.paid || 0), 0),
        overdue: classChildren.reduce((sum, child) => sum + Number(child.overdue || 0), 0),
      };
    });
    const classChildren = parentClassName
      ? children.filter((child) => (child.className || 'Unassigned') === parentClassName)
      : children;
    const selectedChild = children.find((child) => String(child.studentId) === parentChildId);
    const financeChildren = selectedChild ? [selectedChild] : classChildren;
    const expectedFeedingFees = financeChildren.reduce((sum, child) => sum + Number(child.expected || 0), 0);
    const feedingPaid = financeChildren.reduce((sum, child) => sum + Number(child.paid || 0), 0);
    const feedingUnpaid = financeChildren.reduce((sum, child) => sum + Number(child.unpaid || 0), 0);
    const feedingOverdue = financeChildren.reduce((sum, child) => sum + Number(child.overdue || 0), 0);
    const feedingFutureUse = financeChildren.reduce((sum, child) => sum + Number(child.futureUse || 0), 0);
    const childrenWithoutFee = financeChildren.filter((child) => Number(child.expected || 0) <= 0);
    const selectedLabel = selectedChild?.studentName || parentClassName || 'all linked children';
    return <div className="space-y-6">
      {toolbar('School Feeding', 'Review planned feeding fees, payments, outstanding balances and future-use credit for your children.', null, null)}
      {renderParentFeedingNavigation()}
      <section className="rounded-3xl border border-cyan-100 bg-gradient-to-br from-cyan-50 via-white to-emerald-50 p-4 sm:p-6">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-800">School feeding finance</p>
          <h3 className="mt-1 text-lg font-bold text-slate-800">Children’s feeding balances</h3>
          <p className="mt-1 text-xs text-slate-500">Expected fees and recorded payments for {selectedLabel}.</p>
        </div>
        {children.length > 0 && <div className="mt-5 space-y-3">
          <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => { setParentClassName(''); setParentChildId(''); }} className={`rounded-xl border px-3 py-2 text-left text-xs font-bold transition ${!parentClassName && !parentChildId ? 'border-cyan-700 bg-cyan-800 text-white' : 'border-white bg-white text-slate-600 hover:border-cyan-200'}`}>
            All linked children <span className="ml-1 opacity-75">({children.length})</span>
          </button>
          {classNames.map((className) => <button key={className} type="button" onClick={() => { setParentClassName(className); setParentChildId(''); }} className={`rounded-xl border px-3 py-2 text-left text-xs font-bold transition ${parentClassName === className && !parentChildId ? 'border-cyan-700 bg-cyan-800 text-white' : 'border-white bg-white text-slate-600 hover:border-cyan-200'}`}>
            {className} <span className="ml-1 opacity-75">({classSummaries.find((item) => item.className === className)?.children.length || 0})</span>
          </button>)}
          </div>
          {classChildren.length > 0 && <div className="flex flex-wrap gap-2">
          {classChildren.map((child) => <button key={child.studentId} type="button" onClick={() => { setParentClassName(child.className || 'Unassigned'); setParentChildId(String(child.studentId)); }} className={`rounded-xl border px-3 py-2 text-left transition ${parentChildId === String(child.studentId) ? 'border-cyan-700 bg-cyan-800 text-white' : 'border-white bg-white text-slate-600 hover:border-cyan-200'}`}>
            <span className="block text-xs font-bold">{child.studentName}</span>
            <span className={`mt-0.5 block text-[10px] ${parentChildId === String(child.studentId) ? 'text-cyan-100' : 'text-slate-400'}`}>{child.className || 'Class not set'} · {child.admissionNumber || 'No student ID'}</span>
          </button>)}
          </div>}
        </div>}
      </section>
      {children.length === 0 ? <EmptyState title="No linked children found" detail="There are no active students linked to this parent account yet." /> : <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard icon={WalletCards} label="Predictable feeding fees" value={expectedFeedingFees > 0 ? money(expectedFeedingFees) : 'Not configured'} note={financeChildren.map((child) => child.academicYear).filter(Boolean).join(', ') || 'Current academic year'} tone="blue" />
          <MetricCard icon={TrendingUp} label="Payments received" value={money(feedingPaid)} note="Feeding payments recorded" tone="emerald" />
          <MetricCard icon={TrendingDown} label="Outstanding" value={expectedFeedingFees > 0 ? money(feedingUnpaid) : '—'} note="Expected fees less payments" tone="rose" />
          <MetricCard icon={Landmark} label="Future use" value={money(feedingFutureUse)} note="Overpayments carried forward" tone="amber" />
        </div>
        <FeedingFinanceChart expected={expectedFeedingFees} paid={feedingPaid} overdue={feedingOverdue} label="Expected feeding fees" />
        {childrenWithoutFee.length > 0 && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">
          Feeding fees are not configured for {childrenWithoutFee.map((child) => child.studentName).join(', ')}. Please contact the school accountant to save the class or student feeding fee.
        </p>}
        {classSummaries.length > 0 && <section className="space-y-3 rounded-2xl border border-cyan-100 bg-white p-4 shadow-sm sm:p-5">
          <div><h3 className="text-sm font-bold text-slate-800">Feeding fees by class</h3><p className="mt-1 text-xs text-slate-500">Select a class to see its linked children and collection progress.</p></div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {classSummaries.map((item) => {
              const percent = item.expected > 0 ? Math.min(item.paid / item.expected * 100, 100) : 0;
              return <button key={item.className} type="button" onClick={() => { setParentClassName(item.className); setParentChildId(''); }} className={`rounded-xl border p-4 text-left transition ${parentClassName === item.className ? 'border-cyan-500 bg-cyan-50' : 'border-slate-200 bg-white hover:border-cyan-300 hover:bg-cyan-50/50'}`}>
                <div className="flex items-center justify-between gap-2"><span className="text-sm font-bold text-slate-800">{item.className}</span><span className="text-[10px] font-semibold text-slate-500">{item.children.length} {item.children.length === 1 ? 'child' : 'children'}</span></div>
                <p className="mt-2 text-xs text-slate-600">{money(item.paid)} paid / {money(item.expected)} expected</p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${percent}%` }} /></div>
              </button>;
            })}
          </div>
        </section>}
        <section className="space-y-3">
          <div><h3 className="text-sm font-bold text-slate-800">Feeding fees by child</h3><p className="mt-1 text-xs text-slate-500">Amounts are based on the school’s saved feeding fee settings and recorded payments.</p></div>
          <Table columns={[
            { key: 'studentName', label: 'Child' },
            { key: 'className', label: 'Class' },
            { key: 'academicYear', label: 'Academic year' },
            { key: 'expected', label: 'Expected fees', render: (row) => Number(row.expected) > 0 ? money(row.expected) : 'Not configured' },
            { key: 'paid', label: 'Paid', render: (row) => money(row.paid) },
            { key: 'unpaid', label: 'Remaining', render: (row) => Number(row.expected) > 0 ? money(row.unpaid) : '—' },
            { key: 'overdue', label: 'Overdue', render: (row) => money(row.overdue) },
            { key: 'futureUse', label: 'Future use', render: (row) => money(row.futureUse) },
          ]} rows={financeChildren} empty="No linked children found." />
        </section>
      </>}
    </div>;
  };

  const renderParentMealPlan = () => {
    const plans = data.parentFeeding?.plans || [];
    return <div className="space-y-6">
      {toolbar('Weekly Meal Plan', 'View the school menu planned for each day of this week.', null, null)}
      {renderParentFeedingNavigation()}
      <section className="flex flex-col justify-between gap-4 rounded-3xl border border-cyan-100 bg-gradient-to-r from-cyan-50 via-white to-emerald-50 p-4 sm:flex-row sm:items-end sm:p-6">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-800">School timetable</p>
          <h3 className="mt-1 text-lg font-bold text-slate-800">Monday – Sunday</h3>
          <p className="mt-1 text-xs text-slate-500">Menus are published by your school’s administrator or finance team.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <button type="button" aria-label="Previous week" onClick={() => setParentPlanWeekStart((current) => addDays(current, -7))} className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 hover:border-cyan-300"><ChevronLeft size={17} /></button>
          <Input label="Week starting Monday"><input type="date" className={baseInput} value={parentPlanWeekStart} onChange={(event) => setParentPlanWeekStart(mondayOfWeek(event.target.value))} /></Input>
          <button type="button" aria-label="Next week" onClick={() => setParentPlanWeekStart((current) => addDays(current, 7))} className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 hover:border-cyan-300"><ChevronRight size={17} /></button>
          <button type="button" onClick={() => setParentPlanWeekStart(mondayOfWeek())} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-600 hover:border-cyan-300">This week</button>
        </div>
      </section>
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[900px] table-fixed text-left">
          <thead><tr className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
            <th className="w-36 px-4 py-3 font-bold">Day</th>
            {MEALS.map((meal) => <th key={meal} className="px-4 py-3 font-bold">{meal}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {WEEKDAYS.map((day, index) => {
              const date = addDays(parentPlanWeekStart, index);
              return <tr key={day} className="align-top hover:bg-cyan-50/20">
                <th className="bg-slate-50/60 px-4 py-4 text-left">
                  <span className="block text-xs font-bold text-slate-800">{day}</span>
                  <span className="mt-1 block text-[10px] font-medium text-slate-500">{new Date(`${date}T00:00:00`).toLocaleDateString()}</span>
                </th>
                {MEALS.map((meal) => {
                  const plan = plans.find((row) => row.date === date && row.mealType === meal);
                  return <td key={meal} className="px-4 py-3">
                    {plan
                      ? <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700">{plan.menu}</p>
                      : <span className="text-xs text-slate-300">No meal planned</span>}
                  </td>;
                })}
              </tr>;
            })}
          </tbody>
        </table>
      </div>
    </div>;
  };

  const renderPlans = () => {
    const plans = data.plans || [];
    const weekCompleted = addDays(planWeekStart, 6) < today();
    return <div className="space-y-5">
      {toolbar('Weekly Meal Plan', 'Build and publish a seven-day menu for the whole school.',
        weekCompleted ? null : plans.length ? 'Update meal plan' : 'Create meal plan',
        weekCompleted ? null : () => openForm('plan'))}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-cyan-100 bg-gradient-to-r from-cyan-50 to-white p-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-800">Selected week</p>
          <p className="mt-1 text-sm font-bold text-slate-800">{new Date(`${planWeekStart}T00:00:00`).toLocaleDateString()} – {new Date(`${addDays(planWeekStart, 6)}T00:00:00`).toLocaleDateString()}</p>
          <p className={`mt-1 text-xs font-semibold ${weekCompleted ? 'text-slate-500' : 'text-emerald-700'}`}>{weekCompleted ? 'Week completed · read-only · available in Feeding Reports' : 'Open week · meal plan can be updated until Sunday ends'}</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <button type="button" aria-label="Previous week" onClick={() => setPlanWeekStart((current) => addDays(current, -7))} className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 hover:border-cyan-300"><ChevronLeft size={17} /></button>
          <Input label="Week starting Monday"><input type="date" className={baseInput} value={planWeekStart} onChange={(event) => setPlanWeekStart(mondayOfWeek(event.target.value))} /></Input>
          <button type="button" aria-label="Next week" onClick={() => setPlanWeekStart((current) => addDays(current, 7))} className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 hover:border-cyan-300"><ChevronRight size={17} /></button>
          <button type="button" onClick={() => setPlanWeekStart(mondayOfWeek())} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-600 hover:border-cyan-300">This week</button>
        </div>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[900px] table-fixed text-left">
          <thead><tr className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
            <th className="w-36 px-4 py-3 font-bold">Day</th>
            {MEALS.map((meal) => <th key={meal} className="px-4 py-3 font-bold">{meal}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {WEEKDAYS.map((day, index) => {
              const date = addDays(planWeekStart, index);
              return <tr key={day} className="align-top hover:bg-cyan-50/20">
                <th className="bg-slate-50/60 px-4 py-4 text-left">
                  <span className="block text-xs font-bold text-slate-800">{day}</span>
                  <span className="mt-1 block text-[10px] font-medium text-slate-500">{new Date(`${date}T00:00:00`).toLocaleDateString()}</span>
                </th>
                {MEALS.map((meal) => {
                  const plan = plans.find((row) => row.planDate === date && row.mealType === meal);
                  return <td key={meal} className="px-4 py-3">
                    {plan
                      ? <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700">{plan.menu}</p>
                      : <span className="text-xs text-slate-300">No meal planned</span>}
                  </td>;
                })}
              </tr>;
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">The weekly plan is saved in the school database, visible to parents from Feeding → Meal Plan, and locked into Reports after Sunday.</p>
    </div>;
  };

  const renderItems = () => {
    const rows = filterRows(data.items || [], ['foodName', 'category', 'unit', 'supplierName', 'stockStatus']);
    return <div className="space-y-5">
      {toolbar('Food Items', 'Maintain your school food catalogue and stock thresholds.', 'Add food item', () => openForm('item'))}
      {searchBox}
      <Table columns={[
        { key: 'foodName', label: 'Food item' }, { key: 'category', label: 'Category' },
        { key: 'currentQuantity', label: 'Current stock', render: (row) => `${row.currentQuantity} ${row.unit}` },
        { key: 'minimumStock', label: 'Minimum stock', render: (row) => `${row.minimumStock} ${row.unit}` },
        { key: 'unitCost', label: 'Unit cost', render: (row) => money(row.unitCost) },
        { key: 'totalCost', label: 'Total cost', render: (row) => money(row.totalCost) },
        { key: 'supplierName', label: 'Supplier' },
        { key: 'expiryDate', label: 'Expiry' }, { key: 'stockStatus', label: 'Stock status', render: (row) => <StatusBadge status={row.status === 'inactive' ? 'inactive' : row.stockStatus} /> },
        { key: 'actions', label: '', render: (row) => <Actions onEdit={() => openForm('item', row)} onDelete={row.status === 'inactive' ? undefined : () => void removeFoodItem(row)} /> },
      ]} rows={rows} empty="Add food items used by the school. No example stock is preloaded." />
    </div>;
  };

  const renderStock = () => {
    const movements = filterRows(data.transactions || [], ['foodName', 'transactionType', 'mealType', 'reason', 'supplierName', 'recordedBy']);
    const stock = data.stock || [];
    return <div className="space-y-5">
      {toolbar('Food Stock', 'Receive deliveries, track kitchen use and keep quantities accurate.', null, null)}
      <div className="flex flex-wrap gap-2"><button type="button" onClick={() => { setStockMode('in'); openForm('stock'); }} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-xs font-bold text-white"><ArrowDownToLine size={15} />Stock in</button><button type="button" onClick={() => { setStockMode('out'); openForm('stock'); }} className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-3 text-xs font-bold text-white"><ArrowUpFromLine size={15} />Stock out</button></div>
      <StockSummaryCards summary={data.stockSummary} />
      <section className="space-y-3">
        <div><h3 className="text-sm font-bold text-slate-800">Stock balance by food item</h3><p className="mt-1 text-xs text-slate-500">Remaining stock is calculated from all stock-in, stock-out and adjustment transactions.</p></div>
        {stock.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {stock.map((item) => {
            const stockIn = Number(item.stockIn || 0);
            const stockOut = Number(item.stockOut || 0);
            const remaining = Math.max(Number(item.remainingQuantity ?? item.currentQuantity ?? item.quantity ?? 0), 0);
            const usedPercent = stockIn > 0 ? Math.min(Math.round((stockOut / stockIn) * 100), 100) : 0;
            return <article key={item.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-4">
                <div className="min-w-0"><h4 className="truncate text-sm font-bold text-slate-800">{item.foodName}</h4><p className="mt-1 text-[11px] text-slate-500">{item.category || 'Food item'} · {item.unit}</p></div>
                <StatusBadge status={item.stockStatus} />
              </div>
              <div className="grid grid-cols-3 divide-x divide-slate-100 px-2 py-4 text-center">
                <div className="px-2"><p className="text-[9px] font-bold uppercase tracking-wide text-emerald-700">Stock in</p><p className="mt-1 text-sm font-bold text-slate-800">{stockIn.toLocaleString()} <span className="text-[10px] font-medium text-slate-500">{item.unit}</span></p></div>
                <div className="px-2"><p className="text-[9px] font-bold uppercase tracking-wide text-amber-700">Stock out</p><p className="mt-1 text-sm font-bold text-slate-800">{stockOut.toLocaleString()} <span className="text-[10px] font-medium text-slate-500">{item.unit}</span></p></div>
                <div className="px-2"><p className="text-[9px] font-bold uppercase tracking-wide text-cyan-800">Remaining</p><p className="mt-1 text-sm font-bold text-cyan-900">{remaining.toLocaleString()} <span className="text-[10px] font-medium text-slate-500">{item.unit}</span></p></div>
              </div>
              <div className="px-4 pb-4">
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-amber-400 transition-all" style={{ width: `${usedPercent}%` }} /></div>
                <p className="mt-1.5 text-right text-[10px] text-slate-400">{usedPercent}% of received quantity issued</p>
              </div>
            </article>;
          })}
        </div> : <EmptyState title="No food stock yet" detail="Add food items or receive stock to start tracking balances." />}
      </section>
      <div><h3 className="mb-3 text-sm font-bold text-slate-800">Current food stock</h3>
        <Table columns={[
          { key: 'foodName', label: 'Food item' },
          { key: 'stockIn', label: 'Total stock in', render: (row) => `${Number(row.stockIn || 0).toLocaleString()} ${row.unit}` },
          { key: 'stockOut', label: 'Total stock out', render: (row) => `${Number(row.stockOut || 0).toLocaleString()} ${row.unit}` },
          { key: 'remainingQuantity', label: 'Remaining', render: (row) => `${Number(row.remainingQuantity ?? row.currentQuantity ?? row.quantity ?? 0).toLocaleString()} ${row.unit}` },
          { key: 'reorderLevel', label: 'Minimum stock', render: (row) => `${row.reorderLevel} ${row.unit}` },
          { key: 'supplierId', label: 'Supplier', render: (row) => (data.suppliers || []).find((supplier) => String(supplier.id) === String(row.supplierId))?.supplierName || '—' },
          { key: 'stockStatus', label: 'Status', render: (row) => <StatusBadge status={row.stockStatus} /> },
        ]} rows={filterRows(stock, ['foodName', 'category', 'stockStatus'])} empty="Add food items before receiving stock." />
      </div>
      <div className="space-y-3"><div><h3 className="text-sm font-bold text-slate-800">Stock movement history</h3><p className="mt-1 text-xs text-slate-500">Stock in increases inventory; stock out cannot exceed available quantity.</p></div>
        {searchBox}
        <Table columns={[
          { key: 'date', label: 'Date' }, { key: 'foodName', label: 'Food item' }, { key: 'transactionType', label: 'Movement', render: (row) => <StatusBadge status={row.transactionType === 'in' ? 'In Stock' : 'Out of Stock'} /> },
          { key: 'quantity', label: 'Quantity', render: (row) => `${row.quantity} ${row.unit}` },
          { key: 'mealType', label: 'Meal', render: (row) => row.mealType || '—' },
          { key: 'stockEnd', label: 'Remaining stock', render: (row) => `${Number(row.stockEnd || 0).toLocaleString()} ${row.unit}` },
          { key: 'supplierName', label: 'Supplier' },
          { key: 'reason', label: 'Reason' }, { key: 'recordedBy', label: 'Recorded by' },
        ]} rows={movements} empty="No food stock movement has been recorded." />
      </div>
    </div>;
  };

  const renderSuppliers = () => <div className="space-y-5">
    {toolbar('Suppliers', 'Keep supplier contacts and food categories organised.', 'Add supplier', () => openForm('supplier'))}
    {searchBox}
    <Table columns={[
      { key: 'supplierName', label: 'Supplier' }, { key: 'company', label: 'Company' }, { key: 'phone', label: 'Phone' },
      { key: 'email', label: 'Email' }, { key: 'foodCategories', label: 'Categories' },
      { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
      { key: 'actions', label: '', render: (row) => <Actions onEdit={() => openForm('supplier', row)} onDelete={() => void deleteRecord(`/feeding/suppliers/${row.id}`, 'supplier')} /> },
    ]} rows={filterRows(data.suppliers || [], ['supplierName', 'company', 'phone', 'email', 'foodCategories'])} empty="Add your food suppliers to link deliveries and expenses." />
  </div>;

  const renderExpenses = () => {
    const expenseSummary = data.expenseSummary || {};
    const supplyMatchesExpenses = Math.round(Number(expenseSummary.supplyPaid || 0) * 100)
      === Math.round(Number(expenseSummary.totalExpenses || 0) * 100);
    return <div className="space-y-5">
    {toolbar('Feeding Expenses', 'Review the costs of school meals.', 'Add food item', () => openForm('item'))}
    <div className="flex justify-end"><button type="button" onClick={() => openForm('expense')} className="inline-flex items-center gap-2 rounded-xl border border-cyan-200 bg-white px-4 py-2.5 text-xs font-bold text-cyan-800 hover:bg-cyan-50"><Plus size={14} />Record feeding expense</button></div>
    <ExpenseUsageMetrics summary={expenseSummary} />
    <div className="grid gap-3 sm:grid-cols-2">
      <MetricCard icon={Package} label="Total cost of all food items" value={money(expenseSummary.totalFoodCost)} note="Sum of stock-in purchase cost" tone="blue" />
      <MetricCard icon={Coins} label="Total cost (supply paid)" value={money(expenseSummary.supplyPaid)} note="Stock in × unit purchase cost" tone="emerald" />
    </div>
    {data.expenseSummary && supplyMatchesExpenses && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
      Total expenses match supply paid. Current stock-end values are shown below for each food item.
    </p>}
    <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 xl:grid-cols-5">
      <Input label="From date"><input type="date" className={baseInput} value={expenseFrom} max={expenseTo} onChange={(event) => setExpenseFrom(event.target.value)} /></Input>
      <Input label="To date"><input type="date" className={baseInput} value={expenseTo} min={expenseFrom} onChange={(event) => setExpenseTo(event.target.value)} /></Input>
      <Input label="Category"><select className={baseInput} value={expenseCategory} onChange={(event) => setExpenseCategory(event.target.value)}><option value="">All categories</option>{CATEGORIES.map((category) => <option key={category}>{category}</option>)}</select></Input>
      <div className="flex items-end gap-2">
        <button type="button" onClick={() => {
          const month = (expenseFrom || today()).slice(0, 7);
          const first = `${month}-01`;
          const last = new Date(`${month}-01T00:00:00Z`);
          last.setUTCMonth(last.getUTCMonth() + 1, 0);
          setExpenseFrom(first);
          setExpenseTo(last.toISOString().slice(0, 10));
        }} className="rounded-xl bg-cyan-800 px-4 py-2.5 text-xs font-bold text-white hover:bg-cyan-900">View per month</button>
        <button type="button" onClick={() => { setExpenseFrom(today()); setExpenseTo(today()); }} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-600 hover:border-cyan-300">Today</button>
      </div>
      {searchBox}
    </div>
    <section className="space-y-3">
      <div><h3 className="text-sm font-bold text-slate-800">Selected period totals</h3><p className="mt-1 text-xs text-slate-500">Stock operations from {expenseFrom} to {expenseTo}.</p></div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard icon={ArrowDownToLine} label="Stock in" value={stockTotalsLabel(data.expenseOperationSummary?.stockInByUnit)} note="Selected date range" tone="emerald" />
        <MetricCard icon={ArrowUpFromLine} label="Stock out" value={stockTotalsLabel(data.expenseOperationSummary?.stockOutByUnit)} note="Selected date range" tone="amber" />
        <MetricCard icon={Coins} label="Usable cost" value={money(data.expenseOperationSummary?.usableCost)} note="Stock out × recorded unit cost" tone="rose" />
        <MetricCard icon={Coins} label="Current cost" value={money(data.expenseOperationSummary?.currentCost)} note="Stock in × recorded unit cost" tone="cyan" />
      </div>
    </section>
    <section className="space-y-3">
      <div><h3 className="text-sm font-bold text-slate-800">Food stock end value</h3><p className="mt-1 text-xs text-slate-500">Each food item shows the remaining quantity valued at its unit cost.</p></div>
      {(data.expenseFoodItems || []).length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {data.expenseFoodItems.map((item) => {
          const limitStatus = item.maximumStock == null
            ? 'Stock limits not set'
            : Number(item.maximumStock) > Number(item.minimumStock)
              ? 'Within stock range'
              : Number(item.minimumStock) > Number(item.maximumStock)
                ? 'Minimum exceeds maximum' : 'Stock limits are equal';
          const limitPalette = limitStatus === 'Within stock range'
            ? 'bg-blue-50 text-blue-700'
            : limitStatus === 'Minimum exceeds maximum'
              ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700';
          const stockStatusPalette = item.stockEndStatus === 'STOCK END'
            ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700';
          return <article key={item.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div><h4 className="text-sm font-bold text-slate-800">{item.foodName}</h4><p className="mt-1 text-[11px] text-slate-500">{item.category} · {item.unit}</p></div>
            <div className="flex flex-col items-end gap-1">
              <span className={`rounded-lg px-2.5 py-1.5 text-[10px] font-bold ${stockStatusPalette}`}>{item.stockEndStatus}</span>
              <span className={`rounded-lg px-2.5 py-1 text-[9px] font-bold ${limitPalette}`}>{limitStatus}</span>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
            <div className="rounded-xl bg-slate-50 p-2"><p className="text-[9px] font-bold uppercase text-slate-500">Stock in</p><p className="mt-1 text-xs font-bold text-slate-800">{Number(item.totalStockIn || 0).toLocaleString()} {item.unit}</p></div>
            <div className="rounded-xl bg-amber-50 p-2"><p className="text-[9px] font-bold uppercase text-amber-700">Stock out</p><p className="mt-1 text-xs font-bold text-amber-900">{Number(item.totalStockOut || 0).toLocaleString()} {item.unit}</p></div>
            <div className="rounded-xl bg-slate-50 p-2"><p className="text-[9px] font-bold uppercase text-slate-500">Current stock</p><p className="mt-1 text-xs font-bold text-slate-800">{Number(item.stockEnd || 0).toLocaleString()} {item.unit}</p></div>
            <div className="rounded-xl bg-slate-50 p-2"><p className="text-[9px] font-bold uppercase text-slate-500">Unit cost</p><p className="mt-1 text-xs font-bold text-slate-800">{money(item.unitCost)}</p></div>
            <div className="rounded-xl bg-cyan-50 p-2"><p className="text-[9px] font-bold uppercase text-cyan-700">Supply cost</p><p className="mt-1 text-xs font-extrabold text-cyan-900">{money(item.totalSupplyCost)}</p></div>
            <div className="rounded-xl bg-amber-50 p-2"><p className="text-[9px] font-bold uppercase text-amber-700">Used cost</p><p className="mt-1 text-xs font-extrabold text-amber-900">{money(item.totalUsedCost)}</p></div>
            <div className="rounded-xl bg-emerald-50 p-2"><p className="text-[9px] font-bold uppercase text-emerald-700">Remaining value</p><p className="mt-1 text-xs font-extrabold text-emerald-900">{money(item.remainingStockValue)}</p></div>
            <div className="rounded-xl bg-blue-50 p-2"><p className="text-[9px] font-bold uppercase text-blue-700">Stock status</p><p className="mt-1 text-xs font-extrabold text-blue-900">{item.stockEndStatus}</p></div>
          </div>
        </article>;
        })}
      </div> : <EmptyState title="No food items" detail="Add food items to see stock balances and costs." />}
    </section>
    <section className="space-y-3">
      <div><h3 className="text-sm font-bold text-slate-800">All stock operations</h3><p className="mt-1 text-xs text-slate-500">Showing operations from {expenseFrom} to {expenseTo}. Usage and received values use each item’s recorded unit cost.</p></div>
      <Table columns={[
        { key: 'date', label: 'Date' }, { key: 'foodName', label: 'Food item' },
        { key: 'usableCost', label: 'Usable cost · out', render: (row) => money(row.usableCost) },
        { key: 'stockOut', label: 'Stock out', render: (row) => `${row.transactionType === 'out' ? Number(row.quantity).toLocaleString() : '0'} ${row.unit}` },
        { key: 'currentCost', label: 'Current cost · in', render: (row) => money(row.currentCost) },
        { key: 'stockIn', label: 'Stock in', render: (row) => `${row.transactionType === 'in' ? Number(row.quantity).toLocaleString() : '0'} ${row.unit}` },
        { key: 'stockEnd', label: 'Stock end', render: (row) => `${Number(row.stockEnd || 0).toLocaleString()} ${row.unit}` },
        { key: 'limitStatus', label: 'Status', render: (row) => {
          const palette = row.limitStatus === 'Within stock range'
            ? 'bg-blue-50 text-blue-700'
            : row.limitStatus === 'Minimum exceeds maximum'
              ? 'bg-rose-50 text-rose-700'
              : 'bg-amber-50 text-amber-700';
          return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-bold ${palette}`}>{row.limitStatus}</span>;
        } },
        { key: 'actions', label: 'Actions', render: (row) => <Actions
          onEdit={() => openForm('transaction', row)}
          onDelete={() => void deleteRecord(`/feeding/stock/transactions/${row.id}`, 'stock operation')}
        /> },
      ]} rows={filterRows(data.expenseOperations || [], ['date', 'foodName', 'transactionType', 'reason', 'limitStatus'])} empty="No stock operations were recorded in this date range." />
    </section>
    <section className="space-y-3">
      <div><h3 className="text-sm font-bold text-slate-800">Expense payments</h3><p className="mt-1 text-xs text-slate-500">Purchases and other feeding expenses recorded for the selected dates.</p></div>
    <Table columns={[
      { key: 'date', label: 'Date' }, { key: 'category', label: 'Category' }, { key: 'description', label: 'Description' },
      { key: 'amount', label: 'Amount', render: (row) => money(row.amount) }, { key: 'paymentMethod', label: 'Payment method' },
      { key: 'supplierName', label: 'Supplier' }, { key: 'recordedBy', label: 'Recorded by' },
      { key: 'actions', label: '', render: (row) => <Actions onEdit={() => openForm('expense', row)} onDelete={() => void deleteRecord(`/feeding/expenses/${row.id}`, 'expense')} /> },
    ]} rows={filterRows(data.expenses || [], ['date', 'category', 'description', 'supplierName', 'referenceNumber'])} empty="No feeding expenses have been recorded in this date range." />
    </section>
  </div>;
  };

  const renderReports = () => {
    const report = data.report || {};
    const completedMealPlans = report.completedMealPlans || [];
    return <div className="space-y-5">
      {toolbar('Feeding Reports', 'Review meal coverage, stock movement and expenses.', null, null)}
      <section className="space-y-4 rounded-3xl border border-cyan-100 bg-gradient-to-br from-cyan-50/70 via-white to-emerald-50/50 p-4 sm:p-6">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-800">Automatically archived</p>
            <h3 className="mt-1 text-lg font-bold text-slate-800">Completed weekly meal plans</h3>
            <p className="mt-1 text-xs text-slate-500">Weeks are locked after Sunday and appear here as read-only records.</p>
          </div>
          <span className="rounded-full bg-white px-3 py-1.5 text-[10px] font-bold text-slate-500 shadow-sm">Latest 12 weeks</span>
        </div>
        {completedMealPlans.length ? <div className="space-y-4">
          {completedMealPlans.map((week) => <article key={week.weekStart} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-3">
              <p className="text-xs font-bold text-slate-800">
                {new Date(`${week.weekStart}T00:00:00`).toLocaleDateString()} – {new Date(`${week.weekEnd}T00:00:00`).toLocaleDateString()}
              </p>
              <span className="rounded-full bg-slate-200 px-2.5 py-1 text-[10px] font-bold text-slate-600">Completed · read-only</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] table-fixed text-left">
                <thead><tr className="text-[10px] uppercase tracking-wide text-slate-500">
                  <th className="w-32 px-4 py-3 font-bold">Day</th>
                  {MEALS.map((meal) => <th key={meal} className="px-4 py-3 font-bold">{meal}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {WEEKDAYS.map((day, index) => {
                    const date = addDays(week.weekStart, index);
                    return <tr key={day} className="align-top">
                      <th className="bg-slate-50/50 px-4 py-3 text-left">
                        <span className="block text-xs font-bold text-slate-800">{day}</span>
                        <span className="mt-1 block text-[10px] font-medium text-slate-500">{new Date(`${date}T00:00:00`).toLocaleDateString()}</span>
                      </th>
                      {MEALS.map((meal) => {
                        const entry = week.meals.find((item) => item.date === date && item.mealType === meal);
                        return <td key={meal} className="px-4 py-3">
                          {entry ? <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700">{entry.menu}</p>
                            : <span className="text-xs text-slate-300">No meal recorded</span>}
                        </td>;
                      })}
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
          </article>)}
        </div> : <div className="rounded-2xl border border-dashed border-cyan-200 bg-white/80 px-4 py-8 text-center">
          <CalendarDays className="mx-auto text-cyan-300" size={25} />
          <p className="mt-2 text-sm font-bold text-slate-700">No completed weekly plans yet</p>
          <p className="mt-1 text-xs text-slate-500">A weekly plan will appear here automatically after its Sunday ends.</p>
        </div>}
      </section>
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 xl:grid-cols-6">
        <Input label="From"><input type="date" className={baseInput} value={reportFrom} onChange={(event) => setReportFrom(event.target.value)} /></Input>
        <Input label="To"><input type="date" className={baseInput} value={reportTo} onChange={(event) => setReportTo(event.target.value)} /></Input>
        <Input label="Meal"><select className={baseInput} value={reportFilters.mealType} onChange={(event) => setReportFilters((current) => ({ ...current, mealType: event.target.value }))}><option value="">All meals</option>{MEALS.map((meal) => <option key={meal}>{meal}</option>)}</select></Input>
        <Input label="Class"><select className={baseInput} value={reportFilters.className} onChange={(event) => setReportFilters((current) => ({ ...current, className: event.target.value }))}><option value="">All classes</option>{(data.classes || []).map((item) => <option key={item.name}>{item.name}</option>)}</select></Input>
        <Input label="Food item"><select className={baseInput} value={reportFilters.foodItemId} onChange={(event) => setReportFilters((current) => ({ ...current, foodItemId: event.target.value }))}><option value="">All food items</option>{(data.items || []).map((item) => <option key={item.id} value={item.id}>{item.foodName}</option>)}</select></Input>
        <Input label="Supplier"><select className={baseInput} value={reportFilters.supplierId} onChange={(event) => setReportFilters((current) => ({ ...current, supplierId: event.target.value }))}><option value="">All suppliers</option>{(data.suppliers || []).map((item) => <option key={item.id} value={item.id}>{item.supplierName}</option>)}</select></Input>
        <button type="button" onClick={() => void load()} className="inline-flex items-center justify-center gap-2 self-end rounded-xl bg-[#147c8f] px-4 py-3 text-xs font-bold text-white xl:col-start-6"><Search size={14} />Run report</button>
      </div>
      <ExpenseUsageMetrics summary={report.summary} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <MetricCard icon={Utensils} label="Meals recorded" value={report.summary?.totalMeals ?? 0} note="Date range" tone="cyan" />
        <MetricCard icon={Users} label="Students served" value={report.summary?.studentsServed ?? 0} note="Date range" tone="emerald" />
        <MetricCard icon={Coins} label="Total expenses" value={money(report.summary?.recordedExpensesTotal)} note="Recorded payments · date range" tone="amber" />
        <MetricCard icon={Coins} label="Selected-period stock usage" value={money(report.summary?.selectedPeriodExpenses)} note={`${report.from || reportFrom} – ${report.to || reportTo}`} tone="amber" />
        <MetricCard icon={BarChart3} label="Average daily cost" value={money(report.summary?.averageDailyCost)} note="Recorded payments · selected period" tone="violet" />
      </div>
      <section className="space-y-3"><h3 className="text-sm font-bold text-slate-800">Daily feeding report</h3>
        <Table columns={[
          { key: 'date', label: 'Date' }, { key: 'mealType', label: 'Meal' }, { key: 'className', label: 'Class' },
          { key: 'expectedStudents', label: 'Expected' }, { key: 'served', label: 'Served' }, { key: 'notServed', label: 'Not served' },
          { key: 'percentServed', label: 'Served %', render: (row) => `${row.percentServed || 0}%` },
        ]} rows={report.daily || []} empty="No daily feeding records in this date range." />
      </section>
      <section className="space-y-3"><h3 className="text-sm font-bold text-slate-800">Food stock report</h3>
        <Table columns={[
          { key: 'foodName', label: 'Food item' }, { key: 'openingStock', label: 'Opening stock' }, { key: 'stockReceived', label: 'Stock received' },
          { key: 'stockUsed', label: 'Stock used' }, { key: 'closingStock', label: 'Closing stock' }, { key: 'unit', label: 'Unit' },
        ]} rows={report.stock || []} empty="No stock items are available for this report." />
      </section>
      <section className="space-y-3"><h3 className="text-sm font-bold text-slate-800">Expense report</h3>
        <Table columns={[
          { key: 'date', label: 'Date' }, { key: 'category', label: 'Category' }, { key: 'description', label: 'Description' },
          { key: 'amount', label: 'Amount', render: (row) => money(row.amount) }, { key: 'supplierName', label: 'Supplier' },
        ]} rows={report.expenses || []} empty="No expenses in this date range." />
      </section>
    </div>;
  };

  let pageContent;
  if (section === 'feeding-parent') pageContent = isParent ? renderParentFeeding() : renderDashboard();
  else if (section === 'feeding-parent-finance') pageContent = isParent ? renderParentFeedingFinance() : renderDashboard();
  else if (section === 'feeding-parent-plans') pageContent = isParent ? renderParentMealPlan() : renderDashboard();
  else if (section === 'feeding-dashboard') pageContent = isParent || isTeacher ? renderDaily() : renderDashboard();
  else if (section === 'feeding-daily') pageContent = renderDaily();
  else if (section === 'feeding-meal-plans') pageContent = renderPlans();
  else if (section === 'feeding-stock') pageContent = renderStock();
  else if (section === 'feeding-food-items') pageContent = renderItems();
  else if (section === 'feeding-suppliers') pageContent = renderSuppliers();
  else if (section === 'feeding-finance') pageContent = renderFinanceDashboard();
  else if (section === 'feeding-payments') pageContent = renderFinancePayments();
  else if (section === 'feeding-invoices') pageContent = renderFinanceInvoices();
  else if (section === 'feeding-expenses') pageContent = renderExpenses();
  else if (section === 'feeding-budgets') pageContent = renderFinanceBudgets();
  else pageContent = renderReports();

  return <main className="feeding-page mx-auto max-w-7xl space-y-6 px-4 pb-10 sm:px-6">
    <button type="button" onClick={onBack} className="inline-flex items-center gap-2 text-xs font-bold text-cyan-800 hover:text-cyan-950"><ArrowLeft size={15} />{t?.overview || 'Overview'}</button>
    <section className="feeding-hero relative overflow-hidden rounded-[26px] bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] p-6 text-white shadow-lg sm:p-8">
      <div className="pointer-events-none absolute -right-8 -top-16 h-48 w-48 rounded-full border-[30px] border-white/5" />
      <div className="relative flex items-center gap-4"><div className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl border border-white/15 bg-white/10 text-emerald-100"><Utensils size={29} /></div><div><p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-200">School meals · {title}</p><h1 className="mt-1 font-display text-3xl font-bold sm:text-4xl">Feeding</h1><p className="mt-2 text-sm text-slate-200">Manage meals, stock, suppliers and feeding finances.</p></div></div>
    </section>
    {!isParent && <nav aria-label="Feeding navigation" className="feeding-nav flex gap-2 overflow-x-auto rounded-2xl border border-cyan-100 bg-white p-3 shadow-sm">
      {navItems.map(([id, label, Icon]) => <button type="button" key={id} onClick={() => navigate(id)} className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold transition ${section === id ? 'bg-[#0f6a8a] text-white shadow-sm' : 'bg-white text-slate-600 hover:bg-cyan-50 hover:text-cyan-800'}`}><Icon size={15} />{label}<ChevronRight size={12} className="opacity-50" /></button>)}
    </nav>}
    {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"><X size={15} className="mt-0.5 shrink-0" />{error}</div>}
    {notice && <div role="status" className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800"><CheckCircle2 size={15} className="mt-0.5 shrink-0" />{notice}</div>}
    {loading && section !== 'feeding-daily' ? <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500"><RefreshCw size={18} className="mx-auto mb-2 animate-spin" />Loading Feeding data…</div> : pageContent}
    {renderModal()}
  </main>;
}
