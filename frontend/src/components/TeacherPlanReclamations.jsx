import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, Eye, Filter, Printer, Search, Share2, ShieldCheck, XCircle } from 'lucide-react';
import api from '../lib/api';

const formatDate = (value, includeTime = false) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : includeTime ? date.toLocaleString() : date.toLocaleDateString();
};

function Status({ value }) {
  const styles = value === 'approved'
    ? 'bg-emerald-100 text-emerald-800'
    : value === 'rejected' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800';
  return <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold capitalize ${styles}`}>{value}</span>;
}

function Metric({ title, value, percent, color, icon: Icon }) {
  return <article className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${color}`}><Icon size={18} /></span>
    <div className="min-w-0"><p className="text-[10px] font-semibold text-slate-500">{title}</p><b className="text-xl text-slate-800">{value}</b></div>
    {percent !== undefined && <span className="ml-auto text-xs font-bold text-slate-500">{percent}%</span>}
  </article>;
}

function ScoreBar({ previous, current }) {
  const validCurrent = current !== null && current !== undefined && Number.isFinite(Number(current));
  const percentage = validCurrent ? Math.max(0, Math.min(100, Number(current) * 10)) : 0;
  const change = validCurrent && previous !== null && previous !== undefined ? Number(current) - Number(previous) : null;
  return <div className="rounded-xl border border-slate-200 p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Affected subtopic score</p><p className="mt-1 text-xs text-slate-700">Previous: <b>{previous === null || previous === undefined ? 'Not captured' : `${Number(previous).toFixed(1)} / 10`}</b></p></div>
      <div className="flex items-center gap-2 text-sm font-bold text-slate-700"><span>{previous === null || previous === undefined ? '—' : Number(previous).toFixed(1)}</span><span className="text-slate-300">→</span><span className="text-lg text-cyan-800">{validCurrent ? Number(current).toFixed(1) : '—'}</span><span className="text-xs">/ 10</span>{change !== null && change !== 0 && <span className={`rounded-full px-2 py-1 text-[10px] ${change > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>{change > 0 ? '+' : ''}{change.toFixed(1)}</span>}</div>
    </div>
    <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-cyan-700 transition-all" style={{ width: `${percentage}%` }} /></div>
  </div>;
}

function ReclamationDetails({ appeal, onBack, onDecision, plan, history, testResults, loading, loadError, busy }) {
  const [decision, setDecision] = useState(appeal.status === 'pending' ? 'approved' : appeal.status);
  const [reviewNote, setReviewNote] = useState(appeal.reviewNote || '');
  const [revisedScore, setRevisedScore] = useState(appeal.currentScore ?? '');
  const [detailTab, setDetailTab] = useState('details');
  const [actionError, setActionError] = useState('');
  const canReviseScore = appeal.status === 'pending' && appeal.subtopicId && appeal.completedAt;
  const submitDecision = async () => {
    setActionError('');
    try {
      const score = canReviseScore && revisedScore !== ''
        && (appeal.currentScore === null || appeal.currentScore === undefined || Number(revisedScore) !== Number(appeal.currentScore))
        ? Number(revisedScore)
        : undefined;
      if (score !== undefined && (!Number.isFinite(score) || score < 0 || score > 10)) {
        setActionError('Enter a revised score between 0 and 10.');
        return;
      }
      await onDecision(appeal.id, decision, reviewNote, score);
    } catch (error) {
      setActionError(error.response?.data?.error || 'Unable to save the reclamation decision.');
    }
  };
  const scoreHistory = history.filter((item) => Number(item.subtopicId) === Number(appeal.subtopicId));
  const units = plan?.units || [];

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
    } catch (error) {
      setActionError(error.response?.data?.error || 'Unable to download the reclamation report.');
    }
  };
  const share = async () => {
    const summary = `Reclamation: ${appeal.title}\nTeacher: ${appeal.teacherName}\nSubject: ${appeal.subjectName} · ${appeal.className}\nUnit: ${appeal.unitTitle || 'Whole plan'} · ${appeal.subtopicTitle || 'Whole unit'}\nStatus: ${appeal.status}\nPrevious score: ${appeal.scoreAtSubmission ?? 'Not scored'} · Current score: ${appeal.currentScore ?? 'Not scored'}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Teacher plan reclamation', text: summary });
      else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(summary);
      else setActionError('Sharing is not available in this browser.');
    } catch (error) {
      if (error.name !== 'AbortError') setActionError('Unable to share the reclamation.');
    }
  };

  return <section className="space-y-4">
    <button type="button" onClick={onBack} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">← Back to list</button>
    {loadError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{loadError}</p>}
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(220px,0.7fr)_minmax(220px,0.7fr)]">
      <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4"><div><p className="text-[10px] font-bold uppercase tracking-wide text-violet-700">Reclamation details (view)</p><h2 className="mt-1 font-display text-lg font-bold text-slate-900">{appeal.title}</h2></div><Status value={appeal.status} /></header>
        <div className="space-y-4 p-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-xs"><dt className="font-semibold text-slate-500">Teacher</dt><dd className="font-semibold text-slate-800">{appeal.teacherName}</dd><dt className="font-semibold text-slate-500">Subject / Class</dt><dd className="text-slate-800">{appeal.subjectName} · {appeal.className}</dd><dt className="font-semibold text-slate-500">Unit</dt><dd className="text-slate-800">{appeal.unitTitle || 'Whole plan'}</dd><dt className="font-semibold text-slate-500">Subtopic</dt><dd className="text-slate-800">{appeal.subtopicTitle || 'Whole unit / plan'}</dd><dt className="font-semibold text-slate-500">Submitted</dt><dd className="text-slate-800">{formatDate(appeal.createdAt, true)}</dd></dl>
          <div><h3 className="text-xs font-bold text-slate-700">Reason</h3><p className="mt-1 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-700">{appeal.reason}</p></div>
          <ScoreBar previous={appeal.scoreAtSubmission} current={appeal.currentScore} />
        </div>
      </article>

      <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="flex items-center gap-2 font-display font-bold text-slate-800"><ShieldCheck size={16} className="text-violet-700" /> Review and decision</h2>
        {appeal.status === 'pending' ? <div className="mt-4 space-y-3">
          <label className="block text-[10px] font-bold text-slate-600">Decision<select value={decision} onChange={(event) => setDecision(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs"><option value="approved">Approve</option><option value="rejected">Reject</option></select></label>
          {canReviseScore && decision === 'approved' && <label className="block text-[10px] font-bold text-slate-600">Revised subtopic score (0–10)<input type="number" min="0" max="10" step="0.5" value={revisedScore} onChange={(event) => setRevisedScore(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs" /><span className="mt-1 block font-normal text-slate-500">{appeal.currentScore === null || appeal.currentScore === undefined ? 'Enter a score to add the first grade for this completed subtopic.' : 'Leave unchanged to keep the saved score.'}</span></label>}
          <label className="block text-[10px] font-bold text-slate-600">DOS review comments<textarea rows="5" maxLength={4000} value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} placeholder="Explain the decision to the teacher" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs font-normal" /></label>
          <button type="button" disabled={busy} onClick={() => void submitDecision()} className={`w-full rounded-lg px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50 ${decision === 'approved' ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-rose-700 hover:bg-rose-800'}`}>{busy ? 'Saving decision…' : decision === 'approved' ? 'Approve reclamation' : 'Reject reclamation'}</button>
        </div> : <div className="mt-4 rounded-xl bg-slate-50 p-3 text-xs"><p className="font-bold text-slate-800">Decision: <Status value={appeal.status} /></p><p className="mt-2 text-slate-600">Reviewed by: {appeal.reviewedByName || 'DOS'}</p><p className="mt-1 text-slate-600">Date: {formatDate(appeal.reviewedAt, true)}</p>{appeal.reviewNote && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-white p-3 text-slate-700">{appeal.reviewNote}</p>}</div>}
        {actionError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-800">{actionError}</p>}
      </article>

      <div className="space-y-4">
        <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><h2 className="font-display font-bold text-slate-800">Reclamation history</h2><ol className="mt-4 space-y-4">
          <li className="flex gap-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-emerald-100 text-emerald-700"><CheckCircle2 size={15} /></span><div><p className="text-xs font-bold text-slate-800">Reclamation submitted</p><p className="mt-1 text-[10px] text-slate-500">{formatDate(appeal.createdAt, true)} by {appeal.teacherName}</p></div></li>
          <li className="flex gap-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-blue-100 text-blue-700"><ShieldCheck size={15} /></span><div><p className="text-xs font-bold text-slate-800">{appeal.status === 'pending' ? 'Under review' : `${appeal.status[0].toUpperCase()}${appeal.status.slice(1)}`}</p><p className="mt-1 text-[10px] text-slate-500">{appeal.reviewedAt ? `${formatDate(appeal.reviewedAt, true)}${appeal.reviewedByName ? ` by ${appeal.reviewedByName}` : ''}` : 'Awaiting DOS review'}</p></div></li>
          {appeal.status === 'approved' && appeal.currentScore !== null && appeal.currentScore !== undefined && <li className="flex gap-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-emerald-100 text-emerald-700"><CheckCircle2 size={15} /></span><div><p className="text-xs font-bold text-slate-800">Score reviewed</p><p className="mt-1 text-[10px] text-slate-500">{appeal.scoreAtSubmission ?? '—'} → {appeal.currentScore} / 10</p></div></li>}
        </ol></article>
        <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><h2 className="font-display font-bold text-slate-800">Affected score</h2><div className="mt-3 grid grid-cols-3 gap-2 text-center"><div className="rounded-lg bg-slate-50 p-2"><span className="block text-[9px] text-slate-500">Previous</span><b className="text-sm">{appeal.scoreAtSubmission ?? '—'}</b></div><div className="rounded-lg bg-cyan-50 p-2"><span className="block text-[9px] text-cyan-800">Current</span><b className="text-sm text-cyan-900">{appeal.currentScore ?? '—'}</b></div><div className={`rounded-lg p-2 ${appeal.currentScore !== null && appeal.currentScore !== undefined && appeal.scoreAtSubmission !== null && appeal.scoreAtSubmission !== undefined && Number(appeal.currentScore) !== Number(appeal.scoreAtSubmission) ? 'bg-emerald-50' : 'bg-slate-50'}`}><span className="block text-[9px] text-slate-500">Change</span><b className="text-sm">{appeal.currentScore !== null && appeal.currentScore !== undefined && appeal.scoreAtSubmission !== null && appeal.scoreAtSubmission !== undefined ? `${Number(appeal.currentScore) - Number(appeal.scoreAtSubmission) > 0 ? '+' : ''}${(Number(appeal.currentScore) - Number(appeal.scoreAtSubmission)).toFixed(1)}` : '—'}</b></div></div></article>
      </div>
    </div>

    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap gap-2 border-b border-slate-100 p-3">{[['details', 'Plan and subtopic details'], ['performance', 'Student performance'], ['score-history', 'Score history']].map(([key, title]) => <button type="button" key={key} onClick={() => setDetailTab(key)} className={`rounded-lg px-3 py-2 text-[10px] font-bold ${detailTab === key ? 'bg-[#176f7a] text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{title}</button>)}</div>
      {loading ? <p className="p-5 text-sm text-slate-500">Loading related plan details…</p> : detailTab === 'details' ? <div className="grid gap-4 p-4 lg:grid-cols-2">
        <article className="rounded-xl border border-slate-100 p-4"><h3 className="text-xs font-bold text-slate-800">Teacher Plan · {appeal.academicYear}</h3><p className="mt-1 text-xs text-slate-500">{appeal.subjectName} · {appeal.className} · Pass target {plan?.passPercentage ?? '—'}%</p><div className="mt-3 space-y-2">{units.map((unit) => <div key={unit.id} className="rounded-lg bg-slate-50 p-3"><p className="text-xs font-bold text-slate-800">{unit.title}</p>{unit.subtopics?.map((subtopic) => <p key={subtopic.id} className={`mt-1 text-[10px] ${Number(subtopic.id) === Number(appeal.subtopicId) ? 'font-bold text-cyan-900' : 'text-slate-600'}`}>{subtopic.title} · {subtopic.score === null || subtopic.score === undefined ? 'Not scored' : `${subtopic.score}/10`}</p>)}</div>)}</div></article>
        <article className="rounded-xl border border-slate-100 p-4"><h3 className="text-xs font-bold text-slate-800">Related materials</h3><button type="button" onClick={() => setDetailTab('details')} className="mt-3 flex w-full items-center justify-between rounded-lg border border-slate-100 p-3 text-left text-xs hover:bg-slate-50"><span>Teacher plan units and subtopics</span><Eye size={14} className="text-blue-700" /></button><button type="button" onClick={() => setDetailTab('score-history')} className="mt-2 flex w-full items-center justify-between rounded-lg border border-slate-100 p-3 text-left text-xs hover:bg-slate-50"><span>Subtopic score details</span><Eye size={14} className="text-blue-700" /></button><button type="button" onClick={() => setDetailTab('performance')} className="mt-2 flex w-full items-center justify-between rounded-lg border border-slate-100 p-3 text-left text-xs hover:bg-slate-50"><span>Student performance</span><Eye size={14} className="text-blue-700" /></button></article>
      </div> : detailTab === 'score-history' ? <div className="space-y-2 p-4">{scoreHistory.map((item) => <article key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-100 p-3"><div><p className="text-xs font-bold text-slate-800">{item.unitTitle} · {item.subtopicTitle}</p><p className="mt-1 text-[10px] text-slate-500">{formatDate(item.scoredAt, true)} · {item.scoredByName || 'DOS'}</p></div><div className="text-right"><b className="text-sm text-cyan-900">{Number(item.score).toFixed(1)} / 10</b>{item.scoreNote && <p className="mt-1 max-w-sm text-[10px] text-slate-500">{item.scoreNote}</p>}</div></article>)}{!scoreHistory.length && <p className="py-8 text-center text-sm text-slate-500">No subtopic score history is available for this reclamation.</p>}</div> : <div className="p-4">
        <h3 className="text-sm font-bold text-slate-800">Student performance for related tests</h3>
        {testResults.length ? <div className="mt-3 grid gap-3 md:grid-cols-2">{testResults.map(({ test, results, statistics }) => <article key={test.id} className="rounded-xl border border-slate-100 p-3"><p className="text-xs font-bold text-slate-800">{test.title}</p><p className="mt-1 text-[10px] text-slate-500">{test.unitTitle} · Average score {statistics.averageScore}%</p>{results.filter((item) => item.status !== 'in_progress').slice(0, 6).map((result) => <div key={result.attemptId} className="mt-2 flex justify-between gap-2 border-t border-slate-100 pt-2 text-[10px]"><span>{result.studentName}</span><b>{result.percentage}%</b></div>)}</article>)}</div> : <p className="mt-3 text-sm text-slate-500">No linked test results are available for this plan.</p>}
      </div>}
    </section>

    <div className="flex flex-wrap justify-end gap-2 rounded-xl border border-slate-200 bg-white p-3">
      <button type="button" onClick={() => void download()} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-800"><Download size={14} /> Download report (PDF)</button>
      <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-800"><Printer size={14} /> Print</button>
      <button type="button" onClick={() => void share()} className="inline-flex items-center gap-2 rounded-lg bg-violet-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-violet-800"><Share2 size={14} /> Share</button>
    </div>
  </section>;
}

export default function TeacherPlanReclamations() {
  const [appeals, setAppeals] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [plan, setPlan] = useState(null);
  const [history, setHistory] = useState([]);
  const [testResults, setTestResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [busy, setBusy] = useState(false);
  const [filters, setFilters] = useState({ search: '', teacherId: '', subjectId: '', unit: '', status: '', startDate: '', endDate: '' });
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const loadAppeals = async () => {
    try {
      const { data } = await api.get('/teacher/plan-appeals');
      setAppeals(data.appeals || []);
      return data.appeals || [];
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to refresh reclamations.');
      throw requestError;
    }
  };

  useEffect(() => {
    let active = true;
    api.get('/teacher/plan-appeals').then(({ data }) => {
      if (active) setAppeals(data.appeals || []);
    }).catch((requestError) => {
      if (active) setError(requestError.response?.data?.error || 'Unable to load reclamations.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!selectedId) return undefined;
    let active = true;
    const loadDetail = async () => {
      setDetailLoading(true);
      setDetailError('');
      try {
        const appeal = appeals.find((item) => String(item.id) === selectedId);
        if (!appeal) throw new Error('Reclamation not found in the loaded list.');
        const [planResponse, historyResponse] = await Promise.all([
          api.get(`/teacher/plans/${appeal.planId}`),
          api.get(`/teacher/plans/${appeal.planId}/score-history`),
        ]);
        const tests = (planResponse.data.plan.units || []).flatMap((unit) => (unit.tests || []).filter((test) => test.testId).map((test) => ({ ...test, unitTitle: unit.title })));
        const testData = await Promise.all(tests.map(async (test) => {
          const { data } = await api.get(`/teacher/tests/${test.testId}/results`);
          return { test, results: data.results || [], statistics: data.statistics || {} };
        }));
        if (active) {
          setPlan(planResponse.data.plan);
          setHistory(historyResponse.data.history || []);
          setTestResults(testData);
        }
      } catch (requestError) {
        if (active) setDetailError(requestError.response?.data?.error || requestError.message || 'Unable to load reclamation details.');
      } finally {
        if (active) setDetailLoading(false);
      }
    };
    void loadDetail();
    return () => { active = false; };
  }, [selectedId, appeals]);

  const teachers = useMemo(() => [...new Map(appeals.map((item) => [String(item.teacherId), item.teacherName])).entries()], [appeals]);
  const subjects = useMemo(() => [...new Map(appeals.map((item) => [String(item.subjectName), item.subjectName])).entries()], [appeals]);
  const units = useMemo(() => [...new Set(appeals.map((item) => item.unitTitle).filter(Boolean))], [appeals]);
  const filtered = useMemo(() => appeals.filter((item) => {
    const searchable = `${item.teacherName} ${item.subjectName} ${item.title} ${item.reason} ${item.unitTitle || ''} ${item.subtopicTitle || ''}`.toLowerCase();
    const date = item.createdAt ? new Date(item.createdAt) : null;
    return (!filters.search || searchable.includes(filters.search.toLowerCase()))
      && (!filters.teacherId || String(item.teacherId) === filters.teacherId)
      && (!filters.subjectId || item.subjectName === filters.subjectId)
      && (!filters.unit || item.unitTitle === filters.unit)
      && (!filters.status || item.status === filters.status)
      && (!filters.startDate || (date && date >= new Date(`${filters.startDate}T00:00:00`)))
      && (!filters.endDate || (date && date <= new Date(`${filters.endDate}T23:59:59`)));
  }), [appeals, filters]);
  const stats = useMemo(() => appeals.reduce((total, item) => {
    total[item.status] = (total[item.status] || 0) + 1;
    return total;
  }, { pending: 0, approved: 0, rejected: 0 }), [appeals]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const selectedAppeal = appeals.find((item) => String(item.id) === selectedId);
  const changeFilter = (key, value) => {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
  };

  const decide = async (appealId, status, reviewNote, score) => {
    setBusy(true);
    try {
      await api.patch(`/teacher/plan-appeals/${appealId}`, { status, reviewNote, ...(score === undefined ? {} : { score }) });
      const refreshed = await loadAppeals();
      const updated = refreshed.find((item) => String(item.id) === String(appealId));
      if (updated) setSelectedId(String(appealId));
      const [planResponse, historyResponse] = await Promise.all([
        api.get(`/teacher/plans/${selectedAppeal.planId}`),
        api.get(`/teacher/plans/${selectedAppeal.planId}/score-history`),
      ]);
      setPlan(planResponse.data.plan);
      setHistory(historyResponse.data.history || []);
    } catch (requestError) {
      setDetailError(requestError.response?.data?.error || 'Unable to save the reclamation decision.');
      throw requestError;
    } finally {
      setBusy(false);
    }
  };

  if (selectedAppeal) return <ReclamationDetails
    appeal={selectedAppeal}
    onBack={() => { setSelectedId(''); setPlan(null); setHistory([]); setTestResults([]); }}
    onDecision={decide}
    plan={plan}
    history={history}
    testResults={testResults}
    loading={detailLoading}
    loadError={detailError}
    busy={busy}
  />;

  return <section className="space-y-5">
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Metric title="Total reclamations" value={appeals.length} color="bg-blue-50 text-blue-700" icon={ShieldCheck} />
      <Metric title="Pending" value={stats.pending} percent={appeals.length ? Math.round(stats.pending / appeals.length * 100) : 0} color="bg-amber-50 text-amber-700" icon={ShieldCheck} />
      <Metric title="Approved" value={stats.approved} percent={appeals.length ? Math.round(stats.approved / appeals.length * 100) : 0} color="bg-emerald-50 text-emerald-700" icon={CheckCircle2} />
      <Metric title="Rejected" value={stats.rejected} percent={appeals.length ? Math.round(stats.rejected / appeals.length * 100) : 0} color="bg-rose-50 text-rose-700" icon={XCircle} />
    </div>
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="flex items-center gap-2 font-display font-bold text-slate-800"><Filter size={16} className="text-blue-700" /> Search and filter</h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-[10px] font-semibold text-slate-600">Teacher<select value={filters.teacherId} onChange={(event) => changeFilter('teacherId', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"><option value="">All teachers</option>{teachers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600">Subject<select value={filters.subjectId} onChange={(event) => changeFilter('subjectId', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"><option value="">All subjects</option>{subjects.map(([name]) => <option key={name} value={name}>{name}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600">Unit<select value={filters.unit} onChange={(event) => changeFilter('unit', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"><option value="">All units</option>{units.map((unit) => <option key={unit} value={unit}>{unit}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600">Status<select value={filters.status} onChange={(event) => changeFilter('status', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"><option value="">All statuses</option>{['pending', 'approved', 'rejected'].map((status) => <option key={status} value={status}>{status}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600 sm:col-span-2">Search<input value={filters.search} onChange={(event) => changeFilter('search', event.target.value)} placeholder="Teacher, subject, title…" className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" /></label>
        <label className="text-[10px] font-semibold text-slate-600">Date from<input type="date" value={filters.startDate} onChange={(event) => changeFilter('startDate', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
        <label className="text-[10px] font-semibold text-slate-600">Date to<input type="date" value={filters.endDate} onChange={(event) => changeFilter('endDate', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
      </div>
    </section>
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4"><div><h2 className="font-display font-bold text-slate-800">Reclamation list</h2><p className="mt-1 text-[10px] text-slate-500">Showing {pageRows.length ? (currentPage - 1) * pageSize + 1 : 0} to {(currentPage - 1) * pageSize + pageRows.length} of {filtered.length} records</p></div><span className="inline-flex items-center gap-2 text-xs text-slate-500"><Search size={14} /> Filtered results</span></header>
      <div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left text-xs">
        <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-3">#</th><th className="px-3 py-3">Date</th><th className="px-3 py-3">Teacher name</th><th className="px-3 py-3">Subject</th><th className="px-3 py-3">Unit / subtopic</th><th className="px-3 py-3">Title</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Reviewed by</th><th className="px-3 py-3">Action</th></tr></thead>
        <tbody className="divide-y divide-slate-100">{pageRows.map((item, index) => <tr key={item.id} className="hover:bg-slate-50">
          <td className="px-3 py-3 text-slate-400">{(currentPage - 1) * pageSize + index + 1}</td><td className="px-3 py-3 text-slate-600">{formatDate(item.createdAt)}</td><td className="px-3 py-3 font-semibold text-slate-800">{item.teacherName}</td><td className="px-3 py-3 text-slate-600">{item.subjectName}</td><td className="px-3 py-3 text-slate-600">{item.unitTitle || 'Whole plan'}<span className="mt-1 block text-[10px] text-slate-400">{item.subtopicTitle || 'Whole unit'}</span></td><td className="max-w-48 truncate px-3 py-3 text-slate-700" title={item.title}>{item.title}</td><td className="px-3 py-3"><Status value={item.status} /></td><td className="px-3 py-3 text-slate-500">{item.reviewedByName || '—'}</td><td className="px-3 py-3"><button type="button" onClick={() => setSelectedId(String(item.id))} aria-label={`View reclamation ${item.title}`} title="View reclamation" className="rounded-md bg-blue-50 p-1.5 text-blue-700 hover:bg-blue-100"><Eye size={14} /></button></td>
        </tr>)}{!pageRows.length && <tr><td colSpan="9" className="px-4 py-10 text-center text-sm text-slate-500">{loading ? 'Loading reclamations…' : 'No reclamations match these filters.'}</td></tr>}</tbody>
      </table></div>
      {pageCount > 1 && <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3"><span className="text-[10px] text-slate-500">Page {currentPage} of {pageCount}</span><div className="flex gap-2"><button type="button" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs disabled:opacity-40">Previous</button><button type="button" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs disabled:opacity-40">Next</button></div></div>}
    </section>
  </section>;
}
