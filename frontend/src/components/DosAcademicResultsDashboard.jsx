import { useEffect, useMemo, useState } from 'react';
import { Download, ListOrdered, LoaderCircle, RefreshCw, School, TrendingUp, Trophy, Users } from 'lucide-react';
import ChartPair from './ChartPair';
import api from '../lib/api';

const periods = [
    { value: 'TERM_1', label: 'Term 1' },
    { value: 'TERM_2', label: 'Term 2' },
    { value: 'TERM_3', label: 'Term 3' },
    { value: 'ANNUAL', label: 'Annual' },
];

const emptyResults = {
    overall: { totalStudents: 0, passed: 0, notPassed: 0, passRate: 0, average: null },
    classes: [],
    students: [],
    termTrend: [],
};

export default function DosAcademicResultsDashboard() {
    const [years, setYears] = useState([]);
    const [yearId, setYearId] = useState('');
    const [term, setTerm] = useState('TERM_1');
    const [classId, setClassId] = useState('');
    const [category, setCategory] = useState('passRate');
    const [results, setResults] = useState(emptyResults);
    const [loadingYears, setLoadingYears] = useState(true);
    const [loadedRequestKey, setLoadedRequestKey] = useState('');
    const [showRanking, setShowRanking] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        let active = true;
        api.get('/grading/years').then(({ data }) => {
            if (!active) return;
            const availableYears = data.years || [];
            setYears(availableYears);
            setYearId(String(availableYears.find((year) => year.isCurrent)?.id || availableYears[0]?.id || ''));
        }).catch((requestError) => {
            if (active) setError(requestError.response?.data?.error || 'Unable to load academic years.');
        }).finally(() => {
            if (active) setLoadingYears(false);
        });
        return () => { active = false; };
    }, []);

    useEffect(() => {
        if (!yearId) return undefined;
        const controller = new AbortController();
        const requestKey = `${yearId}|${term}|${classId}`;
        api.get('/grading/results-dashboard', {
            params: { academicYearId: yearId, term, ...(classId ? { classId } : {}) },
            signal: controller.signal,
        }).then(({ data }) => {
            setResults(data);
            setError('');
        }).catch((requestError) => {
            if (requestError.name !== 'CanceledError') {
                setError(requestError.response?.data?.error || 'Unable to load academic results.');
            }
        }).finally(() => {
            if (!controller.signal.aborted) setLoadedRequestKey(requestKey);
        });
        return () => controller.abort();
    }, [classId, term, yearId]);

    const selectedClass = results.classes.find((item) => String(item.classId) === String(classId));
    const topClass = [...results.classes].sort((a, b) => b.average - a.average || b.passRate - a.passRate)[0];
    const requestKey = `${yearId}|${term}|${classId}`;
    const loadingResults = Boolean(yearId && loadedRequestKey !== requestKey);
    const sortedClasses = useMemo(() => {
        const rows = [...results.classes];
        if (category === 'passed') return rows.sort((a, b) => b.passed - a.passed || b.average - a.average);
        if (category === 'passRate') return rows.sort((a, b) => b.passRate - a.passRate || b.average - a.average);
        return rows.sort((a, b) => b.average - a.average || b.passRate - a.passRate);
    }, [category, results.classes]);
    const trend = results.termTrend || [];
    const rankingRows = results.students || [];
    const currentPeriod = periods.find((item) => item.value === term)?.label || term;

    const downloadRanking = () => {
        if (!rankingRows.length || !selectedClass) return;
        const rows = [
            ['Rank', 'Student name', 'Admission number', 'Average (%)', 'Result'],
            ...rankingRows.map((student) => [
                student.rank,
                student.fullName,
                student.admissionNumber,
                Number(student.average).toFixed(2),
                student.passed ? 'Passed' : 'Below pass mark',
            ]),
        ];
        const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
        const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `ranking-${safeFileName(selectedClass.className)}-${safeFileName(currentPeriod)}.csv`;
        anchor.click();
        URL.revokeObjectURL(url);
    };

    return <section className="space-y-4 rounded-2xl border border-blue-100 bg-[#f5f8fc] p-3 sm:p-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
            <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-blue-700">Academic performance</p>
                <h2 className="mt-1 font-display text-xl font-extrabold text-[#102e58]">Results dashboard</h2>
                <p className="mt-1 text-xs text-slate-500">{results.schoolName || 'Your school'} · approved results only</p>
            </div>
            <div className="flex flex-wrap gap-2">
                <label className="text-xs font-semibold text-slate-600">Academic year
                    <select aria-label="Academic year" value={yearId} disabled={loadingYears || !years.length}
                        onChange={(event) => { setYearId(event.target.value); setClassId(''); setShowRanking(false); }}
                        className="mt-1 block rounded-lg border border-slate-200 bg-white px-3 py-2">
                        {!years.length && <option value="">No academic year</option>}
                        {years.map((year) => <option key={year.id} value={year.id}>{year.name}{year.isCurrent ? ' · Current' : ''}</option>)}
                    </select>
                </label>
                <label className="text-xs font-semibold text-slate-600">Period
                    <select aria-label="Reporting period" value={term} onChange={(event) => { setTerm(event.target.value); setShowRanking(false); }}
                        className="mt-1 block rounded-lg border border-slate-200 bg-white px-3 py-2">
                        {periods.map((period) => <option key={period.value} value={period.value}>{period.label}</option>)}
                    </select>
                </label>
                <label className="text-xs font-semibold text-slate-600">Class
                    <select aria-label="Class" value={classId} onChange={(event) => { setClassId(event.target.value); setShowRanking(false); }}
                        className="mt-1 block min-w-36 rounded-lg border border-slate-200 bg-white px-3 py-2">
                        <option value="">All classes</option>
                        {results.classes.map((item) => <option key={item.classId} value={item.classId}>{item.className}</option>)}
                    </select>
                </label>
            </div>
        </header>

        {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
        {(loadingYears || loadingResults) && <p role="status" className="flex items-center gap-2 text-xs text-slate-500">
            <LoaderCircle size={15} className="animate-spin" /> Loading academic results...
        </p>}
        {!loadingResults && !error && !results.overall.totalStudents && <p className="rounded-xl bg-white p-4 text-sm text-slate-600">
            No approved results are available for {currentPeriod} in this academic year.
        </p>}

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard title="Overall pass rate" value={`${Number(results.overall.passRate || 0).toFixed(1)}%`}
                detail={`Pass mark: ${results.passMarkThreshold ?? '—'}%`} icon={TrendingUp} selected={category === 'passRate'}
                onClick={() => setCategory('passRate')} tone="blue" />
            <MetricCard title="Students passed" value={Number(results.overall.passed || 0).toLocaleString()}
                detail={`of ${Number(results.overall.totalStudents || 0).toLocaleString()} students`} icon={Users}
                selected={category === 'passed'} onClick={() => setCategory('passed')} tone="green" />
            <MetricCard title="School average" value={results.overall.average == null ? '—' : `${Number(results.overall.average).toFixed(1)}%`}
                detail={currentPeriod} icon={School} selected={category === 'average'}
                onClick={() => setCategory('average')} tone="violet" />
            <MetricCard title="Top performing class" value={topClass?.className || '—'}
                detail={topClass ? `${Number(topClass.average).toFixed(1)}% average` : 'No approved class results'}
                icon={Trophy} selected={false} onClick={() => {
                    if (topClass) {
                        setCategory('average');
                        setClassId(String(topClass.classId));
                        setShowRanking(false);
                    }
                }} tone="amber" />
        </div>

        <div className="grid gap-3 xl:grid-cols-2">
            <Panel title="Performance trend" description={`Average result by approved term · ${classId ? selectedClass?.className || '' : 'all classes'}`}>
                <TermTrendChart rows={trend} />
            </Panel>
            <Panel title="Pass rate by class" description={`Passed students compared with the ${results.passMarkThreshold ?? 'configured'}% pass mark`}>
                <ClassPassChart rows={sortedClasses.slice(0, 7)} selectedId={classId}
                    onSelect={(id) => { setClassId(String(id)); setShowRanking(false); }} />
            </Panel>
        </div>

        <Panel title={`Classes · ${currentPeriod}`} description="Choose a class to open its approved results and student ranking.">
            <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Sort classes by">
                {[['passRate', 'Pass rate'], ['passed', 'Students passed'], ['average', 'Average']].map(([value, label]) =>
                    <button key={value} type="button" aria-pressed={category === value} onClick={() => setCategory(value)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold ${category === value ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-blue-50'}`}>
                        {label}
                    </button>)}
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-100">
                <table className="w-full min-w-[640px] text-left text-xs">
                    <thead className="bg-slate-50 text-[10px] uppercase text-slate-500"><tr>
                        <th className="px-3 py-2">Class rank</th><th className="px-3 py-2">Class</th><th className="px-3 py-2">Students</th>
                        <th className="px-3 py-2">Passed</th><th className="px-3 py-2">Below pass mark</th><th className="px-3 py-2">Average</th><th className="px-3 py-2">Pass rate</th>
                    </tr></thead>
                    <tbody className="divide-y divide-slate-100 bg-white">{sortedClasses.map((item) => <tr key={item.classId}
                        className={String(item.classId) === String(classId) ? 'bg-blue-50' : 'hover:bg-slate-50'}>
                        <td className="px-3 py-2 font-bold">{item.classRank}</td>
                        <td className="px-3 py-2"><button type="button" onClick={() => { setClassId(String(item.classId)); setShowRanking(false); }}
                            className="font-bold text-blue-800 underline-offset-2 hover:underline">{item.className}</button></td>
                        <td className="px-3 py-2">{item.totalStudents}</td><td className="px-3 py-2 text-emerald-700">{item.passed}</td>
                        <td className="px-3 py-2 text-rose-700">{item.notPassed}</td><td className="px-3 py-2">{Number(item.average).toFixed(2)}%</td>
                        <td className="px-3 py-2 font-bold">{Number(item.passRate).toFixed(1)}%</td>
                    </tr>)}
                    {!sortedClasses.length && <tr><td colSpan="7" className="px-3 py-8 text-center text-slate-500">No approved class results for this period.</td></tr>}
                    </tbody>
                </table>
            </div>
        </Panel>

        {classId && <Panel title={`Student ranking · ${selectedClass?.className || ''}`}
            description={`Ordered by the approved system rank · pass mark ${results.passMarkThreshold ?? '—'}%`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <button type="button" onClick={() => setShowRanking((visible) => !visible)}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white">
                    {showRanking ? <RefreshCw size={14} /> : <ListOrdered size={14} />}
                    {showRanking ? 'Hide student list' : 'Show ranked student list'}
                </button>
                <button type="button" onClick={downloadRanking} disabled={!rankingRows.length}
                    className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-bold text-blue-800 disabled:opacity-50">
                    <Download size={14} /> Download CSV
                </button>
            </div>
            {showRanking && <RankingTable rows={rankingRows} loading={loadingResults} />}
        </Panel>}
    </section>;
}

function MetricCard({ title, value, detail, icon: Icon, selected, onClick, tone }) {
    const tones = {
        blue: 'border-blue-200 bg-blue-50 text-blue-950',
        green: 'border-emerald-200 bg-emerald-50 text-emerald-950',
        violet: 'border-violet-200 bg-violet-50 text-violet-950',
        amber: 'border-amber-200 bg-amber-50 text-amber-950',
    };
    return <button type="button" onClick={onClick} aria-pressed={selected}
        className={`rounded-2xl border p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${tones[tone]} ${selected ? 'ring-2 ring-blue-600 ring-offset-1' : ''}`}>
        <span className="flex items-center justify-between gap-2 text-xs font-bold">{title}<Icon size={18} /></span>
        <strong className="mt-2 block truncate font-display text-2xl font-extrabold">{value}</strong>
        <span className="mt-1 block text-[10px] opacity-70">{detail}</span>
    </button>;
}

function Panel({ title, description, children }) {
    return <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h3 className="font-display text-sm font-bold text-slate-800">{title}</h3>
        <p className="mt-1 text-[10px] text-slate-500">{description}</p>
        {children}
    </section>;
}

function TermTrendChart({ rows }) {
    const width = 460;
    const left = 44;
    const right = 18;
    const top = 18;
    const bottom = 36;
    const chartWidth = width - left - right;
    const chartHeight = 170 - top - bottom;
    const points = rows.map((row, index) => ({
        ...row,
        x: left + (rows.length === 1 ? chartWidth / 2 : (index * chartWidth) / Math.max(rows.length - 1, 1)),
        y: row.average == null ? null : top + ((100 - Number(row.average)) / 100) * chartHeight,
    }));
    return <ChartPair rows={rows.map((row) => ({ label: periods.find((item) => item.value === row.term)?.label || row.term, value: row.average ?? 0 }))}>
      <div className="mt-2">
        <svg viewBox={`0 0 ${width} 190`} role="img" aria-label="Average result for each approved term" className="h-52 w-full">
            {[0, 25, 50, 75, 100].map((value) => {
                const y = top + ((100 - value) / 100) * chartHeight;
                return <g key={value}><line x1={left} y1={y} x2={width - right} y2={y} stroke="#e2e8f0" />
                    <text x={left - 8} y={y + 3} textAnchor="end" fontSize="9" fill="#64748b">{value}%</text></g>;
            })}
            {points.slice(0, -1).map((point, index) => {
                const next = points[index + 1];
                if (point.y == null || next.y == null) return null;
                return <line key={point.term} x1={point.x} y1={point.y} x2={next.x} y2={next.y}
                    stroke="#1976d2" strokeWidth="3" strokeLinecap="round" />;
            })}
            {points.map((point) => <g key={point.term}>
                {point.y != null && <><circle cx={point.x} cy={point.y} r="5" fill="#1976d2" />
                    <text x={point.x} y={point.y - 10} textAnchor="middle" fontSize="10" fontWeight="700" fill="#17365d">{Number(point.average).toFixed(1)}%</text></>}
                <text x={point.x} y={170 - 7} textAnchor="middle" fontSize="10" fill="#475569">{periods.find((item) => item.value === point.term)?.label}</text>
            </g>)}
        </svg>
        {!rows.some((row) => row.average != null) && <p className="text-center text-xs text-slate-500">Approved term averages will appear here.</p>}
      </div>
    </ChartPair>;
}

function ClassPassChart({ rows, selectedId, onSelect }) {
    const width = Math.max(440, rows.length * 68);
    const top = 18;
    const height = 145;
    return <ChartPair rows={rows.map((row) => ({ label: row.className, passRate: row.passRate, color: String(row.classId) === String(selectedId) ? '#164e9b' : '#22a477' }))}>
      <div className="mt-2 overflow-x-auto">
        <svg viewBox={`0 0 ${width} 190`} role="img" aria-label="Student pass rate by class" className="h-52 min-w-full">
            {[0, 50, 100].map((value) => {
                const y = top + ((100 - value) / 100) * height;
                return <g key={value}><line x1="30" y1={y} x2={width - 10} y2={y} stroke="#e2e8f0" />
                    <text x="25" y={y + 3} textAnchor="end" fontSize="9" fill="#64748b">{value}%</text></g>;
            })}
            {rows.map((row, index) => {
                const x = 42 + index * 68;
                const barHeight = Math.max(0, Number(row.passRate) / 100 * height);
                const selected = String(row.classId) === String(selectedId);
                return <g key={row.classId} role="button" tabIndex="0" aria-label={`Select class ${row.className}`}
                    onClick={() => onSelect(row.classId)}
                    onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') onSelect(row.classId); }}
                    className="cursor-pointer">
                    <rect x={x} y={top + height - barHeight} width="34" height={barHeight}
                        rx="4" fill={selected ? '#164e9b' : '#22a477'} />
                    <text x={x + 17} y={top + height - barHeight - 5} textAnchor="middle" fontSize="8" fill="#334155">{Number(row.passRate).toFixed(0)}%</text>
                    <text x={x + 17} y={top + height + 17} textAnchor="middle" fontSize="8" fill="#475569">{shortLabel(row.className)}</text>
                </g>;
            })}
        </svg>
        {!rows.length && <p className="text-center text-xs text-slate-500">No class results to chart.</p>}
      </div>
    </ChartPair>;
}

function RankingTable({ rows, loading }) {
    if (loading) return <p role="status" className="text-xs text-slate-500">Loading ranked student results...</p>;
    return <div className="overflow-x-auto rounded-xl border border-slate-100">
        <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="bg-slate-50 text-[10px] uppercase text-slate-500"><tr>
                <th className="px-3 py-2">Rank</th><th className="px-3 py-2">Student</th>
                <th className="px-3 py-2">Admission no.</th><th className="px-3 py-2">Average</th><th className="px-3 py-2">Result</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">{rows.map((row) => <tr key={row.studentId}>
                <td className="px-3 py-2 font-bold">{row.rank}</td><td className="px-3 py-2 font-semibold">{row.fullName}</td>
                <td className="px-3 py-2">{row.admissionNumber}</td><td className="px-3 py-2">{Number(row.average).toFixed(2)}%</td>
                <td className={`px-3 py-2 font-bold ${row.passed ? 'text-emerald-700' : 'text-rose-700'}`}>{row.passed ? 'Passed' : 'Below pass mark'}</td>
            </tr>)}
            {!rows.length && <tr><td colSpan="5" className="px-3 py-8 text-center text-slate-500">No approved student ranking for this class and period.</td></tr>}
            </tbody>
        </table>
    </div>;
}

function csvCell(value) {
    return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

function safeFileName(value) {
    return String(value || 'results').trim().replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase();
}

function shortLabel(value) {
    return String(value || '').length > 9 ? `${String(value).slice(0, 8)}…` : value;
}
