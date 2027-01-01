import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, CalendarDays, CheckCircle2, Clock3, Plus, Save, Trash2, X } from 'lucide-react';
import api, { API_ORIGIN } from '../lib/api';

const weekdayColumns = [
  { key: 'period', label: 'Time / period' },
  { key: 'monday', label: 'Monday' },
  { key: 'tuesday', label: 'Tuesday' },
  { key: 'wednesday', label: 'Wednesday' },
  { key: 'thursday', label: 'Thursday' },
  { key: 'friday', label: 'Friday' },
];

const emptyRow = (columns) => ({ cells: Object.fromEntries(columns.map((column) => [column.key, ''])) });
const newTimetable = () => ({
  title: '',
  level: '',
  columns: weekdayColumns.map((column) => ({ ...column })),
  rows: [emptyRow(weekdayColumns)],
});

const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const scheduleTimeMinutes = (value) => {
  const [hours, minutes] = String(value || '').slice(0, 5).split(':').map(Number);
  return Number.isFinite(hours) && Number.isFinite(minutes) ? hours * 60 + minutes : 0;
};
const schoolLogoSource = (logoUrl) => {
  if (!logoUrl) return '';
  if (logoUrl === '/forever.jpg' || /^https?:\/\//i.test(logoUrl)) return logoUrl;
  return `${API_ORIGIN}/${logoUrl.replace(/^\/+/, '')}`;
};

function ClassSchedulePanel({ user }) {
  const canCreate = ['school_admin', 'school_director', 'dos'].includes(user?.role);
  const [entries, setEntries] = useState([]);
  const [classes, setClasses] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [filterClassId, setFilterClassId] = useState('all');
  const [formClassId, setFormClassId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [dayOfWeek, setDayOfWeek] = useState('1');
  const [startsAt, setStartsAt] = useState('08:00');
  const [endsAt, setEndsAt] = useState('08:40');
  const [room, setRoom] = useState('');
  const [editingEntryId, setEditingEntryId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const activeFormClassId = formClassId || String(classes[0]?.id || '');

  const loadEntries = useCallback(() => api.get('/timetable')
    .then(({ data }) => Array.isArray(data.timetable) ? data.timetable : []), []);

  useEffect(() => {
    let active = true;
    loadEntries()
      .then((records) => {
        if (active) {
          setEntries(records);
          setError('');
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.error || 'Unable to load class timetables.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadEntries]);

  useEffect(() => {
    if (!canCreate) return undefined;
    let active = true;
    Promise.all([api.get('/classes?current=true'), api.get('/teachers')])
      .then(([classResponse, teacherResponse]) => {
        if (!active) return;
        const availableClasses = (classResponse.data.classes || []).filter((item) => item.isActive);
        setClasses(availableClasses);
        setTeachers((teacherResponse.data.teachers || []).filter((item) => item.isActive));
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.error || 'Unable to load classes and teachers.');
      });
    return () => { active = false; };
  }, [canCreate]);

  useEffect(() => {
    if (!activeFormClassId || !canCreate) return undefined;
    let active = true;
    api.get(`/classes/${activeFormClassId}/subjects`)
      .then(({ data }) => {
        if (!active) return;
        const availableSubjects = data.subjects || [];
        setSubjects(availableSubjects);
        setSubjectId((current) => {
          const currentSubject = availableSubjects.find((item) => String(item.subjectId) === String(current));
          return currentSubject ? String(currentSubject.subjectId) : availableSubjects[0] ? String(availableSubjects[0].subjectId) : '';
        });
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.error || 'Unable to load subjects for this class.');
      });
    return () => { active = false; };
  }, [activeFormClassId, canCreate]);

  const classOptions = [...new Map([
    ...classes.map((item) => [String(item.id), { id: item.id, name: item.name }]),
    ...entries.map((item) => [String(item.classId), { id: item.classId, name: item.className }]),
  ]).values()].sort((first, second) => first.name.localeCompare(second.name));
  const visibleEntries = entries
    .filter((entry) => filterClassId === 'all' || String(entry.classId) === filterClassId)
    .slice()
    .sort((first, second) => Number(first.dayOfWeek) - Number(second.dayOfWeek) || String(first.startsAt).localeCompare(String(second.startsAt)));
  const totalMinutes = visibleEntries.reduce((total, entry) => total + Math.max(0, scheduleTimeMinutes(entry.endsAt) - scheduleTimeMinutes(entry.startsAt)), 0);

  const startEditingEntry = (entry) => {
    setEditingEntryId(entry.id);
    setFormClassId(String(entry.classId));
    setSubjectId(String(entry.subjectId));
    setTeacherId(String(entry.teacherId));
    setDayOfWeek(String(entry.dayOfWeek));
    setStartsAt(String(entry.startsAt).slice(0, 5));
    setEndsAt(String(entry.endsAt).slice(0, 5));
    setRoom(entry.room || '');
    setError('');
    setNotice('');
  };

  const cancelEditingEntry = () => {
    setEditingEntryId(null);
    setSubjectId(subjects[0] ? String(subjects[0].subjectId) : '');
    setTeacherId('');
    setDayOfWeek('1');
    setStartsAt('08:00');
    setEndsAt('08:40');
    setRoom('');
  };

  const deleteEntry = async (entry) => {
    if (!window.confirm('Delete this lesson from the timetable?')) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await api.delete(`/timetable/${entry.id}`);
      setNotice(response.data.message || 'Lesson deleted.');
      setEntries(await loadEntries());
      if (editingEntryId === entry.id) cancelEditingEntry();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to delete this lesson.');
    } finally {
      setSaving(false);
    }
  };

  const saveEntry = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        classId: Number(activeFormClassId),
        subjectId: Number(subjectId),
        teacherId: Number(teacherId),
        dayOfWeek: Number(dayOfWeek),
        startsAt,
        endsAt,
        room,
      };
      const response = editingEntryId
        ? await api.put(`/timetable/${editingEntryId}`, payload)
        : await api.post('/timetable', payload);
      setNotice(response.data.message || 'Class timetable saved.');
      cancelEditingEntry();
      try {
        setEntries(await loadEntries());
      } catch (requestError) {
        setError(requestError.response?.data?.error || 'The lesson was saved, but the timetable could not be refreshed.');
      }
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to save class timetable.');
    } finally {
      setSaving(false);
    }
  };

  return <section className="overflow-hidden rounded-2xl border border-cyan-100 bg-white shadow-sm">
    <div className="flex flex-col justify-between gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:p-5">
      <div><h2 className="font-display text-xl font-bold text-slate-900">Class timetable</h2><p className="mt-1 text-sm text-slate-500">{user?.role === 'student' ? 'Your class lessons for the week.' : user?.role === 'teacher' ? 'Your teaching periods and assigned classes.' : 'Choose a class to view or add its lessons.'}</p></div>
      <div className="flex flex-wrap items-center gap-3">
        {(canCreate || classOptions.length > 1) && <label className="text-sm font-bold text-slate-700">View class<select value={filterClassId} onChange={(event) => setFilterClassId(event.target.value)} className="mt-1 block min-h-10 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium"><option value="all">{canCreate ? 'All classes' : 'All my classes'}</option>{classOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
        <span className="rounded-full bg-cyan-50 px-3 py-2 text-sm font-bold text-cyan-900">{Math.floor(totalMinutes / 60)}h {totalMinutes % 60}m weekly</span>
      </div>
    </div>
    {(error || notice) && <div role={error ? 'alert' : 'status'} className={`mx-4 mt-4 flex items-start gap-2 rounded-xl border px-3 py-3 text-sm sm:mx-5 ${error ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}><span className="flex-1">{error || notice}</span><button type="button" aria-label="Dismiss schedule message" onClick={() => { setError(''); setNotice(''); }}><X size={16} /></button></div>}
    {canCreate && <form onSubmit={saveEntry} className="grid gap-3 border-b border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-4 sm:p-5">
      <label className="text-sm font-bold text-slate-700">Class<select required value={activeFormClassId} onChange={(event) => { setSubjects([]); setSubjectId(''); setFormClassId(event.target.value); }} className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-normal"><option value="">Choose class</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label className="text-sm font-bold text-slate-700">Subject<select required value={subjectId} onChange={(event) => setSubjectId(event.target.value)} disabled={!subjects.length} className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-normal"><option value="">Choose subject</option>{subjects.map((item) => <option key={item.subjectId} value={item.subjectId}>{item.subjectName}</option>)}</select></label>
      <label className="text-sm font-bold text-slate-700">Teacher<select required value={teacherId} onChange={(event) => setTeacherId(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-normal"><option value="">Choose teacher</option>{teachers.map((item) => <option key={item.id} value={item.id}>{item.fullName}</option>)}</select></label>
      <label className="text-sm font-bold text-slate-700">Day<select value={dayOfWeek} onChange={(event) => setDayOfWeek(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-normal">{weekdays.map((day, index) => <option key={day} value={index + 1}>{day}</option>)}</select></label>
      <label className="text-sm font-bold text-slate-700">Starts at<input required type="time" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-normal" /></label>
      <label className="text-sm font-bold text-slate-700">Ends at<input required type="time" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-normal" /></label>
      <label className="text-sm font-bold text-slate-700">Room<input maxLength={80} value={room} onChange={(event) => setRoom(event.target.value)} placeholder="Optional" className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-normal" /></label>
      {editingEntryId
        ? <div className="mt-auto flex gap-2">
            <button type="button" onClick={cancelEditingEntry} className="min-h-11 flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50">Cancel</button>
            <button type="submit" disabled={saving || !classes.length || !subjects.length || !teachers.length} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-cyan-700 px-4 py-2 text-sm font-bold text-white hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-50"><Save size={17} />{saving ? 'Saving...' : 'Save changes'}</button>
          </div>
        : <button type="submit" disabled={saving || !classes.length || !subjects.length || !teachers.length} className="mt-auto inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-cyan-700 px-4 py-2 text-sm font-bold text-white hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-50"><Plus size={17} />{saving ? 'Saving...' : 'Add lesson'}</button>}
    </form>}
    {loading ? <div className="p-10 text-center text-sm text-slate-500">Loading class timetable...</div>
      : visibleEntries.length ? <div className="overflow-x-auto">
        <table className="w-full min-w-[700px] border-collapse text-left text-sm">
          <thead className="bg-cyan-50 text-cyan-950"><tr>{['Day', 'Time', 'Class', 'Subject', 'Teacher', 'Room', ...(canCreate ? ['Actions'] : [])].map((label) => <th key={label} className="border-b border-cyan-100 px-4 py-3 font-bold">{label}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">{visibleEntries.map((entry) => <tr key={entry.id} className="hover:bg-slate-50"><td className="px-4 py-3 font-semibold">{weekdays[Number(entry.dayOfWeek) - 1] || entry.dayOfWeek}</td><td className="whitespace-nowrap px-4 py-3">{String(entry.startsAt).slice(0, 5)}–{String(entry.endsAt).slice(0, 5)}</td><td className="px-4 py-3">{entry.className}</td><td className="px-4 py-3 font-semibold">{entry.subjectName}</td><td className="px-4 py-3">{entry.teacherName}</td><td className="px-4 py-3">{entry.room || '—'}</td>{canCreate && <td className="px-4 py-3"><div className="flex gap-2"><button type="button" onClick={() => startEditingEntry(entry)} className="rounded-lg border border-cyan-200 px-3 py-2 text-xs font-bold text-cyan-800 hover:bg-cyan-50">Edit</button><button type="button" onClick={() => deleteEntry(entry)} disabled={saving} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50">Delete</button></div></td>}</tr>)}</tbody>
        </table>
      </div> : <div className="p-10 text-center text-sm text-slate-500">{canCreate ? 'No lessons have been scheduled for this class yet.' : 'No timetable lessons are available for your classes yet.'}</div>}
  </section>;
}

async function fetchSchoolTimetables() {
  const { data } = await api.get('/school-timetables');
  return Array.isArray(data.timetables) ? data.timetables : [];
}

export default function SchoolTimetablePage({ user, onBack, onViewExample }) {
  const canManage = ['school_admin', 'school_director', 'dos'].includes(user?.role);
  const [timetables, setTimetables] = useState([]);
  const [school, setSchool] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [newColumnLabel, setNewColumnLabel] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const records = await fetchSchoolTimetables();
      setTimetables(records);
      setSelectedId((current) => records.some((item) => String(item.id) === String(current)) ? current : records[0]?.id ?? null);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load school timetables.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchSchoolTimetables()
      .then((records) => {
        if (!active) return;
        setTimetables(records);
        setSelectedId((current) => records.some((item) => String(item.id) === String(current)) ? current : records[0]?.id ?? null);
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.error || 'Unable to load school timetables.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    api.get('/schools')
      .then(({ data }) => {
        if (active) setSchool((data.schools || []).find((item) => String(item.id) === String(user?.schoolId)) || data.schools?.[0] || null);
      })
      .catch((requestError) => {
        if (active) console.error('[School timetable branding] Could not load school logo:', requestError.response?.data?.error || requestError.message);
      });
    return () => { active = false; };
  }, [user?.schoolId]);

  const selected = timetables.find((item) => String(item.id) === String(selectedId));
  const updateDraft = (changes) => setDraft((current) => ({ ...current, ...changes }));

  const startNew = () => {
    setError('');
    setNotice('');
    setSelectedId(null);
    setDraft(newTimetable());
    setNewColumnLabel('');
  };

  const startEditing = () => {
    if (!selected) return;
    setError('');
    setNotice('');
    setDraft({
      title: selected.title,
      level: selected.level || '',
      columns: selected.columns.map((column) => ({ ...column })),
      rows: selected.rows.map((row) => ({ cells: { ...row.cells } })),
    });
    setNewColumnLabel('');
  };

  const cancelEditing = () => {
    setDraft(null);
    setError('');
    setNewColumnLabel('');
  };

  const addColumn = (event) => {
    event.preventDefault();
    const label = newColumnLabel.trim();
    if (!label) return;
    if (draft.columns.length >= 20) {
      setError('A timetable can have no more than 20 columns.');
      return;
    }
    const key = `col_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const column = { key, label };
    updateDraft({
      columns: [...draft.columns, column],
      rows: draft.rows.map((row) => ({ cells: { ...row.cells, [key]: '' } })),
    });
    setNewColumnLabel('');
    setError('');
  };

  const removeColumn = (key) => {
    if (draft.columns.length <= 2) return;
    const columns = draft.columns.filter((column) => column.key !== key);
    updateDraft({
      columns,
      rows: draft.rows.map((row) => {
        const cells = { ...row.cells };
        delete cells[key];
        return { cells };
      }),
    });
  };

  const updateCell = (rowIndex, columnKey, value) => {
    setDraft((current) => ({
      ...current,
      rows: current.rows.map((row, index) => index === rowIndex ? { cells: { ...row.cells, [columnKey]: value } } : row),
    }));
  };

  const updateColumnLabel = (key, label) => {
    setDraft((current) => ({ ...current, columns: current.columns.map((column) => column.key === key ? { ...column, label } : column) }));
  };

  const saveTimetable = async (event) => {
    event.preventDefault();
    if (!draft.title.trim()) {
      setError('Enter a name for this timetable.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = { ...draft, title: draft.title.trim(), level: draft.level.trim() || 'General' };
      const response = selected
        ? await api.put(`/school-timetables/${selected.id}`, payload)
        : await api.post('/school-timetables', payload);
      setDraft(null);
      setNotice(response.data.message || 'Timetable saved.');
      if (!selected && response.data.id) setSelectedId(response.data.id);
      await load();
      if (!selected && response.data.id) setSelectedId(response.data.id);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to save timetable.');
    } finally {
      setSaving(false);
    }
  };

  const deleteTimetable = async () => {
    if (!selected || !window.confirm(`Delete "${selected.title}"? This cannot be undone.`)) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await api.delete(`/school-timetables/${selected.id}`);
      setSelectedId(null);
      setNotice('Timetable deleted.');
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to delete timetable.');
    } finally {
      setSaving(false);
    }
  };

  return <div className="school-timetable-page space-y-6">
    <button onClick={onBack} className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-cyan-800 transition hover:text-cyan-950"><ArrowLeft size={17} />Back to workspace</button>
    <header className="school-timetable-hero relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] p-6 text-white shadow-xl sm:p-8">
      <div className="pointer-events-none absolute -right-12 -top-16 h-60 w-60 rounded-full border-[36px] border-white/5" />
      <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
        <div className="flex items-center gap-4">
          <img src={school?.logoUrl ? schoolLogoSource(school.logoUrl) : '/ishema-mark.png'} alt={school?.logoUrl ? `${school.schoolName || 'School'} logo` : 'INONI logo'} className="h-16 w-24 shrink-0 rounded-xl bg-white p-2 object-contain shadow-sm" onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = '/ishema-mark.png'; }} />
          <div><p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-200">{school?.schoolName || 'Academic planning'}</p><h1 className="mt-2 font-display text-3xl font-bold text-white sm:text-4xl">School timetable</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-200">Create and manage class timetables. Students and teachers see schedules assigned to them.</p></div>
        </div>
        {canManage && <button onClick={startNew} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-[#155466] shadow-sm transition hover:bg-teal-50"><Plus size={18} />Add timetable</button>}
      </div>
    </header>

    {(error || notice) && <div role={error ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-2xl border px-4 py-4 text-sm font-semibold ${error ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
      {error ? <AlertCircle size={19} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={19} className="mt-0.5 shrink-0" />}
      <span className="flex-1">{error || notice}</span><button type="button" aria-label="Dismiss message" onClick={() => { setError(''); setNotice(''); }} className="rounded-lg p-1 hover:bg-black/5"><X size={17} /></button>
    </div>}

    <ClassSchedulePanel user={user} />

    {canManage && (loading ? <div className="rounded-2xl border border-slate-200 bg-white p-14 text-center text-base text-slate-500">Loading timetables...</div>
      : <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 p-4 sm:p-5">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><h2 className="font-display text-xl font-bold text-slate-900">Saved timetables</h2><p className="mt-1 text-sm text-slate-500">Choose a timetable to view or edit.</p></div><span className="w-fit rounded-full bg-cyan-50 px-3 py-1.5 text-sm font-bold text-cyan-900">{timetables.length} {timetables.length === 1 ? 'timetable' : 'timetables'}</span></div>
          {timetables.length > 0 && <div className="mt-4 flex gap-2 overflow-x-auto pb-1">{timetables.map((item) => <button key={item.id} onClick={() => { cancelEditing(); setSelectedId(item.id); }} className={`min-w-40 rounded-xl border px-4 py-3 text-left transition ${String(selectedId) === String(item.id) ? 'border-cyan-700 bg-cyan-50 text-cyan-900 shadow-sm' : 'border-slate-200 bg-white text-slate-700 hover:border-cyan-300'}`}><span className="block truncate text-sm font-bold">{item.title}</span><span className="mt-1 block truncate text-xs text-slate-500">{item.level || 'General'}</span></button>)}</div>}
        </div>
        {draft ? <form onSubmit={saveTimetable} className="p-4 sm:p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-bold text-slate-700">Timetable name<input autoFocus required maxLength={120} value={draft.title} onChange={(event) => updateDraft({ title: event.target.value })} placeholder="e.g. Primary weekly timetable" className="mt-2 min-h-12 w-full rounded-xl border border-slate-200 px-4 py-3 text-base font-normal text-slate-800 outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-100" /></label>
            <label className="block text-sm font-bold text-slate-700">Class or level<input maxLength={80} value={draft.level} onChange={(event) => updateDraft({ level: event.target.value })} placeholder="e.g. Lower primary, Nursery, Year 1" className="mt-2 min-h-12 w-full rounded-xl border border-slate-200 px-4 py-3 text-base font-normal text-slate-800 outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-100" /></label>
          </div>
          <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-cyan-100 bg-cyan-50/60 p-4 sm:flex-row sm:items-end">
            <label className="block flex-1 text-sm font-bold text-slate-700">New column<input maxLength={80} value={newColumnLabel} onChange={(event) => setNewColumnLabel(event.target.value)} placeholder="e.g. Saturday or Room" className="mt-2 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-base font-normal outline-none focus:border-cyan-600 focus:ring-4 focus:ring-cyan-100" /></label>
            <button type="button" onClick={addColumn} disabled={!newColumnLabel.trim() || draft.columns.length >= 20} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-cyan-700 px-4 py-3 text-sm font-bold text-white transition hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-50"><Plus size={17} />Add column</button>
            <button type="button" onClick={() => updateDraft({ rows: [...draft.rows, emptyRow(draft.columns)] })} disabled={draft.rows.length >= 100} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-cyan-200 bg-white px-4 py-3 text-sm font-bold text-cyan-800 transition hover:bg-cyan-50 disabled:cursor-not-allowed disabled:opacity-50"><Plus size={17} />Add row</button>
          </div>
          <div className="mt-5 overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead><tr className="bg-cyan-50">{draft.columns.map((column, index) => <th key={column.key} className="border-b border-r border-slate-200 p-3 align-top last:border-r-0"><div className="flex items-center gap-2"><input aria-label={`Column ${index + 1} name`} value={column.label} onChange={(event) => updateColumnLabel(column.key, event.target.value)} maxLength={80} className="min-w-28 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 font-bold text-slate-800 outline-none focus:border-cyan-600" />{draft.columns.length > 2 && <button type="button" onClick={() => removeColumn(column.key)} aria-label={`Remove ${column.label} column`} className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"><X size={16} /></button>}</div></th>)}<th className="w-12 border-b border-slate-200 p-2" aria-label="Row actions" /></tr></thead>
              <tbody>{draft.rows.map((row, rowIndex) => <tr key={rowIndex} className={rowIndex % 2 ? 'bg-slate-50' : 'bg-white'}>{draft.columns.map((column) => <td key={column.key} className="border-b border-r border-slate-100 p-2 last:border-r-0"><textarea aria-label={`${column.label}, row ${rowIndex + 1}`} rows={1} maxLength={500} value={row.cells[column.key] || ''} onChange={(event) => updateCell(rowIndex, column.key, event.target.value)} className="min-h-11 w-full min-w-28 resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm leading-5 text-slate-800 outline-none focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100" /></td>)}<td className="border-b border-slate-100 p-2">{draft.rows.length > 1 && <button type="button" onClick={() => updateDraft({ rows: draft.rows.filter((_, index) => index !== rowIndex) })} aria-label={`Remove row ${rowIndex + 1}`} className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"><Trash2 size={16} /></button>}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-3"><button type="button" onClick={cancelEditing} className="min-h-11 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50">Cancel</button><button disabled={saving} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-cyan-700 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-cyan-800 disabled:opacity-50"><Save size={17} />{saving ? 'Saving...' : 'Save timetable'}</button></div>
        </form> : selected ? <div className="p-4 sm:p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start"><div><p className="inline-flex items-center gap-2 rounded-full bg-cyan-50 px-3 py-1.5 text-sm font-bold text-cyan-900"><CalendarDays size={16} />{selected.level || 'General'}</p><h3 className="mt-3 font-display text-2xl font-bold text-slate-900">{selected.title}</h3></div>{canManage && <div className="flex flex-wrap gap-2"><button onClick={startEditing} className="min-h-10 rounded-xl bg-cyan-700 px-4 py-2 text-sm font-bold text-white transition hover:bg-cyan-800">Edit timetable</button><button onClick={deleteTimetable} disabled={saving} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-rose-200 bg-white px-4 py-2 text-sm font-bold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"><Trash2 size={16} />Delete</button></div>}</div>
          <div className="mt-5 overflow-x-auto rounded-2xl border border-slate-200"><table className="w-full min-w-[680px] border-collapse text-left text-base"><thead className="bg-cyan-50 text-cyan-950"><tr>{selected.columns.map((column) => <th key={column.key} className="border-b border-r border-cyan-100 px-4 py-4 text-sm font-bold last:border-r-0">{column.label}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{selected.rows.map((row, rowIndex) => <tr key={rowIndex} className={rowIndex % 2 === 0 ? 'bg-white' : 'bg-cyan-50/40'}>{selected.columns.map((column) => <td key={column.key} className="whitespace-pre-wrap border-r border-slate-100 px-4 py-4 align-top text-slate-700 last:border-r-0">{row.cells?.[column.key] || '—'}</td>)}</tr>)}</tbody></table></div>
          <p className="mt-4 flex items-center gap-2 text-sm text-slate-500"><Clock3 size={16} />Last updated {selected.updatedAt ? new Date(selected.updatedAt).toLocaleString() : 'recently'}</p>
        </div> : <div className="p-12 text-center"><CalendarDays className="mx-auto mb-3 text-slate-300" size={34} /><h3 className="font-display text-xl font-bold text-slate-800">{timetables.length ? 'Select a timetable' : 'No timetables saved yet'}</h3><p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-500">{timetables.length ? 'Choose one of the saved timetables above to view its rows and columns.' : canManage ? 'Add a timetable to start building your school schedule. You can add rows and columns, then save it for everyone in your school.' : 'Your school has not published a timetable yet.'}</p>{!timetables.length && canManage && <button onClick={startNew} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-cyan-700 px-5 py-3 text-sm font-bold text-white hover:bg-cyan-800"><Plus size={17} />Add timetable</button>}{!timetables.length && onViewExample && <button onClick={onViewExample} className="mt-5 block w-full text-sm font-bold text-cyan-800 underline underline-offset-4">View previous sample timetable</button>}</div>}
      </section>)}
  </div>;
}
