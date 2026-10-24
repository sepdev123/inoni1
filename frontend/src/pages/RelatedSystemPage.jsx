import { useEffect, useState } from 'react';
import { ArrowDown, ArrowRight, ArrowUpRight, BadgeCheck, BriefcaseBusiness, Building2, CheckCircle2, ChevronDown, ClipboardCheck, Handshake, HeartHandshake, Mail, ShieldCheck, Sparkles, UsersRound, X } from 'lucide-react';

const systems = {
  'tgs-official': {
    name: 'TGS Official Website',
    category: 'Public Service Information',
    headline: 'Public service information, clearly connected.',
    description: 'Explore the TGS information portal and find the guidance relevant to your next step.',
    workflow: ['Explore official information', 'Review the relevant guidance', 'Use the appropriate service channel'],
    impact: 'A clear starting point for people looking for public-service information and guidance.',
    guidelines: ['Review the latest official guidance before taking action.', 'Use only official channels for personal or employment information.', 'Contact the responsible office if you need help.'],
    icon: Building2,
    accent: 'blue',
  },
  'e-correspondence': {
    name: 'E-Correspondence',
    category: 'Digital Correspondence',
    headline: 'Correspondence made easier to follow.',
    description: 'A dedicated information page for the E-Correspondence service and its digital communication workflow.',
    workflow: ['Prepare your correspondence', 'Follow the instructions from your organization', 'Use the authorized correspondence channel'],
    impact: 'A more organized path for understanding how digital correspondence is handled.',
    guidelines: ['Follow your organization’s records and communication policies.', 'Do not include confidential information in an unapproved channel.', 'Ask your administrator for access instructions.'],
    icon: Mail,
    accent: 'indigo',
  },
  'ikorere-hr': {
    name: 'Ikorere HR System',
    category: 'Human Resources',
    headline: 'A clearer path to HR services.',
    description: 'Learn about the Ikorere HR System and find where to get official access and support.',
    workflow: ['Check with your HR administrator', 'Follow the account access instructions', 'Use the designated HR service channel'],
    impact: 'A central information point for people looking for HR system guidance.',
    guidelines: ['Keep your account credentials private.', 'Use accurate information when dealing with HR records.', 'Contact your HR administrator about access or corrections.'],
    icon: UsersRound,
    accent: 'emerald',
  },
  'ias-ips': {
    name: 'IAS-IPS System',
    category: 'Information System',
    headline: 'Information and services in one place.',
    description: 'This portal introduces the IAS-IPS System and directs visitors to their organization for official access details.',
    workflow: ['Confirm that you should use this system', 'Request access from the responsible administrator', 'Follow the official instructions provided'],
    impact: 'A simple starting point for finding system information and access guidance.',
    guidelines: ['Use only an account issued to you.', 'Protect any information you access.', 'Report access problems to your system administrator.'],
    icon: ShieldCheck,
    accent: 'amber',
  },
  'db-internship': {
    name: 'The DB Internship',
    category: 'Internship Information',
    headline: 'Take the next step in your career journey.',
    description: 'Discover information about The DB Internship and learn how to find official application guidance.',
    workflow: ['Read the internship information', 'Check eligibility and requirements', 'Follow the official application instructions'],
    impact: 'A welcoming entry point for learning about internship opportunities and next steps.',
    guidelines: ['Read each opportunity’s requirements carefully.', 'Submit truthful and complete information.', 'Use only official channels when sharing personal documents.'],
    icon: BriefcaseBusiness,
    accent: 'cyan',
  },
};

const sections = [
  { id: 'home', label: 'Home' },
  { id: 'about', label: 'About Us' },
  { id: 'workflow', label: 'Workflow' },
  { id: 'impact', label: 'Our Impact' },
  { id: 'guidelines', label: 'Guidelines' },
];

const sectionIds = sections.map(({ id }) => id);
const relatedSystemRoute = (pathname) => {
  const match = pathname.match(/^\/related-systems\/([^/]+)(?:\/([^/]+))?\/?$/);
  if (!match) return null;
  return { system: match[1], destination: match[2] || 'home' };
};

const getPageState = () => {
  const route = relatedSystemRoute(window.location.pathname);
  const params = new URLSearchParams(window.location.search);
  const requestedDestination = route?.destination || params.get('section') || 'home';
  const action = requestedDestination === 'sign-in' ? 'sign-in' : requestedDestination === 'apply' ? 'apply' : '';
  return {
    section: sectionIds.includes(requestedDestination) ? requestedDestination : 'home',
    notice: action === 'sign-in'
      ? 'Online sign-in is not connected for this service yet. Please contact the responsible administrator for official access.'
      : action === 'apply'
        ? 'Applications are not connected for this service yet. Please follow official guidance from the responsible organization.'
        : '',
  };
};

export default function RelatedSystemPage({ systemSlug, onBack, onOpenSystem }) {
  const [pageState, setPageState] = useState(getPageState);
  const { section: activeSection, notice } = pageState;
  const system = systems[systemSlug] || systems['tgs-official'];
  const SystemIcon = system.icon;
  const accent = {
    blue: { text: 'text-blue-700', bg: 'bg-blue-600', soft: 'bg-blue-50', border: 'border-blue-100', ring: 'focus-visible:ring-blue-500' },
    indigo: { text: 'text-indigo-700', bg: 'bg-indigo-600', soft: 'bg-indigo-50', border: 'border-indigo-100', ring: 'focus-visible:ring-indigo-500' },
    emerald: { text: 'text-emerald-700', bg: 'bg-emerald-600', soft: 'bg-emerald-50', border: 'border-emerald-100', ring: 'focus-visible:ring-emerald-500' },
    amber: { text: 'text-amber-700', bg: 'bg-amber-500', soft: 'bg-amber-50', border: 'border-amber-100', ring: 'focus-visible:ring-amber-500' },
    cyan: { text: 'text-cyan-700', bg: 'bg-cyan-600', soft: 'bg-cyan-50', border: 'border-cyan-100', ring: 'focus-visible:ring-cyan-500' },
  }[system.accent];

  useEffect(() => {
    const restorePageState = () => setPageState(getPageState());
    window.addEventListener('popstate', restorePageState);
    return () => window.removeEventListener('popstate', restorePageState);
  }, []);

  useEffect(() => {
    const { section } = getPageState();
    const target = document.getElementById(`system-${section}`);
    if (target) window.requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
  }, [systemSlug]);

  const goToSection = (id) => {
    const url = new URL(window.location.href);
    url.pathname = `/related-systems/${encodeURIComponent(systemSlug)}/${id}`;
    url.search = '';
    url.hash = '';
    window.history.pushState({}, '', url);
    setPageState({ section: id, notice: '' });
    document.getElementById(`system-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const showActionNotice = (action) => {
    const url = new URL(window.location.href);
    url.pathname = `/related-systems/${encodeURIComponent(systemSlug)}/${action}`;
    url.search = '';
    url.hash = '';
    window.history.pushState({}, '', url);
    setPageState({
      section: 'home',
      notice: action === 'sign-in'
        ? 'Online sign-in is not connected for this service yet. Please contact the responsible administrator for official access.'
        : 'Applications are not connected for this service yet. Please follow official guidance from the responsible organization.',
    });
  };

  return <div className="min-h-screen bg-white text-slate-900">
    <header className="sticky top-3 z-30 mx-3 mt-3 rounded-full border border-slate-100 bg-white/95 shadow-lg shadow-slate-900/10 backdrop-blur sm:mx-6 lg:mx-8">
      <div className="mx-auto flex max-w-[1500px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <button type="button" onClick={onBack} aria-label="Back to candidate portal" className="flex min-w-0 items-center gap-3 rounded-full text-left">
          <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${accent.soft} ${accent.text}`}><SystemIcon size={23} /></span>
          <span className="min-w-0"><span className="block truncate text-sm font-black sm:text-base">{system.name}</span><span className="block truncate text-[10px] font-bold uppercase tracking-wider text-slate-400">{system.category}</span></span>
        </button>
        <nav aria-label={`${system.name} sections`} className="hidden items-center gap-1 lg:flex">
          {sections.map(({ id, label }) => <button key={id} type="button" onClick={() => goToSection(id)} className={`rounded-full px-3 py-2 text-sm font-bold transition ${activeSection === id ? `${accent.soft} ${accent.text}` : 'text-slate-600 hover:bg-slate-50'}`}>{label}</button>)}
        </nav>
        <button type="button" onClick={() => showActionNotice('sign-in')} className={`inline-flex shrink-0 items-center gap-2 rounded-full ${accent.bg} px-4 py-2.5 text-sm font-extrabold text-white shadow-lg shadow-blue-900/15 transition hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${accent.ring}`}>
          Sign in <ArrowRight size={16} />
        </button>
      </div>
      <nav aria-label={`${system.name} sections`} className="flex gap-1 overflow-x-auto px-3 pb-3 lg:hidden">
        {sections.map(({ id, label }) => <button key={id} type="button" onClick={() => goToSection(id)} className={`shrink-0 rounded-full px-3 py-2 text-xs font-bold ${activeSection === id ? `${accent.soft} ${accent.text}` : 'text-slate-600 hover:bg-slate-50'}`}>{label}</button>)}
      </nav>
    </header>

    {notice && <div role="status" className={`fixed bottom-5 left-1/2 z-50 flex w-[min(92vw,560px)] -translate-x-1/2 items-start gap-3 rounded-2xl border ${accent.border} bg-white p-4 shadow-2xl`}><CheckCircle2 size={20} className={`mt-0.5 shrink-0 ${accent.text}`} /><p className="flex-1 text-sm leading-6 text-slate-700">{notice}</p><button type="button" aria-label="Dismiss message" onClick={() => { const url = new URL(window.location.href); url.pathname = `/related-systems/${encodeURIComponent(systemSlug)}`; url.search = ''; window.history.pushState({}, '', url); setPageState((current) => ({ ...current, notice: '' })); }} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"><X size={17} /></button></div>}

    <main className="mx-auto max-w-[1500px] px-5 pb-16 sm:px-8">
      <section id="system-home" className="grid min-h-[650px] scroll-mt-32 items-center gap-12 py-16 lg:grid-cols-[.95fr_1.05fr] lg:py-20">
        <div>
          <p className={`mb-5 inline-flex items-center gap-2 rounded-full ${accent.soft} px-4 py-2 text-xs font-extrabold uppercase tracking-[.12em] ${accent.text}`}><Sparkles size={15} />{system.category}</p>
          <h1 className="max-w-2xl text-4xl font-black leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl">{system.headline.split(' ').slice(0, 2).join(' ')} <span className={accent.text}>{system.headline.split(' ').slice(2).join(' ')}</span></h1>
          <p className="mt-6 max-w-xl text-base leading-8 text-slate-500 sm:text-lg">{system.description}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <button type="button" onClick={() => goToSection('workflow')} className={`inline-flex items-center gap-2 rounded-full ${accent.bg} px-6 py-3.5 text-sm font-extrabold text-white shadow-xl shadow-blue-900/15 transition hover:-translate-y-0.5 hover:brightness-105`}>Explore service <ArrowRight size={17} /></button>
            <button type="button" onClick={() => goToSection('guidelines')} className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-6 py-3.5 text-sm font-extrabold text-slate-700 transition hover:bg-slate-50">Read guidelines <ArrowDown size={16} /></button>
          </div>
          <p className="mt-5 text-xs leading-5 text-slate-400">This information page is part of the INONI portal. Service login and applications are not connected yet.</p>
        </div>
        <div className="relative mx-auto w-full max-w-[680px]">
          <div className={`absolute -inset-5 rounded-[3rem] ${accent.soft} opacity-75 blur-2xl`} />
          <div className={`relative overflow-hidden rounded-[2rem] border ${accent.border} bg-gradient-to-br from-white via-slate-50 to-slate-100 p-6 shadow-2xl shadow-slate-900/10 sm:p-9`}>
            <div className="flex items-start justify-between gap-4">
              <div><p className={`text-xs font-extrabold uppercase tracking-[.16em] ${accent.text}`}>INONI connected services</p><h2 className="mt-2 text-2xl font-black sm:text-3xl">{system.name}</h2></div>
              <span className={`grid h-14 w-14 shrink-0 place-items-center rounded-2xl ${accent.bg} text-white shadow-lg`}><SystemIcon size={27} /></span>
            </div>
            <p className="mt-3 max-w-lg text-sm leading-6 text-slate-500">Start with clear information, understand the next steps, and find out where to request official access.</p>
            <div className="mt-7 space-y-3">
              {system.workflow.map((step, index) => <div key={step} className="flex items-center gap-4 rounded-2xl border border-white bg-white/90 p-4 shadow-sm"><span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${accent.soft} text-sm font-black ${accent.text}`}>0{index + 1}</span><span className="flex-1 text-sm font-bold text-slate-700">{step}</span><CheckCircle2 size={18} className={accent.text} /></div>)}
            </div>
            <div className={`mt-5 flex items-center gap-3 rounded-2xl ${accent.soft} p-4`}><BadgeCheck size={20} className={accent.text} /><p className="text-xs font-semibold leading-5 text-slate-600">For account access, follow the official instructions from the responsible organization.</p></div>
          </div>
        </div>
      </section>

      <section id="system-about" className={`scroll-mt-32 rounded-[2rem] ${accent.soft} p-7 sm:p-12`}>
        <div className="grid gap-7 md:grid-cols-[.7fr_1.3fr] md:items-center">
          <div><p className={`text-xs font-extrabold uppercase tracking-[.18em] ${accent.text}`}>About us</p><h2 className="mt-3 text-3xl font-black sm:text-4xl">A helpful place to begin.</h2></div>
          <p className="text-base leading-8 text-slate-600 sm:text-lg">{system.description} This page provides a simple overview and general guidance; official service details and account access are managed by the responsible organization.</p>
        </div>
      </section>

      <section id="system-workflow" className="scroll-mt-32 py-20 sm:py-24">
        <div className="mx-auto max-w-2xl text-center"><p className={`text-xs font-extrabold uppercase tracking-[.18em] ${accent.text}`}>Workflow</p><h2 className="mt-3 text-3xl font-black sm:text-4xl">Your next steps, made simple.</h2><p className="mt-4 leading-7 text-slate-500">Use this general guide to understand how to get started. Follow instructions published by the responsible service.</p></div>
        <div className="mt-10 grid gap-4 md:grid-cols-3">{system.workflow.map((step, index) => <article key={step} className={`rounded-3xl border ${accent.border} bg-white p-6 shadow-sm`}><span className={`grid h-12 w-12 place-items-center rounded-2xl ${accent.bg} text-lg font-black text-white`}>{index + 1}</span><h3 className="mt-5 text-lg font-extrabold">{step}</h3><p className="mt-2 text-sm leading-6 text-slate-500">Follow the latest official instructions for this step.</p></article>)}</div>
      </section>

      <section id="system-impact" className={`scroll-mt-32 rounded-[2rem] ${accent.bg} px-7 py-12 text-white sm:px-12 sm:py-16`}>
        <div className="mx-auto max-w-3xl text-center"><span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-white/15"><HeartHandshake size={28} /></span><p className="mt-5 text-xs font-extrabold uppercase tracking-[.2em] text-white/70">Our impact</p><h2 className="mt-3 text-3xl font-black sm:text-4xl">Information that helps people move forward.</h2><p className="mt-5 text-base leading-8 text-white/85 sm:text-lg">{system.impact}</p></div>
        <div className="mx-auto mt-8 flex max-w-2xl flex-wrap justify-center gap-3 text-xs font-bold text-white/90"><span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2"><ClipboardCheck size={15} />Clear guidance</span><span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2"><Handshake size={15} />Official channels</span><span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2"><ShieldCheck size={15} />Responsible access</span></div>
      </section>

      <section id="system-guidelines" className="scroll-mt-32 py-20 sm:py-24">
        <div className="mx-auto max-w-3xl"><p className={`text-center text-xs font-extrabold uppercase tracking-[.18em] ${accent.text}`}>Guidelines</p><h2 className="mt-3 text-center text-3xl font-black sm:text-4xl">Good to know before you begin.</h2><div className="mt-9 space-y-3">{system.guidelines.map((guideline, index) => <details key={guideline} className={`group rounded-2xl border ${accent.border} bg-slate-50 p-5 open:bg-white open:shadow-sm`}><summary className="flex cursor-pointer list-none items-center gap-4 font-extrabold marker:content-none"><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${accent.soft} text-sm ${accent.text}`}>{index + 1}</span><span className="flex-1">{guideline}</span><ChevronDown size={18} className="text-slate-400 transition group-open:rotate-180" /></summary><p className="ml-[52px] mt-3 text-sm leading-6 text-slate-500">For specific or updated instructions, please check with the responsible organization.</p></details>)}</div></div>
      </section>

      <section className="rounded-[2rem] bg-slate-950 px-7 py-12 text-center text-white sm:px-12">
        <p className="text-xs font-extrabold uppercase tracking-[.18em] text-blue-300">Need help?</p><h2 className="mt-3 text-3xl font-black">Ready to take your next step?</h2><p className="mx-auto mt-4 max-w-2xl text-sm leading-7 text-slate-300">Sign-in and application services are not connected on this page yet. Contact the responsible organization for official access and current instructions.</p>
        <div className="mt-7 flex flex-wrap justify-center gap-3"><button type="button" onClick={() => showActionNotice('sign-in')} className="rounded-full bg-white px-6 py-3 text-sm font-extrabold text-slate-900 hover:bg-slate-100">Sign in <ArrowRight size={16} className="ml-2 inline" /></button><button type="button" onClick={() => showActionNotice('apply')} className="rounded-full border border-white/25 px-6 py-3 text-sm font-extrabold text-white hover:bg-white/10">Apply now <ArrowRight size={16} className="ml-2 inline" /></button></div>
      </section>

      <section className="py-12"><div className="flex flex-wrap items-center justify-between gap-4"><div><p className="text-xs font-extrabold uppercase tracking-[.16em] text-slate-400">Explore related systems</p><p className="mt-1 text-sm text-slate-500">Choose another information page.</p></div><div className="flex flex-wrap gap-2">{Object.entries(systems).filter(([slug]) => slug !== systemSlug).map(([slug, item]) => <button key={slug} type="button" onClick={() => onOpenSystem(slug)} className="inline-flex items-center gap-2 rounded-full border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:border-slate-300 hover:bg-slate-50">{item.name}<ArrowUpRight size={13} /></button>)}</div></div></section>
    </main>
    <footer className="border-t border-slate-100 px-5 py-7 text-center text-xs text-slate-400">Powered by INONI · Information page only; sign-in and applications are not connected.</footer>
  </div>;
}
