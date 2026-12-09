import { useEffect, useMemo, useState } from 'react';
import { Activity, Award, BookOpen, CalendarCheck2, CalendarDays, ClipboardCheck, FileText, GraduationCap, MessageSquare, School, ShieldCheck, UserCheck, Users } from 'lucide-react';
import ActionCard from '../components/ActionCard';
import ChartPair from '../components/ChartPair';
import DosAcademicResultsDashboard from '../components/DosAcademicResultsDashboard';
import api from '../lib/api';

const emptyDashboard = {
  summary: {},
  classes: [],
  subjects: [],
  teachers: [],
  applications: [],
  permissions: [],
  tests: [],
  plans: [],
  attendance: { records: [], members: [] },
  discipline: { records: [], dailyCounts: [] },
};

const sources = [
  ['summary', '/dashboard', 'School summary'],
  ['classes', '/classes?current=true', 'Classes'],
  ['subjects', '/subjects', 'Subjects'],
  ['teachers', '/teachers', 'Teachers'],
  ['applications', '/applications', 'Admission applications'],
  ['permissions', '/permission-requests', 'Permission requests'],
  ['tests', '/teacher/test-review', 'Tests'],
  ['plans', '/teacher/plans/dashboard', 'Teacher plan scores'],
  ['attendance', `/department-attendance?month=${new Date().toISOString().slice(0, 7)}`, 'Teacher attendance'],
  ['discipline', '/dos/overview/discipline', 'Discipline records'],
];

const workspaceActions = [
  ['Academic years', CalendarDays, 'Manage school years, terms and promotions.', 'academic-years', 'cyan'],
  ['Classes and subjects', School, 'Manage classes, subjects and teacher assignments.', 'class-management', 'emerald'],
  ['Review admissions', UserCheck, 'Review student and teacher applications.', 'admissions', 'amber'],
  ['Register records', Users, 'Register students and new teachers.', 'registration', 'cyan'],
  ['Timetable', CalendarDays, 'View and manage class schedules.', 'timetable', 'emerald'],
  ['Teacher management', GraduationCap, 'Review teacher accounts and information.', 'teachers', 'cyan'],
  ['Student reports', Award, 'Prepare student reports and rankings.', 'reports', 'emerald'],
  ['School notices', MessageSquare, 'Publish updates for the school community.', 'notices', 'cyan'],
];

const chartColors = ['#2784d5', '#20a477', '#48a8d5', '#39b887', '#5c9fe0', '#68bd8c', '#1875bb', '#138b68'];
const attendanceSeries = [
  { key: 'present', label: 'Present', color: '#2563eb' },
  { key: 'excused', label: 'Excused', color: '#16a34a' },
  { key: 'late', label: 'Late', color: '#eab308' },
  { key: 'absent', label: 'Absent', color: '#dc2626' },
];
const disciplineSeries = [
  { key: 'positive', label: 'Positive', color: '#18b875' },
  { key: 'warning', label: 'Warning', color: '#f4b323' },
  { key: 'serious', label: 'Serious', color: '#f04452' },
];
const performanceSeries = [
  { key: 'planScore', label: 'Average plan score', color: '#1682e8' },
  { key: 'testScore', label: 'Average test score', color: '#18b875' },
];
const periodTabs = [['daily', 'Daily'], ['weekly', 'Weekly'], ['month', 'Monthly']];

export default function DosDashboardPage({ t, onNavigate }) {
  const [dashboard, setDashboard] = useState(emptyDashboard);
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState([]);
  const [activeView, setActiveView] = useState('dashboard');
  const [attendanceTab, setAttendanceTab] = useState('daily');
  const [attendancePage, setAttendancePage] = useState(1);
  const [disciplineTab, setDisciplineTab] = useState('daily');

  useEffect(() => {
    let active = true;
    const loadDashboard = async () => {
      const responses = await Promise.allSettled(sources.map(([, endpoint]) => api.get(endpoint)));
      if (!active) return;
      const nextDashboard = { ...emptyDashboard };
      const nextErrors = [];
      responses.forEach((response, index) => {
        const [key, , label] = sources[index];
        if (response.status === 'rejected') {
          nextErrors.push(`${label}: ${response.reason.response?.data?.error || response.reason.message || 'Unable to load data.'}`);
          return;
        }
        const result = response.value.data || {};
        if (key === 'summary') nextDashboard.summary = result;
        else if (key === 'attendance' || key === 'discipline') nextDashboard[key] = result;
        else {
          const dataKey = { permissions: 'requests' }[key] || key;
          nextDashboard[key] = result[dataKey] || [];
        }
      });
      setDashboard(nextDashboard);
      setErrors(nextErrors);
      setLoading(false);
    };
    void loadDashboard();
    return () => { active = false; };
  }, []);

  const cards = [
    { title: 'Teachers', value: dashboard.teachers.length || dashboard.summary.teachers || 0, icon: GraduationCap, tone: 'blue' },
    { title: 'Students', value: dashboard.summary.students || 0, icon: Users, tone: 'green' },
    { title: 'Classes', value: dashboard.classes.length || dashboard.summary.classes || 0, icon: School, tone: 'blue' },
    { title: 'Subjects', value: dashboard.subjects.length, icon: BookOpen, tone: 'green' },
    { title: 'Admission applications pending', value: dashboard.applications.filter((item) => item.status === 'pending').length, icon: ClipboardCheck, tone: 'yellow' },
    { title: 'Permission requests pending', value: dashboard.permissions.filter((item) => item.status === 'pending').length, icon: ShieldCheck, tone: 'yellow' },
    { title: 'Tests', value: dashboard.tests.length, icon: FileText, tone: 'blue' },
    { title: 'Tests pending publication', value: dashboard.tests.filter((item) => !item.isPublished).length, icon: CalendarCheck2, tone: 'yellow' },
  ];

  const planData = useMemo(() => getPlanChartData(dashboard.plans), [dashboard.plans]);
  const attendanceCharts = useMemo(() => getAttendanceCharts(dashboard.attendance), [dashboard.attendance]);
  const disciplineCharts = useMemo(() => getDisciplineCharts(dashboard.discipline), [dashboard.discipline]);
  const attendancePeriod = useMemo(() => new Date().toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), []);
  const attendanceRecords = useMemo(() => getAttendanceRecordRows(dashboard.attendance, attendanceTab), [dashboard.attendance, attendanceTab]);
  const visibleAttendanceRecords = attendanceRecords.slice((attendancePage - 1) * 5, attendancePage * 5);
  const attendancePageCount = Math.max(1, Math.ceil(attendanceRecords.length / 5));
  const todayLabel = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return <div className="space-y-4 rounded-2xl bg-[#f2f7fc] p-3 sm:p-4">
    <header className="inoni-page-heading relative overflow-hidden rounded-2xl border px-4 py-4 shadow-sm sm:px-5">
      <div className="relative flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="inoni-page-heading-icon grid h-12 w-12 shrink-0 place-items-center rounded-xl"><Activity size={24} strokeWidth={2.5} /></span>
          <div className="min-w-0">
            <p className="inoni-page-heading-eyebrow">{t.app} <span className="px-1 text-white/50">›</span> Overview</p>
            <h1 className="inoni-page-heading-title font-display">Dashboard (Overview)</h1>
            <p className="inoni-page-heading-description">Welcome back. Here is a live summary of your school.</p>
          </div>
        </div>
        <div className="inoni-page-heading-control inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-[11px] font-semibold shadow-sm"><CalendarDays size={15} />{todayLabel}</div>
      </div>
    </header>

    <nav aria-label="DOS overview sections" className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
      {[['dashboard', 'Overview'], ['workspace', 'Quick access']].map(([id, label]) => <button key={id} type="button" onClick={() => setActiveView(id)} aria-current={activeView === id ? 'page' : undefined} className={`rounded-lg px-4 py-2 text-xs font-bold transition ${activeView === id ? 'bg-blue-700 text-white shadow-sm' : 'text-slate-600 hover:bg-blue-50 hover:text-blue-800'}`}>{label}</button>)}
    </nav>

    {errors.length > 0 && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><p className="font-bold">Some dashboard information could not be loaded.</p><ul className="mt-2 list-inside list-disc space-y-1 text-xs">{errors.map((error) => <li key={error}>{error}</li>)}</ul></div>}
    {loading && <p role="status" className="text-sm text-slate-500">{t.loading}</p>}

    {activeView === 'workspace' ? <section className="space-y-5">
      <div className="rounded-2xl border border-blue-100 bg-gradient-to-r from-blue-50 via-white to-emerald-50 p-5">
        <h2 className="font-display text-lg font-bold text-slate-800">Director of studies workspace</h2>
        <p className="mt-1 text-sm text-slate-500">Quick access to the academic and school management tools previously available in Overview.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <WorkspaceStat icon={Users} label="School students" value={dashboard.summary.students || 0} tone="blue" />
          <WorkspaceStat icon={GraduationCap} label="Teachers" value={dashboard.summary.teachers || 0} tone="green" />
          <WorkspaceStat icon={ClipboardCheck} label="Pending admissions" value={dashboard.applications.filter((item) => item.status === 'pending').length} tone="yellow" />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{workspaceActions.map(([title, Icon, description, target, tone]) => <ActionCard key={title} icon={Icon} title={title} description={description} tone={tone} onClick={() => onNavigate(target)} />)}</div>
    </section> : <>
      <DosAcademicResultsDashboard />
      <section aria-label="School totals" className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-8">
        {cards.map(({ title, value, icon: Icon, tone }) => <article key={title} className={`rounded-2xl border p-3.5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${cardTone[tone]}`}>
          <div className="flex items-center justify-between gap-2"><span className="text-[11px] font-bold leading-4">{title}</span><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${cardIconTone[tone]}`}><Icon size={18} /></span></div>
          <strong className="mt-2 block font-display text-2xl font-extrabold">{loading ? '—' : Number(value || 0).toLocaleString()}</strong>
          <div className="mt-1 flex items-center justify-between gap-2"><span className="text-[9px] font-semibold opacity-75">Live system records</span><span className="flex h-5 items-end gap-0.5 opacity-35" aria-hidden="true"><i className="h-2 w-1 rounded-t bg-current" /><i className="h-3 w-1 rounded-t bg-current" /><i className="h-4 w-1 rounded-t bg-current" /></span></div>
        </article>)}
      </section>

      <section className="grid gap-3">
        <Panel title="Teacher plan scores overview" description={`School average plan score · ${planData.average}%`} icon={ClipboardCheck}>
          <ColumnChart className="mt-2" rows={planData.components.map((item) => ({ label: item.label, value: item.score, displayValue: `${item.score.toFixed(1)}/10` }))} maxValue={10} emptyText="Teacher plan scores will appear after plans are submitted." />
        </Panel>
        <Panel title="Teachers performance" description="Average plan score and test preparation by teacher · top 8" icon={Activity}>
          <ColumnChart className="mt-2" rows={planData.teachers} series={performanceSeries} maxValue={100} emptyText="Teacher performance scores will appear after plans are submitted." />
        </Panel>
      </section>

      <section>
        <SectionHeading title="Teacher attendance" description="Live daily, weekly and monthly attendance records from the system." />
        <div className="grid gap-3">
          <Panel title="Daily attendance (teachers)" description="Recorded morning and afternoon status" icon={CalendarCheck2}><LineChart className="mt-2" rows={attendanceCharts.daily} series={attendanceSeries} maxValue={attendanceCharts.dailyMax} emptyText="No attendance records for today." /></Panel>
          <Panel title="Weekly attendance (teachers)" description="Daily totals · last 7 days" icon={CalendarCheck2}><ColumnChart className="mt-2" rows={attendanceCharts.weekly} series={attendanceSeries} maxValue={attendanceCharts.weeklyMax} emptyText="No attendance records this week." /></Panel>
          <Panel title="Monthly attendance (teachers)" description={`Weekly totals · ${attendancePeriod}`} icon={CalendarCheck2}><ColumnChart className="mt-2" rows={attendanceCharts.monthly} series={attendanceSeries} maxValue={attendanceCharts.monthlyMax} emptyText="No attendance records this month." /></Panel>
        </div>
      </section>

      <Panel title="Attendance records (teachers)" description="Recorded staff attendance for the selected period" icon={CalendarCheck2}>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><PeriodTabs value={attendanceTab} onChange={(value) => { setAttendanceTab(value); setAttendancePage(1); }} /><span className="text-[10px] font-medium text-slate-500">{attendanceRecords.length} record{attendanceRecords.length === 1 ? '' : 's'}</span></div>
        <div className="mt-3 overflow-x-auto rounded-xl border border-slate-100">
          <table className="w-full min-w-[680px] text-left text-[11px]">
            <thead className="bg-slate-50 text-[9px] font-bold uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Teacher name</th><th className="px-3 py-2">Subject</th><th className="px-3 py-2">Date</th><th className="px-3 py-2">Time in</th><th className="px-3 py-2">Time out</th><th className="px-3 py-2">Status</th></tr></thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {visibleAttendanceRecords.map((record, index) => <tr key={record.id || `${record.userId}-${record.attendanceDate}`} className="text-slate-700">
                <td className="px-3 py-2">{(attendancePage - 1) * 5 + index + 1}</td><td className="whitespace-nowrap px-3 py-2 font-semibold">{record.fullName || 'Teacher'}</td><td className="px-3 py-2">{getTeacherSubjects(dashboard.plans, record.userId)}</td><td className="whitespace-nowrap px-3 py-2">{formatDate(record.attendanceDate)}</td><td className="px-3 py-2">{formatTime(record.morningAt)}</td><td className="px-3 py-2">{formatTime(record.afternoonAt)}</td><td className="px-3 py-2"><AttendanceBadge status={getTeacherDailyStatus(record)} /></td>
              </tr>)}
              {!visibleAttendanceRecords.length && <tr><td colSpan="7" className="px-3 py-8 text-center text-xs text-slate-400">{loading ? t.loading : 'No teacher attendance records for this period.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-[10px] text-slate-500">Showing {attendanceRecords.length ? (attendancePage - 1) * 5 + 1 : 0}–{Math.min(attendancePage * 5, attendanceRecords.length)} of {attendanceRecords.length}</span>
          <div className="flex items-center gap-1">
            <button type="button" disabled={attendancePage <= 1} onClick={() => setAttendancePage((page) => Math.max(1, page - 1))} className="rounded-md border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-600 disabled:opacity-40">Prev</button>
            <span className="rounded-md bg-blue-600 px-2.5 py-1 text-[10px] font-bold text-white">{attendancePage} / {attendancePageCount}</span>
            <button type="button" disabled={attendancePage >= attendancePageCount} onClick={() => setAttendancePage((page) => Math.min(attendancePageCount, page + 1))} className="rounded-md border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-600 disabled:opacity-40">Next</button>
          </div>
        </div>
      </Panel>

      <Panel title="Discipline overview (teachers)" description="Positive behavior, warnings and serious discipline records in the school" icon={ShieldCheck}>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><PeriodTabs value={disciplineTab} onChange={setDisciplineTab} /><span className="text-[10px] font-medium text-slate-500">From school behavior records</span></div>
        <ColumnChart className="mt-2" rows={disciplineCharts[disciplineTab]} series={disciplineSeries} maxValue={disciplineCharts[`${disciplineTab}Max`]} emptyText="No behavior records for this period." />
      </Panel>
    </>}
  </div>;
}

const cardTone = {
  blue: 'border-blue-600 bg-gradient-to-br from-[#1685ed] to-[#0864cf] text-white shadow-blue-700/15',
  green: 'border-emerald-500 bg-gradient-to-br from-[#17bd78] to-[#07985d] text-white shadow-emerald-700/15',
  yellow: 'border-amber-400 bg-gradient-to-br from-[#ffc83d] to-[#f0aa00] text-amber-950 shadow-amber-700/10',
};
const cardIconTone = {
  blue: 'bg-white/95 text-blue-700 shadow-sm',
  green: 'bg-white/95 text-emerald-700 shadow-sm',
  yellow: 'bg-white/95 text-amber-700 shadow-sm',
};

function Panel({ title, description, icon: Icon, children }) {
  return <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4">
    <div className="flex items-center gap-2.5">
      {Icon && <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-700"><Icon size={16} /></span>}
      <div className="min-w-0"><h3 className="font-display text-xs font-extrabold text-[#17345e]">{title}</h3>{description && <p className="mt-0.5 text-[10px] text-slate-500">{description}</p>}</div>
    </div>
    {children}
  </section>;
}

function SectionHeading({ title, description }) {
  return <div className="mb-2"><h2 className="font-display text-sm font-extrabold text-[#17345e]">{title}</h2><p className="mt-0.5 text-[10px] text-slate-500">{description}</p></div>;
}

function WorkspaceStat({ icon: Icon, label, value, tone }) {
  const styles = { blue: 'border-blue-100 bg-blue-50 text-blue-800', green: 'border-emerald-100 bg-emerald-50 text-emerald-800', yellow: 'border-amber-100 bg-amber-50 text-amber-800' };
  return <article className={`flex items-center gap-3 rounded-xl border px-4 py-3 ${styles[tone]}`}><span className="grid h-9 w-9 place-items-center rounded-lg bg-white/80"><Icon size={18} /></span><div><p className="text-[10px] font-semibold opacity-75">{label}</p><strong className="text-lg leading-5">{Number(value || 0).toLocaleString()}</strong></div></article>;
}

function PeriodTabs({ value, onChange }) {
  return <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="tablist" aria-label="Chart period">
    {periodTabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={value === id} onClick={() => onChange(id)} className={`rounded-md px-2.5 py-1.5 text-[9px] font-bold transition ${value === id ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:bg-white hover:text-blue-700'}`}>{label}</button>)}
  </div>;
}

function AttendanceBadge({ status }) {
  const key = attendanceStatusKey(status);
  const styles = { present: 'bg-blue-50 text-blue-700', excused: 'bg-emerald-50 text-emerald-700', late: 'bg-amber-50 text-amber-700', absent: 'bg-rose-50 text-rose-700' };
  return <span className={`inline-flex min-w-16 justify-center rounded-md px-2 py-1 text-[9px] font-bold capitalize ${styles[key] || 'bg-slate-100 text-slate-500'}`}>{status ? String(status).replaceAll('_', ' ') : 'Not recorded'}</span>;
}

function ColumnChart({ rows, maxValue, palette = 'blue', series = null, emptyText = 'No chart data is available.', className = '' }) {
  const validRows = Array.isArray(rows) ? rows.filter((row) => (
    series ? series.some((item) => Number.isFinite(Number(row.values?.[item.key]))) : Number.isFinite(Number(row.value))
  )) : [];
  if (!validRows.length) return <ChartPair rows={[]} series={series || []} className={className}><div className="grid min-h-36 place-items-center text-center text-xs text-slate-400">{emptyText}</div></ChartPair>;

  const width = Math.max(360, validRows.length * 38 + 48);
  const height = 210;
  const padding = { top: 22, right: 14, bottom: 56, left: 38 };
  const chartWidth = width - padding.left - padding.right;
  const chartHeight = height - padding.top - padding.bottom;
  const values = series ? validRows.flatMap((row) => series.map((item) => Number(row.values?.[item.key]) || 0)) : validRows.map((row) => Number(row.value) || 0);
  const max = Math.max(Number(maxValue) || 0, ...values, 1);
  const slotWidth = chartWidth / validRows.length;
  const barWidth = Math.min(series ? 15 : 32, slotWidth * 0.72 / (series?.length || 1));
  const colors = palette === 'yellow' ? ['#e8ad36', '#ee8c42', '#d2a33b', '#e0bb5b'] : chartColors;
  const labelEvery = Math.max(1, Math.ceil(validRows.length / 10));

  return <ChartPair rows={validRows} series={series || []} className={className}>
    <div className="overflow-x-auto">
    {series && <div className="mb-2 flex flex-wrap justify-end gap-x-3 gap-y-1" aria-label="Chart legend">{series.map((item) => <span key={item.key} className="inline-flex items-center gap-1 text-[9px] text-slate-500"><span className="h-2 w-2 rounded-sm" style={{ backgroundColor: item.color }} />{item.label}</span>)}</div>}
    <svg viewBox={`0 0 ${width} ${height}`} className="h-40 w-full" style={{ minWidth: `${width}px` }} role="img" aria-label="Grouped vertical bar chart">
      {[0, 1, 2, 3, 4].map((step) => {
        const y = padding.top + chartHeight * step / 4;
        return <g key={step}><line x1={padding.left} y1={y} x2={width - padding.right} y2={y} stroke={step === 4 ? '#cbd5e1' : '#e6ebf0'} /><text x={padding.left - 7} y={y + 3} textAnchor="end" fill="#8391a2" fontSize="9">{Math.round(max * (1 - step / 4))}</text></g>;
      })}
      {validRows.map((row, index) => {
        const label = String(row.label || '');
        const showLabel = index % labelEvery === 0 || index === validRows.length - 1;
        const bars = series || [{ key: 'value', label, color: row.color || colors[index % colors.length] }];
        const groupStart = padding.left + slotWidth * index + (slotWidth - barWidth * bars.length) / 2;
        return <g key={`${label}-${index}`}>
          {bars.map((item, seriesIndex) => {
            const value = Math.max(0, Number(series ? row.values?.[item.key] : row.value) || 0);
            const barHeight = value / max * chartHeight;
            const x = groupStart + barWidth * seriesIndex + (series ? 1 : 0);
            const y = padding.top + chartHeight - barHeight;
            return <g key={item.key}><rect x={x} y={y} width={Math.max(2, barWidth - (series ? 2 : 0))} height={Math.max(0, barHeight)} rx="2" fill={item.color} opacity="0.95"><title>{`${label} · ${series ? item.label : row.displayValue ?? value}: ${value}`}</title></rect>{value > 0 && validRows.length <= 8 && <text x={x + barWidth / 2} y={Math.max(13, y - 5)} textAnchor="middle" fill="#475569" fontSize="8" fontWeight="600">{value}</text>}</g>;
          })}
          {showLabel && <text x={padding.left + slotWidth * index + slotWidth / 2} y={height - 27} textAnchor="end" transform={`rotate(-30 ${padding.left + slotWidth * index + slotWidth / 2} ${height - 27})`} fill="#64748b" fontSize="8">{label.length > 13 ? `${label.slice(0, 12)}…` : label}</text>}
        </g>;
      })}
    </svg>
    </div>
  </ChartPair>;
}

function LineChart({ rows, series, maxValue, emptyText, className = '' }) {
  const validRows = Array.isArray(rows) ? rows : [];
  const values = validRows.flatMap((row) => series.map((item) => Number(row.values?.[item.key]) || 0));
  if (!values.some((value) => value > 0)) return <ChartPair rows={[]} series={series} className={className}><div className="grid min-h-36 place-items-center text-center text-xs text-slate-400">{emptyText}</div></ChartPair>;
  const width = 360;
  const height = 160;
  const padding = { top: 14, right: 15, bottom: 25, left: 32 };
  const chartWidth = width - padding.left - padding.right;
  const chartHeight = height - padding.top - padding.bottom;
  const max = Math.max(Number(maxValue) || 0, ...values, 1);
  const xFor = (index) => padding.left + chartWidth * (index / Math.max(1, validRows.length - 1));
  const yFor = (value) => padding.top + chartHeight - (value / max) * chartHeight;
  return <ChartPair rows={validRows} series={series} className={className}>
    <div>
    <div className="mb-1 flex flex-wrap justify-end gap-x-3 gap-y-1">{series.map((item) => <span key={item.key} className="inline-flex items-center gap-1 text-[9px] text-slate-500"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} />{item.label}</span>)}</div>
    <svg viewBox={`0 0 ${width} ${height}`} className="h-36 w-full" role="img" aria-label="Daily teacher attendance line chart">
      {[0, 1, 2, 3].map((step) => {
        const y = padding.top + chartHeight * step / 3;
        return <g key={step}><line x1={padding.left} y1={y} x2={width - padding.right} y2={y} stroke="#e6ebf0" /><text x={padding.left - 6} y={y + 3} textAnchor="end" fill="#8391a2" fontSize="8">{Math.round(max * (1 - step / 3))}</text></g>;
      })}
      {series.map((item) => {
        const points = validRows.map((row, index) => ({ x: xFor(index), y: yFor(Number(row.values?.[item.key]) || 0) }));
        const linePoints = points.map((point) => `${point.x},${point.y}`).join(' ');
        return <g key={item.key}><polyline points={linePoints} fill="none" stroke={item.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />{points.map((point, index) => {
          return <circle key={index} cx={point.x} cy={point.y} r="3" fill={item.color} />;
        })}</g>;
      })}
      {validRows.map((row, index) => <text key={index} x={xFor(index)} y={height - 5} textAnchor="middle" fill="#64748b" fontSize="8">{row.label}</text>)}
    </svg>
    </div>
  </ChartPair>;
}

function getPlanChartData(plans) {
  const planRows = plans.filter((plan) => plan.planId);
  const scoreForPlan = (plan) => {
    const units = Number(plan.unitCount || 0);
    const subtopics = Number(plan.subtopicCount || 0);
    const tests = Number(plan.testCount || 0);
    const score = [
      units ? Number(plan.completedUnits || 0) / units * 10 : 0,
      subtopics ? Number(plan.subtopicScoreTotal || 0) / subtopics : 0,
      tests ? Number(plan.preparedTests || 0) / tests * 10 : 0,
      subtopics ? Number(plan.onTimeSubtopics || 0) / subtopics * 10 : 0,
    ];
    return Math.round(score.reduce((sum, value) => sum + value, 0) / 40 * 100);
  };
  const components = [
    { label: 'Unit planning', score: mean(planRows, (plan) => Number(plan.unitCount) ? Number(plan.completedUnits || 0) / Number(plan.unitCount) * 10 : 0) },
    { label: 'Subtopic scores', score: mean(planRows, (plan) => Number(plan.subtopicCount) ? Number(plan.subtopicScoreTotal || 0) / Number(plan.subtopicCount) : 0) },
    { label: 'Tests prepared', score: mean(planRows, (plan) => Number(plan.testCount) ? Number(plan.preparedTests || 0) / Number(plan.testCount) * 10 : 0) },
    { label: 'On-time completion', score: mean(planRows, (plan) => Number(plan.subtopicCount) ? Number(plan.onTimeSubtopics || 0) / Number(plan.subtopicCount) * 10 : 0) },
  ];
  const byTeacher = new Map();
  planRows.forEach((plan) => {
    const key = String(plan.teacherId);
    const entry = byTeacher.get(key) || { label: plan.teacherName || 'Teacher', score: 0, testScore: 0, plans: 0, scoredTests: 0 };
    entry.score += scoreForPlan(plan);
    entry.plans += 1;
    const tests = Number(plan.testCount || 0);
    if (tests) {
      entry.testScore += Number(plan.preparedTests || 0) / tests * 100;
      entry.scoredTests += 1;
    }
    byTeacher.set(key, entry);
  });
  const teachers = [...byTeacher.values()].map((item) => ({
    label: item.label,
    values: {
      planScore: Math.round(item.score / item.plans),
      testScore: item.scoredTests ? Math.round(item.testScore / item.scoredTests) : 0,
    },
  })).sort((a, b) => b.values.planScore - a.values.planScore).slice(0, 8);
  return { average: planRows.length ? Math.round(mean(planRows, scoreForPlan)) : 0, components, teachers };
}

function getAttendanceCharts(attendance) {
  const records = (Array.isArray(attendance.records) ? attendance.records : []).filter((record) => record.role === 'teacher');
  const today = startOfToday();
  const weekStart = addDays(today, -6);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const todayRecords = records.filter((record) => sameDate(record.attendanceDate, today));
  const countSessions = (field) => tallyStatuses(todayRecords.map((record) => record[field]));
  const daily = [
    { label: 'Morning', values: countSessions('morningStatus') },
    { label: 'Afternoon', values: countSessions('afternoonStatus') },
  ];
  const weekly = makeDailyStatusSeries(records, weekStart, today);
  const monthly = makeWeeklyAttendanceSeries(records, monthStart, today);
  const getMax = (rows) => Math.max(1, ...rows.flatMap((row) => Object.values(row.values)));
  return {
    daily,
    dailyMax: getMax(daily),
    weekly,
    weeklyMax: getMax(weekly),
    monthly,
    monthlyMax: getMax(monthly),
  };
}

function getDisciplineCharts(discipline) {
  const records = Array.isArray(discipline.dailyCounts) ? discipline.dailyCounts : [];
  const today = startOfToday();
  const weekStart = addDays(today, -6);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const counts = new Map(records.map((item) => [dateKey(item.date), {
    positive: Number(item.positive || 0),
    warning: Number(item.warning || 0),
    serious: Number(item.serious || 0),
  }]));
  const daily = [{ label: 'Today', values: counts.get(dateKey(today)) || emptyDisciplineCounts() }];
  const weekly = eachDate(weekStart, today).map((date) => ({ label: dateLabel(date), values: counts.get(dateKey(date)) || emptyDisciplineCounts() }));
  const monthWeeks = new Map();
  counts.forEach((values, dateValue) => {
    const date = parseDate(dateValue);
    if (!date || date < monthStart || date > today) return;
    const week = Math.floor((date.getUTCDate() - 1) / 7) + 1;
    const totals = monthWeeks.get(week) || emptyDisciplineCounts();
    disciplineSeries.forEach(({ key }) => { totals[key] += values[key]; });
    monthWeeks.set(week, totals);
  });
  const month = Array.from({ length: Math.ceil(today.getUTCDate() / 7) }, (_, index) => {
    const week = index + 1;
    return { label: `Week ${week}`, values: monthWeeks.get(week) || emptyDisciplineCounts() };
  });
  const maxOf = (rows) => Math.max(1, ...rows.flatMap((row) => Object.values(row.values)));
  return { daily, dailyMax: maxOf(daily), weekly, weeklyMax: maxOf(weekly), month, monthMax: maxOf(month) };
}

function getAttendanceRecordRows(attendance, period) {
  const records = (Array.isArray(attendance.records) ? attendance.records : []).filter((record) => record.role === 'teacher');
  const today = startOfToday();
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const weekStart = addDays(today, -6);
  return records.filter((record) => {
    const date = parseDate(record.attendanceDate);
    if (!date) return false;
    if (period === 'daily') return sameDate(date, today);
    if (period === 'weekly') return date >= weekStart && date <= today;
    return date >= monthStart && date <= today;
  }).sort((a, b) => dateKey(b.attendanceDate).localeCompare(dateKey(a.attendanceDate)) || String(a.fullName).localeCompare(String(b.fullName)));
}

function makeDailyStatusSeries(records, start, end) {
  const byDate = new Map();
  records.forEach((record) => {
    const key = dateKey(record.attendanceDate);
    const counts = byDate.get(key) || emptyAttendanceCounts();
    const sessions = tallyStatuses([record.morningStatus, record.afternoonStatus]);
    attendanceSeries.forEach(({ key: status }) => { counts[status] += sessions[status]; });
    byDate.set(key, counts);
  });
  return eachDate(start, end).map((date) => ({ label: dateLabel(date), values: byDate.get(dateKey(date)) || emptyAttendanceCounts() }));
}

function makeWeeklyAttendanceSeries(records, start, end) {
  const weeks = new Map();
  records.forEach((record) => {
    const date = parseDate(record.attendanceDate);
    if (!date || date < start || date > end) return;
    const week = Math.floor((date.getUTCDate() - 1) / 7) + 1;
    const counts = weeks.get(week) || emptyAttendanceCounts();
    const sessions = tallyStatuses([record.morningStatus, record.afternoonStatus]);
    attendanceSeries.forEach(({ key }) => { counts[key] += sessions[key]; });
    weeks.set(week, counts);
  });
  return Array.from({ length: Math.ceil(end.getUTCDate() / 7) }, (_, index) => {
    const week = index + 1;
    return { label: `Week ${week}`, values: weeks.get(week) || emptyAttendanceCounts() };
  });
}

function tallyStatuses(statuses) {
  return statuses.reduce((counts, status) => {
    const key = attendanceStatusKey(status);
    if (key) counts[key] += 1;
    return counts;
  }, emptyAttendanceCounts());
}

function attendanceStatusKey(status) {
  if (status === 'present') return 'present';
  if (status === 'excused' || status === 'before_time' || status === 'leave') return 'excused';
  if (status === 'late') return 'late';
  if (status === 'absent' || status === 'inactive') return 'absent';
  return null;
}

function emptyAttendanceCounts() {
  return Object.fromEntries(attendanceSeries.map(({ key }) => [key, 0]));
}

function emptyDisciplineCounts() {
  return Object.fromEntries(disciplineSeries.map(({ key }) => [key, 0]));
}

function getTeacherDailyStatus(record) {
  const morning = attendanceStatusKey(record.morningStatus);
  const afternoon = attendanceStatusKey(record.afternoonStatus);
  if (!morning) return record.afternoonStatus || 'Not recorded';
  if (!afternoon) return record.morningStatus;
  return morning === afternoon ? record.morningStatus : 'Mixed';
}

function getTeacherSubjects(plans, teacherId) {
  const subjects = [...new Set(plans
    .filter((plan) => Number(plan.teacherId) === Number(teacherId) && plan.subjectName)
    .map((plan) => plan.subjectName))];
  return subjects.length ? subjects.join(', ') : '—';
}

function formatDate(value) {
  const date = parseDate(value);
  return date ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—';
}

function formatTime(value) {
  return value ? String(value).slice(0, 5) : '—';
}

function eachDate(start, end) {
  const dates = [];
  for (let date = new Date(start); date <= end; date = addDays(date, 1)) dates.push(date);
  return dates;
}

function startOfToday() {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

function addDays(date, offset) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + offset);
  return next;
}

function parseDate(value) {
  if (!value) return null;
  const date = new Date(`${dateKey(value)}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function dateKey(value) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '').slice(0, 10);
}

function dateLabel(value) {
  return value.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function sameDate(value, date) {
  return dateKey(value) === dateKey(date);
}

function mean(items, getValue) {
  return items.length ? items.reduce((sum, item) => sum + Number(getValue(item) || 0), 0) / items.length : 0;
}