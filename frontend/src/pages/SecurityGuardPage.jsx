import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock3, DoorOpen, ImagePlus, Mail, Phone, Search, ShieldCheck, UploadCloud, UserPlus, Users, XCircle } from 'lucide-react';
import api from '../lib/api';
import TablePaginationControls from '../components/TablePagination';
import useTablePagination from '../components/useTablePagination';

const storageKey = 'fkams_security_requests_v1';
const securityGuardPermissionKey = 'fkams_security_guard_review_permission';

const buildTemplateMessage = (request, outcome, actorLabel = 'review team') => {
  const name = request.fullName || request.name || 'Guest';
  const schoolName = 'Forever King Academy';
  const comment = request.comment ? ` ${request.comment}` : '';
  const common = {
    approved: {
      en: `Hello ${name}, your request has been approved${comment ? ' by ' + actorLabel : ''}. You are allowed to enter ${schoolName}.`,
      fr: `Bonjour ${name}, votre demande a été approuvée${comment ? ' par ' + actorLabel : ''}. Vous êtes autorisé à entrer dans ${schoolName}.`,
      rw: `Muraho ${name}, icyifuzo cyawe cyemewe${comment ? ' na ' + actorLabel : ''}. Uremererwa kwinjira muri ${schoolName}.`,
    },
    rejected: {
      en: `Hello ${name}, your request was not approved${comment ? ' by ' + actorLabel : ''}. Please contact admin at admin@fkacademy.rw for more information.`,
      fr: `Bonjour ${name}, votre demande n'a pas été approuvée${comment ? ' par ' + actorLabel : ''}. Veuillez contacter l'administrateur à admin@fkacademy.rw pour plus d'informations.`,
      rw: `Muraho ${name}, icyifuzo cyawe nticyemewe${comment ? ' na ' + actorLabel : ''}. Mwambaze admin kuri admin@fkacademy.rw kugira mubone ibisobanuro.`,
    },
    pending: {
      en: `Hello ${name}, your request has been received and is waiting for review by the school guard and admin team.`,
      fr: `Bonjour ${name}, votre demande a bien été reçue et est en attente de validation par le personnel de sécurité et l'administration.`,
      rw: `Muraho ${name}, icyifuzo cyawe cyanditswe kandi kirategerezwa kugenzurwa n'abashinzwe umutekano n'abayobozi.`,
    },
    out: {
      en: `Hello ${name}, thank you for visiting ${schoolName}. We wish you a safe journey home.`,
      fr: `Bonjour ${name}, merci pour votre visite à ${schoolName}. Nous vous souhaitons un bon retour chez vous.`,
      rw: `Muraho ${name}, tubashimiye kuza kwa ${schoolName}. Tubifurije urugendo ruhire.`,
    },
  };

  return common[outcome] || common.pending;
};

const readRequests = () => {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const saveRequests = (requests) => {
  localStorage.setItem(storageKey, JSON.stringify(requests));
};

const toDateTimeLocalValue = (date = new Date()) => {
  const current = new Date(date);
  const pad = (value) => String(value).padStart(2, '0');
  return `${current.getFullYear()}-${pad(current.getMonth() + 1)}-${pad(current.getDate())}T${pad(current.getHours())}:${pad(current.getMinutes())}`;
};

export default function SecurityGuardPage({ user, onBack, language = 'en' }) {
  const [guardReviewEnabled, setGuardReviewEnabled] = useState(() => {
    try {
      return localStorage.getItem(securityGuardPermissionKey) === 'enabled';
    } catch {
      return false;
    }
  });
  const canApproveByDefault = ['admin', 'dos', 'doc'].includes(user?.role);
  const canDecide = canApproveByDefault || (user?.role === 'security_guard' && guardReviewEnabled);
  const locale = language === 'fr' ? 'fr' : language === 'rw' ? 'rw' : 'en';
  const [requests, setRequests] = useState(readRequests);
  const [activeTab, setActiveTab] = useState('guest');
  const [requestView, setRequestView] = useState(['admin', 'dos', 'doc'].includes(user?.role) ? 'all' : 'guest');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [guardAssignment, setGuardAssignment] = useState({ title: '', description: '', permissionStart: toDateTimeLocalValue(), permissionEnd: toDateTimeLocalValue(Date.now() + 30 * 86400000) });
  const [guardAssignments, setGuardAssignments] = useState(() => {
    try {
      const raw = localStorage.getItem('fkams_security_guard_assignments');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [guestForm, setGuestForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    purpose: 'visit',
    arrivalTime: '',
    description: '',
    photo: '',
  });

  const [parentForm, setParentForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    purpose: 'visit',
    studentName: '',
    arrivalTime: '',
    description: '',
    photo: '',
  });

  useEffect(() => {
    const loadServerState = async () => {
      try {
        const [{ data: visitsData }, { data: permissionData }] = await Promise.all([
          api.get('/security-guard/visits'),
          api.get('/security-guard/permissions'),
        ]);
        const serverRequests = Array.isArray(visitsData.requests) ? visitsData.requests : [];
        if (serverRequests.length) {
          setRequests(serverRequests.map((item) => ({
            ...item,
            type: item.visitor_type || item.type,
            fullName: item.full_name || item.fullName,
            email: item.email,
            phone: item.phone,
            arrivalTime: item.arrival_time || item.arrivalTime,
            studentName: item.student_name || item.studentName || '',
            photo: item.photo_data || item.photo || '',
            status: item.status || 'pending',
            comment: item.review_comment || '',
            message: buildTemplateMessage({ fullName: item.full_name || item.fullName }, item.status || 'pending')[locale],
          })));
        }
        setGuardReviewEnabled(Boolean(permissionData.enabled));
      } catch {
        setRequests(readRequests());
      }
    };

    loadServerState();
  }, []);

  useEffect(() => {
    saveRequests(requests);
  }, [requests]);

  useEffect(() => {
    localStorage.setItem('fkams_security_guard_assignments', JSON.stringify(guardAssignments));
  }, [guardAssignments]);

  useEffect(() => {
    try {
      localStorage.setItem(securityGuardPermissionKey, guardReviewEnabled ? 'enabled' : 'disabled');
    } catch {
      // Ignore localStorage write failures silently to keep the page usable in restricted browsers.
    }
  }, [guardReviewEnabled]);

  const filtered = useMemo(() => {
    const lower = search.toLowerCase();
    return requests.filter((request) => {
      const row = `${request.fullName || ''} ${request.email || ''} ${request.phone || ''} ${request.purpose || ''} ${request.type || ''}`.toLowerCase();
      const matchesType = requestView === 'all' || request.type === requestView;
      return row.includes(lower) && matchesType;
    });
  }, [requestView, requests, search]);

  const stats = useMemo(() => {
    const pending = requests.filter((request) => request.status === 'pending').length;
    const approved = requests.filter((request) => request.status === 'approved').length;
    const rejected = requests.filter((request) => request.status === 'rejected').length;
    return { total: requests.length, pending, approved, rejected };
  }, [requests]);
  const assignmentPagination = useTablePagination(guardAssignments.length);
  const visibleGuardAssignments = guardAssignments.slice(assignmentPagination.startIndex, assignmentPagination.endIndex);

  const handleFileToBase64 = (file, callback) => {
    if (!file) return callback('');
    const reader = new FileReader();
    reader.onload = () => callback(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const createRequest = async (type, form) => {
    try {
      const { data } = await api.post('/security-guard/visits', {
        type,
        fullName: form.fullName,
        email: form.email,
        phone: form.phone,
        purpose: form.purpose,
        arrivalTime: form.arrivalTime,
        description: form.description,
        studentName: form.studentName || '',
        photo: form.photo || '',
        language: locale,
      });
      const saved = { ...data.request, type: data.request.visitor_type || type, fullName: data.request.full_name || form.fullName, email: data.request.email || form.email, phone: data.request.phone || form.phone, purpose: data.request.purpose || form.purpose, arrivalTime: data.request.arrival_time || form.arrivalTime, description: data.request.description || form.description, studentName: data.request.student_name || form.studentName || '', photo: data.request.photo || form.photo || '', status: data.request.status || 'pending', comment: data.request.review_comment || '', message: buildTemplateMessage({ fullName: data.request.full_name || form.fullName }, 'pending')[locale] };
      setRequests((current) => [saved, ...current]);
      setNotice(`${type === 'guest' ? 'Guest' : 'Parent'} request submitted and sent for review.`);
      setError('');
      return true;
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to submit visitor request. Please try again.');
      return false;
    }
  };

  const handleGuestSubmit = async (event) => {
    event.preventDefault();
    if (!guestForm.fullName || !guestForm.email || !guestForm.phone || !guestForm.arrivalTime) {
      setError('Full name, email, phone, and arrival time are required.');
      return;
    }
    if (await createRequest('guest', guestForm)) setGuestForm({ fullName: '', email: '', phone: '', purpose: 'visit', arrivalTime: '', description: '', photo: '' });
  };

  const handleParentSubmit = async (event) => {
    event.preventDefault();
    if (!parentForm.fullName || !parentForm.email || !parentForm.phone || !parentForm.studentName || !parentForm.arrivalTime) {
      setError('Parent name, email, phone, student name, and arrival time are required.');
      return;
    }
    if (await createRequest('parent', parentForm)) setParentForm({ fullName: '', email: '', phone: '', purpose: 'visit', studentName: '', arrivalTime: '', description: '', photo: '' });
  };

  const updateDecision = async (id, nextStatus, comment) => {
    const actorLabel = user?.role === 'security_guard' ? 'security guard' : ['admin', 'dos', 'doc'].includes(user?.role) ? 'school admin' : 'review team';

    try {
      const { data } = await api.patch(`/security-guard/visits/${id}/status`, { status: nextStatus, comment });
      const request = data.request || null;
      if (request) {
        setRequests((current) => current.map((item) => item.id === id ? {
          ...item,
          status: request.status || nextStatus,
          comment: request.review_comment || comment,
          decisionAt: new Date().toISOString(),
          message: buildTemplateMessage({ ...item, comment: request.review_comment || comment }, request.status === 'approved' ? 'approved' : request.status === 'rejected' ? 'rejected' : request.status === 'out' ? 'out' : 'pending', actorLabel)[locale],
        } : item));
      }
      setNotice(`${request?.full_name || 'Visitor'} marked as ${nextStatus}.`);
      return;
    } catch (error) {
      setError(error.response?.data?.error || 'Unable to update the visitor request.');
    }

    setRequests((current) => current.map((item) => {
      if (item.id !== id) return item;
      const messages = buildTemplateMessage({ ...item, comment }, nextStatus === 'approved' ? 'approved' : nextStatus === 'rejected' ? 'rejected' : nextStatus === 'out' ? 'out' : 'pending', actorLabel);
      return {
        ...item,
        status: nextStatus,
        comment,
        decisionAt: new Date().toISOString(),
        message: messages[locale],
      };
    }));

    const request = requests.find((item) => item.id === id);
    if (request) {
      const messages = buildTemplateMessage({ ...request, comment }, nextStatus === 'approved' ? 'approved' : nextStatus === 'rejected' ? 'rejected' : nextStatus === 'out' ? 'out' : 'pending', actorLabel);
      setNotice(`${request.fullName} marked as ${nextStatus}. Notification message: ${messages[locale]}`);
    }
  };

  const handleGrantRole = async (event) => {
    event.preventDefault();
    if (!guardAssignment.title.trim()) {
      setError('Add a title before confirming the security guard role.');
      return;
    }
    if (!guardAssignment.permissionStart || !guardAssignment.permissionEnd) {
      setError('Choose the permission start and end dates before confirming.');
      return;
    }

    try {
      const { data } = await api.post('/security-guard/permissions', {
        title: guardAssignment.title,
        description: guardAssignment.description,
        permissionStart: guardAssignment.permissionStart,
        permissionEnd: guardAssignment.permissionEnd,
      });
      const item = {
        id: data.permission?.id || `guard-${Date.now()}`,
        title: data.permission?.title || guardAssignment.title,
        description: data.permission?.description || guardAssignment.description,
        permissionStart: data.permission?.permissionStart || guardAssignment.permissionStart,
        permissionEnd: data.permission?.permissionEnd || guardAssignment.permissionEnd,
        createdAt: data.permission?.createdAt || new Date().toISOString(),
      };

      setGuardAssignments((current) => [item, ...current]);
      setGuardReviewEnabled(Boolean(data.enabled));
      setGuardAssignment({ title: '', description: '', permissionStart: toDateTimeLocalValue(), permissionEnd: toDateTimeLocalValue(Date.now() + 30 * 86400000) });
      setNotice(`Security guard review permission granted from ${item.permissionStart} to ${item.permissionEnd}. The guard can approve or reject visitor requests during this period.`);
      setError('');
    } catch (requestError) {
      const item = {
        id: `guard-${Date.now()}`,
        title: guardAssignment.title,
        description: guardAssignment.description,
        permissionStart: guardAssignment.permissionStart,
        permissionEnd: guardAssignment.permissionEnd,
        createdAt: new Date().toISOString(),
      };
      setGuardAssignments((current) => [item, ...current]);
      setGuardReviewEnabled(true);
      setGuardAssignment({ title: '', description: '', permissionStart: toDateTimeLocalValue(), permissionEnd: toDateTimeLocalValue(Date.now() + 30 * 86400000) });
      setNotice(`Security guard permission has been saved locally for ${item.permissionStart} to ${item.permissionEnd}.`);
      setError('');
    }
  };

  const renderForm = () => (activeTab === 'guest' ? (
    <form onSubmit={handleGuestSubmit} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <h3 className="mb-4 font-display text-xl font-bold text-slate-800">Guest visit request</h3>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Full name"><input value={guestForm.fullName} onChange={(event) => setGuestForm((current) => ({ ...current, fullName: event.target.value }))} className="security-input" /></Field>
        <Field label="Email"><input type="email" value={guestForm.email} onChange={(event) => setGuestForm((current) => ({ ...current, email: event.target.value }))} className="security-input" /></Field>
        <Field label="Phone number"><input value={guestForm.phone} onChange={(event) => setGuestForm((current) => ({ ...current, phone: event.target.value }))} className="security-input" /></Field>
        <Field label="Purpose"><select value={guestForm.purpose} onChange={(event) => setGuestForm((current) => ({ ...current, purpose: event.target.value }))} className="security-input"><option value="visit">Visit</option><option value="delivery">Delivery</option><option value="other">Other</option></select></Field>
        <Field label="Arrival time"><input type="datetime-local" value={guestForm.arrivalTime} onChange={(event) => setGuestForm((current) => ({ ...current, arrivalTime: event.target.value }))} className="security-input" /></Field>
        <Field label="Photo"><input type="file" accept="image/*" capture="environment" onChange={(event) => handleFileToBase64(event.target.files?.[0], (photo) => setGuestForm((current) => ({ ...current, photo })))} className="security-input file:mr-3 file:rounded-full file:border-0 file:bg-cyan-600 file:px-3 file:py-2 file:text-xs file:font-bold file:text-white" /><small className="mt-1 block text-slate-400">Camera access is enabled for the photo capture step.</small></Field>
        <div className="md:col-span-2"><Field label="More description"><textarea value={guestForm.description} onChange={(event) => setGuestForm((current) => ({ ...current, description: event.target.value }))} rows="6" className="security-input security-textarea" /></Field></div>
      </div>
      <button type="submit" className="mt-5 inline-flex items-center gap-2 rounded-xl bg-cyan-700 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-cyan-800"><ShieldCheck size={17} />Request permission</button>
    </form>
  ) : (
    <form onSubmit={handleParentSubmit} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <h3 className="mb-4 font-display text-xl font-bold text-slate-800">Parent visit request</h3>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Parent full name"><input value={parentForm.fullName} onChange={(event) => setParentForm((current) => ({ ...current, fullName: event.target.value }))} className="security-input" /></Field>
        <Field label="Email"><input type="email" value={parentForm.email} onChange={(event) => setParentForm((current) => ({ ...current, email: event.target.value }))} className="security-input" /></Field>
        <Field label="Phone number"><input value={parentForm.phone} onChange={(event) => setParentForm((current) => ({ ...current, phone: event.target.value }))} className="security-input" /></Field>
        <Field label="Student name"><input value={parentForm.studentName} onChange={(event) => setParentForm((current) => ({ ...current, studentName: event.target.value }))} className="security-input" /></Field>
        <Field label="Reason"><select value={parentForm.purpose} onChange={(event) => setParentForm((current) => ({ ...current, purpose: event.target.value }))} className="security-input"><option value="visit">Visit</option><option value="other">Other problem</option></select></Field>
        <Field label="Arrival time"><input type="datetime-local" value={parentForm.arrivalTime} onChange={(event) => setParentForm((current) => ({ ...current, arrivalTime: event.target.value }))} className="security-input" /></Field>
        <Field label="Photo"><input type="file" accept="image/*" capture="environment" onChange={(event) => handleFileToBase64(event.target.files?.[0], (photo) => setParentForm((current) => ({ ...current, photo })))} className="security-input file:mr-3 file:rounded-full file:border-0 file:bg-cyan-600 file:px-3 file:py-2 file:text-xs file:font-bold file:text-white" /><small className="mt-1 block text-slate-400">Camera access is enabled for the photo capture step.</small></Field>
        <div className="md:col-span-2"><Field label="More description"><textarea value={parentForm.description} onChange={(event) => setParentForm((current) => ({ ...current, description: event.target.value }))} rows="6" className="security-input security-textarea" /></Field></div>
      </div>
      <button type="submit" className="mt-5 inline-flex items-center gap-2 rounded-xl bg-cyan-700 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-cyan-800"><ShieldCheck size={17} />Request permission</button>
    </form>
  ));

  return (
    <div className="space-y-6 p-4 sm:p-8">
      <button onClick={onBack} className="flex items-center gap-2 text-sm font-bold text-cyan-700 transition hover:text-cyan-900"><AlertCircle size={17} />Overview</button>

      <header className="inoni-page-heading relative overflow-hidden rounded-3xl p-6 text-white shadow-xl sm:p-8">
        <div className="absolute -right-12 -top-16 h-56 w-56 rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="relative flex flex-col items-center gap-5 text-center sm:flex-row sm:items-center sm:justify-between sm:text-left">
          <div>
            <p className="inoni-page-heading-eyebrow">Security guard</p>
            <h1 className="inoni-page-heading-title font-display">Visitor management dashboard</h1>
            <p className="inoni-page-heading-description max-w-2xl">Track visit requests, review new arrivals, approve or reject entries, and mark exit times for guests and parents.</p>
          </div>
          <div className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl border border-white/10 bg-white/10 text-teal-200 shadow-inner">
            <ShieldCheck size={34} />
          </div>
        </div>
      </header>

      {error && <div role="alert" className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"><XCircle size={19} className="mt-0.5 shrink-0" />{error}</div>}
      {notice && <div role="status" className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"><CheckCircle2 size={19} className="mt-0.5 shrink-0" />{notice}</div>}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Total requests" value={stats.total} tone="cyan" icon={Users} />
        <SummaryCard label="Pending review" value={stats.pending} tone="amber" icon={Clock3} />
        <SummaryCard label="Approved" value={stats.approved} tone="emerald" icon={CheckCircle2} />
        <SummaryCard label="Rejected" value={stats.rejected} tone="rose" icon={XCircle} />
      </section>

      {['admin', 'dos', 'doc'].includes(user?.role) && (
        <form onSubmit={handleGrantRole} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-cyan-50 text-cyan-700"><UserPlus size={21} /></span>
            <div>
              <h2 className="font-display text-xl font-bold text-slate-800">Add security guard role</h2>
              <p className="mt-1 text-sm text-slate-500">Set the guard’s review permission period.</p>
            </div>
          </div>
          <div className="mb-4 flex items-center gap-3 rounded-xl border border-cyan-100 bg-cyan-50 px-4 py-3 text-sm font-bold text-cyan-800">
            <span className={`inline-flex h-2.5 w-2.5 rounded-full ${guardReviewEnabled ? 'bg-emerald-500' : 'bg-amber-500'}`} />
            {guardReviewEnabled ? 'Security guard review is enabled.' : 'Security guard review is currently disabled.'}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Title"><input value={guardAssignment.title} onChange={(event) => setGuardAssignment((current) => ({ ...current, title: event.target.value }))} className="security-input" placeholder="Security guard assignment title" /></Field>
            <Field label="Permission start"><input type="datetime-local" value={guardAssignment.permissionStart} onChange={(event) => setGuardAssignment((current) => ({ ...current, permissionStart: event.target.value }))} className="security-input" /></Field>
            <Field label="Permission end"><input type="datetime-local" value={guardAssignment.permissionEnd} onChange={(event) => setGuardAssignment((current) => ({ ...current, permissionEnd: event.target.value }))} className="security-input" /></Field>
            <Field label="Description">
              <textarea value={guardAssignment.description} onChange={(event) => setGuardAssignment((current) => ({ ...current, description: event.target.value }))} rows="4" className="security-input security-textarea" placeholder="Describe the access or security reason" />
            </Field>
          </div>
          <button type="submit" className="mt-4 inline-flex items-center gap-2 rounded-xl bg-cyan-700 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-cyan-800"><ShieldCheck size={17} />Confirm permission</button>
        </form>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-5 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap gap-2 rounded-xl bg-slate-100 p-1.5">
            {['all', 'guest', 'parent'].map((tab) => (
              <button key={tab} type="button" onClick={() => { setRequestView(tab); if (tab !== 'all') setActiveTab(tab); }} className={`rounded-lg px-4 py-2.5 text-sm font-bold uppercase tracking-wide transition ${requestView === tab ? 'bg-cyan-700 text-white shadow-sm' : 'text-slate-600 hover:bg-white hover:text-cyan-800'}`}>
                {tab === 'all' ? 'All requests' : tab === 'guest' ? 'Guest visit' : 'Parent visit'}
              </button>
            ))}
          </div>
          <label className="flex w-full items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 text-sm transition focus-within:border-cyan-500 focus-within:ring-4 focus-within:ring-cyan-600/10 xl:w-80">
            <Search size={18} className="shrink-0 text-slate-400" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search visitor" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-slate-400" />
          </label>
        </div>

        {renderForm()}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-cyan-50 text-cyan-700"><DoorOpen size={20} /></span>
            <div><h2 className="font-display text-xl font-bold text-slate-800">Request list</h2><p className="mt-0.5 text-sm text-slate-500">Review visitor access and arrival details.</p></div>
          </div>
          <span className="rounded-full bg-cyan-50 px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-cyan-800">{filtered.length} shown</span>
        </div>

        <div className="space-y-3">
          {filtered.map((item) => (
            <article key={item.id} className="rounded-2xl border border-slate-200 bg-gradient-to-br from-white to-slate-50/80 p-4 shadow-sm transition hover:border-cyan-200 hover:shadow-md sm:p-5">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div className="flex items-start gap-3">
                  {item.photo ? <img src={item.photo} alt={item.fullName} className="h-14 w-14 rounded-2xl border-2 border-white object-cover shadow-sm" /> : <div className="grid h-14 w-14 place-items-center rounded-2xl bg-cyan-50 text-cyan-700"><ImagePlus size={20} /></div>}
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-slate-800">{item.fullName}</h3>
                      <StatusBadge status={item.status} />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-slate-500">
                      <span className="inline-flex items-center gap-1.5"><Mail size={14} />{item.email}</span>
                      <span className="inline-flex items-center gap-1.5"><Phone size={14} />{item.phone}</span>
                      {item.studentName && <span className="inline-flex items-center gap-1.5"><UserPlus size={14} />{item.studentName}</span>}
                    </div>
                    <p className="mt-2 text-sm leading-6 text-slate-600">{item.purpose || 'Visit'} · {new Date(item.arrivalTime).toLocaleString()} · {item.description || 'No extra description.'}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {canDecide && item.status === 'pending' && (
                    <>
                      <button type="button" onClick={() => updateDecision(item.id, 'approved', 'Approved by the review team.')} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700"><CheckCircle2 size={16} />Approve</button>
                      <button type="button" onClick={() => updateDecision(item.id, 'rejected', 'Rejected by the review team.')} className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-rose-700"><XCircle size={16} />Reject</button>
                    </>
                  )}
                  {item.status === 'approved' && (
                    <button type="button" onClick={() => updateDecision(item.id, 'out', 'Guest exited the school grounds.')} className="inline-flex items-center gap-2 rounded-xl bg-[#17333d] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#214957]"><DoorOpen size={16} />Out gate</button>
                  )}
                </div>
              </div>

              {item.comment && <p className="mt-3 rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-600">Comment: {item.comment}</p>}
              {item.message && <p className="mt-3 rounded-xl border border-cyan-100 bg-cyan-50 px-4 py-3 text-sm leading-6 text-cyan-800">{item.message}</p>}
            </article>
          ))}

          {!filtered.length && <div className="rounded-2xl border border-dashed border-cyan-200 bg-cyan-50/50 p-10 text-center text-base text-slate-500">No visitor requests found.</div>}
        </div>
      </section>

      {guardAssignments.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-cyan-50 text-cyan-700"><ShieldCheck size={21} /></span>
            <div>
              <h2 className="font-display text-xl font-bold text-slate-800">Security guard assignment log</h2>
              <p className="mt-1 text-sm text-slate-500">Review guard permissions and their active periods.</p>
            </div>
          </div>
          <div className="overflow-hidden rounded-2xl border border-slate-200">
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-base">
                <thead className="text-xs uppercase tracking-wider text-slate-600">
                  <tr>
                    <th colSpan="3" className="bg-cyan-700 px-5 py-3 text-center font-bold text-white" scope="colgroup">Assignment details</th>
                    <th colSpan="2" className="bg-[#17333d] px-5 py-3 text-center font-bold text-white" scope="colgroup">Permission period</th>
                  </tr>
                  <tr className="bg-cyan-50">
                    <th className="whitespace-nowrap px-5 py-4 font-bold" scope="col">No.</th>
                    <th className="whitespace-nowrap px-5 py-4 font-bold" scope="col">Title</th>
                    <th className="min-w-64 px-5 py-4 font-bold" scope="col">Description</th>
                    <th className="whitespace-nowrap px-5 py-4 font-bold" scope="col">Starts</th>
                    <th className="whitespace-nowrap px-5 py-4 font-bold" scope="col">Ends</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleGuardAssignments.map((item, index) => (
                    <tr key={item.id} className={`transition hover:bg-cyan-100/60 ${(assignmentPagination.startIndex + index) % 2 === 0 ? 'bg-cyan-50/70' : ''}`}>
                      <td className="whitespace-nowrap px-5 py-5 font-bold text-cyan-800">{assignmentPagination.startIndex + index + 1}</td>
                      <td className="whitespace-nowrap px-5 py-5 font-semibold text-slate-800">{item.title || '—'}</td>
                      <td className="min-w-64 px-5 py-5 leading-6 text-slate-700">{item.description || 'No description provided.'}</td>
                      <td className="whitespace-nowrap px-5 py-5 text-slate-700">{formatPermissionDate(item.permissionStart)}</td>
                      <td className="whitespace-nowrap px-5 py-5 text-slate-700">{formatPermissionDate(item.permissionEnd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <TablePaginationControls pagination={assignmentPagination} />
        </section>
      )}
    </div>
  );
}

function formatPermissionDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs font-bold uppercase tracking-[0.16em] text-slate-500">{label}</span>
      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-1 shadow-sm transition focus-within:border-cyan-400 focus-within:bg-white focus-within:shadow-[0_0_0_3px_rgba(34,197,212,0.12)]">
        {children}
      </div>
    </label>
  );
}

function SummaryCard({ label, value, tone, icon: Icon }) {
  const tones = {
    cyan: { card: 'border-cyan-200 from-cyan-50 to-white', icon: 'bg-cyan-100 text-cyan-800', label: 'text-cyan-800' },
    amber: { card: 'border-amber-200 from-amber-50 to-white', icon: 'bg-amber-100 text-amber-800', label: 'text-amber-800' },
    emerald: { card: 'border-emerald-200 from-emerald-50 to-white', icon: 'bg-emerald-100 text-emerald-800', label: 'text-emerald-800' },
    rose: { card: 'border-rose-200 from-rose-50 to-white', icon: 'bg-rose-100 text-rose-800', label: 'text-rose-800' },
  };

  return (
    <div className={`group relative overflow-hidden rounded-2xl border bg-gradient-to-br p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-lg ${tones[tone]?.card || tones.cyan.card}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className={`text-xs font-bold uppercase tracking-[0.16em] ${tones[tone]?.label || tones.cyan.label}`}>{label}</p>
          <p className="mt-3 font-display text-4xl font-black leading-none text-[#17333d]">{value}</p>
        </div>
        <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl shadow-sm transition group-hover:scale-105 ${tones[tone]?.icon || tones.cyan.icon}`}>
          <Icon size={23} strokeWidth={2.2} />
        </span>
      </div>
      <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-white/80">
        <div className={`h-full w-2/5 rounded-full ${tone === 'amber' ? 'bg-amber-400' : tone === 'emerald' ? 'bg-emerald-500' : tone === 'rose' ? 'bg-rose-400' : 'bg-cyan-500'}`} />
      </div>
    </div>
  );
}

function StatusBadge({ status }) {
  const map = {
    pending: 'bg-amber-100 text-amber-800 ring-1 ring-inset ring-amber-200',
    approved: 'bg-cyan-100 text-cyan-800 ring-1 ring-inset ring-cyan-200',
    rejected: 'bg-rose-100 text-rose-700',
    out: 'bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200',
  };

  return (
    <span className={`rounded-full px-3 py-1.5 text-xs font-bold uppercase tracking-wide ${map[status] || map.pending}`}>
      {status || 'pending'}
    </span>
  );
}
