const test = require('node:test');
const assert = require('node:assert/strict');
process.env.REPORT_VERIFY_BASE_URL = 'https://school.example';
const { buildReportHtml } = require('./academicReportJobs');

const baseReport = {
    terms: [
        { term: 'TERM_1', average: 82.4, rank: 1 },
        { term: 'TERM_2', average: 78, rank: 2 },
    ],
    annual: null,
    subjects: [
        {
            subjectId: 1,
            subject: 'Mathematics',
            term: 'TERM_1',
            coefficient: 2,
            CAT1: 80,
            CAT2: 90,
            EXAM: 85,
            average: 85,
        },
    ],
    classSummary: { classAverage: 71.2, classSize: 24 },
    resultAverage: 82.4,
    resultRank: 1,
    approvedByName: 'DOS Example',
    approvedAt: new Date('2025-04-30T00:00:00.000Z'),
};

const school = {
    schoolName: 'Green Valley High School',
    className: 'S3 Science',
    academicYear: '2024/2025',
    accentColor: '#0758ad',
    address: 'Kigali',
    phone: '+250 788 123 456',
    email: 'info@example.rw',
};

const student = { fullName: 'Student Example', admissionNumber: '2024/056' };

test('term PDF uses approved system results and weighted assessment marks', () => {
    const html = buildReportHtml({
        context: school,
        student,
        reportData: baseReport,
        term: 'TERM_1',
        verifyUrl: 'https://school.example/api/grading/verify/hash',
        qrDataUrl: 'data:image/png;base64,test',
    });

    assert.match(html, /Green Valley High School/);
    assert.match(html, /Green Valley High School · 2024\/2025/);
    assert.match(html, /Class average/);
    assert.match(html, /71\.20%/);
    assert.match(html, /Class rank/);
    assert.match(html, /DOS Example/);
    assert.match(html, /CAT 1/);
    assert.match(html, /80\.00%/);
    assert.match(html, /90\.00%/);
    assert.match(html, /85\.00%/);
    assert.match(html, /2024\/056/);
    assert.doesNotMatch(html, /Term 2|Term 3|Annual aggregate|Annual average|Performance by term/);
    assert.doesNotMatch(html, /Stringing for Excellence|P\.O\. Box 1234/);
});

test('annual PDF shows each approved term and promotion outcome', () => {
    const html = buildReportHtml({
        context: school,
        student,
        reportData: {
            ...baseReport,
            annual: {
                term1Average: 82.4,
                term2Average: 78,
                term3Average: 90,
                annualAverage: 83.47,
                annualRank: 1,
                outcome: 'PROMOTED',
            },
            subjects: [
                { subjectId: 1, subject: 'Mathematics', term: 'TERM_1', coefficient: 2, CAT1: 75, CAT2: 80, EXAM: 85, average: 80 },
                { subjectId: 1, subject: 'Mathematics', term: 'TERM_2', coefficient: 2, CAT1: 80, CAT2: 85, EXAM: 90, average: 85 },
                { subjectId: 1, subject: 'Mathematics', term: 'TERM_3', coefficient: 2, CAT1: 85, CAT2: 90, EXAM: 95, average: 90 },
            ],
            classSummary: { classAverage: 70, classSize: 24 },
        },
        student: { ...student, photoKey: 'https://school.example/uploads/student.jpg' },
        term: 'ANNUAL',
        verifyUrl: 'https://school.example/api/grading/verify/hash',
        qrDataUrl: 'data:image/png;base64,test',
    });

    assert.match(html, /ANNUAL REPORT CARD/);
    assert.match(html, /Term 1/);
    assert.match(html, /Term 2/);
    assert.match(html, /Term 3/);
    assert.match(html, /83\.47%/);
    assert.match(html, /PROMOTED/);
    assert.match(html, /85\.00%/);
    assert.match(html, /class="annual-terms"/);
    assert.match(html, /CAT1/);
    assert.match(html, /Annual subject summary/);
    assert.match(html, /Subject performance/);
    assert.match(html, /class="student-photo"/);
});

test('annual report omits remarks and named teachers when system has no saved values', () => {
    const html = buildReportHtml({
        context: school,
        student,
        reportData: {
            ...baseReport,
            annual: { annualAverage: 80, annualRank: 1, outcome: 'PROMOTED' },
            classSummary: { classAverage: 70, classSize: 24 },
        },
        term: 'ANNUAL',
        verifyUrl: 'https://school.example/api/grading/verify/hash',
        qrDataUrl: 'data:image/png;base64,test',
    });

    assert.doesNotMatch(html, /excellent performance|congratulations|Mukamana|Dr\. Uwimana/);
    assert.match(html, /Class teacher signature/);
    assert.match(html, /Head teacher signature/);
});

test('annual subject average stays pending until all three term results are available', () => {
    const html = buildReportHtml({
        context: school,
        student,
        reportData: {
            ...baseReport,
            annual: null,
            subjects: [
                { subjectId: 1, subject: 'Mathematics', term: 'TERM_1', coefficient: 2, CAT1: 80, CAT2: 90, EXAM: 85, average: 85 },
            ],
        },
        term: 'ANNUAL',
        verifyUrl: 'https://school.example/api/grading/verify/hash',
        qrDataUrl: 'data:image/png;base64,test',
    });

    assert.match(html, /<td>Mathematics<\/td>\s*<td>85\.00%<\/td>\s*<td>—<\/td>\s*<td>—<\/td>\s*<td><b>—<\/b>/);
});

test('report template does not fetch student or school images from untrusted origins', () => {
    const html = buildReportHtml({
        context: { ...school, logoUrl: 'https://untrusted.example/logo.png' },
        student: { ...student, photoKey: 'https://untrusted.example/student.png' },
        reportData: baseReport,
        term: 'TERM_1',
        verifyUrl: 'https://school.example/api/grading/verify/hash',
        qrDataUrl: 'data:image/png;base64,test',
    });

    assert.doesNotMatch(html, /untrusted\.example/);
    assert.doesNotMatch(html, /class="student-photo"/);
    assert.doesNotMatch(html, /alt="School logo"/);
});

test('report template escapes school and student-supplied text', () => {
    const html = buildReportHtml({
        context: { ...school, schoolName: '<img src=x onerror=alert(1)>' },
        student: { ...student, fullName: '<script>bad</script>' },
        reportData: baseReport,
        term: 'TERM_1',
        verifyUrl: 'https://school.example/verify',
        qrDataUrl: 'data:image/png;base64,test',
    });

    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.match(html, /&lt;script&gt;bad&lt;\/script&gt;/);
    assert.doesNotMatch(html, /<script>bad<\/script>/);
});
