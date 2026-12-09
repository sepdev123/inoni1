const fallbackColors = ['#82c811', '#f4c900', '#f0444d', '#8b4ef7', '#1768a9', '#91a0b6', '#20a8d7'];

export default function ChartPair({ rows = [], series = [], children, className = '', formatValue = (value) => new Intl.NumberFormat().format(value), otherLabel = 'Other' }) {
  const items = series.length
    ? series.map((item, index) => ({
      label: item.label,
      color: item.color || fallbackColors[index % fallbackColors.length],
      value: rows.reduce((total, row) => total + Math.max(0, Number(row.values?.[item.key] ?? row[item.key]) || 0), 0),
    }))
    : rows.map((row, index) => ({
      label: row.label || row.displayValue || `Item ${index + 1}`,
      color: row.color || fallbackColors[index % fallbackColors.length],
      value: Math.max(0, Number(row.value ?? row.average ?? row.score ?? row.passRate ?? row.percentage ?? row.amount ?? row.count) || 0),
    }));
  const displayItems = items.length > 6
    ? [...items.slice(0, 5), { label: otherLabel, color: '#91a0b6', value: items.slice(5).reduce((sum, item) => sum + item.value, 0) }]
    : items;
  const total = items.reduce((sum, item) => sum + item.value, 0);
  const radius = 43;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return <div className={`inoni-chart-pair ${className}`}>
    <section className="inoni-chart-summary" aria-label="Chart summary">
      <div className="inoni-chart-donut">
        <svg viewBox="0 0 120 120" role="img" aria-label={`Donut chart showing total ${total}`}>
          <circle cx="60" cy="60" r={radius} fill="none" stroke="#e8edf3" strokeWidth="14" />
          {total > 0 && displayItems.filter((item) => item.value > 0).map((item) => {
            const length = circumference * item.value / total;
            const segment = <circle key={item.label} cx="60" cy="60" r={radius} fill="none" stroke={item.color} strokeWidth="14" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-offset} />;
            offset += length;
            return segment;
          })}
        </svg>
        <div className="inoni-chart-donut-total">
          <strong>{formatValue(total)}</strong>
          <span>Total</span>
        </div>
      </div>
      <ul className="inoni-chart-legend">
        {displayItems.map((item, index) => <li key={`${item.label}-${index}`}>
          <span className="inoni-chart-legend-label"><i style={{ backgroundColor: item.color }} />{item.label}</span>
          <strong>{formatValue(item.value)}</strong>
        </li>)}
      </ul>
    </section>
    <div className="inoni-chart-detail">{children}</div>
  </div>;
}
