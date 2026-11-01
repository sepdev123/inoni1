import { useEffect, useMemo, useState } from 'react';
import { Activity, BookOpen, CalendarCheck2, CalendarDays, CheckCircle2, ClipboardCheck, FileText, MessageSquare, School, ShieldCheck, Users } from 'lucide-react';
import ActionCard from '../components/ActionCard';
import TeacherAcademicResultsDashboard from '../components/TeacherAcademicResultsDashboard';
import api from '../lib/api';

const emptyData = {
    summary: {},
    attendance: [],
    teacherAttendance: [],
    discipline: [],
    marks: [],
    reading: [],
    plans: [],
    tests: [],
    notices: [],
    timetable: [],
};

const sources = [
    ['overview', '/teacher/overview', 'Teacher overview'],
    ['dashboard', '/teacher/dashboard', 'Teacher workspace'],
    ['plans', '/teacher/plans', 'Teacher plan performance'],
    ['tests', '/teacher/test-review', 'Test records'],
];

const attendanceSeries = [
    { key: 'present', label: 'Present', color: '#2563eb' },
    { key: 'excused', label: 'Excused', color: '#16a34a' },
    { key: 'late', label: 'Late', color: '#eab308' },
    { key: 'absent', label: 'Absent', color: '#dc2626' },
];

const markSeries = [
    { key: 'average', label: 'Average score', color: '#1682e8' },
    { key: 'pass', label: 'Pass rate', color: '#18b875' },
    { key: 'fail', label: 'Fail rate', color: '#f4b323' },
];

const chartColors = ['#2784d5', '#20a477', '#48a8d5', '#39b887', '#5c9fe0', '#68bd8c', '#1875bb', '#138b68'];
const periodTabs = [['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly']];

const quickActions = [
    ['My students', Users, 'View students assigned to your classes.', 'students', 'cyan'],
    ['Take attendance', ClipboardCheck, 'Mark attendance for your assigned students.', 'attendance', 'emerald'],
    ['Our Programs', BookOpen, 'Explore your subjects, lessons and learning programs.', 'our-programs', 'emerald'],
    ['Active assessments', FileText, 'Review your published assessments.', 'academics', 'cyan'],
    ['Teacher plans', BookOpen, 'Create and review your teaching plans.', 'teacher-plan-dashboard', 'emerald'],
    ['My timetable', CalendarDays, 'See your assigned classes and rooms.', 'timetable', 'cyan'],
    ['School notices', MessageSquare, 'Read the latest notices for teachers.', 'notices', 'emerald'],
    ['Submit report', FileText, 'Send an academic update to DOS.', 'reports', 'cyan'],
];

export default function TeacherDashboardPage({ t, onNavigate }) {
    const [data, setData] = useState(emptyData);
    const [loading, setLoading] = useState(true);
    const [errors, setErrors] = useState([]);
    const [activeView, setActiveView] = useState('dashboard');
    const [attendancePeriod, setAttendancePeriod] = useState('weekly');
    const [recordsPeriod, setRecordsPeriod] = useState('monthly');
    const [disciplinePeriod, setDisciplinePeriod] = useState('weekly');
    const [readingPeriod, setReadingPeriod] = useState('weekly');
    const [recordsPage, setRecordsPage] = useState(1);

    useEffect(() => {
        let active = true;
        const load = async () => {
            setLoading(true);
            const responses = await Promise.allSettled(sources.map(([, endpoint]) => api.get(endpoint)));
            if (!active) return;

            const next = { ...emptyData };
            const nextErrors = [];
            responses.forEach((response, index) => {
                const [key, , label] = sources[index];
                if (response.status === 'rejected') {
                    nextErrors.push(`${label}: ${response.reason.response?.data?.error || response.reason.message || 'Unable to load data.'}`);
                    return;
                }
                const result = response.value.data || {};
                if (key === 'overview') {
                    Object.assign(next, result);
                } else if (key === 'dashboard') {
                    next.notices = result.notices || [];
                    next.timetable = result.timetable || [];
                } else if (key === 'plans') {
                    next.plans = result.assignments || [];
                } else if (key === 'tests') {
                    next.tests = result.tests || [];
                }
            });
            setData(next);
            setErrors(nextErrors);
            setLoading(false);
        };
        void load();
        return () => { active = false; };
    }, []);

    const attendanceCharts = useMemo(() => getStudentAttendanceCharts(data.attendance), [data.attendance]);
    const myAttendanceCharts = useMemo(() => getMyAttendanceCharts(data.teacherAttendance), [data.teacherAttendance]);
    const disciplineCharts = useMemo(() => getDailyCountCharts(data.discipline), [data.discipline]);
    const readingCharts = useMemo(() => getReadingCharts(data.reading), [data.reading]);
    const marks = useMemo(() => data.marks.map((item) => ({
        label: item.subject,
        values: {
            average: Number(item.averagePercent || 0),
            pass: Number(item.passRate || 0),
            fail: Number(item.failRate || 0),
        },
    })), [data.marks]);
    const performance = useMemo(() => data.plans
        .filter((item) => item.planId)
        .map((item) => ({
            label: `${item.subjectName} · ${item.className}`,
            value: getPlanScore(item),
            displayValue: `${getPlanScore(item)}%`,
        }))
        .sort((left, right) => right.value - left.value)
        .slice(0, 8), [data.plans]);

    const cards = [
        { title: 'My students', value: data.summary.students, icon: Users, tone: 'blue', detail: 'Students in assigned classes' },
        { title: 'My classes', value: data.summary.classes, icon: School, tone: 'green', detail: 'Assigned classes' },
        { title: 'My subjects', value: data.summary.subjects, icon: BookOpen, tone: 'blue', detail: 'Assigned subjects' },
        { title: 'Pending permissions', value: data.summary.pendingPermissions, icon: ShieldCheck, tone: 'yellow', detail: 'Waiting for approval' },
        { title: 'My tests', value: data.summary.tests, icon: FileText, tone: 'blue', detail: 'Tests created by you' },
        { title: 'Pending tests', value: data.summary.pendingTests, icon: CalendarCheck2, tone: 'yellow', detail: 'Waiting for publication' },
    ];
    const filteredRecords = useMemo(() => filterPeriod(data.teacherAttendance, recordsPeriod), [data.teacherAttendance, recordsPeriod]);
    const recordsPageCount = Math.max(1, Math.ceil(filteredRecords.length / 5));
    const visibleRecords = filteredRecords.slice((recordsPage - 1) * 5, recordsPage * 5);
    const todayLabel = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

    return <div className="space-y-4 rounded-2xl bg-[#f2f7fc] p-3 sm:p-4">
        <header className="relative overflow-hidden rounded-2xl border border-blue-100 bg-gradient-to-r from-[#eef8ff] via-[#e7f4ff] to-[#f2fbff] px-4 py-4 shadow-sm sm:px-5">
            <div className="relative flex flex-wrap items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3">
                    <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-600 text-white shadow-md shadow-emerald-900/15"><Activity size={24} strokeWidth={2.5} /></span>
                    <div className="min-w-0">
                        <p className="text-[10px] font-semibold text-slate-500">{t.app} <span className="px-1 text-slate-300">›</span> Overview</p>
                        <h1 className="mt-0.5 font-display text-xl font-extrabold tracking-tight text-[#102e58] sm:text-2xl">Dashboard (Overview)</h1>
                        <p className="mt-0.5 text-xs text-slate-600">Welcome back! Here is a summary of your students, subjects and activities.</p>
                    </div>
                </div>
                <div className="inline-flex items-center gap-2 rounded-xl border border-blue-100 bg-white/80 px-3 py-2 text-[11px] font-semibold text-slate-700 shadow-sm">
                    <CalendarDays size={15} className="text-blue-600" />{todayLabel}
                </div>
            </div>
        </header>

        <nav aria-label="Teacher overview sections" className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
            {[
                ['dashboard', 'Overview'],
                ['workspace', 'Quick access'],
                ['activity', 'Notices & timetable'],
            ].map(([id, label]) => <button key={id} type="button" onClick={() => setActiveView(id)} aria-current={activeView === id ? 'page' : undefined} className={`rounded-lg px-4 py-2 text-xs font-bold transition ${activeView === id ? 'bg-blue-700 text-white shadow-sm' : 'text-slate-600 hover:bg-blue-50 hover:text-blue-800'}`}>{label}</button>)}
        </nav>

        {errors.length > 0 && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p className="font-bold">Some dashboard information could not be loaded.</p>
            <ul className="mt-2 list-inside list-disc space-y-1 text-xs">{errors.map((error) => <li key={error}>{error}</li>)}</ul>
        </div>}
        {loading && <p role="status" className="text-sm text-slate-500">{t.loading}</p>}

        {activeView === 'workspace' ? <section className="space-y-5">
            <div className="rounded-2xl border border-blue-100 bg-gradient-to-r from-blue-50 via-white to-emerald-50 p-5">
                <h2 className="font-display text-lg font-bold text-slate-800">Teacher quick access</h2>
                <p className="mt-1 text-sm text-slate-500">Your teaching tools and the workspace content previously shown in Overview.</p>
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <WorkspaceStat icon={Users} label="My students" value={data.summary.students} tone="blue" />
                    <WorkspaceStat icon={CalendarCheck2} label="Student attendance today" value={attendanceCharts.todayTotal} tone="green" />
                    <WorkspaceStat icon={FileText} label="Active assessments" value={data.tests.filter((item) => item.isPublished).length} tone="blue" />
                </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {quickActions.map(([title, Icon, description, target, tone]) => <ActionCard key={title} icon={Icon} title={title} description={description} tone={tone} onClick={() => onNavigate(target)} />)}
            </div>
        </section> : activeView === 'activity' ? <section className="grid gap-5 xl:grid-cols-2">
            <LiveList title="School notices" icon={MessageSquare} empty="No teacher notices yet." rows={data.notices} render={(item) => <><p className="text-sm font-semibold text-slate-700">{item.title}</p><p className="mt-1 text-xs leading-5 text-slate-500">{item.body || item.message}</p></>} />
            <LiveList title="My timetable" icon={CalendarDays} empty="No timetable entries yet." rows={data.timetable} render={(item) => <div className="flex items-start justify-between gap-3"><div><p className="text-sm font-semibold text-slate-700">{item.className}</p><p className="mt-1 text-xs text-slate-500">{item.dayOfWeek} · {item.startsAt}–{item.endsAt} · Room {item.room || '—'}</p></div><p className="text-right text-xs font-semibold text-blue-700">{item.subjectName}</p></div>} />
        </section> : <>
            <TeacherAcademicResultsDashboard />
            <section aria-label="Teacher summary cards" className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-6">
                {cards.map(({ title, value, icon: Icon, tone, detail }) => <article key={title} className={`rounded-2xl border p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${cardTone[tone]}`}>
                    <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-bold leading-5">{title}</span>
                        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${cardIconTone[tone]}`}><Icon size={19} /></span>
                    </div>
                    <strong className="mt-2 block font-display text-3xl font-extrabold">{loading ? '—' : Number(value || 0).toLocaleString()}</strong>
                    <div className="mt-1 flex items-center justify-between gap-2"><span className="text-[10px] font-semibold opacity-75">{detail}</span><span className="flex h-5 items-end gap-0.5 opacity-35" aria-hidden="true"><i className="h-2 w-1 rounded-t bg-current" /><i className="h-3 w-1 rounded-t bg-current" /><i className="h-4 w-1 rounded-t bg-current" /></span></div>
                </article>)}
            </section>

            <section className="grid gap-3 xl:grid-cols-2">
                <Panel title="Marks overview (my students)" description="Average score, pass rate and fail rate by subject" icon={Activity}>
                    <ColumnChart className="mt-2" rows={marks} series={markSeries} maxValue={100} emptyText="Marks will appear after your students receive grades." />
                </Panel>
                <Panel title="My teacher performance" description="Plan scores by assigned subject and class" icon={CheckCircle2}>
                    <ColumnChart className="mt-2" rows={performance} maxValue={100} emptyText="Your performance scores will appear after teacher plans are submitted and scored." />
                </Panel>
            </section>

            <section>
                <SectionHeading title="Student attendance" description="Attendance records for students in your assigned classes." />
                <div className="grid gap-3 xl:grid-cols-3">
                    <Panel title="Daily attendance" description="Student attendance status today" icon={CalendarCheck2}><ColumnChart className="mt-2" rows={attendanceCharts.daily} series={attendanceSeries} maxValue={attendanceCharts.dailyMax} emptyText="No student attendance records today." /></Panel>
                    <Panel title="Weekly attendance" description="Daily totals · last 7 days" icon={CalendarCheck2}><ColumnChart className="mt-2" rows={attendanceCharts.weekly} series={attendanceSeries} maxValue={attendanceCharts.weeklyMax} emptyText="No student attendance this week." /></Panel>
                    <Panel title="Monthly attendance" description="Weekly totals · this month" icon={CalendarCheck2}><ColumnChart className="mt-2" rows={attendanceCharts.monthly} series={attendanceSeries} maxValue={attendanceCharts.monthlyMax} emptyText="No student attendance this month." /></Panel>
                </div>
            </section>

            <Panel title="My attendance records" description="Your personal staff attendance for the selected period." icon={CalendarDays}>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <PeriodTabs value={recordsPeriod} onChange={(value) => { setRecordsPeriod(value); setRecordsPage(1); }} />
                    <span className="text-[10px] font-medium text-slate-500">{filteredRecords.length} record{filteredRecords.length === 1 ? '' : 's'}</span>
                </div>
                <div className="mt-3 overflow-x-auto rounded-xl border border-slate-100">
                    <table className="w-full min-w-[540px] text-left text-[11px]">
                        <thead className="bg-slate-50 text-[9px] font-bold uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Morning</th><th className="px-3 py-2">Afternoon</th><th className="px-3 py-2">Daily status</th></tr></thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                            {visibleRecords.map((record) => <tr key={`${dateKey(record.date)}-${record.userId || 'teacher'}`} className="text-slate-700">
                                <td className="whitespace-nowrap px-3 py-2 font-medium">{formatDate(record.date)}</td>
                                <td className="px-3 py-2"><StatusBadge value={record.morningStatus} /></td>
                                <td className="px-3 py-2"><StatusBadge value={record.afternoonStatus} /></td>
                                <td className="px-3 py-2"><StatusBadge value={getDailyAttendanceStatus(record)} /></td>
                            </tr>)}
                            {!visibleRecords.length && <tr><td colSpan="4" className="px-3 py-8 text-center text-xs text-slate-400">{loading ? t.loading : 'No personal attendance records for this period.'}</td></tr>}
                        </tbody>
                    </table>
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                    <span className="text-[10px] text-slate-500">Showing {filteredRecords.length ? (recordsPage - 1) * 5 + 1 : 0}–{Math.min(recordsPage * 5, filteredRecords.length)} of {filteredRecords.length}</span>
                    <div className="flex items-center gap-1">
                        <button type="button" disabled={recordsPage <= 1} onClick={() => setRecordsPage((page) => Math.max(1, page - 1))} className="rounded-md border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-600 disabled:opacity-40">Prev</button>
                        <span className="rounded-md bg-blue-600 px-2.5 py-1 text-[10px] font-bold text-white">{recordsPage} / {recordsPageCount}</span>
                        <button type="button" disabled={recordsPage >= recordsPageCount} onClick={() => setRecordsPage((page) => Math.min(recordsPageCount, page + 1))} className="rounded-md border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-600 disabled:opacity-40">Next</button>
                    </div>
                </div>
            </Panel>

            <section className="grid gap-3 xl:grid-cols-3">
                <Panel title="My attendance chart" description="Your personal attendance by status." icon={CalendarDays}>
                    <PeriodTabs className="mt-3" value={attendancePeriod} onChange={setAttendancePeriod} />
                    <ColumnChart className="mt-2" rows={myAttendanceCharts[attendancePeriod]} series={attendanceSeries} emptyText="No personal attendance records for this period." />
                </Panel>
                <Panel title="Student discipline" description="Discipline records for your students." icon={ShieldCheck}>
                    <PeriodTabs className="mt-3" value={disciplinePeriod} onChange={setDisciplinePeriod} />
                    <ColumnChart className="mt-2" rows={disciplineCharts[disciplinePeriod]} maxValue={disciplineCharts[`${disciplinePeriod}Max`]} palette="yellow" emptyText="No discipline incidents for this period." />
                </Panel>
                <Panel title="Student lesson reading" description="Reading activity in your teaching plans." icon={BookOpen}>
                    <PeriodTabs className="mt-3" value={readingPeriod} onChange={setReadingPeriod} />
                    <ColumnChart className="mt-2" rows={readingCharts[readingPeriod]} series={readingSeries} maxValue={readingCharts[`${readingPeriod}Max`]} emptyText="No student reading activity for this period." />
                </Panel>
            </section>
        </>}
    </div>;
}

const readingSeries = [
    { key: 'started', label: 'Started', color: '#2563eb' },
    { key: 'completed', label: 'Completed', color: '#16a34a' },
];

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
    return <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex items-center gap-2.5">
            {Icon && <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700"><Icon size={18} /></span>}
            <div className="min-w-0"><h3 className="font-display text-sm font-bold text-slate-800">{title}</h3>{description && <p className="mt-0.5 text-[11px] text-slate-500">{description}</p>}</div>
        </div>
        {children}
    </section>;
}

function WorkspaceStat({ icon: Icon, label, value, tone }) {
    const styles = tone === 'green' ? 'border-emerald-100 bg-emerald-50 text-emerald-800' : 'border-blue-100 bg-blue-50 text-blue-800';
    return <article className={`flex items-center gap-3 rounded-xl border px-4 py-3 ${styles}`}>
        <span className="grid h-9 w-9 place-items-center rounded-lg bg-white/80"><Icon size={18} /></span>
        <div><p className="text-[10px] font-semibold opacity-75">{label}</p><strong className="text-lg leading-5">{Number(value || 0).toLocaleString()}</strong></div>
    </article>;
}

function SectionHeading({ title, description }) {
    return <div className="mb-3"><h2 className="font-display text-lg font-bold text-slate-800">{title}</h2><p className="mt-1 text-xs text-slate-500">{description}</p></div>;
}

function PeriodTabs({ value, onChange, className = '' }) {
    return <div className={`inline-flex rounded-lg bg-slate-100 p-0.5 ${className}`} role="tablist" aria-label="Chart period">
        {periodTabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={value === id} onClick={() => onChange(id)} className={`rounded-md px-2.5 py-1.5 text-[9px] font-bold transition ${value === id ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:bg-white hover:text-blue-700'}`}>{label}</button>)}
    </div>;
}

function StatusBadge({ value }) {
    const normalized = normalizeAttendanceStatus(value);
    const styles = {
        present: 'bg-blue-50 text-blue-700',
        excused: 'bg-emerald-50 text-emerald-700',
        late: 'bg-amber-50 text-amber-700',
        absent: 'bg-rose-50 text-rose-700',
    };
    const label = value ? String(value).replaceAll('_', ' ') : 'Not recorded';
    return <span className={`inline-flex min-w-16 justify-center rounded-md px-2 py-1 text-[9px] font-bold capitalize ${styles[normalized] || 'bg-slate-100 text-slate-500'}`}>{label}</span>;
}

function ColumnChart({ rows, maxValue, series = null, palette = 'blue', emptyText, className = '' }) {
    const validRows = Array.isArray(rows) ? rows.filter((row) => (
        series ? series.some((item) => Number.isFinite(Number(row.values?.[item.key]))) : Number.isFinite(Number(row.value))
    )) : [];
    if (!validRows.length) return <div className={`grid min-h-48 place-items-center text-center text-xs text-slate-400 ${className}`}>{emptyText}</div>;

    const width = Math.max(360, validRows.length * 38 + 48);
    const height = 220;
    const padding = { top: 22, right: 14, bottom: 58, left: 38 };
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;
    const values = series ? validRows.flatMap((row) => series.map((item) => Number(row.values?.[item.key]) || 0)) : validRows.map((row) => Number(row.value) || 0);
    const max = Math.max(Number(maxValue) || 0, ...values, 1);
    const slotWidth = chartWidth / validRows.length;
    const barWidth = Math.min(series ? 18 : 38, slotWidth * 0.7 / (series?.length || 1));
    const colors = palette === 'yellow' ? ['#eab308', '#d6a21d', '#f2c94c', '#c99216'] : chartColors;
    const labelEvery = Math.max(1, Math.ceil(validRows.length / 10));

    return <div className={`overflow-x-auto ${className}`}>
        {series && <div className="mb-3 flex flex-wrap justify-end gap-x-4 gap-y-1.5">
            {series.map((item) => <span key={item.key} className="inline-flex items-center gap-1.5 text-[10px] text-slate-500"><span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: item.color }} />{item.label}</span>)}
        </div>}
        <svg viewBox={`0 0 ${width} ${height}`} className="h-44 w-full" style={{ minWidth: `${width}px` }} role="img" aria-label="Vertical bar chart">
            {[0, 1, 2, 3, 4].map((step) => {
                const y = padding.top + chartHeight * step / 4;
                return <g key={step}>
                    <line x1={padding.left} y1={y} x2={width - padding.right} y2={y} stroke={step === 4 ? '#cbd5e1' : '#e6ebf0'} strokeWidth={step === 4 ? '1.2' : '1'} />
                    <text x={padding.left - 8} y={y + 3} textAnchor="end" fill="#8391a2" fontSize="10">{Math.round(max * (1 - step / 4))}</text>
                </g>;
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
                        return <g key={item.key}>
                            <rect x={x} y={y} width={Math.max(2, barWidth - (series ? 2 : 0))} height={Math.max(0, barHeight)} rx="2" fill={item.color} opacity="0.94">
                                <title>{`${label} · ${series ? item.label : row.displayValue ?? value}: ${value}`}</title>
                            </rect>
                            {value > 0 && validRows.length <= 8 && <text x={x + barWidth / 2} y={Math.max(13, y - 6)} textAnchor="middle" fill="#475569" fontSize="9" fontWeight="600">{value}</text>}
                        </g>;
                    })}
                    {showLabel && <text x={padding.left + slotWidth * index + slotWidth / 2} y={height - 35} textAnchor="end" transform={`rotate(-30 ${padding.left + slotWidth * index + slotWidth / 2} ${height - 35})`} fill="#64748b" fontSize="9">{label.length > 16 ? `${label.slice(0, 15)}…` : label}</text>}
                </g>;
            })}
        </svg>
    </div>;
}

function LiveList({ title, icon: Icon, empty, rows, render }) {
    return <Panel title={title} icon={Icon}>
        <div className="mt-4 divide-y divide-slate-100">
            {rows.length ? rows.map((item) => <div key={item.id} className="py-3 first:pt-0">{render(item)}</div>) : <div className="flex items-center gap-2 py-6 text-sm text-slate-400"><CheckCircle2 size={17} />{empty}</div>}
        </div>
    </Panel>;
}

function getPlanScore(plan) {
    const units = Number(plan.unitCount || 0);
    const subtopics = Number(plan.subtopicCount || 0);
    const tests = Number(plan.testCount || 0);
    const score = [
        units ? Number(plan.completedUnits || 0) / units * 10 : 0,
        subtopics ? Number(plan.subtopicScoreTotal || 0) / subtopics : 0,
        tests ? Number(plan.preparedTests || 0) / tests * 10 : 0,
        subtopics ? Number(plan.onTimeSubtopics || 0) / subtopics * 10 : 0,
    ];
    return Math.round(score.reduce((total, value) => total + value, 0) / 40 * 100);
}

function getStudentAttendanceCharts(records) {
    const rows = Array.isArray(records) ? records : [];
    const today = startOfToday();
    const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    const weekStart = addDays(today, -6);
    const dailyRecords = rows.filter((record) => sameDate(record.date, today));
    const weekly = tallyAttendanceByDate(rows, weekStart, today);
    const monthly = tallyAttendanceByWeek(rows, monthStart, today);
    const todayValues = dailyRecords.reduce((counts, record) => {
        const status = normalizeAttendanceStatus(record.status);
        if (status) counts[status] += Number(record.total || 0);
        return counts;
    }, emptyStatusCounts());
    const maxOf = (rows) => Math.max(1, ...rows.flatMap((row) => Object.values(row.values)));
    const daily = [{ label: 'Today', values: todayValues }];
    return {
        daily,
        weekly,
        monthly,
        dailyMax: maxOf(daily),
        weeklyMax: maxOf(weekly),
        monthlyMax: maxOf(monthly),
        todayTotal: Object.values(todayValues).reduce((sum, value) => sum + value, 0),
    };
}

function getMyAttendanceCharts(records) {
    const rows = Array.isArray(records) ? records : [];
    const today = startOfToday();
    const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    const weekStart = addDays(today, -6);
    const countSessions = (record) => tallyStatuses([record.morningStatus, record.afternoonStatus]);
    const daily = rows.filter((record) => sameDate(record.date, today)).reduce((total, record) => addCounts(total, countSessions(record)), emptyStatusCounts());
    return {
        daily: [{ label: 'Today', values: daily }],
        weekly: tallyPersonalAttendanceByDate(rows, weekStart, today),
        monthly: tallyPersonalAttendanceByWeek(rows, monthStart, today, (record) => tallyStatuses([record.morningStatus, record.afternoonStatus])),
    };
}

function getDailyCountCharts(records) {
    const counts = new Map((Array.isArray(records) ? records : []).map((record) => [dateKey(record.date), Number(record.total || 0)]));
    const today = startOfToday();
    const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    const weekStart = addDays(today, -6);
    const dailyValue = counts.get(dateKey(today)) || 0;
    const weekly = makeDailyCountSeries(counts, weekStart, today);
    const monthly = makeWeeklyCountSeries(counts, monthStart, today);
    return {
        daily: [{ label: 'Today', value: dailyValue }],
        weekly,
        monthly,
        dailyMax: Math.max(1, dailyValue),
        weeklyMax: Math.max(1, ...weekly.map((item) => item.value)),
        monthlyMax: Math.max(1, ...monthly.map((item) => item.value)),
    };
}

function getReadingCharts(records) {
    const byDate = new Map();
    (Array.isArray(records) ? records : []).forEach((record) => {
        const key = dateKey(record.date);
        const counts = byDate.get(key) || { started: 0, completed: 0 };
        if (record.status === 'started' || record.status === 'completed') counts[record.status] += Number(record.total || 0);
        byDate.set(key, counts);
    });
    const today = startOfToday();
    const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    const weekStart = addDays(today, -6);
    const dailyCounts = byDate.get(dateKey(today)) || { started: 0, completed: 0 };
    const weekly = makeDailyStatusSeries(byDate, weekStart, today, ['started', 'completed']);
    const monthly = makeWeeklyStatusSeries(byDate, monthStart, today, ['started', 'completed']);
    return {
        daily: [{ label: 'Today', values: dailyCounts }],
        weekly,
        monthly,
        dailyMax: Math.max(1, ...Object.values(dailyCounts)),
        weeklyMax: Math.max(1, ...weekly.flatMap((item) => Object.values(item.values))),
        monthlyMax: Math.max(1, ...monthly.flatMap((item) => Object.values(item.values))),
    };
}

function tallyAttendanceByDate(records, start, end) {
    const byDate = new Map();
    records.forEach((record) => {
        const key = dateKey(record.date);
        const values = byDate.get(key) || emptyStatusCounts();
        const status = normalizeAttendanceStatus(record.status);
        if (status) values[status] += Number(record.total || 0);
        byDate.set(key, values);
    });
    return makeDailyStatusSeries(byDate, start, end, attendanceSeries.map((item) => item.key));
}

function tallyAttendanceByWeek(records, start, end) {
    const byWeek = new Map();
    records.forEach((record) => {
        const date = parseDate(record.date);
        if (!date || date < start || date > end) return;
        const key = Math.floor((date.getUTCDate() - 1) / 7) + 1;
        const values = byWeek.get(key) || emptyStatusCounts();
        const status = normalizeAttendanceStatus(record.status);
        if (status) values[status] += Number(record.total || 0);
        byWeek.set(key, values);
    });
    return Array.from({ length: Math.ceil(end.getUTCDate() / 7) }, (_, index) => {
        const week = index + 1;
        return { label: `Week ${week}`, values: byWeek.get(week) || emptyStatusCounts() };
    });
}

function tallyPersonalAttendanceByDate(records, start, end) {
    const byDate = new Map();
    records.forEach((record) => {
        const key = dateKey(record.date);
        const values = byDate.get(key) || emptyStatusCounts();
        addCounts(values, tallyStatuses([record.morningStatus, record.afternoonStatus]));
        byDate.set(key, values);
    });
    return makeDailyStatusSeries(byDate, start, end, attendanceSeries.map((item) => item.key));
}

function tallyPersonalAttendanceByWeek(records, start, end, getCounts = (record) => tallyStatuses([record.morningStatus, record.afternoonStatus])) {
    const byWeek = new Map();
    records.forEach((record) => {
        const date = parseDate(record.date);
        if (!date || date < start || date > end) return;
        const week = Math.floor((date.getUTCDate() - 1) / 7) + 1;
        const values = byWeek.get(week) || emptyStatusCounts();
        addCounts(values, getCounts(record));
        byWeek.set(week, values);
    });
    return Array.from({ length: Math.ceil(end.getUTCDate() / 7) }, (_, index) => {
        const week = index + 1;
        return { label: `Week ${week}`, values: byWeek.get(week) || emptyStatusCounts() };
    });
}

function tallyStatuses(statuses) {
    return statuses.reduce((counts, status) => {
        const key = normalizeAttendanceStatus(status);
        if (key) counts[key] += 1;
        return counts;
    }, emptyStatusCounts());
}

function normalizeAttendanceStatus(status) {
    if (status === 'present') return 'present';
    if (status === 'excused' || status === 'leave' || status === 'before_time') return 'excused';
    if (status === 'late') return 'late';
    if (status === 'absent' || status === 'inactive') return 'absent';
    return null;
}

function emptyStatusCounts() {
    return Object.fromEntries(attendanceSeries.map(({ key }) => [key, 0]));
}

function addCounts(target, source) {
    Object.keys(target).forEach((key) => { target[key] += Number(source[key] || 0); });
    return target;
}

function makeDailyStatusSeries(counts, start, end, keys) {
    return eachDate(start, end).map((date) => {
        const values = counts.get(dateKey(date)) || {};
        return { label: dateLabel(date), values: Object.fromEntries(keys.map((key) => [key, Number(values[key] || 0)])) };
    });
}

function makeDailyCountSeries(counts, start, end) {
    return eachDate(start, end).map((date) => {
        const label = dateKey(date);
        return { label: dateLabel(date), value: counts.get(label) || 0 };
    });
}

function makeWeeklyCountSeries(counts, start, end) {
    const totals = new Map();
    counts.forEach((value, key) => {
        const date = parseDate(key);
        if (!date || date < start || date > end) return;
        const week = Math.floor((date.getUTCDate() - 1) / 7) + 1;
        totals.set(week, (totals.get(week) || 0) + Number(value || 0));
    });
    return Array.from({ length: Math.ceil(end.getUTCDate() / 7) }, (_, index) => {
        const week = index + 1;
        return { label: `Week ${week}`, value: totals.get(week) || 0 };
    });
}

function makeWeeklyStatusSeries(byDate, start, end, keys) {
    const totals = new Map();
    byDate.forEach((values, key) => {
        const date = parseDate(key);
        if (!date || date < start || date > end) return;
        const week = Math.floor((date.getUTCDate() - 1) / 7) + 1;
        const count = totals.get(week) || Object.fromEntries(keys.map((item) => [item, 0]));
        keys.forEach((item) => { count[item] += Number(values[item] || 0); });
        totals.set(week, count);
    });
    return Array.from({ length: Math.ceil(end.getUTCDate() / 7) }, (_, index) => {
        const week = index + 1;
        return { label: `Week ${week}`, values: totals.get(week) || Object.fromEntries(keys.map((item) => [item, 0])) };
    });
}

function filterPeriod(records, period) {
    const today = startOfToday();
    const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    const weekStart = addDays(today, -6);
    return (Array.isArray(records) ? records : [])
        .filter((record) => {
            const date = parseDate(record.date);
            if (!date) return false;
            if (period === 'daily') return sameDate(date, today);
            if (period === 'weekly') return date >= weekStart && date <= today;
            return date >= monthStart && date <= today;
        })
        .sort((left, right) => dateKey(right.date).localeCompare(dateKey(left.date)));
}

function getDailyAttendanceStatus(record) {
    const morning = normalizeAttendanceStatus(record.morningStatus);
    const afternoon = normalizeAttendanceStatus(record.afternoonStatus);
    if (!morning) return record.afternoonStatus || 'Not recorded';
    if (!afternoon) return record.morningStatus;
    return morning === afternoon ? record.morningStatus : 'Mixed';
}

function formatDate(value) {
    const date = parseDate(value);
    return date ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—';
}

function parseDate(value) {
    if (!value) return null;
    const date = new Date(`${dateKey(value)}T00:00:00Z`);
    return Number.isNaN(date.getTime()) ? null : date;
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

function dateKey(value) {
    if (!value) return '';
    return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

function dateLabel(value) {
    return value.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function sameDate(value, date) {
    return dateKey(value) === dateKey(date);
}
