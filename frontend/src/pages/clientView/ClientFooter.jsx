import { ArrowRight, Camera, Globe2, GraduationCap, Link, Mail, MapPin, Phone, PlayCircle } from 'lucide-react';
import { useSchoolProfile } from './useSchoolProfile';

export default function ClientFooter({ onLogin }) {
  const { school } = useSchoolProfile();
  const schoolName = school?.schoolName || 'Forever King Academy';
  const logoUrl = school?.logoUrl || (school?.schoolCode === 'DEFAULT' ? '/forever.jpg' : null);
  const phone = school?.phone || '+250 788 390 989';
  const email = school?.email || 'foreverkingacademy@gmail.com';
  const address = school?.address || 'Murambi, Rwanda';
  const about = school?.aboutText || 'From nursery to primary, we grow confident learners through strong academics, good morals and practical life skills.';
  const profileSocials = [
    ['YouTube', school?.youtubeUrl, PlayCircle],
    ['Instagram', school?.instagramUrl, Camera],
    ['Facebook', school?.facebookUrl, Globe2],
    ['TikTok', school?.tiktokUrl, Link],
  ].filter(([, url]) => url);
  const socials = profileSocials.length ? profileSocials : school?.aboutText ? [] : [
    ['Facebook', 'https://www.facebook.com/61588893200155/', Globe2],
    ['Instagram', 'https://www.instagram.com', Camera],
  ];

  return <footer id="contact" className="bg-[#102f3b] text-white">
    <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 sm:px-8 lg:grid-cols-[1.2fr_.8fr_.8fr]">
      <div>
        <div className="flex items-center gap-3">{logoUrl
          ? <img src={logoUrl} alt={`${schoolName} logo`} className="h-11 w-11 rounded-xl bg-white object-contain" />
          : <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white text-cyan-800"><GraduationCap size={22} /></span>}
          <div><b className="font-display">{schoolName}</b><small className="mt-1 block text-[9px] tracking-[0.17em] text-teal-100/60">EDUCATION SYSTEM</small></div></div>
        <p className="mt-5 max-w-sm whitespace-pre-line text-sm leading-7 text-slate-300">{about}</p>
        {socials.length > 0 && <div className="mt-5 flex gap-2">{socials.map(([label, url, Icon]) => <a key={label} href={url} target="_blank" rel="noreferrer" aria-label={label} title={label} className="rounded-lg bg-white/10 p-2.5 hover:bg-teal-300 hover:text-[#123441]"><Icon size={16} /></a>)}</div>}
      </div>
      <div><h3 className="font-display text-sm font-bold">Explore</h3><div className="mt-4 grid gap-3 text-xs text-slate-300"><a href="#about" className="hover:text-teal-200">About the school</a><a href="#programs" className="hover:text-teal-200">Academic programs</a><a href="#news" className="hover:text-teal-200">Latest updates</a><a href="#admissions" className="hover:text-teal-200">Admissions</a></div></div>
      <div><h3 className="font-display text-sm font-bold">Contact us</h3><div className="mt-4 grid gap-3 text-xs text-slate-300"><a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="flex items-center gap-2 hover:text-teal-200"><Phone size={14} />{phone}</a><a href={`mailto:${email}`} className="flex items-center gap-2 break-all hover:text-teal-200"><Mail size={14} />{email}</a><span className="flex items-start gap-2"><MapPin size={14} className="mt-0.5 shrink-0" />{address}</span></div><button onClick={onLogin} className="mt-6 flex items-center gap-2 rounded-xl bg-teal-300 px-4 py-3 text-xs font-extrabold text-[#123441] hover:bg-white">Login to FKAMS <ArrowRight size={15} /></button></div>
    </div>
    <div className="border-t border-white/10 px-5 py-5 text-center text-[10px] text-slate-400 sm:px-8">© 2026 {schoolName}. All rights reserved.</div>
  </footer>;
}
