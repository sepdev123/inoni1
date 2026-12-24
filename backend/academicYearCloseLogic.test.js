const assert = require('node:assert/strict');
const test = require('node:test');
const {
    normalizeAcademicYearClosePayload,
    resolveArchiveDatabaseName,
} = require('./academicYearCloseLogic');

test('academic year close payload requires explicit super-admin confirmation and next-year dates', () => {
    assert.throws(() => normalizeAcademicYearClosePayload({}), /explicit confirmation/i);

    assert.throws(() => normalizeAcademicYearClosePayload({
        confirm: true,
        next_year: { name: '2026/2027', start_date: '2026-09-01' },
    }), /name and dates are required/i);
});

test('system-wide rollover accepts term dates but rejects student promotion overrides', () => {
    const payload = {
        confirm: true,
        next_year: {
            name: '2026/2027',
            start_date: '2026-09-01',
            end_date: '2027-07-31',
            terms: [
                { name: 'Term 1', start_date: '2026-09-01', end_date: '2026-12-15' },
                { name: 'Term 2', start_date: '2027-01-10', end_date: '2027-03-30' },
                { name: 'Term 3', start_date: '2027-04-15', end_date: '2027-07-31' },
            ],
        },
    };

    const normalized = normalizeAcademicYearClosePayload(payload);
    assert.equal(normalized.next_year.terms.length, 3);
    assert.equal(normalized.overrides, undefined);
    assert.throws(() => normalizeAcademicYearClosePayload({
        ...payload,
        overrides: [{ student_id: 1, action: 'promoted', to_level: 'Level 4' }],
    }), /managed by each school/i);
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