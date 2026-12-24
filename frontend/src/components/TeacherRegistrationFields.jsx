const inputClass = 'w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-cyan-600';

export default function TeacherRegistrationFields({ form, update }) {
    return <>
        <label className="grid gap-2 text-sm font-semibold text-slate-600">
            Full name
            <input required maxLength={120} value={form.fullName} onChange={update('fullName')} className={inputClass} />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-slate-600">
            Username (optional)
            <input minLength={3} maxLength={60} pattern="[A-Za-z0-9._\-]{3,60}" value={form.username} onChange={update('username')} className={inputClass} />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-slate-600">
            Email
            <input required maxLength={190} type="email" value={form.email} onChange={update('email')} className={inputClass} />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-slate-600">
            Phone
            <input maxLength={30} value={form.phone} onChange={update('phone')} className={inputClass} />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-slate-600">
            Password
            <input required minLength={8} type="password" value={form.password} onChange={update('password')} className={inputClass} />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-slate-600">
            Confirm password
            <input required minLength={8} type="password" value={form.repassword} onChange={update('repassword')} className={inputClass} />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-slate-600">
            Gender
            <select required value={form.gender} onChange={update('gender')} className={inputClass}>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
            </select>
        </label>
        <label className="grid gap-2 text-sm font-semibold text-slate-600">
            Birthday
            <input required type="date" value={form.birthday} onChange={update('birthday')} className={inputClass} />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-slate-600">
            Diploma storage key (optional)
            <input maxLength={255} value={form.diplomaKey} onChange={update('diplomaKey')} className={inputClass} />
        </label>
        <p className="text-xs text-slate-500 sm:col-span-2 lg:col-span-3">The employee number is assigned automatically after registration.</p>
    </>;
}
