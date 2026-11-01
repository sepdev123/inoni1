const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createPlatformAdminRouter } = require('./platformAdminRoutes');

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