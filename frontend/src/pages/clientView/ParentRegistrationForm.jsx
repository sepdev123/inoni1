import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, UserPlus, X } from 'lucide-react';
import api from '../../lib/api';
import { rwandaLocationOptions } from '../../data/rwanda-location-options';

const initial = {
  fullName: '', email: '', phone: '', gender: '',
  province: '', district: '', sector: '', cell: '', village: '',
  admissionNumber: '', parentRole: '', isPrimary: false,
  nationalId: '', password: '', confirmPassword: '',
};

const labels = { province_code: 'province_name', district_code: 'district_name', sector_code: 'sector_name', cell_code: 'cell_name', village_code: 'village_name' };

function choices(code, parentCode, parentValue) {
  const seen = new Map();
  rwandaLocationOptions.forEach((item) => {
    if (!item[code] || (parentValue && String(item[parentCode]) !== String(parentValue))) return;
    const value = String(item[labels[code]] || item[code]);
    if (!seen.has(value)) seen.set(value, value);
  });
  return [...seen.values()];
}

export default function ParentRegistrationForm({ onClose }) {
  const [step, setStep] = useState(0);
  const [form, setForm] = useState(initial);
  const [prefill, setPrefill] = useState({ slots: [], student: null });
  const [state, setState] = useState({ loading: false, error: '', success: '' });

  const provinces = useMemo(() => choices('province_code'), []);
  const districts = useMemo(() => choices('district_code', 'province_name', form.province), [form.province]);
  const sectors = useMemo(() => choices('sector_code', 'district_name', form.district), [form.district]);
  const cells = useMemo(() => choices('cell_code', 'sector_name', form.sector), [form.sector]);
  const villages = useMemo(() => choices('village_code', 'cell_name', form.cell), [form.cell]);

  const update = (field) => (event) => {
    const value = event.target.value;
    setForm((current) => ({
      ...current,
      [field]: value,
      ...(field === 'province' ? { district: '', sector: '', cell: '', village: '' } : {}),
      ...(field === 'district' ? { sector: '', cell: '', village: '' } : {}),
      ...(field === 'sector' ? { cell: '', village: '' } : {}),
      ...(field === 'cell' ? { village: '' } : {}),
      ...(field === 'admissionNumber' ? { parentRole: '', fullName: '', email: '', phone: '', isPrimary: false } : {}),
    }));
    if (field === 'admissionNumber') setPrefill({ slots: [], student: null });
  };

  const chooseRole = (role) => {
    const slot = prefill.slots.find((item) => item.role === role);
    if (!slot) return;
    setForm((current) => ({
      ...current,
      parentRole: role,
      isPrimary: Boolean(slot.primary),
      fullName: slot.name || '',
      email: slot.email || '',
      phone: slot.phone || '',
    }));
  };

  const loadPrefill = async () => {
    if (!form.admissionNumber.trim()) {
      setState((current) => ({ ...current, error: 'Enter the student admission number.' }));
      return;
    }
    setState((current) => ({ ...current, loading: true, error: '' }));
    try {
      const { data } = await api.post('/public/parent-registration/prefill', { admissionNumber: form.admissionNumber.trim() });
      const slots = data.slots || [];
      setPrefill({ slots, student: data.student || null });
      setState((current) => ({ ...current, loading: false }));
      if (slots.length === 1) {
        const slot = slots[0];
        setForm((current) => ({
          ...current,
          parentRole: slot.role,
          isPrimary: Boolean(slot.primary),
          fullName: slot.name || '',
          email: slot.email || '',
          phone: slot.phone || '',
        }));
      }
    } catch (error) {
      setPrefill({ slots: [], student: null });
      setState((current) => ({ ...current, loading: false, error: error.response?.data?.error || 'Unable to find this student.' }));
    }
  };

  const next = (event) => {
    event.preventDefault();
    setState((current) => ({ ...current, error: '' }));
    if (step === 0) {
      if (!prefill.student) return setState((current) => ({ ...current, error: 'Load the student details with a valid admission number.' }));
      if (!form.parentRole) return setState((current) => ({ ...current, error: 'Choose Mother, Father or Guardian.' }));
      if (!form.fullName.trim()) return setState((current) => ({ ...current, error: 'Parent name is required.' }));
      if (!form.gender) return setState((current) => ({ ...current, error: 'Choose gender.' }));
      if (!form.email.trim() && !form.phone.trim()) return setState((current) => ({ ...current, error: 'Enter either email or phone number.' }));
      if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return setState((current) => ({ ...current, error: 'Enter a valid email address.' }));
      setStep(1);
      return;
    }
    if (step === 1) {
      setStep(2);
      return;
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    setState((current) => ({ ...current, error: '' }));
    if (!form.nationalId.trim()) return setState((current) => ({ ...current, error: 'National ID/Indangamuntu is required.' }));
    if (form.password.length < 8) return setState((current) => ({ ...current, error: 'Password must be at least 8 characters.' }));
    if (form.password !== form.confirmPassword) return setState((current) => ({ ...current, error: 'Passwords do not match.' }));
    setState((current) => ({ ...current, loading: true }));
    try {
      const { data } = await api.post('/public/parent-register', form);
      localStorage.setItem('fkams_token', data.token);
      localStorage.setItem('fkams_user', JSON.stringify(data.user));
      window.location.href = '/';
    } catch (error) {
      setState((current) => ({ ...current, loading: false, error: error.response?.data?.error || 'Unable to register parent.' }));
    }
  };

  const steps = ['Auth checking', 'Location', 'ID & password'];
  return <section className="mt-8 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl">
    <div className="bg-[#17333d] px-6 py-7 text-white">
      <div className="flex items-start justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.18em] text-teal-200">Parent registration</p><h2 className="mt-2 font-display text-2xl font-bold">Register and link your child</h2><p className="mt-2 text-sm text-slate-300">Start with the student admission number.</p></div><button type="button" onClick={onClose} className="text-slate-300"><X size={20} /></button></div>
      <div className="mt-6 flex gap-2">{steps.map((label, index) => <div key={label} className={`flex-1 rounded-lg px-2 py-2 text-center text-[10px] font-bold ${step >= index ? 'bg-teal-400 text-[#17333d]' : 'bg-white/10 text-slate-300'}`}>{index + 1}. {label}</div>)}</div>
    </div>
    <div className="p-6 sm:p-8">
      {state.error && <p className="mb-5 rounded-xl bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">{state.error}</p>}
      <form onSubmit={step === 2 ? submit : next} className="grid gap-4 sm:grid-cols-2">
        {step === 0 && <>
          <div className="sm:col-span-2 grid gap-3 sm:grid-cols-[1fr_auto]">
            <Field label="Student admission number" value={form.admissionNumber} onChange={update('admissionNumber')} required />
            <button type="button" onClick={loadPrefill} disabled={state.loading} className="self-end min-h-11 rounded-xl border border-cyan-200 px-4 text-xs font-bold text-cyan-700 disabled:opacity-50">{state.loading ? 'Loading...' : 'Load student & parent details'}</button>
          </div>
          {prefill.student && <p className="sm:col-span-2 rounded-xl bg-cyan-50 px-4 py-3 text-sm text-cyan-900">Student: <b>{prefill.student.fullName}</b> ({prefill.student.admissionNumber}). Choose which parent/guardian you are. You can edit all prefilled details before registering.</p>}
          {prefill.slots.length > 0 && <div className="sm:col-span-2 grid gap-2 sm:grid-cols-3">{prefill.slots.map((slot) => <button type="button" key={slot.role} onClick={() => chooseRole(slot.role)} className={`rounded-xl border p-3 text-left text-xs ${form.parentRole === slot.role ? 'border-cyan-600 bg-cyan-50' : 'border-slate-200'}`}><b className="capitalize">{slot.role}</b>{slot.primary ? ' · Primary' : ''}<span className="block text-slate-500">{slot.name} · {slot.email || slot.phone || 'No contact saved'}</span></button>)}</div>}
          {form.parentRole && <>
            <Field label="Parent/guardian name" value={form.fullName} onChange={update('fullName')} required />
            <Field label="Gender" value={form.gender} onChange={update('gender')} type="select" options={['', 'male', 'female', 'other']} />
            <Field label="Email (optional if phone is provided)" type="email" value={form.email} onChange={update('email')} />
            <Field label="Phone number (optional if email is provided)" value={form.phone} onChange={update('phone')} />
            <label className="sm:col-span-2 flex items-center gap-2 text-xs font-semibold text-slate-700"><input type="checkbox" checked={form.isPrimary} onChange={(event) => setForm((current) => ({ ...current, isPrimary: event.target.checked }))} />Primary parent/main contact (optional)</label>
          </>}
        </>}
        {step === 1 && <>
          <SelectField label="Province" value={form.province} onChange={update('province')} values={provinces} />
          <SelectField label="District" value={form.district} onChange={update('district')} values={districts} disabled={!form.province} />
          <SelectField label="Sector" value={form.sector} onChange={update('sector')} values={sectors} disabled={!form.district} />
          <SelectField label="Cell" value={form.cell} onChange={update('cell')} values={cells} disabled={!form.sector} />
          <SelectField label="Village" value={form.village} onChange={update('village')} values={villages} disabled={!form.cell} />
        </>}
        {step === 2 && <>
          <Field label="National ID / Indangamuntu" value={form.nationalId} onChange={update('nationalId')} required />
          <div />
          <Field label="New password" type="password" value={form.password} onChange={update('password')} required />
          <Field label="Confirm password" type="password" value={form.confirmPassword} onChange={update('confirmPassword')} required />
        </>}
        <div className="flex gap-3 sm:col-span-2">
          {step > 0 && <button type="button" onClick={() => setStep((current) => current - 1)} className="flex items-center gap-2 rounded-xl border border-slate-200 px-5 py-3 text-xs font-bold text-slate-600"><ArrowLeft size={15} />Back</button>}
          <button disabled={state.loading} className="ml-auto flex items-center gap-2 rounded-xl bg-cyan-700 px-5 py-3 text-xs font-bold text-white disabled:opacity-50">
            {state.loading ? 'Please wait...' : step < 2 ? 'Continue' : 'Finish & register'} {step < 2 ? <ArrowRight size={15} /> : <UserPlus size={15} />}
          </button>
        </div>
      </form>
    </div>
  </section>;
}

function Field({ label, value, onChange, type = 'text', required = false, options }) {
  if (type === 'select') return <label className="block"><span className="mb-2 block text-xs font-semibold text-slate-600">{label}{required && ' *'}</span><select required={required} value={value} onChange={onChange} className="w-full rounded-xl border border-slate-200 px-3 py-3 text-xs outline-none"><option value="">Select gender</option>{options.slice(1).map((option) => <option key={option} value={option}>{option}</option>)}</select></label>;
  return <label className="block"><span className="mb-2 block text-xs font-semibold text-slate-600">{label}{required && ' *'}</span><input required={required} type={type} value={value} onChange={onChange} className="w-full rounded-xl border border-slate-200 px-3 py-3 text-xs outline-none focus:border-cyan-600" /></label>;
}

function SelectField({ label, value, onChange, values, disabled = false }) {
  if (label === 'Cell' || label === 'Village') return <Field label={`${label} (enter the actual name)`} value={value} onChange={onChange} required disabled={disabled} />;
  return <label className="block"><span className="mb-2 block text-xs font-semibold text-slate-600">{label} *</span><select required disabled={disabled} value={value} onChange={onChange} className="w-full rounded-xl border border-slate-200 px-3 py-3 text-xs disabled:bg-slate-50"><option value="">Select {label.toLowerCase()}</option>{values.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>;
}
