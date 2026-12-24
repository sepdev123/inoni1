import { useEffect, useState } from 'react';
import {
  Bus, CalendarDays, CircleDollarSign, GraduationCap, MapPin, Navigation,
  ShieldCheck, Users,
} from 'lucide-react';
import GroupedBarChart from '../components/GroupedBarChart';
import OverviewMetricCard from '../components/OverviewMetricCard';
import api from '../lib/api';

const feeSeries = [
  { key: 'paid', label: 'Paid', color: '#1682e8' },
  { key: 'unpaid', label: 'Unpaid', color: '#f4b323' },
  { key: 'expected', label: 'Expected', color: '#18b875' },
];
const feeSummarySeries = feeSeries.slice(0, 2);
const markSeries = [
  { key: 'mark', label: 'Mark (%)', color: '#1682e8' },
  { key: 'remaining', label: 'Remaining (%)', color: '#91a0b6' },
];
const assessmentSeries = [
  { key: 'CAT1', label: 'CAT 1', color: '#1682e8' },
  { key: 'CAT2', label: 'CAT 2', color: '#f4b323' },
  { key: 'Exam', label: 'Exam', color: '#18b875' },
];
const attendanceColors = { present: '#1682e8', absent: '#f04452', late: '#f4b323', excused: '#18b875' };

export default function ParentDashboardPage({ onNavigate }) {
  const [children, setChildren] = useState([]);
  const [messages, setMessages] = useState([]);
  const [transportChildren, setTransportChildren] = useState([]);
  const [chartData, setChartData] = useState(null);
  const [chartsLoading, setChartsLoading] = useState(true);
  const [error, setError] = useState('');
  const [chartsError, setChartsError] = useState('');
  const [transportError, setTransportError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([api.get('/parent/summary'), api.get('/school-messages')]).then(([summary, communication]) => {
      if (!active) return;
      setChildren(summary.data.children || []);
      setMessages(communication.data.messages || []);
    }).catch((requestError) => {
      if (active) setError(requestError.response?.data?.error || 'Unable to load parent dashboard.');
    });
    const loadChartData = async () => {
      try {
        const [learningResponse, feesResponse, paymentsResponse] = await Promise.all([
          api.get('/parent/learning-summary'),
          api.get('/finance/fee-settings'),
          api.get('/finance/payments'),
        ]);
        if (active) {
          setChartData({
            learning: learningResponse.data,
            feeSettings: feesResponse.data.settings || [],
            payments: paymentsResponse.data.payments || [],
          });
          setChartsError('');
        }
      } catch (requestError) {
        if (active) setChartsError(requestError.response?.data?.error || 'Unable to load dashboard charts.');
      } finally {
        if (active) setChartsLoading(false);
      }
    };
    void loadChartData();
    const loadTransport = () => api.get('/transport/overview').then(({ data }) => {
      if (active) {
        setTransportChildren(data.students || []);
        setTransportError('');
      }
    }).catch((requestError) => {
      if (active) setTransportError(requestError.response?.data?.error || 'Unable to load transport information.');
    });
    void loadTransport();
    const timer = window.setInterval(() => { void loadTransport(); }, 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  const paid = children.reduce((sum, child) => sum + Number(child.feesPaid || 0), 0);
  const absences = children.reduce((sum, child) => sum + Number(child.absences || 0), 0);
  const latestMeeting = messages.find((message) => message.messageType === 'meeting');
  const onRoadCount = transportChildren.filter((child) => child.tripStatus === 'on_road').length;

  return <div className="family-dashboard-page space-y-6 p-5 sm:p-8">
    <section className="rounded-3xl bg-gradient-to-br from-[#17333d] to-[#167a87] p-6 text-white shadow-xl sm:p-8">
      <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-teal-200">Parent portal</p>
      <h1 className="mt-3 font-display text-2xl font-bold sm:text-3xl">Your family dashboard</h1>
      <p className="mt-3 text-sm text-slate-200">Follow your children&apos;s school progress, attendance, transport and payments.</p>
    </section>
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
    <div className="grid gap-4 sm:grid-cols-3">
      <Metric icon={<Users size={18} />} label="Children" value={children.length} />
      <Metric icon={<CircleDollarSign size={18} />} label="Paid fees" value={paid.toLocaleString()} />
      <Metric icon={<CalendarDays size={18} />} label="Absences" value={absences} />
    </div>
    <ParentOverviewCharts
      students={children}
      chartData={chartData}
      loading={chartsLoading}
      error={chartsError}
    />
    <section className="family-dashboard-card family-dashboard-card--orange rounded-2xl border border-amber-200 p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-[10px] font-bold uppercase tracking-wide text-amber-700">Latest meeting</p><h2 className="mt-1 font-display text-lg font-bold text-slate-800">{latestMeeting?.title || 'No meeting yet'}</h2></div>
        <button type="button" onClick={() => onNavigate('notices')} className="text-xs font-bold text-amber-800">Open communications</button>
      </div>
      {latestMeeting && <p className="mt-3 text-sm text-slate-600">{latestMeeting.presentAt ? 'You attended this meeting.' : latestMeeting.viewedAt ? 'You viewed this meeting invitation but have not marked attendance.' : 'You have not viewed this meeting invitation yet.'}</p>}
    </section>

    <section className="family-dashboard-card family-dashboard-card--blue overflow-hidden rounded-3xl border border-cyan-100 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-[#effbfc] to-white p-5 sm:p-6">
        <div className="flex items-center gap-3"><div className="grid h-11 w-11 place-items-center rounded-xl bg-cyan-100 text-cyan-800"><Bus size={21} /></div><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-700">School transport</p><h2 className="mt-1 font-display text-lg font-bold text-slate-800">Today&apos;s journey</h2></div></div>
        <div className="flex items-center gap-3"><span className="rounded-full bg-amber-100 px-3 py-1.5 text-[10px] font-bold text-amber-900">{onRoadCount} on road</span><button type="button" onClick={() => onNavigate('transport')} className="rounded-xl bg-[#147c8f] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#106c7d]">Morning add &amp; tracking</button></div>
      </div>
      {transportError && <p role="alert" className="px-5 pt-4 text-xs text-rose-700">{transportError}</p>}
      <div className="divide-y divide-slate-100">
        {transportChildren.map((child) => <article key={child.id} className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center sm:px-6">
          <div><p className="font-bold text-slate-800">{child.fullName}</p><p className="mt-1 text-[11px] text-slate-500">{child.className} · {child.busNumber ? `${child.busNumber}${child.driverName ? ` · Driver ${child.driverName}` : ''}` : 'No bus selected today'}</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <TransportStatus status={child.tripStatus === 'on_road' || child.tripStatus === 'gethome' ? child.tripStatus : child.morningStatus} />
            {child.tripStatus === 'on_road' && child.latitude != null && child.longitude != null && <a className="inline-flex items-center gap-1 rounded-lg border border-cyan-200 px-3 py-2 text-[10px] font-bold text-cyan-800" href={`https://www.openstreetmap.org/?mlat=${child.latitude}&mlon=${child.longitude}#map=16/${child.latitude}/${child.longitude}`} target="_blank" rel="noreferrer"><MapPin size={13} />View bus</a>}
            {child.tripStatus === 'on_road' && <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800"><Navigation size={13} /> On road</span>}
            {child.tripStatus === 'gethome' && <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800"><ShieldCheck size={13} /> Safely home</span>}
          </div>
        </article>)}
        {!transportChildren.length && <p className="p-5 text-sm text-slate-500">Transport information will appear here when your children are linked to this school.</p>}
      </div>
    </section>

    <section className="family-dashboard-card family-dashboard-card--purple rounded-2xl border border-slate-200 p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-display text-lg font-bold">Linked students</h2><button type="button" onClick={() => onNavigate('notices')} className="text-xs font-bold text-cyan-700">School notifications</button></div>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {children.map((child, index) => <article key={child.id} className={`family-dashboard-child-card family-dashboard-child-card--${['blue', 'orange', 'purple'][index % 3]} rounded-xl border p-4`}>
          <p className="font-bold text-slate-800">{child.fullName}</p>
          <p className="mt-1 text-xs text-slate-500">{child.admissionNumber} · {child.className}</p>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs"><span className="rounded-lg bg-emerald-50 p-2 text-emerald-700">Paid: {child.feesPaid || 0}</span><span className="rounded-lg bg-amber-50 p-2 text-amber-700">Absences: {child.absences || 0}</span></div>
        </article>)}
        {!children.length && <p className="text-sm text-slate-500">No linked student was found.</p>}
      </div>
    </section>
  </div>;
}

function ParentOverviewCharts({ students, chartData, loading, error }) {
  const childNames = new Map(students.map((child) => [String(child.id), child.fullName]));
  const feeSettings = new Map((chartData?.feeSettings || []).map((setting) => [setting.className, setting]));
  let expectedFees = 0;
  let paidFees = 0;
  let unpaidFees = 0;
  students.forEach((child) => {
    const setting = feeSettings.get(child.className);
    if (!setting) return;
    const expected = Number(setting.amount || 0);
    const paid = (chartData?.payments || [])
      .filter((payment) => String(payment.studentId) === String(child.id)
        && isInAcademicYear(payment.paidAt, setting.academicYear))
      .reduce((total, payment) => total + Number(payment.amount || 0), 0);
    expectedFees += expected;
    paidFees += paid;
    unpaidFees += Math.max(expected - paid, 0);
  });
  const hasFeeSettings = (chartData?.feeSettings || []).length > 0;
  const feeChartData = [{
    label: 'School fees',
    values: { paid: paidFees, unpaid: unpaidFees, expected: expectedFees },
  }];

  const attendanceTotals = new Map();
  (chartData?.learning?.attendance || []).forEach((record) => {
    const status = String(record.status || 'other').toLowerCase();
    attendanceTotals.set(status, (attendanceTotals.get(status) || 0) + Number(record.total || 0));
  });
  const attendanceChartData = [...attendanceTotals.entries()];
  const knownAttendanceStatuses = ['present', 'absent', 'late', 'excused'];
  const attendanceSeries = [...knownAttendanceStatuses.filter((status) => attendanceTotals.has(status)),
    ...[...attendanceTotals.keys()].filter((status) => !knownAttendanceStatuses.includes(status))]
    .map((status, index) => ({
      key: status,
      label: status.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
      color: attendanceColors[status] || ['#8b4ef7', '#20a8d7', '#91a0b6'][index % 3],
    }));
  const attendanceRows = attendanceChartData.length ? [{
    label: 'All records',
    values: Object.fromEntries(attendanceChartData),
  }] : [];

  const testChartData = (chartData?.learning?.tests || [])
    .filter((test) => test.status !== 'in_progress' && test.score !== null && test.score !== undefined && Number(test.maxScore) > 0)
    .slice(0, 12)
    .map((test) => ({
      name: `${childNames.get(String(test.studentId)) || 'Student'} · ${test.title}`,
      subject: test.subject,
      percentage: Math.round(Number(test.score) / Number(test.maxScore) * 100),
      score: Number(test.score),
      maxScore: Number(test.maxScore),
    }));
  const testChartRows = testChartData.map((test) => ({
    label: test.name,
    values: { mark: test.percentage, remaining: Math.max(100 - test.percentage, 0) },
  }));

  const assessmentGroups = new Map();
  (chartData?.learning?.academicAssessments || []).forEach((assessment) => {
    const key = `${assessment.studentId}:${assessment.subjectId}:${assessment.term}:${assessment.academicYear}`;
    const group = assessmentGroups.get(key) || {
      name: `${childNames.get(String(assessment.studentId)) || 'Student'} · ${assessment.subject} · ${String(assessment.term || '').replace('TERM_', 'T')} · ${assessment.academicYear}`,
      marks: { CAT1: [], CAT2: [], EXAM: [] },
    };
    if (group.marks[assessment.assessmentType]) group.marks[assessment.assessmentType].push(assessment);
    assessmentGroups.set(key, group);
  });
  const assessmentChartData = [...assessmentGroups.values()].map(({ name, marks }) => ({
    name,
    CAT1: calculateWeightedMark(marks.CAT1),
    CAT2: calculateWeightedMark(marks.CAT2),
    Exam: calculateWeightedMark(marks.EXAM),
  })).filter((subject) => subject.CAT1 !== null || subject.CAT2 !== null || subject.Exam !== null);
  const assessmentRows = assessmentChartData.map(({ name, ...values }) => ({ label: name, values }));

  return <section className="space-y-4" aria-label="Family overview charts">
    <div>
      <h2 className="font-display text-lg font-bold text-slate-800">Family overview charts</h2>
      <p className="mt-1 text-xs text-slate-500">Fees, attendance and marks for your linked students.</p>
    </div>
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
    {loading ? <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">Loading overview charts…</p> : <>
      <div className="grid gap-4">
        <ParentChartPanel title="Paid, unpaid and expected fees" description="Compares payments made during each class fee setting’s academic year with the configured expected fee. Unpaid is estimated per child." icon={CircleDollarSign}>
          <GroupedBarChart
            rows={hasFeeSettings ? feeChartData : []}
            series={feeSeries}
            summarySeries={feeSummarySeries}
            maxValue={Math.max(paidFees, unpaidFees, expectedFees)}
            emptyText="Expected and unpaid fees will appear after the school sets class fees."
            className="mt-3"
          />
        </ParentChartPanel>
        <ParentChartPanel title="Attendance" description="Recorded attendance counts across all linked students." icon={CalendarDays}>
          <GroupedBarChart
            rows={attendanceRows}
            series={attendanceSeries}
            maxValue={Math.max(1, ...attendanceChartData.map(([, total]) => total))}
            emptyText="No attendance records are available yet."
            className="mt-3"
          />
        </ParentChartPanel>
        <ParentChartPanel title="Online test marks" description="Most recent completed online test results, shown as a percentage." icon={GraduationCap}>
          <GroupedBarChart
            rows={testChartRows}
            series={markSeries}
            maxValue={100}
            emptyText="Online test marks will appear after your children complete tests."
            className="mt-3"
          />
        </ParentChartPanel>
        <ParentChartPanel title="CAT and exam marks" description="Approved report-card assessment averages across available academic years, shown separately from online test marks." icon={GraduationCap}>
          <GroupedBarChart
            rows={assessmentRows}
            series={assessmentSeries}
            maxValue={100}
            emptyText="CAT and exam marks will appear after the school approves term results."
            className="mt-3"
          />
        </ParentChartPanel>
      </div>
    </>}
  </section>;
}

function ParentChartPanel({ title, description, icon: Icon, children }) {
  return <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4">
    <div className="flex items-center gap-2.5">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-700"><Icon size={16} /></span>
      <div className="min-w-0"><h3 className="font-display text-xs font-extrabold text-[#17345e]">{title}</h3></div>
    </div>
    <p className="mt-2 text-[10px] leading-4 text-slate-500">{description}</p>
    {children}
  </section>;
}

function isInAcademicYear(value, academicYear) {
  const [startYear, endYear] = String(academicYear || '').split('/').map(Number);
  const paidAt = new Date(value);
  if (!Number.isInteger(startYear) || !Number.isInteger(endYear) || Number.isNaN(paidAt.getTime())) return false;
  const start = new Date(startYear, 6, 1);
  const end = new Date(endYear, 6, 1);
  return paidAt >= start && paidAt < end;
}

function calculateWeightedMark(marks) {
  if (!marks.length) return null;
  const totalWeight = marks.reduce((total, mark) => total + Number(mark.weightPercentage), 0);
  if (totalWeight <= 0) return null;
  const weightedPercentage = marks.reduce((total, mark) => (
    total + (Number(mark.marksObtained) / Number(mark.maxMarks)) * Number(mark.weightPercentage)
  ), 0);
  return Math.round(weightedPercentage / totalWeight * 100) / 100;
}

function Metric({ icon, label, value }) {
  const tone = label === 'Paid fees' ? 'orange' : label === 'Absences' ? 'purple' : 'blue';
  const Icon = () => icon;
  return <OverviewMetricCard label={label} value={value} icon={Icon} tone={tone === 'purple' ? 'violet' : tone === 'orange' ? 'amber' : 'blue'} />;
}

function TransportStatus({ status }) {
  const values = {
    on_bus: ['On bus today', 'bg-emerald-50 text-emerald-800'],
    not_using: ['Not using', 'bg-slate-100 text-slate-600'],
    not_reported: ['Not reported', 'bg-slate-100 text-slate-600'],
    waiting: ['Waiting', 'bg-slate-100 text-slate-600'],
    on_road: ['On road', 'bg-amber-100 text-amber-900'],
    gethome: ['Get home', 'bg-emerald-100 text-emerald-900'],
  };
  const [label, color] = values[status] || values.not_reported;
  return <span className={`rounded-full px-3 py-1.5 text-[10px] font-bold ${color}`}>{label}</span>;
}
