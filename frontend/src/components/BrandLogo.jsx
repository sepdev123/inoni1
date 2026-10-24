export default function BrandLogo({ className = '', tone = 'dark', showName = true }) {
  const textColor = tone === 'light' ? 'text-slate-900' : 'text-white';
  const accentColor = tone === 'light' ? 'text-emerald-600' : 'text-emerald-400';

  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <img src="/ishema-mark.png" alt="" aria-hidden="true" className="h-12 w-12 shrink-0 object-contain drop-shadow-md" />
      {showName && (
        <span className="min-w-0 text-left leading-none">
          <span className={`block font-display text-[1.4rem] font-black tracking-tight ${textColor}`}>
            INON<span className={accentColor}>I</span>
          </span>
          <span className={`mt-1 block text-[9px] font-bold tracking-[0.08em] ${accentColor}`}>Education System</span>
        </span>
      )}
    </span>
  );
}
