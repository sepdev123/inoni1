const assert = require('node:assert/strict');
const test = require('node:test');
const express = require('express');
const { createPocketMoneyRouter, exceedsMonthlyLimit, integerAmount } = require('./pocketMoneyRoutes');

test('student pocket money amounts are positive bounded whole RWF values', () => {
  assert.equal(integerAmount(1), 1);
  assert.equal(integerAmount('2500'), 2500);
  assert.equal(integerAmount(100_000_000), 100_000_000);
  assert.equal(integerAmount(0), null);
  assert.equal(integerAmount(-1), null);
  assert.equal(integerAmount(1.5), null);
  assert.equal(integerAmount('not-money'), null);
  assert.equal(integerAmount(100_000_001), null);
});

test('monthly withdrawal limits require approval only when the request exceeds the remaining limit', () => {
  assert.equal(exceedsMonthlyLimit(5000, 2500, 2500), false);
  assert.equal(exceedsMonthlyLimit(5000, 2500, 2501), true);
  assert.equal(exceedsMonthlyLimit(5000, 0, 5000), false);
  assert.equal(exceedsMonthlyLimit(null, 500000, 1), false);
});

test('student pocket money routes reject unauthorized and invalid withdrawal requests before database access', async (t) => {
  let queryCount = 0;
  const pool = {
    async query() {
      queryCount += 1;
      throw new Error('The invalid request must not reach the database.');
    },
  };
  const app = express();
  app.use(express.json());
  app.use('/api/pocket-money', createPocketMoneyRouter({
    pool,
    requireAuth: (req, _res, next) => {
      req.user = { sub: 18, role: req.header('x-role') || 'accountant', schoolId: 4 };
      next();
    },
    authorize: (...roles) => (req, res, next) => (
      roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Forbidden.' })
    ),
    runWithSchoolContext: (_context, callback) => callback(),
    sendNotificationToUser: async () => undefined,
  }));
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const url = `http://127.0.0.1:${server.address().port}/api/pocket-money`;

  const unauthorized = await fetch(`${url}/withdrawals`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-role': 'student' },
    body: JSON.stringify({ admissionNumber: 'A-1', amount: 100, reason: 'School item' }),
  });
  assert.equal(unauthorized.status, 403);

  const invalidAmount = await fetch(`${url}/withdrawals`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ admissionNumber: 'A-1', amount: 1.25, reason: 'School item' }),
  });
  assert.equal(invalidAmount.status, 400);
  assert.equal(queryCount, 0);
});

test('super admins see pocket money across schools even when their account has a school id', async (t) => {
  const queries = [];
  let context;
  const app = express();
  app.use('/api/pocket-money', createPocketMoneyRouter({
    pool: {
      async query(sql, values = []) {
        queries.push({ sql, values });
        return [[], {}];
      },
    },
    requireAuth: (req, _res, next) => {
      req.user = { sub: 5, role: 'super_admin', schoolId: 4 };
      next();
    },
    authorize: () => (_req, _res, next) => next(),
    runWithSchoolContext: (nextContext, callback) => {
      context = nextContext;
      return callback();
    },
    sendNotificationToUser: async () => undefined,
  }));
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/pocket-money/overview`);

  assert.equal(response.status, 200);
  assert.equal(context.platformAdmin, true);
  assert.equal(context.schoolId, undefined);
  assert.ok(queries.some(({ sql }) => sql.includes('GROUP BY school.id, school.school_name')));
  assert.ok(queries.some(({ sql }) => sql.includes('WHERE school.status = \'active\'')));
  assert.ok(queries.every(({ sql }) => !sql.includes('WHERE school.id = ?')));
});
