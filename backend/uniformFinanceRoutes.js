const express = require('express');

const MANAGER_ROLES = ['admin', 'super_admin', 'school_admin', 'school_director', 'dos', 'accountant'];
const VIEWER_ROLES = ['parent', 'student'];

function positiveInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function createSchoolSupplyFinanceRouter({ pool, requireAuth, authorize, tablePrefix, label }) {
  if (!['uniform', 'material'].includes(tablePrefix)) {
    throw new Error('A supported school supply finance type is required.');
  }
  const classSettingsTable = `${tablePrefix}_finance_class_settings`;
  const studentSettingsTable = `${tablePrefix}_finance_student_settings`;
  const invoicesTable = `${tablePrefix}_finance_invoices`;
  const paymentsTable = `${tablePrefix}_finance_payments`;
  const router = express.Router();
  router.use(requireAuth);

  router.get('/', async (req, res) => {
    if (![...MANAGER_ROLES, ...VIEWER_ROLES].includes(req.user?.role)) {
      return res.status(403).json({ error: `You do not have permission to view ${label} finance.` });
    }
    const schoolId = positiveInteger(req.user.schoolId ?? req.user.school_id);
    if (!schoolId) return res.status(403).json({ error: `Assign this account to a school to use ${label} finance.` });

    const isManager = MANAGER_ROLES.includes(req.user.role);
    let studentFilter = '';
    const studentParams = [schoolId];
    if (req.user.role === 'parent') {
      studentFilter = ` AND EXISTS (
        SELECT 1 FROM parent_students ps
        WHERE ps.student_id = student.id AND ps.parent_id = ? AND ps.school_id = student.school_id
      )`;
      studentParams.push(req.user.sub);
    } else if (req.user.role === 'student') {
      studentFilter = ' AND student.user_id = ?';
      studentParams.push(req.user.sub);
    }

    const classSettingVisibility = isManager ? '' : ` AND EXISTS (
      SELECT 1 FROM students student
      WHERE student.school_id = setting.school_id AND student.status = 'active'
        AND COALESCE(NULLIF(student.class_name, ''), 'Unassigned') = setting.class_name${studentFilter}
    )`;
    const studentSettingVisibility = isManager ? '' : ` AND student.status = 'active'${studentFilter}`;
    const [students] = await pool.query(`
      SELECT student.id, student.full_name AS fullName,
        student.admission_number AS admissionNumber, student.class_name AS className
      FROM students student
      WHERE student.school_id = ? AND student.status = 'active'${studentFilter}
      ORDER BY student.class_name, student.full_name`, studentParams);
    let settings;
    if (isManager) {
      const [classSettings] = await pool.query(`
        SELECT id, class_name AS className, NULL::INTEGER AS studentId,
          NULL::TEXT AS studentName, academic_year AS academicYear, amount, 'class'::TEXT AS scope
        FROM ${classSettingsTable}
        WHERE school_id = ?`, [schoolId]);
      const [studentSettings] = await pool.query(`
        SELECT setting.id, COALESCE(NULLIF(student.class_name, ''), 'Unassigned') AS className,
          setting.student_id AS studentId, student.full_name AS studentName,
          setting.academic_year AS academicYear, setting.amount, 'student'::TEXT AS scope
        FROM ${studentSettingsTable} setting
        JOIN students student ON student.id = setting.student_id
        WHERE setting.school_id = ? AND student.school_id = ?`,
      [schoolId, schoolId]);
      settings = [...classSettings, ...studentSettings].sort((left, right) => (
        String(right.academicYear).localeCompare(String(left.academicYear))
        || String(left.className).localeCompare(String(right.className))
        || String(left.scope).localeCompare(String(right.scope))
        || String(left.studentName || '').localeCompare(String(right.studentName || ''))
      ));
    } else {
      [settings] = await pool.query(`
        WITH fee_settings AS (
          SELECT setting.id, setting.class_name, NULL::INTEGER AS student_id,
            NULL::TEXT AS student_name, setting.academic_year, setting.amount, 'class'::TEXT AS scope
          FROM ${classSettingsTable} setting
          WHERE setting.school_id = ?${classSettingVisibility}
          UNION ALL
          SELECT setting.id, COALESCE(NULLIF(student.class_name, ''), 'Unassigned'),
            setting.student_id, student.full_name,
            setting.academic_year, setting.amount, 'student'::TEXT
          FROM ${studentSettingsTable} setting
          JOIN students student ON student.id = setting.student_id
          WHERE setting.school_id = ? AND student.school_id = ?${studentSettingVisibility}
        )
        SELECT id, class_name AS className, student_id AS studentId, student_name AS studentName,
          academic_year AS academicYear, amount, scope
        FROM fee_settings
        ORDER BY academic_year DESC, class_name, scope, student_name`,
      [
        schoolId, ...studentParams.slice(1),
        schoolId, schoolId, ...studentParams.slice(1),
      ]);
    }
    const [invoices] = await pool.query(`
      WITH invoice_progress AS (
        SELECT invoice.*,
          COALESCE(SUM(invoice.amount) OVER (
            PARTITION BY invoice.school_id, invoice.student_id
            ORDER BY invoice.due_date, invoice.id
            ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
          ), 0) AS previous_invoices,
          SUM(invoice.amount) OVER (
            PARTITION BY invoice.school_id, invoice.student_id
            ORDER BY invoice.due_date, invoice.id
            ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
          ) AS cumulative_invoices,
          COALESCE((
            SELECT SUM(payment.amount) FROM ${paymentsTable} payment
            WHERE payment.school_id = invoice.school_id AND payment.student_id = invoice.student_id
          ), 0) AS paid_total
        FROM ${invoicesTable} invoice
        WHERE invoice.school_id = ?
      )
      SELECT invoice.id, invoice.student_id AS studentId, student.full_name AS studentName,
        student.class_name AS className, invoice.invoice_number AS invoiceNumber,
        invoice.description, invoice.amount, invoice.due_date AS dueDate,
        CASE
          WHEN invoice.paid_total >= invoice.cumulative_invoices THEN 'paid'
          WHEN invoice.paid_total > invoice.previous_invoices THEN 'partially_paid'
          WHEN invoice.due_date < CURRENT_DATE THEN 'overdue'
          ELSE 'unpaid'
        END AS status
      FROM invoice_progress invoice
      JOIN students student ON student.id = invoice.student_id
      WHERE student.school_id = ?${studentFilter}
      ORDER BY invoice.due_date DESC, invoice.id DESC`,
    [schoolId, schoolId, ...studentParams.slice(1)]);
    const [payments] = await pool.query(`
      SELECT payment.id, payment.student_id AS studentId, student.full_name AS studentName,
        student.class_name AS className, payment.amount, payment.reference, payment.paid_at AS paidAt
      FROM ${paymentsTable} payment
      JOIN students student ON student.id = payment.student_id
      WHERE payment.school_id = ?${studentFilter}
      ORDER BY payment.paid_at DESC, payment.id DESC`,
    [schoolId, ...studentParams.slice(1)]);
    res.json({ students, settings, invoices, payments });
  });

  router.put('/settings', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = positiveInteger(req.user.schoolId ?? req.user.school_id);
    if (!schoolId) return res.status(403).json({ error: `Assign this account to a school to manage ${label} fees.` });
    const scope = req.body?.scope || 'class';
    const className = String(req.body?.className || '').trim();
    const academicYear = String(req.body?.academicYear || '').trim();
    const amount = Number(req.body?.amount);
    const studentId = positiveInteger(req.body?.studentId);
    if (!['class', 'student'].includes(scope) || !className || className.length > 120
      || !academicYear || academicYear.length > 20 || !Number.isFinite(amount) || amount <= 0
      || (scope === 'student' && !studentId)) {
      return res.status(400).json({ error: `Choose a class or student, academic year and positive ${label} fee.` });
    }
    if (scope === 'student') {
      const [[student]] = await pool.query(`
        SELECT id FROM students
        WHERE id = ? AND school_id = ? AND status = 'active'
          AND COALESCE(NULLIF(class_name, ''), 'Unassigned') = ?`,
      [studentId, schoolId, className]);
      if (!student) return res.status(400).json({ error: 'Choose an active student in the selected class.' });
      await pool.query(`
        INSERT INTO ${studentSettingsTable} (school_id, student_id, academic_year, amount, updated_by)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (school_id, student_id, academic_year)
        DO UPDATE SET amount = EXCLUDED.amount, updated_by = EXCLUDED.updated_by,
          updated_at = CURRENT_TIMESTAMP`,
      [schoolId, studentId, academicYear, amount, positiveInteger(req.user.sub)]);
        const [[savedSetting]] = await pool.query(`
          SELECT id FROM ${studentSettingsTable}
          WHERE school_id = ? AND student_id = ? AND academic_year = ?`,
        [schoolId, studentId, academicYear]);
        if (!savedSetting) {
          return res.status(500).json({ error: `The ${label} fee was written but could not be verified. Refresh and try again.` });
        }
        res.json({
          message: `${label} fee setting saved.`,
          setting: { id: savedSetting.id, scope, className, studentId, academicYear, amount },
        });
    } else {
      const [[student]] = await pool.query(`
        SELECT id FROM students
        WHERE school_id = ? AND status = 'active'
          AND COALESCE(NULLIF(class_name, ''), 'Unassigned') = ?
        LIMIT 1`,
      [schoolId, className]);
      if (!student) return res.status(400).json({ error: 'Choose a class with active students in your school.' });
      await pool.query(`
        INSERT INTO ${classSettingsTable} (school_id, class_name, academic_year, amount, updated_by)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (school_id, class_name, academic_year)
        DO UPDATE SET amount = EXCLUDED.amount, updated_by = EXCLUDED.updated_by,
          updated_at = CURRENT_TIMESTAMP`,
      [schoolId, className, academicYear, amount, positiveInteger(req.user.sub)]);
        const [[savedSetting]] = await pool.query(`
          SELECT id FROM ${classSettingsTable}
          WHERE school_id = ? AND class_name = ? AND academic_year = ?`,
        [schoolId, className, academicYear]);
        if (!savedSetting) {
          return res.status(500).json({ error: `The ${label} fee was written but could not be verified. Refresh and try again.` });
        }
        res.json({
          message: `${label} fee setting saved.`,
          setting: { id: savedSetting.id, scope, className, studentId: null, academicYear, amount },
        });
    }
  });

  router.delete('/settings/:scope/:id', authorize(...MANAGER_ROLES), async (req, res) => {
    const id = positiveInteger(req.params.id);
    const table = req.params.scope === 'student'
      ? studentSettingsTable
      : req.params.scope === 'class' ? classSettingsTable : null;
    if (!id || !table) return res.status(400).json({ error: `Choose a valid ${label} fee setting.` });
    const [result] = await pool.query(`DELETE FROM ${table} WHERE id = ?`, [id]);
    if (!result.affectedRows) return res.status(404).json({ error: `${label} fee setting not found.` });
    res.json({ message: `${label} fee setting deleted.` });
  });

  router.post('/invoices', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = positiveInteger(req.user.schoolId ?? req.user.school_id);
    if (!schoolId) return res.status(403).json({ error: `Assign this account to a school to manage ${label} invoices.` });
    const studentId = positiveInteger(req.body?.studentId);
    const invoiceNumber = String(req.body?.invoiceNumber || '').trim();
    const description = String(req.body?.description || '').trim();
    const amount = Number(req.body?.amount);
    const dueDate = String(req.body?.dueDate || '');
    if (!studentId || !invoiceNumber || invoiceNumber.length > 60 || !description || description.length > 180
      || !Number.isFinite(amount) || amount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)
      || Number.isNaN(Date.parse(`${dueDate}T00:00:00Z`))) {
      return res.status(400).json({ error: 'Student, invoice number, description, positive amount and valid due date are required.' });
    }
    const [[student]] = await pool.query(
      "SELECT id FROM students WHERE id = ? AND school_id = ? AND status = 'active'",
      [studentId, schoolId],
    );
    if (!student) return res.status(400).json({ error: 'Choose an active student in your school.' });
    try {
      const [result] = await pool.query(`
        INSERT INTO ${invoicesTable}
          (school_id, student_id, invoice_number, description, amount, due_date, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [schoolId, studentId, invoiceNumber, description, amount, dueDate, positiveInteger(req.user.sub)]);
      return res.status(201).json({ id: result.insertId, message: `${label} invoice created.` });
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: `That ${label} invoice number already exists.` });
      throw error;
    }
  });

  router.post('/payments', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = positiveInteger(req.user.schoolId ?? req.user.school_id);
    if (!schoolId) return res.status(403).json({ error: `Assign this account to a school to manage ${label} payments.` });
    const studentId = positiveInteger(req.body?.studentId);
    const amount = Number(req.body?.amount);
    const reference = String(req.body?.reference || '').trim();
    if (!studentId || !Number.isFinite(amount) || amount <= 0 || !reference || reference.length > 120) {
      return res.status(400).json({ error: 'Choose a student, positive payment amount and reference.' });
    }
    const [[student]] = await pool.query(
      "SELECT id FROM students WHERE id = ? AND school_id = ? AND status = 'active'",
      [studentId, schoolId],
    );
    if (!student) return res.status(400).json({ error: 'Choose an active student in your school.' });
    const [result] = await pool.query(`
      INSERT INTO ${paymentsTable} (school_id, student_id, amount, reference, recorded_by)
      VALUES (?, ?, ?, ?, ?)`,
    [schoolId, studentId, amount, reference, positiveInteger(req.user.sub)]);
    res.status(201).json({ id: result.insertId, message: `${label} payment recorded.` });
  });

  return router;
}

module.exports = { createSchoolSupplyFinanceRouter };
