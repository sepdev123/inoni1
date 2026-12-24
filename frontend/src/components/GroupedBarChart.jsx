import ChartPair from './ChartPair';

export default function GroupedBarChart({
  rows,
  series,
  summarySeries = series,
  maxValue,
  emptyText,
  className = '',
}) {
  const validRows = Array.isArray(rows)
    ? rows.filter((row) => series.some((item) => Number.isFinite(Number(row.values?.[item.key]))))
    : [];
  if (!validRows.length) {
    return <ChartPair rows={[]} series={summarySeries} className={className}>
      <div className="grid min-h-36 place-items-center text-center text-xs text-slate-400">{emptyText}</div>
    </ChartPair>;
  }
  const width = Math.max(640, validRows.length * 58 + 56);
  const height = 190;
  const padding = { top: 20, right: 12, bottom: 52, left: 36 };
  const chartWidth = width - padding.left - padding.right;
  const chartHeight = height - padding.top - padding.bottom;
  const values = validRows.flatMap((row) => series.map(({ key }) => Number(row.values[key]) || 0));
  const max = Math.max(Number(maxValue) || 0, ...values, 1);
  const slot = chartWidth / validRows.length;
  const barWidth = Math.min(series.length > 2 ? 11 : 17, slot * 0.72 / series.length);
  const labelInterval = Math.max(1, Math.ceil(validRows.length / 9));

  return <ChartPair rows={validRows} series={summarySeries} className={className}>
    <div className="overflow-x-auto">
      <div className="mb-1 flex flex-wrap justify-end gap-x-3 gap-y-1">{series.map((item) => <span key={item.key} className="inline-flex items-center gap-1 text-[9px] text-slate-500"><i className="h-2 w-2 rounded-sm" style={{ backgroundColor: item.color }} />{item.label}</span>)}</div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-48 w-full" style={{ minWidth: `${width}px` }} role="img" aria-label="Grouped data chart">
        {[0, 1, 2, 3, 4].map((step) => {
          const y = padding.top + chartHeight * step / 4;
          return <g key={step}><line x1={padding.left} y1={y} x2={width - padding.right} y2={y} stroke={step === 4 ? '#cbd5e1' : '#e6ebf0'} /><text x={padding.left - 6} y={y + 3} textAnchor="end" fill="#8391a2" fontSize="8">{Math.round(max * (1 - step / 4))}</text></g>;
        })}
        {validRows.map((row, index) => {
          const groupStart = padding.left + slot * index + (slot - barWidth * series.length) / 2;
          const showLabel = index % labelInterval === 0 || index === validRows.length - 1;
          return <g key={`${row.label}-${index}`}>
            {series.map((item, seriesIndex) => {
              const value = Math.max(0, Number(row.values[item.key]) || 0);
              const barHeight = value / max * chartHeight;
              const x = groupStart + barWidth * seriesIndex;
              const y = padding.top + chartHeight - barHeight;
              return <g key={item.key}><rect x={x} y={y} width={Math.max(2, barWidth - 2)} height={Math.max(value ? 1 : 0, barHeight)} rx="2" fill={item.color}><title>{`${row.label} · ${item.label}: ${value}`}</title></rect>{value > 0 && validRows.length <= 8 && <text x={x + barWidth / 2} y={Math.max(12, y - 4)} textAnchor="middle" fill="#475569" fontSize="7" fontWeight="600">{value}</text>}</g>;
            })}
            {showLabel && <text x={padding.left + slot * index + slot / 2} y={height - 24} textAnchor="end" transform={`rotate(-28 ${padding.left + slot * index + slot / 2} ${height - 24})`} fill="#64748b" fontSize="8">{String(row.label).length > 13 ? `${String(row.label).slice(0, 12)}…` : row.label}</text>}
          </g>;
        })}
      </svg>
    </div>
  </ChartPair>;
}
