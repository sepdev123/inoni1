const express = require('express');
const archiver = require('archiver');
const { GetObjectCommand, S3Client } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { normalizeTerm, buildSubjectReportRows } = require('./gradingLogic');
const { runWithSchoolContext } = require('./schoolContext');

const TERM_LABELS = { TERM_1: 'Term 1', TERM_2: 'Term 2', TERM_3: 'Term 3' };

function createGradingRouter({ pool, requireAuth, authorize, getReportQueue = () => null }) {
    const router = express.Router();
    router.get('/verify/:hash', async (req, res) => {
        if (!/^[a-f0-9]{64}$/i.test(req.params.hash)) {
            return res.status(400).json({ error: 'Invalid report verification code.' });
        }
        const [reports] = await runWithSchoolContext({ platformAdmin: true }, () => pool.query(`SELECT s.full_name AS studentName,
                c.name AS className, sch.school_name AS schoolName,
                ay.name AS academicYear, r.term, r.generated_at AS generatedAt
            FROM academic_report_cards r
            JOIN students s ON s.id = r.student_id AND s.school_id = r.school_id
            JOIN classes c ON c.id = r.class_id AND c.school_id = r.school_id
            JOIN schools sch ON sch.id = r.school_id
            JOIN academic_years ay ON ay.id = r.academic_year_id AND ay.school_id = r.school_id
            WHERE r.verification_hash = ? LIMIT 1`, [req.params.hash]));
        if (!reports.length) return res.status(404).json({ verified: false });
        res.json({ verified: true, report: reports[0] });
    });
    router.use(requireAuth);

    router.get('/years', async (req, res) => {
        const schoolId = await resolveSchoolId(pool, req, res);
        if (!schoolId) return;
        const [years] = await pool.query(`SELECT id, name, status, is_current AS isCurrent
            FROM academic_years WHERE school_id = ? ORDER BY start_date DESC, id DESC`, [schoolId]);
        res.json({ years });
    });

    router.get('/results-dashboard', authorize('dos', 'school_admin'), async (req, res) => {
        const schoolId = await resolveSchoolId(pool, req, res);
        if (!schoolId) return;
        const academicYearId = positiveInteger(req.query.academicYearId);
        const term = String(req.query.term || '').toUpperCase() === 'ANNUAL'
            ? 'ANNUAL'
            : normalizeTerm(req.query.term);
        const classId = req.query.classId ? positiveInteger(req.query.classId) : null;
        if (!academicYearId || !term || (req.query.classId && !classId)) {
            return res.status(400).json({ error: 'A valid academic year and reporting period are required.' });
        }

        const [[year]] = await pool.query(`SELECT id, name FROM academic_years
            WHERE id = ? AND school_id = ?`, [academicYearId, schoolId]);
        if (!year) return res.status(404).json({ error: 'Academic year not found in this school.' });
        if (classId) {
            const [[classRow]] = await pool.query(`SELECT id FROM classes
                WHERE id = ? AND school_id = ? AND academic_year = ?`,
            [classId, schoolId, year.name]);
            if (!classRow) return res.status(404).json({ error: 'Class not found for this school and academic year.' });
        }

        const resultTable = term === 'ANNUAL' ? 'annual_results' : 'term_results';
        const averageColumn = term === 'ANNUAL' ? 'annual_average' : 'average';
        const rankColumn = term === 'ANNUAL' ? 'annual_rank' : 'rank';
        const termCondition = term === 'ANNUAL' ? '' : `AND r.term = ? AND r.status = 'ACTIVE'`;
        const periodValues = term === 'ANNUAL'
            ? [schoolId, academicYearId]
            : [schoolId, academicYearId, term];
        const classCondition = classId ? 'AND r.class_id = ?' : '';
        const [[school]] = await pool.query(`SELECT school_name AS schoolName, pass_mark_threshold AS passMarkThreshold
            FROM schools WHERE id = ?`, [schoolId]);
        const threshold = Number(school.passMarkThreshold);

        const [classRows] = await pool.query(`WITH class_scores AS (
                SELECT c.id AS class_id, c.name AS class_name,
                    COUNT(*) AS total_students,
                    COUNT(*) FILTER (WHERE r.${averageColumn} >= ?) AS passed,
                    ROUND(AVG(r.${averageColumn})::NUMERIC, 2) AS average
                FROM ${resultTable} r
                JOIN classes c ON c.id = r.class_id AND c.school_id = r.school_id
                WHERE r.school_id = ? AND r.academic_year_id = ? ${termCondition}
                GROUP BY c.id, c.name
            )
            SELECT class_id AS "classId", class_name AS "className",
                total_students AS "totalStudents", passed,
                total_students - passed AS "notPassed", average,
                ROUND((passed::NUMERIC / NULLIF(total_students, 0) * 100), 2) AS "passRate",
                DENSE_RANK() OVER (ORDER BY average DESC) AS "classRank"
            FROM class_scores ORDER BY average DESC, class_name`,
        [threshold, ...periodValues]);

        const [[overallRow]] = await pool.query(`SELECT COUNT(*) AS "totalStudents",
                COUNT(*) FILTER (WHERE r.${averageColumn} >= ?) AS passed,
                ROUND(AVG(r.${averageColumn})::NUMERIC, 2) AS average
            FROM ${resultTable} r
            WHERE r.school_id = ? AND r.academic_year_id = ? ${termCondition} ${classCondition}`,
        [threshold, ...periodValues, ...(classId ? [classId] : [])]);
        const totalStudents = Number(overallRow.totalStudents || 0);
        const passed = Number(overallRow.passed || 0);

        const [trendRows] = await pool.query(`SELECT term,
                ROUND(AVG(average)::NUMERIC, 2) AS average,
                COUNT(*) AS "totalStudents",
                COUNT(*) FILTER (WHERE average >= ?) AS passed
            FROM term_results
            WHERE school_id = ? AND academic_year_id = ? AND status = 'ACTIVE'
                ${classId ? 'AND class_id = ?' : ''}
            GROUP BY term`,
        [threshold, schoolId, academicYearId, ...(classId ? [classId] : [])]);
        const termTrend = ['TERM_1', 'TERM_2', 'TERM_3'].map((termName) => {
            const row = trendRows.find((item) => item.term === termName);
            return {
                term: termName,
                average: row?.average == null ? null : Number(row.average),
                totalStudents: Number(row?.totalStudents || 0),
                passed: Number(row?.passed || 0),
            };
        });

        let students = [];
        let selectedClass = null;
        if (classId) {
            const selectedClassRow = classRows.find((row) => Number(row.classId) === classId);
            selectedClass = selectedClassRow || { classId, className: '' };
            const outcomeSelect = term === 'ANNUAL' ? 'r.outcome AS outcome' : 'NULL AS outcome';
            const [studentRows] = await pool.query(`SELECT s.id AS "studentId", s.full_name AS "fullName",
                    s.admission_number AS "admissionNumber", r.${averageColumn} AS average,
                    r.${rankColumn} AS rank, ${outcomeSelect}
                FROM ${resultTable} r
                JOIN students s ON s.id = r.student_id AND s.school_id = r.school_id
                WHERE r.school_id = ? AND r.class_id = ? AND r.academic_year_id = ?
                    ${term === 'ANNUAL' ? '' : `AND r.term = ? AND r.status = 'ACTIVE'`}
                ORDER BY r.${rankColumn}, s.full_name`,
            term === 'ANNUAL'
                ? [schoolId, classId, academicYearId]
                : [schoolId, classId, academicYearId, term]);
            students = studentRows.map((row) => ({
                ...row,
                average: Number(row.average),
                passed: Number(row.average) >= threshold,
            }));
        }

        res.json({
            schoolName: school.schoolName,
            academicYear: year.name,
            academicYearId,
            term,
            passMarkThreshold: threshold,
            overall: {
                totalStudents,
                passed,
                notPassed: totalStudents - passed,
                passRate: totalStudents ? Math.round((passed / totalStudents) * 10000) / 100 : 0,
                average: overallRow.average == null ? null : Number(overallRow.average),
            },
            classes: classRows.map((row) => ({
                ...row,
                classId: Number(row.classId),
                totalStudents: Number(row.totalStudents),
                passed: Number(row.passed),
                notPassed: Number(row.notPassed),
                average: Number(row.average),
                passRate: Number(row.passRate),
                classRank: Number(row.classRank),
            })),
            selectedClass,
            students,
            termTrend,
        });
    });

    router.get('/settings', authorize('teacher', 'dos', 'school_admin', 'school_director'), async (req, res) => {
        const schoolId = await resolveSchoolId(pool, req, res);
        if (!schoolId) return;
        const [[school]] = await pool.query(`SELECT pass_mark_threshold AS passMarkThreshold
            FROM schools WHERE id = ?`, [schoolId]);
        res.json({ passMarkThreshold: Number(school.passMarkThreshold) });
    });

    router.get('/classes', authorize('teacher', 'dos', 'school_admin', 'school_director'), async (req, res) => {
        const schoolId = await resolveSchoolId(pool, req, res);
        if (!schoolId) return;
        const teacherFilter = req.user.role === 'teacher' ? 'AND ta.teacher_id = ?' : '';
        const values = req.user.role === 'teacher' ? [schoolId, req.user.sub] : [schoolId];
        const [classes] = await pool.query(`SELECT DISTINCT c.id, c.name, c.academic_year AS academicYear
            FROM classes c
            ${req.user.role === 'teacher' ? 'JOIN teacher_assignments ta ON ta.class_id = c.id AND ta.school_id = c.school_id' : ''}
            WHERE c.school_id = ? AND c.is_active = TRUE ${teacherFilter}
            ORDER BY c.academic_year DESC, c.name`, values);
        res.json({ classes });
    });

    router.get('/years/:yearId/classes/:classId/subjects', authorize('teacher', 'dos', 'school_admin', 'school_director'), async (req, res) => {
        const schoolId = await resolveSchoolId(pool, req, res);
        if (!schoolId) return;
        const yearId = positiveInteger(req.params.yearId);
        const classId = positiveInteger(req.params.classId);
        if (!yearId || !classId) return res.status(400).json({ error: 'A valid academic year and class are required.' });
        const teacherFilter = req.user.role === 'teacher' ? 'AND ta.teacher_id = ?' : '';
        const [subjects] = await pool.query(`SELECT DISTINCT sub.id, sub.name, sub.coefficient AS coefficient
            FROM class_subjects cs
            JOIN classes c ON c.id = cs.class_id AND c.school_id = ?
            JOIN subjects sub ON sub.id = cs.subject_id AND sub.school_id = c.school_id
            JOIN academic_years ay ON ay.id = ? AND ay.name = c.academic_year
            ${req.user.role === 'teacher' ? 'JOIN teacher_assignments ta ON ta.class_id = c.id AND ta.subject_id = sub.id AND ta.school_id = c.school_id' : ''}
            WHERE c.id = ? ${teacherFilter}
            ORDER BY sub.name`, req.user.role === 'teacher'
            ? [schoolId, yearId, classId, req.user.sub]
            : [schoolId, yearId, classId]);
        res.json({ subjects });
    });

    router.put('/subjects/:subjectId/coefficient', authorize('dos', 'school_admin', 'school_director'), async (req, res) => {
        const schoolId = await resolveSchoolId(pool, req, res);
        if (!schoolId) return;
        const subjectId = positiveInteger(req.params.subjectId);
        const coefficient = Number(req.body?.coefficient);
        if (!subjectId || !Number.isFinite(coefficient) || coefficient <= 0 || coefficient > 100) {
            return res.status(400).json({ error: 'Subject coefficient must be greater than 0 and no more than 100.' });
        }
        const [[approved]] = await pool.query(`SELECT EXISTS (
            SELECT 1 FROM assessments a
            JOIN term_results tr ON tr.school_id = a.school_id AND tr.class_id = a.class_id
                AND tr.academic_year_id = a.academic_year_id AND tr.term = a.term AND tr.status = 'ACTIVE'
            WHERE a.school_id = ? AND a.subject_id = ?
        ) AS isLocked`, [schoolId, subjectId]);
        if (approved?.isLocked) return res.status(409).json({ error: 'This subject coefficient is locked because it is already used in an approved term.' });
        const [updated] = await pool.query(`UPDATE subjects SET coefficient = ?
            WHERE id = ? AND school_id = ?`, [coefficient, subjectId, schoolId]);
        if (!updated.affectedRows) return res.status(404).json({ error: 'Subject not found in this school.' });
        res.json({ subjectId, coefficient, message: 'Subject coefficient saved.' });
    });

    router.get('/gradebook', authorize('teacher', 'dos', 'school_admin', 'school_director'), async (req, res) => {
        const schoolId = await resolveSchoolId(pool, req, res);
        if (!schoolId) return;
        const classId = positiveInteger(req.query.classId);
        const subjectId = positiveInteger(req.query.subjectId);
        const yearId = positiveInteger(req.query.academicYearId);
        const term = normalizeTerm(req.query.term);
        if (!classId || !subjectId || !yearId || !term) {
            return res.status(400).json({ error: 'Class, subject, academic year and a valid term are required.' });
        }
        if (!(await hasClassSubjectAccess(pool, req.user, schoolId, classId, subjectId))) {
            return res.status(403).json({ error: 'You are not assigned to this class and subject.' });
        }
        const [assessmentRows] = await pool.query(`SELECT id, name, type, max_marks AS maxMarks,
                weight_percentage AS weightPercentage
            FROM assessments
            WHERE school_id = ? AND class_id = ? AND subject_id = ?
              AND academic_year_id = ? AND term = ?
            ORDER BY created_at, id`, [schoolId, classId, subjectId, yearId, term]);
        const [students] = await pool.query(`SELECT s.id, s.full_name AS fullName, s.admission_number AS admissionNumber,
                json_agg(json_build_object('assessmentId', a.id, 'marksObtained', sm.marks_obtained,
                    'updatedAt', sm.updated_at)) FILTER (WHERE a.id IS NOT NULL) AS marks
            FROM student_classes sc
            JOIN students s ON s.id = sc.student_id AND s.school_id = sc.school_id AND s.status = 'active'
            LEFT JOIN assessments a ON a.school_id = sc.school_id AND a.class_id = sc.class_id
                AND a.subject_id = ? AND a.academic_year_id = ? AND a.term = ?
            LEFT JOIN student_marks sm ON sm.school_id = sc.school_id AND sm.student_id = s.id
                AND sm.assessment_id = a.id
            WHERE sc.school_id = ? AND sc.class_id = ?
            GROUP BY s.id, s.full_name, s.admission_number
            ORDER BY s.full_name`, [subjectId, yearId, term, schoolId, classId]);
        const [[lock]] = await pool.query(`SELECT EXISTS (
            SELECT 1 FROM term_results
            WHERE school_id = ? AND class_id = ? AND academic_year_id = ? AND term = ? AND status = 'ACTIVE'
        ) AS isLocked`, [schoolId, classId, yearId, term]);
        res.json({
            classId, subjectId, academicYearId: yearId, term,
            locked: Boolean(lock?.isLocked),
            assessments: assessmentRows,
            students: students.map((student) => ({ ...student, marks: student.marks || [] })),
        });
    });

    router.get('/term-results', authorize('dos', 'school_admin', 'school_director'), async (req, res) => {
        const schoolId = await resolveSchoolId(pool, req, res);
        if (!schoolId) return;
        const classId = positiveInteger(req.query.classId);
        const yearId = positiveInteger(req.query.academicYearId);
        const term = normalizeTerm(req.query.term);
        if (!classId || !yearId || !term) return res.status(400).json({ error: 'Class, year and term are required.' });
        const [results] = await pool.query(`SELECT tr.student_id AS studentId, s.full_name AS fullName,
                s.admission_number AS admissionNumber, tr.total_marks AS totalMarks,
                tr.average, tr.rank, tr.status
            FROM term_results tr
            JOIN students s ON s.id = tr.student_id AND s.school_id = tr.school_id
            WHERE tr.school_id = ? AND tr.class_id = ? AND tr.academic_year_id = ? AND tr.term = ?
            ORDER BY tr.rank, s.full_name`, [schoolId, classId, yearId, term]);
        res.json({ results });
    });

    router.post('/assessments', authorize('teacher', 'dos', 'school_admin', 'school_director'), async (req, res) => {
        const schoolId = await resolveSchoolId(pool, req, res);
        if (!schoolId) return;
        const classId = positiveInteger(req.body?.classId);
        const subjectId = positiveInteger(req.body?.subjectId);
        const academicYearId = positiveInteger(req.body?.academicYearId);
        const term = normalizeTerm(req.body?.term);
        const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
        const type = String(req.body?.type || '').toUpperCase();
        const maxMarks = Number(req.body?.maxMarks);
        const weightPercentage = Number(req.body?.weightPercentage);
        if (!classId || !subjectId || !academicYearId || !term || !name || name.length > 120
            || !['CAT1', 'CAT2', 'EXAM'].includes(type)
            || !Number.isFinite(maxMarks) || maxMarks <= 0
            || !Number.isFinite(weightPercentage) || weightPercentage <= 0 || weightPercentage > 100) {
            return res.status(400).json({ error: 'Provide a name, type, valid marks, weight, term, year, class and subject.' });
        }
        if (!(await hasClassSubjectAccess(pool, req.user, schoolId, classId, subjectId))) {
            return res.status(403).json({ error: 'You are not assigned to this class and subject.' });
        }
        const [[year]] = await pool.query('SELECT id FROM academic_years WHERE id = ? AND school_id = ?', [academicYearId, schoolId]);
        const [[classRow]] = await pool.query('SELECT id FROM classes WHERE id = ? AND school_id = ? AND academic_year = (SELECT name FROM academic_years WHERE id = ?)', [classId, schoolId, academicYearId]);
        if (!year || !classRow) return res.status(404).json({ error: 'The class or academic year is not available in this school.' });
        const [[locked]] = await pool.query(`SELECT EXISTS (
            SELECT 1 FROM term_results WHERE school_id = ? AND class_id = ?
              AND academic_year_id = ? AND term = ? AND status = 'ACTIVE'
        ) AS isLocked`, [schoolId, classId, academicYearId, term]);
        if (locked?.isLocked) return res.status(409).json({ error: 'This term has been approved and is locked.' });
        const [[weight]] = await pool.query(`SELECT COALESCE(SUM(weight_percentage), 0) AS existingWeight
            FROM assessments WHERE school_id = ? AND class_id = ? AND subject_id = ?
              AND academic_year_id = ? AND term = ?`, [schoolId, classId, subjectId, academicYearId, term]);
        if (Number(weight?.existingWeight || 0) + weightPercentage > 100.0001) {
            return res.status(409).json({ error: 'Assessment weights for this subject and term cannot exceed 100%.' });
        }
        const [created] = await pool.query(`INSERT INTO assessments
            (school_id, name, type, max_marks, weight_percentage, term, academic_year_id, class_id, subject_id, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [schoolId, name, type, maxMarks, weightPercentage, term, academicYearId, classId, subjectId, req.user.sub]);
        res.status(201).json({ id: created.insertId, message: 'Assessment created.' });
    });

    router.post('/marks', authorize('teacher', 'dos', 'school_admin', 'school_director'), async (req, res) => {
        const schoolId = await resolveSchoolId(pool, req, res);
        if (!schoolId) return;
        const result = await saveMark(pool, req.user, schoolId, req.body);
        if (result.error) return res.status(result.status).json({ error: result.error });
        res.json({ mark: result.mark, message: 'Mark saved.' });
    });

    router.put('/settings', authorize('dos', 'school_admin', 'school_director'), async (req, res) => {
        const schoolId = await resolveSchoolId(pool, req, res);
        if (!schoolId) return;
        const threshold = Number(req.body?.passMarkThreshold);
        if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) {
            return res.status(400).json({ error: 'Pass mark threshold must be between 0 and 100.' });
        }
        await pool.query('UPDATE schools SET pass_mark_threshold = ? WHERE id = ?', [threshold, schoolId]);
        res.json({ passMarkThreshold: threshold, message: 'Pass mark threshold updated.' });
    });

    router.post('/approve-term', authorize('dos', 'school_admin', 'school_director'), async (req, res) => {
        const schoolId = await resolveSchoolId(pool, req, res);
        if (!schoolId) return;
        const classId = positiveInteger(req.body?.classId);
        const yearId = positiveInteger(req.body?.academicYearId);
        const term = normalizeTerm(req.body?.term);
        if (!classId || !yearId || !term) return res.status(400).json({ error: 'Class, academic year and valid term are required.' });
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            const [[classRow]] = await connection.query(`SELECT c.id, c.name
                FROM classes c JOIN academic_years ay ON ay.id = ? AND ay.name = c.academic_year
                WHERE c.id = ? AND c.school_id = ? FOR UPDATE`, [yearId, classId, schoolId]);
            if (!classRow) {
                await connection.rollback();
                return res.status(404).json({ error: 'Class or academic year not found in this school.' });
            }
            const [[alreadyApproved]] = await connection.query(`SELECT EXISTS (
                SELECT 1 FROM term_results WHERE school_id = ? AND class_id = ?
                  AND academic_year_id = ? AND term = ? AND status = 'ACTIVE'
            ) AS approved`, [schoolId, classId, yearId, term]);
            if (alreadyApproved?.approved) {
                await connection.rollback();
                return res.status(409).json({ error: 'This class term has already been approved.' });
            }
            const [[assessmentState]] = await connection.query(`SELECT COUNT(*) AS subjectCount,
                    COUNT(*) FILTER (WHERE COALESCE(weights.weight_total, 0) BETWEEN 99.999 AND 100.001) AS completeSubjects
                FROM class_subjects cs
                JOIN subjects sub ON sub.id = cs.subject_id AND sub.school_id = cs.school_id
                LEFT JOIN (
                    SELECT subject_id, SUM(weight_percentage) AS weight_total
                    FROM assessments
                    WHERE school_id = ? AND class_id = ? AND academic_year_id = ? AND term = ?
                    GROUP BY subject_id
                ) weights ON weights.subject_id = cs.subject_id
                WHERE cs.school_id = ? AND cs.class_id = ?`,
            [schoolId, classId, yearId, term, schoolId, classId]);
            if (!Number(assessmentState?.subjectCount) || Number(assessmentState.completeSubjects) !== Number(assessmentState.subjectCount)) {
                await connection.rollback();
                return res.status(409).json({ error: 'Every class subject must have assessment weights totaling exactly 100% before approval.' });
            }
            const [[missingMarks]] = await connection.query(`SELECT COUNT(*) AS count
                FROM assessments a
                JOIN student_classes sc ON sc.school_id = a.school_id AND sc.class_id = a.class_id
                JOIN students s ON s.id = sc.student_id AND s.school_id = sc.school_id AND s.status = 'active'
                LEFT JOIN student_marks sm ON sm.school_id = a.school_id AND sm.assessment_id = a.id
                    AND sm.student_id = s.id
                WHERE a.school_id = ? AND a.class_id = ? AND a.academic_year_id = ? AND a.term = ?
                  AND sm.id IS NULL`, [schoolId, classId, yearId, term]);
            if (Number(missingMarks?.count)) {
                await connection.rollback();
                return res.status(409).json({ error: `${missingMarks.count} assessment marks are still missing. Enter a mark for every enrolled student before approval.` });
            }
            const [, drafts] = await connection.query(`WITH subject_scores AS (
                    SELECT sm.student_id, a.class_id, a.subject_id, sub.coefficient,
                        SUM((sm.marks_obtained / a.max_marks) * a.weight_percentage)
                            / NULLIF(SUM(a.weight_percentage), 0) * 100 AS subject_average
                    FROM assessments a
                    JOIN subjects sub ON sub.id = a.subject_id AND sub.school_id = a.school_id
                    JOIN student_marks sm ON sm.assessment_id = a.id AND sm.school_id = a.school_id
                    JOIN student_classes sc ON sc.student_id = sm.student_id AND sc.class_id = a.class_id AND sc.school_id = a.school_id
                    JOIN students enrolled_student ON enrolled_student.id = sm.student_id
                        AND enrolled_student.school_id = sm.school_id AND enrolled_student.status = 'active'
                    WHERE a.school_id = ? AND a.class_id = ? AND a.academic_year_id = ? AND a.term = ?
                    GROUP BY sm.student_id, a.class_id, a.subject_id, sub.coefficient
                ), totals AS (
                    SELECT student_id, class_id, SUM(subject_average * coefficient) AS total_marks,
                        SUM(coefficient) AS total_coefficient
                    FROM subject_scores
                    GROUP BY student_id, class_id
                ), ranked AS (
                    SELECT student_id, total_marks,
                        ROUND((total_marks / NULLIF(total_coefficient, 0))::NUMERIC, 2) AS average,
                        class_id, DENSE_RANK() OVER (PARTITION BY class_id ORDER BY total_marks DESC) AS rank
                    FROM totals
                )
                INSERT INTO term_results
                    (school_id, student_id, class_id, academic_year_id, term, total_marks, average, rank, status, approved_by, approved_at, updated_at)
                  SELECT ?, student_id, class_id, ?, ?, total_marks, average, rank, 'DRAFT', NULL, NULL, CURRENT_TIMESTAMP
                  FROM ranked
                  ON CONFLICT (school_id, student_id, class_id, academic_year_id, term)
                  DO UPDATE SET total_marks = EXCLUDED.total_marks, average = EXCLUDED.average,
                      rank = EXCLUDED.rank, updated_at = CURRENT_TIMESTAMP
                  WHERE term_results.status = 'DRAFT'
                  RETURNING student_id`,
            [schoolId, classId, yearId, term, schoolId, yearId, term]);
            if (!drafts.length) {
                await connection.rollback();
                return res.status(409).json({ error: 'No students have complete marks to approve for this term.' });
            }
            const [, upserted] = await connection.query(`UPDATE term_results
                SET status = 'ACTIVE', approved_by = ?, approved_at = CURRENT_TIMESTAMP,
                    updated_at = CURRENT_TIMESTAMP
                WHERE school_id = ? AND class_id = ? AND academic_year_id = ? AND term = ? AND status = 'DRAFT'
                RETURNING student_id`, [req.user.sub, schoolId, classId, yearId, term]);
            if (!upserted.length) {
                await connection.rollback();
                return res.status(409).json({ error: 'No students have complete marks to approve for this term.' });
            }
            await connection.commit();
            const queueResult = await enqueueReportJob(getReportQueue(), { schoolId, classId, academicYearId: yearId, term });
            res.json({ message: 'Term approved and rankings calculated.', approvedStudents: upserted.length, reportGeneration: queueResult });
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    });

    router.post('/process-annual-results', authorize('dos', 'school_admin', 'school_director'), async (req, res) => {
        const schoolId = await resolveSchoolId(pool, req, res);
        if (!schoolId) return;
        const classId = positiveInteger(req.body?.classId);
        const yearId = positiveInteger(req.body?.academicYearId);
        if (!classId || !yearId) return res.status(400).json({ error: 'Class and academic year are required.' });
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            const [[termThree]] = await connection.query(`SELECT id FROM term_results
                WHERE school_id = ? AND class_id = ? AND academic_year_id = ?
                  AND term = 'TERM_3' AND status = 'ACTIVE' LIMIT 1`, [schoolId, classId, yearId]);
            if (!termThree) {
                await connection.rollback();
                return res.status(409).json({ error: 'Term 3 must be approved before annual processing.' });
            }
            const [[enrolled]] = await connection.query(`SELECT COUNT(*) AS count
            FROM student_classes sc JOIN students s ON s.id = sc.student_id AND s.school_id = sc.school_id
            WHERE sc.school_id = ? AND sc.class_id = ? AND s.status = 'active'`, [schoolId, classId]);
            const [[complete]] = await connection.query(`SELECT COUNT(*) AS count FROM (
                    SELECT tr.student_id FROM term_results tr
                    JOIN student_classes sc ON sc.student_id = tr.student_id
                        AND sc.class_id = tr.class_id AND sc.school_id = tr.school_id
                    JOIN students s ON s.id = tr.student_id AND s.school_id = tr.school_id AND s.status = 'active'
                    WHERE tr.school_id = ? AND tr.class_id = ? AND tr.academic_year_id = ? AND tr.status = 'ACTIVE'
                      AND tr.term IN ('TERM_1', 'TERM_2', 'TERM_3')
                    GROUP BY tr.student_id HAVING COUNT(DISTINCT tr.term) = 3
                ) complete_students`, [schoolId, classId, yearId]);
            if (Number(enrolled?.count || 0) !== Number(complete?.count || 0)) {
                await connection.rollback();
                return res.status(409).json({ error: 'All enrolled students must have approved results for Terms 1, 2 and 3.' });
            }
            const [[school]] = await connection.query('SELECT pass_mark_threshold AS threshold FROM schools WHERE id = ?', [schoolId]);
            const [, results] = await connection.query(`WITH term_averages AS (
                    SELECT tr.student_id, tr.class_id,
                        MAX(tr.average) FILTER (WHERE tr.term = 'TERM_1') AS term1_avg,
                        MAX(tr.average) FILTER (WHERE tr.term = 'TERM_2') AS term2_avg,
                        MAX(tr.average) FILTER (WHERE tr.term = 'TERM_3') AS term3_avg
                    FROM term_results tr
                    JOIN students s ON s.id = tr.student_id AND s.school_id = tr.school_id AND s.status = 'active'
                    JOIN student_classes sc ON sc.student_id = tr.student_id
                        AND sc.class_id = tr.class_id AND sc.school_id = tr.school_id
                    WHERE tr.school_id = ? AND tr.class_id = ? AND tr.academic_year_id = ?
                      AND tr.status = 'ACTIVE' AND tr.term IN ('TERM_1', 'TERM_2', 'TERM_3')
                    GROUP BY tr.student_id, tr.class_id HAVING COUNT(DISTINCT tr.term) = 3
                ), annual AS (
                    SELECT student_id, class_id, term1_avg, term2_avg, term3_avg,
                        ROUND(((term1_avg + term2_avg + term3_avg) / 3)::NUMERIC, 2) AS annual_average
                    FROM term_averages
                ), ranked AS (
                    SELECT *, DENSE_RANK() OVER (PARTITION BY class_id ORDER BY annual_average DESC) AS annual_rank
                    FROM annual
                )
                INSERT INTO annual_results
                    (school_id, student_id, class_id, academic_year_id, term1_avg, term2_avg, term3_avg,
                     annual_average, annual_rank, outcome, updated_at)
                SELECT ?, student_id, class_id, ?, term1_avg, term2_avg, term3_avg, annual_average, annual_rank,
                    CASE WHEN annual_average >= ? THEN 'PROMOTED' ELSE 'RETAINED' END, CURRENT_TIMESTAMP
                FROM ranked
                ON CONFLICT (school_id, student_id, class_id, academic_year_id)
                DO UPDATE SET term1_avg = EXCLUDED.term1_avg, term2_avg = EXCLUDED.term2_avg,
                    term3_avg = EXCLUDED.term3_avg, annual_average = EXCLUDED.annual_average,
                    annual_rank = EXCLUDED.annual_rank, outcome = EXCLUDED.outcome,
                    updated_at = CURRENT_TIMESTAMP
                RETURNING student_id`,
            [schoolId, classId, yearId, schoolId, yearId, Number(school.threshold)]);
            await connection.commit();
            const queueResult = await enqueueReportJob(getReportQueue(), { schoolId, classId, academicYearId: yearId, term: 'ANNUAL' });
            res.json({ message: 'Annual results calculated.', processedStudents: results.length, passMarkThreshold: Number(school.threshold), reportGeneration: queueResult });
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    });

    router.get('/annual-results', authorize('dos', 'school_admin', 'school_director'), async (req, res) => {
        const schoolId = await resolveSchoolId(pool, req, res);
        if (!schoolId) return;
        const classId = positiveInteger(req.query.classId);
        const yearId = positiveInteger(req.query.academicYearId);
        if (!classId || !yearId) return res.status(400).json({ error: 'Class and academic year are required.' });
        const [results] = await pool.query(`SELECT ar.student_id AS studentId, s.full_name AS fullName,
                s.admission_number AS admissionNumber, ar.term1_avg AS term1Average,
                ar.term2_avg AS term2Average, ar.term3_avg AS term3Average,
                ar.annual_average AS annualAverage, ar.annual_rank AS annualRank, ar.outcome
            FROM annual_results ar JOIN students s ON s.id = ar.student_id AND s.school_id = ar.school_id
            WHERE ar.school_id = ? AND ar.class_id = ? AND ar.academic_year_id = ?
            ORDER BY ar.annual_rank, s.full_name`, [schoolId, classId, yearId]);
        res.json({ results });
    });

    router.get('/report-card/:studentId', async (req, res) => {
        const schoolId = await resolveSchoolId(pool, req, res);
        if (!schoolId) return;
        const studentId = positiveInteger(req.params.studentId);
        const yearId = positiveInteger(req.query.academicYearId);
        if (!studentId || !yearId) return res.status(400).json({ error: 'Student and academic year are required.' });
        if (!(await canViewStudent(pool, req.user, schoolId, studentId))) {
            return res.status(403).json({ error: 'You cannot view this student report.' });
        }
        const [students] = await pool.query(`SELECT s.id, s.full_name AS fullName, s.admission_number AS admissionNumber,
                COALESCE(NULLIF(s.photo_key, ''), NULLIF(su.photo_key, ''),
                    (SELECT NULLIF(a.applicant_photo_key, '') FROM applications a
                        WHERE a.approved_student_id = s.id AND a.school_id = s.school_id
                        ORDER BY a.id DESC LIMIT 1)) AS studentPhoto,
                s.class_name AS className, c.id AS classId, ay.id AS academicYearId,
                ay.name AS academicYear, sch.report_accent_color AS accentColor,
                sch.school_name AS schoolName, sch.logo_url AS logoUrl,
                sch.phone AS schoolPhone, sch.email AS schoolEmail, sch.address AS schoolAddress,
                sch.province, sch.district, sch.sector
            FROM students s
            JOIN student_classes sc ON sc.student_id = s.id AND sc.school_id = s.school_id
            LEFT JOIN users su ON su.id = s.user_id AND su.school_id = s.school_id
            JOIN classes c ON c.id = sc.class_id AND c.school_id = sc.school_id
            JOIN academic_years ay ON ay.id = ? AND ay.name = c.academic_year AND ay.school_id = c.school_id
            JOIN schools sch ON sch.id = s.school_id
            WHERE s.id = ? AND s.school_id = ? AND s.status = 'active' LIMIT 1`, [yearId, studentId, schoolId]);
        if (!students[0]) return res.status(404).json({ error: 'Student report was not found for this school and academic year.' });
        const student = students[0];
        const [terms] = await pool.query(`SELECT tr.term, tr.total_marks AS totalMarks, tr.average, tr.rank,
                tr.approved_at AS approvedAt, u.full_name AS approvedByName,
                (SELECT AVG(class_result.average) FROM term_results class_result
                    WHERE class_result.school_id = tr.school_id AND class_result.class_id = tr.class_id
                        AND class_result.academic_year_id = tr.academic_year_id
                        AND class_result.term = tr.term AND class_result.status = 'ACTIVE') AS classAverage,
                (SELECT COUNT(*) FROM term_results class_result
                    WHERE class_result.school_id = tr.school_id AND class_result.class_id = tr.class_id
                        AND class_result.academic_year_id = tr.academic_year_id
                        AND class_result.term = tr.term AND class_result.status = 'ACTIVE') AS classSize
            FROM term_results tr
            LEFT JOIN users u ON u.id = tr.approved_by AND u.school_id = tr.school_id
            WHERE tr.school_id = ? AND tr.student_id = ? AND tr.class_id = ? AND tr.academic_year_id = ?
                AND tr.status = 'ACTIVE'
            ORDER BY tr.term`, [schoolId, studentId, student.classId, yearId]);
        const [[annual]] = await pool.query(`SELECT ar.term1_avg AS term1Average, ar.term2_avg AS term2Average,
                ar.term3_avg AS term3Average, ar.annual_average AS annualAverage,
                ar.annual_rank AS annualRank, ar.outcome,
                (SELECT AVG(class_result.annual_average) FROM annual_results class_result
                    WHERE class_result.school_id = ar.school_id AND class_result.class_id = ar.class_id
                        AND class_result.academic_year_id = ar.academic_year_id) AS classAverage,
                (SELECT COUNT(*) FROM annual_results class_result
                    WHERE class_result.school_id = ar.school_id AND class_result.class_id = ar.class_id
                        AND class_result.academic_year_id = ar.academic_year_id) AS classSize
            FROM annual_results ar WHERE ar.school_id = ? AND ar.student_id = ? AND ar.class_id = ? AND ar.academic_year_id = ?`,
        [schoolId, studentId, student.classId, yearId]);
        const [assessmentRows] = await pool.query(`SELECT sub.id AS subjectId, sub.name AS subject,
                sub.coefficient AS coefficient, a.term, a.type AS assessmentType,
                a.max_marks AS maxMarks, a.weight_percentage AS weightPercentage,
                sm.marks_obtained AS marksObtained
            FROM assessments a
            JOIN subjects sub ON sub.id = a.subject_id AND sub.school_id = a.school_id
            JOIN student_marks sm ON sm.assessment_id = a.id AND sm.student_id = ? AND sm.school_id = a.school_id
            JOIN term_results tr ON tr.school_id = a.school_id AND tr.class_id = a.class_id
                AND tr.academic_year_id = a.academic_year_id AND tr.term = a.term
                AND tr.student_id = sm.student_id AND tr.status = 'ACTIVE'
            WHERE a.school_id = ? AND a.class_id = ? AND a.academic_year_id = ?
            ORDER BY sub.name, a.term, a.type, a.id`, [studentId, schoolId, student.classId, yearId]);
        const subjects = buildSubjectReportRows(assessmentRows);
        const [generatedReports] = await pool.query(`SELECT term FROM academic_report_cards
            WHERE school_id = ? AND student_id = ? AND class_id = ? AND academic_year_id = ?`,
        [schoolId, studentId, student.classId, yearId]);
        res.json({
            student,
            terms,
            annual: annual || null,
            subjects,
            availableReports: generatedReports.map((item) => item.term),
        });
    });

    router.post('/reports/generate', authorize('dos', 'school_admin', 'school_director'), async (req, res) => {
        const schoolId = await resolveSchoolId(pool, req, res);
        if (!schoolId) return;
        const classId = positiveInteger(req.body?.classId);
        const yearId = positiveInteger(req.body?.academicYearId);
        const term = String(req.body?.term).toUpperCase() === 'ANNUAL'
            ? 'ANNUAL'
            : normalizeTerm(req.body?.term);
        if (!classId || !yearId || !term) return res.status(400).json({ error: 'Class, year and term are required.' });
        const reportQueue = getReportQueue();
        if (!reportQueue) return res.status(503).json({ error: 'Report generation is not configured. Configure Redis and S3 before queuing PDFs.' });
        const [rows] = await pool.query(term === 'ANNUAL'
            ? `SELECT 1 FROM annual_results WHERE school_id = ? AND class_id = ? AND academic_year_id = ? LIMIT 1`
            : `SELECT 1 FROM term_results WHERE school_id = ? AND class_id = ? AND academic_year_id = ? AND term = ? AND status = 'ACTIVE' LIMIT 1`,
        term === 'ANNUAL' ? [schoolId, classId, yearId] : [schoolId, classId, yearId, term]);
        if (!rows.length) return res.status(409).json({ error: 'Only approved results can be generated as report cards.' });
        const queued = await enqueueReportJob(reportQueue, { schoolId, classId, academicYearId: yearId, term });
        res.status(202).json({ message: 'Report cards queued for generation.', reportGeneration: queued });
    });

    router.get('/reports/download.zip', authorize('dos', 'school_admin', 'school_director'), async (req, res) => {
        const schoolId = await resolveSchoolId(pool, req, res);
        if (!schoolId) return;
        const classId = positiveInteger(req.query.classId);
        const yearId = positiveInteger(req.query.academicYearId);
        const term = String(req.query.term).toUpperCase() === 'ANNUAL' ? 'ANNUAL' : normalizeTerm(req.query.term);
        if (!classId || !yearId || !term) return res.status(400).json({ error: 'Class, year and term are required.' });
        const s3 = createS3Client();
        const bucket = process.env.REPORTS_S3_BUCKET;
        if (!s3 || !bucket) return res.status(503).json({ error: 'Report download is not configured. Configure S3 before downloading PDFs.' });
        const [files] = await pool.query(`SELECT r.object_key AS objectKey, s.full_name AS fullName, s.admission_number AS admissionNumber
            FROM academic_report_cards r JOIN students s ON s.id = r.student_id AND s.school_id = r.school_id
            WHERE r.school_id = ? AND r.class_id = ? AND r.academic_year_id = ? AND r.term = ?
            ORDER BY s.full_name`, [schoolId, classId, yearId, term]);
        if (!files.length) return res.status(404).json({ error: 'No generated report cards are available for this class and term.' });
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="reports-${schoolId}-${yearId}-${term}.zip"`);
        const archive = archiver('zip', { zlib: { level: 6 } });
        archive.on('error', (error) => {
            console.error('[FKAMS reports] ZIP stream failed:', error);
            if (!res.headersSent) res.status(500).json({ error: 'Unable to package report cards.' });
            else res.destroy(error);
        });
        archive.pipe(res);
        for (const file of files) {
            const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: file.objectKey }));
            const safeName = `${file.fullName}-${file.admissionNumber}`.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
            archive.append(object.Body, { name: `${safeName}.pdf` });
        }
        await archive.finalize();
    });

    router.get('/reports/:studentId/:yearId/:term/download', async (req, res) => {
        const schoolId = await resolveSchoolId(pool, req, res);
        if (!schoolId) return;
        const studentId = positiveInteger(req.params.studentId);
        const yearId = positiveInteger(req.params.yearId);
        const term = String(req.params.term).toUpperCase() === 'ANNUAL' ? 'ANNUAL' : normalizeTerm(req.params.term);
        if (!studentId || !yearId || !term) return res.status(400).json({ error: 'Invalid report reference.' });
        if (!(await canViewStudent(pool, req.user, schoolId, studentId))) {
            return res.status(403).json({ error: 'You cannot download this student report.' });
        }
        const [[report]] = await pool.query(`SELECT object_key AS objectKey FROM academic_report_cards
            WHERE school_id = ? AND student_id = ? AND academic_year_id = ? AND term = ?`,
        [schoolId, studentId, yearId, term]);
        if (!report) return res.status(404).json({ error: 'Report card PDF has not been generated.' });
        const s3 = createS3Client();
        const bucket = process.env.REPORTS_S3_BUCKET;
        if (!s3 || !bucket) return res.status(503).json({ error: 'Report download is not configured.' });
        const url = await getSignedUrl(s3, new GetObjectCommand({
            Bucket: bucket,
            Key: report.objectKey,
            ResponseContentDisposition: `attachment; filename="report-${studentId}-${term.toLowerCase()}.pdf"`,
        }), { expiresIn: 300 });
        res.json({ url, expiresIn: 300 });
    });

    return router;
}

async function saveMark(pool, user, schoolId, payload) {
    const studentId = positiveInteger(payload?.studentId);
    const assessmentId = positiveInteger(payload?.assessmentId);
    const marksObtained = Number(payload?.marksObtained);
    if (!studentId || !assessmentId || !Number.isFinite(marksObtained) || marksObtained < 0) {
        return { status: 400, error: 'Student, assessment and a non-negative mark are required.' };
    }
    const [[assessment]] = await pool.query(`SELECT a.id, a.max_marks AS maxMarks, a.class_id AS classId,
            a.subject_id AS subjectId, a.academic_year_id AS academicYearId, a.term,
            EXISTS (SELECT 1 FROM term_results tr WHERE tr.school_id = a.school_id
                AND tr.class_id = a.class_id AND tr.academic_year_id = a.academic_year_id
                AND tr.term = a.term AND tr.status = 'ACTIVE') AS locked
        FROM assessments a WHERE a.id = ? AND a.school_id = ?`, [assessmentId, schoolId]);
    if (!assessment) return { status: 404, error: 'Assessment not found in this school.' };
    if (marksObtained > Number(assessment.maxMarks)) return { status: 400, error: 'Mark cannot exceed the assessment maximum.' };
    if (assessment.locked) return { status: 409, error: 'This term has been approved; marks are locked.' };
    const [[enrollment]] = await pool.query(`SELECT 1 FROM student_classes sc
        JOIN students s ON s.id = sc.student_id AND s.school_id = sc.school_id
        WHERE sc.school_id = ? AND sc.student_id = ? AND sc.class_id = ? LIMIT 1`,
    [schoolId, studentId, assessment.classId]);
    if (!enrollment) return { status: 404, error: 'Student is not enrolled in the assessment class.' };
    if (user.role === 'teacher' && !(await hasClassSubjectAccess(pool, user, schoolId, assessment.classId, assessment.subjectId))) {
        return { status: 403, error: 'You are not assigned to this class and subject.' };
    }
    const [saved] = await pool.query(`INSERT INTO student_marks
            (school_id, student_id, assessment_id, marks_obtained, teacher_id, updated_at)
        VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT (school_id, student_id, assessment_id)
        DO UPDATE SET marks_obtained = EXCLUDED.marks_obtained,
            teacher_id = EXCLUDED.teacher_id, updated_at = CURRENT_TIMESTAMP
        RETURNING id, student_id AS studentId, assessment_id AS assessmentId,
            marks_obtained AS marksObtained, updated_at AS updatedAt`,
    [schoolId, studentId, assessmentId, marksObtained, user.sub]);
    return { mark: { ...saved[0], classId: assessment.classId, subjectId: assessment.subjectId } };
}

async function hasClassSubjectAccess(pool, user, schoolId, classId, subjectId) {
    const teacherFilter = user.role === 'teacher' ? 'AND ta.teacher_id = ?' : '';
    const values = user.role === 'teacher'
        ? [schoolId, classId, subjectId, user.sub]
        : [schoolId, classId, subjectId];
    const [rows] = await pool.query(`SELECT 1 FROM class_subjects cs
        JOIN classes c ON c.id = cs.class_id AND c.school_id = ?
        JOIN subjects sub ON sub.id = cs.subject_id AND sub.school_id = c.school_id
        ${user.role === 'teacher' ? 'JOIN teacher_assignments ta ON ta.class_id = c.id AND ta.subject_id = sub.id AND ta.school_id = c.school_id' : ''}
        WHERE c.id = ? AND sub.id = ? ${teacherFilter} LIMIT 1`, values);
    return rows.length > 0;
}

async function canViewStudent(pool, user, schoolId, studentId) {
    if (user.role === 'dos' || user.role === 'school_admin' || user.role === 'school_director' || user.role === 'super_admin') {
        const [rows] = await pool.query('SELECT 1 FROM students WHERE id = ? AND school_id = ?', [studentId, schoolId]);
        return rows.length > 0;
    }
    if (user.role === 'teacher') {
        const [rows] = await pool.query(`SELECT 1 FROM students s
            JOIN student_classes sc ON sc.student_id = s.id AND sc.school_id = s.school_id
            JOIN teacher_assignments ta ON ta.class_id = sc.class_id AND ta.school_id = sc.school_id
            WHERE s.id = ? AND s.school_id = ? AND ta.teacher_id = ? LIMIT 1`,
        [studentId, schoolId, user.sub]);
        return rows.length > 0;
    }
    if (user.role === 'student') {
        const [rows] = await pool.query('SELECT 1 FROM students WHERE id = ? AND school_id = ? AND user_id = ?', [studentId, schoolId, user.sub]);
        return rows.length > 0;
    }
    if (user.role === 'parent') {
        const [rows] = await pool.query('SELECT 1 FROM parent_students WHERE parent_id = ? AND student_id = ? AND school_id = ?', [user.sub, studentId, schoolId]);
        return rows.length > 0;
    }
    return false;
}

async function resolveSchoolId(pool, req, res) {
    const userSchoolId = positiveInteger(req.user.schoolId ?? req.user.school_id);
    const explicitSchoolId = positiveInteger(req.headers['x-school-id'] ?? req.query.schoolId);
    const schoolId = req.user.role === 'super_admin' ? explicitSchoolId : userSchoolId;
    if (!schoolId) {
        res.status(403).json({ error: 'Select a school before using academic grading.' });
        return null;
    }
    const [schools] = await pool.query('SELECT id FROM schools WHERE id = ?', [schoolId]);
    if (!schools.length) {
        res.status(404).json({ error: 'Selected school was not found.' });
        return null;
    }
    return schoolId;
}

function positiveInteger(value) {
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : null;
}

async function enqueueReportJob(reportQueue, payload) {
    if (!reportQueue) return { queued: false, warning: 'Redis/S3 report generation is not configured; PDFs were not queued.' };
    const job = await reportQueue.add('generate-class-report-cards', payload, {
        jobId: `${payload.schoolId}-${payload.classId}-${payload.academicYearId}-${payload.term}-${Date.now()}`,
        attempts: 5,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: 100,
        removeOnFail: 500,
    });
    return { queued: true, jobId: job.id };
}

function createS3Client() {
    const bucket = process.env.REPORTS_S3_BUCKET;
    const endpoint = process.env.REPORTS_S3_ENDPOINT;
    if (!bucket || !endpoint) return null;
    return new S3Client({
        endpoint,
        region: process.env.REPORTS_S3_REGION || 'auto',
        forcePathStyle: String(process.env.REPORTS_S3_FORCE_PATH_STYLE || 'true').toLowerCase() === 'true',
        credentials: process.env.REPORTS_S3_ACCESS_KEY_ID && process.env.REPORTS_S3_SECRET_ACCESS_KEY
            ? { accessKeyId: process.env.REPORTS_S3_ACCESS_KEY_ID, secretAccessKey: process.env.REPORTS_S3_SECRET_ACCESS_KEY }
            : undefined,
    });
}

module.exports = {
    createGradingRouter,
    createS3Client,
    saveMark,
    hasClassSubjectAccess,
    resolveSchoolId,
    TERM_LABELS,
};
