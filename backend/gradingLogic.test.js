const test = require('node:test');
const assert = require('node:assert/strict');
const {
    buildSubjectReportRows,
    calculateAnnualAverage,
    calculateWeightedSubjectAverage,
    normalizeTerm,
} = require('./gradingLogic');

test('normalizes supported terms and rejects unsupported terms', () => {
    assert.equal(normalizeTerm('Term 1'), 'TERM_1');
    assert.equal(normalizeTerm('term-3'), 'TERM_3');
    assert.equal(normalizeTerm('Term 4'), null);
});

test('calculates weighted assessment averages independent of raw mark scales', () => {
    assert.equal(calculateWeightedSubjectAverage([
        { marksObtained: 8, maxMarks: 10, weightPercentage: 30 },
        { marksObtained: 60, maxMarks: 100, weightPercentage: 70 },
    ]), 66);
});

test('calculates annual average equally across the three terms', () => {
    assert.equal(calculateAnnualAverage([60, 75, 90]), 75);
});

test('builds report rows from configured assessment weights and scales', () => {
    const [subject] = buildSubjectReportRows([
        { subjectId: 1, subject: 'Mathematics', coefficient: '2', term: 'TERM_1', assessmentType: 'CAT1', marksObtained: '8', maxMarks: '10', weightPercentage: '20' },
        { subjectId: 1, subject: 'Mathematics', coefficient: '2', term: 'TERM_1', assessmentType: 'CAT1', marksObtained: '15', maxMarks: '20', weightPercentage: '20' },
        { subjectId: 1, subject: 'Mathematics', coefficient: '2', term: 'TERM_1', assessmentType: 'CAT2', marksObtained: '18', maxMarks: '20', weightPercentage: '30' },
        { subjectId: 1, subject: 'Mathematics', coefficient: '2', term: 'TERM_1', assessmentType: 'EXAM', marksObtained: '60', maxMarks: '100', weightPercentage: '30' },
    ]);
    assert.equal(subject.CAT1, 77.5);
    assert.equal(subject.CAT2, 90);
    assert.equal(subject.EXAM, 60);
    assert.equal(subject.average, 76);
    assert.equal(subject.coefficient, 2);
});

test('rejects invalid marks and incomplete annual results', () => {
    assert.throws(() => calculateWeightedSubjectAverage([
        { marksObtained: 12, maxMarks: 10, weightPercentage: 100 },
    ]), RangeError);
    assert.throws(() => calculateAnnualAverage([75, 90]), RangeError);
});
