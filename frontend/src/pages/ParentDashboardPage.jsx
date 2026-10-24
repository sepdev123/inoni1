import { useEffect, useState } from 'react';
import {
  Bus, CalendarDays, CircleDollarSign, MapPin, Navigation,
  ShieldCheck, Users,
} from 'lucide-react';
import api from '../lib/api';

export default function ParentDashboardPage({ onNavigate }) {
  const [children, setChildren] = useState([]);
  const [messages, setMessages] = useState([]);
  const [transportChildren, setTransportChildren] = useState([]);
  const [error, setError] = useState('');
  const [transportError, setTransportError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([api.get('/parent/summary'), api.get('/school-messages')]).then(([summary, communication]) => {
      if (!active) return;
      setChildren(summary.data.children || []);
      setMessages(communication.data.messages || []);
    }).catch((requestError) => {
      if (active) setError(requestError.response?.data?.error || 'Unable to load parent dashboard.');
    });
    const loadTransport = () => api.get('/transport/overview').then(({ data }) => {
      if (active) {
        setTransportChildren(data.students || []);
        setTransportError('');
      }
    }).catch((requestError) => {
      if (active) setTransportError(requestError.response?.data?.error || 'Unable to load transport information.');
    });
    void loadTransport();
    const timer = window.setInterval(() => { void loadTransport(); }, 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  const paid = children.reduce((sum, child) => sum + Number(child.feesPaid || 0), 0);
  const absences = children.reduce((sum, child) => sum + Number(child.absences || 0), 0);
  const latestMeeting = messages.find((message) => message.messageType === 'meeting');
  const onRoadCount = transportChildren.filter((child) => child.tripStatus === 'on_road').length;

  return <div className="family-dashboard-page space-y-6 p-5 sm:p-8">
    <section className="rounded-3xl bg-gradient-to-br from-[#17333d] to-[#167a87] p-6 text-white shadow-xl sm:p-8">
      <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-teal-200">Parent portal</p>
      <h1 className="mt-3 font-display text-2xl font-bold sm:text-3xl">Your family dashboard</h1>
      <p className="mt-3 text-sm text-slate-200">Follow your children&apos;s school progress, attendance, transport and payments.</p>
    </section>
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
    <div className="grid gap-4 sm:grid-cols-3">
      <Metric icon={<Users size={18} />} label="Children" value={children.length} />
      <Metric icon={<CircleDollarSign size={18} />} label="Paid fees" value={paid.toLocaleString()} />
      <Metric icon={<CalendarDays size={18} />} label="Absences" value={absences} />
    </div>
    <section className="family-dashboard-card family-dashboard-card--orange rounded-2xl border border-amber-200 p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-[10px] font-bold uppercase tracking-wide text-amber-700">Latest meeting</p><h2 className="mt-1 font-display text-lg font-bold text-slate-800">{latestMeeting?.title || 'No meeting yet'}</h2></div>
        <button type="button" onClick={() => onNavigate('notices')} className="text-xs font-bold text-amber-800">Open communications</button>
      </div>
      {latestMeeting && <p className="mt-3 text-sm text-slate-600">{latestMeeting.presentAt ? 'You attended this meeting.' : latestMeeting.viewedAt ? 'You viewed this meeting invitation but have not marked attendance.' : 'You have not viewed this meeting invitation yet.'}</p>}
    </section>

    <section className="family-dashboard-card family-dashboard-card--blue overflow-hidden rounded-3xl border border-cyan-100 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-[#effbfc] to-white p-5 sm:p-6">
        <div className="flex items-center gap-3"><div className="grid h-11 w-11 place-items-center rounded-xl bg-cyan-100 text-cyan-800"><Bus size={21} /></div><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-700">School transport</p><h2 className="mt-1 font-display text-lg font-bold text-slate-800">Today&apos;s journey</h2></div></div>
        <div className="flex items-center gap-3"><span className="rounded-full bg-amber-100 px-3 py-1.5 text-[10px] font-bold text-amber-900">{onRoadCount} on road</span><button type="button" onClick={() => onNavigate('transport')} className="rounded-xl bg-[#147c8f] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#106c7d]">Morning add &amp; tracking</button></div>
      </div>
      {transportError && <p role="alert" className="px-5 pt-4 text-xs text-rose-700">{transportError}</p>}
      <div className="divide-y divide-slate-100">
        {transportChildren.map((child) => <article key={child.id} className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center sm:px-6">
          <div><p className="font-bold text-slate-800">{child.fullName}</p><p className="mt-1 text-[11px] text-slate-500">{child.className} · {child.busNumber ? `${child.busNumber}${child.driverName ? ` · Driver ${child.driverName}` : ''}` : 'No bus selected today'}</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <TransportStatus status={child.tripStatus === 'on_road' || child.tripStatus === 'gethome' ? child.tripStatus : child.morningStatus} />
            {child.tripStatus === 'on_road' && child.latitude != null && child.longitude != null && <a className="inline-flex items-center gap-1 rounded-lg border border-cyan-200 px-3 py-2 text-[10px] font-bold text-cyan-800" href={`https://www.openstreetmap.org/?mlat=${child.latitude}&mlon=${child.longitude}#map=16/${child.latitude}/${child.longitude}`} target="_blank" rel="noreferrer"><MapPin size={13} />View bus</a>}
            {child.tripStatus === 'on_road' && <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800"><Navigation size={13} /> On road</span>}
            {child.tripStatus === 'gethome' && <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800"><ShieldCheck size={13} /> Safely home</span>}
          </div>
        </article>)}
        {!transportChildren.length && <p className="p-5 text-sm text-slate-500">Transport information will appear here when your children are linked to this school.</p>}
      </div>
    </section>

    <section className="family-dashboard-card family-dashboard-card--purple rounded-2xl border border-slate-200 p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-display text-lg font-bold">Linked students</h2><button type="button" onClick={() => onNavigate('notices')} className="text-xs font-bold text-cyan-700">School notifications</button></div>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {children.map((child, index) => <article key={child.id} className={`family-dashboard-child-card family-dashboard-child-card--${['blue', 'orange', 'purple'][index % 3]} rounded-xl border p-4`}>
          <p className="font-bold text-slate-800">{child.fullName}</p>
          <p className="mt-1 text-xs text-slate-500">{child.admissionNumber} · {child.className}</p>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs"><span className="rounded-lg bg-emerald-50 p-2 text-emerald-700">Paid: {child.feesPaid || 0}</span><span className="rounded-lg bg-amber-50 p-2 text-amber-700">Absences: {child.absences || 0}</span></div>
        </article>)}
        {!children.length && <p className="text-sm text-slate-500">No linked student was found.</p>}
      </div>
    </section>
  </div>;
}

function Metric({ icon, label, value }) {
  const tone = label === 'Paid fees' ? 'orange' : label === 'Absences' ? 'purple' : 'blue';
  return <div className={`family-dashboard-card family-dashboard-card--${tone} family-dashboard-metric rounded-2xl border p-5 shadow-sm`}><div className="flex items-center gap-2 text-cyan-700"><span className="family-dashboard-metric-icon">{icon}</span><span className="text-xs font-bold uppercase tracking-wide text-slate-500">{label}</span></div><p className="mt-3 text-2xl font-black text-slate-800">{value}</p></div>;
}

function TransportStatus({ status }) {
  const values = {
    on_bus: ['On bus today', 'bg-emerald-50 text-emerald-800'],
    not_using: ['Not using', 'bg-slate-100 text-slate-600'],
    not_reported: ['Not reported', 'bg-slate-100 text-slate-600'],
    waiting: ['Waiting', 'bg-slate-100 text-slate-600'],
    on_road: ['On road', 'bg-amber-100 text-amber-900'],
    gethome: ['Get home', 'bg-emerald-100 text-emerald-900'],
  };
  const [label, color] = values[status] || values.not_reported;
  return <span className={`rounded-full px-3 py-1.5 text-[10px] font-bold ${color}`}>{label}</span>;
}
