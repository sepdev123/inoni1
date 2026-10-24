const assert = require('node:assert/strict');
const test = require('node:test');
const { createFeedingRouter } = require('./feedingRoutes');

test('parent feeding overview returns only linked children with expected fees and payment balances', async () => {
  const queries = [];
  const pool = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes('FROM parent_students ps')) {
        return [[{
          studentId: 17,
          studentName: 'Aline Example',
          className: 'P3',
          expected: '65000',
          paid: '20000',
          unpaid: '45000',
          overdue: '10000',
          futureUse: '0',
          academicYear: '2026/2027',
        }]];
      }
      if (sql.includes('FROM feeding_records fr')) return [[]];
      if (sql.includes('FROM feeding_meal_plans')) return [[]];
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  const router = createFeedingRouter({
    pool,
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    runWithSchoolContext: (_context, callback) => callback(),
  });
  const route = router.stack.find((layer) => layer.route?.path === '/parent').route;
  const handler = route.stack.at(-1).handle;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await handler({
    user: { role: 'parent', sub: 9, schoolId: 4 },
    query: { from: '2026-10-01', to: '2026-10-07' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.children, [{
    studentId: 17,
    studentName: 'Aline Example',
    className: 'P3',
    expected: '65000',
    paid: '20000',
    unpaid: '45000',
    overdue: '10000',
    futureUse: '0',
    academicYear: '2026/2027',
  }]);
  const childrenQuery = queries.find(({ sql }) => sql.includes('FROM parent_students ps'));
  assert.equal(childrenQuery.params[0], childrenQuery.params[1]);
  assert.match(childrenQuery.params[0], /^\d{4}\/\d{4}$/);
  assert.equal(childrenQuery.params[2], 9);
  assert.match(childrenQuery.sql, /feeding_finance_student_settings/);
  assert.match(childrenQuery.sql, /feeding_finance_settings/);
  assert.match(childrenQuery.sql, /feeding_finance_invoices/);
  assert.match(childrenQuery.sql, /feeding_finance_payments/);
  assert.match(childrenQuery.sql, /overdue_total/);
  assert.match(childrenQuery.sql, /due_date < CURRENT_DATE/);
  assert.match(childrenQuery.sql, /WHERE ps\.parent_id = \?/);
});
