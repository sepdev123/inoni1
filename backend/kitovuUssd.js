const crypto = require('node:crypto');
const { kitovuCallbackUrl } = require('./kitovuProvider');

function normalizePhoneNumber(value) {
  const phone = String(value || '').trim().replace(/[\s()-]/g, '');
  if (/^0\d{9}$/.test(phone)) return `+250${phone.slice(1)}`;
  if (/^250\d{9}$/.test(phone)) return `+${phone}`;
  return /^\+[1-9]\d{8,14}$/.test(phone) ? phone : null;
}

function matchesConfiguredValue(received, expected) {
  if (typeof received !== 'string' || !expected) return false;
  const left = Buffer.from(received);
  const right = Buffer.from(expected);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function matchesAuthorization(received, expected) {
  return matchesConfiguredValue(received, expected);
}

async function getSessionState({ pool, runWithSchoolContext, sessionId }) {
  const [rows] = await runWithSchoolContext({ platformAdmin: true }, () => pool.query(`
    SELECT state
    FROM kitovu_ussd_sessions
    WHERE session_id = ? AND expires_at > CURRENT_TIMESTAMP
    LIMIT 1`,
  [sessionId]));
  const state = rows?.[0]?.state;
  if (!state) return null;
  return typeof state === 'string' ? JSON.parse(state) : state;
}

async function saveSessionState({ pool, runWithSchoolContext, sessions, sessionId, msisdn, state }) {
  if (sessions) {
    sessions.set(sessionId, state);
    return;
  }
  await runWithSchoolContext({ platformAdmin: true }, () => pool.query(`
    INSERT INTO kitovu_ussd_sessions (session_id, msisdn, state, expires_at, updated_at)
    VALUES (?, ?, ?::JSONB, CURRENT_TIMESTAMP + INTERVAL '15 minutes', CURRENT_TIMESTAMP)
    ON CONFLICT (session_id) DO UPDATE SET
      msisdn = EXCLUDED.msisdn,
      state = EXCLUDED.state,
      expires_at = EXCLUDED.expires_at,
      updated_at = EXCLUDED.updated_at`,
  [sessionId, msisdn, JSON.stringify(state)]));
}

async function deleteSessionState({ pool, runWithSchoolContext, sessions, sessionId }) {
  if (sessions) {
    sessions.delete(sessionId);
    return;
  }
  await runWithSchoolContext({ platformAdmin: true }, () => pool.query(`
    DELETE FROM kitovu_ussd_sessions WHERE session_id = ?`,
  [sessionId]));
}

async function isKitovuUssdEnabled({ pool, runWithSchoolContext }) {
  const [rows] = await runWithSchoolContext({ platformAdmin: true }, () => pool.query(`
    SELECT setting_value AS value
    FROM platform_settings
    WHERE setting_key = 'kitovu_ussd_enabled'
    LIMIT 1`));
  const setting = rows?.[0];
  const value = typeof setting?.value === 'string' ? JSON.parse(setting.value) : setting?.value;
  return value === true;
}

function createKitovuUssdHandler({
  pool,
  runWithSchoolContext,
  payments,
  sessions = null,
  isEnabled = async () => true,
  getAuthorization = async () => process.env.KITOVUPAY_USSD_AUTH,
  getMerchantId = async () => null,
}) {
  return async function handleKitovuUssd(req, res) {
    res.type('application/json');

    let expectedAuth;
    try {
      expectedAuth = String(await getAuthorization() || '').trim();
    } catch {
      console.error('[KitovuPay USSD] Unable to load callback authorization configuration.');
      return res.status(503).json({
        message: 'KitovuPay USSD is not configured.',
        continueSession: false,
      });
    }
    if (!expectedAuth) {
      return res.status(503).json({
        message: 'KitovuPay USSD is not configured.',
        continueSession: false,
      });
    }
    if (!matchesConfiguredValue(req.get('authorization'), expectedAuth)) {
      return res.status(401).json({ message: 'Unauthorized.', continueSession: false });
    }

    const body = req.body || {};
    if (body.eventType === 'cleanup') {
      if (typeof body.sessionId === 'string') {
        await deleteSessionState({ pool, runWithSchoolContext, sessions, sessionId: body.sessionId });
      }
      return res.status(200).json({ continueSession: false });
    }

    if (['schoolId', 'studentNumber', 'term'].some((field) => Object.prototype.hasOwnProperty.call(body, field))) {
      try {
        if (!await isEnabled()) {
          return res.status(503).json({ valid: false, message: 'Kitovu student validation is disabled.' });
        }
        const merchantId = typeof body.schoolId === 'string' || typeof body.schoolId === 'number'
          ? String(body.schoolId).trim()
          : '';
        const studentNumber = typeof body.studentNumber === 'string' ? body.studentNumber.trim() : '';
        const term = normalizeAcademicTerm(body.term);
        if (!merchantId || !studentNumber || !body.term) {
          return res.status(400).json({
            valid: false,
            message: 'schoolId, studentNumber, and term are required.',
          });
        }
        if (!/^[A-Za-z0-9/-]{1,40}$/.test(studentNumber) || !term) {
          return res.status(400).json({
            valid: false,
            message: 'Enter a valid studentNumber and academic term (1, 2, or 3).',
          });
        }
        let configuredMerchantId;
        try {
          configuredMerchantId = String(await getMerchantId() || '').trim();
        } catch (error) {
          console.error(`[Kitovu student validation] Merchant ID unavailable: ${error.message}`);
          return res.status(503).json({
            valid: false,
            message: 'Kitovu Merchant ID is not configured.',
          });
        }
        let validationSchoolId = null;
        if (configuredMerchantId) {
          if (!matchesConfiguredValue(merchantId, configuredMerchantId)) return res.json({ valid: false });
        } else {
          const legacySchool = await resolveSchool({ pool, runWithSchoolContext, schoolId: merchantId });
          if (!legacySchool) return res.json({ valid: false });
          validationSchoolId = legacySchool.id;
        }
        let webhookUrl;
        try {
          webhookUrl = kitovuCallbackUrl();
          const parsedWebhookUrl = new URL(webhookUrl);
          if (parsedWebhookUrl.protocol !== 'https:' || parsedWebhookUrl.username || parsedWebhookUrl.password) {
            throw Object.assign(new Error('KitovuPay callback URL must use HTTPS without embedded credentials.'), {
              code: 'KITOVUPAY_CALLBACK_HTTPS_REQUIRED',
            });
          }
        } catch (error) {
          console.error(`[Kitovu student validation] Callback URL unavailable: ${error.code || 'invalid configuration'}`);
          return res.status(503).json({
            valid: false,
            message: 'Payment confirmation webhook is not configured for HTTPS.',
          });
        }
        const student = await resolveKitovuValidationStudent({
          pool,
          runWithSchoolContext,
          schoolId: validationSchoolId,
          studentNumber,
        });
        if (!student) return res.json({ valid: false });

        return res.json({
          valid: true,
          student: {
            studentNumber: student.admissionNumber,
            fullName: student.fullName,
            class: student.className,
            schoolName: student.schoolName,
            term: term.replace('TERM_', ''),
            status: normalizeStudentStatus(student.status),
          },
          webhookUrl,
        });
      } catch (error) {
        console.error(`[Kitovu student validation] Request failed: ${error.message}`);
        return res.status(503).json({
          valid: false,
          message: 'Unable to validate this student right now.',
        });
      }
    }

    const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
    const msisdn = typeof body.msisdn === 'string' ? body.msisdn.trim() : '';
    const input = typeof body.input === 'string' ? body.input.trim() : '';
    if (!sessionId || sessionId.length > 128) {
      return res.status(400).json({ message: 'Invalid USSD session.', continueSession: false });
    }

    const phoneNumber = normalizePhoneNumber(msisdn);
    if (!phoneNumber) {
      return res.json({ message: 'A valid MTN phone number is required.', continueSession: false });
    }

    try {
      if (!await isEnabled()) {
        return res.status(503).json({
          message: 'School payments are temporarily unavailable.',
          continueSession: false,
        });
      }
      let state = sessions
        ? sessions.get(sessionId)
        : await getSessionState({ pool, runWithSchoolContext, sessionId });
      if (body.isNewSession || !state) {
        state = { step: 'school', phoneNumber };
        await saveSessionState({ pool, runWithSchoolContext, sessions, sessionId, msisdn, state });
        return res.json({
          message: 'Enter the School ID (e.g. NPS000001):',
          continueSession: true,
        });
      }

      if (state.phoneNumber !== phoneNumber) {
        await deleteSessionState({ pool, runWithSchoolContext, sessions, sessionId });
        return res.json({
          message: 'This USSD session is not valid. Please dial again.',
          continueSession: false,
        });
      }

      if (state.step === 'school') {
        const school = await resolveSchool({ pool, runWithSchoolContext, schoolId: input });
        if (!school) {
          return res.json({
            message: 'Enter a valid School ID (e.g. NPS000001):',
            continueSession: true,
          });
        }
        state.school = school;
        state.step = 'admission';
        await saveSessionState({ pool, runWithSchoolContext, sessions, sessionId, msisdn, state });
        return res.json({
          message: `${school.name}\nEnter the student admission number:`,
          continueSession: true,
        });
      }

      if (state.step === 'admission') {
        if (!/^[A-Za-z0-9/-]{1,40}$/.test(input)) {
          return res.json({ message: 'Enter a valid student admission number:', continueSession: true });
        }
        const student = await resolveStudent({
          pool,
          runWithSchoolContext,
          schoolId: state.school.id,
          admissionNumber: input,
          callerPhone: phoneNumber,
        });
        if (!student) {
          return res.json({
            message: 'The student could not be found in this school. Enter a valid admission number:',
            continueSession: true,
          });
        }
        state.student = {
          id: student.id,
          schoolId: student.schoolId,
          fullName: student.fullName,
          admissionNumber: student.admissionNumber,
          className: student.className,
          schoolName: student.schoolName,
          status: student.status,
          canViewBalance: student.canViewBalance,
        };
        state.step = 'term';
        await saveSessionState({ pool, runWithSchoolContext, sessions, sessionId, msisdn, state });
        return res.json({
          message: `${student.fullName}\nEnter academic term (1, 2, or 3):`,
          continueSession: true,
        });
      }

      if (state.step === 'term') {
        const term = normalizeAcademicTerm(input);
        if (!term) {
          return res.json({
            message: 'Enter academic term (1, 2, or 3):',
            continueSession: true,
          });
        }
        let balance = null;
        if (state.student.canViewBalance) {
          balance = await runWithSchoolContext(
            { schoolId: Number(state.student.schoolId), authenticated: false },
            () => payments.getUssdBalance(state.student, Number(state.student.schoolId), 'school-fees'),
          );
        }
        state.term = term;
        state.step = 'confirm';
        await saveSessionState({ pool, runWithSchoolContext, sessions, sessionId, msisdn, state });
        const balanceMessage = balance
          ? `Unpaid school fees: ${money(balance.unpaid)} RWF\nFuture credit: ${money(balance.credit)} RWF`
          : 'Balance is available to registered parent/guardian phone numbers only.';
        return res.json({
          valid: true,
          student: {
            'student admition': state.student.admissionNumber,
            'student Name': state.student.fullName,
            admissionNumber: state.student.admissionNumber,
            studentName: state.student.fullName,
            class: state.student.className,
            schoolName: state.student.schoolName,
            term: term.replace('TERM_', ''),
            academicTerm: term,
            status: normalizeStudentStatus(state.student.status),
          },
          unpaidAmount: balance ? Number(balance.unpaid || 0) : null,
          currency: 'RWF',
          message: `${state.student.fullName}\nAdmission: ${state.student.admissionNumber}\nClass: ${state.student.className || 'Not set'}\nTerm: ${term.replace('TERM_', '')}\n${balanceMessage}\n1. Continue payment\n0. Exit`,
          continueSession: true,
        });
      }

      if (state.step === 'confirm') {
        if (input === '1') {
          state.step = 'amount';
          await saveSessionState({ pool, runWithSchoolContext, sessions, sessionId, msisdn, state });
          return res.json({
            message: `Enter amount to pay in RWF (maximum 100,000,000):`,
            continueSession: true,
          });
        }
        if (input === '0') {
          await deleteSessionState({ pool, runWithSchoolContext, sessions, sessionId });
          return res.json({ message: 'Thank you.', continueSession: false });
        }
        return res.json({
          message: `1. Continue payment\n0. Exit`,
          continueSession: true,
        });
      }

      if (state.step === 'amount') {
        const amount = Number(input);
        if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100_000_000) {
          return res.json({ message: 'Enter a whole amount from 1 to 100,000,000 RWF:', continueSession: true });
        }
        const checkout = await runWithSchoolContext(
          { schoolId: Number(state.student.schoolId), authenticated: false },
          () => payments.startUssdCheckout({
            schoolId: Number(state.student.schoolId),
            parentId: null,
            student: state.student,
            category: 'school-fees',
            phoneNumber: state.phoneNumber,
            amount,
            channel: 'ussd',
            ussdProvider: 'kitovu',
          }),
        );
        await deleteSessionState({ pool, runWithSchoolContext, sessions, sessionId });
        if (checkout?.status === 202) {
          return res.json({
            message: `${money(amount)} RWF school fees payment requested. Approve the prompt on this phone.`,
            continueSession: false,
          });
        }
        if (checkout?.status === 409) {
          return res.json({
            message: checkout.body?.description || 'A payment is already being processed. Try again later.',
            continueSession: false,
          });
        }
        return res.json({
          message: checkout?.body?.error || checkout?.body?.description || 'Payment could not be started. Please try again later.',
          continueSession: false,
        });
      }

      await deleteSessionState({ pool, runWithSchoolContext, sessions, sessionId });
      return res.json({ message: 'The session is no longer valid. Dial again.', continueSession: false });
    } catch (error) {
      console.error(`[Kitovu USSD] Request failed: ${error.message}`);
      await deleteSessionState({ pool, runWithSchoolContext, sessions, sessionId });
      return res.json({
        message: 'The service could not complete your request. Please try again later.',
        continueSession: false,
      });
    }
  };
}

function normalizeAcademicTerm(value) {
  const term = String(value || '').trim().toUpperCase();
  if (term === '1' || term === 'TERM_1') return 'TERM_1';
  if (term === '2' || term === 'TERM_2') return 'TERM_2';
  if (term === '3' || term === 'TERM_3') return 'TERM_3';
  return null;
}

async function resolveSchool({ pool, runWithSchoolContext, schoolId }) {
  const identifier = String(schoolId || '').trim().toUpperCase();
  if (!identifier) return null;
  const numericId = /^\d+$/.test(identifier) ? Number(identifier) : null;
  const [rows] = await runWithSchoolContext({ platformAdmin: true }, () => pool.query(`
    SELECT id, public_school_id AS "publicSchoolId", school_name AS name
    FROM schools
    WHERE status = 'active'
      AND (UPPER(public_school_id) = ? OR (?::INTEGER IS NOT NULL AND id = ?))
    LIMIT 1`,
  [identifier, numericId, numericId]));
  const school = rows?.[0];
  if (!school) return null;
  return { id: Number(school.id), publicSchoolId: school.publicSchoolId, name: school.name };
}

function normalizeStudentStatus(value) {
  const status = String(value || '').trim().toUpperCase();
  if (status === 'ACTIVE') return 'ACTIVE';
  if (status === 'GRADUATED') return 'GRADUATED';
  if (status === 'SUSPENDED' || status === 'INACTIVE') return 'SUSPENDED';
  return status || 'SUSPENDED';
}

async function resolveKitovuValidationStudent({ pool, runWithSchoolContext, schoolId, studentNumber }) {
  if (schoolId != null) {
    const [students] = await runWithSchoolContext({ platformAdmin: true }, () => pool.query(`
      SELECT student.admission_number AS admissionNumber,
        student.full_name AS fullName, student.class_name AS className,
        student.status, school.school_name AS schoolName
      FROM students student
      JOIN schools school ON school.id = student.school_id
      WHERE student.school_id = ? AND school.status = 'active'
        AND student.admission_number = ?
      LIMIT 1`,
    [schoolId, studentNumber]));
    return students?.[0] || null;
  }

  const [students] = await runWithSchoolContext({ platformAdmin: true }, () => pool.query(`
    SELECT student.admission_number AS admissionNumber,
      student.full_name AS fullName, student.class_name AS className,
      student.status, school.school_name AS schoolName
    FROM students student
    JOIN schools school ON school.id = student.school_id
    WHERE school.status = 'active'
      AND student.admission_number = ?
    ORDER BY school.id
    LIMIT 2`,
  [studentNumber]));
  return students?.length === 1 ? students[0] : null;
}

async function resolveStudent({ pool, runWithSchoolContext, schoolId, admissionNumber, callerPhone }) {
  const [students] = await runWithSchoolContext({ platformAdmin: true }, () => pool.query(`
    SELECT student.id, student.school_id AS schoolId,
      student.admission_number AS admissionNumber, student.full_name AS fullName,
      student.class_name AS className, student.parent_phone AS parentPhone,
      student.status, school.school_name AS schoolName
    FROM students student
    JOIN schools school ON school.id = student.school_id
    WHERE student.school_id = ? AND student.status = 'active' AND school.status = 'active'
      AND student.admission_number = ?
    ORDER BY school.id LIMIT 2`,
  [schoolId, admissionNumber]));
  if (!students?.length || students.length !== 1) return null;
  const student = students[0];
  const registeredPhones = new Set();
  const studentParentPhone = normalizePhoneNumber(student.parentPhone);
  if (studentParentPhone) registeredPhones.add(studentParentPhone);

  const [guardians] = await runWithSchoolContext(
    { schoolId: Number(student.schoolId), authenticated: false },
    () => pool.query(`
      SELECT DISTINCT parent.phone AS phone
      FROM parent_students link
      JOIN users parent ON parent.id = link.parent_id
      WHERE link.school_id = ? AND link.student_id = ?
        AND parent.role = 'parent' AND parent.is_active = TRUE`,
    [student.schoolId, student.id]),
  );
  for (const guardian of guardians || []) {
    const guardianPhone = normalizePhoneNumber(guardian.phone);
    if (guardianPhone) registeredPhones.add(guardianPhone);
  }
  const canViewBalance = Boolean(callerPhone && registeredPhones.has(callerPhone));
  return {
    id: student.id,
    schoolId: student.schoolId,
    fullName: student.fullName,
    admissionNumber: student.admissionNumber,
    className: student.className,
    schoolName: student.schoolName,
    status: student.status,
    canViewBalance,
  };
}

function money(value) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Number(value || 0));
}

module.exports = {
  createKitovuUssdHandler,
  isKitovuUssdEnabled,
  normalizePhoneNumber,
  normalizeAcademicTerm,
  matchesAuthorization,
};
