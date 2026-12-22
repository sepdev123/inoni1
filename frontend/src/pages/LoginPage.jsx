import { useEffect, useState } from 'react';
import { ArrowRight, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import BrandLogo from '../components/BrandLogo';
import LanguageSwitcher from '../components/LanguageSwitcher';
import api from '../lib/api';

export default function LoginPage({ t, language, onLanguageChange, initialIdentifier = '', onAuthenticated, onBackToPublic }) {
  const [step, setStep] = useState('password');
  const [form, setForm] = useState({ identifier: initialIdentifier, password: '', code: '', challengeId: '', resetToken: '', newPassword: '', confirmPassword: '' });
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [otpDeadline, setOtpDeadline] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const update = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const setCountdownFromResponse = (data, fallbackSeconds) => {
    const serverNow = Number(data?.serverNow || 0);
    const expiresAt = Number(data?.expiresAt || 0);
    if (serverNow && expiresAt) {
      setOtpDeadline(Date.now() + Math.max(0, expiresAt - serverNow));
    } else {
      setOtpDeadline(Date.now() + (fallbackSeconds * 1000));
    }
  };

  useEffect(() => {
    if (!otpDeadline) {
      setSecondsLeft(0);
      return undefined;
    }
    const updateTimer = () => setSecondsLeft(Math.max(0, Math.ceil((otpDeadline - Date.now()) / 1000)));
    updateTimer();
    const timer = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(timer);
  }, [otpDeadline]);

  async function submitPassword(event) {
    event.preventDefault(); setError(''); setNotice('');
    if (!form.identifier.trim() || form.password.length < 8) return setError('Enter your email, phone number or student admission code, and a password of at least 8 characters.');
    setBusy(true);
    try {
      const { data } = await api.post('/auth/login', { identifier: form.identifier.trim(), password: form.password });
      if (data.requiresOtp) { setForm((current) => ({ ...current, challengeId: data.challengeId, code: '' })); setNotice(`${t.otpHint} ${data.destination}`); setCountdownFromResponse(data, data.expiresInSeconds || 300); setStep('otp'); } else onAuthenticated(data);
    } catch (requestError) { setError(requestError.response?.data?.error || (requestError.response?.status === 503 ? 'Sign-in is temporarily unavailable. Check the backend OTP and email configuration.' : 'Unable to sign in. Please try again.')); } finally { setBusy(false); }
  }

  async function submitOtp(event) {
    event.preventDefault(); setError('');
    if (!/^\d{6}$/.test(form.code)) return setError(t.incorrectOtp);
    setBusy(true);
    try { const { data } = await api.post('/auth/verify-otp', { challengeId: form.challengeId, code: form.code }); onAuthenticated(data); } catch (requestError) {
      const message = requestError.response?.data?.error || 'The verification code is not valid.';
      setError(message);
      if (requestError.response?.status === 401 && /expired|no longer valid/i.test(message)) setOtpDeadline(0);
    } finally { setBusy(false); }
  }

  async function resendLogin() {
    setError(''); setBusy(true);
    try {
      const { data } = await api.post('/auth/resend-otp', { challengeId: form.challengeId });
      setForm((current) => ({ ...current, challengeId: data.challengeId, code: '' }));
      setNotice(`${t.otpHint} ${data.destination}`);
      setCountdownFromResponse(data, data.expiresInSeconds || 300);
    } catch (requestError) {
      if (requestError.response?.status === 404) {
        setForm((current) => ({ ...current, challengeId: '', code: '' }));
        setOtpDeadline(0);
        setNotice('');
        setError('This OTP session no longer exists. Go back and sign in again to request a new code.');
        setStep('password');
      } else {
        setError(requestError.response?.data?.error || 'Unable to resend the code.');
      }
    } finally { setBusy(false); }
  }

  async function requestReset(event) {
    event.preventDefault(); setError(''); setNotice('');
    if (!form.identifier.trim()) return setError('Enter your email address or username.');
    setBusy(true);
    try { const { data } = await api.post('/auth/forgot-password', { identifier: form.identifier.trim() }); setForm((current) => ({ ...current, challengeId: data.challengeId, code: '' })); setNotice(`A reset code was sent to ${data.destination}.`); setCountdownFromResponse(data, data.expiresInSeconds || 120); setStep('resetOtp'); } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to send a reset code.'); } finally { setBusy(false); }
  }

  async function verifyReset(event) {
    event.preventDefault(); setError('');
    if (!/^\d{6}$/.test(form.code)) return setError('Enter the six-digit OTP.');
    if (!secondsLeft) return setError('This OTP is invalid or expired. Request a new code.');
    setBusy(true);
    try { const { data } = await api.post('/auth/verify-reset-otp', { challengeId: form.challengeId, code: form.code }); setForm((current) => ({ ...current, resetToken: data.resetToken })); setStep('newPassword'); setNotice('OTP verified. Create your new password.'); } catch (requestError) {
      const message = requestError.response?.data?.error || 'This OTP is invalid or expired.';
      setError(message);
      if (requestError.response?.status === 401 && /expired|invalid/i.test(message)) setOtpDeadline(0);
    } finally { setBusy(false); }
  }

  async function resendReset() { setError(''); setBusy(true); try { const { data } = await api.post('/auth/forgot-password', { identifier: form.identifier.trim() }); setForm((current) => ({ ...current, challengeId: data.challengeId, code: '' })); setNotice(`A new reset code was sent to ${data.destination}.`); setCountdownFromResponse(data, data.expiresInSeconds || 120); } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to resend the reset code.'); } finally { setBusy(false); } }

  async function savePassword(event) {
    event.preventDefault(); setError('');
    if (form.newPassword.length < 8) return setError('Password must be at least 8 characters.');
    if (form.newPassword !== form.confirmPassword) return setError('Passwords do not match.');
    setBusy(true);
    try { await api.post('/auth/reset-password', { resetToken: form.resetToken, password: form.newPassword }); setNotice('Password reset successfully. You can now sign in.'); setForm((current) => ({ ...current, password: '', code: '', newPassword: '', confirmPassword: '' })); setStep('password'); } catch (requestError) { const message = requestError.response?.data?.error || 'Unable to reset password.'; setError(message); if (requestError.response?.status === 401 && message === 'Reset session expired. Request a new OTP.') { setForm((current) => ({ ...current, resetToken: '', code: '', newPassword: '', confirmPassword: '' }));     setOtpDeadline(0); setStep('resetOtp'); } } finally { setBusy(false); }
  }

  const backToPassword = () => { setError(''); setNotice(''); setOtpDeadline(0); setStep('password'); };
  const minutes = String(Math.floor(secondsLeft / 60)).padStart(2, '0'); const seconds = String(secondsLeft % 60).padStart(2, '0');
  return (
    <div className="min-h-screen bg-[#0d4f98] text-white">
      <div className="grid min-h-screen lg:grid-cols-[1.05fr_0.95fr]">
        <section className="relative hidden overflow-hidden p-10 lg:flex lg:flex-col lg:justify-between">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(125,211,252,0.2),transparent_32%),linear-gradient(135deg,#0d4f98,#0b478a)]" />
          <div className="relative z-10">
            <BrandLogo className="scale-110 origin-left" />
          </div>
          <div className="relative z-10 max-w-xl pb-10">
            <p className="mb-5 text-xs font-bold uppercase tracking-[0.22em] text-teal-200">INONI School Platform</p>
            <h1 className="font-display text-5xl font-bold leading-[1.08] tracking-tight">One calm place to run your school.</h1>
            <p className="mt-6 max-w-md text-sm leading-7 text-blue-100">Students, teachers, families and school operations connected with clarity and care.</p>
          </div>
          <p className="relative z-10 text-[11px] text-blue-200">© 2026 INONI · FKAMS</p>
        </section>
        <section className="flex min-h-screen items-center justify-center px-5 py-8 sm:px-10">
          <div className="w-full max-w-md">
            <div className="mb-7 flex items-center justify-between sm:mb-9 lg:justify-end">
              <BrandLogo className="lg:hidden" />
              <LanguageSwitcher language={language} onChange={onLanguageChange} light />
            </div>
            <div className="rounded-3xl border border-white bg-white p-6 text-slate-800 shadow-2xl shadow-blue-950/20 sm:p-8">
              <LockKeyhole className="text-blue-700" size={24} />
              <h2 className="mt-5 font-display text-2xl font-bold text-[#17345e]">{step === 'password' ? 'Welcome back' : step === 'forgot' ? 'Reset password' : step === 'newPassword' ? 'Create new password' : 'Verify your code'}</h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">{step === 'password' ? 'Sign in to your secure school workspace.' : step === 'forgot' ? 'Enter your account email or username. We will send a password reset code.' : step === 'newPassword' ? 'Your OTP was accepted. Choose a strong password.' : step === 'resetOtp' ? 'The code expires after two minutes for password recovery.' : 'Enter the verification code sent for sign-in.'}</p>
              {notice && <p className="mt-5 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-xs text-teal-800">{notice}</p>}
              {error && <p className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">{error}</p>}
              {step === 'password' && <form onSubmit={submitPassword} className="mt-7 grid gap-4">
                <Input label="Email, phone number or student admission code" value={form.identifier} onChange={update('identifier')} labelSize="text-sm" />
                <label className="grid gap-2 text-sm font-semibold text-slate-700">Password
                  <div className="relative">
                    <input type={showPassword ? 'text' : 'password'} value={form.password} onChange={update('password')} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 pr-11 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-100" />
                    <button type="button" onClick={() => setShowPassword((value) => !value)} className="absolute right-3 top-3 text-slate-400">{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button>
                  </div>
                </label>
                <button disabled={busy} className="mt-2 flex items-center justify-center gap-2 rounded-xl bg-teal-300 px-4 py-3.5 text-xs font-extrabold text-[#10333d] disabled:opacity-50">{busy ? 'Signing in...' : 'Sign in'} <ArrowRight size={16} /></button>
                <button type="button" onClick={() => { setError(''); setNotice(''); setStep('forgot'); }} className="text-xs font-semibold text-blue-700 hover:text-blue-900">Forgot password?</button>
              </form>}
              {step === 'forgot' && <form onSubmit={requestReset} className="mt-7 grid gap-4">
                <Input label="Email or username" value={form.identifier} onChange={update('identifier')} />
                <button disabled={busy} className="rounded-xl bg-teal-300 px-4 py-3.5 text-xs font-extrabold text-[#10333d] disabled:opacity-50">{busy ? 'Sending code...' : 'Send OTP'}</button>
                <button type="button" onClick={backToPassword} className="text-xs font-semibold text-slate-600 hover:text-blue-800">Back to sign in</button>
              </form>}
              {(step === 'otp' || step === 'resetOtp') && <form onSubmit={step === 'otp' ? submitOtp : verifyReset} className="mt-7 grid gap-4">
                <Input label="Six-digit OTP" value={form.code} onChange={update('code')} inputMode="numeric" maxLength={6} />
                <p className={`text-center text-xs ${secondsLeft ? 'text-blue-700' : 'text-rose-600'}`}>{secondsLeft ? `Time remaining: ${minutes}:${seconds}` : 'This code has expired.'}</p>
                <button disabled={busy || !secondsLeft} className="rounded-xl bg-teal-300 px-4 py-3.5 text-xs font-extrabold text-[#10333d] disabled:opacity-50">{busy ? 'Verifying...' : 'Verify OTP'}</button>
                <button type="button" disabled={busy} onClick={step === 'otp' ? resendLogin : resendReset} className="text-xs font-semibold text-blue-700 hover:text-blue-900 disabled:opacity-50">Resend OTP</button>
                <button type="button" onClick={step === 'otp' ? backToPassword : () => setStep('forgot')} className="text-xs font-semibold text-slate-600 hover:text-blue-800">Back</button>
              </form>}
              {step === 'newPassword' && <form onSubmit={savePassword} className="mt-7 grid gap-4">
                <Input label="New password" type="password" value={form.newPassword} onChange={update('newPassword')} />
                <Input label="Confirm new password" type="password" value={form.confirmPassword} onChange={update('confirmPassword')} />
                <button disabled={busy} className="rounded-xl bg-teal-300 px-4 py-3.5 text-xs font-extrabold text-[#10333d] disabled:opacity-50">{busy ? 'Saving...' : 'Reset password'}</button>
              </form>}
              <button onClick={onBackToPublic} className="mt-6 text-xs font-semibold text-slate-500 hover:text-blue-800">Back to public site</button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function Input({ label, value, onChange, type = 'text', inputMode, maxLength, labelSize = 'text-xs' }) { return <label className={`grid gap-2 ${labelSize} font-semibold text-slate-700`}>{label === 'Username or email' ? 'Email or student admission code' : label}<input required value={value} onChange={onChange} type={type} inputMode={inputMode} maxLength={maxLength} className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-100" /></label>; }
