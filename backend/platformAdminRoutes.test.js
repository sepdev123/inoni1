const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createPlatformAdminRouter, validateAcademicYearPayload } = require('./platformAdminRoutes');
const {
  KITOVU_MERCHANT_ID_SETTING,
  KITOVU_USSD_AUTH_SETTING,
  decryptKitovuMerchantId,
  encryptKitovuMerchantId,
  getKitovuMerchantId,
  getKitovuUssdAuthorization,
} = require('./kitovuUssdSecrets');

function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function findHandler(router, routePath, method) {
  return router.stack.find((layer) => layer.route?.path === routePath && layer.route.methods[method])
    .route.stack.at(-1).handle;
}

function createStoragePool({ sharedSchoolId = null } = {}) {
  const connectionQueries = [];
  let quarantineRecord = null;
  const connection = {
    async beginTransaction() {},
    async query(sql, values = []) {
      connectionQueries.push({ sql, values });
      if (sql.includes('INSERT INTO school_storage_quarantine')) {
        quarantineRecord = {
          id: 41,
          originalFilename: values[1],
          quarantineFilename: values[2],
          fileSize: values[3],
          category: values[4],
          sha256: values[5],
        };
        return [{ affectedRows: 1, insertId: quarantineRecord.id }, {}];
      }
      if (sql.includes('FROM school_storage_quarantine') && sql.includes('FOR UPDATE')) return [[quarantineRecord], {}];
      if (sql.includes('UPDATE school_storage_quarantine')) return [{ affectedRows: 1 }, {}];
      if (sql.includes('INSERT INTO platform_admin_audit_logs')) return [{ affectedRows: 1, insertId: 42 }, {}];
      throw new Error(`Unexpected storage transaction query: ${sql}`);
    },
    async commit() {},
    async rollback() {},
    release() {},
  };
  const pool = {
    connectionQueries,
    async getConnection() { return connection; },
    async query(sql) {
      if (sql.includes('information_schema.columns')) return [[{ tableName: 'school_records' }], {}];
      if (sql.includes('SELECT included_categories')) return [[{ includedCategories: ['data', 'pdf'] }], {}];
      if (sql.includes('SELECT DISTINCT value FROM')) return [[{ value: '/uploads/large.pdf' }], {}];
      if (sql.includes('SELECT t.school_id, COALESCE(SUM(pg_column_size(t))')) {
        return [[{ schoolId: 9, bytes: 10, rows: 1 }], {}];
      }
      if (sql.includes('SELECT DISTINCT school_id AS "schoolId", value')) {
        const refs = [{ schoolId: 9, value: '/uploads/large.pdf' }];
        if (sharedSchoolId) refs.push({ schoolId: sharedSchoolId, value: '/uploads/large.pdf' });
        return [refs, {}];
      }
      if (sql.includes('SELECT COALESCE(SUM(bytes), 0)::BIGINT AS bytes')) return [[{ bytes: 10, rows: 1 }], {}];
      throw new Error(`Unexpected storage measurement query: ${sql}`);
    },
  };
  return { pool, connectionQueries, getQuarantineRecord: () => quarantineRecord };
}

test('platform admin router exposes storage optimization and quarantine routes', () => {
  const router = createPlatformAdminRouter({}, (_req, _res, next) => next());
  const routes = router.stack.filter((layer) => layer.route).map((layer) => layer.route.path);

  assert.ok(routes.includes('/storage/schools/:id/optimization'));
  assert.ok(routes.includes('/storage/schools/:id/optimization/quarantine'));
  assert.ok(routes.includes('/storage/schools/:id/optimization/quarantine/:recordId/restore'));
  assert.ok(routes.includes('/integrations/kitovu-ussd'));
  assert.ok(routes.includes('/integrations/kitovu-merchant-id'));
});

test('Kitovu USSD integration overview returns status and payment chart data without secrets', async (t) => {
  const previousAuth = process.env.KITOVUPAY_USSD_AUTH;
  t.after(() => {
    if (previousAuth === undefined) delete process.env.KITOVUPAY_USSD_AUTH;
    else process.env.KITOVUPAY_USSD_AUTH = previousAuth;
  });
  process.env.KITOVUPAY_USSD_AUTH = 'Bearer private-test-secret';
  const pool = {
    async query(sql) {
      if (sql.includes("setting_key = 'kitovu_ussd_enabled'")) return [[{ value: true }], {}];
      if (sql.includes('setting_key = ?')) return [[], {}];
      if (sql.includes('COUNT(*) AS "paymentAttempts"')) return [[{
        paymentAttempts: 8,
        successfulPayments: 6,
        pendingPayments: 1,
        failedPayments: 1,
        amountCollected: '125000',
      }], {}];
      if (sql.includes('WITH days AS')) return [[{
        date: '2026-12-29',
        attempts: 2,
        successful: 1,
        pending: 1,
        failed: 0,
        amountCollected: '25000',
      }], {}];
      throw new Error(`Unexpected Kitovu integration query: ${sql}`);
    },
  };
  const router = createPlatformAdminRouter(pool, (_req, _res, next) => next());
  const result = response();

  await findHandler(router, '/integrations/kitovu-ussd', 'get')({}, result);

  assert.equal(result.body.enabled, true);
  assert.equal(result.body.configured, true);
  assert.equal(result.body.endpoint, '/api/kitovu-ussd');
  assert.equal(result.body.totals.paymentAttempts, 8);
  assert.equal(result.body.daily[0].successful, 1);
  assert.equal(JSON.stringify(result.body).includes('private-test-secret'), false);
});

test('Kitovu USSD can only be enabled when callback authorization is configured and changes are audited', async (t) => {
  const previousAuth = process.env.KITOVUPAY_USSD_AUTH;
  let savedSettings;
  let auditValues;
  const pool = {
    async query(sql, values = []) {
      if (sql.includes('setting_key = ?')) return [[], {}];
      if (sql.includes('INSERT INTO platform_settings')) {
        savedSettings = { sql, values };
        return [{ affectedRows: 1 }, {}];
      }
      if (sql.includes('INSERT INTO platform_admin_audit_logs')) {
        auditValues = values;
        return [{ affectedRows: 1 }, {}];
      }
      throw new Error(`Unexpected Kitovu integration update query: ${sql}`);
    },
  };
  const router = createPlatformAdminRouter(pool, (_req, _res, next) => next());
  const handler = findHandler(router, '/integrations/kitovu-ussd', 'patch');
  const req = { body: { enabled: true }, user: { sub: 7 }, socket: { remoteAddress: '127.0.0.1' } };
  const unconfigured = response();

  delete process.env.KITOVUPAY_USSD_AUTH;
  await handler(req, unconfigured);
  assert.equal(unconfigured.statusCode, 409);
  assert.equal(savedSettings, undefined);

  process.env.KITOVUPAY_USSD_AUTH = 'Bearer private-test-secret';
  t.after(() => {
    if (previousAuth === undefined) delete process.env.KITOVUPAY_USSD_AUTH;
    else process.env.KITOVUPAY_USSD_AUTH = previousAuth;
  });
  const enabled = response();
  await handler(req, enabled);

  assert.equal(enabled.body.enabled, true);
  assert.equal(savedSettings.values[0], 'true');
  assert.equal(savedSettings.values[1], 7);
  assert.equal(auditValues[1], 'kitovu_ussd_enabled');
});

test('Super Admin can save encrypted Kitovu authorization and enable the integration without exposing it', async (t) => {
  const previousJwtSecret = process.env.JWT_SECRET;
  const previousAuth = process.env.KITOVUPAY_USSD_AUTH;
  process.env.JWT_SECRET = 'test-jwt-secret-for-kitovu-ussd-encryption';
  delete process.env.KITOVUPAY_USSD_AUTH;
  t.after(() => {
    if (previousJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousJwtSecret;
    if (previousAuth === undefined) delete process.env.KITOVUPAY_USSD_AUTH;
    else process.env.KITOVUPAY_USSD_AUTH = previousAuth;
  });

  const authorization = 'Bearer kitovu-dashboard-secret';
  let savedSecret;
  const pool = {
    async query(sql, values = []) {
      if (sql.includes('INSERT INTO platform_settings') && values[0] === KITOVU_USSD_AUTH_SETTING) {
        savedSecret = { sql, values };
        return [{ affectedRows: 1 }, {}];
      }
      if (sql.includes('INSERT INTO platform_settings')) return [{ affectedRows: 1 }, {}];
      if (sql.includes('INSERT INTO platform_admin_audit_logs')) return [{ affectedRows: 1 }, {}];
      if (sql.includes('setting_key = ?') && values[0] === KITOVU_USSD_AUTH_SETTING) {
        return [[{ value: JSON.parse(savedSecret.values[1]) }], {}];
      }
      throw new Error(`Unexpected Kitovu secret query: ${sql}`);
    },
  };
  const router = createPlatformAdminRouter(pool, (_req, _res, next) => next());
  const result = response();
  await findHandler(router, '/integrations/kitovu-ussd', 'patch')({
    body: { enabled: true, authSecret: authorization },
    user: { sub: 7 },
    socket: { remoteAddress: '127.0.0.1' },
  }, result);

  assert.equal(result.body.enabled, true);
  assert.equal(result.body.configured, true);
  assert.equal(JSON.stringify(result.body).includes(authorization), false);
  assert.equal(savedSecret.sql.includes('::JSONB'), true);
  assert.equal(savedSecret.values[0], KITOVU_USSD_AUTH_SETTING);
  assert.equal(JSON.stringify(savedSecret.values).includes(authorization), false);
  assert.equal(
    await getKitovuUssdAuthorization({ pool, runWithSchoolContext: (_context, callback) => callback() }),
    authorization,
  );
});

test('Super Admin can configure the system Merchant ID with confirmation and audit it without exposing it', async (t) => {
  const previousJwtSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-jwt-secret-for-kitovu-merchant-id';
  t.after(() => {
    if (previousJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousJwtSecret;
  });

  const merchantId = 'INONI-MERCHANT-1234';
  let savedSetting;
  let auditValues;
  const pool = {
    async query(sql, values = []) {
      if (sql.includes('INSERT INTO platform_settings') && values[0] === KITOVU_MERCHANT_ID_SETTING) {
        savedSetting = { sql, values };
        return [{ affectedRows: 1 }, {}];
      }
      if (sql.includes('INSERT INTO platform_admin_audit_logs')) {
        auditValues = values;
        return [{ affectedRows: 1 }, {}];
      }
      if (sql.includes('setting_key = ?') && values[0] === KITOVU_MERCHANT_ID_SETTING) {
        return [[{ value: JSON.parse(savedSetting.values[1]) }], {}];
      }
      throw new Error(`Unexpected Kitovu Merchant ID query: ${sql}`);
    },
  };
  const router = createPlatformAdminRouter(pool, (_req, _res, next) => next());
  const handler = findHandler(router, '/integrations/kitovu-merchant-id', 'patch');
  const req = {
    body: { merchantId, confirmation: 'NO' },
    user: { sub: 7 },
    socket: { remoteAddress: '127.0.0.1' },
  };
  const unconfirmed = response();

  await handler(req, unconfirmed);
  assert.equal(unconfirmed.statusCode, 400);
  assert.equal(savedSetting, undefined);

  req.body.confirmation = 'UPDATE';
  const result = response();
  await handler(req, result);

  assert.equal(result.body.configured, true);
  assert.equal(result.body.maskedMerchantId.slice(-4), '1234');
  assert.equal(JSON.stringify(result.body).includes(merchantId), false);
  assert.equal(savedSetting.sql.includes('::JSONB'), true);
  assert.equal(savedSetting.values[0], KITOVU_MERCHANT_ID_SETTING);
  assert.equal(JSON.stringify(savedSetting.values).includes(merchantId), false);
  assert.equal(decryptKitovuMerchantId(JSON.parse(savedSetting.values[1])), merchantId);
  assert.equal(auditValues[1], 'kitovu_merchant_id_updated');
  const context = (_context, callback) => callback();
  assert.equal(await getKitovuMerchantId({ pool, runWithSchoolContext: context }), merchantId);

  const status = response();
  await findHandler(router, '/integrations/kitovu-merchant-id', 'get')({}, status);
  assert.equal(status.body.configured, true);
  assert.equal(status.body.maskedMerchantId.slice(-4), '1234');
  assert.equal(JSON.stringify(status.body).includes(merchantId), false);
});

test('generic Super Admin settings response excludes encrypted Kitovu authorization data', async () => {
  const excludedSettingKeys = [KITOVU_USSD_AUTH_SETTING, KITOVU_MERCHANT_ID_SETTING];
  const router = createPlatformAdminRouter({
    async query(sql, values) {
      assert.match(sql, /setting_key NOT IN \(\?, \?\)/);
      assert.deepEqual(values, excludedSettingKeys);
      return [[{ key: 'kitovu_ussd_enabled', value: true }], {}];
    },
  }, (_req, _res, next) => next());
  const result = response();

  await findHandler(router, '/settings', 'get')({}, result);

  assert.deepEqual(result.body.settings, { kitovu_ussd_enabled: true });
  assert.equal(JSON.stringify(result.body).includes(KITOVU_USSD_AUTH_SETTING), false);
  assert.equal(JSON.stringify(result.body).includes(KITOVU_MERCHANT_ID_SETTING), false);
});

test('school deletion OTP is not sent when a separate archive database is unavailable', async () => {
  const router = createPlatformAdminRouter({}, (_req, _res, next) => next());
  const result = response();

  await findHandler(router, '/schools/:id/deletion/request-otp', 'post')({
    params: { id: '8' },
    user: { sub: 5, role: 'super_admin' },
  }, result);

  assert.equal(result.statusCode, 503);
  assert.match(result.body.error, /separate archive database/);
});

test('school deletion OTP is emailed to the active Super Admin and verification issues scoped authorization', async () => {
  const secret = 'school-deletion-test-secret';
  const challengeId = 'c0ffee00-0000-4000-8000-000000000001';
  let emailedCode;
  let verificationLookupSql;
  let verificationSql;
  const pool = {
    async query(sql) {
      if (sql.includes('SELECT id, school_name AS "schoolName"')) return [[{
        id: 8, schoolName: 'Forever King Academy', schoolCode: 'DEFAULT', status: 'active',
      }], []];
      if (sql.includes('SELECT full_name AS "fullName", email')) return [[{
        fullName: 'Platform Admin', email: 'admin@example.com',
      }], []];
      if (sql.includes('SELECT COUNT(*) AS total FROM school_deletion_otp_challenges')) return [[{ total: 0 }], []];
      if (sql.includes('SELECT created_at AS "createdAt" FROM school_deletion_otp_challenges')) return [[], []];
      if (sql.includes('INSERT INTO school_deletion_otp_challenges')) return [{ affectedRows: 1 }, []];
      if (sql.includes('UPDATE school_deletion_otp_challenges') && sql.includes('id <>')) return [{ affectedRows: 1 }, []];
      throw new Error(`Unexpected OTP request query: ${sql}`);
    },
    async getConnection() {
      return {
        async beginTransaction() {},
        async query(sql) {
          if (sql.includes('FROM school_deletion_otp_challenges') && sql.includes('FOR UPDATE')) {
            verificationLookupSql = sql;
            return [[{
              codeHash: crypto.createHmac('sha256', secret).update(emailedCode).digest('hex'),
              attempts: 0,
              expiresAt: new Date(0),
              expired: false,
              verifiedAt: null,
              consumedAt: null,
            }], []];
          }
          if (sql.includes('UPDATE school_deletion_otp_challenges') && sql.includes('verified_at')) {
            verificationSql = sql;
            return [{ affectedRows: 1 }, []];
          }
          throw new Error(`Unexpected OTP verification query: ${sql}`);
        },
        async commit() {},
        async rollback() {},
        release() {},
      };
    },
  };
  const router = createPlatformAdminRouter(pool, (_req, _res, next) => next(), undefined, {}, {
    archivePool: {},
    sendEmail: async ({ to, text }) => {
      assert.equal(to, 'admin@example.com');
      emailedCode = text.match(/\b\d{6}\b/)[0];
      return true;
    },
    jwtSecret: secret,
  });
  const requestResult = response();
  await findHandler(router, '/schools/:id/deletion/request-otp', 'post')({
    params: { id: '8' },
    user: { sub: 5, role: 'super_admin' },
  }, requestResult);

  assert.equal(requestResult.statusCode, 201);
  assert.equal(requestResult.body.destination, 'a****@example.com');
  const verifyResult = response();
  await findHandler(router, '/schools/:id/deletion/verify-otp', 'post')({
    params: { id: '8' },
    body: { challengeId, code: emailedCode },
    user: { sub: 5, role: 'super_admin' },
  }, verifyResult);

  assert.equal(verifyResult.statusCode, 200);
  assert.match(verificationLookupSql, /expires_at <= CURRENT_TIMESTAMP AS expired/);
  const jwt = require('jsonwebtoken');
  const authorization = jwt.verify(verifyResult.body.deletionAuthorization, secret);
  assert.equal(authorization.sub, 5);
  assert.equal(authorization.schoolId, 8);
  assert.equal(authorization.challengeId, challengeId);
  assert.equal(authorization.purpose, 'school_deletion');
  assert.match(verificationSql, /INTERVAL '10 minutes'/);
});

test('resending a school deletion OTP invalidates earlier challenges for that school', async () => {
  const insertedIds = [];
  const invalidationQueries = [];
  const emailedCodes = [];
  let lastCreatedAt = null;
  const pool = {
    async query(sql, values = []) {
      if (sql.includes('SELECT id, school_name AS "schoolName"')) return [[{
        id: 8, schoolName: 'Forever King Academy', schoolCode: 'DEFAULT', status: 'active',
      }], []];
      if (sql.includes('SELECT full_name AS "fullName", email')) return [[{
        fullName: 'Platform Admin', email: 'admin@example.com',
      }], []];
      if (sql.includes('SELECT COUNT(*) AS total FROM school_deletion_otp_challenges')) {
        return [[{ total: insertedIds.length }], []];
      }
      if (sql.includes('SELECT created_at AS "createdAt" FROM school_deletion_otp_challenges')) {
        return [lastCreatedAt ? [{ createdAt: lastCreatedAt }] : [], []];
      }
      if (sql.includes('INSERT INTO school_deletion_otp_challenges')) {
        insertedIds.push(values[0]);
        lastCreatedAt = new Date(Date.now() - 31_000);
        return [{ affectedRows: 1 }, []];
      }
      if (sql.includes('UPDATE school_deletion_otp_challenges') && sql.includes('id <>')) {
        invalidationQueries.push({ sql, values });
        return [{ affectedRows: 1 }, []];
      }
      throw new Error(`Unexpected OTP resend query: ${sql}`);
    },
  };
  const router = createPlatformAdminRouter(pool, (_req, _res, next) => next(), undefined, {}, {
    archivePool: {},
    sendEmail: async ({ to, text }) => {
      assert.equal(to, 'admin@example.com');
      emailedCodes.push(text.match(/\b\d{6}\b/)[0]);
      return true;
    },
    jwtSecret: 'school-deletion-test-secret',
  });
  const handler = findHandler(router, '/schools/:id/deletion/request-otp', 'post');
  const request = { params: { id: '8' }, user: { sub: 5, role: 'super_admin' } };
  const firstResult = response();
  await handler(request, firstResult);
  const resendResult = response();
  await handler(request, resendResult);

  assert.equal(firstResult.statusCode, 201);
  assert.equal(resendResult.statusCode, 201);
  assert.notEqual(firstResult.body.challengeId, resendResult.body.challengeId);
  assert.equal(emailedCodes.length, 2);
  assert.equal(invalidationQueries.length, 2);
  assert.deepEqual(invalidationQueries[1].values, [5, 8, resendResult.body.challengeId]);
  assert.match(invalidationQueries[1].sql, /id <> \?::UUID AND consumed_at IS NULL/);
});

test('Super Admin can archive a school for deletion and restore it during the grace period', async () => {
  const schoolId = 8;
  const challengeId = 'c0ffee00-0000-4000-8000-000000000001';
  const secret = 'school-deletion-test-secret';
  const school = { id: schoolId, schoolName: 'Forever King Academy', schoolCode: 'DEFAULT', status: 'active' };
  const challenge = {
    verifiedAt: new Date(),
    consumedAt: null,
    expired: false,
  };
  const primaryQueries = [];
  const archiveQueries = [];
  let transactionIsolationLevel;
  const primaryConnection = {
    async beginTransaction(isolationLevel) { transactionIsolationLevel = isolationLevel; },
    async query(sql, values = []) {
      primaryQueries.push({ sql, values });
      if (sql.includes('information_schema.columns')) {
        return [[{ tableName: 'classes' }, { tableName: 'users' }], []];
      }
      if (sql.includes('information_schema.table_constraints')) {
        return [[{ tableName: 'classes', columnName: 'id' }, { tableName: 'users', columnName: 'id' }], []];
      }
      if (sql.includes('FROM schools WHERE id = ? FOR UPDATE')) return [[{ ...school }], []];
      if (sql.includes('FROM school_deletion_otp_challenges') && sql.includes('FOR UPDATE')) {
        return [[{ ...challenge }], []];
      }
      if (sql.startsWith('SELECT * FROM public.schools')) {
        return [values[2] === 0 ? [{ ...school }] : [], []];
      }
      if (sql.includes('FROM public."classes"')) {
        return [values[2] === 0 ? [{ id: 2, school_id: schoolId, name: 'P1' }] : [], []];
      }
      if (sql.includes('FROM public."users"')) {
        return [values[2] === 0 ? [{ id: 3, school_id: schoolId, role: 'teacher' }] : [], []];
      }
      if (sql.includes('FROM public."audit_sessions"')) {
        return [values[2] === 0 ? [{ id: 'session', user_id: 3 }] : [], []];
      }
      if (sql.includes('FROM public."otp_challenges"')) {
        return [values[2] === 0 ? [{ id: 'otp', user_id: 3 }] : [], []];
      }
      if (sql.includes("UPDATE schools SET status = 'deleting'")) {
        school.status = 'deleting';
        school.deletionDueAt = values[1];
        school.previousStatus = values[3];
        return [{ affectedRows: 1 }, []];
      }
      if (sql.includes('UPDATE schools SET status = ?')) {
        school.status = values[0];
        school.deletionDueAt = null;
        school.previousStatus = null;
        return [{ affectedRows: 1 }, []];
      }
      if (sql.includes('UPDATE school_deletion_otp_challenges')) {
        challenge.consumedAt = new Date();
        return [{ affectedRows: 1 }, []];
      }
      if (sql.includes('INSERT INTO platform_admin_audit_logs')) return [{ affectedRows: 1 }, []];
      throw new Error(`Unexpected school deletion query: ${sql}`);
    },
    async commit() {},
    async rollback() {},
    release() {},
  };
  const pool = {
    async getConnection() { return primaryConnection; },
  };
  const archiveConnection = {
    async beginTransaction() {},
    async query(sql, values = []) {
      archiveQueries.push({ sql, values });
      return [{ affectedRows: 1 }, []];
    },
    async commit() {},
    async rollback() {},
    release() {},
  };
  const archivePool = { async getConnection() { return archiveConnection; } };
  const router = createPlatformAdminRouter(pool, (_req, _res, next) => next(), undefined, {}, {
    archivePool,
    archiveSchema: 'archive',
    jwtSecret: secret,
  });
  const jwt = require('jsonwebtoken');
  const deletionAuthorization = jwt.sign({
    sub: 5,
    schoolId,
    challengeId,
    purpose: 'school_deletion',
  }, secret, { expiresIn: '10m' });
  const request = {
    params: { id: String(schoolId) },
    body: { deletionAuthorization },
    user: { sub: 5, role: 'super_admin' },
    socket: { remoteAddress: '127.0.0.1' },
  };

  const deletionResult = response();
  await findHandler(router, '/schools/:id/deletion', 'post')(request, deletionResult);

  assert.equal(deletionResult.statusCode, 200);
  assert.equal(transactionIsolationLevel, 'REPEATABLE READ');
  assert.match(deletionResult.body.message, /scheduled for permanent deletion in 7 days/);
  assert.equal(school.status, 'deleting');
  assert.equal(new Date(school.deletionDueAt).getTime() - Date.now() > 6 * 24 * 60 * 60 * 1000, true);
  assert.equal(challenge.consumedAt instanceof Date, true);
  assert.ok(archiveQueries.some(({ sql }) => sql.includes('INSERT INTO "archive"."school_deletion_archives"')));
  const archivedRecordInserts = archiveQueries.filter(({ sql }) => sql.includes('INSERT INTO "archive"."school_deletion_archive_records"'));
  assert.equal(archivedRecordInserts.reduce((count, item) => count + item.values.length / 3, 0), 5);
  assert.ok(primaryQueries.some(({ sql }) => sql.includes("'school_deletion_scheduled'")));
  assert.ok(primaryQueries.some(({ sql }) => sql.includes('expires_at <= CURRENT_TIMESTAMP AS expired')));

  const restoreResult = response();
  await findHandler(router, '/schools/:id/deletion/restore', 'post')(request, restoreResult);

  assert.equal(restoreResult.statusCode, 200);
  assert.match(restoreResult.body.message, /deletion cancelled/);
  assert.equal(school.status, 'active');
  assert.equal(school.deletionDueAt, null);
  assert.ok(archiveQueries.some(({ sql }) => sql.includes('DELETE FROM "archive"."school_deletion_archive_records"')));
  assert.ok(primaryQueries.some(({ sql }) => sql.includes("'school_deletion_cancelled'")));
});

test('Super Admin can add a storage support video using PostgreSQL insert results', async () => {
  const queries = [];
  const router = createPlatformAdminRouter({
    async query(sql, values = []) {
      queries.push({ sql, values });
      if (sql.includes('INSERT INTO school_storage_support')) {
        return [
          { affectedRows: 1, insertId: 7 },
          [{
            id: 7,
            title: values[0],
            videoUrl: values[1],
            supportPhone: values[2],
            resourceType: values[3],
            contentHtml: values[4],
            isPublished: values[5],
            createdAt: '2026-10-27T11:00:00.000Z',
          }],
        ];
      }
      if (sql.includes('INSERT INTO platform_admin_audit_logs')) return [{ affectedRows: 1 }, []];
      throw new Error(`Unexpected storage support query: ${sql}`);
    },
  }, (_req, _res, next) => next());
  const result = response();

  await findHandler(router, '/storage/support', 'post')({
    body: {
      title: 'Storage guidance',
      videoUrl: 'https://www.youtube.com/watch?v=example',
      supportPhone: '+250 788 000 000',
      resourceType: 'video',
    },
    user: { sub: 5 },
    socket: { remoteAddress: '127.0.0.1' },
  }, result);

  assert.equal(result.statusCode, 201);
  assert.equal(result.body.support.id, 7);
  assert.equal(result.body.support.title, 'Storage guidance');
  assert.ok(queries.some(({ sql }) => sql.includes('INSERT INTO platform_admin_audit_logs')));
});

test('Super Admin can publish a sanitized formatted storage support guide', async () => {
  let savedValues;
  const router = createPlatformAdminRouter({
    async query(sql, values = []) {
      if (sql.includes('INSERT INTO school_storage_support')) {
        savedValues = values;
        return [{ affectedRows: 1 }, [{
          id: 8,
          title: values[0],
          videoUrl: values[1],
          supportPhone: values[2],
          resourceType: values[3],
          contentHtml: values[4],
          isPublished: values[5],
        }]];
      }
      if (sql.includes('INSERT INTO platform_admin_audit_logs')) return [{ affectedRows: 1 }, []];
      throw new Error(`Unexpected storage support query: ${sql}`);
    },
  }, (_req, _res, next) => next());
  const result = response();

  await findHandler(router, '/storage/support', 'post')({
    body: {
      resourceType: 'article',
      title: 'Storage guide',
      contentHtml: '<h1 style="font-family:Arial;color:#123456">Guide</h1><script>alert(1)</script><img src="data:image/jpeg;base64,AAAA" onerror="alert(1)">',
    },
    user: { sub: 5 },
    socket: { remoteAddress: '127.0.0.1' },
  }, result);

  assert.equal(result.statusCode, 201);
  assert.equal(savedValues[1], null);
  assert.equal(savedValues[3], 'article');
  assert.match(savedValues[4], /<h1 style="font-family:Arial;color:#123456">Guide<\/h1>/);
  assert.match(savedValues[4], /src="data:image\/jpeg;base64,AAAA"/);
  assert.doesNotMatch(savedValues[4], /script|onerror/);
});

test('Super Admin can reply to a storage support request', async () => {
  const queries = [];
  const router = createPlatformAdminRouter({
    async query(sql, values = []) {
      queries.push({ sql, values });
      if (sql.includes('UPDATE school_storage_support_requests')) {
        return [{ affectedRows: 1 }, [{
          id: 13,
          status: values[0],
          adminReply: values[2],
          schoolId: 9,
        }]];
      }
      if (sql.includes('INSERT INTO platform_admin_audit_logs')) return [{ affectedRows: 1 }, []];
      throw new Error(`Unexpected support request query: ${sql}`);
    },
  }, (_req, _res, next) => next());
  const result = response();

  await findHandler(router, '/storage/support-requests/:id', 'patch')({
    params: { id: '13' },
    body: { status: 'answered', adminReply: 'Please follow the storage guide.' },
    user: { sub: 5 },
    socket: { remoteAddress: '127.0.0.1' },
  }, result);

  assert.equal(result.statusCode, 200);
  assert.equal(result.body.request.status, 'answered');
  assert.ok(queries.some(({ sql, values }) => sql.includes('INSERT INTO platform_admin_audit_logs') && values.includes(9)));
});

test('SDMS categories are loaded from the global category catalog', async () => {
  const router = createPlatformAdminRouter({
    async query(sql) {
      assert.match(sql, /FROM sdms_category_catalog/);
      return [[{ categoryCode: 'custom_trade', categoryName: 'Custom Trade', isActive: true }], {}];
    },
  }, (_req, _res, next) => next());
  const result = response();

  await findHandler(router, '/sdms/categories', 'get')({}, result);

  assert.deepEqual(result.body.categories, [
    { categoryCode: 'custom_trade', categoryName: 'Custom Trade', isActive: true },
  ]);
});

test('Super Admin can add a global SDMS category and audit it transactionally', async () => {
  const queries = [];
  let committed = false;
  const connection = {
    async beginTransaction() {},
    async query(sql, values = []) {
      queries.push({ sql, values });
      return [{ affectedRows: 1, insertId: 7 }, {}];
    },
    async commit() { committed = true; },
    async rollback() {},
    release() {},
  };
  const router = createPlatformAdminRouter({
    async getConnection() { return connection; },
  }, (_req, _res, next) => next());
  const result = response();

  await findHandler(router, '/sdms/categories', 'post')({
    body: { categoryName: 'Arts & Crafts' },
    user: { sub: 5 },
    socket: { remoteAddress: '127.0.0.1' },
  }, result);

  assert.equal(result.statusCode, 201);
  assert.deepEqual(result.body.category, { categoryCode: 'arts_crafts', categoryName: 'Arts & Crafts', isActive: true });
  assert.ok(queries.some(({ sql, values }) => sql.includes('RETURNING category_code') && values[0] === 'arts_crafts'));
  assert.ok(queries.some(({ sql }) => sql.includes('INSERT INTO platform_admin_audit_logs')));
  assert.equal(committed, true);
});

test('Renaming an SDMS category updates existing classes in the same transaction', async () => {
  const queries = [];
  let committed = false;
  const connection = {
    async beginTransaction() {},
    async query(sql, values = []) {
      queries.push({ sql, values });
      if (sql.includes('SELECT category_name AS "categoryName"')) return [[{ categoryName: 'Custom Trade' }], {}];
      return [{ affectedRows: 1 }, {}];
    },
    async commit() { committed = true; },
    async rollback() {},
    release() {},
  };
  const router = createPlatformAdminRouter({ async getConnection() { return connection; } }, (_req, _res, next) => next());
  const result = response();

  await findHandler(router, '/sdms/categories/:code', 'put')({
    params: { code: 'custom_trade' },
    body: { categoryName: 'Creative Arts' },
    user: { sub: 5 },
    socket: { remoteAddress: '127.0.0.1' },
  }, result);

  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.body.category, { categoryCode: 'custom_trade', categoryName: 'Creative Arts' });
  assert.ok(queries.some(({ sql, values }) => sql.includes('UPDATE sdms SET category_name') && values[0] === 'Creative Arts'));
  assert.ok(queries.some(({ sql }) => sql.includes('INSERT INTO platform_admin_audit_logs')));
  assert.equal(committed, true);
});

test('Super Admin can add a class with category, program and level to a selected school', async () => {
  const connectionQueries = [];
  let committed = false;
  const connection = {
    async beginTransaction() {},
    async query(sql) {
      connectionQueries.push(sql);
      if (sql.includes('SELECT id FROM schools')) return [[{ id: 9 }], {}];
      if (sql.includes('FROM sdms_category_catalog') && sql.includes('is_active = TRUE')) return [[{ categoryCode: 'custom_trade', categoryName: 'Custom Trade' }], {}];
      if (sql.includes('FROM academic_years')) return [[{ name: '2026' }], {}];
      if (sql.includes('FROM classes WHERE school_id')) return [[], {}];
      if (sql.includes('INSERT INTO classes')) return [{ affectedRows: 1, insertId: 20 }, {}];
      if (sql.includes('FROM sdms') && sql.includes('WHERE class_id =')) return [[], {}];
      if (sql.includes('INSERT INTO sdms')) return [{ affectedRows: 1, insertId: 21 }, {}];
      if (sql.includes('INSERT INTO platform_admin_audit_logs')) return [{ affectedRows: 1, insertId: 22 }, {}];
      throw new Error(`Unexpected SDMS class creation query: ${sql}`);
    },
    async commit() { committed = true; },
    async rollback() {},
    release() {},
  };
  const router = createPlatformAdminRouter({
    async getConnection() { return connection; },
    async query(sql) { throw new Error(`Class creation must use its transaction: ${sql}`); },
  }, (_req, _res, next) => next());
  const result = response();

  await findHandler(router, '/sdms/schools/:id/classes', 'post')({
    params: { id: '9' },
    body: { className: 'Wood Technology L3', categoryCode: 'custom_trade', programCode: 'WT', programName: 'Wood Technology', levelCode: 'L3' },
    user: { sub: 5 },
    socket: { remoteAddress: '127.0.0.1' },
  }, result);

  assert.equal(result.statusCode, 201);
  assert.equal(result.body.class.categoryCode, 'custom_trade');
  assert.equal(result.body.class.programName, 'Wood Technology');
  assert.equal(result.body.class.levelCode, 'L3');
  assert.ok(connectionQueries.some((sql) => sql.includes('INSERT INTO platform_admin_audit_logs')));
  assert.equal(committed, true);
});

test('Editing an SDMS class synchronizes student assignments without deleting records', async () => {
  const queries = [];
  const connection = {
    async beginTransaction() {},
    async query(sql) {
      queries.push(sql);
      if (sql.includes('FROM classes WHERE id =')) return [[{ id: 20, name: 'Old name', isActive: true }], {}];
      if (sql.includes('FROM sdms_category_catalog') && sql.includes('is_active = TRUE')) return [[{ categoryCode: 'custom_trade', categoryName: 'Custom Trade' }], {}];
      if (sql.includes('SELECT id FROM classes')) return [[], {}];
      if (sql.includes('INSERT INTO platform_admin_audit_logs')) return [{ affectedRows: 1, insertId: 22 }, {}];
      return [{ affectedRows: 1 }, {}];
    },
    async commit() {},
    async rollback() {},
    release() {},
  };
  const router = createPlatformAdminRouter({ async getConnection() { return connection; } }, (_req, _res, next) => next());
  const result = response();

  await findHandler(router, '/sdms/schools/:id/classes/:classId', 'put')({
    params: { id: '9', classId: '20' },
    body: { className: 'New name', categoryCode: 'custom_trade', programCode: '', programName: '', levelCode: '' },
    user: { sub: 5 },
    socket: { remoteAddress: '127.0.0.1' },
  }, result);

  assert.equal(result.statusCode, 200);
  assert.equal(result.body.class.className, 'New name');
  assert.ok(queries.some((sql) => sql.includes('UPDATE students SET class_name =')));
  assert.ok(queries.some((sql) => sql.includes('UPDATE sdms SET category_code =')));
  assert.ok(queries.every((sql) => !/DELETE\s+FROM/i.test(sql)));
});

test('Archiving a category archives its classes but does not delete associated records', async () => {
  const queries = [];
  const connection = {
    async beginTransaction() {},
    async query(sql) {
      queries.push(sql);
      if (sql.includes('FROM sdms_category_catalog WHERE category_code =')) return [[{ categoryName: 'Custom Trade' }], {}];
      if (sql.includes('UPDATE classes c SET is_active = FALSE')) return [{ affectedRows: 2 }, {}];
      if (sql.includes('INSERT INTO platform_admin_audit_logs')) return [{ affectedRows: 1, insertId: 22 }, {}];
      return [{ affectedRows: 1 }, {}];
    },
    async commit() {},
    async rollback() {},
    release() {},
  };
  const router = createPlatformAdminRouter({ async getConnection() { return connection; } }, (_req, _res, next) => next());
  const result = response();

  await findHandler(router, '/sdms/categories/:code', 'patch')({
    params: { code: 'custom_trade' },
    body: { isActive: false },
    user: { sub: 5 },
    socket: { remoteAddress: '127.0.0.1' },
  }, result);

  assert.equal(result.body.archivedClasses, 2);
  assert.ok(queries.some((sql) => sql.includes('UPDATE classes c SET is_active = FALSE')));
  assert.ok(queries.every((sql) => !/DELETE\s+FROM/i.test(sql)));
});

test('SDMS school detail always returns a classes array', async () => {
  const router = createPlatformAdminRouter({
    async query(sql) {
      if (sql.includes('FROM schools WHERE id =')) return [[{ id: 9, schoolName: 'Test school', schoolCode: 'TEST' }], {}];
      if (sql.includes("FROM sdms WHERE school_id =") && sql.includes("entry_type = 'school'")) return [[], {}];
      if (sql.includes('FROM classes c')) return [[], {}];
      throw new Error(`Unexpected SDMS detail query: ${sql}`);
    },
  }, (_req, _res, next) => next());
  const result = response();

  await findHandler(router, '/sdms/schools/:id', 'get')({ params: { id: '9' } }, result);

  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.body.classes, []);
});

test('Super Admin can quarantine and restore a large upload without deleting school records', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fkams-storage-quarantine-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const uploadDirectory = path.join(root, 'uploads');
  const quarantineDirectory = path.join(root, 'quarantine');
  await fs.mkdir(uploadDirectory);
  const originalPath = path.join(uploadDirectory, 'large.pdf');
  await fs.writeFile(originalPath, Buffer.from('%PDF-1.7 safe sample'));

  const { pool, connectionQueries, getQuarantineRecord } = createStoragePool();
  const router = createPlatformAdminRouter(pool, (_req, _res, next) => next(), undefined, {
    uploadDirectory,
    quarantineDirectory,
  });
  const request = {
    params: { id: '9' },
    body: { filename: 'large.pdf', kind: 'large' },
    user: { sub: 5 },
    socket: { remoteAddress: '127.0.0.1' },
  };

  const quarantineResponse = response();
  await findHandler(router, '/storage/schools/:id/optimization/quarantine', 'post')(request, quarantineResponse);

  assert.equal(quarantineResponse.statusCode, 201);
  assert.equal(await fs.stat(originalPath).then(() => true, () => false), false);
  const [quarantineFilename] = await fs.readdir(quarantineDirectory);
  assert.ok(quarantineFilename);
  assert.ok(connectionQueries.some(({ sql }) => sql.includes('INSERT INTO school_storage_quarantine')));
  assert.ok(connectionQueries.some(({ sql }) => sql.includes('INSERT INTO platform_admin_audit_logs')));
  assert.ok(connectionQueries.every(({ sql }) => !/DELETE\s+FROM/i.test(sql)));

  const restoreResponse = response();
  await findHandler(router, '/storage/schools/:id/optimization/quarantine/:recordId/restore', 'post')({
    ...request,
    params: { id: '9', recordId: String(getQuarantineRecord().id) },
    body: {},
  }, restoreResponse);

  assert.equal(restoreResponse.statusCode, 200);
  assert.equal(restoreResponse.body.message, 'File restored. School database records remain unchanged.');
  assert.equal((await fs.readFile(originalPath)).toString(), '%PDF-1.7 safe sample');
  assert.deepEqual(await fs.readdir(quarantineDirectory), []);
  assert.ok(connectionQueries.some(({ sql }) => sql.includes('UPDATE school_storage_quarantine SET restored_at')));
});

test('A file referenced by another school cannot be moved to quarantine', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fkams-storage-shared-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const uploadDirectory = path.join(root, 'uploads');
  await fs.mkdir(uploadDirectory);
  await fs.writeFile(path.join(uploadDirectory, 'large.pdf'), Buffer.from('%PDF-1.7 safe sample'));
  const { pool } = createStoragePool({ sharedSchoolId: 10 });
  const router = createPlatformAdminRouter(pool, (_req, _res, next) => next(), undefined, {
    uploadDirectory,
    quarantineDirectory: path.join(root, 'quarantine'),
  });
  const result = response();

  await findHandler(router, '/storage/schools/:id/optimization/quarantine', 'post')({
    params: { id: '9' },
    body: { filename: 'large.pdf', kind: 'large' },
    user: { sub: 5 },
    socket: { remoteAddress: '127.0.0.1' },
  }, result);

  assert.equal(result.statusCode, 409);
  assert.match(result.body.error, /another school/);
  assert.equal((await fs.readdir(uploadDirectory)).includes('large.pdf'), true);
});

test('Academic year payload accepts three consecutive terms', () => {
  const result = validateAcademicYearPayload({
    name: '2027-2028',
    startDate: '2027-09-01',
    endDate: '2028-07-31',
    setCurrent: true,
    terms: [
      { name: 'Term 1', startDate: '2027-09-01', endDate: '2027-12-15' },
      { name: 'Term 2', startDate: '2028-01-10', endDate: '2028-03-30' },
      { name: 'Term 3', startDate: '2028-04-15', endDate: '2028-07-31' },
    ],
  });
  assert.equal(result.error, undefined);
  assert.equal(result.value.terms.length, 3);
  assert.equal(result.value.setCurrent, true);
});

test('Academic year payload rejects more than three terms', () => {
  const result = validateAcademicYearPayload({
    name: '2027-2028',
    startDate: '2027-09-01',
    endDate: '2028-07-31',
    terms: [
      { name: 'Term 1', startDate: '2027-09-01', endDate: '2027-12-15' },
      { name: 'Term 2', startDate: '2028-01-10', endDate: '2028-03-30' },
      { name: 'Term 3', startDate: '2028-04-15', endDate: '2028-07-31' },
      { name: 'Term 4', startDate: '2028-08-01', endDate: '2028-08-15' },
    ],
  });

  assert.match(result.error, /exactly three/i);
});

test('Academic year payload rejects impossible dates and overlapping terms', () => {
  const impossible = validateAcademicYearPayload({
    name: '2027-2028',
    startDate: '2027-02-30',
    endDate: '2028-07-31',
    terms: [],
  });
  assert.match(impossible.error, /start and end dates/i);

  const overlapping = validateAcademicYearPayload({
    name: '2027-2028',
    startDate: '2027-09-01',
    endDate: '2028-07-31',
    terms: [
      { name: 'Term 1', startDate: '2027-09-01', endDate: '2028-01-20' },
      { name: 'Term 2', startDate: '2028-01-15', endDate: '2028-03-30' },
      { name: 'Term 3', startDate: '2028-04-15', endDate: '2028-07-31' },
    ],
  });
  assert.match(overlapping.error, /consecutive|non-overlapping/i);
});

test('platform-admin terms cannot be ended out of sequence', async () => {
  const queries = [];
  let rollbackCount = 0;
  const connection = {
    async beginTransaction() {},
    async query(sql) {
      queries.push(sql);
      if (sql.includes('SELECT id, status, is_current FROM academic_years')) {
        return [[{ id: 1, status: 'active', is_current: true }], []];
      }
      if (sql.includes('SELECT id, term_number, status FROM academic_year_terms')) {
        return [[{ id: 12, term_number: 2, status: 'upcoming' }], []];
      }
      if (sql.includes('SELECT COUNT(*) AS total FROM academic_year_terms')) return [[{ total: 3 }], []];
      if (sql.includes('SELECT MIN(term_number)')) return [[{ term_number: 1 }], []];
      throw new Error(`Unexpected term-end query: ${sql}`);
    },
    async commit() {},
    async rollback() { rollbackCount += 1; },
    release() {},
  };
  const router = createPlatformAdminRouter({ async getConnection() { return connection; } }, (_req, _res, next) => next());
  const result = response();

  await findHandler(router, '/academic-years/:yearId/terms/:termId/end', 'post')({
    params: { yearId: '1', termId: '12' },
  }, result);

  assert.equal(result.statusCode, 409);
  assert.match(result.body.error, /in order/i);
  assert.equal(rollbackCount, 1);
  assert.equal(queries.some((sql) => sql.includes('UPDATE academic_year_terms')), false);
});

test('platform-admin cannot end all terms at once', async () => {
  const router = createPlatformAdminRouter({}, (_req, _res, next) => next());
  const result = response();

  await findHandler(router, '/academic-years/:id/terms/end-all', 'post')({
    params: { id: '1' },
  }, result);

  assert.equal(result.statusCode, 409);
  assert.match(result.body.error, /individually in order/i);
});

test('platform-admin academic-year endpoints cannot bypass current-year rollover', async () => {
  const queries = [];
  let rollbackCount = 0;
  const connection = {
    async beginTransaction() {},
    async query(sql) {
      queries.push(sql);
      if (sql.includes('SELECT id FROM academic_years WHERE LOWER(name)')) return [[], []];
      if (sql.includes('SELECT id FROM academic_years WHERE is_current = TRUE')) return [[{ id: 1 }], []];
      if (sql.includes('SELECT id, name, status FROM academic_years')) {
        return [[{ id: 2, name: '2027-2028', status: 'planning' }], []];
      }
      throw new Error(`Unexpected academic-year query: ${sql}`);
    },
    async commit() {},
    async rollback() { rollbackCount += 1; },
    release() {},
  };
  const pool = { async getConnection() { return connection; } };
  const router = createPlatformAdminRouter(pool, (_req, _res, next) => next());
  const createResult = response();
  const setCurrentResult = response();
  const year = {
    name: '2027-2028',
    startDate: '2027-09-01',
    endDate: '2028-07-31',
    setCurrent: true,
    terms: [
      { name: 'Term 1', startDate: '2027-09-01', endDate: '2027-12-15' },
      { name: 'Term 2', startDate: '2028-01-10', endDate: '2028-03-30' },
      { name: 'Term 3', startDate: '2028-04-15', endDate: '2028-07-31' },
    ],
  };

  await findHandler(router, '/academic-years', 'post')({ body: year, user: { sub: 5 } }, createResult);
  await findHandler(router, '/academic-years/:id/set-current', 'post')({
    params: { id: '2' }, user: { sub: 5 },
  }, setCurrentResult);

  assert.equal(createResult.statusCode, 409);
  assert.equal(setCurrentResult.statusCode, 409);
  assert.match(createResult.body.error, /close and archive/i);
  assert.match(setCurrentResult.body.error, /close and archive/i);
  assert.equal(queries.some((sql) => sql.includes('UPDATE academic_years')), false);
  assert.equal(rollbackCount, 2);
});

test('Super Admin can add a person to a specific school with a supported role', async () => {
  const queries = [];
  let committed = false;
  const connection = {
    async beginTransaction() {},
    async query(sql, values = []) {
      queries.push({ sql, values });
      if (sql.includes('SELECT id FROM schools')) return [[{ id: 9 }], {}];
      if (sql.includes('SELECT id FROM users WHERE LOWER(username)')) return [[], {}];
      if (sql.includes('INSERT INTO users')) return [{ affectedRows: 1, insertId: 44 }, {}];
      if (sql.includes('INSERT INTO platform_admin_audit_logs')) return [{ affectedRows: 1, insertId: 45 }, {}];
      throw new Error(`Unexpected school user query: ${sql}`);
    },
    async commit() { committed = true; },
    async rollback() {},
    release() {},
  };
  const router = createPlatformAdminRouter({
    async getConnection() { return connection; },
  }, (_req, _res, next) => next());
  const result = response();

  await findHandler(router, '/users', 'post')({
    body: {
      fullName: 'Alice Tester',
      username: 'alice.teacher',
      email: 'alice@example.com',
      phone: '+250788000000',
      password: 'StrongPass123',
      role: 'teacher',
      schoolId: 9,
    },
    user: { sub: 5 },
    socket: { remoteAddress: '127.0.0.1' },
  }, result);

  assert.equal(result.statusCode, 201);
  assert.equal(result.body.user.schoolId, 9);
  assert.equal(result.body.user.role, 'teacher');
  assert.ok(queries.some(({ sql }) => sql.includes('INSERT INTO platform_admin_audit_logs')));
  assert.equal(committed, true);
});

test('platform announcement reaches all active users except students and reports email results', async () => {
  const queries = [];
  const sent = [];
  const recipients = [
    { id: 21, fullName: 'Teacher', email: ' teacher@example.com ' },
    { id: 22, fullName: 'Parent', email: 'parent@example.com' },
    { id: 23, fullName: 'Guardian', email: null },
  ];
  const router = createPlatformAdminRouter({
    async query(sql, values = []) {
      queries.push({ sql, values });
      if (sql.includes('SELECT id, full_name AS fullName, email, phone FROM users')) {
        assert.match(sql, /role <> 'student'/);
        return [recipients, {}];
      }
      if (sql.includes('INSERT INTO notifications')) {
        assert.match(sql, /role <> 'student'/);
        return [{ affectedRows: recipients.length }, {}];
      }
      if (sql.includes('INSERT INTO platform_admin_audit_logs')) return [{ affectedRows: 1 }, {}];
      throw new Error(`Unexpected platform notification query: ${sql}`);
    },
  }, (_req, _res, next) => next(), async (payload) => {
    sent.push(payload);
    return { email: payload.recipientId === 21 ? 'sent' : 'not_sent' };
  });
  const result = response();

  await findHandler(router, '/notifications', 'post')({
    body: { title: 'System update', message: 'Maintenance begins soon.', audience: 'all_non_students' },
    user: { sub: 5 },
    socket: { remoteAddress: '127.0.0.1' },
  }, result);

  assert.equal(result.statusCode, 201);
  assert.equal(result.body.recipientCount, recipients.length);
  assert.equal(result.body.emailSentCount, 1);
  assert.equal(result.body.emailFailedCount, 1);
  assert.equal(result.body.emailSkippedCount, 1);
  assert.deepEqual(sent.map(({ recipientId, channels }) => [recipientId, channels]), [
    [21, ['email']],
    [22, ['email']],
  ]);
  assert.ok(queries.some(({ sql }) => sql.includes('INSERT INTO notifications')));
});

test('School user creation rejects legacy admin and platform roles without database access', async () => {
  const router = createPlatformAdminRouter({
    async getConnection() { throw new Error('Database access should not occur'); },
  }, (_req, _res, next) => next());
  for (const role of ['admin', 'super_admin']) {
    const result = response();
    await findHandler(router, '/users', 'post')({
      body: {
        fullName: 'Invalid Role',
        username: `invalid.${role}`,
        email: `${role}@example.com`,
        password: 'StrongPass123',
        role,
        schoolId: 9,
      },
    }, result);

    assert.equal(result.statusCode, 400);
    assert.match(result.body.error, /supported school role/i);
  }
});