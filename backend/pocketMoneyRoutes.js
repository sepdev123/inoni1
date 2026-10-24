const express = require('express');

const STAFF_ROLES = ['admin', 'super_admin', 'school_director', 'school_admin', 'accountant'];
const PARENT_ROLES = ['parent'];
const STUDENT_ROLES = ['student'];

function integerAmount(value) {
  const amount = Number(value);
  return Number.isSafeInteger(amount) && amount > 0 && amount <= 100_000_000 ? amount : null;
}

function exceedsMonthlyLimit(limit, used, requested) {
  return limit != null && Number(used) + Number(requested) > Number(limit);
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function createPocketMoneyRouter({ pool, requireAuth, authorize, runWithSchoolContext, sendNotificationToUser }) {
  const router = express.Router();

  function schoolFor(req) {
    const role = req.user?.role;
    const rawSchoolId = req.user?.schoolId ?? req.user?.school_id;
    if (role === 'super_admin' && (rawSchoolId == null || rawSchoolId === '')) return null;
    const schoolId = Number(rawSchoolId);
    return Number.isSafeInteger(schoolId) && schoolId > 0 ? schoolId : undefined;
  }

  function inScope(req, callback, schoolId = schoolFor(req)) {
    if (schoolId === undefined) return Promise.resolve({ error: 'Your account must be assigned to a school.' });
    return runWithSchoolContext(
      schoolId === null
        ? { platformAdmin: true, userId: Number(req.user.sub), authenticated: true }
        : { schoolId, userId: Number(req.user.sub), authenticated: true },
      () => callback(schoolId),
    );
  }

  function staffOnly(req, res) {
    if (!STAFF_ROLES.includes(req.user?.role)) {
      res.status(403).json({ error: 'Only school administrators and accountants can manage student pocket money.' });
      return false;
    }
    return true;
  }

  async function notifyUsers(recipients, title, message, context) {
    const results = await Promise.allSettled(recipients.map((recipient) => sendNotificationToUser({
      recipientId: recipient.id,
      title,
      message,
      context,
    })));
    results.forEach((result) => {
      if (result.status === 'rejected') {
        console.error(`[${context}] Notification delivery failed: ${result.reason?.message || 'Unknown error.'}`);
      }
    });
  }

  async function linkedParents(connection, schoolId, studentId) {
    const [parents] = await connection.query(`
      SELECT parent.id, parent.full_name AS fullName
      FROM parent_students link
      JOIN users parent ON parent.id = link.parent_id
      WHERE link.school_id = ? AND link.student_id = ?
        AND parent.school_id = ? AND parent.role = 'parent' AND parent.is_active = TRUE
      ORDER BY parent.id`,
    [schoolId, studentId, schoolId]);
    return parents;
  }

  async function createInAppNotification(connection, recipientId, title, message) {
    await connection.query(
      "INSERT INTO notifications (recipient_id, channel, title, message, sent_at) VALUES (?, 'in_app', ?, ?, CURRENT_TIMESTAMP)",
      [recipientId, title, message],
    );
  }

  async function currentBalance(connection, schoolId, studentId) {
    const [[row]] = await connection.query(`
      SELECT COALESCE(SUM(CASE WHEN transaction_type = 'deposit' THEN amount ELSE -amount END), 0) AS balance
      FROM student_pocket_money_transactions
      WHERE school_id = ? AND student_id = ?`,
    [schoolId, studentId]);
    return Number(row?.balance || 0);
  }

  async function studentForStaff(connection, schoolId, admissionNumber) {
    const [students] = await connection.query(`
      SELECT id, school_id AS schoolId, full_name AS fullName,
        admission_number AS admissionNumber, class_name AS className
      FROM students
      WHERE school_id = ? AND status = 'active' AND admission_number = ?
      LIMIT 2`,
    [schoolId, admissionNumber]);
    return students.length === 1 ? students[0] : null;
  }

  router.get('/overview', requireAuth, authorize(...STAFF_ROLES, ...PARENT_ROLES, ...STUDENT_ROLES), async (req, res) => {
    const role = req.user.role;
    const requestedSchoolId = req.query.schoolId == null ? null : Number(req.query.schoolId);
    if (requestedSchoolId !== null && (!Number.isSafeInteger(requestedSchoolId) || requestedSchoolId < 1)) {
      return res.status(400).json({ error: 'Choose a valid school.' });
    }
    if (requestedSchoolId !== null && role !== 'super_admin') {
      return res.status(403).json({ error: 'You cannot view pocket money for another school.' });
    }
    const baseSchoolId = requestedSchoolId ?? schoolFor(req);
    if (baseSchoolId === undefined) return res.status(403).json({ error: 'Your account must be assigned to a school.' });

    return inScope(req, async (schoolId) => {
      const studentConditions = [];
      const params = [];
      if (schoolId !== null) {
        studentConditions.push('student.school_id = ?');
        params.push(schoolId);
      }
      if (role === 'parent') {
        studentConditions.push('EXISTS (SELECT 1 FROM parent_students link WHERE link.school_id = student.school_id AND link.student_id = student.id AND link.parent_id = ?)');
        params.push(Number(req.user.sub));
      } else if (role === 'student') {
        studentConditions.push('student.user_id = ?');
        params.push(Number(req.user.sub));
      }

      const [students] = await pool.query(`
        SELECT student.id, student.school_id AS schoolId, school.school_name AS schoolName,
          student.full_name AS fullName, student.admission_number AS admissionNumber,
          student.class_name AS className,
          COALESCE(wallet.balance, 0) AS balance,
          COALESCE(wallet.total_received, 0) AS totalReceived,
          COALESCE(wallet.total_used, 0) AS totalUsed,
          COALESCE(wallet.spent_month, 0) AS spentMonth,
          COALESCE(wallet.spent_week, 0) AS spentWeek,
          setting.independence_mode AS independenceMode,
          setting.show_balance AS showBalance,
          setting.show_monthly_spent AS showMonthlySpent,
          setting.show_total_received AS showTotalReceived,
          setting.monthly_withdrawal_limit AS monthlyWithdrawalLimit
        FROM students student
        JOIN schools school ON school.id = student.school_id
        LEFT JOIN (
          SELECT school_id, student_id,
            SUM(CASE WHEN transaction_type = 'deposit' THEN amount ELSE -amount END) AS balance,
            SUM(CASE WHEN transaction_type = 'deposit' THEN amount ELSE 0 END) AS total_received,
            SUM(CASE WHEN transaction_type = 'withdrawal' THEN amount ELSE 0 END) AS total_used,
            SUM(CASE WHEN transaction_type = 'withdrawal' AND created_at >= date_trunc('month', CURRENT_TIMESTAMP) THEN amount ELSE 0 END) AS spent_month,
            SUM(CASE WHEN transaction_type = 'withdrawal' AND created_at >= CURRENT_DATE - INTERVAL '6 days' THEN amount ELSE 0 END) AS spent_week
          FROM student_pocket_money_transactions
          GROUP BY school_id, student_id
        ) wallet ON wallet.school_id = student.school_id AND wallet.student_id = student.id
        LEFT JOIN student_pocket_money_settings setting
          ON setting.school_id = student.school_id AND setting.student_id = student.id
        WHERE student.status = 'active' AND ${studentConditions.join(' AND ')}
        ORDER BY school.school_name, student.class_name, student.full_name
        LIMIT 2000`,
      params);

      if (role === 'student' && students.length !== 1) {
        return res.status(404).json({ error: 'Your student wallet is not available.' });
      }

      let visibleStudents = students;
      let studentVisibility = null;
      if (role === 'student') {
        const student = students[0];
        const mode = student.independenceMode || 'parent_controlled';
        if (mode === 'parent_controlled') {
          return res.status(403).json({ error: 'Your parent has not enabled independent pocket money access.' });
        }
        studentVisibility = {
          showBalance: mode === 'all' || student.showBalance !== false,
          showMonthlySpent: mode === 'all' || student.showMonthlySpent !== false,
          showTotalReceived: mode === 'all' || student.showTotalReceived !== false,
        };
        visibleStudents = [{
          ...student,
          balance: studentVisibility.showBalance ? student.balance : null,
          totalReceived: studentVisibility.showTotalReceived ? student.totalReceived : null,
          totalUsed: studentVisibility.showMonthlySpent ? student.totalUsed : null,
          spentMonth: studentVisibility.showMonthlySpent ? student.spentMonth : null,
          spentWeek: studentVisibility.showMonthlySpent ? student.spentWeek : null,
          monthlyWithdrawalLimit: undefined,
        }];
      }

      const summary = visibleStudents.reduce((result, student) => ({
        balance: result.balance + Number(student.balance || 0),
        totalReceived: result.totalReceived + Number(student.totalReceived || 0),
        spentMonth: result.spentMonth + Number(student.spentMonth || 0),
        spentWeek: result.spentWeek + Number(student.spentWeek || 0),
      }), { balance: 0, totalReceived: 0, spentMonth: 0, spentWeek: 0 });

      const [dailyRows] = await pool.query(`
        SELECT created_at::date AS date,
          SUM(CASE WHEN transaction_type = 'deposit' THEN amount ELSE 0 END) AS deposits,
          SUM(CASE WHEN transaction_type = 'withdrawal' THEN amount ELSE 0 END) AS withdrawals
        FROM student_pocket_money_transactions
        WHERE created_at >= CURRENT_DATE - INTERVAL '6 days'
          AND (?::INTEGER IS NULL OR school_id = ?)
          ${role === 'parent' ? 'AND EXISTS (SELECT 1 FROM parent_students link WHERE link.school_id = student_pocket_money_transactions.school_id AND link.student_id = student_pocket_money_transactions.student_id AND link.parent_id = ?)' : ''}
          ${role === 'student' ? 'AND student_id = (SELECT id FROM students WHERE user_id = ? AND school_id = student_pocket_money_transactions.school_id)' : ''}
        GROUP BY created_at::date ORDER BY date`,
      [schoolId, schoolId, ...(role === 'parent' ? [Number(req.user.sub)] : []), ...(role === 'student' ? [Number(req.user.sub)] : [])]);
      const visibleDaily = role === 'student'
        ? dailyRows.map((row) => ({
          ...row,
          deposits: studentVisibility.showTotalReceived ? row.deposits : 0,
          withdrawals: studentVisibility.showMonthlySpent ? row.withdrawals : 0,
        }))
        : dailyRows;

      const [schoolRows] = !STAFF_ROLES.includes(role)
        ? [[], {}]
        : role === 'super_admin' && schoolId === null
        ? await pool.query(`
          SELECT school.id, school.school_name AS schoolName,
            COALESCE(SUM(CASE WHEN wallet.transaction_type = 'deposit' THEN wallet.amount ELSE 0 END), 0) AS totalReceived,
            COALESCE(SUM(CASE WHEN wallet.transaction_type = 'withdrawal' THEN wallet.amount ELSE 0 END), 0) AS totalUsed,
            COALESCE(SUM(CASE WHEN wallet.transaction_type = 'deposit' THEN wallet.amount ELSE -wallet.amount END), 0) AS balance
          FROM schools school
          LEFT JOIN student_pocket_money_transactions wallet ON wallet.school_id = school.id
          WHERE school.status = 'active'
          GROUP BY school.id, school.school_name ORDER BY school.school_name LIMIT 500`)
        : await pool.query(`
          SELECT school.id, school.school_name AS schoolName,
            COALESCE(SUM(CASE WHEN wallet.transaction_type = 'deposit' THEN wallet.amount ELSE 0 END), 0) AS totalReceived,
            COALESCE(SUM(CASE WHEN wallet.transaction_type = 'withdrawal' THEN wallet.amount ELSE 0 END), 0) AS totalUsed,
            COALESCE(SUM(CASE WHEN wallet.transaction_type = 'deposit' THEN wallet.amount ELSE -wallet.amount END), 0) AS balance
          FROM schools school
          LEFT JOIN student_pocket_money_transactions wallet ON wallet.school_id = school.id
          WHERE school.id = ?
          GROUP BY school.id, school.school_name`,
        [schoolId]);

      const [withdrawals] = await pool.query(`
        SELECT request.id, request.student_id AS studentId,
          student.full_name AS studentName, student.admission_number AS admissionNumber,
          request.amount, request.status, request.reason,
          request.created_at AS createdAt, request.approved_at AS approvedAt,
          request.requested_by AS requestedBy
        FROM student_pocket_money_withdrawals request
        JOIN students student ON student.id = request.student_id AND student.school_id = request.school_id
        WHERE (?::INTEGER IS NULL OR request.school_id = ?)
          AND request.status IN ('pending_parent_approval', 'approved')
          ${role === 'parent' ? 'AND EXISTS (SELECT 1 FROM parent_students link WHERE link.school_id = request.school_id AND link.student_id = request.student_id AND link.parent_id = ?)' : ''}
          ${role === 'student' ? 'AND student.user_id = ?' : ''}
        ORDER BY request.created_at DESC LIMIT 50`,
      [schoolId, schoolId, ...(role === 'parent' ? [Number(req.user.sub)] : []), ...(role === 'student' ? [Number(req.user.sub)] : [])]);

      return res.json({ summary, students: visibleStudents, daily: visibleDaily, schools: schoolRows, withdrawals });
    }, baseSchoolId).then((result) => {
      if (result?.error) return res.status(403).json(result);
      return undefined;
    });
  });

  router.get('/transactions', requireAuth, authorize(...STAFF_ROLES, ...PARENT_ROLES, ...STUDENT_ROLES), async (req, res) => {
    const role = req.user.role;
    const schoolId = schoolFor(req);
    if (schoolId === undefined) return res.status(403).json({ error: 'Your account must be assigned to a school.' });
    const from = req.query.from;
    const to = req.query.to;
    if ((from && !validDate(from)) || (to && !validDate(to))) {
      return res.status(400).json({ error: 'Enter valid start and end dates.' });
    }
    if (from && to && (from > to || Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`) > 366 * 24 * 60 * 60 * 1000)) {
      return res.status(400).json({ error: 'Choose a date range of at most one year with the start date on or before the end date.' });
    }
    const page = Math.max(1, Math.min(Number.parseInt(req.query.page, 10) || 1, 10000));
    const limit = Math.max(1, Math.min(Number.parseInt(req.query.limit, 10) || 50, 100));
    const conditions = ['wallet_tx.school_id = ?'];
    const params = [schoolId];
    if (from) { conditions.push('wallet_tx.created_at >= ?::DATE'); params.push(from); }
    if (to) { conditions.push("wallet_tx.created_at < (?::DATE + INTERVAL '1 day')"); params.push(to); }
    if (role === 'parent') {
      conditions.push('EXISTS (SELECT 1 FROM parent_students link WHERE link.school_id = wallet_tx.school_id AND link.student_id = wallet_tx.student_id AND link.parent_id = ?)');
      params.push(Number(req.user.sub));
    } else if (role === 'student') {
      conditions.push('student.user_id = ?');
      params.push(Number(req.user.sub));
    } else if (req.query.studentId) {
      const studentId = Number(req.query.studentId);
      if (!Number.isSafeInteger(studentId) || studentId < 1) return res.status(400).json({ error: 'Choose a valid student.' });
      conditions.push('wallet_tx.student_id = ?');
      params.push(studentId);
    }

    return inScope(req, async () => {
      if (role === 'student') {
        const [settingsRows] = await pool.query(`
          SELECT independence_mode AS independenceMode, show_total_received AS showTotalReceived,
            show_monthly_spent AS showMonthlySpent
          FROM student_pocket_money_settings
          WHERE school_id = ? AND student_id = (
            SELECT id FROM students WHERE user_id = ? AND school_id = ? LIMIT 1
          )`,
        [schoolId, Number(req.user.sub), schoolId]);
        const settings = settingsRows[0];
        if (!settings || settings.independenceMode === 'parent_controlled') {
          return res.status(403).json({ error: 'Your parent has not enabled independent pocket money access.' });
        }
        if (settings.independenceMode !== 'all') {
          if (settings.showTotalReceived !== true) conditions.push("wallet_tx.transaction_type <> 'deposit'");
          if (settings.showMonthlySpent !== true) conditions.push("wallet_tx.transaction_type <> 'withdrawal'");
        }
      }
      const [rows] = await pool.query(`
        SELECT wallet_tx.id, wallet_tx.student_id AS studentId,
          student.full_name AS studentName, student.admission_number AS admissionNumber,
          student.class_name AS className, wallet_tx.transaction_type AS type,
          wallet_tx.amount, wallet_tx.payment_reference AS reference, wallet_tx.channel,
          wallet_tx.note, wallet_tx.created_at AS createdAt
        FROM student_pocket_money_transactions wallet_tx
        JOIN students student ON student.id = wallet_tx.student_id AND student.school_id = wallet_tx.school_id
        WHERE ${conditions.join(' AND ')}
        ORDER BY wallet_tx.created_at DESC, wallet_tx.id DESC
        LIMIT ? OFFSET ?`,
      [...params, limit, (page - 1) * limit]);
      const [[count]] = await pool.query(`
        SELECT COUNT(*) AS total FROM student_pocket_money_transactions wallet_tx
        JOIN students student ON student.id = wallet_tx.student_id AND student.school_id = wallet_tx.school_id
        WHERE ${conditions.join(' AND ')}`,
      params);
      return res.json({ transactions: rows, total: Number(count.total), page, limit });
    });
  });

  router.get('/students/:admissionNumber/wallet', requireAuth, authorize(...STAFF_ROLES), async (req, res) => {
    if (!staffOnly(req, res)) return undefined;
    const schoolId = schoolFor(req);
    const admissionNumber = String(req.params.admissionNumber || '').trim();
    if (schoolId === undefined) return res.status(403).json({ error: 'Your account must be assigned to a school.' });
    if (!/^[A-Za-z0-9/-]{1,40}$/.test(admissionNumber)) {
      return res.status(400).json({ error: 'Enter a valid student admission number.' });
    }
    return inScope(req, async () => {
      const [students] = await pool.query(`
        SELECT student.id, student.school_id AS schoolId,
          student.full_name AS fullName, student.admission_number AS admissionNumber,
          student.class_name AS className,
          COALESCE(wallet.balance, 0) AS balance,
          COALESCE(wallet.total_received, 0) AS totalReceived,
          COALESCE(wallet.spent_month, 0) AS spentMonth,
          setting.monthly_withdrawal_limit AS monthlyWithdrawalLimit
        FROM students student
        LEFT JOIN (
          SELECT school_id, student_id,
            SUM(CASE WHEN transaction_type = 'deposit' THEN amount ELSE -amount END) AS balance,
            SUM(CASE WHEN transaction_type = 'deposit' THEN amount ELSE 0 END) AS total_received,
            SUM(CASE WHEN transaction_type = 'withdrawal' AND created_at >= date_trunc('month', CURRENT_TIMESTAMP) THEN amount ELSE 0 END) AS spent_month
          FROM student_pocket_money_transactions
          WHERE school_id = ?
          GROUP BY school_id, student_id
        ) wallet ON wallet.school_id = student.school_id AND wallet.student_id = student.id
        LEFT JOIN student_pocket_money_settings setting
          ON setting.school_id = student.school_id AND setting.student_id = student.id
        WHERE student.school_id = ? AND student.status = 'active'
          AND student.admission_number = ?
        LIMIT 2`,
      [schoolId, schoolId, admissionNumber]);
      if (!students.length) return res.status(404).json({ error: 'No active student was found with that admission number in your school.' });
      if (students.length > 1) return res.status(409).json({ error: 'The admission number is ambiguous. Contact the school administrator.' });
      return res.json({ student: students[0] });
    });
  });

  router.get('/settings', requireAuth, authorize(...STAFF_ROLES, ...PARENT_ROLES), async (req, res) => {
    const schoolId = schoolFor(req);
    if (schoolId === undefined) return res.status(403).json({ error: 'Your account must be assigned to a school.' });
    if (req.user.role === 'student') return res.status(403).json({ error: 'Students cannot change parent pocket money settings.' });
    return inScope(req, async () => {
      const parentFilter = req.user.role === 'parent'
        ? 'AND EXISTS (SELECT 1 FROM parent_students link WHERE link.school_id = student.school_id AND link.student_id = student.id AND link.parent_id = ?)'
        : '';
      const params = req.user.role === 'parent' ? [schoolId, Number(req.user.sub)] : [schoolId];
      const [students] = await pool.query(`
        SELECT student.id, student.full_name AS fullName,
          student.admission_number AS admissionNumber, student.class_name AS className,
          COALESCE(setting.independence_mode, 'parent_controlled') AS independenceMode,
          COALESCE(setting.show_balance, TRUE) AS showBalance,
          COALESCE(setting.show_monthly_spent, TRUE) AS showMonthlySpent,
          COALESCE(setting.show_total_received, TRUE) AS showTotalReceived,
          setting.monthly_withdrawal_limit AS monthlyWithdrawalLimit
        FROM students student
        LEFT JOIN student_pocket_money_settings setting
          ON setting.school_id = student.school_id AND setting.student_id = student.id
        WHERE student.school_id = ? AND student.status = 'active' ${parentFilter}
        ORDER BY student.class_name, student.full_name`,
      params);
      return res.json({ students });
    });
  });

  router.put('/settings/:studentId', requireAuth, authorize('parent'), async (req, res) => {
    const schoolId = schoolFor(req);
    const studentId = Number(req.params.studentId);
    if (schoolId === undefined) return res.status(403).json({ error: 'Your parent account must be assigned to a school.' });
    if (!Number.isSafeInteger(studentId) || studentId < 1) return res.status(400).json({ error: 'Choose a valid student.' });
    const { independenceMode, monthlyWithdrawalLimit } = req.body || {};
    if (!['all', 'except', 'parent_controlled'].includes(independenceMode)) {
      return res.status(400).json({ error: 'Choose a valid student independence option.' });
    }
    const limit = monthlyWithdrawalLimit === '' || monthlyWithdrawalLimit == null
      ? null
      : Number(monthlyWithdrawalLimit);
    if (limit !== null && (!Number.isSafeInteger(limit) || limit < 0 || limit > 100_000_000)) {
      return res.status(400).json({ error: 'The monthly withdrawal limit must be a non-negative whole amount.' });
    }
    const showBalance = independenceMode === 'all' || (independenceMode === 'except' && req.body.showBalance === true);
    const showMonthlySpent = independenceMode === 'all' || (independenceMode === 'except' && req.body.showMonthlySpent === true);
    const showTotalReceived = independenceMode === 'all' || (independenceMode === 'except' && req.body.showTotalReceived === true);

    return inScope(req, async () => {
      const [[linked]] = await pool.query(`
        SELECT student.id FROM students student
        JOIN parent_students link ON link.student_id = student.id AND link.school_id = student.school_id
        WHERE student.id = ? AND student.school_id = ? AND link.parent_id = ?
          AND student.status = 'active' LIMIT 1`,
      [studentId, schoolId, Number(req.user.sub)]);
      if (!linked) return res.status(404).json({ error: 'That active student is not linked to your parent account.' });
      await pool.query(`
        INSERT INTO student_pocket_money_settings
          (school_id, student_id, independence_mode, show_balance,
           show_monthly_spent, show_total_received, monthly_withdrawal_limit, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT (school_id, student_id) DO UPDATE SET
          independence_mode = EXCLUDED.independence_mode,
          show_balance = EXCLUDED.show_balance,
          show_monthly_spent = EXCLUDED.show_monthly_spent,
          show_total_received = EXCLUDED.show_total_received,
          monthly_withdrawal_limit = EXCLUDED.monthly_withdrawal_limit,
          updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP
        RETURNING student_id`,
      [schoolId, studentId, independenceMode, showBalance, showMonthlySpent, showTotalReceived, limit, Number(req.user.sub)]);
      return res.json({ message: 'Student pocket money settings saved.' });
    });
  });

  router.post('/withdrawals', requireAuth, authorize(...STAFF_ROLES), async (req, res) => {
    if (!staffOnly(req, res)) return undefined;
    const schoolId = schoolFor(req);
    const admissionNumber = typeof req.body?.admissionNumber === 'string' ? req.body.admissionNumber.trim() : '';
    const amount = integerAmount(req.body?.amount);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (schoolId === undefined) return res.status(403).json({ error: 'Your account must be assigned to a school.' });
    if (!/^[A-Za-z0-9/-]{1,40}$/.test(admissionNumber) || !amount || reason.length > 500) {
      return res.status(400).json({ error: 'Enter a valid student admission number, positive whole amount and reason.' });
    }

    return inScope(req, async () => {
      const connection = await pool.getConnection();
      let notificationTargets = [];
      let message = '';
      let notificationTitle = '';
      let withdrawal;
      let needsApproval = false;
      try {
        await connection.beginTransaction();
        const [students] = await connection.query(`
          SELECT id, school_id AS schoolId, full_name AS fullName,
            admission_number AS admissionNumber, class_name AS className
          FROM students
          WHERE school_id = ? AND status = 'active' AND admission_number = ?
          FOR UPDATE`,
        [schoolId, admissionNumber]);
        if (students.length !== 1) {
          await connection.rollback();
          return res.status(404).json({ error: 'No active student was found with that admission number in your school.' });
        }
        const student = students[0];
        const balance = await currentBalance(connection, schoolId, student.id);
        if (amount > balance) {
          await connection.rollback();
          return res.status(409).json({ error: `The student has only ${balance.toLocaleString()} RWF remaining.` });
        }
        const [[setting]] = await connection.query(`
          SELECT monthly_withdrawal_limit AS monthlyWithdrawalLimit
          FROM student_pocket_money_settings WHERE school_id = ? AND student_id = ?`,
        [schoolId, student.id]);
        const [[usage]] = await connection.query(`
          SELECT COALESCE(SUM(amount), 0) AS amount FROM (
            SELECT amount FROM student_pocket_money_transactions
            WHERE school_id = ? AND student_id = ? AND transaction_type = 'withdrawal'
              AND created_at >= date_trunc('month', CURRENT_TIMESTAMP)
            UNION ALL
            SELECT amount FROM student_pocket_money_withdrawals
            WHERE school_id = ? AND student_id = ? AND status IN ('pending_parent_approval', 'approved')
              AND created_at >= date_trunc('month', CURRENT_TIMESTAMP)
          ) active_withdrawals`,
        [schoolId, student.id, schoolId, student.id]);
        const monthlyUsed = Number(usage.amount || 0);
        needsApproval = exceedsMonthlyLimit(setting?.monthlyWithdrawalLimit, monthlyUsed, amount);
        if (needsApproval && !reason) {
          await connection.rollback();
          return res.status(400).json({ error: 'Enter a reason when the withdrawal exceeds the parent-set monthly limit.' });
        }
        notificationTargets = await linkedParents(connection, schoolId, student.id);
        if (needsApproval && notificationTargets.length === 0) {
          await connection.rollback();
          return res.status(409).json({ error: 'This withdrawal exceeds the monthly limit, but no active parent account is linked to approve it. Contact the school administrator.' });
        }
        const status = needsApproval ? 'pending_parent_approval' : 'completed';
        const [, createdRows] = await connection.query(`
          INSERT INTO student_pocket_money_withdrawals
            (school_id, student_id, amount, status, reason, requested_by,
             confirmed_by, confirmed_at, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'completed' THEN CURRENT_TIMESTAMP END,
            CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
          RETURNING id`,
        [schoolId, student.id, amount, status, reason || 'Student pocket money withdrawal', Number(req.user.sub), needsApproval ? null : Number(req.user.sub), status]);
        withdrawal = { id: createdRows[0].id, student };
        if (needsApproval) {
          notificationTitle = 'Pocket money withdrawal approval requested';
          message = `${student.fullName} is requesting ${amount.toLocaleString()} RWF from student pocket money, exceeding the monthly withdrawal limit you set. Reason: ${reason || 'Not provided'}. Please approve or reject the request in FKAMS.`;
          for (const parent of notificationTargets) {
            await createInAppNotification(connection, parent.id, 'Pocket money withdrawal approval requested', message);
          }
        } else {
          await connection.query(`
            INSERT INTO student_pocket_money_transactions
              (school_id, student_id, transaction_type, amount, withdrawal_id, recorded_by, channel, note)
            VALUES (?, ?, 'withdrawal', ?, ?, ?, 'cash', ?)`,
          [schoolId, student.id, amount, withdrawal.id, Number(req.user.sub), reason || 'Student pocket money withdrawal']);
          const remaining = balance - amount;
          notificationTitle = 'Student pocket money withdrawn';
          message = `${student.fullName} has received ${amount.toLocaleString()} RWF from student pocket money.`;
          for (const parent of notificationTargets) {
            await createInAppNotification(connection, parent.id, notificationTitle, message);
          }
          const [[settingRow]] = await connection.query(`
            SELECT independence_mode FROM student_pocket_money_settings
            WHERE school_id = ? AND student_id = ?`,
          [schoolId, student.id]);
          if (remaining < 500 && settingRow?.independence_mode === 'all') {
            notificationTitle = 'Student pocket money balance is low';
            message = `${student.fullName} received ${amount.toLocaleString()} RWF and now has ${remaining.toLocaleString()} RWF left for use at school. Thank you.`;
            for (const parent of notificationTargets) {
              await createInAppNotification(connection, parent.id, 'Student pocket money balance is low', message);
            }
          }
        }
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
      if (message) {
        await notifyUsers(notificationTargets, notificationTitle, message, 'FKAMS student pocket money');
      }
      return res.status(needsApproval ? 202 : 201).json({
        withdrawalId: withdrawal.id,
        status: needsApproval ? 'pending_parent_approval' : 'completed',
        message: needsApproval
          ? 'The monthly limit would be exceeded. The student’s parent has been asked to approve this withdrawal.'
          : `${amount.toLocaleString()} RWF withdrawal recorded.`,
      });
    });
  });

  router.post('/withdrawals/:id/approve', requireAuth, authorize('parent'), async (req, res) => {
    const schoolId = schoolFor(req);
    const withdrawalId = Number(req.params.id);
    if (schoolId === undefined) return res.status(403).json({ error: 'Your parent account must be assigned to a school.' });
    if (!Number.isSafeInteger(withdrawalId) || withdrawalId < 1) return res.status(400).json({ error: 'Choose a valid withdrawal request.' });
    return inScope(req, async () => {
      const connection = await pool.getConnection();
      let requester;
      let details;
      try {
        await connection.beginTransaction();
        const [rows] = await connection.query(`
          SELECT request.id, request.student_id AS studentId, request.amount,
            student.full_name AS studentName, requester.id AS requesterId,
            requester.full_name AS requesterName
          FROM student_pocket_money_withdrawals request
          JOIN students student ON student.id = request.student_id AND student.school_id = request.school_id
          JOIN users requester ON requester.id = request.requested_by
          JOIN parent_students link ON link.student_id = request.student_id
            AND link.school_id = request.school_id AND link.parent_id = ?
          WHERE request.id = ? AND request.school_id = ?
            AND request.status = 'pending_parent_approval'
          FOR UPDATE OF request`,
        [Number(req.user.sub), withdrawalId, schoolId]);
        if (!rows.length) {
          await connection.rollback();
          return res.status(404).json({ error: 'This pending withdrawal is not available to your parent account.' });
        }
        details = rows[0];
        await connection.query(`
          UPDATE student_pocket_money_withdrawals
          SET status = 'approved', approved_by = ?, approved_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND school_id = ? AND status = 'pending_parent_approval'`,
        [Number(req.user.sub), withdrawalId, schoolId]);
        requester = { id: Number(details.requesterId) };
        const approvalMessage = `${details.studentName}’s ${Number(details.amount).toLocaleString()} RWF pocket money withdrawal has been approved by the parent. Please confirm the cash handover in FKAMS.`;
        await createInAppNotification(connection, requester.id, 'Pocket money withdrawal approved', approvalMessage);
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
      await notifyUsers([requester], 'Pocket money withdrawal approved', `${details.studentName}’s ${Number(details.amount).toLocaleString()} RWF pocket money withdrawal has been approved. The accountant must confirm the cash handover.`, 'FKAMS student pocket money');
      return res.json({ message: 'Withdrawal approved. The accountant can now confirm the cash handover.' });
    });
  });

  router.post('/withdrawals/:id/reject', requireAuth, authorize('parent'), async (req, res) => {
    const schoolId = schoolFor(req);
    const withdrawalId = Number(req.params.id);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
    if (schoolId === undefined) return res.status(403).json({ error: 'Your parent account must be assigned to a school.' });
    if (!Number.isSafeInteger(withdrawalId) || withdrawalId < 1) return res.status(400).json({ error: 'Choose a valid withdrawal request.' });
    return inScope(req, async () => {
      const connection = await pool.getConnection();
      let requesterId;
      const message = reason
        ? `The parent rejected a student pocket money withdrawal request. Reason: ${reason}`
        : 'The parent rejected a student pocket money withdrawal request.';
      try {
        await connection.beginTransaction();
        const [, updatedRows] = await connection.query(`
          UPDATE student_pocket_money_withdrawals request
          SET status = 'rejected', approved_by = ?, approved_at = CURRENT_TIMESTAMP,
            reason = CASE WHEN ? = '' THEN reason ELSE LEFT(reason || ' | Parent declined: ' || ?, 500) END,
            updated_at = CURRENT_TIMESTAMP
          WHERE request.id = ? AND request.school_id = ?
            AND request.status = 'pending_parent_approval'
            AND EXISTS (
              SELECT 1 FROM parent_students link
              WHERE link.school_id = request.school_id AND link.student_id = request.student_id AND link.parent_id = ?
            )
          RETURNING request.requested_by AS "requesterId"`,
        [Number(req.user.sub), reason, reason, withdrawalId, schoolId, Number(req.user.sub)]);
        if (!updatedRows.length) {
          await connection.rollback();
          return res.status(404).json({ error: 'This pending withdrawal is not available to your parent account.' });
        }
        requesterId = Number(updatedRows[0].requesterId);
        await createInAppNotification(connection, requesterId, 'Pocket money withdrawal declined', message);
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
      await notifyUsers([{ id: requesterId }], 'Pocket money withdrawal declined', message, 'FKAMS student pocket money');
      return res.json({ message: 'The withdrawal request was rejected.' });
    });
  });

  router.post('/withdrawals/:id/complete', requireAuth, authorize(...STAFF_ROLES), async (req, res) => {
    if (!staffOnly(req, res)) return undefined;
    const schoolId = schoolFor(req);
    const withdrawalId = Number(req.params.id);
    if (schoolId === undefined) return res.status(403).json({ error: 'Your account must be assigned to a school.' });
    if (!Number.isSafeInteger(withdrawalId) || withdrawalId < 1) return res.status(400).json({ error: 'Choose a valid approved withdrawal.' });
    return inScope(req, async () => {
      const connection = await pool.getConnection();
      let details;
      let parents = [];
      let lowBalanceMessage = '';
      try {
        await connection.beginTransaction();
        const [rows] = await connection.query(`
          SELECT request.id, request.student_id AS studentId, request.amount,
            student.full_name AS studentName
          FROM student_pocket_money_withdrawals request
          JOIN students student ON student.id = request.student_id AND student.school_id = request.school_id
          WHERE request.id = ? AND request.school_id = ? AND request.status = 'approved'
          FOR UPDATE OF request`,
        [withdrawalId, schoolId]);
        if (!rows.length) {
          await connection.rollback();
          return res.status(404).json({ error: 'Only an approved withdrawal can be confirmed.' });
        }
        details = rows[0];
        const [lockedStudents] = await connection.query(`
          SELECT id FROM students WHERE id = ? AND school_id = ? FOR UPDATE`,
        [details.studentId, schoolId]);
        if (!lockedStudents.length) {
          await connection.rollback();
          return res.status(404).json({ error: 'Student wallet not found.' });
        }
        const balance = await currentBalance(connection, schoolId, details.studentId);
        if (Number(details.amount) > balance) {
          await connection.rollback();
          return res.status(409).json({ error: 'The available balance is now too low to complete this withdrawal.' });
        }
        await connection.query(`
          UPDATE student_pocket_money_withdrawals
          SET status = 'completed', confirmed_by = ?, confirmed_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND school_id = ? AND status = 'approved'`,
        [Number(req.user.sub), withdrawalId, schoolId]);
        await connection.query(`
          INSERT INTO student_pocket_money_transactions
            (school_id, student_id, transaction_type, amount, withdrawal_id, recorded_by, channel, note)
          VALUES (?, ?, 'withdrawal', ?, ?, ?, 'cash', ?)`,
        [schoolId, details.studentId, details.amount, withdrawalId, Number(req.user.sub), 'Approved pocket money withdrawal']);
        const remaining = balance - Number(details.amount);
        const [[setting]] = await connection.query(`
          SELECT independence_mode FROM student_pocket_money_settings
          WHERE school_id = ? AND student_id = ?`,
        [schoolId, details.studentId]);
        parents = await linkedParents(connection, schoolId, details.studentId);
        const withdrawalMessage = `${details.studentName} has received ${Number(details.amount).toLocaleString()} RWF from student pocket money.`;
        for (const parent of parents) {
          await createInAppNotification(connection, parent.id, 'Student pocket money withdrawn', withdrawalMessage);
        }
        if (remaining < 500 && setting?.independence_mode === 'all') {
          lowBalanceMessage = `Dear parent, your child ${details.studentName} has ${remaining.toLocaleString()} RWF left for use at school. Thank you.`;
          for (const parent of parents) {
            await createInAppNotification(connection, parent.id, 'Student pocket money balance is low', lowBalanceMessage);
          }
        }
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
      if (lowBalanceMessage) {
        await notifyUsers(parents, 'Student pocket money balance is low', lowBalanceMessage, 'FKAMS student pocket money');
      } else {
        await notifyUsers(
          parents,
          'Student pocket money withdrawn',
          `${details.studentName} has received ${Number(details.amount).toLocaleString()} RWF from student pocket money.`,
          'FKAMS student pocket money',
        );
      }
      return res.json({ message: 'Cash handover confirmed and the student wallet was updated.' });
    });
  });

  return router;
}

module.exports = { createPocketMoneyRouter, exceedsMonthlyLimit, integerAmount };
