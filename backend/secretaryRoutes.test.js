const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { authorize } = require('./accessControl');
const { createSecretaryRouter } = require('./secretaryRoutes');

function createRouter(pool, t) {
  const privateUploadDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'fkams-secretary-test-'));
  t.after(() => fs.rmSync(privateUploadDirectory, { recursive: true, force: true }));
  return createSecretaryRouter({
    pool,
    requireAuth: (_req, _res, next) => next(),
    authorize,
    getEffectiveSchoolId: (user) => Number(user.schoolId),
    privateUploadDirectory,
  });
}

function getHandler(router, routePath, method = 'patch') {
  const route = router.stack.find((layer) => layer.route?.path === routePath)?.route;
  assert.ok(route, `Expected route ${routePath} to exist`);
  return route.stack.find((layer) => layer.method === method).handle;
}

function createResponse() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('meeting action creation validates the title and school-scopes the meeting lookup', async (t) => {
  const calls = [];
  const router = createRouter({
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes('SELECT id FROM secretary_meetings')) return [[{ id: 21 }], {}];
      if (sql.includes('INSERT INTO secretary_meeting_actions')) return [{ insertId: 52 }, []];
      return [{ affectedRows: 1 }, []];
    },
  }, t);
  const handler = getHandler(router, '/meetings/:id/actions', 'post');
  const response = createResponse();

  await handler({
    params: { id: '21' },
    user: { sub: 8, role: 'secretary', schoolId: 5 },
    body: { actionTitle: 'Send meeting notes', responsiblePerson: 'Aline', dueDate: '2026-12-31' },
  }, response);

  assert.equal(response.statusCode, 201);
  assert.equal(response.body.id, 52);
  assert.deepEqual(calls[0].params, [21, 5]);
  assert.match(calls[1].sql, /INSERT INTO secretary_meeting_actions/);
  assert.deepEqual(calls[1].params.slice(0, 5), [21, 5, 'Send meeting notes', 'Aline', '2026-12-31']);

  const invalidResponse = createResponse();
  await handler({
    params: { id: '21' },
    user: { sub: 8, role: 'secretary', schoolId: 5 },
    body: { actionTitle: '   ' },
  }, invalidResponse);
  assert.equal(invalidResponse.statusCode, 400);
});

test('student support updates reject records created by another Secretary', async (t) => {
  const calls = [];
  const router = createRouter({
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes('FROM students')) return [[{ id: 4 }], {}];
      if (sql.includes('FROM secretary_student_support')) return [[{ id: 9, createdBy: 44 }], {}];
      return [{ affectedRows: 1 }, []];
    },
  }, t);
  const response = createResponse();

  await getHandler(router, '/student-support/:id')({
    params: { id: '9' },
    user: { sub: 17, role: 'secretary', schoolId: 5 },
    body: {
      studentId: '4',
      documentTitle: 'Birth certificate',
      correctionStatus: 'In Progress',
    },
  }, response);

  assert.equal(response.statusCode, 403);
  assert.match(response.body.error, /created/i);
  assert.equal(calls.some(({ sql }) => sql.startsWith('UPDATE secretary_student_support')), false);
});

test('Headteacher can update a student support record and the update is school-scoped', async (t) => {
  const calls = [];
  const router = createRouter({
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes('FROM secretary_student_support')) return [[{ id: 9, createdBy: 44 }], {}];
      return [{ affectedRows: 1 }, []];
    },
  }, t);
  const response = createResponse();

  await getHandler(router, '/student-support/:id')({
    params: { id: '9' },
    user: { sub: 3, role: 'school_admin', schoolId: 5 },
    body: {
      studentId: '',
      documentTitle: 'Updated file checklist',
      missingItems: 'Parent ID',
      permittedContactFields: 'Phone',
      correctionStatus: 'Routed',
      routedTo: '44',
      correctionNotes: 'Sent to admissions',
    },
  }, response);

  assert.equal(response.statusCode, 200);
  const update = calls.find(({ sql }) => sql.startsWith('UPDATE secretary_student_support'));
  assert.ok(update);
  assert.equal(update.params.at(-1), 5);
  assert.equal(update.params.at(-2), 9);
});

test('staff support archive is limited to the creator or Headteacher', async (t) => {
  const calls = [];
  const router = createRouter({
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes('FROM secretary_staff_support')) return [[{ id: 13, createdBy: 44 }], {}];
      return [{ affectedRows: 1 }, []];
    },
  }, t);
  const handler = getHandler(router, '/staff-support/:id/archive');
  const secretaryResponse = createResponse();

  await handler({
    params: { id: '13' },
    user: { sub: 17, role: 'secretary', schoolId: 5 },
    body: { archive: true },
  }, secretaryResponse);

  assert.equal(secretaryResponse.statusCode, 403);
  assert.equal(calls.some(({ sql }) => sql.startsWith('UPDATE secretary_staff_support')), false);

  const headteacherResponse = createResponse();
  await handler({
    params: { id: '13' },
    user: { sub: 3, role: 'school_admin', schoolId: 5 },
    body: { archive: true },
  }, headteacherResponse);

  assert.equal(headteacherResponse.statusCode, 200);
  const update = calls.find(({ sql }) => sql.startsWith('UPDATE secretary_staff_support'));
  assert.ok(update);
  assert.equal(update.params[0], 'Archived');
  assert.equal(update.params.at(-1), 5);
});
