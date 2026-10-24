const express = require('express');

const MANAGER_ROLES = ['admin', 'school_admin', 'school_director', 'dos', 'accountant'];
const VIEWER_ROLES = ['parent', 'student'];
const VALID_MORNING_STATUSES = ['on_bus', 'not_using'];

function positiveInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function schoolIdFor(user) {
  return positiveInteger(user?.schoolId ?? user?.school_id);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function createTransportRouter({
  pool,
  requireAuth,
  authorize,
  jwt,
  jwtSecret,
  runWithSchoolContext,
  sendPermissionEmail,
  sendWhatsAppNotification,
  whatsappDelayMs,
  publicApiUrl,
  port,
}) {
  const router = express.Router();
  const apiBase = String(publicApiUrl || `http://localhost:${port}/api`).replace(/\/+$/, '');
  const apiPath = /\/api$/i.test(apiBase) ? apiBase : `${apiBase}/api`;

  function requireSchool(req, res) {
    const schoolId = schoolIdFor(req.user);
    if (!schoolId) {
      res.status(403).json({ error: 'This account must be assigned to a school to use transport.' });
      return null;
    }
    return schoolId;
  }

  function hasRole(req, res, roles) {
    if (!roles.includes(req.user?.role)) {
      res.status(403).json({ error: 'You do not have permission to use this transport action.' });
      return false;
    }
    return true;
  }

  async function getRoutes(schoolId) {
    const [routes] = await pool.query(`
      SELECT r.id, r.name, r.bus_number AS busNumber, r.driver_name AS driverName,
        r.driver_phone AS driverPhone, r.capacity, r.fare, r.is_active AS isActive,
        r.current_latitude AS latitude, r.current_longitude AS longitude,
        r.location_updated_at AS locationUpdatedAt,
        CASE WHEN r.trip_started_at::date = CURRENT_DATE THEN r.trip_started_at END AS tripStartedAt,
        (SELECT COUNT(*) FROM student_transport st
         WHERE st.school_id = r.school_id AND st.route_id = r.id) AS assignedCount,
        (SELECT COUNT(*) FROM transport_daily_status ds
         WHERE ds.school_id = r.school_id AND ds.route_id = r.id
           AND ds.service_date = CURRENT_DATE AND ds.morning_status = 'on_bus') AS todayOnBus,
        GREATEST(r.capacity - (SELECT COUNT(*) FROM transport_daily_status ds
          WHERE ds.school_id = r.school_id AND ds.route_id = r.id
            AND ds.service_date = CURRENT_DATE AND ds.morning_status = 'on_bus'), 0) AS availableCapacity
      FROM transport_routes r
      WHERE r.school_id = ?
      ORDER BY r.name, r.bus_number`, [schoolId]);
    return routes;
  }

  async function getStudents(schoolId, userId = null) {
    const userFilter = userId ? ' AND s.user_id = ?' : '';
    const params = userId ? [schoolId, userId] : [schoolId];
    const [students] = await pool.query(`
      SELECT s.id, s.user_id AS userId, s.full_name AS fullName, s.admission_number AS admissionNumber,
        s.class_name AS className,
        COALESCE(ds.morning_status, 'not_reported') AS morningStatus,
        COALESCE(ds.trip_status, 'waiting') AS tripStatus,
        st.route_id AS assignedRouteId,
        CASE WHEN ds.morning_status = 'not_using' THEN NULL
          ELSE COALESCE(ds.route_id, st.route_id) END AS routeId,
        r.name AS routeName, r.bus_number AS busNumber,
        r.driver_name AS driverName, r.driver_phone AS driverPhone,
        r.current_latitude AS latitude, r.current_longitude AS longitude,
        r.location_updated_at AS locationUpdatedAt,
        (SELECT STRING_AGG(DISTINCT u.full_name, ', ' ORDER BY u.full_name)
         FROM parent_students ps JOIN users u ON u.id = ps.parent_id
         WHERE ps.student_id = s.id AND ps.school_id = s.school_id) AS parentNames
      FROM students s
      LEFT JOIN transport_daily_status ds
        ON ds.school_id = s.school_id AND ds.student_id = s.id AND ds.service_date = CURRENT_DATE
      LEFT JOIN student_transport st ON st.school_id = s.school_id AND st.student_id = s.id
      LEFT JOIN transport_routes r
        ON r.school_id = s.school_id AND r.id = CASE WHEN ds.morning_status = 'not_using'
          THEN NULL ELSE COALESCE(ds.route_id, st.route_id) END
      WHERE s.school_id = ? AND s.status = 'active'${userFilter}
      ORDER BY s.class_name, s.full_name`, params);
    return students;
  }

  async function getParentChildren(userId, schoolId) {
    const [children] = await pool.query(`
      SELECT s.id, s.full_name AS fullName, s.admission_number AS admissionNumber,
        s.class_name AS className,
        COALESCE(ds.morning_status, 'not_reported') AS morningStatus,
        COALESCE(ds.trip_status, 'waiting') AS tripStatus,
        st.route_id AS assignedRouteId,
        CASE WHEN ds.morning_status = 'not_using' THEN NULL
          ELSE COALESCE(ds.route_id, st.route_id) END AS routeId,
        r.name AS routeName, r.bus_number AS busNumber, r.driver_name AS driverName,
        r.driver_phone AS driverPhone, r.current_latitude AS latitude,
        r.current_longitude AS longitude, r.location_updated_at AS locationUpdatedAt
      FROM parent_students ps
      JOIN students s ON s.id = ps.student_id AND s.school_id = ps.school_id
      LEFT JOIN transport_daily_status ds
        ON ds.school_id = s.school_id AND ds.student_id = s.id AND ds.service_date = CURRENT_DATE
      LEFT JOIN student_transport st ON st.school_id = s.school_id AND st.student_id = s.id
      LEFT JOIN transport_routes r
        ON r.school_id = s.school_id AND r.id = CASE WHEN ds.morning_status = 'not_using'
          THEN NULL ELSE COALESCE(ds.route_id, st.route_id) END
      WHERE ps.parent_id = ? AND ps.school_id = ? AND s.status = 'active'
      ORDER BY s.full_name`, [userId, schoolId]);
    return children;
  }

  async function getAssignments(schoolId, user) {
    let query = `
      SELECT s.id AS studentId, s.full_name AS studentName, s.class_name AS className,
        st.route_id AS routeId, r.name AS routeName, r.bus_number AS busNumber,
        r.driver_name AS driverName, r.driver_phone AS driverPhone,
        st.pickup_point AS pickupPoint,
        COALESCE(ds.morning_status, 'not_reported') AS morningStatus,
        COALESCE(ds.trip_status, 'waiting') AS tripStatus
      FROM student_transport st
      JOIN students s ON s.id = st.student_id AND s.school_id = st.school_id
      JOIN transport_routes r ON r.id = st.route_id AND r.school_id = st.school_id
      LEFT JOIN transport_daily_status ds
        ON ds.school_id = st.school_id AND ds.student_id = st.student_id
        AND ds.service_date = CURRENT_DATE
      WHERE st.school_id = ?`;
    const params = [schoolId];
    if (user.role === 'parent') {
      query += ' AND EXISTS (SELECT 1 FROM parent_students ps WHERE ps.student_id = s.id AND ps.parent_id = ? AND ps.school_id = ?)';
      params.push(user.sub, schoolId);
    } else if (user.role === 'student') {
      query += ' AND s.user_id = ?';
      params.push(user.sub);
    }
    query += ' ORDER BY r.name, s.full_name';
    const [rows] = await pool.query(query, params);
    return rows;
  }

  async function getCounts(schoolId) {
    const [[counts]] = await pool.query(`
      SELECT COUNT(*) FILTER (WHERE morning_status = 'on_bus') AS onBus,
        COUNT(*) FILTER (WHERE morning_status = 'not_using') AS notUsing,
        COUNT(*) FILTER (WHERE morning_status = 'not_reported') AS notReported,
        COUNT(*) FILTER (WHERE trip_status = 'on_road') AS onRoad,
        COUNT(*) FILTER (WHERE trip_status = 'gethome') AS gethome
      FROM transport_daily_status
      WHERE school_id = ? AND service_date = CURRENT_DATE`, [schoolId]);
    return Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value || 0)]));
  }

  async function validateStudent(schoolId, studentId) {
    const [rows] = await pool.query(
      'SELECT id FROM students WHERE id = ? AND school_id = ? AND status = \'active\' LIMIT 1',
      [studentId, schoolId],
    );
    return rows[0] || null;
  }

  async function validateRoute(schoolId, routeId, { active = true } = {}) {
    const [rows] = await pool.query(
      `SELECT id, capacity FROM transport_routes
       WHERE id = ? AND school_id = ?${active ? ' AND is_active = TRUE' : ''} LIMIT 1`,
      [routeId, schoolId],
    );
    return rows[0] || null;
  }

  async function recordMorningStatus({ schoolId, studentId, status, routeId, updatedBy }) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[current]] = await connection.query(`
        SELECT trip_status FROM transport_daily_status
        WHERE school_id = ? AND student_id = ? AND service_date = CURRENT_DATE
        FOR UPDATE`, [schoolId, studentId]);
      if (current && current.trip_status !== 'waiting') {
        await connection.rollback();
        return { error: 'Morning transport choices are locked after the trip starts.' };
      }
      const [schoolRoutes] = await connection.query(`
        SELECT id, (trip_started_at::date = CURRENT_DATE) AS tripStartedToday
        FROM transport_routes WHERE school_id = ? ORDER BY id FOR UPDATE`,
      [schoolId]);
      if (schoolRoutes.some((route) => route.tripStartedToday)) {
        await connection.rollback();
        return { error: 'Morning transport choices are locked after the first bus starts its trip.' };
      }

      if (status === 'on_bus' && routeId) {
        const [[route]] = await connection.query(`
          SELECT id, capacity, (trip_started_at::date = CURRENT_DATE) AS tripStartedToday
          FROM transport_routes
          WHERE id = ? AND school_id = ? AND is_active = TRUE
          FOR UPDATE`, [routeId, schoolId]);
        if (!route) {
          await connection.rollback();
          return { error: 'Select an active bus belonging to this school.' };
        }
        if (route.tripStartedToday) {
          await connection.rollback();
          return { error: 'Students cannot be added after the bus has started its trip.' };
        }
        const [[usage]] = await connection.query(`
          SELECT COUNT(*) AS total FROM transport_daily_status
          WHERE school_id = ? AND route_id = ? AND service_date = CURRENT_DATE
            AND morning_status = 'on_bus' AND student_id <> ?`, [schoolId, routeId, studentId]);
        if (Number(usage.total) >= Number(route.capacity)) {
          await connection.rollback();
          return { error: 'That bus has reached its passenger capacity.' };
        }
      }

      await connection.query(`
        INSERT INTO transport_daily_status
          (school_id, student_id, service_date, morning_status, trip_status, route_id, updated_by)
        VALUES (?, ?, CURRENT_DATE, ?, 'waiting', ?, ?)
        ON CONFLICT (school_id, student_id, service_date) DO UPDATE SET
          morning_status = EXCLUDED.morning_status,
          route_id = EXCLUDED.route_id,
          updated_by = EXCLUDED.updated_by,
          updated_at = CURRENT_TIMESTAMP
        RETURNING student_id`,
      [schoolId, studentId, status, status === 'on_bus' ? routeId : null, updatedBy]);
      await connection.commit();
      return { error: null };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  function verifiedArrivalClaims(token) {
    if (!jwtSecret) return null;
    try {
      const claims = jwt.verify(token, jwtSecret, { audience: 'fkams-transport-arrival' });
      return positiveInteger(claims.schoolId)
        && positiveInteger(claims.studentId)
        && positiveInteger(claims.parentId)
        && /^\d{4}-\d{2}-\d{2}$/.test(claims.serviceDate)
        ? claims
        : null;
    } catch {
      return null;
    }
  }

  async function sendArrivalPage(req, res, markArrived) {
    const claims = verifiedArrivalClaims(req.params.token);
    if (!claims) {
      return res.status(410).type('html').send('<!doctype html><html><body><h1>This arrival link has expired.</h1><p>Please open the transport page in your school account.</p></body></html>');
    }
    return runWithSchoolContext({
      schoolId: Number(claims.schoolId),
      userId: Number(claims.parentId),
      authenticated: true,
      platformAdmin: false,
    }, async () => {
      const [rows] = await pool.query(`
        SELECT s.full_name AS fullName, ds.trip_status AS tripStatus
        FROM transport_daily_status ds
        JOIN students s ON s.id = ds.student_id AND s.school_id = ds.school_id
        JOIN parent_students ps ON ps.student_id = s.id AND ps.school_id = s.school_id
        WHERE ds.school_id = ? AND ds.student_id = ? AND ds.service_date = ?
          AND ps.parent_id = ?
        LIMIT 1`, [claims.schoolId, claims.studentId, claims.serviceDate, claims.parentId]);
      const child = rows[0];
      if (!child) {
        return res.status(404).type('html').send('<!doctype html><html><body><h1>Transport record not found.</h1><p>Please contact your school.</p></body></html>');
      }
      if (markArrived && child.tripStatus === 'on_road') {
        await pool.query(`
          UPDATE transport_daily_status SET trip_status = 'gethome', updated_by = ?, updated_at = CURRENT_TIMESTAMP
          WHERE school_id = ? AND student_id = ? AND service_date = ? AND trip_status = 'on_road'`,
        [claims.parentId, claims.schoolId, claims.studentId, claims.serviceDate]);
        child.tripStatus = 'gethome';
      }
      const arrived = child.tripStatus === 'gethome';
      const title = arrived ? 'Arrival confirmed' : 'Confirm your child has arrived';
      const message = arrived
        ? `${escapeHtml(child.fullName)} is marked as safely home.`
        : `Please confirm that ${escapeHtml(child.fullName)} has arrived home.`;
      const action = arrived ? '' : `<form method="post" action="/api/transport/arrival/${encodeURIComponent(req.params.token)}"><button type="submit">Confirm arrival</button></form>`;
      res.type('html').send(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#eff8fa;font:16px Arial,sans-serif;color:#17333d}.card{max-width:440px;margin:24px;padding:32px;border-radius:24px;background:white;box-shadow:0 20px 60px #17333d20;text-align:center}h1{font-size:24px}p{line-height:1.6;color:#52636b}button{border:0;border-radius:12px;background:#147c8f;color:white;padding:14px 22px;font-weight:700;cursor:pointer}</style></head><body><main class="card"><div style="font-size:36px">${arrived ? '✓' : '🚌'}</div><h1>${title}</h1><p>${message}</p>${action}<p style="font-size:12px">Forever King Academy · School transport</p></main></body></html>`);
    });
  }

  router.get('/arrival/:token', (req, res) => sendArrivalPage(req, res, false));
  router.post('/arrival/:token', (req, res) => sendArrivalPage(req, res, true));

  router.use(requireAuth);

  router.get('/overview', async (req, res) => {
    if (!hasRole(req, res, [...MANAGER_ROLES, ...VIEWER_ROLES])) return;
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
    const [routes, counts] = await Promise.all([getRoutes(schoolId), getCounts(schoolId)]);
    const isManager = MANAGER_ROLES.includes(req.user.role);
    const students = isManager
      ? await getStudents(schoolId)
      : req.user.role === 'parent'
        ? await getParentChildren(req.user.sub, schoolId)
        : await getStudents(schoolId, req.user.sub);
    const assignments = await getAssignments(schoolId, req.user);
    res.json({ routes, students, assignments, counts, canManage: isManager });
  });

  router.get('/routes', async (req, res) => {
    if (!hasRole(req, res, [...MANAGER_ROLES, ...VIEWER_ROLES])) return;
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
    res.json({ routes: await getRoutes(schoolId) });
  });

  router.get('/assignments', async (req, res) => {
    if (!hasRole(req, res, [...MANAGER_ROLES, ...VIEWER_ROLES])) return;
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
    res.json({ assignments: await getAssignments(schoolId, req.user) });
  });

  router.get('/finance', async (req, res) => {
    if (!hasRole(req, res, [...MANAGER_ROLES, ...VIEWER_ROLES])) return;
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
    let studentFilter = '';
    const params = [schoolId];
    if (req.user.role === 'parent') {
      studentFilter = ` AND EXISTS (
        SELECT 1 FROM parent_students ps
        WHERE ps.student_id = student.id AND ps.parent_id = ? AND ps.school_id = student.school_id
      )`;
      params.push(req.user.sub);
    } else if (req.user.role === 'student') {
      studentFilter = ' AND student.user_id = ?';
      params.push(req.user.sub);
    }
    const [students] = await pool.query(`
      SELECT student.id, student.full_name AS fullName,
        student.admission_number AS admissionNumber, student.class_name AS className
      FROM students student
      WHERE student.school_id = ? AND student.status = 'active'${studentFilter}
      ORDER BY student.class_name, student.full_name`, params);
    const [settings] = MANAGER_ROLES.includes(req.user.role)
      ? await pool.query(`
        WITH fee_settings AS (
          SELECT setting.id, setting.class_name, NULL::INTEGER AS student_id,
            NULL::TEXT AS student_name, setting.academic_year, setting.amount,
            'class'::TEXT AS scope
          FROM transport_finance_class_settings setting
          UNION ALL
          SELECT setting.id, student.class_name, setting.student_id, student.full_name,
            setting.academic_year, setting.amount, 'student'::TEXT
          FROM transport_finance_student_settings setting
          JOIN students student ON student.id = setting.student_id
        )
        SELECT id, class_name AS className, student_id AS studentId, student_name AS studentName,
          academic_year AS academicYear, amount, scope
        FROM fee_settings
        ORDER BY academic_year DESC, class_name, scope, student_name`)
      : [[]];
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
            SELECT SUM(payment.amount) FROM transport_finance_payments payment
            WHERE payment.school_id = invoice.school_id AND payment.student_id = invoice.student_id
          ), 0) AS paid_total
        FROM transport_finance_invoices invoice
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
    [schoolId, schoolId, ...params.slice(1)]);
    const [payments] = await pool.query(`
      SELECT payment.id, payment.student_id AS studentId, student.full_name AS studentName,
        student.class_name AS className, payment.amount, payment.reference,
        payment.paid_at AS paidAt
      FROM transport_finance_payments payment
      JOIN students student ON student.id = payment.student_id
      WHERE payment.school_id = ?${studentFilter}
      ORDER BY payment.paid_at DESC, payment.id DESC`,
    [schoolId, ...params.slice(1)]);
    res.json({ students, settings, invoices, payments });
  });

  router.put('/finance/settings', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
    const scope = req.body?.scope || 'class';
    const className = String(req.body?.className || '').trim();
    const academicYear = String(req.body?.academicYear || '').trim();
    const amount = Number(req.body?.amount);
    const studentId = positiveInteger(req.body?.studentId);
    if (!['class', 'student'].includes(scope) || !className || className.length > 120
      || !academicYear || academicYear.length > 20 || !Number.isFinite(amount) || amount <= 0
      || (scope === 'student' && !studentId)) {
      return res.status(400).json({ error: 'Choose a class or student, academic year and positive transport fee.' });
    }
    if (scope === 'student') {
      const [[student]] = await pool.query(`
        SELECT id FROM students
        WHERE id = ? AND school_id = ? AND status = 'active' AND class_name = ?`,
      [studentId, schoolId, className]);
      if (!student) return res.status(400).json({ error: 'Choose an active student in the selected class.' });
      await pool.query(`
        INSERT INTO transport_finance_student_settings
          (school_id, student_id, academic_year, amount, updated_by)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (school_id, student_id, academic_year)
        DO UPDATE SET amount = EXCLUDED.amount, updated_by = EXCLUDED.updated_by,
          updated_at = CURRENT_TIMESTAMP`,
      [schoolId, studentId, academicYear, amount, positiveInteger(req.user.sub)]);
    } else {
      const [[activeStudent]] = await pool.query(`
        SELECT id FROM students WHERE school_id = ? AND status = 'active' AND class_name = ? LIMIT 1`,
      [schoolId, className]);
      if (!activeStudent) return res.status(400).json({ error: 'Choose a class with active students in your school.' });
      await pool.query(`
        INSERT INTO transport_finance_class_settings
          (school_id, class_name, academic_year, amount, updated_by)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (school_id, class_name, academic_year)
        DO UPDATE SET amount = EXCLUDED.amount, updated_by = EXCLUDED.updated_by,
          updated_at = CURRENT_TIMESTAMP`,
      [schoolId, className, academicYear, amount, positiveInteger(req.user.sub)]);
    }
    res.json({ message: 'Transport fee setting saved.' });
  });

  router.delete('/finance/settings/:scope/:id', authorize(...MANAGER_ROLES), async (req, res) => {
    const id = positiveInteger(req.params.id);
    const table = req.params.scope === 'student'
      ? 'transport_finance_student_settings'
      : req.params.scope === 'class' ? 'transport_finance_class_settings' : null;
    if (!id || !table) return res.status(400).json({ error: 'Choose a valid transport fee setting.' });
    const [result] = await pool.query(`DELETE FROM ${table} WHERE id = ?`, [id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Transport fee setting not found.' });
    res.json({ message: 'Transport fee setting deleted.' });
  });

  router.post('/finance/invoices', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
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
        INSERT INTO transport_finance_invoices
          (school_id, student_id, invoice_number, description, amount, due_date, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [schoolId, studentId, invoiceNumber, description, amount, dueDate, positiveInteger(req.user.sub)]);
      return res.status(201).json({ id: result.insertId, message: 'Transport invoice created.' });
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'That transport invoice number already exists.' });
      throw error;
    }
  });

  router.post('/finance/payments', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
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
      INSERT INTO transport_finance_payments
        (school_id, student_id, amount, reference, recorded_by)
      VALUES (?, ?, ?, ?, ?)`,
    [schoolId, studentId, amount, reference, positiveInteger(req.user.sub)]);
    res.status(201).json({ id: result.insertId, message: 'Transport payment recorded.' });
  });

  router.post('/routes', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
    const name = String(req.body?.name || '').trim();
    const busNumber = String(req.body?.busNumber || '').trim();
    const capacity = Number(req.body?.capacity);
    const fare = Number(req.body?.fare ?? 0);
    if (!name || name.length > 100 || !busNumber || busNumber.length > 40
      || !Number.isSafeInteger(capacity) || capacity < 1
      || !Number.isFinite(fare) || fare < 0) {
      return res.status(400).json({ error: 'Enter a route name, plate number, positive passenger capacity and a non-negative fare.' });
    }
    let result;
    try {
      [result] = await pool.query(`
        INSERT INTO transport_routes (school_id, name, bus_number, capacity, fare)
        VALUES (?, ?, ?, ?, ?)`, [schoolId, name, busNumber, capacity, fare]);
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'A bus with this plate number already exists.' });
      throw error;
    }
    res.status(201).json({ id: result.insertId, message: 'Bus added.' });
  });

  router.patch('/routes/:routeId', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
    const routeId = positiveInteger(req.params.routeId);
    const name = String(req.body?.name || '').trim();
    const busNumber = String(req.body?.busNumber || '').trim();
    const capacity = Number(req.body?.capacity);
    const fare = Number(req.body?.fare);
    if (!routeId || !name || name.length > 100 || !busNumber || busNumber.length > 40
      || !Number.isSafeInteger(capacity) || capacity < 1
      || !Number.isFinite(fare) || fare < 0) {
      return res.status(400).json({ error: 'Provide a valid route, plate number, capacity and fare.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [today] = await connection.query(`
        SELECT student_id, trip_status FROM transport_daily_status
        WHERE school_id = ? AND route_id = ? AND service_date = CURRENT_DATE
          AND morning_status = 'on_bus'
        FOR UPDATE`, [schoolId, routeId]);
      const [[route]] = await connection.query(
        'SELECT id FROM transport_routes WHERE id = ? AND school_id = ? FOR UPDATE',
        [routeId, schoolId],
      );
      if (!route) {
        await connection.rollback();
        return res.status(404).json({ error: 'Bus not found.' });
      }
      const [[assigned]] = await connection.query(`
        SELECT COUNT(*) AS total FROM student_transport
        WHERE school_id = ? AND route_id = ?`, [schoolId, routeId]);
      if (capacity < Math.max(today.length, Number(assigned.total))) {
        await connection.rollback();
        return res.status(409).json({ error: 'Capacity cannot be lower than the number of students assigned to this bus.' });
      }
      await connection.query(`
        UPDATE transport_routes
        SET name = ?, bus_number = ?, capacity = ?, fare = ?
        WHERE id = ? AND school_id = ?`, [name, busNumber, capacity, fare, routeId, schoolId]);
      await connection.commit();
      res.json({ message: 'Bus details updated.' });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23505') return res.status(409).json({ error: 'A bus with this plate number already exists.' });
      throw error;
    } finally {
      connection.release();
    }
  });

  router.patch('/routes/:routeId/driver', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
    const routeId = positiveInteger(req.params.routeId);
    const driverName = String(req.body?.driverName || '').trim();
    const driverPhone = String(req.body?.driverPhone || '').trim();
    if (!routeId || !driverName || driverName.length > 120 || !driverPhone || driverPhone.length > 30) {
      return res.status(400).json({ error: 'Enter the driver name and a valid phone number.' });
    }
    const [result] = await pool.query(`
      UPDATE transport_routes SET driver_name = ?, driver_phone = ?
      WHERE id = ? AND school_id = ?`, [driverName, driverPhone, routeId, schoolId]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Bus not found.' });
    res.json({ message: 'Driver information saved.' });
  });

  router.patch('/routes/:routeId/location', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
    const routeId = positiveInteger(req.params.routeId);
    const latitude = Number(req.body?.latitude);
    const longitude = Number(req.body?.longitude);
    if (!routeId || !Number.isFinite(latitude) || latitude < -90 || latitude > 90
      || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      return res.status(400).json({ error: 'Enter a valid latitude (-90 to 90) and longitude (-180 to 180).' });
    }
    const [result] = await pool.query(`
      UPDATE transport_routes SET current_latitude = ?, current_longitude = ?, location_updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND school_id = ? AND is_active = TRUE`,
    [latitude, longitude, routeId, schoolId]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Active bus not found.' });
    res.json({ message: 'GPS location updated.' });
  });

  router.post('/routes/:routeId/go', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
    const routeId = positiveInteger(req.params.routeId);
    if (!routeId) return res.status(400).json({ error: 'A valid bus is required.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [students] = await connection.query(`
        SELECT student_id FROM transport_daily_status
        WHERE school_id = ? AND route_id = ? AND service_date = CURRENT_DATE
          AND morning_status = 'on_bus' AND trip_status = 'waiting'
        FOR UPDATE`, [schoolId, routeId]);
      const [[route]] = await connection.query(`
        SELECT driver_name AS driverName, driver_phone AS driverPhone,
          (trip_started_at::date = CURRENT_DATE) AS tripStartedToday
        FROM transport_routes
        WHERE id = ? AND school_id = ? AND is_active = TRUE
        FOR UPDATE`, [routeId, schoolId]);
      if (!route) {
        await connection.rollback();
        return res.status(404).json({ error: 'Active bus not found.' });
      }
      if (!route.driverName || !route.driverPhone) {
        await connection.rollback();
        return res.status(409).json({ error: 'Add the driver name and phone number before starting the trip.' });
      }
      if (route.tripStartedToday) {
        await connection.rollback();
        return res.status(409).json({ error: 'This bus trip has already started today.' });
      }
      if (!students.length) {
        await connection.rollback();
        return res.status(409).json({ error: 'There are no students assigned to this bus for today.' });
      }
      await connection.query(`
        UPDATE transport_routes SET trip_started_at = CURRENT_TIMESTAMP
        WHERE id = ? AND school_id = ?`, [routeId, schoolId]);
      const [updated] = await connection.query(`
        UPDATE transport_daily_status SET trip_status = 'on_road', updated_by = ?, updated_at = CURRENT_TIMESTAMP
        WHERE school_id = ? AND route_id = ? AND service_date = CURRENT_DATE
          AND morning_status = 'on_bus' AND trip_status = 'waiting'`,
      [req.user.sub, schoolId, routeId]);
      await connection.commit();
      res.json({ message: 'Trip started. On-board students are now marked on road.', studentsOnRoad: updated.affectedRows });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.patch('/students/:studentId/morning', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
    const studentId = positiveInteger(req.params.studentId);
    const status = req.body?.morningStatus;
    const routeId = req.body?.routeId ? positiveInteger(req.body.routeId) : null;
    if (!studentId || !VALID_MORNING_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Choose whether the student is using school transport today.' });
    }
    if (status === 'on_bus' && routeId && !await validateRoute(schoolId, routeId)) {
      return res.status(404).json({ error: 'Active bus not found in this school.' });
    }
    if (!await validateStudent(schoolId, studentId)) return res.status(404).json({ error: 'Active student not found.' });
    const result = await recordMorningStatus({
      schoolId, studentId, status, routeId, updatedBy: req.user.sub,
    });
    if (result.error) return res.status(409).json({ error: result.error });
    res.json({ message: status === 'on_bus' ? 'Student marked as using transport today.' : 'Student marked as not using transport today.' });
  });

  router.post('/parent/morning', authorize('parent'), async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
    const studentId = positiveInteger(req.body?.studentId);
    const status = req.body?.morningStatus;
    const routeId = req.body?.routeId ? positiveInteger(req.body.routeId) : null;
    if (!studentId || !VALID_MORNING_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Choose whether your child will use school transport today.' });
    }
    const [linked] = await pool.query(`
      SELECT s.id FROM students s
      JOIN parent_students ps ON ps.student_id = s.id AND ps.school_id = s.school_id
      WHERE s.id = ? AND s.school_id = ? AND ps.parent_id = ? AND s.status = 'active'
      LIMIT 1`, [studentId, schoolId, req.user.sub]);
    if (!linked.length) return res.status(404).json({ error: 'This student is not linked to your parent account.' });
    if (status === 'on_bus' && (!routeId || !await validateRoute(schoolId, routeId))) {
      return res.status(400).json({ error: 'Select an active school bus before confirming transport.' });
    }
    const result = await recordMorningStatus({
      schoolId, studentId, status, routeId, updatedBy: req.user.sub,
    });
    if (result.error) return res.status(409).json({ error: result.error });
    res.json({ message: status === 'on_bus' ? 'Your child is marked as using the bus today.' : 'Your child is marked as not using the bus today.' });
  });

  router.post('/assign', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
    const studentId = positiveInteger(req.body?.studentId);
    const routeId = positiveInteger(req.body?.routeId);
    const pickupPoint = String(req.body?.pickupPoint || 'School pickup').trim();
    if (!studentId || !routeId || pickupPoint.length > 160 || !await validateStudent(schoolId, studentId)) {
      return res.status(400).json({ error: 'Select a valid student and bus.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[today]] = await connection.query(`
        SELECT morning_status, trip_status FROM transport_daily_status
        WHERE school_id = ? AND student_id = ? AND service_date = CURRENT_DATE
        FOR UPDATE`, [schoolId, studentId]);
      if (today?.morning_status !== 'on_bus') {
        await connection.rollback();
        return res.status(409).json({ error: 'Only a student marked as using transport today can be assigned to a bus.' });
      }
      if (today.trip_status !== 'waiting') {
        await connection.rollback();
        return res.status(409).json({ error: 'Bus assignments are locked after the trip starts.' });
      }
      const [[route]] = await connection.query(`
        SELECT capacity FROM transport_routes
        WHERE id = ? AND school_id = ? AND is_active = TRUE FOR UPDATE`,
      [routeId, schoolId]);
      if (!route) {
        await connection.rollback();
        return res.status(404).json({ error: 'Active bus not found in this school.' });
      }
      const [[usage]] = await connection.query(`
        SELECT COUNT(*) AS total FROM transport_daily_status
        WHERE school_id = ? AND route_id = ? AND service_date = CURRENT_DATE
          AND morning_status = 'on_bus' AND student_id <> ?`, [schoolId, routeId, studentId]);
      if (Number(usage.total) >= Number(route.capacity)) {
        await connection.rollback();
        return res.status(409).json({ error: 'This bus has reached its passenger capacity.' });
      }
      await connection.query(`
        INSERT INTO student_transport (school_id, student_id, route_id, pickup_point)
        VALUES (?, ?, ?, ?)
        ON CONFLICT (student_id) DO UPDATE SET
          school_id = EXCLUDED.school_id, route_id = EXCLUDED.route_id, pickup_point = EXCLUDED.pickup_point
        RETURNING student_id`,
      [schoolId, studentId, routeId, pickupPoint]);
      await connection.query(`
        UPDATE transport_daily_status SET route_id = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
        WHERE school_id = ? AND student_id = ? AND service_date = CURRENT_DATE`,
      [routeId, req.user.sub, schoolId, studentId]);
      await connection.commit();
      res.status(201).json({ message: 'Student assigned to the bus.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/auto-assign', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [students] = await connection.query(`
        SELECT ds.student_id AS studentId, COALESCE(ds.route_id, st.route_id) AS preferredRouteId
        FROM transport_daily_status ds
        LEFT JOIN student_transport st
          ON st.school_id = ds.school_id AND st.student_id = ds.student_id
        WHERE ds.school_id = ? AND ds.service_date = CURRENT_DATE
          AND ds.morning_status = 'on_bus' AND ds.trip_status = 'waiting'
        ORDER BY ds.student_id FOR UPDATE OF ds`, [schoolId]);
      const [routes] = await connection.query(`
        SELECT id, capacity FROM transport_routes
        WHERE school_id = ? AND is_active = TRUE ORDER BY name, bus_number FOR UPDATE`,
      [schoolId]);
      const occupancy = new Map(routes.map((route) => [Number(route.id), 0]));
      const capacity = new Map(routes.map((route) => [Number(route.id), Number(route.capacity)]));
      const routeIds = new Set(routes.map((route) => Number(route.id)));
      const assigned = [];
      const unassigned = [];
      for (const student of students) {
        const preferred = Number(student.preferredRouteId);
        let selectedRouteId = routeIds.has(preferred) && occupancy.get(preferred) < capacity.get(preferred)
          ? preferred
          : null;
        if (!selectedRouteId) {
          selectedRouteId = routes.map((route) => Number(route.id))
            .find((id) => occupancy.get(id) < capacity.get(id)) || null;
        }
        if (!selectedRouteId) {
          unassigned.push(Number(student.studentId));
          continue;
        }
        occupancy.set(selectedRouteId, occupancy.get(selectedRouteId) + 1);
        assigned.push({ studentId: Number(student.studentId), routeId: selectedRouteId });
      }
      for (const student of assigned) {
        await connection.query(`
          INSERT INTO student_transport (school_id, student_id, route_id, pickup_point)
          VALUES (?, ?, ?, 'School pickup')
          ON CONFLICT (student_id) DO UPDATE SET
            school_id = EXCLUDED.school_id, route_id = EXCLUDED.route_id
          RETURNING student_id`,
        [schoolId, student.studentId, student.routeId]);
        await connection.query(`
          UPDATE transport_daily_status SET route_id = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
          WHERE school_id = ? AND student_id = ? AND service_date = CURRENT_DATE`,
        [student.routeId, req.user.sub, schoolId, student.studentId]);
      }
      await connection.commit();
      res.json({
        message: unassigned.length
          ? 'Students were assigned where seats were available. Add capacity for the remaining students.'
          : 'All students using transport today were assigned to buses.',
        assignedCount: assigned.length,
        unassignedStudentIds: unassigned,
      });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.delete('/students/:studentId/assignment', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
    const studentId = positiveInteger(req.params.studentId);
    if (!studentId) return res.status(400).json({ error: 'A valid student is required.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[today]] = await connection.query(`
        SELECT trip_status FROM transport_daily_status
        WHERE school_id = ? AND student_id = ? AND service_date = CURRENT_DATE
        FOR UPDATE`, [schoolId, studentId]);
      if (today?.trip_status === 'on_road') {
        await connection.rollback();
        return res.status(409).json({ error: 'A student cannot be removed after the bus has started its trip.' });
      }
      const [result] = await connection.query(
        'DELETE FROM student_transport WHERE school_id = ? AND student_id = ?',
        [schoolId, studentId],
      );
      if (!result.affectedRows) {
        await connection.rollback();
        return res.status(404).json({ error: 'Student bus assignment not found.' });
      }
      await connection.query(`
        UPDATE transport_daily_status
        SET route_id = NULL, morning_status = 'not_using', updated_by = ?, updated_at = CURRENT_TIMESTAMP
        WHERE school_id = ? AND student_id = ? AND service_date = CURRENT_DATE`,
      [req.user.sub, schoolId, studentId]);
      await connection.commit();
      res.json({ message: 'Student removed from the bus assignment.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/students/:studentId/arrival', authorize('parent'), async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
    const studentId = positiveInteger(req.params.studentId);
    if (!studentId) return res.status(400).json({ error: 'A valid student is required.' });
    const [result] = await pool.query(`
      UPDATE transport_daily_status SET trip_status = 'gethome', updated_by = ?, updated_at = CURRENT_TIMESTAMP
      WHERE school_id = ? AND student_id = ? AND service_date = CURRENT_DATE AND trip_status = 'on_road'
        AND EXISTS (SELECT 1 FROM parent_students ps
          WHERE ps.parent_id = ? AND ps.student_id = transport_daily_status.student_id
            AND ps.school_id = transport_daily_status.school_id)`,
    [req.user.sub, schoolId, studentId, req.user.sub]);
    if (!result.affectedRows) return res.status(409).json({ error: 'This child is not on the road today, or the arrival was already confirmed.' });
    res.json({ message: 'Thank you. Your child is marked as safely home.' });
  });

  router.post('/ask', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
    const [onRoad] = await pool.query(`
      SELECT ds.student_id AS studentId, s.full_name AS studentName, r.bus_number AS busNumber,
        p.id AS parentId, p.full_name AS parentName, p.email AS parentEmail, p.phone AS parentPhone
      FROM transport_daily_status ds
      JOIN students s ON s.id = ds.student_id AND s.school_id = ds.school_id
      JOIN transport_routes r ON r.id = ds.route_id AND r.school_id = ds.school_id
      JOIN parent_students ps ON ps.student_id = s.id AND ps.school_id = s.school_id
      JOIN users p ON p.id = ps.parent_id
      WHERE ds.school_id = ? AND ds.service_date = CURRENT_DATE AND ds.trip_status = 'on_road'
      ORDER BY p.id, s.full_name`, [schoolId]);
    if (!onRoad.length) {
      const counts = await getCounts(schoolId);
      if (!counts.onBus || counts.gethome < counts.onBus) {
        return res.status(409).json({ error: 'Wait until every student marked as using transport has arrived home before sending the all-home reminder.' });
      }
    }
    const awaitingArrival = onRoad.length > 0;
    const [parents] = awaitingArrival ? [onRoad] : await pool.query(`
      SELECT p.id AS parentId, p.full_name AS parentName,
        STRING_AGG(DISTINCT s.full_name, ', ' ORDER BY s.full_name) AS studentName,
        p.email AS parentEmail, p.phone AS parentPhone
      FROM transport_daily_status ds
      JOIN students s ON s.id = ds.student_id AND s.school_id = ds.school_id
      JOIN parent_students ps ON ps.student_id = s.id AND ps.school_id = s.school_id
      JOIN users p ON p.id = ps.parent_id
      WHERE ds.school_id = ? AND ds.service_date = CURRENT_DATE AND ds.trip_status = 'gethome'
      GROUP BY p.id, p.full_name, p.email, p.phone
      ORDER BY p.id`, [schoolId]);
    if (!parents.length) return res.status(409).json({ error: 'No transport parents are available to notify today.' });
    if (awaitingArrival && !jwtSecret) return res.status(503).json({ error: 'Secure arrival links are not available because authentication is not configured.' });
    let serviceDateRow = null;
    if (awaitingArrival) {
      const [[dateRow]] = await pool.query('SELECT CURRENT_DATE::text AS serviceDate');
      serviceDateRow = dateRow;
    }

    const failures = [];
    let emailSent = 0;
    let whatsappSent = 0;
    let inAppSent = 0;
    const dispatches = parents.map(async (parent, index) => {
      const link = awaitingArrival
        ? `${apiPath}/transport/arrival/${encodeURIComponent(jwt.sign({
          schoolId,
          studentId: Number(parent.studentId),
          parentId: Number(parent.parentId),
          serviceDate: serviceDateRow.serviceDate,
        }, jwtSecret, { expiresIn: '48h', audience: 'fkams-transport-arrival' }))}`
        : '';
      const title = awaitingArrival ? 'Please confirm your child’s arrival' : 'School transport reminder';
      const message = awaitingArrival
        ? `${parent.studentName} is on bus ${parent.busNumber}. When your child arrives, confirm here: ${link}`
        : `We invite you to have your child ready for the school bus on time so the transport schedule is not delayed.`;
      await pool.query(
        'INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, \'in_app\', ?, ?, CURRENT_TIMESTAMP)',
        [parent.parentId, title, message],
      );
      inAppSent += 1;
      if (parent.parentEmail) {
        try {
          const result = await sendPermissionEmail({
            to: parent.parentEmail,
            subject: title,
            text: message,
            html: `<div style="font-family:Arial,sans-serif;max-width:600px;padding:24px;border-radius:16px;background:#f2f8fa"><h2>${escapeHtml(title)}</h2><p>Hello ${escapeHtml(parent.parentName)},</p><p>${escapeHtml(message)}</p>${awaitingArrival ? `<p><a href="${escapeHtml(link)}">Open arrival confirmation</a></p>` : ''}</div>`,
          });
          if (result) emailSent += 1;
          else failures.push({ parentId: parent.parentId, channel: 'email', reason: 'Email delivery is not configured.' });
        } catch (error) {
          console.error(`[FKAMS transport email] ${error.message}`);
          failures.push({ parentId: parent.parentId, channel: 'email', reason: 'Email delivery failed.' });
        }
      }
      if (parent.parentPhone) {
        try {
          const result = await sendWhatsAppNotification({
            to: parent.parentPhone,
            name: parent.parentName,
            message,
            delayMs: index * whatsappDelayMs,
          });
          if (result?.sent) whatsappSent += 1;
          else failures.push({ parentId: parent.parentId, channel: 'whatsapp', reason: 'WhatsApp is unavailable or the phone number could not be reached.' });
        } catch (error) {
          console.error(`[FKAMS transport WhatsApp] ${error.message}`);
          failures.push({ parentId: parent.parentId, channel: 'whatsapp', reason: 'WhatsApp delivery failed.' });
        }
      }
    });
    const outcomes = await Promise.allSettled(dispatches);
    outcomes.forEach((outcome) => {
      if (outcome.status === 'rejected') {
        console.error(`[FKAMS transport notification] ${outcome.reason?.message || outcome.reason}`);
        failures.push({ channel: 'in_app', reason: 'An in-app transport notification could not be recorded.' });
      }
    });
    res.json({
      message: onRoad.length
        ? 'Arrival confirmation requests were sent to parents of students who are on the road.'
        : 'The on-time transport reminder was sent to parents of students already home.',
      parentNotifications: inAppSent,
      emailSent,
      whatsappSent,
      failures,
    });
  });

  router.post('/deactivate', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = requireSchool(req, res);
    if (!schoolId) return;
    const routeId = positiveInteger(req.body?.routeId);
    if (!routeId) return res.status(400).json({ error: 'A valid bus is required.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [students] = await connection.query(`
        SELECT student_id, trip_status FROM transport_daily_status
        WHERE school_id = ? AND route_id = ? AND service_date = CURRENT_DATE
        FOR UPDATE`, [schoolId, routeId]);
      if (students.some((student) => student.trip_status === 'on_road')) {
        await connection.rollback();
        return res.status(409).json({ error: 'A bus cannot be removed from service while students are on the road.' });
      }
      const [result] = await connection.query(
        'UPDATE transport_routes SET is_active = FALSE WHERE id = ? AND school_id = ?',
        [routeId, schoolId],
      );
      if (!result.affectedRows) {
        await connection.rollback();
        return res.status(404).json({ error: 'Bus not found.' });
      }
      await connection.commit();
      res.json({ message: 'Bus removed from active service.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  return router;
}

module.exports = { createTransportRouter };
