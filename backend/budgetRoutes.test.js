const assert = require('node:assert/strict');
const test = require('node:test');
const { createBudgetRouter, cents, amountString, validDate } = require('./budgetRoutes');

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

test('budget amounts are parsed exactly to cents', () => {
  assert.equal(cents('1234.50'), 123450);
  assert.equal(cents('1234.5'), 123450);
  assert.equal(cents('12.345'), null);
  assert.equal(amountString(123450), '1234.50');
});

test('budget dates reject impossible calendar days', () => {
  assert.equal(validDate('2024-02-29'), true);
  assert.equal(validDate('2025-02-29'), false);
  assert.equal(validDate('2026-04-31'), false);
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
      if (sql.includes('SELECT id FROM budget_finance_categories')) return [[{ id: 7 }]];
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
  assert.match(calls.find(({ sql }) => sql.includes('FROM budget_financial_years')).sql, /start_date::text/);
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

test('budget creation explains when the financial year does not cover its dates', async () => {
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql) {
      if (sql.includes('FROM academic_years WHERE name = ?')) {
        return [[{ startDate: '2026-07-01', endDate: '2027-06-30' }], {}];
      }
      if (sql.includes('FROM budget_financial_years')) return [[], {}];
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
      academicYear: '2026/2027', academicTerm: 'Term 1', duration: 'annual',
      startDate: '2026-07-01', endDate: '2027-06-30', plannedAmount: '150000',
      fundingSource: 'School Fees',
    },
  }, response);

  assert.equal(response.statusCode, 400);
  assert.match(response.body.error, /financial year.*match the selected academic year dates/);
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
        return [[{ id: 3, reference: 'BUD-2026-ABCDEF1234', status: 'active', approvedAmount: '1000.00' }], {}];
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

test('pending expense requests reserve budget atomically', async () => {
  const queries = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes('FROM school_budgets WHERE id = ? AND school_id = ? FOR UPDATE')) {
        return [[{ id: 3, reference: 'BUD-2026-ABCDEF1234', status: 'active', approvedAmount: '1000.00' }], {}];
      }
      if (sql.includes('AS reserved')) return [[{ reserved: '900.00' }], {}];
      return [{ insertId: 8 }, {}];
    },
  };
  const handler = getHandler({
    async getConnection() { return connection; },
  }, '/expenses');
  const response = createResponse();
  await handler({
    user: { role: 'school_admin', sub: 12, schoolId: 4 },
    body: { budgetId: 3, title: 'Books', requestedAmount: '150.00', expenseDate: '2026-10-01' },
  }, response);

  assert.equal(response.statusCode, 409);
  assert.match(response.body.error, /remaining budget of 100\.00 RWF by 50\.00 RWF/);
  assert.equal(queries.some(({ sql }) => sql.includes('INSERT INTO budget_expenses')), false);
  assert.equal(queries.some(({ sql }) => sql.includes('pg_advisory_xact_lock')), true);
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

test('expense cancellation is limited to pending requests and records its reason', async () => {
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
    user: { role: 'accountant', sub: 8, schoolId: 4 },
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
          occurredAt: '2026-10-01', studentId: 7, studentName: 'Test Student',
          academicYear: '2026/2027', categoryId: 5, category: 'School Fees',
          sourceModule: 'school_fees',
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
  assert.equal(response.body.transactions[0].reference, 'FEE-19');
  const sourceQuery = calls.find(({ sql }) => sql.includes('FROM fees payment'));
  assert.match(sourceQuery.sql, /JOIN students student ON student\.id = payment\.student_id/);
  assert.match(sourceQuery.sql, /student\.school_id = \?/);
  assert.deepEqual(sourceQuery.params, [5, 4]);
  assert.equal(calls.some(({ sql }) => sql.includes('INSERT INTO fees')), false);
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
      if (sql.includes('FROM budget_expense_payments payment')) return [[], {}];
      if (sql.includes('FROM budget_source_expense_links source_link')) return [[], {}];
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
    month: '2026-10', actualExpenses: '0.00', actualIncome: '7000.00',
  }]);
  assert.deepEqual(response.body.categories, [{
    category: 'School Fees', approvedBudget: '1000.00', actualPaid: '0.00',
    variance: '1000.00', variancePercent: '100.00',
  }]);
  assert.equal(response.body.totalApprovedBudget, '1000.00');
  assert.deepEqual(response.body.statusCounts, { active: 1 });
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
      actualIncome: '5000.00', actualExpenses: '1200.00', selected: false,
    },
    {
      term: 'Term 2', startDate: '2027-01-10', endDate: '2027-04-15',
      actualIncome: '5000.00', actualExpenses: '1200.00', selected: true,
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

test('admin completes the second and final budget approval after the accountant', async () => {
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
      if (sql.includes('FROM budget_approvals')) return [[{ decidedBy: 9 }], {}];
      if (sql.includes('FROM users') && sql.includes('WHERE id = ?')) return [[{ id: 4 }], {}];
      return [[], {}];
    },
    async getConnection() { return connection; },
  }, '/budgets/:id/approval');
  const response = createResponse();

  await handler({
    user: { role: 'admin', sub: 10, schoolId: 4 },
    params: { id: '12' },
    body: { decision: 'approved' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.status, 'active');
  assert.match(response.body.message, /accountant and admin/);
  const approvalInsert = connectionCalls.find(({ sql }) => sql.includes('INSERT INTO budget_approvals'));
  assert.equal(approvalInsert.params[4], 'school_admin');
  const activateUpdate = connectionCalls.find(({ sql }) => sql.includes('UPDATE school_budgets'));
  assert.equal(activateUpdate.params[0], 'active');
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

test('official budget PDF is generated from a school-scoped saved record and audited', async () => {
  const auditWrites = [];
  const handler = getHandler({
    async query(sql) {
      if (sql.includes('FROM school_budgets budget') && sql.includes('school.school_name')) {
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
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      writes.push({ sql, params });
      if (sql.includes('FROM school_budgets budget')) {
        return [[{
          id: 9, reference: 'BUD-2026-FEEDING', startDate: '2026-01-01',
          endDate: '2026-12-31', categoryId: 4,
        }], {}];
      }
      if (sql.includes('FROM feeding_expenses expense')) {
        return [[{
          id: 16, occurredAt: '2026-06-12', amount: '12500.00',
          reference: 'FOOD-INV-16', description: 'Rice purchase',
        }], {}];
      }
      if (sql.includes('FROM budget_source_expense_links')) return [[], {}];
      if (sql.includes('INSERT INTO budget_source_expense_links')) return [{ insertId: 24 }, []];
      return [{ insertId: 25 }, []];
    },
  };
  const handler = getHandler({
    async getConnection() { return connection; },
  }, '/source-expenses/:id/link');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', sub: 8, schoolId: 4 },
    params: { id: '16' }, body: { budgetId: 9 },
  }, response);

  assert.equal(response.statusCode, 201);
  assert.match(response.body.message, /stock movement was not counted/);
  const linkWrite = writes.find(({ sql }) => sql.includes('INSERT INTO budget_source_expense_links'));
  assert.deepEqual(linkWrite.params, [4, 9, 16, 8]);
  const auditWrite = writes.find(({ sql }) => sql.includes('INSERT INTO budget_audit_events'));
  assert.equal(auditWrite.params[2], 24);
});
