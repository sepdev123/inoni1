import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft, CalendarDays, Check, Clock3, ImagePlus, Map, MessageCircle,
  Plus, RefreshCw, Send, Users, X,
} from 'lucide-react';
import api, { API_ORIGIN } from '../lib/api';

const MANAGER_ROLES = ['admin', 'school_admin', 'school_director', 'dos'];

function mediaUrl(url) {
  return url && url.startsWith('/') ? `${API_ORIGIN}${url}` : url;
}

function tripDayReached(trip) {
  const tripDay = new Date(trip.startsAt);
  tripDay.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return tripDay <= today;
}

function participantSelectionOpen(trip) {
  const tripDay = new Date(trip.startsAt);
  tripDay.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return tripDay >= today;
}

function tripTimeReached(trip) {
  return new Date(trip.startsAt).getTime() <= Date.now();
}

function Field({ label, children }) {
  return <label className="block space-y-1.5 text-xs font-bold text-slate-700">
    <span>{label}</span>
    {children}
  </label>;
}

const inputClass = 'w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-base font-normal text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100';

export default function StudyTripPage({ user, t, onBack }) {
  const canManage = MANAGER_ROLES.includes(user?.role);
  const [trips, setTrips] = useState([]);
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState('trips');
  const [coverPreview, setCoverPreview] = useState('');
  const [commentDrafts, setCommentDrafts] = useState({});
  const [participantsTrip, setParticipantsTrip] = useState(null);
  const [students, setStudents] = useState([]);
  const [selectedStudents, setSelectedStudents] = useState([]);
  const [evidenceTrip, setEvidenceTrip] = useState(null);
  const [evidenceImageSlots, setEvidenceImageSlots] = useState(1);

  useEffect(() => () => {
    if (coverPreview.startsWith('blob:')) URL.revokeObjectURL(coverPreview);
  }, [coverPreview]);

  const load = useCallback(async () => {
    setError('');
    try {
      const requests = [api.get('/study-trips')];
      if (canManage) requests.push(api.get('/study-trips/classes'));
      const [tripsResponse, classesResponse] = await Promise.all(requests);
      setTrips(tripsResponse.data.trips || []);
      if (classesResponse) setClasses(classesResponse.data.classes || []);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not load study trips. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [canManage]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    const refreshTimer = window.setInterval(() => { void load(); }, 20000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(refreshTimer);
    };
  }, [load]);

  const runAction = async (key, action, fallback) => {
    setBusy(key);
    setError('');
    setNotice('');
    try {
      const { data } = await action();
      setNotice(data.message || 'Study trip updated.');
      await load();
      return data;
    } catch (requestError) {
      setError(requestError.response?.data?.error || fallback || 'The study trip action failed.');
      return null;
    } finally {
      setBusy('');
    }
  };

  const createTrip = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const body = new FormData(form);
    const result = await runAction('create', () => api.post('/study-trips', body, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }), 'Could not publish this study trip.');
    if (result) {
      form.reset();
      setCoverPreview('');
    }
  };

  const addComment = async (event, trip) => {
    event.preventDefault();
    const comment = String(commentDrafts[trip.id] || '').trim();
    if (!comment) return;
    const result = await runAction(`comment-${trip.id}`, () => api.post(`/study-trips/${trip.id}/comments`, { comment }), 'Could not post your comment.');
    if (result) setCommentDrafts((current) => ({ ...current, [trip.id]: '' }));
  };

  const openParticipants = async (trip) => {
    setError('');
    setBusy(`students-${trip.id}`);
    try {
      const { data } = await api.get('/study-trips/students', { params: { className: trip.className } });
      setStudents(data.students || []);
      setSelectedStudents(trip.participants.map((student) => String(student.studentId)));
      setParticipantsTrip(trip);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not load the students in this class.');
    } finally {
      setBusy('');
    }
  };

  const saveParticipants = async (event) => {
    event.preventDefault();
    if (!participantsTrip) return;
    const result = await runAction(`participants-${participantsTrip.id}`, () => api.put(
      `/study-trips/${participantsTrip.id}/participants`,
      { studentIds: selectedStudents },
    ), 'Could not save trip participants.');
    if (result) setParticipantsTrip(null);
  };

  const addEvidence = async (event) => {
    event.preventDefault();
    if (!evidenceTrip) return;
    const form = event.currentTarget;
    const body = new FormData(form);
    const result = await runAction(`evidence-${evidenceTrip.id}`, () => api.post(
      `/study-trips/${evidenceTrip.id}/evidence`,
      body,
      { headers: { 'Content-Type': 'multipart/form-data' } },
    ), 'Could not add trip evidence.');
    if (result) {
      form.reset();
      setEvidenceTrip(null);
      setEvidenceImageSlots(1);
      setTab('reports');
    }
  };

  const visibleTrips = tab === 'reports'
    ? trips.filter((trip) => trip.evidence.length > 0)
    : trips;

  return <main className="study-trips-page mx-auto max-w-7xl space-y-6 pb-10">
    <button type="button" onClick={onBack} className="inline-flex items-center gap-2 text-sm font-bold text-cyan-800 transition hover:text-cyan-950">
      <ArrowLeft size={16} /> {t.overview}
    </button>

    <section className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] p-6 text-white shadow-xl sm:p-8">
      <div className="pointer-events-none absolute -right-12 -top-16 h-60 w-60 rounded-full border-[36px] border-white/5" />
      <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
        <div className="flex items-start gap-4">
          <div className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl border border-white/15 bg-white/10 text-teal-100 shadow-inner"><Map size={30} /></div>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-200">Learning beyond the classroom</p>
            <h1 className="mt-2 font-display text-3xl font-bold sm:text-4xl">Study Trips</h1>
            <p className="mt-3 max-w-2xl text-base leading-7 text-slate-200">{canManage ? 'Plan class trips, hear from parents, select participants and collect the trip report.' : 'See school trips for your child’s class and share your thoughts with the school.'}</p>
          </div>
        </div>
        <button type="button" onClick={() => { setLoading(true); void load(); }} className="inline-flex items-center gap-2 self-start rounded-xl border border-white/25 bg-white/10 px-4 py-3 text-sm font-bold text-white transition hover:bg-white/20 sm:self-auto"><RefreshCw size={17} /> Refresh</button>
      </div>
    </section>

    {error && <div role="alert" className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><X size={17} className="mt-0.5 shrink-0" /><p>{error}</p></div>}
    {notice && <div role="status" className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"><Check size={17} className="mt-0.5 shrink-0" /><p>{notice}</p></div>}

    {canManage && <form onSubmit={createTrip} className="space-y-5 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex items-center gap-3">
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-cyan-50 text-cyan-800"><Plus size={23} /></span>
        <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-cyan-700">Trip planning</p>
        <h2 className="mt-1 font-display text-2xl font-bold text-[#17333d]">Publish a study trip</h2></div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Trip title"><input className={inputClass} name="title" required maxLength="180" placeholder="e.g. Visit to the National Museum" /></Field>
        <Field label="Trip location"><input className={inputClass} name="location" required maxLength="240" placeholder="Where will students go?" /></Field>
        <Field label="Trip date and time"><input className={inputClass} name="startsAt" required type="datetime-local" /></Field>
        <Field label="Trip cost (RWF)"><input className={inputClass} name="tripCost" required type="number" min="0" step="100" defaultValue="0" /></Field>
        <Field label="Class attending"><select className={inputClass} name="className" required defaultValue=""><option value="" disabled>Select a class</option>{classes.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}</select></Field>
        <Field label="Cover image (shown at the top)"><input className={inputClass} name="image" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setCoverPreview(event.target.files?.[0] ? URL.createObjectURL(event.target.files[0]) : '')} /></Field>
        <Field label="Trip video"><input className={inputClass} name="video" type="file" accept="video/mp4,video/webm,video/quicktime" /></Field>
        <label className="space-y-1.5 text-xs font-bold text-slate-700 sm:col-span-2 lg:col-span-3"><span>About this trip</span><textarea className={`${inputClass} min-h-24 resize-y`} name="description" required maxLength="10000" placeholder="Explain the learning goals, plan and any details parents should know." /></label>
      </div>
      {coverPreview && <img src={coverPreview} alt="Study trip cover preview" className="max-h-64 rounded-2xl object-cover" />}
      <div className="flex justify-end"><button disabled={busy === 'create'} className="inline-flex items-center gap-2 rounded-xl bg-cyan-700 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-cyan-800 disabled:opacity-60"><Plus size={17} /> Publish trip</button></div>
    </form>}

    <div className="flex w-fit gap-1 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm">
      <button type="button" onClick={() => setTab('trips')} className={`rounded-xl px-5 py-3 text-sm font-bold transition ${tab === 'trips' ? 'bg-cyan-700 text-white shadow-sm' : 'text-slate-600 hover:bg-cyan-50 hover:text-cyan-800'}`}>All trips</button>
      <button type="button" onClick={() => setTab('reports')} className={`rounded-xl px-5 py-3 text-sm font-bold transition ${tab === 'reports' ? 'bg-cyan-700 text-white shadow-sm' : 'text-slate-600 hover:bg-cyan-50 hover:text-cyan-800'}`}>Trip reports</button>
    </div>

    {loading ? <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">{t.loading}</div>
      : visibleTrips.length === 0
        ? <div className="rounded-3xl border border-dashed border-cyan-200 bg-white p-12 text-center shadow-sm"><span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-cyan-50 text-cyan-700"><Map size={30} /></span><p className="mt-4 text-lg font-bold text-slate-800">{tab === 'reports' ? 'No trip reports yet' : 'No study trips published yet'}</p><p className="mt-1 text-sm text-slate-500">{tab === 'reports' ? 'Trip evidence will appear here after it has been added.' : 'Published trips for this school will appear here.'}</p></div>
        : <div className="grid gap-5 xl:grid-cols-2">{visibleTrips.map((trip) => {
          const tripDayReachedToday = tripDayReached(trip);
          const evidenceAvailable = tripTimeReached(trip);
          return <article key={trip.id} className="group overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-cyan-200 hover:shadow-lg">
            {trip.imageUrl && <img src={mediaUrl(trip.imageUrl)} alt={trip.title} className="h-56 w-full object-cover transition duration-300 group-hover:scale-[1.01]" />}
            <div className="space-y-5 p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><span className="rounded-full bg-cyan-50 px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-cyan-800">{trip.className}</span><h2 className="mt-3 font-display text-2xl font-bold text-[#17333d]">{trip.title}</h2></div>
                <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${tripDayReachedToday ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>{tripDayReachedToday ? 'Trip day reached' : 'Upcoming'}</span>
              </div>
              <div className="grid gap-2 rounded-2xl bg-cyan-50/60 p-4 text-sm text-slate-700 sm:grid-cols-2">
                <p className="flex items-center gap-2"><Map size={17} className="shrink-0 text-cyan-700" />{trip.location}</p>
                <p className="flex items-center gap-2"><CalendarDays size={17} className="shrink-0 text-cyan-700" />{new Date(trip.startsAt).toLocaleDateString()}</p>
                <p className="flex items-center gap-2"><Clock3 size={17} className="shrink-0 text-cyan-700" />{new Date(trip.startsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                <p className="font-bold text-[#17333d]">Trip cost: {Number(trip.tripCost).toLocaleString()} RWF</p>
              </div>
              <p className="whitespace-pre-wrap text-sm leading-6 text-slate-600">{trip.description}</p>
              {trip.videoUrl && <video controls preload="metadata" src={mediaUrl(trip.videoUrl)} className="max-h-72 w-full rounded-2xl bg-slate-950" />}

              {canManage && <section className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><p className="text-sm font-bold text-slate-800"><Users size={15} className="mr-1 inline" />Students going</p><p className="mt-1 text-xs text-slate-500">{trip.participants.length} selected for {trip.className}</p></div>
                  {participantSelectionOpen(trip) && <button type="button" disabled={busy === `students-${trip.id}`} onClick={() => openParticipants(trip)} className="rounded-xl border border-cyan-200 bg-white px-4 py-2.5 text-sm font-bold text-cyan-800 transition hover:bg-cyan-50 disabled:opacity-60">{trip.participants.length ? 'Edit students' : 'Select students'}</button>}
                </div>
                {trip.participants.length > 0 && <p className="mt-2 text-xs leading-5 text-slate-600">{trip.participants.map((student) => student.studentName).join(', ')}</p>}
                {participantsTrip?.id === trip.id && <form onSubmit={saveParticipants} className="mt-4 space-y-3 border-t border-slate-200 pt-4">
                  <p className="text-xs font-bold text-slate-700">Select students from {trip.className}</p>
                  <div className="max-h-56 space-y-2 overflow-auto">{students.map((student) => <label key={student.id} className="flex items-center gap-3 rounded-xl bg-white p-3 text-sm text-slate-700"><input type="checkbox" checked={selectedStudents.includes(String(student.id))} onChange={(event) => setSelectedStudents((current) => event.target.checked ? [...current, String(student.id)] : current.filter((id) => id !== String(student.id)))} /><span>{student.fullName} <span className="text-xs text-slate-400">{student.admissionNumber}</span></span></label>)}</div>
                  <div className="flex justify-end gap-2"><button type="button" onClick={() => setParticipantsTrip(null)} className="rounded-xl px-4 py-2.5 text-sm font-bold text-slate-500 transition hover:bg-white">Cancel</button><button disabled={busy === `participants-${trip.id}`} className="rounded-xl bg-cyan-700 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-cyan-800 disabled:opacity-60">Save students</button></div>
                </form>}
              </section>}

              {(trip.evidence.length > 0 || (canManage && evidenceAvailable)) && <section className="rounded-2xl border border-cyan-100 bg-cyan-50/50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-base font-bold text-slate-800">Trip evidence & report</p><p className="mt-1 text-sm text-slate-500">{trip.evidence.length} report item(s)</p></div>{canManage && evidenceAvailable && <button type="button" onClick={() => { setEvidenceTrip((current) => current?.id === trip.id ? null : trip); setEvidenceImageSlots(1); }} className="rounded-xl bg-cyan-700 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-cyan-800">Add evidence</button>}</div>
                {evidenceTrip?.id === trip.id && <form onSubmit={addEvidence} className="mt-4 space-y-3 border-t border-emerald-200 pt-4">
                  <Field label="Evidence title"><input className={inputClass} name="title" required maxLength="180" placeholder="What does this evidence show?" /></Field>
                  <div className="space-y-2"><p className="text-xs font-bold text-slate-700">Photos <span className="font-normal text-slate-500">(up to 10)</span></p>{Array.from({ length: evidenceImageSlots }, (_, index) => <input key={index} className={`${inputClass} bg-white`} type="file" name="images" accept="image/jpeg,image/png,image/webp" onChange={(event) => { if (event.target.files?.length && index === evidenceImageSlots - 1) setEvidenceImageSlots((count) => Math.min(count + 1, 10)); }} />)}</div>
                  <Field label="Video (optional)"><input className={inputClass} type="file" name="video" accept="video/mp4,video/webm,video/quicktime" /></Field>
                  <Field label="Description"><textarea className={`${inputClass} min-h-24 resize-y`} name="description" required maxLength="10000" placeholder="Describe what students learned and what happened." /></Field>
                  <p className="text-sm text-slate-500">Upload at least one photo or a video to add this report.</p>
                  <div className="flex justify-end gap-2"><button type="button" onClick={() => setEvidenceTrip(null)} className="rounded-xl px-4 py-2.5 text-sm font-bold text-slate-500 transition hover:bg-white">Cancel</button><button disabled={busy === `evidence-${trip.id}`} className="rounded-xl bg-cyan-700 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-cyan-800 disabled:opacity-60"><ImagePlus size={16} className="mr-1 inline" />Add evidence</button></div>
                </form>}
                {trip.evidence.map((item) => <div key={item.id} className="mt-4 space-y-3 border-t border-emerald-200 pt-4">
                  <div><h3 className="text-sm font-bold text-slate-800">{item.title}</h3><p className="mt-1 whitespace-pre-wrap text-sm leading-5 text-slate-600">{item.description}</p><p className="mt-1 text-[11px] text-slate-400">{new Date(item.createdAt).toLocaleString()}</p></div>
                  {item.images.length > 0 && <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{item.images.map((image, index) => <img key={`${image}-${index}`} src={mediaUrl(image)} alt={`${item.title} evidence ${index + 1}`} className="h-32 w-full rounded-xl object-cover" />)}</div>}
                  {item.videoUrl && <video controls preload="metadata" src={mediaUrl(item.videoUrl)} className="max-h-72 w-full rounded-xl bg-slate-950" />}
                </div>)}
              </section>}

              <section className="space-y-3 border-t border-slate-100 pt-4">
                <h3 className="flex items-center gap-2 text-base font-bold text-slate-800"><MessageCircle size={18} className="text-cyan-700" />Parent comments <span className="rounded-full bg-cyan-50 px-2 py-0.5 text-xs font-bold text-cyan-800">{trip.comments.length}</span></h3>
                {trip.comments.map((comment) => <div key={comment.id} className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-3"><p className="text-sm font-bold text-slate-700">{comment.parentName} <span className="ml-1 font-normal text-slate-400">{new Date(comment.createdAt).toLocaleString()}</span></p><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-600">{comment.comment}</p></div>)}
                {user?.role === 'parent' && <form onSubmit={(event) => addComment(event, trip)} className="flex items-end gap-2">
                  <textarea className={`${inputClass} min-h-11 resize-y`} value={commentDrafts[trip.id] || ''} onChange={(event) => setCommentDrafts((current) => ({ ...current, [trip.id]: event.target.value }))} maxLength="2000" required placeholder="Share your comment with the school..." />
                  <button disabled={busy === `comment-${trip.id}`} aria-label="Add comment" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#147c8f] text-white disabled:opacity-60"><Send size={16} /></button>
                </form>}
              </section>
            </div>
          </article>;
        })}</div>}
  </main>;
}
