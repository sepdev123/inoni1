const FINANCE_CATEGORIES = {
    'school-fees': {
        invoices: 'invoices',
        payments: 'fees',
        invoiceHasSchoolId: false,
        classSettings: 'school_fee_class_settings',
    },
    'school-feeding': {
        invoices: 'feeding_finance_invoices',
        payments: 'feeding_finance_payments',
        classSettings: 'feeding_finance_settings',
        studentSettings: 'feeding_finance_student_settings',
    },
    transport: {
        invoices: 'transport_finance_invoices',
        payments: 'transport_finance_payments',
        classSettings: 'transport_finance_class_settings',
        studentSettings: 'transport_finance_student_settings',
    },
    'school-material': {
        invoices: 'material_finance_invoices',
        payments: 'material_finance_payments',
        classSettings: 'material_finance_class_settings',
        studentSettings: 'material_finance_student_settings',
    },
    'school-uniform': {
        invoices: 'uniform_finance_invoices',
        payments: 'uniform_finance_payments',
        classSettings: 'uniform_finance_class_settings',
        studentSettings: 'uniform_finance_student_settings',
    },
};

function cents(value) {
    return Math.round((Number(value) || 0) * 100);
}

function calculateCarryForwardAmounts({ expected = 0, paid = 0, openingUnpaid = 0, openingCredit = 0 } = {}) {
    const outstanding = Math.max(cents(expected) + cents(openingUnpaid) - cents(paid) - cents(openingCredit), 0);
    const futureUse = Math.max(cents(paid) + cents(openingCredit) - cents(expected) - cents(openingUnpaid), 0);
    return { unpaidAmount: outstanding / 100, futureUseAmount: futureUse / 100 };
}

function balanceQuery(category, year, schoolId = null, includeInactive = false) {
    const product = FINANCE_CATEGORIES[category];
    const invoiceSchoolJoin = 'JOIN students invoice_student ON invoice_student.id = invoice.student_id';
    const settingsJoins = product.studentSettings
        ? `LEFT JOIN ${product.studentSettings} student_setting
            ON student_setting.student_id = student.id AND student_setting.school_id = student.school_id
            AND student_setting.academic_year = ?
          LEFT JOIN ${product.classSettings} class_setting
            ON class_setting.class_name = student.class_name AND class_setting.school_id = student.school_id
            AND class_setting.academic_year = ?`
        : `LEFT JOIN LATERAL (
            SELECT setting.amount
            FROM ${product.classSettings} setting
            WHERE setting.class_name = student.class_name AND setting.school_id = student.school_id
                AND REPLACE(setting.academic_year, '/', '-') = REPLACE(?, '/', '-')
            ORDER BY (setting.academic_year = ?) DESC
            LIMIT 1
          ) class_setting ON TRUE`;
    const expected = product.studentSettings
        ? 'COALESCE(student_setting.amount, class_setting.amount, invoice_total.total, 0)'
        : 'COALESCE(class_setting.amount, invoice_total.total, 0)';
    const invoiceDateFilter = product.invoiceHasSchoolId === false
        ? 'invoice.due_date >= ?::date AND invoice.due_date < ?::date + INTERVAL \'1 day\''
        : 'invoice.school_id = invoice_student.school_id AND invoice.due_date >= ?::date AND invoice.due_date < ?::date + INTERVAL \'1 day\'';
    const sql = `
        SELECT student.id AS "studentId", student.school_id AS "schoolId",
            ${expected} AS expected, COALESCE(payment_total.total, 0) AS paid,
            COALESCE(carry.unpaid, 0) AS "openingUnpaid",
            COALESCE(carry.credit, 0) AS "openingCredit"
        FROM students student
        LEFT JOIN (
            SELECT invoice.student_id, SUM(invoice.amount) AS total
            FROM ${product.invoices} invoice
            ${invoiceSchoolJoin}
            WHERE ${invoiceDateFilter}
            GROUP BY invoice.student_id
        ) invoice_total ON invoice_total.student_id = student.id
        ${settingsJoins}
        LEFT JOIN (
            SELECT student_id, SUM(amount) AS total
            FROM ${product.payments}
            WHERE (?::INTEGER IS NULL OR school_id = ?) AND paid_at >= ?::date AND paid_at < ?::date + INTERVAL '1 day'
            GROUP BY student_id
        ) payment_total ON payment_total.student_id = student.id
        LEFT JOIN (
            SELECT student_id, SUM(unpaid_amount) AS unpaid, SUM(future_use_amount) AS credit
            FROM academic_year_finance_carryforwards
            WHERE (?::INTEGER IS NULL OR school_id = ?) AND target_year_id = ? AND category = ? AND status = 'active'
            GROUP BY student_id
        ) carry ON carry.student_id = student.id
        WHERE (?::INTEGER IS NULL OR student.school_id = ?)
            AND REPLACE(student.academic_year, '/', '-') = REPLACE(?, '/', '-')
            AND (?::BOOLEAN OR student.status = 'active')`;
    const values = [year.start_date, year.end_date];
    if (product.studentSettings) values.push(year.name, year.name);
    else values.push(year.name, year.name);
    values.push(schoolId, schoolId, year.start_date, year.end_date,
        schoolId, schoolId, year.id, category, schoolId, schoolId, year.name, includeInactive);
    return { sql, values };
}

async function rollForwardAcademicYearFinance(connection, { year, nextYearId, nextYearName, createdBy }) {
    const incomingByStudentCategory = new Map();
    const [incoming] = await connection.query(
        `SELECT student_id AS "studentId", category,
            SUM(unpaid_amount) AS unpaid, SUM(future_use_amount) AS credit
         FROM academic_year_finance_carryforwards
         WHERE target_year_id = ? AND status = 'active'
         GROUP BY student_id, category`,
        [year.id],
    );
    for (const row of incoming) {
        incomingByStudentCategory.set(`${row.studentId}:${row.category}`, {
            unpaid: Number(row.unpaid || 0),
            credit: Number(row.credit || 0),
        });
    }

    const outgoing = [];
    for (const category of Object.keys(FINANCE_CATEGORIES)) {
        const { sql, values } = balanceQuery(category, year, null, true);
        const [balances] = await connection.query(sql, values);
        for (const balance of balances) {
            const opening = incomingByStudentCategory.get(`${balance.studentId}:${category}`) || {};
            const amounts = calculateCarryForwardAmounts({
                expected: balance.expected,
                paid: balance.paid,
                openingUnpaid: opening.unpaid,
                openingCredit: opening.credit,
            });
            if (!amounts.unpaidAmount && !amounts.futureUseAmount) continue;
            if (!balance.schoolId) {
                throw new Error(`Cannot carry forward ${category} for student ${balance.studentId}: the student has no school assignment.`);
            }
            outgoing.push({
                schoolId: Number(balance.schoolId),
                studentId: Number(balance.studentId),
                category,
                ...amounts,
            });
        }
    }

    const outgoingByStudentCategory = new Map(outgoing.map((row) => [`${row.studentId}:${row.category}`, row]));
    for (const row of incoming) {
        const carried = outgoingByStudentCategory.get(`${row.studentId}:${row.category}`);
        await connection.query(
            `UPDATE academic_year_finance_carryforwards
             SET status = ?, updated_at = CURRENT_TIMESTAMP
             WHERE target_year_id = ? AND student_id = ? AND category = ? AND status = 'active'`,
            [carried ? 'rolled_forward' : 'settled', year.id, row.studentId, row.category],
        );
    }

    for (const record of outgoing) {
        await connection.query(
            `INSERT INTO academic_year_finance_carryforwards
                (school_id, student_id, category, source_year_id, source_year_name, target_year_id, target_year_name,
                 unpaid_amount, future_use_amount, status, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
             ON CONFLICT (school_id, student_id, category, source_year_id, target_year_id)
             DO UPDATE SET unpaid_amount = EXCLUDED.unpaid_amount,
                 future_use_amount = EXCLUDED.future_use_amount, status = 'active', updated_at = CURRENT_TIMESTAMP`,
            [record.schoolId, record.studentId, record.category, year.id, year.name, nextYearId, nextYearName,
            record.unpaidAmount, record.futureUseAmount, createdBy],
        );
    }

    return {
        entries: outgoing,
        unpaidTotal: outgoing.reduce((total, row) => total + row.unpaidAmount, 0),
        futureUseTotal: outgoing.reduce((total, row) => total + row.futureUseAmount, 0),
    };
}

module.exports = { FINANCE_CATEGORIES, calculateCarryForwardAmounts, balanceQuery, rollForwardAcademicYearFinance };
