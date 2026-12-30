const test = require('node:test');
const assert = require('node:assert/strict');
const { createGradingRouter, saveMark } = require('./gradingRoutes');

function createPool(results) {
    const calls = [];
    return {
        calls,
        async query(sql, values) {
            calls.push({ sql, values });
            const result = results.shift();
            if (result instanceof Error) throw result;
            return result;
        },
    };
}

test('rejects marks for an assessment outside the selected school', async () => {
    const pool = createPool([[[]]]);
    const result = await saveMark(pool, { sub: 8, role: 'teacher' }, 4, {
        studentId: 12, assessmentId: 90, marksObtained: 50,
    });
    assert.equal(result.status, 404);
    assert.match(result.error, /not found in this school/i);
    assert.equal(pool.calls.length, 1);
});

test('rejects marks above the assessment maximum before enrollment lookup', async () => {
    const pool = createPool([[[{
        id: 90, maxMarks: '40', classId: 6, subjectId: 3, academicYearId: 2, term: 'TERM_1', locked: false,
    }]]]);
    const result = await saveMark(pool, { sub: 8, role: 'teacher' }, 4, {
        studentId: 12, assessmentId: 90, marksObtained: 41,
    });
    assert.equal(result.status, 400);
    assert.match(result.error, /cannot exceed/i);
    assert.equal(pool.calls.length, 1);
});

test('upserts marks only after enrollment and exact teacher assignment checks', async () => {
    const pool = createPool([
        [[{ id: 90, maxMarks: '100', classId: 6, subjectId: 3, academicYearId: 2, term: 'TERM_1', locked: false }]],
        [[{ id: 12 }]],
        [[{ id: 1 }]],
        [[{ id: 1001, studentId: 12, assessmentId: 90, marksObtained: '75', updatedAt: new Date() }]],
    ]);
    const result = await saveMark(pool, { sub: 8, role: 'teacher' }, 4, {
        studentId: 12, assessmentId: 90, marksObtained: 75,
    });
    assert.equal(result.mark.studentId, 12);
    assert.equal(result.mark.classId, 6);
    assert.equal(result.mark.subjectId, 3);
    assert.match(pool.calls[3].sql, /ON CONFLICT \(school_id, student_id, assessment_id\)/);
    assert.equal(pool.calls[3].values[0], 4);
});

test('blocks mark edits after DOS term approval', async () => {
    const pool = createPool([[[{
        id: 90, maxMarks: '100', classId: 6, subjectId: 3, academicYearId: 2, term: 'TERM_1', locked: true,
    }]]]);
    const result = await saveMark(pool, { sub: 8, role: 'teacher' }, 4, {
        studentId: 12, assessmentId: 90, marksObtained: 75,
    });
    assert.equal(result.status, 409);
    assert.match(result.error, /approved/i);
});

test('results dashboard returns school-scoped approved rankings and binds class filters', async () => {
    const calls = [];
    const pool = {
        async query(sql, values) {
            calls.push({ sql, values });
            if (sql.includes('SELECT id FROM schools WHERE id')) return [[{ id: 7 }]];
            if (sql.includes('SELECT id, name FROM academic_years')) return [[{ id: 2, name: '2025' }]];
            if (sql.includes('SELECT id FROM classes')) return [[{ id: 5 }]];
            if (sql.includes('SELECT school_name AS schoolName')) {
                return [[{ schoolName: 'Test School', passMarkThreshold: 50 }]];
            }
            if (sql.includes('WITH class_scores')) {
                return [[{
                    classId: 5, className: 'P5', totalStudents: '2', passed: '1',
                    notPassed: '1', average: '60.00', passRate: '50.00', classRank: '1',
                }]];
            }
            if (sql.includes('SELECT COUNT(*) AS "totalStudents"')) {
                return [[{ totalStudents: '2', passed: '1', average: '60.00' }]];
            }
            if (sql.includes('FROM term_results') && sql.includes('GROUP BY term')) {
                return [[{ term: 'TERM_1', average: '60.00', totalStudents: '2', passed: '1' }]];
            }
            if (sql.includes('JOIN students s')) {
                return [[{
                    studentId: 11, fullName: 'Student One', admissionNumber: 'A11',
                    average: '75.00', rank: '1', outcome: null,
                }]];
            }
            throw new Error(`Unexpected dashboard query: ${sql}`);
        },
    };
    const router = createGradingRouter({
        pool,
        requireAuth: (_req, _res, next) => next(),
        authorize: () => (_req, _res, next) => next(),
    });
    const dashboardRoute = router.stack.find((layer) => layer.route?.path === '/results-dashboard');
    const handler = dashboardRoute.route.stack[1].handle;
    const req = {
        user: { role: 'dos', schoolId: 7 },
        headers: {},
        query: { academicYearId: '2', term: 'TERM_1', classId: '5', schoolId: '999' },
    };
    const res = {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
    };

    await handler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.schoolName, 'Test School');
    assert.equal(res.body.overall.passRate, 50);
    assert.equal(res.body.classes[0].className, 'P5');
    assert.equal(res.body.students[0].rank, '1');
    assert.equal(res.body.termTrend[0].average, 60);
    const overallQuery = calls.find(({ sql }) => sql.includes('SELECT COUNT(*) AS "totalStudents"'));
    assert.deepEqual(overallQuery.values, [50, 7, 2, 'TERM_1', 5]);
    assert.equal(calls[0].values[0], 7);
    assert.ok(calls.filter(({ sql }) => sql.includes('r.school_id = ?'))
        .every(({ values }) => values.includes(7) && !values.includes('999')));
});

test('teachers can read only their own school pass threshold for results', async () => {
    const calls = [];
    const rolesByRoute = new Map();
    const pool = {
        async query(sql, values) {
            calls.push({ sql, values });
            if (sql.includes('SELECT id FROM schools WHERE id')) return [[{ id: 7 }]];
            if (sql.includes('SELECT pass_mark_threshold AS passMarkThreshold')) {
                return [[{ passMarkThreshold: '55' }]];
            }
            throw new Error(`Unexpected settings query: ${sql}`);
        },
    };
    const router = createGradingRouter({
        pool,
        requireAuth: (_req, _res, next) => next(),
        authorize: (...roles) => {
            rolesByRoute.set(roles.join(','), true);
            return (_req, _res, next) => next();
        },
    });
    const settingsRoute = router.stack.find((layer) => layer.route?.path === '/settings');
    const handler = settingsRoute.route.stack[1].handle;
    const req = { user: { role: 'teacher', schoolId: 7 }, headers: { 'x-school-id': '99' }, query: {} };
    const res = {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
    };

    await handler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.passMarkThreshold, 55);
    assert.equal(calls[0].values[0], 7);
    assert.ok(rolesByRoute.has('teacher,dos,school_admin,school_director'));
});

test('school admins cannot choose a different school for grading', async () => {
    let queryCount = 0;
    const router = createGradingRouter({
        pool: {
            async query() {
                queryCount += 1;
                throw new Error('An unassigned school admin must not reach the database.');
            },
        },
        requireAuth: (_req, _res, next) => next(),
        authorize: () => (_req, _res, next) => next(),
    });
    const settingsRoute = router.stack.find((layer) => layer.route?.path === '/settings');
    const handler = settingsRoute.route.stack[1].handle;
    const res = {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
    };

    await handler({
        user: { role: 'school_admin' },
        headers: { 'x-school-id': '99' },
        query: {},
    }, res);

    assert.equal(res.statusCode, 403);
    assert.match(res.body.error, /select a school/i);
    assert.equal(queryCount, 0);
});

test('super admins select a school explicitly rather than inheriting their account school', async () => {
    const calls = [];
    const router = createGradingRouter({
        pool: {
            async query(sql, values) {
                calls.push({ sql, values });
                if (sql.includes('SELECT id FROM schools WHERE id')) return [[{ id: 9 }]];
                if (sql.includes('SELECT pass_mark_threshold AS passMarkThreshold')) {
                    return [[{ passMarkThreshold: '55' }]];
                }
                throw new Error(`Unexpected settings query: ${sql}`);
            },
        },
        requireAuth: (_req, _res, next) => next(),
        authorize: () => (_req, _res, next) => next(),
    });
    const settingsRoute = router.stack.find((layer) => layer.route?.path === '/settings');
    const handler = settingsRoute.route.stack[1].handle;
    const res = {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
    };

    await handler({
        user: { role: 'super_admin', schoolId: 4 },
        headers: { 'x-school-id': '9' },
        query: {},
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(calls[0].values[0], 9);
});

test('report-card data falls back to the linked application photo', async () => {
    const calls = [];
    const pool = {
        async query(sql) {
            calls.push(sql);
            if (sql.includes('SELECT id FROM schools WHERE id')) return [[{ id: 7 }]];
            if (sql.includes('SELECT 1 FROM students WHERE id')) return [[{ one: 1 }]];
            if (sql.includes('FROM students s') && sql.includes('JOIN student_classes sc')) {
                return [[{
                    id: 11,
                    fullName: 'Student One',
                    studentPhoto: '/uploads/student.jpg',
                    classId: 5,
                }]];
            }
            if (sql.includes('FROM term_results')) return [[]];
            if (sql.includes('FROM annual_results')) return [[]];
            if (sql.includes('FROM assessments')) return [[]];
            if (sql.includes('FROM academic_report_cards')) return [[]];
            throw new Error(`Unexpected report-card query: ${sql}`);
        },
    };
    const router = createGradingRouter({
        pool,
        requireAuth: (_req, _res, next) => next(),
        authorize: () => (_req, _res, next) => next(),
    });
    const route = router.stack.find((layer) => layer.route?.path === '/report-card/:studentId');
    const handler = route.route.stack[0].handle;
    const req = {
        user: { role: 'dos', schoolId: 7 },
        headers: {},
        query: { academicYearId: '2' },
        params: { studentId: '11' },
    };
    const res = {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
    };

    await handler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.student.studentPhoto, '/uploads/student.jpg');
    assert.match(calls.find((sql) => sql.includes('JOIN student_classes sc')), /a\.applicant_photo_key/);
});
