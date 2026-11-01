const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createSchoolSettlementAccountRouter,
  createSchoolSettlementRouter,
  validDate,
} = require('./schoolSettlementRoutes');

function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function findHandler(router, routePath, method) {
  const layer = router.stack.find((item) => item.route?.path === routePath && item.route.methods[method]);
  return layer.route.stack.at(-1).handle;
}

test('settlement periods accept real ISO dates only', () => {
  assert.equal(validDate('2026-10-27'), true);
  assert.equal(validDate('2026-02-30'), false);
  assert.equal(validDate('27-10-2026'), false);
});

test('settings reject combined fees above the full collection amount', async () => {
  const router = createSchoolSettlementRouter({});
  const result = response();
  await findHandler(router, '/schools/:schoolId/settings', 'put')({
    params: { schoolId: '4' },
    body: { frequency: 'weekly', platformFeeBps: 7000, providerFeeBps: 4000 },
    user: { sub: 8 },
  }, result);
  assert.equal(result.statusCode, 400);
});

test('settlement confirmation requires a provider reference for successful payouts', async () => {
  const router = createSchoolSettlementRouter({});
  const result = response();
  await findHandler(router, '/:settlementId/confirm', 'patch')({
    params: { settlementId: '15' },
    body: { status: 'succeeded', payoutReference: '' },
    user: { sub: 8 },
  }, result);
  assert.equal(result.statusCode, 400);
});

test('settlement preparation rejects invalid period values before opening a transaction', async () => {
  const router = createSchoolSettlementRouter({});
  const result = response();
  await findHandler(router, '/schools/:schoolId/settlements', 'post')({
    params: { schoolId: '4' },
    body: { periodStart: '2026-10-28', periodEnd: '2026-10-27' },
    user: { sub: 8 },
  }, result);
  assert.equal(result.statusCode, 400);
});

test('account registration rejects an unmasked bank number', async () => {
  const router = createSchoolSettlementRouter({});
  const result = response();
  await findHandler(router, '/schools/:schoolId/accounts', 'post')({
    params: { schoolId: '4' },
    body: {
      providerName: 'Bank',
      accountHolderName: 'School',
      providerAccountReference: 'provider-token-123',
      maskedAccount: '123456789012',
    },
    user: { sub: 8 },
  }, result);
  assert.equal(result.statusCode, 400);
});

test('school accountants cannot submit or change payout accounts', async () => {
  const router = createSchoolSettlementAccountRouter({}, (_req, _res, next) => next());
  const result = response();
  await findHandler(router, '/account', 'post')({
    user: { sub: 8, role: 'accountant' },
    settlementSchoolId: 4,
    body: {
      providerName: 'Bank',
      accountHolderName: 'School',
      providerAccountReference: 'provider-token-123',
      maskedAccount: '•••• 1234',
    },
  }, result);
  assert.equal(result.statusCode, 403);
});
