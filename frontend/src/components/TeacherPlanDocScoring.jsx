import { useEffect, useMemo, useState } from 'react';
import { BarChart3, CheckCircle2, Clock3, Download, Eye, Filter, Pencil, Printer, Share2, X } from 'lucide-react';
import ChartPair from './ChartPair';
import api from '../lib/api';

function getScore(plan) {
  if (!plan?.planId) return null;
  const units = Number(plan.unitCount || 0);
  const subtopics = Number(plan.subtopicCount || 0);
  const tests = Number(plan.testCount || 0);
  const criteria = [
    { label: 'Unit completion', score: units ? Number(plan.completedUnits || 0) / units * 10 : 0 },
    { label: 'Subtopic scores', score: subtopics ? Number(plan.subtopicScoreTotal || 0) / subtopics : 0 },
    { label: 'Tests prepared', score: tests ? Number(plan.preparedTests || 0) / tests * 10 : 0 },
    { label: 'On-time completion', score: subtopics ? Number(plan.onTimeSubtopics || 0) / subtopics * 10 : 0 },
  ];
  return { criteria, total: criteria.reduce((sum, item) => sum + item.score, 0), percentage: Math.round(criteria.reduce((sum, item) => sum + item.score, 0) / 40 * 100) };
}

function getPlanStatus(plan) {
  if (!plan.planId) return 'No plan';
  const scored = Number(plan.gradedSubtopics || 0);
  const completed = Number(plan.completedSubtopics || 0);
  if (!scored) return 'Not scored';
  return scored >= completed ? 'Scored' : 'Pending';
}

function Status({ value }) {
  const styles = value === 'Scored' ? 'bg-emerald-100 text-emerald-800' : value === 'Pending' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800';
  return <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${styles}`}>{value}</span>;
}

function Metric({ title, value, detail, icon: Icon, color }) {
  return <article className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${color}`}><Icon size={18} /></span>
    <div className="min-w-0"><p className="text-[10px] font-semibold text-slate-500">{title}</p><b className="text-xl text-slate-800">{value}</b></div>
    {detail && <span className="ml-auto text-xs font-bold text-slate-500">{detail}</span>}
  </article>;
}

function BarChart({ rows, valueKey = 'percentage', labelKey = 'teacherName', max = 100, empty = 'No scores are available yet.' }) {
  return <ChartPair rows={rows.map((row, index) => ({ label: row[labelKey] || `Item ${index + 1}`, value: row[valueKey], color: ['#00b67a', '#00a6e8', '#ff9800'][index % 3] }))}>
    {rows.length ? <div className="mt-4 flex h-44 items-end gap-3 overflow-x-auto border-b border-slate-200 px-2">
      {rows.map((row, index) => <div key={`${row.planId}-${row.teacherId}-${row.subjectId}`} className="flex h-full min-w-12 flex-1 flex-col items-center justify-end gap-2">
        <span className="text-[10px] font-bold text-slate-700">{Math.round(row[valueKey])}</span>
        <div className="flex h-[75%] w-full items-end justify-center"><div className={`w-7 rounded-t-md transition-all ${index % 3 === 0 ? 'bg-emerald-500' : index % 3 === 1 ? 'bg-blue-500' : 'bg-orange-400'}`} style={{ height: `${Math.max(3, Math.min(100, row[valueKey] / max * 100))}%` }} /></div>
        <span title={row[labelKey]} className="w-full truncate text-center text-[9px] text-slate-500">{row[labelKey]}</span>
      </div>)}
    </div> : <p className="grid min-h-32 place-items-center text-sm text-slate-400">{empty}</p>}
  </ChartPair>;
}

function PlanDetails({ item, plan, history, loading, error, tab, onTabChange, onClose, onSave, savingSubtopic, onDownload }) {
  const [drafts, setDrafts] = useState({});
  const [message, setMessage] = useState('');
  const score = getScore(item);
  const allSubtopics = plan?.units.flatMap((unit) => (unit.subtopics || []).map((subtopic) => ({ ...subtopic, unitTitle: unit.title }))) || [];
  const criteriaChart = score?.criteria.map((criterion) => ({ planId: `${item.planId}-${criterion.label}`, teacherId: item.teacherId, subjectId: item.subjectId, teacherName: criterion.label, score: criterion.score })) || [];

  const updateDraft = (subtopic, field, value) => setDrafts((current) => ({
    ...current,
    [subtopic.id]: { ...current[subtopic.id], [field]: value },
  }));
  const resetDrafts = () => {
    setDrafts({});
    setMessage('Unsaved edits have been reset.');
  };
  const saveDraft = async (subtopic) => {
    setMessage('');
    const value = drafts[subtopic.id]?.score ?? subtopic.score;
    if (value === '' || value === null || value === undefined || !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 10) {
      setMessage('Enter a score from 0 to 10.');
      return;
    }
    try {
      await onSave(subtopic.id, Number(value), drafts[subtopic.id]?.note ?? subtopic.scoreNote ?? '');
      setDrafts((current) => {
        const next = { ...current };
        delete next[subtopic.id];
        return next;
      });
      setMessage('Score saved. Current score and history are refreshed.');
    } catch {
      setMessage('Score could not be saved. Check the error above and try again.');
    }
  };

  return <aside className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-4">
      <div><p className="text-[10px] font-bold uppercase tracking-wide text-cyan-800">Score teacher plan</p><h2 className="mt-1 font-display font-bold text-slate-800">{item.teacherName}</h2><p className="mt-1 text-xs text-slate-500">{item.subjectName} · {item.className} · {item.academicYear}</p><p className="mt-1 text-xs text-slate-500">{item.unitCount || 0} units · {item.subtopicCount || 0} subtopics · {item.testCount || 0} tests</p></div>
      <button type="button" onClick={onClose} aria-label="Close teacher plan scoring" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"><X size={17} /></button>
    </div>
    <div className="max-h-[calc(100vh-13rem)] space-y-4 overflow-y-auto p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-cyan-50 p-3">
        <div><p className="text-[10px] font-bold uppercase text-cyan-900">Plan score</p><p className="text-xs text-cyan-800">Calculated from the saved Teacher Plan indicators</p></div>
        <b className="text-xl text-cyan-950">{score ? `${score.total.toFixed(1)} / 40 · ${score.percentage}%` : 'Not scored'}</b>
      </div>
      <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 border-b border-slate-100 pb-2 text-[10px] font-bold uppercase text-slate-500"><span>Scoring criteria</span><span>Max</span><span>Score</span></div>
      {score?.criteria.map((criterion, index) => <div key={criterion.label} className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 border-b border-slate-100 pb-2 text-xs">
        <span className="font-medium text-slate-700">{index + 1}. {criterion.label}</span><span className="text-slate-500">10</span><b className="text-slate-800">{criterion.score.toFixed(1)}</b>
      </div>)}
      <p className="text-[10px] leading-4 text-slate-500">Unit planning, test preparation and on-time completion are calculated from saved plan data. Subtopic scores are entered below. Strategies and pass target are shown in the Teacher Plan but are not scoring criteria in the current system.</p>
      <div className="flex flex-wrap gap-2 border-b border-slate-100 pb-3">
        {['score', 'performance', 'history'].map((key) => <button key={key} type="button" onClick={() => onTabChange(key)} className={`rounded-lg px-3 py-2 text-[11px] font-bold capitalize ${tab === key ? 'bg-[#176f7a] text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{key === 'score' ? 'Subtopic scoring' : key === 'performance' ? 'Performance chart' : 'Score history'}</button>)}
      </div>
      {loading && <p className="text-sm text-slate-500">Loading teacher plan…</p>}
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-800">{error}</p>}
      {!loading && !error && tab === 'score' && <>
        <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-bold text-slate-800">Score completed subtopics</h3><button type="button" onClick={resetDrafts} className="rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-bold text-slate-600 hover:bg-slate-50">Reset edits</button></div>
        {plan?.units.map((unit) => <section key={unit.id} className="rounded-xl border border-slate-200 p-3">
          <h4 className="text-xs font-bold text-slate-800">{unit.title}</h4>
          {(unit.subtopics || []).map((subtopic) => {
            const draft = drafts[subtopic.id] || {};
            const scoreValue = draft.score ?? (subtopic.score ?? '');
            const noteValue = draft.note ?? (subtopic.scoreNote ?? '');
            return <div key={subtopic.id} className="mt-3 space-y-2 border-t border-slate-100 pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-semibold text-slate-700">{subtopic.title}</p><p className="text-[10px] text-slate-500">{subtopic.completedAt ? 'Teacher marked complete' : 'Not complete yet'}</p></div>{subtopic.scoredAt && <span className="text-[10px] text-slate-500">Saved {new Date(subtopic.scoredAt).toLocaleString()}</span>}</div>
              <div className="grid gap-2 sm:grid-cols-[90px_1fr_auto]">
                <label className="text-[10px] font-semibold text-slate-500">Score / 10<input type="number" min="0" max="10" step="0.5" value={scoreValue} disabled={!subtopic.completedAt} onChange={(event) => updateDraft(subtopic, 'score', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-2 py-2 text-xs disabled:bg-slate-50" /></label>
                <label className="text-[10px] font-semibold text-slate-500">Remarks<input value={noteValue} disabled={!subtopic.completedAt} onChange={(event) => updateDraft(subtopic, 'note', event.target.value)} placeholder="Optional feedback" className="mt-1 block w-full rounded-lg border border-slate-300 px-2 py-2 text-xs disabled:bg-slate-50" /></label>
                <button type="button" disabled={!subtopic.completedAt || savingSubtopic === subtopic.id} onClick={() => void saveDraft(subtopic)} className="self-end rounded-lg bg-emerald-700 px-3 py-2 text-[10px] font-bold text-white hover:bg-emerald-800 disabled:opacity-40">{savingSubtopic === subtopic.id ? 'Saving…' : 'Save score'}</button>
              </div>
              {subtopic.score !== null && subtopic.score !== undefined && <p className="text-[10px] text-emerald-800">Saved: {Number(subtopic.score).toFixed(1)}/10{subtopic.scoredByName ? ` · ${subtopic.scoredByName}` : ''}{subtopic.scoreNote ? ` · ${subtopic.scoreNote}` : ''}</p>}
            </div>;
          })}
          {!unit.subtopics?.length && <p className="mt-2 text-[11px] text-slate-500">No subtopics in this unit.</p>}
        </section>)}
        {message && <p role="status" className={`rounded-lg p-3 text-xs ${message.startsWith('Enter') ? 'bg-rose-50 text-rose-800' : 'bg-cyan-50 text-cyan-900'}`}>{message}</p>}
      </>}
      {!loading && !error && tab === 'performance' && <>
        <div className="rounded-xl border border-slate-200 p-3"><h3 className="text-xs font-bold text-slate-800">Scores by existing criteria</h3><BarChart rows={criteriaChart} valueKey="score" labelKey="teacherName" max={10} empty="This plan has no score criteria yet." /></div>
        <div className="rounded-xl border border-slate-200 p-3"><h3 className="text-xs font-bold text-slate-800">Subtopic scores</h3><div className="mt-3 space-y-2">{allSubtopics.map((subtopic) => {
          const percentage = subtopic.score === null || subtopic.score === undefined ? null : Math.max(0, Math.min(100, Number(subtopic.score) * 10));
          return <div key={subtopic.id}><div className="flex justify-between gap-2 text-[10px]"><span className="truncate text-slate-600">{subtopic.unitTitle} · {subtopic.title}</span><b>{percentage === null ? '—' : `${percentage}%`}</b></div><div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${percentage || 0}%` }} /></div></div>;
        })}</div></div>
      </>}
      {!loading && !error && tab === 'history' && <div className="space-y-2">{history.map((record) => <article key={record.id} className="rounded-xl border border-slate-100 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold text-slate-800">{record.unitTitle || 'Unit'} · {record.subtopicTitle || 'Subtopic'}</p><b className="text-xs text-emerald-800">{Number(record.score).toFixed(1)}/10</b></div><p className="mt-1 text-[10px] text-slate-500">{new Date(record.scoredAt).toLocaleString()} · {record.scoredByName || 'DOS'}</p>{record.scoreNote && <p className="mt-2 whitespace-pre-wrap text-xs text-slate-600">{record.scoreNote}</p>}</article>)}{!history.length && <p className="py-8 text-center text-sm text-slate-500">No DOS scores have been saved for this plan.</p>}</div>}
      <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
        <button type="button" onClick={() => void onDownload(item.planId)} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-[10px] font-bold text-white hover:bg-blue-800"><Download size={13} /> Download PDF</button>
        <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-[10px] font-bold text-white hover:bg-emerald-800"><Printer size={13} /> Print</button>
        <button type="button" onClick={() => {
          const summary = `${item.teacherName} · ${item.subjectName} · ${item.className}\nPlan score: ${score?.percentage ?? 0}%\nScored subtopics: ${item.gradedSubtopics || 0}/${item.subtopicCount || 0}`;
          if (navigator.share) void navigator.share({ title: 'Teacher plan scoring', text: summary }).catch((shareError) => { if (shareError.name !== 'AbortError') setMessage('Unable to share this plan.'); });
          else if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(summary).then(() => setMessage('Scoring summary copied to clipboard.')).catch(() => setMessage('Unable to copy the scoring summary.'));
          else setMessage('Sharing is not available in this browser.');
        }} className="inline-flex items-center gap-1.5 rounded-lg bg-violet-700 px-3 py-2 text-[10px] font-bold text-white hover:bg-violet-800"><Share2 size={13} /> Share</button>
      </div>
    </div>
  </aside>;
}

export default function TeacherPlanDocScoring() {
  const [plans, setPlans] = useState([]);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [detailTab, setDetailTab] = useState('score');
  const [plan, setPlan] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [savingSubtopic, setSavingSubtopic] = useState(null);
  const [filters, setFilters] = useState({ search: '', subject: '', classId: '', teacherId: '', status: '' });
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const loadPlans = async () => {
    try {
      const { data } = await api.get('/teacher/plans/dashboard');
      setPlans(data.plans || []);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to refresh teacher scoring data.');
    }
  };
  const loadDetails = async (planId) => {
    setDetailLoading(true);
    setDetailError('');
    try {
      const [planResponse, historyResponse] = await Promise.all([
        api.get(`/teacher/plans/${planId}`),
        api.get(`/teacher/plans/${planId}/score-history`),
      ]);
      setPlan(planResponse.data.plan);
      setHistory(historyResponse.data.history || []);
    } catch (requestError) {
      setDetailError(requestError.response?.data?.error || 'Unable to load teacher plan scoring details.');
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    api.get('/teacher/plans/dashboard').then(({ data }) => {
      if (active) setPlans(data.plans || []);
    }).catch((requestError) => {
      if (active) setError(requestError.response?.data?.error || 'Unable to load teacher scoring data.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!selectedPlanId) return undefined;
    let active = true;
    const loadSelected = async () => {
      setDetailLoading(true);
      setDetailError('');
      try {
        const [planResponse, historyResponse] = await Promise.all([
          api.get(`/teacher/plans/${selectedPlanId}`),
          api.get(`/teacher/plans/${selectedPlanId}/score-history`),
        ]);
        if (active) {
          setPlan(planResponse.data.plan);
          setHistory(historyResponse.data.history || []);
        }
      } catch (requestError) {
        if (active) setDetailError(requestError.response?.data?.error || 'Unable to load teacher plan scoring details.');
      } finally {
        if (active) setDetailLoading(false);
      }
    };
    void loadSelected();
    return () => { active = false; };
  }, [selectedPlanId]);

  const filteredPlans = useMemo(() => plans.filter((item) => {
    const status = getPlanStatus(item);
    const searchText = `${item.teacherName} ${item.subjectName} ${item.className} ${item.academicYear}`.toLowerCase();
    return (!filters.search || searchText.includes(filters.search.toLowerCase()))
      && (!filters.subject || String(item.subjectId) === filters.subject)
      && (!filters.classId || String(item.classId) === filters.classId)
      && (!filters.teacherId || String(item.teacherId) === filters.teacherId)
      && (!filters.status || status === filters.status);
  }), [plans, filters]);
  const subjects = useMemo(() => [...new Map(plans.map((item) => [String(item.subjectId), item.subjectName])).entries()], [plans]);
  const classes = useMemo(() => [...new Map(plans.map((item) => [String(item.classId), item.className])).entries()], [plans]);
  const teachers = useMemo(() => [...new Map(plans.map((item) => [String(item.teacherId), item.teacherName])).entries()], [plans]);
  const pageCount = Math.max(1, Math.ceil(filteredPlans.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visiblePlans = filteredPlans.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const scoredPlans = filteredPlans.filter((item) => Number(item.gradedSubtopics || 0) > 0);
  const scoredValues = scoredPlans.map((item) => getScore(item)?.percentage).filter(Number.isFinite);
  const average = scoredValues.length ? Math.round(scoredValues.reduce((sum, value) => sum + value, 0) / scoredValues.length) : 0;
  const highest = scoredValues.length ? Math.max(...scoredValues) : 0;
  const lowest = scoredValues.length ? Math.min(...scoredValues) : 0;
  const selectedItem = plans.find((item) => String(item.planId) === selectedPlanId);
  const chartRows = filteredPlans.filter((item) => getScore(item) !== null).map((item) => ({ ...item, percentage: getScore(item).percentage })).sort((a, b) => b.percentage - a.percentage).slice(0, 12);

  const changeFilter = (key, value) => {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
  };
  const selectPlan = async (item) => {
    if (!item.planId) return;
    setSelectedPlanId(String(item.planId));
    setPlan(null);
    setHistory([]);
    setDetailError('');
  };
  const saveScore = async (subtopicId, score, note) => {
    setSavingSubtopic(subtopicId);
    try {
      await api.patch(`/teacher/plan-subtopics/${subtopicId}/score`, { score, note });
      await Promise.all([loadDetails(selectedPlanId), loadPlans()]);
    } catch (requestError) {
      setDetailError(requestError.response?.data?.error || 'Unable to save DOS score.');
      throw requestError;
    } finally {
      setSavingSubtopic(null);
    }
  };
  const downloadReport = async (planId) => {
    try {
      const { data } = await api.get(`/teacher/plans/${planId}/scoring-report.pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `doc-scoring-${planId}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      setDetailError(requestError.response?.data?.error || 'Unable to download the DOS scoring report.');
    }
  };

  return <section className="space-y-5">
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
      <Metric title="Total teachers" value={new Set(filteredPlans.map((item) => item.teacherId)).size} icon={CheckCircle2} color="bg-blue-50 text-blue-700" />
      <Metric title="Scored plans" value={scoredPlans.length} detail={filteredPlans.length ? `${Math.round(scoredPlans.length / filteredPlans.length * 100)}%` : '0%'} icon={CheckCircle2} color="bg-emerald-50 text-emerald-700" />
      <Metric title="Pending" value={filteredPlans.filter((item) => getPlanStatus(item) === 'Pending').length} icon={Clock3} color="bg-amber-50 text-amber-700" />
      <Metric title="Average score" value={`${average}%`} icon={BarChart3} color="bg-violet-50 text-violet-700" />
      <Metric title="Highest score" value={`${highest}%`} icon={BarChart3} color="bg-rose-50 text-rose-700" />
      <Metric title="Lowest score" value={`${lowest}%`} icon={BarChart3} color="bg-cyan-50 text-cyan-700" />
    </div>

    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="flex items-center gap-2 font-display font-bold text-slate-800"><Filter size={16} className="text-cyan-800" /> Filter teachers</h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="text-[10px] font-semibold text-slate-600">Subject<select value={filters.subject} onChange={(event) => changeFilter('subject', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs"><option value="">All subjects</option>{subjects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600">Class<select value={filters.classId} onChange={(event) => changeFilter('classId', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs"><option value="">All classes</option>{classes.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600">Teacher<select value={filters.teacherId} onChange={(event) => changeFilter('teacherId', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs"><option value="">All teachers</option>{teachers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600">Plan status<select value={filters.status} onChange={(event) => changeFilter('status', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs"><option value="">All statuses</option>{['Scored', 'Pending', 'Not scored', 'No plan'].map((status) => <option key={status} value={status}>{status}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600">Search<input value={filters.search} onChange={(event) => changeFilter('search', event.target.value)} placeholder="Teacher or subject…" className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs" /></label>
      </div>
    </section>

    <div className={`grid items-start gap-5 ${selectedItem ? 'xl:grid-cols-[minmax(0,1.2fr)_minmax(360px,0.9fr)]' : ''}`}>
      <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 p-4"><h2 className="font-display font-bold text-slate-800">Teacher plan scoring list</h2><p className="mt-1 text-xs text-slate-500">{filteredPlans.length} teacher assignments</p></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-xs">
          <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-3">#</th><th className="px-3 py-3">Teacher name</th><th className="px-3 py-3">Subject / class</th><th className="px-3 py-3">Units</th><th className="px-3 py-3">Subtopics</th><th className="px-3 py-3">Tests</th><th className="px-3 py-3">Target</th><th className="px-3 py-3">Score</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Action</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{visiblePlans.map((item, index) => {
            const score = getScore(item);
            const status = getPlanStatus(item);
            return <tr key={`${item.teacherId}-${item.classId}-${item.subjectId}-${item.academicYear}`} className={String(item.planId) === selectedPlanId ? 'bg-cyan-50/60' : 'hover:bg-slate-50'}>
              <td className="px-3 py-3 text-slate-400">{(currentPage - 1) * pageSize + index + 1}</td><td className="px-3 py-3 font-semibold text-slate-800">{item.teacherName}</td><td className="px-3 py-3 text-slate-600">{item.subjectName}<span className="mt-1 block text-[10px] text-slate-400">{item.className} · {item.academicYear}</span></td><td className="px-3 py-3">{item.unitCount || 0}</td><td className="px-3 py-3">{item.subtopicCount || 0}</td><td className="px-3 py-3">{item.testCount || 0}</td><td className="px-3 py-3">{item.passPercentage ? `${item.passPercentage}%` : '—'}</td><td className="px-3 py-3 font-bold text-[#176f7a]">{score ? `${score.percentage}%` : '—'}</td><td className="px-3 py-3"><Status value={status} /></td><td className="px-3 py-3"><div className="flex gap-1"><button type="button" disabled={!item.planId} onClick={() => { setDetailTab('score'); void selectPlan(item); }} aria-label={`View ${item.teacherName} plan`} title="View scoring" className="rounded-md bg-blue-50 p-1.5 text-blue-700 hover:bg-blue-100 disabled:opacity-40"><Eye size={14} /></button><button type="button" disabled={!item.planId} onClick={() => { setDetailTab('score'); void selectPlan(item); }} aria-label={`Score ${item.teacherName} plan`} title="Score / edit" className="rounded-md bg-amber-50 p-1.5 text-amber-700 hover:bg-amber-100 disabled:opacity-40"><Pencil size={14} /></button><button type="button" disabled={!item.planId} onClick={() => { setDetailTab('performance'); void selectPlan(item); }} aria-label={`View ${item.teacherName} score charts`} title="Charts and history" className="rounded-md bg-violet-50 p-1.5 text-violet-700 hover:bg-violet-100 disabled:opacity-40"><BarChart3 size={14} /></button></div></td>
            </tr>;
          })}{!visiblePlans.length && <tr><td colSpan="10" className="px-4 py-10 text-center text-sm text-slate-500">{loading ? 'Loading teacher plans…' : 'No teacher plans match these filters.'}</td></tr>}</tbody>
        </table></div>
        {pageCount > 1 && <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3"><span className="text-[10px] text-slate-500">Page {currentPage} of {pageCount}</span><div className="flex gap-2"><button type="button" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs disabled:opacity-40">Previous</button><button type="button" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs disabled:opacity-40">Next</button></div></div>}
      </section>
      {selectedItem && <PlanDetails key={selectedPlanId} item={selectedItem} plan={plan} history={history} loading={detailLoading} error={detailError} tab={detailTab} onTabChange={setDetailTab} onClose={() => { setSelectedPlanId(''); setPlan(null); setHistory([]); }} onSave={saveScore} savingSubtopic={savingSubtopic} onDownload={downloadReport} />}
    </div>

    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-display font-bold text-slate-800">Teacher performance chart</h2><label className="mt-3 block max-w-md text-[10px] font-semibold text-slate-600">Select subject<select value={filters.subject} onChange={(event) => changeFilter('subject', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"><option value="">All subjects</option>{subjects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label><BarChart rows={chartRows} empty="No plan scores are available for this selection." /></section>
  </section>;
}
