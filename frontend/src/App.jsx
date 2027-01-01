import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import AppShell from './components/AppShell';
import AfricaLoadingScreen from './components/AfricaLoadingScreen.jsx';
const InternalChat = lazy(() => import('./components/InternalChat'));
import WhatsAppButton from './components/WhatsAppButton';
const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage'));
const SuperAdminPlatform = lazy(() => import('./pages/super-admin/SuperAdminPlatform'));
const AttendancePage = lazy(() => import('./pages/AttendancePage'));
const AIEnginePage = lazy(() => import('./pages/AIEnginePage'));
const AcademicYearPage = lazy(() => import('./pages/AcademicYearPage'));
const AccountantDashboardPage = lazy(() => import('./pages/AccountantDashboardPage'));
const BudgetMasterPage = lazy(() => import('./pages/money_in/BudgetMasterPage'));
const ClientHomePage = lazy(() => import('./pages/clientView/ClientHomePage'));
const AboutPage = lazy(() => import('./pages/clientView/AboutPage'));
const AcademicsPage = lazy(() => import('./pages/clientView/AcademicsPage'));
const NewsPage = lazy(() => import('./pages/clientView/NewsPage'));
const InnovationsPage = lazy(() => import('./pages/clientView/InnovationsPage'));
const InventoryPage = lazy(() => import('./pages/InventoryPage'));
const PublicationsPage = lazy(() => import('./pages/clientView/PublicationsPage'));
const CampusLifePage = lazy(() => import('./pages/clientView/CampusLifePage'));
const AdmissionsPage = lazy(() => import('./pages/clientView/AdmissionsPage'));
const ContactPage = lazy(() => import('./pages/clientView/ContactPage'));
const DepartmentDirectoryPage = lazy(() => import('./pages/DepartmentDirectoryPage'));
const DisciplinePage = lazy(() => import('./pages/DisciplinePage'));
const DosClassManagementPage = lazy(() => import('./pages/DosClassManagementPage'));
const DosDashboardPage = lazy(() => import('./pages/DosDashboardPage'));
const SdmsWorkspacePage = lazy(() => import('./pages/SdmsWorkspacePage'));
const FinanceDashboardPage = lazy(() => import('./pages/money_in/FinanceDashboardPage'));
const FinancePaymentSummaryPage = lazy(() => import('./pages/FinancePaymentSummaryPage'));
const FinancePaymentHistoryPage = lazy(() => import('./pages/FinancePaymentHistoryPage'));
const FinancePaymentCategoryChangePage = lazy(() => import('./pages/FinancePaymentCategoryChangePage'));
const MoneyTrackingPage = lazy(() => import('./pages/money_in/MoneyTrackingPage'));
const SchoolFeesPage = lazy(() => import('./pages/money_in/SchoolFeesPage'));
const SchoolSuppliesPage = lazy(() => import('./pages/money_in/SchoolSuppliesPage'));
const ParentPaymentPage = lazy(() => import('./pages/ParentPaymentPage'));
const StudentPocketMoneyPage = lazy(() => import('./pages/StudentPocketMoneyPage'));
const SchoolStoragePage = lazy(() => import('./pages/SchoolStoragePage'));
const SchoolSettlementAccountsPage = lazy(() => import('./pages/SchoolSettlementAccountsPage'));
const SalaryDashboardPage = lazy(() => import('./pages/SalaryDashboardPage'));
const PrivateFilesWorkspace = lazy(() => import('./pages/PrivateFilesWorkspace'));
const LibrarianDashboardPage = lazy(() => import('./pages/LibrarianDashboardPage'));
const LibraryPage = lazy(() => import('./pages/LibraryPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const WelcomePortalPage = lazy(() => import('./pages/WelcomePortalPage'));
const SchoolSignupPage = lazy(() => import('./pages/SchoolSignupPage'));
const RecruitmentPage = lazy(() => import('./pages/RecruitmentPage'));
const RelatedSystemPage = lazy(() => import('./pages/RelatedSystemPage'));
import { SchoolProfileProvider } from './pages/clientView/SchoolProfileProvider';
const ModulePage = lazy(() => import('./pages/ModulePage'));
const StudentsHealthPage = lazy(() => import('./pages/healther/StudentsHealthPage'));
const PermissionPage = lazy(() => import('./pages/PermissionPage'));
const PublicPermissionSlipPage = lazy(() => import('./pages/PermissionSlip'));
const DepartmentAttendanceOnLocation = lazy(() => import('./pages/department_attendance_on_loc'));
const OurProgramsPage = lazy(() => import('./pages/OurProgramsPage'));
const ParentDashboardPage = lazy(() => import('./pages/ParentDashboardPage'));
const ParentManagementPage = lazy(() => import('./pages/ParentManagementPage'));
const SchoolCommunicationsPage = lazy(() => import('./pages/SchoolCommunicationsPage_fixed'));
const SecurityGuardPage = lazy(() => import('./pages/SecurityGuardPage'));
const SecretaryPage = lazy(() => import('./pages/SecretaryPage'));
const RegistrationPage = lazy(() => import('./pages/RegistrationPage'));
const RoleWorkspacePage = lazy(() => import('./pages/RoleWorkspacePage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const StudentDashboardPage = lazy(() => import('./pages/StudentDashboardPage'));
const StudentProfilePage = lazy(() => import('./pages/StudentProfilePage'));
const TeacherDashboardPage = lazy(() => import('./pages/TeacherDashboardPage'));
const TeacherPlanPage = lazy(() => import('./pages/TeacherPlanPage'));
const TestRunnerPage = lazy(() => import('./pages/TestRunnerPage'));
const ExamAllocationPage = lazy(() => import('./pages/ExamAllocationPage'));
const TransportPage = lazy(() => import('./pages/money_in/TransportPage'));
const StudyTripPage = lazy(() => import('./pages/StudyTripPage'));
const FeedingManagementPage = lazy(() => import('./pages/money_in/FeedingManagementPage'));
const UploadTestPage = lazy(() => import('./pages/UploadTestPage'));
const ReportPage = lazy(() => import('./pages/ReportPage'));
const AuditPage = lazy(() => import('./pages/AuditPage'));
import { getLanguage, translations } from './lib/i18n';
import api from './lib/api';

const relatedSystemRoute = (pathname) => {
	const match = pathname.match(/^\/related-systems\/([^/]+)(?:\/([^/]+))?\/?$/);
	if (!match) return null;
	return { system: match[1], destination: match[2] || 'home' };
};

const normalizeUserRole = (user) => user?.role === 'admin' ? { ...user, role: 'school_admin' } : user;

const publicPagePaths = {
	about: '/about',
	academics: '/academics',
	news: '/news',
	innovations: '/innovations',
	publications: '/publications',
	campus: '/campus-life',
	admissions: '/admissions',
	contact: '/contact',
	addSchool: '/schools/register',
	payment: '/school-payment',
};
const publicPathPages = Object.fromEntries(Object.entries(publicPagePaths).map(([page, pathname]) => [pathname, page]));

function readPublicRoute() {
	const { pathname, search } = window.location;
	const params = new URLSearchParams(search);
	const permissionSlipMatch = pathname.match(/^\/permission-slip\/([^/]+)\/?$/);
	if (permissionSlipMatch) return { page: 'permissionSlip', schoolCode: '', relatedSystem: '', permissionSlipToken: decodeURIComponent(permissionSlipMatch[1]) };
	if (pathname === '/schools/register') return { page: 'addSchool', schoolCode: '', relatedSystem: '' };
	if (pathname === '/school-payment') return { page: 'payment', schoolCode: '', relatedSystem: '' };
	const schoolMatch = pathname.match(/^\/schools\/([^/]+)(?:\/([^/]+))?\/?$/);
	if (schoolMatch) {
		const section = schoolMatch[2] || 'home';
		return { page: section === 'payment' ? 'payment' : section === 'register' ? 'addSchool' : section, schoolCode: decodeURIComponent(schoolMatch[1]), relatedSystem: '' };
	}
	if (pathname === '/recruitment' || pathname.startsWith('/recruitment/')) return { page: 'recruitment', schoolCode: '', relatedSystem: '' };
	if (pathname === '/login') return { page: 'portal', schoolCode: '', relatedSystem: '', showLogin: true };
	const system = relatedSystemRoute(pathname);
	if (system) return { page: 'relatedSystem', schoolCode: '', relatedSystem: system.system };
	if (publicPathPages[pathname]) return { page: publicPathPages[pathname], schoolCode: '', relatedSystem: '' };
	if (params.get('school')) return { page: 'home', schoolCode: params.get('school'), relatedSystem: '' };
	if (params.get('public') === 'recruitment') return { page: 'recruitment', schoolCode: '', relatedSystem: '' };
	if (params.get('public') === 'related-system') return { page: 'relatedSystem', schoolCode: '', relatedSystem: params.get('system') || 'tgs-official' };
	return { page: 'portal', schoolCode: '', relatedSystem: '' };
}

function AppContent() {
	const readRoute = () => {
		const params = new URLSearchParams(window.location.search);
		const appRoute = window.location.pathname.match(/^\/app\/([^/]+)\/?$/);
		const requestedPage = appRoute ? decodeURIComponent(appRoute[1]) : params.get('page') || 'overview';
		return {
			page: requestedPage === 'dashboard' ? 'overview' : requestedPage,
			subject: params.get('subject') || '',
			unit: params.get('unit') || '',
		};
	};

	const [route, setRoute] = useState(() => readRoute());
	const [language, setLanguage] = useState(getLanguage);
	const [colorMode, setColorMode] = useState(() => localStorage.getItem('fkams_color_mode') === 'dark' ? 'dark' : 'light');
	const [user, setUser] = useState(() => {
		try { return normalizeUserRole(JSON.parse(localStorage.getItem('fkams_user')) || null); } catch { return null; }
	});
	const [schoolCode, setSchoolCode] = useState(() => readPublicRoute().schoolCode);
	const [schoolProfile, setSchoolProfile] = useState(null);
	const [schoolProfileState, setSchoolProfileState] = useState(() => ({ loading: Boolean(readPublicRoute().schoolCode), error: '' }));
	const [publicPage, setPublicPage] = useState(() => readPublicRoute().page);
	const [relatedSystem, setRelatedSystem] = useState(() => readPublicRoute().relatedSystem || 'tgs-official');
	const [permissionSlipToken, setPermissionSlipToken] = useState(() => readPublicRoute().permissionSlipToken || '');
	const [showLogin, setShowLogin] = useState(() => Boolean(readPublicRoute().showLogin));
	const [loginIdentifier, setLoginIdentifier] = useState('');
	const navigatePublicRef = useRef(null);
	const t = translations[language];
	const page = route.page;
	const isAttendancePage = page === 'attendance' || page.startsWith('attendance-');

	const syncRoute = (nextPage, extra = {}) => {
		const url = new URL(window.location.href);
		url.pathname = `/app/${encodeURIComponent(nextPage && nextPage !== 'overview' ? nextPage : 'dashboard')}`;
		url.search = '';
		if (extra.subject) url.searchParams.set('subject', String(extra.subject));
		if (extra.unit) url.searchParams.set('unit', String(extra.unit));
		window.history.pushState({}, '', `${url.pathname}${url.search}`);
		setRoute({ page: nextPage || 'overview', subject: extra.subject || '', unit: extra.unit || '' });
	};

	useEffect(() => localStorage.setItem('fkams_language', language), [language]);
	useEffect(() => {
		localStorage.setItem('fkams_color_mode', colorMode);
		document.documentElement.classList.toggle('theme-dark', colorMode === 'dark');
	}, [colorMode]);
	useEffect(() => {
		if (!user) return undefined;
		const heartbeat = () => api.post('/audit/heartbeat').catch(() => { });
		heartbeat();
		const timer = window.setInterval(heartbeat, 60000);
		return () => window.clearInterval(timer);
	}, [user]);
	useEffect(() => {
		const handlePublicNavigation = (event) => navigatePublicRef.current?.(event.detail);
		window.addEventListener('fkams-public-navigate', handlePublicNavigation);
		return () => window.removeEventListener('fkams-public-navigate', handlePublicNavigation);
	}, []);
	useEffect(() => {
		const handleAuthExpired = () => {
			localStorage.removeItem('fkams_token');
			localStorage.removeItem('fkams_user');
			setUser(null);
			setSchoolCode('');
			setSchoolProfile(null);
			setSchoolProfileState({ loading: false, error: '' });
			setPublicPage('portal');
			setShowLogin(true);
			setRoute({ page: 'overview', subject: '', unit: '' });
			const url = new URL(window.location.href);
			url.pathname = '/';
			url.search = '';
			window.history.replaceState({}, '', url);
		};
		window.addEventListener('fkams-auth-expired', handleAuthExpired);
		return () => window.removeEventListener('fkams-auth-expired', handleAuthExpired);
	}, []);
	useEffect(() => {
		const handlePopState = () => {
			setRoute(readRoute());
			const publicRoute = readPublicRoute();
			const nextSchoolCode = publicRoute.schoolCode;
			setSchoolCode(nextSchoolCode);
			setSchoolProfile(null);
			setSchoolProfileState({ loading: Boolean(nextSchoolCode), error: '' });
			setPublicPage(publicRoute.page);
			setRelatedSystem(publicRoute.relatedSystem || 'tgs-official');
			setPermissionSlipToken(publicRoute.permissionSlipToken || '');
			setShowLogin(Boolean(publicRoute.showLogin));
			if (window.location.pathname === '/app/dashboard' || window.location.pathname.startsWith('/app/')) {
				setSchoolCode('');
				setShowLogin(false);
			}
		};
		const handleAppNavigation = (event) => navigate(event.detail?.page || 'overview', event.detail || {});
		window.addEventListener('popstate', handlePopState);
		window.addEventListener('fkams-navigate', handleAppNavigation);
		return () => { window.removeEventListener('popstate', handlePopState); window.removeEventListener('fkams-navigate', handleAppNavigation); };
	}, []);
	useEffect(() => {
		if (!schoolCode) return undefined;
		let active = true;
		api.get(`/public/schools/${encodeURIComponent(schoolCode)}`)
			.then(({ data }) => {
				if (active) {
					setSchoolProfile(data.school);
					setSchoolProfileState({ loading: false, error: '' });
				}
			})
			.catch((error) => {
				if (active) setSchoolProfileState({ loading: false, error: error.response?.data?.error || 'Unable to load this school profile.' });
			});
		return () => { active = false; };
	}, [schoolCode]);

	function changeLanguage(next) { setLanguage(next); }
	function navigate(nextPage, extra = {}) {
		syncRoute(nextPage, extra);
	}
	function setPage(nextPage, extra = {}) {
		syncRoute(nextPage, extra);
	}
	function authenticated(data) {
		const url = new URL(window.location.href);
		const reportCode = url.searchParams.get('reportCode');
		const verifiedReportCode = /^PC-[A-F0-9]{24}$/i.test(reportCode || '') ? reportCode : '';
		url.pathname = verifiedReportCode ? '/app/payment-category-change' : '/app/dashboard';
		url.search = '';
		if (verifiedReportCode) url.searchParams.set('reportCode', verifiedReportCode);
		url.searchParams.delete('school');
		url.searchParams.delete('public');
		url.searchParams.delete('trackingCode');
		window.history.replaceState({}, '', `${url.pathname}${url.search}`);
		setSchoolCode('');
		setSchoolProfile(null);
		setSchoolProfileState({ loading: false, error: '' });
		setPublicPage('portal');
		setShowLogin(false);
		localStorage.setItem('fkams_token', data.token);
		const normalizedUser = normalizeUserRole(data.user);
		localStorage.setItem('fkams_user', JSON.stringify(normalizedUser));
		setUser(normalizedUser);
		if (verifiedReportCode) setRoute({ page: 'payment-category-change', subject: '', unit: '' });
		else navigate('overview');
	}
	async function logout() {
		try {
			await api.post('/audit/logout');
		} catch {
			// Clear local credentials even if the server cannot be reached.
		} finally {
			localStorage.removeItem('fkams_token');
			localStorage.removeItem('fkams_user');
			setUser(null);
			navigate('overview');
			returnToPortal();
		}
	}
	function updateUser(nextUser) {
		const normalizedUser = normalizeUserRole(nextUser);
		localStorage.setItem('fkams_user', JSON.stringify(normalizedUser));
		setUser(normalizedUser);
	}

	function openSchool(code) {
		const url = new URL(window.location.href);
		url.pathname = `/schools/${encodeURIComponent(code)}`;
		url.search = '';
		window.history.pushState({}, '', `${url.pathname}${url.search}`);
		setSchoolCode(code);
		setSchoolProfile(null);
		setSchoolProfileState({ loading: true, error: '' });
		setPublicPage('home');
		setShowLogin(false);
	}
	function returnToPortal() {
		const url = new URL(window.location.href);
		url.pathname = '/';
		url.search = '';
		window.history.pushState({}, '', url);
		setSchoolCode('');
		setSchoolProfile(null);
		setSchoolProfileState({ loading: false, error: '' });
		setPublicPage('portal');
		setShowLogin(false);
	}
	function navigatePublic(nextPage) {
		if (nextPage === 'portal') {
			returnToPortal();
			return;
		}
		const url = new URL(window.location.href);
		if (schoolCode) {
			url.pathname = `/schools/${encodeURIComponent(schoolCode)}/${encodeURIComponent(nextPage)}`;
		} else {
			url.pathname = publicPagePaths[nextPage] || `/${encodeURIComponent(nextPage)}`;
		}
		url.search = '';
		window.history.pushState({}, '', url);
		setPublicPage(nextPage);
	}
	navigatePublicRef.current = navigatePublic;
	function openRelatedSystem(systemSlug) {
		const url = new URL(window.location.href);
		url.pathname = `/related-systems/${encodeURIComponent(systemSlug)}`;
		url.search = '';
		url.hash = '';
		window.history.pushState({}, '', url);
		setRelatedSystem(systemSlug);
		setPublicPage('relatedSystem');
	}
	function returnToRecruitment() {
		const url = new URL(window.location.href);
		url.pathname = '/recruitment';
		url.search = '';
		url.hash = '';
		window.history.pushState({}, '', url);
		setPublicPage('recruitment');
	}
	const openLogin = (identifier = '') => {
		if (user) {
			const url = new URL(window.location.href);
			url.pathname = '/app/dashboard';
			url.searchParams.delete('school');
			window.history.pushState({}, '', `${url.pathname}${url.search}`);
			setSchoolCode('');
			navigate('overview');
			return;
		}
		const url = new URL(window.location.href);
		url.pathname = '/login';
		window.history.pushState({}, '', `${url.pathname}${url.search}`);
		setLoginIdentifier(typeof identifier === 'string' ? identifier : '');
		setShowLogin(true);
	};
	const openRecruitment = () => {
		const url = new URL(window.location.href);
		url.pathname = '/recruitment';
		url.search = '';
		window.history.pushState({}, '', url);
		setPublicPage('recruitment');
	};
	const publicProps = { t, language, onLanguageChange: changeLanguage, onLogin: openLogin, onNavigate: navigatePublic, onRecruitment: openRecruitment, schoolCode };
	const publicPages = {
		home: <ClientHomePage {...publicProps} />,
		payment: <ParentPaymentPage publicAccess schoolCode={schoolCode} publicSchool={schoolProfile} onExit={() => navigatePublic('home')} />,
		about: <AboutPage {...publicProps} />,
		academics: <AcademicsPage {...publicProps} />,
		news: <NewsPage {...publicProps} />,
		innovations: <InnovationsPage {...publicProps} />,
		publications: <PublicationsPage {...publicProps} />,
		campus: <CampusLifePage {...publicProps} />,
		admissions: <AdmissionsPage {...publicProps} />,
		contact: <ContactPage {...publicProps} />,
	};

	if (publicPage === 'permissionSlip') return <Suspense fallback={<AfricaLoadingScreen />}><PublicPermissionSlipPage token={permissionSlipToken} /></Suspense>;
	if (!user && showLogin) return <><LoginPage t={t} language={language} onLanguageChange={changeLanguage} initialIdentifier={loginIdentifier} onAuthenticated={authenticated} onBackToPublic={returnToPortal} /><WhatsAppButton /></>;
	if (schoolCode && !showLogin) {
		const schoolContext = { school: schoolProfile, onBackToPortal: returnToPortal };
		const content = schoolProfileState.loading
			? <AfricaLoadingScreen />
			: schoolProfileState.error
				? <div className="grid min-h-screen place-items-center bg-[#f2f7fc] px-5"><div className="max-w-md rounded-2xl bg-white p-8 text-center shadow-xl"><h1 className="font-display text-xl font-bold text-slate-800">School page unavailable</h1><p className="mt-3 text-sm text-slate-600">{schoolProfileState.error}</p><button type="button" onClick={returnToPortal} className="mt-6 rounded-xl bg-blue-800 px-5 py-3 text-sm font-bold text-white">Back to all schools</button></div></div>
				: <SchoolProfileProvider value={schoolContext}>{publicPages[publicPage] || publicPages.home}</SchoolProfileProvider>;
		return <>{content}<WhatsAppButton /></>;
	}
	if (!user) {
		const schoolContext = { school: null, onBackToPortal: returnToPortal };
		const content = publicPage === 'relatedSystem'
			? <RelatedSystemPage key={relatedSystem} systemSlug={relatedSystem} onBack={returnToRecruitment} onOpenSystem={openRelatedSystem} />
			: publicPage === 'recruitment'
				? <RecruitmentPage onBack={returnToPortal} onLogin={() => openLogin()} onOpenRelatedSystem={openRelatedSystem} />
				: publicPage === 'addSchool'
					? <SchoolSignupPage onBack={returnToPortal} onSchoolCreated={openSchool} />
					: publicPage === 'payment'
						? <ParentPaymentPage publicAccess onExit={returnToPortal} />
						: <WelcomePortalPage onOpenSchool={openSchool} onAddSchool={() => navigatePublic('addSchool')} onLogin={openLogin} onPaySchool={() => navigatePublic('payment')} onRecruitment={openRecruitment} />;
		return <SchoolProfileProvider value={schoolContext}>{content}<WhatsAppButton /></SchoolProfileProvider>;
	}
	if (user.role === 'super_admin') return <><div className="inoni-super-admin-page-content"><SuperAdminPlatform user={user} onLogout={logout} /></div><WhatsAppButton /></>;

	const workspacePages = ['timetable', 'teachers', 'reports', 'homework', 'expenses', 'assets', 'loans'];
	const adminRoles = ['school_admin', 'super_admin', 'school_director'];
	const moneyTrackingRoles = ['school_admin', 'school_director', 'accountant'];
	const libraryRoles = [...adminRoles, 'dos', 'teacher', 'student', 'parent', 'accountant', 'librarian'];
	const pocketMoneyRoles = [...adminRoles, 'accountant', 'parent', 'student'];
	const payrollViewRoles = ['school_admin', 'school_director', 'accountant', 'dos', 'doc', 'doctor', 'teacher', 'librarian', 'security_guard', 'director_of_discipline'];
	const payrollPageAllowed = payrollViewRoles.includes(user.role)
		&& (user.role !== 'director_of_discipline' || page === 'salary-payslips');
	const effectiveRole = adminRoles.includes(user.role) ? 'school_admin' : user.role;
	const dashboards = {
		school_admin: <AdminDashboardPage t={t} user={user} onNavigate={setPage} />,
		dos: <DosDashboardPage t={t} onNavigate={setPage} />,
		director_of_discipline: <RoleWorkspacePage role={user.role} user={user} t={t} onNavigate={navigate} />,
		doctor: <RoleWorkspacePage role={user.role} user={user} t={t} onNavigate={navigate} />,
		teacher: <TeacherDashboardPage t={t} onNavigate={setPage} />,
		student: <StudentDashboardPage t={t} onNavigate={setPage} />,
		parent: <ParentDashboardPage t={t} onNavigate={setPage} />,
		accountant: <AccountantDashboardPage t={t} onNavigate={setPage} />,
		librarian: <LibrarianDashboardPage t={t} onNavigate={setPage} />,
		secretary: <SecretaryPage user={user} initialTab="dashboard" />,
		security_guard: <SecurityGuardPage user={user} language={language} onBack={() => navigate('overview')} />,
	};

	const healthPage = page === 'students-health' || page.startsWith('health-');
	const disciplineDirectorAllowedPage = page === 'overview'
		|| page === 'students'
		|| page === 'discipline'
		|| page === 'permission'
		|| page === 'permission-overview'
		|| page === 'permission-students'
		|| page === 'teacher_attendance'
		|| page === 'settings'
		|| page === 'salary-payslips'
		|| isAttendancePage;
	const content = healthPage && user.role !== 'doctor'
		? <section role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-800">
			<h1 className="text-lg font-bold">Health records are restricted</h1>
			<p className="mt-2 text-sm">Only the authorized Doctor / health worker for this school can access Students Health.</p>
			<button type="button" onClick={() => navigate('overview')} className="mt-4 rounded-lg bg-rose-800 px-4 py-2 text-sm font-semibold text-white">Go to overview</button>
		</section>
		: page === 'secretary' && ['secretary', 'school_admin', 'school_director', 'super_admin'].includes(user.role)
			? <SecretaryPage user={user} initialTab="dashboard" />
			: user.role === 'director_of_discipline' && !disciplineDirectorAllowedPage
			? <section role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900">
				<h1 className="text-lg font-bold">Access restricted</h1>
				<p className="mt-2 text-sm">This role can access student profiles, student and department attendance, discipline, student permissions, and personal payslips.</p>
				<button type="button" onClick={() => navigate('overview')} className="mt-4 rounded-lg bg-amber-800 px-4 py-2 text-sm font-semibold text-white">Go to overview</button>
			</section>
			: user.role === 'doctor' && !['overview', 'students', 'permission', 'private-files'].includes(page) && !page.startsWith('salary-') && !healthPage
			? <section role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900">
				<h1 className="text-lg font-bold">Access restricted</h1>
				<p className="mt-2 text-sm">Doctors and health workers can access the overview, student directory, medical permissions, and Students Health module only.</p>
				<button type="button" onClick={() => navigate('overview')} className="mt-4 rounded-lg bg-amber-800 px-4 py-2 text-sm font-semibold text-white">Go to overview</button>
			</section>
			: page === 'overview'
				? dashboards[effectiveRole] || dashboards.student
				: page.startsWith('teacher-plan-')
					? ['teacher', 'dos', ...adminRoles].includes(user.role)
						? <TeacherPlanPage activePage={page} user={user} onNavigate={navigate} />
						: <section role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">Teacher plans are available to teachers and academic administrators only.</section>
					: healthPage && user.role === 'doctor'
						? <StudentsHealthPage activePage={page} onNavigate={navigate} />
						: page === 'storage-monitoring' && ['school_admin', 'school_director'].includes(user.role)
							? <SchoolStoragePage user={user} onBack={() => navigate('overview')} />
							: page === 'school-settlement-account' && ['school_admin', 'school_director', 'accountant'].includes(user.role)
								? <SchoolSettlementAccountsPage user={user} />
								: (page === 'salary' || page.startsWith('salary-')) && payrollPageAllowed
									? <SalaryDashboardPage user={user} activePage={page} onNavigate={navigate} />
									: page === 'private-files'
										? <PrivateFilesWorkspace user={user} />
										: (page === 'library' || page.startsWith('library-')) && libraryRoles.includes(user.role)
											? <LibraryPage key={page} user={user} initialSection={page} />
											: page === 'parent-payment' && user.role === 'parent'
												? <ParentPaymentPage />
												: page.startsWith('pocket-money') && pocketMoneyRoles.includes(user.role)
													? <StudentPocketMoneyPage user={user} activePage={page} onNavigate={navigate} />
													: (page === 'add-department' || page.startsWith('add-department-')) && adminRoles.includes(user.role)
													? <DepartmentDirectoryPage user={user} initialPage={page === 'add-department' ? 'add-department-overview' : page} onBack={() => navigate('overview')} />
														: page === 'parents' && ['school_admin', 'super_admin', 'school_director', 'dos', 'accountant'].includes(user.role)
															? <ParentManagementPage user={user} onBack={() => navigate('overview')} />
															: page === 'recruitment' && ['school_admin', 'school_director', 'doc'].includes(user.role)
																? <RecruitmentPage user={user} />
																: page === 'notices' && ['school_admin', 'super_admin', 'school_director', 'dos', 'doc', 'teacher', 'parent', 'student', 'accountant', 'librarian'].includes(user.role)
																	? <SchoolCommunicationsPage user={user} onBack={() => navigate('overview')} />
																	: page === 'registration'
																		? <RegistrationPage user={user} onBack={() => navigate('overview')} />
																		: ['ai-engine', 'ai-engine-build-assessment', 'ai-engine-predictive'].includes(page) && ['school_admin', 'super_admin', 'school_director', 'dos', 'doc', 'teacher', 'accountant', 'parent', 'student', 'librarian', 'security_guard'].includes(user.role)
																			? <AIEnginePage user={user} activePage={page} onBack={() => navigate('overview')} onNavigate={navigate} />
																			: page === 'profile' && user.role === 'student'
																				? <StudentProfilePage user={user} onBack={() => navigate('overview')} onUserUpdated={updateUser} />
																				: page === 'discipline'
																					? <DisciplinePage user={user} t={t} onBack={() => navigate('overview')} />
																					: isAttendancePage && user.role === 'doctor'
																						? <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">Doctors and health workers cannot access student attendance.</div>
																						: isAttendancePage
																							? <AttendancePage user={user} t={t} activePage={page} onBack={() => navigate('overview')} />
																							: page === 'permission-overview' || page === 'permission-students'
																								? user.role === 'director_of_discipline'
																									? <PermissionPage user={user} t={t} language={language} activePage={page} onBack={() => navigate('permission')} />
																									: <section role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">Student permission review is restricted to the Director of Discipline.</section>
																								: page === 'permission'
																									? <PermissionPage user={user} t={t} language={language} activePage={page} onBack={() => navigate('overview')} />
																								: (page === 'security-guard' || page === 'security') && ['school_admin', 'super_admin', 'school_director', 'dos', 'doc', 'security_guard'].includes(user.role)
																									? <SecurityGuardPage user={user} language={language} onBack={() => navigate('overview')} />
																									: page === 'teacher_attendance' && ['school_admin', 'super_admin', 'school_director', 'dos', 'doc', 'teacher', 'accountant', 'librarian', 'director_of_discipline'].includes(user.role)
																										? <DepartmentAttendanceOnLocation user={user} onBack={() => navigate('overview')} />
																										: page === 'upload-test' && ['school_admin', 'super_admin', 'school_director', 'dos', 'teacher'].includes(user.role)
																											? <UploadTestPage t={t} onBack={() => navigate('overview')} />
																											: page === 'test-runner'
																												? <TestRunnerPage t={t} onBack={() => navigate('overview')} />
																												: (page === 'exam-allocation' || page.startsWith('exam-allocation-')) && ['school_admin', 'super_admin', 'school_director', 'dos', 'teacher', 'student', 'parent'].includes(user.role)
																													? <ExamAllocationPage user={user} activePage={page} onNavigate={navigate} />
																													: page === 'reports' && ['school_admin', 'super_admin', 'school_director', 'dos', 'teacher', 'student', 'parent'].includes(user.role)
																														? <ReportPage user={user} t={t} onBack={() => navigate('overview')} onNavigate={navigate} />
																														: page === 'our-programs'
																															? <OurProgramsPage user={user} onBack={() => navigate('overview')} />
																															: page === 'my-courses'
																																? <OurProgramsPage user={user} autoOpenSubjects onBack={() => navigate('overview')} />
																																: (page === 'budget-master' || page.startsWith('budget-master-')) && ['school_admin', 'school_director', 'accountant'].includes(user.role)
																																	? <BudgetMasterPage user={user} activePage={page} onNavigate={navigate} onBack={() => navigate('finance-dashboard')} />
																																	: (page === 'budget-master' || page.startsWith('budget-master-'))
																																		? <section role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">Budget management is available to school finance administrators and accountants only.</section>
																																		: (page === 'finance' || page === 'finance-dashboard')
																																			? <FinanceDashboardPage user={user} onNavigate={navigate} />
																																			: page === 'payment-summary' && ['school_admin', 'school_director', 'accountant'].includes(user.role)
																																				? <FinancePaymentSummaryPage />
																																				: page === 'payment-history' && ['school_admin', 'school_director', 'accountant', 'parent'].includes(user.role)
																																					? <FinancePaymentHistoryPage user={user} />
																																					: page === 'payment-category-change' && ['school_admin', 'school_director', 'accountant'].includes(user.role)
																																						? <FinancePaymentCategoryChangePage />
																																						: page === 'money-tracking' && moneyTrackingRoles.includes(user.role)
																																							? <MoneyTrackingPage />
																																							: page === 'money-tracking'
																																								? <section role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">Money Tracking is available to school finance administrators and accountants only.</section>
																																								: (page === 'school-fees' || page === 'expenses')
																																									? <SchoolFeesPage user={user} t={t} initialTab={page === 'expenses' ? 'expenses' : 'payments'} onBack={() => navigate('finance-dashboard')} />
																																									: page === 'school-feeding' && ['school_admin', 'super_admin', 'school_director', 'accountant', 'parent'].includes(user.role)
																																										? <FeedingManagementPage user={user} t={t} activePage={user.role === 'parent' ? 'feeding-parent-finance' : 'feeding-finance'} onNavigate={setPage} onBack={() => navigate('finance-dashboard')} />
																																										: page === 'school-transport' && ['school_admin', 'super_admin', 'school_director', 'accountant', 'parent', 'student'].includes(user.role)
																																											? <TransportPage key={page} user={user} t={t} initialView="finance" onBack={() => navigate('finance-dashboard')} />
																																											: page === 'school-uniform' && ['school_admin', 'super_admin', 'school_director', 'accountant', 'parent', 'student'].includes(user.role)
																																												? <SchoolSuppliesPage key={page} user={user} t={t} category="School Uniform" title="School Uniform" onBack={() => navigate('finance-dashboard')} />
																																												: page === 'school-materials' && ['school_admin', 'super_admin', 'school_director', 'accountant', 'parent', 'student'].includes(user.role)
																																													? <SchoolSuppliesPage key={page} user={user} t={t} category="School Materials" title="School Materials" onBack={() => navigate('finance-dashboard')} />
																																													: page === 'transport' && ['school_admin', 'super_admin', 'school_director', 'dos', 'accountant', 'parent', 'student'].includes(user.role)
																																														? <TransportPage key={page} user={user} t={t} initialView="operations" onBack={() => navigate('overview')} />
																																														: page === 'study-trip' && ['school_admin', 'school_director', 'dos', 'parent'].includes(user.role)
																																															? <StudyTripPage user={user} t={t} onBack={() => navigate('overview')} />
																																															: (page === 'feeding' || page.startsWith('feeding-')) && ['school_admin', 'super_admin', 'school_director', 'dos', 'accountant', 'teacher', 'parent'].includes(user.role)
																																																? <FeedingManagementPage user={user} t={t} activePage={page} onNavigate={setPage} onBack={() => navigate('overview')} />
																																																: page === 'inventory'
																																																	? <InventoryPage user={user} t={t} onBack={() => navigate('overview')} />
																																																	: page === 'settings'
																																																		? <SettingsPage user={user} t={t} colorMode={colorMode} onColorModeChange={setColorMode} onNavigate={navigate} onBack={() => navigate('overview')} onUserUpdated={updateUser} />
																																																		: page === 'audit' && ['teacher', 'dos', 'school_admin', 'super_admin', 'school_director'].includes(user.role)
																																																			? <AuditPage onBack={() => navigate('settings')} />
																																																			: page === 'academics'
																																																				? <AcademicYearPage user={user} t={t} onBack={() => navigate('overview')} />
																																																				: page === 'academic-years'
																																																					? <AcademicYearPage user={user} t={t} onBack={() => navigate('overview')} />
																																																					: page.startsWith('class-subject-') && ['school_admin', 'dos'].includes(user.role)
																																																						? <SdmsWorkspacePage activePage={page} onNavigate={navigate} />
																																																						: page === 'class-management' && ['school_admin', 'super_admin', 'school_director', 'dos'].includes(user.role)
																																																							? <DosClassManagementPage t={t} onBack={() => navigate('overview')} />
																																																							: workspacePages.includes(page)
																																																								? <RoleWorkspacePage role={user.role} user={user} t={t} onNavigate={navigate} initialPage={page} />
																																																								: <ModulePage t={t} page={page} user={user} onNavigate={navigate} onBack={() => navigate('overview')} />;

	return <><AppShell t={t} language={language} onLanguageChange={changeLanguage} user={user} activePage={page} onNavigate={navigate} onLogout={logout}>{content}</AppShell><Suspense fallback={null}><InternalChat user={user} /></Suspense><WhatsAppButton /></>;
}

export default function App() {
	return <Suspense fallback={<AfricaLoadingScreen />}><AppContent /></Suspense>;
}