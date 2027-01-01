import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, Archive, BarChart3, CheckCircle2, ClipboardCheck, Download,
  FileText, Mail, Plus, RefreshCw, Search, Users, CalendarDays,
} from 'lucide-react';
import api from '../lib/api';
import MetricCard from '../components/MetricCard';
import GroupedBarChart from '../components/GroupedBarChart';

const tabs = [
  ['dashboard', 'Dashboard'],
  ['visitors', 'Visitors'],
  ['correspondence', 'Letters'],
  ['documents', 'Documents'],
  ['meetings', 'Meetings'],
  ['communications', 'Communications'],
  ['tasks', 'Tasks'],
  ['checklist', 'Daily checklist'],
  ['reports', 'Reports'],
  ['student-support', 'Student support'],
  ['staff-support', 'Staff support'],
  ['evaluations', 'Evaluations'],
];

const emptyVisitor = { visitorName: '', phone: '', organisation: '', reason: '', personToVisit: '', arrivalTime: '', departureTime: '', received: false, notes: '', sensitiveNotes: '' };
const emptyLetter = { direction: 'Incoming', referenceNumber: '', eventDate: '', sender: '', recipient: '', subject: '', category: '', responsiblePerson: '', responseDeadline: '', status: 'Pending', confidential: false, notes: '' };
const emptyDocument = { title: '', category: '', referenceNumber: '', ownerPerson: '', documentDate: '', expiryDate: '', confidentiality: 'Internal', tags: '' };
const emptyMeeting = { title: '', meetingDate: '', venue: '', organiser: '', invitees: '', agenda: '', attendance: '', minutes: '', decisions: '', status: 'Planned', submittedForReview: false };
const emptyCommunication = { subject: '', content: '', intendedAudience: 'Staff', channel: 'Email', sender: '', approvalRequired: false };
const emptyTask = { title: '', description: '', category: '', dueDate: '', status: 'Not Started', delayReason: '', revisedDueDate: '', isOverdue: false };
const emptyReport = { reportType: 'Daily', periodStart: '', periodEnd: '', content: '' };
const defaultChecklist = [
  'Check the office and prepare for the working day',
  'Review new letters and messages',
  'Register and assist visitors',
  'File new documents and identify missing documents',
  'Review meeting calendar',
  'Follow up pending correspondence and assigned actions',
  'Update communication records',
  'Submit the daily activity report',
];

export default function SecretaryPage({ user, initialTab = 'dashboard' }) {
  const [active, setActive] = useState(initialTab);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [dashboard, setDashboard] = useState({ counts: {}, tasks: [], visitors: [] });
  const [visitors, setVisitors] = useState([]);
  const [letters, setLetters] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [meetings, setMeetings] = useState([]);
  const [meetingActions, setMeetingActions] = useState([]);
  const [communications, setCommunications] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [checklist, setChecklist] = useState([]);
  const [reports, setReports] = useState([]);
  const [studentSupport, setStudentSupport] = useState([]);
  const [staffSupport, setStaffSupport] = useState([]);
  const [evaluations, setEvaluations] = useState([]);
  const [secretaries, setSecretaries] = useState([]);
  const [search, setSearch] = useState('');

  const isHeadteacher = user?.role === 'school_admin';
  const today = new Date().toISOString().slice(0, 10);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [dashboardRes, visitorsRes, lettersRes, documentsRes, meetingsRes, communicationsRes, tasksRes, checklistRes, reportsRes, evaluationsRes, studentSupportRes, staffSupportRes, secretariesRes] = await Promise.all([
        api.get('/secretary/dashboard'),
        api.get('/secretary/visitors'),
        api.get('/secretary/correspondence'),
        api.get('/secretary/documents'),
        api.get('/secretary/meetings'),
        api.get('/secretary/communications'),
        api.get('/secretary/tasks'),
        api.get('/secretary/checklist', { params: { date: today } }),
        api.get('/secretary/reports'),
        api.get('/secretary/evaluations'),
        api.get('/secretary/student-support'),
        api.get('/secretary/staff-support'),
        isHeadteacher ? api.get('/secretary/secretaries') : Promise.resolve({ data: { secretaries: [] } }),
      ]);
      setDashboard(dashboardRes.data);
      setVisitors(visitorsRes.data.visitors || []);
      setLetters(lettersRes.data.correspondence || []);
      setDocuments(documentsRes.data.documents || []);
      setMeetings(meetingsRes.data.meetings || []);
      setMeetingActions(meetingsRes.data.actions || []);
      setCommunications(communicationsRes.data.communications || []);
      setTasks(tasksRes.data.tasks || []);
      setChecklist(checklistRes.data.checklist || []);
      setReports(reportsRes.data.reports || []);
      setEvaluations(evaluationsRes.data.evaluations || []);
      setSecretaries(secretariesRes.data.secretaries || []);
      setStudentSupport(studentSupportRes.data.records || []);
      setStaffSupport(staffSupportRes.data.records || []);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load Secretary data.');
    } finally {
      setLoading(false);
    }
  }, [isHeadteacher, today]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const visibleVisitors = useMemo(() => {
    const term = search.trim().toLowerCase();
    return term ? visitors.filter((row) => Object.values(row).join(' ').toLowerCase().includes(term)) : visitors;
  }, [search, visitors]);

  const create = async (url, payload, message) => {
    await api.post(url, payload);
    if (message) setError('');
    await load();
  };

  return (
    <div className="space-y-6">
      <section className="rounded-3xl bg-[#17333d] p-6 text-white shadow-xl">
        <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-teal-200">Forever King Academy</p>
        <h1 className="mt-2 text-2xl font-bold">Secretary Workspace</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-300">Visitors, correspondence, archives, meetings, communications, reports and monthly evaluations.</p>
      </section>
      <nav className="flex gap-2 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-2">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" onClick={() => setActive(id)} className={`whitespace-nowrap rounded-xl px-3 py-2 text-xs font-bold ${active === id ? 'bg-cyan-700 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>{label}</button>
        ))}
      </nav>
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
      {loading ? <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">Loading Secretary records...</div> : <>
        {active === 'dashboard' && <Dashboard data={dashboard} onRefresh={load} />}
        {active === 'visitors' && <Visitors rows={visibleVisitors} search={search} setSearch={setSearch} onCreate={(payload) => create('/secretary/visitors', payload)} reload={load} />}
        {active === 'correspondence' && <Letters rows={letters} reload={load} />}
        {active === 'documents' && <Documents rows={documents} reload={load} />}
        {active === 'meetings' && <Meetings rows={meetings} actions={meetingActions} onCreate={(payload) => create('/secretary/meetings', payload)} reload={load} />}
        {active === 'communications' && <Communications rows={communications} userId={user?.id} isHeadteacher={isHeadteacher} onCreate={(payload) => create('/secretary/communications', payload)} reload={load} />}
        {active === 'tasks' && <Tasks rows={tasks} isHeadteacher={isHeadteacher} reload={load} />}
        {active === 'checklist' && <Checklist rows={checklist} reload={load} />}
        {active === 'reports' && <Reports rows={reports} isHeadteacher={isHeadteacher} reload={load} onCreate={(payload) => create('/secretary/reports', payload)} />}
        {active === 'student-support' && <SupportRecords kind="student" rows={studentSupport} userId={user?.id} isHeadteacher={isHeadteacher} reload={load} />}
        {active === 'staff-support' && <SupportRecords kind="staff" rows={staffSupport} userId={user?.id} isHeadteacher={isHeadteacher} reload={load} />}
        {active === 'evaluations' && <Evaluations rows={evaluations} secretaries={secretaries} isHeadteacher={isHeadteacher} reload={load} />}
      </>}
    </div>
  );
}

function Dashboard({ data, onRefresh }) {
  const cards = [
    { label: 'Open tasks', value: data.counts.openTasks, icon: ClipboardCheck, tone: 'blue' },
    { label: 'Overdue tasks', value: data.counts.overdueTasks, icon: AlertTriangle, tone: 'yellow' },
    { label: 'Current visitors', value: data.counts.currentVisitors, icon: Users, tone: 'green' },
    { label: 'Correspondence', value: data.counts.correspondence, icon: Mail, tone: 'violet' },
    { label: 'Upcoming meetings', value: data.counts.upcomingMeetings, icon: CalendarDays, tone: 'cyan' },
    { label: 'Active documents', value: data.counts.documents, icon: FileText, tone: 'teal' },
    { label: 'Submitted reports', value: data.counts.submittedReports, icon: CheckCircle2, tone: 'rose' },
    { label: 'Due in 7 days', value: data.counts.dueSoon, icon: Activity, tone: 'orange' },
  ];
  const exportModule = async (module) => {
    const response = await api.get(`/secretary/export/${module}.csv`, { responseType: 'blob' });
    const url = URL.createObjectURL(response.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = `secretary-${module}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const dateLabel = new Date().toLocaleDateString(undefined, {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
  const chartRows = [
    {
      label: 'Secretary operations',
      values: {
        openTasks: Number(data.counts.openTasks || 0),
        overdueTasks: Number(data.counts.overdueTasks || 0),
        visitors: Number(data.counts.currentVisitors || 0),
        correspondence: Number(data.counts.correspondence || 0),
        meetings: Number(data.counts.upcomingMeetings || 0),
        documents: Number(data.counts.documents || 0),
        reports: Number(data.counts.submittedReports || 0),
      },
    },
  ];
  const chartSeries = [
    { key: 'openTasks', label: 'Open tasks', color: '#1682e8' },
    { key: 'overdueTasks', label: 'Overdue', color: '#f04452' },
    { key: 'visitors', label: 'Visitors', color: '#18b875' },
    { key: 'correspondence', label: 'Letters', color: '#8b5cf6' },
    { key: 'meetings', label: 'Meetings', color: '#14b8a6' },
    { key: 'documents', label: 'Documents', color: '#3b82f6' },
    { key: 'reports', label: 'Reports', color: '#fb7185' },
  ];

  return <section className="space-y-5">
    <header className="inoni-page-heading relative overflow-hidden rounded-2xl border px-4 py-4 shadow-sm sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="inoni-page-heading-icon grid h-12 w-12 shrink-0 place-items-center rounded-xl"><Activity size={24} strokeWidth={2.5} /></span>
          <div className="min-w-0">
            <p className="inoni-page-heading-eyebrow">Forever King Academy <span className="px-1 text-white/50">›</span> Secretary</p>
            <h1 className="inoni-page-heading-title font-display">Dashboard (Overview)</h1>
            <p className="inoni-page-heading-description">Live overview of your assigned office and operational work.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inoni-page-heading-control inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-[11px] font-semibold shadow-sm"><CalendarDays size={15} />{dateLabel}</span>
          <button type="button" onClick={onRefresh} className="inoni-page-heading-button inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-[11px] font-bold shadow-sm"><RefreshCw size={14} />Refresh</button>
        </div>
      </div>
    </header>

    <section aria-label="Secretary overview cards" className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
      {cards.map(({ label, value, icon: Icon, tone }) => (
        <MetricCard key={label} dashboardVariant label={label} value={Number(value || 0).toLocaleString()} icon={Icon} tone={tone} />
      ))}
    </section>

    <section className="grid gap-5 xl:grid-cols-[1fr_1fr]">
      <Panel title="Secretary operations overview" icon={BarChart3}>
        <GroupedBarChart
          className="mt-3"
          rows={chartRows}
          series={chartSeries}
          maxValue={Math.max(...chartSeries.map((item) => Number(chartRows[0]?.values[item.key] || 0)), 1)}
          emptyText="No Secretary activity is available."
        />
      </Panel>
      <Panel title="Dashboard exports" icon={Download}>
        <div className="grid gap-3 p-4 sm:grid-cols-2">
          <button type="button" onClick={() => exportModule('visitors')} className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-left text-xs font-bold text-slate-700 transition hover:border-cyan-300 hover:bg-cyan-50">
            <Users size={18} className="mb-3 text-cyan-700" />Export visitor records
          </button>
          <button type="button" onClick={() => exportModule('reports')} className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-left text-xs font-bold text-slate-700 transition hover:border-cyan-300 hover:bg-cyan-50">
            <FileText size={18} className="mb-3 text-cyan-700" />Export reports
          </button>
          <button type="button" onClick={() => exportModule('correspondence')} className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-left text-xs font-bold text-slate-700 transition hover:border-cyan-300 hover:bg-cyan-50">
            <Mail size={18} className="mb-3 text-cyan-700" />Export correspondence
          </button>
          <button type="button" onClick={() => exportModule('documents')} className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-left text-xs font-bold text-slate-700 transition hover:border-cyan-300 hover:bg-cyan-50">
            <Archive size={18} className="mb-3 text-cyan-700" />Export documents
          </button>
        </div>
      </Panel>
    </section>
  </section>;
}

function Panel({ title, icon: Icon, children }) {
  return <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4">
    <div className="flex items-center gap-2.5">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-700"><Icon size={16} /></span>
      <h2 className="font-display text-xs font-extrabold text-[#17345e]">{title}</h2>
    </div>
    {children}
  </section>;
}

async function downloadPrivateFile(storageUrl) {
  const { data } = await api.get(storageUrl, { responseType: 'blob' });
  const fileUrl = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = fileUrl;
  link.download = storageUrl.split('/').pop() || 'secretary-document';
  link.click();
  URL.revokeObjectURL(fileUrl);
}

function Visitors({ rows, search, setSearch, onCreate }) {
  const [form, setForm] = useState(emptyVisitor);
  const update = (key) => (event) => setForm((value) => ({ ...value, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const submit = async (event) => { event.preventDefault(); await onCreate(form); setForm(emptyVisitor); };
  return <section className="grid gap-5 xl:grid-cols-[360px_1fr]"><FormCard title="Register visitor" onSubmit={submit}>
    {['visitorName','phone','organisation','reason','personToVisit'].map((key) => <Input key={key} label={key === 'visitorName' ? 'Visitor name' : key.replace(/([A-Z])/g,' $1')} value={form[key]} onChange={update(key)} required={key === 'visitorName'} />)}
    <Input label="Arrival time" type="datetime-local" value={form.arrivalTime} onChange={update('arrivalTime')} />
    <Input label="Departure time" type="datetime-local" value={form.departureTime} onChange={update('departureTime')} />
    <label className="flex items-center gap-2 text-xs font-bold text-slate-600"><input type="checkbox" checked={form.received} onChange={update('received')} /> Visitor received</label>
    <Textarea label="Notes" value={form.notes} onChange={update('notes')} />
    <Textarea label="Sensitive notes (Headteacher restricted)" value={form.sensitiveNotes} onChange={update('sensitiveNotes')} />
  </FormCard><div className="rounded-2xl border border-slate-200 bg-white p-5"><SearchBox value={search} onChange={setSearch} /><Table columns={[
    ['visitorName','Visitor'],['organisation','Organisation'],['personToVisit','Person visited'],['arrivalTime','Arrival'],['received','Received'],
  ]} rows={rows} /></div></section>;
}

function Letters({ rows, reload }) {
  const [form, setForm] = useState(emptyLetter);
  const [file, setFile] = useState(null);
  const update = (key) => (event) => setForm((value) => ({ ...value, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    const data = new FormData();
    Object.entries(form).forEach(([key, value]) => data.append(key, value));
    if (file) data.append('file', file);
    await api.post('/secretary/correspondence', data, { headers: { 'Content-Type': 'multipart/form-data' } });
    setForm(emptyLetter); setFile(null);
    await reload();
  };
  return <section className="grid gap-5 xl:grid-cols-[360px_1fr]"><FormCard title="Register correspondence" onSubmit={submit}>
    <Select label="Direction" value={form.direction} onChange={update('direction')} options={['Incoming','Outgoing']} />
    {['referenceNumber','sender','recipient','subject','category','responsiblePerson'].map((key) => <Input key={key} label={key.replace(/([A-Z])/g,' $1')} value={form[key]} onChange={update(key)} required={key === 'subject'} />)}
    <Input label="Event date" type="date" value={form.eventDate} onChange={update('eventDate')} />
    <Input label="Response deadline" type="datetime-local" value={form.responseDeadline} onChange={update('responseDeadline')} />
    <Select label="Status" value={form.status} onChange={update('status')} options={['Pending','Awaiting Response','In Progress','Closed','Completed']} />
    <label className="flex items-center gap-2 text-xs font-bold text-slate-600"><input type="checkbox" checked={form.confidential} onChange={update('confidential')} /> Confidential correspondence</label>
    <Textarea label="Notes" value={form.notes} onChange={update('notes')} />
    <label className="block text-[11px] font-bold text-slate-600">Attachment<input type="file" onChange={(event) => setFile(event.target.files?.[0] || null)} className="mt-1.5 block w-full rounded-xl border border-slate-200 p-3 text-xs" /></label>
  </FormCard><div className="rounded-2xl border border-slate-200 bg-white p-5"><Table columns={[['referenceNumber','Reference'],['direction','Direction'],['subject','Subject'],['status','Status'],['responseDeadline','Deadline'],['attachmentUrl','File']]} rows={rows} downloadKey="attachmentUrl" onDownload={downloadPrivateFile} /></div></section>;
}

function Documents({ rows, reload }) {
  const [form, setForm] = useState(emptyDocument); const [file, setFile] = useState(null);
  const update = (key) => (event) => setForm((value) => ({ ...value, [key]: event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    const data = new FormData();
    Object.entries(form).forEach(([key, value]) => data.append(key, value));
    if (file) data.append('file', file);
    await api.post('/secretary/documents', data, { headers: { 'Content-Type': 'multipart/form-data' } });
    setForm(emptyDocument); setFile(null); await reload();
  };
  const archive = async (row) => { await api.patch(`/secretary/documents/${row.id}/archive`, { archive: row.archiveStatus !== 'Archived' }); await reload(); };
  return <section className="grid gap-5 xl:grid-cols-[360px_1fr]"><FormCard title="Upload document" onSubmit={submit}>
    {['title','category','referenceNumber','ownerPerson','tags'].map((key) => <Input key={key} label={key.replace(/([A-Z])/g,' $1')} value={form[key]} onChange={update(key)} required={key === 'title'} />)}
    <Input label="Document date" type="date" value={form.documentDate} onChange={update('documentDate')} />
    <Input label="Expiry / review date" type="date" value={form.expiryDate} onChange={update('expiryDate')} />
    <Select label="Confidentiality" value={form.confidentiality} onChange={update('confidentiality')} options={['Public','Internal','Confidential','Restricted']} />
    <input type="file" onChange={(event) => setFile(event.target.files?.[0] || null)} className="rounded-xl border border-slate-200 p-3 text-xs" />
  </FormCard><div className="rounded-2xl border border-slate-200 bg-white p-5"><Table columns={[['title','Title'],['category','Category'],['referenceNumber','Reference'],['expiryDate','Expiry'],['archiveStatus','Status'],['storageUrl','File']]} rows={rows} downloadKey="storageUrl" onDownload={downloadPrivateFile} actionLabel="Archive / restore" onAction={archive} /></div></section>;
}

function Meetings({ rows, actions, onCreate, reload }) {
  const [form, setForm] = useState(emptyMeeting);
  const [editingId, setEditingId] = useState(null);
  const [actionTitle, setActionTitle] = useState('');
  const [actionOwner, setActionOwner] = useState('');
  const [actionDueDate, setActionDueDate] = useState('');
  const update = (key) => (event) => setForm((value) => ({ ...value, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    const action = { actionTitle, responsiblePerson: actionOwner, dueDate: actionDueDate, status: 'Pending' };
    if (editingId) {
      await api.patch(`/secretary/meetings/${editingId}`, form);
      if (actionTitle.trim()) await api.post(`/secretary/meetings/${editingId}/actions`, action);
    } else await onCreate({ ...form, actions: actionTitle.trim() ? [action] : [] });
    setForm(emptyMeeting);
    setEditingId(null);
    setActionTitle('');
    setActionOwner('');
    setActionDueDate('');
    await reload();
  };
  const edit = (meeting) => {
    setEditingId(meeting.id);
    setForm({
      title: meeting.title || '',
      meetingDate: meeting.meetingDate ? new Date(meeting.meetingDate).toISOString().slice(0, 16) : '',
      venue: meeting.venue || '',
      organiser: meeting.organiser || '',
      invitees: meeting.invitees || '',
      agenda: meeting.agenda || '',
      attendance: meeting.attendance || '',
      minutes: meeting.minutes || '',
      decisions: meeting.decisions || '',
      status: meeting.status || 'Planned',
      submittedForReview: meeting.submittedForReview || false,
    });
  };
  const updateAction = async (action, status) => { await api.patch(`/secretary/meetings/${action.meetingId}/actions/${action.id}`, { ...action, actionTitle: action.actionTitle, status }); await reload(); };
  return <section className="grid gap-5 xl:grid-cols-[360px_1fr]"><FormCard title={editingId ? 'Update meeting record' : 'Schedule meeting'} onSubmit={submit}>
    {['title','venue','organiser','invitees'].map((key) => <Input key={key} label={key.replace(/([A-Z])/g,' $1')} value={form[key]} onChange={update(key)} required={key === 'title'} />)}
    <Input label="Meeting date and time" type="datetime-local" value={form.meetingDate} onChange={update('meetingDate')} />
    <Textarea label="Agenda" value={form.agenda} onChange={update('agenda')} />
    <Textarea label="Attendance" value={form.attendance} onChange={update('attendance')} />
    <Textarea label="Meeting minutes" value={form.minutes} onChange={update('minutes')} />
    <Textarea label="Decisions" value={form.decisions} onChange={update('decisions')} />
    <Input label="Action item" value={actionTitle} onChange={(event) => setActionTitle(event.target.value)} />
    <Input label="Action owner" value={actionOwner} onChange={(event) => setActionOwner(event.target.value)} />
    <Input label="Action due date" type="date" value={actionDueDate} onChange={(event) => setActionDueDate(event.target.value)} />
    <label className="flex items-center gap-2 text-xs font-bold text-slate-600"><input type="checkbox" checked={form.submittedForReview} onChange={update('submittedForReview')} /> Submit minutes for Headteacher review</label>
  </FormCard><div className="rounded-2xl border border-slate-200 bg-white p-5"><Table columns={[['title','Meeting'],['meetingDate','Date'],['venue','Venue'],['status','Status']]} rows={rows} actionLabel="Edit" onAction={edit} /><h3 className="mt-5 text-sm font-bold text-slate-700">Action items</h3><div className="mt-3 space-y-2">{actions.map((action) => <div key={action.id} className="flex items-center justify-between rounded-xl border border-slate-100 p-3 text-xs"><span><b>{action.actionTitle}</b><br /><span className="text-slate-400">{action.responsiblePerson || 'Unassigned'} · {action.dueDate ? new Date(action.dueDate).toLocaleDateString() : 'No due date'} · {action.status}</span></span><button type="button" onClick={() => updateAction(action, action.status === 'Completed' ? 'Pending' : 'Completed')} className="rounded-lg bg-cyan-50 px-3 py-2 font-bold text-cyan-700">{action.status === 'Completed' ? 'Reopen' : 'Complete'}</button></div>)}</div></div></section>;
}

function Communications({ rows, userId, isHeadteacher, onCreate, reload }) {
  const [form, setForm] = useState(emptyCommunication);
  const update = (key) => (event) => setForm((value) => ({ ...value, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const submit = async (event) => { event.preventDefault(); await onCreate(form); setForm(emptyCommunication); };
  const approve = async (row) => { await api.patch(`/secretary/communications/${row.id}/approve`); await reload(); };
  const send = async (row) => { await api.patch(`/secretary/communications/${row.id}/send`); await reload(); };
  return <section className="grid gap-5 xl:grid-cols-[360px_1fr]"><FormCard title="Prepare communication" onSubmit={submit}>
    {['subject','sender'].map((key) => <Input key={key} label={key === 'sender' ? 'Sender' : 'Subject'} value={form[key]} onChange={update(key)} required={key === 'subject'} />)}
    <Select label="Audience" value={form.intendedAudience} onChange={update('intendedAudience')} options={['Staff','Parents','Students','All']} />
    <Select label="Channel" value={form.channel} onChange={update('channel')} options={['Internal','Email','WhatsApp']} />
    <Textarea label="Message content" value={form.content} onChange={update('content')} />
    <label className="flex items-center gap-2 text-xs font-bold text-slate-600"><input type="checkbox" checked={form.approvalRequired} onChange={update('approvalRequired')} /> Requires Headteacher approval</label>
  </FormCard><div className="rounded-2xl border border-slate-200 bg-white p-5"><Table columns={[['subject','Subject'],['intendedAudience','Audience'],['channel','Channel'],['deliveryStatus','Delivery'],['status','Status']]} rows={rows} /><div className="mt-4 space-y-2">{rows.map((row) => <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 p-3 text-xs"><span><b>{row.subject}</b> · {row.status}</span><div className="flex gap-2">{isHeadteacher && row.status === 'Awaiting Approval' && <button type="button" onClick={() => approve(row)} className="rounded-lg bg-emerald-50 px-3 py-2 font-bold text-emerald-700">Approve</button>}{(isHeadteacher || Number(row.createdBy) === Number(userId)) && row.status !== 'Awaiting Approval' && row.status !== 'Sent' && <button type="button" onClick={() => send(row)} className="rounded-lg bg-cyan-700 px-3 py-2 font-bold text-white">{row.status === 'Delivery Failed' ? 'Retry delivery' : 'Send'}</button>}</div></div>)}</div></div></section>;
}

function Tasks({ rows, isHeadteacher, reload }) {
  const [form, setForm] = useState(emptyTask);
  const [editingId, setEditingId] = useState(null);
  const update = (key) => (event) => setForm((value) => ({ ...value, [key]: event.target.value }));
  const updateDueDate = (key) => (event) => setForm((current) => {
    const next = { ...current, [key]: event.target.value };
    const effectiveDueDate = next.revisedDueDate || next.dueDate;
    return { ...next, isOverdue: Boolean(effectiveDueDate && Date.parse(effectiveDueDate) < Date.now()) };
  });
  const submit = async (event) => {
    event.preventDefault();
    if (editingId) await api.patch(`/secretary/tasks/${editingId}`, form);
    else await api.post('/secretary/tasks', form);
    setForm(emptyTask);
    setEditingId(null);
    await reload();
  };
  const edit = (task) => {
    setEditingId(task.id);
    setForm({
      title: task.title || '',
      description: task.description || '',
      category: task.category || '',
      dueDate: task.dueDate ? new Date(task.dueDate).toISOString().slice(0, 16) : '',
      status: task.status || 'Not Started',
      delayReason: task.delayReason || '',
      revisedDueDate: task.revisedDueDate ? new Date(task.revisedDueDate).toISOString().slice(0, 16) : '',
      assignedTo: task.assignedTo || '',
      isOverdue: Boolean(task.isOverdue),
    });
  };
  return <section className="grid gap-5 xl:grid-cols-[360px_1fr]"><FormCard title={editingId ? 'Update task' : 'Create task'} onSubmit={submit}>
    <Input label="Task title" value={form.title} onChange={update('title')} required />
    <Textarea label="Description" value={form.description} onChange={update('description')} />
    <Input label="Category" value={form.category} onChange={update('category')} />
    <Input label="Due date" type="datetime-local" value={form.dueDate} onChange={updateDueDate('dueDate')} />
    <Select label="Status" value={form.status} onChange={update('status')} options={['Not Started','In Progress','Completed']} />
    {form.isOverdue && form.status !== 'Completed' && <>
      <Textarea label="Reason for delay" value={form.delayReason} onChange={update('delayReason')} />
      <Input label="Revised due date" type="datetime-local" value={form.revisedDueDate} onChange={updateDueDate('revisedDueDate')} />
    </>}
    {isHeadteacher && <Input label="Assigned user id (Secretary or Headteacher)" value={form.assignedTo || ''} onChange={update('assignedTo')} />}
    <div className="flex gap-2"><button type="submit" className="flex-1 rounded-xl bg-cyan-700 px-4 py-3 text-xs font-bold text-white">{editingId ? 'Update task' : 'Save task'}</button>{editingId && <button type="button" onClick={() => { setEditingId(null); setForm(emptyTask); }} className="rounded-xl border px-3 text-xs font-bold">Cancel</button>}</div>
  </FormCard><div className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="mb-4 text-sm font-bold text-slate-800">Task list</h2><div className="space-y-3">{rows.map((task) => {
    const due = task.revisedDueDate || task.dueDate;
    const overdue = Boolean(task.isOverdue);
    return <article key={task.id} className={`rounded-xl border p-4 ${overdue ? 'border-rose-200 bg-rose-50' : 'border-slate-100 bg-white'}`}>
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="text-sm font-bold text-slate-800">{task.title}</h3><p className="mt-1 text-xs text-slate-500">{task.description || task.category || 'No description'}</p><p className={`mt-2 text-[10px] font-semibold ${overdue ? 'text-rose-700' : 'text-slate-400'}`}>{overdue ? 'OVERDUE · ' : 'Due · '}{due ? new Date(due).toLocaleString() : 'No due date'}</p>{task.delayReason && <p className="mt-1 text-[10px] text-slate-600">Delay: {task.delayReason}</p>}</div><div className="flex items-center gap-2"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600">{overdue ? 'Overdue' : task.status}</span><button type="button" onClick={() => edit(task)} className="rounded-lg bg-cyan-50 px-3 py-2 text-[10px] font-bold text-cyan-700">Edit</button></div></div>
    </article>;
  })}{!rows.length && <p className="py-8 text-center text-xs text-slate-400">No tasks recorded.</p>}</div></div></section>;
}

function Checklist({ rows, reload }) {
  const [items, setItems] = useState(() => rows.length
    ? rows.map((row) => ({ taskTitle: row.taskTitle, status: row.status, note: row.note || '' }))
    : defaultChecklist.map((taskTitle) => ({ taskTitle, status: 'Not Started', note: '' })));
  const save = async () => { await api.put('/secretary/checklist', { date: new Date().toISOString().slice(0, 10), items }); await reload(); };
  return <section className="rounded-2xl border border-slate-200 bg-white p-5"><div className="mb-4 flex items-center justify-between"><h2 className="font-bold text-slate-800">Daily checklist</h2><button type="button" onClick={save} className="rounded-xl bg-cyan-700 px-4 py-2 text-xs font-bold text-white">Save checklist</button></div><div className="space-y-3">{items.map((item, index) => <div key={item.taskTitle} className="grid gap-3 rounded-xl border border-slate-100 p-3 md:grid-cols-[1fr_180px_1fr]"><b className="text-xs text-slate-700">{index + 1}. {item.taskTitle}</b><select value={item.status} onChange={(event) => setItems((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, status: event.target.value } : row))} className="rounded-lg border border-slate-200 px-3 py-2 text-xs"><option>Not Started</option><option>In Progress</option><option>Completed</option><option>Not Applicable</option></select><input value={item.note} onChange={(event) => setItems((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, note: event.target.value } : row))} placeholder="Short note" className="rounded-lg border border-slate-200 px-3 py-2 text-xs" /></div>)}</div></section>;
}

function Reports({ rows, isHeadteacher, reload, onCreate }) {
  const [form, setForm] = useState(emptyReport);
  const update = (key) => (event) => setForm((value) => ({ ...value, [key]: event.target.value }));
  const submit = async (event) => { event.preventDefault(); await onCreate(form); setForm(emptyReport); };
  const status = async (row, nextStatus) => { const comments = nextStatus === 'Returned for Correction' ? window.prompt('Correction comments') || '' : ''; await api.patch(`/secretary/reports/${row.id}/status`, { status: nextStatus, comments }); await reload(); };
  const correct = async (row) => {
    const content = (window.prompt('Correct report content', row.content || '') ?? row.content) || '';
    await api.patch(`/secretary/reports/${row.id}`, { reportType: row.reportType, periodStart: row.periodStart, periodEnd: row.periodEnd, content });
    await reload();
  };
  return <section className={`grid gap-5 ${isHeadteacher ? '' : 'xl:grid-cols-[360px_1fr]'}`}>{!isHeadteacher && <FormCard title="Create report" onSubmit={submit}>
    <Select label="Report type" value={form.reportType} onChange={update('reportType')} options={['Daily','Monthly']} />
    <Input label="Period start" type="date" value={form.periodStart} onChange={update('periodStart')} />
    <Input label="Period end" type="date" value={form.periodEnd} onChange={update('periodEnd')} />
    <Textarea label="Report content" value={form.content} onChange={update('content')} />
  </FormCard>}<div className="rounded-2xl border border-slate-200 bg-white p-5"><Table columns={[['reportType','Type'],['periodStart','Start'],['periodEnd','End'],['status','Status'],['reviewerComments','Comments']]} rows={rows} /><div className="mt-4 space-y-2">{rows.map((row) => <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 p-3 text-xs"><span><b>{row.reportType} report</b> — {row.status}</span><div className="flex gap-2">{!isHeadteacher && row.status === 'Draft' && <button type="button" onClick={() => status(row,'Submitted')} className="rounded-lg bg-cyan-700 px-3 py-2 font-bold text-white">Submit</button>}{!isHeadteacher && row.status === 'Returned for Correction' && <><button type="button" onClick={() => correct(row)} className="rounded-lg bg-amber-50 px-3 py-2 font-bold text-amber-700">Correct</button><button type="button" onClick={() => status(row,'Submitted')} className="rounded-lg bg-cyan-700 px-3 py-2 font-bold text-white">Resubmit</button></>}{isHeadteacher && ['Submitted','Under Review'].includes(row.status) && <>{row.status === 'Submitted' && <button type="button" onClick={() => status(row,'Under Review')} className="rounded-lg bg-blue-50 px-3 py-2 font-bold text-blue-700">Review</button>}<button type="button" onClick={() => status(row,'Approved')} className="rounded-lg bg-emerald-50 px-3 py-2 font-bold text-emerald-700">Approve</button><button type="button" onClick={() => status(row,'Returned for Correction')} className="rounded-lg bg-amber-50 px-3 py-2 font-bold text-amber-700">Return</button></>}</div></div>)}</div></div></section>;
}

function SupportRecords({ kind, rows, userId, isHeadteacher, reload }) {
  const isStudent = kind === 'student';
  const emptyForm = () => isStudent
    ? { studentId: '', documentTitle: '', missingItems: '', permittedContactFields: '', correctionStatus: 'Pending', routedTo: '', correctionNotes: '' }
    : { staffUserId: '', documentTitle: '', documentType: '', missingItems: '', expiryDate: '' };
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [file, setFile] = useState(null);
  const update = (key) => (event) => setForm((value) => ({ ...value, [key]: event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    if (isStudent && editingId) {
      await api.patch(`/secretary/student-support/${editingId}`, form);
    } else {
      const data = new FormData();
      Object.entries(form).forEach(([key, value]) => data.append(key, value));
      if (file) data.append('file', file);
      await api.post(`/secretary/${kind}-support`, data, { headers: { 'Content-Type': 'multipart/form-data' } });
    }
    setForm(emptyForm());
    setEditingId(null);
    setFile(null);
    await reload();
  };
  const editStudent = (row) => {
    setEditingId(row.id);
    setForm({
      studentId: row.studentId || '',
      documentTitle: row.documentTitle || '',
      missingItems: row.missingItems || '',
      permittedContactFields: row.permittedContactFields || '',
      correctionStatus: row.correctionStatus || 'Pending',
      routedTo: row.routedTo || '',
      correctionNotes: row.correctionNotes || '',
    });
  };
  const archiveStaff = async (row) => {
    await api.patch(`/secretary/staff-support/${row.id}/archive`, { archive: row.archiveStatus !== 'Archived' });
    await reload();
  };
  return <section className="grid gap-5 xl:grid-cols-[360px_1fr]"><FormCard title={editingId ? 'Update student support' : isStudent ? 'Student administrative support' : 'Staff document support'} onSubmit={submit}>
    {isStudent
      ? <><Input label="Student id" value={form.studentId} onChange={update('studentId')} /><Input label="Document title" value={form.documentTitle} onChange={update('documentTitle')} required /><Textarea label="Missing admission documents" value={form.missingItems} onChange={update('missingItems')} /><Input label="Permitted contact fields" value={form.permittedContactFields} onChange={update('permittedContactFields')} /><Select label="Correction status" value={form.correctionStatus} onChange={update('correctionStatus')} options={['Pending','In Progress','Completed','Routed']} /><Input label="Route correction to user id" value={form.routedTo} onChange={update('routedTo')} /><Textarea label="Correction notes" value={form.correctionNotes} onChange={update('correctionNotes')} /></>
      : <><Input label="Staff user id" value={form.staffUserId} onChange={update('staffUserId')} /><Input label="Document title" value={form.documentTitle} onChange={update('documentTitle')} required /><Input label="Document type" value={form.documentType} onChange={update('documentType')} /><Textarea label="Missing documents" value={form.missingItems} onChange={update('missingItems')} /><Input label="Contract expiry date" type="date" value={form.expiryDate} onChange={update('expiryDate')} /></>}
    {!editingId && <label className="block text-[11px] font-bold text-slate-600">Supporting file<input type="file" onChange={(event) => setFile(event.target.files?.[0] || null)} className="mt-1.5 block w-full rounded-xl border border-slate-200 p-3 text-xs" /></label>}
  </FormCard><div className="rounded-2xl border border-slate-200 bg-white p-5"><Table columns={isStudent
    ? [['studentId','Student'],['documentTitle','Document'],['missingItems','Missing'],['correctionStatus','Status'],['correctionNotes','Notes'],['storageUrl','File']]
    : [['staffUserId','Staff'],['documentTitle','Document'],['documentType','Type'],['expiryDate','Expiry'],['archiveStatus','Status'],['storageUrl','File']]} rows={rows} downloadKey="storageUrl" onDownload={downloadPrivateFile}
    actionLabel={isStudent ? 'Update' : 'Archive / restore'}
    onAction={isStudent ? (row) => {
      if (isHeadteacher || Number(row.createdBy) === Number(userId)) editStudent(row);
    } : archiveStaff} /></div></section>;
}

function Evaluations({ rows, secretaries, isHeadteacher, reload }) {
  const [secretaryId, setSecretaryId] = useState('');
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [editingId, setEditingId] = useState(null);
  const [correctionReason, setCorrectionReason] = useState('');
  const [scores, setScores] = useState([
    ['Document management and filing',20],['Communication management',15],['Visitor management',10],['Meeting management',10],['Student and staff records support',15],['Daily and monthly reporting',15],['Professional conduct, accuracy and confidentiality',15],
  ].map(([criterion,max]) => ({ criterion,max,score:0,comments:'',evidenceReference:'' })));
  const rubric = scores.map(({ criterion, max }) => ({ criterion, max }));
  const submit = async (event) => {
    event.preventDefault();
    if (!secretaryId) return;
    if (editingId) {
      await api.patch(`/secretary/evaluations/${editingId}/correct`, { reason: correctionReason, scores });
    } else {
      await api.post('/secretary/evaluations', { secretaryId, evaluationMonth: month, scores });
    }
    setEditingId(null);
    setCorrectionReason('');
    await reload();
  };
  const edit = (evaluation) => {
    setEditingId(evaluation.id);
    setSecretaryId(String(evaluation.secretaryId));
    setMonth(String(evaluation.evaluationMonth).slice(0, 7));
    setCorrectionReason('');
    setScores(rubric.map(({ criterion, max }) => {
      const current = evaluation.scores.find((item) => item.criterion === criterion);
      return {
        criterion,
        max,
        score: Number(current?.score || 0),
        comments: current?.comments || '',
        evidenceReference: current?.evidenceReference || '',
      };
    }));
  };
  const total = scores.reduce((sum, item) => sum + Number(item.score || 0), 0);
  return <section className="grid gap-5 xl:grid-cols-[420px_1fr]">{isHeadteacher && <FormCard title={editingId ? 'Correct monthly evaluation' : 'Monthly evaluation — 100 points'} onSubmit={submit}>
    <Select label="Secretary" value={secretaryId} onChange={(event) => setSecretaryId(event.target.value)} options={secretaries.map((secretary) => ({ value: String(secretary.id), label: `${secretary.fullName} · ${secretary.email}` }))} required />
    <Input label="Evaluation month" type="month" value={month} onChange={(event) => setMonth(event.target.value)} required />
    {editingId && <Textarea label="Correction reason (required)" value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} required />}
    <div className="space-y-3">{scores.map((item,index) => <div key={item.criterion} className="rounded-xl border border-slate-100 p-3"><div className="flex items-center justify-between text-xs"><b>{item.criterion}</b><span>0–{item.max}</span></div><input type="number" min="0" max={item.max} value={item.score} onChange={(event) => setScores((current) => current.map((row,rowIndex) => rowIndex === index ? { ...row, score: Math.max(0, Math.min(item.max, Number(event.target.value || 0))) } : row))} className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" /><input value={item.comments} onChange={(event) => setScores((current) => current.map((row,rowIndex) => rowIndex === index ? { ...row, comments:event.target.value } : row))} placeholder="Comments" className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" /><input value={item.evidenceReference} onChange={(event) => setScores((current) => current.map((row,rowIndex) => rowIndex === index ? { ...row, evidenceReference:event.target.value } : row))} placeholder="Evidence or reference" className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs" /></div>)}</div>
    <div className="rounded-xl bg-cyan-50 p-3 text-center text-sm font-bold text-cyan-800">Total: {total} / 100</div>
  </FormCard>}<div className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="mb-4 text-sm font-bold text-slate-800">Evaluation history</h2><div className="space-y-3">{rows.map((row) => <article key={row.id} className="rounded-xl border border-slate-100 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-sm font-bold text-slate-800">{row.secretaryName || 'Your evaluation'} · {String(row.evaluationMonth).slice(0, 7)}</h3><p className="mt-1 text-xs text-slate-500">Score: <b>{Number(row.totalScore).toFixed(1)} / 100</b> · {row.status}</p>{row.correctionReason && <p className="mt-1 text-[10px] text-slate-500">Correction: {row.correctionReason}</p>}</div>{isHeadteacher && <button type="button" onClick={() => edit(row)} className="rounded-lg bg-amber-50 px-3 py-2 text-[10px] font-bold text-amber-800">Correct with reason</button>}</div><div className="mt-3 grid gap-2 sm:grid-cols-2">{row.scores.map((score) => <div key={score.criterion} className="rounded-lg bg-slate-50 p-2 text-[10px]"><div className="flex justify-between gap-2"><b>{score.criterion}</b><span className="font-bold">{score.score}/{score.maxScore}</span></div>{score.comments && <p className="mt-1 text-slate-500">{score.comments}</p>}{score.evidenceReference && <p className="mt-1 text-cyan-700">Evidence: {score.evidenceReference}</p>}</div>)}</div></article>)}{!rows.length && <p className="py-8 text-center text-xs text-slate-400">No evaluations have been recorded.</p>}</div></div></section>;
}

function FormCard({ title, onSubmit, children }) {
  return <form onSubmit={onSubmit} className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-slate-800"><Plus size={16} />{title}</h2><div className="space-y-3">{children}</div><button type="submit" className="mt-4 w-full rounded-xl bg-cyan-700 px-4 py-3 text-xs font-bold text-white">Save record</button></form>;
}
function Input({ label, required, ...props }) { return <label className="block text-[11px] font-bold text-slate-600">{label}{required && ' *'}<input {...props} required={required} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-xs text-slate-800 outline-none focus:border-cyan-500" /></label>; }
function Textarea({ label, ...props }) { return <label className="block text-[11px] font-bold text-slate-600">{label}<textarea {...props} rows="3" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-xs text-slate-800 outline-none focus:border-cyan-500" /></label>; }
function Select({ label, options, ...props }) { return <label className="block text-[11px] font-bold text-slate-600">{label}<select {...props} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-xs text-slate-800"><option value="">Select</option>{options.map((option) => { const value = typeof option === 'string' ? option : option.value; const text = typeof option === 'string' ? option : option.label; return <option key={value} value={value}>{text}</option>; })}</select></label>; }
function SearchBox({ value, onChange }) { return <label className="mb-4 flex items-center gap-2 rounded-xl border border-slate-200 px-3"><Search size={15} className="text-slate-400" /><input value={value} onChange={(event) => onChange(event.target.value)} placeholder="Search records" className="w-full py-2.5 text-xs outline-none" /></label>; }
function Table({ columns, rows, actionLabel, onAction, downloadKey, onDownload }) {
  return <div className="overflow-x-auto"><table className="w-full text-left"><thead><tr>{columns.map(([,label]) => <th key={label} className="border-b border-slate-100 px-3 py-2 text-[10px] uppercase text-slate-400">{label}</th>)}{actionLabel && <th className="border-b border-slate-100 px-3 py-2" />}</tr></thead><tbody>{rows.length ? rows.map((row) => <tr key={row.id}>{columns.map(([key]) => <td key={key} className="border-b border-slate-50 px-3 py-3 text-xs text-slate-600">{key === downloadKey && row[key] && onDownload ? <button type="button" onClick={() => onDownload(row[key])} className="rounded-lg bg-cyan-50 px-2 py-1.5 text-[10px] font-bold text-cyan-700">Download</button> : row[key] === true ? 'Yes' : row[key] === false ? 'No' : row[key] || '-'}</td>)}{actionLabel && <td className="border-b border-slate-50 px-3 py-3"><button type="button" onClick={() => onAction(row)} className="whitespace-nowrap rounded-lg bg-slate-100 px-2 py-1.5 text-[10px] font-bold text-slate-700">{actionLabel}</button></td>}</tr>) : <tr><td colSpan={columns.length + (actionLabel ? 1 : 0)} className="py-10 text-center text-xs text-slate-400">No records</td></tr>}</tbody></table></div>;
}
