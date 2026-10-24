import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, Eye, Filter, Plus, Printer, Search, Send, Share2, ShieldCheck, XCircle } from 'lucide-react';
import api from '../lib/api';

const formatDate = (value, time = false) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : time ? date.toLocaleString() : date.toLocaleDateString();
};

function Status({ status }) {
  const styles = status === 'approved' ? 'bg-emerald-100 text-emerald-800' : status === 'rejected' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800';
  return <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold capitalize ${styles}`}>{status}</span>;
}

function Metric({ label, value, percentage, color, icon: Icon }) {
  return <article className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${color}`}><Icon size={17} /></span>
    <div className="min-w-0"><p className="text-[10px] font-semibold text-slate-500">{label}</p><b className="text-lg text-slate-800">{value}</b></div>
    {percentage !== undefined && <span className="ml-auto text-xs font-bold text-slate-500">{percentage}%</span>}
  </article>;
}

function ScoreComparison({ appeal }) {
  const previous = appeal.scoreAtSubmission;
  const current = appeal.currentScore;
  const hasCurrent = current !== null && current !== undefined;
  const change = hasCurrent && previous !== null && previous !== undefined ? Number(current) - Number(previous) : null;
  return <section className="rounded-xl border border-slate-200 p-4">
    <h3 className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Affected score</h3>
    <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-slate-600">Subtopic score</p>
      <div className="flex items-center gap-2 text-sm font-bold text-slate-800"><span>{previous === null || previous === undefined ? '—' : Number(previous).toFixed(1)}</span><span className="text-slate-300">→</span><span className="text-lg text-emerald-700">{hasCurrent ? Number(current).toFixed(1) : '—'}</span><span className="text-[10px]">/ 10</span>{change !== null && change !== 0 && <span className={`rounded-full px-2 py-1 text-[10px] ${change > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>{change > 0 ? '+' : ''}{change.toFixed(1)}</span>}</div>
    </div>
    <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${hasCurrent ? Math.max(0, Math.min(100, Number(current) * 10)) : 0}%` }} /></div>
  </section>;
}

function TeacherAppealDetails({ appeal, onBack, plan, history, testResults, loading, error }) {
  const [relatedView, setRelatedView] = useState('');
  const [actionError, setActionError] = useState('');
  const subtopicHistory = history.filter((item) => Number(item.subtopicId) === Number(appeal.subtopicId));
  const scoreChanged = appeal.currentScore !== null && appeal.currentScore !== undefined
    && appeal.scoreAtSubmission !== null && appeal.scoreAtSubmission !== undefined
    && Number(appeal.currentScore) !== Number(appeal.scoreAtSubmission);

  const download = async () => {
    setActionError('');
    try {
      const { data } = await api.get(`/teacher/plan-appeals/${appeal.id}/report.pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `reclamation-${appeal.id}-report.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      setActionError(requestError.response?.data?.error || 'Unable to download the reclamation report.');
    }
  };
  const share = async () => {
    const summary = `Reclamation: ${appeal.title}\nSubject: ${appeal.subjectName} · ${appeal.className}\nUnit: ${appeal.unitTitle || 'Whole plan'} · ${appeal.subtopicTitle || 'Whole unit'}\nStatus: ${appeal.status}\nPrevious score: ${appeal.scoreAtSubmission ?? 'Not captured'} · Current score: ${appeal.currentScore ?? 'Not scored'}\nDOS: ${appeal.reviewNote || 'Awaiting review'}`;
    try {
      if (navigator.share) await navigator.share({ title: 'My Teacher Plan reclamation', text: summary });
      else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(summary);
      else setActionError('Sharing is not available in this browser.');
    } catch (shareError) {
      if (shareError.name !== 'AbortError') setActionError('Unable to share the reclamation.');
    }
  };

  return <section className="space-y-4">
    <button type="button" onClick={onBack} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">← Back to list</button>
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(230px,0.75fr)_minmax(230px,0.75fr)]">
      <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 p-4"><div><p className="text-[10px] font-bold uppercase tracking-wide text-violet-700">Reclamation details (view)</p><h2 className="mt-1 font-display text-lg font-bold text-slate-900">{appeal.title}</h2></div><Status status={appeal.status} /></header>
        <div className="space-y-4 p-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-xs"><dt className="font-semibold text-slate-500">Subject</dt><dd className="text-slate-800">{appeal.subjectName}</dd><dt className="font-semibold text-slate-500">Class</dt><dd className="text-slate-800">{appeal.className}</dd><dt className="font-semibold text-slate-500">Unit</dt><dd className="text-slate-800">{appeal.unitTitle || 'Whole plan'}</dd><dt className="font-semibold text-slate-500">Subtopic</dt><dd className="text-slate-800">{appeal.subtopicTitle || 'Whole unit / plan'}</dd><dt className="font-semibold text-slate-500">Submitted</dt><dd className="text-slate-800">{formatDate(appeal.createdAt, true)}</dd><dt className="font-semibold text-slate-500">Type</dt><dd className="text-slate-800">{appeal.subtopicId ? 'Subtopic score' : appeal.unitId ? 'Unit review' : 'Whole plan review'}</dd></dl>
          <div><h3 className="text-xs font-bold text-slate-700">Reason</h3><p className="mt-1 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-700">{appeal.reason}</p></div>
          <ScoreComparison appeal={appeal} />
          {appeal.reviewNote && <div><h3 className="text-xs font-bold text-slate-700">DOS response</h3><p className="mt-1 whitespace-pre-wrap rounded-lg bg-cyan-50 p-3 text-xs leading-5 text-cyan-950">{appeal.reviewNote}</p></div>}
        </div>
      </article>
      <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="flex items-center gap-2 font-display font-bold text-slate-800"><ShieldCheck size={16} className="text-violet-700" /> Reclamation history</h2>
        <ol className="mt-4 space-y-4">
          <li className="flex gap-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-emerald-100 text-emerald-700"><CheckCircle2 size={15} /></span><div><p className="text-xs font-bold text-slate-800">Reclamation submitted</p><p className="mt-1 text-[10px] text-slate-500">{formatDate(appeal.createdAt, true)}</p></div></li>
          <li className="flex gap-3"><span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${appeal.status === 'pending' ? 'bg-blue-100 text-blue-700' : appeal.status === 'approved' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>{appeal.status === 'rejected' ? <XCircle size={15} /> : appeal.status === 'approved' ? <CheckCircle2 size={15} /> : <ShieldCheck size={15} />}</span><div><p className="text-xs font-bold text-slate-800">{appeal.status === 'pending' ? 'Under review' : appeal.status[0].toUpperCase() + appeal.status.slice(1)}</p><p className="mt-1 text-[10px] text-slate-500">{appeal.reviewedAt ? `${formatDate(appeal.reviewedAt, true)}${appeal.reviewedByName ? ` · ${appeal.reviewedByName}` : ''}` : 'Awaiting DOS review'}</p></div></li>
          {scoreChanged && <li className="flex gap-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-emerald-100 text-emerald-700"><CheckCircle2 size={15} /></span><div><p className="text-xs font-bold text-slate-800">Score updated</p><p className="mt-1 text-[10px] text-slate-500">{appeal.scoreAtSubmission} → {appeal.currentScore} / 10</p></div></li>}
        </ol>
      </article>
      <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><h2 className="font-display font-bold text-slate-800">Score summary</h2><div className="mt-3 grid grid-cols-3 gap-2 text-center"><div className="rounded-lg bg-slate-50 p-2"><span className="block text-[9px] text-slate-500">Previous</span><b className="text-sm">{appeal.scoreAtSubmission ?? '—'}</b></div><div className="rounded-lg bg-emerald-50 p-2"><span className="block text-[9px] text-slate-500">Current</span><b className="text-sm text-emerald-800">{appeal.currentScore ?? '—'}</b></div><div className="rounded-lg bg-cyan-50 p-2"><span className="block text-[9px] text-slate-500">Change</span><b className="text-sm text-cyan-900">{scoreChanged ? `${Number(appeal.currentScore) - Number(appeal.scoreAtSubmission) > 0 ? '+' : ''}${(Number(appeal.currentScore) - Number(appeal.scoreAtSubmission)).toFixed(1)}` : '—'}</b></div></div></article>
    </div>

    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap gap-2 border-b border-slate-100 p-3">{[['plan', 'Teacher plan'], ['performance', 'Student performance'], ['history', 'Score history']].map(([key, label]) => <button type="button" key={key} onClick={() => setRelatedView(key)} className={`rounded-lg px-3 py-2 text-[10px] font-bold ${relatedView === key ? 'bg-[#176f7a] text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{label}</button>)}</div>
      {loading ? <p className="p-5 text-sm text-slate-500">Loading reclamation details…</p> : relatedView === 'plan' ? <div className="grid gap-4 p-4 lg:grid-cols-2">
        <article className="rounded-xl border border-slate-100 p-4"><h3 className="text-xs font-bold text-slate-800">Teacher Plan · {appeal.academicYear}</h3><p className="mt-1 text-xs text-slate-500">{appeal.subjectName} · {appeal.className}</p><div className="mt-3 space-y-2">{(plan?.units || []).map((unit) => <div key={unit.id} className="rounded-lg bg-slate-50 p-3"><p className="text-xs font-bold text-slate-800">{unit.title}</p>{unit.subtopics.map((subtopic) => <p key={subtopic.id} className={`mt-1 text-[10px] ${Number(subtopic.id) === Number(appeal.subtopicId) ? 'font-bold text-cyan-900' : 'text-slate-600'}`}>{subtopic.title} · {subtopic.score === null || subtopic.score === undefined ? 'Not scored' : `${Number(subtopic.score).toFixed(1)}/10`}</p>)}</div>)}</div></article>
        <article className="rounded-xl border border-slate-100 p-4"><h3 className="text-xs font-bold text-slate-800">Related materials</h3>{[['plan', 'Teacher Plan units and subtopics'], ['history', 'Subtopic score history'], ['performance', 'Student performance']].map(([tab, label]) => <button type="button" key={tab} onClick={() => setRelatedView(tab)} className="mt-2 flex w-full items-center justify-between rounded-lg border border-slate-100 p-3 text-left text-xs hover:bg-slate-50"><span>{label}</span><Eye size={14} className="text-blue-700" /></button>)}</article>
      </div> : relatedView === 'history' ? <div className="space-y-2 p-4">{subtopicHistory.map((item) => <article key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-100 p-3"><div><p className="text-xs font-bold text-slate-800">{item.unitTitle} · {item.subtopicTitle}</p><p className="mt-1 text-[10px] text-slate-500">{formatDate(item.scoredAt, true)} · {item.scoredByName || 'DOS'}</p></div><div className="text-right"><b className="text-sm text-emerald-800">{Number(item.score).toFixed(1)} / 10</b>{item.scoreNote && <p className="mt-1 max-w-sm text-[10px] text-slate-500">{item.scoreNote}</p>}</div></article>)}{!subtopicHistory.length && <p className="py-8 text-center text-sm text-slate-500">No score history is available for this reclamation.</p>}</div> : <div className="p-4"><h3 className="text-sm font-bold text-slate-800">Student performance for linked tests</h3>{testResults.length ? <div className="mt-3 grid gap-3 md:grid-cols-2">{testResults.map(({ test, results, statistics }) => <article key={test.id} className="rounded-xl border border-slate-100 p-3"><p className="text-xs font-bold text-slate-800">{test.title}</p><p className="mt-1 text-[10px] text-slate-500">{test.unitTitle} · Average {statistics.averageScore}%</p>{results.filter((result) => result.status !== 'in_progress').slice(0, 6).map((result) => <div key={result.attemptId} className="mt-2 flex justify-between gap-2 border-t border-slate-100 pt-2 text-[10px]"><span>{result.studentName}</span><b>{result.percentage}%</b></div>)}</article>)}</div> : <p className="mt-3 text-sm text-slate-500">No linked test results are available for this plan.</p>}</div>}
    </section>
    {actionError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-800">{actionError}</p>}
    <div className="flex flex-wrap justify-end gap-2 rounded-xl border border-slate-200 bg-white p-3">
      <button type="button" onClick={() => void download()} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-800"><Download size={14} /> Download report (PDF)</button>
      <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-800"><Printer size={14} /> Print</button>
      <button type="button" onClick={() => void share()} className="inline-flex items-center gap-2 rounded-lg bg-violet-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-violet-800"><Share2 size={14} /> Share</button>
    </div>
  </section>;
}

export default function TeacherPlanAppeals({ preferredPlanId = '', initialPage = 'list', onInitialPageConsumed }) {
  const [appeals, setAppeals] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [view, setView] = useState({ page: initialPage, appealId: '' });
  const [form, setForm] = useState({ planId: preferredPlanId, unitId: '', subtopicId: '', title: '', reason: '' });
  const [plan, setPlan] = useState(null);
  const [detailPlan, setDetailPlan] = useState(null);
  const [history, setHistory] = useState([]);
  const [testResults, setTestResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [planLoading, setPlanLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [notice, setNotice] = useState('');
  const [filters, setFilters] = useState({ search: '', subject: '', unit: '', type: '', status: '', startDate: '', endDate: '' });
  const [page, setPage] = useState(1);
  const pageSize = 8;
  const consumeInitialPage = useCallback(() => {
    onInitialPageConsumed?.();
  }, [onInitialPageConsumed]);

  useEffect(() => {
    consumeInitialPage();
  }, [consumeInitialPage]);

  const refreshData = async () => {
    const [appealResponse, planResponse] = await Promise.all([api.get('/teacher/plan-appeals'), api.get('/teacher/plans')]);
    setAppeals(appealResponse.data.appeals || []);
    setAssignments(planResponse.data.assignments || []);
  };

  useEffect(() => {
    let active = true;
    Promise.all([api.get('/teacher/plan-appeals'), api.get('/teacher/plans')]).then(([appealResponse, planResponse]) => {
      if (active) {
        setAppeals(appealResponse.data.appeals || []);
        setAssignments(planResponse.data.assignments || []);
      }
    }).catch((requestError) => {
      if (active) setError(requestError.response?.data?.error || 'Unable to load your reclamations.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const planId = view.page === 'create' ? form.planId : '';
    if (!planId) return undefined;
    let active = true;
    api.get(`/teacher/plans/${planId}`).then(({ data }) => {
      if (active) setPlan(data.plan);
    }).catch((requestError) => {
      if (active) {
        setError(requestError.response?.data?.error || 'Unable to load the selected teacher plan.');
      }
    }).finally(() => {
      if (active) setPlanLoading(false);
    });
    return () => { active = false; };
  }, [form.planId, view.page]);

  const selectedAppeal = appeals.find((appeal) => String(appeal.id) === view.appealId);
  useEffect(() => {
    if (view.page !== 'details' || !selectedAppeal) return undefined;
    let active = true;
    const loadDetails = async () => {
      try {
        const [planResponse, historyResponse] = await Promise.all([
          api.get(`/teacher/plans/${selectedAppeal.planId}`),
          api.get(`/teacher/plans/${selectedAppeal.planId}/score-history`),
        ]);
        const tests = (planResponse.data.plan.units || []).flatMap((unit) => (unit.tests || []).filter((test) => test.testId).map((test) => ({ ...test, unitTitle: unit.title })));
        const results = await Promise.all(tests.map(async (test) => {
          const { data } = await api.get(`/teacher/tests/${test.testId}/results`);
          return { test, results: data.results || [], statistics: data.statistics || {} };
        }));
        if (active) {
          setDetailPlan(planResponse.data.plan);
          setHistory(historyResponse.data.history || []);
          setTestResults(results);
        }
      } catch (requestError) {
        if (active) setDetailError(requestError.response?.data?.error || 'Unable to load reclamation details.');
      } finally {
        if (active) setDetailLoading(false);
      }
    };
    void loadDetails();
    return () => { active = false; };
  }, [view.page, selectedAppeal]);

  const availablePlans = assignments.filter((item) => item.planId);
  const subjects = [...new Set(appeals.map((appeal) => appeal.subjectName))];
  const unitNames = [...new Set(appeals.map((appeal) => appeal.unitTitle).filter(Boolean))];
  const filtered = useMemo(() => appeals.filter((appeal) => {
    const type = appeal.subtopicId ? 'Subtopic' : appeal.unitId ? 'Unit' : 'Whole plan';
    const search = `${appeal.title} ${appeal.reason} ${appeal.subjectName} ${appeal.unitTitle || ''} ${appeal.subtopicTitle || ''}`.toLowerCase();
    const created = appeal.createdAt ? new Date(appeal.createdAt) : null;
    return (!filters.search || search.includes(filters.search.toLowerCase()))
      && (!filters.subject || appeal.subjectName === filters.subject)
      && (!filters.unit || appeal.unitTitle === filters.unit)
      && (!filters.type || type === filters.type)
      && (!filters.status || appeal.status === filters.status)
      && (!filters.startDate || (created && created >= new Date(`${filters.startDate}T00:00:00`)))
      && (!filters.endDate || (created && created <= new Date(`${filters.endDate}T23:59:59`)));
  }), [appeals, filters]);
  const stats = appeals.reduce((result, appeal) => {
    result[appeal.status] = (result[appeal.status] || 0) + 1;
    return result;
  }, { pending: 0, approved: 0, rejected: 0 });
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const changeFilter = (key, value) => {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
  };

  const openCreate = () => {
    setError('');
    setNotice('');
    setPlan(null);
    setPlanLoading(Boolean(preferredPlanId));
    setForm({ planId: preferredPlanId || '', unitId: '', subtopicId: '', title: '', reason: '' });
    setView({ page: 'create', appealId: '' });
  };
  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await api.post('/teacher/plan-appeals', {
        planId: Number(form.planId),
        unitId: form.unitId ? Number(form.unitId) : null,
        subtopicId: form.subtopicId ? Number(form.subtopicId) : null,
        title: form.title.trim(),
        reason: form.reason.trim(),
      });
      await refreshData();
      setNotice('Reclamation submitted to DOS for review.');
      setView({ page: 'list', appealId: '' });
      setForm({ planId: '', unitId: '', subtopicId: '', title: '', reason: '' });
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to submit the reclamation.');
    } finally {
      setSaving(false);
    }
  };

  if (view.page === 'details' && selectedAppeal) return <TeacherAppealDetails
    appeal={selectedAppeal}
    onBack={() => { setView({ page: 'list', appealId: '' }); setDetailPlan(null); setHistory([]); setTestResults([]); }}
    plan={detailPlan}
    history={history}
    testResults={testResults}
    loading={detailLoading}
    error={detailError}
  />;

  if (view.page === 'create') return <section className="mx-auto max-w-3xl space-y-4">
    <button type="button" onClick={() => setView({ page: 'list', appealId: '' })} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">← Back to reclamations</button>
    <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="border-b border-slate-100 bg-gradient-to-r from-blue-50 to-violet-50 p-5"><p className="text-[10px] font-bold uppercase tracking-wide text-violet-700">Teacher Plan · Reclamations</p><h2 className="mt-1 font-display text-xl font-bold text-slate-900">Create reclamation</h2><p className="mt-1 text-xs text-slate-600">Ask DOS to review a score or a complete unit using your saved teacher plan.</p></header>
      <div className="space-y-4 p-5">
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-800">{error}</p>}
        <label className="block text-xs font-bold text-slate-700">Teacher plan<select required value={form.planId} onChange={(event) => { const planId = event.target.value; setPlan(null); setPlanLoading(Boolean(planId)); setForm((current) => ({ ...current, planId, unitId: '', subtopicId: '' })); }} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal"><option value="">Select a saved plan</option>{availablePlans.map((item) => <option key={item.planId} value={item.planId}>{item.subjectName} · {item.className} · {item.academicYear}</option>)}</select></label>
        {availablePlans.length === 0 && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">Create and save a Teacher Plan before submitting a reclamation.</p>}
        {form.planId && <label className="block text-xs font-bold text-slate-700">Unit / scope<select value={form.unitId} onChange={(event) => setForm((current) => ({ ...current, unitId: event.target.value, subtopicId: '' }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal"><option value="">Whole plan</option>{plan?.units.map((unit) => <option key={unit.id} value={unit.id}>{unit.title}</option>)}</select></label>}
        {form.unitId && <label className="block text-xs font-bold text-slate-700">Subtopic (optional)<select value={form.subtopicId} onChange={(event) => setForm((current) => ({ ...current, subtopicId: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal"><option value="">Entire unit</option>{plan?.units.find((unit) => String(unit.id) === form.unitId)?.subtopics.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>}
        {form.subtopicId && <div className="rounded-lg bg-cyan-50 p-3 text-xs text-cyan-950"><b>Saved score:</b> {plan?.units.flatMap((unit) => unit.subtopics).find((item) => String(item.id) === form.subtopicId)?.score ?? 'Not scored'} / 10</div>}
        <label className="block text-xs font-bold text-slate-700">Reclamation title<input required maxLength={180} value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} placeholder="Briefly describe what should be reviewed" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-normal" /></label>
        <label className="block text-xs font-bold text-slate-700">Reason for reclamation<textarea required maxLength={4000} rows="6" value={form.reason} onChange={(event) => setForm((current) => ({ ...current, reason: event.target.value }))} placeholder="Explain why you are requesting a review" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-normal" /><span className="mt-1 block text-right text-[10px] font-normal text-slate-400">{form.reason.length}/4000</span></label>
        <p className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-[11px] text-slate-500">Attachments are not supported by the current reclamation system. Your plan, unit, subtopic, score, and explanation will be submitted to DOS.</p>
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" onClick={() => setView({ page: 'list', appealId: '' })} className="rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-600">Cancel</button><button type="submit" disabled={saving || !availablePlans.length || planLoading} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"><Send size={14} />{saving ? 'Submitting…' : 'Submit to DOS'}</button></div>
      </div>
    </form>
  </section>;

  return <section className="space-y-5">
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}<button type="button" onClick={() => setNotice('')} className="ml-3 font-bold" aria-label="Dismiss">×</button></p>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Metric label="My reclamations" value={appeals.length} color="bg-blue-50 text-blue-700" icon={ShieldCheck} />
      <Metric label="Pending" value={stats.pending} percentage={appeals.length ? Math.round(stats.pending / appeals.length * 100) : 0} color="bg-amber-50 text-amber-700" icon={ShieldCheck} />
      <Metric label="Approved" value={stats.approved} percentage={appeals.length ? Math.round(stats.approved / appeals.length * 100) : 0} color="bg-emerald-50 text-emerald-700" icon={CheckCircle2} />
      <Metric label="Rejected" value={stats.rejected} percentage={appeals.length ? Math.round(stats.rejected / appeals.length * 100) : 0} color="bg-rose-50 text-rose-700" icon={XCircle} />
    </div>
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 font-display font-bold text-slate-800"><Filter size={16} className="text-blue-700" />Search and filter</h2><button type="button" onClick={openCreate} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-800"><Plus size={15} />Create reclamation</button></div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-[10px] font-semibold text-slate-600">Subject<select value={filters.subject} onChange={(event) => changeFilter('subject', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"><option value="">All subjects</option>{subjects.map((subject) => <option key={subject} value={subject}>{subject}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600">Unit<select value={filters.unit} onChange={(event) => changeFilter('unit', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"><option value="">All units</option>{unitNames.map((unit) => <option key={unit} value={unit}>{unit}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600">Type<select value={filters.type} onChange={(event) => changeFilter('type', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"><option value="">All types</option>{['Subtopic', 'Unit', 'Whole plan'].map((type) => <option key={type} value={type}>{type}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600">Status<select value={filters.status} onChange={(event) => changeFilter('status', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"><option value="">All statuses</option>{['pending', 'approved', 'rejected'].map((status) => <option key={status} value={status}>{status}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600 sm:col-span-2">From date<input type="date" value={filters.startDate} onChange={(event) => changeFilter('startDate', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
        <label className="text-[10px] font-semibold text-slate-600 sm:col-span-2">To date<input type="date" value={filters.endDate} onChange={(event) => changeFilter('endDate', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
      </div>
    </section>
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4"><div><h2 className="font-display font-bold text-slate-800">My reclamation list</h2><p className="mt-1 text-[10px] text-slate-500">{pageRows.length ? (currentPage - 1) * pageSize + 1 : 0}–{(currentPage - 1) * pageSize + pageRows.length} of {filtered.length} records</p></div><label className="relative"><Search size={13} className="absolute left-2.5 top-2.5 text-slate-400" /><input value={filters.search} onChange={(event) => changeFilter('search', event.target.value)} placeholder="Search title or reason…" className="rounded-lg border border-slate-200 py-2 pl-8 pr-3 text-[10px]" /></label></header>
      <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-xs">
        <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-3">#</th><th className="px-3 py-3">Date</th><th className="px-3 py-3">Title</th><th className="px-3 py-3">Subject</th><th className="px-3 py-3">Unit / subtopic</th><th className="px-3 py-3">Type</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Reviewed by</th><th className="px-3 py-3">Action</th></tr></thead>
        <tbody className="divide-y divide-slate-100">{pageRows.map((appeal, index) => <tr key={appeal.id} className="hover:bg-slate-50"><td className="px-3 py-3 text-slate-400">{(currentPage - 1) * pageSize + index + 1}</td><td className="px-3 py-3 text-slate-600">{formatDate(appeal.createdAt)}</td><td className="px-3 py-3 font-semibold text-slate-800">{appeal.title}</td><td className="px-3 py-3 text-slate-600">{appeal.subjectName}<span className="mt-1 block text-[10px] text-slate-400">{appeal.className}</span></td><td className="px-3 py-3 text-slate-600">{appeal.unitTitle || 'Whole plan'}<span className="mt-1 block text-[10px] text-slate-400">{appeal.subtopicTitle || 'Whole unit'}</span></td><td className="px-3 py-3 text-slate-600">{appeal.subtopicId ? 'Subtopic' : appeal.unitId ? 'Unit' : 'Whole plan'}</td><td className="px-3 py-3"><Status status={appeal.status} /></td><td className="px-3 py-3 text-slate-500">{appeal.reviewedByName || '—'}</td><td className="px-3 py-3"><div className="flex gap-1"><button type="button" onClick={() => setView({ page: 'details', appealId: String(appeal.id) })} aria-label={`View ${appeal.title}`} title="View reclamation" className="rounded-md bg-blue-50 p-1.5 text-blue-700 hover:bg-blue-100"><Eye size={14} /></button><button type="button" onClick={() => void (async () => { try { const { data } = await api.get(`/teacher/plan-appeals/${appeal.id}/report.pdf`, { responseType: 'blob' }); const url = URL.createObjectURL(data); const link = document.createElement('a'); link.href = url; link.download = `reclamation-${appeal.id}.pdf`; link.click(); URL.revokeObjectURL(url); } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to download the report.'); } })()} aria-label={`Download ${appeal.title}`} title="Download report" className="rounded-md bg-emerald-50 p-1.5 text-emerald-700 hover:bg-emerald-100"><Download size={14} /></button></div></td></tr>)}{!pageRows.length && <tr><td colSpan="9" className="px-4 py-10 text-center text-sm text-slate-500">{loading ? 'Loading reclamations…' : 'No reclamations match your filters.'}</td></tr>}</tbody>
      </table></div>
      {pageCount > 1 && <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3"><span className="text-[10px] text-slate-500">Page {currentPage} of {pageCount}</span><div className="flex gap-2"><button type="button" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs disabled:opacity-40">Previous</button><button type="button" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs disabled:opacity-40">Next</button></div></div>}
    </section>
  </section>;
}
