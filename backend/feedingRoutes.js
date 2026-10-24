const express = require('express');

const MANAGEMENT_ROLES = ['admin', 'school_admin', 'school_director', 'dos', 'accountant'];
const DAILY_ROLES = [...MANAGEMENT_ROLES, 'teacher', 'parent'];
const MEAL_TYPES = ['Breakfast', 'Lunch', 'Dinner'];
const EXPENSE_CATEGORIES = ['Food Purchase', 'Transportation', 'Cooking', 'Kitchen Supplies', 'Other'];

function positiveInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function dateOrDefault(value, fallback) {
  return value == null || value === '' ? fallback : value;
}

function applicationDate() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Kigali',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function currentAcademicYear() {
  const [year, month] = applicationDate().split('-').map(Number);
  const startYear = year - (month < 7 ? 1 : 0);
  return `${startYear}/${startYear + 1}`;
}

function dateString(value) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

function parseFoodItems(value) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean).slice(0, 100);
  return String(value || '').split(',').map((item) => item.trim()).filter(Boolean).slice(0, 100);
}

function summarizeStock(items) {
  const totals = new Map();
  for (const item of items) {
    const unit = item.unit || 'unit';
    const quantities = totals.get(unit) || { unit, stockIn: 0, stockOut: 0, remaining: 0 };
    quantities.stockIn += Number(item.stockIn || 0);
    quantities.stockOut += Number(item.stockOut || 0);
    quantities.remaining += Number(item.remainingQuantity ?? item.currentQuantity ?? item.quantity ?? 0);
    totals.set(unit, quantities);
  }
  const byUnit = [...totals.values()].sort((left, right) => left.unit.localeCompare(right.unit));
  return {
    stockInByUnit: byUnit.map(({ unit, stockIn }) => ({ unit, quantity: stockIn })),
    stockOutByUnit: byUnit.map(({ unit, stockOut }) => ({ unit, quantity: stockOut })),
    remainingByUnit: byUnit.map(({ unit, remaining }) => ({ unit, quantity: remaining })),
  };
}

function createFeedingRouter({ pool, requireAuth, authorize, runWithSchoolContext }) {
  const router = express.Router();

  router.use(requireAuth, (req, res, next) => {
    const schoolId = positiveInteger(req.user.schoolId ?? req.user.school_id);
    if (!schoolId) return res.status(403).json({ error: 'Assign this account to a school to use feeding management.' });
    return runWithSchoolContext({
      schoolId,
      userId: positiveInteger(req.user.sub),
      authenticated: true,
      platformAdmin: false,
    }, next);
  });

  function hasSchool(req, res) {
    if (positiveInteger(req.user.schoolId ?? req.user.school_id)) return true;
    res.status(403).json({ error: 'Assign this account to a school to use feeding management.' });
    return false;
  }

  async function stockUsageSummary(from = null, to = null, foodItemId = null) {
    const [[summary]] = await pool.query(`
      WITH application_clock AS (
        SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Kigali')::date AS today
      ),
      stock_usage AS (
        SELECT tx.occurred_at, tx.food_item_id,
          tx.quantity * COALESCE(NULLIF(tx.unit_cost, 0), item.unit_cost) AS cost
        FROM feeding_stock_transactions tx
        JOIN feeding_food_items item ON item.id = tx.food_item_id
        WHERE tx.transaction_type = 'out' AND tx.reason <> 'Stock adjustment'
      )
      SELECT clock.today::text AS currentDate,
        date_trunc('week', clock.today)::date::text AS currentWeekStart,
        (date_trunc('week', clock.today) + INTERVAL '1 week' - INTERVAL '1 day')::date::text AS currentWeekEnd,
        date_trunc('month', clock.today)::date::text AS currentMonthStart,
        (date_trunc('month', clock.today) + INTERVAL '1 month' - INTERVAL '1 day')::date::text AS currentMonthEnd,
        COALESCE(SUM(movement.cost) FILTER (WHERE movement.occurred_at = clock.today), 0) AS todayIssuedCost,
        COALESCE(SUM(movement.cost) FILTER (
          WHERE movement.occurred_at >= date_trunc('week', clock.today)::date
            AND movement.occurred_at < date_trunc('week', clock.today)::date + INTERVAL '1 week'
        ), 0) AS weekExpenses,
        COALESCE(SUM(movement.cost) FILTER (
          WHERE movement.occurred_at >= date_trunc('month', clock.today)::date
            AND movement.occurred_at < date_trunc('month', clock.today)::date + INTERVAL '1 month'
        ), 0) AS monthExpenses,
        COALESCE(SUM(movement.cost), 0) AS totalExpenses,
        COALESCE(SUM(movement.cost) FILTER (
          WHERE (?::date IS NULL OR movement.occurred_at >= ?::date)
            AND (?::date IS NULL OR movement.occurred_at <= ?::date)
            AND (?::bigint IS NULL OR movement.food_item_id = ?::bigint)
        ), 0) AS selectedPeriodExpenses
      FROM application_clock clock
      LEFT JOIN stock_usage movement ON TRUE
      GROUP BY clock.today`,
    [from, from, to, to, foodItemId, foodItemId]);
    return {
      currentDate: dateString(summary.currentDate),
      currentWeekStart: dateString(summary.currentWeekStart),
      currentWeekEnd: dateString(summary.currentWeekEnd),
      currentMonthStart: dateString(summary.currentMonthStart),
      currentMonthEnd: dateString(summary.currentMonthEnd),
      todayIssuedCost: Number(summary.todayIssuedCost || 0),
      weekExpenses: Number(summary.weekExpenses || 0),
      monthExpenses: Number(summary.monthExpenses || 0),
      totalExpenses: Number(summary.totalExpenses || 0),
      selectedPeriodExpenses: Number(summary.selectedPeriodExpenses || 0),
    };
  }

  async function supplierIsInSchool(supplierId) {
    if (!supplierId) return true;
    const [suppliers] = await pool.query('SELECT id FROM feeding_suppliers WHERE id = ?', [supplierId]);
    return suppliers.length > 0;
  }

  async function mealPlanWeekIsOpen(database, planDate) {
    const [[result]] = await database.query(
      'SELECT date_trunc(\'week\', ?::date)::date + 6 >= ?::date AS isOpen',
      [planDate, applicationDate()],
    );
    return result.isOpen;
  }

  router.get('/classes', authorize(...MANAGEMENT_ROLES, 'teacher'), async (req, res) => {
    const teacherFilter = req.user.role === 'teacher' ? 'AND EXISTS (SELECT 1 FROM teacher_assignments ta JOIN classes c ON c.id = ta.class_id WHERE ta.teacher_id = ? AND c.name = students.class_name)' : '';
    const values = req.user.role === 'teacher' ? [positiveInteger(req.user.sub)] : [];
    const [classes] = await pool.query(`
      SELECT DISTINCT class_name AS name
      FROM students
      WHERE status = 'active' AND NULLIF(TRIM(class_name), '') IS NOT NULL ${teacherFilter}
      ORDER BY class_name`, values);
    res.json({ classes });
  });

  router.get('/dashboard', authorize(...MANAGEMENT_ROLES), async (_req, res) => {
    const [
      [[studentSummary]],
      [mealSummary],
      [stock],
      expenseSummary,
      [recentRecords],
      [recentExpenses],
      [expenseTrend],
    ] = await Promise.all([
      pool.query("SELECT COUNT(*) AS totalStudents FROM students WHERE status = 'active'"),
      pool.query(`
        WITH todays_meals AS (
          SELECT meal_type FROM feeding_meal_plans WHERE plan_date = CURRENT_DATE
          UNION
          SELECT meal_type FROM feeding_records WHERE feeding_date = CURRENT_DATE
        )
        SELECT tm.meal_type AS mealType, COUNT(DISTINCT s.id) AS expectedStudents,
          COUNT(fr.id) AS recordedStudents,
          COUNT(fr.id) FILTER (WHERE fr.served) AS served
        FROM todays_meals tm
        LEFT JOIN students s ON s.status = 'active'
        LEFT JOIN feeding_records fr ON fr.student_id = s.id
          AND fr.feeding_date = CURRENT_DATE AND fr.meal_type = tm.meal_type
        GROUP BY tm.meal_type
        ORDER BY tm.meal_type`),
      pool.query(`
        SELECT id, food_name AS foodName, category, current_quantity AS currentQuantity,
          unit, minimum_stock AS minimumStock, maximum_stock AS maximumStock,
          COALESCE(movement.stock_in, 0) AS stockIn, COALESCE(movement.stock_out, 0) AS stockOut,
          COALESCE(movement.stock_in, 0) - COALESCE(movement.stock_out, 0) AS remainingQuantity,
          CASE WHEN COALESCE(movement.stock_in, 0) - COALESCE(movement.stock_out, 0) <= 0 THEN 'Out of Stock'
            WHEN COALESCE(movement.stock_in, 0) - COALESCE(movement.stock_out, 0) <= minimum_stock THEN 'Low Stock' ELSE 'In Stock' END AS stockStatus
        FROM feeding_food_items
        LEFT JOIN (
          SELECT food_item_id,
            SUM(quantity) FILTER (WHERE transaction_type = 'in') AS stock_in,
            SUM(quantity) FILTER (WHERE transaction_type = 'out') AS stock_out
          FROM feeding_stock_transactions GROUP BY food_item_id
        ) movement ON movement.food_item_id = feeding_food_items.id
        WHERE status = 'active'
        ORDER BY (COALESCE(movement.stock_in, 0) - COALESCE(movement.stock_out, 0)) ASC, food_name`),
      stockUsageSummary(),
      pool.query(`
        SELECT fr.feeding_date AS date, fr.meal_type AS mealType, s.class_name AS className,
          (SELECT COUNT(*) FROM students roster
            WHERE roster.school_id = s.school_id AND roster.class_name = s.class_name
              AND roster.status = 'active') AS expectedStudents,
          COUNT(*) FILTER (WHERE fr.served) AS studentsServed,
          MAX(u.full_name) AS recordedBy
        FROM feeding_records fr
        JOIN students s ON s.id = fr.student_id AND s.school_id = fr.school_id
        JOIN users u ON u.id = fr.recorded_by
        WHERE fr.feeding_date >= CURRENT_DATE - 6
        GROUP BY fr.school_id, s.school_id, fr.feeding_date, fr.meal_type, s.class_name
        ORDER BY fr.feeding_date DESC, fr.meal_type, s.class_name
        LIMIT 20`),
      pool.query(`
        SELECT e.id, e.expense_date AS date, e.description, e.amount,
          e.payment_method AS paymentMethod, u.full_name AS recordedBy
        FROM feeding_expenses e JOIN users u ON u.id = e.recorded_by
        ORDER BY e.expense_date DESC, e.id DESC LIMIT 8`),
      pool.query(`
        WITH application_clock AS (
          SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Kigali')::date AS today
        )
        SELECT tx.occurred_at AS date,
          SUM(tx.quantity * COALESCE(NULLIF(tx.unit_cost, 0), item.unit_cost)) AS amount
        FROM feeding_stock_transactions tx
        JOIN feeding_food_items item ON item.id = tx.food_item_id
        CROSS JOIN application_clock clock
        WHERE tx.transaction_type = 'out' AND tx.reason <> 'Stock adjustment'
          AND tx.occurred_at BETWEEN clock.today - 6 AND clock.today
        GROUP BY tx.occurred_at ORDER BY tx.occurred_at`),
    ]);
    const totalStudents = Number(studentSummary.totalStudents || 0);
    const byMeal = mealSummary.map((summary) => {
      const expected = Number(summary.expectedStudents || 0);
      const served = Number(summary.served || 0);
      const recorded = Number(summary.recordedStudents || 0);
      return {
        mealType: summary.mealType,
        expected,
        recorded,
        served,
        notServed: Math.max(expected - served, 0),
        percentServed: expected ? Math.round((served / expected) * 100) : 0,
        status: recorded === 0 ? 'Not recorded'
          : recorded < expected ? 'In progress'
            : served >= expected ? 'Complete' : 'In progress',
      };
    });
    const lowStock = stock.filter((item) => item.stockStatus !== 'In Stock');
    const stockSummary = summarizeStock(stock);
    const scheduledMeals = byMeal.length;
    const mealsRecorded = byMeal.filter((meal) => meal.recorded > 0).length;
    const expectedToday = byMeal.reduce((sum, meal) => sum + meal.expected, 0);
    const servedToday = byMeal.reduce((sum, meal) => sum + meal.served, 0);

    const todayCost = expenseSummary.todayIssuedCost;
    const averageRecentDailyCost = expenseTrend.reduce((sum, day) => sum + Number(day.amount || 0), 0) / 7;
    const alerts = [
      ...lowStock.map((item) => ({
        type: item.currentQuantity <= 0 ? 'out-of-stock' : 'low-stock',
        message: `${item.foodName}: ${item.stockStatus.toLowerCase()}.`,
      })),
      ...byMeal.filter((meal) => meal.recorded === 0)
        .map((meal) => ({ type: 'unrecorded-meal', message: `${meal.mealType} has not been recorded for today.` })),
    ];
    if (averageRecentDailyCost > 0 && todayCost > averageRecentDailyCost * 1.5) {
      alerts.push({ type: 'high-expense', message: "Today's feeding expenses are unusually high compared with the recent daily average." });
    }

    res.json({
      summary: {
        totalStudents,
        expectedToday,
        servedToday,
        notServedToday: Math.max(expectedToday - servedToday, 0),
        mealsRecorded,
        scheduledMeals,
        availableFoodItems: stock.filter((item) => Number(item.remainingQuantity || 0) > 0).length,
        lowStockItems: lowStock.length,
        ...stockSummary,
        todayCost,
        monthCost: expenseSummary.monthExpenses,
        currentDate: expenseSummary.currentDate,
        currentWeekStart: expenseSummary.currentWeekStart,
        currentWeekEnd: expenseSummary.currentWeekEnd,
        currentMonthStart: expenseSummary.currentMonthStart,
        currentMonthEnd: expenseSummary.currentMonthEnd,
        todayIssuedCost: expenseSummary.todayIssuedCost,
        weekExpenses: expenseSummary.weekExpenses,
        monthExpenses: expenseSummary.monthExpenses,
        totalExpenses: expenseSummary.totalExpenses,
      },
      meals: byMeal,
      foodStock: stock,
      recentActivity: recentRecords.map((record) => ({
        ...record,
        expectedStudents: Number(record.expectedStudents || 0),
        studentsServed: Number(record.studentsServed || 0),
        status: Number(record.studentsServed || 0) >= Number(record.expectedStudents || 0) ? 'Complete' : 'In progress',
      })),
      recentExpenses,
      alerts,
    });
  });

  router.get('/daily', authorize(...DAILY_ROLES), async (req, res) => {
    if (!hasSchool(req, res)) return;
    const date = dateOrDefault(req.query.date, applicationDate());
    if (!validDate(date)) return res.status(400).json({ error: 'Choose a valid feeding date.' });
    const mealType = req.query.mealType ? String(req.query.mealType) : '';
    if (mealType && !MEAL_TYPES.includes(mealType)) return res.status(400).json({ error: 'Choose Breakfast, Lunch or Dinner.' });
    const values = [date];
    let filters = 's.status = \'active\'';
    if (req.query.className) {
      values.push(String(req.query.className).trim());
      filters += ` AND s.class_name = $${values.length}`;
    }
    if (req.user.role === 'teacher') {
      values.push(positiveInteger(req.user.sub));
      filters += ` AND EXISTS (
        SELECT 1 FROM teacher_assignments ta
        JOIN classes c ON c.id = ta.class_id AND c.school_id = s.school_id
        WHERE ta.teacher_id = $${values.length} AND c.name = s.class_name
      )`;
    }
    const parent = req.user.role === 'parent';
    const selectedMeal = mealType || 'Lunch';
    values.push(selectedMeal);
    const mealParameter = values.length;
    let parentJoin = '';
    if (parent) {
      values.push(positiveInteger(req.user.sub));
      parentJoin = ` JOIN parent_students ps ON ps.student_id = s.id AND ps.school_id = s.school_id AND ps.parent_id = $${values.length}`;
      filters += ' AND fr.id IS NOT NULL';
    }
    const search = String(req.query.search || '').trim();
    if (search) {
      values.push(`%${search}%`);
      filters += ` AND (s.full_name ILIKE $${values.length} OR s.admission_number ILIKE $${values.length})`;
    }
    const status = String(req.query.status || '');
    if (status && !['served', 'not-served', 'all'].includes(status)) {
      return res.status(400).json({ error: 'Choose a valid feeding status filter.' });
    }
    if (status === 'served') filters += ' AND fr.served = TRUE';
    if (status === 'not-served') filters += ' AND (fr.served = FALSE OR fr.id IS NULL)';
    const [students] = await pool.query(`
      SELECT s.id AS studentId, s.full_name AS studentName,
        s.admission_number AS admissionNumber, s.class_name AS className,
        $1::date AS feedingDate, $${mealParameter}::text AS mealType,
        COALESCE(fr.served, FALSE) AS served, fr.id AS recordId, fr.notes,
        recorder.full_name AS recordedBy
      FROM students s
      ${parentJoin}
      LEFT JOIN feeding_records fr ON fr.student_id = s.id
        AND fr.school_id = s.school_id AND fr.feeding_date = $1 AND fr.meal_type = $${mealParameter}
      LEFT JOIN users recorder ON recorder.id = fr.recorded_by
      WHERE ${filters}
      ORDER BY s.class_name, s.full_name`,
    values);
    res.json({ students, date, mealType: selectedMeal });
  });

  router.get('/parent', authorize('parent'), async (req, res) => {
    const today = applicationDate();
    const defaultFrom = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
    const from = dateOrDefault(req.query.from, defaultFrom);
    const to = dateOrDefault(req.query.to, today);
    if (!validDate(from) || !validDate(to) || from > to) {
      return res.status(400).json({ error: 'Choose a valid feeding date range.' });
    }
    const parentId = positiveInteger(req.user.sub);
    const academicYear = currentAcademicYear();
    const [[children], [records], [plans]] = await Promise.all([
      pool.query(`
        SELECT s.id AS studentId, s.full_name AS studentName,
          s.admission_number AS admissionNumber, s.class_name AS className,
          COALESCE(fee_setting.amount, invoice_total.amount, 0) AS expected,
          COALESCE(payment_total.amount, 0) AS paid,
          GREATEST(COALESCE(fee_setting.amount, invoice_total.amount, 0)
            - COALESCE(payment_total.amount, 0), 0) AS unpaid,
          GREATEST(COALESCE(payment_total.amount, 0)
            - COALESCE(fee_setting.amount, invoice_total.amount, 0), 0) AS futureUse,
          COALESCE(overdue_total.amount, 0) AS overdue,
          COALESCE(fee_setting."academicYear", ?) AS academicYear
        FROM parent_students ps
        JOIN students s ON s.id = ps.student_id AND s.school_id = ps.school_id
        LEFT JOIN LATERAL (
          SELECT configured.amount, configured.academic_year AS "academicYear"
          FROM (
            SELECT setting.amount, setting.academic_year, 0 AS scope_priority
            FROM feeding_finance_student_settings setting
            WHERE setting.school_id = s.school_id AND setting.student_id = s.id
            UNION ALL
            SELECT setting.amount, setting.academic_year, 1 AS scope_priority
            FROM feeding_finance_settings setting
            WHERE setting.school_id = s.school_id AND setting.class_name = s.class_name
          ) configured
          ORDER BY (configured.academic_year = ?) DESC,
            configured.academic_year DESC, configured.scope_priority
          LIMIT 1
        ) fee_setting ON TRUE
        LEFT JOIN LATERAL (
          SELECT SUM(invoice.amount) AS amount
          FROM feeding_finance_invoices invoice
          WHERE invoice.school_id = s.school_id AND invoice.student_id = s.id
        ) invoice_total ON TRUE
        LEFT JOIN LATERAL (
          SELECT SUM(payment.amount) AS amount
          FROM feeding_finance_payments payment
          WHERE payment.school_id = s.school_id AND payment.student_id = s.id
        ) payment_total ON TRUE
        LEFT JOIN LATERAL (
          SELECT SUM(GREATEST(invoice.amount - GREATEST(
            LEAST(COALESCE(payment_total.amount, 0) - invoice.previous_invoices, invoice.amount), 0
          ), 0)) AS amount
          FROM (
            SELECT invoice.amount,
              COALESCE(SUM(invoice.amount) OVER (
                PARTITION BY invoice.school_id, invoice.student_id
                ORDER BY invoice.due_date, invoice.id
                ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
              ), 0) AS previous_invoices
            FROM feeding_finance_invoices invoice
            WHERE invoice.school_id = s.school_id AND invoice.student_id = s.id
              AND invoice.due_date < CURRENT_DATE
          ) invoice
        ) overdue_total ON TRUE
        WHERE ps.parent_id = ? AND s.status = 'active'
        ORDER BY s.full_name`, [academicYear, academicYear, parentId]),
      pool.query(`
        SELECT s.id AS studentId, s.full_name AS studentName,
          s.class_name AS className, fr.feeding_date AS date,
          fr.meal_type AS mealType, fr.served
        FROM parent_students ps
        JOIN students s ON s.id = ps.student_id AND s.school_id = ps.school_id
        JOIN feeding_records fr ON fr.student_id = s.id AND fr.school_id = s.school_id
        WHERE ps.parent_id = ? AND fr.feeding_date BETWEEN ? AND ?
        ORDER BY fr.feeding_date DESC, fr.meal_type, s.full_name`,
      [parentId, from, to]),
      pool.query(`
        SELECT plan_date::text AS date, meal_type AS mealType, menu, food_items AS foodItems
        FROM feeding_meal_plans
        WHERE plan_date BETWEEN ? AND ?
        ORDER BY plan_date, meal_type`, [from, to]),
    ]);
    res.json({ from, to, children, records, plans });
  });

  async function saveDaily(req, res, next) {
    if (!hasSchool(req, res)) return;
    const date = String(req.body?.date || '');
    const mealType = String(req.body?.mealType || '');
    const className = String(req.body?.className || '').trim();
    const records = req.body?.records;
    const notes = String(req.body?.notes || '').trim().slice(0, 2000);
    if (!validDate(date) || !MEAL_TYPES.includes(mealType) || !className || className.length > 100
      || !Array.isArray(records) || !records.length || records.length > 2000
      || records.some((record) => !positiveInteger(record.studentId) || typeof record.served !== 'boolean')) {
      return res.status(400).json({ error: 'Choose a valid date, meal and class, and provide a served status for each student.' });
    }
    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [roster] = await connection.query(
        "SELECT id FROM students WHERE class_name = ? AND status = 'active' ORDER BY id FOR UPDATE",
        [className],
      );
      if (req.user.role === 'teacher') {
        const [assignments] = await connection.query(`
          SELECT 1 FROM teacher_assignments ta
          JOIN classes c ON c.id = ta.class_id
          WHERE ta.teacher_id = ? AND c.name = ? LIMIT 1`,
        [positiveInteger(req.user.sub), className]);
        if (!assignments.length) {
          await connection.rollback();
          return res.status(403).json({ error: 'You can only record feeding for a class assigned to you.' });
        }
      }
      const rosterIds = new Set(roster.map((student) => Number(student.id)));
      const uniqueRecords = new Map(records.map((record) => [positiveInteger(record.studentId), record]));
      if (!roster.length || uniqueRecords.size !== roster.length
        || [...uniqueRecords.keys()].some((studentId) => !rosterIds.has(studentId))) {
        await connection.rollback();
        return res.status(400).json({ error: 'Submit exactly one serving status for every active student in this class.' });
      }
      for (const record of uniqueRecords.values()) {
        await connection.query(`
          INSERT INTO feeding_records (school_id, student_id, feeding_date, served, meal_type, recorded_by, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (student_id, feeding_date, meal_type)
          DO UPDATE SET served = EXCLUDED.served, recorded_by = EXCLUDED.recorded_by,
            notes = EXCLUDED.notes, school_id = EXCLUDED.school_id`,
        [positiveInteger(req.user.schoolId ?? req.user.school_id), positiveInteger(record.studentId),
          date, record.served, mealType, positiveInteger(req.user.sub), notes]);
      }
      await connection.commit();
      res.json({ message: `Saved ${uniqueRecords.size} ${mealType.toLowerCase()} feeding records.` });
    } catch (error) {
      if (connection) await connection.rollback();
      return next(error);
    } finally {
      connection?.release();
    }
  }

  router.post('/daily', authorize(...MANAGEMENT_ROLES, 'teacher'), saveDaily);
  router.post('/records', authorize(...MANAGEMENT_ROLES, 'teacher'), async (req, res, next) => {
    const studentId = positiveInteger(req.body?.studentId);
    const mealType = String(req.body?.mealType || '').trim();
    const date = dateOrDefault(req.body?.date, applicationDate());
    if (!studentId || !MEAL_TYPES.includes(mealType) || !validDate(date)
      || (req.body?.served !== undefined && typeof req.body.served !== 'boolean')) {
      return res.status(400).json({ error: 'Student, date and a valid meal type are required.' });
    }
    const [students] = await pool.query(`
      SELECT id, class_name AS className FROM students
      WHERE id = ? AND status = 'active'
        AND (? <> 'teacher' OR EXISTS (
          SELECT 1 FROM teacher_assignments ta JOIN classes c ON c.id = ta.class_id
          WHERE ta.teacher_id = ? AND c.name = students.class_name
        ))`,
    [studentId, req.user.role, positiveInteger(req.user.sub)]);
    if (!students.length && req.user.role === 'teacher') {
      return res.status(403).json({ error: 'You can only record feeding for a student in a class assigned to you.' });
    }
    if (!students.length) return res.status(404).json({ error: 'Active student not found.' });
    try {
      await pool.query(`
        INSERT INTO feeding_records (school_id, student_id, feeding_date, served, meal_type, recorded_by, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (student_id, feeding_date, meal_type)
        DO UPDATE SET served = EXCLUDED.served, recorded_by = EXCLUDED.recorded_by,
          notes = EXCLUDED.notes, school_id = EXCLUDED.school_id`,
      [positiveInteger(req.user.schoolId ?? req.user.school_id), studentId, date,
        req.body.served !== false, mealType, positiveInteger(req.user.sub),
        String(req.body.notes || '').trim().slice(0, 2000) || null]);
      res.status(201).json({ message: 'Feeding record saved.' });
    } catch (error) {
      return next(error);
    }
  });

  router.put('/daily/:id', authorize(...MANAGEMENT_ROLES, 'teacher'), async (req, res) => {
    const id = positiveInteger(req.params.id);
    if (!id || typeof req.body?.served !== 'boolean') return res.status(400).json({ error: 'Provide a valid feeding record and served status.' });
    const teacherFilter = req.user.role === 'teacher'
      ? ` AND EXISTS (
          SELECT 1 FROM students s
          JOIN teacher_assignments ta ON ta.teacher_id = ?
          JOIN classes c ON c.id = ta.class_id AND c.name = s.class_name
          WHERE s.id = feeding_records.student_id
        )`
      : '';
    const [result] = await pool.query(
      `UPDATE feeding_records SET served = ?, notes = ? WHERE id = ?${teacherFilter}`,
      req.user.role === 'teacher'
        ? [req.body.served, String(req.body.notes || '').trim().slice(0, 2000) || null, id, positiveInteger(req.user.sub)]
        : [req.body.served, String(req.body.notes || '').trim().slice(0, 2000) || null, id],
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Feeding record not found.' });
    res.json({ message: 'Feeding record updated.' });
  });

  router.delete('/daily/:id', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const id = positiveInteger(req.params.id);
    if (!id) return res.status(400).json({ error: 'Choose a valid feeding record.' });
    const [result] = await pool.query('DELETE FROM feeding_records WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Feeding record not found.' });
    res.json({ message: 'Feeding record deleted.' });
  });

  router.get('/meal-plans', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const values = [];
    let filters = '';
    if (req.query.from) {
      if (!validDate(req.query.from)) return res.status(400).json({ error: 'Choose a valid start date.' });
      values.push(req.query.from);
      filters += ` WHERE plan_date >= $${values.length}`;
    }
    if (req.query.to) {
      if (!validDate(req.query.to)) return res.status(400).json({ error: 'Choose a valid end date.' });
      values.push(req.query.to);
      filters += `${filters ? ' AND' : ' WHERE'} plan_date <= $${values.length}`;
    }
    const [plans] = await pool.query(`
    SELECT id, plan_date::text AS planDate, meal_type AS mealType, menu,
        food_items AS foodItems, estimated_students AS estimatedStudents,
        estimated_quantity AS estimatedQuantity, notes, created_at AS createdAt
      FROM feeding_meal_plans${filters} ORDER BY plan_date, meal_type`, values);
    res.json({ plans });
  });

  router.post('/meal-plans/week', authorize(...MANAGEMENT_ROLES), async (req, res, next) => {
    const weekStart = String(req.body?.weekStart || '');
    const meals = req.body?.meals;
    if (!validDate(weekStart) || new Date(`${weekStart}T00:00:00Z`).getUTCDay() !== 1
      || !meals || typeof meals !== 'object' || Array.isArray(meals)) {
      return res.status(400).json({ error: 'Choose a Monday and provide a weekly meal timetable.' });
    }
    const entries = [];
    for (let dayOffset = 0; dayOffset < 7; dayOffset += 1) {
      const date = new Date(`${weekStart}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + dayOffset);
      const planDate = date.toISOString().slice(0, 10);
      const dayMeals = meals[planDate];
      if (!dayMeals || typeof dayMeals !== 'object' || Array.isArray(dayMeals)) continue;
      for (const mealType of MEAL_TYPES) {
        const menu = String(dayMeals[mealType] || '').trim();
        if (!menu) continue;
        if (menu.length > 5000) return res.status(400).json({ error: 'Each meal menu must be 5,000 characters or fewer.' });
        entries.push({ planDate, mealType, menu });
      }
    }
    if (!entries.length) return res.status(400).json({ error: 'Add at least one meal to the weekly timetable.' });

    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      await connection.query(
        'SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))',
        [String(positiveInteger(req.user.schoolId ?? req.user.school_id)), weekStart],
      );
      const weekEnd = new Date(`${weekStart}T00:00:00Z`);
      weekEnd.setUTCDate(weekEnd.getUTCDate() + 6);
      if (!(await mealPlanWeekIsOpen(connection, weekStart))) {
        await connection.rollback();
        return res.status(409).json({ error: 'This week is complete. Its meal plan is locked in Feeding Reports.' });
      }
      await connection.query(
        'DELETE FROM feeding_meal_plans WHERE plan_date BETWEEN ? AND ?',
        [weekStart, weekEnd.toISOString().slice(0, 10)],
      );
      for (const entry of entries) {
        await connection.query(`
          INSERT INTO feeding_meal_plans
            (school_id, plan_date, meal_type, menu, created_by)
          VALUES (?, ?, ?, ?, ?)`,
        [positiveInteger(req.user.schoolId ?? req.user.school_id), entry.planDate,
          entry.mealType, entry.menu, positiveInteger(req.user.sub)]);
      }
      const [savedPlans] = await connection.query(`
        SELECT id, plan_date::text AS planDate, meal_type AS mealType, menu
        FROM feeding_meal_plans
        WHERE plan_date BETWEEN ? AND ?
        ORDER BY plan_date, meal_type`,
      [weekStart, weekEnd.toISOString().slice(0, 10)]);
      await connection.commit();
      res.json({
        message: `Saved the weekly meal plan with ${entries.length} meals.`,
        savedMeals: entries.length,
        plans: savedPlans,
      });
    } catch (error) {
      if (connection) await connection.rollback();
      return next(error);
    } finally {
      connection?.release();
    }
  });

  function mealPlanInput(body) {
    const planDate = String(body?.planDate || '');
    const mealType = String(body?.mealType || '');
    const menu = String(body?.menu || '').trim();
    const estimatedStudents = Number(body?.estimatedStudents || 0);
    const estimatedQuantity = Number(body?.estimatedQuantity || 0);
    if (!validDate(planDate) || !MEAL_TYPES.includes(mealType) || !menu || menu.length > 5000
      || !Number.isSafeInteger(estimatedStudents) || estimatedStudents < 0
      || !Number.isFinite(estimatedQuantity) || estimatedQuantity < 0) return null;
    return {
      planDate, mealType, menu, foodItems: parseFoodItems(body.foodItems),
      estimatedStudents, estimatedQuantity, notes: String(body.notes || '').trim().slice(0, 2000) || null,
    };
  }

  router.post('/meal-plans', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const plan = mealPlanInput(req.body);
    if (!plan) return res.status(400).json({ error: 'Enter a valid date, meal, menu and non-negative student and quantity estimates.' });
    if (!(await mealPlanWeekIsOpen(pool, plan.planDate))) {
      return res.status(409).json({ error: 'This week is complete. Its meal plan is locked in Feeding Reports.' });
    }
    const [result] = await pool.query(`
      INSERT INTO feeding_meal_plans
        (school_id, plan_date, meal_type, menu, food_items, estimated_students, estimated_quantity, notes, created_by)
      VALUES (?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?)`,
    [positiveInteger(req.user.schoolId ?? req.user.school_id), plan.planDate, plan.mealType, plan.menu,
      JSON.stringify(plan.foodItems), plan.estimatedStudents, plan.estimatedQuantity, plan.notes, positiveInteger(req.user.sub)]);
    res.status(201).json({ id: result.insertId, message: 'Meal plan created.' });
  });

  router.put('/meal-plans/:id', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const id = positiveInteger(req.params.id);
    const plan = mealPlanInput(req.body);
    if (!id || !plan) return res.status(400).json({ error: 'Enter a valid date, meal, menu and non-negative student and quantity estimates.' });
    const [[existingPlan]] = await pool.query(
      'SELECT plan_date AS planDate FROM feeding_meal_plans WHERE id = ?', [id],
    );
    if (!existingPlan) return res.status(404).json({ error: 'Meal plan not found.' });
    if (!(await mealPlanWeekIsOpen(pool, existingPlan.planDate))
      || !(await mealPlanWeekIsOpen(pool, plan.planDate))) {
      return res.status(409).json({ error: 'Completed weekly meal plans are locked in Feeding Reports.' });
    }
    const [result] = await pool.query(`
      UPDATE feeding_meal_plans SET plan_date = ?, meal_type = ?, menu = ?, food_items = ?::jsonb,
        estimated_students = ?, estimated_quantity = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
    [plan.planDate, plan.mealType, plan.menu, JSON.stringify(plan.foodItems), plan.estimatedStudents,
      plan.estimatedQuantity, plan.notes, id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Meal plan not found.' });
    res.json({ message: 'Meal plan updated.' });
  });

  router.delete('/meal-plans/:id', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const id = positiveInteger(req.params.id);
    if (!id) return res.status(400).json({ error: 'Choose a valid meal plan.' });
    const [[existingPlan]] = await pool.query(
      'SELECT plan_date AS planDate FROM feeding_meal_plans WHERE id = ?', [id],
    );
    if (!existingPlan) return res.status(404).json({ error: 'Meal plan not found.' });
    if (!(await mealPlanWeekIsOpen(pool, existingPlan.planDate))) {
      return res.status(409).json({ error: 'Completed weekly meal plans are locked in Feeding Reports.' });
    }
    const [result] = await pool.query('DELETE FROM feeding_meal_plans WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Meal plan not found.' });
    res.json({ message: 'Meal plan deleted.' });
  });

  router.get('/food-items', authorize(...MANAGEMENT_ROLES), async (_req, res) => {
    const [items] = await pool.query(`
      SELECT item.id, item.food_name AS foodName, item.category, item.unit,
        item.current_quantity AS currentQuantity, item.minimum_stock AS minimumStock,
        item.maximum_stock AS maximumStock, item.unit_cost AS unitCost,
        COALESCE(movement.stock_in, 0) AS totalStockIn,
        COALESCE(movement.stock_out, 0) AS totalStockOut,
        COALESCE(movement.supply_cost, 0) AS totalSupplyCost,
        COALESCE(movement.used_cost, 0) AS totalUsedCost,
        item.current_quantity * item.unit_cost AS remainingStockValue,
        COALESCE(movement.supply_cost, 0) AS totalCost,
        CASE WHEN item.current_quantity <= 0 THEN 'STOCK END' ELSE 'AVAILABLE' END AS stockEndStatus,
        item.supplier_id AS supplierId, supplier.supplier_name AS supplierName,
        item.expiry_date AS expiryDate, item.status, item.notes,
        CASE WHEN item.current_quantity <= 0 THEN 'Out of Stock'
          WHEN item.current_quantity <= item.minimum_stock THEN 'Low Stock' ELSE 'In Stock' END AS stockStatus
      FROM feeding_food_items item
      LEFT JOIN feeding_suppliers supplier ON supplier.id = item.supplier_id
      LEFT JOIN LATERAL (
        SELECT
          SUM(tx.quantity) FILTER (WHERE tx.transaction_type = 'in') AS stock_in,
          SUM(tx.quantity) FILTER (WHERE tx.transaction_type = 'out') AS stock_out,
          SUM(tx.quantity * COALESCE(NULLIF(tx.unit_cost, 0), item.unit_cost))
            FILTER (WHERE tx.transaction_type = 'in' AND tx.reason <> 'Stock adjustment') AS supply_cost,
          SUM(tx.quantity * COALESCE(NULLIF(tx.unit_cost, 0), item.unit_cost))
            FILTER (WHERE tx.transaction_type = 'out' AND tx.reason <> 'Stock adjustment') AS used_cost
        FROM feeding_stock_transactions tx
        WHERE tx.food_item_id = item.id
      ) movement ON TRUE
      ORDER BY item.food_name`);
    res.json({ items });
  });

  function foodItemInput(body) {
    const foodName = String(body?.foodName ?? body?.itemName ?? '').trim();
    const category = String(body?.category || 'Other').trim();
    const unit = String(body?.unit || '').trim();
    const currentQuantity = Number(body?.currentQuantity ?? body?.quantity ?? 0);
    const minimumStock = Number(body?.minimumStock ?? body?.reorderLevel ?? 0);
    const maximumStock = body?.maximumStock === '' || body?.maximumStock == null ? null : Number(body.maximumStock);
    const unitCost = Number(body?.unitCost || 0);
    const supplierId = body?.supplierId ? positiveInteger(body.supplierId) : null;
    const expiryDate = body?.expiryDate || null;
    if (!foodName || foodName.length > 160 || !category || category.length > 100
      || !unit || unit.length > 30 || !Number.isFinite(currentQuantity) || currentQuantity < 0
      || !Number.isFinite(minimumStock) || minimumStock < 0
      || (maximumStock != null && (!Number.isFinite(maximumStock) || maximumStock < 0))
      || !Number.isFinite(unitCost) || unitCost < 0
      || (body?.supplierId && !supplierId) || (expiryDate && !validDate(String(expiryDate)))) return null;
    return {
      foodName, category, unit, currentQuantity, minimumStock, maximumStock, unitCost,
      supplierId, expiryDate, status: body?.status === 'inactive' ? 'inactive' : 'active',
      notes: String(body?.notes || '').trim().slice(0, 2000) || null,
    };
  }

  router.post('/food-items', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const item = foodItemInput(req.body);
    if (!item) return res.status(400).json({ error: 'Enter a valid food name, category, unit, quantities and unit cost.' });
    if (!(await supplierIsInSchool(item.supplierId))) return res.status(400).json({ error: 'Choose a supplier in your school.' });
    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [result] = await connection.query(`
        INSERT INTO feeding_food_items
          (school_id, food_name, category, unit, current_quantity, minimum_stock, maximum_stock,
           unit_cost, supplier_id, expiry_date, status, notes, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [positiveInteger(req.user.schoolId ?? req.user.school_id), item.foodName, item.category, item.unit,
        item.currentQuantity, item.minimumStock, item.maximumStock, item.unitCost, item.supplierId,
        item.expiryDate, item.status, item.notes, positiveInteger(req.user.sub)]);
      if (item.currentQuantity > 0) {
        const [stockTransaction] = await connection.query(`
          INSERT INTO feeding_stock_transactions
            (school_id, food_item_id, transaction_type, quantity, unit_cost, supplier_id, occurred_at, reason, recorded_by)
          VALUES (?, ?, 'in', ?, ?, ?, (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Kigali')::date, 'Opening stock', ?)`,
        [positiveInteger(req.user.schoolId ?? req.user.school_id), result.insertId,
          item.currentQuantity, item.unitCost, item.supplierId, positiveInteger(req.user.sub)]);
        const openingCost = item.currentQuantity * item.unitCost;
        if (openingCost > 0) {
          await connection.query(`
            INSERT INTO feeding_expenses
              (school_id, expense_date, category, description, amount, supplier_id, recorded_by, stock_transaction_id)
            VALUES (?, (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Kigali')::date, 'Food Purchase', ?, ?, ?, ?, ?)`,
          [positiveInteger(req.user.schoolId ?? req.user.school_id),
            `Opening stock: ${item.foodName}`, openingCost, item.supplierId, positiveInteger(req.user.sub), stockTransaction.insertId]);
        }
      }
      await connection.commit();
      res.status(201).json({ id: result.insertId, message: 'Food item created.' });
    } catch (error) {
      if (connection) await connection.rollback();
      throw error;
    } finally {
      connection?.release();
    }
  });

  router.put('/food-items/:id', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const id = positiveInteger(req.params.id);
    const item = foodItemInput(req.body);
    if (!id || !item) return res.status(400).json({ error: 'Enter a valid food name, category, unit, quantities and unit cost.' });
    if (!(await supplierIsInSchool(item.supplierId))) return res.status(400).json({ error: 'Choose a supplier in your school.' });
    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [[existing]] = await connection.query(
        'SELECT current_quantity AS currentQuantity FROM feeding_food_items WHERE id = ? FOR UPDATE',
        [id],
      );
      if (!existing) {
        await connection.rollback();
        return res.status(404).json({ error: 'Food item not found.' });
      }
      await connection.query(`
        UPDATE feeding_food_items SET food_name = ?, category = ?, unit = ?, current_quantity = ?,
          minimum_stock = ?, maximum_stock = ?, unit_cost = ?, supplier_id = ?, expiry_date = ?,
          status = ?, notes = ? WHERE id = ?`,
      [item.foodName, item.category, item.unit, item.currentQuantity, item.minimumStock,
        item.maximumStock, item.unitCost, item.supplierId, item.expiryDate, item.status, item.notes, id]);
      const difference = item.currentQuantity - Number(existing.currentQuantity);
      if (difference !== 0) {
        await connection.query(`
          INSERT INTO feeding_stock_transactions
            (school_id, food_item_id, transaction_type, quantity, unit_cost, supplier_id, reason, recorded_by)
          VALUES (?, ?, ?, ?, ?, ?, 'Stock adjustment', ?)`,
        [positiveInteger(req.user.schoolId ?? req.user.school_id), id, difference > 0 ? 'in' : 'out',
          Math.abs(difference), item.unitCost, item.supplierId, positiveInteger(req.user.sub)]);
      }
      await connection.commit();
      res.json({ message: 'Food item updated.' });
    } catch (error) {
      if (connection) await connection.rollback();
      throw error;
    } finally {
      connection?.release();
    }
  });

  router.delete('/food-items/:id', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const id = positiveInteger(req.params.id);
    if (!id) return res.status(400).json({ error: 'Choose a valid food item.' });
    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [[item]] = await connection.query(
        'SELECT id FROM feeding_food_items WHERE id = ? FOR UPDATE', [id],
      );
      if (!item) {
        await connection.rollback();
        return res.status(404).json({ error: 'Food item not found.' });
      }
      const [[history]] = await connection.query(
        'SELECT EXISTS (SELECT 1 FROM feeding_stock_transactions WHERE food_item_id = ?) AS hasStockHistory',
        [id],
      );
      if (history.hasStockHistory) {
        await connection.query(
          "UPDATE feeding_food_items SET status = 'inactive' WHERE id = ?", [id],
        );
        await connection.commit();
        return res.json({
          message: 'Food item archived because it has stock history. Existing stock operations and reports are preserved.',
        });
      }
      await connection.query('DELETE FROM feeding_food_items WHERE id = ?', [id]);
      await connection.commit();
      return res.json({ message: 'Food item deleted.' });
    } catch (error) {
      if (connection) await connection.rollback();
      if (error.code === '23503') {
        return res.status(409).json({ error: 'This food item has related records and cannot be deleted.' });
      }
      throw error;
    } finally {
      connection?.release();
    }
  });

  router.get('/stock', authorize(...MANAGEMENT_ROLES), async (_req, res) => {
    const [stock] = await pool.query(`
      SELECT id, food_name AS itemName, food_name AS foodName, category,
        current_quantity AS quantity, unit,
        minimum_stock AS reorderLevel, current_quantity AS currentQuantity, minimum_stock AS minimumStock,
        maximum_stock AS maximumStock, unit_cost AS unitCost, supplier_id AS supplierId,
        expiry_date AS expiryDate,
        COALESCE(movement.stock_in, 0) AS stockIn, COALESCE(movement.stock_out, 0) AS stockOut,
        COALESCE(movement.stock_in, 0) - COALESCE(movement.stock_out, 0) AS remainingQuantity,
        CASE WHEN COALESCE(movement.stock_in, 0) - COALESCE(movement.stock_out, 0) <= 0 THEN 'Out of Stock'
          WHEN COALESCE(movement.stock_in, 0) - COALESCE(movement.stock_out, 0) <= minimum_stock THEN 'Low Stock' ELSE 'In Stock' END AS stockStatus
      FROM feeding_food_items
      LEFT JOIN (
        SELECT food_item_id,
          SUM(quantity) FILTER (WHERE transaction_type = 'in') AS stock_in,
          SUM(quantity) FILTER (WHERE transaction_type = 'out') AS stock_out
        FROM feeding_stock_transactions GROUP BY food_item_id
      ) movement ON movement.food_item_id = feeding_food_items.id
      WHERE status = 'active'
      ORDER BY (COALESCE(movement.stock_in, 0) - COALESCE(movement.stock_out, 0)), food_name`);
    res.json({ stock, summary: summarizeStock(stock) });
  });

  router.post('/stock', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const item = foodItemInput(req.body);
    if (!item) return res.status(400).json({ error: 'Enter a valid item name, unit and non-negative quantity.' });
    if (!(await supplierIsInSchool(item.supplierId))) return res.status(400).json({ error: 'Choose a supplier in your school.' });
    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [result] = await connection.query(`
        INSERT INTO feeding_food_items
          (school_id, food_name, category, unit, current_quantity, minimum_stock,
           unit_cost, supplier_id, expiry_date, notes, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [positiveInteger(req.user.schoolId ?? req.user.school_id), item.foodName, item.category,
        item.unit, item.currentQuantity, item.minimumStock, item.unitCost, item.supplierId,
        item.expiryDate, item.notes, positiveInteger(req.user.sub)]);
      if (item.currentQuantity > 0) {
        const [stockTransaction] = await connection.query(`
          INSERT INTO feeding_stock_transactions
            (school_id, food_item_id, transaction_type, quantity, unit_cost, supplier_id, occurred_at, reason, recorded_by)
          VALUES (?, ?, 'in', ?, ?, ?, (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Kigali')::date, 'Opening stock', ?)`,
        [positiveInteger(req.user.schoolId ?? req.user.school_id), result.insertId,
          item.currentQuantity, item.unitCost, item.supplierId, positiveInteger(req.user.sub)]);
        const openingCost = item.currentQuantity * item.unitCost;
        if (openingCost > 0) {
          await connection.query(`
            INSERT INTO feeding_expenses
              (school_id, expense_date, category, description, amount, supplier_id, recorded_by, stock_transaction_id)
            VALUES (?, (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Kigali')::date, 'Food Purchase', ?, ?, ?, ?, ?)`,
          [positiveInteger(req.user.schoolId ?? req.user.school_id),
            `Opening stock: ${item.foodName}`, openingCost, item.supplierId,
            positiveInteger(req.user.sub), stockTransaction.insertId]);
        }
      }
      await connection.commit();
      res.status(201).json({ id: result.insertId, message: 'Feeding stock saved.' });
    } catch (error) {
      if (connection) await connection.rollback();
      throw error;
    } finally {
      connection?.release();
    }
  });

  async function stockMovement(req, res, next, transactionType) {
    const foodItemId = positiveInteger(req.body?.foodItemId ?? req.body?.itemId);
    const quantity = Number(req.body?.quantity);
    const occurredAt = dateOrDefault(req.body?.dateReceived ?? req.body?.date, applicationDate());
    const supplierId = req.body?.supplierId ? positiveInteger(req.body.supplierId) : null;
    const unitCost = Number(req.body?.purchasePrice ?? req.body?.unitCost ?? 0);
    const reason = String(req.body?.reason || (transactionType === 'in' ? 'Stock received' : '')).trim();
    const mealType = req.body?.mealType ? String(req.body.mealType) : null;
    if (!foodItemId || !Number.isFinite(quantity) || quantity <= 0 || !validDate(occurredAt)
      || !Number.isFinite(unitCost) || unitCost < 0 || !reason || reason.length > 240
      || (supplierId && !positiveInteger(supplierId))
      || (mealType && !MEAL_TYPES.includes(mealType))) {
      return res.status(400).json({ error: 'Enter a valid item, positive quantity, date, reason and purchase price.' });
    }
    if (req.body?.expiryDate && !validDate(String(req.body.expiryDate))) return res.status(400).json({ error: 'Choose a valid expiry date.' });
    if (!(await supplierIsInSchool(supplierId))) return res.status(400).json({ error: 'Choose a supplier in your school.' });
    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [[item]] = await connection.query(
        'SELECT id, current_quantity AS currentQuantity, unit_cost AS unitCost FROM feeding_food_items WHERE id = ? AND status = ? FOR UPDATE',
        [foodItemId, 'active'],
      );
      if (!item) {
        await connection.rollback();
        return res.status(404).json({ error: 'Active food item not found.' });
      }
      if (transactionType === 'out' && quantity > Number(item.currentQuantity)) {
        await connection.rollback();
        return res.status(409).json({ error: 'Stock out quantity cannot exceed available stock.' });
      }
      if (transactionType === 'out') {
        const [[datedBalance]] = await connection.query(`
          SELECT COALESCE(SUM(CASE WHEN transaction_type = 'in' THEN quantity ELSE -quantity END), 0) AS available
          FROM feeding_stock_transactions
          WHERE food_item_id = ? AND occurred_at <= ?`,
        [foodItemId, occurredAt]);
        if (quantity > Number(datedBalance.available)) {
          await connection.rollback();
          return res.status(409).json({ error: 'Stock out quantity cannot exceed the stock available on the selected date.' });
        }
      }
      const transactionUnitCost = transactionType === 'out' ? Number(item.unitCost) : unitCost;
      await connection.query(
        'UPDATE feeding_food_items SET current_quantity = current_quantity + ? WHERE id = ?',
        [transactionType === 'in' ? quantity : -quantity, foodItemId],
      );
      const [result] = await connection.query(`
        INSERT INTO feeding_stock_transactions
          (school_id, food_item_id, transaction_type, quantity, unit_cost, supplier_id,
           occurred_at, expiry_date, reference_number, meal_type, reason, notes, recorded_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [positiveInteger(req.user.schoolId ?? req.user.school_id), foodItemId, transactionType,
        quantity, transactionUnitCost, supplierId, occurredAt, req.body?.expiryDate || null,
        String(req.body?.referenceNumber || '').trim().slice(0, 120) || null,
        mealType, reason, String(req.body?.notes || '').trim().slice(0, 2000) || null,
        positiveInteger(req.user.sub)]);
      if (transactionType === 'in' && transactionUnitCost > 0) {
        await connection.query(`
          INSERT INTO feeding_expenses
            (school_id, expense_date, category, description, amount, payment_method,
             supplier_id, reference_number, notes, recorded_by, stock_transaction_id)
          VALUES (?, ?, 'Food Purchase', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [positiveInteger(req.user.schoolId ?? req.user.school_id), occurredAt,
          `Food purchase: ${reason}`, quantity * transactionUnitCost,
          String(req.body?.paymentMethod || 'Other').slice(0, 60), supplierId,
          String(req.body?.referenceNumber || '').trim().slice(0, 120) || null,
          String(req.body?.notes || '').trim().slice(0, 2000) || null,
          positiveInteger(req.user.sub), result.insertId]);
      }
      if (req.body?.expiryDate) {
        await connection.query('UPDATE feeding_food_items SET expiry_date = ? WHERE id = ?', [req.body.expiryDate, foodItemId]);
      }
      await connection.commit();
      res.status(201).json({
        id: result.insertId,
        message: transactionType === 'in' ? 'Food stock received.' : 'Food stock usage recorded.',
      });
    } catch (error) {
      if (connection) await connection.rollback();
      return next(error);
    } finally {
      connection?.release();
    }
  }

  router.post('/stock/in', authorize(...MANAGEMENT_ROLES), (req, res, next) => stockMovement(req, res, next, 'in'));
  router.post('/stock/out', authorize(...MANAGEMENT_ROLES, 'teacher'), (req, res, next) => stockMovement(req, res, next, 'out'));

  async function ledgerBalance(connection, foodItemId, replacement = null, omittedId = null) {
    const [operations] = await connection.query(`
      SELECT id, transaction_type AS transactionType, quantity, occurred_at::text AS occurredAt
      FROM feeding_stock_transactions
      WHERE food_item_id = ?`, [foodItemId]);
    const ledger = operations
      .filter((operation) => String(operation.id) !== String(omittedId))
      .map((operation) => ({
        id: String(operation.id),
        transactionType: operation.transactionType,
        quantity: Number(operation.quantity),
        occurredAt: dateString(operation.occurredAt),
      }));
    if (replacement) ledger.push(replacement);
    ledger.sort((left, right) => left.occurredAt.localeCompare(right.occurredAt)
      || (BigInt(left.id) < BigInt(right.id) ? -1 : BigInt(left.id) > BigInt(right.id) ? 1 : 0));
    let balance = 0;
    for (const operation of ledger) {
      balance += operation.transactionType === 'in' ? operation.quantity : -operation.quantity;
      if (balance < -0.000001) return null;
    }
    return Math.max(0, balance);
  }

  function stockTransactionInput(body) {
    const transactionType = String(body?.transactionType || '');
    const quantity = Number(body?.quantity);
    const unitCost = Number(body?.unitCost);
    const occurredAt = String(body?.date || '');
    const supplierId = body?.supplierId ? positiveInteger(body.supplierId) : null;
    const reason = String(body?.reason || '').trim();
    const mealType = body?.mealType ? String(body.mealType) : null;
    const expiryDate = body?.expiryDate ? String(body.expiryDate) : null;
    if (!['in', 'out'].includes(transactionType) || !Number.isFinite(quantity) || quantity <= 0
      || !Number.isFinite(unitCost) || unitCost < 0 || !validDate(occurredAt)
      || !reason || reason.length > 240 || (body?.supplierId && !supplierId)
      || (mealType && !MEAL_TYPES.includes(mealType))
      || (expiryDate && !validDate(expiryDate))) return null;
    return {
      transactionType, quantity, unitCost, occurredAt, supplierId, reason, mealType, expiryDate,
      referenceNumber: String(body?.referenceNumber || '').trim().slice(0, 120) || null,
      notes: String(body?.notes || '').trim().slice(0, 2000) || null,
      paymentMethod: String(body?.paymentMethod || 'Other').trim().slice(0, 60) || 'Other',
    };
  }

  async function hasUnlinkedPurchaseExpense(connection, transaction) {
    if (transaction.transactionType !== 'in' || transaction.reason === 'Stock adjustment') return false;
    const description = transaction.reason === 'Opening stock'
      ? `Opening stock: ${transaction.foodName}`
      : `Food purchase: ${transaction.reason}`;
    const [expenses] = await connection.query(`
      SELECT id FROM feeding_expenses
      WHERE stock_transaction_id IS NULL
        AND category = 'Food Purchase'
        AND expense_date = ?
        AND description = ?
        AND supplier_id IS NOT DISTINCT FROM ?
        AND recorded_by = ?`,
    [transaction.occurredAt, description, transaction.supplierId, transaction.recordedBy]);
    return expenses.length > 0;
  }

  router.put('/stock/transactions/:id', authorize(...MANAGEMENT_ROLES), async (req, res, next) => {
    const id = positiveInteger(req.params.id);
    const input = stockTransactionInput(req.body);
    if (!id || !input) return res.status(400).json({ error: 'Enter a valid operation type, quantity, unit cost, date and reason.' });
    if (!(await supplierIsInSchool(input.supplierId))) return res.status(400).json({ error: 'Choose a supplier in your school.' });
    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [[existing]] = await connection.query(`
        SELECT id, food_item_id AS foodItemId, transaction_type AS transactionType,
          quantity, unit_cost AS unitCost, supplier_id AS supplierId,
          occurred_at::text AS occurredAt, reason, recorded_by AS recordedBy
        FROM feeding_stock_transactions WHERE id = ? FOR UPDATE`, [id]);
      if (!existing) {
        await connection.rollback();
        return res.status(404).json({ error: 'Stock operation not found.' });
      }
      const [[item]] = await connection.query(`
        SELECT id, food_name AS foodName
        FROM feeding_food_items WHERE id = ? FOR UPDATE`, [existing.foodItemId]);
      if (!item) {
        await connection.rollback();
        return res.status(404).json({ error: 'Food item not found.' });
      }
      existing.foodName = item.foodName;
      existing.occurredAt = dateString(existing.occurredAt);
      if (await hasUnlinkedPurchaseExpense(connection, existing)) {
        await connection.rollback();
        return res.status(409).json({ error: 'A legacy purchase payment could not be linked safely. Reconcile that payment before editing this stock-in operation.' });
      }
      const replacement = {
        id: String(id),
        transactionType: input.transactionType,
        quantity: input.quantity,
        occurredAt: input.occurredAt,
      };
      const newBalance = await ledgerBalance(connection, existing.foodItemId, replacement, id);
      if (newBalance == null) {
        await connection.rollback();
        return res.status(409).json({ error: 'This edit would make stock negative during the operation history.' });
      }
      await connection.query(`
        UPDATE feeding_stock_transactions
        SET transaction_type = ?, quantity = ?, unit_cost = ?, supplier_id = ?,
          occurred_at = ?, expiry_date = ?, reference_number = ?, meal_type = ?,
          reason = ?, notes = ?
        WHERE id = ?`,
      [input.transactionType, input.quantity, input.unitCost, input.supplierId,
        input.occurredAt, input.expiryDate, input.referenceNumber, input.mealType,
        input.reason, input.notes, id]);
      await connection.query('UPDATE feeding_food_items SET current_quantity = ? WHERE id = ?', [newBalance, existing.foodItemId]);

      const [[linkedExpense]] = await connection.query(
        'SELECT id FROM feeding_expenses WHERE stock_transaction_id = ? FOR UPDATE', [id],
      );
      const supplyAmount = input.transactionType === 'in' && input.reason !== 'Stock adjustment'
        ? input.quantity * input.unitCost : 0;
      if (supplyAmount > 0) {
        if (linkedExpense) {
          await connection.query(`
            UPDATE feeding_expenses
            SET expense_date = ?, category = 'Food Purchase', description = ?, amount = ?,
              payment_method = ?, supplier_id = ?, reference_number = ?, notes = ?
            WHERE id = ?`,
          [input.occurredAt, `Food purchase: ${input.reason}`, supplyAmount, input.paymentMethod,
            input.supplierId, input.referenceNumber, input.notes, linkedExpense.id]);
        } else {
          await connection.query(`
            INSERT INTO feeding_expenses
              (school_id, expense_date, category, description, amount, payment_method,
               supplier_id, reference_number, notes, recorded_by, stock_transaction_id)
            VALUES (?, ?, 'Food Purchase', ?, ?, ?, ?, ?, ?, ?, ?)`,
          [positiveInteger(req.user.schoolId ?? req.user.school_id), input.occurredAt,
            `Food purchase: ${input.reason}`, supplyAmount, input.paymentMethod,
            input.supplierId, input.referenceNumber, input.notes,
            positiveInteger(req.user.sub), id]);
        }
      } else if (linkedExpense) {
        await connection.query('DELETE FROM feeding_expenses WHERE id = ?', [linkedExpense.id]);
      }
      await connection.commit();
      res.json({ message: 'Stock operation updated.' });
    } catch (error) {
      if (connection) await connection.rollback();
      return next(error);
    } finally {
      connection?.release();
    }
  });

  router.delete('/stock/transactions/:id', authorize(...MANAGEMENT_ROLES), async (req, res, next) => {
    const id = positiveInteger(req.params.id);
    if (!id) return res.status(400).json({ error: 'Choose a valid stock operation.' });
    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [[existing]] = await connection.query(`
        SELECT id, food_item_id AS foodItemId, transaction_type AS transactionType,
          quantity, unit_cost AS unitCost, supplier_id AS supplierId,
          occurred_at::text AS occurredAt, reason, recorded_by AS recordedBy
        FROM feeding_stock_transactions WHERE id = ? FOR UPDATE`, [id]);
      if (!existing) {
        await connection.rollback();
        return res.status(404).json({ error: 'Stock operation not found.' });
      }
      const [[item]] = await connection.query(`
        SELECT id, food_name AS foodName FROM feeding_food_items WHERE id = ? FOR UPDATE`, [existing.foodItemId]);
      if (!item) {
        await connection.rollback();
        return res.status(404).json({ error: 'Food item not found.' });
      }
      existing.foodName = item.foodName;
      existing.occurredAt = dateString(existing.occurredAt);
      if (await hasUnlinkedPurchaseExpense(connection, existing)) {
        await connection.rollback();
        return res.status(409).json({ error: 'A legacy purchase payment could not be linked safely. Reconcile that payment before deleting this stock-in operation.' });
      }
      const newBalance = await ledgerBalance(connection, existing.foodItemId, null, id);
      if (newBalance == null) {
        await connection.rollback();
        return res.status(409).json({ error: 'This operation cannot be deleted because it would make stock negative during the remaining history.' });
      }
      await connection.query('DELETE FROM feeding_expenses WHERE stock_transaction_id = ?', [id]);
      await connection.query('DELETE FROM feeding_stock_transactions WHERE id = ?', [id]);
      await connection.query('UPDATE feeding_food_items SET current_quantity = ? WHERE id = ?', [newBalance, existing.foodItemId]);
      await connection.commit();
      res.json({ message: 'Stock operation deleted.' });
    } catch (error) {
      if (connection) await connection.rollback();
      return next(error);
    } finally {
      connection?.release();
    }
  });

  router.get('/stock/transactions', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const values = [];
    const filters = [];
    const transactionFilters = [];
    if (req.query.from) {
      if (!validDate(req.query.from)) return res.status(400).json({ error: 'Choose a valid start date.' });
      values.push(req.query.from);
      filters.push(`date >= $${values.length}`);
      transactionFilters.push(`tx.occurred_at >= $${values.length}`);
    }
    if (req.query.to) {
      if (!validDate(req.query.to)) return res.status(400).json({ error: 'Choose a valid end date.' });
      values.push(req.query.to);
      filters.push(`date <= $${values.length}`);
      transactionFilters.push(`tx.occurred_at <= $${values.length}`);
    }
    if (req.query.from && req.query.to && req.query.from > req.query.to) {
      return res.status(400).json({ error: 'The start date must be on or before the end date.' });
    }
    const [[transactions], [periodRows]] = await Promise.all([
      pool.query(`
      WITH operations AS (
        SELECT tx.id, tx.food_item_id AS foodItemId, item.food_name AS foodName,
          tx.transaction_type AS transactionType, tx.quantity, item.unit,
          CASE WHEN tx.transaction_type = 'out' THEN COALESCE(NULLIF(tx.unit_cost, 0), item.unit_cost)
            ELSE tx.unit_cost END AS unitCost,
          CASE WHEN tx.transaction_type = 'out' AND tx.reason <> 'Stock adjustment'
            THEN tx.quantity * COALESCE(NULLIF(tx.unit_cost, 0), item.unit_cost) ELSE 0 END AS usableCost,
          CASE WHEN tx.transaction_type = 'in' AND tx.reason <> 'Stock adjustment'
            THEN tx.quantity * COALESCE(NULLIF(tx.unit_cost, 0), item.unit_cost) ELSE 0 END AS currentCost,
          SUM(CASE WHEN tx.transaction_type = 'in' THEN tx.quantity ELSE -tx.quantity END)
            OVER (PARTITION BY tx.food_item_id ORDER BY tx.occurred_at, tx.id
              ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS stockEnd,
          item.unit_cost AS itemUnitCost, item.minimum_stock AS minimumStock,
          item.maximum_stock AS maximumStock,
          CASE WHEN item.maximum_stock IS NULL OR item.minimum_stock IS NULL THEN 'Stock limits not set'
            WHEN item.maximum_stock > item.minimum_stock THEN 'Within stock range'
            WHEN item.minimum_stock > item.maximum_stock THEN 'Minimum exceeds maximum'
            ELSE 'Stock limits are equal' END AS limitStatus,
          tx.supplier_id AS supplierId, supplier.supplier_name AS supplierName,
          tx.occurred_at AS date, tx.created_at AS createdAt,
          tx.expiry_date AS expiryDate,
          tx.reference_number AS referenceNumber, tx.meal_type AS mealType, tx.reason, tx.notes,
          purchase.payment_method AS paymentMethod,
          recorder.full_name AS recordedBy
        FROM feeding_stock_transactions tx
        JOIN feeding_food_items item ON item.id = tx.food_item_id
        JOIN users recorder ON recorder.id = tx.recorded_by
        LEFT JOIN feeding_suppliers supplier ON supplier.id = tx.supplier_id
        LEFT JOIN feeding_expenses purchase ON purchase.stock_transaction_id = tx.id
      )
      SELECT * FROM operations
      ${filters.length ? `WHERE ${filters.join(' AND ')}` : ''}
      ORDER BY date DESC, id DESC`, values),
      pool.query(`
        SELECT item.unit,
          COALESCE(SUM(tx.quantity) FILTER (WHERE tx.transaction_type = 'in'), 0) AS stockIn,
          COALESCE(SUM(tx.quantity) FILTER (WHERE tx.transaction_type = 'out'), 0) AS stockOut,
          COALESCE(SUM(CASE WHEN tx.transaction_type = 'out' AND tx.reason <> 'Stock adjustment'
            THEN tx.quantity * COALESCE(NULLIF(tx.unit_cost, 0), item.unit_cost) ELSE 0 END), 0) AS usableCost,
          COALESCE(SUM(CASE WHEN tx.transaction_type = 'in' AND tx.reason <> 'Stock adjustment'
            THEN tx.quantity * COALESCE(NULLIF(tx.unit_cost, 0), item.unit_cost) ELSE 0 END), 0) AS currentCost
        FROM feeding_stock_transactions tx
        JOIN feeding_food_items item ON item.id = tx.food_item_id
        ${transactionFilters.length ? `WHERE ${transactionFilters.join(' AND ')}` : ''}
        GROUP BY item.unit ORDER BY item.unit`, values),
    ]);
    const periodSummary = periodRows.reduce((summary, row) => {
      summary.stockInByUnit.push({ unit: row.unit, quantity: Number(row.stockIn || 0) });
      summary.stockOutByUnit.push({ unit: row.unit, quantity: Number(row.stockOut || 0) });
      summary.usableCost += Number(row.usableCost || 0);
      summary.currentCost += Number(row.currentCost || 0);
      return summary;
    }, { stockInByUnit: [], stockOutByUnit: [], usableCost: 0, currentCost: 0 });
    res.json({
      transactions,
      summary: periodSummary,
    });
  });

  router.get('/suppliers', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const [suppliers] = await pool.query(`
      SELECT id, supplier_name AS supplierName, company, phone, email, address,
        food_categories AS foodCategories, notes, status, created_at AS createdAt
      FROM feeding_suppliers ORDER BY supplier_name`);
    res.json({ suppliers });
  });

  function supplierInput(body) {
    const supplierName = String(body?.supplierName || '').trim();
    const email = String(body?.email || '').trim();
    if (!supplierName || supplierName.length > 180 || email.length > 180
      || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return null;
    return {
      supplierName, company: String(body.company || '').trim().slice(0, 180) || null,
      phone: String(body.phone || '').trim().slice(0, 40) || null,
      email: email || null, address: String(body.address || '').trim().slice(0, 1000) || null,
      foodCategories: String(body.foodCategories || '').trim().slice(0, 1000),
      notes: String(body.notes || '').trim().slice(0, 2000) || null,
      status: body.status === 'inactive' ? 'inactive' : 'active',
    };
  }

  router.post('/suppliers', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const supplier = supplierInput(req.body);
    if (!supplier) return res.status(400).json({ error: 'Enter a valid supplier name and email address.' });
    const [result] = await pool.query(`
      INSERT INTO feeding_suppliers
        (school_id, supplier_name, company, phone, email, address, food_categories, notes, status, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [positiveInteger(req.user.schoolId ?? req.user.school_id), supplier.supplierName, supplier.company,
      supplier.phone, supplier.email, supplier.address, supplier.foodCategories, supplier.notes,
      supplier.status, positiveInteger(req.user.sub)]);
    res.status(201).json({ id: result.insertId, message: 'Supplier created.' });
  });

  router.put('/suppliers/:id', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const id = positiveInteger(req.params.id);
    const supplier = supplierInput(req.body);
    if (!id || !supplier) return res.status(400).json({ error: 'Enter a valid supplier name and email address.' });
    const [result] = await pool.query(`
      UPDATE feeding_suppliers SET supplier_name = ?, company = ?, phone = ?, email = ?,
        address = ?, food_categories = ?, notes = ?, status = ? WHERE id = ?`,
    [supplier.supplierName, supplier.company, supplier.phone, supplier.email, supplier.address,
      supplier.foodCategories, supplier.notes, supplier.status, id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Supplier not found.' });
    res.json({ message: 'Supplier updated.' });
  });

  router.delete('/suppliers/:id', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const id = positiveInteger(req.params.id);
    if (!id) return res.status(400).json({ error: 'Choose a valid supplier.' });
    const [result] = await pool.query('DELETE FROM feeding_suppliers WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Supplier not found.' });
    res.json({ message: 'Supplier deleted.' });
  });

  router.get('/expenses', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const values = [];
    const filters = [];
    if (req.query.from) {
      if (!validDate(req.query.from)) return res.status(400).json({ error: 'Choose a valid start date.' });
      values.push(req.query.from);
      filters.push(`expense_date >= $${values.length}`);
    }
    if (req.query.to) {
      if (!validDate(req.query.to)) return res.status(400).json({ error: 'Choose a valid end date.' });
      values.push(req.query.to);
      filters.push(`expense_date <= $${values.length}`);
    }
    if (req.query.from && req.query.to && req.query.from > req.query.to) {
      return res.status(400).json({ error: 'The start date must be on or before the end date.' });
    }
    if (req.query.category) {
      values.push(String(req.query.category));
      filters.push(`category = $${values.length}`);
    }
    const [expenseResult, summary, foodItemResult] = await Promise.all([
      pool.query(`
      SELECT expense.id, expense.expense_date AS date, expense.category, expense.description,
        expense.amount, expense.payment_method AS paymentMethod, expense.supplier_id AS supplierId,
        supplier.supplier_name AS supplierName, expense.reference_number AS referenceNumber,
        expense.notes, recorder.full_name AS recordedBy
      FROM feeding_expenses expense
      JOIN users recorder ON recorder.id = expense.recorded_by
      LEFT JOIN feeding_suppliers supplier ON supplier.id = expense.supplier_id
      ${filters.length ? `WHERE ${filters.join(' AND ')}` : ''}
      ORDER BY expense.expense_date DESC, expense.id DESC`, values),
      stockUsageSummary(),
      pool.query(`
        SELECT item.id, item.food_name AS foodName, item.category, item.unit,
          item.current_quantity AS stockEnd, item.unit_cost AS unitCost,
          COALESCE(movement.stock_in, 0) AS totalStockIn,
          COALESCE(movement.stock_out, 0) AS totalStockOut,
          COALESCE(movement.supply_cost, 0) AS totalSupplyCost,
          COALESCE(movement.used_cost, 0) AS totalUsedCost,
          item.current_quantity * item.unit_cost AS remainingStockValue,
          COALESCE(movement.supply_cost, 0) AS totalCost,
          CASE WHEN item.current_quantity <= 0 THEN 'STOCK END' ELSE 'AVAILABLE' END AS stockEndStatus,
          item.minimum_stock AS minimumStock, item.maximum_stock AS maximumStock
        FROM feeding_food_items item
        LEFT JOIN LATERAL (
          SELECT
            SUM(tx.quantity) FILTER (WHERE tx.transaction_type = 'in') AS stock_in,
            SUM(tx.quantity) FILTER (WHERE tx.transaction_type = 'out') AS stock_out,
            SUM(tx.quantity * COALESCE(NULLIF(tx.unit_cost, 0), item.unit_cost))
              FILTER (WHERE tx.transaction_type = 'in' AND tx.reason <> 'Stock adjustment') AS supply_cost,
            SUM(tx.quantity * COALESCE(NULLIF(tx.unit_cost, 0), item.unit_cost))
              FILTER (WHERE tx.transaction_type = 'out' AND tx.reason <> 'Stock adjustment') AS used_cost
          FROM feeding_stock_transactions tx
          WHERE tx.food_item_id = item.id
        ) movement ON TRUE
        ORDER BY item.food_name`),
    ]);
    const expenses = expenseResult[0];
    const foodItems = foodItemResult[0];
    const totalFoodCost = foodItems.reduce((total, item) => total + Number(item.totalSupplyCost || 0), 0);
    res.json({
      expenses,
      summary: {
        ...summary,
        supplyPaid: totalFoodCost,
        totalFoodCost,
      },
      foodItems,
    });
  });

  function expenseInput(body) {
    const expenseDate = String(body?.date || '');
    const category = String(body?.category || '').trim();
    const description = String(body?.description || '').trim();
    const amount = Number(body?.amount);
    const supplierId = body?.supplierId ? positiveInteger(body.supplierId) : null;
    if (!validDate(expenseDate) || !EXPENSE_CATEGORIES.includes(category)
      || !description || description.length > 240 || !Number.isFinite(amount) || amount <= 0
      || (body?.supplierId && !supplierId)) return null;
    return {
      expenseDate, category, description, amount,
      paymentMethod: String(body?.paymentMethod || 'Other').trim().slice(0, 60),
      supplierId, referenceNumber: String(body?.referenceNumber || '').trim().slice(0, 120) || null,
      notes: String(body?.notes || '').trim().slice(0, 2000) || null,
    };
  }

  router.post('/expenses', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const expense = expenseInput(req.body);
    if (!expense) return res.status(400).json({ error: 'Enter a valid date, category, description and positive amount.' });
    if (!(await supplierIsInSchool(expense.supplierId))) return res.status(400).json({ error: 'Choose a supplier in your school.' });
    const [result] = await pool.query(`
      INSERT INTO feeding_expenses
        (school_id, expense_date, category, description, amount, payment_method,
         supplier_id, reference_number, notes, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [positiveInteger(req.user.schoolId ?? req.user.school_id), expense.expenseDate, expense.category,
      expense.description, expense.amount, expense.paymentMethod, expense.supplierId,
      expense.referenceNumber, expense.notes, positiveInteger(req.user.sub)]);
    res.status(201).json({ id: result.insertId, message: 'Feeding expense recorded.' });
  });

  router.put('/expenses/:id', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const id = positiveInteger(req.params.id);
    const expense = expenseInput(req.body);
    if (!id || !expense) return res.status(400).json({ error: 'Enter a valid date, category, description and positive amount.' });
    if (!(await supplierIsInSchool(expense.supplierId))) return res.status(400).json({ error: 'Choose a supplier in your school.' });
    const [[existing]] = await pool.query(
      'SELECT stock_transaction_id AS stockTransactionId FROM feeding_expenses WHERE id = ?', [id],
    );
    if (!existing) return res.status(404).json({ error: 'Feeding expense not found.' });
    if (existing.stockTransactionId) {
      return res.status(409).json({ error: 'Edit the linked stock-in operation to change this purchase expense.' });
    }
    const [result] = await pool.query(`
      UPDATE feeding_expenses SET expense_date = ?, category = ?, description = ?, amount = ?,
        payment_method = ?, supplier_id = ?, reference_number = ?, notes = ? WHERE id = ?`,
    [expense.expenseDate, expense.category, expense.description, expense.amount,
      expense.paymentMethod, expense.supplierId, expense.referenceNumber, expense.notes, id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Feeding expense not found.' });
    res.json({ message: 'Feeding expense updated.' });
  });

  router.delete('/expenses/:id', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const id = positiveInteger(req.params.id);
    if (!id) return res.status(400).json({ error: 'Choose a valid feeding expense.' });
    const [[existing]] = await pool.query(
      'SELECT stock_transaction_id AS stockTransactionId FROM feeding_expenses WHERE id = ?', [id],
    );
    if (!existing) return res.status(404).json({ error: 'Feeding expense not found.' });
    if (existing.stockTransactionId) {
      return res.status(409).json({ error: 'Delete the linked stock-in operation to remove this purchase expense.' });
    }
    const [result] = await pool.query('DELETE FROM feeding_expenses WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Feeding expense not found.' });
    res.json({ message: 'Feeding expense deleted.' });
  });

  router.get('/finance/students', authorize(...MANAGEMENT_ROLES), async (_req, res) => {
    const [students] = await pool.query(`
      SELECT id, full_name AS fullName, admission_number AS admissionNumber,
        class_name AS className
      FROM students
      WHERE status = 'active'
      ORDER BY full_name`);
    res.json({ students });
  });

  router.get('/finance/settings', authorize(...MANAGEMENT_ROLES), async (_req, res) => {
    const [settings] = await pool.query(`
      WITH settings AS (
        SELECT setting.id, setting.class_name, NULL::INTEGER AS student_id,
          NULL::TEXT AS student_name, setting.academic_year, setting.amount,
          'class'::TEXT AS scope
        FROM feeding_finance_settings setting
        UNION ALL
        SELECT setting.id, student.class_name, setting.student_id, student.full_name,
          setting.academic_year, setting.amount, 'student'::TEXT
        FROM feeding_finance_student_settings setting
        JOIN students student ON student.id = setting.student_id
      )
      SELECT id, class_name AS className, student_id AS studentId, student_name AS studentName,
        academic_year AS academicYear, amount, scope
      FROM settings
      ORDER BY academic_year DESC, class_name, scope, student_name`);
    res.json({ settings });
  });

  router.put('/finance/settings', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const scope = req.body?.scope || 'class';
    const className = String(req.body?.className || '').trim();
    const academicYear = String(req.body?.academicYear || '').trim();
    const amount = Number(req.body?.amount);
    const studentId = positiveInteger(req.body?.studentId);
    if (!['class', 'student'].includes(scope)
      || (!className && scope === 'class') || className.length > 120
      || !academicYear || academicYear.length > 20 || !Number.isFinite(amount) || amount <= 0
      || (scope === 'student' && !studentId)) {
      return res.status(400).json({ error: 'Choose a class or student, an academic year, and enter a positive feeding fee.' });
    }
    if (scope === 'student') {
      const [[student]] = await pool.query(
        "SELECT class_name AS className FROM students WHERE id = ? AND status = 'active'",
        [studentId],
      );
      if (!student || String(student.className || 'Unassigned') !== className) {
        return res.status(400).json({ error: 'Choose an active student in the selected class.' });
      }
      await pool.query(`
        INSERT INTO feeding_finance_student_settings
          (school_id, student_id, academic_year, amount, updated_by)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (school_id, student_id, academic_year)
        DO UPDATE SET amount = EXCLUDED.amount, updated_by = EXCLUDED.updated_by,
          updated_at = CURRENT_TIMESTAMP`,
      [positiveInteger(req.user.schoolId ?? req.user.school_id), studentId, academicYear, amount,
        positiveInteger(req.user.sub)]);
    } else {
      await pool.query(`
        INSERT INTO feeding_finance_settings (school_id, class_name, academic_year, amount, updated_by)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (school_id, class_name, academic_year)
        DO UPDATE SET amount = EXCLUDED.amount, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP`,
      [positiveInteger(req.user.schoolId ?? req.user.school_id), className, academicYear, amount,
        positiveInteger(req.user.sub)]);
    }
    res.json({ message: 'School feeding settings saved.' });
  });

  router.delete('/finance/settings/:scope/:id', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const id = positiveInteger(req.params.id);
    const table = req.params.scope === 'student'
      ? 'feeding_finance_student_settings'
      : req.params.scope === 'class' ? 'feeding_finance_settings' : null;
    if (!id || !table) return res.status(400).json({ error: 'Choose a valid feeding fee setting.' });
    const [result] = await pool.query(`DELETE FROM ${table} WHERE id = ?`, [id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Feeding fee setting not found.' });
    res.json({ message: 'School feeding fee setting deleted.' });
  });

  router.get('/finance/invoices', authorize(...MANAGEMENT_ROLES), async (_req, res) => {
    const [invoices] = await pool.query(`
      WITH invoice_progress AS (
        SELECT invoice.*,
          COALESCE(SUM(invoice.amount) OVER (
            PARTITION BY invoice.school_id, invoice.student_id
            ORDER BY invoice.due_date, invoice.id
            ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
          ), 0) AS previous_invoices,
          SUM(invoice.amount) OVER (
            PARTITION BY invoice.school_id, invoice.student_id
            ORDER BY invoice.due_date, invoice.id
            ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
          ) AS cumulative_invoices,
          COALESCE((
            SELECT SUM(payment.amount)
            FROM feeding_finance_payments payment
            WHERE payment.school_id = invoice.school_id
              AND payment.student_id = invoice.student_id
          ), 0) AS paid_total
        FROM feeding_finance_invoices invoice
      )
      SELECT invoice.id, invoice.student_id AS studentId, student.full_name AS studentName,
        student.class_name AS className, invoice.invoice_number AS invoiceNumber,
        invoice.description, invoice.amount, invoice.due_date AS dueDate,
        GREATEST(LEAST(invoice.paid_total - invoice.previous_invoices, invoice.amount), 0) AS paidAmount,
        GREATEST(invoice.amount - GREATEST(
          LEAST(invoice.paid_total - invoice.previous_invoices, invoice.amount), 0
        ), 0) AS remainingAmount,
        CASE
          WHEN invoice.paid_total >= invoice.cumulative_invoices THEN 'paid'
          WHEN invoice.paid_total > invoice.previous_invoices THEN 'partially_paid'
          WHEN invoice.due_date < CURRENT_DATE THEN 'overdue'
          ELSE 'unpaid'
        END AS status
      FROM invoice_progress invoice
      JOIN students student ON student.id = invoice.student_id
      ORDER BY invoice.due_date DESC, invoice.id DESC`);
    res.json({ invoices });
  });

  router.get('/finance/payments', authorize(...MANAGEMENT_ROLES), async (_req, res) => {
    const [payments] = await pool.query(`
      SELECT payment.id, payment.student_id AS studentId, student.full_name AS studentName,
        student.class_name AS className, payment.amount, payment.reference,
        payment.paid_at AS paidAt
      FROM feeding_finance_payments payment
      JOIN students student ON student.id = payment.student_id
      ORDER BY payment.paid_at DESC, payment.id DESC`);
    res.json({ payments });
  });

  router.get('/finance/budgets', authorize(...MANAGEMENT_ROLES), async (_req, res) => {
    const [budgets] = await pool.query(`
      SELECT id, name, fiscal_year AS fiscalYear, amount, description, status
      FROM feeding_finance_budgets
      ORDER BY fiscal_year DESC, id DESC`);
    res.json({ budgets });
  });

  async function activeStudentExists(studentId) {
    if (!studentId) return false;
    const [[student]] = await pool.query(
      "SELECT id FROM students WHERE id = ? AND status = 'active'", [studentId],
    );
    return Boolean(student);
  }

  function feedingInvoiceInput(body) {
    const studentId = positiveInteger(body?.studentId);
    const invoiceNumber = String(body?.invoiceNumber || '').trim();
    const description = String(body?.description || '').trim();
    const amount = Number(body?.amount);
    const dueDate = String(body?.dueDate || '');
    if (!studentId || !invoiceNumber || invoiceNumber.length > 60
      || !description || description.length > 180
      || !Number.isFinite(amount) || amount <= 0 || !validDate(dueDate)) return null;
    return { studentId, invoiceNumber, description, amount, dueDate };
  }

  router.post('/finance/invoices', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const invoice = feedingInvoiceInput(req.body);
    if (!invoice) return res.status(400).json({ error: 'Student, invoice number, description, positive amount and valid due date are required.' });
    if (!(await activeStudentExists(invoice.studentId))) return res.status(400).json({ error: 'Choose an active student in your school.' });
    try {
      const [result] = await pool.query(`
        INSERT INTO feeding_finance_invoices
          (school_id, student_id, invoice_number, description, amount, due_date, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [positiveInteger(req.user.schoolId ?? req.user.school_id), invoice.studentId, invoice.invoiceNumber,
        invoice.description, invoice.amount, invoice.dueDate, positiveInteger(req.user.sub)]);
      return res.status(201).json({ id: result.insertId, message: 'Feeding invoice created.' });
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'That feeding invoice number already exists.' });
      throw error;
    }
  });

  router.put('/finance/invoices/:id', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const id = positiveInteger(req.params.id);
    const invoice = feedingInvoiceInput(req.body);
    if (!id || !invoice) return res.status(400).json({ error: 'Enter valid feeding invoice details.' });
    if (!(await activeStudentExists(invoice.studentId))) return res.status(400).json({ error: 'Choose an active student in your school.' });
    try {
      const [result] = await pool.query(`
        UPDATE feeding_finance_invoices
        SET student_id = ?, invoice_number = ?, description = ?, amount = ?, due_date = ?
        WHERE id = ?`,
      [invoice.studentId, invoice.invoiceNumber, invoice.description, invoice.amount, invoice.dueDate, id]);
      if (!result.affectedRows) return res.status(404).json({ error: 'Feeding invoice not found.' });
      return res.json({ message: 'Feeding invoice updated.' });
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'That feeding invoice number already exists.' });
      throw error;
    }
  });

  router.delete('/finance/invoices/:id', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const id = positiveInteger(req.params.id);
    if (!id) return res.status(400).json({ error: 'Choose a valid feeding invoice.' });
    const [result] = await pool.query('DELETE FROM feeding_finance_invoices WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Feeding invoice not found.' });
    res.json({ message: 'Feeding invoice deleted.' });
  });

  router.post('/finance/payments', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const studentId = positiveInteger(req.body?.studentId);
    const amount = Number(req.body?.amount);
    const reference = String(req.body?.reference || '').trim();
    const paidAt = String(req.body?.paidAt || applicationDate());
    if (!studentId || !Number.isFinite(amount) || amount <= 0
      || !reference || reference.length > 120 || !validDate(paidAt)) {
      return res.status(400).json({ error: 'Choose a student and enter a positive amount, payment reference and valid date.' });
    }
    if (!(await activeStudentExists(studentId))) return res.status(400).json({ error: 'Choose an active student in your school.' });
    const [result] = await pool.query(`
      INSERT INTO feeding_finance_payments
        (school_id, student_id, amount, reference, paid_at, recorded_by)
      VALUES (?, ?, ?, ?, ?::date, ?)`,
    [positiveInteger(req.user.schoolId ?? req.user.school_id), studentId, amount, reference,
      paidAt, positiveInteger(req.user.sub)]);
    res.status(201).json({ id: result.insertId, message: 'Feeding payment recorded.' });
  });

  router.put('/finance/payments/:id', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const id = positiveInteger(req.params.id);
    const studentId = positiveInteger(req.body?.studentId);
    const amount = Number(req.body?.amount);
    const reference = String(req.body?.reference || '').trim();
    const paidAt = String(req.body?.paidAt || '');
    if (!id || !studentId || !Number.isFinite(amount) || amount <= 0
      || !reference || reference.length > 120 || !validDate(paidAt)) {
      return res.status(400).json({ error: 'Enter valid feeding payment details.' });
    }
    if (!(await activeStudentExists(studentId))) return res.status(400).json({ error: 'Choose an active student in your school.' });
    const [result] = await pool.query(`
      UPDATE feeding_finance_payments
      SET student_id = ?, amount = ?, reference = ?, paid_at = ?::date
      WHERE id = ?`, [studentId, amount, reference, paidAt, id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Feeding payment not found.' });
    res.json({ message: 'Feeding payment updated.' });
  });

  router.delete('/finance/payments/:id', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const id = positiveInteger(req.params.id);
    if (!id) return res.status(400).json({ error: 'Choose a valid feeding payment.' });
    const [result] = await pool.query('DELETE FROM feeding_finance_payments WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Feeding payment not found.' });
    res.json({ message: 'Feeding payment deleted.' });
  });

  function feedingBudgetInput(body) {
    const name = String(body?.name || '').trim();
    const fiscalYear = String(body?.fiscalYear || '').trim();
    const amount = Number(body?.amount);
    const description = String(body?.description || '').trim();
    const status = ['draft', 'approved', 'closed'].includes(body?.status) ? body.status : 'draft';
    if (!name || name.length > 120 || !fiscalYear || fiscalYear.length > 20
      || !Number.isFinite(amount) || amount <= 0 || description.length > 10000) return null;
    return { name, fiscalYear, amount, description: description || null, status };
  }

  router.post('/finance/budgets', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const budget = feedingBudgetInput(req.body);
    if (!budget) return res.status(400).json({ error: 'Enter a budget name, fiscal year and positive amount.' });
    const [result] = await pool.query(`
      INSERT INTO feeding_finance_budgets
        (school_id, name, fiscal_year, amount, description, status, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [positiveInteger(req.user.schoolId ?? req.user.school_id), budget.name, budget.fiscalYear,
      budget.amount, budget.description, budget.status, positiveInteger(req.user.sub)]);
    res.status(201).json({ id: result.insertId, message: 'Feeding budget saved.' });
  });

  router.put('/finance/budgets/:id', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const id = positiveInteger(req.params.id);
    const budget = feedingBudgetInput(req.body);
    if (!id || !budget) return res.status(400).json({ error: 'Enter valid feeding budget details.' });
    const [result] = await pool.query(`
      UPDATE feeding_finance_budgets
      SET name = ?, fiscal_year = ?, amount = ?, description = ?, status = ?
      WHERE id = ?`,
    [budget.name, budget.fiscalYear, budget.amount, budget.description, budget.status, id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Feeding budget not found.' });
    res.json({ message: 'Feeding budget updated.' });
  });

  router.delete('/finance/budgets/:id', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const id = positiveInteger(req.params.id);
    if (!id) return res.status(400).json({ error: 'Choose a valid feeding budget.' });
    const [result] = await pool.query('DELETE FROM feeding_finance_budgets WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Feeding budget not found.' });
    res.json({ message: 'Feeding budget deleted.' });
  });

  router.get('/reports', authorize(...MANAGEMENT_ROLES), async (req, res) => {
    const from = dateOrDefault(req.query.from, applicationDate());
    const to = dateOrDefault(req.query.to, from);
    if (!validDate(from) || !validDate(to) || from > to) return res.status(400).json({ error: 'Choose a valid date range.' });
    const mealType = req.query.mealType && MEAL_TYPES.includes(String(req.query.mealType))
      ? String(req.query.mealType) : null;
    if (req.query.mealType && !mealType) return res.status(400).json({ error: 'Choose Breakfast, Lunch or Dinner.' });
    const className = String(req.query.className || '').trim();
    const foodItemId = req.query.foodItemId ? positiveInteger(req.query.foodItemId) : null;
    const supplierId = req.query.supplierId ? positiveInteger(req.query.supplierId) : null;
    if ((req.query.foodItemId && !foodItemId) || (req.query.supplierId && !supplierId)) {
      return res.status(400).json({ error: 'Choose a valid food item and supplier.' });
    }
    const [daily, stock, expenses, totals, completedMealPlans] = await Promise.all([
      pool.query(`
        SELECT fr.feeding_date AS date, fr.meal_type AS mealType, s.class_name AS className,
          (SELECT COUNT(*) FROM students roster
            WHERE roster.school_id = s.school_id AND roster.class_name = s.class_name
              AND roster.status = 'active') AS expectedStudents,
          COUNT(*) FILTER (WHERE fr.served) AS served,
          GREATEST((SELECT COUNT(*) FROM students roster
            WHERE roster.school_id = s.school_id AND roster.class_name = s.class_name
              AND roster.status = 'active') - COUNT(*) FILTER (WHERE fr.served), 0) AS notServed,
          ROUND(COUNT(*) FILTER (WHERE fr.served) * 100.0 / NULLIF(
            (SELECT COUNT(*) FROM students roster
              WHERE roster.school_id = s.school_id AND roster.class_name = s.class_name
                AND roster.status = 'active'), 0), 1) AS percentServed
        FROM feeding_records fr JOIN students s ON s.id = fr.student_id AND s.school_id = fr.school_id
        WHERE fr.feeding_date BETWEEN ? AND ? AND (?::text IS NULL OR fr.meal_type = ?)
          AND (?::text IS NULL OR s.class_name = ?)
        GROUP BY fr.school_id, s.school_id, fr.feeding_date, fr.meal_type, s.class_name
        ORDER BY fr.feeding_date DESC, fr.meal_type, s.class_name`,
      [from, to, mealType, mealType, className || null, className || null]),
      pool.query(`
        SELECT item.id AS foodItemId, item.food_name AS foodName, item.unit,
          COALESCE(SUM(tx.quantity) FILTER (WHERE tx.transaction_type = 'in' AND tx.occurred_at < ?), 0)
            - COALESCE(SUM(tx.quantity) FILTER (WHERE tx.transaction_type = 'out' AND tx.occurred_at < ?), 0) AS openingStock,
          COALESCE(SUM(tx.quantity) FILTER (WHERE tx.transaction_type = 'in' AND tx.occurred_at BETWEEN ? AND ?), 0) AS stockReceived,
          COALESCE(SUM(tx.quantity) FILTER (WHERE tx.transaction_type = 'out' AND tx.occurred_at BETWEEN ? AND ?), 0) AS stockUsed,
          item.current_quantity AS closingStock
        FROM feeding_food_items item
        LEFT JOIN feeding_stock_transactions tx ON tx.food_item_id = item.id
        WHERE (?::bigint IS NULL OR item.id = ?)
        GROUP BY item.id ORDER BY item.food_name`,
      [from, from, from, to, from, to, foodItemId, foodItemId]),
      pool.query(`
        SELECT expense.expense_date AS date, expense.category, expense.description,
          expense.amount, expense.supplier_id AS supplierId, supplier.supplier_name AS supplierName
        FROM feeding_expenses expense
        LEFT JOIN feeding_suppliers supplier ON supplier.id = expense.supplier_id
        WHERE expense.expense_date BETWEEN ? AND ?
          AND (?::bigint IS NULL OR expense.supplier_id = ?)
        ORDER BY expense.expense_date DESC, expense.id DESC`, [from, to, supplierId, supplierId]),
      pool.query(`
        SELECT COUNT(*) AS totalMeals, COUNT(*) FILTER (WHERE served) AS totalStudentsServed
        FROM feeding_records WHERE feeding_date BETWEEN ? AND ?
          AND (?::text IS NULL OR meal_type = ?)
          AND (?::text IS NULL OR EXISTS (
            SELECT 1 FROM students s WHERE s.id = feeding_records.student_id
              AND s.class_name = ?
          ))`, [from, to, mealType, mealType, className || null, className || null]),
      pool.query(`
        SELECT date_trunc('week', plan_date)::date AS weekStart,
          plan_date AS planDate, meal_type AS mealType, menu
        FROM feeding_meal_plans
        WHERE date_trunc('week', plan_date)::date + 6 < CURRENT_DATE
          AND date_trunc('week', plan_date)::date >= date_trunc('week', CURRENT_DATE) - INTERVAL '12 weeks'
        ORDER BY date_trunc('week', plan_date)::date DESC, plan_date, meal_type`),
    ]);
    const usageSummary = await stockUsageSummary(from, to, foodItemId);
    const [[recordedExpenseTotals]] = await pool.query(`
      SELECT COALESCE(SUM(amount), 0) AS totalExpenses
      FROM feeding_expenses
      WHERE expense_date BETWEEN ? AND ?`, [from, to]);
    const [[countTotals]] = totals;
    const days = Math.max(Math.floor((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000) + 1, 1);
    const stockRows = stock[0].map((item) => ({
      ...item,
      openingStock: Number(item.openingStock || 0),
      stockReceived: Number(item.stockReceived || 0),
      stockUsed: Number(item.stockUsed || 0),
      closingStock: Number(item.openingStock || 0)
        + Number(item.stockReceived || 0) - Number(item.stockUsed || 0),
    }));
    const archivedMealPlans = new Map();
    for (const plan of completedMealPlans[0]) {
      const weekStart = dateString(plan.weekStart);
      const weekEnd = new Date(`${weekStart}T00:00:00Z`);
      weekEnd.setUTCDate(weekEnd.getUTCDate() + 6);
      if (!archivedMealPlans.has(weekStart)) {
        archivedMealPlans.set(weekStart, {
          weekStart,
          weekEnd: weekEnd.toISOString().slice(0, 10),
          meals: [],
        });
      }
      archivedMealPlans.get(weekStart).meals.push({
        date: dateString(plan.planDate),
        mealType: plan.mealType,
        menu: plan.menu,
      });
    }
    res.json({
      from, to, daily: daily[0], stock: stockRows, expenses: expenses[0],
      completedMealPlans: [...archivedMealPlans.values()],
      summary: {
        totalMeals: Number(countTotals.totalMeals || 0),
        studentsServed: Number(countTotals.totalStudentsServed || 0),
        ...usageSummary,
        totalExpenses: usageSummary.totalExpenses,
        todayExpenses: usageSummary.todayIssuedCost,
        recordedExpensesTotal: Number(recordedExpenseTotals.totalExpenses || 0),
        averageDailyCost: Number(recordedExpenseTotals.totalExpenses || 0) / days,
      },
    });
  });

  return router;
}

module.exports = { createFeedingRouter };
