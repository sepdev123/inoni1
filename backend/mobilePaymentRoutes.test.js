const assert = require('node:assert/strict');
const test = require('node:test');
const { callbackDetails, createMobilePaymentRouter, isUssdRequest } = require('./mobilePaymentRoutes');

test('mobile payment callback distinguishes USSD session payloads from payment results', () => {
  assert.equal(isUssdRequest({
    phoneNumber: '+250781234567',
    serviceCode: '*384*111123#',
    text: '',
    sessionId: 'ATUssdSession',
    networkCode: '12345',
  }), true);
  assert.equal(isUssdRequest({ transactionId: 'provider-transaction-12', status: 'Success' }), false);
});

test('mobile payment callbacks resolve nested provider transaction and request metadata fields', () => {
  const paymentId = '8d8c3d28-3f60-4b9c-8ee4-cb4d33a491f2';
  assert.deepEqual(callbackDetails({
    data: {
      transaction_id: 'provider-transaction-12',
      status: 'Success',
      amount: 'RWF 1,250.00',
      currency_code: 'RWF',
      requestMetadata: { mobilePaymentId: paymentId },
    },
  }), {
    providerTransactionId: 'provider-transaction-12',
    metadataPaymentId: paymentId,
    status: 'Success',
    value: 'RWF 1,250.00',
    currencyCode: 'RWF',
    description: '',
  });
});

test('mobile payment callback can match a transaction UUID supplied as its transaction ID', () => {
  const paymentId = '8d8c3d28-3f60-4b9c-8ee4-cb4d33a491f2';
  assert.deepEqual(callbackDetails({ transactionId: paymentId, status: 'Failed' }), {
    providerTransactionId: paymentId,
    metadataPaymentId: paymentId,
    status: 'Failed',
    value: '',
    currencyCode: '',
    description: '',
  });
});

test('mobile payment router exposes the USSD pocket money balance helper', async () => {
  const queries = [];
  const router = createMobilePaymentRouter({
    pool: {
      async query(sql, values) {
        queries.push({ sql, values });
        return [[{ balance: '1250' }], {}];
      },
    },
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    runWithSchoolContext: (_context, callback) => callback(),
    sendNotificationToUser: async () => undefined,
  });

  assert.equal(typeof router.getUssdPocketMoneyBalance, 'function');
  assert.equal(await router.getUssdPocketMoneyBalance({ id: 42 }, 7), 1250);
  assert.match(queries[0].sql, /student_pocket_money_transactions/);
  assert.deepEqual(queries[0].values, [7, 42]);
});

test('public school checkout sends the chosen amount even when it exceeds the current balance', async (t) => {
  const env = {
    AFRICASTALKING_USERNAME: process.env.AFRICASTALKING_USERNAME,
    AFRICASTALKING_API_KEY: process.env.AFRICASTALKING_API_KEY,
    AFRICASTALKING_PRODUCT_NAME: process.env.AFRICASTALKING_PRODUCT_NAME,
    AFRICASTALKING_CALLBACK_SECRET: process.env.AFRICASTALKING_CALLBACK_SECRET,
    AFRICASTALKING_CALLBACK_URL: process.env.AFRICASTALKING_CALLBACK_URL,
  };
  process.env.AFRICASTALKING_USERNAME = 'live-test';
  process.env.AFRICASTALKING_API_KEY = 'test-api-key';
  process.env.AFRICASTALKING_PRODUCT_NAME = 'test-product';
  process.env.AFRICASTALKING_CALLBACK_SECRET = 'test-callback-secret';
  process.env.AFRICASTALKING_CALLBACK_URL = 'https://example.com/callback?token=test-callback-secret';
  t.after(() => {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const originalFetch = global.fetch;
  let providerAmount;
  global.fetch = async (_url, options) => {
    providerAmount = JSON.parse(options.body).amount;
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({ transactionId: 'provider-transaction-12', status: 'Queued' }),
    };
  };
  t.after(() => { global.fetch = originalFetch; });

  const pool = {
    async query(sql) {
      if (sql.includes('FROM students student')) {
        return [[{
          id: 9, fullName: 'Test Student', admissionNumber: 'ADM-42',
          className: 'P3', schoolId: 4, schoolName: 'Test School', schoolCode: 'TEST',
        }], {}];
      }
      if (sql.includes('FROM invoices')) return [[{ total: 1000 }], {}];
      if (sql.includes('FROM fees')) return [[{ total: 0 }], {}];
      if (sql.includes('FROM mobile_payment_transactions')) return [[], {}];
      return [[], {}];
    },
  };
  const router = createMobilePaymentRouter({
    pool,
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    runWithSchoolContext: (_context, callback) => callback(),
    sendNotificationToUser: async () => undefined,
  });
  const route = router.stack.find((layer) => layer.route?.path === '/public/checkout').route;
  const handler = route.stack.at(-1).handle;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await handler({
    body: {
      schoolCode: 'TEST',
      studentNumber: 'ADM-42',
      category: 'school-fees',
      phoneNumber: '0781234567',
      amount: 2500,
    },
  }, response);

  assert.equal(response.statusCode, 202);
  assert.equal(response.body.amount, 2500);
  assert.equal(providerAmount, '2500');
});
