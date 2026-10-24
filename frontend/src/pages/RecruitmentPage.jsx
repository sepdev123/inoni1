import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, BriefcaseBusiness, CalendarDays, CheckCircle2, Download, ExternalLink, FileQuestion, FileText, LayoutDashboard, LockKeyhole, MapPin, Plus, Search, Send, Trash2, UserCircle2, Users, Video, X } from 'lucide-react';
import api from '../lib/api';
import rwandaLocations from '../data/rwanda-locations.json';
import RecruitmentLoginPage from './RecruitmentLoginPage';

const initialPosition = {
  referenceCode: '',
  title: '',
  department: '',
  location: 'Rwanda',
  contractType: 'Permanent',
  employmentType: 'Full-time',
  openings: 1,
  examDurationMinutes: 60,
  deadline: '',
  description: '',
  requirements: '',
  status: 'draft',
};

const dateLabel = (value) => value
  ? new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${String(value).slice(0, 10)}T00:00:00`))
  : 'Not specified';

function Field({ label, children, className = '' }) {
  return <label className={`block ${className}`}><span className="mb-1.5 block text-xs font-bold text-slate-600">{label}</span>{children}</label>;
}

const inputClass = 'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100';
const applicationFileAccept = '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg';
const applicationFileHint = 'PDF, PNG, JPG or JPEG · max 5 MB';
const readCandidateRoute = () => {
  const match = window.location.pathname.match(/^\/recruitment\/candidate(?:\/([^/]+))?/);
  return match?.[1] || new URLSearchParams(window.location.search).get('candidate') || '';
};
const readStaffSection = () => {
  const match = window.location.pathname.match(/^\/recruitment\/manage(?:\/([^/]+))?/);
  return match?.[1] || 'overview';
};
const emptyApplication = () => ({
  applicantName: '', nationalId: '', email: '', phone: '', gender: '', maritalStatus: '',
  province: '', district: '', sector: '', cell: '', village: '',
  hasSocialMedia: '', coverLetter: '', resume: null, passportPhoto: null,
  socialMediaDocument: null, socialMediaLinks: null,
});

export default function RecruitmentPage({ user, onBack, onLogin, onOpenRelatedSystem }) {
  const isStaff = Boolean(user);
  const canManageRecruitment = ['admin', 'doc'].includes(user?.role);
  const [positions, setPositions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [reference, setReference] = useState('');
  const [contract, setContract] = useState('');
  const [employment, setEmployment] = useState('');
  const [selected, setSelected] = useState(null);
  const [applicationPosition, setApplicationPosition] = useState(null);
  const [trackingOpen, setTrackingOpen] = useState(() => Boolean(new URLSearchParams(window.location.search).get('trackingCode')) || window.location.pathname === '/recruitment/track');
  const [tracking, setTracking] = useState(() => ({
    email: new URLSearchParams(window.location.search).get('email') || '',
    trackingCode: new URLSearchParams(window.location.search).get('trackingCode') || '',
  }));
  const [candidateView, setCandidateView] = useState(readCandidateRoute);
  const [candidateStatusMessage, setCandidateStatusMessage] = useState('');
  const [trackingResult, setTrackingResult] = useState(null);
  const [trackingError, setTrackingError] = useState('');
  const [application, setApplication] = useState(emptyApplication);
  const [applicationResult, setApplicationResult] = useState(null);
  const [applicationError, setApplicationError] = useState('');
  const [busy, setBusy] = useState(false);
  const [manage, setManage] = useState(() => canManageRecruitment && window.location.pathname.startsWith('/recruitment/manage'));
  const [editing, setEditing] = useState(() => readStaffSection() === 'post-position' ? { ...initialPosition } : null);
  const [applications, setApplications] = useState([]);
  const [applicationPositionId, setApplicationPositionId] = useState(null);
  const [manageError, setManageError] = useState('');
  const [notice, setNotice] = useState('');
  const [staffSection, setStaffSection] = useState(readStaffSection);
  const [allApplications, setAllApplications] = useState([]);
  const [testPositionId, setTestPositionId] = useState('');
  const [testQuestions, setTestQuestions] = useState([]);
  const [testDraft, setTestDraft] = useState({ questionText: '', questionType: 'written', options: ['', ''], points: 1, correctOptionIndex: null });
  const [interviewPositionId, setInterviewPositionId] = useState('');
  const [interviewApplications, setInterviewApplications] = useState([]);
  const [interviews, setInterviews] = useState([]);
  const [interviewDraft, setInterviewDraft] = useState({ applicationId: '', scheduledAt: '', location: '', meetingUrl: '', videoQuestion: '', notes: '' });
  const [interviewRecordingUrl, setInterviewRecordingUrl] = useState('');
  const [interviewRecordingName, setInterviewRecordingName] = useState('');
  const firstPositionId = positions[0]?.id || '';

  useEffect(() => {
    const restoreCandidateRoute = () => {
      setCandidateView(readCandidateRoute());
      setTrackingOpen(window.location.pathname === '/recruitment/track' || Boolean(new URLSearchParams(window.location.search).get('trackingCode')));
      setManage(canManageRecruitment && window.location.pathname.startsWith('/recruitment/manage'));
      const nextStaffSection = readStaffSection();
      setStaffSection(nextStaffSection);
      if (nextStaffSection === 'post-position') setEditing((current) => current || { ...initialPosition });
    };
    window.addEventListener('popstate', restoreCandidateRoute);
    return () => window.removeEventListener('popstate', restoreCandidateRoute);
  }, [user, canManageRecruitment]);

  useEffect(() => () => {
    if (interviewRecordingUrl) URL.revokeObjectURL(interviewRecordingUrl);
  }, [interviewRecordingUrl]);

  useEffect(() => {
    if (canManageRecruitment && manage) return undefined;
    let active = true;
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (reference.trim()) params.set('reference', reference.trim());
    if (contract) params.set('contract', contract);
    if (employment) params.set('employment', employment);
    api.get(`/recruitment/positions${params.size ? `?${params.toString()}` : ''}`)
      .then(({ data }) => { if (active) { setPositions(data.positions || []); setError(''); } })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load open positions. Please try again.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [canManageRecruitment, manage, search, reference, contract, employment]);

  useEffect(() => {
    if (!canManageRecruitment || !manage) return;
    if (staffSection === 'candidates') loadAllApplications();
    if (staffSection === 'job-test' && firstPositionId) loadTestQuestions(firstPositionId);
    if (staffSection === 'interview' && firstPositionId) loadInterviewData(firstPositionId);
  }, [canManageRecruitment, manage, staffSection, firstPositionId]);

  useEffect(() => {
    if (!canManageRecruitment || !manage) return undefined;
    let active = true;
    api.get('/recruitment/manage/positions')
      .then(({ data }) => { if (active) { setPositions(data.positions || []); setManageError(''); } })
      .catch((requestError) => { if (active) setManageError(requestError.response?.data?.error || 'Unable to load recruitment positions.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [canManageRecruitment, manage]);

  const activeCount = useMemo(() => positions.filter((position) => position.status === 'published' || !position.status).length, [positions]);
  const districts = useMemo(() => rwandaLocations.districts.filter((item) => item.province === application.province), [application.province]);
  const sectors = useMemo(() => rwandaLocations.sectors.filter((item) => item.district === application.district), [application.district]);

  function updateApplicationFile(field, file) {
    if (file && file.size > 5 * 1024 * 1024) {
      setApplicationError('Each application document must be 5 MB or smaller.');
      return;
    }
    const allowedTypes = field === 'resume'
      ? ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png']
      : field === 'passportPhoto'
        ? ['image/jpeg', 'image/png']
        : ['application/pdf', 'image/jpeg', 'image/png'];
    if (file?.type && !allowedTypes.includes(file.type)) {
      setApplicationError(field === 'passportPhoto' ? 'Upload the passport photo as a JPG or PNG.' : 'Use a PDF, JPG or PNG file for this document.');
      return;
    }
    setApplicationError('');
    setApplication((current) => ({ ...current, [field]: file }));
  }

  async function submitApplication(event) {
    event.preventDefault();
    if (!applicationPosition) return;
    if (!/^(?:\d{16}|[A-Za-z0-9-]{6,24})$/i.test(application.nationalId.trim())) {
      setApplicationError('Enter a 16-digit national ID or a passport number containing 6 to 24 letters, numbers or hyphens.');
      return;
    }
    if (!/^\+?[0-9()\s.-]{7,40}$/.test(application.phone.trim()) || !/\d/.test(application.phone)) {
      setApplicationError('Enter a valid phone number.');
      return;
    }
    if (!application.resume) {
      setApplicationError('Please upload your CV to complete the application.');
      return;
    }
    setBusy(true);
    setApplicationError('');
    const form = new FormData();
    Object.entries(application).forEach(([key, value]) => {
      if (value) form.append(key, value);
    });
    try {
      const { data } = await api.post(`/recruitment/positions/${applicationPosition.id}/applications`, form, { headers: { 'Content-Type': 'multipart/form-data' } });
      setApplicationResult(data);
    } catch (requestError) {
      setApplicationError(requestError.response?.data?.error || 'Unable to submit your application. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function trackApplication(event) {
    event.preventDefault();
    setBusy(true);
    setTrackingError('');
    setTrackingResult(null);
    try {
      const { data } = await api.post('/recruitment/track', tracking);
      setTrackingResult(data.application);
      if (data.application.canUseCandidateLogin) {
        setTrackingOpen(false);
        setCandidateView('register');
        setCandidateStatusMessage(`My dear ${data.application.applicantName}, your application for ${data.application.positionTitle} at INONI - ${data.application.schoolName} ${data.application.status === 'shortlisted' ? 'was reviewed and shortlisted' : data.application.status === 'reviewed' ? 'was reviewed' : 'is now under review'}. Register for Candidate Login to follow your application and next steps.`);
      }
    } catch (requestError) {
      setTrackingError(requestError.response?.data?.error || 'Unable to find the application.');
    } finally {
      setBusy(false);
    }
  }

  async function savePosition(event) {
    event.preventDefault();
    setBusy(true);
    setManageError('');
    try {
      if (editing?.id) {
        await api.patch(`/recruitment/manage/positions/${editing.id}`, editing);
        setNotice('Position updated successfully.');
      } else {
        await api.post('/recruitment/manage/positions', editing);
        setNotice('Position created successfully.');
      }
      setEditing(null);
      const { data } = await api.get('/recruitment/manage/positions');
      setPositions(data.positions || []);
    } catch (requestError) {
      setManageError(requestError.response?.data?.error || 'Unable to save this position.');
    } finally {
      setBusy(false);
    }
  }

  async function loadApplications(positionId) {
    setApplicationPositionId(positionId);
    setManageError('');
    try {
      const { data } = await api.get(`/recruitment/manage/positions/${positionId}/applications`);
      setApplications(data.applications || []);
    } catch (requestError) {
      setManageError(requestError.response?.data?.error || 'Unable to load applications.');
    }
  }

  async function loadAllApplications() {
      setManageError('');
      try {
        const { data } = await api.get('/recruitment/manage/applications');
        setAllApplications(data.applications || []);
      } catch (requestError) {
        setManageError(requestError.response?.data?.error || 'Unable to load candidate applications.');
      }
    }

  async function loadTestQuestions(positionId) {
      setTestPositionId(String(positionId));
      if (!positionId) {
        setTestQuestions([]);
        return;
      }
      setManageError('');
      try {
        const { data } = await api.get(`/recruitment/manage/test-questions?positionId=${encodeURIComponent(positionId)}`);
        setTestQuestions(data.questions || []);
      } catch (requestError) {
        setManageError(requestError.response?.data?.error || 'Unable to load job test questions.');
      }
    }

  async function addTestQuestion(event) {
      event.preventDefault();
      setBusy(true);
      setManageError('');
      try {
        const options = testDraft.questionType === 'multiple_choice' ? testDraft.options.filter((option) => option.trim()) : [];
        await api.post(`/recruitment/manage/positions/${testPositionId}/test-questions`, { ...testDraft, options });
        setTestDraft({ questionText: '', questionType: 'written', options: ['', ''], points: 1, correctOptionIndex: null });
        await loadTestQuestions(testPositionId);
        setNotice('Job test question added.');
      } catch (requestError) {
        setManageError(requestError.response?.data?.error || 'Unable to save this question.');
      } finally {
        setBusy(false);
      }
    }

  async function deleteTestQuestion(questionId) {
      setManageError('');
      try {
        await api.delete(`/recruitment/manage/test-questions/${questionId}`);
        setTestQuestions((current) => current.filter((question) => question.id !== questionId));
      } catch (requestError) {
        setManageError(requestError.response?.data?.error || 'Unable to delete this question.');
      }
    }

  async function loadInterviewData(positionId) {
      setInterviewPositionId(String(positionId));
      setInterviewDraft({ applicationId: '', scheduledAt: '', location: '', meetingUrl: '', videoQuestion: '', notes: '' });
      if (!positionId) {
        setInterviewApplications([]);
        setInterviews([]);
        return;
      }
      setManageError('');
      try {
        const [applicationResponse, interviewResponse] = await Promise.all([
          api.get(`/recruitment/manage/positions/${positionId}/applications`),
          api.get(`/recruitment/manage/interviews?positionId=${encodeURIComponent(positionId)}`),
        ]);
        setInterviewApplications(applicationResponse.data.applications || []);
        setInterviews(interviewResponse.data.interviews || []);
      } catch (requestError) {
        setManageError(requestError.response?.data?.error || 'Unable to load interview candidates and schedules.');
      }
    }

  async function scheduleInterview(event) {
      event.preventDefault();
      setBusy(true);
      setManageError('');
      try {
        await api.post('/recruitment/manage/interviews', {
          ...interviewDraft,
          positionId: Number(interviewPositionId),
          scheduledAt: new Date(interviewDraft.scheduledAt).toISOString(),
        });
        await loadInterviewData(interviewPositionId);
        setNotice('Interview scheduled.');
      } catch (requestError) {
        setManageError(requestError.response?.data?.error || 'Unable to schedule this interview.');
      } finally {
        setBusy(false);
      }
    }

  async function updateInterviewStatus(interviewId, status) {
      setManageError('');
      try {
        await api.patch(`/recruitment/manage/interviews/${interviewId}`, { status });
        setInterviews((current) => current.map((item) => item.id === interviewId ? { ...item, status } : item));
      } catch (requestError) {
        setManageError(requestError.response?.data?.error || 'Unable to update interview status.');
      }
    }

    async function loadInterviewRecording(interview) {
      setManageError('');
      try {
        const { data } = await api.get(`/recruitment/manage/interviews/${interview.id}/recording`, { responseType: 'blob' });
        setInterviewRecordingUrl(URL.createObjectURL(data));
        setInterviewRecordingName(`${interview.applicantName} · ${interview.positionTitle}`);
      } catch (requestError) {
        setManageError(requestError.response?.data?.error || 'Unable to load the private interview recording.');
      }
    }
  async function changeApplicationStatus(applicationId, status) {
    setManageError('');
    try {
      await api.patch(`/recruitment/manage/applications/${applicationId}`, { status });
      setApplications((current) => current.map((item) => item.id === applicationId ? { ...item, status } : item));
      return true;
    } catch (requestError) {
      setManageError(requestError.response?.data?.error || 'Unable to update application status.');
      return false;
    }
  }

  async function downloadDocument(applicationId, kind) {
    setManageError('');
    try {
      const { data } = await api.get(`/recruitment/manage/applications/${applicationId}/files/${kind}`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `recruitment-${kind}`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      setManageError(requestError.response?.data?.error || 'Unable to download this resume.');
    }
  }

  const staffHandlers = {
    loadAllApplications,
    loadTestQuestions,
    addTestQuestion,
    deleteTestQuestion,
    loadInterviewData,
    scheduleInterview,
    updateInterviewStatus,
    loadInterviewRecording,
  };

  if (candidateView) {
    return <RecruitmentLoginPage
      initialEmail={tracking.email}
      initialMode={candidateView === 'register' ? 'register' : 'login'}
      statusMessage={candidateStatusMessage}
      onBack={() => {
        const url = new URL(window.location.href);
        url.pathname = '/recruitment';
        url.searchParams.delete('candidate');
        window.history.pushState({}, '', `${url.pathname}${url.search}`);
        setCandidateView('');
        setCandidateStatusMessage('');
      }}
      onTrack={() => { window.history.pushState({}, '', '/recruitment/track'); setCandidateView(''); setTrackingOpen(true); setTrackingResult(null); setTrackingError(''); }}
      onStaffLogin={onLogin}
      onOpenRelatedSystem={onOpenRelatedSystem}
    />;
  }

  return <div className="min-h-screen bg-[#f4f7fb] text-slate-800">
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-7">
        <div className="flex items-center gap-3">
          {onBack && <button type="button" onClick={onBack} aria-label="Back to home" className="rounded-xl p-2 text-slate-500 hover:bg-slate-100"><ArrowLeft size={19} /></button>}
          <img src="/inoni-logo.png" alt="INONI Education System" className="h-11 max-w-[190px] object-contain object-left" />
        </div>
        {isStaff
        ? <div className="flex items-center gap-2"><span className="hidden text-sm font-semibold text-slate-500 sm:inline">{user.name}</span>{canManageRecruitment && <button type="button" onClick={() => { const nextManage = !manage; window.history.pushState({}, '', nextManage ? '/recruitment/manage' : '/recruitment'); setLoading(true); setManage(nextManage); setStaffSection('overview'); setEditing(null); }} className="rounded-xl bg-blue-800 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-900">{manage ? 'Candidate view' : 'Manage jobs'}</button>}</div>
          : <div className="flex flex-wrap items-center justify-end gap-2"><button type="button" onClick={() => { window.history.pushState({}, '', '/recruitment/candidate/login'); setCandidateView('login'); }} className="rounded-xl bg-blue-800 px-3.5 py-2.5 text-xs font-bold text-white hover:bg-blue-900 sm:px-4 sm:text-sm"><UserCircle2 size={15} className="mr-1.5 inline" />Candidate login</button><button type="button" onClick={onLogin} className="rounded-xl border border-blue-200 px-3.5 py-2.5 text-xs font-bold text-blue-800 hover:bg-blue-50 sm:px-4 sm:text-sm"><LockKeyhole size={15} className="mr-1.5 inline" />Staff login</button><button type="button" onClick={() => { window.history.pushState({}, '', '/recruitment/track'); setTrackingOpen(true); setTrackingResult(null); setTrackingError(''); }} className="rounded-xl border border-emerald-200 px-3.5 py-2.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50 sm:px-4 sm:text-sm">Track application</button></div>}
      </div>
    </header>

    {canManageRecruitment && manage ? <main className="mx-auto max-w-[1500px] px-4 py-6 sm:px-7">
      <div className="grid gap-6 lg:grid-cols-[250px_minmax(0,1fr)]">
      <RecruitmentSidebar active={staffSection} onSelect={(section) => {
        window.history.pushState({}, '', section === 'overview' ? '/recruitment/manage' : `/recruitment/manage/${encodeURIComponent(section)}`);
        setStaffSection(section);
        setManageError('');
        setNotice('');
        if (section === 'post-position') setEditing({ ...initialPosition });
        if (section === 'overview') setEditing(null);
        if (section === 'candidates' || section === 'job-test' || section === 'interview') setEditing(null);
      }} />
      <div className="min-w-0">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-xs font-extrabold uppercase tracking-[.2em] text-blue-700">INONI recruitment</p><h1 className="mt-2 text-3xl font-black tracking-tight text-slate-900">{staffSection === 'overview' ? 'Recruitment overview' : staffSection === 'post-position' ? 'Post a position' : staffSection === 'candidates' ? 'Candidate applications' : staffSection === 'job-test' ? 'Job test questions' : 'Interview management'}</h1><p className="mt-2 text-sm text-slate-500">{staffSection === 'overview' ? 'Review and manage the jobs currently posted.' : staffSection === 'post-position' ? 'Create and publish a new recruitment opportunity.' : staffSection === 'candidates' ? 'Review all applications received across your jobs.' : staffSection === 'job-test' ? 'Prepare questions for candidates applying for a job.' : 'Schedule and manage interviews with shortlisted candidates.'}</p></div>
        {staffSection === 'post-position' && !editing && <button type="button" onClick={() => { setEditing({ ...initialPosition }); setManageError(''); setNotice(''); }} className="rounded-xl bg-blue-800 px-5 py-3 text-sm font-extrabold text-white hover:bg-blue-900"><Plus size={16} className="mr-2 inline" />New position</button>}
      </div>
      {notice && <p role="status" className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">{notice}</p>}
      {manageError && <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{manageError}</p>}
      {staffSection === 'post-position' && editing && <form onSubmit={savePosition} className="mb-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="mb-5 flex items-center justify-between"><h2 className="text-xl font-extrabold">{editing.id ? 'Edit position' : 'Create a position'}</h2><button type="button" onClick={() => setEditing(null)} aria-label="Close position form" className="rounded-lg p-2 hover:bg-slate-100"><X size={19} /></button></div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Reference code"><input required maxLength="40" className={inputClass} value={editing.referenceCode} onChange={(e) => setEditing({ ...editing, referenceCode: e.target.value })} placeholder="e.g. ISH/HR/2026/01" /></Field>
          <Field label="Job title"><input required maxLength="180" className={inputClass} value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} placeholder="Position title" /></Field>
          <Field label="Department"><input maxLength="120" className={inputClass} value={editing.department || ''} onChange={(e) => setEditing({ ...editing, department: e.target.value })} placeholder="Department (optional)" /></Field>
          <Field label="Location"><input required className={inputClass} value={editing.location} onChange={(e) => setEditing({ ...editing, location: e.target.value })} /></Field>
          <Field label="Contract type"><select className={inputClass} value={editing.contractType} onChange={(e) => setEditing({ ...editing, contractType: e.target.value })}>{['Permanent', 'Contract', 'Part-time', 'Internship', 'Temporary'].map((item) => <option key={item}>{item}</option>)}</select></Field>
          <Field label="Employment type"><select className={inputClass} value={editing.employmentType} onChange={(e) => setEditing({ ...editing, employmentType: e.target.value })}>{['Full-time', 'Part-time', 'Contract', 'Internship', 'Commission-based'].map((item) => <option key={item}>{item}</option>)}</select></Field>
          <Field label="Number of openings"><input required type="number" min="1" max="10000" className={inputClass} value={editing.openings} onChange={(e) => setEditing({ ...editing, openings: Number(e.target.value) })} /></Field>
          <Field label="Application deadline"><input required type="date" className={inputClass} value={String(editing.deadline || '').slice(0, 10)} onChange={(e) => setEditing({ ...editing, deadline: e.target.value })} /></Field>
          <Field label="Publication status"><select className={inputClass} value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value })}><option value="draft">Draft</option><option value="published">Published</option><option value="closed">Closed</option></select></Field>
          <Field label="Job description" className="sm:col-span-2 lg:col-span-3"><textarea required rows="4" maxLength="12000" className={inputClass} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></Field>
          <Field label="Requirements" className="sm:col-span-2 lg:col-span-3"><textarea required rows="4" maxLength="8000" className={inputClass} value={editing.requirements} onChange={(e) => setEditing({ ...editing, requirements: e.target.value })} /></Field>
        </div>
        <div className="mt-5 flex justify-end gap-3"><button type="button" onClick={() => setEditing(null)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600">Cancel</button><button disabled={busy} className="rounded-xl bg-blue-800 px-5 py-2.5 text-sm font-extrabold text-white disabled:opacity-60">{busy ? 'Saving…' : editing.id ? 'Save changes' : 'Create position'}</button></div>
      </form>}
      {staffSection === 'overview' && (loading ? <Loading /> : positions.length === 0 ? <EmptyState message="No recruitment positions yet. Use Post a position to create one." /> : <div className="grid gap-4 lg:grid-cols-2">{positions.map((position) => <article key={position.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-start justify-between gap-3"><div><span className="text-[11px] font-extrabold uppercase tracking-wider text-blue-700">{position.referenceCode}</span><h2 className="mt-1 text-lg font-extrabold text-slate-900">{position.title}</h2><p className="mt-1 text-xs text-slate-500">{position.schoolName || 'INONI Education System'} · {position.location}</p></div><span className={`rounded-full px-3 py-1 text-xs font-bold ${position.status === 'published' ? 'bg-emerald-50 text-emerald-700' : position.status === 'closed' ? 'bg-slate-100 text-slate-600' : 'bg-amber-50 text-amber-700'}`}>{position.status}</span></div>
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-500"><span><CalendarDays size={14} className="mr-1 inline" />Deadline {dateLabel(position.deadline)}</span><span><Users size={14} className="mr-1 inline" />{position.applicationCount || 0} applications</span></div>
        <div className="mt-5 flex flex-wrap gap-2"><button type="button" onClick={() => { setEditing({ ...position }); setManageError(''); }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Edit</button><button type="button" onClick={() => loadApplications(position.id)} className="rounded-lg bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800 hover:bg-blue-100">View applications</button></div>
      </article>)}</div>)}
      {staffSection === 'overview' && applicationPositionId && <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-extrabold">Candidate applications</h2><button type="button" onClick={() => setApplicationPositionId(null)} aria-label="Close applications" className="rounded-lg p-2 hover:bg-slate-100"><X size={19} /></button></div>
        {!applications.length ? <EmptyState message="No applications have been submitted for this position." /> : <div className="space-y-4">{applications.map((item) => <article key={item.id} className="rounded-xl border border-slate-100 bg-slate-50 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-bold text-slate-900">{item.applicantName}</h3><p className="mt-1 text-sm text-slate-500">{item.email} · {item.phone}</p><p className="mt-1 text-xs text-slate-500">ID/Passport: {item.nationalId} · {item.gender} · {item.maritalStatus}</p><p className="mt-1 text-xs text-slate-500">{[item.village, item.cell, item.sector, item.district, item.province].filter(Boolean).join(', ')}</p><p className="mt-2 text-xs text-slate-400">Applied {dateLabel(item.submittedAt)} · Social media: {item.hasSocialMedia ? 'Yes' : 'No'}</p></div><select aria-label={`Status for ${item.applicantName}`} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold" value={item.status} onChange={(e) => changeApplicationStatus(item.id, e.target.value)}>{['submitted', 'reviewing', 'reviewed', 'shortlisted', 'rejected', 'hired'].map((status) => <option key={status} value={status}>{status}</option>)}</select></div>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{item.coverLetter}</p>
            <div className="mt-3 flex flex-wrap gap-2">{item.hasResume && <DocumentButton label="Download CV" onClick={() => downloadDocument(item.id, 'resume')} />}{item.hasPassportPhoto && <DocumentButton label="Passport photo" onClick={() => downloadDocument(item.id, 'passportPhoto')} />}{item.hasSocialMediaDocument && <DocumentButton label="Social media document" onClick={() => downloadDocument(item.id, 'socialMediaDocument')} />}{item.hasSocialMediaLinks && <DocumentButton label="Social links document" onClick={() => downloadDocument(item.id, 'socialMediaLinks')} />}</div>
          </article>)}</div>}
      </section>}
      {staffSection === 'candidates' && <CandidateApplications applications={allApplications} onStatusChange={async (applicationId, status) => {
        if (await changeApplicationStatus(applicationId, status)) {
          setAllApplications((current) => current.map((item) => item.id === applicationId ? { ...item, status } : item));
        }
      }} onDownload={downloadDocument} loading={loading} />}
      {staffSection === 'job-test' && <JobTestPanel positions={positions} positionId={testPositionId} questions={testQuestions} draft={testDraft} setDraft={setTestDraft} onPositionChange={staffHandlers.loadTestQuestions} onSubmit={staffHandlers.addTestQuestion} onDelete={staffHandlers.deleteTestQuestion} busy={busy} />}
      {staffSection === 'interview' && <><InterviewPanel positions={positions} applications={interviewApplications} interviews={interviews} positionId={interviewPositionId} draft={interviewDraft} setDraft={setInterviewDraft} onPositionChange={staffHandlers.loadInterviewData} onSubmit={staffHandlers.scheduleInterview} onStatusChange={staffHandlers.updateInterviewStatus} onLoadRecording={staffHandlers.loadInterviewRecording} busy={busy} />
      {interviewRecordingUrl && <div className="mt-5 rounded-xl border border-blue-100 bg-white p-4"><div className="mb-3 flex items-center justify-between gap-3"><p className="text-sm font-bold text-slate-800">{interviewRecordingName}</p><button type="button" onClick={() => setInterviewRecordingUrl('')} className="text-sm font-bold text-slate-500">Close video</button></div><video controls className="max-h-[520px] w-full rounded-lg bg-black" src={interviewRecordingUrl}>Your browser does not support video playback.</video></div>}</>}
      </div>
      </div>
    </main> : <main>
      <section className="bg-[#0b4b91] text-white">
        <div className="mx-auto grid max-w-7xl items-center gap-8 px-4 py-12 sm:px-7 sm:py-16 lg:grid-cols-[1.2fr_.8fr]">
          <div><p className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-teal-200"><BriefcaseBusiness size={14} /> INONI careers</p><h1 className="mt-5 max-w-2xl text-4xl font-black leading-tight tracking-tight sm:text-6xl">Find a role where you can make a difference.</h1><p className="mt-5 max-w-xl text-base leading-7 text-blue-100 sm:text-lg">Explore opportunities at INONI schools and take the next step in your career in education.</p><div className="mt-7 flex flex-wrap items-center gap-3"><span className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-3 text-sm font-bold"><BriefcaseBusiness size={17} className="text-teal-200" />{activeCount} open {activeCount === 1 ? 'position' : 'positions'}</span><button type="button" onClick={() => { setTrackingOpen(true); setTrackingError(''); setTrackingResult(null); }} className="rounded-xl border border-white/30 px-4 py-3 text-sm font-bold hover:bg-white/10">Track your application</button></div></div>
          <div className="hidden justify-self-end rounded-3xl border border-white/15 bg-white/10 p-8 text-center shadow-2xl backdrop-blur sm:block"><img src="/ishema-mark.png" alt="" className="mx-auto h-32 w-32 object-contain" /><p className="mt-5 text-xs font-bold uppercase tracking-[.2em] text-teal-200">INONI Education System</p><p className="mt-2 text-sm text-blue-100">People and purpose, growing together.</p></div>
        </div>
      </section>
      <section className="mx-auto max-w-7xl px-4 py-9 sm:px-7 sm:py-12">
        <div className="mb-7"><p className="text-xs font-extrabold uppercase tracking-[.2em] text-blue-700">Opportunities</p><h2 className="mt-2 text-2xl font-black text-slate-900 sm:text-3xl">Current vacancies</h2><p className="mt-2 text-sm text-slate-500">Search open positions and submit your application before the deadline.</p></div>
        <form onSubmit={(event) => event.preventDefault()} className="mb-7 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <label className="relative"><span className="sr-only">Search positions</span><Search size={17} className="absolute left-3.5 top-3.5 text-slate-400" /><input className={`${inputClass} pl-10`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search job title or keyword" /></label>
          <label><span className="sr-only">Reference code</span><input className={inputClass} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Reference code" /></label>
          <label><span className="sr-only">Contract type</span><select className={inputClass} value={contract} onChange={(e) => setContract(e.target.value)}><option value="">All contract types</option>{['Permanent', 'Contract', 'Part-time', 'Internship', 'Temporary'].map((item) => <option key={item}>{item}</option>)}</select></label>
          <label><span className="sr-only">Employment type</span><select className={inputClass} value={employment} onChange={(e) => setEmployment(e.target.value)}><option value="">All employment types</option>{['Full-time', 'Part-time', 'Contract', 'Internship', 'Commission-based'].map((item) => <option key={item}>{item}</option>)}</select></label>
        </form>
        {error && <p role="alert" className="mb-5 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{error}</p>}
        {loading ? <Loading /> : !positions.length ? <EmptyState message="There are no vacancies matching your search right now. Please check again later." /> : <div className="grid gap-5 xl:grid-cols-2">{positions.map((position) => <article key={position.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 p-5 sm:p-6"><div><span className="rounded-md bg-blue-50 px-2.5 py-1 text-[11px] font-extrabold tracking-wide text-blue-800">{position.referenceCode}</span><h3 className="mt-3 text-xl font-extrabold text-slate-900">{position.title}</h3><p className="mt-1 text-sm text-slate-500">{position.schoolName || 'INONI Education System'}{position.department ? ` · ${position.department}` : ''}</p></div><span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700">Accepting applications</span></div>
          <div className="grid grid-cols-2 gap-3 px-5 py-4 text-xs sm:px-6"><Meta icon={FileText} label="Contract" value={position.contractType} /><Meta icon={BriefcaseBusiness} label="Employment" value={position.employmentType} /><Meta icon={Users} label="Openings" value={position.openings} /><Meta icon={MapPin} label="Location" value={position.location} /></div>
          <div className="px-5 pb-5 sm:px-6"><p className="line-clamp-3 text-sm leading-6 text-slate-600">{position.description}</p><div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4"><p className="text-xs font-semibold text-slate-500"><CalendarDays size={14} className="mr-1.5 inline text-blue-700" />Apply by <span className="text-slate-800">{dateLabel(position.deadline)}</span></p><div className="flex gap-2"><button type="button" onClick={() => setSelected(position)} className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Details</button><button type="button" onClick={() => { setApplicationPosition(position); setApplicationResult(null); setApplicationError(''); setApplication(emptyApplication()); }} className="rounded-lg bg-blue-800 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-blue-900">Apply now</button></div></div></div>
        </article>)}</div>}
      </section>
    </main>}

    <footer className="border-t border-slate-200 bg-white px-4 py-5 text-center text-xs text-slate-500">© {new Date().getFullYear()} INONI Education System · Recruitment portal</footer>

    {selected && <Dialog title={selected.title} onClose={() => setSelected(null)}><p className="mb-4 text-xs font-extrabold uppercase tracking-wider text-blue-700">{selected.referenceCode}</p><div className="mb-5 flex flex-wrap gap-3 text-xs text-slate-500"><span>{selected.contractType}</span><span>·</span><span>{selected.employmentType}</span><span>·</span><span>{selected.location}</span></div><h3 className="font-bold">Job description</h3><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">{selected.description}</p><h3 className="mt-5 font-bold">Requirements</h3><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">{selected.requirements}</p><p className="mt-5 rounded-xl bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-900">Application deadline: {dateLabel(selected.deadline)} · {selected.openings} opening(s)</p><button type="button" onClick={() => { setApplicationPosition(selected); setSelected(null); setApplicationResult(null); setApplicationError(''); setApplication(emptyApplication()); }} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-blue-800 px-5 py-3 text-sm font-bold text-white"><Send size={16} />Apply for this position</button></Dialog>}

    {applicationPosition && <Dialog wide title={applicationResult ? 'Application received' : `Apply: ${applicationPosition.title}`} onClose={() => setApplicationPosition(null)}>
      {applicationResult ? <div className="py-8 text-center"><span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-50 text-emerald-600"><CheckCircle2 size={32} /></span><p className="mt-4 text-sm leading-6 text-slate-600">Your application has been submitted. Sign in with the email you used to apply to see this application and any related exam or interview updates.</p><p role="status" className={`mt-3 text-sm ${applicationResult.emailSent ? 'text-emerald-700' : 'text-amber-700'}`}>{applicationResult.emailSent ? `A confirmation was sent to ${application.email}.` : 'We could not send the confirmation email. Save your tracking code or sign in to Candidate Login.'}</p><p className="mt-4 break-all rounded-xl bg-slate-100 px-4 py-3 font-mono text-sm font-bold text-slate-900">{applicationResult.trackingCode}</p><div className="mt-5 flex flex-wrap justify-center gap-3"><button type="button" onClick={() => { setTracking((current) => ({ ...current, email: application.email.trim().toLowerCase() })); setApplicationPosition(null); setCandidateView('login'); }} className="rounded-xl bg-blue-800 px-5 py-3 text-sm font-bold text-white hover:bg-blue-900">Go to Candidate Login</button><button type="button" onClick={() => { setTracking({ email: application.email, trackingCode: applicationResult.trackingCode }); setApplicationPosition(null); setTrackingOpen(true); setTrackingResult(null); }} className="rounded-xl border border-blue-200 px-5 py-3 text-sm font-bold text-blue-800 hover:bg-blue-50">Track this application</button></div></div> : <form onSubmit={submitApplication} className="space-y-6">
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="h-1 bg-gradient-to-r from-sky-500 via-yellow-400 to-emerald-700" /><div className="bg-gradient-to-r from-slate-800 to-blue-950 px-5 py-6 text-white sm:px-8"><span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-extrabold uppercase tracking-wider"><Send size={14} className="text-yellow-400" />Submit application</span><h3 className="mt-4 text-2xl font-black sm:text-3xl">Apply for {applicationPosition.title}</h3><p className="mt-2 text-sm text-slate-200">{applicationPosition.department || 'INONI Education System'} · Notice Ref: <b className="text-yellow-300">{applicationPosition.referenceCode}</b> · Deadline: <b className="text-yellow-300">{dateLabel(applicationPosition.deadline)}</b></p></div>
          <div className="p-5 sm:p-8"><SectionTitle icon={BriefcaseBusiness} title="Position Details" subtitle="Amakuru y'akazi" /><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[['Notice reference', applicationPosition.referenceCode], ['Position title', applicationPosition.title], ['Post institution', applicationPosition.schoolName || 'INONI Education System'], ['Contract type', applicationPosition.contractType], ['Application deadline', dateLabel(applicationPosition.deadline)], ['Number of openings', applicationPosition.openings]].map(([label, value]) => <ReadOnlyDetail key={label} label={label} value={value} />)}</div></div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8"><SectionTitle icon={Users} title="Personal Information" subtitle={`Amakuru bwite${application.applicantName ? ` | ${application.applicantName}` : ''}`} /><div className="grid gap-x-5 gap-y-4 md:grid-cols-2">
          <Field label="FULL NAMES | Amazina yombi *"><input required maxLength="160" className={inputClass} placeholder="e.g. MUGISHA Jean Pierre" autoComplete="name" value={application.applicantName} onChange={(e) => setApplication({ ...application, applicantName: e.target.value })} /></Field>
          <Field label="NID OR PASSPORT NUMBER | Indangamuntu cyangwa Pasiporo *"><input required maxLength={24} className={inputClass} placeholder="National ID or Passport" value={application.nationalId} onChange={(e) => setApplication({ ...application, nationalId: e.target.value.toUpperCase() })} /><Hint>Enter your 16-Digit National ID or passport number</Hint></Field>
          <Field label="PHONE NUMBER | Nimero ya telefoni *"><input required type="tel" maxLength={40} className={inputClass} placeholder="e.g. 0780000000" autoComplete="tel" value={application.phone} onChange={(e) => setApplication({ ...application, phone: e.target.value })} /></Field>
          <Field label="EMAIL ADDRESS | Aderesi ya imeli *"><input required type="email" maxLength="190" className={inputClass} placeholder="your.email@example.com" autoComplete="email" value={application.email} onChange={(e) => setApplication({ ...application, email: e.target.value })} /><Hint>Your confirmation and updates will be sent here</Hint></Field>
          <Field label="GENDER | Igitsina *"><select required className={inputClass} value={application.gender} onChange={(e) => setApplication({ ...application, gender: e.target.value })}><option value="">— Select Gender —</option><option>Female</option><option>Male</option><option>Other</option></select></Field>
          <Field label="MARITAL STATUS | Irangamimerere *"><select required className={inputClass} value={application.maritalStatus} onChange={(e) => setApplication({ ...application, maritalStatus: e.target.value })}><option value="">— Select Status —</option><option>Single</option><option>Married</option><option>Divorced</option><option>Widowed</option></select></Field>
        </div></section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8"><SectionTitle icon={MapPin} title="Residence Address" subtitle="Aho utuye" /><div className="grid gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="PROVINCE | Intara *"><select required className={inputClass} value={application.province} onChange={(e) => setApplication({ ...application, province: e.target.value, district: '', sector: '' })}><option value="">— Select Province —</option>{rwandaLocations.provinces.map((item) => <option key={item}>{item}</option>)}</select></Field>
          <Field label="DISTRICT | Akarere *"><select required disabled={!application.province} className={`${inputClass} disabled:bg-slate-100`} value={application.district} onChange={(e) => setApplication({ ...application, district: e.target.value, sector: '' })}><option value="">— Select District —</option>{districts.map((item) => <option key={item.name}>{item.name}</option>)}</select></Field>
          <Field label="SECTOR | Umurenge *"><select required disabled={!application.district} className={`${inputClass} disabled:bg-slate-100`} value={application.sector} onChange={(e) => setApplication({ ...application, sector: e.target.value })}><option value="">— Select Sector —</option>{sectors.map((item) => <option key={item.name}>{item.name}</option>)}</select></Field>
          <Field label="CELL | Akagari *"><input required maxLength="100" className={inputClass} placeholder="Enter your cell" value={application.cell} onChange={(e) => setApplication({ ...application, cell: e.target.value })} /></Field>
          <Field label="VILLAGE | Umudugudu *"><input required maxLength="100" className={inputClass} placeholder="Enter your village" value={application.village} onChange={(e) => setApplication({ ...application, village: e.target.value })} /></Field>
        </div></section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8"><SectionTitle icon={FileText} title="Application Documents" subtitle="Inyandiko zisabwa" /><div className="grid gap-5 md:grid-cols-2">
          <UploadField required resume label="CURRICULUM VITAE / CV *" hint="Upload your CV or resume" file={application.resume} onChange={(file) => updateApplicationFile('resume', file)} />
          <UploadField photo label="UPLOAD PASSPORT PHOTO (CLEAR FACE IMAGE) (Optional)" hint="Clear, recent passport-size photo of your face" file={application.passportPhoto} onChange={(file) => updateApplicationFile('passportPhoto', file)} />
          <Field label="DO YOU HAVE A SOCIAL MEDIA ACCOUNT? | Ufite konti ku mbuga nkoranyambaga? *"><select required className={inputClass} value={application.hasSocialMedia} onChange={(e) => setApplication({ ...application, hasSocialMedia: e.target.value })}><option value="">— Select —</option><option value="true">Yes / Yego</option><option value="false">No / Oya</option></select><Hint>Let us know if you're active on social media platforms</Hint></Field>
          <UploadField label="SOCIAL MEDIA ACCOUNTS DOCUMENT (Optional)" hint="Document showing your social media handle(s) (e.g. LinkedIn, X/Twitter, Facebook, Instagram)" file={application.socialMediaDocument} onChange={(file) => updateApplicationFile('socialMediaDocument', file)} />
          <UploadField label="SOCIAL MEDIA ACCOUNTS LINKS DOCUMENT (Optional)" hint="Document listing links to your public accounts" file={application.socialMediaLinks} onChange={(file) => updateApplicationFile('socialMediaLinks', file)} className="md:col-span-2" />
        </div><div className="mt-6"><Field label="COVER LETTER / WHY ARE YOU APPLYING? *"><textarea required minLength="20" maxLength="5000" rows="5" className={inputClass} placeholder="Tell us why you are interested in this role and what you would bring to the position." value={application.coverLetter} onChange={(e) => setApplication({ ...application, coverLetter: e.target.value })} /><Hint>At least 20 characters</Hint></Field></div></section>
        {applicationError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{applicationError}</p>}
        <div className="flex flex-wrap justify-end gap-3 pb-2"><button type="button" onClick={() => setApplicationPosition(null)} className="rounded-xl border border-slate-200 bg-white px-5 py-3 font-bold text-slate-600 hover:bg-slate-50">Cancel</button><button disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-blue-800 px-6 py-3 font-extrabold text-white shadow-lg hover:bg-blue-900 disabled:opacity-60"><Send size={17} />{busy ? 'Submitting…' : 'Submit Application'}</button></div>
      </form>}
    </Dialog>}

    {trackingOpen && <Dialog title="Track your application" onClose={() => setTrackingOpen(false)}>
      <p className="mb-4 text-sm leading-6 text-slate-500">Enter the email address and tracking code shown after you applied.</p><form onSubmit={trackApplication} className="space-y-4"><Field label="Email address"><input required type="email" className={inputClass} value={tracking.email} onChange={(e) => setTracking({ ...tracking, email: e.target.value })} /></Field><Field label="Tracking code"><input required className={`${inputClass} font-mono`} value={tracking.trackingCode} onChange={(e) => setTracking({ ...tracking, trackingCode: e.target.value })} /></Field>{trackingError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{trackingError}</p>}<button disabled={busy} className="w-full rounded-xl bg-blue-800 px-5 py-3 font-bold text-white disabled:opacity-60">{busy ? 'Checking…' : 'Check status'}</button></form>
      {trackingResult && <div className="mt-5 rounded-xl border border-emerald-100 bg-emerald-50 p-4"><p className="font-bold text-slate-900">{trackingResult.positionTitle}</p><p className="mt-1 text-sm text-slate-600">Reference: {trackingResult.referenceCode}</p><p className="mt-3 text-sm">Status: <span className="font-extrabold capitalize text-emerald-800">{trackingResult.status}</span></p><p className="mt-1 text-xs text-slate-500">Submitted {dateLabel(trackingResult.submittedAt)}</p></div>}
    </Dialog>}
  </div>;
}

function Meta({ icon: Icon, label, value }) {
  return <div className="flex items-center gap-2"><Icon size={15} className="shrink-0 text-blue-700" /><span className="text-slate-400">{label}:</span><span className="font-bold text-slate-700">{value}</span></div>;
}

function Dialog({ title, onClose, children, wide = false }) {
  return <div className="fixed inset-0 z-[80] overflow-y-auto bg-slate-950/60 px-2 py-3 backdrop-blur-sm sm:px-5 sm:py-6" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section role="dialog" aria-modal="true" aria-label={title} className={`mx-auto my-1 w-full rounded-2xl bg-white p-4 shadow-2xl sm:p-6 ${wide ? 'max-w-[1480px]' : 'max-w-2xl'}`}><div className="mb-4 flex items-start justify-between gap-4"><h2 className="text-xl font-extrabold text-slate-900">{title}</h2><button type="button" onClick={onClose} aria-label="Close dialog" className="shrink-0 rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={19} /></button></div>{children}</section></div>;
}

function SectionTitle({ icon: Icon, title, subtitle }) {
  return <div className="mb-6 flex items-center gap-3 border-b border-slate-200 pb-4"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-800"><Icon size={21} /></span><div><h3 className="text-lg font-extrabold text-slate-900">{title}</h3><p className="mt-0.5 text-sm text-slate-400">{subtitle}</p></div></div>;
}

function ReadOnlyDetail({ label, value }) {
  return <div><p className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wide text-slate-600">{label}</p><div className="rounded-xl border border-blue-100 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800">{value}</div></div>;
}

function Hint({ children }) {
  return <span className="mt-1.5 block text-xs leading-5 text-slate-400">{children}</span>;
}

function UploadField({ label, hint, file, onChange, required = false, photo = false, resume = false, className = '' }) {
  const accept = photo ? '.png,.jpg,.jpeg,image/png,image/jpeg' : resume
    ? '.pdf,.doc,.docx,.png,.jpg,.jpeg,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/png,image/jpeg'
    : applicationFileAccept;
  return <div className={className}>
    <label className="mb-1.5 block text-xs font-extrabold text-slate-700">{label}</label>
    <input type="file" accept={accept} required={required && !file} onChange={(event) => onChange(event.target.files?.[0] || null)} className="block w-full cursor-pointer rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-600 file:mr-3 file:cursor-pointer file:border-0 file:border-r file:border-slate-200 file:bg-white file:px-4 file:py-3 file:font-semibold file:text-slate-700" />
    <Hint>{file ? file.name : `${hint} · ${photo ? 'JPG or PNG' : applicationFileHint}`}</Hint>
  </div>;
}

function DocumentButton({ label, onClick }) {
  return <button type="button" onClick={onClick} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-blue-800 hover:bg-blue-50"><Download size={14} />{label}</button>;
}

function RecruitmentSidebar({ active, onSelect }) {
  const groups = [
    {
      id: 'jobs',
      label: 'Jobs',
      icon: BriefcaseBusiness,
      items: [
        ['overview', 'Overview', LayoutDashboard, 'View open roles'],
        ['post-position', 'Post a position', Plus, 'Create or edit jobs'],
      ],
    },
    {
      id: 'selection',
      label: 'Selection',
      icon: Users,
      items: [
        ['candidates', 'Applications', Users, 'Review applicants'],
        ['job-test', 'Job tests', FileQuestion, 'Manage assessments'],
        ['interview', 'Interviews', CalendarDays, 'Schedule interviews'],
      ],
    },
  ];
  return <aside className="h-fit overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:sticky lg:top-5">
    <div className="bg-gradient-to-br from-[#123b67] to-[#0b6191] px-5 py-5 text-white">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/15"><BriefcaseBusiness size={20} /></span>
        <div className="min-w-0"><p className="text-[10px] font-extrabold uppercase tracking-[.16em] text-blue-100">Staff workspace</p><h2 className="mt-0.5 truncate text-base font-extrabold">Recruitment</h2></div>
      </div>
      <p className="mt-4 text-xs leading-5 text-blue-100">Manage job openings and guide candidates through selection.</p>
    </div>
    <nav aria-label="Recruitment navigation" className="space-y-3 p-3">
      {groups.map((group) => {
        const GroupIcon = group.icon;
        const groupActive = group.items.some(([id]) => id === active);
        return <section key={group.id} className="rounded-xl bg-slate-50/80 p-1.5">
          <div className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-xs font-extrabold ${groupActive ? 'text-blue-900' : 'text-slate-500'}`}>
            <GroupIcon size={16} className={groupActive ? 'text-blue-700' : 'text-slate-400'} />
            <span>{group.label}</span>
          </div>
          <div className="ml-[19px] space-y-1 border-l border-slate-200 pb-1 pl-2.5 pt-1">
            {group.items.map(([id, label, Icon, description]) => {
              const selected = active === id;
              return <button key={id} type="button" onClick={() => onSelect(id)} aria-current={selected ? 'page' : undefined} className={`group flex w-full items-start gap-2.5 rounded-lg px-3 py-2.5 text-left transition ${selected ? 'bg-white text-blue-800 shadow-sm ring-1 ring-blue-100' : 'text-slate-600 hover:bg-white hover:text-slate-900'}`}>
                <Icon size={16} className={`mt-0.5 shrink-0 ${selected ? 'text-blue-700' : 'text-slate-400 group-hover:text-slate-600'}`} />
                <span className="min-w-0"><span className="block text-xs font-bold">{label}</span><span className={`mt-0.5 block text-[10px] leading-4 ${selected ? 'text-blue-600' : 'text-slate-400'}`}>{description}</span></span>
                {selected && <span className="ml-auto mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600" />}
              </button>;
            })}
          </div>
        </section>;
      })}
    </nav>
    <div className="border-t border-slate-100 px-5 py-3"><p className="text-[10px] font-semibold text-slate-400">INONI · Recruitment</p></div>
  </aside>;
}

function CandidateApplications({ applications, onStatusChange, onDownload, loading }) {
  if (loading) return <Loading />;
  if (!applications.length) return <EmptyState message="No candidates have applied yet." />;
  return <div className="space-y-4">{applications.map((item) => <article key={item.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-4"><div><span className="text-[11px] font-extrabold uppercase tracking-wider text-blue-700">{item.referenceCode} · {item.schoolName}</span><h2 className="mt-1 text-lg font-extrabold text-slate-900">{item.applicantName}</h2><p className="mt-1 text-sm text-slate-500">{item.positionTitle}</p><p className="mt-1 text-xs text-slate-500">{item.email} · {item.phone}</p><p className="mt-1 text-xs text-slate-500">ID/Passport: {item.nationalId} · {item.gender} · {item.maritalStatus}</p><p className="mt-1 text-xs text-slate-500">{[item.village, item.cell, item.sector, item.district, item.province].filter(Boolean).join(', ')}</p><p className="mt-2 text-xs text-slate-400">Applied {dateLabel(item.submittedAt)} · Social media: {item.hasSocialMedia ? 'Yes' : 'No'}</p></div><select aria-label={`Status for ${item.applicantName}`} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold" value={item.status} onChange={(event) => onStatusChange(item.id, event.target.value)}>{['submitted', 'reviewing', 'reviewed', 'shortlisted', 'rejected', 'hired'].map((status) => <option key={status} value={status}>{status}</option>)}</select></div>
    <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-700">{item.coverLetter}</p><div className="mt-3 flex flex-wrap gap-2">{item.hasResume && <DocumentButton label="Download CV" onClick={() => onDownload(item.id, 'resume')} />}{item.hasPassportPhoto && <DocumentButton label="Passport photo" onClick={() => onDownload(item.id, 'passportPhoto')} />}{item.hasSocialMediaDocument && <DocumentButton label="Social media document" onClick={() => onDownload(item.id, 'socialMediaDocument')} />}{item.hasSocialMediaLinks && <DocumentButton label="Social links document" onClick={() => onDownload(item.id, 'socialMediaLinks')} />}</div>
  </article>)}</div>;
}

function ExamAttemptReview({ attempt, onLoadRecording, onSaveGrades }) {
  const [scores, setScores] = useState(attempt.manualScores || {});
  const writtenQuestions = (attempt.questions || []).filter((question) => question.questionType === 'written');
  const maxPoints = (attempt.questions || []).reduce((total, question) => total + Number(question.points || 0), 0);
  const manualScore = Object.values(attempt.manualScores || {}).reduce((total, score) => total + Number(score || 0), 0);
  const totalScore = Number(attempt.autoScore || 0) + manualScore;
  const isFullyGraded = writtenQuestions.every((question) => Object.hasOwn(attempt.manualScores || {}, String(question.id)));
  const canGrade = attempt.status === 'submitted' && writtenQuestions.length > 0;
  const [savingQuestionId, setSavingQuestionId] = useState(null);
  const [gradeError, setGradeError] = useState('');

  async function saveGrade(questionId) {
    setSavingQuestionId(questionId);
    setGradeError('');
    const savedScores = await onSaveGrades(attempt.id, { [String(questionId)]: scores[String(questionId)] });
    setSavingQuestionId(null);
    if (savedScores) setScores(savedScores);
    else setGradeError('Enter a valid mark between 0 and the maximum points for this question.');
  }

  return <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-extrabold text-slate-900">{attempt.applicantName} · Attempt {attempt.attemptNumber}</p><p className="mt-1 text-sm text-slate-500">{attempt.email} · {new Date(attempt.startedAt).toLocaleString()}</p><p className="mt-1 text-xs font-bold text-slate-600">Status: {attempt.status} · {attempt.writtenQuestionsCount} written question{attempt.writtenQuestionsCount === 1 ? '' : 's'}</p>{attempt.status === 'submitted' && <p className="mt-2 rounded-lg bg-blue-50 px-3 py-2 text-sm font-extrabold text-blue-900">Score: {totalScore.toLocaleString()} / {maxPoints.toLocaleString()} points{writtenQuestions.length > 0 && !isFullyGraded ? ' · Written answers need grading' : ''}</p>}</div>{attempt.recordingMimeType && <button type="button" onClick={() => onLoadRecording(attempt)} className="rounded-lg bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800 hover:bg-blue-100">View private recording</button>}</div>
    {attempt.status !== 'in_progress' && <div className="mt-4 space-y-3">{attempt.questions?.map((question, index) => {
      const answer = attempt.answers?.[String(question.id)];
      const isWritten = question.questionType === 'written';
      const isCorrect = !isWritten && answer != null && answer !== '' && Number(answer) === Number(question.correctOptionIndex);
      const isMarked = Object.hasOwn(attempt.manualScores || {}, String(question.id));
      const earnedPoints = isWritten
        ? isMarked ? Number(attempt.manualScores[String(question.id)]) : null
        : isCorrect ? Number(question.points) : 0;
      const answerLabel = isWritten
        ? answer || 'No answer provided'
        : answer == null || answer === '' ? 'No answer provided' : `${String.fromCharCode(65 + Number(answer))}. ${question.options?.[Number(answer)] || ''}`;
      return <div key={question.id} className="rounded-lg bg-slate-50 p-3 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-2"><p className="font-bold text-slate-800">{index + 1}. {question.questionText}</p>{(!isWritten || isMarked) && <span className={`shrink-0 text-xs font-extrabold ${isWritten || isCorrect ? 'text-emerald-700' : 'text-slate-500'}`}>{isWritten ? `${earnedPoints} / ${question.points} points` : `${earnedPoints} / ${question.points} points · ${isCorrect ? 'Correct' : 'Auto-graded'}`}</span>}</div>
        <p className="mt-1 whitespace-pre-wrap text-slate-600">Candidate answer: {answerLabel}</p>
        {!isWritten && <p className="mt-1 text-xs font-semibold text-emerald-700">Correct answer: {String.fromCharCode(65 + Number(question.correctOptionIndex))}. {question.options?.[Number(question.correctOptionIndex)]}</p>}
        {isWritten && canGrade && <div className="mt-3 flex flex-wrap items-end gap-2"><label className="block w-full max-w-xs text-xs font-bold text-slate-700">Add marks (maximum {question.points})
          <input type="number" min="0" max={question.points} step="0.01" value={scores[String(question.id)] ?? ''} onChange={(event) => setScores((current) => ({ ...current, [String(question.id)]: event.target.value }))} className={`${inputClass} mt-1`} placeholder="Enter marks; use 0 if needed" />
        </label><button type="button" disabled={savingQuestionId === question.id || scores[String(question.id)] == null || String(scores[String(question.id)]).trim() === ''} onClick={() => saveGrade(question.id)} className="rounded-lg bg-blue-800 px-4 py-3 text-xs font-extrabold text-white disabled:opacity-60">{savingQuestionId === question.id ? 'Adding marks…' : isMarked ? 'Update marks' : 'Add marks'}</button></div>}
      </div>;
    })}
      {gradeError && <p role="alert" className="text-xs font-semibold text-red-700">{gradeError}</p>}
    </div>}
  </article>;
}

function JobTestPanel({ positions, positionId, questions, draft, setDraft, onPositionChange, onSubmit, onDelete, busy }) {
  const selectedPosition = positions.find((position) => String(position.id) === String(positionId));
  const [durationMinutes, setDurationMinutes] = useState(Number(selectedPosition?.examDurationMinutes) || 60);
  const [reviewData, setReviewData] = useState({ positionId: null, attempts: [], claims: [] });
  const [panelError, setPanelError] = useState('');
  const [panelNotice, setPanelNotice] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoName, setVideoName] = useState('');
  const [answerKeyDrafts, setAnswerKeyDrafts] = useState({});
  const [savingAnswerKey, setSavingAnswerKey] = useState(null);

  useEffect(() => {
    let active = true;
    if (!positionId) return () => { active = false; };
    Promise.all([
      api.get(`/recruitment/manage/exam-attempts?positionId=${encodeURIComponent(positionId)}`),
      api.get('/recruitment/manage/claims'),
    ]).then(([attemptResponse, claimResponse]) => {
      if (!active) return;
      setReviewData({
        positionId,
        attempts: attemptResponse.data.attempts || [],
        claims: (claimResponse.data.claims || []).filter((claim) => String(claim.positionId) === String(positionId)),
      });
    }).catch((requestError) => {
      if (active) setPanelError(requestError.response?.data?.error || 'Unable to load examination attempts and claims.');
    });
    return () => { active = false; };
  }, [positionId]);

  const attempts = reviewData.positionId === positionId ? reviewData.attempts : [];
  const claims = reviewData.positionId === positionId ? reviewData.claims : [];
  const totalQuestionPoints = questions.reduce((total, question) => total + Number(question.points || 0), 0);
  const questionsMissingAnswerKey = questions.filter((question) => question.questionType === 'multiple_choice' && question.correctOptionIndex == null).length;

  function changePosition(nextPositionId) {
    setDurationMinutes(Number(positions.find((position) => String(position.id) === String(nextPositionId))?.examDurationMinutes) || 60);
    setPanelError('');
    setPanelNotice('');
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl('');
    onPositionChange(nextPositionId);
  }

  async function saveDuration() {
    setPanelError('');
    setPanelNotice('');
    try {
      await api.patch(`/recruitment/manage/positions/${positionId}/exam-settings`, { durationMinutes: Number(durationMinutes) });
      setPanelNotice('Exam duration updated.');
    } catch (requestError) {
      setPanelError(requestError.response?.data?.error || 'Unable to update exam duration.');
    }
  }

  async function saveAttemptGrades(attemptId, manualScores) {
    setPanelError('');
    setPanelNotice('');
    try {
      const { data } = await api.patch(`/recruitment/manage/exam-attempts/${attemptId}/grades`, { manualScores });
      setReviewData((current) => ({
        ...current,
        attempts: current.attempts.map((attempt) => attempt.id === attemptId
          ? { ...attempt, manualScores: data.manualScores }
          : attempt),
      }));
      setPanelNotice('Written answers graded and total score updated.');
      return data.manualScores;
    } catch (requestError) {
      setPanelError(requestError.response?.data?.error || 'Unable to save written-question grades.');
      return null;
    }
  }

  async function saveQuestionAnswerKey(questionId) {
    const correctOptionIndex = answerKeyDrafts[questionId];
    if (correctOptionIndex == null || correctOptionIndex === '') return;
    setPanelError('');
    setPanelNotice('');
    setSavingAnswerKey(questionId);
    try {
      await api.patch(`/recruitment/manage/test-questions/${questionId}/answer-key`, {
        correctOptionIndex: Number(correctOptionIndex),
      });
      setPanelNotice('Correct answer saved. New attempts will be graded automatically.');
      await onPositionChange(positionId);
    } catch (requestError) {
      setPanelError(requestError.response?.data?.error || 'Unable to save the correct answer.');
    } finally {
      setSavingAnswerKey(null);
    }
  }

  async function updateClaimStatus(claimId, status) {
    setPanelError('');
    setPanelNotice('');
    try {
      await api.patch(`/recruitment/manage/claims/${claimId}`, { status });
      setReviewData((current) => ({
        ...current,
        claims: current.claims.map((claim) => claim.id === claimId ? { ...claim, status } : claim),
      }));
      setPanelNotice(`Claim marked ${status}.`);
    } catch (requestError) {
      setPanelError(requestError.response?.data?.error || 'Unable to update this claim.');
    }
  }

  async function loadRecording(attempt) {
    setPanelError('');
    try {
      const response = await api.get(`/recruitment/manage/exam-attempts/${attempt.id}/recording`, { responseType: 'blob' });
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      setVideoUrl(URL.createObjectURL(response.data));
      setVideoName(`${attempt.applicantName} · ${attempt.positionTitle}`);
    } catch (requestError) {
      setPanelError(requestError.response?.data?.error || 'Unable to load the private exam recording.');
    }
  }

  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); }, [videoUrl]);

  return <div className="space-y-5">
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
      <Field label="Choose the job position"><select className={inputClass} value={positionId} onChange={(event) => changePosition(event.target.value)}><option value="">Select a position</option>{positions.map((position) => <option key={position.id} value={position.id}>{position.referenceCode} — {position.title}</option>)}</select></Field>
      {positionId && questionsMissingAnswerKey > 0 && <p role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-900">{questionsMissingAnswerKey} multiple-choice question{questionsMissingAnswerKey === 1 ? ' is' : 's are'} missing the correct answer. Candidates cannot start this examination until staff set and save the answer key below.</p>}
      {positionId && <>
      <div className="mt-5 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-5">
        <Field label="Exam time limit (minutes)"><input type="number" min="5" max="180" value={durationMinutes} onChange={(event) => setDurationMinutes(Number(event.target.value))} className={`${inputClass} w-48`} /></Field>
        <button type="button" onClick={saveDuration} className="rounded-xl border border-blue-200 px-4 py-3 text-sm font-bold text-blue-800 hover:bg-blue-50">Save time limit</button>
      </div>
      <form onSubmit={onSubmit} className="mt-5 border-t border-slate-100 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-lg font-extrabold text-slate-900">Build the job test</h2><p className="mt-1 text-xs text-slate-500">Set points for each question. Multiple-choice answers are graded automatically.</p></div><span className="rounded-full bg-blue-50 px-3 py-1.5 text-xs font-extrabold text-blue-800">{questions.length} questions · {totalQuestionPoints} total points</span></div>
        <div className="mt-4 grid gap-4 sm:grid-cols-[1fr_200px_120px]">
          <Field label="Question"><textarea required maxLength="4000" rows="3" className={inputClass} value={draft.questionText} onChange={(event) => setDraft({ ...draft, questionText: event.target.value })} placeholder="Write the question candidates should answer" /></Field>
          <Field label="Question type"><select className={inputClass} value={draft.questionType} onChange={(event) => setDraft({ ...draft, questionType: event.target.value, correctOptionIndex: null })}><option value="written">Written answer</option><option value="multiple_choice">Multiple choice</option></select></Field>
          <Field label="Points for this question"><input required type="number" min="0.5" max="1000" step="0.5" className={inputClass} value={draft.points} onChange={(event) => setDraft({ ...draft, points: Number(event.target.value) })} /></Field>
        </div>
        {draft.questionType === 'multiple_choice' && <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50/50 p-4"><p className="text-sm font-extrabold text-slate-800">Answer choices</p><p className="mt-1 text-xs text-slate-500">Select the circle beside the correct answer. The system will mark it automatically.</p><div className="mt-3 space-y-2">{draft.options.map((option, index) => <div key={`option-${index}`} className={`flex items-center gap-2 rounded-lg border p-2 ${draft.correctOptionIndex === index ? 'border-emerald-300 bg-emerald-50' : 'border-slate-200 bg-white'}`}><input type="radio" required name="correct-option" aria-label={`Mark option ${index + 1} as correct`} checked={String(draft.correctOptionIndex ?? '') === String(index)} onChange={() => setDraft({ ...draft, correctOptionIndex: index })} /><span className="w-6 shrink-0 text-center text-xs font-extrabold text-slate-500">{String.fromCharCode(65 + index)}</span><input required maxLength="300" className={`${inputClass} bg-transparent`} value={option} onChange={(event) => setDraft({ ...draft, options: draft.options.map((current, currentIndex) => currentIndex === index ? event.target.value : current) })} placeholder={`Answer choice ${index + 1}`} />{draft.options.length > 2 && <button type="button" aria-label={`Remove option ${index + 1}`} onClick={() => setDraft({ ...draft, options: draft.options.filter((_, currentIndex) => currentIndex !== index), correctOptionIndex: draft.correctOptionIndex === index ? null : draft.correctOptionIndex > index ? draft.correctOptionIndex - 1 : draft.correctOptionIndex })} className="rounded-lg border border-slate-200 px-3 text-slate-500"><X size={16} /></button>}</div>)}</div>{draft.options.length < 8 && <button type="button" onClick={() => setDraft({ ...draft, options: [...draft.options, ''] })} className="mt-3 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-bold text-blue-800">+ Add answer choice</button>}</div>}
        <div className="mt-4 flex justify-end"><button disabled={busy} className="rounded-xl bg-blue-800 px-5 py-3 text-sm font-bold text-white disabled:opacity-60"><Plus size={15} className="mr-2 inline" />Add question</button></div>
      </form>
      </>}
      {panelError && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{panelError}</p>}
      {panelNotice && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">{panelNotice}</p>}
    </section>
    {!positionId ? <EmptyState message="Choose a position to create and view its job test." /> : questions.length === 0 ? <EmptyState message="No test questions have been added to this position yet." /> : <section className="space-y-3">{questions.map((question, index) => <article key={question.id} className="flex items-start justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="min-w-0 flex-1"><p className="text-[11px] font-extrabold uppercase tracking-wider text-blue-700">Question {index + 1} · {question.points} points · {question.questionType === 'multiple_choice' ? 'Multiple choice · auto-graded' : 'Written answer · staff graded'}</p><p className="mt-2 whitespace-pre-wrap font-semibold text-slate-800">{question.questionText}</p>{question.questionType === 'multiple_choice' && <><ol className="mt-2 list-inside list-[upper-alpha] space-y-1 text-sm text-slate-600">{question.options.map((option, optionIndex) => <li key={`${question.id}-${optionIndex}`} className={question.correctOptionIndex === optionIndex ? 'font-bold text-emerald-700' : ''}>{option}{question.correctOptionIndex === optionIndex ? ' · Correct answer' : ''}</li>)}</ol><div className={`mt-3 flex flex-wrap items-center gap-2 rounded-lg p-3 ${question.correctOptionIndex == null ? 'bg-amber-50' : 'bg-slate-50'}`}><span className={`text-xs font-bold ${question.correctOptionIndex == null ? 'text-amber-800' : 'text-slate-600'}`}>{question.correctOptionIndex == null ? 'Set the correct answer before candidates can start:' : 'Correct answer key:'}</span><select aria-label={`Choose correct answer for question ${index + 1}`} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs" value={answerKeyDrafts[question.id] ?? (question.correctOptionIndex == null ? '' : String(question.correctOptionIndex))} onChange={(event) => setAnswerKeyDrafts((current) => ({ ...current, [question.id]: event.target.value }))}><option value="">Choose an option</option>{question.options.map((option, optionIndex) => <option key={`${question.id}-answer-${optionIndex}`} value={optionIndex}>{String.fromCharCode(65 + optionIndex)}. {option}</option>)}</select><button type="button" disabled={savingAnswerKey === question.id || answerKeyDrafts[question.id] == null || answerKeyDrafts[question.id] === '' || Number(answerKeyDrafts[question.id]) === Number(question.correctOptionIndex)} onClick={() => saveQuestionAnswerKey(question.id)} className={`rounded-lg px-3 py-2 text-xs font-extrabold text-white disabled:opacity-50 ${question.correctOptionIndex == null ? 'bg-amber-700' : 'bg-blue-700'}`}>{savingAnswerKey === question.id ? 'Saving…' : question.correctOptionIndex == null ? 'Save answer key' : 'Update answer key'}</button></div></>}</div><button type="button" onClick={() => onDelete(question.id)} aria-label="Delete question" className="rounded-lg p-2 text-red-600 hover:bg-red-50"><Trash2 size={17} /></button></article>)}</section>}
    {positionId && <section className="space-y-4">
      <h2 className="text-xl font-extrabold text-slate-900">Candidate attempts</h2>
      {attempts.length === 0 ? <EmptyState message="No candidates have started this examination yet." /> : attempts.map((attempt) => <ExamAttemptReview key={attempt.id} attempt={attempt} onLoadRecording={loadRecording} onSaveGrades={saveAttemptGrades} />)}
      {videoUrl && <div className="rounded-xl border border-blue-100 bg-white p-4"><div className="mb-3 flex items-center justify-between gap-3"><p className="text-sm font-bold text-slate-800">{videoName}</p><button type="button" onClick={() => { URL.revokeObjectURL(videoUrl); setVideoUrl(''); }} className="text-sm font-bold text-slate-500">Close video</button></div><video controls playsInline preload="metadata" className="max-h-[520px] w-full rounded-lg bg-black" src={videoUrl}>Your browser does not support video playback.</video></div>}
      <h2 className="pt-2 text-xl font-extrabold text-slate-900">Examination claims</h2>
      {claims.length === 0 ? <EmptyState message="No examination claims have been filed for this position." /> : claims.map((claim) => <article key={claim.id} className="rounded-2xl border border-slate-200 bg-white p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-extrabold text-slate-900">{claim.caseNumber} · {claim.applicantName || claim.email || 'Candidate'}</p><p className="mt-1 text-xs font-bold uppercase text-blue-700">{claim.status.replaceAll('_', ' ')}</p><p className="mt-3 whitespace-pre-wrap text-sm text-slate-600">{claim.description}</p></div>{claim.sourceType === 'job_examination' && claim.destination === 'examination_mark' && !['approved', 'rejected', 'resolved'].includes(claim.status) && <div className="flex gap-2"><button type="button" onClick={() => updateClaimStatus(claim.id, 'approved')} className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">Approve retake</button><button type="button" onClick={() => updateClaimStatus(claim.id, 'rejected')} className="rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-700">Reject</button></div>}</div></article>)}
    </section>}
  </div>;
}

function InterviewPanel({ positions, applications, interviews, positionId, draft, setDraft, onPositionChange, onSubmit, onStatusChange, onLoadRecording, busy }) {
  const candidates = applications.filter((application) => !['rejected', 'hired'].includes(application.status));
  return <div className="space-y-5">
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
      <Field label="Choose the job position"><select className={inputClass} value={positionId} onChange={(event) => onPositionChange(event.target.value)}><option value="">Select a position</option>{positions.map((position) => <option key={position.id} value={position.id}>{position.referenceCode} — {position.title}</option>)}</select></Field>
      {positionId && <form onSubmit={onSubmit} className="mt-5 border-t border-slate-100 pt-5"><h2 className="text-lg font-extrabold text-slate-900">Schedule an interview</h2><div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label="Candidate"><select required className={inputClass} value={draft.applicationId} onChange={(event) => setDraft({ ...draft, applicationId: event.target.value })}><option value="">Select a candidate</option>{candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.applicantName} · {candidate.status}</option>)}</select></Field>
        <Field label="Interview date and time"><input required type="datetime-local" className={inputClass} value={draft.scheduledAt} onChange={(event) => setDraft({ ...draft, scheduledAt: event.target.value })} /></Field>
        <Field label="Interview location (optional)"><input maxLength="250" className={inputClass} value={draft.location} onChange={(event) => setDraft({ ...draft, location: event.target.value })} placeholder="Office address or room" /></Field>
        <Field label="Online interview link (optional)"><input type="url" maxLength="1000" className={inputClass} value={draft.meetingUrl} onChange={(event) => setDraft({ ...draft, meetingUrl: event.target.value })} placeholder="https://meet.example.com/your-room" /></Field>
        <Field label="Video interview topic or question"><textarea required maxLength="4000" rows="4" className={inputClass} value={draft.videoQuestion} onChange={(event) => setDraft({ ...draft, videoQuestion: event.target.value })} placeholder="Write the topic the candidate should talk about in their video response." /></Field>
        <Field label="Notes (optional)"><input maxLength="4000" className={inputClass} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} placeholder="Instructions for the interview panel" /></Field>
      </div><p className="mt-2 text-xs text-slate-500">Provide a physical location, an online link, or both. Candidates will see the topic and choose to record a video or upload one.</p><div className="mt-4 flex justify-end"><button disabled={busy || !candidates.length} className="rounded-xl bg-blue-800 px-5 py-3 text-sm font-bold text-white disabled:opacity-60"><CalendarDays size={15} className="mr-2 inline" />Schedule interview</button></div>{!candidates.length && <p className="mt-3 text-right text-xs text-slate-500">No eligible candidates are available for this job yet.</p>}</form>}
    </section>
    {!positionId ? <EmptyState message="Choose a position to see candidates and arrange interviews." /> : interviews.length === 0 ? <EmptyState message="No interviews have been scheduled for this position yet." /> : <section className="space-y-3">{interviews.map((interview) => <article key={interview.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div><p className="font-extrabold text-slate-900">{interview.applicantName}</p><p className="mt-1 text-sm text-slate-500">{interview.positionTitle} · {interview.email}</p><p className="mt-2 text-xs font-semibold text-blue-800">{new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(interview.scheduledAt))}{interview.location ? ` · ${interview.location}` : ''}</p>{interview.meetingUrl && <a href={interview.meetingUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-blue-700 hover:underline">Open meeting link <ExternalLink size={13} /></a>}{interview.videoQuestion && <p className="mt-2 max-w-2xl text-sm text-slate-700"><span className="font-bold">Video topic:</span> {interview.videoQuestion}</p>}{interview.notes && <p className="mt-1 text-xs text-slate-500">{interview.notes}</p>}{interview.recordingMimeType && <button type="button" onClick={() => onLoadRecording(interview)} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800 hover:bg-blue-100"><Video size={14} />View candidate video response</button>}</div><select aria-label={`Interview status for ${interview.applicantName}`} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold" value={interview.status} onChange={(event) => onStatusChange(interview.id, event.target.value)}>{['scheduled', 'completed', 'cancelled'].map((status) => <option key={status}>{status}</option>)}</select></article>)}</section>}
  </div>;
}

function Loading() {
  return <div className="grid min-h-40 place-items-center text-sm font-semibold text-slate-500">Loading recruitment positions…</div>;
}

function EmptyState({ message }) {
  return <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center"><BriefcaseBusiness size={30} className="mx-auto text-slate-300" /><p className="mt-3 text-sm text-slate-500">{message}</p></div>;
}
