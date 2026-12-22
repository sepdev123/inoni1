const toneClasses = {
  blue: 'bg-blue-50 text-blue-700',
  cyan: 'bg-cyan-50 text-cyan-700',
  green: 'bg-emerald-50 text-emerald-700',
  emerald: 'bg-emerald-50 text-emerald-700',
  yellow: 'bg-amber-50 text-amber-700',
  amber: 'bg-amber-50 text-amber-700',
  violet: 'bg-violet-50 text-violet-700',
  rose: 'bg-rose-50 text-rose-700',
  orange: 'bg-orange-50 text-orange-700',
  teal: 'bg-teal-50 text-teal-700',
};

const dashboardToneClasses = {
  blue: 'border-blue-600 bg-gradient-to-br from-[#1685ed] to-[#0864cf] text-white shadow-blue-700/15',
  cyan: 'border-cyan-600 bg-gradient-to-br from-[#1685ed] to-[#0864cf] text-white shadow-blue-700/15',
  green: 'border-emerald-500 bg-gradient-to-br from-[#17bd78] to-[#07985d] text-white shadow-emerald-700/15',
  emerald: 'border-emerald-500 bg-gradient-to-br from-[#17bd78] to-[#07985d] text-white shadow-emerald-700/15',
  yellow: 'border-amber-400 bg-gradient-to-br from-[#ffc83d] to-[#f0aa00] text-amber-950 shadow-amber-700/10',
  amber: 'border-amber-400 bg-gradient-to-br from-[#ffc83d] to-[#f0aa00] text-amber-950 shadow-amber-700/10',
  violet: 'border-violet-500 bg-gradient-to-br from-[#8b5cf6] to-[#6d3ee7] text-white shadow-violet-700/15',
  rose: 'border-rose-500 bg-gradient-to-br from-[#fb7185] to-[#e11d48] text-white shadow-rose-700/15',
  orange: 'border-orange-400 bg-gradient-to-br from-[#fb923c] to-[#ea580c] text-white shadow-orange-700/15',
  teal: 'border-teal-500 bg-gradient-to-br from-[#14b8a6] to-[#0f766e] text-white shadow-teal-700/15',
};

export default function MetricCard({ icon: Icon, label, value, tone = 'blue', color, detail, loading = false, className = '', onClick, ariaLabel, dashboardVariant = false }) {
  const Component = onClick ? 'button' : 'article';
  return (
    <Component
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      aria-label={ariaLabel}
      className={`inoni-card inoni-stat-card ${dashboardVariant ? 'inoni-dashboard-metric' : ''} inoni-card--${tone} group relative isolate min-h-[132px] overflow-hidden rounded-2xl border shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-lg ${dashboardVariant ? dashboardToneClasses[tone] || dashboardToneClasses.blue : 'border-slate-200/80 bg-white'} ${onClick ? 'w-full cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2' : ''} ${className}`}
    >
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={dashboardVariant ? 'inoni-stat-card-label text-white/90' : 'inoni-stat-card-label'}>{label}</p>
          {detail && <p className={`mt-1 text-[10px] font-semibold ${dashboardVariant ? 'text-white/70' : 'text-slate-400'}`}>{detail}</p>}
        </div>
        {Icon && <span className={`inoni-stat-card-icon grid h-10 w-10 shrink-0 place-items-center rounded-xl ${dashboardVariant ? 'bg-white/90 text-slate-800 shadow-sm' : color || toneClasses[tone] || toneClasses.blue}`}><Icon size={20} strokeWidth={2.1} /></span>}
      </div>
      <strong className={`inoni-stat-card-value relative mt-5 block break-words font-display font-extrabold tracking-tight ${dashboardVariant ? 'text-white' : ''}`}>
        {loading ? '—' : value}
      </strong>
    </Component>
  );
}