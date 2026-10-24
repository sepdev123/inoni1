import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, CalendarCheck2, CalendarDays, ClipboardCheck, FileCheck2, GraduationCap, RefreshCw, School, ShieldCheck, Users } from 'lucide-react';
import DashboardPage from './DashboardPage';
import api from '../lib/api';

const attendanceSeries = [
  { key: 'present', label: 'Present', color: '#1682e8' },
  { key: 'absent', label: 'Absent', color: '#f04452' },
  { key: 'late', label: 'Late', color: '#f4b323' },
  { key: 'excused', label: 'Excused', color: '#18b875' },
];
const permissionSeries = [
  { key: 'approved', label: 'Approved', color: '#1682e8' },
  { key: 'pending', label: 'Pending', color: '#f4b323' },
  { key: 'rejected', label: 'Rejected', color: '#f04452' },
];
const disciplineSeries = [
  { key: 'positive', label: 'Positive', color: '#18b875' },
  { key: 'warning', label: 'Warning', color: '#f4b323' },
  { key: 'serious', label: 'Serious', color: '#f04452' },
];
const planSeries = [
  { key: 'planScore', label: 'Average plan score (%)', color: '#1682e8' },
  { key: 'testReady', label: 'Tests prepared (%)', color: '#18b875' },
];
const readingSeries = [
  { key: 'started', label: 'Lessons started', color: '#1682e8' },
  { key: 'completed', label: 'Lessons completed', color: '#18b875' },
];
const periods = [['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly']];
const today = new Date();
const currentMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
const previousMonthDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
const previousMonth = `${previousMonthDate.getFullYear()}-${String(previousMonthDate.getMonth() + 1).padStart(2, '0')}`;
const emptyDashboard = {
  summary: {},
  attendance: { records: [], members: [] },
  studentAttendance: { records: [] },
  permissions: [],
  guardVisits: [],
  plans: [],
  discipline: { records: [], dailyCounts: [] },
  audit: { people: [], weekly: [], monthly: [] },
  reading: [],
};
const sources = [
  ['summary', `/dashboard`],
  ['attendance', `/department-attendance?month=${currentMonth}`],
  ['attendancePrevious', `/department-attendance?month=${previousMonth}`],
  ['studentAttendance', `/attendance/monthly?month=${currentMonth}`],
  ['studentAttendancePrevious', `/attendance/monthly?month=${previousMonth}`],
  ['permissions', '/permission-requests'],
  ['guardVisits', '/security-guard/visits'],
  ['plans', '/teacher/plans/dashboard'],
  ['discipline', `/dos/overview/discipline?month=${currentMonth}`],
  ['disciplinePrevious', `/dos/overview/discipline?month=${previousMonth}`],
  ['audit', '/audit'],
  ['reading', `/admin/overview/reading?month=${currentMonth}`],
  ['readingPrevious', `/admin/overview/reading?month=${previousMonth}`],
];

export default function AdminDashboardPage({ t, user, onNavigate }) {
  const [data, setData] = useState(emptyDashboard);
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState([]);
  const [activeView, setActiveView] = useState('overview');
  const [attendancePeriod, setAttendancePeriod] = useState('daily');
  const [studentAttendancePeriod, setStudentAttendancePeriod] = useState('daily');
  const [permissionPeriod, setPermissionPeriod] = useState('daily');
  const [disciplinePeriod, setDisciplinePeriod] = useState('daily');
  const [auditPeriod, setAuditPeriod] = useState('daily');
  const [readingPeriod, setReadingPeriod] = useState('daily');

  const loadDashboard = useCallback(async () => {
    const responses = await Promise.allSettled(sources.map(([, endpoint]) => api.get(endpoint)));
    const next = { ...emptyDashboard };
    const nextErrors = [];
    responses.forEach((response, index) => {
      const [key] = sources[index];
      if (response.status === 'rejected') {
        nextErrors.push(`${key}: ${response.reason.response?.data?.error || response.reason.message || 'Unable to load data.'}`);
        return;
      }
      const result = response.value.data || {};
      if (key === 'summary') next.summary = result;
      else if (key === 'permissions') next.permissions = result.requests || [];
      else if (key === 'guardVisits') next.guardVisits = result.requests || [];
      else if (key === 'plans') next.plans = result.plans || [];
      else if (key === 'audit') next.audit = result;
      else if (key === 'attendancePrevious') next.attendance.records = [...(next.attendance.records || []), ...(result.records || [])];
      else if (key === 'studentAttendancePrevious') next.studentAttendance.records = [...(next.studentAttendance.records || []), ...(result.records || [])];
      else if (key === 'reading') next.reading = result.reading || [];
      else if (key === 'readingPrevious') next.reading = [...(next.reading || []), ...(result.reading || [])];
      else if (key === 'disciplinePrevious') {
        next.discipline.records = [...(next.discipline.records || []), ...(result.records || [])];
        next.discipline.dailyCounts = [...(next.discipline.dailyCounts || []), ...(result.dailyCounts || [])];
      }
      else next[key] = result;
    });
    setData(next);
    setErrors(nextErrors);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const attendance = useMemo(() => getAttendanceCharts(data.attendance), [data.attendance]);
  const studentAttendance = useMemo(() => getStudentAttendanceCharts(data.studentAttendance), [data.studentAttendance]);
  const permissions = useMemo(() => getPermissionCharts(data.permissions), [data.permissions]);
  const discipline = useMemo(() => getDisciplineCharts(data.discipline), [data.discipline]);
  const plans = useMemo(() => getPlanCharts(data.plans), [data.plans]);
  const audit = useMemo(() => getAuditCharts(data.audit), [data.audit]);
  const reading = useMemo(() => getReadingCharts(data.reading), [data.reading]);
  const pendingPermissions = data.permissions.filter((item) => item.status === 'pending').length;
  const pendingGuardRequests = data.guardVisits.filter((item) => item.status === 'pending').length;
  const dateLabel = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const cards = [
    { label: 'System users', value: data.summary.users, note: 'Active accounts', icon: Users, tone: 'blue' },
    { label: 'Total teachers', value: data.summary.teachers, note: 'Active staff', icon: GraduationCap, tone: 'green' },
    { label: 'Total students', value: data.summary.students, note: 'Active students', icon: Users, tone: 'blue' },
    { label: 'Total classes', value: data.summary.classes, note: 'Active classes', icon: School, tone: 'green' },
    { label: 'Pending permissions', value: pendingPermissions, note: 'Waiting approval', icon: FileCheck2, tone: 'yellow' },
    { label: 'Pending security guard', value: pendingGuardRequests, note: 'Visitor requests awaiting review', icon: ShieldCheck, tone: 'yellow' },
  ];

  return <div className="space-y-4 rounded-2xl bg-[#f2f7fc] p-3 sm:p-4">
    <header className="relative overflow-hidden rounded-2xl border border-blue-100 bg-gradient-to-r from-[#eef8ff] via-[#e7f4ff] to-[#f2fbff] px-4 py-4 shadow-sm sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-600 text-white shadow-md shadow-emerald-900/15"><Activity size={24} strokeWidth={2.5} /></span>
          <div className="min-w-0"><p className="text-[10px] font-semibold text-slate-500">{t.app} <span className="px-1 text-slate-300">›</span> Admin Panel</p><h1 className="mt-0.5 font-display text-xl font-extrabold tracking-tight text-[#102e58] sm:text-2xl">Dashboard (Overview)</h1><p className="mt-0.5 text-xs text-slate-600">Welcome back, {user?.name || user?.fullName || 'Admin User'}. Here is the summary of your school activities and performance.</p></div>
        </div>
        <div className="flex flex-wrap items-center gap-2"><span className="inline-flex items-center gap-2 rounded-xl border border-blue-100 bg-white/80 px-3 py-2 text-[11px] font-semibold text-slate-700 shadow-sm"><CalendarDays size={15} className="text-blue-600" />{dateLabel}</span><button type="button" onClick={() => { setLoading(true); void loadDashboard(); }} className="inline-flex items-center gap-2 rounded-xl border border-blue-100 bg-white px-3 py-2 text-[11px] font-bold text-blue-700 shadow-sm hover:bg-blue-50"><RefreshCw size={14} className={loading ? 'animate-spin' : ''} />Refresh</button></div>
      </div>
    </header>

    <nav aria-label="Admin dashboard sections" className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
      {[['overview', 'Overview'], ['quick-access', 'Quick access']].map(([id, label]) => <button key={id} type="button" onClick={() => setActiveView(id)} aria-current={activeView === id ? 'page' : undefined} className={`rounded-lg px-4 py-2 text-xs font-bold transition ${activeView === id ? 'bg-blue-700 text-white shadow-sm' : 'text-slate-600 hover:bg-blue-50 hover:text-blue-800'}`}>{label}</button>)}
    </nav>

    {errors.length > 0 && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"><strong>Some live dashboard data could not be loaded.</strong><ul className="mt-1 list-inside list-disc">{errors.map((error) => <li key={error}>{error}</li>)}</ul></div>}
    {loading && <p role="status" className="text-xs text-slate-500">{t.loading}</p>}

    {activeView === 'quick-access' ? <DashboardPage t={t} user={user} onNavigate={onNavigate} /> : <>
      <section aria-label="Admin overview cards" className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map(({ label, value, note, icon: Icon, tone }) => <SummaryCard key={label} label={label} value={value} note={note} icon={Icon} tone={tone} loading={loading} />)}
      </section>

      <div className="space-y-8">
      <section className="grid gap-7 xl:grid-cols-2">
        <Panel title="Student attendance" icon={CalendarCheck2}>
          <PeriodTabs value={studentAttendancePeriod} onChange={setStudentAttendancePeriod} />
          <GroupedBarChart className="mt-3" rows={studentAttendance[studentAttendancePeriod]} series={attendanceSeries} maxValue={studentAttendance[`${studentAttendancePeriod}Max`]} emptyText="No student attendance records for this period." />
        </Panel>
        <Panel title="Department attendance" icon={CalendarCheck2}>
          <PeriodTabs value={attendancePeriod} onChange={setAttendancePeriod} />
          <GroupedBarChart className="mt-3" rows={attendance[attendancePeriod]} series={attendanceSeries} maxValue={attendance[`${attendancePeriod}Max`]} emptyText="No department attendance records for this period." />
        </Panel>
      </section>

      <section className="grid gap-7 xl:grid-cols-2">
        <Panel title="Student discipline" icon={ShieldCheck}>
          <PeriodTabs value={disciplinePeriod} onChange={setDisciplinePeriod} />
          <GroupedBarChart className="mt-3" rows={discipline[disciplinePeriod]} series={disciplineSeries} maxValue={discipline[`${disciplinePeriod}Max`]} emptyText="No student behavior records for this period." />
        </Panel>
        <Panel title="Permissions overview" icon={FileCheck2}>
          <PeriodTabs value={permissionPeriod} onChange={setPermissionPeriod} />
          <GroupedBarChart className="mt-3" rows={permissions[permissionPeriod]} series={permissionSeries} maxValue={permissions[`${permissionPeriod}Max`]} emptyText="No permission requests for this period." />
        </Panel>
      </section>

      <section className="grid gap-7 xl:grid-cols-2">
        <Panel title="Teachers performance" icon={Activity}>
          <GroupedBarChart className="mt-3" rows={plans.teachers} series={planSeries} maxValue={100} emptyText="Teacher performance scores will appear when plans are submitted." />
        </Panel>
        <Panel title="Teacher plan scores overview" icon={ClipboardCheck}>
          <div className="mb-1 mt-2 text-right text-[10px] font-bold text-blue-700">Average plan score: {plans.average}%</div>
          <GroupedBarChart className="mt-3" rows={plans.components} series={plans.componentSeries} maxValue={10} emptyText="Teacher plan scores will appear when plans are submitted." />
        </Panel>
      </section>

      <section className="grid gap-7 xl:grid-cols-2">
        <Panel title="Recent activities / Audit logs" icon={Activity}>
          <div className="mt-2 flex items-center justify-between gap-3"><PeriodTabs value={auditPeriod} onChange={setAuditPeriod} /><span className="text-[10px] text-slate-500">{data.audit.people?.length || 0} tracked accounts</span></div>
          <GroupedBarChart className="mt-3" rows={audit[auditPeriod]} series={auditSeries} maxValue={audit[`${auditPeriod}Max`]} emptyText="No audit logins for this period." />
        </Panel>
        <Panel title="Student lesson reading" icon={GraduationCap}>
          <PeriodTabs value={readingPeriod} onChange={setReadingPeriod} />
          <GroupedBarChart className="mt-3" rows={reading[readingPeriod]} series={readingSeries} maxValue={reading[`${readingPeriod}Max`]} emptyText="No student lesson reading activity for this period." />
        </Panel>
      </section>
      </div>

      <AuditReport rows={data.audit.recent || []} />
    </>}
  </div>;
}

const auditSeries = [
  { key: 'logins', label: 'Login sessions', color: '#1682e8' },
  { key: 'people', label: 'Unique users', color: '#18b875' },
];
const cardStyles = {
  blue: 'border-blue-600 bg-gradient-to-br from-[#1685ed] to-[#0864cf] text-white shadow-blue-700/15',
  green: 'border-emerald-500 bg-gradient-to-br from-[#17bd78] to-[#07985d] text-white shadow-emerald-700/15',
  yellow: 'border-amber-400 bg-gradient-to-br from-[#ffc83d] to-[#f0aa00] text-amber-950 shadow-amber-700/10',
};
const cardIconStyles = {
  blue: 'bg-white/95 text-blue-700 shadow-sm',
  green: 'bg-white/95 text-emerald-700 shadow-sm',
  yellow: 'bg-white/95 text-amber-700 shadow-sm',
};

function SummaryCard({ label, value, note, icon: Icon, tone, loading }) {
  return <article className={`group relative min-h-[124px] overflow-hidden rounded-2xl border p-3.5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg ${cardStyles[tone]}`}>
    <div className="relative flex items-center justify-between gap-2"><span className="text-[11px] font-bold leading-4">{label}</span><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${cardIconStyles[tone]}`}><Icon size={18} /></span></div>
    <strong className="relative mt-2 block font-display text-2xl font-extrabold">{loading ? '—' : Number(value || 0).toLocaleString()}</strong>
    <div className="relative mt-1 flex items-center justify-between gap-2"><span className="text-[9px] font-semibold opacity-75">{note}</span><span aria-hidden="true" className="flex h-5 items-end gap-0.5 opacity-30"><i className="h-2 w-1 rounded-t bg-current" /><i className="h-3 w-1 rounded-t bg-current" /><i className="h-4 w-1 rounded-t bg-current" /></span></div>
  </article>;
}

function Panel({ title, icon: Icon, children }) {
  return <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4">
    <div className="flex items-center gap-2.5"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-700"><Icon size={16} /></span><div className="min-w-0"><h2 className="font-display text-xs font-extrabold text-[#17345e]">{title}</h2></div></div>
    {children}
  </section>;
}

function AuditReport({ rows }) {
  return <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
      <div><h2 className="font-display text-sm font-extrabold text-[#17345e]">Audit report</h2><p className="mt-0.5 text-[10px] text-slate-500">Recent authentication sessions recorded by the system</p></div>
      <span className="rounded-full bg-blue-50 px-3 py-1 text-[10px] font-bold text-blue-700">{rows.length} recent sessions</span>
    </div>
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse text-left text-[10px]">
        <thead className="bg-slate-50 text-[9px] uppercase tracking-wide text-slate-500"><tr>
          {['User', 'Action', 'Module', 'Details', 'Date / time', 'IP address'].map((label) => <th key={label} className="px-4 py-3 font-bold">{label}</th>)}
        </tr></thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length ? rows.map((row) => <tr key={row.sessionId} className="text-slate-600 hover:bg-slate-50/70">
            <td className="px-4 py-3"><span className="block font-bold text-slate-800">{row.fullName || 'Unknown user'}</span><span className="mt-0.5 block capitalize text-slate-400">{String(row.role || 'user').replaceAll('_', ' ')}</span></td>
            <td className="px-4 py-3 font-semibold text-blue-700">Login</td>
            <td className="px-4 py-3">Authentication</td>
            <td className="px-4 py-3">{row.logoutAt ? 'Session ended' : 'Session active / last seen recorded'}</td>
            <td className="whitespace-nowrap px-4 py-3">{formatDateTime(row.loginAt)}</td>
            <td className="px-4 py-3 text-slate-400">Not recorded</td>
          </tr>) : <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-400">No authentication sessions have been recorded.</td></tr>}
        </tbody>
      </table>
    </div>
  </section>;
}

function PeriodTabs({ value, onChange }) {
  return <div className="mt-3 inline-flex rounded-lg bg-slate-100 p-0.5" role="tablist" aria-label="Chart period">
    {periods.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={value === id} onClick={() => onChange(id)} className={`rounded-md px-2.5 py-1.5 text-[9px] font-bold transition ${value === id ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:bg-white hover:text-blue-700'}`}>{label}</button>)}
  </div>;
}

function GroupedBarChart({ rows, series, maxValue, emptyText, className = '' }) {
  const validRows = Array.isArray(rows) ? rows.filter((row) => series.some((item) => Number.isFinite(Number(row.values?.[item.key])))) : [];
  if (!validRows.length) return <div className={`grid min-h-36 place-items-center text-center text-[10px] text-slate-400 ${className}`}>{emptyText}</div>;
  const width = Math.max(640, validRows.length * 58 + 56);
  const height = 190;
  const padding = { top: 20, right: 12, bottom: 52, left: 36 };
  const chartWidth = width - padding.left - padding.right;
  const chartHeight = height - padding.top - padding.bottom;
  const values = validRows.flatMap((row) => series.map(({ key }) => Number(row.values[key]) || 0));
  const max = Math.max(Number(maxValue) || 0, ...values, 1);
  const slot = chartWidth / validRows.length;
  const barWidth = Math.min(series.length > 2 ? 11 : 17, slot * 0.72 / series.length);
  const labelInterval = Math.max(1, Math.ceil(validRows.length / 9));

  return <div className={`overflow-x-auto ${className}`}>
    <div className="mb-1 flex flex-wrap justify-end gap-x-3 gap-y-1">{series.map((item) => <span key={item.key} className="inline-flex items-center gap-1 text-[9px] text-slate-500"><i className="h-2 w-2 rounded-sm" style={{ backgroundColor: item.color }} />{item.label}</span>)}</div>
    <svg viewBox={`0 0 ${width} ${height}`} className="h-48 w-full" style={{ minWidth: `${width}px` }} role="img" aria-label="Grouped data chart">
      {[0, 1, 2, 3, 4].map((step) => {
        const y = padding.top + chartHeight * step / 4;
        return <g key={step}><line x1={padding.left} y1={y} x2={width - padding.right} y2={y} stroke={step === 4 ? '#cbd5e1' : '#e6ebf0'} /><text x={padding.left - 6} y={y + 3} textAnchor="end" fill="#8391a2" fontSize="8">{Math.round(max * (1 - step / 4))}</text></g>;
      })}
      {validRows.map((row, index) => {
        const groupStart = padding.left + slot * index + (slot - barWidth * series.length) / 2;
        const showLabel = index % labelInterval === 0 || index === validRows.length - 1;
        return <g key={`${row.label}-${index}`}>
          {series.map((item, seriesIndex) => {
            const value = Math.max(0, Number(row.values[item.key]) || 0);
            const barHeight = value / max * chartHeight;
            const x = groupStart + barWidth * seriesIndex;
            const y = padding.top + chartHeight - barHeight;
            return <g key={item.key}><rect x={x} y={y} width={Math.max(2, barWidth - 2)} height={Math.max(value ? 1 : 0, barHeight)} rx="2" fill={item.color}><title>{`${row.label} · ${item.label}: ${value}`}</title></rect>{value > 0 && validRows.length <= 8 && <text x={x + barWidth / 2} y={Math.max(12, y - 4)} textAnchor="middle" fill="#475569" fontSize="7" fontWeight="600">{value}</text>}</g>;
          })}
          {showLabel && <text x={padding.left + slot * index + slot / 2} y={height - 24} textAnchor="end" transform={`rotate(-28 ${padding.left + slot * index + slot / 2} ${height - 24})`} fill="#64748b" fontSize="8">{String(row.label).length > 13 ? `${String(row.label).slice(0, 12)}…` : row.label}</text>}
        </g>;
      })}
    </svg>
  </div>;
}

function getAttendanceCharts(attendance) {
  const records = (Array.isArray(attendance.records) ? attendance.records : []).filter((row) => row.role === 'teacher');
  const today = startOfToday();
  const weekStart = addDays(today, -6);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const todayRecords = records.filter((row) => sameDate(row.attendanceDate, today));
  const byStatus = (items, field) => items.reduce((counts, row) => {
    const status = normalizeAttendance(row[field]);
    if (status) counts[status] += 1;
    return counts;
  }, emptyCounts(attendanceSeries));
  const daily = [
    { label: 'Morning', values: byStatus(todayRecords, 'morningStatus') },
    { label: 'Afternoon', values: byStatus(todayRecords, 'afternoonStatus') },
  ];
  const byDate = new Map();
  records.forEach((row) => {
    const key = dateKey(row.attendanceDate);
    const counts = byDate.get(key) || emptyCounts(attendanceSeries);
    [row.morningStatus, row.afternoonStatus].forEach((statusValue) => {
      const status = normalizeAttendance(statusValue);
      if (status) counts[status] += 1;
    });
    byDate.set(key, counts);
  });
  const weekly = eachDate(weekStart, today).map((date) => ({ label: dateLabel(date), values: byDate.get(dateKey(date)) || emptyCounts(attendanceSeries) }));
  const monthly = aggregateByWeek(byDate, monthStart, today, attendanceSeries);
  const maxOf = (rows) => Math.max(1, ...rows.flatMap((row) => Object.values(row.values)));
  return { daily, dailyMax: maxOf(daily), weekly, weeklyMax: maxOf(weekly), monthly, monthlyMax: maxOf(monthly) };
}

function getStudentAttendanceCharts(attendance) {
  const records = Array.isArray(attendance?.records) ? attendance.records : [];
  const today = startOfToday();
  const weekStart = addDays(today, -6);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const byDate = new Map();
  records.forEach((row) => {
    const status = normalizeAttendance(row.status);
    if (!status) return;
    const key = dateKey(row.date);
    const counts = byDate.get(key) || emptyCounts(attendanceSeries);
    counts[status] += 1;
    byDate.set(key, counts);
  });
  const daily = [{ label: 'Today', values: byDate.get(dateKey(today)) || emptyCounts(attendanceSeries) }];
  const weekly = eachDate(weekStart, today).map((date) => ({ label: dateLabel(date), values: byDate.get(dateKey(date)) || emptyCounts(attendanceSeries) }));
  const monthly = aggregateByWeek(byDate, monthStart, today, attendanceSeries);
  const maxOf = (rows) => Math.max(1, ...rows.flatMap((row) => Object.values(row.values)));
  return { daily, dailyMax: maxOf(daily), weekly, weeklyMax: maxOf(weekly), monthly, monthlyMax: maxOf(monthly) };
}

function getPermissionCharts(records) {
  const rows = Array.isArray(records) ? records : [];
  const today = startOfToday();
  const weekStart = addDays(today, -6);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const counts = new Map();
  rows.forEach((record) => {
    const key = dateKey(record.createdAt);
    const status = record.status;
    if (!permissionSeries.some((item) => item.key === status)) return;
    const values = counts.get(key) || emptyCounts(permissionSeries);
    values[status] += 1;
    counts.set(key, values);
  });
  const daily = [{
    label: 'Today',
    values: rows.filter((item) => sameDate(item.createdAt, today)).reduce((value, item) => {
      if (permissionSeries.some((series) => series.key === item.status)) value[item.status] += 1;
      return value;
    }, emptyCounts(permissionSeries)),
  }];
  const weekly = eachDate(weekStart, today).map((date) => ({ label: dateLabel(date), values: counts.get(dateKey(date)) || emptyCounts(permissionSeries) }));
  const monthly = aggregateByWeek(counts, monthStart, today, permissionSeries);
  const maxOf = (items) => Math.max(1, ...items.flatMap((row) => Object.values(row.values)));
  return { daily, dailyMax: maxOf(daily), weekly, weeklyMax: maxOf(weekly), monthly, monthlyMax: maxOf(monthly) };
}

function getDisciplineCharts(discipline) {
  const records = Array.isArray(discipline.dailyCounts) ? discipline.dailyCounts : [];
  const today = startOfToday();
  const weekStart = addDays(today, -6);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const counts = new Map();
  records.forEach((record) => {
    counts.set(dateKey(record.date), {
      positive: Number(record.positive || 0),
      warning: Number(record.warning || 0),
      serious: Number(record.serious || 0),
    });
  });
  const daily = [{ label: 'Today', values: counts.get(dateKey(today)) || emptyCounts(disciplineSeries) }];
  const weekly = eachDate(weekStart, today).map((date) => ({ label: dateLabel(date), values: counts.get(dateKey(date)) || emptyCounts(disciplineSeries) }));
  const monthly = aggregateByWeek(counts, monthStart, today, disciplineSeries);
  const maxOf = (items) => Math.max(1, ...items.flatMap((row) => Object.values(row.values)));
  return { daily, dailyMax: maxOf(daily), weekly, weeklyMax: maxOf(weekly), monthly, monthlyMax: maxOf(monthly) };
}

function getPlanCharts(plans) {
  const rows = Array.isArray(plans) ? plans.filter((plan) => plan.planId) : [];
  const score = (plan) => {
    const units = Number(plan.unitCount || 0);
    const subtopics = Number(plan.subtopicCount || 0);
    const tests = Number(plan.testCount || 0);
    const components = [
      units ? Number(plan.completedUnits || 0) / units * 10 : 0,
      subtopics ? Number(plan.subtopicScoreTotal || 0) / subtopics : 0,
      tests ? Number(plan.preparedTests || 0) / tests * 10 : 0,
      subtopics ? Number(plan.onTimeSubtopics || 0) / subtopics * 10 : 0,
    ];
    return Math.round(components.reduce((total, value) => total + value, 0) / 40 * 100);
  };
  const componentSeries = [
    { label: 'Units', getValue: (plan) => Number(plan.unitCount) ? Number(plan.completedUnits || 0) / Number(plan.unitCount) * 10 : 0 },
    { label: 'Subtopics', getValue: (plan) => Number(plan.subtopicCount) ? Number(plan.subtopicScoreTotal || 0) / Number(plan.subtopicCount) : 0 },
    { label: 'Tests', getValue: (plan) => Number(plan.testCount) ? Number(plan.preparedTests || 0) / Number(plan.testCount) * 10 : 0 },
  ];
  const components = componentSeries.map(({ label, getValue }) => ({
    label,
    values: { score: rows.length ? rows.reduce((total, plan) => total + getValue(plan), 0) / rows.length : 0 },
  }));
  const teachers = new Map();
  rows.forEach((plan) => {
    const key = String(plan.teacherId);
    const current = teachers.get(key) || { label: plan.teacherName || 'Teacher', planTotal: 0, testReadyTotal: 0, count: 0, testCount: 0 };
    current.planTotal += score(plan);
    current.count += 1;
    if (Number(plan.testCount)) {
      current.testReadyTotal += Number(plan.preparedTests || 0) / Number(plan.testCount) * 100;
      current.testCount += 1;
    }
    teachers.set(key, current);
  });
  const performance = [...teachers.values()].map((teacher) => ({
    label: teacher.label,
    values: {
      planScore: Math.round(teacher.planTotal / teacher.count),
      testReady: teacher.testCount ? Math.round(teacher.testReadyTotal / teacher.testCount) : 0,
    },
  })).sort((left, right) => right.values.planScore - left.values.planScore).slice(0, 8);
  const average = rows.length ? Math.round(rows.reduce((total, plan) => total + score(plan), 0) / rows.length) : 0;
  return { average, components, componentSeries, teachers: performance };
}

function getAuditCharts(audit) {
  const weeklyCounts = new Map((Array.isArray(audit.weekly) ? audit.weekly : []).map((row) => [dateKey(row.day), { logins: Number(row.logins || 0), people: Number(row.people || 0) }]));
  const monthlyCounts = new Map((Array.isArray(audit.monthly) ? audit.monthly : []).map((row) => [dateKey(row.day), { logins: Number(row.logins || 0), people: Number(row.people || 0) }]));
  const today = startOfToday();
  const weekStart = addDays(today, -6);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const daily = [{ label: 'Today', values: weeklyCounts.get(dateKey(today)) || { logins: 0, people: 0 } }];
  const weekly = eachDate(weekStart, today).map((date) => ({ label: dateLabel(date), values: weeklyCounts.get(dateKey(date)) || { logins: 0, people: 0 } }));
  const monthly = aggregateByWeek(monthlyCounts, monthStart, today, auditSeries);
  const maxOf = (items) => Math.max(1, ...items.flatMap((row) => Object.values(row.values)));
  return { daily, dailyMax: maxOf(daily), weekly, weeklyMax: maxOf(weekly), monthly, monthlyMax: maxOf(monthly) };
}

function getReadingCharts(records) {
  const byDate = new Map();
  (Array.isArray(records) ? records : []).forEach((record) => {
    const key = dateKey(record.date);
    const values = byDate.get(key) || emptyCounts(readingSeries);
    if (Object.hasOwn(values, record.status)) values[record.status] += Number(record.total || 0);
    byDate.set(key, values);
  });
  const today = startOfToday();
  const weekStart = addDays(today, -6);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const daily = [{ label: 'Today', values: byDate.get(dateKey(today)) || emptyCounts(readingSeries) }];
  const weekly = eachDate(weekStart, today).map((date) => ({ label: dateLabel(date), values: byDate.get(dateKey(date)) || emptyCounts(readingSeries) }));
  const monthly = aggregateByWeek(byDate, monthStart, today, readingSeries);
  const maxOf = (rows) => Math.max(1, ...rows.flatMap((row) => Object.values(row.values)));
  return { daily, dailyMax: maxOf(daily), weekly, weeklyMax: maxOf(weekly), monthly, monthlyMax: maxOf(monthly) };
}

function aggregateByWeek(records, start, end, series) {
  const weeks = new Map();
  records.forEach((values, dateValue) => {
    const date = parseDate(dateValue);
    if (!date || date < start || date > end) return;
    const week = Math.floor((date.getUTCDate() - 1) / 7) + 1;
    const totals = weeks.get(week) || emptyCounts(series);
    series.forEach(({ key }) => { totals[key] += Number(values[key] || 0); });
    weeks.set(week, totals);
  });
  return Array.from({ length: Math.ceil(end.getUTCDate() / 7) }, (_, index) => {
    const week = index + 1;
    return { label: `Week ${week}`, values: weeks.get(week) || emptyCounts(series) };
  });
}

function emptyCounts(series) {
  return Object.fromEntries(series.map(({ key }) => [key, 0]));
}

function normalizeAttendance(status) {
  if (status === 'present' || status === 'on_time') return 'present';
  if (status === 'excused' || status === 'leave' || status === 'before_time') return 'excused';
  if (status === 'late') return 'late';
  if (status === 'absent' || status === 'inactive' || status === 'outside_location') return 'absent';
  return null;
}

function eachDate(start, end) {
  const result = [];
  for (let date = new Date(start); date <= end; date = addDays(date, 1)) result.push(date);
  return result;
}

function startOfToday() {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

function addDays(date, offset) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + offset);
  return result;
}

function dateKey(value) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '').slice(0, 10);
}

function parseDate(value) {
  if (!value) return null;
  const result = new Date(`${dateKey(value)}T00:00:00Z`);
  return Number.isNaN(result.getTime()) ? null : result;
}

function dateLabel(date) {
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

function sameDate(value, date) {
  return dateKey(value) === dateKey(date);
}
