import { ArrowRight, Briefcase, ChevronDown, CreditCard, GraduationCap, LogIn, School, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import BrandLogo from '../components/BrandLogo';
import api from '../lib/api';
import PublicApplicationForm from './clientView/PublicApplicationForm';

export default function WelcomePortalPage({ onOpenSchool, onAddSchool, onLogin, onPaySchool, onRecruitment }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [applyMenuOpen, setApplyMenuOpen] = useState(false);
  const [applyPanel, setApplyPanel] = useState('');

  function openApplyPanel(panel) {
    setApplyMenuOpen(false);
    setApplyPanel(panel);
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
        <ApplyMenu open={applyMenuOpen} onToggle={() => setApplyMenuOpen((open) => !open)} onRecruitment={() => { setApplyMenuOpen(false); onRecruitment(); }} onStudentApply={() => openApplyPanel('student')} onAddSchool={openSchoolSignup} />
        <button type="button" onClick={onPaySchool} className="inline-flex items-center gap-2 rounded-xl bg-teal-200 px-4 py-2.5 text-xs font-extrabold text-[#075194] hover:bg-white"><CreditCard size={15} />PAY OUR SCHOOL</button>
        <button type="button" onClick={onLogin} className="rounded-xl border-2 border-sky-300 px-5 py-2.5 text-xs font-extrabold hover:bg-white/10">PARENTS PORTAL</button>
      </nav>
      <div className="flex items-center gap-2 md:hidden">
        <ApplyMenu mobile open={applyMenuOpen} onToggle={() => setApplyMenuOpen((open) => !open)} onRecruitment={() => { setApplyMenuOpen(false); onRecruitment(); }} onStudentApply={() => openApplyPanel('student')} onAddSchool={openSchoolSignup} />
        <button type="button" onClick={onPaySchool} className="inline-flex items-center gap-1 rounded-xl bg-teal-200 px-3 py-2 text-[10px] font-extrabold text-[#075194]"><CreditCard size={13} />PAY</button>
        <button type="button" onClick={onLogin} className="rounded-xl border-2 border-sky-300 px-3 py-2 text-[10px] font-extrabold">PORTAL</button>
      </div>
    </header>

    <main>
      {applyPanel === 'student' && <div className="fixed inset-0 z-[70] overflow-y-auto bg-slate-950/65 px-4 py-8 backdrop-blur-sm" onClick={() => setApplyPanel('')}>
        <div role="dialog" aria-modal="true" aria-label="Student application" className="mx-auto my-4 w-full max-w-3xl" onClick={(event) => event.stopPropagation()}><PublicApplicationForm onClose={() => setApplyPanel('')} /></div>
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

      <section id="about-system" className="border-t border-white/10 bg-[#0b478a] px-5 py-12 text-center sm:px-8">
        <div className="mx-auto max-w-4xl"><h2 className="font-display text-2xl font-bold">One platform. Separate school communities.</h2><p className="mt-3 text-sm leading-7 text-blue-100">Open your school’s public page with its registered email, or add a new school and create a profile with your own identity, contact details and photos.</p></div>
        <div id="packages" className="mx-auto mt-8 flex max-w-4xl flex-wrap justify-center gap-3"><button type="button" onClick={openSchoolSignup} className="inline-flex items-center gap-2 rounded-xl bg-teal-200 px-5 py-3 text-sm font-extrabold text-[#075194] hover:bg-white">Add School <ArrowRight size={16} /></button><button type="button" onClick={onLogin} className="rounded-xl border border-white/30 px-5 py-3 text-sm font-bold hover:bg-white/10">Parent portal</button></div>
      </section>
    </main>
    <footer id="contact" className="flex flex-col items-center justify-between gap-3 border-t border-white/10 px-5 py-5 text-xs text-blue-100 sm:flex-row sm:px-8"><span>© 2026 INONI Education System</span><a href="mailto:foreverkingacademy@gmail.com" className="hover:text-white">Contact us</a></footer>
  </div>;
}

function ApplyMenu({ open, onToggle, onRecruitment, onStudentApply, onAddSchool, mobile = false }) {
  const items = [
    { label: 'Recruitment', icon: Briefcase, onClick: onRecruitment },
    { label: 'Student apply', icon: GraduationCap, onClick: onStudentApply },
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
