const { amountCents, money, saveStatutoryLedger } = require('./payrollRoutes');
const { calculatePayrollStatutory } = require('./payrollTax');

async function processScheduledPayrolls(pool) {
    const [schedules] = await pool.query(`SELECT DISTINCT setting.school_id AS "schoolId",
    setting.payment_day AS "paymentDay", CURRENT_DATE AS "payDate",
    date_trunc('month', CURRENT_DATE)::date AS "periodMonth"
    FROM payroll_salary_settings setting
    JOIN users AS staff_user ON staff_user.id = setting.user_id AND staff_user.school_id = setting.school_id
    JOIN schools school ON school.id = setting.school_id AND school.status = 'active'
    WHERE setting.payment_frequency = 'monthly' AND setting.payment_day = EXTRACT(DAY FROM CURRENT_DATE)::integer
      AND staff_user.is_active = TRUE AND staff_user.role NOT IN ('student', 'parent', 'super_admin')`);
    if (!schedules.length) return 0;

    const [[commission]] = await pool.query('SELECT commission_per_employee AS amount FROM payroll_platform_settings WHERE id = 1');
    const platformFee = amountCents(commission?.amount || 0) || 0;
    let generated = 0;
    for (const schedule of schedules) {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            const [[existing]] = await connection.query(`SELECT id FROM payroll_runs
        WHERE school_id = ? AND period_month = ? AND scheduled_payment_date = ? FOR UPDATE`, [
                schedule.schoolId, schedule.periodMonth, schedule.payDate,
            ]);
            if (existing) {
                await connection.rollback();
                continue;
            }
            const [staff] = await connection.query(`SELECT setting.user_id AS "userId",
        setting.base_salary AS salary, setting.allowances, setting.savings_enabled AS "savingsEnabled",
        setting.savings_amount AS savings, setting.manual_deduction AS deduction,
        setting.taxable_allowances AS "taxableAllowances", setting.tax_relief AS "taxRelief",
        setting.pensionable_allowances AS "pensionableAllowances", setting.hazard_allowances AS "hazardAllowances",
        setting.maternity_enabled AS "maternityEnabled", setting.maternity_allowances AS "maternityAllowances",
        setting.medical_enabled AS "medicalEnabled", setting.medical_allowances AS "medicalAllowances",
        setting.medical_employee_rate AS "medicalEmployeeRate", setting.medical_employer_rate AS "medicalEmployerRate",
        setting.cbhi_enabled AS "cbhiEnabled", setting.cbhi_allowances AS "cbhiAllowances",
        setting.cbhi_employee_rate AS "cbhiEmployeeRate", setting.cbhi_employer_rate AS "cbhiEmployerRate",
        setting.payout_rail AS "payoutRail", setting.bank_name AS "bankName", setting.bank_account_name AS "bankAccountName",
        setting.bank_account_last4 AS "bankAccountLast4", setting.bank_account_ciphertext AS "bankAccountCiphertext",
        setting.bank_account_iv AS "bankAccountIv", setting.bank_account_tag AS "bankAccountTag",
        staff_user.role
        FROM payroll_salary_settings setting
        JOIN users AS staff_user ON staff_user.id = setting.user_id AND staff_user.school_id = setting.school_id
        WHERE setting.school_id = ? AND setting.payment_day = ? AND setting.payment_frequency = 'monthly'
          AND staff_user.is_active = TRUE AND staff_user.role NOT IN ('student', 'parent', 'super_admin')
        ORDER BY staff_user.role, staff_user.full_name`, [schedule.schoolId, schedule.paymentDay]);
            const [created] = await connection.query(`INSERT INTO payroll_runs
        (school_id, period_month, scheduled_payment_date, status)
        VALUES (?, ?, ?, 'draft') RETURNING id`, [schedule.schoolId, schedule.periodMonth, schedule.payDate]);
            let totalStaff = 0;
            for (const employee of staff) {
                const salary = amountCents(employee.salary) || 0;
                const allowances = amountCents(employee.allowances) || 0;
                const savings = employee.savingsEnabled ? amountCents(employee.savings) || 0 : 0;
                const deduction = amountCents(employee.deduction) || 0;
                const gross = salary + allowances;
                const statutory = calculatePayrollStatutory({
                    salary: money(salary),
                    allowances: money(allowances),
                    taxableAllowances: employee.taxableAllowances || 0,
                    taxRelief: employee.taxRelief || 0,
                    pensionableAllowances: employee.pensionableAllowances || 0,
                    hazardAllowances: employee.hazardAllowances || 0,
                    maternityEnabled: employee.maternityEnabled,
                    maternityAllowances: employee.maternityAllowances || 0,
                    medicalEnabled: employee.medicalEnabled,
                    medicalAllowances: employee.medicalAllowances || 0,
                    medicalEmployeeRate: employee.medicalEmployeeRate || 0,
                    medicalEmployerRate: employee.medicalEmployerRate || 0,
                    cbhiEnabled: employee.cbhiEnabled,
                    cbhiAllowances: employee.cbhiAllowances || 0,
                    cbhiEmployeeRate: employee.cbhiEmployeeRate || 0,
                    cbhiEmployerRate: employee.cbhiEmployerRate || 0,
                });
                if (!statutory) throw Object.assign(new Error(`Invalid statutory contribution settings for staff ${employee.userId}.`), { statusCode: 400 });
                const statutoryDeductions = statutory.paye + statutory.employeePension + statutory.employeeMaternity
                    + statutory.employeeMedical + statutory.employeeCbhi;
                if (savings + deduction + statutoryDeductions + platformFee > gross) {
                    throw Object.assign(new Error(`Statutory deductions, savings, other deductions and platform commission exceed gross pay for staff ${employee.userId}.`), { statusCode: 400 });
                }
                await connection.query(`INSERT INTO payroll_run_items
          (school_id, run_id, user_id, role, salary_amount, allowances, savings_amount,
           manual_deduction, gross_amount, net_amount, platform_fee, statutory_config,
           taxable_income, paye_amount, pensionable_base, employee_pension, employer_pension,
           hazard_base, employer_occupational_hazards, maternity_base, employee_maternity, employer_maternity,
           medical_base, employee_medical, employer_medical, cbhi_base, employee_cbhi, employer_cbhi,
           bank_name, bank_account_name, bank_account_last4, bank_account_ciphertext, bank_account_iv, bank_account_tag,
           payout_rail)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
                    schedule.schoolId, created.insertId, employee.userId, employee.role,
                    money(salary), money(allowances), money(savings), money(deduction), money(gross),
                    money(gross - savings - deduction - statutoryDeductions - platformFee), money(platformFee),
                    JSON.stringify(statutory.config), money(statutory.taxableIncome), money(statutory.paye),
                    money(statutory.pensionableBase), money(statutory.employeePension), money(statutory.employerPension),
                    money(statutory.hazardBase), money(statutory.employerOccupationalHazards),
                    money(statutory.maternityBase), money(statutory.employeeMaternity), money(statutory.employerMaternity),
                    money(statutory.medicalBase), money(statutory.employeeMedical), money(statutory.employerMedical),
                    money(statutory.cbhiBase), money(statutory.employeeCbhi), money(statutory.employerCbhi), employee.bankName,
                    employee.bankAccountName, employee.bankAccountLast4, employee.bankAccountCiphertext,
                    employee.bankAccountIv, employee.bankAccountTag, employee.payoutRail || 'bk',
                ]);
                await saveStatutoryLedger(connection, schedule.schoolId, created.insertId, employee.userId, statutory);
                totalStaff += 1;
            }
            if (!totalStaff) {
                await connection.rollback();
                continue;
            }
            await connection.query(`INSERT INTO payroll_audit_events
        (school_id, event_type, record_type, record_id, details)
        VALUES (?, 'scheduled_payroll_created', 'payroll_run', ?, ?::jsonb)`, [
                schedule.schoolId, created.insertId,
                JSON.stringify({ periodMonth: schedule.periodMonth, scheduledPaymentDate: schedule.payDate, staffCount: totalStaff }),
            ]);
            await connection.query(`INSERT INTO notifications
        (school_id, recipient_id, channel, title, message, sent_at)
        SELECT ?, id, 'in_app', 'Payroll draft generated', ?, CURRENT_TIMESTAMP
        FROM users WHERE school_id = ? AND role = 'accountant' AND is_active = TRUE`, [
                schedule.schoolId, `A payroll draft for ${String(schedule.periodMonth).slice(0, 7)} is ready for review.`, schedule.schoolId,
            ]);
            await connection.commit();
            generated += 1;
        } catch (error) {
            await connection.rollback();
            if (error.code === '23505') continue;
            throw error;
        } finally { connection.release(); }
    }
    return generated;
}

module.exports = { processScheduledPayrolls };
