const assert = require('node:assert/strict');
const test = require('node:test');
const {
  createKitovuUssdHandler,
  isKitovuUssdEnabled,
  normalizePhoneNumber,
  matchesAuthorization,
} = require('./kitovuUssd');
const {
  encryptKitovuUssdAuthorization,
  getKitovuUssdAuthorization,
} = require('./kitovuUssdSecrets');

function mockResponse() {
  return {
    statusCode: 200,
    type() { return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('normalizes MTN phone numbers and checks Kitovu authorization safely', () => {
  assert.equal(normalizePhoneNumber('0781234567'), '+250781234567');
  assert.equal(normalizePhoneNumber('250781234567'), '+250781234567');
  assert.equal(normalizePhoneNumber('123'), null);
  assert.equal(matchesAuthorization('Bearer secret', 'Bearer secret'), true);
  assert.equal(matchesAuthorization('Bearer wrong', 'Bearer secret'), false);
  assert.equal(matchesAuthorization(undefined, 'Bearer secret'), false);
  assert.equal(matchesAuthorization('Bearer secret', undefined), false);
});

test('Kitovu callback authenticates with the encrypted Super Admin setting and checks its enabled setting', async (t) => {
  const previousJwtSecret = process.env.JWT_SECRET;
  const previousAuth = process.env.KITOVUPAY_USSD_AUTH;
  process.env.JWT_SECRET = 'test-jwt-secret-for-kitovu-ussd';
  delete process.env.KITOVUPAY_USSD_AUTH;
  t.after(() => {
    if (previousJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousJwtSecret;
    if (previousAuth === undefined) delete process.env.KITOVUPAY_USSD_AUTH;
    else process.env.KITOVUPAY_USSD_AUTH = previousAuth;
  });

  const authorization = 'Bearer saved-by-superadmin';
  const encryptedAuthorization = encryptKitovuUssdAuthorization(authorization);
  const pool = {
    async query(sql, values) {
      if (sql.includes('setting_key = ?')) return [[{ value: encryptedAuthorization }], {}];
      if (sql.includes("setting_key = 'kitovu_ussd_enabled'")) return [[{ value: true }], {}];
      throw new Error(`Unexpected Kitovu callback query: ${sql}`);
    },
  };
  const context = (_context, callback) => callback();
  assert.equal(await getKitovuUssdAuthorization({ pool, runWithSchoolContext: context }), authorization);
  assert.equal(await isKitovuUssdEnabled({ pool, runWithSchoolContext: context }), true);
  const handler = createKitovuUssdHandler({
    pool,
    sessions: new Map(),
    runWithSchoolContext: context,
    payments: {},
    isEnabled: () => isKitovuUssdEnabled({ pool, runWithSchoolContext: context }),
    getAuthorization: () => getKitovuUssdAuthorization({ pool, runWithSchoolContext: context }),
  });
  const req = {
    get(name) { return name.toLowerCase() === 'authorization' ? authorization : undefined; },
    body: { eventType: 'ussd', sessionId: 'superadmin-configured-session', msisdn: '0781234567', input: '', isNewSession: true },
  };
  const res = mockResponse();

  await handler(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.continueSession, true);
});

test('rejects unauthorized and unconfigured Kitovu callback requests before database access', async (t) => {
  const previousAuth = process.env.KITOVUPAY_USSD_AUTH;
  t.after(() => {
    if (previousAuth === undefined) delete process.env.KITOVUPAY_USSD_AUTH;
    else process.env.KITOVUPAY_USSD_AUTH = previousAuth;
  });
  const handler = createKitovuUssdHandler({
    pool: { query: async () => { throw new Error('database must not be queried'); } },
    runWithSchoolContext: (_context, callback) => callback(),
    payments: {},
  });
  const req = {
    get(name) { return name.toLowerCase() === 'authorization' ? 'Bearer wrong-secret' : undefined; },
    body: { eventType: 'ussd', sessionId: 'unauthorized' },
  };
  const unauthorized = mockResponse();

  process.env.KITOVUPAY_USSD_AUTH = 'Bearer expected-secret';
  await handler(req, unauthorized);
  assert.equal(unauthorized.statusCode, 401);

  delete process.env.KITOVUPAY_USSD_AUTH;
  const unconfigured = mockResponse();
  await handler(req, unconfigured);
  assert.equal(unconfigured.statusCode, 503);
});

test('validates a Kitovu student using the configured system merchant ID', async (t) => {
  const previousAuth = process.env.KITOVUPAY_USSD_AUTH;
  const previousCallbackUrl = process.env.KITOVUPAY_CALLBACK_URL;
  const previousCallbackSecret = process.env.KITOVUPAY_CALLBACK_SECRET;
  process.env.KITOVUPAY_USSD_AUTH = 'Bearer kitovu-test-secret';
  process.env.KITOVUPAY_CALLBACK_URL = 'https://inoni.rw/api/kitovupay/callback';
  const callbackSecret = 'kitovu-callback-test-secret-0123456789';
  process.env.KITOVUPAY_CALLBACK_SECRET = callbackSecret;
  t.after(() => {
    if (previousAuth === undefined) delete process.env.KITOVUPAY_USSD_AUTH;
    else process.env.KITOVUPAY_USSD_AUTH = previousAuth;
    if (previousCallbackUrl === undefined) delete process.env.KITOVUPAY_CALLBACK_URL;
    else process.env.KITOVUPAY_CALLBACK_URL = previousCallbackUrl;
    if (previousCallbackSecret === undefined) delete process.env.KITOVUPAY_CALLBACK_SECRET;
    else process.env.KITOVUPAY_CALLBACK_SECRET = previousCallbackSecret;
  });

  const queries = [];
  const handler = createKitovuUssdHandler({
    pool: {
      query: async (sql, values) => {
        queries.push({ sql, values });
        if (sql.includes('FROM students student')) {
          return [[{
            admissionNumber: 'SD-DEMO-0040',
            fullName: 'Keza Kamanzi',
            className: 'L3-ICT LEVEL 3 ICT',
            status: 'active',
            schoolName: 'Demo School Academy',
          }]];
        }
        throw new Error(`Unexpected Kitovu validation query: ${sql}`);
      },
    },
    runWithSchoolContext: (_context, callback) => callback(),
    payments: {},
    getMerchantId: async () => 'INONI-MERCHANT-TEST',
  });
  const req = {
    get(name) { return name.toLowerCase() === 'authorization' ? 'Bearer kitovu-test-secret' : undefined; },
    body: { schoolId: 'INONI-MERCHANT-TEST', studentNumber: 'SD-DEMO-0040', term: '1' },
  };
  const res = mockResponse();

  await handler(req, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    valid: true,
    student: {
      studentNumber: 'SD-DEMO-0040',
      fullName: 'Keza Kamanzi',
      class: 'L3-ICT LEVEL 3 ICT',
      schoolName: 'Demo School Academy',
      term: '1',
      status: 'ACTIVE',
    },
    webhookUrl: 'https://inoni.rw/api/kitovupay/callback?token=kitovu-callback-test-secret-0123456789',
  });
  assert.equal(queries.length, 1);
  assert.deepEqual(queries[0].values, ['SD-DEMO-0040']);
  assert.doesNotMatch(queries[0].sql, /student\.school_id\s*=/i);
});

test('rejects a request with the wrong system merchant ID before looking up students', async (t) => {
  const previousAuth = process.env.KITOVUPAY_USSD_AUTH;
  process.env.KITOVUPAY_USSD_AUTH = 'Bearer kitovu-test-secret';
  t.after(() => {
    if (previousAuth === undefined) delete process.env.KITOVUPAY_USSD_AUTH;
    else process.env.KITOVUPAY_USSD_AUTH = previousAuth;
  });

  let queried = false;
  const handler = createKitovuUssdHandler({
    pool: { query: async () => { queried = true; throw new Error('wrong merchant ID must not query student data'); } },
    runWithSchoolContext: (_context, callback) => callback(),
    payments: {},
    getMerchantId: async () => 'INONI-MERCHANT-TEST',
  });
  const req = {
    get(name) { return name.toLowerCase() === 'authorization' ? 'Bearer kitovu-test-secret' : undefined; },
    body: { schoolId: 'OTHER-MERCHANT', studentNumber: 'SD-DEMO-0040', term: '1' },
  };
  const res = mockResponse();

  await handler(req, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { valid: false });
  assert.equal(queried, false);
});

test('keeps existing school-ID validation working until the system Merchant ID is configured', async (t) => {
  const previousAuth = process.env.KITOVUPAY_USSD_AUTH;
  const previousCallbackUrl = process.env.KITOVUPAY_CALLBACK_URL;
  const previousCallbackSecret = process.env.KITOVUPAY_CALLBACK_SECRET;
  process.env.KITOVUPAY_USSD_AUTH = 'Bearer kitovu-test-secret';
  t.after(() => {
    if (previousAuth === undefined) delete process.env.KITOVUPAY_USSD_AUTH;
    else process.env.KITOVUPAY_USSD_AUTH = previousAuth;
    if (previousCallbackUrl === undefined) delete process.env.KITOVUPAY_CALLBACK_URL;
    else process.env.KITOVUPAY_CALLBACK_URL = previousCallbackUrl;
    if (previousCallbackSecret === undefined) delete process.env.KITOVUPAY_CALLBACK_SECRET;
    else process.env.KITOVUPAY_CALLBACK_SECRET = previousCallbackSecret;
  });
  process.env.KITOVUPAY_CALLBACK_URL = 'https://inoni.rw/api/kitovupay/callback';
  process.env.KITOVUPAY_CALLBACK_SECRET = 'kitovu-callback-test-secret-0123456789';

  const queries = [];
  const handler = createKitovuUssdHandler({
    pool: {
      query: async (sql, values) => {
        queries.push({ sql, values });
        if (sql.includes('FROM schools') && sql.includes('public_school_id')) {
          return [[{ id: 4, publicSchoolId: 'NPS000004', name: 'Demo School Academy' }]];
        }
        if (sql.includes('FROM students student')) {
          return [[{
            admissionNumber: 'SD-DEMO-0040',
            fullName: 'Keza Kamanzi',
            className: 'L3-ICT LEVEL 3 ICT',
            status: 'active',
            schoolName: 'Demo School Academy',
          }]];
        }
        throw new Error(`Unexpected legacy validation query: ${sql}`);
      },
    },
    runWithSchoolContext: (_context, callback) => callback(),
    payments: {},
  });
  const req = {
    get(name) { return name.toLowerCase() === 'authorization' ? 'Bearer kitovu-test-secret' : undefined; },
    body: { schoolId: 'NPS000004', studentNumber: 'SD-DEMO-0040', term: '1' },
  };
  const res = mockResponse();

  await handler(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.valid, true);
  assert.equal(res.body.student.schoolName, 'Demo School Academy');
  assert.equal(queries[1].values[0], 4);
  assert.equal(queries[1].values[1], 'SD-DEMO-0040');
});

test('does not guess which school owns a duplicated admission number', async (t) => {
  const previousAuth = process.env.KITOVUPAY_USSD_AUTH;
  const previousCallbackUrl = process.env.KITOVUPAY_CALLBACK_URL;
  const previousCallbackSecret = process.env.KITOVUPAY_CALLBACK_SECRET;
  process.env.KITOVUPAY_USSD_AUTH = 'Bearer kitovu-test-secret';
  process.env.KITOVUPAY_CALLBACK_URL = 'https://inoni.rw/api/kitovupay/callback';
  process.env.KITOVUPAY_CALLBACK_SECRET = 'kitovu-callback-test-secret-0123456789';
  t.after(() => {
    if (previousAuth === undefined) delete process.env.KITOVUPAY_USSD_AUTH;
    else process.env.KITOVUPAY_USSD_AUTH = previousAuth;
    if (previousCallbackUrl === undefined) delete process.env.KITOVUPAY_CALLBACK_URL;
    else process.env.KITOVUPAY_CALLBACK_URL = previousCallbackUrl;
    if (previousCallbackSecret === undefined) delete process.env.KITOVUPAY_CALLBACK_SECRET;
    else process.env.KITOVUPAY_CALLBACK_SECRET = previousCallbackSecret;
  });

  const handler = createKitovuUssdHandler({
    pool: {
      query: async (sql, values) => {
        assert.match(sql, /LIMIT 2/);
        assert.deepEqual(values, ['SD-DUPLICATE-0001']);
        return [[
          { admissionNumber: 'SD-DUPLICATE-0001', fullName: 'Student One', schoolName: 'School One' },
          { admissionNumber: 'SD-DUPLICATE-0001', fullName: 'Student Two', schoolName: 'School Two' },
        ]];
      },
    },
    runWithSchoolContext: (_context, callback) => callback(),
    payments: {},
    getMerchantId: async () => 'INONI-MERCHANT-TEST',
  });
  const req = {
    get(name) { return name.toLowerCase() === 'authorization' ? 'Bearer kitovu-test-secret' : undefined; },
    body: { schoolId: 'INONI-MERCHANT-TEST', studentNumber: 'SD-DUPLICATE-0001', term: '1' },
  };
  const res = mockResponse();

  await handler(req, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { valid: false });
});

test('requires a configured HTTPS Kitovu payment webhook before querying student data', async (t) => {
  const previousAuth = process.env.KITOVUPAY_USSD_AUTH;
  const previousCallbackUrl = process.env.KITOVUPAY_CALLBACK_URL;
  const previousCallbackSecret = process.env.KITOVUPAY_CALLBACK_SECRET;
  process.env.KITOVUPAY_USSD_AUTH = 'Bearer kitovu-test-secret';
  const callbackSecret = 'kitovu-callback-test-secret-0123456789';
  process.env.KITOVUPAY_CALLBACK_SECRET = callbackSecret;
  t.after(() => {
    if (previousAuth === undefined) delete process.env.KITOVUPAY_USSD_AUTH;
    else process.env.KITOVUPAY_USSD_AUTH = previousAuth;
    if (previousCallbackUrl === undefined) delete process.env.KITOVUPAY_CALLBACK_URL;
    else process.env.KITOVUPAY_CALLBACK_URL = previousCallbackUrl;
    if (previousCallbackSecret === undefined) delete process.env.KITOVUPAY_CALLBACK_SECRET;
    else process.env.KITOVUPAY_CALLBACK_SECRET = previousCallbackSecret;
  });

  let queried = false;
  const handler = createKitovuUssdHandler({
    pool: { query: async () => { queried = true; throw new Error('an insecure callback must not query student data'); } },
    runWithSchoolContext: (_context, callback) => callback(),
    payments: {},
    getMerchantId: async () => 'INONI-MERCHANT-TEST',
  });
  const req = {
    get(name) { return name.toLowerCase() === 'authorization' ? 'Bearer kitovu-test-secret' : undefined; },
    body: { schoolId: 'INONI-MERCHANT-TEST', studentNumber: 'SD-DEMO-0040', term: '1' },
  };

  for (const [callbackUrl, configuredSecret] of [
    ['', callbackSecret],
    ['http://inoni.rw/api/kitovupay/callback', callbackSecret],
    ['https://inoni.rw/api/kitovupay/callback', ''],
  ]) {
    process.env.KITOVUPAY_CALLBACK_URL = callbackUrl;
    process.env.KITOVUPAY_CALLBACK_SECRET = configuredSecret;
    const res = mockResponse();
    await handler(req, res);

    assert.equal(res.statusCode, 503);
    assert.equal(res.body.valid, false);
    assert.match(res.body.message, /webhook is not configured for HTTPS/i);
  }
  assert.equal(queried, false);
});

test('requires a valid term before looking up a Kitovu student', async (t) => {
  const previousAuth = process.env.KITOVUPAY_USSD_AUTH;
  process.env.KITOVUPAY_USSD_AUTH = 'Bearer kitovu-test-secret';
  t.after(() => {
    if (previousAuth === undefined) delete process.env.KITOVUPAY_USSD_AUTH;
    else process.env.KITOVUPAY_USSD_AUTH = previousAuth;
  });

  let queried = false;
  const handler = createKitovuUssdHandler({
    pool: { query: async () => { queried = true; throw new Error('invalid term must not query'); } },
    runWithSchoolContext: (_context, callback) => callback(),
    payments: {},
  });
  const req = {
    get(name) { return name.toLowerCase() === 'authorization' ? 'Bearer kitovu-test-secret' : undefined; },
    body: { schoolId: 'NPS000004', studentNumber: 'SD-DEMO-0040', term: '4' },
  };
  const res = mockResponse();

  await handler(req, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.valid, false);
  assert.equal(queried, false);
});

test('disables the Kitovu callback before it accesses session data', async (t) => {
  const previousAuth = process.env.KITOVUPAY_USSD_AUTH;
  process.env.KITOVUPAY_USSD_AUTH = 'Bearer kitovu-test-secret';
  t.after(() => {
    if (previousAuth === undefined) delete process.env.KITOVUPAY_USSD_AUTH;
    else process.env.KITOVUPAY_USSD_AUTH = previousAuth;
  });
  const handler = createKitovuUssdHandler({
    sessions: new Map(),
    isEnabled: async () => false,
    pool: { query: async () => { throw new Error('disabled callback must not read session data'); } },
    runWithSchoolContext: (_context, callback) => callback(),
    payments: {},
  });
  const req = {
    get(name) { return name.toLowerCase() === 'authorization' ? 'Bearer kitovu-test-secret' : undefined; },
    body: {
      eventType: 'ussd',
      sessionId: 'kitovu-disabled-session',
      msisdn: '0781234567',
      input: '',
      isNewSession: true,
    },
  };
  const res = mockResponse();

  await handler(req, res);

  assert.equal(res.statusCode, 503);
  assert.equal(res.body.continueSession, false);
});

test('asks for the student admission number on a new Kitovu school session', async (t) => {
  const previousAuth = process.env.KITOVUPAY_USSD_AUTH;
  process.env.KITOVUPAY_USSD_AUTH = 'Bearer kitovu-test-secret';
  t.after(() => {
    if (previousAuth === undefined) delete process.env.KITOVUPAY_USSD_AUTH;
    else process.env.KITOVUPAY_USSD_AUTH = previousAuth;
  });

  const handler = createKitovuUssdHandler({
    sessions: new Map(),
    pool: { query: async () => { throw new Error('database should not be queried for the menu'); } },
    runWithSchoolContext: (_context, callback) => callback(),
    payments: {},
  });
  const req = {
    get(name) { return name.toLowerCase() === 'authorization' ? 'Bearer kitovu-test-secret' : undefined; },
    body: {
      eventType: 'ussd',
      sessionId: 'kitovu-session-1',
      msisdn: '0781234567',
      input: '3',
      isNewSession: true,
    },
  };
  const res = mockResponse();

  await handler(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.continueSession, true);
  assert.match(res.body.message, /School ID/i);
  assert.doesNotMatch(res.body.message, /Attendance|Pocket money|Transport/);
});

test('starts a Kitovu school-fees checkout for the session phone', async (t) => {
  const previousAuth = process.env.KITOVUPAY_USSD_AUTH;
  process.env.KITOVUPAY_USSD_AUTH = 'Bearer kitovu-test-secret';
  t.after(() => {
    if (previousAuth === undefined) delete process.env.KITOVUPAY_USSD_AUTH;
    else process.env.KITOVUPAY_USSD_AUTH = previousAuth;
  });

  let checkout;
  const sessions = new Map();
  const handler = createKitovuUssdHandler({
    sessions,
    pool: {
      query: async (sql) => {
        if (sql.includes('FROM schools') && sql.includes('public_school_id')) return [[{
          id: 4,
          publicSchoolId: 'NPS000004',
          name: 'Test Academy',
        }]];
        if (sql.includes('FROM parent_students link')) return [[{ phone: '0781234567' }]];
        if (sql.includes('FROM students student')) return [[{
          id: 17,
          schoolId: 4,
          fullName: 'Test Student',
          admissionNumber: 'STU-17',
          className: 'Senior 1',
          schoolName: 'Test Academy',
          status: 'active',
          parentPhone: null,
        }]];
        throw new Error('Unexpected query');
      },
    },
    runWithSchoolContext: (_context, callback) => callback(),
    payments: {
      getUssdBalance: async () => ({ unpaid: 250000, credit: 0 }),
      startUssdCheckout: async (options) => {
        checkout = options;
        return { status: 202, body: { amount: 50000 } };
      },
    },
  });
  const send = async (input, isNewSession = false) => {
    const req = {
      get(name) { return name.toLowerCase() === 'authorization' ? 'Bearer kitovu-test-secret' : undefined; },
      body: {
        eventType: 'ussd',
        sessionId: 'kitovu-session-2',
        msisdn: '0781234567',
        input,
        isNewSession,
      },
    };
    const res = mockResponse();
    await handler(req, res);
    return res;
  };

  await send('', true);
  await send('NPS000004');
  const studentResponse = await send('STU-17');
  assert.match(studentResponse.body.message, /academic term/i);
  const termResult = await send('1');
  assert.equal(termResult.body.valid, true);
  assert.deepEqual(termResult.body.student, {
    'student admition': 'STU-17',
    'student Name': 'Test Student',
    admissionNumber: 'STU-17',
    studentName: 'Test Student',
    class: 'Senior 1',
    schoolName: 'Test Academy',
    term: '1',
    academicTerm: 'TERM_1',
    status: 'ACTIVE',
  });
  assert.equal(termResult.body.unpaidAmount, 250000);
  assert.equal(termResult.body.currency, 'RWF');
  assert.match(termResult.body.message, /Unpaid school fees: 250,000 RWF/);
  await send('1');
  const finalResponse = await send('50000');

  assert.equal(finalResponse.body.continueSession, false);
  assert.match(finalResponse.body.message, /school fees payment requested/);
  assert.deepEqual(
    { category: checkout.category, amount: checkout.amount, phoneNumber: checkout.phoneNumber, channel: checkout.channel, ussdProvider: checkout.ussdProvider },
    { category: 'school-fees', amount: 50000, phoneNumber: '+250781234567', channel: 'ussd', ussdProvider: 'kitovu' },
  );
});

test('allows an unregistered payer to pay without revealing the fee balance', async (t) => {
  const previousAuth = process.env.KITOVUPAY_USSD_AUTH;
  process.env.KITOVUPAY_USSD_AUTH = 'Bearer kitovu-test-secret';
  t.after(() => {
    if (previousAuth === undefined) delete process.env.KITOVUPAY_USSD_AUTH;
    else process.env.KITOVUPAY_USSD_AUTH = previousAuth;
  });

  let balanceLookupCalled = false;
  let checkout;
  const handler = createKitovuUssdHandler({
    sessions: new Map(),
    pool: {
      query: async (sql) => {
        if (sql.includes('FROM schools') && sql.includes('public_school_id')) return [[{
          id: 4,
          publicSchoolId: 'NPS000004',
          name: 'Test Academy',
        }]];
        if (sql.includes('FROM parent_students link')) return [[{ phone: '0780000000' }]];
        if (sql.includes('FROM students student')) return [[{
          id: 17,
          schoolId: 4,
          fullName: 'Test Student',
          admissionNumber: 'STU-17',
          className: 'Senior 1',
          schoolName: 'Test Academy',
          status: 'active',
          parentPhone: '0780000000',
        }]];
        throw new Error('Unexpected query');
      },
    },
    runWithSchoolContext: (_context, callback) => callback(),
    payments: {
      getUssdBalance: async () => {
        balanceLookupCalled = true;
        return { unpaid: 250000, credit: 0 };
      },
      startUssdCheckout: async (options) => {
        checkout = options;
        return { status: 202, body: { amount: options.amount } };
      },
    },
  });
  const send = async (input, isNewSession = false) => {
    const req = {
      get(name) { return name.toLowerCase() === 'authorization' ? 'Bearer kitovu-test-secret' : undefined; },
      body: {
        eventType: 'ussd',
        sessionId: 'kitovu-unauthorized-session',
        msisdn: '0781234567',
        input,
        isNewSession,
      },
    };
    const res = mockResponse();
    await handler(req, res);
    return res;
  };

  await send('', true);
  await send('NPS000004');
  const response = await send('STU-17');
  assert.match(response.body.message, /academic term/i);
  const termResponse = await send('1');
  assert.equal(termResponse.body.continueSession, true);
  assert.match(termResponse.body.message, /Test Student/);
  assert.match(termResponse.body.message, /registered parent\/guardian phone numbers only/);
  assert.doesNotMatch(termResponse.body.message, /Unpaid school fees|250,000|Future credit/);
  assert.equal(balanceLookupCalled, false);

  await send('1');
  const checkoutResponse = await send('50000');

  assert.equal(checkoutResponse.body.continueSession, false);
  assert.match(checkoutResponse.body.message, /school fees payment requested/);
  assert.equal(balanceLookupCalled, false);
  assert.deepEqual(
    { category: checkout.category, amount: checkout.amount, phoneNumber: checkout.phoneNumber, channel: checkout.channel, ussdProvider: checkout.ussdProvider },
    { category: 'school-fees', amount: 50000, phoneNumber: '+250781234567', channel: 'ussd', ussdProvider: 'kitovu' },
  );
});

test('does not allow a different phone to take over a Kitovu USSD session', async (t) => {
  const previousAuth = process.env.KITOVUPAY_USSD_AUTH;
  process.env.KITOVUPAY_USSD_AUTH = 'Bearer kitovu-test-secret';
  t.after(() => {
    if (previousAuth === undefined) delete process.env.KITOVUPAY_USSD_AUTH;
    else process.env.KITOVUPAY_USSD_AUTH = previousAuth;
  });

  const sessions = new Map();
  const handler = createKitovuUssdHandler({
    sessions,
    pool: { query: async () => { throw new Error('No database query expected'); } },
    runWithSchoolContext: (_context, callback) => callback(),
    payments: {},
  });
  const send = async (msisdn, isNewSession = false) => {
    const req = {
      get(name) { return name.toLowerCase() === 'authorization' ? 'Bearer kitovu-test-secret' : undefined; },
      body: {
        eventType: 'ussd',
        sessionId: 'kitovu-session-takeover',
        msisdn,
        input: '',
        isNewSession,
      },
    };
    const res = mockResponse();
    await handler(req, res);
    return res;
  };

  await send('0781234567', true);
  const response = await send('0780000000');

  assert.equal(response.body.continueSession, false);
  assert.match(response.body.message, /session is not valid/i);
  assert.equal(sessions.has('kitovu-session-takeover'), false);
});
