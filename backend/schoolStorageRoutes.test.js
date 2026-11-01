const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const { createSchoolStorageRouter } = require('./schoolStorageRoutes');

test('school storage router separates OTP enrollment from OTP-protected account data', () => {
  const router = createSchoolStorageRouter({
    pool: {},
    requireAuth: (_req, _res, next) => next(),
    sendEmail: async () => 'email',
    jwtSecret: 'test-only-secret',
  });
  const paths = router.stack
    .filter((layer) => layer.route)
    .map((layer) => layer.route.path);
  const otpBoundary = router.stack.findIndex((layer) => layer.name === 'requireStorageOtp');
  const overviewIndex = router.stack.findIndex((layer) => layer.route?.path === '/overview');

  assert.ok(paths.includes('/access/request-otp'));
  assert.ok(paths.includes('/access/verify-otp'));
  assert.ok(otpBoundary >= 0);
  assert.ok(overviewIndex > otpBoundary);
});

test('school directors can unlock school storage only after an emailed OTP is verified', async () => {
  const secret = 'storage-test-secret';
  let emailedCode;
  let codeHash;
  let challengeId;
  const router = createSchoolStorageRouter({
    pool: {
      async query(sql, values) {
        if (sql.includes('FROM school_storage_policies')) return [[{ isActive: true }], {}];
        if (sql.includes('FROM users WHERE id =')) return [[{ fullName: 'Director', email: 'director@example.test' }], {}];
        if (sql.includes('COUNT(*) AS total')) return [[{ total: 0 }], {}];
        if (sql.includes('ORDER BY created_at DESC LIMIT 1')) return [[], {}];
        if (sql.includes('INSERT INTO school_storage_access_challenges')) {
          challengeId = values[0];
          codeHash = values[3];
          return [[], {}];
        }
        if (sql.includes('SELECT code_hash AS')) return [[{
          codeHash,
          attempts: 0,
          expiresAt: new Date(Date.now() + 60_000),
          consumedAt: null,
        }], {}];
        return [[], {}];
      },
    },
    requireAuth: (_req, _res, next) => next(),
    sendEmail: async ({ text }) => {
      emailedCode = text.match(/\b\d{6}\b/)?.[0];
      return 'email';
    },
    jwtSecret: secret,
  });
  const user = { role: 'school_director', schoolId: 8, sub: 42, name: 'Director' };
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  const requestHandler = router.stack.find((layer) => layer.route?.path === '/access/request-otp').route.stack.at(-1).handle;
  await requestHandler({ user, storageSchoolId: 8, body: {} }, response);
  assert.equal(response.statusCode, 201);
  assert.equal(response.body.destination, 'd*******@example.test');
  assert.match(emailedCode, /^\d{6}$/);
  assert.equal(codeHash, crypto.createHmac('sha256', secret).update(emailedCode).digest('hex'));

  const verifyResponse = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  const verifyHandler = router.stack.find((layer) => layer.route?.path === '/access/verify-otp').route.stack.at(-1).handle;
  await verifyHandler({ user, storageSchoolId: 8, body: { challengeId, code: emailedCode } }, verifyResponse);
  assert.equal(verifyResponse.statusCode, 200);
  const access = jwt.verify(verifyResponse.body.accessToken, secret);
  assert.equal(access.storageAccess, true);
  assert.equal(access.storageSchoolId, 8);
});

test('school administrator can send a storage help request without an OTP session', async () => {
  let inserted;
  const router = createSchoolStorageRouter({
    pool: {
      async query(sql, values = []) {
        if (sql.includes('INSERT INTO school_storage_support_requests')) {
          inserted = values;
          return [{ affectedRows: 1 }, [{
            id: 21,
            subject: values[2],
            message: values[3],
            status: 'open',
            adminReply: '',
          }]];
        }
        assert.fail(`Unexpected support request query: ${sql}`);
      },
    },
    requireAuth: (_req, _res, next) => next(),
    sendEmail: async () => 'email',
    jwtSecret: 'test-secret',
  });
  const result = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  const handler = router.stack.find((layer) => layer.route?.path === '/support-requests' && layer.route.methods.post).route.stack.at(-1).handle;

  await handler({
    storageSchoolId: 9,
    user: { sub: 5 },
    body: { subject: 'Storage access', message: 'Please help me review our storage.' },
  }, result);

  assert.equal(result.statusCode, 201);
  assert.deepEqual(inserted, [9, 5, 'Storage access', 'Please help me review our storage.']);
  assert.equal(result.body.request.status, 'open');
});

test('school administrator can read only their scoped storage support requests', async () => {
  let selectedValues;
  const router = createSchoolStorageRouter({
    pool: {
      async query(sql, values = []) {
        assert.match(sql, /WHERE school_id = \? AND user_id = \?/);
        selectedValues = values;
        return [[{ id: 21, subject: 'Storage access', status: 'answered', adminReply: 'We can help.' }], {}];
      },
    },
    requireAuth: (_req, _res, next) => next(),
    sendEmail: async () => 'email',
    jwtSecret: 'test-secret',
  });
  const result = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  const handler = router.stack.find((layer) => layer.route?.path === '/support-requests' && layer.route.methods.get).route.stack.at(-1).handle;

  await handler({ storageSchoolId: 9, user: { sub: 5 } }, result);

  assert.deepEqual(selectedValues, [9, 5]);
  assert.equal(result.body.requests[0].adminReply, 'We can help.');
});
