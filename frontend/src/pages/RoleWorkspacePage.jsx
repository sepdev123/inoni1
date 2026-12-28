import { useEffect, useState } from 'react';
import { Activity, ArrowLeft, Award, BookOpen, Bus, CalendarCheck2, CalendarDays, CircleDollarSign, ClipboardCheck, FileText, Library, Mail, MessageSquare, Package, Phone, QrCode, School, Search, ShieldCheck, UserCheck, Users, UserX, Utensils, WalletCards } from 'lucide-react';
import ActionCard from '../components/ActionCard';
import DataTable from '../components/DataTable';
import GroupedBarChart from '../components/GroupedBarChart';
import StatCard from '../components/StatCard';
import OverviewMetricCard from '../components/OverviewMetricCard';
import api from '../lib/api';
import { attendanceSeries, disciplineSeries, getDisciplineCharts, getStudentAttendanceCharts } from '../lib/dashboardChartData';
import SchoolTimetablePage from './SchoolTimetablePage';

const roleCopy = {
  school_admin: { title: 'Headteacher workspace', description: 'Full visibility across academic year, financial and operational work.', actions: [['Documents', FileText, 'Manage contracts, certificates and policies.', 'documents', 'violet'], ['School dashboard', Activity, 'Review the complete school pulse.', 'overview', 'cyan'], ['User access', ShieldCheck, 'Manage roles, accounts and security.', 'students', 'emerald']] },
  dos: { title: 'Director of studies workspace', description: 'Make decisions, approve applications and keep the academy moving.', actions: [['Academic Years', CalendarDays, 'Manage academic years, terms and promotions.', 'academic-years', 'violet'], ['Class & subject management', School, 'Create classes, subjects and teacher assignments.', 'class-management', 'cyan'], ['Review admissions', UserCheck, 'Approve students and teachers with comments.', 'admissions', 'amber'], ['Register records', Users, 'Register students who did not apply and new teachers.', 'registration', 'cyan'], ['Timetable', CalendarDays, 'Build classes, rooms and teacher schedules.', 'timetable', 'cyan'], ['Teacher management', Users, 'Contracts, attendance, payroll and assignments.', 'teachers', 'violet'], ['Student reports', Award, 'Prepare complete report cards and rankings.', 'reports', 'emerald'], ['School notices', MessageSquare, 'Publish updates for the community.', 'notices', 'rose']] },
  doctor: { title: 'Doctor / health worker workspace', description: 'View all students in your school and request medical permission when a student is unwell.', actions: [['Student directory', Users, 'Read-only access to all students in your school.', 'students', 'cyan'], ['Medical permission', ShieldCheck, 'Request permission for a student who is ill.', 'permission', 'amber']] },
  teacher: { title: 'Teacher workspace', description: 'Everything you need for your classes, assessments and daily teaching.', actions: [['My students', Users, 'Only students in your assigned classes.', 'students', 'cyan'], ['Take attendance', ClipboardCheck, 'Mark present, absent or late.', 'attendance', 'emerald'], ['Create assessment', BookOpen, 'Choice, fill and match tests with a timer.', 'academics', 'violet'], ['Homework', FileText, 'Publish work and track due dates.', 'homework', 'amber'], ['My timetable', CalendarDays, 'See your classes and rooms.', 'timetable', 'cyan'], ['Submit report', MessageSquare, 'Send an academic year update to DOS.', 'reports', 'rose']] },
  student: { title: 'Student portal', description: 'Your classes, tests, results and school life in one place.', actions: [['My Courses', BookOpen, 'See the subjects and lessons assigned to your class.', 'my-courses', 'cyan'], ['Our Programs', BookOpen, 'Explore the school’s learning pathways and programmes.', 'our-programs', 'emerald'], ['Take a test', ClipboardCheck, 'Continue a published timed assessment.', 'test-runner', 'violet'], ['My report', Award, 'Grades, behavior and attendance report.', 'reports', 'emerald'], ['Digital ID & profile', QrCode, 'Your QR pass and photo-only profile edit.', 'profile', 'amber'], ['Homework', FileText, 'View work and due dates.', 'homework', 'rose'], ['School notices', MessageSquare, 'Announcements from the academy.', 'notices', 'cyan']] },
  parent: { title: 'Parent portal', description: 'A clear view of your child’s progress, wellbeing and school life.', actions: [['My children', Users, 'Profiles and class information.', 'students', 'cyan'], ['Fees & balances', CircleDollarSign, 'Invoices, payments and outstanding balances.', 'finance', 'amber'], ['Attendance', CalendarDays, 'Know when your child is present or late.', 'attendance', 'emerald'], ['Results & behavior', Award, 'Grades, reports and behavior notes.', 'reports', 'violet'], ['Transport', Bus, 'Route and pickup information.', 'transport', 'cyan'], ['Feeding', Utensils, 'School meal records.', 'feeding', 'rose']] },
  accountant: { title: 'Finance and operations workspace', description: 'Track money, assets, stock and transport with confidence.', actions: [['Fees & balances', CircleDollarSign, 'Invoices, payments and outstanding fees.', 'finance', 'amber'], ['Expenses & budgets', WalletCards, 'Income, expenses and budgets.', 'expenses', 'violet'], ['Inventory store', Package, 'Uniforms, books, stationery and equipment.', 'inventory', 'cyan'], ['Assets', School, 'Computers, desks, buildings and vehicles.', 'assets', 'emerald'], ['Transport', Bus, 'Buses, routes, drivers and students.', 'transport', 'rose']] },
  librarian: { title: 'Library workspace', description: 'Keep the catalogue accurate and every loan accountable.', actions: [['Book catalogue', Library, 'Add books, subjects, shelves and quantities.', 'library', 'cyan'], ['Active loans', ClipboardCheck, 'See who borrowed each book and due dates.', 'loans', 'amber'], ['Student lookup', Users, 'Find a student before issuing a book.', 'students', 'violet']] },
};

const roleStats = {
  dos: [['students', '0', 'School students', 'active records', 'blue'], ['teachers', '0', 'Teachers', 'managed staff', 'mint'], ['admissions', '0', 'Pending admissions', 'need review', 'violet']],
  director_of_discipline: [['students', '0', 'Student profiles', 'read-only access', 'blue'], ['attendance', '0', 'Attendance records', 'this month', 'mint'], ['discipline', '0', 'Behavior records', 'this month', 'violet']],
  doctor: [['students', '0', 'School students', 'read-only access', 'blue'], ['permissions', '0', 'My medical requests', 'submitted by you', 'violet']],
  teacher: [['students', '0', 'My students', 'assigned classes', 'blue'], ['attendance', '0%', 'Today attendance', 'your classes', 'mint'], ['academics', '0', 'Active assessments', 'this term', 'violet']],
  student: [['students', '-', 'My class', 'current class', 'blue'], ['attendance', '0%', 'My attendance', 'this term', 'mint'], ['academics', '0', 'My subjects', 'published tests', 'violet']],
  parent: [['students', '0', 'My children', 'linked profiles', 'blue'], ['attendance', '0%', 'Attendance', 'linked children', 'mint'], ['fees', '0 RWF', 'Outstanding fees', 'RWF balance', 'amber']],
  accountant: [['fees', '0 RWF', 'Fees collected', 'this month', 'amber'], ['students', '0', 'Active students', 'active records', 'violet'], ['inventory', '0', 'Low stock items', 'reorder soon', 'blue']],
  librarian: [['students', '0', 'Student borrowers', 'active students', 'blue'], ['library', '0', 'Books in catalogue', 'library collection', 'mint'], ['loans', '0', 'Active loans', 'not returned', 'amber']],
};

const tableConfig = {
  timetable: { endpoint: '/timetable', key: 'timetable', title: 'Timetable', columns: [{ key: 'dayOfWeek', label: 'Day' }, { key: 'startsAt', label: 'Start' }, { key: 'endsAt', label: 'End' }, { key: 'subjectName', label: 'Subject' }, { key: 'className', label: 'Class' }, { key: 'room', label: 'Room' }] },
  teachers: { endpoint: '/teachers', key: 'teachers', title: 'Teacher management', columns: [{ key: 'fullName', label: 'Teacher' }, { key: 'employeeNumber', label: 'Employee no.' }, { key: 'contractType', label: 'Contract' }, { key: 'phone', label: 'Phone' }, { key: 'isActive', label: 'Status' }] },
  reports: { key: 'grades', title: 'Student report', columns: [{ key: 'subject', label: 'Subject' }, { key: 'score', label: 'Score' }, { key: 'maxScore', label: 'Maximum' }] },
  homework: { endpoint: '/homework', key: 'homework', title: 'Homework', columns: [{ key: 'title', label: 'Title' }, { key: 'description', label: 'Description' }, { key: 'dueDate', label: 'Due date' }] },
  feeding: { endpoint: '/feeding/stock', key: 'stock', title: 'Feeding stock', columns: [{ key: 'itemName', label: 'Item' }, { key: 'quantity', label: 'Quantity' }, { key: 'unit', label: 'Unit' }, { key: 'reorderLevel', label: 'Reorder level' }] },
  expenses: { endpoint: '/finance/expenses', key: 'expenses', title: 'Expenses', columns: [{ key: 'category', label: 'Category' }, { key: 'description', label: 'Description' }, { key: 'amount', label: 'Amount' }, { key: 'spentAt', label: 'Date' }] },
  assets: { endpoint: '/assets', key: 'assets', title: 'Assets', columns: [{ key: 'name', label: 'Asset' }, { key: 'assetTag', label: 'Asset tag' }, { key: 'category', label: 'Category' }, { key: 'conditionStatus', label: 'Condition' }, { key: 'location', label: 'Location' }] },
  loans: { endpoint: '/library/loans', key: 'loans', title: 'Library loans', columns: [{ key: 'title', label: 'Book' }, { key: 'studentName', label: 'Student' }, { key: 'issuedAt', label: 'Issued' }, { key: 'dueAt', label: 'Due' }, { key: 'returnedAt', label: 'Returned' }] },
};

export default function RoleWorkspacePage({ role, user, t, onNavigate, initialPage }) {
  const copy = role === 'director_of_discipline'
    ? {
      title: t.directorOfDiscipline,
      description: t.disciplineWorkspaceDescription,
      actions: [
        [t.studentProfiles, Users, t.viewStudentProfiles, 'students', 'cyan'],
        [t.attendance, CalendarDays, t.monitorAttendance, 'attendance', 'emerald'],
        [t.departmentAttendance, CalendarCheck2, t.recordDepartmentAttendance, 'teacher_attendance', 'blue'],
        [t.discipline, ShieldCheck, t.manageBehavior, 'discipline', 'violet'],
        [t.permissionRequests, ShieldCheck, t.managePermissions, 'permission', 'amber'],
      ],
    }
    : roleCopy[role] || roleCopy.student;
  const [selected, setSelected] = useState(tableConfig[initialPage] ? initialPage : null); const [rows, setRows] = useState([]); const [error, setError] = useState(''); const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState(roleStats[role] || roleStats.student);
  const [activeView, setActiveView] = useState('overview');
  const [directorCharts, setDirectorCharts] = useState(null);
  const [chartsLoading, setChartsLoading] = useState(role === 'director_of_discipline');
  const workspaceCardClass = role === 'teacher' ? 'teacher-workspace-card' : role === 'dos' ? 'dos-workspace-card' : '';
  useEffect(() => {
    let active = true;
    const loadStats = async () => {
      try {
        const nextStats = await fetchRoleStats(role, t);
        if (active && nextStats) {
          if (role === 'director_of_discipline') {
            setStats(nextStats.stats);
            setDirectorCharts(nextStats.charts);
          } else {
            setStats(nextStats);
          }
        }
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.error || requestError.message || 'Unable to load dashboard statistics.');
      } finally {
        if (active && role === 'director_of_discipline') setChartsLoading(false);
      }
    };
    loadStats();
    return () => { active = false; };
  }, [role, user, t]);
  useEffect(() => { if (!selected || !tableConfig[selected]) return; let active = true; const item = tableConfig[selected]; const load = async () => { setLoading(true); setError(''); let endpoint = item.endpoint; if (selected === 'reports') { const studentId = await resolveStudentId(user); if (!studentId) throw new Error('No student record is available for reports.'); endpoint = `/students/${studentId}/report`; } const { data } = await api.get(endpoint); const nextRows = data[item.key] || []; if (active) setRows(selected === 'teachers' ? Array.from(new Map(nextRows.map((row) => [row.id, row])).values()) : nextRows); }; void Promise.resolve().then(load).catch((requestError) => active && setError(requestError.response?.data?.error || requestError.message || 'Connect the backend or add records to view this workspace.')).finally(() => active && setLoading(false)); return () => { active = false; }; }, [selected, user]);
  if (selected === 'timetable') {
    return <TimetableDocument user={user} onBack={() => setSelected(null)} />;
  }

  if (selected === 'teachers') {
    return <TeacherManagementView
      rows={rows}
      loading={loading}
      error={error}
      onBack={() => setSelected(null)}
      onDashboard={() => onNavigate('overview')}
      loadingLabel={t.loading}
      emptyLabel={t.noData}
    />;
  }

  if (selected && tableConfig[selected]) { const item = tableConfig[selected]; return <div className="space-y-6"><button onClick={() => setSelected(null)} className="text-xs font-bold text-cyan-700">← Back to workspace</button><div className="role-workspace-detail-heading flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><div><h1 className="font-display text-2xl font-bold text-slate-800">{item.title}</h1><p className="mt-1 text-xs text-slate-500">Role-scoped operational view</p></div><button onClick={() => onNavigate('overview')} className="rounded-xl bg-cyan-700 px-4 py-3 text-xs font-bold text-white">Dashboard</button></div>{error && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">{error}</div>}{loading ? <div className="rounded-2xl border border-slate-200 bg-white p-14 text-center text-xs text-slate-400">{t.loading}</div> : <DataTable columns={item.columns} rows={rows} emptyLabel={t.noData} />}</div>; }
  return (
    <div className={`role-workspace-page space-y-7 ${role === 'teacher' ? 'teacher-workspace-page' : role === 'dos' ? 'dos-workspace-page' : ''}`}>
      <section className="rounded-3xl bg-[#17333d] p-6 text-white shadow-xl shadow-cyan-950/10 sm:p-8">
        <div className="flex items-start justify-between gap-5">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-teal-200">{t.app}</p>
            <h1 className="mt-3 font-display text-2xl font-bold sm:text-3xl">{copy.title}</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">{copy.description}</p>
          </div>
          <ShieldCheck className="hidden text-teal-300 sm:block" size={28} />
        </div>
      </section>
      {role === 'director_of_discipline' && <nav aria-label={`${t.directorOfDiscipline} dashboard sections`} className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
        {[['overview', t.overview], ['quick-access', t.quickAccess]].map(([id, label]) => <button key={id} type="button" onClick={() => setActiveView(id)} aria-current={activeView === id ? 'page' : undefined} className={`rounded-lg px-4 py-2 text-xs font-bold transition ${activeView === id ? 'bg-blue-700 text-white shadow-sm' : 'text-slate-600 hover:bg-blue-50 hover:text-blue-800'}`}>{label}</button>)}
      </nav>}
      {role === 'director_of_discipline' && error && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">{error}</div>}
      {role === 'director_of_discipline'
        ? activeView === 'quick-access'
          ? <DirectorQuickAccess stats={stats} actions={copy.actions} t={t} onOpen={(target) => tableConfig[target] ? setSelected(target) : onNavigate(target)} />
          : <>
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {stats.map(([kind, value, title, detail, tone]) => <StatCard key={title} kind={kind} title={title} value={value} note="Live" detail={detail} tone={tone} className={workspaceCardClass} />)}
            </section>
            <DirectorOverviewCharts charts={directorCharts} loading={chartsLoading} t={t} />
          </>
        : <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {stats.map(([kind, value, title, detail, tone]) => <StatCard key={title} kind={kind} title={title} value={value} note="Live" detail={detail} tone={tone} className={workspaceCardClass} />)}
          </section>
          <section>
            <div className="mb-4">
              <h2 className="font-display text-sm font-bold text-slate-800">Quick access</h2>
              <p className="mt-1 text-xs text-slate-400">Open the tools available for your role.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {copy.actions.map(([title, Icon, description, target, tone]) => <ActionCard key={title} icon={Icon} title={title} description={description} tone={tone} className={workspaceCardClass} onClick={() => tableConfig[target] ? setSelected(target) : onNavigate(target)} />)}
            </div>
          </section>
        </>}
    </div>
  );
}

function DirectorQuickAccess({ stats, actions, t, onOpen }) {
  const statIcons = { students: Users, attendance: CalendarCheck2, discipline: ShieldCheck };
  return <section className="space-y-5">
    <div className="rounded-2xl border border-blue-100 bg-gradient-to-r from-blue-50 via-white to-emerald-50 p-5">
      <h2 className="font-display text-lg font-bold text-slate-800">{t.directorOfDiscipline}</h2>
      <p className="mt-1 text-sm text-slate-500">{t.disciplineWorkspaceDescription}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {stats.map(([kind, value, title, detail]) => {
          const Icon = statIcons[kind] || Activity;
          return <OverviewMetricCard key={title} label={title} value={value} detail={detail} icon={Icon} tone={kind === 'attendance' ? 'emerald' : kind === 'discipline' ? 'amber' : 'blue'} />;
        })}
      </div>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {actions.map(([title, Icon, description, target, tone]) => <ActionCard key={title} icon={Icon} title={title} description={description} tone={tone} onClick={() => onOpen(target)} />)}
    </div>
  </section>;
}

function DirectorOverviewCharts({ charts, loading, t }) {
  const [attendancePeriod, setAttendancePeriod] = useState('daily');
  const [disciplinePeriod, setDisciplinePeriod] = useState('daily');
  const attendanceLabels = attendanceSeries.map((series) => ({ ...series, label: t[series.key] || series.label }));
  const disciplineLabels = disciplineSeries.map((series) => ({ ...series, label: t[series.key] || series.label }));

  return <section aria-label={t.disciplineOverviewCharts} className="grid gap-4 xl:grid-cols-2">
    <RoleChartPanel title={t.studentAttendance} icon={CalendarCheck2}>
      <ChartPeriodTabs value={attendancePeriod} onChange={setAttendancePeriod} t={t} />
      {loading
        ? <p role="status" className="mt-3 text-xs text-slate-500">{t.loading}</p>
        : <GroupedBarChart className="mt-3" rows={charts?.attendance?.[attendancePeriod] || []} series={attendanceLabels} maxValue={charts?.attendance?.[`${attendancePeriod}Max`]} emptyText={t.noStudentAttendancePeriod} />}
    </RoleChartPanel>
    <RoleChartPanel title={t.studentDiscipline} icon={ShieldCheck}>
      <ChartPeriodTabs value={disciplinePeriod} onChange={setDisciplinePeriod} t={t} />
      {loading
        ? <p role="status" className="mt-3 text-xs text-slate-500">{t.loading}</p>
        : <GroupedBarChart className="mt-3" rows={charts?.discipline?.[disciplinePeriod] || []} series={disciplineLabels} maxValue={charts?.discipline?.[`${disciplinePeriod}Max`]} emptyText={t.noStudentBehaviorPeriod} />}
    </RoleChartPanel>
  </section>;
}

function RoleChartPanel({ title, icon: Icon, children }) {
  return <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4">
    <div className="flex items-center gap-2.5">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-700"><Icon size={16} /></span>
      <h2 className="font-display text-xs font-extrabold text-[#17345e]">{title}</h2>
    </div>
    {children}
  </section>;
}

function ChartPeriodTabs({ value, onChange, t }) {
  const periods = [['daily', t.daily], ['weekly', t.weekly], ['monthly', t.monthly]];
  return <div className="mt-3 inline-flex rounded-lg bg-slate-100 p-0.5" role="tablist" aria-label={t.chartPeriod}>
    {periods.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={value === id} onClick={() => onChange(id)} className={`rounded-md px-2.5 py-1.5 text-[9px] font-bold transition ${value === id ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:bg-white hover:text-blue-700'}`}>{label}</button>)}
  </div>;
}

function TeacherManagementView({ rows, loading, error, onBack, onDashboard, loadingLabel, emptyLabel }) {
  const [search, setSearch] = useState('');
  const activeCount = rows.filter((teacher) => teacher.isActive === true || teacher.isActive === 1 || teacher.isActive === '1').length;
  const filteredRows = rows.filter((teacher) => [
    teacher.fullName,
    teacher.employeeNumber,
    teacher.email,
    teacher.phone,
    teacher.contractType,
  ].some((value) => String(value || '').toLowerCase().includes(search.trim().toLowerCase())));
  const columns = [
    {
      key: 'fullName',
      label: 'Teacher',
      render: (teacher) => <div className="flex min-w-52 items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-cyan-50 font-bold text-cyan-800">
          {teacher.fullName?.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'T'}
        </span>
        <span className="min-w-0">
          <span className="block font-bold text-slate-800">{teacher.fullName || 'Unnamed teacher'}</span>
          <span className="mt-1 flex items-center gap-1.5 text-sm text-slate-500"><Mail size={14} />{teacher.email || 'No email recorded'}</span>
        </span>
      </div>,
    },
    { key: 'employeeNumber', label: 'Employee no.', render: (teacher) => <span className="font-semibold text-slate-700">{teacher.employeeNumber || 'Not assigned'}</span> },
    {
      key: 'contractType',
      label: 'Contract',
      render: (teacher) => <span className="rounded-full bg-violet-50 px-3 py-1.5 text-sm font-bold capitalize text-violet-800">{teacher.contractType?.replaceAll('_', ' ') || 'Not recorded'}</span>,
    },
    { key: 'phone', label: 'Telephone', render: (teacher) => <span className="inline-flex items-center gap-2 text-slate-600"><Phone size={15} className="text-cyan-700" />{teacher.phone || 'Not recorded'}</span> },
    {
      key: 'contractDates',
      label: 'Contract period',
      render: (teacher) => {
        const start = teacher.contractStart?.slice(0, 10);
        const end = teacher.contractEnd?.slice(0, 10);
        return <span className="inline-flex items-center gap-2 text-sm text-slate-600"><CalendarDays size={15} className="text-cyan-700" />{start || end ? `${start || '—'} – ${end || 'Ongoing'}` : 'Not recorded'}</span>;
      },
    },
    {
      key: 'isActive',
      label: 'Status',
      render: (teacher) => {
        const isActive = teacher.isActive === true || teacher.isActive === 1 || teacher.isActive === '1';
        return <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-bold ${isActive ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
          <span className={`h-2 w-2 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-slate-400'}`} />
          {isActive ? 'Active' : 'Inactive'}
        </span>;
      },
    },
  ];

  return <div className="teacher-management-page space-y-6">
    <button onClick={onBack} className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-cyan-800 transition hover:text-cyan-950"><ArrowLeft size={17} />Back to workspace</button>
    <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] p-6 text-white shadow-xl sm:p-8">
      <div className="pointer-events-none absolute -right-12 -top-16 h-60 w-60 rounded-full border-[36px] border-white/5" />
      <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-200">People &amp; staffing</p>
          <h1 className="mt-2 font-display text-3xl font-bold text-white sm:text-4xl">Teacher management</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-200">A clear directory of teacher contacts, employment details and account status.</p>
        </div>
        <button onClick={onDashboard} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-white px-4 py-3 text-sm font-bold text-[#155466] shadow-sm transition hover:bg-teal-50">Dashboard</button>
      </div>
    </header>
    <section aria-label="Teacher overview" className="grid gap-4 sm:grid-cols-3">
      <TeacherMetric icon={Users} label="All teachers" value={rows.length} detail="Teacher records" tone="blue" />
      <TeacherMetric icon={UserCheck} label="Active teachers" value={activeCount} detail="Currently active accounts" tone="orange" />
      <TeacherMetric icon={UserX} label="Inactive teachers" value={rows.length - activeCount} detail="Accounts requiring review" tone="purple" />
    </section>
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <label className="relative block">
        <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={19} />
        <input value={search} onChange={(event) => setSearch(event.target.value)} type="search" aria-label="Search teachers" placeholder="Search by teacher name, email, phone or employee number" className="min-h-12 w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-12 pr-4 text-base text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-cyan-600 focus:bg-white focus:ring-4 focus:ring-cyan-100" />
      </label>
    </section>
    {error && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{error}</div>}
    {loading
      ? <div className="rounded-2xl border border-slate-200 bg-white p-14 text-center text-base text-slate-500">{loadingLabel}</div>
      : <DataTable columns={columns} rows={filteredRows} emptyLabel={search ? 'No teachers match your search.' : emptyLabel} largeText />}
  </div>;
}

function TeacherMetric({ icon: Icon, label, value, detail, tone }) {
  const toneName = tone === 'purple' ? 'violet' : tone === 'orange' ? 'amber' : 'blue';
  return <OverviewMetricCard label={label} value={value} detail={detail} icon={Icon} tone={toneName} />;
}

function TimetableDocument({ user, onBack }) {
  const [showExample, setShowExample] = useState(false);
  if (showExample) return <TimetableExample user={{ ...user, role: 'parent' }} onBack={() => setShowExample(false)} />;
  return <SchoolTimetablePage user={user} onBack={onBack} onViewExample={() => setShowExample(true)} />;
}

function TimetableExample({ user, onBack }) {
  const inferLevel = () => {
    const classLabel = `${user?.className || user?.gradeLevel || user?.level || ''}`.toLowerCase();
    return classLabel.includes('nursery') || classLabel.includes('baby') || classLabel.includes('kg') ? 'nursery' : 'primary';
  };
  const [activeLevel, setActiveLevel] = useState(inferLevel());
  const [isEditing, setIsEditing] = useState(false);
  const [nurseryRows, setNurseryRows] = useState([
    { period: '8:30-8:45', activity: 'School Assembly' },
    { period: '8:45-9:10', activity: 'Welcome time' },
    { period: '9:10-9:30', activity: 'Language and Literacy: Kinyarwanda' },
    { period: '9:30-10:00', activity: 'Discovery of the world' },
    { period: '10:00-10:30', activity: 'Free corner play (Numeracy activities, literacy activities, books reading, Role play, Creative activities, construction activities)' },
    { period: '10:30-10:50', activity: 'Snack time' },
    { period: '10:50-11:10', activity: 'Physical Development and Health: Outdoor play, Health and self-care' },
    { period: '11:10-11:30', activity: 'Story time: Kinyarwanda (Tuesday, Thursday and Friday)' },
    { period: '11:30-11:50', activity: 'Numeracy' },
    { period: '11:50-12:10', activity: 'Language and Literacy: English oral communication' },
    { period: '12:10-12:20', activity: 'Closing time' },
    { period: '12:20-13:25', activity: 'Lunch time' },
    { period: '13:25-17:00', activity: 'Lesson preparation CPD for teachers' }
  ]);
  const [primaryRows, setPrimaryRows] = useState([
    { period: '8:30-8:45', monday: 'School assembly', tuesday: 'School assembly', wednesday: 'School assembly', thursday: 'School assembly', friday: 'School assembly' },
    { period: '8:45-9:25', monday: 'Kinyarwanda', tuesday: 'Kinyarwanda', wednesday: 'Kinyarwanda', thursday: 'Math', friday: 'Math (Remedial session)' },
    { period: '9:25-10:05', monday: 'Kinyarwanda', tuesday: 'Kinyarwanda', wednesday: 'Kinyarwanda', thursday: 'Math', friday: 'English (Remedial session)' },
    { period: '10:05-10:45', monday: 'Math', tuesday: 'English', wednesday: 'SET', thursday: 'SST and RE*', friday: 'Kinyarwanda (Remedial session)' },
    { period: '10:45-11:00', monday: 'Break', tuesday: 'Break', wednesday: 'Break', thursday: 'Break', friday: 'Break' },
    { period: '11:00-11:40', monday: 'English', tuesday: 'Math', wednesday: 'English', thursday: 'English', friday: 'SST and RE* (Remedial session)' },
    { period: '11:40-12:20', monday: 'English', tuesday: 'Math', wednesday: 'English', thursday: 'English', friday: 'Sciences and Elementary Technology' },
    { period: '12:20-13:25', monday: 'Lunch', tuesday: 'Lunch', wednesday: 'Lunch', thursday: 'Lunch', friday: 'Lunch' },
    { period: '13:25-14:05', monday: 'Math', tuesday: 'Kinyarwanda', wednesday: 'Math', thursday: 'Math', friday: 'SET (Remedial Session)' },
    { period: '14:05-14:45', monday: 'Kinyarwanda', tuesday: 'SET*', wednesday: 'Creative Arts (Fine Arts )', thursday: 'SST and RE*', friday: 'Creative Arts (Music)' },
    { period: '14:45-15:25', monday: 'English', tuesday: 'SET', wednesday: 'Lesson preparation and CPD for teachers', thursday: 'PES*', friday: 'PES' },
    { period: '15:25-15:40', monday: 'Break', tuesday: 'Break', wednesday: 'Break', thursday: 'Break', friday: 'Break' },
    { period: '15:40-16:20', monday: 'SST and RE*', tuesday: 'SST and RE*', wednesday: 'Co-curricular activities (Clubs, numeracy and literacy activities) for learners supervised by a selected teacher every week', thursday: 'French', friday: 'Reading and numeracy activities' },
    { period: '16:20-17:00', monday: 'Reading and numeracy activities', tuesday: 'French', wednesday: 'French', thursday: 'French', friday: 'Reading and numeracy activities' }
  ]);

  const canEdit = ['school_admin', 'school_director', 'dos', 'teacher', 'student'].includes(user?.role);

  const updateNurseryRow = (index, value) => setNurseryRows((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, period: value } : row));
  const updatePrimaryRow = (index, day, value) => setPrimaryRows((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, [day]: value } : row));

  return (
    <div className="space-y-6">
      <button onClick={onBack} className="text-xs font-bold text-cyan-700">← Back to workspace</button>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="role-workspace-detail-heading flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-800">School timetable</h1>
            <p className="mt-1 text-xs text-slate-500">Student document view with editable timings as required.</p>
          </div>
          {canEdit && (
            <button onClick={() => setIsEditing((value) => !value)} className="rounded-xl bg-cyan-700 px-4 py-2 text-xs font-bold text-white">
              {isEditing ? 'Save view' : 'Edit timetable'}
            </button>
          )}
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          {['nursery', 'primary'].map((level) => (
            <button key={level} onClick={() => setActiveLevel(level)} className={`rounded-xl px-4 py-2 text-xs font-bold uppercase tracking-[0.12em] ${activeLevel === level ? 'bg-[#1d7b91] text-white' : 'bg-slate-100 text-slate-700'}`}>
              {level === 'nursery' ? 'Nursery' : 'Primary'}
            </button>
          ))}
        </div>
      </div>

      {activeLevel === 'nursery' ? (
        <div className="overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm">
          <div className="bg-[#d6eaf1] px-4 py-3 font-black text-slate-800">1. Weekly timetable for nursery</div>
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="bg-[#d6eaf1] text-slate-800">
                <th className="border border-slate-300 px-3 py-3 font-bold">Periods</th>
                <th className="border border-slate-300 px-3 py-3 font-bold">Activities</th>
              </tr>
            </thead>
            <tbody>
              {nurseryRows.map((row, index) => (
                <tr key={`${row.period}-${index}`} className="odd:bg-white even:bg-slate-50">
                  <td className="border border-slate-300 px-3 py-3 font-medium text-slate-700">
                    {isEditing ? <input value={row.period} onChange={(event) => updateNurseryRow(index, event.target.value)} className="w-full rounded border border-slate-300 px-2 py-1 text-xs" /> : row.period}
                  </td>
                  <td className="border border-slate-300 px-3 py-3 text-slate-700">
                    {isEditing ? <input value={row.activity} onChange={(event) => setNurseryRows((current) => current.map((item, rowIndex) => rowIndex === index ? { ...item, activity: event.target.value } : item))} className="w-full rounded border border-slate-300 px-2 py-1 text-xs" /> : row.activity}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="border-t border-slate-300 bg-white px-4 py-3 text-xs text-slate-700">Note: A period in nursery lasts between 10 and 30 minutes depending on subjects and activities.</div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm">
          <div className="bg-[#d6eaf1] px-4 py-3 font-black text-slate-800">2.1 Tentative timetable for lower primary</div>
          <div className="overflow-x-auto">
            <table className="min-w-[900px] w-full border-collapse text-left text-sm">
              <thead>
                <tr className="bg-[#d6eaf1] text-slate-800">
                  <th className="border border-slate-300 px-3 py-3 font-bold">Hours</th>
                  <th className="border border-slate-300 px-3 py-3 font-bold">Monday</th>
                  <th className="border border-slate-300 px-3 py-3 font-bold">Tuesday</th>
                  <th className="border border-slate-300 px-3 py-3 font-bold">Wednesday</th>
                  <th className="border border-slate-300 px-3 py-3 font-bold">Thursday</th>
                  <th className="border border-slate-300 px-3 py-3 font-bold">Friday</th>
                </tr>
              </thead>
              <tbody>
                {primaryRows.map((row, index) => (
                  <tr key={`${row.period}-${index}`} className="odd:bg-white even:bg-slate-50 align-top">
                    <td className="border border-slate-300 px-3 py-3 font-medium text-slate-700">{isEditing ? <input value={row.period} onChange={(event) => setPrimaryRows((current) => current.map((item, rowIndex) => rowIndex === index ? { ...item, period: event.target.value } : item))} className="w-full rounded border border-slate-300 px-2 py-1 text-xs" /> : row.period}</td>
                    {['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].map((day) => (
                      <td key={day} className="border border-slate-300 px-3 py-3 text-slate-700">
                        {isEditing ? <input value={row[day]} onChange={(event) => updatePrimaryRow(index, day, event.target.value)} className="w-full rounded border border-slate-300 px-2 py-1 text-xs" /> : row[day]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-300 bg-white px-4 py-3 text-xs text-slate-700">A period in primary lasts 40 minutes. <br />SET*: Science and Elementary technology <br />SST and RE*: Social and Religious Studies <br />PES*: Physical Education and Sports</div>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm">
        <div className="bg-[#d6eaf1] px-4 py-3 font-black text-slate-800">2.3. Number of periods per week and per subject for upper primary</div>
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="bg-[#d6eaf1] text-slate-800">
              <th className="border border-slate-300 px-3 py-3 font-bold">No</th>
              <th className="border border-slate-300 px-3 py-3 font-bold">Subject</th>
              <th className="border border-slate-300 px-3 py-3 font-bold">Instructional periods</th>
            </tr>
          </thead>
          <tbody>
            {[
              ['1', 'Kinyarwanda', '8'],
              ['2', 'English', '8'],
              ['3', 'Mathematics', '8'],
              ['4', 'French', '4'],
              ['5', 'Social Studies and Religious Studies', '6'],
              ['6', 'Science and Elementary Technology', '6'],
              ['7', 'Creative Arts (Fine Arts & Crafts and Music)', '1'],
              ['8', 'Physical Education and Sports (PES)', '2'],
              ['9', 'Remedial activities', '4'],
              ['10', 'Continuous Professional development', '3']
            ].map(([number, subject, periods], index) => (
              <tr key={`${subject}-${number}`} className={index % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                <td className="border border-slate-300 px-3 py-3 font-medium text-slate-700">{number}</td>
                <td className="border border-slate-300 px-3 py-3 text-slate-700">{subject}</td>
                <td className="border border-slate-300 px-3 py-3 text-slate-700">{periods}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-[#f1d7c1] font-bold text-slate-800">
              <td colSpan={2} className="border border-slate-300 px-3 py-3">Total number of periods per week</td>
              <td className="border border-slate-300 px-3 py-3">43</td>
            </tr>
            <tr className="bg-white font-bold text-slate-800">
              <td colSpan={2} className="border border-slate-300 px-3 py-3">General Total</td>
              <td className="border border-slate-300 px-3 py-3">50</td>
            </tr>
          </tfoot>
        </table>
        <div className="border-t border-slate-300 bg-white px-4 py-3 text-xs text-slate-700">Note: Four periods are reserved for remedial sessions. Allocation of these periods to subjects will depend on the needs of teachers and school administration. Focus will be more on examinable subjects.</div>
      </div>
    </div>
  );
}

async function fetchRoleStats(role, t) {
  if (role === 'director_of_discipline') {
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const previousMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const previousMonth = `${previousMonthDate.getFullYear()}-${String(previousMonthDate.getMonth() + 1).padStart(2, '0')}`;
    const [
      { data: studentData },
      { data: attendanceData },
      { data: attendancePreviousData },
      { data: disciplineData },
      { data: disciplinePreviousData },
    ] = await Promise.all([
      api.get('/students'),
      api.get(`/attendance/monthly?month=${month}`),
      api.get(`/attendance/monthly?month=${previousMonth}`),
      api.get(`/dos/overview/discipline?month=${month}`),
      api.get(`/dos/overview/discipline?month=${previousMonth}`),
    ]);
    return {
      stats: [
        ['students', String((studentData.students || []).length), t.studentProfiles, t.readOnlyAccess || 'read-only access', 'blue'],
        ['attendance', String((attendanceData.records || []).length), t.attendanceRecords, t.thisMonth, 'mint'],
        ['discipline', String((disciplineData.records || []).length), t.disciplineRecords, t.thisMonth, 'violet'],
      ],
      charts: {
        attendance: getStudentAttendanceCharts({
          records: [...(attendancePreviousData.records || []), ...(attendanceData.records || [])],
        }),
        discipline: getDisciplineCharts({
          dailyCounts: [...(disciplinePreviousData.dailyCounts || []), ...(disciplineData.dailyCounts || [])],
        }),
      },
    };
  }
  if (role === 'doctor') {
    const [{ data: studentData }, { data: permissionData }] = await Promise.all([
      api.get('/students'),
      api.get('/permission-requests'),
    ]);
    return [
      ['students', String((studentData.students || []).length), 'School students', 'read-only access', 'blue'],
      ['permissions', String((permissionData.requests || []).length), 'My medical requests', 'submitted by you', 'violet'],
    ];
  }
  if (role === 'dos' || role === 'accountant') {
    const { data } = await api.get('/dashboard');
    if (role === 'dos') return [
      ['students', String(data.students || 0), 'School students', 'active records', 'blue'],
      ['teachers', String(data.teachers || 0), 'Teachers', 'managed staff', 'mint'],
      ['admissions', String(data.pendingAdmissions || 0), 'Pending admissions', 'need review', 'violet'],
    ];
    const { data: inventoryData } = await api.get('/inventory');
    const lowStock = (inventoryData.items || []).filter((item) => Number(item.quantity) <= Number(item.reorderLevel)).length;
    return [
      ['fees', `${Number(data.feesCollected || 0).toLocaleString()} RWF`, 'Fees collected', 'this month', 'amber'],
      ['students', String(data.students || 0), 'Active students', 'active records', 'violet'],
      ['inventory', String(lowStock), 'Low stock items', 'reorder soon', 'blue'],
    ];
  }

  if (role === 'teacher') {
    const { data } = await api.get('/teacher/dashboard');
    return [
      ['students', String((data.students || []).length), 'My students', 'assigned classes', 'blue'],
      ['attendance', `${data.attendance?.percent || 0}%`, 'Today attendance', 'your classes', 'mint'],
      ['academics', String(data.activeAssessments || 0), 'Active assessments', 'this term', 'violet'],
    ];
  }

  if (role === 'student') {
    const [{ data: profileData }, { data: testsData }] = await Promise.all([
      api.get('/student/profile'),
      api.get('/tests'),
    ]);
    const studentId = profileData.profile?.id;
    const attendanceData = studentId ? (await api.get(`/attendance?studentId=${studentId}`)).data : {};
    const attendance = attendanceData.attendance || [];
    const present = attendance.filter((item) => item.status === 'present').length;
    return [
      ['students', profileData.profile?.className || '-', 'My class', 'current class', 'blue'],
      ['attendance', `${attendance.length ? Math.round((present / attendance.length) * 100) : 0}%`, 'My attendance', 'recorded attendance', 'mint'],
      ['academics', String((testsData.tests || []).length), 'My subjects', 'published tests', 'violet'],
    ];
  }

  if (role === 'parent') {
    const [{ data: summaryData }, { data: invoiceData }] = await Promise.all([
      api.get('/parent/summary'),
      api.get('/finance/invoices'),
    ]);
    const children = summaryData.children || [];
    const unpaid = (invoiceData.invoices || []).filter((invoice) => invoice.status !== 'paid');
    const outstanding = unpaid.reduce((total, invoice) => total + Number(invoice.amount || 0), 0);
    const absences = children.reduce((total, child) => total + Number(child.absences || 0), 0);
    return [
      ['students', String(children.length), 'My children', 'linked profiles', 'blue'],
      ['attendance', String(absences), 'Absences', 'linked children', 'mint'],
      ['fees', `${outstanding.toLocaleString()} RWF`, 'Outstanding fees', 'RWF balance', 'amber'],
    ];
  }

  if (role === 'librarian') {
    const [{ data: booksData }, { data: loansData }] = await Promise.all([
      api.get('/library/books'),
      api.get('/library/loans'),
    ]);
    const loans = loansData.loans || [];
    const activeLoans = (loansData.loans || []).filter((loan) => !loan.returnedAt).length;
    return [
      ['students', String(new Set(loans.map((loan) => loan.studentId)).size), 'Student borrowers', 'students with loans', 'blue'],
      ['library', String((booksData.books || []).length), 'Books in catalogue', 'library collection', 'mint'],
      ['loans', String(activeLoans), 'Active loans', 'not returned', 'amber'],
    ];
  }

  return null;
}

async function resolveStudentId(user) {
  if (user?.role === 'student') { const { data } = await api.get('/student/profile'); return data.profile?.id; }
  if (user?.role === 'parent') { const { data } = await api.get('/parent/summary'); return data.children?.[0]?.id; }
  const { data } = await api.get('/students'); return data.students?.[0]?.id;
}
