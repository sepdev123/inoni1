const assert = require('node:assert/strict');
const test = require('node:test');
const { createBudgetRouter, cents, signedCents, amountString, validDate } = require('./budgetRoutes');

function getHandler(pool, path, method = 'post', sendNotificationToUser) {
  const router = createBudgetRouter({
    pool,
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    sendNotificationToUser,
  });
  const route = router.stack.find((layer) => layer.route?.path === path).route;
  return route.stack.at(-1).handle;
}

function createResponse() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    set(headers) { this.headers = headers; return this; },
    send(body) { this.body = body; return this; },
  };
}

test('budget API manager access matches the school finance page roles', () => {
  const router = createBudgetRouter({
    pool: { async query() { return [[], {}]; } },
    requireAuth: (_req, _res, next) => next(),
    authorize: (...roles) => {
      const middleware = (_req, _res, next) => next();
      middleware.allowedRoles = roles;
      return middleware;
    },
  });
  const overview = router.stack.find((layer) => layer.route?.path === '/overview').route;
  const authorizedRoles = new Set(router.stack
    .filter((layer) => layer.route)
    .flatMap((layer) => layer.route.stack.flatMap((handler) => handler.handle.allowedRoles || [])));
  const allowedSchoolRoles = ['school_admin', 'school_director', 'accountant'];

  assert.deepEqual(overview.stack[0].handle.allowedRoles, [
    'school_admin', 'school_director', 'accountant',
  ]);
  assert.deepEqual([...authorizedRoles].sort(), [...allowedSchoolRoles].sort());
});

test('budget amounts are parsed exactly to cents', () => {
  assert.equal(cents('1234.50'), 123450);
  assert.equal(cents('1234.5'), 123450);
  assert.equal(cents('12.345'), null);
  assert.equal(signedCents('-200.05'), -20005);
  assert.equal(signedCents('invalid'), null);
  assert.equal(amountString(123450), '1234.50');
  assert.equal(amountString(-20005), '-200.05');
});

test('budget dates reject impossible calendar days', () => {
  assert.equal(validDate('2024-02-29'), true);
  assert.equal(validDate('2025-02-29'), false);
  assert.equal(validDate('2026-04-31'), false);
});

test('budget evaluation preview calculates current and prior-term performance without saving', async () => {
  const calls = [];
  const handler = getHandler({
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes("category_type IN ('expense', 'mixed')")) return [[{ id: 7 }]];
      if (sql.includes("category_type IN ('income', 'mixed')")) return [[{ id: 11 }]];
      if (sql.includes('SELECT id, source_module AS sourceModule')) return [[{ id: 11, sourceModule: null }]];
      if (sql.includes('FROM budget_manual_income')) {
        return [[{ total: params[2] === '2026-01-01' ? '700.00' : '100000.00' }]];
      }
      if (sql.includes('FROM school_budgets') && sql.includes('SUM(CASE WHEN status =')) {
        return [[{ total: '20000.00', approved: '15000.00' }]];
      }
      if (sql.includes('FROM budget_expenses expense') && sql.includes('AS commitments')) {
        return [[{ commitments: '5000.00', paid: '2000.00' }]];
      }
      if (sql.includes('SELECT contingency_threshold AS threshold')) return [[{ threshold: 80 }]];
      if (sql.includes('academic_year_terms selected')) {
        return [[{ name: 'Term 1', startDate: '2026-01-01', endDate: '2026-04-30' }]];
      }
      if (sql.includes('payment.paid_at::date >= ?')) return [[{ total: '4000.00' }]];
      if (sql.includes('FROM budget_source_expense_links source_link')) return [[{ total: '500.00' }]];
      if (sql.includes('FROM budget_finance_expense_links source_link')) {
        return [[{ feeding: '0.00', finance: '0.00', total: '0.00' }], {}];
      }
      return [[], {}];
    },
  }, '/budgets/evaluation-preview');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', sub: 9, schoolId: 4 },
    body: {
      financeCategoryId: 7, fundingSource: 'School Fees', startDate: '2026-09-01',
      endDate: '2026-12-31', plannedAmount: '50000', academicYear: '2026/2027',
      academicTerm: 'Term 2',
    },
  }, response);

  assert.equal(response.body.actualIncome, '100000.00');
  assert.equal(response.body.existingApprovedBudget, '15000.00');
  assert.equal(response.body.commitments, '5000.00');
  assert.equal(response.body.unpaidExpenses, '3000.00');
  assert.equal(response.body.availableAfter, '30000.00');
  assert.deepEqual(response.body.previousPerformance, {
    period: 'Term 1', startDate: '2026-01-01', endDate: '2026-04-30',
    actualIncome: '700.00', actualExpenses: '4500.00',
  });
  assert.equal(calls.some(({ sql }) => /INSERT|UPDATE/i.test(sql)), false);
});

test('budget evaluation returns income, unpaid obligations, and contingency details', async () => {
  const handler = getHandler({
    async query(sql) {
      if (sql.includes('FROM school_budgets budget') && sql.includes('funding_category')) {
        return [[{
          id: 41, status: 'draft', fundingCategoryId: 11, funding_source: 'School Fees',
          start_date: '2026-09-01', end_date: '2026-12-31', planned_amount: '50000.00',
          version: 1, budget_reference: 'BUD-2026-TEST',
        }]];
      }
      if (sql.includes('SELECT id, source_module AS sourceModule')) return [[{ id: 11, sourceModule: null }]];
      if (sql.includes('FROM budget_manual_income')) return [[{ total: '100000.00' }]];
      if (sql.includes('FROM school_budgets') && sql.includes('SUM(CASE WHEN status =')) return [[{ total: '20000.00' }]];
      if (sql.includes('FROM budget_expenses expense WHERE expense.budget_id')) return [[{ commitments: '5000.00', paid: '2000.00' }]];
      if (sql.includes('FROM budget_finance_expense_links source_link')) return [[{ total: '1250.00' }], {}];
      if (sql.includes('SELECT contingency_threshold AS threshold')) return [[{ threshold: 80 }]];
      if (sql.includes('INSERT INTO budget_evaluations')) return [{ insertId: 55 }];
      return [{ affectedRows: 1 }];
    },
  }, '/budgets/:id/evaluate');
  const response = createResponse();

  await handler({
    params: { id: '41' },
    user: { role: 'accountant', sub: 9, schoolId: 4 },
    body: {},
  }, response);

  assert.equal(response.body.actualIncome, '100000.00');
  assert.equal(response.body.existingAllocations, '20000.00');
  assert.equal(response.body.availableFunding, '80000.00');
  assert.equal(response.body.commitments, '6250.00');
  assert.equal(response.body.paidExpenses, '3250.00');
  assert.equal(response.body.unpaidExpenses, '3000.00');
  assert.equal(response.body.contingencyTarget, '16000.00');
  assert.equal(response.body.contingencyRemaining, '30000.00');
  assert.equal(response.body.contingencyGap, '0.00');
});

test('budget creation saves a draft with a unique reference and audit event', async () => {
  const calls = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes('FROM academic_years WHERE name = ?')) {
        return [[{
          startDate: new Date(2026, 6, 1),
          endDate: new Date(2027, 5, 30),
        }], {}];
      }
      if (sql.includes('FROM academic_year_terms term')) {
        return [[{ startDate: '2026-09-01', endDate: '2026-12-31' }], {}];
      }
      if (sql.includes('FROM budget_financial_years')) {
        return [[{
          id: 8,
          startDate: new Date(2026, 6, 1),
          endDate: new Date(2027, 5, 30),
        }], {}];
      }
      if (sql.includes('SELECT budget_reference AS reference')) return [[], {}];
      if (sql.includes('INSERT INTO school_budgets')) return [{ insertId: 41 }, []];
      return [{ insertId: 42 }, []];
    },
  };
  const handler = getHandler({
    async query(sql) {
      if (sql.includes('SELECT id, category_type AS categoryType FROM budget_finance_categories')) return [[{ id: 7, categoryType: 'expense' }]];
      if (sql.includes('SELECT name FROM budget_finance_categories')) return [[{ name: 'School Fees' }]];
      return [[], {}];
    },
    async getConnection() { return connection; },
  }, '/budgets');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', sub: 9, schoolId: 4 },
    body: {
      title: 'Term One Teaching Materials', financeCategoryId: 7, financialYearId: 8, academicYear: '2026/2027',
      academicTerm: 'Term 1', duration: 'term', startDate: '2026-09-01', endDate: '2026-12-31',
      plannedAmount: '150000.25', fundingSource: 'School Fees',
    },
  }, response);

  assert.equal(response.statusCode, 201);
  assert.match(response.body.reference, /^BUD-\d{4}-[A-F0-9]{10}$/);
  assert.equal(calls.filter(({ sql }) => sql.includes('INSERT INTO budget_audit_events')).length, 1);
  assert.match(calls.find(({ sql }) => sql.includes('FROM academic_years WHERE name = ?')).sql, /start_date::text/);
  assert.match(calls.find(({ sql }) => sql.includes('FROM budget_financial_years')).sql, /status <> 'closed'/);
  const budgetInsert = calls.find(({ sql }) => sql.includes('INSERT INTO school_budgets'));
  assert.match(budgetInsert.sql, /financial_year_id/);
  assert.equal(budgetInsert.params[7], 8);
});

test('budget creation requires a configured financial year', async () => {
  let connectionRequested = false;
  const handler = getHandler({
    async getConnection() {
      connectionRequested = true;
      throw new Error('Invalid budget must not start a transaction');
    },
  }, '/budgets');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', sub: 9, schoolId: 4 },
    body: {
      title: 'Term Budget', financeCategoryId: 7, academicYear: '2026/2027',
      duration: 'term', startDate: '2026-09-01', endDate: '2026-12-31',
      plannedAmount: '1000', fundingSource: 'School Fees',
    },
  }, response);

  assert.equal(response.statusCode, 400);
  assert.match(response.body.error, /financial year/);
  assert.equal(connectionRequested, false);
});

test('budget creation rejects income-only categories before opening a transaction', async () => {
  let connectionRequested = false;
  const handler = getHandler({
    async query(sql) {
      if (sql.includes('SELECT id, category_type AS categoryType FROM budget_finance_categories')) return [[], {}];
      throw new Error('Income-only categories must be rejected before funding validation.');
    },
    async getConnection() {
      connectionRequested = true;
      throw new Error('Income-only budgets must not be persisted.');
    },
  }, '/budgets');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', sub: 9, schoolId: 4 },
    body: {
      title: 'School fees', financeCategoryId: 7, financialYearId: 8,
      academicYear: '2026/2027', duration: 'annual',
      startDate: '2026-07-01', endDate: '2027-06-30',
      plannedAmount: '1000', fundingSource: 'School Fees',
    },
  }, response);

  assert.equal(response.statusCode, 400);
  assert.equal(connectionRequested, false);
});

test('budget creation keeps academic and financial periods independent', async () => {
  const writes = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      writes.push({ sql, params });
      if (sql.includes('pg_advisory_xact_lock')) return [[], {}];
      if (sql.includes('FROM academic_years WHERE name = ?')) {
        return [[{ startDate: '2026-07-01', endDate: '2027-06-30' }], {}];
      }
      if (sql.includes('FROM budget_financial_years')) {
        return [[{ id: 8, startDate: '2025-01-01', endDate: '2025-12-31' }], {}];
      }
      if (sql.includes('SELECT budget_reference AS reference')) return [[], {}];
      if (sql.includes('INSERT INTO school_budgets')) return [{ insertId: 41 }, []];
      if (sql.includes('INSERT INTO budget_audit_events')) return [{ insertId: 42 }, []];
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  const handler = getHandler({
    async query(sql) {
      if (sql.includes('FROM budget_finance_categories') && sql.includes('is_active = TRUE')) {
        return [[{ id: 7, name: 'School Fees' }]];
      }
      return [[], {}];
    },
    async getConnection() { return connection; },
  }, '/budgets');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', sub: 9, schoolId: 4 },
    body: {
      title: 'Term One Teaching Materials', financeCategoryId: 7, financialYearId: 8,
      academicYear: '2026/2027', academicTerm: '', duration: 'annual',
      startDate: '2026-07-01', endDate: '2027-06-30', plannedAmount: '150000',
      fundingSource: 'School Fees',
    },
  }, response);

  assert.equal(response.statusCode, 201);
  const financialYearQuery = writes.find(({ sql }) => sql.includes('FROM budget_financial_years'));
  assert.deepEqual(financialYearQuery.params, [8, 4]);
});

test('financial year creation rejects overlapping open periods', async () => {
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql) {
      if (sql.includes('pg_advisory_xact_lock')) return [[], {}];
      if (sql.includes('FROM budget_financial_years')) return [[{ name: 'FY 2026' }], {}];
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  const handler = getHandler({
    async getConnection() { return connection; },
  }, '/financial-years');
  const response = createResponse();

  await handler({
    user: { role: 'school_admin', sub: 12, schoolId: 4 },
    body: { name: 'FY 2026/2027', startDate: '2026-07-01', endDate: '2027-06-30' },
  }, response);

  assert.equal(response.statusCode, 409);
  assert.match(response.body.error, /overlaps FY 2026/);
});

test('financial year creation stores an explicit school-scoped period', async () => {
  const writes = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      writes.push({ sql, params });
      if (sql.includes('FROM budget_financial_years')) return [[], {}];
      if (sql.includes('INSERT INTO budget_financial_years')) return [{ insertId: 13 }, []];
      return [{ insertId: 14 }, []];
    },
  };
  const handler = getHandler({
    async getConnection() { return connection; },
  }, '/financial-years');
  const response = createResponse();

  await handler({
    user: { role: 'school_admin', sub: 12, schoolId: 4 },
    body: { name: 'FY 2026/2027', startDate: '2026-07-01', endDate: '2027-06-30' },
  }, response);

  assert.equal(response.statusCode, 201);
  assert.deepEqual(
    writes.find(({ sql }) => sql.includes('INSERT INTO budget_financial_years')).params,
    [4, 'FY 2026/2027', '2026-07-01', '2027-06-30', 12],
  );
});

test('financial year alignment creates an exact academic-year match', async () => {
  const writes = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      writes.push({ sql, params });
      if (sql.includes('pg_advisory_xact_lock')) return [[], {}];
      if (sql.includes('SELECT id, name, start_date::text AS startDate, end_date::text AS endDate, status')) return [[], {}];
      if (sql.includes('SELECT id, name, status')) return [[], {}];
      if (sql.includes('INSERT INTO budget_financial_years')) return [{ insertId: 51 }, []];
      return [{ insertId: 52 }, []];
    },
  };
  const handler = getHandler({
    async query(sql, params) {
      assert.match(sql, /FROM academic_years WHERE name = \?/);
      assert.match(sql, /start_date::text AS startDate/);
      assert.match(sql, /end_date::text AS endDate/);
      assert.deepEqual(params, ['2026/2027']);
      return [[{
        name: '2026/2027',
        startDate: new Date('2026-07-01T00:00:00.000Z'),
        endDate: new Date('2027-06-30T00:00:00.000Z'),
      }], {}];
    },
    async getConnection() { return connection; },
  }, '/financial-years/for-academic-year');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', sub: 9, schoolId: 4 },
    body: { academicYear: '2026/2027' },
  }, response);

  assert.equal(response.statusCode, 201);
  assert.deepEqual(response.body.financialYear, {
    id: 51, name: '2026/2027', startDate: '2026-07-01', endDate: '2027-06-30', status: 'planning',
  });
  const insert = writes.find(({ sql }) => sql.includes('INSERT INTO budget_financial_years'));
  assert.deepEqual(insert.params, [4, '2026/2027', '2026-07-01', '2027-06-30', 9]);
});

test('financial year alignment updates only an unused planning period', async () => {
  const writes = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      writes.push({ sql, params });
      if (sql.includes('SELECT id, name, start_date::text AS startDate, end_date::text AS endDate, status')
        && !sql.includes('ORDER BY start_date')) return [[], {}];
      if (sql.includes('ORDER BY start_date')) {
        return [[{ id: 12, name: 'FY 2026/2027', startDate: '2026-01-01', endDate: '2026-12-31', status: 'planning' }], {}];
      }
      if (sql.includes('FROM school_budgets')) return [[], {}];
      return [{}, {}];
    },
  };
  const handler = getHandler({
    async query() {
      return [[{ name: '2026/2027', startDate: '2026-07-01', endDate: '2027-06-30' }], {}];
    },
    async getConnection() { return connection; },
  }, '/financial-years/for-academic-year');
  const response = createResponse();

  await handler({
    user: { role: 'school_admin', sub: 12, schoolId: 4 },
    body: { academicYear: '2026/2027' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.financialYear.id, 12);
  assert.deepEqual(
    writes.find(({ sql }) => sql.includes('UPDATE budget_financial_years')).params,
    ['2026/2027', '2026-07-01', '2027-06-30', 4, 12],
  );
});

test('financial year alignment safely rebases a planning year when its budgets fit', async () => {
  const writes = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      writes.push({ sql, params });
      if (sql.includes('SELECT id, name, start_date::text AS startDate, end_date::text AS endDate, status')
        && !sql.includes('ORDER BY start_date')) {
        return [[], {}];
      }
      if (sql.includes('ORDER BY start_date')) {
        return [[{
          id: 12, name: 'FY 2026/2027', startDate: '2026-01-01',
          endDate: '2026-12-31', status: 'planning',
        }], {}];
      }
      if (sql.includes('COUNT(*) AS budgetCount')) {
        return [[{
          budgetCount: '1', earliestStart: '2026-09-01', latestEnd: '2027-06-30',
        }], {}];
      }
      return [{}, {}];
    },
  };
  const handler = getHandler({
    async query() {
      return [[{ name: '2026/2027', startDate: '2026-07-01', endDate: '2027-06-30' }], {}];
    },
    async getConnection() { return connection; },
  }, '/financial-years/for-academic-year');
  const response = createResponse();

  await handler({
    user: { role: 'school_admin', sub: 12, schoolId: 4 },
    body: { academicYear: '2026/2027' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.financialYear, {
    id: 12, name: '2026/2027', startDate: '2026-07-01', endDate: '2027-06-30',
    status: 'planning',
  });
  assert.deepEqual(
    writes.find(({ sql }) => sql.includes('UPDATE budget_financial_years')).params,
    ['2026/2027', '2026-07-01', '2027-06-30', 4, 12],
  );
});

test('financial year alignment refuses a rebase that would leave linked budgets outside the year', async () => {
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql) {
      if (sql.includes('pg_advisory_xact_lock')) return [[], {}];
      if (sql.includes('SELECT id, name, start_date::text AS startDate, end_date::text AS endDate, status')
        && !sql.includes('ORDER BY start_date')) return [[], {}];
      if (sql.includes('ORDER BY start_date')) {
        return [[{
          id: 12, name: 'FY 2026/2027', startDate: '2025-01-01',
          endDate: '2025-12-31', status: 'planning',
        }], {}];
      }
      if (sql.includes('COUNT(*) AS budgetCount')) {
        return [[{
          budgetCount: '1', earliestStart: '2025-02-01', latestEnd: '2026-03-31',
        }], {}];
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  const handler = getHandler({
    async query() {
      return [[{ name: '2026/2027', startDate: '2026-07-01', endDate: '2027-06-30' }], {}];
    },
    async getConnection() { return connection; },
  }, '/financial-years/for-academic-year');
  const response = createResponse();

  await handler({
    user: { role: 'school_admin', sub: 12, schoolId: 4 },
    body: { academicYear: '2026/2027' },
  }, response);

  assert.equal(response.statusCode, 409);
  assert.match(response.body.error, /linked budgets outside the selected academic year dates/);
});

test('activating a financial year moves the previously active year back to planning', async () => {
  const calls = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes('SELECT id, name, status FROM budget_financial_years')) {
        return [[{ id: 7, name: '2026-2027', status: 'planning' }], {}];
      }
      if (sql.includes('SELECT id, name FROM budget_financial_years')) {
        return [[{ id: 5, name: '2025-2026' }], {}];
      }
      return [{}, {}];
    },
  };
  const handler = getHandler({
    async getConnection() { return connection; },
  }, '/financial-years/:id', 'patch');
  const response = createResponse();

  await handler({
    params: { id: '7' },
    body: { status: 'active' },
    user: { role: 'school_admin', sub: 12, schoolId: 4 },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.match(response.body.message, /2026-2027 is now active.*2025-2026 was returned to planning/);
  assert.deepEqual(
    calls.find(({ sql }) => sql.includes("SET status = 'planning'")).params,
    [5, 4],
  );
  assert.deepEqual(
    calls.find(({ sql }) => sql.includes('SET status = ?, updated_at')).params,
    ['active', 7, 4],
  );
  assert.equal(calls.filter(({ sql }) => sql.includes('INSERT INTO budget_audit_events')).length, 2);
});

test('expense request is blocked with exact shortfall when it exceeds available budget', async () => {
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql) {
      if (sql.includes('FROM school_budgets WHERE id = ? AND school_id = ? FOR UPDATE')) {
        return [[{
          id: 3, reference: 'BUD-2026-ABCDEF1234', status: 'active', approvedAmount: '1000.00',
          startDate: '2026-07-01', endDate: '2027-06-30',
        }], {}];
      }
      if (sql.includes('AS reserved')) return [[{ reserved: '600.00' }], {}];
      return [{}, {}];
    },
  };
  const handler = getHandler({
    async getConnection() {
      return connection;
    },
  }, '/expenses');
  const response = createResponse();

  await handler({
    user: { role: 'school_admin', sub: 12, schoolId: 4 },
    body: { budgetId: 3, title: 'Books', requestedAmount: '500.00', expenseDate: '2026-10-01' },
  }, response);

  assert.equal(response.statusCode, 409);
  assert.match(response.body.error, /remaining budget of 400\.00 RWF by 100\.00 RWF/);
});

test('expense request dates cannot fall outside the selected budget period', async () => {
  const queries = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql) {
      queries.push(sql);
      if (sql.includes('FROM school_budgets WHERE id = ? AND school_id = ? FOR UPDATE')) {
        return [[{
          id: 3, reference: 'BUD-2026-ABCDEF1234', status: 'active', approvedAmount: '1000.00',
          startDate: '2026-07-01', endDate: '2027-06-30',
        }], {}];
      }
      return [[], {}];
    },
  };
  const handler = getHandler({
    async getConnection() { return connection; },
  }, '/expenses');
  const response = createResponse();

  await handler({
    user: { role: 'school_admin', sub: 12, schoolId: 4 },
    body: { budgetId: 3, title: 'Books', requestedAmount: '50.00', expenseDate: '2027-07-01' },
  }, response);

  assert.equal(response.statusCode, 409);
  assert.match(response.body.error, /expense date must fall within the selected budget period/);
  assert.equal(queries.some((sql) => sql.includes('AS reserved')), false);
});

test('pending requests and linked feeding costs reserve budget atomically', async () => {
  const queries = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes('FROM school_budgets WHERE id = ? AND school_id = ? FOR UPDATE')) {
        return [[{
          id: 3, reference: 'BUD-2026-ABCDEF1234', status: 'active', approvedAmount: '1000.00',
          startDate: '2026-07-01', endDate: '2027-06-30',
        }], {}];
      }
      if (sql.includes('AS reserved')) return [[{ reserved: '950.00' }], {}];
      return [{ insertId: 8 }, {}];
    },
  };
  const handler = getHandler({
    async getConnection() { return connection; },
  }, '/expenses');
  const response = createResponse();
  await handler({
    user: { role: 'school_admin', sub: 12, schoolId: 4 },
    body: { budgetId: 3, title: 'Books', requestedAmount: '100.00', expenseDate: '2026-10-01' },
  }, response);

  assert.equal(response.statusCode, 409);
  assert.match(response.body.error, /remaining budget of 50\.00 RWF by 50\.00 RWF/);
  assert.equal(queries.some(({ sql }) => sql.includes('INSERT INTO budget_expenses')), false);
  assert.equal(queries.some(({ sql }) => sql.includes('pg_advisory_xact_lock')), true);
  assert.match(queries.find(({ sql }) => sql.includes('AS reserved')).sql, /budget_source_expense_links/);
});

test('school director can approve expenses while source costs remain reserved', async () => {
  const writes = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      writes.push({ sql, params });
      if (sql.includes('SELECT budget_id AS budgetId FROM budget_expenses')) {
        return [[{ budgetId: 3 }], {}];
      }
      if (sql.includes('SELECT expense.*, budget.approved_amount AS budgetApproved')) {
        return [[{
          id: 9, budget_id: 3, expense_reference: 'EXP-9', created_by: 8,
          requested_amount: '100.00', status: 'pending', budgetApproved: '1000.00',
          budgetReference: 'BUD-3', budgetStatus: 'active',
        }], {}];
      }
      if (sql.includes('AS approvedExpenses')) {
        return [[{
          reference: 'BUD-3', approvedAmount: '1000.00', threshold: '85.00',
          approvedExpenses: '850.00', feedingExpenses: '0.00', financeExpenses: '0.00',
        }], {}];
      }
      if (sql.includes('AS reserved')) return [[{ reserved: '900.00' }], {}];
      if (sql.includes('SELECT id FROM users')) return [[{ id: 8 }], {}];
      if (sql.includes('FROM budget_notifications')) return [[], {}];
      if (sql.includes('INSERT INTO budget_expense_approvals')) return [{ insertId: 10 }, {}];
      return [{ insertId: 11 }, {}];
    },
  };
  const handler = getHandler({
    async getConnection() { return connection; },
  }, '/expenses/:id/approval');
  const response = createResponse();

  await handler({
    user: { role: 'school_director', sub: 10, schoolId: 4 },
    params: { id: '9' },
    body: { decision: 'approved' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.status, 'approved');
  assert.match(writes.find(({ sql }) => sql.includes('AS reserved')).sql, /budget_source_expense_links/);
  assert.equal(writes.find(({ sql }) => sql.includes('INSERT INTO budget_expense_approvals')).params[2], 'approved');
  assert.ok(writes.some(({ sql, params }) => sql.includes('INSERT INTO budget_notifications')
    && params[5] === 'budget_approaching_limit'));
});

test('budget overview separates unpaid approvals, pending requests, paid spending and remaining budget', async () => {
  const calls = [];
  const handler = getHandler({
    async query(sql) {
      calls.push(sql);
      if (sql.includes('FROM school_budgets budget')) {
        return [[{
          status: 'active', plannedAmount: '100.00', approvedAmount: '100.00',
          commitments: '70.00', paidExpenses: '15.00',
        }], {}];
      }
      if (sql.includes('FROM budget_expenses expense')) {
        return [[
          { status: 'pending', requestedAmount: '20.00', approvedAmount: '0.00', paidAmount: '0.00' },
          { status: 'approved', requestedAmount: '50.00', approvedAmount: '50.00', paidAmount: '15.00' },
        ], {}];
      }
      return [[], {}];
    },
  }, '/overview', 'get');
  const response = createResponse();

  await handler({ user: { role: 'accountant', sub: 8, schoolId: 4 } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.summary.committedAmount, '55.00');
  assert.equal(response.body.summary.outstandingApprovedExpenses, '35.00');
  assert.equal(response.body.summary.remainingBudget, '30.00');
  assert.equal(response.body.summary.pendingExpenseApprovals, 1);
  assert.match(calls.find((sql) => sql.includes('FROM school_budgets budget')), /WHEN expense\.status = 'pending' THEN expense\.requested_amount/);
});

test('expense quantity and unit cost must reconcile exactly to the requested amount', async () => {
  let connectionRequested = false;
  const handler = getHandler({
    async getConnection() {
      connectionRequested = true;
      throw new Error('Invalid expense input must not open a transaction');
    },
  }, '/expenses');
  const response = createResponse();
  await handler({
    user: { role: 'school_admin', sub: 12, schoolId: 4 },
    body: {
      budgetId: 3, title: 'Books', requestedAmount: '100.00', quantity: '2',
      unitCost: '40.00', expenseDate: '2026-10-01',
    },
  }, response);

  assert.equal(response.statusCode, 400);
  assert.equal(connectionRequested, false);
});

test('manual income is school-categorized, recorded and audited', async () => {
  const auditWrites = [];
  const pool = {
    async query(sql) {
      if (sql.includes('SELECT id, name FROM budget_finance_categories')) return [[{ id: 5, name: 'Donations' }]];
      if (sql.includes('INSERT INTO budget_manual_income')) return [{ insertId: 18, affectedRows: 1 }, []];
      if (sql.includes('INSERT INTO budget_audit_events')) {
        auditWrites.push(sql);
        return [{ insertId: 19 }, []];
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  const handler = getHandler(pool, '/income');
  const response = createResponse();
  await handler({
    user: { role: 'school_admin', sub: 12, schoolId: 4 },
    body: {
      financeCategoryId: 5, amount: '25000.50', paymentReference: 'DON-2026-001',
      sourceName: 'Community group', receivedDate: '2026-04-12', notes: 'Term support',
    },
  }, response);

  assert.equal(response.statusCode, 201);
  assert.equal(response.body.id, 18);
  assert.equal(auditWrites.length, 1);
});

test('invalid contingency thresholds are rejected without persistence', async () => {
  let persisted = false;
  const handler = getHandler({
    async query(sql) {
      if (sql.includes('SELECT contingency_threshold AS threshold')) return [[{ threshold: 85 }]];
      if (sql.includes('INSERT INTO school_budget_settings')) persisted = true;
      return [[], {}];
    },
  }, '/settings', 'put');
  const response = createResponse();

  await handler({
    user: { role: 'school_admin', sub: 12, schoolId: 4 },
    body: { contingencyThreshold: 101 },
  }, response);

  assert.equal(response.statusCode, 400);
  assert.equal(persisted, false);
});

test('payment reversal is audited, notified and remains a recorded reversal', async () => {
  const writes = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      writes.push({ sql, params });
      if (sql.includes('FROM budget_expense_payments payment')) {
        return [[{
          id: 19, amount: '250.00', reference: 'PAY-19',
          expenseId: 5, expenseReference: 'EXP-5', expenseCreator: 31,
        }], {}];
      }
      if (sql.includes('FROM budget_payment_reversals WHERE')) return [[], {}];
      if (sql.includes('SELECT id FROM users')) return [[{ id: 31 }], {}];
      if (sql.includes('INSERT INTO budget_payment_reversals')) return [{ insertId: 27 }, {}];
      return [{ insertId: 28 }, {}];
    },
  };
  const handler = getHandler({
    async getConnection() { return connection; },
  }, '/payments/:id/reversal');
  const response = createResponse();

  await handler({
    params: { id: '19' },
    user: { role: 'accountant', sub: 8, schoolId: 4 },
    body: { reason: 'Duplicate payment entry' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.status, 'reversed');
  assert.equal(writes.filter(({ sql }) => sql.includes('INSERT INTO budget_payment_reversals')).length, 1);
  assert.equal(writes.filter(({ sql }) => sql.includes('INSERT INTO budget_audit_events')).length, 1);
  assert.equal(writes.filter(({ sql }) => sql.includes('INSERT INTO budget_notifications')).length, 1);
  assert.deepEqual(
    writes.find(({ sql }) => sql.includes('INSERT INTO budget_payment_reversals')).params,
    [4, 19, 'Duplicate payment entry', 8],
  );
});

test('payment reversal requires an explanation and does not open a transaction without one', async () => {
  let connectionRequested = false;
  const handler = getHandler({
    async getConnection() {
      connectionRequested = true;
      throw new Error('Should not acquire a connection for invalid input');
    },
  }, '/payments/:id/reversal');
  const response = createResponse();

  await handler({
    params: { id: '19' },
    user: { role: 'accountant', sub: 8, schoolId: 4 },
    body: { reason: '   ' },
  }, response);

  assert.equal(response.statusCode, 400);
  assert.equal(connectionRequested, false);
});

test('school directors can cancel another users pending expense and record a reason', async () => {
  const writes = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      writes.push({ sql, params });
      if (sql.includes('SELECT expense_reference AS reference, status')) {
        return [[{ reference: 'EXP-1', status: 'pending', createdBy: 8 }], {}];
      }
      return [{ insertId: 1 }, {}];
    },
  };
  const handler = getHandler({
    async getConnection() { return connection; },
  }, '/expenses/:id/cancel');
  const response = createResponse();

  await handler({
    params: { id: '5' },
    user: { role: 'school_director', sub: 10, schoolId: 4 },
    body: { reason: 'Request entered in error' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.status, 'cancelled');
  assert.equal(writes.filter(({ sql }) => sql.includes("SET status = 'cancelled'")).length, 1);
  assert.equal(writes.find(({ sql }) => sql.includes('INSERT INTO budget_audit_events')).params[7], 'Request entered in error');
});

test('income transaction history reads school-fee receipts from the source ledger without copying them', async () => {
  const calls = [];
  const handler = getHandler({
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes('SELECT id, name, source_module AS sourceModule')) {
        return [[{ id: 5, name: 'School Fees', sourceModule: 'school_fees' }], {}];
      }
      if (sql.includes('FROM fees payment')) {
        return [[{
          transactionId: 19, reference: 'FEE-19', amount: '12500.00',
          refundedAmount: '200.00',
          occurredAt: '2026-10-01', studentId: 7, studentName: 'Test Student',
          academicYear: '2026/2027', categoryId: 5, category: 'School Fees',
          sourceModule: 'school_fees',
        }], {}];
      }
      if (sql.includes('FROM school_fee_refunds refund')) {
        return [[{
          transactionId: 22, reference: 'REF-22', amount: '-200.00',
          occurredAt: '2026-10-05', feePaymentReference: 'FEE-19',
          feePaymentId: 19, isReversed: false, studentId: 7, studentName: 'Test Student',
          academicYear: '2026/2027', categoryId: 5, category: 'School Fees',
          sourceModule: 'school_fees',
        }], {}];
      }
      if (sql.includes('FROM school_fee_refund_reversals reversal')) {
        return [[{
          transactionId: 23, reference: 'SFR-REV-22', amount: '200.00',
          occurredAt: '2026-10-10', refundReference: 'REF-22',
          studentId: 7, studentName: 'Test Student', academicYear: '2026/2027',
          categoryId: 5, category: 'School Fees', sourceModule: 'school_fees',
        }], {}];
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  }, '/income/transactions', 'get');
  const response = createResponse();

  await handler({
    query: { financeCategoryId: '5' },
    user: { role: 'accountant', sub: 8, schoolId: 4 },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.accountingBasis, 'cash_received');
  const feePayment = response.body.transactions.find((row) => row.transactionType === 'source_payment');
  const feeRefund = response.body.transactions.find((row) => row.transactionType === 'school_fee_refund');
  const feeRefundReversal = response.body.transactions.find((row) => row.transactionType === 'school_fee_refund_reversal');
  assert.equal(feePayment.reference, 'FEE-19');
  assert.equal(feePayment.refundedAmount, '200.00');
  assert.equal(feeRefund.amount, '-200.00');
  assert.equal(feeRefund.isReversed, false);
  assert.equal(feeRefundReversal.amount, '200.00');
  assert.equal(feeRefundReversal.refundReference, 'REF-22');
  const sourceQuery = calls.find(({ sql }) => sql.includes('FROM fees payment'));
  assert.match(sourceQuery.sql, /JOIN students student ON student\.id = payment\.student_id/);
  assert.match(sourceQuery.sql, /student\.school_id = \?/);
  assert.match(sourceQuery.sql, /NOT EXISTS/);
  assert.deepEqual(sourceQuery.params, [5, 4]);
  assert.equal(calls.some(({ sql }) => sql.includes('INSERT INTO fees')), false);
});

test('school-fee refund records are linked to the source payment and cannot exceed its remaining balance', async () => {
  const writes = [];
  let refunded = '250.00';
  let duplicateReference = false;
  let missingPayment = false;
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      writes.push({ sql, params });
      if (sql.includes('FROM fees payment')) {
        if (missingPayment) return [[], {}];
        return [[{
          id: 19, reference: 'FEE-19', amount: '1000.00', paidDate: '2026-10-01',
        }], {}];
      }
      if (sql.includes('FROM school_fee_refunds refund') && sql.includes('SUM(refund.amount)')) {
        return [[{ total: refunded }], {}];
      }
      if (sql.includes('INSERT INTO school_fee_refunds')) {
        if (duplicateReference) throw Object.assign(new Error('duplicate key'), { code: '23505' });
        return [{ insertId: 23 }, []];
      }
      return [{ insertId: 24 }, []];
    },
  };
  const handler = getHandler({
    async getConnection() { return connection; },
  }, '/fee-refunds');
  const request = {
    params: {},
    user: { role: 'accountant', sub: 8, schoolId: 4 },
    body: {
      feePaymentId: 19, amount: '500.00', refundReference: 'REF-2026-001',
      refundDate: '2026-10-05', reason: 'Fee overpayment returned',
    },
  };
  const response = createResponse();
  await handler(request, response);

  assert.equal(response.statusCode, 201);
  const refundWrite = writes.find(({ sql }) => sql.includes('INSERT INTO school_fee_refunds'));
  assert.deepEqual(refundWrite.params, [
    4, 19, '500.00', 'REF-2026-001', '2026-10-05', 'Fee overpayment returned', 8,
  ]);
  assert.match(writes.find(({ sql }) => sql.includes('FROM school_fee_refunds refund') && sql.includes('SUM(refund.amount)')).sql, /NOT EXISTS/);
  assert.equal(writes.find(({ sql }) => sql.includes('INSERT INTO budget_audit_events')).params[2], 23);

  refunded = '250.00';
  request.body.amount = '800.01';
  const excessResponse = createResponse();
  await handler(request, excessResponse);
  assert.equal(excessResponse.statusCode, 409);
  assert.match(excessResponse.body.error, /unrefunded payment balance of 750\.00/);
  assert.equal(writes.filter(({ sql }) => sql.includes('INSERT INTO school_fee_refunds')).length, 1);

  request.body.amount = '100.00';
  request.body.refundDate = '2026-09-30';
  const earlyResponse = createResponse();
  await handler(request, earlyResponse);
  assert.equal(earlyResponse.statusCode, 409);
  assert.match(earlyResponse.body.error, /cannot be earlier than the original/);

  request.body.refundDate = '2026-10-05';
  duplicateReference = true;
  const duplicateResponse = createResponse();
  await handler(request, duplicateResponse);
  assert.equal(duplicateResponse.statusCode, 409);
  assert.match(duplicateResponse.body.error, /refund reference is already recorded/);

  duplicateReference = false;
  missingPayment = true;
  const wrongSchoolResponse = createResponse();
  await handler(request, wrongSchoolResponse);
  assert.equal(wrongSchoolResponse.statusCode, 404);
  assert.match(wrongSchoolResponse.body.error, /not found in this school/);
});

test('school-fee refund reversal is audited once and rejects invalid scope or dates', async () => {
  const writes = [];
  let alreadyReversed = false;
  let missingRefund = false;
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      writes.push({ sql, params });
      if (sql.includes('FROM school_fee_refunds refund')) {
        if (missingRefund) return [[], {}];
        return [[{
          id: 22, reference: 'REF-22', amount: '200.00',
          refundDate: '2026-10-05', feePaymentReference: 'FEE-19',
        }], {}];
      }
      if (sql.includes('FROM school_fee_refund_reversals')) {
        return [alreadyReversed ? [{ id: 31 }] : [], {}];
      }
      if (sql.includes('INSERT INTO school_fee_refund_reversals')) {
        alreadyReversed = true;
        return [{ insertId: 31 }, {}];
      }
      return [{ insertId: 32 }, {}];
    },
  };
  const handler = getHandler({
    async getConnection() { return connection; },
  }, '/fee-refunds/:id/reversal');
  const request = {
    params: { id: '22' },
    user: { role: 'accountant', sub: 8, schoolId: 4 },
    body: { reversalDate: '2026-10-10', reason: 'Refund entry was recorded by mistake' },
  };
  const response = createResponse();
  await handler(request, response);

  assert.equal(response.statusCode, 201);
  assert.equal(response.body.reference, 'SFR-REV-22');
  const reversalWrite = writes.find(({ sql }) => sql.includes('INSERT INTO school_fee_refund_reversals'));
  assert.deepEqual(reversalWrite.params, [
    4, 22, 'SFR-REV-22', '2026-10-10', 'Refund entry was recorded by mistake', 8,
  ]);
  assert.equal(writes.find(({ sql }) => sql.includes('INSERT INTO budget_audit_events')).params[2], 31);

  const duplicateResponse = createResponse();
  await handler(request, duplicateResponse);
  assert.equal(duplicateResponse.statusCode, 409);

  alreadyReversed = false;
  request.body.reversalDate = '2026-10-04';
  const earlyResponse = createResponse();
  await handler(request, earlyResponse);
  assert.equal(earlyResponse.statusCode, 409);
  assert.match(earlyResponse.body.error, /cannot be earlier than the original refund/);

  request.body.reversalDate = '2026-10-10';
  missingRefund = true;
  const wrongSchoolResponse = createResponse();
  await handler(request, wrongSchoolResponse);
  assert.equal(wrongSchoolResponse.statusCode, 404);
});

test('budget evaluation subtracts refunds and restores audited reversals on their transaction dates', async () => {
  const writes = [];
  const handler = getHandler({
    async query(sql, params = []) {
      writes.push({ sql, params });
      if (sql.includes('JOIN budget_finance_categories funding_category')) {
        return [[{
          id: 41, status: 'draft', fundingCategoryId: 11, funding_source: 'School Fees',
          start_date: '2026-09-01', end_date: '2026-12-31', planned_amount: '50000.00',
          version: 1, budget_reference: 'BUD-2026-TEST',
        }], {}];
      }
      if (sql.includes('SELECT id, source_module AS sourceModule')) {
        return [[{ id: 11, sourceModule: 'school_fees' }], {}];
      }
      if (sql.includes('invoice_totals')) return [[{ total: '1000.00' }], {}];
      if (sql.includes('FROM fees payment')) return [[{ total: '1000.00' }], {}];
      if (sql.includes('FROM school_fee_refund_reversals reversal')) return [[{ total: '250.00' }], {}];
      if (sql.includes('FROM school_fee_refunds WHERE')) return [[{ total: '1500.00' }], {}];
      if (sql.includes('FROM invoices invoice')) return [[{ total: '3000.00' }], {}];
      if (sql.includes('FROM school_budgets') && sql.includes('SUM(CASE WHEN status =')) {
        return [[{ total: '0.00', approved: '0.00' }], {}];
      }
      if (sql.includes('FROM budget_expenses expense WHERE expense.budget_id')) {
        return [[{ commitments: '0.00', paid: '0.00' }], {}];
      }
      if (sql.includes('FROM budget_source_expense_links source_link')) return [[{ total: '0.00' }], {}];
      if (sql.includes('FROM budget_finance_expense_links source_link')) return [[{ total: '0.00' }], {}];
      if (sql.includes('SELECT contingency_threshold AS threshold')) return [[{ threshold: 85 }], {}];
      if (sql.includes('INSERT INTO budget_evaluations')) return [{ insertId: 55 }, {}];
      return [{ affectedRows: 1 }, {}];
    },
  }, '/budgets/:id/evaluate');
  const response = createResponse();

  await handler({
    params: { id: '41' },
    user: { role: 'accountant', sub: 8, schoolId: 4 },
    body: {},
  }, response);

  assert.equal(response.body.actualIncome, '-250.00');
  assert.equal(response.body.availableFunding, '0.00');
  const evaluationWrite = writes.find(({ sql }) => sql.includes('INSERT INTO budget_evaluations'));
  assert.equal(evaluationWrite.params[3], '-250.00');
});

test('income transaction history rejects a malformed category before querying', async () => {
  let queried = false;
  const handler = getHandler({
    async query() {
      queried = true;
      return [[], {}];
    },
  }, '/income/transactions', 'get');
  const response = createResponse();

  await handler({
    query: { financeCategoryId: 'not-an-id' },
    user: { role: 'accountant', sub: 8, schoolId: 4 },
  }, response);

  assert.equal(response.statusCode, 400);
  assert.equal(queried, false);
});

test('reports apply supported budget-status filters to budget aggregates', async () => {
  const calls = [];
  const handler = getHandler({
    async query(sql, params = []) {
      calls.push({ sql, params });
      return [[], {}];
    },
  }, '/reports', 'get');
  const response = createResponse();

  await handler({
    query: { status: 'active' },
    user: { role: 'accountant', sub: 8, schoolId: 4 },
  }, response);

  assert.equal(response.statusCode, 200);
  const budgetQuery = calls.find(({ sql }) => sql.includes('SELECT budget.id, budget.budget_reference AS reference'));
  assert.match(budgetQuery.sql, /budget\.status = \?/);
  assert.deepEqual(budgetQuery.params, [4, 'active']);
});

test('reports constrain income and budget data to selected category, academic year and month', async () => {
  const calls = [];
  const handler = getHandler({
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes('FROM budget_finance_categories WHERE id = ?')) {
        return [[{ id: 3, sourceModule: 'school_fees' }], {}];
      }
      if (sql.includes('FROM academic_years WHERE name = ?')) {
        return [[{ startDate: '2026-09-01', endDate: '2027-08-31' }], {}];
      }
      if (sql.includes('FROM academic_year_terms term')) return [[], {}];
      if (sql.includes('SELECT budget.id, budget.budget_reference AS reference')) {
        return [[{
          id: 11, reference: 'BUD-2026-AABBCCDDEE', title: 'Annual budget',
          academicYear: '2026/2027', academicTerm: null, department: null, duration: 'annual',
          startDate: '2026-09-01', endDate: '2027-08-31', plannedAmount: '12000.00',
          approvedAmount: '12000.00', status: 'active', financeCategory: 'School Fees',
        }], {}];
      }
      if (sql.includes('SELECT budget.id AS budgetId') && sql.includes('FROM budget_expense_payments payment')) {
        return [[{
          budgetId: 11, budgetReference: 'BUD-2026-AABBCCDDEE',
          financeCategory: 'School Fees', amount: '1000.00',
          paidAt: '2026-10-12', reference: 'PAY-2026-001', transactionType: 'budget_payment',
        }], {}];
      }
      if (sql.includes('FROM budget_expense_payments payment')) return [[], {}];
      if (sql.includes('FROM budget_source_expense_links source_link')) return [[], {}];
      if (sql.includes('FROM budget_finance_expense_links source_link')) return [[], {}];
      if (sql.includes('FROM school_fee_refunds')) {
        return [[{ month: '2026-10', total: '500.00' }], {}];
      }
      if (sql.includes('FROM school_fee_refund_reversals')) {
        return [[{ month: '2026-10', total: '200.00' }], {}];
      }
      if (sql.includes('FROM fees payment')) {
        return [[{ month: '2026-10', total: '7000.00' }], {}];
      }
      if (sql.includes('FROM budget_manual_income')) return [[], {}];
      throw new Error(`Unexpected query: ${sql}`);
    },
  }, '/reports', 'get');
  const response = createResponse();

  await handler({
    query: { financeCategoryId: '3', academicYear: '2026/2027', month: '2026-10' },
    user: { role: 'accountant', sub: 8, schoolId: 4 },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.monthly, [{
    month: '2026-10', approvedBudget: '1000.00', actualExpenses: '1000.00', actualIncome: '6700.00',
  }]);
  assert.deepEqual(response.body.categories, [{
    category: 'School Fees', plannedBudget: '1000.00', approvedBudget: '1000.00', actualPaid: '1000.00',
    variance: '0.00', variancePercent: '0.00',
  }]);
  assert.equal(response.body.totalPlannedBudget, '1000.00');
  assert.equal(response.body.totalApprovedBudget, '1000.00');
  assert.deepEqual(response.body.statusCounts, { active: 1 });
  assert.deepEqual(response.body.payments, [{
    budgetId: 11, budgetReference: 'BUD-2026-AABBCCDDEE',
    financeCategory: 'School Fees', amount: '1000.00',
    paidAt: '2026-10-12', reference: 'PAY-2026-001', transactionType: 'budget_payment',
  }]);
  const budgetQuery = calls.find(({ sql }) => sql.includes('SELECT budget.id, budget.budget_reference AS reference'));
  assert.match(budgetQuery.sql, /budget\.finance_category_id = \?/);
  assert.match(budgetQuery.sql, /budget\.end_date >= \?/);
  assert.match(budgetQuery.sql, /budget\.start_date <= \?/);
  const incomeQuery = calls.find(({ sql }) => sql.includes('FROM fees payment'));
  assert.match(incomeQuery.sql, /payment\.paid_at::date >= \?/);
  assert.match(incomeQuery.sql, /payment\.paid_at::date <= \?/);
  assert.deepEqual(incomeQuery.params, [4, '2026-10-01', '2026-10-31']);
  const academicYearQuery = calls.find(({ sql }) => sql.includes('FROM academic_years WHERE name = ?'));
  assert.match(academicYearQuery.sql, /start_date::text AS startDate/);
  assert.match(academicYearQuery.sql, /end_date::text AS endDate/);
});

test('reports compare academic terms using date-bounded source income and paid expenses', async () => {
  const handler = getHandler({
    async query(sql) {
      if (sql.includes('FROM academic_years WHERE name = ?')) {
        return [[{
          startDate: new Date('2026-09-01T00:00:00.000Z'),
          endDate: new Date('2027-08-31T00:00:00.000Z'),
        }], {}];
      }
      if (sql.includes('FROM academic_year_terms term')) {
        return [[
          {
            name: 'Term 1',
            startDate: new Date('2026-09-01T00:00:00.000Z'),
            endDate: new Date('2026-12-31T00:00:00.000Z'),
          },
          {
            name: 'Term 2',
            startDate: new Date('2027-01-10T00:00:00.000Z'),
            endDate: new Date('2027-04-15T00:00:00.000Z'),
          },
        ], {}];
      }
      if (sql.includes('SELECT COALESCE(SUM(payment.amount), 0) AS total') && sql.includes('FROM budget_expense_payments')) {
        return [[{ total: '1200.00' }], {}];
      }
      if (sql.includes('FROM budget_source_expense_links source_link')) {
        return [[{ total: '0.00' }], {}];
      }
      if (sql.includes('FROM fees payment') && !sql.includes('GROUP BY date_trunc')) {
        return [[{ total: '5000.00' }], {}];
      }
      if (sql.includes('FROM school_fee_refund_reversals')) return [[{ total: '25.00' }], {}];
      if (sql.includes('FROM school_fee_refunds')) return [[{ total: '100.00' }], {}];
      if (sql.includes('SELECT budget.id, budget.budget_reference AS reference')) return [[], {}];
      if (sql.includes('GROUP BY date_trunc')) return [[], {}];
      if (sql.includes('FROM budget_manual_income')) return [[{ total: '0.00' }], {}];
      return [[], {}];
    },
  }, '/reports', 'get');
  const response = createResponse();

  await handler({
    query: { academicYear: '2026/2027', academicTerm: 'Term 2' },
    user: { role: 'accountant', sub: 8, schoolId: 4 },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.termComparison, [
    {
      term: 'Term 1', startDate: '2026-09-01', endDate: '2026-12-31',
      actualIncome: '4925.00', actualExpenses: '1200.00', selected: false,
    },
    {
      term: 'Term 2', startDate: '2027-01-10', endDate: '2027-04-15',
      actualIncome: '4925.00', actualExpenses: '1200.00', selected: true,
    },
  ]);
});

test('reports prorate an annual budget when a one-sided date filter selects only part of its period', async () => {
  const handler = getHandler({
    async query(sql) {
      if (sql.includes('SELECT budget.id, budget.budget_reference AS reference')) {
        return [[{
          id: 12, reference: 'BUD-2026-BBCCDDEEFF', title: 'Annual plan',
          academicYear: '2026/2027', academicTerm: null, department: null, duration: 'annual',
          startDate: '2026-09-01', endDate: '2027-08-31', plannedAmount: '12000.00',
          approvedAmount: '12000.00', status: 'active', financeCategory: 'Feeding',
        }], {}];
      }
      if (sql.includes('FROM budget_expense_payments payment')) return [[], {}];
      if (sql.includes('FROM budget_source_expense_links source_link')) return [[], {}];
      if (sql.includes('GROUP BY date_trunc')) return [[], {}];
      return [[], {}];
    },
  }, '/reports', 'get');
  const response = createResponse();

  await handler({
    query: { startDate: '2026-10-01' },
    user: { role: 'accountant', sub: 8, schoolId: 4 },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.totalApprovedBudget, '11000.00');
  assert.equal(response.body.categories[0].approvedBudget, '11000.00');
});

test('reports keep financial-year filters separate and intersect them with cash dates', async () => {
  const calls = [];
  const handler = getHandler({
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes('FROM budget_financial_years')) {
        return [[{ startDate: '2026-07-01', endDate: '2027-06-30' }], {}];
      }
      return [[], {}];
    },
  }, '/reports', 'get');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', sub: 8, schoolId: 4 },
    query: { financialYearId: '6', month: '2026-10' },
  }, response);

  assert.equal(response.statusCode, 200);
  const budgetQuery = calls.find(({ sql }) => sql.includes('FROM school_budgets budget'));
  assert.match(budgetQuery.sql, /budget\.financial_year_id = \?/);
  assert.deepEqual(budgetQuery.params, [4, 6, '2026-10-01', '2026-10-31']);
});

test('rejected budgets can be corrected and must be re-evaluated', async () => {
  const writes = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      writes.push({ sql, params });
      if (sql.includes('SELECT * FROM school_budgets WHERE id = ?')) {
        return [[{
          id: 12, status: 'rejected', created_by: 8, budget_reference: 'BUD-2026-ABCDEF1234',
          title: 'Old plan', planned_amount: '100.00', start_date: '2026-07-01',
          end_date: '2027-06-30', version: 1,
        }], {}];
      }
      if (sql.includes('FROM academic_years WHERE name = ?')) {
        return [[{ startDate: '2026-07-01', endDate: '2027-06-30' }], {}];
      }
      if (sql.includes('FROM budget_financial_years')) {
        return [[{ id: 2, startDate: '2026-07-01', endDate: '2027-06-30' }], {}];
      }
      if (sql.includes('FROM budget_finance_categories')) return [[{ id: 7 }], {}];
      if (sql.includes('SELECT budget_reference AS reference FROM school_budgets')) return [[], {}];
      return [{}, {}];
    },
  };
  const handler = getHandler({
    async getConnection() { return connection; },
  }, '/budgets/:id', 'patch');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', sub: 8, schoolId: 4 },
    params: { id: '12' },
    body: {
      title: 'Corrected plan', financeCategoryId: 7, financialYearId: 2,
      academicYear: '2026/2027', academicTerm: '', duration: 'annual',
      startDate: '2026-07-01', endDate: '2027-06-30',
      plannedAmount: '120.00', fundingSource: 'School Fees', description: 'Corrected.',
    },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.match(response.body.message, /Re-evaluate/);
  const update = writes.find(({ sql }) => sql.includes('UPDATE school_budgets SET title'));
  assert.match(update.sql, /status = 'evaluation_required'/);
  assert.equal(update.params.at(-2), 12);
});

test('admin approval leaves the budget pending director approval', async () => {
  const poolCalls = [];
  const connectionCalls = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      connectionCalls.push({ sql, params });
      if (sql.includes('FROM users')) return [[{ id: 4 }], {}];
      return [{ insertId: 31 }, {}];
    },
  };
  const handler = getHandler({
    async query(sql, params = []) {
      poolCalls.push({ sql, params });
      if (sql.includes('SELECT id, budget_reference AS reference, status, version')) {
        return [[{ id: 12, reference: 'BUD-2026-ABCDEF1234', status: 'pending_administrator', version: 1, createdBy: 4 }], {}];
      }
      if (sql.includes('FROM budget_evaluations')) return [[{ id: 20 }], {}];
      if (sql.includes('FROM budget_approvals')) {
        return [[{ role: 'accountant', decision: 'approved', decidedBy: 9 }], {}];
      }
      if (sql.includes('FROM users') && sql.includes('WHERE id = ?')) return [[{ id: 4 }], {}];
      return [[], {}];
    },
    async getConnection() { return connection; },
  }, '/budgets/:id/approval');
  const response = createResponse();

  await handler({
    user: { role: 'school_admin', sub: 10, schoolId: 4 },
    params: { id: '12' },
    body: { decision: 'approved' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.status, 'pending_director');
  const approvalInsert = connectionCalls.find(({ sql }) => sql.includes('INSERT INTO budget_approvals'));
  assert.equal(approvalInsert.params[4], 'school_admin');
  const statusUpdate = connectionCalls.find(({ sql }) => sql.includes('UPDATE school_budgets'));
  assert.equal(statusUpdate.params[0], 'pending_director');
});

test('director approval activates a budget only after the previous roles approved', async () => {
  const connectionCalls = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      connectionCalls.push({ sql, params });
      if (sql.includes('FROM users')) return [[{ id: 4 }], {}];
      return [{ insertId: 31 }, {}];
    },
  };
  const handler = getHandler({
    async query(sql) {
      if (sql.includes('SELECT id, budget_reference AS reference, status, version')) {
        return [[{ id: 12, reference: 'BUD-2026-ABCDEF1234', status: 'pending_director', version: 1, createdBy: 4 }], {}];
      }
      if (sql.includes('FROM budget_evaluations')) return [[{ id: 20 }], {}];
      if (sql.includes('FROM budget_approvals')) {
        return [[
          { role: 'accountant', decision: 'approved', decidedBy: 9 },
          { role: 'school_admin', decision: 'approved', decidedBy: 10 },
        ], {}];
      }
      return [[], {}];
    },
    async getConnection() { return connection; },
  }, '/budgets/:id/approval');
  const response = createResponse();

  await handler({
    user: { role: 'school_director', sub: 11, schoolId: 4 },
    params: { id: '12' },
    body: { decision: 'approved' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.status, 'active');
  assert.match(response.body.message, /accountant, administrator, and director/);
  const approvalInsert = connectionCalls.find(({ sql }) => sql.includes('INSERT INTO budget_approvals'));
  assert.equal(approvalInsert.params[4], 'school_director');
  const activateUpdate = connectionCalls.find(({ sql }) => sql.includes('UPDATE school_budgets'));
  assert.equal(activateUpdate.params[0], 'active');
});

test('budget approval rejects reuse of a prior approver', async () => {
  let connectionRequested = false;
  const handler = getHandler({
    async query(sql) {
      if (sql.includes('SELECT id, budget_reference AS reference, status, version')) {
        return [[{ id: 12, reference: 'BUD-2026-ABCDEF1234', status: 'pending_administrator', version: 1, createdBy: 4 }], {}];
      }
      if (sql.includes('FROM budget_evaluations')) return [[{ id: 20 }], {}];
      if (sql.includes('FROM budget_approvals')) {
        return [[{ role: 'accountant', decision: 'approved', decidedBy: 10 }], {}];
      }
      return [[], {}];
    },
    async getConnection() {
      connectionRequested = true;
      throw new Error('Approval by the same person must be rejected before starting a transaction.');
    },
  }, '/budgets/:id/approval');
  const response = createResponse();

  await handler({
    user: { role: 'school_admin', sub: 10, schoolId: 4 },
    params: { id: '12' },
    body: { decision: 'approved' },
  }, response);

  assert.equal(response.statusCode, 403);
  assert.match(response.body.error, /different authorized person/);
  assert.equal(connectionRequested, false);
});

test('director approval cannot skip the administrator stage', async () => {
  let connectionRequested = false;
  const handler = getHandler({
    async query(sql) {
      if (sql.includes('SELECT id, budget_reference AS reference, status, version')) {
        return [[{ id: 12, reference: 'BUD-2026-ABCDEF1234', status: 'pending_director', version: 1, createdBy: 4 }], {}];
      }
      if (sql.includes('FROM budget_evaluations')) return [[{ id: 20 }], {}];
      if (sql.includes('FROM budget_approvals')) {
        return [[{ role: 'accountant', decision: 'approved', decidedBy: 9 }], {}];
      }
      return [[], {}];
    },
    async getConnection() {
      connectionRequested = true;
      throw new Error('Director approval must not start before the administrator approval is present.');
    },
  }, '/budgets/:id/approval');
  const response = createResponse();

  await handler({
    user: { role: 'school_director', sub: 11, schoolId: 4 },
    params: { id: '12' },
    body: { decision: 'approved' },
  }, response);

  assert.equal(response.statusCode, 409);
  assert.match(response.body.error, /Previous approval stages/);
  assert.equal(connectionRequested, false);
});

test('budget detail identifies the real users who are pending the next approval', async () => {
  const calls = [];
  const handler = getHandler({
    async query(sql) {
      calls.push(sql);
      if (sql.includes('FROM school_budgets budget') && sql.includes('creator.full_name AS creator_name')) {
        return [[{ id: 2, status: 'pending_director', budget_reference: 'BUD-2026-ABCDEF1234' }], {}];
      }
      if (sql.includes('FROM users WHERE school_id = ? AND role = ? AND is_active = TRUE')) {
        return [[{ approverName: 'Director One', role: 'school_director' }], {}];
      }
      return [[], {}];
    },
  }, '/budgets/:id/detail', 'get');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', sub: 8, schoolId: 4 },
    params: { id: '2' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.pendingApprovers, [
    { approverName: 'Director One', role: 'school_director' },
  ]);
  const evaluationsQuery = calls.find((sql) => sql.includes('FROM budget_evaluations evaluation'));
  assert.match(evaluationsQuery, /SELECT evaluation\.id/);
  assert.match(evaluationsQuery, /ORDER BY evaluation\.evaluated_at DESC, evaluation\.id DESC/);
  const documentsQuery = calls.find((sql) => sql.includes('FROM budget_documents document JOIN users uploader_user'));
  assert.match(documentsQuery, /SELECT document\.id/);
  assert.match(documentsQuery, /ORDER BY document\.uploaded_at DESC, document\.id DESC/);
});

test('budget evaluation history is bounded and scoped to the authorized school', async () => {
  let evaluationQuery;
  const handler = getHandler({
    async query(sql, params) {
      if (sql.includes('FROM budget_evaluations evaluation')) {
        evaluationQuery = { sql, params };
        return [[{
          id: 8, budgetId: 2, budgetReference: 'BUD-2026-ABCDEF1234',
          budgetTitle: 'Feeding plan', version: 1, actualIncome: '50000.00',
          outstandingIncome: '10000.00', existingAllocations: '20000.00',
          commitments: '5000.00', paidExpenses: '3000.00', unpaidExpenses: '2000.00',
          proposedAmount: '15000.00', availableBefore: '30000.00',
          availableAfter: '15000.00', fundingShortfall: '0.00',
          allocationPercent: '50.00', thresholdPercent: '85.00',
          warningConfirmed: false, withinFundingLimit: true,
          evaluatedAt: '2026-10-01', evaluatedBy: 8, evaluatedByName: 'Accountant',
        }], {}];
      }
      return [[], {}];
    },
  }, '/evaluations', 'get');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', sub: 8, schoolId: 4 },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.evaluations[0].budgetReference, 'BUD-2026-ABCDEF1234');
  assert.match(evaluationQuery.sql, /evaluation\.school_id = \?/);
  assert.match(evaluationQuery.sql, /ORDER BY evaluation\.evaluated_at DESC, evaluation\.id DESC LIMIT 500/);
  assert.deepEqual(evaluationQuery.params, [4]);
});

test('budget audit history includes the real school-scoped actor name', async () => {
  let auditQuery;
  const handler = getHandler({
    async query(sql, params) {
      auditQuery = { sql, params };
      return [[{
        id: 44, recordType: 'budget', recordId: 2, reference: 'BUD-1',
        action: 'budget_approved', actorId: 8, actorName: 'Accountant User',
        actorRole: 'accountant', createdAt: '2026-10-01',
      }], {}];
    },
  }, '/audit', 'get');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', sub: 8, schoolId: 4 },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.events[0].actorName, 'Accountant User');
  assert.match(auditQuery.sql, /actor\.id = event\.actor_id AND actor\.school_id = event\.school_id/);
  assert.match(auditQuery.sql, /WHERE event\.school_id = \?/);
  assert.deepEqual(auditQuery.params, [4]);
});

test('official budget PDF is generated from a school-scoped saved record and audited', async () => {
  const auditWrites = [];
  let budgetRecordQuery;
  const handler = getHandler({
    async query(sql) {
      if (sql.includes('FROM school_budgets budget') && sql.includes('school.school_name')) {
        budgetRecordQuery = sql;
        return [[{
          id: 2, budget_reference: 'BUD-2026-ABCDEF1234', title: 'Annual plan',
          finance_category: 'Feeding', academic_year: '2026/2027', academic_term: '',
          financial_year: 'FY 2026', department: 'Operations', duration: 'annual',
          start_date: '2026-07-01', end_date: '2027-06-30', planned_amount: '120000.00',
          approved_amount: '0.00', funding_source: 'School Fees', status: 'draft',
          description: 'Food program', creator_name: 'Budget Creator', created_at: '2026-06-01',
          updated_at: '2026-06-01', school_name: 'Sample School', address: 'Kigali',
          phone: '+250700000000', email: 'school@example.test',
        }], {}];
      }
      if (sql.includes('SELECT full_name FROM users WHERE id = ? AND school_id = ?')) {
        return [[{ full_name: 'Authorized Accountant' }], {}];
      }
      if (sql.includes('INSERT INTO budget_audit_events')) auditWrites.push(sql);
      return [[], {}];
    },
  }, '/budgets/:id/document.pdf', 'get');
  const response = createResponse();

  await handler({
    protocol: 'https',
    get: () => 'school.example.test',
    user: { role: 'accountant', sub: 8, schoolId: 4 },
    params: { id: '2' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['Content-Type'], 'application/pdf');
  assert.equal(response.headers['Content-Disposition'], 'attachment; filename="BUD-2026-ABCDEF1234.pdf"');
  assert.equal(response.body.subarray(0, 5).toString(), '%PDF-');
  assert.match(response.body.toString('latin1'), /\/Subtype \/Image/);
  assert.match(budgetRecordQuery, /school\.logo_url/);
  assert.equal(auditWrites.length, 1);
});

test('official expense PDF includes saved expense and payment data and is audited', async () => {
  const auditWrites = [];
  const handler = getHandler({
    async query(sql) {
      if (sql.includes('FROM budget_expenses expense') && sql.includes('school.school_name')) {
        return [[{
          id: 3, expense_reference: 'EXP-2026-1234567890', budget_reference: 'BUD-2026-ABCDEF1234',
          title: 'Rice purchase', finance_category: 'Feeding', academic_year: '2026/2027',
          academic_term: 'Term 1', department: 'Catering', expense_date: '2026-10-10',
          supplier_or_beneficiary: 'Market Supplier', requested_amount: '15000.00',
          approved_amount: '15000.00', status: 'paid', description: 'Rice for students',
          creator_name: 'Budget Creator', approver_name: 'School Director',
          created_at: '2026-10-09', updated_at: '2026-10-10', school_name: 'Sample School',
          address: 'Kigali', phone: '+250700000000', email: 'school@example.test',
        }], {}];
      }
      if (sql.includes('SELECT full_name FROM users WHERE id = ? AND school_id = ?')) {
        return [[{ full_name: 'Authorized Accountant' }]];
      }
      if (sql.includes('FROM budget_expense_approvals')) {
        return [[{ decision: 'approved', comments: 'Verified', approverName: 'School Director' }]];
      }
      if (sql.includes('FROM budget_expense_payments')) {
        return [[{ reference: 'PAY-2026-ABC', amount: '15000.00', method: 'cash', paidBy: 'Cashier' }]];
      }
      if (sql.includes('INSERT INTO budget_audit_events')) auditWrites.push(sql);
      return [[], {}];
    },
  }, '/expenses/:id/document.pdf', 'get');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', sub: 8, schoolId: 4 },
    params: { id: '3' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['Content-Type'], 'application/pdf');
  assert.equal(response.headers['Content-Disposition'], 'attachment; filename="EXP-2026-1234567890.pdf"');
  assert.equal(response.body.subarray(0, 5).toString(), '%PDF-');
  assert.match(response.body.toString('latin1'), /\/Subtype \/Image/);
  assert.equal(auditWrites.length, 1);
});

test('official payment PDF includes the linked expense and reversal status and is audited', async () => {
  const auditWrites = [];
  let paymentRecordQuery;
  const handler = getHandler({
    async query(sql, params) {
      if (sql.includes('FROM budget_expense_payments payment') && sql.includes('school.school_name')) {
        paymentRecordQuery = { sql, params };
        return [[{
          id: 12, payment_reference: 'PAY-2026-ABC123', amount: '15000.00',
          payment_method: 'bank_transfer', paid_at: '2026-10-11 09:30:00',
          expense_reference: 'EXP-2026-1234567890', expense_title: 'Rice purchase',
          requested_amount: '15000.00', approved_amount: '15000.00',
          expense_status: 'paid', budget_reference: 'BUD-2026-ABCDEF1234',
          budget_title: 'Feeding plan', academic_year: '2026/2027',
          academic_term: 'Term 1', department: 'Catering',
          finance_category: 'Feeding', payer_name: 'Cashier User',
          reversal_reason: 'Duplicate entry', reversed_at: '2026-10-12 10:00:00',
          reversed_by: 'Finance Manager', school_name: 'Sample School',
          address: 'Kigali', phone: '+250700000000', email: 'school@example.test',
        }], {}];
      }
      if (sql.includes('SELECT full_name FROM users WHERE id = ? AND school_id = ?')) {
        return [[{ full_name: 'Authorized Accountant' }], {}];
      }
      if (sql.includes('INSERT INTO budget_audit_events')) auditWrites.push({ sql, params });
      return [[], {}];
    },
  }, '/payments/:id/document.pdf', 'get');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', sub: 8, schoolId: 4 },
    params: { id: '12' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['Content-Type'], 'application/pdf');
  assert.equal(response.headers['Content-Disposition'], 'attachment; filename="PAY-2026-ABC123.pdf"');
  assert.equal(response.body.subarray(0, 5).toString(), '%PDF-');
  assert.match(paymentRecordQuery.sql, /payment\.school_id = \?/);
  assert.deepEqual(paymentRecordQuery.params, [12, 4]);
  assert.equal(auditWrites.length, 1);
  assert.equal(auditWrites[0].params[1], 'expense_payment');
  assert.equal(auditWrites[0].params[4], 'official_pdf_generated');
});

test('payment PDF filenames cannot inject response headers', async () => {
  const handler = getHandler({
    async query(sql) {
      if (sql.includes('FROM budget_expense_payments payment') && sql.includes('school.school_name')) {
        return [[{
          id: 12, payment_reference: 'PAY-2026\r\nX-Injected: yes', amount: '1.00',
          payment_method: 'cash', paid_at: '2026-10-11', expense_reference: 'EXP-1',
          expense_title: 'Expense', requested_amount: '1.00', approved_amount: '1.00',
          expense_status: 'paid', budget_reference: 'BUD-1', budget_title: 'Budget',
          academic_year: '2026/2027', academic_term: '', department: '',
          finance_category: 'Operations', payer_name: 'Cashier', school_name: 'Sample School',
        }], {}];
      }
      if (sql.includes('SELECT full_name FROM users WHERE id = ? AND school_id = ?')) {
        return [[{ full_name: 'Authorized Accountant' }], {}];
      }
      return [[], {}];
    },
  }, '/payments/:id/document.pdf', 'get');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', sub: 8, schoolId: 4 },
    params: { id: '12' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['Content-Disposition'], 'attachment; filename="PAY-2026__X-Injected__yes.pdf"');
});

test('payment receipt QR verification is scoped to the current school', async () => {
  const queries = [];
  const handler = getHandler({
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('FROM budget_expense_payments payment')) {
        return [[{ reference: 'PAY-2026-ABC123', status: 'reversed', updatedAt: '2026-10-12' }], {}];
      }
      return [[], {}];
    },
  }, '/verify/:reference', 'get');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', sub: 8, schoolId: 4 },
    params: { reference: 'PAY-2026-ABC123' },
  }, response);

  assert.deepEqual(response.body, {
    type: 'payment', reference: 'PAY-2026-ABC123', status: 'reversed',
    updatedAt: '2026-10-12', verified: true,
  });
  assert.deepEqual(queries[2].params, [4, 'PAY-2026-ABC123']);
});

test('official budget revision PDF includes the proposal, reason, approvals and audit', async () => {
  const auditWrites = [];
  let revisionRecordQuery;
  const handler = getHandler({
    async query(sql, params) {
      if (sql.includes('FROM budget_revisions revision') && sql.includes('school.school_name')) {
        revisionRecordQuery = { sql, params };
        return [[{
          id: 21, revision_number: 2, base_version: 3,
          proposed_title: 'Expanded feeding plan', proposed_planned_amount: '18000.00',
          proposed_start_date: '2026-10-01', proposed_end_date: '2027-06-30',
          proposed_description: 'Updated supplier prices', actual_income: '50000.00',
          existing_allocations: '20000.00', available_funding: '30000.00',
          allocation_percent: '60.00', threshold_percent: '85.00',
          warning_confirmed: false, reason: 'Increased food costs',
          status: 'pending_director', created_at: '2026-09-20',
          decided_at: null, budget_reference: 'BUD-2026-ABCDEF1234',
          current_title: 'Feeding plan', current_planned_amount: '15000.00',
          current_version: 3, academic_year: '2026/2027', academic_term: 'Term 1',
          department: 'Catering', duration: 'annual', funding_source: 'School Fees',
          finance_category: 'Feeding', requester_name: 'Budget Creator',
          school_name: 'Sample School', address: 'Kigali', phone: '+250700000000',
          email: 'school@example.test',
        }], {}];
      }
      if (sql.includes('FROM budget_revision_approvals approval')) {
        return [[{
          role: 'accountant', decision: 'approved', comments: 'Reviewed',
          decidedAt: '2026-09-21', approverName: 'Accountant User',
        }], {}];
      }
      if (sql.includes('FROM budget_documents WHERE school_id = ? AND revision_id = ?')) {
        return [[{ originalName: 'supplier-quote.pdf', mimeType: 'application/pdf', fileSize: 1024 }], {}];
      }
      if (sql.includes('SELECT full_name FROM users WHERE id = ? AND school_id = ?')) {
        return [[{ full_name: 'Authorized Accountant' }], {}];
      }
      if (sql.includes('INSERT INTO budget_audit_events')) auditWrites.push({ sql, params });
      return [[], {}];
    },
  }, '/revisions/:id/document.pdf', 'get');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', sub: 8, schoolId: 4 },
    params: { id: '21' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['Content-Type'], 'application/pdf');
  assert.equal(response.headers['Content-Disposition'], 'attachment; filename="BUD-2026-ABCDEF1234-R2.pdf"');
  assert.equal(response.body.subarray(0, 5).toString(), '%PDF-');
  assert.match(revisionRecordQuery.sql, /revision\.school_id = \?/);
  assert.deepEqual(revisionRecordQuery.params, [21, 4]);
  assert.equal(auditWrites.length, 1);
  assert.equal(auditWrites[0].params[1], 'budget_revision');
  assert.equal(auditWrites[0].params[4], 'official_pdf_generated');
});

test('budget revision QR verification returns its version and school-scoped status', async () => {
  const queries = [];
  const handler = getHandler({
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('FROM budget_revisions revision')) {
        return [[{
          reference: 'BUD-2026-ABCDEF1234-R2', status: 'approved',
          version: 2, baseVersion: 3, updatedAt: '2026-09-20',
        }], {}];
      }
      return [[], {}];
    },
  }, '/verify/:reference', 'get');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', sub: 8, schoolId: 4 },
    params: { reference: 'BUD-2026-ABCDEF1234-R2' },
  }, response);

  assert.deepEqual(response.body, {
    type: 'budget_revision', reference: 'BUD-2026-ABCDEF1234-R2',
    status: 'approved', version: 2, baseVersion: 3,
    updatedAt: '2026-09-20', verified: true,
  });
  assert.deepEqual(queries[3].params, [4, 'BUD-2026-ABCDEF1234-R2']);
});

test('notification retry queues only the current recipient school’s failed channels', async () => {
  let update;
  const handler = getHandler({
    async query(sql, params) {
      assert.match(sql, /channel IN \('email', 'whatsapp'\) AND status = 'failed'/);
      update = { sql, params };
      return [[{ id: 87, channel: 'whatsapp' }], {}];
    },
  }, '/notifications/:id/retry', 'post', async () => ({}));
  const response = createResponse();

  await handler({
    user: { role: 'school_admin', sub: 12, schoolId: 4 },
    params: { id: '22' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.queued, ['whatsapp']);
  assert.deepEqual(update.params, [22, 4, 12]);
});

test('notification history returns per-channel delivery status and attempt counts', async () => {
  const handler = getHandler({
    async query(sql, params) {
      assert.match(sql, /email\.attempt_count AS emailAttempts/);
      assert.match(sql, /whatsapp\.attempt_count AS whatsappAttempts/);
      assert.match(sql, /notice\.channel = 'in_app'/);
      assert.deepEqual(params, [4, 12]);
      return [[{
        id: 22, status: 'delivered', emailStatus: 'sent', emailAttempts: 1,
        whatsappStatus: 'failed', whatsappAttempts: 2,
      }], {}];
    },
  }, '/notifications', 'get');
  const response = createResponse();

  await handler({ user: { role: 'school_admin', sub: 12, schoolId: 4 } }, response);

  assert.equal(response.body.notifications[0].emailStatus, 'sent');
  assert.equal(response.body.notifications[0].whatsappStatus, 'failed');
  assert.equal(response.body.notifications[0].whatsappAttempts, 2);
});

test('notification retry clearly reports when external delivery is not configured', async () => {
  let queried = false;
  const handler = getHandler({
    async query() {
      queried = true;
      return [[], {}];
    },
  }, '/notifications/:id/retry');
  const response = createResponse();

  await handler({
    user: { role: 'school_admin', sub: 12, schoolId: 4 },
    params: { id: '22' },
  }, response);

  assert.equal(response.statusCode, 503);
  assert.match(response.body.error, /not configured/);
  assert.equal(queried, false);
});

test('feeding source expense linking preserves the source reference and writes an audit event', async () => {
  const writes = [];
  const notificationRows = [];
  let feedingExpenses = '85000.00';
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      writes.push({ sql, params });
      if (sql.includes('AS approvedExpenses')) {
        return [[{
          reference: 'BUD-2026-FEEDING', approvedAmount: '100000.00', threshold: '85.00',
          approvedExpenses: '0.00', feedingExpenses, financeExpenses: '0.00',
        }], {}];
      }
      if (sql.includes('FROM school_budgets budget')) {
        return [[{
          id: 9, reference: 'BUD-2026-FEEDING', startDate: '2026-01-01',
          endDate: '2026-12-31', categoryId: 4,
        }], {}];
      }
      if (sql.includes('FROM feeding_expenses expense')) {
        return [[{
          id: Number(params[0]), occurredAt: '2026-06-12', amount: '12500.00',
          reference: `FOOD-INV-${params[0]}`, description: 'Rice purchase',
        }], {}];
      }
      if (sql.includes('FROM budget_notifications')) {
        return [notificationRows.filter((notice) => notice[0] === params[0]
          && notice[1] === params[1] && notice[2] === params[2]
          && notice[3] === params[3]).map((notice) => ({ id: notice[4] })), {}];
      }
      if (sql.includes('SELECT id FROM users')) return [[{ id: 8 }], {}];
      if (sql.includes('FROM budget_source_expense_links')) return [[], {}];
      if (sql.includes('INSERT INTO budget_source_expense_links')) return [{ insertId: 24 }, []];
      if (sql.includes('INSERT INTO budget_notifications')) {
        notificationRows.push([params[0], params[1], params[3], params[5], writes.length]);
        return [{ insertId: writes.length }, {}];
      }
      return [{ insertId: 25 }, []];
    },
  };
  const handler = getHandler({
    async getConnection() { return connection; },
  }, '/source-expenses/:id/link');
  const request = {
    user: { role: 'accountant', sub: 8, schoolId: 4 },
    body: { budgetId: 9 },
  };
  const response = createResponse();
  request.params = { id: '16' };
  await handler(request, response);

  assert.equal(response.statusCode, 201);
  assert.match(response.body.message, /stock movement was not counted/);
  const linkWrite = writes.find(({ sql }) => sql.includes('INSERT INTO budget_source_expense_links'));
  assert.deepEqual(linkWrite.params, [4, 9, 16, 8]);
  const auditWrite = writes.find(({ sql }) => sql.includes('INSERT INTO budget_audit_events'));
  assert.equal(auditWrite.params[2], 24);
  assert.equal(writes.filter(({ sql, params }) => sql.includes('INSERT INTO budget_notifications')
    && params[5] === 'budget_approaching_limit').length, 1);

  const secondResponse = createResponse();
  request.params = { id: '17' };
  feedingExpenses = '90000.00';
  await handler(request, secondResponse);
  assert.equal(secondResponse.statusCode, 201);
  assert.equal(writes.filter(({ sql, params }) => sql.includes('INSERT INTO budget_notifications')
    && params[5] === 'budget_approaching_limit').length, 1);
  assert.equal(writes.filter(({ sql, params }) => sql.includes('INSERT INTO budget_notifications')
    && params[5] === 'budget_threshold_exceeded').length, 1);

  const thirdResponse = createResponse();
  request.params = { id: '18' };
  feedingExpenses = '110000.00';
  await handler(request, thirdResponse);
  assert.equal(thirdResponse.statusCode, 201);
  assert.equal(writes.filter(({ sql, params }) => sql.includes('INSERT INTO budget_notifications')
    && params[5] === 'budget_limit_exceeded').length, 1);
});

test('finance source expense linking requires duplicate confirmation and remains school scoped', async () => {
  const writes = [];
  let duplicate = false;
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      writes.push({ sql, params });
      if (sql.includes('AS approvedExpenses')) {
        return [[{
          reference: 'BUD-2026-OFFICE', approvedAmount: '100000.00', threshold: '85.00',
          approvedExpenses: '0.00', feedingExpenses: '0.00', financeExpenses: '0.00',
        }], {}];
      }
      if (sql.includes('FROM school_budgets budget')) {
        return [[{
          id: 21, reference: 'BUD-2026-OFFICE',
          startDate: '2026-01-01', endDate: '2026-12-31',
        }], {}];
      }
      if (sql.includes('FROM expenses WHERE id = ?')) {
        return [[{
          id: 31, category: 'Office supplies', description: 'Paper and pens',
          amount: '2500.00', occurredAt: '2026-06-12',
        }], {}];
      }
      if (sql.includes('UNION ALL')) return [duplicate ? [{ source: 'feeding' }] : [], {}];
      if (sql.includes('SELECT id FROM budget_finance_expense_links')) return [[], {}];
      if (sql.includes('INSERT INTO budget_finance_expense_links')) return [{ insertId: 41 }, []];
      return [{ insertId: 42 }, []];
    },
  };
  let connectionRequested = false;
  const handler = getHandler({
    async getConnection() {
      connectionRequested = true;
      return connection;
    },
  }, '/finance-expenses/:id/link');
  const request = {
    params: { id: '31' },
    user: { role: 'accountant', sub: 8, schoolId: 4 },
    body: { budgetId: 21 },
  };
  const missingConfirmation = createResponse();
  await handler(request, missingConfirmation);
  assert.equal(missingConfirmation.statusCode, 400);
  assert.equal(connectionRequested, false);

  request.body.confirmNoDuplicate = true;
  const response = createResponse();
  await handler(request, response);
  assert.equal(response.statusCode, 201);
  const linkWrite = writes.find(({ sql }) => sql.includes('INSERT INTO budget_finance_expense_links'));
  assert.deepEqual(linkWrite.params, [4, 21, 31, 8]);
  const duplicateCheck = writes.find(({ sql }) => sql.includes('UNION ALL'));
  assert.equal(duplicateCheck.params[0], 4);
  assert.equal(duplicateCheck.params[5], 4);
  const auditWrite = writes.find(({ sql }) => sql.includes('INSERT INTO budget_audit_events'));
  assert.equal(auditWrite.params[2], 41);

  duplicate = true;
  const duplicateResponse = createResponse();
  request.params = { id: '32' };
  await handler(request, duplicateResponse);
  assert.equal(duplicateResponse.statusCode, 409);
  assert.match(duplicateResponse.body.error, /matching feeding expense/);
  assert.equal(writes.filter(({ sql }) => sql.includes('INSERT INTO budget_finance_expense_links')).length, 1);
});
