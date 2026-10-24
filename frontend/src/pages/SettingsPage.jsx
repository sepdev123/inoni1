import { useState } from 'react';
import { Activity, AlertCircle, ArrowLeft, Camera, CheckCircle2, KeyRound, Moon, Phone, Save, Shield, Sun, Upload, User } from 'lucide-react';
import api, { API_ORIGIN } from '../lib/api';

export default function SettingsPage({ user, t, colorMode = 'system', onColorModeChange, onNavigate, onBack, onUserUpdated }) {
    const [form, setForm] = useState({
        fullName: user?.name || '',
        phone: user?.phone || '',
        currentPassword: '',
        newPassword: '',
        confirmPassword: ''
    });
    const [status, setStatus] = useState(null);
    const [saving, setSaving] = useState(false);

    const uploadPhoto = async (event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        setStatus(null);
        const data = new FormData();
        data.append('photo', file);
        try {
            const { data: response } = await api.post('/auth/profile/photo-upload', data, { headers: { 'Content-Type': 'multipart/form-data' } });
            onUserUpdated({ ...user, photoKey: response.photoKey });
            setStatus({ type: 'success', text: response.message });
        } catch (error) {
            setStatus({ type: 'error', text: error.response?.data?.error || 'Unable to upload your photo.' });
        }
    };

    const update = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
    const photoUrl = user?.photoKey || user?.photoUrl;
    const photoSrc = photoUrl && (photoUrl.startsWith('http://') || photoUrl.startsWith('https://') ? photoUrl : `${API_ORIGIN}/${photoUrl.replace(/^\//, '')}`);
    const initials = form.fullName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'FK';

    const submit = async (event) => {
        event.preventDefault();
        setStatus(null);
        if (!form.fullName.trim()) return setStatus({ type: 'error', text: 'Full name is required.' });
        if (form.newPassword && form.newPassword !== form.confirmPassword) return setStatus({ type: 'error', text: 'New passwords do not match.' });
        setSaving(true);
        try {
            const { data } = await api.patch('/auth/profile', {
                fullName: form.fullName,
                phone: form.phone,
                currentPassword: form.currentPassword,
                newPassword: form.newPassword
            });
            onUserUpdated(data.user);
            setForm((current) => ({ ...current, currentPassword: '', newPassword: '', confirmPassword: '' }));
            setStatus({ type: 'success', text: data.message });
        } catch (error) {
            setStatus({ type: 'error', text: error.response?.data?.error || 'Unable to update your profile.' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="account-settings-page mx-auto max-w-5xl space-y-6">
            <button onClick={onBack} className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-cyan-800 transition hover:text-cyan-950"><ArrowLeft size={17} />{t.overview}</button>
            <section className="account-settings-hero relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] p-6 text-white shadow-xl sm:p-8">
                <div className="pointer-events-none absolute -right-12 -top-16 h-60 w-60 rounded-full border-[36px] border-white/5" />
                <div className="relative flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-4 sm:gap-5">
                        <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-2xl border border-white/20 bg-white/10 text-xl font-bold text-teal-100 sm:h-20 sm:w-20 sm:rounded-3xl">
                            {photoSrc ? <img src={photoSrc} alt={`${form.fullName} profile`} className="h-full w-full object-cover" /> : initials}
                        </div>
                        <div><p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-200">{t.app}</p><h1 className="mt-2 font-display text-3xl font-bold text-white sm:text-4xl">Account settings</h1><p className="mt-2 text-sm leading-6 text-slate-200">Update your personal details, profile photo and account security.</p></div>
                    </div>
                    <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-sm font-bold capitalize text-teal-100"><Shield size={16} />{user?.role?.replaceAll('_', ' ') || 'Account'}</span>
                </div>
            </section>
            {status && <div role="status" className={`flex items-center gap-3 rounded-2xl border px-4 py-4 text-sm font-semibold ${status.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>{status.type === 'success' ? <CheckCircle2 size={19} /> : <AlertCircle size={19} />}{status.text}</div>}
            <form onSubmit={submit} className="space-y-5">
                <section className="account-settings-section account-settings-section--profile">
                    <SectionHeading icon={User} title="Personal information" description="Keep your contact details up to date." />
                    <div className="mt-6 grid gap-4 sm:grid-cols-2"><Field label="Full name" value={form.fullName} onChange={update('fullName')} required /><Field label="Phone number" value={form.phone} onChange={update('phone')} icon={Phone} /><ReadOnly label="Email address" value={user?.email} /><ReadOnly label="Account role" value={user?.role} icon={Shield} /></div>
                    <div className="account-settings-photo mt-6">
                        <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white text-lg font-bold text-cyan-800 shadow-sm">{photoSrc ? <img src={photoSrc} alt="" className="h-full w-full object-cover" /> : initials}</div>
                        <div className="min-w-0 flex-1"><p className="font-bold text-slate-800">Profile photo</p><p className="mt-1 text-sm text-slate-500">Choose an image from your device or take a new one.</p></div>
                        <label className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-cyan-700 px-4 py-3 text-sm font-bold text-white transition hover:bg-cyan-800"><Upload size={16} />Upload photo<input type="file" accept="image/*" onChange={uploadPhoto} className="sr-only" /></label>
                        <label className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-cyan-200 bg-white px-4 py-3 text-sm font-bold text-cyan-800 transition hover:bg-cyan-50"><Camera size={16} />Use camera<input type="file" accept="image/*" capture="user" onChange={uploadPhoto} className="sr-only" /></label>
                    </div>
                </section>
                <section className="account-settings-section account-settings-section--security">
                    <SectionHeading icon={KeyRound} title="Change password" description="Leave these fields empty if you do not want to change your password." />
                    <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"><Field label="Current password" type="password" autoComplete="current-password" value={form.currentPassword} onChange={update('currentPassword')} /><Field label="New password" type="password" autoComplete="new-password" value={form.newPassword} onChange={update('newPassword')} minLength={8} /><Field label="Confirm new password" type="password" autoComplete="new-password" value={form.confirmPassword} onChange={update('confirmPassword')} minLength={8} /></div>
                    <p className="mt-4 flex items-start gap-2 text-sm text-slate-500"><Shield size={16} className="mt-0.5 shrink-0 text-cyan-700" />Use at least 8 characters for a new password.</p>
                </section>
                <section className="account-settings-section account-settings-section--appearance">
                    <SectionHeading icon={Moon} title="Appearance" description="Choose how FKAMS should look on this device." />
                    <div className="mt-6 grid gap-3 sm:grid-cols-3">{[['light', 'Light', Sun, 'A bright, clear workspace'], ['dark', 'Dark', Moon, 'A darker, low-light view'], ['system', 'System', Shield, 'Follow your device setting']].map(([value, label, Icon, description]) => <button type="button" key={value} aria-pressed={colorMode === value} onClick={() => onColorModeChange?.(value)} className={`account-settings-mode ${colorMode === value ? 'account-settings-mode--selected' : ''}`}><span className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-cyan-50 text-cyan-800"><Icon size={18} /></span><span className="text-left"><span className="block font-bold">{label}</span><span className="mt-1 block text-xs font-normal text-slate-500">{description}</span></span></span><span className={`account-settings-radio ${colorMode === value ? 'account-settings-radio--selected' : ''}`} /></button>)}</div>
                </section>
                {['teacher', 'dos', 'admin'].includes(user?.role) && <section className="account-settings-section account-settings-section--audit"><div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center"><SectionHeading icon={Activity} title="Account activity" description="Review weekly logins, active users, login times and logout times." /><button type="button" onClick={() => onNavigate?.('audit')} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white transition hover:bg-emerald-800"><Activity size={17} />Open audit</button></div></section>}
                <div className="account-settings-savebar"><p className="text-sm text-slate-500">Remember to save your personal detail changes.</p><button disabled={saving} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#1d7b91] px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#155f70] disabled:cursor-not-allowed disabled:opacity-50"><Save size={17} />{saving ? 'Saving...' : 'Save changes'}</button></div>
            </form>
        </div>
    );
}

function Field({ label, icon: Icon, ...props }) {
    return <label className="block text-xs font-bold text-slate-600">{label}<span className="relative mt-2 block">{Icon && <Icon size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />}<input {...props} className={`w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal outline-none focus:border-cyan-600 ${Icon ? 'pl-10' : ''}`} /></span></label>;
}

function ReadOnly({ label, value, icon: Icon }) {
    return <div><label className="text-xs font-bold text-slate-600">{label}</label><p className="mt-2 flex items-center gap-2 rounded-xl bg-slate-50 px-4 py-3 text-sm capitalize text-slate-500">{Icon && <Icon size={15} />}{value || '-'}</p></div>;
}

function SectionHeading({ icon: Icon, title, description }) {
    return <div className="flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-cyan-50 text-cyan-800"><Icon size={20} /></span><span><h2 className="font-display text-lg font-bold text-slate-900">{title}</h2><p className="mt-1 text-sm leading-5 text-slate-500">{description}</p></span></div>;
}
