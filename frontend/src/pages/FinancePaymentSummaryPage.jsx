import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CalendarDays, CircleDollarSign, LoaderCircle, RefreshCw, TrendingUp } from 'lucide-react';
import ChartPair from '../components/ChartPair';
import api from '../lib/api';

const money = (amount) => `${Number(amount || 0).toLocaleString()} RWF`;
const compactMoney = (amount) => `${Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(amount)} RWF`;

const cards = [
  { key: 'today', label: 'Collected today', note: 'Payments received today', icon: CalendarDays, tone: 'bg-blue-50 text-blue-700' },
  { key: 'week', label: 'Paid this week', note: 'From Monday this week', icon: TrendingUp, tone: 'bg-emerald-50 text-emerald-700' },
  { key: 'month', label: 'Paid this month', note: 'From the first day of this month', icon: CircleDollarSign, tone: 'bg-violet-50 text-violet-700' },
  { key: 'total', label: 'Total paid', note: 'All recorded school finance payments', icon: CircleDollarSign, tone: 'bg-amber-50 text-amber-700' },
];
const chartPeriods = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
  { key: 'total', label: 'All time' },
];
const trendPeriods = [
  { key: 'day', label: 'Day' },
  { key: 'week', label: 'Week' },
];
const chartColors = ['#2c5b83', '#3786a5', '#4eafbd', '#3288a5', '#b4e2d6'];
const chartWidth = 760;
const chartHeight = 320;
const chartPlot = { left: 78, right: 18, top: 30, bottom: 88 };
const formatTrendPeriod = (value, granularity) => {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return granularity === 'day'
    ? date.toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'short' })
    : `Week of ${date.toLocaleDateString('en', { day: 'numeric', month: 'short' })}`;
};

export default function FinancePaymentSummaryPage() {
  const [summary, setSummary] = useState(null);
  const [categories, setCategories] = useState([]);
  const [trends, setTrends] = useState({ days: [], weeks: [] });
  const [scope, setScope] = useState(null);
  const [chartPeriod, setChartPeriod] = useState('total');
  const [trendGranularity, setTrendGranularity] = useState('day');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data } = await api.get('/finance/payment-summary');
    if (!data?.summary || !Array.isArray(data.categories)
      || !Array.isArray(data.trends?.days) || !Array.isArray(data.trends?.weeks)
      || !['school', 'all_schools'].includes(data.scope)) {
      throw new Error('Payment summary response is incomplete. Refresh and try again.');
    }
    return data;
  }, []);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const data = await load();
        if (active) {
          setSummary(data.summary);
          setCategories(data.categories);
          setTrends(data.trends);
          setScope(data.scope);
          setError('');
        }
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.error || requestError.message || 'Could not load payment summary.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void refresh();
    const interval = window.setInterval(() => { void refresh(); }, 60_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [load]);

  const refresh = async () => {
    setLoading(true);
    try {
      const data = await load();
      setSummary(data.summary);
      setCategories(data.categories);
      setTrends(data.trends);
      setScope(data.scope);
      setError('');
    } catch (requestError) {
      setError(requestError.response?.data?.error || requestError.message || 'Could not load payment summary.');
    } finally {
      setLoading(false);
    }
  };

  const chartValues = categories.map((category) => ({
    ...category,
    value: Number(category[chartPeriod] || 0),
  }));
  const chartMax = Math.max(...chartValues.map(({ value }) => value), 0);
  const chartPlotHeight = chartHeight - chartPlot.top - chartPlot.bottom;
  const chartPlotWidth = chartWidth - chartPlot.left - chartPlot.right;
  const chartStep = chartValues.length ? chartPlotWidth / chartValues.length : chartPlotWidth;
  const chartBarWidth = Math.min(76, chartStep * 0.58);
  const trendData = (trendGranularity === 'day' ? trends.days : trends.weeks)
    .map((period) => ({ ...period, amount: Number(period.amount || 0) }));
  const trendMax = Math.max(...trendData.map(({ amount }) => amount), 0);
  const trendMin = Math.min(...trendData.map(({ amount }) => amount), trendMax);
  const highestPeriod = trendData.find(({ amount }) => amount === trendMax);
  const lowestPeriod = trendData.find(({ amount }) => amount === trendMin);
  const trendPlotHeight = chartHeight - chartPlot.top - chartPlot.bottom;
  const trendPlotWidth = chartWidth - chartPlot.left - chartPlot.right;
  const trendStep = trendData.length ? trendPlotWidth / trendData.length : trendPlotWidth;
  const trendBarWidth = Math.min(48, trendStep * 0.62);

  return <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-8">
    <section className="inoni-page-heading relative overflow-hidden rounded-3xl p-6 text-white shadow-xl sm:p-8">
      <div className="pointer-events-none absolute -right-12 -top-16 h-60 w-60 rounded-full border-[36px] border-white/5" />
      <div className="relative flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="inoni-page-heading-eyebrow">Finance workspace</p>
          <h1 className="inoni-page-heading-title font-display">Payments</h1>
          <p className="inoni-page-heading-description">{scope === 'all_schools' ? 'Collected payments across all schools.' : 'Collected payments across this school’s finance categories.'}</p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={loading} aria-label="Refresh payment totals" className="grid h-11 w-11 place-items-center rounded-xl border border-white/20 text-white transition hover:bg-white/10 disabled:opacity-50">
          <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>
    </section>

    {error && <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><AlertTriangle size={16} />{error}</div>}

    {loading && !summary
      ? <div className="grid min-h-48 place-items-center rounded-3xl border border-slate-200 bg-white"><LoaderCircle className="animate-spin text-blue-800" /></div>
      : summary && <>
        <section aria-label="Payment totals" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map(({ key, label, note, icon: Icon, tone }) => <article key={key} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <span className={`grid h-12 w-12 place-items-center rounded-xl ${tone}`}><Icon size={21} /></span>
            <p className="mt-5 break-words text-2xl font-black tracking-tight text-[#17333d]">{money(summary[key])}</p>
            <h2 className="mt-1 text-sm font-bold text-slate-800">{label}</h2>
            <p className="mt-1 text-xs text-slate-500">{note}</p>
          </article>)}
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 p-5">
            <div>
              <h2 className="font-display text-base font-bold text-slate-800">Payment collection trend</h2>
              <p className="mt-1 text-xs text-slate-500">{trendGranularity === 'day' ? 'Daily collections from Monday through today this week.' : 'Weekly collections for the last 12 weeks, including this week so far.'}</p>
            </div>
            <div className="flex gap-2" aria-label="Trend interval">
              {trendPeriods.map(({ key, label }) => <button
                key={key}
                type="button"
                aria-pressed={trendGranularity === key}
                onClick={() => setTrendGranularity(key)}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${trendGranularity === key ? 'bg-[#175365] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
              >{label}</button>)}
            </div>
          </div>
          {trendData.length && trendMax > 0
            ? <ChartPair
              rows={trendData.map(({ periodStart, amount }, index) => ({ label: formatTrendPeriod(periodStart, trendGranularity), value: amount, color: chartColors[index % chartColors.length] }))}
              formatValue={compactMoney}
              otherLabel="Other periods"
            ><>
              <div className="grid gap-3 border-b border-slate-100 p-5 sm:grid-cols-2">
                <article className="rounded-xl bg-emerald-50 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700">{trendGranularity === 'day' ? 'Highest collection day' : 'Highest collection week'}</p>
                  <p className="mt-1 font-bold text-emerald-950">{formatTrendPeriod(highestPeriod.periodStart, trendGranularity)}</p>
                  <p className="mt-1 text-sm font-semibold tabular-nums text-emerald-800">{money(highestPeriod.amount)}</p>
                </article>
                <article className="rounded-xl bg-amber-50 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-amber-700">{trendGranularity === 'day' ? 'Lowest collection day' : 'Lowest collection week'}</p>
                  <p className="mt-1 font-bold text-amber-950">{formatTrendPeriod(lowestPeriod.periodStart, trendGranularity)}</p>
                  <p className="mt-1 text-sm font-semibold tabular-nums text-amber-800">{money(lowestPeriod.amount)}</p>
                </article>
              </div>
              <div className="overflow-x-auto p-4 sm:p-6">
                <svg
                  viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                  role="img"
                  aria-label={`${trendGranularity === 'day' ? 'Daily' : 'Weekly'} payment collections`}
                  className="mx-auto block min-w-[640px] max-w-full"
                >
                  <title>{trendGranularity === 'day' ? 'Payments collected each day this week' : 'Payments collected each week for the last 12 weeks'}</title>
                  <desc>{trendData.map(({ periodStart, amount }) => `${formatTrendPeriod(periodStart, trendGranularity)}: ${money(amount)}`).join('. ')}</desc>
                  {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
                    const y = chartPlot.top + trendPlotHeight * (1 - fraction);
                    return <g key={fraction}>
                      <line x1={chartPlot.left} x2={chartWidth - chartPlot.right} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray={fraction === 0 ? undefined : '4 5'} />
                      <text x={chartPlot.left - 10} y={y + 4} textAnchor="end" className="fill-slate-500" fontSize="11">{compactMoney(trendMax * fraction)}</text>
                    </g>;
                  })}
                  {trendData.map(({ periodStart, amount }, index) => {
                    const barHeight = trendPlotHeight * amount / trendMax;
                    const x = chartPlot.left + trendStep * index + (trendStep - trendBarWidth) / 2;
                    const y = chartPlot.top + trendPlotHeight - barHeight;
                    const date = new Date(`${periodStart}T00:00:00`);
                    const labels = trendGranularity === 'day'
                      ? [date.toLocaleDateString('en', { weekday: 'short' }), date.toLocaleDateString('en', { day: 'numeric', month: 'short' })]
                      : [date.toLocaleDateString('en', { day: 'numeric', month: 'short' }), ''];
                    const isHighest = trendMax > trendMin && amount === trendMax;
                    const isLowest = trendMax > trendMin && amount === trendMin;
                    return <g key={periodStart}>
                      <title>{`${formatTrendPeriod(periodStart, trendGranularity)}: ${money(amount)}`}</title>
                      <rect x={x} y={amount ? y : chartPlot.top + trendPlotHeight - 2} width={trendBarWidth} height={Math.max(barHeight, 2)} rx="3" fill={isHighest ? '#059669' : isLowest ? '#d97706' : '#3786a5'} />
                      <text x={x + trendBarWidth / 2} y={Math.max(y - 8, 16)} textAnchor="middle" className="fill-slate-700" fontSize="10" fontWeight="600">{compactMoney(amount)}</text>
                      <text x={x + trendBarWidth / 2} y={chartHeight - chartPlot.bottom + 22} textAnchor="middle" className="fill-slate-600" fontSize="11">
                        {labels.map((label, labelIndex) => <tspan key={`${periodStart}-${labelIndex}`} x={x + trendBarWidth / 2} dy={labelIndex === 0 ? 0 : 15}>{label}</tspan>)}
                      </text>
                    </g>;
                  })}
                </svg>
              </div>
            </></ChartPair>
            : <ChartPair rows={[]}><p className="px-5 py-10 text-center text-sm text-slate-500">No payment records for this period yet.</p></ChartPair>}
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 p-5">
            <div>
              <h2 className="font-display text-base font-bold text-slate-800">Payment status by category</h2>
              <p className="mt-1 text-xs text-slate-500">Compare amounts collected for each finance category.</p>
            </div>
            <div className="flex flex-wrap gap-2" aria-label="Chart time period">
              {chartPeriods.map(({ key, label }) => <button
                key={key}
                type="button"
                aria-pressed={chartPeriod === key}
                onClick={() => setChartPeriod(key)}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${chartPeriod === key ? 'bg-[#175365] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
              >{label}</button>)}
            </div>
          </div>
          {chartValues.length && chartMax > 0
            ? <ChartPair
              rows={chartValues.map(({ category, value }, index) => ({ label: category, value, color: chartColors[index % chartColors.length] }))}
              formatValue={compactMoney}
            ><div className="overflow-x-auto p-4 sm:p-6">
              <svg
                viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                role="img"
                aria-label={`Bar chart of payments by category for ${chartPeriods.find(({ key }) => key === chartPeriod)?.label}`}
                className="mx-auto block min-w-[640px] max-w-full"
              >
                <title>Payment amounts by category</title>
                <desc>{chartValues.map(({ category, value }) => `${category}: ${money(value)}`).join('. ')}</desc>
                {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
                  const y = chartPlot.top + chartPlotHeight * (1 - fraction);
                  return <g key={fraction}>
                    <line x1={chartPlot.left} x2={chartWidth - chartPlot.right} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray={fraction === 0 ? undefined : '4 5'} />
                    <text x={chartPlot.left - 10} y={y + 4} textAnchor="end" className="fill-slate-500" fontSize="11">{compactMoney(chartMax * fraction)}</text>
                  </g>;
                })}
                {chartValues.map(({ category, value }, index) => {
                  const barHeight = chartPlotHeight * value / chartMax;
                  const x = chartPlot.left + chartStep * index + (chartStep - chartBarWidth) / 2;
                  const y = chartPlot.top + chartPlotHeight - barHeight;
                  const words = category.split(' ');
                  const labelLines = words.length > 2 ? [words.slice(0, 2).join(' '), words.slice(2).join(' ')] : [category];
                  return <g key={category}>
                    <title>{`${category}: ${money(value)}`}</title>
                    <rect x={x} y={y} width={chartBarWidth} height={Math.max(barHeight, 0)} rx="3" fill={chartColors[index % chartColors.length]} />
                    <text x={x + chartBarWidth / 2} y={Math.max(y - 8, 16)} textAnchor="middle" className="fill-slate-700" fontSize="11" fontWeight="600">{compactMoney(value)}</text>
                    <text x={x + chartBarWidth / 2} y={chartHeight - chartPlot.bottom + 22} textAnchor="middle" className="fill-slate-600" fontSize="11">
                      {labelLines.map((line, lineIndex) => <tspan key={line} x={x + chartBarWidth / 2} dy={lineIndex === 0 ? 0 : 15}>{line}</tspan>)}
                    </text>
                  </g>;
                })}
              </svg>
            </div></ChartPair>
            : <ChartPair rows={[]}><p className="px-5 py-10 text-center text-sm text-slate-500">No payment records for this period yet.</p></ChartPair>}
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 p-5">
            <h2 className="font-display text-base font-bold text-slate-800">Payments by category</h2>
            <p className="mt-1 text-xs text-slate-500">{scope === 'all_schools' ? 'The summary includes each finance category across all schools.' : 'The summary includes each finance category for this school.'}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>{['Category', 'Today', 'This week', 'This month', 'Total paid'].map((label) => <th key={label} className="px-5 py-3 font-bold">{label}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {categories.map((category) => <tr key={category.category} className="hover:bg-slate-50/70">
                  <th scope="row" className="px-5 py-4 font-semibold text-slate-800">{category.category}</th>
                  <td className="px-5 py-4 tabular-nums text-slate-700">{money(category.today)}</td>
                  <td className="px-5 py-4 tabular-nums text-slate-700">{money(category.week)}</td>
                  <td className="px-5 py-4 tabular-nums text-slate-700">{money(category.month)}</td>
                  <td className="px-5 py-4 font-bold tabular-nums text-slate-900">{money(category.total)}</td>
                </tr>)}
                {!categories.length && <tr><td colSpan="5" className="px-5 py-8 text-center text-sm text-slate-500">No payment records yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </>}
  </div>;
}