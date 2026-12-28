import { useState } from 'react';
import { Download, Printer } from 'lucide-react';
import api, { API_ORIGIN } from '../lib/api';

const TERMS = [
    { value: 'TERM_1', label: 'Term 1' },
    { value: 'TERM_2', label: 'Term 2' },
    { value: 'TERM_3', label: 'Term 3' },
    { value: 'ANNUAL', label: 'Annual' },
];

export default function AcademicReportCard({ report }) {
    const [downloadTerm, setDownloadTerm] = useState('TERM_1');
    const [error, setError] = useState('');
    const { student, terms = [], subjects = [], annual, availableReports = [] } = report;
    const selectedTerm = TERMS.find((term) => term.value === downloadTerm) || TERMS[0];
    const termResults = new Map(terms.map((result) => [result.term, result]));
    const selectedTermResult = termResults.get(selectedTerm.value);
    const selectedSubjects = selectedTerm.value === 'ANNUAL'
        ? annualSubjectRows(subjects)
        : subjects.filter((subject) => subject.term === selectedTerm.value);
    const annualSubjectsByTerm = new Map(TERMS.slice(0, 3).map((term) => [
        term.value,
        subjects.filter((subject) => subject.term === term.value),
    ]));
    const trendRows = TERMS.slice(0, 3).map((term, index) => ({
        term,
        x: 70 + index * 180,
        average: termResults.get(term.value)?.average == null ? null : Number(termResults.get(term.value).average),
    }));

    const downloadPdf = async () => {
        try {
            const { data } = await api.get(`/grading/reports/${student.id}/${student.academicYearId}/${downloadTerm}/download`);
            window.location.assign(data.url);
            setError('');
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to download the report card.');
        }
    };

    const accent = /^#[0-9a-f]{6}$/i.test(report.student.accentColor || '') ? report.student.accentColor : '#0758ad';
    const selectedAvailable = availableReports.includes(downloadTerm);
    return <article className="mx-auto max-w-5xl rounded-3xl border-4 bg-white p-4 shadow-xl sm:p-6 print:border-0 print:shadow-none"
        style={{ borderColor: accent, '--report-accent': accent }}>
        <header className="flex flex-wrap items-center gap-4 border-b-2 pb-4" style={{ borderColor: accent }}>
            {student.logoUrl && <img src={student.logoUrl} alt="" className="h-16 w-16 object-contain" />}
            <div className="min-w-0 flex-1 text-center sm:text-left">
                <p className="text-xs font-bold uppercase tracking-widest text-slate-500">{student.schoolName}</p>
                <h2 className="mt-1 font-display text-xl font-black sm:text-3xl" style={{ color: accent }}>{selectedTerm.label} Report Card</h2>
                <p className="mt-1 text-sm text-slate-500">{student.academicYear}</p>
                <p className="mt-1 text-xs text-slate-500">{[student.schoolAddress, student.schoolPhone, student.schoolEmail].filter(Boolean).join(' · ')}</p>
            </div>
            <div className="flex gap-2 print:hidden">
                <button onClick={() => window.print()} aria-label="Print report card" className="rounded-lg border border-slate-200 p-2 text-slate-700"><Printer size={17} /></button>
                {selectedAvailable && <button onClick={downloadPdf} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-bold text-white" style={{ backgroundColor: accent }}>
                    <Download size={15} /> PDF
                </button>}
            </div>
        </header>
        <div className={`grid gap-3 border-b border-slate-200 py-4 text-sm ${student.studentPhoto ? 'sm:grid-cols-[112px_1fr]' : 'sm:grid-cols-1'}`}>
            {student.studentPhoto && <img src={resolvePhotoUrl(student.studentPhoto)} alt={`${student.fullName} profile`}
                className="mx-auto h-28 w-24 rounded-lg border border-slate-200 object-cover sm:mx-0" />}
            <div className="grid gap-2 sm:grid-cols-3">
            <p><b>Student:</b> {student.fullName}</p><p><b>Admission No.:</b> {student.admissionNumber}</p><p><b>Class:</b> {student.className}</p>
            <p><b>Academic year:</b> {student.academicYear}</p>
            </div>
        </div>
        {selectedTerm.value === 'ANNUAL'
            ? <section className="mt-5">
                <h3 className="rounded-lg px-3 py-2 text-sm font-black text-white" style={{ backgroundColor: accent }}>TERM-BY-TERM RESULTS</h3>
                <div className="mt-3 grid gap-2 sm:grid-cols-3">{TERMS.slice(0, 3).map((term) => {
                    const result = termResults.get(term.value);
                    return <div key={term.value} className="rounded-xl bg-slate-50 p-4 text-center">
                        <p className="text-xs font-bold uppercase text-slate-500">{term.label}</p>
                        <p className="mt-1 text-2xl font-black" style={{ color: accent }}>{result ? `${Number(result.average).toFixed(2)}%` : 'Pending'}</p>
                        <p className="mt-1 text-xs text-slate-600">{result ? `Class average ${Number(result.classAverage).toFixed(2)}%` : 'Not approved'}</p>
                        <p className="mt-1 text-xs text-slate-500">{result ? `Rank ${result.rank} / ${result.classSize}` : 'Not approved'}</p>
                        {result && <p className="mt-1 text-xs font-semibold text-emerald-700">
                            Approved{result.approvedByName ? ` by ${result.approvedByName}` : ''}
                            {result.approvedAt ? ` · ${new Date(result.approvedAt).toLocaleDateString()}` : ''}
                        </p>}
                    </div>;
                })}</div>
            </section>
            : <section className="mt-5">
                <h3 className="rounded-lg px-3 py-2 text-sm font-black text-white" style={{ backgroundColor: accent }}>{selectedTerm.label.toUpperCase()} RESULT</h3>
                <div className="mt-3 rounded-xl bg-slate-50 p-4 text-center">
                    <p className="text-2xl font-black" style={{ color: accent }}>{selectedTermResult ? `${Number(selectedTermResult.average).toFixed(2)}%` : 'Pending'}</p>
                    <p className="mt-1 text-sm text-slate-600">{selectedTermResult ? `Class average ${Number(selectedTermResult.classAverage).toFixed(2)}% · Rank ${selectedTermResult.rank} / ${selectedTermResult.classSize}` : 'This term has not been approved yet.'}</p>
                    {selectedTermResult && <p className="mt-1 text-xs font-semibold text-emerald-700">
                        Approved{selectedTermResult.approvedByName ? ` by ${selectedTermResult.approvedByName}` : ''}
                        {selectedTermResult.approvedAt ? ` · ${new Date(selectedTermResult.approvedAt).toLocaleDateString()}` : ''}
                    </p>}
                </div>
            </section>}
        {selectedTerm.value === 'ANNUAL' && <section className="mt-5">
            <h3 className="rounded-lg px-3 py-2 text-sm font-black text-white" style={{ backgroundColor: accent }}>TERM-BY-TERM SUBJECT RESULTS</h3>
            <div className="mt-3 grid gap-3 lg:grid-cols-3">{TERMS.slice(0, 3).map((term, index) => {
                const result = termResults.get(term.value);
                const rows = annualSubjectsByTerm.get(term.value) || [];
                const termColors = ['#0b67c2', '#138c48', '#7145c7'];
                return <section key={term.value} className="overflow-hidden rounded-lg border border-slate-200">
                    <h4 className="px-3 py-2 text-center font-bold text-white" style={{ backgroundColor: termColors[index] }}>{term.label}</h4>
                    <div className="overflow-x-auto"><table className="w-full min-w-[400px] border-collapse text-xs">
                        <thead><tr className="bg-slate-50"><th className="border border-slate-200 px-2 py-2">Subject</th>
                            <th className="border border-slate-200 px-2 py-2">CAT1</th><th className="border border-slate-200 px-2 py-2">CAT2</th>
                            <th className="border border-slate-200 px-2 py-2">Exam</th><th className="border border-slate-200 px-2 py-2">Total</th></tr></thead>
                        <tbody>{rows.map((subject) => <tr key={subject.subjectId}>
                            <td className="border border-slate-200 px-2 py-1">{subject.subject}</td>
                            <td className="border border-slate-200 px-2 py-1">{formatPercent(subject.CAT1)}</td>
                            <td className="border border-slate-200 px-2 py-1">{formatPercent(subject.CAT2)}</td>
                            <td className="border border-slate-200 px-2 py-1">{formatPercent(subject.EXAM)}</td>
                            <td className="border border-slate-200 px-2 py-1 font-bold">{formatPercent(subject.average)}</td>
                        </tr>)}
                        {!rows.length && <tr><td colSpan="5" className="border border-slate-200 px-2 py-4 text-center text-slate-500">No approved subject results.</td></tr>}
                        </tbody></table></div>
                    <p className="bg-slate-50 px-3 py-2 text-center text-xs font-bold">
                        Term average: {result ? formatPercent(result.average) : 'Pending'}
                    </p>
                </section>;
            })}</div>
        </section>}
        <section className="mt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="rounded-lg px-3 py-2 text-sm font-black text-white" style={{ backgroundColor: accent }}>SUBJECT GRADING MATRIX</h3>
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-600 print:hidden">View
                    <select value={downloadTerm} onChange={(event) => setDownloadTerm(event.target.value)} className="rounded-lg border border-slate-200 px-3 py-2">
                        {TERMS.map((term) => <option key={term.value} value={term.value}>{term.label}</option>)}
                    </select>
                </label>
            </div>
            <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse text-left text-sm">
                    <thead><tr className="bg-slate-50">
                        <th className="border border-slate-200 px-3 py-2">Subject</th>
                        {selectedTerm.value === 'ANNUAL'
                            ? ['Term 1', 'Term 2', 'Term 3', 'Annual average', 'Coefficient'].map((label) => <th key={label} className="border border-slate-200 px-3 py-2">{label}</th>)
                            : ['CAT 1 (%)', 'CAT 2 (%)', 'Exam (%)', 'Total (%)', 'Coefficient'].map((label) => <th key={label} className="border border-slate-200 px-3 py-2">{label}</th>)}
                    </tr></thead>
                    <tbody>{selectedSubjects.map((subject) => <tr key={subject.subjectId}>
                        <td className="border border-slate-200 px-3 py-2">{subject.subject}</td>
                        {selectedTerm.value === 'ANNUAL'
                            ? <>{['TERM_1', 'TERM_2', 'TERM_3'].map((termName) => <td key={termName} className="border border-slate-200 px-3 py-2">{formatPercent(subject.terms[termName])}</td>)}
                                <td className="border border-slate-200 px-3 py-2 font-bold">{formatPercent(subject.annualAverage)}</td>
                                <td className="border border-slate-200 px-3 py-2">{Number(subject.coefficient).toFixed(2)}</td></>
                            : <><td className="border border-slate-200 px-3 py-2">{formatPercent(subject.CAT1)}</td>
                                <td className="border border-slate-200 px-3 py-2">{formatPercent(subject.CAT2)}</td>
                                <td className="border border-slate-200 px-3 py-2">{formatPercent(subject.EXAM)}</td>
                                <td className="border border-slate-200 px-3 py-2 font-bold">{formatPercent(subject.average)}</td>
                                <td className="border border-slate-200 px-3 py-2">{Number(subject.coefficient).toFixed(2)}</td></>}
                    </tr>)}
                    {!selectedSubjects.length && <tr><td colSpan="6" className="border border-slate-200 px-3 py-6 text-center text-slate-500">No approved subject marks are available for this period.</td></tr>}</tbody>
                </table>
            </div>
            <p className="mt-2 text-xs text-slate-500">Assessment results are percentages of each assessment's maximum mark. Letter grades are not shown because no grading scale is configured in the system.</p>
        </section>
        {selectedTerm.value === 'ANNUAL' && <section className="mt-5">
            <h3 className="rounded-lg px-3 py-2 text-sm font-black text-white" style={{ backgroundColor: accent }}>ANNUAL SUMMARY</h3>
            <div className="mt-3 grid gap-3 rounded-xl bg-slate-50 p-4 text-center sm:grid-cols-4">
                <Summary label="Annual average" value={annual ? `${Number(annual.annualAverage).toFixed(2)}%` : 'Pending'} />
                <Summary label="Class average" value={annual ? `${Number(annual.classAverage).toFixed(2)}%` : 'Pending'} />
                <Summary label="Annual rank" value={annual?.annualRank ?? 'Pending'} />
                <Summary label="Outcome" value={annual?.outcome || 'Pending'} />
            </div>
        </section>}
        {selectedTerm.value === 'ANNUAL' && <section className="mt-5">
            <h3 className="rounded-lg px-3 py-2 text-sm font-black text-white" style={{ backgroundColor: accent }}>PERFORMANCE TRAJECTORY</h3>
            <svg className="mt-2 h-40 w-full" viewBox="0 0 450 160" role="img" aria-label="Student average by term">
                <path d="M70 20 V126 H430" fill="none" stroke="#9bb6c3" strokeWidth="1" />
                {trendRows.slice(0, -1).map((point, index) => {
                    const nextPoint = trendRows[index + 1];
                    if (point.average == null || nextPoint.average == null) return null;
                    return <line key={point.term.value} x1={point.x} y1={126 - point.average * 0.9}
                        x2={nextPoint.x} y2={126 - nextPoint.average * 0.9}
                        stroke={accent} strokeWidth="4" strokeLinecap="round" />;
                })}
                {trendRows.map((point) => <g key={point.term.value}>
                    {point.average != null && <circle cx={point.x} cy={126 - point.average * 0.9} r="4" fill={accent} />}
                    <text x={point.x} y="148" textAnchor="middle" fontSize="11">{point.term.label}</text>
                </g>)}
            </svg>
        </section>}
        {selectedTerm.value === 'ANNUAL' && <section className="mt-5">
            <h3 className="rounded-lg px-3 py-2 text-sm font-black text-white" style={{ backgroundColor: accent }}>SUBJECT PERFORMANCE</h3>
            <div className="mt-3 grid gap-4 rounded-xl bg-slate-50 p-4 sm:grid-cols-[180px_1fr] sm:items-center">
                <div className="mx-auto flex h-40 w-40 items-center justify-center rounded-full"
                    style={{ background: `conic-gradient(${accent} ${Math.max(0, Math.min(100, Number(annual?.annualAverage) || 0))}%, #e2e8f0 0)` }}>
                    <div className="flex h-28 w-28 flex-col items-center justify-center rounded-full bg-white text-center">
                        <span className="text-xl font-black" style={{ color: accent }}>{formatPercent(annual?.annualAverage)}</span>
                        <span className="text-xs text-slate-500">Annual average</span>
                    </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">{selectedSubjects.map((subject, index) => <div key={subject.subjectId} className="flex items-center justify-between gap-2 text-sm">
                    <span className="flex min-w-0 items-center gap-2"><i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: ['#0866d3', '#138c48', '#f59e0b', '#7442cc', '#0891b2', '#dc5798'][index % 6] }} />
                        <span className="truncate">{subject.subject}</span></span>
                    <b>{formatPercent(subject.annualAverage)}</b>
                </div>)}
                    {!selectedSubjects.length && <p className="text-sm text-slate-500">No approved subject results are available.</p>}
                </div>
            </div>
        </section>}
        {error && <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700 print:hidden">{error}</p>}
        <footer className="mt-6 grid gap-4 border-t border-slate-300 pt-4 text-sm sm:grid-cols-2">
            <p>Class teacher: ____________________</p><p>Head teacher: ____________________</p>
        </footer>
    </article>;
}

function annualSubjectRows(subjects) {
    const grouped = new Map();
    for (const row of subjects) {
        const subject = grouped.get(row.subjectId) || {
            subjectId: row.subjectId,
            subject: row.subject,
            coefficient: row.coefficient,
            terms: {},
        };
        subject.terms[row.term] = Number(row.average);
        grouped.set(row.subjectId, subject);
    }
    return [...grouped.values()].map((subject) => {
        const averages = TERMS.slice(0, 3).map((term) => subject.terms[term.value]);
        return {
            ...subject,
            annualAverage: averages.every(Number.isFinite)
                ? averages.reduce((total, average) => total + average, 0) / averages.length
                : null,
        };
    });
}

function formatPercent(value) {
    return value == null || !Number.isFinite(Number(value)) ? '—' : `${Number(value).toFixed(2)}%`;
}

function resolvePhotoUrl(photo) {
    if (/^https?:\/\//i.test(photo)) return photo;
    return `${API_ORIGIN}/${String(photo).replace(/^\/+/, '')}`;
}

function Summary({ label, value }) {
    return <div><p className="text-xs font-bold uppercase text-slate-500">{label}</p><p className="mt-1 text-lg font-black text-slate-800">{value}</p></div>;
}
