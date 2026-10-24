import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays, Check, ChevronLeft, ChevronRight, Download, Eye,
  FileText, Info, LoaderCircle, Mail, RefreshCw, RotateCcw, Search, Share2, X,
} from 'lucide-react';
import api, { API_ORIGIN } from '../lib/api';

const PAGE_SIZE = 100;
const money = (value) => `${Number(value || 0).toLocaleString()} RWF`;
const shortDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
};
const shortTime = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};
const dateInput = (date) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
};
const today = dateInput(new Date());
const firstOfMonth = `${today.slice(0, 7)}-01`;
const photoUrl = (key) => {
  if (!key) return '';
  return /^https?:\/\//i.test(key) ? key : `${API_ORIGIN}${key.startsWith('/') ? '' : '/'}${key}`;
};
const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2)
  .map((part) => part[0]).join('').toUpperCase() || 'ST';
const rowList = (value) => {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string') return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};
const channelName = (channel) => ({
  web: 'Mobile Money',
  ussd: 'USSD',
  manual: 'Manual',
  bank: 'Bank Transfer',
  cash: 'Cash',
})[String(channel || '').toLowerCase()] || channel || 'Manual';

const inputClass = 'h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-normal text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100';
const buttonClass = 'inline-flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-50';

export default function FinancePaymentHistoryPage({ user }) {
  const isParent = user?.role === 'parent';
  const [students, setStudents] = useState([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [searchMode, setSearchMode] = useState('name');
  const [studentResultsOpen, setStudentResultsOpen] = useState(false);
  const [studentId, setStudentId] = useState('');
  const [email, setEmail] = useState(user?.email || '');
  const [startDate, setStartDate] = useState(firstOfMonth);
  const [endDate, setEndDate] = useState(today);
  const [reports, setReports] = useState([]);
  const [reportSearch, setReportSearch] = useState('');
  const [reportPage, setReportPage] = useState(1);
  const [reportTotal, setReportTotal] = useState(0);
  const [selectedReport, setSelectedReport] = useState(null);
  const [reportDetails, setReportDetails] = useState(null);
  const [shareReport, setShareReport] = useState(null);
  const [shareEmail, setShareEmail] = useState('');
  const [pdfUrl, setPdfUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadStudents = useCallback(async (search = '') => {
    const { data } = await api.get('/finance/payment-history/students', {
      params: search ? { search } : {},
    });
    if (!Array.isArray(data.students)) throw new Error('Student search returned an invalid response.');
    setStudents(data.students);
  }, []);

  const loadReports = useCallback(async (page = reportPage) => {
    const { data } = await api.get('/finance/payment-history/reports', { params: { page } });
    if (!Array.isArray(data.reports) || !Number.isFinite(Number(data.total))) {
      throw new Error('Payment history response is incomplete.');
    }
    setReports(data.reports);
    setReportTotal(Number(data.total));
  }, [reportPage]);

  const refresh = useCallback(async () => {
    try {
      await Promise.all([loadStudents(), loadReports()]);
    } catch (requestError) {
      setError(requestError.response?.data?.error || requestError.message || 'Could not load payment history.');
    } finally {
      setLoading(false);
    }
  }, [loadReports, loadStudents]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadStudents(studentSearch.trim()).catch((requestError) => {
        setError(requestError.response?.data?.error || requestError.message || 'Could not search students.');
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [loadStudents, studentSearch]);

  useEffect(() => () => {
    if (pdfUrl) URL.revokeObjectURL(pdfUrl);
  }, [pdfUrl]);

  const selectedStudent = students.find((student) => String(student.id) === String(studentId));
  const matchingStudents = useMemo(() => {
    const query = studentSearch.trim().toLowerCase();
    const matches = query
      ? students.filter((student) => {
        const value = searchMode === 'admission'
          ? student.admissionNumber
          : student.fullName;
        return String(value || '').toLowerCase().includes(query);
      })
      : students;
    return matches.slice(0, 6);
  }, [searchMode, studentSearch, students]);

  const historyRows = useMemo(() => reports.flatMap((report) => rowList(report.paymentRows)
    .map((payment, index) => ({
      ...payment,
      rowKey: `${report.id}-${payment.paymentId || index}`,
      reportId: report.id,
      reportCode: report.reportCode,
      studentName: report.studentName,
      admissionNumber: report.admissionNumber,
      requestedByName: report.requestedByName,
      requestedByRole: report.requestedByRole,
      recipientEmail: report.recipientEmail,
      createdAt: report.createdAt,
      emailSentAt: report.emailSentAt,
      emailError: report.emailError,
    }))), [reports]);

  const filteredHistory = useMemo(() => {
    const query = reportSearch.trim().toLowerCase();
    if (!query) return historyRows;
    return historyRows.filter((row) => [
      row.studentName, row.admissionNumber, row.category, row.amount, row.reference,
      row.payerName, row.channel, row.status, row.recordedBy, row.requestedByName,
      row.recipientEmail, row.reportCode,
    ].some((value) => String(value || '').toLowerCase().includes(query)));
  }, [historyRows, reportSearch]);

  const selectStudent = (student) => {
    setStudentId(String(student.id));
    setStudentSearch(student.fullName);
    setStudentResultsOpen(false);
    if (isParent && student.parentEmail) setEmail(student.parentEmail);
  };

  const resetForm = () => {
    setStudentId('');
    setStudentSearch('');
    setSearchMode('name');
    setStudentResultsOpen(false);
    setEmail(isParent ? user?.email || '' : '');
    setStartDate(firstOfMonth);
    setEndDate(today);
    setError('');
    setNotice('');
  };

  const createReport = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const { data } = await api.post('/finance/payment-history/reports', {
        studentId: Number(studentId), email: email.trim(), startDate, endDate,
      });
      setNotice(data.message || 'Payment history report created.');
      setReportPage(1);
      await loadReports(1);
      if (data.report?.id) await openReport(data.report.id);
    } catch (requestError) {
      setError(requestError.response?.data?.error || requestError.message || 'Could not create the payment history report.');
    } finally {
      setBusy(false);
    }
  };

  const clearPdf = () => {
    if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    setPdfUrl('');
  };

  const openReport = async (id) => {
    setError('');
    setBusy(true);
    clearPdf();
    try {
      const [{ data }, pdfResponse] = await Promise.all([
        api.get(`/finance/payment-history/reports/${id}`),
        api.get(`/finance/payment-history/reports/${id}/pdf`, { responseType: 'blob' }),
      ]);
      setPdfUrl(URL.createObjectURL(pdfResponse.data));
      setReportDetails(data);
      setSelectedReport(data.report);
    } catch (requestError) {
      setError(requestError.response?.data?.error || requestError.message || 'Could not open this payment report.');
    } finally {
      setBusy(false);
    }
  };

  const downloadReport = async (report) => {
    setError('');
    setBusy(true);
    try {
      const { data } = await api.get(`/finance/payment-history/reports/${report.id}/pdf`, {
        params: { download: 'true' }, responseType: 'blob',
      });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${report.reportCode}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      setError(requestError.response?.data?.error || requestError.message || 'Could not download this payment report.');
    } finally {
      setBusy(false);
    }
  };

  const share = async (event) => {
    event.preventDefault();
    if (!shareReport) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const { data } = await api.post(`/finance/payment-history/reports/${shareReport.id}/share`, {
        email: shareEmail.trim(),
      });
      setNotice(data.message || 'Payment history shared.');
      setShareReport(null);
      setShareEmail('');
      await loadReports();
    } catch (requestError) {
      setError(requestError.response?.data?.error || requestError.message || 'Could not share this payment report.');
    } finally {
      setBusy(false);
    }
  };

  return <div className="mx-auto w-full max-w-7xl space-y-4 p-3 sm:p-5">
    <div className="flex items-start gap-3 rounded-lg border-l-4 border-emerald-500 bg-emerald-50 px-4 py-3 text-xs leading-5 text-emerald-900 shadow-sm">
      <Info size={17} className="mt-0.5 shrink-0 text-emerald-700" />
      <p>Search a student and generate payment history for a selected period. You can view, share, or download the report.</p>
      <button type="button" onClick={() => { setLoading(true); setError(''); void refresh(); }}
        disabled={loading} aria-label="Refresh payment history"
        className="ml-auto rounded-md p-1 text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50">
        <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
      </button>
    </div>

    {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">{error}</div>}
    {notice && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">{notice}</div>}

    <form onSubmit={createReport} className="grid items-stretch gap-3 lg:grid-cols-2">
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-4 flex items-center gap-3">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald-600 text-sm font-extrabold text-white shadow-sm">1</span>
          <h1 className="font-display text-base font-bold text-[#102d66]">Search Student</h1>
        </div>
        {!isParent && <fieldset className="mb-3 flex flex-wrap gap-x-5 gap-y-2 text-[11px] text-slate-600">
          <legend className="sr-only">Student search method</legend>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input type="radio" name="student-search-mode" checked={searchMode === 'name'}
              onChange={() => { setSearchMode('name'); setStudentSearch(''); setStudentId(''); }}
              className="accent-blue-600" />
            By Student Name
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input type="radio" name="student-search-mode" checked={searchMode === 'admission'}
              onChange={() => { setSearchMode('admission'); setStudentSearch(''); setStudentId(''); }}
              className="accent-blue-600" />
            By Admission Number
          </label>
        </fieldset>}
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-3 top-3 text-slate-400" />
          <input value={studentSearch}
            onFocus={() => setStudentResultsOpen(true)}
            onChange={(event) => {
              setStudentSearch(event.target.value);
              setStudentId('');
              setStudentResultsOpen(true);
            }}
            placeholder={searchMode === 'admission' ? 'Search by admission number...' : 'Search student by name...'}
            aria-label={searchMode === 'admission' ? 'Search student by admission number' : 'Search student by name'}
            aria-expanded={studentResultsOpen && matchingStudents.length > 0}
            className={`${inputClass} pl-9`} />
          {studentResultsOpen && !studentId && <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-xl">
            {loading && <p className="px-3 py-2 text-xs text-slate-500">Loading students...</p>}
            {!loading && matchingStudents.map((student) => <button key={student.id} type="button"
              onClick={() => selectStudent(student)}
              className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition hover:bg-blue-50">
              {student.photoKey
                ? <img src={photoUrl(student.photoKey)} alt="" className="h-9 w-9 rounded-full object-cover" />
                : <span className="grid h-9 w-9 place-items-center rounded-full bg-slate-100 text-xs font-bold text-slate-600">{initials(student.fullName)}</span>}
              <span className="min-w-0">
                <b className="block truncate text-xs text-slate-800">{student.fullName}</b>
                <small className="block truncate text-[10px] text-slate-500">
                  Admission No: {student.admissionNumber} · Class: {student.className || 'Not recorded'}
                </small>
              </span>
            </button>)}
            {!loading && !matchingStudents.length && <p className="px-3 py-2 text-xs text-slate-500">No students match this search.</p>}
          </div>}
        </div>
        {selectedStudent && <div className="mt-3 flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          {selectedStudent.photoKey
            ? <img src={photoUrl(selectedStudent.photoKey)} alt={`${selectedStudent.fullName} profile`}
              className="h-12 w-12 shrink-0 rounded-full border-2 border-white object-cover shadow-sm" />
            : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-blue-100 text-sm font-bold text-blue-800">{initials(selectedStudent.fullName)}</span>}
          <span className="min-w-0 flex-1">
            <b className="block truncate text-xs text-[#102d66]">{selectedStudent.fullName}</b>
            <small className="mt-0.5 block text-[10px] leading-4 text-slate-600">
              Admission No: {selectedStudent.admissionNumber} <span className="px-1 text-slate-300">|</span>
              Class: {selectedStudent.className || 'Not recorded'}
            </small>
            {!isParent && selectedStudent.schoolName && <small className="block truncate text-[10px] text-slate-500">{selectedStudent.schoolName}</small>}
          </span>
          <button type="button" onClick={() => { setStudentId(''); setStudentSearch(''); setStudentResultsOpen(true); }}
            aria-label="Remove selected student" className="rounded-md p-1.5 text-slate-400 hover:bg-white hover:text-rose-600">
            <X size={15} />
          </button>
        </div>}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-4 flex items-center gap-3">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald-600 text-sm font-extrabold text-white shadow-sm">2</span>
          <h2 className="font-display text-base font-bold text-[#102d66]">Report Options</h2>
        </div>
        <div className="grid gap-3">
          <label className="grid gap-1.5 text-[11px] font-bold text-slate-700">
            Parent Email (Optional)
            <span className="relative">
              <Mail size={14} className="pointer-events-none absolute left-3 top-3 text-slate-400" />
              <input type="email" value={email} onChange={(event) => setEmail(event.target.value)}
                maxLength={190} placeholder="parent@example.com" className={`${inputClass} pl-9`} />
            </span>
            <small className="font-normal text-slate-500">Leave blank to generate and download the report without emailing it.</small>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="grid gap-1.5 text-[11px] font-bold text-slate-700">
              From Date
              <span className="relative">
                <CalendarDays size={14} className="pointer-events-none absolute left-3 top-3 text-slate-500" />
                <input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)}
                  required max={endDate} className={`${inputClass} pl-9`} />
              </span>
            </label>
            <label className="grid gap-1.5 text-[11px] font-bold text-slate-700">
              To Date
              <span className="relative">
                <CalendarDays size={14} className="pointer-events-none absolute left-3 top-3 text-slate-500" />
                <input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)}
                  required min={startDate} className={`${inputClass} pl-9`} />
              </span>
            </label>
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="submit" disabled={busy || loading || !studentId || endDate < startDate}
              className={`${buttonClass} flex-1 bg-emerald-600 text-white shadow-sm hover:bg-emerald-700`}>
              {busy ? <LoaderCircle size={15} className="animate-spin" /> : <FileText size={15} />}
              Generate Report
            </button>
            <button type="button" onClick={resetForm} disabled={busy}
              className={`${buttonClass} border border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200`}>
              <RotateCcw size={15} /> Reset
            </button>
          </div>
        </div>
      </section>
    </form>

    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
        <div className="flex items-center gap-3">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-emerald-600 text-sm font-extrabold text-white shadow-sm">3</span>
          <div>
            <h2 className="font-display text-base font-bold text-[#102d66]">Payment History Records</h2>
            <p className="text-[10px] text-slate-500">
            {filteredHistory.length} payment record{filteredHistory.length === 1 ? '' : 's'} on this page · {reportTotal} saved report{reportTotal === 1 ? '' : 's'}
            </p>
          </div>
        </div>
      </div>
      <div className="px-3 pb-3">
        <label className="relative block">
          <Search size={14} className="pointer-events-none absolute left-3 top-3 text-slate-400" />
          <input value={reportSearch} onChange={(event) => setReportSearch(event.target.value)}
            placeholder="Search in records..." aria-label="Search payment history records"
            className={`${inputClass} pl-9`} />
        </label>
      </div>
      <div className="overflow-x-auto px-3 pb-2">
        <table className="w-full min-w-[1020px] border-collapse text-left text-[10px]">
          <thead className="bg-[#edf5fb] text-[9px] font-bold uppercase tracking-wide text-slate-600">
            <tr>{['#', 'Date & Time', 'Student', 'Category', 'Amount (RWF)', 'Payment Method', 'Processed By', 'Email Sent To', 'Action'].map((label) =>
              <th key={label} className="border border-slate-200 px-2.5 py-2.5">{label}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && <tr><td colSpan="9" className="px-4 py-12 text-center text-slate-500">
              <LoaderCircle size={16} className="mr-2 inline animate-spin" />Loading payment records…
            </td></tr>}
            {!loading && filteredHistory.map((row, index) => <tr key={row.rowKey} className="transition hover:bg-blue-50/60">
              <td className="border-x border-slate-100 px-2.5 py-2.5 text-slate-500">{(reportPage - 1) * PAGE_SIZE + index + 1}</td>
              <td className="border-x border-slate-100 px-2.5 py-2.5 text-slate-600">
                <span className="block whitespace-nowrap">{shortDate(row.paidAt)}</span>
                <small className="whitespace-nowrap">{shortTime(row.paidAt)}</small>
              </td>
              <td className="border-x border-slate-100 px-2.5 py-2.5">
                <b className="block max-w-36 truncate text-[#102d66]">{row.studentName}</b>
                <small className="text-slate-500">{row.admissionNumber}</small>
              </td>
              <td className="border-x border-slate-100 px-2.5 py-2.5 text-slate-700">{row.category || '—'}</td>
              <td className="border-x border-slate-100 px-2.5 py-2.5 font-semibold text-slate-800">{money(row.amount)}</td>
              <td className="border-x border-slate-100 px-2.5 py-2.5 text-slate-600">{channelName(row.channel)}</td>
              <td className="border-x border-slate-100 px-2.5 py-2.5">
                <span className="block max-w-36 truncate text-slate-700">{row.recordedBy || row.requestedByName || '—'}</span>
                <small className={`font-semibold ${row.status === 'paid' ? 'text-emerald-700' : row.status === 'cancelled' ? 'text-rose-700' : 'text-amber-700'}`}>
                  {row.status || 'unknown'}
                </small>
              </td>
              <td className="border-x border-slate-100 px-2.5 py-2.5">
                <span className="block max-w-36 truncate text-slate-600">{row.recipientEmail || '—'}</span>
                <small className={row.emailSentAt ? 'text-emerald-700' : row.emailError ? 'text-rose-700' : 'text-slate-500'}>
                  {row.emailSentAt ? 'Sent' : row.emailError ? 'Delivery failed' : row.recipientEmail ? 'Not confirmed' : 'Download only'}
                </small>
              </td>
              <td className="border-x border-slate-100 px-2 py-2">
                <div className="flex items-center gap-1">
                  <button type="button" title={`View ${row.reportCode}`} aria-label={`View ${row.reportCode}`}
                    onClick={() => void openReport(row.reportId)} disabled={busy}
                    className="grid h-7 w-7 place-items-center rounded-md bg-blue-50 text-blue-600 transition hover:bg-blue-100 disabled:opacity-50"><Eye size={14} /></button>
                  <button type="button" title={`Share ${row.reportCode}`} aria-label={`Share ${row.reportCode}`}
                    onClick={() => { setShareReport(row); setShareEmail(row.recipientEmail || ''); }}
                    className="grid h-7 w-7 place-items-center rounded-md bg-emerald-50 text-emerald-700 transition hover:bg-emerald-100"><Share2 size={14} /></button>
                  <button type="button" title={`Download ${row.reportCode}`} aria-label={`Download ${row.reportCode}`}
                    onClick={() => void downloadReport(row)} disabled={busy}
                    className="grid h-7 w-7 place-items-center rounded-md bg-amber-50 text-amber-700 transition hover:bg-amber-100 disabled:opacity-50"><Download size={14} /></button>
                </div>
              </td>
            </tr>)}
            {!loading && !filteredHistory.length && <tr><td colSpan="9" className="px-5 py-12 text-center text-xs text-slate-500">
              {reportSearch ? 'No records match your search.' : 'No saved payment records yet. Search for a student and generate a report to get started.'}
            </td></tr>}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-[10px] text-slate-500">
        <span>Page {reportPage} · Showing records from saved reports {reportTotal ? (reportPage - 1) * PAGE_SIZE + 1 : 0}–{Math.min(reportPage * PAGE_SIZE, reportTotal)} of {reportTotal}</span>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => { setLoading(true); setReportPage((page) => Math.max(1, page - 1)); }}
            disabled={loading || reportPage <= 1} aria-label="Previous page"
            className="grid h-8 w-8 place-items-center rounded-md border border-slate-200 hover:bg-slate-50 disabled:opacity-40"><ChevronLeft size={15} /></button>
          <span className="grid h-8 min-w-8 place-items-center rounded-md bg-blue-700 px-2 font-bold text-white">{reportPage}</span>
          <button type="button" onClick={() => { setLoading(true); setReportPage((page) => Math.min(Math.ceil(reportTotal / PAGE_SIZE), page + 1)); }}
            disabled={loading || reportPage >= Math.ceil(reportTotal / PAGE_SIZE)} aria-label="Next page"
            className="grid h-8 w-8 place-items-center rounded-md border border-slate-200 hover:bg-slate-50 disabled:opacity-40"><ChevronRight size={15} /></button>
        </div>
      </div>
    </section>

    {selectedReport && <div className="fixed inset-0 z-[100] grid place-items-center bg-slate-950/60 p-3 sm:p-6">
      <section className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <header className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div><p className="text-[10px] font-bold uppercase tracking-widest text-cyan-700">{selectedReport.schoolName}</p>
            <h2 className="font-display text-lg font-bold text-slate-900">{selectedReport.studentName} · {selectedReport.reportCode}</h2></div>
          <button type="button" onClick={() => { setSelectedReport(null); setReportDetails(null); clearPdf(); }}
            aria-label="Close report" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
        </header>
        <div className="min-h-0 flex-1 bg-slate-100 p-3 sm:p-5">
          {pdfUrl && <iframe title={`Payment history report ${selectedReport.reportCode}`} src={pdfUrl}
            className="h-full min-h-[60vh] w-full rounded-lg bg-white" />}
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
          <p className="text-xs text-slate-500">{reportDetails?.report?.recipientEmail} · {reportDetails?.shares?.length || 0} successful shares</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => { setShareReport(selectedReport); setShareEmail(selectedReport.recipientEmail || ''); }}
              className="inline-flex items-center gap-2 rounded-lg border border-violet-200 px-3 py-2 text-xs font-bold text-violet-800 hover:bg-violet-50"><Share2 size={14} /> Share</button>
            <button type="button" onClick={() => void downloadReport(selectedReport)}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-800 px-3 py-2 text-xs font-bold text-white hover:bg-cyan-900"><Download size={14} /> Download PDF</button>
          </div>
        </footer>
      </section>
    </div>}

    {shareReport && <div className="fixed inset-0 z-[110] grid place-items-center bg-slate-950/60 p-4">
      <form onSubmit={share} className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wider text-violet-700">Share PDF report</p>
          <h2 className="mt-1 font-display text-lg font-bold text-slate-900">{shareReport.studentName} · {shareReport.reportCode}</h2></div>
          <button type="button" onClick={() => setShareReport(null)} aria-label="Close share dialog"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={17} /></button></div>
        <label className="grid gap-1.5 text-xs font-bold text-slate-600">Recipient email
          <input type="email" required maxLength={190} value={shareEmail} onChange={(event) => setShareEmail(event.target.value)}
            className={`${inputClass}`} />
        </label>
        <button type="submit" disabled={busy}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-violet-700 px-4 py-3 text-sm font-bold text-white hover:bg-violet-800 disabled:opacity-50">
          {busy ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />} Email report
        </button>
      </form>
    </div>}
  </div>;
}
