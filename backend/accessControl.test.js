const test = require('node:test');
const assert = require('node:assert/strict');
const {
  authorize,
  canAssignUserRole,
  canAccessUser,
  canCreateUserRole,
  canChangeUserRole,
  getEffectiveSchoolId,
  getManagedUserScope,
  isPlatformAdminRole,
  normalizeRole,
} = require('./accessControl');

function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('only super admins receive platform-wide scope', () => {
  assert.equal(isPlatformAdminRole('super_admin'), true);
  assert.equal(isPlatformAdminRole('school_admin'), false);
  assert.equal(isPlatformAdminRole('school_director'), false);
  assert.equal(isPlatformAdminRole('director_of_discipline'), false);
  assert.equal(getEffectiveSchoolId({ role: 'school_admin', schoolId: '12' }), 12);
  assert.equal(getEffectiveSchoolId({ role: 'school_director', school_id: 15 }), 15);
  assert.equal(getEffectiveSchoolId({ role: 'super_admin', schoolId: 12 }), null);
  assert.deepEqual(getManagedUserScope({ role: 'school_admin', schoolId: 12 }), {
    clause: " AND school_id = ? AND role <> 'super_admin'",
    values: [12],
  });
  assert.deepEqual(getManagedUserScope({ role: 'director_of_discipline', schoolId: '18' }), {
    clause: " AND school_id = ? AND role <> 'super_admin'",
    values: [18],
  });
  assert.deepEqual(getManagedUserScope({ role: 'super_admin' }), { clause: '', values: [] });
  assert.equal(getManagedUserScope({ role: 'school_admin' }), null);
});

test('super-admin-only routes reject school admins and directors', () => {
  const middleware = authorize('super_admin');
  for (const role of ['school_admin', 'school_director']) {
    const result = response();
    let passed = false;
    middleware({ user: { role } }, result, () => { passed = true; });
    assert.equal(passed, false);
    assert.equal(result.statusCode, 403);
  }
  let passed = false;
  middleware({ user: { role: 'super_admin' } }, response(), () => { passed = true; });
  assert.equal(passed, true);
});

test('school directors have school-admin route access without platform-wide scope', () => {
  const middleware = authorize('school_admin');
  let passed = false;
  middleware({ user: { role: 'school_director' } }, response(), () => { passed = true; });
  assert.equal(passed, true);
  assert.equal(getManagedUserScope({ role: 'school_director', schoolId: 12 }).values[0], 12);
});

test('legacy admin accounts and tokens use the school_admin role', () => {
  assert.equal(normalizeRole('admin'), 'school_admin');
  const middleware = authorize('school_admin');
  let passed = false;
  middleware({ user: { role: 'admin' } }, response(), () => { passed = true; });
  assert.equal(passed, true);
});

test('school admins cannot change a school director role', () => {
  assert.equal(canAccessUser({ role: 'school_admin' }, { role: 'school_director' }), false);
  assert.equal(canAccessUser({ role: 'admin' }, { role: 'school_director' }), false);
  assert.equal(canAccessUser({ role: 'school_director' }, { role: 'school_admin' }), true);
  assert.equal(canAccessUser({ role: 'school_admin' }, { role: 'teacher' }), true);
  assert.equal(canChangeUserRole({ role: 'school_admin' }, { role: 'school_director' }), false);
  assert.equal(canChangeUserRole({ role: 'admin' }, { role: 'school_director' }), false);
  assert.equal(canChangeUserRole({ role: 'school_admin' }, { role: 'teacher' }), true);
  assert.equal(canChangeUserRole({ role: 'super_admin' }, { role: 'school_director' }), true);
});

test('school directors and headteachers can create the same school roles, while DOS cannot create headteachers', () => {
  const schoolRoles = ['school_admin', 'dos', 'teacher', 'doctor', 'student', 'parent', 'accountant', 'librarian', 'security_guard', 'director_of_discipline', 'school_director', 'super_admin'];
  for (const role of schoolRoles) {
    assert.equal(
      canCreateUserRole({ role: 'school_director' }, role),
      canCreateUserRole({ role: 'school_admin' }, role),
      `School Director and Headteacher creation permissions should match for ${role}`,
    );
  }
  assert.equal(canCreateUserRole({ role: 'school_director' }, 'school_admin'), true);
  assert.equal(canCreateUserRole({ role: 'school_admin' }, 'school_admin'), true);
  assert.equal(canCreateUserRole({ role: 'super_admin' }, 'school_admin'), true);
  assert.equal(canCreateUserRole({ role: 'dos' }, 'school_admin'), false);
  assert.equal(canCreateUserRole({ role: 'school_director' }, 'school_director'), false);
  assert.equal(canCreateUserRole({ role: 'school_director' }, 'super_admin'), false);
  assert.equal(canCreateUserRole({ role: 'dos' }, 'teacher'), true);
  assert.equal(canCreateUserRole({ role: 'school_admin' }, 'director_of_discipline'), true);
  assert.equal(canCreateUserRole({ role: 'director_of_discipline' }, 'teacher'), false);
});

test('secretary is available to school role creation and is not a platform admin', () => {
  assert.equal(isPlatformAdminRole('secretary'), false);
  assert.equal(canCreateUserRole({ role: 'school_admin' }, 'secretary'), true);
  assert.equal(canCreateUserRole({ role: 'dos' }, 'secretary'), true);
  assert.equal(canCreateUserRole({ role: 'director_of_discipline' }, 'secretary'), false);
});

test('director of discipline does not inherit school-admin authorization', () => {
  const adminOnly = authorize('school_admin');
  const disciplineManager = authorize('director_of_discipline');
  let passed = false;
  adminOnly({ user: { role: 'director_of_discipline' } }, response(), () => { passed = true; });
  assert.equal(passed, false);
  passed = false;
  disciplineManager({ user: { role: 'director_of_discipline' } }, response(), () => { passed = true; });
  assert.equal(passed, true);
});

test('only school directors or super admins can assign the headteacher role', () => {
  assert.equal(canAssignUserRole({ role: 'school_director' }, 'school_admin'), true);
  assert.equal(canAssignUserRole({ role: 'super_admin' }, 'school_admin'), true);
  assert.equal(canAssignUserRole({ role: 'school_admin' }, 'school_admin'), false);
  assert.equal(canAssignUserRole({ role: 'dos' }, 'school_admin'), false);
  assert.equal(canAssignUserRole({ role: 'school_admin' }, 'teacher'), true);
});
