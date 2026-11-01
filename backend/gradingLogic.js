const TERMS = ['TERM_1', 'TERM_2', 'TERM_3'];

function calculateWeightedSubjectAverage(marks) {
    const weightedMarks = marks.reduce((total, mark) => {
        const score = Number(mark.marksObtained);
        const maximum = Number(mark.maxMarks);
        const weight = Number(mark.weightPercentage);
        if (![score, maximum, weight].every(Number.isFinite) || maximum <= 0 || weight <= 0 || score < 0 || score > maximum) {
            throw new RangeError('Assessment marks, maximum marks, or weight are invalid.');
        }
        return total + (score / maximum) * weight;
    }, 0);
    const totalWeight = marks.reduce((total, mark) => total + Number(mark.weightPercentage), 0);
    return totalWeight ? weightedMarks / totalWeight * 100 : null;
}

function calculateAnnualAverage(termAverages) {
    if (!Array.isArray(termAverages) || termAverages.length !== 3
        || termAverages.some((average) => !Number.isFinite(Number(average)) || Number(average) < 0 || Number(average) > 100)) {
        throw new RangeError('Three valid term averages are required to calculate an annual average.');
    }
    return Math.round((termAverages.reduce((total, average) => total + Number(average), 0) / 3) * 100) / 100;
}

function buildSubjectReportRows(assessmentRows) {
    const subjects = new Map();
    for (const row of assessmentRows) {
        const key = `${row.subjectId}:${row.term}`;
        let subject = subjects.get(key);
        if (!subject) {
            subject = {
                subjectId: row.subjectId,
                subject: row.subject,
                coefficient: Number(row.coefficient),
                term: row.term,
                assessmentMarks: { ALL: [], CAT1: [], CAT2: [], EXAM: [] },
            };
            subjects.set(key, subject);
        }
        const assessment = {
            marksObtained: Number(row.marksObtained),
            maxMarks: Number(row.maxMarks),
            weightPercentage: Number(row.weightPercentage),
        };
        subject.assessmentMarks.ALL.push(assessment);
        subject.assessmentMarks[row.assessmentType].push(assessment);
    }

    return [...subjects.values()].map(({ assessmentMarks, ...subject }) => ({
        ...subject,
        average: calculateWeightedSubjectAverage(assessmentMarks.ALL),
        CAT1: assessmentMarks.CAT1.length ? calculateWeightedSubjectAverage(assessmentMarks.CAT1) : null,
        CAT2: assessmentMarks.CAT2.length ? calculateWeightedSubjectAverage(assessmentMarks.CAT2) : null,
        EXAM: assessmentMarks.EXAM.length ? calculateWeightedSubjectAverage(assessmentMarks.EXAM) : null,
    }));
}

function normalizeTerm(value) {
    const term = String(value || '').toUpperCase().replace(/[\s-]+/g, '_');
    return TERMS.includes(term) ? term : null;
}

module.exports = {
    TERMS,
    calculateWeightedSubjectAverage,
    calculateAnnualAverage,
    buildSubjectReportRows,
    normalizeTerm,
};
