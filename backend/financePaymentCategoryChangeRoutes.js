const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const express = require('express');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const sharp = require('sharp');

const MANAGER_ROLES = ['school_admin', 'super_admin', 'school_director', 'accountant'];
const CATEGORIES = {
  school_fees: {
    label: 'School Fees', table: 'fees', invoices: 'invoices',
    classSettings: 'school_fee_class_settings', invoiceHasSchoolId: false,
  },
  feeding: {
    label: 'School Feeding', table: 'feeding_finance_payments',
    invoices: 'feeding_finance_invoices', classSettings: 'feeding_finance_settings',
    studentSettings: 'feeding_finance_student_settings',
  },
  transport: {
    label: 'Transport', table: 'transport_finance_payments',
    invoices: 'transport_finance_invoices', classSettings: 'transport_finance_class_settings',
    studentSettings: 'transport_finance_student_settings',
  },
  uniform: {
    label: 'School Uniform', table: 'uniform_finance_payments',
    invoices: 'uniform_finance_invoices', classSettings: 'uniform_finance_class_settings',
    studentSettings: 'uniform_finance_student_settings',
  },
  materials: {
    label: 'School Materials', table: 'material_finance_payments',
    invoices: 'material_finance_invoices', classSettings: 'material_finance_class_settings',
    studentSettings: 'material_finance_student_settings',
  },
};
const CATEGORY_KEYS = Object.keys(CATEGORIES);

function positiveInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function cents(value) {
  const match = String(value ?? '').trim().match(/^(\d{1,10})(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  return Number(BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0') || '0'));
}

function amountString(value) {
  return `${Math.floor(value / 100)}.${String(value % 100).padStart(2, '0')}`;
}

function positiveAmountString(value) {
  const amount = cents(value);
  return amount && amount > 0 ? amountString(amount) : null;
}

function validateContacts(body) {
  const email = String(body?.parentEmail || '').trim().toLowerCase();
  const phone = String(body?.parentPhone || '').trim();
  if (email && (email.length > 190 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return null;
  if (phone && (phone.length > 40 || !/^\+?[0-9 ()-]{7,24}$/.test(phone))) return null;
  if (!email && !phone) return null;
  return { email: email || null, phone: phone || null };
}

function newReportCode() {
  return `PC-${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
}

async function paymentRows(connection, categoryKey, studentId, schoolId, lock = false) {
  const table = CATEGORIES[categoryKey].table;
  return connection.query(`
    SELECT id, student_id AS "studentId", amount::text AS amount, reference,
      paid_at AS "paidAt", school_id AS "schoolId",
      ${categoryKey === 'school_fees' ? 'NULL::integer' : 'recorded_by'} AS "recordedBy"
    FROM ${table}
    WHERE student_id = ? AND school_id = ?
    ORDER BY paid_at, id${lock ? ' FOR UPDATE' : ''}`,
  [studentId, schoolId]);
}

async function getBalance(connection, categoryKey, studentId, schoolId, lock = false) {
  const [rows] = await paymentRows(connection, categoryKey, studentId, schoolId, lock);
  return { rows, amount: rows.reduce((sum, row) => sum + (cents(row.amount) || 0), 0) };
}

function academicYearFor(date = new Date()) {
  const year = date.getFullYear() - (date.getMonth() < 6 ? 1 : 0);
  return `${year}/${year + 1}`;
}

function summarizeCategoryBalances(categories) {
  const totals = categories.reduce((sum, category) => ({
    expected: sum.expected + (cents(category.expected) || 0),
    paid: sum.paid + (cents(category.paid) || 0),
  }), { expected: 0, paid: 0 });
  return {
    expected: amountString(totals.expected),
    paid: amountString(totals.paid),
    remaining: amountString(Math.max(totals.expected - totals.paid, 0)),
  };
}

async function loadReportImages(report, appUrl, schoolLogoDirectory) {
  const uploadDirectory = path.dirname(schoolLogoDirectory);
  const resolveUploadedImage = async (imageUrl, pattern, directory) => {
    if (!imageUrl) return null;
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(String(imageUrl), appUrl).pathname);
    } catch (error) {
      if (error.code === 'ERR_INVALID_URL') return null;
      throw error;
    }
    const match = pathname.match(pattern);
    if (!match) return null;
    const imagePath = path.join(directory, match[1]);
    try {
      const imageStat = await fs.stat(imagePath);
      if (imageStat.size > 10 * 1024 * 1024) {
        throw new Error('A report image is too large to embed. Use an image smaller than 10 MB.');
      }
      const image = await fs.readFile(imagePath);
      return await sharp(image, { limitInputPixels: 20_000_000 })
        .rotate()
        .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
        .png({ compressionLevel: 9 })
        .toBuffer();
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw new Error(`Unable to prepare an uploaded image for the payment report: ${error.message}`, { cause: error });
    }
  };
  const schoolLogo = await resolveUploadedImage(
    report.logoUrl,
    /^\/(?:api\/)?uploads\/schools\/([0-9a-f-]{36}\.(?:jpg|jpeg|png|webp))$/i,
    schoolLogoDirectory,
  );
  const studentPhoto = await resolveUploadedImage(
    report.reportSnapshot?.photoKey,
    /^\/uploads\/([a-f0-9]{32})$/i,
    uploadDirectory,
  );
  return { schoolLogo, studentPhoto };
}

async function createReportSnapshot(connection, studentId, schoolId, date = new Date()) {
  const [[student]] = await connection.query(`
    SELECT student.class_name AS "className",
      COALESCE(NULLIF(student.photo_key, ''), student_user.photo_key) AS "photoKey",
      parent.full_name AS "parentName", parent.email AS "profileParentEmail",
      parent.phone AS "profileParentPhone", school.address AS "schoolAddress",
      school.district AS "schoolDistrict", school.sector AS "schoolSector"
    FROM students student
    JOIN schools school ON school.id = student.school_id
    LEFT JOIN users student_user ON student_user.id = student.user_id
    LEFT JOIN LATERAL (
      SELECT parent_user.full_name, parent_user.email, parent_user.phone
      FROM parent_students link
      JOIN users parent_user ON parent_user.id = link.parent_id AND parent_user.role = 'parent'
      WHERE link.student_id = student.id AND link.school_id = student.school_id
      ORDER BY parent_user.id LIMIT 1
    ) parent ON TRUE
    WHERE student.id = ? AND student.school_id = ? LIMIT 1`,
  [studentId, schoolId]);
  if (!student) throw Object.assign(new Error('Student details are no longer available for this report.'), { statusCode: 409 });

  const academicYear = academicYearFor(date);
  const financeSummary = [];
  for (const key of CATEGORY_KEYS) {
    const category = CATEGORIES[key];
    const studentSetting = category.studentSettings
      ? `(SELECT setting.amount FROM ${category.studentSettings} setting
          WHERE setting.school_id = student.school_id AND setting.student_id = student.id
            AND setting.academic_year = '${academicYear}' LIMIT 1)`
      : 'NULL';
    const classSetting = category.classSettings
      ? `(SELECT setting.amount FROM ${category.classSettings} setting
          WHERE setting.school_id = student.school_id AND setting.class_name = student.class_name
            AND setting.academic_year = '${academicYear}' LIMIT 1)`
      : 'NULL';
    const invoiceSchoolFilter = category.invoiceHasSchoolId === false
      ? ''
      : 'AND invoice.school_id = student.school_id';
    const [rows] = await connection.query(`
      SELECT COALESCE(${studentSetting}, ${classSetting},
          (SELECT SUM(invoice.amount) FROM ${category.invoices} invoice
           WHERE invoice.student_id = student.id ${invoiceSchoolFilter}), 0)::text AS expected,
        COALESCE((SELECT SUM(payment.amount) FROM ${category.table} payment
          WHERE payment.student_id = student.id AND payment.school_id = student.school_id), 0)::text AS paid
      FROM students student
      WHERE student.id = ? AND student.school_id = ? LIMIT 1`,
    [studentId, schoolId]);
    const expectedCents = cents(rows[0]?.expected) || 0;
    const paidCents = cents(rows[0]?.paid) || 0;
    financeSummary.push({
      key,
      label: category.label,
      expected: amountString(expectedCents),
      paid: amountString(paidCents),
      remaining: amountString(Math.max(expectedCents - paidCents, 0)),
      status: expectedCents === 0 ? 'Not configured' : paidCents >= expectedCents ? 'Paid' : 'Outstanding',
    });
  }
  return {
    ...student,
    academicYear,
    financeSummary,
    totals: summarizeCategoryBalances(financeSummary),
  };
}

async function applyTransfer(connection, {
  studentId, schoolId, fromCategory, toCategory, amount, actorId,
}) {
  const source = await getBalance(connection, fromCategory, studentId, schoolId, true);
  const destination = await getBalance(connection, toCategory, studentId, schoolId, true);
  if (amount > source.amount) {
    throw Object.assign(new Error('The transfer amount exceeds the student’s available payment in the selected category.'), { statusCode: 409 });
  }
  let remaining = amount;
  const sourcePaymentRows = [];
  for (const row of source.rows) {
    if (!remaining) break;
    const before = cents(row.amount) || 0;
    const moved = Math.min(before, remaining);
    const after = before - moved;
    if (after) {
      const [result] = await connection.query(
        `UPDATE ${CATEGORIES[fromCategory].table} SET amount = ? WHERE id = ? AND student_id = ? AND school_id = ?`,
        [amountString(after), row.id, studentId, schoolId],
      );
      if (!result.affectedRows) throw Object.assign(new Error('A payment changed while processing the transfer. Refresh and try again.'), { statusCode: 409 });
    } else {
      const [result] = await connection.query(
        `DELETE FROM ${CATEGORIES[fromCategory].table} WHERE id = ? AND student_id = ? AND school_id = ?`,
        [row.id, studentId, schoolId],
      );
      if (!result.affectedRows) throw Object.assign(new Error('A payment changed while processing the transfer. Refresh and try again.'), { statusCode: 409 });
    }
    sourcePaymentRows.push({
      ...row,
      beforeAmount: amountString(before),
      movedAmount: amountString(moved),
      afterAmount: amountString(after),
    });
    remaining -= moved;
  }
  if (remaining) throw Object.assign(new Error('Available payment balance changed. Refresh and try again.'), { statusCode: 409 });

  const reference = `PC-${crypto.randomBytes(10).toString('hex').toUpperCase()}`;
  let result;
  if (toCategory === 'school_fees') {
    [result] = await connection.query(
      'INSERT INTO fees (school_id, student_id, amount, reference) VALUES (?, ?, ?, ?)',
      [schoolId, studentId, amountString(amount), reference],
    );
  } else {
    [result] = await connection.query(
      `INSERT INTO ${CATEGORIES[toCategory].table} (school_id, student_id, amount, reference, recorded_by) VALUES (?, ?, ?, ?, ?)`,
      [schoolId, studentId, amountString(amount), reference, actorId],
    );
  }
  return {
    sourcePaymentRows,
    destinationPayment: { id: result.insertId, reference, amount: amountString(amount) },
    sourceBalanceBefore: amountString(source.amount),
    sourceBalanceAfter: amountString(source.amount - amount),
    destinationBalanceBefore: amountString(destination.amount),
    destinationBalanceAfter: amountString(destination.amount + amount),
  };
}

function stateOf(report) {
  return Object.fromEntries([
    'fromCategory', 'toCategory', 'amount', 'sourceBalanceBefore',
    'sourceBalanceAfter', 'destinationBalanceBefore', 'destinationBalanceAfter',
    'reason', 'parentEmail', 'parentPhone',
  ].map((key) => [key, report[key]]));
}

function createFinancePaymentCategoryChangeRouter({
  pool,
  requireAuth,
  authorize,
  getEffectiveSchoolId,
  isPlatformAdminRole,
  sendPermissionEmail,
  sendWhatsAppNotification,
  publicAppUrl,
  schoolLogoDirectory,
}) {
  const router = express.Router();
  const appUrl = String(publicAppUrl || '').replace(/\/+$/, '');
  router.use(requireAuth, authorize(...MANAGER_ROLES));

  function scopeFor(req) {
    return isPlatformAdminRole(req.user.role) ? null : getEffectiveSchoolId(req.user);
  }

  function requireSchool(req, res) {
    const schoolId = scopeFor(req);
    if (!schoolId && !isPlatformAdminRole(req.user.role)) {
      res.status(403).json({ error: 'Your account must be assigned to a school.' });
      return undefined;
    }
    return schoolId;
  }

  async function selectReport(reportId, schoolId) {
    const params = [reportId];
    const scope = schoolId ? 'AND change.school_id = ?' : '';
    if (schoolId) params.push(schoolId);
    const [rows] = await pool.query(`
      SELECT change.id, change.report_code AS "reportCode", change.school_id AS "schoolId",
        change.student_id AS "studentId", student.full_name AS "studentName",
        student.admission_number AS "admissionNumber", change.report_snapshot AS "reportSnapshot",
        change.from_category AS "fromCategory", change.to_category AS "toCategory",
        change.amount::text AS amount, change.source_balance_before::text AS "sourceBalanceBefore",
        change.source_balance_after::text AS "sourceBalanceAfter",
        change.destination_balance_before::text AS "destinationBalanceBefore",
        change.destination_balance_after::text AS "destinationBalanceAfter",
        change.reason,
        change.source_payment_rows AS "sourcePaymentRows",
        change.destination_payment AS "destinationPayment",
        change.parent_email AS "parentEmail", change.parent_phone AS "parentPhone",
        change.created_by AS "createdBy", creator.full_name AS "createdByName",
        change.created_at AS "createdAt", change.updated_at AS "updatedAt",
        school.school_name AS "schoolName", school.logo_url AS "logoUrl",
        school.phone AS "schoolPhone", school.email AS "schoolEmail",
        school.address AS "schoolAddress", school.district AS "schoolDistrict",
        school.sector AS "schoolSector", creator.role AS "createdByRole"
      FROM payment_category_changes change
      JOIN students student ON student.id = change.student_id
      JOIN schools school ON school.id = change.school_id
      JOIN users creator ON creator.id = change.created_by
      WHERE change.id = ? ${scope}
      LIMIT 1`, params);
    const report = rows[0] || null;
    if (report) {
      report.reportSnapshot = report.reportSnapshot || {};
      if (!report.reportSnapshot.financeSummary) {
        report.reportSnapshot = {
          ...report.reportSnapshot,
          ...await createReportSnapshot(pool, report.studentId, report.schoolId, report.createdAt),
        };
      }
    }
    return report;
  }

  async function deliverReport(report, contacts) {
    let pdf;
    try {
      pdf = await buildReportPdf(report, appUrl, schoolLogoDirectory);
    } catch (error) {
      return [
        ...(contacts.email ? [{ channel: 'email', sent: false, error: error.message }] : []),
        ...(contacts.phone ? [{ channel: 'whatsapp', sent: false, error: error.message }] : []),
      ];
    }
    const message = `${report.schoolName}: ${report.amount} RWF for ${report.studentName} was moved from ${CATEGORIES[report.fromCategory].label} to ${CATEGORIES[report.toCategory].label}. Report code: ${report.reportCode}.`;
    const jobs = [];
    if (contacts.email) {
      jobs.push({
        channel: 'email',
        promise: sendPermissionEmail({
          to: contacts.email,
          subject: `Payment category change · ${report.reportCode}`,
          text: message,
          html: `<p>${message}</p><p>The official PDF report is attached.</p>`,
          attachments: [{ filename: `${report.reportCode}.pdf`, content: pdf, contentType: 'application/pdf' }],
          schoolName: report.schoolName,
        }),
      });
    }
    if (contacts.phone) {
      jobs.push({
        channel: 'whatsapp',
        promise: sendWhatsAppNotification({
          to: contacts.phone,
          name: report.studentName,
          message: `${message}\nUse this report code in the payment dashboard to view the report.`,
          schoolName: report.schoolName,
        }),
      });
    }
    const results = await Promise.allSettled(jobs.map(({ promise }) => promise));
    return results.map((result, index) => ({
      channel: jobs[index].channel,
      sent: result.status === 'fulfilled'
        && (jobs[index].channel === 'email' ? Boolean(result.value) : Boolean(result.value?.sent)),
      ...(result.status === 'rejected' ? { error: result.reason?.message || 'Delivery failed.' } : {}),
    }));
  }

  router.get('/students', async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId && !isPlatformAdminRole(req.user.role)) return;
    const search = String(req.query.search || '').trim().slice(0, 100);
    const filters = [];
    const values = [];
    if (schoolId) {
      filters.push('student.school_id = ?');
      values.push(schoolId);
    }
    if (search) {
      filters.push('(student.full_name ILIKE ? OR student.admission_number ILIKE ?)');
      values.push(`%${search}%`, `%${search}%`);
    }
    const [students] = await pool.query(`
      SELECT student.id, student.full_name AS "fullName",
        student.admission_number AS "admissionNumber", student.class_name AS "className",
        student.school_id AS "schoolId", school.school_name AS "schoolName",
        student.parent_phone AS "parentPhone", parent.email AS "parentEmail"
      FROM students student
      JOIN schools school ON school.id = student.school_id
      LEFT JOIN LATERAL (
        SELECT parent_user.email FROM parent_students link
        JOIN users parent_user ON parent_user.id = link.parent_id
        WHERE link.student_id = student.id
        ORDER BY link.parent_id LIMIT 1
      ) parent ON TRUE
      ${filters.length ? `WHERE ${filters.join(' AND ')}` : ''}
      ORDER BY student.full_name LIMIT 30`, values);
    return res.json({ students });
  });

  router.get('/students/:studentId/balances', async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId && !isPlatformAdminRole(req.user.role)) return;
    const studentId = positiveInteger(req.params.studentId);
    if (!studentId) return res.status(400).json({ error: 'Choose a valid student.' });
    const params = [studentId];
    const filter = schoolId ? 'AND school_id = ?' : '';
    if (schoolId) params.push(schoolId);
    const [[student]] = await pool.query(
      `SELECT id, school_id AS "schoolId" FROM students WHERE id = ? ${filter} LIMIT 1`,
      params,
    );
    if (!student) return res.status(404).json({ error: 'Student not found in your school.' });
    const balances = {};
    for (const key of Object.keys(CATEGORIES)) {
      const balance = await getBalance(pool, key, studentId, student.schoolId);
      balances[key] = balance.amount / 100;
    }
    return res.json({ balances, schoolId: student.schoolId });
  });

  router.get('/reports', async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId && !isPlatformAdminRole(req.user.role)) return;
    const values = [];
    const filters = [];
    if (schoolId) {
      filters.push('change.school_id = ?');
      values.push(schoolId);
    }
    const search = String(req.query.search || '').trim().slice(0, 100);
    if (search) {
      filters.push('(change.report_code ILIKE ? OR student.full_name ILIKE ?)');
      values.push(`%${search}%`, `%${search}%`);
    }
    const [reports] = await pool.query(`
      SELECT change.id, change.student_id AS "studentId",
        change.report_code AS "reportCode", student.full_name AS "studentName",
        student.admission_number AS "admissionNumber", school.school_name AS "schoolName",
        change.from_category AS "fromCategory", change.to_category AS "toCategory",
        change.amount::text AS amount, change.reason, change.parent_email AS "parentEmail",
        change.parent_phone AS "parentPhone", change.created_at AS "createdAt",
        change.updated_at AS "updatedAt", creator.full_name AS "createdByName"
      FROM payment_category_changes change
      JOIN students student ON student.id = change.student_id
      JOIN schools school ON school.id = change.school_id
      JOIN users creator ON creator.id = change.created_by
      ${filters.length ? `WHERE ${filters.join(' AND ')}` : ''}
      ORDER BY change.created_at DESC, change.id DESC LIMIT 100`, values);
    return res.json({ reports });
  });

  router.get('/reports/:reportId', async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId && !isPlatformAdminRole(req.user.role)) return;
    const reportId = positiveInteger(req.params.reportId);
    if (!reportId) return res.status(400).json({ error: 'Choose a valid payment change report.' });
    const report = await selectReport(reportId, schoolId);
    if (!report) return res.status(404).json({ error: 'Payment change report not found.' });
    const [revisions] = await pool.query(`
      SELECT revision.action, revision.previous_state AS "previousState",
        revision.next_state AS "nextState", revision.created_at AS "createdAt",
        actor.full_name AS "actorName"
      FROM payment_category_change_revisions revision
      JOIN users actor ON actor.id = revision.actor_id
      WHERE revision.payment_category_change_id = ? AND revision.school_id = ?
      ORDER BY revision.id`, [reportId, report.schoolId]);
    return res.json({ report, revisions });
  });

  router.post('/transfers', async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId && !isPlatformAdminRole(req.user.role)) return;
    const studentId = positiveInteger(req.body?.studentId);
    const fromCategory = String(req.body?.fromCategory || '');
    const toCategory = String(req.body?.toCategory || '');
    const amount = positiveAmountString(req.body?.amount);
    const reason = String(req.body?.reason || '').trim().slice(0, 1000);
    const contacts = validateContacts(req.body);
    if (!studentId || !CATEGORIES[fromCategory] || !CATEGORIES[toCategory]
      || fromCategory === toCategory || !amount) {
      return res.status(400).json({ error: 'Choose a student, different source and destination categories, and a valid positive amount.' });
    }
    if (!reason) return res.status(400).json({ error: 'Enter a reason for this payment category change.' });
    if (!contacts) {
      return res.status(400).json({ error: 'Enter a valid parent email and/or telephone number.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const values = [studentId];
      const scope = schoolId ? 'AND student.school_id = ?' : '';
      if (schoolId) values.push(schoolId);
      const [[student]] = await connection.query(`
        SELECT student.id, student.school_id AS "schoolId", student.full_name AS "studentName",
          student.admission_number AS "admissionNumber", school.school_name AS "schoolName"
        FROM students student JOIN schools school ON school.id = student.school_id
        WHERE student.id = ? ${scope} FOR UPDATE OF student`,
      values);
      if (!student) {
        await connection.rollback();
        return res.status(404).json({ error: 'Student not found in your school.' });
      }
      const transfer = await applyTransfer(connection, {
        studentId, schoolId: student.schoolId, fromCategory, toCategory,
        amount: cents(amount), actorId: positiveInteger(req.user.sub),
      });
      const reportSnapshot = await createReportSnapshot(connection, studentId, student.schoolId);
      const reportCode = newReportCode();
      const [created] = await connection.query(`
        INSERT INTO payment_category_changes (
          report_code, school_id, student_id, from_category, to_category, amount,
          source_balance_before, source_balance_after, destination_balance_before,
          destination_balance_after, source_payment_rows, destination_payment,
          reason, parent_email, parent_phone, created_by, report_snapshot
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, ?, ?, ?::jsonb)`,
      [
        reportCode, student.schoolId, studentId, fromCategory, toCategory, amount,
        transfer.sourceBalanceBefore, transfer.sourceBalanceAfter,
        transfer.destinationBalanceBefore, transfer.destinationBalanceAfter,
        JSON.stringify(transfer.sourcePaymentRows), JSON.stringify(transfer.destinationPayment),
        reason, contacts?.email || null, contacts?.phone || null, positiveInteger(req.user.sub),
        JSON.stringify(reportSnapshot),
      ]);
      await connection.query(`
        INSERT INTO payment_category_change_revisions
          (payment_category_change_id, school_id, action, actor_id, next_state)
        VALUES (?, ?, 'created', ?, ?::jsonb)`,
      [created.insertId, student.schoolId, positiveInteger(req.user.sub), JSON.stringify({
        fromCategory, toCategory, amount, reason, ...contacts,
      })]);
      await connection.commit();
      const report = await selectReport(created.insertId, schoolId);
      const deliveryResults = await deliverReport(report, contacts);
      return res.status(201).json({
        message: 'Payment category transfer completed.',
        warning: deliveryResults.every(({ sent }) => sent)
          ? null
          : 'The transfer was saved, but one or more parent notifications failed. Check notification settings and use Share to retry.',
        deliveryResults,
        report,
      });
    } catch (error) {
      await connection.rollback();
      if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
      throw error;
    } finally {
      connection.release();
    }
  });

  router.put('/reports/:reportId', async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId && !isPlatformAdminRole(req.user.role)) return;
    const reportId = positiveInteger(req.params.reportId);
    const fromCategory = String(req.body?.fromCategory || '');
    const toCategory = String(req.body?.toCategory || '');
    const amount = positiveAmountString(req.body?.amount);
    const reason = String(req.body?.reason || '').trim().slice(0, 1000);
    const contacts = validateContacts(req.body);
    if (!reportId || !CATEGORIES[fromCategory] || !CATEGORIES[toCategory]
      || fromCategory === toCategory || !amount) {
      return res.status(400).json({ error: 'Choose a report, different payment categories, and a valid positive amount.' });
    }
    if (!reason) return res.status(400).json({ error: 'Enter a reason for this payment category correction.' });
    if (!contacts) {
      return res.status(400).json({ error: 'Enter a valid parent email and/or telephone number.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const values = [reportId];
      const scope = schoolId ? 'AND school_id = ?' : '';
      if (schoolId) values.push(schoolId);
      const [[current]] = await connection.query(`
        SELECT id, report_code AS "reportCode", school_id AS "schoolId",
          student_id AS "studentId", from_category AS "fromCategory",
          to_category AS "toCategory", amount::text AS amount, reason,
          source_payment_rows AS "sourcePaymentRows",
          destination_payment AS "destinationPayment",
          parent_email AS "parentEmail", parent_phone AS "parentPhone"
        FROM payment_category_changes WHERE id = ? ${scope} FOR UPDATE`,
      values);
      if (!current) {
        await connection.rollback();
        return res.status(404).json({ error: 'Payment category report not found.' });
      }
      const [[student]] = await connection.query(`
        SELECT student.id, student.full_name AS "studentName",
          student.admission_number AS "admissionNumber", student.school_id AS "schoolId",
          school.school_name AS "schoolName"
        FROM students student JOIN schools school ON school.id = student.school_id
        WHERE student.id = ? AND student.school_id = ? FOR UPDATE OF student`,
      [current.studentId, current.schoolId]);
      const [[laterChange]] = await connection.query(`
        SELECT id FROM payment_category_changes
        WHERE student_id = ? AND school_id = ? AND id > ? ORDER BY id LIMIT 1`,
      [current.studentId, current.schoolId, current.id]);
      if (laterChange) {
        await connection.rollback();
        return res.status(409).json({ error: 'Correct the most recent payment category change for this student first.' });
      }
      const oldDestination = CATEGORIES[current.toCategory];
      const oldPayment = current.destinationPayment;
      const [destinationRows] = await connection.query(`
        SELECT id, amount::text AS amount, reference FROM ${oldDestination.table}
        WHERE id = ? AND student_id = ? AND school_id = ? FOR UPDATE`,
      [oldPayment.id, current.studentId, current.schoolId]);
      if (!destinationRows[0] || cents(destinationRows[0].amount) !== cents(current.amount)
        || destinationRows[0].reference !== oldPayment.reference) {
        await connection.rollback();
        return res.status(409).json({ error: 'A later transaction changed this transferred payment; it cannot be safely edited.' });
      }
      const oldSource = CATEGORIES[current.fromCategory];
      for (const row of current.sourcePaymentRows) {
        const [existing] = await connection.query(`
          SELECT id, amount::text AS amount FROM ${oldSource.table}
          WHERE id = ? AND student_id = ? AND school_id = ? FOR UPDATE`,
        [row.id, current.studentId, current.schoolId]);
        const after = cents(row.afterAmount);
        if (after && existing[0] && cents(existing[0].amount) === after) {
          await connection.query(`UPDATE ${oldSource.table} SET amount = ? WHERE id = ?`, [row.beforeAmount, row.id]);
        } else if (after === 0 && !existing[0]) {
          if (current.fromCategory === 'school_fees') {
            await connection.query(
              'INSERT INTO fees (school_id, student_id, amount, reference, paid_at) VALUES (?, ?, ?, ?, ?)',
              [current.schoolId, current.studentId, row.beforeAmount, row.reference, row.paidAt],
            );
          } else {
            await connection.query(`
              INSERT INTO ${oldSource.table}
                (school_id, student_id, amount, reference, paid_at, recorded_by)
              VALUES (?, ?, ?, ?, ?, ?)`,
            [current.schoolId, current.studentId, row.beforeAmount, row.reference, row.paidAt, row.recordedBy]);
          }
        } else {
          await connection.rollback();
          return res.status(409).json({ error: 'A source payment changed after this transfer; it cannot be safely edited.' });
        }
      }
      await connection.query(`DELETE FROM ${oldDestination.table} WHERE id = ?`, [oldPayment.id]);
      const transfer = await applyTransfer(connection, {
        studentId: current.studentId, schoolId: current.schoolId,
        fromCategory, toCategory, amount: cents(amount), actorId: positiveInteger(req.user.sub),
      });
      const reportSnapshot = await createReportSnapshot(connection, current.studentId, current.schoolId);
      const previousState = stateOf(current);
      const nextState = {
        fromCategory, toCategory, amount,
        sourceBalanceBefore: transfer.sourceBalanceBefore,
        sourceBalanceAfter: transfer.sourceBalanceAfter,
        destinationBalanceBefore: transfer.destinationBalanceBefore,
        destinationBalanceAfter: transfer.destinationBalanceAfter,
        reason,
        parentEmail: contacts?.email || null, parentPhone: contacts?.phone || null,
      };
      await connection.query(`
        UPDATE payment_category_changes SET from_category = ?, to_category = ?, amount = ?,
          source_balance_before = ?, source_balance_after = ?,
          destination_balance_before = ?, destination_balance_after = ?,
          source_payment_rows = ?::jsonb, destination_payment = ?::jsonb, reason = ?,
          report_snapshot = ?::jsonb,
          parent_email = ?, parent_phone = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?`,
      [
        fromCategory, toCategory, amount, transfer.sourceBalanceBefore, transfer.sourceBalanceAfter,
        transfer.destinationBalanceBefore, transfer.destinationBalanceAfter,
        JSON.stringify(transfer.sourcePaymentRows), JSON.stringify(transfer.destinationPayment),
        reason, JSON.stringify(reportSnapshot), contacts?.email || null, contacts?.phone || null, reportId,
      ]);
      await connection.query(`
        INSERT INTO payment_category_change_revisions
          (payment_category_change_id, school_id, action, actor_id, previous_state, next_state)
        VALUES (?, ?, 'corrected', ?, ?::jsonb, ?::jsonb)`,
      [reportId, current.schoolId, positiveInteger(req.user.sub), JSON.stringify(previousState), JSON.stringify(nextState)]);
      await connection.commit();
      const report = await selectReport(reportId, schoolId);
      const deliveryResults = await deliverReport(report, contacts);
      return res.json({
        message: 'Payment category change corrected.',
        warning: deliveryResults.every(({ sent }) => sent)
          ? null
          : 'The correction was saved, but one or more parent notifications failed. Check notification settings and use Share to retry.',
        deliveryResults,
        report,
      });
    } catch (error) {
      await connection.rollback();
      if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/reports/:reportId/share', async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId && !isPlatformAdminRole(req.user.role)) return;
    const reportId = positiveInteger(req.params.reportId);
    const contacts = validateContacts(req.body);
    if (!reportId) return res.status(400).json({ error: 'Choose a valid report.' });
    if (!contacts) return res.status(400).json({ error: 'Enter a valid parent email and/or telephone number before sharing.' });
    const report = await selectReport(reportId, schoolId);
    if (!report) return res.status(404).json({ error: 'Payment category report not found.' });
    const deliveryResults = await deliverReport(report, contacts);
    if (!deliveryResults.some(({ sent }) => sent)) {
      return res.status(503).json({ error: 'The report was saved, but notification delivery failed. Check email and WhatsApp configuration, then try sharing again.', deliveryResults });
    }
    await pool.query(`
      UPDATE payment_category_changes SET parent_email = ?, parent_phone = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND school_id = ?`,
    [contacts.email, contacts.phone, reportId, report.schoolId]);
    await pool.query(`
      INSERT INTO payment_category_change_revisions
        (payment_category_change_id, school_id, action, actor_id, next_state)
      VALUES (?, ?, 'shared', ?, ?::jsonb)`,
    [reportId, report.schoolId, positiveInteger(req.user.sub), JSON.stringify({ ...contacts, deliveryResults })]);
    return res.json({ message: 'Payment category report shared.', deliveryResults });
  });

  router.get('/reports/:reportId/pdf', async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId && !isPlatformAdminRole(req.user.role)) return;
    const reportId = positiveInteger(req.params.reportId);
    if (!reportId) return res.status(400).json({ error: 'Choose a valid report.' });
    const report = await selectReport(reportId, schoolId);
    if (!report) return res.status(404).json({ error: 'Payment category report not found.' });
    const pdf = await buildReportPdf(report, appUrl, schoolLogoDirectory);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${report.reportCode}.pdf"`);
    return res.send(pdf);
  });

  return router;
}

async function buildReportPdf(report, appUrl, schoolLogoDirectory) {
  const qr = await QRCode.toBuffer(
    `${appUrl}/app/payment-category-change?reportCode=${encodeURIComponent(report.reportCode)}`,
    { width: 240, margin: 1 },
  );
  const snapshot = report.reportSnapshot || {};
  const { schoolLogo, studentPhoto } = schoolLogoDirectory
    ? await loadReportImages(report, appUrl, schoolLogoDirectory)
    : { schoolLogo: null, studentPhoto: null };
  const page = { width: 595.28, height: 841.89 };
  const margin = 38;
  const contentWidth = page.width - margin * 2;
  const summary = snapshot.financeSummary || [];
  const totalSummary = snapshot.totals || summarizeCategoryBalances(summary);
  const parentName = snapshot.parentName || 'Not available in student records';
  const parentPhone = report.parentPhone || snapshot.profileParentPhone || 'Not provided';
  const parentEmail = report.parentEmail || snapshot.profileParentEmail || 'Not provided';
  const formatMoney = (value) => `${Number(value || 0).toLocaleString('en-US', {
    maximumFractionDigits: 2,
  })}`;
  const formatDate = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Date not available' : date.toLocaleString();
  };
  const drawBand = (doc, title, x, y, width, fill = '#c8e5fa', textColor = '#123d73') => {
    doc.roundedRect(x, y, width, 18, 3).fill(fill);
    doc.fillColor(textColor).font('Helvetica-Bold').fontSize(8).text(title.toUpperCase(), x + 8, y + 5, {
      width: width - 16, lineBreak: false,
    });
  };
  const drawGrid = (doc, x, y, widths, headers, values, rowHeight, headerHeight = 23) => {
    let columnX = x;
    headers.forEach((header, index) => {
      const width = widths[index];
      doc.rect(columnX, y, width, headerHeight).fillAndStroke('#edf5fb', '#cdddea');
      doc.fillColor('#26394f').font('Helvetica-Bold').fontSize(7).text(header, columnX + 3, y + 5, {
        width: width - 6, height: headerHeight - 7, align: 'center', lineBreak: true,
      });
      columnX += width;
    });
    columnX = x;
    values.forEach((value, index) => {
      const width = widths[index];
      doc.rect(columnX, y + headerHeight, width, rowHeight).fillAndStroke('#ffffff', '#d8e3ed');
      doc.fillColor('#263445').font(index === 0 ? 'Helvetica' : 'Helvetica').fontSize(7.2)
        .text(String(value ?? '—'), columnX + 4, y + headerHeight + 7, {
          width: width - 8, height: rowHeight - 9, align: index === 0 ? 'left' : 'center',
          ellipsis: true, lineBreak: false,
        });
      columnX += width;
    });
  };
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4', margin, info: { Title: `Payment category change report ${report.reportCode}` },
    });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.rect(0, 0, page.width, page.height).fill('#ffffff');
    doc.roundedRect(margin, 30, 58, 58, 11).fill('#f1f5f9');
    if (schoolLogo) doc.image(schoolLogo, margin + 3, 33, { fit: [52, 52], align: 'center', valign: 'center' });
    else {
      doc.fillColor('#175365').font('Helvetica-Bold').fontSize(19)
        .text(String(report.schoolName || 'S').slice(0, 2).toUpperCase(), margin, 50, { width: 58, align: 'center' });
    }
    doc.fillColor('#123d73').font('Helvetica-Bold').fontSize(14)
      .text(String(report.schoolName || 'School'), margin + 68, 35, { width: 250, height: 20, ellipsis: true });
    doc.fillColor('#34465b').font('Helvetica').fontSize(7.3)
      .text([snapshot.schoolAddress, snapshot.schoolDistrict, snapshot.schoolSector].filter(Boolean).join(' · ') || 'School address not available', margin + 68, 54, { width: 250, height: 12, ellipsis: true })
      .text([report.schoolPhone, report.schoolEmail].filter(Boolean).join(' · ') || 'School contact not available', margin + 68, 67, { width: 250, height: 12, ellipsis: true });
    doc.roundedRect(364, 28, 193, 42, 7).fill('#123d73');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(12).text('PAYMENT CATEGORY', 370, 36, { width: 181, align: 'center' });
    doc.fontSize(12).text('CHANGE REPORT', 370, 51, { width: 181, align: 'center' });
    doc.fillColor('#263445').font('Helvetica-Bold').fontSize(7)
      .text(`Report No: ${report.reportCode}`, 364, 77, { width: 193, align: 'right' })
      .font('Helvetica').text(`Generated: ${formatDate(report.createdAt)}`, 364, 88, { width: 193, align: 'right' })
      .text(`Reference Code: ${report.reportCode}`, 364, 99, { width: 193, align: 'right' });

    drawBand(doc, 'Student information', margin, 115, contentWidth);
    doc.roundedRect(margin, 134, contentWidth, 70, 4).fillAndStroke('#ffffff', '#d6e3ef');
    if (studentPhoto) doc.image(studentPhoto, margin + 9, 140, { fit: [57, 58], align: 'center', valign: 'center' });
    else {
      doc.roundedRect(margin + 9, 140, 57, 58, 4).fill('#e8f1f8');
      doc.fillColor('#175365').font('Helvetica-Bold').fontSize(18)
        .text(String(report.studentName || 'S').split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase(), margin + 9, 160, { width: 57, align: 'center' });
    }
    const studentFields = [
      ['Student name', report.studentName],
      ['Admission No.', report.admissionNumber],
      ['Class', snapshot.className],
      ['Parent name', parentName],
      ['Phone', parentPhone],
      ['Email', parentEmail],
    ];
    studentFields.forEach(([label, value], index) => {
      const row = index < 3 ? index : index - 3;
      const column = index < 3 ? 0 : 1;
      const x = margin + 80 + column * 215;
      const y = 143 + row * 17;
      doc.fillColor('#34465b').font('Helvetica').fontSize(7.2).text(`${label}:`, x, y, { width: 66, lineBreak: false });
      doc.fillColor('#172b46').font(index === 0 ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5)
        .text(String(value || 'Not available in records'), x + 67, y, { width: 157, lineBreak: false, ellipsis: true });
    });

    drawBand(doc, 'Payment category change details', margin, 211, contentWidth);
    drawGrid(doc, margin, 230, [26, 112, 104, 91, 105, 81],
      ['No', 'Description', 'Category From', 'Amount Removed (RWF)', 'Category To', 'Amount Added (RWF)'],
      ['1', 'Change Payment Category', CATEGORIES[report.fromCategory]?.label,
        formatMoney(report.amount), CATEGORIES[report.toCategory]?.label, formatMoney(report.amount)], 25, 28);

    const splitY = 315;
    const halfWidth = 250;
    drawBand(doc, 'Before change · source category', margin, splitY, halfWidth, '#fee2e2', '#991b1b');
    drawGrid(doc, margin, splitY + 19, [66, 63, 59, 62],
      ['Category', 'Previous (RWF)', 'Removed (RWF)', 'Remaining (RWF)'],
      [CATEGORIES[report.fromCategory]?.label, formatMoney(report.sourceBalanceBefore),
        formatMoney(report.amount), formatMoney(report.sourceBalanceAfter)], 25, 28);
    const rightX = page.width - margin - halfWidth;
    drawBand(doc, 'After change · destination category', rightX, splitY, halfWidth, '#dcfce7', '#166534');
    drawGrid(doc, rightX, splitY + 19, [66, 63, 59, 62],
      ['Category', 'Previous (RWF)', 'Added (RWF)', 'New amount (RWF)'],
      [CATEGORIES[report.toCategory]?.label, formatMoney(report.destinationBalanceBefore),
        formatMoney(report.amount), formatMoney(report.destinationBalanceAfter)], 25, 28);
    doc.moveTo(page.width / 2 - 10, splitY + 49).lineTo(page.width / 2 + 10, splitY + 49).lineWidth(3).strokeColor('#1676d2').stroke();
    doc.moveTo(page.width / 2 + 3, splitY + 43).lineTo(page.width / 2 + 10, splitY + 49).lineTo(page.width / 2 + 3, splitY + 55).lineWidth(3).strokeColor('#1676d2').stroke();

    drawBand(doc, `Student payment summary · after change · ${snapshot.academicYear || ''}`, margin, 398, contentWidth);
    const summaryRows = CATEGORY_KEYS.map((key) => {
      const item = summary.find((category) => category.key === key);
      return item
        ? [item.label, formatMoney(item.expected), formatMoney(item.paid), formatMoney(item.remaining), item.status]
        : [CATEGORIES[key].label, 'Not configured', '0', 'Not available', 'Not configured'];
    });
    const summaryWidths = [130, 98, 98, 98, 95];
    drawGrid(doc, margin, 417, summaryWidths,
      ['Category', 'Total Required (RWF)', 'Total Paid (RWF)', 'Remaining (RWF)', 'Status'],
      summaryRows[0], 19, 23);
    summaryRows.slice(1).forEach((row, index) => {
      const y = 459 + index * 19;
      let x = margin;
      summaryWidths.forEach((width, column) => {
        doc.rect(x, y, width, 19).fillAndStroke('#ffffff', '#d8e3ed');
        doc.fillColor(column === 4 ? (row[column] === 'Paid' ? '#166534' : row[column] === 'Outstanding' ? '#b91c1c' : '#52636b') : '#263445')
          .font(column === 4 ? 'Helvetica-Bold' : 'Helvetica').fontSize(7)
          .text(String(row[column]), x + 4, y + 6, { width: width - 8, lineBreak: false, ellipsis: true, align: column === 0 ? 'left' : 'center' });
        x += width;
      });
    });
    const totalY = 459 + (summaryRows.length - 1) * 19;
    let totalX = margin;
    const totalValues = ['TOTAL', formatMoney(totalSummary.expected), formatMoney(totalSummary.paid), formatMoney(totalSummary.remaining), '—'];
    summaryWidths.forEach((width, column) => {
      doc.rect(totalX, totalY, width, 21).fillAndStroke('#d8ecfc', '#bfd7ea');
      doc.fillColor('#123d73').font('Helvetica-Bold').fontSize(7.2)
        .text(totalValues[column], totalX + 4, totalY + 7, { width: width - 8, lineBreak: false, ellipsis: true, align: column === 0 ? 'left' : 'center' });
      totalX += width;
    });

    const infoY = totalY + 9 + 21;
    drawBand(doc, 'Request information', margin, infoY, 251);
    drawBand(doc, 'Processing record', margin + 258, infoY, 185);
    drawBand(doc, 'Verify report', margin + 450, infoY, 69);
    const infoRows = [
      ['Requested by', `${report.createdByName || 'Not available'} (${report.createdByRole || 'user'})`],
      ['Request date', formatDate(report.createdAt)],
      ['Parent contact', parentPhone],
      ['Parent email', parentEmail],
      ['Notification channels', [report.parentEmail ? 'Email PDF' : null, report.parentPhone ? 'WhatsApp' : null].filter(Boolean).join(' and ') || 'None recorded'],
    ];
    infoRows.forEach(([label, value], index) => {
      const y = infoY + 25 + index * 13;
      doc.fillColor('#34465b').font('Helvetica').fontSize(6.6).text(`${label}:`, margin + 7, y, { width: 75, lineBreak: false });
      doc.fillColor('#172b46').font('Helvetica').fontSize(6.7).text(value, margin + 83, y, { width: 160, lineBreak: false, ellipsis: true });
    });
    const reason = String(report.reason || 'Not provided');
    const reasonY = infoY + 91;
    const reasonHeight = doc.font('Helvetica').fontSize(6.7).heightOfString(reason, { width: 235, lineGap: 1 });
    doc.fillColor('#34465b').font('Helvetica-Bold').fontSize(6.6).text('Reason / remarks:', margin + 7, reasonY, { width: 82, lineBreak: false });
    doc.fillColor('#172b46').font('Helvetica').fontSize(6.7).text(
      reasonHeight > 35 ? 'See full reason on the continuation page.' : reason,
      margin + 7, reasonY + 10, { width: 235, height: 35, lineGap: 1 },
    );

    const processingX = margin + 265;
    doc.fillColor('#34465b').font('Helvetica').fontSize(7)
      .text('Processed by:', processingX + 5, infoY + 28, { width: 170, lineBreak: false });
    doc.fillColor('#172b46').font('Helvetica-Bold').fontSize(8)
      .text(report.createdByName || 'Not available', processingX + 5, infoY + 43, { width: 170, lineBreak: false, ellipsis: true });
    doc.fillColor('#34465b').font('Helvetica').fontSize(7)
      .text(`Role: ${report.createdByRole || 'Not available'}`, processingX + 5, infoY + 57, { width: 170, lineBreak: false, ellipsis: true });
    doc.moveTo(processingX + 10, infoY + 88).lineTo(processingX + 175, infoY + 88).lineWidth(0.8).strokeColor('#61758a').stroke();
    doc.fillColor('#52636b').font('Helvetica').fontSize(6.3)
      .text('System audit record · No handwritten signature stored', processingX + 5, infoY + 94, { width: 175, align: 'center' });
    doc.image(qr, margin + 453, infoY + 24, { width: 62, height: 62 });
    doc.fillColor('#172b46').font('Helvetica-Bold').fontSize(6.4)
      .text('Scan to verify', margin + 450, infoY + 91, { width: 69, align: 'center' })
      .font('Helvetica').text(`Code: ${report.reportCode}`, margin + 450, infoY + 101, { width: 69, align: 'center', ellipsis: true });

    const footerY = Math.min(infoY + 145, 793);
    doc.moveTo(0, footerY).lineTo(page.width, footerY).lineWidth(4).strokeColor('#15803d').stroke();
    doc.moveTo(0, footerY + 4).lineTo(page.width, footerY + 4).lineWidth(6).strokeColor('#123d73').stroke();
    doc.fillColor('#123d73').font('Helvetica-Bold').fontSize(6.5)
      .text(String(report.schoolName || 'School'), margin, footerY + 16, { width: 250, lineBreak: false, ellipsis: true });
    doc.fillColor('#52636b').font('Helvetica').fontSize(6)
      .text(`Computer-generated report · Reference ${report.reportCode}`, margin, footerY + 26, { width: contentWidth, align: 'center', lineBreak: false });
    if (reasonHeight > 35) {
      doc.addPage();
      doc.rect(0, 0, page.width, page.height).fill('#ffffff');
      doc.roundedRect(margin, 34, 58, 58, 11).fill('#f1f5f9');
      if (schoolLogo) doc.image(schoolLogo, margin + 3, 37, { fit: [52, 52], align: 'center', valign: 'center' });
      else doc.fillColor('#175365').font('Helvetica-Bold').fontSize(19)
        .text(String(report.schoolName || 'S').slice(0, 2).toUpperCase(), margin, 54, { width: 58, align: 'center' });
      doc.fillColor('#123d73').font('Helvetica-Bold').fontSize(14)
        .text(String(report.schoolName || 'School'), margin + 68, 39, { width: 300, lineBreak: false, ellipsis: true });
      doc.fillColor('#52636b').font('Helvetica').fontSize(8)
        .text(`Report ${report.reportCode} · Reason continuation`, margin + 68, 61, { width: 400 });
      drawBand(doc, 'Full reason / remarks', margin, 116, contentWidth);
      doc.roundedRect(margin, 138, contentWidth, Math.min(reasonHeight + 24, 630), 5).fillAndStroke('#ffffff', '#d6e3ef');
      doc.fillColor('#172b46').font('Helvetica').fontSize(10)
        .text(reason, margin + 12, 150, { width: contentWidth - 24, height: 600, lineGap: 2 });
      doc.moveTo(0, 800).lineTo(page.width, 800).lineWidth(6).strokeColor('#123d73').stroke();
      doc.fillColor('#52636b').font('Helvetica').fontSize(7)
        .text(`Report ${report.reportCode} · Page 2`, margin, 812, { width: contentWidth, align: 'center' });
    }
    doc.end();
  });
}

module.exports = {
  createFinancePaymentCategoryChangeRouter,
  buildReportPdf,
  cents,
  positiveAmountString,
  validateContacts,
  loadReportImages,
  createReportSnapshot,
};
