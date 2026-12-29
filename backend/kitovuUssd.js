const crypto = require('node:crypto');

function normalizePhoneNumber(value) {
  const phone = String(value || '').trim().replace(/[\s()-]/g, '');
  if (/^0\d{9}$/.test(phone)) return `+250${phone.slice(1)}`;
  if (/^250\d{9}$/.test(phone)) return `+${phone}`;
  return /^\+[1-9]\d{8,14}$/.test(phone) ? phone : null;
}

function matchesAuthorization(received, expected) {
  if (typeof received !== 'string' || !expected) return false;
  const left = Buffer.from(received);
  const right = Buffer.from(expected);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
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
    if (!matchesAuthorization(req.get('authorization'), expectedAuth)) {
      return res.status(401).json({ message: 'Unauthorized.', continueSession: false });
    }

    const body = req.body || {};
    if (body.eventType === 'cleanup') {
      if (typeof body.sessionId === 'string') {
        await deleteSessionState({ pool, runWithSchoolContext, sessions, sessionId: body.sessionId });
      }
      return res.status(200).json({ continueSession: false });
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
        state = { step: 'admission', phoneNumber };
        await saveSessionState({ pool, runWithSchoolContext, sessions, sessionId, msisdn, state });
        return res.json({
          message: 'Enter the student admission number:',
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

      if (state.step === 'admission') {
        if (!/^[A-Za-z0-9/-]{1,40}$/.test(input)) {
          return res.json({ message: 'Enter a valid student admission number:', continueSession: true });
        }
        const student = await resolveStudent({
          pool,
          runWithSchoolContext,
          admissionNumber: input,
          callerPhone: phoneNumber,
        });
        if (!student) {
          await deleteSessionState({ pool, runWithSchoolContext, sessions, sessionId });
          return res.json({
            message: 'The student could not be found. Check the admission number or contact the school.',
            continueSession: false,
          });
        }
        let balance = null;
        if (student.canViewBalance) {
          balance = await runWithSchoolContext(
            { schoolId: Number(student.schoolId), authenticated: false },
            () => payments.getUssdBalance(student, Number(student.schoolId), 'school-fees'),
          );
        }
        state.student = {
          id: student.id,
          schoolId: student.schoolId,
          fullName: student.fullName,
        };
        state.step = 'confirm';
        await saveSessionState({ pool, runWithSchoolContext, sessions, sessionId, msisdn, state });
        const balanceMessage = balance
          ? `Unpaid school fees: ${money(balance.unpaid)} RWF\nFuture credit: ${money(balance.credit)} RWF`
          : 'Balance is available to registered parent/guardian phone numbers only.';
        return res.json({
          message: `${student.fullName}\n${balanceMessage}\n1. Continue payment\n0. Exit`,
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

async function resolveStudent({ pool, runWithSchoolContext, admissionNumber, callerPhone }) {
  const [students] = await runWithSchoolContext({ platformAdmin: true }, () => pool.query(`
    SELECT student.id, student.school_id AS schoolId,
      student.full_name AS fullName, student.parent_phone AS parentPhone
    FROM students student
    JOIN schools school ON school.id = student.school_id
    WHERE student.status = 'active' AND school.status = 'active'
      AND student.admission_number = ?
    ORDER BY school.id LIMIT 2`,
  [admissionNumber]));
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
  matchesAuthorization,
};
