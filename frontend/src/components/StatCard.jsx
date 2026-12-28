import { CalendarDays, CircleDollarSign, GraduationCap, ShieldCheck, UserCheck, Users } from 'lucide-react';
import OverviewMetricCard from './OverviewMetricCard';

const icons = { students: Users, teachers: GraduationCap, fees: CircleDollarSign, admissions: UserCheck, attendance: CalendarDays, permissions: ShieldCheck };

export default function StatCard({ kind, title, value, note, tone = 'blue', detail, className = '' }) {
  const Icon = icons[kind] || Users;
  return <OverviewMetricCard label={title} value={value} detail={`${note || ''}${detail ? ` ${detail}` : ''}`} icon={Icon} tone={tone} className={className} />;
}
