import { useEffect, useMemo, useState } from 'react';
import { BarChart3, BookOpen, CalendarDays, CheckCircle2, ClipboardList, Download, Eye, FileText, Pencil, Printer, Search, Share2, Users, X } from 'lucide-react';
import api, { API_ORIGIN } from '../lib/api';

const REPORTS = [
  ['summary', 'Summary Report'],
  ['unit', 'Unit Report'],
  ['subtopic', 'Sub Topic Report'],
  ['test', 'Test Report'],
  ['performance', 'Performance Report'],
  ['scoring', 'DOS Scoring Report'],
];
const REPORT_ICONS = {
  summary: ClipboardList,
  unit: BookOpen,
  subtopic: CheckCircle2,
  test: FileText,
  performance: BarChart3,
  scoring: CheckCircle2,
};
const dateLabel = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
};

function getScore(plan) {
  const units = Number(plan.unitCount || 0);
  const subtopics = Number(plan.subtopicCount || 0);
  const tests = Number(plan.testCount || 0);
  const components = [
    units ? Number(plan.completedUnits || 0) / units * 10 : 0,
    subtopics ? Number(plan.subtopicScoreTotal || 0) / subtopics : 0,
    tests ? Number(plan.preparedTests || 0) / tests * 10 : 0,
    subtopics ? Number(plan.onTimeSubtopics || 0) / subtopics * 10 : 0,
  ];
  return Math.round(components.reduce((total, score) => total + score, 0) / 40 * 100);
}

function Metric({ icon: Icon, label, value, color }) {
  return <article className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
    <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${color}`}><Icon size={18} /></span>
    <div className="min-w-0"><p className="truncate text-[10px] font-semibold text-slate-500">{label}</p><b className="text-xl text-slate-800">{value}</b></div>
  </article>;
}

function MiniBars({ title, rows, getValue, getLabel, color, max = 100, suffix = '%' }) {
  return <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <h2 className="flex items-center gap-2 text-xs font-bold text-slate-800"><BarChart3 size={14} className="text-blue-700" />{title}</h2>
    {rows.length ? <div className="mt-4 flex h-44 items-end gap-2 overflow-x-auto border-b border-slate-200 px-1">
      {rows.map((row, index) => {
        const value = Number(getValue(row)) || 0;
        return <div key={`${getLabel(row)}-${index}`} className="flex h-full min-w-12 flex-1 flex-col items-center justify-end gap-1.5">
          <span className="text-[9px] font-bold text-slate-700">{Math.round(value)}{suffix}</span>
          <div className="flex h-[72%] w-full items-end justify-center"><div className={`w-6 rounded-t-md ${color}`} style={{ height: `${Math.max(value ? 4 : 0, Math.min(100, value / max * 100))}%` }} /></div>
          <span title={getLabel(row)} className="w-full truncate text-center text-[9px] text-slate-500">{getLabel(row)}</span>
        </div>;
      })}
    </div> : <p className="grid min-h-32 place-items-center text-xs text-slate-400">No data for the selected filters.</p>}
  </section>;
}

function SubjectOverview({ rows }) {
  const series = [
    { key: 'units', label: 'Units', color: 'bg-blue-600' },
    { key: 'subtopics', label: 'Sub Topics', color: 'bg-emerald-500' },
    { key: 'tests', label: 'Tests', color: 'bg-orange-400' },
  ];
  const max = Math.max(1, ...rows.flatMap((row) => series.map(({ key }) => row[key])));
  return <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 text-xs font-bold text-slate-800"><BarChart3 size={14} className="text-blue-700" />Units and Tests Overview</h2><div className="flex gap-3">{series.map((item) => <span key={item.key} className="flex items-center gap-1 text-[9px] text-slate-500"><i className={`h-2 w-2 rounded-sm ${item.color}`} />{item.label}</span>)}</div></div>
    {rows.length ? <div className="mt-4 flex h-44 items-end gap-3 overflow-x-auto border-b border-slate-200 px-1">
      {rows.map((row) => <div key={row.label} className="flex h-full min-w-14 flex-1 flex-col items-center justify-end gap-1.5">
        <div className="flex h-[76%] w-full items-end justify-center gap-1">{series.map((item) => <div key={item.key} title={`${item.label}: ${row[item.key]}`} className={`w-3 rounded-t-sm ${item.color}`} style={{ height: `${Math.max(row[item.key] ? 4 : 0, row[item.key] / max * 100)}%` }} />)}</div>
        <span title={row.label} className="w-full truncate text-center text-[9px] text-slate-500">{row.label}</span>
      </div>)}
    </div> : <p className="grid min-h-32 place-items-center text-xs text-slate-400">No data for the selected filters.</p>}
  </section>;
}

function ReportPreview({ rows, school, reportType, filters, generatedBy, onClose, onDownload }) {
  const [actionError, setActionError] = useState('');
  const total = rows.reduce((result, item) => ({
    plans: result.plans + Number(Boolean(item.planId)),
    units: result.units + Number(item.unitCount || 0),
    subtopics: result.subtopics + Number(item.subtopicCount || 0),
    tests: result.tests + Number(item.testCount || 0),
  }), { plans: 0, units: 0, subtopics: 0, tests: 0 });
  const teacherCount = new Set(rows.map((item) => String(item.teacherId))).size;
  const completionRows = rows.filter((item) => Number(item.subtopicCount || 0) > 0).map((item) => ({
    name: item.teacherName,
    value: Math.round(Number(item.completedSubtopics || 0) / Number(item.subtopicCount) * 100),
  })).slice(0, 8);
  const subjectMap = new Map();
  rows.forEach((item) => {
    const row = subjectMap.get(String(item.subjectId)) || { name: item.subjectName, units: 0, subtopics: 0, tests: 0 };
    row.units += Number(item.unitCount || 0);
    row.subtopics += Number(item.subtopicCount || 0);
    row.tests += Number(item.testCount || 0);
    subjectMap.set(String(item.subjectId), row);
  });
  const subjectRows = [...subjectMap.values()].slice(0, 8);
  const maxBySubject = Math.max(1, ...subjectRows.flatMap((row) => [row.units, row.subtopics, row.tests]));
  const maxCompletion = Math.max(1, ...completionRows.map((row) => row.value));
  const generatedAt = new Date().toLocaleString();
  const reportColumns = {
    summary: ['Units', 'Sub Topics', 'Tests', 'Target %', 'Completion %', 'Status'],
    unit: ['Units', 'Completed Units', 'Sub Topics', 'Completion %', 'Status'],
    subtopic: ['Sub Topics', 'Completed', 'Scored', 'Average Score', 'Completion %'],
    test: ['Tests', 'Prepared', 'Not Prepared', 'Preparation %', 'Target %'],
    performance: ['Completion %', 'DOS Score %', 'Target %', 'Status'],
    scoring: ['Sub Topics', 'Scored', 'Pending Scores', 'DOS Score %', 'Status'],
  }[reportType] || ['Units', 'Sub Topics', 'Tests', 'Target %', 'Completion %', 'Status'];
  const getReportValues = (item) => {
    const units = Number(item.unitCount || 0);
    const subtopics = Number(item.subtopicCount || 0);
    const tests = Number(item.testCount || 0);
    const completed = Number(item.completedSubtopics || 0);
    const scored = Number(item.gradedSubtopics || 0);
    const prepared = Number(item.preparedTests || 0);
    const completion = subtopics ? Math.round(completed / subtopics * 100) : 0;
    const status = !item.planId ? 'No Plan' : units > 0 && Number(item.completedUnits || 0) >= units ? 'Completed' : 'In Progress';
    switch (reportType) {
      case 'unit': return [units, Number(item.completedUnits || 0), subtopics, `${completion}%`, status];
      case 'subtopic': return [subtopics, completed, scored, subtopics ? `${(Number(item.subtopicScoreTotal || 0) / subtopics).toFixed(1)} / 10` : '—', `${completion}%`];
      case 'test': return [tests, prepared, Math.max(tests - prepared, 0), tests ? `${Math.round(prepared / tests * 100)}%` : '—', item.passPercentage ? `${item.passPercentage}%` : '—'];
      case 'performance': return [`${completion}%`, item.planId ? `${getScore(item)}%` : '—', item.passPercentage ? `${item.passPercentage}%` : '—', status];
      case 'scoring': return [subtopics, scored, Math.max(subtopics - scored, 0), item.planId ? `${getScore(item)}%` : '—', scored ? 'Scored' : 'Pending'];
      default: return [units, subtopics, tests, item.passPercentage ? `${item.passPercentage}%` : '—', `${completion}%`, status];
    }
  };
  const logoUrl = school?.logoUrl
    ? (school.logoUrl.startsWith('http://') || school.logoUrl.startsWith('https://') ? school.logoUrl : `${API_ORIGIN}/${school.logoUrl.replace(/^\/+/, '')}`)
    : school?.schoolCode === 'DEFAULT' ? '/forever.jpg' : '';

  const printReport = () => {
    document.body.classList.add('teacher-plan-report-printing');
    window.addEventListener('afterprint', () => document.body.classList.remove('teacher-plan-report-printing'), { once: true });
    window.print();
    window.setTimeout(() => document.body.classList.remove('teacher-plan-report-printing'), 1000);
  };
  const shareReport = async () => {
    const summary = `${school?.schoolName || 'School'} · Teacher Plan ${REPORTS.find(([value]) => value === reportType)?.[1]}\n${total.plans} plans, ${total.units} units, ${total.subtopics} subtopics, ${total.tests} tests.\nGenerated ${generatedAt}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Teacher Plan Report', text: summary });
      else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summary);
        setActionError('Report summary copied to clipboard.');
      } else setActionError('Sharing is not available in this browser.');
    } catch (error) {
      if (error.name !== 'AbortError') setActionError('Unable to share this report.');
    }
  };
  const downloadReport = async () => {
    setActionError('');
    try {
      await onDownload();
    } catch (error) {
      setActionError(error.message || 'Unable to download this report.');
    }
  };

  return <>
    <style>{`@media print {
      body.teacher-plan-report-printing #root > * { visibility: hidden !important; }
      body.teacher-plan-report-printing #root .teacher-plan-report-print-layer { visibility: visible !important; position: fixed !important; inset: 0 !important; z-index: 99999 !important; display: block !important; background: #fff !important; padding: 0 !important; }
      body.teacher-plan-report-printing #root .teacher-plan-report-print-layer * { visibility: visible !important; }
      body.teacher-plan-report-printing .teacher-plan-report-print-layer > section { max-height: none !important; max-width: none !important; overflow: visible !important; border: 0 !important; border-radius: 0 !important; box-shadow: none !important; }
      body.teacher-plan-report-printing .teacher-plan-report-print-layer > section > header { display: none !important; }
      body.teacher-plan-report-printing .teacher-plan-report-print-layer > section > div:last-child { overflow: visible !important; background: #fff !important; padding: 0 !important; }
      body.teacher-plan-report-printing #teacher-plan-report-printable { max-width: none !important; border: 0 !important; padding: 0 !important; box-shadow: none !important; }
      body.teacher-plan-report-printing #teacher-plan-report-printable, body.teacher-plan-report-printing #teacher-plan-report-printable * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      @page { size: A4 portrait; margin: 10mm; }
    }`}</style>
  <div className="teacher-plan-report-print-layer fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-2 sm:p-5 print:static print:block print:bg-white print:p-0">
    <section role="dialog" aria-modal="true" aria-labelledby="teacher-plan-report-preview" className="flex max-h-[96vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl print:max-h-none print:max-w-none print:overflow-visible print:rounded-none print:shadow-none">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-4 py-3 print:hidden">
        <h2 id="teacher-plan-report-preview" className="flex items-center gap-2 text-sm font-bold text-slate-800"><Eye size={15} className="text-blue-700" />Report Preview</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void downloadReport()} className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-2 text-[10px] font-bold text-white hover:bg-blue-700"><Download size={13} />Download</button>
          <button type="button" onClick={printReport} className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-[10px] font-bold text-white hover:bg-emerald-700"><Printer size={13} />Print</button>
          <button type="button" onClick={() => void shareReport()} className="inline-flex items-center gap-1.5 rounded-md bg-violet-600 px-3 py-2 text-[10px] font-bold text-white hover:bg-violet-700"><Share2 size={13} />Share</button>
          <button type="button" onClick={onClose} aria-label="Close report preview" className="rounded-md p-2 text-slate-500 hover:bg-slate-200"><X size={15} /></button>
        </div>
      </header>
      {actionError && <p role="status" className="px-4 py-2 text-xs text-blue-800 print:hidden">{actionError}</p>}
      <div className="min-h-0 flex-1 overflow-y-auto bg-slate-100 p-3 sm:p-5 print:overflow-visible print:bg-white print:p-0">
        <article id="teacher-plan-report-printable" className="mx-auto max-w-[800px] border border-slate-300 bg-white p-4 text-slate-800 shadow-sm sm:p-6 print:max-w-none print:border-0 print:p-0 print:shadow-none">
          <header className="flex items-center gap-3 border-b-2 border-blue-950 pb-3">
            {logoUrl ? <img src={logoUrl} alt={`${school?.schoolName || 'School'} logo`} className="h-14 w-14 shrink-0 object-contain" /> : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-violet-700 text-lg font-black text-white">{(school?.schoolName || 'S').slice(0, 1)}</span>}
            <div className="min-w-0 flex-1 text-center sm:text-left">
              <h1 className="text-base font-extrabold uppercase tracking-wide text-blue-950 sm:text-lg">{school?.schoolName || 'School'}</h1>
              <p className="mt-0.5 text-[9px] text-slate-600">{[school?.address, school?.phone, school?.email].filter(Boolean).join(' · ')}</p>
              <p className="mt-1 rounded bg-blue-950 px-3 py-1 text-center text-xs font-bold uppercase tracking-wide text-white">Teacher Plan Report</p>
            </div>
          </header>
          <div className="grid gap-x-6 gap-y-1 border-b border-slate-200 py-3 text-[10px] sm:grid-cols-2">
            <p><b>Academic Year:</b> {filters.academicYear || 'All Years'}</p>
            <p><b>Report Type:</b> {REPORTS.find(([value]) => value === reportType)?.[1] || 'Summary Report'}</p>
            <p><b>Generated On:</b> {generatedAt}</p>
            <p><b>Generated By:</b> {generatedBy || 'DOS'}</p>
            <p><b>Teacher:</b> {filters.teacherId ? rows[0]?.teacherName || 'Selected teacher' : 'All Teachers'}</p>
            <p><b>Subject / Class:</b> {filters.subjectId ? rows[0]?.subjectName : 'All Subjects'} / {filters.classId ? rows[0]?.className : 'All Classes'}</p>
            <p><b>Date Range:</b> {filters.from || '—'} to {filters.to || 'Today'}</p>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[
              ['Total Teachers', teacherCount, 'bg-blue-600'],
              ['Plans Created', total.plans, 'bg-emerald-600'],
              ['Total Units', total.units, 'bg-violet-600'],
              ['Total Sub Topics', total.subtopics, 'bg-orange-500'],
              ['Total Tests', total.tests, 'bg-rose-500'],
            ].map(([label, value, color]) => <div key={label} className={`rounded-md ${color} px-2 py-2 text-white`}><p className="text-[8px] font-medium opacity-90">{label}</p><b className="mt-0.5 block text-sm">{value}</b></div>)}
          </div>
          <section className="mt-3">
            <h2 className="mb-2 text-xs font-extrabold text-blue-950">Summary of Teacher Plans</h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-[8px]">
                <thead><tr className="bg-blue-50 text-left text-blue-950">{['#', 'Teacher Name', 'Subject', 'Class', ...reportColumns].map((label) => <th key={label} className="border border-blue-100 px-1.5 py-1.5">{label}</th>)}</tr></thead>
                <tbody>{rows.map((item, index) => <tr key={`${item.teacherId}-${item.classId}-${item.subjectId}-${item.academicYear}`} className="odd:bg-white even:bg-slate-50">
                  <td className="border border-slate-200 px-1.5 py-1.5">{index + 1}</td><td className="border border-slate-200 px-1.5 py-1.5 font-semibold">{item.teacherName}</td><td className="border border-slate-200 px-1.5 py-1.5">{item.subjectName}</td><td className="border border-slate-200 px-1.5 py-1.5">{item.className}</td>{getReportValues(item).map((value, valueIndex) => <td key={`${valueIndex}-${value}`} className="border border-slate-200 px-1.5 py-1.5">{value}</td>)}
                </tr>)}</tbody>
              </table>
            </div>
            {!rows.length && <p className="py-4 text-center text-xs text-slate-500">No report data for the selected filters.</p>}
          </section>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <section className="rounded border border-slate-200 p-3">
              <h2 className="text-[10px] font-bold text-blue-950">Plan Completion Chart</h2>
              {completionRows.length ? <div className="mt-3 flex h-32 items-end gap-2 border-b border-slate-300 px-1">{completionRows.map((row, index) => <div key={`${row.name}-${index}`} className="flex h-full min-w-7 flex-1 flex-col items-center justify-end gap-1"><span className="text-[7px] font-bold">{row.value}%</span><div className="flex h-[70%] w-full items-end justify-center"><div className={`w-4 rounded-t-sm ${['bg-emerald-500', 'bg-blue-600', 'bg-orange-400', 'bg-rose-500', 'bg-violet-500'][index % 5]}`} style={{ height: `${Math.max(row.value ? 4 : 0, row.value / maxCompletion * 100)}%` }} /></div><span title={row.name} className="w-full truncate text-center text-[7px]">{row.name}</span></div>)}</div> : <p className="py-8 text-center text-[9px] text-slate-400">No completion data</p>}
            </section>
            <section className="rounded border border-slate-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-1"><h2 className="text-[10px] font-bold text-blue-950">Units and Tests Overview</h2><div className="flex gap-2 text-[7px]"><span className="text-blue-700">■ Units</span><span className="text-emerald-700">■ Sub Topics</span><span className="text-orange-600">■ Tests</span></div></div>
              {subjectRows.length ? <div className="mt-3 flex h-32 items-end gap-2 border-b border-slate-300 px-1">{subjectRows.map((row) => <div key={row.name} className="flex h-full min-w-7 flex-1 flex-col items-center justify-end gap-1"><div className="flex h-[76%] w-full items-end justify-center gap-0.5">{[['units', 'bg-blue-600'], ['subtopics', 'bg-emerald-500'], ['tests', 'bg-orange-400']].map(([key, color]) => <div key={key} className={`w-2.5 rounded-t-sm ${color}`} style={{ height: `${Math.max(row[key] ? 4 : 0, row[key] / maxBySubject * 100)}%` }} />)}</div><span title={row.name} className="w-full truncate text-center text-[7px]">{row.name}</span></div>)}</div> : <p className="py-8 text-center text-[9px] text-slate-400">No subject data</p>}
            </section>
          </div>
          <footer className="mt-4 flex items-center justify-between gap-3 border-t-4 border-emerald-500 bg-blue-950 px-3 py-2 text-[8px] text-white"><span className="font-bold uppercase">{school?.schoolName || 'School'}</span><span>Prepared by: {generatedBy || 'DOS'}</span><span>{school?.schoolCode || 'Teacher Plan Reports'}</span></footer>
        </article>
      </div>
    </section>
  </div>
  </>;
}

function PlanDetails({ item, plan, loading, error, startEditing, onClose, onScore, onDownload, onScoringDownload }) {
  const [editing, setEditing] = useState(startEditing);
  const [drafts, setDrafts] = useState({});
  const [savingId, setSavingId] = useState(null);
  const [message, setMessage] = useState('');

  const saveScore = async (subtopic) => {
    const draft = drafts[subtopic.id] || {};
    const score = draft.score ?? subtopic.score;
    if (score === null || score === undefined || score === '' || !Number.isFinite(Number(score)) || Number(score) < 0 || Number(score) > 10) {
      setMessage('Enter a valid score between 0 and 10.');
      return;
    }
    setSavingId(subtopic.id);
    setMessage('');
    try {
      await onScore(subtopic.id, Number(score), draft.note ?? subtopic.scoreNote ?? '');
      setDrafts((current) => {
        const next = { ...current };
        delete next[subtopic.id];
        return next;
      });
      setMessage('Score saved.');
    } catch (saveError) {
      setMessage(saveError.message || 'Unable to save this score.');
    } finally {
      setSavingId(null);
    }
  };

  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="teacher-plan-report-details" className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
      <header className="flex items-start justify-between gap-4 border-b border-slate-100 bg-gradient-to-r from-blue-50 to-violet-50 p-4 sm:p-5">
        <div><p className="text-[10px] font-bold uppercase tracking-wide text-violet-700">Teacher Plan Report</p><h2 id="teacher-plan-report-details" className="mt-1 font-display text-lg font-bold text-slate-900">{item.teacherName}</h2><p className="mt-1 text-xs text-slate-600">{item.subjectName} · {item.className} · {item.academicYear}</p></div>
        <button type="button" onClick={onClose} aria-label="Close report" className="rounded-lg p-2 text-slate-500 hover:bg-white"><X size={17} /></button>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!plan} onClick={onDownload} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Download size={13} /> Download plan PDF</button>
          <button type="button" disabled={!plan} onClick={onScoringDownload} className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-[10px] font-bold text-violet-800 hover:bg-violet-100 disabled:opacity-50"><FileText size={13} /> Download DOS scoring PDF</button>
        </div>
        <button type="button" disabled={!plan} onClick={() => setEditing((value) => !value)} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[10px] font-bold ${editing ? 'bg-amber-100 text-amber-900' : 'bg-amber-500 text-white hover:bg-amber-600'} disabled:opacity-50`}><Pencil size={13} />{editing ? 'Finish editing' : 'Edit scores'}</button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
        {loading && <p className="py-10 text-center text-sm text-slate-500">Loading report details…</p>}
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-800">{error}</p>}
        {!loading && plan && <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <Metric icon={BookOpen} label="Units" value={plan.units.length} color="bg-violet-50 text-violet-700" />
            <Metric icon={CheckCircle2} label="Subtopics" value={plan.units.reduce((sum, unit) => sum + unit.subtopics.length, 0)} color="bg-emerald-50 text-emerald-700" />
            <Metric icon={FileText} label="Planned tests" value={plan.units.reduce((sum, unit) => sum + unit.tests.length, 0)} color="bg-orange-50 text-orange-700" />
          </div>
          {message && <p role="status" className="mb-3 rounded-lg bg-blue-50 p-3 text-xs text-blue-800">{message}</p>}
          <div className="space-y-3">
            {plan.units.map((unit) => <article key={unit.id} className="overflow-hidden rounded-xl border border-slate-200">
              <header className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-4 py-3"><div><h3 className="text-sm font-bold text-slate-800">{unit.title}</h3><p className="mt-1 text-[10px] text-slate-500">{dateLabel(unit.startsOn)} – {dateLabel(unit.endsOn)}</p></div><span className="rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-bold text-blue-800">{unit.subtopics.filter((entry) => entry.completedAt).length}/{unit.subtopics.length} completed</span></header>
              <div className="divide-y divide-slate-100">
                {unit.subtopics.map((subtopic) => <div key={subtopic.id} className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                  <div className="min-w-0"><p className="text-xs font-semibold text-slate-700">{subtopic.title}</p><p className="mt-1 text-[10px] text-slate-500">{subtopic.completedAt ? `Completed ${dateLabel(subtopic.completedAt)}` : 'Not completed'}{subtopic.scoredByName ? ` · Scored by ${subtopic.scoredByName}` : ''}</p>
                    {editing && <input aria-label={`Score note for ${subtopic.title}`} value={drafts[subtopic.id]?.note ?? subtopic.scoreNote ?? ''} onChange={(event) => setDrafts((current) => ({ ...current, [subtopic.id]: { ...current[subtopic.id], note: event.target.value } }))} placeholder="Score note (optional)" className="mt-2 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10px] sm:max-w-sm" />}
                  </div>
                  <div className="flex items-center gap-2">
                    {editing ? <><input type="number" min="0" max="10" step="0.1" disabled={!subtopic.completedAt} aria-label={`Score for ${subtopic.title}`} value={drafts[subtopic.id]?.score ?? subtopic.score ?? ''} onChange={(event) => setDrafts((current) => ({ ...current, [subtopic.id]: { ...current[subtopic.id], score: event.target.value } }))} className="w-20 rounded-lg border border-slate-200 px-2 py-1.5 text-xs disabled:bg-slate-100" /><button type="button" disabled={!subtopic.completedAt || savingId === subtopic.id || !Object.hasOwn(drafts, subtopic.id)} onClick={() => void saveScore(subtopic)} className="rounded-lg bg-amber-500 px-2.5 py-1.5 text-[10px] font-bold text-white disabled:opacity-40">{savingId === subtopic.id ? 'Saving…' : 'Save'}</button></>
                      : <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${subtopic.score === null || subtopic.score === undefined ? 'bg-slate-100 text-slate-500' : 'bg-emerald-50 text-emerald-800'}`}>{subtopic.score === null || subtopic.score === undefined ? 'Not scored' : `${Number(subtopic.score).toFixed(1)} / 10`}</span>}
                  </div>
                </div>)}
                {!unit.subtopics.length && <p className="px-4 py-3 text-xs text-slate-400">No subtopics saved for this unit.</p>}
              </div>
              {!!unit.tests.length && <div className="border-t border-slate-100 px-4 py-3"><p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-slate-500">Planned tests</p><div className="flex flex-wrap gap-2">{unit.tests.map((test) => <span key={test.id} className="rounded-lg bg-orange-50 px-2.5 py-1.5 text-[10px] text-orange-900">{test.title} · {test.testId ? 'Prepared' : 'Not prepared'}</span>)}</div></div>}
            </article>)}
            {!plan.units.length && <p className="rounded-lg bg-slate-50 p-4 text-xs text-slate-500">No units are saved in this plan.</p>}
          </div>
        </>}
      </div>
    </section>
  </div>;
}

export default function TeacherPlanReports({ user }) {
  const [plans, setPlans] = useState([]);
  const [school, setSchool] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reportType, setReportType] = useState('summary');
  const [generatedType, setGeneratedType] = useState('summary');
  const [detailItem, setDetailItem] = useState(null);
  const [detailPlan, setDetailPlan] = useState(null);
  const [detailEditing, setDetailEditing] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewItem, setPreviewItem] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [filters, setFilters] = useState({ academicYear: '', teacherId: '', subjectId: '', classId: '', from: '', to: '', search: '' });
  const [page, setPage] = useState(1);
  const pageSize = 8;

  useEffect(() => {
    let active = true;
    Promise.all([api.get('/teacher/plans/dashboard'), api.get('/schools')]).then(([{ data }, schoolResponse]) => {
      if (active) {
        setPlans(data.plans || []);
        setSchool(schoolResponse.data.schools?.[0] || null);
      }
    }).catch((requestError) => {
      if (active) setError(requestError.response?.data?.error || 'Unable to load Teacher Plan reports.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const options = useMemo(() => ({
    academicYears: [...new Set(plans.map((item) => item.academicYear).filter(Boolean))].sort((a, b) => String(b).localeCompare(String(a), undefined, { numeric: true })),
    teachers: [...new Map(plans.map((item) => [String(item.teacherId), item.teacherName])).entries()],
    subjects: [...new Map(plans.map((item) => [String(item.subjectId), item.subjectName])).entries()],
    classes: [...new Map(plans.map((item) => [String(item.classId), item.className])).entries()],
  }), [plans]);

  const filtered = useMemo(() => plans.filter((item) => {
    const haystack = `${item.teacherName} ${item.subjectName} ${item.className} ${item.academicYear}`.toLowerCase();
    const created = item.createdAt ? new Date(item.createdAt) : null;
    const validDate = created && !Number.isNaN(created.getTime());
    return (!filters.academicYear || String(item.academicYear) === filters.academicYear)
      && (!filters.teacherId || String(item.teacherId) === filters.teacherId)
      && (!filters.subjectId || String(item.subjectId) === filters.subjectId)
      && (!filters.classId || String(item.classId) === filters.classId)
      && (!filters.search || haystack.includes(filters.search.toLowerCase()))
      && (!filters.from || (validDate && created >= new Date(`${filters.from}T00:00:00`)))
      && (!filters.to || (validDate && created <= new Date(`${filters.to}T23:59:59.999`)));
  }), [plans, filters]);

  const totals = useMemo(() => filtered.reduce((result, item) => {
    if (item.planId) result.plans += 1;
    result.units += Number(item.unitCount || 0);
    result.subtopics += Number(item.subtopicCount || 0);
    result.tests += Number(item.testCount || 0);
    return result;
  }, { plans: 0, units: 0, subtopics: 0, tests: 0 }), [filtered]);

  const completionRows = useMemo(() => {
    const rows = filtered.filter((item) => item.planId && Number(item.subtopicCount || 0) > 0).map((item) => ({
      ...item,
      completion: Math.round(Number(item.completedSubtopics || 0) / Number(item.subtopicCount) * 100),
    })).sort((a, b) => b.completion - a.completion);
    if (filters.teacherId) return rows.slice(0, 10);
    const teacherRows = new Map();
    rows.forEach((item) => {
      const previous = teacherRows.get(String(item.teacherId)) || { ...item, completionTotal: 0, count: 0 };
      previous.completionTotal += item.completion;
      previous.count += 1;
      teacherRows.set(String(item.teacherId), previous);
    });
    return [...teacherRows.values()].map((item) => ({ ...item, completion: Math.round(item.completionTotal / item.count) })).sort((a, b) => b.completion - a.completion).slice(0, 10);
  }, [filtered, filters.teacherId]);

  const subjectRows = useMemo(() => {
    const grouped = new Map();
    filtered.forEach((item) => {
      const key = `${item.subjectId}-${item.subjectName}`;
      const row = grouped.get(key) || { label: item.subjectName, units: 0, subtopics: 0, tests: 0 };
      row.units += Number(item.unitCount || 0);
      row.subtopics += Number(item.subtopicCount || 0);
      row.tests += Number(item.testCount || 0);
      grouped.set(key, row);
    });
    return [...grouped.values()].slice(0, 10);
  }, [filtered]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visiblePlans = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const previewRows = previewItem ? [previewItem] : filtered;
  const previewFilters = {
    ...filters,
    teacherId: previewItem ? String(previewItem.teacherId) : filters.teacherId,
    subjectId: previewItem ? String(previewItem.subjectId) : filters.subjectId,
    classId: previewItem ? String(previewItem.classId) : filters.classId,
    academicYear: previewItem ? String(previewItem.academicYear) : filters.academicYear,
  };

  const openDetails = async (item, startEditing = false) => {
    if (!item.planId) return;
    setDetailItem(item);
    setDetailEditing(startEditing);
    setDetailPlan(null);
    setDetailError('');
    setDetailLoading(true);
    try {
      const { data } = await api.get(`/teacher/plans/${item.planId}`);
      setDetailPlan(data.plan);
    } catch (requestError) {
      setDetailError(requestError.response?.data?.error || 'Unable to load this teacher plan report.');
    } finally {
      setDetailLoading(false);
    }
  };

  const openReportPreview = (item = null) => {
    setPreviewItem(item);
    setGeneratedType(reportType);
    setPreviewOpen(true);
  };

  const downloadReportPdf = async (item = previewItem) => {
    const reportFilters = {
      ...filters,
      teacherId: item ? String(item.teacherId) : filters.teacherId,
      subjectId: item ? String(item.subjectId) : filters.subjectId,
      classId: item ? String(item.classId) : filters.classId,
      academicYear: item ? String(item.academicYear) : filters.academicYear,
    };
    try {
      const { data } = await api.get('/teacher/plans/report.pdf', { params: { ...reportFilters, reportType }, responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `teacher-plan-${reportType}-report.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      throw new Error(requestError.response?.data?.error || 'Unable to download this Teacher Plan report.');
    }
  };

  const downloadPlanPdf = async (item, type = 'scoring') => {
    if (!item?.planId) return;
    try {
      const suffix = type === 'scoring' ? '/scoring-report.pdf' : '/pdf';
      const { data } = await api.get(`/teacher/plans/${item.planId}${suffix}`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = type === 'scoring' ? `doc-scoring-${item.planId}.pdf` : `teacher-plan-report-${item.planId}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to download this teacher plan PDF.');
    }
  };

  const saveScore = async (subtopicId, score, note) => {
    try {
      await api.patch(`/teacher/plan-subtopics/${subtopicId}/score`, { score, note });
      const { data } = await api.get(`/teacher/plans/${detailItem.planId}`);
      setDetailPlan(data.plan);
      const { data: dashboardData } = await api.get('/teacher/plans/dashboard');
      setPlans(dashboardData.plans || []);
    } catch (requestError) {
      const message = requestError.response?.data?.error || 'Unable to save this score.';
      setDetailError(message);
      throw new Error(message);
    }
  };

  const columns = {
    summary: ['Units', 'Sub Topics', 'Tests', 'Target %', 'Completion %', 'Status'],
    unit: ['Units', 'Completed Units', 'Sub Topics', 'Completion %', 'Status'],
    subtopic: ['Sub Topics', 'Completed', 'Scored', 'Average Score', 'Completion %'],
    test: ['Tests', 'Prepared', 'Not Prepared', 'Preparation %', 'Target %'],
    performance: ['Completion %', 'DOS Score %', 'Target %', 'Status'],
    scoring: ['Sub Topics', 'Scored', 'Pending Scores', 'DOS Score %', 'Status'],
  }[generatedType];

  const getCells = (item) => {
    const units = Number(item.unitCount || 0);
    const subtopics = Number(item.subtopicCount || 0);
    const tests = Number(item.testCount || 0);
    const completed = Number(item.completedSubtopics || 0);
    const scored = Number(item.gradedSubtopics || 0);
    const prepared = Number(item.preparedTests || 0);
    const completion = subtopics ? Math.round(completed / subtopics * 100) : 0;
    const dosScore = item.planId ? `${getScore(item)}%` : '—';
    const status = !item.planId ? 'No plan' : units > 0 && Number(item.completedUnits || 0) >= units ? 'Completed' : 'In Progress';
    const statusClass = status === 'Completed' ? 'bg-emerald-100 text-emerald-800' : status === 'In Progress' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600';
    const format = (value) => <span className="text-slate-600">{value}</span>;
    switch (generatedType) {
      case 'unit': return [format(units), format(item.completedUnits || 0), format(subtopics), format(`${completion}%`), <span key="status" className={`rounded-full px-2 py-1 text-[9px] font-bold ${statusClass}`}>{status}</span>];
      case 'subtopic': return [format(subtopics), format(completed), format(scored), format(subtopics ? `${(Number(item.subtopicScoreTotal || 0) / subtopics).toFixed(1)} / 10` : '—'), format(`${completion}%`)];
      case 'test': return [format(tests), format(prepared), format(Math.max(tests - prepared, 0)), format(tests ? `${Math.round(prepared / tests * 100)}%` : '—'), format(item.passPercentage ? `${item.passPercentage}%` : '—')];
      case 'performance': return [format(`${completion}%`), <b key="score" className="text-[#176f7a]">{dosScore}</b>, format(item.passPercentage ? `${item.passPercentage}%` : '—'), <span key="status" className={`rounded-full px-2 py-1 text-[9px] font-bold ${statusClass}`}>{status}</span>];
      case 'scoring': return [format(subtopics), format(scored), format(Math.max(subtopics - scored, 0)), <b key="score" className="text-[#176f7a]">{dosScore}</b>, <span key="status" className={`rounded-full px-2 py-1 text-[9px] font-bold ${scored ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{scored ? 'Scored' : 'Pending'}</span>];
      default: return [format(units), format(subtopics), format(tests), format(item.passPercentage ? `${item.passPercentage}%` : '—'), format(`${completion}%`), <span key="status" className={`rounded-full px-2 py-1 text-[9px] font-bold ${statusClass}`}>{status}</span>];
    }
  };

  return <section className="space-y-4">
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}<button type="button" onClick={() => setError('')} aria-label="Dismiss error" className="ml-2 font-bold">×</button></p>}
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
      <Metric icon={Users} label="Total Teachers" value={new Set(filtered.map((item) => item.teacherId)).size} color="bg-blue-50 text-blue-700" />
      <Metric icon={ClipboardList} label="Plans Created" value={totals.plans} color="bg-emerald-50 text-emerald-700" />
      <Metric icon={BookOpen} label="Total Units" value={totals.units} color="bg-violet-50 text-violet-700" />
      <Metric icon={CheckCircle2} label="Total Sub Topics" value={totals.subtopics} color="bg-orange-50 text-orange-700" />
      <Metric icon={FileText} label="Total Tests" value={totals.tests} color="bg-rose-50 text-rose-700" />
    </div>

    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="flex items-center gap-2 text-xs font-bold text-slate-800"><Search size={14} className="text-blue-700" /> Generate Report</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="text-[10px] font-semibold text-slate-600">Academic Year<select value={filters.academicYear} onChange={(event) => { setFilters((current) => ({ ...current, academicYear: event.target.value })); setPage(1); }} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"><option value="">All Years</option>{options.academicYears.map((year) => <option key={year} value={year}>{year}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600">Select Teacher<select value={filters.teacherId} onChange={(event) => { setFilters((current) => ({ ...current, teacherId: event.target.value })); setPage(1); }} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"><option value="">All Teachers</option>{options.teachers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600">Select Subject<select value={filters.subjectId} onChange={(event) => { setFilters((current) => ({ ...current, subjectId: event.target.value })); setPage(1); }} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"><option value="">All Subjects</option>{options.subjects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600">Select Class<select value={filters.classId} onChange={(event) => { setFilters((current) => ({ ...current, classId: event.target.value })); setPage(1); }} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"><option value="">All Classes</option>{options.classes.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600">Report Type<select value={reportType} onChange={(event) => setReportType(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs">{REPORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600">From Date<input type="date" value={filters.from} onChange={(event) => { setFilters((current) => ({ ...current, from: event.target.value })); setPage(1); }} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs" /></label>
        <label className="text-[10px] font-semibold text-slate-600">To Date<input type="date" value={filters.to} onChange={(event) => { setFilters((current) => ({ ...current, to: event.target.value })); setPage(1); }} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs" /></label>
        <label className="text-[10px] font-semibold text-slate-600 sm:col-span-2">Search<input type="search" value={filters.search} onChange={(event) => { setFilters((current) => ({ ...current, search: event.target.value })); setPage(1); }} placeholder="Teacher, subject, class…" className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs" /></label>
        <div className="flex flex-wrap gap-2 self-end"><button type="button" onClick={() => setGeneratedType(reportType)} className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700"><Search size={14} /> Generate Report</button><button type="button" disabled={!filtered.length} onClick={() => openReportPreview()} className="inline-flex items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-xs font-bold text-blue-800 hover:bg-blue-100 disabled:opacity-40"><Eye size={14} /> Preview</button></div>
      </div>
    </section>

    <nav aria-label="Teacher Plan report type" className="flex gap-2 overflow-x-auto rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
      {REPORTS.map(([value, label]) => {
        const Icon = REPORT_ICONS[value];
        return <button key={value} type="button" onClick={() => { setReportType(value); setGeneratedType(value); }} className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-[10px] font-bold ${generatedType === value ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}><Icon size={12} />{label}</button>;
      })}
    </nav>

    <div className="grid gap-3 lg:grid-cols-2">
      <MiniBars title="Plan Completion Chart" rows={completionRows} getValue={(item) => item.completion} getLabel={(item) => item.teacherName} color="bg-emerald-500" />
      <SubjectOverview rows={subjectRows} />
    </div>

    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4"><div><h2 className="text-sm font-bold text-slate-800">Teacher Plan {REPORTS.find(([value]) => value === generatedType)?.[1] || 'Summary Report'}</h2><p className="mt-1 text-[10px] text-slate-500">{filtered.length} teacher assignments · Report data uses saved Teacher Plans and DOS scores</p></div><span className="rounded-lg bg-blue-50 px-2.5 py-1.5 text-[10px] font-semibold text-blue-800"><CalendarDays size={12} className="mr-1 inline" />{filters.from || 'All dates'} – {filters.to || 'Today'}</span></header>
      {loading ? <p className="p-8 text-center text-sm text-slate-500">Loading Teacher Plan reports…</p> : !filtered.length ? <p className="p-8 text-center text-sm text-slate-400">No Teacher Plan data matches the selected filters.</p> : <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-left text-[10px]">
          <thead className="bg-slate-50 text-[9px] uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-3">#</th><th className="px-3 py-3">Teacher Name</th><th className="px-3 py-3">Subject</th><th className="px-3 py-3">Class</th>{columns.map((column) => <th key={column} className="px-3 py-3">{column}</th>)}<th className="px-3 py-3">Action</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{visiblePlans.map((item, index) => <tr key={`${item.teacherId}-${item.classId}-${item.subjectId}-${item.academicYear}`} className="hover:bg-blue-50/40">
            <td className="px-3 py-2.5 text-slate-400">{(currentPage - 1) * pageSize + index + 1}</td><td className="px-3 py-2.5 font-semibold text-slate-800">{item.teacherName}</td><td className="px-3 py-2.5 text-slate-600">{item.subjectName}</td><td className="px-3 py-2.5 text-slate-600">{item.className}</td>{getCells(item).map((cell, cellIndex) => <td key={`${item.planId}-${cellIndex}`} className="px-3 py-2.5">{cell}</td>)}
            <td className="px-3 py-2.5"><div className="flex gap-1"><button type="button" disabled={!item.planId} onClick={() => openReportPreview(item)} aria-label={`View ${item.teacherName} ${item.subjectName} report`} title="View report" className="rounded-md bg-blue-50 p-1.5 text-blue-700 hover:bg-blue-100 disabled:opacity-40"><Eye size={13} /></button><button type="button" disabled={!item.planId} onClick={() => void openDetails(item, true)} aria-label={`Edit ${item.teacherName} DOS scores`} title="Edit DOS scores" className="rounded-md bg-amber-50 p-1.5 text-amber-700 hover:bg-amber-100 disabled:opacity-40"><Pencil size={13} /></button><button type="button" disabled={!item.planId} onClick={() => void downloadReportPdf(item).catch((downloadError) => setError(downloadError.message))} aria-label={`Download ${item.teacherName} report`} title="Download PDF" className="rounded-md bg-emerald-50 p-1.5 text-emerald-700 hover:bg-emerald-100 disabled:opacity-40"><Download size={13} /></button></div></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {!loading && filtered.length > 0 && <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-[10px] text-slate-500"><span>Showing {(currentPage - 1) * pageSize + 1} to {Math.min(currentPage * pageSize, filtered.length)} of {filtered.length} records</span><div className="flex gap-1"><button type="button" disabled={currentPage === 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className="grid h-7 min-w-7 place-items-center rounded-md border border-slate-200 px-1.5 font-bold disabled:opacity-40">‹</button>{Array.from({ length: Math.min(5, pageCount) }, (_, index) => Math.max(1, Math.min(currentPage - 2, pageCount - 4)) + index).map((pageNumber) => <button key={pageNumber} type="button" onClick={() => setPage(pageNumber)} className={`grid h-7 min-w-7 place-items-center rounded-md px-1.5 font-bold ${currentPage === pageNumber ? 'bg-blue-600 text-white' : 'border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{pageNumber}</button>)}<button type="button" disabled={currentPage === pageCount} onClick={() => setPage((value) => Math.min(pageCount, value + 1))} className="grid h-7 min-w-7 place-items-center rounded-md border border-slate-200 px-1.5 font-bold disabled:opacity-40">›</button></div></footer>}
    </section>

    {detailItem && <PlanDetails key={detailItem.planId} item={detailItem} plan={detailPlan} loading={detailLoading} error={detailError} startEditing={detailEditing} onClose={() => { setDetailItem(null); setDetailPlan(null); setDetailError(''); setDetailEditing(false); }} onScore={saveScore} onDownload={() => void downloadPlanPdf(detailItem, 'plan')} onScoringDownload={() => void downloadPlanPdf(detailItem)} />}
    {previewOpen && <ReportPreview rows={previewRows} school={school} reportType={reportType} filters={previewFilters} generatedBy={user?.name || user?.fullName || 'DOS'} onClose={() => { setPreviewOpen(false); setPreviewItem(null); }} onDownload={() => downloadReportPdf()} />}
  </section>;
}
