const assert = require('node:assert/strict');
const test = require('node:test');
const {
  createUssdHandler,
  formatResponse,
  normalizePhoneNumber,
  normalizeServiceCode,
  requestText,
} = require('./ussd');

test('normalizes Rwanda phone numbers and rejects invalid values', () => {
  assert.equal(normalizePhoneNumber('078 123 4567'), '+250781234567');
  assert.equal(normalizePhoneNumber('250781234567'), '+250781234567');
  assert.equal(normalizePhoneNumber('+250-781-234-567'), '+250781234567');
  assert.equal(normalizePhoneNumber('123'), null);
});

test('parses bounded USSD menu paths including admission codes', () => {
  assert.deepEqual(requestText('2*4*STU-24/5'), ['2', '4', 'STU-24/5']);
  assert.deepEqual(requestText(''), []);
  assert.equal(requestText('1*bad?input'), null);
  assert.equal(requestText('1'.repeat(513)), null);
  assert.equal(requestText(`1*${'A'.repeat(81)}`), null);
});

test('normalizes optional USSD service code terminator without accepting a different code', () => {
  assert.equal(normalizeServiceCode(' *384*111123# '), '*384*111123');
  assert.equal(normalizeServiceCode('*384*111123'), '*384*111123');
  assert.notEqual(normalizeServiceCode('*384*111124#'), normalizeServiceCode('*384*111123#'));
});

test("formats Africa's Talking continuation and final responses as plain protocol text", () => {
  assert.equal(formatResponse('1. English\n2. Kinyarwanda'), 'CON 1. English\n2. Kinyarwanda');
  assert.equal(formatResponse('Complete', true), 'END Complete');
  assert.equal(formatResponse('x'.repeat(300)).length, 182);
});

test('serves the initial language menu before accessing parent data', async (t) => {
  const previousToken = process.env.AFRICASTALKING_USSD_TOKEN;
  const previousCode = process.env.AFRICASTALKING_USSD_SERVICE_CODE;
  process.env.AFRICASTALKING_USSD_TOKEN = 'ussd-test-secret-0123456789abcdef';
  process.env.AFRICASTALKING_USSD_SERVICE_CODE = '*384*111123#';
  t.after(() => {
    if (previousToken === undefined) delete process.env.AFRICASTALKING_USSD_TOKEN;
    else process.env.AFRICASTALKING_USSD_TOKEN = previousToken;
    if (previousCode === undefined) delete process.env.AFRICASTALKING_USSD_SERVICE_CODE;
    else process.env.AFRICASTALKING_USSD_SERVICE_CODE = previousCode;
  });

  let responseType;
  let responseBody;
  const handler = createUssdHandler({
    pool: { query: async () => { throw new Error('database should not be queried for the language menu'); } },
    runWithSchoolContext: (_context, callback) => callback(),
    payments: {},
  });
  const response = {
    type(value) { responseType = value; return this; },
    send(value) { responseBody = value; return this; },
  };

  await handler({
    query: { token: 'ussd-test-secret-0123456789abcdef' },
    body: { sessionId: 'test-session', serviceCode: '*384*111123', phoneNumber: '0781234567', text: '' },
  }, response);
  assert.equal(responseType, 'text/plain; charset=utf-8');
  assert.equal(responseBody, 'CON Choose language / Hitamo ururimi:\n1. English\n2. Kinyarwanda');
});

test('accepts an exact USSD callback token when configuration has surrounding whitespace', async (t) => {
  const previousToken = process.env.AFRICASTALKING_USSD_TOKEN;
  const previousCode = process.env.AFRICASTALKING_USSD_SERVICE_CODE;
  const token = 'ussd-test-secret-0123456789abcdef';
  process.env.AFRICASTALKING_USSD_TOKEN = ` ${token} `;
  process.env.AFRICASTALKING_USSD_SERVICE_CODE = '*384*111123#';
  t.after(() => {
    if (previousToken === undefined) delete process.env.AFRICASTALKING_USSD_TOKEN;
    else process.env.AFRICASTALKING_USSD_TOKEN = previousToken;
    if (previousCode === undefined) delete process.env.AFRICASTALKING_USSD_SERVICE_CODE;
    else process.env.AFRICASTALKING_USSD_SERVICE_CODE = previousCode;
  });

  let responseBody;
  const handler = createUssdHandler({
    pool: { query: async () => { throw new Error('database should not be queried for the language menu'); } },
    runWithSchoolContext: (_context, callback) => callback(),
    payments: {},
  });
  await handler({
    query: { token: ` ${token} ` },
    body: { sessionId: 'test-session', serviceCode: ' *384*111123# ', phoneNumber: '0781234567', text: '' },
  }, {
    type() { return this; },
    send(value) { responseBody = value; return this; },
  });
  assert.equal(responseBody, 'CON Choose language / Hitamo ururimi:\n1. English\n2. Kinyarwanda');
});

test('rejects a USSD callback without its configured token before accessing parent data', async (t) => {
  const previousToken = process.env.AFRICASTALKING_USSD_TOKEN;
  const previousCode = process.env.AFRICASTALKING_USSD_SERVICE_CODE;
  process.env.AFRICASTALKING_USSD_TOKEN = 'ussd-test-secret-0123456789abcdef';
  process.env.AFRICASTALKING_USSD_SERVICE_CODE = '*384*111123#';
  t.after(() => {
    if (previousToken === undefined) delete process.env.AFRICASTALKING_USSD_TOKEN;
    else process.env.AFRICASTALKING_USSD_TOKEN = previousToken;
    if (previousCode === undefined) delete process.env.AFRICASTALKING_USSD_SERVICE_CODE;
    else process.env.AFRICASTALKING_USSD_SERVICE_CODE = previousCode;
  });

  let responseBody;
  const handler = createUssdHandler({
    pool: { query: async () => { throw new Error('database should not be queried for an unauthorized callback'); } },
    runWithSchoolContext: (_context, callback) => callback(),
    payments: {},
  });
  await handler({
    query: {},
    body: { sessionId: 'test-session', serviceCode: '*384*111123#', phoneNumber: '0781234567', text: '' },
  }, {
    type() { return this; },
    send(value) { responseBody = value; return this; },
  });
  assert.equal(responseBody, 'END This service is unavailable. Please contact the school.');
});

test('serves student attendance by admission number without requiring a linked parent phone', async (t) => {
  const previousToken = process.env.AFRICASTALKING_USSD_TOKEN;
  const previousCode = process.env.AFRICASTALKING_USSD_SERVICE_CODE;
  process.env.AFRICASTALKING_USSD_TOKEN = 'ussd-test-secret-0123456789abcdef';
  process.env.AFRICASTALKING_USSD_SERVICE_CODE = '*384*111123#';
  t.after(() => {
    if (previousToken === undefined) delete process.env.AFRICASTALKING_USSD_TOKEN;
    else process.env.AFRICASTALKING_USSD_TOKEN = previousToken;
    if (previousCode === undefined) delete process.env.AFRICASTALKING_USSD_SERVICE_CODE;
    else process.env.AFRICASTALKING_USSD_SERVICE_CODE = previousCode;
  });

  const contexts = [];
  const handler = createUssdHandler({
    pool: {
      async query(sql) {
        if (sql.includes('FROM students student')) {
          return [[{
            id: 9, schoolId: 4, userId: null, fullName: 'Test Student',
            admissionNumber: 'ADM-42', className: 'P3', attendanceScore: 95,
          }], {}];
        }
        if (sql.includes('FROM attendance')) return [[], {}];
        throw new Error(`Unexpected query: ${sql}`);
      },
    },
    runWithSchoolContext: (context, callback) => {
      contexts.push(context);
      return callback();
    },
    payments: {},
  });
  let responseBody;
  await handler({
    query: { token: 'ussd-test-secret-0123456789abcdef' },
    body: {
      sessionId: 'guest-session',
      serviceCode: '*384*111123',
      phoneNumber: '0781234567',
      text: '2*2*1*ADM-42',
    },
  }, {
    type() { return this; },
    send(value) { responseBody = value; return this; },
  });

  assert.equal(responseBody, 'END Test Student: attendance ntirandikwa. Amanota 95/100.');
  assert.deepEqual(contexts[0], { platformAdmin: true });
  assert.deepEqual(contexts[1], { schoolId: 4, authenticated: false });
});

test('sends USSD checkout prompt to the calling phone for admission-number-only caller', async (t) => {
  const previousToken = process.env.AFRICASTALKING_USSD_TOKEN;
  const previousCode = process.env.AFRICASTALKING_USSD_SERVICE_CODE;
  process.env.AFRICASTALKING_USSD_TOKEN = 'ussd-test-secret-0123456789abcdef';
  process.env.AFRICASTALKING_USSD_SERVICE_CODE = '*384*111123#';
  t.after(() => {
    if (previousToken === undefined) delete process.env.AFRICASTALKING_USSD_TOKEN;
    else process.env.AFRICASTALKING_USSD_TOKEN = previousToken;
    if (previousCode === undefined) delete process.env.AFRICASTALKING_USSD_SERVICE_CODE;
    else process.env.AFRICASTALKING_USSD_SERVICE_CODE = previousCode;
  });

  let checkoutOptions;
  const handler = createUssdHandler({
    pool: {
      async query(sql) {
        if (sql.includes('FROM students student')) {
          return [[{
            id: 9, schoolId: 4, userId: null, fullName: 'Test Student',
            admissionNumber: 'ADM-42', className: 'P3', attendanceScore: 95,
          }], {}];
        }
        throw new Error(`Unexpected query: ${sql}`);
      },
    },
    runWithSchoolContext: (_context, callback) => callback(),
    payments: {
      getUssdBalance: async () => ({ unpaid: 5000, credit: 0 }),
      startUssdCheckout: async (options) => {
        checkoutOptions = options;
        return { status: 202, body: { amount: options.amount } };
      },
    },
  });
  let responseBody;
  await handler({
    query: { token: 'ussd-test-secret-0123456789abcdef' },
    body: {
      sessionId: 'guest-payment-session',
      serviceCode: '*384*111123',
      phoneNumber: '0781234567',
      text: '2*1*1*1*ADM-42*7500',
    },
  }, {
    type() { return this; },
    send(value) { responseBody = value; return this; },
  });

  assert.equal(responseBody, 'END Ubusabe bwa 7,500 RWF bwoherejwe. Emeza ubutumwa kuri iyi telefoni.');
  assert.equal(checkoutOptions.parentId, null);
  assert.equal(checkoutOptions.phoneNumber, '+250781234567');
  assert.equal(checkoutOptions.amount, 7500);
  assert.equal(checkoutOptions.student.admissionNumber, 'ADM-42');
});

test('asks for an amount when the student has no debt and allows a future-use prepayment', async (t) => {
  const previousToken = process.env.AFRICASTALKING_USSD_TOKEN;
  const previousCode = process.env.AFRICASTALKING_USSD_SERVICE_CODE;
  process.env.AFRICASTALKING_USSD_TOKEN = 'ussd-test-secret-0123456789abcdef';
  process.env.AFRICASTALKING_USSD_SERVICE_CODE = '*384*111123#';
  t.after(() => {
    if (previousToken === undefined) delete process.env.AFRICASTALKING_USSD_TOKEN;
    else process.env.AFRICASTALKING_USSD_TOKEN = previousToken;
    if (previousCode === undefined) delete process.env.AFRICASTALKING_USSD_SERVICE_CODE;
    else process.env.AFRICASTALKING_USSD_SERVICE_CODE = previousCode;
  });

  let checkoutOptions;
  const handler = createUssdHandler({
    pool: {
      async query(sql) {
        if (sql.includes('FROM students student')) {
          return [[{
            id: 9, schoolId: 4, userId: null, fullName: 'Test Student',
            admissionNumber: 'ADM-42', className: 'P3', attendanceScore: 95,
          }], {}];
        }
        throw new Error(`Unexpected query: ${sql}`);
      },
    },
    runWithSchoolContext: (_context, callback) => callback(),
    payments: {
      getUssdBalance: async () => ({ unpaid: 0, credit: 1500 }),
      startUssdCheckout: async (options) => {
        checkoutOptions = options;
        return { status: 202, body: { amount: options.amount } };
      },
    },
  });
  const response = { type() { return this; }, send(value) { this.body = value; return this; } };
  const request = (text) => handler({
    query: { token: 'ussd-test-secret-0123456789abcdef' },
    body: {
      sessionId: 'guest-payment-session',
      serviceCode: '*384*111123',
      phoneNumber: '0781234567',
      text,
    },
  }, response);

  await request('1*1*1*1*ADM-42');
  assert.equal(response.body, 'CON School fees unpaid: 0 RWF. Future credit: 1,500 RWF. Enter amount to pay in RWF:');
  assert.equal(checkoutOptions, undefined);

  await request('1*1*1*1*ADM-42*2500');
  assert.equal(response.body, 'END 2,500 RWF payment requested. Approve the prompt on this phone.');
  assert.equal(checkoutOptions.amount, 2500);
});
