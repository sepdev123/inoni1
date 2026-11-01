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

    const overrides = Array.isArray(payload.overrides) ? payload.overrides : [];
    const normalizedOverrides = overrides.map((override) => {
        if (!override || typeof override !== 'object') {
            throw new Error('Each override entry must be an object.');
        }

        const studentId = Number(override.student_id ?? override.studentId ?? 0);
        if (!Number.isInteger(studentId) || studentId <= 0) {
            throw new Error('Each override must include a valid student id.');
        }

        const action = String(override.action || '').trim();
        if (!['promoted', 'retained', 'graduated'].includes(action)) {
            throw new Error('Each promotion action must be promoted, retained, or graduated.');
        }

        const toLevel = action === 'promoted'
            ? String(override.to_level ?? override.toLevel ?? '').trim()
            : null;
        if (action === 'promoted' && !toLevel) {
            throw new Error(`A destination level is required for promoted student ${studentId}.`);
        }

        return {
            student_id: studentId,
            action,
            to_level: toLevel,
        };
    });

    return {
        confirm: true,
        next_year: {
            name: nextYearName,
            start_date: startDate,
            end_date: endDate,
            set_current: Boolean(nextYear?.set_current ?? nextYear?.setCurrent ?? true),
            terms: Array.isArray(nextYear?.terms) ? nextYear.terms : [],
        },
        overrides: normalizedOverrides,
    };
}

function buildAcademicYearClosePreview(year, terms = {}, students = []) {
    const total = Array.isArray(students) ? students.length : 0;
    const plan = (Array.isArray(students) ? students : []).map((student) => ({
        student_id: Number(student.id),
        name: student.name || student.full_name || 'Unknown student',
        reg_number: student.reg_number || student.admission_number || null,
        trade: student.trade || student.class_name || student.from_level || null,
        from_level: student.from_level || student.class_name || student.academic_year || null,
        action: 'retained',
        to_level: student.from_level || student.class_name || student.academic_year || null,
    }));

    const readyToClose = Number(terms.total || 0) > 0 && Number(terms.total || 0) === Number(terms.ended || 0);
    const summary = {
        promoted: 0,
        graduated: 0,
        retained: plan.length,
    };

    return {
        year,
        ready_to_close: readyToClose,
        pending_intake: 0,
        cohort_breakdown: {
            total,
            promoted: 0,
            graduated: 0,
            retained: plan.length,
        },
        summary,
        plan,
    };
}

function computeCloseSummary(plan = [], overrides = []) {
    const overrideMap = {};
    for (const override of Array.isArray(overrides) ? overrides : []) {
        if (!override || !override.student_id) continue;
        overrideMap[Number(override.student_id)] = override;
    }

    const summary = { promoted: 0, graduated: 0, retained: 0 };
    for (const row of Array.isArray(plan) ? plan : []) {
        const override = overrideMap[Number(row.student_id)];
        const action = override?.action || row.action || 'retained';
        if (action === 'promoted' || action === 'graduated' || action === 'retained') {
            summary[action] += 1;
        }
    }

    return summary;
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
    buildAcademicYearClosePreview,
    computeCloseSummary,
    buildCarryForwardSummary,
    buildArchivedYearSnapshot,
    resolveArchiveDatabaseName,
};
