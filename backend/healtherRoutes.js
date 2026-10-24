const express = require('express');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const multer = require('multer');

const INCIDENT_SEVERITIES = new Set(['low', 'moderate', 'high', 'emergency']);
const INCIDENT_STATUSES = new Set(['open', 'monitoring', 'resolved', 'reopened']);
const FOLLOWUP_STATUSES = new Set(['pending', 'completed', 'cancelled']);
const REFERRAL_STATUSES = new Set(['draft', 'pending', 'referred', 'follow_up_required', 'completed', 'cancelled']);
const VISIT_STATUSES = new Set(['in_progress', 'completed', 'follow_up_required']);
const MEDICATION_STATUSES = new Set(['given', 'missed', 'declined', 'held']);
const MEDICATION_DOSAGE_UNITS = new Set(['mg', 'mcg', 'g', 'mL', 'L', 'tablet', 'capsule', 'drop', 'puff', 'unit', 'other']);
const ATTACHMENT_TYPES = new Map([
  ['application/pdf', '.pdf'],
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
]);

function positiveInteger(value) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function optionalPositiveInteger(value, label) {
  if (value === undefined || value === null || value === '') return { value: null };
  const parsed = positiveInteger(value);
  return parsed ? { value: parsed } : { error: `${label} must be a positive integer.` };
}

function optionalText(value, maxLength, label) {
  if (value === undefined || value === null || value === '') return { value: null };
  if (typeof value !== 'string' || value.trim().length > maxLength) {
    return { error: `${label} must be at most ${maxLength} characters.` };
  }
  return { value: value.trim() || null };
}

function requiredText(value, maxLength, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maxLength) {
    return { error: `${label} is required and must be at most ${maxLength} characters.` };
  }
  return { value: value.trim() };
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validDateTime(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function booleanValue(value) {
  return value === true || value === 'true' || value === 1 || value === '1';
}

function respondValidation(res, ...results) {
  const error = results.find((item) => item.error)?.error;
  if (error) {
    res.status(400).json({ error });
    return false;
  }
  return true;
}

function createStudentsHealthRouter({
  pool,
  requireAuth,
  uploadDirectory,
  getEffectiveSchoolId,
  sendHealthEmail,
  sendWhatsAppNotification,
  emailConfigured,
  whatsappConfigured,
}) {
  const router = express.Router();
  const privateDirectory = path.join(path.dirname(uploadDirectory), 'private-students-health');
  fs.mkdirSync(privateDirectory, { recursive: true });
  const upload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, callback) => callback(null, privateDirectory),
      filename: (_req, file, callback) => callback(null, `${crypto.randomUUID()}${ATTACHMENT_TYPES.get(file.mimetype) || ''}`),
    }),
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, callback) => {
      const allowed = ATTACHMENT_TYPES.has(file.mimetype);
      callback(allowed ? null : Object.assign(new Error('Only PDF, JPG and PNG files up to 5 MB are accepted.'), { statusCode: 400 }), allowed);
    },
  });

  router.use(requireAuth, (req, res, next) => {
    if (req.user.role !== 'doctor') return res.status(403).json({ error: 'Only authorized school health personnel can access student health records.' });
    const schoolId = getEffectiveSchoolId(req.user);
    if (!schoolId) return res.status(403).json({ error: 'This health account is not assigned to a school.' });
    req.healthSchoolId = schoolId;
    next();
  });

  async function studentInSchool(studentId, schoolId) {
    const [rows] = await pool.query(
      'SELECT id FROM students WHERE id = ? AND school_id = ? LIMIT 1',
      [studentId, schoolId],
    );
    return rows[0] || null;
  }

  async function linkedRecordInSchool(table, recordId, studentId, schoolId) {
    const allowedTables = new Set(['health_incidents', 'medical_visits']);
    if (!allowedTables.has(table)) throw new Error('Unsupported health record table.');
    const [rows] = await pool.query(
      `SELECT id FROM ${table} WHERE id = ? AND student_id = ? AND school_id = ? LIMIT 1`,
      [recordId, studentId, schoolId],
    );
    return Boolean(rows[0]);
  }

  async function audit(req, action, entityType, entityId = null, studentId = null) {
    await pool.query(
      'INSERT INTO health_audit_logs (school_id, actor_id, student_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?, ?, ?)',
      [req.healthSchoolId, req.user.sub, studentId, action, entityType, entityId],
    );
  }

  async function getNearExpiryDays(schoolId) {
    const [rows] = await pool.query('SELECT settings FROM health_settings WHERE school_id = ? LIMIT 1', [schoolId]);
    const days = Number(rows[0]?.settings?.nearExpiryDays || 30);
    return Number.isInteger(days) && days >= 1 && days <= 180 ? days : 30;
  }

  function handleUploadError(error, _req, res, next) {
    if (error instanceof multer.MulterError) return res.status(400).json({ error: error.message });
    if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
    return next(error);
  }

  router.get('/dashboard', async (req, res) => {
    const schoolId = req.healthSchoolId;
    const nearExpiryDays = await getNearExpiryDays(schoolId);
    const [students] = await pool.query('SELECT COUNT(*) AS total FROM student_health_profiles WHERE school_id = ?', [schoolId]);
    const [incidentsToday] = await pool.query('SELECT COUNT(*) AS total FROM health_incidents WHERE school_id = ? AND incident_at::date = CURRENT_DATE', [schoolId]);
    const [followups] = await pool.query("SELECT COUNT(*) AS total FROM health_followups WHERE school_id = ? AND status = 'pending'", [schoolId]);
    const [visits] = await pool.query("SELECT COUNT(*) AS total FROM medical_visits WHERE school_id = ? AND visit_at >= date_trunc('month', CURRENT_DATE)", [schoolId]);
    const [referrals] = await pool.query("SELECT COUNT(*) AS total FROM medical_referrals WHERE school_id = ? AND status IN ('pending','referred','follow_up_required')", [schoolId]);
    const [notifications] = await pool.query('SELECT COUNT(*) AS total FROM health_notifications h JOIN notifications n ON n.id = h.notification_id WHERE h.school_id = ? AND n.read_at IS NULL', [schoolId]);
    const [inventory] = await pool.query("SELECT COUNT(*) AS total FROM medicine_inventory WHERE school_id = ? AND quantity > 0 AND expires_on >= CURRENT_DATE", [schoolId]);
    const [nearExpiry] = await pool.query("SELECT COUNT(*) AS total FROM medicine_inventory WHERE school_id = ? AND expires_on BETWEEN CURRENT_DATE AND CURRENT_DATE + (? * INTERVAL '1 day')", [schoolId, nearExpiryDays]);
    const [recentIncidents] = await pool.query(
      `SELECT i.id, i.student_id AS "studentId", s.full_name AS "studentName", s.class_name AS "className",
        i.incident_at AS "incidentAt", i.category, i.severity, i.status
       FROM health_incidents i JOIN students s ON s.id = i.student_id
       WHERE i.school_id = ? ORDER BY i.incident_at DESC LIMIT 8`,
      [schoolId],
    );
    const [recentVisits] = await pool.query(
      `SELECT v.id, v.student_id AS "studentId", s.full_name AS "studentName", v.visit_at AS "visitAt", v.reason, v.status
       FROM medical_visits v JOIN students s ON s.id = v.student_id
       WHERE v.school_id = ? ORDER BY v.visit_at DESC LIMIT 8`,
      [schoolId],
    );
    const [dailyTrend] = await pool.query(
      `SELECT incident_at::date AS date, COUNT(*) AS total
       FROM health_incidents WHERE school_id = ? AND incident_at >= CURRENT_DATE - INTERVAL '13 days'
       GROUP BY incident_at::date ORDER BY date`,
      [schoolId],
    );
    const [upcomingFollowups] = await pool.query(
      `SELECT f.id, f.student_id AS "studentId", s.full_name AS "studentName",
        f.follow_up_date AS "followUpDate", f.reason
       FROM health_followups f JOIN students s ON s.id = f.student_id AND s.school_id = f.school_id
       WHERE f.school_id = ? AND f.status = 'pending' AND f.follow_up_date >= CURRENT_DATE
       ORDER BY f.follow_up_date LIMIT 8`,
      [schoolId],
    );
    const [pendingReferrals] = await pool.query(
      `SELECT r.id, r.student_id AS "studentId", s.full_name AS "studentName",
        r.referral_date AS "referralDate", r.referred_facility AS "referredFacility",
        r.urgency, r.status
       FROM medical_referrals r JOIN students s ON s.id = r.student_id AND s.school_id = r.school_id
       WHERE r.school_id = ? AND r.status IN ('pending','referred','follow_up_required')
       ORDER BY r.referral_date DESC LIMIT 8`,
      [schoolId],
    );
    const [recentNotifications] = await pool.query(
      `SELECT h.id, s.full_name AS "studentName", h.delivery_status AS "deliveryStatus",
        h.created_at AS "createdAt"
       FROM health_notifications h JOIN students s ON s.id = h.student_id AND s.school_id = h.school_id
       WHERE h.school_id = ? ORDER BY h.created_at DESC LIMIT 8`,
      [schoolId],
    );
    const [commonCategories] = await pool.query(
      `SELECT category, COUNT(*) AS total FROM health_incidents
       WHERE school_id = ? AND incident_at >= CURRENT_DATE - INTERVAL '30 days'
       GROUP BY category ORDER BY total DESC LIMIT 5`,
      [schoolId],
    );
    res.json({
      stats: {
        studentsWithRecords: Number(students[0]?.total || 0),
        incidentsToday: Number(incidentsToday[0]?.total || 0),
        pendingFollowups: Number(followups[0]?.total || 0),
        visitsThisMonth: Number(visits[0]?.total || 0),
        activeReferrals: Number(referrals[0]?.total || 0),
        pendingParentNotifications: Number(notifications[0]?.total || 0),
        availableMedicineItems: Number(inventory[0]?.total || 0),
        nearExpirationItems: Number(nearExpiry[0]?.total || 0),
      },
      recentIncidents,
      recentVisits,
      dailyTrend,
      upcomingFollowups,
      pendingReferrals,
      recentNotifications,
      commonCategories,
    });
  });

  router.get('/students', async (req, res) => {
    const search = String(req.query.search || '').trim().slice(0, 100);
    const className = String(req.query.className || '').trim().slice(0, 80);
    const page = Math.max(1, Math.min(10000, Number(req.query.page) || 1));
    const pageSize = Math.max(1, Math.min(100, Number(req.query.pageSize) || 25));
    const params = [req.healthSchoolId];
    let filters = 's.school_id = ?';
    if (search) {
      filters += ' AND (s.full_name ILIKE ? OR s.admission_number ILIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }
    if (className) {
      filters += ' AND s.class_name = ?';
      params.push(className);
    }
    const [rows] = await pool.query(
      `SELECT s.id, s.admission_number AS "admissionNumber", s.full_name AS "fullName",
        s.class_name AS "className", s.status, s.created_at AS "createdAt",
        (SELECT MAX(v.visit_at) FROM medical_visits v WHERE v.school_id = s.school_id AND v.student_id = s.id) AS "lastVisit",
        (SELECT COUNT(*) FROM health_followups f WHERE f.school_id = s.school_id AND f.student_id = s.id AND f.status = 'pending') AS "pendingFollowups",
        (SELECT COUNT(*) FROM student_health_profiles p WHERE p.school_id = s.school_id AND p.student_id = s.id) > 0 AS "hasHealthRecord"
       FROM students s WHERE ${filters}
       ORDER BY s.full_name LIMIT ? OFFSET ?`,
      [...params, pageSize, (page - 1) * pageSize],
    );
    const [counts] = await pool.query(`SELECT COUNT(*) AS total FROM students s WHERE ${filters}`, params);
    res.json({ students: rows, total: Number(counts[0]?.total || 0), page, pageSize });
  });

  router.get('/students/:studentId', async (req, res) => {
    const studentId = positiveInteger(req.params.studentId);
    if (!studentId) return res.status(400).json({ error: 'A valid student ID is required.' });
    const [rows] = await pool.query(
      `SELECT s.id, s.admission_number AS "admissionNumber", s.full_name AS "fullName", s.class_name AS "className",
        s.status, s.parent_phone AS "parentPhone", p.allergies, p.medical_conditions AS "medicalConditions",
        p.health_warnings AS "healthWarnings", p.emergency_contact_name AS "emergencyContactName",
        p.emergency_contact_phone AS "emergencyContactPhone", p.instructions, p.updated_at AS "updatedAt"
       FROM students s LEFT JOIN student_health_profiles p
         ON p.student_id = s.id AND p.school_id = s.school_id
       WHERE s.id = ? AND s.school_id = ? LIMIT 1`,
      [studentId, req.healthSchoolId],
    );
    if (!rows[0]) return res.status(404).json({ error: 'Student not found in this school.' });
    await audit(req, 'view', 'student_health_record', studentId, studentId);
    const [incidents] = await pool.query('SELECT id, incident_at AS "incidentAt", category, observations, severity, status FROM health_incidents WHERE school_id = ? AND student_id = ? ORDER BY incident_at DESC LIMIT 50', [req.healthSchoolId, studentId]);
    const [visits] = await pool.query('SELECT id, visit_at AS "visitAt", reason, observations, care_provided AS "careProvided", recommendations, status FROM medical_visits WHERE school_id = ? AND student_id = ? ORDER BY visit_at DESC LIMIT 50', [req.healthSchoolId, studentId]);
    const [medications] = await pool.query(
      `SELECT id, medication_name AS "medicationName", authorized_dosage AS "authorizedDosage",
        dosage_unit AS "dosageUnit", frequency, authorized_by AS "authorizedBy",
        administered_at AS "administeredAt", status, notes
       FROM medication_records WHERE school_id = ? AND student_id = ? ORDER BY created_at DESC LIMIT 50`,
      [req.healthSchoolId, studentId],
    );
    const [referrals] = await pool.query('SELECT id, referral_date AS "referralDate", reason, referred_facility AS "referredFacility", urgency, status, outcome_notes AS "outcomeNotes" FROM medical_referrals WHERE school_id = ? AND student_id = ? ORDER BY referral_date DESC LIMIT 50', [req.healthSchoolId, studentId]);
    const [attachments] = await pool.query('SELECT id, original_name AS "originalName", mime_type AS "mimeType", created_at AS "createdAt" FROM health_attachments WHERE school_id = ? AND student_id = ? ORDER BY created_at DESC', [req.healthSchoolId, studentId]);
    res.json({ student: rows[0], history: { incidents, visits, medications, referrals }, attachments });
  });

  router.get('/students/:studentId/parents', async (req, res) => {
    const studentId = positiveInteger(req.params.studentId);
    if (!studentId) return res.status(400).json({ error: 'A valid student ID is required.' });
    const [rows] = await pool.query(
      `SELECT u.id, u.full_name AS "fullName" FROM parent_students ps
       JOIN users u ON u.id = ps.parent_id JOIN students s ON s.id = ps.student_id
       WHERE ps.student_id = ? AND ps.school_id = ? AND s.school_id = ? AND u.role = 'parent' ORDER BY u.full_name`,
      [studentId, req.healthSchoolId, req.healthSchoolId],
    );
    res.json({ parents: rows });
  });

  router.put('/students/:studentId/profile', async (req, res) => {
    const studentId = positiveInteger(req.params.studentId);
    if (!studentId) return res.status(400).json({ error: 'A valid student ID is required.' });
    const profile = {
      allergies: optionalText(req.body?.allergies, 4000, 'Allergies'),
      medicalConditions: optionalText(req.body?.medicalConditions, 4000, 'Medical conditions'),
      healthWarnings: optionalText(req.body?.healthWarnings, 4000, 'Health warnings'),
      emergencyContactName: optionalText(req.body?.emergencyContactName, 120, 'Emergency contact name'),
      emergencyContactPhone: optionalText(req.body?.emergencyContactPhone, 30, 'Emergency contact phone'),
      instructions: optionalText(req.body?.instructions, 4000, 'Instructions'),
    };
    if (!respondValidation(res, ...Object.values(profile))) return;
    if (!(await studentInSchool(studentId, req.healthSchoolId))) return res.status(404).json({ error: 'Student not found in this school.' });
    await pool.query(
      `INSERT INTO student_health_profiles
        (school_id, student_id, allergies, medical_conditions, health_warnings, emergency_contact_name, emergency_contact_phone, instructions, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (school_id, student_id) DO UPDATE SET allergies = EXCLUDED.allergies,
        medical_conditions = EXCLUDED.medical_conditions, health_warnings = EXCLUDED.health_warnings,
        emergency_contact_name = EXCLUDED.emergency_contact_name, emergency_contact_phone = EXCLUDED.emergency_contact_phone,
        instructions = EXCLUDED.instructions, recorded_by = EXCLUDED.recorded_by, updated_at = CURRENT_TIMESTAMP`,
      [req.healthSchoolId, studentId, profile.allergies.value, profile.medicalConditions.value, profile.healthWarnings.value, profile.emergencyContactName.value, profile.emergencyContactPhone.value, profile.instructions.value, req.user.sub],
    );
    await audit(req, 'upsert', 'student_health_profile', studentId, studentId);
    res.json({ message: 'Student health record saved.' });
  });

  router.get('/incidents', async (req, res) => {
    const studentId = positiveInteger(req.query.studentId);
    const status = String(req.query.status || '').trim();
    const params = [req.healthSchoolId];
    let filters = 'i.school_id = ?';
    if (studentId) { filters += ' AND i.student_id = ?'; params.push(studentId); }
    if (status && INCIDENT_STATUSES.has(status)) { filters += ' AND i.status = ?'; params.push(status); }
    const [rows] = await pool.query(
      `SELECT i.id, i.student_id AS "studentId", s.full_name AS "studentName", s.class_name AS "className",
        i.incident_at AS "incidentAt", i.location, i.category, i.observations, i.action_taken AS "actionTaken",
        i.severity, i.status, i.parent_notification_required AS "parentNotificationRequired",
        i.referral_required AS "referralRequired", i.resolution_notes AS "resolutionNotes", i.recorded_by AS "recordedBy",
        i.created_at AS "createdAt",
        COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'medicationName', m.medication_name, 'quantity', m.quantity, 'dosageUnit', m.dosage_unit,
            'administeredAt', m.administered_at
          ) ORDER BY m.created_at)
          FROM medication_records m
          WHERE m.incident_id = i.id AND m.school_id = i.school_id AND m.status = 'given'
        ), '[]'::jsonb) AS medicines
       FROM health_incidents i JOIN students s ON s.id = i.student_id AND s.school_id = i.school_id
       WHERE ${filters} ORDER BY i.incident_at DESC LIMIT 200`,
      params,
    );
    res.json({ incidents: rows });
  });

  router.post('/incidents', async (req, res) => {
    const studentId = positiveInteger(req.body?.studentId);
    const category = requiredText(req.body?.category, 80, 'Category');
    const observations = requiredText(req.body?.observations, 4000, 'Symptoms or observations');
    const incidentAt = req.body?.incidentAt;
    const severity = req.body?.severity || 'low';
    const location = optionalText(req.body?.location, 180, 'Location');
    const actionTaken = optionalText(req.body?.actionTaken, 4000, 'Action taken');
    const hasMedicines = req.body?.medicineGiven === true || req.body?.medicineGiven === 'true' || req.body?.medicineGiven === 'on';
    const medicines = hasMedicines && Array.isArray(req.body?.medicines)
      ? req.body.medicines.map((item) => ({
        medicineItemId: optionalPositiveInteger(item?.medicineItemId, 'Medicine batch ID'),
        quantityUsed: item?.quantityUsed == null || item.quantityUsed === '' ? null : Number(item.quantityUsed),
      }))
      : [];
    const dosage = hasMedicines ? requiredText(req.body?.authorizedDosage, 120, 'Authorized dosage') : null;
    const dosageUnit = hasMedicines ? requiredText(req.body?.dosageUnit, 40, 'Dosage unit') : null;
    const frequency = hasMedicines ? requiredText(req.body?.frequency, 120, 'Frequency') : null;
    const authorization = hasMedicines ? requiredText(req.body?.authorizationReference, 180, 'Authorization reference') : null;
    const authorizedBy = hasMedicines ? positiveInteger(req.body?.authorizedBy) : null;
    if (!studentId || !validDateTime(incidentAt) || !INCIDENT_SEVERITIES.has(severity) || !respondValidation(res, category, observations, location, actionTaken)) {
      if (!res.headersSent) res.status(400).json({ error: 'Student, valid incident date/time, category, observations and valid severity are required.' });
      return;
    }
    if (hasMedicines && (!Array.isArray(req.body?.medicines) || !medicines.length || medicines.length > 20
      || !authorizedBy || !respondValidation(res, dosage, dosageUnit, frequency, authorization)
      || !MEDICATION_DOSAGE_UNITS.has(dosageUnit.value))) {
      return res.headersSent ? undefined : res.status(400).json({ error: 'When recording medicine given, select medicines and quantities, dosage and unit, frequency, an authorizing healthcare professional, and an authorization reference.' });
    }
    if (hasMedicines && (medicines.some(({ medicineItemId, quantityUsed }) => !medicineItemId.value
      || !Number.isFinite(quantityUsed) || quantityUsed <= 0)
      || new Set(medicines.map(({ medicineItemId }) => medicineItemId.value)).size !== medicines.length)) {
      return res.status(400).json({ error: 'Select a unique valid inventory batch and positive quantity for every medicine given.' });
    }
    if (!(await studentInSchool(studentId, req.healthSchoolId))) return res.status(404).json({ error: 'Student not found in this school.' });
    if (hasMedicines) {
      const [professionals] = await pool.query(
        "SELECT id FROM users WHERE id = ? AND school_id = ? AND role = 'doctor' AND is_active = TRUE LIMIT 1",
        [authorizedBy, req.healthSchoolId],
      );
      if (!professionals[0]) return res.status(400).json({ error: 'Select an active authorized healthcare professional from this school.' });
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const lockedBatches = new Map();
        for (const { medicineItemId } of [...medicines].sort((left, right) => left.medicineItemId.value - right.medicineItemId.value)) {
          const [inventoryRows] = await connection.query(
            `SELECT id, name, quantity FROM medicine_inventory
             WHERE id = ? AND school_id = ? AND expires_on >= CURRENT_DATE FOR UPDATE`,
            [medicineItemId.value, req.healthSchoolId],
          );
          if (!inventoryRows[0]) {
            await connection.rollback();
            return res.status(409).json({ error: 'A selected medicine batch is missing or expired.' });
          }
          lockedBatches.set(medicineItemId.value, inventoryRows[0]);
        }
        for (const { medicineItemId, quantityUsed } of medicines) {
          const medicine = lockedBatches.get(medicineItemId.value);
          if (Number(medicine.quantity) < quantityUsed) {
            await connection.rollback();
            return res.status(409).json({ error: `Insufficient stock for ${medicine.name}. No incident or stock change was saved.` });
          }
        }
        const [incidentResult] = await connection.query(
          `INSERT INTO health_incidents
           (school_id, student_id, incident_at, location, category, observations, action_taken, severity,
            parent_notification_required, referral_required, recorded_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [req.healthSchoolId, studentId, incidentAt, location.value, category.value, observations.value, actionTaken.value, severity, booleanValue(req.body.parentNotificationRequired), booleanValue(req.body.referralRequired), req.user.sub],
        );
        for (const { medicineItemId, quantityUsed } of medicines) {
          const medicine = lockedBatches.get(medicineItemId.value);
          const [medicationResult] = await connection.query(
            `INSERT INTO medication_records
             (school_id, student_id, medicine_item_id, incident_id, medication_name, authorized_dosage, dosage_unit,
              frequency, authorized_by, administered_at, quantity, authorization_reference, administered_by,
              status, recorded_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'given', ?)`,
            [req.healthSchoolId, studentId, medicine.id, incidentResult.insertId, medicine.name, dosage.value, dosageUnit.value, frequency.value, authorizedBy, incidentAt, quantityUsed, authorization.value, req.user.sub, req.user.sub],
          );
          await connection.query(
            'UPDATE medicine_inventory SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND school_id = ?',
            [quantityUsed, medicine.id, req.healthSchoolId],
          );
          await connection.query(
            "INSERT INTO medicine_stock_movements (school_id, medicine_item_id, movement_type, quantity, note, medication_record_id, moved_by) VALUES (?, ?, 'administered', ?, ?, ?, ?)",
            [req.healthSchoolId, medicine.id, quantityUsed, 'Authorized medication administration during health incident', medicationResult.insertId, req.user.sub],
          );
        }
        await connection.commit();
        await audit(req, 'create', 'health_incident', incidentResult.insertId, studentId);
        res.status(201).json({ id: incidentResult.insertId, message: `Health incident recorded with ${medicines.length} medication record(s).` });
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
      return;
    }
    const [result] = await pool.query(
      `INSERT INTO health_incidents
        (school_id, student_id, incident_at, location, category, observations, action_taken, severity,
         parent_notification_required, referral_required, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.healthSchoolId, studentId, incidentAt, location.value, category.value, observations.value, actionTaken.value, severity, booleanValue(req.body.parentNotificationRequired), booleanValue(req.body.referralRequired), req.user.sub],
    );
    await audit(req, 'create', 'health_incident', result.insertId, studentId);
    res.status(201).json({ id: result.insertId, message: 'Health incident recorded.' });
  });

  router.put('/incidents/:id', async (req, res) => {
    const id = positiveInteger(req.params.id);
    const status = String(req.body?.status || '').trim();
    const resolution = optionalText(req.body?.resolutionNotes, 4000, 'Resolution notes');
    if (!id || !INCIDENT_STATUSES.has(status) || !respondValidation(res, resolution)) return res.headersSent ? undefined : res.status(400).json({ error: 'A valid incident ID, status and resolution notes are required.' });
    if (status === 'resolved' && !resolution.value) return res.status(400).json({ error: 'Resolution notes are required before closing an incident.' });
    const [, updatedRows] = await pool.query(
      'UPDATE health_incidents SET status = ?, resolution_notes = COALESCE(?, resolution_notes), updated_at = CURRENT_TIMESTAMP WHERE id = ? AND school_id = ? RETURNING student_id AS "studentId"',
      [status, resolution.value, id, req.healthSchoolId],
    );
    if (!updatedRows?.length) return res.status(404).json({ error: 'Health incident not found.' });
    await audit(req, 'update', 'health_incident', id, Number(updatedRows[0].studentId));
    res.json({ message: 'Health incident updated.' });
  });

  router.get('/visits', async (req, res) => {
    const [rows] = await pool.query(
      `SELECT v.id, v.student_id AS "studentId", s.full_name AS "studentName", s.class_name AS "className",
        v.visit_at AS "visitAt", v.reason, v.observations, v.vital_signs AS "vitalSigns",
        v.professional_assessment AS "professionalAssessment", v.care_provided AS "careProvided",
        v.recommendations, v.referred_facility AS "referredFacility", v.follow_up_date AS "followUpDate",
        v.status, v.recorded_by AS "recordedBy", v.created_at AS "createdAt"
       FROM medical_visits v JOIN students s ON s.id = v.student_id AND s.school_id = v.school_id
       WHERE v.school_id = ? ORDER BY v.visit_at DESC LIMIT 200`,
      [req.healthSchoolId],
    );
    res.json({ visits: rows });
  });

  router.post('/visits', async (req, res) => {
    const studentId = positiveInteger(req.body?.studentId);
    const reason = requiredText(req.body?.reason, 2000, 'Reason');
    const status = req.body?.status || 'completed';
    const followUpDate = req.body?.followUpDate || null;
    if (!studentId || !validDateTime(req.body?.visitAt) || !VISIT_STATUSES.has(status) || (followUpDate && !validDate(followUpDate)) || !respondValidation(res, reason)) {
      if (!res.headersSent) res.status(400).json({ error: 'Student, valid visit date/time and reason are required.' });
      return;
    }
    const textFields = ['observations', 'professionalAssessment', 'careProvided', 'recommendations', 'referredFacility'];
    const values = Object.fromEntries(textFields.map((field) => [field, optionalText(req.body?.[field], field === 'referredFacility' ? 180 : 4000, field)]));
    if (!respondValidation(res, ...Object.values(values))) return;
    if (!(await studentInSchool(studentId, req.healthSchoolId))) return res.status(404).json({ error: 'Student not found in this school.' });
    const vitalSigns = req.body?.vitalSigns && typeof req.body.vitalSigns === 'object' && !Array.isArray(req.body.vitalSigns) ? req.body.vitalSigns : {};
    if (JSON.stringify(vitalSigns).length > 2000) return res.status(400).json({ error: 'Recorded vital signs are too large.' });
    const [result] = await pool.query(
      `INSERT INTO medical_visits
       (school_id, student_id, visit_at, reason, observations, vital_signs, professional_assessment, care_provided,
        recommendations, referred_facility, follow_up_date, status, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?, ?, ?)`,
      [req.healthSchoolId, studentId, req.body.visitAt, reason.value, values.observations.value, JSON.stringify(vitalSigns), values.professionalAssessment.value, values.careProvided.value, values.recommendations.value, values.referredFacility.value, followUpDate, status, req.user.sub],
    );
    await audit(req, 'create', 'medical_visit', result.insertId, studentId);
    res.status(201).json({ id: result.insertId, message: 'Medical visit recorded.' });
  });

  router.get('/medications', async (req, res) => {
    const [rows] = await pool.query(
      `SELECT m.id, m.student_id AS "studentId", s.full_name AS "studentName", m.medicine_item_id AS "medicineItemId",
        m.medication_name AS "medicationName", m.authorized_dosage AS "authorizedDosage",
        m.dosage_unit AS "dosageUnit", m.frequency, m.authorized_by AS "authorizedBy",
        authorized.full_name AS "authorizedByName", m.route,
        m.scheduled_at AS "scheduledAt", m.administered_at AS "administeredAt", m.quantity,
        m.authorization_reference AS "authorizationReference", m.status, m.notes, m.created_at AS "createdAt"
       FROM medication_records m JOIN students s ON s.id = m.student_id AND s.school_id = m.school_id
       LEFT JOIN users authorized ON authorized.id = m.authorized_by
       WHERE m.school_id = ? ORDER BY m.created_at DESC LIMIT 200`,
      [req.healthSchoolId],
    );
    res.json({ medications: rows });
  });

  router.get('/healthcare-professionals', async (req, res) => {
    const [rows] = await pool.query(
      `SELECT id, full_name AS "fullName" FROM users
       WHERE school_id = ? AND role = 'doctor' AND is_active = TRUE
       ORDER BY full_name`,
      [req.healthSchoolId],
    );
    res.json({ professionals: rows });
  });

  router.post('/medications', async (req, res) => {
    const studentId = positiveInteger(req.body?.studentId);
    const dosage = requiredText(req.body?.authorizedDosage, 120, 'Authorized dosage');
    const dosageUnit = requiredText(req.body?.dosageUnit, 40, 'Dosage unit');
    const frequency = requiredText(req.body?.frequency, 120, 'Frequency');
    const authorization = requiredText(req.body?.authorizationReference, 180, 'Authorization reference');
    const authorizedBy = positiveInteger(req.body?.authorizedBy);
    const route = optionalText(req.body?.route, 60, 'Route');
    const notes = optionalText(req.body?.notes, 4000, 'Notes');
    const status = req.body?.status || 'given';
    const rawMedicines = Array.isArray(req.body?.medicines)
      ? req.body.medicines
      : req.body?.medicineItemId != null
        ? [{ medicineItemId: req.body.medicineItemId, quantityUsed: req.body.quantity }]
        : null;
    if (!studentId || !authorizedBy || !MEDICATION_STATUSES.has(status)
      || !respondValidation(res, dosage, dosageUnit, frequency, authorization, route, notes)
      || !Array.isArray(rawMedicines) || rawMedicines.length < 1 || rawMedicines.length > 20) {
      return res.headersSent ? undefined : res.status(400).json({ error: 'Student, one or more inventory medicines, authorized dosage and unit, frequency, authorizing professional, authorization reference and valid status are required.' });
    }
    if (!MEDICATION_DOSAGE_UNITS.has(dosageUnit.value)) {
      return res.status(400).json({ error: 'Choose a supported dosage unit.' });
    }
    const medicines = rawMedicines.map((item) => {
      const medicineItemId = optionalPositiveInteger(item?.medicineItemId, 'Medicine batch ID');
      const rawQuantity = item?.quantityUsed;
      const quantityUsed = rawQuantity == null || rawQuantity === '' ? null : Number(rawQuantity);
      return { medicineItemId, quantityUsed };
    });
    if (!respondValidation(res, ...medicines.map((item) => item.medicineItemId))
      || medicines.some(({ medicineItemId }) => !medicineItemId.value)) {
      if (!res.headersSent) res.status(400).json({ error: 'Select a valid inventory batch for every medicine.' });
      return;
    }
    if (medicines.some(({ quantityUsed }) => quantityUsed !== null && (!Number.isFinite(quantityUsed) || quantityUsed <= 0))) {
      return res.status(400).json({ error: 'Each quantity used must be a positive number.' });
    }
    if (status === 'given' && medicines.some(({ quantityUsed }) => quantityUsed === null)) {
      return res.status(400).json({ error: 'Enter the quantity used for every medicine given.' });
    }
    if (new Set(medicines.map(({ medicineItemId }) => medicineItemId.value)).size !== medicines.length) {
      return res.status(400).json({ error: 'Select each medicine inventory batch only once.' });
    }
    if (status === 'given' && !validDateTime(req.body?.administeredAt)) return res.status(400).json({ error: 'Actual administration time is required for a given dose.' });
    if ((req.body?.administeredAt && !validDateTime(req.body.administeredAt)) || (req.body?.scheduledAt && !validDateTime(req.body.scheduledAt))) return res.status(400).json({ error: 'Scheduled or administered time is invalid.' });
    if (!(await studentInSchool(studentId, req.healthSchoolId))) return res.status(404).json({ error: 'Student not found in this school.' });
    const [professionals] = await pool.query(
      "SELECT id FROM users WHERE id = ? AND school_id = ? AND role = 'doctor' AND is_active = TRUE LIMIT 1",
      [authorizedBy, req.healthSchoolId],
    );
    if (!professionals[0]) return res.status(400).json({ error: 'Select an active authorized healthcare professional from this school.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const lockedBatches = new Map();
      const orderedMedicineIds = [...medicines]
        .sort((left, right) => left.medicineItemId.value - right.medicineItemId.value);
      for (const { medicineItemId } of orderedMedicineIds) {
        const [inventoryRows] = await connection.query(
          `SELECT id, name, quantity, expires_on AS "expiresOn" FROM medicine_inventory
           WHERE id = ? AND school_id = ? ${status === 'given' ? 'AND expires_on >= CURRENT_DATE' : ''} FOR UPDATE`,
          [medicineItemId.value, req.healthSchoolId],
        );
        if (!inventoryRows[0]) {
          await connection.rollback();
          return res.status(409).json({ error: 'A selected medicine batch is missing or expired.' });
        }
        lockedBatches.set(medicineItemId.value, inventoryRows[0]);
      }
      for (const { medicineItemId, quantityUsed } of medicines) {
        const medicine = lockedBatches.get(medicineItemId.value);
        if (status === 'given' && Number(medicine.quantity) < quantityUsed) {
          await connection.rollback();
          return res.status(409).json({ error: `Insufficient stock for ${medicine.name}. No stock was changed.` });
        }
      }
      const medicationIds = [];
      for (const { medicineItemId, quantityUsed } of medicines) {
        const medicine = lockedBatches.get(medicineItemId.value);
        const quantity = status === 'given' ? quantityUsed : null;
        const [result] = await connection.query(
          `INSERT INTO medication_records
           (school_id, student_id, medicine_item_id, medication_name, authorized_dosage, dosage_unit,
            frequency, authorized_by, route, scheduled_at, administered_at, quantity, authorization_reference,
            administered_by, status, notes, recorded_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [req.healthSchoolId, studentId, medicine.id, medicine.name, dosage.value, dosageUnit.value, frequency.value, authorizedBy, route.value, req.body?.scheduledAt || null, req.body?.administeredAt || null, quantity, authorization.value, status === 'given' ? req.user.sub : null, status, notes.value, req.user.sub],
        );
        medicationIds.push(result.insertId);
        if (quantity !== null) {
          await connection.query(
            'UPDATE medicine_inventory SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND school_id = ?',
            [quantity, medicine.id, req.healthSchoolId],
          );
          await connection.query(
            "INSERT INTO medicine_stock_movements (school_id, medicine_item_id, movement_type, quantity, note, medication_record_id, moved_by) VALUES (?, ?, 'administered', ?, ?, ?, ?)",
            [req.healthSchoolId, medicine.id, quantity, 'Authorized medication administration', result.insertId, req.user.sub],
          );
        }
      }
      await connection.commit();
      for (const medicationId of medicationIds) {
        await audit(req, 'create', 'medication_record', medicationId, studentId);
      }
      res.status(201).json({
        ...(medicationIds.length === 1 ? { id: medicationIds[0] } : {}),
        ids: medicationIds,
        message: `${medicationIds.length} medication record(s) saved.`,
      });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.get('/followups', async (req, res) => {
    const [rows] = await pool.query(
      `SELECT f.id, f.student_id AS "studentId", s.full_name AS "studentName", f.incident_id AS "incidentId",
        f.visit_id AS "visitId", f.follow_up_date AS "followUpDate", f.reason, f.assigned_to AS "assignedTo",
        f.status, f.notes, f.outcome, f.created_at AS "createdAt"
       FROM health_followups f JOIN students s ON s.id = f.student_id AND s.school_id = f.school_id
       WHERE f.school_id = ? ORDER BY f.follow_up_date, f.created_at DESC LIMIT 200`,
      [req.healthSchoolId],
    );
    res.json({ followups: rows });
  });

  router.post('/followups', async (req, res) => {
    const studentId = positiveInteger(req.body?.studentId);
    const reason = requiredText(req.body?.reason, 2000, 'Follow-up reason');
    const notes = optionalText(req.body?.notes, 4000, 'Notes');
    const incidentId = optionalPositiveInteger(req.body?.incidentId, 'Incident ID');
    const visitId = optionalPositiveInteger(req.body?.visitId, 'Visit ID');
    if (!studentId || !validDate(req.body?.followUpDate) || !respondValidation(res, reason, notes, incidentId, visitId)) {
      if (!res.headersSent) res.status(400).json({ error: 'Student, follow-up date and reason are required.' });
      return;
    }
    if (!(await studentInSchool(studentId, req.healthSchoolId))) return res.status(404).json({ error: 'Student not found in this school.' });
    if ((incidentId.value && !(await linkedRecordInSchool('health_incidents', incidentId.value, studentId, req.healthSchoolId)))
      || (visitId.value && !(await linkedRecordInSchool('medical_visits', visitId.value, studentId, req.healthSchoolId)))) {
      return res.status(404).json({ error: 'Related health record not found for this student.' });
    }
    const [result] = await pool.query(
      `INSERT INTO health_followups
       (school_id, student_id, incident_id, visit_id, follow_up_date, reason, assigned_to, notes, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.healthSchoolId, studentId, incidentId.value, visitId.value, req.body.followUpDate, reason.value, req.user.sub, notes.value, req.user.sub],
    );
    await audit(req, 'create', 'health_followup', result.insertId, studentId);
    res.status(201).json({ id: result.insertId, message: 'Follow-up scheduled.' });
  });

  router.patch('/followups/:id', async (req, res) => {
    const id = positiveInteger(req.params.id);
    const status = String(req.body?.status || '');
    const outcome = optionalText(req.body?.outcome, 4000, 'Outcome');
    if (!id || !FOLLOWUP_STATUSES.has(status) || !respondValidation(res, outcome)) return res.headersSent ? undefined : res.status(400).json({ error: 'A valid follow-up ID, status and outcome are required.' });
    if (status === 'completed' && !outcome.value) return res.status(400).json({ error: 'A follow-up outcome is required before marking it completed.' });
    const [, updatedRows] = await pool.query('UPDATE health_followups SET status = ?, outcome = COALESCE(?, outcome), updated_at = CURRENT_TIMESTAMP WHERE id = ? AND school_id = ? RETURNING student_id AS "studentId"', [status, outcome.value, id, req.healthSchoolId]);
    if (!updatedRows?.length) return res.status(404).json({ error: 'Follow-up not found.' });
    await audit(req, 'update', 'health_followup', id, Number(updatedRows[0].studentId));
    res.json({ message: 'Follow-up updated.' });
  });

  router.get('/referrals', async (req, res) => {
    const [rows] = await pool.query(
      `SELECT r.id, r.student_id AS "studentId", s.full_name AS "studentName", r.incident_id AS "incidentId",
        r.visit_id AS "visitId", r.referral_date AS "referralDate", r.reason, r.referred_facility AS "referredFacility",
        r.healthcare_professional AS "healthcareProfessional", r.urgency, r.parent_notified AS "parentNotified",
        r.status, r.appointment_date AS "appointmentDate", r.follow_up_date AS "followUpDate", r.outcome_notes AS "outcomeNotes",
        r.created_at AS "createdAt"
       FROM medical_referrals r JOIN students s ON s.id = r.student_id AND s.school_id = r.school_id
       WHERE r.school_id = ? ORDER BY r.referral_date DESC LIMIT 200`,
      [req.healthSchoolId],
    );
    res.json({ referrals: rows });
  });

  router.post('/referrals', async (req, res) => {
    const studentId = positiveInteger(req.body?.studentId);
    const reason = requiredText(req.body?.reason, 2000, 'Referral reason');
    const urgency = req.body?.urgency || 'routine';
    const status = req.body?.status || 'pending';
    const outcome = optionalText(req.body?.outcomeNotes, 4000, 'Outcome notes');
    const referredFacility = optionalText(req.body?.referredFacility, 180, 'Facility');
    const healthcareProfessional = optionalText(req.body?.healthcareProfessional, 160, 'Healthcare professional');
    const incidentId = optionalPositiveInteger(req.body?.incidentId, 'Incident ID');
    const visitId = optionalPositiveInteger(req.body?.visitId, 'Visit ID');
    const appointmentDate = req.body?.appointmentDate || null;
    const followUpDate = req.body?.followUpDate || null;
    if (!studentId || !validDate(req.body?.referralDate) || !['routine', 'urgent', 'emergency'].includes(urgency) || !REFERRAL_STATUSES.has(status) || (appointmentDate && !validDate(appointmentDate)) || (followUpDate && !validDate(followUpDate)) || !respondValidation(res, reason, outcome, referredFacility, healthcareProfessional, incidentId, visitId)) {
      if (!res.headersSent) res.status(400).json({ error: 'Student, referral date, reason, valid urgency and status are required.' });
      return;
    }
    if (status === 'completed' && !outcome.value) return res.status(400).json({ error: 'An outcome is required before recording a referral as completed.' });
    if (!(await studentInSchool(studentId, req.healthSchoolId))) return res.status(404).json({ error: 'Student not found in this school.' });
    if ((incidentId.value && !(await linkedRecordInSchool('health_incidents', incidentId.value, studentId, req.healthSchoolId)))
      || (visitId.value && !(await linkedRecordInSchool('medical_visits', visitId.value, studentId, req.healthSchoolId)))) {
      return res.status(404).json({ error: 'Related health record not found for this student.' });
    }
    const [result] = await pool.query(
      `INSERT INTO medical_referrals
       (school_id, student_id, incident_id, visit_id, referral_date, reason, referred_facility,
        healthcare_professional, urgency, parent_notified, status, appointment_date, follow_up_date,
        outcome_notes, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.healthSchoolId, studentId, incidentId.value, visitId.value, req.body.referralDate, reason.value, referredFacility.value, healthcareProfessional.value, urgency, booleanValue(req.body.parentNotified), status, appointmentDate, followUpDate, outcome.value, req.user.sub],
    );
    await audit(req, 'create', 'medical_referral', result.insertId, studentId);
    res.status(201).json({ id: result.insertId, message: 'Medical referral recorded.' });
  });

  router.patch('/referrals/:id', async (req, res) => {
    const id = positiveInteger(req.params.id);
    const status = String(req.body?.status || '');
    const outcome = optionalText(req.body?.outcomeNotes, 4000, 'Outcome notes');
    if (!id || !REFERRAL_STATUSES.has(status) || !respondValidation(res, outcome)) return res.headersSent ? undefined : res.status(400).json({ error: 'A valid referral ID, status and outcome are required.' });
    if (status === 'completed' && !outcome.value) return res.status(400).json({ error: 'An outcome is required before marking a referral completed.' });
    const [, updatedRows] = await pool.query('UPDATE medical_referrals SET status = ?, outcome_notes = COALESCE(?, outcome_notes), updated_at = CURRENT_TIMESTAMP WHERE id = ? AND school_id = ? RETURNING student_id AS "studentId"', [status, outcome.value, id, req.healthSchoolId]);
    if (!updatedRows?.length) return res.status(404).json({ error: 'Medical referral not found.' });
    await audit(req, 'update', 'medical_referral', id, Number(updatedRows[0].studentId));
    res.json({ message: 'Medical referral updated.' });
  });

  router.get('/inventory', async (req, res) => {
    const nearExpiryDays = await getNearExpiryDays(req.healthSchoolId);
    const [rows] = await pool.query(
      `SELECT id, name, item_code AS "itemCode", category, form_strength AS "formStrength", batch_number AS "batchNumber",
        quantity, expires_on AS "expiresOn", supplier, received_on AS "receivedOn", storage_location AS "storageLocation",
        minimum_quantity AS "minimumQuantity", created_at AS "createdAt",
        CASE WHEN expires_on < CURRENT_DATE THEN 'expired' WHEN expires_on <= CURRENT_DATE + (? * INTERVAL '1 day') THEN 'near_expiry'
             WHEN quantity <= minimum_quantity THEN 'low_stock' ELSE 'available' END AS status
       FROM medicine_inventory WHERE school_id = ? ORDER BY expires_on, name`,
      [nearExpiryDays, req.healthSchoolId],
    );
    res.json({ items: rows });
  });

  router.get('/inventory/:id/movements', async (req, res) => {
    const medicineId = positiveInteger(req.params.id);
    if (!medicineId) return res.status(400).json({ error: 'A valid medicine batch ID is required.' });
    const [rows] = await pool.query(
      `SELECT id, movement_type AS "movementType", quantity, note,
        medication_record_id AS "medicationRecordId", moved_by AS "movedBy", created_at AS "createdAt"
       FROM medicine_stock_movements WHERE medicine_item_id = ? AND school_id = ? ORDER BY created_at DESC LIMIT 200`,
      [medicineId, req.healthSchoolId],
    );
    res.json({ movements: rows });
  });

  router.post('/inventory', async (req, res) => {
    const name = requiredText(req.body?.name, 160, 'Medicine name');
    const batch = requiredText(req.body?.batchNumber, 80, 'Batch number');
    const quantity = Number(req.body?.quantity);
    const minimum = Number(req.body?.minimumQuantity || 0);
    const itemCode = optionalText(req.body?.itemCode, 60, 'Item code');
    const category = optionalText(req.body?.category, 80, 'Category');
    const formStrength = optionalText(req.body?.formStrength, 120, 'Form / strength');
    const supplier = optionalText(req.body?.supplier, 160, 'Supplier');
    const storageLocation = optionalText(req.body?.storageLocation, 160, 'Storage location');
    const receivedOn = req.body?.receivedOn || new Date().toISOString().slice(0, 10);
    if (!validDate(req.body?.expiresOn) || !validDate(receivedOn) || !respondValidation(res, name, batch, itemCode, category, formStrength, supplier, storageLocation) || !Number.isFinite(quantity) || quantity < 0 || !Number.isFinite(minimum) || minimum < 0) {
      if (!res.headersSent) res.status(400).json({ error: 'Medicine name, batch, valid expiry date and non-negative quantities are required.' });
      return;
    }
    const connection = await pool.getConnection();
    let result;
    try {
      await connection.beginTransaction();
      [result] = await connection.query(
        `INSERT INTO medicine_inventory
         (school_id, name, item_code, category, form_strength, batch_number, quantity, expires_on,
          supplier, received_on, storage_location, minimum_quantity, recorded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [req.healthSchoolId, name.value, itemCode.value, category.value, formStrength.value, batch.value, quantity, req.body.expiresOn, supplier.value, receivedOn, storageLocation.value, minimum, req.user.sub],
      );
      if (quantity > 0) await connection.query("INSERT INTO medicine_stock_movements (school_id, medicine_item_id, movement_type, quantity, note, moved_by) VALUES (?, ?, 'received', ?, ?, ?)", [req.healthSchoolId, result.insertId, quantity, 'Initial receipt', req.user.sub]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    await audit(req, 'create', 'medicine_inventory', result.insertId);
    res.status(201).json({ id: result.insertId, message: 'Medicine batch recorded.' });
  });

  router.post('/inventory/:id/movements', async (req, res) => {
    const medicineId = positiveInteger(req.params.id);
    const quantity = Number(req.body?.quantity);
    const type = String(req.body?.type || '');
    const note = optionalText(req.body?.note, 500, 'Movement note');
    if (!medicineId || !Number.isFinite(quantity) || quantity <= 0 || !['received', 'adjustment_in', 'adjustment_out'].includes(type) || !respondValidation(res, note)) return res.headersSent ? undefined : res.status(400).json({ error: 'A valid medicine, movement type, positive quantity and note are required.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [items] = await connection.query('SELECT id, quantity, expires_on AS "expiresOn" FROM medicine_inventory WHERE id = ? AND school_id = ? FOR UPDATE', [medicineId, req.healthSchoolId]);
      const item = items[0];
      if (!item) { await connection.rollback(); return res.status(404).json({ error: 'Medicine batch not found.' }); }
      if (type === 'adjustment_out' && Number(item.quantity) < quantity) { await connection.rollback(); return res.status(409).json({ error: 'Adjustment would make medicine stock negative.' }); }
      const delta = type === 'adjustment_out' ? -quantity : quantity;
      await connection.query('UPDATE medicine_inventory SET quantity = quantity + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND school_id = ?', [delta, medicineId, req.healthSchoolId]);
      await connection.query('INSERT INTO medicine_stock_movements (school_id, medicine_item_id, movement_type, quantity, note, moved_by) VALUES (?, ?, ?, ?, ?, ?)', [req.healthSchoolId, medicineId, type, quantity, note.value, req.user.sub]);
      await connection.commit();
      await audit(req, 'stock_movement', 'medicine_inventory', medicineId);
      res.status(201).json({ message: 'Medicine stock movement recorded.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.get('/notifications', async (req, res) => {
    const [rows] = await pool.query(
      `SELECT n.id, n.student_id AS "studentId", s.full_name AS "studentName", n.parent_id AS "parentId",
        u.full_name AS "parentName", n.channel, n.message, n.delivery_status AS "deliveryStatus",
        n.email_status AS "emailStatus", n.whatsapp_status AS "whatsappStatus",
        n.created_at AS "createdAt"
       FROM health_notifications n JOIN students s ON s.id = n.student_id AND s.school_id = n.school_id
       JOIN users u ON u.id = n.parent_id WHERE n.school_id = ? ORDER BY n.created_at DESC LIMIT 200`,
      [req.healthSchoolId],
    );
    res.json({ notifications: rows });
  });

  router.post('/notifications', async (req, res) => {
    const studentId = positiveInteger(req.body?.studentId);
    const parentId = positiveInteger(req.body?.parentId);
    const incidentInput = optionalPositiveInteger(req.body?.incidentId, 'Incident ID');
    const referralInput = optionalPositiveInteger(req.body?.referralId, 'Referral ID');
    if (!studentId || !parentId || !respondValidation(res, incidentInput, referralInput) || (!incidentInput.value && !referralInput.value)) {
      if (!res.headersSent) res.status(400).json({ error: 'Student, parent and a related incident or referral are required.' });
      return;
    }
    const relatedIncidentId = incidentInput.value;
    const relatedReferralId = referralInput.value;
    const [links] = await pool.query(
      `SELECT ps.parent_id, parent.full_name AS "parentName", parent.email, parent.phone,
        s.full_name AS "studentName"
       FROM parent_students ps JOIN students s ON s.id = ps.student_id
       JOIN users parent ON parent.id = ps.parent_id
       WHERE ps.parent_id = ? AND ps.student_id = ? AND ps.school_id = ? AND s.school_id = ? AND parent.role = 'parent' LIMIT 1`,
      [parentId, studentId, req.healthSchoolId, req.healthSchoolId],
    );
    const parent = links[0];
    if (!parent) return res.status(404).json({ error: 'The selected parent is not linked to this student.' });
    if (relatedIncidentId) {
      const [items] = await pool.query('SELECT id FROM health_incidents WHERE id = ? AND student_id = ? AND school_id = ?', [relatedIncidentId, studentId, req.healthSchoolId]);
      if (!items[0]) return res.status(404).json({ error: 'Related health incident not found.' });
    }
    if (relatedReferralId) {
      const [items] = await pool.query('SELECT id FROM medical_referrals WHERE id = ? AND student_id = ? AND school_id = ?', [relatedReferralId, studentId, req.healthSchoolId]);
      if (!items[0]) return res.status(404).json({ error: 'Related referral not found.' });
    }
    const idempotencyKey = req.header('Idempotency-Key') || null;
    if (idempotencyKey && (idempotencyKey.length > 100 || !/^[A-Za-z0-9._:-]+$/.test(idempotencyKey))) {
      return res.status(400).json({ error: 'The notification idempotency key is invalid.' });
    }
    if (idempotencyKey) {
      const [existing] = await pool.query(
        'SELECT id, delivery_status AS "deliveryStatus", email_status AS "emailStatus", whatsapp_status AS "whatsappStatus" FROM health_notifications WHERE school_id = ? AND idempotency_key = ? LIMIT 1',
        [req.healthSchoolId, idempotencyKey],
      );
      if (existing[0]) return res.status(200).json({
        id: existing[0].id,
        deliveryStatus: existing[0].deliveryStatus,
        deliveries: { inApp: existing[0].deliveryStatus, email: existing[0].emailStatus, whatsapp: existing[0].whatsappStatus },
        message: 'Notification already recorded.',
      });
    }
    const message = requiredText(req.body?.message, 1200, 'Parent message');
    if (!respondValidation(res, message)) return;
    const parentMessage = `Dear ${parent.parentName || 'Parent/Guardian'},\n\n${message.value}\n\nPlease contact the school health office if you need more information.`;
    const initialEmailStatus = parent.email && emailConfigured ? 'pending' : 'not_configured';
    const initialWhatsAppStatus = parent.phone && whatsappConfigured ? 'pending' : 'not_configured';
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [notification] = await connection.query(
        "INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, 'in_app', ?, ?, NOW())",
        [parentId, 'School health update', parentMessage],
      );
      const [healthNotification] = await connection.query(
        `INSERT INTO health_notifications
         (school_id, student_id, parent_id, related_incident_id, related_referral_id, notification_id, idempotency_key, message, delivery_status, email_status, whatsapp_status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'sent', ?, ?, ?)`,
        [req.healthSchoolId, studentId, parentId, relatedIncidentId, relatedReferralId, notification.insertId, idempotencyKey, parentMessage, initialEmailStatus, initialWhatsAppStatus, req.user.sub],
      );
      await connection.commit();
      const deliveryResults = await Promise.all([
        initialEmailStatus === 'pending'
          ? Promise.resolve().then(() => sendHealthEmail({
            to: parent.email,
            subject: 'School health update',
            text: parentMessage,
            html: `<div style="font-family:Arial,sans-serif;max-width:600px;padding:24px"><h2>School health update</h2><p>${parentMessage.split('\n').map((line) => line.replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[character]))).join('<br>')}</p></div>`,
          })).then(() => 'sent').catch((error) => {
            console.error(`[FKAMS student health] Email delivery failed for health notification ${healthNotification.insertId}: ${error.message}`);
            return 'failed';
          })
          : Promise.resolve('not_configured'),
        initialWhatsAppStatus === 'pending'
          ? Promise.resolve().then(() => sendWhatsAppNotification({
            to: parent.phone,
            name: parent.parentName || 'Parent/Guardian',
            message: `${message.value}\n\nPlease contact the school health office if you need more information.`,
          })).then((result) => {
            if (result?.sent) return 'sent';
            console.error(`[FKAMS student health] WhatsApp delivery was not confirmed for health notification ${healthNotification.insertId}.`);
            return 'failed';
          }).catch((error) => {
            console.error(`[FKAMS student health] WhatsApp delivery failed for health notification ${healthNotification.insertId}: ${error.message}`);
            return 'failed';
          })
          : Promise.resolve('not_configured'),
      ]);
      const [emailStatus, whatsappStatus] = deliveryResults;
      await pool.query(
        'UPDATE health_notifications SET email_status = ?, whatsapp_status = ? WHERE id = ? AND school_id = ?',
        [emailStatus, whatsappStatus, healthNotification.insertId, req.healthSchoolId],
      );
      await audit(req, 'create', 'health_notification', healthNotification.insertId, studentId);
      res.status(201).json({
        id: healthNotification.insertId,
        deliveryStatus: 'sent',
        deliveries: { inApp: 'sent', email: emailStatus, whatsapp: whatsappStatus },
        message: 'Parent health notification processed.',
      });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23505' && idempotencyKey) {
        const [existing] = await pool.query(
          'SELECT id, delivery_status AS "deliveryStatus", email_status AS "emailStatus", whatsapp_status AS "whatsappStatus" FROM health_notifications WHERE school_id = ? AND idempotency_key = ? LIMIT 1',
          [req.healthSchoolId, idempotencyKey],
        );
        if (existing[0]) return res.status(200).json({ id: existing[0].id, deliveryStatus: existing[0].deliveryStatus, deliveries: { inApp: existing[0].deliveryStatus, email: existing[0].emailStatus, whatsapp: existing[0].whatsappStatus }, message: 'Notification already recorded.' });
      }
      throw error;
    } finally {
      connection.release();
    }
  });

  router.get('/reports', async (req, res) => {
    if ((req.query.from && !validDate(req.query.from)) || (req.query.to && !validDate(req.query.to))) {
      return res.status(400).json({ error: 'Report dates must use YYYY-MM-DD format.' });
    }
    const from = validDate(req.query.from) ? req.query.from : null;
    const to = validDate(req.query.to) ? req.query.to : null;
    const className = typeof req.query.className === 'string' && req.query.className.trim()
      ? req.query.className.trim().slice(0, 80)
      : null;
    const nearExpiryDays = await getNearExpiryDays(req.healthSchoolId);
    const [incidentsByCategory] = await pool.query(
      `SELECT i.category, COUNT(*) AS total FROM health_incidents i
       WHERE i.school_id = ? AND (?::date IS NULL OR i.incident_at::date >= ?::date) AND (?::date IS NULL OR i.incident_at::date <= ?::date)
         AND (?::text IS NULL OR EXISTS (SELECT 1 FROM students s WHERE s.id = i.student_id AND s.school_id = i.school_id AND s.class_name = ?))
       GROUP BY category ORDER BY total DESC`,
      [req.healthSchoolId, from, from, to, to, className, className],
    );
    const [incidentsBySeverity] = await pool.query(
      `SELECT i.severity, COUNT(*) AS total FROM health_incidents i
       WHERE i.school_id = ? AND (?::date IS NULL OR i.incident_at::date >= ?::date) AND (?::date IS NULL OR i.incident_at::date <= ?::date)
         AND (?::text IS NULL OR EXISTS (SELECT 1 FROM students s WHERE s.id = i.student_id AND s.school_id = i.school_id AND s.class_name = ?))
       GROUP BY severity ORDER BY severity`,
      [req.healthSchoolId, from, from, to, to, className, className],
    );
    const [incidentsByClass] = await pool.query(
      `SELECT s.class_name AS "className", COUNT(*) AS total FROM health_incidents i
       JOIN students s ON s.id = i.student_id AND s.school_id = i.school_id
       WHERE i.school_id = ? AND (?::date IS NULL OR i.incident_at::date >= ?::date) AND (?::date IS NULL OR i.incident_at::date <= ?::date)
         AND (?::text IS NULL OR s.class_name = ?)
       GROUP BY s.class_name ORDER BY total DESC`,
      [req.healthSchoolId, from, from, to, to, className, className],
    );
    const [openIncidents] = await pool.query("SELECT COUNT(*) AS total FROM health_incidents WHERE school_id = ? AND status != 'resolved'", [req.healthSchoolId]);
    const [pendingReferrals] = await pool.query("SELECT COUNT(*) AS total FROM medical_referrals WHERE school_id = ? AND status IN ('pending','referred','follow_up_required')", [req.healthSchoolId]);
    const [pendingFollowups] = await pool.query("SELECT COUNT(*) AS total FROM health_followups WHERE school_id = ? AND status = 'pending'", [req.healthSchoolId]);
    const [visitCount] = await pool.query(
      'SELECT COUNT(*) AS total FROM medical_visits WHERE school_id = ? AND (?::date IS NULL OR visit_at::date >= ?::date) AND (?::date IS NULL OR visit_at::date <= ?::date)',
      [req.healthSchoolId, from, from, to, to],
    );
    const [referralsByStatus] = await pool.query('SELECT status, COUNT(*) AS total FROM medical_referrals WHERE school_id = ? GROUP BY status ORDER BY status', [req.healthSchoolId]);
    const [notificationDelivery] = await pool.query('SELECT delivery_status AS status, COUNT(*) AS total FROM health_notifications WHERE school_id = ? GROUP BY delivery_status ORDER BY delivery_status', [req.healthSchoolId]);
    const [inventory] = await pool.query("SELECT id, name, batch_number AS \"batchNumber\", quantity, minimum_quantity AS \"minimumQuantity\", expires_on AS \"expiresOn\" FROM medicine_inventory WHERE school_id = ? AND (quantity <= minimum_quantity OR expires_on <= CURRENT_DATE + (? * INTERVAL '1 day')) ORDER BY expires_on", [req.healthSchoolId, nearExpiryDays]);
    res.json({
      incidentsByCategory,
      incidentsBySeverity,
      incidentsByClass,
      visitsInPeriod: Number(visitCount[0]?.total || 0),
      referralsByStatus,
      notificationDelivery,
      openIncidents: Number(openIncidents[0]?.total || 0),
      pendingReferrals: Number(pendingReferrals[0]?.total || 0),
      pendingFollowups: Number(pendingFollowups[0]?.total || 0),
      inventoryAlerts: inventory,
    });
  });

  router.get('/settings', async (req, res) => {
    const [rows] = await pool.query('SELECT settings, updated_at AS "updatedAt" FROM health_settings WHERE school_id = ? LIMIT 1', [req.healthSchoolId]);
    res.json({ settings: rows[0]?.settings || { emergencyInstructions: '', categories: ['Fever', 'Headache', 'Stomach discomfort', 'Minor injury', 'Allergic reaction', 'Respiratory symptoms', 'General discomfort', 'Other'], nearExpiryDays: 30 } });
  });

  router.put('/settings', async (req, res) => {
    const settings = req.body?.settings;
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return res.status(400).json({ error: 'A settings object is required.' });
    const emergencyInstructions = optionalText(settings.emergencyInstructions, 2000, 'Emergency instructions');
    const categories = settings.categories;
    const nearExpiryDays = Number(settings.nearExpiryDays ?? 30);
    if (!respondValidation(res, emergencyInstructions) || !Array.isArray(categories) || categories.length > 30 || categories.some((item) => typeof item !== 'string' || !item.trim() || item.length > 80) || !Number.isInteger(nearExpiryDays) || nearExpiryDays < 1 || nearExpiryDays > 180) {
      if (!res.headersSent) res.status(400).json({ error: 'Categories and expiry threshold are invalid.' });
      return;
    }
    const safeSettings = { emergencyInstructions: emergencyInstructions.value || '', categories: [...new Set(categories.map((item) => item.trim()))], nearExpiryDays };
    await pool.query(
      `INSERT INTO health_settings (school_id, settings, updated_by)
       VALUES (?, ?::jsonb, ?)
       ON CONFLICT (school_id) DO UPDATE SET settings = EXCLUDED.settings, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP`,
      [req.healthSchoolId, JSON.stringify(safeSettings), req.user.sub],
    );
    await audit(req, 'update', 'health_settings');
    res.json({ message: 'Health settings saved.', settings: safeSettings });
  });

  router.post('/students/:studentId/attachments', upload.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'A medical document file is required.' });
    const studentId = positiveInteger(req.params.studentId);
    const originalName = String(req.file.originalname || 'medical-document').replace(/[^\w.-]+/g, '_').slice(0, 180);
    const content = await fs.promises.readFile(req.file.path);
    const fileIsValid = req.file.mimetype === 'application/pdf'
      ? content.subarray(0, 5).toString() === '%PDF-'
      : req.file.mimetype === 'image/jpeg'
        ? content.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
        : content.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    if (!fileIsValid) {
      try {
        await fs.promises.unlink(req.file.path);
      } catch (error) {
        console.error(`[FKAMS student health] Failed to remove invalid attachment: ${error.message}`);
      }
      return res.status(400).json({ error: 'The uploaded file content does not match its declared file type.' });
    }
    if (!studentId || !(await studentInSchool(studentId, req.healthSchoolId))) {
      try {
        await fs.promises.unlink(req.file.path);
      } catch (error) {
        console.error(`[FKAMS student health] Failed to remove unauthorized upload: ${error.message}`);
      }
      return res.status(404).json({ error: 'Student not found in this school.' });
    }
    let result;
    try {
      [result] = await pool.query(
        `INSERT INTO health_attachments (school_id, student_id, storage_key, original_name, mime_type, file_size, uploaded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [req.healthSchoolId, studentId, path.basename(req.file.filename), originalName, req.file.mimetype, req.file.size, req.user.sub],
      );
    } catch (error) {
      try {
        await fs.promises.unlink(req.file.path);
      } catch (cleanupError) {
        console.error(`[FKAMS student health] Failed to remove unrecorded upload: ${cleanupError.message}`);
      }
      throw error;
    }
    await audit(req, 'upload', 'health_attachment', result.insertId, studentId);
    res.status(201).json({ id: result.insertId, originalName, message: 'Private medical attachment saved.' });
  }, handleUploadError);

  router.get('/attachments/:id', async (req, res) => {
    const id = positiveInteger(req.params.id);
    if (!id) return res.status(400).json({ error: 'A valid attachment ID is required.' });
    const [rows] = await pool.query(
      'SELECT id, student_id AS "studentId", storage_key AS "storageKey", original_name AS "originalName", mime_type AS "mimeType" FROM health_attachments WHERE id = ? AND school_id = ? LIMIT 1',
      [id, req.healthSchoolId],
    );
    const attachment = rows[0];
    if (!attachment) return res.status(404).json({ error: 'Medical attachment not found.' });
    await audit(req, 'view', 'health_attachment', id, Number(attachment.studentId));
    res.setHeader('Content-Type', attachment.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${attachment.originalName.replace(/["\\]/g, '_')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const absolutePath = path.join(privateDirectory, path.basename(attachment.storageKey));
    if (!fs.existsSync(absolutePath)) return res.status(404).json({ error: 'Medical attachment file is unavailable.' });
    fs.createReadStream(absolutePath).on('error', (error) => res.destroy(error)).pipe(res);
  });

  return router;
}

module.exports = { createStudentsHealthRouter };
