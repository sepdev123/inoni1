import { useMemo, useState } from 'react';
import { CalendarDays, Search, X } from 'lucide-react';

export default function AttendanceSetupPage({ classes, classId, date, setClassId, setDate, onNext, onBack }) {
    const [classSearch, setClassSearch] = useState('');
    const matchingClasses = useMemo(() => {
        const query = classSearch.trim().toLocaleLowerCase();
        const matches = query
            ? classes.filter((item) => String(item.name || '').toLocaleLowerCase().includes(query))
            : classes;
        const selected = classes.find((item) => String(item.id) === String(classId));
        return selected && !matches.some((item) => String(item.id) === String(selected.id))
            ? [selected, ...matches]
            : matches;
    }, [classes, classId, classSearch]);

    return (
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
            <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-cyan-50 text-cyan-700"><CalendarDays size={22} /></span>
                <div><h2 className="font-display text-2xl font-bold text-[#17333d]">Choose class and date</h2><p className="mt-1 text-sm text-slate-500">Select the class and day to take attendance.</p></div>
            </div>
            <div className="mt-6 grid gap-5 sm:grid-cols-2">
                <div className="grid content-start gap-2">
                    <label htmlFor="attendance-class-search" className="text-sm font-bold text-slate-600">Select Class / Group</label>
                    <div className="relative">
                        <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={19} />
                        <input
                            id="attendance-class-search"
                            type="search"
                            value={classSearch}
                            onChange={(event) => setClassSearch(event.target.value)}
                            placeholder="Search class or group"
                            aria-label="Search classes"
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3.5 pl-12 pr-12 text-base outline-none transition placeholder:text-slate-400 focus:border-cyan-600 focus:bg-white focus:ring-4 focus:ring-cyan-600/10"
                        />
                        {classSearch && <button type="button" onClick={() => setClassSearch('')} aria-label="Clear class search" className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><X size={17} /></button>}
                    </div>
                    <select
                        aria-label="Select class or group"
                        value={classId}
                        onChange={(event) => setClassId(event.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-base outline-none transition focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10"
                    >
                        <option value="">Select class</option>
                        {matchingClasses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                    {classSearch && matchingClasses.length === 0 && <p className="text-sm text-slate-500">No classes match “{classSearch}”.</p>}
                    <p className="text-xs text-slate-500">{matchingClasses.length} class{matchingClasses.length === 1 ? '' : 'es'} available</p>
                </div>
                <label className="grid content-start gap-2 text-sm font-bold text-slate-600">Date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="rounded-xl border border-slate-200 px-4 py-3.5 text-base outline-none transition focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10" /></label>
            </div>
            <div className="mt-6 flex flex-wrap gap-3">
                <button onClick={onBack} className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600 transition hover:bg-slate-50">Back</button>
                <button disabled={!classId} onClick={onNext} className="flex items-center gap-2 rounded-xl bg-cyan-700 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-cyan-800 disabled:opacity-50"><CalendarDays size={17} />Load Students</button>
            </div>
        </section>
    );
}
