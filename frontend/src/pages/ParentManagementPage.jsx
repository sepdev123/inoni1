import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, GraduationCap, Mail, Phone, Search, ShieldCheck, Trash2, UserRoundPen, Users, X } from 'lucide-react';
import api from '../lib/api';

export default function ParentManagementPage({ user, onBack }) {
  const readOnly = user?.role === 'accountant';
  const [parents, setParents] = useState([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/parents');
      setParents(data.parents || []);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load parents.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api.get('/parents')
      .then(({ data }) => { if (active) setParents(data.parents || []); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load parents.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const visible = useMemo(() => {
    const search = query.trim().toLowerCase();
    if (!search) return parents;
    return parents.filter((parent) => [
      parent.fullName,
      parent.username,
      parent.email,
      parent.phone,
      parent.children,
    ].some((value) => String(value || '').toLowerCase().includes(search)));
  }, [parents, query]);

  const paidParents = parents.filter((parent) => Number(parent.totalPaid || 0) > 0).length;
  const linkedParents = parents.filter((parent) => Boolean(parent.children?.trim())).length;
  const meetingsAttended = parents.reduce((sum, parent) => sum + Number(parent.meetingsAttended || 0), 0);

  const save = async (event) => {
    event.preventDefault();
    if (!editing?.fullName?.trim()) {
      setError('Parent name is required.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await api.patch(`/parents/${editing.id}`, {
        fullName: editing.fullName,
        email: editing.email,
        phone: editing.phone,
        password: editing.password,
      });
      setEditing(null);
      setNotice('Parent details updated successfully.');
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to update parent.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (parent) => {
    if (!window.confirm(`Delete ${parent.fullName}?`)) return;
    setDeletingId(parent.id);
    setError('');
    setNotice('');
    try {
      await api.delete(`/parents/${parent.id}`);
      setNotice(`${parent.fullName} was deleted.`);
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to delete parent.');
    } finally {
      setDeletingId(null);
    }
  };

  return <div className="parent-management-page space-y-6">
    <button onClick={onBack} className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-cyan-800 transition hover:text-cyan-950"><ArrowLeft size={17} />Back</button>
    <header className="parent-management-hero relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] p-6 text-white shadow-xl sm:p-8">
      <div className="pointer-events-none absolute -right-12 -top-16 h-60 w-60 rounded-full border-[36px] border-white/5" />
      <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-200">Family directory</p>
          <h1 className="mt-2 font-display text-3xl font-bold text-white sm:text-4xl">Parents and linked students</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-200">{readOnly ? 'Review parent contacts, linked students and fee payments.' : 'Manage parent accounts, review linked students and keep contact details current.'}</p>
        </div>
        {readOnly && <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-sm font-bold text-teal-100"><ShieldCheck size={17} />Read-only access</span>}
      </div>
    </header>

    {(error || notice) && <div role={error ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-2xl border px-4 py-4 text-sm font-semibold ${error ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
      {error ? <AlertCircle size={19} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={19} className="mt-0.5 shrink-0" />}
      <span className="flex-1">{error || notice}</span>
      <button type="button" aria-label="Dismiss message" onClick={() => { setError(''); setNotice(''); }} className="rounded-lg p-1 hover:bg-black/5"><X size={17} /></button>
    </div>}

    <section aria-label="Parent account summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Metric icon={Users} label="Total parents" value={parents.length} detail="Parent accounts" tone="blue" />
      <Metric icon={GraduationCap} label="Linked families" value={linkedParents} detail="Parents with linked students" tone="purple" />
      <Metric icon={CheckCircle2} label="Paid parents" value={paidParents} detail="At least one fee payment" tone="green" />
      <Metric icon={ShieldCheck} label="Meetings attended" value={meetingsAttended} detail="Attendance records" tone="orange" />
    </section>

    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-4 border-b border-slate-200 p-5 sm:flex-row sm:items-end sm:justify-between">
        <div><h2 className="font-display text-xl font-bold text-slate-900">Parent directory</h2><p className="mt-1 text-sm text-slate-500">Search parent details, contacts or linked students.</p></div>
        <p className="text-sm font-semibold text-slate-500">{query.trim() ? `${visible.length} of ${parents.length} parents` : `${parents.length} parents`}</p>
      </div>
      <div className="border-b border-slate-100 p-4 sm:p-5">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={19} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} type="search" aria-label="Search parents and linked students" placeholder="Search parent, child, email or phone" className="min-h-12 w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-12 pr-4 text-base text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-cyan-600 focus:bg-white focus:ring-4 focus:ring-cyan-100" />
        </label>
      </div>
      {loading ? <div className="p-14 text-center text-base text-slate-500">Loading parent records...</div>
        : visible.length ? <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-base">
            <thead className="border-b border-slate-100 bg-cyan-50 text-xs uppercase tracking-wider text-cyan-900">
              <tr><th className="px-5 py-4 font-bold">Parent</th><th className="px-5 py-4 font-bold">Contact</th><th className="px-5 py-4 font-bold">Linked students</th><th className="px-5 py-4 font-bold">Paid fees</th><th className="px-5 py-4 font-bold">Meetings</th>{!readOnly && <th className="px-5 py-4 text-right font-bold">Actions</th>}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map((parent, index) => <tr key={parent.id} className={`transition hover:bg-cyan-50/70 ${index % 2 === 0 ? 'bg-slate-50/50' : 'bg-white'}`}>
                <td className="px-5 py-4">
                  <div className="flex items-center gap-3">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-cyan-100 text-sm font-bold text-cyan-900">{parent.fullName?.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'P'}</span>
                    <span><span className="block font-bold text-slate-900">{parent.fullName}</span><span className="mt-1 block text-sm text-slate-500">{parent.username || 'Parent account'}</span></span>
                  </div>
                </td>
                <td className="px-5 py-4"><div className="space-y-1.5 text-sm text-slate-600"><span className="flex items-center gap-2"><Mail size={15} className="shrink-0 text-cyan-700" />{parent.email || 'No email'}</span><span className="flex items-center gap-2"><Phone size={15} className="shrink-0 text-cyan-700" />{parent.phone || 'No phone'}</span></div></td>
                <td className="max-w-xs whitespace-normal px-5 py-4"><span className="inline-flex items-start gap-2 text-sm font-medium leading-6 text-slate-700"><GraduationCap size={17} className="mt-1 shrink-0 text-violet-700" />{parent.children || 'No students linked'}</span></td>
                <td className="px-5 py-4"><span className="font-bold text-emerald-800">{formatAmount(parent.totalPaid)}</span></td>
                <td className="px-5 py-4"><span className="font-semibold text-slate-700">{Number(parent.meetingsAttended || 0)} attended</span><span className="mt-1 block text-sm text-slate-500">{Number(parent.meetingInvites || 0)} invitations</span></td>
                {!readOnly && <td className="px-5 py-4"><div className="flex justify-end gap-2">
                  <button type="button" onClick={() => { setError(''); setEditing({ ...parent, password: '' }); }} title="Edit parent" aria-label={`Edit ${parent.fullName}`} className="grid h-10 w-10 place-items-center rounded-xl border border-cyan-100 bg-white text-cyan-800 transition hover:bg-cyan-50"><UserRoundPen size={17} /></button>
                  <button type="button" onClick={() => remove(parent)} disabled={deletingId === parent.id} title="Delete parent" aria-label={`Delete ${parent.fullName}`} className="grid h-10 w-10 place-items-center rounded-xl border border-rose-100 bg-white text-rose-700 transition hover:bg-rose-50 disabled:opacity-50">{deletingId === parent.id ? <span className="text-xs">...</span> : <Trash2 size={17} />}</button>
                </div></td>}
              </tr>)}
            </tbody>
          </table>
        </div> : <div className="p-12 text-center"><Users className="mx-auto mb-3 text-slate-300" size={30} /><p className="font-bold text-slate-700">{query.trim() ? 'No parents match your search.' : 'No parent records found.'}</p><p className="mt-1 text-sm text-slate-500">{query.trim() ? 'Try a different name, child, email or phone.' : 'Parent accounts will appear here when they are registered.'}</p></div>}
    </section>

    {editing && <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/55 p-4 sm:p-6">
      <form onSubmit={save} className="parent-edit-dialog my-auto w-full max-w-xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-4 bg-gradient-to-br from-[#17333d] to-[#147c8f] p-5 text-white sm:p-6">
          <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-teal-200">Parent account</p><h2 className="mt-1 font-display text-2xl font-bold">Edit parent details</h2><p className="mt-1 text-sm text-slate-200">Update contact information and account access.</p></div>
          <button type="button" onClick={() => setEditing(null)} aria-label="Close edit form" className="rounded-xl p-2 text-white transition hover:bg-white/10"><X size={19} /></button>
        </header>
        <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
          <EditField label="Full name" required value={editing.fullName || ''} onChange={(value) => setEditing((current) => ({ ...current, fullName: value }))} />
          <EditField label="Email address" type="email" value={editing.email || ''} onChange={(value) => setEditing((current) => ({ ...current, email: value }))} />
          <EditField label="Phone number" type="tel" value={editing.phone || ''} onChange={(value) => setEditing((current) => ({ ...current, phone: value }))} />
          <EditField label="New password (optional)" type="password" minLength={8} autoComplete="new-password" value={editing.password || ''} onChange={(value) => setEditing((current) => ({ ...current, password: value }))} />
        </div>
        {error && <p role="alert" className="mx-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 sm:mx-6">{error}</p>}
        <footer className="flex flex-wrap justify-end gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:p-6">
          <button type="button" onClick={() => setEditing(null)} className="min-h-11 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 transition hover:bg-slate-100">Cancel</button>
          <button disabled={saving} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-cyan-700 px-5 py-3 text-sm font-bold text-white transition hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-50">{saving ? 'Saving...' : <><CheckCircle2 size={17} />Save changes</>}</button>
        </footer>
      </form>
    </div>}
  </div>;
}

function Metric({ icon: Icon, label, value, detail, tone }) {
  return <article className={`parent-metric-card parent-metric-card--${tone}`}>
    <div className="parent-metric-card__content"><span className="parent-metric-card__icon"><Icon size={23} strokeWidth={2.2} /></span><span><span className="block text-sm font-bold text-slate-600">{label}</span><span className="mt-1 block font-display text-3xl font-bold leading-none text-slate-900 sm:text-4xl">{value}</span></span></div>
    <p className="mt-5 border-t border-slate-100 pt-4 text-sm text-slate-500">{detail}</p>
  </article>;
}

function EditField({ label, onChange, ...props }) {
  return <label className="block text-sm font-bold text-slate-700">{label}<input {...props} onChange={(event) => onChange(event.target.value)} className="mt-2 min-h-12 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-base font-normal text-slate-800 outline-none transition focus:border-cyan-600 focus:ring-4 focus:ring-cyan-100" /></label>;
}

function formatAmount(amount) {
  const value = Number(amount || 0);
  return `RWF ${new Intl.NumberFormat('en-RW', { maximumFractionDigits: 0 }).format(value)}`;
}
