import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Check, CheckCircle2, ChevronRight, CirclePlay, FileText, Pencil, Plus, Save, Sparkles, Upload, Video } from 'lucide-react';
import api, { API_ORIGIN } from '../../lib/api';
import RichTextEditor from '../../components/RichTextEditor';

const emptyPage = (index = 0) => ({ subtitle: `Subtitle ${index + 1}`, heading: '', contentType: 'text', contentHtml: '', videoUrl: '', videoDescription: '' });
const buttonStyle = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50';
const sanitizePreview = (html) => html || '';
const mediaUrl = (url) => url && url.startsWith('/') ? `${API_ORIGIN}${url}` : url;
const getStudentSubtopicProgress = (subtopic) => {
    const lessons = subtopic.lessons || [];
    const total = lessons.length;
    const completed = lessons.filter((lesson) => lesson.progress?.completed).length;
    const started = lessons.filter((lesson) => lesson.progress?.started).length;
    return { total, completed, started, percentage: total ? Math.round((completed / total) * 100) : 0 };
};
const getTeacherSubtopicProgress = (subtopic) => {
    const progress = subtopic.progress || {};
    const possible = Number(progress.enrolledStudents || 0) * Number(progress.publishedLessons || 0);
    return {
        percentage: Number(progress.completionPercentage || 0),
        caption: `${progress.studentsCompleted || 0}/${possible} lesson reads · ${progress.studentsStarted || 0} started`,
    };
};

export default function TeacherPlanBlendedCourse({ subject, user }) {
    const subjectId = Number(subject?.subjectId ?? subject?.id ?? 0);
    const isTeacher = user?.role === 'teacher';
    const [units, setUnits] = useState([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [selectedUnit, setSelectedUnit] = useState(null);
    const [selectedSubtopic, setSelectedSubtopic] = useState(null);
    const [readerLesson, setReaderLesson] = useState(null);
    const [pageIndex, setPageIndex] = useState(0);
    const [finished, setFinished] = useState(false);
    const [editor, setEditor] = useState(null);
    const [pageCount, setPageCount] = useState(1);
    const [editorPageIndex, setEditorPageIndex] = useState(0);
    const [reviewing, setReviewing] = useState(false);
    const [videoFile, setVideoFile] = useState(null);

    const updateStudentLessonProgress = (lessonId, progress) => {
        const updateLessons = (lessons) => lessons.map((lesson) => Number(lesson.id) === Number(lessonId)
            ? { ...lesson, progress }
            : lesson);
        const updateSubtopic = (subtopic) => {
            const lessons = updateLessons(subtopic.lessons || []);
            const next = { ...subtopic, lessons };
            return { ...next, progress: getStudentSubtopicProgress(next) };
        };
        setUnits((current) => current.map((unit) => ({
            ...unit,
            subtopics: unit.subtopics.map(updateSubtopic),
        })));
        setSelectedUnit((current) => current ? {
            ...current,
            subtopics: current.subtopics.map(updateSubtopic),
        } : current);
        setSelectedSubtopic((current) => current ? updateSubtopic(current) : current);
    };

    const openStudentLesson = async (lesson) => {
        try {
            const { data } = await api.post(`/teacher/plan-lessons/${lesson.id}/progress`, { status: 'started' });
            updateStudentLessonProgress(lesson.id, data.progress);
            setReaderLesson({ ...lesson, progress: data.progress });
            setPageIndex(0);
            setFinished(false);
            setError('');
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to record lesson progress.');
        }
    };

    const finishStudentLesson = async () => {
        if (user?.role !== 'student') {
            setFinished(true);
            return;
        }
        try {
            const { data } = await api.post(`/teacher/plan-lessons/${readerLesson.id}/progress`, { status: 'completed' });
            updateStudentLessonProgress(readerLesson.id, data.progress);
            setReaderLesson((current) => ({ ...current, progress: data.progress }));
            setFinished(true);
            setError('');
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to save lesson completion.');
        }
    };

    const loadContent = useCallback(async () => {
        const { data } = await api.get(`/subjects/${subjectId}/teacher-plan-content`);
        return data.units || [];
    }, [subjectId]);

    useEffect(() => {
        let active = true;
        const fetchContent = async () => {
            if (!subjectId) return;
            try {
                const nextUnits = await loadContent();
                if (active) {
                    setUnits(nextUnits);
                    setSelectedUnit((current) => current
                        ? nextUnits.find((unit) => Number(unit.id) === Number(current.id)) || null
                        : current);
                    setSelectedSubtopic((current) => current
                        ? nextUnits.flatMap((unit) => unit.subtopics).find((subtopic) => Number(subtopic.id) === Number(current.id)) || null
                        : current);
                }
            } catch (requestError) {
                if (active) setError(requestError.response?.data?.error || 'Unable to load Teacher Plan lessons.');
            } finally {
                if (active) setLoading(false);
            }
        };
        void fetchContent();
        return () => { active = false; };
    }, [loadContent, subjectId]);

    const unitTopicCount = useMemo(() => units.reduce((total, unit) => total + unit.subtopics.length, 0), [units]);
    const closeReader = () => {
        setReaderLesson(null);
        setPageIndex(0);
        setFinished(false);
        if (user?.role === 'student') {
            loadContent().then((nextUnits) => {
                setUnits(nextUnits);
                setSelectedUnit((current) => current
                    ? nextUnits.find((unit) => Number(unit.id) === Number(current.id)) || null
                    : current);
                setSelectedSubtopic((current) => current
                    ? nextUnits.flatMap((unit) => unit.subtopics).find((subtopic) => Number(subtopic.id) === Number(current.id)) || null
                    : current);
            }).catch((requestError) => setError(requestError.response?.data?.error || 'Unable to load Teacher Plan lessons.'));
        }
    };
    const openEditor = (lesson = null) => {
        const pages = lesson?.pages?.length ? lesson.pages.map((page) => ({ ...page })) : [emptyPage()];
        setEditor({ id: lesson?.id || null, title: lesson?.title || '', pages });
        setPageCount(pages.length);
        setEditorPageIndex(0);
        setReviewing(false);
        setVideoFile(null);
        setError('');
    };
    const updateCurrentPage = (updates) => setEditor((current) => ({
        ...current,
        pages: current.pages.map((page, index) => index === editorPageIndex ? { ...page, ...updates } : page),
    }));
    const setPageCountAndPages = (count) => {
        const nextCount = Math.max(1, Math.min(40, Number(count) || 1));
        setPageCount(nextCount);
        setEditor((current) => ({
            ...current,
            pages: Array.from({ length: nextCount }, (_item, index) => current.pages[index] || emptyPage(index)),
        }));
        setEditorPageIndex(0);
    };
    const uploadVideo = async () => {
        if (!videoFile || !selectedSubtopic) return;
        const payload = new FormData();
        payload.append('subtopicId', selectedSubtopic.id);
        payload.append('video', videoFile);
        setSaving(true);
        setError('');
        try {
            const { data } = await api.post('/teacher/plan-lessons/video', payload, { headers: { 'Content-Type': 'multipart/form-data' } });
            updateCurrentPage({ videoUrl: data.videoUrl });
            setVideoFile(null);
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to upload the lesson video.');
        } finally {
            setSaving(false);
        }
    };
    const validateEditor = () => {
        if (!editor?.title.trim()) return 'Enter a title for this lesson.';
        for (const [index, page] of editor.pages.entries()) {
            if (!page.subtitle.trim()) return `Enter the subtitle for page ${index + 1}.`;
            if (page.contentType === 'video' && !page.videoUrl) return `Add a secure video link or upload a video for page ${index + 1}.`;
            if (page.contentType === 'text' && !page.contentHtml.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim()) return `Write lesson content for page ${index + 1}.`;
        }
        return '';
    };
    const saveLesson = async (publish = false) => {
        const validation = validateEditor();
        if (validation) { setError(validation); return; }
        if (!selectedSubtopic || !editor) return;
        setSaving(true);
        setError('');
        try {
            const payload = { title: editor.title.trim(), pages: editor.pages };
            const { data } = editor.id
                ? await api.put(`/teacher/plan-lessons/${editor.id}`, payload)
                : await api.post(`/teacher/plan-subtopics/${selectedSubtopic.id}/lessons`, payload);
            if (publish) await api.patch(`/teacher/plan-lessons/${data.id}/publish`);
            setEditor(null);
            setReviewing(false);
            await loadContent();
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to save this lesson.');
        } finally {
            setSaving(false);
        }
    };

    if (readerLesson) {
        const pages = readerLesson.pages || [];
        const currentPage = pages[pageIndex];
        return <main className="mx-auto min-h-[calc(100vh-8rem)] w-full max-w-5xl px-3 py-4 sm:px-6 sm:py-6">
            {finished ? <section className="grid min-h-[65vh] place-items-center rounded-[30px] bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] p-6 text-center text-white shadow-xl sm:p-10">
                <div className="max-w-lg"><span className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-white/15"><Sparkles size={34} /></span><p className="mt-6 text-xs font-bold uppercase tracking-[0.2em] text-teal-100">Lesson complete</p><h1 className="mt-3 font-display text-3xl font-black sm:text-4xl">Congratulations!</h1><p className="mt-3 text-sm leading-6 text-cyan-50/90">You finished “{readerLesson.title}”. Keep learning by choosing another lesson.</p><button type="button" onClick={closeReader} className={`${buttonStyle} mt-7 bg-white text-cyan-900 hover:bg-cyan-50`}>Take it again <ArrowRight size={16} /></button></div>
            </section> : <section className="overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-sm">
                <header className="bg-gradient-to-r from-[#17333d] to-[#168594] px-5 py-5 text-white sm:px-8">
                    <button type="button" onClick={closeReader} className="mb-4 inline-flex items-center gap-2 text-xs font-bold text-cyan-50/90 hover:text-white"><ArrowLeft size={15} /> Back to lessons</button>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-teal-100">{subject?.subjectName} · {subject?.className}</p>
                    <h1 className="mt-2 font-display text-2xl font-black sm:text-3xl">{readerLesson.title}</h1>
                    <div className="mt-4 flex items-center gap-2 text-xs text-cyan-50"><span className="rounded-full bg-white/15 px-3 py-1.5">Page {pageIndex + 1} of {pages.length}</span><span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/20"><span className="block h-full rounded-full bg-teal-200 transition-all" style={{ width: `${((pageIndex + 1) / Math.max(pages.length, 1)) * 100}%` }} /></span></div>
                </header>
                {currentPage && <article className="mx-auto min-h-[50vh] max-w-4xl px-5 py-7 sm:px-10 sm:py-10">
                    <p className="inline-flex items-center gap-2 rounded-full bg-cyan-50 px-3 py-1.5 text-xs font-bold text-cyan-800"><BookOpen size={14} /> {currentPage.subtitle}</p>
                    {currentPage.heading && <h2 className="mt-5 font-display text-2xl font-bold leading-tight text-slate-900 sm:text-3xl">{currentPage.heading}</h2>}
                    {currentPage.contentType === 'video' ? <div className="mt-6 space-y-3">
                        <video controls preload="metadata" src={mediaUrl(currentPage.videoUrl)} className="max-h-[65vh] w-full rounded-2xl bg-slate-950" />
                        {currentPage.videoDescription && <p className="rounded-xl bg-slate-50 p-4 text-sm leading-7 text-slate-600">{currentPage.videoDescription}</p>}
                    </div> : <div className="lesson-rich-content prose prose-slate mt-5 max-w-none text-base leading-8 text-slate-700 [&_img]:my-3 [&_img]:h-auto [&_img]:max-w-full [&_table]:my-4 [&_table]:w-full [&_td]:border [&_td]:border-slate-300 [&_td]:p-2 [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-50 [&_th]:p-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6" dangerouslySetInnerHTML={{ __html: sanitizePreview(currentPage.contentHtml) }} />}
                    <footer className="mt-10 flex items-center justify-between border-t border-slate-100 pt-5">
                        <button type="button" onClick={() => setPageIndex((index) => Math.max(0, index - 1))} disabled={pageIndex === 0} className={`${buttonStyle} border border-slate-200 text-slate-700 hover:bg-slate-50`}><ArrowLeft size={16} /> Previous</button>
                        <button type="button" onClick={() => pageIndex + 1 < pages.length ? setPageIndex((index) => index + 1) : void finishStudentLesson()} className={`${buttonStyle} bg-cyan-800 text-white hover:bg-cyan-900`}>{pageIndex + 1 < pages.length ? 'Next' : 'Finish lesson'} <ArrowRight size={16} /></button>
                    </footer>
                    {error && <p role="alert" className="mx-5 mb-5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 sm:mx-10">{error}</p>}
                </article>}
            </section>}
        </main>;
    }

    if (editor) {
        const currentPage = editor.pages[editorPageIndex] || emptyPage(editorPageIndex);
        return <main className="mx-auto min-h-[calc(100vh-8rem)] w-full max-w-[1700px] px-3 py-4 sm:px-6 sm:py-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><button type="button" onClick={() => { setEditor(null); setReviewing(false); setError(''); }} className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold text-slate-600 hover:bg-white"><ArrowLeft size={16} /> Back to subtopics</button><button type="button" onClick={() => { setError(validateEditor()); if (!validateEditor()) setReviewing(true); }} className={`${buttonStyle} border border-cyan-200 bg-white text-cyan-800 hover:bg-cyan-50`}><CheckCircle2 size={16} /> Preview lesson</button></div>
            <section className="overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-sm">
                <header className="bg-gradient-to-r from-[#17333d] to-[#168594] px-5 py-5 text-white sm:px-8">
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-teal-100">Lesson authoring · {selectedSubtopic?.title}</p>
                    <h1 className="mt-2 font-display text-2xl font-black sm:text-3xl">{editor.id ? 'Edit lesson' : 'Create a lesson'}</h1>
                    <p className="mt-1 text-sm text-cyan-50/85">Build one easy-to-follow page at a time. Your work is saved as a draft until you publish it.</p>
                </header>
                <div className="grid gap-0 lg:grid-cols-[280px_minmax(0,1fr)]">
                    <aside className="border-b border-slate-200 bg-slate-50 p-4 lg:border-b-0 lg:border-r">
                        <label className="block text-xs font-bold text-slate-700">Lesson title<input value={editor.title} onChange={(event) => setEditor((current) => ({ ...current, title: event.target.value }))} maxLength={180} placeholder="e.g. Understanding fractions" className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100" /></label>
                        <label className="mt-4 block text-xs font-bold text-slate-700">Number of subtitles/pages<input type="number" min="1" max="40" value={pageCount} onChange={(event) => setPageCountAndPages(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100" /></label>
                        <p className="mt-2 text-[11px] leading-5 text-slate-500">Each page becomes one subtitle students can read and move through with Next.</p>
                        <div className="mt-5 space-y-2">
                            {editor.pages.map((page, index) => <button key={index} type="button" onClick={() => { setEditorPageIndex(index); setVideoFile(null); }} className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-bold transition ${editorPageIndex === index ? 'border-cyan-200 bg-cyan-50 text-cyan-900' : 'border-slate-200 bg-white text-slate-600 hover:border-cyan-200'}`}><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white">{index + 1}</span><span className="min-w-0 flex-1 truncate">{page.subtitle || `Subtitle ${index + 1}`}</span>{page.contentType === 'video' ? <Video size={14} /> : <FileText size={14} />}</button>)}
                        </div>
                    </aside>
                    <div className="min-w-0 p-4 sm:p-6 lg:p-8">
                        {reviewing ? <div className="space-y-4">
                            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4"><p className="flex items-center gap-2 text-sm font-bold text-emerald-900"><CheckCircle2 size={17} /> Check for mistakes</p><p className="mt-1 text-xs leading-5 text-emerald-800">Review the complete lesson, then edit any page or publish it for students.</p></div>
                            {editor.pages.map((page, index) => <article key={index} className="rounded-2xl border border-slate-200 p-4 sm:p-5"><div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-wide text-cyan-800">Subtitle {index + 1} · {page.subtitle}</p><h3 className="mt-2 font-display text-lg font-bold text-slate-900">{page.heading || page.subtitle}</h3></div><button type="button" onClick={() => { setEditorPageIndex(index); setReviewing(false); }} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50" aria-label={`Edit subtitle ${index + 1}`}><Pencil size={15} /></button></div>{page.contentType === 'video' ? <div className="mt-3"><video controls src={mediaUrl(page.videoUrl)} className="max-h-72 w-full rounded-xl bg-slate-950" /><p className="mt-2 text-sm text-slate-600">{page.videoDescription}</p></div> : <div className="lesson-rich-content prose prose-slate mt-3 max-w-none [&_img]:my-3 [&_img]:h-auto [&_img]:max-w-full [&_table]:my-4 [&_table]:w-full [&_td]:border [&_td]:border-slate-300 [&_td]:p-2 [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-50 [&_th]:p-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6" dangerouslySetInnerHTML={{ __html: sanitizePreview(page.contentHtml) }} />}</article>)}
                            <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end"><button type="button" onClick={() => setReviewing(false)} className={`${buttonStyle} border border-slate-200 text-slate-700 hover:bg-slate-50`}>Continue editing</button><button type="button" disabled={saving} onClick={() => void saveLesson(false)} className={`${buttonStyle} border border-cyan-200 bg-white text-cyan-800 hover:bg-cyan-50`}><Save size={16} /> Save draft</button><button type="button" disabled={saving} onClick={() => void saveLesson(true)} className={`${buttonStyle} bg-emerald-700 text-white hover:bg-emerald-800`}><Check size={16} /> {saving ? 'Publishing…' : 'Publish lesson'}</button></div>
                        </div> : <div className="space-y-5">
                            <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-cyan-800">Subtitle {editorPageIndex + 1} of {editor.pages.length}</p><h2 className="mt-1 font-display text-xl font-bold text-slate-900">{currentPage.subtitle || 'Prepare this page'}</h2></div><span className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-bold text-slate-600">{currentPage.contentType === 'video' ? 'Video lesson' : 'Text lesson'}</span></div>
                            <label className="block text-xs font-bold text-slate-700">Add subtitle<input value={currentPage.subtitle} onChange={(event) => updateCurrentPage({ subtitle: event.target.value })} maxLength={180} placeholder={`Subtitle ${editorPageIndex + 1}`} className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100" /></label>
                            <label className="block text-xs font-bold text-slate-700">Heading of reason to talk<input value={currentPage.heading} onChange={(event) => updateCurrentPage({ heading: event.target.value })} maxLength={240} placeholder="A clear heading for this page" className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100" /></label>
                            <div><p className="mb-2 text-xs font-bold text-slate-700">How will you teach this page?</p><div className="grid gap-3 sm:grid-cols-2"><button type="button" onClick={() => { updateCurrentPage({ contentType: 'text', videoUrl: '', videoDescription: '' }); setVideoFile(null); }} className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition ${currentPage.contentType === 'text' ? 'border-cyan-300 bg-cyan-50 text-cyan-900 ring-2 ring-cyan-100' : 'border-slate-200 hover:bg-slate-50'}`}><FileText size={19} /><span><b className="block text-sm">Using text</b><small className="mt-1 block text-xs opacity-70">Write a formatted reading note</small></span></button><button type="button" onClick={() => updateCurrentPage({ contentType: 'video' })} className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition ${currentPage.contentType === 'video' ? 'border-cyan-300 bg-cyan-50 text-cyan-900 ring-2 ring-cyan-100' : 'border-slate-200 hover:bg-slate-50'}`}><CirclePlay size={19} /><span><b className="block text-sm">Using video</b><small className="mt-1 block text-xs opacity-70">Upload a video with description</small></span></button></div></div>
                            {currentPage.contentType === 'text' ? <label className="block text-xs font-bold text-slate-700">Write lesson content<RichTextEditor label={`Content for subtitle ${editorPageIndex + 1}`} value={currentPage.contentHtml} onChange={(contentHtml) => updateCurrentPage({ contentHtml })} minHeight={360} /></label> : <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-4"><label className="block text-xs font-bold text-slate-700">Video link (HTTPS)<input type="url" value={currentPage.videoUrl.startsWith('/uploads/') ? '' : currentPage.videoUrl} onChange={(event) => { setVideoFile(null); updateCurrentPage({ videoUrl: event.target.value.trim() }); }} placeholder="https://example.com/lesson-video.mp4" className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100" /></label><p className="text-xs text-slate-500">Paste a direct HTTPS link to a video, or upload a file below.</p><label className="block text-xs font-bold text-slate-700">Or upload lesson video<input type="file" accept="video/mp4,video/webm,video/quicktime" onChange={(event) => setVideoFile(event.target.files?.[0] || null)} className="mt-1.5 block w-full rounded-xl border border-dashed border-slate-300 bg-white p-3 text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-cyan-800 file:px-3 file:py-2 file:text-xs file:font-bold file:text-white" /></label>{videoFile && <button type="button" disabled={saving} onClick={() => void uploadVideo()} className={`${buttonStyle} bg-cyan-800 text-white hover:bg-cyan-900`}><Upload size={15} />{saving ? 'Uploading…' : `Upload ${videoFile.name}`}</button>}{currentPage.videoUrl && <div className="rounded-xl border border-emerald-200 bg-white p-3"><video controls src={mediaUrl(currentPage.videoUrl)} className="max-h-72 w-full rounded-lg bg-slate-950" /><p className="mt-2 flex items-center gap-1 text-xs font-semibold text-emerald-800"><CheckCircle2 size={14} /> Video ready</p></div>}<label className="block text-xs font-bold text-slate-700">Video description<textarea rows={4} maxLength={4000} value={currentPage.videoDescription} onChange={(event) => updateCurrentPage({ videoDescription: event.target.value })} placeholder="Explain what students should notice in this video." className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100" /></label></div>}
                            <div className="flex flex-col-reverse justify-between gap-2 border-t border-slate-100 pt-4 sm:flex-row"><button type="button" onClick={() => { if (editorPageIndex) setEditorPageIndex((index) => index - 1); else setEditor(null); }} className={`${buttonStyle} border border-slate-200 text-slate-700 hover:bg-slate-50`}><ArrowLeft size={15} /> Previous</button><div className="flex flex-col gap-2 sm:flex-row"><button type="button" onClick={() => { const issue = validateEditor(); if (issue) setError(issue); else setReviewing(true); }} className={`${buttonStyle} border border-cyan-200 bg-white text-cyan-800 hover:bg-cyan-50`}>Preview all pages</button><button type="button" onClick={() => { if (editorPageIndex + 1 < editor.pages.length) setEditorPageIndex((index) => index + 1); else { const issue = validateEditor(); if (issue) setError(issue); else setReviewing(true); } }} className={`${buttonStyle} bg-cyan-800 text-white hover:bg-cyan-900`}>{editorPageIndex + 1 < editor.pages.length ? 'Next subtitle' : 'Check mistakes'} <ArrowRight size={15} /></button></div></div>
                        </div>}
                        {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
                    </div>
                </div>
            </section>
        </main>;
    }

    return <main className="mx-auto min-h-[calc(100vh-8rem)] w-full max-w-[1700px] px-3 py-4 text-slate-800 sm:px-6 sm:py-6">
        <div className="mb-5 flex flex-col justify-between gap-4 rounded-[28px] bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] p-5 text-white shadow-lg sm:flex-row sm:items-end sm:p-7">
            <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-teal-100">Teacher Plan · Blended Learning</p><h2 className="mt-2 font-display text-2xl font-black sm:text-3xl">{subject?.subjectName || 'Subject'} · {subject?.className || 'Class'}</h2><p className="mt-2 text-sm text-cyan-50/85">{isTeacher ? 'Choose a planned unit and subtopic to prepare text or video lessons.' : 'Choose a unit, then a subtopic and lesson to study at your own pace.'}</p></div>
            <div className="flex gap-2"><span className="rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-bold">{units.length} units</span><span className="rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-bold">{unitTopicCount} subtopics</span></div>
        </div>
        {error && !editor && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
        {loading ? <div className="animate-pulse rounded-2xl bg-white p-8 text-sm text-slate-500">Loading planned units and lessons…</div> : selectedSubtopic ? <section className="space-y-4">
            <button type="button" onClick={() => setSelectedSubtopic(null)} className={`${buttonStyle} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`}><ArrowLeft size={15} /> Back to units</button>
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-800">Unit {selectedUnit?.unitOrder}: {selectedUnit?.title}</p><h2 className="mt-1 font-display text-2xl font-black">Subtopic {selectedSubtopic.subtopicOrder}: {selectedSubtopic.title}</h2><p className="mt-2 text-sm text-slate-500">{isTeacher ? 'Create clear lesson titles and step-by-step subtitles for this planned subtopic.' : 'Choose a lesson title to start reading.'}</p></div>{isTeacher ? <ProgressRing {...getTeacherSubtopicProgress(selectedSubtopic)} /> : <ProgressRing percentage={getStudentSubtopicProgress(selectedSubtopic).percentage} caption={`${getStudentSubtopicProgress(selectedSubtopic).completed}/${getStudentSubtopicProgress(selectedSubtopic).total} titles read`} />}</div>
            {isTeacher && <button type="button" onClick={() => openEditor()} className={`${buttonStyle} bg-cyan-800 text-white shadow-sm hover:bg-cyan-900`}><Plus size={16} /> Create lesson note</button>}
            {selectedSubtopic.lessons.length ? isTeacher ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{selectedSubtopic.lessons.map((lesson) => <article key={lesson.id} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-cyan-50 text-cyan-800"><BookOpen size={18} /></span><div className="min-w-0 flex-1"><h3 className="font-display text-base font-bold text-slate-900">{lesson.title}</h3><p className="mt-1 text-xs text-slate-500">{lesson.pages.length} subtitle{lesson.pages.length === 1 ? '' : 's'} · {lesson.createdAt ? new Date(lesson.createdAt).toLocaleDateString() : 'Lesson'}</p><p className="mt-2 text-xs font-semibold text-slate-500">Teacher: {selectedUnit?.teacherName}</p></div></div><div className="mt-auto flex flex-wrap items-center gap-2 pt-4"><span className={`mr-auto rounded-full px-2.5 py-1 text-[10px] font-bold ${lesson.publishedAt ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>{lesson.publishedAt ? 'Published' : 'Draft'}</span>{lesson.publishedAt && <span className="text-[11px] font-semibold text-slate-500">{lesson.progress?.studentsCompleted || 0} read · {lesson.progress?.studentsStarted || 0} reading</span>}<button type="button" onClick={() => { setReaderLesson(lesson); setPageIndex(0); setFinished(false); }} className={`${buttonStyle} bg-cyan-800 text-white hover:bg-cyan-900`}><BookOpen size={15} />Preview</button><button type="button" onClick={() => openEditor(lesson)} className={`${buttonStyle} border border-slate-200 text-slate-700 hover:bg-slate-50`} aria-label={`Edit ${lesson.title}`}><Pencil size={15} /></button></div></article>)}</div> : <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-200 bg-slate-50 px-4 py-3"><p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-600">Lesson titles · choose one to read</p></div><div className="divide-y divide-slate-100">{selectedSubtopic.lessons.map((lesson, index) => <button key={lesson.id} type="button" onClick={() => void openStudentLesson(lesson)} className="group flex w-full items-center gap-3 px-4 py-4 text-left transition hover:bg-cyan-50/70 sm:px-5"><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${lesson.progress?.completed ? 'bg-emerald-100 text-emerald-700' : lesson.progress?.started ? 'bg-amber-100 text-amber-700' : 'bg-cyan-50 text-cyan-800'}`}>{lesson.progress?.completed ? <Check size={17} /> : <BookOpen size={17} />}</span><span className="min-w-0 flex-1"><span className="block text-[10px] font-bold uppercase tracking-[0.13em] text-cyan-800">Title {index + 1}</span><span className="mt-0.5 block font-display text-base font-bold text-slate-900">{lesson.title}</span><span className="mt-1 block text-xs text-slate-500">{lesson.progress?.completed ? 'Read' : lesson.progress?.started ? 'Reading · continue' : 'Not read yet'} · {lesson.pages.length} section{lesson.pages.length === 1 ? '' : 's'}</span></span><ChevronRight size={19} className="shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-cyan-800" /></button>)}</div></div> : <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center"><FileText size={26} className="mx-auto text-slate-300" /><p className="mt-3 text-sm font-bold text-slate-700">{isTeacher ? 'No lesson notes yet' : 'No published lessons yet'}</p><p className="mt-1 text-xs text-slate-500">{isTeacher ? 'Create a lesson note or video for this subtopic.' : 'Lessons appear here after your teacher publishes them.'}</p></div>}
        </section> : selectedUnit ? <section className="space-y-4">
            <button type="button" onClick={() => setSelectedUnit(null)} className={`${buttonStyle} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`}><ArrowLeft size={15} /> Back to subjects</button>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-800">{selectedUnit.academicYear} · {selectedUnit.className}</p><h2 className="mt-1 font-display text-2xl font-black">Unit {selectedUnit.unitOrder}: {selectedUnit.title}</h2><p className="mt-2 text-sm text-slate-500">Teacher: {selectedUnit.teacherName}</p></div>
            {selectedUnit.subtopics.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{selectedUnit.subtopics.map((subtopic, index) => {
                const progress = isTeacher
                    ? getTeacherSubtopicProgress(subtopic)
                    : { ...getStudentSubtopicProgress(subtopic), caption: `${getStudentSubtopicProgress(subtopic).completed}/${getStudentSubtopicProgress(subtopic).total} titles read` };
                return <button key={subtopic.id} type="button" onClick={() => setSelectedSubtopic(subtopic)} className="group flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-cyan-200 hover:shadow-md"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-cyan-50 text-cyan-800"><BookOpen size={19} /></span><span className="min-w-0 flex-1"><span className="text-[10px] font-bold uppercase tracking-[0.14em] text-cyan-800">Subtopic {subtopic.subtopicOrder || index + 1}</span><b className="mt-1 block font-display text-base text-slate-900">{subtopic.title}</b><small className="mt-1 block text-xs text-slate-500">{subtopic.lessons.length} {isTeacher ? 'lesson notes' : 'titles'}</small></span><ProgressRing percentage={progress.percentage} caption={progress.caption} compact /></button>;
            })}</div> : <EmptyState text="No subtopics have been added to this planned unit yet." />}
        </section> : units.length ? <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{units.map((unit, index) => <button key={unit.id} type="button" onClick={() => setSelectedUnit(unit)} className="group overflow-hidden rounded-2xl border border-slate-200 bg-white text-left shadow-sm transition hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-lg"><div className="flex min-h-[68px] items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3"><span className="min-w-0"><span className="block truncate font-display text-sm font-bold text-cyan-800">Unit {unit.unitOrder || index + 1}: {unit.title}</span><span className="mt-1 block truncate text-[10px] text-slate-500">{unit.className} · {unit.academicYear}</span></span><ChevronRight size={18} className="shrink-0 text-cyan-800 transition group-hover:translate-x-0.5" /></div>{unit.imageUrl ? <img src={`${API_ORIGIN}${unit.imageUrl}`} alt={`Unit ${unit.unitOrder || index + 1}: ${unit.title}`} loading="lazy" className="aspect-video w-full border-b border-slate-200 object-cover" /> : <div className="grid aspect-video w-full place-items-center border-b border-slate-200 bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] text-white"><BookOpen size={36} className="opacity-85" /></div>}<div className="flex items-center justify-between gap-3 px-4 py-3 text-xs"><span className="font-semibold text-slate-600">{unit.subtopics.length} subtopics</span><span className="font-bold text-cyan-800">Open unit</span></div></button>)}</div> : <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center"><BookOpen size={28} className="mx-auto text-slate-300" /><h3 className="mt-3 font-bold text-slate-800">{isTeacher ? 'No Teacher Plan units yet' : 'No units available yet'}</h3><p className="mx-auto mt-1 max-w-lg text-sm leading-6 text-slate-500">{isTeacher ? 'Create your units and subtopics in Teacher Plan first. They will automatically appear here; there is no need to create them twice.' : 'Your teacher’s planned units and subtopics will appear here when they are ready.'}</p></div>}
    </main>;
}

function EmptyState({ text }) {
    return <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-7 text-center text-sm text-slate-500">{text}</div>;
}

function ProgressRing({ percentage = 0, caption, compact = false }) {
    const value = Math.max(0, Math.min(100, Number(percentage) || 0));
    const size = compact ? 'h-12 w-12 text-[10px]' : 'h-16 w-16 text-xs';
    return <span className={`flex shrink-0 items-center gap-2 ${compact ? 'flex-col' : ''}`}>
        <span className={`grid ${size} place-items-center rounded-full p-[3px]`} style={{ background: `conic-gradient(#0e7490 ${value}%, #e2e8f0 ${value}% 100%)` }}>
            <span className="grid h-full w-full place-items-center rounded-full bg-white font-extrabold text-slate-800">{value}%</span>
        </span>
        <span className={`${compact ? 'max-w-24 text-center' : 'max-w-40'} text-[10px] font-semibold leading-4 text-slate-500`}>{caption}</span>
    </span>;
}
