const crypto = require('node:crypto');
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const multer = require('multer');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const sharp = require('sharp');

const MANAGER_ROLES = ['admin', 'school_admin', 'school_director', 'accountant'];
const ADMIN_APPROVER_ROLES = ['admin', 'school_admin'];
const BUDGET_UPLOAD_DIRECTORY = path.join(__dirname, 'uploads', 'budget-management');
const DOCUMENT_TYPES = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};
const SOURCE_TABLES = {
  school_fees: ['fees', 'paid_at'],
  feeding: ['feeding_finance_payments', 'paid_at'],
  transport: ['transport_finance_payments', 'paid_at'],
  materials: ['material_finance_payments', 'paid_at'],
  uniform: ['uniform_finance_payments', 'paid_at'],
};
const INVOICE_TABLES = {
  school_fees: 'invoices',
  feeding: 'feeding_finance_invoices',
  transport: 'transport_finance_invoices',
  materials: 'material_finance_invoices',
  uniform: 'uniform_finance_invoices',
};
const APPROVAL_ROLE_BY_STATUS = {
  pending_accountant: 'accountant',
  pending_administrator: 'school_admin',
  pending_director: 'school_director',
};

function canApproveRole(userRole, expectedRole) {
  return expectedRole === 'school_admin'
    ? ADMIN_APPROVER_ROLES.includes(userRole)
    : userRole === expectedRole;
}

function positiveInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function cents(value) {
  const match = String(value ?? '0').trim().match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  const result = BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0') || '0');
  return result <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(result) : null;
}

function signedCents(value) {
  const normalized = String(value ?? '0').trim();
  if (!normalized.startsWith('-')) return cents(normalized);
  const absoluteCents = cents(normalized.slice(1));
  return absoluteCents === null ? null : -absoluteCents;
}

function amountString(valueInCents) {
  const sign = valueInCents < 0 ? '-' : '';
  const absoluteCents = Math.abs(valueInCents);
  return `${sign}${Math.floor(absoluteCents / 100)}.${String(absoluteCents % 100).padStart(2, '0')}`;
}

function calendarMonthIndex(value) {
  const [year, month] = String(value || '').slice(0, 7).split('-').map(Number);
  return year * 12 + month - 1;
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function dateOnly(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return String(value ?? '').slice(0, 10);
}

async function academicPeriodError(db, { academicYear, academicTerm, duration, startDate, endDate }) {
  const [[year]] = await db.query(`
    SELECT start_date::text AS startDate, end_date::text AS endDate
    FROM academic_years WHERE name = ?`,
  [academicYear]);
  if (!year) return 'Choose an academic year configured in the school calendar.';

  const yearStart = dateOnly(year.startDate);
  const yearEnd = dateOnly(year.endDate);
  if (duration === 'annual' && (academicTerm || startDate !== yearStart || endDate !== yearEnd)) {
    return 'An annual budget must use the full selected academic-year dates and cannot be assigned to one term.';
  }

  if (!academicTerm) {
    return duration === 'term' ? 'Choose an academic term for a term budget.' : null;
  }

  const [[term]] = await db.query(`
    SELECT term.start_date::text AS startDate, term.end_date::text AS endDate
    FROM academic_year_terms term
    JOIN academic_years year ON year.id = term.academic_year_id
    WHERE year.name = ? AND term.name = ?`,
  [academicYear, academicTerm]);
  if (!term) return 'Choose a term configured for the selected academic year.';

  const termStart = dateOnly(term.startDate);
  const termEnd = dateOnly(term.endDate);
  if (duration === 'term' && (startDate !== termStart || endDate !== termEnd)) {
    return 'A term budget must use the selected academic term dates.';
  }
  if (startDate < termStart || endDate > termEnd) {
    return 'The budget dates must fall within the selected academic term.';
  }
  return null;
}

function reference(prefix) {
  return `${prefix}-${new Date().getUTCFullYear()}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

function safeDocumentName(name) {
  return path.basename(String(name || 'attachment')).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 255) || 'attachment';
}

function createDocumentUpload() {
  fs.mkdirSync(BUDGET_UPLOAD_DIRECTORY, { recursive: true });
  return multer({
    storage: multer.diskStorage({
      destination: BUDGET_UPLOAD_DIRECTORY,
      filename: (_req, _file, callback) => callback(null, `${crypto.randomUUID()}.upload`),
    }),
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, callback) => {
      const allowed = Object.hasOwn(DOCUMENT_TYPES, file.mimetype);
      callback(allowed ? null : Object.assign(new Error('Upload a PDF, JPG, PNG or WebP document.'), { statusCode: 400 }), allowed);
    },
  });
}

function generateOfficialPdf({
  school, title, referenceNumber, fields, sections, verificationUrl, verificationQr, generatedBy,
}) {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true, info: { Title: `${title} ${referenceNumber}` } });
    const chunks = [];
    document.on('data', (chunk) => chunks.push(chunk));
    document.on('error', reject);
    document.on('end', () => resolve(Buffer.concat(chunks)));

    const pageBottom = document.page.height - 58;
    const ensureSpace = (height = 30) => {
      if (document.y + height > pageBottom) document.addPage();
    };
    const line = (label, value) => {
      const safeValue = String(value ?? '—');
      const height = Math.max(30, document.heightOfString(safeValue, { width: 355 }) + 22);
      ensureSpace(height);
      document.font('Helvetica-Bold').fontSize(8).fillColor('#52636b').text(label.toUpperCase(), { continued: false });
      document.font('Helvetica').fontSize(10).fillColor('#17333d').text(safeValue, { width: 500 });
      document.moveDown(0.65);
    };
    const section = (heading, rows) => {
      ensureSpace(50);
      document.moveDown(0.7).font('Helvetica-Bold').fontSize(13).fillColor('#147c8f').text(heading);
      document.moveDown(0.35);
      if (!rows.length) {
        line('Records', 'No records available.');
        return;
      }
      for (const row of rows) {
        ensureSpace(48);
        const content = row.map((value) => String(value ?? '—')).join('  ·  ');
        document.font('Helvetica').fontSize(9).fillColor('#334155').text(content, { width: 500 });
        document.moveDown(0.5);
      }
    };

    if (school.logoBuffer) {
      document.image(school.logoBuffer, 48, 38, { fit: [48, 48] });
      document.font('Helvetica-Bold').fontSize(17).fillColor('#17333d')
        .text(String(school.school_name || 'School'), 110, 45, { width: 435 });
    } else {
      document.font('Helvetica-Bold').fontSize(17).fillColor('#17333d').text(String(school.school_name || 'School'));
    }
    for (const contact of [school.address, [school.phone, school.email].filter(Boolean).join(' · ')]) {
      if (contact) document.font('Helvetica').fontSize(9).fillColor('#52636b').text(String(contact));
    }
    document.moveDown(0.8).strokeColor('#147c8f').lineWidth(2)
      .moveTo(48, document.y).lineTo(document.page.width - 48, document.y).stroke();
    document.moveDown(0.8).font('Helvetica-Bold').fontSize(18).fillColor('#17333d').text(title);
    document.font('Helvetica-Bold').fontSize(11).fillColor('#147c8f').text(`Reference: ${referenceNumber}`);
    document.moveDown(0.7);
    for (const [label, value] of fields) line(label, value);
    for (const subsection of sections) section(subsection.title, subsection.rows);
    line('Document verification', verificationUrl);
    ensureSpace(115);
    document.font('Helvetica-Bold').fontSize(8).fillColor('#52636b').text('SCAN TO VERIFY');
    document.image(verificationQr, { fit: [96, 96], align: 'left' });
    document.moveDown(0.5);
    line('Generated by', generatedBy);
    line('Generated at', new Date().toISOString());

    const range = document.bufferedPageRange();
    for (let pageIndex = range.start; pageIndex < range.start + range.count; pageIndex += 1) {
      document.switchToPage(pageIndex);
      document.font('Helvetica').fontSize(8).fillColor('#64748b')
        .text(`Official ${title} · ${referenceNumber}`, 48, document.page.height - 38, { width: 340, lineBreak: false })
        .text(`Page ${pageIndex + 1} of ${range.count}`, document.page.width - 140, document.page.height - 38, {
          width: 92, align: 'right', lineBreak: false,
        });
    }
    document.end();
  });
}

async function documentSignatureMatches(filePath, mimeType) {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const bytes = Buffer.alloc(12);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    const header = bytes.subarray(0, bytesRead);
    if (mimeType === 'application/pdf') return header.subarray(0, 5).toString() === '%PDF-';
    if (mimeType === 'image/png') return header.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    if (mimeType === 'image/jpeg') return header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    if (mimeType === 'image/webp') return header.subarray(0, 4).toString() === 'RIFF' && header.subarray(8, 12).toString() === 'WEBP';
    return false;
  } finally {
    await handle.close();
  }
}

function createBudgetRouter({
  pool, requireAuth, authorize, sendNotificationToUser, publicApiUrl = 'http://localhost:4000', runWithSchoolContext,
}) {
  const router = express.Router();
  const documentUpload = createDocumentUpload();
  router.use(requireAuth);
  let deliveringBudgetNotifications = false;

  function schoolIdFor(req, res) {
    const schoolId = positiveInteger(req.user?.schoolId ?? req.user?.school_id);
    if (!schoolId) {
      res.status(403).json({ error: 'Assign this account to a school to manage budgets.' });
      return null;
    }
    return schoolId;
  }

  async function addAudit(db, { schoolId, recordType, recordId, recordReference, action, actor, previous, next, reason = '' }) {
    await db.query(`
      INSERT INTO budget_audit_events
        (school_id, record_type, record_id, record_reference, action, previous_values, new_values, reason, actor_id, actor_role)
      VALUES (?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, ?)`,
    [
      schoolId, recordType, recordId, recordReference, action,
      previous ? JSON.stringify(previous) : null, next ? JSON.stringify(next) : null,
      reason, positiveInteger(actor.sub), actor.role,
    ]);
  }

  async function recordBudgetNotification(db, {
    schoolId, userId, recordType, recordId, recordReference, eventType, message,
  }) {
    const [inserted] = await db.query(`
      INSERT INTO budget_notifications
        (school_id, recipient_id, record_type, record_id, record_reference, event_type, message,
         channel, status, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'in_app', 'delivered', CURRENT_TIMESTAMP)`,
    [schoolId, userId, recordType, recordId, recordReference, eventType, message]);
    if (typeof sendNotificationToUser !== 'function') return;
    await db.query(`
      INSERT INTO budget_notifications
        (school_id, recipient_id, record_type, record_id, record_reference, event_type, message,
         notification_id, channel, status)
      VALUES
        (?, ?, ?, ?, ?, ?, ?, ?, 'email', 'queued'),
        (?, ?, ?, ?, ?, ?, ?, ?, 'whatsapp', 'queued')`,
    [
      schoolId, userId, recordType, recordId, recordReference, eventType, message, inserted.insertId,
      schoolId, userId, recordType, recordId, recordReference, eventType, message, inserted.insertId,
    ]);
  }

  async function notifyRoles(db, { schoolId, roles, recordType, recordId, recordReference, eventType, message }) {
    for (const role of roles) {
      const [recipients] = await db.query(`
        SELECT id FROM users WHERE school_id = ? AND role = ? AND is_active = TRUE`,
      [schoolId, role]);
      for (const recipient of recipients) {
        await recordBudgetNotification(db, {
          schoolId, userId: recipient.id, recordType, recordId, recordReference, eventType, message,
        });
      }
    }
  }

  async function notifyUser(db, { schoolId, userId, recordType, recordId, recordReference, eventType, message }) {
    const recipientId = positiveInteger(userId);
    if (!recipientId) return;
    const [[recipient]] = await db.query(`
      SELECT id FROM users
      WHERE id = ? AND school_id = ? AND is_active = TRUE`,
    [recipientId, schoolId]);
    if (!recipient) return;
    await recordBudgetNotification(db, {
      schoolId, userId: recipient.id, recordType, recordId, recordReference, eventType, message,
    });
  }

  async function notifyBudgetUtilization(db, { schoolId, budgetId }) {
    const [[budget]] = await db.query(`
      SELECT budget.budget_reference AS reference, budget.approved_amount AS approvedAmount,
        COALESCE(settings.contingency_threshold, 85) AS threshold,
        COALESCE((
          SELECT SUM(expense.approved_amount)
          FROM budget_expenses expense
          WHERE expense.school_id = budget.school_id AND expense.budget_id = budget.id
            AND expense.status = 'approved'
            AND expense.expense_date >= budget.start_date AND expense.expense_date <= budget.end_date
        ), 0) AS approvedExpenses,
        COALESCE((
          SELECT SUM(source_expense.amount)
          FROM budget_source_expense_links source_link
          JOIN feeding_expenses source_expense
            ON source_expense.id = source_link.source_transaction_id
            AND source_expense.school_id = source_link.school_id
          WHERE source_link.school_id = budget.school_id AND source_link.budget_id = budget.id
            AND source_link.source_module = 'feeding'
            AND source_expense.expense_date >= budget.start_date
            AND source_expense.expense_date <= budget.end_date
        ), 0) AS feedingExpenses,
        COALESCE((
          SELECT SUM(source_expense.amount)
          FROM budget_finance_expense_links source_link
          JOIN expenses source_expense
            ON source_expense.id = source_link.source_expense_id
            AND source_expense.school_id = source_link.school_id
          WHERE source_link.school_id = budget.school_id AND source_link.budget_id = budget.id
            AND source_expense.spent_at::date >= budget.start_date
            AND source_expense.spent_at::date <= budget.end_date
        ), 0) AS financeExpenses
      FROM school_budgets budget
      LEFT JOIN school_budget_settings settings ON settings.school_id = budget.school_id
      WHERE budget.id = ? AND budget.school_id = ? AND budget.status = 'active'`,
    [budgetId, schoolId]);
    if (!budget) return;

    const approvedCents = cents(budget.approvedAmount);
    const expensesCents = cents(budget.approvedExpenses);
    const feedingCents = cents(budget.feedingExpenses);
    const financeCents = cents(budget.financeExpenses);
    const thresholdCents = cents(budget.threshold);
    if (approvedCents === null || expensesCents === null || feedingCents === null || financeCents === null || thresholdCents === null) {
      throw new Error('Could not calculate budget utilization for notifications.');
    }
    if (approvedCents <= 0) return;

    const committedCents = BigInt(expensesCents) + BigInt(feedingCents) + BigInt(financeCents);
    if (committedCents > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error('Budget utilization exceeds the supported financial calculation range.');
    }
    const approvedBudgetCents = BigInt(approvedCents);
    const thresholdBasisPoints = BigInt(thresholdCents);
    const thresholdReached = committedCents * 10000n >= approvedBudgetCents * thresholdBasisPoints;
    const thresholdExceeded = committedCents * 10000n > approvedBudgetCents * thresholdBasisPoints;
    const limitExceeded = committedCents > approvedBudgetCents;
    const events = [];
    if (thresholdReached) {
      events.push({
        eventType: 'budget_approaching_limit',
        message: `Budget ${budget.reference} has committed ${amountString(Number(committedCents))} RWF, reaching its configured ${Number(budget.threshold)}% warning threshold.`,
      });
    }
    if (thresholdExceeded) {
      events.push({
        eventType: 'budget_threshold_exceeded',
        message: `Budget ${budget.reference} has committed more than its configured ${Number(budget.threshold)}% warning threshold.`,
      });
    }
    if (limitExceeded) {
      events.push({
        eventType: 'budget_limit_exceeded',
        message: `Budget ${budget.reference} commitments of ${amountString(Number(committedCents))} RWF exceed its approved amount of ${amountString(approvedCents)} RWF.`,
      });
    }
    if (!events.length) return;

    const roles = ['accountant', 'school_admin', 'school_director'];
    const recipientIds = new Set();
    for (const role of roles) {
      const [recipients] = await db.query(`
        SELECT id FROM users WHERE school_id = ? AND role = ? AND is_active = TRUE`,
      [schoolId, role]);
      for (const recipient of recipients) recipientIds.add(recipient.id);
    }

    for (const event of events) {
      for (const userId of recipientIds) {
        const [existing] = await db.query(`
          SELECT id FROM budget_notifications
          WHERE school_id = ? AND recipient_id = ? AND record_type = 'budget'
            AND record_id = ? AND event_type = ? AND channel = 'in_app'
          LIMIT 1`,
        [schoolId, userId, budgetId, event.eventType]);
        if (existing.length) continue;
        await recordBudgetNotification(db, {
          schoolId, userId, recordType: 'budget', recordId: budgetId,
          recordReference: budget.reference, ...event,
        });
      }
    }
  }

  async function deliverQueuedBudgetNotifications() {
    if (typeof sendNotificationToUser !== 'function' || deliveringBudgetNotifications) return;
    deliveringBudgetNotifications = true;
    try {
      const connection = await pool.getConnection();
      let deliveries = [];
      try {
        await connection.beginTransaction();
        [deliveries] = await connection.query(`
        SELECT email.id AS "emailId", whatsapp.id AS "whatsappId",
          email.recipient_id AS "recipientId", email.message,
          email.record_reference AS reference, email.event_type AS "eventType",
          email.status AS "emailStatus", whatsapp.status AS "whatsappStatus",
          email.last_attempt_at AS "emailLastAttempt", whatsapp.last_attempt_at AS "whatsappLastAttempt"
        FROM budget_notifications email
        JOIN budget_notifications whatsapp
          ON whatsapp.notification_id = email.notification_id AND whatsapp.channel = 'whatsapp'
        WHERE email.notification_id IS NOT NULL AND email.channel = 'email'
          AND (
            email.status = 'queued'
            OR (email.status = 'sending' AND email.last_attempt_at < CURRENT_TIMESTAMP - INTERVAL '10 minutes')
            OR whatsapp.status = 'queued'
            OR (whatsapp.status = 'sending' AND whatsapp.last_attempt_at < CURRENT_TIMESTAMP - INTERVAL '10 minutes')
          )
        ORDER BY email.id
        LIMIT 10
        FOR UPDATE OF email SKIP LOCKED`);
        for (const delivery of deliveries) {
          delivery.channels = [];
          for (const [channel, id, status, lastAttempt] of [
            ['email', delivery.emailId, delivery.emailStatus, delivery.emailLastAttempt],
            ['whatsapp', delivery.whatsappId, delivery.whatsappStatus, delivery.whatsappLastAttempt],
          ]) {
            const staleSending = status === 'sending' && lastAttempt
              && new Date(lastAttempt).getTime() < Date.now() - 10 * 60 * 1000;
            if (status !== 'queued' && !staleSending) continue;
            delivery.channels.push(channel);
            await connection.query(`
              UPDATE budget_notifications SET status = 'sending', attempt_count = attempt_count + 1,
                last_attempt_at = CURRENT_TIMESTAMP, failure_reason = ''
              WHERE id = ? AND notification_id IS NOT NULL`,
            [id]);
          }
        }
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }

      await Promise.all(deliveries.map(async (delivery) => {
      let result;
      try {
        result = await sendNotificationToUser({
          recipientId: delivery.recipientId,
          title: `Budget notification: ${delivery.reference}`,
          message: delivery.message,
          context: `FKAMS budget notification ${delivery.eventType}`,
          channels: delivery.channels,
        });
      } catch (error) {
        console.error(`[FKAMS budget notification] Delivery failed for ${delivery.reference}: ${error.message}`);
      }
      for (const [id, channel, outcome] of [
        [delivery.emailId, 'email', result?.email],
        [delivery.whatsappId, 'whatsapp', result?.whatsapp],
      ]) {
        if (!delivery.channels.includes(channel)) continue;
        const status = outcome === 'sent' ? 'sent' : 'failed';
        const failureReason = status === 'sent'
          ? ''
          : outcome === 'missing_contact'
            ? `No configured ${channel} contact for the recipient.`
            : 'The configured notification provider did not confirm delivery.';
        await pool.query(`
          UPDATE budget_notifications SET status = ?, failure_reason = ?,
            sent_at = CASE WHEN ? = 'sent' THEN CURRENT_TIMESTAMP ELSE sent_at END
          WHERE id = ? AND notification_id IS NOT NULL`,
        [status, failureReason, status, id]);
      }
      }));
    } finally {
      deliveringBudgetNotifications = false;
    }
  }

  let deliveryTimer;
  router.startNotificationWorker = () => {
    if (typeof sendNotificationToUser !== 'function' || deliveryTimer) return;
    deliveryTimer = setInterval(() => {
      const processOutbox = () => deliverQueuedBudgetNotifications();
      const delivery = typeof runWithSchoolContext === 'function'
        ? runWithSchoolContext({ platformAdmin: true }, processOutbox)
        : processOutbox();
      delivery.catch((error) => {
        console.error('[FKAMS budget notification] Outbox processing failed:', error);
      });
    }, 5000);
    deliveryTimer.unref();
  };

  async function incomeForSource(db, schoolId, categoryRow, period = {}) {
    const [[category]] = await db.query(`
        SELECT id, source_module AS sourceModule FROM budget_finance_categories
        WHERE school_id = ? AND id = ? AND is_active = TRUE`,
    [schoolId, categoryRow.id]);
    if (!category?.sourceModule) {
      const conditions = ['school_id = ?', 'finance_category_id = ?'];
      const values = [schoolId, category.id];
      if (period.startDate) {
        conditions.push('received_date >= ?');
        values.push(period.startDate);
      }
      if (period.endDate) {
        conditions.push('received_date <= ?');
        values.push(period.endDate);
      }
      const [[manualIncome]] = await db.query(`
        SELECT COALESCE(SUM(amount), 0) AS total
        FROM budget_manual_income WHERE ${conditions.join(' AND ')}`,
      values);
      return { expected: 0, invoiced: 0, received: manualIncome.total, outstanding: 0, refunds: null };
    }
    const source = SOURCE_TABLES[category.sourceModule];
    const invoiceTable = INVOICE_TABLES[category.sourceModule];
    if (!source || !invoiceTable) return { expected: 0, invoiced: 0, received: 0, outstanding: 0, refunds: null };
    const paymentSchoolPredicate = category.sourceModule === 'school_fees'
      ? 'student.school_id = ? AND (payment.school_id = student.school_id OR payment.school_id IS NULL)'
      : 'payment.school_id = ?';
    const paymentSchoolValues = category.sourceModule === 'school_fees' ? [schoolId] : [schoolId];
    const paymentConditions = [paymentSchoolPredicate];
    const paymentValues = [...paymentSchoolValues];
    if (period.startDate) {
      paymentConditions.push(`payment.${source[1]}::date >= ?`);
      paymentValues.push(period.startDate);
    }
    if (period.endDate) {
      paymentConditions.push(`payment.${source[1]}::date <= ?`);
      paymentValues.push(period.endDate);
    }
    const [[received]] = await db.query(`
      SELECT COALESCE(SUM(payment.amount), 0) AS total
      FROM ${source[0]} payment
      ${category.sourceModule === 'school_fees' ? 'JOIN students student ON student.id = payment.student_id' : ''}
      WHERE ${paymentConditions.join(' AND ')}`,
    paymentValues);
    let netReceived = received.total;
    let refunds = null;
    if (category.sourceModule === 'school_fees') {
      const refundConditions = ['school_id = ?'];
      const refundValues = [schoolId];
      if (period.startDate) {
        refundConditions.push('refund_date >= ?');
        refundValues.push(period.startDate);
      }
      if (period.endDate) {
        refundConditions.push('refund_date <= ?');
        refundValues.push(period.endDate);
      }
      const [[refundTotals]] = await db.query(`
        SELECT COALESCE(SUM(amount), 0) AS total
        FROM school_fee_refunds WHERE ${refundConditions.join(' AND ')}`,
      refundValues);
      const reversalConditions = ['reversal.school_id = ?'];
      const reversalValues = [schoolId];
      if (period.startDate) {
        reversalConditions.push('reversal.reversal_date >= ?');
        reversalValues.push(period.startDate);
      }
      if (period.endDate) {
        reversalConditions.push('reversal.reversal_date <= ?');
        reversalValues.push(period.endDate);
      }
      const [[reversalTotals]] = await db.query(`
        SELECT COALESCE(SUM(refund.amount), 0) AS total
        FROM school_fee_refund_reversals reversal
        JOIN school_fee_refunds refund
          ON refund.id = reversal.fee_refund_id AND refund.school_id = reversal.school_id
        WHERE ${reversalConditions.join(' AND ')}`,
      reversalValues);
      const receivedCents = cents(received.total);
      const refundAmountCents = cents(refundTotals?.total ?? '0');
      const reversalCents = cents(reversalTotals?.total ?? '0');
      if (receivedCents === null || refundAmountCents === null || reversalCents === null) {
        throw new Error('Could not reconcile school-fee receipts and refunds.');
      }
      const refundCents = refundAmountCents - reversalCents;
      netReceived = amountString(receivedCents - refundCents);
      refunds = amountString(refundCents);
    }
    const invoiceSchoolPredicate = category.sourceModule === 'school_fees'
      ? 'student.school_id = ?'
      : 'invoice.school_id = ?';
    const invoiceConditions = [invoiceSchoolPredicate];
    const invoiceValues = [schoolId];
    if (period.startDate) {
      invoiceConditions.push('invoice.due_date >= ?');
      invoiceValues.push(period.startDate);
    }
    if (period.endDate) {
      invoiceConditions.push('invoice.due_date <= ?');
      invoiceValues.push(period.endDate);
    }
    const [[invoices]] = await db.query(`
      SELECT COALESCE(SUM(invoice.amount), 0) AS total
      FROM ${invoiceTable} invoice
      ${category.sourceModule === 'school_fees' ? 'JOIN students student ON student.id = invoice.student_id' : ''}
      WHERE ${invoiceConditions.join(' AND ')}`,
    invoiceValues);
    const unpaidPaymentConditions = [paymentSchoolPredicate];
    const unpaidPaymentValues = [...paymentSchoolValues];
    if (period.startDate) {
      unpaidPaymentConditions.push(`payment.${source[1]}::date >= ?`);
      unpaidPaymentValues.push(period.startDate);
    }
    if (period.endDate) {
      unpaidPaymentConditions.push(`payment.${source[1]}::date <= ?`);
      unpaidPaymentValues.push(period.endDate);
    }
    const unpaidInvoiceConditions = [category.sourceModule === 'school_fees' ? 'student.school_id = ?' : 'invoice.school_id = ?'];
    const unpaidInvoiceValues = [schoolId];
    if (period.startDate) {
      unpaidInvoiceConditions.push('invoice.due_date >= ?');
      unpaidInvoiceValues.push(period.startDate);
    }
    if (period.endDate) {
      unpaidInvoiceConditions.push('invoice.due_date <= ?');
      unpaidInvoiceValues.push(period.endDate);
    }
    const [[unpaid]] = await db.query(`
        SELECT COALESCE(SUM(GREATEST(invoice_totals.invoiced - COALESCE(payment_totals.paid, 0), 0)), 0) AS total
        FROM (
          SELECT student_id, SUM(amount) AS invoiced
          FROM ${invoiceTable} invoice
          ${category.sourceModule === 'school_fees' ? 'JOIN students student ON student.id = invoice.student_id' : ''}
          WHERE ${unpaidInvoiceConditions.join(' AND ')}
          GROUP BY student_id
        ) invoice_totals
        LEFT JOIN (
          SELECT student_id, SUM(amount) AS paid
          FROM ${source[0]} payment
          ${category.sourceModule === 'school_fees' ? 'JOIN students student ON student.id = payment.student_id' : ''}
          WHERE ${unpaidPaymentConditions.join(' AND ')}
          GROUP BY student_id
        ) payment_totals ON payment_totals.student_id = invoice_totals.student_id`,
    [...unpaidInvoiceValues, ...unpaidPaymentValues]);
    return {
      expected: invoices.total,
      invoiced: invoices.total,
      received: netReceived,
      outstanding: unpaid.total,
      refunds,
    };
  }

  router.get('/categories', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const [categories] = await pool.query(`
      SELECT id, name, source_module AS sourceModule, category_type AS categoryType
      FROM budget_finance_categories
      WHERE school_id = ? AND is_active = TRUE
      ORDER BY name`, [schoolId]);
    res.json({ categories });
  });

  router.post('/expenses/:id/cancel', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const expenseId = positiveInteger(req.params.id);
    const reason = String(req.body?.reason || '').trim();
    if (!reason || reason.length > 3000) return res.status(400).json({ error: 'Enter a cancellation reason.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[expense]] = await connection.query(`
        SELECT expense_reference AS reference, status, created_by AS createdBy
        FROM budget_expenses WHERE id = ? AND school_id = ? FOR UPDATE`,
      [expenseId, schoolId]);
      if (!expense) {
        await connection.rollback();
        return res.status(404).json({ error: 'Expense not found.' });
      }
      if (expense.status !== 'pending') {
        await connection.rollback();
        return res.status(409).json({ error: 'Only pending expenses can be cancelled. Approved or paid expenses require a correction workflow.' });
      }
      if (Number(expense.createdBy) !== Number(req.user.sub)
        && !['admin', 'school_admin'].includes(req.user.role)) {
        await connection.rollback();
        return res.status(403).json({ error: 'Only the requester or a school administrator can cancel this expense.' });
      }
      await connection.query(`
        UPDATE budget_expenses SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND school_id = ?`, [expenseId, schoolId]);
      await addAudit(connection, {
        schoolId, recordType: 'expense', recordId: expenseId,
        recordReference: expense.reference, action: 'cancelled', actor: req.user,
        previous: { status: expense.status }, next: { status: 'cancelled' }, reason,
      });
      await connection.commit();
      res.json({ message: 'Pending expense cancelled.', status: 'cancelled' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.get('/overview', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const [financialYears] = await pool.query(`
      SELECT id, name, start_date::text AS startDate, end_date::text AS endDate,
        status, created_at AS createdAt, updated_at AS updatedAt
      FROM budget_financial_years
      WHERE school_id = ?
      ORDER BY start_date DESC, id DESC`,
    [schoolId]);
    const [academicYears] = await pool.query(`
      SELECT id, name, start_date::text AS startDate, end_date::text AS endDate
      FROM academic_years
      ORDER BY start_date DESC, id DESC`);
    const [academicTerms] = await pool.query(`
      SELECT term.id, year.name AS academicYear, term.name,
        term.start_date::text AS startDate, term.end_date::text AS endDate
      FROM academic_year_terms term
      JOIN academic_years year ON year.id = term.academic_year_id
      ORDER BY year.start_date DESC, term.term_number`);
    const [categories] = await pool.query(`
      SELECT id, name, source_module AS sourceModule, category_type AS categoryType
      FROM budget_finance_categories WHERE school_id = ? AND is_active = TRUE ORDER BY name`,
    [schoolId]);
    const [[budgetSettings]] = await pool.query(`
      SELECT contingency_threshold AS contingencyThreshold
      FROM school_budget_settings WHERE school_id = ?`, [schoolId]);
    const [budgets] = await pool.query(`
      SELECT budget.id, budget.budget_reference AS reference, budget.title,
        budget.finance_category_id AS financeCategoryId, category.name AS financeCategory,
        budget.department, budget.academic_year AS academicYear, budget.academic_term AS academicTerm,
        budget.financial_year_id AS financialYearId, financialYear.name AS financialYear,
        budget.duration, budget.start_date::text AS startDate, budget.end_date::text AS endDate,
        budget.planned_amount AS plannedAmount, budget.approved_amount AS approvedAmount,
        budget.funding_source AS fundingSource, budget.status, budget.version,
        budget.description,
        budget.created_by AS createdBy, creator.full_name AS creatorName,
        budget.created_at AS createdAt, budget.updated_at AS updatedAt,
        COALESCE(expense_totals.commitments, 0) + COALESCE(expense_totals.source_paid, 0)
          + COALESCE(expense_totals.finance_paid, 0) AS commitments,
        COALESCE(expense_totals.paid, 0) + COALESCE(expense_totals.source_paid, 0)
          + COALESCE(expense_totals.finance_paid, 0) AS paidExpenses
      FROM school_budgets budget
      JOIN budget_finance_categories category ON category.id = budget.finance_category_id
      LEFT JOIN budget_financial_years financialYear
        ON financialYear.id = budget.financial_year_id AND financialYear.school_id = budget.school_id
      JOIN users creator ON creator.id = budget.created_by
      LEFT JOIN LATERAL (
        SELECT SUM(CASE
          WHEN expense.status = 'approved' THEN expense.approved_amount
          WHEN expense.status = 'pending' THEN expense.requested_amount
          ELSE 0
        END) AS commitments,
          COALESCE((SELECT SUM(payment.amount)
            FROM budget_expense_payments payment
            JOIN budget_expenses paid_expense ON paid_expense.id = payment.expense_id
            WHERE paid_expense.budget_id = budget.id AND NOT EXISTS (
              SELECT 1 FROM budget_payment_reversals reversal
              WHERE reversal.school_id = payment.school_id AND reversal.payment_id = payment.id
            )), 0) AS paid
          , COALESCE((SELECT SUM(source_expense.amount)
            FROM budget_source_expense_links source_link
            JOIN feeding_expenses source_expense
              ON source_expense.id = source_link.source_transaction_id
              AND source_expense.school_id = source_link.school_id
            WHERE source_link.school_id = budget.school_id
              AND source_link.budget_id = budget.id
              AND source_link.source_module = 'feeding'
          ), 0) AS source_paid,
          COALESCE((SELECT SUM(source_expense.amount)
            FROM budget_finance_expense_links source_link
            JOIN expenses source_expense
              ON source_expense.id = source_link.source_expense_id
              AND source_expense.school_id = source_link.school_id
            WHERE source_link.school_id = budget.school_id
              AND source_link.budget_id = budget.id
              AND source_expense.spent_at::date >= budget.start_date
              AND source_expense.spent_at::date <= budget.end_date
          ), 0) AS finance_paid
        FROM budget_expenses expense WHERE expense.budget_id = budget.id
      ) expense_totals ON TRUE
      WHERE budget.school_id = ?
      ORDER BY budget.created_at DESC, budget.id DESC`, [schoolId]);
    const [expenses] = await pool.query(`
      SELECT expense.id, expense.expense_reference AS reference, expense.budget_id AS budgetId,
        budget.budget_reference AS budgetReference, expense.title, category.name AS financeCategory,
        expense.supplier_or_beneficiary AS supplierOrBeneficiary, expense.requested_amount AS requestedAmount,
        expense.approved_amount AS approvedAmount, expense.expense_date AS expenseDate, expense.status,
        expense.created_by AS createdBy, creator.full_name AS creatorName,
        budget.academic_year AS academicYear, budget.academic_term AS academicTerm,
        budget.financial_year_id AS financialYearId,
        budget.department, budget.finance_category_id AS financeCategoryId,
        COALESCE(payment_totals.paid, 0) AS paidAmount
      FROM budget_expenses expense
      JOIN school_budgets budget ON budget.id = expense.budget_id
      JOIN budget_finance_categories category ON category.id = budget.finance_category_id
      JOIN users creator ON creator.id = expense.created_by
      LEFT JOIN LATERAL (
        SELECT COALESCE(SUM(payment.amount), 0) AS paid
        FROM budget_expense_payments payment WHERE payment.expense_id = expense.id
          AND NOT EXISTS (
            SELECT 1 FROM budget_payment_reversals reversal
            WHERE reversal.school_id = payment.school_id AND reversal.payment_id = payment.id
          )
      ) payment_totals ON TRUE
      WHERE expense.school_id = ?
      ORDER BY expense.created_at DESC, expense.id DESC`, [schoolId]);
    const [manualIncome] = await pool.query(`
      SELECT income.id, income.finance_category_id AS categoryId, category.name AS category,
        income.amount, income.payment_reference AS paymentReference,
        income.source_name AS sourceName, income.received_date AS receivedDate,
        income.notes, income.recorded_by AS recordedBy, income.created_at AS createdAt
      FROM budget_manual_income income
      JOIN budget_finance_categories category ON category.id = income.finance_category_id
      WHERE income.school_id = ?
      ORDER BY income.received_date DESC, income.id DESC`, [schoolId]);
    const [sourceExpenses] = await pool.query(`
      SELECT expense.id AS sourceTransactionId, expense.expense_date AS occurredAt,
        expense.category, expense.description, expense.amount,
        expense.payment_method AS paymentMethod, expense.reference_number AS reference,
        expense.stock_transaction_id AS stockTransactionId,
        supplier.supplier_name AS supplierName, recorder.full_name AS recordedBy,
        source_link.budget_id AS linkedBudgetId,
        linked_budget.budget_reference AS linkedBudgetReference,
        linked_budget.department AS linkedDepartment,
        linked_category.name AS linkedFinanceCategory
      FROM feeding_expenses expense
      LEFT JOIN feeding_suppliers supplier
        ON supplier.id = expense.supplier_id AND supplier.school_id = expense.school_id
      JOIN users recorder ON recorder.id = expense.recorded_by
      LEFT JOIN budget_source_expense_links source_link
        ON source_link.school_id = expense.school_id
        AND source_link.source_module = 'feeding'
        AND source_link.source_transaction_id = expense.id
      LEFT JOIN school_budgets linked_budget
        ON linked_budget.school_id = source_link.school_id
        AND linked_budget.id = source_link.budget_id
      LEFT JOIN budget_finance_categories linked_category
        ON linked_category.school_id = linked_budget.school_id
        AND linked_category.id = linked_budget.finance_category_id
      WHERE expense.school_id = ?
      ORDER BY expense.expense_date DESC, expense.id DESC
      LIMIT 500`,
    [schoolId]);
    const [financeExpenses] = await pool.query(`
      SELECT expense.id AS sourceExpenseId, expense.spent_at::date AS occurredAt,
        expense.category, expense.description, expense.amount,
        recorder.full_name AS recordedBy,
        source_link.budget_id AS linkedBudgetId,
        linked_budget.budget_reference AS linkedBudgetReference,
        linked_budget.department AS linkedDepartment,
        linked_category.name AS linkedFinanceCategory
      FROM expenses expense
      JOIN users recorder ON recorder.id = expense.recorded_by
      LEFT JOIN budget_finance_expense_links source_link
        ON source_link.school_id = expense.school_id
        AND source_link.source_expense_id = expense.id
      LEFT JOIN school_budgets linked_budget
        ON linked_budget.school_id = source_link.school_id
        AND linked_budget.id = source_link.budget_id
      LEFT JOIN budget_finance_categories linked_category
        ON linked_category.school_id = linked_budget.school_id
        AND linked_category.id = linked_budget.finance_category_id
      WHERE expense.school_id = ?
      ORDER BY expense.spent_at DESC, expense.id DESC
      LIMIT 500`,
    [schoolId]);

    const income = [];
    for (const category of categories) {
      if (category.categoryType === 'expense') continue;
      const totals = await incomeForSource(pool, schoolId, category);
      income.push({
        categoryId: category.id, category: category.name, sourceModule: category.sourceModule,
        expected: totals.expected, invoiced: totals.invoiced, received: totals.received,
        outstanding: totals.outstanding, refunds: totals.refunds,
      });
    }
    const [fundingAllocations] = await pool.query(`
      SELECT funding_source AS fundingSource,
        SUM(CASE WHEN status = 'active' THEN approved_amount ELSE planned_amount END) AS allocated
      FROM school_budgets
      WHERE school_id = ? AND status IN ('active', 'pending_accountant', 'pending_administrator', 'pending_director')
      GROUP BY funding_source`, [schoolId]);
    const allocationBySource = new Map(fundingAllocations.map((row) => [row.fundingSource, cents(row.allocated) || 0]));
    const sum = (rows, key, predicate = () => true) => rows
      .filter(predicate)
      .reduce((total, row) => total + (cents(row[key]) || 0), 0);
    const activeBudget = (budget) => budget.status === 'active';
    const approvedExpenses = (expense) => expense.status === 'approved';
    const totalIncomeCents = income.reduce((total, row) => total + (signedCents(row.received) || 0), 0);
    const outstandingIncomeCents = income.reduce((total, row) => total + (cents(row.outstanding) || 0), 0);
    const availableBudgetCents = income.reduce((total, row) => (
      total + Math.max(0, (signedCents(row.received) || 0) - (allocationBySource.get(row.category) || 0))
    ), 0);
    const plannedCents = sum(budgets, 'plannedAmount');
    const approvedCents = sum(budgets, 'approvedAmount', activeBudget);
    const linkedSourcePaidCents = sum(sourceExpenses.filter((expense) => expense.linkedBudgetId), 'amount');
    const linkedFinancePaidCents = sum(financeExpenses.filter((expense) => expense.linkedBudgetId), 'amount');
    const paidExpenseCents = sum(expenses, 'paidAmount');
    const paidCents = paidExpenseCents + linkedSourcePaidCents + linkedFinancePaidCents;
    const approvedExpenseCommitmentsCents = sum(expenses, 'approvedAmount', approvedExpenses);
    const pendingExpenseCommitmentsCents = sum(expenses, 'requestedAmount', (expense) => expense.status === 'pending');
    const commitmentsCents = approvedExpenseCommitmentsCents + pendingExpenseCommitmentsCents
      + linkedSourcePaidCents + linkedFinancePaidCents;
    const outstandingApprovedExpenseCents = Math.max(0, approvedExpenseCommitmentsCents - paidExpenseCents);
    const outstandingCommitmentsCents = Math.max(0, commitmentsCents - paidCents);
    const remainingCents = Math.max(0, approvedCents - commitmentsCents);
    const pendingBudgets = budgets.filter((budget) => budget.status.startsWith('pending_')).length;
    const pendingExpenses = expenses.filter((expense) => expense.status === 'pending').length;
    const overruns = budgets.filter((budget) => (
      budget.status === 'active' && (cents(budget.commitments) || 0) > (cents(budget.approvedAmount) || 0)
    )).length;
    res.json({
      categories, financialYears, academicYears, academicTerms, sourceExpenses, financeExpenses,
      budgets, expenses, income, manualIncome,
      settings: { contingencyThreshold: Number(budgetSettings?.contingencyThreshold ?? 85) },
      summary: {
        plannedBudget: amountString(plannedCents),
        approvedBudget: amountString(approvedCents),
        paidExpenses: amountString(paidCents),
        outstandingApprovedExpenses: amountString(outstandingApprovedExpenseCents),
        committedAmount: amountString(outstandingCommitmentsCents),
        availableBudget: amountString(availableBudgetCents),
        incomeReceived: amountString(totalIncomeCents),
        outstandingIncome: amountString(outstandingIncomeCents),
        remainingBudget: amountString(remainingCents),
        pendingBudgetApprovals: pendingBudgets,
        pendingExpenseApprovals: pendingExpenses,
        budgetOverruns: overruns,
      },
    });
  });

  router.post('/financial-years', authorize('admin', 'school_admin'), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const name = String(req.body?.name || '').trim();
    const startDate = String(req.body?.startDate || '');
    const endDate = String(req.body?.endDate || '');
    if (!name || name.length > 80 || !validDate(startDate) || !validDate(endDate) || endDate < startDate) {
      return res.status(400).json({ error: 'Enter a financial year name and a valid start and end date.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query('SELECT pg_advisory_xact_lock(?, ?)', [schoolId, 108]);
      const [overlaps] = await connection.query(`
        SELECT name FROM budget_financial_years
        WHERE school_id = ? AND status <> 'closed'
          AND start_date <= ? AND end_date >= ?
        LIMIT 1`,
      [schoolId, endDate, startDate]);
      if (overlaps.length) {
        await connection.rollback();
        return res.status(409).json({ error: `This financial year overlaps ${overlaps[0].name}. Choose dates that do not overlap another open financial year.` });
      }
      const [inserted] = await connection.query(`
        INSERT INTO budget_financial_years
          (school_id, name, start_date, end_date, created_by)
        VALUES (?, ?, ?, ?, ?)`,
      [schoolId, name, startDate, endDate, positiveInteger(req.user.sub)]);
      await addAudit(connection, {
        schoolId, recordType: 'financial_year', recordId: inserted.insertId,
        recordReference: name, action: 'created', actor: req.user,
        next: { name, startDate, endDate, status: 'planning' },
      });
      await connection.commit();
      res.status(201).json({ id: inserted.insertId, message: 'Financial year created in planning status.' });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23505') return res.status(409).json({ error: 'A financial year with that name already exists.' });
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/financial-years/for-academic-year', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const academicYearName = String(req.body?.academicYear || '').trim();
    if (!academicYearName || academicYearName.length > 20) {
      return res.status(400).json({ error: 'Choose a valid academic year to align the budget financial year.' });
    }
    const [[academicYear]] = await pool.query(`
      SELECT name, start_date::text AS startDate, end_date::text AS endDate
      FROM academic_years WHERE name = ?`,
    [academicYearName]);
    const startDate = dateOnly(academicYear?.startDate);
    const endDate = dateOnly(academicYear?.endDate);
    if (!academicYear || !validDate(startDate)
      || !validDate(endDate)
      || endDate < startDate) {
      return res.status(400).json({ error: 'Choose an academic year with valid configured start and end dates.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query('SELECT pg_advisory_xact_lock(?, ?)', [schoolId, 108]);
      const [exactPeriods] = await connection.query(`
        SELECT id, name, start_date::text AS startDate, end_date::text AS endDate, status
        FROM budget_financial_years
        WHERE school_id = ? AND start_date = ? AND end_date = ?
        ORDER BY id DESC LIMIT 1`,
      [schoolId, startDate, endDate]);
      if (exactPeriods.length) {
        const exactPeriod = exactPeriods[0];
        if (exactPeriod.status === 'closed') {
          await connection.rollback();
          return res.status(409).json({ error: `Financial year ${exactPeriod.name} matching this academic year is closed.` });
        }
        if (exactPeriod.status === 'planning' && exactPeriod.name !== academicYear.name) {
          const [linkedBudgets] = await connection.query(`
            SELECT id FROM school_budgets
            WHERE school_id = ? AND financial_year_id = ? LIMIT 1`,
          [schoolId, exactPeriod.id]);
          if (!linkedBudgets.length) {
            await connection.query(`
              UPDATE budget_financial_years
              SET name = ?, updated_at = CURRENT_TIMESTAMP
              WHERE school_id = ? AND id = ?`,
            [academicYear.name, schoolId, exactPeriod.id]);
            await addAudit(connection, {
              schoolId, recordType: 'financial_year', recordId: exactPeriod.id,
              recordReference: academicYear.name, action: 'aligned_with_academic_year', actor: req.user,
              previous: { name: exactPeriod.name },
              next: { name: academicYear.name, startDate, endDate, academicYear: academicYear.name },
            });
            exactPeriod.name = academicYear.name;
          }
        }
        await connection.commit();
        return res.json({ financialYear: exactPeriod, created: false });
      }

      const [overlappingPeriods] = await connection.query(`
        SELECT id, name, start_date::text AS startDate, end_date::text AS endDate, status
        FROM budget_financial_years
        WHERE school_id = ? AND status <> 'closed'
          AND start_date <= ? AND end_date >= ?
        ORDER BY start_date`,
      [schoolId, endDate, startDate]);
      if (overlappingPeriods.length === 1 && overlappingPeriods[0].status === 'planning') {
        const [[linkedBudgetRange]] = await connection.query(`
          SELECT COUNT(*) AS budgetCount, MIN(start_date)::text AS earliestStart,
            MAX(end_date)::text AS latestEnd
          FROM school_budgets
          WHERE school_id = ? AND financial_year_id = ?`,
        [schoolId, overlappingPeriods[0].id]);
        const hasLinkedBudgets = Number(linkedBudgetRange?.budgetCount || 0) > 0;
        const linkedBudgetsFit = !hasLinkedBudgets
          || (dateOnly(linkedBudgetRange.earliestStart) >= startDate
            && dateOnly(linkedBudgetRange.latestEnd) <= endDate);
        if (linkedBudgetsFit) {
          await connection.query(`
            UPDATE budget_financial_years
            SET name = ?, start_date = ?, end_date = ?, updated_at = CURRENT_TIMESTAMP
            WHERE school_id = ? AND id = ?`,
          [academicYear.name, startDate, endDate, schoolId, overlappingPeriods[0].id]);
          await addAudit(connection, {
            schoolId, recordType: 'financial_year', recordId: overlappingPeriods[0].id,
            recordReference: academicYear.name, action: 'aligned_with_academic_year', actor: req.user,
            previous: {
              name: overlappingPeriods[0].name,
              startDate: dateOnly(overlappingPeriods[0].startDate),
              endDate: dateOnly(overlappingPeriods[0].endDate),
            },
            next: { name: academicYear.name, startDate, endDate, academicYear: academicYear.name },
          });
          await connection.commit();
          return res.json({
            financialYear: {
              id: overlappingPeriods[0].id, name: academicYear.name, startDate, endDate,
              status: 'planning',
            },
            created: false,
          });
        }
        await connection.rollback();
        return res.status(409).json({
          error: `Financial year ${overlappingPeriods[0].name} has linked budgets outside the selected academic year dates. Update the academic year dates to include those budgets or keep the existing financial year unchanged.`,
        });
      }
      if (overlappingPeriods.length) {
        await connection.rollback();
        return res.status(409).json({
          error: `Academic year ${academicYear.name} overlaps ${overlappingPeriods.map((period) => period.name).join(', ')}. Existing budgets or active financial years prevent automatic alignment.`,
        });
      }

      const [inserted] = await connection.query(`
        INSERT INTO budget_financial_years
          (school_id, name, start_date, end_date, created_by)
        VALUES (?, ?, ?, ?, ?)`,
      [schoolId, academicYear.name, startDate, endDate, positiveInteger(req.user.sub)]);
      await addAudit(connection, {
        schoolId, recordType: 'financial_year', recordId: inserted.insertId,
        recordReference: academicYear.name, action: 'created_for_academic_year', actor: req.user,
        next: { name: academicYear.name, startDate, endDate, status: 'planning', academicYear: academicYear.name },
      });
      await connection.commit();
      return res.status(201).json({
        financialYear: {
          id: inserted.insertId, name: academicYear.name, startDate, endDate, status: 'planning',
        },
        created: true,
      });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23505') {
        return res.status(409).json({ error: 'A matching financial year already exists. Refresh the Budget page and try again.' });
      }
      throw error;
    } finally {
      connection.release();
    }
  });

  router.patch('/financial-years/:id', authorize('admin', 'school_admin'), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const financialYearId = positiveInteger(req.params.id);
    const status = String(req.body?.status || '');
    if (!financialYearId || !['planning', 'active', 'closed'].includes(status)) {
      return res.status(400).json({ error: 'Choose a valid financial year and status.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query('SELECT pg_advisory_xact_lock(?, ?)', [schoolId, 108]);
      const [[financialYear]] = await connection.query(`
        SELECT id, name, status FROM budget_financial_years
        WHERE id = ? AND school_id = ? FOR UPDATE`,
      [financialYearId, schoolId]);
      if (!financialYear) {
        await connection.rollback();
        return res.status(404).json({ error: 'Financial year not found.' });
      }
      if (financialYear.status === 'closed' && status !== 'closed') {
        await connection.rollback();
        return res.status(409).json({ error: 'A closed financial year cannot be reopened.' });
      }
      if (financialYear.status === 'active' && status === 'planning') {
        await connection.rollback();
        return res.status(409).json({ error: 'An active financial year can only be closed.' });
      }
      let replacedActiveYear = null;
      if (status === 'active') {
        const [activeYears] = await connection.query(`
          SELECT id, name FROM budget_financial_years
          WHERE school_id = ? AND status = 'active' AND id <> ? FOR UPDATE`,
        [schoolId, financialYearId]);
        for (const activeYear of activeYears) {
          await connection.query(`
            UPDATE budget_financial_years
            SET status = 'planning', updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND school_id = ?`,
          [activeYear.id, schoolId]);
          await addAudit(connection, {
            schoolId, recordType: 'financial_year', recordId: activeYear.id,
            recordReference: activeYear.name, action: 'status_updated', actor: req.user,
            previous: { status: 'active' }, next: { status: 'planning' },
            reason: `Replaced by active financial year ${financialYear.name}.`,
          });
          replacedActiveYear = activeYear;
        }
      }
      await connection.query(`
        UPDATE budget_financial_years
        SET status = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND school_id = ?`,
      [status, financialYearId, schoolId]);
      await addAudit(connection, {
        schoolId, recordType: 'financial_year', recordId: financialYearId,
        recordReference: financialYear.name, action: 'status_updated', actor: req.user,
        previous: { status: financialYear.status }, next: { status },
      });
      await connection.commit();
      res.json({
        message: replacedActiveYear
          ? `${financialYear.name} is now active. ${replacedActiveYear.name} was returned to planning.`
          : `Financial year marked ${status}.`,
        status,
      });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23505') return res.status(409).json({ error: 'Another financial year is already active.' });
      throw error;
    } finally {
      connection.release();
    }
  });

  router.put('/settings', authorize('admin', 'school_admin'), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const threshold = Number(req.body?.contingencyThreshold);
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) {
      return res.status(400).json({ error: 'Contingency warning threshold must be between 0 and 100 percent.' });
    }
    const [[previous]] = await pool.query(
      'SELECT contingency_threshold AS threshold FROM school_budget_settings WHERE school_id = ?',
      [schoolId],
    );
    await pool.query(`
      INSERT INTO school_budget_settings (school_id, contingency_threshold, updated_by)
      VALUES (?, ?, ?)
      ON CONFLICT (school_id) DO UPDATE SET contingency_threshold = EXCLUDED.contingency_threshold,
        updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP`,
    [schoolId, threshold, positiveInteger(req.user.sub)]);
    await addAudit(pool, {
      schoolId, recordType: 'budget_settings', recordId: schoolId,
      recordReference: `BUDGET-SETTINGS-${schoolId}`, action: 'contingency_threshold_updated',
      actor: req.user, previous: { contingencyThreshold: previous?.threshold ?? 85 },
      next: { contingencyThreshold: threshold },
    });
    res.json({ message: 'Budget contingency threshold updated.', contingencyThreshold: threshold });
  });

  router.post('/categories', authorize('admin', 'school_admin'), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const name = String(req.body?.name || '').trim();
    const categoryType = String(req.body?.categoryType || 'expense');
    if (!name || name.length > 100 || !['income', 'expense', 'mixed'].includes(categoryType)) {
      return res.status(400).json({ error: 'Enter a finance category name and valid category type.' });
    }
    const [inserted] = await pool.query(`
      INSERT INTO budget_finance_categories (school_id, name, category_type, created_by)
      VALUES (?, ?, ?, ?)
      ON CONFLICT (school_id, name) DO NOTHING`,
    [schoolId, name, categoryType, positiveInteger(req.user.sub)]);
    if (!inserted.affectedRows) return res.status(409).json({ error: 'That finance category already exists.' });
    await addAudit(pool, {
      schoolId, recordType: 'finance_category', recordId: inserted.insertId,
      recordReference: name, action: 'created', actor: req.user,
      next: { name, categoryType },
    });
    res.status(201).json({ id: inserted.insertId, message: 'Finance category created.' });
  });

  router.post('/finance-expenses/:id/link', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const sourceExpenseId = positiveInteger(req.params.id);
    const budgetId = positiveInteger(req.body?.budgetId);
    if (!sourceExpenseId || !budgetId || req.body?.confirmNoDuplicate !== true) {
      return res.status(400).json({ error: 'Choose a budget and confirm that this expense is not recorded in another expense ledger.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const lockIds = [sourceExpenseId, budgetId].sort((left, right) => left - right);
      await connection.query(
        'SELECT pg_advisory_xact_lock(?, ?), pg_advisory_xact_lock(?, ?)',
        [schoolId, lockIds[0], schoolId, lockIds[1]],
      );
      const [[budget]] = await connection.query(`
        SELECT budget.id, budget.budget_reference AS reference,
          budget.start_date::text AS startDate, budget.end_date::text AS endDate
        FROM school_budgets budget
        JOIN budget_finance_categories category
          ON category.id = budget.finance_category_id AND category.school_id = budget.school_id
          AND category.category_type IN ('expense', 'mixed')
        WHERE budget.id = ? AND budget.school_id = ? AND budget.status = 'active'
        FOR UPDATE OF budget`,
      [budgetId, schoolId]);
      if (!budget) {
        await connection.rollback();
        return res.status(400).json({ error: 'Choose an active expense budget in this school.' });
      }
      const [[expense]] = await connection.query(`
        SELECT id, category, description, amount, spent_at::date AS occurredAt
        FROM expenses WHERE id = ? AND school_id = ? FOR SHARE`,
      [sourceExpenseId, schoolId]);
      if (!expense) {
        await connection.rollback();
        return res.status(404).json({ error: 'Finance source expense not found.' });
      }
      if (dateOnly(expense.occurredAt) < dateOnly(budget.startDate)
        || dateOnly(expense.occurredAt) > dateOnly(budget.endDate)) {
        await connection.rollback();
        return res.status(409).json({ error: 'The finance expense date is outside the selected budget period.' });
      }
      const [[duplicate]] = await connection.query(`
        SELECT 'budget' AS source
        FROM budget_expenses existing
        WHERE existing.school_id = ? AND existing.expense_date = ?::date
          AND existing.requested_amount = ? AND existing.status <> 'cancelled'
          AND (LOWER(BTRIM(existing.title)) = LOWER(BTRIM(?))
            OR LOWER(BTRIM(existing.description)) = LOWER(BTRIM(?)))
        UNION ALL
        SELECT 'feeding' AS source
        FROM feeding_expenses existing
        WHERE existing.school_id = ? AND existing.expense_date = ?::date
          AND existing.amount = ? AND LOWER(BTRIM(existing.description)) = LOWER(BTRIM(?))
        LIMIT 1`,
      [schoolId, expense.occurredAt, expense.amount, expense.description, expense.description,
        schoolId, expense.occurredAt, expense.amount, expense.description]);
      if (duplicate) {
        await connection.rollback();
        return res.status(409).json({ error: `A matching ${duplicate.source} expense already exists for this date and amount. Resolve the duplicate before linking.` });
      }
      const [existing] = await connection.query(`
        SELECT id FROM budget_finance_expense_links
        WHERE school_id = ? AND source_expense_id = ?`,
      [schoolId, sourceExpenseId]);
      if (existing.length) {
        await connection.rollback();
        return res.status(409).json({ error: 'This finance expense is already linked to a budget.' });
      }
      const [inserted] = await connection.query(`
        INSERT INTO budget_finance_expense_links
          (school_id, budget_id, source_expense_id, created_by)
        VALUES (?, ?, ?, ?)`,
      [schoolId, budgetId, sourceExpenseId, positiveInteger(req.user.sub)]);
      await addAudit(connection, {
        schoolId, recordType: 'finance_expense_link', recordId: inserted.insertId,
        recordReference: `FIN-EXP-${sourceExpenseId}`, action: 'linked_to_budget', actor: req.user,
        next: {
          sourceExpenseId, category: expense.category, amount: expense.amount,
          occurredAt: expense.occurredAt, budgetId, budgetReference: budget.reference,
        },
      });
      await notifyBudgetUtilization(connection, { schoolId, budgetId });
      await connection.commit();
      res.status(201).json({ id: inserted.insertId, message: 'Finance expense linked to budget.' });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23505') return res.status(409).json({ error: 'This finance expense has already been linked to a budget.' });
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/source-expenses/:id/link', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const sourceTransactionId = positiveInteger(req.params.id);
    const budgetId = positiveInteger(req.body?.budgetId);
    if (!sourceTransactionId || !budgetId) {
      return res.status(400).json({ error: 'Choose a valid feeding expense and budget.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query('SELECT pg_advisory_xact_lock(?, ?)', [schoolId, budgetId]);
      const [[budget]] = await connection.query(`
        SELECT budget.id, budget.budget_reference AS reference,
          budget.start_date::text AS startDate, budget.end_date::text AS endDate,
          category.id AS categoryId
        FROM school_budgets budget
        JOIN budget_finance_categories category
          ON category.id = budget.finance_category_id
          AND category.school_id = budget.school_id
          AND category.source_module = 'feeding'
          AND category.category_type IN ('expense', 'mixed')
        WHERE budget.id = ? AND budget.school_id = ? AND budget.status = 'active'
        FOR UPDATE OF budget`,
      [budgetId, schoolId]);
      if (!budget) {
        await connection.rollback();
        return res.status(400).json({ error: 'Choose an active feeding budget in this school.' });
      }
      const [[expense]] = await connection.query(`
        SELECT expense.id, expense.expense_date AS occurredAt, expense.amount,
          expense.reference_number AS reference, expense.description
        FROM feeding_expenses expense
        WHERE expense.id = ? AND expense.school_id = ?
        FOR SHARE`,
      [sourceTransactionId, schoolId]);
      if (!expense) {
        await connection.rollback();
        return res.status(404).json({ error: 'Feeding source expense not found.' });
      }
      if (dateOnly(expense.occurredAt) < dateOnly(budget.startDate)
        || dateOnly(expense.occurredAt) > dateOnly(budget.endDate)) {
        await connection.rollback();
        return res.status(409).json({ error: 'The feeding expense date is outside the selected budget period.' });
      }
      const [existing] = await connection.query(`
        SELECT id FROM budget_source_expense_links
        WHERE school_id = ? AND source_module = 'feeding' AND source_transaction_id = ?`,
      [schoolId, sourceTransactionId]);
      if (existing.length) {
        await connection.rollback();
        return res.status(409).json({ error: 'This source expense is already linked to a budget.' });
      }
      const [inserted] = await connection.query(`
        INSERT INTO budget_source_expense_links
          (school_id, budget_id, source_module, source_transaction_id, created_by)
        VALUES (?, ?, 'feeding', ?, ?)`,
      [schoolId, budgetId, sourceTransactionId, positiveInteger(req.user.sub)]);
      await addAudit(connection, {
        schoolId, recordType: 'source_expense_link', recordId: inserted.insertId,
        recordReference: expense.reference || `FEEDING-${sourceTransactionId}`,
        action: 'linked_to_budget', actor: req.user,
        next: {
          sourceModule: 'feeding', sourceTransactionId, budgetId,
          budgetReference: budget.reference, amount: expense.amount, occurredAt: expense.occurredAt,
        },
      });
      await notifyBudgetUtilization(connection, { schoolId, budgetId });
      await connection.commit();
      res.status(201).json({ id: inserted.insertId, message: 'Existing feeding expense linked to the budget. Its stock movement was not counted as another cash expense.' });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23505') return res.status(409).json({ error: 'This feeding expense has already been linked to a budget.' });
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/income', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const categoryId = positiveInteger(req.body?.financeCategoryId);
    const amount = cents(req.body?.amount);
    const paymentReference = String(req.body?.paymentReference || '').trim();
    const sourceName = String(req.body?.sourceName || '').trim();
    const receivedDate = String(req.body?.receivedDate || '');
    const notes = String(req.body?.notes || '').trim();
    if (!categoryId || !amount || amount <= 0 || !paymentReference || paymentReference.length > 120
      || sourceName.length > 160 || notes.length > 5000 || !validDate(receivedDate)) {
      return res.status(400).json({ error: 'Enter a valid income category, positive amount, reference and date.' });
    }
    const [[category]] = await pool.query(`
      SELECT id, name FROM budget_finance_categories
      WHERE id = ? AND school_id = ? AND is_active = TRUE
        AND source_module IS NULL AND category_type IN ('income', 'mixed')`,
    [categoryId, schoolId]);
    if (!category) return res.status(400).json({ error: 'Choose a manual income category configured for your school.' });
    const [inserted] = await pool.query(`
      INSERT INTO budget_manual_income
        (school_id, finance_category_id, amount, payment_reference, source_name, received_date, notes, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (school_id, payment_reference) DO NOTHING`,
    [schoolId, categoryId, amountString(amount), paymentReference, sourceName, receivedDate, notes, positiveInteger(req.user.sub)]);
    if (!inserted.affectedRows) return res.status(409).json({ error: 'That income payment reference is already recorded.' });
    await addAudit(pool, {
      schoolId, recordType: 'income', recordId: inserted.insertId,
      recordReference: paymentReference, action: 'recorded', actor: req.user,
      next: { category: category.name, amount: amountString(amount), sourceName, receivedDate },
    });
    res.status(201).json({ id: inserted.insertId, message: 'Income recorded.' });
  });

  router.get('/income/transactions', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const categoryId = req.query.financeCategoryId ? positiveInteger(req.query.financeCategoryId) : null;
    if (req.query.financeCategoryId && !categoryId) {
      return res.status(400).json({ error: 'Choose a valid finance category.' });
    }
    let categories;
    if (categoryId) {
      const [rows] = await pool.query(`
        SELECT id, name, source_module AS sourceModule
        FROM budget_finance_categories WHERE id = ? AND school_id = ? AND is_active = TRUE`,
      [categoryId, schoolId]);
      categories = rows;
      if (!categories.length) return res.status(404).json({ error: 'Finance category not found.' });
    } else {
      const [rows] = await pool.query(`
        SELECT id, name, source_module AS sourceModule
        FROM budget_finance_categories
        WHERE school_id = ? AND is_active = TRUE AND category_type IN ('income', 'mixed')`,
      [schoolId]);
      categories = rows;
    }
    const transactions = [];
    for (const category of categories) {
      const source = SOURCE_TABLES[category.sourceModule];
      if (source) {
        const isSchoolFee = category.sourceModule === 'school_fees';
        const [rows] = await pool.query(`
          SELECT payment.id AS "transactionId", payment.reference,
            payment.amount, payment.paid_at AS "occurredAt",
            ${isSchoolFee ? `COALESCE((SELECT SUM(refund.amount)
              FROM school_fee_refunds refund
              WHERE refund.school_id = student.school_id AND refund.fee_payment_id = payment.id
                AND NOT EXISTS (
                  SELECT 1 FROM school_fee_refund_reversals reversal
                  WHERE reversal.school_id = refund.school_id AND reversal.fee_refund_id = refund.id
                )), 0)` : '0'} AS "refundedAmount",
            student.id AS "studentId", student.full_name AS "studentName",
            student.academic_year AS "academicYear",
            category.id AS "categoryId", category.name AS category,
            category.source_module AS "sourceModule"
          FROM ${source[0]} payment
          JOIN students student ON student.id = payment.student_id
          JOIN budget_finance_categories category ON category.id = ? AND category.school_id = student.school_id
          WHERE student.school_id = ?
            AND ${isSchoolFee
              ? '(payment.school_id = student.school_id OR payment.school_id IS NULL)'
              : "student.status = 'active' AND payment.school_id = student.school_id"}
          ORDER BY payment.paid_at DESC, payment.id DESC LIMIT 300`,
        [category.id, schoolId]);
        transactions.push(...rows.map((row) => ({ ...row, transactionType: 'source_payment' })));
        if (isSchoolFee) {
          const [refundRows] = await pool.query(`
            SELECT refund.id AS "transactionId", refund.refund_reference AS reference,
              -refund.amount AS amount, refund.refund_date AS "occurredAt",
              fee.reference AS "feePaymentReference", fee.id AS "feePaymentId",
              EXISTS (SELECT 1 FROM school_fee_refund_reversals reversal
                WHERE reversal.school_id = refund.school_id AND reversal.fee_refund_id = refund.id) AS "isReversed",
              student.id AS "studentId", student.full_name AS "studentName",
              student.academic_year AS "academicYear",
              category.id AS "categoryId", category.name AS category,
              category.source_module AS "sourceModule"
            FROM school_fee_refunds refund
            JOIN fees fee ON fee.id = refund.fee_payment_id AND fee.school_id = refund.school_id
            JOIN students student ON student.id = fee.student_id AND student.school_id = refund.school_id
            JOIN budget_finance_categories category ON category.id = ? AND category.school_id = refund.school_id
            WHERE refund.school_id = ?
            ORDER BY refund.refund_date DESC, refund.id DESC LIMIT 300`,
          [category.id, schoolId]);
          transactions.push(...refundRows.map((row) => ({ ...row, transactionType: 'school_fee_refund' })));
          const [reversalRows] = await pool.query(`
            SELECT reversal.id AS "transactionId", reversal.reversal_reference AS reference,
              refund.amount, reversal.reversal_date AS "occurredAt",
              refund.refund_reference AS "refundReference",
              student.id AS "studentId", student.full_name AS "studentName",
              student.academic_year AS "academicYear",
              category.id AS "categoryId", category.name AS category,
              category.source_module AS "sourceModule"
            FROM school_fee_refund_reversals reversal
            JOIN school_fee_refunds refund
              ON refund.id = reversal.fee_refund_id AND refund.school_id = reversal.school_id
            JOIN fees fee ON fee.id = refund.fee_payment_id AND fee.school_id = refund.school_id
            JOIN students student ON student.id = fee.student_id AND student.school_id = reversal.school_id
            JOIN budget_finance_categories category ON category.id = ? AND category.school_id = reversal.school_id
            WHERE reversal.school_id = ?
            ORDER BY reversal.reversal_date DESC, reversal.id DESC LIMIT 300`,
          [category.id, schoolId]);
          transactions.push(...reversalRows.map((row) => ({ ...row, transactionType: 'school_fee_refund_reversal' })));
        }
      } else {
        const [rows] = await pool.query(`
          SELECT income.id AS "transactionId", income.payment_reference AS reference,
            income.amount, income.received_date AS "occurredAt",
            income.source_name AS "studentName", NULL AS "studentId",
            NULL AS "academicYear", category.id AS "categoryId",
            category.name AS category, category.source_module AS "sourceModule"
          FROM budget_manual_income income
          JOIN budget_finance_categories category
            ON category.id = income.finance_category_id AND category.school_id = income.school_id
          WHERE income.school_id = ? AND income.finance_category_id = ?
          ORDER BY income.received_date DESC, income.id DESC LIMIT 300`,
        [schoolId, category.id]);
        transactions.push(...rows.map((row) => ({ ...row, transactionType: 'manual_income' })));
      }
    }
    transactions.sort((left, right) => String(right.occurredAt).localeCompare(String(left.occurredAt))
      || Number(right.transactionId) - Number(left.transactionId));
    res.json({ transactions: transactions.slice(0, 500), accountingBasis: 'cash_received' });
  });

  router.post('/fee-refunds', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const feePaymentId = positiveInteger(req.body?.feePaymentId);
    const refundCents = cents(req.body?.amount);
    const refundReference = String(req.body?.refundReference || '').trim();
    const refundDate = String(req.body?.refundDate || '');
    const reason = String(req.body?.reason || '').trim();
    if (!feePaymentId || !refundCents || !refundReference || refundReference.length > 120
      || !validDate(refundDate) || !reason || reason.length > 1000) {
      return res.status(400).json({ error: 'Choose a fee payment and enter a positive refund, unique reference, valid date, and reason.' });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[payment]] = await connection.query(`
        SELECT payment.id, payment.reference, payment.amount, payment.paid_at::date AS paidDate
        FROM fees payment
        JOIN students student ON student.id = payment.student_id
          AND student.school_id = payment.school_id
        WHERE payment.id = ? AND payment.school_id = ? AND student.school_id = ?
        FOR UPDATE OF payment`,
      [feePaymentId, schoolId, schoolId]);
      if (!payment) {
        await connection.rollback();
        return res.status(404).json({ error: 'School-fee payment not found in this school.' });
      }
      if (refundDate < dateOnly(payment.paidDate)) {
        await connection.rollback();
        return res.status(409).json({ error: 'The refund date cannot be earlier than the original fee payment.' });
      }
      const [[refundTotals]] = await connection.query(`
        SELECT COALESCE(SUM(refund.amount), 0) AS total
        FROM school_fee_refunds refund
        WHERE refund.school_id = ? AND refund.fee_payment_id = ?
          AND NOT EXISTS (
            SELECT 1 FROM school_fee_refund_reversals reversal
            WHERE reversal.school_id = refund.school_id AND reversal.fee_refund_id = refund.id
          )`,
      [schoolId, feePaymentId]);
      const paidCents = cents(payment.amount);
      const refundedCents = cents(refundTotals?.total ?? '0');
      if (paidCents === null || refundedCents === null || refundCents > paidCents - refundedCents) {
        await connection.rollback();
        return res.status(409).json({
          error: `Refund exceeds the unrefunded payment balance of ${amountString(Math.max(0, (paidCents || 0) - (refundedCents || 0)))} RWF.`,
        });
      }
      const [inserted] = await connection.query(`
        INSERT INTO school_fee_refunds
          (school_id, fee_payment_id, amount, refund_reference, refund_date, reason, recorded_by)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [schoolId, feePaymentId, amountString(refundCents), refundReference, refundDate, reason, positiveInteger(req.user.sub)]);
      await addAudit(connection, {
        schoolId, recordType: 'school_fee_refund', recordId: inserted.insertId,
        recordReference: refundReference, action: 'recorded', actor: req.user,
        next: {
          feePaymentId, feePaymentReference: payment.reference,
          amount: amountString(refundCents), refundDate, reason,
        },
      });
      await connection.commit();
      res.status(201).json({ id: inserted.insertId, message: 'School-fee refund recorded.' });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23505') return res.status(409).json({ error: 'That refund reference is already recorded in this school.' });
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/fee-refunds/:id/reversal', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const refundId = positiveInteger(req.params.id);
    const reversalDate = String(req.body?.reversalDate || '');
    const reason = String(req.body?.reason || '').trim();
    if (!refundId || !validDate(reversalDate) || !reason || reason.length > 1000) {
      return res.status(400).json({ error: 'Choose a valid reversal date and enter a reason.' });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[refund]] = await connection.query(`
        SELECT refund.id, refund.refund_reference AS reference, refund.amount,
          refund.refund_date::text AS refundDate, payment.reference AS feePaymentReference
        FROM school_fee_refunds refund
        JOIN fees payment ON payment.id = refund.fee_payment_id AND payment.school_id = refund.school_id
        WHERE refund.id = ? AND refund.school_id = ?
        FOR UPDATE OF refund`,
      [refundId, schoolId]);
      if (!refund) {
        await connection.rollback();
        return res.status(404).json({ error: 'School-fee refund not found in this school.' });
      }
      if (reversalDate < dateOnly(refund.refundDate)) {
        await connection.rollback();
        return res.status(409).json({ error: 'The reversal date cannot be earlier than the original refund.' });
      }
      const [[existingReversal]] = await connection.query(`
        SELECT id FROM school_fee_refund_reversals
        WHERE school_id = ? AND fee_refund_id = ?`,
      [schoolId, refundId]);
      if (existingReversal) {
        await connection.rollback();
        return res.status(409).json({ error: 'This school-fee refund has already been reversed.' });
      }
      const reversalReference = `SFR-REV-${refundId}`;
      const [inserted] = await connection.query(`
        INSERT INTO school_fee_refund_reversals
          (school_id, fee_refund_id, reversal_reference, reversal_date, reason, recorded_by)
        VALUES (?, ?, ?, ?, ?, ?)`,
      [schoolId, refundId, reversalReference, reversalDate, reason, positiveInteger(req.user.sub)]);
      await addAudit(connection, {
        schoolId, recordType: 'school_fee_refund_reversal', recordId: inserted.insertId,
        recordReference: reversalReference, action: 'recorded', actor: req.user,
        previous: { refundId, refundReference: refund.reference, amount: refund.amount, status: 'active' },
        next: { refundId, refundReference: refund.reference, amount: refund.amount, status: 'reversed', reversalDate },
        reason,
      });
      await connection.commit();
      res.status(201).json({ id: inserted.insertId, reference: reversalReference, message: 'School-fee refund reversal recorded.' });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23505') return res.status(409).json({ error: 'This school-fee refund has already been reversed.' });
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/budgets', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const body = req.body || {};
    const title = String(body.title || '').trim();
    const academicYear = String(body.academicYear || '').trim();
    const academicTerm = String(body.academicTerm || '').trim();
    const department = String(body.department || '').trim();
    const description = String(body.description || '').trim();
    const fundingSource = String(body.fundingSource || '').trim();
    const amount = cents(body.plannedAmount);
    const categoryId = positiveInteger(body.financeCategoryId);
    const financialYearId = positiveInteger(body.financialYearId);
    const contingencyPercent = Number(body.contingencyPercent ?? 15);
    const duration = String(body.duration || '');
    if (!title || title.length > 160 || !academicYear || academicYear.length > 20
      || academicTerm.length > 60 || department.length > 120 || description.length > 10000
      || !fundingSource || fundingSource.length > 100 || !categoryId || !amount
      || !['annual', 'term', 'quarterly', 'monthly', 'custom'].includes(duration)
      || !validDate(body.startDate) || !validDate(body.endDate)
      || body.endDate < body.startDate || !Number.isFinite(contingencyPercent)
      || contingencyPercent < 0 || contingencyPercent > 100) {
      return res.status(400).json({ error: 'Enter a title, category, academic year, period, funding source, valid dates and a positive planned amount.' });
    }
    if (!financialYearId) {
      return res.status(400).json({ error: 'Select a financial year before saving this budget.' });
    }
    const [[category]] = await pool.query(`
      SELECT id, category_type AS categoryType FROM budget_finance_categories
      WHERE id = ? AND school_id = ? AND is_active = TRUE AND category_type IN ('expense', 'mixed')`,
    [categoryId, schoolId]);
    if (!category) return res.status(400).json({ error: 'Choose an active finance category in your school.' });
    const [[source]] = await pool.query(`
      SELECT name FROM budget_finance_categories
      WHERE school_id = ? AND name = ? AND is_active = TRUE AND category_type IN ('income', 'mixed')`,
    [schoolId, fundingSource]);
    if (!source) return res.status(400).json({ error: 'Choose an active income or mixed finance category as the funding source.' });
    const budgetReference = reference('BUD');
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const periodError = await academicPeriodError(connection, {
        academicYear, academicTerm,
        duration, startDate: body.startDate, endDate: body.endDate,
      });
      if (periodError) {
        await connection.rollback();
        return res.status(400).json({ error: periodError });
      }
      const [[financialYear]] = await connection.query(`
        SELECT id FROM budget_financial_years
        WHERE id = ? AND school_id = ? AND status <> 'closed'
        FOR SHARE`,
      [financialYearId, schoolId]);
      if (!financialYear) {
        await connection.rollback();
        return res.status(400).json({ error: 'Choose an open financial year configured for this school.' });
      }
      await connection.query('SELECT pg_advisory_xact_lock(?, ?)', [schoolId, categoryId]);
      const [conflicts] = await connection.query(`
        SELECT budget_reference AS reference, title, start_date AS startDate, end_date AS endDate
        FROM school_budgets
        WHERE school_id = ? AND finance_category_id = ?
          AND funding_source = ? AND department IS NOT DISTINCT FROM ?
          AND status IN ('pending_accountant', 'pending_administrator', 'pending_director', 'active')
          AND start_date <= ? AND end_date >= ?
        LIMIT 1`,
      [schoolId, categoryId, fundingSource, String(body.department || '').trim() || null, body.endDate, body.startDate]);
      if (conflicts.length) {
        await connection.rollback();
        return res.status(409).json({ error: `This period overlaps active budget ${conflicts[0].reference}. Revise that budget or choose a non-overlapping period.` });
      }
      const [inserted] = await connection.query(`
        INSERT INTO school_budgets
          (school_id, budget_reference, title, finance_category_id, department, academic_year,
           academic_term, financial_year_id, duration, start_date, end_date, planned_amount, funding_source,
           description, contingency_percent, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        schoolId, budgetReference, title, categoryId, department || null,
        academicYear, academicTerm || null, financialYearId, duration,
        body.startDate, body.endDate, amountString(amount), fundingSource,
        description, contingencyPercent,
        positiveInteger(req.user.sub),
      ]);
      await addAudit(connection, {
        schoolId, recordType: 'budget', recordId: inserted.insertId, recordReference: budgetReference,
        action: 'created', actor: req.user,
        next: { title, categoryId, academicYear, financialYearId, duration, startDate: body.startDate, endDate: body.endDate, plannedAmount: amountString(amount) },
      });
      await connection.commit();
      res.status(201).json({ id: inserted.insertId, reference: budgetReference, message: 'Budget draft saved.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.patch('/budgets/:id', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const budgetId = positiveInteger(req.params.id);
    const body = req.body || {};
    const title = String(body.title || '').trim();
    const academicYear = String(body.academicYear || '').trim();
    const fundingSource = String(body.fundingSource || '').trim();
    const amount = cents(body.plannedAmount);
    const categoryId = positiveInteger(body.financeCategoryId);
    const financialYearId = positiveInteger(body.financialYearId);
    const duration = String(body.duration || '');
    const description = String(body.description || '').trim();
    const department = String(body.department || '').trim();
    const academicTerm = String(body.academicTerm || '').trim();
    if (!title || title.length > 160 || !academicYear || academicYear.length > 20 || !financialYearId
      || !fundingSource || fundingSource.length > 100 || !categoryId || !amount
      || !['annual', 'term', 'quarterly', 'monthly', 'custom'].includes(duration)
      || !validDate(body.startDate) || !validDate(body.endDate) || body.endDate < body.startDate
      || department.length > 120 || academicTerm.length > 60 || description.length > 10000) {
      return res.status(400).json({ error: 'Enter a title, category, academic year, financial year, period, funding source, valid dates and a positive planned amount.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[previous]] = await connection.query(`
        SELECT * FROM school_budgets WHERE id = ? AND school_id = ? FOR UPDATE`,
      [budgetId, schoolId]);
      if (!previous) {
        await connection.rollback();
        return res.status(404).json({ error: 'Budget not found.' });
      }
      if (!['draft', 'evaluation_required', 'rejected'].includes(previous.status)) {
        await connection.rollback();
        return res.status(409).json({ error: 'Only draft or rejected budgets can be edited directly. Active budgets require an approved revision.' });
      }
      if (Number(previous.created_by) !== Number(req.user.sub)
        && !['admin', 'school_admin'].includes(req.user.role)) {
        await connection.rollback();
        return res.status(403).json({ error: 'Only the creator or a school finance administrator can edit this draft.' });
      }
      const periodError = await academicPeriodError(connection, {
        academicYear, academicTerm, duration, startDate: body.startDate, endDate: body.endDate,
      });
      if (periodError) {
        await connection.rollback();
        return res.status(400).json({ error: periodError });
      }
      const [[financialYear]] = await connection.query(`
        SELECT id FROM budget_financial_years
        WHERE id = ? AND school_id = ? AND status <> 'closed'
        FOR SHARE`,
      [financialYearId, schoolId]);
      if (!financialYear) {
        await connection.rollback();
        return res.status(400).json({ error: 'Choose an open financial year configured for this school.' });
      }
      const [[category]] = await connection.query(`
        SELECT id FROM budget_finance_categories
        WHERE id = ? AND school_id = ? AND is_active = TRUE AND category_type IN ('expense', 'mixed')`,
      [categoryId, schoolId]);
      const [[source]] = await connection.query(`
        SELECT id FROM budget_finance_categories
        WHERE school_id = ? AND name = ? AND is_active = TRUE AND category_type IN ('income', 'mixed')`,
      [schoolId, fundingSource]);
      if (!category || !source) {
        await connection.rollback();
        return res.status(400).json({ error: 'Choose active finance and funding categories in your school.' });
      }
      const [conflicts] = await connection.query(`
        SELECT budget_reference AS reference FROM school_budgets
        WHERE school_id = ? AND finance_category_id = ? AND funding_source = ?
          AND department IS NOT DISTINCT FROM ?
          AND status IN ('pending_accountant', 'pending_administrator', 'pending_director', 'active')
          AND start_date <= ? AND end_date >= ? AND id <> ? LIMIT 1`,
      [schoolId, categoryId, fundingSource, department || null, body.endDate, body.startDate, budgetId]);
      if (conflicts.length) {
        await connection.rollback();
        return res.status(409).json({ error: `The revised draft overlaps active budget ${conflicts[0].reference}.` });
      }
      await connection.query(`
        UPDATE school_budgets SET title = ?, finance_category_id = ?, department = ?,
          academic_year = ?, academic_term = ?, financial_year_id = ?, duration = ?, start_date = ?, end_date = ?,
          planned_amount = ?, funding_source = ?, description = ?, version = version + 1,
          status = 'evaluation_required', updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND school_id = ?`,
      [
        title, categoryId, department || null, academicYear, academicTerm || null,
        financialYearId, duration, body.startDate, body.endDate, amountString(amount), fundingSource,
        description, budgetId, schoolId,
      ]);
      await addAudit(connection, {
        schoolId, recordType: 'budget', recordId: budgetId, recordReference: previous.budget_reference,
        action: previous.status === 'rejected' ? 'rejected_budget_revised' : 'draft_updated', actor: req.user,
        previous: {
          title: previous.title, plannedAmount: previous.planned_amount,
          startDate: previous.start_date, endDate: previous.end_date, version: previous.version,
        },
        next: { title, plannedAmount: amountString(amount), startDate: body.startDate, endDate: body.endDate, version: previous.version + 1 },
      });
      await connection.commit();
      res.json({ id: budgetId, message: 'Budget draft updated. Re-evaluate it before submission.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/budgets/evaluation-preview', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const body = req.body || {};
    const financeCategoryId = positiveInteger(body.financeCategoryId);
    const fundingSource = typeof body.fundingSource === 'string' ? body.fundingSource.trim() : '';
    const startDate = body.startDate;
    const endDate = body.endDate;
    const requestedCents = cents(body.plannedAmount);
    if (!financeCategoryId || !fundingSource || !validDate(startDate) || !validDate(endDate)
      || startDate > endDate || !requestedCents) {
      return res.status(400).json({ error: 'Select a finance category, funding source, valid period, and positive proposed amount.' });
    }
    const [[financeCategory]] = await pool.query(`
      SELECT id FROM budget_finance_categories
      WHERE id = ? AND school_id = ? AND is_active = TRUE AND category_type IN ('expense', 'mixed')`,
    [financeCategoryId, schoolId]);
    if (!financeCategory) return res.status(400).json({ error: 'Choose an active expense finance category.' });
    const [[fundingCategory]] = await pool.query(`
      SELECT id FROM budget_finance_categories
      WHERE name = ? AND school_id = ? AND is_active = TRUE AND category_type IN ('income', 'mixed')`,
    [fundingSource, schoolId]);
    if (!fundingCategory) return res.status(400).json({ error: 'Choose an active income funding source.' });

    const sourceTotals = await incomeForSource(pool, schoolId, fundingCategory, { startDate, endDate });
    const [[allocation]] = await pool.query(`
      SELECT COALESCE(SUM(CASE WHEN status = 'active' THEN approved_amount ELSE planned_amount END), 0) AS total,
        COALESCE(SUM(CASE WHEN status = 'active' AND finance_category_id = ? THEN approved_amount ELSE 0 END), 0) AS approved
      FROM school_budgets
      WHERE school_id = ? AND funding_source = ?
        AND status IN ('active', 'pending_accountant', 'pending_administrator', 'pending_director')
        AND start_date <= ? AND end_date >= ? AND id <> ?`,
    [financeCategoryId, schoolId, fundingSource, endDate, startDate, positiveInteger(body.budgetId) || 0]);
    const [[expenseTotals]] = await pool.query(`
      SELECT COALESCE(SUM(expense.approved_amount), 0) AS commitments,
        COALESCE((SELECT SUM(payment.amount)
          FROM budget_expense_payments payment
          JOIN budget_expenses paid_expense ON paid_expense.id = payment.expense_id
          JOIN school_budgets paid_budget ON paid_budget.id = paid_expense.budget_id
          WHERE paid_budget.school_id = ? AND paid_budget.finance_category_id = ?
            AND paid_budget.status = 'active' AND paid_expense.status = 'approved'
            AND paid_expense.expense_date >= ? AND paid_expense.expense_date <= ?
            AND NOT EXISTS (
              SELECT 1 FROM budget_payment_reversals reversal
              WHERE reversal.school_id = payment.school_id AND reversal.payment_id = payment.id
            )), 0) AS paid
      FROM budget_expenses expense
      JOIN school_budgets budget ON budget.id = expense.budget_id
      WHERE budget.school_id = ? AND budget.finance_category_id = ? AND budget.status = 'active'
        AND expense.status = 'approved' AND expense.expense_date >= ? AND expense.expense_date <= ?`,
    [schoolId, financeCategoryId, startDate, endDate, schoolId, financeCategoryId, startDate, endDate]);
    const [[sourceExpenseTotals]] = await pool.query(`
      SELECT
        COALESCE((SELECT SUM(source_expense.amount)
          FROM budget_source_expense_links source_link
          JOIN feeding_expenses source_expense
            ON source_expense.id = source_link.source_transaction_id
            AND source_expense.school_id = source_link.school_id
          JOIN school_budgets budget
            ON budget.id = source_link.budget_id AND budget.school_id = source_link.school_id
          WHERE source_link.school_id = ? AND source_link.source_module = 'feeding'
            AND budget.finance_category_id = ? AND budget.status = 'active'
            AND source_expense.expense_date >= ? AND source_expense.expense_date <= ?), 0) AS feeding,
        COALESCE((SELECT SUM(source_expense.amount)
          FROM budget_finance_expense_links source_link
          JOIN expenses source_expense
            ON source_expense.id = source_link.source_expense_id
            AND source_expense.school_id = source_link.school_id
          JOIN school_budgets budget
            ON budget.id = source_link.budget_id AND budget.school_id = source_link.school_id
          WHERE source_link.school_id = ? AND budget.finance_category_id = ? AND budget.status = 'active'
            AND source_expense.spent_at::date >= ? AND source_expense.spent_at::date <= ?), 0) AS finance`,
    [schoolId, financeCategoryId, startDate, endDate, schoolId, financeCategoryId, startDate, endDate]);
    const [[setting]] = await pool.query(
      'SELECT contingency_threshold AS threshold FROM school_budget_settings WHERE school_id = ?',
      [schoolId],
    );

    let previousPerformance = null;
    const academicYear = typeof body.academicYear === 'string' ? body.academicYear.trim() : '';
    const academicTerm = typeof body.academicTerm === 'string' ? body.academicTerm.trim() : '';
    if (academicYear) {
      const [[previousPeriod]] = academicTerm
        ? await pool.query(`
          SELECT previous.name, previous.start_date::text AS startDate, previous.end_date::text AS endDate
          FROM academic_years academic_year
          JOIN academic_year_terms selected
            ON selected.academic_year_id = academic_year.id AND selected.name = ?
          JOIN LATERAL (
            SELECT term.name, term.start_date, term.end_date
            FROM academic_year_terms term
            JOIN academic_years previous_year
              ON previous_year.id = term.academic_year_id
              AND previous_year.school_id = academic_year.school_id
            WHERE term.end_date < selected.start_date
            ORDER BY term.end_date DESC, term.id DESC LIMIT 1
          ) previous ON TRUE
          WHERE academic_year.school_id = ? AND academic_year.name = ?`,
        [academicTerm, schoolId, academicYear])
        : await pool.query(`
          SELECT previous.name, previous.start_date::text AS startDate, previous.end_date::text AS endDate
          FROM academic_years academic_year
          JOIN LATERAL (
            SELECT year.name, year.start_date, year.end_date
            FROM academic_years year
            WHERE year.school_id = academic_year.school_id AND year.end_date < academic_year.start_date
            ORDER BY year.end_date DESC, year.id DESC LIMIT 1
          ) previous ON TRUE
          WHERE academic_year.school_id = ? AND academic_year.name = ?`,
        [schoolId, academicYear]);
      if (previousPeriod) {
        const previousIncome = await incomeForSource(pool, schoolId, fundingCategory, {
          startDate: dateOnly(previousPeriod.startDate),
          endDate: dateOnly(previousPeriod.endDate),
        });
        const [[previousExpenses]] = await pool.query(`
          SELECT COALESCE(SUM(payment.amount), 0) AS total
          FROM budget_expense_payments payment
          JOIN budget_expenses expense ON expense.id = payment.expense_id AND expense.school_id = payment.school_id
          JOIN school_budgets budget ON budget.id = expense.budget_id AND budget.school_id = expense.school_id
          WHERE budget.school_id = ? AND budget.finance_category_id = ?
            AND budget.status = 'active' AND expense.status = 'approved'
            AND payment.paid_at::date >= ? AND payment.paid_at::date <= ?
            AND NOT EXISTS (
              SELECT 1 FROM budget_payment_reversals reversal
              WHERE reversal.school_id = payment.school_id AND reversal.payment_id = payment.id
            )`,
        [schoolId, financeCategoryId, previousPeriod.startDate, previousPeriod.endDate]);
        const [[previousFeeding]] = await pool.query(`
          SELECT COALESCE(SUM(source_expense.amount), 0) AS total
          FROM budget_source_expense_links source_link
          JOIN feeding_expenses source_expense
            ON source_expense.id = source_link.source_transaction_id
            AND source_expense.school_id = source_link.school_id
          JOIN school_budgets budget
            ON budget.id = source_link.budget_id AND budget.school_id = source_link.school_id
          WHERE source_link.school_id = ? AND source_link.source_module = 'feeding'
            AND budget.finance_category_id = ?
            AND source_expense.expense_date >= ? AND source_expense.expense_date <= ?`,
        [schoolId, financeCategoryId, previousPeriod.startDate, previousPeriod.endDate]);
        const [[previousFinance]] = await pool.query(`
          SELECT COALESCE(SUM(source_expense.amount), 0) AS total
          FROM budget_finance_expense_links source_link
          JOIN expenses source_expense
            ON source_expense.id = source_link.source_expense_id
            AND source_expense.school_id = source_link.school_id
          JOIN school_budgets budget
            ON budget.id = source_link.budget_id AND budget.school_id = source_link.school_id
          WHERE source_link.school_id = ? AND budget.finance_category_id = ?
            AND source_expense.spent_at::date >= ? AND source_expense.spent_at::date <= ?`,
        [schoolId, financeCategoryId, previousPeriod.startDate, previousPeriod.endDate]);
        previousPerformance = {
          period: previousPeriod.name,
          startDate: dateOnly(previousPeriod.startDate),
          endDate: dateOnly(previousPeriod.endDate),
          actualIncome: amountString(signedCents(previousIncome.received) || 0),
          actualExpenses: amountString((cents(previousExpenses.total) || 0)
            + (cents(previousFeeding.total) || 0) + (cents(previousFinance.total) || 0)),
        };
      }
    }

    const receivedCents = signedCents(sourceTotals.received) || 0;
    const allocationCents = cents(allocation.total) || 0;
    const linkedSourceCents = (cents(sourceExpenseTotals.feeding) || 0) + (cents(sourceExpenseTotals.finance) || 0);
    const commitmentsCents = (cents(expenseTotals.commitments) || 0) + linkedSourceCents;
    const paidExpensesCents = (cents(expenseTotals.paid) || 0) + linkedSourceCents;
    const availableCents = Math.max(0, receivedCents - allocationCents);
    const afterCents = availableCents - requestedCents;
    const threshold = Number(setting?.threshold ?? 85);
    const allocatedPercent = availableCents > 0 ? requestedCents / availableCents * 100 : 0;
    const contingencyTargetCents = Math.round(availableCents * (100 - threshold) / 100);
    const contingencyRemainingCents = Math.max(0, afterCents);
    res.json({
      expectedIncome: amountString(cents(sourceTotals.expected) || 0),
      actualIncome: amountString(receivedCents),
      outstandingIncome: sourceTotals.outstanding,
      existingApprovedBudget: amountString(cents(allocation.approved) || 0),
      existingAllocations: amountString(allocationCents),
      commitments: amountString(commitmentsCents),
      paidExpenses: amountString(paidExpensesCents),
      unpaidExpenses: amountString(Math.max(0, commitmentsCents - paidExpensesCents)),
      proposedAmount: amountString(requestedCents),
      availableFunding: amountString(availableCents),
      availableAfter: amountString(Math.max(0, afterCents)),
      contingencyTarget: amountString(contingencyTargetCents),
      contingencyRemaining: amountString(contingencyRemainingCents),
      contingencyGap: amountString(Math.max(0, contingencyTargetCents - contingencyRemainingCents)),
      shortfall: amountString(Math.max(0, -afterCents)),
      allocationPercent: allocatedPercent.toFixed(2),
      thresholdPercent: threshold,
      warningRequired: allocatedPercent > threshold,
      withinLimit: afterCents >= 0,
      previousPerformance,
    });
  });

  router.post('/budgets/:id/evaluate', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const budgetId = positiveInteger(req.params.id);
    const [[budget]] = await pool.query(`
      SELECT budget.*, category.name AS categoryName, funding_category.id AS fundingCategoryId
      FROM school_budgets budget
      JOIN budget_finance_categories category ON category.id = budget.finance_category_id
      JOIN budget_finance_categories funding_category
        ON funding_category.school_id = budget.school_id AND funding_category.name = budget.funding_source
      WHERE budget.id = ? AND budget.school_id = ?`, [budgetId, schoolId]);
    if (!budget) return res.status(404).json({ error: 'Budget not found.' });
    if (budget.status !== 'draft' && budget.status !== 'evaluation_required') {
      return res.status(409).json({ error: 'Only a draft budget can be evaluated.' });
    }
    const sourceTotals = await incomeForSource(pool, schoolId, { id: budget.fundingCategoryId }, {
      startDate: dateOnly(budget.start_date),
      endDate: dateOnly(budget.end_date),
    });
    const [[existing]] = await pool.query(`
      SELECT COALESCE(SUM(CASE WHEN status = 'active' THEN approved_amount ELSE planned_amount END), 0) AS total
      FROM school_budgets
      WHERE school_id = ? AND funding_source IN (
        SELECT name FROM budget_finance_categories WHERE id = ? AND school_id = ?
      ) AND status IN ('active', 'pending_accountant', 'pending_administrator', 'pending_director')
        AND start_date <= ? AND end_date >= ? AND id <> ?`,
    [schoolId, budget.fundingCategoryId, schoolId, budget.end_date, budget.start_date, budgetId]);
    const [[expenseTotals]] = await pool.query(`
      SELECT COALESCE(SUM(CASE WHEN expense.status = 'approved' THEN expense.approved_amount ELSE 0 END), 0) AS commitments,
        COALESCE((SELECT SUM(payment.amount)
          FROM budget_expense_payments payment
          JOIN budget_expenses paid_expense ON paid_expense.id = payment.expense_id
          WHERE paid_expense.budget_id = ? AND NOT EXISTS (
            SELECT 1 FROM budget_payment_reversals reversal
            WHERE reversal.school_id = payment.school_id AND reversal.payment_id = payment.id
          )), 0) AS paid
      FROM budget_expenses expense WHERE expense.budget_id = ?`,
    [budgetId, budgetId]);
    const [[sourceExpenseTotals]] = await pool.query(`
      SELECT
        COALESCE((SELECT SUM(source_expense.amount)
          FROM budget_source_expense_links source_link
          JOIN feeding_expenses source_expense
            ON source_expense.id = source_link.source_transaction_id
            AND source_expense.school_id = source_link.school_id
          WHERE source_link.school_id = ? AND source_link.budget_id = ?
            AND source_link.source_module = 'feeding'), 0)
        + COALESCE((SELECT SUM(source_expense.amount)
          FROM budget_finance_expense_links source_link
          JOIN expenses source_expense
            ON source_expense.id = source_link.source_expense_id
            AND source_expense.school_id = source_link.school_id
          WHERE source_link.school_id = ? AND source_link.budget_id = ?), 0) AS total`,
    [schoolId, budgetId, schoolId, budgetId]);
    const [[setting]] = await pool.query(
      'SELECT contingency_threshold AS threshold FROM school_budget_settings WHERE school_id = ?',
      [schoolId],
    );
    const receivedCents = signedCents(sourceTotals.received) || 0;
    const allocationCents = cents(existing.total) || 0;
    const requestedCents = cents(budget.planned_amount) || 0;
    const availableCents = Math.max(0, receivedCents - allocationCents);
    const afterCents = availableCents - requestedCents;
    const threshold = Number(setting?.threshold ?? 85);
    const allocatedPercent = availableCents > 0 ? requestedCents / availableCents * 100 : 0;
    const contingencyTargetCents = Math.round(availableCents * (100 - threshold) / 100);
    const contingencyRemainingCents = Math.max(0, afterCents);
    const linkedSourceCents = cents(sourceExpenseTotals.total) || 0;
    const commitmentsCents = (cents(expenseTotals.commitments) || 0) + linkedSourceCents;
    const paidExpensesCents = (cents(expenseTotals.paid) || 0) + linkedSourceCents;
    const unpaidExpensesCents = Math.max(0, commitmentsCents - paidExpensesCents);
    const warningConfirmed = Boolean(req.body?.confirmContingency);
    const withinLimit = afterCents >= 0;
    const [evaluation] = await pool.query(`
      INSERT INTO budget_evaluations
        (school_id, budget_id, budget_version, actual_income, outstanding_income, existing_allocations,
         commitments, paid_expenses, unpaid_expenses, proposed_amount, available_before, available_after,
         funding_shortfall, allocation_percent, threshold_percent, warning_confirmed, within_funding_limit,
         evaluated_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      schoolId, budgetId, budget.version, amountString(receivedCents), sourceTotals.outstanding,
      amountString(allocationCents), amountString(commitmentsCents), amountString(paidExpensesCents),
      amountString(unpaidExpensesCents),
      amountString(requestedCents), amountString(availableCents), amountString(Math.max(0, afterCents)),
      amountString(Math.max(0, -afterCents)), allocatedPercent.toFixed(2), threshold,
      warningConfirmed, withinLimit, positiveInteger(req.user.sub),
    ]);
    await pool.query(
      "UPDATE school_budgets SET status = 'evaluation_required', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND school_id = ?",
      [budgetId, schoolId],
    );
    await addAudit(pool, {
      schoolId, recordType: 'budget', recordId: budgetId, recordReference: budget.budget_reference,
      action: 'evaluated', actor: req.user,
      next: { evaluationId: evaluation.insertId, availableFunding: amountString(availableCents), proposedAmount: amountString(requestedCents), withinLimit, allocatedPercent: allocatedPercent.toFixed(2) },
    });
    res.json({
      evaluationId: evaluation.insertId,
      expectedIncome: amountString(cents(sourceTotals.expected) || 0),
      actualIncome: amountString(receivedCents),
      outstandingIncome: sourceTotals.outstanding,
      existingAllocations: amountString(allocationCents),
      commitments: amountString(commitmentsCents),
      paidExpenses: amountString(paidExpensesCents),
      unpaidExpenses: amountString(unpaidExpensesCents),
      proposedAmount: amountString(requestedCents),
      availableFunding: amountString(availableCents),
      availableAfter: amountString(Math.max(0, afterCents)),
      contingencyTarget: amountString(contingencyTargetCents),
      contingencyRemaining: amountString(contingencyRemainingCents),
      contingencyGap: amountString(Math.max(0, contingencyTargetCents - contingencyRemainingCents)),
      shortfall: amountString(Math.max(0, -afterCents)),
      allocationPercent: allocatedPercent.toFixed(2),
      thresholdPercent: threshold,
      warningRequired: allocatedPercent > threshold,
      warningConfirmed,
      withinLimit,
    });
  });

  router.post('/budgets/:id/submit', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const budgetId = positiveInteger(req.params.id);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[budget]] = await connection.query(`
        SELECT budget.*, category.id AS fundingCategoryId, evaluation.id AS evaluationId,
          evaluation.budget_version AS evaluationVersion,
          evaluation.actual_income AS evaluatedIncome,
          evaluation.existing_allocations AS evaluatedAllocations,
          evaluation.threshold_percent AS evaluatedThreshold,
          evaluation.warning_confirmed AS warningConfirmed
        FROM school_budgets budget
        JOIN budget_finance_categories category
          ON category.school_id = budget.school_id AND category.name = budget.funding_source
        LEFT JOIN LATERAL (
          SELECT * FROM budget_evaluations WHERE budget_id = budget.id AND school_id = budget.school_id
          ORDER BY evaluated_at DESC, id DESC LIMIT 1
        ) evaluation ON TRUE
        WHERE budget.id = ? AND budget.school_id = ? FOR UPDATE OF budget`,
      [budgetId, schoolId]);
      if (!budget) {
        await connection.rollback();
        return res.status(404).json({ error: 'Budget not found.' });
      }
      if (!budget.evaluationId) {
        await connection.rollback();
        return res.status(409).json({ error: 'Evaluate this budget before submitting it for approval.' });
      }
      if (Number(budget.evaluationVersion) !== Number(budget.version)) {
        await connection.rollback();
        return res.status(409).json({ error: 'This budget version has changed since evaluation. Re-evaluate it before submission.' });
      }
      if (!['draft', 'evaluation_required'].includes(budget.status)) {
        await connection.rollback();
        return res.status(409).json({ error: 'This budget is not in a submittable state.' });
      }
      await connection.query('SELECT pg_advisory_xact_lock(?, ?)', [schoolId, budget.fundingCategoryId]);
      const sourceTotals = await incomeForSource(connection, schoolId, { id: budget.fundingCategoryId }, {
        startDate: dateOnly(budget.start_date),
        endDate: dateOnly(budget.end_date),
      });
      const [[reserved]] = await connection.query(`
        SELECT COALESCE(SUM(CASE WHEN status = 'active' THEN approved_amount ELSE planned_amount END), 0) AS total
        FROM school_budgets
        WHERE school_id = ? AND funding_source = ? AND status IN
          ('active', 'pending_accountant', 'pending_administrator', 'pending_director')
          AND start_date <= ? AND end_date >= ? AND id <> ?`,
      [schoolId, budget.funding_source, budget.end_date, budget.start_date, budgetId]);
      const [[setting]] = await connection.query(
        'SELECT contingency_threshold AS threshold FROM school_budget_settings WHERE school_id = ?',
        [schoolId],
      );
      const threshold = Number(setting?.threshold ?? 85);
      const availableCents = Math.max(0, (signedCents(sourceTotals.received) || 0) - (cents(reserved.total) || 0));
      const plannedCents = cents(budget.planned_amount) || 0;
      if ((signedCents(budget.evaluatedIncome) || 0) !== (signedCents(sourceTotals.received) || 0)
        || (cents(budget.evaluatedAllocations) || 0) !== (cents(reserved.total) || 0)
        || Number(budget.evaluatedThreshold) !== threshold) {
        await connection.rollback();
        return res.status(409).json({ error: 'Funding or warning settings changed since evaluation. Re-evaluate this budget before submitting it.' });
      }
      if (plannedCents > availableCents) {
        await connection.rollback();
        return res.status(409).json({
          error: `Collected funding changed since evaluation. The remaining funding is ${amountString(availableCents)} RWF; this budget needs ${amountString(plannedCents)} RWF.`,
        });
      }
      const allocationPercent = availableCents > 0 ? plannedCents / availableCents * 100 : 0;
      if (allocationPercent > threshold && !budget.warningConfirmed) {
        await connection.rollback();
        return res.status(409).json({
          error: `This budget uses more than ${threshold}% of eligible funding. Re-evaluate and confirm the contingency warning before submission.`,
        });
      }
      await connection.query(`
        UPDATE school_budgets SET status = 'pending_accountant', updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND school_id = ?`, [budgetId, schoolId]);
      await addAudit(connection, {
        schoolId, recordType: 'budget', recordId: budgetId, recordReference: budget.budget_reference,
        action: 'submitted', actor: req.user, previous: { status: budget.status },
        next: { status: 'pending_accountant', evaluationId: budget.evaluationId },
      });
      await notifyRoles(connection, {
        schoolId, roles: ['accountant'], recordType: 'budget', recordId: budgetId,
        recordReference: budget.budget_reference, eventType: 'budget_approval_required',
        message: `Budget ${budget.budget_reference} requires accountant approval.`,
      });
      await connection.commit();
      res.json({ message: 'Budget submitted for accountant approval.', status: 'pending_accountant' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/budgets/:id/approval', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const budgetId = positiveInteger(req.params.id);
    const [[budget]] = await pool.query(
      'SELECT id, budget_reference AS reference, status, version, created_by AS createdBy FROM school_budgets WHERE id = ? AND school_id = ?',
      [budgetId, schoolId],
    );
    if (!budget) return res.status(404).json({ error: 'Budget not found.' });
    const expectedRole = APPROVAL_ROLE_BY_STATUS[budget.status];
    if (!expectedRole) return res.status(409).json({ error: 'This budget is not awaiting an approval.' });
    if (!canApproveRole(req.user.role, expectedRole)) return res.status(403).json({ error: `Only ${expectedRole === 'school_admin' ? 'an admin' : expectedRole} can make the next decision.` });
    if (Number(budget.createdBy) === Number(req.user.sub)) return res.status(403).json({ error: 'The budget creator cannot approve their own budget.' });
    const decision = req.body?.decision;
    const comments = String(req.body?.comments || '').trim();
    if (!['approved', 'rejected'].includes(decision) || (decision === 'rejected' && !comments)) {
      return res.status(400).json({ error: 'Choose approve or reject. A rejection requires a reason.' });
    }
    const [[evaluation]] = await pool.query(
      'SELECT id FROM budget_evaluations WHERE budget_id = ? AND school_id = ? AND budget_version = ? ORDER BY evaluated_at DESC, id DESC LIMIT 1',
      [budgetId, schoolId, budget.version],
    );
    const [priorApprovals] = await pool.query(`
      SELECT approver_role AS role, decision, decided_by AS decidedBy
      FROM budget_approvals
      WHERE school_id = ? AND budget_id = ? AND budget_version = ?`,
    [schoolId, budgetId, budget.version]);
    if (priorApprovals.some((approval) => Number(approval.decidedBy) === Number(req.user.sub))) {
      return res.status(403).json({ error: 'A different authorized person must complete each approval step.' });
    }
    const approvedRoles = new Set(priorApprovals
      .filter((approval) => approval.decision === 'approved')
      .map((approval) => approval.role));
    const requiredPriorRoles = expectedRole === 'school_admin'
      ? ['accountant']
      : expectedRole === 'school_director'
        ? ['accountant', 'school_admin']
        : [];
    if (requiredPriorRoles.some((role) => !approvedRoles.has(role))) {
      return res.status(409).json({ error: 'Previous approval stages must be completed for this budget version first.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query(`
        INSERT INTO budget_approvals
          (school_id, budget_id, budget_version, evaluation_id, approver_role, decision, comments, decided_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [schoolId, budgetId, budget.version, evaluation?.id || null, expectedRole, decision, comments, positiveInteger(req.user.sub)]);
      const nextStatus = decision === 'rejected'
        ? 'rejected'
        : expectedRole === 'accountant'
          ? 'pending_administrator'
          : expectedRole === 'school_admin'
            ? 'pending_director'
            : 'active';
      await connection.query(`
        UPDATE school_budgets
        SET status = ?, approved_amount = CASE WHEN ? = 'active' THEN planned_amount ELSE approved_amount END,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND school_id = ? AND version = ?`,
      [nextStatus, nextStatus, budgetId, schoolId, budget.version]);
      await addAudit(connection, {
        schoolId, recordType: 'budget', recordId: budgetId, recordReference: budget.reference,
        action: decision, actor: req.user,
        previous: { status: budget.status }, next: { status: nextStatus, role: expectedRole, version: budget.version },
        reason: comments,
      });
      if (decision === 'rejected') {
        await notifyUser(connection, {
          schoolId, userId: budget.createdBy, recordType: 'budget', recordId: budgetId,
          recordReference: budget.reference, eventType: 'budget_rejected',
          message: `Budget ${budget.reference} was rejected by ${expectedRole}: ${comments}`,
        });
      } else if (nextStatus === 'active') {
        await notifyUser(connection, {
          schoolId, userId: budget.createdBy, recordType: 'budget', recordId: budgetId,
          recordReference: budget.reference, eventType: 'budget_activated',
          message: `Budget ${budget.reference} has completed accountant, administrator, and director approvals and is active.`,
        });
      } else {
        await notifyRoles(connection, {
          schoolId,
          roles: nextStatus === 'pending_administrator'
            ? ADMIN_APPROVER_ROLES
            : [APPROVAL_ROLE_BY_STATUS[nextStatus]],
          recordType: 'budget',
          recordId: budgetId, recordReference: budget.reference,
          eventType: 'budget_approval_required',
          message: `Budget ${budget.reference} requires ${nextStatus === 'pending_administrator' ? 'admin' : APPROVAL_ROLE_BY_STATUS[nextStatus]} approval.`,
        });
      }
      await connection.commit();
      res.json({
        message: decision === 'approved' && nextStatus === 'active'
          ? 'Budget approved by the accountant, administrator, and director and is now active.'
          : `Budget ${decision}.`,
        status: nextStatus,
      });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23505') return res.status(409).json({ error: 'You already recorded a decision for this budget version.' });
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/budgets/:id/revisions', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const budgetId = positiveInteger(req.params.id);
    const body = req.body || {};
    const reason = String(body.reason || '').trim();
    const title = String(body.title || '').trim();
    const plannedCents = cents(body.plannedAmount);
    const startDate = String(body.startDate || '');
    const endDate = String(body.endDate || '');
    const description = String(body.description || '').trim();
    if (!reason || reason.length > 3000 || !title || title.length > 160 || !plannedCents || plannedCents <= 0
      || !validDate(startDate) || !validDate(endDate) || endDate < startDate || description.length > 10000) {
      return res.status(400).json({ error: 'Enter a revision reason, title, positive planned amount and valid budget dates.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[budget]] = await connection.query(`
        SELECT budget.*, category.id AS fundingCategoryId
        FROM school_budgets budget
        JOIN budget_finance_categories category
          ON category.school_id = budget.school_id AND category.name = budget.funding_source
        WHERE budget.id = ? AND budget.school_id = ? FOR UPDATE OF budget`,
      [budgetId, schoolId]);
      if (!budget) {
        await connection.rollback();
        return res.status(404).json({ error: 'Budget not found.' });
      }
      if (budget.status !== 'active') {
        await connection.rollback();
        return res.status(409).json({ error: 'Only active budgets can be revised. The approved version has not been changed.' });
      }
      const [[pending]] = await connection.query(`
        SELECT id FROM budget_revisions WHERE budget_id = ? AND school_id = ?
          AND status IN ('pending_accountant', 'pending_administrator', 'pending_director')
        LIMIT 1`,
      [budgetId, schoolId]);
      if (pending) {
        await connection.rollback();
        return res.status(409).json({ error: 'A revision is already awaiting approval for this budget.' });
      }
      await connection.query('SELECT pg_advisory_xact_lock(?, ?)', [schoolId, budget.fundingCategoryId]);
      const sourceTotals = await incomeForSource(connection, schoolId, { id: budget.fundingCategoryId }, {
        startDate: dateOnly(startDate),
        endDate: dateOnly(endDate),
      });
      const [[otherAllocations]] = await connection.query(`
        SELECT COALESCE(SUM(CASE WHEN status = 'active' THEN approved_amount ELSE planned_amount END), 0) AS total
        FROM school_budgets WHERE school_id = ? AND funding_source = ?
          AND status IN ('active', 'pending_accountant', 'pending_administrator', 'pending_director')
          AND id <> ? AND start_date <= ? AND end_date >= ?`,
      [schoolId, budget.funding_source, budgetId, endDate, startDate]);
      const [[settings]] = await connection.query(
        'SELECT contingency_threshold AS threshold FROM school_budget_settings WHERE school_id = ?',
        [schoolId],
      );
      const actualIncomeCents = signedCents(sourceTotals.received) || 0;
      const allocatedCents = cents(otherAllocations.total) || 0;
      const availableCents = Math.max(0, actualIncomeCents - allocatedCents);
      const threshold = Number(settings?.threshold ?? 85);
      const allocationPercent = availableCents > 0 ? plannedCents / availableCents * 100 : plannedCents > 0 ? 100 : 0;
      const warningConfirmed = Boolean(body.confirmContingency);
      if (plannedCents > availableCents) {
        await connection.rollback();
        return res.status(409).json({
          error: `Revision exceeds eligible funding. Available: ${amountString(availableCents)} RWF; proposed: ${amountString(plannedCents)} RWF; shortfall: ${amountString(plannedCents - availableCents)} RWF.`,
        });
      }
      if (allocationPercent > threshold && !warningConfirmed) {
        await connection.rollback();
        return res.status(409).json({
          error: `The proposed revision allocates ${allocationPercent.toFixed(2)}% of available funding, above the ${threshold}% warning threshold. Confirm contingency review.`,
        });
      }
      const [[revisionNo]] = await connection.query(`
        SELECT COALESCE(MAX(revision_number), 0) + 1 AS next
        FROM budget_revisions WHERE school_id = ? AND budget_id = ?`,
      [schoolId, budgetId]);
      const [created] = await connection.query(`
        INSERT INTO budget_revisions
          (school_id, budget_id, revision_number, base_version, proposed_title, proposed_planned_amount,
           proposed_start_date, proposed_end_date, proposed_description, actual_income, existing_allocations,
           available_funding, allocation_percent, threshold_percent, warning_confirmed, reason, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        schoolId, budgetId, revisionNo.next, budget.version, title, amountString(plannedCents),
        startDate, endDate, description, amountString(actualIncomeCents), amountString(allocatedCents),
        amountString(availableCents), allocationPercent.toFixed(2), threshold, warningConfirmed,
        reason, positiveInteger(req.user.sub),
      ]);
      const message = `Budget ${budget.budget_reference} revision ${revisionNo.next} requires approval. Proposed amount: ${amountString(plannedCents)} RWF.`;
      await notifyRoles(connection, {
        schoolId, roles: ['accountant'], recordType: 'revision', recordId: created.insertId,
        recordReference: budget.budget_reference, eventType: 'revision_submitted', message,
      });
      await addAudit(connection, {
        schoolId, recordType: 'budget_revision', recordId: created.insertId,
        recordReference: budget.budget_reference, action: 'revision_submitted', actor: req.user,
        previous: {
          version: budget.version, title: budget.title, plannedAmount: budget.planned_amount,
          startDate: budget.start_date, endDate: budget.end_date,
        },
        next: {
          revisionNumber: revisionNo.next, title, plannedAmount: amountString(plannedCents),
          startDate, endDate, status: 'pending_accountant',
        },
        reason,
      });
      await connection.commit();
      res.status(201).json({ id: created.insertId, revisionNumber: revisionNo.next, status: 'pending_accountant', message: 'Budget revision submitted for approval.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/revisions/:id/approval', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const revisionId = positiveInteger(req.params.id);
    const decision = req.body?.decision;
    const comments = String(req.body?.comments || '').trim();
    if (!['approved', 'rejected'].includes(decision) || (decision === 'rejected' && !comments)) {
      return res.status(400).json({ error: 'Choose approve or reject. A rejection requires a reason.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[revision]] = await connection.query(`
        SELECT revision.*, budget.budget_reference AS budgetReference, budget.version AS currentVersion,
          budget.status AS budgetStatus, budget.title AS oldTitle, budget.planned_amount AS oldAmount,
          budget.start_date AS oldStartDate, budget.end_date AS oldEndDate,
          budget.description AS oldDescription, budget.funding_source AS fundingSource,
          category.id AS fundingCategoryId
        FROM budget_revisions revision
        JOIN school_budgets budget ON budget.id = revision.budget_id AND budget.school_id = revision.school_id
        JOIN budget_finance_categories category
          ON category.school_id = budget.school_id AND category.name = budget.funding_source
        WHERE revision.id = ? AND revision.school_id = ? FOR UPDATE OF revision, budget`,
      [revisionId, schoolId]);
      if (!revision) {
        await connection.rollback();
        return res.status(404).json({ error: 'Budget revision not found.' });
      }
      const expectedRole = APPROVAL_ROLE_BY_STATUS[revision.status];
      if (!expectedRole) {
        await connection.rollback();
        return res.status(409).json({ error: 'This revision is not awaiting approval.' });
      }
      if (!canApproveRole(req.user.role, expectedRole)) {
        await connection.rollback();
        return res.status(403).json({ error: `Only ${expectedRole} can make the next revision decision.` });
      }
      if (Number(revision.created_by) === Number(req.user.sub)) {
        await connection.rollback();
        return res.status(403).json({ error: 'The revision requester cannot approve their own revision.' });
      }
      if (revision.budgetStatus !== 'active' || Number(revision.currentVersion) !== Number(revision.base_version)) {
        await connection.rollback();
        return res.status(409).json({ error: 'The original budget changed. This revision cannot be approved.' });
      }
      const [priorApprovals] = await connection.query(`
        SELECT approver_role AS role, decision, decided_by AS decidedBy
        FROM budget_revision_approvals
        WHERE school_id = ? AND revision_id = ?`,
      [schoolId, revisionId]);
      if (priorApprovals.some((approval) => Number(approval.decidedBy) === Number(req.user.sub))) {
        await connection.rollback();
        return res.status(403).json({ error: 'A different authorized person must approve each revision stage.' });
      }
      const approvedRoles = new Set(priorApprovals
        .filter((approval) => approval.decision === 'approved')
        .map((approval) => approval.role));
      const requiredPriorRoles = expectedRole === 'school_admin'
        ? ['accountant']
        : expectedRole === 'school_director'
          ? ['accountant', 'school_admin']
          : [];
      if (requiredPriorRoles.some((role) => !approvedRoles.has(role))) {
        await connection.rollback();
        return res.status(409).json({ error: 'Previous approval stages must be completed for this revision first.' });
      }
      await connection.query(`
        INSERT INTO budget_revision_approvals
          (school_id, revision_id, approver_role, decision, comments, decided_by)
        VALUES (?, ?, ?, ?, ?, ?)`,
      [schoolId, revisionId, expectedRole, decision, comments, positiveInteger(req.user.sub)]);
      if (decision === 'rejected') {
        await connection.query(`
          UPDATE budget_revisions SET status = 'rejected', decided_at = CURRENT_TIMESTAMP
          WHERE id = ? AND school_id = ?`, [revisionId, schoolId]);
        await notifyUser(connection, {
          schoolId, userId: revision.created_by, recordType: 'revision', recordId: revisionId,
          recordReference: revision.budgetReference, eventType: 'revision_rejected',
          message: `Budget revision ${revision.revision_number} for ${revision.budgetReference} was rejected: ${comments}`,
        });
        await addAudit(connection, {
          schoolId, recordType: 'budget_revision', recordId: revisionId,
          recordReference: revision.budgetReference, action: 'revision_rejected', actor: req.user,
          previous: { status: revision.status }, next: { status: 'rejected', role: expectedRole },
          reason: comments,
        });
        await connection.commit();
        return res.json({ message: 'Budget revision rejected. The previous active budget remains unchanged.', status: 'rejected' });
      }
      const nextStatus = expectedRole === 'accountant'
        ? 'pending_administrator'
        : expectedRole === 'school_admin'
          ? 'pending_director'
          : 'approved';
      if (nextStatus === 'approved') {
        await connection.query('SELECT pg_advisory_xact_lock(?, ?)', [schoolId, revision.fundingCategoryId]);
        const sourceTotals = await incomeForSource(connection, schoolId, { id: revision.fundingCategoryId }, {
          startDate: dateOnly(revision.proposed_start_date),
          endDate: dateOnly(revision.proposed_end_date),
        });
        const [[otherAllocations]] = await connection.query(`
          SELECT COALESCE(SUM(CASE WHEN status = 'active' THEN approved_amount ELSE planned_amount END), 0) AS total
          FROM school_budgets WHERE school_id = ? AND funding_source = ?
            AND status IN ('active', 'pending_accountant', 'pending_administrator', 'pending_director')
            AND id <> ? AND start_date <= ? AND end_date >= ?`,
        [schoolId, revision.fundingSource, revision.budget_id, revision.proposed_end_date, revision.proposed_start_date]);
        const [[settings]] = await connection.query(
          'SELECT contingency_threshold AS threshold FROM school_budget_settings WHERE school_id = ?',
          [schoolId],
        );
        const actualIncomeCents = signedCents(sourceTotals.received) || 0;
        const allocatedCents = cents(otherAllocations.total) || 0;
        const threshold = Number(settings?.threshold ?? 85);
        const availableCents = Math.max(0, actualIncomeCents - allocatedCents);
        const proposedCents = cents(revision.proposed_planned_amount) || 0;
        const allocationPercent = availableCents > 0 ? proposedCents / availableCents * 100 : proposedCents > 0 ? 100 : 0;
        if (proposedCents > availableCents || actualIncomeCents !== (cents(revision.actual_income) || 0)
          || allocatedCents !== (cents(revision.existing_allocations) || 0)
          || threshold !== Number(revision.threshold_percent)
          || (allocationPercent > threshold && !revision.warning_confirmed)) {
          await connection.rollback();
          return res.status(409).json({ error: 'Funding or warning settings changed after revision evaluation. Reject or re-submit the revision with a fresh evaluation.' });
        }
        await connection.query(`
          UPDATE school_budgets SET title = ?, planned_amount = ?, approved_amount = ?,
            start_date = ?, end_date = ?, description = ?, version = version + 1,
            status = 'active', updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND school_id = ? AND version = ?`,
        [
          revision.proposed_title, revision.proposed_planned_amount, revision.proposed_planned_amount,
          revision.proposed_start_date, revision.proposed_end_date, revision.proposed_description,
          revision.budget_id, schoolId, revision.base_version,
        ]);
        await notifyBudgetUtilization(connection, { schoolId, budgetId: revision.budget_id });
      }
      await connection.query(`
        UPDATE budget_revisions SET status = ?, decided_at = CASE WHEN ? = 'approved' THEN CURRENT_TIMESTAMP ELSE decided_at END
        WHERE id = ? AND school_id = ?`,
      [nextStatus, nextStatus, revisionId, schoolId]);
      await notifyRoles(connection, {
        schoolId, roles: nextStatus === 'approved' ? ['school_admin'] : [APPROVAL_ROLE_BY_STATUS[nextStatus]],
        recordType: 'revision', recordId: revisionId, recordReference: revision.budgetReference,
        eventType: nextStatus === 'approved' ? 'revision_approved' : 'revision_approval_required',
        message: nextStatus === 'approved'
          ? `Budget revision for ${revision.budgetReference} is approved and active.`
          : `Budget revision for ${revision.budgetReference} requires ${APPROVAL_ROLE_BY_STATUS[nextStatus]} approval.`,
      });
      await addAudit(connection, {
        schoolId, recordType: 'budget_revision', recordId: revisionId,
        recordReference: revision.budgetReference, action: nextStatus === 'approved' ? 'revision_activated' : 'revision_approved',
        actor: req.user, previous: { status: revision.status },
        next: { status: nextStatus, role: expectedRole },
      });
      await connection.commit();
      res.json({
        message: nextStatus === 'approved' ? 'Revision approved; the new budget version is active.' : `Revision approved by ${expectedRole}.`,
        status: nextStatus,
      });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23505') return res.status(409).json({ error: 'This approval stage was already recorded.' });
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/expenses', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const body = req.body || {};
    const budgetId = positiveInteger(body.budgetId);
    const title = String(body.title || '').trim();
    const requestedCents = cents(body.requestedAmount);
    const description = String(body.description || '').trim();
    const supplierOrBeneficiary = String(body.supplierOrBeneficiary || '').trim();
    const quantity = body.quantity == null || body.quantity === '' ? null : Number(body.quantity);
    const unitCostCents = body.unitCost == null || body.unitCost === '' ? null : cents(body.unitCost);
    const quantityIsValid = quantity == null || (
      Number.isFinite(quantity) && quantity > 0 && quantity <= 999999999 && Number.isInteger(quantity * 1000)
    );
    const unitCostIsValid = body.unitCost == null || body.unitCost === '' || Boolean(unitCostCents);
    const totalMatches = quantity == null || unitCostCents == null
      || Math.round(quantity * unitCostCents) === requestedCents;
    if (!budgetId || !title || title.length > 160 || !requestedCents || !validDate(body.expenseDate)
      || description.length > 10000 || supplierOrBeneficiary.length > 160
      || !quantityIsValid || !unitCostIsValid || !totalMatches) {
      return res.status(400).json({ error: 'Choose a budget, enter an expense title, positive amount and valid expense date.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query('SELECT pg_advisory_xact_lock(?, ?)', [schoolId, budgetId]);
      const [[budget]] = await connection.query(`
        SELECT id, budget_reference AS reference, status, approved_amount AS approvedAmount,
          start_date::text AS startDate, end_date::text AS endDate
        FROM school_budgets WHERE id = ? AND school_id = ? FOR UPDATE`,
      [budgetId, schoolId]);
      if (!budget || budget.status !== 'active') {
        await connection.rollback();
        return res.status(409).json({ error: 'Expenses can only be requested against an active approved budget.' });
      }
      if (body.expenseDate < dateOnly(budget.startDate) || body.expenseDate > dateOnly(budget.endDate)) {
        await connection.rollback();
        return res.status(409).json({ error: 'The expense date must fall within the selected budget period.' });
      }
      const [[totals]] = await connection.query(`
        SELECT COALESCE(SUM(CASE WHEN status = 'approved' THEN approved_amount
          WHEN status = 'pending' THEN requested_amount ELSE 0 END), 0)
          + COALESCE((
            SELECT SUM(source_expense.amount)
            FROM budget_source_expense_links source_link
            JOIN feeding_expenses source_expense
              ON source_expense.id = source_link.source_transaction_id
              AND source_expense.school_id = source_link.school_id
            WHERE source_link.school_id = ? AND source_link.budget_id = ?
              AND source_link.source_module = 'feeding'
          ), 0) + COALESCE((
            SELECT SUM(legacy_expense.amount)
            FROM budget_finance_expense_links finance_link
            JOIN expenses legacy_expense
              ON legacy_expense.id = finance_link.source_expense_id
              AND legacy_expense.school_id = finance_link.school_id
            WHERE finance_link.school_id = ? AND finance_link.budget_id = ?
          ), 0) AS reserved
        FROM budget_expenses WHERE budget_id = ? AND school_id = ?`,
      [schoolId, budgetId, schoolId, budgetId, budgetId, schoolId]);
      const available = (cents(budget.approvedAmount) || 0) - (cents(totals.reserved) || 0);
      if (requestedCents > available) {
        await connection.rollback();
        const shortfall = amountString(requestedCents - Math.max(0, available));
        return res.status(409).json({ error: `Expense exceeds the remaining budget of ${amountString(Math.max(0, available))} RWF by ${shortfall} RWF. A budget revision must be fully approved first.` });
      }
      const expenseReference = reference('EXP');
      const [inserted] = await connection.query(`
        INSERT INTO budget_expenses
          (school_id, expense_reference, budget_id, title, description, supplier_or_beneficiary,
           quantity, unit_cost, requested_amount, expense_date, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        schoolId, expenseReference, budgetId, title, description, supplierOrBeneficiary,
        quantity, unitCostCents == null ? null : amountString(unitCostCents),
        amountString(requestedCents), body.expenseDate, positiveInteger(req.user.sub),
      ]);
      await addAudit(connection, {
        schoolId, recordType: 'expense', recordId: inserted.insertId, recordReference: expenseReference,
        action: 'submitted', actor: req.user,
        next: { budgetReference: budget.reference, requestedAmount: amountString(requestedCents), status: 'pending' },
      });
      await notifyRoles(connection, {
        schoolId, roles: ['school_admin'], recordType: 'expense', recordId: inserted.insertId,
        recordReference: expenseReference, eventType: 'expense_approval_required',
        message: `Expense ${expenseReference} requires school administrator approval.`,
      });
      await connection.commit();
      res.status(201).json({ id: inserted.insertId, reference: expenseReference, message: 'Expense submitted for school administrator approval.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/expenses/:id/approval', authorize(...MANAGER_ROLES), async (req, res) => {
    if (!ADMIN_APPROVER_ROLES.includes(req.user.role)) return res.status(403).json({ error: 'Only an authorized school administrator may approve budget expenses.' });
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const expenseId = positiveInteger(req.params.id);
    const decision = req.body?.decision;
    const comments = String(req.body?.comments || '').trim();
    if (!['approved', 'rejected'].includes(decision) || (decision === 'rejected' && !comments)) {
      return res.status(400).json({ error: 'Choose approve or reject. A rejection requires a reason.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[target]] = await connection.query(
        'SELECT budget_id AS budgetId FROM budget_expenses WHERE id = ? AND school_id = ?',
        [expenseId, schoolId],
      );
      if (!target) {
        await connection.rollback();
        return res.status(404).json({ error: 'Expense not found.' });
      }
      await connection.query('SELECT pg_advisory_xact_lock(?, ?)', [schoolId, target.budgetId]);
      const [[expense]] = await connection.query(`
        SELECT expense.*, budget.approved_amount AS budgetApproved, budget.budget_reference AS budgetReference,
          budget.status AS budgetStatus
        FROM budget_expenses expense JOIN school_budgets budget ON budget.id = expense.budget_id
        WHERE expense.id = ? AND expense.school_id = ? AND budget.school_id = ?
        FOR UPDATE OF expense, budget`,
      [expenseId, schoolId, schoolId]);
      if (!expense) {
        await connection.rollback();
        return res.status(404).json({ error: 'Expense not found.' });
      }
      if (expense.status !== 'pending') {
        await connection.rollback();
        return res.status(409).json({ error: 'This expense is no longer pending approval.' });
      }
      if (expense.budgetStatus !== 'active') {
        await connection.rollback();
        return res.status(409).json({ error: 'The linked budget is no longer active.' });
      }
      if (Number(expense.created_by) === Number(req.user.sub)) {
        await connection.rollback();
        return res.status(403).json({ error: 'The requester cannot approve their own expense.' });
      }
      if (decision === 'approved') {
        const [[totals]] = await connection.query(`
          SELECT COALESCE(SUM(CASE WHEN status = 'approved' THEN approved_amount
            WHEN status = 'pending' THEN requested_amount ELSE 0 END), 0)
            + COALESCE((
              SELECT SUM(source_expense.amount)
              FROM budget_source_expense_links source_link
              JOIN feeding_expenses source_expense
                ON source_expense.id = source_link.source_transaction_id
                AND source_expense.school_id = source_link.school_id
              WHERE source_link.school_id = ? AND source_link.budget_id = ?
                AND source_link.source_module = 'feeding'
            ), 0) + COALESCE((
              SELECT SUM(legacy_expense.amount)
              FROM budget_finance_expense_links finance_link
              JOIN expenses legacy_expense
                ON legacy_expense.id = finance_link.source_expense_id
                AND legacy_expense.school_id = finance_link.school_id
              WHERE finance_link.school_id = ? AND finance_link.budget_id = ?
            ), 0) AS reserved
          FROM budget_expenses WHERE budget_id = ? AND school_id = ? AND id <> ?`,
        [schoolId, expense.budget_id, schoolId, expense.budget_id, expense.budget_id, schoolId, expenseId]);
        if ((cents(totals.reserved) || 0) + (cents(expense.requested_amount) || 0) > (cents(expense.budgetApproved) || 0)) {
          await connection.rollback();
          return res.status(409).json({ error: 'Approval would exceed the remaining approved budget.' });
        }
      }
      const status = decision === 'approved' ? 'approved' : 'rejected';
      await connection.query(`
        UPDATE budget_expenses SET status = ?, approved_amount = CASE WHEN ? = 'approved' THEN requested_amount ELSE 0 END,
          approved_by = ?, approved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND school_id = ?`,
      [status, status, positiveInteger(req.user.sub), expenseId, schoolId]);
      await connection.query(`
        INSERT INTO budget_expense_approvals
          (school_id, expense_id, decision, comments, decided_by)
        VALUES (?, ?, ?, ?, ?)`,
      [schoolId, expenseId, decision, comments, positiveInteger(req.user.sub)]);
      await addAudit(connection, {
        schoolId, recordType: 'expense', recordId: expenseId, recordReference: expense.expense_reference,
        action: `expense_${decision}`, actor: req.user,
        previous: { status: expense.status }, next: { status, budgetReference: expense.budgetReference },
        reason: comments,
      });
      if (decision === 'approved') {
        await notifyBudgetUtilization(connection, { schoolId, budgetId: expense.budget_id });
      }
      await notifyUser(connection, {
        schoolId, userId: expense.created_by, recordType: 'expense', recordId: expenseId,
        recordReference: expense.expense_reference,
        eventType: decision === 'approved' ? 'expense_approved' : 'expense_rejected',
        message: `Expense ${expense.expense_reference} was ${decision} by the school administrator${comments ? `: ${comments}` : '.'}`,
      });
      await connection.commit();
      res.json({ message: `Expense ${decision}.`, status });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/expenses/:id/payments', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const expenseId = positiveInteger(req.params.id);
    const paymentCents = cents(req.body?.amount);
    const paymentReference = String(req.body?.paymentReference || '').trim();
    const paymentMethod = String(req.body?.paymentMethod || '').trim();
    if (!paymentCents || !paymentReference || paymentReference.length > 120 || !paymentMethod || paymentMethod.length > 40) {
      return res.status(400).json({ error: 'Enter a positive payment, reference and payment method.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[expense]] = await connection.query(`
        SELECT id, expense_reference AS reference, status, approved_amount AS approvedAmount
          , created_by AS createdBy
          FROM budget_expenses WHERE id = ? AND school_id = ? FOR UPDATE`,
      [expenseId, schoolId]);
      if (!expense || expense.status !== 'approved') {
        await connection.rollback();
        return res.status(409).json({ error: 'Payments can only be recorded for approved expenses.' });
      }
      const [[paid]] = await connection.query(
        `SELECT COALESCE(SUM(payment.amount), 0) AS total
         FROM budget_expense_payments payment WHERE payment.expense_id = ? AND payment.school_id = ?
           AND NOT EXISTS (
             SELECT 1 FROM budget_payment_reversals reversal
             WHERE reversal.school_id = payment.school_id AND reversal.payment_id = payment.id
           )`,
        [expenseId, schoolId],
      );
      const remaining = (cents(expense.approvedAmount) || 0) - (cents(paid.total) || 0);
      if (paymentCents > remaining) {
        await connection.rollback();
        return res.status(409).json({ error: `Payment exceeds the remaining payable amount of ${amountString(Math.max(0, remaining))} RWF.` });
      }
      const [inserted] = await connection.query(`
        INSERT INTO budget_expense_payments
          (school_id, expense_id, amount, payment_reference, payment_method, paid_by)
        VALUES (?, ?, ?, ?, ?, ?)`,
      [schoolId, expenseId, amountString(paymentCents), paymentReference, paymentMethod, positiveInteger(req.user.sub)]);
      await addAudit(connection, {
        schoolId, recordType: 'expense_payment', recordId: inserted.insertId, recordReference: expense.reference,
        action: 'payment_recorded', actor: req.user,
        next: { amount: amountString(paymentCents), paymentReference, paymentMethod },
      });
      await notifyUser(connection, {
        schoolId, userId: expense.createdBy, recordType: 'expense_payment', recordId: inserted.insertId,
        recordReference: expense.reference, eventType: 'expense_payment_recorded',
        message: `Payment ${paymentReference} of ${amountString(paymentCents)} RWF was recorded against ${expense.reference}.`,
      });
      await connection.commit();
      res.status(201).json({ id: inserted.insertId, message: 'Expense payment recorded.' });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23505') return res.status(409).json({ error: 'That payment reference has already been used.' });
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/payments/:id/reversal', authorize('admin', 'school_admin', 'accountant'), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const paymentId = positiveInteger(req.params.id);
    const reason = String(req.body?.reason || '').trim();
    if (!reason || reason.length > 3000) return res.status(400).json({ error: 'A reason is required to reverse a payment.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[payment]] = await connection.query(`
        SELECT payment.id, payment.amount, payment.payment_reference AS reference,
          expense.id AS expenseId, expense.expense_reference AS expenseReference,
          expense.created_by AS expenseCreator
        FROM budget_expense_payments payment
        JOIN budget_expenses expense ON expense.id = payment.expense_id AND expense.school_id = payment.school_id
        WHERE payment.id = ? AND payment.school_id = ? FOR UPDATE OF payment, expense`,
      [paymentId, schoolId]);
      if (!payment) {
        await connection.rollback();
        return res.status(404).json({ error: 'Payment not found.' });
      }
      const [[existingReversal]] = await connection.query(`
        SELECT id FROM budget_payment_reversals WHERE school_id = ? AND payment_id = ?`,
      [schoolId, paymentId]);
      if (existingReversal) {
        await connection.rollback();
        return res.status(409).json({ error: 'This payment has already been reversed.' });
      }
      const [inserted] = await connection.query(`
        INSERT INTO budget_payment_reversals (school_id, payment_id, reason, reversed_by)
        VALUES (?, ?, ?, ?)`,
      [schoolId, paymentId, reason, positiveInteger(req.user.sub)]);
      await addAudit(connection, {
        schoolId, recordType: 'expense_payment', recordId: paymentId,
        recordReference: payment.reference, action: 'payment_reversed', actor: req.user,
        previous: { amount: payment.amount, status: 'recorded' },
        next: { amount: payment.amount, status: 'reversed', reversalId: inserted.insertId },
        reason,
      });
      await notifyUser(connection, {
        schoolId, userId: payment.expenseCreator, recordType: 'expense_payment',
        recordId: paymentId, recordReference: payment.expenseReference,
        eventType: 'expense_payment_reversed',
        message: `Payment ${payment.reference} for ${payment.expenseReference} was reversed: ${reason}`,
      });
      await connection.commit();
      res.json({ message: 'Payment reversed. The payment record remains in the immutable history.', status: 'reversed' });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23505') return res.status(409).json({ error: 'This payment has already been reversed.' });
      throw error;
    } finally {
      connection.release();
    }
  });

  router.get('/budgets/:id/detail', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const budgetId = positiveInteger(req.params.id);
    const [[budget]] = await pool.query(`
      SELECT budget.*, category.name AS finance_category,
        financial_year.name AS financial_year,
        creator.full_name AS creator_name, school.school_name AS school_name,
        school.address AS school_address, school.phone AS school_phone, school.email AS school_email
      FROM school_budgets budget
      JOIN budget_finance_categories category ON category.id = budget.finance_category_id
      LEFT JOIN budget_financial_years financial_year
        ON financial_year.id = budget.financial_year_id AND financial_year.school_id = budget.school_id
      JOIN users creator ON creator.id = budget.created_by
      JOIN schools school ON school.id = budget.school_id
      WHERE budget.id = ? AND budget.school_id = ?`,
    [budgetId, schoolId]);
    if (!budget) return res.status(404).json({ error: 'Budget not found.' });
    const [approvals] = await pool.query(`
      SELECT approval.approver_role AS role, approval.decision, approval.comments,
        approval.budget_version AS version, approval.decided_at AS decidedAt,
        approver_user.full_name AS approverName
      FROM budget_approvals approval
      JOIN users approver_user ON approver_user.id = approval.decided_by
      WHERE approval.school_id = ? AND approval.budget_id = ?
      ORDER BY approval.budget_version DESC, approval.decided_at`,
    [schoolId, budgetId]);
    const [evaluations] = await pool.query(`
      SELECT evaluation.id, evaluation.budget_version AS version,
        evaluation.actual_income AS actualIncome,
        existing_allocations AS existingAllocations, proposed_amount AS proposedAmount,
        available_before AS availableBefore, available_after AS availableAfter,
        funding_shortfall AS fundingShortfall, allocation_percent AS allocationPercent,
        threshold_percent AS thresholdPercent, warning_confirmed AS warningConfirmed,
        within_funding_limit AS withinFundingLimit, evaluated_at AS evaluatedAt,
        evaluator_user.full_name AS evaluatedByName
      FROM budget_evaluations evaluation JOIN users evaluator_user ON evaluator_user.id = evaluation.evaluated_by
      WHERE evaluation.school_id = ? AND evaluation.budget_id = ?
      ORDER BY evaluation.evaluated_at DESC, evaluation.id DESC LIMIT 20`,
    [schoolId, budgetId]);
    const [revisions] = await pool.query(`
      SELECT revision.id, revision.revision_number AS revisionNumber, revision.base_version AS baseVersion,
        revision.proposed_title AS proposedTitle, revision.proposed_planned_amount AS proposedPlannedAmount,
        revision.proposed_start_date AS proposedStartDate, revision.proposed_end_date AS proposedEndDate,
        revision.reason, revision.status, revision.created_at AS createdAt, requester.full_name AS requestedBy,
        COALESCE((
          SELECT json_agg(json_build_object('role', approval.approver_role,
            'approverName', approver.full_name, 'decision', approval.decision,
            'comments', approval.comments, 'decidedAt', approval.decided_at)
            ORDER BY approval.decided_at)
          FROM budget_revision_approvals approval
          JOIN users approver ON approver.id = approval.decided_by
          WHERE approval.school_id = revision.school_id AND approval.revision_id = revision.id
        ), '[]'::json) AS approvals,
        COALESCE((
          SELECT json_agg(json_build_object('role', pending_user.role, 'approverName', pending_user.full_name))
          FROM users pending_user
          WHERE revision.status IN ('pending_accountant', 'pending_administrator', 'pending_director')
            AND pending_user.role = CASE revision.status
              WHEN 'pending_accountant' THEN 'accountant'
              WHEN 'pending_administrator' THEN 'school_admin'
              WHEN 'pending_director' THEN 'school_director'
            END
            AND pending_user.school_id = revision.school_id
            AND pending_user.is_active = TRUE
            AND NOT EXISTS (
              SELECT 1 FROM budget_revision_approvals decided
              WHERE decided.school_id = revision.school_id AND decided.revision_id = revision.id
                AND decided.approver_role = pending_user.role
            )
        ), '[]'::json) AS pendingApprovers,
        COALESCE((
          SELECT json_agg(json_build_object('id', document.id, 'originalName', document.original_name,
            'mimeType', document.mime_type, 'fileSize', document.file_size, 'uploadedAt', document.uploaded_at))
          FROM budget_documents document
          WHERE document.school_id = revision.school_id AND document.revision_id = revision.id
        ), '[]'::json) AS documents
      FROM budget_revisions revision
      JOIN users requester ON requester.id = revision.created_by
      WHERE revision.school_id = ? AND revision.budget_id = ?
      ORDER BY revision.revision_number DESC`,
    [schoolId, budgetId]);
    const [documents] = await pool.query(`
      SELECT document.id, document.original_name AS originalName, document.mime_type AS mimeType,
        document.file_size AS fileSize, document.uploaded_at AS uploadedAt,
        uploader_user.full_name AS uploadedBy
      FROM budget_documents document JOIN users uploader_user ON uploader_user.id = document.uploaded_by
      WHERE document.school_id = ? AND document.budget_id = ?
      ORDER BY document.uploaded_at DESC, document.id DESC`,
    [schoolId, budgetId]);
    const pendingRole = APPROVAL_ROLE_BY_STATUS[budget.status];
    const [pendingApprovers] = pendingRole === 'school_admin'
      ? await pool.query(`
        SELECT full_name AS approverName, role
        FROM users WHERE school_id = ? AND role IN ('admin', 'school_admin') AND is_active = TRUE
        ORDER BY full_name, id`,
      [schoolId])
      : pendingRole
      ? await pool.query(`
        SELECT full_name AS approverName, role
        FROM users WHERE school_id = ? AND role = ? AND is_active = TRUE
        ORDER BY full_name, id`,
      [schoolId, pendingRole])
      : [[]];
    const [sourceExpenses] = await pool.query(`
      SELECT source_expense.id AS sourceTransactionId,
        source_expense.expense_date AS occurredAt, source_expense.category,
        source_expense.description, source_expense.amount,
        source_expense.reference_number AS reference,
        source_expense.stock_transaction_id AS stockTransactionId,
        creator.full_name AS recordedBy
      FROM budget_source_expense_links source_link
      JOIN feeding_expenses source_expense
        ON source_expense.id = source_link.source_transaction_id
        AND source_expense.school_id = source_link.school_id
      JOIN users creator ON creator.id = source_expense.recorded_by
      WHERE source_link.school_id = ? AND source_link.budget_id = ?
        AND source_link.source_module = 'feeding'
      ORDER BY source_expense.expense_date DESC, source_expense.id DESC`,
    [schoolId, budgetId]);
    const [financeExpenses] = await pool.query(`
      SELECT source_expense.id AS sourceExpenseId,
        source_expense.spent_at::date AS occurredAt, source_expense.category,
        source_expense.description, source_expense.amount,
        creator.full_name AS recordedBy
      FROM budget_finance_expense_links source_link
      JOIN expenses source_expense
        ON source_expense.id = source_link.source_expense_id
        AND source_expense.school_id = source_link.school_id
      JOIN users creator ON creator.id = source_expense.recorded_by
      WHERE source_link.school_id = ? AND source_link.budget_id = ?
      ORDER BY source_expense.spent_at DESC, source_expense.id DESC`,
    [schoolId, budgetId]);
    res.json({ budget, approvals, pendingApprovers, evaluations, revisions, documents, sourceExpenses, financeExpenses });
  });

  router.get('/expenses/:id/detail', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const expenseId = positiveInteger(req.params.id);
    const [[expense]] = await pool.query(`
      SELECT expense.*, budget.budget_reference AS budget_reference, budget.title AS budget_title,
        budget.finance_category_id AS finance_category_id, category.name AS finance_category,
        budget.academic_year AS academic_year, budget.academic_term AS academic_term,
        budget.department AS department, creator.full_name AS creator_name,
        approver.full_name AS approver_name, school.school_name AS school_name,
        school.address AS school_address, school.phone AS school_phone, school.email AS school_email
      FROM budget_expenses expense
      JOIN school_budgets budget ON budget.id = expense.budget_id AND budget.school_id = expense.school_id
      JOIN budget_finance_categories category ON category.id = budget.finance_category_id
      JOIN users creator ON creator.id = expense.created_by
      LEFT JOIN users approver ON approver.id = expense.approved_by
      JOIN schools school ON school.id = expense.school_id
      WHERE expense.id = ? AND expense.school_id = ?`,
    [expenseId, schoolId]);
    if (!expense) return res.status(404).json({ error: 'Expense not found.' });
    const [payments] = await pool.query(`
      SELECT payment.id, payment.amount, payment.payment_reference AS reference,
        payment.payment_method AS method, payment.paid_at AS paidAt,
        payer_user.full_name AS paidBy, reversal.reason AS reversalReason,
        reversal.reversed_at AS reversedAt, reversal_user.full_name AS reversedBy
      FROM budget_expense_payments payment JOIN users payer_user ON payer_user.id = payment.paid_by
      LEFT JOIN budget_payment_reversals reversal
        ON reversal.payment_id = payment.id AND reversal.school_id = payment.school_id
      LEFT JOIN users reversal_user ON reversal_user.id = reversal.reversed_by
      WHERE payment.school_id = ? AND payment.expense_id = ? ORDER BY payment.paid_at, payment.id`,
    [schoolId, expenseId]);
    const [approvals] = await pool.query(`
      SELECT approval.decision, approval.comments, approval.decided_at AS decidedAt,
        approver.full_name AS approverName
      FROM budget_expense_approvals approval JOIN users approver ON approver.id = approval.decided_by
      WHERE approval.school_id = ? AND approval.expense_id = ? ORDER BY approval.decided_at`,
    [schoolId, expenseId]);
    const [documents] = await pool.query(`
      SELECT document.id, document.original_name AS originalName, document.mime_type AS mimeType,
        document.file_size AS fileSize, document.uploaded_at AS uploadedAt,
        uploader_user.full_name AS uploadedBy
      FROM budget_documents document JOIN users uploader_user ON uploader_user.id = document.uploaded_by
      WHERE document.school_id = ? AND document.expense_id = ?
      ORDER BY document.uploaded_at DESC, document.id DESC`,
    [schoolId, expenseId]);
    res.json({ expense, payments, approvals, documents });
  });

  router.get('/revisions', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const [revisions] = await pool.query(`
      SELECT revision.id, revision.budget_id AS budgetId, budget.budget_reference AS budgetReference,
        budget.title AS currentTitle, revision.revision_number AS revisionNumber,
        revision.base_version AS baseVersion, budget.planned_amount AS currentAmount,
        revision.proposed_title AS proposedTitle, revision.proposed_planned_amount AS proposedAmount,
        revision.reason, revision.status, revision.created_at AS createdAt,
        requester.full_name AS requestedBy,
        COALESCE((
          SELECT json_agg(json_build_object('role', approval.approver_role,
            'decision', approval.decision, 'comments', approval.comments,
            'approverName', approver.full_name, 'decidedAt', approval.decided_at)
            ORDER BY approval.decided_at)
          FROM budget_revision_approvals approval
          JOIN users approver ON approver.id = approval.decided_by
          WHERE approval.revision_id = revision.id AND approval.school_id = revision.school_id
        ), '[]'::json) AS approvals,
        COALESCE((
          SELECT json_agg(json_build_object('role', pending_user.role, 'approverName', pending_user.full_name))
          FROM users pending_user
          WHERE revision.status IN ('pending_accountant', 'pending_administrator', 'pending_director')
            AND pending_user.role = CASE revision.status
              WHEN 'pending_accountant' THEN 'accountant'
              WHEN 'pending_administrator' THEN 'school_admin'
              WHEN 'pending_director' THEN 'school_director'
            END
            AND pending_user.school_id = revision.school_id
            AND pending_user.is_active = TRUE
            AND NOT EXISTS (
              SELECT 1 FROM budget_revision_approvals decided
              WHERE decided.school_id = revision.school_id AND decided.revision_id = revision.id
                AND decided.approver_role = pending_user.role
            )
        ), '[]'::json) AS pendingApprovers,
        COALESCE((
          SELECT json_agg(json_build_object('id', document.id, 'originalName', document.original_name,
            'mimeType', document.mime_type, 'fileSize', document.file_size, 'uploadedAt', document.uploaded_at))
          FROM budget_documents document
          WHERE document.school_id = revision.school_id AND document.revision_id = revision.id
        ), '[]'::json) AS documents
      FROM budget_revisions revision
      JOIN school_budgets budget ON budget.id = revision.budget_id AND budget.school_id = revision.school_id
      JOIN users requester ON requester.id = revision.created_by
      WHERE revision.school_id = ?
      ORDER BY revision.created_at DESC, revision.id DESC`,
    [schoolId]);
    res.json({ revisions });
  });

  router.get('/evaluations', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const [evaluations] = await pool.query(`
      SELECT evaluation.id, evaluation.budget_id AS budgetId,
        budget.budget_reference AS budgetReference, budget.title AS budgetTitle,
        budget.finance_category_id AS financeCategoryId, category.name AS financeCategory,
        budget.department, budget.academic_year AS academicYear,
        budget.academic_term AS academicTerm, budget.financial_year_id AS financialYearId,
        evaluation.budget_version AS version,
        evaluation.actual_income AS actualIncome,
        evaluation.outstanding_income AS outstandingIncome,
        evaluation.existing_allocations AS existingAllocations,
        evaluation.commitments, evaluation.paid_expenses AS paidExpenses,
        evaluation.unpaid_expenses AS unpaidExpenses,
        evaluation.proposed_amount AS proposedAmount,
        evaluation.available_before AS availableBefore,
        evaluation.available_after AS availableAfter,
        evaluation.funding_shortfall AS fundingShortfall,
        evaluation.allocation_percent AS allocationPercent,
        evaluation.threshold_percent AS thresholdPercent,
        evaluation.warning_confirmed AS warningConfirmed,
        evaluation.within_funding_limit AS withinFundingLimit,
        evaluation.evaluated_at AS evaluatedAt,
        evaluation.evaluated_by AS evaluatedBy,
        evaluator.full_name AS evaluatedByName
      FROM budget_evaluations evaluation
      JOIN school_budgets budget
        ON budget.id = evaluation.budget_id AND budget.school_id = evaluation.school_id
      JOIN budget_finance_categories category
        ON category.id = budget.finance_category_id AND category.school_id = budget.school_id
      JOIN users evaluator
        ON evaluator.id = evaluation.evaluated_by AND evaluator.school_id = evaluation.school_id
      WHERE evaluation.school_id = ?
      ORDER BY evaluation.evaluated_at DESC, evaluation.id DESC LIMIT 500`,
    [schoolId]);
    res.json({ evaluations });
  });

  router.get('/notifications', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const [notifications] = await pool.query(`
      SELECT notice.id, notice.record_type AS recordType, notice.record_id AS recordId,
        notice.record_reference AS reference, notice.event_type AS eventType, notice.message,
        notice.status, notice.created_at AS createdAt,
        email.status AS emailStatus, email.failure_reason AS emailFailureReason,
        email.attempt_count AS emailAttempts,
        whatsapp.status AS whatsappStatus, whatsapp.failure_reason AS whatsappFailureReason,
        whatsapp.attempt_count AS whatsappAttempts
      FROM budget_notifications notice
      LEFT JOIN budget_notifications email
        ON email.notification_id = notice.id AND email.channel = 'email'
      LEFT JOIN budget_notifications whatsapp
        ON whatsapp.notification_id = notice.id AND whatsapp.channel = 'whatsapp'
      WHERE notice.school_id = ? AND notice.recipient_id = ? AND notice.channel = 'in_app'
      ORDER BY notice.created_at DESC, notice.id DESC LIMIT 100`,
    [schoolId, positiveInteger(req.user.sub)]);
    res.json({ notifications });
  });

  router.post('/notifications/:id/retry', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    if (typeof sendNotificationToUser !== 'function') {
      return res.status(503).json({ error: 'Email and WhatsApp delivery is not configured for budget notifications.' });
    }
    const notificationId = positiveInteger(req.params.id);
    if (!notificationId) return res.status(400).json({ error: 'A valid notification ID is required.' });
    const [retried] = await pool.query(`
      UPDATE budget_notifications SET status = 'queued', failure_reason = '', last_attempt_at = NULL
      WHERE notification_id = ? AND school_id = ? AND recipient_id = ?
        AND channel IN ('email', 'whatsapp') AND status = 'failed'
      RETURNING id, channel`,
    [notificationId, schoolId, positiveInteger(req.user.sub)]);
    if (!retried.length) {
      return res.status(409).json({ error: 'There are no failed email or WhatsApp deliveries to retry for this notification.' });
    }
    res.json({ queued: retried.map(({ channel }) => channel) });
  });

  router.get('/payments', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const [payments] = await pool.query(`
      SELECT payment.id, payment.expense_id AS expenseId, payment.amount,
        payment.payment_reference AS reference, payment.payment_method AS method,
        payment.paid_at AS paidAt, expense.expense_reference AS expenseReference,
        expense.title AS expenseTitle, budget.budget_reference AS budgetReference,
        category.name AS financeCategory, payer.full_name AS paidBy,
        reversal.reason AS reversalReason, reversal.reversed_at AS reversedAt,
        reversal_user.full_name AS reversedBy
      FROM budget_expense_payments payment
      JOIN budget_expenses expense ON expense.id = payment.expense_id AND expense.school_id = payment.school_id
      JOIN school_budgets budget ON budget.id = expense.budget_id AND budget.school_id = expense.school_id
      JOIN budget_finance_categories category ON category.id = budget.finance_category_id
      JOIN users payer ON payer.id = payment.paid_by
      LEFT JOIN budget_payment_reversals reversal
        ON reversal.payment_id = payment.id AND reversal.school_id = payment.school_id
      LEFT JOIN users reversal_user ON reversal_user.id = reversal.reversed_by
      WHERE payment.school_id = ?
      ORDER BY payment.paid_at DESC, payment.id DESC LIMIT 500`,
    [schoolId]);
    res.json({ payments });
  });

  router.get('/reports', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const startDate = req.query.startDate ? String(req.query.startDate) : '';
    const endDate = req.query.endDate ? String(req.query.endDate) : '';
    const academicYear = String(req.query.academicYear || '').trim();
    const academicTerm = String(req.query.academicTerm || '').trim();
    const department = String(req.query.department || '').trim();
    const status = String(req.query.status || '').trim();
    const budgetStatuses = [
      'draft', 'evaluation_required', 'pending_accountant', 'pending_administrator',
      'pending_director', 'active', 'rejected', 'completed', 'archived',
    ];
    const month = req.query.month ? String(req.query.month) : '';
    const financialYearId = req.query.financialYearId
      ? positiveInteger(req.query.financialYearId)
      : null;
    const financeCategoryId = req.query.financeCategoryId
      ? positiveInteger(req.query.financeCategoryId)
      : null;
    if ((startDate && !validDate(startDate)) || (endDate && !validDate(endDate))
      || (startDate && endDate && endDate < startDate)
      || academicYear.length > 20 || academicTerm.length > 60 || department.length > 120
      || (month && !validDate(`${month}-01`))
      || (status && !budgetStatuses.includes(status))
      || (req.query.financeCategoryId && !financeCategoryId)
      || (req.query.financialYearId && !financialYearId)
      || (academicTerm && !academicYear)) {
      return res.status(400).json({ error: 'Provide valid report filters.' });
    }
    const [[selectedCategory]] = financeCategoryId
      ? await pool.query(`
        SELECT id, source_module AS sourceModule
        FROM budget_finance_categories WHERE id = ? AND school_id = ? AND is_active = TRUE`,
      [financeCategoryId, schoolId])
      : [[null]];
    if (financeCategoryId && !selectedCategory) {
      return res.status(400).json({ error: 'Choose an active finance category in your school.' });
    }
    let financialYearStartDate = '';
    let financialYearEndDate = '';
    if (financialYearId) {
      const [[financialYear]] = await pool.query(`
        SELECT start_date::text AS startDate, end_date::text AS endDate
        FROM budget_financial_years WHERE id = ? AND school_id = ?`,
      [financialYearId, schoolId]);
      if (!financialYear) return res.status(400).json({ error: 'Choose a financial year in your school.' });
      financialYearStartDate = dateOnly(financialYear.startDate);
      financialYearEndDate = dateOnly(financialYear.endDate);
    }
    let academicStartDate = '';
    let academicEndDate = '';
    if (academicYear) {
      const [[year]] = await pool.query(`
        SELECT start_date::text AS startDate, end_date::text AS endDate
        FROM academic_years WHERE name = ?`,
      [academicYear]);
      if (!year) return res.status(400).json({ error: 'The selected academic year is not configured in the school calendar.' });
      academicStartDate = dateOnly(year.startDate);
      academicEndDate = dateOnly(year.endDate);
      if (academicTerm) {
        const [[term]] = await pool.query(`
          SELECT term.start_date::text AS startDate, term.end_date::text AS endDate
          FROM academic_year_terms term
          JOIN academic_years year ON year.id = term.academic_year_id
          WHERE year.name = ? AND term.name = ?`,
        [academicYear, academicTerm]);
        if (!term) return res.status(400).json({ error: 'The selected term is not configured in that academic year.' });
        academicStartDate = dateOnly(term.startDate);
        academicEndDate = dateOnly(term.endDate);
      }
    }
    const monthStartDate = month ? `${month}-01` : '';
    const monthEndDate = month ? new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10) : '';
    const reportStartDate = [startDate, academicStartDate, monthStartDate, financialYearStartDate].filter(Boolean).sort().at(-1) || '';
    const reportEndDate = [endDate, academicEndDate, monthEndDate, financialYearEndDate].filter(Boolean).sort()[0] || '';
    if (reportStartDate && reportEndDate && reportEndDate < reportStartDate) {
      return res.status(400).json({ error: 'The selected financial period has no overlapping dates.' });
    }
    const conditions = ['budget.school_id = ?'];
    const parameters = [schoolId];
    if (financeCategoryId) {
      conditions.push('budget.finance_category_id = ?');
      parameters.push(financeCategoryId);
    }
    if (financialYearId) {
      conditions.push('budget.financial_year_id = ?');
      parameters.push(financialYearId);
    }
    if (academicYear) {
      conditions.push('budget.academic_year = ?');
      parameters.push(academicYear);
    }
    if (academicTerm) {
      conditions.push('budget.academic_term = ?');
      parameters.push(academicTerm);
    }
    if (department) {
      conditions.push('budget.department = ?');
      parameters.push(department);
    }
    if (status) {
      conditions.push('budget.status = ?');
      parameters.push(status);
    }
    if (reportStartDate) {
      conditions.push('budget.end_date >= ?');
      parameters.push(reportStartDate);
    }
    if (reportEndDate) {
      conditions.push('budget.start_date <= ?');
      parameters.push(reportEndDate);
    }
    const where = conditions.join(' AND ');
    const [budgets] = await pool.query(`
      SELECT budget.id, budget.budget_reference AS reference, budget.title,
        budget.academic_year AS academicYear, budget.academic_term AS academicTerm,
        budget.department, budget.duration, budget.start_date AS startDate,
        budget.end_date AS endDate, budget.planned_amount AS plannedAmount,
        budget.approved_amount AS approvedAmount, budget.status,
        category.name AS financeCategory
      FROM school_budgets budget
      JOIN budget_finance_categories category ON category.id = budget.finance_category_id
      WHERE ${where}
      ORDER BY budget.start_date, budget.id`,
    parameters);
    const budgetIds = budgets.map((budget) => Number(budget.id));
    let payments = [];
    if (budgetIds.length) {
      const [paymentRows] = await pool.query(`
        SELECT budget.id AS budgetId, budget.budget_reference AS budgetReference,
          category.name AS financeCategory, payment.amount, payment.paid_at AS paidAt,
          payment.payment_reference AS reference, 'budget_payment' AS transactionType
        FROM budget_expense_payments payment
        JOIN budget_expenses expense ON expense.id = payment.expense_id AND expense.school_id = payment.school_id
        JOIN school_budgets budget ON budget.id = expense.budget_id AND budget.school_id = expense.school_id
        JOIN budget_finance_categories category ON category.id = budget.finance_category_id
        WHERE budget.school_id = ? AND budget.id IN (?)${reportStartDate ? ' AND payment.paid_at::date >= ?' : ''}${reportEndDate ? ' AND payment.paid_at::date <= ?' : ''}
          AND NOT EXISTS (
            SELECT 1 FROM budget_payment_reversals reversal
            WHERE reversal.school_id = payment.school_id AND reversal.payment_id = payment.id
          )
        ORDER BY payment.paid_at`,
      [schoolId, budgetIds, ...(reportStartDate ? [reportStartDate] : []), ...(reportEndDate ? [reportEndDate] : [])]);
      payments = paymentRows;
      const [sourceExpenseRows] = await pool.query(`
        SELECT source_link.budget_id AS budgetId, budget.budget_reference AS budgetReference,
          category.name AS financeCategory, source_expense.amount,
          source_expense.expense_date AS paidAt,
          COALESCE(source_expense.reference_number, 'FEEDING-' || source_expense.id::text) AS reference,
          'feeding_source_expense' AS transactionType
        FROM budget_source_expense_links source_link
        JOIN feeding_expenses source_expense
          ON source_expense.id = source_link.source_transaction_id
          AND source_expense.school_id = source_link.school_id
        JOIN school_budgets budget
          ON budget.id = source_link.budget_id AND budget.school_id = source_link.school_id
        JOIN budget_finance_categories category
          ON category.id = budget.finance_category_id AND category.school_id = budget.school_id
        WHERE source_link.school_id = ? AND source_link.budget_id IN (?)
          AND source_link.source_module = 'feeding'
          AND budget.status = 'active'
          ${reportStartDate ? 'AND source_expense.expense_date >= ?' : ''}
          ${reportEndDate ? 'AND source_expense.expense_date <= ?' : ''}
        ORDER BY source_expense.expense_date`,
      [schoolId, budgetIds, ...(reportStartDate ? [reportStartDate] : []), ...(reportEndDate ? [reportEndDate] : [])]);
      payments.push(...sourceExpenseRows);
      const [financeExpenseRows] = await pool.query(`
        SELECT source_link.budget_id AS budgetId, budget.budget_reference AS budgetReference,
          category.name AS financeCategory, source_expense.amount,
          source_expense.spent_at::date AS paidAt,
          'FIN-EXP-' || source_expense.id::text AS reference,
          'finance_source_expense' AS transactionType
        FROM budget_finance_expense_links source_link
        JOIN expenses source_expense
          ON source_expense.id = source_link.source_expense_id
          AND source_expense.school_id = source_link.school_id
        JOIN school_budgets budget
          ON budget.id = source_link.budget_id AND budget.school_id = source_link.school_id
        JOIN budget_finance_categories category
          ON category.id = budget.finance_category_id AND category.school_id = budget.school_id
        WHERE source_link.school_id = ? AND source_link.budget_id IN (?)
          AND budget.status = 'active'
          ${reportStartDate ? 'AND source_expense.spent_at::date >= ?' : ''}
          ${reportEndDate ? 'AND source_expense.spent_at::date <= ?' : ''}
        ORDER BY source_expense.spent_at, source_expense.id`,
      [schoolId, budgetIds, ...(reportStartDate ? [reportStartDate] : []), ...(reportEndDate ? [reportEndDate] : [])]);
      payments.push(...financeExpenseRows);
    }
    const sums = new Map();
    const monthLabel = (index) => `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
    const monthlySummary = (month) => {
      if (!sums.has(month)) sums.set(month, { month, approvedBudget: 0, actualExpenses: 0 });
      return sums.get(month);
    };
    for (const payment of payments) {
      const month = String(payment.paidAt).slice(0, 7);
      const current = monthlySummary(month);
      current.actualExpenses += cents(payment.amount) || 0;
    }
    for (const budget of budgets.filter((row) => row.status === 'active')) {
      const firstMonth = calendarMonthIndex(budget.startDate);
      const lastMonth = calendarMonthIndex(budget.endDate);
      const selectedFirstMonth = reportStartDate ? calendarMonthIndex(reportStartDate) : firstMonth;
      const selectedLastMonth = reportEndDate ? calendarMonthIndex(reportEndDate) : lastMonth;
      const overlapFirstMonth = Math.max(firstMonth, selectedFirstMonth);
      const overlapLastMonth = Math.min(lastMonth, selectedLastMonth);
      const totalMonths = lastMonth - firstMonth + 1;
      if (overlapLastMonth < overlapFirstMonth || totalMonths <= 0) continue;

      const totalCents = BigInt(cents(budget.approvedAmount) || 0);
      const periodCount = BigInt(totalMonths);
      const monthlyCents = totalCents / periodCount;
      const remainder = Number(totalCents % periodCount);
      for (let monthIndex = overlapFirstMonth; monthIndex <= overlapLastMonth; monthIndex += 1) {
        const periodOffset = monthIndex - firstMonth;
        const allocation = monthlyCents + (periodOffset < remainder ? 1n : 0n);
        monthlySummary(monthLabel(monthIndex)).approvedBudget += Number(allocation);
      }
    }
    const incomeMonthlyCents = new Map();
    for (const [sourceName, [table, dateColumn]] of Object.entries(SOURCE_TABLES)) {
      if (financeCategoryId && selectedCategory.sourceModule !== sourceName) continue;
      const isSchoolFees = sourceName === 'school_fees';
      const conditions = [isSchoolFees
        ? 'student.school_id = ? AND (payment.school_id = student.school_id OR payment.school_id IS NULL)'
        : 'payment.school_id = ?'];
      const values = [schoolId];
      if (reportStartDate) {
        conditions.push(`payment.${dateColumn}::date >= ?`);
        values.push(reportStartDate);
      }
      if (reportEndDate) {
        conditions.push(`payment.${dateColumn}::date <= ?`);
        values.push(reportEndDate);
      }
      const [sourceRows] = await pool.query(`
        SELECT to_char(date_trunc('month', payment.${dateColumn}), 'YYYY-MM') AS month,
          COALESCE(SUM(payment.amount), 0) AS total
        FROM ${table} payment
        ${isSchoolFees ? 'JOIN students student ON student.id = payment.student_id' : ''}
        WHERE ${conditions.join(' AND ')}
        GROUP BY date_trunc('month', payment.${dateColumn})`,
      values);
      for (const row of sourceRows) {
        incomeMonthlyCents.set(row.month, (incomeMonthlyCents.get(row.month) || 0) + (cents(row.total) || 0));
      }
      if (sourceName === 'school_fees') {
        const refundConditions = ['school_id = ?'];
        const refundValues = [schoolId];
        if (reportStartDate) {
          refundConditions.push('refund_date >= ?');
          refundValues.push(reportStartDate);
        }
        if (reportEndDate) {
          refundConditions.push('refund_date <= ?');
          refundValues.push(reportEndDate);
        }
        const [refundRows] = await pool.query(`
          SELECT to_char(date_trunc('month', refund_date), 'YYYY-MM') AS month,
            COALESCE(SUM(amount), 0) AS total
          FROM school_fee_refunds WHERE ${refundConditions.join(' AND ')}
          GROUP BY date_trunc('month', refund_date)`,
        refundValues);
        for (const row of refundRows) {
          incomeMonthlyCents.set(row.month, (incomeMonthlyCents.get(row.month) || 0) - (cents(row.total) || 0));
        }
        const reversalConditions = ['reversal.school_id = ?'];
        const reversalValues = [schoolId];
        if (reportStartDate) {
          reversalConditions.push('reversal.reversal_date >= ?');
          reversalValues.push(reportStartDate);
        }
        if (reportEndDate) {
          reversalConditions.push('reversal.reversal_date <= ?');
          reversalValues.push(reportEndDate);
        }
        const [reversalRows] = await pool.query(`
          SELECT to_char(date_trunc('month', reversal.reversal_date), 'YYYY-MM') AS month,
            COALESCE(SUM(refund.amount), 0) AS total
          FROM school_fee_refund_reversals reversal
          JOIN school_fee_refunds refund
            ON refund.id = reversal.fee_refund_id AND refund.school_id = reversal.school_id
          WHERE ${reversalConditions.join(' AND ')}
          GROUP BY date_trunc('month', reversal.reversal_date)`,
        reversalValues);
        for (const row of reversalRows) {
          incomeMonthlyCents.set(row.month, (incomeMonthlyCents.get(row.month) || 0) + (cents(row.total) || 0));
        }
      }
    }
    const includeManualIncome = !financeCategoryId || !selectedCategory.sourceModule;
    const manualIncomeConditions = ['school_id = ?'];
    const manualIncomeValues = [schoolId];
    if (financeCategoryId && includeManualIncome) {
      manualIncomeConditions.push('finance_category_id = ?');
      manualIncomeValues.push(financeCategoryId);
    }
    if (reportStartDate) {
      manualIncomeConditions.push('received_date >= ?');
      manualIncomeValues.push(reportStartDate);
    }
    if (reportEndDate) {
      manualIncomeConditions.push('received_date <= ?');
      manualIncomeValues.push(reportEndDate);
    }
    const [manualIncomeRows] = includeManualIncome
      ? await pool.query(`
        SELECT to_char(date_trunc('month', received_date), 'YYYY-MM') AS month,
          COALESCE(SUM(amount), 0) AS total FROM budget_manual_income
        WHERE ${manualIncomeConditions.join(' AND ')}
        GROUP BY date_trunc('month', received_date)`,
      manualIncomeValues)
      : [[]];
    for (const row of manualIncomeRows) {
      incomeMonthlyCents.set(row.month, (incomeMonthlyCents.get(row.month) || 0) + (cents(row.total) || 0));
    }
    const monthly = [...new Set([...sums.keys(), ...incomeMonthlyCents.keys()])]
      .sort()
      .map((month) => ({
        month,
        approvedBudget: amountString(sums.get(month)?.approvedBudget || 0),
        actualExpenses: amountString(sums.get(month)?.actualExpenses || 0),
        actualIncome: amountString(incomeMonthlyCents.get(month) || 0),
      }));
    const termComparison = [];
    if (academicYear) {
      const [terms] = await pool.query(`
        SELECT term.name, term.start_date::text AS startDate, term.end_date::text AS endDate
        FROM academic_year_terms term
        JOIN academic_years year ON year.id = term.academic_year_id
        WHERE year.name = ?
        ORDER BY term.start_date, term.id`,
      [academicYear]);
      for (const term of terms) {
        const termStart = [dateOnly(term.startDate), financialYearStartDate]
          .filter(Boolean).sort().at(-1);
        const termEnd = [dateOnly(term.endDate), financialYearEndDate]
          .filter(Boolean).sort()[0];
        if (termEnd < termStart) continue;

        const expenseConditions = [
          'budget.school_id = ?',
          'payment.paid_at::date >= ?',
          'payment.paid_at::date <= ?',
        ];
        const expenseValues = [schoolId, termStart, termEnd];
        if (financeCategoryId) {
          expenseConditions.push('budget.finance_category_id = ?');
          expenseValues.push(financeCategoryId);
        }
        if (department) {
          expenseConditions.push('budget.department = ?');
          expenseValues.push(department);
        }
        if (financialYearId) {
          expenseConditions.push('budget.financial_year_id = ?');
          expenseValues.push(financialYearId);
        }
        const [[expenseTotal]] = await pool.query(`
          SELECT COALESCE(SUM(payment.amount), 0) AS total
          FROM budget_expense_payments payment
          JOIN budget_expenses expense
            ON expense.id = payment.expense_id AND expense.school_id = payment.school_id
          JOIN school_budgets budget
            ON budget.id = expense.budget_id AND budget.school_id = expense.school_id
          WHERE ${expenseConditions.join(' AND ')}
            AND NOT EXISTS (
              SELECT 1 FROM budget_payment_reversals reversal
              WHERE reversal.school_id = payment.school_id AND reversal.payment_id = payment.id
            )`,
        expenseValues);
        const [[feedingTotal]] = await pool.query(`
          SELECT COALESCE(SUM(source_expense.amount), 0) AS total
          FROM budget_source_expense_links source_link
          JOIN feeding_expenses source_expense
            ON source_expense.id = source_link.source_transaction_id
            AND source_expense.school_id = source_link.school_id
          JOIN school_budgets budget
            ON budget.id = source_link.budget_id AND budget.school_id = source_link.school_id
          WHERE source_link.school_id = ? AND source_link.source_module = 'feeding'
            AND source_expense.expense_date >= ? AND source_expense.expense_date <= ?
            ${financeCategoryId ? 'AND budget.finance_category_id = ?' : ''}
            ${department ? 'AND budget.department = ?' : ''}
            ${financialYearId ? 'AND budget.financial_year_id = ?' : ''}`,
        [schoolId, termStart, termEnd, ...(financeCategoryId ? [financeCategoryId] : []),
          ...(department ? [department] : []), ...(financialYearId ? [financialYearId] : [])]);
        const [[financeTotal]] = await pool.query(`
          SELECT COALESCE(SUM(source_expense.amount), 0) AS total
          FROM budget_finance_expense_links source_link
          JOIN expenses source_expense
            ON source_expense.id = source_link.source_expense_id
            AND source_expense.school_id = source_link.school_id
          JOIN school_budgets budget
            ON budget.id = source_link.budget_id AND budget.school_id = source_link.school_id
          WHERE source_link.school_id = ?
            AND source_expense.spent_at::date >= ? AND source_expense.spent_at::date <= ?
            ${financeCategoryId ? 'AND budget.finance_category_id = ?' : ''}
            ${department ? 'AND budget.department = ?' : ''}
            ${financialYearId ? 'AND budget.financial_year_id = ?' : ''}`,
        [schoolId, termStart, termEnd, ...(financeCategoryId ? [financeCategoryId] : []),
          ...(department ? [department] : []), ...(financialYearId ? [financialYearId] : [])]);

        let incomeCents = 0;
        for (const [sourceName, [table, dateColumn]] of Object.entries(SOURCE_TABLES)) {
          if (financeCategoryId && selectedCategory.sourceModule !== sourceName) continue;
          const isSchoolFees = sourceName === 'school_fees';
          const conditions = [isSchoolFees
            ? 'student.school_id = ? AND (payment.school_id = student.school_id OR payment.school_id IS NULL)'
            : 'payment.school_id = ?'];
          const values = [schoolId];
          conditions.push(`payment.${dateColumn}::date >= ?`, `payment.${dateColumn}::date <= ?`);
          values.push(termStart, termEnd);
          const [[sourceTotal]] = await pool.query(`
            SELECT COALESCE(SUM(payment.amount), 0) AS total
            FROM ${table} payment
            ${isSchoolFees ? 'JOIN students student ON student.id = payment.student_id' : ''}
            WHERE ${conditions.join(' AND ')}`,
          values);
          incomeCents += cents(sourceTotal?.total) || 0;
        }
        if (!financeCategoryId || selectedCategory.sourceModule === 'school_fees') {
          const [[refundTotal]] = await pool.query(`
            SELECT COALESCE(SUM(amount), 0) AS total
            FROM school_fee_refunds
            WHERE school_id = ? AND refund_date >= ? AND refund_date <= ?`,
          [schoolId, termStart, termEnd]);
          incomeCents -= cents(refundTotal?.total) || 0;
          const [[reversalTotal]] = await pool.query(`
            SELECT COALESCE(SUM(refund.amount), 0) AS total
            FROM school_fee_refund_reversals reversal
            JOIN school_fee_refunds refund
              ON refund.id = reversal.fee_refund_id AND refund.school_id = reversal.school_id
            WHERE reversal.school_id = ? AND reversal.reversal_date >= ? AND reversal.reversal_date <= ?`,
          [schoolId, termStart, termEnd]);
          incomeCents += cents(reversalTotal?.total) || 0;
        }
        if (!financeCategoryId || !selectedCategory.sourceModule) {
          const manualConditions = ['school_id = ?', 'received_date >= ?', 'received_date <= ?'];
          const manualValues = [schoolId, termStart, termEnd];
          if (financeCategoryId) {
            manualConditions.push('finance_category_id = ?');
            manualValues.push(financeCategoryId);
          }
          const [[manualTotal]] = await pool.query(`
            SELECT COALESCE(SUM(amount), 0) AS total
            FROM budget_manual_income
            WHERE ${manualConditions.join(' AND ')}`,
          manualValues);
          incomeCents += cents(manualTotal?.total) || 0;
        }
        termComparison.push({
          term: term.name,
          startDate: termStart,
          endDate: termEnd,
          actualIncome: amountString(incomeCents),
          actualExpenses: amountString((cents(expenseTotal?.total) || 0)
            + (cents(feedingTotal?.total) || 0) + (cents(financeTotal?.total) || 0)),
          selected: term.name === academicTerm,
        });
      }
    }
    const categoryPlannedBudgetCents = new Map();
    const categoryBudgetCents = new Map();
    for (const budget of budgets.filter((row) => row.status === 'active')) {
      let allocatedCents = cents(budget.approvedAmount) || 0;
      let plannedCents = cents(budget.plannedAmount) || 0;
      if (reportStartDate || reportEndDate) {
        const budgetFirstMonth = calendarMonthIndex(budget.startDate);
        const budgetLastMonth = calendarMonthIndex(budget.endDate);
        const budgetMonthCount = budgetLastMonth - budgetFirstMonth + 1;
        const overlappingMonthCount = Math.max(
          0,
          Math.min(budgetLastMonth, reportEndDate ? calendarMonthIndex(reportEndDate) : budgetLastMonth)
            - Math.max(budgetFirstMonth, reportStartDate ? calendarMonthIndex(reportStartDate) : budgetFirstMonth) + 1,
        );
        if (budgetMonthCount > 0) {
          const prorate = (amount) => {
            const numerator = BigInt(amount) * BigInt(overlappingMonthCount);
            return Number((numerator + BigInt(budgetMonthCount) / 2n) / BigInt(budgetMonthCount));
          };
          allocatedCents = prorate(allocatedCents);
          plannedCents = prorate(plannedCents);
        }
      }
      categoryPlannedBudgetCents.set(
        budget.financeCategory,
        (categoryPlannedBudgetCents.get(budget.financeCategory) || 0) + plannedCents,
      );
      categoryBudgetCents.set(
        budget.financeCategory,
        (categoryBudgetCents.get(budget.financeCategory) || 0) + allocatedCents,
      );
    }
    const categoryExpenseCents = new Map();
    for (const payment of payments) {
      categoryExpenseCents.set(
        payment.financeCategory,
        (categoryExpenseCents.get(payment.financeCategory) || 0) + (cents(payment.amount) || 0),
      );
    }
    const categories = [...new Set([
      ...categoryPlannedBudgetCents.keys(),
      ...categoryBudgetCents.keys(),
      ...categoryExpenseCents.keys(),
    ])]
      .map((name) => {
        const planned = categoryPlannedBudgetCents.get(name) || 0;
        const approved = categoryBudgetCents.get(name) || 0;
        const paid = categoryExpenseCents.get(name) || 0;
        return {
          category: name,
          plannedBudget: amountString(planned),
          approvedBudget: amountString(approved),
          actualPaid: amountString(paid),
          variance: amountString(approved - paid),
          variancePercent: approved ? ((approved - paid) / approved * 100).toFixed(2) : null,
        };
      });
    const statusCounts = {};
    for (const budget of budgets) statusCounts[budget.status] = (statusCounts[budget.status] || 0) + 1;
    res.json({
      budgets, payments, monthly, categories, statusCounts, termComparison,
      totalPlannedBudget: amountString([...categoryPlannedBudgetCents.values()].reduce((sum, value) => sum + value, 0)),
      totalApprovedBudget: amountString([...categoryBudgetCents.values()].reduce((sum, value) => sum + value, 0)),
      totalPaidExpenses: amountString([...categoryExpenseCents.values()].reduce((sum, value) => sum + value, 0)),
      accountingBasis: 'cash_paid_date',
    });
  });

  async function downloadOfficialPdf(recordType, req, res) {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const recordId = positiveInteger(req.params.id);
    if (!recordId) return res.status(400).json({ error: 'A valid record ID is required.' });
    const isBudget = recordType === 'budget';
    const isPayment = recordType === 'payment';
    const isRevision = recordType === 'revision';
    const [[record]] = await pool.query(isBudget ? `
      SELECT budget.*, category.name AS finance_category,
        financial_year.name AS financial_year, creator.full_name AS creator_name,
        school.school_name AS school_name, school.logo_url, school.address, school.phone, school.email
      FROM school_budgets budget
      JOIN budget_finance_categories category ON category.id = budget.finance_category_id
      LEFT JOIN budget_financial_years financial_year
        ON financial_year.id = budget.financial_year_id AND financial_year.school_id = budget.school_id
      JOIN users creator ON creator.id = budget.created_by
      JOIN schools school ON school.id = budget.school_id
      WHERE budget.id = ? AND budget.school_id = ?`
      : isPayment ? `
      SELECT payment.id, payment.payment_reference, payment.amount, payment.payment_method,
        payment.paid_at, expense.expense_reference, expense.title AS expense_title,
        expense.requested_amount, expense.approved_amount, expense.status AS expense_status,
        budget.budget_reference, budget.title AS budget_title, budget.academic_year,
        budget.academic_term, budget.department, category.name AS finance_category,
        payer.full_name AS payer_name, reversal.reason AS reversal_reason,
        reversal.reversed_at, reverser.full_name AS reversed_by,
        school.school_name, school.logo_url, school.address, school.phone, school.email
      FROM budget_expense_payments payment
      JOIN budget_expenses expense
        ON expense.id = payment.expense_id AND expense.school_id = payment.school_id
      JOIN school_budgets budget
        ON budget.id = expense.budget_id AND budget.school_id = expense.school_id
      JOIN budget_finance_categories category
        ON category.id = budget.finance_category_id AND category.school_id = budget.school_id
      JOIN users payer ON payer.id = payment.paid_by
      LEFT JOIN budget_payment_reversals reversal
        ON reversal.payment_id = payment.id AND reversal.school_id = payment.school_id
      LEFT JOIN users reverser ON reverser.id = reversal.reversed_by
      JOIN schools school ON school.id = payment.school_id
      WHERE payment.id = ? AND payment.school_id = ?`
      : isRevision ? `
      SELECT revision.id, revision.revision_number, revision.base_version,
        revision.proposed_title, revision.proposed_planned_amount,
        revision.proposed_start_date, revision.proposed_end_date,
        revision.proposed_description, revision.actual_income,
        revision.existing_allocations, revision.available_funding,
        revision.allocation_percent, revision.threshold_percent,
        revision.warning_confirmed, revision.reason, revision.status,
        revision.created_at, revision.decided_at,
        budget.budget_reference, budget.title AS current_title,
        budget.planned_amount AS current_planned_amount, budget.version AS current_version,
        budget.academic_year, budget.academic_term, budget.department,
        budget.duration, budget.funding_source, category.name AS finance_category,
        requester.full_name AS requester_name, school.school_name, school.logo_url,
        school.address, school.phone, school.email
      FROM budget_revisions revision
      JOIN school_budgets budget
        ON budget.id = revision.budget_id AND budget.school_id = revision.school_id
      JOIN budget_finance_categories category
        ON category.id = budget.finance_category_id AND category.school_id = budget.school_id
      JOIN users requester ON requester.id = revision.created_by
      JOIN schools school ON school.id = revision.school_id
      WHERE revision.id = ? AND revision.school_id = ?`
      : `
      SELECT expense.*, budget.budget_reference, budget.title AS budget_title,
        budget.academic_year, budget.academic_term, budget.department,
        category.name AS finance_category, creator.full_name AS creator_name,
        approver.full_name AS approver_name, school.school_name AS school_name,
        school.logo_url, school.address, school.phone, school.email
      FROM budget_expenses expense
      JOIN school_budgets budget ON budget.id = expense.budget_id AND budget.school_id = expense.school_id
      JOIN budget_finance_categories category ON category.id = budget.finance_category_id
      JOIN users creator ON creator.id = expense.created_by
      LEFT JOIN users approver ON approver.id = expense.approved_by
      JOIN schools school ON school.id = expense.school_id
      WHERE expense.id = ? AND expense.school_id = ?`,
    [recordId, schoolId]);
    if (!record) return res.status(404).json({ error: `${isBudget ? 'Budget' : isPayment ? 'Payment' : isRevision ? 'Budget revision' : 'Expense'} not found.` });

    const logoFilename = path.basename(String(record.logo_url || '').split(/[?#]/, 1)[0]);
    if (logoFilename && /^[a-f0-9-]+\.(?:png|jpg|webp)$/i.test(logoFilename)) {
      const logoPath = path.join(__dirname, 'uploads', 'schools', logoFilename);
      if (fs.existsSync(logoPath)) {
        record.logoBuffer = await sharp(logoPath, { limitInputPixels: 20_000_000 }).png().toBuffer();
      }
    }

    const referenceNumber = isBudget
      ? record.budget_reference
      : isPayment
        ? record.payment_reference
        : isRevision
          ? `${record.budget_reference}-R${record.revision_number}`
          : record.expense_reference;
    const userId = positiveInteger(req.user.sub);
    const [[generator]] = await pool.query(
      'SELECT full_name FROM users WHERE id = ? AND school_id = ? AND is_active = TRUE',
      [userId, schoolId],
    );
    if (!generator) return res.status(403).json({ error: 'The document generator is not an active user in this school.' });

    let sections;
    let fields;
    if (isBudget) {
      const [approvals] = await pool.query(`
        SELECT approval.approver_role AS role, approval.decision, approval.comments,
          approval.budget_version AS version, approval.decided_at AS decidedAt,
          approver.full_name AS approverName
        FROM budget_approvals approval
        JOIN users approver ON approver.id = approval.decided_by
        WHERE approval.school_id = ? AND approval.budget_id = ?
        ORDER BY approval.budget_version, approval.decided_at`,
      [schoolId, recordId]);
      const [expenses] = await pool.query(`
        SELECT expense.expense_reference AS reference, expense.title, expense.status,
          expense.requested_amount AS requestedAmount, expense.approved_amount AS approvedAmount,
          expense.expense_date AS expenseDate, creator.full_name AS creatorName,
          approver.full_name AS approverName
        FROM budget_expenses expense
        JOIN users creator ON creator.id = expense.created_by
        LEFT JOIN users approver ON approver.id = expense.approved_by
        WHERE expense.school_id = ? AND expense.budget_id = ?
        ORDER BY expense.created_at, expense.id`,
      [schoolId, recordId]);
      const [documents] = await pool.query(`
        SELECT original_name AS originalName, mime_type AS mimeType, file_size AS fileSize
        FROM budget_documents WHERE school_id = ? AND budget_id = ?
        ORDER BY uploaded_at, id`,
      [schoolId, recordId]);
      const [sourceExpenses] = await pool.query(`
        SELECT source_expense.reference_number AS reference, source_expense.description,
          source_expense.expense_date AS expenseDate, source_expense.amount,
          source_expense.stock_transaction_id AS stockTransactionId
        FROM budget_source_expense_links source_link
        JOIN feeding_expenses source_expense
          ON source_expense.id = source_link.source_transaction_id
          AND source_expense.school_id = source_link.school_id
        WHERE source_link.school_id = ? AND source_link.budget_id = ?
          AND source_link.source_module = 'feeding'
        ORDER BY source_expense.expense_date, source_expense.id`,
      [schoolId, recordId]);
      const [financeExpenses] = await pool.query(`
        SELECT source_expense.id, source_expense.category, source_expense.description,
          source_expense.spent_at::date AS expenseDate, source_expense.amount
        FROM budget_finance_expense_links source_link
        JOIN expenses source_expense
          ON source_expense.id = source_link.source_expense_id
          AND source_expense.school_id = source_link.school_id
        WHERE source_link.school_id = ? AND source_link.budget_id = ?
        ORDER BY source_expense.spent_at, source_expense.id`,
      [schoolId, recordId]);
      fields = [
        ['Finance category', record.finance_category],
        ['Academic year / term', `${record.academic_year} / ${record.academic_term || '—'}`],
        ['Financial year', record.financial_year || 'Not assigned'],
        ['Department', record.department || '—'],
        ['Duration', record.duration],
        ['Period', `${dateOnly(record.start_date)} to ${dateOnly(record.end_date)}`],
        ['Planned amount', `${record.planned_amount} RWF`],
        ['Approved amount', `${record.approved_amount} RWF`],
        ['Funding source', record.funding_source],
        ['Status', record.status],
        ['Description', record.description || '—'],
        ['Created by', record.creator_name],
        ['Created at', record.created_at],
        ['Last updated', record.updated_at],
      ];
      sections = [
        { title: 'Approval history', rows: approvals.map((approval) => [
          `Version ${approval.version}`, approval.role, approval.approverName, approval.decision,
          approval.decidedAt, approval.comments || 'No comments',
        ]) },
        { title: 'Budget-linked expenses', rows: expenses.map((expense) => [
          expense.reference, expense.title, expense.status, `Requested ${expense.requestedAmount} RWF`,
          `Approved ${expense.approvedAmount} RWF`, `Date ${expense.expenseDate}`,
          `Created by ${expense.creatorName}`, `Approved by ${expense.approverName || 'Not approved'}`,
        ]) },
        { title: 'Feeding source expenses', rows: sourceExpenses.map((expense) => [
          expense.reference || 'Feeding source', expense.description, expense.expenseDate,
          `${expense.amount} RWF`, expense.stockTransactionId ? `Stock movement ${expense.stockTransactionId}` : 'No stock movement',
        ]) },
        { title: 'General finance source expenses', rows: financeExpenses.map((expense) => [
          `FIN-EXP-${expense.id}`, expense.category, expense.description,
          expense.expenseDate, `${expense.amount} RWF`,
        ]) },
        { title: 'Supporting document references', rows: documents.map((document) => [
          document.originalName, document.mimeType, `${document.fileSize} bytes`,
        ]) },
      ];
    } else if (isRevision) {
      const [approvals] = await pool.query(`
        SELECT approval.approver_role AS role, approval.decision, approval.comments,
          approval.decided_at AS decidedAt, approver.full_name AS approverName
        FROM budget_revision_approvals approval
        JOIN users approver ON approver.id = approval.decided_by
        WHERE approval.school_id = ? AND approval.revision_id = ?
        ORDER BY approval.decided_at, approval.id`,
      [schoolId, recordId]);
      const [documents] = await pool.query(`
        SELECT original_name AS originalName, mime_type AS mimeType, file_size AS fileSize
        FROM budget_documents WHERE school_id = ? AND revision_id = ?
        ORDER BY uploaded_at, id`,
      [schoolId, recordId]);
      fields = [
        ['Revision reference', referenceNumber],
        ['Budget reference', record.budget_reference],
        ['Base budget version', record.base_version],
        ['Finance category', record.finance_category],
        ['Academic year / term', `${record.academic_year} / ${record.academic_term || '—'}`],
        ['Current title and planned amount', `${record.current_title} · ${record.current_planned_amount} RWF`],
        ['Proposed title and planned amount', `${record.proposed_title} · ${record.proposed_planned_amount} RWF`],
        ['Proposed period', `${dateOnly(record.proposed_start_date)} to ${dateOnly(record.proposed_end_date)}`],
        ['Funding available', `${record.available_funding} RWF`],
        ['Actual collected income', `${record.actual_income} RWF`],
        ['Other allocations', `${record.existing_allocations} RWF`],
        ['Allocation percent / warning threshold', `${record.allocation_percent}% / ${record.threshold_percent}%`],
        ['Contingency confirmed', record.warning_confirmed ? 'Yes' : 'No'],
        ['Status', record.status],
        ['Revision reason', record.reason],
        ['Proposed description', record.proposed_description || '—'],
        ['Requested by', record.requester_name],
        ['Requested at', record.created_at],
        ['Decision completed at', record.decided_at || 'Pending'],
      ];
      sections = [
        { title: 'Revision approval history', rows: approvals.map((approval) => [
          approval.role, approval.approverName, approval.decision,
          approval.decidedAt, approval.comments || 'No comments',
        ]) },
        { title: 'Supporting document references', rows: documents.map((document) => [
          document.originalName, document.mimeType, `${document.fileSize} bytes`,
        ]) },
      ];
    } else if (isPayment) {
      fields = [
        ['Payment reference', record.payment_reference],
        ['Expense reference', record.expense_reference],
        ['Budget reference', record.budget_reference],
        ['Expense title', record.expense_title],
        ['Finance category', record.finance_category],
        ['Academic year / term', `${record.academic_year} / ${record.academic_term || '—'}`],
        ['Amount paid', `${record.amount} RWF`],
        ['Payment method', record.payment_method],
        ['Paid at', record.paid_at],
        ['Recorded by', record.payer_name],
        ['Payment status', record.reversed_at ? 'Reversed' : 'Recorded'],
        ['Reversal reason', record.reversal_reason || '—'],
        ['Reversed at', record.reversed_at || '—'],
        ['Reversed by', record.reversed_by || '—'],
      ];
      sections = [];
    } else {
      const [approvals] = await pool.query(`
        SELECT approval.decision, approval.comments, approval.decided_at AS decidedAt,
          approver.full_name AS approverName
        FROM budget_expense_approvals approval
        JOIN users approver ON approver.id = approval.decided_by
        WHERE approval.school_id = ? AND approval.expense_id = ?
        ORDER BY approval.decided_at`,
      [schoolId, recordId]);
      const [payments] = await pool.query(`
        SELECT payment.payment_reference AS reference, payment.amount,
          payment.payment_method AS method, payment.paid_at AS paidAt,
          payer.full_name AS paidBy, reversal.reason AS reversalReason,
          reversal.reversed_at AS reversedAt
        FROM budget_expense_payments payment
        JOIN users payer ON payer.id = payment.paid_by
        LEFT JOIN budget_payment_reversals reversal
          ON reversal.payment_id = payment.id AND reversal.school_id = payment.school_id
        WHERE payment.school_id = ? AND payment.expense_id = ?
        ORDER BY payment.paid_at, payment.id`,
      [schoolId, recordId]);
      const [documents] = await pool.query(`
        SELECT original_name AS originalName, mime_type AS mimeType, file_size AS fileSize
        FROM budget_documents WHERE school_id = ? AND expense_id = ?
        ORDER BY uploaded_at, id`,
      [schoolId, recordId]);
      fields = [
        ['Budget reference', record.budget_reference],
        ['Finance category', record.finance_category],
        ['Academic year / term', `${record.academic_year} / ${record.academic_term || '—'}`],
        ['Department', record.department || '—'],
        ['Expense title', record.title],
        ['Expense date', String(record.expense_date).slice(0, 10)],
        ['Supplier or beneficiary', record.supplier_or_beneficiary || '—'],
        ['Requested amount', `${record.requested_amount} RWF`],
        ['Approved amount', `${record.approved_amount} RWF`],
        ['Status', record.status],
        ['Description', record.description || '—'],
        ['Created by', record.creator_name],
        ['Approved by', record.approver_name || 'Not approved'],
        ['Created at', record.created_at],
        ['Last updated', record.updated_at],
      ];
      sections = [
        { title: 'Approval history', rows: approvals.map((approval) => [
          approval.approverName, approval.decision, approval.decidedAt, approval.comments || 'No comments',
        ]) },
        { title: 'Payment history', rows: payments.map((payment) => [
          payment.reference, `${payment.amount} RWF`, payment.method, payment.paidAt,
          `Recorded by ${payment.paidBy}`,
          payment.reversedAt ? `Reversed ${payment.reversedAt}: ${payment.reversalReason}` : 'Not reversed',
        ]) },
        { title: 'Supporting document references', rows: documents.map((document) => [
          document.originalName, document.mimeType, `${document.fileSize} bytes`,
        ]) },
      ];
    }
    const verificationUrl = new URL(
      `/api/budget-management/verify/${encodeURIComponent(referenceNumber)}`,
      publicApiUrl,
    ).toString();
    const verificationQr = await QRCode.toBuffer(verificationUrl, {
      type: 'png', errorCorrectionLevel: 'M', margin: 1, width: 160,
    });
    const pdf = await generateOfficialPdf({
      school: record,
      title: isBudget
        ? 'School Budget Record'
        : isPayment ? 'School Expense Payment Receipt' : isRevision ? 'School Budget Revision Record' : 'School Expense Record',
      referenceNumber, fields, sections, verificationUrl, verificationQr,
      generatedBy: `${generator.full_name} (${req.user.role})`,
    });
    await addAudit(pool, {
      schoolId,
      recordType: isBudget ? 'budget' : isPayment ? 'expense_payment' : isRevision ? 'budget_revision' : 'expense',
      recordId,
      recordReference: referenceNumber,
      action: 'official_pdf_generated',
      actor: req.user,
      next: { format: 'pdf', generatedBy: generator.full_name },
    });
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${referenceNumber.replace(/[^a-zA-Z0-9._-]/g, '_')}.pdf"`,
      'Content-Length': String(pdf.length),
      'Cache-Control': 'private, no-store',
    });
    return res.send(pdf);
  }

  router.get('/budgets/:id/document.pdf', authorize(...MANAGER_ROLES), (req, res) => downloadOfficialPdf('budget', req, res));
  router.get('/expenses/:id/document.pdf', authorize(...MANAGER_ROLES), (req, res) => downloadOfficialPdf('expense', req, res));
  router.get('/payments/:id/document.pdf', authorize(...MANAGER_ROLES), (req, res) => downloadOfficialPdf('payment', req, res));
  router.get('/revisions/:id/document.pdf', authorize(...MANAGER_ROLES), (req, res) => downloadOfficialPdf('revision', req, res));

  const uploadOneDocument = (req, res, next) => documentUpload.single('file')(req, res, (error) => {
    if (!error) return next();
    res.status(error.statusCode || 400).json({ error: error.message || 'Unable to upload document.' });
  });
  const attachDocument = (recordType) => async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) {
      if (req.file) await fs.promises.unlink(req.file.path).catch(() => {});
      return;
    }
    if (!req.file) return res.status(400).json({ error: 'Choose a document to upload.' });
    try {
      if (!await documentSignatureMatches(req.file.path, req.file.mimetype)) {
        await fs.promises.unlink(req.file.path);
        return res.status(400).json({ error: 'The uploaded file contents do not match its declared document type.' });
      }
      const recordId = positiveInteger(req.params.id);
      const relation = recordType === 'budget' ? 'budget_id' : recordType === 'expense' ? 'expense_id' : 'revision_id';
      const table = recordType === 'budget' ? 'school_budgets' : recordType === 'expense' ? 'budget_expenses' : 'budget_revisions';
      const referenceColumn = recordType === 'budget' ? 'budget_reference' : recordType === 'expense' ? 'expense_reference' : 'revision_number';
      const [[record]] = await pool.query(`
        SELECT record.id, ${recordType === 'revision'
          ? 'budget.budget_reference || \'-R\' || record.revision_number::text'
          : `record.${referenceColumn}`} AS reference
        FROM ${table} record
        ${recordType === 'revision' ? 'JOIN school_budgets budget ON budget.id = record.budget_id AND budget.school_id = record.school_id' : ''}
        WHERE record.id = ? AND record.school_id = ?`,
      [recordId, schoolId]);
      if (!record) {
        await fs.promises.unlink(req.file.path);
        return res.status(404).json({ error: `${recordType === 'budget' ? 'Budget' : recordType === 'expense' ? 'Expense' : 'Revision'} not found.` });
      }
      const storageKey = path.basename(req.file.filename, '.upload');
      const filePath = path.join(BUDGET_UPLOAD_DIRECTORY, `${storageKey}${DOCUMENT_TYPES[req.file.mimetype]}`);
      await fs.promises.rename(req.file.path, filePath);
      try {
        const [inserted] = await pool.query(`
          INSERT INTO budget_documents
            (school_id, ${relation}, storage_key, original_name, mime_type, file_size, uploaded_by)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          schoolId, recordId, storageKey, safeDocumentName(req.file.originalname),
          req.file.mimetype, req.file.size, positiveInteger(req.user.sub),
        ]);
        await addAudit(pool, {
          schoolId, recordType: `${recordType}_document`, recordId: inserted.insertId,
          recordReference: record.reference, action: 'document_uploaded', actor: req.user,
          next: { originalName: safeDocumentName(req.file.originalname), mimeType: req.file.mimetype, size: req.file.size },
        });
        return res.status(201).json({ id: inserted.insertId, message: 'Supporting document uploaded.' });
      } catch (error) {
        await fs.promises.unlink(filePath).catch(() => {});
        throw error;
      }
    } catch (error) {
      if (req.file && await fs.promises.stat(req.file.path).then(() => true).catch(() => false)) {
        await fs.promises.unlink(req.file.path).catch(() => {});
      }
      throw error;
    }
  };
  router.post('/budgets/:id/documents', authorize(...MANAGER_ROLES), uploadOneDocument, attachDocument('budget'));
  router.post('/expenses/:id/documents', authorize(...MANAGER_ROLES), uploadOneDocument, attachDocument('expense'));
  router.post('/revisions/:id/documents', authorize(...MANAGER_ROLES), uploadOneDocument, attachDocument('revision'));

  router.get('/documents/:id/download', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const documentId = positiveInteger(req.params.id);
    const [[document]] = await pool.query(`
      SELECT storage_key AS storageKey, original_name AS originalName, mime_type AS mimeType
      FROM budget_documents WHERE id = ? AND school_id = ?`,
    [documentId, schoolId]);
    if (!document) return res.status(404).json({ error: 'Supporting document not found.' });
    const extension = DOCUMENT_TYPES[document.mimeType];
    const filePath = path.resolve(BUDGET_UPLOAD_DIRECTORY, `${document.storageKey}${extension}`);
    if (path.dirname(filePath) !== path.resolve(BUDGET_UPLOAD_DIRECTORY)) {
      return res.status(400).json({ error: 'Invalid document storage reference.' });
    }
    res.download(filePath, document.originalName, (error) => {
      if (error && !res.headersSent) res.status(404).json({ error: 'Supporting document file is unavailable.' });
      else if (error) res.destroy(error);
    });
  });

  router.get('/verify/:reference', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const recordReference = String(req.params.reference || '').slice(0, 160);
    const [[budget]] = await pool.query(`
      SELECT budget_reference AS reference, version, status, updated_at AS updatedAt
      FROM school_budgets WHERE school_id = ? AND budget_reference = ?`,
    [schoolId, recordReference]);
    if (budget) return res.json({ type: 'budget', ...budget, verified: true });
    const [[expense]] = await pool.query(`
      SELECT expense_reference AS reference, status, updated_at AS updatedAt
      FROM budget_expenses WHERE school_id = ? AND expense_reference = ?`,
    [schoolId, recordReference]);
    if (expense) return res.json({ type: 'expense', ...expense, verified: true });
    const [[payment]] = await pool.query(`
      SELECT payment.payment_reference AS reference,
        CASE WHEN reversal.id IS NULL THEN 'recorded' ELSE 'reversed' END AS status,
        payment.paid_at AS updatedAt
      FROM budget_expense_payments payment
      LEFT JOIN budget_payment_reversals reversal
        ON reversal.school_id = payment.school_id AND reversal.payment_id = payment.id
      WHERE payment.school_id = ? AND payment.payment_reference = ?`,
    [schoolId, recordReference]);
    if (payment) return res.json({ type: 'payment', ...payment, verified: true });
    const [[revision]] = await pool.query(`
      SELECT budget.budget_reference || '-R' || revision.revision_number::text AS reference,
        revision.status, revision.revision_number AS version,
        revision.base_version AS baseVersion, revision.created_at AS updatedAt
      FROM budget_revisions revision
      JOIN school_budgets budget ON budget.id = revision.budget_id AND budget.school_id = revision.school_id
      WHERE revision.school_id = ?
        AND budget.budget_reference || '-R' || revision.revision_number::text = ?`,
    [schoolId, recordReference]);
    if (revision) return res.json({ type: 'budget_revision', ...revision, verified: true });
    res.status(404).json({ verified: false, error: 'No matching budget, expense, payment or revision record was found in this school.' });
  });

  router.post('/budgets/:id/document-event', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const budgetId = positiveInteger(req.params.id);
    const [[budget]] = await pool.query(
      'SELECT budget_reference AS reference FROM school_budgets WHERE id = ? AND school_id = ?',
      [budgetId, schoolId],
    );
    if (!budget) return res.status(404).json({ error: 'Budget not found.' });
    await addAudit(pool, {
      schoolId, recordType: 'budget', recordId: budgetId, recordReference: budget.reference,
      action: 'official_document_generated', actor: req.user,
      next: { format: 'printable-html', delivery: 'browser-print' },
    });
    res.json({ message: 'Document generation recorded.' });
  });

  router.post('/expenses/:id/document-event', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const expenseId = positiveInteger(req.params.id);
    const [[expense]] = await pool.query(
      'SELECT expense_reference AS reference FROM budget_expenses WHERE id = ? AND school_id = ?',
      [expenseId, schoolId],
    );
    if (!expense) return res.status(404).json({ error: 'Expense not found.' });
    await addAudit(pool, {
      schoolId, recordType: 'expense', recordId: expenseId, recordReference: expense.reference,
      action: 'official_document_generated', actor: req.user,
      next: { format: 'printable-html', delivery: 'browser-print' },
    });
    res.json({ message: 'Expense document generation recorded.' });
  });

  router.get('/audit', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const [events] = await pool.query(`
      SELECT event.id, event.record_type AS recordType, event.record_id AS recordId,
        event.record_reference AS reference, event.action,
        event.previous_values AS previousValues, event.new_values AS newValues,
        event.reason, event.actor_id AS actorId, actor.full_name AS actorName,
        event.actor_role AS actorRole, event.created_at AS createdAt
      FROM budget_audit_events event
      LEFT JOIN users actor
        ON actor.id = event.actor_id AND actor.school_id = event.school_id
      WHERE event.school_id = ?
      ORDER BY event.created_at DESC, event.id DESC LIMIT 500`, [schoolId]);
    res.json({ events });
  });

  return router;
}

module.exports = { createBudgetRouter, cents, signedCents, amountString, validDate };
