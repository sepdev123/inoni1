const roleDisplayNames = {
  admin: 'Headteacher',
  school_admin: 'Headteacher',
  school_director: 'School Director',
  director_of_discipline: 'Director of Discipline',
  super_admin: 'Super Admin',
  dos: 'DOS',
  teacher: 'Teacher',
  doctor: 'Doctor / health worker',
  doc: 'Doctor / health worker',
  parent: 'Parent',
  student: 'Student',
  accountant: 'Accountant',
  librarian: 'Librarian',
  security_guard: 'Security Guard',
  secretary: 'Secretary',
};

export default function roleDisplayName(role, t) {
  const value = String(role || '');
  if (value === 'director_of_discipline' && t?.directorOfDiscipline) return t.directorOfDiscipline;
  return roleDisplayNames[value] || value.replaceAll('_', ' ');
}
