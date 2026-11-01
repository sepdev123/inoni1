const assert = require('node:assert/strict');
const test = require('node:test');
const { amountCents, money, periodDate, scheduledPaymentDate, createPayrollRouter } = require('./payrollRoutes');
const { calculatePayeCents, calculatePayrollStatutory, rateBasisPoints } = require('./payrollTax');

function response() {
    return {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
    };
}

function handler(pool, path, method = 'post') {
    const router = createPayrollRouter({
        pool,
        requireAuth: (_req, _res, next) => next(),
        authorize: () => (_req, _res, next) => next(),
        getEffectiveSchoolId: (user) => user.schoolId,
    });
    const route = router.stack.find((layer) => layer.route?.path === path && layer.route.methods[method])?.route;
    assert.ok(route, `Missing ${method.toUpperCase()} ${path}`);
    return route.stack.at(-1).handle;
}

test('payroll amounts use exact cents and month periods are normalized', () => {
    assert.equal(amountCents('1024.5'), 102450);
    assert.equal(amountCents('12.345'), null);
    assert.equal(money(102450), '1024.50');
    assert.equal(periodDate('2026-04'), '2026-04-01');
    assert.equal(periodDate('2026-13'), null);
    assert.equal(scheduledPaymentDate('2026-10-30', '2026-10-01'), '2026-10-30');
    assert.equal(scheduledPaymentDate('2026-02-30', '2026-02-01'), null);
    assert.equal(scheduledPaymentDate('2026-11-01', '2026-10-01'), null);
});

test('PAYE uses progressive monthly brackets and rounds the total to cents', () => {
    assert.equal(calculatePayeCents(6000000), 0);
    assert.equal(calculatePayeCents(10000000), 400000);
    assert.equal(calculatePayeCents(20000000), 2400000);
    assert.equal(calculatePayeCents(26000000), 4200000);
    assert.equal(rateBasisPoints('7.5'), 750);
    assert.equal(rateBasisPoints('100.01'), null);
});

test('statutory contributions separate employee deductions from employer costs and only apply enabled coverage', () => {
    const statutory = calculatePayrollStatutory({
        salary: '250000.00',
        allowances: '10000.00',
        taxableAllowances: '10000.00',
        pensionableAllowances: '5000.00',
        hazardAllowances: '2000.00',
        maternityEnabled: true,
        maternityAllowances: '1000.00',
        medicalEnabled: true,
        medicalEmployeeRate: '7.5',
        medicalEmployerRate: '7.5',
        cbhiEnabled: false,
        cbhiEmployeeRate: '10',
        cbhiEmployerRate: '10',
    });

    assert.equal(statutory.paye, 4200000);
    assert.equal(statutory.employeePension, 1530000);
    assert.equal(statutory.employerPension, 1530000);
    assert.equal(statutory.employerOccupationalHazards, 504000);
    assert.equal(statutory.employeeMaternity, 75300);
    assert.equal(statutory.employerMaternity, 75300);
    assert.equal(statutory.employeeMedical, 1875000);
    assert.equal(statutory.employerMedical, 1875000);
    assert.equal(statutory.employeeCbhi, 0);
    assert.equal(statutory.employerCbhi, 0);
    assert.equal(calculatePayrollStatutory({ salary: '1000', allowances: '100', taxableAllowances: '101' }), null);
    assert.equal(calculatePayrollStatutory({ salary: '1000', allowances: '100', taxRelief: '1001' }), null);
});

test('salary settings persist taxable bases and optional coverage rates', async () => {
    let insert = null;
    const connection = {
        async beginTransaction() { }, async commit() { }, async rollback() { }, release() { },
        async query(sql, params = []) {
            if (sql.includes('SELECT id, role FROM users')) return [[{ id: 7, role: 'teacher' }], {}];
            if (sql.includes('INSERT INTO payroll_salary_settings')) insert = { sql, params };
            return [{ insertId: 1 }, []];
        },
    };
    const pool = { async getConnection() { return connection; } };
    const responseObject = response();
    await handler(pool, '/staff/:userId', 'put')({
        user: { role: 'school_admin', sub: 9, schoolId: 4 },
        params: { userId: '7' },
        body: {
            baseSalary: '250000', allowances: '10000', taxableAllowances: '8000', taxRelief: '1000',
            pensionableAllowances: '5000', hazardAllowances: '2000', maternityEnabled: true,
            maternityAllowances: '500', medicalEnabled: true, medicalAllowances: '1000',
            medicalEmployeeRate: '7.5', medicalEmployerRate: '7.5',
            cbhiEnabled: false, cbhiAllowances: '0', cbhiEmployeeRate: '0', cbhiEmployerRate: '0',
            paymentDay: 1, paymentFrequency: 'monthly',
        },
    }, responseObject);

    assert.equal(responseObject.statusCode, 200);
    assert.equal(insert.params.length, 31);
    assert.equal((insert.sql.match(/\?/g) || []).length, insert.params.length);
    assert.equal(insert.params[16], '8000.00');
    assert.equal(insert.params[17], '1000.00');
    assert.equal(insert.params[20], true);
    assert.equal(insert.params[22], true);
    assert.equal(insert.params[24], '7.5');
});

test('payroll generation subtracts savings, manual deductions and platform commission from net pay', async () => {
    const itemInsert = { params: null };
    const ledgerInserts = [];
    const connection = {
        async beginTransaction() { }, async commit() { }, async rollback() { }, release() { },
        async query(sql, params = []) {
            if (sql.includes('SELECT id FROM payroll_runs')) return [[], {}];
            if (sql.includes('INSERT INTO payroll_runs')) return [{ insertId: 41 }, []];
            if (sql.includes('INSERT INTO payroll_run_items')) { itemInsert.params = params; return [{ insertId: 72 }, []]; }
            if (sql.includes('INSERT INTO payroll_contribution_ledger')) ledgerInserts.push(params);
            return [{ insertId: 73 }, []];
        },
    };
    const pool = {
        async query(sql) {
            if (sql.includes('FROM payroll_salary_settings')) return [[{
                userId: 7, role: 'teacher', salary: '50000.00', allowances: '1000.00', savingsEnabled: true,
                savings: '5000.00', deduction: '1000.00',
            }], {}];
            if (sql.includes('SELECT commission_per_employee')) return [[{ amount: '500.00' }], {}];
            return [[], {}];
        },
        async getConnection() { return connection; },
    };
    const responseObject = response();
    await handler(pool, '/runs')({
        user: { role: 'accountant', sub: 9, schoolId: 4 },
        body: { periodMonth: '2026-10' },
    }, responseObject);

    assert.equal(responseObject.statusCode, 201);
    assert.equal(itemInsert.params[9], '41500.00');
    assert.equal(itemInsert.params[10], '500.00');
    assert.equal(itemInsert.params[13], '0.00');
    assert.equal(itemInsert.params[15], '3000.00');
    assert.equal(itemInsert.params[16], '3000.00');
    assert.equal(itemInsert.params.length, 34);
    assert.deepEqual(ledgerInserts.map((entry) => [entry[3], entry[4]]), [
        ['pension', 'employee'], ['pension', 'employer'], ['occupational_hazards', 'employer'],
    ]);
});

test('accountant cannot record a payroll payment while any bank account is missing', async () => {
    let paymentUpdated = false;
    const connection = {
        async beginTransaction() { }, async commit() { }, async rollback() { }, release() { },
        async query(sql) {
            if (sql.includes('FROM payroll_runs WHERE id = ? AND school_id = ? FOR UPDATE')) return [[{ id: 8, status: 'approved', paymentDateNotReached: false }], {}];
            if (sql.includes('SELECT COUNT(*) AS count FROM payroll_run_items')) return [[{ count: '1' }], {}];
            if (sql.includes("UPDATE payroll_runs SET status = 'paid'")) paymentUpdated = true;
            return [{ affectedRows: 1 }, []];
        },
    };
    const responseObject = response();
    await handler({ async getConnection() { return connection; } }, '/runs/:id/pay')({
        user: { role: 'accountant', sub: 9, schoolId: 4 }, params: { id: '8' }, body: { paymentReference: 'BANK-REF-8' },
    }, responseObject);

    assert.equal(responseObject.statusCode, 409);
    assert.match(responseObject.body.error, /bank account/);
    assert.equal(paymentUpdated, false);
});

test('accountant cannot record payment before the scheduled pay date', async () => {
    let bankAccountsChecked = false;
    const connection = {
        async beginTransaction() { }, async commit() { }, async rollback() { }, release() { },
        async query(sql) {
            if (sql.includes('FROM payroll_runs WHERE id = ? AND school_id = ? FOR UPDATE')) {
                return [[{ id: 8, status: 'approved', paymentDateNotReached: true }], {}];
            }
            if (sql.includes('SELECT COUNT(*) AS count FROM payroll_run_items')) bankAccountsChecked = true;
            return [{ affectedRows: 1 }, []];
        },
    };
    const responseObject = response();
    await handler({ async getConnection() { return connection; } }, '/runs/:id/pay')({
        user: { role: 'accountant', sub: 9, schoolId: 4 }, params: { id: '8' }, body: { paymentReference: 'BANK-REF-8' },
    }, responseObject);

    assert.equal(responseObject.statusCode, 409);
    assert.match(responseObject.body.error, /date has not arrived/);
    assert.equal(bankAccountsChecked, false);
});