import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Armchair, ArrowRight, CalendarDays, Check, ChevronDown, CircleAlert, CircleCheck, GraduationCap, Trash2,
  ClipboardList, Clock3, Download, Eye, FileText, MapPin, Pencil, Plus, Printer, Share2, Upload,
  RefreshCw, Search, Settings2, ShieldCheck, Users, WandSparkles, X,
} from 'lucide-react';
import api from '../lib/api';

const managerRoles = new Set(['dos', 'admin', 'school_director', 'school_admin']);
const allocationTabByPage = {
  'exam-allocation-dashboard': 'dashboard',
  'exam-allocation-rooms': 'rooms',
  'exam-allocation-sessions': 'sessions',
  'exam-allocation-settings': 'settings',
  'exam-allocation-seating': 'seating',
  'exam-allocation-reports': 'reports',
  'exam-allocation-activity': 'activity',
};

const activityDetailLabels = {
  allocationId: 'Allocation',
  capacity: 'Capacity',
  clonedFromSessionId: 'Copied from session',
  examName: 'Examination',
  previousStatus: 'Previous status',
  reason: 'Reason',
  rowNumber: 'Row',
  seatNumber: 'Seat',
  seed: 'Randomization seed',
  separationLimitations: 'Separation notes',
  students: 'Students',
  roomId: 'Room',
};

function count(value) {
  return Number(value || 0);
}

function dateValue(value) {
  return String(value || '').slice(0, 10);
}

function timeValue(value) {
  return String(value || '').slice(0, 5);
}

function formatDate(value) {
  if (!value) return '—';
  return new Date(`${dateValue(value)}T00:00:00`).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function activityLabel(action) {
  return ({
    session_created: 'Examination session created',
    session_updated: 'Examination session updated',
    settings_updated: 'Allocation settings saved',
    allocation_generated: 'Seating allocation generated',
    allocation_published: 'Seating allocation published',
    allocation_reset: 'Seating allocation reset',
    seat_adjusted: 'Student seat adjusted',
    session_completed: 'Examination session completed',
  })[action] || String(action || '').replaceAll('_', ' ');
}

function activityDetails(details) {
  if (typeof details === 'string') return details || '—';
  if (!details || typeof details !== 'object' || Array.isArray(details)) return '—';
  return Object.entries(details)
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .map(([key, value]) => `${activityDetailLabels[key] || key}: ${typeof value === 'object' ? JSON.stringify(value) : value}`)
    .join(' · ') || '—';
}

function StatusPill({ status }) {
  const tone = status === 'published'
    ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
    : status === 'allocated'
      ? 'bg-cyan-50 text-cyan-800 ring-cyan-200'
      : status === 'completed'
        ? 'bg-slate-100 text-slate-600 ring-slate-200'
        : 'bg-amber-50 text-amber-800 ring-amber-200';
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold capitalize ring-1 ring-inset ${tone}`}>{status || 'draft'}</span>;
}

function Field({ label, children, className = '' }) {
  return <label className={`grid gap-1.5 text-sm font-semibold text-slate-700 ${className}`}>
    <span>{label}</span>{children}
  </label>;
}

const inputClass = 'min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-cyan-600 focus:ring-4 focus:ring-cyan-100';
const buttonPrimary = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#0f6a8a] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-[#0a5975] hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50';
const buttonSecondary = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 shadow-sm transition hover:-translate-y-0.5 hover:border-cyan-300 hover:bg-cyan-50 hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-50';
const classSeatTones = [
  'border-cyan-200 bg-cyan-50 hover:border-cyan-500 hover:bg-cyan-100',
  'border-violet-200 bg-violet-50 hover:border-violet-500 hover:bg-violet-100',
  'border-amber-200 bg-amber-50 hover:border-amber-500 hover:bg-amber-100',
  'border-emerald-200 bg-emerald-50 hover:border-emerald-500 hover:bg-emerald-100',
  'border-rose-200 bg-rose-50 hover:border-rose-500 hover:bg-rose-100',
  'border-blue-200 bg-blue-50 hover:border-blue-500 hover:bg-blue-100',
];

function Modal({ title, onClose, children, wide = false }) {
  return <div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/45 p-4" role="presentation" onMouseDown={(event) => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section role="dialog" aria-modal="true" aria-label={title} className={`max-h-[92vh] w-full overflow-y-auto rounded-[24px] border border-white/60 bg-white p-5 shadow-[0_30px_90px_rgba(2,20,30,0.3)] sm:p-7 ${wide ? 'max-w-2xl' : 'max-w-lg'}`}>
      <header className="mb-6 flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
        <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Exam Allocation</p><h2 className="mt-1 text-xl font-black text-slate-900">{title}</h2></div>
        <button type="button" onClick={onClose} aria-label="Close dialog" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
      </header>
      {children}
    </section>
  </div>;
}

export default function ExamAllocationPage({ user, activePage, onNavigate }) {
  const [dashboard, setDashboard] = useState(null);
  const [studentSchedule, setStudentSchedule] = useState(null);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const activeTab = allocationTabByPage[activePage] || 'dashboard';
  const navigateToTab = (tab) => onNavigate?.(`exam-allocation-${tab}`);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [roomModal, setRoomModal] = useState(null);
  const [sessionModal, setSessionModal] = useState(null);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [printingSlip, setPrintingSlip] = useState(false);
  const [csvImporting, setCsvImporting] = useState(false);
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [roomFilter, setRoomFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [preview, setPreview] = useState(null);
  const [blockedSeatOverrides, setBlockedSeatOverrides] = useState({});
  const [reportType, setReportType] = useState('allocations');
  const [reportData, setReportData] = useState(null);
  const canManage = managerRoles.has(user?.role);
  const hasSelectedSession = dashboard?.sessions?.some((session) => String(session.id) === String(selectedSessionId));
  const sessionId = hasSelectedSession ? selectedSessionId : dashboard?.sessions?.[0]?.id || '';
  const loading = ['student', 'parent'].includes(user?.role)
    ? studentSchedule === null && !error
    : dashboard === null && !error;
  const currentSession = dashboard?.currentSession;
  const stats = dashboard?.stats || {};
  const rooms = dashboard?.rooms || [];
  const classes = dashboard?.classes || [];
  const sessions = dashboard?.sessions || [];
  const subjects = dashboard?.subjects || [];
  const staff = dashboard?.staff || [];

  const selectSession = (value) => {
    setSelectedSessionId(String(value));
    setPreview(null);
    setReportData(null);
    setRoomFilter('all');
    setStatusFilter('all');
  };

  const dashboardRequest = useCallback(() => api.get('/exam-allocation/dashboard', {
    params: sessionId ? { sessionId } : {},
  }), [sessionId]);

  const loadDashboard = useCallback(async () => {
    try {
      const { data } = await dashboardRequest();
      setError('');
      setDashboard(data);
    } catch (requestError) {
      setError(requestError.response?.data?.error || requestError.message || 'Could not load examination allocation.');
    }
  }, [dashboardRequest]);

  useEffect(() => {
    let active = true;
    if (['student', 'parent'].includes(user?.role)) {
      const scheduleRoute = user.role === 'parent'
        ? '/exam-allocation/parent/allocations'
        : '/exam-allocation/student/allocations';
      api.get(scheduleRoute)
        .then(({ data }) => {
          if (active) {
            setError('');
            setStudentSchedule(data.allocations || []);
          }
        })
        .catch((requestError) => {
          if (active) setError(requestError.response?.data?.error || requestError.message || 'Could not load your examination schedule.');
        });
      return () => { active = false; };
    }
    dashboardRequest()
      .then(({ data }) => {
        if (active) {
          setError('');
          setDashboard(data);
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.error || requestError.message || 'Could not load examination allocation.');
      });
    return () => { active = false; };
  }, [dashboardRequest, user?.role]);

  const runAction = async (action) => {
    setSaving(true);
    setError('');
    try {
      await action();
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.response?.data?.error || requestError.message || 'The requested change could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const printStudentSlip = () => {
    document.body.classList.add('print-exam-slip');
    setPrintingSlip(true);
    window.addEventListener('afterprint', () => {
      document.body.classList.remove('print-exam-slip');
      setPrintingSlip(false);
    }, { once: true });
    window.print();
  };

  const openSessionModal = (session = null) => {
    const current = session || currentSession?.session;
    setSessionModal(current ? {
      id: current.id,
      examName: current.examName || '',
      academicYear: current.academicYear || '',
      term: current.term || '',
      examDate: dateValue(current.examDate),
      startTime: timeValue(current.startTime),
      endTime: timeValue(current.endTime),
      subjectId: current.subjectId ? String(current.subjectId) : '',
      invigilators: (currentSession?.invigilators || []).map((item) => ({
        teacherId: String(item.teacherId),
        roomId: item.roomId ? String(item.roomId) : '',
      })),
      classIds: (current.classIds || currentSession?.classes?.map((item) => item.id) || []).map(String),
      roomIds: (current.roomIds || currentSession?.rooms?.map((item) => item.id) || []).map(String),
    } : {
      examName: '', academicYear: '', term: '', examDate: '', startTime: '', endTime: '',
      subjectId: '', invigilators: [],
      classIds: [], roomIds: rooms.filter((room) => room.isActive).map((room) => String(room.id)),
    });
  };

  const saveRoom = (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = {
      roomName: form.get('roomName'),
      roomCode: form.get('roomCode'),
      location: form.get('location'),
      capacity: Number(form.get('numberOfRows')) * Number(form.get('seatsPerRow')),
      numberOfRows: Number(form.get('numberOfRows')),
      seatsPerRow: Number(form.get('seatsPerRow')),
      description: form.get('description'),
    };
    if (payload.capacity > payload.numberOfRows * payload.seatsPerRow) {
      setError('The seating layout must have enough physical seats for the room capacity.');
      return;
    }
    runAction(async () => {
      if (roomModal.id) await api.put(`/exam-allocation/rooms/${roomModal.id}`, payload);
      else await api.post('/exam-allocation/rooms', payload);
      setRoomModal(null);
    });
  };

  const importRooms = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setCsvImporting(true);
    try {
      const text = await file.text();
      const rows = text.split(/\r?\n/).filter((row) => row.trim());
      if (rows.length < 2) throw new Error('CSV must include a header and at least one room.');
      const headers = rows.shift().split(',').map((header) => header.trim().replace(/^"|"$/g, ''));
      const roomsToImport = rows.map((row) => {
        const values = row.split(',').map((value) => value.trim().replace(/^"|"$/g, ''));
        return Object.fromEntries(headers.map((header, index) => [header, values[index] || '']));
      });
      await api.post('/exam-allocation/rooms/import', { rooms: roomsToImport });
      await loadDashboard();
      setError('');
    } catch (requestError) {
      setError(requestError.response?.data?.error || requestError.message || 'Unable to import rooms.');
    } finally {
      setCsvImporting(false);
      event.target.value = '';
    }
  };

  const saveSession = (event) => {
    event.preventDefault();
    runAction(async () => {
      const route = sessionModal.id
        ? `/exam-allocation/sessions/${sessionModal.id}`
        : '/exam-allocation/sessions';
      const payload = {
        examName: sessionModal.examName,
        academicYear: sessionModal.academicYear,
        term: sessionModal.term,
        examDate: sessionModal.examDate,
        startTime: sessionModal.startTime,
        endTime: sessionModal.endTime,
        subjectId: sessionModal.subjectId ? Number(sessionModal.subjectId) : null,
        invigilators: sessionModal.invigilators,
        classIds: sessionModal.classIds.map(Number),
        roomIds: sessionModal.roomIds.map(Number),
      };
      if (sessionModal.id) await api.put(route, payload);
      else {
        const { data } = await api.post(route, payload);
        selectSession(data.id);
      }
      setSessionModal(null);
    });
  };

  const generateAllocation = () => {
    if (!sessionId) return setError('Create an examination session first.');
    runAction(async () => {
      const { data } = await api.get(`/exam-allocation/sessions/${sessionId}/preview`);
      setPreview(data);
      navigateToTab('seating');
    });
  };

  const savePreview = () => {
    if (!sessionId || !preview || !window.confirm('Save this preview as a draft seating plan?')) return;
    runAction(async () => {
      await api.post(`/exam-allocation/sessions/${sessionId}/generate`, {
        replaceExisting: currentSession?.session?.status === 'allocated',
        seed: preview.preview.randomizationSeed,
      });
      setPreview(null);
      navigateToTab('seating');
    });
  };

  const publishAllocation = () => {
    if (!sessionId || !window.confirm('Publish this seating plan? Published allocations cannot be edited.')) return;
    runAction(() => api.post(`/exam-allocation/sessions/${sessionId}/publish`));
  };

  const resetAllocation = () => {
    if (!sessionId || !window.confirm('Reset this allocation and remove all assigned seats? This action is recorded.')) return;
    runAction(() => api.post(`/exam-allocation/sessions/${sessionId}/reset`, { confirmation: true }));
  };

  const completeSession = () => {
    if (!sessionId || !window.confirm('Mark this published examination as completed?')) return;
    runAction(() => api.patch(`/exam-allocation/sessions/${sessionId}/status`, { status: 'completed' }));
  };

  const saveSettings = (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const separateSameClass = form.get('separateSameClass') === 'on';
    const settings = {
      distributionMode: form.get('distributionMode') || 'mix',
      mixClasses: form.get('distributionMode') !== 'keep-together',
      spreadAcrossRooms: form.get('spreadAcrossRooms') === 'on',
      keepClassesTogether: form.get('distributionMode') === 'keep-together',
      separateSameClass,
      minimumSameClassGap: separateSameClass ? Number(form.get('minimumSameClassGap') || 1) : 0,
      emptySeatEvery: Number(form.get('emptySeatEvery') || 0),
      randomizationEnabled: form.get('randomizationEnabled') === 'on',
      priorityAccessibility: form.get('priorityAccessibility') === 'on',
      blockedSeats: getBlockedSeats(),
    };
    runAction(() => api.put(`/exam-allocation/sessions/${sessionId}/settings`, { settings }));
  };

  const clonePreviousSettings = () => {
    const previous = [...sessions].sort((left, right) => String(right.examDate).localeCompare(String(left.examDate)))
      .find((session) => String(session.id) !== String(sessionId));
    if (!previous) return setError('No previous examination was found.');
    if (!window.confirm(`Copy allocation settings from ${previous.examName}?`)) return;
    runAction(() => api.post(`/exam-allocation/sessions/${sessionId}/clone-settings`, {
      sourceSessionId: previous.id,
    }));
  };

  const getBlockedSeats = () => {
    const key = String(sessionId);
    if (Object.hasOwn(blockedSeatOverrides, key)) return blockedSeatOverrides[key];
    return currentSession?.settings?.blockedSeats || [];
  };

  const toggleBlockedSeat = (roomId, rowNumber, seatNumber) => {
    const key = String(sessionId);
    const value = `${roomId}:${rowNumber}:${seatNumber}`;
    const current = getBlockedSeats();
    const next = current.some((seat) => `${seat.roomId}:${seat.rowNumber}:${seat.seatNumber}` === value)
      ? current.filter((seat) => `${seat.roomId}:${seat.rowNumber}:${seat.seatNumber}` !== value)
      : [...current, { roomId, rowNumber, seatNumber }];
    setBlockedSeatOverrides((overrides) => ({ ...overrides, [key]: next }));
  };

  const loadReport = () => {
    if (!sessionId) return setError('Create an examination session first.');
    runAction(async () => {
      const { data } = await api.get(`/exam-allocation/sessions/${sessionId}/reports`, { params: { type: reportType } });
      setReportData(data);
    });
  };

  const downloadReportPdf = async () => {
    if (!sessionId) return;
    try {
      const response = await api.get(`/exam-allocation/sessions/${sessionId}/report.pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `exam-allocation-${sessionId}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to download the examination PDF.');
    }
  };

  const shareReportPdf = async () => {
    if (!sessionId) return;
    try {
      const response = await api.get(`/exam-allocation/sessions/${sessionId}/report.pdf`, { responseType: 'blob' });
      const file = new File([response.data], `exam-allocation-${sessionId}.pdf`, { type: 'application/pdf' });
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        await navigator.share({
          title: currentSession?.session?.examName || 'Examination allocation',
          text: 'Examination allocation report',
          files: [file],
        });
      } else {
        await downloadReportPdf();
      }
    } catch (requestError) {
      if (requestError?.name !== 'AbortError') setError(requestError.response?.data?.error || 'Unable to share the examination PDF.');
    }
  };

  const reportColumnLabel = (column) => ({
    admissionNumber: 'Admission number',
    fullName: 'Student name',
    className: 'Class',
    roomName: 'Room',
    roomCode: 'Room code',
    rowNumber: 'Row',
    seatNumber: 'Seat number',
    seatLabel: 'Seat label',
    allocationStatus: 'Allocation status',
    totalStudents: 'Total students',
    allocatedStudents: 'Allocated',
    unallocatedStudents: 'Unallocated',
    capacity: 'Capacity',
    occupiedSeats: 'Occupied seats',
    emptySeats: 'Empty seats',
  }[column] || column);

  const saveSeatChange = (event) => {
    event.preventDefault();
    if (!selectedStudent?.allocationId) return;
    const form = new FormData(event.currentTarget);
    runAction(async () => {
      await api.patch(`/exam-allocation/allocations/${selectedStudent.allocationId}/seat`, {
        roomId: Number(form.get('roomId')),
        rowNumber: Number(form.get('rowNumber')),
        seatNumber: Number(form.get('seatNumber')),
        reason: String(form.get('reason') || ''),
      });
      setSelectedStudent(null);
    });
  };

  const filteredStudents = useMemo(() => {
    const students = currentSession?.students || [];
    const query = search.trim().toLowerCase();
    return students.filter((student) => (
      (!query || [student.fullName, student.admissionNumber, student.className, student.roomName]
        .some((value) => String(value || '').toLowerCase().includes(query)))
      && (classFilter === 'all' || String(student.classId) === classFilter)
      && (roomFilter === 'all' || String(student.roomId || '') === roomFilter)
      && (statusFilter === 'all' || (statusFilter === 'allocated' ? Boolean(student.allocationId) : !student.allocationId))
    ));
  }, [currentSession?.students, search, classFilter, roomFilter, statusFilter]);

  const updateSessionForm = (field, value) => setSessionModal((current) => ({ ...current, [field]: value }));
  const toggleSessionSelection = (field, id) => setSessionModal((current) => {
    const values = current[field];
    return { ...current, [field]: values.includes(String(id)) ? values.filter((value) => value !== String(id)) : [...values, String(id)] };
  });

  if (['student', 'parent'].includes(user?.role)) {
    const isParent = user.role === 'parent';
    return <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 sm:px-6">
      <header className="rounded-3xl bg-gradient-to-br from-[#07364b] via-[#0b5871] to-[#0f7890] p-7 text-white shadow-lg">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-100">{isParent ? 'Parent portal' : 'Student portal'}</p>
        <h1 className="mt-3 text-3xl font-black">{isParent ? "My children's examination rooms" : 'My examination schedule'}</h1>
      </header>
      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
      {studentSchedule === null ? <div className="h-32 animate-pulse rounded-2xl bg-white" /> : studentSchedule.length
        ? <div data-exam-print className="grid gap-4 sm:grid-cols-2">{studentSchedule.map((item) => <article key={`${item.studentId || 'student'}-${item.sessionId}`} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm print:break-inside-avoid">
          <div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-black text-slate-900">{item.examName}</h2><p className="mt-1 text-sm text-slate-500">{item.academicYear} · {item.term}</p>{isParent && <p className="mt-1 text-sm font-bold text-cyan-800">{item.studentName}</p>}</div><StatusPill status={item.sessionStatus} /></div>
          <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-sm">
            <InfoLine icon={CalendarDays} label="Date" value={formatDate(item.examDate)} />
            <InfoLine icon={Clock3} label="Time" value={`${timeValue(item.startTime)} – ${timeValue(item.endTime)}`} />
            <InfoLine icon={MapPin} label="Room" value={`${item.roomName}${item.location ? ` · ${item.location}` : ''}`} />
            {!isParent && <InfoLine icon={Armchair} label="Seat" value={item.seatLabel || `Row ${item.rowNumber}, seat ${item.seatNumber}`} />}
            <InfoLine label="Class" value={item.className || '—'} />
          </div>
          <button type="button" className="exam-hide-print mt-4 inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50" onClick={() => window.print()}><Printer size={15} /> Print schedule</button>
        </article>)}</div>
        : <EmptyState title="No published examinations" />}
    </main>;
  }

  return <main className="mx-auto w-full max-w-[1500px] space-y-6 px-4 py-5 sm:px-6 lg:px-8">
    <style>{`@media print { body * { visibility: hidden !important; } body:not(.print-exam-slip) [data-exam-print], body:not(.print-exam-slip) [data-exam-print] *, body.print-exam-slip [data-exam-slip], body.print-exam-slip [data-exam-slip] * { visibility: visible !important; } body:not(.print-exam-slip) [data-exam-print] { position: absolute !important; inset: 0 auto auto 0 !important; width: 100% !important; padding: 24px !important; background: white !important; } body.print-exam-slip [data-exam-slip] { display: block !important; position: absolute !important; inset: 0 auto auto 0 !important; width: 100% !important; padding: 30px !important; background: white !important; } .exam-hide-print { display: none !important; } }`}</style>
    <div className="inoni-page-heading relative isolate overflow-hidden rounded-[28px] px-5 py-7 sm:px-8 sm:py-9">
      <div className="pointer-events-none absolute -right-12 -top-24 -z-10 h-72 w-72 rounded-full border-[34px] border-white/[0.06]" />
      <div className="pointer-events-none absolute right-28 top-10 -z-10 h-40 w-40 rounded-full bg-cyan-200/[0.08] blur-2xl" />
      <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
        <div className="max-w-2xl">
          <p className="inoni-page-heading-eyebrow inline-flex items-center gap-2"><Armchair size={14} /> Academic operations</p>
          <h1 className="inoni-page-heading-title mt-2">Exam Allocation</h1>
          <div className="mt-5 flex flex-wrap items-center gap-2 text-xs font-semibold text-white/85">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5"><CalendarDays size={13} /> {currentSession?.session?.examName || 'Examination workspace'}</span>
            {currentSession?.session && <StatusPill status={currentSession.session.status} />}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && <button type="button" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-bold text-white shadow-sm backdrop-blur transition hover:bg-white/20" onClick={() => navigateToTab('settings')}><Settings2 size={16} /> Allocation settings</button>}
          {canManage && <button type="button" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-extrabold text-[#0a526a] shadow-lg shadow-slate-950/10 transition hover:-translate-y-0.5 hover:bg-cyan-50" onClick={() => openSessionModal()}><Plus size={17} /> New examination</button>}
        </div>
      </div>
    </div>

    {error && <div role="alert" className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
      <CircleAlert size={18} className="mt-0.5 shrink-0" /><span className="flex-1">{error}</span>
      <button type="button" aria-label="Dismiss error" onClick={() => setError('')}><X size={16} /></button>
    </div>}

    <div className="min-w-0">
        {loading && !dashboard ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((item) => <div key={item} className="h-32 animate-pulse rounded-2xl border border-slate-100 bg-white" />)}
        </div> : <>
      {activeTab === 'dashboard' && <section className="space-y-5">
        <SessionSelector sessions={sessions} sessionId={sessionId} onChange={selectSession} />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <StatCard icon={Users} label="Students selected" value={stats.selectedStudents} color="blue" />
          <StatCard icon={Armchair} label="Examination rooms" value={rooms.filter((room) => room.isActive).length} color="green" />
          <StatCard icon={ClipboardList} label="Available seats" value={stats.totalAvailableSeats} color="blue" />
          <StatCard icon={CircleCheck} label="Allocated students" value={stats.allocatedStudents} color="green" />
          <StatCard icon={CircleAlert} label="Unallocated students" value={stats.unallocatedStudents} color="yellow" />
          <StatCard icon={ShieldCheck} label="Room occupancy" value={`${count(stats.occupancyRate)}%`} color="blue" />
        </div>
        <div className="grid gap-5">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_5px_24px_rgba(15,23,42,0.045)] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-black text-slate-900">Current examination</h2>
              {currentSession?.session && <StatusPill status={currentSession.session.status} />}
            </div>
            {currentSession?.session ? <>
              <div className="mt-5 grid gap-4 rounded-xl bg-slate-50 p-4 sm:grid-cols-3">
                <InfoLine icon={CalendarDays} label="Date" value={formatDate(currentSession.session.examDate)} />
                <InfoLine icon={Clock3} label="Time" value={`${timeValue(currentSession.session.startTime)} – ${timeValue(currentSession.session.endTime)}`} />
                <InfoLine icon={Users} label="Classes" value={currentSession.classes.map((item) => item.name).join(', ') || 'None selected'} />
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                {canManage && <button type="button" className={buttonPrimary} onClick={generateAllocation} disabled={!currentSession.rooms.length || saving}><WandSparkles size={16} /> Generate allocation</button>}
                <button type="button" className={buttonSecondary} onClick={() => navigateToTab('seating')}><ArrowRight size={16} /> Review seating plan</button>
                {canManage && <button type="button" className={buttonSecondary} onClick={() => { navigateToTab('sessions'); openSessionModal(currentSession.session); }}><Pencil size={15} /> Edit session</button>}
              </div>
            </> : <EmptyState title="No examination sessions yet" action={canManage ? <button type="button" onClick={() => openSessionModal()} className={buttonPrimary}><Plus size={16} /> Create examination</button> : null} />}
          </div>
        </div>
        <RoomOverview rooms={rooms.filter((room) => room.isActive)} />
        <UnallocatedList students={(currentSession?.students || []).filter((student) => !student.allocationId)} />
      </section>}

      {activeTab === 'activity' && <section className="space-y-5">
        <div>
          <h2 className="text-xl font-black text-slate-900">Recent activity</h2>
        </div>
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="px-5 py-4">Activity</th><th className="px-5 py-4">Details</th><th className="px-5 py-4">Date and time</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(dashboard?.activities || []).length
                  ? dashboard.activities.map((activity, index) => <tr key={`${activity.action}-${activity.createdAt}-${index}`} className="hover:bg-slate-50/70">
                    <td className="px-5 py-4 font-bold text-slate-800">{activityLabel(activity.action)}</td>
                    <td className="px-5 py-4 text-slate-600">{activityDetails(activity.details)}</td>
                    <td className="whitespace-nowrap px-5 py-4 text-slate-500">{new Date(activity.createdAt).toLocaleString()}</td>
                  </tr>)
                  : null}
              </tbody>
            </table>
          </div>
        </div>
      </section>}

      {activeTab === 'rooms' && <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3"><h2 className="text-xl font-black text-slate-900">Examination rooms</h2>
          {canManage && <div className="flex flex-wrap gap-2">
            <label className={`${buttonSecondary} cursor-pointer`}><Upload size={16} /> {csvImporting ? 'Importing...' : 'Import CSV'}<input type="file" accept=".csv,text/csv" className="hidden" disabled={csvImporting} onChange={importRooms} /></label>
            <button type="button" className={buttonPrimary} onClick={() => setRoomModal({})}><Plus size={16} /> Add room</button>
          </div>}
        </div>
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-4">Room</th><th className="px-5 py-4">Location</th><th className="px-5 py-4">Capacity</th><th className="px-5 py-4">Layout</th><th className="px-5 py-4">Status</th>{canManage && <th className="px-5 py-4">Actions</th>}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rooms.map((room) => <tr key={room.id} className="hover:bg-slate-50/70">
                <td className="px-5 py-4"><p className="font-bold text-slate-900">{room.roomName}</p><p className="mt-0.5 text-xs text-slate-500">{room.roomCode}</p></td>
                <td className="px-5 py-4 text-slate-600">{room.location || '—'}</td>
                <td className="px-5 py-4"><span className="font-bold text-slate-800">{room.capacity}</span><span className="ml-1 text-xs text-slate-500">seats</span></td>
                <td className="px-5 py-4 text-slate-600">{room.numberOfRows} rows × {room.seatsPerRow}</td>
                <td className="px-5 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${room.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{room.isActive ? 'Active' : 'Inactive'}</span></td>
                {canManage && <td className="px-5 py-4"><div className="flex gap-2">
                  <button type="button" className="inline-grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-cyan-800 hover:bg-cyan-50" title="View room" aria-label={`View ${room.roomName}`} onClick={() => setRoomModal(room)}><Eye size={15} /></button>
                  <button type="button" className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100" aria-label={`Edit ${room.roomName}`} onClick={() => setRoomModal(room)}><Pencil size={15} /></button>
                  <button type="button" className="rounded-lg border border-rose-200 p-2 text-rose-700 hover:bg-rose-50" aria-label={`Delete ${room.roomName}`} title="Delete room" onClick={() => {
                    if (!window.confirm(`Delete ${room.roomName}? Rooms used by examination sessions or student allocations cannot be deleted.`)) return;
                    runAction(() => api.delete(`/exam-allocation/rooms/${room.id}`));
                  }}><Trash2 size={15} /></button>
                  <button type="button" className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100" onClick={() => {
                    const hasAllocations = sessions.some((session) => session.roomIds?.some((id) => Number(id) === Number(room.id))
                      && ['allocated', 'published', 'completed'].includes(session.status));
                    if (room.isActive && hasAllocations && !window.confirm('This room has allocated students in one or more sessions. Deactivate it anyway? Existing allocations will remain unchanged.')) return;
                    runAction(() => api.patch(`/exam-allocation/rooms/${room.id}/status`, { isActive: !room.isActive }));
                  }}>{room.isActive ? 'Deactivate' : 'Activate'}</button>
                </div></td>}
              </tr>)}
              {!rooms.length && <tr><td colSpan={canManage ? 6 : 5}><EmptyState title="No rooms configured" action={canManage ? <button className={buttonPrimary} type="button" onClick={() => setRoomModal({})}><Plus size={16} /> Add a room</button> : null} /></td></tr>}
            </tbody>
          </table></div>
        </div>
      </section>}

      {activeTab === 'sessions' && <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3"><h2 className="text-xl font-black text-slate-900">Examination sessions</h2>
          {canManage && <button type="button" className={buttonPrimary} onClick={() => openSessionModal()}><Plus size={16} /> New examination</button>}
        </div>
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-4">Examination</th><th className="px-5 py-4">Date & time</th><th className="px-5 py-4">Classes</th><th className="px-5 py-4">Rooms</th><th className="px-5 py-4">Allocated</th><th className="px-5 py-4">Status</th>{canManage && <th className="px-5 py-4">Actions</th>}</tr></thead>
            <tbody className="divide-y divide-slate-100">{sessions.map((session) => <tr key={session.id} className={`cursor-pointer hover:bg-cyan-50/50 ${String(session.id) === String(sessionId) ? 'bg-cyan-50/40' : ''}`} onClick={() => selectSession(session.id)}>
              <td className="px-5 py-4"><p className="font-bold text-slate-900">{session.examName}</p><p className="mt-0.5 text-xs text-slate-500">{session.academicYear} · {session.term}</p></td>
              <td className="px-5 py-4 text-slate-600">{formatDate(session.examDate)}<p className="mt-0.5 text-xs">{timeValue(session.startTime)}–{timeValue(session.endTime)}</p></td>
              <td className="px-5 py-4 text-slate-700">{count(session.classCount)}</td><td className="px-5 py-4 text-slate-700">{count(session.roomCount)}</td>
              <td className="px-5 py-4 font-bold text-slate-800">{count(session.allocatedCount)}</td><td className="px-5 py-4"><StatusPill status={session.status} /></td>
              {canManage && <td className="px-5 py-4"><div className="flex gap-2">
                <button type="button" className="inline-grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-cyan-800 hover:bg-cyan-50" title="View session" aria-label={`View ${session.examName}`} onClick={(event) => { event.stopPropagation(); selectSession(session.id); navigateToTab('dashboard'); }}><Eye size={15} /></button>
                <button type="button" className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-bold text-cyan-800 hover:bg-cyan-100" onClick={(event) => { event.stopPropagation(); selectSession(session.id); openSessionModal(session); }}><Pencil size={14} /> Edit</button>
              </div></td>}
            </tr>)}
            {!sessions.length && <tr><td colSpan={canManage ? 7 : 6}><EmptyState title="No examination sessions" action={canManage ? <button className={buttonPrimary} type="button" onClick={() => openSessionModal()}><Plus size={16} /> Create session</button> : null} /></td></tr>}
            </tbody>
          </table>
        </div></div>
      </section>}

      {activeTab === 'settings' && <section className="mx-auto max-w-4xl space-y-5">
        <SessionSelector sessions={sessions} sessionId={sessionId} onChange={selectSession} />
        {currentSession?.session ? <>
          <form key={sessionId} onSubmit={saveSettings} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3"><div className="grid h-11 w-11 place-items-center rounded-xl bg-cyan-50 text-cyan-800"><Settings2 size={20} /></div><div><h2 className="text-lg font-black text-slate-900">Distribution & seating preferences</h2><p className="text-sm text-slate-500">{currentSession.session.examName}</p></div></div>
              {canManage && <button type="button" className={buttonSecondary} onClick={clonePreviousSettings}><RefreshCw size={16} /> Copy previous settings</button>}
            </div>
            <div className="space-y-3">
              <fieldset className="rounded-xl border border-slate-200 p-4">
                <legend className="px-1 text-sm font-black text-slate-800">Student distribution</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {[
                    ['mix', 'Mix classes'],
                    ['keep-together', 'Keep classes together'],
                  ].map(([value, title]) => (
                    <label key={value} className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 hover:border-cyan-300">
                      <input type="radio" name="distributionMode" value={value} defaultChecked={(currentSession.settings?.distributionMode || (currentSession.settings?.keepClassesTogether ? 'keep-together' : 'mix')) === value} disabled={!canManage} className="mt-1 accent-cyan-700" />
                      <span className="text-sm font-bold text-slate-800">{title}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <SettingToggle name="spreadAcrossRooms" title="Balance students across rooms" checked={currentSession.settings?.spreadAcrossRooms !== false} disabled={!canManage} />
              <SettingToggle name="separateSameClass" title="Separate students from the same class" checked={Boolean(currentSession.settings?.separateSameClass)} disabled={!canManage} />
              <SettingToggle name="randomizationEnabled" title="Randomize student order" checked={Boolean(currentSession.settings?.randomizationEnabled)} disabled={!canManage} />
              <SettingToggle name="priorityAccessibility" title="Prioritize accessibility needs" checked={Boolean(currentSession.settings?.priorityAccessibility)} disabled={!canManage} />
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field label="Minimum seats between students from the same class"><select className={inputClass} name="minimumSameClassGap" defaultValue={currentSession.settings?.minimumSameClassGap || 1} disabled={!canManage}><option value="0">No minimum</option><option value="1">1 seat</option><option value="2">2 seats</option><option value="3">3 seats</option><option value="4">4 seats</option></select></Field>
              <Field label="Leave an empty seat after every (optional)"><select className={inputClass} name="emptySeatEvery" defaultValue={currentSession.settings?.emptySeatEvery || 0} disabled={!canManage}><option value="0">Do not leave extra seats</option>{[4, 5, 6, 8, 10].map((value) => <option key={value} value={value}>Every {value} seats</option>)}</select></Field>
            </div>
            <div className="mt-6 border-t border-slate-100 pt-5">
              <h3 className="font-extrabold text-slate-900">Unavailable seats</h3>
              <div className="mt-4 space-y-4">
                {currentSession.rooms.map((room) => <div key={room.id} className="rounded-xl border border-slate-200 p-4">
                  <div className="mb-3 flex items-center justify-between gap-2"><p className="font-bold text-slate-800">{room.roomName}</p><span className="text-xs text-slate-500">{room.capacity} seats</span></div>
                  <div className="space-y-2 overflow-x-auto">{Array.from({ length: room.numberOfRows }, (_, rowIndex) => <div key={rowIndex} className="flex min-w-max items-center gap-2"><span className="w-12 text-xs font-bold text-slate-500">Row {rowIndex + 1}</span>{Array.from({ length: room.seatsPerRow }, (_, seatIndex) => {
                    const rowNumber = rowIndex + 1;
                    const seatNumber = seatIndex + 1;
                    const inCapacity = rowIndex * room.seatsPerRow + seatIndex < room.capacity;
                    const blocked = getBlockedSeats().some((seat) => Number(seat.roomId) === Number(room.id) && Number(seat.rowNumber) === rowNumber && Number(seat.seatNumber) === seatNumber);
                    return <button key={seatNumber} type="button" disabled={!canManage || !inCapacity} onClick={() => toggleBlockedSeat(Number(room.id), rowNumber, seatNumber)} aria-pressed={blocked} aria-label={`Room ${room.roomName}, row ${rowNumber}, seat ${seatNumber}${blocked ? ', unavailable' : ', available'}`} className={`grid h-9 w-9 place-items-center rounded-lg border text-xs font-bold ${!inCapacity ? 'cursor-not-allowed border-transparent bg-slate-100 text-transparent' : blocked ? 'border-rose-300 bg-rose-100 text-rose-800' : 'border-slate-200 bg-white text-slate-600 hover:border-cyan-400'}`}>{seatNumber}</button>;
                  })}</div>)}</div>
                </div>)}
              </div>
            </div>
            {canManage && <div className="mt-6 flex flex-wrap justify-end gap-2"><button type="button" className={buttonSecondary} onClick={() => { navigateToTab('sessions'); openSessionModal(currentSession.session); }}><Users size={15} /> Edit classes & rooms</button><button type="submit" className={buttonPrimary} disabled={saving}><Check size={16} /> Save settings</button></div>}
          </form>
          <div className="rounded-2xl border border-cyan-100 bg-cyan-50/70 p-5">
            <h3 className="font-extrabold text-cyan-950">Selected for this session</h3>
            <div className="mt-3 grid gap-4 sm:grid-cols-2"><div><p className="mb-2 text-xs font-bold uppercase tracking-wide text-cyan-800">Classes</p><div className="flex flex-wrap gap-2">{currentSession.classes.map((item) => <span key={item.id} className="rounded-full bg-white px-3 py-1.5 text-xs font-bold text-slate-700">{item.name}</span>)}</div></div>
              <div><p className="mb-2 text-xs font-bold uppercase tracking-wide text-cyan-800">Rooms</p><div className="flex flex-wrap gap-2">{currentSession.rooms.map((item) => <span key={item.id} className="rounded-full bg-white px-3 py-1.5 text-xs font-bold text-slate-700">{item.roomName} · {item.capacity}</span>)}</div></div></div>
          </div>
          <div className="flex flex-wrap gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-5">
            <h3 className="flex-1 font-extrabold text-amber-950">Allocation controls</h3>
            {canManage && <button type="button" className={buttonPrimary} onClick={generateAllocation} disabled={saving}><WandSparkles size={16} /> Generate preview</button>}
          </div>
        </> : <EmptyState title="Select an examination session" action={canManage ? <button type="button" className={buttonPrimary} onClick={() => openSessionModal()}><Plus size={16} /> Create examination</button> : null} />}
      </section>}

      {activeTab === 'reports' && <section className="space-y-5">
        <SessionSelector sessions={sessions} sessionId={sessionId} onChange={selectSession} />
        <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <Field label="Report type"><select className={inputClass} value={reportType} onChange={(event) => { setReportType(event.target.value); setReportData(null); }}>
            <option value="allocations">Student allocations</option><option value="room-attendance">Room attendance list</option><option value="unallocated">Unallocated students</option><option value="classes">Class summary</option><option value="capacity">Room capacity</option>
          </select></Field>
          <button type="button" className={buttonPrimary} onClick={loadReport} disabled={!sessionId || saving}><FileText size={16} /> Generate report</button>
          {reportData && <button type="button" className={buttonSecondary} onClick={() => window.print()}><Printer size={16} /> Print report</button>}
          {reportData && <button type="button" className={buttonSecondary} onClick={downloadReportPdf}><Download size={16} /> Download PDF</button>}
          {reportData && <button type="button" className={buttonSecondary} onClick={shareReportPdf}><Share2 size={16} /> Share PDF</button>}
        </div>
        {reportData && <section data-exam-print className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 p-5"><h2 className="text-lg font-black text-slate-900">{reportData.title || 'Examination report'}</h2><p className="mt-1 text-sm text-slate-500">{currentSession?.session?.examName} · {formatDate(currentSession?.session?.examDate)}</p></div>
          {reportData.rows?.length ? <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{(reportData.columns || Object.keys(reportData.rows[0])).map((column) => <th key={column} className="px-4 py-3">{reportColumnLabel(column)}</th>)}<th className="px-4 py-3 text-right">Action</th></tr></thead><tbody className="divide-y divide-slate-100">{reportData.rows.map((row, index) => <tr key={row.id || row.studentId || row.roomId || row.classId || index}>{(reportData.columns || Object.keys(row)).map((column) => <td key={column} className="px-4 py-3 text-slate-700">{String(row[column] ?? '—')}</td>)}<td className="px-4 py-3 text-right"><button type="button" className="inline-grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-cyan-800 hover:bg-cyan-50" aria-label="View report record" onClick={() => {
            const student = row.studentId ? currentSession?.students?.find((item) => String(item.id) === String(row.studentId)) : null;
            if (student) setSelectedStudent(student);
            else setSelectedRecord(row);
          }}><Eye size={16} /></button></td></tr>)}</tbody></table></div>
            : <div className="p-7 text-center">
              {reportType === 'allocations' && currentSession?.students?.length > 0 && canManage && <button type="button" className={buttonPrimary} onClick={() => navigateToTab('settings')}><Settings2 size={15} /> Go to allocation settings</button>}
            </div>}
        </section>}
      </section>}

      {activeTab === 'seating' && <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3"><h2 className="text-xl font-black text-slate-900">Allocation preview & seating chart</h2>
          <div className="flex flex-wrap gap-2">
            {canManage && <button type="button" className={buttonPrimary} onClick={generateAllocation} disabled={!sessionId || saving}><WandSparkles size={16} /> Generate / refresh</button>}
            {currentSession?.session?.status === 'allocated' && canManage && <button type="button" className={buttonSecondary} onClick={publishAllocation} disabled={saving}><ShieldCheck size={16} /> Publish</button>}
            {currentSession?.session?.status === 'published' && canManage && <button type="button" className={buttonSecondary} onClick={completeSession} disabled={saving}><Check size={16} /> Mark completed</button>}
            {['allocated', 'published'].includes(currentSession?.session?.status) && canManage && <button type="button" className={buttonSecondary} onClick={resetAllocation} disabled={saving}>Reset</button>}
            {currentSession?.students?.some((student) => student.allocationId) && <button type="button" className={buttonSecondary} onClick={() => window.print()}><Printer size={16} /> Print charts</button>}
          </div>
        </div>
        <SessionSelector sessions={sessions} sessionId={sessionId} onChange={selectSession} />
        {preview && <section className="space-y-4 rounded-2xl border border-cyan-200 bg-cyan-50/60 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h3 className="text-lg font-black text-cyan-950">Unsaved seating preview</h3><p className="mt-1 text-sm text-cyan-900/80">{preview.preview.totalStudents} students · {preview.preview.usableCapacity} usable of {preview.preview.totalCapacity} seats · Seed {preview.preview.randomizationSeed || 'not randomized'}</p></div>
            <div className="flex gap-2"><button type="button" className={buttonSecondary} onClick={() => setPreview(null)}>Discard preview</button><button type="button" className={buttonPrimary} onClick={savePreview} disabled={saving}><Check size={16} /> Save draft allocation</button></div>
          </div>
          {preview.conflicts?.length > 0 && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
            <p className="font-black">Examination conflicts</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">{preview.conflicts.map((conflict) => <div key={conflict.studentId} className="rounded-lg bg-white px-3 py-2"><strong>{conflict.fullName}</strong><span className="block text-xs text-rose-700">{conflict.examName}</span></div>)}</div>
          </div>}
          {preview.preview.separationLimitations?.length > 0 && <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><strong>Separation limitations:</strong> {preview.preview.separationLimitations.join(' ')}</div>}
          <div className="grid gap-3 md:grid-cols-2">{preview.rooms.map((room) => <article key={room.id} className="rounded-xl border border-cyan-100 bg-white p-4">
            <div className="mb-3 flex items-start justify-between gap-2"><div><h4 className="font-extrabold text-slate-900">{room.roomName}</h4><p className="text-xs text-slate-500">{room.location || room.roomCode}</p></div><span className="text-xs font-bold text-cyan-800">{room.occupiedSeats} assigned · {room.emptySeats} empty</span></div>
            <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${room.seatsPerRow}, minmax(0, 1fr))` }}>{Array.from({ length: room.numberOfRows * room.seatsPerRow }, (_, index) => {
              const rowNumber = Math.floor(index / room.seatsPerRow) + 1;
              const seatNumber = (index % room.seatsPerRow) + 1;
              const student = preview.students.find((item) => Number(item.roomId) === Number(room.id) && Number(item.rowNumber) === rowNumber && Number(item.seatNumber) === seatNumber);
              const outOfBounds = index >= room.capacity;
              return <div key={index} title={student ? `${student.fullName} · ${student.className}` : `Row ${rowNumber}, seat ${seatNumber}${outOfBounds ? ' · outside capacity' : ' · empty'}`} className={`min-w-0 rounded-md px-1 py-1.5 text-center text-[9px] font-semibold ${outOfBounds ? 'bg-slate-100 text-transparent' : student ? 'bg-cyan-100 text-cyan-950' : 'border border-dashed border-slate-200 text-slate-400'}`}>{student?.fullName?.split(' ').slice(0, 2).join(' ') || (outOfBounds ? '' : `${rowNumber}.${seatNumber}`)}</div>;
            })}</div>
          </article>)}</div>
        </section>}
        {currentSession?.session ? <div data-exam-print className="space-y-5">
          <div className="exam-hide-print flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200/80 bg-white px-4 py-3 text-xs font-semibold text-slate-600 shadow-sm">
            <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-cyan-600" /> Allocated seat</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-dashed border-slate-400 bg-white" /> Empty seat</span>
            {[...new Set(currentSession.students.filter((student) => student.allocationId).map((student) => student.className))].map((className, index) => <span key={className} className="inline-flex items-center gap-1.5"><span className={`h-3 w-3 rounded border ${classSeatTones[index % classSeatTones.length].split(' hover:')[0]}`} />{className}</span>)}
            <span className="ml-auto"><StatusPill status={currentSession.session.status} /></span>
          </div>
          <div className="hidden print:block"><h1 className="text-2xl font-black">{currentSession.session.examName}</h1><p>{formatDate(currentSession.session.examDate)} · {timeValue(currentSession.session.startTime)}–{timeValue(currentSession.session.endTime)}</p></div>
          {!currentSession.students?.some((student) => student.allocationId) ? <EmptyState title="No seating plan to preview" action={canManage ? <button type="button" className={buttonPrimary} onClick={generateAllocation}><WandSparkles size={16} /> Generate allocation</button> : null} /> : <>
            {currentSession.rooms.map((room) => {
              const seats = (currentSession.students || []).filter((student) => String(student.roomId) === String(room.id));
              return <article key={room.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
                  <div><h3 className="text-lg font-black text-slate-900">{room.roomName}</h3><p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500"><span>{room.roomCode}</span>{room.location && <span className="inline-flex items-center gap-1"><MapPin size={12} />{room.location}</span>}<span>Capacity {room.capacity}</span></p></div>
                  <span className="rounded-full bg-cyan-50 px-3 py-1.5 text-xs font-extrabold text-cyan-900">{seats.length} / {room.capacity} occupied</span>
                </div>
                <div className="exam-hide-print mb-4 flex flex-wrap gap-2">{[...new Set(seats.map((student) => student.className))].map((className, classIndex) => <span key={className} className={`rounded-full border px-2.5 py-1 text-xs font-bold text-slate-700 ${classSeatTones[classIndex % classSeatTones.length].split(' hover:')[0]}`}>{className} · {seats.filter((student) => student.className === className).length}</span>)}</div>
                <div className="space-y-3">
                  {Array.from({ length: room.numberOfRows }, (_, rowIndex) => <div key={rowIndex} className="flex items-start gap-3"><div className="w-12 shrink-0 pt-3 text-[10px] font-black uppercase tracking-wide text-slate-400">Row {rowIndex + 1}</div><div className="grid min-w-0 flex-1 gap-2 overflow-x-auto pb-1" style={{ gridTemplateColumns: `repeat(${room.seatsPerRow}, minmax(92px, 1fr))` }}>
                    {Array.from({ length: room.seatsPerRow }, (_, seatIndex) => {
                      const student = seats.find((item) => Number(item.rowNumber) === rowIndex + 1 && Number(item.seatNumber) === seatIndex + 1);
                      const isBeyondCapacity = rowIndex * room.seatsPerRow + seatIndex >= room.capacity;
                      const classIndex = student ? [...new Set(seats.map((item) => item.className))].indexOf(student.className) : -1;
                      const tone = student ? classSeatTones[classIndex % classSeatTones.length] : '';
                      return <button key={seatIndex} type="button" disabled={!student} onClick={() => student && setSelectedStudent(student)} className={`min-h-[78px] rounded-xl border p-2.5 text-left transition duration-150 ${student ? `${tone} hover:-translate-y-0.5 hover:shadow-md` : isBeyondCapacity ? 'border-transparent bg-slate-50 text-transparent' : 'border-dashed border-slate-300 bg-white text-slate-400'} ${student ? 'cursor-pointer' : 'cursor-default'}`} aria-label={student ? `Row ${rowIndex + 1}, seat ${seatIndex + 1}: ${student.fullName}, ${student.className}` : `Row ${rowIndex + 1}, seat ${seatIndex + 1}, empty`}>
                        <span className={`block text-[10px] font-extrabold uppercase ${student ? 'text-cyan-900' : 'text-slate-400'}`}>{student?.seatLabel || `Seat ${seatIndex + 1}`}</span>
                        <span className={`mt-1 block truncate text-xs font-bold ${student ? 'text-slate-900' : 'text-slate-400'}`}>{student ? student.fullName : isBeyondCapacity ? '' : 'Empty'}</span>
                        {student && <span className="mt-0.5 block truncate text-[10px] text-slate-500">{student.className} · {student.admissionNumber}</span>}
                      </button>;
                    })}
                  </div></div>)}
                </div>
              </article>;
            })}
            <AllocationTable filteredStudents={filteredStudents} classes={classes} rooms={currentSession.rooms} search={search} setSearch={setSearch} classFilter={classFilter} setClassFilter={setClassFilter} roomFilter={roomFilter} setRoomFilter={setRoomFilter} statusFilter={statusFilter} setStatusFilter={setStatusFilter} onSelect={setSelectedStudent} />
          </>}
        </div> : <EmptyState title="Select an examination session" />}
      </section>}
    </>}
      </div>

    {roomModal && <Modal title={roomModal.id ? 'Edit examination room' : 'Add examination room'} onClose={() => setRoomModal(null)}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={saveRoom}>
        <Field label="Room name"><input className={inputClass} name="roomName" required maxLength={120} defaultValue={roomModal.roomName || ''} /></Field>
        <Field label="Room code"><input className={inputClass} name="roomCode" required maxLength={40} defaultValue={roomModal.roomCode || ''} /></Field>
        <Field label="Building / location"><input className={inputClass} name="location" maxLength={180} defaultValue={roomModal.location || ''} /></Field>
        <Field label="Number of rows"><input className={inputClass} name="numberOfRows" type="number" min="1" required defaultValue={roomModal.numberOfRows || 5} /></Field>
        <Field label="Seats per row"><input className={inputClass} name="seatsPerRow" type="number" min="1" required defaultValue={roomModal.seatsPerRow || 6} /></Field>
        <div className="sm:col-span-2 rounded-xl bg-cyan-50 px-4 py-3 text-sm text-cyan-900"><strong>Capacity:</strong> rows × seats per row. Broken or blocked seats are removed from usable capacity.</div>
        <Field label="Room description" className="sm:col-span-2"><textarea className={`${inputClass} min-h-20`} name="description" maxLength={2000} defaultValue={roomModal.description || ''} /></Field>
        <div className="flex justify-end gap-2 pt-1 sm:col-span-2"><button type="button" onClick={() => setRoomModal(null)} className={buttonSecondary}>Cancel</button><button type="submit" className={buttonPrimary} disabled={saving}>{roomModal.id ? 'Save room' : 'Add room'}</button></div>
      </form>
    </Modal>}

    {sessionModal && <Modal title={sessionModal.id ? 'Edit examination session' : 'Create examination session'} onClose={() => setSessionModal(null)} wide>
      <form onSubmit={saveSession} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Examination name"><input className={inputClass} required maxLength={160} value={sessionModal.examName} onChange={(event) => updateSessionForm('examName', event.target.value)} /></Field>
          <Field label="Academic year"><input className={inputClass} required maxLength={30} value={sessionModal.academicYear} onChange={(event) => updateSessionForm('academicYear', event.target.value)} /></Field>
          <Field label="Term / semester"><input className={inputClass} required maxLength={60} value={sessionModal.term} onChange={(event) => updateSessionForm('term', event.target.value)} /></Field>
          <Field label="Subject (optional)"><select className={inputClass} value={sessionModal.subjectId} onChange={(event) => updateSessionForm('subjectId', event.target.value)}><option value="">Whole examination / not subject-specific</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></Field>
          <Field label="Examination date"><input className={inputClass} type="date" required value={sessionModal.examDate} onChange={(event) => updateSessionForm('examDate', event.target.value)} /></Field>
          <Field label="Start time"><input className={inputClass} type="time" required value={sessionModal.startTime} onChange={(event) => updateSessionForm('startTime', event.target.value)} /></Field>
          <Field label="End time"><input className={inputClass} type="time" required value={sessionModal.endTime} onChange={(event) => updateSessionForm('endTime', event.target.value)} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectionList title="Participating classes" items={classes} selected={sessionModal.classIds} onToggle={(id) => toggleSessionSelection('classIds', id)} renderItem={(item) => item.name} />
          <SelectionList title="Examination rooms" items={rooms.filter((room) => room.isActive)} selected={sessionModal.roomIds} onToggle={(id) => toggleSessionSelection('roomIds', id)} renderItem={(item) => `${item.roomName} · ${item.capacity} seats`} />
        </div>
        <fieldset className="rounded-xl border border-slate-200 p-4">
          <legend className="px-1 text-sm font-bold text-slate-700">Invigilators</legend>
          <div className="grid gap-2">
            {(sessionModal.invigilators || []).map((invigilator, index) => <div key={`${invigilator.teacherId || 'new'}-${index}`} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <select className={inputClass} value={invigilator.teacherId} onChange={(event) => setSessionModal((current) => ({ ...current, invigilators: current.invigilators.map((item, itemIndex) => itemIndex === index ? { ...item, teacherId: event.target.value } : item) }))}><option value="">Select staff</option>{staff.map((member) => <option key={member.id} value={member.id}>{member.fullName} · {member.role}</option>)}</select>
              <select className={inputClass} value={invigilator.roomId} onChange={(event) => setSessionModal((current) => ({ ...current, invigilators: current.invigilators.map((item, itemIndex) => itemIndex === index ? { ...item, roomId: event.target.value } : item) }))}><option value="">Select room</option>{rooms.filter((room) => room.isActive && sessionModal.roomIds.includes(String(room.id))).map((room) => <option key={room.id} value={room.id}>{room.roomName}</option>)}</select>
              <button type="button" className={buttonSecondary} onClick={() => setSessionModal((current) => ({ ...current, invigilators: current.invigilators.filter((_, itemIndex) => itemIndex !== index) }))}><Trash2 size={16} /> Remove</button>
            </div>)}
            <button type="button" className={`${buttonSecondary} w-fit`} onClick={() => setSessionModal((current) => ({ ...current, invigilators: [...(current.invigilators || []), { teacherId: '', roomId: '' }] }))}><Plus size={16} /> Add invigilator</button>
          </div>
        </fieldset>
        <div className="flex justify-end gap-2"><button type="button" className={buttonSecondary} onClick={() => setSessionModal(null)}>Cancel</button><button type="submit" className={buttonPrimary} disabled={saving}><Check size={16} /> Save session</button></div>
      </form>
    </Modal>}

    {selectedRecord && <Modal title="Report record details" onClose={() => setSelectedRecord(null)} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        {Object.entries(selectedRecord).map(([key, value]) => <div key={key} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{reportColumnLabel(key)}</p>
          <p className="mt-1 text-sm font-bold text-slate-800">{String(value ?? '—')}</p>
        </div>)}
      </div>
    </Modal>}

    {selectedStudent && <Modal title="Student seating details" onClose={() => setSelectedStudent(null)}>
      <div className="mb-5 rounded-xl bg-slate-50 p-4">
        <p className="text-lg font-black text-slate-900">{selectedStudent.fullName}</p>
        <div className="mt-2 grid grid-cols-2 gap-3 text-sm"><InfoLine label="Student ID" value={selectedStudent.admissionNumber} /><InfoLine label="Class" value={selectedStudent.className} /><InfoLine label="Room" value={selectedStudent.roomName || 'Not allocated'} /><InfoLine label="Seat" value={selectedStudent.seatLabel || (selectedStudent.rowNumber ? `Row ${selectedStudent.rowNumber}, seat ${selectedStudent.seatNumber}` : 'Not allocated')} /></div>
      </div>
      {canManage && selectedStudent.allocationId && ['allocated', 'published'].includes(currentSession?.session?.status) && <form onSubmit={saveSeatChange} className="grid gap-4">
        <Field label="Room"><select className={inputClass} name="roomId" defaultValue={selectedStudent.roomId}>{currentSession.rooms.map((room) => <option key={room.id} value={room.id}>{room.roomName}</option>)}</select></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Row"><input className={inputClass} type="number" name="rowNumber" min="1" required defaultValue={selectedStudent.rowNumber} /></Field><Field label="Seat"><input className={inputClass} type="number" name="seatNumber" min="1" required defaultValue={selectedStudent.seatNumber} /></Field></div>
        {currentSession?.session?.status === 'published' && <Field label="Reason for published-seat change"><input className={inputClass} name="reason" required minLength="3" /></Field>}
        <button type="submit" className={buttonPrimary} disabled={saving}><Check size={16} /> Save seat change</button>
      </form>}
      {selectedStudent.allocationId && <button type="button" onClick={printStudentSlip} className={`${buttonSecondary} mt-2 w-full`} disabled={printingSlip}><Printer size={16} /> Print student seating slip</button>}
    </Modal>}
    {selectedStudent?.allocationId && <div data-exam-slip className="hidden print:block">
      <div className="mx-auto max-w-2xl border-2 border-slate-800 p-8 text-slate-900">
        <div className="flex items-center gap-4 border-b border-slate-300 pb-5"><span className="grid h-16 w-16 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-700"><GraduationCap size={32} /></span><div><p className="text-sm font-bold uppercase tracking-widest">{user?.schoolName || 'Forever King Academy'}</p><h1 className="mt-1 text-2xl font-black">Examination Seating Slip</h1></div></div>
        <h2 className="mt-6 text-xl font-extrabold">{currentSession?.session?.examName}</h2>
        <p className="mt-1 text-sm">{formatDate(currentSession?.session?.examDate)} · {timeValue(currentSession?.session?.startTime)}–{timeValue(currentSession?.session?.endTime)}</p>
        <div className="mt-6 grid grid-cols-2 gap-4 text-sm">
          <p><strong>Student:</strong><br />{selectedStudent.fullName}</p><p><strong>Student ID:</strong><br />{selectedStudent.admissionNumber}</p>
          <p><strong>Class:</strong><br />{selectedStudent.className}</p><p><strong>Examination room:</strong><br />{selectedStudent.roomName}</p>
          <p className="col-span-2 rounded-xl border border-slate-300 p-4 text-center"><strong>Seat assignment</strong><br /><span className="text-2xl font-black">{selectedStudent.seatLabel || `Row ${selectedStudent.rowNumber}, Seat ${selectedStudent.seatNumber}`}</span></p>
        </div>
      </div>
    </div>}
  </main>;
}

function StatCard({ icon: Icon, label, value, color }) {
  const colors = {
    blue: { card: 'border-blue-600 bg-gradient-to-br from-[#1685ed] to-[#0864cf] text-white shadow-blue-700/15', icon: 'bg-blue-50 text-blue-700' },
    green: { card: 'border-emerald-500 bg-gradient-to-br from-[#17bd78] to-[#07985d] text-white shadow-emerald-700/15', icon: 'bg-emerald-50 text-emerald-700' },
    yellow: { card: 'border-amber-400 bg-gradient-to-br from-[#ffc83d] to-[#f0aa00] text-amber-950 shadow-amber-700/10', icon: 'bg-amber-50 text-amber-700' },
  };
  const style = colors[color] || colors.blue;
  return <article className={`inoni-card inoni-stat-card inoni-card--${color} group relative isolate min-h-[132px] overflow-hidden rounded-2xl border p-4 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-lg ${style.card}`}>
    <div className="relative flex items-center justify-between gap-3">
      <span className="inoni-stat-card-label">{label}</span>
      <span className={`inoni-stat-card-icon grid h-10 w-10 shrink-0 place-items-center rounded-xl ${style.icon}`}><Icon size={20} strokeWidth={2.1} /></span>
    </div>
    <strong className="inoni-stat-card-value relative mt-5 block truncate font-display font-extrabold tracking-tight">{value ?? '—'}</strong>
  </article>;
}

function InfoLine({ icon: Icon, label, value }) {
  return <div className="flex min-w-0 items-start gap-2.5">{Icon && <Icon size={15} className="mt-0.5 shrink-0 text-cyan-700" />}<div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{label}</p><p className="mt-0.5 truncate text-sm font-bold text-slate-800">{value || '—'}</p></div></div>;
}

function SessionSelector({ sessions, sessionId, onChange }) {
  return <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_5px_24px_rgba(15,23,42,0.045)] sm:flex-row sm:items-center sm:justify-between sm:p-5">
    <div className="flex items-center gap-3"><div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-cyan-50 text-cyan-800"><CalendarDays size={18} /></div><p className="text-sm font-extrabold text-slate-800">Active examination</p></div>
    <div className="relative min-w-0 sm:w-[320px]"><select className={`${inputClass} appearance-none pr-10`} value={sessionId || ''} onChange={(event) => onChange(event.target.value)} disabled={!sessions.length}><option value="" disabled>Select an examination session</option>{sessions.map((session) => <option key={session.id} value={session.id}>{session.examName} · {formatDate(session.examDate)}</option>)}</select><ChevronDown size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" /></div>
  </div>;
}

function SettingToggle({ name, title, checked, disabled = false }) {
  return <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-4 transition hover:border-cyan-200 hover:bg-cyan-50/40">
    <input type="checkbox" name={name} defaultChecked={checked} disabled={disabled} className="mt-1 h-4 w-4 accent-cyan-700" />
    <span className="text-sm font-extrabold text-slate-800">{title}</span>
  </label>;
}

function RoomOverview({ rooms }) {
  return <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_5px_24px_rgba(15,23,42,0.045)] sm:p-6">
    <div className="flex items-center justify-between"><h2 className="text-lg font-black text-slate-900">Available examination rooms</h2><span className="grid h-10 w-10 place-items-center rounded-xl bg-cyan-50 text-cyan-800"><Armchair size={19} /></span></div>
    <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{rooms.slice(0, 6).map((room) => <div key={room.id} className="rounded-xl border border-slate-200/80 bg-gradient-to-br from-white to-slate-50/80 p-4 transition hover:border-cyan-200 hover:shadow-sm"><div className="flex items-start justify-between gap-2"><div><p className="font-extrabold text-slate-800">{room.roomName}</p><p className="mt-0.5 text-xs text-slate-500">{room.roomCode}</p></div><span className="rounded-full bg-cyan-50 px-2.5 py-1 text-xs font-bold text-cyan-800">{count(room.occupiedSeats)} / {room.capacity}</span></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-gradient-to-r from-cyan-700 to-teal-400 transition-all" style={{ width: `${room.capacity ? Math.min(100, count(room.occupiedSeats) / room.capacity * 100) : 0}%` }} /></div><p className="mt-2 text-[11px] text-slate-500">{room.numberOfRows} rows · {room.seatsPerRow} seats per row</p></div>)}
    </div>
  </section>;
}

function UnallocatedList({ students }) {
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
    <div className="flex items-center justify-between"><h2 className="text-lg font-black text-slate-900">Students without seats</h2><span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-extrabold text-amber-800">{students.length} waiting</span></div>
    {students.length > 0 && <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{students.slice(0, 12).map((student) => <div key={student.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 px-3.5 py-3"><div className="min-w-0"><p className="truncate text-sm font-bold text-slate-800">{student.fullName}</p><p className="mt-0.5 truncate text-xs text-slate-500">{student.className} · {student.admissionNumber}</p></div><CircleAlert size={16} className="shrink-0 text-amber-500" /></div>)}</div>}
  </section>;
}

function EmptyState({ title, action }) {
  return <div className="grid justify-items-center px-6 py-12 text-center"><div className="grid h-12 w-12 place-items-center rounded-2xl bg-cyan-50 text-cyan-800"><FileText size={21} /></div><h3 className="mt-4 font-black text-slate-900">{title}</h3>{action && <div className="mt-5">{action}</div>}</div>;
}

function SelectionList({ title, items, selected, onToggle, renderItem }) {
  return <fieldset className="rounded-xl border border-slate-200 p-3"><legend className="px-1 text-sm font-bold text-slate-700">{title} <span className="text-slate-400">({selected.length})</span></legend>
    <div className="max-h-48 space-y-1 overflow-y-auto">{items.map((item) => <label key={item.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm text-slate-700 hover:bg-slate-50"><input type="checkbox" checked={selected.includes(String(item.id))} onChange={() => onToggle(item.id)} className="h-4 w-4 accent-cyan-700" /><span>{renderItem(item)}</span></label>)}
    </div>
  </fieldset>;
}

function AllocationTable({ filteredStudents, classes, rooms, search, setSearch, classFilter, setClassFilter, roomFilter, setRoomFilter, statusFilter, setStatusFilter, onSelect }) {
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState('fullName');
  const [sortDirection, setSortDirection] = useState(1);
  const pageSize = 10;
  const sortedStudents = useMemo(() => [...filteredStudents].sort((left, right) => {
    const leftValue = left[sortKey] ?? '';
    const rightValue = right[sortKey] ?? '';
    const comparison = typeof leftValue === 'number' || typeof rightValue === 'number'
      ? Number(leftValue) - Number(rightValue)
      : String(leftValue).localeCompare(String(rightValue));
    return comparison * sortDirection;
  }), [filteredStudents, sortDirection, sortKey]);
  const pageCount = Math.max(1, Math.ceil(sortedStudents.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageStudents = sortedStudents.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const updateSearch = (value) => { setSearch(value); setPage(1); };
  const updateClass = (value) => { setClassFilter(value); setPage(1); };
  return <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <header className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between"><h3 className="font-black text-slate-900">Student allocation list</h3>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap"><label className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input className={`${inputClass} min-h-10 pl-9 sm:w-56`} value={search} onChange={(event) => updateSearch(event.target.value)} aria-label="Search students" /></label><select className={`${inputClass} min-h-10 sm:w-40`} value={classFilter} onChange={(event) => updateClass(event.target.value)}><option value="all">All classes</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><select className={`${inputClass} min-h-10 sm:w-40`} value={roomFilter} onChange={(event) => { setRoomFilter(event.target.value); setPage(1); }}><option value="all">All rooms</option>{rooms.map((item) => <option key={item.id} value={item.id}>{item.roomName}</option>)}</select><select className={`${inputClass} min-h-10 sm:w-40`} value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}><option value="all">All statuses</option><option value="allocated">Allocated</option><option value="unallocated">Unallocated</option></select><select className={`${inputClass} min-h-10 sm:w-40`} value={sortKey} onChange={(event) => { setSortKey(event.target.value); setSortDirection(1); }} aria-label="Sort student allocations"><option value="fullName">Sort: Student</option><option value="className">Sort: Class</option><option value="roomName">Sort: Room</option><option value="rowNumber">Sort: Row</option></select><button type="button" className={buttonSecondary} onClick={() => setSortDirection((direction) => direction * -1)} aria-label={`Sort ${sortDirection === 1 ? 'descending' : 'ascending'}`} title={`Sort ${sortDirection === 1 ? 'descending' : 'ascending'}`}><span aria-hidden="true">{sortDirection === 1 ? '↑' : '↓'}</span></button></div>
    </header>
    <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Student</th><th className="px-4 py-3">Class</th><th className="px-4 py-3">Room</th><th className="px-4 py-3">Row / seat</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Action</th></tr></thead><tbody className="divide-y divide-slate-100">
      {pageStudents.map((student) => <tr key={student.id} onClick={() => onSelect(student)} className="cursor-pointer hover:bg-cyan-50/50"><td className="px-4 py-3"><p className="font-bold text-slate-800">{student.fullName}</p><p className="mt-0.5 text-xs text-slate-500">{student.admissionNumber}</p></td><td className="px-4 py-3 text-slate-600">{student.className}</td><td className="px-4 py-3 text-slate-600">{student.roomName || '—'}</td><td className="px-4 py-3 text-slate-600">{student.rowNumber ? `${student.rowNumber} / ${student.seatNumber}` : '—'}</td><td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${student.allocationId ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{student.allocationId ? 'Allocated' : 'Unallocated'}</span></td><td className="px-4 py-3 text-right"><button type="button" className="inline-grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-cyan-800 hover:bg-cyan-50" aria-label={`View ${student.fullName}`} onClick={(event) => { event.stopPropagation(); onSelect(student); }}><Eye size={16} /></button></td></tr>)}
    </tbody></table></div>
    <footer className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500"><span>Page {currentPage} of {pageCount}</span><div className="flex gap-2"><button type="button" className={buttonSecondary} disabled={currentPage <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</button><button type="button" className={buttonSecondary} disabled={currentPage >= pageCount} onClick={() => setPage((value) => Math.min(pageCount, value + 1))}>Next</button></div></footer>
  </section>;
}
