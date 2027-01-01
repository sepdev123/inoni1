const assert = require('node:assert/strict');
const test = require('node:test');
const { buildPaymentSmsMessage, callbackDetails, createMobilePaymentRouter, isUssdRequest } = require('./mobilePaymentRoutes');

test('successful payment SMS identifies INONI, school, student, category and reference', () => {
  const message = buildPaymentSmsMessage({
    schoolName: 'Forever King Academy',
    studentName: 'Aline Uwimana',
    amount: 12500,
    categoryLabel: 'School Fees',
    reference: 'AT-test-reference',
  });
  assert.match(message, /^INONI · Forever King Academy/);
  assert.match(message, /12,500 RWF/);
  assert.match(message, /for Aline Uwimana/);
  assert.match(message, /Category: School Fees/);
  assert.match(message, /Reference: AT-test-reference/);
});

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

test('public payment status reconciles a provider rejection and releases the pending checkout', async (t) => {
  const env = {
    KITOVUPAY_API_KEY: process.env.KITOVUPAY_API_KEY,
    KITOVUPAY_API_SECRET: process.env.KITOVUPAY_API_SECRET,
    KITOVUPAY_GATEWAY_BASE_URL: process.env.KITOVUPAY_GATEWAY_BASE_URL,
  };
  Object.assign(process.env, {
    KITOVUPAY_API_KEY: 'test-api-key',
    KITOVUPAY_API_SECRET: 'test-api-secret',
    KITOVUPAY_GATEWAY_BASE_URL: 'https://gateway.uat.kitovupay.com',
  });
  t.after(() => {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ status: 'REJECTED' }),
  });
  t.after(() => { global.fetch = originalFetch; });

  const updates = [];
  const pool = {
    async query(sql, values) {
      if (sql.includes('FROM schools')) return [[{ id: 4, schoolName: 'Test School', schoolCode: 'TEST' }], {}];
      if (sql.includes('FROM mobile_payment_transactions')) {
        return [[{
          id: '8d8c3d28-3f60-4b9c-8ee4-cb4d33a491f2',
          category: 'school-fees',
          amount: 300,
          currency: 'RWF',
          status: 'pending',
          providerStatus: 'Queued',
          externalId: '543578',
          initiatedAt: new Date().toISOString(),
          updatedAt: '2026-01-01T00:00:00.000Z',
        }], {}];
      }
      if (sql.includes('UPDATE mobile_payment_transactions')) {
        updates.push({ sql, values });
        return [[], {}];
      }
      throw new Error(`Unexpected payment status query: ${sql}`);
    },
  };
  const router = createMobilePaymentRouter({
    pool,
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    runWithSchoolContext: (_context, callback) => callback(),
    sendNotificationToUser: async () => undefined,
  });
  const handler = router.stack.find((layer) => layer.route?.path === '/public/transactions/:id/status').route.stack.at(-1).handle;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await handler({
    params: { id: '8d8c3d28-3f60-4b9c-8ee4-cb4d33a491f2' },
    body: { schoolCode: 'TEST', statusToken: 'a'.repeat(64) },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.transaction.status, 'failed');
  assert.equal(response.body.transaction.providerStatus, 'REJECTED');
  assert.equal(updates.length, 1);
  assert.match(updates[0].sql, /status = 'failed'/);
});

test('public payment status records a provider-approved checkout through the verified callback', async (t) => {
  const env = {
    KITOVUPAY_API_KEY: process.env.KITOVUPAY_API_KEY,
    KITOVUPAY_API_SECRET: process.env.KITOVUPAY_API_SECRET,
    KITOVUPAY_GATEWAY_BASE_URL: process.env.KITOVUPAY_GATEWAY_BASE_URL,
    KITOVUPAY_CALLBACK_URL: process.env.KITOVUPAY_CALLBACK_URL,
    KITOVUPAY_CALLBACK_SECRET: process.env.KITOVUPAY_CALLBACK_SECRET,
  };
  Object.assign(process.env, {
    KITOVUPAY_API_KEY: 'test-api-key',
    KITOVUPAY_API_SECRET: 'test-api-secret',
    KITOVUPAY_GATEWAY_BASE_URL: 'https://gateway.uat.kitovupay.com',
    KITOVUPAY_CALLBACK_URL: 'https://example.com/api/kitovupay/callback',
    KITOVUPAY_CALLBACK_SECRET: 'test-kitovu-callback-secret-that-is-long',
  });
  t.after(() => {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const originalFetch = global.fetch;
  let callbackPayload;
  global.fetch = async (url, options) => {
    if (options.method === 'GET') {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ status: 'APPROVED', reference_id: '543578' }),
      };
    }
    assert.equal(new URL(url).pathname, '/api/kitovupay/callback');
    callbackPayload = JSON.parse(options.body);
    return {
      ok: true,
      status: 200,
      json: async () => ({ received: true }),
    };
  };
  t.after(() => { global.fetch = originalFetch; });

  let transactionSelectCount = 0;
  const pool = {
    async query(sql) {
      if (sql.includes('FROM schools')) return [[{ id: 4, schoolName: 'Test School', schoolCode: 'TEST' }], {}];
      if (sql.includes('FROM mobile_payment_transactions')) {
        transactionSelectCount += 1;
        const status = transactionSelectCount === 1 ? 'pending' : 'successful';
        return [[{
          id: '8d8c3d28-3f60-4b9c-8ee4-cb4d33a491f2',
          category: 'school-fees',
          amount: 300,
          currency: 'RWF',
          status,
          providerStatus: status === 'pending' ? 'Queued' : 'APPROVED',
          externalId: '543578',
          initiatedAt: new Date().toISOString(),
          updatedAt: '2026-01-01T00:00:00.000Z',
        }], {}];
      }
      if (sql.includes('UPDATE mobile_payment_transactions')) return [[], {}];
      throw new Error(`Unexpected payment status query: ${sql}`);
    },
  };
  const router = createMobilePaymentRouter({
    pool,
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    runWithSchoolContext: (_context, callback) => callback(),
    sendNotificationToUser: async () => undefined,
  });
  const handler = router.stack.find((layer) => layer.route?.path === '/public/transactions/:id/status').route.stack.at(-1).handle;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await handler({
    params: { id: '8d8c3d28-3f60-4b9c-8ee4-cb4d33a491f2' },
    body: { schoolCode: 'TEST', statusToken: 'a'.repeat(64) },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.transaction.status, 'successful');
  assert.equal(response.body.transaction.providerStatus, 'APPROVED');
  assert.deepEqual(callbackPayload, {
    externalId: '543578',
    transactionId: '543578',
    status: 'APPROVED',
    amount: '300',
    message: 'Payment completed successfully.',
  });
  assert.equal(transactionSelectCount, 2);
});

test('storage checkout requests the chosen partial amount from KitovuPay', async (t) => {
  const env = {
    KITOVUPAY_API_KEY: process.env.KITOVUPAY_API_KEY,
    KITOVUPAY_API_SECRET: process.env.KITOVUPAY_API_SECRET,
    KITOVUPAY_GATEWAY_BASE_URL: process.env.KITOVUPAY_GATEWAY_BASE_URL,
    KITOVUPAY_CALLBACK_URL: process.env.KITOVUPAY_CALLBACK_URL,
    KITOVUPAY_CALLBACK_SECRET: process.env.KITOVUPAY_CALLBACK_SECRET,
  };
  Object.assign(process.env, {
    KITOVUPAY_API_KEY: 'test-api-key',
    KITOVUPAY_API_SECRET: 'test-api-secret',
    KITOVUPAY_GATEWAY_BASE_URL: 'https://gateway.uat.kitovupay.com',
    KITOVUPAY_CALLBACK_URL: 'https://example.com/api/kitovupay/callback',
    KITOVUPAY_CALLBACK_SECRET: 'test-kitovu-callback-secret-that-is-long',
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
        assert.equal(values[9], null);
        assert.equal(values[10], 'web');
        assert.equal(values[11], 18);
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
  assert.equal(providerRequest.amount, 1500);
  assert.equal(providerRequest.externalId.length, 6);
});

test('USSD checkout stores its provider separately from the payment channel', async (t) => {
  const keys = [
    'KITOVUPAY_API_KEY',
    'KITOVUPAY_API_SECRET',
    'KITOVUPAY_GATEWAY_BASE_URL',
    'KITOVUPAY_CALLBACK_URL',
    'KITOVUPAY_CALLBACK_SECRET',
  ];
  const env = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    KITOVUPAY_API_KEY: 'test-api-key',
    KITOVUPAY_API_SECRET: 'test-api-secret',
    KITOVUPAY_GATEWAY_BASE_URL: 'https://gateway.uat.kitovupay.com',
    KITOVUPAY_CALLBACK_URL: 'https://example.com/api/kitovupay/callback',
    KITOVUPAY_CALLBACK_SECRET: 'test-kitovu-callback-secret-that-is-long',
  });
  t.after(() => {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    text: async () => JSON.stringify({ transactionId: 'ussd-provider-transaction', status: 'Queued' }),
  });
  t.after(() => { global.fetch = originalFetch; });

  let inserted;
  const router = createMobilePaymentRouter({
    pool: {
      async query(sql, values) {
        if (sql.includes('FROM mobile_payment_transactions')) return [[], {}];
        if (sql.includes('INSERT INTO mobile_payment_transactions')) {
          inserted = { sql, values };
          return [{ affectedRows: 1 }, {}];
        }
        if (sql.includes('UPDATE mobile_payment_transactions')) return [{ affectedRows: 1 }, {}];
        throw new Error(`Unexpected USSD checkout query: ${sql}`);
      },
    },
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    runWithSchoolContext: (_context, callback) => callback(),
    sendNotificationToUser: async () => undefined,
  });

  const result = await router.startUssdCheckout({
    schoolId: 4,
    parentId: null,
    student: { id: 17 },
    category: 'school-fees',
    phoneNumber: '+250781234567',
    amount: 50000,
    channel: 'ussd',
    ussdProvider: 'kitovu',
  });

  assert.equal(result.status, 202);
  assert.match(inserted.sql, /ussd_provider/);
  assert.equal(inserted.values[9], 'kitovu');
  assert.equal(inserted.values[10], 'ussd');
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
    KITOVUPAY_API_KEY: process.env.KITOVUPAY_API_KEY,
    KITOVUPAY_API_SECRET: process.env.KITOVUPAY_API_SECRET,
    KITOVUPAY_GATEWAY_BASE_URL: process.env.KITOVUPAY_GATEWAY_BASE_URL,
    KITOVUPAY_CALLBACK_URL: process.env.KITOVUPAY_CALLBACK_URL,
    KITOVUPAY_CALLBACK_SECRET: process.env.KITOVUPAY_CALLBACK_SECRET,
  };
  process.env.KITOVUPAY_API_KEY = 'test-api-key';
  process.env.KITOVUPAY_API_SECRET = 'test-api-secret';
  process.env.KITOVUPAY_GATEWAY_BASE_URL = 'https://gateway.uat.kitovupay.com';
  process.env.KITOVUPAY_CALLBACK_URL = 'https://example.com/api/kitovupay/callback';
  process.env.KITOVUPAY_CALLBACK_SECRET = 'test-kitovu-callback-secret-that-is-long';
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
      phoneNumber: '0736494012',
      amount: 2500,
    },
  }, response);

  assert.equal(response.statusCode, 202);
  assert.equal(response.body.amount, 2500);
  assert.equal(providerRequest.amount, 2500);
  assert.equal(providerRequest.payment_rail, 'airtel');
  assert.equal(providerRequest.sender_account_number, '736494012');
});

test('public payment receipts include school branding and the student photo', async () => {
  const pool = {
    async query(sql) {
      if (sql.includes('FROM students student')) {
        assert.match(sql, /student\.photo_key/);
        assert.match(sql, /school\.logo_url AS logoUrl/);
        return [[{
          id: 9,
          fullName: 'Test Student',
          admissionNumber: 'ADM-42',
          className: 'P3',
          photoKey: 'https://school.example/student.jpg',
          schoolId: 4,
          schoolName: 'Test School',
          schoolCode: 'TEST',
          logoUrl: 'https://school.example/logo.png',
          address: 'Kigali',
          phone: '+250788000000',
          email: 'info@school.example',
        }], {}];
      }
      if (sql.includes('FROM mobile_payment_transactions')) {
        return [[{
          id: 'payment-1',
          category: 'school-fees',
          amount: 2500,
          currency: 'RWF',
          phoneNumber: '+250781234567',
          reference: 'PAY-1',
          completedAt: '2026-12-28T09:00:00.000Z',
        }], {}];
      }
      throw new Error(`Unexpected receipt query: ${sql}`);
    },
  };
  const router = createMobilePaymentRouter({
    pool,
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    runWithSchoolContext: (_context, callback) => callback(),
    sendNotificationToUser: async () => undefined,
  });
  const handler = router.stack.find((layer) => layer.route?.path === '/public/receipts').route.stack.at(-1).handle;
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await handler({
    body: { schoolCode: 'TEST', studentNumber: 'ADM-42', phoneNumber: '0781234567' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.school.logoUrl, 'https://school.example/logo.png');
  assert.equal(response.body.student.photoKey, 'https://school.example/student.jpg');
  assert.equal(response.body.receipts.length, 1);
});
