import { CalendarDays } from 'lucide-react';

export default function AttendanceStartPage({ onNext }) {
    return <section className="rounded-3xl border border-slate-200 bg-gradient-to-br from-cyan-50 to-white p-8 text-center shadow-sm sm:p-12"><span className="mx-auto grid h-20 w-20 place-items-center rounded-3xl bg-cyan-100 text-cyan-800 shadow-sm"><CalendarDays size={40} /></span><h2 className="mt-5 font-display text-2xl font-bold text-[#17333d]">Open Attendance</h2><p className="mt-2 text-base text-slate-600">Begin a new attendance record.</p><button onClick={onNext} className="mt-7 rounded-xl bg-cyan-700 px-6 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-cyan-800">Continue</button></section>;
}
