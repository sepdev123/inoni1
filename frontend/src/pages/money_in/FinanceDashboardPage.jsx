import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CircleDollarSign, GraduationCap, LoaderCircle, RefreshCw } from 'lucide-react';
import api from '../../lib/api';

const SCHOOL_FEES_ROLES = ['admin', 'dos', 'accountant', 'parent'];
const money = (amount) => `${Number(amount || 0).toLocaleString()} RWF`;

function currentAcademicYear(date = new Date()) {
  const year = date.getFullYear() - (date.getMonth() < 6 ? 1 : 0);
  return `${year}/${year + 1}`;
}

function SchoolFeesChart({ title, expected, paid, futureUse, chartMode }) {
  const expectedAmount = Math.max(Number(expected) || 0, 0);
  const paidAmount = Math.max(Number(paid) || 0, 0);
  const futureUseAmount = Math.max(Number(futureUse) || 0, 0);
  const termIncome = paidAmount - futureUseAmount;
  const termIncomePercent = expectedAmount > 0
    ? Math.min((termIncome / expectedAmount) * 100, 100)
    : 0;
  const paidPercent = expectedAmount > 0
    ? Math.min((paidAmount / expectedAmount) * 100, 100)
    : 0;
  const outstanding = Math.max(expectedAmount - (paidAmount - futureUseAmount), 0);
  const rows = [
    { label: 'Expected', amount: expectedAmount, color: '#2563eb', percent: expectedAmount > 0 ? 100 : 0 },
    { label: 'Paid', amount: paidAmount, color: '#059669', percent: paidPercent },
    { label: 'Future use', amount: futureUseAmount, color: '#f59e0b', percent: expectedAmount > 0 ? Math.min((futureUseAmount / expectedAmount) * 100, 100) : 0 },
    { label: 'This term income', amount: termIncome, color: '#0891b2', percent: termIncomePercent },
    { label: 'Outstanding', amount: outstanding, color: '#f43f5e', percent: expectedAmount > 0 ? Math.min((outstanding / expectedAmount) * 100, 100) : 0 },
  ];
  const titleId = `${title.toLowerCase().replace(/\s+/g, '-')}-chart-title`;

  return <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-[0_12px_32px_rgba(15,23,42,0.06)] sm:p-7" aria-labelledby={titleId}>
    <div className="mb-6 flex items-center gap-3">
      <span className="grid h-11 w-11 place-items-center rounded-xl bg-blue-50 text-blue-800"><CircleDollarSign size={21} /></span>
      <div><h2 id={titleId} className="font-display text-lg font-extrabold text-slate-900">{title}</h2><p className="mt-1 text-xs text-slate-500">Expected, paid and outstanding balances · {chartMode === 'donut' ? 'Donut chart' : 'Bar graph'}</p></div>
    </div>
    <div role="img" aria-label={`${title}: expected ${money(expectedAmount)}, paid ${money(paidAmount)}, future use ${money(futureUseAmount)}, this term income ${money(termIncome)}, outstanding ${money(outstanding)}`}>
      {chartMode === 'donut'
        ? <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
          {rows.map(({ label, amount, color, percent }) => (
            <div key={label} className="flex flex-col items-center gap-3 text-center">
              <div
                className="grid h-32 w-32 place-items-center rounded-full"
                style={{
                  background: label === 'Paid'
                    ? `conic-gradient(#0891b2 0% ${termIncomePercent}%, #f59e0b ${termIncomePercent}% ${paidPercent}%, #e2e8f0 ${paidPercent}% 100%)`
                    : `conic-gradient(${color} ${percent}%, #e2e8f0 ${percent}% 100%)`,
                }}
                aria-label={`${label}: ${money(amount)}, ${Math.round(percent)}% of expected`}
              >
                <div className="grid h-24 w-24 place-items-center rounded-full bg-white px-2 shadow-inner">
                  <span className="break-all text-sm font-extrabold tabular-nums text-slate-900">{money(amount)}</span>
                </div>
              </div>
              <div>
                <p className="text-sm font-bold text-slate-800">{label}</p>
                <p className="mt-1 text-xs font-medium text-slate-500">{Math.round(percent)}% of expected</p>
              </div>
            </div>
          ))}
        </div>
        : <div className="space-y-5">
          {rows.map(({ label, amount, color, percent }) => (
            <div key={label}>
              <div className="mb-2 flex items-center justify-between gap-3 text-sm">
                <span className="font-semibold text-slate-700">{label}</span>
                <span className="text-right font-extrabold tabular-nums text-slate-900">{money(amount)}<span className="ml-2 text-xs font-medium text-slate-500">{Math.round(percent)}%</span></span>
              </div>
              <div className="h-3 overflow-hidden rounded-full bg-slate-100">
                {label === 'Paid'
                  ? <div className="flex h-full transition-[width] duration-700" style={{ width: `${paidPercent}%` }}>
                    <div className="h-full bg-cyan-600 transition-[width] duration-700" style={{ width: `${paidPercent > 0 ? (termIncomePercent / paidPercent) * 100 : 0}%` }} />
                    <div className="h-full bg-amber-500 transition-[width] duration-700" style={{ width: `${paidPercent > 0 ? (Math.max(paidPercent - termIncomePercent, 0) / paidPercent) * 100 : 0}%` }} />
                  </div>
                  : <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${percent}%`, backgroundColor: color }} />}
              </div>
            </div>
          ))}
        </div>}
    </div>
    {futureUseAmount > 0 && <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">Future use of {money(futureUseAmount)} is removed from Paid before calculating Outstanding.</p>}
  </section>;
}

export default function FinanceDashboardPage({ user }) {
  const [fees, setFees] = useState(null);
  const [feedingFees, setFeedingFees] = useState(null);
  const [transportFees, setTransportFees] = useState(null);
  const [uniformFees, setUniformFees] = useState(null);
  const [materialFees, setMaterialFees] = useState(null);
  const [loading, setLoading] = useState(true);
  const [feedingLoading, setFeedingLoading] = useState(true);
  const [transportLoading, setTransportLoading] = useState(true);
  const [uniformLoading, setUniformLoading] = useState(true);
  const [materialLoading, setMaterialLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedingError, setFeedingError] = useState('');
  const [transportError, setTransportError] = useState('');
  const [uniformError, setUniformError] = useState('');
  const [materialError, setMaterialError] = useState('');
  const [chartMode, setChartMode] = useState('donut');
  const canViewSchoolFees = SCHOOL_FEES_ROLES.includes(user?.role);
  const academicYear = currentAcademicYear();

  useEffect(() => {
    const interval = window.setInterval(() => {
      setChartMode((current) => current === 'donut' ? 'bar' : 'donut');
    }, 120000);
    return () => window.clearInterval(interval);
  }, []);

  const loadSchoolFees = useCallback(async () => {
    const [invoicesResponse, paymentsResponse, settingsResponse, studentsResponse] = await Promise.all([
      api.get('/finance/invoices'),
      api.get('/finance/payments'),
      api.get('/finance/fee-settings', { params: { academicYear } }),
      api.get('/students'),
    ]);
    const invoices = invoicesResponse.data.invoices || [];
    const payments = paymentsResponse.data.payments || [];
    const students = studentsResponse.data.students || [];
    const feeSettings = Object.fromEntries((settingsResponse.data.settings || []).map((setting) => [
      setting.className,
      Number(setting.amount),
    ]));
    const isParent = user?.role === 'parent';
    const classes = new Set(students.map((student) => student.className || 'Unassigned'));
    const expectedByStudent = new Map();

    for (const className of classes) {
      const classStudents = students.filter((student) => (student.className || 'Unassigned') === className);
      for (const student of classStudents) {
        const configuredAmount = Number(feeSettings[className] || 0);
        const studentExpected = configuredAmount > 0
          ? configuredAmount
          : isParent
            ? invoices
              .filter((invoice) => invoice.studentId === student.id)
              .reduce((invoiceTotal, invoice) => invoiceTotal + Number(invoice.amount || 0), 0)
            : 0;
        expectedByStudent.set(student.id, studentExpected);
      }
    }

    const studentIds = new Set(students.map((student) => student.id));
    const paidByStudent = new Map();
    for (const payment of payments) {
      if (!studentIds.has(payment.studentId)) continue;
      paidByStudent.set(
        payment.studentId,
        (paidByStudent.get(payment.studentId) || 0) + Number(payment.amount || 0),
      );
    }
    const expected = [...expectedByStudent.values()].reduce((sum, amount) => sum + amount, 0);
    const paid = [...paidByStudent.values()].reduce((sum, amount) => sum + amount, 0);
    const futureUse = [...expectedByStudent.entries()].reduce((sum, [studentId, studentExpected]) => (
      sum + Math.max((paidByStudent.get(studentId) || 0) - studentExpected, 0)
    ), 0);
    return { expected, paid, futureUse };
  }, [academicYear, user?.role]);

  const loadSchoolFeeding = useCallback(async () => {
    if (user?.role === 'parent') {
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kigali' }).format(new Date());
      const { data } = await api.get('/feeding/parent', { params: { from: today, to: today } });
      const children = data.children || [];
      return {
        expected: children.reduce((sum, child) => sum + Number(child.expected || 0), 0),
        paid: children.reduce((sum, child) => sum + Number(child.paid || 0), 0),
        futureUse: children.reduce((sum, child) => sum + Number(child.futureUse || 0), 0),
      };
    }

    const [paymentsResponse, settingsResponse, studentsResponse] = await Promise.all([
      api.get('/feeding/finance/payments'),
      api.get('/feeding/finance/settings'),
      api.get('/feeding/finance/students'),
    ]);
    const payments = paymentsResponse.data.payments || [];
    const settings = settingsResponse.data.settings || [];
    const students = studentsResponse.data.students || [];
    const expectedByStudent = new Map(students.map((student) => {
      const className = student.className || 'Unassigned';
      const studentSetting = settings.find((setting) => setting.scope === 'student'
        && Number(setting.studentId) === Number(student.id)
        && setting.academicYear === academicYear);
      const classSetting = settings.find((setting) => setting.scope === 'class'
        && setting.className === className
        && setting.academicYear === academicYear);
      return [student.id, Number(studentSetting?.amount || classSetting?.amount || 0)];
    }));
    const paidByStudent = new Map();
    for (const payment of payments) {
      const studentId = Number(payment.studentId);
      paidByStudent.set(studentId, (paidByStudent.get(studentId) || 0) + Number(payment.amount || 0));
    }
    const expected = [...expectedByStudent.values()].reduce((sum, amount) => sum + amount, 0);
    const paid = [...paidByStudent.values()].reduce((sum, amount) => sum + amount, 0);
    const futureUse = [...expectedByStudent.entries()].reduce((sum, [studentId, studentExpected]) => (
      sum + Math.max((paidByStudent.get(Number(studentId)) || 0) - studentExpected, 0)
    ), 0);
    return { expected, paid, futureUse };
  }, [academicYear, user?.role]);

  const loadTransportFees = useCallback(async () => {
    const { data } = await api.get('/transport/finance');
    const students = data.students || [];
    const invoices = data.invoices || [];
    const payments = data.payments || [];
    const settings = data.settings || [];
    const isManager = ['admin', 'school_admin', 'school_director', 'dos', 'accountant'].includes(user?.role);
    const expectedByStudent = new Map(students.map((student) => {
      let expected = 0;
      if (!isManager) {
        expected = invoices
          .filter((invoice) => Number(invoice.studentId) === Number(student.id))
          .reduce((sum, invoice) => sum + Number(invoice.amount || 0), 0);
      } else {
        const studentSetting = settings.find((setting) => setting.scope === 'student'
          && Number(setting.studentId) === Number(student.id)
          && setting.academicYear === academicYear);
        const classSetting = settings.find((setting) => setting.scope === 'class'
          && setting.className === (student.className || 'Unassigned')
          && setting.academicYear === academicYear);
        expected = Number(studentSetting?.amount || classSetting?.amount || 0);
      }
      return [Number(student.id), expected];
    }));
    const paidByStudent = new Map();
    for (const payment of payments) {
      const studentId = Number(payment.studentId);
      paidByStudent.set(studentId, (paidByStudent.get(studentId) || 0) + Number(payment.amount || 0));
    }
    const expected = [...expectedByStudent.values()].reduce((sum, amount) => sum + amount, 0);
    const paid = [...paidByStudent.values()].reduce((sum, amount) => sum + amount, 0);
    const futureUse = [...expectedByStudent.entries()].reduce((sum, [studentId, studentExpected]) => (
      sum + Math.max((paidByStudent.get(studentId) || 0) - studentExpected, 0)
    ), 0);
    return { expected, paid, futureUse };
  }, [academicYear, user?.role]);

  const loadUniformFees = useCallback(async () => {
    const { data } = await api.get('/uniform-finance');
    const students = data.students || [];
    const invoices = data.invoices || [];
    const payments = data.payments || [];
    const settings = data.settings || [];
    const isManager = ['admin', 'super_admin', 'school_admin', 'school_director', 'dos', 'accountant'].includes(user?.role);
    const expectedByStudent = new Map(students.map((student) => {
      const studentSetting = settings.find((setting) => setting.scope === 'student'
        && Number(setting.studentId) === Number(student.id)
        && setting.academicYear === academicYear);
      const classSetting = settings.find((setting) => setting.scope === 'class'
        && setting.className === (student.className || 'Unassigned')
        && setting.academicYear === academicYear);
      let expected = Number((studentSetting || classSetting)?.amount || 0);
      if (!isManager && !studentSetting && !classSetting) {
        expected = invoices
          .filter((invoice) => Number(invoice.studentId) === Number(student.id))
          .reduce((sum, invoice) => sum + Number(invoice.amount || 0), 0);
      }
      return [Number(student.id), expected];
    }));
    const paidByStudent = new Map();
    for (const payment of payments) {
      const studentId = Number(payment.studentId);
      paidByStudent.set(studentId, (paidByStudent.get(studentId) || 0) + Number(payment.amount || 0));
    }
    const expected = [...expectedByStudent.values()].reduce((sum, amount) => sum + amount, 0);
    const paid = [...paidByStudent.values()].reduce((sum, amount) => sum + amount, 0);
    const futureUse = [...expectedByStudent.entries()].reduce((sum, [studentId, studentExpected]) => (
      sum + Math.max((paidByStudent.get(studentId) || 0) - studentExpected, 0)
    ), 0);
    return { expected, paid, futureUse };
  }, [academicYear, user?.role]);

  const loadMaterialFees = useCallback(async () => {
    const { data } = await api.get('/material-finance');
    const students = data.students || [];
    const invoices = data.invoices || [];
    const payments = data.payments || [];
    const settings = data.settings || [];
    const isManager = ['admin', 'super_admin', 'school_admin', 'school_director', 'dos', 'accountant'].includes(user?.role);
    const expectedByStudent = new Map(students.map((student) => {
      const studentSetting = settings.find((setting) => setting.scope === 'student'
        && Number(setting.studentId) === Number(student.id)
        && setting.academicYear === academicYear);
      const classSetting = settings.find((setting) => setting.scope === 'class'
        && setting.className === (student.className || 'Unassigned')
        && setting.academicYear === academicYear);
      let expected = Number((studentSetting || classSetting)?.amount || 0);
      if (!isManager && !studentSetting && !classSetting) {
        expected = invoices
          .filter((invoice) => Number(invoice.studentId) === Number(student.id))
          .reduce((sum, invoice) => sum + Number(invoice.amount || 0), 0);
      }
      return [Number(student.id), expected];
    }));
    const paidByStudent = new Map();
    for (const payment of payments) {
      const studentId = Number(payment.studentId);
      paidByStudent.set(studentId, (paidByStudent.get(studentId) || 0) + Number(payment.amount || 0));
    }
    const expected = [...expectedByStudent.values()].reduce((sum, amount) => sum + amount, 0);
    const paid = [...paidByStudent.values()].reduce((sum, amount) => sum + amount, 0);
    const futureUse = [...expectedByStudent.entries()].reduce((sum, [studentId, studentExpected]) => (
      sum + Math.max((paidByStudent.get(studentId) || 0) - studentExpected, 0)
    ), 0);
    return { expected, paid, futureUse };
  }, [academicYear, user?.role]);

  useEffect(() => {
    if (!canViewSchoolFees) return undefined;
    let active = true;
    loadSchoolFees()
      .then((summary) => {
        if (active) {
          setFees(summary);
          setError('');
        }
      })
      .catch((loadError) => {
        if (active) setError(loadError.response?.data?.error || loadError.message || 'Could not load School Fees data.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [canViewSchoolFees, loadSchoolFees]);

  useEffect(() => {
    if (!canViewSchoolFees) return undefined;
    let active = true;
    loadSchoolFeeding()
      .then((summary) => {
        if (active) {
          setFeedingFees(summary);
          setFeedingError('');
        }
      })
      .catch((loadError) => {
        if (active) setFeedingError(loadError.response?.data?.error || loadError.message || 'Could not load School Feeding data.');
      })
      .finally(() => { if (active) setFeedingLoading(false); });
    return () => { active = false; };
  }, [canViewSchoolFees, loadSchoolFeeding]);

  useEffect(() => {
    if (!canViewSchoolFees) return undefined;
    let active = true;
    loadTransportFees()
      .then((summary) => {
        if (active) {
          setTransportFees(summary);
          setTransportError('');
        }
      })
      .catch((loadError) => {
        if (active) setTransportError(loadError.response?.data?.error || loadError.message || 'Could not load Transport data.');
      })
      .finally(() => { if (active) setTransportLoading(false); });
    return () => { active = false; };
  }, [canViewSchoolFees, loadTransportFees]);

  useEffect(() => {
    if (!canViewSchoolFees) return undefined;
    let active = true;
    loadUniformFees()
      .then((summary) => {
        if (active) {
          setUniformFees(summary);
          setUniformError('');
        }
      })
      .catch((loadError) => {
        if (active) setUniformError(loadError.response?.data?.error || loadError.message || 'Could not load School Uniform data.');
      })
      .finally(() => { if (active) setUniformLoading(false); });
    return () => { active = false; };
  }, [canViewSchoolFees, loadUniformFees]);

  useEffect(() => {
    if (!canViewSchoolFees) return undefined;
    let active = true;
    loadMaterialFees()
      .then((summary) => {
        if (active) {
          setMaterialFees(summary);
          setMaterialError('');
        }
      })
      .catch((loadError) => {
        if (active) setMaterialError(loadError.response?.data?.error || loadError.message || 'Could not load School Material data.');
      })
      .finally(() => { if (active) setMaterialLoading(false); });
    return () => { active = false; };
  }, [canViewSchoolFees, loadMaterialFees]);

  const refreshSchoolFees = async () => {
    setLoading(true);
    setError('');
    try {
      setFees(await loadSchoolFees());
    } catch (loadError) {
      setError(loadError.response?.data?.error || loadError.message || 'Could not load School Fees data.');
    } finally {
      setLoading(false);
    }
  };

  const refreshSchoolFeeding = async () => {
    setFeedingLoading(true);
    setFeedingError('');
    try {
      setFeedingFees(await loadSchoolFeeding());
    } catch (loadError) {
      setFeedingError(loadError.response?.data?.error || loadError.message || 'Could not load School Feeding data.');
    } finally {
      setFeedingLoading(false);
    }
  };

  const refreshTransportFees = async () => {
    setTransportLoading(true);
    setTransportError('');
    try {
      setTransportFees(await loadTransportFees());
    } catch (loadError) {
      setTransportError(loadError.response?.data?.error || loadError.message || 'Could not load Transport data.');
    } finally {
      setTransportLoading(false);
    }
  };

  const refreshUniformFees = async () => {
    setUniformLoading(true);
    setUniformError('');
    try {
      setUniformFees(await loadUniformFees());
    } catch (loadError) {
      setUniformError(loadError.response?.data?.error || loadError.message || 'Could not load School Uniform data.');
    } finally {
      setUniformLoading(false);
    }
  };

  const refreshMaterialFees = async () => {
    setMaterialLoading(true);
    setMaterialError('');
    try {
      setMaterialFees(await loadMaterialFees());
    } catch (loadError) {
      setMaterialError(loadError.response?.data?.error || loadError.message || 'Could not load School Material data.');
    } finally {
      setMaterialLoading(false);
    }
  };

  return (
    <div className="finance-dashboard-page mx-auto w-full max-w-7xl space-y-7 p-4 sm:p-8">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] p-6 text-white shadow-xl sm:p-8">
        <div className="pointer-events-none absolute -right-12 -top-16 h-60 w-60 rounded-full border-[36px] border-white/5" />
        <div className="relative flex items-center gap-4">
          <div className="grid h-16 w-16 place-items-center rounded-2xl border border-white/15 bg-white/10 text-teal-100"><GraduationCap size={30} /></div>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-200">Finance workspace</p>
            <h1 className="mt-2 font-display text-3xl font-bold sm:text-4xl">Finance Dashboard</h1>
            <p className="mt-3 text-base leading-7 text-slate-200">Choose a school finance section to view and manage its records.</p>
          </div>
        </div>
      </section>
      {canViewSchoolFees && <section className="space-y-4">
        {error && <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><AlertTriangle size={16} />{error}</div>}
        <div className="flex justify-end">
          <button type="button" onClick={() => void refreshSchoolFees()} disabled={loading} aria-label="Refresh School Fees chart" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 text-slate-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-50"><RefreshCw size={16} className={loading ? 'animate-spin' : ''} /></button>
        </div>
        {loading && !fees
          ? <div className="grid min-h-48 place-items-center rounded-3xl border border-slate-200 bg-white"><LoaderCircle className="animate-spin text-blue-800" /></div>
          : fees && <SchoolFeesChart title="School Fees" expected={fees.expected} paid={fees.paid} futureUse={fees.futureUse} chartMode={chartMode} />}
        {feedingError && <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><AlertTriangle size={16} />{feedingError}</div>}
        {feedingLoading && !feedingFees
          ? <div className="grid min-h-48 place-items-center rounded-3xl border border-slate-200 bg-white"><LoaderCircle className="animate-spin text-blue-800" /></div>
          : feedingFees && <SchoolFeesChart title="School Feeding" expected={feedingFees.expected} paid={feedingFees.paid} futureUse={feedingFees.futureUse} chartMode={chartMode} />}
        <div className="flex justify-end">
          <button type="button" onClick={() => void refreshSchoolFeeding()} disabled={feedingLoading} aria-label="Refresh School Feeding chart" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 text-slate-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-50"><RefreshCw size={16} className={feedingLoading ? 'animate-spin' : ''} /></button>
        </div>
        {transportError && <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><AlertTriangle size={16} />{transportError}</div>}
        {transportLoading && !transportFees
          ? <div className="grid min-h-48 place-items-center rounded-3xl border border-slate-200 bg-white"><LoaderCircle className="animate-spin text-blue-800" /></div>
          : transportFees && <SchoolFeesChart title="Transport" expected={transportFees.expected} paid={transportFees.paid} futureUse={transportFees.futureUse} chartMode={chartMode} />}
        <div className="flex justify-end">
          <button type="button" onClick={() => void refreshTransportFees()} disabled={transportLoading} aria-label="Refresh Transport chart" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 text-slate-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-50"><RefreshCw size={16} className={transportLoading ? 'animate-spin' : ''} /></button>
        </div>
        {uniformError && <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><AlertTriangle size={16} />{uniformError}</div>}
        {uniformLoading && !uniformFees
          ? <div className="grid min-h-48 place-items-center rounded-3xl border border-slate-200 bg-white"><LoaderCircle className="animate-spin text-blue-800" /></div>
          : uniformFees && <SchoolFeesChart title="School Uniform" expected={uniformFees.expected} paid={uniformFees.paid} futureUse={uniformFees.futureUse} chartMode={chartMode} />}
        <div className="flex justify-end">
          <button type="button" onClick={() => void refreshUniformFees()} disabled={uniformLoading} aria-label="Refresh School Uniform chart" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 text-slate-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-50"><RefreshCw size={16} className={uniformLoading ? 'animate-spin' : ''} /></button>
        </div>
        {materialError && <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><AlertTriangle size={16} />{materialError}</div>}
        {materialLoading && !materialFees
          ? <div className="grid min-h-48 place-items-center rounded-3xl border border-slate-200 bg-white"><LoaderCircle className="animate-spin text-blue-800" /></div>
          : materialFees && <SchoolFeesChart title="School Material" expected={materialFees.expected} paid={materialFees.paid} futureUse={materialFees.futureUse} chartMode={chartMode} />}
        <div className="flex justify-end">
          <button type="button" onClick={() => void refreshMaterialFees()} disabled={materialLoading} aria-label="Refresh School Material chart" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 text-slate-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-50"><RefreshCw size={16} className={materialLoading ? 'animate-spin' : ''} /></button>
        </div>
      </section>}
    </div>
  );
}