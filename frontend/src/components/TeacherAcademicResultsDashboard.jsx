import { useEffect, useMemo, useState } from 'react';
import { Download, GraduationCap, LoaderCircle, TrendingUp, Trophy, Users } from 'lucide-react';
import api from '../lib/api';

const terms = [
    { value: 'TERM_1', label: 'Term 1' },
    { value: 'TERM_2', label: 'Term 2' },
    { value: 'TERM_3', label: 'Term 3' },
    { value: 'ANNUAL', label: 'Annual' },
];

const termValues = terms.slice(0, 3).map(({ value }) => value);

export default function TeacherAcademicResultsDashboard() {
    const [years, setYears] = useState([]);
    const [classes, setClasses] = useState([]);
    const [subjects, setSubjects] = useState([]);
    const [yearId, setYearId] = useState('');
    const [classId, setClassId] = useState('');
    const [subjectId, setSubjectId] = useState('');
    const [period, setPeriod] = useState('TERM_1');
    const [termBooks, setTermBooks] = useState({});
    const [passMark, setPassMark] = useState(50);
    const [loadingSetup, setLoadingSetup] = useState(true);
    const [loadedSubjectsKey, setLoadedSubjectsKey] = useState('');
    const [loadedResultsKey, setLoadedResultsKey] = useState('');
    const [error, setError] = useState('');

    useEffect(() => {
        let mounted = true;
        Promise.all([
            api.get('/grading/years'),
            api.get('/grading/classes'),
            api.get('/grading/settings'),
        ]).then(([yearResponse, classResponse, settingsResponse]) => {
            if (!mounted) return;
            const availableYears = yearResponse.data.years || [];
            setYears(availableYears);
            setClasses(classResponse.data.classes || []);
            setYearId(String(availableYears.find((year) => year.isCurrent)?.id || availableYears[0]?.id || ''));
            setPassMark(Number(settingsResponse.data.passMarkThreshold ?? 50));
        }).catch((requestError) => {
            if (mounted) setError(requestError.response?.data?.error || 'Unable to load your assigned classes and academic years.');
        }).finally(() => mounted && setLoadingSetup(false));
        return () => { mounted = false; };
    }, []);

    const year = years.find((item) => String(item.id) === yearId);
    const yearClasses = useMemo(
        () => classes.filter((item) => item.academicYear === year?.name),
        [classes, year?.name],
    );
    const selectedClass = yearClasses.find((item) => String(item.id) === classId);
    const selectedSubject = subjects.find((item) => String(item.id) === subjectId);
    const subjectsRequestKey = `${yearId}:${classId}`;
    const resultsRequestKey = `${yearId}:${classId}:${subjectId}`;
    const loadingSubjects = Boolean(yearId && classId && loadedSubjectsKey !== subjectsRequestKey);
    const loadingResults = Boolean(yearId && classId && subjectId && loadedResultsKey !== resultsRequestKey);

    useEffect(() => {
        if (!yearId || !classId) {
            return undefined;
        }
        let mounted = true;
        api.get(`/grading/years/${yearId}/classes/${classId}/subjects`).then(({ data }) => {
            if (!mounted) return;
            const assignedSubjects = data.subjects || [];
            setSubjects(assignedSubjects);
            setSubjectId((current) => assignedSubjects.some((subject) => String(subject.id) === current)
                ? current
                : String(assignedSubjects[0]?.id || ''));
            setError('');
        }).catch((requestError) => {
            if (mounted) setError(requestError.response?.data?.error || 'Unable to load your assigned subjects.');
        }).finally(() => mounted && setLoadedSubjectsKey(subjectsRequestKey));
        return () => { mounted = false; };
    }, [classId, subjectsRequestKey, yearId]);

    useEffect(() => {
        if (!yearId || !classId || !subjectId) {
            return undefined;
        }
        let mounted = true;
        Promise.all(termValues.map(async (term) => {
            const { data } = await api.get('/grading/gradebook', {
                params: { classId, subjectId, academicYearId: yearId, term },
            });
            return [term, data];
        })).then((entries) => {
            if (!mounted) return;
            setTermBooks(Object.fromEntries(entries));
            setError('');
        }).catch((requestError) => {
            if (mounted) setError(requestError.response?.data?.error || 'Unable to load approved results for this assignment.');
        }).finally(() => mounted && setLoadedResultsKey(resultsRequestKey));
        return () => { mounted = false; };
    }, [classId, resultsRequestKey, subjectId, yearId]);

    const displayedResults = useMemo(() => {
        if (period === 'ANNUAL') {
            const approvedTerms = termValues.map((termName) => termBooks[termName]);
            if (approvedTerms.some((book) => !book?.locked)) return [];
            const studentIds = [...new Set(approvedTerms.flatMap((book) => book.students.map((student) => student.id)))];
            return studentIds.map((studentId) => {
                const termStudents = approvedTerms.map((book) => book.students.find((row) => row.id === studentId));
                const student = termStudents.find(Boolean);
                const averages = approvedTerms.map((book, index) => (
                    termStudents[index] ? calculateSubjectAverage(termStudents[index], book) : null
                ));
                if (averages.some((average) => average === null)) return null;
                return {
                    studentId,
                    fullName: student.fullName,
                    admissionNumber: student.admissionNumber,
                    average: roundTwo(averages.reduce((sum, average) => sum + average, 0) / 3),
                };
            }).filter(Boolean).sort((a, b) => b.average - a.average || a.fullName.localeCompare(b.fullName));
        }
        const book = termBooks[period];
        if (!book?.locked) return [];
        return (book.students || []).map((student) => ({
            studentId: student.id,
            fullName: student.fullName,
            admissionNumber: student.admissionNumber,
            average: calculateSubjectAverage(student, book),
        })).filter((student) => student.average !== null)
            .sort((a, b) => b.average - a.average || a.fullName.localeCompare(b.fullName));
    }, [period, termBooks]);

    const rankedResults = useMemo(() => {
        return displayedResults.map((student, index) => {
            const previousAverage = displayedResults[index - 1]?.average;
            const rank = index > 0 && student.average === previousAverage
                ? index
                : index + 1;
            return { ...student, rank, passed: student.average >= passMark };
        });
    }, [displayedResults, passMark]);
    const classAverage = rankedResults.length
        ? roundTwo(rankedResults.reduce((sum, student) => sum + student.average, 0) / rankedResults.length)
        : null;
    const passed = rankedResults.filter((student) => student.passed).length;
    const passRate = rankedResults.length ? (passed / rankedResults.length) * 100 : 0;
    const trend = termValues.map((termName) => {
        const book = termBooks[termName];
        if (!book?.locked) return { term: termName, average: null };
        const scores = (book.students || []).map((student) => calculateSubjectAverage(student, book))
            .filter((average) => average !== null);
        return {
            term: termName,
            average: scores.length ? roundTwo(scores.reduce((sum, score) => sum + score, 0) / scores.length) : null,
        };
    });
    const annualReady = termValues.every((termName) => termBooks[termName]?.locked);
    const noAssignments = !loadingSetup && !yearClasses.length;

    const downloadRanking = () => {
        if (!rankedResults.length || !selectedClass || !selectedSubject) return;
        const rows = [
            ['Rank', 'Student name', 'Admission number', 'Average (%)', 'Result'],
            ...rankedResults.map((student) => [
                student.rank, student.fullName, student.admissionNumber,
                student.average.toFixed(2), student.passed ? 'Passed' : 'Below pass mark',
            ]),
        ];
        const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
        const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `ranking-${safeFileName(selectedClass.name)}-${safeFileName(selectedSubject.name)}-${safeFileName(period)}.csv`;
        anchor.click();
        URL.revokeObjectURL(url);
    };

    return <section className="space-y-4 rounded-2xl border border-emerald-100 bg-[#f5f9fc] p-3 sm:p-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
            <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-700">Assigned academic results</p>
                <h2 className="mt-1 font-display text-xl font-extrabold text-[#102e58]">My students’ results</h2>
                <p className="mt-1 text-xs text-slate-500">Only your assigned classes and subjects · approved terms</p>
            </div>
            <div className="flex flex-wrap gap-2">
                <Select label="Academic year" value={yearId} disabled={loadingSetup || !years.length}
                    onChange={(value) => { setYearId(value); setClassId(''); setSubjects([]); setSubjectId(''); setTermBooks({}); }}>
                    {years.map((item) => <option key={item.id} value={item.id}>{item.name}{item.isCurrent ? ' · Current' : ''}</option>)}
                </Select>
                <Select label="Class" value={classId} disabled={loadingSetup || !yearClasses.length}
                    onChange={(value) => { setClassId(value); setSubjects([]); setSubjectId(''); setTermBooks({}); }}>
                    <option value="">Select class</option>
                    {yearClasses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </Select>
                <Select label="Subject" value={subjectId} disabled={loadingSubjects || !subjects.length}
                    onChange={(value) => { setSubjectId(value); setTermBooks({}); }}>
                    <option value="">Select subject</option>
                    {subjects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </Select>
                <Select label="Period" value={period} disabled={!annualReady && period === 'ANNUAL'}
                    onChange={setPeriod}>
                    {terms.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </Select>
            </div>
        </header>

        {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
        {(loadingSetup || loadingSubjects || loadingResults) && <p role="status" className="flex items-center gap-2 text-xs text-slate-500">
            <LoaderCircle size={15} className="animate-spin" /> Loading your assigned academic results...
        </p>}
        {noAssignments && <p className="rounded-xl bg-white p-4 text-sm text-slate-600">No assigned classes are available for this academic year.</p>}
        {!loadingResults && !error && !noAssignments && classId && subjectId && !rankedResults.length && (
            <p className="rounded-xl bg-white p-4 text-sm text-slate-600">
                {period === 'ANNUAL' && !annualReady
                    ? 'Annual results will appear after all three terms are approved.'
                    : 'No approved results are available for this class and subject in the selected period.'}
            </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric icon={Users} label="Students with results" value={rankedResults.length} detail={periodLabel(period)} />
            <Metric icon={TrendingUp} label="Subject average" value={classAverage === null ? '—' : `${classAverage.toFixed(1)}%`} detail={selectedSubject?.name || 'Assigned subject'} />
            <Metric icon={GraduationCap} label="Pass rate" value={`${passRate.toFixed(1)}%`} detail={`${passed} passed · pass mark ${passMark}%`} />
            <Metric icon={Trophy} label="Top student" value={rankedResults[0]?.fullName || '—'} detail={rankedResults[0] ? `${rankedResults[0].average.toFixed(1)}% · Rank 1` : 'No approved results'} />
        </div>

        <div className="rounded-xl border border-slate-100 bg-white p-4">
            <h3 className="text-sm font-bold text-slate-800">Subject performance by term</h3>
            <div className="mt-4 grid grid-cols-3 gap-3">
                {trend.map(({ term: termName, average }) => <div key={termName} className="space-y-2 text-center">
                    <div className="flex h-28 items-end justify-center rounded-lg bg-slate-50 px-3">
                        <div className="w-full max-w-16 rounded-t-md bg-emerald-500 transition-all"
                            style={{ height: `${average === null ? 0 : Math.max(4, average)}%` }}
                            role="img" aria-label={`${periodLabel(termName)} average ${average === null ? 'not approved' : `${average}%`} `} />
                    </div>
                    <p className="text-[11px] font-semibold text-slate-600">{periodLabel(termName)}</p>
                    <p className="text-xs font-bold text-slate-800">{average === null ? 'Not approved' : `${average.toFixed(1)}%`}</p>
                </div>)}
            </div>
        </div>

        <div className="rounded-xl border border-slate-100 bg-white p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h3 className="text-sm font-bold text-slate-800">Student ranking</h3>
                    <p className="mt-1 text-xs text-slate-500">{selectedClass?.name || 'Select a class'} · {selectedSubject?.name || 'Select an assigned subject'} · {periodLabel(period)}</p>
                </div>
                <button type="button" onClick={downloadRanking} disabled={!rankedResults.length}
                    className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-bold text-emerald-800 disabled:opacity-50">
                    <Download size={14} /> Download CSV
                </button>
            </div>
            <div className="overflow-x-auto rounded-lg border border-slate-100">
                <table className="w-full min-w-[560px] text-left text-xs">
                    <thead className="bg-slate-50 text-[10px] uppercase text-slate-500"><tr>
                        <th className="px-3 py-2">Rank</th><th className="px-3 py-2">Student</th>
                        <th className="px-3 py-2">Admission number</th><th className="px-3 py-2">Average</th><th className="px-3 py-2">Result</th>
                    </tr></thead>
                    <tbody className="divide-y divide-slate-100">
                        {rankedResults.map((student) => <tr key={student.studentId}>
                            <td className="px-3 py-2 font-bold">{student.rank}</td>
                            <td className="px-3 py-2 font-semibold">{student.fullName}</td>
                            <td className="px-3 py-2">{student.admissionNumber || '—'}</td>
                            <td className="px-3 py-2">{student.average.toFixed(2)}%</td>
                            <td className={`px-3 py-2 font-semibold ${student.passed ? 'text-emerald-700' : 'text-rose-700'}`}>{student.passed ? 'Passed' : 'Below pass mark'}</td>
                        </tr>)}
                        {!rankedResults.length && <tr><td colSpan="5" className="px-3 py-6 text-center text-slate-500">No approved student results to display.</td></tr>}
                    </tbody>
                </table>
            </div>
        </div>
    </section>;
}

function calculateSubjectAverage(student, gradebook) {
    if (!gradebook?.assessments?.length) return null;
    const marks = new Map((student.marks || []).map((mark) => [Number(mark.assessmentId), Number(mark.marksObtained)]));
    let weightedTotal = 0;
    let totalWeight = 0;
    for (const assessment of gradebook.assessments) {
        const score = marks.get(Number(assessment.id));
        const maximum = Number(assessment.maxMarks);
        const weight = Number(assessment.weightPercentage);
        if (!Number.isFinite(score) || !Number.isFinite(maximum) || maximum <= 0
            || !Number.isFinite(weight) || weight <= 0 || score < 0 || score > maximum) return null;
        weightedTotal += (score / maximum) * weight;
        totalWeight += weight;
    }
    return totalWeight ? roundTwo((weightedTotal / totalWeight) * 100) : null;
}

function roundTwo(value) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}

function periodLabel(value) {
    return terms.find((item) => item.value === value)?.label || value;
}

function safeFileName(value) {
    return String(value || '').replace(/[<>:"/\\|?*]/g, '-').replace(/\s+/g, '-').slice(0, 80) || 'results';
}

function csvCell(value) {
    return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

function Select({ label, value, disabled, onChange, children }) {
    return <label className="text-xs font-semibold text-slate-600">{label}
        <select aria-label={label} value={value} disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
            className="mt-1 block min-w-32 rounded-lg border border-slate-200 bg-white px-3 py-2 disabled:bg-slate-100">
            {children}
        </select>
    </label>;
}

function Metric({ icon: Icon, label, value, detail }) {
    return <article className="rounded-xl border border-slate-100 bg-white p-3 shadow-sm">
        <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-600">{label}</span>
            <Icon size={17} className="text-emerald-700" />
        </div>
        <strong className="mt-2 block truncate text-xl font-extrabold text-slate-900">{value}</strong>
        <p className="mt-1 truncate text-[10px] text-slate-500">{detail}</p>
    </article>;
}
