import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, ArrowUp, Brain, CheckCircle2, Eye, EyeOff, FilePlus, ListChecks, Loader2, Mic, MicOff, Plus, Sparkles, X, XCircle } from 'lucide-react';
import api, { API_BASE_URL } from '../lib/api';
import { AI_ENGINE_URL } from '../lib/aiEngine';
import BookIllustration from '../components/BookIllustration';
import PredictiveInsightsSection from './PredictiveInsightsSection';

const REQUEST_TIMEOUT_MS = 12000;
const GENERATION_TIMEOUT_MS = 120000;
const questionTypes = [
    ['multiple_choice', 'Multiple choice', 6],
    ['match', 'Match', 5],
    ['rearrange', 'Rearrange', 5],
    ['fill_in_gap', 'Fill in gap', 5],
    ['drag_and_drop', 'Drag and drop', 3],
    ['open_question', 'Open question', 5],
];

function normalizeClassName(value) {
    const compact = String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const primary = compact.match(/^(?:p|primary|level)(\d+)$/);
    if (primary) return `p${primary[1]}`;
    const secondary = compact.match(/^(?:s|secondary|senior)(\d+)$/);
    if (secondary) return `s${secondary[1]}`;
    if (/^(nursery|preprimary|preprimary\d*)$/.test(compact)) return 'nursery';
    if (/^(university|college|tertiary|undergraduate)$/.test(compact)) return 'university';
    return compact;
}

function normalizeLabel(value) {
    return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

const BACKEND_URL = API_BASE_URL;

export default function AIEnginePage({ user, activePage = 'ai-engine', onBack, onNavigate }) {
    const canUseAdvancedTools = ['teacher', 'school_admin', 'super_admin', 'school_director', 'dos'].includes(user?.role);
    const canReviewKnowledge = canUseAdvancedTools;
    const canBuildAssessment = ['teacher', 'dos'].includes(user?.role);
    const canViewPredictive = ['school_admin', 'school_director', 'dos'].includes(user?.role);
    const audienceLabel = user?.role === 'student' ? 'student' : user?.role === 'parent' ? 'parent' : 'teacher';
    const showBuildAssessment = activePage === 'ai-engine-build-assessment' && canBuildAssessment;
    const showPredictiveSupport = activePage === 'ai-engine-predictive' && canViewPredictive;
    const showTeacherQa = !showBuildAssessment && !showPredictiveSupport;
    const [status, setStatus] = useState('checking');
    const [localModelReady, setLocalModelReady] = useState(false);
    const [activeAiProvider, setActiveAiProvider] = useState('checking');
    const [error, setError] = useState('');
    const [assessment, setAssessment] = useState(null);
    const [showAnswers, setShowAnswers] = useState(false);
    const [editMode, setEditMode] = useState(false);
    const [editDrafts, setEditDrafts] = useState({});
    const [loading, setLoading] = useState(false);
    const [training, setTraining] = useState(false);
    const [trainingMessage, setTrainingMessage] = useState('');
    const [questionFile, setQuestionFile] = useState(null);
    const [attachedFile, setAttachedFile] = useState(null);
    const [chatInput, setChatInput] = useState('');
    const [chatLoading, setChatLoading] = useState(false);
    const [knowledgeGaps, setKnowledgeGaps] = useState([]);
    const [reviewDrafts, setReviewDrafts] = useState({});
    const [showKnowledgeReview, setShowKnowledgeReview] = useState(false);
    const [knowledgeReviewLoading, setKnowledgeReviewLoading] = useState(false);
    const [chatMessages, setChatMessages] = useState([]);
    const [form, setForm] = useState({ subject: 'Mathematics', unit: 'Unit 1', className: 'P3', difficulty: 'medium', provider: 'local' });
    const [counts, setCounts] = useState(Object.fromEntries(questionTypes.map(([type, , count]) => [type, count])));
    const selectedProvider = activeAiProvider === 'huggingface' ? 'huggingface' : 'local';

    const beginEdit = (question) => setEditDrafts((current) => ({ ...current, [question.id]: { prompt: question.prompt || '', options: JSON.stringify(question.options || [], null, 2), answer: JSON.stringify(question.answer ?? '', null, 2), points: question.points || 1 } }));
    const updateEdit = (questionId, key, value) => setEditDrafts((current) => ({ ...current, [questionId]: { ...current[questionId], [key]: value } }));
    const saveEdit = (questionId) => {
        const draft = editDrafts[questionId];
        if (!draft || !assessment) return;
        let options = []; let answer = draft.answer;
        try { options = JSON.parse(draft.options || '[]'); } catch { setError('Options must be valid JSON.'); return; }
        try { answer = JSON.parse(draft.answer); } catch { answer = draft.answer; }
        setAssessment((current) => ({ ...current, questions: current.questions.map((question) => question.id === questionId ? { ...question, prompt: draft.prompt.trim(), options, answer, points: Number(draft.points) || 1 } : question) }));
        setTrainingMessage('Question edit saved locally. Review it, then train the approved version.');
    };

    const checkHealth = async (showChecking = true) => {
        if (showChecking) {
            setStatus('checking');
            setError('');
        }
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
            const response = await fetch(`${AI_ENGINE_URL}/health`, { signal: controller.signal });
            if (!response.ok) throw new Error('AI Engine health check failed.');
            const health = await response.json();
            setStatus('online');
            setLocalModelReady(Boolean(health.local_model?.available));
            setActiveAiProvider(health.generative_ai?.provider || 'local_templates');
            setError('');
        } catch (requestError) {
            setStatus('offline');
            setError(requestError.name === 'AbortError'
                ? 'AI Engine did not respond within 12 seconds. Run AI Engine/start_ai_engine.cmd or start the Python service on port 8001, then retry.'
                : requestError.message || 'AI Engine is unavailable. Run AI Engine/start_ai_engine.cmd or start the Python service on port 8001.');
        } finally {
            window.clearTimeout(timeout);
        }
    };

    useEffect(() => {
        void Promise.resolve().then(() => checkHealth(false));
    }, []);

    const totalRequested = useMemo(() => Object.values(counts).reduce((sum, count) => sum + Number(count || 0), 0), [counts]);
    const updateForm = (key, value) => setForm((current) => ({ ...current, [key]: value }));
    const updateCount = (type, value) => setCounts((current) => ({ ...current, [type]: Math.max(0, Math.min(50, Number(value) || 0)) }));
    const loadKnowledgeGaps = async () => {
        setKnowledgeReviewLoading(true);
        setError('');
        try {
            const { data } = await api.get('/ai-insights/learning/gaps');
            setKnowledgeGaps(data.gaps || []);
            setReviewDrafts(Object.fromEntries((data.gaps || []).map((gap) => [gap.id, gap.draft_answer])));
            setShowKnowledgeReview(true);
        } catch (requestError) {
            setError(requestError.response?.data?.error || requestError.message || 'Unable to load answers awaiting review.');
        } finally {
            setKnowledgeReviewLoading(false);
        }
    };

    const reviewKnowledgeGap = async (gap, action) => {
        setKnowledgeReviewLoading(true);
        setError('');
        try {
            await api.patch(`/ai-insights/learning/gaps/${gap.id}`, {
                action,
                answer: reviewDrafts[gap.id] ?? gap.draft_answer,
            });
            setKnowledgeGaps((current) => current.filter((item) => item.id !== gap.id));
            setTrainingMessage(action === 'approve'
                ? 'Teacher-approved answer saved for future questions at this school.'
                : 'Answer suggestion rejected and removed from the review queue.');
        } catch (requestError) {
            setError(requestError.response?.data?.error || requestError.message || 'Unable to save this teacher review.');
        } finally {
            setKnowledgeReviewLoading(false);
        }
    };

    const saveAssessmentToMemory = async (prompt, generatedAssessment) => {
        await api.post('/ai-insights/learning/history', {
            question: prompt,
            answer: JSON.stringify(generatedAssessment),
        });
    };

    const buildAssessmentMemoryPrompt = () => (
        `Generate ${totalRequested} ${form.subject} questions for ${form.className}, ${form.unit}, at ${form.difficulty} difficulty. `
        + questionTypes.filter(([type]) => counts[type] > 0)
            .map(([type]) => `${counts[type]} ${type.replaceAll('_', ' ')}`)
            .join(', ')
    );

    const generate = async (event) => {
        event.preventDefault();
        setLoading(true); setError(''); setAssessment(null); setShowAnswers(false);
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), GENERATION_TIMEOUT_MS);
        try {
            if (totalRequested < 1 || totalRequested > 50) throw new Error('Request between 1 and 50 questions at a time.');
            if (selectedProvider === 'local') {
                const params = new URLSearchParams({ subject: form.subject, class_name: form.className, unit: form.unit, difficulty: form.difficulty, limit: String(Math.max(totalRequested, 1)) });
                const trainedResponse = await fetch(`${AI_ENGINE_URL}/api/assessments/trained?${params.toString()}`, { signal: controller.signal });
                const trainedData = await trainedResponse.json();
                if (!trainedResponse.ok) throw new Error(trainedData.detail || 'Unable to search the trained question bank.');
                const exactTrainedQuestions = questionTypes
                    .filter(([type]) => counts[type] > 0)
                    .flatMap(([type]) => (trainedData.questions || [])
                        .filter((question) => question.type === type)
                        .slice(0, counts[type]));
                if (exactTrainedQuestions.length === totalRequested && totalRequested > 0) {
                    setAssessment({
                        subject: form.subject,
                        unit: form.unit,
                        topic: 'Teacher-trained curriculum questions',
                        class_name: form.className,
                        difficulty: form.difficulty,
                        total_questions: exactTrainedQuestions.length,
                        total_points: exactTrainedQuestions.reduce((sum, question) => sum + Number(question.points || 0), 0),
                        questions: exactTrainedQuestions,
                        provider: 'trained_dataset',
                    });
                    setTrainingMessage(`${exactTrainedQuestions.length} matching teacher-reviewed question(s) found for ${form.subject} / ${form.className} / ${form.unit}.`);
                    try {
                        await saveAssessmentToMemory(buildAssessmentMemoryPrompt(), {
                            questions: exactTrainedQuestions,
                            subject: form.subject,
                            class_name: form.className,
                            unit: form.unit,
                            difficulty: form.difficulty,
                        });
                    } catch (memoryError) {
                        setTrainingMessage(memoryError.response?.data?.error || 'Questions were generated, but could not be saved to your private account memory.');
                    }
                    return;
                }
            }
            const response = await fetch(`${AI_ENGINE_URL}/api/assessments/generate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: controller.signal,
                body: JSON.stringify({
                    subject_name: form.subject,
                    unit: form.unit,
                    class_name: form.className,
                    difficulty: form.difficulty,
                    provider: selectedProvider,
                    question_types: questionTypes.filter(([type]) => counts[type] > 0).map(([type]) => type),
                    counts,
                }),
            });
            const responseText = await response.text();
            let data;
            try { data = responseText ? JSON.parse(responseText) : {}; } catch { data = {}; }
            if (!response.ok) {
                const detail = Array.isArray(data.detail) ? data.detail.map((item) => item.msg).join(', ') : data.detail;
                throw new Error(detail || data.error || `AI Engine returned HTTP ${response.status}.`);
            }
            if (!data.assessment) throw new Error('AI Engine returned no assessment. Check the Python server log.');
            setAssessment(data.assessment);
            try {
                await saveAssessmentToMemory(buildAssessmentMemoryPrompt(), data.assessment);
            } catch (memoryError) {
                setTrainingMessage(memoryError.response?.data?.error || 'Questions were generated, but could not be saved to your private account memory.');
            }
        } catch (requestError) {
            setError(requestError.name === 'AbortError' ? 'Question generation took too long. Check the AI Engine and local model, then try fewer questions.' : requestError.message || 'Unable to generate assessment.');
        } finally {
            window.clearTimeout(timeout);
            setLoading(false);
        }
    };

    const askReferenceQuestion = async () => {
        const prompt = chatInput.trim();
        if (!prompt) return;
        setChatLoading(true);
        setError('');
        const userMessage = { role: 'user', text: attachedFile ? `${prompt} (image: ${attachedFile.name})` : prompt };
        setChatMessages((current) => [...current, userMessage]);
        setChatInput('');
        try {
            const isAssessmentRequest = canUseAdvancedTools && (/\b(give(?:\s+me)?|generate|create|make|prepare|build|mpa|tanga|tegura)\b.*\b(questions?|quiz|assessment|test|ibibazo)\b/i.test(prompt)
                || /\b(?:questions?|ibibazo)\b.*\b(?:p\s*\d+|primary\s*\d+)\b/i.test(prompt));
            const imageRequest = Boolean(attachedFile) && attachedFile.type.startsWith('image/');
            const imageAssessmentRequest = imageRequest && isAssessmentRequest;
            if (attachedFile && !imageRequest) {
                throw new Error('Image questions accept JPEG, PNG, or WebP files. Upload documents in the Teacher question document section.');
            }
            const endpoint = imageAssessmentRequest
                ? '/api/assessments/image-request'
                : isAssessmentRequest ? '/api/assessments/request'
                    : imageRequest ? '/api/ai/reference/image' : '/api/ai/reference';
            const body = imageAssessmentRequest
                ? (() => {
                    const formData = new FormData();
                    formData.append('request', prompt);
                    formData.append('subject', form.subject);
                    formData.append('unit', form.unit);
                    formData.append('class_name', form.className);
                    formData.append('difficulty', form.difficulty);
                    formData.append('file', attachedFile);
                    return formData;
                })()
                : isAssessmentRequest
                ? JSON.stringify({
                    request: prompt,
                    subject: form.subject,
                    unit: form.unit,
                    class_name: form.className,
                    difficulty: form.difficulty,
                })
                : imageRequest
                    ? (() => {
                        const formData = new FormData();
                        formData.append('prompt', prompt);
                        formData.append('subject', form.subject);
                        formData.append('topic', form.unit);
                        formData.append('audience', audienceLabel);
                        formData.append('file', attachedFile);
                        return formData;
                    })()
                    : JSON.stringify({
                        provider: selectedProvider,
                        prompt,
                        subject: form.subject,
                        topic: form.unit,
                        audience: audienceLabel,
                        limit: 5,
                    });
            let data;
            if (imageRequest || isAssessmentRequest) {
                const response = await fetch(`${AI_ENGINE_URL}${endpoint}`, {
                    method: 'POST',
                    ...(imageRequest ? {} : { headers: { 'Content-Type': 'application/json' } }),
                    body,
                });
                const responseText = await response.text();
                try { data = responseText ? JSON.parse(responseText) : {}; } catch { data = {}; }
                if (!response.ok) {
                    const detail = Array.isArray(data.detail)
                        ? data.detail.map((item) => item.msg).join(', ')
                        : data.detail;
                    throw new Error(detail || data.error || `AI Engine returned HTTP ${response.status}.`);
                }
            } else {
                const response = await api.post('/ai-insights/learning/answer', {
                    provider: selectedProvider,
                    prompt,
                    subject: form.subject,
                    topic: form.unit,
                    limit: 5,
                });
                data = response.data;
            }
            if (isAssessmentRequest) {
                const generatedAssessment = data?.assessment;
                if (!generatedAssessment || !Array.isArray(generatedAssessment.questions)) {
                    if (imageAssessmentRequest && data.fallback_used && data.answer) {
                        setChatMessages((current) => [...current, { role: 'assistant', text: data.answer }]);
                        return;
                    }
                    throw new Error('AI Engine did not return a valid assessment. Please check the service and try again.');
                }
                setAssessment(generatedAssessment);
                setShowAnswers(true);
                const questionSummary = Object.entries(data.request?.counts || {})
                    .filter(([, count]) => count > 0)
                    .map(([type, count]) => `${count} ${type.replaceAll('_', ' ')}`)
                    .join(', ');
                setTrainingMessage('Answers are shown immediately for teacher review. Check each answer before using or publishing the questions.');
                const questionCount = Number.isFinite(generatedAssessment.total_questions)
                    ? generatedAssessment.total_questions
                    : generatedAssessment.questions.length;
                setChatMessages((current) => [...current, { role: 'assistant', text: `I prepared ${questionCount} question(s)${questionSummary ? `: ${questionSummary}` : ''}. Answers are visible now in Generated questions. Please review them before sharing.` }]);
                try {
                    await saveAssessmentToMemory(prompt, generatedAssessment);
                    setTrainingMessage('Assessment prompt and generated questions/answers were saved to your private account memory. Review answers before using them.');
                } catch (memoryError) {
                    setTrainingMessage(memoryError.response?.data?.error || 'Assessment was generated, but its prompt and answers could not be saved to your private account memory.');
                }
                return;
            }
            const answer = data.answer || 'No verified answer was available from the approved sources.';
            if (imageRequest) {
                try {
                    await api.post('/ai-insights/learning/history', { question: prompt, answer });
                } catch {
                    data.account_memory_save_failed = true;
                }
            }
            if (imageRequest && !data.source_grounded && data.confidence !== 'low') {
                try {
                    const saved = await api.post('/ai-insights/learning/gaps', {
                        question: prompt,
                        draft_answer: answer,
                        subject: form.subject,
                        topic: form.unit,
                    });
                        data.learned_knowledge_saved = saved.data.saved;
                } catch {
                        data.learned_knowledge_saved = false;
                        data.learned_knowledge_save_failed = true;
                }
            }
            const evidence = Array.isArray(data.sources) && data.sources.length
                ? data.sources.map((item) => item.title || 'Approved source').join(', ')
                : data.fallback_used
                    ? data.provider === 'approved_sources'
                        ? 'Approved source excerpts (AI provider unavailable)'
                        : data.provider === 'learned_context'
                            ? 'Earlier unverified AI answer (provider unavailable)'
                            : data.provider === 'offline_guidance'
                                ? 'Offline guidance; no verified answer available'
                                : data.provider === 'offline_conversation'
                                    ? 'Offline conversation; no AI provider needed'
                                : 'Fallback AI provider'
                : data.provider === 'huggingface'
                        ? 'General knowledge; not checked against approved curriculum'
                        : 'General AI knowledge; not checked against approved curriculum';
            const reviewNotice = data.source_grounded
                ? 'Approved school source(s) were available for this answer.'
                : data.confidence === 'account_memory'
                    ? 'Answer based on a detail you previously shared with this account.'
                    : data.learned_context_available
                        ? 'A related earlier AI answer was provided as an unverified hint; approved curriculum takes priority.'
                    : data.learned_knowledge_saved
                        ? 'Saved as unverified AI learning for future related questions; it is not approved curriculum.'
                    : data.confidence === 'requires_teacher_review'
                            ? 'This is general AI knowledge, not checked against the approved curriculum.'
                            : 'This answer was not matched to approved curriculum content.';
            setChatMessages((current) => [...current, { role: 'assistant', text: canUseAdvancedTools ? `${answer}\n\nEvidence: ${evidence}\n${reviewNotice}` : answer }]);
            if (data.learned_knowledge_saved) {
                    setTrainingMessage('This answer was saved as unverified AI learning for this school and can help with similar questions. Approved curriculum will always take priority.');
            } else if (data.learned_knowledge_save_failed) {
                    setTrainingMessage('The answer was returned, but it could not be saved for future related questions.');
            } else if (data.account_memory_save_failed) {
                setTrainingMessage('The answer was returned, but it could not be saved to your private account memory.');
            } else if (data.confidence === 'requires_teacher_review') {
                setTrainingMessage('This answer is a draft, not teacher-verified. Approved school sources are used when relevant.');
            }
        } catch (requestError) {
            const failureMessage = requestError.response?.data?.error
                || requestError.response?.data?.detail
                || requestError.message
                || 'Please check the AI Engine connection.';
            setChatMessages((current) => [...current, { role: 'assistant', text: `I could not answer that yet. ${failureMessage}` }]);
            if (canUseAdvancedTools) setError(failureMessage);
        } finally {
            setChatLoading(false);
            setAttachedFile(null);
        }
    };

    const trainModel = async () => {
        if (!assessment?.questions?.length) return;
        if (assessment.generation_provider && assessment.generation_provider !== 'local_templates' && !window.confirm('These questions were generated by AI and have not been verified. Review and correct every answer before saving them to the teacher-reviewed training bank. Continue only if you have reviewed them.')) return;
        setTraining(true); setTrainingMessage(''); setError('');
        try {
            const response = await fetch(`${AI_ENGINE_URL}/api/assessments/train`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ questions: assessment.questions }) });
            const data = await response.json();
            if (!response.ok) throw new Error(data.detail || data.error || 'Training failed.');
            setTrainingMessage(`${data.added || 0} reviewed questions added to the local training bank; ${data.skipped || 0} without validated answers skipped.`);
        } catch (requestError) { setError(requestError.message || 'Training failed.'); }
        finally { setTraining(false); }
    };

    const addAssessmentAsTest = async () => {
        if (!assessment?.questions?.length) return;
        try {
            setTraining(true); setError('');
            const assignmentResponse = await fetch(`${BACKEND_URL}/teacher/my-assignments`, { headers: { Authorization: `Bearer ${localStorage.getItem('fkams_token')}` } });
            const assignmentData = await assignmentResponse.json();
            const assignment = (assignmentData.assignments || []).find((item) => normalizeClassName(item.className) === normalizeClassName(form.className) && normalizeLabel(item.subjectName) === normalizeLabel(form.subject));
            if (!assignment) throw new Error('Your account is not assigned to this class and subject.');
            const response = await fetch(`${BACKEND_URL}/teacher/tests/draft`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('fkams_token')}` }, body: JSON.stringify({ title: `${form.subject} ${form.unit} Test`, description: `AI-reviewed assessment for ${form.className}.`, classId: assignment.classId, subjectId: assignment.subjectId, durationMinutes: 60 }) });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Unable to create test draft.');
            for (const question of assessment.questions) {
                const questionType = question.type === 'multiple_choice' ? 'choice' : question.type === 'fill_in_gap' ? 'fill' : question.type === 'drag_and_drop' ? 'drag' : question.type === 'open_question' ? 'open' : question.type;
                const options = question.type === 'match'
                    ? { leftItems: question.metadata?.left || [], rightItems: question.metadata?.right || [] }
                    : question.type === 'drag_and_drop'
                        ? { items: question.metadata?.items || question.options || [], groups: question.metadata?.groups || Object.keys(question.answer || {}) }
                        : question.options || question.metadata?.items || [];
                const answer = ['match', 'drag_and_drop'].includes(question.type) ? question.answer : Array.isArray(question.answer) ? question.answer : [question.answer];
                const questionResponse = await fetch(`${BACKEND_URL}/teacher/tests/${data.id}/questions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('fkams_token')}` }, body: JSON.stringify({ questionType, prompt: question.prompt, options, answer, points: question.points || 1 }) });
                if (!questionResponse.ok) {
                    const questionError = await questionResponse.json().catch(() => ({}));
                    throw new Error(questionError.error || `Question upload failed for ${question.type}.`);
                }
                if (question.metadata?.image_url) {
                    const savedQuestion = await questionResponse.json();
                    const imageResponse = await fetch(`${BACKEND_URL}/teacher/tests/${data.id}/questions/${savedQuestion.id}/image`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('fkams_token')}` },
                        body: JSON.stringify({ imageUrl: question.metadata.image_url }),
                    });
                    if (!imageResponse.ok) {
                        const imageError = await imageResponse.json().catch(() => ({}));
                        throw new Error(imageError.error || 'Unable to attach the textbook illustration to the test question.');
                    }
                }
            }
            setTrainingMessage('Test draft created with your edited questions. Continue in the test builder.');
            onNavigate?.('upload-test');
        } catch (requestError) { setError(requestError.message || 'Unable to add assessment as a test.'); }
        finally { setTraining(false); }
    };

    const uploadQuestionDocument = async () => {
        if (!questionFile) return;
        setTraining(true); setTrainingMessage(''); setError('');
        try {
            const formData = new FormData();
            formData.append('file', questionFile);
            formData.append('subject', form.subject);
            formData.append('unit', form.unit);
            formData.append('class_name', form.className);
            const response = await fetch(`${AI_ENGINE_URL}/api/assessments/train-document`, { method: 'POST', body: formData });
            const data = await response.json();
            if (!response.ok) throw new Error(data.detail || data.error || 'Question document could not be evaluated.');
            setAssessment({ subject: form.subject, unit: form.unit, topic: 'Teacher question document', class_name: form.className, difficulty: form.difficulty, questions: data.questions || [] });
            setTrainingMessage(`${data.added || 0} questions saved; ${data.skipped || 0} without validated answers skipped.`);
            setQuestionFile(null);
        } catch (requestError) { setError(requestError.message || 'Question document could not be evaluated.'); }
        finally { setTraining(false); }
    };

    if (!canUseAdvancedTools) {
        return <AIChatExperience
            user={user}
            messages={chatMessages}
            input={chatInput}
            onInputChange={setChatInput}
            onSubmit={askReferenceQuestion}
            loading={chatLoading}
            error={status === 'offline' ? error : ''}
            onRetry={checkHealth}
            attachedFile={attachedFile}
            onAttachedFileChange={(file) => setAttachedFile(file)}
            onAttachedFileClear={() => setAttachedFile(null)}
        />;
    }

    return <div className={`ai-engine-page ${showTeacherQa ? '' : 'space-y-7'}`}>
        {!showTeacherQa && <>
            <button onClick={onBack} className="flex items-center gap-2 text-xs font-bold text-cyan-700 hover:text-cyan-900"><ArrowLeft size={16} />Back to dashboard</button>
            <section className="inoni-page-heading rounded-3xl p-6 text-white shadow-xl sm:p-8">
                <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
                    <div className="flex items-center gap-4"><div className="inoni-page-heading-icon grid h-14 w-14 place-items-center rounded-2xl"><Sparkles size={28} /></div><h1 className="inoni-page-heading-title font-display">{showBuildAssessment ? 'Build assessment' : 'Predictive support'}</h1></div>
                    <div className={`flex items-center gap-2 rounded-full px-3 py-2 text-xs font-bold ${status === 'online' ? 'bg-emerald-400/20 text-emerald-200' : status === 'checking' ? 'bg-white/10 text-slate-200' : 'bg-rose-400/20 text-rose-200'}`}>{status === 'online' ? <CheckCircle2 size={15} /> : status === 'checking' ? <Loader2 className="animate-spin" size={15} /> : <AlertCircle size={15} />}{status === 'online' ? 'AI Engine online' : status === 'checking' ? 'Checking service' : 'AI Engine offline'}</div>
                </div>
            </section>
        </>}
        {showPredictiveSupport && <PredictiveInsightsSection user={user} />}
        {showTeacherQa && canReviewKnowledge && showKnowledgeReview && <section className="ai-engine-card ai-engine-card--blue rounded-2xl border border-cyan-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between gap-3"><div><h2 className="font-display text-base font-bold text-slate-800">Unverified answers</h2><p className="mt-1 text-xs text-slate-500">Review or correct each AI draft. Only approved answers are used for future questions at this school.</p></div><button type="button" onClick={() => setShowKnowledgeReview(false)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600">Close</button></div>
            {knowledgeGaps.length === 0 ? <p className="rounded-xl bg-slate-50 p-4 text-xs text-slate-500">No answers are waiting for review.</p> : <div className="space-y-3">{knowledgeGaps.map((gap) => <article key={gap.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{[gap.subject, gap.topic].filter(Boolean).join(' · ') || 'General learning'} · {gap.requester_role}</p>
                <h3 className="mt-2 text-sm font-bold text-slate-800">{gap.question}</h3>
                <label className="mt-3 block text-[10px] font-bold uppercase tracking-wide text-slate-500">Edit/confirm answer<textarea value={reviewDrafts[gap.id] ?? gap.draft_answer} onChange={(event) => setReviewDrafts((current) => ({ ...current, [gap.id]: event.target.value }))} maxLength={6000} rows={4} className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-3 text-xs font-normal leading-5 text-slate-700" /></label>
                <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={knowledgeReviewLoading} onClick={() => reviewKnowledgeGap(gap, 'approve')} className="flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-[10px] font-bold text-white disabled:opacity-50"><CheckCircle2 size={14} />Approve corrected answer</button><button type="button" disabled={knowledgeReviewLoading} onClick={() => reviewKnowledgeGap(gap, 'reject')} className="flex items-center gap-2 rounded-lg border border-rose-200 bg-white px-3 py-2 text-[10px] font-bold text-rose-700 disabled:opacity-50"><XCircle size={14} />Reject</button></div>
            </article>)}</div>}
        </section>}
        {error && !showTeacherQa && <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700"><span>{error}</span><button onClick={() => { setError(''); checkHealth(); }} className="font-bold underline">Retry</button></div>}
        {(showTeacherQa || showBuildAssessment) && <section className={`grid gap-5 ${showBuildAssessment ? 'xl:grid-cols-[0.8fr_1.2fr]' : ''}`}>
            <div className="space-y-5">
                {showBuildAssessment && <form onSubmit={generate} className="ai-engine-card ai-engine-card--blue rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                        <Field label="Subject"><input value={form.subject} onChange={(event) => updateForm('subject', event.target.value)} required /></Field>
                        <Field label="Unit"><input value={form.unit} onChange={(event) => updateForm('unit', event.target.value)} placeholder="e.g. Unit 1" required /></Field>
                        <Field label="Level">
                            <select value={form.className} onChange={(event) => updateForm('className', event.target.value)} required>
                                <optgroup label="Nursery">
                                    <option value="Nursery">Nursery</option>
                                </optgroup>
                                <optgroup label="Primary">
                                    {Array.from({ length: 6 }, (_, index) => <option key={`P${index + 1}`} value={`P${index + 1}`}>P{index + 1}</option>)}
                                </optgroup>
                                <optgroup label="Secondary">
                                    {Array.from({ length: 6 }, (_, index) => <option key={`S${index + 1}`} value={`S${index + 1}`}>S{index + 1}</option>)}
                                </optgroup>
                                <optgroup label="Higher education">
                                    <option value="University">University / Tertiary</option>
                                </optgroup>
                            </select>
                        </Field>
                        <Field label="Difficulty"><select value={form.difficulty} onChange={(event) => updateForm('difficulty', event.target.value)}><option value="easy">Easy</option><option value="medium">Medium</option><option value="strong">Strong</option></select></Field>
                        <div className="rounded-xl border border-amber-100 bg-amber-50 p-3 text-[11px] leading-5 text-amber-950"><b>AI provider: {activeAiProvider}</b><br />{activeAiProvider === 'huggingface' ? 'Assessment prompts, approved textbook excerpts, and images you submit in Teacher Q&A are sent to Hugging Face Inference Providers. Attendance, cashflow, and student analytics remain on this server.' : activeAiProvider === 'local_model' ? 'Generative questions and Q&A use your local Ollama model. School prompts and images stay on this server.' : 'Local templates are active. Configure Hugging Face in AI Engine/.env or start Ollama to enable generative AI.'}{localModelReady && activeAiProvider !== 'huggingface' ? ' Ollama is ready.' : ''}</div>
                        <Field label="Teacher question document"><input type="file" accept=".docx,.pdf,.txt,.md" onChange={(event) => setQuestionFile(event.target.files?.[0] || null)} className="text-xs" /><button type="button" onClick={uploadQuestionDocument} disabled={!questionFile || training} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:bg-slate-300"><Brain size={14} />{training ? 'Evaluating...' : 'Evaluate and train document'}</button></Field>
                    </div>
                    <div className="mt-5 border-t border-slate-100 pt-4"><div className="mb-3 flex items-center justify-between"><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Question mix</p><span className="text-xs font-bold text-cyan-700">{totalRequested} total</span></div><div className="grid gap-2">{questionTypes.map(([type, label]) => <label key={type} className="flex items-center justify-between gap-3 text-xs text-slate-600"><span>{label}</span><input type="number" min="0" max="50" value={counts[type]} onChange={(event) => updateCount(type, event.target.value)} className="w-20 rounded-lg border border-slate-200 px-2 py-2 text-right text-xs" /></label>)}</div></div>
                    <button type="submit" disabled={loading || totalRequested < 1} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-700 px-4 py-3 text-xs font-bold text-white transition hover:bg-cyan-800 disabled:cursor-not-allowed disabled:bg-slate-300">{loading && <Loader2 className="animate-spin" size={15} />}{loading ? 'Generating...' : 'Build assessment'}</button>
                    <p className="mt-3 text-[10px] leading-5 text-slate-400">Review generated questions and answers before publishing.</p>
                </form>}

                {showTeacherQa && <AIChatExperience
                    user={user}
                    messages={chatMessages}
                    input={chatInput}
                    onInputChange={setChatInput}
                    onSubmit={askReferenceQuestion}
                    loading={chatLoading}
                    error={error}
                    onRetry={() => { setError(''); checkHealth(); }}
                    attachedFile={attachedFile}
                    onAttachedFileChange={(file) => setAttachedFile(file)}
                    onAttachedFileClear={() => setAttachedFile(null)}
                    toolbarAction={canReviewKnowledge && <button type="button" onClick={loadKnowledgeGaps} disabled={knowledgeReviewLoading} className="inline-flex items-center gap-2 text-xs font-semibold text-cyan-800 hover:text-cyan-950 disabled:opacity-60"><ListChecks size={15} />{knowledgeReviewLoading ? 'Loading review queue...' : 'Review AI answers'}</button>}
                />}
            </div>

            {showBuildAssessment && <section className="ai-engine-card ai-engine-card--purple rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-display text-base font-bold text-slate-800">Generated questions</h2>{assessment && <p className="mt-1 text-[10px] text-slate-400">{assessment.subject} · {assessment.unit || form.unit} · {assessment.topic || 'Book activities'} · {assessment.difficulty || form.difficulty}</p>}{assessment && <p role="status" className="mt-2 text-[10px] text-amber-700">{assessment.generation_provider === 'huggingface' ? 'Generated with Hugging Face AI. Review every question and answer before use.' : assessment.generation_provider === 'local_model' ? 'Generated by the local model. Review every question and answer before use.' : 'Generated from the local reviewed question bank and templates; generative AI is not currently configured.'}</p>}{trainingMessage && <p className="mt-2 text-[10px] text-emerald-700">{trainingMessage}</p>}</div>{assessment && <div className="flex flex-wrap gap-2"><button onClick={() => { setEditMode((value) => !value); assessment.questions.forEach(beginEdit); }} className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[10px] font-bold text-amber-800">{editMode ? 'Finish editing' : 'Edit before upload'}</button><button onClick={() => setShowAnswers((value) => !value)} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-[10px] font-bold text-slate-600">{showAnswers ? <EyeOff size={14} /> : <Eye size={14} />}{showAnswers ? 'Hide answers' : 'Show answers'}</button><button onClick={trainModel} disabled={training || editMode} className="flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-[10px] font-bold text-white disabled:bg-slate-300"><Brain size={14} />{training ? 'Saving...' : 'Add to training bank'}</button><button onClick={addAssessmentAsTest} disabled={training || editMode} className="flex items-center gap-2 rounded-lg bg-cyan-700 px-3 py-2 text-[10px] font-bold text-white disabled:bg-slate-300"><FilePlus size={14} />Add test</button></div>}</div>{!assessment ? <div className="grid min-h-80 place-items-center rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-400"><div><Sparkles className="mx-auto mb-3 text-cyan-500" size={28} /><p>Build an assessment to generate reviewable questions.</p></div></div> : <div className="space-y-3">{assessment.questions.map((question, index) => <QuestionCard key={question.id || index} question={question} index={index} showAnswers={showAnswers} editMode={editMode} draft={editDrafts[question.id]} onUpdate={updateEdit} onSave={saveEdit} />)}</div>}</section>}
        </section>
        }
    </div>;
}

function AIChatExperience({
    user,
    messages,
    input,
    onInputChange,
    onSubmit,
    loading,
    error,
    onRetry,
    attachedFile,
    onAttachedFileChange,
    onAttachedFileClear,
    toolbarAction,
}) {
    const [voiceListening, setVoiceListening] = useState(false);
    const [voiceError, setVoiceError] = useState('');
    const speechRecognitionRef = useRef(null);
    const firstName = String(user?.name || user?.fullName || '').trim().split(/\s+/)[0] || 'there';

    useEffect(() => () => speechRecognitionRef.current?.abort(), []);

    const toggleVoiceInput = () => {
        if (voiceListening) {
            speechRecognitionRef.current?.stop();
            return;
        }
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRecognition) {
            setVoiceError('Voice input is not supported in this browser.');
            return;
        }
        const recognition = new SpeechRecognition();
        recognition.lang = navigator.language || 'en-US';
        recognition.interimResults = false;
        recognition.onresult = (event) => {
            const spokenText = Array.from(event.results).map((result) => result[0]?.transcript || '').join(' ').trim();
            if (spokenText) onInputChange(`${input.trim()} ${spokenText}`.trim());
        };
        recognition.onerror = (event) => {
            setVoiceListening(false);
            setVoiceError(event.error === 'not-allowed' ? 'Microphone access was denied.' : 'Voice input failed. Try typing instead.');
        };
        recognition.onend = () => {
            setVoiceListening(false);
            speechRecognitionRef.current = null;
        };
        speechRecognitionRef.current = recognition;
        setVoiceError('');
        setVoiceListening(true);
        try {
            recognition.start();
        } catch (startError) {
            speechRecognitionRef.current = null;
            setVoiceListening(false);
            setVoiceError(startError.message || 'Unable to start voice input.');
        }
    };

    const submit = (event) => {
        event.preventDefault();
        if (!input.trim() || loading) return;
        onSubmit();
    };

    return <section className="mx-auto flex min-h-[calc(100vh-11rem)] w-full max-w-5xl flex-col px-4 pb-8 pt-10 text-slate-800 sm:px-6">
        {toolbarAction && <div className="mb-5 flex justify-end">{toolbarAction}</div>}
        {messages.length === 0
            ? <div className="mb-10 pt-2 text-center"><h1 className="font-display text-3xl font-semibold tracking-tight text-slate-800 sm:text-4xl">Hi {firstName}, what&apos;s on your mind?</h1></div>
            : <div aria-live="polite" className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 overflow-y-auto py-8">
                {messages.map((message, index) => <article key={`${message.role}-${index}`} className={`max-w-[88%] rounded-2xl border px-4 py-3 text-sm leading-6 shadow-sm sm:max-w-[80%] ${message.role === 'assistant' ? 'self-start border-slate-200 bg-white text-slate-700' : 'self-end border-cyan-700 bg-cyan-700 text-white'}`}>
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-wide opacity-70">{message.role === 'assistant' ? 'AI' : 'You'}</p>
                    <p className="whitespace-pre-line">{message.text}</p>
                </article>)}
                {loading && <article className="inline-flex items-center gap-2 self-start rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600"><Loader2 className="animate-spin" size={16} />Thinking...</article>}
            </div>}
        {error && <div role="alert" className="mx-auto mb-4 flex w-full max-w-5xl items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><span>{error}</span><button type="button" onClick={onRetry} className="shrink-0 font-bold underline underline-offset-2">Retry</button></div>}
        <form onSubmit={submit} className="mx-auto w-full max-w-5xl">
            <div className="rounded-[28px] border border-slate-200 bg-white px-4 pb-3 pt-4 shadow-sm transition focus-within:border-cyan-600 focus-within:ring-4 focus-within:ring-cyan-100 sm:px-6">
                {attachedFile && <div className="mb-3 inline-flex max-w-full items-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
                    <span className="max-w-64 truncate">{attachedFile.name}</span>
                    <button type="button" aria-label="Remove attached image" onClick={onAttachedFileClear} className="rounded-full p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800"><X size={14} /></button>
                </div>}
                <textarea value={input} onChange={(event) => onInputChange(event.target.value)} maxLength={6000} rows={2} placeholder="Ask anything" className="min-h-16 w-full resize-none bg-transparent px-1 py-1 text-base leading-6 text-slate-800 outline-none placeholder:text-slate-400" />
                <div className="mt-2 flex items-center justify-between">
                    <label title="Attach an image" className="grid h-11 w-11 cursor-pointer place-items-center rounded-full bg-slate-100 text-slate-600 transition hover:bg-cyan-50 hover:text-cyan-800">
                        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { onAttachedFileChange(event.target.files?.[0] || null); event.target.value = ''; }} className="hidden" />
                        <Plus size={22} />
                    </label>
                    {input.trim()
                        ? <button type="submit" disabled={loading} aria-label="Send question" className="grid h-11 w-11 place-items-center rounded-full bg-cyan-700 text-white transition hover:bg-cyan-800 disabled:cursor-not-allowed disabled:bg-slate-300"><ArrowUp size={21} /></button>
                        : <button type="button" onClick={toggleVoiceInput} aria-label={voiceListening ? 'Stop voice input' : 'Start voice input'} title={voiceListening ? 'Stop voice input' : 'Start voice input'} className={`grid h-11 w-11 place-items-center rounded-full transition ${voiceListening ? 'bg-rose-100 text-rose-700' : 'text-slate-600 hover:bg-cyan-50 hover:text-cyan-800'}`}>{voiceListening ? <MicOff size={20} /> : <Mic size={20} />}</button>}
                </div>
            </div>
            {voiceError && <p role="alert" className="mt-2 px-3 text-xs text-rose-700">{voiceError}</p>}
        </form>
    </section>;
}

function Field({ label, children }) { return <label className="block"><span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">{label}</span>{<div className="[&>input]:w-full [&>input]:rounded-xl [&>input]:border [&>input]:border-slate-200 [&>input]:px-3 [&>input]:py-3 [&>input]:text-xs [&>input]:outline-none [&>input]:focus:border-cyan-500 [&>select]:w-full [&>select]:rounded-xl [&>select]:border [&>select]:border-slate-200 [&>select]:bg-white [&>select]:px-3 [&>select]:py-3 [&>select]:text-xs">{children}</div>}</label>; }
function QuestionCard({ question, index, showAnswers, editMode, draft, onUpdate, onSave }) {
    const metadata = question.metadata || {};
    const referenceAnswer = question.answer ?? metadata.reference_answer ?? metadata.expected_answer ?? metadata.sample_answer ?? metadata.model_answer;
    return <article className="rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="flex items-start justify-between gap-3"><p className="text-xs font-bold leading-5 text-slate-700">{index + 1}. {editMode && draft ? <textarea value={draft.prompt} onChange={(event) => onUpdate(question.id, 'prompt', event.target.value)} className="w-full rounded-lg border border-amber-300 bg-white p-2 text-xs" /> : question.prompt}</p><span className="shrink-0 rounded-full bg-cyan-100 px-2 py-1 text-[9px] font-bold uppercase text-cyan-700">{question.type.replaceAll('_', ' ')}</span></div>
        {metadata.image_url && <BookIllustration src={`${AI_ENGINE_URL}${metadata.image_url}`} alt={metadata.image_alt || 'Question illustration'} caption={`${metadata.image_source === 'teacher_upload' ? 'Teacher-uploaded image' : 'Textbook illustration'} · page ${metadata.image_page}`} className="max-h-72 w-auto max-w-full rounded-lg border border-slate-200 bg-white object-contain" />}
        {editMode && draft && <div className="mt-3 grid gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3"><label className="text-[10px] font-bold text-amber-900">Options JSON<textarea value={draft.options} onChange={(event) => onUpdate(question.id, 'options', event.target.value)} className="mt-1 min-h-16 w-full rounded border border-amber-200 bg-white p-2 font-mono text-[10px]" /></label><label className="text-[10px] font-bold text-amber-900">Answer JSON<textarea value={draft.answer} onChange={(event) => onUpdate(question.id, 'answer', event.target.value)} className="mt-1 min-h-12 w-full rounded border border-amber-200 bg-white p-2 font-mono text-[10px]" /></label><label className="text-[10px] font-bold text-amber-900">Points<input type="number" min="1" value={draft.points} onChange={(event) => onUpdate(question.id, 'points', event.target.value)} className="mt-1 w-full rounded border border-amber-200 bg-white p-2 text-xs" /></label><button type="button" onClick={() => onSave(question.id)} className="rounded bg-amber-700 px-3 py-2 text-[10px] font-bold text-white">Save question edit</button></div>}
        {metadata.instruction && <p className="mt-2 text-[10px] italic text-slate-500">{metadata.instruction}</p>}
        {question.options?.length > 0 && <ol className="mt-3 grid gap-2 text-xs text-slate-600">{question.options.map((option, optionIndex) => <li key={`${question.id}-${optionIndex}`} className="rounded-lg bg-white px-3 py-2">{String.fromCharCode(65 + optionIndex)}. {option}</li>)}</ol>}
        {question.type === 'match' && metadata.left && metadata.right && <div className="mt-3 grid gap-2 sm:grid-cols-2"><div><p className="mb-1 text-[9px] font-bold uppercase text-slate-400">Items</p>{metadata.left.map((item) => <p key={item} className="rounded bg-white px-2 py-1 text-[10px] text-slate-600">{item}</p>)}</div><div><p className="mb-1 text-[9px] font-bold uppercase text-slate-400">Choices</p>{metadata.right.map((item) => <p key={item} className="rounded bg-white px-2 py-1 text-[10px] text-slate-600">{item}</p>)}</div></div>}
        {question.type === 'drag_and_drop' && metadata.groups && <p className="mt-2 text-[10px] text-slate-500">Groups: {metadata.groups.join(', ')}</p>}
        {showAnswers && <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-[10px] text-emerald-800"><b>{question.type === 'open_question' ? 'Reference answer:' : 'Answer:'}</b> {formatAnswer(referenceAnswer, question.options)}{metadata.accepted_answers?.length > 0 && <p className="mt-2"><b>Accepted:</b> {metadata.accepted_answers.join(', ')}</p>}{(metadata.marking_scheme || metadata.grading) && <p className="mt-2"><b>Marking scheme:</b> {formatAnswer(metadata.marking_scheme || metadata.grading)}</p>}{metadata.explanation && <p className="mt-2 leading-5"><b>Explanation:</b> {metadata.explanation}</p>}<p className="mt-1">{question.points} points · {question.type === 'open_question' ? 'Teacher review required' : question.difficulty}</p></div>}
    </article>;
}
function formatAnswer(answer, options) { if (answer === null || answer === undefined || answer === '') return 'No reference answer returned; teacher review required.'; if (typeof answer === 'number' && Array.isArray(options) && options[answer] !== undefined) return `${String.fromCharCode(65 + answer)}. ${options[answer]}`; if (Array.isArray(answer)) return answer.join(' → '); if (typeof answer === 'object') return Object.entries(answer).map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(', ') : value}`).join(' · '); return String(answer); }
