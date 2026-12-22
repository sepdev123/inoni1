const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  buildPaymentHistoryPdf,
  createFinancePaymentHistoryRouter,
  formatReportPeriodDate,
  validDate,
} = require('./financePaymentHistoryRoutes');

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

function getHandler(router, method, routePath) {
  const layer = router.stack.find((item) => item.route?.path === routePath && item.route.methods[method]);
  assert.ok(layer, `${method.toUpperCase()} ${routePath} route exists`);
  return layer.route.stack.at(-1).handle;
}

function createRouter(pool, options = {}) {
  return createFinancePaymentHistoryRouter({
    pool,
    requireAuth: (_req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    getEffectiveSchoolId: (user) => user.schoolId ?? null,
    isPlatformAdminRole: (role) => role === 'super_admin',
    sendPermissionEmail: async () => true,
    publicAppUrl: 'https://school.example',
    schoolLogoDirectory: path.join(os.tmpdir(), 'fkams-test-uploads', 'schools'),
    ...options,
  });
}

test('payment history validates ISO calendar dates', () => {
  assert.equal(validDate('2026-10-21'), true);
  assert.equal(validDate('2026-02-30'), false);
  assert.equal(validDate('2026/10/21'), false);
});

test('payment history report period uses clear day/month/year dates', () => {
  assert.equal(formatReportPeriodDate('2026-10-01'), '01/10/2026');
  assert.equal(formatReportPeriodDate(new Date('2026-10-21T00:00:00.000Z')), '21/10/2026');
  assert.equal(formatReportPeriodDate('invalid'), 'Date unavailable');
});

test('payment history PDF matches the downloadable one-page portrait school report', async () => {
  const report = {
    reportCode: 'PH-ONEPAGE',
    schoolCode: 'TEST',
    schoolName: 'Test School',
    schoolAddress: 'School Road',
    schoolPhone: '0780000000',
    schoolEmail: 'info@test.example',
    studentName: 'Parent Child',
    admissionNumber: 'A-8',
    className: 'S1A',
    startDate: '2026-10-01',
    endDate: '2026-10-21',
    requestedByName: 'Accountant',
    requestedByRole: 'accountant',
    recipientEmail: 'parent@example.com',
    createdAt: '2026-10-21T12:00:00.000Z',
    paymentRows: Array.from({ length: 12 }, (_, index) => ({
      category: 'School Fees',
      amount: '100.00',
      reference: `FEE-${index}`,
      paidAt: '2026-10-20T10:00:00.000Z',
      channel: 'manual',
      status: 'paid',
      recordedBy: 'Accountant',
    })),
    financeSummary: {
      academicYear: '2026',
      categories: [
        ['School Fees', '5000.00', '1000.00', '4000.00'],
        ['School Feeding', '2000.00', '500.00', '1500.00'],
        ['Transport', '1000.00', '200.00', '800.00'],
        ['School Uniform', '1500.00', '0.00', '1500.00'],
        ['School Material', '800.00', '0.00', '800.00'],
      ].map(([label, expected, paid, remaining]) => ({
        label, expected, paid, remaining, status: 'Outstanding',
      })),
      totals: { expected: '10300.00', paid: '1700.00', remaining: '8600.00' },
    },
    photoKey: null,
    logoUrl: null,
  };

  const pdf = await buildPaymentHistoryPdf(
    report,
    'https://school.example',
    path.join(os.tmpdir(), 'fkams-test-uploads', 'schools'),
  );

  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  const pdfContents = pdf.toString('latin1');
  assert.equal((pdfContents.match(/\/Type\s*\/Page\b/g) || []).length, 1);
  assert.match(pdfContents, /\/MediaBox\s*\[\s*0\s+0\s+595\.28\s+841\.89\s*\]/);
});

test('payment history PDF rejects records that cannot fit on one page', async () => {
  await assert.rejects(
    buildPaymentHistoryPdf({ reportCode: 'PH-TOO-MANY', paymentRows: Array(13).fill({}) }),
    /one-page report supports up to 12 records/,
  );
});

test('parent student search is restricted to linked students and their own email', async () => {
  let query;
  const handler = getHandler(createRouter({
    async query(sql, values) {
      query = { sql, values };
      return [[{
        id: 8, fullName: 'Parent Child', admissionNumber: 'A-8',
        schoolId: 4, parentEmail: 'parent@example.com',
      }]];
    },
  }), 'get', '/students');
  const response = createResponse();

  await handler({ user: { role: 'parent', schoolId: 4, sub: 22 }, query: { search: 'A-8' } }, response);

  assert.equal(response.statusCode, 200);
  assert.match(query.sql, /JOIN parent_students link/);
  assert.match(query.sql, /parent\.id = link\.parent_id/);
  assert.deepEqual(query.values, [22, 4, '%A-8%', '%A-8%']);
});

test('super admin payment history student search includes all schools', async () => {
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

test('parent report history is linked-student scoped and paginated', async () => {
  const queries = [];
  const handler = getHandler(createRouter({
    async query(sql, values) {
      queries.push({ sql, values });
      if (sql.includes('SELECT COUNT(*)::INTEGER AS total')) return [[{ total: 101 }]];
      if (sql.includes('SELECT report.id')) return [[{ id: 101, reportCode: 'PH-101' }]];
      assert.fail(`Unexpected query: ${sql}`);
    },
  }), 'get', '/reports');
  const response = createResponse();

  await handler({
    user: { role: 'parent', schoolId: 4, sub: 22 },
    query: { page: '2' },
  }, response);

  assert.equal(response.body.total, 101);
  assert.equal(response.body.page, 2);
  assert.deepEqual(response.body.reports, [{ id: 101, reportCode: 'PH-101' }]);
  assert.match(queries[0].sql, /parent_students link/);
  assert.deepEqual(queries[0].values, [22, 4]);
  assert.match(queries[1].sql, /parent_students link/);
  assert.match(queries[1].sql, /report\.payment_rows AS "paymentRows"/);
  assert.deepEqual(queries[1].values, [22, 4, 100]);
});

test('staff payment history saves payment snapshot and emails a generated PDF', async () => {
  const queries = [];
  let emailedPdf = false;
  const report = {
    id: 91,
    reportCode: 'PH-TESTREPORT',
    schoolId: 4,
    studentId: 8,
    requestedBy: 31,
    requestedByRole: 'accountant',
    requestedByName: 'School Accountant',
    recipientEmail: 'parent@example.com',
    startDate: '2026-10-01',
    endDate: '2026-10-21',
    paymentRows: [{
      category: 'School Fees', amount: '1000.00', reference: 'FEE-1',
      paidAt: '2026-10-20T10:00:00.000Z', channel: 'manual',
      status: 'paid', recordedBy: 'School Accountant',
    }],
    totalPaid: '1000.00',
    financeSummary: {
      academicYear: '2026',
      categories: [{
        label: 'School Fees', expected: '5000.00', paid: '1000.00',
        remaining: '4000.00', status: 'Outstanding',
      }],
      totals: { expected: '5000.00', paid: '1000.00', remaining: '4000.00' },
    },
    createdAt: '2026-10-21T12:00:00.000Z',
    studentName: 'Parent Child',
    admissionNumber: 'A-8',
    className: 'S1A',
    photoKey: null,
    schoolName: 'Test School',
    logoUrl: null,
    schoolPhone: null,
    schoolEmail: null,
    schoolAddress: null,
  };
  const handler = getHandler(createRouter({
    async query(sql, values) {
      queries.push({ sql, values });
      if (sql.includes('SELECT student.id, student.school_id AS "schoolId"')) {
        return [[{ id: 8, schoolId: 4 }]];
      }
      if (sql.includes('SELECT student.class_name AS "className"')) {
        return [[{
          className: 'S1A', photoKey: null, parentName: 'Parent',
          profileParentEmail: 'parent@example.com', profileParentPhone: '0780000000',
          schoolAddress: 'School Road', schoolDistrict: 'District', schoolSector: 'Sector',
        }]];
      }
      if (sql.includes('SELECT COALESCE(')) {
        return [[{ expected: '5000.00', paid: '1000.00' }]];
      }
      if (sql.includes('WITH finance_payments AS')) {
        assert.match(sql, /platform_finance_payment_events/);
        assert.match(sql, /mobile_payment_transactions/);
        assert.match(sql, /event\.event_type = 'cancelled'/);
        assert.deepEqual(values, [
          8, 4, '2026-10-01', '2026-10-21',
          8, 4, '2026-10-01', '2026-10-21',
          8, 4, '2026-10-01', '2026-10-21',
          8, 4, '2026-10-01', '2026-10-21',
          8, 4, '2026-10-01', '2026-10-21',
          8, 4, '2026-10-01', '2026-10-21',
          8, 4, '2026-10-01', '2026-10-21',
        ]);
        return [[{
          category: 'School Fees', amount: '1000.00', reference: 'FEE-1',
          paidAt: '2026-10-20T10:00:00.000Z', channel: 'manual',
          status: 'paid', recordedBy: 'School Accountant',
        }]];
      }
      if (sql.includes('INSERT INTO finance_payment_history_reports')) {
        assert.equal(values[0].startsWith('PH-'), true);
        assert.equal(values[1], 4);
        assert.equal(values[2], 8);
        assert.equal(values[5], 'parent@example.com');
        assert.equal(values[6], '2026-10-01');
        assert.equal(values[7], '2026-10-21');
        assert.equal(JSON.parse(values[8])[0].reference, 'FEE-1');
        const summary = JSON.parse(values[9]);
        assert.equal(summary.categories[0].label, 'School Fees');
        assert.equal(summary.parentName, 'Parent');
        assert.equal(summary.parentPhone, '0780000000');
        assert.equal(values[10], '1000.00');
        return [{ insertId: 91 }, []];
      }
      if (sql.includes('SELECT report.id')) return [[report]];
      if (sql.includes('UPDATE finance_payment_history_reports')) {
        assert.deepEqual(values, [true, null, 91, 4]);
        return [{ affectedRows: 1 }, []];
      }
      assert.fail(`Unexpected query: ${sql}`);
    },
  }, {
    async sendPermissionEmail(options) {
      emailedPdf = options.to === 'parent@example.com'
        && options.attachments[0].content.subarray(0, 4).toString() === '%PDF';
      return true;
    },
  }), 'post', '/reports');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', schoolId: 4, sub: 31 },
    body: {
      studentId: 8, email: 'Parent@Example.com',
      startDate: '2026-10-01', endDate: '2026-10-21',
    },
  }, response);

  assert.equal(response.statusCode, 201);
  assert.equal(response.body.report.sent, true);
  assert.equal(response.body.report.id, 91);
  assert.equal(emailedPdf, true);
  assert.equal(queries.length, 11);
});

test('payment history can be generated for download without an email recipient', async () => {
  let emailWasSent = false;
  const report = {
    id: 92,
    reportCode: 'PH-DOWNLOADONLY',
    schoolId: 4,
    studentId: 8,
    requestedBy: 31,
    requestedByRole: 'accountant',
    requestedByName: 'School Accountant',
    recipientEmail: null,
    startDate: '2026-10-01',
    endDate: '2026-10-21',
    paymentRows: [],
    financeSummary: {
      academicYear: '2026',
      categories: [],
      totals: {},
    },
    totalPaid: '0.00',
    createdAt: '2026-10-21T12:00:00.000Z',
    studentName: 'Parent Child',
    admissionNumber: 'A-8',
    className: 'S1A',
    photoKey: null,
    schoolCode: 'TEST',
    schoolName: 'Test School',
    logoUrl: null,
    schoolPhone: null,
    schoolEmail: null,
    schoolAddress: null,
  };
  const handler = getHandler(createRouter({
    async query(sql, values) {
      if (sql.includes('SELECT student.id, student.school_id AS "schoolId"')) {
        return [[{ id: 8, schoolId: 4 }]];
      }
      if (sql.includes('WITH finance_payments AS')) return [[]];
      if (sql.includes('SELECT student.class_name AS "className"')) {
        return [[{
          className: 'S1A', photoKey: null, parentName: 'Parent',
          profileParentEmail: 'parent@example.com', profileParentPhone: '0780000000',
          schoolAddress: 'School Road', schoolDistrict: 'District', schoolSector: 'Sector',
        }]];
      }
      if (sql.includes('SELECT COALESCE(')) {
        return [[{ expected: '5000.00', paid: '0.00' }]];
      }
      if (sql.includes('INSERT INTO finance_payment_history_reports')) {
        assert.equal(values[5], null);
        assert.equal(values[8], '[]');
        return [{ insertId: 92 }, []];
      }
      if (sql.includes('SELECT report.id')) return [[report]];
      if (sql.includes('UPDATE finance_payment_history_reports')) {
        assert.deepEqual(values, [false, null, 92, 4]);
        return [{ affectedRows: 1 }, []];
      }
      assert.fail(`Unexpected query: ${sql}`);
    },
  }, {
    async sendPermissionEmail() {
      emailWasSent = true;
      return true;
    },
  }), 'post', '/reports');
  const response = createResponse();

  await handler({
    user: { role: 'accountant', schoolId: 4, sub: 31 },
    body: {
      studentId: 8, email: '',
      startDate: '2026-10-01', endDate: '2026-10-21',
    },
  }, response);

  assert.equal(response.statusCode, 201);
  assert.equal(response.body.report.sent, false);
  assert.match(response.body.message, /No email was sent/);
  assert.equal(emailWasSent, false);
});
