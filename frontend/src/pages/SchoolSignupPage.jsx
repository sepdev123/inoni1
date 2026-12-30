import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, ImagePlus, School, ShieldCheck } from 'lucide-react';
import api from '../lib/api';
import rwandaLocations from '../data/rwanda-locations.json';
import { getSelectedClasses, SDMS_CATEGORIES } from '../data/sdmsStructure';

const emptyForm = { schoolName: '', province: '', district: '', sector: '', contactPerson: '', phone: '', email: '' };
const steps = ['School details', 'Email verification', 'School profile', 'School structure', 'Review', 'Password'];
const resendCooldownSeconds = 30;
const socialLinkRules = {
  youtubeUrl: ['youtube.com', 'youtu.be'],
  instagramUrl: ['instagram.com'],
  facebookUrl: ['facebook.com', 'fb.com'],
  tiktokUrl: ['tiktok.com'],
};

export default function SchoolSignupPage({ onBack }) {
  const [step, setStep] = useState(0);
  const [form, setForm] = useState(emptyForm);
  const [challengeId, setChallengeId] = useState('');
  const [registrationToken, setRegistrationToken] = useState('');
  const [code, setCode] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [resendSecondsLeft, setResendSecondsLeft] = useState(0);
  const [profile, setProfile] = useState({ aboutText: '', youtubeUrl: '', instagramUrl: '', facebookUrl: '', tiktokUrl: '' });
  const [images, setImages] = useState({ logo: null, photoOne: null, photoTwo: null });
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [sdmsConfiguration, setSdmsConfiguration] = useState({ schoolType: '', enabledCategories: {}, categories: {} });
  const [structureStep, setStructureStep] = useState(0);
  const [tvetSector, setTvetSector] = useState('');
  const [submittedSchoolCode, setSubmittedSchoolCode] = useState('');
  const [submittedPublicSchoolId, setSubmittedPublicSchoolId] = useState('');
  const [state, setState] = useState({ busy: false, error: '', notice: '' });
  const provinces = rwandaLocations.provinces;
  const districts = useMemo(() => rwandaLocations.districts.filter((item) => item.province === form.province).map((item) => item.name), [form.province]);
  const sectors = useMemo(() => rwandaLocations.sectors.filter((item) => item.district === form.district).map((item) => item.name), [form.district]);

  useEffect(() => {
    if (!secondsLeft) return undefined;
    const timer = window.setInterval(() => setSecondsLeft((current) => Math.max(0, current - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [secondsLeft]);

  useEffect(() => {
    if (!resendSecondsLeft) return undefined;
    const timer = window.setInterval(() => setResendSecondsLeft((current) => Math.max(0, current - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [resendSecondsLeft]);

  const updateSchool = (field) => (event) => {
    const value = event.target.value;
    setForm((current) => ({
      ...current,
      [field]: value,
      ...(field === 'province' ? { district: '', sector: '' } : {}),
      ...(field === 'district' ? { sector: '' } : {}),
    }));
  };
  const updateProfile = (field) => (event) => setProfile((current) => ({ ...current, [field]: event.target.value }));
  const updateImage = (field) => (event) => {
    const file = event.target.files?.[0] || null;
    if (file && !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setState((current) => ({ ...current, error: 'Upload the school logo and photos as JPG, PNG or WebP images.' }));
      event.target.value = '';
      return;
    }
    if (file && file.size > 5 * 1024 * 1024) {
      setState((current) => ({ ...current, error: 'Each school image must be 5 MB or smaller.' }));
      event.target.value = '';
      return;
    }
    setImages((current) => ({ ...current, [field]: file }));
    setState((current) => ({ ...current, error: '' }));
  };

  async function requestCode(event) {
    event.preventDefault();
    setState({ busy: true, error: '', notice: '' });
    try {
      const { data } = await api.post('/public/schools/signup/request-otp', form);
      setChallengeId(data.challengeId);
      setSecondsLeft(data.expiresInSeconds);
      setResendSecondsLeft(resendCooldownSeconds);
      setState({ busy: false, error: '', notice: `A verification code was sent to ${data.destination}.` });
      setStep(1);
    } catch (requestError) {
      setState({ busy: false, error: requestError.response?.data?.error || 'Unable to send the verification code.', notice: '' });
    }
  }

  async function verifyCode(event) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) return setState((current) => ({ ...current, error: 'Enter the six-digit verification code.' }));
    setState({ busy: true, error: '', notice: '' });
    try {
      const { data } = await api.post('/public/schools/signup/verify-otp', { challengeId, code });
      setRegistrationToken(data.registrationToken);
      setState({ busy: false, error: '', notice: 'Email verified. Complete the public profile for your school.' });
      setStep(2);
    } catch (requestError) {
      setState({ busy: false, error: requestError.response?.data?.error || 'Unable to verify the email.', notice: '' });
    }
  }

  async function resendCode() {
    setState({ busy: true, error: '', notice: '' });
    try {
      const { data } = await api.post('/public/schools/signup/resend-otp', { challengeId });
      setChallengeId(data.challengeId);
      setCode('');
      setSecondsLeft(data.expiresInSeconds);
      setResendSecondsLeft(resendCooldownSeconds);
      setState({ busy: false, error: '', notice: `A new code was sent to ${data.destination}.` });
    } catch (requestError) {
      const retryAfterSeconds = Number(requestError.response?.data?.retryAfterSeconds);
      if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) setResendSecondsLeft(retryAfterSeconds);
      setState({ busy: false, error: requestError.response?.data?.error || 'Unable to resend the verification code.', notice: '' });
    }
  }

  async function createSchool(event) {
    event.preventDefault();
    if (password.length < 8 || password.length > 128) return setState((current) => ({ ...current, error: 'Password must be between 8 and 128 characters.' }));
    if (password !== confirmPassword) return setState((current) => ({ ...current, error: 'The passwords do not match.' }));
    if (!images.logo || !images.photoOne || !images.photoTwo) return setState((current) => ({ ...current, error: 'Choose a school logo and both school photos.' }));
    const payload = new FormData();
    Object.entries(profile).forEach(([key, value]) => payload.append(key, value));
    Object.entries(images).forEach(([key, file]) => payload.append(key, file));
    payload.append('password', password);
    payload.append('confirmPassword', confirmPassword);
    payload.append('schoolType', sdmsConfiguration.schoolType);
    payload.append('sdmsConfiguration', JSON.stringify(sdmsConfiguration));
    setState({ busy: true, error: '', notice: '' });
    try {
      const { data } = await api.post('/public/schools/signup/complete', payload, {
        headers: { Authorization: `Bearer ${registrationToken}`, 'Content-Type': 'multipart/form-data' },
      });
      setSubmittedPublicSchoolId(data.school.publicSchoolId);
      setSubmittedSchoolCode(data.school.schoolCode);
      setState({ busy: false, error: '', notice: 'Your application has been sent to the platform administrator for review.' });
      setStep(6);
    } catch (requestError) {
      setState({ busy: false, error: requestError.response?.data?.error || 'Unable to create the school profile.', notice: '' });
    }
  }

  const back = () => {
    setState({ busy: false, error: '', notice: '' });
    if (step === 1) { setStep(0); return; }
    if (step === 2) { setStep(1); return; }
    if (step === 3) { setStep(2); return; }
    if (step === 4) { setStep(3); return; }
    if (step === 5) { setStep(4); return; }
    onBack();
  };
  const minutes = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const seconds = String(secondsLeft % 60).padStart(2, '0');
  const submit = (event) => {
    if (step === 0) return requestCode(event);
    if (step === 1) return verifyCode(event);
    if (step === 2) {
      event.preventDefault();
      if (!images.logo || !images.photoOne || !images.photoTwo) return setState((current) => ({ ...current, error: 'Choose a school logo and both school photos.' }));
      if (profile.aboutText.trim().length < 10 || profile.aboutText.trim().length > 5000) {
        return setState((current) => ({ ...current, error: 'About Us must contain between 10 and 5,000 characters.' }));
      }
      for (const [field, domains] of Object.entries(socialLinkRules)) {
        const value = profile[field].trim();
        if (!value) continue;
        try {
          const url = new URL(value);
          if (url.protocol !== 'https:' || !domains.some((domain) => url.hostname.toLowerCase() === domain || url.hostname.toLowerCase().endsWith(`.${domain}`))) {
            return setState((current) => ({ ...current, error: `Enter a valid HTTPS ${field.replace('Url', '')} link.` }));
          }
        } catch {
          return setState((current) => ({ ...current, error: `Enter a valid HTTPS ${field.replace('Url', '')} link.` }));
        }
      }
      setState({ busy: false, error: '', notice: 'Choose the school categories and classes your school offers.' });
      setStep(3);
      return undefined;
    }
    if (step === 3) {
      event.preventDefault();
      if (structureStep === 0 && !sdmsConfiguration.schoolType) {
        return setState((current) => ({ ...current, error: 'Choose whether the school is private, public, or hybrid.' }));
      }
      const category = SDMS_CATEGORIES[structureStep - 1];
      if (structureStep > 0 && !Object.hasOwn(sdmsConfiguration.enabledCategories, category.id)) {
        return setState((current) => ({ ...current, error: 'Choose Yes or No to continue.' }));
      }
      if (structureStep > 0 && sdmsConfiguration.enabledCategories[category.id] && !sdmsConfiguration.categories[category.id]?.length) {
        return setState((current) => ({ ...current, error: `Select at least one ${category.label} class or program.` }));
      }
      setState({ busy: false, error: '', notice: '' });
      if (structureStep < SDMS_CATEGORIES.length) setStructureStep((current) => current + 1);
      else setStep(4);
      return undefined;
    }
    if (step === 4) {
      event.preventDefault();
      setState({ busy: false, error: '', notice: '' });
      setStep(5);
      return undefined;
    }
    if (step === 5) return createSchool(event);
    event.preventDefault();
    return undefined;
  };

  return <div className="min-h-screen bg-[#f2f7fc] px-4 py-8 text-slate-800 sm:px-8 sm:py-12">
    <div className="mx-auto max-w-3xl">
      <button type="button" onClick={back} className="mb-6 inline-flex items-center gap-2 text-sm font-bold text-blue-800 hover:text-teal-700"><ArrowLeft size={17} />{step ? 'Back' : 'All schools'}</button>
      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl shadow-blue-900/10">
        <div className="bg-[#0d4f98] px-6 py-7 text-white sm:px-9 sm:py-9">
          <div className="flex items-start gap-4"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-teal-200 text-blue-900"><School size={24} /></span><div><p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-200">New school profile</p><h1 className="mt-2 font-display text-2xl font-bold sm:text-3xl">Add your school</h1><p className="mt-2 text-sm leading-6 text-blue-100">Verify the contact email, then add the public details families will see.</p></div></div>
          <div className="mt-7 grid grid-cols-3 gap-2 sm:grid-cols-6">{steps.map((label, index) => <div key={label} className={`rounded-xl px-2 py-3 text-center text-[10px] font-bold sm:text-xs ${step >= index ? 'bg-teal-200 text-blue-950' : 'bg-white/10 text-blue-100'}`}><span className="block">{index + 1}. {label}</span></div>)}</div>
        </div>

        <form onSubmit={submit} className="grid gap-5 p-6 sm:grid-cols-2 sm:p-9">
          {state.notice && <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 sm:col-span-2"><CheckCircle2 size={17} />{state.notice}</p>}
          {state.error && <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800 sm:col-span-2">{state.error}</p>}

          {step === 0 && <>
            <TextField label="School name *" placeholder="Enter your school name" value={form.schoolName} onChange={updateSchool('schoolName')} required />
            <SelectField label="Select Province *" value={form.province} values={provinces} onChange={updateSchool('province')} />
            <SelectField label="Select District *" value={form.district} values={districts} onChange={updateSchool('district')} disabled={!form.province} />
            <SelectField label="Select Sector *" value={form.sector} values={sectors} onChange={updateSchool('sector')} disabled={!form.district} />
            <TextField label="Contact Person *" placeholder="Enter contact person name" value={form.contactPerson} onChange={updateSchool('contactPerson')} required />
            <TextField label="Phone number *" placeholder="Enter phone number" type="tel" value={form.phone} onChange={updateSchool('phone')} required />
            <TextField label="E-mail *" placeholder="Enter your school email" type="email" value={form.email} onChange={updateSchool('email')} required className="sm:col-span-2" />
          </>}

          {step === 1 && <div className="sm:col-span-2">
            <div className="mx-auto max-w-md text-center"><ShieldCheck className="mx-auto text-blue-700" size={34} /><h2 className="mt-4 font-display text-xl font-bold">Verify your email</h2><p className="mt-2 text-sm leading-6 text-slate-500">Enter the six-digit code sent to your email. It expires in {minutes}:{seconds}.</p></div>
            <label className="mx-auto mt-7 block max-w-sm"><span className="mb-2 block text-xs font-bold text-slate-600">Verification code *</span><input inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" required value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} className="w-full rounded-xl border border-slate-200 px-4 py-4 text-center text-2xl font-bold tracking-[0.4em] outline-none focus:border-blue-600" /></label>
            <button type="button" disabled={state.busy || resendSecondsLeft > 0} onClick={resendCode} className="mx-auto mt-4 block text-sm font-bold text-blue-700 underline underline-offset-4 disabled:opacity-50">{resendSecondsLeft ? `Resend code in ${resendSecondsLeft}s` : 'Resend code'}</button>
          </div>}

          {step === 2 && <>
            <TextField label="YouTube link" placeholder="https://youtube.com/..." value={profile.youtubeUrl} onChange={updateProfile('youtubeUrl')} />
            <TextField label="Instagram link" placeholder="https://instagram.com/..." value={profile.instagramUrl} onChange={updateProfile('instagramUrl')} />
            <TextField label="Facebook link" placeholder="https://facebook.com/..." value={profile.facebookUrl} onChange={updateProfile('facebookUrl')} />
            <TextField label="TikTok link" placeholder="https://tiktok.com/..." value={profile.tiktokUrl} onChange={updateProfile('tiktokUrl')} />
            <label className="grid gap-2 text-xs font-bold text-slate-600 sm:col-span-2">About Us *
              <textarea required minLength={10} maxLength={5000} rows={5} value={profile.aboutText} onChange={updateProfile('aboutText')} placeholder="Tell families about your school..." className="resize-y rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal outline-none focus:border-blue-600" />
            </label>
            <FileField label="School logo *" file={images.logo} onChange={updateImage('logo')} />
            <FileField label="School photo 1 *" file={images.photoOne} onChange={updateImage('photoOne')} />
            <FileField label="School photo 2 *" file={images.photoTwo} onChange={updateImage('photoTwo')} />
            <p className="flex items-center gap-2 text-[11px] leading-5 text-slate-500 sm:col-span-2"><ImagePlus size={15} className="shrink-0 text-blue-700" />JPG, PNG or WebP, up to 5 MB per image. Photos and logo will appear on the school public page.</p>
          </>}

          {step === 3 && <div className="grid gap-5 sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><p className="text-xs font-bold uppercase tracking-wider text-blue-700">Choose school category and classes</p><h2 className="mt-1 font-display text-xl font-bold">{structureStep === 0 ? 'School type' : `Step ${structureStep}: ${SDMS_CATEGORIES[structureStep - 1].label}`}</h2></div>
              {structureStep > 0 && <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-800">{structureStep} / {SDMS_CATEGORIES.length}</span>}
            </div>
            {structureStep === 0
              ? <div className="grid gap-3 sm:grid-cols-3">{[['private', 'Private'], ['public', 'Public'], ['hybrid', 'Hybrid (both)']].map(([value, label]) => <ChoiceButton key={value} selected={sdmsConfiguration.schoolType === value} onClick={() => setSdmsConfiguration((current) => ({ ...current, schoolType: value }))}>{label}</ChoiceButton>)}</div>
              : <StructureCategoryStep
                category={SDMS_CATEGORIES[structureStep - 1]}
                enabled={sdmsConfiguration.enabledCategories[SDMS_CATEGORIES[structureStep - 1].id]}
                selected={sdmsConfiguration.categories[SDMS_CATEGORIES[structureStep - 1].id] || []}
                tvetSector={tvetSector}
                onSectorChange={setTvetSector}
                onEnabledChange={(enabled) => setSdmsConfiguration((current) => ({
                  ...current,
                  enabledCategories: { ...current.enabledCategories, [SDMS_CATEGORIES[structureStep - 1].id]: enabled },
                  categories: { ...current.categories, [SDMS_CATEGORIES[structureStep - 1].id]: enabled ? (current.categories[SDMS_CATEGORIES[structureStep - 1].id] || []) : [] },
                }))}
                onToggle={(value) => {
                  const categoryId = SDMS_CATEGORIES[structureStep - 1].id;
                  setSdmsConfiguration((current) => {
                    const selected = current.categories[categoryId] || [];
                    return { ...current, categories: { ...current.categories, [categoryId]: selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value] } };
                  });
                }}
              />}
            <div className="flex justify-between">
              <button type="button" disabled={structureStep === 0} onClick={() => setStructureStep((current) => current - 1)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600 disabled:opacity-40">Previous</button>
              <button type="submit" className="rounded-xl bg-[#0d4f98] px-5 py-2.5 text-sm font-bold text-white">{structureStep === SDMS_CATEGORIES.length ? 'Review selection' : 'Next'}</button>
            </div>
          </div>}

          {step === 4 && <div className="grid gap-5 sm:col-span-2">
            <div><p className="text-xs font-bold uppercase tracking-wider text-blue-700">Review</p><h2 className="mt-1 font-display text-xl font-bold">{form.schoolName}</h2><p className="mt-1 text-sm text-slate-500 capitalize">{sdmsConfiguration.schoolType} school</p></div>
            {SDMS_CATEGORIES.filter((category) => sdmsConfiguration.enabledCategories[category.id]).map((category) => {
              const classes = getSelectedClasses(sdmsConfiguration).filter((item) => item.categoryCode === category.id);
              return <section key={category.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-start justify-between gap-3"><div><h3 className="font-bold">{category.label}</h3><p className="mt-1 text-xs text-slate-500">{classes.map((item) => item.name).join(', ')}</p></div><div className="flex gap-3"><button type="button" onClick={() => { setStructureStep(SDMS_CATEGORIES.findIndex((item) => item.id === category.id) + 1); setStep(3); }} className="text-xs font-bold text-blue-700">Edit</button><button type="button" onClick={() => setSdmsConfiguration((current) => ({ ...current, enabledCategories: { ...current.enabledCategories, [category.id]: false }, categories: { ...current.categories, [category.id]: [] } }))} className="text-xs font-bold text-rose-700">Remove</button></div></div>
              </section>;
            })}
            <p className="text-xs text-slate-500">The selected structure and classes will be saved for this school. You can refine class groups later in Class &amp; Subject.</p>
          </div>}

          {step === 5 && <div className="grid gap-5 sm:col-span-2">
            <div className="mx-auto max-w-md text-center"><ShieldCheck className="mx-auto text-blue-700" size={34} /><h2 className="mt-4 font-display text-xl font-bold">Create your School Director password</h2><p className="mt-2 text-sm leading-6 text-slate-500">Use this password with {form.email} to sign in. A verification code will also be sent during login.</p></div>
            <label className="grid gap-2 text-xs font-bold text-slate-600">Enter password *
              <input type="password" required minLength={8} maxLength={128} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" className="w-full rounded-xl border border-slate-200 px-4 py-3.5 text-sm font-normal outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100" />
            </label>
            <label className="grid gap-2 text-xs font-bold text-slate-600">Re-enter password *
              <input type="password" required minLength={8} maxLength={128} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Enter the same password again" className="w-full rounded-xl border border-slate-200 px-4 py-3.5 text-sm font-normal outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100" />
            </label>
          </div>}
          {step === 6 && <div className="grid gap-3 py-5 text-center sm:col-span-2">
            <CheckCircle2 className="mx-auto text-emerald-600" size={42} />
            <h2 className="font-display text-xl font-bold">Application submitted</h2>
            <p className="mx-auto max-w-lg text-sm leading-6 text-slate-600">Your school profile is waiting for Super Admin approval. The public school page and director account will become available after approval.</p>
            <p className="text-xs text-slate-500">School ID: <b className="font-mono text-slate-700">{submittedPublicSchoolId}</b></p>
            <p className="text-xs text-slate-500">Application code: <b className="font-mono text-slate-700">{submittedSchoolCode}</b></p>
          </div>}

          {step < 3 && <div className="flex justify-end sm:col-span-2">
            <button disabled={state.busy} className="inline-flex items-center gap-2 rounded-xl bg-[#0d4f98] px-6 py-3.5 text-sm font-extrabold text-white transition hover:bg-[#093e79] disabled:opacity-60">
              {state.busy ? 'Please wait...' : step === 0 ? 'Send verification code' : step === 1 ? 'Verify email' : 'Choose school categories'}{!state.busy && <ArrowRight size={17} />}
            </button>
          </div>}
          {step === 4 && <div className="flex justify-between sm:col-span-2"><button type="button" onClick={onBack} className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-600">Cancel</button><button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-[#0d4f98] px-6 py-3.5 text-sm font-extrabold text-white">Finish to create<ArrowRight size={17} /></button></div>}
          {step === 5 && <div className="flex justify-end sm:col-span-2"><button disabled={state.busy} className="inline-flex items-center gap-2 rounded-xl bg-[#0d4f98] px-6 py-3.5 text-sm font-extrabold text-white disabled:opacity-60">{state.busy ? 'Please wait...' : 'Create school and director account'}{!state.busy && <ArrowRight size={17} />}</button></div>}
          {step === 6 && <div className="flex justify-end sm:col-span-2"><button type="button" onClick={onBack} className="rounded-xl bg-[#0d4f98] px-6 py-3.5 text-sm font-extrabold text-white">Back to welcome page</button></div>}
        </form>
      </section>
    </div>
  </div>;
}

function ChoiceButton({ selected, onClick, children }) {
  return <button type="button" onClick={onClick} className={`rounded-xl border px-4 py-3 text-sm font-bold transition ${selected ? 'border-blue-700 bg-blue-50 text-blue-800 ring-2 ring-blue-100' : 'border-slate-200 bg-white text-slate-600 hover:border-blue-300'}`}>{children}</button>;
}

function StructureCategoryStep({ category, enabled, selected, tvetSector, onSectorChange, onEnabledChange, onToggle }) {
  return <div className="grid gap-4">
    <div className="flex flex-wrap items-center gap-3"><span className="text-sm font-semibold">Does your school offer {category.label}?</span><ChoiceButton selected={enabled === true} onClick={() => onEnabledChange(true)}>Yes</ChoiceButton><ChoiceButton selected={enabled === false} onClick={() => onEnabledChange(false)}>No</ChoiceButton></div>
    {enabled && category.sectors && <label className="grid gap-2 text-xs font-bold text-slate-600">Choose a TVET sector
      <select required value={tvetSector} onChange={(event) => onSectorChange(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-normal">
        <option value="">Select a sector</option>{category.sectors.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
      </select>
    </label>}
    {enabled && category.sectors && tvetSector && <div className="grid gap-2 sm:grid-cols-2">{category.sectors.find(([code]) => code === tvetSector)?.[2].map(([code, name]) => {
      const value = `${tvetSector}:${code}`;
      return <CheckOption key={value} selected={selected.includes(value)} onClick={() => onToggle(value)}>{name} ({code})</CheckOption>;
    })}</div>}
    {enabled && category.programs && <div className="grid gap-2 sm:grid-cols-2">{category.programs.map(([code, name]) => <CheckOption key={code} selected={selected.includes(code)} onClick={() => onToggle(code)}>{code} - {name}</CheckOption>)}</div>}
    {enabled && !category.programs && !category.sectors && <div className="grid gap-2 sm:grid-cols-3">{category.levels.map((level) => <CheckOption key={level} selected={selected.includes(level)} onClick={() => onToggle(level)}>{level}</CheckOption>)}</div>}
    {enabled && category.programs && <p className="text-xs leading-5 text-slate-500">Selecting a program creates its full progression: {category.levels.join(', ')}.</p>}
    {enabled && category.sectors && <p className="text-xs leading-5 text-slate-500">Each selected trade creates L3, L4 and L5 classes. For example, Software Development creates L3SOD, L4SOD and L5SOD.</p>}
  </div>;
}

function CheckOption({ selected, onClick, children }) {
  return <button type="button" onClick={onClick} className={`flex items-center gap-3 rounded-xl border px-3 py-3 text-left text-xs font-semibold transition ${selected ? 'border-blue-300 bg-blue-50 text-blue-900' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'}`}><span className={`grid h-5 w-5 shrink-0 place-items-center rounded border text-[10px] ${selected ? 'border-blue-700 bg-blue-700 text-white' : 'border-slate-300 bg-white'}`}>{selected && <CheckCircle2 size={12} />}</span>{children}</button>;
}

function TextField({ label, placeholder, value, onChange, type = 'text', required = false, className = '' }) {
  return <label className={`grid gap-2 text-xs font-bold text-slate-600 ${className}`}>{label}<input type={type} required={required} value={value} onChange={onChange} placeholder={placeholder} className="w-full rounded-xl border border-slate-200 px-4 py-3.5 text-sm font-normal outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100" /></label>;
}

function SelectField({ label, value, values, onChange, disabled = false }) {
  return <label className="grid gap-2 text-xs font-bold text-slate-600">{label}<select required value={value} disabled={disabled} onChange={onChange} className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-sm font-normal outline-none focus:border-blue-600 disabled:bg-slate-50"><option value="">Select {label.replace('Select ', '').replace(' *', '').toLowerCase()}</option>{values.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>;
}

function FileField({ label, file, onChange }) {
  return <label className="grid gap-2 text-xs font-bold text-slate-600">{label}<span className="flex min-h-[50px] items-center gap-3 rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-slate-500"><ImagePlus size={17} className="shrink-0 text-blue-700" /><span className="min-w-0 flex-1 truncate text-[11px] font-medium">{file?.name || 'Choose an image'}</span><input type="file" accept="image/jpeg,image/png,image/webp" required={!file} onChange={onChange} className="max-w-[100px] text-[10px] file:mr-2 file:rounded-lg file:border-0 file:bg-blue-50 file:px-2 file:py-1.5 file:text-[10px] file:font-bold file:text-blue-800" /></span></label>;
}
