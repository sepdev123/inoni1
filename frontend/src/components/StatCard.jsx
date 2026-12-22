import { CalendarDays, CircleDollarSign, GraduationCap, ShieldCheck, UserCheck, Users } from 'lucide-react';
import OverviewMetricCard from './OverviewMetricCard';

const icons = { students: Users, teachers: GraduationCap, fees: CircleDollarSign, admissions: UserCheck, attendance: CalendarDays, permissions: ShieldCheck };
const tones = { blue: 'bg-cyan-50 text-cyan-700', mint: 'bg-emerald-50 text-emerald-700', amber: 'bg-amber-50 text-amber-700', violet: 'bg-violet-50 text-violet-700' };

export default function StatCard({ kind, title, value, note, tone = 'blue', detail, className = '' }) {
  const Icon = icons[kind] || Users;
  return <OverviewMetricCard label={title} value={value} detail={`${note || ''}${detail ? ` ${detail}` : ''}`} icon={Icon} tone={tone} />;
}
