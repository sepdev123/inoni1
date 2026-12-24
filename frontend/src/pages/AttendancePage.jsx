import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CalendarDays, Check, CheckCircle2, Clock3, Download, Search, UserCheck, UserX, Users } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import api from '../lib/api';
import AttendanceStartPage from './attendance/AttendanceStartPage';
import AttendanceSetupPage from './attendance/AttendanceSetupPage';
import AttendanceRosterPage from './attendance/AttendanceRosterPage';
import AttendanceReportPage from './attendance/AttendanceReportPage';

const steps = ['Open Attendance', 'Choose class and date', 'Student list', 'Attendance report'];

export default function AttendancePage({ user, t, activePage = 'attendance', onBack }) {
    const canMark = ['school_admin', 'school_director', 'dos', 'teacher', 'director_of_discipline'].includes(user?.role);
    const view = activePage === 'attendance' ? 'attendance-overview' : activePage;
    const headings = {
        'attendance-overview': ['Attendance overview', 'Track attendance and monitor student progress.'],
        'attendance-score': ['Score by student', 'Review attendance scores for each student.'],
        'attendance-report-day': ['Attendance report by day', 'Review daily attendance records for this month.'],
        'attendance-report-month': ['Attendance report by month', 'Review attendance activity across the selected month.'],
    };

    if (view === 'attendance-take') {
        return canMark
            ? <div className="attendance-page space-y-6 p-4 sm:p-8"><MarkAttendance t={t} onBack={onBack} /></div>
            : <div role="alert" className="m-4 rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">You do not have permission to take attendance.</div>;
    }

    const [title, description] = headings[view] || headings['attendance-overview'];
    return <div className="attendance-page space-y-6 p-4 sm:p-8">
        {!canMark && <button onClick={onBack} className="flex items-center gap-2 text-sm font-bold text-cyan-700 transition hover:text-cyan-900"><ArrowLeft size={17} />{t.overview}</button>}
        <header className="inoni-page-heading relative overflow-hidden rounded-3xl p-4 text-white shadow-xl sm:px-7 sm:py-5">
            <div className="pointer-events-none absolute -right-12 -top-20 h-64 w-64 rounded-full bg-cyan-400/10 blur-3xl" />
            <div className="relative flex flex-col items-center gap-5 text-center sm:flex-row sm:justify-between sm:text-left">
                <div><p className="inoni-page-heading-eyebrow">Attendance</p><h1 className="inoni-page-heading-title font-display">{title}</h1><p className="inoni-page-heading-description max-w-2xl">{description}</p></div>
                <span className="inoni-page-heading-icon grid h-16 w-16 shrink-0 place-items-center rounded-2xl"><CalendarDays size={34} /></span>
            </div>
        </header>
        <AttendanceMonthlyReport user={user} view={view} />
    </div>;
}

function AttendanceMonthlyReport({ user, view }) {
    const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
    const [students, setStudents] = useState([]);
    const [records, setRecords] = useState([]);
    const [selectedStudent, setSelectedStudent] = useState('');
    const [selectedClass, setSelectedClass] = useState('');
    const [search, setSearch] = useState('');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        let active = true;
        api.get(`/attendance/monthly?month=${month}`).then(({ data }) => {
            if (!active) return;
            setStudents(data.students || []);
            setRecords(data.records || []);
            setSelectedStudent((current) => current && data.students?.some((student) => String(student.id) === current) ? current : '');
        }).catch((requestError) => {
            if (active) setError(requestError.response?.data?.error || 'Unable to load monthly attendance.');
        }).finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [month]);

    const currentStudents = useMemo(() => selectedStudent ? students.filter((student) => String(student.id) === selectedStudent) : students, [students, selectedStudent]);
    const currentIds = useMemo(() => new Set(currentStudents.map((student) => Number(student.id))), [currentStudents]);
    const currentRecords = useMemo(() => records.filter((record) => currentIds.has(Number(record.studentId))), [records, currentIds]);
    const counts = useMemo(() => currentRecords.reduce((result, record) => {
        if (Object.hasOwn(result, record.status)) result[record.status] += 1;
        result.deducted += Number(record.scoreDeduction || 0);
        return result;
    }, { present: 0, late: 0, absent: 0, excused: 0, deducted: 0 }), [currentRecords]);
    const classOptions = useMemo(() => [...new Set(currentStudents.map((student) => student.className || 'Unassigned'))].sort((a, b) => a.localeCompare(b)), [currentStudents]);
    const activeClass = classOptions.includes(selectedClass) ? selectedClass : '';
    const reportRecords = useMemo(() => {
        if (!activeClass) return currentRecords;
        const classByStudent = new Map(students.map((student) => [Number(student.id), student.className || 'Unassigned']));
        return currentRecords.filter((record) => classByStudent.get(Number(record.studentId)) === activeClass);
    }, [activeClass, currentRecords, students]);
    const reportCounts = useMemo(() => reportRecords.reduce((result, record) => {
        if (Object.hasOwn(result, record.status)) result[record.status] += 1;
        return result;
    }, { present: 0, late: 0, absent: 0, excused: 0 }), [reportRecords]);
    const daily = useMemo(() => {
        const grouped = new Map();
        reportRecords.forEach((record) => {
            const date = String(record.date).slice(0, 10);
            const day = Number(date.slice(-2));
            const result = grouped.get(day) || { day, present: 0, late: 0, absent: 0, excused: 0 };
            if (Object.hasOwn(result, record.status)) result[record.status] += 1;
            grouped.set(day, result);
        });
        return [...grouped.values()].sort((a, b) => a.day - b.day);
    }, [reportRecords]);
    const weekly = useMemo(() => {
        const grouped = new Map();
        daily.forEach((item) => {
            const week = Math.floor((item.day - 1) / 7) + 1;
            const result = grouped.get(week) || { weekNumber: week, week: `Week ${week}`, present: 0, late: 0, absent: 0, excused: 0 };
            result.present += item.present;
            result.late += item.late;
            result.absent += item.absent;
            result.excused += item.excused;
            grouped.set(week, result);
        });
        return [...grouped.values()].sort((a, b) => a.weekNumber - b.weekNumber);
    }, [daily]);
    const visibleStudents = useMemo(() => currentStudents.filter((student) =>
        (!activeClass || (student.className || 'Unassigned') === activeClass)
        && `${student.fullName} ${student.admissionNumber} ${student.className}`.toLowerCase().includes(search.toLowerCase()),
    ), [currentStudents, search, activeClass]);
    const statusChartData = [
        { name: 'Present', value: counts.present, color: '#10b981' },
        { name: 'Late', value: counts.late, color: '#f59e0b' },
        { name: 'Absent', value: counts.absent, color: '#f43f5e' },
        { name: 'Excused', value: counts.excused, color: '#94a3b8' },
    ].filter((item) => item.value > 0);
    const reportStatusChartData = [
        { name: 'Present', value: reportCounts.present, color: '#10b981' },
        { name: 'Late', value: reportCounts.late, color: '#f59e0b' },
        { name: 'Absent', value: reportCounts.absent, color: '#f43f5e' },
        { name: 'Excused', value: reportCounts.excused, color: '#94a3b8' },
    ].filter((item) => item.value > 0);
    const reportTotalRecords = reportStatusChartData.reduce((total, item) => total + item.value, 0);
    const classChartData = useMemo(() => {
        const classByStudent = new Map(students.map((student) => [Number(student.id), student.className || 'Unassigned']));
        const grouped = new Map();
        currentRecords.forEach((record) => {
            const className = classByStudent.get(Number(record.studentId)) || 'Unassigned';
            const result = grouped.get(className) || { className, present: 0, late: 0, absent: 0, excused: 0, deducted: 0 };
            if (Object.hasOwn(result, record.status)) result[record.status] += 1;
            result.deducted += Number(record.scoreDeduction || 0);
            grouped.set(className, result);
        });
        return [...grouped.values()].sort((a, b) => a.className.localeCompare(b.className));
    }, [students, currentRecords]);
    const scoreChartData = useMemo(() => activeClass
        ? classChartData.filter((item) => item.className === activeClass)
        : classChartData, [classChartData, activeClass]);
    const scoreRows = useMemo(() => {
        const studentStats = new Map();
        currentRecords.forEach((record) => {
            const id = Number(record.studentId);
            const result = studentStats.get(id) || { late: 0, absent: 0, deducted: 0 };
            if (record.status === 'late') result.late += 1;
            if (record.status === 'absent') result.absent += 1;
            result.deducted += Number(record.scoreDeduction || 0);
            studentStats.set(id, result);
        });
        return visibleStudents.map((student) => ({
            student,
            ...(studentStats.get(Number(student.id)) || { late: 0, absent: 0, deducted: 0 }),
        }));
    }, [currentRecords, visibleStudents]);
    const totalRecords = statusChartData.reduce((total, item) => total + item.value, 0);
    const monthLabel = new Date(`${month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const roleLabel = user?.role === 'parent' ? 'Children' : user?.role === 'student' ? 'My attendance' : 'Student attendance';
    const sectionTitle = view === 'attendance-overview' ? 'Attendance summary'
        : view === 'attendance-score' ? 'Student attendance scores'
            : view === 'attendance-report-day' ? 'Daily attendance report'
                : 'Monthly attendance report';

    return <section className="space-y-6 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 rounded-2xl bg-cyan-50/70 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-800">Attendance</p><h2 className="mt-1 font-display text-2xl font-bold text-[#17333d]">{sectionTitle}</h2><p className="mt-1 text-sm text-slate-600">{monthLabel} · {roleLabel}</p></div>
            <div className="flex flex-col gap-3 sm:flex-row">
                {(user?.role === 'parent' || ['school_admin', 'school_director', 'dos', 'doc', 'teacher', 'director_of_discipline'].includes(user?.role)) && <label className="grid gap-1 text-xs font-bold text-slate-600">Student<select aria-label="Filter by student" value={selectedStudent} onChange={(event) => setSelectedStudent(event.target.value)} className="min-w-52 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10"><option value="">{user?.role === 'parent' ? 'All linked children' : 'All students'}</option>{students.map((student) => <option key={student.id} value={student.id}>{student.fullName} · {student.className}</option>)}</select></label>}
                <label className="grid gap-1 text-xs font-bold text-slate-600">Month<input aria-label="Attendance month" type="month" value={month} onChange={(event) => { setLoading(true); setError(''); setMonth(event.target.value); }} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10" /></label>
            </div>
        </div>
        {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</p>}
        {loading ? <p className="rounded-2xl bg-slate-50 py-12 text-center text-sm text-slate-500">Loading monthly attendance...</p> : <>
            {view === 'attendance-overview' && <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-5">
                <AttendanceMetric label="Present" value={counts.present} tone="blue" icon={UserCheck} />
                <AttendanceMetric label="Late" value={counts.late} tone="orange" icon={Clock3} />
                <AttendanceMetric label="Absent" value={counts.absent} tone="purple" icon={UserX} />
                <AttendanceMetric label="Marks deducted this month" value={counts.deducted} tone="green" icon={CheckCircle2} />
                <AttendanceMetric label={selectedStudent ? 'Marks remaining' : 'Students tracked'} value={selectedStudent ? `${currentStudents[0]?.attendanceScore ?? 100}/100` : students.length} tone="pink" icon={Users} />
            </div>}
            {view === 'attendance-overview' && <div className="grid gap-5 xl:grid-cols-[0.85fr_1.15fr]">
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="mb-3"><h3 className="font-display text-sm font-bold text-slate-800">Attendance status</h3><p className="mt-1 text-xs text-slate-500">Share of recorded statuses · {monthLabel}</p></div>
                    {statusChartData.length ? <div className="relative h-72">
                        <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                                <Pie data={statusChartData} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="82%" paddingAngle={3} stroke="none">
                                    {statusChartData.map((item) => <Cell key={item.name} fill={item.color} />)}
                                </Pie>
                                <Tooltip formatter={(value, name) => [`${Number(value).toLocaleString()} records`, name]} />
                                <Legend verticalAlign="bottom" height={34} />
                            </PieChart>
                        </ResponsiveContainer>
                        <div className="pointer-events-none absolute inset-x-0 top-[38%] flex flex-col items-center text-center"><strong className="font-display text-2xl font-extrabold text-slate-800">{totalRecords.toLocaleString()}</strong><span className="text-[10px] text-slate-500">records</span></div>
                    </div> : <p className="grid h-72 place-items-center text-center text-sm text-slate-500">No attendance records for this month.</p>}
                </section>
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="mb-3"><h3 className="font-display text-sm font-bold text-slate-800">Attendance by class</h3><p className="mt-1 text-xs text-slate-500">Present, late, absent and excused records · {monthLabel}</p></div>
                    {classChartData.length ? <div className="max-h-[440px] overflow-y-auto">
                        <ResponsiveContainer width="100%" height={Math.max(280, classChartData.length * 52)}>
                            <BarChart data={classChartData} layout="vertical" margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                                <CartesianGrid stroke="#e2e8f0" horizontal={false} />
                                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10 }} />
                                <YAxis type="category" dataKey="className" width={88} tick={{ fontSize: 10 }} />
                                <Tooltip />
                                <Legend />
                                <Bar dataKey="present" name="Present" fill="#10b981" barSize={10} radius={[0, 4, 4, 0]} />
                                <Bar dataKey="late" name="Late" fill="#f59e0b" barSize={10} radius={[0, 4, 4, 0]} />
                                <Bar dataKey="absent" name="Absent" fill="#f43f5e" barSize={10} radius={[0, 4, 4, 0]} />
                                <Bar dataKey="excused" name="Excused" fill="#94a3b8" barSize={10} radius={[0, 4, 4, 0]} />
                            </BarChart>
                        </ResponsiveContainer>
                    </div> : <p className="grid h-72 place-items-center text-center text-sm text-slate-500">No class attendance records for this month.</p>}
                </section>
            </div>}
            {view === 'attendance-report-month' && <>
                <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <p className="text-sm font-semibold text-slate-600">Monthly report · {activeClass || 'All classes'}</p>
                    <div className="flex flex-wrap items-end gap-2">
                        <label className="grid gap-1 text-xs font-bold text-slate-600">Class<select aria-label="Filter monthly report by class" value={activeClass} onChange={(event) => setSelectedClass(event.target.value)} className="min-w-48 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-cyan-600"><option value="">All classes</option>{classOptions.map((className) => <option key={className} value={className}>{className}</option>)}</select></label>
                        <button type="button" disabled={!weekly.length} onClick={() => downloadAttendanceReportCsv(weekly, month, activeClass, 'month')} aria-label={`Download monthly attendance report for ${activeClass || 'all classes'}`} className="inline-flex items-center gap-2 rounded-xl bg-cyan-700 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-50"><Download size={16} />Download CSV</button>
                    </div>
                </div>
                <div className="grid gap-5 xl:grid-cols-2">
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="mb-3"><h3 className="font-display text-sm font-bold text-slate-800">Monthly attendance status</h3><p className="mt-1 text-xs text-slate-500">Status distribution · {monthLabel}</p></div>
                    {reportStatusChartData.length ? <div className="relative h-72">
                        <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                                <Pie data={reportStatusChartData} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="82%" paddingAngle={3} stroke="none">
                                    {reportStatusChartData.map((item) => <Cell key={item.name} fill={item.color} />)}
                                </Pie>
                                <Tooltip formatter={(value, name) => [`${Number(value).toLocaleString()} records`, name]} />
                                <Legend verticalAlign="bottom" height={34} />
                            </PieChart>
                        </ResponsiveContainer>
                        <div className="pointer-events-none absolute inset-x-0 top-[38%] flex flex-col items-center text-center"><strong className="font-display text-2xl font-extrabold text-slate-800">{reportTotalRecords.toLocaleString()}</strong><span className="text-[10px] text-slate-500">records</span></div>
                    </div> : <p className="grid h-72 place-items-center text-center text-sm text-slate-500">No attendance records for this month.</p>}
                </section>
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="mb-3"><h3 className="font-display text-sm font-bold text-slate-800">Weekly attendance totals</h3><p className="mt-1 text-xs text-slate-500">Monthly trend by status · {monthLabel}</p></div>
                    {weekly.length ? <div className="h-72">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={weekly} margin={{ top: 12, right: 12, left: 0, bottom: 8 }}>
                                <CartesianGrid stroke="#e2e8f0" vertical={false} />
                                <XAxis dataKey="week" tick={{ fontSize: 11 }} />
                                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                                <Tooltip />
                                <Legend />
                                <Bar dataKey="present" name="Present" fill="#10b981" radius={[4, 4, 0, 0]} />
                                <Bar dataKey="late" name="Late" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                                <Bar dataKey="absent" name="Absent" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                                <Bar dataKey="excused" name="Excused" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                            </BarChart>
                        </ResponsiveContainer>
                    </div> : <p className="grid h-72 place-items-center text-center text-sm text-slate-500">No weekly attendance records for this month.</p>}
                </section>
                </div>
            </>}
            {view === 'attendance-report-day' && <>
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                        <div><h3 className="font-display text-sm font-bold text-slate-800">Daily attendance by status</h3><p className="mt-1 text-xs text-slate-500">Daily totals for {monthLabel} · {activeClass || 'All classes'}</p></div>
                        <div className="flex flex-wrap items-end gap-2">
                            <label className="grid gap-1 text-xs font-bold text-slate-600">Class<select aria-label="Filter daily report by class" value={activeClass} onChange={(event) => setSelectedClass(event.target.value)} className="min-w-48 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-cyan-600"><option value="">All classes</option>{classOptions.map((className) => <option key={className} value={className}>{className}</option>)}</select></label>
                            <button type="button" disabled={!daily.length} onClick={() => downloadAttendanceReportCsv(daily, month, activeClass, 'day')} aria-label={`Download daily attendance report for ${activeClass || 'all classes'}`} className="inline-flex items-center gap-2 rounded-xl bg-cyan-700 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-50"><Download size={16} />Download CSV</button>
                        </div>
                    </div>
                    {daily.length ? <div className="overflow-x-auto">
                        <div className="h-80" style={{ minWidth: `${Math.max(620, daily.length * 38)}px` }}>
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={daily} margin={{ top: 12, right: 16, left: 0, bottom: 8 }}>
                                    <CartesianGrid stroke="#e2e8f0" vertical={false} />
                                    <XAxis dataKey="day" interval={daily.length > 16 ? 2 : 0} tick={{ fontSize: 10 }} />
                                    <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                                    <Tooltip labelFormatter={(day) => `${month}-${String(day).padStart(2, '0')}`} />
                                    <Legend />
                                    <Bar dataKey="present" name="Present" stackId="attendance" fill="#10b981" />
                                    <Bar dataKey="late" name="Late" stackId="attendance" fill="#f59e0b" />
                                    <Bar dataKey="absent" name="Absent" stackId="attendance" fill="#f43f5e" />
                                    <Bar dataKey="excused" name="Excused" stackId="attendance" fill="#94a3b8" />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </div> : <p className="grid h-72 place-items-center text-center text-sm text-slate-500">No daily attendance records for this month.</p>}
                </section>
                <div className="overflow-hidden rounded-2xl border border-slate-200">
                <div className="border-b border-slate-100 p-4"><h3 className="text-base font-bold text-slate-800">Attendance report by day</h3><p className="mt-1 text-sm text-slate-500">Records already made during {monthLabel}</p></div>
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[700px] text-left text-sm">
                        <thead>
                            <tr><th colSpan="2" className="bg-cyan-700 px-4 py-3 text-center text-xs font-bold uppercase tracking-wider text-white" scope="colgroup">Report date</th><th colSpan="5" className="bg-[#17333d] px-4 py-3 text-center text-xs font-bold uppercase tracking-wider text-white" scope="colgroup">Attendance results</th></tr>
                            <tr className="bg-cyan-50 text-xs uppercase tracking-wide text-slate-600"><th className="px-4 py-3 font-bold">No.</th><th className="px-4 py-3 font-bold">Date</th><th className="px-4 py-3 font-bold">Present</th><th className="px-4 py-3 font-bold">Late</th><th className="px-4 py-3 font-bold">Absent</th><th className="px-4 py-3 font-bold">Excused</th><th className="px-4 py-3 font-bold">Total marked</th></tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {daily.map((item, index) => {
                                const total = item.present + item.late + item.absent + item.excused;
                                const reportDate = `${month}-${String(item.day).padStart(2, '0')}`;
                                return <tr key={item.day} className={`transition hover:bg-cyan-100/60 ${index % 2 === 0 ? 'bg-cyan-50/70' : ''}`}>
                                    <td className="px-4 py-4 font-bold text-cyan-800">{index + 1}</td>
                                    <td className="whitespace-nowrap px-4 py-4 font-semibold text-slate-800">{new Date(`${reportDate}T00:00:00`).toLocaleDateString()}</td>
                                    <td className="px-4 py-4 font-bold text-emerald-700">{item.present}</td>
                                    <td className="px-4 py-4 font-bold text-amber-700">{item.late}</td>
                                    <td className="px-4 py-4 font-bold text-rose-700">{item.absent}</td>
                                    <td className="px-4 py-4 font-bold text-slate-700">{item.excused}</td>
                                    <td className="px-4 py-4 font-bold text-cyan-800">{total}</td>
                                </tr>;
                            })}
                            {!daily.length && <tr><td colSpan="7" className="px-5 py-10 text-center text-sm text-slate-500">No completed attendance reports for this month.</td></tr>}
                        </tbody>
                    </table>
                </div>
                </div></>}
            {view === 'attendance-score' && <>
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                        <div><h3 className="font-display text-base font-bold text-slate-800">Late, absent and deducted by class</h3><p className="mt-1 text-xs text-slate-500">Monthly totals for each class · {monthLabel}</p></div>
                        <label className="grid gap-1 text-xs font-bold text-slate-600">Class<select aria-label="Filter score by class" value={activeClass} onChange={(event) => setSelectedClass(event.target.value)} className="min-w-48 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-cyan-600"><option value="">All classes</option>{classOptions.map((className) => <option key={className} value={className}>{className}</option>)}</select></label>
                    </div>
                    {scoreChartData.length ? <div className="h-[340px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={scoreChartData} margin={{ top: 12, right: 16, left: 0, bottom: 8 }}>
                                <CartesianGrid stroke="#e2e8f0" vertical={false} />
                                <XAxis dataKey="className" tick={{ fontSize: 11 }} />
                                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                                <Tooltip />
                                <Legend />
                                <Bar dataKey="late" name="Late" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                                <Bar dataKey="absent" name="Absent" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                                <Bar dataKey="deducted" name="Deducted" fill="#6366f1" radius={[4, 4, 0, 0]} />
                            </BarChart>
                        </ResponsiveContainer>
                    </div> : <p className="grid h-56 place-items-center text-center text-sm text-slate-500">No class attendance records for this month.</p>}
                </section>
                <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
                        <div><h3 className="text-base font-bold text-slate-800">Score by student</h3><p className="mt-1 text-sm text-slate-500">{visibleStudents.length} students · {activeClass || 'All classes'}</p></div>
                        <div className="flex flex-wrap items-center gap-2">
                            {students.length > 8 && <label className="relative"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17} /><input aria-label="Search students" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find student" className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-4 text-sm outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10 sm:w-64" /></label>}
                            <button type="button" disabled={!scoreRows.length} onClick={() => downloadAttendanceScores(scoreRows, month, activeClass)} aria-label={`Download attendance scores for ${activeClass || 'all classes'}`} className="inline-flex items-center gap-2 rounded-xl bg-cyan-700 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-50"><Download size={16} />Download CSV</button>
                        </div>
                    </div>
                    <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm"><thead><tr><th colSpan="2" className="bg-cyan-700 px-4 py-3 text-center text-xs font-bold uppercase tracking-wider text-white" scope="colgroup">Student details</th><th colSpan="5" className="bg-[#17333d] px-4 py-3 text-center text-xs font-bold uppercase tracking-wider text-white" scope="colgroup">Attendance summary</th></tr><tr className="bg-cyan-50 text-xs uppercase tracking-wide text-slate-600"><th className="px-4 py-3 font-bold">No.</th><th className="px-4 py-3 font-bold">Student</th><th className="px-4 py-3 font-bold">Class</th><th className="px-4 py-3 font-bold">Late</th><th className="px-4 py-3 font-bold">Absent</th><th className="px-4 py-3 font-bold">Deducted</th><th className="px-4 py-3 font-bold">Remaining / 100</th></tr></thead><tbody className="divide-y divide-slate-100">{scoreRows.map(({ student, late, absent, deducted }, index) => { const lowScore = Number(student.attendanceScore ?? 100) < 50; return <tr key={student.id} className={`transition ${lowScore ? 'bg-yellow-100 hover:bg-yellow-200' : `${index % 2 === 0 ? 'bg-cyan-50/70' : ''} hover:bg-cyan-100/60`}`}><td className="whitespace-nowrap px-4 py-4 font-bold text-cyan-800">{index + 1}</td><td className="whitespace-nowrap px-4 py-4 font-semibold text-slate-800">{student.fullName}</td><td className="whitespace-nowrap px-4 py-4 text-slate-700">{student.className || '-'}</td><td className="px-4 py-4 font-bold text-amber-700">{late}</td><td className="px-4 py-4 font-bold text-rose-700">{absent}</td><td className="px-4 py-4 font-medium text-slate-700">{deducted}</td><td className={`whitespace-nowrap px-4 py-4 font-bold ${lowScore ? 'text-yellow-900' : 'text-cyan-800'}`}>{student.attendanceScore}/100</td></tr>; })}{!scoreRows.length && <tr><td colSpan={7} className="p-8 text-center text-sm text-slate-500">No students found.</td></tr>}</tbody></table></div>
                </section>
            </>}
        </>}
    </section>;
}

function downloadAttendanceScores(rows, month, className) {
    const csvCell = (value) => {
        const text = String(value ?? '');
        const safeText = /^[\t\r ]*[=+\-@]/.test(text) ? `'${text}` : text;
        return `"${safeText.replace(/"/g, '""')}"`;
    };
    const data = [
        ['Month', 'Class', 'Student', 'Admission number', 'Late', 'Absent', 'Deducted', 'Score remaining'],
        ...rows.map(({ student, late, absent, deducted }) => [
            month,
            student.className || 'Unassigned',
            student.fullName,
            student.admissionNumber,
            late,
            absent,
            deducted,
            student.attendanceScore,
        ]),
    ];
    const csv = data.map((row) => row.map(csvCell).join(',')).join('\r\n');
    const safeClassName = String(className || 'all-classes').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'class';
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `attendance-scores-${safeClassName}-${month}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
}

function downloadAttendanceReportCsv(rows, month, className, period) {
    const csvCell = (value) => {
        const text = String(value ?? '');
        const safeText = /^[\t\r ]*[=+\-@]/.test(text) ? `'${text}` : text;
        return `"${safeText.replace(/"/g, '""')}"`;
    };
    const headers = period === 'day'
        ? ['Date', 'Class', 'Present', 'Late', 'Absent', 'Excused', 'Total marked']
        : ['Month', 'Class', 'Week', 'Present', 'Late', 'Absent', 'Excused'];
    const dataRows = rows.map((row) => period === 'day'
        ? [`${month}-${String(row.day).padStart(2, '0')}`, className || 'All classes', row.present, row.late, row.absent, row.excused, row.present + row.late + row.absent + row.excused]
        : [month, className || 'All classes', row.week, row.present, row.late, row.absent, row.excused]);
    const csv = [headers, ...dataRows].map((row) => row.map(csvCell).join(',')).join('\r\n');
    const safeClassName = String(className || 'all-classes').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'class';
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `attendance-${period}-${safeClassName}-${month}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
}

function AttendanceMetric({ label, value, tone, icon: Icon }) {
    const colors = {
        blue: { border: 'border-blue-200 from-blue-50/80 to-white', accent: 'bg-blue-500', icon: 'bg-blue-50 text-blue-700 ring-blue-100', label: 'text-slate-600', pill: 'bg-blue-50 text-blue-700' },
        orange: { border: 'border-orange-200 from-orange-50/80 to-white', accent: 'bg-orange-500', icon: 'bg-orange-50 text-orange-700 ring-orange-100', label: 'text-slate-600', pill: 'bg-orange-50 text-orange-700' },
        purple: { border: 'border-violet-200 from-violet-50/80 to-white', accent: 'bg-violet-500', icon: 'bg-violet-50 text-violet-700 ring-violet-100', label: 'text-slate-600', pill: 'bg-violet-50 text-violet-700' },
        green: { border: 'border-emerald-200 from-emerald-50/80 to-white', accent: 'bg-emerald-500', icon: 'bg-emerald-50 text-emerald-700 ring-emerald-100', label: 'text-slate-600', pill: 'bg-emerald-50 text-emerald-700' },
        pink: { border: 'border-rose-200 from-rose-50/80 to-white', accent: 'bg-rose-500', icon: 'bg-rose-50 text-rose-700 ring-rose-100', label: 'text-slate-600', pill: 'bg-rose-50 text-rose-700' },
    };
    const color = colors[tone] || colors.blue;
    return <div className={`group relative min-h-48 overflow-hidden rounded-3xl border bg-gradient-to-br p-5 pt-6 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-lg ${color.border}`}>
        <span className={`absolute inset-x-0 top-0 h-1.5 ${color.accent}`} />
        <div className="flex items-center justify-between gap-3">
            <span className={`grid h-14 w-14 shrink-0 place-items-center rounded-2xl ring-1 ${color.icon}`}><Icon size={25} strokeWidth={2.3} /></span>
            <span className={`rounded-full border border-white/80 px-3 py-2 text-[10px] font-extrabold tracking-[0.12em] shadow-sm ${color.pill}`}>OVERVIEW</span>
        </div>
        <p className="mt-6 text-sm font-semibold text-slate-600">{label}</p>
        <p className="mt-2 font-display text-4xl font-black leading-none text-[#17333d]">{value}</p>
    </div>;
}

function MarkAttendance({ t, onBack }) {
    const [step, setStep] = useState(1); const [classes, setClasses] = useState([]); const [students, setStudents] = useState([]); const [classId, setClassId] = useState(''); const [date, setDate] = useState(new Date().toISOString().slice(0, 10)); const [statuses, setStatuses] = useState({}); const [comments, setComments] = useState({}); const [saving, setSaving] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [noticeTone, setNoticeTone] = useState('success');
    useEffect(() => { api.get('/classes?current=true').then(({ data }) => setClasses(data.classes || [])).catch((e) => setError(e.response?.data?.error || 'Unable to load classes.')); }, []);
    const selectedClass = classes.find((item) => String(item.id) === classId);
    const loadStudents = async () => { if (!classId || !date) return setError('Select a class and date first.'); setError(''); try { const { data } = await api.get('/students'); const next = (data.students || []).filter((student) => student.className === selectedClass?.name && student.status === 'active'); setStudents(next); setStatuses(Object.fromEntries(next.map((student) => [student.id, 'present']))); setComments({}); setStep(3); } catch (e) { setError(e.response?.data?.error || 'Unable to load students.'); } };
    const save = async () => {
        const excusedMissing = students.some((student) => statuses[student.id] === 'excused' && !comments[student.id]?.trim());
        if (excusedMissing) return setError('Add a comment for every excused student.');
        setSaving(true); setError(''); setNotice('');
        try {
            await Promise.all(students.map((student) => api.post('/attendance', { studentId: student.id, status: statuses[student.id], comment: comments[student.id] || '', date })));
        } catch (saveError) {
            setError(saveError.response?.data?.error || 'Unable to save attendance.');
            setSaving(false);
            return;
        }
        setStep(4);
        try {
            const { data } = await api.get('/ai-insights/attendance-risk', { timeout: 10000 });
            setNotice(data.alertsSent
                ? `Attendance saved. AI analysis sent ${data.alertsSent} new in-app support notification(s).`
                : 'Attendance saved and AI attendance analysis completed.');
            setNoticeTone('success');
        } catch (analysisError) {
            setNotice(`Attendance was saved, but AI analysis could not run: ${analysisError.response?.data?.error || 'AI Engine is unavailable.'}`);
            setNoticeTone('warning');
        } finally {
            setSaving(false);
        }
    };
    return <div className="attendance-page space-y-6">
        <button onClick={onBack} className="flex items-center gap-2 text-sm font-bold text-cyan-700 transition hover:text-cyan-900"><ArrowLeft size={17} />{t.overview}</button>
        <header className="inoni-page-heading relative overflow-hidden rounded-3xl p-4 text-white shadow-xl sm:px-7 sm:py-5">
            <div className="pointer-events-none absolute -right-12 -top-20 h-64 w-64 rounded-full bg-cyan-400/10 blur-3xl" />
            <div className="relative flex items-center gap-4"><span className="inoni-page-heading-icon grid h-14 w-14 place-items-center rounded-2xl"><CalendarDays size={30} /></span><div><p className="inoni-page-heading-eyebrow">School attendance system</p><h1 className="inoni-page-heading-title font-display">Take Attendance</h1><p className="inoni-page-heading-description">Follow the steps to record today’s class attendance.</p></div></div>
        </header>
        {error && <Notice tone="error">{error}</Notice>}
        {notice && <Notice tone={noticeTone}><CheckCircle2 size={18} />{notice}</Notice>}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{steps.map((label, index) => <div key={label} className={`rounded-2xl border p-4 transition ${step === index + 1 ? 'border-cyan-400 bg-cyan-50 shadow-sm ring-2 ring-cyan-100' : step > index + 1 ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-white'}`}><div className="flex items-center gap-3"><span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-sm font-bold text-white ${step > index + 1 ? 'bg-emerald-600' : step === index + 1 ? 'bg-cyan-700' : 'bg-slate-400'}`}>{step > index + 1 ? <Check size={18} /> : index + 1}</span><p className="text-sm font-bold text-slate-700">{label}</p></div></div>)}</div>
        {step === 1 && <AttendanceStartPage onNext={() => setStep(2)} />}
        {step === 2 && <AttendanceSetupPage classes={classes} classId={classId} date={date} setClassId={setClassId} setDate={setDate} onBack={() => setStep(1)} onNext={loadStudents} />}
        {step === 3 && <AttendanceRosterPage students={students} statuses={statuses} setStatus={(id, value) => setStatuses((current) => ({ ...current, [id]: value }))} className={selectedClass?.name} date={date} onBack={() => setStep(2)} onNext={() => setStep(4)} />}
        {step === 4 && <AttendanceReportPage students={students} statuses={statuses} comments={comments} setComment={(id, value) => setComments((current) => ({ ...current, [id]: value }))} className={selectedClass?.name} date={date} saving={saving} onBack={() => setStep(3)} onSave={save} />}
    </div>;
}

function Notice({ children, tone = 'success' }) { return <div className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs ${tone === 'error' ? 'border-rose-200 bg-rose-50 text-rose-700' : tone === 'warning' ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{children}</div>; }