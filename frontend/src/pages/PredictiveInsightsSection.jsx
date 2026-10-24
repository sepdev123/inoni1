import { useCallback, useEffect, useState } from 'react';
import { Activity, Brain, ChevronDown, ChevronUp, RefreshCw, TrendingDown } from 'lucide-react';
import api from '../lib/api';

const financeRoles = ['admin', 'school_director', 'school_admin', 'dos', 'doc', 'accountant'];

export default function PredictiveInsightsSection({ user }) {
  const [attendance, setAttendance] = useState(null);
  const [cashflow, setCashflow] = useState(null);
  const [attempts, setAttempts] = useState([]);
  const [questionsByAttempt, setQuestionsByAttempt] = useState({});
  const [explanations, setExplanations] = useState({});
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState({});
  const [expanded, setExpanded] = useState({});

  const load = useCallback(async (showSpinner = true) => {
    if (showSpinner) {
      setLoading(true);
      setErrors({});
    }
    const requests = [
      ['attendance', api.get('/ai-insights/attendance-risk').then(({ data }) => setAttendance(data))],
      ['math', api.get('/ai-insights/math-attempts').then(({ data }) => setAttempts(data.attempts || []))],
    ];
    if (financeRoles.includes(user?.role)) {
      requests.push(['cashflow', api.get('/ai-insights/cashflow-forecast').then(({ data }) => setCashflow(data))]);
    }
    await Promise.all(requests.map(async ([key, request]) => {
      try { await request; }
      catch (error) { setErrors((current) => ({ ...current, [key]: error.response?.data?.error || 'Unable to load this analysis.' })); }
    }));
    setLoading(false);
  }, [user?.role]);

  useEffect(() => { load(false); }, [load]);

  async function showMistakes(attemptId) {
    setExpanded((current) => ({ ...current, [attemptId]: !current[attemptId] }));
    if (questionsByAttempt[attemptId]) return;
    try {
      const { data } = await api.get(`/ai-insights/math-attempts/${attemptId}/questions`);
      setQuestionsByAttempt((current) => ({ ...current, [attemptId]: data.questions || [] }));
    } catch (error) {
      setErrors((current) => ({ ...current, [`attempt-${attemptId}`]: error.response?.data?.error || 'Unable to load answers.' }));
    }
  }

  async function explain(attemptId, questionId) {
    setExplanations((current) => ({ ...current, [`${attemptId}-${questionId}`]: { loading: true } }));
    try {
      const { data } = await api.post(`/ai-insights/math-attempts/${attemptId}/explain`, { questionId });
      setExplanations((current) => ({ ...current, [`${attemptId}-${questionId}`]: data }));
    } catch (error) {
      setExplanations((current) => ({ ...current, [`${attemptId}-${questionId}`]: { error: error.response?.data?.error || 'Unable to explain this answer.' } }));
    }
  }

  return <section className="space-y-5 rounded-3xl border border-cyan-100 bg-cyan-50/50 p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-800">Advisory only · not a diagnosis</p><h2 className="mt-1 font-display text-xl font-black text-slate-900">Predictive support insights</h2><p className="mt-1 text-xs text-slate-600">Uses this school's attendance and recorded results to surface support needs.</p></div>
      <button type="button" onClick={load} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-cyan-200 bg-white px-3 py-2 text-xs font-bold text-cyan-900 disabled:opacity-50"><RefreshCw size={14} className={loading ? 'animate-spin' : ''} />Refresh</button>
    </div>
    <div className="grid gap-4 xl:grid-cols-2">
      <article className="ai-engine-card ai-engine-card--blue rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-2"><Activity size={17} className="text-cyan-700" /><h3 className="font-bold text-slate-800">Attendance support alerts</h3></div>
        <p className="mt-1 text-[11px] leading-5 text-slate-500">Uses attendance records from the last 30 days. With at least 5 recorded days, 20% absence triggers a check-in and 35% triggers prompt support. This rule is advisory, not a prediction.</p>
        {errors.attendance && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{errors.attendance}</p>}
        {loading ? <p className="mt-4 text-xs text-slate-400">Analyzing attendance...</p> : !errors.attendance && <div className="mt-4 space-y-2">
          {!attendance?.risks?.length ? <p className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">No current attendance support alerts from the available records.</p> : attendance.risks.map((risk) => <div key={risk.student_id} className="rounded-xl border border-amber-100 bg-amber-50 p-3"><div className="flex items-center justify-between gap-2"><p className="text-xs font-bold text-slate-800">{risk.student_name}</p><span className={`rounded-full px-2 py-1 text-[9px] font-bold uppercase ${risk.risk_level === 'high' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'}`}>{risk.risk_level === 'high' ? 'Prompt support' : 'Check in'}</span></div><p className="mt-1 text-[11px] text-slate-600">{risk.absent_days} absent out of {risk.observed_days} recorded days · data coverage {risk.confidence}</p><p className="mt-2 text-[11px] leading-5 text-slate-700">{risk.reason_rw}</p>{risk.actions_rw?.length > 0 && <ul className="mt-1 list-inside list-disc text-[10px] leading-5 text-slate-600">{risk.actions_rw.map((action, index) => <li key={`${risk.student_id}-${index}`}>{action}</li>)}</ul>}<p className="mt-1 text-[10px] text-slate-500">Rule-based attendance guidance is advisory only; confirm context with the student and family.</p></div>)}
          {!!attendance?.alertsSent && <p className="text-[10px] text-emerald-700">Sent {attendance.alertsSent} new in-app support notification(s).</p>}
        </div>}
      </article>
      {financeRoles.includes(user?.role) && <article className="ai-engine-card ai-engine-card--orange rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-2"><TrendingDown size={17} className="text-cyan-700" /><h3 className="font-bold text-slate-800">Three-month cashflow outlook</h3></div>
        <p className="mt-1 text-[11px] leading-5 text-slate-500">Uses a simple average of the last 3 months with recorded transactions. At least 3 recorded months are required; this is not a bank-balance prediction.</p>
        {errors.cashflow && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{errors.cashflow}</p>}
        {loading ? <p className="mt-4 text-xs text-slate-400">Calculating outlook...</p> : cashflow && !errors.cashflow && (!cashflow.available ? <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">{cashflow.reason}</p> : <div className="mt-3 space-y-2">
          <p className="text-[10px] text-slate-500">Local three-month average · {cashflow.months_of_history} months with recorded transactions · {cashflow.confidence} data coverage · RWF</p>
          {cashflow.forecasts.map((month) => <div key={month.month} className={`rounded-lg p-2.5 text-xs ${month.shortfall_risk === 'high' ? 'bg-rose-50 text-rose-800' : month.shortfall_risk === 'medium' ? 'bg-amber-50 text-amber-800' : 'bg-slate-50 text-slate-700'}`}><div className="flex items-center justify-between gap-3"><span className="font-bold">{month.month}</span><span>Income {Number(month.income).toLocaleString()} · expenses {Number(month.expenses).toLocaleString()}</span><b>{month.shortfall_risk} risk</b></div><p className="mt-1 leading-5">{month.reason_rw}</p>{month.actions_rw?.length > 0 && <ul className="mt-1 list-inside list-disc">{month.actions_rw.map((action, index) => <li key={`${month.month}-${index}`}>{action}</li>)}</ul>}</div>)}
          <p className="text-[10px] leading-4 text-slate-500">{cashflow.caveat}</p>
        </div>)}
      </article>}
      <article className="ai-engine-card ai-engine-card--purple rounded-2xl border border-slate-200 bg-white p-4 xl:col-span-2">
        <div className="flex items-center gap-2"><Brain size={17} className="text-cyan-700" /><h3 className="font-bold text-slate-800">Mathematics: review saved answers</h3></div>
        <p className="mt-1 text-[11px] leading-5 text-slate-500">Review recent submitted maths attempts and ask the local AI for an explanation using the student's response and answer key. If working steps were not saved, it will not guess the exact mistaken step. Analysis runs on this server.</p>
        {errors.math && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{errors.math}</p>}
        {loading ? <p className="mt-4 text-xs text-slate-400">Loading recent results...</p> : !attempts.length ? <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">No recent failed mathematics attempts were found.</p> : <div className="mt-3 grid gap-2 md:grid-cols-2">
          {attempts.map((attempt) => <div key={attempt.attemptId} className="rounded-xl border border-slate-100 p-3">
            <div className="flex items-center justify-between gap-3"><div><p className="text-xs font-bold text-slate-800">{attempt.studentName} · {attempt.title}</p><p className="mt-1 text-[10px] text-slate-500">{attempt.subject} · {attempt.scorePercent}% ({attempt.earnedPoints}/{attempt.totalPoints} points) · {attempt.submittedAt ? new Date(attempt.submittedAt).toLocaleDateString() : ''}</p></div><button type="button" onClick={() => showMistakes(attempt.attemptId)} className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-cyan-50 px-2 py-1.5 text-[10px] font-bold text-cyan-800">{expanded[attempt.attemptId] ? <ChevronUp size={13} /> : <ChevronDown size={13} />}Review</button></div>
            {errors[`attempt-${attempt.attemptId}`] && <p role="alert" className="mt-2 text-[10px] text-rose-700">{errors[`attempt-${attempt.attemptId}`]}</p>}
            {expanded[attempt.attemptId] && (questionsByAttempt[attempt.attemptId] || []).map((question) => <div key={question.id} className="mt-3 rounded-lg bg-slate-50 p-3"><p className="text-xs font-semibold text-slate-800">{question.prompt}</p><p className="mt-1 text-[10px] text-rose-700">Student answer: {JSON.stringify(question.actual)}</p><p className="mt-1 text-[10px] text-emerald-700">Answer key: {JSON.stringify(question.expected)}</p><button type="button" onClick={() => explain(attempt.attemptId, question.id)} disabled={explanations[`${attempt.attemptId}-${question.id}`]?.loading} className="mt-2 rounded-lg bg-cyan-700 px-2.5 py-1.5 text-[10px] font-bold text-white disabled:opacity-50">{explanations[`${attempt.attemptId}-${question.id}`]?.loading ? 'Explaining...' : 'Explain this answer'}</button>{explanations[`${attempt.attemptId}-${question.id}`]?.explanation && <p className="mt-2 whitespace-pre-line rounded-lg bg-white p-2 text-[11px] leading-5 text-slate-700">{explanations[`${attempt.attemptId}-${question.id}`].explanation}</p>}{explanations[`${attempt.attemptId}-${question.id}`]?.error && <p role="alert" className="mt-2 text-[10px] text-rose-700">{explanations[`${attempt.attemptId}-${question.id}`].error}</p>}</div>)}
          </div>)}
        </div>}
      </article>
    </div>
  </section>;
}
