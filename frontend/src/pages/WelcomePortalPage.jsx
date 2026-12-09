import { ArrowRight, ArrowUp, BadgeDollarSign, Bed, BookMarked, BookOpen, BookOpenCheck, BrainCircuit, Briefcase, Boxes, BusFront, Calculator, CalendarDays, ChartNoAxesCombined, ChartPie, ChevronDown, ChevronRight, ClipboardCheck, CreditCard, Fingerprint, GraduationCap, Globe2, Headset, HeartHandshake, HeartPulse, LaptopMinimal, Library, LibraryBig, LogIn, Mail, MapPin, MessageCircle, MonitorPlay, Nfc, Phone, Radio, ReceiptText, School, Search, Settings, ShieldAlert, ShieldCheck, Smartphone, Sparkles, Stethoscope, Users, UsersRound, Utensils, Video, WalletCards, Wifi, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import BrandLogo from '../components/BrandLogo';
import api from '../lib/api';
import PublicApplicationForm from './clientView/PublicApplicationForm';
import { SchoolProfileProvider } from './clientView/SchoolProfileProvider';

const CTA_IMAGES = [
  { src: '/welcome-portal-phone.png', alt: 'INONI Education System displayed on a mobile phone' },
  { src: '/welcome-portal-promo.png', alt: 'INONI school platform promotion' },
];

export default function WelcomePortalPage({ onOpenSchool, onAddSchool, onLogin, onPaySchool, onRecruitment }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ctaImageIndex, setCtaImageIndex] = useState(0);
  const [applyMenuOpen, setApplyMenuOpen] = useState(false);
  const [applyPanel, setApplyPanel] = useState('');
  const [schools, setSchools] = useState([]);
  const [schoolSearch, setSchoolSearch] = useState('');
  const [schoolLoading, setSchoolLoading] = useState(false);
  const [selectedSchool, setSelectedSchool] = useState(null);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setCtaImageIndex((currentIndex) => (currentIndex + 1) % CTA_IMAGES.length);
    }, 30000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    if (applyPanel !== 'student') return;
    let cancelled = false;
    const loadSchools = async () => {
      setSchoolLoading(true);
      try {
        const { data } = await api.get('/public/schools');
        if (!cancelled) setSchools(data.schools || []);
      } catch {
        if (!cancelled) setSchools([]);
      } finally {
        if (!cancelled) setSchoolLoading(false);
      }
    };
    loadSchools();
    return () => { cancelled = true; };
  }, [applyPanel]);

  const filteredSchools = schools.filter((school) => {
    const query = schoolSearch.trim().toLowerCase();
    if (!query) return true;
    const haystack = [school.schoolName, school.schoolCode, school.district, school.province, school.sector].filter(Boolean).join(' ').toLowerCase();
    return haystack.includes(query);
  });

  function openApplyPanel(panel) {
    setApplyMenuOpen(false);
    setApplyPanel(panel);
    setSelectedSchool(null);
    setSchoolSearch('');
  }

  function openSchoolSignup() {
    setApplyMenuOpen(false);
    onAddSchool();
  }

  async function findSchool(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/public/schools/lookup', { email: email.trim() });
      if (data.destination === 'login') {
        onLogin(email.trim());
        return;
      }
      onOpenSchool(data.school.schoolCode);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to find a school with that email.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="min-h-screen overflow-hidden bg-[#0d4f98] text-white">
    <header className="mx-auto flex max-w-7xl items-center justify-between gap-5 px-5 py-5 sm:px-8">
      <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="flex items-center gap-3 text-left">
        <BrandLogo className="transition-transform duration-200 hover:scale-[1.03]" />
      </button>
      <nav className="hidden items-center gap-8 text-sm font-semibold md:flex">
        <a href="#home" className="text-teal-300">Home</a>
        <a href="#about-system" className="hover:text-teal-200">About system</a>
        <a href="#packages" className="hover:text-teal-200">Packages</a>
        <a href="#contact" className="hover:text-teal-200">Contact us</a>
        <ApplyMenu open={applyMenuOpen} onToggle={() => setApplyMenuOpen((open) => !open)} onRecruitment={() => { setApplyMenuOpen(false); onRecruitment(); }} onStudentApply={() => openApplyPanel('student')} onAddSchool={openSchoolSignup} onPaySchool={() => { setApplyMenuOpen(false); onPaySchool(); }} />
        <button type="button" onClick={onLogin} className="rounded-xl border-2 border-sky-300 px-5 py-2.5 text-xs font-extrabold hover:bg-white/10">PARENTS PORTAL</button>
      </nav>
      <div className="flex items-center gap-2 md:hidden">
        <ApplyMenu mobile open={applyMenuOpen} onToggle={() => setApplyMenuOpen((open) => !open)} onRecruitment={() => { setApplyMenuOpen(false); onRecruitment(); }} onStudentApply={() => openApplyPanel('student')} onAddSchool={openSchoolSignup} onPaySchool={() => { setApplyMenuOpen(false); onPaySchool(); }} />
        <button type="button" onClick={onLogin} className="rounded-xl border-2 border-sky-300 px-3 py-2 text-[10px] font-extrabold">PORTAL</button>
      </div>
    </header>

    <main>
      {applyPanel === 'student' && <div className="fixed inset-0 z-[70] overflow-y-auto bg-slate-950/65 px-4 py-8 backdrop-blur-sm" onClick={() => setApplyPanel('')}>
        <div role="dialog" aria-modal="true" aria-label="Student application" className="mx-auto my-4 w-full max-w-[1280px] rounded-[28px] border border-white/15 bg-[#f2f2f1] p-5 text-slate-800 shadow-[0_28px_90px_rgba(2,20,33,0.38)] sm:p-7" onClick={(event) => event.stopPropagation()}>
          {!selectedSchool ? (
            <>
              <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <p className="text-[0.7rem] font-black uppercase tracking-[0.28em] text-[#19a4d8]">STUDENT APPLY</p>
                  <h2 className="mt-3 font-display text-[3rem] font-black leading-[0.82] tracking-[-0.06em] text-slate-900 sm:text-[4.2rem]">Choose your school</h2>
                </div>
                <button type="button" onClick={() => setApplyPanel('')} className="mt-1 flex h-12 w-12 items-center justify-center rounded-full bg-white text-slate-700 shadow-[0_6px_16px_rgba(15,23,42,0.12)] transition hover:bg-slate-100"><X size={22} /></button>
              </div>

              <label className="relative mb-6 block">
                <span className="sr-only">Search schools</span>
                <Search className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-slate-400" size={22} />
                <input value={schoolSearch} onChange={(event) => setSchoolSearch(event.target.value)} placeholder="Search by school name, district or province" className="w-full rounded-[18px] border border-[#bfd5e4] bg-[#f6f9fb] py-4 pl-12 pr-4 text-lg text-slate-700 outline-none placeholder:text-slate-400 focus:border-sky-300 focus:ring-4 focus:ring-cyan-100" />
              </label>

              {schoolLoading ? (
                <div className="rounded-[18px] bg-slate-100 px-5 py-14 text-center text-base text-slate-600">Loading schools...</div>
              ) : filteredSchools.length ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {filteredSchools.map((school) => (
                    <button type="button" key={school.schoolCode || school.id} onClick={() => setSelectedSchool(school)} className="group flex h-full flex-col overflow-hidden rounded-[20px] border border-slate-200 bg-slate-50 text-left transition hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-lg">
                      <div className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-4">
                        <div className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
                          {school.logoUrl ? <img src={school.logoUrl} alt={school.schoolName} className="h-full w-full object-cover" /> : <School size={24} className="text-cyan-700" />}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-display text-lg font-bold text-slate-800">{school.schoolName}</p>
                          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">{school.schoolCode}</p>
                        </div>
                      </div>
                      <div className="flex flex-1 flex-col gap-3 p-4">
                        <p className="line-clamp-3 text-sm leading-6 text-slate-600">{school.aboutText || 'Quality education in a caring and safe learning environment.'}</p>
                        <div className="mt-auto text-xs text-slate-500">
                          <p>{school.district || 'District'} · {school.province || 'Province'}</p>
                          {school.sector && <p>{school.sector}</p>}
                        </div>
                        <span className="mt-3 inline-flex items-center justify-center rounded-xl bg-cyan-700 px-3 py-2 text-xs font-bold text-white transition group-hover:bg-cyan-800">Select this school</span>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="rounded-[18px] bg-[#efe4cb] px-5 py-12 text-center shadow-inner">
                  <p className="text-[1.15rem] font-medium italic text-[#c77c30]">No schools match your search right now.</p>
                </div>
              )}
            </>
          ) : (
            <div className="rounded-[30px] border border-white/10 bg-white p-4 text-slate-800 shadow-2xl sm:p-6">
              <div className="mb-4 flex items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                    {selectedSchool.logoUrl ? <img src={selectedSchool.logoUrl} alt={selectedSchool.schoolName} className="h-full w-full object-cover" /> : <School size={22} className="text-cyan-700" />}
                  </div>
                  <div>
                    <p className="font-display text-xl font-bold text-slate-800">{selectedSchool.schoolName}</p>
                    <p className="text-xs uppercase tracking-[0.18em] text-slate-500">{selectedSchool.schoolCode}</p>
                  </div>
                </div>
                <button type="button" onClick={() => setSelectedSchool(null)} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100">Back to schools</button>
              </div>
              <SchoolProfileProvider value={{ school: selectedSchool, onBackToPortal: () => setSelectedSchool(null) }}>
                <PublicApplicationForm onClose={() => setApplyPanel('')} />
              </SchoolProfileProvider>
            </div>
          )}
        </div>
      </div>}
      <section id="home" className="mx-auto grid min-h-[640px] max-w-7xl items-center gap-10 px-5 pb-12 pt-8 sm:px-8 lg:grid-cols-[1fr_1fr] lg:pb-20">
        <div className="max-w-2xl">
          <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-blue-100"><ShieldCheck size={15} className="text-teal-300" /> Multi-school education platform</div>
          <h1 className="font-display text-5xl font-bold leading-[1.06] tracking-tight sm:text-7xl">Better solution for your school</h1>
          <p className="mt-6 max-w-xl text-lg leading-8 text-blue-100 sm:text-xl">Make informed, data-driven decisions with one connected school management system.</p>
          <button type="button" onClick={onPaySchool} className="mt-7 inline-flex items-center gap-2 rounded-xl bg-teal-200 px-5 py-3.5 text-sm font-extrabold text-[#075194] shadow-lg transition hover:bg-white"><CreditCard size={17} />Pay our school <ArrowRight size={16} /></button>
          <form onSubmit={findSchool} className="mt-10 max-w-xl rounded-2xl bg-white p-3 shadow-2xl shadow-blue-950/30 sm:flex sm:items-center">
            <label className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-slate-500">
              <School size={19} className="shrink-0 text-blue-700" />
              <span className="min-w-0 flex-1"><span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Find your school</span><input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Enter your school email" className="mt-1 w-full text-sm font-semibold text-slate-800 outline-none placeholder:font-normal placeholder:text-slate-400" /></span>
            </label>
            <button disabled={busy} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-[#b9ffeb] px-5 py-3.5 text-sm font-extrabold text-[#075194] transition hover:bg-white disabled:opacity-60 sm:mt-0 sm:w-auto"><LogIn size={17} />{busy ? 'Finding...' : 'Go on'}</button>
          </form>
          {error && <p role="alert" className="mt-3 max-w-xl rounded-xl bg-red-950/35 px-4 py-3 text-sm font-medium text-red-100">{error}</p>}
          <p className="mt-5 text-sm text-blue-100">New to FKAMS? <button type="button" onClick={openSchoolSignup} className="font-extrabold text-teal-200 underline underline-offset-4 hover:text-white">Add your school</button></p>
        </div>

        <div className="relative mx-auto w-full max-w-2xl px-2 py-10 sm:px-5">
          <div className="absolute inset-0 rounded-full bg-sky-300/15 blur-3xl" />
          <div className="relative rounded-[24px] border-[8px] border-slate-900 bg-slate-900 p-2 shadow-2xl shadow-blue-950/50">
            <div className="overflow-hidden rounded-xl bg-slate-100 text-slate-600">
              <div className="flex h-8 items-center gap-1.5 border-b border-slate-200 bg-white px-3"><i className="h-2 w-2 rounded-full bg-rose-400" /><i className="h-2 w-2 rounded-full bg-amber-300" /><i className="h-2 w-2 rounded-full bg-emerald-400" /><span className="ml-3 h-2 w-28 rounded bg-slate-100" /></div>
              <div className="grid min-h-64 grid-cols-3 gap-3 p-4 sm:min-h-80 sm:p-6">
                <div className="col-span-3 flex items-center justify-between rounded-lg bg-white px-4 py-3"><span className="flex items-center gap-2 text-xs font-extrabold text-blue-800"><GraduationCap size={19} /> School dashboard</span><span className="h-2 w-16 rounded bg-teal-100" /></div>
                {['Students', 'Attendance', 'Academics', 'Finance', 'Notices', 'Reports'].map((item, index) => <div key={item} className={`rounded-xl border border-slate-200 bg-white p-3 shadow-sm ${index === 0 ? 'text-blue-700' : index === 3 ? 'text-emerald-700' : 'text-slate-500'}`}><span className="block h-7 w-7 rounded-lg bg-slate-100" /><b className="mt-3 block text-[10px] sm:text-xs">{item}</b><span className="mt-2 block h-1.5 w-3/4 rounded bg-slate-100" /></div>)}
              </div>
            </div>
          </div>
          <div className="relative mx-auto h-3 w-[108%] -translate-x-[4%] rounded-b-full bg-gradient-to-b from-slate-300 via-slate-500 to-slate-400 shadow-lg" />
          <div className="absolute -left-1 top-[22%] hidden rounded-2xl bg-white px-4 py-3 text-blue-900 shadow-xl sm:block"><GraduationCap className="text-blue-700" size={22} /><b className="mt-2 block text-[11px]">School management</b><span className="text-[9px] text-slate-500">One place for your school</span></div>
          <div className="absolute -right-1 bottom-[19%] hidden rounded-2xl bg-white px-4 py-3 text-blue-900 shadow-xl sm:block"><ShieldCheck className="text-teal-600" size={22} /><b className="mt-2 block text-[11px]">Independent school spaces</b><span className="text-[9px] text-slate-500">Your school, your information</span></div>
        </div>
      </section>

      <section id="about-system" className="relative overflow-hidden bg-[#edf3f7] px-5 pb-16 pt-24 text-center sm:px-8 sm:pb-20 sm:pt-28">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-16 overflow-hidden leading-none">
          <svg viewBox="0 0 1440 64" preserveAspectRatio="none" className="h-full w-full">
            <defs>
              <linearGradient id="features-wave-gradient" x1="0" x2="1" y1="0" y2="0">
                <stop offset="0%" stopColor="#0b3f63" />
                <stop offset="100%" stopColor="#147dd0" />
              </linearGradient>
            </defs>
            <path d="M0 0H1440V50C1280 61 1180 55 1060 54C930 53 860 49 730 52C600 55 540 57 410 53C260 49 150 64 0 52Z" fill="url(#features-wave-gradient)" />
          </svg>
        </div>
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-[4.5rem] h-px bg-[#a9c9f3]" />
        <div className="relative mx-auto w-full max-w-[1740px] min-w-0">
          <div className="mx-auto max-w-5xl">
            <h2 className="font-display text-4xl font-black leading-tight tracking-[-0.04em] text-[#10192f] sm:text-5xl lg:text-[4rem]">
              Some of our Amazing <span className="inline-block rounded-sm bg-[#ddeaf2] px-3 py-1 text-[#1976d2] shadow-[inset_0_-2px_0_rgba(25,118,210,.12)]">Features</span>
            </h2>
            <p className="mx-auto mt-7 max-w-4xl text-base leading-8 text-[#5d7b96] sm:text-[1.25rem]">
              INONI Education System has a multitude of features and modules to ensure relevant school activities and processes are digitized.
              Here is a snapshot highlight of some of our features:
            </p>
          </div>

          <div className="mx-auto mt-12 grid w-full min-w-0 grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: ReceiptText,
                detailIcon: Calculator,
                title: 'Fees Management',
                text: 'Manage school fees, record payments and balances, and keep clear financial records for every student.',
                outlined: true,
              },
              {
                icon: UsersRound,
                detailIcon: Settings,
                title: 'School Management',
                text: 'Manage school information, staff, classes and daily operations from one connected platform.',
                outlined: true,
              },
              {
                icon: BookOpenCheck,
                detailIcon: HeartHandshake,
                title: "Student's Behavior",
                text: 'Record student conduct, track follow-up actions, and share relevant updates with parents.',
                outlined: true,
              },
              {
                icon: GraduationCap,
                detailIcon: Library,
                title: 'Academics',
                text: 'Organize subjects, assessments and student results, and follow academic progress throughout the school year.',
                outlined: true,
              },
              {
                icon: MessageCircle,
                title: 'Parents Comms',
                text: 'Parents can communicate and be communicated with by school admins and teachers while commenting on their children’s performance.',
                featured: false,
              },
              {
                icon: Users,
                title: 'Students Profile',
                text: 'Each student has a profile with all necessary data, with a dashboard for all activities done from day one on the platform.',
                featured: false,
              },
              {
                icon: Boxes,
                title: 'Inventory Management',
                text: 'Track school supplies and assets by category, monitor stock levels and movements, and see what is available or needs replenishing.',
                featured: true,
              },
              {
                icon: ShieldCheck,
                title: 'Permission Tracking',
                text: 'Parents and school admins/teachers can access permission data and view the overall status for each student whenever needed.',
                featured: false,
              },
              {
                icon: GraduationCap,
                detailIcon: CalendarDays,
                title: 'Course Scheduling',
                text: 'The school’s Director of Studies can create the subjects timetable for all classes systematically.',
              },
              {
                icon: GraduationCap,
                iconLabel: 'A+',
                title: 'Grade reports',
                text: 'Automated academic reports are generated from teachers’ data input for every student in a particular class.',
              },
              {
                icon: CreditCard,
                detailIcon: Fingerprint,
                title: 'Attendance Tracking',
                text: 'Take attendance online using RFID cards or fingerprint scanning, then sync records for live monitoring and reports.',
                outlined: true,
              },
              {
                icon: Globe2,
                detailIcon: GraduationCap,
                title: 'e-Learning',
                text: 'Teachers can provide assignments to students, who submit their answers for the system to grade.',
              },
              {
                icon: Smartphone,
                title: 'SMS & Email Alerts',
                text: 'Send SMS and email alerts to parents about school and student activities whenever needed.',
              },
              {
                icon: ShieldAlert,
                title: 'Discipline',
                text: 'Each student’s discipline is recorded with detailed comments, giving parents a clear picture of their child’s conduct.',
              },
              {
                icon: LaptopMinimal,
                detailIcon: Calculator,
                title: 'Finance and Accounting',
                text: 'Manage school income and expenses, record fee payments, and keep financial records organized in one place.',
                outlined: true,
              },
              {
                icon: LibraryBig,
                detailIcon: BookMarked,
                title: 'Library Management',
                text: 'Catalog books, track borrowing and returns, and keep the school library inventory up to date.',
                outlined: true,
              },
              {
                icon: ChartNoAxesCombined,
                title: 'Advanced Analytics',
                text: 'Use school reports and data insights to monitor performance and support informed decisions.',
                outlined: true,
              },
              {
                icon: BrainCircuit,
                detailIcon: Sparkles,
                title: 'AI Engine',
                text: 'Use AI-powered tools for grading, predictive insights, and learning support across the school.',
                outlined: true,
              },
              {
                icon: Smartphone,
                detailIcon: Radio,
                title: 'USSD Information',
                text: 'Access important school information through USSD, making it available to users even without an internet connection.',
                outlined: true,
              },
              {
                icon: BusFront,
                detailIcon: Nfc,
                title: 'RFID Transport Tracking',
                text: 'Track student transport check-ins with RFID and help schools and families know when students board or arrive.',
                outlined: true,
              },
              {
                icon: BadgeDollarSign,
                detailIcon: WalletCards,
                title: 'Salary Management',
                text: 'Manage staff salaries, allowances and deductions, and keep clear payroll records for each pay period.',
                outlined: true,
              },
              {
                icon: ChartPie,
                detailIcon: Calculator,
                title: 'Budget Management',
                text: 'Plan school budgets, assign funds to categories, and track spending against approved amounts.',
                outlined: true,
              },
              {
                icon: ClipboardCheck,
                detailIcon: UsersRound,
                title: 'Exam Allocation',
                text: 'Allocate students to exam groups, organize classroom seating arrangements, and manage exam supervisors and invigilators.',
                outlined: true,
              },
              {
                icon: MonitorPlay,
                detailIcon: Video,
                title: 'Virtual Classroom',
                text: 'Teach live online lessons, share learning materials, and help students join class activities and assignments remotely.',
                outlined: true,
              },
              {
                icon: HeartPulse,
                detailIcon: Stethoscope,
                title: 'Students Health Management',
                text: 'Keep student health profiles, record clinic visits and health incidents, and track follow-up care to support wellbeing.',
                outlined: true,
              },
              {
                icon: Bed,
                detailIcon: UsersRound,
                title: 'Dormitory Management',
                text: 'Manage dormitory rooms, assign beds to students, maintain resident lists, and monitor room occupancy and boarding details.',
                outlined: true,
              },
              {
                icon: Utensils,
                detailIcon: ClipboardCheck,
                title: 'Dining Hall Management',
                text: 'Plan dining schedules and menus, track meals served and student participation, and keep dining records organized.',
                outlined: true,
              },
            ].map(({ icon: Icon, detailIcon: DetailIcon, iconLabel, title, text, featured, outlined }, index) => (
              <article
                key={title}
                className={`group relative flex min-h-[410px] min-w-0 flex-col items-center rounded-[26px] px-6 pb-9 pt-10 text-center transition duration-300 hover:-translate-y-2 sm:min-h-[440px] lg:min-h-[490px] lg:px-8 lg:pt-12 ${
                  index === 24 ? 'lg:col-start-2' : ''
                } ${
                  outlined
                    ? 'border border-white bg-white shadow-[0_10px_30px_rgba(15,48,77,.12)]'
                    : featured
                    ? 'border border-white/70 bg-[#f9fbfd] shadow-[0_18px_40px_rgba(39,89,120,.12)]'
                    : 'border border-white/80 bg-white shadow-[0_8px_24px_rgba(39,89,120,.07)]'
                }`}
              >
                <div className={`flex h-32 w-32 shrink-0 items-center justify-center text-[#2592cb] transition duration-300 group-hover:scale-105 ${outlined ? 'text-[#0875ee]' : 'rounded-full bg-[radial-gradient(circle,#ffffff_42%,#edf5fb_72%,transparent_73%)] drop-shadow-[0_18px_18px_rgba(44,100,139,.12)]'}`}>
                  <span className="relative inline-flex">
                    <Icon size={outlined ? 88 : 76} strokeWidth={outlined ? 1.8 : 1.9} />
                    {title === 'Students Profile' && <span className="absolute -bottom-1 -right-3 grid h-10 w-10 place-items-center rounded-full border-4 border-white bg-[#3c96c9] text-white"><BookOpen size={19} /></span>}
                    {DetailIcon && <span className={`absolute -bottom-1 -right-3 grid h-10 w-10 place-items-center rounded-full ${outlined ? 'border-2 border-[#0875ee] bg-white text-[#0875ee]' : 'border-4 border-white bg-gradient-to-br from-[#27b2df] to-[#244db0] text-white'}`}><DetailIcon size={outlined ? 21 : 18} strokeWidth={2.2} /></span>}
                    {title === 'Attendance Tracking' && <>
                      <span className="absolute -left-3 -top-3 grid h-9 w-9 place-items-center rounded-full border-2 border-[#0875ee] bg-white text-[#0875ee]"><Nfc size={20} strokeWidth={2} /></span>
                      <span className="absolute -right-12 -top-3 inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-[9px] font-extrabold text-emerald-700"><Wifi size={12} />Online</span>
                    </>}
                    {iconLabel && <span className="absolute inset-[-8px] grid place-items-center rounded-full border-[5px] border-[#258fba] bg-[#f7fbfd] font-display text-4xl font-black text-[#258fba]">{iconLabel}</span>}
                    {title === 'SMS & Email Alerts' && <span className="absolute -right-5 top-6 grid h-10 w-10 place-items-center rounded-md border-2 border-[#b8e3f2] bg-gradient-to-br from-amber-100 to-orange-300 text-[#188ac0] shadow-md"><Mail size={21} /></span>}
                    {title === 'Discipline' && <span className="absolute left-[-12px] top-1/2 -translate-y-1/2 -rotate-45 whitespace-nowrap rounded-lg border-2 border-[#188ac0] bg-white/95 px-2 py-1 text-[11px] font-black uppercase tracking-wide text-[#258fba] shadow-sm">Discipline</span>}
                  </span>
                </div>
                <h3 className={`mt-7 font-display text-xl font-black text-[#10192f] sm:text-[1.35rem] ${title === 'Inventory Management' ? 'text-[#1d63c8]' : ''}`}>{title}</h3>
                <p className="mt-5 max-w-[300px] text-[0.98rem] leading-[1.75] text-[#647f99]">{text}</p>
              </article>
            ))}
          </div>

          <div id="packages" className="mx-auto mt-12 flex max-w-4xl flex-wrap justify-center gap-3">
            <button type="button" onClick={openSchoolSignup} className="inline-flex items-center gap-2 rounded-xl bg-[#1b79c9] px-5 py-3 text-sm font-extrabold text-white shadow-[0_8px_20px_rgba(27,121,201,.24)] transition hover:-translate-y-0.5 hover:bg-[#1264ac]">
              Add School <ArrowRight size={16} />
            </button>
            <button type="button" onClick={onLogin} className="rounded-xl border border-[#9bb5c8] bg-white px-5 py-3 text-sm font-bold text-[#315875] transition hover:border-[#1b79c9] hover:text-[#1b79c9]">Parent portal</button>
          </div>
        </div>
      </section>
    </main>
    <section aria-labelledby="education-programs-heading" className="bg-[#f0eff4] px-5 pb-16 pt-12 sm:px-8 sm:pb-28 sm:pt-20">
      <div className="mx-auto max-w-[1700px]">
        <h2 id="education-programs-heading" className="text-center font-display text-2xl font-extrabold tracking-tight text-[#171b22] sm:text-3xl">
          <span className="text-[#1268b5]">We support various education</span> programs
        </h2>
        <div className="mt-12 grid w-full grid-cols-2 items-center gap-x-6 gap-y-8 sm:mt-16 sm:grid-cols-3 lg:mt-20 lg:grid-cols-6 lg:gap-x-5">
          {[
            { src: '/education-program-logos/cambridge.svg', alt: 'Cambridge Assessment International Education' },
            { src: '/education-program-logos/rneb.png', alt: 'Rwanda National Examinations Board' },
            { src: '/education-program-logos/reb.png', alt: 'Rwanda Basic Education Board' },
            { src: '/education-program-logos/nesa.png', alt: 'National Examination and School Inspection Authority' },
            { src: '/education-program-logos/rwanda-polytechnic.png', alt: 'Rwanda Polytechnic' },
            { src: '/education-program-logos/btec.png', alt: 'BTEC' },
          ].map(({ src, alt }) => (
            <div key={src} className="flex h-24 min-w-0 items-center justify-center sm:h-28">
              <img src={src} alt={alt} loading="lazy" decoding="async" className="max-h-full min-w-0 w-full object-contain opacity-75 grayscale transition duration-300 hover:opacity-100 hover:grayscale-0" />
            </div>
          ))}
        </div>
      </div>
    </section>
    <section aria-labelledby="get-started-heading" className="relative min-h-[260px] bg-[#0d4f98] px-5 py-6 sm:min-h-[340px] sm:px-8 sm:py-6">
      <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-5 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(260px,400px)] lg:gap-10">
        <div className="text-left">
          <h2 id="get-started-heading" className="font-display text-3xl font-extrabold tracking-wide sm:text-5xl">
            Ready to get started?
          </h2>
          <p className="mt-5 max-w-3xl text-lg font-semibold leading-relaxed tracking-wide sm:mt-6 sm:text-2xl lg:text-2xl">
            Are you a new user? Click “APPLY NOW” to register
            <span className="block">your school in INONI</span>
          </p>
          <button type="button" onClick={openSchoolSignup} className="mt-5 inline-flex min-h-14 min-w-52 items-center justify-center rounded-xl bg-[#b9ffeb] px-8 py-3 font-serif text-lg font-semibold tracking-wide text-[#075194] transition hover:-translate-y-0.5 hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white sm:mt-6 sm:min-h-16 sm:min-w-[303px] sm:px-10 sm:py-3 sm:text-xl">
            APPLY NOW
          </button>
        </div>
        <div className="flex justify-center lg:justify-end">
          <img key={CTA_IMAGES[ctaImageIndex].src} src={CTA_IMAGES[ctaImageIndex].src} alt={CTA_IMAGES[ctaImageIndex].alt} loading="lazy" decoding="async" className="welcome-cta-image-enter h-[180px] w-auto object-contain sm:h-[230px] lg:h-[260px]" />
        </div>
      </div>
      <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="Back to top" className="absolute bottom-0 right-5 grid h-[60px] w-[60px] place-items-center rounded-t-full bg-[#40bce5] text-white shadow-[0_8px_22px_rgba(3,28,58,.2)] transition hover:-translate-y-1 hover:bg-[#27a9d6]">
        <ChevronDown size={26} className="rotate-180" />
      </button>
    </section>
    <footer id="contact" className="bg-gradient-to-r from-[#09619F] via-[#0966A9] to-[#096BAF] text-blue-100">
      <div aria-hidden="true" className="flex h-1">
        <span className="flex-1 bg-[#40bce5]" />
        <span className="flex-1 bg-[#1b79c9]" />
        <span className="flex-1 bg-[#b9ffeb]" />
      </div>
      <div className="mx-auto grid max-w-[1680px] gap-10 px-5 py-10 sm:px-8 lg:grid-cols-[1.45fr_.75fr_.8fr_1.7fr] lg:gap-10 xl:gap-16">
        <div>
          <BrandLogo />
          <p className="mt-5 max-w-md text-base leading-7 text-[#e1f1ff] lg:text-lg">
            We are ILPHOTEX COMPANY, specializing in providing customized digital solutions for the INONI Education System, which connects school management, learning, finance, and communication in one platform.
          </p>
          <div className="mt-5 flex flex-wrap gap-2.5">
            <span className="rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-sm font-bold text-[#b9ffeb]">School Management</span>
            <span className="rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-sm font-bold text-[#b9ffeb]">Digital Learning</span>
          </div>
        </div>
        <div>
          <h2 className="font-display text-lg font-extrabold uppercase tracking-wide text-white">Quick Links</h2>
          <div className="mt-3 h-px bg-white/15"><span className="block h-[3px] w-12 -translate-y-px bg-gradient-to-r from-[#40bce5] via-[#1b79c9] to-[#b9ffeb]" /></div>
          <nav aria-label="Footer quick links" className="mt-4 flex flex-col gap-3">
            {[
              ['Home', '#home'],
              ['About System', '#about-system'],
              ['Education Programs', '#education-programs-heading'],
              ['Packages', '#packages'],
              ['Contact Us', '#contact'],
            ].map(([label, href]) => (
              <a key={label} href={href} className="group flex items-center gap-2 text-base text-[#e1f1ff] transition hover:text-white lg:text-lg">
                <ChevronRight size={17} className="text-[#40bce5] transition group-hover:translate-x-0.5 group-hover:text-[#b9ffeb]" />
                {label}
              </a>
            ))}
          </nav>
        </div>
        <div>
          <h2 className="font-display text-lg font-extrabold uppercase tracking-wide text-white">Resources</h2>
          <div className="mt-3 h-px bg-white/15"><span className="block h-[3px] w-12 -translate-y-px bg-gradient-to-r from-[#40bce5] via-[#1b79c9] to-[#b9ffeb]" /></div>
          <nav aria-label="Footer resources" className="mt-4 flex flex-col gap-3">
            {[
              ['Student Application', () => openApplyPanel('student')],
              ['Add Your School', openSchoolSignup],
              ['Parent Portal', onLogin],
              ['Pay School Fees', onPaySchool],
              ['Recruitment', onRecruitment],
            ].map(([label, onClick]) => (
              <button key={label} type="button" onClick={onClick} className="group flex items-center gap-2 text-left text-base text-[#e1f1ff] transition hover:text-white lg:text-lg">
                <ChevronRight size={17} className="shrink-0 text-[#40bce5] transition group-hover:translate-x-0.5 group-hover:text-[#b9ffeb]" />
                {label}
              </button>
            ))}
          </nav>
        </div>
        <div>
          <h2 className="font-display text-lg font-extrabold uppercase tracking-wide text-white">Contact Us</h2>
          <div className="mt-3 h-px bg-white/15"><span className="block h-[3px] w-12 -translate-y-px bg-gradient-to-r from-[#40bce5] via-[#1b79c9] to-[#b9ffeb]" /></div>
          <div className="mt-5 flex flex-col gap-3.5">
            <div className="flex min-w-0 items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#083d78] text-[#b9ffeb]"><MapPin size={20} aria-hidden="true" /></span>
              <div className="min-w-0 text-base leading-6 text-[#e1f1ff] lg:text-lg">
                <p>KG219 ST, Remera, Kigali, Rwanda</p>
                <p className="mt-1">PG821+110, Nyagatare, Rwanda</p>
              </div>
            </div>
            <a href="tel:+250795975339" className="flex min-w-0 items-start gap-3 text-base leading-6 text-[#e1f1ff] transition hover:text-white lg:text-lg">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#083d78] text-[#b9ffeb]"><Phone size={20} aria-hidden="true" /></span>
              <span className="pt-2">+250 795 975 339</span>
            </a>
            <a href="tel:4407" className="flex min-w-0 items-start gap-3 text-base leading-6 text-[#e1f1ff] transition hover:text-white lg:text-lg">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#083d78] text-[#b9ffeb]"><Headset size={20} aria-hidden="true" /></span>
              <span className="pt-2">Call Center: 4407</span>
            </a>
            <div className="flex min-w-0 items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#083d78] text-[#b9ffeb]"><Mail size={20} aria-hidden="true" /></span>
              <div className="min-w-0 pt-1 text-base leading-6 text-[#e1f1ff] lg:text-lg">
                <a href="mailto:info@inoni.rw" className="block break-all transition hover:text-white">info@inoni.rw</a>
                <a href="mailto:ilphotex@inoni.rw" className="block break-all transition hover:text-white">ilphotex@inoni.rw</a>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="border-t border-white/15">
        <div className="mx-auto flex max-w-[1680px] flex-col items-center justify-between gap-3 px-5 py-5 text-sm text-[#d7ebff] sm:flex-row sm:px-8">
          <span>© 2026 INONI Education System</span>
          <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="inline-flex items-center gap-2 font-bold text-[#a9bdd3] transition hover:text-white">
            <ArrowUp size={18} className="text-[#40bce5]" /> Back to Top
          </button>
        </div>
      </div>
    </footer>
  </div>;
}

function ApplyMenu({ open, onToggle, onRecruitment, onStudentApply, onAddSchool, onPaySchool, mobile = false }) {
  const items = [
    { label: 'Recruitment', icon: Briefcase, onClick: onRecruitment },
    { label: 'Student apply', icon: GraduationCap, onClick: onStudentApply },
    { label: 'Pay our school', icon: CreditCard, onClick: onPaySchool },
    { label: 'Add your school', icon: School, onClick: onAddSchool },
  ];

  return <div className="relative">
    <button type="button" aria-expanded={open} aria-haspopup="menu" onClick={onToggle} className={`inline-flex items-center gap-2 rounded-xl bg-white/90 font-bold text-[#075194] shadow-sm transition hover:bg-white ${mobile ? 'px-3 py-2 text-[10px]' : 'px-4 py-2.5 text-xs'}`}>
      Apply <ChevronDown size={mobile ? 13 : 15} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
    {open && <div role="menu" className={`absolute right-0 top-full z-[60] mt-2 w-64 rounded-2xl border border-slate-100 bg-white p-3 text-slate-800 shadow-2xl ${mobile ? 'w-60' : ''}`}>
      {items.map(({ label, icon: Icon, onClick }) => <button key={label} type="button" role="menuitem" onClick={onClick} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-blue-800">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-blue-800"><Icon size={18} /></span>{label}
      </button>)}
    </div>}
  </div>;
}
