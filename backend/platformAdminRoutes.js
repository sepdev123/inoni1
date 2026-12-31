const express = require('express');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const fs = require('node:fs');
const path = require('node:path');
const sanitizeHtml = require('sanitize-html');
const bcrypt = require('bcryptjs');
const { normalizeSdmsConfiguration, buildSdmsClasses } = require('./sdmsStructure');
const { createSchoolSettlementRouter } = require('./schoolSettlementRoutes');
const {
  KITOVU_MERCHANT_ID_SETTING,
  KITOVU_USSD_AUTH_SETTING,
  encryptKitovuMerchantId,
  encryptKitovuUssdAuthorization,
  getKitovuMerchantId,
  getKitovuUssdAuthorization,
} = require('./kitovuUssdSecrets');
const {
  BYTES_PER_GB,
  calculateStorageCharge,
  calculateSchoolStorage,
  extractUploadFilename,
  getAllSchoolUsage,
  getSchoolFileReferences,
  getSchoolTableMetadata,
  inspectReferencedFiles,
  summarizeStorage,
} = require('./storageMonitoring');
const { archiveSchoolForDeletion, removeSchoolArchive } = require('./schoolDeletion');

const storageCategories = new Set(['data', 'pdf', 'documents', 'images', 'video', 'other']);
const formatNumber = (value) => Number(value || 0).toLocaleString();
const SCHOOL_DELETION_OTP_TTL_MINUTES = 5;
const SCHOOL_DELETION_OTP_MAX_ATTEMPTS = 5;
const SCHOOL_DELETION_GRACE_PERIOD_DAYS = 7;

function hashSchoolDeletionCode(code, secret) {
  return crypto.createHmac('sha256', secret).update(code).digest('hex');
}

function maskEmail(email) {
  const [name, domain] = String(email || '').split('@');
  if (!domain) return '';
  return `${name.slice(0, 1)}${'*'.repeat(Math.max(2, name.length - 1))}@${domain}`;
}

function escapeEmailText(value) {
  return String(value || '').replace(/[&<>"]/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;',
  })[character]);
}
const supportHtmlOptions = {
  allowedTags: [
    'a', 'b', 'blockquote', 'br', 'caption', 'col', 'colgroup', 'div', 'em',
    'font', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'li',
    'ol', 'p', 'span', 'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'tfoot',
    'th', 'thead', 'tr', 'u', 'ul',
  ],
  allowedAttributes: {
    a: ['href', 'target', 'rel', 'style'],
    '*': ['style'],
    col: ['span', 'width'],
    font: ['color', 'face', 'size'],
    img: ['src', 'alt', 'width', 'height'],
    td: ['colspan', 'rowspan'],
    th: ['colspan', 'rowspan'],
  },
  allowedSchemes: ['https', 'mailto', 'tel'],
  allowedSchemesByTag: { img: ['https', 'data'] },
  allowProtocolRelative: false,
  allowedStyles: {
    '*': {
      'background-color': [/^#[\da-f]{3,8}$/i, /^rgb(a)?\([\d.,%\s]+\)$/i, /^transparent$/i],
      'border': [/^[\w\s#.,()-]+$/i],
      'border-collapse': [/^(collapse|separate)$/i],
      'color': [/^#[\da-f]{3,8}$/i, /^rgb(a)?\([\d.,%\s]+\)$/i],
      'font-family': [/^[\w\s,"'-]+$/i],
      'font-size': [/^\d{1,3}(px|pt|em|rem|%)$/i],
      'height': [/^\d{1,4}(px|%)?$/i],
      'padding': [/^[\d.]+(px|em|rem|%)?(\s+[\d.]+(px|em|rem|%)?){0,3}$/i],
      'text-align': [/^(left|right|center|justify)$/i],
      'width': [/^\d{1,4}(px|%)?$/i],
    },
  },
};

function sanitizeSupportHtml(value) {
  return sanitizeHtml(String(value || ''), { ...supportHtmlOptions, allowedSchemesAppliedToAttributes: ['href', 'src'] });
}

function hasSupportContent(value) {
  const sanitized = sanitizeSupportHtml(value);
  return /<img\b/i.test(sanitized)
    || sanitized.replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;/g, ' ').trim().length > 0;
}

function isValidSupportHtmlSize(value) {
  return Buffer.byteLength(String(value || ''), 'utf8') <= 900_000;
}

function isValidIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validateAcademicYearPayload(body) {
  const name = String(body?.name || '').trim();
  const startDate = String(body?.startDate || '').trim();
  const endDate = String(body?.endDate || '').trim();
  const terms = Array.isArray(body?.terms) ? body.terms : [];
  if (!name || name.length > 20) return { error: 'Academic year name is required and must be at most 20 characters.' };
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate <= startDate) {
    return { error: 'Enter valid academic year start and end dates.' };
  }
  if (terms.length !== 3) return { error: 'Exactly three academic terms are required.' };
  const normalizedTerms = terms.map((term, index) => ({
    name: String(term?.name || '').trim() || `Term ${index + 1}`,
    startDate: String(term?.startDate || '').trim(),
    endDate: String(term?.endDate || '').trim(),
  }));
  if (normalizedTerms.some((term) => term.name.length > 40
    || !isValidIsoDate(term.startDate)
    || !isValidIsoDate(term.endDate)
    || term.endDate <= term.startDate
    || term.startDate < startDate
    || term.endDate > endDate)) {
    return { error: 'All term dates must be valid and stay inside the academic year.' };
  }
  if (normalizedTerms.some((term, index) => index > 0 && term.startDate <= normalizedTerms[index - 1].endDate)) {
    return { error: 'Academic terms must use consecutive, non-overlapping date ranges.' };
  }
  return { value: { name, startDate, endDate, setCurrent: Boolean(body?.setCurrent), terms: normalizedTerms } };
}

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

const schoolSelect = `id, public_school_id AS "publicSchoolId", school_name AS "schoolName", school_code AS "schoolCode",
  registration_number AS "registrationNumber", province, district, sector, cell, village,
  address, email, phone, school_type AS "schoolType", education_levels AS "educationLevels",
  contact_person AS "contactPerson", logo_url AS "logoUrl", status,
  created_at AS "createdAt", approval_date AS "approvalDate", review_reason AS "reviewReason",
  deletion_requested_at AS "deletionRequestedAt", deletion_due_at AS "deletionDueAt"`;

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
      CASE WHEN mobile.id IS NOT NULL THEN
        CASE WHEN mobile.provider_external_id IS NOT NULL THEN 'KitovuPay' ELSE 'Africa''s Talking' END
        ELSE COALESCE(recorder.full_name, append_event.actor_name, 'Not captured')
      END AS "recordedBy",
      NULL::TEXT AS "cancelledBy", NULL::TEXT AS "providerStatus",
      mobile.provider_external_id AS "providerExternalId",
      mobile.provider_description AS "providerDescription"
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
      CASE WHEN payment.provider_external_id IS NOT NULL THEN 'KitovuPay'
        ELSE 'Africa''s Talking' END AS "recordedBy",
      CASE WHEN LOWER(COALESCE(payment.provider_status, '')) IN ('cancelled', 'canceled')
        THEN 'Provider callback (actor not supplied)' ELSE NULL END AS "cancelledBy",
      payment.provider_status AS "providerStatus",
      payment.provider_external_id AS "providerExternalId",
      payment.provider_description AS "providerDescription"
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
      NULL::TEXT AS "providerStatus",
      NULL::TEXT AS "providerExternalId",
      NULL::TEXT AS "providerDescription"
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

function createPlatformAdminRouter(pool, requireAuth, sendNotificationToUser, storagePaths = {}, deletionOptions = {}) {
  const router = express.Router();
  const {
    archivePool,
    archiveSchema = 'inoni',
    archiveReady = Promise.resolve(true),
    sendEmail,
    jwtSecret,
  } = deletionOptions;
  const uploadDirectory = storagePaths.uploadDirectory || path.join(__dirname, 'uploads');
  const quarantineDirectory = storagePaths.quarantineDirectory || path.join(__dirname, '.storage-quarantine');
  let storageRefreshPromise = null;
  let lastStorageRefreshAt = 0;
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
  router.use('/settlements', createSchoolSettlementRouter(pool, sendNotificationToUser));

  async function audit(req, action, resourceType, resourceId, schoolId, metadata = {}, database = pool) {
    await database.query(`INSERT INTO platform_admin_audit_logs
      (actor_id, actor_role, action, resource_type, resource_id, school_id, ip_address, metadata)
      VALUES (?, 'super_admin', ?, ?, ?, ?, ?, ?::jsonb)`, [
      req.user.sub, action, resourceType, resourceId == null ? null : String(resourceId),
      schoolId || null, String(req.socket.remoteAddress || '').slice(0, 80),
      JSON.stringify(metadata),
    ]);
  }

  async function getIncludedStorageCategories() {
    const [[setting]] = await pool.query("SELECT setting_value AS value FROM platform_settings WHERE setting_key = 'storage_included_categories' LIMIT 1");
    const configured = setting?.value;
    const values = typeof configured === 'string' ? JSON.parse(configured) : configured;
    return Array.isArray(values) && values.length && values.every((category) => storageCategories.has(category))
      ? values : [...storageCategories];
  }

  async function refreshStorageSnapshots() {
    if (storageRefreshPromise) return storageRefreshPromise;
    if (Date.now() - lastStorageRefreshAt < 5 * 60_000) return;
    storageRefreshPromise = (async () => {
      const [schools, policies, includedCategories] = await Promise.all([
        pool.query('SELECT id, school_name AS "schoolName" FROM schools'),
        pool.query('SELECT school_id AS "schoolId", limit_bytes AS "limitBytes", price_per_gb AS "pricePerGb", included_categories AS "includedCategories", is_active AS "isActive" FROM school_storage_policies'),
        getIncludedStorageCategories(),
      ]);
      const tableNames = await getSchoolTableMetadata(pool);
      const measured = await getAllSchoolUsage(pool, tableNames);
      const policyBySchool = new Map(policies[0].map((item) => [Number(item.schoolId), item]));
      const currentMonth = new Date();
      currentMonth.setUTCDate(1);
      const billingPeriod = currentMonth.toISOString().slice(0, 10);
      for (const school of schools[0]) {
        const schoolId = Number(school.id);
        const database = measured.usageBySchool.get(schoolId) || { bytes: 0, rows: 0 };
        const filenames = [...(measured.filesBySchool.get(schoolId) || [])];
        const files = await inspectReferencedFiles(filenames, uploadDirectory);
        const policy = policyBySchool.get(schoolId);
        const summary = summarizeStorage({ database, files, includedCategories });
        await pool.query(`INSERT INTO school_storage_snapshots
          (school_id, snapshot_date, used_bytes, breakdown, file_count)
          VALUES (?, CURRENT_DATE, ?, ?::jsonb, ?)
          ON CONFLICT (school_id, snapshot_date) DO UPDATE SET used_bytes = EXCLUDED.used_bytes,
            breakdown = EXCLUDED.breakdown, file_count = EXCLUDED.file_count, created_at = CURRENT_TIMESTAMP`,
        [schoolId, summary.usedBytes, JSON.stringify(summary.breakdown), summary.fileCount]);
        if (!policy?.isActive) continue;

        const limitBytes = Number(policy.limitBytes);
        const pricePerGb = Number(policy.pricePerGb);
        const { overageGb, amountDue } = calculateStorageCharge(summary.usedBytes, limitBytes, pricePerGb);
        await pool.query(`INSERT INTO school_storage_invoices
          (school_id, billing_period, included_limit_bytes, peak_used_bytes, overage_gb, price_per_gb, amount_due)
          VALUES (?, ?::DATE, ?, ?, ?, ?, ?)
          ON CONFLICT (school_id, billing_period) DO UPDATE SET
            included_limit_bytes = EXCLUDED.included_limit_bytes,
            peak_used_bytes = GREATEST(school_storage_invoices.peak_used_bytes, EXCLUDED.peak_used_bytes),
            overage_gb = GREATEST(school_storage_invoices.overage_gb, EXCLUDED.overage_gb),
            price_per_gb = EXCLUDED.price_per_gb,
            amount_due = GREATEST(school_storage_invoices.amount_due, EXCLUDED.amount_due),
            payment_status = CASE
              WHEN school_storage_invoices.amount_paid >= GREATEST(school_storage_invoices.amount_due, EXCLUDED.amount_due) THEN 'paid'
              WHEN school_storage_invoices.amount_paid > 0 THEN 'partial'
              ELSE 'unpaid' END,
            updated_at = CURRENT_TIMESTAMP`,
        [schoolId, billingPeriod, limitBytes, summary.usedBytes, overageGb, pricePerGb, amountDue]);

        if (summary.usedBytes >= limitBytes * 0.8) {
          const alertType = summary.usedBytes > limitBytes ? 'over_limit' : 'threshold_80';
          const [, inserted] = await pool.query(`INSERT INTO school_storage_alerts
            (school_id, alert_type, alert_month, used_bytes, limit_bytes)
            VALUES (?, ?, ?::DATE, ?, ?) ON CONFLICT (school_id, alert_type, alert_month) DO NOTHING
            RETURNING id`, [schoolId, alertType, billingPeriod, summary.usedBytes, limitBytes]);
          if (inserted.length) {
            const percent = Math.round(summary.usedBytes * 100 / limitBytes);
            const message = alertType === 'over_limit'
              ? `Your school is using ${percent}% of its storage limit. Additional storage is estimated at ${formatNumber(overageGb)} GB × ${formatNumber(pricePerGb)} RWF per GB.`
              : `Your school has used ${percent}% of its storage limit. Please review storage or contact the platform administrator.`;
            const title = alertType === 'over_limit' ? 'School storage limit exceeded' : 'School storage is at least 80%';
            await pool.query(`INSERT INTO notifications (recipient_id, school_id, channel, source, title, message, sent_at)
              SELECT id, school_id, 'in_app', 'platform', ?, ?, NOW()
              FROM users WHERE school_id = ? AND role IN ('school_admin', 'school_director') AND is_active = TRUE`,
            [title, message, schoolId]);
            const [recipients] = await pool.query(`SELECT id, full_name AS "fullName", email, phone
              FROM users WHERE school_id = ? AND role IN ('school_admin', 'school_director') AND is_active = TRUE`, [schoolId]);
            if (typeof sendNotificationToUser === 'function') await Promise.allSettled(recipients.map((recipient) => sendNotificationToUser({
              recipientId: recipient.id, user: recipient, title, message, context: 'FKAMS storage alert',
            })));
          }
        }
      }
      lastStorageRefreshAt = Date.now();
    })();
    try {
      await storageRefreshPromise;
    } finally {
      storageRefreshPromise = null;
    }
  }

  router.refreshStorageSnapshots = refreshStorageSnapshots;

  router.get('/storage/overview', async (_req, res) => {
          try {
            await refreshStorageSnapshots();
            const [summary, alerts, policies, analytics] = await Promise.all([
              pool.query(`SELECT COUNT(*) FILTER (WHERE policy.school_id IS NOT NULL
                    AND policy.is_active = TRUE AND snapshot.used_bytes < policy.limit_bytes) AS "belowLimit",
                  COUNT(*) FILTER (WHERE policy.school_id IS NOT NULL
                    AND policy.is_active = TRUE AND snapshot.used_bytes > policy.limit_bytes) AS "aboveLimit",
                  COUNT(DISTINCT policy.school_id) AS "configuredLimits",
                  COUNT(*) FILTER (WHERE policy.is_active = TRUE
                    AND snapshot.used_bytes >= policy.limit_bytes * 0.8) AS "nearLimit",
                  COUNT(DISTINCT school.id) AS "totalSchools",
                  COALESCE(SUM(snapshot.used_bytes), 0)::BIGINT AS "totalUsedBytes"
                FROM schools school
                LEFT JOIN school_storage_policies policy ON policy.school_id = school.id
                LEFT JOIN school_storage_snapshots snapshot ON snapshot.school_id = school.id
                  AND snapshot.snapshot_date = CURRENT_DATE
                `),
              pool.query(`SELECT alert.id, alert.alert_type AS "alertType", alert.used_bytes AS "usedBytes",
                  alert.limit_bytes AS "limitBytes", alert.created_at AS "createdAt",
                  school.id AS "schoolId", school.school_name AS "schoolName"
                FROM school_storage_alerts alert JOIN schools school ON school.id = alert.school_id
                ORDER BY alert.created_at DESC LIMIT 20`),
              pool.query(`SELECT school.id AS "schoolId", school.school_name AS "schoolName",
                  policy.limit_bytes AS "limitBytes", policy.price_per_gb AS "pricePerGb",
                  policy.is_active AS "isActive"
                FROM school_storage_policies policy JOIN schools school ON school.id = policy.school_id
                ORDER BY school.school_name`),
              Promise.all([
                ['daily', "CURRENT_DATE"],
                ['weekly', "CURRENT_DATE - INTERVAL '6 days'"],
                ['monthly', "CURRENT_DATE - INTERVAL '29 days'"],
                ['yearly', "CURRENT_DATE - INTERVAL '364 days'"],
              ].map(async ([period, startDate]) => {
                const [rows] = await pool.query(`SELECT school.id AS "schoolId",
                    school.school_name AS "schoolName", MAX(snapshot.used_bytes)::BIGINT AS "usedBytes",
                    policy.limit_bytes AS "limitBytes", policy.is_active AS "isActive",
                    MAX(snapshot.snapshot_date) AS "measuredAt"
                  FROM school_storage_snapshots snapshot
                  JOIN schools school ON school.id = snapshot.school_id
                  LEFT JOIN school_storage_policies policy ON policy.school_id = school.id
                  WHERE snapshot.snapshot_date >= ${startDate}
                  GROUP BY school.id, school.school_name, policy.limit_bytes, policy.is_active
                  ORDER BY "usedBytes" DESC LIMIT 10`);
                return [period, rows];
              })),
            ]);
            return res.json({
              summary: summary[0][0],
              alerts: alerts[0],
              policies: policies[0],
              analytics: Object.fromEntries(analytics),
              includedCategories: await getIncludedStorageCategories(),
            });
          } catch (error) {
            console.error('GET /api/platform-admin/storage/overview failed:', error);
            return res.status(503).json({ error: 'Unable to load storage monitoring data.' });
          }
        });

        router.get('/storage/included-categories', async (_req, res) => {
          try {
            return res.json({ categories: await getIncludedStorageCategories() });
          } catch (error) {
            console.error('GET /api/platform-admin/storage/included-categories failed:', error);
            return res.status(503).json({ error: 'Unable to load storage inclusion settings.' });
          }
        });

        router.put('/storage/included-categories', async (req, res) => {
          const categories = req.body?.categories;
          if (!Array.isArray(categories) || !categories.length
            || categories.some((category) => !storageCategories.has(category))
            || new Set(categories).size !== categories.length) {
            return res.status(400).json({ error: 'Select at least one supported storage information category.' });
          }
          try {
            await pool.query(`INSERT INTO platform_settings (setting_key, setting_value, updated_by, updated_at)
              VALUES ('storage_included_categories', ?::jsonb, ?, CURRENT_TIMESTAMP)
              ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value,
                updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP`,
            [JSON.stringify(categories), req.user.sub]);
            await pool.query('UPDATE school_storage_policies SET included_categories = ?::jsonb, updated_at = CURRENT_TIMESTAMP', [JSON.stringify(categories)]);
            await audit(req, 'storage_included_categories_updated', 'platform_settings', 'storage_included_categories', null, { categories });
            lastStorageRefreshAt = 0;
            await refreshStorageSnapshots();
            return res.json({ message: 'Storage information inclusion settings saved.', categories });
          } catch (error) {
            console.error('PUT /api/platform-admin/storage/included-categories failed:', error);
            return res.status(503).json({ error: 'Unable to save storage inclusion settings.' });
          }
        });

        router.get('/storage/support', async (_req, res) => {
          try {
            const [items] = await pool.query(`SELECT id, title, video_url AS "videoUrl",
                support_phone AS "supportPhone", resource_type AS "resourceType",
                content_html AS "contentHtml", is_published AS "isPublished",
                created_at AS "createdAt"
              FROM school_storage_support ORDER BY created_at DESC`);
            return res.json({ support: items });
          } catch (error) {
            console.error('GET /api/platform-admin/storage/support failed:', error);
            return res.status(503).json({ error: 'Unable to load storage support resources.' });
          }
        });

        router.post('/storage/support', async (req, res) => {
          const title = String(req.body?.title || '').trim();
          const videoUrl = String(req.body?.videoUrl || '').trim();
          const supportPhone = String(req.body?.supportPhone || '').trim();
          const resourceType = req.body?.resourceType === 'article' ? 'article' : 'video';
          const contentHtml = resourceType === 'article' ? sanitizeSupportHtml(req.body?.contentHtml) : '';
          const isPublished = req.body?.isPublished !== false;
          if (!title || title.length > 180
            || (resourceType === 'video' && !/^https:\/\/\S{1,990}$/i.test(videoUrl))
            || (resourceType === 'article' && (!hasSupportContent(contentHtml) || !isValidSupportHtmlSize(contentHtml)))
            || supportPhone.length > 30 || !/^[+0-9 ()-]*$/.test(supportPhone)) {
            return res.status(400).json({ error: 'Enter a title and valid support content, and use a secure HTTPS video URL and valid support phone number.' });
          }
          try {
            const [, insertedRows] = await pool.query(`INSERT INTO school_storage_support
              (title, video_url, support_phone, resource_type, content_html, is_published, created_by, updated_by)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
              RETURNING id, title, video_url AS "videoUrl", support_phone AS "supportPhone",
                resource_type AS "resourceType", content_html AS "contentHtml",
                is_published AS "isPublished", created_at AS "createdAt"`,
            [title, resourceType === 'video' ? videoUrl : null, supportPhone, resourceType, contentHtml, isPublished, req.user.sub, req.user.sub]);
            const [item] = insertedRows;
            if (!item) throw new Error('Storage support insert returned no row.');
            await audit(req, 'storage_support_created', 'school_storage_support', item.id, null, { title, resourceType, isPublished });
            return res.status(201).json({ message: 'Storage support resource added.', support: item });
          } catch (error) {
            console.error('POST /api/platform-admin/storage/support failed:', error);
            return res.status(503).json({ error: 'Unable to save the storage support resource.' });
          }
        });

        router.put('/storage/support/:id', async (req, res) => {
          const id = Number(req.params.id);
          const title = String(req.body?.title || '').trim();
          const resourceType = req.body?.resourceType === 'article' ? 'article' : 'video';
          const videoUrl = String(req.body?.videoUrl || '').trim();
          const supportPhone = String(req.body?.supportPhone || '').trim();
          const contentHtml = resourceType === 'article' ? sanitizeSupportHtml(req.body?.contentHtml) : '';
          if (!Number.isSafeInteger(id) || id < 1 || !title || title.length > 180
            || (resourceType === 'video' && !/^https:\/\/\S{1,990}$/i.test(videoUrl))
            || (resourceType === 'article' && (!hasSupportContent(contentHtml) || !isValidSupportHtmlSize(contentHtml)))
            || supportPhone.length > 30 || !/^[+0-9 ()-]*$/.test(supportPhone)) {
            return res.status(400).json({ error: 'Enter a title and valid support content, and use a secure HTTPS video URL and valid support phone number.' });
          }
          try {
            const [, rows] = await pool.query(`UPDATE school_storage_support
              SET title = ?, video_url = ?, support_phone = ?, resource_type = ?, content_html = ?,
                updated_by = ?, updated_at = CURRENT_TIMESTAMP
              WHERE id = ?
              RETURNING id, title, video_url AS "videoUrl", support_phone AS "supportPhone",
                resource_type AS "resourceType", content_html AS "contentHtml",
                is_published AS "isPublished", created_at AS "createdAt"`,
            [title, resourceType === 'video' ? videoUrl : null, supportPhone, resourceType, contentHtml, req.user.sub, id]);
            if (!rows.length) return res.status(404).json({ error: 'Storage support resource not found.' });
            await audit(req, 'storage_support_updated', 'school_storage_support', id, null, { title, resourceType });
            return res.json({ message: 'Storage support resource updated.', support: rows[0] });
          } catch (error) {
            console.error(`PUT /api/platform-admin/storage/support/${id} failed:`, error);
            return res.status(503).json({ error: 'Unable to update the storage support resource.' });
          }
        });

        router.patch('/storage/support/:id', async (req, res) => {
          const id = Number(req.params.id);
          const isPublished = req.body?.isPublished;
          if (!Number.isSafeInteger(id) || id < 1 || typeof isPublished !== 'boolean') {
            return res.status(400).json({ error: 'Choose a valid support item and published status.' });
          }
          try {
            const [, rows] = await pool.query(`UPDATE school_storage_support
              SET is_published = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
              WHERE id = ? RETURNING id, title, is_published AS "isPublished"`,
            [isPublished, req.user.sub, id]);
            if (!rows.length) return res.status(404).json({ error: 'Storage support resource not found.' });
            await audit(req, 'storage_support_visibility_updated', 'school_storage_support', id, null, { isPublished });
            return res.json({ message: 'Storage support visibility updated.', support: rows[0] });
          } catch (error) {
            console.error(`PATCH /api/platform-admin/storage/support/${id} failed:`, error);
            return res.status(503).json({ error: 'Unable to update storage support visibility.' });
          }
        });

        router.delete('/storage/support/:id', async (req, res) => {
          const id = Number(req.params.id);
          if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'A valid support resource is required.' });
          try {
            const [, rows] = await pool.query(`DELETE FROM school_storage_support
              WHERE id = ? RETURNING id, title`, [id]);
            if (!rows.length) return res.status(404).json({ error: 'Storage support resource not found.' });
            await audit(req, 'storage_support_deleted', 'school_storage_support', id, null, { title: rows[0].title });
            return res.json({ message: 'Storage support resource deleted.' });
          } catch (error) {
            console.error(`DELETE /api/platform-admin/storage/support/${id} failed:`, error);
            return res.status(503).json({ error: 'Unable to delete the storage support resource.' });
          }
        });

        router.get('/storage/support-requests', async (_req, res) => {
          try {
            const [requests] = await pool.query(`SELECT request.id, request.school_id AS "schoolId",
                school.school_name AS "schoolName", request.user_id AS "userId",
                requester.full_name AS "requesterName", requester.email AS "requesterEmail",
                request.subject, request.message, request.status,
                request.admin_reply AS "adminReply", request.created_at AS "createdAt",
                request.updated_at AS "updatedAt", request.replied_at AS "repliedAt"
              FROM school_storage_support_requests request
              JOIN schools school ON school.id = request.school_id
              JOIN users requester ON requester.id = request.user_id
              ORDER BY CASE request.status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,
                request.created_at DESC LIMIT 200`);
            return res.json({ requests });
          } catch (error) {
            console.error('GET /api/platform-admin/storage/support-requests failed:', error);
            return res.status(503).json({ error: 'Unable to load storage support requests.' });
          }
        });

        router.patch('/storage/support-requests/:id', async (req, res) => {
          const id = Number(req.params.id);
          const status = String(req.body?.status || '').trim();
          const adminReply = String(req.body?.adminReply || '').trim();
          if (!Number.isSafeInteger(id) || id < 1
            || !['open', 'in_progress', 'answered', 'closed'].includes(status)
            || adminReply.length > 10_000
            || (status === 'answered' && !adminReply)) {
            return res.status(400).json({ error: 'Choose a valid request status and provide a reply before marking the request answered.' });
          }
          try {
            const [, rows] = await pool.query(`UPDATE school_storage_support_requests
              SET status = ?, admin_reply = CASE WHEN ? <> '' THEN ? ELSE admin_reply END,
                replied_by = CASE WHEN ? <> '' THEN ? ELSE replied_by END,
                replied_at = CASE WHEN ? <> '' THEN CURRENT_TIMESTAMP ELSE replied_at END,
                updated_at = CURRENT_TIMESTAMP
              WHERE id = ?
              RETURNING id, status, admin_reply AS "adminReply",
                school_id AS "schoolId", updated_at AS "updatedAt", replied_at AS "repliedAt"`,
            [status, adminReply, adminReply, adminReply, req.user.sub, adminReply, id]);
            if (!rows.length) return res.status(404).json({ error: 'Storage support request not found.' });
            await audit(req, 'storage_support_request_replied', 'school_storage_support_request', id, rows[0].schoolId, { status });
            return res.json({ message: 'Storage support request updated.', request: rows[0] });
          } catch (error) {
            console.error(`PATCH /api/platform-admin/storage/support-requests/${id} failed:`, error);
            return res.status(503).json({ error: 'Unable to update the storage support request.' });
          }
        });

        router.get('/storage/schools', async (req, res) => {
          const { page, pageSize, offset } = pagination(req);
          const search = String(req.query.search || '').trim().slice(0, 120);
          const values = [];
          let where = 'WHERE TRUE';
          if (search) {
            where += ' AND (school.school_name ILIKE ? OR school.public_school_id ILIKE ? OR school.school_code ILIKE ? OR school.email ILIKE ?)';
            values.push(...Array(4).fill(`%${search}%`));
          }
          try {
            const [schools, count] = await Promise.all([
              pool.query(`SELECT school.id AS "schoolId", school.public_school_id AS "publicSchoolId",
                  school.school_name AS "schoolName", school.school_code AS "schoolCode", school.email, school.district,
                  policy.limit_bytes AS "limitBytes", policy.price_per_gb AS "pricePerGb",
                  policy.is_active AS "isActive",
                  policy.included_categories AS "includedCategories",
                  snapshot.used_bytes AS "usedBytes", snapshot.snapshot_date AS "measuredAt",
                  snapshot.breakdown, snapshot.file_count AS "fileCount"
                FROM schools school
                LEFT JOIN school_storage_policies policy ON policy.school_id = school.id
                LEFT JOIN school_storage_snapshots snapshot ON snapshot.school_id = school.id
                  AND snapshot.snapshot_date = CURRENT_DATE
                ${where} ORDER BY school.school_name LIMIT ? OFFSET ?`,
              [...values, pageSize, offset]),
              pool.query(`SELECT COUNT(*) AS total FROM schools school ${where}`, values),
            ]);
            return res.json({ schools: schools[0], total: Number(count[0][0].total), page, pageSize });
          } catch (error) {
            console.error('GET /api/platform-admin/storage/schools failed:', error);
            return res.status(503).json({ error: 'Unable to load school storage usage.' });
          }
        });

        router.get('/storage/schools/:id', async (req, res) => {
          const schoolId = Number(req.params.id);
          if (!Number.isSafeInteger(schoolId) || schoolId < 1) return res.status(400).json({ error: 'A valid school id is required.' });
          try {
            await refreshStorageSnapshots();
            const [[school]] = await pool.query(`SELECT school.id AS "schoolId",
                school.public_school_id AS "publicSchoolId", school.school_name AS "schoolName", school.school_code AS "schoolCode",
                policy.limit_bytes AS "limitBytes", policy.price_per_gb AS "pricePerGb",
                policy.is_active AS "isActive",
                policy.included_categories AS "includedCategories",
                snapshot.used_bytes AS "usedBytes", snapshot.breakdown,
                snapshot.file_count AS "fileCount", snapshot.snapshot_date AS "measuredAt"
              FROM schools school
              LEFT JOIN school_storage_policies policy ON policy.school_id = school.id
              LEFT JOIN school_storage_snapshots snapshot ON snapshot.school_id = school.id
                AND snapshot.snapshot_date = CURRENT_DATE
              WHERE school.id = ?`, [schoolId]);
            if (!school) return res.status(404).json({ error: 'School not found.' });
            const [history, invoices] = await Promise.all([
              pool.query(`SELECT snapshot_date AS date, used_bytes AS "usedBytes", breakdown, file_count AS "fileCount"
                FROM school_storage_snapshots WHERE school_id = ?
                ORDER BY snapshot_date DESC LIMIT 400`, [schoolId]),
              pool.query(`SELECT id, billing_period AS "billingPeriod", included_limit_bytes AS "limitBytes",
                  peak_used_bytes AS "peakUsedBytes", overage_gb AS "overageGb",
                  price_per_gb AS "pricePerGb", amount_due AS "amountDue", amount_paid AS "amountPaid",
                  payment_status AS "paymentStatus", payment_reference AS "paymentReference", paid_at AS "paidAt"
                FROM school_storage_invoices WHERE school_id = ?
                ORDER BY billing_period DESC LIMIT 24`, [schoolId]),
            ]);
            return res.json({ school, history: history[0], invoices: invoices[0] });
          } catch (error) {
            console.error(`GET /api/platform-admin/storage/schools/${schoolId} failed:`, error);
            return res.status(503).json({ error: 'Unable to load this school storage profile.' });
          }
        });

        router.get('/storage/schools/:id/optimization', async (req, res) => {
          const schoolId = Number(req.params.id);
          if (!Number.isSafeInteger(schoolId) || schoolId < 1) return res.status(400).json({ error: 'A valid school id is required.' });
          try {
            const [[policy]] = await pool.query('SELECT included_categories AS "includedCategories" FROM school_storage_policies WHERE school_id = ?', [schoolId]);
            const categories = Array.isArray(policy?.includedCategories) ? policy.includedCategories : [...storageCategories];
            const [storage, tables] = await Promise.all([
              calculateSchoolStorage(pool, schoolId, uploadDirectory, categories, true),
              getSchoolTableMetadata(pool),
            ]);
            const [allSchoolUsage, quarantinedFiles] = await Promise.all([
              getAllSchoolUsage(pool, tables),
              pool.query(`SELECT id, original_filename AS "originalFilename", file_size AS "fileSize",
                  file_category AS category, quarantined_at AS "quarantinedAt"
                FROM school_storage_quarantine WHERE school_id = ? AND restored_at IS NULL
                ORDER BY quarantined_at DESC`, [schoolId]),
            ]);
            const sharedFiles = new Set();
            for (const [otherSchoolId, filenames] of allSchoolUsage.filesBySchool) {
              if (otherSchoolId === schoolId) continue;
              for (const filename of filenames) sharedFiles.add(filename);
            }
            const canQuarantine = (file) => !sharedFiles.has(file.filename);
            return res.json({
              optimization: {
                ...storage.optimization,
                largestFiles: storage.optimization.largestFiles.map((file) => ({
                  ...file, canQuarantine: canQuarantine(file),
                })),
                duplicateFiles: storage.optimization.duplicateFiles.map((file) => ({
                  ...file, canQuarantine: file.isRedundantDuplicate && canQuarantine(file),
                })),
              },
              quarantinedFiles: quarantinedFiles[0],
              breakdown: storage.breakdown,
            });
          } catch (error) {
            console.error(`GET /api/platform-admin/storage/schools/${schoolId}/optimization failed:`, error);
            return res.status(503).json({ error: 'Unable to analyze storage optimization for this school.' });
          }
        });

        router.post('/storage/schools/:id/optimization/quarantine', async (req, res) => {
          const schoolId = Number(req.params.id);
          const filename = extractUploadFilename(`/uploads/${String(req.body?.filename || '')}`);
          const kind = String(req.body?.kind || '');
          if (!Number.isSafeInteger(schoolId) || schoolId < 1 || !filename
            || !['large', 'duplicate'].includes(kind)) {
            return res.status(400).json({ error: 'Choose a valid school and eligible optimization file.' });
          }

          let connection;
          let sourcePath;
          let destinationPath;
          let moved = false;
          try {
            const [[policy]] = await pool.query('SELECT included_categories AS "includedCategories" FROM school_storage_policies WHERE school_id = ?', [schoolId]);
            const categories = Array.isArray(policy?.includedCategories) ? policy.includedCategories : [...storageCategories];
            const tables = await getSchoolTableMetadata(pool);
            const schoolReferences = await getSchoolFileReferences(pool, schoolId, tables);
            if (!schoolReferences.includes(filename)) {
              return res.status(404).json({ error: 'This file is no longer referenced by the selected school.' });
            }
            const allSchoolUsage = await getAllSchoolUsage(pool, tables);
            const shared = [...allSchoolUsage.filesBySchool.entries()]
              .some(([otherSchoolId, filenames]) => otherSchoolId !== schoolId && filenames.has(filename));
            if (shared) {
              return res.status(409).json({ error: 'This file is referenced by another school and cannot be moved to quarantine.' });
            }
            const storage = await calculateSchoolStorage(pool, schoolId, uploadDirectory, categories, true);
            const isEligible = kind === 'large'
              ? storage.optimization.largestFiles.some((file) => file.filename === filename)
              : storage.optimization.duplicateFiles.some((file) => file.filename === filename && file.isRedundantDuplicate);
            if (!isEligible) {
              return res.status(409).json({ error: 'Refresh Storage Optimization and select a currently eligible file.' });
            }
            const [file] = await inspectReferencedFiles([filename], uploadDirectory, true);
            if (!file) return res.status(404).json({ error: 'The referenced upload file was not found on the server.' });
            sourcePath = path.resolve(uploadDirectory, filename);
            if (path.dirname(sourcePath) !== path.resolve(uploadDirectory)) {
              return res.status(400).json({ error: 'The selected upload path is invalid.' });
            }
            const fileStat = await fs.promises.lstat(sourcePath);
            if (!fileStat.isFile() || fileStat.isSymbolicLink()) {
              return res.status(409).json({ error: 'Only regular upload files can be moved to quarantine.' });
            }

            await fs.promises.mkdir(quarantineDirectory, { recursive: true });
            const quarantineFilename = `${crypto.randomUUID()}${path.extname(filename)}`;
            destinationPath = path.resolve(quarantineDirectory, quarantineFilename);
            if (path.dirname(destinationPath) !== path.resolve(quarantineDirectory)) {
              return res.status(400).json({ error: 'The quarantine destination is invalid.' });
            }

            connection = await pool.getConnection();
            await connection.beginTransaction();
            const [record] = await connection.query(`INSERT INTO school_storage_quarantine
              (school_id, original_filename, quarantine_filename, file_size, file_category, sha256, quarantined_by)
              VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`, [
              schoolId, filename, quarantineFilename, file.bytes, file.category, file.hash, req.user.sub,
            ]);
            await fs.promises.rename(sourcePath, destinationPath);
            moved = true;
            await audit(req, 'storage_file_quarantined', 'school_storage_file', record.insertId, schoolId, {
              filename, bytes: file.bytes, category: file.category, kind,
            }, connection);
            await connection.commit();
            lastStorageRefreshAt = 0;
            return res.status(201).json({ message: 'File moved to quarantine. School database records were preserved.' });
          } catch (error) {
            if (connection) {
              try { await connection.rollback(); } catch (rollbackError) {
                console.error('Unable to roll back storage file quarantine:', rollbackError);
              }
            }
            if (moved && sourcePath && destinationPath) {
              try { await fs.promises.rename(destinationPath, sourcePath); } catch (restoreError) {
                console.error('Unable to restore the upload after failed quarantine:', restoreError);
              }
            }
            if (error.code === '23505') {
              return res.status(409).json({ error: 'This file has already been moved to quarantine.' });
            }
            console.error(`POST /api/platform-admin/storage/schools/${schoolId}/optimization/quarantine failed:`, error);
            return res.status(503).json({ error: 'Unable to move this file to quarantine.' });
          } finally {
            connection?.release();
          }
        });

        router.post('/storage/schools/:id/optimization/quarantine/:recordId/restore', async (req, res) => {
          const schoolId = Number(req.params.id);
          const recordId = Number(req.params.recordId);
          if (!Number.isSafeInteger(schoolId) || schoolId < 1 || !Number.isSafeInteger(recordId) || recordId < 1) {
            return res.status(400).json({ error: 'Choose a valid school and quarantined file.' });
          }
          let connection;
          let restoredPath;
          let quarantinedPath;
          let copied = false;
          let sourceRemoved = false;
          try {
            connection = await pool.getConnection();
            await connection.beginTransaction();
            const [[record]] = await connection.query(`SELECT id, original_filename AS "originalFilename",
                quarantine_filename AS "quarantineFilename", file_size AS "fileSize", file_category AS category,
                sha256 FROM school_storage_quarantine
              WHERE id = ? AND school_id = ? AND restored_at IS NULL FOR UPDATE`, [recordId, schoolId]);
            if (!record) {
              await connection.rollback();
              return res.status(404).json({ error: 'Quarantined file not found.' });
            }
            const safeOriginal = extractUploadFilename(`/uploads/${record.originalFilename}`);
            const safeQuarantined = path.basename(record.quarantineFilename);
            if (safeOriginal !== record.originalFilename || safeQuarantined !== record.quarantineFilename) {
              await connection.rollback();
              return res.status(409).json({ error: 'The stored file path is invalid; contact platform support.' });
            }
            quarantinedPath = path.resolve(quarantineDirectory, safeQuarantined);
            restoredPath = path.resolve(uploadDirectory, safeOriginal);
            if (path.dirname(quarantinedPath) !== path.resolve(quarantineDirectory)
              || path.dirname(restoredPath) !== path.resolve(uploadDirectory)) {
              await connection.rollback();
              return res.status(409).json({ error: 'The stored file path is invalid; contact platform support.' });
            }
            const [file] = await inspectReferencedFiles([safeQuarantined], quarantineDirectory, true);
            if (!file || file.hash !== record.sha256 || file.bytes !== Number(record.fileSize)) {
              await connection.rollback();
              return res.status(409).json({ error: 'The quarantined file is missing or has changed; it cannot be restored safely.' });
            }
            try {
              await fs.promises.copyFile(quarantinedPath, restoredPath, fs.constants.COPYFILE_EXCL);
              copied = true;
            } catch (error) {
              if (error.code === 'EEXIST') {
                await connection.rollback();
                return res.status(409).json({ error: 'A file with the original name already exists. Rename or move it before restoring this file.' });
              }
              throw error;
            }
            await fs.promises.unlink(quarantinedPath);
            sourceRemoved = true;
            await connection.query(`UPDATE school_storage_quarantine SET restored_at = CURRENT_TIMESTAMP
              WHERE id = ? AND school_id = ?`, [recordId, schoolId]);
            await audit(req, 'storage_file_restored', 'school_storage_file', recordId, schoolId, {
              filename: safeOriginal,
            }, connection);
            await connection.commit();
            lastStorageRefreshAt = 0;
            return res.json({ message: 'File restored. School database records remain unchanged.' });
          } catch (error) {
            if (connection) {
              try { await connection.rollback(); } catch (rollbackError) {
                console.error('Unable to roll back storage file restore:', rollbackError);
              }
            }
            if (copied && restoredPath) {
              try {
                if (sourceRemoved && quarantinedPath) await fs.promises.rename(restoredPath, quarantinedPath);
                else await fs.promises.unlink(restoredPath);
              } catch (restoreError) {
                console.error('Unable to restore the quarantined file after failed database update:', restoreError);
              }
            }
            console.error(`POST /api/platform-admin/storage/schools/${schoolId}/optimization/quarantine/${recordId}/restore failed:`, error);
            return res.status(503).json({ error: 'Unable to restore this quarantined file.' });
          } finally {
            connection?.release();
          }
        });

        router.get('/storage/schools/:id/history', async (req, res) => {
          const schoolId = Number(req.params.id);
          if (!Number.isSafeInteger(schoolId) || schoolId < 1) return res.status(400).json({ error: 'A valid school id is required.' });
          const period = String(req.query.period || 'daily');
          const periods = {
            daily: { interval: "INTERVAL '30 days'", trunc: 'day' },
            weekly: { interval: "INTERVAL '12 weeks'", trunc: 'week' },
            monthly: { interval: "INTERVAL '12 months'", trunc: 'month' },
            yearly: { interval: "INTERVAL '5 years'", trunc: 'year' },
          };
          if (!periods[period]) return res.status(400).json({ error: 'Choose daily, weekly, monthly or yearly storage history.' });
          try {
            const selected = periods[period];
            const [rows] = await pool.query(`SELECT date_trunc('${selected.trunc}', snapshot_date)::DATE AS date,
                MAX(used_bytes)::BIGINT AS "usedBytes"
              FROM school_storage_snapshots WHERE school_id = ?
                AND snapshot_date >= CURRENT_DATE - ${selected.interval}
              GROUP BY date ORDER BY date`, [schoolId]);
            return res.json({ period, history: rows });
          } catch (error) {
            console.error(`GET /api/platform-admin/storage/schools/${schoolId}/history failed:`, error);
            return res.status(503).json({ error: 'Unable to load storage history.' });
          }
        });

        router.get('/storage/income', async (req, res) => {
          const period = String(req.query.period || 'monthly');
          const periods = {
            daily: "CURRENT_DATE - INTERVAL '30 days'",
            weekly: "CURRENT_DATE - INTERVAL '12 weeks'",
            monthly: "CURRENT_DATE - INTERVAL '12 months'",
            yearly: "CURRENT_DATE - INTERVAL '5 years'",
          };
          if (!periods[period]) return res.status(400).json({ error: 'Choose daily, weekly, monthly or yearly income history.' });
          try {
            const [received, due, schools] = await Promise.all([
              pool.query(`SELECT date_trunc('${period === 'daily' ? 'day' : period === 'weekly' ? 'week' : period === 'monthly' ? 'month' : 'year'}', paid_at)::DATE AS date,
                  COALESCE(SUM(amount), 0) AS amount
                FROM school_storage_payments WHERE paid_at >= ${periods[period]}
                GROUP BY date ORDER BY date`),
              pool.query(`SELECT date_trunc('${period === 'daily' ? 'day' : period === 'weekly' ? 'week' : period === 'monthly' ? 'month' : 'year'}', billing_period)::DATE AS date,
                  COALESCE(SUM(GREATEST(amount_due - amount_paid, 0)), 0) AS amountDue
                FROM school_storage_invoices WHERE billing_period >= ${periods[period]}
                GROUP BY date ORDER BY date`),
              pool.query(`SELECT school.id AS "schoolId", school.school_name AS "schoolName",
                  COALESCE(SUM(payment.amount), 0) AS "amountReceived",
                  COALESCE(MAX(invoice.amount_due - invoice.amount_paid), 0) AS "amountDue"
                FROM schools school
                LEFT JOIN school_storage_payments payment ON payment.school_id = school.id
                  AND payment.paid_at >= ${periods[period]}
                LEFT JOIN school_storage_invoices invoice ON invoice.school_id = school.id
                  AND invoice.billing_period = date_trunc('month', CURRENT_DATE)::DATE
                GROUP BY school.id, school.school_name
                ORDER BY "amountReceived" DESC, "amountDue" DESC LIMIT 20`),
            ]);
            const [[totals]] = await pool.query(`SELECT
                COALESCE(SUM(amount), 0) AS "amountReceived",
                COUNT(DISTINCT school_id) AS "payingSchools",
                (SELECT COALESCE(SUM(GREATEST(amount_due - amount_paid, 0)), 0)
                  FROM school_storage_invoices WHERE billing_period >= ${periods[period]}) AS "amountDue"
              FROM school_storage_payments WHERE paid_at >= ${periods[period]}`);
            return res.json({
              period,
              received: received[0],
              outstanding: due[0],
              schools: schools[0],
              totals,
            });
          } catch (error) {
            console.error('GET /api/platform-admin/storage/income failed:', error);
            return res.status(503).json({ error: 'Unable to load storage billing and income.' });
          }
        });

        router.get('/storage/payments', async (req, res) => {
          const { page, pageSize, offset } = pagination(req);
          const search = String(req.query.search || '').trim().slice(0, 120);
          const values = [];
          let where = 'WHERE TRUE';
          if (search) {
            where += ' AND (school.school_name ILIKE ? OR payment.payment_reference ILIKE ?)';
            values.push(`%${search}%`, `%${search}%`);
          }
          try {
            const [payments, count] = await Promise.all([
              pool.query(`SELECT payment.id, payment.school_id AS "schoolId",
                  school.school_name AS "schoolName", payment.invoice_id AS "invoiceId",
                  payment.amount, payment.payment_reference AS reference,
                  payment.paid_at AS "paidAt", payment.mobile_payment_id AS "mobilePaymentId",
                  transaction.phone_number AS "phoneNumber",
                  transaction.provider_transaction_id AS "providerTransactionId"
                FROM school_storage_payments payment
                JOIN schools school ON school.id = payment.school_id
                LEFT JOIN mobile_payment_transactions transaction ON transaction.id = payment.mobile_payment_id
                ${where}
                ORDER BY payment.paid_at DESC LIMIT ? OFFSET ?`,
              [...values, pageSize, offset]),
              pool.query(`SELECT COUNT(*) AS total FROM school_storage_payments payment
                JOIN schools school ON school.id = payment.school_id ${where}`, values),
            ]);
            return res.json({ payments: payments[0], total: Number(count[0][0].total), page, pageSize });
          } catch (error) {
            console.error('GET /api/platform-admin/storage/payments failed:', error);
            return res.status(503).json({ error: 'Unable to load storage payment records.' });
          }
        });

              router.put('/storage/schools/:id/policy', async (req, res) => {
                const schoolId = Number(req.params.id);
                const limitGb = Number(req.body?.limitGb);
                const pricePerGb = Number(req.body?.pricePerGb);
                const isActive = req.body?.isActive !== false;
          if (!Number.isSafeInteger(schoolId) || schoolId < 1
            || !Number.isFinite(limitGb) || limitGb <= 0 || limitGb > 1_000_000
            || !Number.isFinite(pricePerGb) || pricePerGb < 0 || pricePerGb > 1_000_000_000) {
            return res.status(400).json({ error: 'Enter a valid storage limit and per-GB price.' });
          }
          try {
            const [[school]] = await pool.query('SELECT id FROM schools WHERE id = ?', [schoolId]);
            if (!school) return res.status(404).json({ error: 'School not found.' });
            const includedCategories = await getIncludedStorageCategories();
            const limitBytes = Math.round(limitGb * BYTES_PER_GB);
            await pool.query(`INSERT INTO school_storage_policies
                (school_id, limit_bytes, price_per_gb, included_categories, is_active, updated_by, updated_at)
              VALUES (?, ?, ?, ?::jsonb, ?, ?, CURRENT_TIMESTAMP)
              ON CONFLICT (school_id) DO UPDATE SET limit_bytes = EXCLUDED.limit_bytes,
                price_per_gb = EXCLUDED.price_per_gb, included_categories = EXCLUDED.included_categories,
                is_active = EXCLUDED.is_active, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP`,
            [schoolId, limitBytes, pricePerGb, JSON.stringify(includedCategories), isActive, req.user.sub]);
            await audit(req, 'storage_policy_updated', 'school_storage_policy', schoolId, schoolId, {
              limitGb, pricePerGb, includedCategories, isActive,
            });
            lastStorageRefreshAt = 0;
            await refreshStorageSnapshots();
            return res.json({ message: 'Storage limit, pricing and monitoring status saved.', limitBytes, limitGb, pricePerGb, includedCategories, isActive });
          } catch (error) {
            console.error(`PUT /api/platform-admin/storage/schools/${schoolId}/policy failed:`, error);
            return res.status(503).json({ error: 'Unable to save the school storage policy.' });
          }
        });

        router.post('/storage/invoices/:id/payments', async (req, res) => {
          const invoiceId = Number(req.params.id);
          const amount = Number(req.body?.amount);
          const reference = String(req.body?.reference || '').trim();
          if (!Number.isSafeInteger(invoiceId) || invoiceId < 1
            || !Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000_000
            || reference.length > 180) {
            return res.status(400).json({ error: 'Enter a valid invoice, positive payment amount and payment reference.' });
          }
          const connection = await pool.getConnection();
          try {
            await connection.beginTransaction();
            const [[invoice]] = await connection.query(`SELECT id, school_id AS "schoolId",
                amount_due AS "amountDue", amount_paid AS "amountPaid"
              FROM school_storage_invoices WHERE id = ? FOR UPDATE`, [invoiceId]);
            if (!invoice) {
              await connection.rollback();
              return res.status(404).json({ error: 'Storage invoice not found.' });
            }
            const remaining = Math.max(0, Number(invoice.amountDue) - Number(invoice.amountPaid));
            if (amount > remaining + 0.005) {
              await connection.rollback();
              return res.status(400).json({ error: `Payment exceeds the outstanding balance of ${formatNumber(remaining)} RWF.` });
            }
            const paymentReference = reference || null;
            await connection.query(`INSERT INTO school_storage_payments
              (invoice_id, school_id, amount, payment_reference, recorded_by)
              VALUES (?, ?, ?, ?, ?)`, [invoiceId, invoice.schoolId, amount, paymentReference, req.user.sub]);
            await connection.query(`UPDATE school_storage_invoices SET amount_paid = amount_paid + ?,
                payment_status = CASE WHEN amount_paid + ? >= amount_due THEN 'paid' ELSE 'partial' END,
                payment_reference = COALESCE(?, payment_reference),
                paid_at = CURRENT_TIMESTAMP, updated_by = ?, updated_at = CURRENT_TIMESTAMP
              WHERE id = ?`, [amount, amount, paymentReference, req.user.sub, invoiceId]);
            await audit(req, 'storage_payment_recorded', 'school_storage_invoice', invoiceId, invoice.schoolId, {
              amount, reference: paymentReference,
            });
            await connection.commit();
            return res.status(201).json({ message: 'Storage payment recorded.', amount, remaining: Math.max(0, remaining - amount) });
          } catch (error) {
            try { await connection.rollback(); } catch (rollbackError) {
              console.error('Unable to roll back storage payment:', rollbackError);
            }
            console.error(`POST /api/platform-admin/storage/invoices/${invoiceId}/payments failed:`, error);
            return res.status(503).json({ error: 'Unable to record this storage payment.' });
          } finally {
            connection.release();
          }
  });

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

  router.get('/academic-years', async (_req, res) => {
    try {
      const [rows] = await pool.query(`SELECT y.id, y.name, y.start_date AS "startDate", y.end_date AS "endDate",
        y.status, y.is_current AS "isCurrent", y.created_at AS "createdAt",
        COALESCE(json_agg(json_build_object(
          'id', t.id, 'termNumber', t.term_number, 'name', t.name,
          'startDate', t.start_date, 'endDate', t.end_date, 'status', t.status
        ) ORDER BY t.term_number) FILTER (WHERE t.id IS NOT NULL), '[]'::json) AS terms
        FROM academic_years y
        LEFT JOIN academic_year_terms t ON t.academic_year_id = y.id
        GROUP BY y.id
        ORDER BY y.start_date DESC, y.id DESC`);
      return res.json({ years: rows });
    } catch (error) {
      console.error('GET /api/platform-admin/academic-years failed:', error);
      return res.status(503).json({ error: 'Unable to load academic years.' });
    }
  });

  router.post('/academic-years', async (req, res) => {
    const result = validateAcademicYearPayload(req.body);
    if (result.error) return res.status(400).json({ error: result.error });
    const year = result.value;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [existing] = await connection.query('SELECT id FROM academic_years WHERE LOWER(name) = LOWER(?) LIMIT 1', [year.name]);
      if (existing.length) {
        await connection.rollback();
        return res.status(409).json({ error: 'That academic year already exists.' });
      }
      const [[currentYear]] = await connection.query('SELECT id FROM academic_years WHERE is_current = TRUE LIMIT 1');
      if (currentYear) {
        await connection.rollback();
        return res.status(409).json({ error: 'Close and archive the current academic year before creating its successor.' });
      }
      const [created] = await connection.query(`INSERT INTO academic_years
        (name, start_date, end_date, status, is_current, created_by)
        VALUES (?, ?, ?, ?, ?, ?)`,
      [year.name, year.startDate, year.endDate, year.setCurrent ? 'active' : 'planning', year.setCurrent, req.user.sub]);
      for (let index = 0; index < year.terms.length; index += 1) {
        const term = year.terms[index];
        await connection.query(`INSERT INTO academic_year_terms
          (academic_year_id, term_number, name, start_date, end_date, status)
          VALUES (?, ?, ?, ?, ?, 'upcoming')`,
        [created.insertId, index + 1, term.name, term.startDate, term.endDate]);
      }
      await audit(req, year.setCurrent ? 'academic_year_created_and_activated' : 'academic_year_created',
        'academic_year', created.insertId, null, { name: year.name, setCurrent: year.setCurrent }, connection);
      await connection.commit();
      return res.status(201).json({ id: created.insertId, message: year.setCurrent
        ? 'Academic year created and set as the current system year.'
        : 'Academic year created.' });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23505') return res.status(409).json({ error: 'That academic year already exists.' });
      console.error('POST /api/platform-admin/academic-years failed:', error);
      return res.status(503).json({ error: 'Unable to create the academic year.' });
    } finally {
      connection.release();
    }
  });

  router.post('/academic-years/:id/set-current', async (req, res) => {
    const yearId = Number(req.params.id);
    if (!Number.isSafeInteger(yearId) || yearId < 1) return res.status(400).json({ error: 'A valid academic year is required.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[year]] = await connection.query('SELECT id, name, status FROM academic_years WHERE id = ? LIMIT 1', [yearId]);
      if (!year) {
        await connection.rollback();
        return res.status(404).json({ error: 'Academic year not found.' });
      }
      if (year.status === 'closed') {
        await connection.rollback();
        return res.status(409).json({ error: 'A closed academic year cannot be made current.' });
      }
      const [[currentYear]] = await connection.query('SELECT id FROM academic_years WHERE is_current = TRUE LIMIT 1');
      if (currentYear && Number(currentYear.id) !== yearId) {
        await connection.rollback();
        return res.status(409).json({ error: 'Close and archive the current academic year before switching years.' });
      }
      await connection.query(`UPDATE academic_years
        SET is_current = TRUE, status = 'active'
        WHERE id = ?`, [yearId]);
      await audit(req, 'academic_year_set_current', 'academic_year', yearId, null, { name: year.name }, connection);
      await connection.commit();
      return res.json({ message: `${year.name} is now the current system academic year.` });
    } catch (error) {
      await connection.rollback();
      console.error('POST /api/platform-admin/academic-years/:id/set-current failed:', error);
      return res.status(503).json({ error: 'Unable to set the current academic year.' });
    } finally {
      connection.release();
    }
  });

  router.post('/academic-years/:yearId/terms/:termId/end', async (req, res) => {
    const yearId = Number(req.params.yearId);
    const termId = Number(req.params.termId);
    if (!Number.isSafeInteger(yearId) || !Number.isSafeInteger(termId)) {
      return res.status(400).json({ error: 'Valid academic year and term ids are required.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[year]] = await connection.query(
        'SELECT id, status, is_current FROM academic_years WHERE id = ? LIMIT 1',
        [yearId],
      );
      if (!year) {
        await connection.rollback();
        return res.status(404).json({ error: 'Academic year not found.' });
      }
      if (year.status !== 'active' || !year.is_current) {
        await connection.rollback();
        return res.status(409).json({ error: 'Only terms in the current active system year can be ended.' });
      }
      const [[term]] = await connection.query(
        'SELECT id, term_number, status FROM academic_year_terms WHERE id = ? AND academic_year_id = ? LIMIT 1',
        [termId, yearId],
      );
      if (!term || term.status === 'ended') {
        await connection.rollback();
        return res.status(404).json({ error: 'Academic term not found or already ended.' });
      }
      const [[termCount]] = await connection.query(
        'SELECT COUNT(*) AS total FROM academic_year_terms WHERE academic_year_id = ?',
        [yearId],
      );
      if (Number(termCount?.total || 0) !== 3) {
        await connection.rollback();
        return res.status(409).json({ error: 'Configure all three academic terms before ending a term.' });
      }
      const [[nextTerm]] = await connection.query(
        "SELECT MIN(term_number) AS term_number FROM academic_year_terms WHERE academic_year_id = ? AND status <> 'ended'",
        [yearId],
      );
      if (Number(term.term_number) !== Number(nextTerm?.term_number)) {
        await connection.rollback();
        return res.status(409).json({ error: 'End academic terms in order, starting with Term 1.' });
      }
      const [result] = await connection.query(`UPDATE academic_year_terms
        SET status = 'ended' WHERE id = ? AND academic_year_id = ? AND status <> 'ended'`, [termId, yearId]);
      if (!result.affectedRows) {
        await connection.rollback();
        return res.status(404).json({ error: 'Academic term not found or already ended.' });
      }
      await audit(req, 'academic_term_ended', 'academic_year_term', termId, null, { academicYearId: yearId }, connection);
      await connection.commit();
      return res.json({ message: 'Academic term ended system-wide.' });
    } catch (error) {
      await connection.rollback();
      console.error('POST /api/platform-admin/academic-years/:yearId/terms/:termId/end failed:', error);
      return res.status(503).json({ error: 'Unable to end this academic term.' });
    } finally {
      connection.release();
    }
  });

  router.post('/academic-years/:id/terms/end-all', async (_req, res) => {
    return res.status(409).json({ error: 'End system terms individually in order, starting with Term 1.' });
  });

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

  router.get('/sdms/overview', async (_req, res) => {
    try {
      const [categories, schoolsByCategoryCount, studentsByCategory, schoolsByClassCount, totalSchools] = await Promise.all([
        pool.query(`SELECT d.category_code AS "categoryCode", d.category_name AS "categoryName",
          COUNT(DISTINCT d.school_id) FILTER (WHERE c.is_active = TRUE AND d.status = 'active') AS schools,
          COUNT(DISTINCT c.id) FILTER (WHERE c.is_active = TRUE AND d.status = 'active') AS classes,
          COUNT(DISTINCT student.id) FILTER (WHERE c.is_active = TRUE AND d.status = 'active') AS students
          FROM sdms d
          LEFT JOIN classes c ON c.id = d.class_id
          LEFT JOIN students student ON student.school_id = c.school_id AND student.class_name = c.name
          WHERE d.entry_type = 'class' AND d.category_code <> 'other'
          GROUP BY d.category_code, d.category_name
          ORDER BY schools DESC, students DESC, d.category_name`),
        pool.query(`SELECT COUNT(DISTINCT d.category_code) FILTER (WHERE c.id IS NOT NULL) AS "categoryCount", s.id AS "schoolId",
          s.school_name AS "schoolName"
          FROM schools s LEFT JOIN sdms d ON d.school_id = s.id AND d.entry_type = 'class'
            AND d.category_code <> 'other' AND d.status = 'active'
          LEFT JOIN classes c ON c.id = d.class_id AND c.is_active = TRUE
          WHERE s.status IN ('active', 'approved', 'pending')
          GROUP BY s.id, s.school_name
          ORDER BY "categoryCount" DESC, s.school_name LIMIT 10`),
        pool.query(`SELECT d.category_code AS "categoryCode", d.category_name AS "categoryName",
          COUNT(DISTINCT student.id) AS students
          FROM sdms d
          JOIN classes c ON c.id = d.class_id AND c.is_active = TRUE
          JOIN students student ON student.school_id = c.school_id AND student.class_name = c.name
          WHERE d.entry_type = 'class' AND d.status = 'active' AND d.category_code <> 'other'
          GROUP BY d.category_code, d.category_name
          ORDER BY students DESC, d.category_name`),
        pool.query(`SELECT s.id AS "schoolId", s.school_name AS "schoolName",
          COUNT(DISTINCT c.id) FILTER (WHERE c.is_active = TRUE AND d.status = 'active') AS classes
          FROM schools s
          LEFT JOIN sdms d ON d.school_id = s.id AND d.entry_type = 'class'
          LEFT JOIN classes c ON c.id = d.class_id
          WHERE s.status IN ('active', 'approved', 'pending')
          GROUP BY s.id, s.school_name
          ORDER BY classes DESC, s.school_name LIMIT 10`),
        pool.query("SELECT COUNT(*) AS total FROM schools WHERE status IN ('active', 'approved', 'pending')"),
      ]);
      return res.json({
        totalSchools: Number(totalSchools[0][0].total),
        categories: categories[0],
        schoolsByCategoryCount: schoolsByCategoryCount[0],
        studentsByCategory: studentsByCategory[0],
        schoolsByClassCount: schoolsByClassCount[0],
      });
    } catch (error) {
      console.error('GET /api/platform-admin/sdms/overview failed:', error);
      return res.status(503).json({ error: 'Unable to load SDMS platform statistics.' });
    }
  });

  router.get('/sdms/schools', async (req, res) => {
    const search = String(req.query.search || '').trim().slice(0, 120);
    const { page, pageSize, offset } = pagination(req);
    const values = [];
    let where = "WHERE s.status IN ('active', 'approved', 'pending')";
    if (search) {
      where += ' AND (s.school_name ILIKE ? OR s.school_code ILIKE ? OR s.email ILIKE ?)';
      values.push(...Array(3).fill(`%${search}%`));
    }
    try {
      const [schools, counts] = await Promise.all([
        pool.query(`SELECT s.id, s.public_school_id AS "publicSchoolId", s.school_name AS "schoolName",
          s.school_code AS "schoolCode", s.email, s.district, s.province, s.status,
          COUNT(DISTINCT d.category_code) FILTER (WHERE d.entry_type = 'class'
            AND d.category_code <> 'other' AND d.status = 'active' AND c.is_active = TRUE) AS categories,
          COUNT(DISTINCT c.id) FILTER (WHERE c.is_active = TRUE AND d.status = 'active') AS classes,
          COUNT(DISTINCT student.id) FILTER (WHERE c.is_active = TRUE AND d.status = 'active') AS students
          FROM schools s
          LEFT JOIN sdms d ON d.school_id = s.id AND d.entry_type = 'class'
          LEFT JOIN classes c ON c.id = d.class_id
          LEFT JOIN students student ON student.school_id = c.school_id AND student.class_name = c.name
          ${where}
          GROUP BY s.id, s.public_school_id, s.school_name, s.school_code, s.email, s.district, s.province, s.status
          ORDER BY s.school_name LIMIT ? OFFSET ?`, [...values, pageSize, offset]),
        pool.query(`SELECT COUNT(*) AS total FROM schools s ${where}`, values),
      ]);
      return res.json({ schools: schools[0], total: Number(counts[0][0].total), page, pageSize });
    } catch (error) {
      console.error('GET /api/platform-admin/sdms/schools failed:', error);
      return res.status(503).json({ error: 'Unable to load schools for SDMS management.' });
    }
  });

  router.get('/sdms/schools/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'A valid school id is required.' });
    try {
      const [[school]] = await pool.query(`SELECT id, public_school_id AS "publicSchoolId", school_name AS "schoolName",
        school_code AS "schoolCode", school_type AS "schoolType", education_levels AS "educationLevels",
        status FROM schools WHERE id = ? AND status IN ('active', 'approved', 'pending')`, [id]);
      if (!school) return res.status(404).json({ error: 'School not found.' });
      const [[structure]] = await pool.query(`SELECT school_type AS "schoolType", configuration
        FROM sdms WHERE school_id = ? AND entry_type = 'school' LIMIT 1`, [id]);
      const [classes] = await pool.query(`SELECT c.id, c.name, c.academic_year AS "academicYear",
        c.is_active AS "isActive", d.id AS "sdmsId", d.category_code AS "categoryCode",
        d.category_name AS "categoryName", d.program_code AS "programCode",
        d.program_name AS "programName", d.level_code AS "levelCode", d.base_class AS "baseClass",
        d.suffix, d.status AS "sdmsStatus", COUNT(DISTINCT student.id) AS students,
        ARRAY_REMOVE(ARRAY_AGG(DISTINCT subject.name), NULL) AS subjects
        FROM classes c
        LEFT JOIN sdms d ON d.class_id = c.id AND d.entry_type = 'class'
        LEFT JOIN students student ON student.school_id = c.school_id AND student.class_name = c.name
        LEFT JOIN class_subjects class_subject ON class_subject.class_id = c.id
        LEFT JOIN subjects subject ON subject.id = class_subject.subject_id
        WHERE c.school_id = ?
        GROUP BY c.id, d.id, d.category_code, d.category_name, d.program_code,
          d.program_name, d.level_code, d.base_class, d.suffix, d.status
        ORDER BY d.category_name, d.program_name, d.base_class, d.suffix, c.name`, [id]);
      return res.json({ school, configuration: structure?.configuration || null, classes });
    } catch (error) {
      console.error(`GET /api/platform-admin/sdms/schools/${id} failed:`, error);
      return res.status(503).json({ error: 'Unable to load this school SDMS workspace.' });
    }
  });

  router.get('/sdms/categories', async (_req, res) => {
    try {
      const [categories] = await pool.query(`SELECT category_code AS "categoryCode",
        category_name AS "categoryName", is_active AS "isActive"
        FROM sdms_category_catalog ORDER BY is_active DESC, category_name`);
      return res.json({ categories });
    } catch (error) {
      console.error('GET /api/platform-admin/sdms/categories failed:', error);
      return res.status(503).json({ error: 'Unable to load SDMS categories.' });
    }
  });

  router.post('/sdms/categories', async (req, res) => {
    const categoryName = String(req.body?.categoryName || '').trim();
    const categoryCode = String(req.body?.categoryCode || categoryName)
      .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
    if (!categoryName || categoryName.length > 100) {
      return res.status(400).json({ error: 'Enter a category name of 1 to 100 characters.' });
    }
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(categoryCode) || categoryCode === 'other') {
      return res.status(400).json({ error: 'Use a category name that produces a valid, non-reserved category code.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query(`INSERT INTO sdms_category_catalog (category_code, category_name)
        VALUES (?, ?) RETURNING category_code`, [categoryCode, categoryName]);
      await audit(req, 'sdms_category_created', 'sdms_category', categoryCode, null, { categoryName }, connection);
      await connection.commit();
      return res.status(201).json({ category: { categoryCode, categoryName, isActive: true } });
    } catch (error) {
      try { await connection.rollback(); } catch (rollbackError) {
        console.error('Unable to roll back SDMS category creation:', rollbackError);
      }
      if (error.code === '23505') {
        return res.status(409).json({ error: 'A category with this name or code already exists.' });
      }
      console.error('POST /api/platform-admin/sdms/categories failed:', error);
      return res.status(503).json({ error: 'Unable to create the SDMS category.' });
    } finally {
      connection.release();
    }
  });

  router.put('/sdms/categories/:code', async (req, res) => {
    const categoryCode = String(req.params.code || '').trim();
    const categoryName = String(req.body?.categoryName || '').trim();
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(categoryCode)) {
      return res.status(400).json({ error: 'A valid category is required.' });
    }
    if (!categoryName || categoryName.length > 100) {
      return res.status(400).json({ error: 'Enter a category name of 1 to 100 characters.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[category]] = await connection.query(`SELECT category_name AS "categoryName"
        FROM sdms_category_catalog WHERE category_code = ? FOR UPDATE`, [categoryCode]);
      if (!category) {
        await connection.rollback();
        return res.status(404).json({ error: 'SDMS category not found.' });
      }
      await connection.query(`UPDATE sdms_category_catalog
        SET category_name = ?, updated_at = CURRENT_TIMESTAMP
        WHERE category_code = ?`, [categoryName, categoryCode]);
      await connection.query(`UPDATE sdms SET category_name = ?, updated_at = CURRENT_TIMESTAMP
        WHERE entry_type = 'class' AND category_code = ?`, [categoryName, categoryCode]);
      await audit(req, 'sdms_category_renamed', 'sdms_category', categoryCode, null, {
        previousName: category.categoryName, categoryName,
      }, connection);
      await connection.commit();
      return res.json({ category: { categoryCode, categoryName } });
    } catch (error) {
      try { await connection.rollback(); } catch (rollbackError) {
        console.error('Unable to roll back SDMS category rename:', rollbackError);
      }
      if (error.code === '23505') {
        return res.status(409).json({ error: 'A category with this name already exists.' });
      }
      console.error(`PUT /api/platform-admin/sdms/categories/${categoryCode} failed:`, error);
      return res.status(503).json({ error: 'Unable to rename the SDMS category.' });
    } finally {
      connection.release();
    }
  });

  router.patch('/sdms/categories/:code', async (req, res) => {
    const categoryCode = String(req.params.code || '').trim();
    const isActive = req.body?.isActive;
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(categoryCode) || typeof isActive !== 'boolean') {
      return res.status(400).json({ error: 'A valid category and active status are required.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[category]] = await connection.query(`SELECT category_name AS "categoryName"
        FROM sdms_category_catalog WHERE category_code = ? FOR UPDATE`, [categoryCode]);
      if (!category) {
        await connection.rollback();
        return res.status(404).json({ error: 'SDMS category not found.' });
      }
      await connection.query(`UPDATE sdms_category_catalog
        SET is_active = ?, updated_at = CURRENT_TIMESTAMP
        WHERE category_code = ?`, [isActive, categoryCode]);
      let archivedClasses = 0;
      if (!isActive) {
        const [result] = await connection.query(`UPDATE classes c SET is_active = FALSE
          FROM sdms d
          WHERE d.class_id = c.id AND d.entry_type = 'class'
            AND d.category_code = ? AND c.is_active = TRUE`, [categoryCode]);
        archivedClasses = result.affectedRows;
      }
      await audit(req, isActive ? 'sdms_category_restored' : 'sdms_category_archived', 'sdms_category', categoryCode, null, {
        isActive, archivedClasses,
      }, connection);
      await connection.commit();
      return res.json({
        message: isActive ? 'Category restored.' : 'Category archived.',
        archivedClasses,
      });
    } catch (error) {
      try { await connection.rollback(); } catch (rollbackError) {
        console.error('Unable to roll back SDMS category update:', rollbackError);
      }
      console.error(`PATCH /api/platform-admin/sdms/categories/${categoryCode} failed:`, error);
      return res.status(503).json({ error: 'Unable to update the SDMS category.' });
    } finally {
      connection.release();
    }
  });

  router.post('/sdms/schools/:id/classes', async (req, res) => {
    const schoolId = Number(req.params.id);
    const className = String(req.body?.className || '').trim();
    const categoryCode = String(req.body?.categoryCode || '').trim();
    const programCode = String(req.body?.programCode || '').trim();
    const programName = String(req.body?.programName || '').trim();
    const levelCode = String(req.body?.levelCode || '').trim();
    if (!Number.isSafeInteger(schoolId) || schoolId < 1) return res.status(400).json({ error: 'A valid school id is required.' });
    if (!className || className.length > 80) return res.status(400).json({ error: 'Enter a class name of 1 to 80 characters.' });
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(categoryCode)) return res.status(400).json({ error: 'Choose a valid SDMS category.' });
    if (programCode.length > 40 || programName.length > 180 || levelCode.length > 20) {
      return res.status(400).json({ error: 'Program or level information is too long.' });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[school]] = await connection.query(`SELECT id FROM schools
        WHERE id = ? AND status IN ('active', 'approved', 'pending')`, [schoolId]);
      if (!school) {
        await connection.rollback();
        return res.status(404).json({ error: 'School not found.' });
      }
      const [[category]] = await connection.query(`SELECT category_code AS "categoryCode",
        category_name AS "categoryName" FROM sdms_category_catalog
        WHERE category_code = ? AND is_active = TRUE FOR SHARE`, [categoryCode]);
      if (!category) {
        await connection.rollback();
        return res.status(409).json({ error: 'This category is inactive. Restore it before adding classes.' });
      }
      const [[currentYear]] = await connection.query(`SELECT name FROM academic_years
        WHERE status = 'active' AND is_current = TRUE ORDER BY start_date DESC LIMIT 1`);
      if (!currentYear) {
        await connection.rollback();
        return res.status(409).json({ error: 'Configure the current academic year before adding classes.' });
      }
      const [[existing]] = await connection.query(`SELECT id, is_active AS "isActive"
        FROM classes WHERE school_id = ? AND LOWER(name) = LOWER(?) LIMIT 1 FOR UPDATE`, [schoolId, className]);
      if (existing?.isActive) {
        await connection.rollback();
        return res.status(409).json({ error: 'A class with this name already exists in this school.' });
      }

      let classId = existing?.id;
      if (existing) {
        await connection.query(`UPDATE classes SET is_active = TRUE, academic_year = ? WHERE id = ?`, [currentYear.name, classId]);
      } else {
        const [created] = await connection.query(`INSERT INTO classes (name, academic_year, school_id, is_active)
          VALUES (?, ?, ?, TRUE)`, [className, currentYear.name, schoolId]);
        classId = created.insertId;
      }
      const [[existingSdms]] = await connection.query(`SELECT id FROM sdms
        WHERE class_id = ? AND entry_type = 'class' LIMIT 1`, [classId]);
      if (existingSdms) {
        await connection.query(`UPDATE sdms SET category_code = ?, category_name = ?, program_code = ?,
          program_name = ?, level_code = ?, class_name = ?, base_class = ?, status = 'active',
          updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [
          category.categoryCode, category.categoryName, programCode || null, programName || null,
          levelCode || null, className, className, existingSdms.id,
        ]);
      } else {
        await connection.query(`INSERT INTO sdms (school_id, entry_type, category_code, category_name,
          program_code, program_name, level_code, class_id, class_name, base_class, status)
          VALUES (?, 'class', ?, ?, ?, ?, ?, ?, ?, ?, 'active')`, [
          schoolId, category.categoryCode, category.categoryName, programCode || null,
          programName || null, levelCode || null, classId, className, className,
        ]);
      }
      await audit(req, 'sdms_class_added', 'class', classId, schoolId, {
        className, categoryCode, programCode: programCode || null, levelCode: levelCode || null,
        restored: Boolean(existing),
      }, connection);
      await connection.commit();
      return res.status(existing ? 200 : 201).json({
        message: existing ? 'Archived class restored.' : 'Class added to the school.',
        class: { id: classId, className, categoryCode, categoryName: category.categoryName, programCode: programCode || null, programName: programName || null, levelCode: levelCode || null, isActive: true },
      });
    } catch (error) {
      try { await connection.rollback(); } catch (rollbackError) {
        console.error('Unable to roll back SDMS class creation:', rollbackError);
      }
      if (error.code === '23505') return res.status(409).json({ error: 'A class with this name already exists in this school.' });
      console.error(`POST /api/platform-admin/sdms/schools/${schoolId}/classes failed:`, error);
      return res.status(503).json({ error: 'Unable to add this class.' });
    } finally {
      connection.release();
    }
  });

  router.patch('/sdms/schools/:id/classes/:classId', async (req, res) => {
    const schoolId = Number(req.params.id);
    const classId = Number(req.params.classId);
    const isActive = req.body?.isActive;
    if (!Number.isSafeInteger(schoolId) || schoolId < 1 || !Number.isSafeInteger(classId) || classId < 1 || typeof isActive !== 'boolean') {
      return res.status(400).json({ error: 'A valid school, class, and active status are required.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[classRecord]] = await connection.query(`SELECT c.id, c.name,
        d.category_code AS "categoryCode", d.category_name AS "categoryName"
        FROM classes c LEFT JOIN sdms d ON d.class_id = c.id AND d.entry_type = 'class'
        WHERE c.id = ? AND c.school_id = ? LIMIT 1 FOR UPDATE OF c`, [classId, schoolId]);
      if (!classRecord) {
        await connection.rollback();
        return res.status(404).json({ error: 'Class not found in this school.' });
      }
      if (isActive) {
        const [[category]] = await connection.query(`SELECT is_active AS "isActive"
          FROM sdms_category_catalog WHERE category_code = ? FOR SHARE`, [classRecord.categoryCode]);
        if (!category?.isActive) {
          await connection.rollback();
          return res.status(409).json({ error: 'Restore this category before restoring its class.' });
        }
      }
      await connection.query(`UPDATE classes SET is_active = ? WHERE id = ? AND school_id = ?`, [isActive, classId, schoolId]);
      await audit(req, isActive ? 'sdms_class_restored' : 'sdms_class_archived', 'class', classId, schoolId, {
        className: classRecord.name, categoryCode: classRecord.categoryCode, isActive,
      }, connection);
      await connection.commit();
      return res.json({ message: isActive ? 'Class restored.' : 'Class archived.' });
    } catch (error) {
      try { await connection.rollback(); } catch (rollbackError) {
        console.error('Unable to roll back SDMS class update:', rollbackError);
      }
      console.error(`PATCH /api/platform-admin/sdms/schools/${schoolId}/classes/${classId} failed:`, error);
      return res.status(503).json({ error: 'Unable to update this class.' });
    } finally {
      connection.release();
    }
  });

  router.put('/sdms/schools/:id/classes/:classId', async (req, res) => {
    const schoolId = Number(req.params.id);
    const classId = Number(req.params.classId);
    const className = String(req.body?.className || '').trim();
    const categoryCode = String(req.body?.categoryCode || '').trim();
    const programCode = String(req.body?.programCode || '').trim();
    const programName = String(req.body?.programName || '').trim();
    const levelCode = String(req.body?.levelCode || '').trim();
    if (!Number.isSafeInteger(schoolId) || schoolId < 1 || !Number.isSafeInteger(classId) || classId < 1) {
      return res.status(400).json({ error: 'A valid school and class are required.' });
    }
    if (!className || className.length > 80) {
      return res.status(400).json({ error: 'Enter a class name of 1 to 80 characters.' });
    }
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(categoryCode)) {
      return res.status(400).json({ error: 'Choose a valid SDMS category.' });
    }
    if (programCode.length > 40 || programName.length > 180 || levelCode.length > 20) {
      return res.status(400).json({ error: 'Program or level information is too long.' });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[classRecord]] = await connection.query(`SELECT id, name, is_active AS "isActive"
        FROM classes WHERE id = ? AND school_id = ? FOR UPDATE`, [classId, schoolId]);
      if (!classRecord) {
        await connection.rollback();
        return res.status(404).json({ error: 'Class not found in this school.' });
      }
      const [[category]] = await connection.query(`SELECT category_code AS "categoryCode",
        category_name AS "categoryName" FROM sdms_category_catalog
        WHERE category_code = ? AND is_active = TRUE FOR SHARE`, [categoryCode]);
      if (!category) {
        await connection.rollback();
        return res.status(409).json({ error: 'Choose an active category before saving this class.' });
      }
      const [[duplicate]] = await connection.query(`SELECT id FROM classes
        WHERE school_id = ? AND LOWER(name) = LOWER(?) AND id <> ? LIMIT 1`, [schoolId, className, classId]);
      if (duplicate) {
        await connection.rollback();
        return res.status(409).json({ error: 'A class with this name already exists in this school.' });
      }

      await connection.query(`UPDATE classes SET name = ? WHERE id = ? AND school_id = ?`, [className, classId, schoolId]);
      if (classRecord.name !== className) {
        await connection.query(`UPDATE students SET class_name = ?
          WHERE school_id = ? AND class_name = ?`, [className, schoolId, classRecord.name]);
      }
      await connection.query(`UPDATE sdms SET category_code = ?, category_name = ?, program_code = ?,
        program_name = ?, level_code = ?, class_name = ?,
        base_class = CASE WHEN base_class = ? THEN ? ELSE base_class END,
        updated_at = CURRENT_TIMESTAMP WHERE class_id = ? AND entry_type = 'class'`, [
        category.categoryCode, category.categoryName, programCode || null, programName || null,
        levelCode || null, className, classRecord.name, className, classId,
      ]);
      await audit(req, 'sdms_class_edited', 'class', classId, schoolId, {
        previousClassName: classRecord.name, className, categoryCode,
        programCode: programCode || null, programName: programName || null, levelCode: levelCode || null,
      }, connection);
      await connection.commit();
      return res.json({
        message: 'Class changes saved.',
        class: {
          id: classId, className, categoryCode, categoryName: category.categoryName,
          programCode: programCode || null, programName: programName || null, levelCode: levelCode || null,
          isActive: classRecord.isActive,
        },
      });
    } catch (error) {
      try { await connection.rollback(); } catch (rollbackError) {
        console.error('Unable to roll back SDMS class edit:', rollbackError);
      }
      if (error.code === '23505') {
        return res.status(409).json({ error: 'A class with this name already exists in this school.' });
      }
      console.error(`PUT /api/platform-admin/sdms/schools/${schoolId}/classes/${classId} failed:`, error);
      return res.status(503).json({ error: 'Unable to save class changes.' });
    } finally {
      connection.release();
    }
  });

  router.put('/sdms/schools/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'A valid school id is required.' });
    const schoolType = String(req.body?.schoolType || '');
    const normalized = normalizeSdmsConfiguration(req.body?.configuration, schoolType);
    if (normalized.error) return res.status(400).json({ error: normalized.error });

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[school]] = await connection.query('SELECT id FROM schools WHERE id = ? FOR UPDATE', [id]);
      if (!school) {
        await connection.rollback();
        return res.status(404).json({ error: 'School not found.' });
      }
      const [[currentYear]] = await connection.query("SELECT name FROM academic_years WHERE status = 'active' AND is_current = TRUE ORDER BY start_date DESC LIMIT 1");
      if (!currentYear) {
        await connection.rollback();
        return res.status(409).json({ error: 'Configure the current academic year before changing school categories.' });
      }

      const configuration = normalized.configuration;
      const desiredClasses = buildSdmsClasses(configuration);
      const desiredCategoryCodes = [...new Set(desiredClasses.map((item) => item.categoryCode))];
      if (desiredCategoryCodes.length) {
        const [activeCategories] = await connection.query(`SELECT category_code AS "categoryCode"
          FROM sdms_category_catalog WHERE is_active = TRUE AND category_code IN (?) FOR SHARE`, [desiredCategoryCodes]);
        const activeCodes = new Set(activeCategories.map((item) => item.categoryCode));
        if (desiredCategoryCodes.some((code) => !activeCodes.has(code))) {
          await connection.rollback();
          return res.status(409).json({ error: 'A selected category is archived. Restore it before adding its classes.' });
        }
      }
      const desiredNames = new Set(desiredClasses.map((item) => item.className));
      const [existingClasses] = await connection.query(`SELECT c.id, c.name, c.is_active AS "isActive",
        d.id AS "sdmsId", d.category_code AS "categoryCode", d.base_class AS "baseClass",
        d.suffix, d.status AS "sdmsStatus"
        FROM classes c LEFT JOIN sdms d ON d.class_id = c.id AND d.entry_type = 'class'
        WHERE c.school_id = ? FOR UPDATE OF c`, [id]);
      const nameMap = new Map(existingClasses.map((item) => [item.name, item]));
      const oldBaseNames = new Set(existingClasses
        .filter((item) => item.categoryCode && item.categoryCode !== 'other' && !item.suffix)
        .map((item) => item.baseClass || item.name));

      for (const item of existingClasses) {
        const isManaged = item.categoryCode && item.categoryCode !== 'other'
          && Object.hasOwn(configuration.enabledCategories, item.categoryCode);
        const belongsToRemovedCategory = isManaged && !configuration.enabledCategories[item.categoryCode];
        const belongsToRemovedProgram = isManaged && !desiredNames.has(item.baseClass || item.name);
        if (belongsToRemovedCategory || belongsToRemovedProgram) {
          await connection.query('UPDATE classes SET is_active = FALSE WHERE id = ?', [item.id]);
        } else if (item.categoryCode === 'other' && desiredNames.has(item.name)) {
          await connection.query(`UPDATE sdms SET category_code = ?, category_name = ?, program_code = ?,
            program_name = ?, level_code = ?, class_name = ?, base_class = ?, status = 'active',
            updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [
            desiredClasses.find((desired) => desired.className === item.name).categoryCode,
            desiredClasses.find((desired) => desired.className === item.name).categoryName,
            desiredClasses.find((desired) => desired.className === item.name).programCode,
            desiredClasses.find((desired) => desired.className === item.name).programName,
            desiredClasses.find((desired) => desired.className === item.name).levelCode,
            item.name, item.name, item.sdmsId,
          ]);
          await connection.query('UPDATE classes SET is_active = TRUE WHERE id = ?', [item.id]);
        }
      }

      for (const item of desiredClasses) {
        const existing = nameMap.get(item.className);
        if (existing?.categoryCode && existing.categoryCode !== 'other'
          && !configuration.enabledCategories[existing.categoryCode]) continue;
        if (existing?.sdmsId && existing.categoryCode !== 'other') {
          const suffixStillWanted = desiredNames.has(existing.baseClass || existing.name);
          if (suffixStillWanted) {
            await connection.query('UPDATE classes SET is_active = ? WHERE id = ?', [existing.sdmsStatus !== 'pending', existing.id]);
            await connection.query("UPDATE sdms SET status = CASE WHEN suffix IS NOT NULL AND status = 'pending' THEN status ELSE 'active' END, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [existing.sdmsId]);
          }
          continue;
        }
        if (existing) {
          await connection.query('UPDATE classes SET is_active = TRUE WHERE id = ?', [existing.id]);
          if (existing.sdmsId) {
            await connection.query(`UPDATE sdms SET category_code = ?, category_name = ?, program_code = ?,
              program_name = ?, level_code = ?, class_name = ?, base_class = ?, status = 'active',
              updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [
              item.categoryCode, item.categoryName, item.programCode, item.programName,
              item.levelCode, item.className, item.baseClass, existing.sdmsId,
            ]);
          } else {
            await connection.query(`INSERT INTO sdms (school_id, entry_type, category_code, category_name,
              program_code, program_name, level_code, class_id, class_name, base_class, status)
              VALUES (?, 'class', ?, ?, ?, ?, ?, ?, ?, ?, 'active')`, [
              id, item.categoryCode, item.categoryName, item.programCode, item.programName,
              item.levelCode, existing.id, item.className, item.baseClass,
            ]);
          }
          continue;
        }
        const [createdClass] = await connection.query(`INSERT INTO classes (name, academic_year, school_id, is_active)
          VALUES (?, ?, ?, TRUE)`, [item.className, currentYear.name, id]);
        await connection.query(`INSERT INTO sdms (school_id, entry_type, category_code, category_name,
          program_code, program_name, level_code, class_id, class_name, base_class, status)
          VALUES (?, 'class', ?, ?, ?, ?, ?, ?, ?, ?, 'active')`, [
          id, item.categoryCode, item.categoryName, item.programCode, item.programName,
          item.levelCode, createdClass.insertId, item.className, item.baseClass,
        ]);
      }

      const educationLevels = Object.entries(configuration.enabledCategories)
        .filter(([, enabled]) => enabled)
        .map(([category]) => ({
          nursery: 'Nursery', lower_primary: 'Lower Primary', upper_primary: 'Upper Primary',
          olevel: 'O Level', alevel: 'A Level', tvet: 'TVET', ttc: 'TTC',
        })[category]);
      const [schoolStructure] = await connection.query(`UPDATE sdms SET school_type = ?,
        configuration = ?::jsonb, updated_at = CURRENT_TIMESTAMP
        WHERE school_id = ? AND entry_type = 'school'`, [schoolType, JSON.stringify(configuration), id]);
      if (!schoolStructure.affectedRows) {
        await connection.query(`INSERT INTO sdms (school_id, entry_type, school_type, configuration)
          VALUES (?, 'school', ?, ?::jsonb)`, [id, schoolType, JSON.stringify(configuration)]);
      }
      await connection.query('UPDATE schools SET school_type = ?, education_levels = ?::jsonb, updated_at = NOW() WHERE id = ?', [
        schoolType, JSON.stringify(educationLevels), id,
      ]);
      await audit(req, 'school_sdms_updated', 'school', id, id, {
        enabledCategories: Object.entries(configuration.enabledCategories).filter(([, enabled]) => enabled).map(([category]) => category),
        addedClasses: desiredClasses.filter((item) => !oldBaseNames.has(item.className)).length,
      }, connection);
      await connection.commit();
      return res.json({ message: 'School SDMS structure updated.', configuration });
    } catch (error) {
      try { await connection.rollback(); } catch (rollbackError) {
        console.error('Unable to roll back school SDMS update:', rollbackError);
      }
      if (error.code === '23505') return res.status(409).json({ error: 'A class name already exists in this school. Review the school classes before adding this category.' });
      console.error(`PUT /api/platform-admin/sdms/schools/${id} failed:`, error);
      return res.status(503).json({ error: 'Unable to update school SDMS structure.' });
    } finally {
      connection.release();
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
            "cancelledBy", "providerStatus", "providerExternalId", "providerDescription"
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

  router.patch('/finance/payments/:paymentId/cancel', async (req, res) => {
    const paymentId = String(req.params.paymentId || '').replace(/^mobile:/, '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(paymentId)) {
      return res.status(400).json({ error: 'Choose a valid mobile payment attempt.' });
    }
    const reason = String(req.body?.reason || '').trim().slice(0, 500);
    try {
      const [result, rows] = await pool.query(`UPDATE mobile_payment_transactions
        SET status = 'failed',
          provider_status = 'Cancelled',
          provider_description = ?,
          completed_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?::UUID AND status IN ('pending', 'review_required')
        RETURNING id, school_id AS "schoolId", status, provider_status AS "providerStatus"`,
      [reason || 'Cancelled by Super Admin', paymentId]);
      if (!result.affectedRows) {
        return res.status(409).json({ error: 'Only pending or review-required mobile attempts can be cancelled.' });
      }
      await audit(req, 'super_admin_mobile_payment_cancelled', 'mobile_payment_attempt', paymentId,
        rows[0].schoolId, { reason: reason || null });
      return res.json({ payment: rows[0], message: 'Mobile payment attempt cancelled locally.' });
    } catch (error) {
      console.error(`PATCH /api/platform-admin/finance/payments/${req.params.paymentId}/cancel failed:`, error);
      return res.status(503).json({ error: 'Unable to cancel the mobile payment attempt.' });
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
          SELECT school.id, school.public_school_id AS "publicSchoolId",
            school.school_name AS "schoolName", school.school_code AS "schoolCode",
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
    if (status && ['pending', 'approved', 'active', 'inactive', 'rejected', 'suspended', 'archived', 'deleting'].includes(status)) {
      conditions.push('status = ?'); values.push(status);
    }
    if (province) { conditions.push('province = ?'); values.push(province); }
    if (district) { conditions.push('district = ?'); values.push(district); }
    if (search) {
      conditions.push('(school_name ILIKE ? OR public_school_id ILIKE ? OR school_code ILIKE ? OR email ILIKE ? OR district ILIKE ?)');
      values.push(...Array(5).fill(`%${search}%`));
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
      const [[school]] = await pool.query(`SELECT ${schoolSelect},
        about_text AS "aboutText", youtube_url AS "youtubeUrl",
        instagram_url AS "instagramUrl", facebook_url AS "facebookUrl",
        tiktok_url AS "tiktokUrl", photo_one_url AS "photoOneUrl",
        photo_two_url AS "photoTwoUrl"
        FROM schools WHERE id = ?`, [id]);
      if (!school) return res.status(404).json({ error: 'School not found.' });
      const [users, students, classes, subjects, teachers, parents, attendance, finance, activity, structure, configuredClasses] = await Promise.all([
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
        pool.query(`SELECT school_type AS "schoolType", configuration
          FROM sdms WHERE school_id = ? AND entry_type = 'school' LIMIT 1`, [id]),
        pool.query(`SELECT category_name AS "categoryName", program_name AS "programName",
          level_code AS "levelCode", class_name AS "className"
          FROM sdms WHERE school_id = ? AND entry_type = 'class' AND status = 'active'
          ORDER BY category_name, program_name, level_code, class_name`, [id]),
      ]);
      await audit(req, 'school_profile_viewed', 'school', id, id);
      const attendanceTotal = Number(attendance[0][0].total);
      return res.json({
        school,
        schoolStructure: structure[0][0] || null,
        configuredClasses: configuredClasses[0],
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
    const [[currentSchool]] = await pool.query('SELECT status FROM schools WHERE id = ?', [id]);
    if (!currentSchool) return res.status(404).json({ error: 'School not found.' });
    if (currentSchool.status === 'deleting' && req.body?.status !== undefined) {
      return res.status(409).json({ error: 'A school pending deletion cannot have its status edited. Restore it first.' });
    }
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
      const [[school]] = await pool.query('SELECT status FROM schools WHERE id = ?', [id]);
      if (!school) return res.status(404).json({ error: 'School not found.' });
      if (school.status === 'deleting') return res.status(409).json({ error: 'Restore this school before changing its status.' });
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

  router.post('/schools/:id/deletion/request-otp', async (req, res) => {
    const schoolId = Number(req.params.id);
    if (!Number.isSafeInteger(schoolId) || schoolId < 1) return res.status(400).json({ error: 'A valid school id is required.' });
    if (!archivePool || archivePool === pool || !(await archiveReady)) return res.status(503).json({ error: 'A separate archive database must be configured and available before a school can be deleted.' });
    if (typeof sendEmail !== 'function' || !jwtSecret) return res.status(503).json({ error: 'School deletion OTP email is not configured.' });
    try {
      const [[school]] = await pool.query('SELECT id, school_name AS "schoolName", school_code AS "schoolCode", status FROM schools WHERE id = ?', [schoolId]);
      if (!school) return res.status(404).json({ error: 'School not found.' });
      if (school.status === 'deleting') return res.status(409).json({ error: 'This school is already pending deletion.' });
      const [[admin]] = await pool.query(`SELECT full_name AS "fullName", email
        FROM users WHERE id = ? AND role = 'super_admin' AND is_active = TRUE`, [req.user.sub]);
      if (!admin?.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(admin.email)) {
        return res.status(422).json({ error: 'Add a valid email address to your Super Admin account before requesting deletion.' });
      }
      const [recent] = await pool.query(`SELECT COUNT(*) AS total FROM school_deletion_otp_challenges
        WHERE user_id = ? AND created_at >= CURRENT_TIMESTAMP - INTERVAL '15 minutes'`, [req.user.sub]);
      if (Number(recent[0]?.total || 0) >= 5) return res.status(429).json({ error: 'Too many OTP requests. Try again in 15 minutes.' });
      const [last] = await pool.query(`SELECT created_at AS "createdAt" FROM school_deletion_otp_challenges
        WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`, [req.user.sub]);
      if (last.length && Date.now() - new Date(last[0].createdAt).getTime() < 30_000) {
        return res.status(429).json({ error: 'Wait 30 seconds before requesting another OTP.' });
      }

      const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
      const challengeId = crypto.randomUUID();
      await pool.query(`INSERT INTO school_deletion_otp_challenges
        (id, school_id, user_id, code_hash, expires_at)
        VALUES (?::UUID, ?, ?, ?, CURRENT_TIMESTAMP + INTERVAL '5 minutes')`,
      [challengeId, schoolId, req.user.sub, hashSchoolDeletionCode(code, jwtSecret)]);
      try {
        const delivery = await sendEmail({
          to: admin.email,
          subject: `Confirm deletion of ${school.schoolName}`,
          text: `Hello ${admin.fullName || 'Super Admin'}. Your code to start the 7-day deletion period for ${school.schoolName} is ${code}. It expires in ${SCHOOL_DELETION_OTP_TTL_MINUTES} minutes. The school will be archived and blocked from login; it can be restored during the 7-day period.`,
          html: `<p>Hello ${escapeEmailText(admin.fullName || 'Super Admin')},</p><p>Your code to start the 7-day deletion period for <strong>${escapeEmailText(school.schoolName)}</strong> is:</p><p style="font-size:28px;font-weight:700;letter-spacing:8px">${code}</p><p>It expires in ${SCHOOL_DELETION_OTP_TTL_MINUTES} minutes. During the 7-day period, school accounts are blocked from login and the school can be restored.</p>`,
        });
        if (!delivery) throw new Error('The OTP email was not delivered.');
      } catch (error) {
        await pool.query(`UPDATE school_deletion_otp_challenges SET consumed_at = CURRENT_TIMESTAMP
          WHERE id = ?::UUID AND user_id = ?`, [challengeId, req.user.sub]);
        console.error('[FKAMS school deletion] OTP email delivery failed:', error.message);
        return res.status(503).json({ error: 'Unable to deliver the school deletion code.' });
      }
      await pool.query(`UPDATE school_deletion_otp_challenges SET consumed_at = CURRENT_TIMESTAMP
        WHERE user_id = ? AND school_id = ? AND id <> ?::UUID AND consumed_at IS NULL`,
      [req.user.sub, schoolId, challengeId]);
      return res.status(201).json({
        challengeId,
        destination: maskEmail(admin.email),
        expiresInSeconds: SCHOOL_DELETION_OTP_TTL_MINUTES * 60,
      });
    } catch (error) {
      console.error('POST /api/platform-admin/schools/:id/deletion/request-otp failed:', error);
      return res.status(503).json({ error: 'Unable to request a school deletion code.' });
    }
  });

  router.post('/schools/:id/deletion/verify-otp', async (req, res) => {
    const schoolId = Number(req.params.id);
    const challengeId = String(req.body?.challengeId || '').trim();
    const code = String(req.body?.code || '').trim();
    if (!Number.isSafeInteger(schoolId) || schoolId < 1 || !/^[0-9a-f-]{36}$/i.test(challengeId) || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: 'Enter the six-digit OTP sent to your email.' });
    }
    if (!jwtSecret) return res.status(503).json({ error: 'School deletion OTP is not configured.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[challenge]] = await connection.query(`SELECT code_hash AS "codeHash", attempts,
          expires_at <= CURRENT_TIMESTAMP AS expired,
          verified_at AS "verifiedAt", consumed_at AS "consumedAt"
        FROM school_deletion_otp_challenges
        WHERE id = ?::UUID AND school_id = ? AND user_id = ? FOR UPDATE`,
      [challengeId, schoolId, req.user.sub]);
      if (!challenge || challenge.expired || challenge.verifiedAt || challenge.consumedAt) {
        await connection.rollback();
        return res.status(401).json({ error: 'This OTP is invalid or expired. Request a new code.' });
      }
      if (Number(challenge.attempts) >= SCHOOL_DELETION_OTP_MAX_ATTEMPTS) {
        await connection.rollback();
        return res.status(429).json({ error: 'Too many incorrect attempts. Request a new OTP.' });
      }
      const expected = Buffer.from(String(challenge.codeHash).trim(), 'hex');
      const actual = Buffer.from(hashSchoolDeletionCode(code, jwtSecret), 'hex');
      if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
        await connection.query(`UPDATE school_deletion_otp_challenges SET attempts = attempts + 1
          WHERE id = ?::UUID AND user_id = ?`, [challengeId, req.user.sub]);
        await connection.commit();
        return res.status(401).json({ error: 'That OTP is incorrect.' });
      }
      await connection.query(`UPDATE school_deletion_otp_challenges
        SET verified_at = CURRENT_TIMESTAMP, expires_at = CURRENT_TIMESTAMP + INTERVAL '10 minutes'
        WHERE id = ?::UUID AND user_id = ?`, [challengeId, req.user.sub]);
      await connection.commit();
      const deletionAuthorization = jwt.sign({
        sub: Number(req.user.sub),
        schoolId,
        challengeId,
        purpose: 'school_deletion',
      }, jwtSecret, { expiresIn: '10m' });
      return res.json({ deletionAuthorization, expiresInSeconds: 600 });
    } catch (error) {
      await connection.rollback();
      console.error('POST /api/platform-admin/schools/:id/deletion/verify-otp failed:', error);
      return res.status(503).json({ error: 'Unable to verify the school deletion code.' });
    } finally {
      connection.release();
    }
  });

  router.post('/schools/:id/deletion', async (req, res) => {
    const schoolId = Number(req.params.id);
    if (!Number.isSafeInteger(schoolId) || schoolId < 1) return res.status(400).json({ error: 'A valid school id is required.' });
    if (!archivePool || archivePool === pool || !(await archiveReady)) return res.status(503).json({ error: 'A separate archive database must be configured and available before a school can be deleted.' });
    if (!jwtSecret) return res.status(503).json({ error: 'School deletion authorization is not configured.' });
    let authorization;
    try {
      authorization = jwt.verify(String(req.body?.deletionAuthorization || ''), jwtSecret);
    } catch {
      return res.status(401).json({ error: 'Verify the email OTP again before deleting this school.' });
    }
    if (authorization.purpose !== 'school_deletion'
      || Number(authorization.sub) !== Number(req.user.sub)
      || Number(authorization.schoolId) !== schoolId
      || !/^[0-9a-f-]{36}$/i.test(authorization.challengeId || '')) {
      return res.status(401).json({ error: 'The deletion authorization is invalid or belongs to another school.' });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction('REPEATABLE READ');
      const [[school]] = await connection.query(`SELECT id, school_name AS "schoolName",
          school_code AS "schoolCode", status
        FROM schools WHERE id = ? FOR UPDATE`, [schoolId]);
      if (!school) {
        await connection.rollback();
        return res.status(404).json({ error: 'School not found.' });
      }
      if (school.status === 'deleting') {
        await connection.rollback();
        return res.status(409).json({ error: 'This school is already pending deletion.' });
      }
      const [[challenge]] = await connection.query(`SELECT verified_at AS "verifiedAt", consumed_at AS "consumedAt",
          expires_at <= CURRENT_TIMESTAMP AS expired
        FROM school_deletion_otp_challenges
        WHERE id = ?::UUID AND school_id = ? AND user_id = ? FOR UPDATE`,
      [authorization.challengeId, schoolId, req.user.sub]);
      if (!challenge || !challenge.verifiedAt || challenge.consumedAt
        || challenge.expired) {
        await connection.rollback();
        return res.status(401).json({ error: 'Verify the email OTP again before deleting this school.' });
      }

      const requestedAt = new Date();
      const deleteAfter = new Date(requestedAt.getTime() + SCHOOL_DELETION_GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000);
      const archivedRecords = await archiveSchoolForDeletion({
        sourcePool: { query: (sql, values) => connection.query(sql, values) },
        archivePool,
        archiveSchema,
        schoolId,
        requestedBy: req.user.sub,
        requestedAt,
        deleteAfter,
        previousStatus: school.status,
      });
      const [result] = await connection.query(`UPDATE schools SET status = 'deleting',
          deletion_requested_at = ?, deletion_due_at = ?, deletion_requested_by = ?,
          deletion_previous_status = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status <> 'deleting'`,
      [requestedAt, deleteAfter, req.user.sub, school.status, schoolId]);
      if (!result.affectedRows) throw new Error('School status changed while deletion was being scheduled.');
      const [challengeResult] = await connection.query(`UPDATE school_deletion_otp_challenges
        SET consumed_at = CURRENT_TIMESTAMP
        WHERE id = ?::UUID AND user_id = ? AND consumed_at IS NULL`, [authorization.challengeId, req.user.sub]);
      if (!challengeResult.affectedRows) throw new Error('The OTP was already used.');
      await connection.query(`INSERT INTO platform_admin_audit_logs
        (actor_id, actor_role, action, resource_type, resource_id, school_id, ip_address, metadata)
        VALUES (?, 'super_admin', 'school_deletion_scheduled', 'school', ?, ?, ?, ?::jsonb)`,
      [req.user.sub, String(schoolId), schoolId, String(req.socket.remoteAddress || '').slice(0, 80),
        JSON.stringify({ deletionDueAt: deleteAfter.toISOString(), archivedRecords })]);
      await connection.commit();
      return res.json({
        message: 'School archived and scheduled for permanent deletion in 7 days. School accounts are blocked from login.',
        deletionDueAt: deleteAfter.toISOString(),
      });
    } catch (error) {
      await connection.rollback();
      console.error('POST /api/platform-admin/schools/:id/deletion failed:', error);
      return res.status(503).json({
        error: 'Unable to archive and schedule this school for deletion.',
        ...(process.env.NODE_ENV !== 'production' && error?.message ? { detail: error.message } : {}),
      });
    } finally {
      connection.release();
    }
  });

  router.post('/schools/:id/deletion/restore', async (req, res) => {
    const schoolId = Number(req.params.id);
    if (!Number.isSafeInteger(schoolId) || schoolId < 1) return res.status(400).json({ error: 'A valid school id is required.' });
    if (!archivePool || archivePool === pool || !(await archiveReady)) return res.status(503).json({ error: 'The archive database is unavailable; this school cannot be restored safely.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[school]] = await connection.query(`SELECT status, deletion_due_at AS "deletionDueAt",
          deletion_previous_status AS "previousStatus"
        FROM schools WHERE id = ? FOR UPDATE`, [schoolId]);
      if (!school || school.status !== 'deleting') {
        await connection.rollback();
        return res.status(404).json({ error: 'No pending school deletion was found.' });
      }
      if (!school.deletionDueAt || new Date(school.deletionDueAt).getTime() <= Date.now()) {
        await connection.rollback();
        return res.status(410).json({ error: 'The 7-day restore period has expired.' });
      }
      await removeSchoolArchive(archivePool, archiveSchema, schoolId);
      const [result] = await connection.query(`UPDATE schools SET status = ?, deletion_requested_at = NULL,
          deletion_due_at = NULL, deletion_requested_by = NULL, deletion_previous_status = NULL,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'deleting' AND deletion_due_at > CURRENT_TIMESTAMP`,
      [school.previousStatus || 'active', schoolId]);
      if (!result.affectedRows) throw new Error('The school restore period expired before restoration completed.');
      await connection.query(`INSERT INTO platform_admin_audit_logs
        (actor_id, actor_role, action, resource_type, resource_id, school_id, ip_address, metadata)
        VALUES (?, 'super_admin', 'school_deletion_cancelled', 'school', ?, ?, ?, '{}'::jsonb)`,
      [req.user.sub, String(schoolId), schoolId, String(req.socket.remoteAddress || '').slice(0, 80)]);
      await connection.commit();
      return res.json({ message: 'School deletion cancelled. Its previous status and access have been restored.' });
    } catch (error) {
      await connection.rollback();
      console.error('POST /api/platform-admin/schools/:id/deletion/restore failed:', error);
      return res.status(503).json({ error: 'Unable to restore the school.' });
    } finally {
      connection.release();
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

  router.post('/users', async (req, res) => {
    const fullName = String(req.body?.fullName || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const username = String(req.body?.username || '').trim().toLowerCase();
    const phone = String(req.body?.phone || '').trim();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const role = String(req.body?.role || '').trim();
    const schoolId = Number(req.body?.schoolId);
    const allowedRoles = new Set([
      'school_director', 'school_admin', 'dos', 'teacher',
      'doctor', 'accountant', 'librarian', 'security_guard', 'parent',
    ]);

    if (!fullName || fullName.length > 120) return res.status(400).json({ error: 'Enter a valid full name.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 190) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (!/^[a-zA-Z0-9._-]{3,60}$/.test(username)) {
      return res.status(400).json({ error: 'Username may contain letters, numbers, dots, underscores and hyphens.' });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    }
    if (phone.length > 30) return res.status(400).json({ error: 'Phone must be at most 30 characters.' });
    if (!allowedRoles.has(role)) return res.status(400).json({ error: 'Choose a supported school role.' });
    if (!Number.isSafeInteger(schoolId) || schoolId < 1) {
      return res.status(400).json({ error: 'Choose the school where this account will belong.' });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[school]] = await connection.query(
        `SELECT id FROM schools WHERE id = ? AND status IN ('pending', 'approved', 'active') LIMIT 1`,
        [schoolId],
      );
      if (!school) {
        await connection.rollback();
        return res.status(404).json({ error: 'The selected school was not found or is unavailable.' });
      }
      const [existing] = await connection.query(
        'SELECT id FROM users WHERE LOWER(username) = ? OR LOWER(email) = ? LIMIT 1',
        [username, email],
      );
      if (existing.length) {
        await connection.rollback();
        return res.status(409).json({ error: 'This username or email is already registered.' });
      }
      const passwordHash = await bcrypt.hash(password, 12);
      const [created] = await connection.query(
        `INSERT INTO users
          (full_name, username, email, phone, password_hash, role, school_id, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, TRUE)`,
        [fullName, username, email, phone || null, passwordHash, role, schoolId],
      );
      await audit(req, 'school_user_created', 'user', created.insertId, schoolId, {
        role,
        username,
        email,
      }, connection);
      await connection.commit();
      return res.status(201).json({
        user: { id: created.insertId, fullName, username, email, phone: phone || null, role, schoolId, isActive: true },
        message: `${fullName} was added to the school with the ${role.replaceAll('_', ' ')} role.`,
      });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23505' || error.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ error: 'This username or email is already registered.' });
      }
      console.error('POST /api/platform-admin/users failed:', error);
      return res.status(503).json({ error: 'Unable to add this user to the school.' });
    } finally {
      connection.release();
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
    const search = String(req.query.search || '').trim().slice(0, 120);
    const conditions = [];
    const values = [];
    if (search) {
      conditions.push(`(a.action ILIKE ? OR u.full_name ILIKE ? OR s.school_name ILIKE ? OR CAST(a.resource_id AS TEXT) ILIKE ? OR a.resource_type ILIKE ?)`);
      values.push(...Array(5).fill(`%${search}%`));
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    try {
      const [rows, counts] = await Promise.all([
        pool.query(`SELECT a.id, a.actor_id AS "actorId", u.full_name AS "actorName", a.actor_role AS "actorRole",
          a.action, a.resource_type AS "resourceType", a.resource_id AS "resourceId", a.school_id AS "schoolId",
          s.school_name AS "schoolName", a.ip_address AS "ipAddress", a.metadata, a.created_at AS "createdAt"
          FROM platform_admin_audit_logs a LEFT JOIN users u ON u.id = a.actor_id
          LEFT JOIN schools s ON s.id = a.school_id ${where}
          ORDER BY a.created_at DESC LIMIT ? OFFSET ?`, [...values, pageSize, offset]),
        pool.query(`SELECT COUNT(*) AS total FROM platform_admin_audit_logs a
          LEFT JOIN users u ON u.id = a.actor_id
          LEFT JOIN schools s ON s.id = a.school_id ${where}`, values),
      ]);
      return res.json({ entries: rows[0], total: Number(counts[0][0].total), page, pageSize });
    } catch (error) {
      console.error('GET /api/platform-admin/audit failed:', error);
      return res.status(503).json({ error: 'Unable to load audit history.' });
    }
  });

  router.get('/integrations/kitovu-merchant-id', async (_req, res) => {
    try {
      const merchantId = await getKitovuMerchantId({ pool });
      return res.json({
        configured: Boolean(merchantId),
        maskedMerchantId: merchantId
          ? `${'*'.repeat(Math.max(4, merchantId.length - 4))}${merchantId.slice(-4)}`
          : null,
      });
    } catch (error) {
      console.error('GET /api/platform-admin/integrations/kitovu-merchant-id failed:', error);
      return res.status(503).json({ error: 'Unable to load Kitovu Merchant ID status.' });
    }
  });

  router.patch('/integrations/kitovu-merchant-id', async (req, res) => {
    const merchantId = typeof req.body?.merchantId === 'string' ? req.body.merchantId.trim() : '';
    if (!merchantId || merchantId.length > 256 || /[\r\n]/.test(merchantId)) {
      return res.status(400).json({ error: 'Enter a valid Kitovu Merchant ID of at most 256 characters.' });
    }
    if (req.body.confirmation !== 'UPDATE') {
      return res.status(400).json({ error: 'Confirm the system-wide Merchant ID change by entering UPDATE.' });
    }
    try {
      const encrypted = encryptKitovuMerchantId(merchantId);
      await pool.query(`INSERT INTO platform_settings (setting_key, setting_value, updated_by, updated_at)
        VALUES (?, ?::JSONB, ?, NOW())
        ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value,
          updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [KITOVU_MERCHANT_ID_SETTING, JSON.stringify(encrypted), req.user.sub]);
      await audit(req, 'kitovu_merchant_id_updated', 'api_integration', 'kitovu-merchant-id');
      return res.json({
        configured: true,
        maskedMerchantId: `${'*'.repeat(Math.max(4, merchantId.length - 4))}${merchantId.slice(-4)}`,
        message: 'Kitovu Merchant ID updated.',
      });
    } catch (error) {
      console.error('PATCH /api/platform-admin/integrations/kitovu-merchant-id failed:', error);
      return res.status(503).json({ error: 'Unable to update Kitovu Merchant ID.' });
    }
  });

  router.get('/integrations/kitovu-ussd', async (_req, res) => {
    try {
      const [settingResult, totalsResult, dailyResult] = await Promise.all([
        pool.query("SELECT setting_value AS value FROM platform_settings WHERE setting_key = 'kitovu_ussd_enabled' LIMIT 1"),
        pool.query(`
          SELECT COUNT(*) AS "paymentAttempts",
            COUNT(*) FILTER (WHERE status = 'successful') AS "successfulPayments",
            COUNT(*) FILTER (WHERE status = 'pending') AS "pendingPayments",
            COUNT(*) FILTER (WHERE status IN ('failed', 'review_required')) AS "failedPayments",
            COALESCE(SUM(amount) FILTER (WHERE status = 'successful'), 0) AS "amountCollected"
          FROM mobile_payment_transactions
          WHERE channel = 'ussd' AND ussd_provider = 'kitovu' AND category = 'school-fees'`),
        pool.query(`
          WITH days AS (
            SELECT generate_series(
              CURRENT_DATE - INTERVAL '13 days',
              CURRENT_DATE,
              INTERVAL '1 day'
            )::DATE AS day
          )
          SELECT to_char(days.day, 'YYYY-MM-DD') AS date,
            COUNT(payment.id) AS attempts,
            COUNT(payment.id) FILTER (WHERE payment.status = 'successful') AS successful,
            COUNT(payment.id) FILTER (WHERE payment.status = 'pending') AS pending,
            COUNT(payment.id) FILTER (WHERE payment.status IN ('failed', 'review_required')) AS failed,
            COALESCE(SUM(payment.amount) FILTER (WHERE payment.status = 'successful'), 0) AS "amountCollected"
          FROM days
          LEFT JOIN mobile_payment_transactions payment
            ON payment.initiated_at >= days.day
            AND payment.initiated_at < days.day + INTERVAL '1 day'
            AND payment.channel = 'ussd'
            AND payment.ussd_provider = 'kitovu'
            AND payment.category = 'school-fees'
          GROUP BY days.day ORDER BY days.day`),
      ]);
      const setting = settingResult[0]?.[0];
      const totals = totalsResult[0]?.[0];
      const daily = dailyResult[0] || [];
      const authorization = await getKitovuUssdAuthorization({ pool });
      const settingValue = typeof setting?.value === 'string' ? JSON.parse(setting.value) : setting?.value;
      return res.json({
        enabled: settingValue === true,
        configured: Boolean(authorization),
        endpoint: '/api/kitovu-ussd',
        totals: totals || {},
        daily: daily || [],
      });
    } catch (error) {
      console.error('GET /api/platform-admin/integrations/kitovu-ussd failed:', error);
      return res.status(503).json({ error: 'Unable to load Kitovu USSD integration status.' });
    }
  });

  router.patch('/integrations/kitovu-ussd', async (req, res) => {
    if (typeof req.body?.enabled !== 'boolean') {
      return res.status(400).json({ error: 'Set enabled to true or false.' });
    }
    const hasAuthSecret = Object.prototype.hasOwnProperty.call(req.body || {}, 'authSecret');
    let authSecret;
    if (hasAuthSecret) {
      if (typeof req.body.authSecret !== 'string') {
        return res.status(400).json({ error: 'Enter a valid Kitovu authorization value.' });
      }
      authSecret = req.body.authSecret.trim();
      if (!authSecret || authSecret.length > 2048 || /[\r\n]/.test(authSecret)) {
        return res.status(400).json({ error: 'Enter a non-empty Kitovu authorization value of at most 2048 characters.' });
      }
    }
    try {
      const existingAuthorization = hasAuthSecret
        ? null
        : await getKitovuUssdAuthorization({ pool });
      if (req.body.enabled && !authSecret && !existingAuthorization) {
        return res.status(409).json({ error: 'Enter Kitovu’s Authorization value before enabling this integration.' });
      }
      if (authSecret) {
        const encrypted = encryptKitovuUssdAuthorization(authSecret);
        await pool.query(`INSERT INTO platform_settings (setting_key, setting_value, updated_by, updated_at)
          VALUES (?, ?::JSONB, ?, NOW())
          ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value,
            updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [KITOVU_USSD_AUTH_SETTING, JSON.stringify(encrypted), req.user.sub]);
      }
      await pool.query(`INSERT INTO platform_settings (setting_key, setting_value, updated_by, updated_at)
        VALUES ('kitovu_ussd_enabled', ?::JSONB, ?, NOW())
        ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value,
          updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [JSON.stringify(req.body.enabled), req.user.sub]);
      const action = req.body.enabled
        ? 'kitovu_ussd_enabled'
        : authSecret
          ? 'kitovu_ussd_auth_updated'
          : 'kitovu_ussd_disabled';
      await audit(req, action, 'api_integration', 'kitovu-ussd');
      return res.json({
        enabled: req.body.enabled,
        configured: Boolean(authSecret || existingAuthorization),
        message: `Kitovu USSD API ${req.body.enabled ? 'enabled' : 'disabled'}.`,
      });
    } catch (error) {
      console.error('PATCH /api/platform-admin/integrations/kitovu-ussd failed:', error);
      return res.status(503).json({ error: 'Unable to update Kitovu USSD integration status.' });
    }
  });

  router.get('/settings', async (_req, res) => {
    try {
      const [rows] = await pool.query(`SELECT setting_key AS key, setting_value AS value, updated_at AS "updatedAt"
        FROM platform_settings
        WHERE setting_key NOT IN (?, ?)
        ORDER BY setting_key`, [KITOVU_USSD_AUTH_SETTING, KITOVU_MERCHANT_ID_SETTING]);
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
      || !['all_schools', 'school_directors', 'school_admins', 'selected_schools', 'all_non_students'].includes(audience)) {
      return res.status(400).json({ error: 'Provide a title, message and valid recipient audience.' });
    }
    const allNonStudents = audience === 'all_non_students';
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
      const recipientFilter = allNonStudents
        ? "WHERE is_active = TRUE AND role <> 'student'"
        : `WHERE is_active = TRUE AND role IN (${rolePlaceholders}) ${schoolClause}`;
      const recipientValues = allNonStudents ? [] : [...roles, ...schoolIds];
      const [recipients] = await pool.query(
        `SELECT id, full_name AS fullName, email, phone FROM users
         ${recipientFilter}`,
        recipientValues,
      );
      const [result] = await pool.query(`INSERT INTO notifications (recipient_id, school_id, channel, source, title, message, sent_at)
        SELECT id, school_id, 'in_app', 'platform', ?, ?, NOW() FROM users
        ${recipientFilter}`,
      [title, message, ...recipientValues]);
      let emailDelivery = null;
      if (allNonStudents) {
        const emailRecipients = recipients.filter((user) => typeof user.email === 'string' && user.email.trim());
        emailDelivery = {
          emailSentCount: 0,
          emailFailedCount: 0,
          emailSkippedCount: recipients.length - emailRecipients.length,
        };
        if (typeof sendNotificationToUser !== 'function') {
          emailDelivery.emailFailedCount = emailRecipients.length;
          console.error('Platform announcement email sender is unavailable.');
        } else {
          const batchSize = 10;
          for (let index = 0; index < emailRecipients.length; index += batchSize) {
            const batch = emailRecipients.slice(index, index + batchSize);
            const deliveries = await Promise.allSettled(batch.map((user) => sendNotificationToUser({
              recipientId: user.id,
              user: { ...user, email: user.email.trim() },
              title,
              message,
              context: 'FKAMS platform announcement',
              channels: ['email'],
            })));
            deliveries.forEach((delivery, batchIndex) => {
              if (delivery.status === 'fulfilled' && delivery.value?.email === 'sent') {
                emailDelivery.emailSentCount += 1;
              } else {
                emailDelivery.emailFailedCount += 1;
                const userId = batch[batchIndex].id;
                const reason = delivery.status === 'rejected'
                  ? delivery.reason?.message || 'Unknown error.'
                  : 'Email delivery did not complete.';
                console.error(`Platform announcement email failed for user ${userId}: ${reason}`);
              }
            });
          }
        }
      } else {
        await Promise.allSettled(recipients.map((user) => sendNotificationToUser({
          recipientId: user.id, user, title, message, context: 'FKAMS platform announcement',
        })));
      }
      await audit(req, 'platform_notification_sent', 'notification', null, null, {
        audience, recipientCount: result.affectedRows, ...(emailDelivery || {}),
      });
      return res.status(201).json({ recipientCount: result.affectedRows, ...(emailDelivery || {}) });
    } catch (error) {
      console.error('POST /api/platform-admin/notifications failed:', error);
      return res.status(503).json({ error: 'Unable to send platform notification.' });
    }
  });

  return router;
}

module.exports = { createPlatformAdminRouter, validateAcademicYearPayload };
