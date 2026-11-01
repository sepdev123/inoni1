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

test('mobile payment router registers storage checkout and OTP-protected payment status routes', () => {
  const router = createMobilePaymentRouter({
    pool: {},
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    runWithSchoolContext: (_context, callback) => callback(),
    sendNotificationToUser: async () => undefined,
  });
  const registeredRoutes = router.stack
    .filter((layer) => layer.route)
    .map((layer) => layer.route.path);

  assert.ok(registeredRoutes.includes('/storage/checkout'));
  assert.ok(registeredRoutes.includes('/storage/transactions/:id'));
});

test('storage checkout requests the chosen partial amount from Africa’s Talking', async (t) => {
  const env = {
    AFRICASTALKING_USERNAME: process.env.AFRICASTALKING_USERNAME,
    AFRICASTALKING_API_KEY: process.env.AFRICASTALKING_API_KEY,
    AFRICASTALKING_PRODUCT_NAME: process.env.AFRICASTALKING_PRODUCT_NAME,
    AFRICASTALKING_CALLBACK_SECRET: process.env.AFRICASTALKING_CALLBACK_SECRET,
    AFRICASTALKING_CALLBACK_URL: process.env.AFRICASTALKING_CALLBACK_URL,
  };
  Object.assign(process.env, {
    AFRICASTALKING_USERNAME: 'live-test',
    AFRICASTALKING_API_KEY: 'test-api-key',
    AFRICASTALKING_PRODUCT_NAME: 'storage-test-product',
    AFRICASTALKING_CALLBACK_SECRET: 'test-callback-secret',
    AFRICASTALKING_CALLBACK_URL: 'https://example.com/callback?token=test-callback-secret',
  });
  t.after(() => {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const originalFetch = global.fetch;
  let providerRequest;
  global.fetch = async (_url, options) => {
    providerRequest = JSON.parse(options.body);
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({ transactionId: 'storage-provider-transaction', status: 'Queued' }),
    };
  };
  t.after(() => { global.fetch = originalFetch; });

  const pool = {
    async query(sql, values) {
      if (sql.includes('FROM school_storage_policies')) return [[{ isActive: true }], {}];
      if (sql.includes('FROM school_storage_invoices')) return [[{ id: 18, amountDue: 3000, amountPaid: 500 }], {}];
      if (sql.includes('FROM mobile_payment_transactions')) return [[], {}];
      if (sql.includes('INSERT INTO mobile_payment_transactions')) {
        assert.equal(values[1], 4);
        assert.equal(values[4], 'storage');
        assert.equal(values[9], 18);
      }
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
  const handler = router.stack.find((layer) => layer.route?.path === '/storage/checkout').route.stack.at(-1).handle;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await handler({
    user: { role: 'school_director', schoolId: 4, storageSchoolId: 4, storageAccess: true, sub: 12 },
    body: { invoiceId: 18, phoneNumber: '0781234567', amount: 1500 },
  }, response);

  assert.equal(response.statusCode, 202);
  assert.equal(response.body.amount, 1500);
  assert.equal(providerRequest.amount, '1500');
  assert.equal(providerRequest.metadata.category, 'storage');
  assert.equal(providerRequest.metadata.storageInvoiceId, '18');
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

test('parent payment balance includes an unpaid carry-forward from the previous year', async () => {
  const pool = {
    async query(sql) {
      if (sql.includes('JOIN parent_students link')) {
        return [[{ id: 17, fullName: 'Test Student', admissionNumber: 'ADM-17', className: 'Level 4' }], {}];
      }
      if (sql.includes('FROM academic_years WHERE is_current')) {
        return [[{ id: 9, name: '2026/2027', start_date: '2026-09-01', end_date: '2027-07-15' }], {}];
      }
      if (sql.includes('SELECT student.id AS "studentId"')) {
        return [[{
          studentId: 17,
          schoolId: 4,
          expected: 1000,
          paid: 400,
          openingUnpaid: 250,
          openingCredit: 0,
        }], {}];
      }
      throw new Error(`Unexpected balance query: ${sql}`);
    },
  };
  const router = createMobilePaymentRouter({
    pool,
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    runWithSchoolContext: (_context, callback) => callback(),
    sendNotificationToUser: async () => undefined,
  });
  const handler = router.stack.find((layer) => layer.route?.path === '/balance').route.stack.at(-1).handle;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await handler({ user: { role: 'parent', schoolId: 4, sub: 8 }, body: { studentId: 17, category: 'school-fees' } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.balances[0].unpaid, 850);
  assert.equal(response.body.balances[0].carriedUnpaid, 250);
  assert.equal(response.body.balances[0].academicYear, '2026/2027');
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
