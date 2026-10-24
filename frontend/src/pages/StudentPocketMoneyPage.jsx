import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowDownLeft, ArrowLeft, ArrowUpRight, BarChart3,
  CalendarDays, Check, CircleDollarSign, Clock3, ShieldCheck, Users, Wallet, X,
} from 'lucide-react';
import api from '../lib/api';

const cash = (value) => `${Number(value || 0).toLocaleString()} RWF`;
const staffRoles = ['admin', 'super_admin', 'school_director', 'school_admin', 'accountant'];
const dateValue = (date) => date.toISOString().slice(0, 10);
const recentWeek = () => {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - 6);
  return { from: dateValue(start), to: dateValue(end) };
};

export default function StudentPocketMoneyPage({ user, activePage, onNavigate }) {
  const [overview, setOverview] = useState({ summary: {}, students: [], daily: [], schools: [], withdrawals: [] });
  const [settings, setSettings] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [dateRange, setDateRange] = useState(recentWeek);
  const [search, setSearch] = useState('');
  const [reportType, setReportType] = useState('all');
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [admissionNumber, setAdmissionNumber] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [withdrawalStep, setWithdrawalStep] = useState('lookup');
  const [settingsStudentId, setSettingsStudentId] = useState('');
  const [settingDraft, setSettingDraft] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const isStaff = staffRoles.includes(user.role);
  const isParent = user.role === 'parent';
  const isStudent = user.role === 'student';

  const loadOverview = async () => {
    const { data } = await api.get('/pocket-money/overview');
    setOverview(data);
  };

  const loadSettings = async () => {
    const { data } = await api.get('/pocket-money/settings');
    setSettings(data.students || []);
    if (data.students?.length && !settingsStudentId) setSettingsStudentId(String(data.students[0].id));
  };

  useEffect(() => {
    let active = true;
    api.get('/pocket-money/overview').then(({ data }) => {
      if (active) setOverview(data);
    }).catch((requestError) => {
      if (active) setError(requestError.response?.data?.error || 'Unable to load the student pocket money dashboard.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [user.id, activePage]);

  useEffect(() => {
    if (activePage !== 'pocket-money-reports'
      || !dateRange.from || !dateRange.to || dateRange.from > dateRange.to) return undefined;
    let active = true;
    api.get('/pocket-money/transactions', {
      params: { from: dateRange.from, to: dateRange.to, limit: 100 },
    }).then(({ data }) => {
      if (active) setTransactions(data.transactions || []);
    }).catch((requestError) => {
      if (active) setError(requestError.response?.data?.error || 'Unable to load pocket money transactions.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [activePage, dateRange.from, dateRange.to]);

  useEffect(() => {
    if (activePage !== 'pocket-money-settings') return;
    let active = true;
    api.get('/pocket-money/settings').then(({ data }) => {
      if (!active) return;
      setSettings(data.students || []);
      if (data.students?.length) setSettingsStudentId(String(data.students[0].id));
    }).catch((requestError) => {
      if (active) setError(requestError.response?.data?.error || 'Unable to load parent settings.');
    });
    return () => { active = false; };
  }, [activePage]);

  const pickedSetting = settings.find((setting) => String(setting.id) === settingsStudentId);
  const reportRangeError = dateRange.from && dateRange.to && dateRange.from > dateRange.to
    ? 'The start date must be on or before the end date.'
    : '';
  const visibleTransactions = useMemo(() => transactions.filter((transaction) => {
    const matchesType = reportType === 'all' || transaction.type === reportType;
    const query = search.trim().toLowerCase();
    const matchesSearch = !query || `${transaction.studentName} ${transaction.admissionNumber} ${transaction.reference || ''}`.toLowerCase().includes(query);
    return matchesType && matchesSearch;
  }), [transactions, reportType, search]);

  const doWithdrawalLookup = async (event) => {
    event.preventDefault();
    if (!admissionNumber.trim()) {
      setError('Enter the student admission number.');
      return;
    }
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const { data } = await api.get(`/pocket-money/students/${encodeURIComponent(admissionNumber.trim())}/wallet`);
      setSelectedStudent(data.student);
      setAmount('');
      setReason('');
      setWithdrawalStep('amount');
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'No student with that admission number was found in this school.');
    } finally {
      setLoading(false);
    }
  };

  const proceedToWithdrawalConfirm = (event) => {
    event.preventDefault();
    const amountNumber = Number(amount);
    if (!Number.isSafeInteger(amountNumber) || amountNumber < 1) {
      setError('Enter a positive whole amount in RWF.');
      return;
    }
    if (amountNumber > Number(selectedStudent?.balance || 0)) {
      setError(`The student has only ${cash(selectedStudent?.balance)} remaining.`);
      return;
    }
    const limit = selectedStudent?.monthlyWithdrawalLimit;
    if (limit != null && Number(selectedStudent.spentMonth || 0) + amountNumber > Number(limit) && !reason.trim()) {
      setError('A reason is required when the withdrawal exceeds the parent-set monthly limit.');
      return;
    }
    setError('');
    setWithdrawalStep('confirm');
  };

  const confirmWithdrawal = async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.post('/pocket-money/withdrawals', {
        admissionNumber: selectedStudent.admissionNumber,
        amount: Number(amount),
        reason: reason.trim(),
      });
      setMessage(data.message);
      setWithdrawalStep(data.status === 'pending_parent_approval' ? 'approval-pending' : 'completed');
      await loadOverview();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'The withdrawal could not be recorded.');
    } finally {
      setLoading(false);
    }
  };

  const completeApprovedWithdrawal = async (withdrawalId) => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.post(`/pocket-money/withdrawals/${withdrawalId}/complete`);
      setMessage(data.message);
      await loadOverview();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'The approved withdrawal could not be confirmed.');
    } finally {
      setLoading(false);
    }
  };

  const decideWithdrawal = async (withdrawalId, decision) => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.post(`/pocket-money/withdrawals/${withdrawalId}/${decision}`);
      setMessage(data.message);
      await loadOverview();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'The withdrawal decision could not be saved.');
    } finally {
      setLoading(false);
    }
  };

  const saveParentSettings = async (event) => {
    event.preventDefault();
    if (!pickedSetting || !settingDraft) return;
    setLoading(true);
    setError('');
    try {
      const { data } = await api.put(`/pocket-money/settings/${pickedSetting.id}`, settingDraft);
      setMessage(data.message);
      await loadSettings();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'The student pocket money settings could not be saved.');
    } finally {
      setLoading(false);
    }
  };

  const summary = overview.summary || {};
  const title = activePage === 'pocket-money-withdraw'
    ? 'Student Withdraw'
    : activePage === 'pocket-money-reports'
      ? 'Pocket Money Reports'
      : activePage === 'pocket-money-settings'
        ? 'Parent Settings'
        : 'Student Pocket Money';

  return <div className="mx-auto w-full max-w-7xl space-y-6 p-5 sm:p-8">
    <section className="rounded-3xl bg-gradient-to-br from-[#17333d] via-[#145d6e] to-[#188995] p-6 text-white shadow-xl sm:p-8">
      <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-teal-200">{isParent ? 'Parent portal' : isStudent ? 'Student portal' : 'School finance'}</p>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
        <div><h1 className="font-display text-2xl font-bold sm:text-3xl">{title}</h1><p className="mt-2 max-w-2xl text-sm text-slate-200">A clear, secure record of money sent to students, cash withdrawals, approvals and remaining balances.</p></div>
        {isParent && <button type="button" onClick={() => onNavigate('parent-payment')} className="rounded-xl bg-white px-4 py-3 text-xs font-bold text-cyan-900 shadow-sm">Add pocket money</button>}
      </div>
    </section>

    {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><AlertTriangle size={17} className="mt-0.5 shrink-0" />{error}</div>}
    {message && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{message}</div>}
    {loading && <p className="text-xs font-semibold text-slate-500">Updating wallet information…</p>}

    {activePage === 'pocket-money-withdraw' && isStaff
      ? <WithdrawWorkspace
        withdrawals={overview.withdrawals}
        admissionNumber={admissionNumber}
        setAdmissionNumber={setAdmissionNumber}
        selectedStudent={selectedStudent}
        amount={amount}
        setAmount={setAmount}
        reason={reason}
        setReason={setReason}
        step={withdrawalStep}
        setStep={setWithdrawalStep}
        loading={loading}
        onLookup={doWithdrawalLookup}
        onNext={proceedToWithdrawalConfirm}
        onConfirm={confirmWithdrawal}
        onComplete={completeApprovedWithdrawal}
      />
      : activePage === 'pocket-money-settings' && isParent
        ? <ParentSettings
          settings={settings}
          studentId={settingsStudentId}
          onStudentChange={(id) => { setSettingsStudentId(id); setSettingDraft(null); }}
          student={pickedSetting}
          draft={settingDraft || (pickedSetting ? {
            independenceMode: pickedSetting.independenceMode,
            showBalance: pickedSetting.showBalance,
            showMonthlySpent: pickedSetting.showMonthlySpent,
            showTotalReceived: pickedSetting.showTotalReceived,
            monthlyWithdrawalLimit: pickedSetting.monthlyWithdrawalLimit ?? '',
          } : null)}
          onDraftChange={setSettingDraft}
          onSubmit={saveParentSettings}
          loading={loading}
        />
        : activePage === 'pocket-money-reports'
          ? <Reports
            transactions={visibleTransactions}
            dateRange={dateRange}
            setDateRange={setDateRange}
            search={search}
            setSearch={setSearch}
            reportType={reportType}
            setReportType={setReportType}
            loading={loading}
            rangeError={reportRangeError}
          />
          : <Dashboard
            user={user}
            summary={summary}
            students={overview.students || []}
            daily={overview.daily || []}
            schools={overview.schools || []}
            withdrawals={overview.withdrawals || []}
            onNavigate={onNavigate}
            onApprove={(id) => decideWithdrawal(id, 'approve')}
            onReject={(id) => decideWithdrawal(id, 'reject')}
            onComplete={completeApprovedWithdrawal}
            loading={loading}
          />}
  </div>;
}

function Dashboard({ user, summary, students, daily, schools, withdrawals, onNavigate, onApprove, onReject, onComplete, loading }) {
  const [selectedClassKey, setSelectedClassKey] = useState('');
  const isStaff = staffRoles.includes(user.role);
  const isParent = user.role === 'parent';
  const isStudent = user.role === 'student';
  const classSummaries = useMemo(() => {
    const groups = new Map();
    students.forEach((student) => {
      const className = student.className || 'Unassigned';
      const key = `${student.schoolId}:${className}`;
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          className,
          schoolId: student.schoolId,
          schoolName: student.schoolName,
          students: [],
          totalReceived: 0,
          totalUsed: 0,
          balance: 0,
        });
      }
      const group = groups.get(key);
      group.students.push(student);
      group.totalReceived += Number(student.totalReceived || 0);
      group.totalUsed += Number(student.totalUsed || 0);
      group.balance += Number(student.balance || 0);
    });
    return [...groups.values()].sort((first, second) =>
      `${first.schoolName || ''}${first.className}`.localeCompare(`${second.schoolName || ''}${second.className}`));
  }, [students]);
  const selectedClass = classSummaries.find((item) => item.key === selectedClassKey);
  const cards = [
    { label: 'Total received', amount: summary.totalReceived, icon: <ArrowDownLeft size={18} />, tone: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
    { label: 'Used this week', amount: summary.spentWeek, icon: <ArrowUpRight size={18} />, tone: 'border-amber-200 bg-amber-50 text-amber-800' },
    { label: 'Used this month', amount: summary.spentMonth, icon: <CalendarDays size={18} />, tone: 'border-orange-200 bg-orange-50 text-orange-800' },
    { label: 'Remaining balance', amount: summary.balance, icon: <Wallet size={18} />, tone: 'border-cyan-200 bg-cyan-50 text-cyan-900' },
  ];
  if (selectedClass) return <ClassDetails
    item={selectedClass}
    onBack={() => setSelectedClassKey('')}
  />;

  return <div className="space-y-6">
    {!isStudent && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{cards.map((card) => <Metric key={card.label} {...card} />)}</div>}
    {isStudent && <div className="grid gap-3 sm:grid-cols-3">
      <Metric label="Total received" amount={students[0]?.totalReceived} icon={<ArrowDownLeft size={18} />} tone="border-emerald-200 bg-emerald-50 text-emerald-800" />
      <Metric label="Used this month" amount={students[0]?.spentMonth} icon={<ArrowUpRight size={18} />} tone="border-amber-200 bg-amber-50 text-amber-800" />
      <Metric label="Remaining balance" amount={students[0]?.balance} icon={<Wallet size={18} />} tone="border-cyan-200 bg-cyan-50 text-cyan-900" />
    </div>}
    {isStaff && <section className="grid gap-4 xl:grid-cols-[1.4fr_0.6fr]">
      <div className="rounded-2xl border border-cyan-100 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-5 flex items-center gap-2"><BarChart3 size={20} className="text-cyan-700" /><h2 className="font-display text-lg font-bold text-[#17333d]">Class pocket money</h2></div>
        <div className="space-y-5">
          {classSummaries.map((item) => {
            const received = Number(item.totalReceived || 0);
            const usedPercent = received > 0 ? Math.min(Number(item.totalUsed || 0) / received * 100, 100) : 0;
            const remainingPercent = received > 0 ? Math.min(Number(item.balance || 0) / received * 100, 100 - usedPercent) : 0;
            return <div key={item.key}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs font-semibold text-slate-600">
                <button type="button" onClick={() => setSelectedClassKey(item.key)} className="font-bold text-cyan-800 hover:text-cyan-950">{item.className}</button>
                <span>Received {cash(item.totalReceived)} <span className="mx-1 text-slate-300">/</span> Used {cash(item.totalUsed)}</span>
              </div>
              <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100" aria-label={`${item.className}: ${cash(item.totalReceived)} received, ${cash(item.totalUsed)} used, ${cash(item.balance)} remaining`}>
                <div className="h-full bg-rose-500 transition-all" style={{ width: `${usedPercent}%` }} />
                <div className="h-full bg-emerald-500 transition-all" style={{ width: `${remainingPercent}%` }} />
              </div>
              <p className="mt-1.5 text-[10px] text-slate-500">Remaining {cash(item.balance)} · {item.students.length} {item.students.length === 1 ? 'student' : 'students'}</p>
            </div>;
          })}
          {!classSummaries.length && <p className="text-sm text-slate-400">No active classes found.</p>}
        </div>
        <div className="mt-5 flex flex-wrap gap-4 border-t border-slate-100 pt-4 text-[10px] font-semibold text-slate-500">
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Used</span>
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Remaining</span>
        </div>
      </div>
      <div className="rounded-2xl border border-cyan-100 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-5 flex items-center gap-2"><Users size={20} className="text-cyan-700" /><h2 className="font-display text-lg font-bold text-[#17333d]">By class</h2></div>
        <div className="max-h-80 space-y-2 overflow-auto">
          {classSummaries.map((item) => <button key={item.key} type="button" onClick={() => setSelectedClassKey(item.key)} className="flex w-full items-center justify-between gap-3 rounded-xl border border-cyan-100 bg-cyan-50/50 px-4 py-3.5 text-left transition hover:border-cyan-300 hover:bg-cyan-50">
            <span className="min-w-0"><strong className="block truncate text-sm text-slate-800">{item.className}</strong>{schools.length > 1 && <span className="mt-1 block truncate text-[10px] text-slate-500">{item.schoolName}</span>}</span>
            <span className="shrink-0 text-xs font-bold text-cyan-800">View</span>
          </button>)}
          {!classSummaries.length && <p className="text-sm text-slate-400">No classes to show yet.</p>}
        </div>
      </div>
    </section>}
    <div className="grid gap-5 xl:grid-cols-2">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center justify-between gap-3"><div><h2 className="font-display text-lg font-bold text-slate-800">Money sent and used</h2><p className="mt-1 text-xs text-slate-500">Daily transactions for the last seven days</p></div><CircleDollarSign className="text-cyan-700" size={20} /></div>
        <DailyChart rows={daily} />
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center justify-between gap-3"><div><h2 className="font-display text-lg font-bold text-slate-800">{isStaff ? 'Schools' : isParent ? 'Your children' : 'My pocket money'}</h2><p className="mt-1 text-xs text-slate-500">{isStaff ? 'Select a school to review student balances' : 'Received, used and remaining funds'}</p></div><ShieldCheck className="text-cyan-700" size={20} /></div>
        {isStaff && schools.length > 0 && <div className="mt-4 space-y-2">{schools.map((school) => <button key={school.id} type="button" onClick={() => document.getElementById(`school-${school.id}`)?.scrollIntoView({ behavior: 'smooth' })} className="w-full rounded-xl border border-slate-200 p-3 text-left transition hover:border-cyan-300 hover:bg-cyan-50">
          <div className="flex justify-between gap-3"><strong className="text-sm text-slate-800">{school.schoolName}</strong><span className="text-xs font-bold text-cyan-800">{cash(school.balance)} remaining</span></div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-gradient-to-r from-cyan-600 to-emerald-500" style={{ width: `${Number(school.totalReceived) > 0 ? Math.max(3, Math.min(100, Number(school.balance) / Number(school.totalReceived) * 100)) : 0}%` }} /></div>
          <p className="mt-2 text-[10px] text-slate-500">Received {cash(school.totalReceived)} · Used {cash(school.totalUsed)}</p>
        </button>)}</div>}
        {students.length > 0 && <div id={schools[0] ? `school-${schools[0].id}` : undefined} className="mt-4 max-h-80 space-y-2 overflow-auto">
          {students.map((student) => <article key={student.id} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
            <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-bold text-slate-800">{student.fullName}</p><p className="mt-1 text-[10px] text-slate-500">{student.admissionNumber} · {student.className}</p></div><strong className="text-xs text-cyan-800">{student.balance == null ? 'Hidden by parent settings' : cash(student.balance)}</strong></div>
            <div className="mt-2 flex flex-wrap gap-2 text-[10px] text-slate-500"><span>Received: {student.totalReceived == null ? 'Hidden' : cash(student.totalReceived)}</span><span>Used this month: {student.spentMonth == null ? 'Hidden' : cash(student.spentMonth)}</span></div>
            {isParent && Number(student.balance) < 500 && student.independenceMode === 'all' && <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 p-2 text-[10px] font-semibold text-amber-900"><AlertTriangle size={13} className="shrink-0" />Dear parent, your child {student.fullName} has {cash(student.balance)} left for use at school. Thank you.</p>}
          </article>)}
        </div>}
        {!students.length && <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">{isStudent ? 'Your parent has not enabled independent pocket money access.' : 'No linked students or school wallet activity is available yet.'}</p>}
      </section>
    </div>
    {withdrawals.length > 0 && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-display text-lg font-bold text-slate-800">{isParent ? 'Parent approval requests' : 'Withdrawal queue'}</h2><p className="mt-1 text-xs text-slate-500">Requests above a parent-set monthly limit require approval and accountant confirmation.</p></div><Clock3 size={19} className="text-amber-600" /></div>
      <div className="mt-4 divide-y divide-slate-100">{withdrawals.map((request) => <article key={request.id} className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center">
        <div><p className="text-sm font-bold text-slate-800">{request.studentName} · {cash(request.amount)}</p><p className="mt-1 text-xs text-slate-500">{request.admissionNumber} · {request.reason} · {new Date(request.createdAt).toLocaleString()}</p><span className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold ${request.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>{request.status === 'approved' ? 'Parent approved · awaiting accountant' : 'Awaiting parent approval'}</span></div>
        <div className="flex flex-wrap gap-2">
          {isParent && request.status === 'pending_parent_approval' && <><button disabled={loading} type="button" onClick={() => onApprove(request.id)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white"><Check size={14} />Approve</button><button disabled={loading} type="button" onClick={() => onReject(request.id)} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700"><X size={14} />Reject</button></>}
          {isStaff && request.status === 'approved' && <button disabled={loading} type="button" onClick={() => onComplete(request.id)} className="rounded-lg bg-cyan-800 px-3 py-2 text-xs font-bold text-white">Confirm cash given</button>}
        </div>
      </article>)}</div>
    </section>}
    {(isStaff || isParent) && <div className="flex flex-wrap gap-2"><button type="button" onClick={() => onNavigate('pocket-money-reports')} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-bold text-slate-700">Open transaction reports</button>{isParent && <button type="button" onClick={() => onNavigate('pocket-money-settings')} className="rounded-xl bg-cyan-800 px-4 py-3 text-xs font-bold text-white">Set student access and limit</button>}{isStaff && <button type="button" onClick={() => onNavigate('pocket-money-withdraw')} className="rounded-xl bg-cyan-800 px-4 py-3 text-xs font-bold text-white">Withdraw student money</button>}</div>}
  </div>;
}

function ClassDetails({ item, onBack }) {
  return <div className="space-y-6">
    <button type="button" onClick={onBack} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 shadow-sm transition hover:border-cyan-200 hover:bg-cyan-50">
      <ArrowLeft size={16} /> Back to dashboard
    </button>
    <section className="rounded-2xl bg-gradient-to-r from-[#17333d] to-[#176d7c] p-5 text-white shadow-sm sm:p-6">
      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-teal-200">{item.schoolName || 'School'} · Class report</p>
      <h2 className="mt-2 font-display text-2xl font-bold">{item.className}</h2>
      <p className="mt-1 text-xs text-slate-200">{item.students.length} {item.students.length === 1 ? 'student' : 'students'} · Total received, used and remaining</p>
    </section>
    <section className="grid gap-3 sm:grid-cols-3">
      <Metric label="Total received" amount={item.totalReceived} icon={<ArrowDownLeft size={18} />} tone="border-emerald-200 bg-white text-emerald-800" />
      <Metric label="Total used" amount={item.totalUsed} icon={<ArrowUpRight size={18} />} tone="border-rose-200 bg-white text-rose-800" />
      <Metric label="Remaining balance" amount={item.balance} icon={<Wallet size={18} />} tone="border-cyan-200 bg-white text-cyan-900" />
    </section>
    <section className="overflow-hidden rounded-2xl border border-cyan-100 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#17333d] px-5 py-4 text-white">
        <div><h3 className="font-display text-base font-bold">{item.className} · student pocket money</h3><p className="mt-1 text-[10px] text-slate-200">Individual wallet totals for this class</p></div>
        <Users size={19} className="text-teal-200" />
      </div>
      <div className="hidden grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(115px,1fr))] gap-3 bg-cyan-50 px-5 py-3 text-[10px] font-bold uppercase tracking-wide text-cyan-950 sm:grid">
        <span>Student</span><span>Total received</span><span>Total used</span><span>Remaining</span>
      </div>
      <div className="divide-y divide-slate-100">
        {item.students.map((student) => <article key={student.id} className="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(115px,1fr))] sm:items-center">
          <div className="min-w-0"><p className="truncate text-sm font-bold text-slate-800">{student.fullName}</p><p className="mt-1 text-[10px] text-slate-500">{student.admissionNumber} · {student.className || 'Unassigned'}</p></div>
          <p className="flex justify-between gap-2 text-xs sm:block"><span className="font-semibold text-slate-500 sm:hidden">Received</span><strong className="text-emerald-700">{cash(student.totalReceived)}</strong></p>
          <p className="flex justify-between gap-2 text-xs sm:block"><span className="font-semibold text-slate-500 sm:hidden">Used</span><strong className="text-rose-700">{cash(student.totalUsed)}</strong></p>
          <p className="flex justify-between gap-2 text-xs sm:block"><span className="font-semibold text-slate-500 sm:hidden">Remaining</span><strong className="text-cyan-900">{cash(student.balance)}</strong></p>
        </article>)}
        {!item.students.length && <p className="p-6 text-center text-sm text-slate-500">No active students were found in this class.</p>}
      </div>
      <div className="grid gap-2 border-t border-cyan-100 bg-cyan-50/60 px-5 py-4 text-xs sm:grid-cols-4">
        <strong className="text-slate-800">{item.students.length} students</strong>
        <span className="text-slate-600">Received: <strong className="text-emerald-800">{cash(item.totalReceived)}</strong></span>
        <span className="text-slate-600">Used: <strong className="text-rose-800">{cash(item.totalUsed)}</strong></span>
        <span className="text-slate-600">Remaining: <strong className="text-cyan-900">{cash(item.balance)}</strong></span>
      </div>
    </section>
  </div>;
}

function Metric({ label, amount, icon, tone }) {
  return <article className={`rounded-2xl border p-5 shadow-sm ${tone}`}><div className="flex items-center justify-between gap-3"><span className="text-[10px] font-bold uppercase tracking-wide">{label}</span>{icon}</div><strong className="mt-3 block font-display text-xl font-bold">{amount == null ? '—' : cash(amount)}</strong></article>;
}

function DailyChart({ rows }) {
  const largest = Math.max(1, ...rows.flatMap((row) => [Number(row.deposits), Number(row.withdrawals)]));
  return <div className="mt-5 flex h-48 items-end justify-around gap-2 border-b border-slate-100 pb-2">
    {rows.map((row) => <div key={String(row.date)} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2">
      <div className="flex h-[82%] w-full items-end justify-center gap-1">
        <div title={`Received ${cash(row.deposits)}`} className="w-3 rounded-t bg-emerald-500 sm:w-5" style={{ height: `${Number(row.deposits) > 0 ? Math.max(3, Number(row.deposits) / largest * 100) : 0}%` }} />
        <div title={`Used ${cash(row.withdrawals)}`} className="w-3 rounded-t bg-amber-500 sm:w-5" style={{ height: `${Number(row.withdrawals) > 0 ? Math.max(3, Number(row.withdrawals) / largest * 100) : 0}%` }} />
      </div>
      <span className="truncate text-[9px] text-slate-500">{new Date(row.date).toLocaleDateString(undefined, { weekday: 'short' })}</span>
    </div>)}
    {!rows.length && <p className="self-center text-xs text-slate-400">Transactions will appear here.</p>}
  </div>;
}

function WithdrawWorkspace({ withdrawals, admissionNumber, setAdmissionNumber, selectedStudent, amount, setAmount, reason, setReason, step, setStep, loading, onLookup, onNext, onConfirm, onComplete }) {
  const needsApproval = selectedStudent?.monthlyWithdrawalLimit != null
    && Number(selectedStudent.spentMonth || 0) + Number(amount || 0) > Number(selectedStudent.monthlyWithdrawalLimit);
  const approved = withdrawals.filter((request) => request.status === 'approved');
  return <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(340px,0.8fr)]">
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
      <div className="mb-5 flex items-center gap-3"><div className="grid h-11 w-11 place-items-center rounded-xl bg-cyan-100 text-cyan-900"><Wallet size={20} /></div><div><h2 className="font-display text-lg font-bold">Record a cash withdrawal</h2><p className="text-xs text-slate-500">Only school administrators and accountants can hand out student funds.</p></div></div>
      {step === 'lookup' && <form onSubmit={onLookup} className="space-y-3">
        <label className="block text-xs font-bold text-slate-600">Student admission number<input autoFocus required value={admissionNumber} onChange={(event) => setAdmissionNumber(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal" placeholder="Enter admission number" /></label>
        <button type="submit" className="rounded-xl bg-cyan-800 px-5 py-3 text-sm font-bold text-white">Next</button>
      </form>}
      {step === 'amount' && selectedStudent && <form onSubmit={onNext} className="space-y-4">
        <StudentWallet student={selectedStudent} />
        <label className="block text-xs font-bold text-slate-600">Amount to give (RWF)<input autoFocus required min="1" step="1" type="number" value={amount} onChange={(event) => setAmount(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal" /></label>
        <p className="text-xs text-slate-500">Monthly use so far: {cash(selectedStudent.spentMonth)} · Parent limit: {selectedStudent.monthlyWithdrawalLimit == null ? 'Not set' : cash(selectedStudent.monthlyWithdrawalLimit)}</p>
        {needsApproval && <label className="block text-xs font-bold text-slate-600">Reason for exceeding the parent-set limit<textarea required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-20 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal" /></label>}
        <div className="flex gap-2"><button type="button" onClick={() => setStep('lookup')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700">Cancel</button><button type="submit" className="rounded-xl bg-cyan-800 px-5 py-3 text-sm font-bold text-white">Next</button></div>
      </form>}
      {step === 'confirm' && selectedStudent && <div className="space-y-4">
        <StudentWallet student={selectedStudent} />
        <div className={`rounded-xl p-4 text-sm ${needsApproval ? 'bg-amber-50 text-amber-950' : 'bg-cyan-50 text-slate-700'}`}>
          {needsApproval
            ? <>This request for <strong>{cash(amount)}</strong> is above the parent&apos;s monthly limit. The parent will be asked to approve it; do not give out the cash until they approve and you confirm the handover.</>
            : <>Are you sure you want to remove <strong>{cash(amount)}</strong> from this student&apos;s pocket money and hand it to them?</>}
        </div>
        {reason && <p className="text-xs text-slate-600">Reason: {reason}</p>}
        <div className="flex flex-wrap gap-2"><button type="button" disabled={loading} onClick={() => setStep('amount')} className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-700">Cancel</button><button type="button" disabled={loading} onClick={onConfirm} className="rounded-xl bg-cyan-800 px-5 py-3 text-sm font-bold text-white">{needsApproval ? 'Ask parent to approve' : 'Confirm cash handover'}</button></div>
      </div>}
      {(step === 'approval-pending' || step === 'completed') && <div className="rounded-xl bg-emerald-50 p-5 text-sm text-emerald-900"><p className="font-bold">{step === 'approval-pending' ? 'Parent approval requested' : 'Withdrawal completed'}</p><p className="mt-2">{step === 'approval-pending' ? 'The request has been sent by email, WhatsApp and in-app notification. Once approved, confirm the cash handover from the dashboard.' : 'The cash handover has been recorded and the student balance updated.'}</p><button type="button" onClick={() => { setStep('lookup'); setSelectedStudent(null); setAdmissionNumber(''); }} className="mt-4 rounded-lg border border-emerald-200 px-3 py-2 text-xs font-bold">Start another withdrawal</button></div>}
    </section>
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="flex items-center gap-3"><Clock3 size={19} className="text-amber-700" /><div><h2 className="font-display text-lg font-bold">Approved withdrawals</h2><p className="text-xs text-slate-500">Confirm only after cash is handed to the student.</p></div></div>
      <div className="mt-4 divide-y divide-slate-100">{approved.map((request) => <article key={request.id} className="py-3"><p className="text-sm font-bold">{request.studentName} · {cash(request.amount)}</p><p className="mt-1 text-xs text-slate-500">{request.admissionNumber} · {request.reason}</p><button type="button" disabled={loading} onClick={() => onComplete(request.id)} className="mt-3 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white">Confirm cash given</button></article>)}
        {!approved.length && <p className="py-5 text-sm text-slate-500">No parent-approved withdrawals are waiting.</p>}
      </div>
    </section>
  </div>;
}

function StudentWallet({ student }) {
  return <div className="rounded-xl border border-cyan-100 bg-cyan-50 p-4"><p className="font-bold text-slate-800">{student.fullName}</p><p className="mt-1 text-xs text-slate-500">{student.admissionNumber} · {student.className}</p><div className="mt-3 flex flex-wrap justify-between gap-2 text-xs"><span>Remaining: <strong>{cash(student.balance)}</strong></span><span>Used this month: {cash(student.spentMonth)}</span></div></div>;
}

function ParentSettings({ settings, studentId, onStudentChange, student, draft, onDraftChange, onSubmit, loading }) {
  const updateDraft = (field, value) => onDraftChange((current) => ({ ...current, [field]: value }));
  return <section className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
    <div className="mb-5 flex items-center gap-3"><div className="grid h-11 w-11 place-items-center rounded-xl bg-violet-100 text-violet-800"><ShieldCheck size={20} /></div><div><h2 className="font-display text-lg font-bold text-slate-800">Set student access and monthly withdrawal limit</h2><p className="text-xs text-slate-500">You may update these settings at any time or leave withdrawals unrestricted.</p></div></div>
    {!settings.length && <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No children are linked to this parent account.</p>}
    {!!settings.length && <form onSubmit={onSubmit} className="space-y-4">
      <label className="block text-xs font-bold text-slate-600">Choose your child<select value={studentId} onChange={(event) => onStudentChange(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal">{settings.map((item) => <option key={item.id} value={item.id}>{item.fullName} · {item.admissionNumber}</option>)}</select></label>
      <label className="block text-xs font-bold text-slate-600">Student access<select value={draft?.independenceMode || 'parent_controlled'} onChange={(event) => updateDraft('independenceMode', event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal">
        <option value="all">Independent all — student sees all pocket money information</option>
        <option value="except">Independent except — choose what the student can see</option>
        <option value="parent_controlled">Parent controlled — student cannot view the wallet</option>
      </select></label>
      {draft?.independenceMode === 'except' && <div className="grid gap-2 rounded-xl bg-slate-50 p-4 sm:grid-cols-3">
        <Toggle label="Remaining balance" checked={draft.showBalance} onChange={(value) => updateDraft('showBalance', value)} />
        <Toggle label="Used this month" checked={draft.showMonthlySpent} onChange={(value) => updateDraft('showMonthlySpent', value)} />
        <Toggle label="Total received" checked={draft.showTotalReceived} onChange={(value) => updateDraft('showTotalReceived', value)} />
      </div>}
      <label className="block text-xs font-bold text-slate-600">Maximum withdrawals per month (RWF)
        <input min="0" step="1" type="number" value={draft?.monthlyWithdrawalLimit ?? ''} onChange={(event) => updateDraft('monthlyWithdrawalLimit', event.target.value)} placeholder="Leave blank to allow any amount" className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal" />
        <span className="mt-1 block text-[10px] font-normal text-slate-500">If an accountant enters a withdrawal that would exceed this limit, the system asks you to approve it first. Blank means no monthly limit.</span>
      </label>
      {student && <p className="rounded-xl bg-cyan-50 p-3 text-xs text-cyan-950">{student.fullName} · {student.className} · {student.independenceMode === 'all' ? 'Independent access is enabled' : student.independenceMode === 'except' ? 'Selected information is shared' : 'Parent-controlled access'}</p>}
      <button type="submit" disabled={loading || !student} className="rounded-xl bg-cyan-800 px-5 py-3 text-sm font-bold text-white disabled:opacity-50">Save settings</button>
    </form>}
  </section>;
}

function Toggle({ label, checked, onChange }) {
  return <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-3 text-xs font-semibold text-slate-700"><input type="checkbox" checked={Boolean(checked)} onChange={(event) => onChange(event.target.checked)} />{label}</label>;
}

function Reports({ transactions, dateRange, setDateRange, search, setSearch, reportType, setReportType, loading, rangeError }) {
  const totals = transactions.reduce((result, transaction) => {
    result[transaction.type] += Number(transaction.amount || 0);
    return result;
  }, { deposit: 0, withdrawal: 0 });
  return <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5 sm:p-6">
      <div><h2 className="font-display text-lg font-bold text-slate-800">Transaction report</h2><p className="mt-1 text-xs text-slate-500">Browse parent deposits and student withdrawals by date.</p></div>
      <div className="flex gap-4 text-xs"><span className="text-emerald-800">Received: <strong>{cash(totals.deposit)}</strong></span><span className="text-amber-800">Withdrawn: <strong>{cash(totals.withdrawal)}</strong></span></div>
    </div>
    <div className="grid gap-3 border-b border-slate-100 bg-slate-50/70 p-4 sm:grid-cols-2 xl:grid-cols-4">
      <label className="text-[10px] font-bold text-slate-500">FROM<input type="date" value={dateRange.from} onChange={(event) => setDateRange((range) => ({ ...range, from: event.target.value }))} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-normal text-slate-700" /></label>
      <label className="text-[10px] font-bold text-slate-500">TO<input type="date" value={dateRange.to} onChange={(event) => setDateRange((range) => ({ ...range, to: event.target.value }))} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-normal text-slate-700" /></label>
      <label className="text-[10px] font-bold text-slate-500">TRANSACTION TYPE<select value={reportType} onChange={(event) => setReportType(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-normal text-slate-700"><option value="all">All transactions</option><option value="deposit">Parent side · money sent</option><option value="withdrawal">Student withdraw</option></select></label>
      <label className="text-[10px] font-bold text-slate-500">SEARCH<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Student or admission number" className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-normal text-slate-700" /></label>
    </div>
    {rangeError && <p role="alert" className="border-b border-rose-100 bg-rose-50 px-5 py-3 text-xs text-rose-700">{rangeError}</p>}
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-left text-xs">
        <thead className="bg-white text-[10px] uppercase tracking-wide text-slate-400"><tr><th className="px-5 py-3">Created at</th><th className="px-5 py-3">Student</th><th className="px-5 py-3">Type</th><th className="px-5 py-3">Amount</th><th className="px-5 py-3">Channel / reference</th><th className="px-5 py-3">Details</th></tr></thead>
        <tbody className="divide-y divide-slate-100">{transactions.map((transaction) => <tr key={transaction.id} className="text-slate-700">
          <td className="whitespace-nowrap px-5 py-3">{new Date(transaction.createdAt).toLocaleString()}</td>
          <td className="px-5 py-3"><strong>{transaction.studentName}</strong><span className="mt-1 block text-[10px] text-slate-400">{transaction.admissionNumber} · {transaction.className}</span></td>
          <td className="px-5 py-3"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${transaction.type === 'deposit' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>{transaction.type === 'deposit' ? 'Parent deposit' : 'Student withdrawal'}</span></td>
          <td className={`px-5 py-3 font-bold ${transaction.type === 'deposit' ? 'text-emerald-800' : 'text-amber-800'}`}>{transaction.type === 'deposit' ? '+' : '−'}{cash(transaction.amount)}</td>
          <td className="px-5 py-3">{transaction.channel || '—'}{transaction.reference && <span className="mt-1 block text-[10px] text-slate-400">{transaction.reference}</span>}</td>
          <td className="px-5 py-3">{transaction.note || '—'}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {loading && <p className="p-4 text-xs text-slate-500">Loading transactions…</p>}
    {!loading && !transactions.length && <p className="p-8 text-center text-sm text-slate-500">No wallet transactions were recorded in this date range.</p>}
    {transactions.length === 100 && <p className="border-t border-slate-100 p-3 text-center text-[10px] text-slate-500">Showing the latest 100 records. Narrow the date range to review older activity.</p>}
  </section>;
}
