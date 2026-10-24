const assert = require('node:assert/strict');
const test = require('node:test');
const { createSchoolSupplyFinanceRouter } = require('./uniformFinanceRoutes');

function getSettingsHandler(pool) {
  const router = createSchoolSupplyFinanceRouter({
    pool,
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    tablePrefix: 'uniform',
    label: 'uniform',
  });
  const route = router.stack.find((layer) => layer.route?.path === '/settings').route;
  return route.stack.at(-1).handle;
}

function getFinanceHandler(pool, tablePrefix = 'uniform', label = 'uniform') {
  const router = createSchoolSupplyFinanceRouter({
    pool,
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    tablePrefix,
    label,
  });
  const route = router.stack.find((layer) => layer.route?.path === '/').route;
  return route.stack.at(-1).handle;
}

function createResponse() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('parent finance response includes only uniform settings for linked students', async () => {
  const queries = [];
  const setting = {
    id: 3, className: 'Primary 1', studentId: null, studentName: null,
    academicYear: '2026/2027', amount: '15000', scope: 'class',
  };
  const handler = getFinanceHandler({
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes('FROM students student') && sql.includes('ORDER BY student.class_name')) {
        return [[{ id: 17, fullName: 'Student One', className: 'Primary 1' }]];
      }
      if (sql.includes('WITH fee_settings AS')) return [[setting]];
      return [[]];
    },
  });
  const response = createResponse();

  await handler({
    user: { role: 'parent', sub: 22, schoolId: 4 },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.settings, [setting]);
  const settingsQuery = queries.find(({ sql }) => sql.includes('WITH fee_settings AS'));
  assert.match(settingsQuery.sql, /setting\.school_id = \?/);
  assert.match(settingsQuery.sql, /parent_students ps/);
  assert.deepEqual(settingsQuery.params, [4, 22, 4, 4, 22]);
});

test('manager finance refresh returns the saved class fee setting', async () => {
  const setting = {
    id: 33, className: 'Primary 1', studentId: null, studentName: null,
    academicYear: '2026/2027', amount: '15000', scope: 'class',
  };
  const handler = getFinanceHandler({
    async query(sql) {
      if (sql.includes('ORDER BY student.class_name')) {
        return [[{ id: 17, fullName: 'Student One', className: 'Primary 1' }]];
      }
      if (sql.includes('FROM uniform_finance_class_settings')) return [[setting]];
      return [[]];
    },
  });
  const response = createResponse();

  await handler({
    user: { role: 'school_admin', sub: 9, schoolId: 4 },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.settings, [setting]);
});

test('manager material finance refresh reads saved material settings', async () => {
  const setting = {
    id: 34, className: 'Primary 2', studentId: null, studentName: null,
    academicYear: '2026/2027', amount: '12000', scope: 'class',
  };
  const handler = getFinanceHandler({
    async query(sql) {
      if (sql.includes('ORDER BY student.class_name')) {
        return [[{ id: 18, fullName: 'Student Two', className: 'Primary 2' }]];
      }
      if (sql.includes('FROM material_finance_class_settings')) return [[setting]];
      return [[]];
    },
  }, 'material', 'school material');
  const response = createResponse();

  await handler({
    user: { role: 'school_admin', sub: 9, schoolId: 4 },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.settings, [setting]);
});

test('class uniform fee settings accept active students with no assigned class', async () => {
  const queries = [];
  const handler = getSettingsHandler({
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes('SELECT id FROM students')) return [[{ id: 17 }]];
      if (sql.includes('SELECT id FROM uniform_finance_class_settings')) return [[{ id: 33 }]];
      return [{ rowCount: 1 }];
    },
  });
  const response = createResponse();

  await handler({
    user: { role: 'school_admin', sub: 9, schoolId: 4 },
    body: { scope: 'class', className: 'Unassigned', academicYear: '2026/2027', amount: 15000 },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.message, 'uniform fee setting saved.');
  assert.deepEqual(response.body.setting, {
    id: 33, scope: 'class', className: 'Unassigned', studentId: null,
    academicYear: '2026/2027', amount: 15000,
  });
  assert.match(queries[0].sql, /COALESCE\(NULLIF\(class_name, ''\), 'Unassigned'\) = \?/);
  assert.deepEqual(queries[0].params, [4, 'Unassigned']);
  assert.match(queries[1].sql, /INSERT INTO uniform_finance_class_settings/);
  assert.deepEqual(queries[2].params, [4, 'Unassigned', '2026/2027']);
});

test('student uniform fee settings accept a student with no assigned class', async () => {
  const queries = [];
  const handler = getSettingsHandler({
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes('SELECT id FROM students')) return [[{ id: 17 }]];
      if (sql.includes('SELECT id FROM uniform_finance_student_settings')) return [[{ id: 34 }]];
      return [{ rowCount: 1 }];
    },
  });
  const response = createResponse();

  await handler({
    user: { role: 'school_admin', sub: 9, schoolId: 4 },
    body: { scope: 'student', className: 'Unassigned', studentId: 17, academicYear: '2026/2027', amount: 15000 },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.setting, {
    id: 34, scope: 'student', className: 'Unassigned', studentId: 17,
    academicYear: '2026/2027', amount: 15000,
  });
  assert.deepEqual(queries[0].params, [17, 4, 'Unassigned']);
  assert.match(queries[0].sql, /COALESCE\(NULLIF\(class_name, ''\), 'Unassigned'\) = \?/);
  assert.match(queries[1].sql, /INSERT INTO uniform_finance_student_settings/);
  assert.deepEqual(queries[2].params, [4, 17, '2026/2027']);
});

test('fee setting returns an error when the saved row cannot be verified', async () => {
  const handler = getSettingsHandler({
    async query(sql) {
      if (sql.includes('SELECT id FROM students')) return [[{ id: 17 }]];
      if (sql.includes('SELECT id FROM uniform_finance_class_settings')) return [[]];
      return [{ rowCount: 1 }];
    },
  });
  const response = createResponse();

  await handler({
    user: { role: 'school_admin', sub: 9, schoolId: 4 },
    body: { scope: 'class', className: 'Unassigned', academicYear: '2026/2027', amount: 15000 },
  }, response);

  assert.equal(response.statusCode, 500);
  assert.match(response.body.error, /written but could not be verified/);
});
