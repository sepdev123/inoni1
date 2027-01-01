const crypto = require('crypto');
const dns = require('node:dns').promises;
const express = require('express');
const { balanceQuery } = require('./academicYearFinance');
const { kitovuPost, kitovuCallbackUrl, kitovuTransactionStatus } = require('./kitovuProvider');

const PRODUCTS = {
  'school-fees': {
    label: 'School Fees',
    invoiceTable: 'invoices',
    paymentTable: 'fees',
  },
  'school-feeding': {
    label: 'School Feeding',
    invoiceTable: 'feeding_finance_invoices',
    paymentTable: 'feeding_finance_payments',
    classSettingsTable: 'feeding_finance_settings',
    studentSettingsTable: 'feeding_finance_student_settings',
  },
  transport: {
    label: 'Transport',
    invoiceTable: 'transport_finance_invoices',
    paymentTable: 'transport_finance_payments',
    classSettingsTable: 'transport_finance_class_settings',
    studentSettingsTable: 'transport_finance_student_settings',
  },
  'school-uniform': {
    label: 'School Uniform',
    invoiceTable: 'uniform_finance_invoices',
    paymentTable: 'uniform_finance_payments',
    classSettingsTable: 'uniform_finance_class_settings',
    studentSettingsTable: 'uniform_finance_student_settings',
  },
  'school-material': {
    label: 'School Material',
    invoiceTable: 'material_finance_invoices',
    paymentTable: 'material_finance_payments',
    classSettingsTable: 'material_finance_class_settings',
    studentSettingsTable: 'material_finance_student_settings',
  },
  'pocket-money': {
    label: 'Student Pocket Money',
  },
};
const SCHOOL_PAYMENT_CATEGORIES = Object.keys(PRODUCTS).filter((category) => category !== 'pocket-money');

function pocketMoneyAmount(value) {
  const amount = Number(value);
  return Number.isSafeInteger(amount) && amount > 0 && amount <= 100_000_000 ? amount : null;
}

function currentAcademicYear() {
  const now = new Date();
  const year = now.getFullYear() - (now.getMonth() < 6 ? 1 : 0);
  return `${year}/${year + 1}`;
}

async function getActiveAcademicYear(pool) {
  const [[year]] = await pool.query(`
    SELECT id, name, start_date::text AS start_date, end_date::text AS end_date
    FROM academic_years WHERE is_current = TRUE LIMIT 1`);
  if (year) return year;
  const name = currentAcademicYear();
  const start = Number(name.slice(0, 4));
  return { id: null, name, start_date: `${start}-07-01`, end_date: `${start + 1}-06-30` };
}

function normalizePhoneNumber(value) {
  const phone = String(value || '').trim().replace(/[\s()-]/g, '');
  if (/^0\d{9}$/.test(phone)) return `+250${phone.slice(1)}`;
  if (/^250\d{9}$/.test(phone)) return `+${phone}`;
  return /^\+[1-9]\d{8,14}$/.test(phone) ? phone : null;
}

function buildPaymentSmsMessage({ systemName = 'INONI', schoolName, studentName, amount, categoryLabel, reference }) {
  const schoolText = String(schoolName || 'School').trim();
  const studentText = studentName ? ` for ${studentName}` : '';
  return `${systemName} · ${schoolText}\nPayment received successfully: ${Number(amount).toLocaleString()} RWF${studentText}.\nCategory: ${categoryLabel}.\nReference: ${reference}.`;
}

function matchesSecret(candidate, expected) {
  if (typeof candidate !== 'string' || !expected) return false;
  const candidateBuffer = Buffer.from(candidate);
  const expectedBuffer = Buffer.from(expected);
  return candidateBuffer.length === expectedBuffer.length
    && crypto.timingSafeEqual(candidateBuffer, expectedBuffer);
}

function statusTokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function providerAmount(value) {
  const text = String(value ?? '').replace(/,/g, '');
  const match = text.match(/\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : null;
}

function providerCurrency(callback) {
  if (typeof callback.currencyCode === 'string') return callback.currencyCode.toUpperCase();
  const value = String(callback.value || '');
  return value.match(/\b[A-Z]{3}\b/)?.[0] || null;
}

function callbackObjects(payload) {
  const objects = [];
  const queue = [{ value: payload, depth: 0 }];
  const seen = new Set();
  while (queue.length) {
    const { value, depth } = queue.shift();
    if (!value || typeof value !== 'object' || Array.isArray(value) || seen.has(value)) continue;
    seen.add(value);
    objects.push(value);
    if (depth >= 4) continue;
    for (const key of ['data', 'payload', 'transaction', 'transactionData', 'result', 'callback']) {
      if (value[key] && typeof value[key] === 'object') queue.push({ value: value[key], depth: depth + 1 });
    }
  }
  return objects;
}

function callbackDetails(payload) {
  const objects = callbackObjects(payload);
  const firstValue = (keys) => {
    for (const object of objects) {
      for (const key of keys) {
        if (object[key] !== undefined && object[key] !== null && object[key] !== '') return object[key];
      }
    }
    return '';
  };
  const id = String(firstValue(['transactionId', 'transaction_id', 'providerTransactionId', 'provider_transaction_id', 'providerRefId', 'providerReference']) || '').trim();
  let mobilePaymentId = '';
  for (const object of objects) {
    const metadata = [object.requestMetadata, object.metadata];
    for (const item of metadata) {
      if (item && typeof item === 'object' && !Array.isArray(item) && item.mobilePaymentId) {
        mobilePaymentId = String(item.mobilePaymentId).trim();
        break;
      }
    }
    if (mobilePaymentId) break;
  }
  if (!mobilePaymentId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    mobilePaymentId = id;
  }
  const status = String(firstValue(['status', 'transactionStatus', 'transaction_status']) || '').trim();
  const value = firstValue(['value', 'amount']);
  const currencyCode = firstValue(['currencyCode', 'currency_code']);
  const description = firstValue(['description', 'message', 'detail']);
  return {
    providerTransactionId: id,
    metadataPaymentId: /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(mobilePaymentId)
      ? mobilePaymentId
      : '',
    status,
    value,
    currencyCode: typeof currencyCode === 'string' ? currencyCode : '',
    description: typeof description === 'string' ? description : '',
  };
}

function isUssdRequest(payload) {
  return Boolean(
    payload
    && typeof payload === 'object'
    && !Array.isArray(payload)
    && 'sessionId' in payload
    && 'serviceCode' in payload
    && 'phoneNumber' in payload
    && 'text' in payload,
  );
}

function providerErrorMessage(payload, depth = 0) {
  if (depth > 4 || !payload || typeof payload !== 'object') return '';
  const fields = ['description', 'errorMessage', 'error_description', 'message', 'detail', 'title', 'reason', 'error', 'errors'];
  for (const field of fields) {
    const value = payload[field];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (Array.isArray(value)) {
      const message = value.find((item) => typeof item === 'string' && item.trim());
      if (message) return message.trim();
    }
    const nestedMessage = providerErrorMessage(value, depth + 1);
    if (nestedMessage) return nestedMessage;
  }
  for (const value of Object.values(payload)) {
    const nestedMessage = providerErrorMessage(value, depth + 1);
    if (nestedMessage) return nestedMessage;
  }
  return '';
}

function pendingCheckoutResult(transaction, parentId) {
  if (parentId == null || transaction.parentId == null || Number(transaction.parentId) !== Number(parentId)) {
    return { error: 'A payment for this student and category is already in progress. Wait for the result or contact the school.' };
  }
  const needsReview = !transaction.providerAccepted
    && (Boolean(transaction.providerStatus)
      || Date.now() - new Date(transaction.initiatedAt).getTime() > 10 * 60 * 1000);
  return {
    transactionId: transaction.id,
    status: needsReview ? 'review_required' : 'pending',
    amount: Number(transaction.amount),
    category: transaction.category,
    description: needsReview
      ? (transaction.providerDescription || 'We could not confirm whether Africa’s Talking received this request. Ask the school to verify it with the provider before retrying.')
      : 'A payment request is already being processed. Approve it on your phone and wait for the status update.',
    providerAccepted: Boolean(transaction.providerAccepted),
  };
}

function createMobilePaymentRouter({ pool, requireAuth, authorize, runWithSchoolContext, sendNotificationToUser }) {
  const router = express.Router();

  async function withPublicSchool(schoolCode, callback) {
    const normalizedCode = String(schoolCode || '').trim().toUpperCase();
    if (!/^[A-Z0-9-]{1,40}$/.test(normalizedCode)) return { error: 'Enter a valid school code.', status: 400 };
    const [schools] = await runWithSchoolContext({ platformAdmin: true }, () => pool.query(`
      SELECT id, school_name AS schoolName, school_code AS schoolCode
      FROM schools
      WHERE school_code = ? AND status = 'active'
      LIMIT 1`,
      [normalizedCode]));
    if (!schools.length) return { error: 'This school is not available for online payments.', status: 404 };
    return runWithSchoolContext({ schoolId: Number(schools[0].id), authenticated: false }, () => callback(schools[0]));
  }

  async function withPublicStudent(studentNumber, schoolCode, callback) {
    const identifier = String(studentNumber || '').trim();
    if (!identifier || identifier.length > 120) return { error: 'Enter a valid student admission number.', status: 400 };
    const normalizedCode = String(schoolCode || '').trim().toUpperCase();
    if (normalizedCode && !/^[A-Z0-9-]{1,40}$/.test(normalizedCode)) {
      return { error: 'Enter a valid student admission number.', status: 400 };
    }
    const [matches] = await runWithSchoolContext({ platformAdmin: true }, () => pool.query(`
      SELECT student.id, student.full_name AS fullName,
        student.admission_number AS admissionNumber, student.class_name AS className,
        COALESCE(NULLIF(student.photo_key, ''), NULLIF(student_user.photo_key, '')) AS photoKey,
        school.id AS schoolId, school.school_name AS schoolName, school.school_code AS schoolCode,
        school.logo_url AS logoUrl, school.address, school.phone, school.email
      FROM students student
      JOIN schools school ON school.id = student.school_id
      LEFT JOIN users student_user ON student_user.id = student.user_id
      WHERE student.status = 'active' AND school.status = 'active'
        AND student.admission_number = ?
        AND (? = '' OR school.school_code = ?)
      ORDER BY school.id
      LIMIT 2`,
      [identifier, normalizedCode, normalizedCode]));
    if (!matches.length) return { error: 'No active student was found with that admission number.', status: 404 };
    if (matches.length > 1) {
      return { error: 'This admission number is used by more than one school. Open the school’s payment page or contact the school for help.', status: 409 };
    }
    const match = matches[0];
    const school = {
      id: Number(match.schoolId),
      schoolName: match.schoolName,
      schoolCode: match.schoolCode,
      logoUrl: match.logoUrl,
      address: match.address,
      phone: match.phone,
      email: match.email,
    };
    const student = {
      id: match.id,
      fullName: match.fullName,
      admissionNumber: match.admissionNumber,
      className: match.className,
      photoKey: match.photoKey,
    };
    return runWithSchoolContext({ schoolId: school.id, authenticated: false }, () => callback(school, student));
  }

  async function getLinkedStudent(parentId, schoolId, { studentId, studentNumber }) {
    const identifier = String(studentNumber || '').trim();
    const parsedStudentId = Number(studentId);
    const validStudentId = Number.isSafeInteger(parsedStudentId) && parsedStudentId > 0;
    if ((!validStudentId)
      && (!identifier || identifier.length > 120)) return null;
    const [students] = await pool.query(`
      SELECT student.id, student.full_name AS fullName,
        student.admission_number AS admissionNumber, student.class_name AS className
      FROM students student
      JOIN parent_students link ON link.student_id = student.id
      WHERE student.school_id = ? AND link.school_id = ? AND link.parent_id = ?
        AND student.status = 'active'
        AND ((CAST(? AS INTEGER) IS NOT NULL AND student.id = CAST(? AS INTEGER)) OR (? <> '' AND (
          student.admission_number = ? OR student.id::TEXT = ?
        )))
      ORDER BY student.id
      LIMIT 2`,
      [
        schoolId, schoolId, parentId,
        validStudentId ? parsedStudentId : null, validStudentId ? parsedStudentId : null,
        identifier, identifier, identifier,
      ]);
    return students.length === 1 ? students[0] : null;
  }

  async function getPocketMoneyBalance(student, schoolId) {
    const [[row]] = await pool.query(`
      SELECT COALESCE(SUM(CASE WHEN transaction_type = 'deposit' THEN amount ELSE -amount END), 0) AS balance
      FROM student_pocket_money_transactions
      WHERE school_id = ? AND student_id = ?`,
      [schoolId, student.id]);
    return Number(row?.balance || 0);
  }

  async function getProductBalance(student, schoolId, productKey) {
    const product = PRODUCTS[productKey];
    const year = await getActiveAcademicYear(pool);
    const { sql, values } = balanceQuery(productKey, year, schoolId);
    const [[balance]] = await pool.query(`${sql} AND student.id = ?`, [...values, student.id]);
    const expected = Number(balance?.expected || 0) + Number(balance?.openingUnpaid || 0);
    const paid = Number(balance?.paid || 0) + Number(balance?.openingCredit || 0);
    return {
      category: productKey,
      label: product.label,
      expected,
      paid,
      unpaid: Math.max(expected - paid, 0),
      credit: Math.max(paid - expected, 0),
      carriedUnpaid: Number(balance?.openingUnpaid || 0),
      futureUseFromPriorYear: Number(balance?.openingCredit || 0),
      academicYear: year.name,
      currency: 'RWF',
    };
  }

  async function initiateCheckout({
    res, schoolId, parentId, student, category, phoneNumber, amount,
    channel = 'web', ussdProvider = null, storageInvoiceId = null, documentOwnerId = null,
  }) {
    if (ussdProvider !== null && (channel !== 'ussd' || !['kitovu', 'africastalking'].includes(ussdProvider))) {
      return res.status(400).json({ error: 'Choose a valid USSD provider.' });
    }
    const apiKey = process.env.KITOVUPAY_API_KEY;
    let callbackUrl;
    try {
      callbackUrl = kitovuCallbackUrl();
    } catch (error) {
      return res.status(503).json({ error: 'KitovuPay callback security configuration is missing.' });
    }
    if (!apiKey || !process.env.KITOVUPAY_API_SECRET || !process.env.KITOVUPAY_GATEWAY_BASE_URL) {
      return res.status(503).json({ error: 'KitovuPay mobile payments are not configured. Contact the Headteacher.' });
    }
    try {
      const parsedCallbackUrl = new URL(callbackUrl);
      if (parsedCallbackUrl.protocol !== 'https:') throw new Error('HTTPS required');
    } catch {
      return res.status(503).json({ error: 'Configure a valid HTTPS KitovuPay callback URL.' });
    }

    const [pendingTransactions] = await pool.query(`
      SELECT id, parent_id AS parentId, category, amount, initiated_at AS initiatedAt,
        provider_status AS providerStatus, provider_description AS providerDescription,
        provider_transaction_id IS NOT NULL AS providerAccepted
      FROM mobile_payment_transactions
      WHERE school_id = ? AND student_id IS NOT DISTINCT FROM ? AND category = ?
        AND storage_invoice_id IS NOT DISTINCT FROM ? AND status = 'pending'
      AND (category <> 'private-files-upgrade' OR document_owner_id = ?)
      LIMIT 1`,
      [schoolId, student?.id ?? null, category, storageInvoiceId, documentOwnerId]);
    const respondWithExistingCheckout = async (transaction) => {
      if (parentId != null) {
        return res.status(409).json(pendingCheckoutResult(transaction, parentId));
      }
      if (transaction.parentId != null) {
        return res.status(409).json({
          error: 'A parent payment for this student and category is already in progress. Check its status or contact the school before retrying.',
        });
      }
      const statusToken = crypto.randomBytes(32).toString('hex');
      await pool.query(`
        UPDATE mobile_payment_transactions
        SET public_status_token_hash = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?::UUID AND school_id = ? AND parent_id IS NULL`,
        [statusTokenHash(statusToken), transaction.id, schoolId]);
      const needsReview = !transaction.providerAccepted
        && (Boolean(transaction.providerStatus)
          || Date.now() - new Date(transaction.initiatedAt).getTime() > 10 * 60 * 1000);
      return res.status(409).json({
        transactionId: transaction.id,
        status: needsReview ? 'review_required' : 'pending',
        amount: Number(transaction.amount),
        category: transaction.category,
        description: needsReview
          ? (transaction.providerDescription || 'We could not confirm whether Africa’s Talking received this request. Ask the school to verify it with the provider before retrying.')
          : 'A payment request is already in progress. This page will check its status; do not submit another payment.',
        providerAccepted: Boolean(transaction.providerAccepted),
        statusToken,
      });
    };
    if (pendingTransactions.length) {
      return respondWithExistingCheckout(pendingTransactions[0]);
    }

    const paymentId = crypto.randomUUID();
    const statusToken = parentId == null ? crypto.randomBytes(32).toString('hex') : null;
    const externalId = String(crypto.randomInt(100000, 1000000));
    const normalizedPhone = normalizePhoneNumber(phoneNumber);
    const localDigits = normalizedPhone ? normalizedPhone.replace(/\D/g, '').slice(-9) : '';
    const paymentRail = ['73', '74', '75', '76', '77'].includes(localDigits.slice(0, 2)) ? 'airtel' : 'mtn';
    const senderAccountNumber = paymentRail === 'airtel' ? localDigits : `250${localDigits}`;
    try {
      await pool.query(`
        INSERT INTO mobile_payment_transactions
          (id, school_id, parent_id, student_id, category, amount, currency,
           phone_number, status, public_status_token_hash, provider_external_id,
           ussd_provider, initiated_at, channel, storage_invoice_id, document_owner_id)
        VALUES (?::UUID, ?, ?, ?, ?, ?, 'RWF', ?, 'pending', ?, ?, ?, CURRENT_TIMESTAMP, ?, ?, ?)`,
        [paymentId, schoolId, parentId, student?.id ?? null, category, amount, phoneNumber,
          statusToken ? statusTokenHash(statusToken) : null, externalId, ussdProvider, channel, storageInvoiceId, documentOwnerId]);
    } catch (error) {
      if (error.code === '23505') {
        const [conflictingTransactions] = await pool.query(`
          SELECT id, parent_id AS parentId, category, amount, initiated_at AS initiatedAt,
            provider_status AS providerStatus, provider_description AS providerDescription,
            provider_transaction_id IS NOT NULL AS providerAccepted
          FROM mobile_payment_transactions
          WHERE school_id = ? AND student_id IS NOT DISTINCT FROM ? AND category = ?
            AND storage_invoice_id IS NOT DISTINCT FROM ? AND status = 'pending'
            AND (category <> 'private-files-upgrade' OR document_owner_id = ?)
          LIMIT 1`,
          [schoolId, student?.id ?? null, category, storageInvoiceId, documentOwnerId]);
        if (conflictingTransactions.length) return respondWithExistingCheckout(conflictingTransactions[0]);
        return res.status(409).json({ error: 'A payment for this student and category is already in progress. Check its status or contact the school before retrying.' });
      }
      throw error;
    }

    let providerResult;
    try {
      providerResult = await kitovuPost('/merchant-transaction/merchant/collection/mobile_money', {
        amount: Number(amount),
        payment_rail: paymentRail,
        sender_account_issuer: paymentRail,
        sender_account_name: 'Inoni payment',
        sender_account_number: senderAccountNumber,
        description: 'Inoni school payment',
        callbackUrl,
        externalId,
      });
    } catch (providerError) {
      const errorCode = providerError.cause?.code || providerError.code || 'unknown';
      const providerWasNotReached = ['ENOTFOUND', 'EAI_AGAIN'].includes(errorCode);
      const description = providerWasNotReached
        ? 'The server could not reach KitovuPay. No payment request was sent.'
        : 'KitovuPay could not confirm the request. Its result is unknown; check the transaction status before trying again.';
      console.error(`[Mobile payments] Checkout request ${paymentId} could not be confirmed (network code ${errorCode}): ${providerError.message}`);
      if (providerWasNotReached) {
        await pool.query(`
          UPDATE mobile_payment_transactions
          SET status = 'failed', provider_status = ?, provider_description = ?,
            completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?::UUID AND school_id = ? AND status = 'pending'
            AND provider_transaction_id IS NULL`,
          [`NETWORK ${errorCode}`, description, paymentId, schoolId]);
      }
      return res.status(502).json({
        transactionId: paymentId,
        status: providerWasNotReached ? 'failed' : 'pending',
        amount,
        currency: 'RWF',
        ...(statusToken ? { statusToken } : {}),
        ...(providerWasNotReached ? { description } : { error: description }),
      });
    }
    const response = {
      ok: providerResult.ok,
      status: providerResult.status,
      async text() { return providerResult.text; },
    };
    const responseBody = providerResult.text;
    const responseData = providerResult.data;
    if (!response.ok) {
      const rejected = response.status >= 400 && response.status < 500;
      const plainTextResponse = typeof responseData === 'string'
        ? responseData
        : responseData == null
          && responseBody.trim()
          && !/<(?:!doctype|html|head|body)\b/i.test(responseBody)
          ? responseBody
          : '';
      const providerReason = providerErrorMessage(responseData) || plainTextResponse;
      const safeProviderReason = providerReason
        ? providerReason
          .replaceAll(apiKey, '[redacted]')
          .replaceAll(callbackSecret, '[redacted]')
          .replaceAll(phoneNumber, '[redacted]')
          .replace(/[\r\n\t]+/g, ' ')
          .slice(0, 300)
        : '';
      const description = rejected
        ? `KitovuPay rejected the checkout request (HTTP ${response.status})${safeProviderReason ? `: ${safeProviderReason}` : '. Check the payment environment, API credentials, wallet, and request details.'}`
        : `KitovuPay returned HTTP ${response.status}; the payment result is unconfirmed. Contact the school before retrying.`;
      if (rejected) console.error(`[Mobile payments] Provider rejected checkout ${paymentId} (HTTP ${response.status})${safeProviderReason ? `: ${safeProviderReason}` : `; no provider error detail was returned (content-type ${response.headers.get('content-type') || 'unknown'}, ${responseBody.length} response characters).`}`);
      await pool.query(`
        UPDATE mobile_payment_transactions
        SET status = ?, provider_status = ?, provider_description = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?::UUID AND school_id = ?`,
        [rejected ? 'failed' : 'pending', `HTTP ${response.status}`, description, paymentId, schoolId]);
      return res.status(502).json(rejected
        ? { error: description }
        : { transactionId: paymentId, status: 'review_required', amount, currency: 'RWF', ...(statusToken ? { statusToken } : {}), description });
    }
    if (!responseData?.transactionId) {
      const description = `KitovuPay returned an invalid checkout response (HTTP ${response.status}). The payment result is unconfirmed; contact the school before retrying.`;
      console.error(`[Mobile payments] Invalid checkout response for ${paymentId}: HTTP ${response.status}, content-type ${response.headers.get('content-type') || 'unknown'}.`);
      await pool.query(`
        UPDATE mobile_payment_transactions
        SET provider_status = ?, provider_description = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?::UUID AND school_id = ? AND status = 'pending'`,
        [`HTTP ${response.status} invalid response`, description, paymentId, schoolId]);
      return res.status(502).json({
        transactionId: paymentId,
        status: 'review_required',
        amount,
        currency: 'RWF',
        ...(statusToken ? { statusToken } : {}),
        description,
      });
    }
    await pool.query(`
      UPDATE mobile_payment_transactions
      SET provider_transaction_id = ?, provider_status = ?, provider_description = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?::UUID AND school_id = ?`,
      [
        responseData.transactionId,
        String(responseData.status || 'Queued').slice(0, 60),
        String(responseData.description || 'Checkout request accepted.').slice(0, 500),
        paymentId, schoolId,
      ]);

    return res.status(202).json({
      transactionId: paymentId,
      status: 'pending',
      amount,
      currency: 'RWF',
      ...(statusToken ? { statusToken } : {}),
      message: 'Payment request sent. Approve it using the PIN prompt on your phone.',
    });
  }

  router.post('/public/balance', async (req, res) => {
    const category = req.body?.category;
    if (category && !SCHOOL_PAYMENT_CATEGORIES.includes(category)) return res.status(400).json({ error: 'Choose a valid school payment category.' });
    return withPublicStudent(req.body?.studentNumber, req.body?.schoolCode, async (school, student) => {
      const products = category ? [category] : SCHOOL_PAYMENT_CATEGORIES;
      const balances = await Promise.all(products.map((key) => getProductBalance(student, school.id, key)));
      return res.json({
        school: {
          schoolName: school.schoolName,
          schoolCode: school.schoolCode,
          logoUrl: school.logoUrl,
          address: school.address,
          phone: school.phone,
          email: school.email,
        },
        student: {
          fullName: student.fullName,
          admissionNumber: student.admissionNumber,
          className: student.className,
          photoKey: student.photoKey,
        },
        balances,
      });
    }).then((result) => {
      if (result?.error) return res.status(result.status).json({ error: result.error });
      return undefined;
    });
  });

  router.post('/public/pocket-money/balance', async (req, res) => withPublicStudent(
    req.body?.studentNumber,
    req.body?.schoolCode,
    async (school, student) => res.json({
      school: {
        schoolName: school.schoolName,
        schoolCode: school.schoolCode,
        logoUrl: school.logoUrl,
        address: school.address,
        phone: school.phone,
        email: school.email,
      },
      student,
      currency: 'RWF',
    }),
  ).then((result) => {
    if (result?.error) return res.status(result.status).json({ error: result.error });
    return undefined;
  }));

  router.post('/public/pocket-money/checkout', async (req, res) => {
    const phoneNumber = normalizePhoneNumber(req.body?.phoneNumber);
    const amount = pocketMoneyAmount(req.body?.amount);
    if (!phoneNumber) return res.status(400).json({ error: 'Enter a valid phone number with the Rwanda country code.' });
    if (!amount) return res.status(400).json({ error: 'Enter a positive whole amount up to 100,000,000 RWF.' });
    return withPublicStudent(req.body?.studentNumber, req.body?.schoolCode, async (school, student) =>
      initiateCheckout({
        res,
        schoolId: Number(school.id),
        parentId: null,
        student,
        category: 'pocket-money',
        phoneNumber,
        amount,
      }),
    ).then((result) => {
      if (result?.error) return res.status(result.status).json({ error: result.error });
      return undefined;
    });
  });

  router.post('/pocket-money/balance', requireAuth, authorize('parent'), async (req, res) => {
    const schoolId = Number(req.user.schoolId ?? req.user.school_id);
    if (!Number.isSafeInteger(schoolId) || schoolId < 1) {
      return res.status(403).json({ error: 'Your parent account must be assigned to a school before checking balances.' });
    }
    const student = await getLinkedStudent(req.user.sub, schoolId, {
      studentId: req.body?.studentId,
      studentNumber: req.body?.studentNumber,
    });
    if (!student) return res.status(404).json({ error: 'That active student is not linked to your parent account.' });
    return res.json({ student, balance: await getPocketMoneyBalance(student, schoolId), currency: 'RWF' });
  });

  router.post('/pocket-money/checkout', requireAuth, authorize('parent'), async (req, res) => {
    const schoolId = Number(req.user.schoolId ?? req.user.school_id);
    const phoneNumber = normalizePhoneNumber(req.body?.phoneNumber);
    const amount = pocketMoneyAmount(req.body?.amount);
    if (!Number.isSafeInteger(schoolId) || schoolId < 1) {
      return res.status(403).json({ error: 'Your parent account must be assigned to a school before making payments.' });
    }
    if (!phoneNumber) return res.status(400).json({ error: 'Enter a valid phone number with the Rwanda country code.' });
    if (!amount) return res.status(400).json({ error: 'Enter a positive whole amount up to 100,000,000 RWF.' });
    const student = await getLinkedStudent(req.user.sub, schoolId, { studentId: req.body?.studentId });
    if (!student) return res.status(404).json({ error: 'That active student is not linked to your parent account.' });
    return initiateCheckout({
      res,
      schoolId,
      parentId: Number(req.user.sub),
      student,
      category: 'pocket-money',
      phoneNumber,
      amount,
    });
  });

  router.post('/public/checkout', async (req, res) => {
    const category = req.body?.category;
    if (!Object.hasOwn(PRODUCTS, category)) return res.status(400).json({ error: 'Choose a valid school payment category.' });
    const phoneNumber = normalizePhoneNumber(req.body?.phoneNumber);
    const amount = pocketMoneyAmount(req.body?.amount);
    if (!phoneNumber) return res.status(400).json({ error: 'Enter a valid phone number with the Rwanda country code.' });
    if (!amount) return res.status(400).json({ error: 'Enter a positive whole payment amount up to 100,000,000 RWF.' });
    return withPublicStudent(req.body?.studentNumber, req.body?.schoolCode, async (school, student) => {
      return initiateCheckout({
        res,
        schoolId: Number(school.id),
        parentId: null,
        student,
        category,
        phoneNumber,
        amount,
      });
    }).then((result) => {
      if (result?.error) return res.status(result.status).json({ error: result.error });
      return undefined;
    });
  });

  router.post('/public/transactions/:id/status', async (req, res) => {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.id)) {
      return res.status(404).json({ error: 'Payment transaction not found.' });
    }
    const statusToken = String(req.body?.statusToken || '');
    if (!/^[0-9a-f]{64}$/i.test(statusToken)) return res.status(404).json({ error: 'Payment transaction not found.' });
    return withPublicSchool(req.body?.schoolCode, async (school) => {
      const [transactions] = await pool.query(`
        SELECT id, category, amount, currency, status, provider_description AS description,
          provider_status AS providerStatus, payment_reference AS reference,
          provider_external_id AS externalId,
          initiated_at AS initiatedAt, completed_at AS completedAt, updated_at AS updatedAt
        FROM mobile_payment_transactions
        WHERE id = ?::UUID AND school_id = ? AND parent_id IS NULL
          AND public_status_token_hash = ?`,
        [req.params.id, school.id, statusTokenHash(statusToken)]);
      if (!transactions.length) return res.status(404).json({ error: 'Payment transaction not found.' });
      const transaction = transactions[0];
      if (transaction.status === 'pending' && transaction.externalId
        && (!transaction.updatedAt || Date.now() - new Date(transaction.updatedAt).getTime() >= 15_000)) {
        let providerResult;
        try {
          providerResult = await kitovuTransactionStatus(transaction.externalId);
        } catch (error) {
          console.error(`[Mobile payments] Unable to refresh public payment status ${transaction.id}: ${error.message}`);
          return res.status(502).json({ error: 'Unable to verify this payment with KitovuPay. Contact the school before retrying.' });
        }
        if (!providerResult.ok) {
          return res.status(502).json({ error: 'Unable to verify this payment with KitovuPay. Contact the school before retrying.' });
        }
        const reconciledStatus = String(providerResult.data?.status || '').toUpperCase();
        if (['CANCELLED', 'CANCELED', 'REJECTED', 'DECLINED', 'FAILED', 'FAILURE'].includes(reconciledStatus)) {
          const description = String(providerResult.data?.description || providerResult.data?.message
            || 'KitovuPay rejected or cancelled the payment request. No receipt is available.').slice(0, 500);
          await pool.query(`
            UPDATE mobile_payment_transactions
            SET status = 'failed', provider_status = ?, provider_description = ?,
              completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP
            WHERE id = ?::UUID AND school_id = ? AND status = 'pending'`,
          [reconciledStatus, description, transaction.id, school.id]);
          transaction.status = 'failed';
          transaction.providerStatus = reconciledStatus;
          transaction.description = description;
        } else if (reconciledStatus) {
          const description = String(providerResult.data?.description || providerResult.data?.message || transaction.description || '').slice(0, 500);
          await pool.query(`
            UPDATE mobile_payment_transactions
            SET provider_status = ?, provider_description = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?::UUID AND school_id = ? AND status = 'pending'`,
          [reconciledStatus, description || null, transaction.id, school.id]);
          transaction.providerStatus = reconciledStatus;
          transaction.description = description;
          if (['APPROVED', 'SUCCESS', 'SUCCESSFUL', 'COMPLETED'].includes(reconciledStatus)) {
            try {
              const callbackResponse = await fetch(kitovuCallbackUrl(), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  externalId: transaction.externalId,
                  transactionId: transaction.externalId,
                  status: reconciledStatus,
                  amount: String(transaction.amount),
                  message: description || 'Payment completed successfully.',
                }),
                signal: AbortSignal.timeout(35_000),
              });
              if (!callbackResponse.ok) {
                throw new Error(`Payment callback returned HTTP ${callbackResponse.status}.`);
              }
              const callbackResult = await callbackResponse.json();
              if (!callbackResult?.received) {
                throw new Error('Payment callback did not acknowledge the transaction.');
              }
              const [refreshedTransactions] = await pool.query(`
                SELECT id, category, amount, currency, status, provider_description AS description,
                  provider_status AS providerStatus, payment_reference AS reference,
                  provider_external_id AS externalId,
                  initiated_at AS initiatedAt, completed_at AS completedAt, updated_at AS updatedAt
                FROM mobile_payment_transactions
                WHERE id = ?::UUID AND school_id = ? AND parent_id IS NULL
                  AND public_status_token_hash = ?`,
              [transaction.id, school.id, statusTokenHash(statusToken)]);
              if (!refreshedTransactions.length) {
                return res.status(404).json({ error: 'Payment transaction not found.' });
              }
              Object.assign(transaction, refreshedTransactions[0]);
            } catch (error) {
              console.error(`[Mobile payments] Unable to record approved KitovuPay payment ${transaction.id}: ${error.message}`);
              return res.status(502).json({
                error: 'KitovuPay approved this payment, but INONI could not record it yet. Contact the school before retrying.',
              });
            }
          }
        }
      }
      const currentProviderStatus = String(transaction.providerStatus || '').toUpperCase();
      if (transaction.status === 'pending'
        && ['CANCELLED', 'CANCELED', 'REJECTED', 'DECLINED', 'FAILED', 'FAILURE'].includes(currentProviderStatus)) {
        transaction.status = 'failed';
        transaction.description ||= 'KitovuPay rejected or cancelled the payment request. No receipt is available.';
      } else if (transaction.status === 'pending'
        && ['APPROVED', 'SUCCESS', 'SUCCESSFUL', 'COMPLETED'].includes(currentProviderStatus)) {
        transaction.status = 'review_required';
        transaction.description = 'KitovuPay reports that this payment completed, but the school has not recorded its receipt. Contact the school before retrying.';
      }
      if (transaction.status === 'pending'
        && new Date(transaction.initiatedAt).getTime() < Date.now() - 10 * 60 * 1000) {
        transaction.status = 'review_required';
        transaction.description ||= 'We could not confirm the payment result. Contact the school before retrying.';
      }
      const providerStatus = String(transaction.providerStatus || '').toUpperCase();
      if (['CANCELLED', 'CANCELED', 'REJECTED', 'DECLINED', 'FAILED', 'FAILURE'].includes(providerStatus)) {
        transaction.status = 'failed';
        transaction.description ||= 'The payment was cancelled or rejected. No receipt is available.';
      }
      transaction.transactionId = transaction.id;
      return res.json({ transaction });
    }).then((result) => {
      if (result?.error) return res.status(result.status).json({ error: result.error });
      return undefined;
    });
  });

  router.post('/public/receipts', async (req, res) => {
    const phoneNumber = normalizePhoneNumber(req.body?.phoneNumber);
    if (!phoneNumber) return res.status(400).json({ error: 'Enter a valid Rwanda mobile-money phone number.' });
    return withPublicStudent(req.body?.studentNumber, req.body?.schoolCode, async (school, student) => {
      const [transactions] = await pool.query(`
        SELECT id, category, amount, currency, status, phone_number AS phoneNumber,
          payment_reference AS reference, initiated_at AS initiatedAt,
          completed_at AS completedAt
        FROM mobile_payment_transactions
        WHERE school_id = ? AND student_id = ? AND parent_id IS NULL AND status = 'successful'
        ORDER BY COALESCE(completed_at, initiated_at) DESC`,
      [school.id, student.id]);
      const receipts = transactions
        .filter((transaction) => normalizePhoneNumber(transaction.phoneNumber) === phoneNumber)
        .map((transaction) => ({
          id: transaction.id,
          category: transaction.category,
          categoryLabel: PRODUCTS[transaction.category]?.label || transaction.category,
          amount: transaction.amount,
          currency: transaction.currency,
          reference: transaction.reference,
          paymentReference: transaction.reference,
          initiatedAt: transaction.initiatedAt,
          completedAt: transaction.completedAt,
          status: 'successful',
          transactionId: transaction.id,
        }));
      return res.json({
        school: {
          schoolName: school.schoolName,
          schoolCode: school.schoolCode,
          logoUrl: school.logoUrl,
          address: school.address,
          phone: school.phone,
          email: school.email,
        },
        student,
        receipts,
      });
    }).then((result) => {
      if (result?.error) return res.status(result.status).json({ error: result.error });
      return undefined;
    });
  });

  router.post('/balance', requireAuth, authorize('parent'), async (req, res) => {
    const schoolId = Number(req.user.schoolId ?? req.user.school_id);
    if (!Number.isSafeInteger(schoolId) || schoolId < 1) {
      return res.status(403).json({ error: 'Your parent account must be assigned to a school before checking balances.' });
    }
    const student = await getLinkedStudent(req.user.sub, schoolId, {
      studentId: req.body?.studentId,
      studentNumber: req.body?.studentNumber,
    });
    if (!student) return res.status(404).json({ error: 'That active student is not linked to your parent account.' });

    const requestedProduct = req.body?.category;
    if (requestedProduct && !SCHOOL_PAYMENT_CATEGORIES.includes(requestedProduct)) {
      return res.status(400).json({ error: 'Choose a valid school payment category.' });
    }
    const products = requestedProduct ? [requestedProduct] : SCHOOL_PAYMENT_CATEGORIES;
    const balances = await Promise.all(products.map((key) => getProductBalance(student, schoolId, key)));
    res.json({
      student: { id: student.id, fullName: student.fullName, admissionNumber: student.admissionNumber, className: student.className },
      balances,
    });
  });

  router.post('/checkout', requireAuth, authorize('parent'), async (req, res) => {
    const category = req.body?.category;
    if (!Object.hasOwn(PRODUCTS, category)) return res.status(400).json({ error: 'Choose a valid school payment category.' });
    const phoneNumber = normalizePhoneNumber(req.body?.phoneNumber);
    const amount = pocketMoneyAmount(req.body?.amount);
    if (!phoneNumber) return res.status(400).json({ error: 'Enter a valid phone number with the Rwanda country code.' });
    if (!amount) return res.status(400).json({ error: 'Enter a positive whole payment amount up to 100,000,000 RWF.' });

    const schoolId = Number(req.user.schoolId ?? req.user.school_id);
    if (!Number.isSafeInteger(schoolId) || schoolId < 1) {
      return res.status(403).json({ error: 'Your parent account must be assigned to a school before making payments.' });
    }
    const student = await getLinkedStudent(req.user.sub, schoolId, { studentId: req.body?.studentId });
    if (!student) return res.status(404).json({ error: 'That active student is not linked to your parent account.' });
    return initiateCheckout({
      res,
      schoolId,
      parentId: Number(req.user.sub),
      student,
      category,
      phoneNumber,
      amount,
    });
  });

  router.get('/transactions/:id', requireAuth, authorize('parent'), async (req, res) => {
    const schoolId = Number(req.user.schoolId ?? req.user.school_id);
    if (!Number.isSafeInteger(schoolId) || schoolId < 1) {
      return res.status(403).json({ error: 'Your parent account must be assigned to a school to view payment status.' });
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.id)) return res.status(404).json({ error: 'Payment transaction not found.' });
    const [transactions] = await pool.query(`
      SELECT id, category, amount, currency,
        CASE
          WHEN status = 'pending' AND provider_transaction_id IS NULL
            AND (provider_status IS NOT NULL
              OR initiated_at < CURRENT_TIMESTAMP - INTERVAL '10 minutes')
          THEN 'review_required'
          ELSE status
        END AS status,
        COALESCE(provider_description,
          CASE
            WHEN status = 'pending' AND provider_transaction_id IS NULL
              AND initiated_at < CURRENT_TIMESTAMP - INTERVAL '10 minutes'
            THEN 'We could not confirm whether Africa’s Talking received this request. Ask the school to verify it with the provider before retrying.'
          END
        ) AS description,
        provider_transaction_id IS NOT NULL AS providerAccepted,
        payment_reference AS reference, initiated_at AS initiatedAt, completed_at AS completedAt
      FROM mobile_payment_transactions
      WHERE id = NULLIF(?, '')::UUID AND school_id = ? AND parent_id = ?`,
      [req.params.id, schoolId, Number(req.user.sub)]);
    if (!transactions.length) return res.status(404).json({ error: 'Payment transaction not found.' });
    res.json({ transaction: transactions[0] });
  });

  router.post('/storage/checkout', requireAuth, authorize('school_admin'), async (req, res) => {
    if (!['school_admin', 'school_director'].includes(req.user.role)
      || req.user.storageAccess !== true
      || Number(req.user.storageSchoolId) !== Number(req.user.schoolId ?? req.user.school_id)) {
      return res.status(401).json({ error: 'Verify the storage access OTP before making a payment.' });
    }
    const schoolId = Number(req.user.schoolId ?? req.user.school_id);
    const invoiceId = Number(req.body?.invoiceId);
    const phoneNumber = normalizePhoneNumber(req.body?.phoneNumber);
    const amount = pocketMoneyAmount(req.body?.amount);
    if (!Number.isSafeInteger(schoolId) || schoolId < 1
      || !Number.isSafeInteger(invoiceId) || invoiceId < 1
      || !phoneNumber || !amount) {
      return res.status(400).json({ error: 'Enter a valid invoice, Rwanda mobile-money phone number, and whole payment amount.' });
    }
    const [[policy]] = await pool.query('SELECT is_active AS "isActive" FROM school_storage_policies WHERE school_id = ?', [schoolId]);
    if (!policy?.isActive) return res.status(403).json({ error: 'Storage Monitoring is not active for this school.' });
    const [[invoice]] = await pool.query(`SELECT id, amount_due AS "amountDue", amount_paid AS "amountPaid"
      FROM school_storage_invoices WHERE id = ? AND school_id = ?`, [invoiceId, schoolId]);
    if (!invoice) return res.status(404).json({ error: 'Storage invoice not found.' });
    const remaining = Math.max(0, Number(invoice.amountDue) - Number(invoice.amountPaid));
    if (amount > remaining) {
      return res.status(400).json({ error: `Payment exceeds the current balance of ${remaining.toLocaleString()} RWF.` });
    }
    return initiateCheckout({
      res,
      schoolId,
      parentId: Number(req.user.sub),
      student: null,
      category: 'storage',
      storageInvoiceId: invoiceId,
      phoneNumber,
      amount,
    });
  });

  router.get('/storage/transactions/:id', requireAuth, authorize('school_admin'), async (req, res) => {
    if (!['school_admin', 'school_director'].includes(req.user.role)
      || req.user.storageAccess !== true
      || Number(req.user.storageSchoolId) !== Number(req.user.schoolId ?? req.user.school_id)) {
      return res.status(401).json({ error: 'Verify the storage access OTP before viewing payment status.' });
    }
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(404).json({ error: 'Storage payment transaction not found.' });
    const schoolId = Number(req.user.schoolId ?? req.user.school_id);
    const [[transaction]] = await pool.query(`SELECT id, amount, currency, status,
        provider_description AS description, payment_reference AS reference,
        initiated_at AS "initiatedAt", completed_at AS "completedAt"
      FROM mobile_payment_transactions
      WHERE id = ?::UUID AND school_id = ? AND parent_id = ? AND category = 'storage'`,
      [req.params.id, schoolId, Number(req.user.sub)]);
    if (!transaction) return res.status(404).json({ error: 'Storage payment transaction not found.' });
    return res.json({ transaction });
  });

  router.post('/callback', async (req, res) => {
    const isKitovuCallback = Boolean(req.body?.externalId && req.body?.status);
    if (isKitovuCallback) {
      const kitovuCallback = req.body;
      const externalId = String(kitovuCallback.externalId);
      const callbackSecret = process.env.KITOVUPAY_CALLBACK_SECRET;
      if (!callbackSecret || callbackSecret.length < 32
        || !matchesSecret(String(req.query.token || ''), callbackSecret)) {
        return res.status(401).json({ error: 'Invalid KitovuPay callback token.' });
      }
      let providerStatus;
      try {
        providerStatus = await kitovuTransactionStatus(externalId);
      } catch (error) {
        console.error(`[Mobile payments] Unable to reconcile KitovuPay callback ${externalId}:`, error);
        return res.status(502).json({ error: 'KitovuPay transaction status could not be reconciled.' });
      }
      if (!providerStatus.ok) {
        return res.status(502).json({ error: 'KitovuPay transaction status is unavailable.' });
      }
      const reconciledStatus = String(providerStatus.data?.status || '').toUpperCase();
      if (!['PENDING', 'APPROVED', 'REJECTED', 'FAILED', 'CANCELLED', 'SUCCESS', 'SUCCESSFUL', 'COMPLETED']
        .includes(reconciledStatus)) {
        return res.status(400).json({ error: 'KitovuPay returned an unknown transaction status.' });
      }
      if (String(kitovuCallback.transactionId || '') &&
        providerStatus.data?.reference_id &&
        String(providerStatus.data.reference_id) !== String(kitovuCallback.transactionId)) {
        return res.status(400).json({ error: 'KitovuPay callback transaction identifier mismatch.' });
      }
      const callbackStatus = String(kitovuCallback.status || '').toUpperCase();
      const callbackIsSuccess = ['APPROVED', 'SUCCESS', 'SUCCESSFUL', 'COMPLETED'].includes(callbackStatus);
      const reconciledIsSuccess = ['APPROVED', 'SUCCESS', 'SUCCESSFUL', 'COMPLETED'].includes(reconciledStatus);
      const callbackIsFailure = ['REJECTED', 'FAILED', 'CANCELLED', 'CANCELED'].includes(callbackStatus);
      const reconciledIsFailure = ['REJECTED', 'FAILED', 'CANCELLED', 'CANCELED'].includes(reconciledStatus);
      if (callbackStatus && callbackIsSuccess !== reconciledIsSuccess
        || callbackStatus && callbackIsFailure !== reconciledIsFailure) {
        return res.status(400).json({ error: 'KitovuPay callback status mismatch.' });
      }
      const [matches] = await runWithSchoolContext({ platformAdmin: true }, () => pool.query(`
        SELECT id, school_id AS schoolId, parent_id AS parentId, category,
          document_owner_id AS documentOwnerId
        FROM mobile_payment_transactions
        WHERE provider_external_id = ?
        LIMIT 1`, [externalId]));
      if (!matches.length) return res.status(404).json({ error: 'Payment transaction not found.' });
      const payment = matches[0];
      req.body = {
        transactionId: kitovuCallback.transactionId,
        status: reconciledStatus,
        amount: kitovuCallback.amount,
        currencyCode: 'RWF',
        message: kitovuCallback.message,
        externalId,
      };
      req.kitovuPayment = payment;
    } else {
    const callbackSecret = process.env.AFRICASTALKING_CALLBACK_SECRET;
    if (!callbackSecret) return res.status(503).json({ error: 'Payment callback is not configured.' });
    if (!matchesSecret(req.query.token, callbackSecret)) return res.status(401).json({ error: 'Invalid callback token.' });
    }

    const callback = req.body || {};
    if (isUssdRequest(callback)) {
      console.error('[Mobile payments] Received a USSD session on the payment callback endpoint. Configure Africa\'s Talking USSD callback to POST /api/ussd (or /) with AFRICASTALKING_USSD_TOKEN; keep mobile checkout callbacks on /api/mobile-payments/callback.');
      return res.status(400).json({
        error: 'This is a USSD request, not a mobile payment callback. Set the Africa’s Talking USSD callback URL to /api/ussd with the USSD token.',
      });
    }
    const details = req.kitovuPayment
      ? {
        providerTransactionId: callback.transactionId || '',
        metadataPaymentId: '',
        status: callback.status,
        value: String(callback.amount ?? ''),
        currencyCode: 'RWF',
        description: callback.message,
      }
      : callbackDetails(callback);
    const providerTransactionId = details.providerTransactionId;
    const metadataPaymentId = details.metadataPaymentId;
    if (!providerTransactionId && !metadataPaymentId) {
      console.error(`[Mobile payments] Callback did not contain a recognized transaction identifier (content-type ${req.get('content-type') || 'unknown'}; body fields: ${Object.keys(callback).slice(0, 20).join(', ') || 'none'}).`);
      return res.status(400).json({ error: 'The callback does not identify a payment transaction.' });
    }

    const [matches] = req.kitovuPayment ? [ [req.kitovuPayment] ] : await runWithSchoolContext({ platformAdmin: true }, () => pool.query(`
      SELECT id, school_id AS schoolId, parent_id AS parentId, category,
        document_owner_id AS documentOwnerId
      FROM mobile_payment_transactions
      WHERE (? <> '' AND provider_transaction_id = ?)
        OR (? <> '' AND id = NULLIF(?, '')::UUID)
      LIMIT 1`,
      [providerTransactionId, providerTransactionId, metadataPaymentId, metadataPaymentId]));
    if (!matches.length) return res.status(404).json({ error: 'Payment transaction not found.' });
    const payment = matches[0];

    return runWithSchoolContext({
      schoolId: Number(payment.schoolId),
      userId: payment.category === 'private-files-upgrade'
        ? Number(payment.documentOwnerId)
        : payment.parentId == null ? null : Number(payment.parentId),
      authenticated: true,
      platformAdmin: ['storage', 'private-files-upgrade'].includes(payment.category),
    }, async () => {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const [rows] = await connection.query(`
          SELECT id, school_id AS schoolId, parent_id AS parentId, student_id AS studentId,
            storage_invoice_id AS "storageInvoiceId", category, amount, currency,
            phone_number AS phoneNumber, channel, status,
            document_owner_id AS "documentOwnerId"
          FROM mobile_payment_transactions
          WHERE id = NULLIF(?, '')::UUID AND school_id = ?
          FOR UPDATE`,
          [payment.id, payment.schoolId]);
        const transaction = rows[0];
        if (!transaction) {
          await connection.rollback();
          return res.status(404).json({ error: 'Payment transaction not found.' });
        }
        if (transaction.status === 'successful' || transaction.status === 'failed' || transaction.status === 'review_required') {
          await connection.commit();
          return res.status(200).json({ received: true });
        }

        const providerStatus = details.status.toLowerCase();
        if (!['approved', 'success', 'successful', 'completed', 'success'].includes(providerStatus)) {
          if (['failed', 'failure', 'rejected', 'cancelled', 'canceled', 'declined'].includes(providerStatus)) {
            await connection.query(`
              UPDATE mobile_payment_transactions
              SET status = 'failed', provider_status = ?, provider_description = ?,
                completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
              WHERE id = NULLIF(?, '')::UUID`,
              [details.status.slice(0, 60), String(details.description || 'Payment was not completed.').slice(0, 500), transaction.id]);
          }
          await connection.commit();
          return res.status(200).json({ received: true });
        }

        const paidAmount = providerAmount(details.value);
        const currency = details.currencyCode
          ? details.currencyCode.toUpperCase()
          : providerCurrency({ value: details.value });
        if (paidAmount == null || Math.round(paidAmount * 100) !== Math.round(Number(transaction.amount) * 100)
          || currency !== transaction.currency) {
          const message = 'Provider callback amount or currency did not match the checkout request.';
          console.error(`[Mobile payments] ${message} Transaction ${transaction.id}.`);
          await connection.query(`
            UPDATE mobile_payment_transactions
            SET status = 'review_required', provider_status = ?, provider_description = ?,
              completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
            WHERE id = NULLIF(?, '')::UUID`,
            [details.status.slice(0, 60), message, transaction.id]);
          await connection.commit();
          return res.status(200).json({ received: true, reviewRequired: true });
        }

        const product = PRODUCTS[transaction.category];
        if (!['storage', 'private-files-upgrade'].includes(transaction.category) && !product) {
          await connection.rollback();
          return res.status(500).json({ error: 'Payment category configuration is invalid.' });
        }
        const reference = `AT-${transaction.id}`;
        let depositRecipients = [];
        let depositMessage = '';
        let depositNotificationTitle = '';
        if (transaction.category === 'storage') {
          const [[invoice]] = await connection.query(`SELECT id, amount_due AS "amountDue",
              amount_paid AS "amountPaid"
            FROM school_storage_invoices
            WHERE id = ? AND school_id = ? FOR UPDATE`,
            [transaction.storageInvoiceId, transaction.schoolId]);
          const remaining = invoice ? Math.max(0, Number(invoice.amountDue) - Number(invoice.amountPaid)) : 0;
          if (!invoice || Number(transaction.amount) > remaining) {
            const message = invoice
              ? 'The storage invoice balance changed before payment confirmation.'
              : 'The storage invoice for this payment no longer exists.';
            await connection.query(`UPDATE mobile_payment_transactions
              SET status = 'review_required', provider_status = ?, provider_description = ?,
                completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
              WHERE id = ?::UUID`,
              [details.status.slice(0, 60), message, transaction.id]);
            await connection.commit();
            return res.status(200).json({ received: true, reviewRequired: true });
          }
          await connection.query(`INSERT INTO school_storage_payments
            (invoice_id, school_id, amount, payment_reference, recorded_by, mobile_payment_id)
            VALUES (?, ?, ?, ?, ?, ?::UUID)`,
            [invoice.id, transaction.schoolId, transaction.amount, reference, transaction.parentId, transaction.id]);
          await connection.query(`UPDATE school_storage_invoices
            SET amount_paid = amount_paid + ?,
                payment_status = CASE WHEN amount_paid + ? >= amount_due THEN 'paid' ELSE 'partial' END,
                paid_at = CURRENT_TIMESTAMP, updated_by = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND school_id = ?`,
            [transaction.amount, transaction.amount, transaction.parentId, invoice.id, transaction.schoolId]);
        } else if (transaction.category === 'private-files-upgrade') {
          const [[settings]] = await connection.query(`SELECT upgrade_upload_credits AS "uploadCredits",
            free_upload_limit AS "freeUploadLimit"
            FROM private_file_settings WHERE id = 1`);
          if (!settings || !transaction.documentOwnerId) {
            await connection.rollback();
            return res.status(500).json({ error: 'Private Files purchase configuration is invalid.' });
          }
          await connection.query(`INSERT INTO private_file_accounts (user_id, school_id, upload_allowance)
            VALUES (?, ?, ?) ON CONFLICT (user_id) DO NOTHING`,
            [transaction.documentOwnerId, transaction.schoolId, settings.freeUploadLimit]);
          const [event] = await connection.query(`INSERT INTO private_file_credit_events
            (user_id, school_id, event_type, upload_credits, amount_rwf, mobile_payment_id)
            VALUES (?, ?, 'purchase', ?, ?, ?::UUID)
            ON CONFLICT (mobile_payment_id) DO NOTHING RETURNING id`,
            [transaction.documentOwnerId, transaction.schoolId, settings.uploadCredits, transaction.amount, transaction.id]);
          if (event.affectedRows) {
            await connection.query(`UPDATE private_file_accounts
              SET upload_allowance = upload_allowance + ?,
                paid_upload_credits = paid_upload_credits + ?,
                updated_at = CURRENT_TIMESTAMP
              WHERE user_id = ?`,
              [settings.uploadCredits, settings.uploadCredits, transaction.documentOwnerId]);
          }
        } else if (transaction.category === 'pocket-money') {
          await connection.query(`
            INSERT INTO student_pocket_money_transactions
              (school_id, student_id, transaction_type, amount, payment_reference,
               mobile_payment_id, recorded_by, phone_number, channel, note)
            VALUES (?, ?, 'deposit', ?, ?, ?::UUID, ?, ?, ?, ?)`,
            [
              transaction.schoolId, transaction.studentId, transaction.amount,
              reference, transaction.id, transaction.parentId,
              transaction.phoneNumber, transaction.channel === 'ussd' ? 'ussd' : 'mobile_money',
              'Student pocket money top-up',
            ]);
          const [[wallet]] = await connection.query(`
            SELECT COALESCE(SUM(CASE WHEN transaction_type = 'deposit' THEN amount ELSE -amount END), 0) AS balance
            FROM student_pocket_money_transactions
            WHERE school_id = ? AND student_id = ?`,
            [transaction.schoolId, transaction.studentId]);
          const [[setting]] = await connection.query(`
            SELECT independence_mode FROM student_pocket_money_settings
            WHERE school_id = ? AND student_id = ?`,
            [transaction.schoolId, transaction.studentId]);
          const [[student]] = await connection.query(`
            SELECT full_name AS fullName FROM students
            WHERE id = ? AND school_id = ? LIMIT 1`,
            [transaction.studentId, transaction.schoolId]);
          const [parents] = await connection.query(`
            SELECT parent.id FROM parent_students link
            JOIN users parent ON parent.id = link.parent_id
            WHERE link.school_id = ? AND link.student_id = ?
              AND parent.role = 'parent' AND parent.is_active = TRUE`,
            [transaction.schoolId, transaction.studentId]);
          const remaining = Number(wallet.balance);
          const lowBalance = remaining < 500 && setting?.independence_mode === 'all';
          depositNotificationTitle = lowBalance ? 'Student pocket money balance is low' : 'Student pocket money received';
          depositMessage = lowBalance
            ? `Dear parent, ${Number(transaction.amount).toLocaleString()} RWF was added to ${student?.fullName || 'your child'}’s pocket money. ${Number(remaining).toLocaleString()} RWF remains for use at school. Thank you.`
            : `${Number(transaction.amount).toLocaleString()} RWF pocket money was received for ${student?.fullName || 'your child'}. Current balance: ${Number(remaining).toLocaleString()} RWF.`;
          depositRecipients = parents;
          for (const parent of parents) {
            await connection.query(
              "INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, 'in_app', ?, ?, CURRENT_TIMESTAMP)",
              [parent.id, depositNotificationTitle, depositMessage],
            );
          }
        } else if (transaction.category === 'school-fees') {
          await connection.query(`
            INSERT INTO ${product.paymentTable} (school_id, student_id, amount, reference)
            VALUES (?, ?, ?, ?)`,
            [transaction.schoolId, transaction.studentId, transaction.amount, reference]);
        } else {
          await connection.query(`
            INSERT INTO ${product.paymentTable}
              (school_id, student_id, amount, reference, recorded_by)
            VALUES (?, ?, ?, ?, ?)`,
            [transaction.schoolId, transaction.studentId, transaction.amount, reference, transaction.parentId]);
        }
        await connection.query(`
          UPDATE mobile_payment_transactions
          SET status = 'successful', provider_status = ?, provider_description = ?,
            payment_reference = ?, completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
          WHERE id = NULLIF(?, '')::UUID`,
          [
            details.status.slice(0, 60),
            String(details.description || 'Payment completed successfully.').slice(0, 500),
            reference, transaction.id,
          ]);
        await connection.commit();
        let schoolName = 'School';
        try {
          const [schoolRows] = await pool.query(
            'SELECT school_name AS schoolName FROM schools WHERE id = ? LIMIT 1',
            [transaction.schoolId],
          );
          schoolName = schoolRows[0]?.schoolName || 'School';
        } catch (schoolError) {
          console.error(`[FKAMS mobile payment] School name could not be loaded for transaction ${transaction.id}: ${schoolError.message}`);
        }
        if (depositRecipients.length && sendNotificationToUser) {
          const pocketSchoolLabel = `INONI · ${schoolName}`;
          const deliveries = await Promise.allSettled(depositRecipients.map((parent) => sendNotificationToUser({
            recipientId: parent.id,
            title: depositNotificationTitle,
            message: `${pocketSchoolLabel}\n${depositMessage}`,
            context: 'FKAMS student pocket money',
          })));
          deliveries.forEach((delivery) => {
            if (delivery.status === 'rejected') {
              console.error(`[FKAMS student pocket money] Deposit notification failed: ${delivery.reason?.message || 'Unknown error.'}`);
            }
          });
        }
        if (sendNotificationToUser && transaction.category !== 'pocket-money') {
          try {
            const recipientIds = new Set();
            if (transaction.parentId) recipientIds.add(Number(transaction.parentId));

            if (transaction.studentId) {
              const [studentParents] = await pool.query(`
                SELECT DISTINCT parent.id
                FROM parent_students link
                JOIN users parent ON parent.id = link.parent_id
                WHERE link.school_id = ? AND link.student_id = ?
                  AND parent.role = 'parent' AND parent.is_active = TRUE`,
              [transaction.schoolId, transaction.studentId]);
              studentParents.forEach((parent) => recipientIds.add(Number(parent.id)));
            }

            if (transaction.category === 'private-files-upgrade' && transaction.documentOwnerId) {
              recipientIds.add(Number(transaction.documentOwnerId));
            }

            const productLabel = transaction.category === 'private-files-upgrade'
              ? 'Private Files upload credits'
              : transaction.category === 'storage'
                ? 'School storage'
                : PRODUCTS[transaction.category]?.label || 'School payment';
            let student = null;
            if (transaction.studentId) {
              const [studentRows] = await pool.query(
                'SELECT full_name AS fullName FROM students WHERE id = ? AND school_id = ? LIMIT 1',
                [transaction.studentId, transaction.schoolId],
              );
              student = studentRows[0] || null;
            }
            const title = 'Payment received successfully';
            const paymentMessage = buildPaymentSmsMessage({
              systemName: 'INONI',
              schoolName,
              studentName: student?.fullName,
              amount: transaction.amount,
              categoryLabel: productLabel,
              reference,
            });

            for (const recipientId of recipientIds) {
              await pool.query(
                "INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, 'in_app', ?, ?, CURRENT_TIMESTAMP)",
                [recipientId, title, paymentMessage],
              );
              await sendNotificationToUser({
                recipientId,
                title,
                message: paymentMessage,
                context: 'FKAMS successful mobile payment',
              });
            }
          } catch (notificationError) {
            console.error(`[FKAMS mobile payment] Successful-payment notification failed for transaction ${transaction.id}: ${notificationError.message}`);
          }
        }
        res.status(200).json({ received: true });
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    });
  });

  router.getUssdBalance = getProductBalance;
  router.getUssdPocketMoneyBalance = getPocketMoneyBalance;
  router.startUssdCheckout = async (checkoutOptions) => {
    let result;
    const response = {
      status(statusCode) {
        result = { status: statusCode };
        return this;
      },
      json(body) {
        result = { ...result, body };
        return body;
      },
    };
    await initiateCheckout({ ...checkoutOptions, res: response });
    return result;
  };

  router.startPrivateFilesUpgrade = async ({ req, res, phoneNumber, amount, schoolId }) => {
    let resolvedSchoolId = Number(schoolId);
    if (!Number.isSafeInteger(resolvedSchoolId) || resolvedSchoolId < 1) {
      const [[school]] = await runWithSchoolContext({ platformAdmin: true }, () => pool.query(`SELECT id FROM schools
        WHERE school_code = 'DEFAULT' OR school_name = 'Forever King Academy'
        ORDER BY CASE WHEN school_code = 'DEFAULT' THEN 0 ELSE 1 END, id LIMIT 1`));
      resolvedSchoolId = Number(school?.id);
    }
    if (!Number.isSafeInteger(resolvedSchoolId) || resolvedSchoolId < 1) {
      return res.status(503).json({ error: 'A school must be configured before mobile payments can be started.' });
    }
    return initiateCheckout({
      res,
      schoolId: resolvedSchoolId,
      parentId: null,
      student: null,
      category: 'private-files-upgrade',
      documentOwnerId: Number(req.user.sub),
      phoneNumber,
      amount,
    });
  };

  return router;
}

module.exports = { buildPaymentSmsMessage, callbackDetails, createMobilePaymentRouter, isUssdRequest };
