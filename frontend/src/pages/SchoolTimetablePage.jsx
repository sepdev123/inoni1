import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, CalendarDays, CheckCircle2, Clock3, Plus, Save, Trash2, X } from 'lucide-react';
import api from '../lib/api';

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

export default function SchoolTimetablePage({ user, onBack, onViewExample }) {
  const canManage = ['admin', 'dos', 'school_admin', 'school_director'].includes(user?.role);
  const [timetables, setTimetables] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [newColumnLabel, setNewColumnLabel] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/school-timetables');
      const records = Array.isArray(data.timetables) ? data.timetables : [];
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
    api.get('/school-timetables')
      .then(({ data }) => {
        if (!active) return;
        const records = Array.isArray(data.timetables) ? data.timetables : [];
        setTimetables(records);
        setSelectedId(records[0]?.id ?? null);
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.error || 'Unable to load school timetables.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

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
        <div><p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-200">Academic planning</p><h1 className="mt-2 font-display text-3xl font-bold text-white sm:text-4xl">School timetable</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-200">Create and manage weekly timetables. Your changes are saved to the school database.</p></div>
        {canManage && <button onClick={startNew} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-[#155466] shadow-sm transition hover:bg-teal-50"><Plus size={18} />Add timetable</button>}
      </div>
    </header>

    {(error || notice) && <div role={error ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-2xl border px-4 py-4 text-sm font-semibold ${error ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
      {error ? <AlertCircle size={19} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={19} className="mt-0.5 shrink-0" />}
      <span className="flex-1">{error || notice}</span><button type="button" aria-label="Dismiss message" onClick={() => { setError(''); setNotice(''); }} className="rounded-lg p-1 hover:bg-black/5"><X size={17} /></button>
    </div>}

    {loading ? <div className="rounded-2xl border border-slate-200 bg-white p-14 text-center text-base text-slate-500">Loading timetables...</div>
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
      </section>}
  </div>;
}
