import { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, Banknote, CalendarClock, CircleAlert, CreditCard, RefreshCw, ShieldCheck } from 'lucide-react';
import OverviewMetricCard from '../components/OverviewMetricCard';
import api from '../lib/api';

const currency = (value) => `${Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} RWF`;
const dateTime = (value) => value ? new Date(value).toLocaleString() : '—';

export default function SchoolSettlementAccountsPage({ user }) {
  const [accounts, setAccounts] = useState([]);
  const [report, setReport] = useState({ settings: null, totals: {}, settlements: [] });
  const [form, setForm] = useState({ providerName: '', accountHolderName: '', providerAccountReference: '', payoutRail: 'mtn', payoutAccountIdentifier: '', maskedAccount: '' });
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const canSubmit = ['school_admin', 'school_director'].includes(user?.role);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [accountResult, reportResult] = await Promise.all([
        api.get('/school-settlements/account'),
        api.get('/school-settlements/reports'),
      ]);
      setAccounts(accountResult.data.accounts || []);
      setReport(reportResult.data);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load settlement account and report details.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const submitAccount = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.post('/school-settlements/account', form);
      setNotice(data.message || 'Account sent for Super Admin verification.');
      setForm({ providerName: '', accountHolderName: '', providerAccountReference: '', payoutRail: 'mtn', payoutAccountIdentifier: '', maskedAccount: '' });
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to submit the settlement account.');
    } finally {
      setSubmitting(false);
    }
  };

  const frequency = report.settings?.frequency || 'Not configured';
  const platformFee = Number(report.settings?.platformFeeBps || 0) / 100;
  const providerFee = Number(report.settings?.providerFeeBps || 0) / 100;
  const confirmedAccount = accounts.find((account) => account.status === 'active');

  return <div className="space-y-5">
    <section className="inoni-page-heading flex flex-wrap items-center justify-between gap-4 rounded-3xl p-6 text-white shadow-lg sm:p-8">
      <div><p className="inoni-page-heading-eyebrow">School finance</p><h1 className="inoni-page-heading-title">Settlement account & reports</h1><p className="inoni-page-heading-description max-w-2xl">See the verified payout account and settlement records. New or changed account details require Super Admin approval.</p></div>
      <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 py-2.5 text-xs font-bold hover:bg-white/20 disabled:opacity-60"><RefreshCw size={14} className={loading ? 'animate-spin' : ''} />Refresh</button>
    </section>
    {error && <div role="alert" className="flex gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><CircleAlert size={17} />{error}</div>}
    {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Metric title="Settlement schedule" value={frequency} icon={CalendarClock} />
      <Metric title="Platform commission" value={`${platformFee}%`} icon={Banknote} />
      <Metric title="Payment provider fee" value={`${providerFee}%`} icon={CreditCard} />
      <Metric title="Confirmed settlements" value={currency(report.totals?.paidAmount)} icon={BadgeCheck} />
    </section>
    <section className="grid gap-5 xl:grid-cols-[1fr_1.2fr]">
      <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><ShieldCheck size={19} /></span><div><h2 className="font-bold">Approved payout account</h2><p className="mt-1 text-xs text-slate-500">The active account Super Admin has verified.</p></div></div>
        {confirmedAccount ? <div className="mt-5 rounded-xl border border-emerald-100 bg-emerald-50/60 p-4"><p className="text-sm font-bold">{confirmedAccount.providerName}</p><p className="mt-1 text-sm">{confirmedAccount.maskedAccount}</p><p className="mt-1 text-xs text-slate-600">{confirmedAccount.accountHolderName}</p><p className="mt-3 text-[10px] text-slate-500">Verified {dateTime(confirmedAccount.verifiedAt)}</p></div> : <p className="mt-5 rounded-xl bg-amber-50 p-4 text-xs text-amber-900">No payout account has been approved yet.</p>}
        {accounts.some((account) => account.status === 'pending') && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">An account request is awaiting Super Admin review. The previous approved account, if any, remains active until approval.</p>}
        {canSubmit && <form onSubmit={submitAccount} className="mt-6 space-y-3 border-t border-slate-100 pt-5">
          <div><h3 className="text-sm font-bold">Request a new or changed account</h3><p className="mt-1 text-[11px] leading-5 text-slate-500">Use the token/reference issued by your bank or payment provider. The reference is encrypted before storage; never enter a full account number here.</p></div>
          {[['providerName', 'Bank / payment provider'], ['accountHolderName', 'Account holder name'], ['providerAccountReference', 'Provider-issued token/reference'], ['maskedAccount', 'Masked account display (example: •••• 1234)']].map(([key, label]) => <label key={key} className="block text-xs font-semibold text-slate-600">{label}<input required maxLength={key === 'providerAccountReference' ? 240 : 180} value={form[key]} onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.value }))} className="mt-1.5 block w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label>)}
          <label className="block text-xs font-semibold text-slate-600">KitovuPay payout rail<select required value={form.payoutRail} onChange={(event) => setForm((current) => ({ ...current, payoutRail: event.target.value }))} className="mt-1.5 block w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"><option value="mtn">MTN Mobile Money</option><option value="airtel">Airtel Money</option><option value="bk">BK / Bank</option></select></label>
          <label className="block text-xs font-semibold text-slate-600">KitovuPay account identifier<input required maxLength={240} value={form.payoutAccountIdentifier} onChange={(event) => setForm((current) => ({ ...current, payoutAccountIdentifier: event.target.value }))} placeholder="MTN/Airtel number or bank account number" className="mt-1.5 block w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label>
          <button type="submit" disabled={submitting} className="rounded-xl bg-cyan-800 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-60">{submitting ? 'Submitting…' : 'Submit for verification'}</button>
        </form>}
      </article>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 p-5"><h2 className="font-bold">School settlement report</h2><p className="mt-1 text-xs text-slate-500">Amounts are recorded when Super Admin reconciles a provider transfer.</p></div>
        <div className="divide-y divide-slate-100">{report.settlements?.map((settlement) => <article key={settlement.id} className="p-4 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-bold">{new Date(settlement.periodStart).toLocaleDateString()} – {new Date(settlement.periodEnd).toLocaleDateString()}</p><Status status={settlement.status} /></div>
          <p className="mt-2 text-xs text-slate-600">Gross {currency(settlement.grossAmount)} · refunds {currency(settlement.refundsAmount)} · provider fee {currency(settlement.providerFeeAmount)} · platform fee {currency(settlement.platformFeeAmount)}</p>
          <p className="mt-1 text-xs font-bold">Net settlement {currency(settlement.netAmount)}</p>
          <p className="mt-1 text-[10px] text-slate-400">{settlement.status === 'succeeded' ? `Received ${dateTime(settlement.completedAt)} · reference ${settlement.payoutReference || 'not recorded'}` : settlement.status === 'failed' ? `Failed ${dateTime(settlement.completedAt)} · ${settlement.failureReason || 'Reason not supplied'}` : `Pending · prepared ${dateTime(settlement.createdAt)}`}</p>
        </article>)}</div>
        {!report.settlements?.length && <div className="p-8 text-center text-xs text-slate-500">{loading ? 'Loading settlement history…' : 'No settlement records yet.'}</div>}
      </section>
    </section>
  </div>;
}

function Metric({ title, value, icon: Icon }) {
  return <OverviewMetricCard label={title} value={value} icon={Icon} tone="cyan" />;
}

function Status({ status }) {
  const tone = status === 'succeeded' ? 'bg-emerald-50 text-emerald-700' : status === 'pending' ? 'bg-amber-50 text-amber-700' : 'bg-rose-50 text-rose-700';
  return <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${tone}`}>{status}</span>;
}
