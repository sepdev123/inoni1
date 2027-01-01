const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const http = require('node:http');
const { Server: SocketIOServer } = require('socket.io');
const { runPendingMigrations } = require('./migrations');
const cors = require('cors');
const helmet = require('helmet');
const sanitizeHtml = require('sanitize-html');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { createPool } = require('./db');
const {
  authorize,
  canAccessUser,
  canAssignUserRole,
  canCreateUserRole,
  canChangeUserRole,
  getEffectiveSchoolId,
  getManagedUserScope,
  isPlatformAdminRole,
  normalizeRole,
} = require('./accessControl');
const { runWithSchoolContext } = require('./schoolContext');
const { getPublicCurrentAcademicYear } = require('./publicAcademicYear');
const { createPlatformAdminRouter, validateAcademicYearPayload } = require('./platformAdminRoutes');
const { createSchoolSettlementAccountRouter } = require('./schoolSettlementRoutes');
const { createSchoolStorageRouter } = require('./schoolStorageRoutes');
const { createSchoolAIAnalyticsRouter } = require('./schoolAIAnalyticsRoutes');
const { createTransportRouter } = require('./transportRoutes');
const { createSchoolSupplyFinanceRouter } = require('./uniformFinanceRoutes');
const { createFinancePaymentSummaryRouter } = require('./financePaymentSummaryRoutes');
const { createFinancePaymentHistoryRouter } = require('./financePaymentHistoryRoutes');
const { createFinancePaymentCategoryChangeRouter } = require('./financePaymentCategoryChangeRoutes');
const { createMobilePaymentRouter } = require('./mobilePaymentRoutes');
const { createPrivateFilesRouter } = require('./privateFilesRoutes');
const { createUssdHandler } = require('./ussd');
const { createKitovuUssdHandler, isKitovuUssdEnabled } = require('./kitovuUssd');
const { getKitovuMerchantId, getKitovuUssdAuthorization } = require('./kitovuUssdSecrets');
const { createStudyTripRouter } = require('./studyTripRoutes');
const { createFeedingRouter } = require('./feedingRoutes');
const { createLibraryRouter } = require('./libraryRoutes');
const { createRecruitmentRouter } = require('./recruitmentRoutes');
const { createExamAllocationRouter } = require('./examAllocationRoutes');
const { createStudentsHealthRouter } = require('./healtherRoutes');
const { createPocketMoneyRouter } = require('./pocketMoneyRoutes');
const { createMoneyTrackingRouter } = require('./moneyTrackingRoutes');
const { createBudgetRouter } = require('./budgetRoutes');
const { createPayrollRouter } = require('./payrollRoutes');
const { processScheduledPayrolls } = require('./payrollScheduler');
const { processExpiredSchoolDeletions } = require('./schoolDeletion');
const { purgeRejectedApplications } = require('./admissionRetention');
const { createGradingRouter } = require('./gradingRoutes');
const { createSecretaryRouter } = require('./secretaryRoutes');
const { registerGradingSocket } = require('./gradingSocket');
const { createAcademicReportJobs } = require('./academicReportJobs');
const { buildSdmsClasses, normalizeSdmsConfiguration } = require('./sdmsStructure');
const { buildBrandedEmailHtml, buildWhatsAppMessage } = require('./messageTemplates');
const { resolveWhatsAppChatId } = require('./whatsappUtils');
const { normalizeAcademicYearClosePayload, buildArchivedYearSnapshot, resolveArchiveDatabaseName } = require('./academicYearCloseLogic');
const { buildArchivePoolConfig, resolveArchiveDatabaseSchema } = require('./db');
const { archiveAcademicYearSnapshot } = require('./academicYearArchive');
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { isIP } = require('node:net');



const whatsappModule = (() => {
  try {
    return require('whatsapp-web.js');
  } catch (error) {
    console.warn('[FKAMS WhatsApp] whatsapp-web.js is not installed. WhatsApp notifications are disabled until the package is available.');
    return null;
  }
})();
const { Client, LocalAuth } = whatsappModule || {};
const qrcode = (() => {
  try {
    return require('qrcode-terminal');
  } catch (error) {
    return null;
  }
})();
const fs = require('fs');
const multer = require('multer');
const PDFDocument = require('pdfkit');
const sharp = require('sharp');
const QRCode = require('qrcode');

const app = express();
const httpServer = http.createServer(app);

const port = Number(process.env.PORT || 4000);
const uploadDirectory = path.join(__dirname, 'uploads');
const secretaryPrivateUploadDirectory = path.join(__dirname, 'secretary-private-uploads');
const chatUploadDirectory = path.join(__dirname, 'private-chat-uploads');
const schoolUploadDirectory = path.join(uploadDirectory, 'schools');
const inoniLogoPath = path.join(__dirname, '..', 'frontend', 'public', 'inoni-logo.png');
const defaultSchoolName = process.env.SCHOOL_NAME || 'Forever King Academy';
fs.mkdirSync(uploadDirectory, { recursive: true });
fs.mkdirSync(secretaryPrivateUploadDirectory, { recursive: true });
fs.mkdirSync(chatUploadDirectory, { recursive: true });
fs.mkdirSync(schoolUploadDirectory, { recursive: true });
const upload = multer({ dest: uploadDirectory, limits: { fileSize: 10 * 1024 * 1024 } });
const schoolUpload = multer({
  dest: schoolUploadDirectory,
  limits: { fileSize: 5 * 1024 * 1024, files: 3 },
  fileFilter: (_req, file, callback) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype);
    callback(allowed ? null : Object.assign(new Error('Upload a JPG, PNG, or WebP image.'), { statusCode: 400 }), allowed);
  },
});
const chatUpload = multer({
  dest: chatUploadDirectory,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const allowed = /^(image\/|video\/|audio\/|application\/(pdf|msword|vnd\.|zip)|text\/plain)/i.test(file.mimetype);
    callback(allowed ? null : Object.assign(new Error('Choose an image, video, audio recording or document.'), { statusCode: 400 }), allowed);
  },
});
const studyTripMediaExtensions = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
};
const studyTripUpload = multer({
  storage: multer.diskStorage({
    destination: uploadDirectory,
    filename: (_req, file, callback) => callback(
      null,
      `${crypto.randomUUID()}${studyTripMediaExtensions[file.mimetype] || ''}`,
    ),
  }),
  limits: { fileSize: 100 * 1024 * 1024, files: 11 },
  fileFilter: (_req, file, callback) => {
    const allowed = Object.hasOwn(studyTripMediaExtensions, file.mimetype);
    callback(allowed ? null : Object.assign(new Error('Upload JPG, PNG, WebP photos or MP4, WebM, MOV videos.'), { statusCode: 400 }), allowed);
  },
});
const blendedVideoUpload = multer({
  storage: multer.diskStorage({
    destination: uploadDirectory,
    filename: (_req, file, callback) => callback(
      null,
      `${crypto.randomUUID()}${studyTripMediaExtensions[file.mimetype] || ''}`,
    ),
  }),
  limits: { fileSize: 100 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    const allowed = ['video/mp4', 'video/webm', 'video/quicktime'].includes(file.mimetype);
    callback(allowed ? null : Object.assign(new Error('Upload an MP4, WebM, or MOV video.'), { statusCode: 400 }), allowed);
  },
});
const isValidTeacherPlanUnitImage = (value) => value == null || value === ''
  || /^\/uploads\/[a-f0-9-]{36}-teacher-plan-unit\.jpg$/i.test(String(value));
const teacherPlanUnitImageUpload = multer({
  storage: multer.diskStorage({
    destination: uploadDirectory,
    filename: (_req, _file, callback) => callback(null, `${crypto.randomUUID()}-teacher-plan-unit.jpg`),
  }),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype);
    callback(allowed ? null : Object.assign(new Error('Choose a JPG, PNG, or WebP unit image.'), { statusCode: 400 }), allowed);
  },
});
const jwtSecret = process.env.JWT_SECRET;
const isLocalDevelopment = process.env.NODE_ENV !== 'production';
const configuredOrigins = (process.env.FRONTEND_ORIGIN || (isLocalDevelopment ? 'http://localhost:5173' : 'https://inoni.rw'))
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);
const allowedOrigin = configuredOrigins[0] || (isLocalDevelopment ? 'http://localhost:5173' : 'https://inoni.rw');
const allowedOrigins = new Set([
  ...configuredOrigins,
  'https://inoni.rw',
  'https://www.inoni.rw',
  ...(isLocalDevelopment ? [
    'http://localhost:5173',
    'http://localhost:5174',
    'http://localhost:5175',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5174',
    'http://127.0.0.1:5175',
  ] : []),
].filter(Boolean));
const gradingIo = new SocketIOServer(httpServer, {
  cors: {
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin) || isLocalDevelopmentOrigin(origin)) return callback(null, true);
      callback(new Error('Origin is not allowed.'));
    },
    credentials: true,
  },
});
let academicReportJobs = null;
function isLocalDevelopmentOrigin(origin) {
  if (!isLocalDevelopment) return false;
  try {
    const url = new URL(origin);
    if (url.protocol !== 'http:' || !Number(url.port) || url.origin !== origin) return false;
    if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return true;
    if (isIP(url.hostname) !== 4) return false;

    const [first, second] = url.hostname.split('.').map(Number);
    return first === 10
      || (first === 172 && second >= 16 && second <= 31)
      || (first === 192 && second === 168)
      || (first === 169 && second === 254);
  } catch {
    return false;
  }
}
const otpChannel = process.env.OTP_CHANNEL === 'sms' ? 'sms' : 'email';
const otpExpiresMinutes = Math.max(1, Number(process.env.OTP_EXPIRES_MINUTES || 5));
const schoolSignupOtpExpiresMinutes = 5;
const otpMaxAttempts = Math.max(1, Number(process.env.OTP_MAX_ATTEMPTS || 5));
const smtpPassword = String(process.env.SMTP_PASSWORD || '').replace(/\s/g, '');
const emailConfigured = Boolean(
  process.env.SMTP_HOST
  && process.env.SMTP_USER
  && smtpPassword.length >= 16
  && !/^your-|^replace-/i.test(smtpPassword),
);
const whatsappEnabled = String(process.env.WHATSAPP_ENABLED || '').toLowerCase() === 'true' && Boolean(Client && LocalAuth);
const whatsappDelayMs = Number(process.env.WHATSAPP_DELAY_MS || 3000);
const whatsappDefaultCountryCode = String(process.env.WHATSAPP_DEFAULT_COUNTRY_CODE || '250').replace(/\D/g, '') || '250';
let whatsappClient = null;
let whatsappReady = false;
let whatsappInitializing = false;

if (!jwtSecret) {
  console.warn('JWT_SECRET is not set. Login endpoints are disabled until the environment is configured.');
}

const pool = createPool();
const archiveDatabaseName = resolveArchiveDatabaseName();
const archiveDatabaseSchema = resolveArchiveDatabaseSchema();
const archivePool = (process.env.ARCHIVE_DATABASE_URL || process.env.ARCHIVE_DB_HOST)
  ? createPool({
    archive: true,
    ...(buildArchivePoolConfig()),
  })
  : pool;
const archiveTable = (table) => `"${archiveDatabaseSchema}"."${table}"`;

async function ensureArchiveDatabaseExists() {
  if (archivePool === pool) return;
  await archivePool.query(`CREATE SCHEMA IF NOT EXISTS "${archiveDatabaseSchema}"`);
  await archivePool.query(`CREATE TABLE IF NOT EXISTS ${archiveTable('academic_year_archives')} (
      id BIGSERIAL PRIMARY KEY,
      academic_year_id BIGINT NOT NULL UNIQUE,
      archive_name VARCHAR(100) NOT NULL,
      archive_status VARCHAR(20) NOT NULL DEFAULT 'ready',
      archive_note TEXT NULL,
      created_by BIGINT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
  await archivePool.query(`CREATE UNIQUE INDEX IF NOT EXISTS academic_year_archives_year_key ON ${archiveTable('academic_year_archives')} (academic_year_id)`);
  await archivePool.query(`CREATE TABLE IF NOT EXISTS ${archiveTable('academic_year_archive_records')} (
      id BIGSERIAL PRIMARY KEY,
      academic_year_id BIGINT NOT NULL,
      academic_year_name VARCHAR(100) NOT NULL,
      school_id BIGINT NULL,
      source_table VARCHAR(128) NOT NULL,
      record_data JSONB NOT NULL,
      archived_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
  await archivePool.query(`CREATE INDEX IF NOT EXISTS academic_year_archive_records_lookup ON ${archiveTable('academic_year_archive_records')} (academic_year_id, school_id, source_table, id)`);
  await archivePool.query(`CREATE TABLE IF NOT EXISTS ${archiveTable('school_deletion_archives')} (
      school_id BIGINT PRIMARY KEY,
      requested_by BIGINT NOT NULL,
      requested_at TIMESTAMP NOT NULL,
      delete_after TIMESTAMP NOT NULL,
      previous_status VARCHAR(40) NOT NULL,
      record_count BIGINT NOT NULL,
      archived_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
  await archivePool.query(`CREATE TABLE IF NOT EXISTS ${archiveTable('school_deletion_archive_records')} (
      id BIGSERIAL PRIMARY KEY,
      school_id BIGINT NOT NULL,
      source_table VARCHAR(128) NOT NULL,
      record_data JSONB NOT NULL,
      archived_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
  await archivePool.query(`CREATE INDEX IF NOT EXISTS school_deletion_archive_lookup
    ON ${archiveTable('school_deletion_archive_records')} (school_id, source_table, id)`);
}

const archiveReadyPromise = ensureArchiveDatabaseExists()
  .then(() => true)
  .catch((error) => {
    console.warn('[FKAMS archive] Archive database setup skipped:', error.message);
    return false;
  });

async function ensurePermissionRequestsTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS permission_requests (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      requester_id INT UNSIGNED NOT NULL,
      requester_role VARCHAR(40) NOT NULL,
      student_id INT UNSIGNED NULL,
      title VARCHAR(180) NOT NULL,
      reason VARCHAR(240) NOT NULL,
      description TEXT NULL,
      attachment_path VARCHAR(255) NULL,
      status ENUM('pending', 'approved', 'denied') NOT NULL DEFAULT 'pending',
      permission_start DATE NULL,
      permission_end DATE NULL,
      approved_by INT UNSIGNED NULL,
      decision_note TEXT NULL,
      qr_token CHAR(36) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_permission_qr (qr_token),
      KEY idx_permission_status (status),
      KEY idx_permission_requester (requester_id),
      KEY idx_permission_student (student_id),
      CONSTRAINT fk_permission_requester FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_permission_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE SET NULL,
      CONSTRAINT fk_permission_approver FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await pool.query(`
    SELECT setval(
      pg_get_serial_sequence('permission_requests', 'id'),
      GREATEST(COALESCE(MAX(id), 1), 1),
      COUNT(*) > 0
    )
    FROM permission_requests
  `);
}

async function ensureSecurityGuardTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS security_guard_permissions (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      title VARCHAR(180) NOT NULL,
      description TEXT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      granted_by INT UNSIGNED NOT NULL,
      granted_to INT UNSIGNED NULL,
      permission_start DATETIME NULL,
      permission_end DATETIME NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_guard_permission_enabled (enabled),
      KEY idx_guard_permission_dates (permission_start, permission_end),
      CONSTRAINT fk_guard_permission_granted_by FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_guard_permission_granted_to FOREIGN KEY (granted_to) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS security_visit_requests (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      visitor_type ENUM('guest','parent') NOT NULL,
      full_name VARCHAR(120) NOT NULL,
      email VARCHAR(190) NOT NULL,
      phone VARCHAR(30) NOT NULL,
      purpose VARCHAR(60) NOT NULL DEFAULT 'visit',
      arrival_time DATETIME NOT NULL,
      description TEXT NULL,
      student_name VARCHAR(120) NULL,
      photo_data MEDIUMTEXT NULL,
      status ENUM('pending','approved','rejected','out') NOT NULL DEFAULT 'pending',
      review_comment TEXT NULL,
      reviewed_by INT UNSIGNED NULL,
      reviewed_at DATETIME NULL,
      created_by INT UNSIGNED NULL,
      language ENUM('en','fr','rw') NOT NULL DEFAULT 'en',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_visit_status (status),
      KEY idx_visit_type (visitor_type),
      KEY idx_visit_email (email),
      CONSTRAINT fk_visit_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT fk_visit_reviewed_by FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query('ALTER TABLE security_guard_permissions ADD COLUMN IF NOT EXISTS granted_to INT UNSIGNED NULL AFTER granted_by');
  await pool.query('ALTER TABLE security_guard_permissions ADD COLUMN IF NOT EXISTS permission_start DATETIME NULL AFTER granted_to');
  await pool.query('ALTER TABLE security_guard_permissions ADD COLUMN IF NOT EXISTS permission_end DATETIME NULL AFTER permission_start');
  await pool.query('ALTER TABLE security_guard_permissions ADD COLUMN IF NOT EXISTS enabled BOOLEAN NOT NULL DEFAULT TRUE AFTER description');
  await pool.query('ALTER TABLE security_guard_permissions ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER permission_end');

  await pool.query('ALTER TABLE security_visit_requests ADD COLUMN IF NOT EXISTS review_comment TEXT NULL AFTER status');
  await pool.query('ALTER TABLE security_visit_requests ADD COLUMN IF NOT EXISTS reviewed_by INT UNSIGNED NULL AFTER review_comment');
  await pool.query('ALTER TABLE security_visit_requests ADD COLUMN IF NOT EXISTS reviewed_at DATETIME NULL AFTER reviewed_by');
  await pool.query('ALTER TABLE security_visit_requests ADD COLUMN IF NOT EXISTS created_by INT UNSIGNED NULL AFTER reviewed_at');
  await pool.query('ALTER TABLE security_visit_requests ADD COLUMN IF NOT EXISTS language ENUM(\'en\',\'fr\',\'rw\') NOT NULL DEFAULT \'en\' AFTER created_by');
}

async function getActiveSecurityGuardPermission() {
  try {
    const [rows] = await pool.query('SELECT id FROM security_guard_permissions WHERE enabled = TRUE AND permission_start <= NOW() AND permission_end >= NOW() ORDER BY created_at DESC LIMIT 1');
    return rows[0] || null;
  } catch (error) {
    if (error && error.code === 'ER_NO_SUCH_TABLE') return null;
    throw error;
  }
}

async function sendPermissionEmail({ to, subject, text, html, attachments, schoolName }) {
  if (!to || !String(to).includes('@')) {
    console.error(`[FKAMS email] ${subject}: recipient email address is missing or invalid; message was not sent.`);
    return null;
  }
  if (!emailConfigured) {
    console.error(`[FKAMS email] ${subject}: SMTP is not configured; message was not sent.`);
    return null;
  }

  const transporter = createSmtpTransport();
  const brandedAttachments = [
    ...(attachments || []),
    { filename: 'inoni-logo.png', path: inoniLogoPath, cid: 'inoni-brand-logo' },
  ];
  const delivery = await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to,
    subject,
    text,
    html: buildBrandedEmailHtml(html, { schoolName: schoolName || defaultSchoolName }),
    attachments: brandedAttachments,
  });
  console.info(`[FKAMS email] ${subject}: accepted=${delivery.accepted?.length || 0}, rejected=${delivery.rejected?.length || 0}, messageId=${delivery.messageId || 'none'}`);
  return 'email';
}

async function sendNotificationToUser({ recipientId, user, title, message, context, channels = ['email', 'sms', 'whatsapp'] }) {
  let recipient = user;
  if (!recipient) {
    const [[row]] = await pool.query(
      'SELECT full_name AS fullName, email, phone FROM users WHERE id = ? AND is_active = TRUE LIMIT 1',
      [recipientId],
    );
    recipient = row;
  }
  if (!recipient) {
    console.error(`[${context}] Notification recipient ${recipientId} is unavailable; email and WhatsApp were not sent.`);
    return;
  }

  const requestedChannels = [...new Set(channels.filter((channel) => ['email', 'sms', 'whatsapp'].includes(channel)))];
  const deliveryJobs = requestedChannels.map((channel) => ({
    channel,
    contact: recipient[channel === 'email' ? 'email' : 'phone'],
    promise: channel === 'email'
      ? recipient.email
        ? sendPermissionEmail({
          to: recipient.email,
          subject: title,
          text: message,
          html: `<h2 style="color:#1d7b91">${escapeHtml(title)}</h2><p>${escapeHtml(message).replace(/\n/g, '<br>')}</p>`,
        })
        : Promise.resolve(null)
      : channel === 'sms'
        ? recipient.phone
          ? sendEfasheSms({ to: recipient.phone, message: `${title}\n\n${message}`, msgRef: `INONI-NOTIFY-${recipientId}-${Date.now()}` })
          : Promise.resolve(null)
        : recipient.phone
          ? sendWhatsAppNotification({ to: recipient.phone, name: recipient.fullName, message: `${title}\n\n${message}` })
          : Promise.resolve(null),
  }));
  const deliveries = await Promise.allSettled(deliveryJobs.map(({ promise }) => promise));
  const result = {};
  for (const [index, delivery] of deliveries.entries()) {
    const { channel, contact } = deliveryJobs[index];
    if (!contact) {
      result[channel] = 'missing_contact';
      console.warn(`[${context}] ${channel} recipient contact is missing for user ${recipientId}.`);
    } else if (delivery.status === 'rejected') {
      result[channel] = 'not_sent';
      console.error(`[${context}] ${channel} delivery failed for user ${recipientId}: ${delivery.reason?.message || 'Unknown error.'}`);
    } else if (channel === 'email' ? delivery.value : delivery.value?.sent) {
      result[channel] = 'sent';
    } else {
      result[channel] = 'not_sent';
      console.error(`[${context}] ${channel} delivery did not complete for user ${recipientId}.`);
    }
  }
  return result;
}

async function notifyPermissionRequest({ request, recipientId, title, message }) {
  if (!recipientId) return null;
  await pool.query("INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, 'in_app', ?, ?, NOW())", [recipientId, title, message]);
  await sendNotificationToUser({ recipientId, title, message, context: 'FKAMS permission notification' });
  return { recipientId, title, message };
}

async function notifyPermissionDecision({ request, recipientId, status }) {
  const action = status === 'approved' ? 'approved' : 'denied';
  const title = status === 'approved' ? 'Permission request approved' : 'Permission request denied';
  const approver = request.approved_by_name ? ` Approved by ${request.approved_by_name}${request.approved_by_role ? ` (${request.approved_by_role.toUpperCase()})` : ''}.` : '';
  const period = status === 'approved' ? ` Valid from ${request.permission_start} until ${request.permission_end}.` : '';
  const message = `${request.title}: the permission request was ${action}.${approver}${period} ${request.decision_note ? request.decision_note : 'Please review the decision in the system.'}`;
  await notifyPermissionRequest({ request, recipientId, title, message });
  return { title, message };
}

function normalizeWhatsAppNumber(phoneNumber) {
  if (!phoneNumber) return null;
  const cleaned = String(phoneNumber).replace(/[^\d+]/g, '').replace(/^00/, '');
  if (!cleaned) return null;
  if (cleaned.startsWith('+')) return cleaned;
  if (cleaned.startsWith('0')) return `+${whatsappDefaultCountryCode}${cleaned.slice(1)}`;
  if (/^\d{9,12}$/.test(cleaned)) return `+${cleaned}`;
  return cleaned.startsWith('250') ? `+${cleaned}` : `+${whatsappDefaultCountryCode}${cleaned}`;
}

async function ensureWhatsAppClient() {
  if (!whatsappEnabled || !Client || !LocalAuth) return null;
  if (whatsappClient) return whatsappClient;
  if (whatsappInitializing) {
    while (whatsappInitializing) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return whatsappClient;
  }

  whatsappInitializing = true;
  try {
    whatsappClient = new Client({
      authStrategy: new LocalAuth({ clientId: 'fkams-whatsapp' }),
      puppeteer: {
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
      },
    });

    whatsappClient.on('qr', (qr) => {
      if (qrcode) {
        qrcode.generate(qr, { small: true });
      }
      console.log('[FKAMS WhatsApp] Scan the QR code in the terminal to pair the WhatsApp session.');
    });

    whatsappClient.on('ready', () => {
      whatsappReady = true;
      console.log('[FKAMS WhatsApp] ready');
    });

    whatsappClient.on('auth_failure', () => {
      whatsappReady = false;
      console.log('[FKAMS WhatsApp] authentication failed.');
    });

    whatsappClient.on('disconnected', () => {
      whatsappReady = false;
      console.log('[FKAMS WhatsApp] disconnected.');
    });

    await whatsappClient.initialize();
    return whatsappClient;
  } catch (error) {
    console.error('[FKAMS WhatsApp] unable to initialize client:', error.message);
    whatsappClient = null;
    whatsappReady = false;
    return null;
  } finally {
    whatsappInitializing = false;
  }
}

async function sendWhatsAppNotification({ to, name, message, delayMs = whatsappDelayMs, includeGreeting = true, schoolName = defaultSchoolName }) {
  if (!to || !message) return { sent: false, reason: 'missing_contact_or_message' };
  if (!whatsappEnabled) {
    console.error('[FKAMS WhatsApp] delivery is disabled; message was not sent.');
    return { sent: false, reason: 'not_configured' };
  }
  const normalizedPhone = normalizeWhatsAppNumber(to);
  if (!normalizedPhone) {
    console.error('[FKAMS WhatsApp] recipient phone number is invalid; message was not sent.');
    return { sent: false, reason: 'invalid_phone' };
  }

  if (delayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  const client = await ensureWhatsAppClient();
  if (!client || !whatsappReady) {
    console.error(`[FKAMS WhatsApp] delivery unavailable for ${normalizedPhone}; message was not queued.`);
    return { sent: false, to: normalizedPhone, reason: 'client_unavailable' };
  }

  let sendStage = 'recipient lookup';
  try {
    const recipient = await client.getNumberId(normalizedPhone.replace(/\D/g, ''));
    if (!recipient) {
      console.warn(`[FKAMS WhatsApp] ${normalizedPhone} is not registered on WhatsApp.`);
      return { sent: false, to: normalizedPhone, reason: 'not_registered' };
    }
    const chatId = resolveWhatsAppChatId(recipient, normalizedPhone);
    if (!chatId) {
      console.error('[FKAMS WhatsApp] registered recipient did not provide a valid chat ID; message was not sent.');
      return { sent: false, to: normalizedPhone, reason: 'invalid_chat_id' };
    }
    const text = buildWhatsAppMessage({ name, message, includeGreeting, schoolName });
    sendStage = 'message send';
    await client.sendMessage(chatId, text);
    return { sent: true, to: normalizedPhone };
  } catch (error) {
    console.error(`[FKAMS WhatsApp] ${sendStage} failed:`, error.message);
    return { sent: false, to: normalizedPhone, reason: `${sendStage.replaceAll(' ', '_')}_failed` };
  }
}

function schoolCommunicationLink() {
  return `${allowedOrigin.replace(/\/+$/, '')}/?page=notices`;
}

function buildSchoolCommunicationNotice({ recipientName, message, outcome = 'invitation' }) {
  const name = recipientName || 'FKAMS user';
  const link = schoolCommunicationLink();
  if (outcome === 'present') {
    return { subject: `Thank you for attending: ${message.title}`, text: `Dear ${name}, Forever King Academy thanks you for attending the meeting "${message.title}" and for your valuable contributions.\n\nOpen Forever King Academy: ${link}`, link };
  }
  if (outcome === 'absent') {
    return { subject: `Meeting attendance: ${message.title}`, text: `Dear ${name}, Forever King Academy notes that you did not attend the meeting "${message.title}". Please make every effort to attend future meetings.\n\nOpen Forever King Academy: ${link}`, link };
  }

  const meetingTime = message.messageType === 'meeting' && message.startsAt
    ? `\nMeeting time: ${new Date(message.startsAt).toLocaleString()}.`
    : '';
  const intro = message.messageType === 'meeting'
    ? `you are invited to a meeting at Forever King Academy: ${message.title}.${meetingTime}`
    : `you have a new announcement from Forever King Academy: ${message.title}.`;
  return { subject: message.title, text: `Dear ${name}, ${intro}\n\n${message.body}\n\nOpen Forever King Academy: ${link}`, link };
}

async function sendSchoolCommunicationNotification({ recipient, message, outcome = 'invitation' }) {
  const notice = buildSchoolCommunicationNotice({ recipientName: recipient.fullName, message, outcome });
  const deliveries = [];
  if (recipient.email) {
    deliveries.push(sendPermissionEmail({
      to: recipient.email,
      subject: notice.subject,
      text: notice.text,
      html: `<div style="font-family:Arial,sans-serif;max-width:600px;padding:24px"><p>${escapeHtml(notice.text).replace(/\n/g, '<br>')}</p><p><a href="${escapeHtml(notice.link)}">Open Forever King Academy</a></p></div>`,
    }));
  }
  if (recipient.phone) {
    deliveries.push(sendWhatsAppNotification({ to: recipient.phone, name: recipient.fullName, message: notice.text, includeGreeting: false }));
    deliveries.push(sendEfasheSms({
      to: recipient.phone,
      message: notice.text,
      msgRef: `INONI-COMM-${recipient.id || recipient.userId || 'USER'}-${Date.now()}`,
    }).catch((error) => {
      console.error(`[FKAMS school communication] Efashe SMS delivery failed: ${error.message}`);
      return { sent: false };
    }));
  }
  const results = await Promise.allSettled(deliveries);
  results.forEach((result) => {
    if (result.status === 'rejected') console.error(`[FKAMS school communication] ${result.reason?.message || 'Notification delivery failed.'}`);
  });
}

function buildVisitorRequestMessage({ name, status, language = 'en', actorLabel = 'review team' }) {
  const schoolName = 'Forever King Academy';
  const messages = {
    pending: {
      en: `Hello ${name}, your request has been received and is waiting for review by the school guard and admin team.`,
      fr: `Bonjour ${name}, votre demande a bien été reçue et est en attente de validation par le personnel de sécurité et l'administration.`,
      rw: `Muraho ${name}, icyifuzo cyawe cyanditswe kandi kirategerezwa kugenzurwa n'abashinzwe umutekano n'abayobozi.`,
    },
    approved: {
      en: `Hello ${name}, your request has been approved by ${actorLabel}. You are allowed to enter ${schoolName}.`,
      fr: `Bonjour ${name}, votre demande a été approuvée par ${actorLabel}. Vous êtes autorisé à entrer dans ${schoolName}.`,
      rw: `Muraho ${name}, icyifuzo cyawe cyemewe na ${actorLabel}. Uremererwa kwinjira muri ${schoolName}.`,
    },
    rejected: {
      en: `Hello ${name}, your request was not approved by ${actorLabel}. Please contact admin at admin@fkacademy.rw for more information.`,
      fr: `Bonjour ${name}, votre demande n'a pas été approuvée par ${actorLabel}. Veuillez contacter l'administrateur à admin@fkacademy.rw pour plus d'informations.`,
      rw: `Muraho ${name}, icyifuzo cyawe nticyemewe na ${actorLabel}. Mwambaze admin kuri admin@fkacademy.rw kugira mubone ibisobanuro.`,
    },
    out: {
      en: `Hello ${name}, thank you for visiting ${schoolName}. We wish you a safe journey home.`,
      fr: `Bonjour ${name}, merci pour votre visite à ${schoolName}. Nous vous souhaitons un bon retour chez vous.`,
      rw: `Muraho ${name}, tubashimiye kuza kwa ${schoolName}. Tubifurije urugendo ruhire.`,
    },
  };
  return messages[status]?.[language] || messages.pending[language] || messages.pending.en;
}

async function sendVisitorRequestNotification({ email, phone, name, status, language = 'en', actorLabel = 'review team' }) {
  const subject = status === 'approved' ? 'Visit approved' : status === 'rejected' ? 'Visit request update' : status === 'out' ? 'Visit ended' : 'Visit request received';
  const text = buildVisitorRequestMessage({ name, status, language, actorLabel });
  const deliveries = [];

  if (email && String(email).includes('@')) {
    deliveries.push(sendPermissionEmail({
      to: email,
      subject,
      text,
      html: `<div style="font-family:Arial,sans-serif;max-width:600px;padding:24px;border-radius:12px;background:#f6fbff"><h2 style="color:#1d7b91;margin-bottom:8px">${escapeHtml(subject)}</h2><p>${escapeHtml(text)}</p></div>`,
    }).then(() => 'email'));
  }

  if (phone && String(phone).match(/\d/)) {
    deliveries.push(sendWhatsAppNotification({
      to: phone,
      name,
      message: text,
    }).then(() => 'WhatsApp'));
  }

  const results = await Promise.allSettled(deliveries);
  results.forEach((result) => {
    if (result.status === 'rejected') console.error(`[FKAMS visitor notification] ${result.reason?.message || 'Delivery failed.'}`);
  });
  return text;
}

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https:', 'http:'],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      connectSrc: ["'self'", 'http://localhost:5173', 'http://127.0.0.1:5173'],
      upgradeInsecureRequests: [],
    },
  },
}));
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.has(origin) || isLocalDevelopmentOrigin(origin)) {
      callback(null, true);
      return;
    }

    callback(new Error(`Not allowed by CORS: ${origin}`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Idempotency-Key'],
}));
const rateLimitWindowMs = 60 * 1000;
const rateLimitMaxRequests = 120;
const rateLimitStore = new Map();
app.use((req, res, next) => {
  const key = `${req.ip || 'unknown'}:${req.path}`;
  const now = Date.now();
  const bucket = rateLimitStore.get(key) || { count: 0, resetAt: now + rateLimitWindowMs };
  if (now > bucket.resetAt) {
    bucket.count = 0;
    bucket.resetAt = now + rateLimitWindowMs;
  }
  bucket.count += 1;
  const isUssdCallback = req.path === '/' || req.path === '/api/ussd';
  const requestLimit = isUssdCallback ? 30 : rateLimitMaxRequests;
  if (bucket.count > requestLimit) {
    res.set('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
    if (isUssdCallback) {
      return res.type('text/plain; charset=utf-8').status(429).send('END Too many requests. Please try again later.');
    }
    return res.status(429).json({ error: 'Too many requests. Please try again later.' });
  }
  rateLimitStore.set(key, bucket);
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '8kb' }));
app.use('/api/ai-insights', createSchoolAIAnalyticsRouter({
  pool,
  requireAuth,
  authorize,
  teacherCanAccessStudent,
  sendNotificationToUser,
}));
const sensitiveUploadExtensions = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|rtf|zip|rar|7z)$/i;
app.use('/uploads', (req, res, next) => {
  if (/^\/schools\//i.test(req.path)) return next();
  if (sensitiveUploadExtensions.test(req.path)) {
    return requireAuth(req, res, () => {
      res.set('Cache-Control', 'private, no-store');
      res.set('X-Content-Type-Options', 'nosniff');
      return next();
    });
  }
  res.set('X-Content-Type-Options', 'nosniff');
  return next();
});
app.use('/uploads/schools', express.static(schoolUploadDirectory, { fallthrough: false }));
app.use('/uploads', express.static(uploadDirectory, { dotfiles: 'deny', fallthrough: false }));

const loginAttempts = new Map();
const otpRequests = new Map();
function validateLogin(body) {
  if (!body || typeof body.identifier !== 'string' || typeof body.password !== 'string') return 'Email/student admission code and password are required.';
  if (!/^[^\s]{3,190}$/.test(body.identifier.trim())) return 'Enter a valid email or student admission code.';
  if (body.password.length < 8) return 'Password must be at least 8 characters.';
  return null;
}
function maskDestination(value, channel) {
  if (channel === 'sms') return value ? `${value.slice(0, 3)}****${value.slice(-2)}` : '';
  const [name, domain] = value.split('@');
  return `${name.slice(0, 2)}***@${domain}`;
}
function phoneDigits(value) {
  return String(value || '').replace(/\D/g, '');
}
function phoneCandidates(value) {
  const digits = phoneDigits(value);
  if (!digits) return [];
  const international = digits.startsWith('250')
    ? digits
    : digits.startsWith('0')
      ? `250${digits.slice(1)}`
      : digits;
  const local = international.startsWith('250') ? `0${international.slice(3)}` : digits;
  return [...new Set([digits, international, local].filter(Boolean))];
}
let efasheAccessToken = null;
let efasheAccessTokenExpiresAt = 0;

function normalizeEfasheMsisdn(value) {
  const digits = phoneDigits(value);
  if (!digits) return null;
  if (digits.startsWith('250') && digits.length >= 11) return digits;
  if (digits.startsWith('0') && digits.length >= 10) return `250${digits.slice(1)}`;
  if (digits.length >= 8) return digits;
  return null;
}

async function getEfasheAccessToken() {
  const apiUsername = process.env.EFASHE_API_USERNAME?.trim();
  const apiPassword = process.env.EFASHE_API_PASSWORD?.trim();
  if (!apiUsername || !apiPassword) throw new Error('Efashe SMS credentials are not configured.');
  if (efasheAccessToken && efasheAccessTokenExpiresAt > Date.now() + 60_000) return efasheAccessToken;

  const baseUrl = (process.env.EFASHE_API_BASE_URL || 'https://messaging.efashe.com/rw/api/v1').replace(/\/$/, '');
  const response = await fetch(`${baseUrl}/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ api_username: apiUsername, api_password: apiPassword }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.success === false) {
    throw new Error(payload?.message || 'Efashe authentication failed.');
  }
  const token = payload?.data?.access_token || payload?.access_token;
  if (!token) throw new Error('Efashe authentication returned no access token.');
  efasheAccessToken = token;
  const expiresAt = payload?.data?.expires_at || payload?.expires_at
    ? Date.parse(payload?.data?.expires_at || payload?.expires_at)
    : 0;
  efasheAccessTokenExpiresAt = Number.isFinite(expiresAt) && expiresAt ? expiresAt : Date.now() + 50 * 60_000;
  return token;
}

async function sendEfasheSms({ to, message, msgRef }) {
  const msisdn = normalizeEfasheMsisdn(to);
  if (!msisdn || !message) return { sent: false, reason: 'missing_contact_or_message' };
  const baseUrl = (process.env.EFASHE_API_BASE_URL || 'https://messaging.efashe.com/rw/api/v1').replace(/\/$/, '');
  const token = await getEfasheAccessToken();
  const response = await fetch(`${baseUrl}/mt/single`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      msisdn,
      message,
      msgRef: msgRef || `INONI-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      sender_id: process.env.EFASHE_SENDER_ID?.trim() || null,
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.success === false) {
    throw new Error(payload?.message || `Efashe SMS delivery failed (${response.status}).`);
  }
  return { sent: true, msgRef: payload?.msgRef || msgRef || null, gatewayRef: payload?.gatewayRef || null };
}
function createOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}
function hashOtp(code) {
  return crypto.createHash('sha256').update(`${code}:${jwtSecret}`).digest('hex');
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[character]));
}
function distanceInMeters(latitudeOne, longitudeOne, latitudeTwo, longitudeTwo) {
  const earthRadius = 6371000;
  const toRadians = (value) => (Number(value) * Math.PI) / 180;
  const latitudeDelta = toRadians(Number(latitudeTwo) - Number(latitudeOne));
  const longitudeDelta = toRadians(Number(longitudeTwo) - Number(longitudeOne));
  const a = Math.sin(latitudeDelta / 2) ** 2 + Math.cos(toRadians(latitudeOne)) * Math.cos(toRadians(latitudeTwo)) * Math.sin(longitudeDelta / 2) ** 2;
  return earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function explainSmtpError(error) {
  const message = error && (error.message || String(error));
  const code = String(error?.code || '').toUpperCase();
  const responseCode = Number(error?.responseCode || 0);
  if (code === 'EAUTH' || responseCode === 535 || /535|5\.7\.9|WebLoginRequired|web login required|Invalid login/i.test(message || '')) {
    return 'Gmail rejected SMTP authentication. Check SMTP_USER and replace SMTP_PASSWORD with a valid 16-character Google App Password in Render. Do not use your normal Gmail password.';
  }
  if (code === 'EENVELOPE' || responseCode === 550 || /invalid recipient|no recipients|recipient address rejected/i.test(message || '')) {
    return 'The SMTP server rejected the recipient. Set the admin account email to a real inbox that can receive messages.';
  }
  if (['ECONNECTION', 'ECONNREFUSED', 'ETIMEDOUT', 'ESOCKET', 'EDNS'].includes(code)) {
    return 'The backend could not connect to SMTP. Check SMTP_HOST, SMTP_PORT, and SMTP_SECURE in Render.';
  }
  return 'SMTP delivery failed. Check the SMTP settings and backend logs in Render.';
}
function createSmtpTransport() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: process.env.SMTP_USER, pass: smtpPassword },
  });
}
async function sendHealthEmail({ to, subject, text, html }) {
  if (!emailConfigured) throw new Error('SMTP is not configured for email delivery.');
  if (!to || !String(to).includes('@')) throw new Error('The linked parent has no valid email address.');
  await sendPermissionEmail({ to, subject, text, html });
}
async function deliverOtp({ code, destination, channel, purpose = 'login' }) {
  if (channel === 'email' && process.env.SMTP_HOST && process.env.SMTP_USER && smtpPassword && !smtpPassword.includes('PUT_YOUR_')) {
    try {
      const registration = purpose === 'school_registration';
      const passwordReset = purpose === 'password_reset';
      const expiresMinutes = registration ? schoolSignupOtpExpiresMinutes : passwordReset ? 2 : otpExpiresMinutes;
      const subject = registration ? 'FKAMS school registration verification code' : passwordReset ? 'FKAMS password reset code' : 'FKAMS password verification code';
      const context = registration ? 'verify your school contact email' : passwordReset ? 'reset your password' : 'verify your account';
      const text = `Your FKAMS verification code is ${code}. Use it to ${context}. It expires in ${expiresMinutes} minutes.`;
      const delivery = await sendPermissionEmail({
        to: destination,
        subject,
        text,
        html: `<h2 style="color:#1d7b91">Your verification code</h2><p style="font-size:24px;font-weight:700;letter-spacing:6px">${escapeHtml(code)}</p><p>Use it to ${escapeHtml(context)}. It expires in ${expiresMinutes} minutes. If you did not request it, you can ignore this email.</p>`,
      });
      if (!delivery) throw new Error('Verification email was not delivered.');
      return;
    } catch (error) {
      const friendlyError = explainSmtpError(error);
      console.error(`[FKAMS SMTP] ${friendlyError} (code=${error?.code || 'unknown'}, response=${error?.responseCode || 'unknown'})`);
      throw Object.assign(new Error(friendlyError), { statusCode: 503 });
    }
  }
  if (channel === 'sms') {
    const provider = String(process.env.OTP_PROVIDER || '').toLowerCase();
    if (['efashe', 'efashe_sms', 'sms'].includes(provider) && process.env.EFASHE_API_USERNAME && process.env.EFASHE_API_PASSWORD) {
      try {
        await sendEfasheSms({
          to: destination,
          message: `Your FKAMS verification code is ${code}. It expires in ${otpExpiresMinutes} minutes.`,
          msgRef: `INONI-OTP-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        });
        return;
      } catch (error) {
        console.error(`[FKAMS SMS] Efashe delivery failed: ${error.message}`);
        throw Object.assign(new Error('SMS delivery failed. Check the Efashe SMS configuration.'), { statusCode: 503 });
      }
    }
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const from = process.env.TWILIO_FROM;
    if (['twilio', 'sms'].includes(String(process.env.OTP_PROVIDER || '').toLowerCase()) && accountSid && authToken && from) {
      const digits = phoneDigits(destination);
      const e164 = digits.startsWith('250')
        ? `+${digits}`
        : digits.startsWith('0')
          ? `+250${digits.slice(1)}`
          : `+${digits}`;
      const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          To: e164,
          From: from,
          Body: `Your FKAMS verification code is ${code}. It expires in ${otpExpiresMinutes} minutes.`,
        }),
      });
      if (!response.ok) {
        const detail = await response.text();
        console.error(`[FKAMS SMS] Twilio delivery failed (${response.status}): ${detail.slice(0, 300)}`);
        throw Object.assign(new Error('SMS delivery failed. Check the Twilio SMS configuration.'), { statusCode: 503 });
      }
      return;
    }
  }
  if (process.env.OTP_PROVIDER === 'console' || !process.env.OTP_PROVIDER) {
    console.log(`[FKAMS OTP] ${channel} to ${maskDestination(destination, channel)}: ${code}`);
    return;
  }
  throw Object.assign(new Error(channel === 'sms'
    ? 'SMS OTP delivery is not configured. Set OTP_PROVIDER=twilio and configure TWILIO_* values.'
    : 'OTP email delivery is not configured. Set OTP_PROVIDER=smtp and configure SMTP_* values.'), { statusCode: 503 });
}
async function deliverAdmissionNotice({ destination, phone, name, status, admissionNumber, username, temporaryPassword }) {
  const hasEmail = Boolean(destination && destination.includes('@'));
  if (!hasEmail && !phone) throw Object.assign(new Error('A parent email address or phone number is required before changing the application status.'), { statusCode: 422 });
  const approved = status === 'approved';
  const subject = approved ? 'FKAMS admission approved' : 'FKAMS admission application update';
  const text = approved
    ? `Dear parent, ${name}'s application has been approved. Admission number: ${admissionNumber}. ${hasEmail ? 'Please check your email for the secure first-login details.' : 'Please contact the school admissions office to receive the secure first-login details.'}`
    : `Dear parent, ${name}'s application was not approved at this time. Please contact Forever King Academy admissions for more information.`;
  if (hasEmail && emailConfigured) {
    const logoPath = path.join(__dirname, '..', 'frontend', 'public', 'forever.jpg');
    const logoUrl = fs.existsSync(logoPath) ? 'cid:fkams-logo' : (process.env.PUBLIC_LOGO_URL || `${allowedOrigin}/forever.jpg`);
    const html = approved
      ? `<div style="font-family:Arial,sans-serif;max-width:600px;color:#17333d"><img src="${escapeHtml(logoUrl)}" alt="Forever King Academy" style="max-width:220px;max-height:80px;object-fit:contain"><h2 style="color:#1d7b91">Application approved</h2><p>Dear parent,</p><p><strong>${escapeHtml(name)}</strong>'s application has been approved.</p><div style="background:#eef8f6;border-radius:10px;padding:16px"><p><strong>Admission number:</strong> ${escapeHtml(admissionNumber)}</p><p><strong>Login username:</strong> ${escapeHtml(username)}</p><p><strong>Default password:</strong> ${escapeHtml(temporaryPassword)}</p></div><p>Use the admission number as the username to access FKAMS. Please change the password after your first login.</p><p><a href="${escapeHtml(allowedOrigin)}" style="display:inline-block;background:#1d7b91;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Login now</a></p><p>Welcome to Forever King Academy.</p></div>`
      : `<div style="font-family:Arial,sans-serif;max-width:600px;color:#17333d"><img src="${escapeHtml(logoUrl)}" alt="Forever King Academy" style="max-width:220px;max-height:80px;object-fit:contain"><h2 style="color:#1d7b91">Application update</h2><p>Dear parent,</p><p>We are sorry to inform you that <strong>${escapeHtml(name)}</strong>'s application was not approved at this time.</p><p><a href="tel:+250788390989" style="display:inline-block;background:#1d7b91;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Contact admissions: +250 788 390 989</a></p></div>`;
    try {
      await sendPermissionEmail({ to: destination, subject, text, html, attachments: fs.existsSync(logoPath) ? [{ filename: 'forever.jpg', path: logoPath, cid: 'fkams-logo' }] : [] });
    } catch (error) {
      const friendlyError = explainSmtpError(error);
      console.error(`[FKAMS SMTP] ${friendlyError}`);
      throw new Error(friendlyError);
    }
  }
  else if (hasEmail) throw Object.assign(new Error('Gmail SMTP is not configured. The application status was not changed.'), { statusCode: 503 });

  let whatsappSent = false;
  if (phone) {
    const whatsappText = text;
    const result = await sendWhatsAppNotification({ to: phone, name: 'Parent/Guardian', message: whatsappText });
    whatsappSent = Boolean(result?.sent);
    if (!whatsappSent) {
      console.error('[FKAMS admission WhatsApp] Parent admission update was not delivered.');
      if (!hasEmail) throw Object.assign(new Error('WhatsApp could not deliver the parent admission update.'), { statusCode: 503 });
    }
  }
  return hasEmail && whatsappSent ? 'email and WhatsApp' : hasEmail ? 'email' : 'WhatsApp';
}
async function deliverApplicationReceived({ destination, phone, name, applicationId, reviewCode }) {
  const hasEmail = Boolean(destination && destination.includes('@'));
  if (!hasEmail && !phone) throw Object.assign(new Error('A parent email address or phone number is required.'), { statusCode: 422 });
  if (hasEmail && !emailConfigured) throw Object.assign(new Error('Gmail SMTP is not configured. The application was not submitted.'), { statusCode: 503 });
  const logoPath = path.join(__dirname, '..', 'frontend', 'public', 'forever.jpg');
  const logoUrl = fs.existsSync(logoPath) ? 'cid:fkams-logo' : (process.env.PUBLIC_LOGO_URL || `${allowedOrigin}/forever.jpg`);
  const safeName = escapeHtml(name);
  const text = `Congratulations. Dear parent, ${name}'s application was submitted successfully. Application number: ${applicationId}. ${hasEmail ? 'The review code and status-check instructions have been sent to your email.' : 'Please contact the school admissions office for application status updates.'}`;
  const emailText = `Congratulations. Dear parent, ${name}'s application was submitted successfully. Application number: ${applicationId}. Review code: ${reviewCode}. Use both on the Admissions Review card at ${allowedOrigin} to check whether the application is pending, approved, or rejected.`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:600px;color:#17333d"><img src="${escapeHtml(logoUrl)}" alt="Forever King Academy" style="max-width:220px;max-height:80px;object-fit:contain"><h2 style="color:#1d7b91">Congratulations, application submitted</h2><p>Dear parent,</p><p><strong>${safeName}</strong>'s application was submitted successfully.</p><div style="background:#eef8f6;border-radius:10px;padding:16px"><p>Our admissions team will review the application and contact you by email.</p><p><strong>Application number:</strong> ${applicationId}</p><p style="margin-bottom:0"><strong>Review code:</strong> ${escapeHtml(reviewCode)}</p></div><p>Open the Admissions Review card at ${escapeHtml(allowedOrigin)}, enter both values, and you will see whether the application is pending, approved, or rejected.</p></div>`;
  if (hasEmail) {
    try {
      await sendPermissionEmail({ to: destination, subject: 'Congratulations, FKAMS application submitted', text: emailText, html, attachments: fs.existsSync(logoPath) ? [{ filename: 'forever.jpg', path: logoPath, cid: 'fkams-logo' }] : [] });
    } catch (error) {
      const friendlyError = explainSmtpError(error);
      console.error(`[FKAMS SMTP] ${friendlyError}`);
      throw new Error(friendlyError);
    }
  }
  let whatsappSent = false;
  if (phone) {
    const result = await sendWhatsAppNotification({ to: phone, name: 'Parent/Guardian', message: text });
    whatsappSent = Boolean(result?.sent);
    if (!whatsappSent) {
      console.error('[FKAMS application WhatsApp] Parent application confirmation was not delivered.');
      if (!hasEmail) throw Object.assign(new Error('WhatsApp could not deliver the application confirmation.'), { statusCode: 503 });
    }
  }
  return hasEmail && whatsappSent ? 'email and WhatsApp' : hasEmail ? 'email' : 'WhatsApp';
}
async function notifyAdmission({ application, status, admissionNumber, username, temporaryPassword }) {
  return deliverAdmissionNotice({ destination: application.parent_email, phone: application.parent_phone, name: application.applicant_name, status, admissionNumber, username, temporaryPassword });
}
async function notifyAdmissionInSystem({ application, status, admissionNumber, studentUserId }) {
  const approved = status === 'approved';
  const message = approved
    ? `Application approved. Admission number: ${admissionNumber}. Please check your email for the secure first-login details.`
    : `Application rejected. ${application.reviewer_comment || 'Please contact the admissions office for more information.'}`;
  const inAppRecipients = new Set(studentUserId ? [Number(studentUserId)] : []);
  if (application.parent_email) {
    const [parentUsers] = await pool.query("SELECT id FROM users WHERE email = ? AND role = 'parent' AND is_active = TRUE", [application.parent_email]);
    for (const parent of parentUsers) {
      inAppRecipients.add(Number(parent.id));
    }
  }
  for (const recipientId of inAppRecipients) {
    await pool.query("INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, 'in_app', ?, ?, NOW())", [recipientId, approved ? 'Admission approved' : 'Admission rejected', message]);
  }
  return message;
}
async function createStudentForApplication(connection, application) {
  const admissionNumber = `FK-${new Date().getFullYear()}-${String(application.id).padStart(5, '0')}`;
  const username = admissionNumber.toLowerCase();
  const email = `student${application.id}@fkams.local`;
  const temporaryPassword = `FK${crypto.randomInt(100000, 1000000)}!`;
  const passwordHash = await bcrypt.hash(temporaryPassword, 12);
  const schoolId = application.school_id;
  const targetClassName = String(application.desired_class || '').trim() || 'Unassigned';
  const applicantPhotoKey = application.applicant_photo_key || null;
  const [userResult] = await connection.query('INSERT INTO users (full_name, username, email, password_hash, role, school_id, photo_key) VALUES (?, ?, ?, ?, \'student\', ?, ?)', [application.applicant_name, username, email, passwordHash, schoolId, applicantPhotoKey]);
  const qrToken = crypto.randomUUID();
  const [studentResult] = await connection.query(`INSERT INTO students (user_id, school_id, admission_number, full_name, gender, birthday, academic_year, class_name, parent_phone, qr_token, photo_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [userResult.insertId, schoolId, admissionNumber, application.applicant_name, application.gender || 'other', application.birthday || '2000-01-01', application.academic_year || String(new Date().getFullYear()), targetClassName, application.parent_phone, qrToken, applicantPhotoKey]);
  const [[classRow]] = await connection.query('SELECT id FROM classes WHERE name = ? AND academic_year = ? AND school_id = ? AND is_active = TRUE LIMIT 1', [targetClassName, application.academic_year, schoolId]);
  if (classRow) await connection.query('INSERT INTO student_classes (student_id, class_id, school_id, enrolled_at) VALUES (?, ?, ?, CURRENT_DATE) ON CONFLICT (student_id, class_id) DO NOTHING', [studentResult.insertId, classRow.id, schoolId]);
  await connection.query('UPDATE applications SET approved_student_id = ?, temporary_password = ? WHERE id = ?', [studentResult.insertId, temporaryPassword, application.id]);
  return { admissionNumber, username, temporaryPassword, qrToken, studentId: studentResult.insertId, userId: userResult.insertId };
}

async function resolveApplicationClassAssignment(connection, application, assignedClassId) {
  const academicYear = application.academic_year || String(new Date().getFullYear());
  const requestedClass = String(application.desired_class || '').trim();
  const [available] = await connection.query(`SELECT c.id, c.name, COALESCE(d.base_class, c.name) AS baseClass
    FROM classes c LEFT JOIN sdms d ON d.class_id = c.id AND d.entry_type = 'class'
    WHERE c.school_id = ? AND c.academic_year = ? AND c.is_active = TRUE
      AND (c.name = ? OR COALESCE(d.base_class, c.name) = ?)
    ORDER BY c.name`, [application.school_id, academicYear, requestedClass, requestedClass]);
  if (!available.length) {
    return { error: 'The requested class is not available in the active academic year.' };
  }
  if (Number.isInteger(assignedClassId) && assignedClassId > 0) {
    const selected = available.find((entry) => Number(entry.id) === Number(assignedClassId));
    if (!selected) {
      return { error: 'The selected class is not part of this student application.' };
    }
    return selected;
  }
  const exact = available.find((entry) => entry.name === requestedClass);
  if (exact) return exact;
  if (available.length === 1) return available[0];
  return { error: 'Choose the exact class suffix for this application before approving it.' };
}
async function processEnrollmentQueue() {
  const connection = await pool.getConnection();
  try {
    const [queued] = await connection.query("SELECT * FROM applications WHERE status = 'approved' AND approved_at <= DATE_SUB(NOW(), INTERVAL 24 HOUR) AND approved_student_id IS NULL ORDER BY approved_at ASC LIMIT 20");
    for (const queuedApplication of queued) {
      try {
        await connection.beginTransaction();
        const [[application]] = await connection.query("SELECT * FROM applications WHERE id = ? AND status = 'approved' AND approved_student_id IS NULL FOR UPDATE", [queuedApplication.id]);
        if (!application) { await connection.rollback(); continue; }
        const student = await createStudentForApplication(connection, application);
        await notifyAdmission({ application, status: 'approved', admissionNumber: student.admissionNumber, username: student.username, temporaryPassword: student.temporaryPassword });
        await connection.commit();
      } catch (error) { await connection.rollback(); console.error(`[FKAMS enrollment queue] ${error.message}`); }
    }
  } finally { connection.release(); }
}
function otpDestination(user, channel = otpChannel) {
  if (channel === 'sms') return user.phone;
  return user.email;
}
async function issueOtp(user, purpose = 'login', channelOverride = null) {
  const channel = channelOverride || otpChannel;
  const destination = otpDestination(user, channel);
  if (!destination) throw Object.assign(new Error(`No ${channel} destination is configured for this account.`), { statusCode: 422 });
  if (channel === 'email' && /@[^@]+\.local$/i.test(destination)) {
    throw Object.assign(new Error('This account uses a placeholder email address. Update it to a real inbox before requesting an OTP.'), { statusCode: 422 });
  }
  const otpRequestKey = `${user.id}:${purpose}`;
  const request = otpRequests.get(otpRequestKey);
  if (request && request.availableAt > Date.now()) throw Object.assign(new Error('Please wait before requesting another OTP.'), { statusCode: 429 });
  const code = createOtpCode();
  const challengeId = crypto.randomUUID();
  const expiresInSeconds = purpose === 'password_reset' ? 120 : otpExpiresMinutes * 60;
  await pool.query('UPDATE otp_challenges SET consumed_at = NOW() WHERE user_id = ? AND purpose = ? AND consumed_at IS NULL', [user.id, purpose]);
  await pool.query("INSERT INTO otp_challenges (id, user_id, purpose, code_hash, channel, destination_mask, expires_at) VALUES (?, ?, ?, ?, ?, ?, NOW() + (? * INTERVAL '1 second'))", [challengeId, user.id, purpose, hashOtp(code), channel, maskDestination(destination, channel), expiresInSeconds]);
  await deliverOtp({ code, destination, channel, purpose });
  otpRequests.set(otpRequestKey, { availableAt: Date.now() + 30 * 1000 });
  const serverNow = Date.now();
  return { challengeId, purpose, channel, destination: maskDestination(destination, channel), expiresInSeconds, serverNow, expiresAt: serverNow + expiresInSeconds * 1000 };
}
function schoolRegistrationFields(body) {
  const schoolName = String(body?.schoolName || '').trim();
  const province = String(body?.province || '').trim();
  const district = String(body?.district || '').trim();
  const sector = String(body?.sector || '').trim();
  const contactPerson = String(body?.contactPerson || '').trim();
  const phone = String(body?.phone || '').trim();
  const email = String(body?.email || '').trim().toLowerCase();
  if (!schoolName || schoolName.length > 180) return { error: 'School name is required and must be at most 180 characters.' };
  if (!province || !district || !sector) return { error: 'Province, district, and sector are required.' };
  if (!contactPerson || contactPerson.length > 120) return { error: 'Contact person is required and must be at most 120 characters.' };
  if (!/^\+?[0-9][0-9\s()-]{6,22}$/.test(phone)) return { error: 'Enter a valid phone number.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 190) return { error: 'Enter a valid email address.' };
  return { data: { schoolName, province, district, sector, contactPerson, phone, email } };
}
function validateSocialUrl(value, domains, label) {
  const text = String(value || '').trim();
  if (!text) return { value: null };
  if (text.length > 500) return { error: `${label} link is too long.` };
  try {
    const url = new URL(text);
    const hostname = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || !domains.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`))) {
      return { error: `Enter a valid HTTPS ${label} link.` };
    }
    return { value: url.toString() };
  } catch {
    return { error: `Enter a valid HTTPS ${label} link.` };
  }
}
function schoolCodeFromName(name) {
  const prefix = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'SCHOOL';
  return `${prefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}
function schoolUploadFiles(files = {}) {
  return Object.values(files).flat();
}
async function discardSchoolUploads(files = {}) {
  await Promise.all(schoolUploadFiles(files).map(async (file) => {
    try { await fs.promises.rm(file.path, { force: true }); } catch (error) {
      if (error.code !== 'ENOENT') console.error(`Unable to remove temporary school image ${file.path}: ${error.message}`);
    }
  }));
}
async function storeSchoolImage(file) {
  const handle = await fs.promises.open(file.path, 'r');
  let header;
  try {
    header = Buffer.alloc(12);
    await handle.read(header, 0, 12, 0);
  } finally {
    await handle.close();
  }
  let extension = '';
  if (file.mimetype === 'image/jpeg' && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) extension = '.jpg';
  if (file.mimetype === 'image/png' && header.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) extension = '.png';
  if (file.mimetype === 'image/webp' && header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP') extension = '.webp';
  if (!extension) throw Object.assign(new Error('One of the uploaded files is not a valid JPG, PNG, or WebP image.'), { statusCode: 400 });
  const filename = `${crypto.randomUUID()}${extension}`;
  const destination = path.join(schoolUploadDirectory, filename);
  const apiOrigin = (process.env.PUBLIC_API_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${port}`)
    .replace(/\/+$/, '')
    .replace(/\/api$/i, '');
  let parsedOrigin;
  try { parsedOrigin = new URL(apiOrigin); } catch {
    throw Object.assign(new Error('PUBLIC_API_URL must be a valid HTTP or HTTPS backend origin.'), { statusCode: 503 });
  }
  if (!['http:', 'https:'].includes(parsedOrigin.protocol)) throw new Error('PUBLIC_API_URL must be an HTTP or HTTPS backend origin.');
  await fs.promises.rename(file.path, destination);
  return { url: `${apiOrigin}/uploads/schools/${filename}`, path: destination };
}
function schoolSignupUploadMiddleware(req, res, next) {
  schoolUpload.fields([
    { name: 'logo', maxCount: 1 },
    { name: 'photoOne', maxCount: 1 },
    { name: 'photoTwo', maxCount: 1 },
  ])(req, res, (error) => {
    if (!error) return next();
    discardSchoolUploads(req.files).finally(() => {
      res.status(error.statusCode || 400).json({ error: error.message || 'Unable to receive the school images.' });
    });
  });
}
async function requireSchoolSignupToken(req, res, next) {
  if (!jwtSecret) return res.status(503).json({ error: 'School registration is not configured.' });
  const token = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : '';
  try {
    const payload = jwt.verify(token, jwtSecret);
    if (payload.purpose !== 'school_signup' || !/^[0-9a-f-]{36}$/i.test(payload.challengeId || '')) {
      return res.status(401).json({ error: 'Verify the registration email before adding school details.' });
    }
    const [rows] = await pool.query(`SELECT id, email FROM school_signup_challenges
      WHERE id = ? AND verified_at IS NOT NULL AND consumed_at IS NULL LIMIT 1`, [payload.challengeId]);
    if (!rows.length) return res.status(401).json({ error: 'Email verification is missing or this school profile was already created.' });
    req.schoolSignupChallengeId = payload.challengeId;
    runWithSchoolContext({
      allowAuthLookup: true,
      schoolSignupEmail: rows[0].email,
    }, next);
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'The school registration session has expired. Verify your email again.' });
    }
    console.error('School registration token check failed:', error);
    res.status(503).json({ error: 'Unable to verify the school registration session.' });
  }
}
async function signUser(user) {
  const auditSessionId = crypto.randomUUID();
  await pool.query('INSERT INTO audit_sessions (id, user_id, login_at, last_seen_at) VALUES (?, ?, NOW(), NOW())', [auditSessionId, user.id]);
  const role = normalizeRole(user.role);
  const token = jwt.sign({ sub: user.id, role, name: user.full_name, schoolId: user.school_id ?? user.schoolId ?? null, auditSessionId }, jwtSecret, { expiresIn: '8h' });
  return { token, auditSessionId, user: { id: user.id, name: user.full_name, email: user.email, phone: user.phone || null, photoKey: user.photo_key || user.photoKey || null, role, schoolId: user.school_id ?? user.schoolId ?? null } };
}
function requireAuth(req, res, next) {
  if (!jwtSecret) return res.status(503).json({ error: 'Authentication is not configured.' });
  const token = req.headers.authorization?.replace('Bearer ', '');
  try {
    req.user = jwt.verify(token, jwtSecret);
    req.user.role = normalizeRole(req.user.role);
    const userContext = {
      schoolId: getEffectiveSchoolId(req.user),
      userId: req.user.sub,
      platformAdmin: isPlatformAdminRole(req.user.role),
      authenticated: true,
    };
    return runWithSchoolContext(userContext, async () => {
      try {
        const [[account]] = await runWithSchoolContext(
          { ...userContext, allowAuthLookup: true },
          () => pool.query(`SELECT account.role, account.is_active AS "isActive",
              account.school_id AS "schoolId", school.status AS "schoolStatus"
            FROM users account LEFT JOIN schools school ON school.id = account.school_id
            WHERE account.id = ? LIMIT 1`, [req.user.sub]),
        );
        if (!account || !account.isActive || normalizeRole(account.role) !== req.user.role) {
          return res.status(401).json({ error: 'This account is no longer active. Sign in again.' });
        }
        if (!req.user.auditSessionId) {
          return res.status(401).json({ error: 'This session is no longer valid. Sign in again.' });
        }
        const [[session]] = await runWithSchoolContext(
          { ...userContext, allowAuthLookup: true },
          () => pool.query(
            'SELECT id FROM audit_sessions WHERE id = ? AND user_id = ? AND logout_at IS NULL LIMIT 1',
            [req.user.auditSessionId, req.user.sub],
          ),
        );
        if (!session) {
          return res.status(401).json({ error: 'This session has ended. Sign in again.' });
        }
        if (!isPlatformAdminRole(req.user.role)
          && (Number(account.schoolId) !== userContext.schoolId
            || !['active', 'approved'].includes(account.schoolStatus))) {
          return res.status(403).json({ error: 'This school account is suspended or unavailable.' });
        }
        const requestedYearHeader = req.headers['x-academic-year-id'];
        if (!requestedYearHeader) return next();
        const requestedYearId = Number(requestedYearHeader);
        if (!Number.isSafeInteger(requestedYearId) || requestedYearId <= 0) {
          return res.status(400).json({ error: 'X-Academic-Year-Id must be a positive integer.' });
        }
        const [[academicYear]] = await pool.query(
          'SELECT id, name, status FROM academic_years WHERE id = ? LIMIT 1',
          [requestedYearId],
        );
        if (!academicYear) return res.status(404).json({ error: 'Selected academic year was not found.' });
        if (academicYear.status === 'closed') {
          if (!(await archiveReadyPromise)) {
            return res.status(503).json({ error: `Archive database "${archiveDatabaseName}" is not ready.` });
          }
          return res.status(503).json({ error: 'Closed-year reads are not yet enabled across all pages; no live data was returned.' });
        }
        runWithSchoolContext({
          ...userContext,
          academicYearId: academicYear.id,
          academicYearName: academicYear.name,
          academicYearStatus: academicYear.status,
          readOnlyAcademicYear: false,
        }, next);
      } catch (error) {
        return next(error);
      }
    });
  } catch {
    return res.status(401).json({ error: 'A valid access token is required.' });
  }
}
function allowAuthenticationLookup(_req, _res, next) {
  runWithSchoolContext({ allowAuthLookup: true }, next);
}
app.use('/api/grading', createGradingRouter({
  pool, requireAuth, authorize,
  getReportQueue: () => academicReportJobs?.queue || null,
}));
const platformAdminRouter = createPlatformAdminRouter(pool, requireAuth, sendNotificationToUser, {}, {
  archivePool,
  archiveSchema: archiveDatabaseSchema,
  archiveReady: archiveReadyPromise,
  sendEmail: sendPermissionEmail,
  jwtSecret,
});
app.use('/api/platform-admin', platformAdminRouter);
app.use('/api/school-settlements', createSchoolSettlementAccountRouter(pool, requireAuth));
app.use('/api/school-storage', createSchoolStorageRouter({
  pool,
  requireAuth,
  sendEmail: sendPermissionEmail,
  jwtSecret,
}));
async function getUserSchoolId(userId) {
  const [[user]] = await pool.query('SELECT school_id AS schoolId FROM users WHERE id = ?', [userId]);
  const schoolId = Number(user?.schoolId);
  return Number.isSafeInteger(schoolId) && schoolId > 0 ? schoolId : null;
}
async function getPublishingSchoolId(user) {
  const schoolId = getEffectiveSchoolId(user) ?? await getUserSchoolId(user.sub);
  return schoolId;
}
async function userHasSchoolAccess(user, schoolId) {
  if (!Number.isInteger(Number(schoolId))) return false;
  if (isPlatformAdminRole(user.role)) return true;
  const userSchoolId = getEffectiveSchoolId(user);
  return userSchoolId !== null && Number(userSchoolId) === Number(schoolId);
}
async function resolveClientContentScope(req) {
  let user = null;
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (token) {
    try {
      user = jwt.verify(token, jwtSecret);
      user.role = normalizeRole(user.role);
    } catch { return { error: 'A valid access token is required.', status: 401 }; }
  }

  const schoolCode = String(req.query.schoolCode || '').trim().toUpperCase();
  let schoolId = null;
  if (schoolCode) {
    if (!/^[A-Z0-9-]{1,40}$/.test(schoolCode)) return { error: 'A valid school code is required.', status: 400 };
    const [[school]] = await pool.query("SELECT id FROM schools WHERE school_code = ? AND status IN ('active', 'approved') LIMIT 1", [schoolCode]);
    if (!school) return { error: 'This school is not currently available.', status: 404 };
    schoolId = Number(school.id);
    const assignedSchoolId = user ? getEffectiveSchoolId(user) : null;
    if (user && !isPlatformAdminRole(user.role) && assignedSchoolId !== schoolId) {
      return { error: 'You can only view public content for your school.', status: 403 };
    }
  } else if (req.query.schoolId !== undefined) {
    const requestedSchoolId = Number(req.query.schoolId);
    if (!Number.isSafeInteger(requestedSchoolId) || requestedSchoolId <= 0) return { error: 'A valid school is required.', status: 400 };
    if (!user || !isPlatformAdminRole(user.role)) return { error: 'Choose a school using its public school code.', status: 403 };
    schoolId = requestedSchoolId;
  } else if (user) {
    if (isPlatformAdminRole(user.role)) {
      schoolId = null;
    } else {
      const assignedSchoolId = Number(user.schoolId ?? user.school_id);
      schoolId = Number.isSafeInteger(assignedSchoolId) && assignedSchoolId > 0 ? assignedSchoolId : null;
      if (schoolId === null) return { error: 'This account is not assigned to a school.', status: 403 };
    }
  } else if (!user) {
    const [[defaultSchool]] = await pool.query("SELECT id FROM schools WHERE school_code = 'DEFAULT' OR school_name = 'Forever King Academy' ORDER BY CASE WHEN school_code = 'DEFAULT' THEN 0 ELSE 1 END, id LIMIT 1");
    if (!defaultSchool) return { error: 'The default school is not configured.', status: 503 };
    schoolId = Number(defaultSchool.id);
  }

  return {
    schoolId,
    context: user
      ? { schoolId, userId: Number(user.sub), platformAdmin: isPlatformAdminRole(user.role) && schoolId === null, authenticated: true }
      : { schoolId, authenticated: false },
  };
}
function requiredString(value, label, max = 160) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) return `${label} is required and must be at most ${max} characters.`;
  return null;
}
function positiveNumber(value, label) {
  if (!Number.isFinite(Number(value)) || Number(value) <= 0) return `${label} must be a positive number.`;
  return null;
}
function bodyErrors(body, fields) {
  return fields.map(([key, label, max]) => requiredString(body?.[key], label, max)).find(Boolean);
}
async function teacherCanAccessStudent(userId, studentId) {
  const [rows] = await pool.query(`
    SELECT s.id FROM students s
    JOIN student_classes sc ON sc.student_id = s.id
    JOIN teacher_assignments ta ON ta.class_id = sc.class_id
    WHERE ta.teacher_id = ? AND s.id = ? LIMIT 1`, [userId, studentId]);
  return rows.length > 0;
}
async function getStudentForUser(user) {
  const [rows] = await pool.query('SELECT id FROM students WHERE user_id = ? LIMIT 1', [user.sub]);
  return rows[0]?.id;
}

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && smtpPassword && !smtpPassword.includes('PUT_YOUR_'));
    res.json({ status: 'ok', database: 'connected', service: 'FKAMS API', authenticationConfigured: Boolean(jwtSecret), otpChannel, smtpConfigured });
  } catch {
    res.status(503).json({ status: 'degraded', database: 'unavailable', service: 'FKAMS API' });
  }
});

app.post('/api/public/schools/lookup', allowAuthenticationLookup, async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 190) {
    return res.status(400).json({ error: 'Enter a valid school email address.' });
  }
  try {
    const [superAdmins] = await pool.query(`SELECT id FROM users
      WHERE is_active = TRUE AND role = 'super_admin' AND LOWER(email) = ? LIMIT 1`, [email]);
    if (superAdmins.length) return res.json({ destination: 'login' });

    const [schools] = await pool.query(`SELECT DISTINCT s.school_name AS schoolName, s.school_code AS schoolCode
      FROM schools s
      WHERE s.status = 'active' AND (
        LOWER(s.email) = ? OR EXISTS (
          SELECT 1 FROM users u WHERE u.school_id = s.id AND u.is_active = TRUE AND LOWER(u.email) = ?
        )
      )
      ORDER BY s.school_name LIMIT 2`, [email, email]);
    if (!schools.length) return res.status(404).json({ error: 'No school is registered with this email. Choose Add School to create a school profile.' });
    if (schools.length > 1) return res.status(409).json({ error: 'This email is connected to more than one school. Contact support to resolve it.' });
    return res.json({ school: schools[0] });
  } catch (error) {
    console.error('POST /api/public/schools/lookup failed:', error);
    return res.status(503).json({ error: 'Unable to look up the school right now.' });
  }
});

app.get('/api/public/schools', async (_req, res) => {
  try {
    const [rows] = await pool.query(`SELECT id, public_school_id AS publicSchoolId, school_name AS schoolName, school_code AS schoolCode,
      province, district, sector, phone, email, address, contact_person AS contactPerson,
      logo_url AS logoUrl, about_text AS aboutText, youtube_url AS youtubeUrl,
      instagram_url AS instagramUrl, facebook_url AS facebookUrl, tiktok_url AS tiktokUrl,
      photo_one_url AS photoOneUrl, photo_two_url AS photoTwoUrl
      FROM schools WHERE status = 'active' ORDER BY school_name ASC`);
    return res.json({ schools: rows });
  } catch (error) {
    console.error('GET /api/public/schools failed:', error);
    return res.status(503).json({ error: 'Unable to load schools right now.' });
  }
});

app.get('/api/public/schools/:schoolCode', async (req, res) => {
  const schoolCode = String(req.params.schoolCode || '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{1,40}$/.test(schoolCode)) return res.status(400).json({ error: 'A valid school code is required.' });
  try {
    const [rows] = await pool.query(`SELECT id, public_school_id AS publicSchoolId, school_name AS schoolName, school_code AS schoolCode,
      province, district, sector, phone, email, address, contact_person AS contactPerson,
      logo_url AS logoUrl, about_text AS aboutText, youtube_url AS youtubeUrl,
      instagram_url AS instagramUrl, facebook_url AS facebookUrl, tiktok_url AS tiktokUrl,
      photo_one_url AS photoOneUrl, photo_two_url AS photoTwoUrl
      FROM schools WHERE school_code = ? AND status = 'active' LIMIT 1`, [schoolCode]);
    if (!rows.length) return res.status(404).json({ error: 'This school profile is not available.' });
    return res.json({ school: rows[0] });
  } catch (error) {
    console.error('GET /api/public/schools/:schoolCode failed:', error);
    return res.status(503).json({ error: 'Unable to load this school profile.' });
  }
});

app.post('/api/public/schools/signup/request-otp', allowAuthenticationLookup, async (req, res) => {
  if (!jwtSecret) return res.status(503).json({ error: 'School registration is not configured.' });
  const { data, error } = schoolRegistrationFields(req.body);
  if (error) return res.status(400).json({ error });
  try {
    await pool.query(`DELETE FROM school_signup_challenges
      WHERE consumed_at IS NOT NULL OR (verified_at IS NULL AND expires_at < NOW())`);
    const [existing] = await pool.query(`SELECT id FROM schools WHERE LOWER(email) = ?
      UNION ALL SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1`, [data.email, data.email]);
    if (existing.length) return res.status(409).json({ error: 'This email is already connected to FKAMS. Enter it on the welcome page to find its school.' });
    const [recent] = await pool.query(`SELECT id FROM school_signup_challenges
      WHERE LOWER(email) = ? AND created_at > NOW() - INTERVAL '30 seconds'
      ORDER BY created_at DESC LIMIT 1`, [data.email]);
    if (recent.length) return res.status(429).json({ error: 'Wait 30 seconds before requesting another verification code.' });
    await pool.query('UPDATE school_signup_challenges SET consumed_at = NOW() WHERE LOWER(email) = ? AND consumed_at IS NULL', [data.email]);
    const code = createOtpCode();
    const challengeId = crypto.randomUUID();
    await pool.query(`INSERT INTO school_signup_challenges (id, email, code_hash, registration_data, expires_at)
      VALUES (?, ?, ?, ?::jsonb, NOW() + (? * INTERVAL '1 minute'))`, [
      challengeId,
      data.email,
      hashOtp(code),
      JSON.stringify(data),
      schoolSignupOtpExpiresMinutes,
    ]);
    try {
      await deliverOtp({ code, destination: data.email, channel: 'email', purpose: 'school_registration' });
      const [, expiryRows] = await pool.query(`UPDATE school_signup_challenges
        SET expires_at = NOW() + (? * INTERVAL '1 minute'), created_at = NOW()
        WHERE id = ?
        RETURNING GREATEST(0, CEIL(EXTRACT(EPOCH FROM (expires_at - NOW()))))::INTEGER AS "expiresInSeconds"`, [
        schoolSignupOtpExpiresMinutes,
        challengeId,
      ]);
      if (!expiryRows.length) throw new Error('School signup challenge disappeared before expiry was set.');
      return res.status(201).json({
        challengeId,
        destination: maskDestination(data.email, 'email'),
        expiresInSeconds: expiryRows[0].expiresInSeconds,
      });
    } catch (deliveryError) {
      await pool.query('UPDATE school_signup_challenges SET consumed_at = NOW() WHERE id = ?', [challengeId]);
      throw deliveryError;
    }
  } catch (requestError) {
    if (requestError.statusCode) return res.status(requestError.statusCode).json({ error: requestError.message });
    console.error('POST /api/public/schools/signup/request-otp failed:', requestError);
    return res.status(503).json({ error: 'Unable to send a school verification code.' });
  }
});

app.post('/api/public/schools/signup/resend-otp', allowAuthenticationLookup, async (req, res) => {
  const challengeId = String(req.body?.challengeId || '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(challengeId)) return res.status(400).json({ error: 'A valid registration challenge is required.' });
  try {
    const [rows] = await pool.query(`SELECT id, email,
      GREATEST(0, CEIL(EXTRACT(EPOCH FROM (created_at + INTERVAL '30 seconds' - NOW()))))::INTEGER AS resendAfterSeconds
      FROM school_signup_challenges WHERE id = ? AND consumed_at IS NULL LIMIT 1`, [challengeId]);
    const challenge = rows[0];
    if (!challenge) return res.status(404).json({ error: 'This registration challenge is no longer available. Request a new code.' });
    if (challenge.resendAfterSeconds > 0) {
      return res.status(429).json({
        error: 'Wait before requesting another verification code.',
        retryAfterSeconds: challenge.resendAfterSeconds,
      });
    }
    const code = createOtpCode();
    await deliverOtp({ code, destination: challenge.email, channel: 'email', purpose: 'school_registration' });
    const [, expiryRows] = await pool.query(`UPDATE school_signup_challenges
      SET code_hash = ?, attempts = 0, expires_at = NOW() + (? * INTERVAL '1 minute'),
          verified_at = NULL, created_at = NOW()
      WHERE id = ?
      RETURNING GREATEST(0, CEIL(EXTRACT(EPOCH FROM (expires_at - NOW()))))::INTEGER AS "expiresInSeconds"`, [
      hashOtp(code),
      schoolSignupOtpExpiresMinutes,
      challengeId,
    ]);
    if (!expiryRows.length) return res.status(404).json({ error: 'This registration challenge is no longer available. Request a new code.' });
    return res.json({
      challengeId,
      destination: maskDestination(challenge.email, 'email'),
      expiresInSeconds: expiryRows[0].expiresInSeconds,
    });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
    console.error('POST /api/public/schools/signup/resend-otp failed:', error);
    return res.status(503).json({ error: 'Unable to resend the school verification code.' });
  }
});

app.post('/api/public/schools/signup/verify-otp', allowAuthenticationLookup, async (req, res) => {
  if (!jwtSecret) return res.status(503).json({ error: 'School registration is not configured.' });
  const challengeId = String(req.body?.challengeId || '').trim();
  const code = String(req.body?.code || '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(challengeId) || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'Enter the registration challenge and six-digit verification code.' });
  }
  try {
    const [rows] = await pool.query(`SELECT code_hash AS codeHash, expires_at <= NOW() AS expired, attempts, consumed_at AS consumedAt
      FROM school_signup_challenges WHERE id = ? LIMIT 1`, [challengeId]);
    const challenge = rows[0];
    if (!challenge || challenge.consumedAt || challenge.expired) {
      return res.status(401).json({ error: 'This verification code has expired. Request a new code.' });
    }
    if (challenge.attempts >= otpMaxAttempts) return res.status(429).json({ error: 'Too many invalid codes. Request another verification code.' });
    const valid = crypto.timingSafeEqual(Buffer.from(challenge.codeHash, 'hex'), Buffer.from(hashOtp(code), 'hex'));
    if (!valid) {
      await pool.query('UPDATE school_signup_challenges SET attempts = attempts + 1 WHERE id = ?', [challengeId]);
      return res.status(401).json({ error: 'The verification code is incorrect.' });
    }
    await pool.query('UPDATE school_signup_challenges SET verified_at = NOW() WHERE id = ?', [challengeId]);
    const registrationToken = jwt.sign({ purpose: 'school_signup', challengeId }, jwtSecret);
    return res.json({ registrationToken });
  } catch (error) {
    console.error('POST /api/public/schools/signup/verify-otp failed:', error);
    return res.status(503).json({ error: 'Unable to verify the school email.' });
  }
});

app.post('/api/public/schools/signup/complete', allowAuthenticationLookup, requireSchoolSignupToken, schoolSignupUploadMiddleware, async (req, res) => {
  const files = req.files || {};
  const logo = files.logo?.[0];
  const photoOne = files.photoOne?.[0];
  const photoTwo = files.photoTwo?.[0];
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';
  const schoolType = String(req.body?.schoolType || '');
  const sdmsResult = normalizeSdmsConfiguration(req.body?.sdmsConfiguration, schoolType);
  const aboutText = String(req.body?.aboutText || '').trim();
  const social = {
    youtube: validateSocialUrl(req.body?.youtubeUrl, ['youtube.com', 'youtu.be'], 'YouTube'),
    instagram: validateSocialUrl(req.body?.instagramUrl, ['instagram.com'], 'Instagram'),
    facebook: validateSocialUrl(req.body?.facebookUrl, ['facebook.com', 'fb.com'], 'Facebook'),
    tiktok: validateSocialUrl(req.body?.tiktokUrl, ['tiktok.com'], 'TikTok'),
  };
  const socialError = Object.values(social).find((item) => item.error)?.error;
  if (password.length < 8 || password.length > 128 || password !== confirmPassword
    || !logo || !photoOne || !photoTwo || aboutText.length < 10 || aboutText.length > 5000 || socialError || sdmsResult.error) {
    await discardSchoolUploads(files);
    const error = password.length < 8 || password.length > 128
      ? 'Password must be between 8 and 128 characters.'
      : password !== confirmPassword
        ? 'The passwords do not match.'
        : socialError || sdmsResult.error || 'Add a logo, two school photos, and an About Us description (10 to 5,000 characters).';
    return res.status(400).json({ error });
  }
  const storedPaths = [];
  let connection;
  try {
    const logoImage = await storeSchoolImage(logo); storedPaths.push(logoImage.path);
    const photoOneImage = await storeSchoolImage(photoOne); storedPaths.push(photoOneImage.path);
    const photoTwoImage = await storeSchoolImage(photoTwo); storedPaths.push(photoTwoImage.path);
    const logoUrl = logoImage.url;
    const photoOneUrl = photoOneImage.url;
    const photoTwoUrl = photoTwoImage.url;
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const [challenges] = await connection.query(`SELECT email, registration_data AS registrationData, verified_at AS verifiedAt, consumed_at AS consumedAt
      FROM school_signup_challenges WHERE id = ? FOR UPDATE`, [req.schoolSignupChallengeId]);
    const challenge = challenges[0];
    if (!challenge || challenge.consumedAt || !challenge.verifiedAt) {
      await connection.rollback();
      await discardSchoolUploads(files);
      return res.status(401).json({ error: 'Email verification is missing or this school profile was already created. Verify the email again.' });
    }
    const details = typeof challenge.registrationData === 'string' ? JSON.parse(challenge.registrationData) : challenge.registrationData;
    if (!details || details.email !== challenge.email) throw new Error('The verified school registration details are unavailable.');
    await connection.query('SELECT pg_advisory_xact_lock(hashtext(?))', [details.email]);
    const [existing] = await connection.query(`SELECT id FROM schools WHERE LOWER(email) = ?
      UNION ALL SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1`, [details.email, details.email]);
    if (existing.length) throw Object.assign(new Error('This email is already connected to FKAMS. Find its existing school from the welcome page.'), { statusCode: 409 });
    const [[currentYear]] = await connection.query("SELECT name FROM academic_years WHERE status = 'active' AND is_current = TRUE ORDER BY start_date DESC LIMIT 1");
    if (!currentYear) throw Object.assign(new Error('Configure the current academic year before registering a school.'), { statusCode: 409 });
    const schoolCode = schoolCodeFromName(details.schoolName);
    const address = `${details.sector}, ${details.district}, ${details.province}, Rwanda`;
    const educationLevelLabels = {
      nursery: 'Nursery',
      lower_primary: 'Lower Primary',
      upper_primary: 'Upper Primary',
      olevel: 'O Level',
      alevel: 'A Level',
      tvet: 'TVET',
      ttc: 'TTC',
    };
    const educationLevels = Object.entries(sdmsResult.configuration.enabledCategories)
      .filter(([, enabled]) => enabled)
      .map(([category]) => educationLevelLabels[category]);
    const schoolDirectorUsername = `director-${crypto.randomBytes(8).toString('hex')}`;
    const passwordHash = await bcrypt.hash(password, 12);
    const [created] = await connection.query(`INSERT INTO schools (
      school_name, school_code, province, district, sector, phone, email, address, contact_person, school_type, education_levels, status,
      logo_url, about_text, youtube_url, instagram_url, facebook_url, tiktok_url, photo_one_url, photo_two_url
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)`, [
      details.schoolName, schoolCode, details.province, details.district, details.sector, details.phone,
      details.email, address, details.contactPerson, schoolType, JSON.stringify(educationLevels), logoUrl, aboutText, social.youtube.value,
      social.instagram.value, social.facebook.value, social.tiktok.value, photoOneUrl, photoTwoUrl,
    ]);
    let publicSchoolId;
    await runWithSchoolContext({ schoolId: Number(created.insertId), allowAuthLookup: true }, async () => {
      const [[createdSchool]] = await connection.query(
        'SELECT public_school_id AS publicSchoolId FROM schools WHERE id = ?',
        [created.insertId],
      );
      publicSchoolId = createdSchool.publicSchoolId;
      await connection.query(`INSERT INTO sdms (school_id, entry_type, school_type, configuration)
        VALUES (?, 'school', ?, ?::jsonb)`, [created.insertId, schoolType, JSON.stringify(sdmsResult.configuration)]);
      for (const item of buildSdmsClasses(sdmsResult.configuration)) {
        const [classResult] = await connection.query(`INSERT INTO classes (name, academic_year, school_id, is_active)
          VALUES (?, ?, ?, TRUE)`, [item.className, currentYear.name, created.insertId]);
        await connection.query(`INSERT INTO sdms (
          school_id, entry_type, category_code, category_name, program_code, program_name,
          level_code, class_id, class_name, base_class, status
        ) VALUES (?, 'class', ?, ?, ?, ?, ?, ?, ?, ?, 'active')`, [
          created.insertId, item.categoryCode, item.categoryName, item.programCode, item.programName,
          item.levelCode, classResult.insertId, item.className, item.baseClass,
        ]);
      }
      await connection.query(`INSERT INTO users (
        full_name, username, email, phone, password_hash, role, school_id, is_active
      ) VALUES (?, ?, ?, ?, ?, 'school_director', ?, TRUE)`, [
        details.contactPerson, schoolDirectorUsername, details.email, details.phone, passwordHash, created.insertId,
      ]);
      await connection.query(`UPDATE school_signup_challenges SET consumed_at = NOW(), registration_data = '{}'::jsonb
        WHERE id = ?`, [req.schoolSignupChallengeId]);
      await connection.commit();
    });
    return res.status(201).json({
      school: {
        id: created.insertId,
        publicSchoolId,
        schoolName: details.schoolName,
        schoolCode,
        email: details.email,
        logoUrl,
        aboutText,
        photoOneUrl,
        photoTwoUrl,
      },
      directorEmail: details.email,
      message: 'School application submitted and is waiting for platform approval.',
    });
  } catch (error) {
    if (connection) {
      try { await connection.rollback(); } catch (rollbackError) {
        console.error(`Unable to roll back school profile creation: ${rollbackError.message}`);
      }
    }
    await Promise.all(storedPaths.map(async (filePath) => {
      try { await fs.promises.rm(filePath, { force: true }); } catch (cleanupError) {
        if (cleanupError.code !== 'ENOENT') console.error(`Unable to remove school image ${filePath}: ${cleanupError.message}`);
      }
    }));
    await discardSchoolUploads(files);
    console.error('POST /api/public/schools/signup/complete failed:', error);
    if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
    return res.status(503).json({ error: 'Unable to create the school public profile.' });
  } finally {
    connection?.release();
  }
});

app.get('/api/schools', requireAuth, async (req, res) => {
  try {
    if (isPlatformAdminRole(req.user.role)) {
      const [rows] = await pool.query('SELECT id, public_school_id AS publicSchoolId, school_name AS schoolName, school_code AS schoolCode, logo_url AS logoUrl, registration_number AS registrationNumber, province, district, sector, phone, email, address, status, created_at AS createdAt, updated_at AS updatedAt FROM schools ORDER BY school_name');
      return res.json({ schools: rows });
    }
    const schoolId = getEffectiveSchoolId(req.user);
    if (!schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
    const [rows] = await pool.query('SELECT id, public_school_id AS publicSchoolId, school_name AS schoolName, school_code AS schoolCode, logo_url AS logoUrl, registration_number AS registrationNumber, province, district, sector, phone, email, address, status, created_at AS createdAt, updated_at AS updatedAt FROM schools WHERE id = ? ORDER BY school_name', [schoolId]);
    return res.json({ schools: rows });
  } catch (error) {
    console.error('GET /api/schools failed:', error);
    return res.status(500).json({ error: 'Unable to load schools.' });
  }
});

app.post('/api/schools', requireAuth, authorize('super_admin'), async (req, res) => {
  const schoolName = String(req.body?.schoolName || '').trim();
  const schoolCode = String(req.body?.schoolCode || '').trim();
  if (!schoolName || !schoolCode) return res.status(400).json({ error: 'School name and school code are required.' });
  const payload = {
    schoolName,
    schoolCode: schoolCode.toUpperCase(),
    registrationNumber: String(req.body?.registrationNumber || '').trim() || null,
    province: String(req.body?.province || '').trim() || null,
    district: String(req.body?.district || '').trim() || null,
    sector: String(req.body?.sector || '').trim() || null,
    phone: String(req.body?.phone || '').trim() || null,
    email: String(req.body?.email || '').trim() || null,
    address: String(req.body?.address || '').trim() || null,
    status: ['active', 'inactive'].includes(req.body?.status) ? req.body.status : 'active',
  };
  try {
    const [result] = await pool.query(
      'INSERT INTO schools (school_name, school_code, registration_number, province, district, sector, phone, email, address, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [payload.schoolName, payload.schoolCode, payload.registrationNumber, payload.province, payload.district, payload.sector, payload.phone, payload.email, payload.address, payload.status]
    );
    const [[school]] = await pool.query('SELECT id, public_school_id AS publicSchoolId, school_name AS schoolName, school_code AS schoolCode, registration_number AS registrationNumber, province, district, sector, phone, email, address, status, created_at AS createdAt, updated_at AS updatedAt FROM schools WHERE id = ?', [result.insertId]);
    return res.status(201).json({ school, message: 'School created.' });
  } catch (error) {
    if (error.code === '23505' || error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A school with this code or registration number already exists.' });
    console.error('POST /api/schools failed:', error);
    return res.status(500).json({ error: 'Unable to create the school.' });
  }
});

app.patch('/api/schools/:id', requireAuth, authorize('super_admin'), async (req, res) => {
  const schoolId = Number(req.params.id);
  if (!Number.isInteger(schoolId)) return res.status(400).json({ error: 'A valid school id is required.' });
  const updates = [];
  const values = [];
  const allowedFields = ['schoolName', 'schoolCode', 'registrationNumber', 'province', 'district', 'sector', 'phone', 'email', 'address', 'status'];
  for (const key of allowedFields) {
    if (req.body[key] === undefined) continue;
    const value = key === 'schoolCode' ? String(req.body[key]).trim().toUpperCase() : String(req.body[key]).trim();
    const columnMap = {
      schoolName: 'school_name',
      schoolCode: 'school_code',
      registrationNumber: 'registration_number',
      province: 'province',
      district: 'district',
      sector: 'sector',
      phone: 'phone',
      email: 'email',
      address: 'address',
      status: 'status',
    };
    updates.push(`${columnMap[key]} = ?`);
    values.push(value || null);
  }
  if (!updates.length) return res.status(400).json({ error: 'No school fields were provided to update.' });
  values.push(schoolId);
  try {
    const [result] = await pool.query(`UPDATE schools SET ${updates.join(', ')} WHERE id = ?`, values);
    if (!result.affectedRows) return res.status(404).json({ error: 'School not found.' });
    const [[school]] = await pool.query('SELECT id, public_school_id AS publicSchoolId, school_name AS schoolName, school_code AS schoolCode, registration_number AS registrationNumber, province, district, sector, phone, email, address, status, created_at AS createdAt, updated_at AS updatedAt FROM schools WHERE id = ?', [schoolId]);
    return res.json({ school, message: 'School updated.' });
  } catch (error) {
    console.error('PATCH /api/schools failed:', error);
    return res.status(500).json({ error: 'Unable to update the school.' });
  }
});

app.post('/api/audit/heartbeat', requireAuth, async (req, res) => {
  const sessionId = req.user.auditSessionId;
  if (!sessionId) return res.status(400).json({ error: 'Audit session is not available.' });
  await pool.query('UPDATE audit_sessions SET last_seen_at = NOW() WHERE id = ? AND user_id = ? AND logout_at IS NULL', [sessionId, req.user.sub]);
  res.json({ ok: true });
});

app.post('/api/audit/logout', requireAuth, async (req, res) => {
  if (req.user.auditSessionId) await pool.query('UPDATE audit_sessions SET last_seen_at = NOW(), logout_at = NOW() WHERE id = ? AND user_id = ?', [req.user.auditSessionId, req.user.sub]);
  res.json({ ok: true });
});

app.get('/api/audit', requireAuth, authorize('teacher', 'dos', 'school_admin'), async (req, res) => {
  const role = req.user.role;
  const isSchoolAdministrator = ['school_admin', 'school_director'].includes(role);
  const schoolId = isSchoolAdministrator ? getEffectiveSchoolId(req.user) : null;
  if (isSchoolAdministrator && !schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
  const where = role === 'teacher'
    ? `u.role = 'student' AND EXISTS (SELECT 1 FROM students st JOIN student_classes sc ON sc.student_id = st.id JOIN teacher_assignments ta ON ta.class_id = sc.class_id WHERE st.user_id = u.id AND ta.teacher_id = ?)`
    : role === 'dos'
      ? `u.role = 'teacher'`
      : isSchoolAdministrator
        ? 'u.school_id = ?'
        : '1 = 1';
  const params = role === 'teacher' ? [req.user.sub] : isSchoolAdministrator ? [schoolId] : [];
  const analyticsWhere = role === 'teacher'
    ? `u.role = 'student' AND EXISTS (SELECT 1 FROM students st JOIN student_classes sc ON sc.student_id = st.id JOIN teacher_assignments ta ON ta.class_id = sc.class_id WHERE st.user_id = u.id AND ta.teacher_id = ?)`
    : role === 'dos'
      ? `u.role = 'teacher'`
      : isSchoolAdministrator
        ? 'u.school_id = ?'
        : '1 = 1';
  const analyticsParams = role === 'teacher' ? [req.user.sub] : isSchoolAdministrator ? [schoolId] : [];
  const [people] = await pool.query(`SELECT u.id AS userId, u.full_name AS fullName, u.role,
    MAX(a.login_at) AS lastLoginAt, MAX(a.last_seen_at) AS lastSeenAt,
    MAX(CASE WHEN a.logout_at IS NOT NULL THEN a.logout_at END) AS lastLogoutAt,
    EXISTS (SELECT 1 FROM audit_sessions online_a WHERE online_a.user_id = u.id AND online_a.logout_at IS NULL AND online_a.last_seen_at >= NOW() - INTERVAL '5 minutes') AS isOnline
    FROM users u LEFT JOIN audit_sessions a ON a.user_id = u.id WHERE ${where} GROUP BY u.id, u.full_name, u.role ORDER BY u.role, u.full_name`, params);
  const [weekly] = await pool.query(`SELECT a.login_at::date AS day, COUNT(*) AS logins, COUNT(DISTINCT a.user_id) AS people
    FROM audit_sessions a JOIN users u ON u.id = a.user_id WHERE a.login_at >= CURRENT_DATE - INTERVAL '6 days' AND (${analyticsWhere}) GROUP BY a.login_at::date ORDER BY day`, analyticsParams);
  const [monthly] = await pool.query(`SELECT a.login_at::date AS day, COUNT(*) AS logins, COUNT(DISTINCT a.user_id) AS people
    FROM audit_sessions a JOIN users u ON u.id = a.user_id WHERE a.login_at >= date_trunc('month', CURRENT_DATE) AND a.login_at < CURRENT_DATE + INTERVAL '1 day' AND (${analyticsWhere}) GROUP BY a.login_at::date ORDER BY day`, analyticsParams);
  const recentSchoolFilter = schoolId ? 'WHERE u.school_id = ?' : '';
  const [recent] = await pool.query(`SELECT a.id AS sessionId, u.full_name AS fullName, u.role,
    a.login_at AS loginAt, a.last_seen_at AS lastSeenAt, a.logout_at AS logoutAt
    FROM audit_sessions a JOIN users u ON u.id = a.user_id
    ${recentSchoolFilter} ORDER BY a.login_at DESC LIMIT 100`, schoolId ? [schoolId] : []);
  res.json({ people, weekly, monthly, recent, generatedAt: new Date() });
});

app.get('/api/admin/overview/reading', requireAuth, authorize('school_admin'), async (req, res) => {
  const month = String(req.query.month || new Date().toISOString().slice(0, 7));
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ error: 'Month must use YYYY-MM format.' });
  const startDate = `${month}-01`;
  const [year, monthNumber] = month.split('-').map(Number);
  const endDate = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10);
  const schoolId = getEffectiveSchoolId(req.user);
  const schoolClause = schoolId ? 'AND progress.school_id = ?' : '';
  const params = [startDate, endDate, ...(schoolId ? [schoolId] : []), startDate, endDate, ...(schoolId ? [schoolId] : [])];
  const [reading] = await pool.query(`SELECT CAST(progress.started_at AS DATE) AS date, 'started' AS status, COUNT(*) AS total
      FROM teacher_plan_lesson_progress progress
      JOIN students student ON student.id = progress.student_id
      WHERE progress.started_at >= ?::date AND progress.started_at < ?::date ${schoolClause}
      GROUP BY CAST(progress.started_at AS DATE)
    UNION ALL
    SELECT CAST(progress.completed_at AS DATE) AS date, 'completed' AS status, COUNT(*) AS total
      FROM teacher_plan_lesson_progress progress
      JOIN students student ON student.id = progress.student_id
      WHERE progress.completed_at >= ?::date AND progress.completed_at < ?::date ${schoolClause}
      GROUP BY CAST(progress.completed_at AS DATE)
    ORDER BY date, status`, params);
  res.json({ month, reading: reading.map((row) => ({ ...row, total: Number(row.total || 0) })) });
});

app.post('/api/auth/login', allowAuthenticationLookup, async (req, res) => {
  const error = validateLogin(req.body);
  if (error) return res.status(400).json({ error });
  if (!jwtSecret) return res.status(503).json({ error: 'Authentication is not configured.' });
  const identifier = req.body.identifier.toLowerCase().trim();
  const phoneIdentifier = !identifier.includes('@') && /^[+\d][+\d\s()-]{6,}$/.test(identifier);
  const now = Date.now();
  const attempt = loginAttempts.get(identifier) || { count: 0, resetAt: now + 15 * 60 * 1000 };
  if (now > attempt.resetAt) { attempt.count = 0; attempt.resetAt = now + 15 * 60 * 1000; }
  if (attempt.count >= 10) return res.status(429).json({ error: 'Too many attempts. Try again later.' });
  try {
    let users;
    [users] = phoneIdentifier
      ? await (async () => {
          const candidates = [...new Set(phoneCandidates(identifier).map(phoneDigits).filter(Boolean))];
          const placeholders = candidates.map(() => '?').join(', ');
          return pool.query(`SELECT id, full_name, username, email, phone, password_hash, role, school_id AS schoolId, is_active
            FROM users
            WHERE role <> 'student' AND phone IS NOT NULL
              AND (
                REGEXP_REPLACE(phone, '[^0-9]', '', 'g') IN (${placeholders})
                OR (
                  REGEXP_REPLACE(phone, '[^0-9]', '', 'g') LIKE '250%'
                  AND ('0' || SUBSTRING(REGEXP_REPLACE(phone, '[^0-9]', '', 'g') FROM 4)) IN (${placeholders})
                )
                OR (
                  REGEXP_REPLACE(phone, '[^0-9]', '', 'g') LIKE '0%'
                  AND ('250' || SUBSTRING(REGEXP_REPLACE(phone, '[^0-9]', '', 'g') FROM 2)) IN (${placeholders})
                )
              )
            LIMIT 1`, [...candidates, ...candidates, ...candidates]);
        })()
      : identifier.includes('@')
      ? await pool.query("SELECT id, full_name, username, email, phone, password_hash, role, school_id AS schoolId, is_active FROM users WHERE LOWER(email) = ? AND role <> 'student' LIMIT 1", [identifier])
      : await pool.query(`SELECT u.id, u.full_name, u.username, u.email, u.phone, u.password_hash, u.role, u.school_id AS schoolId, u.is_active
        FROM students s JOIN users u ON u.id = s.user_id
        WHERE LOWER(s.admission_number) = ? AND u.role = 'student' LIMIT 1`, [identifier]);
    const user = users[0];
    if (!user || !user.is_active || !(await bcrypt.compare(req.body.password, user.password_hash))) {
      attempt.count += 1; loginAttempts.set(identifier, attempt);
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (user.role !== 'super_admin' && !getEffectiveSchoolId(user)) {
      return res.status(403).json({ error: 'This account is not assigned to a school.' });
    }
    if (user.role !== 'super_admin') {
      const [[school]] = await pool.query('SELECT status FROM schools WHERE id = ? LIMIT 1', [user.schoolId]);
      if (!school || !['active', 'approved'].includes(school.status)) {
        return res.status(403).json({ error: 'This school account is unavailable until the school application is approved.' });
      }
    }
    loginAttempts.delete(identifier);
    if (user.role === 'parent' && phoneIdentifier && process.env.PARENT_PHONE_LOGIN_OTP !== 'true') {
      res.json({ requiresOtp: false, ...(await signUser(user)) });
      return;
    }
    if (user.role !== 'student') {
      const challenge = await issueOtp(user, 'login', phoneIdentifier && user.role === 'parent' ? 'sms' : null);
      return res.json({ requiresOtp: true, ...challenge });
    }
    res.json({ requiresOtp: false, ...(await signUser(user)) });
  } catch (dbError) {
    console.error(dbError.message);
    res.status(dbError.statusCode || 503).json({ error: dbError.statusCode ? dbError.message : 'Unable to connect to the database.' });
  }
});

app.patch('/api/auth/profile', requireAuth, async (req, res) => {
  const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
  const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : null;
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (!fullName || fullName.length > 120) return res.status(400).json({ error: 'Full name is required and must be at most 120 characters.' });
  if (newPassword && (!currentPassword || newPassword.length < 8)) return res.status(400).json({ error: 'Current password is required and the new password must be at least 8 characters.' });
  try {
    const [[user]] = await pool.query('SELECT id, email, role, phone, photo_key AS photoKey, password_hash AS passwordHash FROM users WHERE id = ? AND is_active = TRUE LIMIT 1', [req.user.sub]);
    if (!user) return res.status(404).json({ error: 'User account not found.' });
    const updates = ['full_name = ?', 'phone = ?'];
    const values = [fullName, phone || null];
    if (newPassword) {
      if (!(await bcrypt.compare(currentPassword, user.passwordHash))) return res.status(400).json({ error: 'Current password is incorrect.' });
      updates.push('password_hash = ?');
      values.push(await bcrypt.hash(newPassword, 12));
    }
    values.push(user.id);
    await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, values);
    res.json({ message: 'Profile updated successfully.', user: { id: user.id, name: fullName, email: user.email, role: user.role, phone: phone || null, photoKey: user.photoKey || null } });
  } catch (error) {
    console.error(error.message);
    res.status(503).json({ error: 'Unable to update profile.' });
  }
});

app.post('/api/auth/profile/photo-upload', requireAuth, upload.single('photo'), async (req, res) => {
  if (!req.file || !req.file.mimetype.startsWith('image/')) { if (req.file) fs.rmSync(req.file.path, { force: true }); return res.status(400).json({ error: 'Choose a valid image.' }); }
  const photoKey = `${process.env.PUBLIC_API_URL || `http://localhost:${port}`}/uploads/${req.file.filename}`;
  try {
    const [result] = await pool.query('UPDATE users SET photo_key = ? WHERE id = ? AND is_active = TRUE', [photoKey, req.user.sub]);
    if (!result.affectedRows) { fs.rmSync(req.file.path, { force: true }); return res.status(404).json({ error: 'User account not found.' }); }
    res.json({ photoKey, message: 'Profile photo uploaded.' });
  } catch (error) { fs.rmSync(req.file.path, { force: true }); throw error; }
});

app.post('/api/auth/verify-otp', allowAuthenticationLookup, async (req, res) => {
  if (!jwtSecret) return res.status(503).json({ error: 'Authentication is not configured.' });
  const challengeId = typeof req.body?.challengeId === 'string' ? req.body.challengeId.trim() : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!/^[0-9a-f-]{36}$/i.test(challengeId) || !/^\d{6}$/.test(code)) return res.status(400).json({ error: 'A valid challengeId and six-digit OTP are required.' });
  try {
    const [rows] = await pool.query("SELECT o.id, o.user_id AS userId, o.code_hash AS codeHash, o.expires_at > NOW() AS isUnexpired, o.attempts, o.consumed_at AS consumedAt, u.full_name, u.email, u.role, u.school_id AS schoolId, u.is_active FROM otp_challenges o JOIN users u ON u.id = o.user_id WHERE o.id = ? AND o.purpose = 'login' LIMIT 1", [challengeId]);
    const challenge = rows[0];
    if (!challenge || challenge.role === 'student' || challenge.consumedAt || !challenge.isUnexpired || !challenge.is_active) return res.status(401).json({ error: 'This OTP has expired or is no longer valid.' });
    if (challenge.attempts >= otpMaxAttempts) return res.status(429).json({ error: 'Too many invalid OTP attempts. Request a new code.' });
    const valid = crypto.timingSafeEqual(Buffer.from(challenge.codeHash, 'hex'), Buffer.from(hashOtp(code), 'hex'));
    if (!valid) {
      await pool.query('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?', [challengeId]);
      return res.status(401).json({ error: 'Invalid OTP.' });
    }
    await pool.query('UPDATE otp_challenges SET consumed_at = NOW() WHERE id = ?', [challengeId]);
    res.json({ requiresOtp: false, ...(await signUser({ id: challenge.userId, full_name: challenge.full_name, email: challenge.email, role: challenge.role, school_id: challenge.schoolId })) });
  } catch (error) {
    console.error(error.message);
    res.status(503).json({ error: 'Unable to verify OTP.' });
  }
});

app.post('/api/auth/resend-otp', async (req, res) => {
  const challengeId = typeof req.body?.challengeId === 'string' ? req.body.challengeId.trim() : '';
  if (!/^[0-9a-f-]{36}$/i.test(challengeId)) return res.status(400).json({ error: 'A valid challengeId is required.' });
  try {
    const [rows] = await pool.query('SELECT o.purpose, o.channel, u.id, u.email, u.phone, u.role, u.is_active FROM otp_challenges o JOIN users u ON u.id = o.user_id WHERE o.id = ? LIMIT 1', [challengeId]);
    const user = rows[0];
    if (!user || !user.is_active || (user.purpose === 'login' && user.role === 'student')) return res.status(404).json({ error: 'OTP challenge not found.' });
    const challenge = await issueOtp(user, user.purpose || 'login', user.channel || null);
    res.json(challenge);
  } catch (error) {
    res.status(error.statusCode || 503).json({ error: error.statusCode ? error.message : 'Unable to resend OTP.' });
  }
});

app.post('/api/auth/forgot-password', allowAuthenticationLookup, async (req, res) => {
  const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim().toLowerCase() : '';
  if (!identifier || identifier.length > 190) return res.status(400).json({ error: 'Enter the email address used for your account.' });
  try {
    const [users] = await pool.query('SELECT id, email, phone, role, is_active FROM users WHERE email = ? OR username = ? LIMIT 1', [identifier, identifier]);
    const user = users[0];
    if (!user || !user.is_active || !user.email) return res.status(404).json({ error: 'No active account was found with that email.' });
    const challenge = await issueOtp(user, 'password_reset');
    res.json(challenge);
  } catch (error) {
    res.status(error.statusCode || 503).json({ error: error.statusCode ? error.message : 'Unable to send a password reset code.' });
  }
});

app.post('/api/auth/verify-reset-otp', allowAuthenticationLookup, async (req, res) => {
  const challengeId = typeof req.body?.challengeId === 'string' ? req.body.challengeId.trim() : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!/^[0-9a-f-]{36}$/i.test(challengeId) || !/^\d{6}$/.test(code)) return res.status(400).json({ error: 'A valid challengeId and six-digit OTP are required.' });
  try {
    const [rows] = await pool.query("SELECT id, user_id AS userId, code_hash AS codeHash, expires_at > NOW() AS isUnexpired, attempts, consumed_at AS consumedAt FROM otp_challenges WHERE id = ? AND purpose = 'password_reset' LIMIT 1", [challengeId]);
    const challenge = rows[0];
    if (!challenge || challenge.consumedAt || !challenge.isUnexpired) return res.status(401).json({ error: 'This OTP is invalid or has expired. Request a new code.' });
    if (challenge.attempts >= otpMaxAttempts) return res.status(429).json({ error: 'Too many invalid attempts. Request a new code.' });
    const valid = crypto.timingSafeEqual(Buffer.from(challenge.codeHash, 'hex'), Buffer.from(hashOtp(code), 'hex'));
    if (!valid) { await pool.query('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?', [challengeId]); return res.status(401).json({ error: 'Invalid OTP.' }); }
    await pool.query('UPDATE otp_challenges SET reset_verified_at = NOW() WHERE id = ?', [challengeId]);
    res.json({ resetToken: challengeId, expiresInSeconds: 600 });
  } catch (error) { res.status(503).json({ error: 'Unable to verify reset OTP.' }); }
});

app.post('/api/auth/reset-password', allowAuthenticationLookup, async (req, res) => {
  const resetToken = typeof req.body?.resetToken === 'string' ? req.body.resetToken.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!/^[0-9a-f-]{36}$/i.test(resetToken) || password.length < 8) return res.status(400).json({ error: 'A valid reset token and password of at least 8 characters are required.' });
  try {
    const [rows] = await pool.query("SELECT user_id AS userId, consumed_at AS consumedAt, (reset_verified_at IS NOT NULL AND reset_verified_at > NOW() - INTERVAL '10 minutes') AS isValid FROM otp_challenges WHERE id = ? AND purpose = 'password_reset' LIMIT 1", [resetToken]);
    const reset = rows[0];
    if (!reset || reset.consumedAt || !reset.isValid) return res.status(401).json({ error: 'Reset session expired. Request a new OTP.' });
    const passwordHash = await bcrypt.hash(password, 12);
    await runWithSchoolContext(
      { passwordReset: true, userId: reset.userId },
      () => pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, reset.userId]),
    );
    await pool.query('UPDATE otp_challenges SET consumed_at = NOW() WHERE id = ?', [resetToken]);
    res.json({ message: 'Password reset successfully. You can now sign in.' });
  } catch (error) {
    console.error('POST /api/auth/reset-password failed:', error);
    res.status(503).json({ error: 'Unable to reset password.' });
  }
});

app.get('/api/me', requireAuth, (req, res) => res.json({ user: req.user }));

app.get('/api/dashboard', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (_req, res) => {
  const [summaryRows, attendanceRows, classRows, activityRows, alertRows] = await Promise.all([
    pool.query(`SELECT
      (SELECT COUNT(*) FROM students WHERE status = 'active') AS students,
      (SELECT COUNT(*) FROM users WHERE role = 'teacher' AND is_active = TRUE) AS teachers,
      (SELECT COUNT(*) FROM classes WHERE is_active = TRUE) AS classes,
      (SELECT COUNT(*) FROM users WHERE is_active = TRUE) AS users,
      (SELECT COUNT(*) FROM applications WHERE status = 'pending') AS pendingAdmissions,
      (SELECT COALESCE(SUM(amount), 0) FROM fees WHERE paid_at >= DATE_FORMAT(CURRENT_DATE, '%Y-%m-01')) AS feesCollected,
      (SELECT COALESCE(SUM(i.amount), 0) - COALESCE(SUM(f.amount), 0) FROM invoices i LEFT JOIN fees f ON f.student_id = i.student_id WHERE i.status <> 'paid') AS outstandingFees,
      (SELECT COUNT(*) FROM feeding_records WHERE feeding_date = CURRENT_DATE AND served = TRUE) AS feedingToday,
      (SELECT COUNT(*) FROM student_transport) AS transportStudents,
      (SELECT COUNT(*) FROM documents) AS documents,
      (SELECT COUNT(*) FROM library_loans WHERE returned_at IS NULL) AS activeLoans,
      (SELECT COUNT(*) FROM attendance WHERE attendance_date = CURRENT_DATE AND status = 'present') AS presentToday,
      (SELECT COUNT(*) FROM attendance WHERE attendance_date = CURRENT_DATE) AS markedToday`),
    pool.query(`SELECT a.status, COUNT(*) AS total FROM attendance a WHERE a.attendance_date = CURRENT_DATE GROUP BY a.status`),
    pool.query(`SELECT c.name, COUNT(sc.student_id) AS students, ROUND(COALESCE(SUM(a.status = 'present') / NULLIF(COUNT(a.id), 0) * 100, 0), 1) AS attendancePercent
      FROM classes c LEFT JOIN student_classes sc ON sc.class_id = c.id
      LEFT JOIN attendance a ON a.student_id = sc.student_id AND a.attendance_date = CURRENT_DATE
      WHERE c.is_active = TRUE GROUP BY c.id, c.name ORDER BY c.name LIMIT 12`),
    pool.query(`SELECT 'student' AS type, full_name AS name, 'Profile created' AS action, created_at AS createdAt FROM students
      UNION ALL SELECT 'application', applicant_name, CONCAT('Application ', status), created_at FROM applications
      UNION ALL SELECT 'notice', title, 'Notice published', published_at FROM notices
      UNION ALL SELECT 'finance', reference, 'Payment received', paid_at FROM fees
      ORDER BY "createdAt" DESC LIMIT 8`),
    pool.query(`SELECT 'fee' AS type, CONCAT(COUNT(*), ' unpaid invoices') AS title, 'Review outstanding fees' AS action, COUNT(*) AS quantity FROM invoices WHERE status IN ('unpaid', 'overdue')
      UNION ALL SELECT 'staff', 'Inactive staff detected', 'Review staff attendance', COUNT(*) FROM staff_attendance WHERE attendance_date = CURRENT_DATE AND status = 'absent'
      UNION ALL SELECT 'inventory', 'Low stock items', 'Open inventory', COUNT(*) FROM inventory_items WHERE quantity <= reorder_level
      UNION ALL SELECT 'library', 'Overdue library loans', 'Review returns', COUNT(*) FROM library_loans WHERE returned_at IS NULL AND due_at < CURRENT_DATE`),
  ]);
  const summary = summaryRows[0][0] || {};
  const marked = Number(summary.markedToday || 0);
  res.json({
    students: Number(summary.students || 0), teachers: Number(summary.teachers || 0), classes: Number(summary.classes || 0), users: Number(summary.users || 0),
    pendingAdmissions: Number(summary.pendingAdmissions || 0), feesCollected: Number(summary.feesCollected || 0), outstandingFees: Number(summary.outstandingFees || 0),
    feedingToday: Number(summary.feedingToday || 0), transportStudents: Number(summary.transportStudents || 0), documents: Number(summary.documents || 0), activeLoans: Number(summary.activeLoans || 0),
    attendancePercent: marked ? Math.round((Number(summary.presentToday || 0) / marked) * 10000) / 100 : 0,
    attendanceByStatus: attendanceRows[0], attendanceByClass: classRows[0], recentActivity: activityRows[0], alerts: alertRows[0].filter((alert) => Number(alert.quantity) > 0),
  });
});

app.post('/api/users', requireAuth, authorize('school_admin', 'dos', 'school_director'), async (req, res) => {
  const error = bodyErrors(req.body, [['fullName', 'Full name', 120], ['username', 'Username', 60], ['email', 'Email', 190], ['password', 'Password', 100]]);
  const roles = ['super_admin', 'school_admin', 'school_director', 'dos', 'teacher', 'doctor', 'student', 'parent', 'accountant', 'librarian', 'security_guard', 'director_of_discipline', 'secretary'];
  if (error) return res.status(400).json({ error });
  if (!roles.includes(req.body.role)) return res.status(400).json({ error: 'Invalid user role.' });
  if (!canCreateUserRole(req.user, req.body.role)) {
    if (req.body.role === 'school_admin') {
      return res.status(403).json({ error: 'Only a School Director, Headteacher, or Super Admin can create a Headteacher account.' });
    }
    if (req.user.role === 'school_director') {
      return res.status(403).json({ error: 'School Directors can only create Headteacher accounts.' });
    }
    if (req.body.role === 'super_admin') return res.status(403).json({ error: 'Only a Super Admin can create a Super Admin account.' });
    if (req.body.role === 'school_director') return res.status(403).json({ error: 'Only a Super Admin can create a School Director account.' });
    return res.status(403).json({ error: 'You do not have permission to create this account.' });
  }
  if (!/^[a-zA-Z0-9._-]{3,60}$/.test(req.body.username)) return res.status(400).json({ error: 'Username may contain letters, numbers, dots, underscores and hyphens.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(req.body.email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (req.body.password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  if (req.body.phone !== undefined && (typeof req.body.phone !== 'string' || req.body.phone.trim().length > 30)) return res.status(400).json({ error: 'Phone must be at most 30 characters.' });
  const username = req.body.username.trim().toLowerCase();
  const email = req.body.email.trim().toLowerCase();
  const [existingUsers] = await pool.query('SELECT username, email FROM users WHERE username = ? OR email = ? LIMIT 1', [username, email]);
  if (existingUsers[0]) {
    if (existingUsers[0].email === email) return res.status(409).json({ error: 'This email is already registered. Use a different email or edit the existing account.' });
    return res.status(409).json({ error: 'This username is already in use. Choose a different username.' });
  }
  const passwordHash = await bcrypt.hash(req.body.password, 12);
  let schoolId = req.body.schoolId !== undefined ? Number(req.body.schoolId) : null;
  if (schoolId !== null && (!Number.isSafeInteger(schoolId) || schoolId < 1)) return res.status(400).json({ error: 'A valid school id is required.' });
  if (!isPlatformAdminRole(req.user.role)) {
    const assignedSchoolId = getEffectiveSchoolId(req.user);
    if (!assignedSchoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
    if (schoolId !== null && schoolId !== assignedSchoolId) return res.status(403).json({ error: 'You can only add users to your school.' });
    schoolId = assignedSchoolId;
  }
  try {
    const [result] = await pool.query('INSERT INTO users (full_name, username, email, phone, password_hash, role, school_id) VALUES (?, ?, ?, ?, ?, ?, ?)', [req.body.fullName.trim(), username, email, req.body.phone?.trim() || null, passwordHash, req.body.role, schoolId]);
    const [[createdUser]] = await pool.query('SELECT employee_number AS employeeNumber FROM users WHERE id = ?', [result.insertId]);
    res.status(201).json({ id: result.insertId, employeeNumber: createdUser?.employeeNumber, message: 'User created.' });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY' || error.code === '23505') {
      const duplicateField = /username/i.test(error.constraint || error.detail || error.message) ? 'username' : 'email';
      return res.status(409).json({ error: `This ${duplicateField} is already in use. Choose a different ${duplicateField}.` });
    }
    throw error;
  }
});

app.get('/api/users', requireAuth, authorize('school_admin', 'dos', 'doc', 'school_director'), async (req, res) => {
  const params = [];
  let whereClause = '';
  const canViewSensitiveProfileData = ['school_admin', 'dos', 'school_director', 'super_admin'].includes(req.user.role);
  const teacherSensitiveFields = canViewSensitiveProfileData
    ? 'tp.national_id AS teacherNationalId, tp.contract_type AS contractType, tp.contract_start AS contractStart, tp.contract_end AS contractEnd'
    : 'NULL AS teacherNationalId, NULL AS contractType, NULL AS contractStart, NULL AS contractEnd';
  const parentProfileFields = canViewSensitiveProfileData
    ? 'parent_profile.gender AS parentGender, parent_profile.province AS parentProvince, parent_profile.district AS parentDistrict, parent_profile.sector AS parentSector, parent_profile.cell AS parentCell, parent_profile.village AS parentVillage, parent_profile.national_id AS nationalId'
    : 'NULL AS parentGender, NULL AS parentProvince, NULL AS parentDistrict, NULL AS parentSector, NULL AS parentCell, NULL AS parentVillage, NULL AS nationalId';
  const parentChildrenField = canViewSensitiveProfileData
    ? `(SELECT STRING_AGG(CONCAT(linked_student.full_name, ' (', linked_student.admission_number, '; ', own_parent_link.relationship, ')'), ', ' ORDER BY linked_student.full_name)
      FROM parent_students own_parent_link JOIN students linked_student ON linked_student.id = own_parent_link.student_id
      WHERE own_parent_link.parent_id = u.id AND own_parent_link.school_id = u.school_id) AS linkedStudents`
    : 'NULL AS linkedStudents';
  if (!isPlatformAdminRole(req.user.role)) {
    const schoolId = getEffectiveSchoolId(req.user);
    if (!schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
    whereClause = " WHERE u.school_id = ? AND u.role <> 'super_admin'";
    params.push(schoolId);
  }
  const [rows] = await pool.query(`SELECT u.id, u.full_name AS fullName, u.username, u.email, u.phone, u.photo_key AS userPhotoKey, u.role, u.employee_number AS employeeNumber, u.is_active AS isActive, u.school_id AS schoolId, u.created_at AS createdAt, school.school_name AS schoolName,
    s.id AS profileId, s.admission_number AS admissionNumber, s.class_name AS className, s.gender, s.birthday, s.date_of_birth AS dateOfBirth, s.academic_year AS academicYear, s.photo_key AS photoKey, s.status AS studentStatus,
    COALESCE(NULLIF(TRIM(s.parent_phone), ''), NULLIF(TRIM(a.parent_phone), ''), linked_parent.phone) AS parentPhone,
    a.guardian_type AS guardianType, a.mother_name AS motherName, a.mother_phone AS motherPhone, a.mother_email AS motherEmail,
    a.father_name AS fatherName, a.father_phone AS fatherPhone, a.father_email AS fatherEmail,
    COALESCE(NULLIF(TRIM(a.guardian_name), ''), linked_parent.full_name) AS guardianName,
    COALESCE(NULLIF(TRIM(a.guardian_phone), ''), linked_parent.phone) AS guardianPhone,
    COALESCE(NULLIF(TRIM(a.guardian_email), ''), linked_parent.email) AS guardianEmail,
    a.primary_parent_role AS primaryParentRole,
    COALESCE(NULLIF(TRIM(a.parent_email), ''), linked_parent.email) AS parentEmail,
    COALESCE(NULLIF(TRIM(a.province), ''), linked_address.province) AS province,
    COALESCE(NULLIF(TRIM(a.district), ''), linked_address.district) AS district,
    COALESCE(NULLIF(TRIM(a.sector), ''), linked_address.sector) AS sector,
    COALESCE(NULLIF(TRIM(a.cell), ''), linked_address.cell) AS cell,
    COALESCE(NULLIF(TRIM(a.village), ''), linked_address.village) AS village,
    a.previous_school AS previousSchool,
    ${parentProfileFields},
    (SELECT COUNT(*) FROM parent_students own_parent_link WHERE own_parent_link.parent_id = u.id AND own_parent_link.school_id = u.school_id) AS linkedStudentCount,
    ${parentChildrenField},
    COALESCE(u.employee_number, tp.employee_number) AS profileEmployeeNumber, tp.employee_number AS teacherEmployeeNumber,
    tp.subject_or_module AS subjectOrModule, tp.gender AS teacherGender, tp.birthday AS teacherBirthday, tp.diploma_key AS diplomaKey,
    ${teacherSensitiveFields}
    FROM users u
    LEFT JOIN students s ON s.user_id = u.id
    LEFT JOIN applications a ON a.approved_student_id = s.id AND a.id = (SELECT MAX(latest_application.id) FROM applications latest_application WHERE latest_application.approved_student_id = s.id)
    LEFT JOIN users linked_parent ON linked_parent.id = (
      SELECT ps.parent_id FROM parent_students ps WHERE ps.student_id = s.id ORDER BY ps.is_primary DESC, ps.parent_id LIMIT 1
    )
    LEFT JOIN parent_profiles linked_address ON linked_address.user_id = linked_parent.id
    LEFT JOIN parent_profiles parent_profile ON parent_profile.user_id = u.id
    LEFT JOIN schools school ON school.id = u.school_id
    LEFT JOIN teacher_profiles tp ON tp.user_id = u.id ${whereClause} ORDER BY u.full_name`, params);
  res.json({ users: rows.filter((person) => canAccessUser(req.user, person)) });
});

app.get('/api/security-guard/permissions', requireAuth, authorize('school_admin', 'dos', 'doc', 'security_guard'), async (_req, res) => {
  try {
    const [rows] = await pool.query('SELECT id, title, description, enabled, granted_by AS grantedBy, granted_to AS grantedTo, permission_start AS permissionStart, permission_end AS permissionEnd, created_at AS createdAt FROM security_guard_permissions ORDER BY created_at DESC LIMIT 10');
    const [enabledRow] = await pool.query('SELECT id, title, description, enabled, granted_by AS grantedBy, granted_to AS grantedTo, permission_start AS permissionStart, permission_end AS permissionEnd, created_at AS createdAt FROM security_guard_permissions WHERE enabled = TRUE AND permission_start <= NOW() AND permission_end >= NOW() ORDER BY created_at DESC LIMIT 1');
    return res.json({ enabled: Boolean(enabledRow[0]), permissions: rows });
  } catch (error) {
    if (error && error.code === 'ER_NO_SUCH_TABLE') {
      return res.json({ enabled: false, permissions: [] });
    }
    console.error('[FKAMS security guard] Failed to load permissions.', error);
    return res.status(500).json({ error: 'Unable to load security guard permissions.' });
  }
});

app.post('/api/security-guard/permissions', requireAuth, authorize('school_admin', 'dos', 'doc'), async (req, res) => {
  try {
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const grantedTo = req.body?.grantedTo ? Number(req.body.grantedTo) : null;
    const permissionStart = String(req.body?.permissionStart || '').trim();
    const permissionEnd = String(req.body?.permissionEnd || '').trim();
    if (!title) return res.status(400).json({ error: 'Title is required.' });
    if (!permissionStart || !permissionEnd) return res.status(400).json({ error: 'Permission start and end time are required.' });
    const permissionStartDate = new Date(permissionStart);
    const permissionEndDate = new Date(permissionEnd);
    if (Number.isNaN(permissionStartDate.getTime()) || Number.isNaN(permissionEndDate.getTime())) return res.status(400).json({ error: 'Permission start and end must be valid date-time values.' });
    if (permissionEndDate <= permissionStartDate) return res.status(400).json({ error: 'Permission end time must be later than the start time.' });
    if (grantedTo && (!Number.isInteger(grantedTo) || grantedTo <= 0)) return res.status(400).json({ error: 'A valid security guard user is required.' });
    if (grantedTo) {
      const [guardUserRows] = await pool.query('SELECT id, email, role FROM users WHERE id = ? LIMIT 1', [grantedTo]);
      if (!guardUserRows[0]) return res.status(404).json({ error: 'Security guard user not found.' });
      if (guardUserRows[0].role !== 'security_guard') return res.status(400).json({ error: 'The selected user must be a security guard.' });
    }
    const [result] = await pool.query(
      'INSERT INTO security_guard_permissions (title, description, enabled, granted_by, granted_to, permission_start, permission_end, created_at) VALUES (?, ?, TRUE, ?, ?, ?, ?, NOW())',
      [title, description || null, req.user.sub, grantedTo, permissionStart, permissionEnd]
    );
    const [[permission]] = await pool.query('SELECT id, title, description, enabled, granted_by AS grantedBy, granted_to AS grantedTo, permission_start AS permissionStart, permission_end AS permissionEnd, created_at AS createdAt FROM security_guard_permissions WHERE id = ?', [result.insertId]);

    const recipients = grantedTo ? [grantedTo] : (await pool.query("SELECT id FROM users WHERE role = 'security_guard'"))[0].map((user) => user.id);
    for (const recipientId of recipients) {
      const [userRows] = await pool.query('SELECT email, phone, full_name AS fullName FROM users WHERE id = ? LIMIT 1', [recipientId]);
      const recipient = userRows[0];
      if (!recipient?.email && !recipient?.phone) continue;
      const subject = 'Security guard permission granted';
      const text = `Hello ${recipient.fullName || 'Security guard'}, your review permission for visitor approval has been granted. It is active from ${permissionStart} to ${permissionEnd}. Admin or DOS authorized this permission.`;
      const deliveries = [];
      if (recipient.email) deliveries.push(sendPermissionEmail({
        to: recipient.email,
        subject,
        text,
        html: `<div style="font-family:Arial,sans-serif;max-width:600px;padding:24px;border-radius:12px;background:#f6fbff"><h2 style="color:#1d7b91;margin-bottom:8px">${subject}</h2><p><strong>Security guard permission:</strong> ${escapeHtml(title)}</p><p><strong>Valid from:</strong> ${escapeHtml(permissionStart)}</p><p><strong>Valid until:</strong> ${escapeHtml(permissionEnd)}</p><p>${escapeHtml(description || 'No additional details were provided.')}</p><p>This permission allows approval or rejection of visitor requests during the active period.</p></div>`,
      }));
      if (recipient.phone) deliveries.push(sendWhatsAppNotification({ to: recipient.phone, name: recipient.fullName, message: text }));
      const results = await Promise.allSettled(deliveries);
      results.filter((result) => result.status === 'rejected').forEach((result) => console.error(`[FKAMS guard permission] ${result.reason?.message || 'Message delivery failed.'}`));
    }

    return res.status(201).json({ enabled: true, permission });
  } catch (error) {
    if (error && error.code === 'ER_NO_SUCH_TABLE') {
      return res.status(503).json({ error: 'Security guard permission tables are not initialized yet. Please run the database migration.' });
    }
    console.error('[FKAMS security guard] Failed to save permission.', error);
    return res.status(500).json({ error: 'Unable to save the security guard permission.' });
  }
});

app.get('/api/security-guard/visits', requireAuth, authorize('school_admin', 'dos', 'doc', 'security_guard'), async (_req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM security_visit_requests ORDER BY created_at DESC');
    return res.json({ requests: rows.map((row) => ({ ...row, photo: row.photo_data || null })) });
  } catch (error) {
    if (error && error.code === 'ER_NO_SUCH_TABLE') {
      return res.json({ requests: [] });
    }
    console.error('[FKAMS security guard] Failed to load visit requests.', error);
    return res.status(500).json({ error: 'Unable to load visit requests.' });
  }
});

app.post('/api/security-guard/visits', requireAuth, async (req, res) => {
  try {
    const type = ['guest', 'parent'].includes(req.body?.type) ? req.body.type : null;
    const fullName = String(req.body?.fullName || '').trim();
    const email = String(req.body?.email || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const purpose = String(req.body?.purpose || '').trim() || 'visit';
    const arrivalTime = req.body?.arrivalTime || new Date().toISOString();
    const description = String(req.body?.description || '').trim();
    const studentName = String(req.body?.studentName || '').trim();
    const photoData = String(req.body?.photo || '').trim();
    const language = ['en', 'fr', 'rw'].includes(req.body?.language) ? req.body.language : 'en';
    if (!type || !fullName || !email || !phone || !arrivalTime) return res.status(400).json({ error: 'Visitor type, full name, email, phone, and arrival time are required.' });
    const [result] = await pool.query(
      'INSERT INTO security_visit_requests (visitor_type, full_name, email, phone, purpose, arrival_time, description, student_name, photo_data, status, created_by, language, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())',
      [type, fullName, email, phone, purpose, arrivalTime, description || null, studentName || null, photoData || null, 'pending', req.user?.sub || null, language]
    );
    const [[request]] = await pool.query('SELECT * FROM security_visit_requests WHERE id = ?', [result.insertId]);
    await sendVisitorRequestNotification({ email, phone, name: fullName, status: 'pending', language, actorLabel: 'school guard' });
    return res.status(201).json({ request: { ...request, photo: request.photo_data || null } });
  } catch (error) {
    if (error && error.code === 'ER_NO_SUCH_TABLE') {
      return res.status(503).json({ error: 'Security guard visitor tracking tables are not initialized yet. Please run the database migration.' });
    }
    console.error('[FKAMS security guard] Failed to save visitor request.', error);
    return res.status(500).json({ error: 'Unable to save the visitor request.' });
  }
});

app.patch('/api/security-guard/visits/:id/status', requireAuth, authorize('school_admin', 'dos', 'doc', 'security_guard'), async (req, res) => {
  const requestId = Number(req.params.id);
  const status = ['approved', 'rejected', 'out', 'pending'].includes(req.body?.status) ? req.body.status : null;
  const comment = String(req.body?.comment || '').trim();
  if (!Number.isInteger(requestId) || !status) return res.status(400).json({ error: 'A valid request id and status are required.' });

  try {
    const [rows] = await pool.query('SELECT * FROM security_visit_requests WHERE id = ?', [requestId]);
    const currentRequest = rows[0];
    if (!currentRequest) return res.status(404).json({ error: 'Visitor request not found.' });
    if (currentRequest.status === status) return res.json({ request: { ...currentRequest, photo: currentRequest.photo_data || null }, message: 'Visitor request already has this status.' });

    if (req.user.role === 'security_guard') {
      const activePermission = await getActiveSecurityGuardPermission();
      if (!activePermission) return res.status(403).json({ error: 'Security guard review is not enabled by admin or DOS for the current date and time.' });
    }

    if (status === 'out' && currentRequest.status !== 'approved') return res.status(400).json({ error: 'Only approved visitors can be marked as out.' });

    const actorLabel = req.user.role === 'security_guard' ? 'security guard' : 'Headteacher';
    const [result] = await pool.query(
      'UPDATE security_visit_requests SET status = ?, review_comment = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?',
      [status, comment || null, req.user.sub, requestId]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Visitor request not found.' });

    const message = buildVisitorRequestMessage({ name: currentRequest.full_name, status, language: currentRequest.language || 'en', actorLabel });
    await sendVisitorRequestNotification({ email: currentRequest.email, phone: currentRequest.phone, name: currentRequest.full_name, status, language: currentRequest.language || 'en', actorLabel });
    if (currentRequest.email) {
      const title = status === 'approved' ? 'Visitor approved' : status === 'rejected' ? 'Visitor rejected' : 'Visitor exited';
      await pool.query("INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, 'in_app', ?, ?, NOW())", [req.user.sub, title, message]);
      await sendNotificationToUser({ recipientId: req.user.sub, title, message, context: 'FKAMS visitor status notification' });
    }

    const [allAdmins] = await pool.query("SELECT id FROM users WHERE role IN ('school_admin', 'dos', 'doc')");
    const adminTitle = status === 'approved' ? 'Visitor approved' : status === 'rejected' ? 'Visitor rejected' : 'Visitor exited';
    const adminMessage = `${currentRequest.full_name} was ${status} by ${actorLabel}.`;
    for (const admin of allAdmins) {
      await pool.query("INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, 'in_app', ?, ?, NOW())", [admin.id, adminTitle, adminMessage]);
      await sendNotificationToUser({ recipientId: admin.id, title: adminTitle, message: adminMessage, context: 'FKAMS visitor status notification' });
    }

    const [[updated]] = await pool.query('SELECT * FROM security_visit_requests WHERE id = ?', [requestId]);
    return res.json({ request: { ...updated, photo: updated.photo_data || null }, message });
  } catch (error) {
    if (error && error.code === 'ER_NO_SUCH_TABLE') {
      return res.status(503).json({ error: 'Security guard visitor tables are not initialized yet. Please run the database migration.' });
    }
    console.error('[FKAMS security guard] Failed to update visit status.', error);
    return res.status(500).json({ error: 'Unable to update the visitor request.' });
  }
});

app.patch('/api/users/:id', requireAuth, authorize('school_admin'), async (req, res) => {
  const userId = Number(req.params.id); const roles = ['school_admin', 'dos', 'teacher', 'doctor', 'student', 'parent', 'accountant', 'librarian', 'security_guard', 'director_of_discipline', 'secretary'];
  if (!Number.isInteger(userId)) return res.status(400).json({ error: 'A valid user id is required.' });
  if (req.body.role !== undefined && !roles.includes(req.body.role)) return res.status(400).json({ error: 'Invalid user role.' });
  if (req.body.role !== undefined && !canAssignUserRole(req.user, req.body.role)) {
    return res.status(403).json({ error: 'Only a School Director or Super Admin can assign the Headteacher role.' });
  }
  if (userId === Number(req.user.sub) && req.body.role && req.body.role !== 'school_admin') return res.status(400).json({ error: 'You cannot remove your own admin role.' });

  const schoolScope = getManagedUserScope(req.user);
  if (!schoolScope) return res.status(403).json({ error: 'This account is not assigned to a school.' });
  const [currentUser] = await pool.query(`SELECT id, email, role FROM users WHERE id = ?${schoolScope.clause}`, [userId, ...schoolScope.values]);
  if (!currentUser[0]) return res.status(404).json({ error: 'User not found.' });
  if (req.body.role !== undefined && !canChangeUserRole(req.user, currentUser[0])) {
    return res.status(403).json({ error: 'Headteachers cannot change a School Director role.' });
  }
  if (!canAccessUser(req.user, currentUser[0])) {
    return res.status(403).json({ error: 'Headteachers cannot view or manage School Director accounts.' });
  }

  const fields = { fullName: 'full_name', email: 'email', phone: 'phone', role: 'role' }; const updates = []; const values = [];
  for (const [key, column] of Object.entries(fields)) {
    if (req.body[key] === undefined) continue;
    if (key === 'role' && !roles.includes(req.body[key])) continue;
    const value = typeof req.body[key] === 'string' ? req.body[key].trim() : req.body[key];
    if (key === 'email') {
      const normalizedEmail = value.toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return res.status(400).json({ error: 'Enter a valid email address.' });
      if (normalizedEmail !== String(currentUser[0].email || '').toLowerCase()) {
        const [duplicate] = await pool.query('SELECT id FROM users WHERE email = ? AND id != ? LIMIT 1', [normalizedEmail, userId]);
        if (duplicate[0]) return res.status(409).json({ error: 'This email is already registered to another account.' });
      }
      updates.push(`${column} = ?`);
      values.push(normalizedEmail);
      continue;
    }
    updates.push(`${column} = ?`);
    values.push(value);
  }

  if (req.body.password !== undefined) { if (typeof req.body.password !== 'string' || req.body.password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' }); updates.push('password_hash = ?'); values.push(await bcrypt.hash(req.body.password, 12)); }
  if (!updates.length) return res.status(400).json({ error: 'At least one user field is required.' }); values.push(userId, ...schoolScope.values);
  try {
    const protectDirectorRole = req.user.role === 'school_admin' && req.body.role !== undefined;
    const protectedRoleClause = protectDirectorRole ? " AND role <> 'school_director'" : '';
    const [result] = await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?${protectedRoleClause}${schoolScope.clause}`, values);
    if (!result.affectedRows) {
      if (protectDirectorRole) {
        const [target] = await pool.query(`SELECT role FROM users WHERE id = ?${schoolScope.clause}`, [userId, ...schoolScope.values]);
        if (target[0]?.role === 'school_director') return res.status(403).json({ error: 'School admins cannot change a School Director role.' });
      }
      return res.status(404).json({ error: 'User not found.' });
    }
    return res.json({ message: 'User updated.' });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Email is already registered.' });
    throw error;
  }
});

app.patch('/api/teachers/:id/profile', requireAuth, authorize('school_admin'), async (req, res) => {
  const userId = Number(req.params.id);
  if (!Number.isInteger(userId)) return res.status(400).json({ error: 'A valid teacher id is required.' });
  if (req.body.gender !== undefined && !['male', 'female', 'other'].includes(req.body.gender)) return res.status(400).json({ error: 'Invalid gender.' });
  const schoolScope = getManagedUserScope(req.user);
  if (!schoolScope) return res.status(403).json({ error: 'This account is not assigned to a school.' });
  const [teachers] = await pool.query(`SELECT id FROM users WHERE id = ? AND role = 'teacher'${schoolScope.clause}`, [userId, ...schoolScope.values]);
  if (!teachers.length) return res.status(404).json({ error: 'Teacher not found.' });
  const fields = { gender: 'gender', birthday: 'birthday', subjectOrModule: 'subject_or_module', diplomaKey: 'diploma_key', employeeNumber: 'employee_number' };
  const updates = []; const values = [];
  Object.entries(fields).forEach(([key, column]) => { if (req.body[key] !== undefined) { updates.push(`${column} = ?`); values.push(typeof req.body[key] === 'string' ? req.body[key].trim() : req.body[key]); } });
  if (!updates.length) return res.status(400).json({ error: 'At least one teacher profile field is required.' });
  values.push(userId);
  let profileScope = '';
  if (schoolScope.values.length) {
    profileScope = ' AND school_id = ?';
    values.push(...schoolScope.values);
  }
  const [result] = await pool.query(`UPDATE teacher_profiles SET ${updates.join(', ')} WHERE user_id = ?${profileScope}`, values);
  if (!result.affectedRows) return res.status(404).json({ error: 'Teacher profile not found.' });
  res.json({ message: 'Teacher profile updated.' });
});

app.delete('/api/users/:id', requireAuth, authorize('school_admin'), async (req, res) => {
  const userId = Number(req.params.id); if (!Number.isInteger(userId)) return res.status(400).json({ error: 'A valid user id is required.' });
  if (userId === Number(req.user.sub)) return res.status(400).json({ error: 'You cannot delete your own admin account.' });
  const schoolScope = getManagedUserScope(req.user);
  if (!schoolScope) return res.status(403).json({ error: 'This account is not assigned to a school.' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [target] = await connection.query(`SELECT id, role FROM users WHERE id = ?${schoolScope.clause} FOR UPDATE`, [userId, ...schoolScope.values]);
    if (!target.length) { await connection.rollback(); return res.status(404).json({ error: 'User not found.' }); }
    if (!canAccessUser(req.user, target[0])) { await connection.rollback(); return res.status(403).json({ error: 'Headteachers cannot view or manage School Director accounts.' }); }
    await connection.query('DELETE FROM students WHERE user_id = ?', [userId]);
    await connection.query('DELETE FROM teacher_profiles WHERE user_id = ?', [userId]);
    const [result] = await connection.query(`DELETE FROM users WHERE id = ?${schoolScope.clause}`, [userId, ...schoolScope.values]);
    if (!result.affectedRows) { await connection.rollback(); return res.status(404).json({ error: 'User not found.' }); }
    await connection.commit();
    res.json({ message: 'User and dependent records deleted.' });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_ROW_IS_REFERENCED_2' || error.code === 'ER_ROW_IS_REFERENCED' || error.code === '23503') return res.status(409).json({ error: 'This account has historical records that prevent deletion. Reassign those records before deleting the account.' });
    throw error;
  } finally { connection.release(); }
});

app.patch('/api/users/:id/role', requireAuth, authorize('school_admin'), async (req, res) => {
  const roles = ['school_admin', 'dos', 'teacher', 'doctor', 'student', 'parent', 'accountant', 'librarian', 'security_guard', 'director_of_discipline', 'secretary'];
  const userId = Number(req.params.id);
  if (!Number.isInteger(userId) || !roles.includes(req.body?.role)) return res.status(400).json({ error: 'A valid user id and role are required.' });
  if (!canAssignUserRole(req.user, req.body.role)) {
    return res.status(403).json({ error: 'Only a School Director or Super Admin can assign the Headteacher role.' });
  }
  if (userId === Number(req.user.sub) && req.body.role !== 'school_admin') return res.status(400).json({ error: 'You cannot remove your own admin role.' });
  const schoolScope = getManagedUserScope(req.user);
  if (!schoolScope) return res.status(403).json({ error: 'This account is not assigned to a school.' });
  const protectDirectorRole = req.user.role === 'school_admin';
  const protectedRoleClause = protectDirectorRole ? " AND role <> 'school_director'" : '';
  const [result] = await pool.query(`UPDATE users SET role = ? WHERE id = ?${protectedRoleClause}${schoolScope.clause}`, [req.body.role, userId, ...schoolScope.values]);
  if (!result.affectedRows) {
    if (protectDirectorRole) {
      const [target] = await pool.query(`SELECT role FROM users WHERE id = ?${schoolScope.clause}`, [userId, ...schoolScope.values]);
      if (target[0]?.role === 'school_director') return res.status(403).json({ error: 'School admins cannot change a School Director role.' });
    }
    return res.status(404).json({ error: 'User not found in the active database.' });
  }
  res.json({ message: 'User role updated.' });
});

app.post('/api/applications', upload.fields([{ name: 'applicantPhoto', maxCount: 1 }, { name: 'report', maxCount: 1 }]), async (req, res) => {
  const files = req.files || {};
  const discardUploads = () => Object.values(files).flat().forEach((file) => fs.rmSync(file.path, { force: true }));
  const contact = String(req.body.parentPhone || '').trim();
  const parentEmail = contact.includes('@') ? contact : String(req.body.parentEmail || '').trim() || '';
  const parentPhone = contact.includes('@') ? null : contact;
  const error = bodyErrors(req.body, [['applicantName', 'Applicant name', 120], ['desiredClass', 'Desired class', 80]]) || ((!parentPhone && !parentEmail) ? 'A parent phone number or email is required.' : null);
  if (error) { discardUploads(); return res.status(400).json({ error }); }
  if (req.body.gender && !['male', 'female', 'other'].includes(req.body.gender)) { discardUploads(); return res.status(400).json({ error: 'Invalid gender.' }); }
  if (parentEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parentEmail)) { discardUploads(); return res.status(400).json({ error: 'Enter a valid parent email.' }); }
  let schoolId = req.body.schoolId === undefined ? null : Number(req.body.schoolId);
  if (!Number.isSafeInteger(schoolId) || schoolId <= 0) { discardUploads(); return res.status(400).json({ error: 'Choose a valid school before submitting an application.' }); }
  const [[school]] = await pool.query("SELECT id FROM schools WHERE id = ? AND status IN ('active', 'approved') LIMIT 1", [schoolId]);
  if (!school) { discardUploads(); return res.status(404).json({ error: 'The selected school is not currently accepting applications.' }); }
  const currentYear = await getPublicCurrentAcademicYear(pool, schoolId);
  if (!currentYear) { discardUploads(); return res.status(409).json({ error: 'No active academic year is configured.' }); }
  return runWithSchoolContext({ schoolId, allowAuthLookup: true }, async () => {
    const [matchingClasses] = await pool.query('SELECT id FROM classes WHERE name = ? AND academic_year = ? AND school_id = ? AND is_active = TRUE LIMIT 1', [req.body.desiredClass.trim(), currentYear.name, schoolId]);
    if (!matchingClasses.length) { discardUploads(); return res.status(400).json({ error: 'Select a class from the active academic year.' }); }
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    const uploadedFiles = Object.values(files).flat();
    if (uploadedFiles.some((file) => !allowedTypes.includes(file.mimetype))) {
      uploadedFiles.forEach((file) => fs.rmSync(file.path, { force: true }));
      return res.status(400).json({ error: 'Photo must be JPG, PNG or WEBP; report must be PDF or an image.' });
    }
    const fileUrl = (file) => file ? `${process.env.PUBLIC_API_URL || `http://localhost:${port}`}/uploads/${file.filename}` : null;
    const reviewCode = String(crypto.randomInt(100000, 1000000));
    const reviewCodeHash = await bcrypt.hash(reviewCode, 10);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [result] = await connection.query(`INSERT INTO applications
    (school_id, applicant_name, applicant_photo_key, guardian_type, mother_name, mother_phone, mother_email, father_name, father_phone, father_email, guardian_name, guardian_phone, guardian_email, primary_parent_role, parent_phone, parent_email, review_code_hash, province, district, sector, cell, village, desired_class, gender, birthday, previous_school, result_slip_key, report_key, academic_year)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [schoolId, req.body.applicantName.trim(), fileUrl(files.applicantPhoto?.[0]),
      req.body.guardianType?.trim() || null,
      req.body.motherName?.trim() || null, req.body.motherPhone?.trim() || null, req.body.motherEmail?.trim() || null,
      req.body.fatherName?.trim() || null, req.body.fatherPhone?.trim() || null, req.body.fatherEmail?.trim() || null,
      req.body.guardianName?.trim() || null, req.body.guardianPhone?.trim() || null, req.body.guardianEmail?.trim() || null,
      req.body.primaryParentRole?.trim() || null,
      parentPhone || '', parentEmail, reviewCodeHash,
      req.body.province?.trim() || null, req.body.district?.trim() || null, req.body.sector?.trim() || null, req.body.cell?.trim() || null, req.body.village?.trim() || null,
      req.body.desiredClass.trim(), req.body.gender || null, req.body.birthday || null, req.body.previousSchool?.trim() || null,
      req.body.resultSlipKey?.trim() || null, fileUrl(files.report?.[0]), currentYear.name]);
      const notification = await deliverApplicationReceived({ destination: parentEmail, phone: parentPhone, name: req.body.applicantName.trim(), applicationId: result.insertId, reviewCode });
      await connection.commit();
      res.status(201).json({ id: result.insertId, status: 'pending', notification, message: `Application submitted. The confirmation was sent by ${notification}.` });
    } catch (submitError) {
      await connection.rollback();
      Object.values(files).flat().forEach((file) => fs.rmSync(file.path, { force: true }));
      if (submitError.statusCode) return res.status(submitError.statusCode).json({ error: submitError.message });
      throw submitError;
    } finally { connection.release(); }
  });
});

app.get('/api/applications', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const schoolId = getEffectiveSchoolId(req.user);
  if (!isPlatformAdminRole(req.user.role) && !schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
  const scope = isPlatformAdminRole(req.user.role) ? '' : ' AND school_id = ?';
  const params = isPlatformAdminRole(req.user.role) ? [] : [schoolId];
  const [rows] = await pool.query(`SELECT * FROM applications
    WHERE (status IN ('pending', 'rejected') OR (status = 'approved' AND approved_student_id IS NULL))${scope}
    ORDER BY created_at DESC`, params);
  res.json({ applications: rows });
});

app.get('/api/public/classes', async (req, res) => {
  let schoolId = req.query.schoolId === undefined ? null : Number(req.query.schoolId);
  if (schoolId !== null && (!Number.isInteger(schoolId) || schoolId <= 0)) return res.status(400).json({ error: 'A valid school id is required.' });
  if (schoolId === null) return res.json({ classes: [] });
  try {
    const classes = await runWithSchoolContext({ schoolId, allowAuthLookup: true }, async () => {
      const [[school]] = await pool.query("SELECT id FROM schools WHERE id = ? AND status IN ('active', 'approved') LIMIT 1", [schoolId]);
      if (!school) return { classes: [], categories: [] };
      const [[currentYear]] = await pool.query(
        "SELECT name FROM academic_years WHERE school_id = ? AND status = 'active' AND is_current = TRUE ORDER BY start_date DESC LIMIT 1",
        [schoolId],
      );
      const [[schoolStructure]] = await pool.query("SELECT configuration FROM sdms WHERE school_id = ? AND entry_type = 'school' LIMIT 1", [schoolId]);
      const configuration = typeof schoolStructure?.configuration === 'string'
        ? JSON.parse(schoolStructure.configuration)
        : schoolStructure?.configuration;
      const configuredClasses = configuration?.enabledCategories && configuration?.categories
        ? buildSdmsClasses(configuration)
        : [];
      const normalizeClassName = (name) => String(name || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
      const configuredClassByName = new Map(configuredClasses.map((item) => [normalizeClassName(item.className), item]));
      const categoriesByCode = new Map(configuredClasses.map((item) => [item.categoryCode, { categoryCode: item.categoryCode, categoryName: item.categoryName }]));
      const categories = [...categoriesByCode.values()];
      if (!currentYear) return { classes: [], categories };
      let [rows] = await pool.query(`SELECT c.id, c.name, c.academic_year AS academicYear,
        d.category_code AS categoryCode, d.category_name AS categoryName,
        d.program_code AS programCode, d.program_name AS programName, d.level_code AS levelCode,
        d.base_class AS baseClass
        FROM classes c JOIN schools school ON school.id = c.school_id
        LEFT JOIN sdms d ON d.class_id = c.id AND d.entry_type = 'class' AND d.status = 'active'
        WHERE c.academic_year = ? AND c.is_active = TRUE AND c.school_id = ?
        ORDER BY d.category_code, d.program_name, c.name`, [currentYear.name, schoolId]);
      if (!rows.length) {
        [rows] = await pool.query(`SELECT c.id, c.name, c.academic_year AS academicYear,
          d.category_code AS categoryCode, d.category_name AS categoryName,
          d.program_code AS programCode, d.program_name AS programName, d.level_code AS levelCode,
          d.base_class AS baseClass
          FROM classes c JOIN schools school ON school.id = c.school_id
          LEFT JOIN sdms d ON d.class_id = c.id AND d.entry_type = 'class' AND d.status = 'active'
          WHERE c.is_active = TRUE AND c.school_id = ?
          ORDER BY c.academic_year DESC, d.category_code, d.program_name, c.name`, [schoolId]);
      }
      for (const schoolClass of rows) {
        if (!schoolClass.categoryCode) {
          if (!categoriesByCode.has('other')) {
            categoriesByCode.set('other', { categoryCode: 'other', categoryName: 'Classes' });
          }
          continue;
        }
        if (!categoriesByCode.has(schoolClass.categoryCode)) {
          categoriesByCode.set(schoolClass.categoryCode, {
            categoryCode: schoolClass.categoryCode,
            categoryName: schoolClass.categoryName || schoolClass.categoryCode,
          });
        }
      }
      const availableCategories = [...categoriesByCode.values()];
      const classes = rows.map((schoolClass) => {
        const configuredClass = configuredClassByName.get(normalizeClassName(schoolClass.baseClass || schoolClass.name));
        if (!configuredClass) return {
          ...schoolClass,
          categoryCode: schoolClass.categoryCode || 'other',
          categoryName: schoolClass.categoryName || 'Classes',
        };
        const useConfiguredCategory = !schoolClass.categoryCode || schoolClass.categoryCode === 'other';
        return {
          ...schoolClass,
          categoryCode: useConfiguredCategory ? configuredClass.categoryCode : schoolClass.categoryCode,
          categoryName: useConfiguredCategory ? configuredClass.categoryName : schoolClass.categoryName,
          programCode: schoolClass.programCode || configuredClass.programCode,
          programName: schoolClass.programName || configuredClass.programName,
          levelCode: schoolClass.levelCode || configuredClass.levelCode,
        };
      });
      return { classes, categories: availableCategories };
    });
    return res.json(classes || { classes: [], categories: [] });
  } catch (error) {
    console.error('GET /api/public/classes failed:', error);
    return res.status(503).json({ error: 'Unable to load classes for the selected school.' });
  }
});
app.get('/api/public/academic-years/current', async (req, res) => {
  const requestedSchoolId = Number(req.query?.schoolId);
  const schoolId = Number.isSafeInteger(requestedSchoolId) && requestedSchoolId > 0 ? requestedSchoolId : 2;
  const year = await getPublicCurrentAcademicYear(pool, schoolId);
  res.json(year);
});

app.post('/api/public/parent-registration/prefill', async (req, res) => {
  const admissionNumber = String(req.body?.admissionNumber || '').trim();
  if (!admissionNumber) return res.status(400).json({ error: 'Admission number is required.' });
  let student;
  try {
    [[student]] = await pool.query(`SELECT s.id, s.full_name AS fullName, s.admission_number AS admissionNumber,
        s.school_id AS schoolId, a.guardian_type AS guardianType, a.primary_parent_role AS primaryParentRole,
        a.mother_name AS motherName, a.mother_phone AS motherPhone, a.mother_email AS motherEmail,
        a.father_name AS fatherName, a.father_phone AS fatherPhone, a.father_email AS fatherEmail,
        a.guardian_name AS guardianName, a.guardian_phone AS guardianPhone, a.guardian_email AS guardianEmail
      FROM students s
      LEFT JOIN applications a ON a.approved_student_id = s.id
      WHERE LOWER(TRIM(s.admission_number)) = LOWER(TRIM(?)) ORDER BY a.id DESC LIMIT 1`, [admissionNumber]);
  } catch (error) {
    console.error('POST /api/public/parent-registration/prefill failed:', error);
    return res.status(503).json({ error: 'Unable to look up the student right now.' });
  }
  if (!student) return res.status(404).json({ error: 'No student was found with that admission number.' });
  const slots = [];
  const guardianType = student.guardianType || 'both';
  if (['both', 'mother'].includes(guardianType) && student.motherName) {
    slots.push({ role: 'mother', name: '', email: '', phone: '', primary: student.primaryParentRole === 'mother' });
  }
  if (['both', 'father'].includes(guardianType) && student.fatherName) {
    slots.push({ role: 'father', name: '', email: '', phone: '', primary: student.primaryParentRole === 'father' });
  }
  if (guardianType === 'guardian' && student.guardianName) {
    slots.push({ role: 'guardian', name: '', email: '', phone: '', primary: false });
  }
  if (!slots.length) {
    if (guardianType === 'guardian') slots.push({ role: 'guardian', name: '', email: '', phone: '', primary: false });
    else {
      slots.push({ role: 'mother', name: '', email: '', phone: '', primary: student.primaryParentRole === 'mother' });
      slots.push({ role: 'father', name: '', email: '', phone: '', primary: student.primaryParentRole === 'father' });
    }
  }
  res.json({ student: { id: student.id, fullName: student.fullName, admissionNumber: student.admissionNumber }, guardianType, slots });
});

app.post('/api/public/parent-register', async (req, res) => {
  return res.status(503).json({ error: 'Public parent account linking is temporarily unavailable. Contact the school administration to link a parent account securely.' });
  const fullName = String(req.body?.fullName || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const phone = String(req.body?.phone || '').trim();
  const gender = ['male', 'female', 'other'].includes(req.body?.gender) ? req.body.gender : null;
  const admissionNumber = String(req.body?.admissionNumber || '').trim();
  const nationalId = String(req.body?.nationalId || '').trim();
  const password = String(req.body?.password || '');
  const parentRole = ['mother', 'father', 'guardian'].includes(req.body?.parentRole) ? req.body.parentRole : null;
  if (!fullName || (!email && !phone) || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) || (phone && phone.length < 7) || !gender || !admissionNumber || !nationalId || !parentRole || password.length < 8) {
    return res.status(400).json({ error: 'Full name, at least email or phone, gender, national ID, parent role, student admission number and a password of at least 8 characters are required.' });
  }
  const [[student]] = await pool.query('SELECT id, user_id AS userId, full_name AS fullName, admission_number AS admissionNumber, school_id AS schoolId FROM students WHERE LOWER(TRIM(admission_number)) = LOWER(TRIM(?)) LIMIT 1', [admissionNumber]);
  if (!student) return res.status(404).json({ error: 'No student was found with that admission number.' });
  const [[existingRoleLink]] = await pool.query('SELECT parent_id AS parentId FROM parent_students WHERE student_id = ? AND relationship = ? LIMIT 1', [student.id, parentRole]);
  if (existingRoleLink) return res.status(409).json({ error: `A ${parentRole} account is already linked to this student. Contact administration if the link needs correction.` });
  const [[existingUser]] = await pool.query('SELECT id FROM users WHERE email = ? OR phone = ? LIMIT 1', [email, phone]);
  if (existingUser) return res.status(409).json({ error: 'This email or phone number is already registered.' });
  const username = `parent-${crypto.randomInt(100000, 1000000)}`;
  const connection = await pool.getConnection();
  let committed = false;
  try {
    await connection.beginTransaction();
    const passwordHash = await bcrypt.hash(password, 12);
    const [userResult] = await connection.query('INSERT INTO users (full_name, username, email, phone, password_hash, role, school_id) VALUES (?, ?, ?, ?, ?, \'parent\', ?)', [fullName, username, email || null, phone || null, passwordHash, student.schoolId]);
    await connection.query('INSERT INTO parent_profiles (user_id, gender, province, district, sector, cell, village, national_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET gender = EXCLUDED.gender, province = EXCLUDED.province, district = EXCLUDED.district, sector = EXCLUDED.sector, cell = EXCLUDED.cell, village = EXCLUDED.village, national_id = EXCLUDED.national_id', [userResult.insertId, gender, req.body.province || null, req.body.district || null, req.body.sector || null, req.body.cell || null, req.body.village || null, nationalId]);
    const [[application]] = await pool.query('SELECT primary_parent_role AS primaryParentRole FROM applications WHERE approved_student_id = ? ORDER BY id DESC LIMIT 1', [student.id]);
    const isPrimary = req.body.isPrimary === true || req.body.isPrimary === 'true' || (application?.primaryParentRole === parentRole);
    if (isPrimary) await connection.query('UPDATE parent_students SET is_primary = FALSE WHERE student_id = ?', [student.id]);
    await connection.query('INSERT INTO parent_students (parent_id, student_id, school_id, relationship, is_primary) VALUES (?, ?, ?, ?, ?)', [userResult.insertId, student.id, student.schoolId, parentRole, isPrimary]);
    const registrationMessage = `Dear ${fullName}, you are now linked to ${student.fullName}. Your username is ${username}.`;
    await connection.query("INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, 'in_app', ?, ?, NOW())", [userResult.insertId, 'Parent registration complete', registrationMessage]);
    await connection.commit();
    committed = true;
    try {
      await sendNotificationToUser({ recipientId: userResult.insertId, title: 'Parent registration complete', message: registrationMessage, context: 'FKAMS parent registration' });
    } catch (notificationError) {
      console.error('[FKAMS parent registration] Notification delivery failed:', notificationError);
    }
    const auth = await runWithSchoolContext({
      schoolId: student.schoolId,
      allowAuthLookup: true,
      authenticated: true,
      userId: userResult.insertId,
    }, () => signUser({ id: userResult.insertId, full_name: fullName, email, phone, role: 'parent', school_id: student.schoolId }));
    res.status(201).json({ message: 'Parent registered and linked to the student.', username, studentName: student.fullName, ...auth });
  } catch (error) {
    if (!committed) await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'This parent account or student link already exists.' });
    throw error;
  } finally { connection.release(); }
});

app.post('/api/public/applications/review', async (req, res) => {
  const applicationId = Number(req.body?.applicationId);
  const reviewCode = String(req.body?.reviewCode || '').trim();
  if (!Number.isInteger(applicationId) || applicationId < 1 || !/^\d{6}$/.test(reviewCode)) return res.status(400).json({ error: 'Enter the application number and the 6-digit review code from the email.' });
  const [[application]] = await pool.query(`SELECT a.id, a.applicant_name AS applicantName, a.desired_class AS desiredClass, a.status,
    a.reviewer_comment AS reviewerComment, a.created_at AS createdAt, a.review_code_hash AS reviewCodeHash,
    a.temporary_password AS temporaryPassword, s.admission_number AS admissionNumber, u.username
    FROM applications a LEFT JOIN students s ON s.id = a.approved_student_id LEFT JOIN users u ON u.id = s.user_id
    WHERE a.id = ? AND a.review_code_hash IS NOT NULL LIMIT 1`, [applicationId]);
  if (!application || !(await bcrypt.compare(reviewCode, application.reviewCodeHash || ''))) return res.status(404).json({ error: 'The application number or review code is incorrect.' });
  const { reviewCodeHash, ...safeApplication } = application;
  const status = application.status === 'rejected' ? 'rejected' : application.status === 'approved' ? 'approved' : 'pending';
  const reviewMessage = status === 'approved'
    ? `Admission number: ${application.admissionNumber || '-'} | Login username: ${application.username || '-'} | Default password: ${application.temporaryPassword || '-'} | Please change the password after your first login.`
    : safeApplication.reviewerComment;
  res.json({ application: { ...safeApplication, reviewerComment: reviewMessage, status } });
});

app.patch('/api/applications/:id/status', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const status = ['approved', 'rejected'].includes(req.body?.status) ? req.body.status : null;
  if (!status) return res.status(400).json({ error: 'Status must be approved or rejected.' });
  const schoolId = getEffectiveSchoolId(req.user);
  if (!isPlatformAdminRole(req.user.role) && !schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
  const schoolScope = isPlatformAdminRole(req.user.role) ? '' : ' AND school_id = ?';
  if (status === 'rejected') {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const params = [req.params.id];
      if (schoolScope) params.push(schoolId);
      const [[application]] = await connection.query(`SELECT * FROM applications WHERE id = ?${schoolScope} AND status = 'pending' FOR UPDATE`, params);
      if (!application) { await connection.rollback(); return res.status(404).json({ error: 'Pending application not found.' }); }
      const updateParams = [status, req.body.comment?.trim() || null, req.params.id];
      if (schoolScope) updateParams.push(schoolId);
      await connection.query(`UPDATE applications SET status = ?, rejected_at = CURRENT_TIMESTAMP, reviewer_comment = ? WHERE id = ?${schoolScope} AND status = 'pending'`, updateParams);
      await connection.commit();
      let notification = 'Application rejected and added to system notifications.';
      try {
        await notifyAdmissionInSystem({ application: { ...application, reviewer_comment: req.body.comment?.trim() || null }, status });
        await notifyAdmission({ application, status });
        notification = 'Application rejected and parent notified by email and system notification.';
      } catch (notificationError) {
        console.error(`[FKAMS admission notification] ${notificationError.message}`);
        notification = 'Application rejected, but notification delivery was not fully completed. Check the backend logs.';
      }
      return res.json({ message: notification });
    } catch (error) { await connection.rollback(); if (error.statusCode) return res.status(error.statusCode).json({ error: error.message }); throw error; } finally { connection.release(); }
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const selectParams = [req.params.id];
    if (schoolScope) selectParams.push(schoolId);
    const [applications] = await connection.query(`SELECT * FROM applications WHERE id = ?${schoolScope} AND status = 'pending' FOR UPDATE`, selectParams);
    const application = applications[0];
    if (!application) { await connection.rollback(); return res.status(404).json({ error: 'Pending application not found.' }); }
    const assignedClassId = Number(req.body?.assignedClassId);
    const resolvedClass = await resolveApplicationClassAssignment(connection, application, Number.isInteger(assignedClassId) ? assignedClassId : null);
    if (resolvedClass?.error) {
      await connection.rollback();
      return res.status(400).json({ error: resolvedClass.error });
    }
    const reviewerComment = req.body.comment?.trim() || null;
    await connection.query('UPDATE applications SET status = \'approved\', approved_at = NOW(), reviewer_comment = ?, desired_class = ? WHERE id = ?', [reviewerComment, resolvedClass.name, application.id]);
    const approvedApplication = { ...application, desired_class: resolvedClass.name, academic_year: application.academic_year || String(new Date().getFullYear()) };
    const student = await createStudentForApplication(connection, approvedApplication);
    await connection.commit();
    let notification = 'Application approved and system notification recorded.';
    try {
      await notifyAdmissionInSystem({ application: { ...approvedApplication, reviewer_comment: reviewerComment }, status: 'approved', admissionNumber: student.admissionNumber, username: student.username, temporaryPassword: student.temporaryPassword, studentUserId: student.userId });
      await notifyAdmission({ application: approvedApplication, status: 'approved', admissionNumber: student.admissionNumber, username: student.username, temporaryPassword: student.temporaryPassword });
      notification = 'Application approved. Credentials were sent by email and a separate system notification was recorded.';
    } catch (notificationError) {
      console.error(`[FKAMS admission notification] ${notificationError.message}`);
      notification = 'Application approved, but notification delivery was not fully completed. Check the backend logs.';
    }
    res.json({ message: notification, admissionNumber: student.admissionNumber, username: student.username });
  } catch (error) { await connection.rollback(); if (error.statusCode) return res.status(error.statusCode).json({ error: error.message }); if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A student account for this application already exists.' }); throw error; } finally { connection.release(); }
});

app.get('/api/students', requireAuth, async (req, res) => {
  let query = `SELECT DISTINCT s.id, s.admission_number AS admissionNumber, s.full_name AS fullName, s.class_name AS className, s.gender, s.parent_phone AS parentPhone, s.qr_token AS qrToken, s.status, s.school_id AS schoolId,
    (NULLIF(TRIM(COALESCE(s.parent_phone, '')), '') IS NOT NULL OR EXISTS (SELECT 1 FROM parent_students guardian_link WHERE guardian_link.student_id = s.id)) AS hasGuardianInfo,
    (SELECT u.email FROM parent_students ps JOIN users u ON u.id = ps.parent_id WHERE ps.student_id = s.id ORDER BY ps.parent_id LIMIT 1) AS parentEmail
    FROM students s`;
  const params = [];
  if (req.user.role === 'teacher') { query += ' JOIN student_classes sc ON sc.student_id = s.id JOIN teacher_assignments ta ON ta.class_id = sc.class_id WHERE ta.teacher_id = ? AND s.school_id = ? AND s.status = \'active\''; params.push(req.user.sub, getEffectiveSchoolId(req.user)); }
  else if (req.user.role === 'parent') { query += ' JOIN parent_students ps ON ps.student_id = s.id WHERE ps.parent_id = ? AND s.school_id = ?'; params.push(req.user.sub, getEffectiveSchoolId(req.user)); }
  else if (req.user.role === 'student') { query += ' WHERE s.user_id = ? AND s.school_id = ?'; params.push(req.user.sub, getEffectiveSchoolId(req.user)); }
  else if (req.user.role === 'doctor') {
    const schoolId = getEffectiveSchoolId(req.user);
    if (!schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
    query = `SELECT s.id, s.admission_number AS admissionNumber, s.full_name AS fullName,
      s.class_name AS className, s.gender,
      (NULLIF(TRIM(COALESCE(s.parent_phone, '')), '') IS NOT NULL OR EXISTS (SELECT 1 FROM parent_students guardian_link WHERE guardian_link.student_id = s.id)) AS hasGuardianInfo,
      s.status
      FROM students s`;
    query += ' WHERE s.school_id = ?';
    params.push(schoolId);
  }
  else if (isPlatformAdminRole(req.user.role)) { query += ' WHERE 1 = 1'; }
  else if (req.user.role === 'director_of_discipline') {
    const schoolId = getEffectiveSchoolId(req.user);
    if (!schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
    query += ' WHERE s.school_id = ?';
    params.push(schoolId);
  }
  else if (!['school_admin', 'school_director', 'dos', 'accountant'].includes(req.user.role)) return res.status(403).json({ error: 'You do not have permission to view students.' });
  else if (getEffectiveSchoolId(req.user) !== null) { query += ' WHERE s.school_id = ?'; params.push(getEffectiveSchoolId(req.user)); }
  query += ' ORDER BY s.full_name ASC';
  const [rows] = await pool.query(query, params);
  res.json({ students: rows });
});

app.post('/api/students', requireAuth, authorize('school_admin', 'dos'), (_req, res) => {
  res.status(409).json({ error: 'Student accounts are created after an admissions application is approved.' });
});

app.post('/api/teachers/register', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const error = bodyErrors(req.body, [['fullName', 'Full name', 120], ['email', 'Email', 190]]);
  if (error) return res.status(400).json({ error });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(req.body.email.trim())) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (typeof req.body.password !== 'string' || req.body.password.length < 8 || req.body.password !== req.body.repassword) return res.status(400).json({ error: 'Password must be at least 8 characters and match confirmation.' });
  if (!['male', 'female', 'other'].includes(req.body.gender) || typeof req.body.birthday !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(req.body.birthday)) return res.status(400).json({ error: 'A valid gender and birthday are required.' });
  if (req.body.phone !== undefined && (typeof req.body.phone !== 'string' || req.body.phone.trim().length > 30)) return res.status(400).json({ error: 'Phone must be at most 30 characters.' });
  const fullName = String(req.body?.fullName || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const phone = String(req.body?.phone || '').trim() || null;
  const diplomaKey = String(req.body?.diplomaKey || '').trim() || null;
  const requestedUsername = String(req.body?.username || '').trim().toLowerCase();
  if (requestedUsername && !/^[a-zA-Z0-9._-]{3,60}$/.test(requestedUsername)) return res.status(400).json({ error: 'Username may contain letters, numbers, dots, underscores and hyphens.' });
  const username = requestedUsername || `teacher${crypto.randomInt(10000, 99999)}`;
  const passwordHash = await bcrypt.hash(req.body.password, 12);
  const connection = await pool.getConnection();
  try { await connection.beginTransaction(); const [userResult] = await connection.query('INSERT INTO users (full_name, username, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?, \'teacher\')', [fullName, username, email, phone, passwordHash]); const [[createdUser]] = await connection.query('SELECT employee_number AS employeeNumber FROM users WHERE id = ?', [userResult.insertId]); const employeeNumber = createdUser?.employeeNumber; const qrToken = crypto.randomUUID(); await connection.query('INSERT INTO teacher_profiles (user_id, employee_number, qr_token, gender, birthday, diploma_key, subject_or_module) VALUES (?, ?, ?, ?, ?, ?, NULL)', [userResult.insertId, employeeNumber, qrToken, req.body.gender, req.body.birthday, diplomaKey]); await connection.commit(); res.status(201).json({ id: userResult.insertId, username, qrToken, employeeNumber, message: 'Teacher registered.' }); } catch (error) { await connection.rollback(); if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Username, email or employee number already exists.' }); throw error; } finally { connection.release(); }
});

app.get('/api/student/profile', requireAuth, authorize('student'), async (req, res) => {
  const [rows] = await pool.query('SELECT s.id, s.full_name AS fullName, s.photo_key AS photoKey, s.qr_token AS qrToken, s.class_name AS className, s.gender, s.birthday, s.academic_year AS academicYear, s.admission_number AS admissionNumber, s.conduct_score AS conductScore, u.username, u.email, u.phone FROM students s JOIN users u ON u.id = s.user_id WHERE s.user_id = ? LIMIT 1', [req.user.sub]);
  if (!rows[0]) return res.status(404).json({ error: 'Student profile not found.' });
  res.json({ profile: rows[0], editable: ['photoKey'] });
});

app.patch('/api/student/profile/photo', requireAuth, authorize('student'), async (req, res) => {
  if (typeof req.body?.photoKey !== 'string' || !req.body.photoKey.trim() || req.body.photoKey.length > 255) return res.status(400).json({ error: 'A valid photo key is required.' });
  const [result] = await pool.query('UPDATE students SET photo_key = ? WHERE user_id = ?', [req.body.photoKey.trim(), req.user.sub]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Student profile not found.' });
  await pool.query('UPDATE users SET photo_key = ? WHERE id = ?', [req.body.photoKey.trim(), req.user.sub]);
  res.json({ message: 'Profile photo updated.' });
});

app.post('/api/student/profile/photo-upload', requireAuth, authorize('student'), upload.single('photo'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose or capture a photo.' });
  const photoKey = `${process.env.PUBLIC_API_URL || `http://localhost:${port}`}/uploads/${req.file.filename}`;
  const [result] = await pool.query('UPDATE students SET photo_key = ? WHERE user_id = ?', [photoKey, req.user.sub]);
  if (!result.affectedRows) { fs.rmSync(req.file.path, { force: true }); return res.status(404).json({ error: 'Student profile not found.' }); }
  await pool.query('UPDATE users SET photo_key = ? WHERE id = ?', [photoKey, req.user.sub]);
  res.json({ photoKey, message: 'Profile photo uploaded.' });
});

app.patch('/api/dos/students/:id/profile', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const studentId = Number(req.params.id); if (!Number.isInteger(studentId)) return res.status(400).json({ error: 'Valid student id is required.' });
  const [[student]] = await pool.query('SELECT id, user_id AS userId, school_id AS schoolId FROM students WHERE id = ? LIMIT 1', [studentId]);
  if (!student) return res.status(404).json({ error: 'Student not found.' });
  if (!isPlatformAdminRole(req.user.role) && Number(student.schoolId) !== getEffectiveSchoolId(req.user)) return res.status(403).json({ error: 'This student is outside your school.' });
  if (req.body.fullName !== undefined && (typeof req.body.fullName !== 'string' || !req.body.fullName.trim() || req.body.fullName.trim().length > 120)) return res.status(400).json({ error: 'Full name is required and must be at most 120 characters.' });
  let accountEmail;
  if (req.body.email !== undefined) {
    accountEmail = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(accountEmail)) return res.status(400).json({ error: 'Enter a valid student account email.' });
    const [duplicate] = await pool.query('SELECT id FROM users WHERE email = ? AND id <> ? LIMIT 1', [accountEmail, student.userId]);
    if (duplicate.length) return res.status(409).json({ error: 'This email is already registered to another account.' });
  }
  if (req.body.phone !== undefined && (typeof req.body.phone !== 'string' || req.body.phone.trim().length > 30)) return res.status(400).json({ error: 'Phone number must be at most 30 characters.' });
  const fields = { fullName: 'full_name', admissionNumber: 'admission_number', gender: 'gender', birthday: 'birthday', dateOfBirth: 'date_of_birth', academicYear: 'academic_year', className: 'class_name', parentPhone: 'parent_phone', photoKey: 'photo_key' };
  const updates = []; const values = [];
  Object.entries(fields).forEach(([key, column]) => {
    if (req.body[key] === undefined || (key === 'birthday' && !req.body[key])) return;
    updates.push(`${column} = ?`);
    values.push(req.body[key] === '' && key === 'dateOfBirth' ? null : req.body[key]);
  });
  if (!updates.length) return res.status(400).json({ error: 'At least one profile field is required.' });
  if (req.body.gender && !['male', 'female', 'other'].includes(req.body.gender)) return res.status(400).json({ error: 'Invalid gender.' });
  values.push(studentId);
  const [result] = await pool.query(`UPDATE students SET ${updates.join(', ')} WHERE id = ?`, values);
  if (!result.affectedRows) return res.status(404).json({ error: 'Student not found.' });
  const accountUpdates = [];
  const accountValues = [];
  if (req.body.fullName !== undefined) {
    accountUpdates.push('full_name = ?');
    accountValues.push(req.body.fullName.trim());
  }
  if (accountEmail !== undefined) {
    accountUpdates.push('email = ?');
    accountValues.push(accountEmail);
  }
  if (req.body.phone !== undefined) {
    accountUpdates.push('phone = ?');
    accountValues.push(req.body.phone.trim() || null);
  }
  if (accountUpdates.length && student.userId) {
    accountValues.push(student.userId);
    await pool.query(`UPDATE users SET ${accountUpdates.join(', ')} WHERE id = ?`, accountValues);
  }
  if (req.body.photoKey !== undefined) await pool.query('UPDATE users SET photo_key = ? WHERE id = ?', [req.body.photoKey || null, student.userId]);
  const applicationFields = {
    fullName: 'applicant_name', className: 'desired_class', academicYear: 'academic_year', gender: 'gender',
    parentPhone: 'parent_phone', parentEmail: 'parent_email',
    guardianType: 'guardian_type', motherName: 'mother_name', motherPhone: 'mother_phone', motherEmail: 'mother_email',
    fatherName: 'father_name', fatherPhone: 'father_phone', fatherEmail: 'father_email',
    guardianName: 'guardian_name', guardianPhone: 'guardian_phone', guardianEmail: 'guardian_email',
    primaryParentRole: 'primary_parent_role', province: 'province', district: 'district', sector: 'sector',
    cell: 'cell', village: 'village', previousSchool: 'previous_school',
  };
  const applicationUpdates = [];
  const applicationValues = [];
  Object.entries(applicationFields).forEach(([key, column]) => {
    if (req.body[key] !== undefined) {
      applicationUpdates.push(`${column} = ?`);
      applicationValues.push(['parentPhone', 'parentEmail'].includes(key) ? (req.body[key] || '') : (req.body[key] || null));
    }
  });
  if (req.body.birthday !== undefined && req.body.birthday) {
    applicationUpdates.push('birthday = ?');
    applicationValues.push(req.body.birthday);
  }
  if (applicationUpdates.length) {
    const [[application]] = await pool.query('SELECT id FROM applications WHERE approved_student_id = ? ORDER BY id DESC LIMIT 1', [studentId]);
    if (application) {
      applicationValues.push(application.id);
      await pool.query(`UPDATE applications SET ${applicationUpdates.join(', ')} WHERE id = ?`, applicationValues);
    }
  }
  res.json({ message: 'Student profile updated.' });
});

app.post('/api/dos/students/:id/photo-upload', requireAuth, authorize('school_admin', 'dos'), upload.single('photo'), async (req, res) => {
  const studentId = Number(req.params.id);
  if (!Number.isInteger(studentId)) {
    if (req.file) fs.rmSync(req.file.path, { force: true });
    return res.status(400).json({ error: 'Valid student id is required.' });
  }
  if (!req.file || !req.file.mimetype.startsWith('image/')) {
    if (req.file) fs.rmSync(req.file.path, { force: true });
    return res.status(400).json({ error: 'Choose a valid image.' });
  }
  const [[student]] = await pool.query('SELECT id, user_id AS userId, school_id AS schoolId FROM students WHERE id = ? LIMIT 1', [studentId]);
  if (!student) {
    fs.rmSync(req.file.path, { force: true });
    return res.status(404).json({ error: 'Student not found.' });
  }
  if (!isPlatformAdminRole(req.user.role) && Number(student.schoolId) !== getEffectiveSchoolId(req.user)) {
    fs.rmSync(req.file.path, { force: true });
    return res.status(403).json({ error: 'This student is outside your school.' });
  }
  const photoKey = `${process.env.PUBLIC_API_URL || `http://localhost:${port}`}/uploads/${req.file.filename}`;
  try {
    await pool.query('UPDATE students SET photo_key = ? WHERE id = ?', [photoKey, studentId]);
    await pool.query('UPDATE users SET photo_key = ? WHERE id = ?', [photoKey, student.userId]);
    res.json({ photoKey, message: 'Student photo uploaded.' });
  } catch (error) {
    fs.rmSync(req.file.path, { force: true });
    throw error;
  }
});

app.get('/api/students/qr/:token', requireAuth, async (req, res) => {
  const [rows] = await pool.query('SELECT id, admission_number AS admissionNumber, full_name AS fullName, class_name AS className, status FROM students WHERE qr_token = ? LIMIT 1', [req.params.token]);
  if (!rows[0]) return res.status(404).json({ error: 'Student QR code is not valid.' });
  if (req.user.role === 'teacher' && !(await teacherCanAccessStudent(req.user.sub, rows[0].id))) return res.status(403).json({ error: 'This student is outside your assignment.' });
  if (req.user.role === 'parent') { const [linked] = await pool.query('SELECT 1 FROM parent_students WHERE parent_id = ? AND student_id = ?', [req.user.sub, rows[0].id]); if (!linked.length) return res.status(403).json({ error: 'This student is not linked to your account.' }); }
  res.json({ student: rows[0] });
});

app.post('/api/attendance', requireAuth, authorize('school_admin', 'dos', 'teacher', 'director_of_discipline'), async (req, res) => {
  const studentId = Number(req.body?.studentId);
  const statuses = ['present', 'absent', 'late', 'excused'];
  if (!Number.isInteger(studentId) || !statuses.includes(req.body?.status)) return res.status(400).json({ error: 'A valid studentId and attendance status are required.' });
  if (req.body.status === 'excused' && !String(req.body.comment || '').trim()) return res.status(400).json({ error: 'A comment is required for excused attendance.' });
  if (req.user.role === 'teacher' && !(await teacherCanAccessStudent(req.user.sub, studentId))) return res.status(403).json({ error: 'This student is outside your assignment.' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const attendanceDate = req.body.date || new Date().toISOString().slice(0, 10);
    const [[student]] = await connection.query('SELECT id, school_id AS schoolId, full_name AS fullName, user_id AS userId, attendance_score AS attendanceScore FROM students WHERE id = ? FOR UPDATE', [studentId]);
    if (!student) { await connection.rollback(); return res.status(404).json({ error: 'Student not found.' }); }
    if (req.user.role === 'director_of_discipline' && Number(student.schoolId) !== getEffectiveSchoolId(req.user)) {
      await connection.rollback();
      return res.status(403).json({ error: 'This student is outside your school.' });
    }
    const [[previous]] = await connection.query('SELECT id, status, score_deduction AS scoreDeduction FROM attendance WHERE student_id = ? AND attendance_date = ? FOR UPDATE', [studentId, attendanceDate]);
    if (previous) await connection.query('DELETE FROM behavior_records WHERE attendance_id = ?', [previous.id]);
    const deduction = req.body.status === 'absent' ? 3 : req.body.status === 'late' ? 2 : 0;
    let attendanceId;
    if (previous) {
      await connection.query('UPDATE attendance SET status = ?, comment = ?, marked_by = ?, score_deduction = ? WHERE id = ?', [req.body.status, req.body.comment?.trim() || null, req.user.sub, deduction, previous.id]);
      attendanceId = previous.id;
    } else {
      const [result] = await connection.query('INSERT INTO attendance (student_id, attendance_date, status, comment, marked_by, score_deduction) VALUES (?, ?, ?, ?, ?, ?)', [studentId, attendanceDate, req.body.status, req.body.comment?.trim() || null, req.user.sub, deduction]);
      attendanceId = result.insertId;
    }
    await connection.query(`WITH scored AS (
      SELECT id,
        CASE WHEN status = 'late' THEN 2 WHEN status = 'absent' THEN 3 ELSE 0 END AS deduction,
        GREATEST(0, 100 - SUM(CASE WHEN status = 'late' THEN 2 WHEN status = 'absent' THEN 3 ELSE 0 END)
          OVER (ORDER BY attendance_date, id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)) AS score_after
      FROM attendance WHERE student_id = ?
    )
    UPDATE attendance a SET score_deduction = scored.deduction, score_after = scored.score_after
    FROM scored WHERE a.id = scored.id`, [studentId]);
    await connection.query(`UPDATE students SET attendance_score = COALESCE(
      (SELECT score_after FROM attendance WHERE student_id = ? ORDER BY attendance_date DESC, id DESC LIMIT 1), 100
    ) WHERE id = ?`, [studentId, studentId]);
    const [[score]] = await connection.query('SELECT attendance_score AS scoreRemaining FROM students WHERE id = ?', [studentId]);
    const parentMessage = req.body.status === 'absent' ? `${student.fullName} was absent on ${attendanceDate}. 3 attendance marks were deducted.` : req.body.status === 'late' ? `${student.fullName} was late on ${attendanceDate}. 2 attendance marks were deducted.` : null;
    if (parentMessage) await connection.query("INSERT INTO notifications (recipient_id, channel, title, message, sent_at) SELECT parent_id, 'in_app', ?, ?, NOW() FROM parent_students WHERE student_id = ?", [req.body.status === 'absent' ? 'Student absent' : 'Student late', parentMessage, studentId]);
    await connection.commit();
    if (parentMessage) {
      const title = req.body.status === 'absent' ? 'Student absent' : 'Student late';
      const [parents] = await pool.query('SELECT parent_id AS id FROM parent_students WHERE student_id = ?', [studentId]);
      await Promise.allSettled(parents.map((parent) => sendNotificationToUser({ recipientId: parent.id, title, message: parentMessage, context: 'FKAMS attendance notification' })));
    }
    res.status(201).json({ message: 'Attendance saved.', deduction, attendanceScore: Number(score.scoreRemaining), scoreRemaining: Number(score.scoreRemaining) });
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
});

app.get('/api/attendance', requireAuth, async (req, res) => {
  if (req.user.role === 'doctor') return res.status(403).json({ error: 'Doctors and health workers cannot view student attendance.' });
  const studentId = Number(req.query.studentId);
  if (!Number.isInteger(studentId)) return res.status(400).json({ error: 'studentId is required.' });
  if (req.user.role === 'teacher' && !(await teacherCanAccessStudent(req.user.sub, studentId))) return res.status(403).json({ error: 'This student is outside your assignment.' });
  if (req.user.role === 'student' && (await getStudentForUser(req.user)) !== studentId) return res.status(403).json({ error: 'You can only view your own attendance.' });
  if (req.user.role === 'parent') { const [linked] = await pool.query('SELECT 1 FROM parent_students WHERE parent_id = ? AND student_id = ?', [req.user.sub, studentId]); if (!linked.length) return res.status(403).json({ error: 'This student is not linked to your account.' }); }
  const [[student]] = await pool.query('SELECT school_id AS schoolId, attendance_score AS attendanceScore FROM students WHERE id = ?', [studentId]);
  if (req.user.role === 'director_of_discipline' && (!student || Number(student.schoolId) !== getEffectiveSchoolId(req.user))) {
    return res.status(403).json({ error: 'This student is outside your school.' });
  }
  const [rows] = await pool.query('SELECT attendance_date AS date, status, comment, score_deduction AS scoreDeduction, score_after AS scoreAfter FROM attendance WHERE student_id = ? ORDER BY attendance_date DESC LIMIT 100', [studentId]);
  res.json({ attendance: rows, attendanceScore: Number(student?.attendanceScore ?? 100) });
});

app.get('/api/attendance/monthly', requireAuth, async (req, res) => {
  if (req.user.role === 'doctor') return res.status(403).json({ error: 'Doctors and health workers cannot view student attendance.' });
  const month = String(req.query.month || new Date().toISOString().slice(0, 7));
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ error: 'Month must use YYYY-MM format.' });

  let query = `SELECT DISTINCT s.id, s.full_name AS fullName, s.admission_number AS admissionNumber,
    s.class_name AS className, s.attendance_score AS attendanceScore FROM students s`;
  const params = [];
  if (req.user.role === 'teacher') {
    query += ' JOIN student_classes sc ON sc.student_id = s.id JOIN teacher_assignments ta ON ta.class_id = sc.class_id WHERE ta.teacher_id = ? AND s.status = \'active\'';
    params.push(req.user.sub);
  } else if (req.user.role === 'parent') {
    query += ' JOIN parent_students ps ON ps.student_id = s.id WHERE ps.parent_id = ?';
    params.push(req.user.sub);
  } else if (req.user.role === 'student') {
    query += ' WHERE s.user_id = ?';
    params.push(req.user.sub);
  } else if (req.user.role === 'director_of_discipline') {
    const schoolId = getEffectiveSchoolId(req.user);
    if (!schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
    query += " WHERE s.status = 'active' AND s.school_id = ?";
    params.push(schoolId);
  } else if (['school_admin', 'school_director', 'dos', 'doc'].includes(req.user.role)) {
    query += " WHERE s.status = 'active'";
  } else {
    return res.status(403).json({ error: 'You do not have permission to view attendance scores.' });
  }
  query += ' ORDER BY s.class_name, s.full_name';
  const [students] = await pool.query(query, params);
  const studentIds = students.map((student) => student.id);
  let records = [];
  if (studentIds.length) {
    [records] = await pool.query(`SELECT student_id AS studentId, attendance_date AS date, status,
      score_deduction AS scoreDeduction, score_after AS scoreAfter
      FROM attendance WHERE student_id IN (?) AND attendance_date >= ?::date
        AND attendance_date < (?::date + INTERVAL '1 month') ORDER BY attendance_date, student_id`, [studentIds, `${month}-01`, `${month}-01`]);
  }
  res.json({ month, students: students.map((student) => ({ ...student, attendanceScore: Number(student.attendanceScore ?? 100) })), records });
});

app.get('/api/classes', requireAuth, async (req, res) => {
  const currentOnly = req.query.current === 'true';
  const [currentYears] = currentOnly ? await pool.query("SELECT name FROM academic_years WHERE status = 'active' AND is_current = TRUE ORDER BY start_date DESC LIMIT 1") : [[]];
  const params = [];
  let whereClause = '';
  if (currentYears[0]) {
    whereClause = 'WHERE academic_year = ? AND is_active = TRUE';
    params.push(currentYears[0].name);
  }
  if (!isPlatformAdminRole(req.user.role)) {
    const schoolId = getEffectiveSchoolId(req.user);
    if (!schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
    whereClause = whereClause ? `${whereClause} AND school_id = ?` : 'WHERE school_id = ?';
    params.push(schoolId);
  }
  const [rows] = await pool.query(`SELECT id, name, academic_year AS academicYear, school_id AS schoolId, is_active AS isActive FROM classes ${whereClause} ORDER BY name`, params);
  res.json({ classes: rows });
});

app.get('/api/sdms', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const schoolId = getEffectiveSchoolId(req.user);
  if (!schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
  const [[schoolStructure]] = await pool.query(`SELECT school_type AS schoolType, configuration
    FROM sdms WHERE school_id = ? AND entry_type = 'school' LIMIT 1`, [schoolId]);
  const [classes] = await pool.query(`SELECT c.id, c.name, c.academic_year AS academicYear,
    c.is_active AS isActive, d.category_code AS categoryCode, d.category_name AS categoryName,
    d.program_code AS programCode, d.program_name AS programName, d.level_code AS levelCode,
    d.base_class AS baseClass, d.suffix, d.room_group AS roomGroup, d.status
    FROM classes c LEFT JOIN sdms d ON d.class_id = c.id AND d.entry_type = 'class'
    WHERE c.school_id = ? ORDER BY d.category_code, d.program_name, c.name`, [schoolId]);
  const [[counts]] = await pool.query(`SELECT
    (SELECT COUNT(DISTINCT COALESCE(d.category_code, 'other')) FROM classes c
      LEFT JOIN sdms d ON d.class_id = c.id AND d.entry_type = 'class'
      WHERE c.school_id = ? AND c.is_active = TRUE) AS categories,
    (SELECT COUNT(DISTINCT COALESCE(d.base_class, c.name)) FROM classes c
      LEFT JOIN sdms d ON d.class_id = c.id AND d.entry_type = 'class'
      WHERE c.school_id = ? AND c.is_active = TRUE) AS classes,
    (SELECT COUNT(*) FROM subjects WHERE school_id = ? AND is_active = TRUE) AS subjects,
    (SELECT COUNT(*) FROM teacher_assignments ta JOIN classes c ON c.id = ta.class_id WHERE c.school_id = ?) AS assignments`, [schoolId, schoolId, schoolId, schoolId]);
  res.json({ configuration: schoolStructure?.configuration || null, schoolType: schoolStructure?.schoolType || null, classes, counts });
});

app.post('/api/sdms/classes/:id/suffixes', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const sourceClassId = Number(req.params.id);
  const suffixes = req.body?.suffixes;
  const schoolId = getEffectiveSchoolId(req.user);
  if (!Number.isInteger(sourceClassId) || !Array.isArray(suffixes) || !suffixes.length || suffixes.length > 26
    || suffixes.some((suffix) => typeof suffix !== 'string' || !/^[A-Z]$/.test(suffix))
    || new Set(suffixes).size !== suffixes.length) {
    return res.status(400).json({ error: 'Choose one or more unique A-Z class suffixes.' });
  }
  const [sources] = await pool.query(`SELECT c.id, c.name, c.academic_year AS academicYear, c.school_id AS schoolId,
    d.category_code AS categoryCode, d.category_name AS categoryName, d.program_code AS programCode,
    d.program_name AS programName, d.level_code AS levelCode, COALESCE(d.base_class, c.name) AS baseClass
    FROM classes c JOIN sdms d ON d.class_id = c.id AND d.entry_type = 'class'
    WHERE c.id = ? AND c.school_id = ? AND d.status = 'active' LIMIT 1`, [sourceClassId, schoolId]);
  const source = sources[0];
  if (!source) return res.status(404).json({ error: 'Class not found in this school.' });

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const created = [];
    for (const suffix of suffixes) {
      const name = `${source.baseClass}${suffix}`;
      const [existing] = await connection.query('SELECT id FROM classes WHERE school_id = ? AND name = ? LIMIT 1', [schoolId, name]);
      if (existing.length) {
        await connection.rollback();
        return res.status(409).json({ error: `The class ${name} already exists.` });
      }
      const [classResult] = await connection.query(`INSERT INTO classes (name, academic_year, school_id, is_active)
        VALUES (?, ?, ?, FALSE)`, [name, source.academicYear, schoolId]);
      await connection.query(`INSERT INTO class_subjects (class_id, subject_id)
        SELECT ?, subject_id FROM class_subjects WHERE class_id = ?`, [classResult.insertId, sourceClassId]);
      await connection.query(`INSERT INTO sdms (
        school_id, entry_type, category_code, category_name, program_code, program_name, level_code,
        class_id, class_name, base_class, suffix, room_group, status
      ) VALUES (?, 'class', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`, [
        schoolId, source.categoryCode, source.categoryName, source.programCode, source.programName,
        source.levelCode, classResult.insertId, name, source.baseClass, suffix, source.baseClass,
      ]);
      created.push({ id: classResult.insertId, name, status: 'pending' });
    }
    await connection.commit();
    res.status(201).json({ classes: created, message: 'Class suffixes were sent to Super Admin for approval.' });
  } catch (error) {
    try { await connection.rollback(); } catch (rollbackError) { console.error('Unable to roll back SDMS suffix creation:', rollbackError); }
    throw error;
  } finally {
    connection.release();
  }
});

app.get('/api/sdms/pending-classes', requireAuth, (req, res, next) => req.user.role === 'super_admin' ? next() : res.status(403).json({ error: 'Super Admin access is required.' }), async (_req, res) => {
  const [classes] = await pool.query(`SELECT d.id, d.class_id AS classId, d.class_name AS className,
    d.category_name AS categoryName, d.program_name AS programName, d.suffix,
    s.id AS schoolId, s.school_name AS schoolName, d.created_at AS createdAt
    FROM sdms d JOIN schools s ON s.id = d.school_id
    WHERE d.entry_type = 'class' AND d.status = 'pending'
    ORDER BY d.created_at ASC`);
  res.json({ classes });
});

app.post('/api/sdms/pending-classes/:id/approve', requireAuth, (req, res, next) => req.user.role === 'super_admin' ? next() : res.status(403).json({ error: 'Super Admin access is required.' }), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'A valid pending class id is required.' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query(`SELECT id, class_id AS classId FROM sdms
      WHERE id = ? AND entry_type = 'class' AND status = 'pending' FOR UPDATE`, [id]);
    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({ error: 'Pending class was not found.' });
    }
    await connection.query("UPDATE sdms SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE id = ?", [id]);
    await connection.query('UPDATE classes SET is_active = TRUE WHERE id = ?', [rows[0].classId]);
    await connection.commit();
    res.json({ message: 'Class suffix approved.' });
  } catch (error) {
    try { await connection.rollback(); } catch (rollbackError) { console.error('Unable to roll back class approval:', rollbackError); }
    throw error;
  } finally {
    connection.release();
  }
});

app.get('/api/classes/:id/subjects', requireAuth, async (req, res) => {
  const classId = Number(req.params.id);
  if (!Number.isInteger(classId)) return res.status(400).json({ error: 'A valid class id is required.' });

  if (['school_admin', 'school_director', 'dos'].includes(req.user.role)) {
    const schoolId = getEffectiveSchoolId(req.user);
    if (schoolId !== null) {
      const [schoolClass] = await pool.query('SELECT id FROM classes WHERE id = ? AND school_id = ? LIMIT 1', [classId, schoolId]);
      if (!schoolClass.length) return res.status(404).json({ error: 'Class not found in this school.' });
    }
  }

  if (req.user.role === 'student') {
    const studentId = await getStudentForUser(req.user);
    const [linked] = await pool.query('SELECT 1 FROM student_classes WHERE student_id = ? AND class_id = ? LIMIT 1', [studentId, classId]);
    if (!linked.length) return res.status(403).json({ error: 'This class is not assigned to your profile.' });
  }

  if (req.user.role === 'teacher') {
    const [assigned] = await pool.query('SELECT 1 FROM teacher_assignments WHERE teacher_id = ? AND class_id = ? LIMIT 1', [req.user.sub, classId]);
    if (!assigned.length) return res.status(403).json({ error: 'This class is outside your teaching assignment.' });
  }

  const [rows] = await pool.query(`
    SELECT s.id AS subjectId, s.name AS subjectName, s.code AS subjectCode,
      s.report_max_score AS reportMaxScore,
      u.full_name AS teacherName
    FROM class_subjects cs
    JOIN subjects s ON s.id = cs.subject_id
    LEFT JOIN teacher_assignments ta ON ta.class_id = cs.class_id AND ta.subject_id = s.id
    LEFT JOIN users u ON u.id = ta.teacher_id
    WHERE cs.class_id = ?
    ORDER BY s.name
  `, [classId]);

  res.json({ subjects: rows });
});

app.post('/api/classes', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const error = bodyErrors(req.body, [['name', 'Class name', 80]]);
  if (error) return res.status(400).json({ error });
  const [[currentYear]] = await pool.query("SELECT name FROM academic_years WHERE status = 'active' AND is_current = TRUE ORDER BY start_date DESC LIMIT 1");
  if (!currentYear) return res.status(409).json({ error: 'No active academic year is configured.' });
  const effectiveSchoolId = getEffectiveSchoolId(req.user);
  const schoolId = isPlatformAdminRole(req.user.role) && req.body.schoolId !== undefined ? Number(req.body.schoolId) : effectiveSchoolId;
  if (!Number.isInteger(schoolId) || (!isPlatformAdminRole(req.user.role) && req.body.schoolId !== undefined && Number(req.body.schoolId) !== effectiveSchoolId)) return res.status(403).json({ error: 'This class must belong to your school.' });
  const [result] = await pool.query('INSERT INTO classes (name, academic_year, school_id) VALUES (?, ?, ?)', [req.body.name.trim(), currentYear.name, schoolId]);
  if (schoolId !== null) {
    await pool.query(`INSERT INTO sdms (
      school_id, entry_type, category_code, category_name, level_code, class_id, class_name, base_class, status
    ) VALUES (?, 'class', 'other', 'Other classes', ?, ?, ?, ?, 'active')`, [
      schoolId, req.body.name.trim(), result.insertId, req.body.name.trim(), req.body.name.trim(),
    ]);
  }
  res.status(201).json({ id: result.insertId, message: 'Class created.' });
});

app.put('/api/classes/:id', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const classId = Number(req.params.id); const error = bodyErrors(req.body, [['name', 'Class name', 80]]);
  if (error || !Number.isInteger(classId)) return res.status(400).json({ error: error || 'A valid class id is required.' });
  const [[currentYear]] = await pool.query("SELECT name FROM academic_years WHERE status = 'active' AND is_current = TRUE ORDER BY start_date DESC LIMIT 1");
  if (!currentYear) return res.status(409).json({ error: 'No active academic year is configured.' });
  const scope = isPlatformAdminRole(req.user.role) ? '' : ' AND school_id = ?';
  const params = [req.body.name.trim(), currentYear.name, classId];
  if (scope) params.push(getEffectiveSchoolId(req.user));
  const [result] = await pool.query(`UPDATE classes SET name = ?, academic_year = ? WHERE id = ?${scope}`, params);
  if (!result.affectedRows) return res.status(404).json({ error: 'Class not found.' });
  const metadataParams = [req.body.name.trim(), req.body.name.trim(), req.body.name.trim(), classId];
  if (scope) metadataParams.push(getEffectiveSchoolId(req.user));
  await pool.query(`UPDATE sdms SET class_name = ?, base_class = ?, level_code = ?, updated_at = CURRENT_TIMESTAMP
    WHERE class_id = ? AND category_code = 'other' AND suffix IS NULL${scope}`, metadataParams);
  res.json({ message: 'Class updated.' });
});

app.delete('/api/classes/:id', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const classId = Number(req.params.id);
  if (!Number.isInteger(classId)) return res.status(400).json({ error: 'A valid class id is required.' });
  const scope = isPlatformAdminRole(req.user.role) ? '' : ' AND school_id = ?';
  const params = [classId];
  if (scope) params.push(getEffectiveSchoolId(req.user));
  const [result] = await pool.query(`DELETE FROM classes WHERE id = ?${scope}`, params);
  if (!result.affectedRows) return res.status(404).json({ error: 'Class not found.' });
  res.json({ message: 'Class deleted.' });
});

app.get('/api/subjects', requireAuth, async (req, res) => {
  try {
    const params = [];
    let whereClause = '';
    if (!isPlatformAdminRole(req.user.role)) {
      const schoolId = getEffectiveSchoolId(req.user);
      if (!schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
      whereClause = 'WHERE school_id = ?';
      params.push(schoolId);
    }
    const [rows] = await pool.query(`SELECT id, name, code, report_max_score AS reportMaxScore, school_id AS schoolId, is_active AS isActive FROM subjects ${whereClause} ORDER BY name`, params);
    res.json({ subjects: rows });
  } catch (error) {
    if (error.code === 'ER_BAD_FIELD_ERROR') {
      const [rows] = await pool.query('SELECT id, name, code FROM subjects ORDER BY name');
      return res.json({ subjects: rows.map((row) => ({ ...row, isActive: true })) });
    }
    console.error('GET /api/subjects failed:', error);
    res.status(503).json({ error: 'Subjects are temporarily unavailable.' });
  }
});

async function userCanAccessSubject(user, subjectId) {
  if (!Number.isInteger(Number(subjectId))) return false;
  if (['school_admin', 'school_director', 'dos'].includes(user.role)) return true;
  if (user.role === 'teacher') {
    const [rows] = await pool.query('SELECT 1 FROM teacher_assignments WHERE teacher_id = ? AND subject_id = ? LIMIT 1', [user.sub, Number(subjectId)]);
    return rows.length > 0;
  }
  if (user.role === 'student') {
    const studentId = await getStudentForUser(user);
    const [rows] = await pool.query('SELECT 1 FROM student_classes sc JOIN class_subjects cs ON cs.class_id = sc.class_id WHERE sc.student_id = ? AND cs.subject_id = ? LIMIT 1', [studentId, Number(subjectId)]);
    return rows.length > 0;
  }
  return false;
}

async function userCanAccessModule(user, subjectId, moduleId) {
  if (!Number.isInteger(Number(subjectId)) || !Number.isInteger(Number(moduleId))) return false;
  if (['school_admin', 'school_director', 'dos'].includes(user.role)) return true;
  if (user.role === 'teacher') {
    const [rows] = await pool.query('SELECT 1 FROM subject_modules WHERE id = ? AND subject_id = ? AND teacher_id = ? LIMIT 1', [Number(moduleId), Number(subjectId), user.sub]);
    return rows.length > 0 || (await userCanAccessSubject(user, subjectId));
  }
  if (user.role === 'student') {
    return await userCanAccessSubject(user, subjectId);
  }
  return false;
}

function inferNoteType(file, fallback = 'note') {
  if (!file) return fallback;
  const type = String(file.mimetype || '').toLowerCase();
  if (type.includes('video')) return 'video';
  if (type.includes('pdf') || type.includes('word') || type.includes('text') || type.includes('sheet') || type.includes('presentation')) return 'document';
  return 'note';
}

const sanitizeLessonHtml = (value) => sanitizeHtml(String(value || ''), {
  allowedTags: [
    'a', 'b', 'blockquote', 'br', 'caption', 'div', 'em', 'font', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header',
    'hr', 'i', 'img', 'li', 'ol', 'p', 'span', 'strong', 'sub', 'sup', 'table',
    'tbody', 'td', 'th', 'thead', 'tr', 'u', 'ul',
  ],
  allowedAttributes: {
    a: ['href', 'target', 'rel'],
    font: ['size'],
    img: ['src', 'alt', 'width', 'height', 'style'],
    '*': ['style'],
  },
  allowedStyles: {
    '*': {
      'background-color': [/^#[0-9a-f]{3,8}$/i, /^rgb\([0-9,\s]+\)$/i],
      color: [/^#[0-9a-f]{3,8}$/i, /^rgb\([0-9,\s]+\)$/i],
      'font-size': [/^\d{1,2}(?:px|pt|em|rem|%)$/],
      'text-align': [/^(?:left|center|right|justify)$/],
      'border': [/^1px solid #[0-9a-f]{3,8}$/i],
      'border-bottom': [/^1px solid #[0-9a-f]{3,8}$/i],
      'border-top': [/^1px solid #[0-9a-f]{3,8}$/i],
      'border-collapse': [/^(?:collapse|separate)$/],
      'padding': [/^\d{1,3}px$/],
      'padding-top': [/^\d{1,3}px$/],
      'padding-bottom': [/^\d{1,3}px$/],
      'vertical-align': [/^(?:top|middle|bottom)$/],
      width: [/^\d{1,4}(?:px|%)$/],
    },
  },
  allowedSchemesByTag: { img: ['data', 'http', 'https'] },
  transformTags: {
    a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer', target: '_blank' }),
  },
});

function normalizeTeacherLessonPages(value) {
  if (!Array.isArray(value) || !value.length || value.length > 40) return null;
  const pages = [];
  let totalHtmlBytes = 0;
  for (const [index, page] of value.entries()) {
    const subtitle = String(page?.subtitle || '').trim();
    const heading = String(page?.heading || '').trim();
    const contentType = page?.contentType === 'video' ? 'video' : page?.contentType === 'text' ? 'text' : null;
    const contentHtml = sanitizeLessonHtml(page?.contentHtml || '');
    const videoUrl = String(page?.videoUrl || '').trim();
    const videoDescription = String(page?.videoDescription || '').trim();
    totalHtmlBytes += Buffer.byteLength(contentHtml, 'utf8');
    if (!subtitle || subtitle.length > 180 || heading.length > 240 || !contentType
      || contentHtml.length > 300_000 || totalHtmlBytes > 650_000 || videoDescription.length > 4000) return null;
    if (contentType === 'text' && !contentHtml.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim()) return null;
    if (contentType === 'video' && (!/^https:\/\//i.test(videoUrl) && !/^\/uploads\/[A-Za-z0-9._-]+$/.test(videoUrl))) return null;
    pages.push({ pageOrder: index + 1, subtitle, heading, contentType, contentHtml, videoUrl: contentType === 'video' ? videoUrl : null, videoDescription: contentType === 'video' ? videoDescription : null });
  }
  return pages;
}

async function getTeacherPlanSubtopic(subtopicId, teacherId) {
  const [rows] = await pool.query(`
    SELECT st.id, p.id AS planId, p.teacher_id AS teacherId, p.school_id AS schoolId,
      p.subject_id AS subjectId, p.class_id AS classId
    FROM teacher_plan_subtopics st
    JOIN teacher_plan_units un ON un.id = st.unit_id
    JOIN teacher_plans p ON p.id = un.plan_id
    WHERE st.id = ? AND p.teacher_id = ?
  `, [subtopicId, teacherId]);
  return rows[0] || null;
}

app.get('/api/subjects/:id/teacher-plan-content', requireAuth, async (req, res) => {
  const subjectId = Number(req.params.id);
  if (!Number.isInteger(subjectId)) return res.status(400).json({ error: 'A valid subject id is required.' });
  if (!(await userCanAccessSubject(req.user, subjectId))) return res.status(403).json({ error: 'You cannot view Teacher Plan content for this subject.' });
  const conditions = ['p.subject_id = ?', 'p.academic_year = c.academic_year'];
  const params = [subjectId];
  if (req.user.role === 'teacher') {
    conditions.push('p.teacher_id = ?');
    params.push(req.user.sub);
  } else if (req.user.role === 'student') {
    conditions.push(`EXISTS (
      SELECT 1 FROM student_classes sc
      JOIN students enrolled_student ON enrolled_student.id = sc.student_id
      WHERE sc.class_id = p.class_id AND enrolled_student.user_id = ?
    )`);
    params.push(req.user.sub);
  } else if (!isPlatformAdminRole(req.user.role)) {
    const schoolId = getEffectiveSchoolId(req.user);
    if (!schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
    conditions.push('p.school_id = ?');
    params.push(schoolId);
  }
  const [rows] = await pool.query(`
    SELECT p.id AS planId, p.academic_year AS academicYear, p.teacher_id AS teacherId,
      teacher.full_name AS teacherName, p.class_id AS classId, c.name AS className,
      un.id AS unitId, un.title AS unitTitle, un.image_url AS unitImageUrl, un.unit_order AS unitOrder,
      st.id AS subtopicId, st.title AS subtopicTitle, st.subtopic_order AS subtopicOrder
    FROM teacher_plans p
    JOIN classes c ON c.id = p.class_id
    JOIN users teacher ON teacher.id = p.teacher_id
    JOIN teacher_plan_units un ON un.plan_id = p.id
    JOIN teacher_plan_subtopics st ON st.unit_id = un.id
    WHERE ${conditions.join(' AND ')}
    ORDER BY teacher.full_name, p.academic_year DESC, c.name, un.unit_order, st.subtopic_order
  `, params);
  if (!rows.length) return res.json({ units: [] });
  const subtopicIds = [...new Set(rows.map((row) => Number(row.subtopicId)))];
  const lessonConditions = ['subtopic_id IN (?)'];
  const lessonParams = [subtopicIds];
  if (req.user.role === 'student') lessonConditions.push('published_at IS NOT NULL');
  const [lessons] = await pool.query(`
    SELECT id, subtopic_id AS subtopicId, title, created_by AS createdBy,
      published_at AS publishedAt, created_at AS createdAt, updated_at AS updatedAt
    FROM teacher_plan_lessons
    WHERE ${lessonConditions.join(' AND ')}
    ORDER BY created_at, id
  `, lessonParams);
  const lessonIds = lessons.map((lesson) => Number(lesson.id));
  const pages = lessonIds.length ? (await pool.query(`
    SELECT lesson_id AS lessonId, page_order AS pageOrder, subtitle, heading,
      content_type AS contentType, content_html AS contentHtml,
      video_url AS videoUrl, video_description AS videoDescription
    FROM teacher_plan_lesson_pages
    WHERE lesson_id IN (?)
    ORDER BY lesson_id, page_order
  `, [lessonIds]))[0] : [];
  const pagesByLesson = new Map();
  for (const page of pages) {
    const key = Number(page.lessonId);
    if (!pagesByLesson.has(key)) pagesByLesson.set(key, []);
    pagesByLesson.get(key).push(page);
  }
  const lessonsBySubtopic = new Map();
  for (const lesson of lessons) {
    const key = Number(lesson.subtopicId);
    if (!lessonsBySubtopic.has(key)) lessonsBySubtopic.set(key, []);
    lessonsBySubtopic.get(key).push({ ...lesson, pages: pagesByLesson.get(Number(lesson.id)) || [] });
  }
  if (req.user.role === 'student') {
    const studentId = await getStudentForUser(req.user);
    if (!studentId) return res.status(403).json({ error: 'Student profile not found.' });
    if (lessonIds.length) {
      const [progressRows] = await pool.query(`
        SELECT lesson_id AS lessonId, started_at AS startedAt, completed_at AS completedAt
        FROM teacher_plan_lesson_progress
        WHERE student_id = ? AND lesson_id IN (?)
      `, [studentId, lessonIds]);
      const progressByLessonId = new Map(progressRows.map((progress) => [Number(progress.lessonId), progress]));
      for (const subtopicLessons of lessonsBySubtopic.values()) {
        for (const lesson of subtopicLessons) {
          const progress = progressByLessonId.get(Number(lesson.id));
          lesson.progress = {
            startedAt: progress?.startedAt || null,
            completedAt: progress?.completedAt || null,
            started: Boolean(progress?.startedAt),
            completed: Boolean(progress?.completedAt),
          };
        }
      }
    }
  }
  if (req.user.role === 'teacher' && subtopicIds.length) {
    const planIds = [...new Set(rows.map((row) => Number(row.planId)))];
    const [classCounts] = await pool.query(`
      SELECT p.class_id AS classId, COUNT(DISTINCT sc.student_id) AS enrolledStudents
      FROM teacher_plans p
      LEFT JOIN student_classes sc ON sc.class_id = p.class_id
      WHERE p.id IN (?)
      GROUP BY p.class_id
    `, [planIds]);
    const enrolledByClassId = new Map(classCounts.map((item) => [Number(item.classId), Number(item.enrolledStudents)]));
    const [progressRows] = await pool.query(`
      SELECT l.id AS lessonId, l.subtopic_id AS subtopicId,
        COUNT(DISTINCT CASE WHEN progress.started_at IS NOT NULL THEN sc.student_id END) AS studentsStarted,
        COUNT(DISTINCT CASE WHEN progress.completed_at IS NOT NULL THEN sc.student_id END) AS studentsCompleted
      FROM teacher_plan_lessons l
      JOIN teacher_plan_subtopics st ON st.id = l.subtopic_id
      JOIN teacher_plan_units un ON un.id = st.unit_id
      JOIN teacher_plans p ON p.id = un.plan_id
      LEFT JOIN student_classes sc ON sc.class_id = p.class_id
      LEFT JOIN teacher_plan_lesson_progress progress
        ON progress.lesson_id = l.id AND progress.student_id = sc.student_id
      WHERE l.subtopic_id IN (?) AND l.published_at IS NOT NULL
      GROUP BY l.id, l.subtopic_id
    `, [subtopicIds]);
    const progressByLessonId = new Map(progressRows.map((progress) => [Number(progress.lessonId), {
      studentsStarted: Number(progress.studentsStarted),
      studentsCompleted: Number(progress.studentsCompleted),
    }]));
    const enrolledBySubtopicId = new Map(rows.map((row) => [
      Number(row.subtopicId),
      enrolledByClassId.get(Number(row.classId)) || 0,
    ]));
    const statsBySubtopicId = new Map();
    for (const [subtopicId, subtopicLessons] of lessonsBySubtopic) {
      const publishedLessons = subtopicLessons.filter((lesson) => lesson.publishedAt);
      const stats = { studentsStarted: 0, studentsCompleted: 0, enrolledStudents: enrolledBySubtopicId.get(subtopicId) || 0, publishedLessons: publishedLessons.length };
      for (const lesson of publishedLessons) {
        const lessonStats = progressByLessonId.get(Number(lesson.id)) || { studentsStarted: 0, studentsCompleted: 0 };
        lesson.progress = { ...lessonStats, enrolledStudents: stats.enrolledStudents };
        stats.studentsStarted += lessonStats.studentsStarted;
        stats.studentsCompleted += lessonStats.studentsCompleted;
      }
      const possibleCompletions = stats.enrolledStudents * stats.publishedLessons;
      stats.completionPercentage = possibleCompletions ? Math.round((stats.studentsCompleted / possibleCompletions) * 100) : 0;
      stats.startedPercentage = possibleCompletions ? Math.round((stats.studentsStarted / possibleCompletions) * 100) : 0;
      statsBySubtopicId.set(subtopicId, stats);
    }
    for (const row of rows) {
      const subtopicStats = statsBySubtopicId.get(Number(row.subtopicId));
      if (subtopicStats) row.progress = subtopicStats;
    }
  }
  const unitsById = new Map();
  for (const row of rows) {
    const unitId = Number(row.unitId);
    if (!unitsById.has(unitId)) unitsById.set(unitId, {
      id: unitId, planId: Number(row.planId), title: row.unitTitle, imageUrl: row.unitImageUrl || null, unitOrder: Number(row.unitOrder),
      academicYear: row.academicYear, classId: Number(row.classId), className: row.className,
      teacherId: Number(row.teacherId), teacherName: row.teacherName, subjectId,
      subtopics: [],
    });
    unitsById.get(unitId).subtopics.push({
      id: Number(row.subtopicId), title: row.subtopicTitle, subtopicOrder: Number(row.subtopicOrder),
      progress: row.progress || null,
      lessons: lessonsBySubtopic.get(Number(row.subtopicId)) || [],
    });
  }
  res.json({ units: [...unitsById.values()] });
});

app.post('/api/teacher/plan-lessons/:id/progress', requireAuth, authorize('student'), async (req, res) => {
  const lessonId = Number(req.params.id);
  const status = req.body?.status;
  if (!Number.isInteger(lessonId) || !['started', 'completed'].includes(status)) {
    return res.status(400).json({ error: 'A valid lesson and progress status are required.' });
  }
  const studentId = await getStudentForUser(req.user);
  if (!studentId) return res.status(403).json({ error: 'Student profile not found.' });
  const [lessons] = await pool.query(`
    SELECT l.id, p.school_id AS schoolId
    FROM teacher_plan_lessons l
    JOIN teacher_plan_subtopics st ON st.id = l.subtopic_id
    JOIN teacher_plan_units un ON un.id = st.unit_id
    JOIN teacher_plans p ON p.id = un.plan_id
    WHERE l.id = ? AND l.published_at IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM student_classes sc
        WHERE sc.student_id = ? AND sc.class_id = p.class_id
      )
  `, [lessonId, studentId]);
  if (!lessons.length) return res.status(404).json({ error: 'Published lesson not found for your class.' });
  await pool.query(`
    INSERT INTO teacher_plan_lesson_progress (school_id, lesson_id, student_id, started_at, completed_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP, CASE WHEN ? = 'completed' THEN CURRENT_TIMESTAMP ELSE NULL END)
    ON CONFLICT (lesson_id, student_id) DO UPDATE SET
      started_at = COALESCE(teacher_plan_lesson_progress.started_at, CURRENT_TIMESTAMP),
      completed_at = CASE
        WHEN ? = 'completed' THEN COALESCE(teacher_plan_lesson_progress.completed_at, CURRENT_TIMESTAMP)
        ELSE teacher_plan_lesson_progress.completed_at
      END
  `, [lessons[0].schoolId, lessonId, studentId, status, status]);
  const [[progress]] = await pool.query(`
    SELECT started_at AS startedAt, completed_at AS completedAt
    FROM teacher_plan_lesson_progress WHERE lesson_id = ? AND student_id = ?
  `, [lessonId, studentId]);
  res.json({ progress: { ...progress, started: Boolean(progress?.startedAt), completed: Boolean(progress?.completedAt) } });
});

app.post('/api/teacher/plan-subtopics/:id/lessons', requireAuth, authorize('teacher'), async (req, res) => {
  const subtopicId = Number(req.params.id);
  const title = String(req.body?.title || '').trim();
  const pages = normalizeTeacherLessonPages(req.body?.pages);
  if (!Number.isInteger(subtopicId) || !title || title.length > 180 || !pages) {
    return res.status(400).json({ error: 'A lesson title and 1 to 40 complete lesson pages are required.' });
  }
  const subtopic = await getTeacherPlanSubtopic(subtopicId, req.user.sub);
  if (!subtopic) return res.status(404).json({ error: 'Teacher Plan subtopic not found.' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [created] = await connection.query(
      'INSERT INTO teacher_plan_lessons (school_id, subtopic_id, title, created_by) VALUES (?, ?, ?, ?)',
      [subtopic.schoolId, subtopicId, title, req.user.sub],
    );
    for (const page of pages) {
      await connection.query(
        'INSERT INTO teacher_plan_lesson_pages (school_id, lesson_id, page_order, subtitle, heading, content_type, content_html, video_url, video_description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [subtopic.schoolId, created.insertId, page.pageOrder, page.subtitle, page.heading, page.contentType, page.contentHtml, page.videoUrl, page.videoDescription],
      );
    }
    await connection.commit();
    res.status(201).json({ id: created.insertId, title, pages, publishedAt: null, message: 'Lesson saved as a draft.' });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

app.put('/api/teacher/plan-lessons/:id', requireAuth, authorize('teacher'), async (req, res) => {
  const lessonId = Number(req.params.id);
  const title = String(req.body?.title || '').trim();
  const pages = normalizeTeacherLessonPages(req.body?.pages);
  if (!Number.isInteger(lessonId) || !title || title.length > 180 || !pages) {
    return res.status(400).json({ error: 'A lesson title and 1 to 40 complete lesson pages are required.' });
  }
  const [lessons] = await pool.query(`
    SELECT l.id, l.subtopic_id AS subtopicId, p.school_id AS schoolId
    FROM teacher_plan_lessons l
    JOIN teacher_plan_subtopics st ON st.id = l.subtopic_id
    JOIN teacher_plan_units un ON un.id = st.unit_id
    JOIN teacher_plans p ON p.id = un.plan_id
    WHERE l.id = ? AND p.teacher_id = ?
  `, [lessonId, req.user.sub]);
  if (!lessons.length) return res.status(404).json({ error: 'Lesson not found.' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query('UPDATE teacher_plan_lessons SET title = ?, updated_at = NOW() WHERE id = ?', [title, lessonId]);
    await connection.query('DELETE FROM teacher_plan_lesson_pages WHERE lesson_id = ?', [lessonId]);
    for (const page of pages) {
      await connection.query(
        'INSERT INTO teacher_plan_lesson_pages (school_id, lesson_id, page_order, subtitle, heading, content_type, content_html, video_url, video_description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [lessons[0].schoolId, lessonId, page.pageOrder, page.subtitle, page.heading, page.contentType, page.contentHtml, page.videoUrl, page.videoDescription],
      );
    }
    await connection.commit();
    res.json({ id: lessonId, title, pages, message: 'Lesson updated.' });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

app.patch('/api/teacher/plan-lessons/:id/publish', requireAuth, authorize('teacher'), async (req, res) => {
  const lessonId = Number(req.params.id);
  if (!Number.isInteger(lessonId)) return res.status(400).json({ error: 'A valid lesson id is required.' });
  const [rows] = await pool.query(`
    SELECT l.id FROM teacher_plan_lessons l
    JOIN teacher_plan_subtopics st ON st.id = l.subtopic_id
    JOIN teacher_plan_units un ON un.id = st.unit_id
    JOIN teacher_plans p ON p.id = un.plan_id
    WHERE l.id = ? AND p.teacher_id = ?
  `, [lessonId, req.user.sub]);
  if (!rows.length) return res.status(404).json({ error: 'Lesson not found.' });
  const [[pageCount]] = await pool.query('SELECT COUNT(*) AS total FROM teacher_plan_lesson_pages WHERE lesson_id = ?', [lessonId]);
  if (Number(pageCount.total) < 1) return res.status(409).json({ error: 'Add at least one complete subtitle before publishing.' });
  await pool.query('UPDATE teacher_plan_lessons SET published_at = NOW(), updated_at = NOW() WHERE id = ?', [lessonId]);
  res.json({ message: 'Lesson published to the student blended-learning page.' });
});

app.post('/api/teacher/plan-lessons/video', requireAuth, authorize('teacher'), (req, res, next) => {
  blendedVideoUpload.single('video')(req, res, (error) => {
    if (error) return res.status(error.statusCode || 400).json({ error: error.message || 'Unable to upload video.' });
    next();
  });
}, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose an MP4, WebM, or MOV video.' });
  const subtopicId = Number(req.body?.subtopicId);
  const subtopic = await getTeacherPlanSubtopic(subtopicId, req.user.sub);
  if (!subtopic) {
    fs.rmSync(req.file.path, { force: true });
    return res.status(404).json({ error: 'Teacher Plan subtopic not found.' });
  }
  res.status(201).json({ videoUrl: `/uploads/${req.file.filename}` });
});

app.get('/api/subjects/:id/modules', requireAuth, async (req, res) => {
  const subjectId = Number(req.params.id);
  if (!Number.isInteger(subjectId)) return res.status(400).json({ error: 'A valid subject id is required.' });
  if (!(await userCanAccessSubject(req.user, subjectId))) return res.status(403).json({ error: 'You cannot view units for this subject.' });

  const [moduleRows] = await pool.query(
    `SELECT id, subject_id AS subjectId, teacher_id AS teacherId, title, description, image_url AS imageUrl
     FROM subject_modules
     WHERE subject_id = ?
     ORDER BY created_at DESC`,
    [subjectId]
  );

  const modules = moduleRows.map((module) => ({
    ...module,
    image: module.imageUrl || 'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=1200&q=80',
    notes: [],
  }));

  if (!modules.length) {
    return res.json({ modules: [] });
  }

  const moduleIds = modules.map((module) => module.id);
  const [noteRows] = await pool.query(
    `SELECT id, module_id AS moduleId, subject_id AS subjectId, teacher_id AS teacherId, name, header, file_url AS fileUrl, mime_type AS mimeType, file_size AS fileSize, note_type AS noteType
     FROM subject_module_notes
     WHERE subject_id = ? AND module_id IN(?)
     ORDER BY created_at DESC`,
    [subjectId, moduleIds]
  );

  const notesByModule = noteRows.reduce((accumulator, note) => {
    const key = Number(note.moduleId);
    if (!accumulator[key]) accumulator[key] = [];
    accumulator[key].push({
      ...note,
      header: sanitizeLessonHtml(note.header),
      noteType: note.noteType || 'note',
    });
    return accumulator;
  }, {});

  const payload = modules.map((module) => ({
    ...module,
    notes: notesByModule[Number(module.id)] || [],
  }));

  res.json({ modules: payload });
});

app.post('/api/subjects/:id/modules', requireAuth, authorize('school_admin', 'dos', 'teacher'), upload.single('photo'), async (req, res) => {
  const subjectId = Number(req.params.id);
  if (!Number.isInteger(subjectId)) return res.status(400).json({ error: 'A valid subject id is required.' });
  if (req.user.role === 'teacher' && !(await userCanAccessSubject(req.user, subjectId))) return res.status(403).json({ error: 'This subject is not in your assignment.' });

  const title = String(req.body?.title || '').trim();
  const description = String(req.body?.description || '').trim();
  if (!title || !description) return res.status(400).json({ error: 'Module title and description are required.' });

  const imageUrl = req.file ? `${process.env.PUBLIC_API_URL || `http://localhost:${port}`} / uploads / ${req.file.filename}` : null;
  const [result] = await pool.query(
    'INSERT INTO subject_modules (subject_id, teacher_id, title, description, image_url) VALUES (?, ?, ?, ?, ?)',
    [subjectId, req.user.sub, title, description, imageUrl]
  );

  res.status(201).json({ id: result.insertId, message: 'Module created.' });
});

app.delete('/api/subjects/:id/modules/:moduleId', requireAuth, authorize('school_admin', 'dos', 'teacher'), async (req, res) => {
  const subjectId = Number(req.params.id);
  const moduleId = Number(req.params.moduleId);
  if (!Number.isInteger(subjectId) || !Number.isInteger(moduleId)) return res.status(400).json({ error: 'A valid subject and module id are required.' });
  const [moduleRows] = await pool.query('SELECT teacher_id AS teacherId FROM subject_modules WHERE id = ? AND subject_id = ?', [moduleId, subjectId]);
  const module = moduleRows[0];
  if (!module) return res.status(404).json({ error: 'Module not found.' });
  if (req.user.role === 'teacher' && Number(module.teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only delete your own units.' });

  const [result] = await pool.query('DELETE FROM subject_modules WHERE id = ? AND subject_id = ?', [moduleId, subjectId]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Module not found.' });
  res.json({ message: 'Module deleted.' });
});

app.get('/api/subjects/:id/notes', requireAuth, async (req, res) => {
  const subjectId = Number(req.params.id);
  if (!Number.isInteger(subjectId)) return res.status(400).json({ error: 'A valid subject id is required.' });
  if (!(await userCanAccessSubject(req.user, subjectId))) return res.status(403).json({ error: 'You cannot view notes for this subject.' });
  const [rows] = await pool.query('SELECT id, subject_id AS subjectId, teacher_id AS teacherId, name, header, file_url AS fileUrl, mime_type AS mimeType, file_size AS fileSize, note_type AS noteType, created_at AS createdAt, updated_at AS updatedAt FROM subject_notes WHERE subject_id = ? ORDER BY created_at DESC', [subjectId]);
  res.json({ notes: rows });
});

app.post('/api/subjects/:id/modules/:moduleId/notes', requireAuth, authorize('school_admin', 'dos', 'teacher'), upload.single('file'), async (req, res) => {
  const subjectId = Number(req.params.id);
  const moduleId = Number(req.params.moduleId);
  if (!Number.isInteger(subjectId) || !Number.isInteger(moduleId)) return res.status(400).json({ error: 'A valid subject and module id are required.' });

  const [moduleRows] = await pool.query('SELECT teacher_id AS teacherId, subject_id AS subjectId FROM subject_modules WHERE id = ? AND subject_id = ?', [moduleId, subjectId]);
  const module = moduleRows[0];
  if (!module) return res.status(404).json({ error: 'Module not found.' });
  if (req.user.role === 'teacher' && Number(module.teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only add notes to your own units.' });

  const name = String(req.body?.name || '').trim();
  const header = sanitizeLessonHtml(req.body?.header || '').trim();
  if (!name || !header.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim()) return res.status(400).json({ error: 'A note title and lesson content are required.' });
  const noteType = inferNoteType(req.file, 'note');
  const fileUrl = req.file ? `${process.env.PUBLIC_API_URL || `http://localhost:${port}`} / uploads / ${req.file.filename}` : null;
  const fileSize = req.file ? Number(req.file.size || 0) : null;
  const mimeType = req.file ? String(req.file.mimetype || 'application/octet-stream') : null;
  try {
    const [result] = await pool.query('INSERT INTO subject_module_notes (subject_id, module_id, teacher_id, name, header, file_url, mime_type, file_size, note_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [subjectId, moduleId, req.user.sub, name, header, fileUrl, mimeType, fileSize, noteType]);
    res.status(201).json({ id: result.insertId, message: 'Note uploaded.' });
  } catch (uploadError) {
    if (req.file) fs.rmSync(req.file.path, { force: true });
    throw uploadError;
  }
});

app.patch('/api/subjects/:id/modules/:moduleId/notes/:noteId', requireAuth, authorize('school_admin', 'dos', 'teacher'), upload.single('file'), async (req, res) => {
  const subjectId = Number(req.params.id);
  const moduleId = Number(req.params.moduleId);
  const noteId = Number(req.params.noteId);
  if (!Number.isInteger(subjectId) || !Number.isInteger(moduleId) || !Number.isInteger(noteId)) return res.status(400).json({ error: 'A valid subject, module and note id are required.' });

  const [noteRows] = await pool.query('SELECT teacher_id AS teacherId, file_url AS fileUrl, note_type AS noteType FROM subject_module_notes WHERE id = ? AND subject_id = ? AND module_id = ?', [noteId, subjectId, moduleId]);
  const note = noteRows[0];
  if (!note) return res.status(404).json({ error: 'Note not found.' });
  if (req.user.role === 'teacher' && Number(note.teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only edit your own notes.' });

  const name = req.body?.name !== undefined ? String(req.body.name).trim() : null;
  const header = req.body?.header !== undefined ? sanitizeLessonHtml(req.body.header).trim() : null;
  if ((name !== null && !name) || (header !== null && !header.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim())) return res.status(400).json({ error: 'Note title and lesson content cannot be empty.' });

  const nextType = inferNoteType(req.file, note.noteType || 'note');
  const fileUrl = req.file ? `${process.env.PUBLIC_API_URL || `http://localhost:${port}`} / uploads / ${req.file.filename}` : null;
  const [result] = await pool.query('UPDATE subject_module_notes SET name = COALESCE(?, name), header = COALESCE(?, header), file_url = COALESCE(?, file_url), mime_type = COALESCE(?, mime_type), file_size = COALESCE(?, file_size), note_type = COALESCE(?, note_type) WHERE id = ? AND subject_id = ? AND module_id = ?', [name, header, fileUrl, req.file ? String(req.file.mimetype || 'application/octet-stream') : null, req.file ? Number(req.file.size || 0) : null, nextType, noteId, subjectId, moduleId]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Note not found.' });
  res.json({ message: 'Note updated.' });
});

app.delete('/api/subjects/:id/modules/:moduleId/notes/:noteId', requireAuth, authorize('school_admin', 'dos', 'teacher'), async (req, res) => {
  const subjectId = Number(req.params.id);
  const moduleId = Number(req.params.moduleId);
  const noteId = Number(req.params.noteId);
  if (!Number.isInteger(subjectId) || !Number.isInteger(moduleId) || !Number.isInteger(noteId)) return res.status(400).json({ error: 'A valid subject, module and note id are required.' });

  const [rows] = await pool.query('SELECT teacher_id AS teacherId, file_url AS fileUrl FROM subject_module_notes WHERE id = ? AND subject_id = ? AND module_id = ?', [noteId, subjectId, moduleId]);
  const note = rows[0];
  if (!note) return res.status(404).json({ error: 'Note not found.' });
  if (req.user.role === 'teacher' && Number(note.teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only delete your own notes.' });

  if (note.fileUrl) {
    try {
      const parsedUrl = new URL(note.fileUrl);
      const relativePath = decodeURIComponent(parsedUrl.pathname.replace(/^\/+/, ''));
      const filePath = path.join(__dirname, relativePath);
      if (fs.existsSync(filePath)) fs.rmSync(filePath, { force: true });
    } catch {
      // ignore invalid or external URLs
    }
  }

  const [result] = await pool.query('DELETE FROM subject_module_notes WHERE id = ? AND subject_id = ? AND module_id = ?', [noteId, subjectId, moduleId]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Note not found.' });
  res.json({ message: 'Note deleted.' });
});

app.post('/api/subjects/:id/notes', requireAuth, authorize('school_admin', 'dos', 'teacher'), upload.single('file'), async (req, res) => {
  const subjectId = Number(req.params.id);
  if (!Number.isInteger(subjectId)) return res.status(400).json({ error: 'A valid subject id is required.' });
  if (req.user.role === 'teacher' && !(await userCanAccessSubject(req.user, subjectId))) return res.status(403).json({ error: 'This subject is not in your assignment.' });
  const name = String(req.body?.name || '').trim();
  const header = String(req.body?.header || '').trim();
  if (!name || !header) return res.status(400).json({ error: 'Name and note header are required.' });
  const noteType = inferNoteType(req.file, 'note');
  const fileUrl = req.file ? `${process.env.PUBLIC_API_URL || `http://localhost:${port}`} / uploads / ${req.file.filename}` : null;
  const fileSize = req.file ? Number(req.file.size || 0) : null;
  const mimeType = req.file ? String(req.file.mimetype || 'application/octet-stream') : null;
  try {
    const [result] = await pool.query('INSERT INTO subject_notes (subject_id, teacher_id, name, header, file_url, mime_type, file_size, note_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [subjectId, req.user.sub, name, header, fileUrl, mimeType, fileSize, noteType]);
    res.status(201).json({ id: result.insertId, message: 'Note uploaded.' });
  } catch (uploadError) {
    if (req.file) fs.rmSync(req.file.path, { force: true });
    throw uploadError;
  }
});

app.patch('/api/subjects/:id/notes/:noteId', requireAuth, authorize('school_admin', 'dos', 'teacher'), upload.single('file'), async (req, res) => {
  const subjectId = Number(req.params.id);
  const noteId = Number(req.params.noteId);
  if (!Number.isInteger(subjectId) || !Number.isInteger(noteId)) return res.status(400).json({ error: 'A valid subject and note id are required.' });
  const [noteRows] = await pool.query('SELECT teacher_id AS teacherId, file_url AS fileUrl FROM subject_notes WHERE id = ? AND subject_id = ?', [noteId, subjectId]);
  const note = noteRows[0];
  if (!note) return res.status(404).json({ error: 'Note not found.' });
  if (req.user.role === 'teacher' && Number(note.teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only edit your own notes.' });
  const name = req.body?.name !== undefined ? String(req.body.name).trim() : null;
  const header = req.body?.header !== undefined ? String(req.body.header).trim() : null;
  if ((name !== null && !name) || (header !== null && !header)) return res.status(400).json({ error: 'Note name and header cannot be empty.' });
  const nextType = inferNoteType(req.file, note.noteType || 'note');
  const fileUrl = req.file ? `${process.env.PUBLIC_API_URL || `http://localhost:${port}`} / uploads / ${req.file.filename}` : null;
  if (fileUrl && note.fileUrl) {
    try {
      const relativePath = decodeURIComponent(new URL(note.fileUrl).pathname.replace(/^\/+/, ''));
      const uploadPath = path.join(__dirname, relativePath.replace(/^uploads\//, 'uploads'));
      if (fs.existsSync(uploadPath)) fs.rmSync(uploadPath, { force: true });
    } catch {
      // ignore invalid stored paths
    }
  }
  const [result] = await pool.query('UPDATE subject_notes SET name = COALESCE(?, name), header = COALESCE(?, header), file_url = COALESCE(?, file_url), mime_type = COALESCE(?, mime_type), file_size = COALESCE(?, file_size), note_type = COALESCE(?, note_type) WHERE id = ? AND subject_id = ?', [name, header, fileUrl, req.file ? String(req.file.mimetype || 'application/octet-stream') : null, req.file ? Number(req.file.size || 0) : null, nextType, noteId, subjectId]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Note not found.' });
  res.json({ message: 'Note updated.' });
});

app.delete('/api/subjects/:id/notes/:noteId', requireAuth, authorize('school_admin', 'dos', 'teacher'), async (req, res) => {
  const subjectId = Number(req.params.id);
  const noteId = Number(req.params.noteId);
  if (!Number.isInteger(subjectId) || !Number.isInteger(noteId)) return res.status(400).json({ error: 'A valid subject and note id are required.' });
  const [rows] = await pool.query('SELECT teacher_id AS teacherId, file_url AS fileUrl FROM subject_notes WHERE id = ? AND subject_id = ?', [noteId, subjectId]);
  const note = rows[0];
  if (!note) return res.status(404).json({ error: 'Note not found.' });
  if (req.user.role === 'teacher' && Number(note.teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only delete your own notes.' });
  if (note.fileUrl) {
    try {
      const parsedUrl = new URL(note.fileUrl);
      const relativePath = decodeURIComponent(parsedUrl.pathname.replace(/^\/+/, ''));
      const filePath = path.join(__dirname, relativePath);
      if (fs.existsSync(filePath)) fs.rmSync(filePath, { force: true });
    } catch {
      // ignore invalid or external URLs
    }
  }
  const [result] = await pool.query('DELETE FROM subject_notes WHERE id = ? AND subject_id = ?', [noteId, subjectId]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Note not found.' });
  res.json({ message: 'Note deleted.' });
});

app.post('/api/subjects', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const error = bodyErrors(req.body, [['name', 'Subject name', 100], ['code', 'Subject code', 30]]);
  if (error) return res.status(400).json({ error });
  const effectiveSchoolId = getEffectiveSchoolId(req.user);
  const schoolId = isPlatformAdminRole(req.user.role) && req.body.schoolId !== undefined ? Number(req.body.schoolId) : effectiveSchoolId;
  const reportMaxScore = Number(req.body.reportMaxScore ?? 100);
  if (!Number.isInteger(schoolId) || (!isPlatformAdminRole(req.user.role) && req.body.schoolId !== undefined && Number(req.body.schoolId) !== effectiveSchoolId)) return res.status(403).json({ error: 'This subject must belong to your school.' });
  if (!Number.isFinite(reportMaxScore) || reportMaxScore <= 0 || reportMaxScore > 1000) return res.status(400).json({ error: 'Report maximum score must be between 1 and 1,000.' });
  const classId = req.body.classId === undefined ? null : Number(req.body.classId);
  if (classId !== null) {
    if (!Number.isInteger(classId)) return res.status(400).json({ error: 'A valid class id is required.' });
    const [classes] = await pool.query('SELECT id FROM classes WHERE id = ? AND school_id = ? LIMIT 1', [classId, schoolId]);
    if (!classes.length) return res.status(404).json({ error: 'Class not found in this school.' });
  }
  const [result] = await pool.query('INSERT INTO subjects (name, code, school_id, report_max_score) VALUES (?, ?, ?, ?)', [req.body.name.trim(), req.body.code.trim().toUpperCase(), schoolId, reportMaxScore]);
  if (classId !== null) await pool.query('INSERT INTO class_subjects (class_id, subject_id) VALUES (?, ?)', [classId, result.insertId]);
  res.status(201).json({ id: result.insertId, message: 'Subject created.' });
});

app.put('/api/subjects/:id', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const subjectId = Number(req.params.id);
  const name = String(req.body?.name || '').trim();
  const reportMaxScore = Number(req.body?.reportMaxScore);
  if (!Number.isInteger(subjectId) || !name || name.length > 100 || !Number.isFinite(reportMaxScore) || reportMaxScore <= 0 || reportMaxScore > 1000) {
    return res.status(400).json({ error: 'A valid subject name and report maximum score are required.' });
  }
  const schoolId = getEffectiveSchoolId(req.user);
  const scope = isPlatformAdminRole(req.user.role) ? '' : ' AND school_id = ?';
  const params = [name, reportMaxScore, subjectId];
  if (scope) params.push(schoolId);
  const [result] = await pool.query(`UPDATE subjects SET name = ?, report_max_score = ? WHERE id = ?${scope}`, params);
  if (!result.affectedRows) return res.status(404).json({ error: 'Subject not found in this school.' });
  res.json({ message: 'Subject updated.' });
});

app.post('/api/teacher-assignments', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const teacherId = Number(req.body?.teacherId); const classId = Number(req.body?.classId); const subjectId = Number(req.body?.subjectId);
  if (![teacherId, classId, subjectId].every(Number.isInteger)) return res.status(400).json({ error: 'teacherId, classId and subjectId are required.' });
  let schoolId = getEffectiveSchoolId(req.user);
  if (schoolId === null) {
    const [[schoolClass]] = await pool.query(`SELECT c.school_id AS schoolId FROM classes c
      JOIN subjects s ON s.school_id = c.school_id AND s.id = ? WHERE c.id = ? LIMIT 1`, [subjectId, classId]);
    schoolId = schoolClass?.schoolId || null;
  }
  if (!Number.isInteger(Number(schoolId))) return res.status(404).json({ error: 'Class not found in this school.' });
  const [teacher] = await pool.query("SELECT id FROM users WHERE id = ? AND role = 'teacher' AND is_active = TRUE AND school_id = ?", [teacherId, schoolId]);
  if (!teacher.length) return res.status(400).json({ error: 'The selected user is not an active teacher in this school.' });
  const [[validPair]] = await pool.query(`SELECT c.id FROM classes c JOIN subjects s ON s.school_id = c.school_id
    JOIN class_subjects cs ON cs.class_id = c.id AND cs.subject_id = s.id
    WHERE c.id = ? AND s.id = ? AND c.school_id = ? LIMIT 1`, [classId, subjectId, schoolId]);
  if (!validPair) return res.status(400).json({ error: 'Choose a subject that belongs to the selected class.' });
  await pool.query('INSERT INTO teacher_assignments (teacher_id, class_id, subject_id, school_id) VALUES (?, ?, ?, ?)', [teacherId, classId, subjectId, schoolId]);
  res.status(201).json({ message: 'Teacher assignment saved.' });
});

app.get('/api/teacher-assignments', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const schoolId = getEffectiveSchoolId(req.user);
  const filter = schoolId === null ? '' : ' WHERE c.school_id = ?';
  const [rows] = await pool.query(`SELECT ta.teacher_id AS teacherId, ta.class_id AS classId, ta.subject_id AS subjectId, u.full_name AS teacherName, c.name AS className, s.name AS subjectName, s.code AS subjectCode FROM teacher_assignments ta JOIN users u ON u.id = ta.teacher_id JOIN classes c ON c.id = ta.class_id JOIN subjects s ON s.id = ta.subject_id${filter} ORDER BY c.name, s.name, u.full_name`, schoolId === null ? [] : [schoolId]);
  res.json({ assignments: rows });
});

app.get('/api/teacher/my-assignments', requireAuth, authorize('teacher'), async (req, res) => {
  const [rows] = await pool.query(`SELECT ta.class_id AS classId, c.name AS className, c.academic_year AS academicYear, ta.subject_id AS subjectId, s.name AS subjectName, s.code AS subjectCode FROM teacher_assignments ta JOIN classes c ON c.id = ta.class_id JOIN subjects s ON s.id = ta.subject_id WHERE ta.teacher_id = ? ORDER BY c.name, s.name`, [req.user.sub]);
  res.json({ assignments: rows });
});

app.get('/api/teacher/plans', requireAuth, authorize('teacher'), async (req, res) => {
  const [assignments] = await pool.query(`
    SELECT ta.class_id AS classId, c.name AS className, c.academic_year AS academicYear,
      ta.subject_id AS subjectId, s.name AS subjectName, s.code AS subjectCode,
      p.id AS planId, p.pass_percentage AS passPercentage, p.created_at AS createdAt,
      (SELECT COUNT(*) FROM teacher_plan_units un WHERE un.plan_id = p.id) AS unitCount,
      (SELECT COUNT(*) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id WHERE un.plan_id = p.id) AS subtopicCount,
      (SELECT COUNT(*) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id WHERE un.plan_id = p.id AND st.completed_at IS NOT NULL) AS completedSubtopics,
      (SELECT COUNT(*) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id WHERE un.plan_id = p.id AND st.scored_at IS NOT NULL) AS gradedSubtopics,
      (SELECT COALESCE(SUM(st.score), 0) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id WHERE un.plan_id = p.id) AS subtopicScoreTotal,
      (SELECT COUNT(*) FROM teacher_plan_units un
        WHERE un.plan_id = p.id
          AND EXISTS (SELECT 1 FROM teacher_plan_subtopics st WHERE st.unit_id = un.id)
          AND NOT EXISTS (SELECT 1 FROM teacher_plan_subtopics st WHERE st.unit_id = un.id AND st.completed_at IS NULL)) AS completedUnits,
      (SELECT COUNT(*) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id
        WHERE un.plan_id = p.id AND st.completed_at IS NOT NULL
          AND (un.ends_on IS NULL OR st.completed_at < un.ends_on + INTERVAL '1 day')) AS onTimeSubtopics,
      (SELECT COUNT(*) FROM teacher_plan_tests pt JOIN teacher_plan_units un ON un.id = pt.unit_id WHERE un.plan_id = p.id) AS testCount,
      (SELECT COUNT(*) FROM teacher_plan_tests pt JOIN teacher_plan_units un ON un.id = pt.unit_id WHERE un.plan_id = p.id AND pt.test_id IS NOT NULL) AS preparedTests,
      (SELECT a.status FROM teacher_plan_appeals a WHERE a.plan_id = p.id ORDER BY a.created_at DESC, a.id DESC LIMIT 1) AS latestAppealStatus,
      (SELECT a.reviewed_at FROM teacher_plan_appeals a WHERE a.plan_id = p.id ORDER BY a.created_at DESC, a.id DESC LIMIT 1) AS latestAppealReviewedAt,
      (SELECT reviewer.full_name FROM teacher_plan_appeals a
        LEFT JOIN users reviewer ON reviewer.id = a.reviewed_by
        WHERE a.plan_id = p.id ORDER BY a.created_at DESC, a.id DESC LIMIT 1) AS latestAppealReviewer,
      (SELECT COUNT(*) FROM teacher_plan_appeals a WHERE a.plan_id = p.id AND a.status = 'approved') AS approvedAppeals,
      (SELECT COUNT(*) FROM teacher_plan_appeals a WHERE a.plan_id = p.id AND a.status = 'pending') AS pendingAppeals,
      (SELECT COUNT(*) FROM teacher_plan_appeals a WHERE a.plan_id = p.id AND a.status = 'rejected') AS rejectedAppeals
    FROM teacher_assignments ta
    JOIN classes c ON c.id = ta.class_id
    JOIN subjects s ON s.id = ta.subject_id
    LEFT JOIN teacher_plans p ON p.teacher_id = ta.teacher_id
      AND p.class_id = ta.class_id AND p.subject_id = ta.subject_id
      AND p.academic_year = c.academic_year
    WHERE ta.teacher_id = ?
    ORDER BY c.academic_year DESC, c.name, s.name
  `, [req.user.sub]);
  res.json({ assignments });
});

app.post('/api/teacher/plan-units/image', requireAuth, authorize('teacher'), (req, res, next) => {
  teacherPlanUnitImageUpload.single('image')(req, res, (error) => {
    if (error) return res.status(error.statusCode || 400).json({ error: error.message || 'Unable to upload the unit image.' });
    next();
  });
}, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a JPG, PNG, or WebP unit image.' });
  try {
    const processedPath = `${req.file.path}.processed`;
    await sharp(req.file.path)
      .rotate()
      .resize(960, 540, { fit: 'cover', position: 'centre' })
      .jpeg({ quality: 84, mozjpeg: true })
      .toFile(processedPath);
    fs.rmSync(req.file.path, { force: true });
    fs.renameSync(processedPath, req.file.path);
    res.status(201).json({ imageUrl: `/uploads/${req.file.filename}`, message: 'Unit image uploaded.' });
  } catch (error) {
    fs.rmSync(req.file.path, { force: true });
    fs.rmSync(`${req.file.path}.processed`, { force: true });
    throw error;
  }
});

app.get('/api/teacher/plans/review', requireAuth, authorize('dos', 'school_admin', 'school_director'), async (_req, res) => {
  const [plans] = await pool.query(`
    SELECT p.id, p.teacher_id AS teacherId, p.class_id AS classId, p.subject_id AS subjectId,
      p.academic_year AS academicYear, p.pass_percentage AS passPercentage,
      c.name AS className, s.name AS subjectName, u.full_name AS teacherName,
      p.created_at AS createdAt,
      (SELECT COUNT(*) FROM teacher_plan_units un
        WHERE un.plan_id = p.id) AS unitCount,
      (SELECT COUNT(*) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id WHERE un.plan_id = p.id) AS subtopicCount,
      (SELECT COUNT(*) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id WHERE un.plan_id = p.id AND st.completed_at IS NOT NULL) AS completedSubtopics,
      (SELECT COUNT(*) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id WHERE un.plan_id = p.id AND st.scored_at IS NOT NULL) AS gradedSubtopics,
      (SELECT COALESCE(SUM(st.score), 0) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id WHERE un.plan_id = p.id) AS subtopicScoreTotal,
      (SELECT COUNT(*) FROM teacher_plan_units un
        WHERE un.plan_id = p.id
          AND EXISTS (SELECT 1 FROM teacher_plan_subtopics st WHERE st.unit_id = un.id)
          AND NOT EXISTS (SELECT 1 FROM teacher_plan_subtopics st WHERE st.unit_id = un.id AND st.completed_at IS NULL)) AS completedUnits,
      (SELECT COUNT(*) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id
        WHERE un.plan_id = p.id AND st.completed_at IS NOT NULL
          AND (un.ends_on IS NULL OR st.completed_at < un.ends_on + INTERVAL '1 day')) AS onTimeSubtopics,
      (SELECT COUNT(*) FROM teacher_plan_tests pt
        JOIN teacher_plan_units un ON un.id = pt.unit_id WHERE un.plan_id = p.id) AS testCount,
      (SELECT COUNT(*) FROM teacher_plan_tests pt
        JOIN teacher_plan_units un ON un.id = pt.unit_id WHERE un.plan_id = p.id AND pt.test_id IS NOT NULL) AS preparedTests,
      (SELECT COUNT(*) FROM teacher_plan_appeals a
        WHERE a.plan_id = p.id AND a.status = 'pending') AS pendingAppeals
    FROM teacher_plans p
    JOIN classes c ON c.id = p.class_id
    JOIN subjects s ON s.id = p.subject_id
    JOIN users u ON u.id = p.teacher_id
    ORDER BY p.academic_year DESC, c.name, s.name, u.full_name
  `);
  res.json({ plans });
});

app.get('/api/teacher/plans/dashboard', requireAuth, authorize('dos', 'school_admin', 'school_director'), async (req, res) => {
  const schoolId = getEffectiveSchoolId(req.user);
  if (!isPlatformAdminRole(req.user.role) && !schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
  const schoolFilter = isPlatformAdminRole(req.user.role) ? '' : 'WHERE c.school_id = ?';
  const [plans] = await pool.query(`
    SELECT p.id, p.id AS planId, ta.teacher_id AS teacherId, ta.class_id AS classId,
      ta.subject_id AS subjectId, COALESCE(p.academic_year, c.academic_year) AS academicYear,
      p.pass_percentage AS passPercentage, c.name AS className, s.name AS subjectName,
      u.full_name AS teacherName, p.created_at AS createdAt,
      (SELECT COUNT(*) FROM teacher_plan_units un WHERE un.plan_id = p.id) AS unitCount,
      (SELECT COUNT(*) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id WHERE un.plan_id = p.id) AS subtopicCount,
      (SELECT COUNT(*) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id WHERE un.plan_id = p.id AND st.completed_at IS NOT NULL) AS completedSubtopics,
      (SELECT COUNT(*) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id WHERE un.plan_id = p.id AND st.scored_at IS NOT NULL) AS gradedSubtopics,
      (SELECT COALESCE(SUM(st.score), 0) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id WHERE un.plan_id = p.id) AS subtopicScoreTotal,
      (SELECT COUNT(*) FROM teacher_plan_units un
        WHERE un.plan_id = p.id
          AND EXISTS (SELECT 1 FROM teacher_plan_subtopics st WHERE st.unit_id = un.id)
          AND NOT EXISTS (SELECT 1 FROM teacher_plan_subtopics st WHERE st.unit_id = un.id AND st.completed_at IS NULL)) AS completedUnits,
      (SELECT COUNT(*) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id
        WHERE un.plan_id = p.id AND st.completed_at IS NOT NULL
          AND (un.ends_on IS NULL OR st.completed_at < un.ends_on + INTERVAL '1 day')) AS onTimeSubtopics,
      (SELECT COUNT(*) FROM teacher_plan_tests pt
        JOIN teacher_plan_units un ON un.id = pt.unit_id WHERE un.plan_id = p.id) AS testCount,
      (SELECT COUNT(*) FROM teacher_plan_tests pt
        JOIN teacher_plan_units un ON un.id = pt.unit_id WHERE un.plan_id = p.id AND pt.test_id IS NOT NULL) AS preparedTests,
      COALESCE(p.pass_percentage, sc.pass_mark_threshold, 50) AS performancePassTarget,
      test_performance.result_count AS testResultCount,
      test_performance.passed_count AS testPassedCount,
      manual_test_performance.score_count AS manualTestScoreCount,
      manual_test_performance.passed_count AS manualTestPassedCount,
      exam_performance.result_count AS examResultCount,
      exam_performance.passed_count AS examPassedCount,
      (SELECT COUNT(*) FROM teacher_plan_appeals a
        WHERE a.plan_id = p.id AND a.status = 'pending') AS pendingAppeals
    FROM teacher_assignments ta
    JOIN users u ON u.id = ta.teacher_id AND u.role = 'teacher'
    JOIN classes c ON c.id = ta.class_id
    JOIN subjects s ON s.id = ta.subject_id
    JOIN schools sc ON sc.id = c.school_id
    LEFT JOIN teacher_plans p ON p.teacher_id = ta.teacher_id
      AND p.class_id = ta.class_id AND p.subject_id = ta.subject_id
      AND p.academic_year = c.academic_year
    LEFT JOIN LATERAL (
      SELECT COUNT(*) AS result_count,
        COUNT(*) FILTER (WHERE attempt.score * 100 >= COALESCE(p.pass_percentage, sc.pass_mark_threshold, 50) * question_totals.max_score) AS passed_count
      FROM test_attempts attempt
      JOIN tests test_record ON test_record.id = attempt.test_id
      JOIN (
        SELECT test_id, SUM(points) AS max_score
        FROM test_questions
        GROUP BY test_id
      ) question_totals ON question_totals.test_id = test_record.id AND question_totals.max_score > 0
      WHERE test_record.teacher_id = ta.teacher_id AND test_record.class_id = ta.class_id
        AND test_record.subject_id = ta.subject_id
        AND (test_record.school_id = c.school_id OR test_record.school_id IS NULL)
        AND attempt.status IN ('submitted', 'expired') AND attempt.score IS NOT NULL
    ) test_performance ON TRUE
    LEFT JOIN LATERAL (
      SELECT COUNT(*) AS score_count,
        COUNT(*) FILTER (WHERE score.score * 100 >= COALESCE(p.pass_percentage, sc.pass_mark_threshold, 50) * score.max_score) AS passed_count
      FROM teacher_plan_test_scores score
      JOIN teacher_plan_tests pt ON pt.id = score.planned_test_id AND pt.delivery_mode = 'manual'
      JOIN teacher_plan_units un ON un.id = pt.unit_id AND un.plan_id = p.id
    ) manual_test_performance ON TRUE
    LEFT JOIN LATERAL (
      SELECT COUNT(*) AS result_count,
        COUNT(*) FILTER (WHERE mark.marks_obtained * 100 >= COALESCE(p.pass_percentage, sc.pass_mark_threshold, 50) * assessment.max_marks) AS passed_count
      FROM student_marks mark
      JOIN assessments assessment ON assessment.id = mark.assessment_id AND assessment.school_id = mark.school_id
      JOIN academic_years academicYear ON academicYear.id = assessment.academic_year_id
      WHERE mark.school_id = c.school_id AND assessment.class_id = ta.class_id
        AND assessment.subject_id = ta.subject_id AND assessment.type = 'EXAM'
        AND mark.teacher_id = ta.teacher_id
        AND academicYear.name = COALESCE(p.academic_year, c.academic_year)
    ) exam_performance ON TRUE
    ${schoolFilter}
    ORDER BY u.full_name, c.academic_year DESC, c.name, s.name
  `, isPlatformAdminRole(req.user.role) ? [] : [schoolId]);
  res.json({ plans });
});

app.get('/api/teacher/plans/report.pdf', requireAuth, authorize('teacher', 'dos', 'school_admin', 'school_director'), async (req, res) => {
  const schoolId = getEffectiveSchoolId(req.user);
  if (!schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });

  const filters = {
    academicYear: String(req.query.academicYear || '').trim(),
    teacherId: String(req.query.teacherId || '').trim(),
    subjectId: String(req.query.subjectId || '').trim(),
    classId: String(req.query.classId || '').trim(),
    from: String(req.query.from || '').trim(),
    to: String(req.query.to || '').trim(),
    search: String(req.query.search || '').trim(),
    reportType: String(req.query.reportType || 'summary').trim(),
    reviewStatus: String(req.query.reviewStatus || '').trim(),
  };
  const reportLabels = {
    summary: 'Summary Report',
    unit: 'Unit Report',
    subtopic: 'Sub Topic Report',
    test: 'Test Report',
    performance: 'Performance Report',
    scoring: 'DOS Scoring Report',
  };
  if (!Object.hasOwn(reportLabels, filters.reportType)) return res.status(400).json({ error: 'Choose a valid Teacher Plan report type.' });
  const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
  if ((filters.from && !isDate(filters.from)) || (filters.to && !isDate(filters.to))) {
    return res.status(400).json({ error: 'Report dates must use YYYY-MM-DD format.' });
  }
  for (const key of ['teacherId', 'subjectId', 'classId']) {
    if (filters[key] && !/^\d+$/.test(filters[key])) return res.status(400).json({ error: `A valid ${key} is required.` });
  }
  if (req.user.role === 'teacher' && filters.teacherId && Number(filters.teacherId) !== Number(req.user.sub)) {
    return res.status(403).json({ error: 'You can only download reports for your own plans.' });
  }

  const where = ['(ta.school_id = ? OR p.school_id = ? OR u.school_id = ? OR c.school_id = ?)'];
  const params = [schoolId, schoolId, schoolId, schoolId];
  if (req.user.role === 'teacher') {
    where.push('ta.teacher_id = ?');
    params.push(req.user.sub);
  }
  if (filters.academicYear) {
    where.push('COALESCE(p.academic_year, c.academic_year) = ?');
    params.push(filters.academicYear);
  }
  if (filters.teacherId) {
    where.push('ta.teacher_id = ?');
    params.push(Number(filters.teacherId));
  }
  if (filters.subjectId) {
    where.push('ta.subject_id = ?');
    params.push(Number(filters.subjectId));
  }
  if (filters.classId) {
    where.push('ta.class_id = ?');
    params.push(Number(filters.classId));
  }
  if (filters.from) {
    where.push('DATE(p.created_at) >= ?');
    params.push(filters.from);
  }
  if (filters.to) {
    where.push('DATE(p.created_at) <= ?');
    params.push(filters.to);
  }
  if (filters.reviewStatus) {
    if (!['approved', 'pending', 'rejected', 'no_reclamation', 'no_plan'].includes(filters.reviewStatus)) {
      return res.status(400).json({ error: 'Choose a valid reclamation status.' });
    }
    if (filters.reviewStatus === 'no_plan') {
      where.push('p.id IS NULL');
    } else if (filters.reviewStatus === 'no_reclamation') {
      where.push('p.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM teacher_plan_appeals a WHERE a.plan_id = p.id)');
    } else {
      where.push('(SELECT a.status FROM teacher_plan_appeals a WHERE a.plan_id = p.id ORDER BY a.created_at DESC, a.id DESC LIMIT 1) = ?');
      params.push(filters.reviewStatus);
    }
  }
  if (filters.search) {
    where.push('(u.full_name LIKE ? OR s.name LIKE ? OR c.name LIKE ?)');
    const search = `%${filters.search}%`;
    params.push(search, search, search);
  }

  const [plans] = await pool.query(`
    SELECT p.id AS planId, ta.teacher_id AS teacherId, ta.class_id AS classId,
      ta.subject_id AS subjectId, COALESCE(p.academic_year, c.academic_year) AS academicYear,
      p.pass_percentage AS passPercentage, c.name AS className, s.name AS subjectName,
      u.full_name AS teacherName, p.created_at AS createdAt,
      (SELECT COUNT(*) FROM teacher_plan_units un WHERE un.plan_id = p.id) AS unitCount,
      (SELECT COUNT(*) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id WHERE un.plan_id = p.id) AS subtopicCount,
      (SELECT COUNT(*) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id WHERE un.plan_id = p.id AND st.completed_at IS NOT NULL) AS completedSubtopics,
      (SELECT COUNT(*) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id WHERE un.plan_id = p.id AND st.scored_at IS NOT NULL) AS gradedSubtopics,
      (SELECT COALESCE(SUM(st.score), 0) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id WHERE un.plan_id = p.id) AS subtopicScoreTotal,
      (SELECT COUNT(*) FROM teacher_plan_units un
        WHERE un.plan_id = p.id
          AND EXISTS (SELECT 1 FROM teacher_plan_subtopics st WHERE st.unit_id = un.id)
          AND NOT EXISTS (SELECT 1 FROM teacher_plan_subtopics st WHERE st.unit_id = un.id AND st.completed_at IS NULL)) AS completedUnits,
      (SELECT COUNT(*) FROM teacher_plan_subtopics st
        JOIN teacher_plan_units un ON un.id = st.unit_id
        WHERE un.plan_id = p.id AND st.completed_at IS NOT NULL
          AND (un.ends_on IS NULL OR st.completed_at < un.ends_on + INTERVAL '1 day')) AS onTimeSubtopics,
      (SELECT COUNT(*) FROM teacher_plan_tests pt
        JOIN teacher_plan_units un ON un.id = pt.unit_id WHERE un.plan_id = p.id) AS testCount,
      (SELECT COUNT(*) FROM teacher_plan_tests pt
        JOIN teacher_plan_units un ON un.id = pt.unit_id WHERE un.plan_id = p.id AND pt.test_id IS NOT NULL) AS preparedTests
      ,(SELECT a.status FROM teacher_plan_appeals a WHERE a.plan_id = p.id ORDER BY a.created_at DESC, a.id DESC LIMIT 1) AS latestAppealStatus
      ,(SELECT a.reviewed_at FROM teacher_plan_appeals a WHERE a.plan_id = p.id ORDER BY a.created_at DESC, a.id DESC LIMIT 1) AS latestAppealReviewedAt
      ,(SELECT reviewer.full_name FROM teacher_plan_appeals a
        LEFT JOIN users reviewer ON reviewer.id = a.reviewed_by
        WHERE a.plan_id = p.id ORDER BY a.created_at DESC, a.id DESC LIMIT 1) AS latestAppealReviewer
      ,(SELECT COUNT(*) FROM teacher_plan_appeals a WHERE a.plan_id = p.id AND a.status = 'approved') AS approvedAppeals
      ,(SELECT COUNT(*) FROM teacher_plan_appeals a WHERE a.plan_id = p.id AND a.status = 'pending') AS pendingAppeals
      ,(SELECT COUNT(*) FROM teacher_plan_appeals a WHERE a.plan_id = p.id AND a.status = 'rejected') AS rejectedAppeals
    FROM teacher_assignments ta
    JOIN users u ON u.id = ta.teacher_id AND u.role = 'teacher'
    JOIN classes c ON c.id = ta.class_id
    JOIN subjects s ON s.id = ta.subject_id
    LEFT JOIN teacher_plans p ON p.teacher_id = ta.teacher_id
      AND p.class_id = ta.class_id AND p.subject_id = ta.subject_id
      AND p.academic_year = c.academic_year
    WHERE ${where.join(' AND ')}
    ORDER BY u.full_name, c.academic_year DESC, c.name, s.name
  `, params);
  const [[school]] = await pool.query(
    'SELECT school_name AS schoolName, school_code AS schoolCode, logo_url AS logoUrl, address, phone, email FROM schools WHERE id = ?',
    [schoolId],
  );
  if (!school) return res.status(404).json({ error: 'School details were not found.' });

  const logoFilename = String(school.logoUrl || '').split('/').pop();
  if (logoFilename && /^[a-f0-9-]+\.(?:png|jpg|webp)$/i.test(logoFilename)) {
    const logoPath = path.join(schoolUploadDirectory, logoFilename);
    if (fs.existsSync(logoPath)) school.logoBuffer = await sharp(logoPath, { limitInputPixels: 20_000_000 }).png().toBuffer();
  }

  const reportData = plans.map((plan) => {
    const unitCount = Number(plan.unitCount || 0);
    const subtopicCount = Number(plan.subtopicCount || 0);
    const testCount = Number(plan.testCount || 0);
    const completedSubtopics = Number(plan.completedSubtopics || 0);
    const preparedTests = Number(plan.preparedTests || 0);
    const completedUnits = Number(plan.completedUnits || 0);
    const onTimeSubtopics = Number(plan.onTimeSubtopics || 0);
    const scoreTotal = Number(plan.subtopicScoreTotal || 0);
    const score = Math.round((
      (unitCount ? completedUnits / unitCount * 10 : 0)
      + (subtopicCount ? scoreTotal / subtopicCount : 0)
      + (testCount ? preparedTests / testCount * 10 : 0)
      + (subtopicCount ? onTimeSubtopics / subtopicCount * 10 : 0)
    ) / 40 * 100);
    return {
      ...plan,
      unitCount,
      subtopicCount,
      testCount,
      completedSubtopics,
      completedUnits,
      preparedTests,
      passPercentage: Number(plan.passPercentage || 0),
      completion: subtopicCount ? Math.round(completedSubtopics / subtopicCount * 100) : 0,
      score,
      latestAppealStatus: plan.latestAppealStatus || 'no_reclamation',
      latestAppealReviewedAt: plan.latestAppealReviewedAt,
      latestAppealReviewer: plan.latestAppealReviewer,
      approvedAppeals: Number(plan.approvedAppeals || 0),
      pendingAppeals: Number(plan.pendingAppeals || 0),
      rejectedAppeals: Number(plan.rejectedAppeals || 0),
      status: !plan.planId ? 'No Plan' : unitCount > 0 && completedUnits >= unitCount ? 'Completed' : 'In Progress',
    };
  });
  const totals = reportData.reduce((result, item) => ({
    teachers: result.teachers.add(String(item.teacherId)),
    plans: result.plans + Number(Boolean(item.planId)),
    units: result.units + item.unitCount,
    subtopics: result.subtopics + item.subtopicCount,
    tests: result.tests + item.testCount,
  }), { teachers: new Set(), plans: 0, units: 0, subtopics: 0, tests: 0 });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="teacher-plan-${filters.reportType}-report.pdf"`);
  const document = new PDFDocument({ size: 'A4', margin: 30, info: { Title: `${school.schoolName} Teacher Plan Report`, Author: req.user.fullName || 'DOS' } });
  document.pipe(res);
  const pageWidth = document.page.width;
  const pageHeight = document.page.height;
  const margin = 30;
  const contentWidth = pageWidth - margin * 2;
  const colors = { navy: '#102d63', blue: '#1769e8', pale: '#e9f2ff', ink: '#17233f', muted: '#64748b', green: '#16a36a', orange: '#f59e0b', red: '#f04452', violet: '#8b3dea' };
  const generatedAt = new Date();
  const generatedBy = req.user.fullName || 'DOS';
  let pageNumber = 0;
  const drawPageHeader = () => {
    pageNumber += 1;
    document.save().rect(0, 0, pageWidth, 72).fill('#eff6ff').restore();
    if (school.logoBuffer) document.image(school.logoBuffer, margin, 10, { fit: [48, 48] });
    else {
      document.save().roundedRect(margin, 15, 42, 42, 8).fill(colors.violet).restore();
      document.font('Helvetica-Bold').fontSize(22).fillColor('#ffffff').text(String(school.schoolName || 'S').slice(0, 1), margin, 25, { width: 42, align: 'center' });
    }
    document.font('Helvetica-Bold').fontSize(13).fillColor(colors.navy).text(school.schoolName || 'School', margin + 56, 15, { width: contentWidth - 56, lineBreak: false, ellipsis: true });
    const contact = [school.address, school.phone, school.email].filter(Boolean).join(' · ');
    if (contact) document.font('Helvetica').fontSize(7).fillColor(colors.muted).text(contact, margin + 56, 33, { width: contentWidth - 56, lineBreak: false, ellipsis: true });
    document.font('Helvetica-Bold').fontSize(8).fillColor(colors.blue).text(`HOME  ›  TEACHER PLAN  ›  REPORTS  ·  PAGE ${pageNumber}`, margin + 56, 49, { width: contentWidth - 56 });
  };
  const drawFooter = () => {
    const y = pageHeight - 28;
    document.save().rect(0, y - 5, pageWidth, 5).fill(colors.green).rect(0, y, pageWidth, 28).fill(colors.navy).restore();
    document.font('Helvetica-Bold').fontSize(7).fillColor('#ffffff').text(school.schoolName || 'School', margin, y + 10, { width: contentWidth / 2, lineBreak: false, ellipsis: true });
    document.font('Helvetica').fontSize(7).fillColor('#ffffff').text('Teacher Plan Reports', pageWidth / 2, y + 10, { width: contentWidth / 2, align: 'right' });
  };
  const nextPage = () => {
    drawFooter();
    document.addPage();
    drawPageHeader();
    return 82;
  };
  drawPageHeader();
  let y = 82;
  document.save().roundedRect(margin, y, contentWidth, 27, 5).fill(colors.navy).restore();
  document.font('Helvetica-Bold').fontSize(13).fillColor('#ffffff').text(`TEACHER PLAN · ${reportLabels[filters.reportType].toUpperCase()}`, margin, y + 8, { width: contentWidth, align: 'center', lineBreak: false, ellipsis: true });
  y += 35;
  const meta = [
    `Academic Year: ${filters.academicYear || 'All Years'}`,
    `Report Type: ${reportLabels[filters.reportType]}`,
    `Generated On: ${generatedAt.toLocaleString()}`,
    `Generated By: ${generatedBy}`,
    `Date Range: ${filters.from || '—'} to ${filters.to || 'Today'}`,
    `Teacher: ${filters.teacherId ? reportData[0]?.teacherName || 'Selected Teacher' : req.user.role === 'teacher' ? req.user.fullName || 'Teacher' : 'All Teachers'}`,
    `Subject / Class: ${filters.subjectId ? reportData[0]?.subjectName || 'Selected Subject' : 'All Subjects'} / ${filters.classId ? reportData[0]?.className || 'Selected Class' : 'All Classes'}`,
    `Teachers: ${totals.teachers.size}   Plans: ${totals.plans}   Units: ${totals.units}   Subtopics: ${totals.subtopics}   Tests: ${totals.tests}`,
  ];
  document.save().roundedRect(margin, y, contentWidth, 70, 5).fill('#f3f7fc').restore();
  meta.forEach((text, index) => {
    const column = index % 2;
    const row = Math.floor(index / 2);
    document.font(index === 5 ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5).fillColor(colors.ink)
      .text(text, margin + 10 + column * (contentWidth / 2), y + 9 + row * 15, { width: contentWidth / 2 - 16, lineBreak: false, ellipsis: true });
  });
  y += 80;
  const metricValues = [
    ['Teachers', totals.teachers.size, colors.blue],
    ['Plans Created', totals.plans, colors.green],
    ['Total Units', totals.units, colors.violet],
    ['Total Sub Topics', totals.subtopics, colors.orange],
    ['Total Tests', totals.tests, colors.red],
  ];
  const metricGap = 5;
  const metricWidth = (contentWidth - metricGap * (metricValues.length - 1)) / metricValues.length;
  metricValues.forEach(([label, value, color], index) => {
    const x = margin + index * (metricWidth + metricGap);
    document.save().roundedRect(x, y, metricWidth, 38, 4).fill(color).restore();
    document.font('Helvetica').fontSize(5.8).fillColor('#ffffff').text(label, x + 5, y + 7, { width: metricWidth - 10, lineBreak: false, ellipsis: true });
    document.font('Helvetica-Bold').fontSize(12).fillColor('#ffffff').text(String(value), x + 5, y + 19, { width: metricWidth - 10, lineBreak: false });
  });
  y += 48;

  const reportMetricLabels = req.user.role === 'teacher' ? [
    'Units', 'Sub Topics', 'Tests', 'Target %', 'Plan Period', 'Status', 'Approved By', 'Approved Date',
  ] : {
    summary: ['Units', 'Sub Topics', 'Tests', 'Target %', 'Completion %', 'Status'],
    unit: ['Units', 'Completed Units', 'Sub Topics', 'Completion %', 'Status'],
    subtopic: ['Sub Topics', 'Completed', 'Scored', 'Average Score', 'Completion %'],
    test: ['Tests', 'Prepared', 'Not Prepared', 'Preparation %', 'Target %'],
    performance: ['Completion %', 'DOS Score %', 'Target %', 'Status'],
    scoring: ['Sub Topics', 'Scored', 'Pending Scores', 'DOS Score %', 'Status'],
  }[filters.reportType];
  const reportMetricValues = (item) => {
    if (req.user.role === 'teacher') {
      const status = !item.planId ? 'No Plan' : reviewLabels[item.latestAppealStatus] || 'Not Reviewed';
      return [
        item.unitCount,
        item.subtopicCount,
        item.testCount,
        item.passPercentage ? `${item.passPercentage}%` : '—',
        item.createdAt ? new Date(item.createdAt).toLocaleDateString('en-GB') : '—',
        status,
        item.latestAppealReviewer || '—',
        item.latestAppealReviewedAt ? new Date(item.latestAppealReviewedAt).toLocaleDateString('en-GB') : '—',
      ];
    }
    switch (filters.reportType) {
      case 'unit': return [item.unitCount, item.completedUnits, item.subtopicCount, `${item.completion}%`, item.status];
      case 'subtopic': return [item.subtopicCount, item.completedSubtopics, item.gradedSubtopics, item.subtopicCount ? `${(Number(item.subtopicScoreTotal || 0) / item.subtopicCount).toFixed(1)} / 10` : '—', `${item.completion}%`];
      case 'test': return [item.testCount, item.preparedTests, Math.max(item.testCount - item.preparedTests, 0), item.testCount ? `${Math.round(item.preparedTests / item.testCount * 100)}%` : '—', item.passPercentage ? `${item.passPercentage}%` : '—'];
      case 'performance': return [`${item.completion}%`, `${item.score}%`, item.passPercentage ? `${item.passPercentage}%` : '—', item.status];
      case 'scoring': return [item.subtopicCount, item.gradedSubtopics, Math.max(item.subtopicCount - item.gradedSubtopics, 0), `${item.score}%`, item.gradedSubtopics ? 'Scored' : 'Pending'];
      default: return [item.unitCount, item.subtopicCount, item.testCount, item.passPercentage ? `${item.passPercentage}%` : '—', `${item.completion}%`, item.status];
    }
  };
  const reviewLabels = { approved: 'Approved', pending: 'Under Review', rejected: 'Rejected', no_reclamation: 'Not Reviewed' };
  const fixedTableColumns = req.user.role === 'teacher' ? [
    { label: '#', width: 20 },
    { label: 'Subject', width: 76 },
    { label: 'Class', width: 45 },
  ] : [
    { label: '#', width: 18 },
    { label: 'Teacher Name', width: 88 },
    { label: 'Subject', width: 64 },
    { label: 'Class', width: 36 },
  ];
  const metricColumnWidth = (contentWidth - fixedTableColumns.reduce((sum, column) => sum + column.width, 0)) / reportMetricLabels.length;
  const tableColumns = [
    ...fixedTableColumns,
    ...reportMetricLabels.map((label) => ({ label, width: metricColumnWidth })),
  ];
  const drawTableHeader = () => {
    document.save().rect(margin, y, contentWidth, 24).fill(colors.pale).restore();
    let x = margin;
    tableColumns.forEach((column) => {
      document.font('Helvetica-Bold').fontSize(6.3).fillColor(colors.navy)
        .text(column.label, x + 2, y + 8, { width: column.width - 4, align: 'center', lineBreak: false, ellipsis: true });
      x += column.width;
    });
    y += 24;
  };
  document.font('Helvetica-Bold').fontSize(9).fillColor(colors.ink).text(`${reportLabels[filters.reportType]}  (${reportData.length})`, margin, y);
  y += 17;
  drawTableHeader();
  for (const [index, item] of reportData.entries()) {
    if (y > pageHeight - 62) {
      y = nextPage();
      drawTableHeader();
    }
    const cells = req.user.role === 'teacher'
      ? [String(index + 1), item.subjectName, item.className, ...reportMetricValues(item)]
      : [String(index + 1), item.teacherName, item.subjectName, item.className, ...reportMetricValues(item)];
    document.save().rect(margin, y, contentWidth, 20).fill(index % 2 ? '#ffffff' : '#f7f9fc').restore();
    let x = margin;
    cells.forEach((cell, cellIndex) => {
      const column = tableColumns[cellIndex];
      document.font(cellIndex === 1 ? 'Helvetica-Bold' : 'Helvetica').fontSize(6.2)
        .fillColor(cell === 'Completed' || cell === 'Scored' || cell === 'Approved' ? colors.green : cell === 'Under Review' ? colors.orange : cell === 'Rejected' ? colors.red : colors.ink)
        .text(String(cell ?? '—'), x + 2, y + 7, { width: column.width - 4, align: cellIndex === 1 || cellIndex === 2 ? 'left' : 'center', lineBreak: false, ellipsis: true });
      x += column.width;
    });
    y += 20;
  }

  if (y > pageHeight - 185) y = nextPage();
  y += 14;
  const chartGap = 16;
  const chartWidth = (contentWidth - chartGap) / 2;
  const chartHeight = 128;
  const chartTop = y;
  const drawChartTitle = (title, x) => {
    document.font('Helvetica-Bold').fontSize(8).fillColor(colors.ink).text(title, x, chartTop, { width: chartWidth });
  };
  drawChartTitle('Plan Completion Chart', margin);
  drawChartTitle('Units and Tests Overview', margin + chartWidth + chartGap);
  const teacherChartRows = reportData.filter((item) => item.planId).slice(0, 8);
  const maxCompletion = Math.max(1, ...teacherChartRows.map((item) => item.completion));
  const drawBars = (items, x, barColor, max, valueOf, labelOf, suffix = '') => {
    const baseline = chartTop + 101;
    const slot = chartWidth / Math.max(items.length, 1);
    document.save().moveTo(x, baseline).lineTo(x + chartWidth, baseline).lineWidth(0.6).strokeColor('#cbd5e1').stroke().restore();
    items.forEach((item, index) => {
      const value = Number(valueOf(item)) || 0;
      const barHeight = value ? Math.max(3, value / max * 68) : 0;
      const barX = x + index * slot + Math.max(2, (slot - 13) / 2);
      document.save().fillColor(barColor[index % barColor.length]).rect(barX, baseline - barHeight, 13, barHeight).fill().restore();
      document.font('Helvetica-Bold').fontSize(6).fillColor(colors.ink).text(`${Math.round(value)}${suffix}`, x + index * slot, baseline - barHeight - 10, { width: slot, align: 'center', lineBreak: false });
      document.font('Helvetica').fontSize(5.5).fillColor(colors.muted).text(String(labelOf(item) || '').slice(0, 13), x + index * slot, baseline + 5, { width: slot, align: 'center', lineBreak: false, ellipsis: true });
    });
  };
  drawBars(teacherChartRows, margin, [colors.green, colors.blue, colors.orange, colors.red, colors.violet], maxCompletion, (item) => item.completion, (item) => item.teacherName, '%');
  const subjectMap = new Map();
  reportData.forEach((item) => {
    const row = subjectMap.get(String(item.subjectId)) || { name: item.subjectName, units: 0, subtopics: 0, tests: 0 };
    row.units += item.unitCount;
    row.subtopics += item.subtopicCount;
    row.tests += item.testCount;
    subjectMap.set(String(item.subjectId), row);
  });
  const subjectRows = [...subjectMap.values()].slice(0, 8);
  const maxCount = Math.max(1, ...subjectRows.flatMap((item) => [item.units, item.subtopics, item.tests]));
  const groupedBase = margin + chartWidth + chartGap;
  const groupedSlot = chartWidth / Math.max(subjectRows.length, 1);
  const groupedBaseline = chartTop + 101;
  document.save().moveTo(groupedBase, groupedBaseline).lineTo(groupedBase + chartWidth, groupedBaseline).lineWidth(0.6).strokeColor('#cbd5e1').stroke().restore();
  subjectRows.forEach((item, index) => {
    const values = [item.units, item.subtopics, item.tests];
    const colorsByType = [colors.blue, colors.green, colors.orange];
    values.forEach((value, barIndex) => {
      const barHeight = value ? Math.max(3, value / maxCount * 68) : 0;
      const barX = groupedBase + index * groupedSlot + Math.max(1, (groupedSlot - 27) / 2) + barIndex * 9;
      document.save().fillColor(colorsByType[barIndex]).rect(barX, groupedBaseline - barHeight, 7, barHeight).fill().restore();
    });
    document.font('Helvetica').fontSize(5.5).fillColor(colors.muted).text(String(item.name || '').slice(0, 13), groupedBase + index * groupedSlot, groupedBaseline + 5, { width: groupedSlot, align: 'center', lineBreak: false, ellipsis: true });
  });
  y = chartTop + chartHeight;
  if (y > pageHeight - 60) y = nextPage();
  drawFooter();
  document.end();
});

app.post('/api/teacher/plans', requireAuth, authorize('teacher'), async (req, res) => {
  const classId = Number(req.body?.classId);
  const subjectId = Number(req.body?.subjectId);
  const passPercentage = Number(req.body?.passPercentage);
  const units = req.body?.units;
  const guidelinesTitle = String(req.body?.guidelinesTitle || '').trim();
  const guidelines = String(req.body?.guidelines || '').trim();
  const invalidDateRange = (start, end) => {
    const startTime = start ? Date.parse(start) : null;
    const endTime = end ? Date.parse(end) : null;
    return (start && Number.isNaN(startTime)) || (end && Number.isNaN(endTime)) || (start && end && startTime > endTime);
  };
  if (!Number.isInteger(classId) || !Number.isInteger(subjectId)
    || !Number.isInteger(passPercentage) || passPercentage < 1 || passPercentage > 100
    || !Array.isArray(units) || units.length < 1 || units.length > 50
    || units.some((unit) => !String(unit?.title || '').trim()
      || String(unit.title).trim().length > 180 || !isValidTeacherPlanUnitImage(unit.imageUrl) || invalidDateRange(unit.startsOn, unit.endsOn)
      || !Array.isArray(unit.subtopics) || unit.subtopics.some((item) => !String(item?.title || '').trim() || String(item.title).trim().length > 180)
      || unit.subtopics.length > 100
      || !Array.isArray(unit.tests) || unit.tests.length > 20
      || unit.tests.some((item) => !String(item?.title || '').trim() || String(item.title).trim().length > 180 || invalidDateRange(item.startsAt, item.endsAt)))) {
    return res.status(400).json({ error: 'Choose a valid class, subject, pass percentage, and at least one complete unit.' });
  }
  const [assignments] = await pool.query(`
    SELECT c.academic_year AS academicYear
    FROM teacher_assignments ta JOIN classes c ON c.id = ta.class_id
    WHERE ta.teacher_id = ? AND ta.class_id = ? AND ta.subject_id = ?
  `, [req.user.sub, classId, subjectId]);
  if (!assignments.length) return res.status(403).json({ error: 'You can only plan subjects assigned to you.' });

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [created] = await connection.query(
      'INSERT INTO teacher_plans (teacher_id, class_id, subject_id, academic_year, pass_percentage, guidelines_title, guidelines) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [req.user.sub, classId, subjectId, assignments[0].academicYear, passPercentage, guidelinesTitle || null, guidelines || null],
    );
    for (const [unitIndex, unit] of units.entries()) {
      const [unitResult] = await connection.query(
        'INSERT INTO teacher_plan_units (plan_id, title, image_url, starts_on, ends_on, unit_order) VALUES (?, ?, ?, ?, ?, ?)',
        [created.insertId, String(unit.title).trim(), unit.imageUrl || null, unit.startsOn || null, unit.endsOn || null, unitIndex + 1],
      );
      for (const [subtopicIndex, subtopic] of unit.subtopics.entries()) {
        await connection.query(
          'INSERT INTO teacher_plan_subtopics (unit_id, title, subtopic_order) VALUES (?, ?, ?)',
          [unitResult.insertId, String(subtopic.title).trim(), subtopicIndex + 1],
        );
      }
      for (const [testIndex, test] of unit.tests.entries()) {
        await connection.query(
          'INSERT INTO teacher_plan_tests (unit_id, title, starts_at, ends_at, test_order) VALUES (?, ?, ?, ?, ?)',
          [unitResult.insertId, String(test.title).trim(), test.startsAt || null, test.endsAt || null, testIndex + 1],
        );
      }
    }
    await connection.commit();
    res.status(201).json({ id: created.insertId, message: 'Teacher plan created.' });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY' || error.code === '23505') {
      return res.status(409).json({ error: 'A plan already exists for this class, subject, and academic year.' });
    }
    throw error;
  } finally {
    connection.release();
  }
});

app.get('/api/teacher/plans/:id', requireAuth, authorize('teacher', 'school_admin', 'dos', 'school_director'), async (req, res) => {
  const planId = Number(req.params.id);
  if (!Number.isInteger(planId)) return res.status(400).json({ error: 'A valid plan id is required.' });
  const [plans] = await pool.query(`
    SELECT p.id, p.teacher_id AS teacherId, p.class_id AS classId, p.subject_id AS subjectId,
      p.academic_year AS academicYear, p.pass_percentage AS passPercentage,
      p.created_at AS createdAt,
      p.guidelines_title AS guidelinesTitle, p.guidelines,
      c.name AS className, s.name AS subjectName, u.full_name AS teacherName
    FROM teacher_plans p
    JOIN classes c ON c.id = p.class_id
    JOIN subjects s ON s.id = p.subject_id
    JOIN users u ON u.id = p.teacher_id
    WHERE p.id = ?
  `, [planId]);
  const plan = plans[0];
  if (!plan) return res.status(404).json({ error: 'Teacher plan not found.' });
  if (req.user.role === 'teacher' && Number(plan.teacherId) !== Number(req.user.sub)) {
    return res.status(403).json({ error: 'You can only access your own plans.' });
  }
  const [units] = await pool.query(
    'SELECT id, title, image_url AS imageUrl, starts_on AS startsOn, ends_on AS endsOn, completed_at AS completedAt, created_at AS createdAt, unit_order AS unitOrder FROM teacher_plan_units WHERE plan_id = ? ORDER BY unit_order',
    [planId],
  );
  for (const unit of units) {
    const [subtopics] = await pool.query(
      'SELECT st.id, st.title, st.completed_at AS completedAt, st.score, st.score_note AS scoreNote, st.scored_by AS scoredBy, scorer.full_name AS scoredByName, st.scored_at AS scoredAt, st.subtopic_order AS subtopicOrder FROM teacher_plan_subtopics st LEFT JOIN users scorer ON scorer.id = st.scored_by WHERE st.unit_id = ? ORDER BY st.subtopic_order',
      [unit.id],
    );
    const [tests] = await pool.query(
      'SELECT pt.id, pt.test_id AS testId, pt.title, pt.starts_at AS startsAt, pt.ends_at AS endsAt, pt.delivery_mode AS deliveryMode, pt.created_at AS createdAt, pt.test_order AS testOrder, t.is_draft AS isDraft, t.is_published AS isPublished FROM teacher_plan_tests pt LEFT JOIN tests t ON t.id = pt.test_id WHERE pt.unit_id = ? ORDER BY pt.test_order',
      [unit.id],
    );
    unit.subtopics = subtopics;
    unit.tests = tests;
  }
  const [appeals] = await pool.query(
    'SELECT id, unit_id AS unitId, subtopic_id AS subtopicId, title, reason, status, review_note AS reviewNote, reviewed_at AS reviewedAt, created_at AS createdAt FROM teacher_plan_appeals WHERE plan_id = ? ORDER BY created_at DESC',
    [planId],
  );
  plan.units = units;
  plan.appeals = appeals;
  res.json({ plan });
});

app.patch('/api/teacher/plans/:id', requireAuth, authorize('teacher'), async (req, res) => {
  const planId = Number(req.params.id);
  const passPercentage = Number(req.body?.passPercentage);
  const guidelinesTitle = String(req.body?.guidelinesTitle || '').trim();
  const guidelines = String(req.body?.guidelines || '').trim();
  if (!Number.isInteger(planId) || !Number.isInteger(passPercentage)
    || passPercentage < 1 || passPercentage > 100 || guidelinesTitle.length > 180) {
    return res.status(400).json({ error: 'Enter a valid pass percentage and strategy title.' });
  }
  const [result] = await pool.query(
    'UPDATE teacher_plans SET pass_percentage = ?, guidelines_title = ?, guidelines = ?, updated_at = NOW() WHERE id = ? AND teacher_id = ?',
    [passPercentage, guidelinesTitle || null, guidelines || null, planId, req.user.sub],
  );
  if (!result.affectedRows) return res.status(404).json({ error: 'Teacher plan not found.' });
  res.json({ message: 'Teacher plan updated.' });
});

app.put('/api/teacher/plans/:id', requireAuth, authorize('teacher'), async (req, res) => {
  const planId = Number(req.params.id);
  const passPercentage = Number(req.body?.passPercentage);
  const units = req.body?.units;
  const guidelinesTitle = String(req.body?.guidelinesTitle || '').trim();
  const guidelines = String(req.body?.guidelines || '').trim();
  const invalidDateRange = (start, end) => {
    const startTime = start ? Date.parse(start) : null;
    const endTime = end ? Date.parse(end) : null;
    return (start && Number.isNaN(startTime)) || (end && Number.isNaN(endTime)) || (start && end && startTime > endTime);
  };
  if (!Number.isInteger(planId) || !Number.isInteger(passPercentage) || passPercentage < 1 || passPercentage > 100
    || guidelinesTitle.length > 180 || !Array.isArray(units) || units.length < 1 || units.length > 50
    || units.some((unit) => !String(unit?.title || '').trim()
      || String(unit.title).trim().length > 180 || !isValidTeacherPlanUnitImage(unit.imageUrl) || invalidDateRange(unit.startsOn, unit.endsOn)
      || !Array.isArray(unit.subtopics) || unit.subtopics.some((item) => !String(item?.title || '').trim() || String(item.title).trim().length > 180)
      || unit.subtopics.length > 100
      || !Array.isArray(unit.tests) || unit.tests.length > 20
      || unit.tests.some((item) => !String(item?.title || '').trim() || String(item.title).trim().length > 180 || invalidDateRange(item.startsAt, item.endsAt)))) {
    return res.status(400).json({ error: 'Enter a valid plan, pass percentage, and complete units.' });
  }
  const [plans] = await pool.query('SELECT id FROM teacher_plans WHERE id = ? AND teacher_id = ?', [planId, req.user.sub]);
  if (!plans.length) return res.status(404).json({ error: 'Teacher plan not found.' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query(
      'UPDATE teacher_plans SET pass_percentage = ?, guidelines_title = ?, guidelines = ?, updated_at = NOW() WHERE id = ? AND teacher_id = ?',
      [passPercentage, guidelinesTitle || null, guidelines || null, planId, req.user.sub],
    );
    const unitIds = [];
    for (const [unitIndex, unit] of units.entries()) {
      let unitId = Number(unit.id) || null;
      if (unitId) {
        const [owned] = await connection.query('SELECT id FROM teacher_plan_units WHERE id = ? AND plan_id = ?', [unitId, planId]);
        if (!owned.length) throw Object.assign(new Error('One of the units is not part of this plan.'), { statusCode: 400 });
        await connection.query(
          'UPDATE teacher_plan_units SET title = ?, image_url = ?, starts_on = ?, ends_on = ?, unit_order = ? WHERE id = ? AND plan_id = ?',
          [String(unit.title).trim(), unit.imageUrl || null, unit.startsOn || null, unit.endsOn || null, unitIndex + 1, unitId, planId],
        );
      } else {
        const [created] = await connection.query(
          'INSERT INTO teacher_plan_units (plan_id, title, image_url, starts_on, ends_on, unit_order) VALUES (?, ?, ?, ?, ?, ?)',
          [planId, String(unit.title).trim(), unit.imageUrl || null, unit.startsOn || null, unit.endsOn || null, unitIndex + 1],
        );
        unitId = created.insertId;
      }
      unitIds.push(unitId);
      const subtopicIds = [];
      for (const [subtopicIndex, subtopic] of unit.subtopics.entries()) {
        let subtopicId = Number(subtopic.id) || null;
        if (subtopicId) {
          const [owned] = await connection.query('SELECT id FROM teacher_plan_subtopics WHERE id = ? AND unit_id = ?', [subtopicId, unitId]);
          if (!owned.length) throw Object.assign(new Error('One of the subtopics is not part of this unit.'), { statusCode: 400 });
          await connection.query(
            'UPDATE teacher_plan_subtopics SET title = ?, subtopic_order = ? WHERE id = ? AND unit_id = ?',
            [String(subtopic.title).trim(), subtopicIndex + 1, subtopicId, unitId],
          );
        } else {
          const [created] = await connection.query(
            'INSERT INTO teacher_plan_subtopics (unit_id, title, subtopic_order) VALUES (?, ?, ?)',
            [unitId, String(subtopic.title).trim(), subtopicIndex + 1],
          );
          subtopicId = created.insertId;
        }
        subtopicIds.push(subtopicId);
      }
      const [existingSubtopics] = await connection.query(
        'SELECT id, scored_at AS scoredAt FROM teacher_plan_subtopics WHERE unit_id = ?',
        [unitId],
      );
      for (const item of existingSubtopics.filter((entry) => !subtopicIds.includes(Number(entry.id)))) {
        const [[appeal]] = await connection.query('SELECT COUNT(*) AS total FROM teacher_plan_appeals WHERE subtopic_id = ?', [item.id]);
        if (item.scoredAt || Number(appeal.total)) throw Object.assign(new Error('A scored or appealed subtopic cannot be removed.'), { statusCode: 409 });
        await connection.query('DELETE FROM teacher_plan_subtopics WHERE id = ?', [item.id]);
      }

      const testIds = [];
      for (const [testIndex, test] of unit.tests.entries()) {
        let plannedTestId = Number(test.id) || null;
        if (plannedTestId) {
          const [owned] = await connection.query('SELECT id FROM teacher_plan_tests WHERE id = ? AND unit_id = ?', [plannedTestId, unitId]);
          if (!owned.length) throw Object.assign(new Error('One of the tests is not part of this unit.'), { statusCode: 400 });
          await connection.query(
            'UPDATE teacher_plan_tests SET title = ?, starts_at = ?, ends_at = ?, test_order = ? WHERE id = ? AND unit_id = ?',
            [String(test.title).trim(), test.startsAt || null, test.endsAt || null, testIndex + 1, plannedTestId, unitId],
          );
          if (test.testId) {
            await connection.query(
              'UPDATE tests SET starts_at = ?, ends_at = ? WHERE id = ? AND teacher_id = ?',
              [test.startsAt || null, test.endsAt || null, test.testId, req.user.sub],
            );
          }
        } else {
          const [created] = await connection.query(
            'INSERT INTO teacher_plan_tests (unit_id, title, starts_at, ends_at, test_order) VALUES (?, ?, ?, ?, ?)',
            [unitId, String(test.title).trim(), test.startsAt || null, test.endsAt || null, testIndex + 1],
          );
          plannedTestId = created.insertId;
        }
        testIds.push(plannedTestId);
      }
      const [existingTests] = await connection.query('SELECT id FROM teacher_plan_tests WHERE unit_id = ?', [unitId]);
      for (const item of existingTests.filter((entry) => !testIds.includes(Number(entry.id)))) {
        await connection.query('DELETE FROM teacher_plan_tests WHERE id = ?', [item.id]);
      }
    }
    const [existingUnits] = await connection.query('SELECT id FROM teacher_plan_units WHERE plan_id = ?', [planId]);
    for (const item of existingUnits.filter((entry) => !unitIds.includes(Number(entry.id)))) {
      const [[graded]] = await connection.query(
        'SELECT COUNT(*) AS total FROM teacher_plan_subtopics WHERE unit_id = ? AND scored_at IS NOT NULL',
        [item.id],
      );
      const [[appealed]] = await connection.query('SELECT COUNT(*) AS total FROM teacher_plan_appeals WHERE unit_id = ?', [item.id]);
      if (Number(graded.total) || Number(appealed.total)) throw Object.assign(new Error('A unit with scored or appealed subtopics cannot be removed.'), { statusCode: 409 });
      await connection.query('DELETE FROM teacher_plan_units WHERE id = ?', [item.id]);
    }
    await connection.commit();
    res.json({ message: 'Teacher plan updated.' });
  } catch (error) {
    await connection.rollback();
    if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
    throw error;
  } finally {
    connection.release();
  }
});

app.get('/api/teacher/plans/:id/pdf', requireAuth, authorize('teacher', 'dos', 'school_admin', 'school_director'), async (req, res) => {
  const planId = Number(req.params.id);
  if (!Number.isInteger(planId)) return res.status(400).json({ error: 'A valid plan id is required.' });
  const [plans] = await pool.query(`
    SELECT p.id, p.teacher_id AS teacherId, p.academic_year AS academicYear,
      p.pass_percentage AS passPercentage, p.guidelines_title AS guidelinesTitle,
      p.guidelines, p.created_at AS createdAt, c.name AS className, s.name AS subjectName,
      u.full_name AS teacherName, sc.school_name AS schoolName, sc.logo_url AS schoolLogo,
      sc.address AS schoolAddress, sc.phone AS schoolPhone, sc.email AS schoolEmail,
      (SELECT a.status FROM teacher_plan_appeals a WHERE a.plan_id = p.id ORDER BY a.created_at DESC, a.id DESC LIMIT 1) AS reviewStatus,
      (SELECT reviewer.full_name FROM teacher_plan_appeals a
        LEFT JOIN users reviewer ON reviewer.id = a.reviewed_by
        WHERE a.plan_id = p.id ORDER BY a.created_at DESC, a.id DESC LIMIT 1) AS reviewedBy,
      (SELECT a.reviewed_at FROM teacher_plan_appeals a WHERE a.plan_id = p.id ORDER BY a.created_at DESC, a.id DESC LIMIT 1) AS reviewedAt
    FROM teacher_plans p
    JOIN classes c ON c.id = p.class_id
    JOIN subjects s ON s.id = p.subject_id
    JOIN users u ON u.id = p.teacher_id
    LEFT JOIN schools sc ON sc.id = u.school_id
    WHERE p.id = ?
  `, [planId]);
  const plan = plans[0];
  if (!plan) return res.status(404).json({ error: 'Teacher plan not found.' });
  if (req.user.role === 'teacher' && Number(plan.teacherId) !== Number(req.user.sub)) {
    return res.status(403).json({ error: 'You can only download your own plans.' });
  }
  const [units] = await pool.query(
    'SELECT id, title, starts_on AS startsOn, ends_on AS endsOn FROM teacher_plan_units WHERE plan_id = ? ORDER BY unit_order',
    [planId],
  );
  for (const unit of units) {
    const [subtopics] = await pool.query('SELECT title FROM teacher_plan_subtopics WHERE unit_id = ? ORDER BY subtopic_order', [unit.id]);
    const [tests] = await pool.query('SELECT test_id AS testId, title, starts_at AS startsAt, ends_at AS endsAt FROM teacher_plan_tests WHERE unit_id = ? ORDER BY test_order', [unit.id]);
    unit.subtopics = subtopics;
    unit.tests = tests;
  }
  const logoFilename = String(plan.schoolLogo || '').split('/').pop();
  if (logoFilename && /^[a-f0-9-]+\.(?:png|jpg|webp)$/i.test(logoFilename)) {
    const logoPath = path.join(schoolUploadDirectory, logoFilename);
    if (fs.existsSync(logoPath)) {
      const logoBuffer = await sharp(logoPath, { limitInputPixels: 20_000_000 }).png().toBuffer();
      plan.schoolLogoBuffer = logoBuffer;
    }
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="teacher-plan-report-${planId}.pdf"`);
  const document = new PDFDocument({
    size: 'A4',
    margin: 42,
    info: { Title: `${plan.schoolName || 'School'} Teacher Plan Report`, Author: plan.teacherName || 'Teacher' },
  });
  document.pipe(res);
  const pageWidth = document.page.width;
  const pageHeight = document.page.height;
  const margin = 42;
  const contentWidth = pageWidth - margin * 2;
  const colors = { navy: '#102d63', teal: '#1769e8', light: '#e9f2ff', muted: '#64748b', line: '#dbe4e8', ink: '#17233f', green: '#16a36a' };
  const reviewLabels = { approved: 'Approved', pending: 'Under Review', rejected: 'Rejected', no_reclamation: 'Not Reviewed' };
  const reviewStatus = plan.reviewStatus || 'no_reclamation';
  const reviewColor = reviewStatus === 'approved' ? colors.green : reviewStatus === 'pending' ? '#f59e0b' : reviewStatus === 'rejected' ? '#f04452' : '#64748b';
  let contentY = 0;
  let pageNumber = 0;
  const drawPageHeader = () => {
    pageNumber += 1;
    document.save().rect(0, 0, pageWidth, 82).fill('#f8fafc').restore();
    document.save().rect(0, 79, pageWidth, 3).fill(colors.green).restore();
    if (plan.schoolLogoBuffer) {
      document.image(plan.schoolLogoBuffer, margin, 17, { fit: [48, 48] });
    } else {
      document.save().circle(margin + 24, 41, 23).fill(colors.navy).restore();
      document.font('Helvetica-Bold').fontSize(12).fillColor('#ffffff')
        .text(String(plan.schoolName || 'S').trim().slice(0, 2).toUpperCase(), margin + 2, 34, { width: 44, align: 'center', lineBreak: false });
    }
    document.font('Helvetica-Bold').fontSize(12).fillColor(colors.navy)
      .text(String(plan.schoolName || 'School'), margin + 60, 22, { width: contentWidth - 60, lineBreak: false, ellipsis: true });
    if (plan.schoolAddress || plan.schoolPhone || plan.schoolEmail) {
      const contact = [plan.schoolAddress, plan.schoolPhone, plan.schoolEmail].filter(Boolean).join('  |  ');
      document.font('Helvetica').fontSize(7).fillColor(colors.muted)
        .text(contact, margin + 60, 41, { width: contentWidth - 60, lineBreak: false, ellipsis: true });
    }
    document.font('Helvetica-Bold').fontSize(8).fillColor(colors.teal)
      .text(`TEACHER PLAN REPORT  ·  PAGE ${pageNumber}`, margin + 60, 59, { width: contentWidth - 60, characterSpacing: 0.5 });
    contentY = 98;
  };
  const drawFooter = () => {
    document.save().rect(0, pageHeight - 31, pageWidth, 3).fill(colors.green).rect(0, pageHeight - 28, pageWidth, 28).fill(colors.navy).restore();
    document.font('Helvetica-Bold').fontSize(7).fillColor('#ffffff')
      .text(`${plan.schoolName || 'School'}  ·  Discipline | Knowledge | Bright Future`, margin, pageHeight - 18, { width: contentWidth, lineBreak: false, ellipsis: true });
  };
  const startNewPage = () => {
    drawFooter();
    document.addPage();
    drawPageHeader();
  };
  const ensureSpace = (height) => {
    if (contentY + height > pageHeight - 52) startNewPage();
  };
  const drawSectionTitle = (title) => {
    ensureSpace(32);
    document.save().roundedRect(margin, contentY, contentWidth, 23, 5).fill(colors.navy).restore();
    document.font('Helvetica-Bold').fontSize(9).fillColor('#ffffff')
      .text(title, margin + 10, contentY + 7, { width: contentWidth - 20, lineBreak: false, ellipsis: true });
    contentY += 31;
  };
  function formatDate(value) {
    if (!value) return 'Not set';
    const text = String(value);
    if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
      const [year, month, day] = text.slice(0, 10).split('-');
      return `${day}/${month}/${year}`;
    }
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? text : date.toLocaleDateString('en-GB');
  }
  const formatDateTime = (value) => {
    if (!value) return 'Not set';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });
  };

  drawPageHeader();
  document.save().roundedRect(margin, contentY, contentWidth, 25, 5).fill(colors.navy).restore();
  document.font('Helvetica-Bold').fontSize(12).fillColor('#ffffff')
    .text('TEACHER PLAN REPORT', margin + 10, contentY + 7, { width: contentWidth - 120, lineBreak: false });
  document.save().roundedRect(pageWidth - margin - 106, contentY + 4, 96, 17, 4).fill(reviewColor).restore();
  document.font('Helvetica-Bold').fontSize(7).fillColor('#ffffff')
    .text(reviewLabels[reviewStatus], pageWidth - margin - 102, contentY + 9, { width: 88, align: 'center', lineBreak: false, ellipsis: true });
  contentY += 31;
  const metaHeight = 104;
  document.save().roundedRect(margin, contentY, contentWidth, metaHeight, 7).fill('#f3f8fa').restore();
  document.save().roundedRect(margin, contentY, 4, metaHeight, 2).fill(colors.green).restore();
  const metaItems = [
    ['ACADEMIC YEAR', plan.academicYear],
    ['TEACHER NAME', plan.teacherName],
    ['SUBJECT', plan.subjectName],
    ['CLASS', plan.className],
    ['UNITS / SUB TOPICS / TESTS', `${units.length} / ${units.reduce((total, unit) => total + unit.subtopics.length, 0)} / ${units.reduce((total, unit) => total + unit.tests.length, 0)}`],
    ['TARGET PERCENTAGE', `${plan.passPercentage}%`],
    ['PLAN CREATED', formatDate(plan.createdAt)],
    ['RECLAMATION STATUS', reviewLabels[reviewStatus]],
    ['REVIEWED BY', plan.reviewedBy || 'Not reviewed'],
    ['REVIEW DATE', formatDate(plan.reviewedAt)],
  ];
  const metaColumnWidth = (contentWidth - 28) / 2;
  metaItems.forEach(([label, value], index) => {
    const column = index % 2;
    const row = Math.floor(index / 2);
    const x = margin + 14 + column * metaColumnWidth;
    const y = contentY + 8 + row * 19;
    document.font('Helvetica-Bold').fontSize(5.8).fillColor(colors.muted).text(label, x, y, { width: metaColumnWidth - 12, lineBreak: false, ellipsis: true });
    document.font('Helvetica-Bold').fontSize(7.5).fillColor(colors.ink).text(String(value || 'Not set'), x, y + 8, { width: metaColumnWidth - 12, lineBreak: false, ellipsis: true });
  });
  contentY += metaHeight + 12;

  const drawTableHeader = (columns) => {
    ensureSpace(28);
    let x = margin;
    document.save().rect(margin, contentY, contentWidth, 23).fill(colors.light).restore();
    for (const column of columns) {
      document.font('Helvetica-Bold').fontSize(7).fillColor(colors.teal).text(column.label, x + 5, contentY + 8, { width: column.width - 10 });
      x += column.width;
    }
    contentY += 23;
  };
  const drawTableRow = (columns, values, index) => {
    const rowHeight = Math.max(27, ...values.map((value, columnIndex) => value
      ? document.heightOfString(value, { width: columns[columnIndex].width - 12, fontSize: 7.2, lineGap: 1.5 }) + 12
      : 0));
    ensureSpace(rowHeight + 23);
    if (contentY === 98) drawTableHeader(columns);
    document.save().rect(margin, contentY, contentWidth, rowHeight).fill(index % 2 ? '#ffffff' : '#f8fafb').restore();
    let x = margin;
    values.forEach((value, columnIndex) => {
      if (value) {
        document.font(columnIndex === 0 ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.2)
          .fillColor(columnIndex === 0 ? colors.ink : '#475569')
          .text(value, x + 6, contentY + 6, { width: columns[columnIndex].width - 12, lineGap: 1.5 });
      }
      x += columns[columnIndex].width;
    });
    document.save().moveTo(margin, contentY + rowHeight).lineTo(margin + contentWidth, contentY + rowHeight).lineWidth(0.4).strokeColor(colors.line).stroke().restore();
    contentY += rowHeight;
  };

  drawSectionTitle('1. UNITS, SUB TOPICS AND TESTS');
  const unitColumns = [
    { label: '# / UNIT (TOPIC)', width: 132 },
    { label: 'START / END DATE', width: 92 },
    { label: 'SUB TOPICS', width: 155 },
    { label: 'TESTS', width: 48 },
    { label: 'TARGET %', width: contentWidth - 427 },
  ];
  drawTableHeader(unitColumns);
  if (!units.length) {
    drawTableRow(unitColumns, ['—', '—', 'No units have been added to this plan.', '0', `${plan.passPercentage}%`], 0);
  }
  for (const [index, unit] of units.entries()) {
    const subtopicText = unit.subtopics.length
      ? `(${unit.subtopics.length})\n${unit.subtopics.map((item, itemIndex) => `${itemIndex + 1}. ${item.title}`).join('\n')}`
      : 'No subtopics';
    drawTableRow(unitColumns, [
      `${index + 1}. ${unit.title}`,
      `${formatDate(unit.startsOn)}\n${formatDate(unit.endsOn)}`,
      subtopicText,
      String(unit.tests.length),
      `${plan.passPercentage}%`,
    ], index);
  }

  contentY += 12;
  drawSectionTitle('2. TEST SCHEDULE');
  const testColumns = [
    { label: '#', width: 24 },
    { label: 'TEST NAME', width: 140 },
    { label: 'UNIT', width: 100 },
    { label: 'TEST DATE', width: 90 },
    { label: 'EXPIRES', width: 90 },
    { label: 'ASSESSMENT', width: contentWidth - 444 },
  ];
  drawTableHeader(testColumns);
  const scheduledTests = units.flatMap((unit) => unit.tests.map((test) => ({ ...test, unitTitle: unit.title })));
  if (!scheduledTests.length) {
    drawTableRow(testColumns, ['—', 'No tests scheduled', '—', '—', '—', '—'], 0);
  }
  for (const [index, test] of scheduledTests.entries()) {
    drawTableRow(testColumns, [
      String(index + 1),
      test.title,
      test.unitTitle,
      formatDateTime(test.startsAt),
      formatDateTime(test.endsAt),
      test.testId ? 'Linked' : 'Plan only',
    ], index);
  }

  if (plan.guidelinesTitle || plan.guidelines) {
    contentY += 12;
    drawSectionTitle(`3. TEACHING STRATEGIES${plan.guidelinesTitle ? ` - ${plan.guidelinesTitle}` : ''}`);
    const strategies = String(plan.guidelines || '').split('\n').map((item) => item.trim()).filter(Boolean);
    for (const [index, strategy] of strategies.entries()) {
      const text = `${index + 1}. ${strategy}`;
      const height = document.heightOfString(text, { width: contentWidth - 24, fontSize: 8.5, lineGap: 2 }) + 12;
      ensureSpace(height);
      document.save().roundedRect(margin, contentY, contentWidth, height, 4).fill(index % 2 ? '#ffffff' : '#f8fafb').restore();
      document.font('Helvetica').fontSize(8.5).fillColor(colors.ink).text(text, margin + 10, contentY + 6, { width: contentWidth - 20, lineGap: 2 });
      contentY += height + 3;
    }
  }

  contentY += 12;
  ensureSpace(150);
  drawSectionTitle('4. TARGET PERCENTAGE AND SIGNATURE');
  document.save().roundedRect(margin, contentY, contentWidth, 42, 6).fill('#f3f8fa').restore();
  document.font('Helvetica-Bold').fontSize(8).fillColor(colors.ink)
    .text('EXPECTED PASS PERCENTAGE', margin + 12, contentY + 9, { width: contentWidth - 100 });
  document.font('Helvetica-Bold').fontSize(14).fillColor(colors.green)
    .text(`${plan.passPercentage}%`, pageWidth - margin - 74, contentY + 12, { width: 60, align: 'right' });
  contentY += 55;
  document.font('Helvetica').fontSize(8).fillColor(colors.ink)
    .text(`Teacher signature: ${plan.teacherName}`, margin, contentY, { width: contentWidth * 0.62 });
  document.save().moveTo(margin, contentY + 25).lineTo(margin + contentWidth * 0.58, contentY + 25).lineWidth(0.7).strokeColor(colors.line).stroke().restore();
  document.font('Helvetica').fontSize(7).fillColor(colors.muted)
    .text(`Generated ${new Date().toLocaleDateString('en-GB')}`, margin + contentWidth * 0.66, contentY + 8, { width: contentWidth * 0.34, align: 'right' });
  drawFooter();
  document.end();
});

app.patch('/api/teacher/plan-subtopics/:id/completion', requireAuth, authorize('teacher'), async (req, res) => {
  const subtopicId = Number(req.params.id);
  if (!Number.isInteger(subtopicId) || typeof req.body?.completed !== 'boolean') {
    return res.status(400).json({ error: 'A valid subtopic and completion status are required.' });
  }
  const [rows] = await pool.query(`
    SELECT p.teacher_id AS teacherId FROM teacher_plan_subtopics st
    JOIN teacher_plan_units un ON un.id = st.unit_id
    JOIN teacher_plans p ON p.id = un.plan_id
    WHERE st.id = ?
  `, [subtopicId]);
  if (!rows[0]) return res.status(404).json({ error: 'Subtopic not found.' });
  if (Number(rows[0].teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only update your own plan.' });
  await pool.query('UPDATE teacher_plan_subtopics SET completed_at = ? WHERE id = ?', [req.body.completed ? new Date() : null, subtopicId]);
  res.json({ message: 'Subtopic progress updated.' });
});

app.patch('/api/teacher/plan-subtopics/:id/score', requireAuth, authorize('dos', 'school_admin', 'school_director'), async (req, res) => {
  const subtopicId = Number(req.params.id);
  const score = Number(req.body?.score);
  const note = String(req.body?.note || '').trim();
  if (!Number.isInteger(subtopicId) || !Number.isFinite(score) || score < 0 || score > 10) {
    return res.status(400).json({ error: 'Enter a valid subtopic score between 0 and 10.' });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query(`
      SELECT st.id, st.completed_at AS completedAt, un.plan_id AS planId, p.school_id AS schoolId
      FROM teacher_plan_subtopics st
      JOIN teacher_plan_units un ON un.id = st.unit_id
      JOIN teacher_plans p ON p.id = un.plan_id
      WHERE st.id = ?
      FOR UPDATE
    `, [subtopicId]);
    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({ error: 'Subtopic not found.' });
    }
    if (!rows[0].completedAt) {
      await connection.rollback();
      return res.status(409).json({ error: 'A subtopic must be marked complete before it can be scored.' });
    }
    const scoredAt = new Date();
    await connection.query(
      'INSERT INTO teacher_plan_score_history (school_id, plan_id, subtopic_id, score, score_note, scored_by, scored_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [rows[0].schoolId, rows[0].planId, subtopicId, score, note || null, req.user.sub, scoredAt],
    );
    await connection.query(
      'UPDATE teacher_plan_subtopics SET score = ?, score_note = ?, scored_by = ?, scored_at = ? WHERE id = ?',
      [score, note || null, req.user.sub, scoredAt, subtopicId],
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.json({ message: 'Subtopic score saved.' });
});

app.get('/api/teacher/plans/:id/score-history', requireAuth, authorize('teacher', 'dos', 'school_admin', 'school_director'), async (req, res) => {
  const planId = Number(req.params.id);
  if (!Number.isInteger(planId)) return res.status(400).json({ error: 'A valid teacher plan id is required.' });
  const [plans] = await pool.query('SELECT teacher_id AS teacherId, school_id AS schoolId FROM teacher_plans WHERE id = ?', [planId]);
  const plan = plans[0];
  if (!plan) return res.status(404).json({ error: 'Teacher plan not found.' });
  if (req.user.role === 'teacher' && Number(plan.teacherId) !== Number(req.user.sub)) {
    return res.status(403).json({ error: 'You can only view score history for your own plans.' });
  }
  if (req.user.role !== 'teacher' && !isPlatformAdminRole(req.user.role)
    && Number(plan.schoolId) !== Number(getEffectiveSchoolId(req.user))) {
    return res.status(403).json({ error: 'You can only view score history for plans from your school.' });
  }
  const [history] = await pool.query(`
    SELECT h.id, h.plan_id AS planId, h.subtopic_id AS subtopicId,
      h.score, h.score_note AS scoreNote, h.scored_at AS scoredAt,
      reviewer.full_name AS scoredByName, un.title AS unitTitle, st.title AS subtopicTitle
    FROM teacher_plan_score_history h
    LEFT JOIN users reviewer ON reviewer.id = h.scored_by
    LEFT JOIN teacher_plan_subtopics st ON st.id = h.subtopic_id
    LEFT JOIN teacher_plan_units un ON un.id = st.unit_id
    WHERE h.plan_id = ?
    ORDER BY h.scored_at DESC, h.id DESC
  `, [planId]);
  res.json({ history });
});

app.get('/api/teacher/plans/:id/scoring-report.pdf', requireAuth, authorize('dos', 'school_admin', 'school_director'), async (req, res) => {
  const planId = Number(req.params.id);
  if (!Number.isInteger(planId)) return res.status(400).json({ error: 'A valid teacher plan id is required.' });
  const [plans] = await pool.query(`
    SELECT p.id, p.teacher_id AS teacherId, p.class_id AS classId,
      p.subject_id AS subjectId, p.academic_year AS academicYear,
      p.pass_percentage AS passPercentage, p.school_id AS schoolId,
      c.name AS className, s.name AS subjectName, u.full_name AS teacherName
    FROM teacher_plans p
    JOIN classes c ON c.id = p.class_id
    JOIN subjects s ON s.id = p.subject_id
    JOIN users u ON u.id = p.teacher_id
    WHERE p.id = ?
  `, [planId]);
  const plan = plans[0];
  if (!plan) return res.status(404).json({ error: 'Teacher plan not found.' });
  if (!isPlatformAdminRole(req.user.role) && !await userHasSchoolAccess(req.user, plan.schoolId)) {
    return res.status(403).json({ error: 'You can only download reports for plans from your school.' });
  }
  const [units] = await pool.query(`
    SELECT un.id, un.title, un.ends_on AS endsOn
    FROM teacher_plan_units un WHERE un.plan_id = ? ORDER BY un.unit_order
  `, [planId]);
  for (const unit of units) {
    const [subtopics] = await pool.query(`
      SELECT title, score, score_note AS scoreNote, completed_at AS completedAt,
        scored_at AS scoredAt, (SELECT full_name FROM users WHERE id = scored_by) AS scoredByName
      FROM teacher_plan_subtopics WHERE unit_id = ? ORDER BY subtopic_order
    `, [unit.id]);
    unit.subtopics = subtopics;
    const [tests] = await pool.query('SELECT id, test_id AS testId FROM teacher_plan_tests WHERE unit_id = ?', [unit.id]);
    unit.tests = tests;
  }
  const subtopics = units.flatMap((unit) => unit.subtopics);
  const scoredSubtopics = subtopics.filter((item) => item.score !== null && item.score !== undefined);
  const completedUnits = units.filter((unit) => unit.subtopics.length && unit.subtopics.every((item) => item.completedAt)).length;
  const completedOnTime = subtopics.filter((item) => {
    if (!item.completedAt) return false;
    const unit = units.find((candidate) => candidate.subtopics.includes(item));
    return !unit?.endsOn || new Date(item.completedAt) < new Date(`${unit.endsOn}T23:59:59`);
  }).length;
  const plannedTests = units.flatMap((unit) => unit.tests);
  const componentRows = [
    ['Unit completion', units.length ? completedUnits / units.length * 10 : 0],
    ['Subtopic scores', subtopics.length ? subtopics.reduce((sum, item) => sum + Number(item.score || 0), 0) / subtopics.length : 0],
    ['Tests prepared', plannedTests.length ? plannedTests.filter((item) => item.testId).length / plannedTests.length * 10 : 0],
    ['On-time completion', subtopics.length ? completedOnTime / subtopics.length * 10 : 0],
  ];
  const totalScore = componentRows.reduce((sum, [, score]) => sum + score, 0);
  const totalMaxScore = componentRows.length * 10;
  const overallPercentage = totalMaxScore ? Math.round(totalScore / totalMaxScore * 100) : 0;
  const [history] = await pool.query(`
    SELECT h.score, h.score_note AS scoreNote, h.scored_at AS scoredAt,
      reviewer.full_name AS scoredByName, un.title AS unitTitle, st.title AS subtopicTitle
    FROM teacher_plan_score_history h
    LEFT JOIN users reviewer ON reviewer.id = h.scored_by
    LEFT JOIN teacher_plan_subtopics st ON st.id = h.subtopic_id
    LEFT JOIN teacher_plan_units un ON un.id = st.unit_id
    WHERE h.plan_id = ? ORDER BY h.scored_at DESC, h.id DESC LIMIT 100
  `, [planId]);
  const safeTeacher = String(plan.teacherName).replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || `teacher-${plan.teacherId}`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="doc-scoring-${safeTeacher}-${planId}.pdf"`);
  const document = new PDFDocument({ size: 'A4', margin: 42, info: { Title: `${plan.teacherName} DOS Scoring Report`, Author: req.user.fullName || 'DOS' } });
  document.pipe(res);
  document.fontSize(19).fillColor('#176f7a').text('Teacher Plan · DOS Scoring Report');
  document.moveDown(0.5);
  document.fontSize(10).fillColor('#334155')
    .text(`Teacher: ${plan.teacherName}`)
    .text(`Subject: ${plan.subjectName} · Class: ${plan.className}`)
    .text(`Academic year: ${plan.academicYear} · Pass target: ${plan.passPercentage}%`)
    .text(`Overall score: ${totalScore.toFixed(1)} / ${totalMaxScore} (${overallPercentage}%)`)
    .text(`Subtopics scored: ${scoredSubtopics.length} / ${subtopics.length}`);
  document.moveDown();
  document.fontSize(13).fillColor('#176f7a').text('Scoring criteria');
  document.moveDown(0.3);
  document.fontSize(9).fillColor('#334155');
  for (const [label, score] of componentRows) document.text(`${label}  |  ${score.toFixed(1)} / 10`);
  document.moveDown();
  document.fontSize(13).fillColor('#176f7a').text('Subtopic scoring');
  document.moveDown(0.3);
  document.fontSize(9).fillColor('#334155');
  for (const unit of units) {
    if (document.y > 735) document.addPage();
    document.fontSize(10).fillColor('#0f172a').text(unit.title);
    document.fontSize(9).fillColor('#334155');
    for (const item of unit.subtopics) {
      if (document.y > 750) document.addPage();
      document.text(`  ${item.title}  |  ${item.score === null || item.score === undefined ? 'Not scored' : `${Number(item.score).toFixed(1)} / 10`}  |  ${item.completedAt ? 'Completed' : 'Not complete'}`);
    }
    if (!unit.subtopics.length) document.text('  No subtopics in this unit.');
    document.moveDown(0.4);
  }
  if (history.length) {
    if (document.y > 680) document.addPage();
    document.moveDown();
    document.fontSize(13).fillColor('#176f7a').text('Recent score history');
    document.moveDown(0.3);
    document.fontSize(9).fillColor('#334155');
    for (const item of history) {
      if (document.y > 750) document.addPage();
      document.text(`${item.unitTitle || 'Unit'} · ${item.subtopicTitle || 'Subtopic'}  |  ${Number(item.score).toFixed(1)} / 10  |  ${new Date(item.scoredAt).toLocaleString()}  |  ${item.scoredByName || 'DOS'}`);
    }
  }
  document.end();
});

app.post('/api/teacher/plan-tests/:id/link', requireAuth, authorize('teacher'), async (req, res) => {
  const planTestId = Number(req.params.id);
  const testId = Number(req.body?.testId);
  const deliveryMode = req.body?.deliveryMode;
  if (!Number.isInteger(planTestId) || !Number.isInteger(testId)
    || (deliveryMode !== undefined && !['online', 'manual'].includes(deliveryMode))) {
    return res.status(400).json({ error: 'A valid test selection and delivery mode are required.' });
  }
  const [tests] = await pool.query(`
    SELECT p.teacher_id AS teacherId, p.class_id AS classId, p.subject_id AS subjectId,
      pt.starts_at AS startsAt, pt.ends_at AS endsAt, pt.delivery_mode AS deliveryMode
    FROM teacher_plan_tests pt
    JOIN teacher_plan_units un ON un.id = pt.unit_id
    JOIN teacher_plans p ON p.id = un.plan_id
    WHERE pt.id = ?
  `, [planTestId]);
  if (!tests[0]) return res.status(404).json({ error: 'Planned test not found.' });
  if (Number(tests[0].teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only update your own plan.' });
  const [matches] = await pool.query(
    'SELECT id FROM tests WHERE id = ? AND teacher_id = ? AND class_id = ? AND subject_id = ?',
    [testId, req.user.sub, tests[0].classId, tests[0].subjectId],
  );
  if (!matches.length) return res.status(403).json({ error: 'Choose one of your tests for the same class and subject.' });
  const selectedMode = deliveryMode || tests[0].deliveryMode || 'online';
  await pool.query('UPDATE teacher_plan_tests SET test_id = ?, delivery_mode = ? WHERE id = ?', [testId, selectedMode, planTestId]);
  await pool.query(
    'UPDATE tests SET starts_at = ?, ends_at = ?, is_published = CASE WHEN ? = ? THEN FALSE ELSE is_published END WHERE id = ? AND teacher_id = ?',
    [tests[0].startsAt || null, tests[0].endsAt || null, selectedMode, 'manual', testId, req.user.sub],
  );
  res.json({ message: 'Test linked to the plan.', deliveryMode: selectedMode });
});

app.get('/api/teacher/plan-tests/:id/results', requireAuth, authorize('teacher', 'dos', 'school_admin', 'school_director'), async (req, res) => {
  const plannedTestId = Number(req.params.id);
  if (!Number.isInteger(plannedTestId)) return res.status(400).json({ error: 'A valid planned test id is required.' });
  const [rows] = await pool.query(`
    SELECT pt.id, pt.title, pt.delivery_mode AS deliveryMode, pt.test_id AS testId,
      p.teacher_id AS teacherId, p.class_id AS classId, p.pass_percentage AS passPercentage,
      p.school_id AS schoolId, t.is_published AS isPublished
    FROM teacher_plan_tests pt
    JOIN teacher_plan_units un ON un.id = pt.unit_id
    JOIN teacher_plans p ON p.id = un.plan_id
    LEFT JOIN tests t ON t.id = pt.test_id
    WHERE pt.id = ?
  `, [plannedTestId]);
  const plannedTest = rows[0];
  if (!plannedTest) return res.status(404).json({ error: 'Planned test not found.' });
  if (req.user.role === 'teacher' && Number(plannedTest.teacherId) !== Number(req.user.sub)) {
    return res.status(403).json({ error: 'You can only view your own plan results.' });
  }
  if (req.user.role !== 'teacher' && !isPlatformAdminRole(req.user.role)
    && !await userHasSchoolAccess(req.user, plannedTest.schoolId)) {
    return res.status(403).json({ error: 'You can only view results from your school.' });
  }

  const [[marks]] = plannedTest.testId
    ? await pool.query('SELECT COALESCE(SUM(points), 0) AS maxScore FROM test_questions WHERE test_id = ?', [plannedTest.testId])
    : [[{ maxScore: 0 }]];
  const [students] = await pool.query(`
    SELECT st.id AS studentId, st.full_name AS studentName, st.admission_number AS admissionNumber,
      manual.score AS manualScore, manual.max_score AS manualMaxScore,
      manual.recorded_at AS manualRecordedAt, recorder.full_name AS manualRecordedByName,
      attempt.id AS attemptId, attempt.score AS onlineScore, attempt.status AS attemptStatus,
      attempt.submitted_at AS submittedAt
    FROM student_classes sc
    JOIN students st ON st.id = sc.student_id
    LEFT JOIN teacher_plan_test_scores manual
      ON manual.planned_test_id = ? AND manual.student_id = st.id
    LEFT JOIN users recorder ON recorder.id = manual.recorded_by
    LEFT JOIN LATERAL (
      SELECT attempts.id, attempts.score, attempts.status, attempts.submitted_at
      FROM test_attempts attempts
      WHERE attempts.test_id = ? AND attempts.student_id = st.id
      ORDER BY attempts.submitted_at DESC NULLS LAST, attempts.id DESC
      LIMIT 1
    ) attempt ON TRUE
    WHERE sc.class_id = ? AND st.status = 'active'
    ORDER BY st.full_name, st.id
  `, [plannedTestId, plannedTest.testId || 0, plannedTest.classId]);
  const maxScore = Number(marks.maxScore || 0);
  const results = students.map((student) => {
    const manual = plannedTest.deliveryMode === 'manual';
    const score = manual ? student.manualScore : student.onlineScore;
    const rowMaxScore = manual ? Number(student.manualMaxScore || maxScore) : maxScore;
    const hasScore = score !== null && score !== undefined;
    const percentage = hasScore && rowMaxScore > 0 ? Math.round(Number(score) / rowMaxScore * 100) : null;
    return {
      studentId: student.studentId,
      studentName: student.studentName,
      admissionNumber: student.admissionNumber,
      score: hasScore ? Number(score) : null,
      maxScore: rowMaxScore,
      percentage,
      status: manual ? (hasScore ? 'scored' : 'pending') : (student.attemptStatus || 'not_started'),
      submittedAt: manual ? student.manualRecordedAt : student.submittedAt,
      recordedByName: manual ? student.manualRecordedByName : null,
      passed: percentage === null ? null : percentage >= Number(plannedTest.passPercentage || 50),
    };
  });
  const scored = results.filter((student) => student.percentage !== null);
  const percentages = scored.map((student) => student.percentage);
  res.json({
    test: { id: plannedTest.id, title: plannedTest.title, testId: plannedTest.testId, deliveryMode: plannedTest.deliveryMode, isPublished: Boolean(plannedTest.isPublished), maxScore, passPercentage: Number(plannedTest.passPercentage || 50) },
    results,
    statistics: {
      students: results.length,
      scored: scored.length,
      pending: results.length - scored.length,
      averageScore: percentages.length ? Math.round(percentages.reduce((total, value) => total + value, 0) / percentages.length) : 0,
      highestScore: percentages.length ? Math.max(...percentages) : 0,
      lowestScore: percentages.length ? Math.min(...percentages) : 0,
      passed: scored.filter((student) => student.passed).length,
      belowPass: scored.filter((student) => !student.passed).length,
    },
  });
});

app.put('/api/teacher/plan-tests/:id/scores', requireAuth, authorize('teacher'), async (req, res) => {
  const plannedTestId = Number(req.params.id);
  const scores = req.body?.scores;
  if (!Number.isInteger(plannedTestId) || !Array.isArray(scores) || !scores.length || scores.length > 500) {
    return res.status(400).json({ error: 'Provide a valid planned test and at least one student score.' });
  }
  const [rows] = await pool.query(`
    SELECT pt.id, pt.test_id AS testId, pt.delivery_mode AS deliveryMode,
      p.teacher_id AS teacherId, p.class_id AS classId, p.school_id AS schoolId
    FROM teacher_plan_tests pt
    JOIN teacher_plan_units un ON un.id = pt.unit_id
    JOIN teacher_plans p ON p.id = un.plan_id
    WHERE pt.id = ?
  `, [plannedTestId]);
  const plannedTest = rows[0];
  if (!plannedTest) return res.status(404).json({ error: 'Planned test not found.' });
  if (Number(plannedTest.teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only score tests in your own plans.' });
  if (plannedTest.deliveryMode !== 'manual') return res.status(409).json({ error: 'Manual scores can only be entered for manual tests.' });
  if (!plannedTest.testId) return res.status(409).json({ error: 'Link and prepare the test before entering student scores.' });
  const [[marks]] = await pool.query('SELECT COALESCE(SUM(points), 0) AS maxScore FROM test_questions WHERE test_id = ?', [plannedTest.testId]);
  const maxScore = Number(marks.maxScore || 0);
  if (maxScore <= 0) return res.status(409).json({ error: 'Add questions and marks to the test before scoring students.' });
  const normalizedScores = [];
  const seenStudents = new Set();
  for (const entry of scores) {
    const studentId = Number(entry?.studentId);
    const score = Number(entry?.score);
    if (!Number.isInteger(studentId) || !Number.isFinite(score) || score < 0 || score > maxScore || seenStudents.has(studentId)) {
      return res.status(400).json({ error: `Each student score must be unique and between 0 and ${maxScore}.` });
    }
    seenStudents.add(studentId);
    normalizedScores.push({ studentId, score });
  }
  const [eligible] = await pool.query(
    'SELECT id FROM students WHERE id IN (?) AND id IN (SELECT student_id FROM student_classes WHERE class_id = ?)',
    [normalizedScores.map((entry) => entry.studentId), plannedTest.classId],
  );
  if (eligible.length !== normalizedScores.length) return res.status(400).json({ error: 'One or more selected students are not in this plan class.' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (const entry of normalizedScores) {
      await connection.query(`
        INSERT INTO teacher_plan_test_scores
          (planned_test_id, student_id, score, max_score, recorded_by)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (planned_test_id, student_id) DO UPDATE SET
          score = EXCLUDED.score,
          max_score = EXCLUDED.max_score,
          recorded_by = EXCLUDED.recorded_by,
          recorded_at = CURRENT_TIMESTAMP
      `, [plannedTestId, entry.studentId, entry.score, maxScore, req.user.sub]);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.json({ message: 'Manual test scores saved.', maxScore, count: normalizedScores.length });
});

app.get('/api/teacher/plan-tests/:id/paper.pdf', requireAuth, authorize('teacher', 'dos', 'school_admin', 'school_director'), async (req, res) => {
  const plannedTestId = Number(req.params.id);
  if (!Number.isInteger(plannedTestId)) return res.status(400).json({ error: 'A valid planned test id is required.' });
  const [rows] = await pool.query(`
    SELECT pt.id, pt.title, pt.test_id AS testId, pt.delivery_mode AS deliveryMode,
      pt.starts_at AS startsAt, pt.ends_at AS endsAt, t.duration_minutes AS durationMinutes,
      p.teacher_id AS teacherId, p.class_id AS classId, p.subject_id AS subjectId,
      p.school_id AS schoolId, p.academic_year AS academicYear, u.full_name AS teacherName,
      c.name AS className, s.name AS subjectName,
      sc.school_name AS schoolName, sc.logo_url AS schoolLogo,
      sc.address AS schoolAddress, sc.phone AS schoolPhone, sc.email AS schoolEmail
    FROM teacher_plan_tests pt
    JOIN teacher_plan_units un ON un.id = pt.unit_id
    JOIN teacher_plans p ON p.id = un.plan_id
    JOIN users u ON u.id = p.teacher_id
    JOIN classes c ON c.id = p.class_id
    JOIN subjects s ON s.id = p.subject_id
    LEFT JOIN tests t ON t.id = pt.test_id
    LEFT JOIN schools sc ON sc.id = p.school_id
    WHERE pt.id = ?
  `, [plannedTestId]);
  const test = rows[0];
  if (!test) return res.status(404).json({ error: 'Planned test not found.' });
  if (req.user.role === 'teacher' && Number(test.teacherId) !== Number(req.user.sub)) {
    return res.status(403).json({ error: 'You can only download tests from your own plans.' });
  }
  if (req.user.role !== 'teacher' && !isPlatformAdminRole(req.user.role)
    && !await userHasSchoolAccess(req.user, test.schoolId)) {
    return res.status(403).json({ error: 'You can only download tests from your school.' });
  }
  if (test.deliveryMode !== 'manual') return res.status(409).json({ error: 'Only manual tests have a printable question paper.' });
  if (!test.testId) return res.status(409).json({ error: 'Link and prepare the test before downloading its paper.' });
  const [questions] = await pool.query(
    'SELECT question_order AS questionOrder, question_type AS questionType, prompt, options_json AS options, points, answer_space AS answerSpace FROM test_questions WHERE test_id = ? ORDER BY question_order',
    [test.testId],
  );
  if (!questions.length) return res.status(409).json({ error: 'Add questions before downloading the test paper.' });
  for (const question of questions) {
    if (typeof question.options === 'string') {
      try {
        question.options = JSON.parse(question.options);
      } catch {
        return res.status(500).json({ error: 'The saved test contains invalid question options.' });
      }
    }
  }
  const [[school]] = await pool.query(
    'SELECT school_name AS schoolName, logo_url AS schoolLogo, address, phone, email FROM schools WHERE id = ?',
    [test.schoolId],
  );
  const reportSchool = school || { schoolName: test.schoolName, schoolLogo: test.schoolLogo, address: test.schoolAddress, phone: test.schoolPhone, email: test.schoolEmail };
  const logoFilename = String(reportSchool.schoolLogo || '').split('/').pop();
  let logoBuffer = null;
  if (logoFilename && /^[a-f0-9-]+\.(?:png|jpg|webp)$/i.test(logoFilename)) {
    const logoPath = path.join(schoolUploadDirectory, logoFilename);
    if (fs.existsSync(logoPath)) logoBuffer = await sharp(logoPath, { limitInputPixels: 20_000_000 }).png().toBuffer();
  }
  const publicUrl = (process.env.PUBLIC_APP_URL || allowedOrigin || 'https://foreverkingacademy.com').replace(/\/+$/, '');
  const qrBuffer = await QRCode.toBuffer(publicUrl, { width: 110, margin: 1, errorCorrectionLevel: 'M' });
  const safeTitle = String(test.title).replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').slice(0, 70) || `test-${plannedTestId}`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="manual-test-${safeTitle}.pdf"`);
  const document = new PDFDocument({ size: 'A4', margin: 32, bufferPages: true, info: { Title: `${test.title} Question Paper`, Author: test.teacherName } });
  document.pipe(res);
  const pageWidth = document.page.width;
  const pageHeight = document.page.height;
  const margin = 32;
  const contentWidth = pageWidth - margin * 2;
  const colors = { navy: '#102d63', blue: '#1769e8', green: '#16a36a', pale: '#e9f2ff', ink: '#17233f', muted: '#64748b', line: '#dbe4e8', white: '#ffffff' };
  const gutter = 18;
  const columnWidth = (contentWidth - gutter) / 2;
  const contentBottom = pageHeight - 76;
  let column = 0;
  let y = 0;
  const totalMarks = questions.reduce((total, question) => total + Number(question.points || 0), 0);
  const examDateValue = test.startsAt || test.endsAt;
  const examDate = examDateValue && !Number.isNaN(new Date(examDateValue).getTime())
    ? new Date(examDateValue).toLocaleDateString('en-GB')
    : '________________';
  const examDuration = Number(test.durationMinutes) > 0 ? `${test.durationMinutes} minutes` : 'Not set';
  const drawPageHeader = () => {
    document.save().rect(0, 0, pageWidth, 96).fill(colors.white).restore();
    if (logoBuffer) document.image(logoBuffer, margin + 2, 9, { fit: [48, 48] });
    const schoolTextX = logoBuffer ? margin + 58 : margin;
    document.font('Helvetica-Bold').fontSize(13).fillColor(colors.navy)
      .text(reportSchool.schoolName || 'School', schoolTextX, 12, { width: contentWidth - (schoolTextX - margin), lineBreak: false, ellipsis: true });
    const contact = [reportSchool.address, reportSchool.phone, reportSchool.email].filter(Boolean).join('  |  ');
    if (contact) document.font('Helvetica').fontSize(7).fillColor(colors.muted)
      .text(contact, schoolTextX, 31, { width: contentWidth - (schoolTextX - margin), lineBreak: false, ellipsis: true });
    document.save().roundedRect(margin, 62, contentWidth, 26, 4).fill(colors.navy).restore();
    document.font('Helvetica-Bold').fontSize(11).fillColor(colors.white)
      .text(String(test.title).toUpperCase(), margin + 8, 69, { width: contentWidth - 16, align: 'center', lineBreak: false, ellipsis: true });
    document.save().moveTo(margin, 94).lineTo(pageWidth - margin, 94).lineWidth(1.5).strokeColor(colors.green).stroke().restore();
  };
  const drawPageFooter = (page) => {
    document.save().moveTo(margin, pageHeight - 30).lineTo(pageWidth - margin, pageHeight - 30).lineWidth(0.6).strokeColor(colors.line).stroke().restore();
    document.font('Helvetica-Bold').fontSize(7).fillColor(colors.navy)
      .text(`${reportSchool.schoolName || 'School'}  ·  FKAMS`, margin, pageHeight - 21, { width: contentWidth, align: 'left', lineBreak: false });
    document.font('Helvetica-Bold').fontSize(7).fillColor(colors.navy)
      .text(`Page ${page}`, margin, pageHeight - 21, { width: contentWidth, align: 'right', lineBreak: false });
  };
  const newPage = () => {
    document.addPage();
    drawPageHeader();
    column = 0;
    y = 108;
  };
  const columnX = () => margin + column * (columnWidth + gutter);
  const advanceColumn = (requiredHeight) => {
    if (y + requiredHeight <= contentBottom) return;
    if (column === 0) {
      column = 1;
      y = 108;
      if (y + requiredHeight <= contentBottom) return;
    }
    newPage();
  };
  const textHeight = (text, width, size, options = {}) => document.heightOfString(String(text || ''), {
    width, font: options.font || 'Helvetica', fontSize: size, lineGap: options.lineGap || 1,
  });
  const shuffled = (items) => {
    const result = [...items];
    for (let index = result.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
    }
    return result;
  };
  const toList = (value) => Array.isArray(value) ? value : value === null || value === undefined ? [] : [value];
  const optionText = (option, index) => `${String.fromCharCode(65 + index)}. ${String(option)}`;
  const sectionInfo = {
    choice: { title: 'CHOOSE THE CORRECT ANSWER', instruction: 'Choose the correct answer and write the letter.', label: 'CHOICE' },
    fill: { title: 'FILL IN THE BLANKS', instruction: 'Fill in each blank with the correct answer.', label: 'FILL IN' },
    rearrange: { title: 'REARRANGE THE WORDS', instruction: 'Rearrange the words to make a correct sentence.', label: 'REARRANGE' },
    match: { title: 'MATCHING', instruction: 'Match each item in Column A with the correct item in Column B.', label: 'MATCHING' },
    drag: { title: 'DRAG AND DROP', instruction: 'Choose or place the correct item for each question.', },
    open: { title: 'OPEN QUESTIONS', instruction: 'Write your answers in the spaces provided.' },
  };
  drawPageHeader();
  const metaY = 103;
  const metaGap = 8;
  const metaWidth = (contentWidth - metaGap) / 2;
  const drawMetaCell = (label, value, x, top, width) => {
    document.save().roundedRect(x, top, width, 23, 3).fill('#f8fafc').strokeColor(colors.line).lineWidth(0.5).stroke().restore();
    document.font('Helvetica-Bold').fontSize(7).fillColor(colors.muted).text(label.toUpperCase(), x + 6, top + 4, { width: width - 12, lineBreak: false });
    document.font('Helvetica-Bold').fontSize(8).fillColor(colors.ink).text(String(value || '—'), x + 6, top + 12, { width: width - 12, lineBreak: false, ellipsis: true });
  };
  drawMetaCell('Subject', test.subjectName, margin, metaY, metaWidth);
  drawMetaCell('Teacher', test.teacherName, margin + metaWidth + metaGap, metaY, metaWidth);
  drawMetaCell('Class', test.className, margin, metaY + 28, metaWidth);
  drawMetaCell('Academic year', test.academicYear, margin + metaWidth + metaGap, metaY + 28, metaWidth);
  drawMetaCell('Student name', '________________________________________', margin, metaY + 56, metaWidth);
  drawMetaCell('Date', examDate, margin + metaWidth + metaGap, metaY + 56, metaWidth);
  document.font('Helvetica').fontSize(7).fillColor(colors.muted)
    .text(`Exam date: ${examDate}     Duration: ${examDuration}     Total marks: ${totalMarks}`, margin + 2, metaY + 87, { width: contentWidth - 4, lineBreak: false, ellipsis: true });
  y = 202;

  const questionGroups = new Map();
  for (const question of questions) {
    const type = sectionInfo[question.questionType] ? question.questionType : 'open';
    if (!questionGroups.has(type)) questionGroups.set(type, []);
    questionGroups.get(type).push(question);
  }
  let questionNumber = 0;
  for (const [type, groupQuestions] of questionGroups) {
    const section = sectionInfo[type];
    const sectionHeight = 25;
    advanceColumn(sectionHeight + 24);
    const x = columnX();
    document.save().roundedRect(x, y, columnWidth, sectionHeight, 3).fill(colors.pale).strokeColor('#bfdbfe').lineWidth(0.5).stroke().restore();
    document.font('Helvetica-Bold').fontSize(8).fillColor(colors.navy)
      .text(`SECTION: ${section.title}`, x + 7, y + 6, { width: columnWidth - 68, lineBreak: false, ellipsis: true });
    const sectionMarks = groupQuestions.reduce((total, question) => total + Number(question.points || 0), 0);
    document.font('Helvetica-Bold').fontSize(7).fillColor(colors.navy)
      .text(`(${sectionMarks} MARKS)`, x + columnWidth - 63, y + 7, { width: 56, align: 'right', lineBreak: false });
    y += sectionHeight + 6;
    const instructionHeight = textHeight(section.instruction, columnWidth, 7);
    document.font('Helvetica-Bold').fontSize(7).fillColor(colors.ink)
      .text(section.instruction, x, y, { width: columnWidth, lineGap: 1 });
    y += instructionHeight + 5;

    for (const question of groupQuestions) {
      questionNumber += 1;
      const options = Array.isArray(question.options) ? question.options : [];
      const optionLines = ['choice', 'drag'].includes(type)
        ? options.map(optionText)
        : type === 'rearrange'
          ? [options.length ? `Arrange: ${shuffled(options).map((item) => String(item)).join(' / ')}` : '']
          : [];
      const objectOptions = question.options && !Array.isArray(question.options) && typeof question.options === 'object'
        ? question.options
        : null;
      const leftItems = toList(objectOptions?.leftItems || objectOptions?.left || objectOptions?.items);
      const rightItems = toList(objectOptions?.rightItems || objectOptions?.right || objectOptions?.groups);
      const matchingChoices = shuffled(rightItems);
      const promptWidth = columnWidth - 38;
      const promptHeight = textHeight(question.prompt, promptWidth, 8, { font: 'Helvetica-Bold', lineGap: 2 });
      const optionsHeight = optionLines.reduce((height, line) => height + textHeight(line, columnWidth - 12, 7) + 2, 0);
      const matchingRows = type === 'match' ? Math.max(leftItems.length, rightItems.length) : 0;
      const matchingHeight = matchingRows ? matchingRows * 15 + 20 : 0;
      const answerLines = type === 'open'
        ? Math.max(3, Math.min(10, Number(question.answerSpace) || Math.ceil(Number(question.points || 1) / 2)))
        : type === 'match' || type === 'drag' ? Math.max(2, matchingRows) : type === 'rearrange' ? 2 : 1;
      const lineHeight = type === 'open' ? 14 : 13;
      const answerHeight = answerLines * lineHeight + 4;
      const height = 14 + promptHeight + optionsHeight + matchingHeight + answerHeight + 12;
      advanceColumn(height);
      const qx = columnX();
      document.font('Helvetica-Bold').fontSize(8).fillColor(colors.ink)
        .text(`${questionNumber}. ${question.prompt}`, qx, y, { width: promptWidth, lineGap: 2 });
      document.font('Helvetica-Bold').fontSize(7).fillColor(colors.ink)
        .text(`(${Number(question.points || 0)} marks)`, qx + columnWidth - 36, y, { width: 36, align: 'right', lineBreak: false });
      let questionY = y + promptHeight + 4;
      for (const line of optionLines) {
        document.font('Helvetica').fontSize(7).fillColor(colors.ink)
          .text(line, qx + 5, questionY, { width: columnWidth - 12, lineGap: 1 });
        questionY += textHeight(line, columnWidth - 12, 7) + 2;
      }
      if (type === 'match' && matchingRows) {
        const tableX = qx + 2;
        const tableWidth = columnWidth - 4;
        const halfWidth = tableWidth / 2;
        document.save().rect(tableX, questionY, tableWidth, 14).fill('#dbeafe').restore();
        document.font('Helvetica-Bold').fontSize(6).fillColor(colors.navy)
          .text('Column A', tableX + 4, questionY + 4, { width: halfWidth - 8, align: 'center', lineBreak: false });
        document.font('Helvetica-Bold').fontSize(6).fillColor(colors.navy)
          .text('Column B', tableX + halfWidth + 4, questionY + 4, { width: halfWidth - 8, align: 'center', lineBreak: false });
        questionY += 14;
        for (let row = 0; row < matchingRows; row += 1) {
          document.save().rect(tableX, questionY, tableWidth, 15).fill(row % 2 ? colors.white : '#f8fafc').strokeColor(colors.line).lineWidth(0.35).stroke().restore();
          document.save().moveTo(tableX + halfWidth, questionY).lineTo(tableX + halfWidth, questionY + 15).lineWidth(0.35).strokeColor(colors.line).stroke().restore();
          document.font('Helvetica').fontSize(6.5).fillColor(colors.ink)
            .text(`${row + 1}. ${leftItems[row] || ''}`, tableX + 4, questionY + 4, { width: halfWidth - 8, lineBreak: false, ellipsis: true });
          document.font('Helvetica').fontSize(6.5).fillColor(colors.ink)
            .text(`${String.fromCharCode(65 + row)}. ${matchingChoices[row] || ''}`, tableX + halfWidth + 4, questionY + 4, { width: halfWidth - 8, lineBreak: false, ellipsis: true });
          questionY += 15;
        }
        questionY += 4;
      } else if (type === 'drag' && objectOptions) {
        const groups = toList(objectOptions.groups || Object.keys(objectOptions));
        const items = toList(objectOptions.items);
        const dragText = `Groups: ${groups.join(', ')}\\nItems: ${items.join(', ')}`;
        document.font('Helvetica').fontSize(7).fillColor(colors.ink)
          .text(dragText, qx + 4, questionY, { width: columnWidth - 8, lineGap: 1 });
        questionY += textHeight(dragText, columnWidth - 8, 7) + 3;
      }
      for (let line = 0; line < answerLines; line += 1) {
        const lineY = questionY + 8 + line * lineHeight;
        document.save().moveTo(qx + 4, lineY).lineTo(qx + columnWidth - 4, lineY).lineWidth(0.35).strokeColor('#a9bad0').stroke().restore();
      }
      y += height;
      if (y + 12 <= contentBottom) y += 9;
    }
  }

  const range = document.bufferedPageRange();
  for (let index = range.start; index < range.start + range.count; index += 1) {
    document.switchToPage(index);
    drawPageFooter(index + 1);
    const qrSize = 34;
    document.image(qrBuffer, pageWidth - margin - qrSize, pageHeight - 69, { width: qrSize, height: qrSize });
    document.font('Helvetica').fontSize(5.5).fillColor(colors.muted)
      .text('Scan for FKAMS', pageWidth - margin - 58, pageHeight - 32, { width: 58, align: 'center' });
  }
  document.end();
});

app.post('/api/teacher/plan-appeals', requireAuth, authorize('teacher'), async (req, res) => {
  const planId = Number(req.body?.planId);
  const unitId = req.body?.unitId ? Number(req.body.unitId) : null;
  const subtopicId = req.body?.subtopicId ? Number(req.body.subtopicId) : null;
  const title = String(req.body?.title || '').trim();
  const reason = String(req.body?.reason || '').trim();
  if (!Number.isInteger(planId) || !title || title.length > 180 || !reason || reason.length > 4000
    || (unitId !== null && !Number.isInteger(unitId)) || (subtopicId !== null && !Number.isInteger(subtopicId))) {
    return res.status(400).json({ error: 'A plan, reclamation title, and explanation are required.' });
  }
  const [plans] = await pool.query('SELECT teacher_id AS teacherId FROM teacher_plans WHERE id = ?', [planId]);
  if (!plans[0]) return res.status(404).json({ error: 'Teacher plan not found.' });
  if (Number(plans[0].teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only appeal scores in your own plans.' });
  if (subtopicId !== null) {
    const [targets] = await pool.query(`
      SELECT st.id FROM teacher_plan_subtopics st
      JOIN teacher_plan_units un ON un.id = st.unit_id
      WHERE st.id = ? AND un.plan_id = ? ${unitId === null ? '' : 'AND un.id = ?'}
    `, unitId === null ? [subtopicId, planId] : [subtopicId, planId, unitId]);
    if (!targets.length) return res.status(400).json({ error: 'The selected subtopic does not belong to this plan.' });
  } else if (unitId !== null) {
    const [targets] = await pool.query('SELECT id FROM teacher_plan_units WHERE id = ? AND plan_id = ?', [unitId, planId]);
    if (!targets.length) return res.status(400).json({ error: 'The selected unit does not belong to this plan.' });
  }
  const [result] = await pool.query(`
    INSERT INTO teacher_plan_appeals
      (plan_id, unit_id, subtopic_id, teacher_id, title, reason, score_at_submission)
    VALUES (?, ?, ?, ?, ?, ?, (
      SELECT score FROM teacher_plan_subtopics WHERE id = ?
    ))
  `, [planId, unitId, subtopicId, req.user.sub, title, reason, subtopicId]);
  res.status(201).json({ id: result.insertId, message: 'Reclamation submitted for review.' });
});

app.get('/api/teacher/plan-appeals', requireAuth, authorize('teacher', 'dos', 'school_admin', 'school_director'), async (req, res) => {
  const conditions = [];
  const params = [];
  if (req.user.role === 'teacher') {
    conditions.push('a.teacher_id = ?');
    params.push(req.user.sub);
  } else if (!isPlatformAdminRole(req.user.role)) {
    const schoolId = getEffectiveSchoolId(req.user);
    if (!schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
    conditions.push('p.school_id = ?');
    params.push(schoolId);
  }
  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [appeals] = await pool.query(`
    SELECT a.id, a.plan_id AS planId, a.unit_id AS unitId, a.subtopic_id AS subtopicId,
      a.teacher_id AS teacherId, u.full_name AS teacherName, a.title, a.reason, a.status,
      a.review_note AS reviewNote, a.created_at AS createdAt, a.reviewed_at AS reviewedAt,
      a.score_at_submission AS scoreAtSubmission, a.reviewed_by AS reviewedBy,
      reviewer.full_name AS reviewedByName, p.academic_year AS academicYear,
      c.name AS className, s.name AS subjectName, un.title AS unitTitle,
      st.title AS subtopicTitle, st.score AS currentScore, st.score_note AS currentScoreNote,
      st.scored_at AS currentScoredAt, st.completed_at AS completedAt
    FROM teacher_plan_appeals a
    JOIN teacher_plans p ON p.id = a.plan_id
    JOIN users u ON u.id = a.teacher_id
    JOIN classes c ON c.id = p.class_id
    JOIN subjects s ON s.id = p.subject_id
    LEFT JOIN teacher_plan_subtopics st ON st.id = a.subtopic_id
    LEFT JOIN teacher_plan_units un ON un.id = COALESCE(a.unit_id, st.unit_id)
    LEFT JOIN users reviewer ON reviewer.id = a.reviewed_by
    ${whereClause}
    ORDER BY CASE WHEN a.status = 'pending' THEN 0 ELSE 1 END, a.created_at DESC
  `, params);
  res.json({ appeals });
});

app.patch('/api/teacher/plan-appeals/:id', requireAuth, authorize('dos', 'school_admin', 'school_director'), async (req, res) => {
  const appealId = Number(req.params.id);
  const status = req.body?.status;
  const reviewNote = String(req.body?.reviewNote || '').trim();
  const scoreProvided = req.body?.score !== undefined && req.body?.score !== null && req.body?.score !== '';
  const score = scoreProvided ? Number(req.body.score) : null;
  if (!Number.isInteger(appealId) || !['approved', 'rejected'].includes(status)
    || (scoreProvided && (!Number.isFinite(score) || score < 0 || score > 10))
    || (scoreProvided && status !== 'approved')) {
    return res.status(400).json({ error: 'Choose whether to approve or reject the reclamation.' });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [appeals] = await connection.query(`
      SELECT a.id, a.subtopic_id AS subtopicId, a.status,
        st.completed_at AS completedAt, un.plan_id AS planId,
        p.school_id AS schoolId
      FROM teacher_plan_appeals a
      JOIN teacher_plans p ON p.id = a.plan_id
      LEFT JOIN teacher_plan_subtopics st ON st.id = a.subtopic_id
      LEFT JOIN teacher_plan_units un ON un.id = st.unit_id
      WHERE a.id = ?
      FOR UPDATE
    `, [appealId]);
    const appeal = appeals[0];
    if (!appeal || appeal.status !== 'pending') {
      await connection.rollback();
      return res.status(404).json({ error: 'Pending reclamation not found.' });
    }
    if (!isPlatformAdminRole(req.user.role)
      && Number(appeal.schoolId) !== Number(getEffectiveSchoolId(req.user))) {
      await connection.rollback();
      return res.status(403).json({ error: 'You can only review reclamations from your school.' });
    }
    if (scoreProvided && (!appeal.subtopicId || !appeal.completedAt)) {
      await connection.rollback();
      return res.status(409).json({ error: 'A revised score can only be saved for a completed subtopic.' });
    }
    if (scoreProvided) {
      const scoredAt = new Date();
      await connection.query(
        'INSERT INTO teacher_plan_score_history (school_id, plan_id, subtopic_id, score, score_note, scored_by, scored_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [appeal.schoolId, appeal.planId, appeal.subtopicId, score, reviewNote || null, req.user.sub, scoredAt],
      );
      await connection.query(
        'UPDATE teacher_plan_subtopics SET score = ?, score_note = ?, scored_by = ?, scored_at = ? WHERE id = ?',
        [score, reviewNote || null, req.user.sub, scoredAt, appeal.subtopicId],
      );
    }
    await connection.query(
      'UPDATE teacher_plan_appeals SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ? AND status = ?',
      [status, reviewNote || null, req.user.sub, appealId, 'pending'],
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.json({ message: `Reclamation ${status}.` });
});

app.get('/api/teacher/plan-appeals/:id/report.pdf', requireAuth, authorize('teacher', 'dos', 'school_admin', 'school_director'), async (req, res) => {
  const appealId = Number(req.params.id);
  if (!Number.isInteger(appealId)) return res.status(400).json({ error: 'A valid reclamation id is required.' });
  const [rows] = await pool.query(`
    SELECT a.id, a.title, a.reason, a.status, a.review_note AS reviewNote,
      a.created_at AS createdAt, a.reviewed_at AS reviewedAt,
      a.score_at_submission AS scoreAtSubmission,
      a.teacher_id AS teacherId, p.id AS planId, p.school_id AS schoolId, p.academic_year AS academicYear,
      c.name AS className, s.name AS subjectName,
      teacher.full_name AS teacherName, reviewer.full_name AS reviewedByName,
      un.title AS unitTitle, st.title AS subtopicTitle, st.score AS currentScore,
      st.score_note AS currentScoreNote
    FROM teacher_plan_appeals a
    JOIN teacher_plans p ON p.id = a.plan_id
    JOIN classes c ON c.id = p.class_id
    JOIN subjects s ON s.id = p.subject_id
    JOIN users teacher ON teacher.id = a.teacher_id
    LEFT JOIN users reviewer ON reviewer.id = a.reviewed_by
    LEFT JOIN teacher_plan_subtopics st ON st.id = a.subtopic_id
    LEFT JOIN teacher_plan_units un ON un.id = COALESCE(a.unit_id, st.unit_id)
    WHERE a.id = ?
  `, [appealId]);
  const appeal = rows[0];
  if (!appeal) return res.status(404).json({ error: 'Reclamation not found.' });
  if (req.user.role === 'teacher' && Number(appeal.teacherId) !== Number(req.user.sub)) {
    return res.status(403).json({ error: 'You can only download reports for your own reclamations.' });
  }
  if (req.user.role !== 'teacher' && !isPlatformAdminRole(req.user.role)
    && Number(appeal.schoolId) !== Number(getEffectiveSchoolId(req.user))) {
    return res.status(403).json({ error: 'You can only download reclamation reports from your school.' });
  }
  const [history] = await pool.query(`
    SELECT h.score, h.score_note AS scoreNote, h.scored_at AS scoredAt,
      reviewer.full_name AS scoredByName
    FROM teacher_plan_score_history h
    LEFT JOIN users reviewer ON reviewer.id = h.scored_by
    WHERE h.plan_id = ? AND h.subtopic_id = ?
    ORDER BY h.scored_at DESC, h.id DESC LIMIT 20
  `, [appeal.planId, appeal.subtopicId || 0]);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="reclamation-${appealId}-report.pdf"`);
  const document = new PDFDocument({ size: 'A4', margin: 42, info: { Title: `Reclamation ${appeal.title}`, Author: req.user.fullName || 'DOS' } });
  document.pipe(res);
  document.fontSize(19).fillColor('#176f7a').text('Teacher Plan · Reclamation Report');
  document.moveDown(0.6);
  document.fontSize(10).fillColor('#334155')
    .text(`Reclamation: ${appeal.title}`)
    .text(`Teacher: ${appeal.teacherName}`)
    .text(`Subject: ${appeal.subjectName} · Class: ${appeal.className}`)
    .text(`Academic year: ${appeal.academicYear}`)
    .text(`Unit: ${appeal.unitTitle || 'Whole plan'}`)
    .text(`Subtopic: ${appeal.subtopicTitle || 'Whole unit / plan'}`)
    .text(`Status: ${appeal.status}`)
    .text(`Submitted: ${new Date(appeal.createdAt).toLocaleString()}`)
    .text(`Reviewed: ${appeal.reviewedAt ? new Date(appeal.reviewedAt).toLocaleString() : 'Not reviewed'}`)
    .text(`Reviewed by: ${appeal.reviewedByName || 'Not reviewed'}`);
  if (appeal.scoreAtSubmission !== null && appeal.scoreAtSubmission !== undefined) {
    document.moveDown(0.5).text(`Previous score: ${Number(appeal.scoreAtSubmission).toFixed(1)} / 10`);
    document.text(`Current score: ${appeal.currentScore === null ? 'Not scored' : `${Number(appeal.currentScore).toFixed(1)} / 10`}`);
  }
  document.moveDown().fontSize(13).fillColor('#176f7a').text('Teacher explanation');
  document.moveDown(0.4).fontSize(10).fillColor('#334155').text(appeal.reason, { width: 510 });
  if (appeal.reviewNote) {
    document.moveDown().fontSize(13).fillColor('#176f7a').text('DOS review note');
    document.moveDown(0.4).fontSize(10).fillColor('#334155').text(appeal.reviewNote, { width: 510 });
  }
  if (history.length) {
    document.moveDown().fontSize(13).fillColor('#176f7a').text('Score history');
    document.moveDown(0.4).fontSize(9).fillColor('#334155');
    for (const item of history) {
      if (document.y > 750) document.addPage();
      document.text(`${Number(item.score).toFixed(1)} / 10 · ${new Date(item.scoredAt).toLocaleString()} · ${item.scoredByName || 'DOS'}${item.scoreNote ? ` · ${item.scoreNote}` : ''}`, { width: 510 });
      document.moveDown(0.25);
    }
  }
  document.end();
});

app.delete('/api/teacher-assignments', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const ids = ['teacherId', 'classId', 'subjectId'].map((key) => Number(req.body?.[key]));
  if (!ids.every(Number.isInteger)) return res.status(400).json({ error: 'teacherId, classId and subjectId are required.' });
  const schoolId = getEffectiveSchoolId(req.user);
  const scope = schoolId === null ? '' : ' AND c.school_id = ?';
  const params = [...ids];
  if (schoolId !== null) params.push(schoolId);
  const [result] = await pool.query(`DELETE FROM teacher_assignments ta USING classes c
    WHERE ta.teacher_id = ? AND ta.class_id = ? AND ta.subject_id = ?
      AND c.id = ta.class_id${scope}`, params);
  if (!result.affectedRows) return res.status(404).json({ error: 'Teacher assignment not found.' });
  res.json({ message: 'Teacher assignment removed.' });
});

app.get('/api/dos/classes/:id', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const classId = Number(req.params.id);
  if (!Number.isInteger(classId)) return res.status(400).json({ error: 'A valid class id is required.' });
  const [[classRow]] = await pool.query('SELECT id, name, academic_year AS academicYear, is_active AS isActive FROM classes WHERE id = ? LIMIT 1', [classId]);
  if (!classRow) return res.status(404).json({ error: 'Class not found.' });
  const [subjects] = await pool.query(`SELECT s.id, s.name, s.code, u.id AS teacherId, u.full_name AS teacherName FROM class_subjects cs JOIN subjects s ON s.id = cs.subject_id LEFT JOIN teacher_assignments ta ON ta.subject_id = s.id AND ta.class_id = cs.class_id LEFT JOIN users u ON u.id = ta.teacher_id WHERE cs.class_id = ? ORDER BY s.name`, [classId]);
  const [[students]] = await pool.query('SELECT COUNT(DISTINCT sc.student_id) AS total FROM student_classes sc JOIN students s ON s.id = sc.student_id WHERE sc.class_id = ? AND s.status = \'active\'', [classId]);
  const [[tests]] = await pool.query('SELECT COUNT(*) AS total FROM tests WHERE class_id = ?', [classId]);
  const [[grades]] = await pool.query('SELECT ROUND(AVG(g.score / NULLIF(g.max_score, 0) * 100), 1) AS average FROM grades g JOIN students st ON st.id = g.student_id JOIN student_classes sc ON sc.student_id = st.id WHERE sc.class_id = ?', [classId]);
  const [subjectStats] = await pool.query(`SELECT s.id, s.name, ROUND(AVG(g.score / NULLIF(g.max_score, 0) * 100), 1) AS average, COUNT(DISTINCT g.student_id) AS gradedStudents, COUNT(DISTINCT t.id) AS tests, COUNT(DISTINCT ta.student_id) AS testParticipants FROM class_subjects cs JOIN subjects s ON s.id = cs.subject_id LEFT JOIN grades g ON g.subject_id = s.id LEFT JOIN students st ON st.id = g.student_id LEFT JOIN student_classes sc ON sc.student_id = st.id AND sc.class_id = cs.class_id LEFT JOIN tests t ON t.class_id = cs.class_id AND t.subject_id = s.id LEFT JOIN test_attempts ta ON ta.test_id = t.id WHERE cs.class_id = ? GROUP BY s.id, s.name ORDER BY s.name`, [classId]);
  res.json({ class: classRow, subjects, subjectStats, metrics: { students: Number(students.total || 0), tests: Number(tests.total || 0), average: Number(grades.average || 0) } });
});

app.post('/api/tests', requireAuth, authorize('school_admin', 'dos', 'teacher'), async (req, res) => {
  const error = bodyErrors(req.body, [['title', 'Test title', 180]]);
  const classId = Number(req.body?.classId); const subjectId = Number(req.body?.subjectId); const duration = Number(req.body?.durationMinutes);
  if (error || !Number.isInteger(classId) || !Number.isInteger(subjectId) || !Number.isInteger(duration) || duration < 1 || duration > 480) return res.status(400).json({ error: error || 'A valid class, subject and duration from 1 to 480 minutes are required.' });
  if (req.user.role === 'teacher') {
    const [assignment] = await pool.query('SELECT 1 FROM teacher_assignments WHERE teacher_id = ? AND class_id = ? AND subject_id = ?', [req.user.sub, classId, subjectId]);
    if (!assignment.length) return res.status(403).json({ error: 'You can only create tests for your assigned classes and subjects.' });
  }
  const [result] = await pool.query('INSERT INTO tests (title, class_id, subject_id, teacher_id, duration_minutes, starts_at, ends_at, is_published) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [req.body.title.trim(), classId, subjectId, req.user.sub, duration, req.body.startsAt || null, req.body.endsAt || null, Boolean(req.body.isPublished)]);
  res.status(201).json({ id: result.insertId, message: 'Test created.' });
});

app.get('/api/teacher/tests/drafts', requireAuth, authorize('teacher', 'school_admin', 'dos'), async (req, res) => {
  const conditions = req.user.role === 'teacher' ? 'WHERE t.teacher_id = ? AND COALESCE(t.is_draft, TRUE) = TRUE' : 'WHERE COALESCE(t.is_draft, TRUE) = TRUE';
  const params = req.user.role === 'teacher' ? [req.user.sub] : [];
  const [drafts] = await pool.query(`SELECT t.id, t.title, t.description, t.class_id AS classId, c.name AS className, t.subject_id AS subjectId, s.name AS subjectName, t.duration_minutes AS durationMinutes, t.starts_at AS startsAt, t.ends_at AS endsAt, t.is_published AS isPublished, t.created_at AS createdAt FROM tests t JOIN classes c ON c.id = t.class_id JOIN subjects s ON s.id = t.subject_id ${conditions} ORDER BY t.created_at DESC`, params);
  res.json({ drafts });
});

app.post('/api/teacher/tests/draft', requireAuth, authorize('teacher', 'school_admin', 'dos'), async (req, res) => {
  const title = String(req.body?.title || '').trim();
  const classId = Number(req.body?.classId); const subjectId = Number(req.body?.subjectId); const duration = Number(req.body?.durationMinutes || 60);
  if (!title || !Number.isInteger(classId) || !Number.isInteger(subjectId) || !Number.isInteger(duration) || duration < 1 || duration > 480) return res.status(400).json({ error: 'Title, assigned class, subject and valid duration are required.' });
  if (req.user.role === 'teacher') {
    const [assignment] = await pool.query('SELECT 1 FROM teacher_assignments WHERE teacher_id = ? AND class_id = ? AND subject_id = ?', [req.user.sub, classId, subjectId]);
    if (!assignment.length) return res.status(403).json({ error: 'You can only create tests for your assigned class and subject.' });
  }
  const [result] = await pool.query('INSERT INTO tests (title, description, class_id, subject_id, teacher_id, duration_minutes, is_published, is_draft) VALUES (?, ?, ?, ?, ?, ?, FALSE, TRUE)', [title, req.body.description?.trim() || null, classId, subjectId, req.user.sub, duration]);
  res.status(201).json({ id: result.insertId, title, description: req.body.description?.trim() || null, classId, subjectId, durationMinutes: duration, isPublished: false, isDraft: true });
});

app.get('/api/teacher/tests/:id/draft', requireAuth, authorize('teacher', 'school_admin', 'dos', 'school_director'), async (req, res) => {
  const [tests] = await pool.query('SELECT t.id, t.title, t.description, t.school_id AS schoolId, t.class_id AS classId, c.name AS className, t.subject_id AS subjectId, s.name AS subjectName, t.duration_minutes AS durationMinutes, t.starts_at AS startsAt, t.ends_at AS endsAt, t.is_published AS isPublished FROM tests t JOIN classes c ON c.id = t.class_id JOIN subjects s ON s.id = t.subject_id WHERE t.id = ?', [req.params.id]);
  const test = tests[0];
  if (!test) return res.status(404).json({ error: 'Test not found.' });
  if (!isPlatformAdminRole(req.user.role) && !await userHasSchoolAccess(req.user, test.schoolId)) return res.status(403).json({ error: 'You can only view tests from your school.' });
  if (req.user.role === 'teacher' && Number(test.teacherId || 0) !== Number(req.user.sub)) {
    const [owned] = await pool.query('SELECT 1 FROM tests WHERE id = ? AND teacher_id = ?', [req.params.id, req.user.sub]);
    if (!owned.length) return res.status(403).json({ error: 'You can only edit your own tests.' });
  }
  const [questions] = await pool.query('SELECT id, question_order AS questionOrder, question_type AS questionType, prompt, options_json AS options, answer_json AS answer, explanation, points, answer_space AS answerSpace, image_url AS imageUrl FROM test_questions WHERE test_id = ? ORDER BY question_order', [req.params.id]);
  res.json({ test, questions: questions.map((question) => ({ ...question, options: typeof question.options === 'string' ? JSON.parse(question.options) : question.options, answer: typeof question.answer === 'string' ? JSON.parse(question.answer) : question.answer })) });
});

app.delete('/api/teacher/tests/:id', requireAuth, authorize('teacher', 'school_admin', 'dos'), async (req, res) => {
  const [tests] = await pool.query('SELECT teacher_id AS teacherId FROM tests WHERE id = ?', [req.params.id]);
  if (!tests[0]) return res.status(404).json({ error: 'Test not found.' });
  if (req.user.role === 'teacher' && Number(tests[0].teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only delete your own tests.' });
  await pool.query('DELETE FROM tests WHERE id = ?', [req.params.id]);
  res.json({ message: 'Test deleted.' });
});

app.put('/api/teacher/tests/:id', requireAuth, authorize('teacher', 'school_admin', 'dos'), async (req, res) => {
  const [tests] = await pool.query('SELECT teacher_id AS teacherId FROM tests WHERE id = ?', [req.params.id]);
  if (!tests[0]) return res.status(404).json({ error: 'Test not found.' });
  if (req.user.role === 'teacher' && Number(tests[0].teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only update your own tests.' });
  const fields = []; const values = [];
  [['title', 'title'], ['description', 'description'], ['durationMinutes', 'duration_minutes'], ['startsAt', 'starts_at'], ['endsAt', 'ends_at']].forEach(([input, column]) => { if (req.body[input] !== undefined) { fields.push(`${column} = ? `); values.push(req.body[input] || null); } });
  if (!fields.length) return res.status(400).json({ error: 'Provide at least one test field.' });
  values.push(req.params.id); await pool.query(`UPDATE tests SET ${fields.join(', ')} WHERE id = ? `, values); res.json({ message: 'Test updated.' });
});

app.post('/api/teacher/tests/:id/questions', requireAuth, authorize('teacher', 'school_admin', 'dos'), async (req, res) => {
  const type = ['choice', 'fill', 'match', 'drag', 'rearrange', 'open'].includes(req.body?.questionType) ? req.body.questionType : null;
  const prompt = String(req.body?.prompt || '').trim(); const points = Number(req.body?.points || 1);
  const answerSpace = Number(req.body?.answerSpace ?? (type === 'open' ? 5 : 1));
  if (!type || !prompt || !Number.isFinite(points) || points <= 0 || req.body.answer === undefined || req.body.answer === null) return res.status(400).json({ error: 'Question type, prompt, answer and positive points are required.' });
  if (type === 'open' && (!Number.isFinite(answerSpace) || answerSpace < 3 || answerSpace > 12)) return res.status(400).json({ error: 'Open questions must have 3 to 12 answer lines.' });
  const [tests] = await pool.query('SELECT teacher_id AS teacherId FROM tests WHERE id = ?', [req.params.id]); if (!tests[0]) return res.status(404).json({ error: 'Test not found.' });
  if (req.user.role === 'teacher' && Number(tests[0].teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only edit your own tests.' });
  const [[order]] = await pool.query('SELECT COALESCE(MAX(question_order), 0) + 1 AS nextOrder FROM test_questions WHERE test_id = ?', [req.params.id]);
  const explanation = String(req.body?.explanation || '').trim();
  const [result] = await pool.query('INSERT INTO test_questions (test_id, question_order, question_type, prompt, options_json, answer_json, explanation, points, answer_space) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [req.params.id, order.nextOrder, type, prompt, JSON.stringify(req.body.options || []), JSON.stringify(req.body.answer), explanation || null, points, answerSpace]);
  res.status(201).json({ id: result.insertId, questionOrder: order.nextOrder, questionType: type, prompt, options: req.body.options || [], answer: req.body.answer, explanation, points, answerSpace });
});

app.put('/api/teacher/tests/:id/questions/:questionId/image', requireAuth, authorize('teacher', 'school_admin', 'dos'), async (req, res) => {
  const imageUrl = String(req.body?.imageUrl || '');
  if (!/^\/api\/books\/[a-f0-9]{32}\/pages\/\d+\/images\/\d+$/.test(imageUrl)) return res.status(400).json({ error: 'Question image must reference a verified local textbook illustration.' });
  const [tests] = await pool.query('SELECT teacher_id AS teacherId FROM tests WHERE id = ?', [req.params.id]);
  if (!tests[0]) return res.status(404).json({ error: 'Test not found.' });
  if (req.user.role === 'teacher' && Number(tests[0].teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only edit your own tests.' });
  const [result] = await pool.query('UPDATE test_questions SET image_url = ? WHERE id = ? AND test_id = ?', [imageUrl, req.params.questionId, req.params.id]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Question not found.' });
  res.json({ id: Number(req.params.questionId), imageUrl });
});

app.put('/api/teacher/tests/:id/questions/:questionId', requireAuth, authorize('teacher', 'school_admin', 'dos'), async (req, res) => {
  const [tests] = await pool.query('SELECT teacher_id AS teacherId FROM tests WHERE id = ?', [req.params.id]); if (!tests[0]) return res.status(404).json({ error: 'Test not found.' });
  if (req.user.role === 'teacher' && Number(tests[0].teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only edit your own tests.' });
  const type = ['choice', 'fill', 'match', 'drag', 'rearrange', 'open'].includes(req.body?.questionType) ? req.body.questionType : null; const prompt = String(req.body?.prompt || '').trim(); const points = Number(req.body?.points || 1);
  const answerSpace = Number(req.body?.answerSpace ?? (type === 'open' ? 5 : 1));
  if (!type || !prompt || !Number.isFinite(points) || points <= 0 || req.body.answer === undefined || req.body.answer === null) return res.status(400).json({ error: 'Question type, prompt, answer and positive points are required.' });
  if (type === 'open' && (!Number.isFinite(answerSpace) || answerSpace < 3 || answerSpace > 12)) return res.status(400).json({ error: 'Open questions must have 3 to 12 answer lines.' });
  const explanation = String(req.body?.explanation || '').trim();
  const [result] = await pool.query('UPDATE test_questions SET question_type = ?, prompt = ?, options_json = ?, answer_json = ?, explanation = ?, points = ?, answer_space = ? WHERE id = ? AND test_id = ?', [type, prompt, JSON.stringify(req.body.options || []), JSON.stringify(req.body.answer), explanation || null, points, answerSpace, req.params.questionId, req.params.id]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Question not found.' }); res.json({ id: Number(req.params.questionId), questionType: type, prompt, options: req.body.options || [], answer: req.body.answer, explanation, points, answerSpace });
});

app.delete('/api/teacher/tests/:id/questions/:questionId', requireAuth, authorize('teacher', 'school_admin', 'dos'), async (req, res) => {
  const [tests] = await pool.query('SELECT teacher_id AS teacherId FROM tests WHERE id = ?', [req.params.id]); if (!tests[0]) return res.status(404).json({ error: 'Test not found.' });
  if (req.user.role === 'teacher' && Number(tests[0].teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only edit your own tests.' });
  const [result] = await pool.query('DELETE FROM test_questions WHERE id = ? AND test_id = ?', [req.params.questionId, req.params.id]); if (!result.affectedRows) return res.status(404).json({ error: 'Question not found.' }); res.json({ message: 'Question deleted.' });
});

app.post('/api/teacher/tests/:id/publish', requireAuth, authorize('teacher', 'school_admin', 'dos'), async (req, res) => {
  const [tests] = await pool.query('SELECT teacher_id AS teacherId FROM tests WHERE id = ?', [req.params.id]); if (!tests[0]) return res.status(404).json({ error: 'Test not found.' });
  if (req.user.role === 'teacher' && Number(tests[0].teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only publish your own tests.' });
  const [[count]] = await pool.query('SELECT COUNT(*) AS total FROM test_questions WHERE test_id = ?', [req.params.id]); if (!Number(count.total)) return res.status(400).json({ error: 'Add at least one question before publishing.' });
  await pool.query('UPDATE tests SET is_published = TRUE, is_draft = FALSE WHERE id = ?', [req.params.id]); res.json({ message: 'Test published.' });
});

app.get('/api/teacher/tests/:id/results', requireAuth, authorize('teacher', 'school_admin', 'dos', 'school_director'), async (req, res) => {
  const [tests] = await pool.query('SELECT id, title, school_id AS schoolId, subject_id AS subjectId, teacher_id AS teacherId FROM tests WHERE id = ?', [req.params.id]); const test = tests[0];
  if (!test) return res.status(404).json({ error: 'Test not found.' });
  if (!isPlatformAdminRole(req.user.role) && !await userHasSchoolAccess(req.user, test.schoolId)) return res.status(403).json({ error: 'You can only view tests from your school.' });
  if (req.user.role === 'teacher' && Number(test.teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only view your own test results.' });
  const [[maxRow]] = await pool.query('SELECT COALESCE(SUM(points), 0) AS maxScore FROM test_questions WHERE test_id = ?', [req.params.id]);
  const [questions] = await pool.query('SELECT id, question_order AS questionOrder, question_type AS questionType, prompt, options_json AS options, answer_json AS answer, points, answer_space AS answerSpace FROM test_questions WHERE test_id = ? ORDER BY question_order', [req.params.id]);
  const [results] = await pool.query(`SELECT a.id AS attemptId, a.student_id AS studentId, st.full_name AS studentName, st.admission_number AS admissionNumber,
    a.score, a.status, a.submitted_at AS submittedAt, a.started_at AS startedAt, a.answers_json AS answersJson,
    g.id AS reportEntryId
    FROM test_attempts a JOIN students st ON st.id = a.student_id
    LEFT JOIN grades g ON g.student_id = a.student_id AND g.subject_id = ? AND g.assessment_name = ?
    WHERE a.test_id = ? ORDER BY a.submitted_at DESC, a.id DESC`, [test.subjectId, test.title, req.params.id]);
  const maxScore = Number(maxRow.maxScore || 0);
  const parseJson = (value, fallback) => { if (value === null || value === undefined) return fallback; try { return typeof value === 'string' ? JSON.parse(value) : value; } catch { return fallback; } };
  const same = (left, right) => String(left ?? '').trim().toLowerCase() === String(right ?? '').trim().toLowerCase();
  const gradeQuestion = (question, actual) => {
    const expected = parseJson(question.answer, null); const options = parseJson(question.options, []);
    if (['fill', 'open'].includes(question.questionType)) return same(Array.isArray(expected) ? expected[0] : expected, actual);
    if (question.questionType === 'choice') { const answer = Array.isArray(expected) ? expected[0] : expected; const text = Number.isInteger(answer) && Array.isArray(options) ? options[answer] : answer; return same(text, actual) || same(answer, actual); }
    if (['match', 'rearrange'].includes(question.questionType) && Array.isArray(expected) && Array.isArray(actual)) return expected.length > 0 && expected.every((item, index) => same(item, actual[index]));
    return JSON.stringify(expected) === JSON.stringify(actual);
  };
  const enriched = results.map((row) => {
    const answers = parseJson(row.answersJson, {});
    const breakdown = questions.map((question) => ({ questionId: question.id, prompt: question.prompt, expected: parseJson(question.answer, null), actual: answers[String(question.id)] ?? null, correct: gradeQuestion(question, answers[String(question.id)]), points: Number(question.points) }));
    return { ...row, answers: undefined, breakdown, percentage: maxScore ? Math.round(Number(row.score || 0) / maxScore * 100) : 0, maxScore };
  });
  const percentages = enriched.filter((row) => row.status !== 'in_progress').map((row) => row.percentage); const averageScore = percentages.length ? Math.round(percentages.reduce((a, b) => a + b, 0) / percentages.length) : 0;
  res.json({ results: enriched, statistics: { averageScore, highestScore: percentages.length ? Math.max(...percentages) : 0, lowestScore: percentages.length ? Math.min(...percentages) : 0 } });
});

app.get('/api/teacher/tests/:id/progress', requireAuth, authorize('teacher', 'school_admin', 'dos'), async (req, res) => {
  const [tests] = await pool.query('SELECT teacher_id AS teacherId, school_id AS schoolId FROM tests WHERE id = ?', [req.params.id]); if (!tests[0]) return res.status(404).json({ error: 'Test not found.' });
  if (!isPlatformAdminRole(req.user.role) && !await userHasSchoolAccess(req.user, tests[0].schoolId)) return res.status(403).json({ error: 'You can only view tests from your school.' });
  if (req.user.role === 'teacher' && Number(tests[0].teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only view your own test progress.' });
  const [progress] = await pool.query('SELECT a.id AS attemptId, a.student_id AS studentId, st.full_name AS studentName, st.admission_number AS admissionNumber, a.started_at AS startedAt, a.submitted_at AS submittedAt, a.score, a.status FROM test_attempts a JOIN students st ON st.id = a.student_id WHERE a.test_id = ? ORDER BY a.started_at DESC', [req.params.id]);
  const stats = { total: progress.length, completed: progress.filter((item) => item.status === 'submitted').length, inProgress: progress.filter((item) => item.status === 'in_progress').length, expired: progress.filter((item) => item.status === 'expired').length };
  res.json({ progress, stats });
});

app.post('/api/teacher/test-attempts/:id/report', requireAuth, authorize('teacher', 'school_admin', 'dos'), async (req, res) => {
  const [rows] = await pool.query('SELECT a.student_id AS studentId, a.score, t.title, t.subject_id AS subjectId, t.teacher_id AS teacherId, COALESCE((SELECT SUM(points) FROM test_questions WHERE test_id = t.id), 0) AS maxScore FROM test_attempts a JOIN tests t ON t.id = a.test_id WHERE a.id = ?', [req.params.id]); const attempt = rows[0];
  if (!attempt) return res.status(404).json({ error: 'Attempt not found.' }); if (req.user.role === 'teacher' && Number(attempt.teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only report your own test results.' });
  const [existing] = await pool.query('SELECT id FROM grades WHERE student_id = ? AND subject_id = ? AND assessment_name = ?', [attempt.studentId, attempt.subjectId, attempt.title]); if (existing[0]) return res.json({ id: existing[0].id, message: 'Already added to report.' });
  const [result] = await pool.query('INSERT INTO grades (student_id, subject_id, assessment_name, score, max_score, recorded_by) VALUES (?, ?, ?, ?, ?, ?)', [attempt.studentId, attempt.subjectId, attempt.title, Number(attempt.score || 0), Number(attempt.maxScore || 0) || 1, req.user.sub]); res.status(201).json({ id: result.insertId, message: 'Result added to report.' });
});

app.delete('/api/teacher/reports/grade/:id', requireAuth, authorize('teacher', 'school_admin', 'dos'), async (req, res) => {
  const [rows] = await pool.query('SELECT recorded_by AS recordedBy FROM grades WHERE id = ?', [req.params.id]); if (!rows[0]) return res.status(404).json({ error: 'Report entry not found.' }); if (req.user.role === 'teacher' && Number(rows[0].recordedBy) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only remove your own report entries.' });
  await pool.query('DELETE FROM grades WHERE id = ?', [req.params.id]); res.json({ message: 'Result removed from report.' });
});

app.get('/api/tests', requireAuth, async (req, res) => {
  let query = `SELECT t.id, t.title, t.class_id AS classId, c.name AS className, t.subject_id AS subjectId, s.name AS subjectName, t.duration_minutes AS durationMinutes, t.starts_at AS startsAt, t.ends_at AS endsAt, t.created_at AS createdAt, t.is_published AS isPublished FROM tests t JOIN classes c ON c.id = t.class_id JOIN subjects s ON s.id = t.subject_id`;
  const params = [];
  if (req.user.role === 'teacher') { query += ' WHERE t.teacher_id = ?'; params.push(req.user.sub); }
  else if (req.user.role === 'student') { query += ' JOIN student_classes sc ON sc.class_id = t.class_id JOIN students st ON st.id = sc.student_id WHERE st.user_id = ? AND t.is_published = TRUE'; params.push(req.user.sub); }
  else if (req.user.role === 'parent') { query += ' JOIN student_classes sc ON sc.class_id = t.class_id JOIN parent_students ps ON ps.student_id = sc.student_id WHERE ps.parent_id = ? AND t.is_published = TRUE'; params.push(req.user.sub); }
  query += ' ORDER BY COALESCE(t.starts_at, t.created_at) DESC, t.id DESC';
  const [rows] = await pool.query(query, params);
  res.json({ tests: rows });
});

app.get('/api/teacher/test-review', requireAuth, authorize('teacher', 'dos', 'school_admin', 'school_director'), async (req, res) => {
  const conditions = [];
  const params = [];
  if (req.user.role === 'teacher') {
    conditions.push('t.teacher_id = ?');
    params.push(req.user.sub);
  } else if (!isPlatformAdminRole(req.user.role)) {
    const schoolId = getEffectiveSchoolId(req.user);
    if (!schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
    conditions.push('t.school_id = ?');
    params.push(schoolId);
  }
  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [tests] = await pool.query(`
    SELECT t.id, t.title, t.class_id AS classId, c.name AS className,
      t.subject_id AS subjectId, s.name AS subjectName,
      t.teacher_id AS teacherId, u.full_name AS teacherName,
      t.duration_minutes AS durationMinutes, t.starts_at AS startsAt,
      t.ends_at AS endsAt, t.created_at AS createdAt, t.is_published AS isPublished,
      (SELECT un.title FROM teacher_plan_tests pt
        JOIN teacher_plan_units un ON un.id = pt.unit_id
        WHERE pt.test_id = t.id ORDER BY pt.id LIMIT 1) AS unitTitle,
      (SELECT COUNT(*) FROM test_questions q WHERE q.test_id = t.id) AS questionCount,
      (SELECT COALESCE(SUM(q.points), 0) FROM test_questions q WHERE q.test_id = t.id) AS totalMarks,
      (SELECT COUNT(*) FROM test_attempts a WHERE a.test_id = t.id) AS attemptCount,
      (SELECT COUNT(*) FROM test_attempts a WHERE a.test_id = t.id AND a.status = 'submitted') AS submittedCount,
      (SELECT p.pass_percentage FROM teacher_plans p
        JOIN classes pc ON pc.id = p.class_id AND pc.academic_year = p.academic_year
        WHERE p.teacher_id = t.teacher_id AND p.class_id = t.class_id
          AND p.subject_id = t.subject_id ORDER BY p.created_at DESC LIMIT 1) AS passPercentage
    FROM tests t
    JOIN classes c ON c.id = t.class_id
    JOIN subjects s ON s.id = t.subject_id
    JOIN users u ON u.id = t.teacher_id
    ${whereClause}
    ORDER BY COALESCE(t.starts_at, t.created_at) DESC, t.id DESC
  `, params);
  const plannedConditions = ["(pt.test_id IS NULL OR pt.delivery_mode = 'manual')"];
  const plannedParams = [];
  if (req.user.role === 'teacher') {
    plannedConditions.push('p.teacher_id = ?');
    plannedParams.push(req.user.sub);
  } else if (!isPlatformAdminRole(req.user.role)) {
    const schoolId = getEffectiveSchoolId(req.user);
    if (!schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
    plannedConditions.push('c.school_id = ?');
    plannedParams.push(schoolId);
  }
  const [plannedTests] = await pool.query(`
    SELECT pt.id, pt.id AS plannedTestId, pt.test_id AS testId, pt.title,
      p.teacher_id AS teacherId, u.full_name AS teacherName,
      p.class_id AS classId, c.name AS className,
      p.subject_id AS subjectId, s.name AS subjectName,
      un.title AS unitTitle, COALESCE(p.pass_percentage, 50) AS passPercentage,
      pt.delivery_mode AS deliveryMode, pt.starts_at AS startsAt,
      pt.ends_at AS endsAt, pt.created_at AS createdAt,
      COALESCE(t.is_published, FALSE) AS isPublished,
      t.duration_minutes AS durationMinutes,
      (SELECT COUNT(*) FROM test_questions q WHERE q.test_id = pt.test_id) AS questionCount,
      COALESCE(
        (SELECT SUM(q.points) FROM test_questions q WHERE q.test_id = pt.test_id),
        (SELECT MAX(score.max_score) FROM teacher_plan_test_scores score WHERE score.planned_test_id = pt.id),
        0
      ) AS totalMarks,
      (SELECT COUNT(*) FROM test_attempts a WHERE a.test_id = pt.test_id) AS attemptCount,
      (SELECT COUNT(*) FROM test_attempts a WHERE a.test_id = pt.test_id AND a.status = 'submitted') AS submittedCount,
      (SELECT COUNT(*) FROM teacher_plan_test_scores score WHERE score.planned_test_id = pt.id) AS manualScoreCount,
      (SELECT COUNT(*) FROM student_classes sc
        JOIN students st ON st.id = sc.student_id
        WHERE sc.class_id = p.class_id AND st.status = 'active') AS studentCount
    FROM teacher_plan_tests pt
    JOIN teacher_plan_units un ON un.id = pt.unit_id
    JOIN teacher_plans p ON p.id = un.plan_id
    JOIN classes c ON c.id = p.class_id
    JOIN subjects s ON s.id = p.subject_id
    JOIN users u ON u.id = p.teacher_id
    LEFT JOIN tests t ON t.id = pt.test_id
    WHERE ${plannedConditions.join(' AND ')}
    ORDER BY COALESCE(pt.starts_at, pt.created_at) DESC, pt.id DESC
  `, plannedParams);
  res.json({ tests, plannedTests });
});

app.get('/api/teacher/tests/:id/report.pdf', requireAuth, authorize('teacher', 'dos', 'school_admin', 'school_director'), async (req, res) => {
  const testId = Number(req.params.id);
  if (!Number.isInteger(testId)) return res.status(400).json({ error: 'A valid test id is required.' });
  const [tests] = await pool.query(`
    SELECT t.id, t.title, t.school_id AS schoolId, t.teacher_id AS teacherId, u.full_name AS teacherName,
      c.name AS className, s.name AS subjectName
    FROM tests t
    JOIN users u ON u.id = t.teacher_id
    JOIN classes c ON c.id = t.class_id
    JOIN subjects s ON s.id = t.subject_id
    WHERE t.id = ?
  `, [testId]);
  const test = tests[0];
  if (!test) return res.status(404).json({ error: 'Test not found.' });
  if (!isPlatformAdminRole(req.user.role) && !await userHasSchoolAccess(req.user, test.schoolId)) return res.status(403).json({ error: 'You can only download reports for tests from your school.' });
  if (req.user.role === 'teacher' && Number(test.teacherId) !== Number(req.user.sub)) {
    return res.status(403).json({ error: 'You can only download reports for your own tests.' });
  }
  const [[marks]] = await pool.query('SELECT COALESCE(SUM(points), 0) AS totalMarks FROM test_questions WHERE test_id = ?', [testId]);
  const [results] = await pool.query(`
    SELECT st.full_name AS studentName, st.admission_number AS admissionNumber,
      a.score, a.status, a.submitted_at AS submittedAt
    FROM test_attempts a
    JOIN students st ON st.id = a.student_id
    WHERE a.test_id = ?
    ORDER BY a.submitted_at DESC, a.id DESC
  `, [testId]);
  const totalMarks = Number(marks.totalMarks || 0);
  const percentages = results.filter((item) => item.status !== 'in_progress')
    .map((item) => totalMarks ? Number(item.score || 0) / totalMarks * 100 : 0);
  const average = percentages.length ? Math.round(percentages.reduce((sum, value) => sum + value, 0) / percentages.length) : 0;
  const safeTitle = String(test.title).replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').slice(0, 70) || `test-${testId}`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="test-report-${safeTitle}.pdf"`);
  const document = new PDFDocument({ size: 'A4', margin: 42, info: { Title: `${test.title} Test Report`, Author: test.teacherName } });
  document.pipe(res);
  document.fontSize(19).fillColor('#176f7a').text('Test Performance Report');
  document.moveDown(0.6);
  document.fontSize(11).fillColor('#1e293b')
    .text(`Test: ${test.title}`)
    .text(`Teacher: ${test.teacherName}`)
    .text(`Subject: ${test.subjectName}`)
    .text(`Class: ${test.className}`)
    .text(`Total marks: ${totalMarks}`)
    .text(`Students with submitted or expired attempts: ${percentages.length}`)
    .text(`Average score: ${average}%`);
  document.moveDown();
  document.fontSize(13).fillColor('#176f7a').text('Student results');
  document.moveDown(0.5);
  document.fontSize(9).fillColor('#334155');
  for (const result of results) {
    if (document.y > 735) document.addPage();
    const percentage = totalMarks ? Math.round(Number(result.score || 0) / totalMarks * 100) : 0;
    const submittedAt = result.submittedAt ? new Date(result.submittedAt).toLocaleString() : 'Not submitted';
    document.text(`${result.studentName} (${result.admissionNumber || 'No admission number'})  |  ${result.score ?? '—'} / ${totalMarks}  |  ${result.status}  |  ${result.status === 'in_progress' ? '—' : `${percentage}%`}  |  ${submittedAt}`, { width: 510 });
    document.moveDown(0.25);
  }
  document.end();
});

app.get('/api/teacher/dashboard', requireAuth, authorize('teacher'), async (req, res) => {
  const teacherId = Number(req.user.sub);
  const today = new Date().toISOString().slice(0, 10);
  const [students, attendance, assessments, notices, timetable] = await Promise.all([
    pool.query('SELECT DISTINCT s.id, s.full_name AS fullName, s.admission_number AS admissionNumber, s.class_name AS className FROM students s JOIN student_classes sc ON sc.student_id = s.id JOIN teacher_assignments ta ON ta.class_id = sc.class_id WHERE ta.teacher_id = ? AND s.status = \'active\' ORDER BY s.full_name', [teacherId]),
    pool.query("SELECT COUNT(DISTINCT s.id) AS total, SUM(a.status = 'present') AS present FROM students s JOIN student_classes sc ON sc.student_id = s.id JOIN teacher_assignments ta ON ta.class_id = sc.class_id LEFT JOIN attendance a ON a.student_id = s.id AND a.attendance_date = ? WHERE ta.teacher_id = ? AND s.status = 'active'", [today, teacherId]),
    pool.query("SELECT COUNT(*) AS total FROM tests WHERE teacher_id = ? AND is_published = TRUE AND (starts_at IS NULL OR starts_at <= NOW()) AND (ends_at IS NULL OR ends_at >= NOW())", [teacherId]),
    pool.query("SELECT id, title, body, category, published_at AS publishedAt FROM notices WHERE audience IN ('all', 'teachers') ORDER BY published_at DESC LIMIT 5"),
    pool.query('SELECT t.id, c.name AS className, s.name AS subjectName, t.day_of_week AS dayOfWeek, t.starts_at AS startsAt, t.ends_at AS endsAt, t.room FROM timetable_entries t JOIN classes c ON c.id = t.class_id JOIN subjects s ON s.id = t.subject_id WHERE t.teacher_id = ? ORDER BY t.day_of_week, t.starts_at LIMIT 8', [teacherId]),
  ]);
  const attendanceTotal = Number(attendance[0][0]?.total || 0);
  const attendancePresent = Number(attendance[0][0]?.present || 0);
  res.json({ students: students[0], attendance: { total: attendanceTotal, present: attendancePresent, percent: attendanceTotal ? Math.round((attendancePresent / attendanceTotal) * 100) : 0 }, activeAssessments: Number(assessments[0][0]?.total || 0), notices: notices[0], timetable: timetable[0] });
});

app.get('/api/teacher/overview', requireAuth, authorize('teacher'), async (req, res) => {
  const teacherId = Number(req.user.sub);
  const today = todayDate();
  const monthStart = `${today.slice(0, 7)}-01`;
  const [year, month] = today.slice(0, 7).split('-').map(Number);
  const nextMonth = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  const weekStart = new Date(Date.UTC(year, month - 1, Number(today.slice(8, 10)) - 6)).toISOString().slice(0, 10);
  const dataStart = weekStart < monthStart ? weekStart : monthStart;
  const assignedStudents = `SELECT DISTINCT sc.student_id
    FROM student_classes sc
    JOIN teacher_assignments ta ON ta.class_id = sc.class_id
    JOIN students assigned_student ON assigned_student.id = sc.student_id AND assigned_student.status = 'active'
    WHERE ta.teacher_id = ?`;

  const [
    [summaryRows],
    [attendanceRows],
    [teacherAttendanceRows],
    [disciplineRows],
    [marksRows],
    [readingRows],
  ] = await Promise.all([
    pool.query(`SELECT
      (SELECT COUNT(*) FROM (${assignedStudents}) assigned_students) AS students,
      (SELECT COUNT(DISTINCT class_id) FROM teacher_assignments WHERE teacher_id = ?) AS classes,
      (SELECT COUNT(DISTINCT subject_id) FROM teacher_assignments WHERE teacher_id = ?) AS subjects,
      (SELECT COUNT(*) FROM permission_requests WHERE status = 'pending'
        AND student_id IN (${assignedStudents})) AS pendingPermissions,
      (SELECT COUNT(*) FROM tests WHERE teacher_id = ?) AS tests,
      (SELECT COUNT(*) FROM tests WHERE teacher_id = ? AND COALESCE(is_published, FALSE) = FALSE) AS pendingTests`,
      [teacherId, teacherId, teacherId, teacherId, teacherId, teacherId]),
    pool.query(`SELECT a.attendance_date AS date, a.status, COUNT(DISTINCT a.student_id) AS total
      FROM attendance a
      WHERE a.student_id IN (${assignedStudents})
        AND a.attendance_date >= ? AND a.attendance_date < ?
      GROUP BY a.attendance_date, a.status
      ORDER BY a.attendance_date, a.status`,
      [teacherId, dataStart, nextMonth]),
    pool.query(`SELECT attendance_date AS date, morning_status AS morningStatus,
        afternoon_status AS afternoonStatus
      FROM department_attendance
      WHERE user_id = ? AND attendance_date >= ? AND attendance_date < ?
      ORDER BY attendance_date`,
      [teacherId, dataStart, nextMonth]),
    pool.query(`SELECT CAST(b.created_at AS DATE) AS date, COUNT(*) AS total
      FROM behavior_records b
      WHERE b.category = 'discipline'
        AND b.student_id IN (${assignedStudents})
        AND b.created_at >= ? AND b.created_at < ?
      GROUP BY CAST(b.created_at AS DATE)
      ORDER BY date`,
      [teacherId, dataStart, nextMonth]),
    pool.query(`SELECT sub.name AS subject,
        ROUND(AVG(CASE WHEN g.max_score > 0 THEN g.score * 100.0 / g.max_score ELSE NULL END), 1) AS averagePercent,
        ROUND(100.0 * COUNT(*) FILTER (WHERE g.max_score > 0 AND g.score * 100.0 / g.max_score >= 50)
          / NULLIF(COUNT(*) FILTER (WHERE g.max_score > 0), 0), 1) AS passRate,
        ROUND(100.0 * COUNT(*) FILTER (WHERE g.max_score > 0 AND g.score * 100.0 / g.max_score < 50)
          / NULLIF(COUNT(*) FILTER (WHERE g.max_score > 0), 0), 1) AS failRate,
        COUNT(*) AS total
      FROM grades g
      JOIN subjects sub ON sub.id = g.subject_id
      WHERE g.student_id IN (${assignedStudents})
        AND g.subject_id IN (SELECT subject_id FROM teacher_assignments WHERE teacher_id = ?)
      GROUP BY sub.id, sub.name
      ORDER BY sub.name`,
      [teacherId, teacherId]),
    pool.query(`SELECT CAST(progress.started_at AS DATE) AS date, 'started' AS status, COUNT(*) AS total
        FROM teacher_plan_lesson_progress progress
        JOIN teacher_plan_lessons lesson ON lesson.id = progress.lesson_id
        JOIN teacher_plan_subtopics subtopic ON subtopic.id = lesson.subtopic_id
        JOIN teacher_plan_units unit ON unit.id = subtopic.unit_id
        JOIN teacher_plans plan ON plan.id = unit.plan_id
        WHERE plan.teacher_id = ? AND progress.started_at >= ? AND progress.started_at < ?
        GROUP BY CAST(progress.started_at AS DATE)
      UNION ALL
      SELECT CAST(progress.completed_at AS DATE) AS date, 'completed' AS status, COUNT(*) AS total
        FROM teacher_plan_lesson_progress progress
        JOIN teacher_plan_lessons lesson ON lesson.id = progress.lesson_id
        JOIN teacher_plan_subtopics subtopic ON subtopic.id = lesson.subtopic_id
        JOIN teacher_plan_units unit ON unit.id = subtopic.unit_id
        JOIN teacher_plans plan ON plan.id = unit.plan_id
        WHERE plan.teacher_id = ? AND progress.completed_at >= ? AND progress.completed_at < ?
        GROUP BY CAST(progress.completed_at AS DATE)
      ORDER BY date, status`,
      [teacherId, dataStart, nextMonth, teacherId, dataStart, nextMonth]),
  ]);

  const summary = summaryRows[0] || {};
  res.json({
    summary: Object.fromEntries(Object.entries(summary).map(([key, value]) => [key, Number(value || 0)])),
    attendance: attendanceRows.map((row) => ({ ...row, total: Number(row.total || 0) })),
    teacherAttendance: teacherAttendanceRows,
    discipline: disciplineRows.map((row) => ({ ...row, total: Number(row.total || 0) })),
    marks: marksRows.map((row) => ({
      ...row,
      averagePercent: Number(row.averagePercent || 0),
      passRate: Number(row.passRate || 0),
      failRate: Number(row.failRate || 0),
      total: Number(row.total || 0),
    })),
    reading: readingRows.map((row) => ({ ...row, total: Number(row.total || 0) })),
    month: today.slice(0, 7),
  });
});

app.get('/api/tests/:id/questions', requireAuth, async (req, res) => {
  const testId = Number(req.params.id); if (!Number.isInteger(testId)) return res.status(400).json({ error: 'Valid test id is required.' });
  let allowed = ['school_admin', 'school_director', 'dos', 'teacher'].includes(req.user.role);
  if (req.user.role === 'student') { const studentId = await getStudentForUser(req.user); const [rows] = await pool.query('SELECT 1 FROM tests t JOIN student_classes sc ON sc.class_id = t.class_id WHERE t.id = ? AND sc.student_id = ? AND t.is_published = TRUE', [testId, studentId]); allowed = rows.length > 0; }
  if (!allowed) return res.status(403).json({ error: 'You cannot access this test.' });
  const order = req.user.role === 'student' ? 'RAND()' : 'question_order';
  const [rows] = await pool.query(`SELECT id, question_order AS questionOrder, question_type AS questionType, prompt, options_json AS options, points, image_url AS imageUrl FROM test_questions WHERE test_id = ? ORDER BY ${order}`, [testId]);
  res.json({ questions: rows.map((question) => ({ ...question, options: typeof question.options === 'string' ? JSON.parse(question.options) : question.options })) });
});

app.patch('/api/tests/:id', requireAuth, authorize('school_admin', 'dos', 'teacher'), async (req, res) => {
  const [tests] = await pool.query('SELECT teacher_id AS teacherId FROM tests WHERE id = ?', [req.params.id]); if (!tests[0]) return res.status(404).json({ error: 'Test not found.' });
  if (req.user.role === 'teacher' && Number(tests[0].teacherId) !== Number(req.user.sub)) return res.status(403).json({ error: 'You can only update your own tests.' });
  const allowed = ['title', 'duration_minutes', 'starts_at', 'ends_at', 'is_published']; const updates = []; const values = [];
  [['title', 'title'], ['durationMinutes', 'duration_minutes'], ['startsAt', 'starts_at'], ['endsAt', 'ends_at'], ['isPublished', 'is_published']].forEach(([input, column]) => { if (req.body[input] !== undefined) { updates.push(`${column} = ? `); values.push(req.body[input]); } });
  if (!updates.length || (req.body.durationMinutes !== undefined && (!Number.isInteger(Number(req.body.durationMinutes)) || Number(req.body.durationMinutes) < 1))) return res.status(400).json({ error: 'Provide valid test fields.' });
  values.push(req.params.id); await pool.query(`UPDATE tests SET ${updates.join(', ')} WHERE id = ? `, values); res.json({ message: 'Test updated.' });
});

app.post('/api/tests/:id/questions', requireAuth, authorize('school_admin', 'dos', 'teacher'), async (req, res) => {
  const error = bodyErrors(req.body, [['prompt', 'Question prompt', 5000]]);
  const type = ['choice', 'fill', 'match'].includes(req.body?.questionType) ? req.body.questionType : null;
  const pointsError = positiveNumber(Number(req.body?.points || 1), 'Points');
  if (error || !type || pointsError || req.body.answer === undefined || req.body.answer === null) return res.status(400).json({ error: error || 'Question type, answer and positive points are required.' });
  const [tests] = await pool.query('SELECT id, teacher_id AS teacherId FROM tests WHERE id = ? LIMIT 1', [req.params.id]);
  if (!tests[0]) return res.status(404).json({ error: 'Test not found.' });
  if (req.user.role === 'teacher' && tests[0].teacherId !== req.user.sub) return res.status(403).json({ error: 'You can only edit your own tests.' });
  const [[order]] = await pool.query('SELECT COALESCE(MAX(question_order), 0) + 1 AS nextOrder FROM test_questions WHERE test_id = ?', [req.params.id]);
  const [result] = await pool.query('INSERT INTO test_questions (test_id, question_order, question_type, prompt, options_json, answer_json, points) VALUES (?, ?, ?, ?, ?, ?, ?)', [req.params.id, order.nextOrder, type, req.body.prompt.trim(), JSON.stringify(req.body.options || []), JSON.stringify(req.body.answer), Number(req.body.points || 1)]);
  res.status(201).json({ id: result.insertId, message: 'Question added.' });
});

app.post('/api/tests/:id/attempts', requireAuth, authorize('student'), async (req, res) => {
  const studentId = await getStudentForUser(req.user);
  if (!studentId) return res.status(404).json({ error: 'Student profile not found.' });
  const [tests] = await pool.query('SELECT t.id, t.duration_minutes AS durationMinutes FROM tests t JOIN student_classes sc ON sc.class_id = t.class_id WHERE t.id = ? AND sc.student_id = ? AND t.is_published = TRUE AND (t.starts_at IS NULL OR t.starts_at <= NOW()) AND (t.ends_at IS NULL OR t.ends_at >= NOW()) LIMIT 1', [req.params.id, studentId]);
  if (!tests[0]) return res.status(403).json({ error: 'This test is not available to you.' });
  const [existing] = await pool.query('SELECT id, started_at AS startedAt, submitted_at AS submittedAt, score, status FROM test_attempts WHERE test_id = ? AND student_id = ?', [req.params.id, studentId]);
  if (existing[0]) return res.json({ attempt: existing[0] });
  const [result] = await pool.query('INSERT INTO test_attempts (test_id, student_id, started_at) VALUES (?, ?, NOW())', [req.params.id, studentId]);
  res.status(201).json({ attempt: { id: result.insertId, startedAt: new Date(), durationMinutes: tests[0].durationMinutes } });
});

app.post('/api/test-attempts/:id/submit', requireAuth, authorize('student'), async (req, res) => {
  const studentId = await getStudentForUser(req.user);
  const [attempts] = await pool.query('SELECT a.id, a.test_id AS testId, a.started_at AS startedAt, a.score, a.status, t.duration_minutes AS durationMinutes FROM test_attempts a JOIN tests t ON t.id = a.test_id WHERE a.id = ? AND a.student_id = ? LIMIT 1', [req.params.id, studentId]);
  const attempt = attempts[0];
  if (!attempt) return res.status(404).json({ error: 'Test attempt not found.' });
  if (attempt.status !== 'in_progress') return res.json({ score: attempt.score, status: attempt.status, message: 'This test attempt was already submitted.' });
  const expired = Date.now() > new Date(attempt.startedAt).getTime() + attempt.durationMinutes * 60 * 1000;
  const answers = req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : {};
  const [questions] = await pool.query('SELECT id, question_type AS questionType, options_json AS options, answer_json AS answer, points FROM test_questions WHERE test_id = ?', [attempt.testId]);
  let score = 0;
  const same = (left, right) => String(left ?? '').trim().toLowerCase() === String(right ?? '').trim().toLowerCase();
  questions.forEach((question) => {
    const expected = typeof question.answer === 'string' ? JSON.parse(question.answer) : question.answer;
    const actual = answers[String(question.id)];
    const options = typeof question.options === 'string' ? JSON.parse(question.options) : question.options;
    let fraction = 0;
    if (['fill', 'open'].includes(question.questionType)) fraction = same(Array.isArray(expected) ? expected[0] : expected, actual) ? 1 : 0;
    else if (question.questionType === 'choice') {
      const expectedAnswer = Array.isArray(expected) ? expected[0] : expected;
      const expectedText = Number.isInteger(expectedAnswer) && Array.isArray(options) ? options[expectedAnswer] : expectedAnswer;
      fraction = same(expectedText, actual) || same(expectedAnswer, actual) ? 1 : 0;
    }
    else if (['match', 'rearrange'].includes(question.questionType) && Array.isArray(expected) && Array.isArray(actual)) {
      fraction = expected.length ? expected.reduce((total, item, index) => total + (same(item, actual[index]) ? 1 : 0), 0) / expected.length : 0;
    } else if (question.questionType === 'match' || question.questionType === 'drag') fraction = JSON.stringify(expected) === JSON.stringify(actual) ? 1 : 0;
    else fraction = JSON.stringify(expected) === JSON.stringify(actual) ? 1 : 0;
    score += Number(question.points) * fraction;
  });
  const status = expired ? 'expired' : 'submitted';
  await pool.query('UPDATE test_attempts SET submitted_at = NOW(), score = ?, answers_json = ?, status = ? WHERE id = ?', [score, JSON.stringify(answers), status, attempt.id]);
  const breakdown = questions.map((question) => {
    const expected = typeof question.answer === 'string' ? JSON.parse(question.answer) : question.answer;
    const actual = answers[String(question.id)] ?? null;
    const options = typeof question.options === 'string' ? JSON.parse(question.options) : question.options;
    const correct = ['fill', 'open'].includes(question.questionType)
      ? same(Array.isArray(expected) ? expected[0] : expected, actual)
      : question.questionType === 'choice'
        ? (same(Array.isArray(expected) && Number.isInteger(expected[0]) && Array.isArray(options) ? options[expected[0]] : expected?.[0] ?? expected, actual) || same(expected?.[0] ?? expected, actual))
        : (['match', 'rearrange'].includes(question.questionType) && Array.isArray(expected) && Array.isArray(actual)
          ? expected.length > 0 && expected.every((item, index) => same(item, actual[index]))
          : JSON.stringify(expected) === JSON.stringify(actual));
    return { questionId: question.id, expected, actual, correct, points: Number(question.points) };
  });
  const maxScore = questions.reduce((total, question) => total + Number(question.points), 0);
  res.json({ score, maxScore, percentage: maxScore ? Math.round((score / maxScore) * 100) : 0, status, breakdown, message: expired ? 'Time expired. Your answers were submitted automatically.' : 'Test submitted successfully.' });
});

app.post('/api/test-attempts/:id/cheating', requireAuth, authorize('student'), async (req, res) => {
  const studentId = await getStudentForUser(req.user);
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 160) : 'Suspicious test activity';
  const [[attempt]] = await pool.query('SELECT a.id, t.title, t.teacher_id AS teacherId FROM test_attempts a JOIN tests t ON t.id = a.test_id WHERE a.id = ? AND a.student_id = ? LIMIT 1', [req.params.id, studentId]);
  if (!attempt) return res.status(404).json({ error: 'Test attempt not found.' });
  const [announcement] = await pool.query(`INSERT INTO announcements(title, message, type, related_test_id, created_by) SELECT ?, ?, 'general', t.id, ?FROM tests t WHERE t.id = (SELECT test_id FROM test_attempts WHERE id = ?)`, [`Test alert: ${req.user.name || 'Student'
    }`, `${req.user.name || 'A student'} may be attempting to copy during test "${attempt.title}".Reason: ${reason}`, studentId, req.params.id]);
  await pool.query('INSERT IGNORE INTO announcement_recipients (announcement_id, user_id) VALUES (?, ?)', [announcement.insertId, attempt.teacherId]);
  res.json({ message: 'Teacher has been notified.' });
});

app.post('/api/grades', requireAuth, authorize('school_admin', 'dos', 'teacher'), async (req, res) => {
  const studentId = Number(req.body?.studentId); const subjectId = Number(req.body?.subjectId); const score = Number(req.body?.score); const maxScore = Number(req.body?.maxScore);
  const error = bodyErrors(req.body, [['assessmentName', 'Assessment name', 120]]);
  if (error || ![studentId, subjectId, score, maxScore].every(Number.isFinite) || maxScore <= 0 || score < 0 || score > maxScore) return res.status(400).json({ error: error || 'Student, subject, score and maxScore must be valid.' });
  if (req.user.role === 'teacher' && !(await teacherCanAccessStudent(req.user.sub, studentId))) return res.status(403).json({ error: 'This student is outside your assignment.' });
  const [result] = await pool.query('INSERT INTO grades (student_id, subject_id, assessment_name, score, max_score, recorded_by) VALUES (?, ?, ?, ?, ?, ?)', [studentId, subjectId, req.body.assessmentName.trim(), score, maxScore, req.user.sub]);
  res.status(201).json({ id: result.insertId, message: 'Grade recorded.' });
});

app.get('/api/grades', requireAuth, async (req, res) => {
  const studentId = Number(req.query.studentId);
  if (!Number.isInteger(studentId)) return res.status(400).json({ error: 'studentId is required.' });
  if (req.user.role === 'student' && (await getStudentForUser(req.user)) !== studentId) return res.status(403).json({ error: 'You can only view your own grades.' });
  if (req.user.role === 'teacher' && !(await teacherCanAccessStudent(req.user.sub, studentId))) return res.status(403).json({ error: 'This student is outside your assignment.' });
  if (req.user.role === 'parent') { const [linked] = await pool.query('SELECT 1 FROM parent_students WHERE parent_id = ? AND student_id = ?', [req.user.sub, studentId]); if (!linked.length) return res.status(403).json({ error: 'This student is not linked to your account.' }); }
  const [rows] = await pool.query('SELECT g.id, s.name AS subject, g.assessment_name AS assessmentName, g.score, g.max_score AS maxScore, g.created_at AS createdAt FROM grades g JOIN subjects s ON s.id = g.subject_id WHERE g.student_id = ? ORDER BY g.created_at DESC', [studentId]);
  res.json({ grades: rows });
});

app.get('/api/teacher/report-students', requireAuth, authorize('teacher', 'school_admin', 'dos'), async (req, res) => {
  const teacherFilter = req.user.role === 'teacher' ? 'AND ta.teacher_id = ?' : '';
  const params = req.user.role === 'teacher' ? [req.user.sub] : [];
  const [rows] = await pool.query(`SELECT DISTINCT s.id, s.full_name AS fullName, s.admission_number AS admissionNumber,
  s.class_name AS className, s.academic_year AS academicYear
    FROM students s
    JOIN student_classes sc ON sc.student_id = s.id
    JOIN teacher_assignments ta ON ta.class_id = sc.class_id
    WHERE s.status = 'active' ${teacherFilter}
    ORDER BY s.full_name`, params);
  res.json({ students: rows });
});

app.patch('/api/grades/:id', requireAuth, authorize('school_admin', 'dos', 'teacher'), async (req, res) => {
  const [grades] = await pool.query('SELECT student_id AS studentId FROM grades WHERE id = ?', [req.params.id]); if (!grades[0]) return res.status(404).json({ error: 'Grade not found.' });
  if (req.user.role === 'teacher' && !(await teacherCanAccessStudent(req.user.sub, grades[0].studentId))) return res.status(403).json({ error: 'This student is outside your assignment.' });
  const score = Number(req.body?.score); const maxScore = Number(req.body?.maxScore); if (!Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore <= 0 || score < 0 || score > maxScore) return res.status(400).json({ error: 'Score and maxScore are invalid.' });
  await pool.query('UPDATE grades SET score = ?, max_score = ?, assessment_name = COALESCE(?, assessment_name) WHERE id = ?', [score, maxScore, req.body.assessmentName?.trim() || null, req.params.id]); res.json({ message: 'Grade updated.' });
});

app.get('/api/teacher/attendance', requireAuth, authorize('teacher'), async (req, res) => {
  const classId = Number(req.query.classId); const date = req.query.date || new Date().toISOString().slice(0, 10); if (!Number.isInteger(classId)) return res.status(400).json({ error: 'classId is required.' });
  const [assigned] = await pool.query('SELECT 1 FROM teacher_assignments WHERE teacher_id = ? AND class_id = ? LIMIT 1', [req.user.sub, classId]); if (!assigned.length) return res.status(403).json({ error: 'This class is outside your assignment.' });
  const [rows] = await pool.query(`SELECT s.id, s.full_name AS fullName, s.admission_number AS admissionNumber, COALESCE(a.status, 'unmarked') AS attendanceStatus FROM students s JOIN student_classes sc ON sc.student_id = s.id LEFT JOIN attendance a ON a.student_id = s.id AND a.attendance_date = ? WHERE sc.class_id = ? ORDER BY s.full_name`, [date, classId]); res.json({ date, students: rows });
});

app.post('/api/teacher/reports', requireAuth, authorize('teacher'), async (req, res) => {
  const studentId = Number(req.body?.studentId); const error = bodyErrors(req.body, [['message', 'Report message', 3000]]); if (error || !Number.isInteger(studentId)) return res.status(400).json({ error: error || 'Student and report message are required.' }); if (!(await teacherCanAccessStudent(req.user.sub, studentId))) return res.status(403).json({ error: 'This student is outside your assignment.' });
  const [[dos]] = await pool.query("SELECT id FROM users WHERE role = 'dos' AND is_active = TRUE ORDER BY id LIMIT 1"); if (!dos) return res.status(503).json({ error: 'No active DOS account is available.' }); const message = req.body.message.trim(); await pool.query("INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, 'in_app', ?, ?, NOW())", [dos.id, 'Teacher report submitted', message]); await sendNotificationToUser({ recipientId: dos.id, title: 'Teacher report submitted', message, context: 'FKAMS teacher report notification' }); res.status(201).json({ message: 'Report sent to DOS.' });
});

app.post('/api/notices', requireAuth, authorize('school_admin', 'dos', 'doc'), async (req, res) => {
  const error = bodyErrors(req.body, [['title', 'Title', 180], ['body', 'Body', 5000]]);
  if (error) return res.status(400).json({ error });
  const schoolId = await getPublishingSchoolId(req.user);
  if (!schoolId) return res.status(403).json({ error: 'Your account must be assigned to a school to publish.' });
  const audience = ['all', 'teachers', 'parents', 'students'].includes(req.body.audience) ? req.body.audience : 'all';
  const category = String(req.body.category || 'announcement').trim().slice(0, 60) || 'announcement';
  const title = req.body.title.trim();
  const message = req.body.body.trim();
  const [result] = await pool.query('INSERT INTO notices (school_id, title, body, category, audience, published_by) VALUES (?, ?, ?, ?, ?, ?)', [schoolId, title, message, category, audience, req.user.sub]);
  const audienceRole = { teachers: 'teacher', parents: 'parent', students: 'student' }[audience];
  const [recipients] = await pool.query(
    `SELECT id FROM users WHERE school_id = ? AND is_active = TRUE${audienceRole ? ' AND role = ?' : ''}`,
    audienceRole ? [schoolId, audienceRole] : [schoolId],
  );
  await Promise.allSettled(recipients.map((recipient) => sendNotificationToUser({
    recipientId: recipient.id,
    title,
    message,
    context: 'FKAMS school notice',
  })));
  res.status(201).json({ id: result.insertId, recipients: recipients.length, message: 'Notice published.' });
});

app.post('/api/school-messages', requireAuth, authorize('school_admin', 'dos', 'doc'), upload.single('file'), async (req, res) => {
  const title = String(req.body?.title || '').trim(); const body = String(req.body?.body || '').trim();
  const messageType = ['announcement', 'meeting'].includes(req.body?.messageType) ? req.body.messageType : null;
  const audienceRole = ['parent', 'teacher', 'doc', 'librarian', 'student', 'accountant', 'all'].includes(req.body?.audienceRole) ? req.body.audienceRole : null;
  const audienceScope = ['all', 'class', 'selected'].includes(req.body?.audienceScope) ? req.body.audienceScope : 'all';
  const selectedUserId = Number(req.body?.selectedUserId);
  if (!title || !body || !messageType || !audienceRole || (audienceScope === 'class' && !req.body.className) || (audienceScope === 'selected' && !Number.isInteger(selectedUserId))) {
    if (req.file) fs.rmSync(req.file.path, { force: true });
    return res.status(400).json({ error: 'Title, type, audience, message, and a valid selection are required.' });
  }
  if (req.user.role === 'doc' && !['parent', 'teacher', 'student'].includes(audienceRole)) return res.status(403).json({ error: 'DOC may notify parents, teachers, and students only.' });
  const fileUrl = req.file ? `/uploads/${req.file.filename}` : null;
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.query('INSERT INTO school_messages (title, message_type, audience_role, audience_scope, class_name, body, file_url, starts_at, ends_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [title, messageType, audienceRole, audienceScope, req.body.className || null, body, fileUrl, req.body.startsAt || null, req.body.endsAt || null, req.user.sub]);
    let recipientQuery = 'SELECT DISTINCT u.id, u.email, u.phone, u.full_name AS fullName FROM users u';
    const params = [];
    if (audienceScope === 'selected') {
      recipientQuery += ' WHERE u.is_active = TRUE AND u.id = ?';
      params.push(selectedUserId);
      if (audienceRole !== 'all') {
        recipientQuery += ' AND u.role = ?';
        params.push(audienceRole);
      }
    } else {
      if (audienceRole === 'parent' || audienceScope === 'class') {
        recipientQuery += ' JOIN parent_students ps ON ps.parent_id = u.id JOIN students s ON s.id = ps.student_id';
      } else if (audienceRole === 'student') {
        recipientQuery += ' JOIN students s ON s.user_id = u.id';
      }
      recipientQuery += ' WHERE u.is_active = TRUE';
      if (audienceRole !== 'all') {
        recipientQuery += ' AND u.role = ?';
        params.push(audienceRole);
      }
      if (audienceScope === 'class') {
        recipientQuery += ' AND s.class_name = ?';
        params.push(req.body.className);
      }
    }
    const [recipients] = await connection.query(recipientQuery, params);
    for (const recipient of recipients) {
      await connection.query('INSERT INTO school_message_recipients (message_id, user_id) VALUES (?, ?) RETURNING user_id', [result.insertId, recipient.id]);
      await connection.query("INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, 'in_app', ?, ?, NOW())", [recipient.id, title, body]);
    }
    await connection.commit();
    const notificationMessage = { title, messageType, body, startsAt: req.body.startsAt || null, endsAt: req.body.endsAt || null };
    for (const recipient of recipients) {
      sendSchoolCommunicationNotification({ recipient, message: notificationMessage }).catch((error) => console.error(`[FKAMS school communication] ${error.message}`));
    }
    res.status(201).json({ id: result.insertId, recipients: recipients.length, message: `${messageType} created for ${recipients.length} recipient(s). Email, SMS, and WhatsApp notifications are being sent.` });
  } catch (error) { await connection.rollback(); if (req.file) fs.rmSync(req.file.path, { force: true }); throw error; } finally { connection.release(); }
});

app.get('/api/school-messages', requireAuth, async (req, res) => {
  const isManager = ['school_admin', 'school_director', 'dos', 'doc'].includes(req.user.role);
  const [rows] = await pool.query(`SELECT sm.id, sm.title, sm.message_type AS messageType, sm.audience_role AS audienceRole, sm.audience_scope AS audienceScope, sm.class_name AS className, sm.body, sm.file_url AS fileUrl, sm.starts_at AS startsAt, sm.ends_at AS endsAt, sm.ended_at AS endedAt, sm.created_at AS createdAt, COUNT(smr.user_id) AS recipientCount, COUNT(smr.viewed_at) AS viewedCount, COUNT(smr.present_at) AS presentCount, MAX(smr.viewed_at) AS viewedAt, MAX(smr.present_at) AS presentAt FROM school_messages sm LEFT JOIN school_message_recipients smr ON smr.message_id = sm.id ${isManager ? '' : 'JOIN school_message_recipients own ON own.message_id = sm.id AND own.user_id = ?'} GROUP BY sm.id ORDER BY sm.created_at DESC`, isManager ? [] : [req.user.sub]);
  res.json({ messages: rows });
});

app.patch('/api/school-messages/:id/view', requireAuth, async (req, res) => {
  const [result] = await pool.query('UPDATE school_message_recipients SET viewed_at = COALESCE(viewed_at, NOW()) WHERE message_id = ? AND user_id = ?', [req.params.id, req.user.sub]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Message not found for this user.' }); res.json({ message: 'Message marked as viewed.' });
});

app.patch('/api/school-messages/:id/present', requireAuth, async (req, res) => {
  const [[recipient]] = await pool.query(`SELECT sm.id, sm.title, sm.message_type AS messageType, sm.body, sm.starts_at AS startsAt, sm.ends_at AS endsAt,
    smr.present_at AS presentAt, u.full_name AS fullName, u.email, u.phone
    FROM school_message_recipients smr JOIN school_messages sm ON sm.id = smr.message_id JOIN users u ON u.id = smr.user_id
    WHERE sm.id = ? AND smr.user_id = ? LIMIT 1`, [req.params.id, req.user.sub]);
  if (!recipient || recipient.messageType !== 'meeting') return res.status(404).json({ error: 'Meeting invitation not found.' });
  if (recipient.presentAt) return res.json({ message: 'Meeting attendance was already recorded.' });
  const [result] = await pool.query('UPDATE school_message_recipients SET present_at = NOW(), viewed_at = COALESCE(viewed_at, NOW()) WHERE message_id = ? AND user_id = ? AND present_at IS NULL', [req.params.id, req.user.sub]);
  if (!result.affectedRows) return res.json({ message: 'Meeting attendance was already recorded.' });
  await sendSchoolCommunicationNotification({ recipient, message: recipient, outcome: 'present' });
  res.json({ message: 'Attendance recorded. A confirmation was sent by email, SMS, and WhatsApp.' });
});

app.get('/api/school-messages/:id/recipients', requireAuth, authorize('school_admin', 'dos', 'doc'), async (req, res) => {
  const [rows] = await pool.query(`SELECT smr.user_id AS userId, u.full_name AS fullName, u.role, u.email,
    smr.viewed_at AS viewedAt, smr.present_at AS presentAt
    FROM school_message_recipients smr JOIN users u ON u.id = smr.user_id
    WHERE smr.message_id = ? ORDER BY u.full_name`, [req.params.id]);
  const [[message]] = await pool.query('SELECT id, title, message_type AS messageType, notes_html AS notesHtml FROM school_messages WHERE id = ?', [req.params.id]);
  if (!message) return res.status(404).json({ error: 'Communication not found.' });
  res.json({ message, recipients: rows });
});

app.patch('/api/school-messages/:id/recipients/:userId/present', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const [[recipient]] = await pool.query(`SELECT sm.id, sm.title, sm.message_type AS messageType, sm.body, sm.starts_at AS startsAt, sm.ends_at AS endsAt,
    smr.present_at AS presentAt, u.full_name AS fullName, u.email, u.phone
    FROM school_message_recipients smr JOIN school_messages sm ON sm.id = smr.message_id JOIN users u ON u.id = smr.user_id
    WHERE sm.id = ? AND smr.user_id = ? LIMIT 1`, [req.params.id, req.params.userId]);
  if (!recipient || recipient.messageType !== 'meeting') return res.status(404).json({ error: 'Invited meeting attendee not found.' });
  if (recipient.presentAt) return res.json({ message: 'Presence was already recorded.' });
  const [result] = await pool.query('UPDATE school_message_recipients SET present_at = NOW(), viewed_at = COALESCE(viewed_at, NOW()) WHERE message_id = ? AND user_id = ? AND present_at IS NULL', [req.params.id, req.params.userId]);
  if (!result.affectedRows) return res.json({ message: 'Presence was already recorded.' });
  await sendSchoolCommunicationNotification({ recipient, message: recipient, outcome: 'present' });
  res.json({ message: 'Presence marked. A confirmation was sent by email, SMS, and WhatsApp.' });
});

app.patch('/api/school-messages/:id/notes', requireAuth, authorize('school_admin', 'dos'), upload.single('file'), async (req, res) => {
  const notesHtml = String(req.body?.notesHtml || '').trim();
  const fileUrl = req.file ? `/uploads/${req.file.filename}` : null;
  const [result] = await pool.query("UPDATE school_messages SET notes_html = ?, file_url = COALESCE(?, file_url) WHERE id = ? AND message_type = 'meeting'", [notesHtml || null, fileUrl, req.params.id]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Meeting not found.' });
  res.json({ message: 'Meeting notes saved.' });
});

app.patch('/api/school-messages/:id/end', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const [[meeting]] = await pool.query('SELECT id, title, body, message_type AS messageType, starts_at AS startsAt, ends_at AS endsAt, ended_at AS endedAt FROM school_messages WHERE id = ? LIMIT 1', [req.params.id]);
  if (!meeting || meeting.messageType !== 'meeting') return res.status(404).json({ error: 'Meeting not found.' });
  if (meeting.endedAt) return res.json({ message: 'Meeting was already closed.' });
  const [result] = await pool.query('UPDATE school_messages SET ended_at = NOW() WHERE id = ? AND message_type = \'meeting\' AND ended_at IS NULL', [req.params.id]);
  if (!result.affectedRows) return res.json({ message: 'Meeting was already closed.' });
  const [absent] = await pool.query(`SELECT smr.user_id AS userId, u.full_name AS fullName, u.email, u.phone
    FROM school_message_recipients smr JOIN users u ON u.id = smr.user_id
    WHERE smr.message_id = ? AND smr.present_at IS NULL`, [req.params.id]);
  for (const person of absent) {
    await pool.query("INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, 'in_app', ?, ?, NOW())", [person.userId, 'Meeting absence notice', `You were invited to ${meeting.title} but did not attend.`]);
    sendSchoolCommunicationNotification({ recipient: person, message: meeting, outcome: 'absent' }).catch((error) => console.error(`[FKAMS meeting follow-up] ${error.message}`));
  }
  res.json({ message: 'Meeting closed. Absence notices are being sent by email, SMS, and WhatsApp.', absent: absent.length });
});

app.post('/api/school-messages/:id/resend-unviewed', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const [[message]] = await pool.query('SELECT title, body FROM school_messages WHERE id = ?', [req.params.id]); if (!message) return res.status(404).json({ error: 'Message not found.' });
  const [unviewed] = await pool.query('SELECT smr.user_id AS userId, u.full_name AS fullName, u.email, u.phone FROM school_message_recipients smr JOIN users u ON u.id = smr.user_id WHERE smr.message_id = ? AND smr.viewed_at IS NULL', [req.params.id]);
  for (const person of unviewed) {
    await pool.query("INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, 'in_app', ?, ?, NOW())", [person.userId, message.title, message.body]);
    const results = await Promise.allSettled([
      person.email ? sendPermissionEmail({ to: person.email, subject: message.title, text: message.body, html: `<p>${escapeHtml(message.body)}</p>` }) : Promise.resolve(null),
      person.phone ? sendWhatsAppNotification({ to: person.phone, name: person.fullName, message: `${message.title}\n\n${message.body}` }) : Promise.resolve(null),
    ]);
    results.filter((result) => result.status === 'rejected').forEach((result) => console.error(`[FKAMS school message resend] ${result.reason?.message || 'Message delivery failed.'}`));
  }
  res.json({ message: `Resent to ${unviewed.length} unviewed recipient(s).` });
});

app.get('/api/notices', requireAuth, async (req, res) => {
  const audience = ['all', req.user.role === 'teacher' ? 'teachers' : req.user.role === 'parent' ? 'parents' : 'students'];
  const [rows] = await pool.query('SELECT id, title, body, category, audience, published_at AS publishedAt FROM notices WHERE audience IN (?, ?) ORDER BY published_at DESC', audience);
  res.json({ notices: rows });
});

app.get('/api/publications', async (req, res) => {
  const scope = await resolveClientContentScope(req);
  if (scope.error) return res.status(scope.status).json({ error: scope.error });
  const schoolFilter = scope.schoolId === null ? '' : ' AND school_id = ?';
  const schoolParams = scope.schoolId === null ? [] : [scope.schoolId];
  const [notices] = await runWithSchoolContext(scope.context, () => pool.query(`SELECT id, title, body, category, 'notice' AS kind, published_at AS publishedAt, NULL AS storageKey, NULL AS mimeType FROM notices WHERE audience = 'all'${schoolFilter} ORDER BY published_at DESC`, schoolParams));
  const [documents] = await runWithSchoolContext(scope.context, () => pool.query(`SELECT id, title, category, document_type AS documentType, 'document' AS kind, created_at AS publishedAt, storage_key AS storageKey, mime_type AS mimeType, file_size AS fileSize FROM documents WHERE visibility = 'public'${schoolFilter} ORDER BY created_at DESC`, schoolParams));
  res.json({ publications: [...notices, ...documents].sort((left, right) => new Date(right.publishedAt) - new Date(left.publishedAt)) });
});

app.get('/api/curriculum', async (_req, res) => {
  const [rows] = await pool.query('SELECT id, year_name AS yearName, title, description, file_url AS fileUrl, subject_name AS subjectName, created_at AS createdAt FROM curriculum_items ORDER BY year_name, title');
  res.json({ curriculum: rows });
});

app.post('/api/curriculum', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const error = bodyErrors(req.body, [['yearName', 'Year', 80], ['title', 'Title', 180], ['description', 'Description', 10000]]);
  if (error) return res.status(400).json({ error });
  const [result] = await pool.query('INSERT INTO curriculum_items (year_name, title, description, file_url, subject_name, created_by) VALUES (?, ?, ?, ?, ?, ?)', [req.body.yearName.trim(), req.body.title.trim(), req.body.description.trim(), req.body.fileUrl?.trim() || null, req.body.subjectName?.trim() || null, req.user.sub]);
  res.status(201).json({ id: result.insertId, message: 'Curriculum item saved.' });
});

app.get('/api/news', async (req, res) => {
  const scope = await resolveClientContentScope(req);
  if (scope.error) return res.status(scope.status).json({ error: scope.error });
  const schoolFilter = scope.schoolId === null ? '' : ' WHERE school_id = ?';
  const params = scope.schoolId === null ? [] : [scope.schoolId];
  const [rows] = await runWithSchoolContext(scope.context, () => pool.query(`SELECT id, title, category, description, photo_url AS photoUrl, video_url AS videoUrl, event_date AS eventDate, created_at AS createdAt FROM news_posts${schoolFilter} ORDER BY COALESCE(event_date, created_at) DESC, id DESC`, params));
  res.json({ news: rows });
});

app.post('/api/news', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const error = bodyErrors(req.body, [['title', 'Title', 220], ['description', 'Description', 10000]]);
  if (error) return res.status(400).json({ error });
  const schoolId = await getPublishingSchoolId(req.user);
  if (!schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
  const category = String(req.body.category || 'news').trim().slice(0, 60) || 'news';
  const [result] = await pool.query('INSERT INTO news_posts (school_id, title, category, description, photo_url, video_url, event_date, published_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [schoolId, req.body.title.trim(), category, req.body.description.trim(), req.body.photoUrl?.trim() || null, req.body.videoUrl?.trim() || null, req.body.eventDate || null, req.user.sub]);
  res.status(201).json({ id: result.insertId, message: 'News post published.' });
});

app.post('/api/news/upload', requireAuth, authorize('school_admin', 'dos'), upload.fields([{ name: 'photo', maxCount: 1 }, { name: 'video', maxCount: 1 }]), async (req, res) => {
  const files = req.files || {};
  const error = bodyErrors(req.body, [['title', 'Title', 220], ['description', 'Description', 10000]]);
  if (error) {
    Object.values(files).flat().forEach((file) => fs.rmSync(file.path, { force: true }));
    return res.status(400).json({ error });
  }
  const schoolId = await getPublishingSchoolId(req.user);
  if (!schoolId) {
    Object.values(files).flat().forEach((file) => fs.rmSync(file.path, { force: true }));
    return res.status(403).json({ error: 'This account is not assigned to a school.' });
  }
  const fileUrl = (file) => file ? `${process.env.PUBLIC_API_URL || `http://localhost:${port}`}/uploads/${file.filename}` : null;
  const category = String(req.body.category || 'news').trim().slice(0, 60) || 'news';
  const photoUrl = fileUrl(files.photo?.[0]) || req.body.photoUrl?.trim() || null;
  const videoUrl = fileUrl(files.video?.[0]) || req.body.videoUrl?.trim() || null;
  try {
    const [result] = await pool.query('INSERT INTO news_posts (school_id, title, category, description, photo_url, video_url, event_date, published_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [schoolId, req.body.title.trim(), category, req.body.description.trim(), photoUrl, videoUrl, req.body.eventDate || null, req.user.sub]);
    res.status(201).json({ id: result.insertId, photoUrl, videoUrl, message: 'News post published.' });
  } catch (uploadError) {
    Object.values(files).flat().forEach((file) => fs.rmSync(file.path, { force: true }));
    throw uploadError;
  }
});

app.get('/api/academic-years', requireAuth, authorize('school_admin', 'dos', 'teacher', 'student', 'parent', 'accountant', 'librarian', 'super_admin'), async (_req, res) => {
  const [years] = await pool.query('SELECT id, name, start_date AS startDate, end_date AS endDate, status, is_current AS isCurrent FROM academic_years ORDER BY start_date DESC');
  res.json({ years });
});
app.get('/api/academic-years/current', requireAuth, authorize('school_admin', 'dos', 'teacher', 'student', 'parent', 'accountant', 'librarian', 'super_admin'), async (_req, res) => {
  const [[year]] = await pool.query('SELECT id, name, start_date AS startDate, end_date AS endDate, status, is_current AS isCurrent FROM academic_years WHERE is_current = TRUE LIMIT 1');
  res.json(year || null);
});
app.get('/api/academic-years/:id', requireAuth, authorize('school_admin', 'dos', 'teacher', 'student', 'parent', 'accountant', 'librarian', 'super_admin'), async (req, res) => {
  const [[year]] = await pool.query('SELECT id, name, start_date AS startDate, end_date AS endDate, status, is_current AS isCurrent FROM academic_years WHERE id = ? LIMIT 1', [Number(req.params.id)]);
  if (!year) return res.status(404).json({ error: 'Academic year not found.' });
  const [terms] = await pool.query('SELECT id, term_number AS termNumber, name, start_date AS startDate, end_date AS endDate, status FROM academic_year_terms WHERE academic_year_id = ? ORDER BY term_number', [year.id]);
  res.json({ ...year, terms });
});
app.post('/api/academic-years', requireAuth, authorize('school_admin', 'dos', 'super_admin'), async (req, res) => {
  const validation = validateAcademicYearPayload(req.body);
  if (validation.error) return res.status(400).json({ error: validation.error });
  const year = validation.value;
  const name = year.name;
  const terms = year.terms;
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[currentYear]] = await connection.query('SELECT id FROM academic_years WHERE is_current = TRUE LIMIT 1');
    if (currentYear && year.setCurrent) {
      await connection.rollback();
      return res.status(409).json({ error: 'Close and archive the current academic year before creating or activating its successor.' });
    }
    const [result] = await connection.query('INSERT INTO academic_years (name, start_date, end_date, status, is_current, created_by) VALUES (?, ?, ?, ?, ?, ?)', [name, year.startDate, year.endDate, year.setCurrent ? 'active' : 'planning', year.setCurrent, req.user.sub]);
    for (let index = 0; index < terms.length; index += 1) {
      const term = terms[index];
      await connection.query('INSERT INTO academic_year_terms (academic_year_id, term_number, name, start_date, end_date) VALUES (?, ?, ?, ?, ?)', [result.insertId, index + 1, term.name, term.startDate, term.endDate]);
    }
    await connection.commit();
    res.status(201).json({ id: result.insertId, message: 'Academic year created.' });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY' || error.code === '23505') return res.status(409).json({ error: 'That academic year already exists.' });
    throw error;
  } finally { connection.release(); }
});
app.patch('/api/academic-years/:id', requireAuth, authorize('school_admin', 'dos'), async (req, res) => { const [result] = await pool.query('UPDATE academic_years SET name = COALESCE(?, name), start_date = COALESCE(?, start_date), end_date = COALESCE(?, end_date) WHERE id = ?', [req.body.name?.trim() || null, req.body.startDate || null, req.body.endDate || null, Number(req.params.id)]); if (!result.affectedRows) return res.status(404).json({ error: 'Academic year not found.' }); res.json({ message: 'Academic year updated.' }); });
app.post('/api/academic-years/:id/set-current', requireAuth, authorize('school_admin', 'dos', 'super_admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'A valid academic year id is required.' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[year]] = await connection.query('SELECT id, status FROM academic_years WHERE id = ? LIMIT 1', [id]);
    if (!year) {
      await connection.rollback();
      return res.status(404).json({ error: 'Academic year not found.' });
    }
    if (year.status === 'closed') {
      await connection.rollback();
      return res.status(409).json({ error: 'A closed academic year cannot be made current.' });
    }
    const [[currentYear]] = await connection.query('SELECT id FROM academic_years WHERE is_current = TRUE LIMIT 1');
    if (currentYear && Number(currentYear.id) !== id) {
      await connection.rollback();
      return res.status(409).json({ error: 'Close and archive the current academic year before switching years.' });
    }
    await connection.query("UPDATE academic_years SET is_current = TRUE, status = CASE WHEN status = 'planning' THEN 'active' ELSE status END WHERE id = ?", [id]);
    await connection.commit();
    res.json({ message: 'Current academic year updated.' });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
});
app.post('/api/academic-years/:id/reopen', requireAuth, authorize('school_admin', 'dos'), async (req, res) => { const [result] = await pool.query("UPDATE academic_years SET status = 'planning' WHERE id = ?", [Number(req.params.id)]); if (!result.affectedRows) return res.status(404).json({ error: 'Academic year not found.' }); res.json({ message: 'Academic year reopened.' }); });
app.delete('/api/academic-years/:id', requireAuth, authorize('school_admin', 'dos'), async (req, res) => { const [result] = await pool.query('DELETE FROM academic_years WHERE id = ? AND is_current = FALSE', [Number(req.params.id)]); if (!result.affectedRows) return res.status(409).json({ error: 'Current or missing academic year cannot be deleted.' }); res.json({ message: 'Academic year deleted.' }); });

function normalizeSchoolTimetable(body) {
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  const level = typeof body?.level === 'string' ? body.level.trim() : '';
  const columns = body?.columns;
  const rows = body?.rows;
  if (!title || title.length > 120) return { error: 'Timetable name is required and must be at most 120 characters.' };
  if (level.length > 80) return { error: 'Class or level must be at most 80 characters.' };
  if (!Array.isArray(columns) || columns.length < 2 || columns.length > 20) return { error: 'A timetable must have between 2 and 20 columns.' };
  const seenKeys = new Set();
  const normalizedColumns = [];
  for (const column of columns) {
    const key = typeof column?.key === 'string' ? column.key.trim() : '';
    const label = typeof column?.label === 'string' ? column.label.trim() : '';
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key) || !label || label.length > 80 || seenKeys.has(key)) {
      return { error: 'Each timetable column needs a unique valid key and a label of at most 80 characters.' };
    }
    seenKeys.add(key);
    normalizedColumns.push({ key, label });
  }
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 100) return { error: 'A timetable must have between 1 and 100 rows.' };
  const normalizedRows = [];
  for (const row of rows) {
    if (!row?.cells || typeof row.cells !== 'object' || Array.isArray(row.cells)) return { error: 'Each timetable row must contain cell values.' };
    const cells = {};
    for (const column of normalizedColumns) {
      const value = row.cells[column.key] ?? '';
      if (typeof value !== 'string' || value.length > 500) return { error: `Each timetable cell must be text of at most 500 characters (${column.label}).` };
      cells[column.key] = value;
    }
    normalizedRows.push({ cells });
  }
  return { timetable: { title, level: level || 'General', columns: normalizedColumns, rows: normalizedRows } };
}

function timetableSchoolId(user) {
  const schoolId = Number(user?.schoolId ?? user?.school_id);
  return Number.isSafeInteger(schoolId) && schoolId > 0 ? schoolId : null;
}

app.get('/api/school-timetables', requireAuth, authorize('school_admin', 'school_director', 'dos', 'teacher', 'student', 'parent', 'doc'), async (req, res) => {
  const schoolId = timetableSchoolId(req.user);
  if (!schoolId) return res.status(403).json({ error: 'This account is not linked to a school timetable.' });
  const [rows] = await pool.query(`SELECT id, title, level, columns_json AS columns, rows_json AS rows, created_at AS createdAt, updated_at AS updatedAt
    FROM school_timetables WHERE school_id = ? ORDER BY updated_at DESC, id DESC`, [schoolId]);
  res.json({ timetables: rows });
});

app.post('/api/school-timetables', requireAuth, authorize('school_admin', 'school_director', 'dos'), async (req, res) => {
  const schoolId = timetableSchoolId(req.user);
  if (!schoolId) return res.status(403).json({ error: 'This account is not linked to a school timetable.' });
  const { timetable, error } = normalizeSchoolTimetable(req.body);
  if (error) return res.status(400).json({ error });
  const [result] = await pool.query(`INSERT INTO school_timetables (school_id, title, level, columns_json, rows_json, created_by)
    VALUES (?, ?, ?, CAST(? AS JSON), CAST(? AS JSON), ?)`, [schoolId, timetable.title, timetable.level, JSON.stringify(timetable.columns), JSON.stringify(timetable.rows), req.user.sub]);
  res.status(201).json({ id: result.insertId, message: 'Timetable created.' });
});

app.put('/api/school-timetables/:id', requireAuth, authorize('school_admin', 'school_director', 'dos'), async (req, res) => {
  const schoolId = timetableSchoolId(req.user);
  const id = Number(req.params.id);
  if (!schoolId) return res.status(403).json({ error: 'This account is not linked to a school timetable.' });
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'A valid timetable id is required.' });
  const { timetable, error } = normalizeSchoolTimetable(req.body);
  if (error) return res.status(400).json({ error });
  const [result] = await pool.query(`UPDATE school_timetables SET title = ?, level = ?, columns_json = CAST(? AS JSON), rows_json = CAST(? AS JSON), updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND school_id = ?`, [timetable.title, timetable.level, JSON.stringify(timetable.columns), JSON.stringify(timetable.rows), id, schoolId]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Timetable not found.' });
  res.json({ message: 'Timetable updated.' });
});

app.delete('/api/school-timetables/:id', requireAuth, authorize('school_admin', 'school_director', 'dos'), async (req, res) => {
  const schoolId = timetableSchoolId(req.user);
  const id = Number(req.params.id);
  if (!schoolId) return res.status(403).json({ error: 'This account is not linked to a school timetable.' });
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'A valid timetable id is required.' });
  const [result] = await pool.query('DELETE FROM school_timetables WHERE id = ? AND school_id = ?', [id, schoolId]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Timetable not found.' });
  res.json({ message: 'Timetable deleted.' });
});

app.get('/api/timetable', requireAuth, authorize('school_admin', 'school_director', 'dos', 'teacher', 'student', 'parent', 'doc'), async (req, res) => {
  const schoolId = getEffectiveSchoolId(req.user);
  if (!Number.isSafeInteger(Number(schoolId)) || Number(schoolId) < 1) {
    return res.status(403).json({ error: 'This account is not assigned to a school timetable.' });
  }
  let query = `SELECT DISTINCT t.id, t.class_id AS classId, c.name AS className, t.subject_id AS subjectId, s.name AS subjectName, t.teacher_id AS teacherId, u.full_name AS teacherName, t.day_of_week AS dayOfWeek, t.starts_at AS startsAt, t.ends_at AS endsAt, t.room FROM timetable_entries t JOIN classes c ON c.id = t.class_id JOIN subjects s ON s.id = t.subject_id JOIN users u ON u.id = t.teacher_id`;
  const params = [];
  if (req.user.role === 'teacher') {
    query += ' WHERE t.teacher_id = ? AND c.school_id = ? AND c.is_active = TRUE';
    params.push(req.user.sub, schoolId);
  } else if (req.user.role === 'student') {
    query += ' JOIN student_classes sc ON sc.class_id = t.class_id JOIN students st ON st.id = sc.student_id WHERE st.user_id = ? AND c.school_id = ? AND c.is_active = TRUE';
    params.push(req.user.sub, schoolId);
  } else if (req.user.role === 'parent') {
    query += ' JOIN student_classes sc ON sc.class_id = t.class_id JOIN parent_students ps ON ps.student_id = sc.student_id WHERE ps.parent_id = ? AND c.school_id = ? AND c.is_active = TRUE';
    params.push(req.user.sub, schoolId);
  } else {
    query += ' WHERE c.school_id = ? AND c.is_active = TRUE';
    params.push(schoolId);
  }
  query += ' ORDER BY t.day_of_week, t.starts_at';
  const [rows] = await pool.query(query, params);
  res.json({ timetable: rows });
});

app.post('/api/timetable', requireAuth, authorize('school_admin', 'school_director', 'dos'), async (req, res) => {
  const ids = ['classId', 'subjectId', 'teacherId'].map((key) => Number(req.body?.[key]));
  const day = Number(req.body?.dayOfWeek);
  const startsAt = String(req.body?.startsAt || '');
  const endsAt = String(req.body?.endsAt || '');
  const timePattern = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;
  const startMatch = startsAt.match(timePattern);
  const endMatch = endsAt.match(timePattern);
  const startMinutes = startMatch ? Number(startMatch[1]) * 60 + Number(startMatch[2]) : -1;
  const endMinutes = endMatch ? Number(endMatch[1]) * 60 + Number(endMatch[2]) : -1;
  if (!ids.every((id) => Number.isSafeInteger(id) && id > 0) || !Number.isInteger(day) || day < 1 || day > 7
    || !startMatch || !endMatch || startMinutes >= endMinutes) {
    return res.status(400).json({ error: 'Choose a class, subject, teacher, day and valid start/end times.' });
  }
  const schoolId = getEffectiveSchoolId(req.user);
  if (!Number.isSafeInteger(Number(schoolId)) || Number(schoolId) < 1) {
    return res.status(403).json({ error: 'This account is not assigned to a school timetable.' });
  }
  const [[schoolClass]] = await pool.query('SELECT id FROM classes WHERE id = ? AND school_id = ? AND is_active = TRUE LIMIT 1', [ids[0], schoolId]);
  if (!schoolClass) return res.status(404).json({ error: 'Class not found in this school.' });
  const [[classSubject]] = await pool.query('SELECT 1 AS valid FROM class_subjects WHERE class_id = ? AND subject_id = ? LIMIT 1', [ids[0], ids[1]]);
  if (!classSubject) return res.status(400).json({ error: 'Choose a subject assigned to this class.' });
  const [[teacher]] = await pool.query("SELECT id FROM users WHERE id = ? AND role = 'teacher' AND is_active = TRUE AND school_id = ? LIMIT 1", [ids[2], schoolId]);
  if (!teacher) return res.status(400).json({ error: 'Choose an active teacher from this school.' });
  const room = typeof req.body?.room === 'string' ? req.body.room.trim() : '';
  if (room.length > 80) return res.status(400).json({ error: 'Room must be at most 80 characters.' });
  const [result] = await pool.query('INSERT INTO timetable_entries (class_id, subject_id, teacher_id, day_of_week, starts_at, ends_at, room) VALUES (?, ?, ?, ?, ?, ?, ?)', [...ids, day, startsAt, endsAt, room || null]);
  res.status(201).json({ id: result.insertId, message: 'Timetable entry created.' });
});

app.put('/api/timetable/:id', requireAuth, authorize('school_admin', 'school_director', 'dos'), async (req, res) => {
  const id = Number(req.params.id);
  const ids = ['classId', 'subjectId', 'teacherId'].map((key) => Number(req.body?.[key]));
  const day = Number(req.body?.dayOfWeek);
  const startsAt = String(req.body?.startsAt || '');
  const endsAt = String(req.body?.endsAt || '');
  const timePattern = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;
  const startMatch = startsAt.match(timePattern);
  const endMatch = endsAt.match(timePattern);
  const startMinutes = startMatch ? Number(startMatch[1]) * 60 + Number(startMatch[2]) : -1;
  const endMinutes = endMatch ? Number(endMatch[1]) * 60 + Number(endMatch[2]) : -1;
  if (!Number.isSafeInteger(id) || id < 1
    || !ids.every((item) => Number.isSafeInteger(item) && item > 0)
    || !Number.isInteger(day) || day < 1 || day > 7
    || !startMatch || !endMatch || startMinutes >= endMinutes) {
    return res.status(400).json({ error: 'Choose a valid lesson, class, subject, teacher, day and start/end times.' });
  }
  const schoolId = getEffectiveSchoolId(req.user);
  if (!Number.isSafeInteger(Number(schoolId)) || Number(schoolId) < 1) {
    return res.status(403).json({ error: 'This account is not assigned to a school timetable.' });
  }
  const [[existing]] = await pool.query(
    `SELECT t.id FROM timetable_entries t
     JOIN classes c ON c.id = t.class_id
     WHERE t.id = ? AND c.school_id = ? AND c.is_active = TRUE LIMIT 1`,
    [id, schoolId],
  );
  if (!existing) return res.status(404).json({ error: 'Timetable lesson not found.' });
  const [[schoolClass]] = await pool.query('SELECT id FROM classes WHERE id = ? AND school_id = ? AND is_active = TRUE LIMIT 1', [ids[0], schoolId]);
  if (!schoolClass) return res.status(404).json({ error: 'Class not found in this school.' });
  const [[classSubject]] = await pool.query('SELECT 1 AS valid FROM class_subjects WHERE class_id = ? AND subject_id = ? LIMIT 1', [ids[0], ids[1]]);
  if (!classSubject) return res.status(400).json({ error: 'Choose a subject assigned to this class.' });
  const [[teacher]] = await pool.query("SELECT id FROM users WHERE id = ? AND role = 'teacher' AND is_active = TRUE AND school_id = ? LIMIT 1", [ids[2], schoolId]);
  if (!teacher) return res.status(400).json({ error: 'Choose an active teacher from this school.' });
  const room = typeof req.body?.room === 'string' ? req.body.room.trim() : '';
  if (room.length > 80) return res.status(400).json({ error: 'Room must be at most 80 characters.' });
  await pool.query(
    'UPDATE timetable_entries SET class_id = ?, subject_id = ?, teacher_id = ?, day_of_week = ?, starts_at = ?, ends_at = ?, room = ? WHERE id = ?',
    [...ids, day, startsAt, endsAt, room || null, id],
  );
  res.json({ message: 'Timetable lesson updated.' });
});

app.delete('/api/timetable/:id', requireAuth, authorize('school_admin', 'school_director', 'dos'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ error: 'A valid timetable lesson id is required.' });
  }
  const schoolId = getEffectiveSchoolId(req.user);
  if (!Number.isSafeInteger(Number(schoolId)) || Number(schoolId) < 1) {
    return res.status(403).json({ error: 'This account is not assigned to a school timetable.' });
  }
  const [[existing]] = await pool.query(
    `SELECT t.id FROM timetable_entries t
     JOIN classes c ON c.id = t.class_id
     WHERE t.id = ? AND c.school_id = ? AND c.is_active = TRUE LIMIT 1`,
    [id, schoolId],
  );
  if (!existing) return res.status(404).json({ error: 'Timetable lesson not found.' });
  await pool.query('DELETE FROM timetable_entries WHERE id = ?', [id]);
  res.json({ message: 'Timetable lesson deleted.' });
});

app.get('/api/teachers', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const schoolId = getEffectiveSchoolId(req.user);
  const scope = schoolId === null ? '' : ' AND u.school_id = ?';
  const [rows] = await pool.query(`SELECT u.id, u.full_name AS fullName, u.email, u.phone, u.is_active AS isActive, tp.employee_number AS employeeNumber, tp.contract_type AS contractType, tp.contract_start AS contractStart, tp.contract_end AS contractEnd, tp.salary FROM users u LEFT JOIN teacher_profiles tp ON tp.user_id = u.id WHERE u.role = 'teacher'${scope} GROUP BY u.id, u.full_name, u.email, u.phone, u.is_active, tp.employee_number, tp.contract_type, tp.contract_start, tp.contract_end, tp.salary ORDER BY u.full_name`, schoolId === null ? [] : [schoolId]);
  res.json({ teachers: rows });
});

app.post('/api/teachers/:id/profile', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const userId = Number(req.params.id);
  const error = bodyErrors(req.body, [['employeeNumber', 'Employee number', 40]]);
  if (error || !Number.isInteger(userId)) return res.status(400).json({ error: error || 'A valid teacher id is required.' });
  const [teacher] = await pool.query("SELECT id FROM users WHERE id = ? AND role = 'teacher'", [userId]);
  if (!teacher.length) return res.status(404).json({ error: 'Teacher not found.' });
  await pool.query('INSERT INTO teacher_profiles (user_id, employee_number, national_id, contract_type, contract_start, contract_end, salary) VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE employee_number = VALUES(employee_number), national_id = VALUES(national_id), contract_type = VALUES(contract_type), contract_start = VALUES(contract_start), contract_end = VALUES(contract_end), salary = VALUES(salary)', [userId, req.body.employeeNumber.trim(), req.body.nationalId?.trim() || null, ['permanent', 'temporary', 'part_time'].includes(req.body.contractType) ? req.body.contractType : 'permanent', req.body.contractStart || null, req.body.contractEnd || null, req.body.salary || null]);
  res.status(201).json({ message: 'Teacher profile saved.' });
});

app.post('/api/staff-attendance', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const userId = Number(req.body?.userId); const statuses = ['present', 'absent', 'late', 'leave'];
  if (!Number.isInteger(userId) || !statuses.includes(req.body?.status)) return res.status(400).json({ error: 'Valid userId and staff attendance status are required.' });
  await pool.query('INSERT INTO staff_attendance (user_id, attendance_date, status, marked_by) VALUES (?, COALESCE(?, CURRENT_DATE), ?, ?) ON DUPLICATE KEY UPDATE status = VALUES(status), marked_by = VALUES(marked_by)', [userId, req.body.date || null, req.body.status, req.user.sub]);
  res.status(201).json({ message: 'Staff attendance saved.' });
});

const departmentAttendanceRoles = ['teacher', 'dos', 'doc', 'accountant', 'librarian', 'security_guard', 'director_of_discipline'];
function isWeekend(date = new Date()) { const day = new Date(date).getDay(); return day === 0 || day === 6; }
function todayDate() { return new Date().toISOString().slice(0, 10); }
function currentTime() { return new Date().toTimeString().slice(0, 8); }
function timeToMinutes(value) { const [hours, minutes] = String(value || '00:00').slice(0, 5).split(':').map(Number); return (hours * 60) + minutes; }
function minutesUntil(target, now = currentTime()) { return timeToMinutes(target) - timeToMinutes(now); }
function departmentAttendanceScore(morningStatus, afternoonStatus) {
  return (morningStatus === 'late' ? 1 : 0) + (afternoonStatus === 'before_time' ? 1 : 0) + (morningStatus === 'inactive' ? 1.5 : 0) + (afternoonStatus === 'inactive' ? 1.5 : 0);
}

async function applyDepartmentScore(connection, userId, difference) {
  await connection.query('INSERT INTO department_attendance_scores (user_id, score) VALUES (?, GREATEST(100.00 - ?::numeric, 0)) ON CONFLICT (user_id) DO UPDATE SET score = GREATEST(department_attendance_scores.score - $3, 0) RETURNING user_id', [userId, Math.max(0, difference), Math.max(0, difference)]);
}

app.get('/api/department-attendance/settings', requireAuth, authorize('school_admin', 'dos', ...departmentAttendanceRoles), async (req, res) => {
  const [[settings]] = await pool.query('SELECT id, location_name AS locationName, latitude, longitude, radius_meters AS radiusMeters, morning_cutoff AS morningCutoff, afternoon_time AS afternoonTime, updated_at AS updatedAt FROM department_attendance_settings WHERE id = 1 LIMIT 1');
  if (settings && departmentAttendanceRoles.includes(req.user.role) && !isWeekend()) {
    const date = todayDate();
    const warningSession = minutesUntil(settings.morningCutoff) >= 0 && minutesUntil(settings.morningCutoff) <= 2
      ? { key: 'morning_warning_sent_date', title: 'Morning attendance deadline warning', message: 'Ihutire gukora attendance kuko igihe cyenda kugera.' }
      : minutesUntil(settings.afternoonTime) >= 0 && minutesUntil(settings.afternoonTime) <= 2
        ? { key: 'afternoon_warning_sent_date', title: 'Afternoon attendance deadline warning', message: 'Ihutire gukora attendance kuko igihe cyenda kugera.' }
        : null;
    if (warningSession) {
      const [[record]] = await pool.query(`SELECT id, ${warningSession.key} AS warningSentDate FROM department_attendance WHERE user_id = ? AND attendance_date = ? LIMIT 1`, [req.user.sub, date]);
      if (record?.warningSentDate !== date) {
        await pool.query(`INSERT INTO department_attendance (user_id, attendance_date, ${warningSession.key}) VALUES (?, ?, ?) ON CONFLICT (user_id, attendance_date) DO UPDATE SET ${warningSession.key} = EXCLUDED.${warningSession.key}`, [req.user.sub, date, date]);
        const [[staffUser]] = await pool.query('SELECT email, phone, full_name AS fullName FROM users WHERE id = ? LIMIT 1', [req.user.sub]);
        await pool.query("INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, 'in_app', ?, ?, NOW())", [req.user.sub, warningSession.title, warningSession.message]);
        const message = `Dear ${staffUser?.fullName || req.user.role}, ${warningSession.message}`;
        const deliveries = await Promise.allSettled([
          staffUser?.email ? sendPermissionEmail({ to: staffUser.email, subject: 'FKAMS attendance reminder', text: message, html: `<p>Dear ${escapeHtml(staffUser.fullName || req.user.role)},</p><p>${escapeHtml(warningSession.message)}</p>` }) : Promise.resolve(null),
          staffUser?.phone ? sendWhatsAppNotification({ to: staffUser.phone, name: staffUser.fullName, message: warningSession.message }) : Promise.resolve(null),
        ]);
        deliveries.filter((delivery) => delivery.status === 'rejected').forEach((delivery) => console.error(`[FKAMS attendance reminder] ${delivery.reason?.message || 'Message delivery failed.'}`));
      }
    }
  }
  res.json({ settings: settings ? { ...settings, morningCutoff: String(settings.morningCutoff).slice(0, 8), afternoonTime: String(settings.afternoonTime).slice(0, 8) } : null });
});

app.put('/api/department-attendance/settings', requireAuth, authorize('school_admin'), async (req, res) => {
  const locationName = String(req.body?.locationName || '').trim();
  const latitude = Number(req.body?.latitude);
  const longitude = Number(req.body?.longitude);
  const radiusMeters = Number(req.body?.radiusMeters || 5);
  const morningCutoff = String(req.body?.morningCutoff || '').trim();
  const afternoonTime = String(req.body?.afternoonTime || '').trim();
  if (!locationName || !Number.isFinite(latitude) || !Number.isFinite(longitude) || !Number.isFinite(radiusMeters) || radiusMeters < 5 || !/^\d{2}:\d{2}(:\d{2})?$/.test(morningCutoff) || !/^\d{2}:\d{2}(:\d{2})?$/.test(afternoonTime)) return res.status(400).json({ error: 'Location, coordinates, radius (at least 5m), and valid morning/afternoon times are required.' });
  await pool.query('INSERT INTO department_attendance_settings (id, location_name, latitude, longitude, radius_meters, morning_cutoff, afternoon_time, updated_by) VALUES (1, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET location_name = EXCLUDED.location_name, latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude, radius_meters = EXCLUDED.radius_meters, morning_cutoff = EXCLUDED.morning_cutoff, afternoon_time = EXCLUDED.afternoon_time, updated_by = EXCLUDED.updated_by', [locationName, latitude, longitude, radiusMeters, morningCutoff, afternoonTime, req.user.sub]);
  res.json({ message: 'Department attendance location and times saved.' });
});

app.get('/api/department-attendance', requireAuth, authorize('school_admin', 'dos', ...departmentAttendanceRoles), async (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : todayDate().slice(0, 7);
  const params = [month];
  if (month === todayDate().slice(0, 7) && !isWeekend()) {
    const [[settings]] = await pool.query('SELECT morning_cutoff, afternoon_time AS afternoonTime FROM department_attendance_settings WHERE id = 1 LIMIT 1');
    const targetRoles = ['school_admin', 'school_director'].includes(req.user.role) ? departmentAttendanceRoles : req.user.role === 'dos' ? ['teacher'] : [req.user.role];
    const [staff] = await pool.query('SELECT id FROM users WHERE is_active = TRUE AND role IN (?)', [targetRoles]);
    if (settings && currentTime() > String(settings.morning_cutoff)) {
      for (const person of staff) {
        const [[existingAttendance]] = await pool.query('SELECT morning_status AS morningStatus, score_deduction AS scoreDeduction FROM department_attendance WHERE user_id = ? AND attendance_date = CURRENT_DATE LIMIT 1', [person.id]);
        await pool.query("INSERT INTO department_attendance (user_id, attendance_date, morning_status, score_deduction) VALUES (?, CURRENT_DATE, 'inactive', 1.5) ON CONFLICT (user_id, attendance_date) DO UPDATE SET morning_status = COALESCE(department_attendance.morning_status, 'inactive'), score_deduction = GREATEST(department_attendance.score_deduction, 1.5)", [person.id]);
        if (!existingAttendance) await applyDepartmentScore(pool, person.id, 1.5);
      }
    }
    const afternoonMinutes = String(settings?.afternoonTime || '13:00:00').slice(0, 5).split(':').map(Number);
    const currentMinutes = String(currentTime()).slice(0, 5).split(':').map(Number);
    if (settings && currentMinutes[0] * 60 + currentMinutes[1] >= afternoonMinutes[0] * 60 + afternoonMinutes[1] + 10) {
      for (const person of staff) {
        const [[existingAfternoon]] = await pool.query('SELECT afternoon_status AS afternoonStatus, score_deduction AS scoreDeduction, morning_status AS morningStatus FROM department_attendance WHERE user_id = ? AND attendance_date = CURRENT_DATE LIMIT 1', [person.id]);
        const nextDeduction = departmentAttendanceScore(existingAfternoon?.morningStatus, 'inactive');
        if (!existingAfternoon) {
          await pool.query("INSERT INTO department_attendance (user_id, attendance_date, afternoon_status, score_deduction) VALUES (?, CURRENT_DATE, 'inactive', ?)", [person.id, nextDeduction]);
          await applyDepartmentScore(pool, person.id, nextDeduction);
        } else if (!existingAfternoon.afternoonStatus) {
          await pool.query("UPDATE department_attendance SET afternoon_status = 'inactive', score_deduction = ? WHERE user_id = ? AND attendance_date = CURRENT_DATE", [nextDeduction, person.id]);
          await applyDepartmentScore(pool, person.id, Math.max(0, nextDeduction - Number(existingAfternoon.scoreDeduction || 0)));
        }
      }
    }
  }
  let query = `SELECT da.id, da.user_id AS userId, u.full_name AS fullName, u.role, da.attendance_date AS attendanceDate,
    da.morning_status AS morningStatus, da.afternoon_status AS afternoonStatus, da.morning_at AS morningAt, da.afternoon_at AS afternoonAt,
    da.latitude, da.longitude, da.distance_meters AS distanceMeters, da.morning_photo_path AS morningPhotoPath,
    da.afternoon_photo_path AS afternoonPhotoPath, da.score_deduction AS scoreDeduction, da.outside_location_attempts AS outsideLocationAttempts,
    da.attendance_settings_updated_at AS attendanceSettingsUpdatedAt,
    COALESCE(das.score, 100) AS scoreRemaining
    FROM department_attendance da JOIN users u ON u.id = da.user_id LEFT JOIN department_attendance_scores das ON das.user_id = da.user_id WHERE DATE_FORMAT(da.attendance_date, '%Y-%m') = ?`;
  if (req.user.role === 'dos') query += " AND u.role = 'teacher'";
  else if (departmentAttendanceRoles.includes(req.user.role)) { query += ' AND da.user_id = ?'; params.push(req.user.sub); }
  query += ' ORDER BY da.attendance_date DESC, u.full_name';
  const [rows] = await pool.query(query, params);
  const memberRoles = ['school_admin', 'school_director'].includes(req.user.role) ? departmentAttendanceRoles : req.user.role === 'dos' ? ['teacher'] : [req.user.role];
  const isIndividualAttendanceRole = departmentAttendanceRoles.includes(req.user.role) && !['school_admin', 'school_director', 'dos'].includes(req.user.role);
  const memberScope = isIndividualAttendanceRole ? ' AND u.id = ?' : '';
  const memberParams = isIndividualAttendanceRole ? [memberRoles, req.user.sub] : [memberRoles];
  const [members] = await pool.query(`SELECT u.id AS userId, u.full_name AS fullName, u.role, COALESCE(das.score, 100) AS scoreRemaining FROM users u LEFT JOIN department_attendance_scores das ON das.user_id = u.id WHERE u.is_active = TRUE AND u.role IN (?)${memberScope} ORDER BY u.full_name`, memberParams);
  res.json({ month, records: rows.filter((row) => !isWeekend(row.attendanceDate)), members });
});

app.patch('/api/department-attendance/:id', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const [rows] = await pool.query('SELECT da.*, u.role FROM department_attendance da JOIN users u ON u.id = da.user_id WHERE da.id = ? LIMIT 1', [req.params.id]);
  const record = rows[0];
  if (!record || (req.user.role === 'dos' && record.role !== 'teacher')) return res.status(404).json({ error: 'Teacher attendance record not found.' });
  const morningStatus = req.body?.morningStatus === null ? null : ['present', 'late', 'inactive', 'outside_location'].includes(req.body?.morningStatus) ? req.body.morningStatus : record.morning_status;
  const afternoonStatus = req.body?.afternoonStatus === null ? null : ['on_time', 'before_time', 'inactive', 'outside_location'].includes(req.body?.afternoonStatus) ? req.body.afternoonStatus : record.afternoon_status;
  const nextDeduction = departmentAttendanceScore(morningStatus, afternoonStatus);
  const difference = nextDeduction - Number(record.score_deduction || 0);
  await pool.query('UPDATE department_attendance SET morning_status = ?, afternoon_status = ?, score_deduction = ? WHERE id = ?', [morningStatus, afternoonStatus, nextDeduction, req.params.id]);
  if (difference > 0) await applyDepartmentScore(pool, record.user_id, difference);
  if (difference < 0) await pool.query('INSERT INTO department_attendance_scores (user_id, score) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET score = LEAST(department_attendance_scores.score + $3, 100)', [record.user_id, 100, Math.abs(difference)]);
  res.json({ message: 'Attendance record updated.' });
});

app.delete('/api/department-attendance/:id', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const [rows] = await pool.query('SELECT da.score_deduction AS scoreDeduction, da.user_id AS userId, u.role FROM department_attendance da JOIN users u ON u.id = da.user_id WHERE da.id = ? LIMIT 1', [req.params.id]);
  const record = rows[0];
  if (!record || (req.user.role === 'dos' && record.role !== 'teacher')) return res.status(404).json({ error: 'Teacher attendance record not found.' });
  await pool.query('DELETE FROM department_attendance WHERE id = ?', [req.params.id]);
  if (Number(record.scoreDeduction) > 0) await pool.query('INSERT INTO department_attendance_scores (user_id, score) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET score = LEAST(department_attendance_scores.score + $3, 100)', [record.userId, 100, record.scoreDeduction]);
  res.json({ message: 'Attendance record deleted.' });
});

app.post('/api/department-attendance/check-in', requireAuth, (req, res, next) => {
  pool.query('SELECT role, is_active AS isActive FROM users WHERE id = ? LIMIT 1', [req.user.sub]).then(([rows]) => {
    const currentUser = rows[0];
    const role = String(currentUser?.role || '').trim().toLowerCase();
    if (!currentUser || !currentUser.isActive) return res.status(403).json({ code: 'USER_NOT_ACTIVE', role, error: 'This account is missing or inactive. Sign in with an active staff account.' });
    if (!['school_admin', 'school_director', ...departmentAttendanceRoles].includes(role)) return res.status(403).json({ code: 'ROLE_NOT_ALLOWED', role, error: `Role '${role || 'unknown'}' cannot record department attendance. Use an admin, teacher, DOC/DOS, accountant, librarian, security guard, or Director of Discipline account.` });
    req.user.role = role;
    next();
  }).catch(next);
}, upload.single('photo'), async (req, res) => {
  const session = req.body?.session === 'afternoon' ? 'afternoon' : 'morning';
  const latitude = Number(req.body?.latitude);
  const longitude = Number(req.body?.longitude);
  const gpsAccuracy = Math.min(50, Math.max(0, Number(req.body?.accuracy || 0)));
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return res.status(400).json({ error: 'Device location is required before taking attendance.' });
  const now = new Date();
  if (isWeekend(now)) return res.status(400).json({ error: 'Department attendance is not recorded on Saturday or Sunday.' });
  const [[settings]] = await pool.query('SELECT *, updated_at AS settingsUpdatedAt FROM department_attendance_settings WHERE id = 1 LIMIT 1');
  if (!settings) return res.status(409).json({ error: 'Admin has not configured the department attendance location and times.' });
  const [[staffUser]] = await pool.query('SELECT email, phone, full_name AS fullName FROM users WHERE id = ? LIMIT 1', [req.user.sub]);
  const distanceMeters = distanceInMeters(latitude, longitude, settings.latitude, settings.longitude);
  const allowedDistance = Number(settings.radius_meters) + gpsAccuracy;
  if (distanceMeters > allowedDistance) {
    const [outside] = await pool.query('INSERT INTO department_attendance (user_id, attendance_date, latitude, longitude, distance_meters, outside_location_attempts) VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT (user_id, attendance_date) DO UPDATE SET latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude, distance_meters = EXCLUDED.distance_meters, outside_location_attempts = department_attendance.outside_location_attempts + 1', [req.user.sub, todayDate(), latitude, longitude, distanceMeters]);
    const [[attempt]] = await pool.query('SELECT outside_location_attempts AS attempts FROM department_attendance WHERE user_id = ? AND attendance_date = ?', [req.user.sub, todayDate()]);
    if (Number(attempt?.attempts) >= 2) {
      const [admins] = await pool.query("SELECT id FROM users WHERE role IN ('school_admin', 'dos') AND is_active = TRUE");
      const title = 'Outside-location attendance attempt';
      const message = `${req.user.full_name || 'A staff member'} attempted department attendance outside ${settings.location_name}.`;
      for (const admin of admins) {
        await pool.query("INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, 'in_app', ?, ?, NOW())", [admin.id, title, message]);
        await sendNotificationToUser({ recipientId: admin.id, title, message, context: 'FKAMS department attendance notification' });
      }
    }
    if (req.file) fs.rmSync(req.file.path, { force: true });
    return res.status(403).json({ code: 'OUTSIDE_ATTENDANCE_LOCATION', distanceMeters: Math.round(distanceMeters), allowedRadiusMeters: Number(settings.radius_meters), gpsAccuracyMeters: Math.round(gpsAccuracy), locationName: settings.location_name, error: `You are ${Math.round(distanceMeters)}m from ${settings.location_name}; the allowed radius is ${Number(settings.radius_meters)}m plus GPS accuracy of about ${Math.round(gpsAccuracy)}m. Move inside the configured attendance location and try again.` });
  }

  const date = todayDate();
  const time = currentTime();
  const connection = await pool.getConnection();
  let existing;
  let morningStatus;
  let afternoonStatus;
  let scoreDeduction;
  let scoreDifference;
  let photoPath = null;
  let scoreRemaining = 100;
  try {
    await connection.beginTransaction();
    const [[lockedAttendance]] = await connection.query('SELECT * FROM department_attendance WHERE user_id = ? AND attendance_date = ? FOR UPDATE', [req.user.sub, date]);
    existing = lockedAttendance;
    const sameSettings = existing?.attendance_settings_updated_at && new Date(existing.attendance_settings_updated_at).getTime() === new Date(settings.settingsUpdatedAt).getTime();
    const sessionStatus = session === 'morning' ? existing?.morning_status : existing?.afternoon_status;
    if (sameSettings && sessionStatus) {
      await connection.rollback();
      return res.status(409).json({ code: 'ATTENDANCE_ALREADY_RECORDED', error: `${session} attendance has already been recorded. Ask admin to change the attendance time setting before recording again.` });
    }
    morningStatus = session === 'morning' ? (time <= String(settings.morning_cutoff) ? 'present' : 'late') : (existing?.morning_status || (time > String(settings.morning_cutoff) ? 'inactive' : null));
    afternoonStatus = session === 'afternoon'
      ? (timeToMinutes(time) > timeToMinutes(settings.afternoon_time) + 10 ? 'inactive' : time >= String(settings.afternoon_time) ? 'on_time' : 'before_time')
      : (existing?.afternoon_status || null);
    const previousDeduction = Number(existing?.score_deduction || 0);
    scoreDeduction = departmentAttendanceScore(morningStatus, afternoonStatus);
    scoreDifference = scoreDeduction - previousDeduction;
    if (req.file) {
      const photoName = `${req.file.filename}.jpg`;
      fs.renameSync(req.file.path, path.join(uploadDirectory, photoName));
      photoPath = `/uploads/${photoName}`;
    }
    await connection.query('INSERT INTO department_attendance (user_id, attendance_date, morning_status, afternoon_status, morning_at, afternoon_at, latitude, longitude, distance_meters, morning_photo_path, afternoon_photo_path, score_deduction, outside_location_attempts, attendance_settings_updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?) ON CONFLICT (user_id, attendance_date) DO UPDATE SET morning_status = EXCLUDED.morning_status, afternoon_status = EXCLUDED.afternoon_status, morning_at = COALESCE(EXCLUDED.morning_at, department_attendance.morning_at), afternoon_at = COALESCE(EXCLUDED.afternoon_at, department_attendance.afternoon_at), latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude, distance_meters = EXCLUDED.distance_meters, morning_photo_path = COALESCE(EXCLUDED.morning_photo_path, department_attendance.morning_photo_path), afternoon_photo_path = COALESCE(EXCLUDED.afternoon_photo_path, department_attendance.afternoon_photo_path), score_deduction = EXCLUDED.score_deduction, attendance_settings_updated_at = EXCLUDED.attendance_settings_updated_at', [req.user.sub, date, morningStatus, afternoonStatus, session === 'morning' ? now : null, session === 'afternoon' ? now : null, latitude, longitude, distanceMeters, session === 'morning' ? photoPath : null, session === 'afternoon' ? photoPath : null, scoreDeduction, settings.settingsUpdatedAt]);
    if (scoreDifference > 0) await applyDepartmentScore(connection, req.user.sub, scoreDifference);
    if (scoreDifference < 0) await connection.query('INSERT INTO department_attendance_scores (user_id, score) VALUES (?, 100) ON CONFLICT (user_id) DO UPDATE SET score = LEAST(department_attendance_scores.score + $2, 100) RETURNING user_id', [req.user.sub, Math.abs(scoreDifference)]);
    const [[scoreRecord]] = await connection.query('SELECT COALESCE(score, 100) AS scoreRemaining FROM department_attendance_scores WHERE user_id = ? LIMIT 1', [req.user.sub]);
    scoreRemaining = Number(scoreRecord?.scoreRemaining ?? 100);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  if (scoreDifference > 0) {
    const subject = morningStatus === 'late' ? 'late morning attendance' : afternoonStatus === 'before_time' ? 'before afternoon time' : 'inactive attendance';
    const scoreMessage = `${scoreDifference} mark(s) were removed because of ${subject}. Remaining score: ${scoreRemaining}/100.`;
    const title = 'Department attendance score notice';
    try {
      await pool.query("INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, 'in_app', ?, ?, NOW())", [req.user.sub, title, scoreMessage]);
      await sendNotificationToUser({ recipientId: req.user.sub, title, message: scoreMessage, context: 'FKAMS department attendance score notification' });
    } catch (error) {
      console.error(`[FKAMS department attendance] Score notification failed: ${error.message}`);
    }
  }
  res.status(201).json({ message: `${session} attendance recorded.`, status: session === 'morning' ? morningStatus : afternoonStatus, scoreDeduction, scoreRemaining, distanceMeters, photoPath });
});
app.post('/api/hr/leave', requireAuth, async (req, res) => { const types = ['annual', 'sick', 'maternity', 'personal', 'other']; const error = bodyErrors(req.body, [['reason', 'Reason', 2000]]); if (error || !types.includes(req.body.leaveType) || !req.body.startsOn || !req.body.endsOn) return res.status(400).json({ error: error || 'Leave type, dates and reason are required.' }); const [result] = await pool.query('INSERT INTO leave_requests (user_id, leave_type, starts_on, ends_on, reason) VALUES (?, ?, ?, ?, ?)', [req.user.sub, req.body.leaveType, req.body.startsOn, req.body.endsOn, req.body.reason.trim()]); res.status(201).json({ id: result.insertId, status: 'pending', message: 'Leave request submitted.' }); });
app.get('/api/hr/leave', requireAuth, authorize('school_admin', 'dos'), async (_req, res) => { const [rows] = await pool.query('SELECT l.id, l.user_id AS userId, u.full_name AS fullName, l.leave_type AS leaveType, l.starts_on AS startsOn, l.ends_on AS endsOn, l.reason, l.status FROM leave_requests l JOIN users u ON u.id = l.user_id ORDER BY l.id DESC'); res.json({ requests: rows }); });
app.patch('/api/hr/leave/:id', requireAuth, authorize('school_admin', 'dos'), async (req, res) => { if (!['approved', 'rejected'].includes(req.body?.status)) return res.status(400).json({ error: 'Status must be approved or rejected.' }); const [result] = await pool.query('UPDATE leave_requests SET status = ?, reviewed_by = ? WHERE id = ?', [req.body.status, req.user.sub, req.params.id]); if (!result.affectedRows) return res.status(404).json({ error: 'Leave request not found.' }); res.json({ message: 'Leave request updated.' }); });

app.post('/api/permission-requests', requireAuth, upload.single('attachment'), async (req, res) => {
  const allowedRoles = ['teacher', 'doctor', 'accountant', 'librarian', 'school_admin', 'school_director', 'dos', 'parent', 'student', 'director_of_discipline'];
  if (!allowedRoles.includes(req.user.role)) return res.status(403).json({ error: 'This role cannot create a permission request.' });
  const title = String(req.body?.title || '').trim();
  const reason = String(req.body?.reason || '').trim();
  const description = String(req.body?.description || '').trim();
  const permissionStart = req.body?.permissionStart || null;
  const permissionEnd = req.body?.permissionEnd || null;
  const studentId = Number(req.body?.studentId || req.body?.student_id || 0);
  let requestSchoolId = null;

  if (!title || !reason) return res.status(400).json({ error: 'Title and reason are required.' });
  let requestStudentId = null;
  if (req.user.role === 'parent') {
    if (!Number.isInteger(studentId) || studentId <= 0) return res.status(400).json({ error: 'Select a child before submitting the permission request.' });
    const [[linkedStudent]] = await pool.query('SELECT student_id FROM parent_students WHERE parent_id = ? AND student_id = ? LIMIT 1', [req.user.sub, studentId]);
    if (!linkedStudent) return res.status(403).json({ error: 'You can only request permission for one of your linked children.' });
    requestStudentId = studentId;
  } else if (req.user.role === 'student') {
    const [[student]] = await pool.query('SELECT id FROM students WHERE user_id = ? LIMIT 1', [req.user.sub]);
    if (!student) return res.status(400).json({ error: 'Student profile is not available for permission requests.' });
    requestStudentId = student.id;
  } else if (req.user.role === 'doctor') {
    const schoolId = getEffectiveSchoolId(req.user);
    if (!schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
    requestSchoolId = schoolId;
    if (!Number.isInteger(studentId) || studentId <= 0) return res.status(400).json({ error: 'Select a student before submitting the permission request.' });
    const [[student]] = await pool.query('SELECT id FROM students WHERE id = ? AND school_id = ? AND status = \'active\' LIMIT 1', [studentId, schoolId]);
    if (!student) return res.status(404).json({ error: 'The selected student was not found in your school.' });
    requestStudentId = student.id;
  } else if (req.user.role === 'director_of_discipline') {
    if (studentId > 0) return res.status(400).json({ error: 'Director of Discipline requests must be submitted for your own account.' });
    requestSchoolId = getEffectiveSchoolId(req.user);
    if (!requestSchoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
  } else {
    requestStudentId = Number(req.body?.studentId) || null;
  }

  if (requestStudentId) {
    const [[studentSchool]] = await pool.query('SELECT school_id AS schoolId FROM students WHERE id = ? LIMIT 1', [requestStudentId]);
    requestSchoolId = Number(studentSchool?.schoolId) || requestSchoolId;
  } else if (!requestSchoolId) {
    requestSchoolId = getEffectiveSchoolId(req.user);
  }

  const attachmentPath = req.file ? `/uploads/${req.file.filename}` : null;
  const qrToken = crypto.randomUUID();
  const [result] = await pool.query(
    'INSERT INTO permission_requests (requester_id, requester_role, student_id, title, reason, description, attachment_path, permission_start, permission_end, qr_token) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [req.user.sub, req.user.role, requestStudentId, title, reason, description || null, attachmentPath, permissionStart || null, permissionEnd || null, qrToken],
  );

  const [admins] = requestSchoolId
    ? await pool.query("SELECT id FROM users WHERE role IN ('school_admin', 'dos', 'director_of_discipline') AND is_active = TRUE AND school_id = ?", [requestSchoolId])
    : await pool.query("SELECT id FROM users WHERE role IN ('school_admin', 'dos') AND is_active = TRUE");
  for (const admin of admins) {
    if (req.user.role === 'director_of_discipline' && Number(admin.id) === Number(req.user.sub)) continue;
    const message = `${req.user.full_name || 'A user'} requested permission: ${title}`;
    await pool.query("INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, 'in_app', ?, ?, NOW())", [admin.id, 'Permission request submitted', message]);
    await sendNotificationToUser({ recipientId: admin.id, title: 'Permission request submitted', message, context: 'FKAMS permission request notification' });
  }

  const request = { id: result.insertId, title, reason, description, permissionStart, permissionEnd, status: 'pending', requesterRole: req.user.role, studentId: requestStudentId, qrToken };
  res.status(201).json({ message: 'Permission request submitted successfully.', request });
});

app.get('/api/permission-requests', requireAuth, async (req, res) => {
  const canViewAll = ['school_admin', 'school_director', 'dos'].includes(req.user.role);
  let query = `
    SELECT pr.id, pr.requester_id AS requesterId, pr.requester_role AS requesterRole, pr.student_id AS studentId,
           pr.title, pr.reason, pr.description, pr.attachment_path AS attachmentPath,
           pr.status, pr.permission_start AS permissionStart, pr.permission_end AS permissionEnd,
           pr.decision_note AS decisionNote, pr.created_at AS createdAt, pr.updated_at AS updatedAt,
           requester.full_name AS requesterName, requester.email AS requesterEmail,
           pr.requester_phone AS requesterPhone,
           student.full_name AS studentName, student.admission_number AS admissionNumber,
           COALESCE(NULLIF(student.photo_key, ''), student_user.photo_key) AS studentPhoto,
           school.school_name AS schoolName, school.school_code AS schoolCode,
           school.logo_url AS schoolLogo,
           approver.full_name AS approvedByName, approver.role AS approvedByRole,
           CASE WHEN pr.status = 'approved' THEN pr.qr_token ELSE NULL END AS qrToken
    FROM permission_requests pr
    LEFT JOIN users requester ON requester.id = pr.requester_id
    LEFT JOIN students student ON student.id = pr.student_id
    LEFT JOIN users student_user ON student_user.id = student.user_id
    LEFT JOIN schools school ON school.id = student.school_id
    LEFT JOIN users approver ON approver.id = pr.approved_by`;
  const params = [];

  if (req.user.role === 'director_of_discipline') {
    const schoolId = getEffectiveSchoolId(req.user);
    if (!schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });
    query += ` WHERE (pr.requester_role = 'student' AND COALESCE(student.school_id, requester.school_id) = ?)
      OR (pr.requester_role = 'director_of_discipline' AND pr.requester_id = ?)`;
    params.push(schoolId, req.user.sub);
  } else if (!canViewAll) {
    if (req.user.role === 'parent') {
      query += ' WHERE (pr.requester_id = ? OR pr.student_id IN (SELECT student_id FROM parent_students WHERE parent_id = ?))';
      params.push(req.user.sub, req.user.sub);
    } else if (req.user.role === 'student') {
      query += ' WHERE pr.student_id IN (SELECT id FROM students WHERE user_id = ?)';
      params.push(req.user.sub);
    } else {
      query += ' WHERE pr.requester_id = ?';
      params.push(req.user.sub);
    }
  }

  query += ' ORDER BY pr.created_at DESC';
  const [rows] = await pool.query(query, params);
  res.json({ requests: rows });
});

app.get('/api/public/permission-slips/:token', async (req, res) => {
  const token = String(req.params.token || '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token)) {
    return res.status(404).json({ error: 'This permission slip is not available.' });
  }
  const [rows] = await pool.query(
    `SELECT pr.id, pr.title, pr.reason, pr.permission_start AS "permissionStart",
       pr.permission_end AS "permissionEnd", pr.created_at AS "createdAt",
       student.full_name AS "studentName", student.admission_number AS "admissionNumber",
       COALESCE(NULLIF(student.photo_key, ''), student_user.photo_key) AS "studentPhoto",
       school.school_name AS "schoolName", school.school_code AS "schoolCode",
       school.logo_url AS "schoolLogo", approver.full_name AS "approvedByName",
       approver.role AS "approvedByRole"
     FROM permission_requests pr
     JOIN students student ON student.id = pr.student_id
     LEFT JOIN users student_user ON student_user.id = student.user_id
     JOIN schools school ON school.id = student.school_id
     LEFT JOIN users approver ON approver.id = pr.approved_by
     WHERE pr.qr_token = ? AND pr.status = 'approved'
     LIMIT 1`,
    [token],
  );
  if (!rows[0]) return res.status(404).json({ error: 'This permission slip is not available or is no longer approved.' });
  return res.json({ permission: rows[0] });
});

app.patch('/api/permission-requests/:id/decision', requireAuth, authorize('school_admin', 'dos', 'director_of_discipline'), async (req, res) => {
  const decision = String(req.body?.status || '').trim();
  const decisionNote = String(req.body?.decisionNote || req.body?.comment || '').trim();
  const permissionStart = req.body?.permissionStart || null;
  const permissionEnd = req.body?.permissionEnd || null;

  if (!['approved', 'denied'].includes(decision)) return res.status(400).json({ error: 'Status must be approved or denied.' });

  const [requestRows] = await pool.query(`SELECT pr.*, COALESCE(student.school_id, requester.school_id) AS requestSchoolId
    FROM permission_requests pr
    LEFT JOIN students student ON student.id = pr.student_id
    LEFT JOIN users requester ON requester.id = pr.requester_id
    WHERE pr.id = ? LIMIT 1`, [req.params.id]);
  const request = requestRows[0];
  if (!request) return res.status(404).json({ error: 'Permission request not found.' });
  if (req.user.role === 'director_of_discipline' && Number(request.requestSchoolId) !== getEffectiveSchoolId(req.user)) {
    return res.status(403).json({ error: 'This permission request is outside your school.' });
  }
  if (req.user.role === 'director_of_discipline' && (request.requester_role !== 'student' || !Number(request.student_id))) {
    return res.status(403).json({ error: 'Director of Discipline can only review student permission requests.' });
  }

  const approvedDateStart = permissionStart || request.permission_start || new Date().toISOString().slice(0, 10);
  const approvedDateEnd = permissionEnd || request.permission_end || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

  const [result] = await pool.query(
    'UPDATE permission_requests SET status = ?, permission_start = ?, permission_end = ?, approved_by = ?, decision_note = ? WHERE id = ?',
    [decision, approvedDateStart, approvedDateEnd, req.user.sub, decisionNote || null, req.params.id],
  );

  if (!result.affectedRows) return res.status(404).json({ error: 'Permission request could not be updated.' });

  const detailedRequest = {
    ...request,
    status: decision,
    permission_start: approvedDateStart,
    permission_end: approvedDateEnd,
    decision_note: decisionNote || null,
    approved_by_name: req.user.full_name,
    approved_by_role: req.user.role,
  };
  const recipientIds = new Set([request.requester_id]);
  if (request.student_id) {
    const [[student]] = await pool.query('SELECT user_id FROM students WHERE id = ? LIMIT 1', [request.student_id]);
    if (student?.user_id) recipientIds.add(student.user_id);
    const [parents] = await pool.query('SELECT parent_id FROM parent_students WHERE student_id = ?', [request.student_id]);
    parents.forEach((parent) => recipientIds.add(parent.parent_id));
  }
  for (const recipientId of recipientIds) {
    await notifyPermissionDecision({ request: detailedRequest, recipientId, status: decision });
  }

  res.json({ message: 'Permission request updated.', request: detailedRequest });
});

app.get('/api/academic-years', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (_req, res) => {
  const [rows] = await pool.query('SELECT id, name, start_date AS startDate, end_date AS endDate, status, is_current AS isCurrent FROM academic_years ORDER BY start_date DESC');
  res.json({ years: rows });
});

app.get('/api/academic-years/current', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (_req, res) => {
  const [[year]] = await pool.query('SELECT id, name, start_date AS startDate, end_date AS endDate, status, is_current AS isCurrent FROM academic_years WHERE is_current = TRUE LIMIT 1');
  res.json(year || null);
});

app.get('/api/academic-years/:id', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (req, res) => {
  const yearId = Number(req.params.id);
  const [[year]] = await pool.query('SELECT id, name, start_date AS startDate, end_date AS endDate, status, is_current AS isCurrent FROM academic_years WHERE id = ? LIMIT 1', [yearId]);
  if (!year) return res.status(404).json({ error: 'Academic year not found.' });
  const [terms] = await pool.query('SELECT id, term_number AS termNumber, name, start_date AS startDate, end_date AS endDate, status FROM academic_year_terms WHERE academic_year_id = ? ORDER BY term_number', [yearId]);
  res.json({ ...year, terms });
});

app.post('/api/academic-years', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const terms = Array.isArray(req.body?.terms) ? req.body.terms.slice(0, 3) : [];
  if (!name || !req.body.startDate || !req.body.endDate || terms.length !== 3) return res.status(400).json({ error: 'Name, dates and exactly three terms are required.' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.query('INSERT INTO academic_years (name, start_date, end_date, status, is_current, created_by) VALUES (?, ?, ?, ?, ?, ?)', [name, req.body.startDate, req.body.endDate, req.body.setCurrent ? 'active' : 'planning', Boolean(req.body.setCurrent), req.user.sub]);
    if (req.body.setCurrent) await connection.query('UPDATE academic_years SET is_current = FALSE WHERE id <> ?', [result.insertId]);
    for (let index = 0; index < terms.length; index += 1) {
      const term = terms[index];
      await connection.query('INSERT INTO academic_year_terms (academic_year_id, term_number, name, start_date, end_date) VALUES (?, ?, ?, ?, ?)', [result.insertId, index + 1, String(term.name || `Term ${index + 1}`).trim(), term.startDate, term.endDate]);
    }
    await connection.commit();
    res.status(201).json({ id: result.insertId, message: 'Academic year created.' });
  } catch (error) { await connection.rollback(); if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'That academic year already exists.' }); throw error; } finally { connection.release(); }
});

app.post('/api/academic-years/:id/set-current', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const yearId = Number(req.params.id);
  const [result] = await pool.query('UPDATE academic_years SET is_current = (id = ?), status = CASE WHEN id = ? AND status = \'planning\' THEN \'active\' ELSE status END', [yearId, yearId]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Academic year not found.' });
  res.json({ message: 'Current academic year updated.' });
});

app.patch('/api/academic-years/:id', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const yearId = Number(req.params.id); const updates = []; const values = [];
  if (req.body.name !== undefined) { updates.push('name = ?'); values.push(String(req.body.name).trim()); }
  if (req.body.startDate !== undefined) { updates.push('start_date = ?'); values.push(req.body.startDate); }
  if (req.body.endDate !== undefined) { updates.push('end_date = ?'); values.push(req.body.endDate); }
  if (!updates.length) return res.status(400).json({ error: 'No academic year fields supplied.' });
  values.push(yearId); const [result] = await pool.query(`UPDATE academic_years SET ${updates.join(', ')} WHERE id = ? `, values);
  if (!result.affectedRows) return res.status(404).json({ error: 'Academic year not found.' });
  res.json({ message: 'Academic year updated.' });
});

app.post('/api/academic-years/:id/terms', requireAuth, authorize('super_admin'), async (req, res) => {
  const yearId = Number(req.params.id);
  if (!Number.isSafeInteger(yearId) || yearId < 1) return res.status(400).json({ error: 'A valid academic year id is required.' });
  if (!Array.isArray(req.body?.terms) || req.body.terms.length !== 3) {
    return res.status(400).json({ error: 'Exactly three terms are required.' });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[year]] = await connection.query(
      'SELECT id, name, start_date, end_date, status, is_current FROM academic_years WHERE id = ? LIMIT 1',
      [yearId],
    );
    if (!year) {
      await connection.rollback();
      return res.status(404).json({ error: 'Academic year not found.' });
    }
    if (year.status !== 'active' || !year.is_current) {
      await connection.rollback();
      return res.status(409).json({ error: 'Terms can only be configured for the current active system year.' });
    }

    const [[existingTerm]] = await connection.query(
      'SELECT id FROM academic_year_terms WHERE academic_year_id = ? LIMIT 1',
      [yearId],
    );
    if (existingTerm) {
      await connection.rollback();
      return res.status(409).json({ error: 'Terms are already configured for this academic year.' });
    }

    const validation = validateAcademicYearPayload({
      name: year.name,
      startDate: year.start_date,
      endDate: year.end_date,
      terms: req.body.terms.map((term) => ({
        name: term?.name,
        startDate: term?.start_date || term?.startDate,
        endDate: term?.end_date || term?.endDate,
      })),
    });
    if (validation.error) {
      await connection.rollback();
      return res.status(400).json({ error: validation.error });
    }

    for (let index = 0; index < validation.value.terms.length; index += 1) {
      const term = validation.value.terms[index];
      await connection.query(
        'INSERT INTO academic_year_terms (academic_year_id, term_number, name, start_date, end_date) VALUES (?, ?, ?, ?, ?)',
        [yearId, index + 1, term.name, term.startDate, term.endDate],
      );
    }
    await connection.commit();
    return res.status(201).json({ message: `Three terms configured for ${year.name}.` });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY' || error.code === '23505') {
      return res.status(409).json({ error: 'Terms are already configured for this academic year.' });
    }
    throw error;
  } finally {
    connection.release();
  }
});

app.post('/api/academic-years/:yearId/terms/:termId/end', requireAuth, authorize('school_admin', 'dos', 'super_admin'), async (req, res) => {
  const yearId = Number(req.params.yearId);
  const termId = Number(req.params.termId);
  if (!Number.isInteger(yearId) || !Number.isInteger(termId)) return res.status(400).json({ error: 'Valid academic year and term ids are required.' });
  if (req.user.role === 'super_admin') {
    const [[year]] = await pool.query('SELECT id, status, is_current FROM academic_years WHERE id = ? LIMIT 1', [yearId]);
    if (!year || year.status !== 'active' || !year.is_current) {
      return res.status(409).json({ error: 'Only terms in the current active system year can be ended.' });
    }
    const [[term]] = await pool.query(
      'SELECT id, term_number, status FROM academic_year_terms WHERE id = ? AND academic_year_id = ? LIMIT 1',
      [termId, yearId],
    );
    if (!term) return res.status(404).json({ error: 'Academic term not found.' });
    if (term.status === 'ended') return res.status(404).json({ error: 'Academic term is already ended.' });
    const [[termCount]] = await pool.query(
      'SELECT COUNT(*) AS total FROM academic_year_terms WHERE academic_year_id = ?',
      [yearId],
    );
    if (Number(termCount?.total || 0) !== 3) {
      return res.status(409).json({ error: 'Configure all three academic terms before ending a term.' });
    }
    const [[nextTerm]] = await pool.query(
      "SELECT MIN(term_number) AS term_number FROM academic_year_terms WHERE academic_year_id = ? AND status <> 'ended'",
      [yearId],
    );
    if (Number(term.term_number) !== Number(nextTerm?.term_number)) {
      return res.status(409).json({ error: 'End academic terms in order, starting with Term 1.' });
    }
  }
  const [result] = await pool.query("UPDATE academic_year_terms SET status = 'ended' WHERE id = ? AND academic_year_id = ? AND status <> 'ended'", [termId, yearId]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Academic term not found or already ended.' });
  const [[summary]] = await pool.query('SELECT COUNT(*) AS total, SUM(status = \'ended\') AS ended FROM academic_year_terms WHERE academic_year_id = ?', [yearId]);
  res.json({ ended: Number(summary.ended || 0), total: Number(summary.total || 0), message: 'Academic term ended.' });
});

app.get('/api/academic-years/:yearId/terms/:termId/details', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (req, res) => {
  const yearId = Number(req.params.yearId);
  const termId = Number(req.params.termId);
  if (!Number.isInteger(yearId) || !Number.isInteger(termId)) return res.status(400).json({ error: 'Valid academic year and term ids are required.' });

  const [[term]] = await pool.query('SELECT id, name, start_date, end_date, status FROM academic_year_terms WHERE id = ? AND academic_year_id = ?', [termId, yearId]);
  if (!term) return res.status(404).json({ error: 'Academic term not found.' });

  const dateRange = [term.start_date, term.end_date];
  const [[studentCount]] = await pool.query('SELECT COUNT(*) AS total FROM students WHERE status = \'active\'');
  const [attendanceRecords] = await pool.query('SELECT a.student_id AS student_id, s.full_name AS student_name, a.attendance_date, a.status FROM attendance a JOIN students s ON s.id = a.student_id WHERE a.attendance_date BETWEEN ? AND ? ORDER BY a.attendance_date DESC LIMIT 500', dateRange);
  const [[attendanceSummary]] = await pool.query("SELECT SUM(status = 'present') AS present, SUM(status = 'absent') AS absent, SUM(status = 'late') AS late, SUM(status = 'excused') AS excused FROM attendance WHERE attendance_date BETWEEN ? AND ?", dateRange);
  const [gradeRecords] = await pool.query('SELECT g.student_id AS student_id, s.full_name AS student_name, sub.name AS subject, g.assessment_name, g.score, g.max_score, g.created_at FROM grades g JOIN students s ON s.id = g.student_id JOIN subjects sub ON sub.id = g.subject_id WHERE g.created_at BETWEEN ? AND DATE_ADD(?, INTERVAL 1 DAY) ORDER BY g.created_at DESC LIMIT 500', dateRange);
  const [[gradeSummary]] = await pool.query('SELECT COUNT(*) AS count, COALESCE(AVG(score), 0) AS average_score FROM grades WHERE created_at BETWEEN ? AND DATE_ADD(?, INTERVAL 1 DAY)', dateRange);
  const [disciplineRecords] = await pool.query('SELECT b.id, b.student_id AS student_id, s.full_name AS student_name, b.category, b.note, b.created_at FROM behavior_records b JOIN students s ON s.id = b.student_id WHERE b.created_at BETWEEN ? AND DATE_ADD(?, INTERVAL 1 DAY) ORDER BY b.created_at DESC LIMIT 500', dateRange);
  const [paymentRecords] = await pool.query('SELECT f.id, f.student_id AS student_id, s.full_name AS student_name, f.amount, f.reference, f.paid_at FROM fees f JOIN students s ON s.id = f.student_id WHERE f.paid_at BETWEEN ? AND DATE_ADD(?, INTERVAL 1 DAY) ORDER BY f.paid_at DESC LIMIT 500', dateRange);

  const bySubject = {};
  gradeRecords.forEach((grade) => {
    if (!bySubject[grade.subject]) bySubject[grade.subject] = { subject: grade.subject, count: 0, score: 0, max_score: 0 };
    bySubject[grade.subject].count += 1;
    bySubject[grade.subject].score += Number(grade.score || 0);
    bySubject[grade.subject].max_score += Number(grade.max_score || 0);
  });

  res.json({
    term,
    student_count: Number(studentCount.total || 0),
    attendance: { ...attendanceSummary, records: attendanceRecords },
    grades: { ...gradeSummary, records: gradeRecords, by_subject: Object.values(bySubject) },
    discipline: { count: disciplineRecords.length, records: disciplineRecords },
    payments: { total_paid: paymentRecords.reduce((total, payment) => total + Number(payment.amount || 0), 0), count: paymentRecords.length, records: paymentRecords },
    events: []
  });
});

app.get('/api/academic-years/:id/preview-close', requireAuth, authorize('super_admin'), async (req, res) => {
  const yearId = Number(req.params.id);
  if (!Number.isInteger(yearId)) return res.status(400).json({ error: 'A valid academic year id is required.' });

  const readPool = pool;
  const [[year]] = await readPool.query('SELECT id, name, status, is_current FROM academic_years WHERE id = ?', [yearId]);
  if (!year) return res.status(404).json({ error: 'Academic year not found.' });
  if (!year.is_current || year.status !== 'active') return res.status(409).json({ error: 'Only the current active academic year can be closed.' });

  const [[terms]] = await readPool.query("SELECT COUNT(*) AS total, SUM(status = 'ended') AS ended FROM academic_year_terms WHERE academic_year_id = ?", [yearId]);
  const totalTerms = Number(terms?.total || 0);
  const endedTerms = Number(terms?.ended || 0);
  res.json({
    year,
    ready_to_close: totalTerms === 3 && endedTerms === 3,
    terms: { total: totalTerms, ended: endedTerms },
    data_source: 'system',
  });
});

app.get('/api/academic-years/:id/archive', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const yearId = Number(req.params.id);
  if (!Number.isInteger(yearId)) return res.status(400).json({ error: 'A valid academic year id is required.' });

  if (archivePool === pool || !(await archiveReadyPromise)) return res.status(503).json({ error: `Archive database "${archiveDatabaseName}" is not ready. Check its connection settings and password.` });
  const schoolId = isPlatformAdminRole(req.user.role) ? null : Number(req.user.schoolId ?? req.user.school_id);
  if (schoolId !== null && (!Number.isSafeInteger(schoolId) || schoolId <= 0)) {
    return res.status(403).json({ error: 'Your account must be assigned to a school to review this archive.' });
  }
  const [[year]] = await pool.query('SELECT id, name, status, start_date AS startDate, end_date AS endDate, is_current AS isCurrent FROM academic_years WHERE id = ? LIMIT 1', [yearId]);
  if (!year) return res.status(404).json({ error: 'Academic year not found.' });

  const [[archive]] = await archivePool.query(`SELECT * FROM ${archiveTable('academic_year_archives')} WHERE academic_year_id = ? ORDER BY created_at DESC LIMIT 1`, [yearId]);
  const [financeRecords] = await archivePool.query(
    `SELECT record_data FROM ${archiveTable('academic_year_archive_records')} WHERE academic_year_id = ? AND source_table = ? AND (?::BIGINT IS NULL OR school_id = ?)`,
    [yearId, 'finance_carry_forward', schoolId, schoolId],
  );
  const schoolScope = '(?::BIGINT IS NULL OR school_id IS NULL OR school_id = ?)';
  const [tableCounts] = await archivePool.query(`SELECT source_table, COUNT(*)::INTEGER AS record_count FROM ${archiveTable('academic_year_archive_records')} WHERE academic_year_id = ? AND ${schoolScope} GROUP BY source_table ORDER BY source_table`, [yearId, schoolId, schoolId]);
  const allowedTables = new Set(tableCounts.map((row) => row.source_table));
  const requestedTable = String(req.query.table || '');
  if (requestedTable && !allowedTables.has(requestedTable)) return res.status(400).json({ error: 'Choose a table included in this archive.' });
  const pageSize = 50;
  const requestedPage = Math.max(0, Number.parseInt(req.query.page, 10) || 0);
  const tableFilter = "(? = '' OR source_table = ?)";
  const [[recordCount]] = await archivePool.query(
    `SELECT COUNT(*) AS total FROM ${archiveTable('academic_year_archive_records')} WHERE academic_year_id = ? AND ${schoolScope} AND ${tableFilter}`,
    [yearId, schoolId, schoolId, requestedTable, requestedTable],
  );
  const [[studentCount]] = await archivePool.query(
    `SELECT COUNT(*) AS total FROM ${archiveTable('academic_year_archive_records')} WHERE academic_year_id = ? AND ${schoolScope} AND source_table = 'students'`,
    [yearId, schoolId, schoolId],
  );
  const page = Math.min(requestedPage, Math.max(Math.ceil(Number(recordCount.total || 0) / pageSize) - 1, 0));
  const [archivedRecords] = await archivePool.query(
    `SELECT source_table, record_data FROM ${archiveTable('academic_year_archive_records')} WHERE academic_year_id = ? AND ${schoolScope} AND ${tableFilter} ORDER BY source_table, id LIMIT ? OFFSET ?`,
    [yearId, schoolId, schoolId, requestedTable, requestedTable, pageSize, page * pageSize],
  );
  const [studentRows] = await archivePool.query(
    `SELECT record_data FROM ${archiveTable('academic_year_archive_records')} WHERE academic_year_id = ? AND ${schoolScope} AND source_table = 'students' ORDER BY id LIMIT 100`,
    [yearId, schoolId, schoolId],
  );
  const financeCarryForward = financeRecords.reduce((summary, row) => ({
    unpaidTotal: summary.unpaidTotal + Number(row.record_data?.unpaidTotal || 0),
    futureUseTotal: summary.futureUseTotal + Number(row.record_data?.futureUseTotal || 0),
    studentsWithBalance: summary.studentsWithBalance + Number(row.record_data?.studentsWithBalance || 0),
    nextAcademicYear: row.record_data?.nextAcademicYear || summary.nextAcademicYear,
  }), { unpaidTotal: 0, futureUseTotal: 0, studentsWithBalance: 0, nextAcademicYear: null });

  const snapshot = buildArchivedYearSnapshot({
    year,
    students: studentRows.map((row) => row.record_data),
    archive,
    finance: {
      unpaid: financeCarryForward.unpaidTotal,
      futureUse: financeCarryForward.futureUseTotal,
    },
  });
  snapshot.finance_carry_forward = financeRecords.length ? financeCarryForward : null;
  snapshot.summary.totalStudents = Number(studentCount.total || 0);
  snapshot.records = archivedRecords;
  snapshot.record_count = Number(recordCount.total || 0);
  snapshot.archived_tables = tableCounts;
  snapshot.page = page;
  snapshot.page_size = pageSize;

  res.json(snapshot);
});

app.post('/api/academic-years/:id/reopen', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const [result] = await pool.query("UPDATE academic_years SET status = 'planning' WHERE id = ?", [Number(req.params.id)]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Academic year not found.' });
  res.json({ message: 'Academic year reopened.' });
});

app.delete('/api/academic-years/:id', requireAuth, authorize('school_admin'), async (req, res) => {
  const [result] = await pool.query('DELETE FROM academic_years WHERE id = ? AND is_current = FALSE', [Number(req.params.id)]);
  if (!result.affectedRows) return res.status(409).json({ error: 'Current or missing academic year cannot be deleted.' });
  res.json({ message: 'Academic year deleted.' });
});

function financeAcademicYear(date = new Date()) {
  const year = date.getFullYear() - (date.getMonth() < 6 ? 1 : 0);
  return `${year}/${year + 1}`;
}

app.get('/api/finance/fee-settings', requireAuth, async (req, res) => {
  if (!['school_admin', 'school_director', 'dos', 'accountant', 'parent'].includes(req.user.role)) {
    return res.status(403).json({ error: 'You do not have permission to view school fee settings.' });
  }
  const schoolId = Number(req.user.schoolId ?? req.user.school_id);
  if (!Number.isSafeInteger(schoolId) || schoolId <= 0) {
    return res.status(403).json({ error: 'Your account must be assigned to a school.' });
  }
  const academicYear = String(req.query.academicYear || financeAcademicYear()).trim();
  if (!/^\d{4}\/\d{4}$/.test(academicYear)) {
    return res.status(400).json({ error: 'Academic year must use the YYYY/YYYY format.' });
  }

  if (req.user.role === 'parent') {
    const [settings] = await pool.query(`
      SELECT DISTINCT ON (setting.class_name) setting.class_name AS "className",
        setting.amount, setting.academic_year AS "academicYear"
      FROM school_fee_class_settings setting
      WHERE setting.school_id = ?
        AND EXISTS (
          SELECT 1 FROM students student
          JOIN parent_students link ON link.student_id = student.id
          WHERE student.school_id = setting.school_id
            AND student.class_name = setting.class_name
            AND link.parent_id = ?
        )
      ORDER BY setting.class_name,
        (setting.academic_year = ?) DESC, setting.academic_year DESC`,
      [schoolId, req.user.sub, academicYear]);
    return res.json({ settings });
  }

  const [settings] = await pool.query(`
    SELECT class_name AS "className", amount, academic_year AS "academicYear"
    FROM school_fee_class_settings
    WHERE school_id = ? AND academic_year = ?
    ORDER BY class_name`,
    [schoolId, academicYear]);
  return res.json({ settings });
});

app.put('/api/finance/fee-settings', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (req, res) => {
  const schoolId = Number(req.user.schoolId ?? req.user.school_id);
  if (!Number.isSafeInteger(schoolId) || schoolId <= 0) {
    return res.status(403).json({ error: 'Your account must be assigned to a school.' });
  }
  const className = String(req.body?.className || '').trim();
  const academicYear = String(req.body?.academicYear || '').trim();
  const amount = Number(req.body?.amount);
  if (!className || className.length > 120 || !/^\d{4}\/\d{4}$/.test(academicYear)
    || !Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Choose a class and academic year, and enter a positive fee amount.' });
  }
  const [[activeClass]] = await pool.query(`
    SELECT id FROM students
    WHERE school_id = ? AND status = 'active' AND class_name = ?
    LIMIT 1`,
    [schoolId, className]);
  if (!activeClass) {
    return res.status(400).json({ error: 'Choose a class with active students in your school.' });
  }
  await pool.query(`
    INSERT INTO school_fee_class_settings
      (school_id, class_name, academic_year, amount, updated_by)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (school_id, class_name, academic_year)
    DO UPDATE SET amount = EXCLUDED.amount, updated_by = EXCLUDED.updated_by,
      updated_at = CURRENT_TIMESTAMP
    RETURNING school_id`,
    [schoolId, className, academicYear, amount, req.user.sub]);
  return res.json({ message: 'School fee amount saved.' });
});

app.get('/api/finance/invoices', requireAuth, async (req, res) => {
  const params = []; let query = 'SELECT i.id, i.student_id AS studentId, st.full_name AS studentName, i.invoice_number AS invoiceNumber, i.description, i.amount, i.due_date AS dueDate, i.status FROM invoices i JOIN students st ON st.id = i.student_id';
  if (req.user.role === 'parent') { query += ' JOIN parent_students ps ON ps.student_id = i.student_id WHERE ps.parent_id = ?'; params.push(req.user.sub); }
  else if (req.user.role === 'student') { query += ' WHERE st.user_id = ?'; params.push(req.user.sub); }
  else if (!['school_admin', 'school_director', 'dos', 'accountant'].includes(req.user.role)) return res.status(403).json({ error: 'You do not have permission to view invoices.' });
  query += ' ORDER BY i.due_date DESC'; const [rows] = await pool.query(query, params); res.json({ invoices: rows });
});

app.post('/api/finance/payments', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (req, res) => {
  const studentId = Number(req.body?.studentId); const amount = Number(req.body?.amount);
  if (!Number.isInteger(studentId) || !Number.isFinite(amount) || amount <= 0 || !req.body.reference?.trim()) return res.status(400).json({ error: 'Student, positive amount and payment reference are required.' });
  const [result] = await pool.query('INSERT INTO fees (student_id, amount, reference) VALUES (?, ?, ?)', [studentId, amount, req.body.reference.trim()]);
  res.status(201).json({ id: result.insertId, message: 'Payment recorded.' });
});
app.get('/api/finance/payments', requireAuth, async (req, res) => {
  const params = []; let query = 'SELECT f.id, f.student_id AS studentId, s.full_name AS studentName, f.amount, f.reference, f.paid_at AS paidAt FROM fees f JOIN students s ON s.id = f.student_id';
  if (req.user.role === 'parent') { query += ' JOIN parent_students ps ON ps.student_id = s.id WHERE ps.parent_id = ?'; params.push(req.user.sub); } else if (req.user.role === 'student') { query += ' WHERE s.user_id = ?'; params.push(req.user.sub); } else if (!['school_admin', 'school_director', 'dos', 'accountant'].includes(req.user.role)) return res.status(403).json({ error: 'You do not have permission to view payments.' });
  query += ' ORDER BY f.paid_at DESC'; const [rows] = await pool.query(query, params); res.json({ payments: rows });
});

app.post('/api/finance/invoices', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (req, res) => {
  const studentId = Number(req.body?.studentId); const amount = Number(req.body?.amount);
  const error = bodyErrors(req.body, [['invoiceNumber', 'Invoice number', 60], ['description', 'Description', 180]]);
  if (error || !Number.isInteger(studentId) || !Number.isFinite(amount) || amount <= 0 || !req.body.dueDate) return res.status(400).json({ error: error || 'Student, positive amount and due date are required.' });
  const [result] = await pool.query('INSERT INTO invoices (student_id, invoice_number, description, amount, due_date, created_by) VALUES (?, ?, ?, ?, ?, ?)', [studentId, req.body.invoiceNumber.trim(), req.body.description.trim(), amount, req.body.dueDate, req.user.sub]);
  res.status(201).json({ id: result.insertId, message: 'Invoice created.' });
});

app.get('/api/finance/expenses', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (req, res) => {
  const schoolId = Number(req.user.schoolId ?? req.user.school_id);
  if (!Number.isSafeInteger(schoolId) || schoolId <= 0) return res.status(403).json({ error: 'Your account must be assigned to a school.' });
  const [rows] = await pool.query(`SELECT expense.id, expense.category, expense.description, expense.amount,
    expense.spent_at AS spentAt, expense.photo_url AS photoUrl, expense.document_url AS documentUrl,
    expense.video_url AS videoUrl, expense.budget_status AS budgetStatus,
    link.budget_id AS budgetId, budget.budget_reference AS budgetReference
    FROM expenses expense
    LEFT JOIN budget_finance_expense_links link
      ON link.school_id = expense.school_id AND link.source_expense_id = expense.id
    LEFT JOIN school_budgets budget
      ON budget.school_id = link.school_id AND budget.id = link.budget_id
    WHERE expense.school_id = ? ORDER BY expense.spent_at DESC, expense.id DESC`, [schoolId]);
  res.json({ expenses: rows });
});
app.post('/api/finance/expenses', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (req, res) => {
  const amount = Number(req.body?.amount); const error = bodyErrors(req.body, [['category', 'Category', 100], ['description', 'Description', 180]]);
  const schoolId = Number(req.user.schoolId ?? req.user.school_id);
  if (!Number.isSafeInteger(schoolId) || schoolId <= 0) return res.status(403).json({ error: 'Your account must be assigned to a school.' });
  if (error || !Number.isFinite(amount) || amount <= 0 || !req.body.spentAt) return res.status(400).json({ error: error || 'Category, description, positive amount and date are required.' });
  const [result] = await pool.query('INSERT INTO expenses (school_id, category, description, amount, spent_at, recorded_by) VALUES (?, ?, ?, ?, ?, ?)', [schoolId, req.body.category.trim(), req.body.description.trim(), amount, req.body.spentAt, req.user.sub]); res.status(201).json({ id: result.insertId, message: 'Expense recorded.' });
});
app.post('/api/finance/expenses/upload', requireAuth, authorize('school_admin', 'dos', 'accountant'), upload.fields([{ name: 'photo', maxCount: 1 }, { name: 'document', maxCount: 1 }, { name: 'video', maxCount: 1 }]), async (req, res) => {
  const amount = Number(req.body?.amount);
  const error = bodyErrors(req.body, [['category', 'Budget', 100], ['description', 'Description', 180]]);
  const schoolId = Number(req.user.schoolId ?? req.user.school_id);
  const files = req.files || {};
  if (error || !Number.isFinite(amount) || amount <= 0 || !req.body.spentAt || !Number.isSafeInteger(schoolId) || schoolId <= 0) {
    Object.values(files).flat().forEach((file) => fs.rmSync(file.path, { force: true }));
    if (!Number.isSafeInteger(schoolId) || schoolId <= 0) return res.status(403).json({ error: 'Your account must be assigned to a school.' });
    return res.status(400).json({ error: error || 'Budget, description, positive amount and date are required.' });
  }
  const fileUrl = (file) => file ? `${process.env.PUBLIC_API_URL || `http://localhost:${port}`}/uploads/${file.filename}` : null;
  try {
    const [result] = await pool.query('INSERT INTO expenses (school_id, category, description, amount, spent_at, recorded_by, photo_url, document_url, video_url, budget_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [schoolId, req.body.category.trim(), req.body.description.trim(), amount, req.body.spentAt, req.user.sub, fileUrl(files.photo?.[0]), fileUrl(files.document?.[0]), fileUrl(files.video?.[0]), ['greater', 'equal', 'less'].includes(req.body.budgetStatus) ? req.body.budgetStatus : 'less']);
    res.status(201).json({ id: result.insertId, message: 'Expense evidence saved.' });
  } catch (error) {
    Object.values(files).flat().forEach((file) => fs.rmSync(file.path, { force: true }));
    throw error;
  }
});
app.get('/api/finance/budgets', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (_req, res) => { const [rows] = await pool.query('SELECT id, name, fiscal_year AS fiscalYear, amount, status, description, photo_url AS photoUrl, document_url AS documentUrl FROM budgets ORDER BY fiscal_year DESC'); res.json({ budgets: rows }); });
app.post('/api/finance/budgets', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (req, res) => { const error = bodyErrors(req.body, [['name', 'Budget name', 120], ['fiscalYear', 'Fiscal year', 20]]); const amount = Number(req.body?.amount); if (error || !Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: error || 'Budget amount must be positive.' }); const [result] = await pool.query('INSERT INTO budgets (name, fiscal_year, amount, status, created_by) VALUES (?, ?, ?, ?, ?)', [req.body.name.trim(), req.body.fiscalYear.trim(), amount, req.body.status === 'approved' ? 'approved' : 'draft', req.user.sub]); res.status(201).json({ id: result.insertId, message: 'Budget saved.' }); });
app.post('/api/finance/budgets/upload', requireAuth, authorize('school_admin', 'dos', 'accountant'), upload.fields([{ name: 'photo', maxCount: 1 }, { name: 'document', maxCount: 1 }]), async (req, res) => { const error = bodyErrors(req.body, [['name', 'Budget name', 120], ['fiscalYear', 'Fiscal year', 20], ['description', 'Description', 10000]]); const amount = Number(req.body?.amount); const files = req.files || {}; if (error || !Number.isFinite(amount) || amount <= 0) { Object.values(files).flat().forEach((file) => fs.rmSync(file.path, { force: true })); return res.status(400).json({ error: error || 'Budget name, description and a positive amount are required.' }); } const fileUrl = (file) => file ? `${process.env.PUBLIC_API_URL || `http://localhost:${port}`}/uploads/${file.filename}` : null; try { const [result] = await pool.query('INSERT INTO budgets (name, fiscal_year, amount, status, created_by, description, photo_url, document_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [req.body.name.trim(), req.body.fiscalYear.trim(), amount, req.body.status === 'approved' ? 'approved' : 'draft', req.user.sub, req.body.description.trim(), fileUrl(files.photo?.[0]), fileUrl(files.document?.[0])]); res.status(201).json({ id: result.insertId, message: 'Budget evidence saved.' }); } catch (uploadError) { Object.values(files).flat().forEach((file) => fs.rmSync(file.path, { force: true })); throw uploadError; } });

app.use('/api/transport', createTransportRouter({
  pool,
  requireAuth,
  authorize,
  jwt,
  jwtSecret,
  runWithSchoolContext,
  sendPermissionEmail,
  sendWhatsAppNotification,
  whatsappDelayMs,
  publicApiUrl: process.env.PUBLIC_API_URL,
  port,
}));
app.use('/api/secretary', createSecretaryRouter({
  pool,
  requireAuth,
  authorize,
  getEffectiveSchoolId,
  uploadDirectory,
  privateUploadDirectory: secretaryPrivateUploadDirectory,
  sendNotificationToUser,
}));
app.use('/api/library', createLibraryRouter({ pool, requireAuth, authorize, uploadDirectory }));
app.use('/api/exam-allocation', createExamAllocationRouter({
  pool, requireAuth, authorize, sendEmail: sendPermissionEmail,
}));
app.use('/api/students-health', createStudentsHealthRouter({
  pool,
  requireAuth,
  uploadDirectory,
  getEffectiveSchoolId,
  sendHealthEmail,
  sendWhatsAppNotification,
  emailConfigured,
  whatsappConfigured: whatsappEnabled,
}));

const mobilePaymentRouter = createMobilePaymentRouter({
  pool,
  requireAuth,
  authorize,
  runWithSchoolContext,
  sendNotificationToUser,
});
app.use('/api/mobile-payments', mobilePaymentRouter);
app.use('/api/kitovupay', mobilePaymentRouter);
app.use('/api/private-files', createPrivateFilesRouter({
  pool,
  requireAuth,
  runWithSchoolContext,
  uploadDirectory,
  startUpgradeCheckout: mobilePaymentRouter.startPrivateFilesUpgrade,
}));
app.use('/api/money-tracking', createMoneyTrackingRouter({
  pool,
  requireAuth,
  authorize,
  runWithSchoolContext,
  sendNotificationToUser,
}));
app.use('/api/pocket-money', createPocketMoneyRouter({
  pool,
  requireAuth,
  authorize,
  runWithSchoolContext,
  sendNotificationToUser,
}));

const ussdHandler = createUssdHandler({
  pool,
  runWithSchoolContext,
  payments: mobilePaymentRouter,
  sendNotificationToUser,
});
app.post('/', ussdHandler);
app.post('/api/ussd', ussdHandler);
app.post('/api/kitovu-ussd', createKitovuUssdHandler({
  pool,
  runWithSchoolContext,
  payments: mobilePaymentRouter,
  isEnabled: () => isKitovuUssdEnabled({ pool, runWithSchoolContext }),
  getAuthorization: () => getKitovuUssdAuthorization({ pool, runWithSchoolContext }),
  getMerchantId: () => getKitovuMerchantId({ pool, runWithSchoolContext }),
}));

const budgetRouter = createBudgetRouter({
  pool,
  requireAuth,
  authorize,
  sendNotificationToUser,
  runWithSchoolContext,
  publicApiUrl: process.env.PUBLIC_API_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${port}`,
});
app.use('/api/budget-management', budgetRouter);

app.use('/api/payroll', createPayrollRouter({
  pool,
  requireAuth,
  authorize,
  getEffectiveSchoolId,
  runWithSchoolContext,
}));

app.use('/api/uniform-finance', createSchoolSupplyFinanceRouter({
  pool,
  requireAuth,
  authorize,
  tablePrefix: 'uniform',
  label: 'uniform',
}));

app.use('/api/finance/payment-summary', createFinancePaymentSummaryRouter({
  pool,
  requireAuth,
  authorize,
  getEffectiveSchoolId,
  isPlatformAdminRole,
}));

app.use('/api/finance/payment-history', createFinancePaymentHistoryRouter({
  pool,
  requireAuth,
  authorize,
  getEffectiveSchoolId,
  isPlatformAdminRole,
  sendPermissionEmail,
  publicAppUrl: allowedOrigin,
  schoolLogoDirectory: schoolUploadDirectory,
}));

app.use('/api/finance/payment-category-changes', createFinancePaymentCategoryChangeRouter({
  pool,
  requireAuth,
  authorize,
  getEffectiveSchoolId,
  isPlatformAdminRole,
  sendPermissionEmail,
  sendWhatsAppNotification,
  publicAppUrl: allowedOrigin,
  schoolLogoDirectory: schoolUploadDirectory,
}));

app.use('/api/material-finance', createSchoolSupplyFinanceRouter({
  pool,
  requireAuth,
  authorize,
  tablePrefix: 'material',
  label: 'school material',
}));

app.use('/api/study-trips', createStudyTripRouter({
  pool,
  requireAuth,
  authorize,
  upload: studyTripUpload,
  runWithSchoolContext,
}));

app.use('/api/feeding', createFeedingRouter({
  pool,
  requireAuth,
  authorize,
  runWithSchoolContext,
}));

app.use('/api/recruitment', createRecruitmentRouter({
  pool,
  requireAuth,
  authorize,
  allowAuthenticationLookup,
  runWithSchoolContext,
  getEffectiveSchoolId,
  uploadDirectory,
  sendEmail: sendPermissionEmail,
  sendWhatsAppNotification,
  frontendOrigin: allowedOrigin,
  jwtSecret,
}));

app.get('/api/inventory', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (_req, res) => { const [rows] = await pool.query("SELECT i.id, i.name, i.category, i.quantity, i.reorder_level AS reorderLevel, i.unit_cost AS unitCost, i.location, COALESCE((SELECT SUM(t.quantity) FROM inventory_transactions t WHERE t.item_id = i.id AND t.type = 'in' AND t.created_at >= date_trunc('month', CURRENT_DATE)::date), 0) AS monthlyAdded FROM inventory_items i ORDER BY i.name"); res.json({ items: rows }); });
app.post('/api/inventory', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (req, res) => { const error = bodyErrors(req.body, [['name', 'Item name', 140], ['category', 'Category', 80]]); const quantity = Number(req.body?.quantity); if (error || !Number.isFinite(quantity) || quantity < 0) return res.status(400).json({ error: error || 'A non-negative quantity is required.' }); const connection = await pool.getConnection(); try { await connection.beginTransaction(); const [result] = await connection.query('INSERT INTO inventory_items (name, category, quantity, reorder_level, unit_cost, location, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)', [req.body.name.trim(), req.body.category.trim(), quantity, Number(req.body.reorderLevel || 0), Number(req.body.unitCost || 0), req.body.location?.trim() || null, req.user.sub]); if (quantity > 0) await connection.query('INSERT INTO inventory_transactions (item_id, type, quantity, note, moved_by) VALUES (?, \'in\', ?, ?, ?)', [result.insertId, quantity, 'Initial stock', req.user.sub]); await connection.commit(); res.status(201).json({ id: result.insertId, message: 'Inventory item created.' }); } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); } });
app.patch('/api/inventory/:id', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (req, res) => { const error = bodyErrors(req.body, [['name', 'Item name', 140], ['category', 'Category', 80]]); const quantity = Number(req.body?.quantity); if (error || !Number.isFinite(quantity) || quantity < 0) return res.status(400).json({ error: error || 'A non-negative quantity is required.' }); const [result] = await pool.query('UPDATE inventory_items SET name = ?, category = ?, quantity = ?, reorder_level = ?, unit_cost = ?, location = ?, updated_by = ? WHERE id = ?', [req.body.name.trim(), req.body.category.trim(), quantity, Number(req.body.reorderLevel || 0), Number(req.body.unitCost || 0), req.body.location?.trim() || null, req.user.sub, Number(req.params.id)]); if (!result.affectedRows) return res.status(404).json({ error: 'Inventory item not found.' }); res.json({ message: 'Inventory item updated.' }); });
app.delete('/api/inventory/:id', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (req, res) => { const [result] = await pool.query('DELETE FROM inventory_items WHERE id = ?', [Number(req.params.id)]); if (!result.affectedRows) return res.status(404).json({ error: 'Inventory item not found.' }); res.json({ message: 'Inventory item deleted.' }); });
app.post('/api/inventory/movements', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (req, res) => { const itemId = Number(req.body?.itemId); const quantity = Number(req.body?.quantity); const type = req.body?.type; if (!Number.isInteger(itemId) || !Number.isInteger(quantity) || quantity < 1 || !['in', 'out'].includes(type)) return res.status(400).json({ error: 'Item, movement type and a positive quantity are required.' }); const connection = await pool.getConnection(); try { await connection.beginTransaction(); const [[item]] = await connection.query('SELECT quantity FROM inventory_items WHERE id = ? FOR UPDATE', [itemId]); if (!item) { await connection.rollback(); return res.status(404).json({ error: 'Inventory item not found.' }); } if (type === 'out' && quantity > Number(item.quantity)) { await connection.rollback(); return res.status(409).json({ error: 'Stock out quantity cannot exceed available stock.' }); } await connection.query('UPDATE inventory_items SET quantity = quantity + ? WHERE id = ?', [type === 'in' ? quantity : -quantity, itemId]); const [result] = await connection.query('INSERT INTO inventory_transactions (item_id, type, quantity, note, moved_by) VALUES (?, ?, ?, ?, ?)', [itemId, type, quantity, req.body.note?.trim() || null, req.user.sub]); await connection.commit(); res.status(201).json({ id: result.insertId, message: 'Stock movement recorded.' }); } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); } });
app.get('/api/inventory/transactions', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (_req, res) => { const [rows] = await pool.query("SELECT it.id, it.item_id AS itemId, i.name AS productName, it.type, it.quantity, it.note, it.created_at AS createdAt, i.quantity AS remainingStock, i.reorder_level AS reorderLevel, CASE WHEN i.quantity = 0 THEN 'out_of_stock' WHEN i.quantity <= i.reorder_level THEN 'low_stock' ELSE 'in_stock' END AS stockStatus FROM inventory_transactions it JOIN inventory_items i ON i.id = it.item_id ORDER BY it.created_at DESC"); res.json({ transactions: rows }); });
app.get('/api/assets', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (_req, res) => { const [rows] = await pool.query('SELECT id, name, asset_tag AS assetTag, category, condition_status AS conditionStatus, location, assigned_to AS assignedTo, acquired_on AS acquiredOn FROM assets ORDER BY name'); res.json({ assets: rows }); });
app.post('/api/assets', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (req, res) => { const error = bodyErrors(req.body, [['name', 'Asset name', 140], ['assetTag', 'Asset tag', 60], ['category', 'Category', 80]]); if (error) return res.status(400).json({ error }); const [result] = await pool.query('INSERT INTO assets (name, asset_tag, category, condition_status, location, assigned_to, acquired_on) VALUES (?, ?, ?, ?, ?, ?, ?)', [req.body.name.trim(), req.body.assetTag.trim(), req.body.category.trim(), ['new', 'good', 'repair', 'retired'].includes(req.body.conditionStatus) ? req.body.conditionStatus : 'good', req.body.location?.trim() || null, req.body.assignedTo || null, req.body.acquiredOn || null]); res.status(201).json({ id: result.insertId, message: 'Asset recorded.' }); });

app.get('/api/documents', requireAuth, async (req, res) => {
  const allowed = {
    school_admin: ['public', 'admin', 'dos', 'staff', 'parent', 'student'],
    super_admin: ['public', 'admin', 'dos', 'staff', 'parent', 'student'],
    school_director: ['public', 'admin', 'dos', 'staff', 'parent', 'student'],
    dos: ['public', 'dos', 'staff', 'parent', 'student'],
    doc: ['public', 'dos', 'staff', 'parent', 'student'],
    teacher: ['staff'],
    accountant: ['staff'],
    librarian: ['staff'],
    parent: ['parent'],
    student: ['student'],
  };
  const visibility = allowed[req.user.role] || [];
  const schoolId = getEffectiveSchoolId(req.user) ?? await getUserSchoolId(req.user.sub);
  const visibilityFilter = visibility.length
    ? `(school_id = ? AND visibility IN (${visibility.map(() => '?').join(', ')})) OR uploaded_by = ?`
    : 'uploaded_by = ?';
  const [rows] = await pool.query(
    `SELECT id, title, category, document_type AS documentType, storage_key AS storageKey, mime_type AS mimeType, file_size AS fileSize, visibility, created_at AS createdAt
      FROM documents
      WHERE ${visibilityFilter}
      ORDER BY created_at DESC`,
    [...(visibility.length ? [schoolId, ...visibility] : []), req.user.sub]
  );
  res.json({ documents: rows });
});
app.post('/api/documents', requireAuth, authorize('school_admin', 'dos', 'doc'), async (req, res) => {
  const error = bodyErrors(req.body, [['title', 'Title', 180], ['storageKey', 'File URL', 255]]);
  const fileSize = Number(req.body?.fileSize || 0);
  const mimeType = String(req.body?.mimeType || 'application/octet-stream').trim().slice(0, 100) || 'application/octet-stream';
  if (error || !Number.isInteger(fileSize) || fileSize < 0) return res.status(400).json({ error: error || 'A valid non-negative file size is required.' });
  const types = ['contract', 'certificate', 'letter', 'policy', 'report', 'other'];
  const visibility = ['public', 'admin', 'dos', 'staff', 'parent', 'student'];
  const schoolId = await getPublishingSchoolId(req.user);
  if (!schoolId) return res.status(403).json({ error: 'Your account must be assigned to a school to publish.' });
  const category = String(req.body.category || 'general').trim().slice(0, 60) || 'general';
  const [result] = await pool.query('INSERT INTO documents (school_id, title, category, document_type, storage_key, mime_type, file_size, visibility, uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [schoolId, req.body.title.trim(), category, types.includes(req.body.documentType) ? req.body.documentType : 'other', req.body.storageKey.trim(), mimeType, fileSize, visibility.includes(req.body.visibility) ? req.body.visibility : 'school_admin', req.user.sub]);
  res.status(201).json({ id: result.insertId, message: 'Document registered.' });
});
app.post('/api/documents/upload', requireAuth, authorize('school_admin', 'dos', 'doc'), upload.single('file'), async (req, res) => {
  const error = bodyErrors(req.body, [['title', 'Title', 180]]);
  const types = ['contract', 'certificate', 'letter', 'policy', 'report', 'other'];
  const visibility = ['public', 'admin', 'dos', 'staff', 'parent', 'student'];
  if (error || !req.file) {
    if (req.file) fs.rmSync(req.file.path, { force: true });
    return res.status(400).json({ error: error || 'Choose a file to upload.' });
  }
  const category = String(req.body.category || 'general').trim().slice(0, 60) || 'general';
  const documentType = types.includes(req.body.documentType) ? req.body.documentType : 'other';
  const documentVisibility = visibility.includes(req.body.visibility) ? req.body.visibility : 'school_admin';
  const schoolId = await getPublishingSchoolId(req.user);
  if (!schoolId) {
    fs.rmSync(req.file.path, { force: true });
    return res.status(403).json({ error: 'Your account must be assigned to a school to publish.' });
  }
  const storageKey = `${process.env.PUBLIC_API_URL || `http://localhost:${port}`}/uploads/${req.file.filename}`;
  try {
    const [result] = await pool.query('INSERT INTO documents (school_id, title, category, document_type, storage_key, mime_type, file_size, visibility, uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [schoolId, req.body.title.trim(), category, documentType, storageKey, req.file.mimetype, req.file.size, documentVisibility, req.user.sub]);
    res.status(201).json({ id: result.insertId, storageKey, message: 'Document uploaded.' });
  } catch (uploadError) {
    fs.rmSync(req.file.path, { force: true });
    throw uploadError;
  }
});

app.get('/api/homework', requireAuth, async (req, res) => { let query = 'SELECT h.id, h.title, h.description, h.class_id AS classId, h.subject_id AS subjectId, h.teacher_id AS teacherId, h.due_date AS dueDate FROM homework h'; const params = []; if (req.user.role === 'teacher') { query += ' WHERE h.teacher_id = ?'; params.push(req.user.sub); } else if (req.user.role === 'student') { query += ' JOIN student_classes sc ON sc.class_id = h.class_id JOIN students s ON s.id = sc.student_id WHERE s.user_id = ?'; params.push(req.user.sub); } else if (req.user.role === 'parent') { query += ' JOIN student_classes sc ON sc.class_id = h.class_id JOIN parent_students ps ON ps.student_id = sc.student_id WHERE ps.parent_id = ?'; params.push(req.user.sub); } query += ' ORDER BY h.due_date'; const [rows] = await pool.query(query, params); res.json({ homework: rows }); });
app.post('/api/homework', requireAuth, authorize('school_admin', 'dos', 'teacher'), async (req, res) => { const ids = [Number(req.body?.classId), Number(req.body?.subjectId)]; const error = bodyErrors(req.body, [['title', 'Title', 180], ['description', 'Description', 5000]]); if (error || !ids.every(Number.isInteger) || !req.body.dueDate) return res.status(400).json({ error: error || 'Class, subject and due date are required.' }); if (req.user.role === 'teacher') { const [assignment] = await pool.query('SELECT 1 FROM teacher_assignments WHERE teacher_id = ? AND class_id = ? AND subject_id = ?', [req.user.sub, ...ids]); if (!assignment.length) return res.status(403).json({ error: 'You can only create homework for your assignments.' }); } const [result] = await pool.query('INSERT INTO homework (title, description, class_id, subject_id, teacher_id, due_date) VALUES (?, ?, ?, ?, ?, ?)', [req.body.title.trim(), req.body.description.trim(), ...ids, req.user.sub, req.body.dueDate]); res.status(201).json({ id: result.insertId, message: 'Homework created.' }); });

app.get('/api/chat/contacts', requireAuth, async (req, res) => {
  const search = String(req.query.q || '').trim().toLowerCase().slice(0, 80);
  const pattern = `%${search}%`;
  const [rows] = await pool.query(`SELECT id, full_name AS fullName, role
    FROM users WHERE is_active = TRUE AND id <> ?
      AND (? = '' OR LOWER(full_name) LIKE ? OR LOWER(username) LIKE ?)
    ORDER BY full_name LIMIT 50`, [req.user.sub, search, pattern, pattern]);
  res.json({ contacts: rows });
});

app.get('/api/chat/conversations', requireAuth, async (req, res) => {
  const [rows] = await pool.query(`SELECT c.id, other.id AS recipientId, other.full_name AS recipientName, other.role AS recipientRole,
      (SELECT m.body FROM chat_messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS lastMessage,
      (SELECT m.attachment_name FROM chat_messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS lastAttachmentName,
      (SELECT m.created_at FROM chat_messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS lastMessageAt,
      (SELECT COUNT(*) FROM chat_messages m WHERE m.conversation_id = c.id AND m.sender_id <> ?
        AND m.created_at > COALESCE(mine.last_read_at, TIMESTAMP 'epoch')) AS unreadCount
    FROM chat_conversations c
    JOIN chat_conversation_members mine ON mine.conversation_id = c.id AND mine.user_id = ?
    JOIN users other ON other.id = CASE WHEN c.user_one_id = ? THEN c.user_two_id ELSE c.user_one_id END
    ORDER BY COALESCE((SELECT MAX(m.created_at) FROM chat_messages m WHERE m.conversation_id = c.id), c.updated_at) DESC`, [req.user.sub, req.user.sub, req.user.sub]);
  res.json({ conversations: rows });
});

app.post('/api/chat/conversations', requireAuth, async (req, res) => {
  const recipientId = Number(req.body?.recipientId);
  if (!Number.isInteger(recipientId) || recipientId <= 0 || recipientId === Number(req.user.sub)) return res.status(400).json({ error: 'Choose another active user to start a chat.' });
  const [[recipient]] = await pool.query('SELECT id FROM users WHERE id = ? AND is_active = TRUE LIMIT 1', [recipientId]);
  if (!recipient) return res.status(404).json({ error: 'Chat recipient not found.' });

  const userOneId = Math.min(Number(req.user.sub), recipientId);
  const userTwoId = Math.max(Number(req.user.sub), recipientId);
  const [conversation] = await pool.query(`INSERT INTO chat_conversations (user_one_id, user_two_id, created_by)
    VALUES (?, ?, ?) ON CONFLICT (user_one_id, user_two_id) DO UPDATE SET updated_at = chat_conversations.updated_at RETURNING id`, [userOneId, userTwoId, req.user.sub]);
  await pool.query('INSERT INTO chat_conversation_members (conversation_id, user_id) VALUES (?, ?) ON CONFLICT (conversation_id, user_id) DO NOTHING RETURNING user_id', [conversation.insertId, userOneId]);
  await pool.query('INSERT INTO chat_conversation_members (conversation_id, user_id) VALUES (?, ?) ON CONFLICT (conversation_id, user_id) DO NOTHING RETURNING user_id', [conversation.insertId, userTwoId]);
  res.status(201).json({ conversationId: conversation.insertId, recipient: { id: recipient.id } });
});

app.get('/api/chat/conversations/:id/messages', requireAuth, async (req, res) => {
  const [[membership]] = await pool.query('SELECT last_read_at AS lastReadAt FROM chat_conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1', [req.params.id, req.user.sub]);
  if (!membership) return res.status(404).json({ error: 'Conversation not found.' });
  const [rows] = await pool.query(`SELECT m.id, m.conversation_id AS conversationId, m.sender_id AS senderId,
      sender.full_name AS senderName, m.body, m.attachment_name AS attachmentName,
      m.attachment_mime_type AS attachmentMimeType, m.reply_to_message_id AS replyToId, m.created_at AS createdAt,
      reply.body AS replyBody, reply.attachment_name AS replyAttachmentName, reply.sender_id AS replySenderId,
      replySender.full_name AS replySenderName
    FROM chat_messages m JOIN users sender ON sender.id = m.sender_id
    LEFT JOIN chat_messages reply ON reply.id = m.reply_to_message_id AND reply.conversation_id = m.conversation_id
    LEFT JOIN users replySender ON replySender.id = reply.sender_id
    WHERE m.conversation_id = ? ORDER BY m.id ASC`, [req.params.id]);
  await pool.query('UPDATE chat_conversation_members SET last_read_at = NOW() WHERE conversation_id = ? AND user_id = ?', [req.params.id, req.user.sub]);
  res.json({ messages: rows });
});

app.post('/api/chat/conversations/:id/messages', requireAuth, chatUpload.single('attachment'), async (req, res) => {
  const body = String(req.body?.body || '').trim();
  const replyToId = req.body?.replyToId ? Number(req.body.replyToId) : null;
  const cleanupUpload = () => { if (req.file) fs.rmSync(req.file.path, { force: true }); };
  if (body.length > 10000 || (!body && !req.file)) { cleanupUpload(); return res.status(400).json({ error: 'Write a message or attach a file (message limit is 10,000 characters).' }); }

  try {
    const [[membership]] = await pool.query('SELECT 1 FROM chat_conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1', [req.params.id, req.user.sub]);
    if (!membership) { cleanupUpload(); return res.status(404).json({ error: 'Conversation not found.' }); }
    if (replyToId) {
      const [[reply]] = await pool.query('SELECT id FROM chat_messages WHERE id = ? AND conversation_id = ? LIMIT 1', [replyToId, req.params.id]);
      if (!reply) { cleanupUpload(); return res.status(400).json({ error: 'The referenced message is not in this conversation.' }); }
    }
    const attachmentName = req.file ? path.basename(req.file.originalname).replace(/[\r\n"]/g, '_').slice(0, 255) : null;
    const [result] = await pool.query(`INSERT INTO chat_messages
      (conversation_id, sender_id, body, attachment_path, attachment_name, attachment_mime_type, reply_to_message_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)`, [req.params.id, req.user.sub, body || null, req.file?.filename || null, attachmentName, req.file?.mimetype || null, replyToId]);
    await pool.query('UPDATE chat_conversations SET updated_at = NOW() WHERE id = ?', [req.params.id]);
    res.status(201).json({ message: { id: result.insertId, conversationId: req.params.id, senderId: req.user.sub, body: body || null, attachmentName, attachmentMimeType: req.file?.mimetype || null, replyToId, createdAt: new Date().toISOString() } });
  } catch (error) {
    cleanupUpload();
    throw error;
  }
});

app.get('/api/chat/messages/:id/attachment', requireAuth, async (req, res) => {
  const [[attachment]] = await pool.query(`SELECT m.attachment_path AS attachmentPath, m.attachment_name AS attachmentName,
      m.attachment_mime_type AS attachmentMimeType
    FROM chat_messages m JOIN chat_conversation_members cm ON cm.conversation_id = m.conversation_id
    WHERE m.id = ? AND cm.user_id = ? LIMIT 1`, [req.params.id, req.user.sub]);
  if (!attachment?.attachmentPath) return res.status(404).json({ error: 'Attachment not found.' });
  const filePath = path.join(chatUploadDirectory, path.basename(attachment.attachmentPath));
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Attachment file is unavailable.' });
  const safeName = String(attachment.attachmentName || 'attachment').replace(/[\r\n"]/g, '_');
  const isMedia = /^(image|video|audio)\//i.test(attachment.attachmentMimeType || '');
  res.type(attachment.attachmentMimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `${isMedia ? 'inline' : 'attachment'}; filename="${safeName}"`);
  res.sendFile(filePath);
});

app.get('/api/notifications', requireAuth, async (req, res) => { const [rows] = await pool.query('SELECT id, channel, title, message, sent_at AS sentAt, read_at AS readAt, created_at AS createdAt FROM notifications WHERE recipient_id = ? ORDER BY created_at DESC LIMIT 100', [req.user.sub]); res.json({ notifications: rows }); });
app.patch('/api/notifications/:id/read', requireAuth, async (req, res) => { const [result] = await pool.query('UPDATE notifications SET read_at = NOW() WHERE id = ? AND recipient_id = ?', [req.params.id, req.user.sub]); if (!result.affectedRows) return res.status(404).json({ error: 'Notification not found.' }); res.json({ message: 'Notification marked as read.' }); });
app.post('/api/notifications', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const recipientId = Number(req.body?.recipientId);
  const error = bodyErrors(req.body, [['title', 'Title', 180], ['message', 'Message', 5000]]);
  const channels = ['in_app', 'email', 'sms', 'whatsapp'];
  if (error || !Number.isInteger(recipientId) || !channels.includes(req.body.channel)) {
    return res.status(400).json({ error: error || 'Recipient, channel, title and message are required.' });
  }
  const [[user]] = await pool.query('SELECT full_name AS fullName, email, phone FROM users WHERE id = ? LIMIT 1', [recipientId]);
  if (!user) return res.status(404).json({ error: 'Notification recipient was not found.' });
  const title = req.body.title.trim();
  const message = req.body.message.trim();
  const [result] = await pool.query(
    'INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, ?, ?, ?, NOW())',
    [recipientId, req.body.channel, title, message],
  );
  const delivery = await sendNotificationToUser({
    recipientId,
    title,
    message,
    context: 'FKAMS manual notification',
    channels: req.body.channel === 'sms'
      ? ['sms']
      : req.body.channel === 'email'
        ? ['email']
        : req.body.channel === 'whatsapp'
          ? ['whatsapp']
          : ['email', 'sms', 'whatsapp'],
  });
  const emailStatus = delivery?.email || (!user.email ? 'missing_contact' : 'not_sent');
  const smsStatus = delivery?.sms || (!user.phone ? 'missing_contact' : 'not_sent');
  const whatsappStatus = delivery?.whatsapp || (!user.phone ? 'missing_contact' : 'not_sent');
  return res.status(201).json({
    id: result.insertId,
    deliveries: { email: emailStatus, sms: smsStatus, whatsapp: whatsappStatus },
    message: `Notification recorded. Email: ${emailStatus}; SMS: ${smsStatus}; WhatsApp: ${whatsappStatus}.`,
  });
});

require('./test-builder-endpoints')({ app, pool, requireAuth, authorize, bodyErrors, positiveNumber, sendNotificationToUser });
require('./announcements-endpoints')({ app, pool, requireAuth });

/* ─── Graduates Endpoints ──────────────────────────────────────── */
app.get('/api/academic-years/graduates', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (req, res) => {
  const yearId = req.query.year_id ? Number(req.query.year_id) : null;
  const trade = typeof req.query.trade === 'string' ? req.query.trade.trim() : null;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : null;
  const limit = Math.min(Number(req.query.limit) || 1000, 5000);

  let query = `
    SELECT 
      sp.id as promotion_id,
  s.id,
  s.user_id,
  s.full_name,
  SUBSTRING_INDEX(s.full_name, ' ', 1) as first_name,
  SUBSTRING_INDEX(s.full_name, ' ', -1) as last_name,
  s.admission_number as reg_number,
  s.photo_key,
  s.class_name as from_level,
  sp.to_level as final_level,
  COALESCE(sp.to_level, sp.from_level) as trade,
  s.academic_year,
  ay.name as academic_year_name,
  ay.start_date,
  ay.end_date,
  s.graduation_date as graduated_at,
  s.graduated_cohort as promotion_notes,
  u.email as contact_email,
  u.phone as contact_phone,
  NULL as address_district,
  NULL as address_sector,
  NULL as guardian_name,
  NULL as guardian_phone
    FROM students s
    LEFT JOIN student_promotions sp ON s.id = sp.student_id
    LEFT JOIN academic_years ay ON sp.academic_year_id = ay.id
    LEFT JOIN users u ON s.user_id = u.id
    WHERE s.status = 'graduated'
  `;
  const params = [];

  if (yearId) {
    query += ' AND sp.academic_year_id = ?';
    params.push(yearId);
  }

  if (trade) {
    query += ' AND (sp.to_level = ? OR s.class_name = ?)';
    params.push(trade, trade);
  }

  if (search) {
    query += ' AND (LOWER(s.full_name) LIKE ? OR LOWER(s.admission_number) LIKE ?)';
    params.push(`% ${search} % `, ` % ${search} % `);
  }

  query += ' ORDER BY ay.start_date DESC, s.full_name ASC LIMIT ?';
  params.push(limit);

  const [students] = await pool.query(query, params);

  // Get distinct years and trades for filters
  const [years] = await pool.query('SELECT DISTINCT ay.id, ay.name FROM academic_years ay JOIN student_promotions sp ON ay.id = sp.academic_year_id ORDER BY ay.start_date DESC');
  const [trades] = await pool.query('SELECT DISTINCT COALESCE(sp.to_level, sp.from_level, s.class_name) as trade FROM students s LEFT JOIN student_promotions sp ON s.id = sp.student_id WHERE s.status = \'graduated\' ORDER BY trade');

  // Group by year and trade
  const groups = [];
  const yearMap = {};

  students.forEach(student => {
    const yearKey = student.academic_year_name || 'Unknown';
    if (!yearMap[yearKey]) {
      yearMap[yearKey] = {
        year_id: student.academic_year_id,
        year_name: yearKey,
        start_date: student.start_date,
        end_date: student.end_date,
        total: 0,
        trades: {}
      };
    }
    const year = yearMap[yearKey];
    const tradeName = student.trade || 'Unassigned';
    if (!year.trades[tradeName]) {
      year.trades[tradeName] = {
        trade: tradeName,
        count: 0,
        students: []
      };
    }
    year.trades[tradeName].students.push(student);
    year.trades[tradeName].count += 1;
    year.total += 1;
  });

  Object.values(yearMap).forEach(year => {
    year.trades = Object.values(year.trades);
    groups.push(year);
  });

  const total = students.length;

  res.json({
    total,
    groups,
    filters: {
      years: years,
      trades: trades.map(t => t.trade).filter(Boolean)
    }
  });
});

app.post('/api/academic-years/:id/close', requireAuth, (req, res, next) => req.user.role === 'super_admin' ? next() : res.status(403).json({ error: 'Super Admin access is required.' }), async (req, res) => {
  const yearId = Number(req.params.id);
  if (archivePool === pool || !(await archiveReadyPromise)) {
    return res.status(503).json({ error: `Archive database "${archiveDatabaseName}" is not ready. Check its connection settings and password.` });
  }
  const connection = await pool.getConnection();
  let archiveConnection;

  try {
    let nextYearData;
    try {
      const parsed = normalizeAcademicYearClosePayload(req.body || {});
      nextYearData = { ...parsed.next_year, set_current: true };
    } catch (error) {
      await connection.rollback();
      return res.status(400).json({ error: error.message || 'Academic year close payload is invalid.' });
    }

    await connection.beginTransaction();

    const [[year]] = await connection.query('SELECT id, name, status, is_current, start_date, end_date FROM academic_years WHERE id = ?', [yearId]);
    if (!year) { await connection.rollback(); return res.status(404).json({ error: 'Academic year not found.' }); }
    if (!year.is_current || year.status !== 'active') {
      await connection.rollback();
      return res.status(409).json({ error: 'Only the current active academic year can be closed.' });
    }
    const [[termSummary]] = await connection.query(
      "SELECT COUNT(*) AS total, SUM(status = 'ended') AS ended FROM academic_year_terms WHERE academic_year_id = ?",
      [yearId],
    );
    if (Number(termSummary?.total || 0) !== 3 || Number(termSummary?.ended || 0) !== 3) {
      await connection.rollback();
      return res.status(409).json({ error: 'End all three academic terms in order before closing the system year.' });
    }

    let nextYearId;
    try {
      const [nextYearResult] = await connection.query(
        'INSERT INTO academic_years (name, start_date, end_date, status, is_current, created_by) VALUES (?, ?, ?, ?, ?, ?)',
        [nextYearData.name.trim(), nextYearData.start_date, nextYearData.end_date, 'planning', 0, req.user.sub]
      );
      nextYearId = nextYearResult.insertId;
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        await connection.rollback();
        return res.status(409).json({ error: 'That next academic year already exists.' });
      }
      throw error;
    }

    for (let i = 0; i < (nextYearData.terms || []).length; i += 1) {
      const term = nextYearData.terms[i];
      await connection.query(
        'INSERT INTO academic_year_terms (academic_year_id, term_number, name, start_date, end_date) VALUES (?, ?, ?, ?, ?)',
        [nextYearId, i + 1, String(term.name || `Term ${i + 1}`).trim(), term.start_date || term.startDate, term.end_date || term.endDate]
      );
    }

    const [studentsSnapshot] = await connection.query(
      'SELECT * FROM students WHERE academic_year = ? ORDER BY id',
      [year.name]
    );

    archiveConnection = await archivePool.getConnection();
    await archiveConnection.beginTransaction();
    const archiveSummary = await archiveAcademicYearSnapshot({
      sourceConnection: connection,
      archiveConnection,
      schema: archiveDatabaseSchema,
      year,
      studentIds: studentsSnapshot.map((student) => Number(student.id)),
      studentsSnapshot,
    });
    await archiveConnection.query(
      `INSERT INTO ${archiveTable('academic_year_archives')} (academic_year_id, archive_name, archive_status, created_by, archive_note) VALUES (?, ?, ?, ?, ?) ON CONFLICT (academic_year_id) DO UPDATE SET archive_name = EXCLUDED.archive_name, archive_status = EXCLUDED.archive_status, created_by = EXCLUDED.created_by, archive_note = EXCLUDED.archive_note, created_at = CURRENT_TIMESTAMP`,
      [yearId, year.name, 'ready', req.user.sub, `Closed-year snapshot: ${archiveSummary.recordCount} records across ${archiveSummary.tableCount} tables.`]
    );
    await archiveConnection.commit();

    await connection.query('UPDATE academic_years SET is_current = FALSE WHERE is_current = TRUE');
    await connection.query("UPDATE academic_years SET status = 'closed', is_current = FALSE WHERE id = ?", [yearId]);
    await connection.query("UPDATE academic_years SET status = 'active', is_current = TRUE WHERE id = ?", [nextYearId]);

    await connection.commit();
    res.json({
      nextYearId,
      archive: {
        database: archiveDatabaseName,
        ...archiveSummary,
      },
      message: 'System academic year closed and the next year is now current. Each school manages its own student and class transitions.',
    });
  } catch (error) {
    await connection.rollback();
    if (archiveConnection) {
      try { await archiveConnection.rollback(); } catch { /* The archive transaction may already be committed. */ }
    }
    console.error(error);
    res.status(503).json({ error: 'Failed to close academic year.' });
  } finally {
    archiveConnection?.release();
    connection.release();
  }
});

app.post('/api/behavior', requireAuth, authorize('school_admin', 'dos', 'teacher', 'director_of_discipline'), async (req, res) => {
  const studentId = Number(req.body?.studentId);
  const categories = ['excellent', 'good', 'needs_improvement', 'discipline'];
  const error = bodyErrors(req.body, [['note', 'Behavior note', 3000]]);
  if (error || !Number.isInteger(studentId) || !categories.includes(req.body.category)) return res.status(400).json({ error: error || 'Student, category and note are required.' });
  if (req.user.role === 'teacher' && !(await teacherCanAccessStudent(req.user.sub, studentId))) return res.status(403).json({ error: 'This student is outside your assignment.' });
  const connection = await pool.getConnection();
  let student;
  let result;
  let deduction;
  let nextScore;
  try {
    await connection.beginTransaction();
    [[student]] = await connection.query('SELECT id, school_id AS schoolId, full_name AS fullName, user_id AS userId, conduct_score AS conductScore FROM students WHERE id = ? FOR UPDATE', [studentId]);
    if (!student) {
      await connection.rollback();
      return res.status(404).json({ error: 'Student not found.' });
    }
    if (req.user.role === 'director_of_discipline' && Number(student.schoolId) !== getEffectiveSchoolId(req.user)) {
      await connection.rollback();
      return res.status(403).json({ error: 'This student is outside your school.' });
    }
    const [[countRow]] = await connection.query("SELECT COUNT(*) AS total FROM behavior_records WHERE student_id = ? AND category = 'needs_improvement'", [studentId]);
    deduction = req.body.category === 'discipline' || (req.body.category === 'needs_improvement' && Number(countRow.total) >= 1) ? 2 : 0;
    nextScore = Math.max(0, Number(student.conductScore ?? 100) - deduction);
    [result] = await connection.query('INSERT INTO behavior_records (student_id, category, note, recorded_by, score_deduction, score_after) VALUES (?, ?, ?, ?, ?, ?)', [studentId, req.body.category, req.body.note.trim(), req.user.sub, deduction, nextScore]);
    await connection.query('UPDATE students SET conduct_score = ?, conduct_updated_at = IF(? > 0, CURRENT_TIMESTAMP, conduct_updated_at) WHERE id = ?', [nextScore, deduction, studentId]);
    if (deduction > 0) {
      const message = `Your conduct score changed by - ${deduction}. Current score: ${nextScore}/100.`;
      if (student.userId) await connection.query('INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, \'in_app\', ?, ?, NOW())', [student.userId, 'Conduct score updated', message]);
      await connection.query('INSERT INTO notifications (recipient_id, channel, title, message, sent_at) SELECT ps.parent_id, \'in_app\', ?, ?, NOW() FROM parent_students ps WHERE ps.student_id = ?', ['Student conduct score updated', `${student.fullName}: ${message}`, studentId]);
    }
    await connection.commit();
  } catch (behaviorError) {
    await connection.rollback();
    throw behaviorError;
  } finally {
    connection.release();
  }
  if (deduction > 0) {
    const recipients = [];
    if (student.userId) recipients.push(sendNotificationToUser({
      recipientId: student.userId,
      title: 'Conduct score updated',
      message: `Your conduct score changed by - ${deduction}. Current score: ${nextScore}/100.`,
      context: 'FKAMS student conduct notification',
    }));
    const [parents] = await pool.query('SELECT parent_id AS id FROM parent_students WHERE student_id = ?', [studentId]);
    recipients.push(...parents.map((parent) => sendNotificationToUser({
      recipientId: parent.id,
      title: 'Student conduct score updated',
      message: `${student.fullName}: Your conduct score changed by - ${deduction}. Current score: ${nextScore}/100.`,
      context: 'FKAMS student conduct notification',
    })));
    await Promise.allSettled(recipients);
  }
  res.status(201).json({ id: result.insertId, deduction, score: nextScore, message: deduction ? `Behavior record saved. ${deduction} points deducted.` : 'Behavior record saved.' });
});
app.delete('/api/behavior/:id', requireAuth, authorize('school_admin', 'dos', 'teacher', 'director_of_discipline'), async (req, res) => { const recordId = Number(req.params.id); if (!Number.isInteger(recordId)) return res.status(400).json({ error: 'A valid behavior record id is required.' }); const [records] = await pool.query('SELECT b.student_id AS studentId, s.school_id AS schoolId FROM behavior_records b JOIN students s ON s.id = b.student_id WHERE b.id = ?', [recordId]); if (!records[0]) return res.status(404).json({ error: 'Behavior record not found.' }); if (req.user.role === 'director_of_discipline' && Number(records[0].schoolId) !== getEffectiveSchoolId(req.user)) return res.status(403).json({ error: 'This student is outside your school.' }); if (req.user.role === 'teacher' && !(await teacherCanAccessStudent(req.user.sub, records[0].studentId))) return res.status(403).json({ error: 'This student is outside your assignment.' }); const studentId = records[0].studentId; const [result] = await pool.query('DELETE FROM behavior_records WHERE id = ?', [recordId]); if (!result.affectedRows) return res.status(404).json({ error: 'Behavior record not found.' }); const [[counts]] = await pool.query("SELECT SUM(category = 'discipline') AS disciplineCount, SUM(category = 'needs_improvement') AS needsCount FROM behavior_records WHERE student_id = ?", [studentId]); const restoredScore = Math.max(0, 100 - (Number(counts.disciplineCount || 0) * 2) - (Math.max(0, Number(counts.needsCount || 0) - 1) * 2)); await pool.query('UPDATE students SET conduct_score = ?, conduct_updated_at = CURRENT_TIMESTAMP WHERE id = ?', [restoredScore, studentId]); res.json({ score: restoredScore, message: 'Behavior record deleted.' }); });
app.get('/api/behavior', requireAuth, async (req, res) => { const studentId = Number(req.query.studentId); if (!Number.isInteger(studentId)) return res.status(400).json({ error: 'studentId is required.' }); if (req.user.role === 'teacher' && !(await teacherCanAccessStudent(req.user.sub, studentId))) return res.status(403).json({ error: 'This student is outside your assignment.' }); if (req.user.role === 'student' && (await getStudentForUser(req.user)) !== studentId) return res.status(403).json({ error: 'You can only view your own behavior records.' }); if (req.user.role === 'parent') { const [linked] = await pool.query('SELECT 1 FROM parent_students WHERE parent_id = ? AND student_id = ?', [req.user.sub, studentId]); if (!linked.length) return res.status(403).json({ error: 'This student is not linked to your account.' }); } const [[student]] = await pool.query('SELECT school_id AS schoolId, conduct_score AS conductScore FROM students WHERE id = ?', [studentId]); if (req.user.role === 'director_of_discipline' && (!student || Number(student.schoolId) !== getEffectiveSchoolId(req.user))) return res.status(403).json({ error: 'This student is outside your school.' }); const [rows] = await pool.query('SELECT id, category, note, score_deduction AS deduction, score_after AS scoreAfter, created_at AS createdAt FROM behavior_records WHERE student_id = ? ORDER BY created_at DESC', [studentId]); res.json({ score: Number(student?.conductScore ?? 100), records: rows }); });
app.get('/api/dos/overview/discipline', requireAuth, authorize('school_admin', 'dos', 'director_of_discipline'), async (req, res) => {
  const schoolId = getEffectiveSchoolId(req.user);
  if (!isPlatformAdminRole(req.user.role) && !schoolId) return res.status(403).json({ error: 'This account is not assigned to a school.' });

  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month || '') ? req.query.month : todayDate().slice(0, 7);
  const [year, monthNumber] = month.split('-').map(Number);
  const nextMonth = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10);
  const monthStart = `${month}-01`;
  const schoolFilter = isPlatformAdminRole(req.user.role) ? '' : ' AND s.school_id = ?';
  const baseParams = [monthStart, nextMonth, ...(schoolFilter ? [schoolId] : [])];
  const [dailyCounts] = await pool.query(`
    SELECT CAST(b.created_at AS DATE) AS date, COUNT(*) AS total,
      COUNT(*) FILTER (WHERE b.category IN ('excellent', 'good')) AS positive,
      COUNT(*) FILTER (WHERE b.category = 'needs_improvement') AS warning,
      COUNT(*) FILTER (WHERE b.category = 'discipline') AS serious
    FROM behavior_records b
    JOIN students s ON s.id = b.student_id
    WHERE b.category IN ('excellent', 'good', 'needs_improvement', 'discipline')
      AND b.created_at >= ? AND b.created_at < ?${schoolFilter}
    GROUP BY CAST(b.created_at AS DATE)
    ORDER BY date
  `, baseParams);
  const [records] = await pool.query(`
    SELECT b.id, b.student_id AS studentId, s.full_name AS studentName,
      s.class_name AS className, b.category, b.note, b.created_at AS createdAt
    FROM behavior_records b
    JOIN students s ON s.id = b.student_id
    WHERE b.category IN ('excellent', 'good', 'needs_improvement', 'discipline')
      AND b.created_at >= ? AND b.created_at < ?${schoolFilter}
    ORDER BY b.created_at DESC
    LIMIT 100
  `, baseParams);

  res.json({
    month,
    dailyCounts: dailyCounts.map((item) => ({
      date: item.date,
      total: Number(item.total || 0),
      positive: Number(item.positive || 0),
      warning: Number(item.warning || 0),
      serious: Number(item.serious || 0),
    })),
    records,
  });
});
app.get('/api/students/:id/report', requireAuth, async (req, res) => {
  const studentId = Number(req.params.id);
  if (!Number.isInteger(studentId)) return res.status(400).json({ error: 'A valid student id is required.' });
  if (req.user.role === 'teacher' && !(await teacherCanAccessStudent(req.user.sub, studentId))) return res.status(403).json({ error: 'This student is outside your assignment.' });
  if (req.user.role === 'student' && (await getStudentForUser(req.user)) !== studentId) return res.status(403).json({ error: 'You can only view your own report.' });
  if (req.user.role === 'parent') {
    const [linked] = await pool.query('SELECT 1 FROM parent_students WHERE parent_id = ? AND student_id = ?', [req.user.sub, studentId]);
    if (!linked.length) return res.status(403).json({ error: 'This student is not linked to your account.' });
  }
  const [[student]] = await pool.query('SELECT id, admission_number AS admissionNumber, full_name AS fullName, class_name AS className, status FROM students WHERE id = ?', [studentId]);
  if (!student) return res.status(404).json({ error: 'Student not found.' });
  const [grades] = await pool.query('SELECT g.subject_id AS subjectId, s.name AS subject, SUM(g.score) AS score, SUM(g.max_score) AS maxScore FROM grades g JOIN subjects s ON s.id = g.subject_id WHERE g.student_id = ? GROUP BY g.subject_id, s.name ORDER BY s.name', [studentId]);
  const [attendance] = await pool.query("SELECT status, COUNT(*) AS total FROM attendance WHERE student_id = ? GROUP BY status", [studentId]);
  const [behavior] = await pool.query('SELECT category, note, created_at AS createdAt FROM behavior_records WHERE student_id = ? ORDER BY created_at DESC LIMIT 20', [studentId]);
  res.json({ student, grades, attendance, behavior });
});

app.get('/api/parent/summary', requireAuth, authorize('parent'), async (req, res) => { const [rows] = await pool.query(`SELECT s.id, s.full_name AS fullName, s.admission_number AS admissionNumber, s.class_name AS className, s.conduct_score AS conductScore, COALESCE((SELECT SUM(f.amount) FROM fees f WHERE f.student_id = s.id), 0) AS feesPaid, (SELECT COUNT(*) FROM attendance a WHERE a.student_id = s.id AND a.status = 'absent') AS absences FROM students s JOIN parent_students ps ON ps.student_id = s.id WHERE ps.parent_id = ?`, [req.user.sub]); res.json({ children: rows }); });

app.get('/api/parents', requireAuth, authorize('school_admin', 'dos', 'accountant'), async (_req, res) => {
  const [rows] = await pool.query(`SELECT u.id, u.full_name AS fullName, u.email, u.phone, u.username, u.is_active AS isActive,
    pp.gender, pp.province, pp.district, pp.sector, pp.cell, pp.village,
    STRING_AGG(DISTINCT CONCAT(s.full_name, ' (', s.admission_number, ')'), ', ' ORDER BY CONCAT(s.full_name, ' (', s.admission_number, ')')) AS children,
    COALESCE(SUM(DISTINCT paid.total_paid), 0) AS totalPaid,
    (SELECT COUNT(*) FROM school_message_recipients smr JOIN school_messages sm ON sm.id = smr.message_id WHERE smr.user_id = u.id AND sm.message_type = 'meeting') AS meetingInvites,
    (SELECT COUNT(*) FROM school_message_recipients smr JOIN school_messages sm ON sm.id = smr.message_id WHERE smr.user_id = u.id AND sm.message_type = 'meeting' AND smr.present_at IS NOT NULL) AS meetingsAttended
    FROM users u JOIN parent_students ps ON ps.parent_id = u.id JOIN students s ON s.id = ps.student_id
    LEFT JOIN parent_profiles pp ON pp.user_id = u.id
    LEFT JOIN (SELECT student_id, SUM(amount) AS total_paid FROM fees GROUP BY student_id) paid ON paid.student_id = s.id
    WHERE u.role = 'parent' GROUP BY u.id, pp.user_id ORDER BY u.full_name`);
  res.json({ parents: rows });
});

app.post('/api/parents/prefill', requireAuth, authorize('school_admin', 'school_director', 'super_admin', 'dos'), async (req, res) => {
  const admissionNumber = String(req.body?.admissionNumber || '').trim();
  const schoolId = getEffectiveSchoolId(req.user);
  if (!admissionNumber) return res.status(400).json({ error: 'Admission number is required.' });
  if (!schoolId) return res.status(403).json({ error: 'Select a school first.' });
  const [[student]] = await pool.query(`SELECT s.id, s.full_name AS fullName, s.admission_number AS admissionNumber,
      s.school_id AS schoolId, a.guardian_type AS guardianType, a.primary_parent_role AS primaryParentRole,
      a.mother_name AS motherName, a.mother_phone AS motherPhone, a.mother_email AS motherEmail,
      a.father_name AS fatherName, a.father_phone AS fatherPhone, a.father_email AS fatherEmail,
      a.guardian_name AS guardianName, a.guardian_phone AS guardianPhone, a.guardian_email AS guardianEmail
    FROM students s LEFT JOIN applications a ON a.approved_student_id = s.id
    WHERE s.admission_number = ? AND s.school_id = ? ORDER BY a.id DESC LIMIT 1`, [admissionNumber, schoolId]);
  if (!student) return res.status(404).json({ error: 'Student was not found in this school.' });
  const guardianType = student.guardianType || 'both';
  const slots = [];
  if (['both', 'mother'].includes(guardianType) && student.motherName) slots.push({ role: 'mother', name: student.motherName, email: student.motherEmail || '', phone: student.motherPhone || '', primary: student.primaryParentRole === 'mother' });
  if (['both', 'father'].includes(guardianType) && student.fatherName) slots.push({ role: 'father', name: student.fatherName, email: student.fatherEmail || '', phone: student.fatherPhone || '', primary: student.primaryParentRole === 'father' });
  if (guardianType === 'guardian' && student.guardianName) slots.push({ role: 'guardian', name: student.guardianName, email: student.guardianEmail || '', phone: student.guardianPhone || '', primary: false });
  const [links] = await pool.query(`SELECT ps.relationship AS role, ps.is_primary AS isPrimary,
      u.full_name AS name, u.email, u.phone
    FROM parent_students ps JOIN users u ON u.id = ps.parent_id
    WHERE ps.student_id = ? AND ps.school_id = ? AND u.role = 'parent'`, [student.id, schoolId]);
  const supportedRoles = new Set(['mother', 'father', 'guardian']);
  const linkedRoles = new Set();
  for (const link of links) {
    if (!supportedRoles.has(link.role)) continue;
    linkedRoles.add(link.role);
    const existingSlot = slots.find((slot) => slot.role === link.role);
    const linkedDetails = {
      name: link.name || existingSlot?.name || '',
      email: link.email || existingSlot?.email || '',
      phone: link.phone || existingSlot?.phone || '',
      primary: Boolean(link.isPrimary),
      linked: true,
    };
    if (existingSlot) Object.assign(existingSlot, linkedDetails);
    else slots.push({ role: link.role, ...linkedDetails });
  }
  res.json({
    student: { id: student.id, fullName: student.fullName, admissionNumber: student.admissionNumber },
    slots: slots.map((slot) => ({ ...slot, linked: linkedRoles.has(slot.role) })),
  });
});

app.post('/api/parents/link', requireAuth, authorize('school_admin', 'school_director', 'super_admin', 'dos'), async (req, res) => {
  const admissionNumber = String(req.body?.admissionNumber || '').trim();
  const parentRole = ['mother', 'father', 'guardian'].includes(req.body?.parentRole) ? req.body.parentRole : null;
  const fullName = String(req.body?.fullName || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const phone = String(req.body?.phone || '').trim();
  const password = String(req.body?.password || '');
  const nationalId = String(req.body?.nationalId || '').trim();
  const province = String(req.body?.province || '').trim();
  const district = String(req.body?.district || '').trim();
  const sector = String(req.body?.sector || '').trim();
  const cell = String(req.body?.cell || '').trim();
  const village = String(req.body?.village || '').trim();
  const isPrimary = req.body?.isPrimary === true || req.body?.isPrimary === 'true';
  const schoolId = getEffectiveSchoolId(req.user);
  if (!admissionNumber || !parentRole || !fullName || (!email && !phone)) return res.status(400).json({ error: 'Admission number, parent role, name and at least email or phone are required.' });
  if (!schoolId) return res.status(403).json({ error: 'Select a school first.' });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  const [[student]] = await pool.query('SELECT id, full_name AS fullName, school_id AS schoolId FROM students WHERE admission_number = ? AND school_id = ? LIMIT 1', [admissionNumber, schoolId]);
  if (!student) return res.status(404).json({ error: 'Student was not found in this school.' });
  const [[roleLink]] = await pool.query('SELECT 1 FROM parent_students WHERE student_id = ? AND school_id = ? AND relationship = ? LIMIT 1', [student.id, schoolId, parentRole]);
  if (roleLink) return res.status(409).json({ error: `A ${parentRole} account is already linked to this student.` });
  const [[existingUser]] = await pool.query(`SELECT id, role FROM users WHERE (email = ? OR phone = ?) AND role = 'parent' LIMIT 1`, [email || null, phone || null]);
  let parentId = existingUser?.id;
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    if (!parentId) {
      if (password.length < 8) { await connection.rollback(); return res.status(400).json({ error: 'A password of at least 8 characters is required for a new parent account.' }); }
      const passwordHash = await bcrypt.hash(password, 12);
      const username = `parent-${crypto.randomInt(100000, 1000000)}`;
      const accountEmail = email || `${username}@phone.parent.local`;
      const [created] = await connection.query('INSERT INTO users (full_name, username, email, phone, password_hash, role, school_id) VALUES (?, ?, ?, ?, ?, \'parent\', ?) RETURNING id', [fullName, username, accountEmail, phone || null, passwordHash, schoolId]);
      parentId = created.insertId || created.rows?.[0]?.id;
      await connection.query(`INSERT INTO parent_profiles (user_id, gender, province, district, sector, cell, village, national_id)
        VALUES (?, 'other', ?, ?, ?, ?, ?, ?)
        ON CONFLICT (user_id) DO UPDATE SET province=EXCLUDED.province, district=EXCLUDED.district,
          sector=EXCLUDED.sector, cell=EXCLUDED.cell, village=EXCLUDED.village, national_id=EXCLUDED.national_id`,
      [parentId, province || null, district || null, sector || null, cell || null, village || null, nationalId || null]);
    } else if (password) {
      if (password.length < 8) { await connection.rollback(); return res.status(400).json({ error: 'Password must be at least 8 characters.' }); }
      await connection.query('UPDATE users SET full_name = ?, email = COALESCE(?, email), phone = COALESCE(?, phone), password_hash = ? WHERE id = ?', [fullName, email || null, phone || null, await bcrypt.hash(password, 12), parentId]);
      await connection.query(`INSERT INTO parent_profiles (user_id, gender, province, district, sector, cell, village, national_id)
        VALUES (?, 'other', ?, ?, ?, ?, ?, ?)
        ON CONFLICT (user_id) DO UPDATE SET province=EXCLUDED.province, district=EXCLUDED.district,
          sector=EXCLUDED.sector, cell=EXCLUDED.cell, village=EXCLUDED.village, national_id=EXCLUDED.national_id`,
      [parentId, province || null, district || null, sector || null, cell || null, village || null, nationalId || null]);
    }
    if (isPrimary) await connection.query('UPDATE parent_students SET is_primary = FALSE WHERE student_id = ? AND school_id = ?', [student.id, schoolId]);
    await connection.query('INSERT INTO parent_students (parent_id, student_id, school_id, relationship, is_primary) VALUES (?, ?, ?, ?, ?)', [parentId, student.id, schoolId, parentRole, isPrimary]);
    await connection.commit();
    res.status(201).json({ message: 'Parent account linked successfully.', parentId, studentId: student.id });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
});

app.patch('/api/parents/:id', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const parentId = Number(req.params.id);
  if (!Number.isInteger(parentId)) return res.status(400).json({ error: 'A valid parent id is required.' });
  const updates = []; const values = [];
  if (req.body.fullName !== undefined) { updates.push('full_name = ?'); values.push(String(req.body.fullName).trim()); }
  if (req.body.email !== undefined) { updates.push('email = ?'); values.push(String(req.body.email).trim().toLowerCase()); }
  if (req.body.phone !== undefined) { updates.push('phone = ?'); values.push(String(req.body.phone).trim()); }
  if (req.body.password) { updates.push('password_hash = ?'); values.push(await bcrypt.hash(String(req.body.password), 12)); }
  if (!updates.length) return res.status(400).json({ error: 'At least one parent field is required.' });
  values.push(parentId);
  const [result] = await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ? AND role = 'parent'`, values);
  if (!result.affectedRows) return res.status(404).json({ error: 'Parent not found.' });
  res.json({ message: 'Parent updated.' });
});

app.delete('/api/parents/:id', requireAuth, authorize('school_admin', 'dos'), async (req, res) => {
  const parentId = Number(req.params.id);
  if (!Number.isInteger(parentId)) return res.status(400).json({ error: 'A valid parent id is required.' });
  const [result] = await pool.query("DELETE FROM users WHERE id = ? AND role = 'parent'", [parentId]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Parent not found.' });
  res.json({ message: 'Parent deleted.' });
});

app.get('/api/parent/learning-summary', requireAuth, authorize('parent'), async (req, res) => {
  const [children] = await pool.query(`SELECT s.id, s.full_name AS fullName, s.admission_number AS admissionNumber, s.class_name AS className
    FROM students s JOIN parent_students ps ON ps.student_id = s.id WHERE ps.parent_id = ? ORDER BY s.full_name`, [req.user.sub]);
  const childIds = children.map((child) => child.id);
  if (!childIds.length) return res.json({ children: [], tests: [], attendance: [], discipline: [], academicAssessments: [], publicInfo: [] });
  const [tests] = await pool.query(`SELECT ta.id AS attemptId, ta.student_id AS studentId, t.title, sub.name AS subject,
    ta.score, ta.submitted_at AS submittedAt, ta.status, COALESCE(SUM(tq.points), 0) AS maxScore
    FROM test_attempts ta JOIN tests t ON t.id = ta.test_id JOIN subjects sub ON sub.id = t.subject_id
    LEFT JOIN test_questions tq ON tq.test_id = t.id
    WHERE ta.student_id IN (?) GROUP BY ta.id, ta.student_id, t.title, sub.name, ta.score, ta.submitted_at, ta.status ORDER BY ta.submitted_at DESC`, [childIds]);
  const [attendance] = await pool.query(`SELECT student_id AS studentId, status, COUNT(*) AS total FROM attendance WHERE student_id IN (?) GROUP BY student_id, status`, [childIds]);
  const [discipline] = await pool.query(`SELECT student_id AS studentId, category, note, created_at AS createdAt FROM behavior_records WHERE student_id IN (?) ORDER BY created_at DESC`, [childIds]);
  const [academicAssessments] = await pool.query(`SELECT mark.student_id AS studentId,
    subject.id AS subjectId, subject.name AS subject, assessment.term,
    assessment.type AS assessmentType, assessment.max_marks AS maxMarks,
    assessment.weight_percentage AS weightPercentage, mark.marks_obtained AS marksObtained,
    academic_year.name AS academicYear
    FROM student_marks mark
    JOIN assessments assessment
      ON assessment.id = mark.assessment_id AND assessment.school_id = mark.school_id
    JOIN subjects subject
      ON subject.id = assessment.subject_id AND subject.school_id = assessment.school_id
    JOIN academic_years academic_year
      ON academic_year.id = assessment.academic_year_id AND academic_year.school_id = assessment.school_id
    JOIN term_results result
      ON result.school_id = mark.school_id AND result.student_id = mark.student_id
      AND result.class_id = assessment.class_id
      AND result.academic_year_id = assessment.academic_year_id
      AND result.term = assessment.term AND result.status = 'ACTIVE'
    WHERE mark.student_id IN (?)
    ORDER BY academic_year.start_date DESC, subject.name, assessment.term, assessment.type`,
  [childIds]);
  const [notices] = await pool.query("SELECT id, title, body AS message, category, published_at AS publishedAt FROM notices WHERE audience IN ('all', 'parents') ORDER BY published_at DESC LIMIT 30");
  const [documents] = await pool.query("SELECT id, title, category, document_type AS documentType, created_at AS publishedAt, storage_key AS storageKey FROM documents WHERE visibility IN ('public', 'parent') ORDER BY created_at DESC LIMIT 30");
  res.json({ children, tests, attendance, discipline, academicAssessments, publicInfo: [...notices, ...documents].sort((left, right) => new Date(right.publishedAt) - new Date(left.publishedAt)) });
});

app.get('/api/dos/report-subjects', requireAuth, authorize('dos', 'school_admin'), async (_req, res) => { const [subjects] = await pool.query('SELECT id, name FROM subjects ORDER BY name'); res.json({ subjects }); });
app.put('/api/dos/reports/:studentId/settings', requireAuth, authorize('dos', 'school_admin'), async (req, res) => { const studentId = Number(req.params.studentId); const term = String(req.body?.term || '').trim(); const academicYear = String(req.body?.academicYear || '').trim(); if (!Number.isInteger(studentId) || !term || !academicYear) return res.status(400).json({ error: 'Student, term and academic year are required.' }); await pool.query('INSERT INTO student_report_settings (student_id, academic_year, term, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT (student_id) DO UPDATE SET academic_year = EXCLUDED.academic_year, term = EXCLUDED.term, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP', [studentId, academicYear, term, req.user.sub]); res.json({ academicYear, term }); });
app.delete('/api/dos/reports/:studentId/subjects/:subjectId', requireAuth, authorize('dos', 'school_admin'), async (req, res) => { const studentId = Number(req.params.studentId); const subjectId = Number(req.params.subjectId); if (!Number.isInteger(studentId) || !Number.isInteger(subjectId)) return res.status(400).json({ error: 'Valid student and subject are required.' }); await pool.query('DELETE FROM grades WHERE student_id = ? AND subject_id = ?', [studentId, subjectId]); res.json({ message: 'Subject removed from report.' }); });

app.use((error, _req, res, _next) => {
  console.error(error);
  const databaseUnavailable = ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT'].includes(error.code);
  const status = error.statusCode || (error.code === 'LIMIT_FILE_SIZE' ? 413 : databaseUnavailable ? 503 : 500);
  const message = status < 500
    ? error.message
    : databaseUnavailable
      ? 'Database connection is unavailable. Check the backend database settings and network access.'
      : 'An unexpected server error occurred.';
  res.status(status).json({ error: message });
});


async function startServer() {
  try {
    await runWithSchoolContext({ platformAdmin: true }, async () => {
      await runPendingMigrations(pool);
      await ensurePermissionRequestsTable();
      await ensureSecurityGuardTables();
    });
    pool.enableTenantIsolation();
    const [[isolation]] = await pool.query("SELECT current_user = 'fkams_school_isolation_runtime' AS enabled");
    if (!isolation?.enabled) throw new Error('The FKAMS tenant-restricted database role could not be enabled.');
    academicReportJobs = createAcademicReportJobs(pool);
    registerGradingSocket(gradingIo, { pool, jwtSecret });
    budgetRouter.startNotificationWorker();
    httpServer.listen(port, () => {
      console.log(`FKAMS API listening on http://localhost:${port}`);
      if (whatsappEnabled) {
        ensureWhatsAppClient().catch((error) => console.error(`[FKAMS WhatsApp] unable to start client: ${error.message}`));
      }
      const runPayrollSchedule = () => runWithSchoolContext({ platformAdmin: true }, () => processScheduledPayrolls(pool))
        .catch((error) => console.error(`[FKAMS payroll scheduler] ${error.message}`));
      runPayrollSchedule();
      setInterval(runPayrollSchedule, 15 * 60 * 1000).unref();
      processEnrollmentQueue().catch((error) => console.error(`[FKAMS enrollment queue] ${error.message}`));
      setInterval(() => processEnrollmentQueue().catch((error) => console.error(`[FKAMS enrollment queue] ${error.message}`)), 60 * 1000).unref();
      const refreshStorage = () => runWithSchoolContext({ platformAdmin: true }, () => platformAdminRouter.refreshStorageSnapshots())
        .catch((error) => console.error(`[FKAMS storage monitoring] ${error.message}`));
      refreshStorage();
      setInterval(refreshStorage, 24 * 60 * 60 * 1000).unref();
      const purgeExpiredSchools = async () => {
        if (archivePool === pool || !(await archiveReadyPromise)) {
          console.error('[FKAMS school deletion] Separate archive database is unavailable; expired schools were not purged.');
          return;
        }
        const result = await runWithSchoolContext({ platformAdmin: true }, () => (
          processExpiredSchoolDeletions({ pool, archivePool, archiveSchema: archiveDatabaseSchema })
        ));
        if (result.errors.length) {
          console.error(`[FKAMS school deletion] ${result.errors.join('; ')}`);
        }
      };
      purgeExpiredSchools().catch((error) => console.error(`[FKAMS school deletion] ${error.message}`));
      setInterval(() => purgeExpiredSchools().catch((error) => (
        console.error(`[FKAMS school deletion] ${error.message}`)
      )), 60 * 1000).unref();
      let purgingRejectedApplications = false;
      const purgeRejectedAdmissions = async () => {
        if (purgingRejectedApplications) return;
        purgingRejectedApplications = true;
        try {
          const deletedCount = await runWithSchoolContext({ platformAdmin: true }, () => (
            purgeRejectedApplications(pool, uploadDirectory)
          ));
          if (deletedCount) console.info(`[FKAMS admission retention] Purged ${deletedCount} rejected application(s) older than 10 days.`);
        } catch (error) {
          console.error(`[FKAMS admission retention] ${error.message}`);
        } finally {
          purgingRejectedApplications = false;
        }
      };
      void purgeRejectedAdmissions();
      setInterval(purgeRejectedAdmissions, 60 * 60 * 1000).unref();
    });
  } catch (error) {
    console.error('Failed to run migrations. API was not started:', error);
    await pool.end();
    process.exitCode = 1;
  }
}

if (require.main === module) {
  startServer();
}

module.exports = app;
