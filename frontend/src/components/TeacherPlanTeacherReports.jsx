import { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, CalendarDays, CheckCircle2, Download, Eye, FileText, Pencil, Printer, Search, Share2, X } from 'lucide-react';
import api, { API_ORIGIN } from '../lib/api';

const REVIEW_STATUSES = [
  ['approved', 'Approved', 'bg-emerald-100 text-emerald-800'],
  ['pending', 'Under Review', 'bg-amber-100 text-amber-800'],
  ['rejected', 'Rejected', 'bg-rose-100 text-rose-800'],
  ['no_reclamation', 'Not Reviewed', 'bg-slate-100 text-slate-600'],
];

const STATUS_COLORS = {
  approved: '#14a05a',
  pending: '#f59e0b',
  rejected: '#f04452',
  no_reclamation: '#94a3b8',
};

function reviewStatusLabel(value) {
  return REVIEW_STATUSES.find(([status]) => status === value)?.[1] || 'Not Reviewed';
}

function Metric({ title, value, detail, color, icon: Icon }) {
  return <article className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
    <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${color}`}><Icon size={18} /></span>
    <div className="min-w-0"><p className="text-[10px] font-semibold text-slate-500">{title}</p><b className="text-xl text-slate-800">{value}</b></div>
    {detail && <span className="ml-auto text-xs font-bold text-slate-500">{detail}</span>}
  </article>;
}

function PlanCompletionChart({ rows }) {
  const statusCounts = REVIEW_STATUSES.map(([status, label]) => ({
    status,
    label,
    count: rows.filter((row) => row.planId && (row.latestAppealStatus || 'no_reclamation') === status).length,
  }));
  const total = statusCounts.reduce((sum, item) => sum + item.count, 0);
  let accumulated = 0;
  const stops = statusCounts.map((item) => {
    const start = accumulated;
    accumulated += total ? item.count / total * 100 : 0;
    return `${STATUS_COLORS[item.status]} ${start}% ${accumulated}%`;
  });
  return <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <h2 className="flex items-center gap-2 text-xs font-bold text-slate-800"><CheckCircle2 size={14} className="text-blue-700" />Plan Completion Status</h2>
    <div className="mt-4 flex flex-wrap items-center justify-center gap-5">
      <div className="relative grid h-36 w-36 shrink-0 place-items-center rounded-full" style={{ background: total ? `conic-gradient(${stops.join(', ')})` : '#e2e8f0' }} role="img" aria-label={`Reclamation status for ${total} plans`}>
        <div className="grid h-24 w-24 place-items-center rounded-full bg-white text-center shadow-inner"><div><b className="block text-2xl text-blue-950">{total ? Math.round(statusCounts.find((item) => item.status === 'approved').count / total * 100) : 0}%</b><span className="text-[9px] font-semibold text-slate-500">Approved</span></div></div>
      </div>
      <ul className="space-y-2">{statusCounts.filter((item) => item.count || item.status !== 'no_reclamation').map((item) => <li key={item.status} className="flex min-w-36 items-center gap-2 text-[10px]"><i className="h-3 w-3 rounded-sm" style={{ backgroundColor: STATUS_COLORS[item.status] }} /><span className="flex-1 text-slate-600">{item.label}</span><b className="text-slate-800">{item.count} ({total ? Math.round(item.count / total * 100) : 0}%)</b></li>)}</ul>
    </div>
    <p className="mt-3 text-center text-[9px] text-slate-400">Status reflects the latest reclamation for each saved plan.</p>
  </section>;
}

function SubjectOverview({ rows }) {
  const subjects = useMemo(() => {
    const grouped = new Map();
    rows.filter((row) => row.planId).forEach((row) => {
      const current = grouped.get(String(row.subjectId)) || { name: row.subjectName, units: 0, subtopics: 0, tests: 0 };
      current.units += Number(row.unitCount || 0);
      current.subtopics += Number(row.subtopicCount || 0);
      current.tests += Number(row.testCount || 0);
      grouped.set(String(row.subjectId), current);
    });
    return [...grouped.values()];
  }, [rows]);
  const maximum = Math.max(1, ...subjects.flatMap((item) => [item.units, item.subtopics, item.tests]));
  const bars = [
    ['units', 'Units', 'bg-blue-600'],
    ['subtopics', 'Sub Topics', 'bg-emerald-500'],
    ['tests', 'Tests', 'bg-orange-400'],
  ];
  return <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 text-xs font-bold text-slate-800"><BarChart3 size={14} className="text-blue-700" />Units, Sub Topics and Tests Overview</h2><div className="flex gap-3">{bars.map((item) => <span key={item[0]} className="flex items-center gap-1 text-[9px] text-slate-500"><i className={`h-2 w-2 rounded-sm ${item[2]}`} />{item[1]}</span>)}</div></div>
    {subjects.length ? <div className="mt-4 flex h-40 items-end gap-3 overflow-x-auto border-b border-slate-200 px-1">
      {subjects.map((subject) => <div key={subject.name} className="flex h-full min-w-14 flex-1 flex-col items-center justify-end gap-1.5">
        <div className="flex h-[76%] w-full items-end justify-center gap-1">{bars.map(([key, _label, color]) => <div key={key} title={`${key}: ${subject[key]}`} className={`w-3 rounded-t-sm ${color}`} style={{ height: `${subject[key] ? Math.max(4, subject[key] / maximum * 100) : 0}%` }} />)}</div>
        <span title={subject.name} className="w-full truncate text-center text-[9px] text-slate-500">{subject.name}</span>
      </div>)}
    </div> : <p className="grid min-h-32 place-items-center text-xs text-slate-400">No saved teacher plans to chart.</p>}
  </section>;
}

function ReportPreview({ item, rows, school, teacherName, onClose }) {
  const [pdfUrl, setPdfUrl] = useState('');
  const [pdfLoading, setPdfLoading] = useState(true);
  const [pdfError, setPdfError] = useState('');
  const [message, setMessage] = useState('');
  const frameRef = useRef(null);
  const counts = REVIEW_STATUSES.map(([status, label]) => ({
    status,
    label,
    count: rows.filter((row) => row.planId && (row.latestAppealStatus || 'no_reclamation') === status).length,
  }));
  const subjects = new Map();
  rows.filter((row) => row.planId).forEach((row) => {
    const current = subjects.get(String(row.subjectId)) || { name: row.subjectName, units: 0, subtopics: 0, tests: 0 };
    current.units += Number(row.unitCount || 0);
    current.subtopics += Number(row.subtopicCount || 0);
    current.tests += Number(row.testCount || 0);
    subjects.set(String(row.subjectId), current);
  });
  const subjectRows = [...subjects.values()].slice(0, 5);
  const maximum = Math.max(1, ...subjectRows.flatMap((row) => [row.units, row.subtopics, row.tests]));
  const generatedAt = new Date().toLocaleString();
  const statusStyle = REVIEW_STATUSES.find(([status]) => status === item.latestAppealStatus)?.[2] || 'bg-slate-100 text-slate-600';

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    api.get(`/teacher/plans/${item.planId}/pdf`, { responseType: 'blob' })
      .then(({ data }) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(data);
        setPdfUrl(objectUrl);
      })
      .catch((requestError) => {
        if (active) {
          setPdfError(requestError.response?.status
            ? `Unable to load the report (HTTP ${requestError.response.status}).`
            : 'Unable to load the report. Check your connection and try again.');
        }
      })
      .finally(() => {
        if (active) setPdfLoading(false);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item.planId]);

  const downloadPdf = () => {
    if (!pdfUrl) return;
    const link = document.createElement('a');
    link.href = pdfUrl;
    link.download = `teacher-plan-report-${item.planId}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const printReport = () => {
    try {
      frameRef.current?.contentWindow?.print();
      setMessage('If the print dialog did not open, use the print control inside the PDF viewer.');
    } catch {
      setMessage('Use the print control inside the PDF viewer to print this report.');
    }
  };
  const shareReport = async () => {
    const text = `${school?.schoolName || 'School'} · Teacher Plan Report\n${item.subjectName} · ${item.className} · ${item.academicYear}\nStatus: ${reviewStatusLabel(item.latestAppealStatus)}\n${item.unitCount} units · ${item.subtopicCount} subtopics · ${item.testCount} tests`;
    try {
      if (navigator.share) await navigator.share({ title: 'My Teacher Plan report', text });
      else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setMessage('Report summary copied.');
      } else setMessage('Sharing is not available in this browser.');
    } catch (error) {
      if (error.name !== 'AbortError') setMessage('Unable to share this report.');
    }
  };
  return <>
    <style>{`@media print {
      body.teacher-own-report-printing #root > * { visibility: hidden !important; }
      body.teacher-own-report-printing #root .teacher-own-report-print-layer { visibility: visible !important; position: fixed !important; inset: 0 !important; z-index: 99999 !important; display: block !important; background: #fff !important; padding: 0 !important; }
      body.teacher-own-report-printing #root .teacher-own-report-print-layer * { visibility: visible !important; }
      body.teacher-own-report-printing .teacher-own-report-print-layer > section { max-height: none !important; max-width: none !important; overflow: visible !important; border: 0 !important; border-radius: 0 !important; box-shadow: none !important; }
      body.teacher-own-report-printing .teacher-own-report-print-layer > section > header { display: none !important; }
      body.teacher-own-report-printing .teacher-own-report-print-layer > section > div:last-child { overflow: visible !important; background: #fff !important; padding: 0 !important; }
      body.teacher-own-report-printing #teacher-own-report-printable, body.teacher-own-report-printing #teacher-own-report-printable * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      @page { size: A4 landscape; margin: 10mm; }
    }`}</style>
    <div className="teacher-own-report-print-layer fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-2 sm:p-5 print:static print:bg-white print:p-0">
      <section className="flex max-h-[96vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl print:max-h-none print:max-w-none print:overflow-visible print:rounded-none print:shadow-none">
        <header className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-4 py-3 print:hidden"><h2 className="flex items-center gap-2 text-sm font-bold text-slate-800"><Eye size={15} className="text-blue-700" />Report Preview</h2><div className="flex flex-wrap gap-2">
          <button type="button" disabled={!pdfUrl} onClick={downloadPdf} className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-[10px] font-bold text-white disabled:opacity-50"><Download size={13} />Download PDF</button>
          <button type="button" onClick={printReport} className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-[10px] font-bold text-white"><Printer size={13} />Print</button>
          <button type="button" onClick={() => void shareReport()} className="inline-flex items-center gap-1.5 rounded-md bg-violet-600 px-3 py-2 text-[10px] font-bold text-white"><Share2 size={13} />Share</button>
          <button type="button" onClick={onClose} aria-label="Close report preview" className="rounded-md p-2 text-slate-500 hover:bg-slate-200"><X size={15} /></button>
        </div></header>
        {message && <p role="status" className="px-4 py-2 text-xs text-blue-800 print:hidden">{message}</p>}
        {pdfError && <p role="alert" className="m-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{pdfError}</p>}
        {pdfLoading && <p className="grid min-h-[65vh] place-items-center bg-slate-100 text-sm text-slate-600">Preparing your report…</p>}
        {pdfUrl && <iframe ref={frameRef} title={`Teacher Plan report for ${item.subjectName} - ${item.className}`} src={`${pdfUrl}#toolbar=1&navpanes=0&view=FitH`} className="h-[75vh] w-full border-0 bg-slate-200" />}
        <div style={{ display: 'none' }} className="min-h-0 flex-1 overflow-y-auto bg-slate-100 p-3 print:overflow-visible print:bg-white print:p-0">
          <article id="teacher-own-report-printable" className="mx-auto max-w-[1000px] border border-slate-300 bg-white p-4 text-slate-800 shadow-sm sm:p-6 print:max-w-none print:border-0 print:p-0 print:shadow-none">
            <header className="flex items-center gap-3 border-b-2 border-blue-950 pb-3">{school?.logoUrl ? <img src={school.logoUrl.startsWith('http://') || school.logoUrl.startsWith('https://') ? school.logoUrl : `${API_ORIGIN}/${school.logoUrl.replace(/^\/+/, '')}`} alt={`${school.schoolName || 'School'} logo`} className="h-14 w-14 object-contain" /> : <span className="grid h-12 w-12 place-items-center rounded-lg bg-emerald-600 text-lg font-black text-white">{(school?.schoolName || 'S').slice(0, 1)}</span>}<div className="flex-1 text-center sm:text-left"><h1 className="text-base font-extrabold uppercase text-blue-950 sm:text-lg">{school?.schoolName || 'School'}</h1><p className="text-[9px] text-slate-600">{[school?.address, school?.phone, school?.email].filter(Boolean).join(' · ')}</p><p className="mt-1 rounded bg-blue-950 px-3 py-1 text-center text-xs font-bold uppercase text-white">Teacher Plan Report</p></div></header>
            <div className="grid gap-1 border-b border-slate-200 py-3 text-[10px] sm:grid-cols-2"><p><b>Academic Year:</b> {item.academicYear}</p><p><b>Report Type:</b> Teacher Plan Summary</p><p><b>Generated On:</b> {generatedAt}</p><p><b>Generated By:</b> {teacherName || 'Teacher'}</p><p><b>Subject / Class:</b> {item.subjectName} / {item.className}</p><p><b>Plan Period:</b> {item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '—'}</p></div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{[['My Plans', rows.filter((row) => row.planId).length, 'bg-emerald-600'], ...counts.filter((row) => row.status !== 'no_reclamation').map((row) => [row.label, row.count, row.status === 'approved' ? 'bg-blue-600' : row.status === 'pending' ? 'bg-orange-500' : 'bg-rose-500'])].map(([label, value, color]) => <div key={label} className={`rounded-md ${color} px-2 py-2 text-white`}><p className="text-[8px]">{label}</p><b className="text-sm">{value}</b></div>)}</div>
            <section className="mt-3"><h2 className="mb-2 text-xs font-extrabold text-blue-950">My Teacher Plan Reports</h2><div className="overflow-x-auto"><table className="w-full min-w-[700px] border-collapse text-[8px]"><thead><tr className="bg-blue-50 text-left text-blue-950">{['#', 'Subject', 'Class', 'Units', 'Sub Topics', 'Tests', 'Target %', 'Plan Period', 'Review Status', 'Approved By', 'Approved Date'].map((label) => <th key={label} className="border border-blue-100 px-1.5 py-1.5">{label}</th>)}</tr></thead><tbody><tr className="odd:bg-white even:bg-slate-50"><td className="border border-slate-200 px-1.5 py-1.5">1</td><td className="border border-slate-200 px-1.5 py-1.5">{item.subjectName}</td><td className="border border-slate-200 px-1.5 py-1.5">{item.className}</td><td className="border border-slate-200 px-1.5 py-1.5">{item.unitCount || 0}</td><td className="border border-slate-200 px-1.5 py-1.5">{item.subtopicCount || 0}</td><td className="border border-slate-200 px-1.5 py-1.5">{item.testCount || 0}</td><td className="border border-slate-200 px-1.5 py-1.5">{item.passPercentage ? `${item.passPercentage}%` : '—'}</td><td className="border border-slate-200 px-1.5 py-1.5">{item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '—'}</td><td className="border border-slate-200 px-1.5 py-1.5"><span className={`rounded px-1.5 py-1 font-bold ${statusStyle}`}>{reviewStatusLabel(item.latestAppealStatus)}</span></td><td className="border border-slate-200 px-1.5 py-1.5">{item.latestAppealReviewer || '—'}</td><td className="border border-slate-200 px-1.5 py-1.5">{item.latestAppealReviewedAt ? new Date(item.latestAppealReviewedAt).toLocaleDateString() : '—'}</td></tr></tbody></table></div><p className="mt-1 text-[8px] text-slate-400">Review status and approval details show the latest reclamation decision recorded in FKAMS.</p></section>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <PlanCompletionChart rows={[item]} />
              <section className="rounded-xl border border-slate-200 p-3"><h2 className="text-[10px] font-bold text-blue-950">Units, Sub Topics and Tests Overview</h2>{subjectRows.length ? <div className="mt-3 flex h-32 items-end gap-3 border-b border-slate-300">{subjectRows.map((row) => <div key={row.name} className="flex h-full min-w-8 flex-1 flex-col items-center justify-end gap-1"><div className="flex h-[75%] w-full items-end justify-center gap-0.5">{[['units', 'bg-blue-600'], ['subtopics', 'bg-emerald-500'], ['tests', 'bg-orange-400']].map(([key, color]) => <i key={key} className={`w-2 rounded-t-sm ${color}`} style={{ height: `${row[key] ? Math.max(4, row[key] / maximum * 100) : 0}%` }} />)}</div><span className="w-full truncate text-center text-[7px]">{row.name}</span></div>)}</div> : <p className="py-6 text-center text-[9px] text-slate-400">No subject data</p>}</section>
            </div>
            <footer className="mt-4 flex items-center justify-between border-t-4 border-emerald-500 bg-blue-950 px-3 py-2 text-[8px] text-white"><b className="uppercase">{school?.schoolName || 'School'}</b><span>Prepared by: {teacherName || 'Teacher'}</span><span>Teacher Plan Reports</span></footer>
          </article>
        </div>
      </section>
    </div>
  </>;
}

export default function TeacherPlanTeacherReports({ user, onEditPlan }) {
  const [plans, setPlans] = useState([]);
  const [school, setSchool] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ academicYear: '', subjectId: '', classId: '', status: '', from: '', to: '' });
  const [previewItem, setPreviewItem] = useState(null);

  useEffect(() => {
    let active = true;
    Promise.all([api.get('/teacher/plans'), api.get('/schools')]).then(([{ data }, schoolResponse]) => {
      if (active) {
        setPlans(data.assignments || []);
        setSchool(schoolResponse.data.schools?.[0] || null);
      }
    }).catch((requestError) => {
      if (active) setError(requestError.response?.data?.error || 'Unable to load your Teacher Plan reports.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const filtered = useMemo(() => plans.filter((item) => {
    const created = item.createdAt ? new Date(item.createdAt) : null;
    const validDate = created && !Number.isNaN(created.getTime());
    const reviewStatus = item.latestAppealStatus || 'no_reclamation';
    return (!filters.academicYear || String(item.academicYear) === filters.academicYear)
      && (!filters.subjectId || String(item.subjectId) === filters.subjectId)
      && (!filters.classId || String(item.classId) === filters.classId)
      && (!filters.status || (item.planId ? reviewStatus : 'no_plan') === filters.status)
      && (!filters.from || (validDate && created >= new Date(`${filters.from}T00:00:00`)))
      && (!filters.to || (validDate && created <= new Date(`${filters.to}T23:59:59.999`)));
  }), [plans, filters]);

  const savedPlans = filtered.filter((item) => item.planId);
  const countStatus = (status) => savedPlans.filter((item) => (item.latestAppealStatus || 'no_reclamation') === status).length;
  const academicYears = [...new Set(plans.map((item) => item.academicYear).filter(Boolean))];
  const subjects = [...new Map(plans.map((item) => [String(item.subjectId), item.subjectName])).entries()];
  const classes = [...new Map(plans.map((item) => [String(item.classId), item.className])).entries()];

  const downloadReport = async (item = null) => {
    try {
      if (item) {
        const { data } = await api.get(`/teacher/plans/${item.planId}/pdf`, { responseType: 'blob' });
        const url = URL.createObjectURL(data);
        const link = document.createElement('a');
        link.href = url;
        link.download = `teacher-plan-report-${item.planId}.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        return;
      }
      const params = { ...filters };
      params.reviewStatus = params.status === 'no_plan' ? 'no_plan' : params.status;
      delete params.status;
      const { data } = await api.get('/teacher/plans/report.pdf', { params: { ...params, reportType: 'summary' }, responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'my-teacher-plan-report.pdf';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to download your Teacher Plan report.');
    }
  };

  return <section className="space-y-4">
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}</p>}
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      <Metric title="My Plans" value={savedPlans.length} color="bg-emerald-50 text-emerald-700" icon={FileText} />
      <Metric title="Approved" value={countStatus('approved')} detail={savedPlans.length ? `${Math.round(countStatus('approved') / savedPlans.length * 100)}%` : '0%'} color="bg-blue-50 text-blue-700" icon={CheckCircle2} />
      <Metric title="Under Review" value={countStatus('pending')} detail={savedPlans.length ? `${Math.round(countStatus('pending') / savedPlans.length * 100)}%` : '0%'} color="bg-orange-50 text-orange-700" icon={CalendarDays} />
      <Metric title="Rejected" value={countStatus('rejected')} detail={savedPlans.length ? `${Math.round(countStatus('rejected') / savedPlans.length * 100)}%` : '0%'} color="bg-rose-50 text-rose-700" icon={X} />
    </div>
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="flex items-center gap-2 text-xs font-bold text-slate-800"><Search size={14} className="text-blue-700" />Filter Reports</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <label className="text-[10px] font-semibold text-slate-600">Academic Year<select value={filters.academicYear} onChange={(event) => setFilters((current) => ({ ...current, academicYear: event.target.value }))} className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"><option value="">All Years</option>{academicYears.map((year) => <option key={year} value={year}>{year}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600">Subject<select value={filters.subjectId} onChange={(event) => setFilters((current) => ({ ...current, subjectId: event.target.value }))} className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"><option value="">All Subjects</option>{subjects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600">Class<select value={filters.classId} onChange={(event) => setFilters((current) => ({ ...current, classId: event.target.value }))} className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"><option value="">All Classes</option>{classes.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label className="text-[10px] font-semibold text-slate-600">Reclamation Status<select value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))} className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"><option value="">All Statuses</option>{REVIEW_STATUSES.map(([status, label]) => <option key={status} value={status}>{label}</option>)}<option value="no_plan">No Plan</option></select></label>
        <label className="text-[10px] font-semibold text-slate-600">From Date<input type="date" value={filters.from} onChange={(event) => setFilters((current) => ({ ...current, from: event.target.value }))} className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs" /></label>
        <label className="text-[10px] font-semibold text-slate-600">To Date<input type="date" value={filters.to} onChange={(event) => setFilters((current) => ({ ...current, to: event.target.value }))} className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs" /></label>
      </div>
      <p className="mt-2 text-[9px] text-slate-400">Approved, Under Review and Rejected refer to the latest reclamation decision saved in FKAMS.</p>
    </section>
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4"><div><h2 className="text-sm font-bold text-slate-800">My Teacher Plan Reports</h2><p className="mt-1 text-[10px] text-slate-500">{filtered.length} assigned subjects · {savedPlans.length} saved plans</p></div><button type="button" disabled={!savedPlans.length} onClick={() => void downloadReport()} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-[10px] font-bold text-white hover:bg-blue-700 disabled:opacity-40"><Download size={13} />Download filtered report</button></header>
      {loading ? <p className="p-8 text-center text-sm text-slate-500">Loading your reports…</p> : !filtered.length ? <p className="p-8 text-center text-sm text-slate-400">No Teacher Plan records match these filters.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[1000px] text-left text-[10px]"><thead className="bg-slate-50 text-[9px] uppercase tracking-wide text-slate-500"><tr>{['#', 'Subject', 'Class', 'Units', 'Sub Topics', 'Tests', 'Target %', 'Plan Period', 'Reclamation Status', 'Approved By', 'Approved Date', 'Actions'].map((label) => <th key={label} className="px-2.5 py-3">{label}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{filtered.map((item, index) => {
        const status = item.planId ? item.latestAppealStatus || 'no_reclamation' : 'no_plan';
        const style = REVIEW_STATUSES.find(([value]) => value === status)?.[2] || 'bg-slate-100 text-slate-500';
        return <tr key={`${item.classId}-${item.subjectId}-${item.academicYear}`} className="hover:bg-blue-50/40"><td className="px-2.5 py-2.5 text-slate-400">{index + 1}</td><td className="px-2.5 py-2.5 font-semibold text-slate-800">{item.subjectName}</td><td className="px-2.5 py-2.5 text-slate-600">{item.className}</td><td className="px-2.5 py-2.5">{item.unitCount || 0}</td><td className="px-2.5 py-2.5">{item.subtopicCount || 0}</td><td className="px-2.5 py-2.5">{item.testCount || 0}</td><td className="px-2.5 py-2.5">{item.passPercentage ? `${item.passPercentage}%` : '—'}</td><td className="px-2.5 py-2.5">{item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '—'}{item.academicYear && <span className="mt-0.5 block text-[9px] text-slate-400">{item.academicYear}</span>}</td><td className="px-2.5 py-2.5"><span className={`rounded-full px-2 py-1 text-[9px] font-bold ${style}`}>{item.planId ? reviewStatusLabel(status) : 'No Plan'}</span></td><td className="px-2.5 py-2.5 text-slate-600">{item.latestAppealReviewer || '—'}</td><td className="px-2.5 py-2.5 text-slate-600">{item.latestAppealReviewedAt ? new Date(item.latestAppealReviewedAt).toLocaleDateString() : '—'}</td><td className="px-2.5 py-2.5"><div className="flex gap-1"><button type="button" disabled={!item.planId} onClick={() => setPreviewItem(item)} aria-label={`View ${item.subjectName} report`} title="View report" className="rounded-md bg-blue-50 p-1.5 text-blue-700 hover:bg-blue-100 disabled:opacity-40"><Eye size={13} /></button><button type="button" disabled={!item.planId} onClick={() => onEditPlan(item.planId)} aria-label={`Edit ${item.subjectName} plan`} title="Edit plan" className="rounded-md bg-amber-50 p-1.5 text-amber-700 hover:bg-amber-100 disabled:opacity-40"><Pencil size={13} /></button><button type="button" disabled={!item.planId} onClick={() => void downloadReport(item)} aria-label={`Download ${item.subjectName} report`} title="Download PDF" className="rounded-md bg-violet-50 p-1.5 text-violet-700 hover:bg-violet-100 disabled:opacity-40"><Download size={13} /></button></div></td></tr>;
      })}</tbody></table></div>}
    </section>
    <div className="grid gap-3 lg:grid-cols-2"><PlanCompletionChart rows={savedPlans} /><SubjectOverview rows={savedPlans} /></div>
    {previewItem && <ReportPreview key={previewItem.planId} item={previewItem} rows={savedPlans} school={school} teacherName={user?.name || user?.fullName || ''} onClose={() => setPreviewItem(null)} />}
  </section>;
}
