import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, RefreshCw, Save, Wifi, WifiOff } from 'lucide-react';
import { io } from 'socket.io-client';
import api, { API_ORIGIN } from '../lib/api';
import { listPendingMarks, removePendingMark, savePendingMark } from '../lib/gradingOfflineStore';
import TablePaginationControls from './TablePagination';
import useTablePagination from './useTablePagination';

const TERMS = [
    { value: 'TERM_1', label: 'Term 1' },
    { value: 'TERM_2', label: 'Term 2' },
    { value: 'TERM_3', label: 'Term 3' },
];

export default function AcademicYearGrading({ role }) {
    const [years, setYears] = useState([]);
    const [classes, setClasses] = useState([]);
    const [subjects, setSubjects] = useState([]);
    const [gradebook, setGradebook] = useState({ assessments: [], students: [], locked: false });
    const [termResults, setTermResults] = useState([]);
    const [termResultScope, setTermResultScope] = useState('');
    const [annualResults, setAnnualResults] = useState([]);
    const [yearId, setYearId] = useState('');
    const [classId, setClassId] = useState('');
    const [subjectId, setSubjectId] = useState('');
    const [term, setTerm] = useState('TERM_1');
    const [assessmentId, setAssessmentId] = useState('');
    const [assessmentForm, setAssessmentForm] = useState({ name: '', type: 'CAT1', maxMarks: '100', weightPercentage: '' });
    const [passMarkThreshold, setPassMarkThreshold] = useState('50');
    const [connected, setConnected] = useState(false);
    const [pendingCount, setPendingCount] = useState(0);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const socketRef = useRef(null);
    const timersRef = useRef(new Map());
    const roomRef = useRef('');
    const dosRole = role === 'dos' || role === 'school_admin' || role === 'school_director';
    const applyGradebook = useCallback((data) => {
        setGradebook(data);
        setAssessmentId((current) => data.assessments.some((assessment) => String(assessment.id) === current)
            ? current
            : String(data.assessments[0]?.id || ''));
    }, []);
    const fetchGradebook = useCallback((signal) => api.get('/grading/gradebook', {
        params: { classId, subjectId, academicYearId: yearId, term },
        signal,
    }), [classId, subjectId, term, yearId]);
    const loadGradebook = useCallback(async (signal) => {
        if (!classId || !subjectId || !yearId) return;
        try {
            const { data } = await fetchGradebook(signal);
            if (signal?.aborted) return;
            applyGradebook(data);
            setError('');
        } catch (requestError) {
            if (!signal?.aborted) setError(requestError.response?.data?.error || 'Unable to load the gradebook.');
        }
    }, [applyGradebook, classId, fetchGradebook, subjectId, yearId]);
    const chosenAssessment = useMemo(
        () => gradebook.assessments.find((assessment) => String(assessment.id) === String(assessmentId)),
        [assessmentId, gradebook.assessments],
    );

    const refreshPendingCount = useCallback(async () => {
        try {
            setPendingCount((await listPendingMarks()).length);
        } catch (storeError) {
            setError(storeError.message);
        }
    }, []);

    const transmitMark = useCallback(async (mark) => {
        await savePendingMark(mark);
        await refreshPendingCount();
        const socket = socketRef.current;
        if (!socket?.connected) return;
        socket.emit('save_mark', mark, async (response) => {
            if (response?.ok) {
                await removePendingMark(mark.requestId);
                await refreshPendingCount();
                setMessage(`Saved mark for ${mark.studentName}.`);
                setError('');
                return;
            }
            setError(response?.error || 'Mark remains queued until the connection is restored.');
        });
    }, [refreshPendingCount]);

    const flushPending = useCallback(async () => {
        const socket = socketRef.current;
        if (!socket?.connected) return;
        let pending;
        try {
            pending = await listPendingMarks();
        } catch (storeError) {
            setError(storeError.message);
            return;
        }
        for (const mark of pending) {
            socket.emit('save_mark', mark, async (response) => {
                if (response?.ok) {
                    await removePendingMark(mark.requestId);
                    await refreshPendingCount();
                } else if (response?.status === 409 || response?.status === 403 || response?.status === 404) {
                    setError(`${mark.studentName}: ${response.error} The unsaved mark remains on this device for review.`);
                }
            });
        }
    }, [refreshPendingCount]);

    useEffect(() => {
        let mounted = true;
        const token = localStorage.getItem('fkams_token');
        const socket = io(API_ORIGIN, { autoConnect: false, auth: { token }, transports: ['websocket', 'polling'] });
        socketRef.current = socket;
        socket.on('connect', () => {
            if (!mounted) return;
            setConnected(true);
            if (roomRef.current) socket.emit('join_gradebook', JSON.parse(roomRef.current));
            flushPending();
        });
        socket.on('disconnect', () => mounted && setConnected(false));
        socket.on('connect_error', (connectError) => {
            if (mounted) setError(connectError.message || 'Live grading connection is unavailable.');
        });
        socket.on('mark_saved', ({ mark }) => {
            if (!mounted || !mark) return;
            setGradebook((current) => ({
                ...current,
                students: current.students.map((student) => student.id === mark.studentId
                    ? {
                        ...student,
                        marks: [
                            ...student.marks.filter((existing) => existing.assessmentId !== mark.assessmentId),
                            { assessmentId: mark.assessmentId, marksObtained: mark.marksObtained },
                        ],
                    }
                    : student),
            }));
        });
        socket.connect();
        listPendingMarks()
            .then((pendingMarks) => setPendingCount(pendingMarks.length))
            .catch((storeError) => setError(storeError.message));
        const timers = timersRef.current;
        return () => {
            mounted = false;
            for (const timer of timers.values()) clearTimeout(timer);
            timers.clear();
            socket.disconnect();
            socketRef.current = null;
        };
    }, [flushPending, refreshPendingCount]);

    useEffect(() => {
        let mounted = true;
        Promise.all([
            api.get('/grading/years'),
            api.get('/grading/classes'),
            dosRole ? api.get('/grading/settings') : Promise.resolve({ data: { passMarkThreshold: 50 } }),
        ]).then(([yearResponse, classResponse, settingsResponse]) => {
            if (!mounted) return;
            const nextYears = yearResponse.data.years || [];
            const nextClasses = classResponse.data.classes || [];
            const initialYear = nextYears.find((year) => year.isCurrent) || nextYears[0];
            setYears(nextYears);
            setClasses(nextClasses);
            setYearId(String(initialYear?.id || ''));
            setClassId(String(nextClasses.find((classItem) => classItem.academicYear === initialYear?.name)?.id || ''));
            setPassMarkThreshold(String(settingsResponse.data.passMarkThreshold ?? 50));
        }).catch((requestError) => {
            if (mounted) setError(requestError.response?.data?.error || 'Unable to load grading years and classes.');
        }).finally(() => mounted && setLoading(false));
        return () => { mounted = false; };
    }, [dosRole]);

    useEffect(() => {
        if (!classId || !yearId) {
            return;
        }
        let mounted = true;
        api.get(`/grading/years/${yearId}/classes/${classId}/subjects`).then(({ data }) => {
            if (!mounted) return;
            setSubjects(data.subjects || []);
            setSubjectId((current) => data.subjects.some((subject) => String(subject.id) === current)
                ? current
                : String(data.subjects[0]?.id || ''));
        }).catch((requestError) => mounted && setError(requestError.response?.data?.error || 'Unable to load assigned subjects.'));
        return () => { mounted = false; };
    }, [classId, yearId]);

    useEffect(() => {
        if (!classId || !subjectId || !yearId) return undefined;
        const controller = new AbortController();
        fetchGradebook(controller.signal).then(({ data }) => {
            if (controller.signal.aborted) return;
            applyGradebook(data);
            setError('');
        }).catch((requestError) => {
            if (!controller.signal.aborted) setError(requestError.response?.data?.error || 'Unable to load the gradebook.');
        });
        return () => controller.abort();
    }, [applyGradebook, classId, fetchGradebook, subjectId, yearId]);

    useEffect(() => {
        const socket = socketRef.current;
        if (!socket?.connected || !classId || !subjectId) return;
        const nextRoom = JSON.stringify({ classId: Number(classId), subjectId: Number(subjectId) });
        roomRef.current = nextRoom;
        socket.emit('join_gradebook', JSON.parse(nextRoom), (response) => {
            if (!response?.ok) setError(response?.error || 'Unable to join live gradebook.');
        });
    }, [classId, subjectId, connected]);

    useEffect(() => {
        if (!dosRole || !classId || !yearId) {
            return;
        }
        api.get('/grading/annual-results', { params: { classId, academicYearId: yearId } })
            .then(({ data }) => setAnnualResults(data.results || []))
            .catch((requestError) => {
                if (requestError.response?.status !== 404) setError(requestError.response?.data?.error || 'Unable to load annual results.');
            });
    }, [classId, dosRole, yearId]);

    useEffect(() => {
        if (!dosRole || !classId || !yearId) return;
        const scope = `${yearId}:${classId}:${term}`;
        api.get('/grading/term-results', { params: { classId, academicYearId: yearId, term } })
            .then(({ data }) => {
                setTermResults(data.results || []);
                setTermResultScope(scope);
            })
            .catch((requestError) => setError(requestError.response?.data?.error || 'Unable to load term rankings.'));
    }, [classId, dosRole, term, yearId]);

    const saveCell = useCallback((student, value) => {
        if (!chosenAssessment || value === '' || !Number.isFinite(Number(value))) return;
        const markValue = Number(value);
        if (markValue < 0 || markValue > Number(chosenAssessment.maxMarks)) {
            setError(`Mark must be between 0 and ${chosenAssessment.maxMarks}.`);
            return;
        }
        if (value !== '') {
            setGradebook((current) => ({
                ...current,
                students: current.students.map((row) => row.id === student.id
                    ? {
                        ...row,
                        marks: [
                            ...row.marks.filter((mark) => mark.assessmentId !== Number(chosenAssessment?.id)),
                            { assessmentId: Number(chosenAssessment?.id), marksObtained: value },
                        ],
                    }
                    : row),
            }));
        }
        const key = `${student.id}:${chosenAssessment.id}`;
        const previousTimer = timersRef.current.get(key);
        if (previousTimer) clearTimeout(previousTimer);
        const mark = {
            requestId: crypto.randomUUID(),
            studentId: student.id,
            studentName: student.fullName,
            assessmentId: chosenAssessment.id,
            marksObtained: markValue,
            classId: Number(classId),
            subjectId: Number(subjectId),
        };
        timersRef.current.set(key, setTimeout(() => {
            timersRef.current.delete(key);
            transmitMark(mark).catch((storeError) => setError(storeError.message));
        }, 1500));
    }, [chosenAssessment, classId, subjectId, transmitMark]);

    const saveCellImmediately = useCallback((student, value) => {
        const key = `${student.id}:${chosenAssessment?.id}`;
        const timer = timersRef.current.get(key);
        if (timer) clearTimeout(timer);
        timersRef.current.delete(key);
        if (value !== '') {
            const markValue = Number(value);
            if (!Number.isFinite(markValue) || !chosenAssessment
                || markValue < 0 || markValue > Number(chosenAssessment.maxMarks)) {
                setError(`Enter a mark from 0 to ${chosenAssessment?.maxMarks || 'the assessment maximum'}.`);
                return;
            }
            const mark = {
                requestId: crypto.randomUUID(),
                studentId: student.id,
                studentName: student.fullName,
                assessmentId: chosenAssessment.id,
                marksObtained: markValue,
                classId: Number(classId),
                subjectId: Number(subjectId),
            };
            transmitMark(mark).catch((storeError) => setError(storeError.message));
        }
    }, [chosenAssessment, classId, subjectId, transmitMark]);

    const createAssessment = async (event) => {
        event.preventDefault();
        setBusy(true);
        try {
            await api.post('/grading/assessments', {
                ...assessmentForm,
                classId: Number(classId),
                subjectId: Number(subjectId),
                academicYearId: Number(yearId),
                term,
            });
            setAssessmentForm((current) => ({ ...current, name: '', weightPercentage: '' }));
            setMessage('Assessment created.');
            await loadGradebook();
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to create assessment.');
        } finally {
            setBusy(false);
        }
    };

    const approveTerm = async () => {
        const termLabel = TERMS.find((item) => item.value === term)?.label || term;
        if (!window.confirm(`Approve ${termLabel} for this class? Approved marks will be locked.`)) return;
        setBusy(true);
        try {
            const { data } = await api.post('/grading/approve-term', {
                classId: Number(classId), academicYearId: Number(yearId), term,
            });
            setMessage(`${data.message} ${data.approvedStudents} students ranked.`);
            if (data.reportGeneration?.warning) setError(data.reportGeneration.warning);
            await loadGradebook();
            const { data: termData } = await api.get('/grading/term-results', {
                params: { classId, academicYearId: yearId, term },
            });
            setTermResults(termData.results || []);
            setTermResultScope(`${yearId}:${classId}:${term}`);
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to approve term.');
        } finally {
            setBusy(false);
        }
    };

    const processAnnual = async () => {
        if (!window.confirm('Process annual averages, ranks and promotion outcomes for all students in this class?')) return;
        setBusy(true);
        try {
            const { data } = await api.post('/grading/process-annual-results', {
                classId: Number(classId), academicYearId: Number(yearId),
            });
            setMessage(`${data.message} ${data.processedStudents} students processed.`);
            if (data.reportGeneration?.warning) setError(data.reportGeneration.warning);
            const { data: results } = await api.get('/grading/annual-results', {
                params: { classId, academicYearId: yearId },
            });
            setAnnualResults(results.results || []);
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to process annual results.');
        } finally {
            setBusy(false);
        }
    };

    const updateThreshold = async (event) => {
        event.preventDefault();
        try {
            await api.put('/grading/settings', { passMarkThreshold: Number(passMarkThreshold) });
            setMessage('School pass mark threshold saved.');
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to save pass mark threshold.');
        }
    };

    const updateCoefficient = async (event) => {
        event.preventDefault();
        const coefficient = Number(new FormData(event.currentTarget).get('coefficient'));
        if (!selectedSubject || !Number.isFinite(coefficient) || coefficient <= 0 || coefficient > 100) {
            setError('Subject coefficient must be greater than 0 and no more than 100.');
            return;
        }
        try {
            await api.put(`/grading/subjects/${selectedSubject.id}/coefficient`, { coefficient });
            setSubjects((current) => current.map((subject) => subject.id === selectedSubject.id ? { ...subject, coefficient } : subject));
            setMessage(`${selectedSubject.name} coefficient saved.`);
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to save subject coefficient.');
        }
    };

    const downloadReports = async (termValue) => {
        try {
            const { data } = await api.get('/grading/reports/download.zip', {
                params: { classId, academicYearId: yearId, term: termValue },
                responseType: 'blob',
            });
            const url = URL.createObjectURL(data);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = `class-reports-${termValue.toLowerCase()}.zip`;
            anchor.click();
            URL.revokeObjectURL(url);
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to download report cards.');
        }
    };

    const generateReports = async (termValue) => {
        setBusy(true);
        try {
            const { data } = await api.post('/grading/reports/generate', {
                classId: Number(classId), academicYearId: Number(yearId), term: termValue,
            });
            setMessage(data.message);
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to queue report cards.');
        } finally {
            setBusy(false);
        }
    };

    const selectedClass = classes.find((item) => String(item.id) === classId);
    const selectedYear = years.find((item) => String(item.id) === yearId);
    const classesForYear = classes.filter((item) => item.academicYear === selectedYear?.name);
    const selectedSubject = subjects.find((item) => String(item.id) === subjectId);
    const selectedMarks = useMemo(() => new Map(
        gradebook.students.map((student) => [
            student.id,
            student.marks.find((mark) => mark.assessmentId === Number(assessmentId))?.marksObtained ?? '',
        ]),
    ), [assessmentId, gradebook.students]);
    const visibleTermResults = termResultScope === `${yearId}:${classId}:${term}` ? termResults : [];
    const termResultsPagination = useTablePagination(visibleTermResults.length);
    const visibleTermResultRows = visibleTermResults.slice(termResultsPagination.startIndex, termResultsPagination.endIndex);
    const annualResultsPagination = useTablePagination(annualResults.length);
    const visibleAnnualResultRows = annualResults.slice(annualResultsPagination.startIndex, annualResultsPagination.endIndex);

    if (loading) return <div className="rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-600">Loading academic grading...</div>;
    return <div className="space-y-5">
        <section className="rounded-3xl bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] p-6 text-white shadow-xl">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div><p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-200">Academic year grading</p>
                    <h2 className="mt-2 font-display text-2xl font-bold sm:text-3xl">Term marks, approvals and annual results</h2></div>
                <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-2 text-xs font-bold">
                    {connected ? <Wifi size={16} /> : <WifiOff size={16} />}
                    {connected ? 'Live connection' : 'Offline / reconnecting'}
                    {pendingCount > 0 && <span>· {pendingCount} pending</span>}
                </p>
            </div>
        </section>

        {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</div>}
        {message && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">{message}</div>}

        <section className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-4">
            <Select label="Academic year" value={yearId} onChange={(event) => {
                const nextYearId = event.target.value;
                const nextYear = years.find((year) => String(year.id) === nextYearId);
                setYearId(nextYearId);
                setClassId(String(classes.find((classItem) => classItem.academicYear === nextYear?.name)?.id || ''));
                setSubjectId('');
                setSubjects([]);
                setGradebook({ assessments: [], students: [], locked: false });
            }}>
                {years.map((year) => <option key={year.id} value={year.id}>{year.name}{year.isCurrent ? ' · Current' : ''}</option>)}
            </Select>
            <Select label="Class" value={classId} onChange={(event) => {
                setClassId(event.target.value);
                setSubjectId('');
                setSubjects([]);
                setGradebook({ assessments: [], students: [], locked: false });
            }}>
                <option value="">Select class</option>
                {classesForYear.map((classItem) => <option key={classItem.id} value={classItem.id}>{classItem.name}</option>)}
            </Select>
            <Select label="Term" value={term} onChange={(event) => setTerm(event.target.value)}>
                {TERMS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </Select>
            <Select label="Subject" value={subjectId} onChange={(event) => setSubjectId(event.target.value)}>
                <option value="">Select subject</option>
                {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name} · coefficient {subject.coefficient}</option>)}
            </Select>
        </section>

        {dosRole && <section className="grid gap-4 lg:grid-cols-[1fr_auto]">
            <form onSubmit={updateThreshold} className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4">
                <label className="text-sm font-bold text-slate-700">Promotion pass mark (%)
                    <input type="number" min="0" max="100" step="0.01" value={passMarkThreshold}
                        onChange={(event) => setPassMarkThreshold(event.target.value)}
                        className="mt-1 block w-40 rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal" />
                </label>
                <button className="inline-flex items-center gap-2 rounded-lg bg-cyan-700 px-4 py-2 text-sm font-bold text-white"><Save size={15} /> Save threshold</button>
            </form>
            <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-4">
                <button disabled={busy || gradebook.locked || !classId || !yearId}
                    onClick={approveTerm} className="rounded-lg bg-cyan-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                    Approve term
                </button>
                <button disabled={busy || term !== 'TERM_3' || !classId || !yearId}
                    onClick={processAnnual} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                    Process annual results
                </button>
            </div>
        </section>}

        {dosRole && selectedSubject && <form onSubmit={updateCoefficient} className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <label className="text-sm font-bold text-slate-700">{selectedSubject.name} coefficient
                <input name="coefficient" type="number" min="0.01" max="100" step="0.01" required
                    defaultValue={selectedSubject.coefficient}
                    key={`${selectedSubject.id}-${selectedSubject.coefficient}`}
                    className="mt-1 block w-40 rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal" />
            </label>
            <button className="rounded-lg border border-cyan-200 px-4 py-2 text-sm font-bold text-cyan-800">Save coefficient</button>
        </form>}

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
                <div><h3 className="font-display text-lg font-bold text-slate-800">Marks entry</h3>
                    <p className="text-sm text-slate-500">{selectedClass?.name || 'Select class'} · {selectedSubject?.name || 'Select subject'} · {TERMS.find((item) => item.value === term)?.label}</p></div>
                <div className="flex items-center gap-2">
                    <button onClick={() => loadGradebook()} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-600"><RefreshCw size={15} /> Refresh</button>
                    {gradebook.locked && <span className="rounded-full bg-amber-100 px-3 py-2 text-xs font-bold text-amber-800">Approved · locked</span>}
                </div>
            </div>
            {classId && subjectId && yearId && <form onSubmit={createAssessment} className="grid gap-2 border-b border-slate-100 bg-slate-50 p-4 sm:grid-cols-[1.2fr_0.7fr_0.7fr_0.7fr_auto]">
                <input required maxLength="120" placeholder="Assessment name" value={assessmentForm.name}
                    onChange={(event) => setAssessmentForm((current) => ({ ...current, name: event.target.value }))}
                    className="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                <Select label="Type" value={assessmentForm.type} onChange={(event) => setAssessmentForm((current) => ({ ...current, type: event.target.value }))} compact>
                    <option value="CAT1">CAT 1</option><option value="CAT2">CAT 2</option><option value="EXAM">Exam</option>
                </Select>
                <input required min="0.01" step="0.01" type="number" placeholder="Maximum mark" value={assessmentForm.maxMarks}
                    onChange={(event) => setAssessmentForm((current) => ({ ...current, maxMarks: event.target.value }))}
                    className="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                <input required min="0.01" max="100" step="0.01" type="number" placeholder="Weight %" value={assessmentForm.weightPercentage}
                    onChange={(event) => setAssessmentForm((current) => ({ ...current, weightPercentage: event.target.value }))}
                    className="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                <button disabled={busy || gradebook.locked} className="rounded-lg bg-cyan-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Add assessment</button>
            </form>}
            <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr><th className="px-4 py-3">#</th><th className="px-4 py-3">Student</th><th className="px-4 py-3">Admission no.</th>
                            <th className="px-4 py-3">Mark{chosenAssessment ? ` / ${chosenAssessment.maxMarks}` : ''}</th><th className="px-4 py-3">Sync</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {gradebook.students.map((student, index) => <tr key={student.id}>
                            <td className="px-4 py-3">{index + 1}</td><td className="px-4 py-3 font-semibold">{student.fullName}</td>
                            <td className="px-4 py-3 text-slate-500">{student.admissionNumber}</td>
                            <td className="px-4 py-3"><input type="number" min="0" max={chosenAssessment?.maxMarks} step="0.01"
                                disabled={!chosenAssessment || gradebook.locked} value={selectedMarks.get(student.id) ?? ''}
                                onChange={(event) => saveCell(student, event.target.value)}
                                onBlur={(event) => saveCellImmediately(student, event.target.value)}
                                aria-label={`${student.fullName} mark`}
                                className="w-32 rounded-lg border border-slate-200 px-3 py-2 disabled:bg-slate-100" /></td>
                            <td className="px-4 py-3 text-xs text-slate-500">{connected ? 'Live' : 'Saved on device if entered'}</td>
                        </tr>)}
                        {!gradebook.students.length && <tr><td colSpan="5" className="px-4 py-10 text-center text-slate-500">
                            {subjects.length ? 'No active students are enrolled in this class.' : 'Select a class and subject with an assignment.'}
                        </td></tr>}
                    </tbody>
                </table>
            </div>
        </section>

        {dosRole && <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
                <div><h3 className="font-display text-lg font-bold text-slate-800">{TERMS.find((item) => item.value === term)?.label} results</h3></div>
                <div className="flex flex-wrap gap-2">
                    {gradebook.locked && <button onClick={() => generateReports(term)} disabled={busy}
                        className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 disabled:opacity-50">Generate term PDFs</button>}
                    {visibleTermResults.length > 0 && <button onClick={() => downloadReports(term)}
                        className="inline-flex items-center gap-2 rounded-lg bg-cyan-700 px-3 py-2 text-sm font-bold text-white"><Download size={15} /> Download ZIP</button>}
                </div>
            </div>
            <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>
                        <th className="px-4 py-3">Rank</th><th className="px-4 py-3">Student</th><th className="px-4 py-3">Weighted total</th><th className="px-4 py-3">Average</th>
                    </tr></thead>
                    <tbody className="divide-y divide-slate-100">{visibleTermResultRows.map((result) => <tr key={result.studentId}>
                        <td className="px-4 py-3 font-bold">{result.rank}</td><td className="px-4 py-3">{result.fullName}</td>
                        <td className="px-4 py-3">{Number(result.totalMarks).toFixed(2)}</td><td className="px-4 py-3 font-bold">{Number(result.average).toFixed(2)}%</td>
                    </tr>)}
                    {!visibleTermResults.length && <tr><td colSpan="4" className="px-4 py-8 text-center text-slate-500">Term rankings appear after approval.</td></tr>}</tbody>
                </table>
            </div>
            <TablePaginationControls pagination={termResultsPagination} />
        </section>}

        {dosRole && <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
                <div><h3 className="font-display text-lg font-bold text-slate-800">Annual results</h3></div>
                <div className="flex flex-wrap gap-2">
                    {term === 'TERM_3' && <button onClick={() => generateReports('ANNUAL')} disabled={busy || !annualResults.length}
                        className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 disabled:opacity-50">Generate annual PDFs</button>}
                    {annualResults.length > 0 && <button onClick={() => downloadReports('ANNUAL')}
                        className="inline-flex items-center gap-2 rounded-lg bg-cyan-700 px-3 py-2 text-sm font-bold text-white"><Download size={15} /> Download ZIP</button>}
                </div>
            </div>
            <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>
                        <th className="px-4 py-3">Rank</th><th className="px-4 py-3">Student</th><th className="px-4 py-3">Term 1</th>
                        <th className="px-4 py-3">Term 2</th><th className="px-4 py-3">Term 3</th><th className="px-4 py-3">Annual</th><th className="px-4 py-3">Outcome</th>
                    </tr></thead>
                    <tbody className="divide-y divide-slate-100">{visibleAnnualResultRows.map((result) => <tr key={result.studentId}>
                        <td className="px-4 py-3 font-bold">{result.annualRank}</td><td className="px-4 py-3">{result.fullName}</td>
                        <td className="px-4 py-3">{Number(result.term1Average).toFixed(2)}%</td>
                        <td className="px-4 py-3">{Number(result.term2Average).toFixed(2)}%</td>
                        <td className="px-4 py-3">{Number(result.term3Average).toFixed(2)}%</td>
                        <td className="px-4 py-3 font-bold">{Number(result.annualAverage).toFixed(2)}%</td>
                        <td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-xs font-bold ${result.outcome === 'PROMOTED' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>{result.outcome}</span></td>
                    </tr>)}
                    {!annualResults.length && <tr><td colSpan="7" className="px-4 py-8 text-center text-slate-500">Annual results appear after Term 3 is approved and annual processing is complete.</td></tr>}</tbody>
                </table>
            </div>
            <TablePaginationControls pagination={annualResultsPagination} />
        </section>}
    </div>;
}

function Select({ label, value, onChange, children, compact = false }) {
    return <label className={compact ? 'block' : 'block text-xs font-bold text-slate-600'}>
        <span className={compact ? 'sr-only' : 'mb-1 block'}>{label}</span>
        <select value={value} onChange={onChange} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal">
            {children}
        </select>
    </label>;
}
