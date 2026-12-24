function normalizeAcademicYearClosePayload(payload = {}) {
    const confirm = payload.confirm === true || payload.confirm === 'true';
    if (!confirm) {
        throw new Error('Closing a year requires explicit confirmation from the super admin.');
    }

    const nextYear = payload.next_year || payload.nextYear || null;
    const nextYearName = String(nextYear?.name || '').trim();
    const startDate = nextYear?.start_date || nextYear?.startDate || null;
    const endDate = nextYear?.end_date || nextYear?.endDate || null;
    if (!nextYearName || !startDate || !endDate) {
        throw new Error('Next academic year name and dates are required.');
    }

    if (payload.overrides !== undefined
        && (!Array.isArray(payload.overrides) || payload.overrides.length > 0)) {
        throw new Error('Student promotion is managed by each school, not by the system-wide year rollover.');
    }

    const terms = Array.isArray(nextYear.terms) ? nextYear.terms : [];
    if (terms.length !== 3) {
        throw new Error('The next academic year must include exactly three terms.');
    }
    const normalizedTerms = terms.map((term, index) => {
        const name = String(term?.name || '').trim();
        const termStart = term?.start_date || term?.startDate || null;
        const termEnd = term?.end_date || term?.endDate || null;
        if (!name || !termStart || !termEnd) {
            throw new Error(`Name, start date, and end date are required for term ${index + 1}.`);
        }
        return { name, start_date: termStart, end_date: termEnd };
    });

    return {
        confirm: true,
        next_year: {
            name: nextYearName,
            start_date: startDate,
            end_date: endDate,
            set_current: Boolean(nextYear?.set_current ?? nextYear?.setCurrent ?? true),
            terms: normalizedTerms,
        },
    };
}

function buildCarryForwardSummary({ unpaid = 0, futureUse = 0, students = 0 } = {}) {
    const unpaidValue = Number(unpaid || 0);
    const futureUseValue = Number(futureUse || 0);
    return {
        totalStudents: Number(students || 0),
        unpaid: unpaidValue,
        futureUse: futureUseValue,
        carryForward: unpaidValue + futureUseValue,
        pendingMessage: 'Previous-year balances remain visible and must be carried forward before the next cycle is finalized.',
    };
}

function buildArchivedYearSnapshot({ year, students = [], archive = null, finance = {} } = {}) {
    const summary = buildCarryForwardSummary({
        unpaid: Number(finance.unpaid || 0),
        futureUse: Number(finance.futureUse || 0),
        students: students.length,
    });

    return {
        year,
        archive,
        summary,
        students: Array.isArray(students) ? students.map((student) => ({
            id: Number(student.id),
            fullName: student.full_name || student.name || 'Unknown student',
            className: student.class_name || student.trade || student.from_level || null,
            academicYear: student.academic_year || year?.name || null,
            status: student.status || 'active',
        })) : [],
        ready_for_review: Boolean(year && year.status === 'closed'),
    };
}

function resolveArchiveDatabaseName() {
    return String(process.env.ARCHIVE_DB_NAME || 'inoni').trim() || 'inoni';
}

module.exports = {
    normalizeAcademicYearClosePayload,
    buildCarryForwardSummary,
    buildArchivedYearSnapshot,
    resolveArchiveDatabaseName,
};
