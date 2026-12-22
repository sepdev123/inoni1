const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const sharp = require('sharp');
const {
  createFinancePaymentCategoryChangeRouter,
  buildReportPdf,
  cents,
  loadReportImages,
  positiveAmountString,
  validateContacts,
} = require('./financePaymentCategoryChangeRoutes');

function createResponse() {
  return {
    statusCode: 200,
    headers: {},
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    send(body) { this.body = body; return this; },
  };
}

function getHandler(router, method, path) {
  const layer = router.stack.find((item) => item.route?.path === path && item.route.methods[method]);
  assert.ok(layer, `${method.toUpperCase()} ${path} route exists`);
  return layer.route.stack.at(-1).handle;
}

function createRouter(pool, helpers = {}) {
  return createFinancePaymentCategoryChangeRouter({
    pool,
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    getEffectiveSchoolId: (user) => user.schoolId,
    isPlatformAdminRole: (role) => role === 'super_admin',
    sendPermissionEmail: async () => true,
    sendWhatsAppNotification: async () => ({ sent: true }),
    publicAppUrl: 'https://school.example',
    ...helpers,
  });
}

test('payment change amounts parse exact cents and reject invalid values', () => {
  assert.equal(cents('125.4'), 12540);
  assert.equal(cents('125.45'), 12545);
  assert.equal(cents('-1.00'), null);
  assert.equal(cents('1.999'), null);
  assert.equal(positiveAmountString('0'), null);
  assert.equal(positiveAmountString('10.25'), '10.25');
});

test('payment change requires at least one valid parent contact', () => {
  assert.equal(validateContacts({}), null);
  assert.equal(validateContacts({ parentEmail: 'not-an-email' }), null);
  assert.deepEqual(validateContacts({ parentEmail: ' Parent@Example.com ', parentPhone: '+250 788 123 456' }), {
    email: 'parent@example.com',
    phone: '+250 788 123 456',
  });
});

test('super admin payment category student search includes all schools', async () => {
  let query;
  const handler = getHandler(createRouter({
    async query(sql, values) {
      query = { sql, values };
      return [[{ id: 8, fullName: 'Student', schoolId: 4, schoolName: 'School A' }]];
    },
  }, { isPlatformAdminRole: (role) => role === 'super_admin' }), 'get', '/students');
  const response = createResponse();

  await handler({ user: { role: 'super_admin' }, query: { search: 'Student' } }, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(query.values, ['%Student%', '%Student%']);
  assert.doesNotMatch(query.sql, /student\.school_id = \?/);
  assert.deepEqual(response.body.students, [{ id: 8, fullName: 'Student', schoolId: 4, schoolName: 'School A' }]);
});

test('school WebP logo and student upload are loaded and normalized for PDF embedding', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fkams-report-images-'));
  const uploads = path.join(root, 'uploads');
  const schoolLogoDirectory = path.join(uploads, 'schools');
  await fs.mkdir(schoolLogoDirectory, { recursive: true });
  const logoName = '550e8400-e29b-41d4-a716-446655440000.webp';
  const photoName = '0123456789abcdef0123456789abcdef';
  try {
    await fs.writeFile(
      path.join(schoolLogoDirectory, logoName),
      await sharp({ create: { width: 40, height: 40, channels: 4, background: '#175365' } }).webp().toBuffer(),
    );
    await fs.writeFile(
      path.join(uploads, photoName),
      await sharp({ create: { width: 40, height: 50, channels: 4, background: '#f3c7a5' } }).jpeg().toBuffer(),
    );
    const images = await loadReportImages({
      logoUrl: `https://school.example/uploads/schools/${logoName}`,
      reportSnapshot: { photoKey: `https://school.example/uploads/${photoName}` },
    }, 'https://school.example', schoolLogoDirectory);

    assert.ok(images.schoolLogo?.length > 0);
    assert.ok(images.studentPhoto?.length > 0);
    assert.equal((await sharp(images.schoolLogo).metadata()).format, 'png');
    assert.equal((await sharp(images.studentPhoto).metadata()).format, 'png');
    const apiPathLogo = await loadReportImages({
      logoUrl: `https://school.example/api/uploads/schools/${logoName}`,
    }, 'https://school.example', schoolLogoDirectory);
    assert.deepEqual(apiPathLogo.schoolLogo, images.schoolLogo);
    const pdf = await buildReportPdf({
      reportCode: 'PC-IMAGE-REPORT',
      reportSnapshot: {
        photoKey: `https://school.example/uploads/${photoName}`,
        className: 'S3A',
        financeSummary: [],
      },
      logoUrl: `https://school.example/uploads/schools/${logoName}`,
      schoolName: 'Test School',
      schoolPhone: '+250 788 000 000',
      schoolEmail: 'school@example.com',
      studentName: 'Test Student',
      admissionNumber: 'A-100',
      fromCategory: 'school_fees',
      toCategory: 'feeding',
      amount: '50000.00',
      sourceBalanceBefore: '150000.00',
      sourceBalanceAfter: '100000.00',
      destinationBalanceBefore: '0.00',
      destinationBalanceAfter: '50000.00',
      createdByName: 'Test Accountant',
      createdByRole: 'accountant',
      createdAt: new Date('2026-10-21T08:00:00.000Z'),
      reason: 'The parent requested this payment correction.',
    }, 'https://school.example', schoolLogoDirectory);
    assert.ok((pdf.toString('latin1').match(/\/Subtype\s*\/Image/g) || []).length >= 2);
    assert.equal(await loadReportImages({
      logoUrl: 'https://school.example/uploads/schools/550e8400-e29b-41d4-a716-446655440000.svg',
      reportSnapshot: { photoKey: 'https://school.example/uploads/../../secret' },
    }, 'https://school.example', schoolLogoDirectory).then((loaded) => loaded.schoolLogo), null);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('payment transfer rejects missing parent contacts before opening a transaction', async () => {
  const handler = getHandler(createRouter({
    async getConnection() { assert.fail('Must validate contacts before opening a database transaction.'); },
  }), 'post', '/transfers');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', schoolId: 7, sub: 2 },
    body: {
      studentId: 11, fromCategory: 'school_fees', toCategory: 'feeding',
      amount: '25.00', reason: 'Payment was recorded in the wrong category.',
    },
  }, response);

  assert.equal(response.statusCode, 400);
  assert.match(response.body.error, /email and\/or telephone/);
});

test('payment transfer requires a reason before opening a transaction', async () => {
  const handler = getHandler(createRouter({
    async getConnection() { assert.fail('Must validate the reason before opening a database transaction.'); },
  }), 'post', '/transfers');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', schoolId: 7, sub: 2 },
    body: {
      studentId: 11, fromCategory: 'school_fees', toCategory: 'feeding',
      amount: '25.00', parentEmail: 'parent@example.com',
    },
  }, response);

  assert.equal(response.statusCode, 400);
  assert.match(response.body.error, /reason/);
});

test('payment transfer splits the source payment, creates destination entry, report and PDF notification', async () => {
  const statements = [];
  let transactionCommitted = false;
  let emailedPdf = false;
  const connection = {
    async beginTransaction() {},
    async commit() { transactionCommitted = true; },
    async rollback() { assert.fail('The valid payment transfer should commit.'); },
    release() {},
    async query(sql, params) {
      statements.push({ sql, params });
      if (sql.includes('SELECT student.class_name AS "className"')) {
        assert.match(sql, /COALESCE\(NULLIF\(student\.photo_key, ''\), student_user\.photo_key\) AS "photoKey"/);
        return [[{
          className: 'S3A', photoKey: 'https://school.example/uploads/0123456789abcdef0123456789abcdef',
          parentName: 'Test Parent',
          profileParentEmail: 'parent@example.com', profileParentPhone: '+250788000000',
          schoolAddress: 'Kigali', schoolDistrict: 'Gasabo', schoolSector: 'Kimironko',
        }]];
      }
      if (sql.includes('COALESCE((SELECT SUM(payment.amount)')) {
        if (sql.includes('FROM fees payment')) return [[{ expected: '200.00', paid: '65.00' }]];
        if (sql.includes('FROM feeding_finance_payments payment')) return [[{ expected: '100.00', paid: '55.00' }]];
        return [[{ expected: '0.00', paid: '0.00' }]];
      }
      if (sql.includes('FROM students student JOIN schools')) {
        return [[{ id: 11, schoolId: 7, studentName: 'Test Student', admissionNumber: 'A-11', schoolName: 'Test School' }]];
      }
      if (sql.includes('FROM fees') && sql.includes('FOR UPDATE')) {
        return [[{ id: 21, studentId: 11, amount: '100.00', reference: 'FEE-21', paidAt: '2026-10-01T00:00:00.000Z', schoolId: 7, recordedBy: null }]];
      }
      if (sql.includes('FROM feeding_finance_payments') && sql.includes('FOR UPDATE')) {
        return [[{ id: 31, studentId: 11, amount: '20.00', reference: 'MEAL-31', paidAt: '2026-10-02T00:00:00.000Z', schoolId: 7, recordedBy: 2 }]];
      }
      if (sql.startsWith('UPDATE fees')) return [{ affectedRows: 1 }, []];
      if (sql.startsWith('INSERT INTO feeding_finance_payments')) return [{ insertId: 41 }, []];
      if (sql.includes('INSERT INTO payment_category_changes')) return [{ insertId: 51 }, []];
      if (sql.includes('INSERT INTO payment_category_change_revisions')) return [{ insertId: 61 }, []];
      assert.fail(`Unexpected transaction query: ${sql}`);
    },
  };
  const report = {
    id: 51,
    reportCode: 'PC-A1B2C3D4',
    schoolId: 7,
    studentId: 11,
    studentName: 'Test Student',
    admissionNumber: 'A-11',
    fromCategory: 'school_fees',
    toCategory: 'feeding',
    amount: '35.00',
    sourceBalanceAfter: '65.00',
    destinationBalanceAfter: '55.00',
    parentEmail: 'parent@example.com',
    parentPhone: null,
    createdByName: 'Accountant',
    schoolName: 'Test School',
    createdAt: new Date('2026-10-21T08:00:00Z'),
    reportSnapshot: {
      className: 'S3A',
      parentName: 'Test Parent',
      financeSummary: [
        { key: 'school_fees', label: 'School Fees', expected: '200.00', paid: '65.00', remaining: '135.00', status: 'Outstanding' },
        { key: 'feeding', label: 'School Feeding', expected: '100.00', paid: '55.00', remaining: '45.00', status: 'Outstanding' },
        { key: 'transport', label: 'Transport', expected: '0.00', paid: '0.00', remaining: '0.00', status: 'Not configured' },
        { key: 'uniform', label: 'School Uniform', expected: '0.00', paid: '0.00', remaining: '0.00', status: 'Not configured' },
        { key: 'materials', label: 'School Materials', expected: '0.00', paid: '0.00', remaining: '0.00', status: 'Not configured' },
      ],
      totals: { expected: '300.00', paid: '120.00', remaining: '180.00' },
    },
  };
  const router = createRouter({
    async getConnection() { return connection; },
    async query(sql) {
      if (sql.includes('FROM payment_category_changes change')) return [[report]];
      assert.fail(`Unexpected pool query: ${sql}`);
    },
  }, {
    async sendPermissionEmail(options) {
      emailedPdf = options.attachments?.[0]?.content?.subarray(0, 4).toString() === '%PDF';
      return true;
    },
  });
  const handler = getHandler(router, 'post', '/transfers');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', schoolId: 7, sub: 2 },
    body: {
      studentId: 11, fromCategory: 'school_fees', toCategory: 'feeding',
      amount: '35.00', parentEmail: 'parent@example.com',
      reason: 'The parent intended to pay feeding fees.',
    },
  }, response);

  assert.equal(response.statusCode, 201);
  assert.equal(transactionCommitted, true);
  assert.equal(emailedPdf, true);
  assert.deepEqual(response.body.deliveryResults, [{ channel: 'email', sent: true }]);
  assert.equal(statements.find(({ sql }) => sql.startsWith('UPDATE fees')).params[0], '65.00');
  assert.equal(statements.find(({ sql }) => sql.startsWith('INSERT INTO feeding_finance_payments')).params[2], '35.00');
  assert.equal(statements.find(({ sql }) => sql.includes('INSERT INTO payment_category_changes')).params[8], '20.00');
  assert.equal(statements.find(({ sql }) => sql.includes('INSERT INTO payment_category_changes')).params[9], '55.00');
  assert.equal(statements.find(({ sql }) => sql.includes('INSERT INTO payment_category_changes')).params[12], 'The parent intended to pay feeding fees.');
  const savedSnapshot = JSON.parse(statements.find(({ sql }) => sql.includes('INSERT INTO payment_category_changes')).params[16]);
  assert.equal(savedSnapshot.photoKey, 'https://school.example/uploads/0123456789abcdef0123456789abcdef');
  assert.equal(savedSnapshot.financeSummary.length, 5);
  assert.deepEqual(savedSnapshot.financeSummary.slice(0, 2).map(({ paid }) => paid), ['65.00', '55.00']);
  assert.deepEqual(savedSnapshot.totals, { expected: '300.00', paid: '120.00', remaining: '180.00' });
});
