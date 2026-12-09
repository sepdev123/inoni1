import { Printer, Save } from 'lucide-react';
import TablePaginationControls from '../../components/TablePagination';
import useTablePagination from '../../components/useTablePagination';

export default function AttendanceReportPage({ students, statuses, comments, setComment, className, date, saving, onBack, onSave }) {
    const pagination = useTablePagination(students.length);
    const print = () => window.print();
    return <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 print:border-0 print:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
                <h2 className="font-display text-2xl font-bold text-[#17333d]">Attendance report</h2>
                <p className="mt-1 text-sm text-slate-600">Class: {className} · Date: {date}</p>
            </div>
            <button onClick={print} className="flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700 transition hover:bg-slate-50 print:hidden">
                <Printer size={17} />Print
            </button>
        </div>
        <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200">
            <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-base">
                    <thead>
                        <tr>
                            <th colSpan="2" className="bg-cyan-700 px-4 py-3 text-center text-xs font-bold uppercase tracking-wider text-white" scope="colgroup">Student details</th>
                            <th colSpan="2" className="bg-[#17333d] px-4 py-3 text-center text-xs font-bold uppercase tracking-wider text-white" scope="colgroup">Attendance review</th>
                        </tr>
                        <tr className="bg-cyan-50 text-xs uppercase tracking-wide text-slate-600">
                            <th className="px-4 py-3 font-bold">No.</th>
                            <th className="px-4 py-3 font-bold">Student name</th>
                            <th className="px-4 py-3 font-bold">Status</th>
                            <th className="px-4 py-3 font-bold">Excused comment</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {students.map((student, index) => (
                            <tr key={student.id} className={`transition hover:bg-cyan-100/60 ${index % 2 === 0 ? 'bg-cyan-50/70' : ''} ${index < pagination.startIndex || index >= pagination.endIndex ? 'inoni-pagination-row-hidden' : ''}`}>
                                <td className="px-4 py-4 font-bold text-cyan-800">{index + 1}</td>
                                <td className="px-4 py-4 font-semibold text-slate-800">{student.fullName}</td>
                                <td className={`px-4 py-4 font-bold capitalize ${statuses[student.id] === 'present' ? 'text-emerald-700' : statuses[student.id] === 'absent' ? 'text-rose-700' : statuses[student.id] === 'late' ? 'text-amber-700' : 'text-cyan-800'}`}>{statuses[student.id]}</td>
                                <td className="px-4 py-4 text-slate-700">
                                    {statuses[student.id] === 'excused'
                                        ? <input value={comments[student.id] || ''} onChange={(event) => setComment(student.id, event.target.value)} placeholder="Comment required" className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-cyan-600 print:border-0" />
                                        : '—'}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
        <TablePaginationControls pagination={pagination} />
        <div className="mt-6 flex flex-wrap gap-3 print:hidden">
            <button onClick={onBack} className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600 transition hover:bg-slate-50">Back</button>
            <button disabled={saving} onClick={onSave} className="flex items-center gap-2 rounded-xl bg-cyan-700 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-cyan-800 disabled:opacity-50">
                <Save size={17} />{saving ? 'Saving...' : 'Save Attendance'}
            </button>
        </div>
    </section>;
}
