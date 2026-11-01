const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const express = require('express');

const STORAGE_ROLES = new Set(['admin', 'school_admin', 'school_director']);
const OTP_MAX_ATTEMPTS = 5;
const OTP_TTL_MINUTES = 5;

function hashCode(code, secret) {
  return crypto.createHmac('sha256', secret).update(code).digest('hex');
}

function maskEmail(email) {
  const [name, domain] = String(email || '').split('@');
  if (!domain) return '';
  return `${name.slice(0, 1)}${'*'.repeat(Math.max(2, name.length - 1))}@${domain}`;
}

function createSchoolStorageRouter({ pool, requireAuth, sendEmail, jwtSecret }) {
  const router = express.Router();
  router.use(requireAuth, (req, res, next) => {
    if (!STORAGE_ROLES.has(req.user.role)) {
      return res.status(403).json({ error: 'Storage Monitoring is available to school directors and administrators only.' });
    }
    const schoolId = Number(req.user.schoolId ?? req.user.school_id);
    if (!Number.isSafeInteger(schoolId) || schoolId < 1) {
      return res.status(403).json({ error: 'Your account must be assigned to a school to access Storage Monitoring.' });
    }
    req.storageSchoolId = schoolId;
    return next();
  });

  async function ensureEnabled(req, res) {
    const [[policy]] = await pool.query(`SELECT is_active AS "isActive"
      FROM school_storage_policies WHERE school_id = ?`, [req.storageSchoolId]);
    if (!policy?.isActive) {
      res.status(403).json({ error: 'Storage Monitoring has not been activated for your school by the Super Admin.' });
      return false;
    }
    return true;
  }

  function requireStorageOtp(req, res, next) {
    if (req.user.storageAccess !== true || Number(req.user.storageSchoolId) !== req.storageSchoolId) {
      return res.status(401).json({ error: 'Verify the email OTP before viewing school storage.' });
    }
    return next();
  }

  router.post('/access/request-otp', async (req, res) => {
    try {
      if (!await ensureEnabled(req, res)) return;
      const [[user]] = await pool.query(`SELECT full_name AS "fullName", email
        FROM users WHERE id = ? AND school_id = ? AND is_active = TRUE`, [req.user.sub, req.storageSchoolId]);
      if (!user?.email || !String(user.email).includes('@')) {
        return res.status(400).json({ error: 'Add a valid email address to your account before requesting a storage access code.' });
      }
      const [recent] = await pool.query(`SELECT COUNT(*) AS total
        FROM school_storage_access_challenges
        WHERE user_id = ? AND created_at >= CURRENT_TIMESTAMP - INTERVAL '15 minutes'`, [req.user.sub]);
      if (Number(recent[0]?.total || 0) >= 5) {
        return res.status(429).json({ error: 'Too many OTP requests. Try again in 15 minutes.' });
      }
      const [last] = await pool.query(`SELECT created_at AS "createdAt"
        FROM school_storage_access_challenges WHERE user_id = ?
        ORDER BY created_at DESC LIMIT 1`, [req.user.sub]);
      if (last.length && Date.now() - new Date(last[0].createdAt).getTime() < 30_000) {
        return res.status(429).json({ error: 'Wait 30 seconds before requesting another OTP.' });
      }

      const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
      const challengeId = crypto.randomUUID();
      await pool.query(`INSERT INTO school_storage_access_challenges
        (id, school_id, user_id, code_hash, expires_at)
        VALUES (?::UUID, ?, ?, ?, CURRENT_TIMESTAMP + INTERVAL '5 minutes')`,
      [challengeId, req.storageSchoolId, req.user.sub, hashCode(code, jwtSecret)]);
      try {
        const delivery = await sendEmail({
          to: user.email,
          subject: 'Your school storage access code',
          text: `Hello ${user.fullName || ''}. Your FKAMS Storage Monitoring code is ${code}. It expires in ${OTP_TTL_MINUTES} minutes. If you did not request this code, ignore this message.`,
          html: `<p>Hello ${String(user.fullName || 'Administrator').replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char])},</p><p>Your FKAMS Storage Monitoring code is:</p><p style="font-size:28px;font-weight:700;letter-spacing:8px">${code}</p><p>It expires in ${OTP_TTL_MINUTES} minutes. If you did not request this code, ignore this message.</p>`,
        });
        if (!delivery) throw new Error('The OTP email was not delivered.');
      } catch (error) {
        await pool.query(`UPDATE school_storage_access_challenges SET consumed_at = CURRENT_TIMESTAMP
          WHERE id = ?::UUID AND user_id = ?`, [challengeId, req.user.sub]);
        console.error('[FKAMS storage access] OTP email delivery failed:', error.message);
        return res.status(503).json({ error: 'Unable to deliver the storage access code. Check your email address or contact support.' });
      }
      return res.status(201).json({ challengeId, destination: maskEmail(user.email), expiresInSeconds: OTP_TTL_MINUTES * 60 });
    } catch (error) {
      console.error('POST /api/school-storage/access/request-otp failed:', error);
      return res.status(503).json({ error: 'Unable to request a storage access code.' });
    }
  });

  router.post('/access/verify-otp', async (req, res) => {
    const challengeId = String(req.body?.challengeId || '').trim();
    const code = String(req.body?.code || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(challengeId) || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: 'Enter the six-digit OTP sent to your email.' });
    }
    try {
      if (!await ensureEnabled(req, res)) return;
      const [[challenge]] = await pool.query(`SELECT code_hash AS "codeHash", attempts,
          expires_at AS "expiresAt", consumed_at AS "consumedAt"
        FROM school_storage_access_challenges
        WHERE id = ?::UUID AND user_id = ? AND school_id = ?`,
      [challengeId, req.user.sub, req.storageSchoolId]);
      if (!challenge || challenge.consumedAt || new Date(challenge.expiresAt).getTime() <= Date.now()) {
        return res.status(401).json({ error: 'This storage OTP is invalid or expired. Request a new code.' });
      }
      if (Number(challenge.attempts) >= OTP_MAX_ATTEMPTS) {
        return res.status(429).json({ error: 'Too many incorrect attempts. Request a new OTP.' });
      }
      const expected = Buffer.from(challenge.codeHash.trim(), 'hex');
      const actual = Buffer.from(hashCode(code, jwtSecret), 'hex');
      if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
        await pool.query(`UPDATE school_storage_access_challenges SET attempts = attempts + 1
          WHERE id = ?::UUID AND user_id = ?`, [challengeId, req.user.sub]);
        return res.status(401).json({ error: 'That OTP is incorrect.' });
      }
      await pool.query(`UPDATE school_storage_access_challenges SET consumed_at = CURRENT_TIMESTAMP
        WHERE id = ?::UUID AND user_id = ?`, [challengeId, req.user.sub]);
      const accessToken = jwt.sign({
        sub: req.user.sub,
        role: req.user.role,
        name: req.user.name,
        schoolId: req.storageSchoolId,
        storageSchoolId: req.storageSchoolId,
        storageAccess: true,
      }, jwtSecret, { expiresIn: '2h' });
      return res.json({ accessToken, expiresInSeconds: 7200 });
    } catch (error) {
      console.error('POST /api/school-storage/access/verify-otp failed:', error);
      return res.status(503).json({ error: 'Unable to verify the storage access code.' });
    }
  });

  router.get('/support-requests', async (req, res) => {
    try {
      const [requests] = await pool.query(`SELECT id, subject, message, status,
          admin_reply AS "adminReply", created_at AS "createdAt",
          updated_at AS "updatedAt", replied_at AS "repliedAt"
        FROM school_storage_support_requests
        WHERE school_id = ? AND user_id = ?
        ORDER BY created_at DESC LIMIT 50`, [req.storageSchoolId, req.user.sub]);
      return res.json({ requests });
    } catch (error) {
      console.error('GET /api/school-storage/support-requests failed:', error);
      return res.status(503).json({ error: 'Unable to load your support requests.' });
    }
  });

  router.post('/support-requests', async (req, res) => {
    const subject = String(req.body?.subject || '').trim();
    const message = String(req.body?.message || '').trim();
    if (!subject || subject.length > 180 || !message || message.length > 10_000) {
      return res.status(400).json({ error: 'Enter a subject and a support message of up to 10,000 characters.' });
    }
    try {
      const [, insertedRows] = await pool.query(`INSERT INTO school_storage_support_requests
        (school_id, user_id, subject, message)
        VALUES (?, ?, ?, ?)
        RETURNING id, subject, message, status, admin_reply AS "adminReply",
          created_at AS "createdAt", updated_at AS "updatedAt", replied_at AS "repliedAt"`,
      [req.storageSchoolId, req.user.sub, subject, message]);
      const [request] = insertedRows;
      if (!request) throw new Error('Storage support request insert returned no row.');
      return res.status(201).json({ message: 'Your support request was sent to the Super Admin.', request });
    } catch (error) {
      console.error('POST /api/school-storage/support-requests failed:', error);
      return res.status(503).json({ error: 'Unable to send your support request.' });
    }
  });

  router.use(requireStorageOtp);

  router.get('/overview', async (req, res) => {
    try {
      if (!await ensureEnabled(req, res)) return;
      const [[school]] = await pool.query(`SELECT policy.limit_bytes AS "limitBytes",
          policy.price_per_gb AS "pricePerGb", policy.is_active AS "isActive",
          snapshot.used_bytes AS "usedBytes", snapshot.breakdown,
          snapshot.file_count AS "fileCount", snapshot.snapshot_date AS "measuredAt",
          school.school_name AS "schoolName"
        FROM schools school
        JOIN school_storage_policies policy ON policy.school_id = school.id
        LEFT JOIN LATERAL (
          SELECT used_bytes, breakdown, file_count, snapshot_date
          FROM school_storage_snapshots WHERE school_id = school.id
          ORDER BY snapshot_date DESC LIMIT 1
        ) snapshot ON TRUE
        WHERE school.id = ?`, [req.storageSchoolId]);
      if (!school) return res.status(404).json({ error: 'School storage details are unavailable.' });
      const [invoices, payments, history, support] = await Promise.all([
        pool.query(`SELECT id, billing_period AS "billingPeriod", included_limit_bytes AS "limitBytes",
            peak_used_bytes AS "peakUsedBytes", overage_gb AS "overageGb",
            price_per_gb AS "pricePerGb", amount_due AS "amountDue", amount_paid AS "amountPaid",
            payment_status AS "paymentStatus"
          FROM school_storage_invoices WHERE school_id = ?
            AND billing_period >= date_trunc('year', CURRENT_DATE)::DATE - INTERVAL '4 years'
          ORDER BY billing_period DESC`, [req.storageSchoolId]),
        pool.query(`SELECT id, invoice_id AS "invoiceId", amount, payment_reference AS reference,
            paid_at AS "paidAt"
          FROM school_storage_payments WHERE school_id = ?
            AND paid_at >= date_trunc('year', CURRENT_DATE) - INTERVAL '4 years'
          ORDER BY paid_at DESC LIMIT 200`, [req.storageSchoolId]),
        pool.query(`SELECT snapshot_date AS date, used_bytes AS "usedBytes"
          FROM school_storage_snapshots WHERE school_id = ?
            AND snapshot_date >= CURRENT_DATE - INTERVAL '365 days'
          ORDER BY snapshot_date`, [req.storageSchoolId]),
        pool.query(`SELECT id, title, video_url AS "videoUrl", support_phone AS "supportPhone",
            resource_type AS "resourceType", content_html AS "contentHtml"
          FROM school_storage_support WHERE is_published = TRUE
          ORDER BY created_at DESC`),
      ]);
      return res.json({
        school,
        invoices: invoices[0],
        payments: payments[0],
        history: history[0],
        support: support[0],
      });
    } catch (error) {
      console.error('GET /api/school-storage/overview failed:', error);
      return res.status(503).json({ error: 'Unable to load your school storage account.' });
    }
  });

  return router;
}

module.exports = { createSchoolStorageRouter };
