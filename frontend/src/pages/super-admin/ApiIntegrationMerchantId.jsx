import { useCallback, useEffect, useState } from 'react';
import { KeyRound, RefreshCw, ShieldCheck } from 'lucide-react';
import api from '../../lib/api';

const emptyStatus = { configured: false, maskedMerchantId: null };

export default function ApiIntegrationMerchantId() {
  const [status, setStatus] = useState(emptyStatus);
  const [merchantId, setMerchantId] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/platform-admin/integrations/kitovu-merchant-id');
      setStatus({ ...emptyStatus, ...data });
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Kitovu Merchant ID status could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const save = async (event) => {
    event.preventDefault();
    if (confirmation !== 'UPDATE') {
      setError('Type UPDATE to confirm this system-wide Merchant ID change.');
      return;
    }
    const value = merchantId.trim();
    if (!value) {
      setError('Enter the Merchant ID provided by Kitovu.');
      return;
    }
    if (!window.confirm('Update the Merchant ID used by all Kitovu student validations?')) return;

    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await api.patch('/platform-admin/integrations/kitovu-merchant-id', {
        merchantId: value,
        confirmation,
      });
      setStatus({ configured: data.configured, maskedMerchantId: data.maskedMerchantId });
      setMerchantId('');
      setConfirmation('');
      setSuccess(data.message || 'Kitovu Merchant ID updated.');
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Kitovu Merchant ID could not be updated.');
    } finally {
      setSaving(false);
    }
  };

  return <div className="space-y-5">
    <header className="relative isolate overflow-hidden rounded-3xl bg-gradient-to-br from-[#17333d] via-[#175365] to-[#168594] px-5 py-6 text-white shadow-lg sm:px-7">
      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-teal-100">Super Admin · API Integration</p>
      <h2 className="mt-2 font-display text-2xl font-bold tracking-tight sm:text-3xl">Kitovu Merchant ID</h2>
      <p className="mt-2 max-w-2xl text-xs leading-5 text-white/75">Configure the system-wide Merchant ID Kitovu sends in the schoolId field.</p>
    </header>

    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">{error}</div>}
    {success && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">{success}</div>}

    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-cyan-50 text-cyan-800"><KeyRound size={18} /></span>
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-sm font-extrabold text-[#17345e]">System-wide identifier</h3>
          <p className="mt-1 text-[11px] leading-5 text-slate-600">
            Kitovu's student-validation request puts this value in <code>schoolId</code>. Inoni checks the Merchant ID, then searches active schools using the student's admission number. If that number matches students in multiple schools, validation is rejected rather than returning the wrong student's information.
          </p>
          {!loading && !status.configured && <p className="mt-2 text-[11px] font-semibold leading-5 text-amber-800">
            Until this system-wide value is configured, the existing per-school schoolId lookup remains active.
          </p>}
          <p className="mt-2 text-[11px] leading-5 text-slate-600">
            This is separate from the KitovuPay API key and secret used for payment requests.
          </p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-3 text-[11px]">
        <ShieldCheck size={16} className={status.configured ? 'text-emerald-600' : 'text-amber-600'} />
        {loading ? 'Checking configuration...' : status.configured
          ? `Configured: ${status.maskedMerchantId}`
          : 'Not configured'}
      </div>

      <form onSubmit={save} className="mt-5 space-y-3">
        <div>
          <label htmlFor="kitovu-merchant-id" className="block text-[11px] font-bold text-slate-800">New Merchant ID</label>
          <input
            id="kitovu-merchant-id"
            type="password"
            autoComplete="new-password"
            maxLength={256}
            value={merchantId}
            onChange={(event) => setMerchantId(event.target.value)}
            placeholder="Enter the system Merchant ID from Kitovu"
            className="mt-2 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 outline-none focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100"
            disabled={loading || saving}
            required
          />
        </div>
        <div>
          <label htmlFor="kitovu-merchant-id-confirmation" className="block text-[11px] font-bold text-slate-800">Confirm change</label>
          <input
            id="kitovu-merchant-id-confirmation"
            type="text"
            autoComplete="off"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            placeholder="Type UPDATE"
            className="mt-2 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 outline-none focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100"
            disabled={loading || saving}
            required
          />
        </div>
        <button
          type="submit"
          disabled={loading || saving || !merchantId.trim() || confirmation !== 'UPDATE'}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-cyan-800 px-4 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-cyan-900 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RefreshCw size={14} className={saving ? 'animate-spin' : ''} />
          {saving ? 'Saving...' : 'Save Merchant ID'}
        </button>
      </form>

      <p className="mt-4 border-t border-slate-100 pt-3 text-[10px] leading-4 text-slate-500">
        Only an active Super Admin can change this value. It is encrypted at rest, never returned unmasked, recorded in the platform audit log, and takes effect immediately. Re-enter it if JWT_SECRET is rotated.
      </p>
    </section>
  </div>;
}
