import { useCallback, useEffect, useState } from 'react';
import {
    ArrowLeft,
    Plus,
    FileText,
    Download,
    Loader,
    Trash2,
    Eye,
    Send,
    Save,
    AlertCircle,
    Maximize2,
    Minimize2,
    Sparkles
} from 'lucide-react';
import api from '../lib/api';
import { AI_ENGINE_URL } from '../lib/aiEngine';
import {
    default as ChooseQuestion
} from '../pages/typeQuestion/ChooseQuestion';
import FillInGapQuestion from '../pages/typeQuestion/FillInGapQuestion';
import MatchQuestion from '../pages/typeQuestion/MatchQuestion';
import DropAndDragQuestion from '../pages/typeQuestion/DropAndDragQuestion';
import ArrangeQuestion from '../pages/typeQuestion/ArrangeQuestion';

/**
 * UploadTestSidebar Component
 * Main interface for teachers to create, edit, and manage tests
 * Serves as the entry point for the test builder workflow
 */
export default function UploadTestSidebar({ t, onClose, classId, subjectId, fullPage = false, planTestId = null, initialTestId = null, deliveryMode = 'online', startWithNewTest = false, initialTitle = '' }) {
    const [drafts, setDrafts] = useState([]);
    const [selectedTest, setSelectedTest] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [showNewTestForm, setShowNewTestForm] = useState(fullPage || startWithNewTest);
    const [isExpanded, setIsExpanded] = useState(true);
    const [assignments, setAssignments] = useState([]);
    const [selectedClassId, setSelectedClassId] = useState(classId || '');
    const [selectedSubjectId, setSelectedSubjectId] = useState(subjectId || '');
    const [formData, setFormData] = useState({
        title: initialTitle,
        description: '',
        durationMinutes: 60,
        questionPlan: { choice: 0, fill: 0, match: 0, rearrange: 0, open: 0 }
    });

    const loadDrafts = useCallback(async () => {
        setLoading(true);
        try {
            const { data } = await api.get('/teacher/tests/drafts');
            setDrafts(data.drafts || []);
            setError('');
        } catch (err) {
            setError(err.response?.data?.error || 'Unable to load test drafts.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        api.get('/teacher/tests/drafts').then(({ data }) => {
            setDrafts(data.drafts || []);
            setError('');
        }).catch((err) => {
            setError(err.response?.data?.error || 'Unable to load test drafts.');
        }).finally(() => setLoading(false));
        api.get('/teacher/my-assignments').then(({ data }) => {
            const nextAssignments = data.assignments || [];
            setAssignments(nextAssignments);
            if (nextAssignments[0]) {
                setSelectedClassId((current) => current || String(nextAssignments[0].classId));
                setSelectedSubjectId((current) => current || String(nextAssignments[0].subjectId));
            }
        }).catch((err) => setError(err.response?.data?.error || 'Unable to load your class assignments.'));
    }, [loadDrafts]);

    useEffect(() => {
        if (!initialTestId) return undefined;
        let active = true;
        api.get(`/teacher/tests/${initialTestId}/draft`).then(({ data }) => {
            if (active) setSelectedTest({ ...data.test, planTestId, deliveryMode });
        }).catch((requestError) => {
            if (active) setError(requestError.response?.data?.error || 'Unable to open this test.');
        });
        return () => { active = false; };
    }, [initialTestId, planTestId, deliveryMode]);

    const availableSubjects = assignments.filter((item) => String(item.classId) === String(selectedClassId));
    const selectedAssignment = assignments.find((item) => String(item.classId) === String(selectedClassId) && String(item.subjectId) === String(selectedSubjectId));

    const handleCreateTest = async (e) => {
        e.preventDefault();
        if (!formData.title.trim()) {
            setError('Test title is required.');
            return;
        }
        if (!selectedAssignment) {
            setError('Select a class and subject that you are assigned to teach.');
            return;
        }

        setLoading(true);
        try {
            const { data } = await api.post('/teacher/tests/draft', {
                title: formData.title.trim(),
                description: formData.description.trim() || null,
                durationMinutes: Number(formData.durationMinutes),
                questionPlan: formData.questionPlan,
                classId: Number(selectedClassId),
                subjectId: Number(selectedSubjectId)
            });

            if (planTestId) {
                await api.post(`/teacher/plan-tests/${planTestId}/link`, {
                    testId: data.id,
                    deliveryMode,
                });
            }
            setSelectedTest({ ...data, questionPlan: formData.questionPlan, planTestId, deliveryMode });
            setDrafts([data, ...drafts]);
            setShowNewTestForm(false);
            setFormData({ title: '', description: '', durationMinutes: 60, questionPlan: { choice: 0, fill: 0, match: 0, rearrange: 0, open: 0 } });
            setError('');
        } catch (err) {
            setError(err.response?.data?.error || 'Unable to create test.');
        } finally {
            setLoading(false);
        }
    };

    const handleDeleteTest = async (testId) => {
        if (!window.confirm('Are you sure you want to delete this test? This cannot be undone.')) {
            return;
        }

        try {
            await api.delete(`/teacher/tests/${testId}`);
            setDrafts(drafts.filter(d => d.id !== testId));
            if (selectedTest?.id === testId) {
                setSelectedTest(null);
            }
            setError('');
        } catch (err) {
            setError(err.response?.data?.error || 'Unable to delete test.');
        }
    };

    if (selectedTest) {
        return (
            <TestBuilderWizard
                test={selectedTest}
                questionPlan={selectedTest.questionPlan}
                onBack={() => {
                    setSelectedTest(null);
                    loadDrafts();
                }}
                onSave={(updated) => {
                    setDrafts(drafts.map(d => d.id === updated.id ? updated : d));
                }}
                isExpanded={isExpanded}
                fullPage={fullPage}
                planTestId={planTestId}
                deliveryMode={deliveryMode}
                onToggleSize={() => setIsExpanded((expanded) => !expanded)}
                t={t}
            />
        );
    }

    return (
        <div className={`inoni-sidebar-workflow flex flex-col bg-white transition-all duration-200 ${fullPage ? 'min-h-[70vh] w-full overflow-hidden rounded-3xl border' : isExpanded ? 'h-full w-full sm:w-[min(42rem,calc(100vw-2rem))]' : 'h-auto w-[min(22rem,calc(100vw-2rem))]'}`}>
            {/* Header */}
            <div className={`inoni-sidebar-workflow-header flex items-center justify-between gap-3 border-b ${fullPage ? 'px-4 py-4 sm:px-6 lg:px-8' : 'p-5'}`}>
                <div className="flex min-w-0 items-center gap-3">
                    <span className="inoni-sidebar-workflow-icon grid h-10 w-10 shrink-0 place-items-center rounded-xl"><FileText size={19} /></span>
                    <div className="min-w-0">
                        <h2 className="font-display text-base font-bold text-slate-800">{fullPage ? 'Test setup' : 'Upload test'}</h2>
                        {fullPage && <p className="mt-0.5 text-xs text-slate-500">Enter the test details and continue to question building.</p>}
                    </div>
                </div>
                <div className="flex items-center gap-1">
                    {!fullPage && <button
                        onClick={() => setIsExpanded((expanded) => !expanded)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                        title={isExpanded ? 'Minimize sidebar' : 'Maximize sidebar'}
                        aria-label={isExpanded ? 'Minimize sidebar' : 'Maximize sidebar'}
                    >
                        {isExpanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
                    </button>}
                    {!fullPage && <button
                        onClick={onClose}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                        title="Close"
                        aria-label="Close sidebar"
                    >
                        ×
                    </button>}
                </div>
            </div>

            {/* Content */}
            <div className={`${isExpanded ? `flex-1 p-4 sm:p-6 ${fullPage ? 'lg:p-8' : 'overflow-y-auto'} space-y-5` : 'hidden'}`}>
                {error && (
                    <div className="flex gap-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
                        <AlertCircle size={16} className="flex-shrink-0 mt-0.5" />
                        <p>{error}</p>
                    </div>
                )}

                <div className={fullPage ? 'grid items-start gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(300px,0.8fr)] lg:gap-6' : 'space-y-5'}>
                <div className="space-y-4">
                {/* New Test Form */}
                {showNewTestForm && (
                    <form onSubmit={handleCreateTest} className={`space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 ${fullPage ? 'lg:p-6' : 'bg-slate-50'}`}>
                        <div className="border-b border-slate-100 pb-4">
                            <h3 className="font-display text-base font-bold text-slate-800">Test information</h3>
                            <p className="mt-1 text-xs leading-5 text-slate-500">Choose the class and subject, then give your test a clear title and duration.</p>
                        </div>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div>
                                <label className="mb-1.5 block text-xs font-bold text-slate-700">Class <span className="text-rose-500">*</span></label>
                                <select required value={selectedClassId} onChange={(e) => { setSelectedClassId(e.target.value); setSelectedSubjectId(''); }} className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100" disabled={loading || !assignments.length}>
                                    <option value="">Select assigned class</option>
                                    {[...new Map(assignments.map((item) => [item.classId, item])).values()].map((item) => <option key={item.classId} value={item.classId}>{item.className}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className="mb-1.5 block text-xs font-bold text-slate-700">Subject <span className="text-rose-500">*</span></label>
                                <select required value={selectedSubjectId} onChange={(e) => setSelectedSubjectId(e.target.value)} className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100" disabled={loading || !availableSubjects.length}>
                                    <option value="">Select assigned subject</option>
                                    {availableSubjects.map((item) => <option key={item.subjectId} value={item.subjectId}>{item.subjectName}</option>)}
                                </select>
                            </div>
                        </div>
                        <div>
                            <label className="mb-1.5 block text-xs font-bold text-slate-700">Test title <span className="text-rose-500">*</span></label>
                            <input
                                type="text"
                                value={formData.title}
                                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                                placeholder="e.g., Mathematics Final Exam"
                                maxLength={180}
                                className="min-h-11 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100"
                                disabled={loading}
                            />
                        </div>

                        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px]">
                            <label className="block text-xs font-bold text-slate-700">Description
                            <textarea
                                value={formData.description}
                                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                                placeholder="Optional instructions for students..."
                                maxLength={500}
                                rows={2}
                                className="mt-1.5 w-full resize-none rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100"
                                disabled={loading}
                            />
                            </label>
                            <label className="block text-xs font-bold text-slate-700">Duration (minutes) <span className="text-rose-500">*</span>
                            <input
                                type="number"
                                min="1"
                                max="600"
                                value={formData.durationMinutes}
                                onChange={(e) => setFormData({ ...formData, durationMinutes: Number(e.target.value) })}
                                className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100"
                                disabled={loading}
                            />
                            </label>
                        </div>

                        <div className="space-y-3 rounded-2xl border border-cyan-100 bg-cyan-50/50 p-4">
                            <div>
                                <p className="text-xs font-bold uppercase tracking-wide text-slate-700">Question plan <span className="font-medium normal-case text-slate-500">(optional)</span></p>
                                <p className="mt-1 text-xs text-slate-500">Set a target number for each question type before building.</p>
                            </div>
                            <div className="grid gap-3 sm:grid-cols-2">
                                {[['choice', 'Multiple choice'], ['fill', 'Fill in the gap'], ['match', 'Matching'], ['rearrange', 'Rearrange'], ['open', 'Open response']].map(([type, label]) => <label key={type} className="text-xs font-semibold text-slate-600">{label}
                                    <input type="number" min="0" max="200" value={formData.questionPlan[type] ?? 0} onChange={(e) => setFormData({ ...formData, questionPlan: { ...formData.questionPlan, [type]: Number(e.target.value) } })} className="mt-1.5 min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100" disabled={loading} />
                                </label>)}
                            </div>
                            <p className="flex items-center justify-between border-t border-cyan-100 pt-3 text-xs"><span className="font-semibold text-slate-600">Planned questions</span><span className="rounded-full bg-white px-3 py-1 font-bold text-cyan-800">{Object.values(formData.questionPlan).reduce((total, count) => total + Number(count || 0), 0)}</span></p>
                        </div>

                        <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row">
                            <button
                                type="submit"
                                disabled={loading}
                                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-cyan-800 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-cyan-900 disabled:cursor-not-allowed disabled:bg-slate-300"
                            >
                                {loading ? <><Loader size={16} className="animate-spin" /> Creating...</> : <><Plus size={16} /> Create test</>}
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowNewTestForm(false)}
                                className="min-h-11 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600 transition hover:bg-slate-50"
                            >
                                Cancel
                            </button>
                        </div>
                    </form>
                )}

                {/* New Test Button */}
                {!showNewTestForm && (
                    <button
                        onClick={() => setShowNewTestForm(true)}
                        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-cyan-800 px-4 py-3 text-sm font-bold text-white transition hover:bg-cyan-900"
                    >
                        <Plus size={16} />
                        New Test
                    </button>
                )}
                </div>

                {/* Test Drafts List */}
                <section className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 ${fullPage ? 'lg:sticky lg:top-4' : ''}`}>
                    <div className="mb-4 flex items-start justify-between gap-3">
                        <div>
                            <h3 className="font-display text-base font-bold text-slate-800">Your drafts</h3>
                            <p className="mt-1 text-xs text-slate-500">Continue editing a test you have already started.</p>
                        </div>
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">{drafts.length}</span>
                    </div>
                    {loading && !drafts.length && (
                        <div className="flex items-center justify-center gap-2 py-4 text-sm text-slate-500">
                            <Loader size={16} className="animate-spin" />
                            Loading...
                        </div>
                    )}

                    {!loading && drafts.length === 0 && (
                        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
                            <FileText size={23} className="mx-auto text-slate-300" />
                            <p className="mt-2 font-semibold text-slate-600">No test drafts yet</p>
                            <p className="mt-1 text-xs">Create a test to start building your assessment.</p>
                        </div>
                    )}

                    <div className="max-h-[min(60vh,680px)] space-y-2 overflow-y-auto pr-1">
                        {drafts.map((draft) => (
                            <div
                                key={draft.id}
                                className="group cursor-pointer rounded-xl border border-slate-200 p-3 transition hover:border-cyan-300 hover:bg-cyan-50/40"
                                onClick={() => setSelectedTest(draft)}
                            >
                                <div className="mb-1 flex items-start justify-between gap-2">
                                    <h4 className="flex-1 text-sm font-bold text-slate-800">{draft.title}</h4>
                                    <div className="flex gap-1 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100">
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                handleDeleteTest(draft.id);
                                            }}
                                            className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                                            title="Delete"
                                            aria-label={`Delete ${draft.title}`}
                                        >
                                            <Trash2 size={14} />
                                        </button>
                                    </div>
                                </div>
                                <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                                    <span>{draft.durationMinutes} min</span><span aria-hidden="true">·</span><span>{new Date(draft.createdAt).toLocaleDateString()}</span>
                                    <span className="ml-auto inline-flex items-center gap-1 font-bold text-cyan-800">Open <Eye size={13} /></span>
                                </p>
                            </div>
                        ))}
                    </div>
                </section>
                </div>
            </div>
        </div>
    );
}

/**
 * TestBuilderWizard Component
 * Multi-step wizard for building tests with different question types
 */
function TestBuilderWizard({ test, questionPlan, onBack, onSave, isExpanded, onToggleSize, fullPage, planTestId, deliveryMode }) {
    const [currentTest, setCurrentTest] = useState(test);
    const [questions, setQuestions] = useState([]);
    const [activeStep, setActiveStep] = useState('overview'); // overview, build, review, publish
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [selectedQuestion, setSelectedQuestion] = useState(null);
    const [answerSuggestions, setAnswerSuggestions] = useState([]);
    const [suggestingAnswers, setSuggestingAnswers] = useState(false);
    const [answerKeyMode, setAnswerKeyMode] = useState(false);

    useEffect(() => {
        let active = true;
        api.get(`/teacher/tests/${test.id}/draft`).then(({ data }) => {
            if (!active) return;
            setCurrentTest(data.test);
            setQuestions(data.questions || []);
            setError('');
        }).catch((err) => {
            if (active) setError(err.response?.data?.error || 'Unable to load test details.');
        }).finally(() => {
            if (active) setLoading(false);
        });
        return () => { active = false; };
    }, [test.id]);

    const handleAddQuestion = async (questionData) => {
        setLoading(true);
        try {
            const { data } = await api.post(`/teacher/tests/${test.id}/questions`, questionData);
            setQuestions([...questions, { ...questionData, ...data }]);
            setSelectedQuestion(null);
            setError('');
        } catch (err) {
            setError(err.response?.data?.error || 'Unable to add question.');
        } finally {
            setLoading(false);
        }
    };

    const handleDeleteQuestion = async (questionId) => {
        if (!window.confirm('Delete this question?')) return;

        try {
            await api.delete(`/teacher/tests/${test.id}/questions/${questionId}`);
            setQuestions(questions.filter(q => q.id !== questionId));
            setAnswerSuggestions((items) => items.filter((item) => String(item.id) !== String(questionId)));
            setSelectedQuestion(null);
        } catch (err) {
            setError(err.response?.data?.error || 'Unable to delete question.');
        }
    };
    const handleUpdateQuestion = async (questionId, questionData) => {
        setLoading(true);
        try {
            const { data } = await api.put(`/teacher/tests/${test.id}/questions/${questionId}`, questionData);
            setQuestions(questions.map((question) => question.id === questionId ? { ...question, ...questionData, ...data } : question));
            setAnswerSuggestions((items) => items.filter((item) => String(item.id) !== String(questionId)));
            setSelectedQuestion(null);
            setError('');
            return true;
        } catch (err) {
            setError(err.response?.data?.error || 'Unable to update question.');
            return false;
        } finally {
            setLoading(false);
        }
    };

    const suggestAnswers = async () => {
        if (!questions.length) return;
        setSuggestingAnswers(true);
        setError('');
        try {
            const response = await fetch(`${AI_ENGINE_URL}/api/assessments/answers`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    questions: questions.map(({ id, prompt, questionType, options, points, answerSpace }) => ({
                        id, prompt, questionType, options, points, answerSpace,
                    })),
                }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.detail || 'Unable to generate answer suggestions.');
            setAnswerSuggestions(data.answers || []);
        } catch (requestError) {
            setError(requestError.message || 'Unable to generate answer suggestions.');
        } finally {
            setSuggestingAnswers(false);
        }
    };

    const applyAnswerSuggestion = async (suggestion) => {
        const question = questions.find((item) => String(item.id) === String(suggestion.id));
        if (!question) return;
        if (await handleUpdateQuestion(question.id, { ...question, answer: suggestion.answer })) {
            setAnswerSuggestions((items) => items.filter((item) => String(item.id) !== String(suggestion.id)));
        }
    };

    const handleUpdateTest = async (updates) => {
        setLoading(true);
        try {
            await api.put(`/teacher/tests/${test.id}`, updates);
            const updated = { ...currentTest, ...updates };
            setCurrentTest(updated);
            onSave(updated);
            setError('');
        } catch (err) {
            setError(err.response?.data?.error || 'Unable to update test settings.');
            throw err;
        } finally {
            setLoading(false);
        }
    };

    const handlePublish = async () => {
        if (questions.length === 0) {
            setError('Add at least one question before publishing.');
            return;
        }

        setLoading(true);
        try {
            if (planTestId) {
                await api.post(`/teacher/plan-tests/${planTestId}/link`, {
                    testId: test.id,
                    deliveryMode: 'online',
                });
            }
            await api.post(`/teacher/tests/${test.id}/publish`);
            setActiveStep('published');
            setError('');
        } catch (err) {
            setError(err.response?.data?.error || 'Unable to publish test.');
        } finally {
            setLoading(false);
        }
    };

    const handleSaveManual = async (settings) => {
        if (!questions.length) {
            setError('Add at least one question before saving the manual test.');
            return;
        }
        setLoading(true);
        try {
            await api.put(`/teacher/tests/${test.id}`, settings);
            if (planTestId) {
                await api.post(`/teacher/plan-tests/${planTestId}/link`, {
                    testId: test.id,
                    deliveryMode: 'manual',
                });
            }
            setActiveStep('saved');
            setError('');
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to save the manual test.');
        } finally {
            setLoading(false);
        }
    };

    const downloadManualPaper = async () => {
        if (!planTestId) return;
        setLoading(true);
        try {
            const { data } = await api.get(`/teacher/plan-tests/${planTestId}/paper.pdf`, { responseType: 'blob' });
            const url = URL.createObjectURL(data);
            const link = document.createElement('a');
            link.href = url;
            link.download = `manual-test-${test.id}.pdf`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            setError('');
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to download the manual test paper.');
        } finally {
            setLoading(false);
        }
    };

    const stepContent = {
        overview: (
            <TestOverviewStep test={currentTest} questionCount={questions.length} questionPlan={questionPlan} onNext={() => setActiveStep('build')} />
        ),
        build: answerKeyMode ? (
            <TeacherAnswerKeyStep
                questions={questions}
                onSave={handleUpdateQuestion}
                onBack={() => setAnswerKeyMode(false)}
            />
        ) : (
            <TestBuildStep
                test={currentTest}
                questions={questions}
                onUpdateTest={handleUpdateTest}
                selectedQuestion={selectedQuestion}
                onSelectQuestion={setSelectedQuestion}
                onAddQuestion={handleAddQuestion}
                onDeleteQuestion={handleDeleteQuestion}
                onUpdateQuestion={handleUpdateQuestion}
                onSuggestAnswers={suggestAnswers}
                answerSuggestions={answerSuggestions}
                suggestingAnswers={suggestingAnswers}
                onApplyAnswerSuggestion={applyAnswerSuggestion}
                onDismissAnswerSuggestion={(id) => setAnswerSuggestions((items) => items.filter((item) => String(item.id) !== String(id)))}
                onOpenTeacherAnswers={() => setAnswerKeyMode(true)}
                loading={loading}
            />
        ),
        review: (
            <TestReviewStep
                test={currentTest}
                questions={questions}
                deliveryMode={deliveryMode}
                onUpdateTest={handleUpdateTest}
                onPublish={handlePublish}
                onSaveManual={handleSaveManual}
                loading={loading}
            />
        ),
        saved: (
            <div className="space-y-4 py-8 text-center">
                <div className="text-4xl text-emerald-700">✓</div>
                <h3 className="text-lg font-bold text-slate-800">Manual test saved</h3>
                <p className="text-sm text-slate-500">This paper is saved for printing and manual scoring. It is not published as an online student test.</p>
                <button type="button" disabled={loading} onClick={() => void downloadManualPaper()} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"><Download size={16} />Download question paper</button>
                <div className="flex flex-wrap justify-center gap-2">
                    <button type="button" onClick={() => { setAnswerKeyMode(true); setActiveStep('build'); }} className="rounded-lg border border-cyan-200 bg-cyan-50 px-4 py-2.5 text-sm font-bold text-cyan-800">Teacher answer key</button>
                    <button type="button" onClick={onBack} className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700">Return to plan and enter marks</button>
                </div>
            </div>
        ),
        published: (
            <div className="text-center py-8">
                <div className="text-4xl mb-3">✓</div>
                <h3 className="text-lg font-bold text-slate-800">Test Published!</h3>
                <p className="text-sm text-slate-500 mt-2">
                    Students have been notified and can now take the test.
                </p>
                <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
                    <button
                        onClick={() => setActiveStep('build')}
                        className="px-4 py-2 text-sm font-bold text-white bg-cyan-700 rounded-lg hover:bg-cyan-800"
                    >
                        Edit test questions
                    </button>
                    <button
                        onClick={onBack}
                        className="px-4 py-2 text-sm font-bold text-white bg-slate-700 rounded-lg hover:bg-slate-800"
                    >
                        Back to Dashboard
                    </button>
                </div>
            </div>
        )
    };

    return (
        <div className={`inoni-sidebar-workflow flex flex-col bg-white transition-all duration-200 ${fullPage ? 'min-h-[70vh] w-full' : isExpanded ? 'h-full w-full sm:w-[min(42rem,calc(100vw-2rem))]' : 'h-auto w-[min(22rem,calc(100vw-2rem))]'}`}>
            {/* Header with Navigation */}
            <div className="inoni-sidebar-workflow-header border-b p-5 space-y-3">
                <div className="flex items-center gap-2">
                    <button
                        onClick={onBack}
                        className="p-1 hover:bg-slate-100 rounded-lg"
                        title="Back"
                    >
                        <ArrowLeft size={18} className="text-cyan-700" />
                    </button>
                    <div className="flex-1">
                        <h2 className="font-display text-base font-bold text-slate-800">{currentTest.title}</h2>
                        <p className="text-xs text-slate-500">{currentTest.durationMinutes} minutes</p>
                    </div>
                    <button
                        onClick={onToggleSize}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                        title={isExpanded ? 'Minimize sidebar' : 'Maximize sidebar'}
                        aria-label={isExpanded ? 'Minimize sidebar' : 'Maximize sidebar'}
                    >
                        {isExpanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
                    </button>
                </div>

                {/* Step Indicators */}
                {!answerKeyMode && ['overview', 'build', 'review', 'published'].includes(activeStep) && (
                    <div className="flex gap-2 text-xs">
                        {[
                            { key: 'overview', label: 'Overview' },
                            { key: 'build', label: 'Build' },
                            { key: 'review', label: 'Review' },
                            { key: 'published', label: 'Done' }
                        ].map((step) => (
                            <button
                                key={step.key}
                                onClick={() => setActiveStep(step.key)}
                                className={`px-3 py-1 rounded-full font-bold ${activeStep === step.key
                                    ? 'bg-cyan-700 text-white'
                                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                    }`}
                            >
                                {step.label}
                            </button>
                        ))}
                    </div>
                )}
            </div>

            {/* Error Display */}
            {isExpanded && error && (
                <div className="mx-5 mt-4 flex gap-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
                    <AlertCircle size={16} className="flex-shrink-0 mt-0.5" />
                    <p>{error}</p>
                </div>
            )}

            {/* Content */}
            <div className={`${isExpanded ? 'flex-1 overflow-y-auto p-5' : 'hidden'}`}>
                {loading && activeStep !== 'published' ? (
                    <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
                        <Loader size={18} className="animate-spin" />
                        Loading...
                    </div>
                ) : (
                    stepContent[activeStep]
                )}
            </div>

            {/* Navigation Footer */}
            {isExpanded && activeStep !== 'published' && !answerKeyMode && (
                <div className="border-t border-slate-200 p-5 flex gap-2">
                    {activeStep !== 'overview' && (
                        <button
                            onClick={() => {
                                if (activeStep === 'build') setActiveStep('overview');
                                else if (activeStep === 'review') setActiveStep('build');
                            }}
                            className="px-4 py-2 text-sm font-bold text-slate-700 bg-slate-200 rounded-lg hover:bg-slate-300"
                        >
                            Back
                        </button>
                    )}
                    {activeStep === 'overview' && (
                        <button
                            onClick={() => setActiveStep('build')}
                            className="flex-1 px-4 py-2 text-sm font-bold text-white bg-cyan-700 rounded-lg hover:bg-cyan-800"
                        >
                            Start Building
                        </button>
                    )}
                    {activeStep === 'build' && questions.length > 0 && (
                        <button
                            onClick={() => setActiveStep('review')}
                            className="flex-1 px-4 py-2 text-sm font-bold text-white bg-cyan-700 rounded-lg hover:bg-cyan-800"
                        >
                            Review & Publish
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}

/**
 * TestOverviewStep Component
 * Shows test configuration overview
 */
function TestOverviewStep({ test, questionCount, questionPlan, onNext }) {
    const plannedCount = questionPlan ? Object.values(questionPlan).reduce((total, count) => total + Number(count || 0), 0) : 0;
    return (
        <div className="space-y-6">
            <div className="bg-slate-50 rounded-lg p-4 space-y-3">
                <div>
                    <p className="text-xs font-bold text-slate-600">Title</p>
                    <p className="text-sm text-slate-900 mt-1">{test.title}</p>
                </div>
                <div>
                    <p className="text-xs font-bold text-slate-600">Duration</p>
                    <p className="text-sm text-slate-900 mt-1">{test.durationMinutes} minutes</p>
                </div>
                {test.description && (
                    <div>
                        <p className="text-xs font-bold text-slate-600">Description</p>
                        <p className="text-sm text-slate-900 mt-1">{test.description}</p>
                    </div>
                )}
            </div>

            <div className="border border-slate-200 rounded-lg p-4">
                <p className="text-xs font-bold text-slate-600">Questions Added</p>
                <p className="text-2xl font-bold text-cyan-700 mt-2">{questionCount}</p>
                <p className="text-xs text-slate-500 mt-1">
                    {questionCount === 0 ? 'Add questions to get started' : 'Ready to review'}
                </p>
            </div>

            {plannedCount > 0 && <div className="grid grid-cols-2 gap-2 text-xs">
                {Object.entries(questionPlan).map(([type, count]) => <div key={type} className="rounded-lg bg-cyan-50 p-3 text-slate-700"><span className="font-bold capitalize">{type}</span><br />{Number(count || 0)} planned</div>)}
            </div>}

            <button
                onClick={onNext}
                className="w-full px-4 py-3 text-sm font-bold text-white bg-cyan-700 rounded-lg hover:bg-cyan-800"
            >
                {questionCount > 0 ? 'Continue Building' : 'Add First Question'}
            </button>
        </div>
    );
}

/**
 * TestBuildStep Component
 * Main interface for adding and managing questions
 */
function TeacherAnswerKeyStep({ questions, onSave, onBack }) {
    const [questionIndex, setQuestionIndex] = useState(0);
    const [reviewing, setReviewing] = useState(false);
    const question = questions[questionIndex];
    if (!questions.length) return <div className="space-y-3"><p className="text-sm text-slate-600">Add questions before creating the answer key.</p><button type="button" onClick={onBack} className="text-sm font-bold text-cyan-800">Back to questions</button></div>;
    return <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" onClick={onBack} className="text-sm font-bold text-cyan-800">← Back to questions</button>
            <span className="rounded-full bg-cyan-50 px-3 py-1 text-xs font-bold text-cyan-800">Teacher answer key · {questions.length} questions</span>
        </div>
        {reviewing
            ? <TeacherAnswerReview questions={questions} onEdit={(index) => { setQuestionIndex(index); setReviewing(false); }} onFinish={onBack} />
            : <TeacherAnswerQuestion
                key={question.id}
                question={question}
                index={questionIndex}
                total={questions.length}
                onSave={async (answer, explanation, advance) => {
                    const saved = await onSave(question.id, { ...question, answer, explanation });
                    if (saved && advance && questionIndex < questions.length - 1) setQuestionIndex((current) => current + 1);
                    return saved;
                }}
                onPrevious={() => setQuestionIndex((current) => Math.max(0, current - 1))}
                onReview={() => setReviewing(true)}
            />}
    </div>;
}

function TeacherAnswerQuestion({ question, index, total, onSave, onPrevious, onReview }) {
    const [answerText, setAnswerText] = useState(() => {
        if (question.questionType === 'choice') {
            const value = Array.isArray(question.answer) ? question.answer[0] : question.answer;
            return value === null || value === undefined ? '' : String(value);
        }
        return JSON.stringify(question.answer ?? (['fill', 'open'].includes(question.questionType) ? [''] : []), null, 2);
    });
    const [explanation, setExplanation] = useState(question.explanation || '');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const options = Array.isArray(question.options) ? question.options : [];

    const save = async (advance) => {
        setError('');
        let answer;
        if (question.questionType === 'choice') {
            if (!answerText) {
                setError('Choose the correct option before continuing.');
                return false;
            }
            answer = [answerText];
        } else if (['fill', 'open'].includes(question.questionType)) {
            if (!answerText.trim()) {
                setError('Enter the reference answer before continuing.');
                return false;
            }
            answer = [answerText.trim()];
        } else {
            try {
                answer = JSON.parse(answerText);
            } catch {
                setError(question.questionType === 'drag'
                    ? 'Enter the answer as a valid JSON object mapping groups to items.'
                    : 'Enter the answer as a valid JSON array in the correct order.');
                return false;
            }
            if (question.questionType === 'drag' ? !answer || Array.isArray(answer) || typeof answer !== 'object' : !Array.isArray(answer) || !answer.length) {
                setError(question.questionType === 'drag'
                    ? 'Drag-and-drop answers must be a JSON object.'
                    : 'This answer must be a non-empty JSON array.');
                return false;
            }
        }
        setSaving(true);
        try {
            const saved = await onSave(answer, explanation.trim(), advance);
            if (!saved) setError('Unable to save this answer. Please try again.');
            else if (advance && index === total - 1) onReview();
            return saved;
        } finally {
            setSaving(false);
        }
    };

    return <article className="space-y-4 rounded-2xl border border-cyan-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2"><p className="text-xs font-bold uppercase tracking-wide text-cyan-800">Question {index + 1} of {total}</p><div className="h-2 w-28 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-cyan-700" style={{ width: `${((index + 1) / total) * 100}%` }} /></div></div>
        <div className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] font-bold text-slate-500">QUESTION · {question.questionType.toUpperCase()}</p><p className="mt-1 whitespace-pre-wrap text-sm font-semibold text-slate-800">{question.prompt}</p>{options.length > 0 && <p className="mt-2 text-xs text-slate-500">Options: {options.join(' · ')}</p>}</div>
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}
        {question.questionType === 'choice'
            ? <label className="block text-xs font-bold text-slate-700">Correct option
                <select value={answerText} onChange={(event) => setAnswerText(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal"><option value="">Select the right answer</option>{options.map((option, optionIndex) => <option key={`${option}-${optionIndex}`} value={option}>{option}</option>)}</select>
            </label>
            : <label className="block text-xs font-bold text-slate-700">{['fill', 'open'].includes(question.questionType) ? 'Reference answer' : 'Correct answer'}
                <textarea value={answerText} onChange={(event) => setAnswerText(event.target.value)} rows={5} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-mono text-sm font-normal" />
                {!['fill', 'open'].includes(question.questionType) && <span className="mt-1 block text-[10px] font-normal text-slate-500">{question.questionType === 'drag' ? 'Use JSON object format, for example: {"Group A":["item 1"],"Group B":["item 2"]}' : 'Use a JSON array in the correct order, for example: ["first","second"]'}</span>}
            </label>}
        <label className="block text-xs font-bold text-slate-700">Why is this the correct answer?
            <textarea value={explanation} onChange={(event) => setExplanation(event.target.value)} rows={3} maxLength={4000} placeholder="Add a short explanation or marking note for the teacher." className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-normal" />
        </label>
        <div className="flex flex-wrap justify-between gap-2">
            <button type="button" onClick={async () => { if (await save(false)) onPrevious(); }} disabled={index === 0 || saving} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-40">Previous</button>
            <button type="button" onClick={() => void save(false)} disabled={saving} className="rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-2 text-xs font-bold text-cyan-800 disabled:opacity-50">{saving ? 'Saving…' : 'Save answer'}</button>
            <button type="button" onClick={() => void save(true)} disabled={saving} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{index === total - 1 ? 'Finish and review' : 'Save and next'}</button>
        </div>
    </article>;
}

function TeacherAnswerReview({ questions, onEdit, onFinish }) {
    return <div className="space-y-3">
        <div><h3 className="text-base font-bold text-slate-800">Review teacher answers</h3><p className="mt-1 text-xs text-slate-500">Check the complete answer key and explanations before publishing or printing.</p></div>
        <div className="max-h-[55vh] space-y-2 overflow-auto">
            {questions.map((question, index) => <article key={question.id} className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-[10px] font-bold text-slate-500">QUESTION {index + 1}</p><p className="mt-1 whitespace-pre-wrap text-xs font-semibold text-slate-800">{question.prompt}</p><p className="mt-2 whitespace-pre-wrap text-xs text-emerald-800"><b>Answer:</b> {formatSuggestedAnswer(question.answer)}</p>{question.explanation && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600"><b>Why:</b> {question.explanation}</p>}</div><button type="button" onClick={() => onEdit(index)} className="shrink-0 rounded-lg border border-slate-300 px-2.5 py-1.5 text-[10px] font-bold text-slate-700">Edit</button></div>
            </article>)}
        </div>
        <div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={onFinish} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700">Finish · back to test</button></div>
    </div>;
}

function TestBuildStep({ questions, selectedQuestion, onSelectQuestion, onAddQuestion, onUpdateQuestion, onDeleteQuestion, onSuggestAnswers, answerSuggestions, suggestingAnswers, onApplyAnswerSuggestion, onDismissAnswerSuggestion, onOpenTeacherAnswers, loading }) {
    return (
        <div className="space-y-4">
            {!selectedQuestion ? (
                <>
                    {questions.length > 0 && <div className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
                        <button type="button" onClick={onOpenTeacherAnswers} disabled={loading} className="rounded-lg bg-cyan-800 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Enter teacher answers · step by step</button>
                        <button type="button" onClick={() => void onSuggestAnswers()} disabled={loading || suggestingAnswers} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-bold text-violet-800 disabled:opacity-50"><Sparkles size={13} />{suggestingAnswers ? 'Generating…' : 'AI answer suggestions'}</button>
                        <p className="text-[10px] text-slate-600 sm:col-span-2">Teacher answers and explanations are saved privately with the answer key and do not appear on the student question paper.</p>
                    </div>}
                    {answerSuggestions.length > 0 && <div className="space-y-2">
                        {answerSuggestions.map((suggestion) => {
                            const question = questions.find((item) => String(item.id) === String(suggestion.id));
                            return <article key={suggestion.id} className="rounded-xl border border-violet-200 bg-white p-3">
                                <p className="text-[10px] font-bold text-slate-500">{question?.prompt || `Question ${suggestion.id}`}</p>
                                <p className="mt-1 whitespace-pre-wrap text-xs font-semibold text-slate-800">Suggested answer: {formatSuggestedAnswer(suggestion.answer)}</p>
                                {suggestion.explanation && <p className="mt-1 text-[10px] text-slate-600">Reason: {suggestion.explanation}</p>}
                                <p className="mt-1 text-[10px] font-semibold text-amber-700">Review for accuracy before applying.</p>
                                <div className="mt-2 flex gap-2"><button type="button" onClick={() => void onApplyAnswerSuggestion(suggestion)} disabled={loading} className="rounded-lg bg-emerald-700 px-2.5 py-1.5 text-[10px] font-bold text-white">Apply answer</button><button type="button" onClick={() => onDismissAnswerSuggestion(suggestion.id)} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-[10px] font-bold text-slate-600">Dismiss</button></div>
                            </article>;
                        })}
                    </div>}
                    {questions.length === 0 ? (
                        <div className="text-center py-8 border border-dashed border-slate-300 rounded-lg">
                            <Plus size={32} className="text-slate-300 mx-auto mb-2" />
                            <p className="text-sm font-bold text-slate-700">No questions yet</p>
                            <p className="text-xs text-slate-500 mt-1">Click below to add your first question</p>
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {questions.map((q, idx) => (
                                <div
                                    key={q.id}
                                    className="p-3 border border-slate-200 rounded-lg hover:border-cyan-400 hover:bg-slate-50 transition"
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="flex-1 cursor-pointer" onClick={() => onSelectQuestion(q)}>
                                            <p className="text-xs font-bold text-slate-600">Question {idx + 1}</p>
                                            <p className="text-sm text-slate-900 mt-1 line-clamp-2">{q.prompt}</p>
                                            <p className="text-xs text-slate-500 mt-1">
                                                {q.questionType.charAt(0).toUpperCase() + q.questionType.slice(1)} • {q.points} pts
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <button
                                                onClick={() => onSelectQuestion(q)}
                                                className="px-2 py-1 text-[11px] font-bold text-cyan-700 bg-cyan-50 rounded hover:bg-cyan-100"
                                            >
                                                Edit
                                            </button>
                                            <button
                                                onClick={() => onDeleteQuestion(q.id)}
                                                className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                                                title="Delete question"
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    <QuestionTypeSelector
                        onSelect={(type) => onSelectQuestion({ questionType: type })}
                        disabled={loading}
                    />
                </>
            ) : selectedQuestion.id ? (
                <QuestionEditor
                    question={selectedQuestion}
                    onBack={() => onSelectQuestion(null)}
                    onSave={(data) => onUpdateQuestion(selectedQuestion.id, data)}
                    disabled={loading}
                />
            ) : (
                <QuestionCreator
                    questionType={selectedQuestion.questionType}
                    onCancel={() => onSelectQuestion(null)}
                    onSave={(data) => {
                        onAddQuestion({ ...data, questionType: selectedQuestion.questionType });
                    }}
                    disabled={loading}
                />
            )}
        </div>
    );
}

/**
 * TestReviewStep Component
 * Final review before publishing
 */
function TestReviewStep({ test, questions, deliveryMode, onUpdateTest, onPublish, onSaveManual, loading }) {
    const [settings, setSettings] = useState({
        durationMinutes: test.durationMinutes,
        startsAt: test.startsAt ? String(test.startsAt).slice(0, 16) : '',
        endsAt: test.endsAt ? String(test.endsAt).slice(0, 16) : ''
    });

    const saveSettings = async () => {
        await onUpdateTest({
            durationMinutes: Number(settings.durationMinutes),
            startsAt: settings.startsAt || null,
            endsAt: settings.endsAt || null
        });
    };
    const saveManual = () => onSaveManual({
        durationMinutes: Number(settings.durationMinutes),
        startsAt: settings.startsAt || null,
        endsAt: settings.endsAt || null,
    });
    const totalPoints = questions.reduce((sum, q) => sum + Number(q.points), 0);

    return (
        <div className="space-y-4">
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 flex gap-3">
                <div className="flex-shrink-0 text-blue-700 font-bold text-lg">ℹ</div>
                <div className="text-sm text-blue-900">
                    <p className="font-bold">{deliveryMode === 'manual' ? 'Save manual test?' : 'Ready to publish online?'}</p>
                    <p className="mt-1">{deliveryMode === 'manual' ? 'Save the question paper for printing and manual scoring. It will not be published to students online.' : 'Once published, students will be notified and can begin taking the test.'}</p>
                </div>
            </div>

            <div className="bg-slate-50 rounded-lg p-4 space-y-3">
                <div className="flex justify-between">
                    <span className="text-sm text-slate-600">Total Questions</span>
                    <span className="text-sm font-bold text-slate-900">{questions.length}</span>
                </div>
                <div className="flex justify-between">
                    <span className="text-sm text-slate-600">Total Points</span>
                    <span className="text-sm font-bold text-slate-900">{totalPoints}</span>
                </div>
                <div className="flex justify-between">
                    <span className="text-sm text-slate-600">Duration</span>
                    <span className="text-sm font-bold text-slate-900">{test.durationMinutes} minutes</span>
                </div>
            </div>

            <div className="space-y-2">
                <p className="text-xs font-bold text-slate-600">QUESTIONS OVERVIEW</p>
                {questions.map((q, idx) => (
                    <div key={q.id} className="text-xs p-2 border border-slate-200 rounded bg-white">
                        <p className="font-bold text-slate-800">Q{idx + 1}: {q.prompt.substring(0, 50)}...</p>
                        <p className="text-slate-600 mt-1">
                            Type: <span className="font-bold capitalize">{q.questionType}</span> • Points: {q.points}
                        </p>
                    </div>
                ))}
            </div>

            <div className="space-y-3 rounded-lg border border-slate-200 p-4">
                <p className="text-xs font-bold text-slate-600">TEST SETTINGS</p>
                <label className="block text-xs text-slate-600">Duration (minutes)
                    <input type="number" min="1" max="480" value={settings.durationMinutes} onChange={(event) => setSettings({ ...settings, durationMinutes: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-xs text-slate-600">Start date and time
                        <input type="datetime-local" value={settings.startsAt} onChange={(event) => setSettings({ ...settings, startsAt: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                    </label>
                    <label className="block text-xs text-slate-600">End date and time
                        <input type="datetime-local" value={settings.endsAt} onChange={(event) => setSettings({ ...settings, endsAt: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                    </label>
                </div>
                <button type="button" onClick={saveSettings} disabled={loading} className="rounded-lg border border-cyan-200 px-3 py-2 text-xs font-bold text-cyan-700 hover:bg-cyan-50 disabled:opacity-50">Save settings</button>
            </div>

            {deliveryMode === 'manual'
                ? <button
                    type="button"
                    onClick={saveManual}
                    disabled={loading || questions.length === 0}
                    className="w-full flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:bg-slate-300"
                >
                    <Save size={16} />
                    {loading ? 'Saving…' : 'Save Manual Test'}
                </button>
                : <button
                    onClick={onPublish}
                    disabled={loading || questions.length === 0}
                    className="w-full flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:bg-slate-300"
                >
                    <Send size={16} />
                    {loading ? 'Publishing...' : 'Publish Test Now'}
                </button>}
        </div>
    );
}

/**
 * QuestionTypeSelector Component
 * Allows teacher to select which question type to create
 */
function QuestionTypeSelector({ onSelect, disabled }) {
    const types = [
        {
            id: 'choice',
            label: 'Multiple Choice',
            description: 'Single correct answer from options',
            icon: '◯'
        },
        {
            id: 'fill',
            label: 'Fill in Gap',
            description: 'Type the answer in blank space',
            icon: '✎'
        },
        {
            id: 'match',
            label: 'Matching',
            description: 'Match items with their pairs',
            icon: '⇄'
        },
        {
            id: 'drag',
            label: 'Drag & Drop',
            description: 'Drag items to correct positions',
            icon: '⇦'
        },
        {
            id: 'rearrange',
            label: 'Rearrange',
            description: 'Put items in correct order',
            icon: '↕'
        },
        {
            id: 'open',
            label: 'Open question',
            description: 'Ask for a written response',
            icon: '✎'
        }
    ];

    return (
        <div className="space-y-2">
            <p className="text-xs font-bold text-slate-600">ADD QUESTION TYPE</p>
            <div className="grid grid-cols-1 gap-2">
                {types.map((type) => (
                    <button
                        key={type.id}
                        onClick={() => onSelect(type.id)}
                        disabled={disabled}
                        className="p-3 text-left border border-slate-200 rounded-lg hover:border-cyan-400 hover:bg-cyan-50 transition disabled:opacity-50"
                    >
                        <div className="flex items-start gap-2">
                            <span className="text-lg">{type.icon}</span>
                            <div className="flex-1">
                                <p className="text-sm font-bold text-slate-900">{type.label}</p>
                                <p className="text-xs text-slate-600 mt-0.5">{type.description}</p>
                            </div>
                            <Plus size={16} className="text-slate-400 flex-shrink-0" />
                        </div>
                    </button>
                ))}
            </div>
        </div>
    );
}

/**
 * QuestionCreator Component
 * Form for creating a new question of a specific type
 */
function QuestionCreator({ questionType, onCancel, onSave, disabled }) {
    const [formData, setFormData] = useState({
        prompt: '',
        points: 1,
        answerSpace: 5,
        options: [],
        answer: []
    });

    const componentMap = {
        choice: ChooseQuestion,
        fill: FillInGapQuestion,
        match: MatchQuestion,
        drag: DropAndDragQuestion,
        rearrange: ArrangeQuestion,
        open: OpenQuestionEditor
    };

    const EditorComponent = componentMap[questionType];

    if (!EditorComponent) {
        return (
            <div className="space-y-4">
                <button onClick={onCancel} className="text-sm text-cyan-700 font-bold">← Back</button>
                <p className="text-sm text-slate-600">Question type not recognized</p>
            </div>
        );
    }

    return (
        <EditorComponent
            formData={formData}
            setFormData={setFormData}
            onCancel={onCancel}
            onSave={onSave}
            disabled={disabled}
        />
    );
}

/**
 * QuestionEditor Component
 * Edit an existing question with the same editors used for creation.
 */
function QuestionEditor({ question, onBack, onSave, disabled }) {
    const [formData, setFormData] = useState({ ...question, options: question.options || [], answer: question.answer || [] });
    const componentMap = { choice: ChooseQuestion, fill: FillInGapQuestion, match: MatchQuestion, drag: DropAndDragQuestion, rearrange: ArrangeQuestion, open: OpenQuestionEditor };
    const EditorComponent = componentMap[question.questionType];
    if (!EditorComponent) return <p className="text-sm text-slate-600">Question type not recognized.</p>;
    return <EditorComponent formData={formData} setFormData={setFormData} onCancel={onBack} onSave={onSave} disabled={disabled} />;
}

function OpenQuestionEditor({ formData, setFormData, onCancel, onSave, disabled }) {
    const [error, setError] = useState('');
    const save = () => {
        if (!formData.prompt.trim()) {
            setError('Question prompt is required.');
            return;
        }
        if (!formData.answer?.[0]?.trim()) {
            setError('Add a reference answer for automatic marking.');
            return;
        }
        const answerSpace = Number(formData.answerSpace || 5);
        if (!Number.isFinite(answerSpace) || answerSpace < 3 || answerSpace > 12) {
            setError('Answer lines must be between 3 and 12.');
            return;
        }
        onSave({ ...formData, answer: [formData.answer[0].trim()], answerSpace });
    };
    return <div className="space-y-4">
        <button type="button" onClick={onCancel} className="text-sm font-bold text-cyan-700">← Back</button>
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        <label className="block text-xs font-bold text-slate-600">Question prompt*
            <textarea value={formData.prompt || ''} onChange={(event) => setFormData({ ...formData, prompt: event.target.value })} rows={5} maxLength={5000} className="mt-2 w-full rounded-lg border border-slate-200 p-3 text-sm" disabled={disabled} />
        </label>
        <label className="block text-xs font-bold text-slate-600">Reference answer*
            <textarea value={formData.answer?.[0] || ''} onChange={(event) => setFormData({ ...formData, answer: [event.target.value] })} rows={4} maxLength={5000} className="mt-2 w-full rounded-lg border border-slate-200 p-3 text-sm" disabled={disabled} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-bold text-slate-600">Marks
                <input type="number" min="0.5" step="0.5" value={formData.points || 1} onChange={(event) => setFormData({ ...formData, points: Number(event.target.value) })} className="mt-2 block w-full rounded-lg border border-slate-200 p-2 text-sm" disabled={disabled} />
            </label>
            <label className="block text-xs font-bold text-slate-600">Answer lines
                <input type="number" min="3" max="12" step="1" value={formData.answerSpace ?? 5} onChange={(event) => setFormData({ ...formData, answerSpace: Number(event.target.value) })} className="mt-2 block w-full rounded-lg border border-slate-200 p-2 text-sm" disabled={disabled} />
            </label>
        </div>
        <p className="rounded-lg border border-cyan-100 bg-cyan-50 px-3 py-2 text-[10px] text-cyan-800">
            Students get enough writing space in the generated paper, and the answer area is spread across pages without breaking the flow.
        </p>
        <p className="text-[10px] text-amber-700">Online open answers are currently marked by exact text matching. Review the reference answer carefully; AI suggestions do not automatically grade student writing.</p>
        <button type="button" onClick={save} disabled={disabled} className="w-full rounded-lg bg-emerald-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">Save question</button>
    </div>;
}

function formatSuggestedAnswer(answer) {
    if (typeof answer === 'string') return answer;
    return JSON.stringify(answer);
}

// Placeholder question type editors - to be expanded
// (Full editors are now in QuestionEditors.jsx)
