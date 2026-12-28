const assert = require('node:assert/strict');
const test = require('node:test');
const { balanceQuery, calculateCarryForwardAmounts, rollForwardAcademicYearFinance } = require('./academicYearFinance');

test('finance carry-forward nets prior unpaid and future-use amounts without double counting', () => {
    assert.deepEqual(calculateCarryForwardAmounts({ expected: 1000, paid: 300 }), {
        unpaidAmount: 700,
        futureUseAmount: 0,
    });
    assert.deepEqual(calculateCarryForwardAmounts({ expected: 1000, paid: 1300 }), {
        unpaidAmount: 0,
        futureUseAmount: 300,
    });
    assert.deepEqual(calculateCarryForwardAmounts({ expected: 1000, paid: 250, openingUnpaid: 200 }), {
        unpaidAmount: 950,
        futureUseAmount: 0,
    });
    assert.deepEqual(calculateCarryForwardAmounts({ expected: 1000, paid: 1100, openingCredit: 200 }), {
        unpaidAmount: 0,
        futureUseAmount: 300,
    });
});

test('academic year finance balance query is bounded by the selected year and its carry-forward ledger', () => {
    const { sql, values } = balanceQuery('school-fees', {
        id: 8,
        name: '2025-2026',
        start_date: '2025-09-01',
        end_date: '2026-07-15',
    }, 4);

    assert.match(sql, /invoice\.due_date >= \?::date/);
    assert.match(sql, /payment_total[\s\S]*paid_at >= \?::date/);
    assert.match(sql, /target_year_id = \? AND category = \?/);
    assert.match(sql, /REPLACE\(setting\.academic_year, '\/', '-'\) = REPLACE\(\?, '\/', '-'\)/);
    assert.match(sql, /ORDER BY \(setting\.academic_year = \?\) DESC/);
    assert.match(sql, /REPLACE\(student\.academic_year, '\/', '-'\) = REPLACE\(\?, '\/', '-'\)/);
    assert.deepEqual(values, ['2025-09-01', '2026-07-15', '2025-2026', '2025-2026', 4, 4, '2025-09-01', '2026-07-15', 4, 4, 8, 'school-fees', 4, 4, '2025-2026', false]);
});

test('year close carries unpaid balances into the next academic year without changing payment records', async () => {
    const queries = [];
    const connection = {
        async query(sql, values = []) {
            queries.push({ sql, values });
            if (sql.includes('SELECT student_id AS "studentId", category')) {
                return [[{ studentId: 17, category: 'school-fees', unpaid: 200, credit: 0 }], {}];
            }
            if (sql.includes('SELECT student.id AS "studentId"')) {
                if (sql.includes('FROM invoices invoice')) {
                    return [[{ studentId: 17, schoolId: 4, expected: 1000, paid: 900, openingUnpaid: 200, openingCredit: 0 }], {}];
                }
                return [[], {}];
            }
            return [{ affectedRows: 1 }, []];
        },
    };

    const result = await rollForwardAcademicYearFinance(connection, {
        year: { id: 8, name: '2025/2026', start_date: '2025-09-01', end_date: '2026-07-15' },
        nextYearId: 9,
        nextYearName: '2026/2027',
        createdBy: 2,
    });

    assert.deepEqual(result, {
        entries: [{ schoolId: 4, studentId: 17, category: 'school-fees', unpaidAmount: 300, futureUseAmount: 0 }],
        unpaidTotal: 300,
        futureUseTotal: 0,
    });
    const carryInsert = queries.find(({ sql }) => sql.includes('INSERT INTO academic_year_finance_carryforwards'));
    assert.ok(carryInsert);
    assert.deepEqual(carryInsert.values, [4, 17, 'school-fees', 8, '2025/2026', 9, '2026/2027', 300, 0, 2]);
    assert.ok(!queries.some(({ sql }) => /^\s*(UPDATE|DELETE)\s+(fees|invoices)\b/i.test(sql)));
});
