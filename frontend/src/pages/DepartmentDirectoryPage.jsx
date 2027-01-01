import { useEffect, useState } from 'react';
import { CalendarDays, CheckCircle2, Eye, GraduationCap, House, IdCard, ImagePlus, Mail, MapPin, Pencil, Phone, Printer, School, Search, ShieldCheck, Trash2, UserPlus, UsersRound, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import api from '../lib/api';
import PublicApplicationForm from './clientView/PublicApplicationForm';
import TeacherRegistrationFields from '../components/TeacherRegistrationFields';
import TablePaginationControls from '../components/TablePagination';
import useTablePagination from '../components/useTablePagination';
import roleDisplayName from '../lib/roleDisplayName';
import { buildTeacherRegistrationPayload } from '../lib/teacherRegistration';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const roles = ['school_admin', 'dos', 'teacher', 'doctor', 'parent', 'student', 'accountant', 'librarian', 'security_guard'];
const roleMeta = {
    school_admin: { label: 'Headteachers', tone: 'bg-slate-100 text-slate-700' },
    dos: { label: 'Directors of studies', tone: 'bg-amber-50 text-amber-700' },
    teacher: { label: 'Teachers', tone: 'bg-violet-50 text-violet-700' },
    doctor: { label: 'Doctors / health workers', tone: 'bg-cyan-50 text-cyan-700' },
    parent: { label: 'Parents & guardians', tone: 'bg-emerald-50 text-emerald-700' },
    student: { label: 'Students', tone: 'bg-cyan-50 text-cyan-700' },
    accountant: { label: 'Accountants', tone: 'bg-orange-50 text-orange-700' },
    librarian: { label: 'Librarians', tone: 'bg-blue-50 text-blue-700' },
    security_guard: { label: 'Security team', tone: 'bg-teal-50 text-teal-700' },
};
const emptyForm = { role: 'dos', fullName: '', username: '', email: '', phone: '', password: '', repassword: '', admissionNumber: '', parentRole: '', isPrimary: false, nationalId: '', province: '', district: '', sector: '', cell: '', village: '', className: '', parentPhone: '', gender: 'other', birthday: '', dateOfBirth: '', classOptions: [], photoKey: '', employeeNumber: '', diplomaKey: '' };

export default function DepartmentDirectoryPage({ user, onBack, initialPage = 'add-department-overview' }) {
    const availableRoles = roles.filter((role) => role !== 'school_admin' || ['school_admin', 'school_director', 'super_admin'].includes(user?.role));
    const viewRoles = availableRoles;
    const [people, setPeople] = useState([]); const [form, setForm] = useState(() => ({ ...emptyForm })); const [editing, setEditing] = useState(null); const [filter, setFilter] = useState('all'); const [selectedRole, setSelectedRole] = useState(null); const [search, setSearch] = useState(''); const [loading, setLoading] = useState(true); const [saving, setSaving] = useState(false); const [notice, setNotice] = useState({ type: '', text: '' });
    const [parentStudent, setParentStudent] = useState(null);
    const [parentSlots, setParentSlots] = useState([]);
    const [parentLoading, setParentLoading] = useState(false);
    const [detail, setDetail] = useState(null);
    const load = () => { setLoading(true); api.get('/users').then(({ data }) => setPeople(data.users || [])).catch((error) => setNotice({ type: 'error', text: error.response?.data?.error || 'Unable to load people.' })).finally(() => setLoading(false)); };
    useEffect(() => { void Promise.resolve().then(() => { load(); api.get('/classes?current=true').then(({ data }) => setForm((current) => ({ ...current, classOptions: data.classes || [] }))).catch(() => setNotice({ type: 'error', text: 'Unable to load classes for the active academic year.' })); }); }, []);
    const update = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
    const reset = () => { setEditing(null); setForm({ ...emptyForm, classOptions: form.classOptions || [] }); };
    const viewRole = (role) => { setSelectedRole(role); setSearch(''); };
    const startAdd = (role) => { if (!availableRoles.includes(role)) { setNotice({ type: 'error', text: 'You do not have permission to create this role.' }); return; } setSelectedRole(null); setFilter('all'); setEditing(null); setForm({ ...emptyForm, role, classOptions: form.classOptions || [] }); window.scrollTo({ top: 0, behavior: 'smooth' }); };
    const edit = (person) => { setSelectedRole(null); setDetail({ person, mode: 'edit' }); setEditing(person); setForm({ ...emptyForm, role: person.role, fullName: person.fullName || '', username: person.username || '', email: person.email || '', phone: person.phone || '', admissionNumber: person.admissionNumber || '', className: person.className || '', parentPhone: person.parentPhone || '', gender: person.gender || person.teacherGender || person.parentGender || 'other', birthday: person.birthday || person.teacherBirthday ? String(person.birthday || person.teacherBirthday).slice(0, 10) : '', dateOfBirth: person.dateOfBirth ? String(person.dateOfBirth).slice(0, 10) : '', guardianType: person.guardianType || '', motherName: person.motherName || '', motherPhone: person.motherPhone || '', motherEmail: person.motherEmail || '', fatherName: person.fatherName || '', fatherPhone: person.fatherPhone || '', fatherEmail: person.fatherEmail || '', guardianName: person.guardianName || '', guardianPhone: person.guardianPhone || '', guardianEmail: person.guardianEmail || '', parentEmail: person.parentEmail || '', primaryParentRole: person.primaryParentRole || '', province: person.province || person.parentProvince || '', district: person.district || person.parentDistrict || '', sector: person.sector || person.parentSector || '', cell: person.cell || person.parentCell || '', village: person.village || person.parentVillage || '', previousSchool: person.previousSchool || '', academicYear: person.academicYear || '', classOptions: form.classOptions || [], employeeNumber: person.employeeNumber || person.profileEmployeeNumber || '', diplomaKey: person.diplomaKey || '', photoKey: person.photoKey || '' }); };
    const viewPerson = (person) => { setSelectedRole(null); setDetail({ person, mode: 'view' }); };
    const closeDetail = () => { setDetail(null); setEditing(null); setForm({ ...emptyForm, classOptions: form.classOptions || [] }); };
    const loadParentPrefill = async () => {
        if (!form.admissionNumber.trim()) return setNotice({ type: 'error', text: 'Enter the student admission number.' });
        setParentLoading(true);
        try {
            const { data } = await api.post('/parents/prefill', { admissionNumber: form.admissionNumber.trim() });
            setParentStudent(data.student);
            setParentSlots(data.slots || []);
            setNotice({ type: '', text: '' });
        } catch (error) {
            setParentStudent(null); setParentSlots([]);
            setNotice({ type: 'error', text: error.response?.data?.error || 'Unable to load parent details.' });
        } finally { setParentLoading(false); }
    };
    const chooseParentSlot = (slot) => setForm((current) => ({ ...current, parentRole: slot.role, isPrimary: Boolean(slot.primary), fullName: slot.name || '', email: slot.email || '', phone: slot.phone || '' }));
    const submit = async (event) => {
        event.preventDefault(); setNotice({ type: '', text: '' });
        if (!editing && form.role === 'student') {
            setNotice({ type: 'error', text: 'Student registrations must use the admissions application form.' });
            return;
        }
        if (!editing && form.password !== form.repassword) return setNotice({ type: 'error', text: 'Passwords do not match.' });
        setSaving(true);
        try {
            if (form.role === 'parent' && !editing) {
                await api.post('/parents/link', { admissionNumber: form.admissionNumber, parentRole: form.parentRole, fullName: form.fullName, email: form.email, phone: form.phone, password: form.password, isPrimary: form.isPrimary, nationalId: form.nationalId, province: form.province, district: form.district, sector: form.sector, cell: form.cell, village: form.village });
                setNotice({ type: 'success', text: 'Parent account linked successfully.' });
            } else if (editing) {
                if (form.role === 'student' && editing.profileId) {
                    await api.patch(`/dos/students/${editing.profileId}/profile`, {
                        fullName: form.fullName,
                        email: form.email,
                        phone: form.phone,
                        admissionNumber: form.admissionNumber,
                        gender: form.gender,
                        birthday: form.birthday,
                        dateOfBirth: form.dateOfBirth,
                        academicYear: form.academicYear,
                        className: form.className,
                        parentPhone: form.parentPhone,
                        photoKey: form.photoKey,
                        parentEmail: form.parentEmail,
                        guardianType: form.guardianType,
                        motherName: form.motherName,
                        motherPhone: form.motherPhone,
                        motherEmail: form.motherEmail,
                        fatherName: form.fatherName,
                        fatherPhone: form.fatherPhone,
                        fatherEmail: form.fatherEmail,
                        guardianName: form.guardianName,
                        guardianPhone: form.guardianPhone,
                        guardianEmail: form.guardianEmail,
                        primaryParentRole: form.primaryParentRole,
                        province: form.province,
                        district: form.district,
                        sector: form.sector,
                        cell: form.cell,
                        village: form.village,
                        previousSchool: form.previousSchool,
                    });
                } else await api.patch(`/users/${editing.id}`, { fullName: form.fullName, email: form.email, phone: form.phone, ...(form.password ? { password: form.password } : {}) });
                if (form.role === 'teacher') {
                    await api.patch(`/teachers/${editing.id}/profile`, { gender: form.gender, birthday: form.birthday, diplomaKey: form.diplomaKey, employeeNumber: form.employeeNumber });
                }
                setNotice({ type: 'success', text: 'Person updated successfully.' });
            } else {
                const endpoint = form.role === 'teacher' ? '/teachers/register' : '/users';
                const payload = form.role === 'teacher' ? buildTeacherRegistrationPayload(form) : { fullName: form.fullName, username: form.username, email: form.email, phone: form.phone, password: form.password, role: form.role };
                await api.post(endpoint, payload); setNotice({ type: 'success', text: `${roleDisplayName(form.role)} account created successfully.` });
            }
            setParentStudent(null); setParentSlots([]); reset(); load();
        } catch (error) { setNotice({ type: 'error', text: error.response?.data?.error || 'Unable to save this person.' }); } finally { setSaving(false); }
    };
    const remove = async (person) => { if (person.id === user?.id) return setNotice({ type: 'error', text: 'You cannot delete your own admin account.' }); if (!window.confirm(`Delete ${person.fullName}'s account?`)) return; try { await api.delete(`/users/${person.id}`); setNotice({ type: 'success', text: 'Person deleted successfully.' }); load(); } catch (error) { setNotice({ type: 'error', text: error.response?.data?.error || 'Unable to delete this person.' }); } };
    const visible = people.filter((person) => (user?.role !== 'school_admin' || person.role !== 'school_director') && (filter === 'all' || person.role === filter) && `${person.fullName} ${person.email} ${person.username}`.toLowerCase().includes(search.toLowerCase()));
    const peoplePagination = useTablePagination(visible.length);
    const visiblePeople = visible.slice(peoplePagination.startIndex, peoplePagination.endIndex);
    const pageMode = initialPage === 'add-department-register'
        ? 'register'
        : initialPage === 'add-department-directory'
            ? 'directory'
            : 'overview';
    const chartColors = ['#0891b2', '#8b5cf6', '#f59e0b', '#10b981', '#ef4444', '#6366f1', '#ec4899', '#64748b', '#14b8a6'];
    const roleChartData = viewRoles.map((role) => ({
        name: roleDisplayName(role),
        records: people.filter((person) => person.role === role).length,
    }));
    const activePeople = people.filter((person) => person.isActive === true || person.isActive === 1 || person.isActive === '1').length;
    const inactivePeople = Math.max(0, people.length - activePeople);
    if (detail) return <DepartmentPersonDetail detail={detail} form={form} setForm={setForm} onClose={closeDetail} onEdit={() => edit(detail.person)} onSaved={() => { closeDetail(); load(); }} />;
    if (selectedRole) return <RoleDetailPage role={selectedRole} people={people} loading={loading} search={search} onSearch={setSearch} onBack={() => setSelectedRole(null)} canAdd={availableRoles.includes(selectedRole)} onAdd={() => startAdd(selectedRole)} onView={viewPerson} onEdit={edit} onDelete={remove} />;
    return <div className="space-y-7" id="department-directory"><button onClick={onBack} className="text-sm font-bold text-cyan-700 hover:text-cyan-900">← Back to dashboard</button><section className="rounded-3xl bg-[#17333d] p-7 text-white shadow-xl shadow-cyan-950/10 sm:p-10"><div className="flex items-start justify-between gap-6"><div><p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-200">School administration · full privilege</p><h1 className="mt-3 font-display text-3xl font-bold sm:text-4xl">{pageMode === 'register' ? 'Add Department' : pageMode === 'directory' ? 'Department records' : 'Department overview'}</h1><p className="mt-4 max-w-2xl text-base leading-7 text-slate-300">{pageMode === 'register' ? 'Create accounts and assign department roles.' : pageMode === 'directory' ? 'Review and manage registered department records.' : 'See department analytics and account status.'}</p></div><ShieldCheck className="hidden text-teal-300 sm:block" size={34} /></div></section>{notice.text && <div role="status" className={`flex items-center gap-3 rounded-xl px-5 py-4 text-sm ${notice.type === 'error' ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>{notice.type === 'error' ? <X size={19} /> : <CheckCircle2 size={19} />}{notice.text}</div>} {pageMode === 'overview' && <section className="department-role-grid grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{viewRoles.map((role, index) => { const meta = roleMeta[role]; const tone = ['blue', 'orange', 'purple'][index % 3]; const count = people.filter((person) => person.role === role).length; return <button key={role} onClick={() => viewRole(role)} className={`department-role-card department-role-card--${tone} ${filter === role ? 'ring-2 ring-cyan-500' : ''}`}><div className="flex items-start justify-between gap-3"><span className={`rounded-xl px-3 py-2 text-xs font-extrabold capitalize ${meta.tone}`}>{roleDisplayName(role)}</span><Eye size={19} className="text-slate-400" /></div><strong className="mt-5 block text-base font-bold text-slate-800">{meta.label}</strong><span className="mt-2 block text-sm text-slate-500">{count} {count === 1 ? 'person' : 'people'} registered</span></button>; })}</section>} {pageMode === 'overview' && <DepartmentOverviewCharts people={people} roleChartData={roleChartData} activePeople={activePeople} inactivePeople={inactivePeople} colors={chartColors} />} {pageMode === 'register' && form.role === 'student' && !editing && <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7"><button type="button" onClick={() => setForm((current) => ({ ...current, role: 'dos' }))} className="text-sm font-bold text-cyan-700">← Back to account registration</button>{user?.schoolId ? <PublicApplicationForm schoolId={user.schoolId} /> : <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">This account must be assigned to a school before student applications can be submitted.</div>}</section>} {pageMode === 'register' && !(form.role === 'student' && !editing) && <section className="register-person-panel rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <div className="register-person-heading">
        <div className="flex items-start gap-4">
          <span className="register-person-mark"><UserPlus size={21} /></span>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-700">{editing ? 'Account settings' : 'New account'}</p>
            <h2 className="mt-1 font-display text-2xl font-bold text-slate-800">{editing ? 'Edit person' : 'Register a person'}</h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">Create or update accounts for staff, families and students.</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className={`register-role-badge ${roleMeta[form.role]?.tone || roleMeta.school_admin.tone}`}>{roleMeta[form.role]?.label || form.role}</span>
          {editing && <button type="button" onClick={reset} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-bold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"><X size={16} /> Cancel</button>}
        </div>
      </div>
      <form onSubmit={submit} className="register-person-form mt-7 grid gap-x-5 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
        <label className="register-role-field grid gap-2 text-sm font-semibold text-slate-700">
          Department role
          <select disabled={Boolean(editing)} value={form.role} onChange={update('role')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-cyan-600 disabled:bg-slate-50">
            {availableRoles.map((role) => <option key={role} value={role}>{roleDisplayName(role)}</option>)}
          </select>
          <span className="text-[11px] font-normal leading-5 text-slate-500">{editing ? 'The account role cannot be changed while editing.' : 'Choose the access level for this new account.'}</span>
        </label>
        <label className="grid gap-2 text-sm font-semibold text-slate-700">
          Employee number
          <input readOnly value="Assigned automatically" className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500" />
        </label>
        {form.role === 'teacher' && !editing ? <TeacherRegistrationFields form={form} update={update} /> : form.role === 'parent' && !editing ? <>
          <label className="grid gap-2 text-sm font-semibold text-slate-600">Student admission number<input required value={form.admissionNumber} onChange={update('admissionNumber')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>
          <button type="button" onClick={loadParentPrefill} disabled={parentLoading} className="self-end rounded-xl border border-cyan-200 px-4 py-3 text-sm font-bold text-cyan-700 disabled:opacity-50">{parentLoading ? 'Loading...' : 'Load parent details'}</button>
          {parentStudent && <p className="sm:col-span-2 lg:col-span-3 rounded-xl bg-cyan-50 px-4 py-3 text-sm text-cyan-900">Student: <b>{parentStudent.fullName}</b> ({parentStudent.admissionNumber})</p>}
          {parentSlots.length > 0 && <div className="grid gap-2 sm:col-span-2 lg:col-span-3 sm:grid-cols-3">{parentSlots.map((slot) => <button type="button" key={slot.role} disabled={slot.linked} onClick={() => chooseParentSlot(slot)} className={`rounded-xl border p-3 text-left text-sm ${form.parentRole === slot.role ? 'border-cyan-600 bg-cyan-50' : 'border-slate-200'} disabled:opacity-50`}><b className="capitalize">{slot.role}</b>{slot.primary ? ' · Primary' : ''}<span className="block text-xs text-slate-500">{slot.linked ? 'Already linked' : slot.name || 'No application name'}</span></button>)}</div>}
          {form.parentRole && <>
            <label className="grid gap-2 text-sm font-semibold text-slate-600">Parent/guardian name<input required value={form.fullName} onChange={update('fullName')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>
            <label className="grid gap-2 text-sm font-semibold text-slate-600">Email<input type="email" value={form.email} onChange={update('email')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>
            <label className="grid gap-2 text-sm font-semibold text-slate-600">Phone<input value={form.phone} onChange={update('phone')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>
            <label className="grid gap-2 text-sm font-semibold text-slate-600">National ID / Indangamuntu<input value={form.nationalId} onChange={update('nationalId')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>
            {['province', 'district', 'sector', 'cell', 'village'].map((key) => <label key={key} className="grid gap-2 text-sm font-semibold capitalize text-slate-600">{key}<input value={form[key]} onChange={update(key)} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>)}
            <label className="sm:col-span-2 lg:col-span-3 flex items-center gap-2 text-sm font-semibold text-slate-700"><input type="checkbox" checked={form.isPrimary} onChange={(event) => setForm((current) => ({ ...current, isPrimary: event.target.checked }))} />Primary parent/main contact (optional)</label>
            <label className="grid gap-2 text-sm font-semibold text-slate-600">Password<input required type="password" value={form.password} onChange={update('password')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>
            <label className="grid gap-2 text-sm font-semibold text-slate-600">Confirm password<input required type="password" value={form.repassword} onChange={update('repassword')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>
          </>}
        </> : <>
          {field('Full name', 'fullName', form, update, true)}
          {field('Username', 'username', form, update, true)}
          {field('Email', 'email', form, update, true, 'email')}
          {field('Phone', 'phone', form, update)}
          {field(editing ? 'New password (optional)' : 'Password', 'password', form, update, !editing, 'password')}
          {!editing && field('Confirm password', 'repassword', form, update, true, 'password')}
        </>}
        <div className="register-person-actions flex flex-wrap items-center justify-between gap-3 sm:col-span-2 lg:col-span-3">
          <p className="text-xs text-slate-500"><span className="font-bold text-rose-500">*</span> Required information</p>
          <button type="submit" disabled={saving} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#1d7b91] px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-[#155f70] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:ring-offset-2 disabled:translate-y-0 disabled:cursor-wait disabled:opacity-60">
            <UserPlus size={17} />{saving ? 'Saving...' : editing ? 'Save changes' : 'Register person'}
          </button>
        </div>
      </form>
      </section>}
      {(pageMode === 'directory') && <section className="department-directory-list rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-800">People directory</h2>
            <p className="mt-2 text-sm text-slate-500">View, edit and delete registered accounts in your school.</p>
          </div>
          <label className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 text-sm text-slate-400">
            <Search size={18} />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search people" className="w-full bg-transparent text-sm text-slate-700 outline-none sm:w-56" />
          </label>
        </div>
        <div className="mt-6 flex flex-wrap gap-2">
          <button onClick={() => setFilter('all')} className={`rounded-lg px-3 py-2 text-sm font-bold ${filter === 'all' ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600'}`}>All</button>
          {viewRoles.map((role) => <button key={role} onClick={() => setFilter(role)} className={`rounded-lg px-3 py-2 text-sm font-bold capitalize ${filter === role ? 'bg-cyan-700 text-white' : 'bg-slate-100 text-slate-600'}`}>{role}</button>)}
        </div>
        <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-4"><span className="block text-[9px] text-cyan-700">00</span>No.</th>
                <th className="px-5 py-4"><span className="block text-[9px] text-cyan-700">01</span>Person</th>
                <th className="px-5 py-4"><span className="block text-[9px] text-cyan-700">02</span>Username</th>
                <th className="px-5 py-4"><span className="block text-[9px] text-cyan-700">03</span>Role</th>
                <th className="px-5 py-4 text-right"><span className="block text-[9px] text-cyan-700">04</span>Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? <tr><td colSpan="5" className="px-5 py-12 text-center text-slate-400">Loading people...</td></tr> : visible.length ? visiblePeople.map((person, index) => <tr key={person.id} className="hover:bg-cyan-50/30">
                <td className="px-4 py-4"><span className="inline-grid h-8 min-w-8 place-items-center rounded-lg bg-slate-100 px-2 text-xs font-bold tabular-nums text-slate-600">{String(peoplePagination.startIndex + index + 1).padStart(2, '0')}</span></td>
                <td className="px-5 py-4 font-semibold text-slate-700">{person.fullName}<span className="mt-1 block text-xs font-normal text-slate-400">{person.email}</span></td>
                <td className="px-5 py-4 text-slate-500">{person.username}</td>
                <td className="px-5 py-4"><span className="rounded-full bg-cyan-50 px-3 py-1.5 text-xs font-bold capitalize text-cyan-700">{roleDisplayName(person.role)}</span></td>
                <td className="px-5 py-4"><div className="flex justify-end gap-2"><button onClick={() => viewPerson(person)} title={`View ${roleDisplayName(person.role)}`} aria-label={`View ${roleDisplayName(person.role)}`} className="rounded-lg p-2 text-cyan-700 hover:bg-cyan-50"><Eye size={18} /></button><button onClick={() => edit(person)} title="Edit" aria-label="Edit" className="rounded-lg p-2 text-amber-600 hover:bg-amber-50"><Pencil size={18} /></button><button onClick={() => remove(person)} title="Delete" aria-label="Delete" className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"><Trash2 size={18} /></button></div></td>
              </tr>) : <tr><td colSpan="5" className="px-5 py-12 text-center text-slate-400">No people match this view.</td></tr>}
            </tbody>
          </table>
        </div>
        {!loading && <TablePaginationControls pagination={peoplePagination} />}
      </section>}
    </div>;
}

function RoleDetailPage({ role, people, loading, search, onSearch, onBack, canAdd, onAdd, onView, onEdit, onDelete }) {
    const meta = roleMeta[role];
    const visible = people.filter((person) => person.role === role && `${person.fullName} ${person.email} ${person.username}`.toLowerCase().includes(search.toLowerCase()));
    const pagination = useTablePagination(visible.length);

    return <div className="printable-area space-y-7">
        <div className="print-header">
            <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 place-items-center rounded-lg bg-slate-100 text-slate-700"><GraduationCap size={25} /></span>
                <div><strong className="block">Forever King Academy · FKAMS</strong><span>Official {roleDisplayName(role)} directory</span></div>
            </div>
            <div className="print-qr"><QRCodeSVG value={window.location.origin} size={64} includeMargin bgColor="#ffffff" fgColor="#17333d" /><small>Scan for website</small></div>
        </div>
        <button onClick={onBack} className="no-print text-sm font-bold text-cyan-700 hover:text-cyan-900">← Back to Add Department</button>
        <section className="no-print flex flex-col justify-between gap-5 rounded-3xl bg-[#17333d] p-7 text-white shadow-xl shadow-cyan-950/10 sm:flex-row sm:items-center sm:p-10">
            <div>
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-200">Admin directory</p>
                <h1 className="mt-3 font-display text-3xl font-bold sm:text-4xl">{meta.label}</h1>
                <p className="mt-3 text-base text-slate-300">Manage every {roleDisplayName(role)} account in one focused page.</p>
            </div>
            <div className="flex shrink-0 gap-3">
                <button onClick={() => window.print()} className="flex items-center justify-center gap-2 rounded-xl border border-white/30 px-5 py-3.5 text-sm font-extrabold text-white hover:bg-white/10"><Printer size={18} /> Print</button>
                {canAdd && <button onClick={onAdd} className="flex items-center justify-center gap-2 rounded-xl bg-teal-300 px-5 py-3.5 text-sm font-extrabold text-[#123441] hover:bg-white"><UserPlus size={18} /> Add {roleDisplayName(role)}</button>}
            </div>
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                    <h2 className="font-display text-2xl font-bold text-slate-800">{roleDisplayName(role)} directory</h2>
                    <p className="mt-2 text-sm text-slate-500">{visible.length} {visible.length === 1 ? 'record' : 'records'} available to view.</p>
                </div>
                <label className="no-print flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 text-sm text-slate-400">
                    <Search size={18} />
                    <input value={search} onChange={(event) => onSearch(event.target.value)} placeholder={`Search ${roleDisplayName(role)}`} className="w-full bg-transparent text-sm text-slate-700 outline-none sm:w-56" />
                </label>
            </div>
            <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200">
                <table className="min-w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-400">
                        <tr>
                            <th className="px-5 py-4">Person</th>
                            <th className="px-5 py-4">Username</th>
                            <th className="px-5 py-4">Email</th>
                            <th className="px-5 py-4">Phone</th>
                            <th className="no-print px-5 py-4 text-right">Actions</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {loading ? <tr><td colSpan="5" className="px-5 py-12 text-center text-slate-400">Loading records...</td></tr> : visible.length ? visible.map((person, index) => <tr key={person.id} className={`hover:bg-cyan-50/30 ${index < pagination.startIndex || index >= pagination.endIndex ? 'inoni-pagination-row-hidden' : ''}`}>
                            <td className="px-5 py-4 font-semibold text-slate-700">{person.fullName}</td>
                            <td className="px-5 py-4 text-slate-500">{person.username}</td>
                            <td className="px-5 py-4 text-slate-500">{person.email}</td>
                            <td className="px-5 py-4 text-slate-500">{person.phone || '-'}</td>
                            <td className="no-print px-5 py-4"><div className="flex justify-end gap-2"><button onClick={() => onView(person)} title="View person" aria-label="View person" className="rounded-lg bg-cyan-50 px-3 py-2 text-xs font-bold text-cyan-700 hover:bg-cyan-100">View</button><button onClick={() => onEdit(person)} title="Edit person" aria-label="Edit person" className="rounded-lg bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100">Edit</button><button onClick={() => onDelete(person)} title="Delete person" aria-label="Delete person" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-100">Delete</button></div></td>
                        </tr>) : <tr><td colSpan="5" className="px-5 py-12 text-center text-slate-400">No {role} records found.</td></tr>}
                    </tbody>
                </table>
            </div>
            {!loading && <TablePaginationControls pagination={pagination} />}
        </section>
    </div>;
}

function DepartmentPersonDetail({ detail, form, setForm, onClose, onEdit, onSaved }) {
    const [saving, setSaving] = useState(false);
    const [uploadingPhoto, setUploadingPhoto] = useState(false);
    const [error, setError] = useState('');
    const person = detail.person;
    const isEdit = detail.mode === 'edit';
    const update = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
    const uploadPhoto = async (event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file || !person.profileId) return;
        setUploadingPhoto(true);
        setError('');
        const formData = new FormData();
        formData.append('photo', file);
        try {
            const { data } = await api.post(`/dos/students/${person.profileId}/photo-upload`, formData, { headers: { 'Content-Type': 'multipart/form-data' } });
            setForm((current) => ({ ...current, photoKey: data.photoKey }));
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to upload student photo.');
        } finally {
            setUploadingPhoto(false);
        }
    };
    const save = async (event) => {
        event.preventDefault();
        setSaving(true);
        setError('');
        try {
            if (person.role === 'student' && person.profileId) {
                await api.patch(`/dos/students/${person.profileId}/profile`, {
                    fullName: form.fullName,
                    email: form.email,
                    phone: form.phone,
                    admissionNumber: form.admissionNumber,
                    gender: form.gender,
                    birthday: form.birthday,
                    dateOfBirth: form.dateOfBirth,
                    academicYear: form.academicYear,
                    className: form.className,
                    parentPhone: form.parentPhone,
                    photoKey: form.photoKey,
                    parentEmail: form.parentEmail,
                    guardianType: form.guardianType,
                    motherName: form.motherName,
                    motherPhone: form.motherPhone,
                    motherEmail: form.motherEmail,
                    fatherName: form.fatherName,
                    fatherPhone: form.fatherPhone,
                    fatherEmail: form.fatherEmail,
                    guardianName: form.guardianName,
                    guardianPhone: form.guardianPhone,
                    guardianEmail: form.guardianEmail,
                    primaryParentRole: form.primaryParentRole,
                    province: form.province,
                    district: form.district,
                    sector: form.sector,
                    cell: form.cell,
                    village: form.village,
                    previousSchool: form.previousSchool,
                });
            } else await api.patch(`/users/${person.id}`, { fullName: form.fullName, email: form.email, phone: form.phone, ...(form.password ? { password: form.password } : {}) });
            if (person.role === 'teacher') {
                await api.patch(`/teachers/${person.id}/profile`, {
                    gender: form.gender,
                    birthday: form.birthday,
                    diplomaKey: form.diplomaKey,
                    employeeNumber: form.employeeNumber,
                });
            }
            onSaved();
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to save account changes.');
        } finally {
            setSaving(false);
        }
    };
    return <div className="space-y-6">
        <button type="button" onClick={onClose} className="text-sm font-bold text-cyan-700 hover:text-cyan-900">← Back to department records</button>
        {isEdit && <section className="rounded-3xl p-6 text-white shadow-xl sm:p-8" style={{ background: 'linear-gradient(110deg, #0b5f91 0%, #082f5c 100%)' }}>
            <div className="flex items-center gap-4">
                {person.role === 'student' && person.photoKey && <img src={person.photoKey} alt={`${person.fullName} photo`} className="h-20 w-20 rounded-2xl border-2 border-white/30 object-cover" />}
                <div>
                    <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-200">{isEdit ? 'Edit account' : 'Account details'}</p>
                    <h1 className="mt-2 font-display text-2xl font-bold sm:text-3xl">{person.fullName}</h1>
                    <p className="mt-2 text-sm text-blue-100">{roleDisplayName(person.role)} · {person.employeeNumber || person.profileEmployeeNumber || person.admissionNumber || 'Employee number assigned automatically'}</p>
                </div>
            </div>
        </section>}
        {isEdit ? <form onSubmit={save} className="grid gap-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:grid-cols-2">
            {error && <p className="sm:col-span-2 rounded-xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{error}</p>}
            <label className="grid gap-2 text-sm font-semibold text-slate-700">Full name<input required value={form.fullName} onChange={update('fullName')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>
            <label className="grid gap-2 text-sm font-semibold text-slate-700">Employee number<input readOnly value={form.employeeNumber || 'Assigned automatically'} className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500" /></label>
            <label className="grid gap-2 text-sm font-semibold text-slate-700">Username<input readOnly value={form.username} className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500" /></label>
            <label className="grid gap-2 text-sm font-semibold text-slate-700">Email<input required type="email" value={form.email} onChange={update('email')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>
            <label className="grid gap-2 text-sm font-semibold text-slate-700">Phone<input value={form.phone} onChange={update('phone')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>
            <label className="grid gap-2 text-sm font-semibold text-slate-700">New password (optional)<input type="password" minLength={8} value={form.password} onChange={update('password')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>
            {person.role === 'student' && <>
                <label className="grid gap-2 text-sm font-semibold text-slate-700">Admission number<input required value={form.admissionNumber} onChange={update('admissionNumber')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>
                <label className="grid gap-2 text-sm font-semibold text-slate-700">Class name<input value={form.className} onChange={update('className')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>
                <label className="grid gap-2 text-sm font-semibold text-slate-700">Academic year<input value={form.academicYear} onChange={update('academicYear')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>
                <label className="grid gap-2 text-sm font-semibold text-slate-700">Parent phone<input value={form.parentPhone} onChange={update('parentPhone')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>
                <label className="grid gap-2 text-sm font-semibold text-slate-700">Gender<select value={form.gender} onChange={update('gender')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm"><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></select></label>
                <label className="grid gap-2 text-sm font-semibold text-slate-700">Birthday<input type="date" value={form.birthday} onChange={update('birthday')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>
                <label className="grid gap-2 text-sm font-semibold text-slate-700">Date of birth (optional)<input type="date" value={form.dateOfBirth} onChange={update('dateOfBirth')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>
                <section className="sm:col-span-2 grid gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                    <h3 className="sm:col-span-2 text-sm font-bold text-slate-700">Parent and guardian details</h3>
                    <label className="grid gap-2 text-sm font-semibold text-slate-700">Parent contact email<input type="email" value={form.parentEmail} onChange={update('parentEmail')} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" /></label>
                    <label className="grid gap-2 text-sm font-semibold text-slate-700">Guardian type<select value={form.guardianType} onChange={update('guardianType')} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm"><option value="">Not specified</option><option value="both">Both parents</option><option value="mother">Mother</option><option value="father">Father</option><option value="guardian">Guardian</option></select></label>
                    <label className="grid gap-2 text-sm font-semibold text-slate-700">Mother's name<input value={form.motherName} onChange={update('motherName')} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" /></label>
                    <label className="grid gap-2 text-sm font-semibold text-slate-700">Mother's phone<input value={form.motherPhone} onChange={update('motherPhone')} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" /></label>
                    <label className="grid gap-2 text-sm font-semibold text-slate-700">Mother's email<input type="email" value={form.motherEmail} onChange={update('motherEmail')} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" /></label>
                    <label className="grid gap-2 text-sm font-semibold text-slate-700">Father's name<input value={form.fatherName} onChange={update('fatherName')} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" /></label>
                    <label className="grid gap-2 text-sm font-semibold text-slate-700">Father's phone<input value={form.fatherPhone} onChange={update('fatherPhone')} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" /></label>
                    <label className="grid gap-2 text-sm font-semibold text-slate-700">Father's email<input type="email" value={form.fatherEmail} onChange={update('fatherEmail')} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" /></label>
                    <label className="grid gap-2 text-sm font-semibold text-slate-700">Guardian's name<input value={form.guardianName} onChange={update('guardianName')} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" /></label>
                    <label className="grid gap-2 text-sm font-semibold text-slate-700">Guardian's phone<input value={form.guardianPhone} onChange={update('guardianPhone')} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" /></label>
                    <label className="grid gap-2 text-sm font-semibold text-slate-700">Guardian's email<input type="email" value={form.guardianEmail} onChange={update('guardianEmail')} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" /></label>
                    <label className="grid gap-2 text-sm font-semibold text-slate-700">Primary parent/guardian<select value={form.primaryParentRole} onChange={update('primaryParentRole')} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm"><option value="">Not specified</option><option value="mother">Mother</option><option value="father">Father</option><option value="guardian">Guardian</option></select></label>
                </section>
                <section className="sm:col-span-2 grid gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                    <h3 className="sm:col-span-2 text-sm font-bold text-slate-700">Home address and previous school</h3>
                    {[['Province', 'province'], ['District', 'district'], ['Sector', 'sector'], ['Cell', 'cell'], ['Village', 'village'], ['Previous school', 'previousSchool']].map(([label, key]) => <label key={key} className="grid gap-2 text-sm font-semibold text-slate-700">{label}<input value={form[key]} onChange={update(key)} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" /></label>)}
                </section>
                <div className="sm:col-span-2 rounded-2xl border border-cyan-100 bg-cyan-50/60 p-4">
                    <div className="flex items-center gap-4">
                        {form.photoKey
                            ? <img src={form.photoKey} alt={`${form.fullName} photo`} className="h-24 w-24 rounded-2xl border border-white object-cover shadow" />
                            : <div className="grid h-24 w-24 place-items-center rounded-2xl border border-dashed border-cyan-300 bg-white text-cyan-700"><ImagePlus size={28} /></div>}
                        <div>
                            <p className="text-sm font-bold text-slate-700">Student photo</p>
                            <p className="mt-1 text-xs text-slate-500">Uploading a new image replaces the existing photo.</p>
                            <label className="mt-3 inline-flex cursor-pointer items-center rounded-xl bg-cyan-700 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">
                                {uploadingPhoto ? 'Uploading...' : form.photoKey ? 'Replace photo' : 'Upload photo'}
                                <input type="file" accept="image/*" capture="environment" onChange={uploadPhoto} disabled={uploadingPhoto} className="hidden" />
                            </label>
                        </div>
                    </div>
                </div>
            </>}
            {person.role === 'teacher' && <label className="grid gap-2 text-sm font-semibold text-slate-700">Birthday<input type="date" value={form.birthday} onChange={update('birthday')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm" /></label>}
            <div className="sm:col-span-2 flex justify-end gap-3"><button type="button" onClick={onClose} className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600">Cancel</button><button disabled={saving || uploadingPhoto} className="rounded-xl bg-cyan-700 px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{uploadingPhoto ? 'Uploading photo...' : saving ? 'Saving...' : 'Save changes'}</button></div>
        </form> : person.role === 'student'
            ? <StudentProfileView person={person} onEdit={onEdit} />
            : <PersonProfileView person={person} onEdit={onEdit} />}
    </div>;
}

function StudentProfileView({ person, onEdit }) {
    const status = person.studentStatus || (person.isActive ? 'active' : 'inactive');
    const initials = String(person.fullName || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0])
        .join('')
        .toUpperCase() || 'ST';
    const parents = [
        { label: 'Father', name: person.fatherName, phone: person.fatherPhone, email: person.fatherEmail },
        { label: 'Mother', name: person.motherName, phone: person.motherPhone, email: person.motherEmail },
        { label: 'Guardian', name: person.guardianName, phone: person.guardianPhone, email: person.guardianEmail },
    ].filter((parent) => parent.name || parent.phone || parent.email);
    if (!parents.length && (person.parentPhone || person.parentEmail)) {
        parents.push({ label: 'Parent / guardian', name: '', phone: person.parentPhone, email: person.parentEmail });
    }
    const birthDate = person.dateOfBirth || person.birthday;
    const primaryContactInCards = parents.some((parent) => (
        (person.parentPhone && parent.phone === person.parentPhone)
        || (person.parentEmail && parent.email === person.parentEmail)
    ));
    const summary = [
        { label: 'Date of birth', value: formatStudentBirthDate(birthDate), icon: CalendarDays },
        { label: 'Gender', value: person.gender ? person.gender.toUpperCase() : '', icon: UsersRound },
        { label: 'Classroom', value: person.className, icon: GraduationCap },
        { label: 'School', value: person.schoolName, icon: School },
    ];
    const address = [
        ['Province', person.province],
        ['District', person.district],
        ['Sector', person.sector],
        ['Cell', person.cell],
        ['Village', person.village],
    ];
    return <article className="overflow-hidden rounded-[28px] border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <div className="flex flex-col gap-6 md:flex-row md:items-start">
            <div className="relative mx-auto shrink-0 md:mx-0">
                {person.photoKey
                    ? <img src={person.photoKey} alt={`${person.fullName} profile`} className="h-32 w-32 rounded-full border-4 border-white object-cover shadow-lg ring-1 ring-slate-200" />
                    : <div className="grid h-32 w-32 place-items-center rounded-full border-4 border-white bg-emerald-50 text-3xl font-semibold text-emerald-700 shadow-lg ring-1 ring-slate-200">{initials}</div>}
                <span className={`absolute bottom-1 right-1 h-5 w-5 rounded-full border-[3px] border-white ${status.toLowerCase() === 'active' ? 'bg-emerald-500' : 'bg-slate-400'}`} />
            </div>
            <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <h1 className="break-words font-display text-2xl font-bold uppercase tracking-tight text-slate-950 sm:text-4xl">{person.fullName}</h1>
                    <span className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${status.toLowerCase() === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>{status}</span>
                </div>
                <div className="mt-4 flex flex-wrap gap-x-6 gap-y-3 text-sm text-slate-500">
                    <span className="inline-flex items-center gap-2"><IdCard size={18} />Admission {person.admissionNumber || '—'}</span>
                    {person.username && <span className="inline-flex items-center gap-2"><IdCard size={18} />{person.username}</span>}
                    {person.className && <span className="inline-flex items-center gap-2"><House size={18} />{person.className}</span>}
                    {person.academicYear && <span className="inline-flex items-center gap-2"><GraduationCap size={18} />{person.academicYear}</span>}
                </div>
                <div className="my-5 border-t border-slate-200" />
                <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2 xl:grid-cols-4">
                    {summary.map(({ label, value, icon: Icon }) => <div key={label} className="min-w-0">
                        <p className="flex items-center gap-2 text-sm text-slate-500"><Icon size={16} />{label}</p>
                        <p className="mt-1 break-words text-base font-semibold text-slate-950">{value || '—'}</p>
                    </div>)}
                </div>
            </div>
        </div>

        <section className="mt-7 border-t border-slate-200 pt-6">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-slate-600"><UsersRound size={19} />Parents &amp; guardians</h2>
            {parents.length || person.parentPhone || person.parentEmail
                ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {parents.map((parent) => <article key={parent.label} className="min-w-0 rounded-2xl border border-slate-200 p-4">
                        <span className="inline-flex rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">{parent.label}{person.primaryParentRole === parent.label.toLowerCase() ? ' · Primary' : ''}</span>
                        {parent.name && <p className="mt-3 break-words text-base font-medium text-slate-950">{parent.name}</p>}
                        {parent.phone && <p className="mt-2 flex items-center gap-2 break-all text-sm text-slate-700"><Phone size={15} className="shrink-0" />{parent.phone}</p>}
                        {parent.email && <p className="mt-2 flex items-center gap-2 break-all text-sm text-slate-700"><Mail size={15} className="shrink-0" />{parent.email}</p>}
                    </article>)}
                    {!primaryContactInCards && (person.parentPhone || person.parentEmail) && <article className="min-w-0 rounded-2xl border border-slate-200 p-4">
                        <span className="inline-flex rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">Primary contact</span>
                        {person.parentPhone && <p className="mt-3 flex items-center gap-2 break-all text-sm text-slate-700"><Phone size={15} className="shrink-0" />{person.parentPhone}</p>}
                        {person.parentEmail && <p className="mt-2 flex items-center gap-2 break-all text-sm text-slate-700"><Mail size={15} className="shrink-0" />{person.parentEmail}</p>}
                    </article>}
                </div>
                : <p className="rounded-xl bg-slate-50 px-4 py-5 text-sm text-slate-500">No parent or guardian contacts have been recorded.</p>}
        </section>

        <section className="mt-7 border-t border-slate-200 pt-6">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-slate-600"><MapPin size={19} />Address &amp; other details</h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {address.map(([label, value]) => <StudentInfoItem key={label} label={label} value={value} />)}
                <StudentInfoItem label="Previous school" value={person.previousSchool} icon={School} />
                <StudentInfoItem label="Student account email" value={person.email} icon={Mail} />
                <StudentInfoItem label="Student account phone" value={person.phone} icon={Phone} />
                <StudentInfoItem label="Parent / guardian type" value={person.guardianType} />
                <StudentInfoItem label="Primary parent / guardian" value={person.primaryParentRole} />
                <StudentInfoItem label="Date of birth (additional record)" value={person.dateOfBirth && person.birthday ? formatStudentBirthDate(person.dateOfBirth) : ''} icon={CalendarDays} />
            </div>
        </section>

        <div className="mt-7 flex justify-end border-t border-slate-200 pt-5">
            <button type="button" onClick={onEdit} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-800 transition hover:bg-slate-50">
                <Pencil size={16} />Edit student details
            </button>
        </div>
    </article>;
}

function PersonProfileView({ person, onEdit }) {
    const active = person.isActive === true || person.isActive === 1 || person.isActive === '1';
    const status = active ? 'Active' : 'Inactive';
    const initials = String(person.fullName || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0])
        .join('')
        .toUpperCase() || 'IN';
    const roleLabel = roleDisplayName(person.role);
    const isTeacher = person.role === 'teacher';
    const isParent = person.role === 'parent';
    const roleDetails = isTeacher
        ? [
            ['Employee number', person.employeeNumber || person.profileEmployeeNumber || person.teacherEmployeeNumber],
            ['Subject / module', person.subjectOrModule],
            ['Gender', person.teacherGender],
            ['Birthday', formatProfileDate(person.teacherBirthday)],
            ['National ID', person.teacherNationalId],
            ['Contract type', person.contractType],
            ['Contract start', formatProfileDate(person.contractStart)],
            ['Contract end', formatProfileDate(person.contractEnd)],
            ['Diploma / qualification', person.diplomaKey],
        ]
        : isParent
            ? [
                ['Gender', person.parentGender],
                ['National ID', person.nationalId],
                ['Linked students', `${Number(person.linkedStudentCount) || 0}`],
                ['Children', person.linkedStudents],
                ['Province', person.parentProvince],
                ['District', person.parentDistrict],
                ['Sector', person.parentSector],
                ['Cell', person.parentCell],
                ['Village', person.parentVillage],
            ]
            : [
                ['Department role', roleLabel],
                ['Employee number', person.employeeNumber || person.profileEmployeeNumber],
                ['School', person.schoolName],
                ['Account created', formatProfileDate(person.createdAt)],
            ];
    return <article className="overflow-hidden rounded-[28px] border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
            <div className="relative mx-auto shrink-0 sm:mx-0">
                {person.userPhotoKey
                    ? <img src={person.userPhotoKey} alt={`${person.fullName} profile`} className="h-32 w-32 rounded-full border-4 border-white object-cover shadow-lg ring-1 ring-slate-200" />
                    : <div className="grid h-32 w-32 place-items-center rounded-full border-4 border-white bg-emerald-50 text-3xl font-semibold text-emerald-700 shadow-lg ring-1 ring-slate-200">{initials}</div>}
                <span className={`absolute bottom-1 right-1 h-5 w-5 rounded-full border-[3px] border-white ${active ? 'bg-emerald-500' : 'bg-slate-400'}`} />
            </div>
            <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <h1 className="break-words font-display text-2xl font-bold uppercase tracking-tight text-slate-950 sm:text-4xl">{person.fullName}</h1>
                    <span className={`rounded-full px-3 py-1 text-xs font-bold ${active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>{status}</span>
                </div>
                <div className="mt-4 flex flex-wrap gap-x-6 gap-y-3 text-sm text-slate-500">
                    <span className="inline-flex items-center gap-2"><UsersRound size={18} />{roleLabel}</span>
                    {person.username && <span className="inline-flex items-center gap-2"><IdCard size={18} />{person.username}</span>}
                    {person.schoolName && <span className="inline-flex items-center gap-2"><School size={18} />{person.schoolName}</span>}
                </div>
                <div className="my-5 border-t border-slate-200" />
                <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2 xl:grid-cols-4">
                    <StudentInfoItem label="Email" value={person.email} icon={Mail} />
                    <StudentInfoItem label="Phone" value={person.phone} icon={Phone} />
                    <StudentInfoItem label="Role" value={roleLabel} icon={IdCard} />
                    <StudentInfoItem label="School" value={person.schoolName} icon={School} />
                </div>
            </div>
        </div>

        <section className="mt-7 border-t border-slate-200 pt-6">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-slate-600">
                {isParent ? <UsersRound size={19} /> : isTeacher ? <GraduationCap size={19} /> : <IdCard size={19} />}
                {isParent ? 'Parent profile' : isTeacher ? 'Professional profile' : 'Account details'}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {roleDetails.map(([label, value]) => <StudentInfoItem key={label} label={label} value={value} icon={label === 'Birthday' ? CalendarDays : label === 'School' ? School : undefined} />)}
            </div>
        </section>

        <div className="mt-7 flex justify-end border-t border-slate-200 pt-5">
            <button type="button" onClick={onEdit} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-800 transition hover:bg-slate-50">
                <Pencil size={16} />Edit {isTeacher ? 'staff' : isParent ? 'parent' : 'account'} details
            </button>
        </div>
    </article>;
}

function StudentInfoItem({ label, value, icon: Icon }) {
    return <div className="min-w-0 rounded-xl bg-slate-50 p-3">
        <p className="flex items-center gap-2 text-xs font-medium text-slate-500">{Icon && <Icon size={14} />}{label}</p>
        <p className="mt-1 break-words text-sm font-semibold text-slate-800">{value || '—'}</p>
    </div>;
}

function formatStudentBirthDate(value) {
    if (!value) return '';
    const dateText = String(value).slice(0, 10);
    const date = new Date(`${dateText}T00:00:00`);
    if (Number.isNaN(date.getTime())) return dateText;
    const formatted = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
    const today = new Date();
    let age = today.getFullYear() - date.getFullYear();
    if (today.getMonth() < date.getMonth() || (today.getMonth() === date.getMonth() && today.getDate() < date.getDate())) age -= 1;
    return age >= 0 ? `${formatted} (${age} yrs)` : formatted;
}

function formatProfileDate(value) {
    if (!value) return '';
    const dateText = String(value).slice(0, 10);
    const date = new Date(`${dateText}T00:00:00`);
    if (Number.isNaN(date.getTime())) return dateText;
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

function field(label, key, form, update, required = false, type = 'text') {
    if (form.role === 'student' && key === 'phone') return null;
    const adjustedRequired = form.role === 'student' && (key === 'username' || key === 'email') ? false : form.role === 'teacher' && key === 'username' ? false : required;
    const roleFields = key !== 'fullName' ? null : form.role === 'student' ? <><Field label="Admission number" fieldKey="admissionNumber" form={form} update={update} required /><Field label="Class name" fieldKey="className" form={form} update={update} required /><Field label="Parent phone" fieldKey="parentPhone" form={form} update={update} required /><SelectField label="Gender" value={form.gender} onChange={update('gender')} /><Field label="Birthday" fieldKey="birthday" form={form} update={update} required type="date" /><Field label="Date of birth (optional)" fieldKey="dateOfBirth" form={form} update={update} type="date" /><Field label="Photo storage key (optional)" fieldKey="photoKey" form={form} update={update} /></> : form.role === 'teacher' ? <><SelectField label="Gender" value={form.gender} onChange={update('gender')} /><Field label="Birthday" fieldKey="birthday" form={form} update={update} required type="date" /><Field label="Diploma storage key (optional)" fieldKey="diplomaKey" form={form} update={update} /></> : null;
    return <>{roleFields}<label className="grid gap-2 text-sm font-semibold text-slate-600">{label}<input required={adjustedRequired} minLength={type === 'password' ? 8 : undefined} type={type} value={form[key]} onChange={update(key)} className="rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-cyan-600" /></label></>;
}
function Field({ label, fieldKey, form, update, required = false, type = 'text' }) { if (fieldKey === 'className') return <label className="grid gap-2 text-sm font-semibold text-slate-600">{label}<select required={required} value={form[fieldKey] || ''} onChange={update(fieldKey)} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-cyan-600"><option value="">{form.classOptions?.length ? 'Select class' : 'No active-year classes available'}</option>{(form.classOptions || []).map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}</select></label>; return <label className="grid gap-2 text-sm font-semibold text-slate-600">{label}<input required={required} type={type} value={form[fieldKey] || ''} onChange={update(fieldKey)} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-cyan-600" /></label>; }
function SelectField({ label, value, onChange }) { return <label className="grid gap-2 text-sm font-semibold text-slate-600">{label}<select value={value} onChange={onChange} className="rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none"><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></select></label>; }

function DepartmentOverviewCharts({ people, roleChartData, activePeople, inactivePeople, colors }) {
    const statusData = [
        { name: 'Active', value: activePeople },
        { name: 'Inactive', value: inactivePeople },
    ];
    return <section className="grid gap-5 xl:grid-cols-2">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-display text-lg font-bold text-slate-800">Accounts by department</h2>
            <p className="mt-1 text-sm text-slate-500">{people.length} registered accounts</p>
            <div className="mt-4 h-72">
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={roleChartData} margin={{ top: 8, right: 8, left: -18, bottom: 36 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="name" tick={{ fontSize: 10 }} angle={-35} textAnchor="end" interval={0} />
                        <YAxis allowDecimals={false} />
                        <Tooltip />
                        <Bar dataKey="records" name="Accounts" radius={[6, 6, 0, 0]}>
                            {roleChartData.map((_, index) => <Cell key={index} fill={colors[index % colors.length]} />)}
                        </Bar>
                    </BarChart>
                </ResponsiveContainer>
            </div>
        </article>
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-display text-lg font-bold text-slate-800">Account status</h2>
            <p className="mt-1 text-sm text-slate-500">Active and inactive accounts</p>
            <div className="mt-4 h-72">
                <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                        <Pie data={statusData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={58} outerRadius={92} paddingAngle={3}>
                            <Cell fill="#10b981" />
                            <Cell fill="#94a3b8" />
                        </Pie>
                        <Tooltip />
                        <Legend />
                    </PieChart>
                </ResponsiveContainer>
            </div>
        </article>
    </section>;
}
