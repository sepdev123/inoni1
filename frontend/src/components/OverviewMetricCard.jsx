const accents = {
  blue: { top: '#1685ed', icon: 'bg-blue-50 text-blue-700' },
  cyan: { top: '#1685ed', icon: 'bg-cyan-50 text-cyan-700' },
  emerald: { top: '#17bd78', icon: 'bg-emerald-50 text-emerald-700' },
  green: { top: '#17bd78', icon: 'bg-emerald-50 text-emerald-700' },
  mint: { top: '#17bd78', icon: 'bg-emerald-50 text-emerald-700' },
  violet: { top: '#8b5cf6', icon: 'bg-violet-50 text-violet-700' },
  amber: { top: '#f59e0b', icon: 'bg-amber-50 text-amber-700' },
  yellow: { top: '#f59e0b', icon: 'bg-amber-50 text-amber-700' },
  rose: { top: '#fb7185', icon: 'bg-rose-50 text-rose-700' },
  orange: { top: '#fb923c', icon: 'bg-orange-50 text-orange-700' },
};

export default function OverviewMetricCard({
  label,
  title,
  value,
  detail,
  note,
  icon: Icon,
  tone = 'blue',
  loading = false,
  onClick,
  ariaLabel,
  selected = false,
  className = '',
}) {
  const style = accents[tone] || accents.blue;
  const Component = onClick ? 'button' : 'article';
  const helper = [detail, note].filter(Boolean).join(' · ');
  return (
    <Component
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      aria-label={ariaLabel}
      aria-pressed={onClick ? selected : undefined}
      className={`relative isolate h-[132px] min-h-[132px] overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-[0_2px_6px_rgba(15,23,42,0.12)] ${onClick ? 'w-full cursor-pointer transition hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2' : ''} ${selected ? 'ring-2 ring-cyan-600 ring-offset-1' : ''} ${className}`}
      style={{ borderTop: `4px solid ${style.top}` }}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="pt-1 text-sm font-semibold leading-5 text-slate-700">{label || title}</p>
        {Icon && <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${style.icon}`}><Icon size={20} strokeWidth={2.1} /></span>}
      </div>
      <strong className="mt-2 block truncate font-display text-[28px] font-extrabold leading-none tracking-tight text-slate-950">
        {loading ? '—' : value}
      </strong>
      {helper && <p className="overview-metric-card-helper mt-1 truncate text-[10px] leading-3 text-slate-500">{helper}</p>}
    </Component>
  );
}
