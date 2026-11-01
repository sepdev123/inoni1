import { useEffect, useRef, useState } from 'react';
import { Armchair, Bell, BookOpen, BriefcaseBusiness, Bus, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleDollarSign, Clock3, CreditCard, FileText, GraduationCap, HardDrive, LayoutDashboard, Library, LogOut, Map, Menu, Newspaper, Package, Search, Settings, ShieldCheck, Sparkles, Stethoscope, Utensils, UserCircle, Users, WalletCards, X } from 'lucide-react';
import LanguageSwitcher from './LanguageSwitcher';
import BrandLogo from './BrandLogo';
import api, { API_ORIGIN } from '../lib/api';

const itemMap = [
  ['add-department', 'addDepartment', BriefcaseBusiness], ['our-programs', 'ourPrograms', BookOpen], ['my-courses', 'myCourses', BookOpen], ['ai-engine', 'aiEngine', Sparkles], ['teacher-plans', 'teacherPlans', BookOpen], ['teacher-plan-review', 'teacherPlanReview', ShieldCheck],
  ['overview', 'overview', LayoutDashboard], ['class-subject', 'classSubject', BookOpen], ['students', 'students', GraduationCap], ['students-health', 'studentsHealth', Stethoscope], ['admissions', 'admissions', Users], ['recruitment', 'recruitment', BriefcaseBusiness], ['academics', 'academics', BookOpen], ['exam-allocation', 'examAllocation', Armchair], ['discipline', 'discipline', ShieldCheck], ['permission', 'permission', ShieldCheck], ['security-guard', 'security', ShieldCheck], ['teacher_attendance', 'teacherAttendance', Clock3], ['attendance', 'attendance', CalendarDays], ['salary', 'salary', CircleDollarSign], ['finance', 'finance', CircleDollarSign], ['payment', 'payment', CreditCard], ['student-pocket-money', 'pocketMoney', CircleDollarSign], ['parent-payment', 'payment', CreditCard], ['library', 'library', Library], ['transport', 'transport', Bus], ['study-trip', 'studyTrip', Map], ['inventory', 'inventory', Package], ['news', 'news', Newspaper], ['notices', 'notices', Bell], ['documents', 'documents', FileText], ['timetable', 'timetable', CalendarDays], ['teachers', 'teachers', Users], ['reports', 'reports', FileText], ['homework', 'academics', BookOpen], ['feeding', 'feeding', Utensils], ['expenses', 'finance', CircleDollarSign], ['loans', 'library', Library], ['settings', 'settings', Settings],
  ['parents', 'parents', Users],
  ['budget-master', 'budget', WalletCards],
  ['storage-monitoring', 'storageMonitoring', HardDrive], ['school-settlement-account', 'settlementAccount', CreditCard],
];
const paymentChildren = [
  ['payment-summary', 'Payment Dashboard'],
  ['payment-history', 'Payment History'],
  ['payment-category-change', 'Change Payment Category'],
];
const PAYMENT_PAGES = paymentChildren.map(([page]) => page);

const BUDGET_ROLES = ['admin', 'school_director', 'school_admin', 'accountant'];

const roleItems = {
  admin: ['overview', 'add-department', 'students', 'parents', 'admissions', 'recruitment', 'academics', 'exam-allocation', 'academic-years', 'ai-engine', 'discipline', 'permission', 'security-guard', 'teacher_attendance', 'attendance', 'salary', 'finance', 'payment', 'student-pocket-money', 'school-settlement-account', 'storage-monitoring', 'library', 'transport', 'study-trip', 'feeding', 'expenses', 'inventory', 'news', 'notices', 'documents', 'timetable', 'teachers', 'reports', 'teacher-plan-review', 'settings'],
  dos: ['overview', 'class-subject', 'students', 'parents', 'admissions', 'academics', 'exam-allocation', 'academic-years', 'ai-engine', 'discipline', 'permission', 'security-guard', 'teacher_attendance', 'attendance', 'salary', 'library', 'transport', 'study-trip', 'feeding', 'news', 'notices', 'documents', 'timetable', 'teachers', 'reports', 'teacher-plans', 'settings'],
  doc: ['overview', 'students', 'admissions', 'recruitment', 'academics', 'ai-engine', 'discipline', 'permission', 'security-guard', 'teacher_attendance', 'attendance', 'salary', 'news', 'notices', 'documents', 'timetable', 'teachers', 'reports', 'settings'],
  doctor: ['overview', 'students', 'permission', 'students-health', 'salary'],
  teacher: ['overview', 'students', 'academics', 'exam-allocation', 'ai-engine', 'discipline', 'permission', 'teacher_attendance', 'salary', 'our-programs', 'teacher-plans', 'attendance', 'library', 'feeding', 'notices', 'timetable', 'homework', 'reports', 'settings'],
  parent: ['overview', 'exam-allocation', 'ai-engine', 'attendance', 'finance', 'payment', 'student-pocket-money', 'academics', 'library', 'transport', 'study-trip', 'permission', 'notices', 'reports', 'homework', 'feeding', 'settings'],
  accountant: ['overview', 'students', 'parents', 'academics', 'ai-engine', 'salary', 'finance', 'payment', 'student-pocket-money', 'school-settlement-account', 'library', 'transport', 'feeding', 'inventory', 'permission', 'teacher_attendance', 'expenses', 'notices', 'settings'],
  librarian: ['overview', 'students', 'academics', 'ai-engine', 'salary', 'library', 'permission', 'teacher_attendance', 'notices', 'settings'],
  student: ['overview', 'ai-engine', 'academics', 'my-courses', 'exam-allocation', 'discipline', 'permission', 'attendance', 'finance', 'student-pocket-money', 'library', 'transport', 'notices', 'reports', 'homework', 'settings'],
  security_guard: ['overview', 'security-guard', 'ai-engine', 'notices', 'documents', 'permission', 'salary', 'settings'],
};
for (const role of BUDGET_ROLES) {
  roleItems[role] = [...(roleItems[role] || roleItems.admin), 'budget-master'];
}

export default function AppShell({ t, language, onLanguageChange, user, activePage, onNavigate, onLogout, children }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [schoolBranding, setSchoolBranding] = useState(null);
  const [failedSchoolLogo, setFailedSchoolLogo] = useState('');
  const [feedingExpanded, setFeedingExpanded] = useState(activePage?.startsWith('feeding'));
  const [financeExpanded, setFinanceExpanded] = useState(activePage?.startsWith('school-') || activePage === 'finance' || activePage === 'finance-dashboard' || activePage === 'money-tracking' || activePage === 'expenses');
  const [paymentExpanded, setPaymentExpanded] = useState(PAYMENT_PAGES.includes(activePage) || activePage === 'parent-payment');
  const [libraryExpanded, setLibraryExpanded] = useState(activePage?.startsWith('library'));
  const [healthExpanded, setHealthExpanded] = useState(activePage === 'students-health' || activePage?.startsWith('health-'));
  const [pocketMoneyExpanded, setPocketMoneyExpanded] = useState(activePage?.startsWith('pocket-money'));
  const [teacherPlansExpanded, setTeacherPlansExpanded] = useState(activePage?.startsWith('teacher-plan-'));
  const [classSubjectExpanded, setClassSubjectExpanded] = useState(activePage?.startsWith('class-subject-'));
  const [salaryExpanded, setSalaryExpanded] = useState(activePage?.startsWith('salary-'));
  const [paymentReminder, setPaymentReminder] = useState(null);
  const dismissedPaymentReminders = useRef(new Set());
  const sidebarNavRef = useRef(null);
  const available = roleItems[user?.role] || roleItems.admin;
  const isStudent = user?.role === 'student';
  const roleAcademicYears = ['admin', 'dos'].includes(user?.role);
  const academicYearItem = ['academic-years', 'academicYears', CalendarDays];
  const navItems = [...itemMap.filter(([id]) => available.includes(id)
    && (id !== 'budget-master' || BUDGET_ROLES.includes(user?.role))
    && (id !== 'school-settlement-account' || ['admin', 'school_director', 'school_admin', 'accountant'].includes(user?.role))
    && !(available.includes('finance') && ['transport', 'feeding', 'expenses'].includes(id))), ...(roleAcademicYears && !available.includes('academic-years') ? [academicYearItem] : [])];
  const overviewIndex = navItems.findIndex(([id]) => id === 'overview');
  if (['admin', 'dos', 'teacher'].includes(user?.role) && overviewIndex > 0) navItems.unshift(...navItems.splice(overviewIndex, 1));
  const labelById = Object.fromEntries(
    [...itemMap, ['academic-years', 'academicYears']].map(([id, key]) => [
      id,
      id === 'study-trip'
        ? 'Study Trip'
        : id === 'add-department'
          ? 'Add Department'
          : id === 'our-programs'
            ? 'Our Programs'
            : id === 'my-courses'
              ? 'My Courses'
              : id === 'permission'
                ? 'Permission'
                : id === 'security-guard'
                  ? 'Security guard'
                  : id === 'teacher_attendance'
                    ? 'Department attendance'
                    : (t[key] || (id === 'academic-years' ? 'Academic year' : id)),
    ]),
  );
  Object.assign(labelById, {
    'finance-dashboard': 'Finance Dashboard',
    'money-tracking': 'Money Tracking',
    'class-subject': 'Class & Subject',
    salary: 'Salary',
    'school-fees': 'School Fees',
    'school-feeding': 'School Feeding',
    'school-transport': 'Transport',
    'school-uniform': 'School Uniform',
    'school-materials': 'School Materials',
    'parent-payment': 'Payment',
    payment: 'Payment',
    'student-pocket-money': 'Student Pocket Money',
    'pocket-money-dashboard': 'Pocket Money Dashboard',
    'pocket-money-withdraw': 'Student Withdraw',
    'pocket-money-reports': 'Reports',
    'pocket-money-settings': 'Parent Settings',
    'storage-monitoring': 'Storage Monitoring',
    'school-settlement-account': 'Settlement Account & Reports',
    ...(['admin', 'school_director', 'school_admin', 'dos', 'doc'].includes(user?.role) ? { documents: 'Publications' } : {}),
    recruitment: 'Recruitment',
    'budget-master': 'Budget',
    'teacher-plans': user?.role === 'dos' ? 'Teacher plan dashboard' : 'Teacher plan',
    'teacher-plan-review': 'Teacher plan review',
  });

  const profileItems = [
    ['Profile', user?.role === 'student' ? 'profile' : 'settings', UserCircle],
    ...(['admin', 'school_director', 'school_admin'].includes(user?.role) ? [['Storage Monitoring', 'storage-monitoring', HardDrive]] : []),
    ...(['admin', 'school_director', 'school_admin', 'dos', 'doc'].includes(user?.role) ? [['Publications', 'documents', Newspaper]] : []),
    ...(user?.role === 'student' ? [['Grades', 'reports', GraduationCap]] : []),
    ...(user?.role === 'student' ? [['Reports', 'reports', FileText]] : []),
    ['Calendar', 'academic-years', CalendarDays],
    ['Private files', 'private-files', FileText],
    ['Preferences', 'settings', Settings],
  ];

  const avatarUrl = user?.photoKey || user?.photoUrl;
  const initials = user?.name?.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase() || 'FK';
  const currentUrl = typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/';
  const sidebarWidthClass = sidebarCollapsed ? 'w-[90px]' : 'w-[264px]';
  const mainPaddingClass = sidebarCollapsed ? 'lg:pl-[90px]' : 'lg:pl-[264px]';
  const activeSidebarPage = activePage === 'expenses' ? 'expenses' : activePage;
  const feedingIsActive = activePage?.startsWith('feeding');
  const financeIsActive = ['finance', 'finance-dashboard', 'money-tracking', 'school-fees', 'school-feeding', 'school-transport', 'school-uniform', 'school-materials', 'expenses'].includes(activePage) || (available.includes('finance') && activePage?.startsWith('feeding'));
  const paymentIsActive = PAYMENT_PAGES.includes(activePage) || activePage === 'parent-payment';
  const libraryIsActive = activePage === 'library' || activePage?.startsWith('library-');
  const teacherPlansIsActive = activePage?.startsWith('teacher-plan-');
  const classSubjectIsActive = activePage?.startsWith('class-subject-');
  const classSubjectChildren = [
    ['class-subject-dashboard', 'Dashboard'],
    ['class-subject-classes', 'Classes'],
    ['class-subject-subjects', 'Subjects'],
    ['class-subject-teachers', 'Add teacher on class'],
  ];
  const salaryChildren = ['admin', 'school_admin', 'school_director'].includes(user?.role)
    ? [['salary-dashboard', 'Payroll Overview'], ['salary-structure', 'Salary Structure'], ['salary-generate', 'Generate Payroll'], ['salary-savings', 'Savings & Deductions'], ['salary-taxes', 'Taxes & Deductions'], ['salary-approval', 'Approve Payroll'], ['salary-payments', 'Salary Payments'], ['salary-payslips', 'Payslips'], ['salary-reports', 'Payroll Reports'], ['salary-reclamations', 'Reclamations']]
    : user?.role === 'accountant'
      ? [['salary-dashboard', 'Payroll Overview'], ['salary-generate', 'Generate Payroll'], ['salary-payments', 'Salary Payments'], ['salary-payslips', 'Payslips'], ['salary-reports', 'Payroll Reports'], ['salary-reclamations', 'Reclamations']]
      : [['salary-payslips', 'Payslips'], ['salary-reclamations', 'Reclamations']];
  const salaryIsActive = activePage?.startsWith('salary-');
  const healthIsActive = activePage === 'students-health' || activePage?.startsWith('health-');
  const pocketMoneyIsActive = activePage?.startsWith('pocket-money');
  const pocketMoneyChildren = [
    ['pocket-money-dashboard', 'Dashboard'],
    ...(['admin', 'super_admin', 'school_director', 'school_admin', 'accountant'].includes(user?.role) ? [['pocket-money-withdraw', 'Student Withdraw']] : []),
    ['pocket-money-reports', 'Reports'],
    ...(user?.role === 'parent' ? [['pocket-money-settings', 'Parent Settings']] : []),
  ];
  const healthChildren = [
    ['health-dashboard', 'Health Dashboard'],
    ['health-records', 'Student Health Records'],
    ['health-incidents', 'Health Incidents'],
    ['health-visits', 'Medical Visits'],
    ['health-medications', 'Medication Records'],
    ['health-inventory', 'Medicine Inventory'],
    ['health-referrals', 'Medical Referrals'],
    ['health-followups', 'Follow-ups'],
    ['health-notifications', 'Parent Notifications'],
    ['health-reports', 'Health Reports'],
    ['health-settings', 'Health Settings'],
  ];
  const teacherPlanChildren = user?.role === 'dos'
    ? [['teacher-plan-dashboard', 'Dashboard'], ['teacher-plan-reports', 'Reports'], ['teacher-plan-review', 'Plan review'], ['teacher-plan-test-review', 'Test review'], ['teacher-plan-doc-scoring', 'Doc scoring'], ['teacher-plan-reclamations', 'Reclamation']]
    : [
      ['teacher-plan-dashboard', 'Dashboard'],
      ['teacher-plan-planning', 'Planning years'],
      ['teacher-plan-performance', 'Plan performance'],
      ['teacher-plan-reports', 'Reports'],
      ['teacher-plan-appeals', 'Reclamation'],
    ];
  const visiblePaymentChildren = ['admin', 'accountant'].includes(user?.role)
    ? paymentChildren
    : user?.role === 'parent'
      ? [['parent-payment', 'Make a Payment'], ['payment-history', 'Payment History']]
      : [];
  const libraryChildren = ['admin', 'super_admin', 'school_director', 'school_admin', 'dos', 'librarian'].includes(user?.role)
    ? [['library', 'Dashboard'], ['library-books', 'Book catalog'], ['library-categories', 'Categories'], ['library-authors', 'Authors'], ['library-publishers', 'Publishers'], ['library-copies', 'Copies & inventory'], ['library-members', 'Members'], ['library-loans', 'Loans'], ['library-returns', 'Returns'], ['library-reservations', 'Reservations'], ['library-overdue', 'Overdue loans'], ['library-lost-damaged', 'Lost / damaged'], ['library-fines', 'Fines & payments'], ['library-digital', 'Digital library'], ['library-reports', 'Reports'], ['library-settings', 'Settings']]
    : user?.role === 'accountant'
      ? [['library', 'Dashboard'], ['library-fines', 'Fines & payments'], ['library-reports', 'Reports']]
      : [['library', 'Dashboard'], ['library-books', 'Book catalog'], ['library-loans', 'My loans'], ['library-reservations', 'Reservations'], ['library-digital', 'Digital library']];
  const financeChildren = [
    ['finance-dashboard', 'Finance Dashboard'],
    ...(['admin', 'school_director', 'school_admin', 'accountant'].includes(user?.role) ? [['money-tracking', 'Money Tracking']] : []),
    ['school-fees', 'School Fees'],
    ...(available.includes('feeding') ? [['school-feeding', 'School Feeding']] : []),
    ...(available.includes('transport') ? [['school-transport', 'Transport']] : []),
    ...(['admin', 'super_admin', 'school_director', 'school_admin', 'accountant'].includes(user?.role) ? [['school-uniform', 'School Uniform'], ['school-materials', 'School Materials']] : ['parent', 'student'].includes(user?.role) ? [['school-uniform', 'School Uniform'], ['school-materials', 'School Materials']] : []),
  ];
  const feedingChildren = [
    ['feeding-parent', "My Children's Meals"],
    ['feeding-parent-finance', 'School Feeding'],
    ['feeding-parent-plans', 'Meal Plan'],
    ['feeding-dashboard', 'Dashboard'],
    ['feeding-daily', 'Daily Feeding'],
    ['feeding-meal-plans', 'Meal Plans'],
    ['feeding-stock', 'Food Stock'],
    ['feeding-food-items', 'Food Items'],
    ['feeding-suppliers', 'Suppliers'],
    ['feeding-expenses', 'Feeding Expenses'],
    ['feeding-reports', 'Reports'],
  ];
  const visibleFeedingChildren = user?.role === 'parent'
    ? feedingChildren.filter(([id]) => ['feeding-parent', 'feeding-parent-finance', 'feeding-parent-plans'].includes(id))
    : user?.role === 'teacher'
      ? feedingChildren.filter(([id]) => id === 'feeding-daily')
      : feedingChildren.filter(([id]) => id !== 'feeding-parent' && id !== 'feeding-parent-plans');

  const scrollSidebar = (direction) => {
    const nav = sidebarNavRef.current;
    if (!nav) return;
    nav.scrollBy({ top: direction === 'up' ? -140 : 140, behavior: 'smooth' });
  };

  useEffect(() => {
    const closeProfile = (event) => {
      if (!event.target.closest('[data-profile-menu]')) setProfileOpen(false);
    };
    document.addEventListener('click', closeProfile);
    return () => document.removeEventListener('click', closeProfile);
  }, []);

  useEffect(() => {
    let active = true;
    const schoolKey = `${user?.role || ''}:${user?.schoolId ?? ''}`;
    api.get('/schools')
      .then(({ data }) => {
        if (!active) return;
        const schools = Array.isArray(data.schools) ? data.schools : [];
        const school = user?.schoolId
          ? schools.find((item) => String(item.id) === String(user.schoolId))
          : schools.length === 1 ? schools[0] : null;
        setSchoolBranding({ key: schoolKey, school: school || null });
      })
      .catch((error) => {
        if (active) console.error('[FKAMS school branding] Could not load school details:', error.response?.data?.error || error.message);
      });
    return () => { active = false; };
  }, [user?.role, user?.schoolId]);
  const schoolKey = `${user?.role || ''}:${user?.schoolId ?? ''}`;
  const currentSchool = schoolBranding?.key === schoolKey ? schoolBranding.school : null;
  const schoolLogoUrl = currentSchool?.logoUrl || '';
  const schoolLogoKey = schoolLogoUrl ? `${currentSchool.id}:${schoolLogoUrl}` : '';

  useEffect(() => {
    if (user?.role !== 'parent') return undefined;

    let active = true;
    const loadPaymentReminder = async () => {
      try {
        const { data } = await api.get('/notifications');
        if (!active) return;
        const reminder = (data.notifications || []).find((notification) =>
          notification.title === 'Kwibutsa ubwishyu bw’ishuri'
          && !notification.readAt
          && !dismissedPaymentReminders.current.has(String(notification.id)));
        setPaymentReminder(reminder || null);
      } catch (error) {
        if (active) console.error('[FKAMS parent payment reminder] Could not load notifications:', error.response?.data?.error || error.message);
      }
    };

    void loadPaymentReminder();
    const interval = window.setInterval(() => void loadPaymentReminder(), 15_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [user?.role, user?.sub]);

  const openPaymentReminder = async () => {
    if (!paymentReminder) return;
    const reminder = paymentReminder;
    dismissedPaymentReminders.current.add(String(reminder.id));
    setPaymentReminder(null);
    onNavigate('parent-payment');
    try {
      await api.patch(`/notifications/${reminder.id}/read`);
    } catch (error) {
      console.error('[FKAMS parent payment reminder] Could not mark notification as read:', error.response?.data?.error || error.message);
    }
  };

  const dismissPaymentReminder = () => {
    if (paymentReminder) dismissedPaymentReminders.current.add(String(paymentReminder.id));
    setPaymentReminder(null);
  };

  return (
    <div className="min-h-screen bg-[#f4f8f9] text-slate-800">
      {user?.role === 'parent' && paymentReminder && <div className="pointer-events-none fixed inset-x-0 top-3 z-[100] flex justify-center px-3 sm:top-5 sm:px-5">
        <div className="pointer-events-auto relative w-full max-w-3xl overflow-hidden rounded-2xl border border-blue-200 bg-white shadow-[0_20px_55px_rgba(15,45,90,0.25)] ring-1 ring-black/5">
          <button type="button" onClick={() => void openPaymentReminder()} className="group flex w-full items-start gap-3 border-l-4 border-blue-700 p-4 pr-12 text-left transition hover:bg-blue-50/70 sm:gap-4 sm:p-5 sm:pr-14">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-800 transition group-hover:bg-blue-100"><WalletCards size={21} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-extrabold text-slate-900">{paymentReminder.title}</span>
              <span className="mt-1 block line-clamp-3 text-xs leading-5 text-slate-600 sm:text-sm">{paymentReminder.message}</span>
              <span className="mt-3 inline-flex items-center gap-2 rounded-lg bg-blue-800 px-3 py-2 text-xs font-bold text-white transition group-hover:bg-blue-900">Kanda hano ujye kuri Payment <ChevronRight size={15} /></span>
            </span>
          </button>
          <button type="button" aria-label="Close payment reminder" title="Close reminder" onClick={dismissPaymentReminder} className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 sm:right-4 sm:top-4"><X size={18} /></button>
        </div>
      </div>}
      {mobileOpen && <button aria-label="Close navigation" onClick={() => setMobileOpen(false)} className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden" />}

      <aside className={`fixed inset-y-0 left-0 z-40 flex flex-col border-l-0 border-t-0 border-b-0 border-r border-slate-200 bg-gradient-to-b from-[#dfeff6] via-[#eaf5ff] to-[#f7fbff] px-3 py-5 shadow-[0_20px_40px_rgba(9,90,120,0.15)] backdrop-blur-lg transition-all duration-200 lg:translate-x-0 ${isStudent ? 'student-sidebar' : ''} ${sidebarWidthClass} ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex items-center gap-3 px-1">
          <BrandLogo tone="light" showName={!sidebarCollapsed} className={sidebarCollapsed ? 'justify-center' : ''} />
          <button className="ml-auto hidden text-slate-400 hover:text-slate-700 lg:inline-flex" onClick={() => setSidebarCollapsed((value) => !value)} aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            {sidebarCollapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
          </button>
          <button className="ml-auto text-slate-400 lg:hidden" onClick={() => setMobileOpen(false)} aria-label="Close"><X size={18} /></button>
        </div>

        <div className="mt-5 h-px w-full bg-gradient-to-r from-slate-200 via-slate-300 to-slate-200" />

        <div className={`mt-5 flex items-center gap-3 rounded-xl border border-white/70 bg-white/60 p-3 shadow-sm backdrop-blur ${sidebarCollapsed ? 'justify-center px-2' : ''}`}>
          {schoolLogoUrl && failedSchoolLogo !== schoolLogoKey
            ? <img
              src={schoolLogoUrl === '/forever.jpg'
                ? schoolLogoUrl
                : schoolLogoUrl.startsWith('http://') || schoolLogoUrl.startsWith('https://')
                  ? schoolLogoUrl
                  : `${API_ORIGIN}/${schoolLogoUrl.replace(/^\/+/, '')}`}
              alt={`${currentSchool.schoolName || 'School'} logo`}
              onError={() => setFailedSchoolLogo(schoolLogoKey)}
              className={`rounded-lg border border-slate-200 bg-white object-contain ${sidebarCollapsed ? 'h-8 w-8' : 'h-9 w-9 sm:h-10 sm:w-10'}`}
            />
            : <span className={`grid shrink-0 place-items-center rounded-lg border border-slate-200 bg-white text-cyan-800 ${sidebarCollapsed ? 'h-8 w-8' : 'h-9 w-9 sm:h-10 sm:w-10'}`}><GraduationCap size={18} /></span>}
          {!sidebarCollapsed && (
            <div className="min-w-0 flex-1">
              <b className="block truncate text-[11px]">{currentSchool?.schoolName || 'School workspace'}</b>
              <span className="block text-[10px] text-slate-400">{isStudent ? 'Student learning space' : 'School workspace'}</span>
            </div>
          )}
          {!sidebarCollapsed && <ChevronDown size={15} className="text-slate-400" />}
        </div>

        {isStudent && !sidebarCollapsed && (
          <div className="student-welcome-card mt-4 flex items-center gap-3 rounded-2xl border border-white/80 bg-white/70 p-3 shadow-sm">
            <Avatar src={avatarUrl} initials={initials} />
            <div className="min-w-0 flex-1">
              <span className="block text-[9px] font-bold uppercase tracking-[0.14em] text-cyan-700">Welcome back</span>
              <b className="mt-0.5 block truncate text-xs text-slate-800">{user?.name || 'Student'}</b>
              <span className="mt-0.5 block text-[10px] text-slate-500">Student account</span>
            </div>
            <span className="student-status-dot" aria-label="Account active" title="Account active" />
          </div>
        )}

        {!sidebarCollapsed && <p className="mb-2 mt-6 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">{isStudent ? 'Your learning' : 'Workspace'}</p>}

        <div className="mt-2 flex items-center justify-between gap-2 px-1">
          <button
            type="button"
            onClick={() => scrollSidebar('up')}
            aria-label="Scroll sidebar up"
            className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white/70 text-slate-500 shadow-sm transition hover:text-slate-700"
          >
            <ChevronUp size={14} />
          </button>
          <span className="text-[9px] font-semibold uppercase tracking-[0.18em] text-slate-400">{isStudent ? 'Student menu' : 'Navigate'}</span>
          <button
            type="button"
            onClick={() => scrollSidebar('down')}
            aria-label="Scroll sidebar down"
            className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white/70 text-slate-500 shadow-sm transition hover:text-slate-700"
          >
            <ChevronDown size={14} />
          </button>
        </div>

        <nav ref={sidebarNavRef} className="mt-2 space-y-1 overflow-y-auto overscroll-contain pr-1 scrollbar-thin scrollbar-track-transparent scrollbar-thumb-slate-300 scroll-smooth" style={{ maxHeight: 'calc(100vh - 340px)' }}>
          {navItems.map(([id, _key, Icon]) => id === 'salary' ? (
            <div key={id} className="space-y-1">
              <div className="flex items-center gap-1">
                <button type="button" title="Salary" onClick={() => { setSalaryExpanded(true); onNavigate(salaryChildren[0]?.[0] || 'salary-payslips'); setMobileOpen(false); }} className={`student-sidebar-link flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${sidebarCollapsed ? 'justify-center px-2' : ''} ${salaryIsActive ? 'student-sidebar-active bg-[#0f6a8a] text-white shadow-sm shadow-cyan-900/10' : 'student-sidebar-idle text-slate-600 hover:bg-white/60 hover:text-slate-800'}`}>
                  <Icon size={17} className={salaryIsActive ? 'text-white' : 'text-slate-500'} />
                  {!sidebarCollapsed && <span>Salary</span>}
                </button>
                {!sidebarCollapsed && <button type="button" aria-label={salaryExpanded ? 'Collapse Salary navigation' : 'Expand Salary navigation'} onClick={() => setSalaryExpanded((expanded) => !expanded)} className="rounded-lg p-2 text-slate-500 hover:bg-white/70"><ChevronDown size={14} className={`transition-transform ${salaryExpanded ? 'rotate-180' : ''}`} /></button>}
              </div>
              {!sidebarCollapsed && salaryExpanded && <div className="ml-4 space-y-1 border-l border-cyan-200 pl-2">
                {salaryChildren.map(([childId, label]) => <button key={childId} type="button" onClick={() => { onNavigate(childId); setMobileOpen(false); }} className={`w-full rounded-lg px-3 py-2 text-left text-[11px] font-semibold transition ${activePage === childId ? 'bg-cyan-100 text-cyan-900' : 'text-slate-500 hover:bg-white/70 hover:text-slate-800'}`}>{label}</button>)}
              </div>}
            </div>
          ) : id === 'class-subject' ? (
            <div key={id} className="space-y-1">
              <div className="flex items-center gap-1">
                <button type="button" title={labelById[id]} onClick={() => { setClassSubjectExpanded(true); onNavigate('class-subject-dashboard'); setMobileOpen(false); }} className={`student-sidebar-link flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${sidebarCollapsed ? 'justify-center px-2' : ''} ${classSubjectIsActive ? 'student-sidebar-active bg-[#0f6a8a] text-white shadow-sm shadow-cyan-900/10' : 'student-sidebar-idle text-slate-600 hover:bg-white/60 hover:text-slate-800'}`}>
                  <Icon size={17} className={classSubjectIsActive ? 'text-white' : 'text-slate-500'} />
                  {!sidebarCollapsed && <span>{labelById[id]}</span>}
                </button>
                {!sidebarCollapsed && <button type="button" aria-label={classSubjectExpanded ? 'Collapse Class & Subject navigation' : 'Expand Class & Subject navigation'} onClick={() => setClassSubjectExpanded((expanded) => !expanded)} className="rounded-lg p-2 text-slate-500 hover:bg-white/70"><ChevronDown size={14} className={`transition-transform ${classSubjectExpanded ? 'rotate-180' : ''}`} /></button>}
              </div>
              {!sidebarCollapsed && classSubjectExpanded && <div className="ml-4 space-y-1 border-l border-cyan-200 pl-2">
                {classSubjectChildren.map(([childId, label]) => <button key={childId} type="button" onClick={() => { onNavigate(childId); setMobileOpen(false); }} className={`w-full rounded-lg px-3 py-2 text-left text-[11px] font-semibold transition ${activePage === childId ? 'bg-cyan-100 text-cyan-900' : 'text-slate-500 hover:bg-white/70 hover:text-slate-800'}`}>{label}</button>)}
              </div>}
            </div>
          ) : id === 'students-health' ? (
            <div key={id} className="space-y-1">
              <div className="flex items-center gap-1">
                <button type="button" title="Students Health" onClick={() => { setHealthExpanded(true); onNavigate('health-dashboard'); setMobileOpen(false); }} className={`student-sidebar-link flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${sidebarCollapsed ? 'justify-center px-2' : ''} ${healthIsActive ? 'student-sidebar-active bg-[#0f6a8a] text-white shadow-sm shadow-cyan-900/10' : 'student-sidebar-idle text-slate-600 hover:bg-white/60 hover:text-slate-800'}`}>
                  <Icon size={17} className={healthIsActive ? 'text-white' : 'text-slate-500'} />
                  {!sidebarCollapsed && <span>Students Health</span>}
                </button>
                {!sidebarCollapsed && <button type="button" aria-label={healthExpanded ? 'Collapse Students Health navigation' : 'Expand Students Health navigation'} onClick={() => setHealthExpanded((expanded) => !expanded)} className="rounded-lg p-2 text-slate-500 hover:bg-white/70"><ChevronDown size={14} className={`transition-transform ${healthExpanded ? 'rotate-180' : ''}`} /></button>}
              </div>
              {!sidebarCollapsed && healthExpanded && <div className="ml-4 space-y-1 border-l border-cyan-200 pl-2">
                {healthChildren.map(([childId, label]) => <button key={childId} type="button" onClick={() => { onNavigate(childId); setMobileOpen(false); }} className={`w-full rounded-lg px-3 py-2 text-left text-[11px] font-semibold transition ${activePage === childId ? 'bg-cyan-100 text-cyan-900' : 'text-slate-500 hover:bg-white/70 hover:text-slate-800'}`}>{label}</button>)}
              </div>}
            </div>
          ) : id === 'student-pocket-money' ? (
            <div key={id} className="space-y-1">
              <div className="flex items-center gap-1">
                <button type="button" title={labelById[id]} onClick={() => { setPocketMoneyExpanded(true); onNavigate('pocket-money-dashboard'); setMobileOpen(false); }} className={`student-sidebar-link flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${sidebarCollapsed ? 'justify-center px-2' : ''} ${pocketMoneyIsActive ? 'student-sidebar-active bg-[#0f6a8a] text-white shadow-sm shadow-cyan-900/10' : 'student-sidebar-idle text-slate-600 hover:bg-white/60 hover:text-slate-800'}`}>
                  <Icon size={17} className={pocketMoneyIsActive ? 'text-white' : 'text-slate-500'} />
                  {!sidebarCollapsed && <span>Student Pocket Money</span>}
                </button>
                {!sidebarCollapsed && <button type="button" aria-label={pocketMoneyExpanded ? 'Collapse Student Pocket Money navigation' : 'Expand Student Pocket Money navigation'} onClick={() => setPocketMoneyExpanded((expanded) => !expanded)} className="rounded-lg p-2 text-slate-500 hover:bg-white/70"><ChevronDown size={14} className={`transition-transform ${pocketMoneyExpanded ? 'rotate-180' : ''}`} /></button>}
              </div>
              {!sidebarCollapsed && pocketMoneyExpanded && <div className="ml-4 space-y-1 border-l border-cyan-200 pl-2">
                {pocketMoneyChildren.map(([childId, label]) => <button key={childId} type="button" onClick={() => { onNavigate(childId); setMobileOpen(false); }} className={`w-full rounded-lg px-3 py-2 text-left text-[11px] font-semibold transition ${activePage === childId ? 'bg-cyan-100 text-cyan-900' : 'text-slate-500 hover:bg-white/70 hover:text-slate-800'}`}>{label}</button>)}
              </div>}
            </div>
          ) : id === 'teacher-plans' ? (
            <div key={id} className="space-y-1">
              <div className="flex items-center gap-1">
                <button type="button" title={labelById[id]} onClick={() => { setTeacherPlansExpanded(true); onNavigate('teacher-plan-dashboard'); setMobileOpen(false); }} className={`student-sidebar-link flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${sidebarCollapsed ? 'justify-center px-2' : ''} ${teacherPlansIsActive ? 'student-sidebar-active bg-[#0f6a8a] text-white shadow-sm shadow-cyan-900/10' : 'student-sidebar-idle text-slate-600 hover:bg-white/60 hover:text-slate-800'}`}>
                  <Icon size={17} className={teacherPlansIsActive ? 'text-white' : 'text-slate-500'} />
                  {!sidebarCollapsed && <span>{labelById[id]}</span>}
                </button>
                {!sidebarCollapsed && <button type="button" aria-label={teacherPlansExpanded ? 'Collapse Teacher plan navigation' : 'Expand Teacher plan navigation'} onClick={() => setTeacherPlansExpanded((expanded) => !expanded)} className="rounded-lg p-2 text-slate-500 hover:bg-white/70"><ChevronDown size={14} className={`transition-transform ${teacherPlansExpanded ? 'rotate-180' : ''}`} /></button>}
              </div>
              {!sidebarCollapsed && teacherPlansExpanded && <div className="ml-4 space-y-1 border-l border-cyan-200 pl-2">
                {teacherPlanChildren.map(([childId, label]) => <button key={childId} type="button" onClick={() => { onNavigate(childId); setMobileOpen(false); }} className={`w-full rounded-lg px-3 py-2 text-left text-[11px] font-semibold transition ${activePage === childId ? 'bg-cyan-100 text-cyan-900' : 'text-slate-500 hover:bg-white/70 hover:text-slate-800'}`}>{label}</button>)}
              </div>}
            </div>
          ) : id === 'teacher-plan-review' ? (
            <button key={id} type="button" title={labelById[id]} onClick={() => { onNavigate(id); setMobileOpen(false); }} className={`student-sidebar-link flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${sidebarCollapsed ? 'justify-center px-2' : ''} ${activePage === id ? 'student-sidebar-active bg-[#0f6a8a] text-white shadow-sm shadow-cyan-900/10' : 'student-sidebar-idle text-slate-600 hover:bg-white/60 hover:text-slate-800'}`}>
              <Icon size={17} className={activePage === id ? 'text-white' : 'text-slate-500'} />
              {!sidebarCollapsed && <span>{labelById[id]}</span>}
            </button>
          ) : id === 'library' ? (
            <div key={id} className="space-y-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title={labelById[id]}
                  onClick={() => { setLibraryExpanded(true); onNavigate('library'); setMobileOpen(false); }}
                  className={`student-sidebar-link flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${sidebarCollapsed ? 'justify-center px-2' : ''} ${libraryIsActive ? 'student-sidebar-active bg-[#0f6a8a] text-white shadow-sm shadow-cyan-900/10' : 'student-sidebar-idle text-slate-600 hover:bg-white/60 hover:text-slate-800'}`}
                >
                  <Icon size={17} className={libraryIsActive ? 'text-white' : 'text-slate-500'} />
                  {!sidebarCollapsed && <span>Library</span>}
                </button>
                {!sidebarCollapsed && <button type="button" aria-label={libraryExpanded ? 'Collapse Library navigation' : 'Expand Library navigation'} onClick={() => setLibraryExpanded((expanded) => !expanded)} className="rounded-lg p-2 text-slate-500 hover:bg-white/70"><ChevronDown size={14} className={`transition-transform ${libraryExpanded ? 'rotate-180' : ''}`} /></button>}
              </div>
              {!sidebarCollapsed && libraryExpanded && <div className="ml-4 space-y-1 border-l border-cyan-200 pl-2">
                {libraryChildren.map(([childId, label]) => <button
                  key={childId}
                  type="button"
                  onClick={() => { onNavigate(childId); setMobileOpen(false); }}
                  className={`w-full rounded-lg px-3 py-2 text-left text-[11px] font-semibold transition ${activePage === childId ? 'bg-cyan-100 text-cyan-900' : 'text-slate-500 hover:bg-white/70 hover:text-slate-800'}`}
                >{label}</button>)}
              </div>}
            </div>
          ) : id === 'payment' ? (
            <div key={id} className="space-y-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title={labelById[id]}
                  onClick={() => { setPaymentExpanded(true); onNavigate(visiblePaymentChildren[0]?.[0] || 'payment-history'); setMobileOpen(false); }}
                  className={`student-sidebar-link flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${sidebarCollapsed ? 'justify-center px-2' : ''} ${paymentIsActive ? 'student-sidebar-active bg-[#0f6a8a] text-white shadow-sm shadow-cyan-900/10' : 'student-sidebar-idle text-slate-600 hover:bg-white/60 hover:text-slate-800'}`}
                >
                  <Icon size={17} className={paymentIsActive ? 'text-white' : 'text-slate-500'} />
                  {!sidebarCollapsed && <span>Payment</span>}
                </button>
                {!sidebarCollapsed && <button type="button" aria-label={paymentExpanded ? 'Collapse Payment navigation' : 'Expand Payment navigation'} onClick={() => setPaymentExpanded((expanded) => !expanded)} className="rounded-lg p-2 text-slate-500 hover:bg-white/70"><ChevronDown size={14} className={`transition-transform ${paymentExpanded ? 'rotate-180' : ''}`} /></button>}
              </div>
              {!sidebarCollapsed && paymentExpanded && <div className="ml-4 space-y-1 border-l border-cyan-200 pl-2">
                {visiblePaymentChildren.map(([childId, label]) => <button key={childId} type="button" onClick={() => { onNavigate(childId); setMobileOpen(false); }} className={`w-full rounded-lg px-3 py-2 text-left text-[11px] font-semibold transition ${activePage === childId ? 'bg-cyan-100 text-cyan-900' : 'text-slate-500 hover:bg-white/70 hover:text-slate-800'}`}>{label}</button>)}
              </div>}
            </div>
          ) : id === 'finance' ? (
            <div key={id} className="space-y-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title={labelById[id]}
                  onClick={() => { setFinanceExpanded(true); onNavigate('finance-dashboard'); setMobileOpen(false); }}
                  className={`student-sidebar-link flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${sidebarCollapsed ? 'justify-center px-2' : ''} ${financeIsActive ? 'student-sidebar-active bg-[#0f6a8a] text-white shadow-sm shadow-cyan-900/10' : 'student-sidebar-idle text-slate-600 hover:bg-white/60 hover:text-slate-800'}`}
                >
                  <Icon size={17} className={financeIsActive ? 'text-white' : 'text-slate-500'} />
                  {!sidebarCollapsed && <span>Finance</span>}
                </button>
                {!sidebarCollapsed && <button type="button" aria-label={financeExpanded ? 'Collapse Finance navigation' : 'Expand Finance navigation'} onClick={() => setFinanceExpanded((expanded) => !expanded)} className="rounded-lg p-2 text-slate-500 hover:bg-white/70"><ChevronDown size={14} className={`transition-transform ${financeExpanded ? 'rotate-180' : ''}`} /></button>}
              </div>
              {!sidebarCollapsed && financeExpanded && <div className="ml-4 space-y-1 border-l border-cyan-200 pl-2">
                {financeChildren.map(([childId, label]) => <button
                  key={childId}
                  type="button"
                  onClick={() => { onNavigate(childId); setMobileOpen(false); }}
                  className={`w-full rounded-lg px-3 py-2 text-left text-[11px] font-semibold transition ${activePage === childId || (childId === 'school-feeding' && activePage?.startsWith('feeding')) ? 'bg-cyan-100 text-cyan-900' : 'text-slate-500 hover:bg-white/70 hover:text-slate-800'}`}
                >{label}</button>)}
              </div>}
            </div>
          ) : id === 'feeding' ? (
            <div key={id} className="space-y-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title={labelById[id]}
                  onClick={() => { setFeedingExpanded(true); onNavigate('feeding'); setMobileOpen(false); }}
                  className={`student-sidebar-link flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${sidebarCollapsed ? 'justify-center px-2' : ''} ${feedingIsActive ? 'student-sidebar-active bg-[#0f6a8a] text-white shadow-sm shadow-cyan-900/10' : 'student-sidebar-idle text-slate-600 hover:bg-white/60 hover:text-slate-800'}`}
                >
                  <Icon size={17} className={feedingIsActive ? 'text-white' : 'text-slate-500'} />
                  {!sidebarCollapsed && <span>Feeding</span>}
                </button>
                {!sidebarCollapsed && <button type="button" aria-label={feedingExpanded ? 'Collapse Feeding navigation' : 'Expand Feeding navigation'} onClick={() => setFeedingExpanded((expanded) => !expanded)} className="rounded-lg p-2 text-slate-500 hover:bg-white/70"><ChevronDown size={14} className={`transition-transform ${feedingExpanded ? 'rotate-180' : ''}`} /></button>}
              </div>
              {!sidebarCollapsed && feedingExpanded && <div className="ml-4 space-y-1 border-l border-cyan-200 pl-2">
                {visibleFeedingChildren.map(([childId, label]) => <button
                  key={childId}
                  type="button"
                  onClick={() => { onNavigate(childId); setMobileOpen(false); }}
                  className={`w-full rounded-lg px-3 py-2 text-left text-[11px] font-semibold transition ${activePage === childId || (activePage === 'feeding' && childId === (user?.role === 'parent' ? 'feeding-parent' : user?.role === 'teacher' ? 'feeding-daily' : 'feeding-dashboard')) ? 'bg-cyan-100 text-cyan-900' : 'text-slate-500 hover:bg-white/70 hover:text-slate-800'}`}
                >{label}</button>)}
              </div>}
            </div>
          ) : (
            <button
              key={id}
              type="button"
              title={labelById[id]}
              onClick={() => { onNavigate(id); setMobileOpen(false); }}
              className={`student-sidebar-link flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition ${sidebarCollapsed ? 'justify-center px-2' : ''} ${activeSidebarPage === id ? 'student-sidebar-active bg-[#0f6a8a] text-white shadow-sm shadow-cyan-900/10' : 'student-sidebar-idle text-slate-600 hover:bg-white/60 hover:text-slate-800'}`}
            >
              <Icon size={17} className={activeSidebarPage === id ? 'text-white' : 'text-slate-500'} />
              {!sidebarCollapsed && <span>{labelById[id]}</span>}
              {!sidebarCollapsed && id === 'students' && <span className="ml-auto rounded-full bg-white/20 px-2 py-0.5 text-[10px] text-white">150</span>}
            </button>
          ))}
        </nav>

        <div className="mt-auto border-t border-slate-200/80 pt-4">
          {!sidebarCollapsed && (
            <div className="flex items-center justify-center gap-2 text-[10px] text-slate-400">
              {isStudent && <span className="student-status-dot" aria-hidden="true" />}
              <span>{isStudent ? 'Learning space · INONI FKAMS' : 'INONI · FKAMS'}</span>
            </div>
          )}
        </div>
      </aside>

      <main className={`flex min-h-screen flex-col ${mainPaddingClass}`}>
        <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/90 px-5 backdrop-blur-md sm:px-8">
          <div className="flex h-[72px] items-center justify-between">
            <div className="flex items-center gap-3">
              <button onClick={() => setMobileOpen(true)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden" aria-label="Open navigation"><Menu size={21} /></button>
              <div className="hidden items-center gap-2 text-[11px] text-slate-500 sm:flex">
                <span className="text-slate-400">{t.dashboard}</span>
                <span className="text-slate-300">/</span>
                <b className="capitalize text-slate-700">{labelById[activePage] || activePage}</b>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="hidden items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-slate-400 md:flex">
                <Search size={16} />
                <input className="w-40 bg-transparent text-xs outline-none placeholder:text-slate-400" placeholder={t.search} />
              </div>
              <LanguageSwitcher language={language} onChange={onLanguageChange} label={t.language} />
              <button className="relative rounded-xl p-2 text-slate-500 hover:bg-slate-100" aria-label={t.notices}><Bell size={18} /><i className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-rose-400" /></button>

              <div className="relative" data-profile-menu>
                <button onClick={() => setProfileOpen((value) => !value)} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-left hover:border-cyan-300" aria-expanded={profileOpen} aria-label="Open profile menu">
                  <Avatar src={avatarUrl} initials={initials} />
                  <span className="hidden max-w-32 truncate text-xs font-bold text-slate-700 sm:block">{user?.name || 'FKAMS User'}</span>
                  <ChevronDown size={15} className={`text-slate-400 transition-transform ${profileOpen ? 'rotate-180' : ''}`} />
                </button>

                {profileOpen && (
                  <div className="absolute right-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-2xl border border-slate-200 bg-white py-2 shadow-xl">
                    {profileItems.map(([label, target, Icon]) => (
                      <button
                        key={`${label}-${target}`}
                        type="button"
                        onClick={() => { setProfileOpen(false); onNavigate(target); }}
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-800"
                      >
                        <Icon size={15} className="text-slate-400" />
                        {label}
                      </button>
                    ))}
                    <div className="my-1 border-t border-slate-100" />
                    <button onClick={() => { setProfileOpen(false); onLogout(); }} className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-xs font-semibold text-rose-600 hover:bg-rose-50">
                      <LogOut size={15} />
                      Log out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {!(user?.role === 'admin' && activePage === 'overview') && <div className="border-b border-slate-200/80 bg-slate-50/90 px-5 py-2 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500 sm:px-8">
          <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-slate-600">{currentUrl}</span>
        </div>}

        <div className="flex flex-1 flex-col">{children}</div>

        <footer className="mt-auto border-t border-white/15 bg-[#0d4f98] px-5 py-5 text-center text-[11px] text-blue-100 sm:px-8">
          <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 sm:flex-row">
            <span className="font-semibold text-white">Forever King Academy</span>
            <span>© 2025 FKAMS · All rights reserved</span>
          </div>
        </footer>
      </main>
    </div>
  );
}

function Avatar({ src, initials }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const imageUrl = src && (src.startsWith('http://') || src.startsWith('https://') ? src : `${API_ORIGIN}/${src.replace(/^\//, '')}`);
  return imageUrl && !failed ? <img src={imageUrl} alt="" onError={() => setFailed(true)} className="h-8 w-8 rounded-full object-cover" /> : <span className="grid h-8 w-8 place-items-center rounded-full bg-amber-100 text-[10px] font-extrabold text-amber-800">{initials}</span>;
}
