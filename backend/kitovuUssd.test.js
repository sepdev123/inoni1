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
  assert.match(res.body.message, /admission number/i);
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
        if (sql.includes('FROM parent_students link')) return [[{ phone: '0781234567' }]];
        if (sql.includes('FROM students student')) return [[{
          id: 17,
          schoolId: 4,
          fullName: 'Test Student',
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
  const studentResponse = await send('STU-17');
  assert.match(studentResponse.body.message, /Unpaid school fees: 250,000 RWF/);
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
        if (sql.includes('FROM parent_students link')) return [[{ phone: '0780000000' }]];
        if (sql.includes('FROM students student')) return [[{
          id: 17,
          schoolId: 4,
          fullName: 'Test Student',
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
  const response = await send('STU-17');
  assert.equal(response.body.continueSession, true);
  assert.match(response.body.message, /Test Student/);
  assert.match(response.body.message, /registered parent\/guardian phone numbers only/);
  assert.doesNotMatch(response.body.message, /Unpaid school fees|250,000|Future credit/);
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
