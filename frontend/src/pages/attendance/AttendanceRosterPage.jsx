import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';

export default function AttendanceRosterPage({ students, statuses, setStatus, className, date, onBack, onNext }) {
    const [search, setSearch] = useState('');
    const visibleStudents = useMemo(() => {
        const query = search.trim().toLocaleLowerCase();
        if (!query) return students;
        return students.filter((student) => [student.fullName, student.admissionNumber, student.gender, student.className]
            .some((value) => String(value || '').toLocaleLowerCase().includes(query)));
    }, [students, search]);

    return <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="font-display text-2xl font-bold text-[#17333d]">Student list</h2><p className="mt-1 text-sm text-slate-600">Class: {className} · Date: {date}</p></div>
            <span className="rounded-full bg-cyan-50 px-3 py-1.5 text-sm font-bold text-cyan-800">{visibleStudents.length} of {students.length} students</span>
        </div>
        <label className="relative mt-5 block">
            <span className="sr-only">Search students</span>
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={19} />
            <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search by student name, admission number or gender"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3.5 pl-12 pr-12 text-base outline-none transition placeholder:text-slate-400 focus:border-cyan-600 focus:bg-white focus:ring-4 focus:ring-cyan-600/10"
            />
            {search && <button type="button" onClick={() => setSearch('')} aria-label="Clear student search" className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><X size={17} /></button>}
        </label>
        <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200">
            <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-base">
                    <thead><tr><th colSpan="3" className="bg-cyan-700 px-4 py-3 text-center text-xs font-bold uppercase tracking-wider text-white" scope="colgroup">Student details</th><th className="bg-[#17333d] px-4 py-3 text-center text-xs font-bold uppercase tracking-wider text-white" scope="colgroup">Mark attendance</th></tr><tr className="bg-cyan-50 text-xs uppercase tracking-wide text-slate-600"><th className="px-4 py-3 font-bold">No.</th><th className="px-4 py-3 font-bold">Student name</th><th className="px-4 py-3 font-bold">Gender</th><th className="px-4 py-3 font-bold">Status</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                        {visibleStudents.map((student, index) => <tr key={student.id} className={`transition hover:bg-cyan-100/60 ${index % 2 === 0 ? 'bg-cyan-50/70' : ''}`}><td className="px-4 py-4 font-bold text-cyan-800">{index + 1}</td><td className="px-4 py-4 font-semibold text-slate-800">{student.fullName}</td><td className="px-4 py-4 text-slate-700">{student.gender || '-'}</td><td className="px-4 py-4"><select aria-label={`Attendance status for ${student.fullName}`} value={statuses[student.id] || 'present'} onChange={(event) => setStatus(student.id, event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold text-slate-700 outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10"><option value="present">Present</option><option value="absent">Absent</option><option value="late">Late</option><option value="excused">Excused</option></select></td></tr>)}
                        {!visibleStudents.length && <tr><td colSpan="4" className="px-5 py-10 text-center text-sm text-slate-500">{search ? 'No students match your search.' : 'No students in this class.'}</td></tr>}
                    </tbody>
                </table>
            </div>
        </div>
        <div className="mt-6 flex flex-wrap gap-3"><button onClick={onBack} className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600 transition hover:bg-slate-50">Back</button><button disabled={!students.length} onClick={onNext} className="rounded-xl bg-cyan-700 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-cyan-800 disabled:opacity-50">Review & Save</button></div>
    </section>;
}
