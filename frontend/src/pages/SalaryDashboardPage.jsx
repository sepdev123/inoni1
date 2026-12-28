import { useCallback, useEffect, useState } from 'react';
import { Banknote, Check, ChevronRight, FileText, LockKeyhole, Plus, RefreshCw, Users, Wallet, X } from 'lucide-react';
import api from '../lib/api';
import RichTextEditor from '../components/RichTextEditor';
import OverviewMetricCard from '../components/OverviewMetricCard';
import roleDisplayName from '../lib/roleDisplayName';

const money = (value) => `${Number(value || 0).toLocaleString()} RWF`;
const monthNow = () => new Date().toISOString().slice(0, 7);
const inputClass = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100';
const managerRoles = ['school_admin', 'school_director'];
const pages = [
    ['salary-dashboard', 'Payroll Overview'], ['salary-structure', 'Salary Structure'],
    ['salary-generate', 'Generate Payroll'], ['salary-savings', 'Savings & Deductions'],
    ['salary-taxes', 'Taxes & Deductions'], ['salary-approval', 'Approve Payroll'],
    ['salary-payments', 'Salary Payments'], ['salary-payslips', 'Payslips'],
    ['salary-reports', 'Payroll Reports'], ['salary-reclamations', 'Reclamations'],
];

export default function SalaryDashboardPage({ user, activePage, onNavigate }) {
    const [month, setMonth] = useState(monthNow());
    const [scheduledPaymentDate, setScheduledPaymentDate] = useState('');
    const [overview, setOverview] = useState({ totals: {}, byRole: [], recentRuns: [], history: [] });
    const [staff, setStaff] = useState([]);
    const [selectedRole, setSelectedRole] = useState('all');
    const [runs, setRuns] = useState([]);
    const [claims, setClaims] = useState([]);
    const [selectedIds, setSelectedIds] = useState([]);
    const [selectedStaff, setSelectedStaff] = useState(null);
    const [selectedRun, setSelectedRun] = useState(null);
    const [editingItemId, setEditingItemId] = useState(null);
    const [itemEditForm, setItemEditForm] = useState({});
    const [salaryForm, setSalaryForm] = useState({});
    const [claimDraft, setClaimDraft] = useState({ title: '', details: '', payrollRunId: '' });
    const [reviewComment, setReviewComment] = useState('');
    const [paymentReference, setPaymentReference] = useState('');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState(false);
    const isManager = managerRoles.includes(user?.role);
    const isAccountant = user?.role === 'accountant';
    const canViewReclamations = user?.role !== 'director_of_discipline';
    const view = pages.some(([id]) => id === activePage) ? activePage : 'salary-dashboard';

    const loadData = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const [overviewResponse, runResponse, staffResponse, claimResponse] = await Promise.all([
                api.get('/payroll/overview', { params: { month } }),
                api.get('/payroll/runs'),
                isManager || isAccountant ? api.get('/payroll/staff') : Promise.resolve({ data: { staff: [] } }),
                canViewReclamations ? api.get('/payroll/reclamations') : Promise.resolve({ data: { reclamations: [] } }),
            ]);
            setOverview(overviewResponse.data);
            setRuns(runResponse.data.runs || []);
            setStaff(staffResponse.data.staff || []);
            setClaims(claimResponse.data.reclamations || []);
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to load payroll data.');
        } finally { setLoading(false); }
    }, [month, isManager, isAccountant, canViewReclamations]);

    useEffect(() => { void Promise.resolve().then(loadData); }, [activePage, loadData]);

    const openSalaryForm = (employee) => {
        setSelectedStaff(employee);
        setSalaryForm({
            baseSalary: employee.baseSalary || '', allowances: employee.allowances || '',
            savingsEnabled: Boolean(employee.savingsEnabled), savingsAmount: employee.savingsAmount || '',
            manualDeduction: employee.manualDeduction || '', deductionReason: employee.deductionReason || '',
            taxableAllowances: employee.taxableAllowances || '0', taxRelief: employee.taxRelief || '0',
            pensionableAllowances: employee.pensionableAllowances || '0', hazardAllowances: employee.hazardAllowances || '0',
            maternityEnabled: Boolean(employee.maternityEnabled), maternityAllowances: employee.maternityAllowances || '0',
            medicalEnabled: Boolean(employee.medicalEnabled), medicalAllowances: employee.medicalAllowances || '0',
            medicalEmployeeRate: employee.medicalEmployeeRate || '0', medicalEmployerRate: employee.medicalEmployerRate || '0',
            cbhiEnabled: Boolean(employee.cbhiEnabled), cbhiAllowances: employee.cbhiAllowances || '0',
            cbhiEmployeeRate: employee.cbhiEmployeeRate || '0', cbhiEmployerRate: employee.cbhiEmployerRate || '0',
            paymentFrequency: employee.paymentFrequency || 'monthly', paymentDay: employee.paymentDay || 1,
            payoutRail: employee.payoutRail || 'bk',
            bankName: employee.bankName || '', bankAccountName: employee.bankAccountName || '', bankAccountNumber: '',
        });
    };

    async function saveSalary(event) {
        event.preventDefault();
        if (!selectedStaff) return;
        setBusy(true); setError(''); setNotice('');
        try {
            await api.put(`/payroll/staff/${selectedStaff.id}`, salaryForm);
            setSelectedStaff(null); setNotice(`Salary settings saved for ${selectedStaff.fullName}.`); await loadData();
        } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to save salary settings.'); }
        finally { setBusy(false); }
    }

    async function generatePayroll() {
        setBusy(true); setError(''); setNotice('');
        try {
            const { data } = await api.post('/payroll/runs', { periodMonth: month, userIds: selectedIds, scheduledPaymentDate: scheduledPaymentDate || undefined });
            setNotice(`Payroll draft created for ${data.staffCount} staff members.`); setSelectedIds([]); await loadData();
            onNavigate('salary-generate');
        } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to create payroll.'); }
        finally { setBusy(false); }
    }

    async function openRun(run) {
        setError('');
        try { const { data } = await api.get(`/payroll/runs/${run.id}`); setSelectedRun(data); setPaymentReference(''); setReviewComment(''); setEditingItemId(null); }
        catch (requestError) { setError(requestError.response?.data?.error || 'Unable to load payroll details.'); }
    }

    async function submitUatPayout(item) {
        if (!selectedRun?.run?.id || !window.confirm(
            `Send one KitovuPay UAT test payout of ${money(item.net)} to ${item.fullName} via ${String(item.payoutRail || 'bk').toUpperCase()}? This is a sandbox request, not a confirmed salary payment.`,
        )) return;
        setBusy(true); setError(''); setNotice('');
        try {
            const { data } = await api.post(`/payroll/runs/${selectedRun.run.id}/items/${item.id}/uat-payout`);
            setNotice(data.message || 'KitovuPay UAT payout request submitted.');
            await loadData();
            await openRun({ id: selectedRun.run.id });
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to submit the KitovuPay UAT payout.');
        } finally { setBusy(false); }
    }

    async function refreshUatPayout(item) {
        if (!selectedRun?.run?.id) return;
        setBusy(true); setError(''); setNotice('');
        try {
            const { data } = await api.get(`/payroll/runs/${selectedRun.run.id}/items/${item.id}/uat-payout-status`);
            setNotice(data.message || `KitovuPay UAT status: ${data.status}.`);
            await loadData();
            await openRun({ id: selectedRun.run.id });
        } catch (requestError) {
            setError(requestError.response?.data?.error || 'Unable to check the KitovuPay UAT payout status.');
        } finally { setBusy(false); }
    }

    async function saveRunItem(event) {
        event.preventDefault();
        if (!selectedRun?.run?.id || !editingItemId) return;
        setBusy(true); setError('');
        try {
            await api.patch(`/payroll/runs/${selectedRun.run.id}/items/${editingItemId}`, itemEditForm);
            setNotice('Payroll item updated.'); await openRun({ id: selectedRun.run.id }); await loadData();
        } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to edit payroll item.'); }
        finally { setBusy(false); }
    }

    async function removeRunItem(item) {
        if (!selectedRun?.run?.id || !window.confirm(`Remove ${item.fullName} from this draft payroll?`)) return;
        setBusy(true); setError('');
        try {
            await api.delete(`/payroll/runs/${selectedRun.run.id}/items/${item.id}`);
            setNotice(`${item.fullName} removed from the draft.`); await openRun({ id: selectedRun.run.id }); await loadData();
        } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to remove the staff member.'); }
        finally { setBusy(false); }
    }

    async function downloadPayslip(runId) {
        try {
            const { data } = await api.get(`/payroll/runs/${runId}/payslip`, { responseType: 'blob' });
            const url = URL.createObjectURL(data);
            const link = document.createElement('a');
            link.href = url; link.download = `FKAMS-payslip-${String(runId)}.pdf`; link.click(); URL.revokeObjectURL(url);
        } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to download payslip.'); }
    }

    async function downloadPaymentExport(runId) {
        try {
            const { data } = await api.get(`/payroll/runs/${runId}/payment-export`, { responseType: 'blob' });
            const url = URL.createObjectURL(data);
            const link = document.createElement('a');
            link.href = url; link.download = `FKAMS-payroll-${String(selectedRun?.run?.periodMonth || '').slice(0, 7)}.csv`; link.click(); URL.revokeObjectURL(url);
        } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to export bank payment file.'); }
    }

    function toggleRoleSelection(role) {
        const roleIds = staff.filter((item) => item.salaryConfigured && item.role === role).map((item) => item.id);
        setSelectedIds((current) => roleIds.every((id) => current.includes(id))
            ? current.filter((id) => !roleIds.includes(id))
            : [...new Set([...current, ...roleIds])]);
    }

    async function updateRun(action, body = {}) {
        if (!selectedRun?.run?.id) return;
        setBusy(true); setError(''); setNotice('');
        try {
            const endpoint = action === 'request' ? 'request' : action === 'pay' ? 'pay' : 'decision';
            await api.post(`/payroll/runs/${selectedRun.run.id}/${endpoint}`, body);
            setSelectedRun(null); setNotice(action === 'pay' ? 'Payment reference recorded.' : action === 'request' ? 'Payroll sent for approval.' : 'Payroll review saved.'); await loadData();
        } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to update payroll.'); }
        finally { setBusy(false); }
    }

    async function submitReclamation(event) {
        event.preventDefault(); setBusy(true); setError(''); setNotice('');
        try {
            await api.post('/payroll/reclamations', { ...claimDraft, payrollRunId: claimDraft.payrollRunId || null });
            setClaimDraft({ title: '', details: '', payrollRunId: '' }); setNotice('Salary reclamation submitted.'); await loadData();
        } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to submit reclamation.'); }
        finally { setBusy(false); }
    }

    async function updateReclamation(claim, status) {
        const comment = window.prompt('Review comment (optional):', claim.reviewerComment || '');
        if (comment === null) return;
        try {
            await api.patch(`/payroll/reclamations/${claim.id}`, { status, comment });
            setNotice('Reclamation updated.'); await loadData();
        } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to update reclamation.'); }
    }

    const maxRoleTotal = Math.max(1, ...(overview.byRole || []).map((item) => Number(item.net_total || 0)));
    const approvedRuns = runs.filter((run) => run.status === 'approved');
    const pendingRuns = runs.filter((run) => run.status === 'requested');
    const ownHistory = overview.history || [];
    const paymentDateReached = !selectedRun?.run?.scheduledPaymentDate
        || String(selectedRun.run.scheduledPaymentDate).slice(0, 10) <= new Date().toISOString().slice(0, 10);

    return <main className="mx-auto w-full max-w-7xl space-y-5 px-4 py-5 sm:px-7">
        <header className="inoni-page-heading flex flex-wrap items-center justify-between gap-4 rounded-2xl p-4 sm:p-5">
            <div><p className="inoni-page-heading-eyebrow">Salary workspace</p><h1 className="inoni-page-heading-title font-display">{pages.find(([id]) => id === view)?.[1]}</h1><p className="inoni-page-heading-description">Payroll, savings and employee salary records.</p></div>
            <label className="text-xs font-semibold text-white">Payroll period<input type="month" value={month} onChange={(event) => { setMonth(event.target.value); setScheduledPaymentDate(''); }} className="ml-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700" /></label>
        </header>

        {(error || notice) && <div role={error ? 'alert' : 'status'} className={`flex items-center justify-between rounded-lg border px-4 py-3 text-sm ${error ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}><span>{error || notice}</span><button type="button" aria-label="Dismiss message" onClick={() => { setError(''); setNotice(''); }}><X size={16} /></button></div>}

        {view === 'salary-dashboard' && (isManager || isAccountant) && <>
            <section className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
                <Metric label="Net salary paid" value={money(overview.totals?.net_total)} icon={Wallet} tone="teal" />
                <Metric label="Gross payroll" value={money(overview.totals?.gross_total)} icon={Banknote} tone="blue" />
                <Metric label="Staff paid" value={Number(overview.totals?.staff_count || 0).toLocaleString()} icon={Users} tone="green" />
                <Metric label="Savings withheld" value={money(overview.totals?.savings_total)} icon={LockKeyhole} tone="amber" />
                <Metric label="PAYE withheld" value={money(overview.totals?.paye_total)} icon={Banknote} tone="amber" />
                <Metric label="Employer contributions" value={money(overview.totals?.employer_contributions_total)} icon={Banknote} tone="blue" />
            </section>
            <section className="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
                <Panel title="Payroll by role"><div className="space-y-4">{(overview.byRole || []).map((row) => <div key={row.role}><div className="mb-1 flex justify-between text-xs"><span className="capitalize font-semibold text-slate-700">{roleDisplayName(row.role)}</span><span className="text-slate-500">{money(row.net_total)}</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-teal-600" style={{ width: `${Math.max(3, (Number(row.net_total || 0) / maxRoleTotal) * 100)}%` }} /></div></div>)}{!overview.byRole?.length && <Empty>No paid payroll for this month.</Empty>}</div></Panel>
                <Panel title="Recent payroll runs"><RunTable runs={overview.recentRuns || []} onOpen={(run) => void openRun(run)} /></Panel>
            </section>
            <section className="flex justify-end"><button type="button" onClick={() => void loadData()} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600"><RefreshCw size={14} />Refresh</button></section>
        </>}

        {view === 'salary-structure' && isManager && <>
            <Panel title="Salary structure" action={<span className="text-xs text-slate-500">Base salary, allowances and optional savings per staff member</span>}>
                <RoleCards staff={staff} selectedRole={selectedRole} onSelect={setSelectedRole} />
                <StaffTable staff={selectedRole === 'all' ? staff : staff.filter((item) => item.role === selectedRole)} onSetSalary={openSalaryForm} showSetSalary />
            </Panel>
            {selectedStaff && <Modal title={`Set salary · ${selectedStaff.fullName}`} onClose={() => setSelectedStaff(null)}>
                <form onSubmit={saveSalary} className="grid gap-4 sm:grid-cols-2">
                    <FormField label="Base salary (RWF)" type="number" min="0" step="0.01" required value={salaryForm.baseSalary} onChange={(value) => setSalaryForm({ ...salaryForm, baseSalary: value })} />
                    <FormField label="Allowances (RWF)" type="number" min="0" step="0.01" value={salaryForm.allowances} onChange={(value) => setSalaryForm({ ...salaryForm, allowances: value })} />
                    <p className="sm:col-span-2 border-b border-slate-100 pb-2 text-xs font-bold uppercase tracking-wide text-slate-600">PAYE and statutory contribution bases</p>
                    <FormField label="Taxable allowance portion (RWF)" type="number" min="0" step="0.01" value={salaryForm.taxableAllowances} onChange={(value) => setSalaryForm({ ...salaryForm, taxableAllowances: value })} />
                    <FormField label="Approved monthly PAYE relief (RWF)" type="number" min="0" step="0.01" value={salaryForm.taxRelief} onChange={(value) => setSalaryForm({ ...salaryForm, taxRelief: value })} />
                    <FormField label="Pensionable allowance portion (RWF)" type="number" min="0" step="0.01" value={salaryForm.pensionableAllowances} onChange={(value) => setSalaryForm({ ...salaryForm, pensionableAllowances: value })} />
                    <FormField label="Occupational-hazards allowance portion (RWF)" type="number" min="0" step="0.01" value={salaryForm.hazardAllowances} onChange={(value) => setSalaryForm({ ...salaryForm, hazardAllowances: value })} />
                    <label className="flex items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={salaryForm.maternityEnabled} onChange={(event) => setSalaryForm({ ...salaryForm, maternityEnabled: event.target.checked })} />Maternity contribution applies</label>
                    <FormField label="Maternity contribution allowance base (RWF)" type="number" min="0" step="0.01" value={salaryForm.maternityAllowances} onChange={(value) => setSalaryForm({ ...salaryForm, maternityAllowances: value })} />
                    <p className="sm:col-span-2 border-b border-slate-100 pb-2 text-xs font-bold uppercase tracking-wide text-slate-600">Optional enrolled coverage · not universal</p>
                    <label className="flex items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={salaryForm.medicalEnabled} onChange={(event) => setSalaryForm({ ...salaryForm, medicalEnabled: event.target.checked })} />Enrolled in medical/RAMA scheme</label>
                    <FormField label="Medical/RAMA allowance base (RWF)" type="number" min="0" step="0.01" value={salaryForm.medicalAllowances} onChange={(value) => setSalaryForm({ ...salaryForm, medicalAllowances: value })} />
                    <FormField label="Medical employee rate (%)" type="number" min="0" max="100" step="0.01" value={salaryForm.medicalEmployeeRate} onChange={(value) => setSalaryForm({ ...salaryForm, medicalEmployeeRate: value })} />
                    <FormField label="Medical employer rate (%)" type="number" min="0" max="100" step="0.01" value={salaryForm.medicalEmployerRate} onChange={(value) => setSalaryForm({ ...salaryForm, medicalEmployerRate: value })} />
                    <label className="flex items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={salaryForm.cbhiEnabled} onChange={(event) => setSalaryForm({ ...salaryForm, cbhiEnabled: event.target.checked })} />CBHI/other coverage applies</label>
                    <FormField label="CBHI/other allowance base (RWF)" type="number" min="0" step="0.01" value={salaryForm.cbhiAllowances} onChange={(value) => setSalaryForm({ ...salaryForm, cbhiAllowances: value })} />
                    <FormField label="CBHI employee rate (%)" type="number" min="0" max="100" step="0.01" value={salaryForm.cbhiEmployeeRate} onChange={(value) => setSalaryForm({ ...salaryForm, cbhiEmployeeRate: value })} />
                    <FormField label="CBHI employer rate (%)" type="number" min="0" max="100" step="0.01" value={salaryForm.cbhiEmployerRate} onChange={(value) => setSalaryForm({ ...salaryForm, cbhiEmployerRate: value })} />
                    <label className="flex items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" checked={salaryForm.savingsEnabled} onChange={(event) => setSalaryForm({ ...salaryForm, savingsEnabled: event.target.checked })} />Enable savings deduction</label>
                    <FormField label="Savings amount (RWF)" type="number" min="0" step="0.01" value={salaryForm.savingsAmount} onChange={(value) => setSalaryForm({ ...salaryForm, savingsAmount: value })} />
                    <FormField label="Other manual deduction (RWF)" type="number" min="0" step="0.01" value={salaryForm.manualDeduction} onChange={(value) => setSalaryForm({ ...salaryForm, manualDeduction: value })} />
                    <FormField label="Deduction reason" value={salaryForm.deductionReason} onChange={(value) => setSalaryForm({ ...salaryForm, deductionReason: value })} />
                    <label className="text-xs font-semibold text-slate-600">Payout rail<select value={salaryForm.payoutRail || 'bk'} onChange={(event) => setSalaryForm({ ...salaryForm, payoutRail: event.target.value })} className={`${inputClass} mt-1`}><option value="bk">Bank of Kigali</option><option value="mtn">MTN Mobile Money</option><option value="airtel">Airtel Money</option></select></label>
                    {(salaryForm.payoutRail || 'bk') === 'bk' && <FormField label="Bank (UAT payouts support Bank of Kigali)" value={salaryForm.bankName} onChange={(value) => setSalaryForm({ ...salaryForm, bankName: value })} />}
                    <FormField label="Account holder" value={salaryForm.bankAccountName} onChange={(value) => setSalaryForm({ ...salaryForm, bankAccountName: value })} />
                    <FormField label={selectedStaff.bankAccountLast4 ? `New ${salaryForm.payoutRail === 'bk' ? 'account' : 'phone'} number (current ending ${selectedStaff.bankAccountLast4})` : salaryForm.payoutRail === 'bk' ? 'Bank account number' : 'Rwanda Mobile Money phone number'} inputMode="text" value={salaryForm.bankAccountNumber} onChange={(value) => setSalaryForm({ ...salaryForm, bankAccountNumber: value })} />
                    <label className="text-xs font-semibold text-slate-600">Pay frequency<select value="monthly" disabled className={`${inputClass} mt-1`}><option value="monthly">Monthly</option></select></label>
                    <FormField label="Pay day of month (1–28)" type="number" min="1" max="28" value={salaryForm.paymentDay} onChange={(value) => setSalaryForm({ ...salaryForm, paymentDay: value })} />
                    <p className="sm:col-span-2 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">PAYE uses base salary + the taxable allowance portion − approved relief. Pension uses base salary + pensionable allowances. Enter only legally applicable bases; confirm current RRA/RSSB rules before production. Mandatory pension is 6% employee + 6% employer; occupational hazards 2% employer. Maternity and optional medical/CBHI apply only when enabled here. Employer costs never reduce employee net pay.</p>
                    <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" onClick={() => setSelectedStaff(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm">Cancel</button><button disabled={busy} className="rounded-lg bg-teal-800 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save salary'}</button></div>
                </form>
            </Modal>}
        </>}

        {view === 'salary-generate' && isAccountant && <>
            <Panel title="Generate payroll" action={<button type="button" disabled={busy || !staff.some((item) => item.salaryConfigured)} onClick={() => void generatePayroll()} className="inline-flex items-center gap-2 rounded-lg bg-teal-800 px-3 py-2 text-xs font-bold text-white disabled:opacity-40"><Plus size={14} />Generate draft</button>}>
                <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"><p className="text-xs text-slate-500">Select staff to include, or leave all unchecked to include every active staff member with saved salary settings. If selected staff have different pay days, choose a payment date. The platform fee is separate from other deductions but reduces net pay.</p><label className="text-xs font-semibold text-slate-600">Scheduled payment date<input type="date" value={scheduledPaymentDate} onChange={(event) => setScheduledPaymentDate(event.target.value)} className="mt-1 block rounded-lg border border-slate-200 px-3 py-2 text-sm" /></label></div>
                <div className="mb-3 flex flex-wrap gap-2"><button type="button" onClick={() => setSelectedIds(staff.filter((item) => item.salaryConfigured).map((item) => item.id))} className="rounded-md border border-slate-200 px-2.5 py-1.5 text-[10px] font-bold text-slate-700">Select all staff</button>{[...new Set(staff.filter((item) => item.salaryConfigured).map((item) => item.role))].map((role) => <button key={role} type="button" onClick={() => toggleRoleSelection(role)} className="rounded-md border border-teal-200 px-2.5 py-1.5 text-[10px] font-bold capitalize text-teal-800">Select {roleDisplayName(role)}</button>)}</div>
                <StaffTable staff={staff.filter((item) => item.salaryConfigured)} selectedIds={selectedIds} onSelect={(id) => setSelectedIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id])} selectable />
                <div className="mt-4 border-t border-slate-100 pt-4"><h3 className="mb-2 text-sm font-bold text-slate-800">Drafts and requests</h3><RunTable runs={runs} onOpen={(run) => void openRun(run)} /></div>
            </Panel>
        </>}

        {view === 'salary-savings' && isManager && <Panel title="Savings & deductions">
            <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">PAYE, employee pension and enabled maternity/medical/CBHI contributions are calculated from each employee’s saved bases. Employer pension, occupational-hazards and enabled employer contributions are tracked separately and never deducted from take-home pay. Savings and other deductions require per-employee settings.</p>
            <RoleCards staff={staff} selectedRole={selectedRole} onSelect={setSelectedRole} />
            <StaffTable staff={selectedRole === 'all' ? staff : staff.filter((item) => item.role === selectedRole)} onSetSalary={openSalaryForm} showSetSalary />
        </Panel>}

        {view === 'salary-taxes' && (isManager || isAccountant) && <Panel title="Taxes & deductions">
            <div className="grid gap-4 md:grid-cols-2"><div className="rounded-lg border border-amber-200 bg-amber-50 p-4"><h3 className="font-bold text-amber-950">PAYE · monthly progressive</h3><p className="mt-2 text-xs leading-5 text-amber-900">The supplied brackets apply to configured taxable employment income: 0% up to 60,000 RWF, then 10%, 20%, and 30% by bracket. Set taxable allowances and legally permitted relief per employee; this is not calculated from net salary.</p></div><div className="rounded-lg border border-cyan-200 bg-cyan-50 p-4"><h3 className="font-bold text-cyan-950">RSSB and coverage</h3><p className="mt-2 text-xs leading-5 text-cyan-900">Pension is 6% employee + 6% employer; hazards are 2% employer; maternity is 0.3% each when enabled. RAMA/medical and CBHI are optional per employee, with configurable rates/bases. Employer portions are separate and do not reduce net pay.</p></div></div>
            <p className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs leading-5 text-rose-900">Before go-live, verify effective rules, contribution bases, exemptions/reliefs, coverage and rounding with RRA/RSSB. Additional-employment and casual-worker tax cases are not handled by this standard monthly calculation.</p>
            <div className="mt-5"><StaffTable staff={staff} onSetSalary={openSalaryForm} showSetSalary /></div>
        </Panel>}

        {view === 'salary-approval' && isManager && <Panel title="Payroll requests awaiting approval"><RunTable runs={pendingRuns} onOpen={(run) => void openRun(run)} emptyLabel="No payroll requests are waiting for approval." /></Panel>}

        {view === 'salary-payments' && isAccountant && <Panel title="Approved payroll · KitovuPay UAT tests"><p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">UAT payout buttons send one sandbox test request per staff member. UAT approval does not mean salary was paid and never marks payroll paid. Production salary transfers still require a separately verified payment process.</p><RunTable runs={approvedRuns} onOpen={(run) => void openRun(run)} emptyLabel="No approved payroll is ready for UAT testing." /></Panel>}

        {view === 'salary-payslips' && <Panel title={isManager || isAccountant ? 'Payroll records' : 'My payslips'}>
            {isManager || isAccountant ? <RunTable runs={runs} onOpen={(run) => void openRun(run)} /> : <EmployeeHistory rows={ownHistory} onDownload={downloadPayslip} hasError={Boolean(error)} />}
        </Panel>}

        {view === 'salary-reports' && (isManager || isAccountant) && <>
            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5"><Metric label="Gross payroll" value={money(overview.totals?.gross_total)} icon={Banknote} tone="blue" /><Metric label="Net paid" value={money(overview.totals?.net_total)} icon={Wallet} tone="teal" /><Metric label="PAYE withheld" value={money(overview.totals?.paye_total)} icon={Banknote} tone="amber" /><Metric label="Employee contributions" value={money(overview.totals?.employee_contributions_total)} icon={LockKeyhole} tone="green" /><Metric label="Employer contributions" value={money(overview.totals?.employer_contributions_total)} icon={Banknote} tone="blue" /></section>
            <Panel title="Role totals"><RoleTable rows={overview.byRole || []} /></Panel><Panel title="Run history"><RunTable runs={runs} onOpen={(run) => void openRun(run)} /></Panel>
        </>}

        {view === 'salary-reclamations' && <section className="grid gap-5 lg:grid-cols-[0.8fr_1.2fr]">
            <Panel title="Submit salary reclamation"><form onSubmit={submitReclamation} className="space-y-3"><FormField label="Title" required value={claimDraft.title} onChange={(value) => setClaimDraft({ ...claimDraft, title: value })} /><label className="block text-xs font-semibold text-slate-600">Payslip (optional)<select value={claimDraft.payrollRunId} onChange={(event) => setClaimDraft({ ...claimDraft, payrollRunId: event.target.value })} className={`${inputClass} mt-1`}><option value="">General question</option>{runs.filter((run) => run.status === 'paid').map((run) => <option key={run.id} value={run.id}>{String(run.periodMonth).slice(0, 7)}</option>)}</select></label><RichTextEditor label="Reclamation details" value={claimDraft.details} onChange={(details) => setClaimDraft({ ...claimDraft, details })} minHeight={190} /><button disabled={busy} className="rounded-lg bg-teal-800 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">Submit reclamation</button></form></Panel>
            <Panel title={isManager ? 'Staff salary reclamations' : 'My reclamations'}><ClaimTable claims={claims} canReview={isManager} onReview={updateReclamation} /></Panel>
        </section>}

        {selectedRun && <Modal title={`Payroll · ${String(selectedRun.run.periodMonth).slice(0, 7)} · Pay ${String(selectedRun.run.scheduledPaymentDate || '').slice(0, 10)}`} onClose={() => setSelectedRun(null)} wide>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><Status value={selectedRun.run.status} /><p className="text-xs text-slate-500">Gross {money(sum(selectedRun.items, 'gross'))} · PAYE {money(sum(selectedRun.items, 'paye'))} · Employee contributions {money(sumEmployeeContributions(selectedRun.items))} · Employer contributions {money(sumEmployerContributions(selectedRun.items))} · Net {money(sum(selectedRun.items, 'net'))}</p></div>
            <div className="max-h-[55vh] overflow-auto"><table className="w-full min-w-[1100px] text-left text-xs"><thead className="sticky top-0 bg-slate-50 text-slate-500"><tr>{['Staff', 'Role', 'Gross', 'Savings', 'Other deduction', 'PAYE', 'Employee contributions', 'Employer contributions', 'Platform fee', 'Net', 'Payout destination', ...(isAccountant && ['draft', 'rejected'].includes(selectedRun.run.status) ? ['Actions'] : [])].map((label) => <th key={label} className="p-2.5">{label}</th>)}</tr></thead><tbody>{selectedRun.items.map((item) => <><tr key={item.id} className="border-t border-slate-100"><td className="p-2.5 font-semibold">{item.fullName}</td><td className="p-2.5 capitalize">{roleDisplayName(item.role)}</td><td className="p-2.5">{money(item.gross)}</td><td className="p-2.5">{money(item.savings)}</td><td className="p-2.5">{money(item.deduction)}</td><td className="p-2.5">{money(item.paye)}</td><td className="p-2.5">{money(sumEmployeeContributions([item]))}</td><td className="p-2.5">{money(sumEmployerContributions([item]))}</td><td className="p-2.5">{money(item.platformFee)}</td><td className="p-2.5 font-bold">{money(item.net)}</td><td className="p-2.5">{item.bankName || 'Not set'} · {String(item.payoutRail || 'bk').toUpperCase()} {item.bankAccountLast4 ? `····${item.bankAccountLast4}` : ''}{item.bankAccountNumber && <span className="block text-[10px] text-teal-800">Account: {item.bankAccountNumber}</span>}{item.payoutStatus && <span className="mt-1 block text-[10px] font-semibold text-slate-600">UAT: {item.payoutStatus.replaceAll('_', ' ')}{item.payoutFailureReason ? ` · ${item.payoutFailureReason}` : ''}</span>}{isAccountant && selectedRun.run.status === 'approved' && paymentDateReached && (item.payoutStatus === 'approved_uat' ? <span className="mt-1 block text-[10px] font-bold text-emerald-700">UAT approved · salary not marked paid</span> : ['submitting', 'pending', 'review_required'].includes(item.payoutStatus) ? <button type="button" disabled={busy} onClick={() => void refreshUatPayout(item)} className="mt-1 block font-bold text-cyan-800 disabled:opacity-50">Check UAT status</button> : <button type="button" disabled={busy} onClick={() => void submitUatPayout(item)} className="mt-1 block font-bold text-cyan-800 disabled:opacity-50">Send UAT test payout</button>)}</td>{isAccountant && ['draft', 'rejected'].includes(selectedRun.run.status) && <td className="flex gap-2 p-2.5"><button type="button" onClick={() => { setEditingItemId(item.id); setItemEditForm({ salary: item.salary, allowances: item.allowances, savings: item.savings, deduction: item.deduction }); }} className="font-bold text-teal-800">Edit</button><button type="button" onClick={() => void removeRunItem(item)} className="font-bold text-rose-700">Remove</button></td>}</tr>{editingItemId === item.id && <tr key={`${item.id}-edit`}><td colSpan={12} className="bg-slate-50 p-3"><form onSubmit={saveRunItem} className="grid gap-2 sm:grid-cols-4"><FormField label="Base salary" type="number" min="0" step="0.01" value={itemEditForm.salary} onChange={(value) => setItemEditForm({ ...itemEditForm, salary: value })} /><FormField label="Allowances" type="number" min="0" step="0.01" value={itemEditForm.allowances} onChange={(value) => setItemEditForm({ ...itemEditForm, allowances: value })} /><FormField label="Savings" type="number" min="0" step="0.01" value={itemEditForm.savings} onChange={(value) => setItemEditForm({ ...itemEditForm, savings: value })} /><FormField label="Other deduction" type="number" min="0" step="0.01" value={itemEditForm.deduction} onChange={(value) => setItemEditForm({ ...itemEditForm, deduction: value })} /><div className="flex justify-end gap-2 sm:col-span-4"><button type="button" onClick={() => setEditingItemId(null)} className="rounded-md border border-slate-200 px-3 py-2">Cancel</button><button disabled={busy} className="rounded-md bg-teal-800 px-3 py-2 font-bold text-white">Save item</button></div></form></td></tr>}</>)}</tbody></table></div>
            {isManager && selectedRun.run.status === 'requested' && <div className="mt-4 space-y-3 border-t border-slate-200 pt-4"><label className="block text-xs font-semibold text-slate-600">Approval comment<textarea rows={2} value={reviewComment} onChange={(event) => setReviewComment(event.target.value)} className={`${inputClass} mt-1`} /></label><div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={() => void updateRun('decision', { decision: 'rejected', comment: reviewComment })} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700">Reject</button><button type="button" disabled={busy} onClick={() => void updateRun('decision', { decision: 'approved', comment: reviewComment })} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white"><Check size={14} />Approve payroll</button></div></div>}
            {isAccountant && selectedRun.run.status === 'draft' && <div className="mt-4 flex justify-end border-t border-slate-200 pt-4"><button type="button" disabled={busy} onClick={() => void updateRun('request')} className="rounded-lg bg-teal-800 px-4 py-2 text-xs font-bold text-white">Request approval</button></div>}
            {isAccountant && selectedRun.run.status === 'approved' && <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-slate-200 pt-4">{selectedRun.items.every((item) => item.payoutRail === 'bk') ? <button type="button" onClick={() => void downloadPaymentExport(selectedRun.run.id)} className="rounded-lg border border-teal-200 px-3 py-2.5 text-xs font-bold text-teal-800">Download Bank of Kigali payment file</button> : <p className="text-xs text-amber-700">Bank payment export is available only when every employee uses the Bank of Kigali rail.</p>}<form onSubmit={(event) => { event.preventDefault(); void updateRun('pay', { paymentReference }); }} className="flex min-w-64 flex-1 flex-wrap items-end gap-3"><label className="min-w-48 flex-1 text-xs font-semibold text-slate-600">Verified transfer/payment reference<input required value={paymentReference} onChange={(event) => setPaymentReference(event.target.value)} className={`${inputClass} mt-1`} /></label>{!paymentDateReached && <p className="text-xs text-amber-700">Payment becomes available on the scheduled pay date.</p>}<button disabled={busy || !paymentDateReached} className="rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">Record verified payment</button></form></div>}
        </Modal>}

        {loading && <div className="flex items-center justify-center gap-2 py-5 text-xs text-slate-500"><RefreshCw size={14} className="animate-spin" />Loading payroll…</div>}
    </main>;
}

function sum(rows, key) { return rows.reduce((total, row) => total + Number(row[key] || 0), 0); }
function sumEmployeeContributions(rows) { return sum(rows, 'employeePension') + sum(rows, 'employeeMaternity') + sum(rows, 'employeeMedical') + sum(rows, 'employeeCbhi'); }
function sumEmployerContributions(rows) { return sum(rows, 'employerPension') + sum(rows, 'employerOccupationalHazards') + sum(rows, 'employerMaternity') + sum(rows, 'employerMedical') + sum(rows, 'employerCbhi'); }

function Metric({ label, value, icon: Icon, tone }) {
    return <OverviewMetricCard label={label} value={value} icon={Icon} tone={tone === 'teal' ? 'emerald' : tone} />;
}

function Panel({ title, action, children }) {
    return <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><header className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3"><h2 className="font-display text-base font-bold text-slate-900">{title}</h2>{action}</header>{children}</section>;
}

function Empty({ children }) { return <p className="py-6 text-center text-xs text-slate-500">{children}</p>; }

function Status({ value }) {
    const tone = { paid: 'bg-emerald-50 text-emerald-800', approved: 'bg-teal-50 text-teal-800', requested: 'bg-amber-50 text-amber-800', rejected: 'bg-rose-50 text-rose-800' }[value] || 'bg-slate-100 text-slate-600';
    return <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold capitalize ${tone}`}>{value}</span>;
}

function StaffTable({ staff, onSetSalary, showSetSalary = false, selectable = false, selectedIds = [], onSelect }) {
    return <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr>{selectable && <th className="p-3">Select</th>}{['Staff member', 'Role', 'Base salary', 'Savings', 'Payment day', 'Bank'].map((label) => <th key={label} className="p-3">{label}</th>)}{showSetSalary && <th className="p-3">Settings</th>}</tr></thead><tbody>{staff.map((employee) => <tr key={employee.id} className="border-t border-slate-100">{selectable && <td className="p-3"><input aria-label={`Select ${employee.fullName}`} type="checkbox" checked={selectedIds.includes(employee.id)} onChange={() => onSelect(employee.id)} /></td>}<td className="p-3"><b className="block text-slate-800">{employee.fullName}</b><span className="text-slate-500">{employee.email}</span></td><td className="p-3 capitalize">{roleDisplayName(employee.role)}</td><td className="p-3">{employee.salaryConfigured ? money(employee.baseSalary) : <span className="text-amber-700">Not set</span>}</td><td className="p-3">{employee.savingsEnabled ? money(employee.savingsAmount) : '—'}</td><td className="p-3">{employee.paymentFrequency === 'weekly' ? 'Weekly' : `Monthly · ${employee.paymentDay || 1}`}</td><td className="p-3">{employee.bankName || 'Not set'} {employee.bankAccountLast4 ? `····${employee.bankAccountLast4}` : ''}</td>{showSetSalary && <td className="p-3"><button type="button" onClick={() => onSetSalary(employee)} className="rounded-md border border-teal-200 px-2.5 py-1.5 font-bold text-teal-800">Set salary</button></td>}</tr>)}</tbody></table>{!staff.length && <Empty>No staff records found.</Empty>}</div>;
}

function RunTable({ runs, onOpen, emptyLabel = 'No payroll runs found.' }) {
    return <div className="overflow-x-auto"><table className="w-full min-w-[880px] text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr>{['Period', 'Pay date', 'Staff', 'Gross', 'PAYE', 'Employer contributions', 'Net', 'Status', ''].map((label, index) => <th key={`${label}-${index}`} className="p-3">{label}</th>)}</tr></thead><tbody>{runs.map((run) => <tr key={run.id} className="border-t border-slate-100"><td className="p-3 font-semibold">{String(run.periodMonth).slice(0, 7)}</td><td className="p-3">{run.scheduledPaymentDate ? new Date(`${String(run.scheduledPaymentDate).slice(0, 10)}T00:00:00`).toLocaleDateString() : '—'}</td><td className="p-3">{run.staffCount ?? '—'}</td><td className="p-3">{money(run.grossTotal)}</td><td className="p-3">{money(run.payeTotal)}</td><td className="p-3">{money(run.employerContributionsTotal)}</td><td className="p-3">{money(run.netTotal)}</td><td className="p-3"><Status value={run.status} /></td><td className="p-3"><button type="button" onClick={() => onOpen(run)} className="inline-flex items-center gap-1 font-bold text-teal-800">Review <ChevronRight size={14} /></button></td></tr>)}</tbody></table>{!runs.length && <Empty>{emptyLabel}</Empty>}</div>;
}

function RoleTable({ rows }) {
    return <div className="overflow-x-auto"><table className="w-full min-w-[440px] text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr><th className="p-3">Role</th><th className="p-3">Staff paid</th><th className="p-3">Gross</th><th className="p-3">Savings</th><th className="p-3">Net</th></tr></thead><tbody>{rows.map((row) => <tr key={row.role} className="border-t border-slate-100"><td className="p-3 capitalize">{roleDisplayName(row.role)}</td><td className="p-3">{row.staff_count}</td><td className="p-3">{money(row.gross_total)}</td><td className="p-3">{money(row.savings_total)}</td><td className="p-3 font-bold">{money(row.net_total)}</td></tr>)}</tbody></table>{!rows.length && <Empty>No payroll totals for this period.</Empty>}</div>;
}

function EmployeeHistory({ rows, onDownload, hasError }) {
    return <div className="overflow-x-auto"><table className="w-full min-w-[1080px] text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr>{['Month', 'Gross', 'PAYE', 'Employee contributions', 'Employer contributions', 'Savings', 'Other deduction', 'Platform fee', 'Net', 'Payment reference', 'Paid', 'Payslip'].map((label) => <th key={label} className="p-3">{label}</th>)}</tr></thead><tbody>{rows.map((row) => <tr key={row.runId} className="border-t border-slate-100"><td className="p-3 font-semibold">{String(row.periodMonth).slice(0, 7)}</td><td className="p-3">{money(row.gross)}</td><td className="p-3">{money(row.paye)}</td><td className="p-3">{money(sumEmployeeContributions([row]))}</td><td className="p-3">{money(sumEmployerContributions([row]))}</td><td className="p-3">{money(row.savings)}</td><td className="p-3">{money(row.deduction)}</td><td className="p-3">{money(row.platformFee)}</td><td className="p-3 font-bold">{money(row.net)}</td><td className="p-3">{row.paymentReference || '—'}</td><td className="p-3">{row.paidAt ? new Date(row.paidAt).toLocaleDateString() : '—'}</td><td className="p-3"><button type="button" onClick={() => void onDownload(row.runId)} className="inline-flex items-center gap-1 font-bold text-teal-800"><FileText size={13} />PDF</button></td></tr>)}</tbody></table>{!rows.length && !hasError && <Empty>No payslips in the last six payroll periods.</Empty>}</div>;
}

function ClaimTable({ claims, canReview, onReview }) {
    return <div className="space-y-3">{claims.map((claim) => <article key={claim.id} className="rounded-lg border border-slate-200 p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-sm font-bold text-slate-800">{claim.title}</h3><p className="mt-1 text-[10px] text-slate-500">{claim.fullName} · {claim.periodMonth ? String(claim.periodMonth).slice(0, 7) : 'General'} · {new Date(claim.createdAt).toLocaleDateString()}</p></div><Status value={claim.status} /></div><div className="prose prose-sm mt-3 max-w-none overflow-auto text-xs leading-5 text-slate-700 [&_img]:h-auto [&_img]:max-w-full" dangerouslySetInnerHTML={{ __html: claim.details }} />{claim.reviewerComment && <p className="mt-2 rounded bg-slate-50 p-2 text-xs text-slate-600">{claim.reviewerComment}</p>}{canReview && !['resolved', 'rejected'].includes(claim.status) && <div className="mt-3 flex flex-wrap gap-2">{[['reviewing', 'Reviewing'], ['resolved', 'Resolve'], ['rejected', 'Reject']].map(([status, label]) => <button key={status} type="button" onClick={() => onReview(claim, status)} className="rounded-md border border-slate-200 px-2.5 py-1.5 text-[10px] font-bold text-slate-700">{label}</button>)}</div>}</article>)}{!claims.length && <Empty>No salary reclamations found.</Empty>}</div>;
}

function FormField({ label, value, onChange, required, type = 'text', min, max, step, inputMode }) {
    return <label className="block text-xs font-semibold text-slate-600">{label}<input required={required} type={type} min={min} max={max} step={step} inputMode={inputMode} value={value ?? ''} onChange={(event) => onChange(event.target.value)} className={`${inputClass} mt-1`} /></label>;
}

function Modal({ title, onClose, wide = false, children }) {
    return <div className="fixed inset-0 z-[90] grid place-items-center overflow-y-auto bg-slate-950/50 p-3 sm:p-6" onClick={onClose}><section role="dialog" aria-modal="true" aria-label={title} className={`my-auto w-full ${wide ? 'max-w-5xl' : 'max-w-2xl'} rounded-xl bg-white p-4 shadow-2xl sm:p-6`} onClick={(event) => event.stopPropagation()}><header className="mb-4 flex items-center justify-between gap-3"><h2 className="font-display text-lg font-bold text-slate-900">{title}</h2><button type="button" aria-label="Close" onClick={onClose} className="rounded-md p-1 text-slate-500 hover:bg-slate-100"><X size={18} /></button></header>{children}</section></div>;
}

function RoleCards({ staff, selectedRole, onSelect }) {
    const roles = [...new Set(staff.map((employee) => employee.role))];
    const cards = [{ role: 'all', label: 'All staff', count: staff.length, configured: staff.filter((item) => item.salaryConfigured).length }, ...roles.map((role) => ({
        role,
        label: roleDisplayName(role),
        count: staff.filter((item) => item.role === role).length,
        configured: staff.filter((item) => item.role === role && item.salaryConfigured).length,
    }))];
    return <section aria-label="Filter staff by role" className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">{cards.map((card) => <button key={card.role} type="button" onClick={() => onSelect(card.role)} className={`rounded-lg border p-3 text-left transition ${selectedRole === card.role ? 'border-teal-700 bg-teal-50 ring-1 ring-teal-700' : 'border-slate-200 bg-white hover:border-teal-300'}`}><span className="block truncate text-xs font-bold capitalize text-slate-800">{card.label}</span><span className="mt-1 block text-lg font-black text-teal-800">{card.count}</span><span className="mt-0.5 block text-[10px] text-slate-500">{card.configured} with salary set</span></button>)}</section>;
}