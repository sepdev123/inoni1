const express = require('express');

const CATEGORIES = {
  'school-fees': {
    label: 'School Fees',
    invoices: 'invoices',
    payments: 'fees',
    invoiceHasSchoolId: false,
    classSettings: 'school_fee_class_settings',
  },
  'school-feeding': {
    label: 'School Feeding',
    invoices: 'feeding_finance_invoices',
    payments: 'feeding_finance_payments',
    classSettings: 'feeding_finance_settings',
    studentSettings: 'feeding_finance_student_settings',
  },
  transport: {
    label: 'Transport',
    invoices: 'transport_finance_invoices',
    payments: 'transport_finance_payments',
    classSettings: 'transport_finance_class_settings',
    studentSettings: 'transport_finance_student_settings',
  },
  'school-material': {
    label: 'School Material',
    invoices: 'material_finance_invoices',
    payments: 'material_finance_payments',
    classSettings: 'material_finance_class_settings',
    studentSettings: 'material_finance_student_settings',
  },
  'school-uniform': {
    label: 'School Uniform',
    invoices: 'uniform_finance_invoices',
    payments: 'uniform_finance_payments',
    classSettings: 'uniform_finance_class_settings',
    studentSettings: 'uniform_finance_student_settings',
  },
};

const MANAGER_ROLES = ['admin', 'school_director', 'school_admin', 'accountant'];

function currentAcademicYear(date = new Date()) {
  const year = date.getFullYear() - (date.getMonth() < 6 ? 1 : 0);
  return `${year}/${year + 1}`;
}

function thresholdResult(paid, expected, setting) {
  if (!setting || expected <= 0) return null;
  if (paid >= expected) return false;
  if (setting.thresholdType === 'percentage') {
    return (paid / expected) * 100 < Number(setting.thresholdValue);
  }
  return paid < Number(setting.thresholdValue);
}

function moneyCents(value) {
  return Math.round((Number(value) || 0) * 100);
}

function financeDistribution(expected, paid, overdue) {
  const expectedCents = Math.max(moneyCents(expected), 0);
  const paidCents = Math.max(moneyCents(paid), 0);
  const chartPaidCents = Math.min(paidCents, expectedCents);
  const overdueCents = Math.min(
    Math.max(moneyCents(overdue), 0),
    Math.max(expectedCents - chartPaidCents, 0),
  );
  return {
    expected: expectedCents / 100,
    paid: paidCents / 100,
    overdue: overdueCents / 100,
    predict: Math.max(expectedCents - chartPaidCents - overdueCents, 0) / 100,
    credit: Math.max(paidCents - expectedCents, 0) / 100,
  };
}

function sumFinanceCategories(categories) {
  const totalsInCents = categories.reduce((totals, category) => ({
    expected: totals.expected + moneyCents(category.expected),
    paid: totals.paid + moneyCents(category.paid),
    overdue: totals.overdue + moneyCents(category.overdue),
    predict: totals.predict + moneyCents(category.predict),
    credit: totals.credit + moneyCents(category.credit),
  }), { expected: 0, paid: 0, overdue: 0, predict: 0, credit: 0 });
  return Object.fromEntries(Object.entries(totalsInCents).map(([key, value]) => [key, value / 100]));
}

function sumAmounts(values) {
  return values.reduce((total, value) => total + moneyCents(value), 0) / 100;
}

function distributionForStudents(balances, overdueRows) {
  const totalExpected = sumAmounts(balances.map((balance) => balance.expected));
  const totalPaid = sumAmounts(balances.map((balance) => balance.paid));
  const totalOverdue = sumAmounts(overdueRows.map((row) => row.amount));
  const distribution = financeDistribution(totalExpected, totalPaid, totalOverdue);
  const futureUseCents = balances.reduce((total, balance) => (
    total + Math.max(moneyCents(balance.paid) - moneyCents(balance.expected), 0)
  ), 0);
  return { ...distribution, credit: futureUseCents / 100 };
}

function searchAndSortAtRiskStudents(students, search = '') {
  const term = String(search).trim().toLowerCase();
  return students
    .filter((student) => {
      if (!term) return true;
      const searchableValues = [
        student.studentName,
        student.admissionNumber,
        student.className,
        student.categoryLabel,
        ...(student.parents || []).flatMap((parent) => [parent.fullName, parent.phone]),
      ];
      return searchableValues.some((value) => String(value || '').toLowerCase().includes(term));
    })
    .sort((left, right) => Number(right.remaining || 0) - Number(left.remaining || 0)
      || String(left.studentName || '').localeCompare(String(right.studentName || ''))
      || String(left.categoryLabel || '').localeCompare(String(right.categoryLabel || '')));
}

function buildAtRiskCsv(students) {
  const columns = [
    ['Student name', 'studentName'],
    ['Admission number', 'admissionNumber'],
    ['Class', 'className'],
    ['Category', 'categoryLabel'],
    ['Paid (RWF)', 'paid'],
    ['Expected (RWF)', 'expected'],
    ['Remaining (RWF)', 'remaining'],
    ['Paid (%)', 'paidPercentage'],
    ['Parent / guardian', 'parentNames'],
    ['Parent phone', 'parentPhones'],
    ['Threshold', 'threshold'],
  ];
  const cell = (value) => {
    let text = String(value ?? '');
    if (typeof value === 'string' && /^\s*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const rows = students.map((student) => columns.map(([, key]) => {
    if (key === 'parentNames') return cell((student.parents || []).map((parent) => parent.fullName).filter(Boolean).join(', '));
    if (key === 'parentPhones') return cell((student.parents || []).map((parent) => parent.phone).filter(Boolean).join(', '));
    if (key === 'threshold') return cell(student.thresholdType === 'percentage'
      ? `${student.thresholdValue}%`
      : `${Number(student.thresholdValue || 0)} RWF`);
    if (key === 'paidPercentage') return cell(Number(student.paidPercentage || 0).toFixed(1));
    return cell(student[key]);
  }));
  return `\uFEFF${[columns.map(([label]) => cell(label)).join(','), ...rows.map((row) => row.join(','))].join('\r\n')}`;
}

function createMoneyTrackingRouter({ pool, requireAuth, authorize, runWithSchoolContext, sendNotificationToUser }) {
  const router = express.Router();
  const requireManager = authorize(...MANAGER_ROLES);

  function schoolIdFor(req) {
    const schoolId = Number(req.user?.schoolId ?? req.user?.school_id);
    return Number.isSafeInteger(schoolId) && schoolId > 0 ? schoolId : null;
  }

  async function studentBalances(schoolId, category) {
    const product = CATEGORIES[category];
    const year = currentAcademicYear();
    const settingsJoins = product.studentSettings
      ? `
        LEFT JOIN ${product.studentSettings} student_setting
          ON student_setting.school_id = student.school_id
          AND student_setting.student_id = student.id
          AND student_setting.academic_year = ?
        LEFT JOIN ${product.classSettings} class_setting
          ON class_setting.school_id = student.school_id
          AND class_setting.class_name = student.class_name
          AND class_setting.academic_year = ?`
      : product.classSettings
        ? `
        LEFT JOIN ${product.classSettings} class_setting
          ON class_setting.school_id = student.school_id
          AND class_setting.class_name = student.class_name
          AND class_setting.academic_year = ?`
      : '';
    const expectedExpression = product.studentSettings
      ? 'COALESCE(student_setting.amount, class_setting.amount, invoice_total.total, 0)'
      : product.classSettings
        ? 'COALESCE(class_setting.amount, invoice_total.total, 0)'
        : 'COALESCE(invoice_total.total, 0)';
    const invoiceSchoolJoin = product.invoiceHasSchoolId === false
      ? 'JOIN students invoice_student ON invoice_student.id = invoice.student_id AND invoice_student.school_id = ?'
      : '';
    const invoiceSchoolFilter = product.invoiceHasSchoolId === false
      ? 'TRUE'
      : 'invoice.school_id = ?';
    const queryParams = [];
    queryParams.push(schoolId);
    if (product.studentSettings) queryParams.push(year, year);
    else if (product.classSettings) queryParams.push(year);
    queryParams.push(schoolId, schoolId);
    const [rows] = await pool.query(`
      SELECT student.id AS "studentId", student.full_name AS "studentName",
        student.admission_number AS "admissionNumber", student.class_name AS "className",
        ${expectedExpression} AS expected,
        COALESCE(payment_total.total, 0) AS paid
      FROM students student
      LEFT JOIN (
        SELECT invoice.student_id, SUM(invoice.amount) AS total
        FROM ${product.invoices} invoice
        ${invoiceSchoolJoin}
        WHERE ${invoiceSchoolFilter}
        GROUP BY invoice.student_id
      ) invoice_total ON invoice_total.student_id = student.id
      ${settingsJoins}
      LEFT JOIN (
        SELECT student_id, SUM(amount) AS total
        FROM ${product.payments}
        WHERE school_id = ?
        GROUP BY student_id
      ) payment_total ON payment_total.student_id = student.id
      WHERE student.school_id = ? AND student.status = 'active'
      ORDER BY student.full_name, student.id`,
    queryParams);
    return rows.map((row) => {
      const expected = Number(row.expected || 0);
      const paid = Number(row.paid || 0);
      return {
        ...row,
        expected,
        paid,
        remaining: Math.max(expected - paid, 0),
        credit: Math.max(paid - expected, 0),
      };
    });
  }

  async function readDashboard(schoolId) {
    const [settingRows] = await pool.query(`
      SELECT category, threshold_type AS "thresholdType",
        threshold_value AS "thresholdValue", updated_at AS "updatedAt"
      FROM money_tracking_settings
      WHERE school_id = ?`,
    [schoolId]);
    const settingsByCategory = new Map(settingRows.map((row) => [row.category, {
      ...row,
      thresholdValue: Number(row.thresholdValue),
    }]));
    const [schoolRows] = await pool.query(
      'SELECT school_code AS "schoolCode" FROM schools WHERE id = ? LIMIT 1',
      [schoolId],
    );
    const schoolCode = schoolRows[0]?.schoolCode || '';
    if (!schoolCode) {
      throw new Error(`School ${schoolId} has no public school code.`);
    }
    const allBalances = new Map();
    const categories = [];
    const atRiskStudents = [];

    for (const [category, product] of Object.entries(CATEGORIES)) {
      const setting = settingsByCategory.get(category) || null;
      const balances = await studentBalances(schoolId, category);
      let belowCount = 0;
      let aboveCount = 0;
      for (const balance of balances) {
        if (balance.expected > 0 || balance.paid > 0) {
          const aggregate = allBalances.get(balance.studentId) || {
            ...balance,
            categories: [],
          };
          aggregate.categories.push({
            category,
            label: product.label,
            paid: balance.paid,
            expected: balance.expected,
            remaining: balance.remaining,
          });
          allBalances.set(balance.studentId, aggregate);
        }
        if (balance.expected <= 0) continue;
        const below = thresholdResult(balance.paid, balance.expected, setting);
        if (below === null) continue;
        if (below) {
          belowCount += 1;
          atRiskStudents.push({
            ...balance,
            category,
            categoryLabel: product.label,
            thresholdType: setting.thresholdType,
            thresholdValue: setting.thresholdValue,
            paidPercentage: (balance.paid / balance.expected) * 100,
          });
        } else {
          aboveCount += 1;
        }
      }
      categories.push({
        category,
        label: product.label,
        threshold: setting,
        belowCount,
        aboveCount,
        trackedCount: belowCount + aboveCount,
      });
    }

    const paymentTables = Object.entries(CATEGORIES).map(([category, product]) => `
      SELECT paid_at::DATE AS "paidDate", '${category}' AS category, SUM(amount) AS amount
      FROM ${product.payments}
      WHERE school_id = ? AND paid_at >= CURRENT_DATE - INTERVAL '29 days'
      GROUP BY paid_at::DATE`);
    const [trend] = await pool.query(`
      SELECT "paidDate", category, SUM(amount) AS amount
      FROM (${paymentTables.join(' UNION ALL ')}) payments
      GROUP BY "paidDate", category
      ORDER BY "paidDate", category`,
    Object.keys(CATEGORIES).map(() => schoolId));
    const atRiskStudentIds = [...new Set(atRiskStudents.map((student) => student.studentId))];
    const [parentCounts] = await pool.query(`
      SELECT COUNT(DISTINCT link.parent_id) AS count
      FROM parent_students link
      JOIN users parent ON parent.id = link.parent_id
      WHERE link.school_id = ? AND parent.role = 'parent' AND parent.is_active = TRUE
        AND link.student_id = ANY(?::INTEGER[])`,
    [schoolId, atRiskStudentIds]);
    const totalFinance = {};
    for (const [studentId, balance] of allBalances) {
      const categoriesDue = balance.categories;
      totalFinance[studentId] = {
        paid: categoriesDue.reduce((sum, item) => sum + item.paid, 0),
        expected: categoriesDue.reduce((sum, item) => sum + item.expected, 0),
        remaining: categoriesDue.reduce((sum, item) => sum + item.remaining, 0),
      };
    }

    return {
      schoolCode,
      categories,
      atRiskStudents: atRiskStudents.map((student) => ({
        ...student,
        totalPaid: totalFinance[student.studentId]?.paid || 0,
        totalExpected: totalFinance[student.studentId]?.expected || 0,
        totalRemaining: totalFinance[student.studentId]?.remaining || 0,
      })),
      trend: trend.map((row) => ({ ...row, amount: Number(row.amount || 0) })),
      eligibleParents: Number(parentCounts[0]?.count || 0),
    };
  }

  router.get('/finance-summary', requireAuth, requireManager, async (req, res) => {
    const schoolId = schoolIdFor(req);
    if (!schoolId) return res.status(403).json({ error: 'Your account must be assigned to a school.' });
    return runWithSchoolContext({ schoolId, userId: Number(req.user.sub), authenticated: true }, async () => {
      const categorySummaries = [];
      for (const [category, product] of Object.entries(CATEGORIES)) {
        const balances = await studentBalances(schoolId, category);

        const [overdueRows] = await pool.query(`
          SELECT overdue.student_id AS "studentId",
            GREATEST(overdue.total - COALESCE(payment.total, 0), 0) AS amount
          FROM (
            SELECT invoice.student_id, SUM(invoice.amount) AS total
            FROM ${product.invoices} invoice
            JOIN students student ON student.id = invoice.student_id
              AND student.school_id = ? AND student.status = 'active'
            WHERE ${product.invoiceHasSchoolId === false ? 'TRUE' : 'invoice.school_id = ?'}
              AND invoice.due_date < CURRENT_DATE
            GROUP BY invoice.student_id
          ) overdue
          LEFT JOIN (
            SELECT student_id, SUM(amount) AS total
            FROM ${product.payments}
            WHERE school_id = ?
            GROUP BY student_id
          ) payment ON payment.student_id = overdue.student_id`,
        (product.invoiceHasSchoolId === false
          ? [schoolId, schoolId]
          : [schoolId, schoolId, schoolId]));
        categorySummaries.push({
          category,
          label: product.label,
          ...distributionForStudents(balances, overdueRows),
        });
      }

      return res.json({
        summary: {
          ...sumFinanceCategories(categorySummaries),
          categories: categorySummaries,
        },
      });
    });
  });

  router.get('/parent-finance-summary', requireAuth, authorize('parent'), async (req, res) => {
    const schoolId = schoolIdFor(req);
    const parentId = Number(req.user?.sub);
    if (!schoolId || !Number.isSafeInteger(parentId) || parentId <= 0) {
      return res.status(403).json({ error: 'Your account must be assigned to a school.' });
    }
    return runWithSchoolContext({ schoolId, userId: parentId, authenticated: true }, async () => {
      const [linkedStudents] = await pool.query(`
        SELECT student.id
        FROM parent_students link
        JOIN students student ON student.id = link.student_id
          AND student.school_id = link.school_id AND student.status = 'active'
        WHERE link.parent_id = ? AND link.school_id = ?`,
      [parentId, schoolId]);
      const studentIds = linkedStudents.map((student) => Number(student.id));
      if (!studentIds.length) {
        const categorySummaries = Object.entries(CATEGORIES).map(([category, product]) => ({
          category,
          label: product.label,
          ...financeDistribution(0, 0, 0),
        }));
        return res.json({
          summary: {
            ...sumFinanceCategories(categorySummaries),
            categories: categorySummaries,
          },
        });
      }

      const categorySummaries = [];
      for (const [category, product] of Object.entries(CATEGORIES)) {
        const balances = await studentBalances(schoolId, category);
        const linkedBalances = balances.filter((balance) => studentIds.includes(Number(balance.studentId)));

        const invoiceSchoolJoin = product.invoiceHasSchoolId === false
          ? 'JOIN students invoice_student ON invoice_student.id = invoice.student_id AND invoice_student.school_id = ?'
          : '';
        const invoiceSchoolFilter = product.invoiceHasSchoolId === false
          ? 'TRUE'
          : 'invoice.school_id = ?';
        const [overdueRows] = await pool.query(`
          SELECT overdue.student_id AS "studentId",
            GREATEST(overdue.total - COALESCE(payment.total, 0), 0) AS amount
          FROM (
            SELECT invoice.student_id, SUM(invoice.amount) AS total
            FROM ${product.invoices} invoice
            ${invoiceSchoolJoin}
            JOIN students student ON student.id = invoice.student_id
              AND student.school_id = ? AND student.status = 'active'
            WHERE student.id = ANY(?::INTEGER[])
              AND ${invoiceSchoolFilter}
              AND invoice.due_date < CURRENT_DATE
            GROUP BY invoice.student_id
          ) overdue
          LEFT JOIN (
            SELECT student_id, SUM(amount) AS total
            FROM ${product.payments}
            WHERE school_id = ? AND student_id = ANY(?::INTEGER[])
            GROUP BY student_id
          ) payment ON payment.student_id = overdue.student_id`,
        product.invoiceHasSchoolId === false
          ? [schoolId, schoolId, studentIds, schoolId, studentIds]
          : [schoolId, studentIds, schoolId, schoolId, studentIds]);
        categorySummaries.push({
          category,
          label: product.label,
          ...distributionForStudents(linkedBalances, overdueRows),
        });
      }

      return res.json({
        summary: {
          ...sumFinanceCategories(categorySummaries),
          categories: categorySummaries,
        },
      });
    });
  });

  async function parentsByStudent(schoolId, students) {
    const studentIds = [...new Set(students.map((student) => student.studentId))];
    const parents = new Map(studentIds.map((studentId) => [studentId, []]));
    if (!studentIds.length) return parents;

    const [rows] = await pool.query(`
      SELECT link.student_id AS "studentId", parent.full_name AS "fullName",
        parent.phone
      FROM parent_students link
      JOIN users parent ON parent.id = link.parent_id
      WHERE link.school_id = ? AND link.student_id = ANY(?::INTEGER[])
        AND parent.role = 'parent' AND parent.is_active = TRUE
      ORDER BY link.student_id, parent.full_name, parent.id`,
    [schoolId, studentIds]);
    for (const parent of rows) {
      parents.get(parent.studentId)?.push({
        fullName: parent.fullName,
        phone: parent.phone,
      });
    }
    return parents;
  }

  router.get('/export', requireAuth, requireManager, async (req, res) => {
    const schoolId = schoolIdFor(req);
    if (!schoolId) return res.status(403).json({ error: 'Your account must be assigned to a school.' });
    const search = String(req.query.search || '').trim();
    if (search.length > 100) {
      return res.status(400).json({ error: 'Search must be 100 characters or fewer.' });
    }
    return runWithSchoolContext({ schoolId, userId: Number(req.user.sub), authenticated: true }, async () => {
      const dashboard = await readDashboard(schoolId);
      const parents = await parentsByStudent(schoolId, dashboard.atRiskStudents);
      const students = searchAndSortAtRiskStudents(dashboard.atRiskStudents.map((student) => ({
        ...student,
        parents: parents.get(student.studentId) || [],
      })), search);
      const date = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="money-tracking-below-threshold-${date}.csv"`);
      return res.send(buildAtRiskCsv(students));
    });
  });

  router.get('/overview', requireAuth, requireManager, async (req, res) => {
    const schoolId = schoolIdFor(req);
    if (!schoolId) return res.status(403).json({ error: 'Your account must be assigned to a school.' });
    const requestedPage = Number(req.query.page || 1);
    if (!Number.isSafeInteger(requestedPage) || requestedPage < 1) {
      return res.status(400).json({ error: 'Page must be a positive whole number.' });
    }
    const search = String(req.query.search || '').trim();
    if (search.length > 100) {
      return res.status(400).json({ error: 'Search must be 100 characters or fewer.' });
    }
    return runWithSchoolContext({ schoolId, userId: Number(req.user.sub), authenticated: true }, async () => {
      const dashboard = await readDashboard(schoolId);
      const pageSize = 30;
      const atRiskTotal = dashboard.atRiskStudents.length;
      const parentContacts = await parentsByStudent(schoolId, dashboard.atRiskStudents);
      const filteredStudents = searchAndSortAtRiskStudents(dashboard.atRiskStudents.map((student) => ({
        ...student,
        parents: parentContacts.get(student.studentId) || [],
      })), search);
      const filteredAtRiskTotal = filteredStudents.length;
      const page = Math.min(requestedPage, Math.max(1, Math.ceil(filteredAtRiskTotal / pageSize)));
      const atRiskStudents = filteredStudents.slice((page - 1) * pageSize, page * pageSize);
      res.json({
        dashboard: {
          ...dashboard,
          atRiskStudents,
          atRiskTotal,
          filteredAtRiskTotal,
          page,
          pageSize,
          search,
        },
      });
    });
  });

  router.put('/settings', requireAuth, requireManager, async (req, res) => {
    const schoolId = schoolIdFor(req);
    if (!schoolId) return res.status(403).json({ error: 'Your account must be assigned to a school.' });
    const settings = req.body?.settings;
    if (!Array.isArray(settings) || settings.length !== Object.keys(CATEGORIES).length) {
      return res.status(400).json({ error: 'Provide a setting for each supported finance category.' });
    }
    const seen = new Set();
    for (const setting of settings) {
      const value = Number(setting?.thresholdValue);
      if (!Object.hasOwn(CATEGORIES, setting?.category) || seen.has(setting.category)) {
        return res.status(400).json({ error: 'A finance category is invalid or duplicated.' });
      }
      seen.add(setting.category);
      if (setting.enabled === false) continue;
      if (!['amount', 'percentage'].includes(setting.thresholdType)
        || !Number.isFinite(value) || value <= 0 || value > 100_000_000
        || (setting.thresholdType === 'percentage' && value > 100)) {
        return res.status(400).json({ error: 'Thresholds must be positive RWF amounts or percentages from 1 to 100.' });
      }
    }
    return runWithSchoolContext({ schoolId, userId: Number(req.user.sub), authenticated: true }, async () => {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        for (const setting of settings) {
          if (setting.enabled === false) {
            await connection.query(
              'DELETE FROM money_tracking_settings WHERE school_id = ? AND category = ?',
              [schoolId, setting.category],
            );
          } else {
            await connection.query(`
              INSERT INTO money_tracking_settings
                (school_id, category, threshold_type, threshold_value, updated_by)
              VALUES (?, ?, ?, ?, ?)
              ON CONFLICT (school_id, category) DO UPDATE SET
                threshold_type = EXCLUDED.threshold_type,
                threshold_value = EXCLUDED.threshold_value,
                updated_by = EXCLUDED.updated_by,
                updated_at = CURRENT_TIMESTAMP
              RETURNING school_id`,
            [schoolId, setting.category, setting.thresholdType, Number(setting.thresholdValue), Number(req.user.sub)]);
          }
        }
        await connection.commit();
        res.json({ message: 'Money tracking settings saved.' });
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    });
  });

  router.post('/reminders', requireAuth, requireManager, async (req, res) => {
    const schoolId = schoolIdFor(req);
    if (!schoolId) return res.status(403).json({ error: 'Your account must be assigned to a school.' });
    if (typeof sendNotificationToUser !== 'function') {
      return res.status(503).json({ error: 'Parent notifications are not available.' });
    }
    const frontendOrigin = String(process.env.FRONTEND_ORIGIN || '').trim();
    let paymentBase;
    try {
      paymentBase = new URL(frontendOrigin);
    } catch {
      return res.status(503).json({ error: 'Set FRONTEND_ORIGIN to the public school website before sending payment reminders.' });
    }
    if (!['http:', 'https:'].includes(paymentBase.protocol)) {
      return res.status(503).json({ error: 'FRONTEND_ORIGIN must be an HTTP or HTTPS website URL.' });
    }

    return runWithSchoolContext({ schoolId, userId: Number(req.user.sub), authenticated: true }, async () => {
      const dashboard = await readDashboard(schoolId);
      if (!dashboard.atRiskStudents.length) {
        return res.json({ sent: 0, failed: 0, message: 'No students are below the configured thresholds.' });
      }
      const studentIds = [...new Set(dashboard.atRiskStudents.map((student) => student.studentId))];
      const [parents] = await pool.query(`
        SELECT parent.id, parent.full_name AS "fullName",
          parent.email, parent.phone, link.student_id AS "studentId"
        FROM parent_students link
        JOIN users parent ON parent.id = link.parent_id
        WHERE link.school_id = ? AND link.student_id = ANY(?::INTEGER[])
          AND parent.role = 'parent' AND parent.is_active = TRUE
        ORDER BY parent.id, link.student_id`,
      [schoolId, studentIds]);
      const studentsById = new Map(dashboard.atRiskStudents.map((student) => [student.studentId, student]));
      const notifiedPairs = new Set();
      let sent = 0;
      let failed = 0;
      for (const parent of parents) {
        const student = studentsById.get(parent.studentId);
        const pair = `${parent.id}:${parent.studentId}`;
        if (!student || notifiedPairs.has(pair)) continue;
        notifiedPairs.add(pair);
        const categories = dashboard.atRiskStudents
          .filter((item) => item.studentId === student.studentId)
          .map((item) => item.categoryLabel);
        const link = new URL(`/schools/${encodeURIComponent(dashboard.schoolCode)}/payment`, paymentBase).toString();
        const message = [
          `Babyeyi dufatanije kurera, turabibutsa ko umwana wanyu ${student.studentName} atarishyura neza amafaranga ya ${categories.join(', ')}.`,
          `Yishyuye ${student.totalPaid.toLocaleString()} RWF kuri ${student.totalExpected.toLocaleString()} RWF (amafaranga yose); asigaje kwishyura ${student.totalRemaining.toLocaleString()} RWF.`,
          'Turabasaba kwishyura kugira ngo akomeze kwiga neza.',
          `Kwishyura: ${link}`,
        ].join(' ');
        try {
          await pool.query(`
            INSERT INTO notifications (recipient_id, channel, title, message, sent_at)
            VALUES (?, 'in_app', ?, ?, CURRENT_TIMESTAMP)`,
          [parent.id, 'Kwibutsa ubwishyu bw’ishuri', message]);
          const delivery = await sendNotificationToUser({
            recipientId: parent.id,
            user: parent,
            title: 'Kwibutsa ubwishyu bw’ishuri',
            message,
            context: 'FKAMS money tracking reminder',
          });
          if (delivery?.email === 'sent' || delivery?.whatsapp === 'sent') sent += 1;
          else failed += 1;
        } catch (error) {
          failed += 1;
          console.error(`[FKAMS money tracking] Reminder delivery failed for parent ${parent.id}, student ${student.studentId}: ${error.message}`);
        }
      }
      return res.json({
        sent,
        failed,
        students: studentIds.length,
        recipients: notifiedPairs.size,
        message: `Payment reminders completed: ${sent} sent, ${failed} not delivered.`,
      });
    });
  });

  return router;
}

module.exports = {
  CATEGORIES,
  buildAtRiskCsv,
  createMoneyTrackingRouter,
  financeDistribution,
  searchAndSortAtRiskStudents,
  thresholdResult,
};
