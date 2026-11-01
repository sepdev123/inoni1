const crypto = require('node:crypto');
const express = require('express');
const PDFDocument = require('pdfkit');
const sanitizeHtml = require('sanitize-html');
const { amountCents, rateBasisPoints, calculatePayrollStatutory } = require('./payrollTax');

const MANAGERS = new Set(['admin', 'school_admin', 'school_director']);
const PAYROLL_ROLES = new Set([
    'admin', 'school_admin', 'school_director', 'accountant', 'dos', 'doc', 'doctor',
    'teacher', 'librarian', 'security_guard',
]);

function money(value) {
    const cents = Number(value || 0);
    return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

function integerId(value) {
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function periodDate(value) {
    const match = String(value || '').match(/^(\d{4})-(\d{2})(?:-01)?$/);
    if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) return null;
    return `${match[1]}-${match[2]}-01`;
}

function scheduledPaymentDate(value, periodMonth) {
    const date = String(value || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const parsed = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null;
    return date.slice(0, 7) === String(periodMonth).slice(0, 7) ? date : null;
}

function statutoryAmounts(statutory) {
    return [
        money(statutory.taxableIncome), money(statutory.paye), money(statutory.pensionableBase),
        money(statutory.employeePension), money(statutory.employerPension), money(statutory.hazardBase),
        money(statutory.employerOccupationalHazards), money(statutory.maternityBase),
        money(statutory.employeeMaternity), money(statutory.employerMaternity), money(statutory.medicalBase),
        money(statutory.employeeMedical), money(statutory.employerMedical), money(statutory.cbhiBase),
        money(statutory.employeeCbhi), money(statutory.employerCbhi),
    ];
}

async function saveStatutoryLedger(connection, schoolId, runId, userId, statutory, replace = false) {
    if (replace) {
        await connection.query('DELETE FROM payroll_contribution_ledger WHERE run_id = ? AND user_id = ?', [runId, userId]);
    }
    const entries = [
        ['paye', 'employee', statutory.taxableIncome, statutory.paye],
        ['pension', 'employee', statutory.pensionableBase, statutory.employeePension],
        ['pension', 'employer', statutory.pensionableBase, statutory.employerPension],
        ['occupational_hazards', 'employer', statutory.hazardBase, statutory.employerOccupationalHazards],
        ['maternity', 'employee', statutory.maternityBase, statutory.employeeMaternity],
        ['maternity', 'employer', statutory.maternityBase, statutory.employerMaternity],
        ['medical', 'employee', statutory.medicalBase, statutory.employeeMedical],
        ['medical', 'employer', statutory.medicalBase, statutory.employerMedical],
        ['cbhi', 'employee', statutory.cbhiBase, statutory.employeeCbhi],
        ['cbhi', 'employer', statutory.cbhiBase, statutory.employerCbhi],
    ].filter((entry) => entry[3] > 0);
    for (const [code, side, base, amount] of entries) {
        await connection.query(`INSERT INTO payroll_contribution_ledger
        (school_id, run_id, user_id, contribution_code, funding_side, contribution_base, amount)
        VALUES (?, ?, ?, ?, ?, ?, ?)`, [schoolId, runId, userId, code, side, money(base), money(amount)]);
    }
}

function encryptionKey() {
    const configured = String(process.env.PAYROLL_BANK_ENCRYPTION_KEY || process.env.JWT_SECRET || '');
    if (!configured) throw Object.assign(new Error('Configure PAYROLL_BANK_ENCRYPTION_KEY or JWT_SECRET before saving bank account details.'), { statusCode: 503 });
    if (/^[a-f\d]{64}$/i.test(configured)) return Buffer.from(configured, 'hex');
    return crypto.createHash('sha256').update(configured).digest();
}

function encryptAccount(value) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
    const encrypted = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
    return { ciphertext: encrypted, iv, tag: cipher.getAuthTag() };
}

function decryptAccount(ciphertext, iv, tag) {
    if (!ciphertext || !iv || !tag) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

function csvCell(value) {
    let safe = String(value ?? '');
    if (/^[=+@\-]/.test(safe)) safe = `'${safe}`;
    return `"${safe.replaceAll('"', '""')}"`;
}

function createPayrollRouter({ pool, requireAuth, authorize, getEffectiveSchoolId }) {
    const router = express.Router();
    const canManage = (role) => MANAGERS.has(role);
    const canOperate = (role) => role === 'accountant';
    const getSchool = (req, res) => {
        const schoolId = getEffectiveSchoolId(req.user);
        if (!schoolId) res.status(403).json({ error: 'Your account is not assigned to a school.' });
        return schoolId;
    };
    const addAudit = async (connection, req, schoolId, eventType, recordType, recordId, details = {}) => {
        await connection.query(`INSERT INTO payroll_audit_events
      (school_id, actor_id, event_type, record_type, record_id, details)
      VALUES (?, ?, ?, ?, ?, ?::jsonb)`, [schoolId, req.user.sub, eventType, recordType, recordId, JSON.stringify(details)]);
    };

    router.get('/overview', requireAuth, authorize(...PAYROLL_ROLES), async (req, res) => {
        const schoolId = getSchool(req, res);
        if (!schoolId) return;
        const month = periodDate(req.query.month) || `${new Date().toISOString().slice(0, 7)}-01`;
        if (req.user.role === 'accountant' || canManage(req.user.role)) {
            const [[totals]] = await pool.query(`SELECT COUNT(DISTINCT item.user_id) AS staff_count,
        COALESCE(SUM(item.net_amount), 0) AS net_total,
        COALESCE(SUM(item.gross_amount), 0) AS gross_total,
        COALESCE(SUM(item.savings_amount), 0) AS savings_total,
        COALESCE(SUM(item.platform_fee), 0) AS platform_fee_total,
        COALESCE(SUM(item.paye_amount), 0) AS paye_total,
        COALESCE(SUM(item.employee_pension + item.employee_maternity + item.employee_medical + item.employee_cbhi), 0) AS employee_contributions_total,
        COALESCE(SUM(item.employer_pension + item.employer_occupational_hazards + item.employer_maternity + item.employer_medical + item.employer_cbhi), 0) AS employer_contributions_total
        FROM payroll_run_items item JOIN payroll_runs run ON run.id = item.run_id
        WHERE item.school_id = ? AND run.period_month = ? AND run.status = 'paid'`, [schoolId, month]);
            const [byRole] = await pool.query(`SELECT item.role, COUNT(*) AS staff_count,
        COALESCE(SUM(item.gross_amount), 0) AS gross_total,
        COALESCE(SUM(item.savings_amount), 0) AS savings_total,
        COALESCE(SUM(item.net_amount), 0) AS net_total,
        COALESCE(SUM(item.paye_amount), 0) AS paye_total,
        COALESCE(SUM(item.employer_pension + item.employer_occupational_hazards + item.employer_maternity + item.employer_medical + item.employer_cbhi), 0) AS employer_contributions_total
        FROM payroll_run_items item JOIN payroll_runs run ON run.id = item.run_id
        WHERE item.school_id = ? AND run.period_month = ? AND run.status = 'paid'
        GROUP BY item.role ORDER BY net_total DESC`, [schoolId, month]);
            const [recentRuns] = await pool.query(`SELECT id, period_month AS periodMonth,
        scheduled_payment_date AS "scheduledPaymentDate", status,
        requested_at AS requestedAt, approved_at AS approvedAt, paid_at AS paidAt
        FROM payroll_runs WHERE school_id = ? ORDER BY period_month DESC LIMIT 12`, [schoolId]);
            return res.json({ month, totals, byRole, recentRuns });
        }
        const [history] = await pool.query(`SELECT run.id AS "runId", run.period_month AS periodMonth, run.status,
      item.salary_amount AS salary, item.allowances, item.savings_amount AS savings,
      item.manual_deduction AS deduction, item.platform_fee AS "platformFee", item.gross_amount AS gross, item.net_amount AS net,
      item.taxable_income AS "taxableIncome", item.paye_amount AS paye,
      item.employee_pension AS "employeePension", item.employee_maternity AS "employeeMaternity",
      item.employee_medical AS "employeeMedical", item.employee_cbhi AS "employeeCbhi",
      item.employer_pension AS "employerPension", item.employer_occupational_hazards AS "employerOccupationalHazards",
      item.employer_maternity AS "employerMaternity", item.employer_medical AS "employerMedical",
      item.employer_cbhi AS "employerCbhi",
      run.payment_reference AS paymentReference, run.paid_at AS paidAt
      FROM payroll_run_items item JOIN payroll_runs run ON run.id = item.run_id
      WHERE item.school_id = ? AND item.user_id = ? AND run.status = 'paid'
      ORDER BY run.period_month DESC LIMIT 6`, [schoolId, req.user.sub]);
        res.json({ month, history });
    });

    router.get('/staff', requireAuth, authorize('admin', 'school_admin', 'school_director', 'accountant'), async (req, res) => {
        const schoolId = getSchool(req, res);
        if (!schoolId) return;
        const [staff] = await pool.query(`SELECT user.id, user.full_name AS "fullName", user.email,
      user.role, setting.base_salary AS "baseSalary", setting.allowances,
      setting.savings_enabled AS "savingsEnabled", setting.savings_amount AS "savingsAmount",
      setting.manual_deduction AS "manualDeduction", setting.deduction_reason AS "deductionReason",
      setting.taxable_allowances AS "taxableAllowances", setting.tax_relief AS "taxRelief",
      setting.pensionable_allowances AS "pensionableAllowances", setting.hazard_allowances AS "hazardAllowances",
      setting.maternity_enabled AS "maternityEnabled", setting.maternity_allowances AS "maternityAllowances",
      setting.medical_enabled AS "medicalEnabled", setting.medical_allowances AS "medicalAllowances",
      setting.medical_employee_rate AS "medicalEmployeeRate", setting.medical_employer_rate AS "medicalEmployerRate",
      setting.cbhi_enabled AS "cbhiEnabled", setting.cbhi_allowances AS "cbhiAllowances",
      setting.cbhi_employee_rate AS "cbhiEmployeeRate", setting.cbhi_employer_rate AS "cbhiEmployerRate",
      setting.payment_frequency AS "paymentFrequency", setting.payment_day AS "paymentDay",
      setting.bank_name AS "bankName", setting.bank_account_name AS "bankAccountName",
      setting.bank_account_last4 AS "bankAccountLast4", (setting.id IS NOT NULL) AS "salaryConfigured"
      FROM users user LEFT JOIN payroll_salary_settings setting
        ON setting.user_id = user.id AND setting.school_id = user.school_id
      WHERE user.school_id = ? AND user.is_active = TRUE AND user.role NOT IN ('student', 'parent', 'super_admin')
      ORDER BY user.role, user.full_name`, [schoolId]);
        res.json({ staff });
    });

    router.put('/staff/:userId', requireAuth, authorize('admin', 'school_admin', 'school_director'), async (req, res) => {
        const schoolId = getSchool(req, res);
        if (!schoolId) return;
        const userId = integerId(req.params.userId);
        if (!userId) return res.status(400).json({ error: 'A valid staff member is required.' });
        const baseCents = amountCents(req.body?.baseSalary);
        const allowanceCents = amountCents(req.body?.allowances || 0);
        const savingsCents = amountCents(req.body?.savingsEnabled ? req.body?.savingsAmount || 0 : 0);
        const deductionCents = amountCents(req.body?.manualDeduction || 0);
        const statutoryConfig = {
            taxableAllowances: req.body?.taxableAllowances || 0,
            taxRelief: req.body?.taxRelief || 0,
            pensionableAllowances: req.body?.pensionableAllowances || 0,
            hazardAllowances: req.body?.hazardAllowances || 0,
            maternityEnabled: Boolean(req.body?.maternityEnabled),
            maternityAllowances: req.body?.maternityAllowances || 0,
            medicalEnabled: Boolean(req.body?.medicalEnabled),
            medicalAllowances: req.body?.medicalAllowances || 0,
            medicalEmployeeRate: req.body?.medicalEmployeeRate || 0,
            medicalEmployerRate: req.body?.medicalEmployerRate || 0,
            cbhiEnabled: Boolean(req.body?.cbhiEnabled),
            cbhiAllowances: req.body?.cbhiAllowances || 0,
            cbhiEmployeeRate: req.body?.cbhiEmployeeRate || 0,
            cbhiEmployerRate: req.body?.cbhiEmployerRate || 0,
        };
        const statutory = calculatePayrollStatutory({
            salary: req.body?.baseSalary,
            allowances: req.body?.allowances || 0,
            ...statutoryConfig,
        });
        const paymentDay = Number(req.body?.paymentDay || 1);
        const frequency = String(req.body?.paymentFrequency || 'monthly');
        if (baseCents === null || allowanceCents === null || savingsCents === null || deductionCents === null
            || !statutory
            || [statutoryConfig.medicalEmployeeRate, statutoryConfig.medicalEmployerRate,
                statutoryConfig.cbhiEmployeeRate, statutoryConfig.cbhiEmployerRate]
                .some((rate) => rateBasisPoints(rate) === null)
            || !Number.isInteger(paymentDay) || paymentDay < 1 || paymentDay > 28
            || frequency !== 'monthly') {
            return res.status(400).json({ error: 'Enter valid salary, statutory bases/rates, deductions, payment frequency, and day. Statutory allowance bases cannot exceed total allowances.' });
        }
        if (savingsCents + deductionCents > baseCents + allowanceCents) {
            return res.status(400).json({ error: 'Savings and manual deductions cannot exceed gross pay.' });
        }
        const bankAccount = String(req.body?.bankAccountNumber || '').replace(/\s/g, '');
        const bankName = String(req.body?.bankName || '').trim().slice(0, 100) || null;
        const bankAccountName = String(req.body?.bankAccountName || '').trim().slice(0, 160) || null;
        if (bankAccount && (!/^[A-Za-z0-9-]{6,34}$/.test(bankAccount) || !bankName || !bankAccountName)) {
            return res.status(400).json({ error: 'Enter the bank, account holder and a valid account number.' });
        }
        let encrypted = { ciphertext: null, iv: null, tag: null };
        try { if (bankAccount) encrypted = encryptAccount(bankAccount); }
        catch (error) { return res.status(error.statusCode || 503).json({ error: error.message }); }

        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            const [[staff]] = await connection.query(`SELECT id, role FROM users
        WHERE id = ? AND school_id = ? AND is_active = TRUE AND role NOT IN ('student', 'parent', 'super_admin') FOR UPDATE`, [userId, schoolId]);
            if (!staff) {
                await connection.rollback();
                return res.status(404).json({ error: 'Active staff member not found in this school.' });
            }
            await connection.query(`INSERT INTO payroll_salary_settings
        (school_id, user_id, base_salary, allowances, savings_enabled, savings_amount,
         manual_deduction, deduction_reason, payment_frequency, payment_day, bank_account_last4,
         bank_name, bank_account_name, bank_account_ciphertext, bank_account_iv, bank_account_tag,
         taxable_allowances, tax_relief, pensionable_allowances, hazard_allowances,
         maternity_enabled, maternity_allowances, medical_enabled, medical_allowances,
         medical_employee_rate, medical_employer_rate, cbhi_enabled, cbhi_allowances,
         cbhi_employee_rate, cbhi_employer_rate, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (school_id, user_id) DO UPDATE SET
          base_salary = EXCLUDED.base_salary, allowances = EXCLUDED.allowances,
          savings_enabled = EXCLUDED.savings_enabled, savings_amount = EXCLUDED.savings_amount,
          manual_deduction = EXCLUDED.manual_deduction, deduction_reason = EXCLUDED.deduction_reason,
          payment_frequency = EXCLUDED.payment_frequency, payment_day = EXCLUDED.payment_day,
          bank_account_last4 = COALESCE(EXCLUDED.bank_account_last4, payroll_salary_settings.bank_account_last4),
          bank_name = EXCLUDED.bank_name, bank_account_name = EXCLUDED.bank_account_name,
          bank_account_ciphertext = COALESCE(EXCLUDED.bank_account_ciphertext, payroll_salary_settings.bank_account_ciphertext),
          bank_account_iv = COALESCE(EXCLUDED.bank_account_iv, payroll_salary_settings.bank_account_iv),
          bank_account_tag = COALESCE(EXCLUDED.bank_account_tag, payroll_salary_settings.bank_account_tag),
          taxable_allowances = EXCLUDED.taxable_allowances, tax_relief = EXCLUDED.tax_relief,
          pensionable_allowances = EXCLUDED.pensionable_allowances, hazard_allowances = EXCLUDED.hazard_allowances,
          maternity_enabled = EXCLUDED.maternity_enabled, maternity_allowances = EXCLUDED.maternity_allowances,
          medical_enabled = EXCLUDED.medical_enabled, medical_allowances = EXCLUDED.medical_allowances,
          medical_employee_rate = EXCLUDED.medical_employee_rate, medical_employer_rate = EXCLUDED.medical_employer_rate,
          cbhi_enabled = EXCLUDED.cbhi_enabled, cbhi_allowances = EXCLUDED.cbhi_allowances,
          cbhi_employee_rate = EXCLUDED.cbhi_employee_rate, cbhi_employer_rate = EXCLUDED.cbhi_employer_rate,
          updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP`, [
                schoolId, userId, money(baseCents), money(allowanceCents), Boolean(req.body?.savingsEnabled), money(savingsCents),
                money(deductionCents), String(req.body?.deductionReason || '').trim().slice(0, 240) || null,
                frequency, paymentDay, bankAccount ? bankAccount.slice(-4) : null, bankName, bankAccountName,
                encrypted.ciphertext, encrypted.iv, encrypted.tag,
                money(amountCents(statutoryConfig.taxableAllowances)), money(amountCents(statutoryConfig.taxRelief)),
                money(amountCents(statutoryConfig.pensionableAllowances)), money(amountCents(statutoryConfig.hazardAllowances)),
                statutoryConfig.maternityEnabled, money(amountCents(statutoryConfig.maternityAllowances)),
                statutoryConfig.medicalEnabled, money(amountCents(statutoryConfig.medicalAllowances)),
                String(statutoryConfig.medicalEmployeeRate), String(statutoryConfig.medicalEmployerRate),
                statutoryConfig.cbhiEnabled, money(amountCents(statutoryConfig.cbhiAllowances)),
                String(statutoryConfig.cbhiEmployeeRate), String(statutoryConfig.cbhiEmployerRate), req.user.sub,
            ]);
            await addAudit(connection, req, schoolId, 'salary_settings_updated', 'staff', userId, {
                baseSalary: money(baseCents), allowances: money(allowanceCents), savingsAmount: money(savingsCents),
                manualDeduction: money(deductionCents), paymentFrequency: frequency,
            });
            await connection.commit();
            res.json({ message: 'Salary settings saved.' });
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally { connection.release(); }
    });

    router.get('/runs', requireAuth, authorize(...PAYROLL_ROLES), async (req, res) => {
        const schoolId = getSchool(req, res);
        if (!schoolId) return;
        const params = [schoolId];
        let employeeClause = '';
        if (!canManage(req.user.role) && !canOperate(req.user.role)) {
            employeeClause = ' AND EXISTS (SELECT 1 FROM payroll_run_items item WHERE item.run_id = run.id AND item.user_id = ?)';
            params.push(req.user.sub);
        }
        const [runs] = await pool.query(`SELECT run.id, run.period_month AS "periodMonth",
            run.scheduled_payment_date AS "scheduledPaymentDate", run.status,
      run.requested_at AS "requestedAt", run.approved_at AS "approvedAt", run.paid_at AS "paidAt",
      COUNT(item.id) AS "staffCount", COALESCE(SUM(item.gross_amount), 0) AS "grossTotal",
      COALESCE(SUM(item.savings_amount), 0) AS "savingsTotal", COALESCE(SUM(item.net_amount), 0) AS "netTotal",
      COALESCE(SUM(item.platform_fee), 0) AS "platformFeeTotal",
      COALESCE(SUM(item.paye_amount), 0) AS "payeTotal",
      COALESCE(SUM(item.employer_pension + item.employer_occupational_hazards + item.employer_maternity + item.employer_medical + item.employer_cbhi), 0) AS "employerContributionsTotal"
      FROM payroll_runs run LEFT JOIN payroll_run_items item ON item.run_id = run.id AND item.school_id = run.school_id
      WHERE run.school_id = ?${employeeClause}
      GROUP BY run.id ORDER BY run.period_month DESC LIMIT 24`, params);
        res.json({ runs });
    });

    router.get('/runs/:id', requireAuth, authorize(...PAYROLL_ROLES), async (req, res) => {
        const schoolId = getSchool(req, res);
        if (!schoolId) return;
        const runId = integerId(req.params.id);
        if (!runId) return res.status(400).json({ error: 'A valid payroll run is required.' });
        const [[run]] = await pool.query(`SELECT id, period_month AS "periodMonth",
            scheduled_payment_date AS "scheduledPaymentDate", status,
      requested_at AS "requestedAt", approved_at AS "approvedAt", paid_at AS "paidAt",
      approval_comment AS "approvalComment", payment_reference AS "paymentReference"
      FROM payroll_runs WHERE id = ? AND school_id = ? LIMIT 1`, [runId, schoolId]);
        if (!run) return res.status(404).json({ error: 'Payroll run not found.' });
        const params = [runId, schoolId];
        let employeeClause = '';
        if (!canManage(req.user.role) && !canOperate(req.user.role)) {
            employeeClause = ' AND item.user_id = ?';
            params.push(req.user.sub);
        }
        const [items] = await pool.query(`SELECT item.id, item.user_id AS "userId", user.full_name AS "fullName",
      item.role, item.salary_amount AS salary, item.allowances, item.savings_amount AS savings,
      item.manual_deduction AS deduction, item.gross_amount AS gross, item.net_amount AS net,
      item.platform_fee AS "platformFee", item.bank_name AS "bankName",
      item.taxable_income AS "taxableIncome", item.paye_amount AS paye,
      item.employee_pension AS "employeePension", item.employee_maternity AS "employeeMaternity",
      item.employee_medical AS "employeeMedical", item.employee_cbhi AS "employeeCbhi",
      item.employer_pension AS "employerPension", item.employer_occupational_hazards AS "employerOccupationalHazards",
      item.employer_maternity AS "employerMaternity", item.employer_medical AS "employerMedical",
      item.employer_cbhi AS "employerCbhi",
      item.bank_account_name AS "bankAccountName", item.bank_account_last4 AS "bankAccountLast4",
      item.bank_account_ciphertext AS "bankAccountCiphertext", item.bank_account_iv AS "bankAccountIv",
      item.bank_account_tag AS "bankAccountTag"
      FROM payroll_run_items item JOIN users user ON user.id = item.user_id AND user.school_id = item.school_id
      WHERE item.run_id = ? AND item.school_id = ?${employeeClause} ORDER BY user.role, user.full_name`, params);
        const visibleItems = items.map((item) => {
            const { bankAccountCiphertext, bankAccountIv, bankAccountTag, ...visible } = item;
            if (canOperate(req.user.role) && run.status === 'approved' && item.bankAccountCiphertext) {
                try { visible.bankAccountNumber = decryptAccount(bankAccountCiphertext, bankAccountIv, bankAccountTag); }
                catch { visible.bankAccountNumber = null; }
            }
            return visible;
        });
        const contributionParams = [runId, schoolId];
        let contributionEmployeeClause = '';
        if (!canManage(req.user.role) && !canOperate(req.user.role)) {
            contributionEmployeeClause = ' AND user_id = ?';
            contributionParams.push(req.user.sub);
        }
        const [contributions] = await pool.query(`SELECT user_id AS "userId", contribution_code AS code,
        funding_side AS "fundingSide", contribution_base AS base, amount
        FROM payroll_contribution_ledger WHERE run_id = ? AND school_id = ?${contributionEmployeeClause}
        ORDER BY user_id, contribution_code, funding_side`, contributionParams);
        res.json({ run, items: visibleItems, contributions });
    });

    router.get('/runs/:id/payslip', requireAuth, authorize(...PAYROLL_ROLES), async (req, res) => {
        const schoolId = getSchool(req, res);
        if (!schoolId) return;
        const runId = integerId(req.params.id);
        const requestedUserId = req.query.userId ? integerId(req.query.userId) : Number(req.user.sub);
        if (!runId || !requestedUserId) return res.status(400).json({ error: 'A valid payslip is required.' });
        if (!canManage(req.user.role) && !canOperate(req.user.role) && requestedUserId !== Number(req.user.sub)) {
            return res.status(403).json({ error: 'You can only download your own payslip.' });
        }
        const [[payslip]] = await pool.query(`SELECT run.period_month AS "periodMonth", run.payment_reference AS "paymentReference",
      run.paid_at AS "paidAt", item.role, item.salary_amount AS salary, item.allowances,
      item.savings_amount AS savings, item.manual_deduction AS deduction, item.platform_fee AS "platformFee",
      item.taxable_income AS "taxableIncome", item.paye_amount AS paye,
      item.employee_pension AS "employeePension", item.employer_pension AS "employerPension",
      item.employer_occupational_hazards AS "employerOccupationalHazards",
      item.employee_maternity AS "employeeMaternity", item.employer_maternity AS "employerMaternity",
      item.employee_medical AS "employeeMedical", item.employer_medical AS "employerMedical",
      item.employee_cbhi AS "employeeCbhi", item.employer_cbhi AS "employerCbhi",
      item.gross_amount AS gross, item.net_amount AS net, user.full_name AS "fullName", school.school_name AS "schoolName"
      FROM payroll_run_items item JOIN payroll_runs run ON run.id = item.run_id AND run.school_id = item.school_id
      JOIN users user ON user.id = item.user_id AND user.school_id = item.school_id
      JOIN schools school ON school.id = item.school_id
      WHERE item.run_id = ? AND item.school_id = ? AND item.user_id = ? AND run.status = 'paid' LIMIT 1`, [runId, schoolId, requestedUserId]);
        if (!payslip) return res.status(404).json({ error: 'Paid payslip not found.' });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="FKAMS-payslip-${String(payslip.periodMonth).slice(0, 7)}.pdf"`);
        const document = new PDFDocument({ size: 'A4', margin: 56 });
        document.pipe(res);
        document.fontSize(20).fillColor('#123b40').text('Salary payslip');
        document.moveDown(0.4).fontSize(11).fillColor('#334155').text(payslip.schoolName || 'School');
        document.moveDown(0.6).fontSize(10).text(`Employee: ${payslip.fullName}`).text(`Role: ${String(payslip.role).replaceAll('_', ' ')}`).text(`Period: ${String(payslip.periodMonth).slice(0, 7)}`);
        document.moveDown().fontSize(10).fillColor('#0f172a');
        const lines = [
            ['Base salary', payslip.salary], ['Allowances', payslip.allowances], ['Gross pay', payslip.gross],
            ['Savings', `-${payslip.savings}`], ['Other deduction', `-${payslip.deduction}`],
            ['PAYE', `-${payslip.paye}`], ['Employee pension', `-${payslip.employeePension}`],
            ['Employee maternity', `-${payslip.employeeMaternity}`], ['Employee medical', `-${payslip.employeeMedical}`],
            ['Employee CBHI', `-${payslip.employeeCbhi}`], ['Platform commission', `-${payslip.platformFee}`],
            ['Employer pension (not deducted)', payslip.employerPension],
            ['Employer occupational hazards (not deducted)', payslip.employerOccupationalHazards],
            ['Employer maternity (not deducted)', payslip.employerMaternity],
            ['Employer medical (not deducted)', payslip.employerMedical],
            ['Employer CBHI (not deducted)', payslip.employerCbhi], ['Net pay', payslip.net],
        ];
        for (const [label, value] of lines) document.text(`${label.padEnd(27)} ${Number(value || 0).toLocaleString()} RWF`);
        document.moveDown().fontSize(9).fillColor('#64748b').text(`Payment reference: ${payslip.paymentReference || '—'}`);
        document.text(`Paid on: ${payslip.paidAt ? new Date(payslip.paidAt).toLocaleDateString() : '—'}`);
        document.end();
    });

    router.get('/runs/:id/payment-export', requireAuth, authorize('accountant'), async (req, res) => {
        const schoolId = getSchool(req, res);
        if (!schoolId) return;
        const runId = integerId(req.params.id);
        if (!runId) return res.status(400).json({ error: 'A valid payroll run is required.' });
        const [[run]] = await pool.query(`SELECT period_month AS "periodMonth", scheduled_payment_date AS "scheduledPaymentDate", status
          FROM payroll_runs WHERE id = ? AND school_id = ? LIMIT 1`, [runId, schoolId]);
        if (!run || run.status !== 'approved') return res.status(run ? 409 : 404).json({ error: run ? 'Only approved payroll can be exported.' : 'Payroll run not found.' });
        const [items] = await pool.query(`SELECT user.full_name AS "fullName", item.role,
          item.bank_name AS "bankName", item.bank_account_name AS "bankAccountName",
          item.bank_account_ciphertext AS "bankAccountCiphertext", item.bank_account_iv AS "bankAccountIv",
          item.bank_account_tag AS "bankAccountTag", item.net_amount AS "netAmount"
          FROM payroll_run_items item JOIN users user ON user.id = item.user_id AND user.school_id = item.school_id
          WHERE item.run_id = ? AND item.school_id = ? ORDER BY user.role, user.full_name`, [runId, schoolId]);
        if (!items.length || items.some((item) => !item.bankAccountCiphertext)) {
            return res.status(409).json({ error: 'Every payroll recipient needs a saved bank account before export.' });
        }
        const rows = [['Employee', 'Role', 'Bank', 'Account holder', 'Account number', 'Net amount', 'Currency']];
        try {
            for (const item of items) {
                rows.push([
                    item.fullName,
                    item.role.replaceAll('_', ' '),
                    item.bankName,
                    item.bankAccountName,
                    decryptAccount(item.bankAccountCiphertext, item.bankAccountIv, item.bankAccountTag),
                    Number(item.netAmount || 0).toFixed(2),
                    'RWF',
                ]);
            }
        } catch {
            return res.status(503).json({ error: 'Unable to decrypt one or more bank destinations.' });
        }
        const content = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="FKAMS-payroll-${String(run.periodMonth).slice(0, 7)}.csv"`);
        res.send(`\uFEFF${content}`);
    });

    router.patch('/runs/:id/items/:itemId', requireAuth, authorize('accountant'), async (req, res) => {
        const schoolId = getSchool(req, res);
        if (!schoolId) return;
        const runId = integerId(req.params.id);
        const itemId = integerId(req.params.itemId);
        if (!runId || !itemId) return res.status(400).json({ error: 'A valid payroll item is required.' });
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            const [[run]] = await connection.query('SELECT id, status FROM payroll_runs WHERE id = ? AND school_id = ? FOR UPDATE', [runId, schoolId]);
            if (!run || !['draft', 'rejected'].includes(run.status)) {
                await connection.rollback();
                return res.status(run ? 409 : 404).json({ error: run ? 'Only draft or rejected payroll items can be edited.' : 'Payroll run not found.' });
            }
            const [[item]] = await connection.query(`SELECT id, user_id AS "userId", salary_amount AS salary, allowances,
        savings_amount AS savings, manual_deduction AS deduction, platform_fee AS "platformFee",
        statutory_config AS "statutoryConfig"
        FROM payroll_run_items WHERE id = ? AND run_id = ? AND school_id = ? FOR UPDATE`, [itemId, runId, schoolId]);
            if (!item) { await connection.rollback(); return res.status(404).json({ error: 'Payroll item not found.' }); }
            const salary = req.body?.salary === undefined ? amountCents(item.salary) : amountCents(req.body.salary);
            const allowances = req.body?.allowances === undefined ? amountCents(item.allowances) : amountCents(req.body.allowances);
            const savings = req.body?.savings === undefined ? amountCents(item.savings) : amountCents(req.body.savings);
            const deduction = req.body?.deduction === undefined ? amountCents(item.deduction) : amountCents(req.body.deduction);
            const platformFee = amountCents(item.platformFee) || 0;
            const gross = (salary || 0) + (allowances || 0);
            const statutoryConfig = item.statutoryConfig?.version === 1 ? item.statutoryConfig : null;
            const statutory = statutoryConfig ? calculatePayrollStatutory({
                salary: money(salary || 0),
                allowances: money(allowances || 0),
                ...statutoryConfig,
            }) : null;
            const statutoryDeductions = statutory
                ? statutory.paye + statutory.employeePension + statutory.employeeMaternity + statutory.employeeMedical + statutory.employeeCbhi
                : 0;
            if ([salary, allowances, savings, deduction].some((value) => value === null)
                || (statutoryConfig && !statutory)
                || savings + deduction + statutoryDeductions + platformFee > gross) {
                await connection.rollback();
                return res.status(400).json({ error: 'Enter valid amounts; statutory deductions, other deductions and commission cannot exceed gross pay.' });
            }
            const statutoryColumns = statutory ? `, taxable_income = ?, paye_amount = ?, pensionable_base = ?,
        employee_pension = ?, employer_pension = ?, hazard_base = ?, employer_occupational_hazards = ?,
        maternity_base = ?, employee_maternity = ?, employer_maternity = ?, medical_base = ?,
        employee_medical = ?, employer_medical = ?, cbhi_base = ?, employee_cbhi = ?, employer_cbhi = ?` : '';
            const statutoryValues = statutory ? statutoryAmounts(statutory) : [];
            await connection.query(`UPDATE payroll_run_items SET salary_amount = ?, allowances = ?, savings_amount = ?,
        manual_deduction = ?, gross_amount = ?, net_amount = ?${statutoryColumns}
        WHERE id = ? AND run_id = ? AND school_id = ?`, [
                money(salary), money(allowances), money(savings), money(deduction), money(gross),
                money(gross - savings - deduction - statutoryDeductions - platformFee),
                ...statutoryValues, itemId, runId, schoolId,
            ]);
            if (statutory) await saveStatutoryLedger(connection, schoolId, runId, item.userId, statutory, true);
            await addAudit(connection, req, schoolId, 'payroll_item_edited', 'payroll_run', runId, { itemId });
            await connection.commit();
            res.json({ message: 'Payroll item updated.' });
        } catch (error) { await connection.rollback(); throw error; }
        finally { connection.release(); }
    });

    router.delete('/runs/:id/items/:itemId', requireAuth, authorize('accountant'), async (req, res) => {
        const schoolId = getSchool(req, res);
        if (!schoolId) return;
        const runId = integerId(req.params.id);
        const itemId = integerId(req.params.itemId);
        if (!runId || !itemId) return res.status(400).json({ error: 'A valid payroll item is required.' });
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            const [[run]] = await connection.query('SELECT id, status FROM payroll_runs WHERE id = ? AND school_id = ? FOR UPDATE', [runId, schoolId]);
            if (!run || !['draft', 'rejected'].includes(run.status)) {
                await connection.rollback();
                return res.status(run ? 409 : 404).json({ error: run ? 'Only draft or rejected payroll items can be removed.' : 'Payroll run not found.' });
            }
            const [result] = await connection.query('DELETE FROM payroll_run_items WHERE id = ? AND run_id = ? AND school_id = ?', [itemId, runId, schoolId]);
            if (!result.affectedRows) { await connection.rollback(); return res.status(404).json({ error: 'Payroll item not found.' }); }
            await addAudit(connection, req, schoolId, 'payroll_item_removed', 'payroll_run', runId, { itemId });
            await connection.commit();
            res.json({ message: 'Staff member removed from payroll draft.' });
        } catch (error) { await connection.rollback(); throw error; }
        finally { connection.release(); }
    });

    router.post('/runs', requireAuth, authorize('accountant'), async (req, res) => {
        const schoolId = getSchool(req, res);
        if (!schoolId) return;
        const periodMonth = periodDate(req.body?.periodMonth);
        if (!periodMonth) return res.status(400).json({ error: 'Choose a valid payroll month.' });
        const userIds = Array.isArray(req.body?.userIds) ? [...new Set(req.body.userIds.map(integerId).filter(Boolean))] : [];
        const roles = Array.isArray(req.body?.roles) ? [...new Set(req.body.roles.filter((role) => PAYROLL_ROLES.has(role)))] : [];
        const params = [schoolId];
        let filter = '';
        if (userIds.length) { filter += ' AND setting.user_id = ANY(?)'; params.push(userIds); }
        if (roles.length) { filter += ' AND user.role = ANY(?)'; params.push(roles); }
        const [salaryRows] = await pool.query(`SELECT setting.user_id AS "userId", user.role,
        setting.payment_day AS "paymentDay",
      setting.base_salary AS salary, setting.allowances, setting.savings_enabled AS "savingsEnabled",
      setting.savings_amount AS savings, setting.manual_deduction AS deduction,
      setting.taxable_allowances AS "taxableAllowances", setting.tax_relief AS "taxRelief",
      setting.pensionable_allowances AS "pensionableAllowances", setting.hazard_allowances AS "hazardAllowances",
      setting.maternity_enabled AS "maternityEnabled", setting.maternity_allowances AS "maternityAllowances",
      setting.medical_enabled AS "medicalEnabled", setting.medical_allowances AS "medicalAllowances",
      setting.medical_employee_rate AS "medicalEmployeeRate", setting.medical_employer_rate AS "medicalEmployerRate",
      setting.cbhi_enabled AS "cbhiEnabled", setting.cbhi_allowances AS "cbhiAllowances",
      setting.cbhi_employee_rate AS "cbhiEmployeeRate", setting.cbhi_employer_rate AS "cbhiEmployerRate",
      setting.bank_name AS "bankName", setting.bank_account_name AS "bankAccountName",
      setting.bank_account_last4 AS "bankAccountLast4", setting.bank_account_ciphertext AS "bankAccountCiphertext",
      setting.bank_account_iv AS "bankAccountIv", setting.bank_account_tag AS "bankAccountTag"
      FROM payroll_salary_settings setting JOIN users user ON user.id = setting.user_id AND user.school_id = setting.school_id
      WHERE setting.school_id = ? AND user.is_active = TRUE${filter}
      ORDER BY user.role, user.full_name`, params);
        if (!salaryRows.length) return res.status(400).json({ error: 'No active staff with saved salary settings match this payroll.' });
        const defaultPaymentDay = Number(salaryRows[0].paymentDay || 1);
        const requestedPaymentDate = req.body?.scheduledPaymentDate
            || `${periodMonth.slice(0, 7)}-${String(defaultPaymentDay).padStart(2, '0')}`;
        const paymentDate = scheduledPaymentDate(requestedPaymentDate, periodMonth);
        if (!paymentDate) return res.status(400).json({ error: 'Choose a valid payment date within the selected payroll month.' });
        const scheduleDay = Number(paymentDate.slice(-2));
        if (!req.body?.scheduledPaymentDate && salaryRows.some((staff) => Number(staff.paymentDay || 1) !== scheduleDay)) {
            return res.status(400).json({ error: 'Selected staff have different pay days. Choose a payment date for this payroll.' });
        }
        const [[commission]] = await pool.query('SELECT commission_per_employee AS amount FROM payroll_platform_settings WHERE id = 1');
        const platformFeeCents = amountCents(commission?.amount || 0) ?? 0;
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            const [[existing]] = await connection.query('SELECT id FROM payroll_runs WHERE school_id = ? AND period_month = ? AND scheduled_payment_date = ? FOR UPDATE', [schoolId, periodMonth, paymentDate]);
            if (existing) {
                await connection.rollback();
                return res.status(409).json({ error: 'A payroll run already exists for this payment date.' });
            }
            const [created] = await connection.query(`INSERT INTO payroll_runs
        (school_id, period_month, scheduled_payment_date, status, requested_by) VALUES (?, ?, ?, 'draft', ?) RETURNING id`, [schoolId, periodMonth, paymentDate, req.user.sub]);
            for (const staff of salaryRows) {
                const salary = amountCents(staff.salary) || 0;
                const allowances = amountCents(staff.allowances) || 0;
                const savings = staff.savingsEnabled ? amountCents(staff.savings) || 0 : 0;
                const deduction = amountCents(staff.deduction) || 0;
                const gross = salary + allowances;
                const statutory = calculatePayrollStatutory({
                    salary: money(salary),
                    allowances: money(allowances),
                    taxableAllowances: staff.taxableAllowances || 0,
                    taxRelief: staff.taxRelief || 0,
                    pensionableAllowances: staff.pensionableAllowances || 0,
                    hazardAllowances: staff.hazardAllowances || 0,
                    maternityEnabled: staff.maternityEnabled,
                    maternityAllowances: staff.maternityAllowances || 0,
                    medicalEnabled: staff.medicalEnabled,
                    medicalAllowances: staff.medicalAllowances || 0,
                    medicalEmployeeRate: staff.medicalEmployeeRate || 0,
                    medicalEmployerRate: staff.medicalEmployerRate || 0,
                    cbhiEnabled: staff.cbhiEnabled,
                    cbhiAllowances: staff.cbhiAllowances || 0,
                    cbhiEmployeeRate: staff.cbhiEmployeeRate || 0,
                    cbhiEmployerRate: staff.cbhiEmployerRate || 0,
                });
                if (!statutory) throw Object.assign(new Error(`Invalid statutory contribution settings for staff ${staff.userId}.`), { statusCode: 400 });
                const statutoryDeductions = statutory.paye + statutory.employeePension + statutory.employeeMaternity
                    + statutory.employeeMedical + statutory.employeeCbhi;
                if (savings + deduction + statutoryDeductions + platformFeeCents > gross) {
                    throw Object.assign(new Error(`Statutory deductions, savings, other deductions and platform commission exceed gross pay for staff ${staff.userId}.`), { statusCode: 400 });
                }
                await connection.query(`INSERT INTO payroll_run_items
          (school_id, run_id, user_id, role, salary_amount, allowances, savings_amount,
           manual_deduction, gross_amount, net_amount, platform_fee, statutory_config,
           taxable_income, paye_amount, pensionable_base, employee_pension, employer_pension,
           hazard_base, employer_occupational_hazards, maternity_base, employee_maternity, employer_maternity,
           medical_base, employee_medical, employer_medical, cbhi_base, employee_cbhi, employer_cbhi,
           bank_name, bank_account_name, bank_account_last4, bank_account_ciphertext, bank_account_iv, bank_account_tag)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
                    schoolId, created.insertId, staff.userId, staff.role, money(salary), money(allowances), money(savings),
                    money(deduction), money(gross), money(gross - savings - deduction - statutoryDeductions - platformFeeCents),
                    money(platformFeeCents), JSON.stringify(statutory.config), ...statutoryAmounts(statutory),
                    staff.bankName, staff.bankAccountName, staff.bankAccountLast4,
                    staff.bankAccountCiphertext, staff.bankAccountIv, staff.bankAccountTag,
                ]);
                await saveStatutoryLedger(connection, schoolId, created.insertId, staff.userId, statutory);
            }
            await addAudit(connection, req, schoolId, 'payroll_run_created', 'payroll_run', created.insertId, { periodMonth, staffCount: salaryRows.length });
            await connection.commit();
            res.status(201).json({ id: created.insertId, staffCount: salaryRows.length, message: 'Payroll draft created.' });
        } catch (error) {
            await connection.rollback();
            if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
            if (error.code === '23505') return res.status(409).json({ error: 'A payroll run already exists for this payment date.' });
            throw error;
        } finally { connection.release(); }
    });

    router.post('/runs/:id/request', requireAuth, authorize('accountant'), async (req, res) => {
        const schoolId = getSchool(req, res);
        if (!schoolId) return;
        const runId = integerId(req.params.id);
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            const [[run]] = await connection.query('SELECT id, status FROM payroll_runs WHERE id = ? AND school_id = ? FOR UPDATE', [runId, schoolId]);
            if (!run || !['draft', 'rejected'].includes(run.status)) {
                await connection.rollback();
                return res.status(run ? 409 : 404).json({ error: run ? 'Only draft or rejected payroll can be submitted.' : 'Payroll run not found.' });
            }
            const [[items]] = await connection.query('SELECT COUNT(*) AS count FROM payroll_run_items WHERE run_id = ? AND school_id = ?', [runId, schoolId]);
            if (Number(items?.count || 0) < 1) {
                await connection.rollback();
                return res.status(409).json({ error: 'Add at least one staff member before requesting payroll approval.' });
            }
            await connection.query(`UPDATE payroll_runs SET status = 'requested', requested_by = ?, requested_at = CURRENT_TIMESTAMP,
        approval_comment = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND school_id = ?`, [req.user.sub, runId, schoolId]);
            await addAudit(connection, req, schoolId, 'payroll_run_requested', 'payroll_run', runId);
            await connection.commit();
            res.json({ message: 'Payroll request sent for approval.' });
        } catch (error) { await connection.rollback(); throw error; }
        finally { connection.release(); }
    });

    router.post('/runs/:id/decision', requireAuth, authorize('admin', 'school_admin', 'school_director'), async (req, res) => {
        const schoolId = getSchool(req, res);
        if (!schoolId) return;
        const runId = integerId(req.params.id);
        const decision = String(req.body?.decision || '');
        const comment = String(req.body?.comment || '').trim().slice(0, 3000) || null;
        if (!runId || !['approved', 'rejected'].includes(decision)) return res.status(400).json({ error: 'Choose approve or reject for a valid payroll.' });
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            const [[run]] = await connection.query('SELECT id, status FROM payroll_runs WHERE id = ? AND school_id = ? FOR UPDATE', [runId, schoolId]);
            if (!run || run.status !== 'requested') {
                await connection.rollback();
                return res.status(run ? 409 : 404).json({ error: run ? 'Only requested payroll can be reviewed.' : 'Payroll run not found.' });
            }
            await connection.query(`UPDATE payroll_runs SET status = ?, approved_by = ?, approval_comment = ?,
        approved_at = CASE WHEN ? = 'approved' THEN CURRENT_TIMESTAMP ELSE NULL END,
        updated_at = CURRENT_TIMESTAMP WHERE id = ? AND school_id = ?`, [decision, req.user.sub, comment, decision, runId, schoolId]);
            await addAudit(connection, req, schoolId, `payroll_run_${decision}`, 'payroll_run', runId, { comment });
            await connection.commit();
            res.json({ message: decision === 'approved' ? 'Payroll approved for payment.' : 'Payroll rejected.' });
        } catch (error) { await connection.rollback(); throw error; }
        finally { connection.release(); }
    });

    router.post('/runs/:id/pay', requireAuth, authorize('accountant'), async (req, res) => {
        const schoolId = getSchool(req, res);
        if (!schoolId) return;
        const runId = integerId(req.params.id);
        const reference = String(req.body?.paymentReference || '').trim().slice(0, 120);
        if (!runId || !reference) return res.status(400).json({ error: 'Enter the bank transfer reference to record payment.' });
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            const [[run]] = await connection.query('SELECT id, status, scheduled_payment_date > CURRENT_DATE AS "paymentDateNotReached" FROM payroll_runs WHERE id = ? AND school_id = ? FOR UPDATE', [runId, schoolId]);
            if (!run || run.status !== 'approved') {
                await connection.rollback();
                return res.status(run ? 409 : 404).json({ error: run ? 'Only approved payroll can be recorded as paid.' : 'Payroll run not found.' });
            }
            if (run.paymentDateNotReached) {
                await connection.rollback();
                return res.status(409).json({ error: 'Payment date has not arrived yet.' });
            }
            const [[missingBank]] = await connection.query(`SELECT COUNT(*) AS count FROM payroll_run_items
        WHERE run_id = ? AND school_id = ? AND bank_account_ciphertext IS NULL`, [runId, schoolId]);
            if (Number(missingBank?.count || 0) > 0) {
                await connection.rollback();
                return res.status(409).json({ error: 'Set a bank account for every staff member before recording salary payment.' });
            }
            await connection.query(`UPDATE payroll_runs SET status = 'paid', paid_by = ?, paid_at = CURRENT_TIMESTAMP,
        payment_reference = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND school_id = ?`, [req.user.sub, reference, runId, schoolId]);
            await addAudit(connection, req, schoolId, 'payroll_run_paid', 'payroll_run', runId, { paymentReference: reference });
            await connection.commit();
            res.json({ message: 'Payment recorded. Bank transfer was not sent by FKAMS.' });
        } catch (error) {
            await connection.rollback();
            if (error.code === '23505') return res.status(409).json({ error: 'That payment reference has already been used.' });
            throw error;
        } finally { connection.release(); }
    });

    router.get('/reclamations', requireAuth, authorize(...PAYROLL_ROLES), async (req, res) => {
        const schoolId = getSchool(req, res);
        if (!schoolId) return;
        const params = [schoolId];
        let employeeClause = '';
        if (!canManage(req.user.role)) { employeeClause = ' AND claim.user_id = ?'; params.push(req.user.sub); }
        const [reclamations] = await pool.query(`SELECT claim.id, claim.user_id AS "userId", user.full_name AS "fullName",
      claim.payroll_run_id AS "payrollRunId", claim.title, claim.details, claim.status,
      claim.reviewer_comment AS "reviewerComment", claim.created_at AS "createdAt",
      claim.reviewed_at AS "reviewedAt", run.period_month AS "periodMonth"
      FROM payroll_reclamations claim JOIN users user ON user.id = claim.user_id AND user.school_id = claim.school_id
      LEFT JOIN payroll_runs run ON run.id = claim.payroll_run_id AND run.school_id = claim.school_id
      WHERE claim.school_id = ?${employeeClause} ORDER BY claim.created_at DESC LIMIT 100`, params);
        res.json({ reclamations });
    });

    router.post('/reclamations', requireAuth, authorize(...PAYROLL_ROLES), async (req, res) => {
        const schoolId = getSchool(req, res);
        if (!schoolId) return;
        const title = String(req.body?.title || '').trim();
        const rawDetails = String(req.body?.details || '').trim();
        const details = sanitizeHtml(rawDetails, {
            allowedTags: ['a', 'b', 'blockquote', 'br', 'div', 'em', 'i', 'img', 'li', 'ol', 'p', 'span', 'strong', 'u', 'ul'],
            allowedAttributes: { a: ['href', 'target', 'rel'], img: ['src', 'alt', 'style'], p: ['style'], div: ['style'], span: ['style'] },
            allowedSchemes: ['https', 'mailto'],
            allowedSchemesByTag: { img: ['https', 'data'] },
            allowedStyles: {
                '*': {
                    'text-align': [/^(left|right|center|justify)$/],
                    'width': [/^\d{1,3}%$/],
                    'height': [/^auto$/],
                },
            },
        });
        const runId = req.body?.payrollRunId ? integerId(req.body.payrollRunId) : null;
        if (!title || title.length > 180 || !details || details.length > 900000) return res.status(400).json({ error: 'Enter a short title and details (up to 900 KB).' });
        if (runId) {
            const [items] = await pool.query('SELECT id FROM payroll_run_items WHERE run_id = ? AND school_id = ? AND user_id = ? LIMIT 1', [runId, schoolId, req.user.sub]);
            if (!items.length) return res.status(404).json({ error: 'You do not have a payslip for that payroll.' });
        }
        const [created] = await pool.query(`INSERT INTO payroll_reclamations (school_id, user_id, payroll_run_id, title, details)
      VALUES (?, ?, ?, ?, ?)`, [schoolId, req.user.sub, runId, title, details]);
        res.status(201).json({ id: created.insertId, message: 'Salary reclamation submitted.' });
    });

    router.patch('/reclamations/:id', requireAuth, authorize('admin', 'school_admin', 'school_director'), async (req, res) => {
        const schoolId = getSchool(req, res);
        if (!schoolId) return;
        const claimId = integerId(req.params.id);
        const status = String(req.body?.status || '');
        const comment = String(req.body?.comment || '').trim().slice(0, 3000) || null;
        if (!claimId || !['reviewing', 'resolved', 'rejected'].includes(status)) return res.status(400).json({ error: 'Choose a valid reclamation status.' });
        const [result] = await pool.query(`UPDATE payroll_reclamations SET status = ?, reviewer_comment = ?, reviewed_by = ?,
      reviewed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND school_id = ?`, [status, comment, req.user.sub, claimId, schoolId]);
        if (!result.affectedRows) return res.status(404).json({ error: 'Reclamation not found.' });
        res.json({ message: 'Reclamation updated.' });
    });

    router.get('/platform/overview', requireAuth, authorize('super_admin'), async (_req, res) => {
        const [totals] = await pool.query(`SELECT COALESCE(SUM(item.platform_fee) FILTER (WHERE run.status = 'paid' AND run.paid_at::date = CURRENT_DATE), 0) AS today,
      COALESCE(SUM(item.platform_fee) FILTER (WHERE run.status = 'paid' AND run.paid_at >= date_trunc('week', CURRENT_DATE)), 0) AS week,
      COALESCE(SUM(item.platform_fee) FILTER (WHERE run.status = 'paid' AND run.paid_at >= date_trunc('month', CURRENT_DATE)), 0) AS month
      FROM payroll_run_items item JOIN payroll_runs run ON run.id = item.run_id`);
        const [bySchool] = await pool.query(`SELECT school.id AS "schoolId", school.school_name AS "schoolName",
      COALESCE(SUM(item.platform_fee), 0) AS total, COUNT(DISTINCT run.id) AS "paidRuns"
      FROM payroll_run_items item JOIN payroll_runs run ON run.id = item.run_id AND run.status = 'paid'
      JOIN schools school ON school.id = item.school_id
      GROUP BY school.id, school.school_name ORDER BY total DESC LIMIT 12`);
        const [settings] = await pool.query('SELECT commission_per_employee AS amount, updated_at AS "updatedAt" FROM payroll_platform_settings WHERE id = 1');
        const [history] = await pool.query(`SELECT history.id, history.previous_amount AS "previousAmount",
      history.next_amount AS "nextAmount", history.created_at AS "createdAt", user.full_name AS "changedBy"
      FROM payroll_commission_history history LEFT JOIN users user ON user.id = history.changed_by
      ORDER BY history.created_at DESC LIMIT 20`);
        res.json({ totals: totals[0], bySchool, commission: settings[0] || { amount: 500 }, history });
    });

    router.put('/platform/commission', requireAuth, authorize('super_admin'), async (req, res) => {
        const amount = amountCents(req.body?.amount);
        if (amount === null || amount > 100000000) return res.status(400).json({ error: 'Enter a valid commission amount.' });
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            const [[current]] = await connection.query('SELECT commission_per_employee AS amount FROM payroll_platform_settings WHERE id = 1 FOR UPDATE');
            const nextAmount = money(amount);
            if (String(current?.amount || 0) !== nextAmount) {
                await connection.query(`INSERT INTO payroll_commission_history (previous_amount, next_amount, changed_by)
          VALUES (?, ?, ?)`, [current?.amount || 0, nextAmount, req.user.sub]);
                await connection.query(`INSERT INTO payroll_platform_settings (id, commission_per_employee, updated_by, updated_at)
          VALUES (1, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT (id) DO UPDATE SET
          commission_per_employee = EXCLUDED.commission_per_employee, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP`, [nextAmount, req.user.sub]);
            }
            await connection.commit();
            res.json({ message: 'Platform commission updated.', amount: nextAmount });
        } catch (error) { await connection.rollback(); throw error; }
        finally { connection.release(); }
    });

    return router;
}

module.exports = { createPayrollRouter, amountCents, money, periodDate, scheduledPaymentDate, saveStatutoryLedger };