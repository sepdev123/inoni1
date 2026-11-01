const assert = require('node:assert/strict');
const test = require('node:test');
const { archiveAcademicYearSnapshot } = require('./academicYearArchive');

test('closed-year snapshot copies year, cohort, and year-linked records to archive storage', async () => {
    const sourceQueries = [];
    const archiveQueries = [];
    const tableColumns = [
        ['academic_years', 'id'],
        ['academic_years', 'name'],
        ['academic_years', 'status'],
        ['academic_years', 'is_current'],
        ['students', 'id'],
        ['students', 'academic_year'],
        ['students', 'school_id'],
        ['grades', 'id'],
        ['grades', 'student_id'],
        ['grades', 'academic_year'],
        ['attendance', 'id'],
        ['attendance', 'student_id'],
        ['attendance', 'attendance_date'],
        ['system_settings', 'id'],
        ['system_settings', 'setting_key'],
        ['student_profiles', 'id'],
        ['student_profiles', 'student_id'],
        ['classes', 'id'],
        ['classes', 'academic_year'],
        ['school_budgets', 'id'],
        ['school_budgets', 'school_id'],
        ['school_budgets', 'academic_year'],
        ['users', 'id'],
    ].map(([table_name, column_name]) => ({ table_name, column_name }));
    const sourceRows = {
        '"academic_years"': [{ id: 8, name: '2025/2026', status: 'active', is_current: true }],
        '"grades"': [{ id: 21, student_id: 1, academic_year: '2025/2026', score: 88 }],
        '"attendance"': [{ id: 31, student_id: 1, attendance_date: '2025-11-02', status: 'present' }],
        '"student_profiles"': [{ id: 51, student_id: 1, health_note: 'allergy information' }],
        '"classes"': [{ id: 4, academic_year: '2025/2026', name: 'Level 3' }],
        '"school_budgets"': [{ id: 42, school_id: 3, academic_year: '2025/2026', status: 'active', planned_amount: '500000' }],
    };
    const sourceConnection = {
        async query(sql, values = []) {
            sourceQueries.push({ sql, values });
            if (sql.includes('information_schema.columns')) return [tableColumns, {}];
            for (const [table, rows] of Object.entries(sourceRows)) {
                if (sql.includes(`FROM ${table}`)) return [rows, {}];
            }
            return [[], {}];
        },
    };
    const archiveConnection = {
        async query(sql, values = []) {
            archiveQueries.push({ sql, values });
            return [[], {}];
        },
    };

    const result = await archiveAcademicYearSnapshot({
        sourceConnection,
        archiveConnection,
        year: { id: 8, name: '2025/2026', start_date: '2025-09-01', end_date: '2026-07-15' },
        studentIds: [1, 2],
        studentsSnapshot: [
            { id: 1, academic_year: '2025/2026', school_id: 3 },
            { id: 2, academic_year: '2025/2026', school_id: 3 },
        ],
    });

    assert.deepEqual(result, { tableCount: 7, recordCount: 8 });
    const insert = archiveQueries.find(({ sql }) => sql.includes('INSERT INTO "inoni"."academic_year_archive_records"'));
    assert.ok(insert);
    assert.equal(insert.values.length, 40);
    assert.equal(insert.values[0], 8);
    assert.equal(insert.values[1], '2025/2026');
    assert.equal(insert.values[3], 'academic_years');
    assert.equal(JSON.parse(insert.values[4]).status, 'closed');
    const archivedStudent = Array.from({ length: insert.values.length / 5 }, (_, index) => insert.values.slice(index * 5, index * 5 + 5))
        .find((record) => record[3] === 'students');
    assert.equal(archivedStudent[2], 3);
    assert.ok(Array.from({ length: insert.values.length / 5 }, (_, index) => insert.values.slice(index * 5, index * 5 + 5))
        .some((record) => record[3] === 'school_budgets' && JSON.parse(record[4]).academic_year === '2025/2026'));
    const relationalBudgetInsert = archiveQueries.find(({ sql }) => sql.includes('INSERT INTO "inoni"."school_budgets"'));
    assert.ok(relationalBudgetInsert);
    assert.ok(relationalBudgetInsert.sql.includes('academic_year'));
    assert.ok(relationalBudgetInsert.values.includes('2025/2026'));
    const relationalYearInsert = archiveQueries.find(({ sql }) => sql.includes('INSERT INTO "inoni"."academic_years"'));
    assert.ok(relationalYearInsert);
    assert.ok(relationalYearInsert.values.includes('closed'));
    const relationalStudentInsert = archiveQueries.find(({ sql }) => sql.includes('INSERT INTO "inoni"."students"'));
    assert.ok(relationalStudentInsert);
    assert.ok(relationalStudentInsert.values.includes(1) || relationalStudentInsert.values.includes(2));
    assert.ok(sourceQueries.some(({ sql }) => sql.includes('FROM "grades"')));
    const attendanceQuery = sourceQueries.find(({ sql }) => sql.includes('FROM "attendance"'));
    assert.match(attendanceQuery.sql, /attendance_date.*>= \?::date.*< \?::date/);
    assert.deepEqual(attendanceQuery.values, [[1, 2], '2025-09-01', '2026-07-15']);
    assert.ok(!sourceQueries.some(({ sql }) => sql.includes('FROM "system_settings"')));
    const studentProfileQuery = sourceQueries.find(({ sql }) => sql.includes('FROM "student_profiles"'));
    assert.ok(studentProfileQuery);
    assert.deepEqual(studentProfileQuery.values, [[1, 2]]);
    assert.ok(!sourceQueries.some(({ sql }) => sql.includes('FROM "users"')));
});
