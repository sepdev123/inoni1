const express = require('express');

const PAYMENT_ROLES = ['admin', 'super_admin', 'school_director', 'school_admin', 'accountant'];

function createFinancePaymentSummaryRouter({
  pool,
  requireAuth,
  authorize,
  getEffectiveSchoolId,
  isPlatformAdminRole,
}) {
  const router = express.Router();
  router.use(requireAuth);

  router.get('/', authorize(...PAYMENT_ROLES), async (req, res) => {
    const platformAdmin = isPlatformAdminRole(req.user.role);
    const schoolId = getEffectiveSchoolId(req.user);
    if (!platformAdmin && !schoolId) {
      return res.status(403).json({ error: 'Your account must be assigned to a school.' });
    }

    const schoolFilter = platformAdmin ? '' : ' WHERE student.school_id = ?';
    const schoolFilterForPayments = platformAdmin ? '' : ' WHERE school_id = ?';
    const schoolParams = platformAdmin ? [] : [schoolId, schoolId, schoolId, schoolId, schoolId];
    const paymentsCte = `
      WITH payments AS (
        SELECT 'School Fees' AS category, fee.amount, fee.paid_at AS "paidAt"
        FROM fees fee
        JOIN students student ON student.id = fee.student_id
        ${schoolFilter}
        UNION ALL
        SELECT 'School Feeding', amount, paid_at FROM feeding_finance_payments${schoolFilterForPayments}
        UNION ALL
        SELECT 'Transport', amount, paid_at FROM transport_finance_payments${schoolFilterForPayments}
        UNION ALL
        SELECT 'School Uniform', amount, paid_at FROM uniform_finance_payments${schoolFilterForPayments}
        UNION ALL
        SELECT 'School Material', amount, paid_at FROM material_finance_payments${schoolFilterForPayments}
      )`;
    const [rows] = await pool.query(`
      ${paymentsCte}
      SELECT category,
        COALESCE(SUM(CASE WHEN "paidAt" >= CURRENT_DATE
          AND "paidAt" < CURRENT_DATE + INTERVAL '1 day' THEN amount ELSE 0 END), 0) AS today,
        COALESCE(SUM(CASE WHEN "paidAt" >= DATE_TRUNC('week', CURRENT_DATE)
          AND "paidAt" < CURRENT_DATE + INTERVAL '1 day' THEN amount ELSE 0 END), 0) AS week,
        COALESCE(SUM(CASE WHEN "paidAt" >= DATE_TRUNC('month', CURRENT_DATE)
          AND "paidAt" < CURRENT_DATE + INTERVAL '1 day' THEN amount ELSE 0 END), 0) AS month,
        COALESCE(SUM(amount), 0) AS total
      FROM payments
      GROUP BY category
      ORDER BY category`,
    schoolParams);
    const [trendRows] = await pool.query(`
      ${paymentsCte},
      periods AS (
        SELECT 'day' AS granularity, day_start AS period_start
        FROM generate_series(
          DATE_TRUNC('week', CURRENT_DATE),
          CURRENT_DATE::timestamp,
          INTERVAL '1 day'
        ) AS day_start
        UNION ALL
        SELECT 'week', week_start
        FROM generate_series(
          DATE_TRUNC('week', CURRENT_DATE) - INTERVAL '11 weeks',
          DATE_TRUNC('week', CURRENT_DATE),
          INTERVAL '1 week'
        ) AS week_start
      )
      SELECT periods.granularity,
        periods.period_start::date AS "periodStart",
        COALESCE(SUM(payments.amount), 0) AS amount
      FROM periods
      LEFT JOIN payments
        ON payments."paidAt" >= periods.period_start
        AND payments."paidAt" < periods.period_start
          + CASE WHEN periods.granularity = 'day' THEN INTERVAL '1 day' ELSE INTERVAL '1 week' END
      GROUP BY periods.granularity, periods.period_start
      ORDER BY periods.granularity, periods.period_start`,
    schoolParams);

    const categories = rows.map((row) => ({
      category: row.category,
      today: Number(row.today || 0),
      week: Number(row.week || 0),
      month: Number(row.month || 0),
      total: Number(row.total || 0),
    }));
    const summary = categories.reduce((totals, category) => ({
      today: totals.today + category.today,
      week: totals.week + category.week,
      month: totals.month + category.month,
      total: totals.total + category.total,
    }), { today: 0, week: 0, month: 0, total: 0 });
    const trends = {
      days: trendRows
        .filter((row) => row.granularity === 'day')
        .map((row) => ({ periodStart: row.periodStart, amount: Number(row.amount || 0) })),
      weeks: trendRows
        .filter((row) => row.granularity === 'week')
        .map((row) => ({ periodStart: row.periodStart, amount: Number(row.amount || 0) })),
    };

    return res.json({ summary, categories, trends, scope: platformAdmin ? 'all_schools' : 'school' });
  });

  return router;
}

module.exports = { createFinancePaymentSummaryRouter };