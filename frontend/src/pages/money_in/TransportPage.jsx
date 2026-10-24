import { cloneElement, useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft, BarChart3, Bus, Check, CheckCircle2, ClipboardList, FileText,
  Landmark, MapPin, Navigation, Phone, Plus, RefreshCw, Route,
  Send, ShieldCheck, TrendingDown, TrendingUp, UserRound, Users, WalletCards, X,
} from 'lucide-react';
import api from '../../lib/api';

const MANAGER_ROLES = ['admin', 'school_admin', 'school_director', 'dos', 'accountant'];
const money = (value) => `${Number(value || 0).toLocaleString()} RWF`;

function currentAcademicYear() {
  const date = new Date();
  const year = date.getFullYear() - (date.getMonth() < 6 ? 1 : 0);
  return `${year}/${year + 1}`;
}

export default function TransportPage({ user, t, onBack, initialView = 'operations' }) {
  const canManage = MANAGER_ROLES.includes(user?.role);
  const isParent = user?.role === 'parent';
  const [overview, setOverview] = useState({ routes: [], students: [], assignments: [], counts: {} });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [showBusForm, setShowBusForm] = useState(false);
  const [editingRoute, setEditingRoute] = useState(null);
  const [driverRoute, setDriverRoute] = useState(null);
  const [selectedRoutes, setSelectedRoutes] = useState({});
  const [gpsInputs, setGpsInputs] = useState({});
  const [busyKey, setBusyKey] = useState('');
  const [financeView, setFinanceView] = useState(initialView === 'finance');
  const [financeData, setFinanceData] = useState({ students: [], settings: [], invoices: [], payments: [] });
  const [financeYear, setFinanceYear] = useState(currentAcademicYear);
  const [selectedFinanceClass, setSelectedFinanceClass] = useState('');
  const [showFinanceSettings, setShowFinanceSettings] = useState(false);
  const [financeFeeForm, setFinanceFeeForm] = useState({ scope: 'class', className: '', studentId: '', amount: '', academicYear: currentAcademicYear() });
  const [financeFormType, setFinanceFormType] = useState('');

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/transport/overview');
      setOverview({
        routes: data.routes || [],
        students: data.students || [],
        assignments: data.assignments || [],
        counts: data.counts || {},
      });
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not load school transport. Please try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadFinance = useCallback(async () => {
    setError('');
    try {
      const { data } = await api.get('/transport/finance');
      setFinanceData({
        students: data.students || [],
        settings: data.settings || [],
        invoices: data.invoices || [],
        payments: data.payments || [],
      });
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not load transport finance records.');
    }
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => { void load(); }, 0);
    const timer = window.setInterval(() => { void load(true); }, 15000);
    return () => {
      window.clearTimeout(initialLoad);
      window.clearInterval(timer);
    };
  }, [load]);

  useEffect(() => {
    if (financeView) void loadFinance();
  }, [financeView, loadFinance]);

  const act = async (key, request, fallback) => {
    setBusyKey(key);
    setError('');
    setNotice('');
    try {
      const { data } = await request;
      setNotice(data.message || 'Transport information updated.');
      await load(true);
      if (financeView) await loadFinance();
      return data;
    } catch (requestError) {
      setError(requestError.response?.data?.error || fallback || 'The transport action failed. Please try again.');
      return null;
    } finally {
      setBusyKey('');
    }
  };

  const saveBus = async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    const payload = {
      name: values.name,
      busNumber: values.busNumber,
      capacity: Number(values.capacity),
      fare: Number(values.fare || 0),
    };
    const request = editingRoute
      ? api.patch(`/transport/routes/${editingRoute.id}`, payload)
      : api.post('/transport/routes', payload);
    const result = await act('bus-save', request, 'Could not save this bus.');
    if (result) {
      setShowBusForm(false);
      setEditingRoute(null);
    }
  };

  const saveDriver = async (event, route) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    const result = await act(`driver-${route.id}`, api.patch(`/transport/routes/${route.id}/driver`, {
      driverName: values.driverName,
      driverPhone: values.driverPhone,
    }), 'Could not save driver information.');
    if (result) setDriverRoute(null);
  };

  const setMorningStatus = async (student, morningStatus) => {
    const routeId = Number(selectedRoutes[student.id] || student.routeId) || null;
    await act(`morning-${student.id}`, api.patch(`/transport/students/${student.id}/morning`, {
      morningStatus,
      routeId,
    }), 'Could not update the student’s morning transport choice.');
  };

  const assignStudent = async (student) => {
    const routeId = Number(selectedRoutes[student.id] || student.routeId);
    if (!routeId) {
      setError('Select a bus before assigning this student.');
      return;
    }
    await act(`assign-${student.id}`, api.post('/transport/assign', {
      studentId: student.id,
      routeId,
      pickupPoint: 'School pickup',
    }), 'Could not add the student to this bus.');
  };

  const saveGps = async (route) => {
    const gps = gpsInputs[route.id] || {};
    const latitude = gps.latitude ?? route.latitude;
    const longitude = gps.longitude ?? route.longitude;
    if (latitude === '' || latitude == null || longitude === '' || longitude == null) {
      setError('Enter both latitude and longitude before updating the bus location.');
      return;
    }
    const result = await act(`gps-${route.id}`, api.patch(`/transport/routes/${route.id}/location`, {
      latitude,
      longitude,
    }), 'Could not update this bus location.');
    if (result) {
      setGpsInputs((current) => {
        const next = { ...current };
        delete next[route.id];
        return next;
      });
    }
  };

  const captureGps = (routeId) => {
    if (!navigator.geolocation) {
      setError('This device does not support GPS location. Enter latitude and longitude manually.');
      return;
    }
    setError('');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => setGpsInputs((current) => ({
        ...current,
        [routeId]: { latitude: coords.latitude.toFixed(6), longitude: coords.longitude.toFixed(6) },
      })),
      (locationError) => setError(`Could not read GPS location: ${locationError.message}`),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  };

  const autoAssign = async () => {
    const result = await act('auto-assign', api.post('/transport/auto-assign'), 'Automatic assignment could not be completed.');
    if (result?.unassignedStudentIds?.length) {
      setNotice(`${result.message} ${result.unassignedStudentIds.length} student(s) still need available seats.`);
    }
  };

  const removeAssignment = async (student) => {
    await act(`remove-${student.id}`, api.delete(`/transport/students/${student.id}/assignment`), 'Could not remove this student from transport.');
  };

  const askParents = async () => {
    const result = await act('ask', api.post('/transport/ask'), 'Could not send transport notifications.');
    if (result) {
      const queued = result.whatsappQueued ? ` WhatsApp queued: ${result.whatsappQueued}.` : '';
      const failures = result.failures?.length ? ` Some channels need attention: ${result.failures.map((failure) => failure.channel).join(', ')}.` : '';
      setNotice(`${result.message} Email sent: ${result.emailSent || 0}. WhatsApp sent: ${result.whatsappSent || 0}.${queued}${failures}`);
    }
  };

  const confirmArrival = async (student) => {
    await act(`arrival-${student.id}`, api.post(`/transport/students/${student.id}/arrival`), 'Could not confirm the student’s arrival.');
  };

  const setParentMorningStatus = async (student, morningStatus) => {
    const routeId = Number(selectedRoutes[student.id] || student.routeId);
    if (morningStatus === 'on_bus' && !routeId) {
      setError('Choose a bus and plate number before confirming that your child will ride.');
      return;
    }
    await act(`parent-morning-${student.id}`, api.post('/transport/parent/morning', {
      studentId: student.id,
      morningStatus,
      routeId: morningStatus === 'on_bus' ? routeId : null,
    }), 'Could not save your child’s transport choice.');
  };

  const saveTransportFee = async (event) => {
    event.preventDefault();
    const payload = {
      scope: financeFeeForm.scope,
      className: financeFeeForm.className,
      studentId: financeFeeForm.scope === 'student' ? Number(financeFeeForm.studentId) : undefined,
      academicYear: financeFeeForm.academicYear.trim(),
      amount: Number(financeFeeForm.amount),
    };
    if (!payload.className || !payload.academicYear || !Number.isFinite(payload.amount) || payload.amount <= 0
      || (payload.scope === 'student' && !payload.studentId)) {
      setError('Choose a class or student, an academic year and a positive transport fee.');
      return;
    }
    const result = await act('fee-setting', api.put('/transport/finance/settings', payload), 'Could not save transport fee settings.');
    if (result) {
      setShowFinanceSettings(false);
      setFinanceFeeForm((current) => ({ ...current, scope: 'class', className: '', studentId: '', amount: '' }));
    }
  };

  const submitTransportFinanceRecord = async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    const payload = financeFormType === 'invoice'
      ? {
        studentId: Number(values.studentId),
        invoiceNumber: values.invoiceNumber,
        description: values.description,
        amount: Number(values.amount),
        dueDate: values.dueDate,
      }
      : {
        studentId: Number(values.studentId),
        amount: Number(values.amount),
        reference: values.reference,
      };
    if (!payload.studentId || !Number.isFinite(payload.amount) || payload.amount <= 0
      || (financeFormType === 'invoice' && (!payload.invoiceNumber || !payload.description || !payload.dueDate))
      || (financeFormType === 'payment' && !payload.reference?.trim())) {
      setError('Complete the required transport finance details using a positive amount.');
      return;
    }
    const endpoint = financeFormType === 'invoice' ? '/transport/finance/invoices' : '/transport/finance/payments';
    const result = await act(
      `finance-${financeFormType}`,
      api.post(endpoint, payload),
      `Could not save transport ${financeFormType}.`,
    );
    if (result) setFinanceFormType('');
  };

  const startTrip = async (route) => {
    await act(`go-${route.id}`, api.post(`/transport/routes/${route.id}/go`), 'Could not start this trip.');
  };

  const retireBus = async (route) => {
    if (!window.confirm(`Remove ${route.busNumber} from active transport service?`)) return;
    await act(`retire-${route.id}`, api.post('/transport/deactivate', { routeId: route.id }), 'Could not remove this bus from service.');
  };

  const routes = overview.routes;
  const students = overview.students;
  const counts = overview.counts;
  const filteredStudents = students.filter((student) => {
    const searchValue = `${student.fullName} ${student.className} ${student.admissionNumber} ${student.busNumber || ''}`.toLowerCase();
    return searchValue.includes(search.trim().toLowerCase());
  });
  const arrivalToken = new URLSearchParams(window.location.search).get('transport-arrival');
  const financeStudents = financeData.students;
  const financeClasses = [...new Set(financeStudents.map((student) => student.className || 'Unassigned'))].sort();
  const feeForStudent = (student, className = student.className || 'Unassigned') => {
    if (!canManage) {
      return financeData.invoices
        .filter((invoice) => Number(invoice.studentId) === Number(student.id))
        .reduce((sum, invoice) => sum + Number(invoice.amount || 0), 0);
    }
    const individual = financeData.settings.find((setting) => setting.scope === 'student'
      && Number(setting.studentId) === Number(student.id) && setting.academicYear === financeYear);
    if (individual) return Number(individual.amount || 0);
    const classSetting = financeData.settings.find((setting) => setting.scope === 'class'
      && setting.className === className && setting.academicYear === financeYear);
    return Number(classSetting?.amount || 0);
  };
  const financeClassSummaries = financeClasses.map((className) => {
    const classStudents = financeStudents.filter((student) => (student.className || 'Unassigned') === className);
    const ids = new Set(classStudents.map((student) => Number(student.id)));
    const expected = classStudents.reduce((sum, student) => sum + feeForStudent(student, className), 0);
    const paid = financeData.payments
      .filter((payment) => ids.has(Number(payment.studentId)))
      .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
    const invoiced = financeData.invoices
      .filter((invoice) => ids.has(Number(invoice.studentId)))
      .reduce((sum, invoice) => sum + Number(invoice.amount || 0), 0);
    const futureUse = classStudents.reduce((sum, student) => {
      const studentPaid = financeData.payments
        .filter((payment) => Number(payment.studentId) === Number(student.id))
        .reduce((studentTotal, payment) => studentTotal + Number(payment.amount || 0), 0);
      return sum + Math.max(studentPaid - feeForStudent(student, className), 0);
    }, 0);
    return { className, students: classStudents, expected, paid, invoiced, futureUse, outstanding: Math.max(expected - paid, 0) };
  });
  const financeTotals = {
    expected: financeClassSummaries.reduce((sum, item) => sum + item.expected, 0),
    paid: financeData.payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0),
    invoiced: financeData.invoices.reduce((sum, invoice) => sum + Number(invoice.amount || 0), 0),
    outstanding: financeClassSummaries.reduce((sum, item) => sum + item.outstanding, 0),
    futureUse: financeClassSummaries.reduce((sum, item) => sum + item.futureUse, 0),
  };
  const renderFinanceDashboard = () => {
    const selected = financeClassSummaries.find((item) => item.className === selectedFinanceClass);
    if (selectedFinanceClass) {
      return <div className="transport-finance space-y-5">
        <button type="button" onClick={() => setSelectedFinanceClass('')} className="inline-flex items-center gap-2 text-xs font-bold text-cyan-800 hover:text-cyan-950"><ArrowLeft size={15} />Back to Transport Finance</button>
        <section className="rounded-3xl bg-gradient-to-r from-[#17333d] to-[#0f6a8a] p-6 text-white shadow-xl">
          <p className="text-[10px] uppercase tracking-[0.2em] text-cyan-100">{financeYear} · Transport</p>
          <h2 className="mt-2 font-display text-2xl font-bold">{selected.className} · fee records</h2>
        </section>
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Metric title="Expected fees" value={money(selected.expected)} icon={<WalletCards size={18} />} accent="cyan" />
          <Metric title="Payments" value={money(selected.paid)} icon={<TrendingUp size={18} />} accent="emerald" />
          <Metric title="Outstanding" value={money(selected.outstanding)} icon={<TrendingDown size={18} />} accent="rose" />
          <Metric title="Future use" value={money(selected.futureUse)} icon={<Landmark size={18} />} accent="blue" />
          <Metric title="Invoiced" value={money(selected.invoiced)} icon={<FileText size={18} />} accent="blue" />
        </section>
        <FinanceTable columns={[
          ['studentName', 'Student'],
          ['expected', 'Expected fees', (row) => money(row.expected)],
          ['paid', 'Paid', (row) => money(row.paid)],
          ['unpaid', 'Unpaid', (row) => money(row.unpaid)],
          ['futureUse', 'Future use', (row) => money(row.futureUse)],
          ['status', 'Status', (row) => <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${row.status === 'Paid' ? 'bg-emerald-100 text-emerald-800' : row.status === 'Partial' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'}`}>{row.status}</span>],
        ]} rows={selected.students.map((student) => {
          const expected = feeForStudent(student, selected.className);
          const paid = financeData.payments
            .filter((payment) => Number(payment.studentId) === Number(student.id))
            .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
          return {
            id: student.id,
            studentName: student.fullName,
            expected,
            paid,
            unpaid: Math.max(expected - paid, 0),
            futureUse: Math.max(paid - expected, 0),
            status: expected > 0 && paid >= expected ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid',
          };
        })} empty="No students are assigned to this class." />
      </div>;
    }
    return <div className="transport-finance space-y-5">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-700">School transport finance</p><h2 className="mt-1 font-display text-2xl font-bold text-slate-800">Transport Finance Dashboard</h2><p className="mt-1 text-sm text-slate-500">Set transport fees, follow class balances and manage student payments and invoices.</p></div>
        <label className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Academic year
          <input value={financeYear} maxLength={20} onChange={(event) => {
            setFinanceYear(event.target.value);
            setFinanceFeeForm((current) => ({ ...current, academicYear: event.target.value }));
          }} className="mt-1.5 block rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800" />
        </label>
      </div>
      {canManage && <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => { setFinanceFormType('payment'); setShowFinanceSettings(false); }} className="inline-flex items-center gap-2 rounded-xl bg-[#147c8f] px-4 py-3 text-xs font-bold text-white"><Plus size={15} />Record payment</button>
        <button type="button" onClick={() => { setFinanceFormType('invoice'); setShowFinanceSettings(false); }} className="inline-flex items-center gap-2 rounded-xl border border-cyan-200 bg-white px-4 py-3 text-xs font-bold text-cyan-900"><Plus size={15} />Create invoice</button>
        <button type="button" onClick={() => { setShowFinanceSettings((visible) => !visible); setFinanceFormType(''); }} className="inline-flex items-center gap-2 rounded-xl border border-cyan-200 bg-white px-4 py-3 text-xs font-bold text-cyan-900"><Plus size={15} />Setting transport fees</button>
      </div>}
      {canManage && showFinanceSettings && <form onSubmit={saveTransportFee} className="rounded-2xl border border-cyan-100 bg-cyan-50/50 p-5">
        <div className="mb-4 flex items-center justify-between gap-4"><div><h3 className="font-display text-lg font-bold text-slate-800">Transport fee setup</h3><p className="mt-1 text-xs text-slate-500">Set one fee for every student in a class, or override it for one student.</p></div><button type="button" onClick={() => setShowFinanceSettings(false)} className="text-xs font-bold text-slate-400">Close</button></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <select required value={financeFeeForm.className} onChange={(event) => setFinanceFeeForm((current) => ({ ...current, className: event.target.value, studentId: '' }))} className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs"><option value="">Select class</option>{financeClasses.map((className) => <option key={className} value={className}>{className}</option>)}</select>
          <select value={financeFeeForm.scope} onChange={(event) => setFinanceFeeForm((current) => ({ ...current, scope: event.target.value, studentId: '' }))} className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs"><option value="class">All students in class</option><option value="student">One student</option></select>
          {financeFeeForm.scope === 'student' && <select required disabled={!financeFeeForm.className} value={financeFeeForm.studentId} onChange={(event) => setFinanceFeeForm((current) => ({ ...current, studentId: event.target.value }))} className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs"><option value="">Select student</option>{financeStudents.filter((student) => (student.className || 'Unassigned') === financeFeeForm.className).map((student) => <option key={student.id} value={student.id}>{student.fullName}{student.admissionNumber ? ` · ${student.admissionNumber}` : ''}</option>)}</select>}
          <input required type="number" min="0.01" step="0.01" value={financeFeeForm.amount} onChange={(event) => setFinanceFeeForm((current) => ({ ...current, amount: event.target.value }))} placeholder="Fee per student (RWF)" className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs" />
          <input required maxLength={20} value={financeFeeForm.academicYear} onChange={(event) => { setFinanceFeeForm((current) => ({ ...current, academicYear: event.target.value })); setFinanceYear(event.target.value); }} placeholder="Academic year" className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs" />
          <button type="submit" disabled={Boolean(busyKey) || !financeClasses.length} className="rounded-xl bg-[#1d7b91] px-4 py-3 text-xs font-bold text-white disabled:opacity-50">{busyKey === 'fee-setting' ? 'Saving…' : 'Save transport fee'}</button>
        </div>
      </form>}
      {canManage && financeFormType && <form onSubmit={submitTransportFinanceRecord} className="rounded-2xl border border-cyan-100 bg-white p-5">
        <div className="mb-4 flex items-center justify-between"><h3 className="font-display text-base font-bold text-slate-800">{financeFormType === 'invoice' ? 'Create transport invoice' : 'Record transport payment'}</h3><button type="button" onClick={() => setFinanceFormType('')} className="text-xs font-bold text-slate-400">Cancel</button></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <select name="studentId" required defaultValue="" className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs"><option value="">Select student</option>{financeStudents.map((student) => <option key={student.id} value={student.id}>{student.fullName} · {student.className}</option>)}</select>
          <input name="amount" required type="number" min="0.01" step="0.01" placeholder="Amount (RWF)" className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs" />
          {financeFormType === 'invoice' ? <>
            <input name="invoiceNumber" required maxLength="60" placeholder="Invoice number" className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs" />
            <input name="description" required maxLength="180" placeholder="Description" className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs" />
            <input name="dueDate" required type="date" className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs" />
          </> : <input name="reference" required maxLength="120" placeholder="Payment reference" className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs" />}
          <button type="submit" disabled={Boolean(busyKey)} className="rounded-xl bg-[#147c8f] px-4 py-3 text-xs font-bold text-white disabled:opacity-50">{busyKey === `finance-${financeFormType}` ? 'Saving…' : financeFormType === 'invoice' ? 'Save invoice' : 'Save payment'}</button>
        </div>
      </form>}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Metric title="Expected transport fees" value={money(financeTotals.expected)} icon={<WalletCards size={18} />} accent="cyan" />
        <Metric title="Payments received" value={money(financeTotals.paid)} icon={<TrendingUp size={18} />} accent="emerald" />
        <Metric title="Outstanding balance" value={money(financeTotals.outstanding)} icon={<TrendingDown size={18} />} accent="rose" />
        <Metric title="Future use" value={money(financeTotals.futureUse)} icon={<Landmark size={18} />} accent="blue" />
        <Metric title="Total invoiced" value={money(financeTotals.invoiced)} icon={<FileText size={18} />} accent="blue" />
      </section>
      <section className="grid gap-4 xl:grid-cols-[1.4fr_0.6fr]">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-5 flex items-center gap-2"><BarChart3 size={18} className="text-cyan-700" /><h3 className="font-display text-base font-bold text-slate-800">Class transport fee collection</h3></div>
          <div className="space-y-4">{financeClassSummaries.map((item) => {
            const percent = item.expected ? Math.min(item.paid / item.expected * 100, 100) : 0;
            return <div key={item.className}><div className="mb-2 flex items-center justify-between gap-3 text-xs font-semibold text-slate-600"><button type="button" onClick={() => setSelectedFinanceClass(item.className)} className="font-bold text-cyan-800">{item.className}</button><span>{money(item.paid)} / {money(item.expected)}</span></div><div className="h-2.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${percent >= 75 ? 'bg-emerald-500' : percent >= 40 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${Math.max(percent, 6)}%` }} /></div></div>;
          })}{!financeClassSummaries.length && <Empty icon={<Users size={22} />} title="No active students" text="There are no active students available for transport fee summaries." />}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-5 flex items-center gap-2"><Users size={18} className="text-cyan-700" /><h3 className="font-display text-base font-bold text-slate-800">By class</h3></div><div className="space-y-2">{financeClassSummaries.map((item) => <button key={item.className} type="button" onClick={() => setSelectedFinanceClass(item.className)} className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-left text-xs font-bold text-slate-700 hover:border-cyan-200 hover:bg-cyan-50">{item.className}<span className="text-cyan-800">View</span></button>)}</div></div>
      </section>
      {canManage && financeData.settings.length > 0 && <FinanceTable columns={[
        ['scope', 'Applies to', (row) => row.scope === 'student' ? 'One student' : 'All students in class'],
        ['className', 'Class'],
        ['studentName', 'Student', (row) => row.studentName || 'All students'],
        ['academicYear', 'Academic year'],
        ['amount', 'Fee per student', (row) => money(row.amount)],
        ['actions', 'Actions', (row) => <div className="flex gap-2"><button type="button" onClick={() => { setFinanceFeeForm({ scope: row.scope, className: row.className, studentId: row.studentId ? String(row.studentId) : '', amount: String(row.amount), academicYear: row.academicYear }); setFinanceYear(row.academicYear); setShowFinanceSettings(true); }} className="rounded-lg border border-slate-200 px-3 py-1.5 text-[10px] font-bold text-slate-600">Edit</button><button type="button" onClick={() => { if (window.confirm('Delete this transport fee setting?')) void act('fee-delete', api.delete(`/transport/finance/settings/${row.scope}/${row.id}`), 'Could not delete this transport fee setting.'); }} className="rounded-lg border border-rose-100 px-3 py-1.5 text-[10px] font-bold text-rose-700">Delete</button></div>],
      ]} rows={financeData.settings.map((setting) => ({ ...setting, rowKey: `${setting.scope}-${setting.id}` }))} empty="No transport fee settings have been saved." />}
      <div className="grid gap-4 xl:grid-cols-2">
        <section className="space-y-3"><h3 className="font-display text-base font-bold text-slate-800">Transport payment history</h3><FinanceTable columns={[
          ['studentName', 'Student'], ['className', 'Class'], ['amount', 'Amount', (row) => money(row.amount)], ['reference', 'Reference'], ['paidAt', 'Date', (row) => String(row.paidAt || '').slice(0, 10)],
        ]} rows={financeData.payments} empty="Transport payments will appear here." /></section>
        <section className="space-y-3"><h3 className="font-display text-base font-bold text-slate-800">Transport invoices</h3><FinanceTable columns={[
          ['invoiceNumber', 'Invoice'], ['studentName', 'Student'], ['description', 'Description'], ['amount', 'Amount', (row) => money(row.amount)], ['dueDate', 'Due date', (row) => String(row.dueDate || '').slice(0, 10)], ['status', 'Status'],
        ]} rows={financeData.invoices} empty="Transport invoices will appear here." /></section>
      </div>
    </div>;
  };

  if (arrivalToken) {
    return <div className="mx-auto max-w-xl rounded-3xl border border-emerald-200 bg-white p-8 text-center shadow-sm">
      <CheckCircle2 className="mx-auto text-emerald-600" size={42} />
      <h1 className="mt-4 font-display text-2xl font-bold text-slate-800">Confirm your child&apos;s arrival</h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">Please open the secure arrival-confirmation link sent by your school transport team.</p>
      <a className="mt-5 inline-flex rounded-xl bg-[#147c8f] px-5 py-3 text-sm font-bold text-white" href={`${api.defaults.baseURL}/transport/arrival/${encodeURIComponent(arrivalToken)}`}>Open arrival confirmation</a>
    </div>;
  }

  return <div className="transport-page mx-auto max-w-7xl space-y-6 px-4 pb-10 sm:px-6">
    <button type="button" onClick={onBack} className="inline-flex items-center gap-2 text-xs font-bold text-cyan-800 hover:text-cyan-950">
      <ArrowLeft size={16} /> {t.overview}
    </button>

    <section className="transport-hero relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] p-6 text-white shadow-xl shadow-cyan-950/10 sm:p-8">
      <div className="pointer-events-none absolute -right-8 -top-12 h-56 w-56 rounded-full border-[32px] border-white/5" />
      <div className="relative flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
        <div className="flex items-start gap-4">
          <div className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl border border-white/15 bg-white/10 text-teal-100"><Bus size={30} /></div>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-200">{isParent ? 'Family transport' : 'School operations'}</p>
            <h1 className="mt-2 font-display text-3xl font-bold sm:text-4xl">{financeView ? 'Transport Finance Dashboard' : isParent ? 'Your child’s journey' : 'Transport control centre'}</h1>
            <p className="mt-3 max-w-2xl text-base leading-7 text-slate-200">
              {financeView
                ? 'Set and review transport fees, payments, invoices and balances.'
                : isParent
                ? 'Choose today’s travel plan, follow the bus and confirm safely when your child gets home.'
                : 'Manage buses, student lists, driver details and today’s live trip status in one place.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => { setFinanceView((value) => !value); setSelectedFinanceClass(''); setError(''); }} className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-[#155466] shadow-sm hover:bg-teal-50">{financeView ? <Bus size={17} /> : <WalletCards size={17} />}{financeView ? 'Transport operations' : 'Finance dashboard'}</button>
          {canManage && !financeView && <button type="button" onClick={() => { setEditingRoute(null); setShowBusForm((value) => !value); }} className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-[#155466] shadow-sm hover:bg-teal-50"><Plus size={17} /> Add bus</button>}
          <button type="button" onClick={() => { setRefreshing(true); void load(); if (financeView) void loadFinance(); }} className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-3 text-sm font-bold text-white hover:bg-white/15"><RefreshCw size={17} className={refreshing ? 'animate-spin' : ''} /> Refresh</button>
        </div>
      </div>
    </section>

    {error && <div role="alert" className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><X size={17} className="mt-0.5 shrink-0" /><p>{error}</p></div>}
    {notice && <div role="status" className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"><Check size={17} className="mt-0.5 shrink-0" /><p>{notice}</p></div>}

    {financeView ? renderFinanceDashboard() : canManage ? <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Metric title="Active buses" value={routes.filter((route) => route.isActive).length} icon={<Bus size={18} />} accent="cyan" />
        <Metric title="Using transport today" value={counts.onBus || 0} icon={<Users size={18} />} accent="blue" />
        <Metric title="Not using transport" value={counts.notUsing || 0} icon={<X size={18} />} accent="rose" />
        <Metric title="On the road" value={counts.onRoad || 0} icon={<Navigation size={18} />} accent="amber" />
        <Metric title="Safely home" value={counts.gethome || 0} icon={<ShieldCheck size={18} />} accent="emerald" />
      </div>

      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={busyKey === 'auto-assign'} onClick={autoAssign} className="inline-flex items-center gap-2 rounded-xl bg-[#147c8f] px-4 py-3 text-xs font-bold text-white shadow-sm hover:bg-[#106c7d] disabled:opacity-60"><Users size={16} /> Automatic add on bus</button>
        <button type="button" onClick={() => document.getElementById('transport-students')?.scrollIntoView({ behavior: 'smooth' })} className="inline-flex items-center gap-2 rounded-xl border border-cyan-200 bg-white px-4 py-3 text-xs font-bold text-cyan-900 hover:bg-cyan-50"><ClipboardList size={16} /> Manual add on bus</button>
        <button type="button" disabled={busyKey === 'ask'} onClick={askParents} className="inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-60"><Send size={15} /> Ask parents / send reminder</button>
      </div>

      {showBusForm && <form key={editingRoute?.id || 'new'} onSubmit={saveBus} className="rounded-3xl border border-cyan-100 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-700">{editingRoute ? 'Edit vehicle' : 'New vehicle'}</p><h2 className="mt-1 font-display text-lg font-bold text-slate-800">{editingRoute ? 'Update bus details' : 'Add a bus to your fleet'}</h2></div><button type="button" onClick={() => { setShowBusForm(false); setEditingRoute(null); }} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100" aria-label="Close form"><X size={18} /></button></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="Bus name"><input name="name" required maxLength="100" defaultValue={editingRoute?.name || ''} placeholder="e.g. Kigali route" /></Field>
          <Field label="Plate number"><input name="busNumber" required maxLength="40" defaultValue={editingRoute?.busNumber || ''} placeholder="e.g. RAB 123 A" /></Field>
          <Field label="Passenger capacity"><input name="capacity" required type="number" min="1" step="1" defaultValue={editingRoute?.capacity || ''} placeholder="Number of seats" /></Field>
          <Field label="Transport fee"><input name="fare" required type="number" min="0" step="100" defaultValue={editingRoute?.fare || '0'} placeholder="RWF" /></Field>
        </div>
        <div className="mt-4 flex justify-end"><button disabled={busyKey === 'bus-save'} className="rounded-xl bg-[#147c8f] px-5 py-3 text-xs font-bold text-white disabled:opacity-60">{editingRoute ? 'Save changes' : 'Save bus'}</button></div>
      </form>}

      <section className="space-y-4">
        <div className="flex items-end justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-700">Fleet & driver tracking</p><h2 className="mt-1 font-display text-xl font-bold text-slate-800">Your buses</h2></div><span className="text-xs text-slate-500">{routes.length} registered</span></div>
        {loading ? <Loading label={t.loading} /> : routes.length === 0
          ? <Empty icon={<Bus size={24} />} title="No buses added yet" text="Add your first bus to set its capacity, fare and driver information." />
          : <div className="grid gap-4 xl:grid-cols-2">{routes.map((route) => <article key={route.id} className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 p-5">
              <div className="flex items-start gap-3"><div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-cyan-50 text-cyan-800"><Bus size={21} /></div><div><p className="font-display text-lg font-bold text-slate-800">{route.name}</p><p className="mt-1 text-xs font-semibold text-slate-500">{route.busNumber} · {route.capacity} seats</p></div></div>
              <span className={`rounded-full px-3 py-1.5 text-[10px] font-bold ${route.isActive ? route.tripStartedAt ? 'bg-amber-100 text-amber-800' : 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{route.isActive ? route.tripStartedAt ? 'Trip started' : 'Active' : 'Out of service'}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 p-5 pb-3">
              <MiniStat label="Assigned" value={route.assignedCount || 0} />
              <MiniStat label="On bus today" value={route.todayOnBus || 0} />
              <MiniStat label="Fare" value={`${Number(route.fare || 0).toLocaleString()} RWF`} />
            </div>
            <div className="px-5 pb-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-50 p-3">
                <div className="flex min-w-0 items-center gap-2"><UserRound size={17} className="shrink-0 text-cyan-800" /><div className="min-w-0"><p className="truncate text-xs font-bold text-slate-800">{route.driverName || 'Driver not added'}</p><p className="mt-0.5 text-[11px] text-slate-500">{route.driverPhone || 'Add driver name and phone to start'}</p></div></div>
                <button type="button" onClick={() => setDriverRoute(driverRoute === route.id ? null : route.id)} className="text-[11px] font-bold text-cyan-800 hover:text-cyan-950">{route.driverName ? 'Edit driver info' : 'Add driver info'}</button>
              </div>
              {driverRoute === route.id && <form onSubmit={(event) => saveDriver(event, route)} className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Driver name"><input name="driverName" required maxLength="120" defaultValue={route.driverName || ''} placeholder="Full name" /></Field>
                <Field label="Driver phone"><input name="driverPhone" required maxLength="30" type="tel" defaultValue={route.driverPhone || ''} placeholder="+250 ..." /></Field>
                <button disabled={busyKey === `driver-${route.id}`} className="rounded-xl bg-[#147c8f] px-4 py-3 text-xs font-bold text-white sm:col-span-2">Save driver information</button>
              </form>}
            </div>
            <div className="space-y-3 border-t border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-700"><MapPin size={15} className="text-rose-500" /> GPS location</div>
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto]">
                <Field label="Latitude"><input type="number" step="any" min="-90" max="90" inputMode="decimal" value={gpsInputs[route.id]?.latitude ?? route.latitude ?? ''} onChange={(event) => setGpsInputs((current) => ({ ...current, [route.id]: { ...current[route.id], latitude: event.target.value } }))} placeholder="-1.9441" /></Field>
                <Field label="Longitude"><input type="number" step="any" min="-180" max="180" inputMode="decimal" value={gpsInputs[route.id]?.longitude ?? route.longitude ?? ''} onChange={(event) => setGpsInputs((current) => ({ ...current, [route.id]: { ...current[route.id], longitude: event.target.value } }))} placeholder="30.0619" /></Field>
                <button type="button" onClick={() => captureGps(route.id)} className="self-end rounded-xl border border-slate-200 px-3 py-3 text-[11px] font-bold text-slate-700 hover:bg-slate-50"><Navigation size={14} className="mr-1 inline" />Use GPS</button>
                <button type="button" disabled={busyKey === `gps-${route.id}`} onClick={() => saveGps(route)} className="self-end rounded-xl bg-slate-800 px-3 py-3 text-[11px] font-bold text-white disabled:opacity-60">Update</button>
              </div>
              {route.latitude != null && route.longitude != null && <MapPreview latitude={route.latitude} longitude={route.longitude} updatedAt={route.locationUpdatedAt} />}
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 p-4">
              <button type="button" onClick={() => { setEditingRoute(route); setShowBusForm(true); }} className="rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-50">Edit bus</button>
              {route.isActive && <button type="button" disabled={busyKey === `go-${route.id}`} onClick={() => startTrip(route)} className="rounded-lg bg-[#147c8f] px-4 py-2 text-[11px] font-bold text-white hover:bg-[#106c7d] disabled:opacity-60">Driver go</button>}
              {route.isActive && <button type="button" disabled={busyKey === `retire-${route.id}`} onClick={() => retireBus(route)} className="rounded-lg border border-rose-200 px-3 py-2 text-[11px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-60">Remove bus</button>}
            </div>
          </article>)}</div>}
      </section>

      <section id="transport-students" className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 p-5 sm:flex-row sm:items-end">
          <div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-700">Morning add</p><h2 className="mt-1 font-display text-xl font-bold text-slate-800">Student bus list</h2><p className="mt-1 text-xs text-slate-500">Mark Yes or X first. Manual assignment is available only for students marked Yes.</p></div>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a student or plate..." className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-xs outline-none focus:border-cyan-500 sm:max-w-xs" />
        </div>
        {loading ? <Loading label={t.loading} /> : <div className="divide-y divide-slate-100">
          {filteredStudents.map((student) => <article key={student.id} className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[1.4fr_auto_1.3fr_auto] lg:items-center">
            <div><p className="font-bold text-slate-800">{student.fullName}</p><p className="mt-1 text-[11px] text-slate-500">{student.className} · {student.admissionNumber}{student.parentNames ? ` · Parent: ${student.parentNames}` : ''}</p></div>
            <div><StatusPill status={student.tripStatus === 'on_road' ? 'on_road' : student.tripStatus === 'gethome' ? 'gethome' : student.morningStatus} /></div>
            <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
              <select aria-label={`Select bus for ${student.fullName}`} value={selectedRoutes[student.id] ?? student.routeId ?? student.assignedRouteId ?? ''} onChange={(event) => setSelectedRoutes((current) => ({ ...current, [student.id]: event.target.value }))} className="min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs">
                <option value="">Automatic bus allocation</option>{routes.filter((route) => route.isActive).map((route) => <option key={route.id} value={route.id}>{route.busNumber} · {route.name} ({route.availableCapacity} seats)</option>)}
              </select>
              <button type="button" disabled={busyKey === `morning-${student.id}`} onClick={() => setMorningStatus(student, 'on_bus')} className={`rounded-xl px-3 py-2.5 text-[11px] font-bold ${student.morningStatus === 'on_bus' ? 'bg-emerald-100 text-emerald-800' : 'border border-emerald-200 text-emerald-800 hover:bg-emerald-50'}`}>Yes · On bus</button>
              <button type="button" disabled={busyKey === `morning-${student.id}`} onClick={() => setMorningStatus(student, 'not_using')} className={`rounded-xl px-3 py-2.5 text-[11px] font-bold ${student.morningStatus === 'not_using' ? 'bg-rose-100 text-rose-800' : 'border border-rose-200 text-rose-800 hover:bg-rose-50'}`}>X · Not using</button>
            </div>
            <div className="flex flex-wrap items-center gap-2 lg:justify-end">
              {student.morningStatus === 'on_bus' && <button type="button" disabled={busyKey === `assign-${student.id}`} onClick={() => assignStudent(student)} className="rounded-xl bg-slate-800 px-3 py-2.5 text-[11px] font-bold text-white disabled:opacity-60">Manual add on bus</button>}
              {student.assignedRouteId && <button type="button" disabled={busyKey === `remove-${student.id}`} onClick={() => removeAssignment(student)} className="rounded-xl border border-rose-200 px-3 py-2.5 text-[11px] font-bold text-rose-700 hover:bg-rose-50">Remove</button>}
            </div>
          </article>)}
          {!filteredStudents.length && <Empty icon={<Users size={22} />} title="No students match" text="Try another search, or check that active students are registered for this school." />}
        </div>}
      </section>
    </> : isParent ? <>
      <section className="grid gap-3 sm:grid-cols-3">
        <Metric title="Linked children" value={students.length} icon={<Users size={18} />} accent="cyan" />
        <Metric title="Currently on road" value={students.filter((student) => student.tripStatus === 'on_road').length} icon={<Navigation size={18} />} accent="amber" />
        <Metric title="Safely home" value={students.filter((student) => student.tripStatus === 'gethome').length} icon={<ShieldCheck size={18} />} accent="emerald" />
      </section>
      <section className="space-y-4">
        <div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-700">Morning add</p><h2 className="mt-1 font-display text-xl font-bold text-slate-800">Today&apos;s travel plan</h2><p className="mt-1 text-xs text-slate-500">Tell the school whether each child will use the bus today.</p></div>
        {loading ? <Loading label={t.loading} /> : students.length === 0
          ? <Empty icon={<Users size={22} />} title="No linked students found" text="Contact your school to link your parent account to your child." />
          : <div className="grid gap-4 lg:grid-cols-2">{students.map((student) => <article key={student.id} className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3"><div><p className="font-display text-lg font-bold text-slate-800">{student.fullName}</p><p className="mt-1 text-xs text-slate-500">{student.className} · {student.admissionNumber}</p></div><StatusPill status={student.tripStatus === 'on_road' ? 'on_road' : student.tripStatus === 'gethome' ? 'gethome' : student.morningStatus} /></div>
            <div className="mt-4 rounded-2xl bg-slate-50 p-4">
              <label className="mb-2 block text-[10px] font-bold uppercase tracking-wide text-slate-500" htmlFor={`parent-bus-${student.id}`}>Bus / plate number</label>
              <select id={`parent-bus-${student.id}`} disabled={student.tripStatus !== 'waiting'} value={selectedRoutes[student.id] ?? student.routeId ?? student.assignedRouteId ?? ''} onChange={(event) => setSelectedRoutes((current) => ({ ...current, [student.id]: event.target.value }))} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs disabled:bg-slate-100">
                <option value="">Choose bus plate...</option>{routes.filter((route) => route.isActive).map((route) => <option key={route.id} value={route.id}>{route.busNumber} · {route.name}</option>)}
              </select>
              {student.busNumber && <p className="mt-2 text-[11px] text-slate-600">Assigned bus: <strong>{student.busNumber}</strong></p>}
            </div>
            {student.tripStatus === 'on_road' && <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4"><div className="flex items-center gap-2 text-xs font-bold text-amber-900"><Navigation size={15} /> Your child is on the road</div><p className="mt-2 text-xs text-amber-800">{student.driverName ? `Driver: ${student.driverName}` : 'Driver information is not available yet.'} {student.driverPhone ? <a className="inline-flex items-center gap-1 font-bold underline" href={`tel:${student.driverPhone}`}><Phone size={12} />{student.driverPhone}</a> : ''}</p>{student.latitude != null && student.longitude != null && <MapPreview latitude={student.latitude} longitude={student.longitude} updatedAt={student.locationUpdatedAt} />}</div>}
            {student.tripStatus === 'gethome' && <p className="mt-4 rounded-2xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">Arrival confirmed. Your child is marked safely home.</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" disabled={busyKey === `parent-morning-${student.id}` || student.tripStatus !== 'waiting'} onClick={() => setParentMorningStatus(student, 'on_bus')} className="flex-1 rounded-xl bg-[#147c8f] px-3 py-3 text-xs font-bold text-white hover:bg-[#106c7d] disabled:opacity-50">On bus today</button>
              <button type="button" disabled={busyKey === `parent-morning-${student.id}` || student.tripStatus !== 'waiting'} onClick={() => setParentMorningStatus(student, 'not_using')} className="flex-1 rounded-xl border border-slate-200 px-3 py-3 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Not using bus</button>
              {student.tripStatus === 'on_road' && <button type="button" disabled={busyKey === `arrival-${student.id}`} onClick={() => confirmArrival(student)} className="w-full rounded-xl bg-emerald-600 px-3 py-3 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60">My child got home</button>}
            </div>
          </article>)}</div>}
      </section>
    </> : <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="font-display text-xl font-bold text-slate-800">My school transport</h2>
      {loading ? <Loading label={t.loading} /> : students.map((student) => <div key={student.id} className="mt-4 rounded-2xl bg-slate-50 p-5"><p className="font-bold text-slate-800">{student.fullName}</p><p className="mt-2 text-sm text-slate-600">{student.busNumber ? `Bus ${student.busNumber} · ${student.driverName || 'Driver not listed'}` : 'No bus assigned.'}</p><div className="mt-3"><StatusPill status={student.tripStatus === 'on_road' ? 'on_road' : student.tripStatus === 'gethome' ? 'gethome' : student.morningStatus} /></div>{student.latitude != null && student.longitude != null && <MapPreview latitude={student.latitude} longitude={student.longitude} updatedAt={student.locationUpdatedAt} />}</div>)}
    </section>}
  </div>;
}

function Field({ label, children }) {
  const input = cloneElement(children, {
    className: `${children.props.className || ''} w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs font-medium normal-case tracking-normal text-slate-800 outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100`,
  });
  return <label className="block min-w-0 text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}<span className="mt-1.5 block">{input}</span></label>;
}

function Metric({ title, value, icon, accent }) {
  const colors = {
    cyan: 'bg-cyan-50 text-cyan-800',
    blue: 'bg-blue-50 text-blue-700',
    rose: 'bg-rose-50 text-rose-700',
    amber: 'bg-amber-50 text-amber-700',
    emerald: 'bg-emerald-50 text-emerald-700',
  };
  return <article className="transport-metric relative overflow-hidden rounded-2xl border border-cyan-100 bg-white p-5 shadow-sm transition hover:shadow-md sm:p-6"><span className="absolute inset-x-0 top-0 h-1 bg-cyan-700" /><div className="flex items-center gap-3"><div className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl ${colors[accent] || colors.cyan}`}>{icon}</div><div className="min-w-0"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">{title}</p><p className="mt-1 break-words text-2xl font-black text-[#17333d]">{value}</p></div></div></article>;
}

function MiniStat({ label, value }) {
  return <div className="rounded-xl bg-slate-50 p-3"><p className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{label}</p><p className="mt-1 truncate text-sm font-bold text-slate-800">{value}</p></div>;
}

function StatusPill({ status }) {
  const values = {
    on_bus: ['Using transport', 'bg-emerald-50 text-emerald-800'],
    not_using: ['Not using', 'bg-rose-50 text-rose-800'],
    not_reported: ['Not reported', 'bg-slate-100 text-slate-600'],
    waiting: ['Waiting', 'bg-slate-100 text-slate-600'],
    on_road: ['On road', 'bg-amber-100 text-amber-900'],
    gethome: ['Get home', 'bg-emerald-100 text-emerald-900'],
  };
  const [label, color] = values[status] || values.not_reported;
  return <span className={`inline-flex rounded-full px-3 py-1.5 text-[10px] font-bold ${color}`}>{label}</span>;
}

function MapPreview({ latitude, longitude, updatedAt }) {
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const delta = 0.006;
  const mapUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${lon - delta}%2C${lat - delta}%2C${lon + delta}%2C${lat + delta}&layer=mapnik&marker=${lat}%2C${lon}`;
  const externalUrl = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=16/${lat}/${lon}`;
  return <div className="mt-3 overflow-hidden rounded-2xl border border-slate-200">
    <iframe title={`Bus location ${lat}, ${lon}`} src={mapUrl} loading="lazy" className="h-44 w-full border-0" />
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-white px-3 py-2 text-[10px] text-slate-500"><span>{lat.toFixed(5)}, {lon.toFixed(5)}{updatedAt ? ` · Updated ${new Date(updatedAt).toLocaleTimeString()}` : ''}</span><a className="font-bold text-cyan-800 hover:underline" href={externalUrl} target="_blank" rel="noreferrer"><Route size={12} className="mr-1 inline" />Open map</a></div>
  </div>;
}

function Loading({ label }) {
  return <div className="grid min-h-32 place-items-center text-xs text-slate-400"><span className="inline-flex items-center gap-2"><RefreshCw size={15} className="animate-spin" />{label || 'Loading...'}</span></div>;
}

function Empty({ icon, title, text }) {
  return <div className="grid justify-items-center px-5 py-12 text-center"><div className="grid h-12 w-12 place-items-center rounded-2xl bg-slate-100 text-slate-500">{icon}</div><p className="mt-4 font-bold text-slate-700">{title}</p><p className="mt-1 max-w-md text-xs leading-5 text-slate-500">{text}</p></div>;
}

function FinanceTable({ columns, rows, empty }) {
  if (!rows.length) return <Empty icon={<FileText size={22} />} title="Nothing to show yet" text={empty} />;
  return <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
    <table className="w-full min-w-[640px] text-left text-xs">
      <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr>{columns.map(([key, label]) => <th key={key} className="px-4 py-3 font-bold">{label}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((row, index) => <tr key={row.rowKey ?? row.id ?? index} className="hover:bg-cyan-50/30">
          {columns.map(([key, _label, render]) => <td key={key} className="px-4 py-3 align-middle text-slate-600">{render ? render(row) : row[key] ?? '—'}</td>)}
        </tr>)}
      </tbody>
    </table>
  </div>;
}
