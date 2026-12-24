export const attendanceSeries = [
  { key: 'present', label: 'Present', color: '#1682e8' },
  { key: 'absent', label: 'Absent', color: '#f04452' },
  { key: 'late', label: 'Late', color: '#f4b323' },
  { key: 'excused', label: 'Excused', color: '#18b875' },
];

export const disciplineSeries = [
  { key: 'positive', label: 'Positive', color: '#18b875' },
  { key: 'warning', label: 'Warning', color: '#f4b323' },
  { key: 'serious', label: 'Serious', color: '#f04452' },
];

export function getStudentAttendanceCharts(attendance) {
  const records = Array.isArray(attendance?.records) ? attendance.records : [];
  const today = startOfToday();
  const weekStart = addDays(today, -6);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const byDate = new Map();
  records.forEach((row) => {
    const status = normalizeAttendance(row.status);
    if (!status) return;
    const key = dateKey(row.date);
    const counts = byDate.get(key) || emptyCounts(attendanceSeries);
    counts[status] += 1;
    byDate.set(key, counts);
  });
  const daily = [{ label: 'Today', values: byDate.get(dateKey(today)) || emptyCounts(attendanceSeries) }];
  const weekly = eachDate(weekStart, today).map((date) => ({ label: dateLabel(date), values: byDate.get(dateKey(date)) || emptyCounts(attendanceSeries) }));
  const monthly = aggregateByWeek(byDate, monthStart, today, attendanceSeries);
  const maxOf = (items) => Math.max(1, ...items.flatMap((row) => Object.values(row.values)));
  return { daily, dailyMax: maxOf(daily), weekly, weeklyMax: maxOf(weekly), monthly, monthlyMax: maxOf(monthly) };
}

export function getDisciplineCharts(discipline) {
  const records = Array.isArray(discipline?.dailyCounts) ? discipline.dailyCounts : [];
  const today = startOfToday();
  const weekStart = addDays(today, -6);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const counts = new Map();
  records.forEach((record) => {
    counts.set(dateKey(record.date), {
      positive: Number(record.positive || 0),
      warning: Number(record.warning || 0),
      serious: Number(record.serious || 0),
    });
  });
  const daily = [{ label: 'Today', values: counts.get(dateKey(today)) || emptyCounts(disciplineSeries) }];
  const weekly = eachDate(weekStart, today).map((date) => ({ label: dateLabel(date), values: counts.get(dateKey(date)) || emptyCounts(disciplineSeries) }));
  const monthly = aggregateByWeek(counts, monthStart, today, disciplineSeries);
  const maxOf = (items) => Math.max(1, ...items.flatMap((row) => Object.values(row.values)));
  return { daily, dailyMax: maxOf(daily), weekly, weeklyMax: maxOf(weekly), monthly, monthlyMax: maxOf(monthly) };
}

function aggregateByWeek(records, start, end, series) {
  const weeks = new Map();
  records.forEach((values, dateValue) => {
    const date = parseDate(dateValue);
    if (!date || date < start || date > end) return;
    const week = Math.floor((date.getUTCDate() - 1) / 7) + 1;
    const totals = weeks.get(week) || emptyCounts(series);
    series.forEach(({ key }) => { totals[key] += Number(values[key] || 0); });
    weeks.set(week, totals);
  });
  return Array.from({ length: Math.ceil(end.getUTCDate() / 7) }, (_, index) => {
    const week = index + 1;
    return { label: `Week ${week}`, values: weeks.get(week) || emptyCounts(series) };
  });
}

function emptyCounts(series) {
  return Object.fromEntries(series.map(({ key }) => [key, 0]));
}

function normalizeAttendance(status) {
  if (status === 'present' || status === 'on_time') return 'present';
  if (status === 'excused' || status === 'leave' || status === 'before_time') return 'excused';
  if (status === 'late') return 'late';
  if (status === 'absent' || status === 'inactive' || status === 'outside_location') return 'absent';
  return null;
}

function eachDate(start, end) {
  const result = [];
  for (let date = new Date(start); date <= end; date = addDays(date, 1)) result.push(date);
  return result;
}

function startOfToday() {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

function addDays(date, offset) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + offset);
  return result;
}

function dateKey(value) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '').slice(0, 10);
}

function parseDate(value) {
  if (!value) return null;
  const result = new Date(`${dateKey(value)}T00:00:00Z`);
  return Number.isNaN(result.getTime()) ? null : result;
}

function dateLabel(date) {
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}
