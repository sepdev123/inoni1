import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CalendarDays, Check, CheckCircle2, Clock3, Search, UserCheck, UserX, Users } from 'lucide-react';
import api from '../lib/api';
import AttendanceStartPage from './attendance/AttendanceStartPage';
import AttendanceSetupPage from './attendance/AttendanceSetupPage';
import AttendanceRosterPage from './attendance/AttendanceRosterPage';
import AttendanceReportPage from './attendance/AttendanceReportPage';

const steps = ['Open Attendance', 'Choose class and date', 'Student list', 'Attendance report'];

export default function AttendancePage({ user, t, onBack }) {
    const canMark = ['admin', 'dos', 'teacher'].includes(user?.role);
    return <div className="attendance-page space-y-6 p-4 sm:p-8">
        {!canMark && <button onClick={onBack} className="flex items-center gap-2 text-sm font-bold text-cyan-700 transition hover:text-cyan-900"><ArrowLeft size={17} />{t.overview}</button>}
        <header className="relative overflow-hidden rounded-3xl bg-[#17333d] p-6 text-white shadow-xl sm:p-8">
            <div className="pointer-events-none absolute -right-12 -top-20 h-64 w-64 rounded-full bg-cyan-400/10 blur-3xl" />
            <div className="relative flex flex-col items-center gap-5 text-center sm:flex-row sm:justify-between sm:text-left">
                <div><p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-200">Attendance</p><h1 className="mt-3 font-display text-3xl font-bold sm:text-4xl">Attendance overview</h1><p className="mt-3 max-w-2xl text-base leading-7 text-slate-300">Track attendance, review monthly progress, and support every student.</p></div>
                <span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl border border-white/10 bg-white/10 text-teal-200"><CalendarDays size={34} /></span>
            </div>
        </header>
        <AttendanceMonthlyReport user={user} />
        {canMark && <MarkAttendance t={t} onBack={onBack} />}
    </div>;
}

function AttendanceMonthlyReport({ user }) {
    const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
    const [students, setStudents] = useState([]);
    const [records, setRecords] = useState([]);
    const [selectedStudent, setSelectedStudent] = useState('');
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
    const daily = useMemo(() => {
        const grouped = new Map();
        currentRecords.forEach((record) => {
            const date = String(record.date).slice(0, 10);
            const day = Number(date.slice(-2));
            const result = grouped.get(day) || { day, present: 0, late: 0, absent: 0, excused: 0 };
            if (Object.hasOwn(result, record.status)) result[record.status] += 1;
            grouped.set(day, result);
        });
        return [...grouped.values()].sort((a, b) => a.day - b.day);
    }, [currentRecords]);
    const visibleStudents = useMemo(() => students.filter((student) => `${student.fullName} ${student.admissionNumber} ${student.className}`.toLowerCase().includes(search.toLowerCase())), [students, search]);
    const monthLabel = new Date(`${month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const roleLabel = user?.role === 'parent' ? 'Children' : user?.role === 'student' ? 'My attendance' : 'Student attendance';

    return <section className="space-y-6 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 rounded-2xl bg-cyan-50/70 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-800">Monthly report</p><h2 className="mt-1 font-display text-2xl font-bold text-[#17333d]">Attendance and marks</h2><p className="mt-1 text-sm text-slate-600">{monthLabel} · {roleLabel}</p></div>
            <div className="flex flex-col gap-3 sm:flex-row">
                {(user?.role === 'parent' || ['admin', 'dos', 'doc', 'teacher'].includes(user?.role)) && <label className="grid gap-1 text-xs font-bold text-slate-600">Student<select aria-label="Filter by student" value={selectedStudent} onChange={(event) => setSelectedStudent(event.target.value)} className="min-w-52 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10"><option value="">{user?.role === 'parent' ? 'All linked children' : 'All students'}</option>{students.map((student) => <option key={student.id} value={student.id}>{student.fullName} · {student.className}</option>)}</select></label>}
                <label className="grid gap-1 text-xs font-bold text-slate-600">Month<input aria-label="Attendance month" type="month" value={month} onChange={(event) => { setLoading(true); setError(''); setMonth(event.target.value); }} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10" /></label>
            </div>
        </div>
        {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</p>}
        {loading ? <p className="rounded-2xl bg-slate-50 py-12 text-center text-sm text-slate-500">Loading monthly attendance...</p> : <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-5">
                <AttendanceMetric label="Present" value={counts.present} tone="blue" icon={UserCheck} />
                <AttendanceMetric label="Late" value={counts.late} tone="orange" icon={Clock3} />
                <AttendanceMetric label="Absent" value={counts.absent} tone="purple" icon={UserX} />
                <AttendanceMetric label="Marks deducted this month" value={counts.deducted} tone="green" icon={CheckCircle2} />
                <AttendanceMetric label={selectedStudent ? 'Marks remaining' : 'Students tracked'} value={selectedStudent ? `${currentStudents[0]?.attendanceScore ?? 100}/100` : students.length} tone="pink" icon={Users} />
            </div>
            <div className="rounded-2xl border border-slate-200 p-4 sm:p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-base font-bold text-slate-800">Daily attendance</h3><p className="mt-1 text-sm text-slate-500">Attendance activity through {monthLabel}</p></div><div className="flex flex-wrap gap-3 text-xs text-slate-600"><span><i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-emerald-500" />Present</span><span><i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-amber-400" />Late</span><span><i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-rose-500" />Absent</span><span><i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-slate-400" />Excused</span></div></div>
                {daily.length ? <div className="overflow-x-auto rounded-xl border border-slate-100 bg-slate-50 p-3"><div className="grid min-w-[620px] items-end gap-1" style={{ gridTemplateColumns: `repeat(${daily.length}, minmax(14px, 1fr))` }}>{daily.map((item) => { const total = item.present + item.late + item.absent + item.excused; return <div key={item.day} title={`${month}-${String(item.day).padStart(2, '0')}: ${item.present} present, ${item.late} late, ${item.absent} absent, ${item.excused} excused`} className="flex h-36 flex-col justify-end"><div className="flex flex-col justify-end overflow-hidden rounded-t-md" style={{ height: `${Math.max(total ? total * 22 : 0, 3)}%` }}>{item.excused > 0 && <div className="bg-slate-400" style={{ height: `${item.excused / total * 100}%` }} />}{item.absent > 0 && <div className="bg-rose-500" style={{ height: `${item.absent / total * 100}%` }} />}{item.late > 0 && <div className="bg-amber-400" style={{ height: `${item.late / total * 100}%` }} />}{item.present > 0 && <div className="bg-emerald-500" style={{ height: `${item.present / total * 100}%` }} />}</div><span className="mt-1 text-center text-[10px] text-slate-600">{item.day}</span></div>; })}</div></div> : <p className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">No attendance records for this month.</p>}
            </div>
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
            </div>
            <div className="overflow-hidden rounded-2xl border border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4"><div><h3 className="text-base font-bold text-slate-800">Score by student</h3><p className="mt-1 text-sm text-slate-500">{visibleStudents.length} students listed</p></div>{students.length > 8 && <label className="relative"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17} /><input aria-label="Search students" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find student" className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-4 text-sm outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10 sm:w-72" /></label>}</div>
                <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm"><thead><tr><th colSpan="2" className="bg-cyan-700 px-4 py-3 text-center text-xs font-bold uppercase tracking-wider text-white" scope="colgroup">Student details</th><th colSpan="5" className="bg-[#17333d] px-4 py-3 text-center text-xs font-bold uppercase tracking-wider text-white" scope="colgroup">Attendance summary</th></tr><tr className="bg-cyan-50 text-xs uppercase tracking-wide text-slate-600"><th className="px-4 py-3 font-bold">No.</th><th className="px-4 py-3 font-bold">Student</th><th className="px-4 py-3 font-bold">Class</th><th className="px-4 py-3 font-bold">Late</th><th className="px-4 py-3 font-bold">Absent</th><th className="px-4 py-3 font-bold">Deducted</th><th className="px-4 py-3 font-bold">Remaining / 100</th></tr></thead><tbody className="divide-y divide-slate-100">{visibleStudents.map((student, index) => { const childRecords = records.filter((record) => Number(record.studentId) === Number(student.id)); const studentCounts = childRecords.reduce((result, record) => { if (Object.hasOwn(result, record.status)) result[record.status] += 1; result.deducted += Number(record.scoreDeduction || 0); return result; }, { late: 0, absent: 0, deducted: 0 }); return <tr key={student.id} className={`transition hover:bg-cyan-100/60 ${index % 2 === 0 ? 'bg-cyan-50/70' : ''}`}><td className="whitespace-nowrap px-4 py-4 font-bold text-cyan-800">{index + 1}</td><td className="whitespace-nowrap px-4 py-4 font-semibold text-slate-800">{student.fullName}</td><td className="whitespace-nowrap px-4 py-4 text-slate-700">{student.className || '-'}</td><td className="px-4 py-4 font-bold text-amber-700">{studentCounts.late}</td><td className="px-4 py-4 font-bold text-rose-700">{studentCounts.absent}</td><td className="px-4 py-4 font-medium text-slate-700">{studentCounts.deducted}</td><td className="whitespace-nowrap px-4 py-4 font-bold text-cyan-800">{student.attendanceScore}/100</td></tr>; })}{!visibleStudents.length && <tr><td colSpan={7} className="p-8 text-center text-sm text-slate-500">No students found.</td></tr>}</tbody></table></div>
            </div>
        </>}
    </section>;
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
        <header className="relative overflow-hidden rounded-3xl bg-[#17333d] p-6 text-white shadow-xl sm:p-8">
            <div className="pointer-events-none absolute -right-12 -top-20 h-64 w-64 rounded-full bg-cyan-400/10 blur-3xl" />
            <div className="relative flex items-center gap-4"><span className="grid h-14 w-14 place-items-center rounded-2xl bg-white/10 text-teal-200"><CalendarDays size={30} /></span><div><p className="text-xs font-bold uppercase tracking-wider text-teal-200">School attendance system</p><h1 className="mt-2 font-display text-3xl font-bold">Take Attendance</h1><p className="mt-1 text-sm text-slate-300">Follow the steps to record today’s class attendance.</p></div></div>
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