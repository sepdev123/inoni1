import { useEffect, useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, GraduationCap, Plus, Save, Search, Users } from 'lucide-react';
import api from '../lib/api';
import DosClassManagementPage from './DosClassManagementPage';

const sections = [
  ['class-subject-dashboard', 'Dashboard'],
  ['class-subject-classes', 'Classes'],
  ['class-subject-subjects', 'Subjects'],
  ['class-subject-teachers', 'Add teacher on class'],
];
const EMPTY_CLASSES = [];
const emptySubject = () => ({ name: '', abbreviation: '', reportMaxScore: '100' });

export default function SdmsWorkspacePage({ activePage, onNavigate }) {
  const [data, setData] = useState({ configuration: null, schoolType: '', classes: [], counts: {} });
  const [subjects, setSubjects] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [classSubjects, setClassSubjects] = useState([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [subjectDrafts, setSubjectDrafts] = useState([emptySubject()]);
  const [subjectSearch, setSubjectSearch] = useState('');
  const [teacherSearch, setTeacherSearch] = useState('');
  const [selectedTeacherId, setSelectedTeacherId] = useState('');
  const [suffixes, setSuffixes] = useState(['A']);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setError('');
    try {
      const [structureResponse, subjectsResponse, teachersResponse, assignmentsResponse] = await Promise.all([
        api.get('/sdms'), api.get('/subjects'), api.get('/teachers'), api.get('/teacher-assignments'),
      ]);
      setData(structureResponse.data);
      setSubjects(subjectsResponse.data.subjects || []);
      setTeachers((teachersResponse.data.teachers || []).filter((teacher) => teacher.isActive));
      setAssignments(assignmentsResponse.data.assignments || []);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load school structure.');
    }
  };

  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!selectedClassId) return undefined;
    let active = true;
    api.get(`/classes/${selectedClassId}/subjects`)
      .then(({ data: response }) => { if (active) setClassSubjects(response.subjects || []); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load class subjects.'); });
    return () => { active = false; };
  }, [selectedClassId, subjects.length, assignments.length]);

  const classes = data.classes || EMPTY_CLASSES;
  const selectedClass = classes.find((item) => String(item.id) === String(selectedClassId));
  const filteredTeachers = useMemo(() => teachers.filter((teacher) => `${teacher.fullName} ${teacher.email}`.toLowerCase().includes(teacherSearch.toLowerCase())), [teachers, teacherSearch]);
  const existingClassSubjects = classSubjects.filter((item) => `${item.subjectName} ${item.subjectCode}`.toLowerCase().includes(subjectSearch.toLowerCase()));
  const selectedProgramGroups = useMemo(() => {
    const groups = new Map();
    classes.filter((item) => item.status !== 'pending').forEach((item) => {
      const group = item.categoryName || 'Other classes';
      groups.set(group, [...(groups.get(group) || []), item]);
    });
    return [...groups.entries()];
  }, [classes]);

  const addSuffix = () => {
    const next = String.fromCharCode(suffixes[suffixes.length - 1].charCodeAt(0) + 1);
    if (next.charCodeAt(0) > 90) return setError('A class can have suffixes from A to Z.');
    setSuffixes((current) => [...current, next]);
  };
  const chooseSuffixBase = (value) => {
    setSelectedClassId(value);
    const schoolClass = classes.find((item) => String(item.id) === String(value));
    const usedSuffixes = new Set(classes
      .filter((item) => item.baseClass === schoolClass?.baseClass && item.suffix)
      .map((item) => item.suffix));
    const nextSuffix = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find((letter) => !usedSuffixes.has(letter)) || 'A';
    setSuffixes([nextSuffix]);
  };

  const createSuffixes = async () => {
    if (!selectedClass) return setError('Choose a base class first.');
    setBusy(true); setError(''); setNotice('');
    try {
      const { data: response } = await api.post(`/sdms/classes/${selectedClass.id}/suffixes`, { suffixes });
      setNotice(response.message);
      const usedSuffixes = new Set([
        ...classes.filter((item) => item.baseClass === selectedClass.baseClass).map((item) => item.suffix).filter(Boolean),
        ...suffixes,
      ]);
      setSuffixes(['ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find((letter) => !usedSuffixes.has(letter)) || 'A']);
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to submit class suffixes.');
    } finally { setBusy(false); }
  };

  const updateDraft = (index, field, value) => setSubjectDrafts((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: value } : item));
  const subjectCode = (draft, index) => {
    const base = (draft.abbreviation || draft.name.split(/\s+/).map((word) => word[0]).join('')).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    return base ? `${base}${String(index + 1).padStart(3, '0')}` : '';
  };

  const saveSubjects = async (event) => {
    event.preventDefault();
    if (!selectedClass) return setError('Choose a class first.');
    if (!subjectDrafts.length || subjectDrafts.some((item) => !item.name.trim() || !Number(item.reportMaxScore))) return setError('Enter a subject name and valid report maximum score for every subject.');
    setBusy(true); setError(''); setNotice('');
    try {
      const codes = new Set(subjects.map((item) => item.code));
      const payloads = subjectDrafts.map((item, index) => {
        const draftCode = subjectCode(item, index);
        let code = draftCode;
        let sequence = index + 1;
        while (codes.has(code)) { sequence += 1; code = `${draftCode.replace(/\d+$/, '')}${String(sequence).padStart(3, '0')}`; }
        codes.add(code);
        return { name: item.name.trim(), code, reportMaxScore: Number(item.reportMaxScore), classId: selectedClass.id };
      });
      for (const payload of payloads) await api.post('/subjects', payload);
      setNotice(`${payloads.length} subject${payloads.length === 1 ? '' : 's'} added to ${selectedClass.name}.`);
      setSubjectDrafts([emptySubject()]);
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to create the class subjects.');
    } finally { setBusy(false); }
  };

  const saveSubjectEdit = async (subject) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await api.put(`/subjects/${subject.subjectId}`, { name: subject.subjectName, reportMaxScore: Number(subject.reportMaxScore || 100) });
      setNotice('Subject details updated.'); await load();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to update the subject.');
    } finally { setBusy(false); }
  };

  const assignTeacher = async () => {
    if (!selectedClass || !selectedSubjectId || !selectedTeacherId) return setError('Choose a class, subject and teacher.');
    const subject = classSubjects.find((item) => item.subjectId === Number(selectedSubjectId));
    if (!subject) return setError('Choose a valid subject for this class.');
    setBusy(true); setError(''); setNotice('');
    try {
      await api.post('/teacher-assignments', { classId: selectedClass.id, subjectId: subject.subjectId, teacherId: Number(selectedTeacherId) });
      setNotice(`${subject.subjectName} was assigned to the selected teacher.`);
      setSelectedSubjectId('');
      setSelectedTeacherId('');
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to assign the teacher.');
    } finally { setBusy(false); }
  };

  const section = sections.some(([id]) => id === activePage) ? activePage : sections[0][0];
  if (section === 'class-subject-classes') return <div className="space-y-5"><div><p className="text-xs font-bold uppercase tracking-wider text-blue-700">Class &amp; Subject</p><h1 className="mt-1 font-display text-2xl font-bold">Classes</h1></div><ClassSuffixes classes={classes} selectedClassId={selectedClassId} onSelect={chooseSuffixBase} suffixes={suffixes} onAddSuffix={addSuffix} onRemoveSuffix={() => setSuffixes((current) => current.length > 1 ? current.slice(0, -1) : current)} onCreate={createSuffixes} busy={busy} />{error && <Notice error>{error}</Notice>}{notice && <Notice>{notice}</Notice>}<DosClassManagementPage t={{}} onBack={() => onNavigate('class-subject-dashboard')} /></div>;

  return <div className="space-y-6">
    <header className="rounded-3xl bg-[#0d4f98] p-6 text-white shadow-xl sm:p-8">
      <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-blue-100">Director of Studies · {data.schoolType || 'School structure'}</p>
      <h1 className="mt-2 font-display text-2xl font-bold sm:text-3xl">Class &amp; Subject</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-blue-100">Manage the school’s learning stages, class subjects and teacher assignments.</p>
      <nav className="mt-5 flex flex-wrap gap-2">{sections.map(([id, label]) => <button key={id} type="button" onClick={() => onNavigate(id)} className={`rounded-lg px-3 py-2 text-xs font-bold ${id === section ? 'bg-white text-blue-900' : 'bg-white/10 text-white hover:bg-white/20'}`}>{label}</button>)}</nav>
    </header>
    {(error || notice) && <Notice error={Boolean(error)}>{error || notice}</Notice>}
    {section === 'class-subject-dashboard' && <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Metric icon={GraduationCap} title="School categories" value={data.counts?.categories ?? new Set(classes.filter((item) => item.isActive).map((item) => item.categoryCode)).size} />
      <Metric icon={GraduationCap} title="Classes" value={data.counts?.classes ?? classes.filter((item) => item.isActive).length} />
      <Metric icon={BookOpen} title="Subjects" value={data.counts?.subjects ?? subjects.length} />
      <Metric icon={Users} title="Teacher assignments" value={data.counts?.assignments ?? assignments.length} />
    </section>}
    {section === 'class-subject-dashboard' && <div className="grid gap-5 lg:grid-cols-2">{selectedProgramGroups.map(([category, items]) => <section key={category} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-display text-base font-bold">{category}</h2><div className="mt-4 flex flex-wrap gap-2">{items.map((item) => <span key={item.id} className="rounded-full bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-900">{item.name}{item.programName ? ` · ${item.programName}` : ''}</span>)}</div></section>)}</div>}
    {section === 'class-subject-subjects' && <section className="grid gap-5 lg:grid-cols-[1fr_1fr]">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-display text-lg font-bold">Add subjects to a class</h2><label className="mt-4 grid gap-2 text-xs font-bold text-slate-600">Class<select value={selectedClassId} onChange={(event) => setSelectedClassId(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-normal"><option value="">Choose class</option>{classes.filter((item) => item.isActive).map((item) => <option key={item.id} value={item.id}>{item.name}{item.programName ? ` · ${item.programName}` : ''}</option>)}</select></label>
        {selectedClass && <form onSubmit={saveSubjects} className="mt-5 space-y-4">{subjectDrafts.map((draft, index) => <div key={index} className="grid gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3 sm:grid-cols-2"><label className="grid gap-1 text-xs font-semibold text-slate-600">Subject name<input required value={draft.name} onChange={(event) => updateDraft(index, 'name', event.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" /></label><label className="grid gap-1 text-xs font-semibold text-slate-600">Abbreviation<input value={draft.abbreviation} onChange={(event) => updateDraft(index, 'abbreviation', event.target.value.toUpperCase())} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" /></label><label className="grid gap-1 text-xs font-semibold text-slate-600">Report maximum score<input type="number" min="1" max="1000" required value={draft.reportMaxScore} onChange={(event) => updateDraft(index, 'reportMaxScore', event.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" /></label><div className="flex items-end justify-between text-xs text-slate-500"><span>Generated subject code</span><b className="font-mono text-blue-800">{subjectCode(draft, index) || '—'}</b></div></div>)}<div className="flex flex-wrap gap-2"><button type="button" onClick={() => setSubjectDrafts((current) => [...current, emptySubject()])} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700"><Plus size={14} />Add another</button><button disabled={busy} className="flex items-center gap-2 rounded-lg bg-blue-800 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"><Save size={14} />Save subjects</button></div></form>}
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between gap-3"><h2 className="font-display text-lg font-bold">Class subject preview</h2><label className="flex items-center gap-2 rounded-lg border border-slate-200 px-2 py-1.5 text-slate-400"><Search size={14} /><input value={subjectSearch} onChange={(event) => setSubjectSearch(event.target.value)} placeholder="Search" className="w-24 text-xs outline-none" /></label></div><div className="mt-4 space-y-3">{existingClassSubjects.map((subject) => <SubjectRow key={subject.subjectId} subject={subject} onSave={saveSubjectEdit} busy={busy} />)}{selectedClassId && !existingClassSubjects.length && <p className="py-8 text-center text-sm text-slate-400">No subjects have been added to this class yet.</p>}</div></div>
    </section>}
    {section === 'class-subject-teachers' && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-display text-lg font-bold">Assign a teacher to a class subject</h2><p className="mt-1 text-xs text-slate-500">Select a class, a subject and one of the school’s active teachers.</p></div><label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-slate-400"><Search size={15} /><input value={teacherSearch} onChange={(event) => setTeacherSearch(event.target.value)} placeholder="Search teachers" className="w-40 text-xs outline-none" /></label></div>
      <div className="mt-5 grid gap-4 md:grid-cols-3"><label className="grid gap-2 text-xs font-bold text-slate-600">Class<select value={selectedClassId} onChange={(event) => { setSelectedClassId(event.target.value); setClassSubjects([]); setSelectedSubjectId(''); setSelectedTeacherId(''); }} className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-normal"><option value="">Choose class</option>{classes.filter((item) => item.isActive).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="grid gap-2 text-xs font-bold text-slate-600">Subject<select disabled={!selectedClass} value={selectedSubjectId} onChange={(event) => setSelectedSubjectId(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-normal"><option value="">Choose an unassigned subject</option>{classSubjects.filter((subject) => !assignments.some((item) => item.classId === Number(selectedClassId) && item.subjectId === subject.subjectId)).map((item) => <option key={item.subjectId} value={item.subjectId}>{item.subjectName} · {item.subjectCode}</option>)}</select></label><label className="grid gap-2 text-xs font-bold text-slate-600">Teacher<select value={selectedTeacherId} onChange={(event) => setSelectedTeacherId(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-normal"><option value="">Choose teacher</option>{filteredTeachers.map((item) => <option key={item.id} value={item.id}>{item.fullName}</option>)}</select></label></div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-blue-50 p-4"><p className="text-sm text-blue-900">{selectedClass?.name || 'Class'} · {classSubjects.find((subject) => subject.subjectId === Number(selectedSubjectId))?.subjectName || 'Select a subject'} · {teachers.find((item) => String(item.id) === selectedTeacherId)?.fullName || 'Select a teacher'}</p><button disabled={busy || !selectedTeacherId || !selectedSubjectId || !selectedClassId} onClick={assignTeacher} className="flex items-center gap-2 rounded-lg bg-blue-800 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50"><CheckCircle2 size={15} />Finish assignment</button></div>
      <div className="mt-5 divide-y divide-slate-100">{assignments.filter((item) => !selectedClassId || item.classId === Number(selectedClassId)).map((item) => <p key={`${item.classId}-${item.subjectId}`} className="py-3 text-xs text-slate-600"><b>{item.className}</b> · {item.subjectName} — {item.teacherName}</p>)}</div>
    </section>}
  </div>;
}

function ClassSuffixes({ classes, selectedClassId, onSelect, suffixes, onAddSuffix, onRemoveSuffix, onCreate, busy }) {
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-display text-lg font-bold">Create class room suffixes</h2><p className="mt-1 text-xs text-slate-500">Classes with suffixes remain in the same learning group but have separate timetables.</p><div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]"><select value={selectedClassId} onChange={(event) => onSelect(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm"><option value="">Choose a base class</option>{classes.filter((item) => item.isActive).map((item) => <option key={item.id} value={item.id}>{item.name} {item.programName ? `· ${item.programName}` : ''}</option>)}</select><button type="button" onClick={onAddSuffix} className="rounded-xl border border-blue-200 px-4 py-3 text-xs font-bold text-blue-800">Add suffix</button></div><div className="mt-4 flex flex-wrap gap-2">{suffixes.map((suffix, index) => <span key={`${suffix}-${index}`} className="rounded-lg bg-blue-50 px-3 py-2 text-xs font-bold text-blue-900">{suffix}</span>)}</div><div className="mt-4 flex justify-between"><button type="button" onClick={onRemoveSuffix} disabled={suffixes.length < 2} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 disabled:opacity-40">Remove last</button><button type="button" disabled={busy || !selectedClassId} onClick={onCreate} className="rounded-lg bg-blue-800 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{busy ? 'Sending...' : 'Create suffixes'}</button></div></section>;
}

function SubjectRow({ subject, onSave, busy }) {
  const [name, setName] = useState(subject.subjectName);
  const [reportMaxScore, setReportMaxScore] = useState(String(subject.reportMaxScore || 100));
  return <div className="grid gap-2 rounded-xl border border-slate-100 p-3 sm:grid-cols-[1fr_110px_100px]"><label className="grid gap-1 text-[10px] font-semibold text-slate-500">Subject<input value={name} onChange={(event) => setName(event.target.value)} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-700" /></label><label className="grid gap-1 text-[10px] font-semibold text-slate-500">Report max<input type="number" min="1" max="1000" value={reportMaxScore} onChange={(event) => setReportMaxScore(event.target.value)} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-700" /></label><div className="flex items-end justify-between"><code className="pb-2 text-[10px] text-blue-800">{subject.subjectCode}</code><button type="button" disabled={busy} onClick={() => onSave({ ...subject, subjectName: name, reportMaxScore })} className="rounded-lg bg-blue-50 px-2 py-2 text-[10px] font-bold text-blue-800 disabled:opacity-50">Save</button></div></div>;
}

function Metric({ icon: Icon, title, value }) {
  return <article className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><span className="grid h-11 w-11 place-items-center rounded-xl bg-blue-50 text-blue-800"><Icon size={21} /></span><div><p className="text-xs font-semibold text-slate-500">{title}</p><p className="mt-1 text-2xl font-bold text-slate-800">{value}</p></div></article>;
}

function Notice({ error = false, children }) {
  return <p role={error ? 'alert' : 'status'} className={`rounded-xl px-4 py-3 text-sm ${error ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>{children}</p>;
}
