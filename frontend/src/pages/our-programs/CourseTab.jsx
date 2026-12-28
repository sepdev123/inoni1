import { useEffect, useMemo, useState } from 'react';
import api from '../../lib/api';
import UnitDetailPage from './UnitDetailPage';
import TeacherPlanBlendedCourse from './TeacherPlanBlendedCourse';

const defaultModuleImage = 'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=1200&q=80';

export default function CourseTab({ subject, user }) {
    const subjectId = Number(subject?.subjectId ?? subject?.id ?? 0);
    const [modules, setModules] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [selectedUnit, setSelectedUnit] = useState(null);

    useEffect(() => {
        let active = true;
        const loadModules = async () => {
            if (!subjectId) return;
            try {
                const { data } = await api.get(`/subjects/${subjectId}/modules`);
                if (active) {
                    setModules((data.modules || []).map((module) => ({
                        ...module,
                        image: module.image || module.imageUrl || defaultModuleImage,
                        notes: (module.notes || []).map((note) => ({
                            ...note,
                            noteType: note.noteType || 'note',
                        })),
                    })));
                }
            } catch (requestError) {
                if (active) setError(requestError.response?.data?.error || 'Unable to load units.');
            } finally {
                if (active) setLoading(false);
            }
        };
        void loadModules();
        return () => { active = false; };
    }, [subjectId]);

    const summary = useMemo(() => {
        const totalNotes = modules.reduce((total, module) => total + (module.notes || []).length, 0);
        return {
            total: totalNotes,
            modules: modules.length,
        };
    }, [modules]);

    if (!subjectId) {
        return <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">Subject information is missing.</div>;
    }

    if (['teacher', 'student'].includes(user?.role)) {
        return <TeacherPlanBlendedCourse subject={subject} user={user} />;
    }

    if (selectedUnit) {
        return <UnitDetailPage subject={subject} unit={selectedUnit} user={user} onBack={() => setSelectedUnit(null)} />;
    }

    return (
        <div className="space-y-6 text-sm leading-7 text-slate-600">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-700">Module management</p>
                        <h5 className="mt-2 text-lg font-bold text-slate-800">{summary.modules} unit{summary.modules === 1 ? '' : 's'} created</h5>
                    </div>
                    <div className="rounded-full bg-white px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
                        {summary.total} note{summary.total === 1 ? '' : 's'}
                    </div>
                </div>

                {error && <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">{error}</div>}
            </div>

            {loading ? (
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-5 text-sm text-slate-500">Loading modules...</div>
            ) : (
                <div className="space-y-4">
                    {modules.length ? modules.map((module) => (
                        <button
                            type="button"
                            key={module.id}
                            onClick={() => setSelectedUnit(module)}
                            className="block w-full overflow-hidden rounded-[26px] border border-slate-200 bg-white text-left shadow-sm transition hover:border-cyan-200 hover:shadow-md"
                        >
                            <div className="h-48 w-full overflow-hidden bg-slate-100">
                                <img src={module.image || defaultModuleImage} alt={module.title} className="h-full w-full object-cover" />
                            </div>

                            <div className="p-5">
                                <div className="flex items-start justify-between gap-3">
                                    <div>
                                        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-700">Unit / module</p>
                                        <h4 className="mt-2 font-display text-3xl font-black tracking-tight text-slate-800">{module.title}</h4>
                                    </div>
                                    <span className="rounded-full bg-cyan-50 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-cyan-700">
                                        {(module.notes || []).length} notes
                                    </span>
                                </div>

                                <p className="mt-4 text-base leading-7 text-slate-600">{module.description}</p>
                            </div>
                        </button>
                    )) : (
                        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
                            No units have been created yet for this subject.
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
