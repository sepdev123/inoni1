import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Download, Plus, RefreshCw, Search, Shield, Trash2, Users, X } from 'lucide-react';
import api from '../lib/api';

const emptyForm = { studentId: '', category: 'good', note: '' };

function csvCell(value) {
    const text = String(value ?? '');
    const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safeText.replaceAll('"', '""')}"`;
}

export default function DisciplinePage({ user, t, onBack }) {
    const canModify = ['school_admin', 'school_director', 'dos', 'teacher', 'director_of_discipline'].includes(user?.role);
    const isStudent = user?.role === 'student';
    const [students, setStudents] = useState([]);
    const [records, setRecords] = useState([]);
    const [scores, setScores] = useState({});
    const [form, setForm] = useState(emptyForm);
    const [search, setSearch] = useState('');
    const [showForm, setShowForm] = useState(false);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    const load = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            let scopedStudents;
            if (isStudent) {
                const { data } = await api.get('/student/profile');
                scopedStudents = data.profile ? [data.profile] : [];
            } else {
                const { data } = await api.get('/students');
                scopedStudents = data.students || [];
            }
            const loaded = await Promise.all(scopedStudents.map(async (student) => {
                const { data } = await api.get(`/behavior?studentId=${student.id}`);
                return { student, score: data.score ?? 100, records: data.records || [] };
            }));
            const nextScores = Object.fromEntries(loaded.map(({ student, score }) => [student.id, score]));
            const loadedRecords = loaded.flatMap(({ student, records: studentRecords }) => studentRecords.map((record) => ({ ...record, student })));
            setError('');
            setStudents(scopedStudents);
            setScores(nextScores);
            setRecords(loadedRecords);
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to load behavior records.');
        } finally {
            setLoading(false);
        }
    }, [isStudent]);

    useEffect(() => { void Promise.resolve().then(load); }, [load]);
    const normalizedSearch = search.trim().toLocaleLowerCase();
    const filteredRecords = records.filter((record) => {
        if (!normalizedSearch) return true;
        const createdAt = record.createdAt ? new Date(record.createdAt) : null;
        const dateValues = createdAt && !Number.isNaN(createdAt.getTime())
            ? [createdAt.toLocaleDateString(), createdAt.toISOString().slice(0, 10)]
            : [];
        const searchableValues = [
            record.student?.fullName,
            record.student?.admissionNumber,
            record.student?.className,
            record.note,
            record.category?.replaceAll('_', ' '),
            record.scoreAfter ?? scores[record.student?.id] ?? 100,
            ...dateValues,
        ];
        return searchableValues.some((value) => String(value ?? '').toLocaleLowerCase().includes(normalizedSearch));
    });
    const numberedRecords = filteredRecords.map((record, index) => ({ ...record, rowNumber: index + 1 }));

    const saveRecord = async (event) => {
        event.preventDefault();
        setSaving(true);
        setError('');
        try {
            await api.post('/behavior', form);
            setForm(emptyForm);
            setShowForm(false);
            await load();
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to save behavior record.');
        } finally {
            setSaving(false);
        }
    };

    const deleteRecord = async (id) => {
        if (!window.confirm('Delete this behavior record?')) return;
        try {
            await api.delete(`/behavior/${id}`);
            await load();
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to delete behavior record.');
        }
    };

    const downloadRecords = () => {
        const headers = ['No.', 'Student', 'Admission number', 'Class', 'Score', 'Category', 'Note', 'Date'];
        const rows = filteredRecords.map((record, index) => {
            const createdAt = record.createdAt ? new Date(record.createdAt) : null;
            const date = createdAt && !Number.isNaN(createdAt.getTime()) ? createdAt.toLocaleDateString() : '';
            return [
                index + 1,
                record.student?.fullName,
                record.student?.admissionNumber,
                record.student?.className,
                `${record.scoreAfter ?? scores[record.student?.id] ?? 100}/100${record.deduction > 0 ? ` (-${record.deduction})` : ''}`,
                record.category?.replaceAll('_', ' '),
                record.note,
                date,
            ].map(csvCell).join(',');
        });
        const csv = `\uFEFF${[headers.map(csvCell).join(','), ...rows].join('\r\n')}`;
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = `discipline-records-${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    return (
        <div className="space-y-6">
            <button onClick={onBack} className="flex items-center gap-2 text-sm font-bold text-cyan-700 transition hover:text-cyan-900">
                <span aria-hidden="true">←</span> {t.overview}
            </button>

            <section className="inoni-page-heading relative rounded-3xl p-6 text-center text-white shadow-xl sm:p-8">
                <p className="inoni-page-heading-eyebrow">Student wellbeing</p>
                <h1 className="inoni-page-heading-title flex items-center justify-center gap-3 font-display">
                    <Shield size={30} className="text-amber-300" /> {t.discipline || 'Discipline & Behavior'}
                </h1>
                <p className="inoni-page-heading-description">
                    {isStudent ? 'View your behavior records.' : 'Review and manage student behavior records.'}
                </p>
                <div className="mt-5 flex justify-center gap-3 sm:absolute sm:right-8 sm:top-1/2 sm:mt-0 sm:-translate-y-1/2">
                    <button onClick={load} className="flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-3 text-sm font-bold text-white transition hover:bg-white/20">
                        <RefreshCw size={17} /> Refresh
                    </button>
                    {canModify && <button onClick={() => setShowForm((value) => !value)} className="flex items-center gap-2 rounded-xl bg-teal-300 px-4 py-3 text-sm font-bold text-[#17333d] transition hover:bg-teal-200">
                        <Plus size={18} /> Add record
                    </button>}
                </div>
            </section>

            {error && <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800"><AlertTriangle size={16} /> {error}</div>}

            {showForm && canModify && <form onSubmit={saveRecord} className="grid gap-4 rounded-2xl border border-cyan-100 bg-cyan-50/50 p-5 sm:grid-cols-2">
                <select required value={form.studentId} onChange={(event) => setForm({ ...form, studentId: event.target.value })} className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-base">
                    <option value="">Select student</option>
                    {students.map((student) => <option key={student.id} value={student.id}>{student.fullName} · {student.admissionNumber}</option>)}
                </select>
                <select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-base">
                    <option value="excellent">Excellent</option>
                    <option value="good">Good</option>
                    <option value="needs_improvement">Needs improvement</option>
                    <option value="discipline">Discipline</option>
                </select>
                <textarea required value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} placeholder="Behavior note" className="min-h-24 rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-base sm:col-span-2" />
                <div className="flex gap-2 sm:col-span-2">
                    <button type="submit" disabled={saving} className="rounded-xl bg-cyan-700 px-5 py-3 text-sm font-bold text-white transition hover:bg-cyan-800 disabled:opacity-50">{saving ? 'Saving...' : 'Save record'}</button>
                    <button type="button" onClick={() => setShowForm(false)} className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-600 transition hover:bg-slate-50">Cancel</button>
                </div>
            </form>}

            <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 px-1 text-sm text-slate-600">
                    <span className="inline-flex items-center gap-2 font-semibold"><Users size={18} className="text-cyan-700" /> Behavior records</span>
                    <div className="flex flex-wrap items-center gap-3">
                        <span className="rounded-full bg-cyan-50 px-3 py-1.5 font-bold text-cyan-800">{filteredRecords.length} of {records.length} shown</span>
                        <button
                            type="button"
                            onClick={downloadRecords}
                            disabled={loading || filteredRecords.length === 0}
                            className="inline-flex items-center gap-2 rounded-xl bg-cyan-700 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            <Download size={17} />
                            Download CSV
                        </button>
                    </div>
                </div>
                <label className="relative mb-5 block">
                    <span className="sr-only">Search behavior records</span>
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={19} />
                    <input
                        type="search"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Search by student, admission number, class, category, note or date"
                        className="w-full rounded-xl border border-slate-200 py-3.5 pl-12 pr-12 text-base outline-none transition placeholder:text-slate-400 focus:border-cyan-600 focus:ring-4 focus:ring-cyan-600/10"
                    />
                    {search && <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><X size={17} /></button>}
                </label>
                {loading
                    ? <div className="rounded-2xl bg-slate-50 p-14 text-center text-sm text-slate-500">{t.loading}</div>
                    : <div className="overflow-x-auto rounded-2xl border border-slate-200">
                        <table className="min-w-full text-left text-base">
                            <thead className="border-b border-slate-100 uppercase tracking-wider text-xs text-slate-600">
                                <tr>
                                    <th colSpan={6} className="bg-cyan-700 px-5 py-3 text-center font-bold text-white" scope="colgroup">Behavior record</th>
                                    {canModify && <th className="bg-[#17333d] px-5 py-3 text-center font-bold text-white" scope="colgroup">Management</th>}
                                </tr>
                                <tr className="bg-cyan-50">
                                    <th className="px-5 py-4 font-bold" scope="col">No.</th>
                                    <th className="px-5 py-4 font-bold" scope="col">Student</th>
                                    <th className="px-5 py-4 font-bold" scope="col">Score</th>
                                    <th className="px-5 py-4 font-bold" scope="col">Category</th>
                                    <th className="px-5 py-4 font-bold" scope="col">Note</th>
                                    <th className="px-5 py-4 font-bold" scope="col">Date</th>
                                    {canModify && <th className="px-5 py-4 text-right font-bold" scope="col">Action</th>}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {numberedRecords.length === 0
                                    ? <tr><td colSpan={canModify ? 7 : 6} className="px-5 py-16 text-center text-base text-slate-400">{normalizedSearch ? 'No behavior records match your search.' : 'No behavior records found.'}</td></tr>
                                    : numberedRecords.map((record, index) => (
                                        <tr key={record.id} className={`transition hover:bg-cyan-100/60 ${index % 2 === 0 ? 'bg-cyan-50/70' : ''}`}>
                                            <td className="whitespace-nowrap px-5 py-5 font-bold text-cyan-800">{record.rowNumber}</td>
                                            <td className="whitespace-nowrap px-5 py-5 font-semibold text-slate-800">{record.student.fullName}</td>
                                            <td className="whitespace-nowrap px-5 py-5 font-bold text-cyan-800">{record.scoreAfter ?? scores[record.student.id] ?? 100}/100{record.deduction > 0 && <span className="ml-1 text-rose-600">(-{record.deduction})</span>}</td>
                                            <td className="whitespace-nowrap px-5 py-5 capitalize text-slate-700">{record.category.replace('_', ' ')}</td>
                                            <td className="min-w-56 max-w-md px-5 py-5 text-slate-700">{record.note}</td>
                                            <td className="whitespace-nowrap px-5 py-5 text-slate-600">{record.createdAt ? new Date(record.createdAt).toLocaleDateString() : '-'}</td>
                                            {canModify && <td className="whitespace-nowrap px-5 py-5 text-right"><button onClick={() => deleteRecord(record.id)} className="rounded-lg p-2 text-rose-600 transition hover:bg-rose-50" title="Delete"><Trash2 size={18} /></button></td>}
                                        </tr>
                                    ))}
                            </tbody>
                        </table>
                    </div>}
            </section>
        </div>
    );
}
