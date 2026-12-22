const roleDisplayNames = {
  admin: 'Headteacher',
  school_admin: 'Headteacher',
  school_director: 'School Director',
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
};

export default function roleDisplayName(role) {
  const value = String(role || '');
  return roleDisplayNames[value] || value.replaceAll('_', ' ');
}
