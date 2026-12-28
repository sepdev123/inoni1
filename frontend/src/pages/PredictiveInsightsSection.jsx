import { useCallback, useEffect, useState } from 'react';
import { Activity, AlertTriangle, BookOpenCheck, RefreshCw, TrendingUp, Wallet } from 'lucide-react';
import api from '../lib/api';
import GroupedBarChart from '../components/GroupedBarChart';
import MetricCard from '../components/MetricCard';

const financeRoles = ['school_admin', 'school_director', 'dos'];
const attendanceSeries = [{ key: 'students', label: 'Students', color: '#f4b323' }];
const subjectSeries = [
  { key: 'averagePercent', label: 'Average score (%)', color: '#1682e8' },
  { key: 'passRate', label: 'Pass rate (%)', color: '#18b875' },
];
const cashflowSeries = [
  { key: 'income', label: 'Income (RWF)', color: '#18b875' },
  { key: 'expenses', label: 'Expenses (RWF)', color: '#f04452' },
];

const formatPercent = (value) => value === null || value === undefined ? '—' : `${Number(value).toFixed(1)}%`;
const formatMoney = (value) => `RWF ${Number(value || 0).toLocaleString()}`;

export default function PredictiveInsightsSection({ user }) {
  const [attendance, setAttendance] = useState(null);
  const [cashflow, setCashflow] = useState(null);
  const [subjectPerformance, setSubjectPerformance] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState({});

  const load = useCallback(async (showSpinner = true) => {
    if (showSpinner) {
      setLoading(true);
      setErrors({});
    }
    const requests = [
      ['attendance', async () => setAttendance((await api.get('/ai-insights/attendance-risk')).data)],
      ['subjects', async () => setSubjectPerformance((await api.get('/ai-insights/subject-performance')).data)],
    ];
    if (financeRoles.includes(user?.role)) {
      requests.push(['cashflow', async () => setCashflow((await api.get('/ai-insights/cashflow-forecast')).data)]);
    }
    await Promise.all(requests.map(async ([key, request]) => {
      try {
        await request();
      } catch (error) {
        setErrors((current) => ({
          ...current,
          [key]: error.response?.data?.error || 'Unable to load this analysis.',
        }));
      }
    }));
    setLoading(false);
  }, [user?.role]);

  useEffect(() => { void Promise.resolve().then(() => load(false)); }, [load]);

  const risks = attendance?.risks || [];
  const urgentCount = risks.filter((risk) => risk.risk_level === 'high').length;
  const watchCount = risks.length - urgentCount;
  const attendanceChartRows = [
    { label: 'Check in', values: { students: watchCount } },
    { label: 'Prompt support', values: { students: urgentCount } },
  ];
  const subjects = subjectPerformance?.subjects || [];
  const assessedSubjects = subjects.filter((subject) => subject.assessedStudents > 0);
  const totalAssessed = assessedSubjects.reduce((total, subject) => total + subject.assessedStudents, 0);
  const totalPassed = assessedSubjects.reduce((total, subject) => total + subject.passedStudents, 0);
  const overallPassRate = totalAssessed ? totalPassed / totalAssessed * 100 : null;
  const overallAverage = totalAssessed
    ? assessedSubjects.reduce((total, subject) => total + (Number(subject.averagePercent) || 0) * subject.assessedStudents, 0) / totalAssessed
    : null;
  const cashflowRows = (cashflow?.forecasts || []).map((month) => ({
    label: month.month,
    values: { income: Number(month.income) || 0, expenses: Number(month.expenses) || 0 },
  }));

  return <section className="space-y-4 rounded-3xl border border-cyan-100 bg-cyan-50/50 p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-800">School support overview · advisory</p>
      <button type="button" onClick={() => load()} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-cyan-200 bg-white px-3 py-2 text-xs font-bold text-cyan-900 disabled:opacity-50"><RefreshCw size={14} className={loading ? 'animate-spin' : ''} />Refresh</button>
    </div>

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <MetricCard label="Attendance support alerts" value={risks.length} detail={`${urgentCount} need prompt support`} icon={Activity} tone="amber" loading={loading && !attendance} />
      <MetricCard label="Urgent attendance alerts" value={urgentCount} detail={`${watchCount} check-in alerts`} icon={AlertTriangle} tone="rose" loading={loading && !attendance} />
      <MetricCard label="Subjects with recorded marks" value={`${assessedSubjects.length} / ${subjects.length}`} detail={`${totalAssessed} student-subject results`} icon={BookOpenCheck} tone="blue" loading={loading && !subjectPerformance} />
      <MetricCard label="Average subject score" value={formatPercent(overallAverage)} detail={`Pass mark: ${subjectPerformance?.passMarkThreshold ?? '—'}%`} icon={TrendingUp} tone="green" loading={loading && !subjectPerformance} />
    </div>

    <div className="grid gap-4 xl:grid-cols-2">
      <article className="rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="flex items-center gap-2 font-bold text-slate-800"><Activity size={17} className="text-cyan-700" />Attendance support</h3>
        {errors.attendance && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{errors.attendance}</p>}
        {loading && !attendance ? <p className="mt-4 text-xs text-slate-400">Loading attendance...</p> : !errors.attendance && (risks.length
          ? <GroupedBarChart className="mt-3" rows={attendanceChartRows} series={attendanceSeries} emptyText="No current attendance alerts." />
          : <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">No current attendance alerts.</p>)}
        {!loading && risks.length > 0 && <div className="mt-3 max-h-56 space-y-2 overflow-y-auto">
          {[...risks].sort((left, right) => (right.risk_level === 'high') - (left.risk_level === 'high')).map((risk) => <div key={risk.student_id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 px-3 py-2">
            <div><p className="text-xs font-bold text-slate-800">{risk.student_name}</p><p className="text-[10px] text-slate-500">{risk.absent_days} absent / {risk.observed_days} recorded</p></div>
            <span className={`shrink-0 rounded-full px-2 py-1 text-[9px] font-bold ${risk.risk_level === 'high' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'}`}>{risk.risk_level === 'high' ? 'Prompt support' : 'Check in'}</span>
          </div>)}
        </div>}
      </article>

      <article className="rounded-2xl border border-slate-200 bg-white p-4 xl:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-bold text-slate-800"><BookOpenCheck size={17} className="text-cyan-700" />Results across all subjects</h3>
          {subjectPerformance && <p className="text-[10px] text-slate-500">School pass mark: {subjectPerformance.passMarkThreshold}% · pass rate: {formatPercent(overallPassRate)}</p>}
        </div>
        {errors.subjects && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{errors.subjects}</p>}
        {loading && !subjectPerformance ? <p className="mt-4 text-xs text-slate-400">Loading subject results...</p> : !errors.subjects && <>
          {assessedSubjects.length > 0
            ? <GroupedBarChart className="mt-3" rows={assessedSubjects.map((subject) => ({ label: subject.subject, values: { averagePercent: subject.averagePercent, passRate: subject.passRate } }))} series={subjectSeries} maxValue={100} emptyText="No subject marks are available." />
            : <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">No student marks have been recorded yet.</p>}
          {subjects.length > 0 && <div className="mt-4 overflow-x-auto rounded-xl border border-slate-100">
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500"><tr><th className="px-3 py-2">Subject</th><th className="px-3 py-2">Average</th><th className="px-3 py-2">Pass rate</th><th className="px-3 py-2">Passed</th><th className="px-3 py-2">Needs support</th><th className="px-3 py-2">Students assessed</th></tr></thead>
              <tbody>{subjects.map((subject) => <tr key={subject.subjectId} className="border-t border-slate-100">
                <td className="px-3 py-2 font-semibold text-slate-800">{subject.subject}</td>
                <td className="px-3 py-2">{formatPercent(subject.averagePercent)}</td>
                <td className="px-3 py-2">{formatPercent(subject.passRate)}</td>
                <td className="px-3 py-2 text-emerald-700">{subject.passedStudents}</td>
                <td className="px-3 py-2 text-amber-700">{subject.needsSupportStudents}</td>
                <td className="px-3 py-2">{subject.assessedStudents}</td>
              </tr>)}</tbody>
            </table>
          </div>}
        </>}
      </article>

      {financeRoles.includes(user?.role) && <article className="rounded-2xl border border-slate-200 bg-white p-4 xl:col-span-2">
        <h3 className="flex items-center gap-2 font-bold text-slate-800"><Wallet size={17} className="text-cyan-700" />Three-month cashflow outlook</h3>
        {errors.cashflow && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{errors.cashflow}</p>}
        {loading && !cashflow ? <p className="mt-4 text-xs text-slate-400">Loading cashflow...</p> : !errors.cashflow && (!cashflow?.available
          ? <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">{cashflow?.reason || 'No cashflow forecast is available.'}</p>
          : <>
            <p className="mt-1 text-[10px] text-slate-500">Based on {cashflow.months_of_history} months with recorded transactions.</p>
            <GroupedBarChart className="mt-3" rows={cashflowRows} series={cashflowSeries} emptyText="No forecast periods are available." />
            <div className="mt-3 grid gap-2 sm:grid-cols-3">{cashflow.forecasts.map((month) => <div key={month.month} className="rounded-xl border border-slate-100 p-3 text-[11px]">
              <p className="font-bold text-slate-800">{month.month}</p>
              <p className="mt-1 text-emerald-700">Income: {formatMoney(month.income)}</p>
              <p className="text-rose-700">Expenses: {formatMoney(month.expenses)}</p>
            </div>)}</div>
          </>)}
      </article>}
    </div>
  </section>;
}
