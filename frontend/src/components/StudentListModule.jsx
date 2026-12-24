import { useMemo, useState } from 'react';
import { ArrowLeft, Mars, Printer, Search, UserRoundCheck, UserRoundX, Users, Venus } from 'lucide-react';
import DataTable from './DataTable';

function escapeHtml(value) {
    return String(value || '').replace(/[&<>"']/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    }[character]));
}

function studentHasGuardianInfo(student) {
    if (typeof student.hasGuardianInfo === 'boolean') return student.hasGuardianInfo;
    return Boolean(String(student.parentPhone || '').trim() || String(student.parentEmail || '').trim());
}

export default function StudentListModule({ rows, loading, error, t, onBack }) {
    const [query, setQuery] = useState('');
    const [className, setClassName] = useState('all');
    const [activeCard, setActiveCard] = useState('');
    const classes = [...new Set(rows.map((student) => student.className).filter(Boolean))].sort();
    const matchingStudents = useMemo(() => rows.filter((student) => (
        (className === 'all' || student.className === className)
        && [student.fullName, student.admissionNumber, student.className, student.parentEmail]
            .some((value) => String(value || '').toLowerCase().includes(query.toLowerCase()))
    )), [rows, className, query]);
    const visible = useMemo(() => matchingStudents.filter((student) => {
        if (activeCard === 'boys') return student.gender === 'male';
        if (activeCard === 'girls') return student.gender === 'female';
        if (activeCard === 'with-guardian') return studentHasGuardianInfo(student);
        if (activeCard === 'without-guardian') return !studentHasGuardianInfo(student);
        return true;
    }), [matchingStudents, activeCard]);
    const cardFilters = [
        { key: 'boys', label: 'Boys', count: matchingStudents.filter((student) => student.gender === 'male').length, icon: Mars, style: 'border-blue-200 bg-blue-50 text-blue-800' },
        { key: 'girls', label: 'Girls', count: matchingStudents.filter((student) => student.gender === 'female').length, icon: Venus, style: 'border-pink-200 bg-pink-50 text-pink-800' },
        { key: 'with-guardian', label: 'With guardian info', count: matchingStudents.filter(studentHasGuardianInfo).length, icon: UserRoundCheck, style: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
        { key: 'without-guardian', label: 'Missing guardian info', count: matchingStudents.filter((student) => !studentHasGuardianInfo(student)).length, icon: UserRoundX, style: 'border-amber-300 bg-amber-50 text-amber-900' },
    ];
    const numberedStudents = visible.map((student, index) => ({ ...student, rowNumber: index + 1 }));

    const printStudents = () => {
        const popup = window.open('', '_blank', 'width=1000,height=700');
        if (!popup) return;
        popup.document.write(`<html><head><title>FKAMS Students</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#17333d}h1{color:#17333d;text-align:center;margin-bottom:6px}p{text-align:center;font-size:14px;color:#526779}table{border-collapse:collapse;width:100%;margin-top:20px}th,td{border:1px solid #cbd5e1;padding:9px;text-align:left;font-size:12px}thead tr:first-child th{background:#0f6a8a;color:#fff;text-align:center;text-transform:uppercase;letter-spacing:.08em;font-size:11px}thead tr:first-child th:last-child{background:#17333d}thead tr:nth-child(2) th{background:#e6f5f8;color:#17333d;text-transform:uppercase;font-size:11px}tbody tr:nth-child(odd){background:#f0fafc}tbody tr:nth-child(even){background:#fff}tbody tr.guardian-missing{background:#fef3c7}th:first-child,td:first-child{text-align:center;width:45px}@media print{*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body><h1>Forever King Academy — Student Directory</h1><p>Class: ${escapeHtml(className === 'all' ? 'All classes' : className)} · ${visible.length} student${visible.length === 1 ? '' : 's'}</p><table><thead><tr><th colspan="5">Student details</th><th colspan="3">Guardian & account</th></tr><tr><th>No.</th><th>Admission number</th><th>Full name</th><th>Class</th><th>Gender</th><th>Guardian email</th><th>Guardian info</th><th>Status</th></tr></thead><tbody>${numberedStudents.map((student) => `<tr class="${studentHasGuardianInfo(student) ? '' : 'guardian-missing'}"><td>${student.rowNumber}</td><td>${escapeHtml(student.admissionNumber)}</td><td>${escapeHtml(student.fullName)}</td><td>${escapeHtml(student.className)}</td><td>${escapeHtml(student.gender)}</td><td>${escapeHtml(student.parentEmail)}</td><td>${studentHasGuardianInfo(student) ? 'Available' : 'Missing'}</td><td>${escapeHtml(student.status)}</td></tr>`).join('')}</tbody></table></body></html>`);
        popup.document.close();
        popup.focus();
        popup.print();
    };

    const columns = [
        { key: 'rowNumber', label: 'No.', render: (student) => <span className="font-bold text-cyan-800">{student.rowNumber}</span> },
        { key: 'admissionNumber', label: 'Admission number' },
        { key: 'fullName', label: 'Full name', render: (student) => <span className="font-semibold text-slate-800">{student.fullName || '-'}</span> },
        { key: 'className', label: 'Class' },
        { key: 'gender', label: 'Gender', render: (student) => student.gender ? student.gender[0].toUpperCase() + student.gender.slice(1) : '—' },
        { key: 'parentEmail', label: 'Guardian email' },
        { key: 'hasGuardianInfo', label: 'Guardian info', render: (student) => <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${studentHasGuardianInfo(student) ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-200 text-amber-900'}`}>{studentHasGuardianInfo(student) ? 'Available' : 'Missing'}</span> },
        { key: 'status', label: 'Status' },
    ];

    return (
        <div className="student-directory-page space-y-6">
            <button onClick={onBack} className="flex items-center gap-2 text-sm font-bold text-cyan-700 transition hover:text-cyan-900">
                <ArrowLeft size={18} />
                {t.overview}
            </button>

            <section className="inoni-page-heading relative rounded-3xl p-6 text-center text-white shadow-xl sm:p-8">
                <div>
                    <p className="inoni-page-heading-eyebrow">Students</p>
                    <h1 className="inoni-page-heading-title font-display">Student directory</h1>
                    <p className="inoni-page-heading-description">Search students, filter by class, and print the current list.</p>
                </div>
                <button onClick={printStudents} className="mt-5 inline-flex items-center justify-center gap-2 rounded-xl bg-teal-300 px-5 py-3.5 text-sm font-bold text-[#17333d] transition hover:bg-teal-200 sm:absolute sm:right-8 sm:top-1/2 sm:mt-0 sm:-translate-y-1/2">
                        <Printer size={18} />
                        Print current list
                </button>
            </section>

            <section aria-label="Student summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {cardFilters.map(({ key, label, count, icon: Icon, style }) => <button key={key} type="button" aria-pressed={activeCard === key} onClick={() => setActiveCard((current) => current === key ? '' : key)} className={`flex min-h-24 items-center gap-4 rounded-2xl border p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${style} ${activeCard === key ? 'ring-2 ring-offset-2 ring-current' : ''}`}>
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/80"><Icon size={22} /></span>
                    <span><span className="block text-sm font-semibold">{label}</span><strong className="mt-1 block text-2xl font-extrabold">{count}</strong></span>
                </button>)}
            </section>

            <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row">
                <label className="relative flex-1">
                    <span className="sr-only">Search students</span>
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={19} />
                    <input
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Search by name, admission number or email"
                        className="w-full rounded-xl border border-slate-200 py-3.5 pl-12 pr-4 text-base outline-none transition placeholder:text-slate-400 focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10"
                    />
                </label>
                <label className="flex items-center gap-3 text-sm font-semibold text-slate-600">
                    <span>Class</span>
                    <select value={className} onChange={(event) => setClassName(event.target.value)} className="min-w-48 rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-base outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10">
                        <option value="all">All classes ({rows.length})</option>
                        {classes.map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                </label>
            </section>

            {error && <div className="rounded-xl bg-amber-50 px-5 py-4 text-sm text-amber-800">{error}</div>}

            <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
                <div className="mb-4 flex items-center justify-between gap-3 px-1 text-sm text-slate-600">
                    <span className="inline-flex items-center gap-2 font-semibold"><Users size={18} className="text-cyan-700" /> Student records</span>
                    <span className="rounded-full bg-cyan-50 px-3 py-1.5 font-bold text-cyan-800">{visible.length} shown</span>
                </div>
                {loading
                    ? <div className="rounded-2xl bg-slate-50 p-14 text-center text-sm text-slate-500">{t.loading}</div>
                    : <DataTable
                        columns={columns}
                        rows={numberedStudents}
                        emptyLabel={t.noData}
                        largeText
                        getRowClassName={(student) => studentHasGuardianInfo(student) ? '' : '!bg-amber-100 hover:!bg-amber-200'}
                        headerGroups={[
                            { label: 'Student details', colSpan: 5, className: 'bg-cyan-700' },
                            { label: 'Guardian & account', colSpan: 3, className: 'bg-[#17333d]' },
                        ]}
                    />}
            </section>
        </div>
    );
}
