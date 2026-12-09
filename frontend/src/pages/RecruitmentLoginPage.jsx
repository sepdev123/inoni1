import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, BriefcaseBusiness, CalendarDays, Camera, CheckCircle2, ChevronRight, ClipboardList, Clock3, Download, ExternalLink, Eye, EyeOff, FilePlus2, FileText, Fingerprint, Info, LayoutDashboard, LockKeyhole, LogOut, Mail, Menu, Mic, Paperclip, Phone, RotateCcw, Search, Send, ShieldCheck, Square, UploadCloud, UserRound, UserRoundPlus, Video, X } from 'lucide-react';
import api from '../lib/api';
import BrandLogo from '../components/BrandLogo';

const inputClass = 'w-full rounded-xl border border-blue-100 bg-slate-50 px-4 py-3.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100';
const getApplicationStage = (status) => ({
  submitted: 'Application received',
  reviewing: 'Under review',
  reviewed: 'Review completed',
  shortlisted: 'Shortlisted',
  rejected: 'Closed',
  hired: 'Completed',
}[String(status || '').toLowerCase()] || 'In progress');
const emptyClaimDraft = {
  destination: '',
  office: '',
  otherOffice: '',
  sourceType: 'job_application',
  sourceRecordId: '',
  postReferenceNumber: '',
  postJobTitle: '',
  description: '',
};
const claimDestinations = [
  { value: 'application_decision', label: 'Application decision' },
  { value: 'examination_mark', label: 'Examination mark' },
  { value: 'other', label: 'Other recruitment matter' },
];
const claimSources = [
  { value: 'job_application', label: 'Job application' },
  { value: 'job_examination', label: 'Job examination' },
];
const claimStatusLabels = {
  submitted: 'Submitted',
  under_review: 'Under review',
  approved: 'Approved — retake authorized',
  resolved: 'Resolved',
  rejected: 'Closed',
};
const claimFileAccept = '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg';
const readDashboardSection = () => {
  const match = window.location.pathname.match(/^\/recruitment\/candidate\/dashboard(?:\/([^/]+))?/);
  return match?.[1] || 'dashboard';
};

export default function RecruitmentLoginPage({
  initialEmail = '',
  initialMode = 'login',
  statusMessage = '',
  onBack,
  onTrack,
  onStaffLogin,
  onOpenRelatedSystem,
}) {
  const [mode, setMode] = useState(() => {
    const match = window.location.pathname.match(/^\/recruitment\/candidate\/(login|register|forgot)\/?$/);
    return match?.[1] || initialMode;
  });
  const [identifierType, setIdentifierType] = useState('email');
  const [form, setForm] = useState({
    identifier: initialEmail,
    fullName: '',
    nationalId: '',
    phone: '',
    email: initialEmail,
    nationalIdReset: '',
    password: '',
    confirmPassword: '',
    agreed: false,
  });
  const [candidate, setCandidate] = useState(() => {
    try {
      const savedCandidate = JSON.parse(localStorage.getItem('fkams_recruitment_candidate'));
      return savedCandidate ? { ...savedCandidate, justRegistered: false } : null;
    } catch {
      return null;
    }
  });
  const [applications, setApplications] = useState([]);
  const [applicationsLoading, setApplicationsLoading] = useState(() => Boolean(candidate?.authToken));
  const [applicationsError, setApplicationsError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(statusMessage);
  const passwordChecks = [
    form.password.length >= 8,
    /[a-z]/.test(form.password),
    /[A-Z]/.test(form.password),
    /\d/.test(form.password),
    /[^A-Za-z0-9]/.test(form.password),
  ];
  const passwordStrength = passwordChecks.filter(Boolean).length;
  const strengthLabel = passwordStrength < 2 ? 'Weak — keep improving' : passwordStrength < 4 ? 'Good — add more variety' : 'Strong password';
  const candidateToken = candidate?.authToken;

  useEffect(() => {
    const restoreMode = () => {
      const match = window.location.pathname.match(/^\/recruitment\/candidate\/(login|register|forgot)\/?$/);
      if (match) {
        setMode(match[1]);
        setError('');
      }
    };
    window.addEventListener('popstate', restoreMode);
    return () => window.removeEventListener('popstate', restoreMode);
  }, []);

  useEffect(() => {
    if (!candidateToken) {
      localStorage.removeItem('fkams_recruitment_candidate');
      return undefined;
    }
    let active = true;
    api.get('/recruitment/candidate/applications', {
      headers: { Authorization: `Bearer ${candidateToken}` },
    }).then(({ data }) => {
      if (active) setApplications(data.applications || []);
    }).catch((requestError) => {
      if (!active) return;
      setApplicationsError(requestError.response?.data?.error || 'Unable to load your applications.');
      if (requestError.response?.status === 401) {
        localStorage.removeItem('fkams_recruitment_candidate');
        setCandidate(null);
      }
    }).finally(() => {
      if (active) setApplicationsLoading(false);
    });
    return () => { active = false; };
  }, [candidateToken]);

  const update = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const chooseMode = (nextMode) => {
    const url = new URL(window.location.href);
    url.pathname = `/recruitment/candidate/${nextMode}`;
    window.history.pushState({}, '', url);
    setMode(nextMode);
    setError('');
    setNotice('');
    setCandidate(null);
  };

  async function submit(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    if (mode === 'register' && !form.agreed) return setError('Confirm that your information is accurate and accept the portal terms.');
    if (mode === 'register' && form.password !== form.confirmPassword) return setError('The passwords do not match.');
    if (mode !== 'login' && form.password.length < 8) return setError('Password must contain at least 8 characters.');
    if (mode !== 'login' && passwordStrength < 4) return setError('Choose a strong password with at least 8 characters and at least three of these: lowercase, uppercase, number, and symbol.');

    setBusy(true);
    try {
      if (mode === 'login') {
        const { data } = await api.post('/recruitment/candidate/login', { identifier: form.identifier.trim(), password: form.password });
        const nextCandidate = { ...data.candidate, authToken: data.authToken };
        localStorage.setItem('fkams_recruitment_candidate', JSON.stringify(nextCandidate));
        window.history.pushState({}, '', '/recruitment/candidate/dashboard');
        setApplicationsLoading(true);
        setApplicationsError('');
        setCandidate(nextCandidate);
        setNotice('');
      } else if (mode === 'register') {
        const { data } = await api.post('/recruitment/candidate/register', {
          fullName: form.fullName.trim(),
          nationalId: form.nationalId.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          password: form.password,
        });
        const nextCandidate = { ...data.candidate, authToken: data.authToken, emailSent: data.emailSent, justRegistered: true };
        localStorage.setItem('fkams_recruitment_candidate', JSON.stringify(nextCandidate));
        window.history.pushState({}, '', '/recruitment/candidate/dashboard');
        setApplicationsLoading(true);
        setApplicationsError('');
        setCandidate(nextCandidate);
      } else {
        const { data } = await api.post('/recruitment/candidate/reset-password', {
          email: form.email.trim(),
          nationalIdReset: form.nationalIdReset.trim(),
          password: form.password,
        });
        setMode('login');
        setForm((current) => ({ ...current, identifier: form.email.trim(), password: '', confirmPassword: '' }));
        setNotice(data.message);
      }
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to complete the candidate account request. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (candidate) {
    return <CandidateDashboard
      candidate={candidate}
      applications={applications}
      loading={applicationsLoading}
      error={applicationsError}
      onBackToRecruitment={onBack}
      onTrack={onTrack}
      onOpenRelatedSystem={onOpenRelatedSystem}
      onSignOut={() => {
        localStorage.removeItem('fkams_recruitment_candidate');
        window.history.pushState({}, '', '/recruitment/candidate/login');
        setCandidate(null);
        setApplications([]);
        setApplicationsLoading(false);
        setMode('login');
      }}
    />;
  }

  const heading = mode === 'register' ? 'Create Candidate Account' : mode === 'forgot' ? 'Reset Candidate Password' : 'Candidate Login';
  const subtitle = mode === 'register'
    ? 'Create your secure INONI recruitment account'
    : mode === 'forgot'
      ? 'Verify your candidate account details to reset your password'
      : 'Sign in to access your INONI recruitment portal';

  return <div className="min-h-screen bg-gradient-to-b from-slate-100 to-blue-50 text-slate-800">
    <header className="border-b border-blue-100 bg-white">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-7">
        <div className="flex items-center gap-3">
          <button type="button" onClick={onBack} aria-label="Back to recruitment" className="rounded-xl p-2 text-slate-500 hover:bg-slate-100"><ArrowLeft size={19} /></button>
          <img src="/inoni-logo.png" alt="INONI Education System" className="h-11 max-w-[190px] object-contain object-left" />
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={onStaffLogin} className="rounded-xl border border-blue-200 px-3 py-2.5 text-xs font-bold text-blue-800 hover:bg-blue-50 sm:px-4 sm:text-sm"><LockKeyhole size={15} className="mr-1.5 inline" />Staff login</button>
          <button type="button" onClick={onTrack} className="rounded-xl border border-emerald-200 px-3 py-2.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50 sm:px-4 sm:text-sm">Track application</button>
          <button type="button" onClick={() => chooseMode(mode === 'login' ? 'register' : 'login')} className="rounded-xl bg-blue-800 px-3 py-2.5 text-xs font-bold text-white hover:bg-blue-900 sm:px-4 sm:text-sm">{mode === 'login' ? 'Create account' : 'Sign in'}</button>
        </div>
      </div>
    </header>

    <main className={`mx-auto px-4 py-8 sm:py-12 ${mode === 'register' ? 'max-w-4xl' : 'max-w-3xl'}`}>
      <section className="overflow-hidden rounded-3xl border border-blue-100 bg-white shadow-xl">
        <div className="h-1.5 bg-gradient-to-r from-blue-800 via-blue-600 to-emerald-500" />
        <div className="px-5 py-8 sm:px-10 sm:py-10">
          <div className="text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-blue-50 text-blue-800">{mode === 'register' ? <UserRoundPlus size={28} /> : mode === 'forgot' ? <LockKeyhole size={27} /> : <UserRound size={28} />}</span>
            <h1 className="mt-4 text-2xl font-black text-slate-900 sm:text-3xl">{heading}</h1>
            <p className="mt-2 text-sm text-slate-500 sm:text-base">{subtitle}</p>
          </div>

          {notice && <p role="status" className="mt-6 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm leading-6 text-blue-900">{notice}</p>}

          {mode === 'login' && <div className="mt-7 grid grid-cols-2 rounded-xl border border-blue-100 bg-slate-50 p-1">
            <button type="button" onClick={() => { setIdentifierType('email'); setForm((current) => ({ ...current, identifier: current.email })); }} className={`rounded-lg px-3 py-3 text-sm font-bold ${identifierType === 'email' ? 'bg-blue-700 text-white shadow' : 'text-slate-500'}`}><Mail size={15} className="mr-2 inline" />Email Address</button>
            <button type="button" onClick={() => { setIdentifierType('phone'); setForm((current) => ({ ...current, identifier: '' })); }} className={`rounded-lg px-3 py-3 text-sm font-bold ${identifierType === 'phone' ? 'bg-blue-700 text-white shadow' : 'text-slate-500'}`}><Phone size={15} className="mr-2 inline" />Phone Number</button>
          </div>}

          <form onSubmit={submit} className="mt-8 space-y-7">
            {mode === 'register' && <section className="space-y-5">
              <div className="border-b border-slate-200 pb-3"><h2 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-slate-800"><UserRound size={17} className="text-blue-700" />Personal information</h2></div>
              <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wider text-slate-700">Full name</span><span className="relative block"><UserRound size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-blue-700" /><input required maxLength={160} autoComplete="name" className={`${inputClass} h-14 pl-11`} placeholder="Enter your full name" value={form.fullName} onChange={update('fullName')} /></span></label>
              <div className="grid gap-5 sm:grid-cols-2">
                <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wider text-slate-700">National ID or passport</span><span className="relative block"><Fingerprint size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-blue-700" /><input required minLength={6} maxLength={24} autoComplete="off" className={`${inputClass} h-14 pl-11`} placeholder="Enter your ID or passport number" value={form.nationalId} onChange={update('nationalId')} /></span></label>
                <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wider text-slate-700">Phone number</span><span className="relative block"><Phone size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-blue-700" /><input required type="tel" maxLength={40} autoComplete="tel" className={`${inputClass} h-14 pl-11`} placeholder="+250 7XX XXX XXX" value={form.phone} onChange={update('phone')} /></span></label>
              </div>
              <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wider text-slate-700">Email address</span><span className="relative block"><Mail size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-blue-700" /><input required type="email" maxLength={190} autoComplete="email" className={`${inputClass} h-14 pl-11`} placeholder="you@example.com" value={form.email} onChange={update('email')} /></span></label>
            </section>}

            {mode !== 'register' && <section className="space-y-5">
              {mode === 'login'
                ? <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wider text-slate-700">{identifierType === 'email' ? 'Email address' : 'Phone number'}</span><span className="relative block"><span className="absolute left-4 top-1/2 -translate-y-1/2 text-blue-700">{identifierType === 'email' ? <Mail size={17} /> : <Phone size={17} />}</span><input required autoComplete={identifierType === 'email' ? 'email' : 'tel'} type={identifierType === 'email' ? 'email' : 'tel'} className={`${inputClass} h-14 pl-11`} placeholder={identifierType === 'email' ? 'you@example.com' : '+250 7XX XXX XXX'} value={form.identifier} onChange={update('identifier')} /></span></label>
                : <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wider text-slate-700">Email address</span><span className="relative block"><Mail size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-blue-700" /><input required type="email" autoComplete="email" className={`${inputClass} h-14 pl-11`} placeholder="you@example.com" value={form.email} onChange={update('email')} /></span></label>}
              {mode === 'forgot' && <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wider text-slate-700">National ID or passport</span><span className="relative block"><Fingerprint size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-blue-700" /><input required minLength={6} maxLength={24} className={`${inputClass} h-14 pl-11`} placeholder="Enter the ID or passport on your account" value={form.nationalIdReset} onChange={update('nationalIdReset')} /></span></label>}
            </section>}

            <section className="space-y-5">
              {mode === 'register' && <div className="border-b border-slate-200 pb-3"><h2 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-slate-800"><LockKeyhole size={16} className="text-blue-700" />Security</h2></div>}
              <div className={mode === 'register' ? 'grid gap-5 sm:grid-cols-2' : ''}>
                <label className="block"><span className="mb-2 flex min-h-5 items-center justify-between text-xs font-extrabold uppercase tracking-wider text-slate-700"><span>{mode === 'forgot' ? 'New password' : 'Password'}</span>{mode === 'login' && <button type="button" onClick={() => chooseMode('forgot')} className="normal-case tracking-normal text-blue-700 hover:underline">Forgot password?</button>}</span><span className="relative block"><LockKeyhole size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-blue-700" /><input required minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} type={showPassword ? 'text' : 'password'} className={`${inputClass} h-14 pl-11 pr-11`} placeholder={mode === 'login' ? 'Enter your password' : 'At least 8 characters'} value={form.password} onChange={update('password')} /><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((visible) => !visible)} className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400">{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></span></label>
                {mode === 'register' && <label className="block"><span className="mb-2 block min-h-5 text-xs font-extrabold uppercase tracking-wider text-slate-700">Confirm password</span><span className="relative block"><LockKeyhole size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-blue-700" /><input required minLength={8} autoComplete="new-password" type={showPassword ? 'text' : 'password'} className={`${inputClass} h-14 pl-11`} placeholder="Repeat your password" value={form.confirmPassword} onChange={update('confirmPassword')} /></span></label>}
              </div>
              {mode !== 'login' && <div aria-live="polite" className="space-y-2">
                <div className="flex gap-1.5" role="img" aria-label={`Password strength: ${strengthLabel}`}>
                  {passwordChecks.map((passed, index) => <span key={index} className={`h-1.5 flex-1 rounded-full ${passwordStrength === 0 ? 'bg-slate-200' : index < passwordStrength ? passwordStrength < 2 ? 'bg-red-500' : passwordStrength < 4 ? 'bg-amber-400' : 'bg-emerald-500' : 'bg-slate-200'}`} />)}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className={`font-bold ${passwordStrength < 2 ? 'text-red-600' : passwordStrength < 4 ? 'text-amber-700' : 'text-emerald-700'}`}>{form.password ? strengthLabel : 'Password strength'}</span>
                  <span className="text-slate-500">8+ chars · upper/lowercase · number · symbol</span>
                </div>
              </div>}
              {mode === 'register' && <label className="flex items-start gap-3 text-sm leading-6 text-slate-600"><input required type="checkbox" checked={form.agreed} onChange={update('agreed')} className="mt-1 h-4 w-4 shrink-0 accent-blue-700" /><span>I confirm that all information provided is accurate and agree to the portal terms of use.</span></label>}
            </section>
            {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm leading-6 text-red-700">{error}</p>}
            <button disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-800 to-blue-600 px-5 py-4 font-extrabold text-white shadow-lg shadow-blue-900/15 transition hover:brightness-105 disabled:opacity-60">
              {mode === 'register' ? <UserRoundPlus size={18} /> : mode === 'forgot' ? <LockKeyhole size={18} /> : <BriefcaseBusiness size={18} />}
              {busy ? 'Please wait…' : mode === 'register' ? 'Create My Account' : mode === 'forgot' ? 'Reset Password' : 'Sign In'}
            </button>
          </form>
          {mode === 'login'
            ? <p className="mt-6 text-center text-sm text-slate-500">Don’t have a candidate account? <button type="button" onClick={() => chooseMode('register')} className="font-extrabold text-blue-800 hover:underline">Create Account</button></p>
            : <p className="mt-6 text-center text-sm text-slate-500">Already have an account? <button type="button" onClick={() => chooseMode('login')} className="font-extrabold text-blue-800 hover:underline">Sign In</button></p>}
        </div>
      </section>
    </main>
  </div>;
}

function CandidateExamAttempt({ exam, authToken }) {
  const [attempt, setAttempt] = useState(null);
  const [examCameraStream, setExamCameraStream] = useState(null);
  const [retakeApproved, setRetakeApproved] = useState(false);
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [answers, setAnswers] = useState({});
  const [remainingSeconds, setRemainingSeconds] = useState(null);
  const [serverTimeOffset, setServerTimeOffset] = useState(0);
  const [answerSaveStatus, setAnswerSaveStatus] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const recordingBlobRef = useRef(null);
  const saveQueueRef = useRef(Promise.resolve());
  const submittingRef = useRef(false);
  const submitRef = useRef(null);
  const examVideoRef = useRef(null);
  const examCardRef = useRef(null);
  const headers = useMemo(() => ({ Authorization: `Bearer ${authToken}` }), [authToken]);

  useEffect(() => {
    const video = examVideoRef.current;
    if (!video || !examCameraStream) return undefined;
    video.srcObject = examCameraStream;
    video.play().catch((playError) => {
      setError(playError.message || 'Unable to show the exam camera preview.');
    });
    return () => {
      video.pause();
      video.srcObject = null;
    };
  }, [examCameraStream]);

  useEffect(() => {
    if (attempt?.status !== 'in_progress') return undefined;
    const preventCopy = (event) => event.preventDefault();
    const preventCopyShortcut = (event) => {
      if (((event.ctrlKey || event.metaKey) && ['c', 'x'].includes(event.key.toLowerCase()))
        || (event.ctrlKey && event.key === 'Insert')) {
        event.preventDefault();
      }
    };
    const card = examCardRef.current;
    if (!card) return undefined;
    card.addEventListener('copy', preventCopy);
    card.addEventListener('cut', preventCopy);
    card.addEventListener('contextmenu', preventCopy);
    window.addEventListener('keydown', preventCopyShortcut, true);
    return () => {
      card.removeEventListener('copy', preventCopy);
      card.removeEventListener('cut', preventCopy);
      card.removeEventListener('contextmenu', preventCopy);
      window.removeEventListener('keydown', preventCopyShortcut, true);
    };
  }, [attempt?.status]);

  useEffect(() => {
    let active = true;
    api.get(`/recruitment/candidate/examinations/${exam.applicationId}/attempt`, { headers })
      .then(({ data }) => {
        if (!active) return;
        setAttempt(data.attempt);
        setRetakeApproved(Boolean(data.retakeApproved));
        setDurationMinutes(Number(data.durationMinutes) || 60);
        if (data.serverNow) setServerTimeOffset(new Date(data.serverNow).getTime() - Date.now());
        if (data.attempt?.answers) setAnswers(data.attempt.answers);
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.error || 'Unable to load your exam status.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [exam.applicationId, authToken, headers]);

  useEffect(() => {
    if (attempt?.status !== 'submitted') return undefined;
    const manualScores = attempt.manualScores || {};
    const hasUnmarkedWrittenQuestions = (attempt.questions || []).some((question) => (
      question.questionType === 'written' && !Object.hasOwn(manualScores, String(question.id))
    ));
    if (!hasUnmarkedWrittenQuestions) return undefined;

    let active = true;
    const refreshMarks = async () => {
      try {
        const { data } = await api.get(`/recruitment/candidate/examinations/${exam.applicationId}/attempt`, { headers });
        if (!active || data.attempt?.status !== 'submitted') return;
        setAttempt((current) => {
          if (!current || current.id !== data.attempt.id) return data.attempt;
          const currentMarks = JSON.stringify(current.manualScores || {});
          const refreshedMarks = JSON.stringify(data.attempt.manualScores || {});
          return currentMarks === refreshedMarks ? current : data.attempt;
        });
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.error || 'Unable to refresh your examination marks.');
      }
    };
    const timer = window.setInterval(refreshMarks, 3000);
    window.addEventListener('focus', refreshMarks);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshMarks);
    };
  }, [attempt?.id, attempt?.status, attempt?.manualScores, attempt?.questions, exam.applicationId, headers]);

  useEffect(() => {
    if (attempt?.status !== 'in_progress') return undefined;
    const tick = () => setRemainingSeconds(Math.max(0, Math.ceil((new Date(attempt.expiresAt).getTime() - (Date.now() + serverTimeOffset)) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [attempt?.id, attempt?.status, attempt?.expiresAt, serverTimeOffset]);

  useEffect(() => {
    if (attempt?.status !== 'in_progress') return undefined;
    const saveTimer = window.setTimeout(() => {
      setAnswerSaveStatus('saving');
      const saveRequest = saveQueueRef.current.catch(() => {}).then(() => api.put(`/recruitment/candidate/examinations/${exam.applicationId}/answers`, {
        attemptId: attempt.id,
        answers,
      }, { headers })).then(() => {
        setAnswerSaveStatus('saved');
      }).catch((requestError) => {
        setAnswerSaveStatus('');
        setError(requestError.response?.data?.error || 'Unable to save your answers. Check your connection before continuing.');
      });
      saveQueueRef.current = saveRequest;
    }, 600);
    return () => window.clearTimeout(saveTimer);
  }, [answers, attempt?.id, attempt?.status, exam.applicationId, headers]);

  useEffect(() => {
    if (attempt?.status !== 'in_progress') return undefined;
    const warnBeforeLeaving = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeLeaving);
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving);
  }, [attempt?.status]);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  async function requestCamera() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new Error('This browser does not support exam camera recording. Please use an up-to-date browser on HTTPS.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    streamRef.current = stream;
    const mimeType = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']
      .find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 300000 }) : new MediaRecorder(stream, { videoBitsPerSecond: 300000 });
    recorderRef.current = recorder;
    chunksRef.current = [];
    recordingBlobRef.current = null;
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunksRef.current.push(event.data);
    };
    recorder.start(1000);
    setExamCameraStream(stream);
    setIsRecording(true);
  }

  async function startExam() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await requestCamera();
      const { data } = await api.post(`/recruitment/candidate/examinations/${exam.applicationId}/start`, {}, { headers });
      setAttempt(data.attempt);
      setAnswers(data.attempt.answers || {});
      if (data.serverNow) setServerTimeOffset(new Date(data.serverNow).getTime() - Date.now());
    } catch (requestError) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setExamCameraStream(null);
      recorderRef.current = null;
      setIsRecording(false);
      setError(requestError.response?.data?.error || requestError.message || 'Allow camera and microphone access to start your examination.');
    } finally {
      setBusy(false);
    }
  }

  async function resumeAttempt() {
    setBusy(true);
    setError('');
    try {
      await requestCamera();
    } catch (requestError) {
      setError(requestError.message || 'Allow camera and microphone access to resume your examination.');
    } finally {
      setBusy(false);
    }
  }

  async function refreshAttemptState(fallbackMessage) {
    try {
      const { data } = await api.get(`/recruitment/candidate/examinations/${exam.applicationId}/attempt`, { headers });
      setAttempt(data.attempt);
      setRetakeApproved(Boolean(data.retakeApproved));
      if (data.serverNow) setServerTimeOffset(new Date(data.serverNow).getTime() - Date.now());
      if (data.attempt?.answers) setAnswers(data.attempt.answers);
      if (data.attempt?.status !== 'in_progress') setNotice('This examination attempt is now closed.');
      else setError(fallbackMessage);
    } catch (requestError) {
      setError(requestError.response?.data?.error || fallbackMessage);
    }
  }

  function submitExam() {
    if (submittingRef.current || attempt?.status !== 'in_progress') return;
    submittingRef.current = true;
    setBusy(true);
    setError('');
    const recorder = recorderRef.current;
    const upload = async (blob) => {
      try {
        if (!blob?.size) throw new Error('No camera recording was captured. Keep the camera on and try submitting again.');
        await saveQueueRef.current.catch(() => {});
        const formData = new FormData();
        formData.append('attemptId', attempt.id);
        formData.append('answers', JSON.stringify(answers));
        formData.append('recording', blob, `exam-${attempt.id}.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`);
        const { data } = await api.post(`/recruitment/candidate/examinations/${exam.applicationId}/submit`, formData, {
          headers: { ...headers, 'Content-Type': 'multipart/form-data' },
        });
        recordingBlobRef.current = null;
        setAttempt((current) => ({
          ...current,
          status: 'submitted',
          submittedAt: new Date().toISOString(),
          autoScore: Number(data.autoScore || 0),
          totalPoints: Number(data.totalPoints || 0),
          manualScores: data.manualScores || {},
        }));
        setNotice('Your examination answers and camera recording were submitted successfully.');
      } catch (requestError) {
        submittingRef.current = false;
        if (requestError.response?.status === 409) {
          await refreshAttemptState(requestError.response?.data?.error || 'The examination could not be submitted.');
        } else {
          setError(requestError.response?.data?.error || requestError.message || 'Unable to submit your examination.');
        }
      } finally {
        setBusy(false);
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        setExamCameraStream(null);
        setIsRecording(false);
      }
    };
    if (recorder?.state === 'recording') {
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'video/webm' });
        recordingBlobRef.current = blob;
        void upload(blob);
      };
      recorder.stop();
    } else if (recordingBlobRef.current?.size) {
      void upload(recordingBlobRef.current);
    } else if (remainingSeconds === 0) {
      api.post(`/recruitment/candidate/examinations/${exam.applicationId}/expire`, {}, { headers })
        .then(() => {
          setAttempt((current) => ({ ...current, status: 'expired', submittedAt: new Date().toISOString() }));
          setNotice('The time limit ended and this examination attempt is now closed.');
        })
        .catch((requestError) => refreshAttemptState(requestError.response?.data?.error || 'Unable to close the expired examination.'))
        .finally(() => {
          submittingRef.current = false;
          setBusy(false);
        });
    } else {
      submittingRef.current = false;
      setBusy(false);
      setError('Your exam camera is not recording. Resume the camera before submitting your answers.');
    }
  }
  useEffect(() => {
    submitRef.current = submitExam;
  });

  useEffect(() => {
    if (attempt?.status === 'in_progress' && remainingSeconds === 0) submitRef.current?.();
  }, [attempt?.status, remainingSeconds]);

  const updateAnswer = (questionId, value) => setAnswers((current) => ({ ...current, [String(questionId)]: value }));
  const timeLabel = remainingSeconds == null
    ? '--:--'
    : `${String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:${String(remainingSeconds % 60).padStart(2, '0')}`;
  const manualScores = attempt?.manualScores || {};
  const manualScore = Object.values(manualScores).reduce((total, score) => total + Number(score || 0), 0);
  const examScore = Number(attempt?.autoScore || 0) + manualScore;
  const totalPoints = Number(attempt?.totalPoints)
    || (attempt?.questions || []).reduce((total, question) => total + Number(question.points || 0), 0);
  const writtenQuestions = (attempt?.questions || []).filter((question) => question.questionType === 'written');
  const pendingWrittenGrades = writtenQuestions.filter((question) => !Object.hasOwn(manualScores, String(question.id))).length;

  return <article ref={examCardRef} className={`overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-sm ${attempt?.status === 'in_progress' ? 'select-none' : ''}`}>
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-100 bg-slate-50/70 px-5 py-4">
      <div><h3 className="font-extrabold text-slate-900">{exam.positionTitle}</h3><p className="mt-1 text-sm text-slate-500">{exam.schoolName} · Reference {exam.referenceCode || '—'}</p></div>
      <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-extrabold text-emerald-800">{exam.questions.length} {exam.questions.length === 1 ? 'question' : 'questions'} · {durationMinutes} min</span>
    </div>
    <div className="space-y-4 p-5">
      {loading ? <p className="text-sm text-slate-500">Checking exam status…</p> : attempt?.status === 'submitted' ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900"><p className="text-sm font-semibold"><CheckCircle2 size={17} className="mr-2 inline" />Examination submitted on {new Date(attempt.submittedAt).toLocaleString()}.</p><p className="mt-3 text-2xl font-black">{examScore.toLocaleString()} <span className="text-base font-bold text-emerald-700">/ {totalPoints.toLocaleString()} points</span></p>{pendingWrittenGrades > 0 ? <p className="mt-1 text-xs font-semibold text-amber-800">Your multiple-choice answers are graded. {pendingWrittenGrades} written answer{pendingWrittenGrades === 1 ? ' is' : 's are'} waiting for staff review; your score will update after grading.</p> : <p className="mt-1 text-xs font-semibold text-emerald-800">All questions have been graded.</p>}<p className="mt-2 text-xs text-emerald-800">You cannot retake the examination unless an examination claim is approved.</p></div> : attempt?.status === 'in_progress' ? <>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4"><p className="text-sm font-bold text-amber-900">Time remaining: <span className="font-black tabular-nums">{timeLabel}</span></p><p className="text-xs text-amber-800">{isRecording ? 'Camera recording is active.' : 'Allow camera access to resume recording.'}</p></div>
        {examCameraStream && <div className="mx-auto max-w-xl overflow-hidden rounded-xl bg-slate-950"><video ref={examVideoRef} autoPlay muted playsInline className="aspect-video w-full object-contain" /><p className="flex items-center gap-2 px-3 py-2 text-xs font-bold text-white"><Camera size={15} />Your camera is recording this examination. The video is submitted with your answers.</p></div>}
        {!isRecording && <button type="button" disabled={busy} onClick={resumeAttempt} className="rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-extrabold text-white disabled:opacity-60">{busy ? 'Opening camera…' : 'Resume camera recording'}</button>}
        {!isRecording && <p role="status" className="text-xs font-semibold text-amber-800">The camera video will continue recording until you submit the examination.</p>}
        <div className="text-right text-xs font-semibold text-slate-500">{answerSaveStatus === 'saving' ? 'Saving answers…' : answerSaveStatus === 'saved' ? 'Answers saved' : 'Answers save automatically'}</div>
        <div className="space-y-4">{attempt.questions.map((question, index) => <div key={question.id} className="rounded-xl border border-slate-100 p-4"><p className="mb-3 font-bold leading-6 text-slate-800">{index + 1}. {question.questionText} <span className="ml-1 text-xs font-semibold text-slate-400">({question.points} points)</span></p>{question.questionType === 'multiple_choice' ? <div className="grid gap-2 sm:grid-cols-2">{question.options.map((option, optionIndex) => <label key={`${question.id}-${optionIndex}`} className="flex cursor-pointer items-start gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700"><input type="radio" name={`answer-${question.id}`} checked={String(answers[String(question.id)] ?? '') === String(optionIndex)} onChange={() => updateAnswer(question.id, optionIndex)} />{String.fromCharCode(65 + optionIndex)}. {option}</label>)}</div> : <textarea rows="5" maxLength="10000" value={answers[String(question.id)] || ''} onChange={(event) => updateAnswer(question.id, event.target.value)} className={inputClass} placeholder="Write your answer carefully…" />}</div>)}</div>
        <button type="button" disabled={busy} onClick={submitExam} className="rounded-xl bg-emerald-700 px-5 py-3 text-sm font-extrabold text-white disabled:opacity-60">{busy ? 'Submitting answers and recording…' : 'Submit examination'}</button>
      </> : attempt && !retakeApproved ? <div className="rounded-xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-800"><CheckCircle2 size={17} className="mr-2 inline" />{attempt.status === 'expired' ? 'The time limit ended and this examination attempt is closed.' : 'Examination submitted'} You cannot retake it unless an examination claim is approved.</div> : <>
        <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 text-sm leading-6 text-slate-700"><p className="font-extrabold text-slate-900">Before you begin</p><ul className="mt-2 list-inside list-disc space-y-1"><li>Read each question carefully and work within the {durationMinutes}-minute time limit.</li><li>Do not copy answers or receive help from another person.</li><li>Your camera and microphone must remain on; the recording is submitted securely for authorized recruitment staff.</li><li>Once submitted, the examination cannot be repeated unless staff approves an examination claim.</li></ul></div>
        {retakeApproved && <p className="rounded-lg bg-emerald-50 p-3 text-sm font-bold text-emerald-800">Your examination claim was approved. You may take the authorized retake.</p>}
        <button type="button" disabled={busy || exam.questions.length === 0} onClick={startExam} className="rounded-xl bg-blue-700 px-5 py-3 text-sm font-extrabold text-white disabled:opacity-60">{busy ? 'Requesting camera and starting…' : 'Agree and start examination'}</button>
      </>}
      {notice && <p role="status" className="text-sm font-semibold text-emerald-700">{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
    </div>
  </article>;
}

function CandidateInterviewResponse({ interview, authToken, onSubmitted }) {
  const [recordingFile, setRecordingFile] = useState(null);
  const [cameraStream, setCameraStream] = useState(null);
  const [microphones, setMicrophones] = useState([]);
  const [selectedMicrophoneId, setSelectedMicrophoneId] = useState('');
  const [testingMicrophone, setTestingMicrophone] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [recording, setRecording] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const videoRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const audioContextRef = useRef(null);
  const audioMeterIntervalRef = useRef(null);
  const audioPeakRef = useRef(0);
  const microphoneTestStreamRef = useRef(null);
  const microphoneTestContextRef = useRef(null);
  const microphoneTestIntervalRef = useRef(null);
  const headers = { Authorization: `Bearer ${authToken}` };

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !cameraStream) return undefined;
    video.srcObject = cameraStream;
    video.play().catch(() => {
      setError('The camera preview could not start. Check your browser camera permissions and try again.');
    });
    return () => {
      video.pause();
      video.srcObject = null;
    };
  }, [cameraStream]);

  useEffect(() => () => cameraStream?.getTracks().forEach((track) => track.stop()), [cameraStream]);

  useEffect(() => () => {
    if (audioMeterIntervalRef.current !== null) window.clearInterval(audioMeterIntervalRef.current);
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      void audioContextRef.current.close();
    }
    if (microphoneTestIntervalRef.current !== null) window.clearInterval(microphoneTestIntervalRef.current);
    microphoneTestStreamRef.current?.getTracks().forEach((track) => track.stop());
    if (microphoneTestContextRef.current && microphoneTestContextRef.current.state !== 'closed') {
      void microphoneTestContextRef.current.close();
    }
  }, []);

  useEffect(() => {
    if (!previewUrl) return undefined;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  function stopCamera() {
    cameraStream?.getTracks().forEach((track) => track.stop());
    setCameraStream(null);
  }

  async function testMicrophone() {
    if (testingMicrophone) {
      if (microphoneTestIntervalRef.current !== null) window.clearInterval(microphoneTestIntervalRef.current);
      microphoneTestIntervalRef.current = null;
      microphoneTestStreamRef.current?.getTracks().forEach((track) => track.stop());
      microphoneTestStreamRef.current = null;
      if (microphoneTestContextRef.current && microphoneTestContextRef.current.state !== 'closed') {
        await microphoneTestContextRef.current.close();
      }
      microphoneTestContextRef.current = null;
      setTestingMicrophone(false);
      setAudioLevel(0);
      return;
    }
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(selectedMicrophoneId ? { deviceId: { exact: selectedMicrophoneId } } : {}),
          channelCount: { ideal: 1 },
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      microphoneTestStreamRef.current = stream;
      const inputs = await navigator.mediaDevices.enumerateDevices();
      const availableMicrophones = inputs
        .filter((device) => device.kind === 'audioinput')
        .map((device, index) => ({ id: device.deviceId, label: device.label || `Microphone ${index + 1}` }));
      setMicrophones(availableMicrophones);
      const activeDeviceId = stream.getAudioTracks()[0]?.getSettings().deviceId || '';
      setSelectedMicrophoneId(activeDeviceId);

      const audioContext = new AudioContext();
      microphoneTestContextRef.current = audioContext;
      await audioContext.resume();
      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 2048;
      const silentMonitor = audioContext.createGain();
      silentMonitor.gain.value = 0;
      source.connect(analyser);
      analyser.connect(silentMonitor);
      silentMonitor.connect(audioContext.destination);
      const samples = new Float32Array(analyser.fftSize);
      microphoneTestIntervalRef.current = window.setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        let energy = 0;
        for (const sample of samples) energy += sample ** 2;
        const rms = Math.sqrt(energy / samples.length);
        const decibels = rms > 0 ? 20 * Math.log10(rms) : -100;
        setAudioLevel(Math.max(0, Math.min(100, Math.round(((decibels + 70) / 55) * 100))));
      }, 100);
      setTestingMicrophone(true);
    } catch (testError) {
      microphoneTestStreamRef.current?.getTracks().forEach((track) => track.stop());
      microphoneTestStreamRef.current = null;
      setError(testError.message || 'Unable to test the microphone. Check browser microphone permissions and try again.');
    }
  }

  function setVideoFile(file) {
    if (file.size > 500 * 1024 * 1024 || !['video/webm', 'video/mp4'].includes(file.type)) {
      setError('Choose a WebM or MP4 video no larger than 500 MB.');
      return;
    }
    stopCamera();
    if (audioMeterIntervalRef.current !== null) window.clearInterval(audioMeterIntervalRef.current);
    audioMeterIntervalRef.current = null;
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      void audioContextRef.current.close();
    }
    audioContextRef.current = null;
    setAudioLevel(0);
    setRecordingFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setError('');
    setNotice('');
  }

  function stopAudioProcessing() {
    if (audioMeterIntervalRef.current !== null) window.clearInterval(audioMeterIntervalRef.current);
    audioMeterIntervalRef.current = null;
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      void audioContextRef.current.close();
    }
    audioContextRef.current = null;
    setAudioLevel(0);
  }

  async function startRecording() {
    setError('');
    setNotice('');
    let stream;
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('This browser does not support camera recording. Please use an up-to-date browser on HTTPS.');
      }
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } },
        audio: {
          ...(selectedMicrophoneId ? { deviceId: { exact: selectedMicrophoneId } } : {}),
          channelCount: { ideal: 1 },
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (!stream.getAudioTracks().some((track) => track.enabled)) {
        stream.getTracks().forEach((track) => track.stop());
        throw new Error('No active microphone was found. Connect or allow a microphone, then try again.');
      }
      const activeMicrophoneId = stream.getAudioTracks()[0].getSettings().deviceId || '';
      setSelectedMicrophoneId(activeMicrophoneId);
      try {
        const inputs = await navigator.mediaDevices.enumerateDevices();
        setMicrophones(inputs
          .filter((device) => device.kind === 'audioinput')
          .map((device, index) => ({ id: device.deviceId, label: device.label || `Microphone ${index + 1}` })));
      } catch {
        setError('Could not list microphone choices. Recording will continue with the active microphone.');
      }
      const audioContext = new AudioContext();
      audioContextRef.current = audioContext;
      await audioContext.resume();
      const microphone = audioContext.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
      const highPass = audioContext.createBiquadFilter();
      highPass.type = 'highpass';
      highPass.frequency.value = 75;
      const inputGain = audioContext.createGain();
      inputGain.gain.value = 2.5;
      const compressor = audioContext.createDynamicsCompressor();
      compressor.threshold.value = -30;
      compressor.knee.value = 24;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.25;
      const outputGain = audioContext.createGain();
      outputGain.gain.value = 1.6;
      const limiter = audioContext.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.1;
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 4096;
      const silentMonitor = audioContext.createGain();
      silentMonitor.gain.value = 0;
      const microphoneOutput = audioContext.createMediaStreamDestination();
      microphone.connect(highPass);
      highPass.connect(inputGain);
      inputGain.connect(compressor);
      compressor.connect(outputGain);
      outputGain.connect(limiter);
      limiter.connect(microphoneOutput);
      limiter.connect(analyser);
      analyser.connect(silentMonitor);
      silentMonitor.connect(audioContext.destination);
      const recordingStream = new MediaStream([
        ...stream.getVideoTracks(),
        ...microphoneOutput.stream.getAudioTracks(),
      ]);
      const samples = new Float32Array(analyser.fftSize);
      audioPeakRef.current = 0;
      const measureAudio = () => {
        analyser.getFloatTimeDomainData(samples);
        let energy = 0;
        for (const sample of samples) energy += sample ** 2;
        const rms = Math.sqrt(energy / samples.length);
        const decibels = rms > 0 ? 20 * Math.log10(rms) : -100;
        const level = Math.max(0, Math.min(100, Math.round(((decibels + 70) / 55) * 100)));
        audioPeakRef.current = Math.max(audioPeakRef.current, level);
        setAudioLevel(level);
      };
      measureAudio();
      audioMeterIntervalRef.current = window.setInterval(measureAudio, 100);
      const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=opus', 'video/webm', 'video/mp4']
        .find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = mimeType
        ? new MediaRecorder(recordingStream, { mimeType, audioBitsPerSecond: 128000, videoBitsPerSecond: 1400000 })
        : new MediaRecorder(recordingStream, { audioBitsPerSecond: 128000, videoBitsPerSecond: 1400000 });
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        setError('The camera recording stopped unexpectedly. Please try recording again.');
        stream.getTracks().forEach((track) => track.stop());
        stopAudioProcessing();
        setCameraStream(null);
        setRecording(false);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'video/webm' });
        if (!blob.size) {
          setError('No video was captured. Check your camera and try recording again.');
          setRecording(false);
          stream.getTracks().forEach((track) => track.stop());
          stopAudioProcessing();
          setCameraStream(null);
          return;
        }
        const extension = blob.type.includes('mp4') ? 'mp4' : 'webm';
        const file = new File([blob], `interview-response.${extension}`, { type: blob.type });
        setRecordingFile(file);
        setPreviewUrl(URL.createObjectURL(file));
        setRecording(false);
        setError(audioPeakRef.current < 18
          ? 'The microphone captured very little sound. Your video is saved here, but please listen to it; select the correct microphone or speak closer and record again if needed.'
          : '');
        stream.getTracks().forEach((track) => track.stop());
        stopAudioProcessing();
        setCameraStream(null);
      };
      setCameraStream(stream);
      recorderRef.current = recorder;
      recorder.start(1000);
      setRecording(true);
    } catch (recordingError) {
      stream?.getTracks().forEach((track) => track.stop());
      stopAudioProcessing();
      setCameraStream(null);
      setError(recordingError.message || 'Unable to start the camera. Allow camera and microphone access and try again.');
      stopCamera();
    }
  }

  function stopRecording() {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }

  async function submitRecording() {
    if (!recordingFile || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const formData = new FormData();
      formData.append('recording', recordingFile, recordingFile.name);
      const { data } = await api.post(`/recruitment/candidate/interviews/${interview.id}/recording`, formData, {
        headers: { ...headers, 'Content-Type': 'multipart/form-data' },
      });
      onSubmitted(interview.id, data.recordingSubmittedAt || new Date().toISOString());
      setNotice('Your video response was submitted successfully.');
      setRecordingFile(null);
      setPreviewUrl('');
    } catch (requestError) {
      setError(requestError.response?.data?.error || requestError.message || 'Unable to submit your interview video response. Check your internet connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="mt-5 overflow-hidden rounded-2xl bg-[#073b4c] text-white">
    <div className="p-5 sm:p-7">
      <p className="text-xs font-extrabold uppercase tracking-[.18em] text-cyan-200">Video interview question</p>
      <p className="mt-3 whitespace-pre-wrap text-base font-semibold leading-7 sm:text-lg">{interview.videoQuestion}</p>
    </div>
    {interview.recordingSubmittedAt ? <p className="border-t border-white/15 px-5 py-4 text-sm font-bold text-emerald-200 sm:px-7">Your video response was submitted on {new Date(interview.recordingSubmittedAt).toLocaleString()}.</p> : <div className="bg-gradient-to-br from-slate-900 via-stone-700 to-slate-600 px-5 py-8 text-center sm:px-7">
      {cameraStream ? <div className="mx-auto max-w-2xl overflow-hidden rounded-xl bg-black"><video ref={videoRef} autoPlay muted playsInline className="aspect-video w-full object-contain" /><div className="flex items-center gap-3 px-3 py-2 text-left text-xs font-bold text-white"><span className="inline-flex items-center gap-1"><Camera size={14} />Camera</span><span className="inline-flex items-center gap-1"><Mic size={14} />Mic</span><span className="h-2 flex-1 overflow-hidden rounded-full bg-white/25"><span className={`block h-full rounded-full transition-[width] ${audioLevel < 18 ? 'bg-red-400' : audioLevel < 42 ? 'bg-amber-400' : 'bg-emerald-400'}`} style={{ width: `${Math.max(4, audioLevel)}%` }} /></span><span>{audioLevel < 18 ? 'Speak close to mic' : audioLevel < 42 ? 'Voice detected' : 'Good audio'}</span></div></div> : previewUrl ? <div className="mx-auto max-w-2xl overflow-hidden rounded-xl bg-black"><video controls playsInline preload="metadata" className="aspect-video w-full object-contain" src={previewUrl} onError={() => setError('This video preview could not be played. Please record again or upload a different WebM or MP4 video.')}>Your browser does not support video playback.</video><p className="flex items-center gap-2 px-3 py-2 text-left text-xs font-bold text-white"><Video size={14} /><Mic size={14} />Video and sound preview · {recordingFile?.name}</p></div> : <div className="py-4"><div className="flex justify-center gap-4"><Video size={36} /><Camera size={36} /><Mic size={36} /></div><h4 className="mt-4 text-xl font-extrabold">Record your video answer</h4><p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-white/85">Allow access to your camera and microphone. Speak clearly near the selected microphone; play back the video with sound before submitting.</p></div>}
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {recording ? <button type="button" onClick={stopRecording} className="rounded-full bg-red-600 px-5 py-3 text-sm font-extrabold text-white hover:bg-red-700"><Square size={16} className="mr-2 inline" />Stop recording</button> : <>
          {!cameraStream && <button type="button" disabled={busy || testingMicrophone} onClick={startRecording} className="rounded-full bg-white px-5 py-3 text-sm font-extrabold text-slate-900 hover:bg-slate-100 disabled:opacity-60"><Camera size={17} className="mr-2 inline" />{recordingFile ? 'Record again' : 'Record video'}</button>}
          <label className="cursor-pointer rounded-full bg-slate-950 px-5 py-3 text-sm font-extrabold text-white hover:bg-black"><UploadCloud size={17} className="mr-2 inline" />Upload video<input type="file" accept="video/webm,video/mp4,.webm,.mp4" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (file) setVideoFile(file); event.target.value = ''; }} /></label>
        </>}
        {recordingFile && !recording && <button type="button" disabled={busy} onClick={submitRecording} className="rounded-full bg-emerald-500 px-5 py-3 text-sm font-extrabold text-white hover:bg-emerald-600 disabled:opacity-60">{busy ? 'Submitting…' : 'Submit video response'}</button>}
      </div>
      {!recording && !cameraStream && <div className="mx-auto mt-4 max-w-md space-y-3 text-left">
        {microphones.length > 0 && <label className="block text-xs font-bold text-white">Microphone<select disabled={testingMicrophone} className="mt-1.5 w-full rounded-lg border border-white/30 bg-slate-900 px-3 py-2.5 text-sm text-white disabled:opacity-70" value={selectedMicrophoneId} onChange={(event) => setSelectedMicrophoneId(event.target.value)}><option value="">Default microphone</option>{microphones.map((microphone) => <option key={microphone.id} value={microphone.id}>{microphone.label}</option>)}</select></label>}
        <button type="button" onClick={testMicrophone} className="w-full rounded-lg border border-white/40 px-4 py-2.5 text-sm font-bold text-white hover:bg-white/10">{testingMicrophone ? 'Stop microphone test' : microphones.length ? 'Test selected microphone' : 'Test microphone and show choices'}</button>
        {testingMicrophone && <div className="flex items-center gap-3 rounded-lg bg-black/25 px-3 py-2 text-xs font-bold text-white"><Mic size={15} /><span className="h-2 flex-1 overflow-hidden rounded-full bg-white/25"><span className={`block h-full rounded-full ${audioLevel < 18 ? 'bg-red-400' : audioLevel < 42 ? 'bg-amber-400' : 'bg-emerald-400'}`} style={{ width: `${Math.max(4, audioLevel)}%` }} /></span><span>{audioLevel < 18 ? 'Speak near mic' : audioLevel < 42 ? 'Voice detected' : 'Good audio'}</span></div>}
      </div>}
      {cameraStream && audioLevel < 18 && <p role="status" className="mx-auto mt-3 max-w-lg text-sm font-bold text-amber-200">Microphone level is low. Speak close to the microphone or stop and select a different microphone.</p>}
      <p className="mt-3 text-xs text-white/75">WebM or MP4 · maximum 500 MB</p>
    </div>}
    {(error || notice) && <p role={error ? 'alert' : 'status'} className={`border-t border-white/15 px-5 py-3 text-sm font-semibold sm:px-7 ${error ? 'text-rose-200' : 'text-emerald-200'}`}>{error || notice}</p>}
  </section>;
}

function CandidateDashboard({ candidate, applications, loading, error, onBackToRecruitment, onTrack, onOpenRelatedSystem, onSignOut }) {
  const [section, setSection] = useState(readDashboardSection);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [selectedApplication, setSelectedApplication] = useState(null);
  const [selectedClaim, setSelectedClaim] = useState(null);
  const [claims, setClaims] = useState([]);
  const [claimsLoading, setClaimsLoading] = useState(Boolean(candidate.authToken));
  const [claimsError, setClaimsError] = useState('');
  const [examinations, setExaminations] = useState([]);
  const [examinationsLoading, setExaminationsLoading] = useState(Boolean(candidate.authToken));
  const [examinationsError, setExaminationsError] = useState('');
  const [interviews, setInterviews] = useState([]);
  const [interviewsLoading, setInterviewsLoading] = useState(Boolean(candidate.authToken));
  const [interviewsError, setInterviewsError] = useState('');
  const [claimFormOpen, setClaimFormOpen] = useState(false);
  const [claimDraft, setClaimDraft] = useState(emptyClaimDraft);
  const [claimDocuments, setClaimDocuments] = useState([]);
  const [claimSubmitting, setClaimSubmitting] = useState(false);
  const [claimFormError, setClaimFormError] = useState('');
  const [notice, setNotice] = useState(candidate.justRegistered
    ? candidate.emailSent
      ? `Welcome ${candidate.fullName}. Your INONI candidate account was created successfully, and a confirmation email was sent to ${candidate.email}.`
      : `Welcome ${candidate.fullName}. Your INONI candidate account was created successfully. We could not send the confirmation email, so please save this page and continue to your dashboard.`
    : '');
  const sections = [
    { id: 'dashboard', label: 'My Main Dashboard', icon: LayoutDashboard },
    { id: 'applications', label: 'My Job Applications', icon: BriefcaseBusiness },
    { id: 'interviews', label: 'My Interviews', icon: CalendarDays },
    { id: 'claims', label: 'My Claims Registry', icon: ShieldCheck },
    { id: 'examinations', label: 'My Job Examination', icon: ClipboardList },
    { id: 'exam-center', label: 'e-Examination Center', icon: ClipboardList, external: true },
    { id: 'profile', label: 'My Account Setting', icon: UserRound },
  ];
  const externalLinks = [
    { label: 'TGS Official Website', slug: 'tgs-official', icon: ArrowRight },
    { label: 'E-Correspondence', slug: 'e-correspondence', icon: Mail },
    { label: 'Ikorere HR System', slug: 'ikorere-hr', icon: UserRound },
    { label: 'IAS-IPS System', slug: 'ias-ips', icon: ShieldCheck },
    { label: 'The DB Internship', slug: 'db-internship', icon: BriefcaseBusiness },
  ];
  const candidateAuthHeaders = { Authorization: `Bearer ${candidate.authToken}` };
  const title = sections.find((item) => item.id === section)?.label || 'My Main Dashboard';
  const claimsUnderReview = claims.filter((claim) => ['submitted', 'under_review'].includes(claim.status)).length;

  const changeSection = (nextSection) => {
    const url = new URL(window.location.href);
    url.pathname = nextSection === 'dashboard'
      ? '/recruitment/candidate/dashboard'
      : `/recruitment/candidate/dashboard/${encodeURIComponent(nextSection)}`;
    window.history.pushState({}, '', url);
    setSection(nextSection);
    setSidebarOpen(false);
    setClaimFormOpen(false);
  };

  useEffect(() => {
    const restoreSection = () => setSection(readDashboardSection());
    window.addEventListener('popstate', restoreSection);
    return () => window.removeEventListener('popstate', restoreSection);
  }, []);

  useEffect(() => {
    let active = true;
    api.get('/recruitment/candidate/claims', { headers: { Authorization: `Bearer ${candidate.authToken}` } })
      .then(({ data }) => {
        if (active) {
          setClaims(data.claims || []);
          setClaimsError('');
        }
      })
      .catch((requestError) => {
        if (!active) return;
        setClaimsError(requestError.response?.data?.error || 'Unable to load your claims.');
      })
      .finally(() => {
        if (active) setClaimsLoading(false);
      });
    return () => { active = false; };
  }, [candidate.authToken]);

  useEffect(() => {
    let active = true;
    const headers = { Authorization: ['Bearer', candidate.authToken].join(' ') };
    api.get('/recruitment/candidate/examinations', { headers })
      .then(({ data }) => {
        if (active) {
          setExaminations(data.examinations || []);
          setExaminationsError('');
        }
      })
      .catch((requestError) => {
        if (active) setExaminationsError(requestError.response?.data?.error || 'Unable to load your examinations.');
      })
      .finally(() => {
        if (active) setExaminationsLoading(false);
      });
    api.get('/recruitment/candidate/interviews', { headers })
      .then(({ data }) => {
        if (active) {
          setInterviews(data.interviews || []);
          setInterviewsError('');
        }
      })
      .catch((requestError) => {
        if (active) setInterviewsError(requestError.response?.data?.error || 'Unable to load your interview schedule.');
      })
      .finally(() => {
        if (active) setInterviewsLoading(false);
      });
    return () => { active = false; };
  }, [candidate.authToken]);

  const updateClaimDraft = (key) => (event) => {
    setClaimDraft((current) => ({ ...current, [key]: event.target.value }));
    setClaimFormError('');
  };

  const updateClaimDocuments = (event) => {
    const selectedFiles = Array.from(event.target.files || []);
    if (selectedFiles.length > 3) {
      setClaimFormError('Choose no more than three supporting documents.');
      event.target.value = '';
      return;
    }
    const invalidFile = selectedFiles.find((file) => file.size > 5 * 1024 * 1024
      || !['application/pdf', 'image/jpeg', 'image/png'].includes(file.type));
    if (invalidFile) {
      setClaimFormError('Each supporting document must be a PDF, JPG or PNG file no larger than 5 MB.');
      event.target.value = '';
      return;
    }
    setClaimDocuments(selectedFiles);
    event.target.value = '';
    setClaimFormError('');
  };

  const selectedClaimApplication = applications.find((application) => String(application.id) === claimDraft.sourceRecordId);
  const claimOfficeOptions = [...new Set(applications.map((application) => application.schoolName).filter(Boolean))];

  async function submitClaim(event) {
    event.preventDefault();
    setClaimFormError('');
    const office = claimDraft.office === '__other__' ? claimDraft.otherOffice.trim() : claimDraft.office;
    const reference = selectedClaimApplication?.referenceCode || claimDraft.postReferenceNumber.trim();
    const jobTitle = selectedClaimApplication?.positionTitle || claimDraft.postJobTitle.trim();
    if (!claimDraft.destination || !office || !reference || !jobTitle || claimDraft.description.trim().length < 10) {
      setClaimFormError('Complete all required claim fields. The description must contain at least 10 characters.');
      return;
    }

    setClaimSubmitting(true);
    const formData = new FormData();
    formData.append('destination', claimDraft.destination);
    formData.append('office', office);
    formData.append('sourceType', claimDraft.sourceType);
    formData.append('sourceRecordId', selectedClaimApplication ? selectedClaimApplication.id : '');
    formData.append('postReferenceNumber', reference);
    formData.append('postJobTitle', jobTitle);
    formData.append('description', claimDraft.description.trim());
    claimDocuments.forEach((file) => formData.append('supportingDocuments', file));
    try {
      const { data } = await api.post('/recruitment/candidate/claims', formData, {
        headers: { ...candidateAuthHeaders, 'Content-Type': 'multipart/form-data' },
      });
      setClaims((current) => [data.claim, ...current]);
      setClaimsError('');
      setClaimFormOpen(false);
      setClaimDraft(emptyClaimDraft);
      setClaimDocuments([]);
      setNotice(`Your claim was submitted successfully. Keep case number ${data.claim.caseNumber} for your records.`);
    } catch (requestError) {
      setClaimFormError(requestError.response?.data?.error || 'Unable to submit your claim. Please try again.');
    } finally {
      setClaimSubmitting(false);
    }
  }

  async function downloadClaimDocument(claim, attachment) {
    try {
      const { data } = await api.get(`/recruitment/candidate/claims/${encodeURIComponent(claim.id)}/attachments/${encodeURIComponent(attachment.id)}`, {
        headers: candidateAuthHeaders,
        responseType: 'blob',
      });
      const downloadUrl = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = attachment.originalName || 'supporting-document';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(downloadUrl);
    } catch (requestError) {
      setClaimsError(requestError.response?.data?.error || 'Unable to download this supporting document.');
    }
  }

  function renderApplications(limit) {
    if (loading) return <div className="rounded-2xl border border-blue-100 bg-white p-10 text-center text-sm font-semibold text-slate-500">Loading your applications…</div>;
    if (error) return <div role="alert" className="rounded-2xl border border-red-100 bg-red-50 p-5 text-sm font-semibold text-red-700">{error}</div>;
    if (!applications.length && limit) return <div className="rounded-2xl border border-blue-100 bg-white p-10 text-center"><BriefcaseBusiness size={34} className="mx-auto text-blue-200" /><h3 className="mt-3 font-extrabold text-slate-900">No applications yet</h3><p className="mt-2 text-sm text-slate-500">Applications submitted with this email and ID will appear here.</p></div>;
    const formatDate = (value) => {
      const date = value ? new Date(value) : null;
      return date && Number.isFinite(date.getTime())
        ? new Intl.DateTimeFormat('en', { day: '2-digit', month: 'short', year: 'numeric' }).format(date)
        : '—';
    };
    const visibleApplications = limit ? applications.slice(0, limit) : applications;
    if (!limit) return <section className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-100 bg-slate-50/70 px-5 py-4">
        <h3 className="flex items-center gap-3 text-sm font-extrabold uppercase tracking-wide text-slate-800"><ClipboardList size={19} className="text-blue-700" />Application records</h3>
        <span className="text-sm font-bold text-slate-400">{applications.length} {applications.length === 1 ? 'Record' : 'Records'}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1050px] border-collapse text-left">
          <thead className="bg-[#10294c] text-xs uppercase tracking-wider text-white">
            <tr>{['Reference', 'Position', 'Submitted', 'Status', 'Stage', 'Related activity', 'Actions'].map((heading) => <th key={heading} scope="col" className="px-4 py-4 font-extrabold first:pl-5 last:pr-5">{heading}</th>)}</tr>
          </thead>
          {applications.length ? <tbody className="divide-y divide-slate-100">
            {visibleApplications.map((application) => <tr key={application.id} className="transition hover:bg-blue-50/40">
              <td className="whitespace-nowrap px-4 py-4 pl-5 text-sm font-extrabold text-blue-800">{application.referenceCode || '—'}</td>
              <td className="px-4 py-4"><p className="max-w-[250px] truncate text-sm font-bold text-slate-800" title={application.positionTitle}>{application.positionTitle}</p><p className="mt-1 max-w-[250px] truncate text-xs text-slate-400" title={application.schoolName}>{application.schoolName}</p></td>
              <td className="whitespace-nowrap px-4 py-4 text-sm text-slate-600">{formatDate(application.submittedAt)}</td>
              <td className="px-4 py-4"><span className="inline-flex rounded-full bg-blue-50 px-3 py-1.5 text-xs font-extrabold capitalize text-blue-800">{String(application.status || 'submitted').replaceAll('_', ' ')}</span></td>
              <td className="px-4 py-4 text-sm font-semibold text-slate-600">{getApplicationStage(application.status)}</td>
              <td className="px-4 py-4"><div className="flex flex-wrap gap-2">{examinations.filter((exam) => String(exam.applicationId) === String(application.id)).map((exam) => <button key={`${exam.applicationId}-${exam.positionId}`} type="button" onClick={() => changeSection('examinations')} className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-extrabold text-emerald-800 hover:bg-emerald-100">Exam · {exam.questions.length} questions</button>)}{interviews.filter((interview) => String(interview.applicationId) === String(application.id)).map((interview) => <button key={interview.id} type="button" onClick={() => changeSection('interviews')} className="rounded-full bg-violet-50 px-3 py-1.5 text-xs font-extrabold capitalize text-violet-800 hover:bg-violet-100">Interview · {interview.status}</button>)}{examinationsLoading || interviewsLoading ? <span className="text-xs text-slate-400">Loading related activity…</span> : !examinations.some((exam) => String(exam.applicationId) === String(application.id)) && !interviews.some((interview) => String(interview.applicationId) === String(application.id)) && <span className="text-xs text-slate-400">No exam or interview yet</span>}</div></td>
              <td className="px-4 py-4 pr-5"><button type="button" onClick={() => setSelectedApplication(application)} className="rounded-lg border border-blue-200 px-3 py-2 text-xs font-extrabold text-blue-800 transition hover:bg-blue-50">View details</button></td>
            </tr>)}
          </tbody> : <tbody><tr><td colSpan={7} className="h-[300px] px-5 text-center">
            <BriefcaseBusiness size={42} className="mx-auto text-blue-200" />
            <h4 className="mt-4 text-lg font-extrabold text-slate-900">No Applications Found</h4>
            <p className="mt-2 text-sm text-slate-500">You have not submitted any job applications yet.</p>
            <button type="button" onClick={onBackToRecruitment} className="mt-5 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-blue-800">Browse open positions</button>
          </td></tr></tbody>}
        </table>
      </div>
    </section>;
    return <div className="space-y-4">{visibleApplications.map((application) => <article key={application.id} className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="font-extrabold text-slate-900">{application.positionTitle}</p><p className="mt-1 text-sm text-slate-500">{application.schoolName} · Reference {application.referenceCode}</p></div>
        <span className="rounded-full bg-blue-50 px-3 py-1.5 text-xs font-extrabold capitalize text-blue-800">{application.status}</span>
      </div>
      <p className="mt-4 flex items-center gap-2 text-xs text-slate-400"><Clock3 size={14} /> Submitted {formatDate(application.submittedAt)}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {examinations.filter((exam) => String(exam.applicationId) === String(application.id)).map((exam) => <button key={`${exam.applicationId}-${exam.positionId}`} type="button" onClick={() => changeSection('examinations')} className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-extrabold text-emerald-800 hover:bg-emerald-100">View exam · {exam.questions.length} questions</button>)}
        {interviews.filter((interview) => String(interview.applicationId) === String(application.id)).map((interview) => <button key={interview.id} type="button" onClick={() => changeSection('interviews')} className="rounded-full bg-violet-50 px-3 py-1.5 text-xs font-extrabold capitalize text-violet-800 hover:bg-violet-100">Interview · {interview.status}</button>)}
        {examinationsLoading || interviewsLoading ? <span className="py-1.5 text-xs text-slate-400">Loading exam and interview details…</span> : !examinations.some((exam) => String(exam.applicationId) === String(application.id)) && !interviews.some((interview) => String(interview.applicationId) === String(application.id)) && <span className="py-1.5 text-xs text-slate-400">No exam or interview scheduled yet</span>}
      </div>
    </article>)}</div>;
  }

  return <div className="min-h-screen bg-[#f2f6fc] text-slate-800">
    <div className="flex min-h-screen">
      {sidebarOpen && <button type="button" aria-label="Close sidebar" onClick={() => setSidebarOpen(false)} className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden" />}
      <aside className={`inoni-sidebar fixed inset-y-0 left-0 z-40 flex w-[285px] flex-col transition-transform lg:static lg:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="inoni-sidebar-brand flex min-h-[94px] items-center justify-between border-b border-white/10 px-5">
          <div><BrandLogo tone="light" /><p className="ml-[58px] mt-[-2px] text-[10px] font-extrabold uppercase tracking-[.16em] text-slate-500">E-Recruitment · Candidate</p></div>
          <button type="button" aria-label="Close sidebar" onClick={() => setSidebarOpen(false)} className="rounded-lg p-2 text-blue-800 hover:bg-blue-100 lg:hidden"><X size={19} /></button>
        </div>
        <div className="border-b border-white/15 px-4 py-5">
          <div className="inoni-sidebar-user flex items-center gap-3 rounded-2xl border p-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/15 text-sm font-black text-white">{candidate.fullName.slice(0, 1).toUpperCase()}</span>
            <span className="min-w-0"><span className="block truncate text-sm font-extrabold">{candidate.fullName}</span><span className="inoni-sidebar-user-muted mt-0.5 block truncate text-xs">{candidate.email}</span></span>
          </div>
        </div>
        <nav aria-label="Candidate portal navigation" className="inoni-sidebar-nav flex-1 space-y-1 overflow-y-auto px-3 py-5">
          <p className="inoni-sidebar-section px-3 pb-2 text-[10px] font-extrabold uppercase tracking-[.2em]">My area</p>
          {sections.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => changeSection(id)} className={`inoni-sidebar-item flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-sm font-bold transition ${section === id ? 'is-active' : ''}`}><Icon size={18} className={section === id ? 'text-white' : 'text-blue-100'} /><span>{label}</span>{section === id && <ChevronRight size={16} className="ml-auto" />}</button>)}
          <p className="inoni-sidebar-section px-3 pb-2 pt-7 text-[10px] font-extrabold uppercase tracking-[.2em]">Recruitment</p>
          <button type="button" onClick={onTrack} className="inoni-sidebar-item flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-sm font-bold transition"><Search size={18} className="text-blue-100" /><span>Track application</span></button>
          <p className="inoni-sidebar-section px-3 pb-2 pt-7 text-[10px] font-extrabold uppercase tracking-[.2em]">Related systems</p>
          {externalLinks.map(({ label, slug, icon: Icon }) => <button key={slug} type="button" onClick={() => onOpenRelatedSystem(slug)} className="inoni-sidebar-item flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-sm font-bold transition"><Icon size={18} className="text-blue-100" /><span className="min-w-0 flex-1 truncate">{label}</span><ArrowUpRight size={15} className="text-blue-100" /></button>)}
        </nav>
        <div className="inoni-sidebar-logout p-3"><button type="button" onClick={onSignOut} className="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-sm font-bold transition hover:bg-white/10"><LogOut size={18} />Sign out</button></div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex min-h-[78px] items-center justify-between gap-4 border-b border-blue-100 bg-white px-4 shadow-sm sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" aria-label="Open sidebar" onClick={() => setSidebarOpen(true)} className="rounded-xl border border-blue-100 bg-slate-50 p-2.5 text-blue-800 hover:bg-blue-50 lg:hidden"><Menu size={20} /></button>
            <span className="flex min-w-0 items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-blue-800 sm:text-sm"><BriefcaseBusiness size={17} className="shrink-0" /><span className="truncate">INONI E-Recruitment</span><ChevronRight size={15} className="shrink-0 text-slate-400" /><span className="truncate text-slate-700">{title}</span></span>
          </div>
          <div className="flex shrink-0 items-center gap-2 rounded-xl bg-blue-700 px-3 py-2 text-white shadow-md sm:px-4"><span className="grid h-8 w-8 place-items-center rounded-full bg-amber-400 text-sm font-black text-blue-950">{candidate.fullName.slice(0, 1).toUpperCase()}</span><span className="hidden max-w-48 sm:block"><span className="block truncate text-xs font-extrabold">{candidate.fullName}</span><span className="block truncate text-[10px] text-blue-100">{candidate.nationalId || 'Candidate account'}</span></span></div>
        </header>

        <main className="mx-auto max-w-[1500px] px-4 py-7 sm:px-7 sm:py-9">
          {notice && <div role="status" className={`mb-6 flex items-start gap-3 rounded-2xl border p-4 text-sm leading-6 ${candidate.emailSent || notice.startsWith('Your claim was submitted successfully.') ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}><CheckCircle2 size={19} className="mt-0.5 shrink-0" /><span>{notice}</span><button type="button" aria-label="Dismiss notice" onClick={() => setNotice('')} className="ml-auto rounded-lg p-1 hover:bg-black/5"><X size={17} /></button></div>}

          <div className="mb-7"><h1 className="flex items-center gap-3 text-2xl font-black text-slate-900 sm:text-3xl"><LayoutDashboard size={28} className="text-blue-700" />{title}</h1><p className="mt-2 text-sm text-slate-500 sm:text-base">Welcome back, {candidate.fullName}. Here is your Recruitment Overview.</p></div>

          {section === 'dashboard' && <>
            <div className="mb-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              {[
                { label: 'My applications', value: applications.length, isLoading: loading, icon: BriefcaseBusiness, color: 'bg-blue-800' },
                { label: 'My claims', value: claims.length, isLoading: claimsLoading, icon: ShieldCheck, color: 'bg-amber-500' },
                { label: 'Open claims', value: claimsUnderReview, isLoading: claimsLoading, icon: Clock3, color: 'bg-rose-600' },
                { label: 'Examinations', value: examinations.reduce((total, exam) => total + exam.questions.length, 0), isLoading: examinationsLoading, icon: ClipboardList, color: 'bg-emerald-600' },
                { label: 'Interviews', value: interviews.length, isLoading: interviewsLoading, icon: CalendarDays, color: 'bg-violet-600' },
              ].map(({ label, value, isLoading, icon: Icon, color }) => <article key={label} className="flex items-center justify-between rounded-2xl border border-blue-100 bg-white p-5 shadow-sm"><div><p className="text-3xl font-black text-slate-900">{isLoading ? '—' : value}</p><p className="mt-1 text-xs font-extrabold uppercase tracking-wider text-slate-400">{label}</p></div><span className={`grid h-12 w-12 place-items-center rounded-2xl text-white ${color}`}><Icon size={22} /></span></article>)}
            </div>
            <div className="grid gap-5 xl:grid-cols-2">
              <section className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-100 bg-slate-50/70 px-5 py-4"><h2 className="flex items-center gap-2 font-extrabold text-slate-900"><BriefcaseBusiness size={18} className="text-blue-700" />Recent applications</h2><button type="button" onClick={() => changeSection('applications')} className="rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-bold text-blue-800 hover:bg-blue-50">View all <ChevronRight size={15} className="ml-1 inline" /></button></div>
                <div className="p-5">{renderApplications(5)}</div>
              </section>
              <section className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-sm">
                <div className="flex items-center justify-between gap-3 border-b border-blue-100 bg-slate-50/70 px-5 py-4"><h2 className="flex items-center gap-2 font-extrabold text-slate-900"><ShieldCheck size={18} className="text-blue-700" />Recent claims</h2><button type="button" onClick={() => changeSection('claims')} className="rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-bold text-blue-800 hover:bg-blue-50">View all <ChevronRight size={15} className="ml-1 inline" /></button></div>
                <div className="grid min-h-[220px] place-items-center p-6 text-center"><div>{claimsLoading ? <p className="text-sm font-semibold text-slate-500">Loading claims…</p> : claimsError ? <p role="alert" className="text-sm font-semibold text-red-700">{claimsError}</p> : <><ShieldCheck size={34} className="mx-auto text-blue-200" /><p className="mt-3 font-extrabold text-slate-900">{claims.length ? `${claims.length} claim${claims.length === 1 ? '' : 's'} submitted` : 'Claims registry'}</p><p className="mt-1 text-sm text-slate-500">{claims.length ? 'Your claim records are available in the claims registry.' : 'Your claims overview will appear here.'}</p></>}</div></div>
              </section>
            </div>
            <div className="mt-5 grid gap-5 xl:grid-cols-2">
              <section className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-100 bg-slate-50/70 px-5 py-4"><h2 className="flex items-center gap-2 font-extrabold text-slate-900"><ClipboardList size={18} className="text-emerald-700" />Prepared job examinations</h2><button type="button" onClick={() => changeSection('examinations')} className="rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-bold text-blue-800 hover:bg-blue-50">View all <ChevronRight size={15} className="ml-1 inline" /></button></div>
                <div className="space-y-4 p-5">
                  {examinationsLoading ? <p className="text-sm font-semibold text-slate-500">Loading your examinations…</p> : examinationsError ? <p role="alert" className="text-sm font-semibold text-red-700">{examinationsError}</p> : examinations.length ? examinations.slice(0, 2).map((exam) => <div key={`${exam.applicationId}-${exam.positionId}`} className="rounded-xl border border-slate-100 p-4"><p className="font-extrabold text-slate-800">{exam.positionTitle}</p><p className="mt-1 text-xs font-semibold text-slate-500">{exam.schoolName} · {exam.questions.length} prepared {exam.questions.length === 1 ? 'question' : 'questions'}</p>{exam.questions.slice(0, 2).map((question, index) => <p key={question.id} className="mt-3 text-sm leading-6 text-slate-600">{index + 1}. {question.questionText}</p>)}</div>) : <p className="py-4 text-sm text-slate-500">Prepared questions will appear here when available for your applications.</p>}
                </div>
              </section>
              <section className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-100 bg-slate-50/70 px-5 py-4"><h2 className="flex items-center gap-2 font-extrabold text-slate-900"><CalendarDays size={18} className="text-violet-700" />Interview schedule</h2><button type="button" onClick={() => changeSection('interviews')} className="rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-bold text-blue-800 hover:bg-blue-50">View all <ChevronRight size={15} className="ml-1 inline" /></button></div>
                <div className="space-y-3 p-5">
                  {interviewsLoading ? <p className="text-sm font-semibold text-slate-500">Loading your interview schedule…</p> : interviewsError ? <p role="alert" className="text-sm font-semibold text-red-700">{interviewsError}</p> : interviews.length ? interviews.slice(0, 3).map((interview) => <div key={interview.id} className="flex items-start gap-3 rounded-xl border border-slate-100 p-4"><CalendarDays size={18} className="mt-0.5 shrink-0 text-violet-700" /><div className="min-w-0"><p className="font-extrabold text-slate-800">{interview.positionTitle}</p><p className="mt-1 text-sm text-slate-600">{new Date(interview.scheduledAt).toLocaleString()}</p><p className="mt-1 text-xs text-slate-500">{interview.location} · {interview.schoolName}</p></div></div>) : <p className="py-4 text-sm text-slate-500">Your interview dates and instructions will appear here when scheduled.</p>}
                </div>
              </section>
            </div>
          </>}

          {section === 'applications' && <section><div className="mb-6"><h2 className="flex items-center gap-3 text-2xl font-black text-slate-900 sm:text-3xl"><BriefcaseBusiness size={28} className="text-blue-700" />My Job Applications</h2><p className="mt-2 text-sm text-slate-500 sm:text-base">All positions you have applied for.</p></div>{renderApplications()}</section>}

          {section === 'claims' && <section>
            {!claimFormOpen ? <>
              <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
                <div><h2 className="flex items-center gap-3 text-2xl font-black text-slate-900 sm:text-3xl"><ShieldCheck size={28} className="text-blue-700" />My Claims Registry</h2><p className="mt-2 text-sm text-slate-500 sm:text-base">All claims you have submitted and their responses.</p></div>
                <button type="button" onClick={() => { setClaimFormOpen(true); setClaimFormError(''); }} className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-3 text-sm font-extrabold text-slate-900 shadow-lg shadow-amber-900/10 transition hover:bg-amber-300"><FilePlus2 size={18} />Submit New Claim</button>
              </div>
              {claimsError && <p role="alert" className="mb-4 rounded-xl border border-red-100 bg-red-50 p-4 text-sm font-semibold text-red-700">{claimsError}</p>}
              <section className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-100 bg-slate-50/70 px-5 py-4"><h3 className="flex items-center gap-3 text-sm font-extrabold uppercase tracking-wide text-slate-800"><ClipboardList size={19} className="text-blue-700" />Claim records</h3><span className="text-sm font-bold text-slate-400">{claimsLoading ? 'Loading…' : `${claims.length} ${claims.length === 1 ? 'record' : 'records'}`}</span></div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1050px] border-collapse text-left">
                    <thead className="bg-[#10294c] text-xs uppercase tracking-wider text-white"><tr>{['Case number', 'Position', 'Destination', 'Office', 'Status', 'Submitted', 'Actions'].map((heading) => <th key={heading} scope="col" className="px-4 py-4 font-extrabold first:pl-5 last:pr-5">{heading}</th>)}</tr></thead>
                    {!claimsLoading && claims.length > 0 && <tbody className="divide-y divide-slate-100">{claims.map((claim) => <tr key={claim.id} className="transition hover:bg-blue-50/40">
                      <td className="whitespace-nowrap px-4 py-4 pl-5 text-sm font-extrabold text-blue-800">{claim.caseNumber}</td>
                      <td className="max-w-[220px] truncate px-4 py-4 text-sm font-bold text-slate-800" title={claim.postJobTitle}>{claim.postJobTitle}</td>
                      <td className="px-4 py-4 text-sm text-slate-600">{claimDestinations.find((item) => item.value === claim.destination)?.label || claim.destination}</td>
                      <td className="max-w-[180px] truncate px-4 py-4 text-sm text-slate-600" title={claim.office}>{claim.office}</td>
                      <td className="px-4 py-4"><span className={`inline-flex rounded-full px-3 py-1.5 text-xs font-extrabold ${claim.status === 'resolved' ? 'bg-emerald-50 text-emerald-700' : claim.status === 'rejected' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>{claimStatusLabels[claim.status] || claim.status}</span></td>
                      <td className="whitespace-nowrap px-4 py-4 text-sm text-slate-600">{claim.submittedAt && Number.isFinite(new Date(claim.submittedAt).getTime()) ? new Intl.DateTimeFormat('en', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(claim.submittedAt)) : '—'}</td>
                      <td className="px-4 py-4 pr-5"><button type="button" onClick={() => setSelectedClaim(claim)} className="rounded-lg border border-blue-200 px-3 py-2 text-xs font-extrabold text-blue-800 transition hover:bg-blue-50">View details</button></td>
                    </tr>)}</tbody>}
                    {!claimsLoading && claims.length === 0 && <tbody><tr><td colSpan={7} className="h-[300px] px-5 text-center"><BriefcaseBusiness size={42} className="mx-auto text-blue-200" /><h4 className="mt-4 text-lg font-extrabold text-slate-900">No Claims Found</h4><p className="mt-2 text-sm text-slate-500">You have not submitted any claims yet.</p></td></tr></tbody>}
                  </table>
                </div>
              </section>
            </> : <>
              <button type="button" onClick={() => { setClaimFormOpen(false); setClaimFormError(''); }} className="mb-6 inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-sm font-bold text-blue-800 hover:bg-blue-50"><ArrowLeft size={16} />Back to claims</button>
              <div className="mb-6"><h2 className="flex items-center gap-3 text-2xl font-black text-slate-900 sm:text-3xl"><FilePlus2 size={27} className="text-blue-700" />Submit New Claim</h2><p className="mt-2 text-sm text-slate-500 sm:text-base">File a claim regarding a decision or marks on one of your applications or examinations.</p></div>
              <div className="mb-6 flex items-start gap-3 rounded-xl border border-blue-200 border-l-4 border-l-blue-700 bg-white p-4 text-sm leading-6 text-slate-600"><Info size={19} className="mt-0.5 shrink-0 text-blue-700" /><p>Select whether the claim is about an application decision or an examination mark, then choose the office handling the matter. Provide as much detail as possible and attach supporting documents.</p></div>
              <form onSubmit={submitClaim} className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-sm">
                <div className="flex items-center gap-3 border-b border-blue-100 bg-slate-50/70 px-5 py-4"><FileText size={20} className="text-blue-700" /><h3 className="text-sm font-extrabold uppercase tracking-wide text-slate-800">Claim form</h3></div>
                <div className="grid gap-x-5 gap-y-5 p-5 sm:grid-cols-2 sm:p-7">
                  <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-700">Claim destination <span className="text-red-500">*</span></span><select required value={claimDraft.destination} onChange={(event) => setClaimDraft((current) => ({ ...current, destination: event.target.value, sourceType: event.target.value === 'examination_mark' ? 'job_examination' : event.target.value === 'application_decision' ? 'job_application' : current.sourceType, sourceRecordId: '', postReferenceNumber: '', postJobTitle: '' }))} className={`${inputClass} h-13`}><option value="">— Select Destination —</option>{claimDestinations.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
                  <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-700">Claim office <span className="text-red-500">*</span></span><select required value={claimDraft.office} onChange={updateClaimDraft('office')} className={`${inputClass} h-13`}><option value="">— Select Office —</option>{claimOfficeOptions.map((office) => <option key={office} value={office}>{office}</option>)}<option value="__other__">Other office / agency</option></select></label>
                  {claimDraft.office === '__other__' && <label className="block sm:col-span-2"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-700">Office name <span className="text-red-500">*</span></span><input required maxLength={180} value={claimDraft.otherOffice} onChange={updateClaimDraft('otherOffice')} className={inputClass} placeholder="Enter the office handling your claim" /></label>}
                  <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-700">Source type <span className="text-red-500">*</span></span><select required value={claimDraft.sourceType} onChange={(event) => setClaimDraft((current) => ({ ...current, sourceType: event.target.value, sourceRecordId: '', postReferenceNumber: '', postJobTitle: '' }))} className={`${inputClass} h-13`}>{claimSources.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
                  <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-700">Select record <span className="text-red-500">*</span></span><select value={claimDraft.sourceRecordId} onChange={updateClaimDraft('sourceRecordId')} className={`${inputClass} h-13`}><option value="">— Select an application —</option>{applications.map((application) => <option key={application.id} value={application.id}>{application.referenceCode} · {application.positionTitle}</option>)}</select>{claimDraft.sourceType === 'job_examination' && <span className="mt-1 block text-xs text-slate-500">Choose the application whose examination is connected to this claim.</span>}</label>
                  <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-700">Post reference number <span className="text-red-500">*</span></span><input required maxLength={80} readOnly={Boolean(selectedClaimApplication)} value={selectedClaimApplication?.referenceCode || claimDraft.postReferenceNumber} onChange={updateClaimDraft('postReferenceNumber')} className={`${inputClass} ${selectedClaimApplication ? 'bg-slate-100 text-slate-500' : ''}`} placeholder="Enter the reference number" /></label>
                  <label className="block"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-700">Post job title <span className="text-red-500">*</span></span><input required maxLength={180} readOnly={Boolean(selectedClaimApplication)} value={selectedClaimApplication?.positionTitle || claimDraft.postJobTitle} onChange={updateClaimDraft('postJobTitle')} className={`${inputClass} ${selectedClaimApplication ? 'bg-slate-100 text-slate-500' : ''}`} placeholder="Enter the position or examination title" /></label>
                  <label className="block sm:col-span-2"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-700">Claim description <span className="text-red-500">*</span></span><textarea required minLength={10} maxLength={10000} rows={6} value={claimDraft.description} onChange={updateClaimDraft('description')} className={`${inputClass} resize-y`} placeholder="Describe your claim in detail (minimum 10 characters)…" /><span className="mt-1 block text-right text-xs text-slate-400">{claimDraft.description.length}/10000</span></label>
                  <div className="sm:col-span-2"><span className="mb-2 block text-xs font-extrabold uppercase tracking-wide text-slate-700">Supporting documents <span className="font-semibold normal-case text-slate-400">(optional · up to 3 files · PDF/JPG/PNG · 5 MB each)</span></span><label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-blue-200 bg-slate-50 p-6 text-center transition hover:border-blue-400 hover:bg-blue-50/50"><Paperclip size={23} className="text-blue-700" /><span className="mt-2 text-sm font-bold text-slate-700">Choose supporting documents</span><span className="mt-1 text-xs text-slate-500">Select up to three files</span><input type="file" multiple accept={claimFileAccept} onChange={updateClaimDocuments} className="sr-only" /></label>{claimDocuments.length > 0 && <ul className="mt-3 space-y-2">{claimDocuments.map((file, index) => <li key={`${file.name}-${file.lastModified}`} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-xs"><span className="min-w-0 truncate font-semibold text-slate-700">{index + 1}. {file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB</span><button type="button" onClick={() => setClaimDocuments((current) => current.filter((_item, itemIndex) => itemIndex !== index))} aria-label={`Remove ${file.name}`} className="shrink-0 font-bold text-red-600 hover:underline">Remove</button></li>)}</ul>}</div>
                  {claimFormError && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 p-3 text-sm font-semibold text-red-700 sm:col-span-2">{claimFormError}</p>}
                  <div className="flex flex-wrap gap-3 sm:col-span-2"><button type="submit" disabled={claimSubmitting} className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-3 font-extrabold text-white shadow-lg shadow-blue-900/15 transition hover:bg-blue-800 disabled:cursor-wait disabled:opacity-60"><Send size={17} />{claimSubmitting ? 'Submitting claim…' : 'Submit Claim'}</button><button type="button" disabled={claimSubmitting} onClick={() => { setClaimDraft(emptyClaimDraft); setClaimDocuments([]); setClaimFormError(''); }} className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-white px-5 py-3 font-bold text-blue-800 transition hover:bg-blue-50 disabled:opacity-60"><RotateCcw size={16} />Reset</button></div>
                </div>
              </form>
            </>}
          </section>}

          {section === 'examinations' && <section>
            <div className="mb-6"><h2 className="flex items-center gap-3 text-2xl font-black text-slate-900 sm:text-3xl"><ClipboardList size={28} className="text-emerald-700" />My Job Examination</h2>            <p className="mt-2 text-sm text-slate-500 sm:text-base">View prepared job-test questions connected to your submitted applications.</p></div>
            {examinationsError && <p role="alert" className="mb-4 rounded-xl border border-red-100 bg-red-50 p-4 text-sm font-semibold text-red-700">{examinationsError}</p>}
            {examinationsLoading ? <div className="rounded-2xl border border-blue-100 bg-white p-10 text-center text-sm font-semibold text-slate-500">Loading your examinations…</div> : examinations.length ? <div className="space-y-5">{examinations.map((exam) => <CandidateExamAttempt key={`${exam.applicationId}-${exam.positionId}`} exam={exam} authToken={candidate.authToken} />)}</div> : <div className="rounded-2xl border border-blue-100 bg-white p-10 text-center shadow-sm"><ClipboardList size={38} className="mx-auto text-blue-200" /><h3 className="mt-4 text-lg font-extrabold text-slate-900">No examinations available</h3><p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-500">Prepared job-test questions will appear here when they are available for applications under review.</p></div>}
          </section>}

          {section === 'interviews' && <section>
            <div className="mb-6"><h2 className="flex items-center gap-3 text-2xl font-black text-slate-900 sm:text-3xl"><CalendarDays size={28} className="text-violet-700" />My Interviews</h2><p className="mt-2 text-sm text-slate-500 sm:text-base">View interview appointments, meeting links, and video questions for your applications.</p></div>
            {interviewsError && <p role="alert" className="mb-4 rounded-xl border border-red-100 bg-red-50 p-4 text-sm font-semibold text-red-700">{interviewsError}</p>}
            {interviewsLoading ? <div className="rounded-2xl border border-blue-100 bg-white p-10 text-center text-sm font-semibold text-slate-500">Loading your interview schedule…</div> : interviews.length ? <div className="grid gap-4 lg:grid-cols-2">{interviews.map((interview) => <article key={interview.id} className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-extrabold uppercase tracking-wide text-violet-700">{interview.schoolName}</p><h3 className="mt-1 text-lg font-extrabold text-slate-900">{interview.positionTitle}</h3><p className="mt-1 text-sm text-slate-500">Reference {interview.referenceCode || '—'}</p></div><span className={`rounded-full px-3 py-1.5 text-xs font-extrabold capitalize ${interview.status === 'scheduled' ? 'bg-blue-50 text-blue-800' : interview.status === 'completed' ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>{String(interview.status || 'scheduled').replaceAll('_', ' ')}</span></div><div className="mt-5 space-y-3 border-t border-slate-100 pt-4"><p className="flex items-start gap-2 text-sm font-bold text-slate-700"><CalendarDays size={17} className="mt-0.5 shrink-0 text-violet-700" />{Number.isFinite(new Date(interview.scheduledAt).getTime()) ? new Date(interview.scheduledAt).toLocaleString() : 'Date to be confirmed'}</p>{interview.location && <p className="text-sm text-slate-600"><span className="font-bold text-slate-700">Location:</span> {interview.location}</p>}{interview.meetingUrl && <a href={interview.meetingUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 text-sm font-bold text-blue-800 hover:bg-blue-100">Join interview <ExternalLink size={15} /></a>}{interview.notes && <p className="whitespace-pre-wrap text-sm leading-6 text-slate-600"><span className="font-bold text-slate-700">Instructions:</span> {interview.notes}</p>}</div>{interview.videoQuestion && <CandidateInterviewResponse interview={interview} authToken={candidate.authToken} onSubmitted={(interviewId, recordingSubmittedAt) => setInterviews((current) => current.map((item) => item.id === interviewId ? { ...item, recordingSubmittedAt } : item))} />}</article>)}</div> : <div className="rounded-2xl border border-blue-100 bg-white p-10 text-center shadow-sm"><CalendarDays size={38} className="mx-auto text-blue-200" /><h3 className="mt-4 text-lg font-extrabold text-slate-900">No interviews scheduled</h3><p className="mx-auto mt-2 max-w-lg text-sm text-slate-500">Any interview appointment for your applications will appear here.</p></div>}
          </section>}

          {section === 'exam-center' && <section className="rounded-2xl border border-blue-100 bg-white p-8 text-center shadow-sm"><ClipboardList size={38} className="mx-auto text-blue-200" /><h2 className="mt-4 text-xl font-extrabold text-slate-900">e-Examination Center</h2><p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-500">Examinations assigned to your applications will be available in My Job Examination.</p><button type="button" onClick={() => changeSection('examinations')} className="mt-5 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-800">View my examinations</button></section>}

          {section === 'profile' && <section className="max-w-2xl rounded-2xl border border-blue-100 bg-white p-6 shadow-sm"><h2 className="text-xl font-extrabold text-slate-900">My Account Setting</h2><p className="mt-1 text-sm text-slate-500">Your registered Candidate Login details.</p><div className="mt-6 grid gap-4 sm:grid-cols-2"><div className="rounded-xl bg-slate-50 p-4"><p className="text-xs font-bold uppercase text-slate-400">Full name</p><p className="mt-1 font-bold text-slate-800">{candidate.fullName}</p></div><div className="rounded-xl bg-slate-50 p-4"><p className="text-xs font-bold uppercase text-slate-400">Email</p><p className="mt-1 break-all font-bold text-slate-800">{candidate.email}</p></div></div></section>}
        </main>
        {selectedApplication && <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/55 p-4" role="presentation" onClick={() => setSelectedApplication(null)}>
          <section role="dialog" aria-modal="true" aria-labelledby="application-detail-title" className="w-full max-w-3xl rounded-2xl bg-white p-6 shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-4"><div><h2 id="application-detail-title" className="text-xl font-black text-slate-900">Application details</h2><p className="mt-1 text-sm text-slate-500">{selectedApplication.positionTitle}</p></div><button type="button" aria-label="Close application details" onClick={() => setSelectedApplication(null)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X size={18} /></button></div>
            <dl className="mt-5 grid gap-3 sm:grid-cols-2">
              {[['Reference', selectedApplication.referenceCode || '—'], ['School', selectedApplication.schoolName || '—'], ['Submitted', selectedApplication.submittedAt && Number.isFinite(new Date(selectedApplication.submittedAt).getTime()) ? new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(selectedApplication.submittedAt)) : '—'], ['Status', String(selectedApplication.status || 'submitted').replaceAll('_', ' ')], ['Stage', getApplicationStage(selectedApplication.status)]].map(([label, value]) => <div key={label} className="rounded-xl bg-slate-50 p-4"><dt className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">{label}</dt><dd className="mt-1 text-sm font-bold capitalize text-slate-800">{value}</dd></div>)}
            </dl>
            <div className="mt-5 grid gap-4 lg:grid-cols-2">
              <section className="rounded-xl border border-emerald-100 p-4">
                <h3 className="font-extrabold text-slate-900">Related examination</h3>
                {examinations.filter((exam) => String(exam.applicationId) === String(selectedApplication.id)).map((exam) => <div key={`${exam.applicationId}-${exam.positionId}`} className="mt-3 space-y-3">{exam.questions.map((question, index) => <div key={question.id} className="rounded-lg bg-slate-50 p-3"><p className="text-sm font-semibold text-slate-800">{index + 1}. {question.questionText}</p>{question.questionType === 'multiple_choice' && <ul className="mt-2 space-y-1 text-sm text-slate-600">{question.options.map((option, optionIndex) => <li key={`${question.id}-${optionIndex}`}>{String.fromCharCode(65 + optionIndex)}. {option}</li>)}</ul>}</div>)}</div>)}
                {examinationsLoading && <p className="mt-2 text-sm text-slate-500">Loading examination questions…</p>}
                {examinationsError && <p role="alert" className="mt-2 text-sm text-red-700">{examinationsError}</p>}
                {!examinationsLoading && !examinationsError && !examinations.some((exam) => String(exam.applicationId) === String(selectedApplication.id)) && <p className="mt-2 text-sm text-slate-500">No examination questions have been prepared for this application yet.</p>}
              </section>
              <section className="rounded-xl border border-violet-100 p-4">
                <h3 className="font-extrabold text-slate-900">Related interviews</h3>
                {interviews.filter((interview) => String(interview.applicationId) === String(selectedApplication.id)).map((interview) => <div key={interview.id} className="mt-3 rounded-lg bg-slate-50 p-3"><p className="font-bold text-slate-800">{Number.isFinite(new Date(interview.scheduledAt).getTime()) ? new Date(interview.scheduledAt).toLocaleString() : 'Date to be confirmed'} · {interview.status}</p><p className="mt-1 text-sm text-slate-600">Location: {interview.location || 'To be confirmed'}</p>{interview.notes && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{interview.notes}</p>}</div>)}
                {interviewsLoading && <p className="mt-2 text-sm text-slate-500">Loading interviews…</p>}
                {interviewsError && <p role="alert" className="mt-2 text-sm text-red-700">{interviewsError}</p>}
                {!interviewsLoading && !interviewsError && !interviews.some((interview) => String(interview.applicationId) === String(selectedApplication.id)) && <p className="mt-2 text-sm text-slate-500">No interview has been scheduled for this application yet.</p>}
              </section>
            </div>
          </section>
        </div>}
        {selectedClaim && <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/55 p-4" role="presentation" onClick={() => setSelectedClaim(null)}>
          <section role="dialog" aria-modal="true" aria-labelledby="claim-detail-title" className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-4"><div><h2 id="claim-detail-title" className="text-xl font-black text-slate-900">Claim details</h2><p className="mt-1 text-sm font-bold text-blue-800">{selectedClaim.caseNumber}</p></div><button type="button" aria-label="Close claim details" onClick={() => setSelectedClaim(null)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X size={18} /></button></div>
            <dl className="mt-5 grid gap-3 sm:grid-cols-2">
              {[['Position', selectedClaim.postJobTitle || '—'], ['Reference', selectedClaim.postReferenceNumber || '—'], ['Destination', claimDestinations.find((item) => item.value === selectedClaim.destination)?.label || selectedClaim.destination], ['Office', selectedClaim.office], ['Source type', claimSources.find((item) => item.value === selectedClaim.sourceType)?.label || selectedClaim.sourceType], ['Status', claimStatusLabels[selectedClaim.status] || selectedClaim.status]].map(([label, value]) => <div key={label} className="rounded-xl bg-slate-50 p-4"><dt className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">{label}</dt><dd className="mt-1 text-sm font-bold text-slate-800">{value}</dd></div>)}
              <div className="rounded-xl bg-slate-50 p-4 sm:col-span-2"><dt className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">Claim description</dt><dd className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{selectedClaim.description}</dd></div>
              <div className="rounded-xl bg-slate-50 p-4 sm:col-span-2"><dt className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">Supporting documents</dt>{selectedClaim.attachments?.length ? <ul className="mt-2 space-y-2">{selectedClaim.attachments.map((attachment) => <li key={attachment.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2"><span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-700"><FileText size={16} className="shrink-0 text-blue-700" /><span className="truncate">{attachment.originalName}</span></span><button type="button" onClick={() => downloadClaimDocument(selectedClaim, attachment)} className="inline-flex shrink-0 items-center gap-1.5 text-xs font-extrabold text-blue-800 hover:underline"><Download size={14} />Download</button></li>)}</ul> : <dd className="mt-2 text-sm text-slate-500">No supporting documents attached.</dd>}</div>
            </dl>
          </section>
        </div>}
      </div>
    </div>
  </div>;
}
