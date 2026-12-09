import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowLeft,
  CircleDollarSign, ClipboardCheck, Download, Eye, FileText, Landmark, Pencil,
  Plus, Printer, RefreshCw, Search, Share2, ShieldCheck, TrendingDown, TrendingUp,
  WalletCards, X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import api from '../../lib/api';
import { notifyToast } from '../../lib/toastEvents';
import { createBudgetXlsxBytes } from '../../utils/budgetXlsx';
import { budgetNavigationPages } from '../../config/budgetNavigation';

const MANAGER_ROLES = ['admin', 'school_admin', 'school_director', 'accountant'];
const APPROVER_ROLE = { accountant: 'accountant', admin: 'school_admin', school_admin: 'school_admin', school_director: 'school_director' };
const money = (value) => `${Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} RWF`;
const officialPdfPath = (recordType, recordId) => {
  const collection = recordType === 'budget'
    ? 'budgets'
    : recordType === 'payment'
      ? 'payments'
      : recordType === 'revision'
        ? 'revisions'
        : 'expenses';
  return `/budget-management/${collection}/${recordId}/document.pdf`;
};
const today = () => new Date().toISOString().slice(0, 10);
const defaultAcademicYear = () => {
  const date = new Date();
  const startYear = date.getFullYear() - (date.getMonth() < 6 ? 1 : 0);
  return `${startYear}/${startYear + 1}`;
};

function formatStatus(status) {
  return String(status || 'draft').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function Status({ value }) {
  const status = String(value || '').toLowerCase();
  const color = status === 'active' || status === 'approved' || status === 'paid' || status === 'within_limit'
    ? 'bg-emerald-100 text-emerald-800'
    : status === 'rejected' || status === 'over_budget' || status === 'over_limit'
      ? 'bg-rose-100 text-rose-800'
      : status.startsWith('pending') || status === 'evaluation_required' || status === 'partial'
        ? 'bg-amber-100 text-amber-800'
        : 'bg-slate-100 text-slate-700';
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold ${color}`}>{formatStatus(value)}</span>;
}

function Metric({ label, value, icon: Icon, tone, onClick }) {
  const themes = {
    blue: { card: 'border-blue-600 bg-gradient-to-br from-[#1685ed] to-[#0864cf] text-white shadow-blue-700/15', icon: 'bg-blue-50 text-blue-700' },
    green: { card: 'border-emerald-500 bg-gradient-to-br from-[#17bd78] to-[#07985d] text-white shadow-emerald-700/15', icon: 'bg-emerald-50 text-emerald-700' },
    amber: { card: 'border-amber-400 bg-gradient-to-br from-[#ffc83d] to-[#f0aa00] text-amber-950 shadow-amber-700/10', icon: 'bg-amber-50 text-amber-700' },
    rose: { card: 'border-rose-500 bg-gradient-to-br from-[#f45b69] to-[#d92d43] text-white shadow-rose-700/15', icon: 'bg-rose-50 text-rose-700' },
    teal: { card: 'border-cyan-600 bg-gradient-to-br from-[#17a9bf] to-[#087d96] text-white shadow-cyan-700/15', icon: 'bg-cyan-50 text-cyan-800' },
  };
  const style = themes[tone] || themes.blue;
  return <button type="button" onClick={onClick} className={`inoni-card inoni-stat-card inoni-card--${tone} group relative isolate min-h-[132px] w-full overflow-hidden rounded-2xl border p-4 text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 focus-visible:ring-offset-2 ${style.card}`}>
    <span className="relative flex items-center justify-between gap-3">
      <span className="inoni-stat-card-label">{label}</span>
      <span className={`inoni-stat-card-icon grid h-10 w-10 shrink-0 place-items-center rounded-xl ${style.icon}`}><Icon size={20} strokeWidth={2.1} /></span>
    </span>
    <strong className="inoni-stat-card-value relative mt-5 block truncate font-display font-extrabold tracking-tight" title={value}>{value}</strong>
  </button>;
}

function Panel({ title, children, action }) {
  return <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_3px_18px_rgba(15,23,42,0.045)] sm:p-5">
    <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-100 pb-3"><h2 className="font-display text-base font-bold tracking-tight text-slate-800">{title}</h2>{action}</div>
    {children}
  </section>;
}

function makeLazyChart(exportName) {
  const LazyChart = lazy(() => import('./BudgetCharts.jsx').then((module) => ({ default: module[exportName] })));
  return function SuspendedChart(props) {
    return <Suspense fallback={<div role="status" className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading chart…</div>}>
      <LazyChart {...props} />
    </Suspense>;
  };
}

const PieChart = makeLazyChart('PieChartPanel');
const MonthlyBars = makeLazyChart('MonthlyBars');
const IncomeExpenseBars = makeLazyChart('IncomeExpenseBars');
const CategoryPerformanceBars = makeLazyChart('CategoryPerformanceBars');
const TermComparison = makeLazyChart('TermComparison');

const inputClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-800 outline-none transition-colors hover:border-slate-300 focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100';
const htmlEscape = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]));

function downloadCsv(headers, rows, filename) {
  const escapeCell = (value) => {
    const text = String(value ?? '');
    const safeText = /^[\s]*[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safeText.replaceAll('"', '""')}"`;
  };
  const csv = [headers, ...rows]
    .map((row) => row.map(escapeCell).join(','))
    .join('\r\n');
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function BudgetMasterPage({ user, activePage, onNavigate, onBack }) {
  const canManage = MANAGER_ROLES.includes(user?.role);
  const canReversePayments = ['admin', 'school_admin', 'accountant'].includes(user?.role);
  const currentAcademicYearInitialized = useRef(false);
  const lastAppliedBudgetPage = useRef('');
  const [activeItem, setActiveItem] = useState('Budget Dashboard');
  const [activeView, setActiveView] = useState('dashboard');
  const [data, setData] = useState({ categories: [], financialYears: [], academicYears: [], academicTerms: [], sourceExpenses: [], financeExpenses: [], budgets: [], expenses: [], income: [], manualIncome: [], incomeTransactions: [], evaluations: [], summary: {}, reports: {} });
  const [financialYearDraft, setFinancialYearDraft] = useState({ academicYear: '', name: '', startDate: '', endDate: '' });
  const [audit, setAudit] = useState([]);
  const [revisions, setRevisions] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [payments, setPayments] = useState([]);
  const [sourceBudgetChoices, setSourceBudgetChoices] = useState({});
  const [recordDetail, setRecordDetail] = useState(null);
  const [revisionDraft, setRevisionDraft] = useState(null);
  const [editingBudgetId, setEditingBudgetId] = useState(null);
  const [contingencyThreshold, setContingencyThreshold] = useState(85);
  const [categoryDraft, setCategoryDraft] = useState({ name: '', categoryType: 'expense' });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [budgetPage, setBudgetPage] = useState(1);
  const [expensePage, setExpensePage] = useState(1);
  const [filters, setFilters] = useState({
    year: '', financialYearId: '', term: '', category: '', department: '', status: '', search: '', month: '', startDate: '', endDate: '',
  });
  const [budgetForm, setBudgetForm] = useState({
    title: '', financeCategoryId: '', financialYearId: '', department: '', academicYear: defaultAcademicYear(),
    academicTerm: '', duration: 'annual', startDate: `${defaultAcademicYear().slice(0, 4)}-07-01`,
    endDate: `${Number(defaultAcademicYear().slice(0, 4)) + 1}-06-30`,
    plannedAmount: '', fundingSource: '', description: '',
  });
  const [expenseForm, setExpenseForm] = useState({
    budgetId: '', title: '', description: '', supplierOrBeneficiary: '',
    quantity: '', unitCost: '', requestedAmount: '', expenseDate: today(),
  });
  const [paymentForm, setPaymentForm] = useState({ expenseId: '', amount: '', paymentReference: '', paymentMethod: 'Bank transfer' });
  const [incomeForm, setIncomeForm] = useState({
    financeCategoryId: '', amount: '', paymentReference: '', sourceName: '', receivedDate: today(), notes: '',
  });
  const [refundForm, setRefundForm] = useState({
    feePaymentId: '', amount: '', refundReference: '', refundDate: today(), reason: '',
  });
  const [evaluation, setEvaluation] = useState(null);
  const [evaluationBudgetId, setEvaluationBudgetId] = useState(null);
  const [confirmedContingency, setConfirmedContingency] = useState(false);
  const [budgetPreviewState, setBudgetPreviewState] = useState({ key: '', data: null, error: '' });
  const previewAmount = String(budgetForm.plannedAmount || '').trim();
  const previewPayload = {
    financeCategoryId: Number(budgetForm.financeCategoryId),
    fundingSource: budgetForm.fundingSource,
    startDate: budgetForm.startDate,
    endDate: budgetForm.endDate,
    plannedAmount: previewAmount,
    academicYear: budgetForm.academicYear,
    academicTerm: budgetForm.academicTerm,
    budgetId: editingBudgetId,
  };
  const canPreviewBudget = activeView === 'create-budget'
    && canManage
    && /^\d+(\.\d{1,2})?$/.test(previewAmount)
    && Number(previewAmount) > 0
    && budgetForm.financeCategoryId
    && budgetForm.fundingSource
    && budgetForm.startDate
    && budgetForm.endDate;
  const budgetPreviewKey = canPreviewBudget ? JSON.stringify(previewPayload) : '';
  const matchingBudgetPreview = budgetPreviewKey && budgetPreviewState.key === budgetPreviewKey
    ? budgetPreviewState
    : null;
  const budgetPreview = matchingBudgetPreview?.data || null;
  const budgetPreviewError = matchingBudgetPreview?.error || '';
  const budgetPreviewLoading = Boolean(budgetPreviewKey && !matchingBudgetPreview);

  const applyOverview = useCallback((overview, reports) => {
    setData({
      categories: overview.categories || [],
      financialYears: overview.financialYears || [],
      academicYears: overview.academicYears || [],
      academicTerms: overview.academicTerms || [],
      sourceExpenses: overview.sourceExpenses || [],
      financeExpenses: overview.financeExpenses || [],
      budgets: overview.budgets || [],
      expenses: overview.expenses || [],
      income: overview.income || [],
      manualIncome: overview.manualIncome || [],
      summary: overview.summary || {},
      reports: reports || {},
    });
    setContingencyThreshold(Number(overview.settings?.contingencyThreshold ?? 85));
  }, []);

  const constrainBudgetPeriod = (budget) => {
    const academicYear = data.academicYears.find((row) => row.name === budget.academicYear);
    if (!academicYear) return budget;
    const academicTerm = data.academicTerms.find(
      (row) => row.academicYear === budget.academicYear && row.name === budget.academicTerm,
    );
    const yearStart = String(academicTerm?.startDate || academicYear.startDate).slice(0, 10);
    const yearEnd = String(academicTerm?.endDate || academicYear.endDate).slice(0, 10);
    const overlaps = budget.startDate <= yearEnd && budget.endDate >= yearStart;
    const startDate = overlaps && budget.startDate >= yearStart ? budget.startDate : yearStart;
    const endDate = overlaps && budget.endDate <= yearEnd ? budget.endDate : yearEnd;
    return { ...budget, startDate: startDate > endDate ? endDate : startDate, endDate };
  };

  const alignFinancialYear = useCallback(async (academicYearName) => {
    const calendarYear = data.academicYears.find((row) => row.name === academicYearName);
    if (!calendarYear) return;
    try {
      const { data: result } = await api.post('/budget-management/financial-years/for-academic-year', {
        academicYear: academicYearName,
      }, { toastDisabled: true });
      const financialYear = result.financialYear;
      setData((current) => ({
        ...current,
        financialYears: [
          ...current.financialYears.filter((row) => Number(row.id) !== Number(financialYear.id)),
          financialYear,
        ].sort((left, right) => String(right.startDate).localeCompare(String(left.startDate))),
      }));
      const yearStart = String(calendarYear.startDate).slice(0, 10);
      const yearEnd = String(calendarYear.endDate).slice(0, 10);
      setBudgetForm((current) => {
        if (current.academicYear !== academicYearName) return current;
        const matchingTerm = data.academicTerms.find(
          (term) => term.academicYear === academicYearName && term.name === current.academicTerm,
        );
        const proposedStart = current.duration === 'annual'
          ? yearStart
          : matchingTerm
            ? String(matchingTerm.startDate).slice(0, 10)
            : current.startDate;
        const proposedEnd = current.duration === 'annual'
          ? yearEnd
          : matchingTerm
            ? String(matchingTerm.endDate).slice(0, 10)
            : current.endDate;
        const startDate = proposedStart < yearStart || proposedStart > yearEnd ? yearStart : proposedStart;
        const endDate = proposedEnd < yearStart || proposedEnd > yearEnd ? yearEnd : proposedEnd;
        return {
          ...current,
          financialYearId: String(financialYear.id),
          startDate: startDate > endDate ? yearStart : startDate,
          endDate: startDate > endDate ? yearEnd : endDate,
        };
      });
    } catch (requestError) {
      notifyToast(
        requestError.response?.data?.error || requestError.message || 'Unable to align a financial year with this academic year.',
        'error',
      );
    }
  }, [data.academicTerms, data.academicYears]);

  const initializeCurrentAcademicYear = useCallback(async (overview) => {
    if (currentAcademicYearInitialized.current) return;
    const currentDate = today();
    const academicYear = (overview.academicYears || []).find((year) => (
      String(year.startDate).slice(0, 10) <= currentDate
      && String(year.endDate).slice(0, 10) >= currentDate
    ));
    if (!academicYear) {
      currentAcademicYearInitialized.current = true;
      return;
    }
    currentAcademicYearInitialized.current = true;
    const academicYearName = academicYear.name;
    const activeTerm = (overview.academicTerms || []).find((term) => (
      term.academicYear === academicYearName
      && String(term.startDate).slice(0, 10) <= currentDate
      && String(term.endDate).slice(0, 10) >= currentDate
    ));
    const yearStart = String(academicYear.startDate).slice(0, 10);
    const yearEnd = String(academicYear.endDate).slice(0, 10);
    setFilters((current) => ({
      ...current,
      year: academicYearName,
      term: activeTerm?.name || '',
      financialYearId: '',
    }));
    setBudgetForm((current) => ({
      ...current,
      academicYear: academicYearName,
      academicTerm: activeTerm?.name || '',
      duration: activeTerm ? 'term' : 'annual',
      startDate: activeTerm ? String(activeTerm.startDate).slice(0, 10) : yearStart,
      endDate: activeTerm ? String(activeTerm.endDate).slice(0, 10) : yearEnd,
      financialYearId: '',
    }));
    try {
      const { data: result } = await api.post('/budget-management/financial-years/for-academic-year', {
        academicYear: academicYearName,
      }, { toastDisabled: true });
      const financialYear = result.financialYear;
      setData((current) => ({
        ...current,
        financialYears: [
          ...current.financialYears.filter((row) => Number(row.id) !== Number(financialYear.id)),
          financialYear,
        ].sort((left, right) => String(right.startDate).localeCompare(String(left.startDate))),
      }));
      setFilters((current) => current.year === academicYearName
        ? { ...current, financialYearId: String(financialYear.id) }
        : current);
      setBudgetForm((current) => current.academicYear === academicYearName
        ? { ...current, financialYearId: String(financialYear.id) }
        : current);
    } catch (requestError) {
      notifyToast(
        requestError.response?.data?.error || requestError.message || 'Unable to align the current academic and financial years.',
        'error',
      );
    }
  }, []);

  const updateAcademicYear = (academicYear) => {
    const nextTerms = data.academicTerms.filter((term) => term.academicYear === academicYear);
    const calendarYear = data.academicYears.find((year) => year.name === academicYear);
    setBudgetForm((current) => {
      const preservedTerm = nextTerms.find((term) => term.name === current.academicTerm);
      const duration = current.duration === 'term' && !preservedTerm ? 'annual' : current.duration;
      const next = {
        ...current,
        academicYear,
        financialYearId: '',
        academicTerm: preservedTerm?.name || '',
        duration,
      };
      if (duration === 'annual' && calendarYear) {
        next.startDate = String(calendarYear.startDate).slice(0, 10);
        next.endDate = String(calendarYear.endDate).slice(0, 10);
      } else if (duration === 'term' && preservedTerm) {
        next.startDate = String(preservedTerm.startDate).slice(0, 10);
        next.endDate = String(preservedTerm.endDate).slice(0, 10);
      }
      return constrainBudgetPeriod(next);
    });
    void alignFinancialYear(academicYear);
  };

  const updateAcademicTerm = (academicTerm) => {
    setBudgetForm((current) => {
      const calendarTerm = data.academicTerms.find(
        (row) => row.academicYear === current.academicYear && row.name === academicTerm,
      );
      if (!calendarTerm) {
        const calendarYear = data.academicYears.find((row) => row.name === current.academicYear);
        if (!calendarYear) return { ...current, academicTerm: '', duration: 'annual' };
        return constrainBudgetPeriod({
          ...current,
          academicTerm: '',
          duration: 'annual',
          startDate: String(calendarYear.startDate).slice(0, 10),
          endDate: String(calendarYear.endDate).slice(0, 10),
        });
      }
      return constrainBudgetPeriod({
        ...current,
        academicTerm,
        duration: 'term',
        startDate: String(calendarTerm.startDate).slice(0, 10),
        endDate: String(calendarTerm.endDate).slice(0, 10),
      });
    });
  };

  const updateBudgetDuration = (duration) => {
    const calendarYear = data.academicYears.find((row) => row.name === budgetForm.academicYear);
    const calendarTerm = data.academicTerms.find(
      (row) => row.academicYear === budgetForm.academicYear && row.name === budgetForm.academicTerm,
    );
    setBudgetForm((current) => {
      const next = {
        ...current,
        duration,
        ...(duration === 'annual' ? { academicTerm: '' } : {}),
      };
      if (duration === 'annual' && calendarYear) {
        next.startDate = String(calendarYear.startDate).slice(0, 10);
        next.endDate = String(calendarYear.endDate).slice(0, 10);
      } else if (duration === 'term' && calendarTerm) {
        next.startDate = String(calendarTerm.startDate).slice(0, 10);
        next.endDate = String(calendarTerm.endDate).slice(0, 10);
      }
      return constrainBudgetPeriod(next);
    });
  };

  const updateBudgetFinancialYear = (financialYearId) => {
    setBudgetForm((current) => ({ ...current, financialYearId }));
  };

  const fetchBudgetData = useCallback(async (includeAudit = false) => {
    const query = {
      ...(filters.year ? { academicYear: filters.year } : {}),
      ...(filters.financialYearId ? { financialYearId: filters.financialYearId } : {}),
      ...(filters.term ? { academicTerm: filters.term } : {}),
      ...(filters.category ? { financeCategoryId: filters.category } : {}),
      ...(filters.department ? { department: filters.department } : {}),
      ...(filters.status && ['draft', 'evaluation_required', 'pending_accountant', 'pending_administrator', 'pending_director', 'active', 'rejected', 'completed', 'archived'].includes(filters.status)
        ? { status: filters.status }
        : {}),
      ...(filters.month ? { month: filters.month } : {}),
      ...(filters.startDate ? { startDate: filters.startDate } : {}),
      ...(filters.endDate ? { endDate: filters.endDate } : {}),
    };
    const [{ data: overview }, { data: reports }, { data: revisionData }, { data: notificationData }, { data: paymentData }, { data: incomeTransactionData }, { data: evaluationData }] = await Promise.all([
      api.get('/budget-management/overview', { toastDisabled: true }),
      api.get('/budget-management/reports', { params: query, toastDisabled: true }),
      api.get('/budget-management/revisions', { toastDisabled: true }),
      api.get('/budget-management/notifications', { toastDisabled: true }),
      api.get('/budget-management/payments', { toastDisabled: true }),
      api.get('/budget-management/income/transactions', {
        params: filters.category ? { financeCategoryId: filters.category } : {},
        toastDisabled: true,
      }),
      api.get('/budget-management/evaluations', { toastDisabled: true }),
    ]);
    let events = [];
    if (includeAudit) {
      const { data: auditData } = await api.get('/budget-management/audit', { toastDisabled: true });
      events = auditData.events || [];
    }
    return {
      overview, reports, revisions: revisionData.revisions || [],
      notifications: notificationData.notifications || [], payments: paymentData.payments || [],
      incomeTransactions: incomeTransactionData.transactions || [],
      evaluations: evaluationData.evaluations || [], events,
    };
  }, [filters.category, filters.year, filters.financialYearId, filters.term, filters.department, filters.status, filters.month, filters.startDate, filters.endDate]);

  const load = useCallback(async (includeAudit = false) => {
    setLoading(true);
    try {
      const { overview, reports, revisions: revisionRows, notifications: notificationRows, payments: paymentRows, incomeTransactions, evaluations, events } = await fetchBudgetData(includeAudit);
      applyOverview(overview, reports);
      setRevisions(revisionRows);
      setNotifications(notificationRows);
      setPayments(paymentRows);
      setData((current) => ({ ...current, incomeTransactions, evaluations }));
      if (includeAudit) setAudit(events);
      return { ok: true };
    } catch (requestError) {
      const message = requestError.response?.data?.error || requestError.message || 'Unable to load budget records.';
      notifyToast(message, 'error');
      return { ok: false, error: message };
    } finally {
      setLoading(false);
    }
  }, [applyOverview, fetchBudgetData]);

  useEffect(() => {
    let current = true;
    fetchBudgetData()
      .then(({ overview, reports, revisions: revisionRows, notifications: notificationRows, payments: paymentRows, incomeTransactions, evaluations }) => {
        if (!current) return;
        applyOverview(overview, reports);
        void initializeCurrentAcademicYear(overview);
        setRevisions(revisionRows);
        setNotifications(notificationRows);
        setPayments(paymentRows);
        setData((current) => ({ ...current, incomeTransactions, evaluations }));
      })
      .catch((requestError) => {
        if (!current) return;
        notifyToast(requestError.response?.data?.error || requestError.message || 'Unable to load budget records.', 'error');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => { current = false; };
  }, [applyOverview, fetchBudgetData, initializeCurrentAcademicYear]);

  useEffect(() => {
    if (activeView !== 'audit') return undefined;
    let current = true;
    api.get('/budget-management/audit', { toastDisabled: true })
      .then(({ data: auditData }) => {
        if (current) setAudit(auditData.events || []);
      })
      .catch((requestError) => {
        if (current) notifyToast(requestError.response?.data?.error || requestError.message || 'Unable to load budget audit history.', 'error');
      });
    return () => { current = false; };
  }, [activeView]);

  useEffect(() => {
    if (!budgetPreviewKey) return undefined;
    let current = true;
    const timeout = setTimeout(() => {
      api.post('/budget-management/budgets/evaluation-preview', JSON.parse(budgetPreviewKey), { toastDisabled: true })
        .then(({ data: preview }) => {
          if (current) setBudgetPreviewState({ key: budgetPreviewKey, data: preview, error: '' });
        })
        .catch((requestError) => {
          if (current) {
            setBudgetPreviewState({
              key: budgetPreviewKey,
              data: null,
              error: requestError.response?.data?.error || requestError.message || 'Unable to calculate the funding preview.',
            });
          }
        });
    }, 350);
    return () => {
      current = false;
      clearTimeout(timeout);
    };
  }, [
    budgetPreviewKey,
  ]);

  const selectItem = useCallback((label, target, routeId) => {
    const [view, filter] = target.split(':');
    const defaultLabels = {
      approvals: 'Approval Dashboard',
      audit: 'Audit Report',
      budgets: 'All Budgets',
      'create-budget': 'Create Budget',
      'create-expense': 'Create Expense',
      dashboard: 'Budget Dashboard',
      evaluations: 'Budget Evaluation History',
      expenses: 'Expense Overview',
      income: 'Income Overview',
      payments: 'Payment Overview',
      reports: 'Financial Summary',
      revisions: 'Budget Revisions',
      settings: 'Budget Settings',
    };
    const navigationPage = budgetNavigationPages.find((page) => page.id === routeId)
      || budgetNavigationPages.find((page) => page.label === label && page.target === target)
      || budgetNavigationPages.find((page) => page.label === defaultLabels[view]);
    if (navigationPage) {
      lastAppliedBudgetPage.current = navigationPage.id;
      if (activePage !== navigationPage.id) onNavigate?.(navigationPage.id);
    }
    setActiveItem(label);
    setActiveView(view);
    setEvaluation(null);
    setEvaluationBudgetId(null);
    setConfirmedContingency(false);
    if (view === 'create-budget') setBudgetPreviewState({ key: '', data: null, error: '' });
    if (view === 'create-budget' && label !== 'Edit Draft Budget' && !budgetForm.financialYearId) {
      void alignFinancialYear(budgetForm.academicYear);
    }
    setBudgetPage(1);
    setExpensePage(1);
    if (view === 'budgets') {
      const status = filter && !['annual', 'term', 'quarterly', 'monthly', 'overrun'].includes(filter) ? filter : '';
      setFilters((current) => current.status === status ? current : { ...current, status });
    } else if (view === 'income' && filter && filter !== 'outstanding') {
      const category = data.categories.find((row) => row.name === filter);
      const categoryId = category ? String(category.id) : '';
      setFilters((current) => current.category === categoryId ? current : { ...current, category: categoryId });
    } else if (view === 'expenses') {
      const status = filter === 'partial' ? 'partial' : filter || '';
      setFilters((current) => current.status === status ? current : { ...current, status });
    } else if (view === 'evaluations') {
      setFilters((current) => current.status ? { ...current, status: '' } : current);
    }
  }, [activePage, alignFinancialYear, budgetForm.academicYear, budgetForm.financialYearId, data.categories, onNavigate]);

  useEffect(() => {
    const navigationPage = budgetNavigationPages.find((page) => page.id === activePage);
    if (!navigationPage || lastAppliedBudgetPage.current === activePage) return;
    lastAppliedBudgetPage.current = activePage;
    selectItem(navigationPage.label, navigationPage.target, navigationPage.id);
  }, [activePage, selectItem]);
  const reversePayment = async (payment) => {
    const reason = window.prompt(`Enter the reason for reversing payment ${payment.reference}:`)?.trim();
    if (!reason) return;
    await runAction(
      api.post(`/budget-management/payments/${payment.id}/reversal`, { reason }, { toastDisabled: true }),
      'Payment reversed.',
    );
  };
  const retryNotification = (notification) => runAction(
    api.post(`/budget-management/notifications/${notification.id}/retry`, {}, { toastDisabled: true }),
    'Failed notification delivery queued for retry.',
  );

  const filteredBudgets = useMemo(() => data.budgets.filter((budget) => (
    (!filters.year || budget.academicYear === filters.year)
    && (!filters.financialYearId || String(budget.financialYearId) === filters.financialYearId)
    && (!filters.category || String(budget.financeCategoryId) === filters.category)
    && (!filters.department || budget.department === filters.department)
    && (!filters.term || budget.academicTerm === filters.term)
    && (!filters.startDate || String(budget.endDate).slice(0, 10) >= filters.startDate)
    && (!filters.endDate || String(budget.startDate).slice(0, 10) <= filters.endDate)
    && (!filters.month || (
      String(budget.endDate).slice(0, 10) >= `${filters.month}-01`
      && String(budget.startDate).slice(0, 10) <= new Date(Date.UTC(Number(filters.month.slice(0, 4)), Number(filters.month.slice(5, 7)), 0)).toISOString().slice(0, 10)
    ))
    && (!filters.status || budget.status === filters.status)
    && (!filters.search || `${budget.reference} ${budget.title} ${budget.financeCategory}`.toLowerCase().includes(filters.search.toLowerCase()))
    && (activeItem !== 'Annual Budgets' || budget.duration === 'annual')
    && (activeItem !== 'Term Budgets' || budget.duration === 'term')
    && (activeItem !== 'Quarterly Budgets' || budget.duration === 'quarterly')
    && (activeItem !== 'Monthly Budgets' || budget.duration === 'monthly')
    && (activeItem !== 'Budget Overruns' || (
      budget.status === 'active' && Number(budget.commitments) > Number(budget.approvedAmount)
    ))
    && (activeItem !== 'Financial Alerts' || (
      budget.status === 'active' && Number(budget.approvedAmount) > 0
      && Number(budget.commitments) >= Number(budget.approvedAmount)
    ))
  )), [activeItem, data.budgets, filters]);
  const filteredExpenses = useMemo(() => data.expenses.filter((expense) => (
    (!filters.year || expense.academicYear === filters.year)
    && (!filters.financialYearId || String(expense.financialYearId) === filters.financialYearId)
    && (!filters.term || expense.academicTerm === filters.term)
    && (!filters.department || expense.department === filters.department)
    && (!filters.category || String(expense.financeCategoryId) === filters.category)
    && (!filters.startDate || String(expense.expenseDate).slice(0, 10) >= filters.startDate)
    && (!filters.endDate || String(expense.expenseDate).slice(0, 10) <= filters.endDate)
    && (!filters.month || String(expense.expenseDate).slice(0, 7) === filters.month)
    && (!filters.status || (filters.status === 'partial'
      ? Number(expense.paidAmount) > 0 && Number(expense.paidAmount) < Number(expense.approvedAmount)
      : filters.status === 'paid'
        ? Number(expense.approvedAmount) > 0 && Number(expense.paidAmount) >= Number(expense.approvedAmount)
        : filters.status === 'unpaid'
          ? expense.status === 'approved' && Number(expense.paidAmount) === 0
          : expense.status === filters.status))
    && (!filters.search || `${expense.reference} ${expense.title} ${expense.budgetReference}`.toLowerCase().includes(filters.search.toLowerCase()))
  )), [data.expenses, filters]);

  const runAction = async (request, successMessage, after) => {
    setBusy(true);
    try {
      const response = await request;
      if (after) await after(response.data);
      const refresh = await load(activeView === 'audit');
      if (!refresh.ok) {
        notifyToast(`Saved, but budget data could not be refreshed: ${refresh.error}`, 'error');
        return false;
      }
      if (successMessage) notifyToast(response.data?.message || successMessage, 'success');
      return response.data;
    } catch (requestError) {
      notifyToast(requestError.response?.data?.error || requestError.message || 'The budget request failed.', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const createBudget = async (event) => {
    event.preventDefault();
    const submittedBudget = { ...budgetForm };
    await runAction(
      editingBudgetId
        ? api.patch(`/budget-management/budgets/${editingBudgetId}`, submittedBudget, { toastDisabled: true })
        : api.post('/budget-management/budgets', submittedBudget, { toastDisabled: true }),
      editingBudgetId ? 'Budget draft updated and is visible in All Budgets.' : 'Budget draft saved and is visible in All Budgets.',
      () => {
        setFilters({
          year: submittedBudget.academicYear,
          financialYearId: String(submittedBudget.financialYearId),
          term: submittedBudget.academicTerm,
          category: '',
          department: '',
          status: '',
          search: '',
          month: '',
          startDate: '',
          endDate: '',
        });
        setBudgetPage(1);
        setExpensePage(1);
        setEvaluation(null);
        setEvaluationBudgetId(null);
        setConfirmedContingency(false);
        selectItem('All Budgets', 'budgets');
        setEditingBudgetId(null);
        setBudgetForm({
          title: '', financeCategoryId: '', financialYearId: '', department: '', academicYear: defaultAcademicYear(),
          academicTerm: '', duration: 'annual', startDate: `${defaultAcademicYear().slice(0, 4)}-07-01`,
          endDate: `${Number(defaultAcademicYear().slice(0, 4)) + 1}-06-30`,
          plannedAmount: '', fundingSource: '', description: '',
        });
      },
    );
  };

  const editDraftBudget = (budget) => {
    setEvaluation(null);
    setEvaluationBudgetId(null);
    setConfirmedContingency(false);
    setBudgetPreviewState({ key: '', data: null, error: '' });
    setEditingBudgetId(budget.id);
    setBudgetForm({
      title: budget.title, financeCategoryId: String(budget.financeCategoryId),
      financialYearId: budget.financialYearId ? String(budget.financialYearId) : '',
      department: budget.department || '', academicYear: budget.academicYear,
      academicTerm: budget.academicTerm || '', duration: budget.duration,
      startDate: String(budget.startDate).slice(0, 10), endDate: String(budget.endDate).slice(0, 10),
      plannedAmount: String(budget.plannedAmount), fundingSource: budget.fundingSource,
      description: budget.description || '',
    });
    selectItem('Edit Draft Budget', 'create-budget');
  };

  const evaluateBudget = async (budgetId, confirmContingency = false) => {
    setEvaluation(null);
    setEvaluationBudgetId(budgetId);
    setConfirmedContingency(false);
    const result = await runAction(
      api.post(`/budget-management/budgets/${budgetId}/evaluate`, { confirmContingency }, { toastDisabled: true }),
      '',
      (response) => {
        setEvaluation(response);
        setEvaluationBudgetId(budgetId);
        setConfirmedContingency(false);
      },
    );
    if (result) {
      if (result.withinLimit) {
        notifyToast(`Evaluation complete. Available funding: ${money(result.availableFunding)}.`, 'success');
      } else {
        notifyToast(`Funding shortfall: ${money(result.shortfall)}. Submission is blocked.`, 'error');
      }
    }
  };

  const submitBudget = async () => {
    if (!evaluation?.withinLimit) return;
    if (evaluation.warningRequired && !confirmedContingency) {
      notifyToast(`Confirm that you reviewed the ${evaluation.thresholdPercent}% contingency warning before submission.`, 'error');
      return;
    }
    let confirmed = evaluation;
    if (evaluation.warningRequired) {
      confirmed = await runAction(
        api.post(`/budget-management/budgets/${evaluationBudgetId}/evaluate`, { confirmContingency: true }, { toastDisabled: true }),
        '',
        (response) => setEvaluation(response),
      );
      if (!confirmed) return;
    }
    await runAction(
      api.post(`/budget-management/budgets/${evaluationBudgetId}/submit`, {}, { toastDisabled: true }),
      'Budget submitted for approval.',
      () => setEvaluation(null),
    );
  };

  const createExpense = async (event) => {
    event.preventDefault();
    const result = await runAction(
      api.post('/budget-management/expenses', expenseForm, { toastDisabled: true }),
      'Expense submitted for approval.',
    );
    if (result) {
      setExpenseForm({ budgetId: '', title: '', description: '', supplierOrBeneficiary: '', quantity: '', unitCost: '', requestedAmount: '', expenseDate: today() });
      selectItem('Expense Overview', 'expenses');
    }
  };

  const updateExpenseQuantityOrCost = (field, value) => {
    setExpenseForm((current) => {
      const next = { ...current, [field]: value };
      const quantity = Number(next.quantity);
      const unitCost = Number(next.unitCost);
      if (next.quantity && next.unitCost && Number.isFinite(quantity) && Number.isFinite(unitCost)) {
        next.requestedAmount = (Math.round(quantity * unitCost * 100) / 100).toFixed(2);
      }
      return next;
    });
  };

  const approveBudget = (budget, decision) => runAction(
    api.post(`/budget-management/budgets/${budget.id}/approval`, {
      decision,
      comments: decision === 'rejected' ? window.prompt('Enter the reason for rejecting this budget:') || '' : '',
    }, { toastDisabled: true }),
    `Budget ${decision}.`,
  );
  const approveExpense = (expense, decision) => runAction(
    api.post(`/budget-management/expenses/${expense.id}/approval`, {
      decision,
      comments: decision === 'rejected' ? window.prompt('Enter the reason for rejecting this expense:') || '' : '',
    }, { toastDisabled: true }),
    `Expense ${decision}.`,
  );
  const cancelExpense = async (expense) => {
    const reason = window.prompt(`Enter why expense ${expense.reference} should be cancelled:`)?.trim();
    if (!reason) return;
    await runAction(
      api.post(`/budget-management/expenses/${expense.id}/cancel`, { reason }, { toastDisabled: true }),
      'Pending expense cancelled.',
    );
  };
  const recordPayment = async (event) => {
    event.preventDefault();
    const { expenseId, ...payload } = paymentForm;
    if (!expenseId) return;
    const result = await runAction(
      api.post(`/budget-management/expenses/${expenseId}/payments`, payload, { toastDisabled: true }),
      'Expense payment recorded.',
    );
    if (result) {
      setPaymentForm({ expenseId: '', amount: '', paymentReference: '', paymentMethod: 'Bank transfer' });
      selectItem('Payment Overview', 'payments');
    }
  };

  const saveContingencyThreshold = async (event) => {
    event.preventDefault();
    await runAction(
      api.put('/budget-management/settings', { contingencyThreshold }, { toastDisabled: true }),
      'Budget warning threshold updated.',
    );
  };

  const createFinancialYear = async (event) => {
    event.preventDefault();
    const isAcademicYearSelected = Boolean(financialYearDraft.academicYear);
    const result = await runAction(
      isAcademicYearSelected
        ? api.post('/budget-management/financial-years/for-academic-year', {
          academicYear: financialYearDraft.academicYear,
        }, { toastDisabled: true })
        : api.post('/budget-management/financial-years', financialYearDraft, { toastDisabled: true }),
      isAcademicYearSelected
        ? 'Financial year aligned with the selected academic year.'
        : 'Independent financial year created in planning status.',
    );
    if (result) setFinancialYearDraft({ academicYear: '', name: '', startDate: '', endDate: '' });
  };

  const setFinancialYearStatus = (financialYear, status) => runAction(
    api.patch(`/budget-management/financial-years/${financialYear.id}`, { status }, { toastDisabled: true }),
    `Financial year marked ${status}.`,
  );

  const linkSourceExpense = (sourceExpense) => {
    const budgetId = sourceBudgetChoices[sourceExpense.sourceTransactionId];
    if (!budgetId) return;
    if (!window.confirm('Link this existing feeding cash expense to the selected budget? Its linked stock movement will not be counted as another expense. Do not create a second budget expense for this same transaction.')) return;
    void runAction(
      api.post(`/budget-management/source-expenses/${sourceExpense.sourceTransactionId}/link`, { budgetId }, { toastDisabled: true }),
      'Feeding source expense linked to budget.',
    );
  };

  const linkFinanceExpense = (sourceExpense) => {
    const choiceKey = `finance-${sourceExpense.sourceExpenseId}`;
    const budgetId = sourceBudgetChoices[choiceKey];
    if (!budgetId) return;
    if (!window.confirm('Link this existing finance expense to the selected budget? Confirm it is not already recorded in the Budget or Feeding ledger. Exact matching duplicates are blocked. Do not create a second budget expense for this transaction.')) return;
    void runAction(
      api.post(`/budget-management/finance-expenses/${sourceExpense.sourceExpenseId}/link`, {
        budgetId, confirmNoDuplicate: true,
      }, { toastDisabled: true }),
      'Finance expense linked to budget.',
    );
  };

  const createCategory = async (event) => {
    event.preventDefault();
    const result = await runAction(
      api.post('/budget-management/categories', categoryDraft, { toastDisabled: true }),
      'Finance category created.',
    );
    if (result) setCategoryDraft({ name: '', categoryType: 'expense' });
  };

  const recordIncome = async (event) => {
    event.preventDefault();
    const result = await runAction(
      api.post('/budget-management/income', incomeForm, { toastDisabled: true }),
      'Income recorded.',
    );
    if (result) setIncomeForm({
      financeCategoryId: '', amount: '', paymentReference: '', sourceName: '', receivedDate: today(), notes: '',
    });
  };

  const recordFeeRefund = async (event) => {
    event.preventDefault();
    if (!window.confirm('Confirm that this refund has already been paid to the student or parent. This record reduces school-fee cash received. Corrections must be recorded as audited reversals.')) return;
    const result = await runAction(
      api.post('/budget-management/fee-refunds', refundForm, { toastDisabled: true }),
      'School-fee refund recorded and reconciled.',
    );
    if (result) setRefundForm({
      feePaymentId: '', amount: '', refundReference: '', refundDate: today(), reason: '',
    });
  };

  const reverseFeeRefund = async (refund) => {
    const reason = window.prompt(`Explain why school-fee refund ${refund.reference} must be reversed:`)?.trim();
    if (!reason) return;
    if (!window.confirm(`Record an audited reversal for ${refund.reference}? The original refund will remain in history.`)) return;
    await runAction(
      api.post(`/budget-management/fee-refunds/${refund.transactionId}/reversal`, {
        reason, reversalDate: today(),
      }, { toastDisabled: true }),
      'School-fee refund reversal recorded.',
    );
  };

  const openDetail = async (recordType, recordId) => {
    setBusy(true);
    try {
      const { data: detail } = await api.get(`/budget-management/${recordType === 'budget' ? 'budgets' : 'expenses'}/${recordId}/detail`, { toastDisabled: true });
      setRecordDetail({ recordType, detail });
    } catch (requestError) {
      notifyToast(requestError.response?.data?.error || requestError.message || 'Unable to load record details.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const openOfficialDocument = async (recordType, recordId) => {
    const documentWindow = window.open('', '_blank');
    if (!documentWindow) {
      notifyToast('Allow pop-ups to open the official print document.', 'error');
      return;
    }
    try {
      if (recordType === 'payment' || recordType === 'revision') {
        const collection = recordType === 'payment' ? 'payments' : 'revisions';
        const { data: blob } = await api.get(`/budget-management/${collection}/${recordId}/document.pdf`, {
          responseType: 'blob', toastDisabled: true,
        });
        const url = URL.createObjectURL(blob);
        documentWindow.location.href = url;
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
        return;
      }
      const endpoint = recordType === 'budget'
        ? `/budget-management/budgets/${recordId}/detail`
        : `/budget-management/expenses/${recordId}/detail`;
      const { data: detail } = await api.get(endpoint, { toastDisabled: true });
      const record = recordType === 'budget' ? detail.budget : detail.expense;
      const reference = recordType === 'budget' ? record.budget_reference : record.expense_reference;
      if (recordType === 'budget') {
        await api.post(`/budget-management/budgets/${recordId}/document-event`, {}, { toastDisabled: true });
      } else {
        await api.post(`/budget-management/expenses/${recordId}/document-event`, {}, { toastDisabled: true });
      }
      const metadata = recordType === 'budget'
        ? [
          ['Budget reference', reference], ['Finance category', record.finance_category],
          ['Academic year / term', `${record.academic_year} / ${record.academic_term || '—'}`],
          ['Duration', record.duration], ['Start date', String(record.start_date).slice(0, 10)],
          ['End date', String(record.end_date).slice(0, 10)], ['Planned amount', money(record.planned_amount)],
          ['Approved amount', money(record.approved_amount)], ['Funding source', record.funding_source],
          ['Status', formatStatus(record.status)], ['Created by', record.creator_name],
          ['Created at', record.created_at], ['Last updated', record.updated_at],
        ]
        : [
          ['Expense reference', reference], ['Budget reference', record.budget_reference],
          ['Finance category', record.finance_category], ['Title', record.title],
          ['Academic year / term', `${record.academic_year} / ${record.academic_term || '—'}`],
          ['Expense date', String(record.expense_date).slice(0, 10)],
          ['Requested amount', money(record.requested_amount)], ['Approved amount', money(record.approved_amount)],
          ['Status', formatStatus(record.status)], ['Created by', record.creator_name],
          ['Approved by', record.approver_name || 'Not approved'],
        ];
      const approvalRows = (detail.approvals || []).map((approval) => (
        `<tr><td>${htmlEscape(approval.role)}</td><td>${htmlEscape(approval.approverName)}</td><td>${htmlEscape(approval.decision)}</td><td>${htmlEscape(approval.decidedAt)}</td><td>${htmlEscape(approval.comments)}</td></tr>`
      )).join('');
      const paymentRows = (detail.payments || []).map((payment) => (
        `<tr><td>${htmlEscape(payment.reference)}</td><td>${htmlEscape(money(payment.amount))}</td><td>${htmlEscape(payment.method)}</td><td>${htmlEscape(payment.paidBy)}</td><td>${htmlEscape(payment.paidAt)}</td></tr>`
      )).join('');
      const history = recordType === 'budget'
        ? `<h2>Approval history</h2><table><thead><tr><th>Role</th><th>Approver</th><th>Decision</th><th>Date</th><th>Comments</th></tr></thead><tbody>${approvalRows || '<tr><td colspan="5">No decisions recorded.</td></tr>'}</tbody></table>`
        : `<h2>Payment history</h2><table><thead><tr><th>Reference</th><th>Amount</th><th>Method</th><th>Recorded by</th><th>Date</th></tr></thead><tbody>${paymentRows || '<tr><td colspan="5">No payments recorded.</td></tr>'}</tbody></table>`;
      const schoolHeader = `<div class="school">${htmlEscape(record.school_name || 'School')}<div>${htmlEscape(record.school_address || '')}</div><div>${htmlEscape([record.school_phone, record.school_email].filter(Boolean).join(' · '))}</div></div>`;
      const verificationUrl = `${window.location.origin}/api/budget-management/verify/${encodeURIComponent(reference)}`;
      documentWindow.document.open();
      documentWindow.document.write(`<!doctype html><html><head><title>${htmlEscape(reference)}</title><meta charset="utf-8"><style>
        body{font-family:Arial,sans-serif;color:#17333d;margin:36px}header{border-bottom:3px solid #147c8f;padding-bottom:16px;margin-bottom:20px}
        .school{font-size:18px;font-weight:bold;margin-bottom:15px}.school div{font-size:11px;font-weight:normal;color:#52636b;margin-top:3px}
        h1{margin:0 0 6px}p{color:#52636b}.grid{display:grid;grid-template-columns:1fr 1fr;gap:0 20px}
        .item{padding:10px 0;border-bottom:1px solid #dbe5e8}.label{font-size:11px;text-transform:uppercase;color:#60747c}
        .value{font-weight:bold;margin-top:4px;white-space:pre-wrap}footer{margin-top:36px;font-size:11px;color:#64748b}
        table{width:100%;border-collapse:collapse;margin-top:10px;font-size:10px}th,td{text-align:left;padding:7px;border-bottom:1px solid #dbe5e8}
        @media print{body{margin:18mm}.actions{display:none}}
      </style></head><body><header>${schoolHeader}<h1>${htmlEscape(recordType === 'budget' ? 'Budget Record' : 'Expense Record')}</h1><b>${htmlEscape(reference)}</b></header>
        <p>Generated for authorized school finance use. Use Print to print or save as PDF.</p>
        <div class="grid">${metadata.map(([label, value]) => `<div class="item"><div class="label">${htmlEscape(label)}</div><div class="value">${htmlEscape(value)}</div></div>`).join('')}</div>${history}
        <p>Verification reference: ${htmlEscape(verificationUrl)}</p>
        <footer>Created by the recorded user shown above. Document generated by ${htmlEscape(user?.full_name || user?.fullName || user?.username || 'authorized user')} · ${htmlEscape(new Date().toLocaleString())}</footer>
        <button class="actions" onclick="window.print()">Print / Save PDF</button></body></html>`);
      documentWindow.document.close();
    } catch (requestError) {
      documentWindow.close();
      notifyToast(requestError.response?.data?.error || requestError.message || 'Unable to generate the official document.', 'error');
    }
  };

  const downloadOfficialPdf = async (recordType, recordId) => {
    try {
      const { data: blob } = await api.get(officialPdfPath(recordType, recordId), { responseType: 'blob', toastDisabled: true });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${recordType}-${recordId}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      notifyToast(requestError.response?.data?.error || requestError.message || 'Unable to download the official PDF.', 'error');
    }
  };

  const shareOfficialPdf = async (recordType, recordId) => {
    if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function' || typeof File !== 'function') {
      notifyToast('PDF sharing is not supported by this browser. Download the PDF and share it from your device.', 'info');
      return;
    }
    try {
      const { data: blob } = await api.get(officialPdfPath(recordType, recordId), {
        responseType: 'blob', toastDisabled: true,
      });
      const file = new File([blob], `${recordType}-${recordId}.pdf`, { type: 'application/pdf' });
      if (!navigator.canShare({ files: [file] })) {
        notifyToast('This device cannot share PDF files. Download the PDF and share it from your device.', 'info');
        return;
      }
      await navigator.share({
        files: [file],
        title: `Official ${formatStatus(recordType)} document`,
        text: `Official ${formatStatus(recordType)} PDF`,
      });
    } catch (requestError) {
      if (requestError.name === 'AbortError') return;
      notifyToast(requestError.response?.data?.error || requestError.message || 'Unable to share the official PDF.', 'error');
    }
  };

  const uploadSupportingDocument = async (recordType, recordId, event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const file = form.elements.file.files[0];
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);
    const path = recordType === 'budget'
      ? `/budget-management/budgets/${recordId}/documents`
      : recordType === 'revision'
        ? `/budget-management/revisions/${recordId}/documents`
        : `/budget-management/expenses/${recordId}/documents`;
    const result = await runAction(
      api.post(path, formData, { headers: { 'Content-Type': 'multipart/form-data' }, toastDisabled: true }),
      'Supporting document uploaded.',
      recordType === 'revision' ? undefined : async () => {
        const { data: detail } = await api.get(`/budget-management/${recordType === 'budget' ? 'budgets' : 'expenses'}/${recordId}/detail`, { toastDisabled: true });
        setRecordDetail({ recordType, detail });
      },
    );
    if (result) form.reset();
  };

  const submitRevision = async (event) => {
    event.preventDefault();
    const { budgetId, ...payload } = revisionDraft;
    const result = await runAction(
      api.post(`/budget-management/budgets/${budgetId}/revisions`, payload, { toastDisabled: true }),
      'Budget revision submitted for approval.',
    );
    if (result) {
      setRevisionDraft(null);
      selectItem('Budget Revisions', 'revisions');
    }
  };

  const startRevision = (budget) => {
    setRevisionDraft({
      budgetId: budget.id, title: budget.title, plannedAmount: String(budget.plannedAmount),
      startDate: String(budget.startDate).slice(0, 10), endDate: String(budget.endDate).slice(0, 10),
      description: budget.description || '', reason: '', confirmContingency: false,
    });
  };

  const approveRevision = (revision, decision) => runAction(
    api.post(`/budget-management/revisions/${revision.id}/approval`, {
      decision,
      comments: decision === 'rejected' ? window.prompt('Enter the reason for rejecting this budget revision:') || '' : '',
    }, { toastDisabled: true }),
    `Budget revision ${decision}.`,
  );

  const downloadSupportingDocument = async (document) => {
    try {
      const { data: blob } = await api.get(`/budget-management/documents/${document.id}/download`, {
        responseType: 'blob', toastDisabled: true,
      });
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement('a');
      link.href = url;
      link.download = document.originalName;
      link.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      notifyToast(requestError.response?.data?.error || requestError.message || 'Unable to download the supporting document.', 'error');
    }
  };

  const exportCsv = () => {
    const headers = [
      'Reference', 'Title', 'Finance category', 'Department', 'Academic year', 'Academic term',
      'Financial year', 'Duration', 'Start date', 'End date', 'Planned amount', 'Approved amount',
      'Actual paid', 'Commitments', 'Status', 'Created by', 'Created at',
    ];
    const rows = filteredBudgets.map((budget) => [
      budget.reference, budget.title, budget.financeCategory, budget.department, budget.academicYear,
      budget.academicTerm, budget.financialYear, budget.duration, budget.startDate, budget.endDate,
      budget.plannedAmount, budget.approvedAmount, budget.paidExpenses, budget.commitments,
      budget.status, budget.creatorName, budget.createdAt,
    ]);
    downloadCsv(headers, rows, 'school-budget-records.csv');
  };

  const exportReportCsv = () => {
    const headers = [
      'Section', 'Category or period', 'Start date', 'End date',
      'Planned budget (RWF)', 'Approved budget (RWF)', 'Actual income (RWF)', 'Actual expenses paid (RWF)',
      'Variance (RWF)', 'Variance (%)', 'Budget status', 'Record count',
    ];
    const categoryRows = reportCategories.map((row) => [
      'Category performance', row.category, '', '', row.plannedBudget, row.approvedBudget, '', row.actualPaid,
      row.variance, row.variancePercent == null ? 'N/A (zero approved budget)' : row.variancePercent, '', '',
    ]);
    const monthlyRows = (data.reports.monthly || []).map((row) => [
      'Monthly cash flow', row.month, '', '', '', '', row.actualIncome, row.actualExpenses, '', '', '', '',
    ]);
    const termRows = (data.reports.termComparison || []).map((row) => [
      row.selected ? 'Selected academic term' : 'Academic term comparison',
      row.term, row.startDate, row.endDate, '', '', row.actualIncome, row.actualExpenses, '', '', '', '',
    ]);
    const summaryRows = [
      ['Period totals', 'Selected filters', filters.startDate, filters.endDate,
        data.reports.totalPlannedBudget, data.reports.totalApprovedBudget, reportIncome, reportPaid, '', '', '', ''],
      ...Object.entries(data.reports.statusCounts || {}).map(([status, count]) => [
        'Budget status count', status, '', '', '', '', '', '', '', '', status, count,
      ]),
    ];
    downloadCsv(headers, [...categoryRows, ...monthlyRows, ...termRows, ...summaryRows], 'school-budget-financial-report.csv');
  };

  const exportReportXlsx = async () => {
    try {
      const sheets = [];
      const addSheet = (name, headers, rows, currencyColumns = []) => sheets.push({
        name, headers, rows, currencyColumns,
      });
      const number = (value) => value == null || value === '' ? null : Number(value);

      addSheet('Financial Summary', ['Metric', 'Amount / count', 'Accounting basis'], [
        ['Planned budget', number(data.reports.totalPlannedBudget), data.reports.accountingBasis || 'cash_paid_date'],
        ['Approved budget', number(data.reports.totalApprovedBudget), data.reports.accountingBasis || 'cash_paid_date'],
        ['Expenses paid', number(data.reports.totalPaidExpenses), data.reports.accountingBasis || 'cash_paid_date'],
        ['Income received', reportIncome, 'Source payment date'],
        ['Selected academic year', filters.year || 'All'],
        ['Selected academic term', filters.term || 'All'],
        ['Selected financial year', selectedFinancialYear?.name || 'All'],
        ['Finance category', data.categories.find((category) => String(category.id) === filters.category)?.name || 'All'],
        ['Department', filters.department || 'All'],
        ['Start date', filters.startDate || 'Not set'],
        ['End date', filters.endDate || 'Not set'],
        ['Generated at', new Date().toISOString()],
      ], [2]);
      addSheet('Category Performance', [
        'Category', 'Planned Budget (RWF)', 'Approved Budget (RWF)', 'Actual Paid (RWF)', 'Variance (RWF)', 'Variance (%)',
      ], reportCategories.map((row) => [
        row.category, number(row.plannedBudget), number(row.approvedBudget), number(row.actualPaid), number(row.variance),
        row.variancePercent == null ? 'N/A (zero approved budget)' : number(row.variancePercent) / 100,
      ]), [2, 3, 4, 5]);
      addSheet('Monthly Cash Flow', [
        'Month', 'Income Received (RWF)', 'Expenses Paid (RWF)',
      ], (data.reports.monthly || []).map((row) => [
        row.month, number(row.actualIncome), number(row.actualExpenses),
      ]), [2, 3]);
      addSheet('Academic Terms', [
        'Term', 'Start Date', 'End Date', 'Selected', 'Income Received (RWF)', 'Expenses Paid (RWF)',
      ], (data.reports.termComparison || []).map((row) => [
        row.term, row.startDate, row.endDate, row.selected ? 'Yes' : 'No',
        number(row.actualIncome), number(row.actualExpenses),
      ]), [5, 6]);
      addSheet('Budget Records', [
        'Reference', 'Title', 'Category', 'Department', 'Academic Year', 'Term', 'Financial Year',
        'Duration', 'Start Date', 'End Date', 'Planned (RWF)', 'Approved (RWF)',
        'Paid (RWF)', 'Commitments (RWF)', 'Status', 'Created By', 'Created At',
      ], filteredBudgets.map((budget) => [
        budget.reference, budget.title, budget.financeCategory, budget.department || '',
        budget.academicYear, budget.academicTerm || '', budget.financialYear || '',
        budget.duration, String(budget.startDate).slice(0, 10), String(budget.endDate).slice(0, 10),
        number(budget.plannedAmount), number(budget.approvedAmount), number(budget.paidExpenses),
        number(budget.commitments), budget.status, budget.creatorName || '', budget.createdAt,
      ]), [11, 12, 13, 14]);
      addSheet('Expense Payments', [
        'Budget Reference', 'Category', 'Amount (RWF)', 'Paid At', 'Source Reference', 'Transaction Type',
      ], (data.reports.payments || []).map((payment) => [
        payment.budgetReference || '', payment.financeCategory || '', number(payment.amount),
        payment.paidAt, payment.reference || '', payment.transactionType || 'budget_payment',
      ]), [3]);
      addSheet('Budget Status', ['Status', 'Record Count'], Object.entries(data.reports.statusCounts || {}));

      const xlsx = createBudgetXlsxBytes(sheets);
      const url = URL.createObjectURL(new Blob([xlsx], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'school-budget-financial-report.xlsx';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      notifyToast('Financial report Excel workbook downloaded.', 'success');
    } catch (error) {
      notifyToast(error.message || 'Unable to create the Excel financial report.', 'error');
    }
  };

  const exportReportPdf = async () => {
    try {
      const { jsPDF } = await import('jspdf');
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 12;
      const columnGap = 2;
      let y = 15;
      const cleanText = (value) => String(value ?? '')
        .replaceAll('\r', ' ').replaceAll('\n', ' ').replaceAll('\t', ' ');
      const addPage = () => {
        pdf.addPage();
        y = 15;
      };
      const addTable = (title, headers, rows, widths) => {
        if (!rows.length) return;
        if (y + 15 > pageHeight - margin) addPage();
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(11);
        pdf.setTextColor(15, 54, 65);
        pdf.text(title, margin, y);
        y += 5;

        const drawRow = (values, header = false) => {
          const lines = values.map((value, index) => pdf.splitTextToSize(
            cleanText(value), widths[index] - columnGap * 2,
          ));
          const height = Math.max(7, ...lines.map((cellLines) => cellLines.length * 3.5 + 3));
          if (y + height > pageHeight - margin) {
            addPage();
            if (!header) drawRow(headers, true);
          }
          let x = margin;
          lines.forEach((cellLines, index) => {
            if (header) {
              pdf.setFillColor(225, 243, 246);
              pdf.rect(x, y, widths[index], height, 'F');
              pdf.setFont('helvetica', 'bold');
              pdf.setTextColor(15, 54, 65);
            } else {
              pdf.setDrawColor(220, 228, 232);
              pdf.rect(x, y, widths[index], height);
              pdf.setFont('helvetica', 'normal');
              pdf.setTextColor(40, 50, 56);
            }
            pdf.setFontSize(7.5);
            pdf.text(cellLines, x + columnGap, y + 3.5);
            x += widths[index];
          });
          y += height;
        };

        drawRow(headers, true);
        rows.forEach((row) => drawRow(row));
        y += 5;
      };
      const selectedCategory = data.categories.find((category) => String(category.id) === filters.category)?.name || 'All';
      const filtersForPdf = [
        ['Academic year / term', `${filters.year || 'All'} / ${filters.term || 'All'}`],
        ['Financial year', selectedFinancialYear?.name || 'All'],
        ['Finance category', selectedCategory],
        ['Department', filters.department || 'All'],
        ['Date range', `${filters.startDate || 'Start not set'} to ${filters.endDate || 'End not set'}`],
        ['Month', filters.month || 'All'],
        ['Status', filters.status || 'All'],
        ['Search', filters.search || 'None'],
      ];

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(18);
      pdf.setTextColor(15, 54, 65);
      pdf.text('School Budget Financial Report', margin, y);
      y += 7;
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(75, 85, 95);
      pdf.text(`Generated ${new Date().toLocaleString()} - Amount basis: ${data.reports.accountingBasis || 'cash paid date'}`, margin, y);
      y += 7;
      addTable('Selected filters', ['Filter', 'Value'], filtersForPdf, [55, pageWidth - margin * 2 - 55]);
      addTable('Financial summary', ['Metric', 'Amount / count'], [
        ['Planned budget', money(data.reports.totalPlannedBudget)],
        ['Approved budget', money(data.reports.totalApprovedBudget)],
        ['Income received', money(reportIncome)],
        ['Expenses paid', money(reportPaid)],
        ['Approved-budget variance', money(Number(data.reports.totalApprovedBudget || 0) - reportPaid)],
      ], [90, pageWidth - margin * 2 - 90]);
      addTable('Category performance', [
        'Category', 'Planned (RWF)', 'Approved (RWF)', 'Paid (RWF)', 'Variance (RWF)', 'Variance (%)',
      ], reportCategories.map((row) => [
        row.category, money(row.plannedBudget), money(row.approvedBudget), money(row.actualPaid),
        money(row.variance), row.variancePercent == null ? 'N/A (zero approved)' : `${row.variancePercent}%`,
      ]), [54, 42, 42, 38, 42, pageWidth - margin * 2 - 218]);
      addTable('Monthly cash flow', ['Month', 'Income received (RWF)', 'Expenses paid (RWF)'], (
        data.reports.monthly || []
      ).map((row) => [row.month, money(row.actualIncome), money(row.actualExpenses)]), [
        60, 75, pageWidth - margin * 2 - 135,
      ]);
      addTable('Academic term comparison', [
        'Term', 'Start date', 'End date', 'Selected', 'Income received (RWF)', 'Expenses paid (RWF)',
      ], (data.reports.termComparison || []).map((row) => [
        row.term, row.startDate, row.endDate, row.selected ? 'Yes' : 'No',
        money(row.actualIncome), money(row.actualExpenses),
      ]), [42, 38, 38, 28, 62, pageWidth - margin * 2 - 208]);
      addTable('Budget records', [
        'Reference', 'Title', 'Category', 'Academic year / term', 'Planned (RWF)', 'Approved (RWF)', 'Paid (RWF)', 'Status',
      ], filteredBudgets.map((budget) => [
        budget.reference, budget.title, budget.financeCategory,
        `${budget.academicYear || ''} ${budget.academicTerm || ''}`,
        money(budget.plannedAmount), money(budget.approvedAmount), money(budget.paidExpenses), formatStatus(budget.status),
      ]), [26, 50, 30, 32, 36, 36, 36, 27]);
      addTable('Expense payments', [
        'Paid at', 'Budget reference', 'Category', 'Source reference', 'Amount (RWF)', 'Transaction type',
      ], (data.reports.payments || []).map((payment) => [
        payment.paidAt, payment.budgetReference, payment.financeCategory, payment.reference,
        money(payment.amount), payment.transactionType || 'budget payment',
      ]), [32, 42, 42, 50, 42, pageWidth - margin * 2 - 208]);
      addTable('Budget status counts', ['Status', 'Record count'], Object.entries(data.reports.statusCounts || {})
        .map(([status, count]) => [formatStatus(status), count]), [90, pageWidth - margin * 2 - 90]);

      const pageCount = pdf.getNumberOfPages();
      for (let page = 1; page <= pageCount; page += 1) {
        pdf.setPage(page);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8);
        pdf.setTextColor(100, 110, 120);
        pdf.text(`Page ${page} of ${pageCount}`, pageWidth - margin, pageHeight - 6, { align: 'right' });
      }
      pdf.save('school-budget-financial-report.pdf');
      notifyToast('Financial report PDF downloaded.', 'success');
    } catch (error) {
      notifyToast(error.message || 'Unable to create the PDF financial report.', 'error');
    }
  };

  const reportIncome = (data.reports.monthly || []).reduce((total, row) => total + Number(row.actualIncome || 0), 0);
  const reportPaid = (data.reports.monthly || []).reduce((total, row) => total + Number(row.actualExpenses || 0), 0);
  const filteredApproved = filteredBudgets.filter((budget) => budget.status === 'active')
    .reduce((total, budget) => total + Number(budget.approvedAmount || 0), 0);
  const filteredBudgetCommitments = filteredBudgets.filter((budget) => budget.status === 'active')
    .reduce((total, budget) => total + Number(budget.commitments || 0), 0);
  const filteredOutstandingCommitments = filteredBudgets.filter((budget) => budget.status === 'active')
    .reduce((total, budget) => total + Math.max(0, Number(budget.commitments || 0) - Number(budget.paidExpenses || 0)), 0);
  const filteredOutstandingApprovedExpenses = filteredExpenses
    .filter((expense) => expense.status === 'approved')
    .reduce((total, expense) => total + Math.max(0, Number(expense.approvedAmount || 0) - Number(expense.paidAmount || 0)), 0);
  const summary = {
    ...data.summary,
    plannedBudget: filteredBudgets.reduce((total, budget) => total + Number(budget.plannedAmount || 0), 0),
    approvedBudget: filteredApproved,
    paidExpenses: reportPaid,
    outstandingApprovedExpenses: filteredOutstandingApprovedExpenses,
    committedAmount: filteredOutstandingCommitments,
    remainingBudget: Math.max(0, filteredApproved - filteredBudgetCommitments),
    incomeReceived: reportIncome,
    availableBudget: Math.max(0, reportIncome - filteredApproved),
    pendingBudgetApprovals: filteredBudgets.filter((budget) => budget.status.startsWith('pending_')).length,
    pendingExpenseApprovals: filteredExpenses.filter((expense) => expense.status === 'pending').length,
    budgetOverruns: filteredBudgets.filter((budget) => budget.status === 'active'
      && Number(budget.commitments) > Number(budget.approvedAmount)).length,
  };
  const selectedBudget = data.budgets.find((budget) => String(budget.id) === String(expenseForm.budgetId));
  const selectedBudgetRemaining = selectedBudget
    ? Number(selectedBudget.approvedAmount || 0) - Number(selectedBudget.commitments || 0)
    : 0;
  const expenseBalanceAfter = selectedBudget
    ? selectedBudgetRemaining - Number(expenseForm.requestedAmount || 0)
    : 0;
  const accessibleRole = APPROVER_ROLE[user?.role];
  const filteredIncome = data.income.filter((row) => (
    (!filters.category || String(row.categoryId) === filters.category)
    && (activeItem !== 'Outstanding Income' || Number(row.outstanding || 0) > 0)
  ));
  const filteredEvaluations = (data.evaluations || []).filter((row) => (
    (!filters.year || row.academicYear === filters.year)
    && (!filters.financialYearId || String(row.financialYearId) === filters.financialYearId)
    && (!filters.term || row.academicTerm === filters.term)
    && (!filters.category || String(row.financeCategoryId) === filters.category)
    && (!filters.department || row.department === filters.department)
    && (!filters.month || String(row.evaluatedAt).slice(0, 7) === filters.month)
    && (!filters.startDate || String(row.evaluatedAt).slice(0, 10) >= filters.startDate)
    && (!filters.endDate || String(row.evaluatedAt).slice(0, 10) <= filters.endDate)
    && (!filters.status || (filters.status === 'within_limit'
      ? row.withinFundingLimit
      : filters.status === 'over_limit' ? !row.withinFundingLimit : true))
    && (!filters.search || `${row.budgetReference} ${row.budgetTitle} ${row.evaluatedByName}`.toLowerCase().includes(filters.search.toLowerCase()))
  ));
  const selectedFinancialYear = data.financialYears.find((financialYear) => String(financialYear.id) === filters.financialYearId);
  const matchingBudgetFinancialYears = data.financialYears.filter((financialYear) => financialYear.status !== 'closed');
  const selectedBudgetAcademicYear = data.academicYears.find((year) => year.name === budgetForm.academicYear);
  const selectedBudgetAcademicTerm = data.academicTerms.find(
    (term) => term.academicYear === budgetForm.academicYear && term.name === budgetForm.academicTerm,
  );
  const selectedBudgetDateBounds = selectedBudgetAcademicTerm || selectedBudgetAcademicYear;
  const selectedSourceCategory = data.categories.find((category) => String(category.id) === filters.category);
  const selectedAcademicYear = data.academicYears.find((year) => year.name === filters.year);
  const selectedAcademicTerm = data.academicTerms.find((term) => term.academicYear === filters.year && term.name === filters.term);
  const filteredSourceExpenses = data.sourceExpenses.filter((expense) => (
    (!filters.category || (selectedSourceCategory?.sourceModule === 'feeding' && selectedSourceCategory.categoryType !== 'income'))
    && (!filters.year || (
      selectedAcademicYear
      && String(expense.occurredAt).slice(0, 10) >= String(selectedAcademicYear.startDate).slice(0, 10)
      && String(expense.occurredAt).slice(0, 10) <= String(selectedAcademicYear.endDate).slice(0, 10)
    ))
    && (!filters.term || (
      selectedAcademicTerm
      && String(expense.occurredAt).slice(0, 10) >= String(selectedAcademicTerm.startDate).slice(0, 10)
      && String(expense.occurredAt).slice(0, 10) <= String(selectedAcademicTerm.endDate).slice(0, 10)
    ))
    && (!filters.department || expense.linkedDepartment === filters.department)
    && (!filters.month || String(expense.occurredAt).slice(0, 7) === filters.month)
    && (!filters.startDate || String(expense.occurredAt).slice(0, 10) >= filters.startDate)
    && (!filters.endDate || String(expense.occurredAt).slice(0, 10) <= filters.endDate)
    && (!selectedFinancialYear || (
      String(expense.occurredAt).slice(0, 10) >= String(selectedFinancialYear.startDate).slice(0, 10)
      && String(expense.occurredAt).slice(0, 10) <= String(selectedFinancialYear.endDate).slice(0, 10)
    ))
  ));
  const filteredFinanceExpenses = data.financeExpenses.filter((expense) => (
    (!filters.year || (
      selectedAcademicYear
      && String(expense.occurredAt).slice(0, 10) >= String(selectedAcademicYear.startDate).slice(0, 10)
      && String(expense.occurredAt).slice(0, 10) <= String(selectedAcademicYear.endDate).slice(0, 10)
    ))
    && (!filters.term || (
      selectedAcademicTerm
      && String(expense.occurredAt).slice(0, 10) >= String(selectedAcademicTerm.startDate).slice(0, 10)
      && String(expense.occurredAt).slice(0, 10) <= String(selectedAcademicTerm.endDate).slice(0, 10)
    ))
    && (!filters.department || expense.linkedDepartment === filters.department)
    && (!filters.month || String(expense.occurredAt).slice(0, 7) === filters.month)
    && (!filters.startDate || String(expense.occurredAt).slice(0, 10) >= filters.startDate)
    && (!filters.endDate || String(expense.occurredAt).slice(0, 10) <= filters.endDate)
    && (!selectedFinancialYear || (
      String(expense.occurredAt).slice(0, 10) >= String(selectedFinancialYear.startDate).slice(0, 10)
      && String(expense.occurredAt).slice(0, 10) <= String(selectedFinancialYear.endDate).slice(0, 10)
    ))
  ));
  const feedingBudgets = data.budgets.filter((budget) => (
    budget.status === 'active'
    && data.categories.some((category) => Number(category.id) === Number(budget.financeCategoryId)
      && category.sourceModule === 'feeding' && category.categoryType !== 'income')
  ));
  const expenseBudgets = data.budgets.filter((budget) => (
    budget.status === 'active'
    && data.categories.some((category) => Number(category.id) === Number(budget.financeCategoryId)
      && category.categoryType !== 'income')
  ));
  const filteredIncomeTransactions = data.incomeTransactions.filter((row) => (
    (!filters.year || row.academicYear === filters.year)
    && (!selectedFinancialYear || (
      String(row.occurredAt).slice(0, 10) >= String(selectedFinancialYear.startDate).slice(0, 10)
      && String(row.occurredAt).slice(0, 10) <= String(selectedFinancialYear.endDate).slice(0, 10)
    ))
    && (!filters.month || String(row.occurredAt).slice(0, 7) === filters.month)
    && (!filters.startDate || String(row.occurredAt).slice(0, 10) >= filters.startDate)
    && (!filters.endDate || String(row.occurredAt).slice(0, 10) <= filters.endDate)
  ));
  const refundableFeePayments = data.incomeTransactions.filter((row) => (
    row.sourceModule === 'school_fees'
    && row.transactionType === 'source_payment'
    && Number(row.amount || 0) > Number(row.refundedAmount || 0)
  ));
  const selectedRefundPayment = refundableFeePayments.find(
    (payment) => String(payment.transactionId) === refundForm.feePaymentId,
  );
  const selectedRefundBalance = selectedRefundPayment
    ? Math.max(0, Number(selectedRefundPayment.amount) - Number(selectedRefundPayment.refundedAmount || 0))
    : 0;
  const visibleBudgets = filteredBudgets.slice((budgetPage - 1) * 10, budgetPage * 10);
  const visibleExpenses = filteredExpenses.slice((expensePage - 1) * 10, expensePage * 10);
  const visiblePayments = activeItem === 'Reversed Payments'
    ? payments.filter((payment) => payment.reversedAt)
    : payments;
  const visibleRevisions = activeItem === 'Budget Revision Approvals'
    ? revisions.filter((revision) => revision.status.startsWith('pending_'))
    : revisions;
  const visibleAudit = activeItem === 'Approval History'
    ? audit.filter((event) => /approv|reject/i.test(event.action))
    : audit;
  const reportCategories = data.reports.categories || [];
  const reportStatusRows = Object.entries(data.reports.statusCounts || {}).map(([status, count]) => ({
    status, amount: count,
  }));
  const reportMonthlyRows = useMemo(() => {
    const months = new Map((data.reports.monthly || []).map((row) => [row.month, {
      ...row, approvedBudget: 0,
    }]));
    for (const budget of data.reports.budgets || []) {
      if (budget.status !== 'active') continue;
      const start = new Date(`${String(budget.startDate).slice(0, 10)}T00:00:00Z`);
      const end = new Date(`${String(budget.endDate).slice(0, 10)}T00:00:00Z`);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;
      const first = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
      const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
      const count = (last.getUTCFullYear() - first.getUTCFullYear()) * 12 + last.getUTCMonth() - first.getUTCMonth() + 1;
      if (count <= 0) continue;
      const monthlyAllocation = Number(budget.approvedAmount || 0) / count;
      for (let cursor = first; cursor <= last; cursor.setUTCMonth(cursor.getUTCMonth() + 1)) {
        const month = cursor.toISOString().slice(0, 7);
        if ((filters.startDate && month < filters.startDate.slice(0, 7)) || (filters.endDate && month > filters.endDate.slice(0, 7))) continue;
        const row = months.get(month) || { month, actualExpenses: '0', actualIncome: '0', approvedBudget: 0 };
        row.approvedBudget += monthlyAllocation;
        months.set(month, row);
      }
    }
    return [...months.values()].sort((left, right) => left.month.localeCompare(right.month));
  }, [data.reports.budgets, data.reports.monthly, filters.endDate, filters.startDate]);

  return <div className="space-y-5 px-3 pb-8 sm:px-5">
    <header className="inoni-page-heading relative overflow-hidden rounded-3xl p-5 text-white sm:p-8">
      <div className="pointer-events-none absolute -right-12 -top-16 h-60 w-60 rounded-full border-[36px] border-white/5" />
      <div className="pointer-events-none absolute -bottom-28 right-1/3 h-52 w-52 rounded-full border-[26px] border-white/[0.04]" />
      <div className="relative flex flex-col justify-between gap-5 md:flex-row md:items-end">
        <div><button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-2 text-xs font-semibold text-cyan-100 hover:text-white"><ArrowLeft size={15} />Back to finance</button>
          <p className="inoni-page-heading-eyebrow">School financial management</p>
          <h1 className="inoni-page-heading-title font-display">Budget Management</h1>
          <p className="inoni-page-heading-description max-w-2xl">Plan, evaluate, approve and monitor budgets against collected income and recorded expenses.</p>
          <div className="mt-4 flex flex-wrap gap-2" aria-label="Selected budget period">
            <span className="rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-white/95">
              Academic year: {selectedAcademicYear?.name || 'All years'}{selectedAcademicTerm ? ` · ${selectedAcademicTerm.name}` : ''}
            </span>
            <span className="rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-white/95">
              Financial year: {selectedFinancialYear?.name || 'All years'}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => { setLoading(true); void load(activeView === 'audit'); }} className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/5 px-4 py-3 text-xs font-bold transition hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-cyan-900"><RefreshCw size={15} className={loading ? 'animate-spin' : ''} />Refresh</button>
          <button type="button" onClick={exportCsv} className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-3 text-xs font-bold text-cyan-950 shadow-sm transition hover:bg-cyan-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-cyan-900"><FileText size={15} />Export budgets CSV</button>
        </div>
      </div>
    </header>

    <div className="space-y-5">
      <main className="min-w-0 space-y-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-700">{activeItem}</p><h2 className="mt-1 font-display text-2xl font-bold text-slate-800">{activeView === 'dashboard' ? 'Financial Overview' : activeView === 'create-budget' ? 'Create Budget' : activeView === 'create-expense' ? 'Create Expense' : activeItem}</h2></div>
          <div className="flex flex-wrap gap-2">
            {canManage && <button type="button" onClick={() => selectItem('Create Budget', 'create-budget')} className="inline-flex items-center gap-2 rounded-xl bg-[#147c8f] px-4 py-3 text-xs font-bold text-white hover:bg-[#106c7d]"><Plus size={15} />Create Budget</button>}
            {canManage && <button type="button" onClick={() => selectItem('Create Expense', 'create-expense')} className="inline-flex items-center gap-2 rounded-xl border border-cyan-200 bg-white px-4 py-3 text-xs font-bold text-cyan-900 hover:bg-cyan-50"><Plus size={15} />Create Expense</button>}
          </div>
        </div>

        {['dashboard', 'budgets', 'expenses', 'income', 'reports', 'evaluations'].includes(activeView) && <div className="grid gap-2 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-[0_3px_18px_rgba(15,23,42,0.035)] sm:grid-cols-2 xl:grid-cols-4">
          <label className="relative"><Search size={15} className="absolute left-3 top-3.5 text-slate-400" /><input value={filters.search} onChange={(event) => { setBudgetPage(1); setExpensePage(1); setFilters((current) => ({ ...current, search: event.target.value })); }} placeholder="Search reference or title" className={`${inputClass} pl-9`} /></label>
          <select value={filters.year} onChange={(event) => { setBudgetPage(1); setExpensePage(1); setFilters((current) => ({ ...current, year: event.target.value, term: '' })); }} className={inputClass}><option value="">All academic years</option>{data.academicYears.map((year) => <option key={year.id} value={year.name}>{year.name}</option>)}</select>
          <select value={filters.financialYearId} onChange={(event) => { setBudgetPage(1); setExpensePage(1); setFilters((current) => ({ ...current, financialYearId: event.target.value })); }} className={inputClass}><option value="">All financial years</option>{(data.financialYears || []).map((financialYear) => <option key={financialYear.id} value={financialYear.id}>{financialYear.name}</option>)}</select>
          <select value={filters.term} onChange={(event) => { setBudgetPage(1); setExpensePage(1); setFilters((current) => ({ ...current, term: event.target.value })); }} disabled={!filters.year} className={inputClass}><option value="">All terms</option>{data.academicTerms.filter((term) => term.academicYear === filters.year).map((term) => <option key={term.id} value={term.name}>{term.name}</option>)}</select>
          <select value={filters.category} onChange={(event) => { setBudgetPage(1); setExpensePage(1); setFilters((current) => ({ ...current, category: event.target.value })); }} className={inputClass}><option value="">All finance categories</option>{data.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
          <select value={filters.status} onChange={(event) => { setBudgetPage(1); setExpensePage(1); setFilters((current) => ({ ...current, status: event.target.value })); }} className={inputClass}><option value="">All statuses</option>{(activeView === 'expenses' ? ['pending', 'approved', 'rejected', 'cancelled', 'partial', 'paid', 'unpaid'] : activeView === 'evaluations' ? ['within_limit', 'over_limit'] : ['draft', 'evaluation_required', 'pending_accountant', 'pending_administrator', 'pending_director', 'active', 'rejected']).map((status) => <option key={status} value={status}>{formatStatus(status)}</option>)}</select>
          <select value={filters.department} onChange={(event) => { setBudgetPage(1); setExpensePage(1); setFilters((current) => ({ ...current, department: event.target.value })); }} className={inputClass}><option value="">All departments</option>{[...new Set(data.budgets.map((budget) => budget.department).filter(Boolean))].map((department) => <option key={department}>{department}</option>)}</select>
          <label className="text-[10px] font-bold text-slate-500">Month<input type="month" value={filters.month} onChange={(event) => { setBudgetPage(1); setExpensePage(1); setFilters((current) => ({ ...current, month: event.target.value })); }} className={`${inputClass} mt-1`} /></label>
          <label className="text-[10px] font-bold text-slate-500">Period starts<input type="date" value={filters.startDate} onChange={(event) => { setBudgetPage(1); setExpensePage(1); setFilters((current) => ({ ...current, startDate: event.target.value })); }} className={`${inputClass} mt-1`} /></label>
          <label className="text-[10px] font-bold text-slate-500">Period ends<input type="date" value={filters.endDate} onChange={(event) => { setBudgetPage(1); setExpensePage(1); setFilters((current) => ({ ...current, endDate: event.target.value })); }} className={`${inputClass} mt-1`} /></label>
          {Object.values(filters).some(Boolean) && <div className="flex justify-end sm:col-span-2 xl:col-span-4">
            <button type="button" onClick={() => { setBudgetPage(1); setExpensePage(1); setFilters({ year: '', financialYearId: '', term: '', category: '', department: '', status: '', search: '', month: '', startDate: '', endDate: '' }); }} className="rounded-lg px-3 py-2 text-xs font-bold text-cyan-800 transition hover:bg-cyan-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 focus-visible:ring-offset-1">Clear all filters</button>
          </div>}
        </div>}

        {activeView === 'dashboard' && <section className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
            <Metric label="Total planned budget" value={money(summary.plannedBudget)} icon={WalletCards} tone="blue" onClick={() => selectItem('All Budgets', 'budgets')} />
            <Metric label="Total approved budget" value={money(summary.approvedBudget)} icon={ShieldCheck} tone="green" onClick={() => { setFilters((current) => ({ ...current, status: 'active' })); selectItem('Approved Budgets', 'budgets:active'); }} />
            <Metric label="Paid expenses" value={money(summary.paidExpenses)} icon={TrendingDown} tone="amber" onClick={() => selectItem('Paid Expenses', 'expenses:paid')} />
            <Metric label="Outstanding approved expenses" value={money(summary.outstandingApprovedExpenses)} icon={AlertTriangle} tone="rose" onClick={() => selectItem('Unpaid Approved Expenses', 'expenses:approved')} />
            <Metric label="Outstanding commitments" value={money(summary.committedAmount)} icon={ClipboardCheck} tone="teal" onClick={() => selectItem('Budget Commitments', 'budgets')} />
            <Metric label="Available budget funds" value={money(summary.availableBudget)} icon={Landmark} tone="green" onClick={() => selectItem('Available Budget', 'dashboard')} />
            <Metric label="Income received" value={money(summary.incomeReceived)} icon={TrendingUp} tone="blue" onClick={() => selectItem('Income Overview', 'income')} />
            <Metric label="Outstanding income" value={money(summary.outstandingIncome)} icon={AlertTriangle} tone="amber" onClick={() => selectItem('Outstanding Income', 'income:outstanding')} />
            <Metric label="Remaining approved budget" value={money(summary.remainingBudget)} icon={CircleDollarSign} tone="teal" onClick={() => selectItem('Remaining Balance', 'dashboard')} />
            <Metric label="Pending budget approvals" value={summary.pendingBudgetApprovals || 0} icon={ClipboardCheck} tone="amber" onClick={() => selectItem('Pending Budget Approvals', 'approvals:budgets')} />
            <Metric label="Pending expense approvals" value={summary.pendingExpenseApprovals || 0} icon={FileText} tone="amber" onClick={() => selectItem('Pending Expense Approvals', 'approvals:expenses')} />
            <Metric label="Budget overruns" value={summary.budgetOverruns || 0} icon={AlertTriangle} tone="rose" onClick={() => selectItem('Budget Overruns', 'budgets:overrun')} />
          </div>
          <div className="grid gap-4">
            <PieChart title="Approved budget allocation by finance category" rows={reportCategories.map((row) => ({ category: row.category, amount: row.approvedBudget }))} valueKey="amount" onSelect={(row) => { const category = data.categories.find((item) => item.name === row.category); if (category) { setFilters((current) => ({ ...current, category: String(category.id) })); selectItem('All Budgets', 'budgets'); } }} />
            <PieChart title="Actual paid expenses by finance category" rows={reportCategories.map((row) => ({ category: row.category, amount: row.actualPaid }))} valueKey="amount" onSelect={(row) => { const category = data.categories.find((item) => item.name === row.category); if (category) { setFilters((current) => ({ ...current, category: String(category.id) })); selectItem('Expense Overview', 'expenses'); } }} />
            <PieChart title="Budget status distribution" rows={reportStatusRows} valueKey="amount" countValues onSelect={(row) => selectItem(formatStatus(row.status), `budgets:${row.status}`)} />
            <MonthlyBars rows={reportMonthlyRows} />
          </div>
          <CategoryPerformanceBars rows={reportCategories} />
          <IncomeExpenseBars rows={reportMonthlyRows} />
          <Panel title="Actual income received by source">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{data.income.map((row) => <div key={row.categoryId} className="rounded-xl bg-slate-50 p-3"><p className="text-xs font-semibold text-slate-500">{row.category}</p><p className="mt-1 font-black text-slate-800">{money(row.received)}</p><p className="mt-1 text-[10px] text-amber-700">Outstanding: {money(row.outstanding)}</p></div>)}</div>
            {!data.income.length && <p className="text-sm text-slate-500">No income-source transactions were found.</p>}
          </Panel>
          <Panel title="In-app financial notifications">
            <div className="space-y-2">{notifications.slice(0, 5).map((notification) => {
              const canRetry = notification.emailStatus === 'failed' || notification.whatsappStatus === 'failed';
              return <div key={notification.id} className="rounded-xl border border-slate-100 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2"><span><b>{notification.reference}</b> · {notification.message}</span><span className="text-slate-500">{String(notification.createdAt).slice(0, 16)}</span></div>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-slate-600">
                  <span>In-app: {formatStatus(notification.status)}</span>
                  <span>Email: {formatStatus(notification.emailStatus || 'not_configured')} · {notification.emailAttempts || 0} attempts</span>
                  <span>WhatsApp: {formatStatus(notification.whatsappStatus || 'not_configured')} · {notification.whatsappAttempts || 0} attempts</span>
                </div>
                {(notification.emailFailureReason || notification.whatsappFailureReason) && <p className="mt-1 text-[10px] text-rose-700">{notification.emailFailureReason || notification.whatsappFailureReason}</p>}
                {canRetry && <button type="button" disabled={busy} onClick={() => retryNotification(notification)} className="mt-2 rounded-lg border border-amber-300 px-3 py-1.5 font-bold text-amber-800 disabled:opacity-50">Retry failed delivery</button>}
              </div>;
            })}</div>
            {!notifications.length && <p className="text-sm text-slate-500">No in-app financial notifications are queued for this account.</p>}
            <p className="mt-3 text-[10px] text-slate-500">External delivery is shown as sent only after the configured provider confirms it. Failed channels can be retried independently.</p>
          </Panel>
        </section>}

        {activeView === 'create-budget' && <Panel title={`${editingBudgetId ? 'Edit draft budget' : 'New budget'} · Draft → Evaluation → Approval`}>
          <form onSubmit={createBudget} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <label className="text-xs font-bold text-slate-600">Budget title<input required maxLength="160" value={budgetForm.title} onChange={(event) => setBudgetForm({ ...budgetForm, title: event.target.value })} className={`${inputClass} mt-1`} /></label>
            <label className="text-xs font-bold text-slate-600">Finance category<select required value={budgetForm.financeCategoryId} onChange={(event) => setBudgetForm({ ...budgetForm, financeCategoryId: event.target.value })} className={`${inputClass} mt-1`}><option value="">Choose category</option>{data.categories.filter((category) => category.categoryType !== 'income').map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
            <label className="text-xs font-bold text-slate-600">Funding source<select required value={budgetForm.fundingSource} onChange={(event) => setBudgetForm({ ...budgetForm, fundingSource: event.target.value })} className={`${inputClass} mt-1`}><option value="">Choose collected-income source</option>{data.categories.filter((category) => category.categoryType === 'income' || category.categoryType === 'mixed').map((category) => <option key={category.id}>{category.name}</option>)}</select></label>
            <label className="text-xs font-bold text-slate-600">Department<input maxLength="120" value={budgetForm.department} onChange={(event) => setBudgetForm({ ...budgetForm, department: event.target.value })} className={`${inputClass} mt-1`} /></label>
            <label className="text-xs font-bold text-slate-600">Academic year<select required value={budgetForm.academicYear} onChange={(event) => updateAcademicYear(event.target.value)} className={`${inputClass} mt-1`}><option value="">Choose academic year</option>{(data.academicYears || []).map((year) => <option key={year.id} value={year.name}>{year.name} · {String(year.startDate).slice(0, 10)} to {String(year.endDate).slice(0, 10)}</option>)}</select></label>
            <label className="text-xs font-bold text-slate-600">Financial year<select required value={budgetForm.financialYearId} onChange={(event) => updateBudgetFinancialYear(event.target.value)} className={`${inputClass} mt-1`}><option value="">{matchingBudgetFinancialYears.length ? 'Choose financial year' : 'No open financial year available'}</option>{matchingBudgetFinancialYears.map((financialYear) => <option key={financialYear.id} value={financialYear.id}>{financialYear.name} · {String(financialYear.startDate).slice(0, 10)} to {String(financialYear.endDate).slice(0, 10)} · {formatStatus(financialYear.status)}</option>)}</select>
              {!matchingBudgetFinancialYears.length && <span role="status" className="mt-1 block text-[11px] font-medium text-amber-700">Create an open financial year under Settings before saving a budget.</span>}
            </label>
            <label className="text-xs font-bold text-slate-600">Academic term<select value={budgetForm.academicTerm} onChange={(event) => updateAcademicTerm(event.target.value)} className={`${inputClass} mt-1`}><option value="">Whole academic year / no term</option>{(data.academicTerms || []).filter((term) => term.academicYear === budgetForm.academicYear).map((term) => <option key={term.id} value={term.name}>{term.name} · {String(term.startDate).slice(0, 10)} to {String(term.endDate).slice(0, 10)}</option>)}</select></label>
            <label className="text-xs font-bold text-slate-600">Duration<select value={budgetForm.duration} onChange={(event) => updateBudgetDuration(event.target.value)} className={`${inputClass} mt-1`}>{[['annual', 'Annual'], ['term', 'Term'], ['quarterly', 'Quarterly'], ['monthly', 'Monthly'], ['custom', 'Custom Period']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <label className="text-xs font-bold text-slate-600">Start date<input required type="date" min={selectedBudgetDateBounds?.startDate?.slice(0, 10)} max={selectedBudgetDateBounds?.endDate?.slice(0, 10)} value={budgetForm.startDate} onChange={(event) => setBudgetForm((current) => constrainBudgetPeriod({ ...current, startDate: event.target.value }))} className={`${inputClass} mt-1`} /></label>
            <label className="text-xs font-bold text-slate-600">End date<input required type="date" min={budgetForm.startDate} max={selectedBudgetDateBounds?.endDate?.slice(0, 10)} value={budgetForm.endDate} onChange={(event) => setBudgetForm((current) => constrainBudgetPeriod({ ...current, endDate: event.target.value }))} className={`${inputClass} mt-1`} /></label>
            <label className="text-xs font-bold text-slate-600">Planned amount (RWF)<input required type="number" min="0.01" step="0.01" value={budgetForm.plannedAmount} onChange={(event) => setBudgetForm({ ...budgetForm, plannedAmount: event.target.value })} className={`${inputClass} mt-1`} /></label>
            <label className="text-xs font-bold text-slate-600 sm:col-span-2 xl:col-span-3">Purpose and description<textarea maxLength="10000" rows="3" value={budgetForm.description} onChange={(event) => setBudgetForm({ ...budgetForm, description: event.target.value })} className={`${inputClass} mt-1`} /></label>
            {!matchingBudgetFinancialYears.length && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 sm:col-span-2 xl:col-span-3">Create an open financial year under Settings before adding budgets. Financial and academic periods are stored independently.</p>}
            <div className="sm:col-span-2 xl:col-span-3"><button type="submit" disabled={busy || !canManage || !data.financialYears?.some((financialYear) => financialYear.status !== 'closed')} className="rounded-xl bg-[#147c8f] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Saving…' : editingBudgetId ? 'Save Draft Changes' : 'Save Draft'}</button></div>
          </form>
          {budgetPreviewLoading && <p role="status" className="mt-4 rounded-xl border border-cyan-200 bg-cyan-50 p-3 text-xs text-cyan-900">Calculating live funding preview…</p>}
          {budgetPreviewError && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{budgetPreviewError}</p>}
          {budgetPreview && <div role="status" aria-live="polite" className={`mt-5 rounded-2xl border p-4 ${budgetPreview.withinLimit ? budgetPreview.warningRequired ? 'border-amber-300 bg-amber-50' : 'border-emerald-200 bg-emerald-50' : 'border-rose-300 bg-rose-50'}`}>
            <h3 className="font-bold text-slate-800">Live funding preview · not yet saved</h3>
            <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2 xl:grid-cols-4">
              {[
                ['Expected income (not yet collected)', budgetPreview.expectedIncome],
                ['Actual income received', budgetPreview.actualIncome],
                ['Outstanding income', budgetPreview.outstandingIncome],
                ['Existing approved budget', budgetPreview.existingApprovedBudget],
                ['Existing allocations', budgetPreview.existingAllocations],
                ['Available funding', budgetPreview.availableFunding],
                ['Existing commitments', budgetPreview.commitments],
                ['Actual expenses paid', budgetPreview.paidExpenses],
                ['Outstanding approved expenses', budgetPreview.unpaidExpenses],
                ['Proposed new budget', budgetPreview.proposedAmount],
                ['Available funding after allocation', budgetPreview.availableAfter],
                ['Contingency reserve target', budgetPreview.contingencyTarget],
                ['Remaining contingency', budgetPreview.contingencyRemaining],
                ['Contingency reserve gap', budgetPreview.contingencyGap],
                ['Potential shortfall', budgetPreview.shortfall],
                ['Funding allocated', `${budgetPreview.allocationPercent}%`, true],
              ].map(([label, value, isPercent]) => <div key={label} className="rounded-xl bg-white/80 p-3"><p className="text-slate-500">{label}</p><p className="mt-1 font-bold text-slate-800">{isPercent ? value : money(value)}</p></div>)}
            </div>
            <div className="mt-3 rounded-xl bg-white/80 p-3 text-xs">
              <p className="font-bold text-slate-700">Previous-period performance</p>
              {budgetPreview.previousPerformance
                ? <p className="mt-1 text-slate-600">{budgetPreview.previousPerformance.period} ({budgetPreview.previousPerformance.startDate} – {budgetPreview.previousPerformance.endDate}): income received {money(budgetPreview.previousPerformance.actualIncome)} · expenses paid {money(budgetPreview.previousPerformance.actualExpenses)}.</p>
                : <p className="mt-1 text-slate-600">No earlier academic term is available for comparison.</p>}
            </div>
            <p className="mt-3 text-xs text-slate-600">This estimate updates as you edit the form. Save the draft, then run the official evaluation before submitting it for approval.</p>
            {budgetPreview.warningRequired && <p className="mt-2 text-xs font-bold text-amber-900">Warning: the proposed allocation exceeds the {budgetPreview.thresholdPercent}% contingency threshold.</p>}
            {!budgetPreview.withinLimit && <p className="mt-2 text-xs font-bold text-rose-800">The proposed amount exceeds eligible available funding.</p>}
          </div>}
          {evaluation && <div className={`mt-5 rounded-2xl border p-4 ${evaluation.withinLimit ? evaluation.warningRequired ? 'border-amber-300 bg-amber-50' : 'border-emerald-200 bg-emerald-50' : 'border-rose-300 bg-rose-50'}`}>
            <h3 className="font-bold text-slate-800">Funding evaluation</h3>
            <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2 xl:grid-cols-4">
              {[
                ['Expected income (not yet collected)', evaluation.expectedIncome],
                ['Collected income', evaluation.actualIncome],
                ['Outstanding income', evaluation.outstandingIncome],
                ['Existing allocations', evaluation.existingAllocations],
                ['Available funding', evaluation.availableFunding],
                ['Proposed budget', evaluation.proposedAmount],
                ['Funding after allocation', evaluation.availableAfter],
                ['Approved expense commitments', evaluation.commitments],
                ['Paid expenses', evaluation.paidExpenses],
                ['Unpaid approved expenses', evaluation.unpaidExpenses],
                ['Contingency reserve target', evaluation.contingencyTarget],
                ['Remaining contingency', evaluation.contingencyRemaining],
                ['Contingency reserve gap', evaluation.contingencyGap],
                ['Shortfall', evaluation.shortfall],
                ['Allocated', `${evaluation.allocationPercent}%`, true],
                ['Contingency threshold', `${evaluation.thresholdPercent}%`, true],
              ].map(([label, value, isPercent]) => <div key={label} className="rounded-xl bg-white/80 p-3"><p className="text-slate-500">{label}</p><p className="mt-1 font-bold text-slate-800">{isPercent ? value : money(value)}</p></div>)}
            </div>
            {evaluation.warningRequired && <label className="mt-4 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-100 p-3 text-xs font-semibold text-amber-900"><input type="checkbox" checked={confirmedContingency} onChange={(event) => setConfirmedContingency(event.target.checked)} className="mt-0.5" />I reviewed the contingency warning and considered unexpected expenses. Proposed allocation is more than {evaluation.thresholdPercent}% of eligible funding.</label>}
            {!evaluation.withinLimit && <p className="mt-3 text-sm font-bold text-rose-800">Submission is blocked. Revise the planned amount or add eligible collected funding.</p>}
            <button type="button" disabled={busy || !evaluation.withinLimit || (evaluation.warningRequired && !confirmedContingency)} onClick={() => void submitBudget()} className="mt-4 rounded-xl bg-cyan-800 px-4 py-3 text-xs font-bold text-white disabled:opacity-50">Submit for accountant and admin approval</button>
          </div>}
        </Panel>}

        {activeView === 'create-expense' && <Panel title="Submit expense against an active budget">
          <form onSubmit={createExpense} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <label className="text-xs font-bold text-slate-600 sm:col-span-2 xl:col-span-3">Approved active budget<select required value={expenseForm.budgetId} onChange={(event) => setExpenseForm({ ...expenseForm, budgetId: event.target.value })} className={`${inputClass} mt-1`}><option value="">Choose active budget</option>{data.budgets.filter((budget) => budget.status === 'active').map((budget) => <option key={budget.id} value={budget.id}>{budget.reference} · {budget.title} · {budget.financeCategory}</option>)}</select></label>
            {selectedBudget && <div className="rounded-xl bg-cyan-50 p-3 text-xs text-cyan-950 sm:col-span-2 xl:col-span-3"><b>{selectedBudget.reference} · {selectedBudget.financeCategory}</b><p className="mt-1">Approved {money(selectedBudget.approvedAmount)} · committed {money(selectedBudget.commitments)} · paid {money(selectedBudget.paidExpenses)} · available {money(Math.max(0, selectedBudgetRemaining))} · {selectedBudget.academicYear} {selectedBudget.academicTerm || ''}</p>{expenseForm.requestedAmount && <p className={`mt-1 font-bold ${expenseBalanceAfter < 0 ? 'text-rose-700' : 'text-emerald-800'}`}>Balance after this request: {money(expenseBalanceAfter)}{expenseBalanceAfter < 0 ? ' — request exceeds available budget' : ''}</p>}</div>}
            <label className="text-xs font-bold text-slate-600">Expense title<input required maxLength="160" value={expenseForm.title} onChange={(event) => setExpenseForm({ ...expenseForm, title: event.target.value })} className={`${inputClass} mt-1`} /></label>
            <label className="text-xs font-bold text-slate-600">Supplier or beneficiary<input maxLength="160" value={expenseForm.supplierOrBeneficiary} onChange={(event) => setExpenseForm({ ...expenseForm, supplierOrBeneficiary: event.target.value })} className={`${inputClass} mt-1`} /></label>
            <label className="text-xs font-bold text-slate-600">Quantity (optional)<input type="number" min="0.001" step="0.001" value={expenseForm.quantity} onChange={(event) => updateExpenseQuantityOrCost('quantity', event.target.value)} className={`${inputClass} mt-1`} /></label>
            <label className="text-xs font-bold text-slate-600">Unit cost (RWF, optional)<input type="number" min="0.01" step="0.01" value={expenseForm.unitCost} onChange={(event) => updateExpenseQuantityOrCost('unitCost', event.target.value)} className={`${inputClass} mt-1`} /></label>
            <label className="text-xs font-bold text-slate-600">Requested amount (RWF)<input required type="number" min="0.01" step="0.01" value={expenseForm.requestedAmount} onChange={(event) => setExpenseForm({ ...expenseForm, requestedAmount: event.target.value })} className={`${inputClass} mt-1`} /></label>
            <label className="text-xs font-bold text-slate-600">Expense date<input required type="date" min={selectedBudget?.startDate?.slice(0, 10)} max={selectedBudget?.endDate?.slice(0, 10)} value={expenseForm.expenseDate} onChange={(event) => setExpenseForm({ ...expenseForm, expenseDate: event.target.value })} className={`${inputClass} mt-1`} /></label>
            <label className="text-xs font-bold text-slate-600 sm:col-span-2 xl:col-span-3">Description<textarea rows="3" value={expenseForm.description} onChange={(event) => setExpenseForm({ ...expenseForm, description: event.target.value })} className={`${inputClass} mt-1`} /></label>
            <button disabled={busy || !canManage} className="rounded-xl bg-[#147c8f] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Submitting…' : 'Submit for administrator approval'}</button>
          </form>
        </Panel>}

        {activeView === 'budgets' && <Panel title="Budgets" action={<span className="text-xs text-slate-500">{filteredBudgets.length} records</span>}>
          <div className="overflow-x-auto"><table className="w-full min-w-[1750px] text-left text-xs">
            <thead className="bg-cyan-50 text-[10px] uppercase tracking-wide text-cyan-950"><tr>{['Reference / title', 'Finance category', 'Academic period', 'Financial year', 'Duration', 'Planned', 'Approved', 'Actual paid', 'Outstanding commitment', 'Remaining', 'Utilization', 'Created by / date', 'Status', 'Actions'].map((heading) => <th key={heading} className="px-3 py-3 font-bold">{heading}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">{visibleBudgets.map((budget) => {
              const committed = Number(budget.commitments || 0);
              const paid = Number(budget.paidExpenses || 0);
              const approved = Number(budget.approvedAmount || 0);
              const utilization = approved > 0 ? paid / approved * 100 : 0;
              return <tr key={budget.id} className="hover:bg-cyan-50/50">
              <td className="px-3 py-3"><b>{budget.reference}</b><div className="mt-1 text-slate-500">{budget.title}</div></td><td className="px-3 py-3">{budget.financeCategory}</td>
              <td className="px-3 py-3">{budget.academicYear}<div className="text-slate-500">{budget.academicTerm || '—'}</div></td><td className="px-3 py-3">{budget.financialYear || 'Not assigned'}</td><td className="px-3 py-3">{formatStatus(budget.duration)}</td>
              <td className="px-3 py-3">{money(budget.plannedAmount)}</td><td className="px-3 py-3">{money(budget.approvedAmount)}</td>
              <td className="px-3 py-3">{money(paid)}</td><td className="px-3 py-3">{money(Math.max(0, committed - paid))}</td>
              <td className="px-3 py-3">{money(Math.max(0, approved - committed))}</td>
              <td className="px-3 py-3"><span className={utilization > 100 ? 'font-bold text-rose-700' : 'font-semibold'}>{utilization.toFixed(1)}%</span></td>
              <td className="px-3 py-3">{budget.creatorName || '—'}<div className="text-slate-500">{String(budget.createdAt || '').slice(0, 10)}</div></td>
              <td className="px-3 py-3"><Status value={budget.status} /></td>
              <td className="px-3 py-3"><div className="flex flex-wrap gap-1">
                <button type="button" aria-label={`View ${budget.reference}`} title="View details" onClick={() => void openDetail('budget', budget.id)} className="rounded-lg border border-slate-200 p-2 text-slate-700"><Eye size={14} /></button>
                <button type="button" aria-label={`Print ${budget.reference}`} title="Print document" onClick={() => void openOfficialDocument('budget', budget.id)} className="rounded-lg border border-slate-200 p-2 text-slate-700"><Printer size={14} /></button>
                <button type="button" aria-label={`Download PDF ${budget.reference}`} title="Download official PDF" onClick={() => void downloadOfficialPdf('budget', budget.id)} className="rounded-lg border border-slate-200 p-2 text-slate-700"><Download size={14} /></button>
                {canManage && <button type="button" aria-label={`Share PDF ${budget.reference}`} title="Share official PDF" onClick={() => void shareOfficialPdf('budget', budget.id)} className="rounded-lg border border-slate-200 p-2 text-slate-700"><Share2 size={14} /></button>}
                {['draft', 'evaluation_required', 'rejected'].includes(budget.status) && (Number(budget.createdBy) === Number(user?.sub || user?.id) || ['admin', 'school_admin'].includes(user?.role)) && <button type="button" aria-label={`Edit ${budget.reference}`} title={budget.status === 'rejected' ? 'Edit rejected budget' : 'Edit draft'} onClick={() => editDraftBudget(budget)} className="rounded-lg border border-slate-200 p-2 text-slate-700"><Pencil size={14} /></button>}
                {budget.status === 'active' && canManage && <button type="button" aria-label={`Request revision for ${budget.reference}`} title="Request controlled revision" onClick={() => startRevision(budget)} className="rounded-lg border border-amber-200 p-2 text-amber-800"><Pencil size={14} /></button>}
                {['draft', 'evaluation_required'].includes(budget.status) && canManage && <button type="button" disabled={busy} onClick={() => void evaluateBudget(budget.id)} className="rounded-lg border border-cyan-200 px-2 py-1 font-bold text-cyan-800 disabled:cursor-wait disabled:opacity-50">{busy ? 'Evaluating…' : 'Evaluate'}</button>}
                {budget.status === 'pending_accountant' && user?.role === 'accountant' && <button type="button" onClick={() => void approveBudget(budget, 'approved')} className="rounded-lg bg-emerald-700 px-2 py-1 font-bold text-white">Approve</button>}
                {budget.status === 'pending_administrator' && APPROVER_ROLE[user?.role] === 'school_admin' && <button type="button" onClick={() => void approveBudget(budget, 'approved')} className="rounded-lg bg-emerald-700 px-2 py-1 font-bold text-white">Approve</button>}
                {budget.status === 'pending_director' && user?.role === 'school_director' && <button type="button" onClick={() => void approveBudget(budget, 'approved')} className="rounded-lg bg-emerald-700 px-2 py-1 font-bold text-white">Approve</button>}
                {budget.status.startsWith('pending_') && accessibleRole && <button type="button" onClick={() => void approveBudget(budget, 'rejected')} className="rounded-lg border border-rose-200 px-2 py-1 font-bold text-rose-700">Reject</button>}
              </div></td>
            </tr>;
            })}</tbody>
          </table></div>
          {!filteredBudgets.length && <p className="py-10 text-center text-sm text-slate-500">No budgets match these filters.</p>}
          <div className="mt-4 flex items-center justify-between text-xs"><span>Page {budgetPage} of {Math.max(1, Math.ceil(filteredBudgets.length / 10))}</span><div className="flex gap-2"><button type="button" disabled={budgetPage <= 1} onClick={() => setBudgetPage((page) => page - 1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">Previous</button><button type="button" disabled={budgetPage >= Math.ceil(filteredBudgets.length / 10)} onClick={() => setBudgetPage((page) => page + 1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">Next</button></div></div>
          {evaluation && evaluationBudgetId && <div role="status" aria-live="polite" className={`mt-4 rounded-xl border p-4 ${evaluation.withinLimit ? evaluation.warningRequired ? 'border-amber-300 bg-amber-50' : 'border-emerald-200 bg-emerald-50' : 'border-rose-300 bg-rose-50'}`}>
            <h3 className="font-bold text-slate-800">Evaluation result · {data.budgets.find((budget) => Number(budget.id) === Number(evaluationBudgetId))?.reference || `Budget #${evaluationBudgetId}`}</h3>
            <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2 xl:grid-cols-4">
              {[
                ['Expected income (not yet collected)', evaluation.expectedIncome],
                ['Collected income', evaluation.actualIncome],
                ['Outstanding income', evaluation.outstandingIncome],
                ['Existing allocations', evaluation.existingAllocations],
                ['Available funding', evaluation.availableFunding],
                ['Proposed budget', evaluation.proposedAmount],
                ['Funding after allocation', evaluation.availableAfter],
                ['Approved expense commitments', evaluation.commitments],
                ['Paid expenses', evaluation.paidExpenses],
                ['Unpaid approved expenses', evaluation.unpaidExpenses],
                ['Contingency reserve target', evaluation.contingencyTarget],
                ['Remaining contingency', evaluation.contingencyRemaining],
                ['Contingency reserve gap', evaluation.contingencyGap],
                ['Shortfall', evaluation.shortfall],
                ['Allocated', `${evaluation.allocationPercent}%`, true],
                ['Contingency threshold', `${evaluation.thresholdPercent}%`, true],
              ].map(([label, value, isPercent]) => <div key={label} className="rounded-lg bg-white/80 p-3"><p className="text-slate-500">{label}</p><p className="mt-1 font-bold text-slate-800">{isPercent ? value : money(value)}</p></div>)}
            </div>
            {evaluation.warningRequired && <label className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-100 p-3 text-xs font-semibold text-amber-900"><input type="checkbox" checked={confirmedContingency} onChange={(event) => setConfirmedContingency(event.target.checked)} className="mt-0.5" />I reviewed the contingency warning and considered unexpected expenses. Proposed allocation is more than {evaluation.thresholdPercent}% of eligible funding.</label>}
            {!evaluation.withinLimit && <p className="mt-3 text-sm font-bold text-rose-800">Submission is blocked. Revise the planned amount or add eligible collected funding.</p>}
            <button type="button" disabled={busy || !evaluation.withinLimit || (evaluation.warningRequired && !confirmedContingency)} onClick={() => void submitBudget()} className="mt-3 rounded-lg bg-cyan-800 px-4 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">Submit for accountant and admin approval</button>
          </div>}
        </Panel>}

        {activeView === 'expenses' && <Panel title="Budget-linked expenses" action={<span className="text-xs text-slate-500">{filteredExpenses.length} records</span>}>
          <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-xs">
            <thead className="bg-cyan-50 text-[10px] uppercase tracking-wide text-cyan-950"><tr>{['Reference', 'Budget', 'Expense', 'Supplier', 'Requested', 'Approved', 'Paid', 'Payable balance', 'Date', 'Approval / payment', 'Actions'].map((heading) => <th key={heading} className="px-3 py-3 font-bold">{heading}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">{visibleExpenses.map((expense) => {
              const approvedAmount = Number(expense.approvedAmount || 0);
              const paidAmount = Number(expense.paidAmount || 0);
              const paymentStatus = paidAmount >= approvedAmount && approvedAmount > 0 ? 'paid' : paidAmount > 0 ? 'partial' : expense.status === 'approved' ? 'unpaid' : 'not_payable';
              return <tr key={expense.id} className="hover:bg-cyan-50/50">
              <td className="px-3 py-3 font-bold">{expense.reference}</td><td className="px-3 py-3">{expense.budgetReference}</td><td className="px-3 py-3">{expense.title}<div className="text-slate-500">{expense.financeCategory}</div></td>
              <td className="px-3 py-3">{expense.supplierOrBeneficiary || '—'}</td><td className="px-3 py-3">{money(expense.requestedAmount)}</td><td className="px-3 py-3">{money(expense.approvedAmount)}</td><td className="px-3 py-3">{money(expense.paidAmount)}</td>
              <td className="px-3 py-3">{money(Math.max(0, approvedAmount - paidAmount))}</td>
              <td className="px-3 py-3">{String(expense.expenseDate || '').slice(0, 10)}</td>
              <td className="px-3 py-3"><Status value={expense.status} /><div className="mt-1"><Status value={paymentStatus} /></div></td>
              <td className="px-3 py-3"><div className="flex flex-wrap gap-1">
                <button type="button" aria-label={`View ${expense.reference}`} title="View details and payment history" onClick={() => void openDetail('expense', expense.id)} className="rounded-lg border border-slate-200 p-2 text-slate-700"><Eye size={14} /></button>
                <button type="button" aria-label={`Print ${expense.reference}`} title="Print document" onClick={() => void openOfficialDocument('expense', expense.id)} className="rounded-lg border border-slate-200 p-2 text-slate-700"><Printer size={14} /></button>
                <button type="button" aria-label={`Download PDF ${expense.reference}`} title="Download official PDF" onClick={() => void downloadOfficialPdf('expense', expense.id)} className="rounded-lg border border-slate-200 p-2 text-slate-700"><Download size={14} /></button>
                {canManage && <button type="button" aria-label={`Share PDF ${expense.reference}`} title="Share official PDF" onClick={() => void shareOfficialPdf('expense', expense.id)} className="rounded-lg border border-slate-200 p-2 text-slate-700"><Share2 size={14} /></button>}
                {expense.status === 'pending' && user?.role === 'school_admin' && <><button type="button" onClick={() => void approveExpense(expense, 'approved')} className="rounded-lg bg-emerald-700 px-2 py-1 font-bold text-white">Approve</button><button type="button" onClick={() => void approveExpense(expense, 'rejected')} className="rounded-lg border border-rose-200 px-2 py-1 font-bold text-rose-700">Reject</button></>}
                {expense.status === 'pending' && (Number(expense.createdBy) === Number(user?.id) || ['admin', 'school_admin'].includes(user?.role)) && <button type="button" onClick={() => void cancelExpense(expense)} className="rounded-lg border border-slate-300 px-2 py-1 font-bold text-slate-700">Cancel</button>}
                {expense.status === 'approved' && canManage && paymentStatus !== 'paid' && <button type="button" onClick={() => { setPaymentForm({ expenseId: String(expense.id), amount: '', paymentReference: '', paymentMethod: 'Bank transfer' }); selectItem('Record Payment', 'payments'); }} className="rounded-lg border border-cyan-200 px-2 py-1 font-bold text-cyan-800">Pay</button>}
              </div></td>
            </tr>;
            })}</tbody>
          </table></div>
          {!filteredExpenses.length && <p className="py-10 text-center text-sm text-slate-500">No expenses match these filters.</p>}
          <div className="mt-4 flex items-center justify-between text-xs"><span>Page {expensePage} of {Math.max(1, Math.ceil(filteredExpenses.length / 10))}</span><div className="flex gap-2"><button type="button" disabled={expensePage <= 1} onClick={() => setExpensePage((page) => page - 1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">Previous</button><button type="button" disabled={expensePage >= Math.ceil(filteredExpenses.length / 10)} onClick={() => setExpensePage((page) => page + 1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">Next</button></div></div>
        </Panel>}

        {activeView === 'income' && <section className="space-y-4">
          {canManage && data.categories.some((category) => !category.sourceModule && ['income', 'mixed'].includes(category.categoryType)) && <Panel title="Record donation, grant or other manual income">
            <form onSubmit={recordIncome} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <label className="text-xs font-bold text-slate-600">Income category<select required value={incomeForm.financeCategoryId} onChange={(event) => setIncomeForm({ ...incomeForm, financeCategoryId: event.target.value })} className={`${inputClass} mt-1`}><option value="">Select category</option>{data.categories.filter((category) => !category.sourceModule && ['income', 'mixed'].includes(category.categoryType)).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
              <label className="text-xs font-bold text-slate-600">Amount (RWF)<input required type="number" min="0.01" step="0.01" value={incomeForm.amount} onChange={(event) => setIncomeForm({ ...incomeForm, amount: event.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className="text-xs font-bold text-slate-600">Reference<input required maxLength="120" value={incomeForm.paymentReference} onChange={(event) => setIncomeForm({ ...incomeForm, paymentReference: event.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className="text-xs font-bold text-slate-600">Received date<input required type="date" value={incomeForm.receivedDate} onChange={(event) => setIncomeForm({ ...incomeForm, receivedDate: event.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className="text-xs font-bold text-slate-600">Source / donor<input maxLength="160" value={incomeForm.sourceName} onChange={(event) => setIncomeForm({ ...incomeForm, sourceName: event.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className="text-xs font-bold text-slate-600 sm:col-span-2">Notes<input maxLength="5000" value={incomeForm.notes} onChange={(event) => setIncomeForm({ ...incomeForm, notes: event.target.value })} className={`${inputClass} mt-1`} /></label>
              <button disabled={busy} className="self-end rounded-xl bg-[#147c8f] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">Record income</button>
            </form>
          </Panel>}
          <Panel title="Collected income from existing school finance ledgers">
          <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-cyan-50 text-xs uppercase text-cyan-950"><tr>{['Finance source', 'Expected / invoiced', 'Net cash received', 'Outstanding invoices', 'Net refunds'].map((heading) => <th key={heading} className="px-4 py-3">{heading}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">{filteredIncome.map((row) => <tr key={row.categoryId}><td className="px-4 py-3 font-semibold">{row.category}</td><td className="px-4 py-3">{money(row.expected || row.invoiced)}</td><td className="px-4 py-3 font-bold">{money(row.received)}</td><td className="px-4 py-3">{money(row.outstanding)}</td><td className="px-4 py-3">{row.refunds == null ? 'Not tracked in source module' : money(row.refunds)}</td></tr>)}</tbody>
          </table></div>
          {!filteredIncome.length && <p className="py-8 text-center text-sm text-slate-500">No collected income for this finance source. Unpaid invoices are not counted as cash received.</p>}
          </Panel>
          {canManage && data.categories.some((category) => category.sourceModule === 'school_fees') && <Panel title="Record a completed school-fee refund">
            <p className="mb-3 text-xs text-amber-800">Use this only after money has actually been returned. The refund is linked to its original fee payment, reduces net cash received, and cannot exceed its remaining unrefunded balance. Refunds cannot be edited or deleted; corrections use an audited reversal.</p>
            <form onSubmit={recordFeeRefund} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <label className="text-xs font-bold text-slate-600 sm:col-span-2">Original fee payment<select required value={refundForm.feePaymentId} onChange={(event) => setRefundForm((current) => ({ ...current, feePaymentId: event.target.value, amount: '' }))} className={`${inputClass} mt-1`}>
                <option value="">Select a refundable payment</option>{refundableFeePayments.map((payment) => <option key={payment.transactionId} value={payment.transactionId}>{payment.reference} · {payment.studentName} · paid {money(payment.amount)} · remaining {money(Number(payment.amount) - Number(payment.refundedAmount || 0))}</option>)}
              </select></label>
              <label className="text-xs font-bold text-slate-600">Refund amount (RWF)<input required type="number" min="0.01" max={selectedRefundBalance || undefined} step="0.01" value={refundForm.amount} onChange={(event) => setRefundForm((current) => ({ ...current, amount: event.target.value }))} className={`${inputClass} mt-1`} /></label>
              <label className="text-xs font-bold text-slate-600">Actual refund reference<input required maxLength={120} value={refundForm.refundReference} onChange={(event) => setRefundForm((current) => ({ ...current, refundReference: event.target.value }))} className={`${inputClass} mt-1`} /></label>
              <label className="text-xs font-bold text-slate-600">Refund date<input required type="date" value={refundForm.refundDate} onChange={(event) => setRefundForm((current) => ({ ...current, refundDate: event.target.value }))} className={`${inputClass} mt-1`} /></label>
              <label className="text-xs font-bold text-slate-600 sm:col-span-2">Reason<textarea required maxLength={1000} value={refundForm.reason} onChange={(event) => setRefundForm((current) => ({ ...current, reason: event.target.value }))} className={`${inputClass} mt-1 min-h-20`} /></label>
              <button disabled={busy || !refundableFeePayments.length} className="self-end rounded-xl bg-[#147c8f] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">Record refund</button>
            </form>
            {!refundableFeePayments.length && <p className="mt-2 text-xs text-slate-500">No school-fee payments with an unrefunded balance are available.</p>}
          </Panel>}
          {activeItem !== 'Outstanding Income' && <Panel title="Income transaction history" action={<span className="text-xs text-slate-500">Read-only source-ledger view</span>}>
            <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-xs"><thead className="bg-cyan-50 text-[10px] uppercase text-cyan-950"><tr>{['Date received', 'Finance source', 'Source transaction', 'Student / donor', 'Academic year', 'Amount', 'Source type', 'Actions'].map((heading) => <th key={heading} className="px-3 py-3">{heading}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">{filteredIncomeTransactions.map((row) => <tr key={`${row.sourceModule || 'manual'}-${row.transactionType}-${row.transactionId}`}><td className="px-3 py-3">{String(row.occurredAt || '').slice(0, 10)}</td><td className="px-3 py-3">{row.category}</td><td className="px-3 py-3 font-semibold">{row.reference} · {row.transactionType === 'school_fee_refund' ? `refund of ${row.feePaymentReference}` : row.transactionType === 'school_fee_refund_reversal' ? `reversal of ${row.refundReference}` : `#${row.transactionId}`}</td><td className="px-3 py-3">{row.studentName || '—'}</td><td className="px-3 py-3">{row.academicYear || '—'}</td><td className={`px-3 py-3 font-bold ${Number(row.amount) < 0 ? 'text-rose-700' : ''}`}>{money(row.amount)}</td><td className="px-3 py-3">{formatStatus(row.transactionType)}</td><td className="px-3 py-3">{canManage && row.transactionType === 'school_fee_refund' && !row.isReversed && <button type="button" onClick={() => void reverseFeeRefund(row)} disabled={busy} className="rounded-lg border border-rose-200 px-2 py-1 font-bold text-rose-700 disabled:opacity-50">Reverse</button>}</td></tr>)}</tbody>
            </table></div>
            {!filteredIncomeTransactions.length && <p className="py-8 text-center text-sm text-slate-500">No source transactions match these finance filters.</p>}
          </Panel>}
        </section>}

        {activeView === 'payments' && <section className="space-y-4">
          {paymentForm.expenseId && <Panel title="Record payment">
            <form onSubmit={recordPayment} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <label className="text-xs font-bold text-slate-600">Amount (RWF)<input required type="number" min="0.01" step="0.01" value={paymentForm.amount} onChange={(event) => setPaymentForm({ ...paymentForm, amount: event.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className="text-xs font-bold text-slate-600">Payment reference<input required maxLength="120" value={paymentForm.paymentReference} onChange={(event) => setPaymentForm({ ...paymentForm, paymentReference: event.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className="text-xs font-bold text-slate-600">Payment method<select value={paymentForm.paymentMethod} onChange={(event) => setPaymentForm({ ...paymentForm, paymentMethod: event.target.value })} className={`${inputClass} mt-1`}>{['Bank transfer', 'Cash', 'Mobile money', 'Cheque', 'Other'].map((method) => <option key={method}>{method}</option>)}</select></label>
              <button disabled={busy} className="self-end rounded-xl bg-[#147c8f] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">Save payment</button>
            </form>
          </Panel>}
          <Panel title={activeItem === 'Reversed Payments' ? 'Reversed payment history' : 'Payment history'} action={<span className="text-xs text-slate-500">{visiblePayments.length} transactions</span>}>
            <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-xs"><thead className="bg-cyan-50 text-[10px] uppercase text-cyan-950"><tr>{['Date', 'Payment reference', 'Expense', 'Budget', 'Category', 'Method', 'Amount', 'Recorded by', 'Status', 'Actions'].map((heading) => <th key={heading} className="px-3 py-3">{heading}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">{visiblePayments.map((payment) => <tr key={payment.id}><td className="px-3 py-3">{String(payment.paidAt || '').slice(0, 19)}</td><td className="px-3 py-3 font-bold">{payment.reference}</td><td className="px-3 py-3">{payment.expenseReference} · {payment.expenseTitle}</td><td className="px-3 py-3">{payment.budgetReference}</td><td className="px-3 py-3">{payment.financeCategory}</td><td className="px-3 py-3">{payment.method}</td><td className="px-3 py-3 font-bold">{money(payment.amount)}</td><td className="px-3 py-3">{payment.paidBy}</td><td className="px-3 py-3">{payment.reversedAt ? <span title={payment.reversalReason}>Reversed by {payment.reversedBy}</span> : 'Recorded'}</td><td className="px-3 py-3"><div className="flex flex-wrap gap-1"><button type="button" aria-label={`Print payment ${payment.reference}`} title="Open payment receipt for printing" onClick={() => void openOfficialDocument('payment', payment.id)} className="rounded-lg border border-slate-200 p-2 text-slate-700"><Printer size={14} /></button><button type="button" aria-label={`Download payment PDF ${payment.reference}`} title="Download official payment receipt" onClick={() => void downloadOfficialPdf('payment', payment.id)} className="rounded-lg border border-slate-200 p-2 text-slate-700"><Download size={14} /></button>{canManage && <button type="button" aria-label={`Share payment PDF ${payment.reference}`} title="Share official payment receipt" onClick={() => void shareOfficialPdf('payment', payment.id)} className="rounded-lg border border-slate-200 p-2 text-slate-700"><Share2 size={14} /></button>}{!payment.reversedAt && canReversePayments && <button type="button" onClick={() => void reversePayment(payment)} className="rounded-lg border border-rose-200 px-2 py-1 font-bold text-rose-700">Reverse</button>}</div></td></tr>)}</tbody>
            </table></div>
            {!visiblePayments.length && <p className="py-8 text-center text-sm text-slate-500">{activeItem === 'Reversed Payments' ? 'No payments have been reversed.' : 'No expense payments have been recorded.'}</p>}
          </Panel>
        </section>}

        {activeView === 'approvals' && activeItem === 'Approval Dashboard' && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="Pending budget approvals" value={data.budgets.filter((budget) => budget.status.startsWith('pending_')).length} icon={ClipboardCheck} tone="amber" onClick={() => selectItem('Pending Budget Approvals', 'approvals:budgets')} />
          <Metric label="Pending expense approvals" value={data.expenses.filter((expense) => expense.status === 'pending').length} icon={FileText} tone="blue" onClick={() => selectItem('Pending Expense Approvals', 'approvals:expenses')} />
          <Metric label="Pending revision approvals" value={revisions.filter((revision) => revision.status.startsWith('pending_')).length} icon={Pencil} tone="teal" onClick={() => selectItem('Budget Revision Approvals', 'revisions:pending')} />
          <Metric label="Rejected requests" value={data.budgets.filter((budget) => budget.status === 'rejected').length + data.expenses.filter((expense) => expense.status === 'rejected').length + revisions.filter((revision) => revision.status === 'rejected').length} icon={AlertTriangle} tone="rose" onClick={() => selectItem('Rejected Requests', 'approvals:rejected')} />
        </div>}

        {activeView === 'approvals' && activeItem === 'Rejected Requests' && <Panel title="Rejected budget, expense and revision requests">
          <div className="space-y-2">
            {data.budgets.filter((budget) => budget.status === 'rejected').map((budget) => <div key={`budget-${budget.id}`} className="flex flex-wrap justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs"><span><b>{budget.reference}</b> · {budget.title} · {money(budget.plannedAmount)}</span><Status value="rejected" /></div>)}
            {data.expenses.filter((expense) => expense.status === 'rejected').map((expense) => <div key={`expense-${expense.id}`} className="flex flex-wrap justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs"><span><b>{expense.reference}</b> · {expense.title} · {money(expense.requestedAmount)}</span><Status value="rejected" /></div>)}
            {revisions.filter((revision) => revision.status === 'rejected').map((revision) => <div key={`revision-${revision.id}`} className="flex flex-wrap justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs"><span><b>{revision.budgetReference}-R{revision.revisionNumber}</b> · {revision.proposedTitle} · {money(revision.proposedAmount)}<span className="block text-slate-500">Reason: {revision.reason}</span></span><Status value="rejected" /></div>)}
          </div>
          {!data.budgets.some((budget) => budget.status === 'rejected')
            && !data.expenses.some((expense) => expense.status === 'rejected')
            && !revisions.some((revision) => revision.status === 'rejected')
            && <p className="py-8 text-center text-sm text-slate-500">No rejected requests are recorded.</p>}
        </Panel>}

        {activeView === 'approvals' && !['Approval Dashboard', 'Rejected Requests'].includes(activeItem) && <Panel title="Approval queue">
          {activeItem.includes('Expense') ? <div className="space-y-2">{data.expenses.filter((expense) => expense.status === 'pending').map((expense) => <div key={expense.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-xs"><span><b>{expense.reference}</b> · {expense.title} · {money(expense.requestedAmount)}</span>{accessibleRole === 'school_admin' && <div className="flex gap-2"><button type="button" onClick={() => void approveExpense(expense, 'approved')} className="rounded-lg bg-emerald-700 px-3 py-2 font-bold text-white">Approve</button><button type="button" onClick={() => void approveExpense(expense, 'rejected')} className="rounded-lg border border-rose-200 px-3 py-2 font-bold text-rose-700">Reject</button></div>}</div>)}</div>
            : <div className="space-y-2">{data.budgets.filter((budget) => budget.status.startsWith('pending_')).map((budget) => {
              const expectedApprover = budget.status === 'pending_accountant' ? 'accountant' : budget.status === 'pending_administrator' ? 'school_admin' : budget.status === 'pending_director' ? 'school_director' : null;
              return <div key={budget.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-xs"><span><b>{budget.reference}</b> · {budget.title} · {formatStatus(budget.status)}</span>{expectedApprover && APPROVER_ROLE[user?.role] === expectedApprover && <div className="flex gap-2"><button type="button" onClick={() => void approveBudget(budget, 'approved')} className="rounded-lg bg-emerald-700 px-3 py-2 font-bold text-white">Approve</button><button type="button" onClick={() => void approveBudget(budget, 'rejected')} className="rounded-lg border border-rose-200 px-3 py-2 font-bold text-rose-700">Reject</button></div>}</div>;
            })}</div>}
          {((activeItem.includes('Expense') && !data.expenses.some((expense) => expense.status === 'pending')) || (!activeItem.includes('Expense') && !data.budgets.some((budget) => budget.status.startsWith('pending_')))) && <p className="py-8 text-center text-sm text-slate-500">No records are waiting for approval.</p>}
        </Panel>}

        {activeView === 'revisions' && <Panel title={activeItem === 'Budget Revision Approvals' ? 'Budget revisions awaiting approval' : 'Controlled budget revision history'}>
          <div className="space-y-3">{visibleRevisions.map((revision) => {
            const expectedRole = APPROVER_ROLE[user?.role];
            const canApprove = expectedRole && revision.status === ({
              accountant: 'pending_accountant',
              school_admin: 'pending_administrator',
              school_director: 'pending_director',
            }[user.role]);
            return <article key={revision.id} className="rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><p className="font-bold text-slate-800">{revision.budgetReference} · revision {revision.revisionNumber}</p><p className="mt-1 text-xs text-slate-500">{revision.requestedBy} · {String(revision.createdAt).slice(0, 16)} · base version {revision.baseVersion}</p></div>
                <div className="flex gap-1"><button type="button" aria-label={`Print revision ${revision.budgetReference}-${revision.revisionNumber}`} title="Open revision PDF for printing" onClick={() => void openOfficialDocument('revision', revision.id)} className="rounded-lg border border-slate-200 p-2 text-slate-700"><Printer size={14} /></button><button type="button" aria-label={`Download revision PDF ${revision.budgetReference}-${revision.revisionNumber}`} title="Download official revision PDF" onClick={() => void downloadOfficialPdf('revision', revision.id)} className="rounded-lg border border-slate-200 p-2 text-slate-700"><Download size={14} /></button>{canManage && <button type="button" aria-label={`Share revision PDF ${revision.budgetReference}-${revision.revisionNumber}`} title="Share official revision PDF" onClick={() => void shareOfficialPdf('revision', revision.id)} className="rounded-lg border border-slate-200 p-2 text-slate-700"><Share2 size={14} /></button>}</div>
                <Status value={revision.status} />
              </div>
              <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2"><p>Current: <b>{revision.currentTitle}</b> · {money(revision.currentAmount)}</p><p>Proposed: <b>{revision.proposedTitle}</b> · {money(revision.proposedAmount)}</p></div>
              <p className="mt-2 text-xs text-slate-600">Reason: {revision.reason}</p>
              <div className="mt-3 flex flex-wrap gap-2">{(revision.approvals || []).map((approval) => <span key={`${revision.id}-${approval.role}`} className="rounded-lg bg-slate-50 px-2 py-1 text-[10px] text-slate-600">{approval.role}: {approval.approverName} · {approval.decision}</span>)}</div>
              <div className="mt-2 flex flex-wrap gap-2">{(revision.pendingApprovers || []).map((approver) => <span key={`${revision.id}-pending-${approver.role}-${approver.approverName}`} className="rounded-lg bg-amber-50 px-2 py-1 text-[10px] text-amber-800">Pending {approver.role}: {approver.approverName}</span>)}</div>
              <div className="mt-3 space-y-2">
                {(revision.documents || []).map((document) => <div key={document.id} className="flex items-center gap-2 text-xs">
                  <span className="text-slate-600">{document.originalName}</span>
                  <button type="button" onClick={() => void downloadSupportingDocument(document)} className="rounded-lg border px-2 py-1 text-cyan-800">Download</button>
                </div>)}
                <form onSubmit={(event) => void uploadSupportingDocument('revision', revision.id, event)} className="flex flex-wrap items-end gap-2">
                  <label className="text-xs font-bold text-slate-600">Revision supporting document<input required name="file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className={`${inputClass} mt-1`} /></label>
                  <button disabled={busy} className="rounded-lg border border-cyan-200 px-3 py-2 text-xs font-bold text-cyan-800 disabled:opacity-50">Upload</button>
                </form>
              </div>
              {canApprove && <div className="mt-3 flex gap-2"><button type="button" onClick={() => void approveRevision(revision, 'approved')} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white">Approve revision</button><button type="button" onClick={() => void approveRevision(revision, 'rejected')} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700">Reject revision</button></div>}
            </article>;
          })}</div>
          {!visibleRevisions.length && <p className="py-8 text-center text-sm text-slate-500">{activeItem === 'Budget Revision Approvals' ? 'No budget revisions are waiting for approval.' : 'No budget revisions have been requested.'}</p>}
        </Panel>}

        {activeView === 'settings' && <section className="space-y-4">
          <Panel title="Configured finance categories">
            {['admin', 'school_admin'].includes(user?.role) && <form onSubmit={createCategory} className="mb-4 grid gap-2 sm:grid-cols-[1fr_180px_auto]">
              <input required maxLength="100" value={categoryDraft.name} onChange={(event) => setCategoryDraft({ ...categoryDraft, name: event.target.value })} placeholder="New category name" className={inputClass} />
              <select value={categoryDraft.categoryType} onChange={(event) => setCategoryDraft({ ...categoryDraft, categoryType: event.target.value })} className={inputClass}><option value="expense">Expense</option><option value="income">Income</option><option value="mixed">Income and expense</option></select>
              <button disabled={busy} className="rounded-xl bg-cyan-800 px-4 py-3 text-xs font-bold text-white disabled:opacity-50">Add category</button>
            </form>}
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{data.categories.map((category) => <div key={category.id} className="rounded-xl border border-slate-200 p-3"><p className="font-bold text-slate-800">{category.name}</p><p className="mt-1 text-xs text-slate-500">Source: {category.sourceModule || 'Manual / general'} · {category.categoryType}</p></div>)}</div>
          </Panel>
          <Panel title="Financial years">
            {['admin', 'school_admin'].includes(user?.role) && <form onSubmit={createFinancialYear} className="mb-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-[1.3fr_1fr_1fr_1fr_auto]">
              <label className="text-xs font-bold text-slate-600">Select academic year<select value={financialYearDraft.academicYear} onChange={(event) => {
                const academicYear = data.academicYears.find((year) => year.name === event.target.value);
                setFinancialYearDraft(academicYear
                  ? {
                    academicYear: academicYear.name,
                    name: academicYear.name,
                    startDate: String(academicYear.startDate).slice(0, 10),
                    endDate: String(academicYear.endDate).slice(0, 10),
                  }
                  : { academicYear: '', name: '', startDate: '', endDate: '' });
              }} className={`${inputClass} mt-1`}>
                <option value="">Choose academic year or create an independent year</option>
                {(data.academicYears || []).map((year) => <option key={year.id} value={year.name}>{year.name} · {String(year.startDate).slice(0, 10)} to {String(year.endDate).slice(0, 10)}</option>)}
              </select></label>
              <label className="text-xs font-bold text-slate-600">Financial year name<input required maxLength="80" value={financialYearDraft.name} onChange={(event) => setFinancialYearDraft({ ...financialYearDraft, name: event.target.value })} placeholder="e.g. FY 2026/2027" readOnly={Boolean(financialYearDraft.academicYear)} className={`${inputClass} mt-1 read-only:bg-slate-50 read-only:text-slate-600`} /></label>
              <label className="text-xs font-bold text-slate-600">Starts on<input required type="date" value={financialYearDraft.startDate} onChange={(event) => setFinancialYearDraft({ ...financialYearDraft, startDate: event.target.value })} readOnly={Boolean(financialYearDraft.academicYear)} className={`${inputClass} mt-1 read-only:bg-slate-50 read-only:text-slate-600`} /></label>
              <label className="text-xs font-bold text-slate-600">Ends on<input required type="date" min={financialYearDraft.startDate} value={financialYearDraft.endDate} onChange={(event) => setFinancialYearDraft({ ...financialYearDraft, endDate: event.target.value })} readOnly={Boolean(financialYearDraft.academicYear)} className={`${inputClass} mt-1 read-only:bg-slate-50 read-only:text-slate-600`} /></label>
              <button disabled={busy || (Boolean(financialYearDraft.academicYear) && !financialYearDraft.startDate)} className="rounded-xl bg-cyan-800 px-4 py-3 text-xs font-bold text-white disabled:opacity-50">Add financial year</button>
              <p className="text-[11px] text-slate-500 sm:col-span-2 xl:col-span-5">Select an academic year to automatically use its name and dates. Leave it unselected to enter a separate financial year manually.</p>
            </form>}
            <div className="space-y-2">{(data.financialYears || []).map((financialYear) => <div key={financialYear.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3">
              <div><p className="font-bold text-slate-800">{financialYear.name} <Status value={financialYear.status} /></p><p className="mt-1 text-xs text-slate-500">{String(financialYear.startDate).slice(0, 10)} – {String(financialYear.endDate).slice(0, 10)}</p></div>
              {financialYear.status !== 'closed' && ['admin', 'school_admin'].includes(user?.role) && <div className="flex gap-2">
                {financialYear.status === 'planning' && <button type="button" disabled={busy} onClick={() => void setFinancialYearStatus(financialYear, 'active')} className="rounded-lg border border-emerald-200 px-3 py-2 text-xs font-bold text-emerald-800 disabled:opacity-50">Set active</button>}
                <button type="button" disabled={busy} onClick={() => void setFinancialYearStatus(financialYear, 'closed')} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-800 disabled:opacity-50">Close year</button>
              </div>}
            </div>)}</div>
            {!data.financialYears?.length && <p className="text-sm text-slate-500">No financial years are configured. Select an academic year to align its dates, or create a separate financial year manually.</p>}
            <p className="mt-3 text-[10px] text-slate-500">Financial year dates cannot overlap other open financial years. Closing a financial year prevents new budgets being assigned to it but retains all linked budget history.</p>
          </Panel>
          <Panel title="Configurable contingency warning">
            <form onSubmit={saveContingencyThreshold} className="flex flex-wrap items-end gap-3">
              <label className="text-xs font-bold text-slate-600">Warn when allocation exceeds (%)<input required type="number" min="0" max="100" step="0.1" value={contingencyThreshold} onChange={(event) => setContingencyThreshold(Number(event.target.value))} className={`${inputClass} mt-1 w-56`} /></label>
              <button disabled={busy || !['admin', 'school_admin'].includes(user?.role)} className="rounded-xl bg-cyan-800 px-4 py-3 text-xs font-bold text-white disabled:opacity-50">Save threshold</button>
            </form>
            <p className="mt-2 text-xs text-slate-500">This threshold also triggers budget utilization alerts. It never overrides the hard collected-funding limit.</p>
          </Panel>
          <Panel title="Approval and funding rules"><p className="text-sm text-slate-600">Budgets require separate approval by an accountant, a school administrator, and a school director. A creator cannot approve their own budget, and one person cannot complete multiple approval stages.</p><p className="mt-2 text-sm text-slate-600">Funding limits use posted collections from the selected finance source; invoices and expected fees are not counted as cash. Allocations above {contingencyThreshold}% require recorded contingency confirmation. A hard shortfall blocks submission.</p></Panel>
        </section>}

        {activeView === 'evaluations' && <Panel title="Budget evaluation history" action={<span className="text-xs text-slate-500">{filteredEvaluations.length} evaluations</span>}>
          <p className="mb-3 text-xs text-slate-500">Each row is a saved server-side funding evaluation. A shortfall blocks budget submission; collected income, outstanding income, existing allocations, commitments and payments are shown separately.</p>
          <div className="overflow-x-auto"><table className="w-full min-w-[1500px] text-left text-xs"><thead className="bg-cyan-50 text-[10px] uppercase text-cyan-950"><tr>{['Evaluated at', 'Budget', 'Category / period', 'Version', 'Collected', 'Outstanding income', 'Existing allocations', 'Commitments', 'Paid expenses', 'Proposed', 'Available before / after', 'Shortfall', 'Allocation / threshold', 'Result', 'Evaluated by'].map((heading) => <th key={heading} className="px-3 py-3">{heading}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">{filteredEvaluations.map((evaluation) => <tr key={evaluation.id}>
              <td className="px-3 py-3">{String(evaluation.evaluatedAt || '').slice(0, 19)}</td>
              <td className="px-3 py-3"><b>{evaluation.budgetReference}</b><div>{evaluation.budgetTitle}</div></td>
              <td className="px-3 py-3">{evaluation.financeCategory}<div>{evaluation.academicYear}{evaluation.academicTerm ? ` · ${evaluation.academicTerm}` : ''}</div></td>
              <td className="px-3 py-3">{evaluation.version}</td>
              <td className="px-3 py-3">{money(evaluation.actualIncome)}</td>
              <td className="px-3 py-3">{money(evaluation.outstandingIncome)}</td>
              <td className="px-3 py-3">{money(evaluation.existingAllocations)}</td>
              <td className="px-3 py-3">{money(evaluation.commitments)}</td>
              <td className="px-3 py-3">{money(evaluation.paidExpenses)}</td>
              <td className="px-3 py-3">{money(evaluation.proposedAmount)}</td>
              <td className="px-3 py-3">{money(evaluation.availableBefore)} / {money(evaluation.availableAfter)}</td>
              <td className="px-3 py-3">{money(evaluation.fundingShortfall)}</td>
              <td className="px-3 py-3">{evaluation.allocationPercent}% / {evaluation.thresholdPercent}%<div>Confirmation: {evaluation.warningConfirmed ? 'Yes' : 'No'}</div></td>
              <td className="px-3 py-3"><Status value={evaluation.withinFundingLimit ? 'within_limit' : 'over_limit'} /></td>
              <td className="px-3 py-3">{evaluation.evaluatedByName}</td>
            </tr>)}</tbody></table></div>
          {!filteredEvaluations.length && <p className="py-8 text-center text-sm text-slate-500">No budget evaluations match these filters.</p>}
        </Panel>}

        {activeView === 'audit' && <Panel title={activeItem === 'Approval History' ? 'Budget and expense approval history' : 'Budget audit history'}>
          <div className="overflow-x-auto"><table className="w-full min-w-[750px] text-left text-xs"><thead className="bg-cyan-50 text-[10px] uppercase text-cyan-950"><tr>{['When', 'Reference', 'Record', 'Action', 'User / role', 'Reason'].map((heading) => <th key={heading} className="px-3 py-3">{heading}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">{visibleAudit.map((event) => <tr key={event.id}><td className="px-3 py-3">{String(event.createdAt || '').slice(0, 19)}</td><td className="px-3 py-3 font-bold">{event.reference}</td><td className="px-3 py-3">{event.recordType}</td><td className="px-3 py-3">{formatStatus(event.action)}</td><td className="px-3 py-3">{event.actorName || `User ${event.actorId}`} · {event.actorRole}</td><td className="px-3 py-3">{event.reason || '—'}</td></tr>)}</tbody></table></div>
          {!visibleAudit.length && <p className="py-8 text-center text-sm text-slate-500">{activeItem === 'Approval History' ? 'No budget approvals or rejections have been recorded.' : 'No budget audit events recorded.'}</p>}
        </Panel>}

        {activeView === 'reports' && <section className="space-y-4">
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => void exportReportPdf()} className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-white px-4 py-3 text-xs font-bold text-rose-900 hover:bg-rose-50">
              <Download size={15} />Download PDF report
            </button>
            <button type="button" onClick={() => void exportReportXlsx()} className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-xs font-bold text-emerald-900 hover:bg-emerald-50">
              <Download size={15} />Download Excel workbook
            </button>
            <button type="button" onClick={exportReportCsv} className="inline-flex items-center gap-2 rounded-xl border border-cyan-200 bg-white px-4 py-3 text-xs font-bold text-cyan-900 hover:bg-cyan-50">
              <Download size={15} />Export filtered financial report CSV
            </button>
          </div>
          <div className="grid gap-4">
            <PieChart title="Approved budget by category" rows={reportCategories.map((row) => ({ category: row.category, amount: row.approvedBudget }))} valueKey="amount" />
            <PieChart title="Paid expense distribution by category" rows={reportCategories.map((row) => ({ category: row.category, amount: row.actualPaid }))} valueKey="amount" />
            <PieChart title="Budget status counts" rows={reportStatusRows} valueKey="amount" countValues />
          </div>
          <CategoryPerformanceBars rows={reportCategories} />
          <MonthlyBars rows={reportMonthlyRows} />
          <IncomeExpenseBars rows={data.reports.monthly || []} />
          <TermComparison rows={data.reports.termComparison || []} />
          <Panel title="Budget variance and category performance">
            <p className="mb-3 text-xs text-slate-500">Variance = approved budget minus paid expense transactions in the selected period. Positive variance means underspending, not profit. Amount basis: actual payments by payment date.</p>
            <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-xs"><thead className="bg-cyan-50 text-[10px] uppercase text-cyan-950"><tr>{['Category', 'Planned budget', 'Approved budget', 'Actual paid', 'Variance', 'Variance %'].map((heading) => <th key={heading} className="px-3 py-3">{heading}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{reportCategories.map((row) => <tr key={row.category}><td className="px-3 py-3 font-bold">{row.category}</td><td className="px-3 py-3">{money(row.plannedBudget)}</td><td className="px-3 py-3">{money(row.approvedBudget)}</td><td className="px-3 py-3">{money(row.actualPaid)}</td><td className={`px-3 py-3 font-bold ${Number(row.variance) < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{money(row.variance)}</td><td className="px-3 py-3">{row.variancePercent == null ? 'N/A (zero approved budget)' : `${row.variancePercent}%`}</td></tr>)}</tbody></table></div>
            {!reportCategories.length && <p className="py-8 text-center text-sm text-slate-500">No budget or paid-expense records match these filters.</p>}
          </Panel>
          <Panel title="Period financial summary">
            <div className="grid gap-3 sm:grid-cols-3"><div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Approved allocations</p><b>{money(data.reports.totalApprovedBudget)}</b></div><div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Expenses paid</p><b>{money(data.reports.totalPaidExpenses)}</b></div><div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Cash basis</p><b className="text-sm">Payment date</b></div></div>
          </Panel>
          <Panel title="Feeding source expenses">
            <p className="mb-3 text-xs text-slate-500">Read-only records from the Feeding ledger. Stock movements are not separately counted. Link an existing cash expense to an active feeding budget to include it in budget actuals; do not create a duplicate budget expense/payment for the same purchase.</p>
            <div className="overflow-x-auto"><table className="w-full min-w-[1000px] text-left text-xs"><thead className="bg-cyan-50 text-[10px] uppercase text-cyan-950"><tr>{['Date', 'Source reference', 'Expense / supplier', 'Amount', 'Stock link', 'Budget attribution'].map((heading) => <th key={heading} className="px-3 py-3">{heading}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{filteredSourceExpenses.map((expense) => {
              const availableBudgets = feedingBudgets.filter((budget) => (
                String(expense.occurredAt).slice(0, 10) >= String(budget.startDate).slice(0, 10)
                && String(expense.occurredAt).slice(0, 10) <= String(budget.endDate).slice(0, 10)
              ));
              return <tr key={expense.sourceTransactionId}>
                <td className="px-3 py-3">{String(expense.occurredAt).slice(0, 10)}</td>
                <td className="px-3 py-3">{expense.reference || `FEEDING-${expense.sourceTransactionId}`}</td>
                <td className="px-3 py-3">{expense.description}<div className="text-slate-500">{expense.supplierName || expense.category}</div></td>
                <td className="px-3 py-3 font-bold">{money(expense.amount)}</td>
                <td className="px-3 py-3">{expense.stockTransactionId ? `Stock movement #${expense.stockTransactionId}` : 'No stock movement'}</td>
                <td className="px-3 py-3">{expense.linkedBudgetReference
                  ? <span>{expense.linkedBudgetReference} · {expense.linkedFinanceCategory}</span>
                  : <div className="flex items-center gap-2">
                    <select aria-label={`Select feeding budget for source expense ${expense.sourceTransactionId}`} value={sourceBudgetChoices[expense.sourceTransactionId] || ''} onChange={(event) => setSourceBudgetChoices((current) => ({ ...current, [expense.sourceTransactionId]: event.target.value }))} className="max-w-56 rounded-lg border border-slate-200 px-2 py-2">
                      <option value="">Choose active budget</option>{availableBudgets.map((budget) => <option key={budget.id} value={budget.id}>{budget.reference} · {budget.title}</option>)}
                    </select>
                    <button type="button" disabled={!canManage || busy || !availableBudgets.length || !sourceBudgetChoices[expense.sourceTransactionId]} onClick={() => linkSourceExpense(expense)} className="rounded-lg border border-cyan-200 px-2 py-2 font-bold text-cyan-900 disabled:opacity-50">Link</button>
                  </div>}
                </td>
              </tr>;
            })}</tbody></table></div>
            {!filteredSourceExpenses.length && <p className="py-8 text-center text-sm text-slate-500">No Feeding source expenses match this period.</p>}
            <p className="mt-3 text-[10px] text-slate-500">Transport, materials and uniform expose income ledgers but do not currently have a separate purchase-expense ledger in the database.</p>
          </Panel>
          <Panel title="General finance expenses">
            <p className="mb-3 text-xs text-slate-500">Existing paid expenses from the school Finance ledger. Link each record once to an active expense budget. Exact matches against Budget and Feeding records are blocked; verify other possible duplicates before confirming. The source expense remains unchanged.</p>
            <div className="overflow-x-auto"><table className="w-full min-w-[1000px] text-left text-xs"><thead className="bg-cyan-50 text-[10px] uppercase text-cyan-950"><tr>{['Date', 'Source reference', 'Category / description', 'Amount', 'Budget attribution'].map((heading) => <th key={heading} className="px-3 py-3">{heading}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{filteredFinanceExpenses.map((expense) => {
              const choiceKey = `finance-${expense.sourceExpenseId}`;
              const availableBudgets = expenseBudgets.filter((budget) => (
                String(expense.occurredAt).slice(0, 10) >= String(budget.startDate).slice(0, 10)
                && String(expense.occurredAt).slice(0, 10) <= String(budget.endDate).slice(0, 10)
              ));
              return <tr key={expense.sourceExpenseId}>
                <td className="px-3 py-3">{String(expense.occurredAt).slice(0, 10)}</td>
                <td className="px-3 py-3">FIN-EXP-{expense.sourceExpenseId}</td>
                <td className="px-3 py-3">{expense.category}<div className="text-slate-500">{expense.description}</div></td>
                <td className="px-3 py-3 font-bold">{money(expense.amount)}</td>
                <td className="px-3 py-3">{expense.linkedBudgetReference
                  ? <span>{expense.linkedBudgetReference} · {expense.linkedFinanceCategory}</span>
                  : <div className="flex items-center gap-2">
                    <select aria-label={`Select budget for finance expense ${expense.sourceExpenseId}`} value={sourceBudgetChoices[choiceKey] || ''} onChange={(event) => setSourceBudgetChoices((current) => ({ ...current, [choiceKey]: event.target.value }))} className="max-w-56 rounded-lg border border-slate-200 px-2 py-2">
                      <option value="">Choose active budget</option>{availableBudgets.map((budget) => <option key={budget.id} value={budget.id}>{budget.reference} · {budget.title}</option>)}
                    </select>
                    <button type="button" disabled={!canManage || busy || !availableBudgets.length || !sourceBudgetChoices[choiceKey]} onClick={() => linkFinanceExpense(expense)} className="rounded-lg border border-cyan-200 px-2 py-2 font-bold text-cyan-900 disabled:opacity-50">Link</button>
                  </div>}
                </td>
              </tr>;
            })}</tbody></table></div>
            {!filteredFinanceExpenses.length && <p className="py-8 text-center text-sm text-slate-500">No general finance expenses match this period.</p>}
          </Panel>
        </section>}

        {recordDetail && <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/50 p-3 sm:p-8" role="dialog" aria-modal="true" aria-label="Financial record details">
          <section className="mx-auto max-w-5xl rounded-2xl bg-white p-5 shadow-2xl sm:p-7">
            {(() => {
              const { recordType, detail } = recordDetail;
              const record = recordType === 'budget' ? detail.budget : detail.expense;
              const recordReference = recordType === 'budget' ? record.budget_reference : record.expense_reference;
              const documents = detail.documents || [];
              const relatedBudget = recordType === 'budget'
                ? data.budgets.find((budget) => Number(budget.id) === Number(record.id))
                : null;
              const relatedExpenses = recordType === 'budget'
                ? data.expenses.filter((expense) => Number(expense.budgetId) === Number(record.id))
                : [];
              const approvedExpenseBalance = relatedExpenses
                .filter((expense) => expense.status === 'approved')
                .reduce((total, expense) => total + Math.max(
                  0, Number(expense.approvedAmount || 0) - Number(expense.paidAmount || 0),
                ), 0);
              return <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                  <div><p className="text-xs font-bold uppercase tracking-widest text-cyan-700">{record.school_name}</p><h2 className="mt-1 text-2xl font-black text-slate-800">{recordReference}</h2><p className="text-sm text-slate-500">{recordType === 'budget' ? record.title : record.title} · {formatStatus(record.status)}</p></div>
                  <div className="flex gap-2"><button type="button" onClick={() => void openOfficialDocument(recordType, record.id)} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold"><Printer size={14} />Print / Save PDF</button><button type="button" onClick={() => setRecordDetail(null)} aria-label="Close details" className="rounded-xl border p-2"><X size={17} /></button></div>
                </div>
                <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {(recordType === 'budget' ? [
                    ['Finance category', record.finance_category], ['Academic year', record.academic_year],
                    ['Academic term', record.academic_term || '—'], ['Financial year', record.financial_year || 'Not assigned'], ['Duration', record.duration],
                    ['Start date', String(record.start_date).slice(0, 10)], ['End date', String(record.end_date).slice(0, 10)],
                    ['Department', record.department || '—'], ['Planned amount', money(record.planned_amount)],
                    ['Approved amount', money(record.approved_amount)], ['Funding source', record.funding_source],
                    ['Created by', record.creator_name], ['Created at', record.created_at],
                    ['Last updated', record.updated_at], ['Version', record.version],
                  ] : [
                    ['Budget reference', record.budget_reference], ['Finance category', record.finance_category],
                    ['Academic year', record.academic_year], ['Academic term', record.academic_term || '—'],
                    ['Department', record.department || '—'], ['Supplier / beneficiary', record.supplier_or_beneficiary || '—'],
                    ['Expense date', String(record.expense_date).slice(0, 10)], ['Requested amount', money(record.requested_amount)],
                    ['Approved amount', money(record.approved_amount)], ['Paid amount', money(payments.filter((payment) => Number(payment.expenseId) === Number(record.id) && !payment.reversedAt).reduce((sum, payment) => sum + Number(payment.amount), 0))],
                    ['Created by', record.creator_name], ['Approved by', record.approver_name || 'Not approved'],
                    ['Created at', record.created_at], ['Last updated', record.updated_at],
                  ]).map(([label, value]) => <div key={label} className="rounded-lg bg-slate-50 p-3"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-1 break-words text-sm font-semibold text-slate-800">{value || '—'}</p></div>)}
                </div>
                <p className="mt-4 whitespace-pre-wrap rounded-xl border border-slate-100 p-3 text-sm text-slate-600">{record.description || 'No description recorded.'}</p>
                {recordType === 'budget' ? <>
                  <h3 className="mt-5 font-bold text-slate-800">Budget use and calculation</h3>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                    {[
                      ['Approved budget', money(record.approved_amount)],
                      ['Committed / reserved', money(relatedBudget?.commitments)],
                      ['Paid expenses', money(relatedBudget?.paidExpenses)],
                      ['Remaining balance', money(Number(record.approved_amount || 0) - Number(relatedBudget?.commitments || 0))],
                      ['Unpaid approved expenses', money(approvedExpenseBalance)],
                      ['Utilization', Number(record.approved_amount) > 0
                        ? `${(Number(relatedBudget?.commitments || 0) / Number(record.approved_amount) * 100).toFixed(2)}%`
                        : 'N/A (zero approved budget)'],
                    ].map(([label, value]) => <div key={label} className="rounded-lg bg-cyan-50 p-3"><p className="text-[10px] font-bold uppercase tracking-wide text-cyan-800">{label}</p><p className="mt-1 text-sm font-bold text-slate-800">{value}</p></div>)}
                  </div>
                  <p className="mt-2 rounded-lg border border-slate-100 p-3 text-xs text-slate-600">
                    Remaining balance = approved budget minus pending/approved expense commitments and linked source expenses.
                    Paid expenses include non-reversed Budget payments, Feeding source expenses, and linked finance expenses.
                  </p>
                  <h4 className="mt-4 text-sm font-bold text-slate-800">Budget-linked expense requests</h4>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[760px] text-left text-xs">
                      <thead className="bg-cyan-50 text-[10px] uppercase text-cyan-950"><tr>{['Expense', 'Requested', 'Approved', 'Paid', 'Outstanding', 'Status'].map((heading) => <th key={heading} className="px-3 py-2">{heading}</th>)}</tr></thead>
                      <tbody className="divide-y divide-slate-100">{relatedExpenses.map((expense) => <tr key={expense.id}>
                        <td className="px-3 py-2 font-semibold">{expense.reference} · {expense.title}<div className="text-slate-500">{expense.expenseDate} · {expense.creatorName}</div></td>
                        <td className="px-3 py-2">{money(expense.requestedAmount)}</td>
                        <td className="px-3 py-2">{money(expense.approvedAmount)}</td>
                        <td className="px-3 py-2">{money(expense.paidAmount)}</td>
                        <td className="px-3 py-2">{money(Math.max(0, Number(expense.approvedAmount || 0) - Number(expense.paidAmount || 0)))}</td>
                        <td className="px-3 py-2"><Status value={expense.status} /></td>
                      </tr>)}</tbody>
                    </table>
                    {!relatedExpenses.length && <p className="py-4 text-center text-xs text-slate-500">No Budget expense requests are linked to this record.</p>}
                  </div>
                  <h4 className="mt-4 text-sm font-bold text-slate-800">Linked Feeding expense transactions</h4>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[680px] text-left text-xs">
                      <thead className="bg-cyan-50 text-[10px] uppercase text-cyan-950"><tr>{['Date', 'Source reference', 'Expense', 'Amount', 'Recorded by'].map((heading) => <th key={heading} className="px-3 py-2">{heading}</th>)}</tr></thead>
                      <tbody className="divide-y divide-slate-100">{(detail.sourceExpenses || []).map((expense) => <tr key={expense.sourceTransactionId}>
                        <td className="px-3 py-2">{String(expense.occurredAt || '').slice(0, 10)}</td>
                        <td className="px-3 py-2 font-semibold">{expense.reference || `FEEDING-${expense.sourceTransactionId}`}</td>
                        <td className="px-3 py-2">{expense.description || expense.category}</td>
                        <td className="px-3 py-2 font-bold">{money(expense.amount)}</td>
                        <td className="px-3 py-2">{expense.recordedBy}</td>
                      </tr>)}</tbody>
                    </table>
                    {!detail.sourceExpenses?.length && <p className="py-4 text-center text-xs text-slate-500">No Feeding expenses are linked to this budget.</p>}
                  </div>
                  <h4 className="mt-4 text-sm font-bold text-slate-800">Linked finance expenses</h4>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[680px] text-left text-xs">
                      <thead className="bg-cyan-50 text-[10px] uppercase text-cyan-950"><tr>{['Date', 'Source reference', 'Category / expense', 'Amount', 'Recorded by'].map((heading) => <th key={heading} className="px-3 py-2">{heading}</th>)}</tr></thead>
                      <tbody className="divide-y divide-slate-100">{(detail.financeExpenses || []).map((expense) => <tr key={expense.sourceExpenseId}>
                        <td className="px-3 py-2">{String(expense.occurredAt || '').slice(0, 10)}</td>
                        <td className="px-3 py-2 font-semibold">FIN-EXP-{expense.sourceExpenseId}</td>
                        <td className="px-3 py-2">{expense.category}<div className="text-slate-500">{expense.description}</div></td>
                        <td className="px-3 py-2 font-bold">{money(expense.amount)}</td>
                        <td className="px-3 py-2">{expense.recordedBy}</td>
                      </tr>)}</tbody>
                    </table>
                    {!detail.financeExpenses?.length && <p className="py-4 text-center text-xs text-slate-500">No general finance expenses are linked to this budget.</p>}
                  </div>
                  <h3 className="mt-5 font-bold text-slate-800">Approval history</h3>
                  <div className="mt-2 space-y-2">{detail.approvals.map((approval) => <div key={`${approval.version}-${approval.role}`} className="rounded-lg border border-slate-100 p-3 text-xs"><b>{approval.approverName}</b> · {approval.role} · <Status value={approval.decision} /><span className="ml-2 text-slate-500">Version {approval.version} · {String(approval.decidedAt).slice(0, 16)}</span><p className="mt-1 text-slate-600">{approval.comments || 'No comments.'}</p></div>)}</div>
                  {detail.pendingApprovers?.length > 0 && <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><b>Awaiting approval</b><div className="mt-2 flex flex-wrap gap-2">{detail.pendingApprovers.map((approver) => <span key={`${approver.role}-${approver.approverName}`} className="rounded-lg bg-white px-2 py-1">Pending {approver.role}: {approver.approverName}</span>)}</div></div>}
                  <h3 className="mt-5 font-bold text-slate-800">Evaluations and revision history</h3>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">{detail.evaluations.map((evaluation) => <div key={evaluation.id} className="rounded-lg border border-slate-100 p-3 text-xs">Version {evaluation.version} · {evaluation.evaluatedByName} · {String(evaluation.evaluatedAt).slice(0, 16)}<p className="mt-1">Received {money(evaluation.actualIncome)} · Existing allocation {money(evaluation.existingAllocations)}</p><p>Available {money(evaluation.availableBefore)} · Proposed {money(evaluation.proposedAmount)} · Shortfall {money(evaluation.fundingShortfall)}</p><p>Threshold {evaluation.thresholdPercent}% · Confirmed {evaluation.warningConfirmed ? 'Yes' : 'No'} · {evaluation.withinFundingLimit ? 'Within limit' : 'Over limit'}</p></div>)}</div>
                  <div className="mt-2 space-y-2">{detail.revisions.map((revision) => <div key={revision.id} className="rounded-lg border border-slate-100 p-3 text-xs">Revision {revision.revisionNumber} · {revision.requestedBy} · <Status value={revision.status} /><p>{revision.proposedTitle} · {money(revision.proposedPlannedAmount)} · {revision.reason}</p><div className="mt-2 flex flex-wrap gap-2">{(revision.approvals || []).map((approval) => <span key={`${revision.id}-${approval.role}`} className="rounded-lg bg-slate-50 px-2 py-1">{approval.role}: {approval.approverName} · {approval.decision}</span>)}{(revision.pendingApprovers || []).map((approver) => <span key={`${revision.id}-pending-${approver.role}-${approver.approverName}`} className="rounded-lg bg-amber-50 px-2 py-1 text-amber-800">Pending {approver.role}: {approver.approverName}</span>)}</div></div>)}</div>
                </> : <>
                  <h3 className="mt-5 font-bold text-slate-800">Approval history</h3>
                  <div className="mt-2 space-y-2">{(detail.approvals || []).map((approval, index) => <div key={`${approval.decidedAt}-${index}`} className="rounded-lg border border-slate-100 p-3 text-xs"><b>{approval.approverName}</b> · <Status value={approval.decision} /> · {String(approval.decidedAt).slice(0, 16)}<p className="mt-1 text-slate-600">{approval.comments || 'No comments.'}</p></div>)}</div>
                  <h3 className="mt-5 font-bold text-slate-800">Payment history</h3>
                  <div className="mt-2 space-y-2">{detail.payments.map((payment) => <div key={payment.id} className="rounded-lg border border-slate-100 p-3 text-xs">{payment.reference} · {money(payment.amount)} · {payment.method} · {payment.paidBy} · {String(payment.paidAt).slice(0, 16)} {payment.reversedAt && <p className="mt-1 text-rose-700">Reversed by {payment.reversedBy}: {payment.reversalReason}</p>}</div>)}</div>
                </>}
                <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_auto]">
                  <div><h3 className="font-bold text-slate-800">Supporting documents</h3>
                    <div className="mt-2 space-y-2">{documents.map((document) => <div key={document.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 p-3 text-xs"><span>{document.originalName} · {document.uploadedBy} · {String(document.uploadedAt).slice(0, 16)}</span><button type="button" onClick={() => void downloadSupportingDocument(document)} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1"><Download size={13} />Download</button></div>)}</div>
                    <form onSubmit={(event) => void uploadSupportingDocument(recordType, record.id, event)} className="mt-3 flex flex-wrap items-end gap-2"><label className="text-xs font-bold text-slate-600">Upload supporting PDF or image<input required name="file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className={`${inputClass} mt-1`} /></label><button disabled={busy} className="rounded-xl bg-cyan-800 px-4 py-3 text-xs font-bold text-white disabled:opacity-50">Upload file</button></form>
                  </div>
                  <div className="self-start rounded-xl border border-slate-100 p-3 text-center"><p className="mb-2 text-[10px] font-bold uppercase text-slate-500">Verify reference</p><QRCodeSVG size={112} value={`${window.location.origin}/api/budget-management/verify/${encodeURIComponent(recordReference)}`} /><p className="mt-2 max-w-32 break-all text-[9px] text-slate-500">{recordReference}</p></div>
                </div>
              </>;
            })()}
          </section>
        </div>}

        {revisionDraft && <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/50 p-3 sm:p-8">
          <section className="w-full max-w-2xl rounded-2xl bg-white p-5 shadow-2xl sm:p-7">
            <div className="mb-4 flex items-center justify-between"><div><h2 className="text-xl font-black text-slate-800">Request budget revision</h2><p className="text-xs text-slate-500">The active version remains in force until all three roles approve.</p></div><button type="button" onClick={() => setRevisionDraft(null)} aria-label="Close revision form" className="rounded-xl border p-2"><X size={17} /></button></div>
            <form onSubmit={submitRevision} className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-bold text-slate-600 sm:col-span-2">Revised title<input required maxLength="160" value={revisionDraft.title} onChange={(event) => setRevisionDraft({ ...revisionDraft, title: event.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className="text-xs font-bold text-slate-600">Proposed planned amount (RWF)<input required type="number" min="0.01" step="0.01" value={revisionDraft.plannedAmount} onChange={(event) => setRevisionDraft({ ...revisionDraft, plannedAmount: event.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className="text-xs font-bold text-slate-600">Start date<input required type="date" value={revisionDraft.startDate} onChange={(event) => setRevisionDraft({ ...revisionDraft, startDate: event.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className="text-xs font-bold text-slate-600">End date<input required type="date" min={revisionDraft.startDate} value={revisionDraft.endDate} onChange={(event) => setRevisionDraft({ ...revisionDraft, endDate: event.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className="text-xs font-bold text-slate-600 sm:col-span-2">Description<textarea maxLength="10000" rows="2" value={revisionDraft.description} onChange={(event) => setRevisionDraft({ ...revisionDraft, description: event.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className="text-xs font-bold text-slate-600 sm:col-span-2">Mandatory reason<textarea required minLength="5" maxLength="3000" rows="3" value={revisionDraft.reason} onChange={(event) => setRevisionDraft({ ...revisionDraft, reason: event.target.value })} className={`${inputClass} mt-1`} /></label>
              <label className="flex items-start gap-2 text-xs text-amber-800 sm:col-span-2"><input type="checkbox" checked={revisionDraft.confirmContingency} onChange={(event) => setRevisionDraft({ ...revisionDraft, confirmContingency: event.target.checked })} />I reviewed the configurable contingency warning. This does not permit exceeding available collected funding.</label>
              <button disabled={busy} className="rounded-xl bg-cyan-800 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">Submit revision for approval</button>
            </form>
          </section>
        </div>}

        {loading && <div className="fixed bottom-5 right-5 rounded-xl bg-white px-4 py-2 text-xs font-bold text-slate-600 shadow-lg"><RefreshCw className="mr-2 inline animate-spin" size={14} />Loading budget records…</div>}
      </main>
    </div>
  </div>;
}
