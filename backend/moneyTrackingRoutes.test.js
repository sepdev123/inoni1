const assert = require('node:assert/strict');
const test = require('node:test');
const {
  CATEGORIES,
  buildAtRiskCsv,
  createMoneyTrackingRouter,
  financeDistribution,
  searchAndSortAtRiskStudents,
  thresholdResult,
} = require('./moneyTrackingRoutes');

test('money tracking compares absolute and percentage thresholds to total charges paid', () => {
  assert.equal(thresholdResult(49_999, 100_000, { thresholdType: 'amount', thresholdValue: 50_000 }), true);
  assert.equal(thresholdResult(50_000, 100_000, { thresholdType: 'amount', thresholdValue: 50_000 }), false);
  assert.equal(thresholdResult(49_999, 100_000, { thresholdType: 'percentage', thresholdValue: 50 }), true);
  assert.equal(thresholdResult(50_000, 100_000, { thresholdType: 'percentage', thresholdValue: 50 }), false);
  assert.equal(thresholdResult(30_000, 30_000, { thresholdType: 'amount', thresholdValue: 50_000 }), false);
  assert.equal(thresholdResult(0, 0, { thresholdType: 'percentage', thresholdValue: 50 }), null);
  assert.equal(thresholdResult(1, 100, null), null);
});

test('finance distribution separates predict, paid and outstanding without exceeding expected total', () => {
  assert.deepEqual(financeDistribution(100_000, 30_000, 20_000), {
    expected: 100_000,
    paid: 30_000,
    overdue: 20_000,
    predict: 50_000,
    credit: 0,
  });
  assert.deepEqual(financeDistribution(100_000, 120_000, 30_000), {
    expected: 100_000,
    paid: 120_000,
    overdue: 0,
    predict: 0,
    credit: 20_000,
  });
  assert.equal(financeDistribution(100_000, 100_000, 0).credit, 0);
  assert.equal(financeDistribution(100_000, 99_999, 0).credit, 0);
  assert.deepEqual(financeDistribution(-5, -1, 20), {
    expected: 0,
    paid: 0,
    overdue: 0,
    predict: 0,
    credit: 0,
  });
  assert.deepEqual(financeDistribution(100.1, 20.05, 10.03), {
    expected: 100.1,
    paid: 20.05,
    overdue: 10.03,
    predict: 70.02,
    credit: 0,
  });
});

test('finance summary aggregates all tracked categories and returns a school-scoped distribution', async () => {
  const balancesByCategory = {
    'school-fees': [
      { studentId: 17, expected: 100_000, paid: 120_000 },
      { studentId: 18, expected: 100_000, paid: 0 },
    ],
    'school-feeding': [{ studentId: 17, expected: 50_000, paid: 60_000 }],
    transport: [{ studentId: 17, expected: 30_000, paid: 40_000 }],
    'school-material': [{ studentId: 17, expected: 20_000, paid: 25_000 }],
    'school-uniform': [{ studentId: 17, expected: 10_000, paid: 15_000 }],
  };
  const overdueByCategory = {
    invoices: [{ studentId: 18, amount: 20_000 }],
    feeding_finance_invoices: [{ studentId: 17, amount: 12_000 }],
    transport_finance_invoices: [{ studentId: 17, amount: 0 }],
    material_finance_invoices: [{ studentId: 17, amount: 5_000 }],
    uniform_finance_invoices: [{ studentId: 17, amount: 1_000 }],
  };
  const pool = {
    query: async (sql, params = []) => {
      if (sql.includes('FROM academic_years WHERE is_current')) {
        return [[{ id: 2, name: '2025/2026', start_date: '2025-09-01', end_date: '2026-07-15' }]];
      }
      if (sql.includes('SELECT student.id AS "studentId"')) {
        assert.ok(params.includes(4), 'student balance query is scoped to the school');
        const category = Object.keys(CATEGORIES).find((key) => sql.includes(`FROM ${CATEGORIES[key].invoices}`));
        assert.ok(category, 'student balance query uses a known finance category');
        if (category === 'school-fees') {
          assert.match(sql, /LEFT JOIN LATERAL/);
          assert.match(sql, /FROM school_fee_class_settings setting/);
          assert.match(sql, /REPLACE\(setting\.academic_year, '\/', '-'\)/);
          assert.match(sql, /COALESCE\(class_setting\.amount, invoice_total\.total, 0\)/);
          assert.equal(params.length, 16);
        }
        return [balancesByCategory[category]];
      }
      const invoiceTable = Object.keys(overdueByCategory).find((table) => sql.includes(`FROM ${table}`));
      assert.ok(invoiceTable, 'overdue query uses a known invoice table');
      assert.deepEqual(params, invoiceTable === 'invoices'
        ? [4, 4, '2025-09-01', '2026-07-15', 4, '2025-09-01', '2026-07-15']
        : [4, 4, '2025-09-01', '2026-07-15', 4, 4, '2025-09-01', '2026-07-15']);
      assert.match(sql, /overdue\.student_id AS "studentId"/);
      return [overdueByCategory[invoiceTable]];
    },
  };
  const router = createMoneyTrackingRouter({
    pool,
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    runWithSchoolContext: (context, callback) => {
      assert.equal(context.schoolId, 4);
      return callback();
    },
  });
  const route = router.stack.find((layer) => layer.route?.path === '/finance-summary').route;
  const handler = route.stack.at(-1).handle;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await handler({ user: { schoolId: 4, sub: 2 } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(
    response.body.summary.predict,
    response.body.summary.categories.reduce((total, category) => total + category.predict, 0),
  );
  assert.deepEqual(response.body.summary, {
    expected: 310_000,
    paid: 260_000,
    overdue: 20_000,
    predict: 60_000,
    credit: 50_000,
    academicYear: '2025/2026',
    categories: [
      { category: 'school-fees', label: 'School Fees', expected: 200_000, paid: 120_000, overdue: 20_000, predict: 60_000, credit: 20_000 },
      { category: 'school-feeding', label: 'School Feeding', expected: 50_000, paid: 60_000, overdue: 0, predict: 0, credit: 10_000 },
      { category: 'transport', label: 'Transport', expected: 30_000, paid: 40_000, overdue: 0, predict: 0, credit: 10_000 },
      { category: 'school-material', label: 'School Material', expected: 20_000, paid: 25_000, overdue: 0, predict: 0, credit: 5_000 },
      { category: 'school-uniform', label: 'School Uniform', expected: 10_000, paid: 15_000, overdue: 0, predict: 0, credit: 5_000 },
    ],
  });
  assert.equal(response.body.summary.credit, response.body.summary.categories.reduce((sum, category) => sum + category.credit, 0));
});

test('parent finance summary only aggregates linked students across tracked categories', async () => {
  const balancesByCategory = {
    'school-fees': { expected: 100_000, paid: 30_000 },
    'school-feeding': { expected: 50_000, paid: 10_000 },
    transport: { expected: 30_000, paid: 10_000 },
    'school-material': { expected: 20_000, paid: 0 },
    'school-uniform': { expected: 10_000, paid: 2_000 },
  };
  const overdueByCategory = {
    invoices: 20_000,
    feeding_finance_invoices: 12_000,
    transport_finance_invoices: 0,
    material_finance_invoices: 5_000,
    uniform_finance_invoices: 1_000,
  };
  const pool = {
    query: async (sql, params = []) => {
      if (sql.includes('FROM academic_years WHERE is_current')) {
        return [[{ id: 2, name: '2025/2026', start_date: '2025-09-01', end_date: '2026-07-15' }]];
      }
      if (sql.includes('FROM parent_students link')) {
        assert.deepEqual(params, [9, 4]);
        return [[{ id: 17 }]];
      }
      if (sql.includes('SELECT student.id AS "studentId"')) {
        assert.ok(params.includes(4), 'student balance query is scoped to the school');
        const category = Object.keys(CATEGORIES).find((key) => sql.includes(`FROM ${CATEGORIES[key].invoices}`));
        const balance = balancesByCategory[category];
        if (category === 'school-fees') {
          assert.match(sql, /LEFT JOIN LATERAL/);
          assert.match(sql, /FROM school_fee_class_settings setting/);
          assert.match(sql, /REPLACE\(setting\.academic_year, '\/', '-'\)/);
        }
        return [[
          { studentId: 17, expected: balance.expected, paid: balance.paid },
          { studentId: 99, expected: balance.expected * 10, paid: balance.paid * 10 },
        ]];
      }
      const invoiceTable = Object.keys(overdueByCategory).find((table) => sql.includes(`FROM ${table} invoice`));
      assert.ok(invoiceTable, 'overdue query uses a known invoice table');
      assert.match(sql, /student\.id = ANY\(\?::INTEGER\[\]\)/);
      assert.ok(params.some((value) => Array.isArray(value) && value.includes(17)));
      assert.ok(!params.some((value) => Array.isArray(value) && value.includes(99)));
      assert.ok(params.includes('2025-09-01'));
      assert.ok(params.includes('2026-07-15'));
      assert.match(sql, /overdue\.student_id AS "studentId"/);
      return [[{ studentId: 17, amount: overdueByCategory[invoiceTable] }]];
    },
  };
  const authorizedRoles = [];
  const router = createMoneyTrackingRouter({
    pool,
    requireAuth: (_req, _res, next) => next(),
    authorize: (...roles) => {
      authorizedRoles.push(roles);
      return (_req, _res, next) => next();
    },
    runWithSchoolContext: (context, callback) => {
      assert.equal(context.schoolId, 4);
      assert.equal(context.userId, 9);
      return callback();
    },
  });
  const route = router.stack.find((layer) => layer.route?.path === '/parent-finance-summary').route;
  assert.ok(authorizedRoles.some((roles) => roles.length === 1 && roles[0] === 'parent'));
  const handler = route.stack.at(-1).handle;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await handler({ user: { role: 'parent', schoolId: 4, sub: 9 } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(
    response.body.summary.predict,
    response.body.summary.categories.reduce((total, category) => total + category.predict, 0),
  );
  assert.deepEqual(response.body.summary, {
    expected: 210_000,
    paid: 52_000,
    overdue: 38_000,
    predict: 120_000,
    credit: 0,
    academicYear: '2025/2026',
    categories: [
      { category: 'school-fees', label: 'School Fees', expected: 100_000, paid: 30_000, overdue: 20_000, predict: 50_000, credit: 0 },
      { category: 'school-feeding', label: 'School Feeding', expected: 50_000, paid: 10_000, overdue: 12_000, predict: 28_000, credit: 0 },
      { category: 'transport', label: 'Transport', expected: 30_000, paid: 10_000, overdue: 0, predict: 20_000, credit: 0 },
      { category: 'school-material', label: 'School Material', expected: 20_000, paid: 0, overdue: 5_000, predict: 15_000, credit: 0 },
      { category: 'school-uniform', label: 'School Uniform', expected: 10_000, paid: 2_000, overdue: 1_000, predict: 7_000, credit: 0 },
    ],
  });
});

test('money tracking exposes the requested finance categories only', () => {
  assert.deepEqual(Object.keys(CATEGORIES), ['school-fees', 'school-feeding', 'transport', 'school-material', 'school-uniform']);
});

test('money tracking searches parent contacts and sorts highest remaining balance first', () => {
  const students = [
    { studentName: 'Aline', admissionNumber: 'A-1', categoryLabel: 'School Fees', remaining: 1200, parents: [{ fullName: 'Jean Doe', phone: '+250788000001' }] },
    { studentName: 'Mugisha', admissionNumber: 'M-2', categoryLabel: 'Transport', remaining: 8900, parents: [{ fullName: 'Grace Doe', phone: '+250788000002' }] },
    { studentName: 'Kamali', admissionNumber: 'K-3', categoryLabel: 'School Feeding', remaining: 4500, parents: [] },
  ];
  assert.deepEqual(searchAndSortAtRiskStudents(students).map((student) => student.studentName), ['Mugisha', 'Kamali', 'Aline']);
  assert.deepEqual(searchAndSortAtRiskStudents(students, '250788000001').map((student) => student.studentName), ['Aline']);
  assert.deepEqual(searchAndSortAtRiskStudents(students, 'm-2').map((student) => student.studentName), ['Mugisha']);
  assert.deepEqual(searchAndSortAtRiskStudents(students, 'school feeding').map((student) => student.studentName), ['Kamali']);
});

test('money tracking CSV includes parent contacts and protects spreadsheet formulas', () => {
  const csv = buildAtRiskCsv([{
    studentName: '=HYPERLINK("https://bad.example")',
    admissionNumber: 'A-1',
    className: 'P1',
    categoryLabel: 'School Fees',
    paid: 10_000,
    expected: 30_000,
    remaining: 20_000,
    paidPercentage: 33.333,
    thresholdType: 'percentage',
    thresholdValue: 50,
    parents: [{ fullName: 'Jane Doe', phone: '+250788000001' }],
  }]);
  assert.match(csv, /Student name/);
  assert.match(csv, /'=HYPERLINK\(""https:\/\/bad\.example""\)/);
  assert.match(csv, /Jane Doe/);
  assert.match(csv, /'\+250788000001/);
  assert.match(csv, /"20000"/);
  assert.match(csv, /50%/);
});

test('money tracking settings reject percentages above 100 before database access', async () => {
  const router = createMoneyTrackingRouter({
    pool: { query: async () => { throw new Error('invalid settings must not access the database'); } },
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    runWithSchoolContext: (_context, callback) => callback(),
    sendNotificationToUser: async () => ({ email: 'sent' }),
  });
  const route = router.stack.find((layer) => layer.route?.path === '/settings').route;
  const handler = route.stack.at(-1).handle;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await handler({
    user: { schoolId: 4, sub: 2 },
    body: {
      settings: Object.keys(CATEGORIES).map((category) => ({
        category,
        enabled: true,
        thresholdType: 'percentage',
        thresholdValue: 101,
      })),
    },
  }, response);
  assert.equal(response.statusCode, 400);
  assert.match(response.body.error, /percentages from 1 to 100/);
});

test('money tracking settings upsert returns a real column instead of assuming an id column', async () => {
  const queries = [];
  let committed = false;
  const connection = {
    async beginTransaction() { },
    async query(sql, params) {
      queries.push({ sql, params });
      return [{ affectedRows: 1 }, [{ school_id: 4 }]];
    },
    async commit() { committed = true; },
    async rollback() { throw new Error('valid settings must not roll back'); },
    release() { },
  };
  const router = createMoneyTrackingRouter({
    pool: {
      query: async () => { throw new Error('settings persistence must use its transaction'); },
      getConnection: async () => connection,
    },
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    runWithSchoolContext: (_context, callback) => callback(),
    sendNotificationToUser: async () => ({ email: 'sent' }),
  });
  const route = router.stack.find((layer) => layer.route?.path === '/settings').route;
  const handler = route.stack.at(-1).handle;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await handler({
    user: { schoolId: 4, sub: 2 },
    body: {
      settings: Object.keys(CATEGORIES).map((category) => ({
        category,
        enabled: true,
        thresholdType: 'percentage',
        thresholdValue: 50,
      })),
    },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(committed, true);
  assert.equal(queries.length, Object.keys(CATEGORIES).length);
  for (const { sql } of queries) {
    assert.match(sql, /RETURNING school_id/i);
    assert.doesNotMatch(sql, /RETURNING id\b/i);
  }
});

test('money tracking overview rejects invalid pages before reading the dashboard', async () => {
  const router = createMoneyTrackingRouter({
    pool: { query: async () => { throw new Error('invalid pages must not access the database'); } },
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    runWithSchoolContext: () => { throw new Error('invalid pages must not enter the school context'); },
    sendNotificationToUser: async () => ({ email: 'sent' }),
  });
  const route = router.stack.find((layer) => layer.route?.path === '/overview').route;
  const handler = route.stack.at(-1).handle;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await handler({
    user: { schoolId: 4, sub: 2 },
    query: { page: '0' },
  }, response);
  assert.equal(response.statusCode, 400);
  assert.match(response.body.error, /positive whole number/);
});

test('money tracking overview rejects search queries that exceed the limit', async () => {
  const router = createMoneyTrackingRouter({
    pool: { query: async () => { throw new Error('invalid searches must not access the database'); } },
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    runWithSchoolContext: () => { throw new Error('invalid searches must not enter the school context'); },
    sendNotificationToUser: async () => ({ email: 'sent' }),
  });
  const route = router.stack.find((layer) => layer.route?.path === '/overview').route;
  const handler = route.stack.at(-1).handle;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await handler({
    user: { schoolId: 4, sub: 2 },
    query: { page: '1', search: 'x'.repeat(101) },
  }, response);
  assert.equal(response.statusCode, 400);
  assert.match(response.body.error, /100 characters or fewer/);
});

test('money tracking overview binds every student balance query parameter', async () => {
  const balanceParameterCounts = [];
  const pool = {
    query: async (query, params = []) => {
      if (query.includes('FROM academic_years WHERE is_current')) {
        return [[{ id: 2, name: '2025/2026', start_date: '2025-09-01', end_date: '2026-07-15' }]];
      }
      if (query.includes('FROM money_tracking_settings')) return [[]];
      if (query.includes('SELECT school_code AS "schoolCode"')) return [[{ schoolCode: 'TEST' }]];
      if (query.includes('SELECT student.id AS "studentId"')) {
        const placeholderCount = (query.match(/\?/g) || []).length;
        assert.equal(params.length, placeholderCount);
        balanceParameterCounts.push(params.length);
        return [[]];
      }
      if (query.includes('SELECT "paidDate", category')) return [[]];
      if (query.includes('COUNT(DISTINCT link.parent_id)')) return [[{ count: 0 }]];
      throw new Error(`Unexpected money tracking query: ${query}`);
    },
  };
  const router = createMoneyTrackingRouter({
    pool,
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    runWithSchoolContext: (_context, callback) => callback(),
    sendNotificationToUser: async () => ({ email: 'sent' }),
  });
  const route = router.stack.find((layer) => layer.route?.path === '/overview').route;
  const handler = route.stack.at(-1).handle;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await handler({
    user: { schoolId: 4, sub: 2 },
    query: { page: '1' },
  }, response);

  assert.deepEqual(balanceParameterCounts, [16, 16, 16, 16, 16]);
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.dashboard.atRiskTotal, 0);
});
