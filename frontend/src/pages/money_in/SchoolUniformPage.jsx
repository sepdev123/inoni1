import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, BarChart3, Boxes, FileText, Landmark, Plus, Printer, RefreshCw, TrendingDown, TrendingUp, Users, WalletCards } from 'lucide-react';
import InventoryPage from '../InventoryPage';
import OverviewMetricCard from '../../components/OverviewMetricCard';
import api from '../../lib/api';
import { notifyToast } from '../../lib/toastEvents';

const MANAGER_ROLES = ['school_admin', 'super_admin', 'school_director', 'dos', 'accountant'];
const money = (value) => `${Number(value || 0).toLocaleString()} RWF`;

function requestErrorMessage(requestError, fallback) {
  const responseError = requestError.response?.data?.error;
  const details = requestError.response
    ? ` (HTTP ${requestError.response.status})`
    : requestError.message
      ? ` (${requestError.message})`
      : '';
  return `${responseError || fallback}${details}`;
}

function feePaymentStatus(expected, paid) {
  const expectedAmount = Number(expected || 0);
  const paidAmount = Number(paid || 0);
  if (expectedAmount <= 0) return 'Unpaid';
  if (paidAmount >= expectedAmount) return 'Paid';
  return paidAmount > 0 ? 'Partial' : 'Unpaid';
}

function currentAcademicYear() {
  const date = new Date();
  const year = date.getFullYear() - (date.getMonth() < 6 ? 1 : 0);
  return `${year}/${year + 1}`;
}

function Metric({ title, value, icon, tone }) {
  const Icon = () => icon;
  return <OverviewMetricCard label={title} value={value} icon={Icon} tone={tone} />;
}

function Table({ columns, rows, empty }) {
  if (!rows.length) return <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center text-xs text-slate-500">{empty}</div>;
  return <div className="overflow-x-auto rounded-2xl border border-cyan-100 bg-white shadow-sm"><table className="w-full min-w-[700px] text-left text-sm">
    <thead className="bg-cyan-50 text-xs uppercase tracking-wide text-cyan-950"><tr><th className="px-4 py-4 font-bold">No.</th>{columns.map(([key, label]) => <th key={key} className="px-4 py-4 font-bold">{label}</th>)}</tr></thead>
    <tbody className="divide-y divide-slate-100">{rows.map((row, index) => <tr key={row.rowKey ?? row.id ?? index} className={`transition hover:bg-cyan-50 ${index % 2 === 0 ? 'bg-cyan-50/40' : ''}`}><td className="whitespace-nowrap px-4 py-4 font-bold text-cyan-800">{index + 1}</td>{columns.map(([key, _label, render]) => <td key={key} className="px-4 py-4 align-middle text-slate-700">{render ? render(row) : row[key] ?? '—'}</td>)}</tr>)}</tbody>
  </table></div>;
}

export default function SchoolUniformPage({ user, t, onBack, category, title }) {
  const canManage = MANAGER_ROLES.includes(user?.role);
  const financeEndpoint = category === 'School Uniform' ? '/uniform-finance' : '/material-finance';
  const chargeLabel = category === 'School Uniform' ? 'uniform' : 'school material';
  const [view, setView] = useState('finance');
  const [data, setData] = useState({ students: [], settings: [], invoices: [], payments: [] });
  const [year, setYear] = useState(currentAcademicYear);
  const [form, setForm] = useState({ scope: 'class', className: '', studentId: '', amount: '', academicYear: currentAcademicYear() });
  const [recordType, setRecordType] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [selectedClass, setSelectedClass] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async (expectedSetting, quiet = false) => {
    setLoading(true);
    try {
      const { data: result } = await api.get(financeEndpoint, { toastDisabled: true });
      if (!result || !Array.isArray(result.students) || !Array.isArray(result.settings)
        || !Array.isArray(result.invoices) || !Array.isArray(result.payments)) {
        throw new Error('The finance response is incomplete. Please refresh and try again.');
      }
      if (expectedSetting && !result.settings.some((setting) => (
        setting.scope === expectedSetting.scope
        && setting.academicYear === expectedSetting.academicYear
        && (expectedSetting.scope === 'student'
          ? Number(setting.studentId) === Number(expectedSetting.studentId)
          : setting.className === expectedSetting.className)
        && Number(setting.amount) === Number(expectedSetting.amount)
      ))) {
        throw new Error('The saved fee setting was not returned by the finance refresh.');
      }
      setData({
        students: result.students,
        settings: result.settings,
        invoices: result.invoices,
        payments: result.payments,
      });
      return { ok: true };
    } catch (requestError) {
      const message = requestErrorMessage(requestError, `Unable to load school ${chargeLabel} finance.`);
      if (!quiet) notifyToast(message, 'error');
      return { ok: false, error: message };
    } finally {
      setLoading(false);
    }
  }, [financeEndpoint, chargeLabel]);

  useEffect(() => {
    let active = true;
    api.get(financeEndpoint, { toastDisabled: true })
      .then(({ data: result }) => {
        if (!active) return;
        if (!result || !Array.isArray(result.students) || !Array.isArray(result.settings)
          || !Array.isArray(result.invoices) || !Array.isArray(result.payments)) {
          throw new Error('The finance response is incomplete. Please refresh and try again.');
        }
        setData({
          students: result.students,
          settings: result.settings,
          invoices: result.invoices,
          payments: result.payments,
        });
      })
      .catch((requestError) => {
        if (active) notifyToast(requestErrorMessage(requestError, `Unable to load school ${chargeLabel} finance.`), 'error');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [financeEndpoint, chargeLabel]);

  const classes = useMemo(() => [...new Set(data.students.map((student) => student.className || 'Unassigned'))].sort(), [data.students]);
  const feeForStudent = (student, className = student.className || 'Unassigned') => {
    const personal = data.settings.find((setting) => setting.scope === 'student' && Number(setting.studentId) === Number(student.id) && setting.academicYear === year);
    const classSetting = data.settings.find((setting) => setting.scope === 'class' && setting.className === className && setting.academicYear === year);
    if (personal || classSetting) return Number((personal || classSetting).amount || 0);
    if (canManage) return 0;
    return data.invoices
      .filter((invoice) => Number(invoice.studentId) === Number(student.id))
      .reduce((sum, invoice) => sum + Number(invoice.amount || 0), 0);
  };
  const summaries = classes.map((className) => {
    const students = data.students.filter((student) => (student.className || 'Unassigned') === className);
    const ids = new Set(students.map((student) => Number(student.id)));
    const expected = students.reduce((sum, student) => sum + feeForStudent(student, className), 0);
    const paid = data.payments.filter((payment) => ids.has(Number(payment.studentId))).reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
    const invoiced = data.invoices.filter((invoice) => ids.has(Number(invoice.studentId))).reduce((sum, invoice) => sum + Number(invoice.amount || 0), 0);
    const futureUse = students.reduce((sum, student) => {
      const studentPaid = data.payments
        .filter((payment) => Number(payment.studentId) === Number(student.id))
        .reduce((studentTotal, payment) => studentTotal + Number(payment.amount || 0), 0);
      return sum + Math.max(studentPaid - feeForStudent(student, className), 0);
    }, 0);
    return { className, students, expected, paid, invoiced, futureUse, outstanding: Math.max(expected - paid, 0) };
  });
  const totals = {
    expected: summaries.reduce((sum, item) => sum + item.expected, 0),
    paid: data.payments.reduce((sum, item) => sum + Number(item.amount || 0), 0),
    outstanding: summaries.reduce((sum, item) => sum + item.outstanding, 0),
    invoiced: data.invoices.reduce((sum, item) => sum + Number(item.amount || 0), 0),
    futureUse: summaries.reduce((sum, item) => sum + item.futureUse, 0),
  };

  const act = async (request, fallback, onSaved) => {
    setBusy(true);
    try {
      const { data: result } = await request();
      const expectedSetting = onSaved?.(result);
      const refreshResult = await load(result?.setting || expectedSetting, true);
      if (!refreshResult.ok) {
        notifyToast(`The record was saved, but Expected ${chargeLabel} fees could not be refreshed. ${refreshResult.error}`, 'error');
        return false;
      }
      notifyToast(result?.message || `${title || chargeLabel} finance record saved.`);
      return true;
    } catch (requestError) {
      notifyToast(requestErrorMessage(requestError, fallback), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveFee = async (event) => {
    event.preventDefault();
    const payload = {
      scope: form.scope,
      className: form.className,
      studentId: form.scope === 'student' ? Number(form.studentId) : undefined,
      amount: Number(form.amount),
      academicYear: form.academicYear.trim(),
    };
    if (!payload.className || !payload.academicYear || !Number.isFinite(payload.amount) || payload.amount <= 0 || (payload.scope === 'student' && !payload.studentId)) {
      notifyToast(`Select a class or student, academic year and positive ${chargeLabel} fee.`, 'error');
      return;
    }
    if (await act(
      () => api.put(`${financeEndpoint}/settings`, payload, { toastDisabled: true }),
      `Unable to save ${chargeLabel} fee setting.`,
      (result) => {
        setYear(payload.academicYear);
        setData((current) => ({
          ...current,
          settings: [
            ...current.settings.filter((setting) => !(
              setting.scope === payload.scope
              && setting.academicYear === payload.academicYear
              && (payload.scope === 'student'
                ? Number(setting.studentId) === Number(payload.studentId)
                : setting.className === payload.className)
            )),
            {
              ...payload,
              id: result?.setting?.id,
              studentId: payload.scope === 'student' ? payload.studentId : null,
            },
          ],
        }));
        return payload;
      },
    )) {
      setShowSettings(false);
      setForm((current) => ({ ...current, scope: 'class', className: '', studentId: '', amount: '' }));
    }
  };

  const saveRecord = async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    const invoice = recordType === 'invoice';
    const payload = invoice ? {
      studentId: Number(values.studentId), invoiceNumber: values.invoiceNumber,
      description: values.description, amount: Number(values.amount), dueDate: values.dueDate,
    } : {
      studentId: Number(values.studentId), amount: Number(values.amount), reference: values.reference,
    };
    if (!payload.studentId || !Number.isFinite(payload.amount) || payload.amount <= 0) {
      notifyToast('Choose a student and enter a positive amount.', 'error');
      return;
    }
    if (await act(() => api.post(`${financeEndpoint}/${invoice ? 'invoices' : 'payments'}`, payload, { toastDisabled: true }), `Unable to save ${chargeLabel} ${recordType}.`)) setRecordType('');
  };

  if (view === 'inventory') return <div className="space-y-4">
    <button type="button" onClick={() => setView('finance')} className="rounded-xl border border-cyan-200 bg-white px-4 py-2.5 text-xs font-bold text-cyan-800 hover:bg-cyan-50"><ArrowLeft size={15} className="mr-2 inline" />Back to {title} Finance</button>
    <InventoryPage user={user} t={t} onBack={() => setView('finance')} initialCategory={category} workspaceTitle={`${title} inventory`} />
  </div>;

  const selected = summaries.find((item) => item.className === selectedClass);
  return <div className="school-supply-page space-y-6 px-4 pb-8 sm:px-6">
    <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-cyan-800 transition hover:text-cyan-950"><ArrowLeft size={17} />{t.overview}</button>
    <section className="inoni-page-heading relative overflow-hidden rounded-3xl p-6 text-white shadow-xl sm:p-8"><div className="pointer-events-none absolute -right-12 -top-16 h-60 w-60 rounded-full border-[36px] border-white/5" /><div className="relative flex flex-col justify-between gap-5 md:flex-row md:items-end"><div className="flex items-center gap-4"><div className="inoni-page-heading-icon grid h-16 w-16 shrink-0 place-items-center rounded-2xl"><Landmark size={30} /></div><div><p className="inoni-page-heading-eyebrow">Forever King Academy</p><h1 className="inoni-page-heading-title font-display">{title} dashboard</h1><p className="inoni-page-heading-description max-w-2xl">Track {chargeLabel} fees, payments, invoices and student balances.</p></div></div><div className="flex flex-wrap gap-2"><label className="rounded-xl border border-white/10 bg-white/10 px-3 py-2 text-xs font-bold text-white">Academic year<input value={year} maxLength={20} onChange={(event) => { setYear(event.target.value); setForm((current) => ({ ...current, academicYear: event.target.value })); }} className="mt-1 block w-36 rounded-lg border border-white/20 bg-white px-3 py-2 text-sm text-slate-800" /></label><button type="button" onClick={() => void load()} className="inline-flex items-center gap-2 rounded-xl border border-white/20 px-4 py-3 text-sm font-bold text-white transition hover:bg-white/10"><RefreshCw size={17} className={loading ? 'animate-spin' : ''} />Refresh</button><button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-xl border border-white/20 px-4 py-3 text-sm font-bold text-white transition hover:bg-white/10"><Printer size={17} />Print</button></div></div></section>
    {canManage && <div className="school-supply-actions flex flex-wrap gap-2 rounded-2xl border border-cyan-100 bg-white p-3 shadow-sm"><button type="button" onClick={() => { setShowSettings((current) => !current); setRecordType(''); }} className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-cyan-800 shadow-sm ring-1 ring-cyan-100"><Plus size={17} />Setting {title.toLowerCase()}</button><button type="button" onClick={() => { setRecordType('payment'); setShowSettings(false); }} className="inline-flex items-center gap-2 rounded-xl bg-[#147c8f] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#106c7d]"><Plus size={17} />Record payment</button><button type="button" onClick={() => { setRecordType('invoice'); setShowSettings(false); }} className="inline-flex items-center gap-2 rounded-xl border border-cyan-200 bg-white px-4 py-3 text-sm font-bold text-cyan-900 hover:bg-cyan-50"><Plus size={17} />Create invoice</button><button type="button" onClick={() => setView('inventory')} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50"><Boxes size={17} />{title} inventory</button></div>}
    {canManage && showSettings && <form onSubmit={saveFee} className="rounded-2xl border border-cyan-100 bg-cyan-50/50 p-5"><div className="mb-4"><h2 className="font-display text-lg font-bold text-slate-800">{title} fee setup</h2><p className="mt-1 text-xs text-slate-500">Set one amount for all students in a class or a fee for an individual student.</p></div><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
      <select required value={form.className} onChange={(event) => setForm((current) => ({ ...current, className: event.target.value, studentId: '' }))} className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs"><option value="">Select class</option>{classes.map((className) => <option key={className} value={className}>{className}</option>)}</select>
      <select value={form.scope} onChange={(event) => setForm((current) => ({ ...current, scope: event.target.value, studentId: '' }))} className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs"><option value="class">All students in class</option><option value="student">One student</option></select>
      {form.scope === 'student' && <select required disabled={!form.className} value={form.studentId} onChange={(event) => setForm((current) => ({ ...current, studentId: event.target.value }))} className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs"><option value="">Select student</option>{data.students.filter((student) => (student.className || 'Unassigned') === form.className).map((student) => <option key={student.id} value={student.id}>{student.fullName}{student.admissionNumber ? ` · ${student.admissionNumber}` : ''}</option>)}</select>}
      <input required type="number" min="0.01" step="0.01" value={form.amount} onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))} placeholder="Fee per student (RWF)" className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs" />
      <input required maxLength={20} value={form.academicYear} onChange={(event) => { setForm((current) => ({ ...current, academicYear: event.target.value })); setYear(event.target.value); }} placeholder="Academic year" className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs" />
      <button type="submit" disabled={busy || !classes.length} className="rounded-xl bg-[#1d7b91] px-4 py-3 text-xs font-bold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save fee'}</button>
    </div></form>}
    {canManage && recordType && <form onSubmit={saveRecord} className="rounded-2xl border border-cyan-100 bg-white p-5"><div className="mb-4 flex items-center justify-between"><h2 className="font-display text-base font-bold text-slate-800">{recordType === 'invoice' ? `Create ${chargeLabel} invoice` : `Record ${chargeLabel} payment`}</h2><button type="button" onClick={() => setRecordType('')} className="text-xs font-bold text-slate-400">Cancel</button></div><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <select name="studentId" required defaultValue="" className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs"><option value="">Select student</option>{data.students.map((student) => <option key={student.id} value={student.id}>{student.fullName} · {student.className}</option>)}</select>
      <input name="amount" required type="number" min="0.01" step="0.01" placeholder="Amount (RWF)" className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs" />
      {recordType === 'invoice' ? <><input name="invoiceNumber" required maxLength="60" placeholder="Invoice number" className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs" /><input name="description" required maxLength="180" placeholder="Description" className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs" /><input name="dueDate" required type="date" className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs" /></> : <input name="reference" required maxLength="120" placeholder="Payment reference" className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs" />}
      <button type="submit" disabled={busy} className="rounded-xl bg-[#147c8f] px-4 py-3 text-xs font-bold text-white disabled:opacity-50">{busy ? 'Saving…' : recordType === 'invoice' ? 'Save invoice' : 'Save payment'}</button>
    </div></form>}
    {selected && <div className="space-y-4"><button type="button" onClick={() => setSelectedClass('')} className="text-xs font-bold text-cyan-800"><ArrowLeft size={15} className="mr-1 inline" />Back to classes</button><section className="rounded-3xl bg-gradient-to-r from-[#17333d] to-[#0f6a8a] p-6 text-white"><p className="text-[10px] uppercase tracking-[0.2em] text-cyan-100">{year} · {title}</p><h2 className="mt-2 font-display text-2xl font-bold">{selected.className} · student fee records</h2></section><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5"><Metric title="Fees" value={money(selected.expected)} icon={<WalletCards size={18} />} tone="blue" /><Metric title="Paid" value={money(selected.paid)} icon={<TrendingUp size={18} />} tone="emerald" /><Metric title="Unpaid" value={money(selected.outstanding)} icon={<TrendingDown size={18} />} tone="rose" /><Metric title="Future use" value={money(selected.futureUse)} icon={<Landmark size={18} />} tone="amber" /><Metric title="Invoices" value={money(selected.invoiced)} icon={<FileText size={18} />} tone="amber" /></div><Table columns={ [['studentName', 'Student'], ['expected', 'Fees', (row) => money(row.expected)], ['paid', 'Paid', (row) => money(row.paid)], ['unpaid', 'Unpaid', (row) => money(row.unpaid)], ['futureUse', 'Future use', (row) => money(row.futureUse)], ['status', 'Status', (row) => <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${row.status === 'Paid' ? 'bg-emerald-100 text-emerald-800' : row.status === 'Partial' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'}`}>{row.status}</span>]] } rows={selected.students.map((student) => { const expected = feeForStudent(student, selected.className); const paid = data.payments.filter((payment) => Number(payment.studentId) === Number(student.id)).reduce((sum, payment) => sum + Number(payment.amount || 0), 0); return { id: student.id, studentName: student.fullName, expected, paid, unpaid: Math.max(expected - paid, 0), futureUse: Math.max(paid - expected, 0), status: feePaymentStatus(expected, paid) }; })} empty="No students in this class." /></div>}
    {!selected && <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5"><Metric title={`Expected ${chargeLabel} fees`} value={money(totals.expected)} icon={<WalletCards size={18} />} tone="blue" /><Metric title="Payments received" value={money(totals.paid)} icon={<TrendingUp size={18} />} tone="emerald" /><Metric title="Outstanding balance" value={money(totals.outstanding)} icon={<TrendingDown size={18} />} tone="rose" /><Metric title="Future use" value={money(totals.futureUse)} icon={<Landmark size={18} />} tone="amber" /><Metric title="Total invoiced" value={money(totals.invoiced)} icon={<FileText size={18} />} tone="amber" /></div>
      <section className="grid gap-4 xl:grid-cols-[1.4fr_0.6fr]"><div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-5 flex items-center gap-2"><BarChart3 size={18} className="text-cyan-700" /><h2 className="font-display text-base font-bold text-slate-800">Class {chargeLabel} fee collection</h2></div><div className="space-y-4">{summaries.map((item) => { const percent = item.expected ? Math.min(item.paid / item.expected * 100, 100) : 0; return <div key={item.className}><div className="mb-2 flex items-center justify-between gap-3 text-xs font-semibold text-slate-600"><button type="button" onClick={() => setSelectedClass(item.className)} className="font-bold text-cyan-800">{item.className}</button><span>{money(item.paid)} / {money(item.expected)}</span></div><div className="h-2.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${percent >= 75 ? 'bg-emerald-500' : percent >= 40 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${Math.max(percent, 6)}%` }} /></div></div>; })}{!summaries.length && <p className="text-xs text-slate-400">No active classes found.</p>}</div></div><div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-5 flex items-center gap-2"><Users size={18} className="text-cyan-700" /><h2 className="font-display text-base font-bold text-slate-800">By class</h2></div><div className="space-y-2">{summaries.map((item) => <button key={item.className} type="button" onClick={() => setSelectedClass(item.className)} className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-left text-xs font-bold text-slate-700 hover:border-cyan-200 hover:bg-cyan-50">{item.className}<span className="text-cyan-800">View</span></button>)}</div></div></section>
      {canManage && data.settings.length > 0 && <Table columns={[
        ['scope', 'Applies to', (row) => row.scope === 'student' ? 'One student' : 'All students in class'], ['className', 'Class'], ['studentName', 'Student', (row) => row.studentName || 'All students'], ['academicYear', 'Academic year'], ['amount', 'Fee per student', (row) => money(row.amount)],
        ['actions', 'Actions', (row) => <div className="flex gap-2"><button type="button" onClick={() => { setForm({ scope: row.scope, className: row.className, studentId: row.studentId ? String(row.studentId) : '', amount: String(row.amount), academicYear: row.academicYear }); setYear(row.academicYear); setShowSettings(true); }} className="rounded-lg border border-slate-200 px-3 py-1.5 text-[10px] font-bold text-slate-600">Edit</button><button type="button" onClick={() => { if (window.confirm(`Delete this ${chargeLabel} fee setting?`)) void act(() => api.delete(`${financeEndpoint}/settings/${row.scope}/${row.id}`, { toastDisabled: true }), `Unable to delete ${chargeLabel} fee setting.`); }} className="rounded-lg border border-rose-100 px-3 py-1.5 text-[10px] font-bold text-rose-700">Delete</button></div>],
      ]} rows={data.settings.map((setting) => ({ ...setting, rowKey: `${setting.scope}-${setting.id}` }))} empty={`No ${chargeLabel} fee settings saved.`} />}
      <div className="grid gap-4 xl:grid-cols-2"><section className="space-y-3"><h2 className="font-display text-base font-bold text-slate-800">Payment history</h2><Table columns={ [['studentName', 'Student'], ['className', 'Class'], ['amount', 'Amount', (row) => money(row.amount)], ['reference', 'Reference'], ['paidAt', 'Date', (row) => String(row.paidAt || '').slice(0, 10)]] } rows={data.payments} empty={`${title} payments will appear here.`} /></section><section className="space-y-3"><h2 className="font-display text-base font-bold text-slate-800">Invoices</h2><Table columns={ [['invoiceNumber', 'Invoice'], ['studentName', 'Student'], ['description', 'Description'], ['amount', 'Amount', (row) => money(row.amount)], ['dueDate', 'Due date', (row) => String(row.dueDate || '').slice(0, 10)], ['status', 'Status']] } rows={data.invoices} empty={`${title} invoices will appear here.`} /></section></div>
    </>}
    {loading && <div className="fixed bottom-5 right-5 rounded-xl bg-white px-4 py-2 text-xs font-bold text-slate-600 shadow-lg"><RefreshCw className="mr-2 inline animate-spin" size={14} />Loading {title.toLowerCase()} finance…</div>}
  </div>;
}
