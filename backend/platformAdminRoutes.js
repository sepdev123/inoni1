const express = require('express');

const editableSchoolFields = {
  schoolName: ['school_name', 180],
  schoolCode: ['school_code', 40],
  registrationNumber: ['registration_number', 80],
  province: ['province', 80],
  district: ['district', 80],
  sector: ['sector', 80],
  cell: ['cell', 80],
  village: ['village', 80],
  address: ['address', 2000],
  email: ['email', 190],
  phone: ['phone', 30],
  schoolType: ['school_type', 80],
  contactPerson: ['contact_person', 120],
  logoUrl: ['logo_url', 1000],
};

const schoolSelect = `id, school_name AS "schoolName", school_code AS "schoolCode",
  registration_number AS "registrationNumber", province, district, sector, cell, village,
  address, email, phone, school_type AS "schoolType", education_levels AS "educationLevels",
  contact_person AS "contactPerson", logo_url AS "logoUrl", status,
  created_at AS "createdAt", approval_date AS "approvalDate", review_reason AS "reviewReason"`;

const financeCategories = new Set([
  'school-fees', 'school-feeding', 'transport', 'school-uniform', 'school-material',
]);

const financeRowsCte = `
  WITH ledger_entries AS (
    SELECT 'school-fees'::TEXT AS category, 'fees'::TEXT AS payment_table,
      payment.id::TEXT AS payment_id, payment.school_id AS payment_school_id,
      payment.student_id, payment.amount, payment.reference, payment.paid_at,
      NULL::INTEGER AS recorded_by
    FROM fees payment
    UNION ALL
    SELECT 'school-feeding', 'feeding_finance_payments', payment.id::TEXT,
      payment.school_id, payment.student_id, payment.amount, payment.reference,
      payment.paid_at, payment.recorded_by
    FROM feeding_finance_payments payment
    UNION ALL
    SELECT 'transport', 'transport_finance_payments', payment.id::TEXT,
      payment.school_id, payment.student_id, payment.amount, payment.reference,
      payment.paid_at, payment.recorded_by
    FROM transport_finance_payments payment
    UNION ALL
    SELECT 'school-uniform', 'uniform_finance_payments', payment.id::TEXT,
      payment.school_id, payment.student_id, payment.amount, payment.reference,
      payment.paid_at, payment.recorded_by
    FROM uniform_finance_payments payment
    UNION ALL
    SELECT 'school-material', 'material_finance_payments', payment.id::TEXT,
      payment.school_id, payment.student_id, payment.amount, payment.reference,
      payment.paid_at, payment.recorded_by
    FROM material_finance_payments payment
  ),
  paid_rows AS (
    SELECT ledger.payment_table || ':' || ledger.payment_id AS id,
      COALESCE(ledger.payment_school_id, student.school_id) AS "schoolId",
      school.school_name AS "schoolName", student.id AS "studentId",
      student.full_name AS "studentName", student.admission_number AS "admissionNumber",
      ledger.category, ledger.amount, 'RWF'::TEXT AS currency,
      'paid'::TEXT AS status, COALESCE(mobile.channel, 'manual') AS channel,
      ledger.reference, ledger.paid_at AS "occurredAt",
      CASE WHEN mobile.id IS NOT NULL
        THEN COALESCE(payer.full_name, 'Public Mobile Money payer')
        ELSE COALESCE(linked_parents.names, 'Not recorded')
      END AS "payerName",
      mobile.phone_number AS "payerPhone",
      CASE WHEN mobile.id IS NOT NULL THEN 'Africa''s Talking'
        ELSE COALESCE(recorder.full_name, append_event.actor_name, 'Not captured')
      END AS "recordedBy",
      NULL::TEXT AS "cancelledBy", NULL::TEXT AS "providerStatus"
    FROM ledger_entries ledger
    JOIN students student ON student.id = ledger.student_id
    LEFT JOIN schools school ON school.id = COALESCE(ledger.payment_school_id, student.school_id)
    LEFT JOIN users recorder ON recorder.id = ledger.recorded_by
    LEFT JOIN mobile_payment_transactions mobile
      ON mobile.id::TEXT = CASE WHEN ledger.reference LIKE 'AT-%' THEN SUBSTRING(ledger.reference FROM 4) ELSE '' END
    LEFT JOIN users payer ON payer.id = mobile.parent_id
    LEFT JOIN LATERAL (
      SELECT STRING_AGG(DISTINCT parent.full_name, ', ' ORDER BY parent.full_name) AS names
      FROM parent_students link
      JOIN users parent ON parent.id = link.parent_id
      WHERE link.student_id = student.id
    ) linked_parents ON TRUE
    LEFT JOIN platform_finance_payment_events append_event
      ON append_event.payment_table = ledger.payment_table
      AND append_event.payment_id = ledger.payment_id
      AND append_event.event_type = 'recorded'
  ),
  mobile_attempts AS (
    SELECT 'mobile:' || payment.id::TEXT AS id, payment.school_id AS "schoolId",
      school.school_name AS "schoolName", student.id AS "studentId",
      student.full_name AS "studentName", student.admission_number AS "admissionNumber",
      payment.category, payment.amount, payment.currency,
      CASE WHEN LOWER(COALESCE(payment.provider_status, '')) IN ('cancelled', 'canceled')
        THEN 'cancelled' ELSE payment.status END AS status,
      payment.channel, COALESCE(payment.payment_reference, payment.id::TEXT) AS reference,
      COALESCE(payment.completed_at, payment.initiated_at) AS "occurredAt",
      COALESCE(payer.full_name, 'Public Mobile Money payer') AS "payerName",
      payment.phone_number AS "payerPhone",
      'Africa''s Talking'::TEXT AS "recordedBy",
      CASE WHEN LOWER(COALESCE(payment.provider_status, '')) IN ('cancelled', 'canceled')
        THEN 'Provider callback (actor not supplied)' ELSE NULL END AS "cancelledBy",
      payment.provider_status AS "providerStatus"
    FROM mobile_payment_transactions payment
    JOIN students student ON student.id = payment.student_id
    JOIN schools school ON school.id = payment.school_id
    LEFT JOIN users payer ON payer.id = payment.parent_id
    WHERE payment.status <> 'successful'
  ),
  cancelled_rows AS (
    SELECT 'cancelled:' || event.id::TEXT AS id, event.school_id AS "schoolId",
      school.school_name AS "schoolName", event.student_id AS "studentId",
      student.full_name AS "studentName", student.admission_number AS "admissionNumber",
      event.category, event.amount, 'RWF'::TEXT AS currency, 'cancelled'::TEXT AS status,
      event.channel, event.reference, event.occurred_at AS "occurredAt",
      COALESCE(linked_parents.names, 'Not recorded') AS "payerName",
      NULL::TEXT AS "payerPhone",
      COALESCE(append_event.actor_name, 'Not captured') AS "recordedBy",
      COALESCE(event.actor_name, 'Not captured') AS "cancelledBy",
      NULL::TEXT AS "providerStatus"
    FROM platform_finance_payment_events event
    LEFT JOIN schools school ON school.id = event.school_id
    LEFT JOIN students student ON student.id = event.student_id
    LEFT JOIN LATERAL (
      SELECT STRING_AGG(DISTINCT parent.full_name, ', ' ORDER BY parent.full_name) AS names
      FROM parent_students link
      JOIN users parent ON parent.id = link.parent_id
      WHERE link.student_id = event.student_id
    ) linked_parents ON TRUE
    LEFT JOIN platform_finance_payment_events append_event
      ON append_event.payment_table = event.payment_table
      AND append_event.payment_id = event.payment_id
      AND append_event.event_type = 'recorded'
    WHERE event.event_type = 'cancelled'
  ),
  finance_rows AS (
    SELECT * FROM paid_rows
    UNION ALL SELECT * FROM mobile_attempts
    UNION ALL SELECT * FROM cancelled_rows
  )`;

function createPlatformAdminRouter(pool, requireAuth, sendNotificationToUser) {
  const router = express.Router();
  router.use(requireAuth, async (req, res, next) => {
    if (req.user.role !== 'super_admin') return res.status(403).json({ error: 'Super Admin access is required.' });
    try {
      const [rows] = await pool.query("SELECT id FROM users WHERE id = ? AND role = 'super_admin' AND is_active = TRUE LIMIT 1", [req.user.sub]);
      if (!rows.length) return res.status(403).json({ error: 'This Super Admin account is no longer active.' });
      return next();
    } catch (error) {
      console.error('Super Admin authorization check failed:', error);
      return res.status(503).json({ error: 'Unable to verify platform administrator access.' });
    }
  });

  async function audit(req, action, resourceType, resourceId, schoolId, metadata = {}) {
    await pool.query(`INSERT INTO platform_admin_audit_logs
      (actor_id, actor_role, action, resource_type, resource_id, school_id, ip_address, metadata)
      VALUES (?, 'super_admin', ?, ?, ?, ?, ?, ?::jsonb)`, [
      req.user.sub, action, resourceType, resourceId == null ? null : String(resourceId),
      schoolId || null, String(req.socket.remoteAddress || '').slice(0, 80),
      JSON.stringify(metadata),
    ]);
  }

  function pagination(req) {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(50, Math.max(1, Number.parseInt(req.query.pageSize, 10) || 20));
    return { page, pageSize, offset: (page - 1) * pageSize };
  }

  function validEmail(value) {
    return !value || (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 190);
  }

  function validIsoDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }

  router.get('/dashboard', async (req, res) => {
    try {
      const [
        schoolCounts, userCounts, studentCount, schoolsByProvince, schoolsByDistrict,
        recentSchools, pendingSchools, recentActivity,
      ] = await Promise.all([
        pool.query(`SELECT COUNT(*) AS total,
          COUNT(*) FILTER (WHERE status IN ('active', 'approved')) AS active,
          COUNT(*) FILTER (WHERE status = 'inactive') AS inactive,
          COUNT(*) FILTER (WHERE status = 'pending') AS pending,
          COUNT(*) FILTER (WHERE status = 'rejected') AS rejected
          FROM schools`),
        pool.query(`SELECT COUNT(*) AS total,
          COUNT(*) FILTER (WHERE role = 'school_director') AS directors,
          COUNT(*) FILTER (WHERE role = 'school_admin') AS admins,
          COUNT(*) FILTER (WHERE role = 'teacher') AS teachers,
          COUNT(*) FILTER (WHERE role = 'accountant') AS accountants,
          COUNT(*) FILTER (WHERE role = 'parent') AS parents
          FROM users WHERE role <> 'super_admin'`),
        pool.query('SELECT COUNT(*) AS total FROM students'),
        pool.query(`SELECT COALESCE(province, 'Not specified') AS name, COUNT(*) AS total
          FROM schools GROUP BY province ORDER BY total DESC, name LIMIT 12`),
        pool.query(`SELECT COALESCE(district, 'Not specified') AS name, COUNT(*) AS total
          FROM schools GROUP BY district ORDER BY total DESC, name LIMIT 12`),
        pool.query(`SELECT ${schoolSelect} FROM schools ORDER BY created_at DESC, id DESC LIMIT 8`),
        pool.query(`SELECT ${schoolSelect} FROM schools WHERE status = 'pending' ORDER BY created_at ASC LIMIT 8`),
        pool.query(`SELECT id, action, resource_type AS "resourceType", resource_id AS "resourceId",
          school_id AS "schoolId", metadata, created_at AS "createdAt"
          FROM platform_admin_audit_logs ORDER BY created_at DESC LIMIT 8`),
      ]);
      return res.json({
        schools: schoolCounts[0][0],
        users: { ...userCounts[0][0], students: studentCount[0][0].total },
        schoolsByProvince: schoolsByProvince[0],
        schoolsByDistrict: schoolsByDistrict[0],
        recentSchools: recentSchools[0],
        pendingSchools: pendingSchools[0],
        recentActivity: recentActivity[0],
      });
    } catch (error) {
      console.error('GET /api/platform-admin/dashboard failed:', error);
      return res.status(503).json({ error: 'Unable to load platform statistics.' });
    }
  });

  router.get('/finance/summary', async (req, res) => {
    const category = String(req.query.category || '').trim();
    const schoolId = req.query.schoolId ? Number(req.query.schoolId) : null;
    if (category && !financeCategories.has(category)) return res.status(400).json({ error: 'Choose a valid finance category.' });
    if (schoolId !== null && (!Number.isSafeInteger(schoolId) || schoolId < 1)) return res.status(400).json({ error: 'Choose a valid school.' });
    const conditions = [];
    const values = [];
    if (category) { conditions.push('category = ?'); values.push(category); }
    if (schoolId !== null) { conditions.push('"schoolId" = ?'); values.push(schoolId); }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    try {
      const [totals, byCategory, byChannel] = await Promise.all([
        pool.query(`${financeRowsCte}
          SELECT
            COALESCE(SUM(amount) FILTER (WHERE status = 'paid'), 0) AS "allTimePaid",
            COALESCE(SUM(amount) FILTER (WHERE status = 'paid' AND "occurredAt"::DATE = CURRENT_DATE), 0) AS "todayPaid",
            COALESCE(SUM(amount) FILTER (WHERE status = 'paid' AND "occurredAt" >= DATE_TRUNC('week', CURRENT_DATE)), 0) AS "weekPaid",
            COUNT(*) FILTER (WHERE status = 'pending') AS pending,
            COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled,
            COUNT(*) FILTER (WHERE status = 'paid') AS "paidCount"
          FROM finance_rows ${where}`, values),
        pool.query(`${financeRowsCte}
          SELECT category,
            COALESCE(SUM(amount) FILTER (WHERE status = 'paid'), 0) AS "paidAmount",
            COUNT(*) FILTER (WHERE status = 'paid') AS "paidCount",
            COUNT(*) FILTER (WHERE status = 'pending') AS pending,
            COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled
          FROM finance_rows ${where}
          GROUP BY category ORDER BY category`, values),
        pool.query(`${financeRowsCte}
          SELECT channel,
            COALESCE(SUM(amount) FILTER (WHERE status = 'paid'), 0) AS "paidAmount",
            COUNT(*) FILTER (WHERE status = 'paid') AS "paidCount",
            COUNT(*) FILTER (WHERE status = 'pending') AS pending
          FROM finance_rows ${where}
          GROUP BY channel ORDER BY channel`, values),
      ]);
      return res.json({
        totals: totals[0][0],
        categories: byCategory[0],
        channels: byChannel[0],
        ussdConfigured: Boolean(process.env.AFRICASTALKING_USSD_TOKEN && process.env.AFRICASTALKING_USSD_SERVICE_CODE),
      });
    } catch (error) {
      console.error('GET /api/platform-admin/finance/summary failed:', error);
      return res.status(503).json({ error: 'Unable to load platform finance totals.' });
    }
  });

  router.get('/finance/payments', async (req, res) => {
    const { page, pageSize, offset } = pagination(req);
    const category = String(req.query.category || '').trim();
    const status = String(req.query.status || '').trim();
    const channel = String(req.query.channel || '').trim();
    const school = String(req.query.school || '').trim().slice(0, 120);
    const search = String(req.query.search || '').trim().slice(0, 120);
    const dateFrom = String(req.query.dateFrom || '').trim();
    const dateTo = String(req.query.dateTo || '').trim();
    if (category && !financeCategories.has(category)) return res.status(400).json({ error: 'Choose a valid finance category.' });
    if (status && !['paid', 'pending', 'failed', 'cancelled', 'review_required'].includes(status)) return res.status(400).json({ error: 'Choose a valid payment status.' });
    if (channel && !['web', 'manual', 'ussd'].includes(channel)) return res.status(400).json({ error: 'Choose a valid payment channel.' });
    if ((dateFrom && !validIsoDate(dateFrom)) || (dateTo && !validIsoDate(dateTo))) {
      return res.status(400).json({ error: 'Enter dates using YYYY-MM-DD.' });
    }
    if (dateFrom && dateTo && dateFrom > dateTo) return res.status(400).json({ error: 'The start date must be before the end date.' });
    const conditions = [];
    const values = [];
    if (category) { conditions.push('category = ?'); values.push(category); }
    if (status) { conditions.push('status = ?'); values.push(status); }
    if (channel) { conditions.push('channel = ?'); values.push(channel); }
    if (school) { conditions.push('"schoolName" ILIKE ?'); values.push(`%${school}%`); }
    if (dateFrom) { conditions.push('"occurredAt" >= ?::DATE'); values.push(dateFrom); }
    if (dateTo) { conditions.push('"occurredAt" < (?::DATE + INTERVAL \'1 day\')'); values.push(dateTo); }
    if (search) {
      conditions.push(`(
        "schoolName" ILIKE ? OR "studentName" ILIKE ? OR "admissionNumber" ILIKE ?
        OR "payerName" ILIKE ? OR "payerPhone" ILIKE ? OR reference ILIKE ?
        OR "recordedBy" ILIKE ? OR "cancelledBy" ILIKE ?
      )`);
      values.push(...Array(8).fill(`%${search}%`));
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    try {
      const [payments, counts] = await Promise.all([
        pool.query(`${financeRowsCte}
          SELECT id, "schoolId", "schoolName", "studentId", "studentName",
            "admissionNumber", category, amount, currency, status, channel,
            reference, "occurredAt", "payerName", "payerPhone", "recordedBy",
            "cancelledBy", "providerStatus"
          FROM finance_rows ${where}
          ORDER BY "occurredAt" DESC NULLS LAST, id DESC
          LIMIT ? OFFSET ?`, [...values, pageSize, offset]),
        pool.query(`${financeRowsCte}
          SELECT COUNT(*) AS total,
            COALESCE(SUM(amount) FILTER (WHERE status = 'paid'), 0) AS "filteredPaid"
          FROM finance_rows ${where}`, values),
      ]);
      return res.json({
        payments: payments[0],
        total: Number(counts[0][0].total),
        filteredPaid: Number(counts[0][0].filteredPaid),
        page,
        pageSize,
      });
    } catch (error) {
      console.error('GET /api/platform-admin/finance/payments failed:', error);
      return res.status(503).json({ error: 'Unable to load platform payment records.' });
    }
  });

  router.get('/finance/schools', async (req, res) => {
    const { page, pageSize, offset } = pagination(req);
    const category = String(req.query.category || '').trim();
    const search = String(req.query.search || '').trim().slice(0, 120);
    if (category && !financeCategories.has(category)) return res.status(400).json({ error: 'Choose a valid finance category.' });
    const conditions = [];
    const values = [];
    if (search) {
      conditions.push('(school_name ILIKE ? OR school_code ILIKE ? OR district ILIKE ?)');
      values.push(...Array(3).fill(`%${search}%`));
    }
    const schoolWhere = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const categoryWhere = category ? 'WHERE category = ?' : '';
    try {
      const [schools, totals] = await Promise.all([
        pool.query(`${financeRowsCte},
          school_totals AS (
            SELECT "schoolId", COALESCE(SUM(amount) FILTER (WHERE status = 'paid'), 0) AS "allTimePaid",
              COALESCE(SUM(amount) FILTER (WHERE status = 'paid' AND "occurredAt"::DATE = CURRENT_DATE), 0) AS "todayPaid",
              COALESCE(SUM(amount) FILTER (WHERE status = 'paid' AND "occurredAt" >= DATE_TRUNC('week', CURRENT_DATE)), 0) AS "weekPaid",
              COUNT(*) FILTER (WHERE status = 'paid') AS "paymentCount"
            FROM finance_rows ${categoryWhere}
            GROUP BY "schoolId"
          )
          SELECT school.id, school.school_name AS "schoolName", school.school_code AS "schoolCode",
            school.district, COALESCE(school_totals."allTimePaid", 0) AS "allTimePaid",
            COALESCE(school_totals."todayPaid", 0) AS "todayPaid",
            COALESCE(school_totals."weekPaid", 0) AS "weekPaid",
            COALESCE(school_totals."paymentCount", 0) AS "paymentCount"
          FROM schools school
          LEFT JOIN school_totals ON school_totals."schoolId" = school.id
          ${schoolWhere}
          ORDER BY "allTimePaid" DESC, school.school_name
          LIMIT ? OFFSET ?`,
        [...(category ? [category] : []), ...values, pageSize, offset]),
        pool.query(`SELECT COUNT(*) AS total FROM schools ${schoolWhere}`, values),
      ]);
      return res.json({ schools: schools[0], total: Number(totals[0][0].total), page, pageSize });
    } catch (error) {
      console.error('GET /api/platform-admin/finance/schools failed:', error);
      return res.status(503).json({ error: 'Unable to load school finance summaries.' });
    }
  });

  router.get('/schools', async (req, res) => {
    const { page, pageSize, offset } = pagination(req);
    const status = String(req.query.status || '').trim();
    const province = String(req.query.province || '').trim();
    const district = String(req.query.district || '').trim();
    const search = String(req.query.search || '').trim().slice(0, 120);
    const sort = String(req.query.sort || 'newest');
    const conditions = [];
    const values = [];
    if (status && ['pending', 'approved', 'active', 'inactive', 'rejected', 'suspended', 'archived'].includes(status)) {
      conditions.push('status = ?'); values.push(status);
    }
    if (province) { conditions.push('province = ?'); values.push(province); }
    if (district) { conditions.push('district = ?'); values.push(district); }
    if (search) {
      conditions.push('(school_name ILIKE ? OR school_code ILIKE ? OR email ILIKE ? OR district ILIKE ?)');
      values.push(...Array(4).fill(`%${search}%`));
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const orderBy = sort === 'name' ? 'school_name ASC, created_at DESC' : 'created_at DESC, school_name';
    try {
      const [rows, counts, provinces, districts] = await Promise.all([
        pool.query(`SELECT ${schoolSelect} FROM schools ${where}
          ORDER BY ${orderBy} LIMIT ? OFFSET ?`, [...values, pageSize, offset]),
        pool.query(`SELECT COUNT(*) AS total FROM schools ${where}`, values),
        pool.query(`SELECT DISTINCT province FROM schools WHERE province IS NOT NULL ORDER BY province`),
        pool.query(`SELECT DISTINCT district FROM schools WHERE district IS NOT NULL ORDER BY district`),
      ]);
      return res.json({ schools: rows[0], total: Number(counts[0][0].total), page, pageSize, provinces: provinces[0].map((row) => row.province), districts: districts[0].map((row) => row.district) });
    } catch (error) {
      console.error('GET /api/platform-admin/schools failed:', error);
      return res.status(503).json({ error: 'Unable to load schools.' });
    }
  });

  router.post('/schools', async (req, res) => {
    const body = req.body || {};
    const schoolName = String(body.schoolName || '').trim();
    const schoolCode = String(body.schoolCode || '').trim().toUpperCase();
    const email = String(body.email || '').trim().toLowerCase() || null;
    const registrationNumber = String(body.registrationNumber || '').trim() || null;
    if (!schoolName || schoolName.length > 180 || !/^[A-Z0-9-]{2,40}$/.test(schoolCode) || !validEmail(email)) {
      return res.status(400).json({ error: 'Provide a valid school name, unique school code, and valid email.' });
    }
    const logoUrl = String(body.logoUrl || '').trim();
    if (logoUrl && (!/^https:\/\/\S+$/i.test(logoUrl) || logoUrl.length > 1000)) {
      return res.status(400).json({ error: 'Enter a valid HTTPS logo URL.' });
    }
    try {
      if (email) {
        const [duplicates] = await pool.query(`SELECT id FROM schools WHERE LOWER(email) = ?
          UNION ALL SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1`, [email, email]);
        if (duplicates.length) return res.status(409).json({ error: 'This email is already connected to an account or school.' });
      }
      const levels = Array.isArray(body.educationLevels) ? body.educationLevels.map((level) => String(level).trim()).filter(Boolean).slice(0, 20) : [];
      const [result] = await pool.query(`INSERT INTO schools
        (school_name, school_code, registration_number, province, district, sector, cell, village,
         address, email, phone, school_type, education_levels, contact_person, logo_url, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, 'pending')`,
      [schoolName, schoolCode, registrationNumber, body.province || null, body.district || null,
        body.sector || null, body.cell || null, body.village || null, body.address || null, email,
        body.phone || null, body.schoolType || null, JSON.stringify(levels), body.contactPerson || null, logoUrl || null]);
      const [[school]] = await pool.query(`SELECT ${schoolSelect} FROM schools WHERE id = ?`, [result.insertId]);
      await audit(req, 'school_created', 'school', school.id, school.id, { schoolCode });
      return res.status(201).json({ school });
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'The school code, registration number or email is already in use.' });
      console.error('POST /api/platform-admin/schools failed:', error);
      return res.status(503).json({ error: 'Unable to create the school.' });
    }
  });

  router.get('/schools/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'A valid school id is required.' });
    try {
      const [[school]] = await pool.query(`SELECT ${schoolSelect} FROM schools WHERE id = ?`, [id]);
      if (!school) return res.status(404).json({ error: 'School not found.' });
      const [users, students, classes, subjects, teachers, parents, attendance, finance, activity] = await Promise.all([
        pool.query(`SELECT id, full_name AS "fullName", username, email, phone, role,
          is_active AS "isActive", created_at AS "createdAt"
          FROM users WHERE school_id = ? AND role <> 'super_admin' ORDER BY role, full_name LIMIT 100`, [id]),
        pool.query('SELECT COUNT(*) AS total FROM students WHERE school_id = ?', [id]),
        pool.query('SELECT COUNT(*) AS total FROM classes WHERE school_id = ?', [id]),
        pool.query('SELECT COUNT(*) AS total FROM subjects WHERE school_id = ?', [id]),
        pool.query("SELECT COUNT(*) AS total FROM users WHERE school_id = ? AND role = 'teacher'", [id]),
        pool.query("SELECT COUNT(*) AS total FROM users WHERE school_id = ? AND role = 'parent'", [id]),
        pool.query(`SELECT COUNT(*) AS total,
          COUNT(*) FILTER (WHERE status = 'present') AS present
          FROM attendance WHERE school_id = ?`, [id]),
        pool.query('SELECT COALESCE(SUM(amount), 0) AS totalFeesRecorded FROM fees WHERE school_id = ?', [id]),
        pool.query(`SELECT id, action, resource_type AS "resourceType", resource_id AS "resourceId",
          metadata, created_at AS "createdAt" FROM platform_admin_audit_logs
          WHERE school_id = ? ORDER BY created_at DESC LIMIT 20`, [id]),
      ]);
      await audit(req, 'school_profile_viewed', 'school', id, id);
      const attendanceTotal = Number(attendance[0][0].total);
      return res.json({
        school,
        users: users[0],
        statistics: {
          users: users[0].length,
          students: students[0][0].total,
          teachers: teachers[0][0].total,
          parents: parents[0][0].total,
          classes: classes[0][0].total,
          subjects: subjects[0][0].total,
          attendancePercent: attendanceTotal ? Math.round(Number(attendance[0][0].present) * 100 / attendanceTotal) : 0,
          attendanceRecords: attendanceTotal,
          totalFeesRecorded: finance[0][0].totalFeesRecorded,
        },
        activity: activity[0],
      });
    } catch (error) {
      console.error('GET /api/platform-admin/schools/:id failed:', error);
      return res.status(503).json({ error: 'Unable to load school profile.' });
    }
  });

  router.patch('/schools/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'A valid school id is required.' });
    const updates = [];
    const values = [];
    for (const [key, [column, maxLength]] of Object.entries(editableSchoolFields)) {
      if (req.body?.[key] === undefined) continue;
      let value = String(req.body[key] ?? '').trim();
      if (key === 'schoolCode') value = value.toUpperCase();
      if (value.length > maxLength) return res.status(400).json({ error: `${key} is too long.` });
      if (key === 'schoolCode' && !/^[A-Z0-9-]{2,40}$/.test(value)) return res.status(400).json({ error: 'Enter a valid school code.' });
      if (key === 'email' && !validEmail(value)) return res.status(400).json({ error: 'Enter a valid email address.' });
      updates.push(`${column} = ?`); values.push(value || null);
    }
    if (req.body?.educationLevels !== undefined) {
      if (!Array.isArray(req.body.educationLevels)) return res.status(400).json({ error: 'Education levels must be a list.' });
      updates.push('education_levels = ?::jsonb');
      values.push(JSON.stringify(req.body.educationLevels.map((item) => String(item).trim()).filter(Boolean).slice(0, 20)));
    }
    if (req.body?.logoUrl !== undefined) {
      const logoUrl = String(req.body.logoUrl || '').trim();
      if (logoUrl && (!/^https:\/\/\S+$/i.test(logoUrl) || logoUrl.length > 1000)) return res.status(400).json({ error: 'Enter a valid HTTPS logo URL.' });
    }
    if (!updates.length) return res.status(400).json({ error: 'No editable school information was provided.' });
    values.push(id);
    try {
      if (req.body.email) {
        const email = String(req.body.email).trim().toLowerCase();
        const [duplicates] = await pool.query(`SELECT id FROM schools WHERE LOWER(email) = ? AND id <> ?
          UNION ALL SELECT id FROM users WHERE LOWER(email) = ? AND school_id <> ? LIMIT 1`, [email, id, email, id]);
        if (duplicates.length) return res.status(409).json({ error: 'This email is already connected to another account or school.' });
      }
      const [result] = await pool.query(`UPDATE schools SET ${updates.join(', ')}, updated_at = NOW() WHERE id = ?`, values);
      if (!result.affectedRows) return res.status(404).json({ error: 'School not found.' });
      const [[school]] = await pool.query(`SELECT ${schoolSelect} FROM schools WHERE id = ?`, [id]);
      await audit(req, 'school_updated', 'school', id, id, { fields: Object.keys(req.body) });
      return res.json({ school });
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'The school code, registration number or email is already in use.' });
      console.error('PATCH /api/platform-admin/schools/:id failed:', error);
      return res.status(503).json({ error: 'Unable to update school information.' });
    }
  });

  router.patch('/schools/:id/status', async (req, res) => {
    const id = Number(req.params.id);
    const status = String(req.body?.status || '');
    const reason = String(req.body?.reason || '').trim();
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'A valid school id is required.' });
    if (!['approved', 'active', 'inactive', 'rejected', 'suspended', 'archived'].includes(status)) {
      return res.status(400).json({ error: 'Choose a supported school status.' });
    }
    if (status === 'rejected' && reason.length < 5) return res.status(400).json({ error: 'Provide a reason when rejecting a school application.' });
    try {
      const approvalUpdate = ['approved', 'active'].includes(status) ? ', approval_date = COALESCE(approval_date, NOW()), approved_by = ?' : '';
      const params = ['approved', 'active'].includes(status)
        ? [status, reason || null, req.user.sub, id]
        : [status, reason || null, id];
      const [result] = await pool.query(`UPDATE schools SET status = ?, review_reason = ?${approvalUpdate}, updated_at = NOW() WHERE id = ?`, params);
      if (!result.affectedRows) return res.status(404).json({ error: 'School not found.' });
      if (['approved', 'active', 'rejected'].includes(status)) {
        const title = status === 'rejected' ? 'School application decision' : 'School application approved';
        const message = status === 'rejected'
          ? `Your school application was rejected. Reason: ${reason}`
          : 'Your school application was approved. You can now sign in and access your school workspace.';
        const [recipients] = await pool.query(
          `SELECT id, full_name AS fullName, email, phone FROM users
           WHERE school_id = ? AND is_active = TRUE AND role IN ('school_director', 'school_admin')`,
          [id],
        );
        await pool.query(`INSERT INTO notifications (recipient_id, school_id, channel, source, title, message, sent_at)
          SELECT id, school_id, 'in_app', 'school_review', ?, ?, NOW()
          FROM users WHERE school_id = ? AND is_active = TRUE AND role IN ('school_director', 'school_admin')`, [title, message, id]);
        await Promise.allSettled(recipients.map((user) => sendNotificationToUser({
          recipientId: user.id, user, title, message, context: 'FKAMS school application review',
        })));
      }
      await audit(req, `school_${status}`, 'school', id, id, reason ? { reason } : {});
      return res.json({ message: `School ${status}.` });
    } catch (error) {
      console.error('PATCH /api/platform-admin/schools/:id/status failed:', error);
      return res.status(503).json({ error: 'Unable to update school status.' });
    }
  });

  router.get('/users', async (req, res) => {
    const { page, pageSize, offset } = pagination(req);
    const search = String(req.query.search || '').trim().slice(0, 120);
    const role = String(req.query.role || '').trim();
    const schoolId = Number(req.query.schoolId) || null;
    const conditions = ["u.role <> 'super_admin'"];
    const values = [];
    if (search) { conditions.push('(u.full_name ILIKE ? OR u.email ILIKE ? OR u.username ILIKE ?)'); values.push(...Array(3).fill(`%${search}%`)); }
    if (['school_director', 'school_admin', 'teacher', 'accountant', 'student', 'parent'].includes(role)) { conditions.push('u.role = ?'); values.push(role); }
    if (schoolId) { conditions.push('u.school_id = ?'); values.push(schoolId); }
    const where = conditions.join(' AND ');
    try {
      const [rows, counts] = await Promise.all([
        pool.query(`SELECT u.id, u.full_name AS "fullName", u.username, u.email, u.phone, u.role,
          u.is_active AS "isActive", u.school_id AS "schoolId", s.school_name AS "schoolName",
          u.created_at AS "createdAt" FROM users u LEFT JOIN schools s ON s.id = u.school_id
          WHERE ${where} ORDER BY u.created_at DESC, u.full_name LIMIT ? OFFSET ?`, [...values, pageSize, offset]),
        pool.query(`SELECT COUNT(*) AS total FROM users u WHERE ${where}`, values),
      ]);
      return res.json({ users: rows[0], total: Number(counts[0][0].total), page, pageSize });
    } catch (error) {
      console.error('GET /api/platform-admin/users failed:', error);
      return res.status(503).json({ error: 'Unable to load platform users.' });
    }
  });

  router.patch('/users/:id/status', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1 || typeof req.body?.isActive !== 'boolean') {
      return res.status(400).json({ error: 'A valid user and active status are required.' });
    }
    try {
      const [result] = await pool.query(`UPDATE users SET is_active = ?
        WHERE id = ? AND role <> 'super_admin'`, [req.body.isActive, id]);
      if (!result.affectedRows) return res.status(404).json({ error: 'User not found or protected.' });
      await audit(req, req.body.isActive ? 'user_activated' : 'user_deactivated', 'user', id, null);
      return res.json({ message: req.body.isActive ? 'User activated.' : 'User deactivated.' });
    } catch (error) {
      console.error('PATCH /api/platform-admin/users/:id/status failed:', error);
      return res.status(503).json({ error: 'Unable to update user status.' });
    }
  });

  router.get('/reports', async (req, res) => {
    const fromDate = String(req.query.fromDate || '');
    const toDate = String(req.query.toDate || '');
    const province = String(req.query.province || '');
    const district = String(req.query.district || '');
    const search = String(req.query.search || '').trim().slice(0, 120);
    const schoolId = req.query.schoolId ? Number(req.query.schoolId) : null;
    const isValidDate = (value) => !value || (/^\d{4}-\d{2}-\d{2}$/.test(value)
      && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
      && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value);
    if (!isValidDate(fromDate) || !isValidDate(toDate)
      || (fromDate && toDate && fromDate > toDate)
      || (schoolId !== null && (!Number.isSafeInteger(schoolId) || schoolId < 1))) {
      return res.status(400).json({ error: 'Report filters are invalid.' });
    }
    const schoolConditions = ['1 = 1'];
    const schoolValues = [];
    if (fromDate) { schoolConditions.push('created_at >= ?::date'); schoolValues.push(fromDate); }
    if (toDate) { schoolConditions.push('created_at < (?::date + INTERVAL \'1 day\')'); schoolValues.push(toDate); }
    if (province) { schoolConditions.push('province = ?'); schoolValues.push(province); }
    if (district) { schoolConditions.push('district = ?'); schoolValues.push(district); }
    if (schoolId) { schoolConditions.push('id = ?'); schoolValues.push(schoolId); }
    if (search) { schoolConditions.push('(school_name ILIKE ? OR school_code ILIKE ?)'); schoolValues.push(`%${search}%`, `%${search}%`); }
    const schoolWhere = schoolConditions.join(' AND ');
    const userConditions = ["role <> 'super_admin'"];
    const userValues = [];
    if (fromDate) { userConditions.push('created_at >= ?::date'); userValues.push(fromDate); }
    if (toDate) { userConditions.push('created_at < (?::date + INTERVAL \'1 day\')'); userValues.push(toDate); }
    if (schoolId) { userConditions.push('school_id = ?'); userValues.push(schoolId); }
    if (province || district || search) {
      const schoolFilter = [];
      if (province) { schoolFilter.push('s.province = ?'); userValues.push(province); }
      if (district) { schoolFilter.push('s.district = ?'); userValues.push(district); }
      if (search) { schoolFilter.push('(s.school_name ILIKE ? OR s.school_code ILIKE ?)'); userValues.push(`%${search}%`, `%${search}%`); }
      userConditions.push(`EXISTS (SELECT 1 FROM schools s WHERE s.id = users.school_id AND ${schoolFilter.join(' AND ')})`);
    }
    const userWhere = userConditions.join(' AND ');
    const trendDateCondition = fromDate || toDate ? '' : " AND created_at >= NOW() - INTERVAL '12 months'";
    try {
      const [summary, schoolsByProvince, schoolsByDistrict, usersByRole, registrationTrend, provinces, districts] = await Promise.all([
        pool.query(`SELECT COUNT(*) AS total,
          COUNT(*) FILTER (WHERE status IN ('active', 'approved')) AS active,
          COUNT(*) FILTER (WHERE status IN ('inactive', 'suspended')) AS inactive,
          COUNT(*) FILTER (WHERE status = 'pending') AS pending
          FROM schools WHERE ${schoolWhere}`, schoolValues),
        pool.query(`SELECT COALESCE(province, 'Not specified') AS name, COUNT(*) AS total FROM schools WHERE ${schoolWhere} GROUP BY province ORDER BY total DESC`, schoolValues),
        pool.query(`SELECT COALESCE(district, 'Not specified') AS name, COUNT(*) AS total FROM schools WHERE ${schoolWhere} GROUP BY district ORDER BY total DESC LIMIT 30`, schoolValues),
        pool.query(`SELECT role, COUNT(*) AS total FROM users WHERE ${userWhere} GROUP BY role ORDER BY role`, userValues),
        pool.query(`SELECT date_trunc('month', created_at)::date AS month, COUNT(*) AS total
          FROM schools WHERE ${schoolWhere}${trendDateCondition}
          GROUP BY date_trunc('month', created_at) ORDER BY month`, schoolValues),
        pool.query('SELECT DISTINCT province FROM schools WHERE province IS NOT NULL ORDER BY province'),
        pool.query(`SELECT DISTINCT district FROM schools WHERE district IS NOT NULL ${province ? 'AND province = ?' : ''} ORDER BY district`, province ? [province] : []),
      ]);
      return res.json({
        summary: summary[0][0],
        schoolsByProvince: schoolsByProvince[0],
        schoolsByDistrict: schoolsByDistrict[0],
        usersByRole: usersByRole[0],
        registrationTrend: registrationTrend[0],
        provinces: provinces[0].map((row) => row.province),
        districts: districts[0].map((row) => row.district),
      });
    } catch (error) {
      console.error('GET /api/platform-admin/reports failed:', error);
      return res.status(503).json({ error: 'Unable to generate platform reports.' });
    }
  });

  router.get('/audit', async (req, res) => {
    const { page, pageSize, offset } = pagination(req);
    try {
      const [rows, counts] = await Promise.all([
        pool.query(`SELECT a.id, a.actor_id AS "actorId", u.full_name AS "actorName", a.actor_role AS "actorRole",
          a.action, a.resource_type AS "resourceType", a.resource_id AS "resourceId", a.school_id AS "schoolId",
          s.school_name AS "schoolName", a.ip_address AS "ipAddress", a.metadata, a.created_at AS "createdAt"
          FROM platform_admin_audit_logs a LEFT JOIN users u ON u.id = a.actor_id
          LEFT JOIN schools s ON s.id = a.school_id
          ORDER BY a.created_at DESC LIMIT ? OFFSET ?`, [pageSize, offset]),
        pool.query('SELECT COUNT(*) AS total FROM platform_admin_audit_logs'),
      ]);
      return res.json({ entries: rows[0], total: Number(counts[0][0].total), page, pageSize });
    } catch (error) {
      console.error('GET /api/platform-admin/audit failed:', error);
      return res.status(503).json({ error: 'Unable to load audit history.' });
    }
  });

  router.get('/settings', async (_req, res) => {
    try {
      const [rows] = await pool.query('SELECT setting_key AS key, setting_value AS value, updated_at AS "updatedAt" FROM platform_settings ORDER BY setting_key');
      return res.json({ settings: Object.fromEntries(rows.map((row) => [row.key, row.value])) });
    } catch (error) {
      console.error('GET /api/platform-admin/settings failed:', error);
      return res.status(503).json({ error: 'Unable to load platform settings.' });
    }
  });

  router.put('/settings', async (req, res) => {
    const settings = req.body?.settings;
    if (!settings || typeof settings !== 'object' || Array.isArray(settings) || Object.keys(settings).length > 30) {
      return res.status(400).json({ error: 'Provide a valid platform settings object.' });
    }
    const allowedKeys = new Set(['platformName', 'contactEmail', 'contactPhone', 'address', 'defaultLanguage', 'timeZone', 'dateFormat', 'maintenanceMode']);
    const entries = Object.entries(settings);
    if (entries.some(([key, value]) => !allowedKeys.has(key) || JSON.stringify(value).length > 2000)) {
      return res.status(400).json({ error: 'One or more platform settings are invalid.' });
    }
    const contactEmail = settings.contactEmail;
    if (contactEmail && (typeof contactEmail !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail))) {
      return res.status(400).json({ error: 'Enter a valid platform contact email.' });
    }
    try {
      for (const [key, value] of entries) {
        await pool.query(`INSERT INTO platform_settings (setting_key, setting_value, updated_by, updated_at)
          VALUES (?, ?::jsonb, ?, NOW())
          ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value,
          updated_by = EXCLUDED.updated_by, updated_at = NOW()`, [key, JSON.stringify(value), req.user.sub]);
      }
      await audit(req, 'platform_settings_updated', 'platform_settings', null, null, { changedKeys: entries.map(([key]) => key) });
      const [rows] = await pool.query('SELECT setting_key AS key, setting_value AS value FROM platform_settings ORDER BY setting_key');
      return res.json({ settings: Object.fromEntries(rows.map((row) => [row.key, row.value])) });
    } catch (error) {
      console.error('PUT /api/platform-admin/settings failed:', error);
      return res.status(503).json({ error: 'Unable to save platform settings.' });
    }
  });

  router.get('/notifications', async (req, res) => {
    const { page, pageSize, offset } = pagination(req);
    try {
      const [rows, counts] = await Promise.all([
        pool.query(`SELECT n.id, n.title, n.message, n.channel, n.sent_at AS "sentAt",
          n.created_at AS "createdAt", u.full_name AS recipient, u.role, s.school_name AS "schoolName"
          FROM notifications n JOIN users u ON u.id = n.recipient_id
          LEFT JOIN schools s ON s.id = u.school_id
          WHERE n.source IN ('platform', 'school_review') ORDER BY n.created_at DESC LIMIT ? OFFSET ?`, [pageSize, offset]),
        pool.query("SELECT COUNT(*) AS total FROM notifications WHERE source IN ('platform', 'school_review')"),
      ]);
      return res.json({ notifications: rows[0], total: Number(counts[0][0].total), page, pageSize });
    } catch (error) {
      console.error('GET /api/platform-admin/notifications failed:', error);
      return res.status(503).json({ error: 'Unable to load platform notifications.' });
    }
  });

  router.post('/notifications', async (req, res) => {
    const title = String(req.body?.title || '').trim();
    const message = String(req.body?.message || '').trim();
    const audience = String(req.body?.audience || '');
    if (!title || title.length > 180 || !message || message.length > 5000
      || !['all_schools', 'school_directors', 'school_admins', 'selected_schools'].includes(audience)) {
      return res.status(400).json({ error: 'Provide a title, message and valid recipient audience.' });
    }
    const roles = audience === 'school_directors' ? ['school_director']
      : audience === 'school_admins' ? ['school_admin'] : ['school_director', 'school_admin'];
    const schoolIds = Array.isArray(req.body.schoolIds) ? req.body.schoolIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0) : [];
    if (audience === 'selected_schools' && !schoolIds.length) return res.status(400).json({ error: 'Select at least one school.' });
    if (schoolIds.length > 200) return res.status(400).json({ error: 'Select no more than 200 schools per announcement.' });
    try {
      if (audience === 'selected_schools') {
        const uniqueIds = [...new Set(schoolIds)];
        const [selectedSchools] = await pool.query(`SELECT id FROM schools WHERE id IN (${uniqueIds.map(() => '?').join(', ')})`, uniqueIds);
        if (selectedSchools.length !== uniqueIds.length) return res.status(400).json({ error: 'One or more selected schools could not be found.' });
      }
      const rolePlaceholders = roles.map(() => '?').join(', ');
      const schoolClause = audience === 'selected_schools' ? `AND school_id IN (${schoolIds.map(() => '?').join(', ')})` : '';
      const [recipients] = await pool.query(
        `SELECT id, full_name AS fullName, email, phone FROM users
         WHERE is_active = TRUE AND role IN (${rolePlaceholders}) ${schoolClause}`,
        [...roles, ...schoolIds],
      );
      const [result] = await pool.query(`INSERT INTO notifications (recipient_id, school_id, channel, source, title, message, sent_at)
        SELECT id, school_id, 'in_app', 'platform', ?, ?, NOW() FROM users
        WHERE is_active = TRUE AND role IN (${rolePlaceholders}) ${schoolClause}`,
      [title, message, ...roles, ...schoolIds]);
      await Promise.allSettled(recipients.map((user) => sendNotificationToUser({
        recipientId: user.id, user, title, message, context: 'FKAMS platform announcement',
      })));
      await audit(req, 'platform_notification_sent', 'notification', null, null, { audience, recipientCount: result.affectedRows });
      return res.status(201).json({ recipientCount: result.affectedRows });
    } catch (error) {
      console.error('POST /api/platform-admin/notifications failed:', error);
      return res.status(503).json({ error: 'Unable to send platform notification.' });
    }
  });

  return router;
}

module.exports = { createPlatformAdminRouter };
