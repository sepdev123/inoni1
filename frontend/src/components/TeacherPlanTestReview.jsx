import { useEffect, useMemo, useState } from 'react';
import { BarChart3, CheckCircle2, Clock3, Download, Eye, Filter, Share2, X } from 'lucide-react';
import api from '../lib/api';
import TablePaginationControls from './TablePagination';
import useTablePagination from './useTablePagination';

const formatDateTime = (value) => {
  if (!value) return 'Not set';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not set' : date.toLocaleString();
};

function getTestStatus(test, now = Date.now()) {
  if (test.reviewType === 'planned') {
    const startsAt = test.startsAt ? new Date(test.startsAt).getTime() : null;
    const endsAt = test.endsAt ? new Date(test.endsAt).getTime() : null;
    const recordedCount = Number(test.deliveryMode === 'manual' ? test.manualScoreCount : test.submittedCount);
    const studentCount = Number(test.studentCount);
    if (test.deliveryMode === 'online' && !test.testId) return 'Not Started';
    if (startsAt && startsAt > now) return 'Not Started';
    if (endsAt && endsAt < now) return 'Completed';
    if (recordedCount > 0 && studentCount > 0 && recordedCount >= studentCount) return 'Completed';
    if (recordedCount > 0 || (startsAt && startsAt <= now)) return 'In Progress';
    return 'Not Started';
  }
  if (!test.isPublished) return 'Not Started';
  const startsAt = test.startsAt ? new Date(test.startsAt).getTime() : null;
  const endsAt = test.endsAt ? new Date(test.endsAt).getTime() : null;
  if (startsAt && startsAt > now) return 'Not Started';
  if (endsAt && endsAt < now) return 'Completed';
  if (Number(test.attemptCount) > 0 && Number(test.submittedCount) >= Number(test.attemptCount)) return 'Completed';
  return 'In Progress';
}

function StatCard({ label, value, detail, color, icon: Icon }) {
  return <article className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${color}`}><Icon size={18} /></span>
    <div className="min-w-0"><p className="text-[11px] font-semibold text-slate-500">{label}</p><p className="text-xl font-bold text-slate-800">{value}</p></div>
    {detail && <span className="ml-auto text-xs font-bold text-slate-500">{detail}</span>}
  </article>;
}

function ScoreDistribution({ results }) {
  const submitted = results.filter((result) => result.percentage !== null
    && result.percentage !== undefined
    && result.status !== 'in_progress'
    && result.status !== 'not_started');
  const ranges = [
    { label: '0–20%', min: 0, max: 20, color: 'bg-rose-500' },
    { label: '21–40%', min: 21, max: 40, color: 'bg-orange-500' },
    { label: '41–60%', min: 41, max: 60, color: 'bg-amber-400' },
    { label: '61–80%', min: 61, max: 80, color: 'bg-sky-500' },
    { label: '81–100%', min: 81, max: 100, color: 'bg-emerald-500' },
  ];
  const counts = ranges.map((range) => ({
    ...range,
    count: submitted.filter((result) => result.percentage >= range.min && result.percentage <= range.max).length,
  }));
  const highest = Math.max(1, ...counts.map((range) => range.count));
  return <div className="mt-4">
    <div className="flex h-36 items-end gap-3 border-b border-slate-200 px-2">
      {counts.map((range) => <div key={range.label} className="flex h-full min-w-10 flex-1 flex-col items-center justify-end gap-2">
        <span className="text-[10px] font-bold text-slate-600">{range.count}</span>
        <div className="flex h-[72%] w-full items-end justify-center"><div className={`w-7 rounded-t-md ${range.color}`} style={{ height: `${Math.max(4, range.count / highest * 100)}%` }} /></div>
        <span className="text-center text-[9px] text-slate-500">{range.label}</span>
      </div>)}
    </div>
  </div>;
}

function TestDetails({ test, onClose }) {
  const testId = test.id;
  const reviewType = test.reviewType;
  const [details, setDetails] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [showAnswers, setShowAnswers] = useState(false);
  const [activeTab, setActiveTab] = useState(reviewType === 'planned' ? 'performance' : 'questions');

  useEffect(() => {
    let active = true;
    const request = reviewType === 'planned'
      ? api.get(`/teacher/plan-tests/${testId}/results`).then(({ data }) => {
        if (active) setDetails({
          test: { ...data.test, totalMarks: data.test.maxScore },
          questions: [],
          results: data.results || [],
          statistics: data.statistics || {},
        });
      })
      : Promise.all([
        api.get(`/teacher/tests/${testId}/draft`),
        api.get(`/teacher/tests/${testId}/results`),
      ]).then(([testResponse, resultsResponse]) => {
        if (active) setDetails({
          test: testResponse.data.test,
          questions: testResponse.data.questions || [],
          results: resultsResponse.data.results || [],
          statistics: resultsResponse.data.statistics || {},
        });
      });
    request
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.error || 'Unable to load test details.');
      }).finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [testId, reviewType]);

  const results = details?.results || [];
  const isPlannedTest = test.reviewType === 'planned';
  const resultsPagination = useTablePagination(results.length);
  const visibleResults = results.slice(resultsPagination.startIndex, resultsPagination.endIndex);
  const submittedResults = results.filter((result) => result.percentage !== null
    && result.percentage !== undefined
    && result.status !== 'in_progress'
    && result.status !== 'not_started');
  const passRate = submittedResults.length && test.passPercentage !== null && test.passPercentage !== undefined
    ? Math.round(submittedResults.filter((result) => result.percentage >= Number(test.passPercentage)).length / submittedResults.length * 100)
    : 0;
  const passRateLabel = test.passPercentage === null || test.passPercentage === undefined ? '—' : `${passRate}%`;

  const downloadReport = async () => {
    setActionMessage('');
    try {
      const { data } = await api.get(`/teacher/tests/${test.id}/report.pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `test-report-${test.id}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setActionMessage('Test report downloaded.');
    } catch (requestError) {
      setActionMessage(requestError.response?.data?.error || 'Unable to download the test report.');
    }
  };

  const shareReport = async () => {
    setActionMessage('');
    const summary = `${test.title} · ${test.subjectName} · ${test.className}\nAverage score: ${details?.statistics.averageScore ?? 0}%\nHighest score: ${details?.statistics.highestScore ?? 0}%\nLowest score: ${details?.statistics.lowestScore ?? 0}%\nStudents with recorded results: ${submittedResults.length}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `${test.title} report`, text: summary });
        setActionMessage('Test report shared.');
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summary);
        setActionMessage('Report summary copied to clipboard.');
      } else {
        setActionMessage('Sharing is not available in this browser.');
      }
    } catch (shareError) {
      if (shareError.name !== 'AbortError') setActionMessage('Unable to share the test report.');
    }
  };

  return <aside className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-4">
    <div className="flex min-w-0 items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700"><CheckCircle2 size={19} /></span><div className="min-w-0"><h2 className="truncate font-display font-bold text-slate-800">{test.title}</h2><p className="mt-1 text-xs text-slate-500">{isPlannedTest ? 'Planned test results' : 'Test details and questions'}</p></div></div>
      <button type="button" onClick={onClose} aria-label="Close test details" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X size={17} /></button>
    </div>
    <div className="max-h-[calc(100vh-14rem)] space-y-5 overflow-y-auto p-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-xs">
        <dt className="font-semibold text-slate-500">Teacher</dt><dd className="text-slate-800">{test.teacherName}</dd>
        <dt className="font-semibold text-slate-500">Subject</dt><dd className="text-slate-800">{test.subjectName}</dd>
        <dt className="font-semibold text-slate-500">Class</dt><dd className="text-slate-800">{test.className}</dd>
        <dt className="font-semibold text-slate-500">Unit</dt><dd className="text-slate-800">{test.unitTitle || 'Not linked to a plan unit'}</dd>
        <dt className="font-semibold text-slate-500">Test date</dt><dd className="text-slate-800">{formatDateTime(test.startsAt)}</dd>
        <dt className="font-semibold text-slate-500">Expires</dt><dd className="text-slate-800">{formatDateTime(test.endsAt)}</dd>
        {isPlannedTest && <><dt className="font-semibold text-slate-500">Delivery</dt><dd className="capitalize text-slate-800">{test.deliveryMode || 'planned'}</dd></>}
        {!isPlannedTest && <><dt className="font-semibold text-slate-500">Duration</dt><dd className="text-slate-800">{test.durationMinutes} minutes</dd></>}
        <dt className="font-semibold text-slate-500">Total marks</dt><dd className="text-slate-800">{test.totalMarks || '—'}</dd>
        {!isPlannedTest && <><dt className="font-semibold text-slate-500">Questions</dt><dd className="text-slate-800">{test.questionCount}</dd></>}
      </dl>

      <div className="grid grid-cols-2 gap-2">
        {[['Average', `${details?.statistics.averageScore ?? 0}%`, 'bg-blue-50 text-blue-800'], ['Highest', `${details?.statistics.highestScore ?? 0}%`, 'bg-emerald-50 text-emerald-800'], ['Lowest', `${details?.statistics.lowestScore ?? 0}%`, 'bg-rose-50 text-rose-800'], ['Pass rate', passRateLabel, 'bg-violet-50 text-violet-800']].map(([label, value, color]) => <div key={label} className={`rounded-xl p-3 ${color}`}><p className="text-[10px] font-semibold">{label}{label === 'Pass rate' && test.passPercentage !== null && test.passPercentage !== undefined ? ` (≥${test.passPercentage}%)` : ''}</p><p className="mt-1 text-lg font-bold">{loading ? '—' : value}</p></div>)}
      </div>

      <div className="flex gap-2 border-b border-slate-100 pb-2">
        {(isPlannedTest ? ['performance'] : ['questions', 'performance']).map((tab) => <button key={tab} type="button" onClick={() => setActiveTab(tab)} className={`rounded-lg px-3 py-2 text-xs font-bold capitalize ${activeTab === tab ? 'bg-[#176f7a] text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{tab === 'questions' ? 'Questions' : 'Student performance'}</button>)}
      </div>

      {loading && <p className="text-sm text-slate-500">Loading test information…</p>}
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {!loading && !error && activeTab === 'questions' && <>
        <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-bold text-slate-800">Questions ({details.questions.length})</h3><button type="button" onClick={() => setShowAnswers((value) => !value)} className="rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-bold text-cyan-800 hover:bg-cyan-50">{showAnswers ? 'Hide answers' : 'View answers'}</button></div>
        <div className="space-y-2">{details.questions.map((question, index) => <article key={question.id} className="rounded-xl border border-slate-100 p-3">
          <div className="flex items-start gap-2"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-slate-100 text-[10px] font-bold text-slate-600">{index + 1}</span><div className="min-w-0 flex-1"><p className="text-xs font-medium leading-5 text-slate-800">{question.prompt}</p><div className="mt-2 flex flex-wrap gap-2 text-[10px] text-slate-500"><span>{question.questionType}</span><span>{question.points} marks</span></div>
            {showAnswers && <div className="mt-2 rounded-lg bg-emerald-50 p-2 text-xs text-emerald-900"><b>Correct answer:</b> {formatAnswer(question.answer, question.options)}</div>}
          </div></div>
        </article>)}{!details.questions.length && <p className="text-sm text-slate-500">This test has no questions yet.</p>}</div>
      </>}
      {!loading && !error && activeTab === 'performance' && <>
        <div><h3 className="text-sm font-bold text-slate-800">Score distribution</h3><ScoreDistribution results={results} /></div>
        <div className="overflow-x-auto rounded-xl border border-slate-100">
          <table className="w-full min-w-[540px] text-left text-xs">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2">Student</th><th className="px-3 py-2">Score</th><th className="px-3 py-2">Percentage</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">{isPlannedTest ? 'Recorded' : 'Submitted'}</th><th className="px-3 py-2">{isPlannedTest ? 'Recorded by' : 'Answers'}</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{visibleResults.map((result) => {
              const hasScore = result.percentage !== null && result.percentage !== undefined;
              const statusColor = result.status === 'submitted' || result.status === 'scored'
                ? 'bg-emerald-100 text-emerald-800'
                : result.status === 'expired' || result.status === 'pending'
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-blue-100 text-blue-800';
              return <tr key={result.attemptId || result.studentId}>
                <td className="px-3 py-2"><b className="text-slate-800">{result.studentName}</b><span className="mt-0.5 block text-[10px] text-slate-500">{result.admissionNumber}</span></td>
                <td className="px-3 py-2">{hasScore ? `${result.score ?? '—'}${Number(result.maxScore) > 0 ? ` / ${result.maxScore}` : ''}` : '—'}</td>
                <td className="px-3 py-2">{hasScore ? `${result.percentage}%` : '—'}</td>
                <td className="px-3 py-2"><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${statusColor}`}>{String(result.status || 'pending').replace('_', ' ')}</span></td>
                <td className="px-3 py-2">{formatDateTime(result.submittedAt)}</td>
                <td className="px-3 py-2">{isPlannedTest
                  ? result.recordedByName || '—'
                  : <details><summary className="cursor-pointer font-bold text-cyan-800">View</summary><div className="mt-2 min-w-48 space-y-2">{(result.breakdown || []).map((answer, index) => <p key={answer.questionId} className="border-t border-slate-100 pt-2"><b>Q{index + 1}:</b> {formatAnswer(answer.actual)} <span className={answer.correct ? 'text-emerald-700' : 'text-rose-700'}>· {answer.correct ? 'Correct' : 'Review'}</span></p>)}</div></details>}
                </td>
              </tr>;
            })}</tbody>
          </table>
          {!results.length && <p className="p-4 text-sm text-slate-500">{isPlannedTest ? 'No students are enrolled in this class.' : 'No student attempts have been recorded.'}</p>}
          {isPlannedTest && results.length > 0 && !submittedResults.length && <p className="p-4 text-sm text-slate-500">No student scores have been recorded yet.</p>}
        </div>
        <TablePaginationControls pagination={resultsPagination} />
      </>}
      {actionMessage && <p role="status" className="rounded-lg bg-cyan-50 p-3 text-xs font-medium text-cyan-900">{actionMessage}</p>}
      <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
        {!isPlannedTest && <button type="button" onClick={() => void downloadReport()} disabled={loading || Boolean(error)} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"><Download size={14} /> Download PDF</button>}
        <button type="button" onClick={() => void shareReport()} disabled={loading || Boolean(error)} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"><Share2 size={14} /> Share report</button>
        <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50">Close</button>
      </div>
    </div>
  </aside>;
}

function formatAnswer(answer, options) {
  if (answer === null || answer === undefined || answer === '') return 'No answer';
  let value = answer;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return value; }
  }
  if (Number.isInteger(value) && Array.isArray(options)) return options[value] ?? String(value);
  if (Array.isArray(value)) return value.map((item) => formatAnswer(item)).join(', ');
  if (typeof value === 'object') return Object.entries(value).map(([key, item]) => `${key}: ${formatAnswer(item)}`).join(' · ');
  return String(value);
}

export default function TeacherPlanTestReview() {
  const [tests, setTests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedTestId, setSelectedTestId] = useState('');
  const [filters, setFilters] = useState({ search: '', teacher: '', subject: '', className: '', unit: '', status: '', startDate: '', endDate: '' });
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    api.get('/teacher/test-review').then(({ data }) => {
      if (active) {
        const plannedTests = data.plannedTests || [];
        const manuallyLinkedTestIds = new Set(plannedTests
          .filter((test) => test.deliveryMode === 'manual' && test.testId)
          .map((test) => String(test.testId)));
        const onlineTests = (data.tests || [])
          .filter((test) => !manuallyLinkedTestIds.has(String(test.id)))
          .map((test) => ({ ...test, reviewType: 'online', reviewKey: `online:${test.id}` }));
        const plannedTestRows = plannedTests
          .map((test) => ({ ...test, reviewType: 'planned', reviewKey: `planned:${test.id}` }));
        setTests([...onlineTests, ...plannedTestRows]);
      }
    }).catch((requestError) => {
      if (active) setError(requestError.response?.data?.error || 'Unable to load test review data.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, []);

  const enrichedTests = useMemo(() => tests.map((test) => ({ ...test, status: getTestStatus(test, now) })), [tests, now]);
  const filteredTests = useMemo(() => enrichedTests.filter((test) => {
    const matchesSearch = !filters.search || `${test.title} ${test.teacherName} ${test.subjectName} ${test.className}`.toLowerCase().includes(filters.search.toLowerCase());
    const date = test.startsAt ? new Date(test.startsAt) : test.createdAt ? new Date(test.createdAt) : null;
    return matchesSearch
      && (!filters.teacher || String(test.teacherId) === filters.teacher)
      && (!filters.subject || String(test.subjectId) === filters.subject)
      && (!filters.className || String(test.classId) === filters.className)
      && (!filters.unit || test.unitTitle === filters.unit)
      && (!filters.status || test.status === filters.status)
      && (!filters.startDate || (date && date >= new Date(`${filters.startDate}T00:00:00`)))
      && (!filters.endDate || (date && date <= new Date(`${filters.endDate}T23:59:59`)));
  }), [enrichedTests, filters]);
  const uniqueValues = useMemo(() => ({
    teachers: [...new Map(enrichedTests.map((test) => [String(test.teacherId), test.teacherName])).entries()].map(([id, name]) => ({ id, name })),
    subjects: [...new Map(enrichedTests.map((test) => [String(test.subjectId), test.subjectName])).entries()].map(([id, name]) => ({ id, name })),
    classes: [...new Map(enrichedTests.map((test) => [String(test.classId), test.className])).entries()].map(([id, name]) => ({ id, name })),
    units: [...new Set(enrichedTests.map((test) => test.unitTitle).filter(Boolean))],
  }), [enrichedTests]);
  const counts = useMemo(() => enrichedTests.reduce((total, test) => {
    total[test.status] += 1;
    return total;
  }, { 'Completed': 0, 'In Progress': 0, 'Not Started': 0 }), [enrichedTests]);
  const selectedTest = enrichedTests.find((test) => test.reviewKey === selectedTestId) || null;
  const testsPagination = useTablePagination(filteredTests.length);
  const visibleTests = filteredTests.slice(testsPagination.startIndex, testsPagination.endIndex);

  const updateFilter = (key, value) => setFilters((current) => ({ ...current, [key]: value }));
  const selectClass = (event) => updateFilter('className', event.target.value);

  return <section className="space-y-5">
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard label="Total tests" value={enrichedTests.length} detail="All records" color="bg-blue-50 text-blue-700" icon={CheckCircle2} />
      <StatCard label="Completed" value={counts.Completed} detail={enrichedTests.length ? `${Math.round(counts.Completed / enrichedTests.length * 100)}%` : '0%'} color="bg-emerald-50 text-emerald-700" icon={CheckCircle2} />
      <StatCard label="In progress" value={counts['In Progress']} detail={enrichedTests.length ? `${Math.round(counts['In Progress'] / enrichedTests.length * 100)}%` : '0%'} color="bg-amber-50 text-amber-700" icon={Clock3} />
      <StatCard label="Not started" value={counts['Not Started']} detail={enrichedTests.length ? `${Math.round(counts['Not Started'] / enrichedTests.length * 100)}%` : '0%'} color="bg-rose-50 text-rose-700" icon={BarChart3} />
    </div>

    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2"><Filter size={16} className="text-cyan-800" /><h2 className="font-display font-bold text-slate-800">Search and filter</h2></div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-[11px] font-semibold text-slate-600">Search<input value={filters.search} onChange={(event) => updateFilter('search', event.target.value)} placeholder="Test, teacher, subject…" className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs" /></label>
        <FilterSelect label="Teacher" value={filters.teacher} onChange={(value) => updateFilter('teacher', value)} options={uniqueValues.teachers.map((item) => [item.id, item.name])} />
        <FilterSelect label="Subject" value={filters.subject} onChange={(value) => updateFilter('subject', value)} options={uniqueValues.subjects.map((item) => [item.id, item.name])} />
        <FilterSelect label="Class" value={filters.className} onChange={selectClass} options={uniqueValues.classes.map((item) => [item.id, item.name])} />
        <FilterSelect label="Unit / Topic" value={filters.unit} onChange={(value) => updateFilter('unit', value)} options={uniqueValues.units.map((unit) => [unit, unit])} />
        <FilterSelect label="Status" value={filters.status} onChange={(value) => updateFilter('status', value)} options={['Completed', 'In Progress', 'Not Started'].map((status) => [status, status])} />
        <label className="text-[11px] font-semibold text-slate-600">Date from<input type="date" value={filters.startDate} onChange={(event) => updateFilter('startDate', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
        <label className="text-[11px] font-semibold text-slate-600">Date to<input type="date" value={filters.endDate} onChange={(event) => updateFilter('endDate', event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
      </div>
    </section>

    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
    <div className={`grid items-start gap-5 ${selectedTest ? 'xl:grid-cols-[minmax(0,1.25fr)_minmax(360px,0.9fr)]' : ''}`}>
      <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-display font-bold text-slate-800">List of tests</h2><p className="mt-1 text-xs text-slate-500">{filteredTests.length} matching tests</p></div><button type="button" onClick={() => setFilters({ search: '', teacher: '', subject: '', className: '', unit: '', status: '', startDate: '', endDate: '' })} className="rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-bold text-slate-600 hover:bg-slate-50">Clear filters</button></div>
        {loading ? <p className="py-10 text-center text-sm text-slate-500">Loading tests…</p> : <div className="mt-4">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-xs">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-3">#</th><th className="px-3 py-3">Test name</th><th className="px-3 py-3">Type</th><th className="px-3 py-3">Teacher</th><th className="px-3 py-3">Subject / class</th><th className="px-3 py-3">Unit</th><th className="px-3 py-3">Test date</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Action</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{visibleTests.map((test, index) => <tr key={test.reviewKey} className={test.reviewKey === selectedTestId ? 'bg-cyan-50/60' : 'hover:bg-slate-50'}>
              <td className="px-3 py-3 text-slate-400">{testsPagination.startIndex + index + 1}</td><td className="px-3 py-3 font-semibold text-slate-800">{test.title}</td><td className="px-3 py-3 text-slate-600">{test.reviewType === 'online' ? 'Online' : test.deliveryMode === 'manual' ? 'Manual' : 'Planned'}</td><td className="px-3 py-3 text-slate-600">{test.teacherName}</td><td className="px-3 py-3 text-slate-600">{test.subjectName}<span className="mt-1 block text-[10px] text-slate-400">{test.className}</span></td><td className="px-3 py-3 text-slate-600">{test.unitTitle || '—'}</td><td className="px-3 py-3 text-slate-600">{test.startsAt ? new Date(test.startsAt).toLocaleDateString() : '—'}</td><td className="px-3 py-3"><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${test.status === 'Completed' ? 'bg-emerald-100 text-emerald-800' : test.status === 'In Progress' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'}`}>{test.status}</span></td><td className="px-3 py-3"><button type="button" aria-label={`View ${test.title}`} title="View test" onClick={() => setSelectedTestId(test.reviewKey)} className="grid h-8 w-8 place-items-center rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100"><Eye size={15} /></button></td>
            </tr>)}{!filteredTests.length && <tr><td colSpan="9" className="px-4 py-10 text-center text-sm text-slate-500">{enrichedTests.length ? 'No tests match these filters.' : 'No tests have been planned or created in this school yet.'}</td></tr>}</tbody>
            </table>
          </div>
          <TablePaginationControls pagination={testsPagination} />
        </div>}
      </section>
      {selectedTest && <TestDetails key={selectedTest.reviewKey} test={selectedTest} onClose={() => setSelectedTestId('')} />}
    </div>
  </section>;
}

function FilterSelect({ label, value, onChange, options }) {
  return <label className="text-[11px] font-semibold text-slate-600">{label}<select value={value} onChange={(event) => onChange(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs"><option value="">All {label.toLowerCase()}s</option>{options.map(([optionValue, optionLabel]) => <option key={optionValue} value={optionValue}>{optionLabel}</option>)}</select></label>;
}
