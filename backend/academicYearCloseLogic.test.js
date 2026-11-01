const assert = require('node:assert/strict');
const test = require('node:test');
const {
    normalizeAcademicYearClosePayload,
    buildAcademicYearClosePreview,
    computeCloseSummary,
    resolveArchiveDatabaseName,
} = require('./academicYearCloseLogic');

test('academic year close preview returns retained summary before student overrides are applied', () => {
    const preview = buildAcademicYearClosePreview(
        { id: 8, name: '2025/2026' },
        { total: 2, ended: 2 },
        [
            { id: 1, name: 'Amina', reg_number: 'ST-01', class_name: 'Level 3', academic_year: '2025/2026' },
            { id: 2, name: 'Joseph', reg_number: 'ST-02', class_name: 'Level 3', academic_year: '2025/2026' },
        ],
    );

    assert.equal(preview.ready_to_close, true);
    assert.equal(preview.summary.retained, 2);
    assert.equal(preview.plan[0].action, 'retained');
    assert.equal(preview.cohort_breakdown.total, 2);
});

test('academic year close payload requires explicit super-admin confirmation and next-year dates', () => {
    assert.throws(() => normalizeAcademicYearClosePayload({}), /explicit confirmation/i);

    assert.throws(() => normalizeAcademicYearClosePayload({
        confirm: true,
        next_year: { name: '2026/2027', start_date: '2026-09-01' },
    }), /name and dates are required/i);
});

test('academic year close summary respects override actions', () => {
    const plan = [
        { student_id: 1, action: 'retained' },
        { student_id: 2, action: 'retained' },
        { student_id: 3, action: 'graduated' },
    ];

    const summary = computeCloseSummary(plan, [
        { student_id: 1, action: 'promoted', to_level: 'Level 4' },
        { student_id: 3, action: 'retained' },
    ]);

    assert.deepEqual(summary, { promoted: 1, graduated: 0, retained: 2 });
});

test('archive database defaults to the inoni database name', () => {
    const previous = process.env.ARCHIVE_DB_NAME;
    delete process.env.ARCHIVE_DB_NAME;
    try {
        assert.equal(resolveArchiveDatabaseName(), 'inoni');
    } finally {
        if (previous === undefined) delete process.env.ARCHIVE_DB_NAME;
        else process.env.ARCHIVE_DB_NAME = previous;
    }
});