import { useState } from 'react';
import { CheckCircle2, GraduationCap, UserPlus } from 'lucide-react';
import api from '../lib/api';
import TeacherRegistrationFields from '../components/TeacherRegistrationFields';
import { buildTeacherRegistrationPayload } from '../lib/teacherRegistration';
import PublicApplicationForm from './clientView/PublicApplicationForm';

const initial = { fullName: '', username: '', email: '', phone: '', gender: 'other', birthday: '', password: '', repassword: '', diplomaKey: '' };

export default function RegistrationPage({ onBack, user }) {
    const [type, setType] = useState('student');
    const [form, setForm] = useState(initial);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');

    const update = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
    const submit = async (event) => {
        event.preventDefault(); setError(''); setMessage('');
        if (form.password !== form.repassword) return setError('Passwords do not match.');
        try {
            const { data } = await api.post('/teachers/register', buildTeacherRegistrationPayload(form));
            setMessage(`${data.message} ${data.employeeNumber ? `Employee number: ${data.employeeNumber}` : ''} ${data.username ? `Username: ${data.username}` : ''}`); setForm(initial);
        } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to register record.'); }
    };

    return <div className="mx-auto max-w-4xl space-y-6">
        <button onClick={onBack} className="text-xs font-bold text-cyan-700">← Back to dashboard</button>
        <section className="rounded-3xl bg-[#17333d] p-6 text-white sm:p-8"><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-teal-200">DOS registration</p><h1 className="mt-2 font-display text-2xl font-bold">Register a student or teacher</h1><p className="mt-2 text-sm text-slate-300">Student applications are reviewed before an account is created. Teacher registration uses the same form as Add Department.</p></section>
        <div className="flex gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm"><button onClick={() => setType('student')} className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-3 text-xs font-bold ${type === 'student' ? 'bg-cyan-700 text-white' : 'text-slate-500'}`}><GraduationCap size={16} /> Student</button><button onClick={() => setType('teacher')} className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-3 text-xs font-bold ${type === 'teacher' ? 'bg-cyan-700 text-white' : 'text-slate-500'}`}><UserPlus size={16} /> Teacher</button></div>
        {type === 'student'
            ? user?.schoolId
                ? <PublicApplicationForm schoolId={user.schoolId} />
                : <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">This account must be assigned to a school before student applications can be submitted.</div>
            : <>
                {message && <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-xs text-emerald-700"><CheckCircle2 size={16} />{message}</div>}
                {error && <div className="rounded-xl bg-rose-50 px-4 py-3 text-xs text-rose-700">{error}</div>}
                <form onSubmit={submit} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2 sm:p-7">
                    <TeacherRegistrationFields form={form} update={update} />
                    <button className="rounded-xl bg-cyan-700 px-4 py-3 text-sm font-bold text-white sm:col-span-2 lg:col-span-3">Register teacher</button>
                </form>
            </>}
    </div>;
}
