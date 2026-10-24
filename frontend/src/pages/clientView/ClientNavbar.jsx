import { useState } from 'react';
import { BookOpen, FileText, GraduationCap, House, Info, Lightbulb, Mail, MapPin, Menu, Newspaper, PanelsTopLeft, X } from 'lucide-react';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import { useSchoolProfile } from './useSchoolProfile';

const links = [
  ['home', 'Home', House],
  ['about', 'About us', Info],
  ['academics', 'Academics', BookOpen],
  ['news', 'News', Newspaper],
  ['innovations', 'Innovations', Lightbulb],
  ['publications', 'Publications', FileText],
  ['campus', 'Campus life', PanelsTopLeft],
  ['admissions', 'Admissions', GraduationCap],
  ['contact', 'Contact', MapPin],
];

export default function ClientNavbar({ language, onLanguageChange, onLogin, onNavigate, t }) {
  const [open, setOpen] = useState(false);
  const { school } = useSchoolProfile();
  const schoolName = school?.schoolName || 'Forever King Academy';
  const logoUrl = school?.logoUrl || (school?.schoolCode === 'DEFAULT' ? '/forever.jpg' : null);
  const go = (id) => { onNavigate?.(id); if (!onNavigate) window.dispatchEvent(new CustomEvent('fkams-public-navigate', { detail: id })); setOpen(false); };
  return <nav className="fixed inset-x-0 top-0 z-50 border-t border-t-[#f1d9de] border-b border-b-[#16823b] bg-white text-[#1e3558]">
    <div className="mx-auto flex h-[82px] max-w-[1600px] items-center justify-between gap-5 px-5 sm:px-8">
      <button onClick={() => go('home')} className="flex min-w-0 items-center gap-3 text-left">
        {logoUrl
          ? <img src={logoUrl} alt={`${schoolName} logo`} className="h-11 w-11 shrink-0 rounded-xl border border-slate-200 bg-white object-contain sm:h-12 sm:w-12" />
          : <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-blue-800 sm:h-12 sm:w-12"><GraduationCap size={22} /></span>}
        <span className="min-w-0"><b className="block max-w-52 truncate font-display text-sm font-bold text-[#1e3558]">{schoolName}</b><small className="block text-[8px] font-bold tracking-[0.18em] text-slate-500">EDUCATION SYSTEM</small></span>
      </button>
      <div className="hidden min-w-0 flex-1 items-center justify-between gap-3 xl:flex">
        {links.map(([id, label, Icon]) => <button key={id} onClick={() => go(id)} className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 px-3 py-2 text-[17px] font-semibold text-[#1e3558] transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"><Icon size={18} strokeWidth={2.8} className="text-blue-700" />{label}</button>)}
        <button onClick={onLogin} className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border-2 border-blue-700 px-4 py-2.5 text-[17px] font-bold text-blue-800 transition hover:bg-blue-700 hover:text-white"><Mail size={17} />Login</button>
        <LanguageSwitcher language={language} onChange={onLanguageChange} className="text-sm" />
      </div>
      <button onClick={() => setOpen((value) => !value)} className="rounded-xl p-2 text-blue-800 xl:hidden" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open}>{open ? <X size={22} /> : <Menu size={22} />}</button>
    </div>
    {open && <div className="border-t border-slate-200 bg-white px-5 py-4 shadow-lg xl:hidden"><div className="mx-auto flex max-w-7xl flex-col gap-1">
      {links.map(([id, label, Icon]) => <button key={id} onClick={() => go(id)} className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-3 text-left text-[17px] font-semibold text-[#1e3558] transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800"><Icon size={18} className="text-blue-700" />{label}</button>)}
      <button onClick={onLogin} className="mt-2 inline-flex items-center justify-center gap-2 rounded-xl border-2 border-blue-700 px-4 py-3 text-[17px] font-bold text-blue-800"><Mail size={17} />Login</button>
      <div className="mt-2"><LanguageSwitcher language={language} onChange={onLanguageChange} label={t.language} className="text-sm" /></div>
    </div></div>}
    <div aria-hidden="true" className="h-[2px] bg-[linear-gradient(90deg,#16823b_0%,#16823b_24%,#eab308_24%,#eab308_63%,#16823b_63%,#16823b_100%)]" />
  </nav>;
}
