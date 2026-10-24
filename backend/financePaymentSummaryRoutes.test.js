const assert = require('node:assert/strict');
const test = require('node:test');
const { createFinancePaymentSummaryRouter } = require('./financePaymentSummaryRoutes');

function getSummaryHandler(
  pool,
  getEffectiveSchoolId = (user) => user.schoolId,
  isPlatformAdminRole = () => false,
) {
  const router = createFinancePaymentSummaryRouter({
    pool,
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    getEffectiveSchoolId,
    isPlatformAdminRole,
  });
  return router.stack.find((layer) => layer.route?.path === '/').route.stack.at(-1).handle;
}

function createResponse() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('payment summary is scoped to the school and aggregates all finance categories and trends', async () => {
  const queries = [];
  const handler = getSummaryHandler({
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('periods AS')) {
        return [[
          { granularity: 'day', periodStart: '2026-10-19', amount: '15' },
          { granularity: 'week', periodStart: '2026-10-12', amount: '45' },
        ]];
      }
      return [[
        { category: 'School Fees', today: '100', week: '200', month: '300', total: '400' },
        { category: 'Transport', today: '50', week: '60', month: '70', total: '80' },
      ]];
    },
  });
  const response = createResponse();

  await handler({ user: { schoolId: 7 } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.scope, 'school');
  assert.equal(queries.length, 2);
  assert.deepEqual(queries.map(({ params }) => params), [[7, 7, 7, 7, 7], [7, 7, 7, 7, 7]]);
  for (const table of [
    'fees',
    'feeding_finance_payments',
    'transport_finance_payments',
    'uniform_finance_payments',
    'material_finance_payments',
  ]) {
    assert.match(queries[0].sql, new RegExp(table));
  }
  assert.match(queries[0].sql, /DATE_TRUNC\('week', CURRENT_DATE\)/);
  assert.match(queries[0].sql, /DATE_TRUNC\('month', CURRENT_DATE\)/);
  assert.deepEqual(response.body.summary, { today: 150, week: 260, month: 370, total: 480 });
  assert.equal(response.body.categories[0].total, 400);
  assert.deepEqual(response.body.trends, {
    days: [{ periodStart: '2026-10-19', amount: 15 }],
    weeks: [{ periodStart: '2026-10-12', amount: 45 }],
  });
  assert.match(queries[1].sql, /generate_series/);
  assert.match(queries[1].sql, /INTERVAL '11 weeks'/);
  assert.match(queries[1].sql, /school_id\s*=\s*\?/);
});

test('super admin payment summary includes payments across all schools', async () => {
  const queries = [];
  const handler = getSummaryHandler({
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('periods AS')) {
        return [[{ granularity: 'day', periodStart: '2026-10-21', amount: '25' }]];
      }
      return [[{ category: 'School Fees', today: '100', week: '200', month: '300', total: '400' }]];
    },
  }, () => null, (role) => role === 'super_admin');
  const response = createResponse();

  await handler({ user: { role: 'super_admin' } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.scope, 'all_schools');
  assert.equal(queries.length, 2);
  assert.deepEqual(queries.map(({ params }) => params), [[], []]);
  assert.doesNotMatch(queries[0].sql, /school_id\s*=\s*\?/);
  assert.doesNotMatch(queries[1].sql, /school_id\s*=\s*\?/);
  assert.deepEqual(response.body.trends.days, [{ periodStart: '2026-10-21', amount: 25 }]);
});

test('payment summary requires a school assignment', async () => {
  const handler = getSummaryHandler({
    async query() {
      assert.fail('Should not query payments without a school assignment');
    },
  }, () => null);
  const response = createResponse();

  await handler({ user: {} }, response);

  assert.equal(response.statusCode, 403);
  assert.equal(response.body.error, 'Your account must be assigned to a school.');
});
