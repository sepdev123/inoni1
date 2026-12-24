const assert = require('node:assert/strict');
const test = require('node:test');
const { processScheduledPayrolls } = require('./payrollScheduler');

test('scheduled payroll creates a draft for staff on the configured pay date', async () => {
    const inserts = [];
    const queries = [];
    const connection = {
        async beginTransaction() { }, async commit() { }, async rollback() { }, release() { },
        async query(sql, params = []) {
            queries.push(sql);
            if (sql.includes('SELECT id FROM payroll_runs')) return [[], {}];
            if (sql.includes('FROM payroll_salary_settings setting')) return [[{
                userId: 7, role: 'teacher', salary: '50000.00', allowances: '1000.00',
                savingsEnabled: true, savings: '5000.00', deduction: '1000.00',
                payoutRail: 'airtel',
            }], {}];
            if (sql.includes('INSERT INTO payroll_runs')) return [{ insertId: 22 }, []];
            if (sql.includes('INSERT INTO payroll_run_items')) { inserts.push(params); return [{ insertId: 31 }, []]; }
            return [{ insertId: 32 }, []];
        },
    };
    const pool = {
        async query(sql) {
            queries.push(sql);
            if (sql.includes('SELECT DISTINCT setting.school_id')) return [[{
                schoolId: 4, paymentDay: 30, payDate: '2026-10-30', periodMonth: '2026-10-01',
            }], {}];
            if (sql.includes('SELECT commission_per_employee')) return [[{ amount: '500.00' }], {}];
            return [[], {}];
        },
        async getConnection() { return connection; },
    };

    assert.equal(await processScheduledPayrolls(pool), 1);
    assert.equal(inserts.length, 1);
    assert.equal(inserts[0][9], '41500.00');
    assert.equal(inserts[0][10], '500.00');
    assert.equal(inserts[0][15], '3000.00');
    assert.equal(inserts[0][16], '3000.00');
    assert.equal(inserts[0].length, 35);
    assert.equal(inserts[0][34], 'airtel');
    const salarySettingQueries = queries.filter((sql) => sql.includes('FROM payroll_salary_settings setting'));
    assert.equal(salarySettingQueries.length, 2);
    for (const sql of salarySettingQueries) {
        assert.match(sql, /JOIN users AS staff_user/);
        assert.doesNotMatch(sql, /\buser\./);
    }
});

test('scheduled payroll does not duplicate an existing school and payment date run', async () => {
    let connectionRequested = false;
    const pool = {
        async query(sql) {
            if (sql.includes('SELECT DISTINCT setting.school_id')) return [[{
                schoolId: 4, paymentDay: 30, payDate: '2026-10-30', periodMonth: '2026-10-01',
            }], {}];
            if (sql.includes('SELECT commission_per_employee')) return [[{ amount: '500.00' }], {}];
            return [[], {}];
        },
        async getConnection() {
            connectionRequested = true;
            return {
                async beginTransaction() { }, async commit() { }, async rollback() { }, release() { },
                async query() { return [[{ id: 22 }], {}]; },
            };
        },
    };

    assert.equal(await processScheduledPayrolls(pool), 0);
    assert.equal(connectionRequested, true);
});
