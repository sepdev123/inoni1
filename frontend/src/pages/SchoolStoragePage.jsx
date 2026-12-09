import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, CircleDollarSign, Clock3, Database, FileText, HardDrive, LifeBuoy, LoaderCircle, LockKeyhole, Mail, Phone, Play, RefreshCw, ShieldCheck, Wallet, X } from 'lucide-react';
import ChartPair from '../components/ChartPair';
import api from '../lib/api';

const money = (value) => `${Number(value || 0).toLocaleString()} RWF`;
const gb = (bytes) => `${(Number(bytes || 0) / (1024 ** 3)).toFixed(2)} GB`;
const date = (value) => value ? new Date(value).toLocaleDateString() : '—';

export default function SchoolStoragePage({ user, onBack }) {
  const [step, setStep] = useState('welcome');
  const [challengeId, setChallengeId] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [code, setCode] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [data, setData] = useState(null);
  const [supportRequests, setSupportRequests] = useState([]);
  const [supportSubject, setSupportSubject] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [showPreAccessHelp, setShowPreAccessHelp] = useState(false);
  const [activeTab, setActiveTab] = useState('track');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [paymentInvoice, setPaymentInvoice] = useState(null);
  const [phoneNumber, setPhoneNumber] = useState(user?.phone || '');
  const [amount, setAmount] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [transactionStatus, setTransactionStatus] = useState(null);
  const accessHeaders = useMemo(() => ({ Authorization: `Bearer ${accessToken}` }), [accessToken]);

  const loadStorageData = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true); setError('');
    try {
      const response = await api.get('/school-storage/overview', { headers: accessHeaders });
      setData(response.data);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load your school storage data.');
      if (requestError.response?.status === 401 || requestError.response?.status === 403) {
        setAccessToken(''); setStep('welcome');
      }
    } finally { setLoading(false); }
  }, [accessHeaders, accessToken]);

  useEffect(() => {
    if (accessToken) { setStep('dashboard'); void loadStorageData(); }
  }, [accessToken, loadStorageData]);

  const loadSupportRequests = useCallback(async () => {
    if (!accessToken) return;
    try {
      const { data: result } = await api.get('/school-storage/support-requests', { headers: accessHeaders });
      setSupportRequests(result.requests || []);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load your help requests.');
    }
  }, [accessHeaders, accessToken]);

  useEffect(() => {
    if (!transactionId || !accessToken || ['successful', 'failed', 'review_required'].includes(transactionStatus?.status)) return undefined;
    let active = true;
    let timer;
    const poll = async () => {
      try {
        const { data: result } = await api.get(`/mobile-payments/storage/transactions/${transactionId}`, { headers: accessHeaders });
        if (!active) return;
        setTransactionStatus(result.transaction);
        if (result.transaction.status === 'successful') {
          setNotice('Storage payment confirmed and recorded.');
          setTransactionId('');
          void loadStorageData();
          return;
        }
        if (result.transaction.status === 'failed' || result.transaction.status === 'review_required') {
          setError(result.transaction.description || 'The payment was not confirmed. Check the transaction status before retrying.');
          setTransactionId('');
          return;
        }
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.error || 'Unable to check the payment status.');
      }
      if (active) timer = setTimeout(poll, 4000);
    };
    void poll();
    return () => { active = false; clearTimeout(timer); };
  }, [accessHeaders, accessToken, loadStorageData, transactionId, transactionStatus?.status]);

  async function requestOtp() {
    setBusy(true); setError(''); setNotice('');
    try {
      const { data: result } = await api.post('/school-storage/access/request-otp');
      setChallengeId(result.challengeId);
      setMaskedEmail(result.destination);
      setStep('otp');
      setNotice(`A one-time code was sent to ${result.destination}.`);
    } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to send the email verification code.'); }
    finally { setBusy(false); }
  }

  async function verifyOtp(event) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const { data: result } = await api.post('/school-storage/access/verify-otp', { challengeId, code });
      setAccessToken(result.accessToken);
      setStep('dashboard');
    } catch (requestError) { setError(requestError.response?.data?.error || 'Unable to verify the email code.'); }
    finally { setBusy(false); }
  }

  async function sendSupportRequest(event) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      await api.post('/school-storage/support-requests', {
        subject: supportSubject,
        message: supportMessage,
      }, accessToken ? { headers: accessHeaders } : undefined);
      setSupportSubject('');
      setSupportMessage('');
      setNotice(accessToken
        ? 'Your message was sent to the Super Admin. You can follow the reply here.'
        : 'Your message was sent. After verifying storage access, find the reply under Support.');
      if (accessToken) await loadSupportRequests();
      else setShowPreAccessHelp(false);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to send your help request.');
    } finally { setBusy(false); }
  }

  function openPayment(invoice) {
    setPaymentInvoice(invoice);
    setAmount(String(Math.max(0, Number(invoice.amountDue) - Number(invoice.amountPaid))));
    setError(''); setNotice('');
  }

  async function payInvoice(event) {
    event.preventDefault();
    if (!paymentInvoice) return;
    const balance = Math.max(0, Number(paymentInvoice.amountDue) - Number(paymentInvoice.amountPaid));
    const paymentAmount = Number(amount);
    if (!Number.isSafeInteger(paymentAmount) || paymentAmount <= 0 || paymentAmount > balance) {
      setError(`Enter a whole amount between 1 and ${money(balance)}.`);
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      const { data: result } = await api.post('/mobile-payments/storage/checkout', {
        invoiceId: paymentInvoice.id,
        phoneNumber,
        amount: paymentAmount,
      }, { headers: accessHeaders });
      setTransactionId(result.transactionId);
      setTransactionStatus({ status: result.status, amount: paymentAmount, description: result.message });
      setPaymentInvoice(null);
      setNotice(result.message || 'Payment request sent. Approve it on your phone to complete payment.');
    } catch (requestError) {
      setError(requestError.response?.data?.error || requestError.response?.data?.description || 'Unable to start the mobile-money payment.');
    } finally { setBusy(false); }
  }

  const school = data?.school || {};
  const used = Number(school.usedBytes || 0);
  const limit = Number(school.limitBytes || 0);
  const percent = limit ? Math.min(100, used * 100 / limit) : 0;
  const currentInvoice = data?.invoices?.find((invoice) => invoice.billingPeriod?.slice(0, 7) === new Date().toISOString().slice(0, 7));
  const outstanding = (data?.invoices || []).reduce((sum, invoice) => sum + Math.max(0, Number(invoice.amountDue) - Number(invoice.amountPaid)), 0);
  const activeSupport = data?.support || [];

  return <main className="mx-auto min-h-[calc(100vh-80px)] w-full max-w-6xl px-3 py-5 sm:px-6 sm:py-8">
    <button type="button" onClick={onBack} className="mb-4 inline-flex items-center gap-2 rounded-lg px-2 py-2 text-xs font-bold text-slate-600 hover:bg-white"><ArrowLeft size={15} />Back to overview</button>
    <section className="inoni-page-heading overflow-hidden rounded-3xl p-6 text-white shadow-lg sm:p-8"><p className="inoni-page-heading-eyebrow">School account · {school.schoolName || 'Storage Monitoring'}</p><h1 className="inoni-page-heading-title font-display">Storage Monitoring</h1><p className="inoni-page-heading-description max-w-2xl">See how much school storage you use, review charges and payments, and get help from the platform team.</p></section>
    {error && <div role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"><AlertCircle size={15} className="mt-0.5 shrink-0" />{error}<button type="button" onClick={() => setError('')} aria-label="Dismiss" className="ml-auto"><X size={15} /></button></div>}
    {notice && <div role="status" className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800"><CheckCircle2 size={15} className="mt-0.5 shrink-0" />{notice}<button type="button" onClick={() => setNotice('')} aria-label="Dismiss" className="ml-auto"><X size={15} /></button></div>}

    {step === 'welcome' && <section className="mx-auto mt-6 max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-cyan-50 text-cyan-800"><HardDrive size={23} /></span><h2 className="mt-4 font-display text-xl font-bold">You’re welcome to view your school storage</h2><p className="mt-2 text-sm leading-6 text-slate-600">For privacy, we’ll send a one-time verification code to the email address on your administrator account. The code gives temporary access to your school’s usage, invoices, payments and support.</p><button type="button" disabled={busy} onClick={() => void requestOtp()} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-cyan-800 px-5 py-3 text-xs font-bold text-white hover:bg-cyan-900 disabled:opacity-50">{busy ? <LoaderCircle size={16} className="animate-spin" /> : <Mail size={16} />}{busy ? 'Sending code…' : 'Next · Send email OTP'}</button></section>}

    {step === 'otp' && <form onSubmit={verifyOtp} className="mx-auto mt-6 max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-cyan-50 text-cyan-800"><LockKeyhole size={23} /></span><h2 className="mt-4 font-display text-xl font-bold">Verify your email</h2><p className="mt-2 text-sm text-slate-600">Enter the six-digit code sent to <b>{maskedEmail}</b>. It expires in five minutes.</p><label className="mt-5 grid gap-2 text-xs font-bold">Email verification code<input required autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} className="h-12 rounded-xl border border-slate-200 px-4 text-center text-lg tracking-[0.4em]" /></label><div className="mt-5 flex flex-wrap gap-2"><button disabled={busy || code.length !== 6} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-cyan-800 px-5 py-3 text-xs font-bold text-white disabled:opacity-50">{busy && <LoaderCircle size={15} className="animate-spin" />}Verify and continue</button><button type="button" disabled={busy} onClick={() => void requestOtp()} className="min-h-11 rounded-xl border border-slate-200 px-4 py-3 text-xs font-bold text-slate-600">Resend code</button></div></form>}

    {step !== 'dashboard' && <section className="mx-auto mt-5 max-w-2xl rounded-2xl border border-cyan-100 bg-white p-5 shadow-sm"><button type="button" onClick={() => setShowPreAccessHelp(!showPreAccessHelp)} className="text-left"><h2 className="text-sm font-bold text-cyan-950">Need help? Message the Super Admin</h2><p className="mt-1 text-xs text-slate-500">You can send a question even before you verify storage access.</p></button>{showPreAccessHelp && <form onSubmit={sendSupportRequest} className="mt-4 space-y-3"><label className="grid gap-1.5 text-xs font-bold">Subject<input required maxLength="180" value={supportSubject} onChange={(event) => setSupportSubject(event.target.value)} className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal" /></label><label className="grid gap-1.5 text-xs font-bold">Message<textarea required maxLength="10000" rows="5" value={supportMessage} onChange={(event) => setSupportMessage(event.target.value)} className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal" /></label><button disabled={busy} className="rounded-xl bg-cyan-800 px-4 py-3 text-xs font-bold text-white disabled:opacity-50">{busy ? 'Sending…' : 'Send help request'}</button></form>}</section>}

    {step === 'dashboard' && <div className="mt-5 space-y-5">
      <nav aria-label="School storage sections" className="flex gap-2 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">{[['track', 'Storage Track', HardDrive], ['pay', 'Pay Storage', Wallet], ['support', 'Support', LifeBuoy]].map(([id, label, Icon]) => <button key={id} type="button" onClick={() => { setActiveTab(id); if (id === 'support') void loadSupportRequests(); }} className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold ${activeTab === id ? 'bg-cyan-800 text-white' : 'text-slate-600 hover:bg-cyan-50'}`}><Icon size={15} />{label}</button>)}</nav>
      {loading ? <LoadingCard /> : activeTab === 'track' ? <div className="space-y-5">
        <section className="grid gap-3 sm:grid-cols-3"><SummaryCard label="Storage currently used" value={gb(used)} detail={`${Number(school.fileCount || 0).toLocaleString()} referenced files`} icon={Database} /><SummaryCard label="Storage limit" value={limit ? gb(limit) : 'Not configured'} detail={`${percent.toFixed(1)}% used`} icon={ShieldCheck} /><SummaryCard label="Storage balance due" value={money(outstanding)} detail="Unpaid storage invoices" icon={CircleDollarSign} /></section>
        <section className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(260px,.8fr)]">
          <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-display text-base font-bold">Storage usage trend</h2><p className="mt-1 text-[10px] text-slate-500">Daily snapshots, retained for up to one year.</p></div><button type="button" onClick={() => void loadStorageData()} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Refresh storage data"><RefreshCw size={15} /></button></div><UsageChart history={data?.history || []} /><div className="mt-5"><div className="flex justify-between text-xs"><b>Current storage used</b><span>{gb(used)} / {limit ? gb(limit) : 'No limit'}</span></div><div className="mt-2 h-3 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${percent >= 100 ? 'bg-rose-500' : percent >= 80 ? 'bg-amber-500' : 'bg-cyan-600'}`} style={{ width: `${Math.max(0, percent)}%` }} /></div>{limit && percent >= 80 && <p className="mt-2 text-[10px] font-semibold text-amber-800">{percent >= 100 ? 'Your school is over its storage limit.' : 'Your school has reached at least 80% of its storage limit.'} Amounts due are shown in Pay Storage.</p>}</div></article>
          <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-display text-base font-bold">Storage categories</h2><p className="mt-1 text-[10px] text-slate-500">Measured data included in the configured storage policy.</p><div className="mt-4 space-y-3">{Object.entries(school.breakdown || {}).map(([key, value]) => <div key={key}><div className="flex justify-between gap-2 text-[10px]"><span className="capitalize">{key.replaceAll('_', ' ')}</span><b>{gb(value?.bytes)}</b></div><div className="mt-1 h-2 rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${used ? Math.min(100, Number(value?.bytes || 0) * 100 / used) : 0}%` }} /></div></div>)}</div><p className="mt-4 text-[9px] leading-4 text-slate-400">Database storage is an estimate based on logical row sizes. Files are counted when school records reference local uploads.</p></article>
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-display text-base font-bold">Monthly storage bills</h2><InvoiceList invoices={data?.invoices || []} onPay={openPayment} /></section>
      </div> : activeTab === 'pay' ? <div className="space-y-5"><section className="grid gap-3 sm:grid-cols-3"><SummaryCard label="Current month amount due" value={money(currentInvoice ? Math.max(0, Number(currentInvoice.amountDue) - Number(currentInvoice.amountPaid)) : 0)} detail="Unpaid balance for this month" icon={CircleDollarSign} /><SummaryCard label="Storage payments received" value={money((data?.payments || []).reduce((sum, item) => sum + Number(item.amount), 0))} detail="Payment history shown below" icon={CheckCircle2} /><SummaryCard label="Total unpaid balances" value={money(outstanding)} detail="All open invoices" icon={Wallet} /></section><section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-display text-base font-bold">Invoices and payment records</h2><InvoiceList invoices={data?.invoices || []} onPay={openPayment} /><h3 className="mt-6 border-t border-slate-100 pt-5 text-sm font-bold">Payments · last five years</h3>{data?.payments?.length ? <div className="mt-3 divide-y divide-slate-100">{data.payments.map((payment) => <div key={payment.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs"><div><b>{date(payment.paidAt)}</b><small className="ml-2 text-slate-500">{payment.reference}</small></div><b className="text-emerald-800">{money(payment.amount)}</b></div>)}</div> : <p className="mt-3 text-xs text-slate-500">No storage payments have been recorded yet.</p>}</section></div> : <SupportContent support={activeSupport} requests={supportRequests} subject={supportSubject} setSubject={setSupportSubject} message={supportMessage} setMessage={setSupportMessage} busy={busy} onSubmit={sendSupportRequest} onRefresh={loadSupportRequests} />}
    </div>}
    {paymentInvoice && <PaymentDialog invoice={paymentInvoice} phoneNumber={phoneNumber} setPhoneNumber={setPhoneNumber} amount={amount} setAmount={setAmount} busy={busy} onClose={() => setPaymentInvoice(null)} onSubmit={payInvoice} />}
    {transactionStatus?.status === 'pending' && <div className="fixed inset-x-0 bottom-4 z-40 mx-auto w-[min(92vw,560px)] rounded-2xl border border-cyan-200 bg-white p-4 shadow-2xl"><div className="flex items-start gap-3"><Clock3 size={19} className="mt-0.5 text-cyan-800" /><div><b className="text-xs">Approve payment on your phone</b><p className="mt-1 text-[10px] text-slate-600">{transactionStatus.description || `Africa’s Talking sent a payment prompt for ${money(transactionStatus.amount)}. Enter your mobile-money PIN to approve.`}</p></div></div></div>}
  </main>;
}

function LoadingCard() {
  return <div className="grid min-h-52 place-items-center rounded-2xl border border-slate-200 bg-white text-xs font-semibold text-slate-500"><span className="inline-flex items-center gap-2"><LoaderCircle size={17} className="animate-spin" />Loading school storage…</span></div>;
}

function SummaryCard({ label, value, detail, icon: Icon }) {
  return <article className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-cyan-50 text-cyan-800"><Icon size={19} /></span><div className="min-w-0"><p className="text-[10px] font-semibold text-slate-500">{label}</p><b className="mt-1 block truncate text-lg">{value}</b><small className="mt-1 block text-[9px] text-slate-400">{detail}</small></div></article>;
}

function UsageChart({ history }) {
  if (!history.length) return <ChartPair rows={[]}><div className="mt-5 grid h-48 place-items-center rounded-xl bg-slate-50 text-center"><p className="max-w-xs px-4 text-xs leading-5 text-slate-500">No historical snapshots yet. Storage history starts accumulating after Storage Monitoring is activated.</p></div></ChartPair>;
  const values = history.map((item) => Number(item.usedBytes || 0));
  const max = Math.max(1, ...values);
  const min = Math.min(0, ...values);
  const points = values.map((value, index) => `${values.length === 1 ? 50 : index * 100 / (values.length - 1)},${95 - (value - min) * 80 / (max - min || 1)}`).join(' ');
  return <ChartPair
    rows={history.map((item, index) => ({ label: date(item.date), value: Number(item.usedBytes || 0), color: ['#1768a9', '#20a8d7', '#16b79c', '#8b4ef7', '#f4c900'][index % 5] }))}
    formatValue={gb}
    otherLabel="Other snapshots"
  >
    <div className="mt-4"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Storage usage trend chart" className="h-48 w-full overflow-visible"><defs><linearGradient id="storage-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#0891b2" stopOpacity=".25" /><stop offset="100%" stopColor="#0891b2" stopOpacity="0" /></linearGradient></defs><polygon points={`0,100 ${points} 100,100`} fill="url(#storage-area)" /><polyline points={points} fill="none" stroke="#0e7490" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" /></svg><div className="flex justify-between text-[9px] text-slate-400"><span>{date(history[0].date)}</span><span>{date(history.at(-1).date)}</span></div><div className="mt-2 flex justify-between text-[10px] text-slate-500"><span>Peak {gb(max)}</span><span>Latest {gb(values.at(-1))}</span></div></div>
  </ChartPair>;
}

function InvoiceList({ invoices, onPay }) {
  if (!invoices.length) return <p className="mt-3 rounded-xl bg-slate-50 p-4 text-xs text-slate-500">No storage invoices have been generated.</p>;
  return <div className="mt-3 divide-y divide-slate-100">{invoices.map((invoice) => {
    const balance = Math.max(0, Number(invoice.amountDue) - Number(invoice.amountPaid));
    return <article key={invoice.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><b className="text-xs">{new Date(`${invoice.billingPeriod}T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</b><p className="mt-1 text-[10px] text-slate-500">Peak usage {gb(invoice.peakUsedBytes)} · {Number(invoice.overageGb || 0)} GB over limit · status {invoice.paymentStatus}</p><p className="mt-1 text-[10px] text-slate-500">Amount due {money(invoice.amountDue)} · paid {money(invoice.amountPaid)} · remaining <b>{money(balance)}</b></p></div>{balance > 0 && <button type="button" onClick={() => onPay(invoice)} className="rounded-xl bg-emerald-700 px-4 py-2.5 text-[10px] font-bold text-white hover:bg-emerald-800">Pay {money(balance)}</button>}</article>;
  })}</div>;
}

function PaymentDialog({ invoice, phoneNumber, setPhoneNumber, amount, setAmount, busy, onClose, onSubmit }) {
  const balance = Math.max(0, Number(invoice.amountDue) - Number(invoice.amountPaid));
  const remaining = Math.max(0, balance - Number(amount || 0));
  return <div className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-slate-950/50 p-3" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><form onSubmit={onSubmit} className="my-auto w-full max-w-lg space-y-4 rounded-2xl bg-white p-5 shadow-2xl sm:p-6"><div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-wide text-cyan-800">Pay storage invoice</p><h2 className="mt-1 font-display text-lg font-bold">{new Date(`${invoice.billingPeriod}T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2></div><button type="button" onClick={onClose} aria-label="Close payment" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={17} /></button></div><div className="rounded-xl bg-slate-50 p-4 text-xs"><p>Unpaid balance <b>{money(balance)}</b></p><p className="mt-1">After this payment <b>{money(remaining)}</b> will remain.</p></div><label className="grid gap-1.5 text-xs font-bold">Mobile-money phone number<input required type="tel" autoComplete="tel" value={phoneNumber} onChange={(event) => setPhoneNumber(event.target.value)} placeholder="07… or +250…" className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal" /><small className="font-normal text-slate-500">Africa’s Talking will send a PIN approval prompt to this Rwanda MTN/Airtel number.</small></label><label className="grid gap-1.5 text-xs font-bold">Amount to pay (RWF)<input required type="number" min="1" max={balance} step="1" value={amount} onChange={(event) => setAmount(event.target.value)} className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal" /></label><p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[10px] leading-4 text-amber-900">Your payment is counted as received only after Africa’s Talking confirms it. Never share your mobile-money PIN.</p><div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold">Cancel</button><button disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">{busy ? <LoaderCircle size={15} className="animate-spin" /> : <Phone size={15} />}Pay now · {money(amount || 0)}</button></div></form></div>;
}

function SupportContent({ support, requests, subject, setSubject, message, setMessage, busy, onSubmit, onRefresh }) {
  return <div className="space-y-5">
    <section className="space-y-4">
      {support.length ? support.map((item) => item.resourceType === 'article'
        ? <article key={item.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7"><div className="mb-4 flex items-center gap-2 text-cyan-800"><FileText size={17} /><span className="text-[10px] font-extrabold uppercase tracking-wide">Storage guide</span></div><h2 className="font-display text-xl font-bold">{item.title}</h2><div className="prose prose-slate mt-5 max-w-none overflow-x-auto leading-7 [&_img]:h-auto [&_img]:max-w-full [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-slate-300 [&_td]:p-2 [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-50 [&_th]:p-2" dangerouslySetInnerHTML={{ __html: item.contentHtml || '' }} />{item.supportPhone && <a href={`tel:${item.supportPhone.replace(/[^\d+]/g, '')}`} className="mt-5 inline-flex items-center gap-2 rounded-lg bg-cyan-50 px-3 py-2 text-xs font-bold text-cyan-900"><Phone size={14} />Call storage support · {item.supportPhone}</a>}</article>
        : <VideoSupportCard key={item.id} item={item} />)
        : <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center"><LifeBuoy size={24} className="mx-auto text-slate-400" /><h2 className="mt-3 text-sm font-bold">Storage support</h2><p className="mt-1 text-xs text-slate-500">The platform administrator has not published support guides yet.</p></div>}
    </section>
    <section className="grid gap-5 xl:grid-cols-[minmax(280px,.8fr)_minmax(0,1.2fr)]">
      <form onSubmit={onSubmit} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div><h2 className="font-display text-base font-bold">Ask the Super Admin for help</h2><p className="mt-1 text-xs leading-5 text-slate-500">Send a message about a storage issue. The reply will appear in this section.</p></div>
        <label className="grid gap-1.5 text-xs font-bold">Subject<input required maxLength="180" value={subject} onChange={(event) => setSubject(event.target.value)} className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal" /></label>
        <label className="grid gap-1.5 text-xs font-bold">Message<textarea required maxLength="10000" rows="6" value={message} onChange={(event) => setMessage(event.target.value)} className="rounded-xl border border-slate-200 px-3 py-3 text-sm font-normal" /></label>
        <button disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-cyan-800 px-4 py-3 text-xs font-bold text-white hover:bg-cyan-900 disabled:opacity-50">{busy && <LoaderCircle size={14} className="animate-spin" />}Send help request</button>
      </form>
      <section className="space-y-3"><div className="flex items-center justify-between gap-2"><h2 className="font-display text-base font-bold">Your help requests</h2><button type="button" onClick={() => void onRefresh()} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-[10px] font-bold text-slate-600"><RefreshCw size={12} />Refresh replies</button></div>{requests.length ? requests.map((request) => <article key={request.id} className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-xs font-bold">{request.subject}</h3><span className={`rounded-full px-2 py-1 text-[9px] font-bold ${request.status === 'answered' ? 'bg-emerald-50 text-emerald-800' : request.status === 'open' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>{request.status.replace('_', ' ')}</span></div><p className="whitespace-pre-wrap text-xs leading-5 text-slate-600">{request.message}</p>{request.adminReply && <div className="rounded-xl border border-cyan-100 bg-cyan-50 p-3"><p className="text-[9px] font-extrabold uppercase tracking-wide text-cyan-900">Super Admin reply</p><p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-slate-700">{request.adminReply}</p></div>}</article>) : <div className="rounded-xl bg-slate-50 p-5 text-xs text-slate-500">You have not sent a help request yet.</div>}</section>
    </section>
  </div>;
}

function VideoSupportCard({ item }) {
  const directVideo = /\.(mp4|webm|ogg)(?:[?#].*)?$/i.test(item.videoUrl || '');
  return <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="grid aspect-video place-items-center bg-slate-950">{directVideo ? <video controls preload="metadata" className="h-full w-full" src={item.videoUrl}>Video playback is not supported by your browser.</video> : <a href={item.videoUrl} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-xl bg-white/10 px-4 py-3 text-sm font-bold text-white hover:bg-white/20"><Play size={19} />Open support video</a>}</div><div className="p-4"><h2 className="text-sm font-bold">{item.title}</h2>{item.supportPhone && <a href={`tel:${item.supportPhone.replace(/[^\d+]/g, '')}`} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-cyan-50 px-3 py-2 text-xs font-bold text-cyan-900"><Phone size={14} />Call storage support · {item.supportPhone}</a>}</div></article>;
}
