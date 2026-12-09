const toneClasses = {
  blue: 'bg-blue-50 text-blue-700',
  cyan: 'bg-cyan-50 text-cyan-700',
  green: 'bg-emerald-50 text-emerald-700',
  emerald: 'bg-emerald-50 text-emerald-700',
  yellow: 'bg-amber-50 text-amber-700',
  amber: 'bg-amber-50 text-amber-700',
  violet: 'bg-violet-50 text-violet-700',
  rose: 'bg-rose-50 text-rose-700',
  teal: 'bg-teal-50 text-teal-700',
};

export default function MetricCard({ icon: Icon, label, value, tone = 'blue', color, detail, loading = false, className = '' }) {
  return (
    <article className={`inoni-card inoni-stat-card inoni-card--${tone} group rounded-2xl border border-slate-200/80 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="inoni-stat-card-label">{label}</p>
          {detail && <p className="mt-1 text-[10px] font-semibold text-slate-400">{detail}</p>}
        </div>
        {Icon && <span className={`inoni-stat-card-icon grid h-10 w-10 shrink-0 place-items-center rounded-xl ${color || toneClasses[tone] || toneClasses.blue}`}><Icon size={20} /></span>}
      </div>
      <strong className="inoni-stat-card-value mt-5 block break-words font-display font-bold tracking-tight">
        {loading ? '—' : value}
      </strong>
    </article>
  );
}