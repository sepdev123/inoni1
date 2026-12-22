const crypto = require('node:crypto');

const PAYMENT_PRODUCTS = [
  ['school-fees', 'School fees', 'Amafaranga y’ishuri'],
  ['school-feeding', 'Feeding', 'Amafunguro'],
  ['transport', 'Transport', 'Ubwikorezi'],
  ['school-uniform', 'Uniform', 'Imyenda y’ishuri'],
  ['school-material', 'School materials', 'Ibikoresho by’ishuri'],
  ['pocket-money', 'Student pocket money', 'Amafaranga yo kwifashisha'],
];

const PAYMENT_TABLES = {
  'school-fees': 'fees',
  'school-feeding': 'feeding_finance_payments',
  transport: 'transport_finance_payments',
  'school-uniform': 'uniform_finance_payments',
  'school-material': 'material_finance_payments',
  'pocket-money': 'student_pocket_money_transactions',
};

const PERMISSION_TYPES = {
  '1': ['Illness', 'Illness', 'uburwayi'],
  '2': ['Wedding', 'Wedding', 'ubukwe'],
  '3': ['Visit', 'Visiting', 'uruzinduko'],
};

function normalizePhoneNumber(value) {
  const phone = String(value || '').trim().replace(/[\s()-]/g, '');
  if (/^0\d{9}$/.test(phone)) return `+250${phone.slice(1)}`;
  if (/^250\d{9}$/.test(phone)) return `+${phone}`;
  return /^\+[1-9]\d{8,14}$/.test(phone) ? phone : null;
}

function formatResponse(text, isFinal = false) {
  const prefix = isFinal ? 'END ' : 'CON ';
  const content = String(text || '').replace(/\r/g, '');
  let response = prefix;
  for (const character of content) {
    if (Buffer.byteLength(response + character, 'utf8') > 182) break;
    response += character;
  }
  return response;
}

function requestText(value) {
  if (typeof value !== 'string' || value.length > 512 || !/^[\p{L}\p{N}*+()\-\/ .]*$/u.test(value)) return null;
  const segments = value ? value.split('*') : [];
  return segments.every((segment) => segment.length <= 80) ? segments : null;
}

function normalizeServiceCode(value) {
  return String(value || '').trim().replace(/#+$/, '');
}

function createUssdHandler({ pool, runWithSchoolContext, payments, sendNotificationToUser }) {
  return async function handleUssd(req, res) {
    res.type('text/plain; charset=utf-8');

    const token = String(process.env.AFRICASTALKING_USSD_TOKEN || '').trim();
    const requestToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const tokenBuffer = Buffer.from(token);
    const requestTokenBuffer = Buffer.from(requestToken);
    const validToken = tokenBuffer.length >= 32
      && requestTokenBuffer.length === tokenBuffer.length
      && crypto.timingSafeEqual(tokenBuffer, requestTokenBuffer);
    if (!validToken) {
      const reason = tokenBuffer.length < 32
        ? 'server token is missing or shorter than 32 characters'
        : requestTokenBuffer.length === 0
          ? 'callback URL is missing its token query parameter'
          : 'callback URL token does not match the configured server token';
      console.error(`[FKAMS USSD] Rejected callback: ${reason}. Token value was not logged; verify the Africa's Talking callback URL uses ?token=<AFRICASTALKING_USSD_TOKEN>.`);
      return res.send(formatResponse('This service is unavailable. Please contact the school.', true));
    }

    const serviceCode = String(req.body?.serviceCode || '').trim();
    const sessionId = req.body?.sessionId;
    if (typeof sessionId !== 'string' || !sessionId.trim() || sessionId.length > 128) {
      return res.send(formatResponse('A valid USSD session is required.', true));
    }
    const expectedServiceCode = String(process.env.AFRICASTALKING_USSD_SERVICE_CODE || '').trim();
    if (!expectedServiceCode) {
      console.error('[FKAMS USSD] Rejected callback: AFRICASTALKING_USSD_SERVICE_CODE is not configured.');
      return res.send(formatResponse('This USSD service is not configured. Please contact the school.', true));
    }
    if (!normalizeServiceCode(serviceCode)
      || normalizeServiceCode(serviceCode) !== normalizeServiceCode(expectedServiceCode)) {
      console.error(`[FKAMS USSD] Rejected callback: service code mismatch (received ${JSON.stringify(serviceCode.slice(0, 80))}; configured ${JSON.stringify(expectedServiceCode.slice(0, 80))}).`);
      return res.send(formatResponse('This service code is not recognized.', true));
    }
    const segments = requestText(req.body?.text);
    if (segments === null) return res.send(formatResponse('Invalid input. Please dial again.', true));

    const callerPhone = normalizePhoneNumber(req.body?.phoneNumber);
    if (!callerPhone) return res.send(formatResponse('A valid phone number is required.', true));

    try {
      const language = segments[0];
      if (!language) {
        return res.send(formatResponse('Choose language / Hitamo ururimi:\n1. English\n2. Kinyarwanda'));
      }
      if (!['1', '2'].includes(language)) {
        return res.send(formatResponse('Choose 1 for English or 2 for Kinyarwanda.'));
      }
      const rw = language === '2';
      const label = (english, kinyarwanda) => rw ? kinyarwanda : english;
      const mainMenu = () => [
        label('1. Pay school', '1. Ishyura ishuri'),
        label('2. Student attendance', '2. Attendance y’umunyeshuri'),
        label('3. Permission', '3. Uruhushya'),
        label('4. Report', '4. Raporo'),
        label('5. Meetings', '5. Inama'),
        label('6. Homework', '6. Imikoro'),
      ].join('\n');
      if (segments.length === 1) return res.send(formatResponse(mainMenu()));

      const action = segments[1];
      if (action === '1') return handlePayment({ segments, callerPhone, rw, label, payments, pool, runWithSchoolContext, res });
      if (action === '2') return handleAttendance({ segments, rw, label, pool, runWithSchoolContext, res });
      if (action === '3') return handlePermission({ segments, callerPhone, rw, label, pool, runWithSchoolContext, res, sendNotificationToUser });
      if (action === '4') return handleReport({ segments, label, pool, runWithSchoolContext, res });
      if (action === '5') return handleMeetings({ segments, rw, label, pool, runWithSchoolContext, res });
      if (action === '6') return handleHomework({ segments, label, pool, runWithSchoolContext, res });
      return res.send(formatResponse(label('Invalid choice. Dial again.', 'Ihitamo si ryo. Ongera uhamagare.'), true));
    } catch (error) {
      console.error(`[FKAMS USSD] Request failed: ${error.message}`);
      return res.send(formatResponse('The service could not complete your request. Please try again later.', true));
    }
  };
}

async function findStudentByAdmission(pool, runWithSchoolContext, admissionNumber) {
  if (typeof admissionNumber !== 'string' || !/^[A-Za-z0-9/-]{1,40}$/.test(admissionNumber)) return null;
  const [students] = await runWithSchoolContext({ platformAdmin: true }, () => pool.query(`
    SELECT student.id, student.school_id AS schoolId, student.user_id AS userId,
      student.full_name AS fullName, student.admission_number AS admissionNumber,
      student.class_name AS className, student.attendance_score AS attendanceScore,
      school.school_name AS schoolName
    FROM students student
    JOIN schools school ON school.id = student.school_id
    WHERE student.status = 'active' AND school.status = 'active'
      AND student.admission_number = ?
    ORDER BY school.id LIMIT 2`,
  [admissionNumber]));
  return students;
}

async function resolveStudent({ admissionNumber, pool, runWithSchoolContext, label, res }) {
  if (!admissionNumber) {
    res.send(askAdmission(label));
    return null;
  }
  const students = await findStudentByAdmission(pool, runWithSchoolContext, admissionNumber);
  if (!students?.length) {
    res.send(formatResponse(label(
      'No active student was found with that admission number.',
      'Nta munyeshuri ukora wabonetse kuri iyo nimero imuranga.',
    ), true));
    return null;
  }
  if (students.length > 1) {
    res.send(formatResponse(label(
      'This admission number is used by more than one school. Contact the school for help.',
      'Iyo nimero ikoreshwa n’amashuri arenze rimwe. Baza ishuri rigufashe.',
    ), true));
    return null;
  }
  return students[0];
}

function askAdmission(label) {
  return `CON ${label('Enter the student admission number:', 'Andika nimero iranga umunyeshuri:')}`;
}

async function handlePayment({ segments, callerPhone, rw, label, payments, pool, runWithSchoolContext, res }) {
  const mode = segments[2];
  if (!mode) {
    return res.send(formatResponse([
      label('1. Make a payment', '1. Ishyura'),
      label('2. Payment history', '2. Amateka y’ubwishyu'),
    ].join('\n')));
  }
  if (mode === '2') {
    const student = await resolveStudent({ admissionNumber: segments[3], pool, runWithSchoolContext, label, res });
    if (!student) return undefined;
    return runWithSchoolContext({ schoolId: Number(student.schoolId), authenticated: false }, async () => {
      const unions = Object.entries(PAYMENT_TABLES).map(([category, table]) => category === 'pocket-money'
        ? `
      SELECT '${category}' AS category, amount, payment_reference AS reference, created_at AS paidAt
      FROM ${table} WHERE school_id = ? AND student_id = ? AND transaction_type = 'deposit'`
        : `
      SELECT '${category}' AS category, amount, reference, paid_at AS paidAt
      FROM ${table} WHERE school_id = ? AND student_id = ?`).join(' UNION ALL ');
      const [history] = await pool.query(`${unions} ORDER BY paidAt DESC LIMIT 3`,
        Object.keys(PAYMENT_TABLES).flatMap(() => [student.schoolId, student.id]));
      if (!history.length) return res.send(formatResponse(label('No payments found.', 'Nta bwishyu buraboneka.'), true));
      const lines = history.map((payment) => {
        const product = PAYMENT_PRODUCTS.find(([key]) => key === payment.category);
        return `${product?.[rw ? 2 : 1] || payment.category}: ${money(payment.amount)} RWF ${dateText(payment.paidAt)}`;
      });
      return res.send(formatResponse(`${student.fullName}\n${lines.join('\n')}`, true));
    });
  }
  if (mode !== '1') return res.send(formatResponse(label('Invalid choice.', 'Ihitamo si ryo.'), true));
  const categoryIndex = segments[3];
  if (!categoryIndex) {
    return res.send(formatResponse(PAYMENT_PRODUCTS.map(([, en, rwLabel], index) =>
      `${index + 1}. ${label(en, rwLabel)}`).join('\n')));
  }
  const product = PAYMENT_PRODUCTS[Number(categoryIndex) - 1];
  if (!product) return res.send(formatResponse(label('Invalid category.', 'Ubwoko si bwo.'), true));
  const student = await resolveStudent({ admissionNumber: segments[4], pool, runWithSchoolContext, label, res });
  if (!student) return undefined;
  return runWithSchoolContext({ schoolId: Number(student.schoolId), authenticated: false }, async () => {
    if (product[0] === 'pocket-money') {
      if (!segments[5]) {
        return res.send(formatResponse(label(
          'Enter the amount in RWF:',
          'Andika amafaranga ushaka kohereza muri RWF:',
        )));
      }
      const amount = Number(segments[5]);
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100_000_000) {
        return res.send(formatResponse(label(
          'Enter a whole amount from 1 to 100,000,000 RWF.',
          'Andika umubare wuzuye kuva kuri 1 kugeza kuri 100,000,000 RWF.',
        ), true));
      }
      const checkout = await payments.startUssdCheckout({
        schoolId: Number(student.schoolId),
        parentId: null,
        student,
        category: 'pocket-money',
        phoneNumber: callerPhone,
        amount,
        channel: 'ussd',
      });
      return sendCheckoutResponse({ checkout, amount, rw, label, res, pocketMoney: true });
    }
    const balance = await payments.getUssdBalance(student, Number(student.schoolId), product[0]);
    if (!segments[5]) {
      return res.send(formatResponse(label(
        `${product[1]} unpaid: ${money(balance.unpaid)} RWF. Future credit: ${money(balance.credit)} RWF. Enter amount to pay in RWF:`,
        `Ideni rya ${product[2]}: ${money(balance.unpaid)} RWF. Inguzanyo yo mu gihe kizaza: ${money(balance.credit)} RWF. Andika ayo wishyura muri RWF:`,
      )));
    }
    const amount = Number(segments[5]);
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100_000_000) {
      return res.send(formatResponse(label(
        'Enter a whole amount from 1 to 100,000,000 RWF.',
        'Andika umubare wuzuye kuva kuri 1 kugeza kuri 100,000,000 RWF.',
      )));
    }
    const checkout = await payments.startUssdCheckout({
      schoolId: Number(student.schoolId),
      parentId: null,
      student,
      category: product[0],
      phoneNumber: callerPhone,
      amount,
      channel: 'ussd',
    });
    return sendCheckoutResponse({ checkout, amount, rw, label, res, pocketMoney: false });
  });
}

function sendCheckoutResponse({ checkout, amount, rw, label, res, pocketMoney }) {
  const body = checkout?.body || {};
  if (checkout?.status === 202) {
    const amountText = `${money(body.amount || amount)} RWF`;
    return res.send(formatResponse(label(
      `${amountText} ${pocketMoney ? 'pocket money' : 'payment'} requested. Approve the prompt on this phone.`,
      `Ubusabe bwa ${amountText} bwoherejwe. Emeza ubutumwa kuri iyi telefoni.`,
    ), true));
  }
  if (checkout?.status === 409 && body.status === 'pending') {
    return res.send(formatResponse(body.description || label(
      'A payment is already being processed. Check its status before retrying.',
      'Ubwishyu burimo gukorwa. Reba uko buhagaze mbere yo kongera kugerageza.',
    ), true));
  }
  return res.send(formatResponse(body.error || body.description || label(
    'Payment could not be started. Contact the school before retrying.',
    'Kwishyura ntibyashobotse. Banza ubaze ishuri.',
  ), true));
}

async function handleAttendance({ segments, rw, label, pool, runWithSchoolContext, res }) {
  const option = segments[2];
  if (!option) return res.send(formatResponse([
    label('1. Check attendance and score', '1. Reba attendance n’amanota'),
    label('2. Seven-day history', '2. Attendance y’iminsi 7'),
    label('3. Today only', '3. Iby’uyu munsi'),
  ].join('\n')));
  if (!['1', '2', '3'].includes(option)) return res.send(formatResponse(label('Invalid choice.', 'Ihitamo si ryo.'), true));
  const student = await resolveStudent({ admissionNumber: segments[3], pool, runWithSchoolContext, label, res });
  if (!student) return undefined;
  return runWithSchoolContext({ schoolId: Number(student.schoolId), authenticated: false }, async () => {
    const [rows] = await pool.query(`
      SELECT to_char(attendance_date, 'DD Mon') AS date,
        status, score_deduction AS deduction, score_after AS score
      FROM attendance
      WHERE school_id = ? AND student_id = ?
        AND attendance_date ${option === '2' ? ">= CURRENT_DATE - INTERVAL '6 days'" : '= CURRENT_DATE'}
      ORDER BY attendance_date DESC LIMIT 7`,
    [student.schoolId, student.id]);
    if (!rows.length) {
      return res.send(formatResponse(label(
        `${student.fullName}: no attendance recorded. Score ${student.attendanceScore}/100.`,
        `${student.fullName}: attendance ntirandikwa. Amanota ${student.attendanceScore}/100.`,
      ), true));
    }
    const lines = rows.slice(0, option === '2' ? 4 : 1).map((row) =>
      `${row.date} ${attendanceStatus(row.status, rw)}${Number(row.deduction) ? ` -${row.deduction}` : ''}`);
    return res.send(formatResponse(`${student.fullName} ${student.attendanceScore}/100\n${lines.join('\n')}`, true));
  });
}

function attendanceStatus(status, rw) {
  const labels = {
    present: ['Present', 'Yaraje'],
    absent: ['Absent', 'Yabuze'],
    late: ['Late', 'Yakererewe'],
    excused: ['Excused', 'Yasabiye uruhushya'],
  };
  return (labels[status] || [status, status])[rw ? 1 : 0];
}

async function handlePermission({ segments, callerPhone, rw, label, pool, runWithSchoolContext, res, sendNotificationToUser }) {
  const mode = segments[2];
  if (!mode) return res.send(formatResponse([
    label('1. Request permission', '1. Saba uruhushya'),
    label('2. View permission status', '2. Reba uko uruhushya ruhagaze'),
  ].join('\n')));
  if (!['1', '2'].includes(mode)) return res.send(formatResponse(label('Invalid choice.', 'Ihitamo si ryo.'), true));
  const student = await resolveStudent({ admissionNumber: segments[3], pool, runWithSchoolContext, label, res });
  if (!student) return undefined;
  if (mode === '2') return runWithSchoolContext({ schoolId: Number(student.schoolId), authenticated: false }, async () => {
    const [requests] = await pool.query(`
      SELECT title, status, permission_start AS startsOn, permission_end AS endsOn
      FROM permission_requests
      WHERE student_id = ?
      ORDER BY created_at DESC LIMIT 2`,
    [student.id]);
    if (!requests.length) return res.send(formatResponse(label('No permission requests found.', 'Nta busabe bw’uruhushya buraboneka.'), true));
    const lines = requests.map((request) =>
      `${request.title}: ${request.status}${request.startsOn ? ` ${dateText(request.startsOn)}` : ''}${request.endsOn ? `-${dateText(request.endsOn)}` : ''}`);
    return res.send(formatResponse(lines.join('\n'), true));
  });
  const type = segments[4];
  if (!type) {
    return res.send(formatResponse([
      label('1. Illness', '1. Uburwayi'),
      label('2. Wedding', '2. Ubukwe'),
      label('3. Visiting', '3. Uruzinduko'),
    ].join('\n')));
  }
  const permission = PERMISSION_TYPES[type];
  if (!permission) return res.send(formatResponse(label('Invalid permission type.', 'Ubwoko bw’uruhushya si bwo.'), true));
  if (!segments[5]) {
    return res.send(formatResponse(label(
      `Confirm ${permission[1]} permission for ${student.fullName}?\n1. Yes\n2. No`,
      `Uremeza uruhushya rwa ${permission[2]} rwa ${student.fullName}?\n1. Yego\n2. Oya`,
    )));
  }
  if (segments[5] !== '1') return res.send(formatResponse(label('Request cancelled.', 'Ubusabe buhagaritswe.'), true));
  return runWithSchoolContext({ schoolId: Number(student.schoolId), authenticated: false }, async () => {
    const [[recent]] = await pool.query(`
      SELECT id FROM permission_requests
      WHERE requester_phone = ? AND student_id = ? AND title = ? AND status = 'pending'
        AND created_at > CURRENT_TIMESTAMP - INTERVAL '5 minutes'
      LIMIT 1`,
    [callerPhone, student.id, permission[0]]);
    if (!recent) {
      await pool.query(`
        INSERT INTO permission_requests
          (requester_id, requester_role, requester_phone, student_id, title, reason, qr_token)
        VALUES (NULL, 'ussd_guest', ?, ?, ?, ?, ?)`,
      [callerPhone, student.id, permission[0], permission[0], crypto.randomUUID()]);
      const message = `${student.fullName}: ${permission[0]} permission requested by USSD caller ${callerPhone}.`;
      await pool.query(`
        INSERT INTO notifications (recipient_id, channel, title, message, sent_at)
        SELECT id, 'in_app', 'Permission request submitted', ?, NOW()
        FROM users WHERE role IN ('school_admin', 'dos') AND is_active = TRUE AND school_id = ?`,
      [message, student.schoolId]);
      if (typeof sendNotificationToUser === 'function') {
        const [admins] = await pool.query(
          "SELECT id FROM users WHERE role IN ('school_admin', 'dos') AND is_active = TRUE AND school_id = ?",
          [student.schoolId],
        );
        void Promise.allSettled(admins.map((admin) => sendNotificationToUser({
          recipientId: admin.id,
          title: 'Permission request submitted',
          message,
          context: 'FKAMS USSD permission request',
        }))).then((results) => {
          results.filter((result) => result.status === 'rejected').forEach((result) => {
            console.error(`[FKAMS USSD permission notification] ${result.reason?.message || 'Message delivery failed.'}`);
          });
        });
      }
    }
    return res.send(formatResponse(label('Permission request sent to the school.', 'Ubusabe bwoherejwe ku ishuri.'), true));
  });
}

async function handleReport({ segments, label, pool, runWithSchoolContext, res }) {
  const student = await resolveStudent({ admissionNumber: segments[2], pool, runWithSchoolContext, label, res });
  if (!student) return undefined;
  const mode = segments[3];
  if (!mode) {
    return res.send(formatResponse([
      label('1. View by subject', '1. Reba hakurikijwe isomo'),
      label('2. View all marks', '2. Reba amanota yose'),
    ].join('\n')));
  }
  if (!['1', '2'].includes(mode)) return res.send(formatResponse(label('Invalid choice.', 'Ihitamo si ryo.'), true));
  return runWithSchoolContext({ schoolId: Number(student.schoolId), authenticated: false }, async () => {
  if (mode === '1' && !segments[4]) {
    const [subjects] = await pool.query(`
      SELECT DISTINCT subject.id, subject.name
      FROM grades grade
      JOIN subjects subject ON subject.id = grade.subject_id
      WHERE grade.student_id = ? AND subject.school_id = ?
      ORDER BY subject.name LIMIT 7`,
    [student.id, student.schoolId]);
    if (!subjects.length) return res.send(formatResponse(label('No report marks found.', 'Nta manota ya raporo aboneka.'), true));
    return res.send(formatResponse(subjects.map((subject, index) =>
      `${index + 1}. ${subject.name}`).join('\n')));
  }
  if (mode === '1') {
    const subjectIndex = Number(segments[4]);
    if (!Number.isInteger(subjectIndex) || subjectIndex < 1 || subjectIndex > 7) {
      return res.send(formatResponse(label('Invalid subject choice.', 'Ihitamo ry’isomo si ryo.'), true));
    }
    const [subjects] = await pool.query(`
      SELECT DISTINCT subject.id, subject.name
      FROM grades grade
      JOIN subjects subject ON subject.id = grade.subject_id
      WHERE grade.student_id = ? AND subject.school_id = ?
      ORDER BY subject.name LIMIT 7`,
    [student.id, student.schoolId]);
    const subject = subjects[subjectIndex - 1];
    if (!subject) return res.send(formatResponse(label('Invalid subject choice.', 'Ihitamo ry’isomo si ryo.'), true));
    const [marks] = await pool.query(`
      SELECT assessment_name AS assessment, score, max_score AS maxScore
      FROM grades
      WHERE student_id = ? AND subject_id = ?
      ORDER BY created_at DESC LIMIT 5`,
    [student.id, subject.id]);
    return res.send(formatResponse(`${subject.name}\n${marks.map((mark) =>
      `${mark.assessment} ${money(mark.score)}/${money(mark.maxScore)}`).join('\n')}`, true));
  }
  const [rows] = await pool.query(`
    SELECT subject.name AS subject, grade.assessment_name AS assessment,
      grade.score, grade.max_score AS maxScore
    FROM grades grade
    JOIN subjects subject ON subject.id = grade.subject_id
    WHERE grade.student_id = ? AND subject.school_id = ?
    ORDER BY subject.name, grade.created_at DESC LIMIT 12`,
  [student.id, student.schoolId]);
  if (!rows.length) return res.send(formatResponse(label('No report marks found.', 'Nta manota ya raporo aboneka.'), true));
  const lines = rows.map((row) => `${row.subject}: ${row.assessment} ${money(row.score)}/${money(row.maxScore)}`);
  return res.send(formatResponse(`${student.fullName}\n${lines.join('\n')}`, true));
  });
}

async function handleMeetings({ segments, label, pool, runWithSchoolContext, res }) {
  const mode = segments[2];
  if (!mode) return res.send(formatResponse([
    label('1. Upcoming meetings', '1. Inama zizaba'),
    label('2. Meeting history', '2. Amateka y’inama'),
  ].join('\n')));
  if (!['1', '2'].includes(mode)) return res.send(formatResponse(label('Invalid choice.', 'Ihitamo si ryo.'), true));
  const student = await resolveStudent({ admissionNumber: segments[3], pool, runWithSchoolContext, label, res });
  if (!student) return undefined;
  return runWithSchoolContext({ schoolId: Number(student.schoolId), authenticated: false }, async () => {
  const [rows] = await pool.query(`
    SELECT message.title, message.starts_at AS startsAt,
      message.ended_at AS endedAt, recipient.present_at AS presentAt
    FROM school_message_recipients recipient
    JOIN school_messages message ON message.id = recipient.message_id
    WHERE message.school_id = ? AND message.message_type = 'meeting'
      AND (
        recipient.user_id = ?
        OR EXISTS (
          SELECT 1 FROM parent_students link
          WHERE link.school_id = ? AND link.student_id = ?
            AND link.parent_id = recipient.user_id
        )
      )
      AND ((? = '1' AND message.ended_at IS NULL
          AND (message.starts_at IS NULL OR message.starts_at >= CURRENT_TIMESTAMP))
        OR (? = '2' AND message.starts_at < CURRENT_TIMESTAMP))
    ORDER BY message.starts_at DESC NULLS LAST LIMIT 2`,
  [student.schoolId, student.userId, student.schoolId, student.id, mode, mode]);
  if (!rows.length) return res.send(formatResponse(label('No meetings found.', 'Nta nama ziboneka.'), true));
  const lines = rows.map((meeting) => {
    const status = mode === '1'
      ? label('Upcoming', 'Iteganyijwe')
      : meeting.endedAt
        ? label(meeting.presentAt ? 'Held; you attended' : 'Held; attendance not recorded', meeting.presentAt ? 'Yabaye; warayitabiriye' : 'Yabaye; ntiwagaragaye')
        : label('Not confirmed as held', 'Ntabwo yemejwe ko yabaye');
    return `${meeting.title} ${meeting.startsAt ? dateText(meeting.startsAt) : ''} ${status}`;
  });
  return res.send(formatResponse(lines.join('\n'), true));
  });
}

async function handleHomework({ segments, label, pool, runWithSchoolContext, res }) {
  const student = await resolveStudent({ admissionNumber: segments[2], pool, runWithSchoolContext, label, res });
  if (!student) return undefined;
  const mode = segments[3];
  if (!mode) return res.send(formatResponse([
    label('1. Homework assigned today', '1. Umukoro watanzwe uyu munsi'),
    label('2. Overdue homework', '2. Imikoro yarengeje igihe'),
  ].join('\n')));
  if (!['1', '2'].includes(mode)) return res.send(formatResponse(label('Invalid choice.', 'Ihitamo si ryo.'), true));
  const dateCondition = mode === '1' ? 'homework.created_at::date = CURRENT_DATE' : 'homework.due_date < CURRENT_DATE';
  return runWithSchoolContext({ schoolId: Number(student.schoolId), authenticated: false }, async () => {
  const [rows] = await pool.query(`
    SELECT homework.title, subject.name AS subject, homework.due_date AS dueDate
    FROM homework
    JOIN student_classes ON student_classes.class_id = homework.class_id
      AND student_classes.student_id = ?
      AND student_classes.school_id = ?
    JOIN subjects subject ON subject.id = homework.subject_id
    WHERE homework.school_id = ? AND ${dateCondition}
    ORDER BY homework.due_date LIMIT 3`,
  [student.id, student.schoolId, student.schoolId]);
  if (!rows.length) return res.send(formatResponse(label('No homework found.', 'Nta mukoro ubonetse.'), true));
  const lines = rows.map((row) => `${row.subject}: ${row.title} (${dateText(row.dueDate)})`);
  return res.send(formatResponse(`${lines.join('\n')}\n${label(
    'Completion is not tracked in the system.',
    'Sisitemu ntigaragaza niba yarangiye.',
  )}`, true));
  });
}

function money(value) {
  return Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function dateText(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value).slice(0, 10) : date.toISOString().slice(0, 10);
}

module.exports = {
  createUssdHandler,
  formatResponse,
  normalizePhoneNumber,
  normalizeServiceCode,
  requestText,
};
