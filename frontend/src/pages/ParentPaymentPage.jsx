import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, CircleDollarSign, CreditCard, LoaderCircle, ShieldCheck, Smartphone, XCircle } from 'lucide-react';
import api from '../lib/api';

const PAYMENT_OPTIONS = [
  { number: '1', category: 'school-fees', label: 'School Fees' },
  { number: '2', category: 'school-feeding', label: 'School Feeding' },
  { number: '3', category: 'transport', label: 'Transport' },
  { number: '4', category: 'school-uniform', label: 'School Uniform' },
  { number: '5', category: 'school-material', label: 'School Material' },
  { number: '6', category: 'pocket-money', label: 'Student Pocket Money' },
];
const money = (amount) => `${Number(amount || 0).toLocaleString()} RWF`;

export default function ParentPaymentPage({ publicAccess = false, schoolCode: initialSchoolCode = '', publicSchool = null, onExit }) {
  const [step, setStep] = useState('menu');
  const [schoolCode, setSchoolCode] = useState(initialSchoolCode);
  const [selectedSchool, setSelectedSchool] = useState(publicSchool);
  const [category, setCategory] = useState('');
  const [studentNumber, setStudentNumber] = useState('');
  const [student, setStudent] = useState(null);
  const [balances, setBalances] = useState([]);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [schoolAmount, setSchoolAmount] = useState('');
  const [pocketAmount, setPocketAmount] = useState('');
  const [pocketBalance, setPocketBalance] = useState(null);
  const [transaction, setTransaction] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const lookupBalances = async (studentIdentifier, productCategory = '') => {
    setLoading(true);
    setError('');
    try {
      if (productCategory === 'pocket-money') {
        const { data } = await api.post(`/mobile-payments/${publicAccess ? 'public/' : ''}pocket-money/balance`, publicAccess
          ? { ...(schoolCode ? { schoolCode } : {}), studentNumber: studentIdentifier }
          : { studentNumber: studentIdentifier });
        if (publicAccess && data.school) {
          setSchoolCode(data.school.schoolCode);
          setSelectedSchool(data.school);
        }
        setStudent(data.student);
        setPocketBalance(publicAccess ? null : data.balance);
        setStep('pocket-details');
        return;
      }
      const { data } = await api.post(`/mobile-payments/${publicAccess ? 'public/' : ''}balance`, publicAccess
        ? { ...(schoolCode ? { schoolCode } : {}), studentNumber: studentIdentifier, ...(productCategory ? { category: productCategory } : {}) }
        : { studentNumber: studentIdentifier, ...(productCategory ? { category: productCategory } : {}) });
      if (publicAccess && data.school) {
        setSchoolCode(data.school.schoolCode);
        setSelectedSchool(data.school);
      }
      setStudent(data.student);
      setBalances(data.balances || []);
      setStep(productCategory ? 'decision' : 'balances');
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not check this student’s unpaid balance.');
    } finally {
      setLoading(false);
    }
  };

  const chooseOption = (option) => {
    setCategory(option?.category || '');
    setStep('student');
    setError('');
  };

  const submitStudentNumber = (event) => {
    event.preventDefault();
    if (!studentNumber.trim()) {
      setError('Enter the student number or admission number.');
      return;
    }
    void lookupBalances(studentNumber.trim(), category);
  };

  const startPayment = async (productCategory = category) => {
    setCategory(productCategory);
    const balance = balances.find((item) => item.category === productCategory);
    setSchoolAmount(balance?.unpaid > 0 ? String(balance.unpaid) : '');
    setPhoneNumber('');
    setError('');
    setStep('phone');
  };

  const submitPaymentDetails = (event) => {
    event.preventDefault();
    const amount = Number(schoolAmount);
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100_000_000) {
      setError('Enter a whole payment amount from 1 to 100,000,000 RWF.');
      return;
    }
    setError('');
    setStep('school-confirm');
  };

  const confirmPayment = async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.post(`/mobile-payments/${publicAccess ? 'public/' : ''}checkout`, publicAccess
        ? { schoolCode, studentNumber: student.admissionNumber, category, phoneNumber, amount: Number(schoolAmount) }
        : { studentId: student.id, category, phoneNumber, amount: Number(schoolAmount) });
      setTransaction(data);
      setStep('transaction');
    } catch (requestError) {
      const response = requestError.response?.data;
      if (response?.transactionId) {
        setTransaction(response);
        setStep('transaction');
      } else {
        setError(response?.error || 'Could not start the mobile payment.');
      }
    } finally {
      setLoading(false);
    }
  };

  const submitPocketDetails = (event) => {
    event.preventDefault();
    const amount = Number(pocketAmount);
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100_000_000) {
      setError('Enter a whole amount from 1 to 100,000,000 RWF.');
      return;
    }
    setError('');
    setStep('pocket-confirm');
  };

  const confirmPocketPayment = async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.post(`/mobile-payments/${publicAccess ? 'public/' : ''}pocket-money/checkout`, publicAccess
        ? { schoolCode, studentNumber: student.admissionNumber, phoneNumber, amount: Number(pocketAmount) }
        : { studentId: student.id, phoneNumber, amount: Number(pocketAmount) });
      setTransaction(data);
      setStep('transaction');
    } catch (requestError) {
      const response = requestError.response?.data;
      if (response?.transactionId) {
        setTransaction(response);
        setStep('transaction');
      } else {
        setError(response?.error || 'Could not start the pocket money payment.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (step !== 'transaction' || !transaction?.transactionId || transaction.status !== 'pending') return undefined;
    let active = true;
    let checking = false;
    const refreshStatus = async () => {
      if (checking) return;
      checking = true;
      try {
        const { data } = publicAccess
          ? await api.post(`/mobile-payments/public/transactions/${transaction.transactionId}/status`, {
            schoolCode,
            statusToken: transaction.statusToken,
          })
          : await api.get(`/mobile-payments/transactions/${transaction.transactionId}`);
        if (active) {
          setTransaction(data.transaction);
          if (data.transaction.status === 'successful') {
            if (category === 'pocket-money' && !publicAccess) {
              const balanceResult = await api.post('/mobile-payments/pocket-money/balance', { studentId: student.id });
              if (active) setPocketBalance(balanceResult.data.balance);
            } else if (category !== 'pocket-money') {
              const balanceResult = await api.post(`/mobile-payments/${publicAccess ? 'public/' : ''}balance`, publicAccess
                ? { schoolCode, studentNumber: student.admissionNumber, category }
                : { studentId: student.id, category });
              if (active) setBalances(balanceResult.data.balances || []);
            }
          }
        }
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.error || 'Could not refresh the payment status.');
      } finally {
        checking = false;
      }
    };
    const timer = window.setInterval(() => { void refreshStatus(); }, 4000);
    void refreshStatus();
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [step, transaction?.transactionId, transaction?.status, transaction?.statusToken, student?.id, student?.admissionNumber, category, publicAccess, schoolCode]);

  const reset = () => {
    setStep('menu');
    setCategory('');
    setStudentNumber('');
    setStudent(null);
    setBalances([]);
    setPhoneNumber('');
    setTransaction(null);
    setPocketAmount('');
    setPocketBalance(null);
    setError('');
  };

  const selectedBalance = balances.find((balance) => balance.category === category);
  const activeOption = PAYMENT_OPTIONS.find((option) => option.category === category);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 p-5 sm:p-8">
      <button type="button" disabled={step === 'transaction' && transaction?.status === 'pending'} onClick={() => {
        if (step === 'transaction' && transaction?.status === 'pending') return;
        setError('');
        if (step === 'menu') {
          if (onExit) onExit();
          return;
        }
        setStep(step === 'student' ? 'menu'
          : step === 'pocket-details' ? 'student'
            : step === 'pocket-confirm' ? 'pocket-details'
              : step === 'school-confirm' ? 'phone'
                : step === 'phone' ? 'decision'
                  : step === 'decision' || step === 'balances' ? 'student' : 'decision');
      }} className="inline-flex items-center gap-2 text-xs font-bold text-cyan-800 hover:text-cyan-950 disabled:cursor-not-allowed disabled:opacity-40">
        <ArrowLeft size={15} />Back
      </button>

      <section className="rounded-3xl bg-gradient-to-r from-[#09619F] via-[#0966A9] to-[#096BAF] p-6 text-white shadow-xl sm:p-8">
        <div className="flex items-center gap-4">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-white/10 text-cyan-100"><CreditCard size={27} /></div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-teal-200">{selectedSchool?.schoolName || 'School payments'}</p>
            <h1 className="mt-2 font-display text-2xl font-bold sm:text-3xl">{publicAccess ? 'Pay our school' : 'Parent Payments'}</h1>
            <p className="mt-2 text-sm text-slate-300">Check an unpaid balance and pay securely using Mobile Money.</p>
          </div>
        </div>
      </section>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

      {step === 'menu' && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <h2 className="font-display text-lg font-bold text-slate-800">Choose the number related to the payment you want</h2>
        <div className="mt-4 space-y-2">
          {PAYMENT_OPTIONS.map((option) => <button key={option.category} type="button" onClick={() => chooseOption(option)} className="flex w-full items-center gap-4 rounded-xl border border-slate-200 px-4 py-3 text-left text-sm font-semibold text-slate-700 hover:border-cyan-300 hover:bg-cyan-50">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-cyan-100 text-xs font-bold text-cyan-900">{option.number}</span>{option.label}
          </button>)}
          <button type="button" onClick={() => chooseOption(null)} className="flex w-full items-center gap-4 rounded-xl border border-slate-200 px-4 py-3 text-left text-sm font-semibold text-slate-700 hover:border-cyan-300 hover:bg-cyan-50">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-amber-100 text-xs font-bold text-amber-900">0</span>Check unpaid balances
          </button>
        </div>
      </section>}

      {step === 'student' && <form onSubmit={submitStudentNumber} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <h2 className="font-display text-lg font-bold text-slate-800">{category === 'pocket-money' ? 'Student pocket money' : category ? `Check ${activeOption?.label} balance` : 'Check unpaid balances'}</h2>
        <p className="mt-2 text-sm text-slate-500">{publicAccess ? 'Enter the student’s admission number.' : 'Enter the student number or admission number of a child linked to your account.'}</p>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <input autoFocus required maxLength={120} value={studentNumber} onChange={(event) => setStudentNumber(event.target.value)} placeholder={publicAccess ? 'Student admission number' : 'Student number or admission number'} className="min-w-0 flex-1 rounded-xl border border-slate-200 px-4 py-3 text-sm" />
          <button type="submit" disabled={loading} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#147c8f] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{loading ? <LoaderCircle size={16} className="animate-spin" /> : <CircleDollarSign size={16} />}{category === 'pocket-money' ? 'Continue' : 'Check balance'}</button>
        </div>
      </form>}

      {step === 'pocket-details' && student && <form onSubmit={submitPocketDetails} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-800">Add student pocket money</h2>
          <p className="mt-1 text-sm text-slate-500">Enter the Mobile Money number and amount to send.</p>
        </div>
        <label className="block text-xs font-bold text-slate-600">Phone number to pay from
          <span className="mt-2 flex items-center gap-2 rounded-xl border border-slate-200 px-3"><Smartphone size={17} className="shrink-0 text-cyan-700" /><input autoFocus required maxLength={20} inputMode="tel" value={phoneNumber} onChange={(event) => setPhoneNumber(event.target.value)} placeholder="07XXXXXXXX or +2507XXXXXXXX" className="min-w-0 flex-1 py-3 text-sm font-normal outline-none" /></span>
        </label>
        <label className="block text-xs font-bold text-slate-600">Amount (RWF)
          <input required min="1" max="100000000" step="1" type="number" inputMode="numeric" value={pocketAmount} onChange={(event) => setPocketAmount(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal" />
        </label>
        <p className="flex items-start gap-2 text-xs leading-5 text-slate-500"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-emerald-700" />A secure Mobile Money PIN prompt will appear on your phone. The school never receives or stores your PIN.</p>
        <button type="submit" className="rounded-xl bg-[#147c8f] px-5 py-3 text-sm font-bold text-white">Review payment</button>
      </form>}

      {step === 'pocket-confirm' && student && <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wide text-cyan-700">{selectedSchool?.schoolName || student.className || 'Student'}</p>
          <h2 className="mt-1 font-display text-lg font-bold text-slate-800">{student.fullName}</h2>
          <p className="mt-1 text-xs text-slate-500">Admission number: {student.admissionNumber}</p>
        </div>
        <div className="rounded-xl bg-cyan-50 p-4 text-sm text-slate-700">
          <p>Top-up amount: <strong>{money(pocketAmount)}</strong></p>
          <p className="mt-1">Paying from: <strong>{phoneNumber}</strong></p>
          {!publicAccess && <p className="mt-1">Current pocket money: <strong>{money(pocketBalance)}</strong></p>}
        </div>
        <button type="button" disabled={loading} onClick={() => void confirmPocketPayment()} className="inline-flex items-center gap-2 rounded-xl bg-[#147c8f] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">
          {loading ? <LoaderCircle size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}Confirm and send PIN prompt
        </button>
      </section>}

      {(step === 'decision' || step === 'balances') && student && <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wide text-cyan-700">{student.className || 'Student'}</p>
          <h2 className="mt-1 font-display text-lg font-bold text-slate-800">{student.fullName}</h2>
          <p className="mt-1 text-xs text-slate-500">Admission number: {student.admissionNumber || '—'}</p>
        </div>
        {step === 'decision' && selectedBalance && <div className="rounded-xl bg-cyan-50 p-4">
          <p className="text-sm font-semibold text-slate-700">Dear parent, your student’s unpaid {activeOption?.label} is <strong>{money(selectedBalance.unpaid)}</strong>.</p>
          {selectedBalance.carriedUnpaid > 0 && <p className="mt-2 text-sm font-semibold text-amber-800">The previous academic year is closed. {money(selectedBalance.carriedUnpaid)} unpaid from that year has been added to the {selectedBalance.academicYear} balance.</p>}
          {selectedBalance.credit > 0 && <p className="mt-2 text-sm font-semibold text-emerald-700">Available credit for future use: {money(selectedBalance.credit)}</p>}
          {selectedBalance.futureUseFromPriorYear > 0 && <p className="mt-2 text-sm font-semibold text-emerald-700">Future-use credit of {money(selectedBalance.futureUseFromPriorYear)} from the previous year has been applied.</p>}
          <p className="mt-2 text-xs text-slate-500">Choose Pay to enter the amount you want to pay. Any extra will be kept as credit for future school charges.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={() => void startPayment()} className="rounded-xl bg-[#147c8f] px-5 py-3 text-xs font-bold text-white">Pay</button>
            <button type="button" onClick={reset} className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-xs font-bold text-slate-700">2. No</button>
          </div>
          {selectedBalance.unpaid <= 0 && <p className="mt-3 text-xs font-semibold text-emerald-700">There is no unpaid balance. You can pay in advance for future school charges.</p>}
        </div>}
        {step === 'balances' && <div className="space-y-2">
          <h3 className="font-semibold text-slate-700">Unpaid balances</h3>
          {balances.map((balance) => <div key={balance.category} className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center">
            <div><p className="text-sm font-bold text-slate-800">{balance.label}</p><p className="mt-1 text-xs text-slate-500">Unpaid: {money(balance.unpaid)} · Paid: {money(balance.paid)} · Future credit: {money(balance.credit)}</p>{balance.carriedUnpaid > 0 && <p className="mt-1 text-xs font-semibold text-amber-800">Closed-year unpaid carried forward: {money(balance.carriedUnpaid)}</p>}{balance.futureUseFromPriorYear > 0 && <p className="mt-1 text-xs font-semibold text-emerald-700">Prior-year future use applied: {money(balance.futureUseFromPriorYear)}</p>}</div>
            <button type="button" onClick={() => { setCategory(balance.category); void startPayment(balance.category); }} className="rounded-lg bg-[#147c8f] px-4 py-2.5 text-xs font-bold text-white">Pay an amount</button>
          </div>)}
        </div>}
      </section>}

      {step === 'phone' && student && selectedBalance && <form onSubmit={submitPaymentDetails} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <h2 className="font-display text-lg font-bold text-slate-800">Enter payment details</h2>
        <p className="text-sm text-slate-600">{activeOption?.label} for {student.fullName}: unpaid <strong>{money(selectedBalance.unpaid)}</strong></p>
        {selectedBalance.credit > 0 && <p className="text-sm font-semibold text-emerald-700">Available credit for future use: {money(selectedBalance.credit)}</p>}
        <label className="block text-xs font-bold text-slate-600">Amount to pay (RWF)
          <input autoFocus required min="1" max="100000000" step="1" type="number" inputMode="numeric" value={schoolAmount} onChange={(event) => setSchoolAmount(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal" />
        </label>
        <label className="block text-xs font-bold text-slate-600">Enter the phone number to pay from
          <span className="mt-2 flex items-center gap-2 rounded-xl border border-slate-200 px-3"><Smartphone size={17} className="shrink-0 text-cyan-700" /><input required maxLength={20} inputMode="tel" value={phoneNumber} onChange={(event) => setPhoneNumber(event.target.value)} placeholder="07XXXXXXXX or +2507XXXXXXXX" className="min-w-0 flex-1 py-3 text-sm font-normal outline-none" /></span>
        </label>
        <p className="flex items-start gap-2 text-xs leading-5 text-slate-500"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-emerald-700" />After confirmation, Africa’s Talking will send a secure Mobile Money PIN prompt to this phone. The school never receives or stores your PIN.</p>
        <button type="submit" disabled={loading} className="inline-flex items-center gap-2 rounded-xl bg-[#147c8f] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">Review payment</button>
      </form>}

      {step === 'school-confirm' && student && selectedBalance && <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wide text-cyan-700">{selectedSchool?.schoolName || student.className || 'Student'}</p>
          <h2 className="mt-1 font-display text-lg font-bold text-slate-800">{student.fullName}</h2>
          <p className="mt-1 text-xs text-slate-500">Admission number: {student.admissionNumber}</p>
        </div>
        <div className="rounded-xl bg-cyan-50 p-4 text-sm text-slate-700">
          <p>{activeOption?.label} payment: <strong>{money(schoolAmount)}</strong></p>
          <p className="mt-1">Current unpaid amount: <strong>{money(selectedBalance.unpaid)}</strong></p>
          <p className="mt-1">Paying from: <strong>{phoneNumber}</strong></p>
          {Number(schoolAmount) > selectedBalance.unpaid && <p className="mt-2 text-xs font-semibold text-emerald-700">The amount above the current unpaid balance will remain as credit for future school charges.</p>}
        </div>
        <button type="button" disabled={loading} onClick={() => void confirmPayment()} className="inline-flex items-center gap-2 rounded-xl bg-[#147c8f] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">
          {loading ? <LoaderCircle size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}Confirm and send PIN prompt
        </button>
      </section>}

      {step === 'transaction' && transaction && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="flex items-start gap-3">
          {transaction.status === 'successful' ? <CheckCircle2 size={24} className="mt-0.5 text-emerald-600" /> : transaction.status === 'failed' || transaction.status === 'review_required' ? <XCircle size={24} className="mt-0.5 text-rose-600" /> : <LoaderCircle size={24} className="mt-0.5 animate-spin text-cyan-700" />}
          <div>
            <h2 className="font-display text-lg font-bold text-slate-800">{transaction.status === 'successful' ? 'Payment successful' : transaction.status === 'failed' ? 'Payment not completed' : transaction.status === 'review_required' ? 'Payment needs review' : 'Payment request sent'}</h2>
            <p className="mt-2 text-sm text-slate-600">{transaction.status === 'successful' ? `${money(transaction.amount)} ${category === 'pocket-money' ? `has been added to ${student?.fullName}’s pocket money.` : `has been recorded for ${student?.fullName}.`}` : transaction.status === 'failed' ? (transaction.description || 'The payment was not completed. You can start again from the payment menu.') : transaction.status === 'review_required' ? (transaction.description || 'This payment needs verification by the school. Please contact the school before retrying.') : (transaction.description || transaction.error || 'Approve the payment using the PIN prompt sent to your phone. This page will update when the provider confirms the result.')}</p>
            {transaction.status === 'successful' && category === 'pocket-money' && <p className="mt-2 text-xs font-semibold text-emerald-700">New balance: {money(pocketBalance)}</p>}
            {transaction.status === 'successful' && category !== 'pocket-money' && selectedBalance && <p className="mt-2 text-xs text-slate-600">Remaining unpaid: {money(selectedBalance.unpaid)}</p>}
            {transaction.status === 'successful' && category !== 'pocket-money' && selectedBalance?.credit > 0 && <p className="mt-2 text-xs font-semibold text-emerald-700">Available credit for future school charges: {money(selectedBalance.credit)}</p>}
            {transaction.status === 'review_required' && <p className="mt-2 text-xs text-slate-500">Payment reference: {String(transaction.transactionId || transaction.id || '').slice(-8).toUpperCase()}</p>}
            {transaction.status === 'pending' && <p className="mt-2 text-xs text-slate-500">This may take a few moments. Please do not submit another payment while it is pending.</p>}
          </div>
        </div>
        {transaction.status !== 'pending' && <button type="button" onClick={reset} className="mt-5 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-700">Back to payments</button>}
      </section>}

      {loading && step !== 'student' && <p className="text-center text-xs text-slate-500">Loading…</p>}
    </div>
  );
}
