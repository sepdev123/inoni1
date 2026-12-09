import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';

const chartColors = ['#0e7490', '#16a34a', '#f59e0b', '#6366f1', '#db2777', '#14b8a6', '#f97316', '#64748b'];
const money = (value) => `${Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} RWF`;
const formatStatus = (status) => String(status || 'draft').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
const compactCurrency = (value) => {
  const amount = Number(value || 0);
  if (Math.abs(amount) >= 1000000) return `${(amount / 1000000).toFixed(1)}m`;
  if (Math.abs(amount) >= 1000) return `${(amount / 1000).toFixed(0)}k`;
  return String(amount);
};
const chartTooltipStyle = {
  contentStyle: { borderRadius: '12px', borderColor: '#cbd5e1', boxShadow: '0 8px 24px rgba(15, 23, 42, .12)' },
  labelStyle: { color: '#0f172a', fontWeight: 700 },
  formatter: (value, name) => [money(value), name],
};

function Panel({ title, children }) {
  return <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_3px_18px_rgba(15,23,42,0.045)] sm:p-5">
    <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
      <h2 className="font-display text-base font-bold tracking-tight text-slate-800">{title}</h2>
    </div>
    {children}
  </section>;
}

export function PieChartPanel({ title, rows, valueKey, onSelect, countValues = false }) {
  const total = rows.reduce((sum, row) => sum + Math.max(0, Number(row[valueKey] || 0)), 0);
  const chartRows = rows.map((row, index) => ({
    ...row,
    label: row.category || formatStatus(row.status),
    value: Math.max(0, Number(row[valueKey] || 0)),
    color: chartColors[index % chartColors.length],
  }));
  const formatPieValue = (value, name) => {
    const formattedValue = countValues ? Number(value).toLocaleString() : money(value);
    const percentage = total > 0 ? (Number(value) / total * 100).toFixed(1) : '0.0';
    return [`${formattedValue} · ${percentage}%`, name];
  };

  return <Panel title={title}>
    {total > 0
      ? <div className="h-[300px] w-full" aria-label={title}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={chartRows}
              dataKey="value"
              nameKey="label"
              innerRadius="48%"
              outerRadius="72%"
              paddingAngle={2}
              onClick={(entry) => onSelect?.(entry.payload || entry)}
              style={{ cursor: onSelect ? 'pointer' : 'default' }}
              isAnimationActive={false}
            >
              {chartRows.map((row) => <Cell key={row.label} fill={row.color} />)}
            </Pie>
            <Tooltip formatter={formatPieValue} contentStyle={chartTooltipStyle.contentStyle} labelStyle={chartTooltipStyle.labelStyle} />
            <Legend verticalAlign="bottom" height={40} />
          </PieChart>
        </ResponsiveContainer>
        {onSelect && <p className="text-center text-[10px] text-slate-500">Select a chart segment to open its records.</p>}
      </div>
      : <p className="py-8 text-center text-sm text-slate-500">No records exist for this period.</p>}
  </Panel>;
}

export function MonthlyBars({ rows }) {
  const chartRows = rows.map((row) => ({
    ...row,
    approvedBudget: Number(row.approvedBudget || 0),
    actualExpenses: Number(row.actualExpenses || 0),
    remaining: Math.max(0, Number(row.approvedBudget || 0) - Number(row.actualExpenses || 0)),
  }));
  return <Panel title="Monthly approved budget vs actual paid expenses">
    {chartRows.length
      ? <ResponsiveContainer width="100%" height={300}>
        <BarChart data={chartRows} margin={{ top: 12, right: 12, left: 8, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="month" tick={{ fontSize: 10 }} />
          <YAxis tickFormatter={compactCurrency} tick={{ fontSize: 10 }} width={55} />
          <Tooltip {...chartTooltipStyle} />
          <Legend />
          <Bar dataKey="approvedBudget" name="Approved budget" fill="#0e7490" radius={[4, 4, 0, 0]} />
          <Bar dataKey="actualExpenses" name="Actual paid" fill="#f59e0b" radius={[4, 4, 0, 0]} />
          <Bar dataKey="remaining" name="Remaining" fill="#16a34a" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
      : <p className="py-8 text-center text-sm text-slate-500">No monthly transactions are available for this period.</p>}
  </Panel>;
}

export function IncomeExpenseBars({ rows }) {
  const chartRows = rows.map((row) => ({
    ...row,
    actualIncome: Number(row.actualIncome || 0),
    actualExpenses: Number(row.actualExpenses || 0),
  }));
  return <Panel title="Monthly income received vs expenses paid">
    {chartRows.length
      ? <ResponsiveContainer width="100%" height={300}>
        <BarChart data={chartRows} margin={{ top: 12, right: 12, left: 8, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="month" tick={{ fontSize: 10 }} />
          <YAxis tickFormatter={compactCurrency} tick={{ fontSize: 10 }} width={55} />
          <Tooltip {...chartTooltipStyle} />
          <Legend />
          <Bar dataKey="actualIncome" name="Income received" fill="#16a34a" radius={[4, 4, 0, 0]} />
          <Bar dataKey="actualExpenses" name="Expenses paid" fill="#db2777" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
      : <p className="py-8 text-center text-sm text-slate-500">No cash activity exists for this period.</p>}
  </Panel>;
}

export function CategoryPerformanceBars({ rows }) {
  const chartRows = rows.map((row) => ({
    ...row,
    plannedBudget: Number(row.plannedBudget || 0),
    approvedBudget: Number(row.approvedBudget || 0),
    actualPaid: Number(row.actualPaid || 0),
  }));
  return <Panel title="Finance category performance">
    {chartRows.length
      ? <ResponsiveContainer width="100%" height={Math.max(300, chartRows.length * 52)}>
        <BarChart data={chartRows} layout="vertical" margin={{ top: 12, right: 20, left: 16, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" horizontal={false} />
          <XAxis type="number" tickFormatter={compactCurrency} tick={{ fontSize: 10 }} />
          <YAxis type="category" dataKey="category" width={130} tick={{ fontSize: 10 }} />
          <Tooltip {...chartTooltipStyle} />
          <Legend />
          <Bar dataKey="plannedBudget" name="Planned" fill="#0e7490" radius={[0, 4, 4, 0]} />
          <Bar dataKey="approvedBudget" name="Approved" fill="#16a34a" radius={[0, 4, 4, 0]} />
          <Bar dataKey="actualPaid" name="Actual paid" fill="#f59e0b" radius={[0, 4, 4, 0]} />
        </BarChart>
      </ResponsiveContainer>
      : <p className="py-8 text-center text-sm text-slate-500">No category budget or expense records match these filters.</p>}
  </Panel>;
}

export function TermComparison({ rows }) {
  const chartRows = rows.map((row) => ({
    ...row,
    termLabel: row.selected ? `${row.term} · selected` : row.term,
    actualIncome: Number(row.actualIncome || 0),
    actualExpenses: Number(row.actualExpenses || 0),
  }));
  return <Panel title="Academic term comparison">
    {chartRows.length
      ? <ResponsiveContainer width="100%" height={300}>
        <BarChart data={chartRows} margin={{ top: 12, right: 12, left: 8, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="termLabel" tick={{ fontSize: 10 }} />
          <YAxis tickFormatter={compactCurrency} tick={{ fontSize: 10 }} width={55} />
          <Tooltip {...chartTooltipStyle} />
          <Legend />
          <Bar dataKey="actualIncome" name="Income received" fill="#16a34a" radius={[4, 4, 0, 0]} />
          <Bar dataKey="actualExpenses" name="Expenses paid" fill="#db2777" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
      : <p className="py-8 text-center text-sm text-slate-500">Select an academic year with configured terms to compare actual income and paid expenses.</p>}
  </Panel>;
}
