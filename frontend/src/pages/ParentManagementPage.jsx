import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, GraduationCap, Mail, Phone, Search, ShieldCheck, Trash2, UserPlus, UserRoundPen, Users, X } from 'lucide-react';
import OverviewMetricCard from '../components/OverviewMetricCard';
import api from '../lib/api';
import { rwandaLocationOptions } from '../data/rwanda-location-options';

const locationParents = { province_code: 'province_name', district_code: 'district_name', sector_code: 'sector_name', cell_code: 'cell_name', village_code: 'village_name' };

function locationChoices(code, parentCode, parentValue) {
  const seen = new Map();
  rwandaLocationOptions.forEach((item) => {
    if (!item[code] || (parentValue && String(item[parentCode]) !== String(parentValue))) return;
    const value = String(item[locationParents[code]] || item[code]);
    if (!seen.has(value)) seen.set(value, value);
  });
  return [...seen.values()];
}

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
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkAdmission, setLinkAdmission] = useState('');
  const [linkStudent, setLinkStudent] = useState(null);
  const [linkSlots, setLinkSlots] = useState([]);
  const [linkStep, setLinkStep] = useState(0);
  const [linkForm, setLinkForm] = useState({ parentRole: '', fullName: '', email: '', phone: '', gender: '', province: '', district: '', sector: '', cell: '', village: '', nationalId: '', password: '', confirmPassword: '', isPrimary: false });
  const [linkLoading, setLinkLoading] = useState(false);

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
  const displayedLinkSlots = linkStudent && !linkSlots.length
    ? ['mother', 'father', 'guardian'].map((role) => ({ role, name: '', email: '', phone: '', primary: false, linked: false }))
    : linkSlots;
  const provinces = useMemo(() => locationChoices('province_code'), []);
  const districts = useMemo(() => locationChoices('district_code', 'province_name', linkForm.province), [linkForm.province]);
  const sectors = useMemo(() => locationChoices('sector_code', 'district_name', linkForm.district), [linkForm.district]);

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

  const loadLinkPrefill = async () => {
    if (!linkAdmission.trim()) return setError('Enter a student admission number.');
    setLinkLoading(true);
    setError('');
    setLinkStep(0);
    setLinkForm((current) => ({ ...current, parentRole: '', fullName: '', email: '', phone: '', isPrimary: false }));
    try {
      const { data } = await api.post('/parents/prefill', { admissionNumber: linkAdmission.trim() }, { toastDisabled: true });
      setLinkStudent(data.student);
      setLinkSlots(data.slots || []);
    } catch (requestError) {
      setLinkStudent(null);
      setLinkSlots([]);
      setError(requestError.response?.data?.error || 'Unable to load student parent details.');
    } finally {
      setLinkLoading(false);
    }
  };

  const chooseLinkSlot = (slot) => {
    setLinkForm((current) => {
      const keepEnteredDetails = !current.parentRole || current.parentRole === slot.role;
      return {
        ...current,
        parentRole: slot.role,
        fullName: keepEnteredDetails ? current.fullName || slot.name || '' : slot.name || '',
        email: keepEnteredDetails ? current.email || slot.email || '' : slot.email || '',
        phone: keepEnteredDetails ? current.phone || slot.phone || '' : slot.phone || '',
        isPrimary: current.parentRole === slot.role ? current.isPrimary : Boolean(slot.primary),
      };
    });
  };

  const nextLinkStep = (event) => {
    event.preventDefault();
    setError('');
    if (linkStep === 0) {
      if (!linkStudent || linkStudent.admissionNumber !== linkAdmission.trim()) return setError('Load the correct student admission number first.');
      if (!linkForm.parentRole) return setError('Choose Mother, Father or Guardian.');
      if (!linkForm.fullName.trim()) return setError('Parent name is required.');
      if (!linkForm.email.trim() && !linkForm.phone.trim()) return setError('Enter either email or phone number.');
      if (linkForm.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(linkForm.email.trim())) return setError('Enter a valid email address.');
      setLinkStep(1);
      return;
    }
    setLinkStep(2);
  };

  const submitLink = async (event) => {
    event.preventDefault();
    if (linkForm.password && linkForm.password.length < 8) return setError('Password must be at least 8 characters.');
    if (linkForm.password !== linkForm.confirmPassword) return setError('Passwords do not match.');
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await api.post('/parents/link', {
        admissionNumber: linkAdmission.trim(),
        ...linkForm,
      }, { toastDisabled: true });
      setNotice('Parent account linked successfully.');
      setLinkOpen(false);
      setLinkStudent(null);
      setLinkSlots([]);
      setLinkStep(0);
      setLinkForm({ parentRole: '', fullName: '', email: '', phone: '', gender: '', province: '', district: '', sector: '', cell: '', village: '', nationalId: '', password: '', confirmPassword: '', isPrimary: false });
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to link parent account.');
    } finally {
      setSaving(false);
    }
  };

  return <div className="parent-management-page space-y-6">
    <button onClick={onBack} className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-cyan-800 transition hover:text-cyan-950"><ArrowLeft size={17} />Back</button>
    <header className="parent-management-hero inoni-page-heading relative overflow-hidden rounded-3xl p-6 text-white shadow-xl sm:p-8">
      <div className="pointer-events-none absolute -right-12 -top-16 h-60 w-60 rounded-full border-[36px] border-white/5" />
      <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
        <div>
          <p className="inoni-page-heading-eyebrow">Family directory</p>
          <h1 className="inoni-page-heading-title font-display">Parents and linked students</h1>
          <p className="inoni-page-heading-description max-w-2xl">{readOnly ? 'Review parent contacts, linked students and fee payments.' : 'Manage parent accounts, review linked students and keep contact details current.'}</p>
        </div>
        {!readOnly && <button type="button" onClick={() => { setLinkOpen(true); setLinkStep(0); setError(''); setNotice(''); }} className="inline-flex items-center gap-2 rounded-xl bg-teal-300 px-4 py-3 text-sm font-bold text-[#17333d]"><UserPlus size={18} />Parent join</button>}
        {readOnly && <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-sm font-bold text-teal-100"><ShieldCheck size={17} />Read-only access</span>}
      </div>
    </header>

    {(error || notice) && <div role={error ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-2xl border px-4 py-4 text-sm font-semibold ${error ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
      {error ? <AlertCircle size={19} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={19} className="mt-0.5 shrink-0" />}
      <span className="flex-1">{error || notice}</span>
      <button type="button" aria-label="Dismiss message" onClick={() => { setError(''); setNotice(''); }} className="rounded-lg p-1 hover:bg-black/5"><X size={17} /></button>
    </div>}

    {linkOpen && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/55 p-4">
      <form onSubmit={linkStep === 2 ? submitLink : nextLinkStep} className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white shadow-2xl">
        <header className="rounded-t-3xl bg-[#17333d] px-6 py-6 text-white">
          <div className="flex items-start justify-between gap-4">
            <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-teal-200">Parent join</p><h2 className="mt-2 font-display text-2xl font-bold">Register and link your child</h2><p className="mt-2 text-sm text-slate-300">Start with the student admission number.</p></div>
            <button type="button" aria-label="Close parent join" onClick={() => setLinkOpen(false)} className="rounded-lg p-2 text-slate-300 hover:bg-white/10"><X size={20} /></button>
          </div>
          <div className="mt-5 grid grid-cols-3 gap-2">{['Parent & child', 'Location', 'Account'].map((label, index) => <div key={label} className={`rounded-lg px-2 py-2 text-center text-[10px] font-bold ${linkStep >= index ? 'bg-teal-400 text-[#17333d]' : 'bg-white/10 text-slate-300'}`}>{index + 1}. {label}</div>)}</div>
        </header>
        <div className="p-6">
          {linkStep === 0 && <>
            <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
              <label className="grid gap-2 text-xs font-bold text-slate-600">Student admission number<input value={linkAdmission} onChange={(event) => { setLinkAdmission(event.target.value); setLinkStudent(null); setLinkSlots([]); setLinkStep(0); setLinkForm({ parentRole: '', fullName: '', email: '', phone: '', gender: '', province: '', district: '', sector: '', cell: '', village: '', nationalId: '', password: '', confirmPassword: '', isPrimary: false }); }} required className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal" /></label>
              <button type="button" onClick={loadLinkPrefill} disabled={linkLoading} className="min-h-11 self-end rounded-xl border border-cyan-200 px-4 text-sm font-bold text-cyan-700 disabled:opacity-50">{linkLoading ? 'Loading...' : 'Load student & parent details'}</button>
            </div>
            {linkStudent && <p className="mt-4 rounded-xl bg-cyan-50 px-4 py-3 text-sm text-cyan-900">Student: <b>{linkStudent.fullName}</b> ({linkStudent.admissionNumber}). Choose your parent/guardian role. You can edit the prefilled details.</p>}
            {displayedLinkSlots.length > 0 && <div className="mt-4 grid gap-2 sm:grid-cols-3">{displayedLinkSlots.map((slot) => <button type="button" key={slot.role} disabled={slot.linked} onClick={() => chooseLinkSlot(slot)} className={`rounded-xl border p-3 text-left text-sm ${linkForm.parentRole === slot.role ? 'border-cyan-600 bg-cyan-50' : 'border-slate-200'} disabled:opacity-50`}><b className="capitalize">{slot.role}</b>{slot.primary ? ' · Primary' : ''}<span className="mt-1 block text-xs text-slate-700">{slot.name || 'Name unavailable'}</span>{slot.email && <span className="block text-xs text-slate-500">{slot.email}</span>}{slot.phone && <span className="block text-xs text-slate-500">{slot.phone}</span>}{slot.linked && <span className="mt-1 block text-xs font-semibold text-emerald-700">Already linked</span>}</button>)}</div>}
            {linkForm.parentRole && <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-bold text-slate-600">Parent/guardian name<input value={linkForm.fullName} onChange={(event) => setLinkForm((current) => ({ ...current, fullName: event.target.value }))} required className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal" /></label>
              <label className="grid gap-1 text-xs font-bold text-slate-600">Gender<select value={linkForm.gender} onChange={(event) => setLinkForm((current) => ({ ...current, gender: event.target.value }))} className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal"><option value="">Select gender</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></select></label>
              <label className="grid gap-1 text-xs font-bold text-slate-600">Email<input type="email" value={linkForm.email} onChange={(event) => setLinkForm((current) => ({ ...current, email: event.target.value }))} className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal" /></label>
              <label className="grid gap-1 text-xs font-bold text-slate-600">Phone<input type="tel" value={linkForm.phone} onChange={(event) => setLinkForm((current) => ({ ...current, phone: event.target.value }))} className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal" /></label>
              <label className="sm:col-span-2 flex items-center gap-2 text-sm font-semibold text-slate-700"><input type="checkbox" checked={linkForm.isPrimary} onChange={(event) => setLinkForm((current) => ({ ...current, isPrimary: event.target.checked }))} />Primary parent/main contact (optional)</label>
            </div>}
          </>}
          {linkStep === 1 && <div className="grid gap-3 sm:grid-cols-2">
            <LocationSelect label="Province" value={linkForm.province} onChange={(value) => setLinkForm((current) => ({ ...current, province: value, district: '', sector: '', cell: '', village: '' }))} values={provinces} />
            <LocationSelect label="District" value={linkForm.district} onChange={(value) => setLinkForm((current) => ({ ...current, district: value, sector: '', cell: '', village: '' }))} values={districts} disabled={!linkForm.province} />
            <LocationSelect label="Sector" value={linkForm.sector} onChange={(value) => setLinkForm((current) => ({ ...current, sector: value, cell: '', village: '' }))} values={sectors} disabled={!linkForm.district} />
            <LocationInput label="Cell" value={linkForm.cell} onChange={(value) => setLinkForm((current) => ({ ...current, cell: value, village: '' }))} disabled={!linkForm.sector} placeholder="Enter the actual cell name" />
            <LocationInput label="Village" value={linkForm.village} onChange={(value) => setLinkForm((current) => ({ ...current, village: value }))} disabled={!linkForm.cell} placeholder="Enter the actual village name" />
          </div>}
          {linkStep === 2 && <div className="grid gap-3 sm:grid-cols-2">
            <label className="sm:col-span-2 grid gap-1 text-xs font-bold text-slate-600">National ID / Indangamuntu<input value={linkForm.nationalId} onChange={(event) => setLinkForm((current) => ({ ...current, nationalId: event.target.value }))} className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal" /></label>
            <label className="grid gap-1 text-xs font-bold text-slate-600">New password (8+ characters)<input type="password" minLength={8} autoComplete="new-password" value={linkForm.password} onChange={(event) => setLinkForm((current) => ({ ...current, password: event.target.value }))} className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal" /><span className="font-normal text-slate-500">Leave blank when linking an existing parent account.</span></label>
            <label className="grid gap-1 text-xs font-bold text-slate-600">Confirm password<input type="password" autoComplete="new-password" value={linkForm.confirmPassword} onChange={(event) => setLinkForm((current) => ({ ...current, confirmPassword: event.target.value }))} className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal" /></label>
          </div>}
          <div className="mt-6 flex gap-3">
            {linkStep > 0 && <button type="button" onClick={() => setLinkStep((current) => current - 1)} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600"><ArrowLeft size={15} />Back</button>}
            {linkStep === 0 && <button type="button" onClick={() => setLinkOpen(false)} className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600">Cancel</button>}
            <button disabled={saving || (linkStep === 0 && (!linkForm.parentRole || linkStudent?.admissionNumber !== linkAdmission.trim()))} className="ml-auto inline-flex items-center gap-2 rounded-xl bg-cyan-700 px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Joining...' : linkStep < 2 ? 'Continue' : 'Finish & join'}{linkStep < 2 ? <ArrowRight size={15} /> : <UserPlus size={15} />}</button>
          </div>
        </div>
      </form>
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

function LocationSelect({ label, value, onChange, values, disabled = false }) {
  return <label className="grid gap-1 text-xs font-bold text-slate-600">{label}<select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal disabled:bg-slate-50"><option value="">Select {label.toLowerCase()}</option>{values.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>;
}

function LocationInput({ label, value, onChange, disabled = false, placeholder }) {
  return <label className="grid gap-1 text-xs font-bold text-slate-600">{label}<input value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal disabled:bg-slate-50" /></label>;
}

function Metric({ icon: Icon, label, value, detail, tone }) {
  const toneName = tone === 'purple' ? 'violet' : tone === 'green' ? 'emerald' : tone === 'orange' ? 'amber' : 'blue';
  return <OverviewMetricCard label={label} value={value} detail={detail} icon={Icon} tone={toneName} />;
}

function EditField({ label, onChange, ...props }) {
  return <label className="block text-sm font-bold text-slate-700">{label}<input {...props} onChange={(event) => onChange(event.target.value)} className="mt-2 min-h-12 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-base font-normal text-slate-800 outline-none transition focus:border-cyan-600 focus:ring-4 focus:ring-cyan-100" /></label>;
}

function formatAmount(amount) {
  const value = Number(amount || 0);
  return `RWF ${new Intl.NumberFormat('en-RW', { maximumFractionDigits: 0 }).format(value)}`;
}
