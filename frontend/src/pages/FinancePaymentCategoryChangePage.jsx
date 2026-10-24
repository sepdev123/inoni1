import { useEffect, useState } from 'react';
import {
  AlertTriangle, ArrowLeft, ArrowRight, ArrowRightLeft, BookOpen, Bus, Check,
  CheckCircle2, CircleDollarSign, Eye, LoaderCircle, Pencil, Search, Share2,
  Shirt, Sparkles, Utensils, Wallet, X,
} from 'lucide-react';
import api, { API_ORIGIN } from '../lib/api';

const categories = [
  { key: 'school_fees', label: 'School Fees', description: 'Tuition and school fees', Icon: BookOpen },
  { key: 'feeding', label: 'School Feeding', description: 'Meals and feeding costs', Icon: Utensils },
  { key: 'transport', label: 'Transport', description: 'School transport costs', Icon: Bus },
  { key: 'uniform', label: 'School Uniform', description: 'Uniform and clothing', Icon: Shirt },
  { key: 'materials', label: 'School Materials', description: 'Books and learning supplies', Icon: Wallet },
];
const steps = ['Student & payment', 'Destination', 'Review & notify'];
const categoryName = (key) => categories.find((category) => category.key === key)?.label || key;
const money = (amount) => `${Number(amount || 0).toLocaleString()} RWF`;
const dateTime = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date not available' : date.toLocaleString();
};

export default function FinancePaymentCategoryChangePage() {
  const [step, setStep] = useState(1);
  const [students, setStudents] = useState([]);
  const [studentQuery, setStudentQuery] = useState('');
  const [student, setStudent] = useState(null);
  const [balances, setBalances] = useState(null);
  const [fromCategory, setFromCategory] = useState('');
  const [toCategory, setToCategory] = useState('');
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [reports, setReports] = useState([]);
  const [reportsLoading, setReportsLoading] = useState(true);
  const [reportSearch, setReportSearch] = useState('');
  const [reportsRevision, setReportsRevision] = useState(0);
  const [selectedReport, setSelectedReport] = useState(null);
  const [revisions, setRevisions] = useState([]);
  const [editingReport, setEditingReport] = useState(null);
  const [showPreview, setShowPreview] = useState(false);
  const [shareReport, setShareReport] = useState(null);
  const [shareEmail, setShareEmail] = useState('');
  const [sharePhone, setSharePhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    api.get('/finance/payment-category-changes/reports', { params: { search: reportSearch } })
      .then(({ data }) => {
        if (active) setReports(data.reports || []);
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.error || requestError.message || 'Unable to load payment category changes.');
      })
      .finally(() => {
        if (active) setReportsLoading(false);
      });
    return () => { active = false; };
  }, [reportSearch, reportsRevision]);

  useEffect(() => {
    const reportCode = new URLSearchParams(window.location.search).get('reportCode');
    if (!reportCode) return;
    let active = true;
    api.get('/finance/payment-category-changes/reports', { params: { search: reportCode } })
      .then(({ data }) => {
        const match = data.reports?.find((report) => report.reportCode === reportCode);
        if (active && match) void openReport(match.id);
        else if (active) setError('No report matches that payment category change code.');
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.error || 'Unable to verify the payment change code.');
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (studentQuery.trim().length < 2
      || (student && studentQuery.trim() === student.fullName)) return undefined;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        setLoading(true);
        const { data } = await api.get('/finance/payment-category-changes/students', {
          params: { search: studentQuery.trim() },
        });
        if (active) setStudents(data.students || []);
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.error || 'Unable to search students.');
      } finally {
        if (active) setLoading(false);
      }
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [student, studentQuery]);

  async function chooseStudent(nextStudent) {
    setError('');
    setNotice('');
    setBalances(null);
    setLoading(true);
    try {
      const { data } = await api.get(`/finance/payment-category-changes/students/${nextStudent.id}/balances`);
      setStudent(nextStudent);
      setBalances(data.balances);
      setStudentQuery(nextStudent.fullName);
      setStudents([]);
      setParentEmail(nextStudent.parentEmail || '');
      setParentPhone(nextStudent.parentPhone || '');
      setFromCategory('');
      setToCategory('');
      setReason('');
      setAmount('');
      setStep(1);
      setEditingReport(null);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load this student’s payment balances.');
    } finally {
      setLoading(false);
    }
  }

  async function openReport(id) {
    setError('');
    try {
      const { data } = await api.get(`/finance/payment-category-changes/reports/${id}`);
      setSelectedReport(data.report);
      setRevisions(data.revisions || []);
      setShareReport(null);
      setShowPreview(false);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to open this report.');
    }
  }

  function startEdit(report) {
    setSelectedReport(null);
    setEditingReport(report);
    setBalances(null);
    setStudent({
      id: report.studentId,
      fullName: report.studentName,
      admissionNumber: report.admissionNumber,
      schoolName: report.schoolName,
    });
    setStudentQuery(report.studentName);
    setFromCategory(report.fromCategory);
    setToCategory(report.toCategory);
    setReason(report.reason || '');
    setAmount(String(report.amount));
    setParentEmail(report.parentEmail || '');
    setParentPhone(report.parentPhone || '');
    setStep(1);
    setError('');
    setNotice('Editing this report will safely reverse its previous transfer and record a correction.');
    api.get(`/finance/payment-category-changes/students/${report.studentId}/balances`)
      .then(({ data }) => setBalances(data.balances))
      .catch((requestError) => setError(requestError.response?.data?.error || 'Unable to load this student’s balances.'));
  }

  async function confirmTransfer() {
    if (!parentEmail.trim() && !parentPhone.trim()) {
      setError('Enter a parent email address, telephone number, or both before confirming.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        studentId: student.id,
        fromCategory,
        toCategory,
        amount,
        reason: reason.trim(),
        parentEmail: parentEmail.trim(),
        parentPhone: parentPhone.trim(),
      };
      const response = editingReport
        ? await api.put(`/finance/payment-category-changes/reports/${editingReport.id}`, payload)
        : await api.post('/finance/payment-category-changes/transfers', payload);
      const report = response.data.report;
      setEditingReport(null);
      setSelectedReport(report);
      setStep(1);
      setNotice(response.data.warning || response.data.message);
      setReportsLoading(true);
      setReportsRevision((revision) => revision + 1);
      await openReport(report.id);
    } catch (requestError) {
      setError(requestError.response?.data?.error || requestError.message || 'Unable to save the payment category change.');
    } finally {
      setSaving(false);
    }
  }

  async function shareExistingReport() {
    if (!shareEmail.trim() && !sharePhone.trim()) {
      setError('Enter an email address, telephone number, or both before sharing.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const { data } = await api.post(`/finance/payment-category-changes/reports/${shareReport.id}/share`, {
        parentEmail: shareEmail.trim(),
        parentPhone: sharePhone.trim(),
      });
      setNotice(data.message);
      setShareReport(null);
      setReportsLoading(true);
      setReportsRevision((revision) => revision + 1);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to share the report.');
    } finally {
      setSaving(false);
    }
  }

  async function openPdf(reportId) {
    setSaving(true);
    setError('');
    try {
      const { data } = await api.get(`/finance/payment-category-changes/reports/${reportId}/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      window.open(url, '_blank', 'noopener,noreferrer');
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to open the PDF report.');
    } finally {
      setSaving(false);
    }
  }

  const balanceBeforeEdit = (categoryKey) => {
    const currentBalance = Number(balances?.[categoryKey] || 0);
    if (!editingReport) return currentBalance;
    const oldAmount = Number(editingReport.amount || 0);
    if (editingReport.fromCategory === categoryKey) return currentBalance + oldAmount;
    if (editingReport.toCategory === categoryKey) return currentBalance - oldAmount;
    return currentBalance;
  };
  const available = balanceBeforeEdit(fromCategory);
  const transferAmount = Number(amount || 0);
  const remaining = Math.max(available - transferAmount, 0);
  const destinationBalance = balanceBeforeEdit(toCategory);
  const canContinue = Boolean(student && fromCategory && transferAmount > 0 && transferAmount <= available);
  const moveFullBalance = () => {
    if (available > 0) setAmount(String(available));
    setError('');
  };
  const moveToStep = (targetStep) => {
    if (targetStep >= step) return;
    setError('');
    setStep(targetStep);
  };

  return <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-8">
    <section className="relative isolate overflow-hidden rounded-[2rem] bg-gradient-to-br from-[#102f3a] via-[#175365] to-[#168594] p-6 text-white shadow-xl sm:p-9">
      <div className="pointer-events-none absolute -right-12 -top-24 -z-10 h-72 w-72 rounded-full border-[36px] border-white/5" />
      <div className="pointer-events-none absolute -bottom-32 right-40 -z-10 h-64 w-64 rounded-full bg-cyan-300/10 blur-3xl" />
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-teal-100"><Sparkles size={14} /> Payment management</span>
          <h1 className="mt-4 font-display text-3xl font-bold tracking-tight sm:text-4xl">Change Payment Category</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-200">Move all or part of a student payment to the correct category. Review the balance impact before confirming; every change is recorded with a verifiable report.</p>
        </div>
        <div className="hidden rounded-2xl border border-white/15 bg-white/10 p-4 sm:block">
          <ArrowRightLeft size={26} className="text-teal-200" />
          <p className="mt-3 text-xs font-semibold text-white">Secure transfer</p>
          <p className="mt-1 text-[11px] text-teal-100/80">Audited & reportable</p>
        </div>
      </div>
    </section>

    {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{error}</div>}
    {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}

    <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-800">{editingReport ? 'Correcting existing report' : 'Guided payment correction'}</p>
            <h2 className="mt-1 font-display text-xl font-bold text-slate-900">{editingReport ? `Report ${editingReport.reportCode}` : 'Move payment to the right category'}</h2>
          </div>
          {editingReport && <button type="button" onClick={() => { setEditingReport(null); setStudent(null); setStudentQuery(''); setBalances(null); setFromCategory(''); setToCategory(''); setAmount(''); setReason(''); setStep(1); setNotice(''); }} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700">Cancel correction</button>}
        </div>
        <ol className="mt-6 grid grid-cols-3 gap-2 sm:gap-4" aria-label="Transfer progress">
          {steps.map((label, index) => {
            const number = index + 1;
            const active = step === number;
            const completed = step > number;
            return <li key={label}>
              <button type="button" onClick={() => moveToStep(number)} disabled={number >= step} aria-current={active ? 'step' : undefined} className={`group flex w-full items-center gap-2 rounded-xl p-2 text-left transition sm:gap-3 sm:p-3 ${active ? 'bg-[#175365] text-white shadow-md shadow-cyan-950/15' : completed ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100' : 'bg-white text-slate-500 ring-1 ring-slate-200'}`}>
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold ${active ? 'bg-white/15 text-white' : completed ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-500'}`}>{completed ? <Check size={15} /> : `0${number}`}</span>
                <span className="min-w-0"><span className="block truncate text-[11px] font-bold sm:text-sm">{label}</span><span className={`hidden text-[10px] sm:block ${active ? 'text-cyan-100' : 'opacity-70'}`}>{active ? 'In progress' : completed ? 'Completed' : 'Up next'}</span></span>
              </button>
            </li>;
          })}
        </ol>
      </div>

      {step === 1 && <div className="space-y-6 p-5 sm:p-7">
        <div>
          <label className="block text-sm font-bold text-slate-800">
            Find the student
            <span className="relative mt-2 block">
              <Search size={17} className="absolute left-4 top-3.5 text-slate-400" />
              <input value={studentQuery} onChange={(event) => { setStudentQuery(event.target.value); setStudents([]); setError(''); if (!editingReport) { setStudent(null); setBalances(null); setFromCategory(''); setToCategory(''); setAmount(''); setReason(''); } }} placeholder="Search by student name or admission number" className="w-full rounded-2xl border border-slate-200 bg-slate-50 py-3.5 pl-11 pr-12 text-sm outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-cyan-700 focus:bg-white focus:ring-4 focus:ring-cyan-700/10" />
              {studentQuery && <button type="button" aria-label="Clear student search" onClick={() => { setStudentQuery(''); setStudents([]); setStudent(null); setBalances(null); setFromCategory(''); setToCategory(''); setAmount(''); }} className="absolute right-3 top-2.5 rounded-lg p-2 text-slate-400 transition hover:bg-slate-200 hover:text-slate-700"><X size={16} /></button>}
            </span>
          </label>
          <p className="mt-2 text-xs text-slate-500">Type at least 2 characters. Select the matching student to load their current category balances.</p>
        </div>
        {students.length > 0 && !(student && studentQuery.trim() === student.fullName) && <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200">
          {students.map((item) => <button key={item.id} type="button" onClick={() => void chooseStudent(item)} className="group flex w-full items-center justify-between border-b border-slate-100 px-4 py-3.5 text-left transition last:border-0 hover:bg-cyan-50 focus:bg-cyan-50 focus:outline-none">
            <span><b className="block text-sm text-slate-800">{item.fullName}</b><small className="text-xs text-slate-500">{item.admissionNumber} · {item.className} · {item.schoolName}</small></span>
            <ArrowRight size={16} className="text-slate-400" />
          </button>)}
        </div>}
        {loading && <p className="flex items-center gap-2 text-xs font-medium text-cyan-800"><LoaderCircle size={14} className="animate-spin" />Searching and loading student details…</p>}
        {studentQuery.trim().length >= 2 && !loading && !students.length && !(student && studentQuery.trim() === student.fullName) && <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-center"><p className="text-sm font-semibold text-slate-700">No matching students found</p><p className="mt-1 text-xs text-slate-500">Check the spelling or try the admission number.</p></div>}
        {student && balances && <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-white text-emerald-700 shadow-sm"><CheckCircle2 size={21} /></span>
              <div><p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">Student selected</p><p className="mt-0.5 font-bold text-slate-900">{student.fullName}</p><p className="mt-0.5 text-xs text-slate-600">{student.admissionNumber} · {student.className || student.schoolName}</p></div>
            </div>
            <span className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800">{student.schoolName}</span>
          </div>
          <fieldset>
            <legend className="text-sm font-bold text-slate-800">Where was the payment recorded?</legend>
            <p className="mt-1 text-xs text-slate-500">Choose the category that currently holds the payment.</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {categories.map(({ key, label, description, Icon }) => {
                const balance = Number(balances[key] || 0);
                const selected = fromCategory === key;
                return <button key={key} type="button" disabled={balance <= 0} onClick={() => { setFromCategory(key); setToCategory(''); setAmount(''); setReason(''); setError(''); }} className={`flex items-center gap-3 rounded-2xl border p-3 text-left transition duration-150 ${selected ? 'border-cyan-700 bg-cyan-50 ring-2 ring-cyan-700/15' : balance > 0 ? 'border-slate-200 bg-white hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-md' : 'cursor-not-allowed border-slate-100 bg-slate-50 opacity-50'}`}>
                  <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${selected ? 'bg-cyan-700 text-white' : 'bg-slate-100 text-slate-600'}`}><Icon size={19} /></span>
                  <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-slate-800">{label}</span><span className="mt-0.5 block text-[11px] text-slate-500">{description}</span><span className={`mt-1 block text-xs font-bold tabular-nums ${balance > 0 ? 'text-slate-700' : 'text-slate-400'}`}>{money(balance)} available</span></span>
                  {selected && <CheckCircle2 size={18} className="shrink-0 text-cyan-700" />}
                </button>;
              })}
            </div>
          </fieldset>
        </div>}
        {student && fromCategory && <div className="grid gap-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 sm:grid-cols-[1fr_1.3fr] sm:p-5">
          <div className="flex items-center gap-3 rounded-xl bg-white p-4 shadow-sm">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-50 text-amber-700"><CircleDollarSign size={20} /></span>
            <div><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{categoryName(fromCategory)} balance</p><p className="mt-1 text-xl font-bold tabular-nums text-slate-900">{money(available)}</p></div>
          </div>
          <label className="block text-sm font-bold text-slate-800">
            Amount to move
            <span className="relative mt-2 block">
              <input inputMode="decimal" type="number" min="0.01" max={available} step="0.01" value={amount} onChange={(event) => { setAmount(event.target.value); setError(''); }} placeholder="Enter amount in RWF" className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-4 pr-20 text-base font-semibold tabular-nums outline-none transition focus:border-cyan-700 focus:ring-4 focus:ring-cyan-700/10" />
              <span className="pointer-events-none absolute right-4 top-3.5 text-xs font-bold text-slate-400">RWF</span>
            </span>
            <span className="mt-2 flex items-center justify-between gap-2">
              <span className="text-[11px] font-normal text-slate-500">Enter all or part of the available amount.</span>
              <button type="button" onClick={moveFullBalance} className="shrink-0 rounded-full border border-cyan-200 bg-white px-2.5 py-1 text-[11px] font-bold text-cyan-800 transition hover:bg-cyan-50">Move all</button>
            </span>
            {amount && (transferAmount <= 0 || transferAmount > available) && <span role="alert" className="mt-2 block text-xs font-semibold text-rose-700">{transferAmount <= 0 ? 'Enter an amount greater than zero.' : `The amount cannot exceed ${money(available)}.`}</span>}
          </label>
        </div>}
        {student && fromCategory && transferAmount > 0 && <div className="rounded-xl bg-cyan-50 px-4 py-3 text-sm text-cyan-950"><span className="font-semibold">{money(transferAmount)}</span> will move from <span className="font-semibold">{categoryName(fromCategory)}</span>; <span className="font-semibold">{money(remaining)}</span> will remain there.</div>}
        <div className="flex justify-end border-t border-slate-100 pt-5">
          <button type="button" disabled={!canContinue} onClick={() => { setError(''); setStep(2); }} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#175365] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#123f4c] hover:shadow-md disabled:cursor-not-allowed disabled:opacity-40">Choose destination <ArrowRight size={16} /></button>
        </div>
      </div>}

      {step === 2 && <div className="space-y-6 p-5 sm:p-7">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-amber-100 bg-amber-50/60 p-4"><p className="text-[11px] font-bold uppercase tracking-wide text-amber-800">Source remaining</p><p className="mt-2 text-lg font-bold tabular-nums text-slate-900">{money(remaining)}</p><p className="mt-1 text-xs text-slate-600">{categoryName(fromCategory)}</p></div>
          <div className="relative rounded-2xl border border-cyan-100 bg-cyan-50/70 p-4"><p className="text-[11px] font-bold uppercase tracking-wide text-cyan-800">Moving now</p><p className="mt-2 text-lg font-bold tabular-nums text-slate-900">{money(transferAmount)}</p><p className="mt-1 text-xs text-slate-600">Student: {student?.fullName}</p><ArrowRightLeft size={18} className="absolute right-4 top-5 text-cyan-700" /></div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">Paid from</p><p className="mt-2 text-lg font-bold text-slate-900">{categoryName(fromCategory)}</p><p className="mt-1 text-xs text-slate-600">Choose where it belongs below.</p></div>
        </div>
        <fieldset>
          <legend className="text-sm font-bold text-slate-800">Which category should receive this payment?</legend>
          <p className="mt-1 text-xs text-slate-500">The payment amount will be added to the selected category.</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {categories.filter(({ key }) => key !== fromCategory).map(({ key, label, description, Icon }) => {
              const selected = toCategory === key;
              const balance = balanceBeforeEdit(key);
              return <button key={key} type="button" onClick={() => { if (toCategory !== key) setReason(''); setToCategory(key); setError(''); }} className={`relative flex min-h-36 flex-col items-start rounded-2xl border p-4 text-left transition duration-150 ${selected ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-600/15' : 'border-slate-200 bg-white hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md'}`}>
                <span className={`grid h-10 w-10 place-items-center rounded-xl ${selected ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'}`}><Icon size={19} /></span>
                <span className="mt-3 text-sm font-bold text-slate-800">{label}</span>
                <span className="mt-1 text-[11px] text-slate-500">{description}</span>
                <span className="mt-auto pt-3 text-xs font-semibold tabular-nums text-slate-600">Current: {money(balance)}</span>
                {selected && <CheckCircle2 size={18} className="absolute right-3 top-3 text-emerald-700" />}
              </button>;
            })}
          </div>
        </fieldset>
        {toCategory && <label className="block rounded-2xl border border-cyan-100 bg-cyan-50/40 p-4 text-sm font-bold text-slate-800">
          Reason for this change <span className="text-rose-600">*</span>
          <span className="mt-1 block text-xs font-normal text-slate-500">Explain briefly why this payment is being moved to {categoryName(toCategory)}. This will appear in the report.</span>
          <textarea required value={reason} onChange={(event) => setReason(event.target.value.slice(0, 1000))} maxLength={1000} rows={3} placeholder="Enter the reason for changing the payment category…" className="mt-3 w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-normal outline-none transition placeholder:text-slate-400 focus:border-cyan-700 focus:ring-4 focus:ring-cyan-700/10" />
          <span className="mt-1 block text-right text-[11px] font-normal text-slate-500">{reason.length}/1000 characters</span>
        </label>}
        {toCategory && <div className="overflow-hidden rounded-2xl border border-emerald-200 bg-emerald-50/70">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-950"><CheckCircle2 size={18} className="text-emerald-700" />{categoryName(toCategory)} will receive {money(transferAmount)}</div>
            <div className="text-xs text-emerald-900">New total: <b className="text-sm tabular-nums">{money(destinationBalance + transferAmount)}</b></div>
          </div>
          <div className="h-2 bg-emerald-100"><div className="h-full rounded-r-full bg-emerald-500 transition-all duration-500" style={{ width: `${Math.max(8, Math.min(100, (transferAmount / Math.max(destinationBalance + transferAmount, 1)) * 100))}%` }} /></div>
        </div>}
        <div className="flex justify-between border-t border-slate-100 pt-5">
          <button type="button" onClick={() => moveToStep(1)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-700 transition hover:bg-slate-50"><ArrowLeft size={16} />Back</button>
          <button type="button" disabled={!toCategory || !reason.trim()} onClick={() => { setError(''); setStep(3); }} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#175365] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#123f4c] hover:shadow-md disabled:cursor-not-allowed disabled:opacity-40">Review & notify <ArrowRight size={16} /></button>
        </div>
      </div>}

      {step === 3 && <div className="space-y-6 p-5 sm:p-7">
        <div className="rounded-2xl border border-cyan-100 bg-gradient-to-r from-cyan-50 to-white p-4 sm:p-5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-cyan-800"><CheckCircle2 size={16} /> Final review</div>
          <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
            <div className="rounded-xl bg-white p-3 shadow-sm"><p className="text-[10px] font-bold uppercase text-slate-500">From · {categoryName(fromCategory)}</p><p className="mt-1 text-sm font-bold text-slate-900">{money(available)}</p><p className="mt-1 text-xs text-slate-600">After: {money(remaining)}</p></div>
            <div className="flex items-center justify-center gap-2 text-sm font-bold text-cyan-800"><ArrowRightLeft size={18} /><span className="tabular-nums">{money(transferAmount)}</span></div>
            <div className="rounded-xl bg-white p-3 shadow-sm"><p className="text-[10px] font-bold uppercase text-slate-500">To · {categoryName(toCategory)}</p><p className="mt-1 text-sm font-bold text-slate-900">{money(destinationBalance)}</p><p className="mt-1 text-xs text-emerald-700">After: {money(destinationBalance + transferAmount)}</p></div>
          </div>
          <p className="mt-3 text-xs text-slate-600">Student: <b className="text-slate-800">{student?.fullName}</b> · {student?.admissionNumber}</p>
          {reason.trim() && <div className="mt-3 rounded-xl border border-cyan-100 bg-white/80 p-3"><p className="text-[10px] font-bold uppercase tracking-wide text-cyan-800">Reason for change</p><p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{reason.trim()}</p></div>}
        </div>
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h3 className="text-sm font-bold text-slate-800">Notify the parent</h3><p className="mt-1 text-xs text-slate-500">Provide at least one contact method to confirm this change.</p></div>
            <span className={`rounded-full px-3 py-1 text-[11px] font-bold ${parentEmail.trim() || parentPhone.trim() ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{parentEmail.trim() || parentPhone.trim() ? 'Contact ready' : 'Contact required'}</span>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold text-slate-700">Parent email <span className="font-normal text-slate-400">· PDF report</span>
              <input type="email" value={parentEmail} onChange={(event) => { setParentEmail(event.target.value); setError(''); }} placeholder="Email address" className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm outline-none transition focus:border-cyan-700 focus:ring-4 focus:ring-cyan-700/10" />
            </label>
            <label className="text-sm font-semibold text-slate-700">Parent telephone <span className="font-normal text-slate-400">· WhatsApp</span>
              <input type="tel" value={parentPhone} onChange={(event) => { setParentPhone(event.target.value); setError(''); }} placeholder="+250…" className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm outline-none transition focus:border-cyan-700 focus:ring-4 focus:ring-cyan-700/10" />
            </label>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
          <button type="button" onClick={() => moveToStep(2)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-700 transition hover:bg-slate-50"><ArrowLeft size={16} />Back</button>
          <div className="flex gap-2">
            <button type="button" onClick={() => { setError(''); setShowPreview(true); }} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700 transition hover:border-cyan-300 hover:bg-cyan-50"><Eye size={16} />Preview report</button>
            <button type="button" disabled={saving || (!parentEmail.trim() && !parentPhone.trim())} onClick={() => void confirmTransfer()} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-800 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-40">{saving ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />}{editingReport ? 'Confirm correction' : 'Confirm transfer'}</button>
          </div>
        </div>
      </div>}
    </section>

    {showPreview && <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-label="Payment category change report preview">
      <article className="my-6 w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div><p className="text-xs font-bold uppercase tracking-wide text-cyan-700">{student?.schoolName || 'School'}</p><h2 className="mt-1 font-display text-xl font-bold text-slate-900">Payment Category Change Report</h2></div>
          <button type="button" onClick={() => setShowPreview(false)} aria-label="Close report preview" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
        </div>
        <dl className="mt-5 grid gap-3 sm:grid-cols-2">
          {[
            ['Student', student?.fullName], ['Admission number', student?.admissionNumber],
            ['Moved from', categoryName(fromCategory)], ['Moved to', categoryName(toCategory)],
            ['Amount moved', money(transferAmount)], ['Source remaining', money(remaining)],
            ['Destination after change', money(destinationBalance + transferAmount)],
            ['Reason for change', reason.trim() || 'Not provided'],
            ['Report code', 'Created after confirmation'],
          ].map(([label, value]) => <div key={label} className="rounded-xl bg-slate-50 p-3"><dt className="text-[11px] font-bold uppercase text-slate-500">{label}</dt><dd className="mt-1 text-sm font-semibold text-slate-900">{value || '—'}</dd></div>)}
        </dl>
        <p className="mt-4 text-xs text-slate-500">Confirm the transfer to update category balances, create a report code, QR verification, and audit history.</p>
        <button type="button" onClick={() => setShowPreview(false)} className="mt-5 rounded-xl bg-[#175365] px-4 py-2.5 text-sm font-bold text-white">Close preview</button>
      </article>
    </div>}

    <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 bg-slate-50/70 p-5 sm:p-6">
        <div><div className="flex items-center gap-2"><h2 className="font-display text-lg font-bold text-slate-900">Category change history</h2><span className="rounded-full bg-cyan-100 px-2.5 py-1 text-[11px] font-bold text-cyan-900">{reports.length}</span></div><p className="mt-1 text-xs text-slate-500">Open, share, or correct a confirmed payment transfer.</p></div>
        <label className="relative block w-full sm:w-80">
          <Search size={16} className="absolute left-3.5 top-3 text-slate-400" />
          <input value={reportSearch} onChange={(event) => { setReportSearch(event.target.value); setReportsLoading(true); }} placeholder="Search student or report code" className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-10 text-xs outline-none transition focus:border-cyan-700 focus:ring-4 focus:ring-cyan-700/10" />
          {reportSearch && <button type="button" aria-label="Clear report search" onClick={() => { setReportSearch(''); setReportsLoading(true); }} className="absolute right-2 top-1.5 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X size={15} /></button>}
        </label>
      </div>
      {reportsLoading ? <div className="flex items-center justify-center gap-2 px-5 py-12 text-sm text-slate-500"><LoaderCircle size={17} className="animate-spin text-cyan-700" />Loading payment history…</div>
        : reports.length ? <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-separate border-spacing-0 text-left text-sm">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-[0.12em] text-slate-500">
              <tr>{['Date', 'Student', 'From category', 'To category', 'Amount moved', 'Report code', 'Status', 'Actions'].map((label) => <th key={label} className="border-b border-slate-200 px-4 py-3.5 font-bold first:pl-6">{label}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reports.map((report) => <tr key={report.id} className="group transition-colors hover:bg-cyan-50/40">
                <td className="whitespace-nowrap px-4 py-4 pl-6 text-xs text-slate-600">{dateTime(report.createdAt)}</td>
                <td className="px-4 py-4"><span className="block font-semibold text-slate-900">{report.studentName}</span><span className="mt-1 block text-[11px] text-slate-500">{report.admissionNumber} · {report.schoolName}</span></td>
                <td className="whitespace-nowrap px-4 py-4 text-xs font-medium text-slate-700">{categoryName(report.fromCategory)}</td>
                <td className="whitespace-nowrap px-4 py-4"><span className="inline-flex items-center gap-2 text-xs font-medium text-slate-700"><ArrowRight size={14} className="text-cyan-700" />{categoryName(report.toCategory)}</span></td>
                <td className="whitespace-nowrap px-4 py-4 text-xs font-bold tabular-nums text-slate-900">{money(report.amount)}</td>
                <td className="whitespace-nowrap px-4 py-4 font-mono text-[11px] font-semibold text-slate-600">{report.reportCode}</td>
                <td className="whitespace-nowrap px-4 py-4"><span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-800"><CheckCircle2 size={12} />Recorded</span></td>
                <td className="whitespace-nowrap px-4 py-4 pr-6"><div className="flex items-center gap-1">
                  <button type="button" title="View report" aria-label={`View report ${report.reportCode}`} onClick={() => void openReport(report.id)} className="rounded-lg p-2 text-slate-500 transition hover:bg-cyan-100 hover:text-cyan-900"><Eye size={16} /></button>
                  <button type="button" title="Share report" aria-label={`Share report ${report.reportCode}`} onClick={() => { setShareReport(report); setShareEmail(report.parentEmail || ''); setSharePhone(report.parentPhone || ''); }} className="rounded-lg p-2 text-slate-500 transition hover:bg-cyan-100 hover:text-cyan-900"><Share2 size={16} /></button>
                  <button type="button" title="Correct category change" aria-label={`Correct report ${report.reportCode}`} onClick={() => startEdit(report)} className="rounded-lg p-2 text-slate-500 transition hover:bg-amber-100 hover:text-amber-900"><Pencil size={16} /></button>
                </div></td>
              </tr>)}
            </tbody>
          </table>
        </div>
        : <div className="px-5 py-12 text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-slate-100 text-slate-500"><Search size={20} /></span>
          <p className="mt-3 text-sm font-semibold text-slate-800">{reportSearch ? 'No matching payment changes' : 'No payment changes recorded yet'}</p>
          <p className="mt-1 text-xs text-slate-500">{reportSearch ? 'Try a different student name or report code.' : 'Confirmed transfers will appear here with their reports and actions.'}</p>
        </div>}
    </section>

    {selectedReport && <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-label="Payment category change report">
      <article className="my-6 max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            {selectedReport.logoUrl && <img
              src={selectedReport.logoUrl.startsWith('http://') || selectedReport.logoUrl.startsWith('https://')
                ? selectedReport.logoUrl
                : `${API_ORIGIN}/${selectedReport.logoUrl.replace(/^\/+/, '')}`}
              alt={`${selectedReport.schoolName || 'School'} logo`}
              className="h-12 w-12 rounded-lg border border-slate-100 object-contain"
            />}
            <div><p className="text-xs font-bold uppercase tracking-wide text-cyan-700">{selectedReport.schoolName}</p><h2 className="mt-1 font-display text-xl font-bold text-slate-900">Payment change report</h2></div>
          </div>
          <button type="button" onClick={() => setSelectedReport(null)} aria-label="Close report" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-cyan-50 p-4">
          <div><p className="text-xs text-cyan-800">Report code</p><p className="font-mono font-bold text-cyan-950">{selectedReport.reportCode}</p></div>
          <button type="button" disabled={saving} onClick={() => void openPdf(selectedReport.id)} className="rounded-lg bg-white px-3 py-2 text-xs font-bold text-cyan-900 shadow-sm">Open / print PDF with QR</button>
        </div>
        <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Student and parent</p>
          <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
            <p><span className="text-slate-500">Class:</span> <b className="text-slate-800">{selectedReport.reportSnapshot?.className || 'Not available'}</b></p>
            <p><span className="text-slate-500">Parent:</span> <b className="text-slate-800">{selectedReport.reportSnapshot?.parentName || 'Not available in student records'}</b></p>
            <p><span className="text-slate-500">Parent phone:</span> <b className="text-slate-800">{selectedReport.parentPhone || selectedReport.reportSnapshot?.profileParentPhone || 'Not provided'}</b></p>
            <p><span className="text-slate-500">Parent email:</span> <b className="text-slate-800">{selectedReport.parentEmail || selectedReport.reportSnapshot?.profileParentEmail || 'Not provided'}</b></p>
            <p><span className="text-slate-500">School address:</span> <b className="text-slate-800">{[selectedReport.reportSnapshot?.schoolAddress, selectedReport.reportSnapshot?.schoolDistrict, selectedReport.reportSnapshot?.schoolSector].filter(Boolean).join(', ') || 'Not available'}</b></p>
            <p><span className="text-slate-500">School contact:</span> <b className="text-slate-800">{[selectedReport.schoolPhone, selectedReport.schoolEmail].filter(Boolean).join(' · ') || 'Not available'}</b></p>
          </div>
        </div>
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          {[
            ['Student', selectedReport.studentName], ['Admission number', selectedReport.admissionNumber],
            ['Changed by', selectedReport.createdByName], ['Date', dateTime(selectedReport.createdAt)],
            ['Moved from', categoryName(selectedReport.fromCategory)], ['Source remaining', money(selectedReport.sourceBalanceAfter)],
            ['Moved to', categoryName(selectedReport.toCategory)], ['Destination after change', money(selectedReport.destinationBalanceAfter)],
            ['Amount moved', money(selectedReport.amount)], ['Reason for change', selectedReport.reason || 'Not provided'],
            ['Parent contact', [selectedReport.parentEmail, selectedReport.parentPhone].filter(Boolean).join(' · ') || 'Not provided'],
          ].map(([label, value]) => <div key={label} className="rounded-xl bg-slate-50 p-3"><dt className="text-[11px] font-bold uppercase text-slate-500">{label}</dt><dd className="mt-1 text-sm font-semibold text-slate-900">{value || '—'}</dd></div>)}
        </dl>
        {selectedReport.reportSnapshot?.financeSummary?.length > 0 && <div className="mt-5">
          <h3 className="text-sm font-bold text-slate-800">Student payment summary after change</h3>
          <div className="mt-2 overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr>{['Category', 'Required', 'Paid', 'Remaining', 'Status'].map((heading) => <th key={heading} className="px-3 py-2 font-bold">{heading}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">{selectedReport.reportSnapshot.financeSummary.map((category) => <tr key={category.key}>
                <td className="px-3 py-2 font-medium text-slate-700">{category.label}</td>
                <td className="px-3 py-2 tabular-nums">{money(category.expected)}</td>
                <td className="px-3 py-2 tabular-nums">{money(category.paid)}</td>
                <td className="px-3 py-2 tabular-nums">{money(category.remaining)}</td>
                <td className="px-3 py-2">{category.status}</td>
              </tr>)}</tbody>
              <tfoot className="bg-cyan-50 font-bold text-slate-800"><tr><td className="px-3 py-2">Total</td><td className="px-3 py-2 tabular-nums">{money(selectedReport.reportSnapshot.totals?.expected)}</td><td className="px-3 py-2 tabular-nums">{money(selectedReport.reportSnapshot.totals?.paid)}</td><td className="px-3 py-2 tabular-nums">{money(selectedReport.reportSnapshot.totals?.remaining)}</td><td className="px-3 py-2">—</td></tr></tfoot>
            </table>
          </div>
        </div>}
        <div className="mt-6">
          <h3 className="text-sm font-bold text-slate-800">Audit and correction history</h3>
          <ol className="mt-3 space-y-2">{revisions.map((revision, index) => <li key={`${revision.action}-${revision.createdAt}-${index}`} className="rounded-lg border border-slate-100 px-3 py-2 text-xs text-slate-600">
            <b className="capitalize text-slate-800">{revision.action}</b> by {revision.actorName} · {dateTime(revision.createdAt)}
            {revision.action === 'corrected' && <p className="mt-1">Previous amount: {money(revision.previousState.amount)} · Corrected amount: {money(revision.nextState.amount)}</p>}
          </li>)}</ol>
        </div>
      </article>
    </div>}

    {shareReport && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-label="Share payment report">
      <article className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between"><h2 className="font-display text-lg font-bold text-slate-900">Share report {shareReport.reportCode}</h2><button type="button" onClick={() => setShareReport(null)} aria-label="Close share dialog"><X size={18} /></button></div>
        <label className="mt-4 block text-sm font-semibold text-slate-700">Parent email<input type="email" value={shareEmail} onChange={(event) => setShareEmail(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label>
        <label className="mt-4 block text-sm font-semibold text-slate-700">Parent telephone / WhatsApp<input type="tel" value={sharePhone} onChange={(event) => setSharePhone(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label>
        <p className="mt-3 text-xs text-slate-500">Enter at least one contact. Email receives the PDF attachment; telephone receives a WhatsApp message.</p>
        <button type="button" disabled={saving || (!shareEmail.trim() && !sharePhone.trim())} onClick={() => void shareExistingReport()} className="mt-5 w-full rounded-xl bg-[#175365] px-4 py-3 text-sm font-bold text-white disabled:opacity-40">{saving ? 'Sending…' : 'Share report'}</button>
      </article>
    </div>}
  </div>;
}
