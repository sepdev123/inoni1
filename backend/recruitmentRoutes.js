const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jsonwebtoken = require('jsonwebtoken');

const editableFields = {
  referenceCode: ['reference_code', 40],
  title: ['title', 180],
  department: ['department', 120],
  location: ['location', 160],
  contractType: ['contract_type', 40],
  employmentType: ['employment_type', 60],
  description: ['description', 12000],
  requirements: ['requirements', 8000],
};
const contractTypes = new Set(['Permanent', 'Contract', 'Part-time', 'Internship', 'Temporary']);
const employmentTypes = new Set(['Full-time', 'Part-time', 'Contract', 'Internship', 'Commission-based']);
const applicationStatuses = new Set(['submitted', 'reviewing', 'reviewed', 'shortlisted', 'rejected', 'hired']);
const resumeExtensions = new Map([
  ['application/pdf', '.pdf'],
  ['application/msword', '.doc'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.docx'],
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
]);
const supportingExtensions = new Map([
  ['application/pdf', '.pdf'],
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
]);
const photoExtensions = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
]);
const applicationFileColumns = {
  resume: ['resume_path', 'candidate-cv'],
  passportPhoto: ['passport_photo_path', 'passport-photo'],
  socialMediaDocument: ['social_media_document_path', 'social-media-document'],
  socialMediaLinks: ['social_media_links_path', 'social-media-links'],
};
const isUuid = (value) => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

function validatePosition(body) {
  for (const [key, [column, maxLength]] of Object.entries(editableFields)) {
    if (key === 'department' && (body[key] == null || body[key] === '')) continue;
    if (typeof body[key] !== 'string' || !body[key].trim() || body[key].trim().length > maxLength) {
      return `${key} is required and must be at most ${maxLength} characters.`;
    }
  }
  if (!contractTypes.has(body.contractType)) return 'Choose a valid contract type.';
  if (!employmentTypes.has(body.employmentType)) return 'Choose a valid employment type.';
  if (!Number.isInteger(Number(body.openings)) || Number(body.openings) < 1 || Number(body.openings) > 10000) return 'Enter a valid number of openings.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body.deadline)
    || !Number.isFinite(Date.parse(`${body.deadline}T00:00:00Z`))
    || new Date(`${body.deadline}T00:00:00Z`).toISOString().slice(0, 10) !== body.deadline) return 'Enter a valid application deadline.';
  if (!['draft', 'published', 'closed'].includes(body.status)) return 'Choose draft, published or closed status.';
  return '';
}

function mapPositionValues(body) {
  return [
    body.referenceCode.trim(),
    body.title.trim(),
    body.department?.trim() || null,
    body.location.trim(),
    body.contractType,
    body.employmentType,
    Number(body.openings),
    body.deadline,
    body.description.trim(),
    body.requirements.trim(),
    body.status,
  ];
}

function isStrongCandidatePassword(password) {
  return [
    password.length >= 8,
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /\d/.test(password),
    /[^A-Za-z0-9]/.test(password),
  ].filter(Boolean).length >= 4;
}

function createRecruitmentRouter({ pool, requireAuth, authorize, allowAuthenticationLookup, runWithSchoolContext, getEffectiveSchoolId, uploadDirectory, sendEmail, sendWhatsAppNotification, frontendOrigin, jwtSecret }) {
  const router = express.Router();
  const resumeDirectory = path.join(path.dirname(uploadDirectory), 'private-recruitment-uploads');
  const examRecordingDirectory = path.join(path.dirname(uploadDirectory), 'private-recruitment-exam-recordings');
  const interviewRecordingDirectory = path.join(path.dirname(uploadDirectory), 'private-recruitment-interview-recordings');
  fs.mkdirSync(resumeDirectory, { recursive: true });
  fs.mkdirSync(examRecordingDirectory, { recursive: true });
  fs.mkdirSync(interviewRecordingDirectory, { recursive: true });
  const examRecordingMimeTypes = new Map([
    ['video/webm', '.webm'],
    ['video/mp4', '.mp4'],
  ]);
  const interviewRecordingUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, callback) => callback(null, interviewRecordingDirectory),
      filename: (_req, file, callback) => callback(null, `${crypto.randomUUID()}${examRecordingMimeTypes.get(file.mimetype.split(';')[0]) || ''}`),
    }),
    limits: { fileSize: 500 * 1024 * 1024, files: 1, fields: 0 },
    fileFilter: (_req, file, callback) => {
      const valid = examRecordingMimeTypes.has(file.mimetype.split(';')[0]);
      callback(valid ? null : Object.assign(new Error('The interview recording must be a WebM or MP4 video.'), { statusCode: 400 }), valid);
    },
  });
  const receiveInterviewRecording = (req, res, next) => interviewRecordingUpload.single('recording')(req, res, (error) => {
    if (!error) return next();
    if (req.file?.path) fs.rmSync(req.file.path, { force: true });
    return res.status(error.statusCode || 400).json({
      error: error.code === 'LIMIT_FILE_SIZE'
        ? 'The interview recording exceeds the 500 MB upload limit.'
        : error.message || 'Unable to receive the interview recording.',
    });
  });
  const examRecordingUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, callback) => callback(null, examRecordingDirectory),
      filename: (_req, file, callback) => callback(null, `${crypto.randomUUID()}${examRecordingMimeTypes.get(file.mimetype.split(';')[0]) || ''}`),
    }),
    limits: { fileSize: 500 * 1024 * 1024, files: 1, fields: 2, fieldSize: 2 * 1024 * 1024 },
    fileFilter: (_req, file, callback) => {
      const valid = examRecordingMimeTypes.has(file.mimetype.split(';')[0]);
      callback(valid ? null : Object.assign(new Error('The exam recording must be a WebM or MP4 video.'), { statusCode: 400 }), valid);
    },
  });
  const receiveExamRecording = (req, res, next) => examRecordingUpload.single('recording')(req, res, (error) => {
    if (!error) return next();
    if (req.file?.path) fs.rmSync(req.file.path, { force: true });
    return res.status(error.statusCode || 400).json({
      error: error.code === 'LIMIT_FILE_SIZE'
        ? 'The exam recording exceeds the 500 MB upload limit.'
        : error.message || 'Unable to receive the exam recording.',
    });
  });
  const applicationUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, callback) => callback(null, resumeDirectory),
      filename: (_req, file, callback) => {
        const extensions = file.fieldname === 'passportPhoto' ? photoExtensions : file.fieldname === 'resume' ? resumeExtensions : supportingExtensions;
        callback(null, `${crypto.randomUUID()}${extensions.get(file.mimetype) || ''}`);
      },
    }),
    limits: { fileSize: 5 * 1024 * 1024, files: 4, fields: 30 },
    fileFilter: (_req, file, callback) => {
      const extensions = file.fieldname === 'passportPhoto' ? photoExtensions : file.fieldname === 'resume' ? resumeExtensions : supportingExtensions;
      const valid = extensions.has(file.mimetype);
      callback(valid ? null : Object.assign(new Error('Upload a PDF, DOC, DOCX, JPG or PNG file in the allowed field.'), { statusCode: 400 }), valid);
    },
  });
  const receiveApplicationFiles = (req, res, next) => applicationUpload.fields([
    { name: 'resume', maxCount: 1 },
    { name: 'passportPhoto', maxCount: 1 },
    { name: 'socialMediaDocument', maxCount: 1 },
    { name: 'socialMediaLinks', maxCount: 1 },
  ])(req, res, (error) => {
    if (!error) return next();
    const files = Object.values(req.files || {}).flat();
    files.forEach((file) => fs.rmSync(file.path, { force: true }));
    return res.status(error.statusCode || 400).json({ error: error.code === 'LIMIT_FILE_SIZE' ? 'Each application document must be 5 MB or smaller.' : error.message || 'Unable to receive application documents.' });
  });
  const claimDirectory = path.join(path.dirname(uploadDirectory), 'private-recruitment-claims');
  fs.mkdirSync(claimDirectory, { recursive: true });
  const claimUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, callback) => callback(null, claimDirectory),
      filename: (_req, file, callback) => callback(null, `${crypto.randomUUID()}${supportingExtensions.get(file.mimetype) || ''}`),
    }),
    limits: { fileSize: 5 * 1024 * 1024, files: 3, fields: 12 },
    fileFilter: (_req, file, callback) => {
      const valid = supportingExtensions.has(file.mimetype);
      callback(valid ? null : Object.assign(new Error('Supporting documents must be PDF, JPG or PNG files.'), { statusCode: 400 }), valid);
    },
  });
  const receiveClaimFiles = (req, res, next) => claimUpload.array('supportingDocuments', 3)(req, res, (error) => {
    if (!error) return next();
    (req.files || []).forEach((file) => fs.rmSync(file.path, { force: true }));
    return res.status(error.statusCode || 400).json({
      error: error.code === 'LIMIT_FILE_SIZE'
        ? 'Each supporting document must be 5 MB or smaller.'
        : error.code === 'LIMIT_FILE_COUNT'
          ? 'You can attach up to three supporting documents.'
          : error.message || 'Unable to receive supporting documents.',
    });
  });
  const uploadedApplicationFiles = (req) => Object.values(req.files || {}).flat();
  const removeApplicationFiles = async (req) => Promise.all(uploadedApplicationFiles(req).map((file) => fs.promises.rm(file.path, { force: true })));
  const roleAccess = authorize('admin', 'doc');
  const candidateLoginAttempts = new Map();
  const requireCandidate = (req, res, next) => {
    if (!jwtSecret) return res.status(503).json({ error: 'Candidate sign-in is not configured.' });
    try {
      const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
      const payload = jsonwebtoken.verify(token, jwtSecret);
      if (payload.type !== 'recruitment_candidate' || !payload.sub || !payload.email) {
        return res.status(401).json({ error: 'A valid candidate session is required.' });
      }
      req.candidate = { id: payload.sub, email: payload.email, nationalId: payload.nationalId };
      return next();
    } catch {
      return res.status(401).json({ error: 'Your candidate session has expired. Please sign in again.' });
    }
  };
  const createCandidateToken = (candidate) => jsonwebtoken.sign(
    { sub: candidate.id, email: candidate.email, nationalId: candidate.nationalId, type: 'recruitment_candidate' },
    jwtSecret,
    { expiresIn: '8h' },
  );
  const withCandidateLookup = (candidate, callback) => runWithSchoolContext({
    allowAuthLookup: true,
    candidateEmail: candidate.email.toLowerCase(),
    candidateId: candidate.id,
  }, callback);
  const escapeEmailHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
  const publicPositionsSelect = `SELECT position.id, position.reference_code AS "referenceCode", position.title,
    position.department, school.school_name AS "schoolName", position.location,
    position.contract_type AS "contractType", position.employment_type AS "employmentType", position.openings,
    position.posted_at AS "postedAt", position.deadline, position.description, position.requirements
    FROM recruitment_positions position
    JOIN schools school ON school.id = position.school_id`;

  router.get('/positions', allowAuthenticationLookup, async (req, res) => {
    try {
      const search = String(req.query.search || '').trim().slice(0, 120);
      const reference = String(req.query.reference || '').trim().slice(0, 40);
      const contract = String(req.query.contract || '').trim();
      const employment = String(req.query.employment || '').trim();
      const params = [];
      let where = 'WHERE position.status = \'published\' AND position.deadline >= CURRENT_DATE AND school.status = \'active\'';
      if (search) {
        params.push(`%${search}%`);
        where += ` AND (position.title ILIKE ? OR position.department ILIKE ? OR position.description ILIKE ?)`;
        params.push(`%${search}%`, `%${search}%`);
      }
      if (reference) {
        params.push(reference);
        where += ` AND position.reference_code ILIKE ?`;
      }
      if (contract && contractTypes.has(contract)) {
        params.push(contract);
        where += ` AND position.contract_type = ?`;
      }
      if (employment && employmentTypes.has(employment)) {
        params.push(employment);
        where += ` AND position.employment_type = ?`;
      }
      const [positions] = await pool.query(`${publicPositionsSelect} ${where} ORDER BY position.posted_at DESC, position.id DESC`, params);
      return res.json({ positions });
    } catch (error) {
      console.error('GET /api/recruitment/positions failed:', error);
      return res.status(503).json({ error: 'Unable to load open recruitment positions.' });
    }
  });

  router.get('/manage/positions', requireAuth, roleAccess, async (req, res) => {
    try {
      const [positions] = await pool.query(`SELECT position.id, position.reference_code AS "referenceCode",
        position.title, position.department, school.school_name AS "schoolName", position.location, position.contract_type AS "contractType",
        position.employment_type AS "employmentType", position.openings, position.posted_at AS "postedAt",
        position.deadline, position.description, position.requirements, position.status,
        position.exam_duration_minutes AS "examDurationMinutes",
        COUNT(application.id)::INTEGER AS "applicationCount"
        FROM recruitment_positions position
        JOIN schools school ON school.id = position.school_id
        LEFT JOIN recruitment_applications application ON application.position_id = position.id
        GROUP BY position.id, school.school_name ORDER BY position.created_at DESC, position.id DESC`);
      return res.json({ positions });
    } catch (error) {
      console.error('GET /api/recruitment/manage/positions failed:', error);
      return res.status(503).json({ error: 'Unable to load recruitment positions.' });
    }
  });

  router.post('/manage/positions', requireAuth, roleAccess, async (req, res) => {
    const error = validatePosition(req.body || {});
    if (error) return res.status(400).json({ error });
    try {
      let schoolId = getEffectiveSchoolId(req.user);
      if (schoolId == null) {
        const [schools] = await pool.query("SELECT id FROM schools WHERE school_code = 'DEFAULT' LIMIT 1");
        schoolId = Number(schools[0]?.id);
      }
      if (!Number.isInteger(schoolId) || schoolId < 1) return res.status(409).json({ error: 'Assign this account to a school before posting recruitment positions.' });
      const values = mapPositionValues(req.body);
      const [result] = await pool.query(`INSERT INTO recruitment_positions (
        school_id, reference_code, title, department, location, contract_type, employment_type,
        openings, deadline, description, requirements, status, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        schoolId,
        ...values.slice(0, 10),
        req.body.status,
        req.user.sub,
      ]);
      return res.status(201).json({ id: result.insertId, message: 'Recruitment position created.' });
    } catch (requestError) {
      if (requestError.code === '23505') return res.status(409).json({ error: 'That recruitment reference is already in use at this school.' });
      console.error('POST /api/recruitment/manage/positions failed:', requestError);
      return res.status(503).json({ error: 'Unable to create the recruitment position.' });
    }
  });

  router.patch('/manage/positions/:id', requireAuth, roleAccess, async (req, res) => {
    const positionId = Number(req.params.id);
    if (!Number.isSafeInteger(positionId) || positionId < 1) return res.status(400).json({ error: 'A valid position ID is required.' });
    const error = validatePosition(req.body || {});
    if (error) return res.status(400).json({ error });
    try {
      const values = mapPositionValues(req.body);
      const [result] = await pool.query(`UPDATE recruitment_positions SET
        reference_code = ?, title = ?, department = ?, location = ?, contract_type = ?,
        employment_type = ?, openings = ?, deadline = ?, description = ?, requirements = ?,
        status = ?, updated_at = NOW()
        WHERE id = ?`, [...values, positionId]);
      if (!result.affectedRows) return res.status(404).json({ error: 'Recruitment position not found.' });
      return res.json({ message: 'Recruitment position updated.' });
    } catch (requestError) {
      if (requestError.code === '23505') return res.status(409).json({ error: 'That recruitment reference is already in use at this school.' });
      console.error('PATCH /api/recruitment/manage/positions/:id failed:', requestError);
      return res.status(503).json({ error: 'Unable to update the recruitment position.' });
    }
  });

  router.get('/manage/applications', requireAuth, roleAccess, async (_req, res) => {
    try {
      const [applications] = await pool.query(`SELECT application.id, application.school_id AS "schoolId",
        application.applicant_name AS "applicantName", application.national_id AS "nationalId",
        application.email, application.phone, application.gender,
        application.marital_status AS "maritalStatus", application.province, application.district,
        application.sector, application.cell, application.village,
        application.has_social_media AS "hasSocialMedia", application.cover_letter AS "coverLetter",
        application.status, application.submitted_at AS "submittedAt",
        application.position_id AS "positionId", position.title AS "positionTitle",
        position.reference_code AS "referenceCode", school.school_name AS "schoolName",
        (application.resume_path IS NOT NULL) AS "hasResume",
        (application.passport_photo_path IS NOT NULL) AS "hasPassportPhoto",
        (application.social_media_document_path IS NOT NULL) AS "hasSocialMediaDocument",
        (application.social_media_links_path IS NOT NULL) AS "hasSocialMediaLinks"
        FROM recruitment_applications application
        JOIN recruitment_positions position ON position.id = application.position_id
        JOIN schools school ON school.id = application.school_id
        ORDER BY application.submitted_at DESC`);
      return res.json({ applications });
    } catch (error) {
      console.error('GET recruitment candidate applications failed:', error);
      return res.status(503).json({ error: 'Unable to load candidate applications.' });
    }
  });

  router.get('/manage/test-questions', requireAuth, roleAccess, async (req, res) => {
    const positionId = Number(req.query.positionId);
    if (!Number.isSafeInteger(positionId) || positionId < 1) return res.status(400).json({ error: 'Select a recruitment position.' });
    try {
      const [questions] = await pool.query(`SELECT question.id, question.position_id AS "positionId",
        question.question_text AS "questionText", question.question_type AS "questionType",
        question.options, question.points, question.correct_option_index AS "correctOptionIndex",
        question.created_at AS "createdAt"
        FROM recruitment_test_questions question
        JOIN recruitment_positions position ON position.id = question.position_id
        WHERE position.id = ? ORDER BY question.created_at, question.id`, [positionId]);
      return res.json({ questions });
    } catch (error) {
      console.error('GET recruitment job test questions failed:', error);
      return res.status(503).json({ error: 'Unable to load job test questions.' });
    }
  });

  router.patch('/manage/positions/:id/exam-settings', requireAuth, roleAccess, async (req, res) => {
    const positionId = Number(req.params.id);
    const durationMinutes = Number(req.body?.durationMinutes);
    if (!Number.isSafeInteger(positionId) || positionId < 1
      || !Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 180) {
      return res.status(400).json({ error: 'Exam duration must be between 5 and 180 minutes.' });
    }
    try {
      const [result] = await pool.query(
        'UPDATE recruitment_positions SET exam_duration_minutes = ?, updated_at = NOW() WHERE id = ?',
        [durationMinutes, positionId],
      );
      if (!result.affectedRows) return res.status(404).json({ error: 'Recruitment position not found.' });
      return res.json({ message: 'Exam duration updated.', durationMinutes });
    } catch (error) {
      console.error('PATCH recruitment exam settings failed:', error);
      return res.status(503).json({ error: 'Unable to update exam settings.' });
    }
  });

  router.post('/manage/positions/:id/test-questions', requireAuth, roleAccess, async (req, res) => {
    const positionId = Number(req.params.id);
    const questionText = typeof req.body?.questionText === 'string' ? req.body.questionText.trim() : '';
    const questionType = req.body?.questionType;
    const options = req.body?.options;
    const correctOptionIndex = req.body?.correctOptionIndex == null || req.body?.correctOptionIndex === ''
      ? null
      : Number(req.body.correctOptionIndex);
    const points = Number(req.body?.points);
    if (!Number.isSafeInteger(positionId) || positionId < 1
      || !questionText || questionText.length > 4000
      || !['written', 'multiple_choice'].includes(questionType)
      || !Number.isFinite(points) || points <= 0 || points > 1000
      || (questionType === 'multiple_choice' && (!Array.isArray(options) || options.length < 2 || options.length > 8
        || options.some((option) => typeof option !== 'string' || !option.trim() || option.length > 300)
        || !Number.isInteger(correctOptionIndex) || correctOptionIndex < 0 || correctOptionIndex >= options.length))
      || (questionType === 'written' && correctOptionIndex !== null)) {
      return res.status(400).json({ error: 'Enter a question and valid points; multiple-choice questions need 2 to 8 options and one correct answer.' });
    }
    try {
      const [positions] = await pool.query('SELECT id, school_id AS "schoolId" FROM recruitment_positions WHERE id = ? LIMIT 1', [positionId]);
      if (!positions.length) return res.status(404).json({ error: 'Recruitment position not found.' });
      const [result] = await pool.query(`INSERT INTO recruitment_test_questions (
        position_id, school_id, question_text, question_type, options, points, correct_option_index
      ) VALUES (?, ?, ?, ?, ?::JSONB, ?, ?)`, [
        positionId,
        positions[0].schoolId,
        questionText,
        questionType,
        JSON.stringify(questionType === 'multiple_choice' ? options.map((option) => option.trim()) : []),
        points,
        correctOptionIndex,
      ]);
      return res.status(201).json({ id: result.insertId, message: 'Job test question added.' });
    } catch (error) {
      console.error('POST recruitment job test question failed:', error);
      return res.status(503).json({ error: 'Unable to save the job test question.' });
    }
  });

  router.delete('/manage/test-questions/:id', requireAuth, roleAccess, async (req, res) => {
    const questionId = Number(req.params.id);
    if (!Number.isSafeInteger(questionId) || questionId < 1) return res.status(400).json({ error: 'A valid question is required.' });
    try {
      const [result] = await pool.query('DELETE FROM recruitment_test_questions WHERE id = ?', [questionId]);
      if (!result.affectedRows) return res.status(404).json({ error: 'Job test question not found.' });
      return res.json({ message: 'Job test question deleted.' });
    } catch (error) {
      console.error('DELETE recruitment job test question failed:', error);
      return res.status(503).json({ error: 'Unable to delete the job test question.' });
    }
  });

  router.patch('/manage/test-questions/:id/answer-key', requireAuth, roleAccess, async (req, res) => {
    const questionId = Number(req.params.id);
    const correctOptionIndex = Number(req.body?.correctOptionIndex);
    if (!Number.isSafeInteger(questionId) || questionId < 1
      || !Number.isInteger(correctOptionIndex) || correctOptionIndex < 0) {
      return res.status(400).json({ error: 'Choose a valid correct answer.' });
    }
    try {
      const [result] = await pool.query(`UPDATE recruitment_test_questions
        SET correct_option_index = ?
        WHERE id = ? AND question_type = 'multiple_choice'
          AND ? < jsonb_array_length(options)`, [correctOptionIndex, questionId, correctOptionIndex]);
      if (!result.affectedRows) return res.status(404).json({ error: 'Multiple-choice question or answer option not found.' });
      return res.json({ message: 'Correct answer saved.' });
    } catch (error) {
      console.error('PATCH recruitment test question answer key failed:', error);
      return res.status(503).json({ error: 'Unable to save the correct answer.' });
    }
  });

  router.get('/manage/exam-attempts', requireAuth, roleAccess, async (req, res) => {
    const positionId = req.query.positionId ? Number(req.query.positionId) : null;
    if (positionId !== null && (!Number.isSafeInteger(positionId) || positionId < 1)) {
      return res.status(400).json({ error: 'Select a valid recruitment position.' });
    }
    try {
      const values = positionId === null ? [] : [positionId];
      const where = positionId === null ? '' : 'WHERE attempt.position_id = ?';
      const [attempts] = await pool.query(`SELECT attempt.id, attempt.application_id AS "applicationId",
        attempt.position_id AS "positionId", attempt.attempt_number AS "attemptNumber",
        attempt.status,
        attempt.questions_snapshot AS questions, attempt.answer_data AS answers,
        attempt.auto_score AS "autoScore", attempt.written_questions_count AS "writtenQuestionsCount",
        attempt.manual_score_data AS "manualScores",
        attempt.started_at AS "startedAt", attempt.expires_at AS "expiresAt",
        attempt.submitted_at AS "submittedAt", attempt.recording_mime_type AS "recordingMimeType",
        attempt.recording_size AS "recordingSize", application.applicant_name AS "applicantName",
        application.email, position.title AS "positionTitle", position.reference_code AS "referenceCode"
        FROM recruitment_exam_attempts attempt
        JOIN recruitment_applications application ON application.id = attempt.application_id
        JOIN recruitment_positions position ON position.id = attempt.position_id
        ${where}
        ORDER BY attempt.started_at DESC LIMIT 250`, values);
      return res.json({ attempts });
    } catch (error) {
      console.error('GET recruitment exam attempts failed:', error);
      return res.status(503).json({ error: 'Unable to load examination attempts.' });
    }
  });

  router.get('/manage/exam-attempts/:id/recording', requireAuth, roleAccess, async (req, res) => {
    try {
      const [rows] = await pool.query(
        'SELECT recording_path AS "recordingPath", recording_mime_type AS "recordingMimeType" FROM recruitment_exam_attempts WHERE id = ? LIMIT 1',
        [req.params.id],
      );
      if (!rows.length || !rows[0].recordingPath) return res.status(404).json({ error: 'Exam recording not found.' });
      const recordingPath = path.resolve(examRecordingDirectory, path.basename(rows[0].recordingPath));
      if (!recordingPath.startsWith(`${path.resolve(examRecordingDirectory)}${path.sep}`) || !fs.existsSync(recordingPath)) {
        return res.status(404).json({ error: 'Exam recording is no longer available.' });
      }
      res.setHeader('Content-Type', rows[0].recordingMimeType || 'application/octet-stream');
      res.setHeader('Cache-Control', 'private, no-store');
      return res.sendFile(recordingPath);
    } catch (error) {
      console.error('GET recruitment exam recording failed:', error);
      return res.status(503).json({ error: 'Unable to load this exam recording.' });
    }
  });

  router.patch('/manage/exam-attempts/:id/grades', requireAuth, roleAccess, async (req, res) => {
    const attemptId = req.params.id;
    const manualScores = req.body?.manualScores;
    if (!isUuid(attemptId) || !manualScores || typeof manualScores !== 'object' || Array.isArray(manualScores)) {
      return res.status(400).json({ error: 'Provide valid written-question scores for this examination attempt.' });
    }
    try {
      const [attempts] = await pool.query(`SELECT questions_snapshot AS questions, status
        FROM recruitment_exam_attempts WHERE id = ? LIMIT 1`, [attemptId]);
      if (!attempts.length) return res.status(404).json({ error: 'Examination attempt not found.' });
      if (attempts[0].status !== 'submitted') return res.status(409).json({ error: 'Only submitted examinations can be graded.' });

      const writtenQuestions = (attempts[0].questions || []).filter((question) => question.questionType === 'written');
      const allowedIds = new Set(writtenQuestions.map((question) => String(question.id)));
      if (!Object.keys(manualScores).length || Object.keys(manualScores).some((id) => !allowedIds.has(id))) {
        return res.status(400).json({ error: 'Provide a score for at least one written question in this examination.' });
      }

      const cleanScores = {};
      for (const question of writtenQuestions) {
        if (!Object.hasOwn(manualScores, String(question.id))) continue;
        const rawScore = manualScores[String(question.id)];
        if ((typeof rawScore !== 'number' && typeof rawScore !== 'string') || String(rawScore).trim() === '') {
          return res.status(400).json({ error: `Enter a valid score for question ${question.id}.` });
        }
        const score = Number(rawScore);
        if (!Number.isFinite(score) || score < 0 || score > Number(question.points)) {
          return res.status(400).json({ error: `The score for question ${question.id} must be from 0 to ${question.points}.` });
        }
        cleanScores[String(question.id)] = Math.round(score * 100) / 100;
      }

      const [result, updatedRows] = await pool.query(`UPDATE recruitment_exam_attempts
        SET manual_score_data = manual_score_data || ?::JSONB
        WHERE id = ? AND status = 'submitted'
        RETURNING manual_score_data AS "manualScores"`, [JSON.stringify(cleanScores), attemptId]);
      if (!result.affectedRows || !updatedRows.length) return res.status(409).json({ error: 'This examination is no longer available for grading.' });
      const manualScore = Object.values(cleanScores).reduce((total, score) => total + score, 0);
      return res.json({ message: 'Written answer marks added successfully.', manualScores: updatedRows[0].manualScores, manualScore });
    } catch (error) {
      console.error('PATCH recruitment exam grades failed:', error);
      return res.status(503).json({ error: 'Unable to save written-question grades.' });
    }
  });

  router.get('/manage/claims', requireAuth, roleAccess, async (req, res) => {
    try {
      const schoolId = getEffectiveSchoolId(req.user);
      const [claims] = await pool.query(`SELECT claim.id, claim.case_number AS "caseNumber",
        claim.candidate_id AS "candidateId", claim.source_type AS "sourceType",
        claim.source_application_id AS "applicationId", claim.destination, claim.office,
        claim.post_reference_number AS "postReferenceNumber",
        claim.post_job_title AS "postJobTitle", claim.description, claim.status,
        claim.submitted_at AS "submittedAt", application.applicant_name AS "applicantName",
        application.email, application.position_id AS "positionId"
        FROM recruitment_candidate_claims claim
        LEFT JOIN recruitment_applications application ON application.id = claim.source_application_id
        WHERE (?::INTEGER IS NULL OR claim.school_id = ?)
        ORDER BY claim.submitted_at DESC LIMIT 250`, [schoolId, schoolId]);
      return res.json({ claims });
    } catch (error) {
      console.error('GET recruitment claims for review failed:', error);
      return res.status(503).json({ error: 'Unable to load recruitment claims.' });
    }
  });

  router.patch('/manage/claims/:id', requireAuth, roleAccess, async (req, res) => {
    const status = req.body?.status;
    if (!['under_review', 'approved', 'rejected', 'resolved'].includes(status)) {
      return res.status(400).json({ error: 'Choose a valid claim review status.' });
    }
    try {
      if (status === 'approved') {
        const [eligible] = await pool.query(`SELECT claim.id
          FROM recruitment_candidate_claims claim
          WHERE claim.id = ? AND claim.source_type = 'job_examination'
            AND claim.destination = 'examination_mark'
            AND EXISTS (
              SELECT 1 FROM recruitment_exam_attempts attempt
              WHERE attempt.application_id = claim.source_application_id
                AND attempt.candidate_id = claim.candidate_id
                AND attempt.status IN ('submitted', 'expired')
            )`, [req.params.id]);
        if (!eligible.length) return res.status(409).json({ error: 'Only claims about a completed examination can authorize a retake.' });
      }
      const [result] = await pool.query(
        'UPDATE recruitment_candidate_claims SET status = ?, updated_at = NOW() WHERE id = ? AND (?::INTEGER IS NULL OR school_id = ?)',
        [status, req.params.id, getEffectiveSchoolId(req.user), getEffectiveSchoolId(req.user)],
      );
      if (!result.affectedRows) return res.status(404).json({ error: 'Claim not found for this school.' });
      return res.json({ message: `Claim marked ${status}.` });
    } catch (error) {
      console.error('PATCH recruitment claim review failed:', error);
      return res.status(503).json({ error: 'Unable to update the claim.' });
    }
  });

  router.get('/manage/interviews', requireAuth, roleAccess, async (req, res) => {
    const positionId = req.query.positionId ? Number(req.query.positionId) : null;
    if (positionId !== null && (!Number.isSafeInteger(positionId) || positionId < 1)) return res.status(400).json({ error: 'Select a valid recruitment position.' });
    try {
      const [interviews] = await pool.query(`SELECT interview.id, interview.position_id AS "positionId",
        interview.application_id AS "applicationId", interview.scheduled_at AS "scheduledAt",
        interview.location, interview.meeting_url AS "meetingUrl", interview.video_question AS "videoQuestion",
        interview.recording_mime_type AS "recordingMimeType", interview.recording_submitted_at AS "recordingSubmittedAt",
        interview.notes, interview.status, interview.created_at AS "createdAt",
        application.applicant_name AS "applicantName", application.email,
        position.title AS "positionTitle", position.reference_code AS "referenceCode",
        school.school_name AS "schoolName"
        FROM recruitment_interviews interview
        JOIN recruitment_applications application ON application.id = interview.application_id
        JOIN recruitment_positions position ON position.id = interview.position_id
        JOIN schools school ON school.id = interview.school_id
        ${positionId ? 'WHERE interview.position_id = ?' : ''}
        ORDER BY interview.scheduled_at DESC`, positionId ? [positionId] : []);
      return res.json({ interviews });
    } catch (error) {
      console.error('GET recruitment interviews failed:', error);
      return res.status(503).json({ error: 'Unable to load interview schedules.' });
    }
  });

  router.post('/manage/interviews', requireAuth, roleAccess, async (req, res) => {
    const positionId = Number(req.body?.positionId);
    const applicationId = String(req.body?.applicationId || '');
    const scheduledAt = typeof req.body?.scheduledAt === 'string' ? req.body.scheduledAt : '';
    const location = typeof req.body?.location === 'string' ? req.body.location.trim() : '';
    const meetingUrl = typeof req.body?.meetingUrl === 'string' ? req.body.meetingUrl.trim() : '';
    const videoQuestion = typeof req.body?.videoQuestion === 'string' ? req.body.videoQuestion.trim() : '';
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
    const scheduledDate = new Date(scheduledAt);
    let validMeetingUrl = false;
    if (meetingUrl) {
      try {
        const parsedMeetingUrl = new URL(meetingUrl);
        validMeetingUrl = ['http:', 'https:'].includes(parsedMeetingUrl.protocol);
      } catch {
        validMeetingUrl = false;
      }
    }
    if (!Number.isSafeInteger(positionId) || positionId < 1
      || !/^[0-9a-f-]{36}$/i.test(applicationId)
      || !scheduledAt || !Number.isFinite(scheduledDate.getTime())
      || (!location && !meetingUrl) || location.length > 250
      || (meetingUrl && (!validMeetingUrl || meetingUrl.length > 1000))
      || !videoQuestion || videoQuestion.length > 4000 || notes.length > 4000) {
      return res.status(400).json({ error: 'Choose a candidate and valid interview date/time, provide a location or meeting link, and enter a video interview topic.' });
    }
    try {
      const [candidates] = await pool.query(`SELECT application.id, application.school_id AS "schoolId"
        FROM recruitment_applications application
        WHERE application.id = ? AND application.position_id = ? LIMIT 1`, [applicationId, positionId]);
      if (!candidates.length) return res.status(404).json({ error: 'The selected applicant does not belong to this position.' });
      const [result] = await pool.query(`INSERT INTO recruitment_interviews (
        position_id, application_id, school_id, scheduled_at, location, meeting_url, video_question, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        positionId, applicationId, candidates[0].schoolId, scheduledDate.toISOString(),
        location || '', meetingUrl || null, videoQuestion, notes || null, req.user.sub,
      ]);
      return res.status(201).json({ id: result.insertId, message: 'Interview scheduled.' });
    } catch (error) {
      console.error('POST recruitment interview failed:', error);
      return res.status(503).json({ error: 'Unable to schedule this interview.' });
    }
  });

  router.patch('/manage/interviews/:id', requireAuth, roleAccess, async (req, res) => {
    const interviewId = Number(req.params.id);
    const status = req.body?.status;
    if (!Number.isSafeInteger(interviewId) || interviewId < 1 || !['scheduled', 'completed', 'cancelled'].includes(status)) {
      return res.status(400).json({ error: 'Choose a valid interview and status.' });
    }
    try {
      const [result] = await pool.query('UPDATE recruitment_interviews SET status = ?, updated_at = NOW() WHERE id = ?', [status, interviewId]);
      if (!result.affectedRows) return res.status(404).json({ error: 'Interview not found.' });
      return res.json({ message: 'Interview status updated.' });
    } catch (error) {
      console.error('PATCH recruitment interview failed:', error);
      return res.status(503).json({ error: 'Unable to update interview status.' });
    }
  });

  router.get('/manage/interviews/:id/recording', requireAuth, roleAccess, async (req, res) => {
    try {
      const [rows] = await pool.query(
        'SELECT recording_path AS "recordingPath", recording_mime_type AS "recordingMimeType" FROM recruitment_interviews WHERE id = ? LIMIT 1',
        [req.params.id],
      );
      if (!rows.length || !rows[0].recordingPath) return res.status(404).json({ error: 'Interview recording not found.' });
      const recordingPath = path.resolve(interviewRecordingDirectory, path.basename(rows[0].recordingPath));
      if (!recordingPath.startsWith(`${path.resolve(interviewRecordingDirectory)}${path.sep}`) || !fs.existsSync(recordingPath)) {
        return res.status(404).json({ error: 'Interview recording is no longer available.' });
      }
      res.setHeader('Content-Type', rows[0].recordingMimeType || 'application/octet-stream');
      res.setHeader('Cache-Control', 'private, no-store');
      return res.sendFile(recordingPath);
    } catch (error) {
      console.error('GET recruitment interview recording failed:', error);
      return res.status(503).json({ error: 'Unable to load this interview recording.' });
    }
  });

  router.get('/manage/positions/:id/applications', requireAuth, roleAccess, async (req, res) => {
    const positionId = Number(req.params.id);
    if (!Number.isSafeInteger(positionId) || positionId < 1) return res.status(400).json({ error: 'A valid position ID is required.' });
    try {
      const [applications] = await pool.query(`SELECT id, applicant_name AS "applicantName", national_id AS "nationalId",
        email, phone, gender, marital_status AS "maritalStatus", province, district, sector, cell, village,
        has_social_media AS "hasSocialMedia", cover_letter AS "coverLetter", status, submitted_at AS "submittedAt",
        (resume_path IS NOT NULL) AS "hasResume", (passport_photo_path IS NOT NULL) AS "hasPassportPhoto",
        (social_media_document_path IS NOT NULL) AS "hasSocialMediaDocument",
        (social_media_links_path IS NOT NULL) AS "hasSocialMediaLinks"
        FROM recruitment_applications WHERE position_id = ? ORDER BY submitted_at DESC`, [positionId]);
      return res.json({ applications });
    } catch (error) {
      console.error('GET recruitment applications failed:', error);
      return res.status(503).json({ error: 'Unable to load applications for this position.' });
    }
  });

  router.patch('/manage/applications/:id', requireAuth, roleAccess, async (req, res) => {
    const applicationId = String(req.params.id || '');
    const status = String(req.body?.status || '');
    if (!/^[0-9a-f-]{36}$/i.test(applicationId) || !applicationStatuses.has(status)) {
      return res.status(400).json({ error: 'Choose a valid application and recruitment status.' });
    }
    try {
      const [[application]] = await pool.query(`SELECT application.applicant_name AS "applicantName",
        application.email, application.phone, application.tracking_code AS "trackingCode",
        application.status AS "previousStatus",
        position.title AS "positionTitle", school.school_name AS "schoolName"
        FROM recruitment_applications application
        JOIN recruitment_positions position ON position.id = application.position_id
        JOIN schools school ON school.id = application.school_id
        WHERE application.id = ? LIMIT 1`, [applicationId]);
      if (!application) return res.status(404).json({ error: 'Application not found.' });
      const [result] = await pool.query('UPDATE recruitment_applications SET status = ?, updated_at = NOW() WHERE id = ?', [status, applicationId]);
      if (!result.affectedRows) return res.status(404).json({ error: 'Application not found.' });
      if (application.previousStatus !== status && ['reviewing', 'reviewed', 'shortlisted', 'rejected', 'hired'].includes(status)) {
        const schoolName = application.schoolName || 'the school';
        const statusMessage = status === 'shortlisted'
          ? `Your application for ${application.positionTitle} at INONI - ${schoolName} has been reviewed and shortlisted. Please register or sign in to Candidate Login to follow the next steps.`
          : status === 'reviewed'
            ? `Your application for ${application.positionTitle} at INONI - ${schoolName} has been reviewed. Please register or sign in to Candidate Login to follow its progress.`
            : status === 'rejected'
              ? `Thank you for applying for ${application.positionTitle} at INONI - ${schoolName}. We regret to inform you that your application was not selected.`
              : status === 'hired'
                ? `Congratulations. You have been selected for ${application.positionTitle} at INONI - ${schoolName}. Please sign in to Candidate Login for the next steps.`
                : `Your application for ${application.positionTitle} at INONI - ${schoolName} is now under review. Please register or sign in to Candidate Login to follow its progress.`;
        const candidateUrl = new URL('/', String(frontendOrigin || 'http://localhost:5173').replace(/\/+$/, ''));
        candidateUrl.searchParams.set('public', 'recruitment');
        candidateUrl.searchParams.set('candidate', 'login');
        try {
          const emailSent = await sendEmail({
            to: application.email,
            subject: status === 'shortlisted'
              ? 'Your INONI application has been shortlisted'
              : status === 'hired'
                ? 'Congratulations - your INONI application was selected'
                : status === 'rejected'
                  ? 'Your INONI application update'
                  : 'Your INONI application is under review',
            text: `My dear ${application.applicantName},\n\n${statusMessage}\n\nTracking code: ${application.trackingCode}\nCandidate Login: ${candidateUrl.toString()}`,
            html: `<div style="font-family:Arial,sans-serif;max-width:600px;color:#17333d"><h2 style="color:#1d4ed8">Application status update</h2><p>My dear ${escapeEmailHtml(application.applicantName)},</p><p>${escapeEmailHtml(statusMessage)}</p><p><strong>Tracking code:</strong> ${escapeEmailHtml(application.trackingCode)}</p><p><a href="${escapeEmailHtml(candidateUrl.toString())}" style="display:inline-block;background:#1d4ed8;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Open Candidate Login</a></p></div>`,
          });
          if (!emailSent) console.error('[FKAMS recruitment email] Candidate status email was not sent; check SMTP configuration.');
        } catch (emailError) {
          console.error('[FKAMS recruitment email] Candidate status email delivery failed:', emailError);
        }
        if (application.phone && typeof sendWhatsAppNotification === 'function') {
          const whatsappResult = await sendWhatsAppNotification({
            to: application.phone,
            name: application.applicantName,
            message: `${statusMessage}\nSign in to Candidate Login with your email address for application follow-up details: ${candidateUrl.toString()}`,
          }).catch((whatsappError) => {
            console.error('[FKAMS recruitment WhatsApp] Candidate status message failed:', whatsappError);
            return null;
          });
          if (!whatsappResult?.sent) console.error('[FKAMS recruitment WhatsApp] Candidate status message was not delivered.');
        }
      }
      return res.json({ message: 'Application status updated.' });
    } catch (error) {
      console.error('PATCH recruitment application failed:', error);
      return res.status(503).json({ error: 'Unable to update the application status.' });
    }
  });

  router.get('/manage/applications/:id/files/:kind', requireAuth, roleAccess, async (req, res) => {
    const applicationId = String(req.params.id || '');
    if (!/^[0-9a-f-]{36}$/i.test(applicationId)) return res.status(400).json({ error: 'A valid application is required.' });
    const fileInfo = applicationFileColumns[req.params.kind];
    if (!fileInfo) return res.status(400).json({ error: 'Choose a valid application document.' });
    try {
      const [rows] = await pool.query(`SELECT ${fileInfo[0]} AS file_path FROM recruitment_applications WHERE id = ? AND ${fileInfo[0]} IS NOT NULL LIMIT 1`, [applicationId]);
      if (!rows.length) return res.status(404).json({ error: 'The requested document was not found.' });
      const filePath = path.resolve(resumeDirectory, path.basename(rows[0].file_path));
      if (!filePath.startsWith(`${path.resolve(resumeDirectory)}${path.sep}`)) return res.status(400).json({ error: 'Invalid document path.' });
      return res.download(filePath, `${fileInfo[1]}${path.extname(filePath)}`, (downloadError) => {
        if (!downloadError || res.headersSent) return;
        if (downloadError.code === 'ENOENT') return res.status(404).json({ error: 'The requested document is no longer available.' });
        console.error('GET recruitment application document download failed:', downloadError);
        return res.status(503).json({ error: 'Unable to download the requested document.' });
      });
    } catch (error) {
      console.error('GET recruitment application document failed:', error);
      return res.status(503).json({ error: 'Unable to download the requested document.' });
    }
  });

  router.post('/positions/:id/applications', allowAuthenticationLookup, receiveApplicationFiles, async (req, res) => {
    const positionId = Number(req.params.id);
    const applicantName = typeof req.body?.applicantName === 'string' ? req.body.applicantName.trim() : '';
    const nationalId = typeof req.body?.nationalId === 'string' ? req.body.nationalId.trim().toUpperCase() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const gender = typeof req.body?.gender === 'string' ? req.body.gender : '';
    const maritalStatus = typeof req.body?.maritalStatus === 'string' ? req.body.maritalStatus : '';
    const province = typeof req.body?.province === 'string' ? req.body.province.trim() : '';
    const district = typeof req.body?.district === 'string' ? req.body.district.trim() : '';
    const sector = typeof req.body?.sector === 'string' ? req.body.sector.trim() : '';
    const cell = typeof req.body?.cell === 'string' ? req.body.cell.trim() : '';
    const village = typeof req.body?.village === 'string' ? req.body.village.trim() : '';
    const hasSocialMedia = req.body?.hasSocialMedia === 'true';
    const coverLetter = typeof req.body?.coverLetter === 'string' ? req.body.coverLetter.trim() : '';
    const files = req.files || {};
    if (!Number.isSafeInteger(positionId) || positionId < 1
      || !applicantName || applicantName.length > 160
      || !/^(?:\d{16}|[A-Z0-9-]{6,24})$/.test(nationalId)
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 190
      || !/^\+?[0-9()\s.-]{7,40}$/.test(phone) || !/\d/.test(phone)
      || !['Female', 'Male', 'Other'].includes(gender)
      || !['Single', 'Married', 'Divorced', 'Widowed'].includes(maritalStatus)
      || !province || province.length > 80 || !district || district.length > 80
      || !sector || sector.length > 100 || !cell || cell.length > 100 || !village || village.length > 100
      || !['true', 'false'].includes(req.body?.hasSocialMedia)
      || coverLetter.length < 20 || coverLetter.length > 5000
      || !files.resume?.[0]) {
      await removeApplicationFiles(req);
      return res.status(400).json({ error: 'Complete all required personal and address details, provide a valid email, phone, ID/passport number and cover letter, and upload your CV.' });
    }
    try {
      const [positions] = await pool.query(`SELECT position.id, position.school_id AS "schoolId",
        position.title, school.school_name AS "schoolName", school.email AS "schoolEmail"
        FROM recruitment_positions position
        JOIN schools school ON school.id = position.school_id
        WHERE position.id = ? AND position.status = 'published' AND position.deadline >= CURRENT_DATE LIMIT 1`, [positionId]);
      if (!positions.length) {
        await removeApplicationFiles(req);
        return res.status(404).json({ error: 'This recruitment position is no longer accepting applications.' });
      }
      const [result, insertedRows] = await runWithSchoolContext({
        schoolId: Number(positions[0].schoolId),
        allowAuthLookup: true,
      }, () => pool.query(`INSERT INTO recruitment_applications (
          position_id, school_id, applicant_name, national_id, email, phone, gender, marital_status,
          province, district, sector, cell, village, has_social_media, cover_letter, resume_path,
          passport_photo_path, social_media_document_path, social_media_links_path
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, tracking_code AS "trackingCode"`, [
        positionId,
        positions[0].schoolId,
        applicantName,
        nationalId,
        email,
        phone,
        gender,
        maritalStatus,
        province,
        district,
        sector,
        cell,
        village,
        hasSocialMedia,
        coverLetter,
        files.resume?.[0] ? path.basename(files.resume[0].filename) : null,
        files.passportPhoto?.[0] ? path.basename(files.passportPhoto[0].filename) : null,
        files.socialMediaDocument?.[0] ? path.basename(files.socialMediaDocument[0].filename) : null,
        files.socialMediaLinks?.[0] ? path.basename(files.socialMediaLinks[0].filename) : null,
      ]));
      const trackingCode = insertedRows[0]?.trackingCode;
      let emailSent = false;
      let whatsappSent = false;
      try {
        const schoolName = positions[0].schoolName || 'the school';
        const schoolEmail = positions[0].schoolEmail || 'Not provided by the school';
        const origin = String(frontendOrigin || '').replace(/\/+$/, '');
        const trackingUrl = new URL('/', origin || 'http://localhost:5173');
        trackingUrl.searchParams.set('public', 'recruitment');
        if (trackingCode) trackingUrl.searchParams.set('trackingCode', trackingCode);
        const candidateLoginUrl = new URL('/', origin || 'http://localhost:5173');
        candidateLoginUrl.searchParams.set('public', 'recruitment');
        candidateLoginUrl.searchParams.set('candidate', 'login');
        candidateLoginUrl.searchParams.set('email', email);
        const subject = `Application received - ${positions[0].title}`;
        const text = `My dear ${applicantName},\n\nYour application for ${positions[0].title} at INONI - ${schoolName} has been received successfully.\n\nTracking code: ${trackingCode || 'Unavailable'}\nCheck your application status: ${trackingUrl.toString()}\nSign in to Candidate Login with the email address you used to apply to see your applications, examinations, and interviews: ${candidateLoginUrl.toString()}\nSchool email: ${schoolEmail}`;
        const html = `<div style="font-family:Arial,sans-serif;max-width:600px;color:#17333d"><h2 style="color:#1d4ed8">Application received</h2><p>My dear ${escapeEmailHtml(applicantName)},</p><p>Your application for <strong>${escapeEmailHtml(positions[0].title)}</strong> at <strong>INONI - ${escapeEmailHtml(schoolName)}</strong> has been received successfully.</p><div style="background:#eff6ff;border-radius:10px;padding:16px"><p><strong>Tracking code:</strong> ${escapeEmailHtml(trackingCode || 'Unavailable')}</p><p><strong>School email:</strong> ${escapeEmailHtml(schoolEmail)}</p></div><p><a href="${escapeEmailHtml(candidateLoginUrl.toString())}" style="display:inline-block;background:#1d4ed8;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Sign in to Candidate Login</a></p><p>Sign in using the email address you used to apply to see your applications, prepared examinations, and interview details.</p><p><a href="${escapeEmailHtml(trackingUrl.toString())}">Track this application with its tracking code</a></p></div>`;
        if (typeof sendEmail !== 'function') throw new Error('Recruitment confirmation email sender is not configured.');
        emailSent = Boolean(await sendEmail({ to: email, subject, text, html }));
        if (!emailSent) console.error('[FKAMS recruitment email] Confirmation email was not sent; check SMTP configuration.');
      } catch (emailError) {
        console.error('[FKAMS recruitment email] Confirmation email delivery failed:', emailError);
      }
      if (typeof sendWhatsAppNotification === 'function') {
        try {
          const whatsappResult = await sendWhatsAppNotification({
            to: phone,
            name: applicantName,
            message: `Your application for ${positions[0].title} at INONI - ${positions[0].schoolName || 'the school'} has been received. Sign in to Candidate Login with your email address for application links and next steps.`,
          });
          whatsappSent = Boolean(whatsappResult?.sent);
        } catch (whatsappError) {
          console.error('[FKAMS recruitment WhatsApp] Application confirmation failed:', whatsappError);
        }
      }
      return res.status(201).json({
        id: result.insertId,
        trackingCode,
        emailSent,
        whatsappSent,
        message: 'Application submitted successfully.',
      });
    } catch (error) {
      await removeApplicationFiles(req);
      if (error.code === '23505') return res.status(409).json({ error: 'You have already applied for this position with that email address.' });
      console.error('POST recruitment application failed:', error);
      return res.status(503).json({ error: 'Unable to submit your application.' });
    }
  });

  router.post('/track', allowAuthenticationLookup, async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const trackingCode = String(req.body?.trackingCode || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^[0-9a-f-]{36}$/i.test(trackingCode)) {
      return res.status(400).json({ error: 'Enter the email and tracking code from your application confirmation.' });
    }
    try {
      const [rows] = await pool.query(`SELECT application.applicant_name AS "applicantName",
        position.reference_code AS "referenceCode", position.title AS "positionTitle",
        school.school_name AS "schoolName", application.status,
        application.submitted_at AS "submittedAt"
        FROM recruitment_applications application
        JOIN recruitment_positions position ON position.id = application.position_id
        JOIN schools school ON school.id = application.school_id
        WHERE LOWER(application.email) = ? AND application.tracking_code = ? LIMIT 1`, [email, trackingCode]);
      if (!rows.length) return res.status(404).json({ error: 'No application matched that email and tracking code.' });
      return res.json({
        application: {
          ...rows[0],
          canUseCandidateLogin: ['reviewing', 'reviewed', 'shortlisted'].includes(rows[0].status),
        },
      });
    } catch (error) {
      console.error('POST recruitment application track failed:', error);
      return res.status(503).json({ error: 'Unable to look up the application.' });
    }
  });

  const loadCandidateApplications = async (email) => {
    const [applications] = await pool.query(`SELECT application.id,
      application.school_id AS "schoolId",
      position.id AS "positionId",
      position.title AS "positionTitle", position.reference_code AS "referenceCode",
      school.school_name AS "schoolName", application.status,
      application.submitted_at AS "submittedAt"
      FROM recruitment_applications application
      JOIN recruitment_positions position ON position.id = application.position_id
      JOIN schools school ON school.id = application.school_id
      WHERE LOWER(application.email) = ?
      ORDER BY application.submitted_at DESC`, [email]);
    return applications;
  };

  router.get('/candidate/applications', allowAuthenticationLookup, requireCandidate, async (req, res) => {
    try {
      const applications = await withCandidateLookup(req.candidate, () => loadCandidateApplications(req.candidate.email.toLowerCase()));
      return res.json({ applications });
    } catch (error) {
      console.error('GET recruitment candidate applications failed:', error);
      return res.status(503).json({ error: 'Unable to load your recruitment dashboard.' });
    }
  });

  router.get('/candidate/examinations', allowAuthenticationLookup, requireCandidate, async (req, res) => {
    try {
      const examinations = await withCandidateLookup(req.candidate, async () => {
        const [rows] = await pool.query(`SELECT application.id AS "applicationId",
          application.status AS "applicationStatus",
          position.id AS "positionId", position.title AS "positionTitle",
          position.reference_code AS "referenceCode", school.school_name AS "schoolName",
          question.id AS "questionId", question.question_text AS "questionText",
          question.question_type AS "questionType", question.options,
          question.points, question.created_at AS "questionCreatedAt"
          FROM recruitment_applications application
          JOIN recruitment_positions position ON position.id = application.position_id
          JOIN schools school ON school.id = application.school_id
          JOIN recruitment_test_questions question
            ON question.position_id = position.id AND question.school_id = application.school_id
          WHERE LOWER(application.email) = ?
          ORDER BY application.submitted_at DESC, question.created_at, question.id`,
        [req.candidate.email.toLowerCase()]);
        const grouped = new Map();
        rows.forEach((row) => {
          const key = `${row.applicationId}:${row.positionId}`;
          if (!grouped.has(key)) grouped.set(key, {
            applicationId: row.applicationId,
            applicationStatus: row.applicationStatus,
            positionId: row.positionId,
            positionTitle: row.positionTitle,
            referenceCode: row.referenceCode,
            schoolName: row.schoolName,
            questions: [],
          });
          grouped.get(key).questions.push({
            id: row.questionId,
            questionText: row.questionText,
            questionType: row.questionType,
            options: row.options || [],
            points: Number(row.points),
          });
        });
        return [...grouped.values()];
      });
      return res.json({ examinations });
    } catch (error) {
      console.error('GET recruitment candidate examinations failed:', error);
      return res.status(503).json({ error: 'Unable to load your recruitment examinations.' });
    }
  });

  router.get('/candidate/examinations/:applicationId/attempt', allowAuthenticationLookup, requireCandidate, async (req, res) => {
    if (!isUuid(req.params.applicationId)) return res.status(400).json({ error: 'A valid application ID is required.' });
    try {
      const [applications] = await withCandidateLookup(req.candidate, () => pool.query(`SELECT application.id,
        application.position_id AS "positionId", application.school_id AS "schoolId",
        position.exam_duration_minutes AS "durationMinutes", NOW() AS "serverNow"
        FROM recruitment_applications application
        JOIN recruitment_positions position ON position.id = application.position_id
        WHERE application.id = ? AND LOWER(application.email) = ? LIMIT 1`, [
        req.params.applicationId, req.candidate.email.toLowerCase(),
      ]));
      if (!applications.length) return res.status(404).json({ error: 'Application not found in your candidate account.' });
      const application = applications[0];
      let [attempts] = await withCandidateLookup(req.candidate, () => pool.query(`SELECT id,
        attempt_number AS "attemptNumber", status, started_at AS "startedAt",
        expires_at AS "expiresAt", submitted_at AS "submittedAt",
        expires_at <= NOW() AS expired, auto_score AS "autoScore",
        written_questions_count AS "writtenQuestionsCount",
        manual_score_data AS "manualScores",
        questions_snapshot AS questions, answer_data AS answers
        FROM recruitment_exam_attempts WHERE application_id = ?
        ORDER BY attempt_number DESC LIMIT 1`, [application.id]));
      if (attempts[0]?.status === 'in_progress' && attempts[0].expired) {
        await withCandidateLookup(req.candidate, () => pool.query(
          "UPDATE recruitment_exam_attempts SET status = 'expired', submitted_at = NOW() WHERE id = ? AND status = 'in_progress'",
          [attempts[0].id],
        ));
        [attempts] = await withCandidateLookup(req.candidate, () => pool.query(`SELECT id,
          attempt_number AS "attemptNumber", status, started_at AS "startedAt",
          expires_at AS "expiresAt", submitted_at AS "submittedAt",
          auto_score AS "autoScore", written_questions_count AS "writtenQuestionsCount",
          manual_score_data AS "manualScores",
          questions_snapshot AS questions, answer_data AS answers
          FROM recruitment_exam_attempts WHERE application_id = ?
          ORDER BY attempt_number DESC LIMIT 1`, [application.id]));
      }
      const [claims] = await withCandidateLookup(req.candidate, () => pool.query(`SELECT id
        FROM recruitment_candidate_claims
        WHERE candidate_id = ? AND source_application_id = ?
          AND destination = 'examination_mark' AND status = 'approved'
          AND id NOT IN (SELECT retake_claim_id FROM recruitment_exam_attempts WHERE retake_claim_id IS NOT NULL)
        LIMIT 1`, [req.candidate.id, application.id]));
      return res.json({
        attempt: attempts[0] ? {
          ...attempts[0],
          questions: (attempts[0].questions || []).map(({ correctOptionIndex: _key, ...question }) => question),
          autoScore: attempts[0].status === 'submitted' ? Number(attempts[0].autoScore) : null,
          manualScores: attempts[0].status === 'submitted' ? attempts[0].manualScores || {} : {},
          totalPoints: (attempts[0].questions || []).reduce((total, question) => total + Number(question.points || 0), 0),
        } : null,
        durationMinutes: Number(application.durationMinutes),
        serverNow: application.serverNow,
        retakeApproved: claims.length > 0,
      });
    } catch (error) {
      console.error('GET candidate exam attempt failed:', error);
      return res.status(503).json({ error: 'Unable to load your examination status.' });
    }
  });

  router.post('/candidate/examinations/:applicationId/start', allowAuthenticationLookup, requireCandidate, async (req, res) => {
    if (!isUuid(req.params.applicationId)) return res.status(400).json({ error: 'A valid application ID is required.' });
    try {
      const application = await withCandidateLookup(req.candidate, async () => {
        const [rows] = await pool.query(`SELECT application.id, application.position_id AS "positionId",
          application.school_id AS "schoolId", position.exam_duration_minutes AS "durationMinutes"
          FROM recruitment_applications application
          JOIN recruitment_positions position ON position.id = application.position_id
          WHERE application.id = ? AND LOWER(application.email) = ?
            AND position.status = 'published'
            AND application.status NOT IN ('rejected', 'hired')
          LIMIT 1`, [req.params.applicationId, req.candidate.email.toLowerCase()]);
        return rows[0] || null;
      });
      if (!application) return res.status(404).json({ error: 'An active application for this examination was not found.' });
      const [questions] = await withCandidateLookup(req.candidate, () => pool.query(`SELECT id,
        question_text AS "questionText", question_type AS "questionType", options, points,
        correct_option_index AS "correctOptionIndex"
        FROM recruitment_test_questions
        WHERE position_id = ? AND school_id = ?
        ORDER BY created_at, id`, [application.positionId, application.schoolId]));
      if (questions.some((question) => question.questionType === 'multiple_choice' && question.correctOptionIndex == null)) {
        return res.status(409).json({ error: 'Recruitment staff must select the correct answer for every multiple-choice question before this examination can start. Ask staff to finish setting up the answer key, then refresh the examination page.' });
      }
      return await withCandidateLookup(req.candidate, async () => {
        const [existing] = await pool.query(
          `SELECT id, attempt_number AS "attemptNumber", status, expires_at AS "expiresAt",
            expires_at > NOW() AS active, NOW() AS "serverNow",
            questions_snapshot AS questions, answer_data AS answers
           FROM recruitment_exam_attempts WHERE application_id = ?
           ORDER BY attempt_number DESC LIMIT 1`,
          [application.id],
        );
        if (existing[0]?.status === 'in_progress' && existing[0].active) {
          return res.json({ attempt: {
            ...existing[0],
            questions: (existing[0].questions || []).map(({ correctOptionIndex: _key, ...question }) => question),
          }, serverNow: existing[0].serverNow });
        }
        if (existing[0]?.status === 'in_progress') {
          await pool.query("UPDATE recruitment_exam_attempts SET status = 'expired', submitted_at = NOW() WHERE id = ? AND status = 'in_progress'", [existing[0].id]);
        }
        if (!questions.length) return res.status(409).json({ error: 'This position does not have an examination ready yet.' });
        let retakeClaimId = null;
        if (existing.length) {
          const [claims] = await pool.query(`SELECT claim.id FROM recruitment_candidate_claims claim
            WHERE claim.candidate_id = ? AND claim.source_application_id = ?
              AND claim.destination = 'examination_mark' AND claim.status = 'approved'
              AND NOT EXISTS (SELECT 1 FROM recruitment_exam_attempts attempt WHERE attempt.retake_claim_id = claim.id)
            ORDER BY claim.submitted_at LIMIT 1`, [req.candidate.id, application.id]);
          if (!claims.length) return res.status(409).json({ error: 'This examination has already been attempted. Submit a claim and wait for staff approval before requesting another attempt.' });
          retakeClaimId = claims[0].id;
        }
        const snapshot = questions.map((question) => ({
          id: question.id,
          questionText: question.questionText,
          questionType: question.questionType,
          options: question.options || [],
          points: Number(question.points),
          correctOptionIndex: question.correctOptionIndex == null ? null : Number(question.correctOptionIndex),
        }));
        const attemptNumber = existing.length ? Number(existing[0].attemptNumber || 1) + 1 : 1;
        const [result, inserted] = await pool.query(`INSERT INTO recruitment_exam_attempts (
          application_id, position_id, school_id, candidate_id, attempt_number,
          retake_claim_id, questions_snapshot, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?::JSONB, NOW() + (? * INTERVAL '1 minute'))
        RETURNING id, expires_at AS "expiresAt", NOW() AS "serverNow"`, [
          application.id, application.positionId, application.schoolId, req.candidate.id,
          attemptNumber, retakeClaimId, JSON.stringify(snapshot), Number(application.durationMinutes),
        ]);
        const attempt = {
          id: result.insertId,
          attemptNumber,
          status: 'in_progress',
          startedAt: inserted[0].serverNow,
          expiresAt: inserted[0].expiresAt,
          answers: {},
          questions: snapshot.map(({ correctOptionIndex: _key, ...question }) => question),
        };
        return res.status(201).json({ attempt, serverNow: inserted[0].serverNow });
      });
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'An examination attempt is already active or this approved retake was already used.' });
      console.error('POST candidate exam attempt start failed:', error);
      return res.status(503).json({ error: 'Unable to start the examination.' });
    }
  });

  router.put('/candidate/examinations/:applicationId/answers', allowAuthenticationLookup, requireCandidate, async (req, res) => {
    if (!isUuid(req.params.applicationId) || !isUuid(req.body?.attemptId)) {
      return res.status(400).json({ error: 'A valid application and attempt ID are required.' });
    }
    const answers = req.body?.answers;
    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
      return res.status(400).json({ error: 'Exam answers must be sent as an object.' });
    }
    if (Buffer.byteLength(JSON.stringify(answers), 'utf8') > 750 * 1024) {
      return res.status(413).json({ error: 'The combined written answers exceed the 750 KB limit.' });
    }
    try {
      const [attempts] = await withCandidateLookup(req.candidate, () => pool.query(`SELECT attempt.id,
        attempt.questions_snapshot AS questions
        FROM recruitment_exam_attempts attempt
        JOIN recruitment_applications application ON application.id = attempt.application_id
        WHERE attempt.id = ? AND attempt.application_id = ? AND attempt.candidate_id = ?
          AND LOWER(application.email) = ?
        LIMIT 1`, [
        req.body?.attemptId, req.params.applicationId, req.candidate.id,
        req.candidate.email.toLowerCase(),
      ]));
      if (!attempts.length) return res.status(404).json({ error: 'The active examination attempt was not found.' });
      const questions = attempts[0].questions;
      const allowedIds = new Set(questions.map((question) => String(question.id)));
      if (Object.keys(answers).some((id) => !allowedIds.has(id))) {
        return res.status(400).json({ error: 'The submitted answers do not match this examination.' });
      }
      for (const question of questions) {
        const answer = answers[String(question.id)];
        if (answer == null || answer === '') continue;
        if (question.questionType === 'multiple_choice') {
          const optionIndex = Number(answer);
          if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= question.options.length) {
            return res.status(400).json({ error: 'Choose a valid multiple-choice option.' });
          }
        } else if (typeof answer !== 'string' || answer.length > 10000) {
          return res.status(400).json({ error: 'Written answers must be 10,000 characters or fewer.' });
        }
      }
      const [result] = await withCandidateLookup(req.candidate, () => pool.query(`UPDATE recruitment_exam_attempts
        SET answer_data = ?::JSONB
        WHERE id = ? AND status = 'in_progress' AND expires_at > NOW()`, [
        JSON.stringify(answers), attempts[0].id,
      ]));
      if (!result.affectedRows) return res.status(409).json({ error: 'The examination deadline passed or this attempt is closed.' });
      return res.json({ message: 'Answers saved.' });
    } catch (error) {
      console.error('PUT candidate exam answers failed:', error);
      return res.status(503).json({ error: 'Unable to save your exam answers.' });
    }
  });

  router.post('/candidate/examinations/:applicationId/submit', allowAuthenticationLookup, requireCandidate, receiveExamRecording, async (req, res) => {
    const recording = req.file;
    const removeRecording = () => recording?.path ? fs.promises.rm(recording.path, { force: true }) : Promise.resolve();
    let answers;
    try {
      answers = JSON.parse(req.body?.answers || '{}');
    } catch {
      await removeRecording();
      return res.status(400).json({ error: 'Exam answers must be valid JSON.' });
    }
    if (!recording || !answers || typeof answers !== 'object' || Array.isArray(answers)) {
      await removeRecording();
      return res.status(400).json({ error: 'Submit your answers and the required exam camera recording.' });
    }
    if (!isUuid(req.params.applicationId) || !isUuid(req.body?.attemptId)) {
      await removeRecording();
      return res.status(400).json({ error: 'A valid application and attempt ID are required.' });
    }
    if (Buffer.byteLength(JSON.stringify(answers), 'utf8') > 750 * 1024) {
      await removeRecording();
      return res.status(413).json({ error: 'The combined written answers exceed the 750 KB limit.' });
    }

    try {
      const recordingFile = await fs.promises.open(recording.path, 'r');
      const signature = Buffer.alloc(12);
      try {
        await recordingFile.read(signature, 0, signature.length, 0);
      } finally {
        await recordingFile.close();
      }
      const mimeType = recording.mimetype.split(';')[0];
      const validContainer = mimeType === 'video/webm'
        ? signature.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
        : signature.toString('ascii', 4, 8) === 'ftyp';
      if (!validContainer) {
        await removeRecording();
        return res.status(400).json({ error: 'The uploaded recording is not a valid WebM or MP4 video.' });
      }
      const [attempts] = await withCandidateLookup(req.candidate, () => pool.query(`SELECT attempt.id,
        attempt.questions_snapshot AS questions, attempt.expires_at AS "expiresAt",
        attempt.status, attempt.application_id AS "applicationId"
        FROM recruitment_exam_attempts attempt
        JOIN recruitment_applications application ON application.id = attempt.application_id
        WHERE attempt.id = ? AND attempt.application_id = ?
          AND attempt.candidate_id = ? AND LOWER(application.email) = ? LIMIT 1`, [
        req.body?.attemptId, req.params.applicationId, req.candidate.id,
        req.candidate.email.toLowerCase(),
      ]));
      if (!attempts.length) {
        await removeRecording();
        return res.status(404).json({ error: 'The active examination attempt was not found.' });
      }
      const attempt = attempts[0];
      if (attempt.status !== 'in_progress') {
        await removeRecording();
        return res.status(409).json({ error: 'This examination attempt has already been submitted.' });
      }
      if (Date.now() > new Date(attempt.expiresAt).getTime() + 30000) {
        await removeRecording();
        await withCandidateLookup(req.candidate, () => pool.query(`UPDATE recruitment_exam_attempts
          SET status = 'expired', submitted_at = NOW() WHERE id = ? AND status = 'in_progress'`, [attempt.id]));
        return res.status(409).json({ error: 'The examination time has expired. This attempt is now closed.' });
      }
      const questions = attempt.questions;
      const allowedIds = new Set(questions.map((question) => String(question.id)));
      if (Object.keys(answers).some((id) => !allowedIds.has(id))) {
        await removeRecording();
        return res.status(400).json({ error: 'The submitted answers do not match this examination.' });
      }
      let autoScore = 0;
      let writtenQuestionsCount = 0;
      const cleanAnswers = {};
      for (const question of questions) {
        const answer = answers[String(question.id)];
        if (question.questionType === 'multiple_choice') {
          if (answer == null || answer === '') continue;
          const optionIndex = Number(answer);
          if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= question.options.length) {
            await removeRecording();
            return res.status(400).json({ error: 'Choose a valid option for each multiple-choice answer.' });
          }
          cleanAnswers[String(question.id)] = optionIndex;
          if (question.correctOptionIndex != null && optionIndex === Number(question.correctOptionIndex)) autoScore += Number(question.points);
        } else {
          if (answer == null || answer === '') {
            cleanAnswers[String(question.id)] = '';
            writtenQuestionsCount += 1;
            continue;
          }
          if (typeof answer !== 'string' || answer.length > 10000) {
            await removeRecording();
            return res.status(400).json({ error: 'Written answers must be 10,000 characters or fewer.' });
          }
          cleanAnswers[String(question.id)] = answer.trim();
          writtenQuestionsCount += 1;
        }
      }
      const [result] = await withCandidateLookup(req.candidate, () => pool.query(`UPDATE recruitment_exam_attempts
        SET answer_data = ?::JSONB, auto_score = ?, written_questions_count = ?,
          recording_path = ?, recording_mime_type = ?, recording_size = ?,
          status = 'submitted', submitted_at = NOW()
        WHERE id = ? AND status = 'in_progress' AND expires_at >= NOW() - INTERVAL '30 seconds'`, [
        JSON.stringify(cleanAnswers), autoScore, writtenQuestionsCount,
        recording.filename, mimeType, recording.size, attempt.id,
      ]));
      if (!result.affectedRows) {
        await removeRecording();
        return res.status(409).json({ error: 'The examination deadline passed or the attempt was already submitted.' });
      }
      const totalPoints = questions.reduce((total, question) => total + Number(question.points || 0), 0);
      return res.json({
        message: 'Examination submitted successfully.',
        writtenQuestionsCount,
        autoScore,
        totalPoints,
        manualScores: {},
      });
    } catch (error) {
      await removeRecording();
      console.error('POST candidate exam attempt submit failed:', error);
      return res.status(503).json({ error: 'Unable to submit your examination. Please try again before the timer expires.' });
    }
  });

  router.post('/candidate/examinations/:applicationId/expire', allowAuthenticationLookup, requireCandidate, async (req, res) => {
    if (!isUuid(req.params.applicationId)) return res.status(400).json({ error: 'A valid application ID is required.' });
    try {
      const [result] = await withCandidateLookup(req.candidate, () => pool.query(`UPDATE recruitment_exam_attempts attempt
        SET status = 'expired', submitted_at = NOW()
        FROM recruitment_applications application
        WHERE attempt.application_id = application.id
          AND attempt.application_id = ? AND attempt.candidate_id = ?
          AND LOWER(application.email) = ?
          AND attempt.status = 'in_progress' AND attempt.expires_at <= NOW()`, [
        req.params.applicationId, req.candidate.id, req.candidate.email.toLowerCase(),
      ]));
      if (!result.affectedRows) return res.status(409).json({ error: 'The examination has not expired or is already closed.' });
      return res.json({ message: 'The examination deadline passed and this attempt is closed.' });
    } catch (error) {
      console.error('POST candidate exam expiry failed:', error);
      return res.status(503).json({ error: 'Unable to close the expired examination attempt.' });
    }
  });

  router.get('/candidate/interviews', allowAuthenticationLookup, requireCandidate, async (req, res) => {
    try {
      const [interviews] = await withCandidateLookup(req.candidate, () => pool.query(`SELECT interview.id,
        interview.application_id AS "applicationId", interview.scheduled_at AS "scheduledAt",
        interview.location, interview.meeting_url AS "meetingUrl", interview.video_question AS "videoQuestion",
        interview.recording_submitted_at AS "recordingSubmittedAt",
        interview.notes, interview.status,
        position.title AS "positionTitle", position.reference_code AS "referenceCode",
        school.school_name AS "schoolName"
        FROM recruitment_interviews interview
        JOIN recruitment_applications application ON application.id = interview.application_id
        JOIN recruitment_positions position ON position.id = interview.position_id
        JOIN schools school ON school.id = interview.school_id
        WHERE LOWER(application.email) = ?
        ORDER BY interview.scheduled_at DESC`,
      [req.candidate.email.toLowerCase()]));
      return res.json({ interviews });
    } catch (error) {
      console.error('GET recruitment candidate interviews failed:', error);
      return res.status(503).json({ error: 'Unable to load your interview schedule.' });
    }
  });

  router.post('/candidate/interviews/:id/recording', allowAuthenticationLookup, requireCandidate, receiveInterviewRecording, async (req, res) => {
    const recording = req.file;
    const removeRecording = () => recording?.path ? fs.promises.rm(recording.path, { force: true }) : Promise.resolve();
    if (!recording || !/^\d+$/.test(req.params.id)) {
      await removeRecording();
      return res.status(400).json({ error: 'Select a valid interview and provide a WebM or MP4 video recording.' });
    }
    try {
      const recordingFile = await fs.promises.open(recording.path, 'r');
      const signature = Buffer.alloc(12);
      try {
        await recordingFile.read(signature, 0, signature.length, 0);
      } finally {
        await recordingFile.close();
      }
      const mimeType = recording.mimetype.split(';')[0];
      const validContainer = mimeType === 'video/webm'
        ? signature.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
        : signature.toString('ascii', 4, 8) === 'ftyp';
      if (!validContainer) {
        await removeRecording();
        return res.status(400).json({ error: 'The uploaded recording is not a valid WebM or MP4 video.' });
      }
      const [interviews] = await withCandidateLookup(req.candidate, () => pool.query(`SELECT interview.id, interview.status,
        interview.application_id AS "applicationId"
        FROM recruitment_interviews interview
        JOIN recruitment_applications application ON application.id = interview.application_id
        WHERE interview.id = ? AND LOWER(application.email) = ? LIMIT 1`, [
        req.params.id, req.candidate.email.toLowerCase(),
      ]));
      if (!interviews.length) {
        await removeRecording();
        return res.status(404).json({ error: 'The interview was not found for your candidate account.' });
      }
      if (interviews[0].status !== 'scheduled') {
        await removeRecording();
        return res.status(409).json({ error: 'This interview is no longer accepting video responses.' });
      }
      const [result] = await withCandidateLookup(req.candidate, () => pool.query(`UPDATE recruitment_interviews
        SET recording_path = ?, recording_mime_type = ?, recording_size = ?, recording_submitted_at = NOW(), updated_at = NOW()
        WHERE id = ? AND status = 'scheduled' AND recording_path IS NULL`, [
        recording.filename, mimeType, recording.size, interviews[0].id,
      ]));
      if (!result.affectedRows) {
        await removeRecording();
        return res.status(409).json({ error: 'A video response has already been submitted for this interview.' });
      }
      return res.json({ message: 'Your interview video response was submitted successfully.', recordingSubmittedAt: new Date().toISOString() });
    } catch (error) {
      await removeRecording();
      console.error('POST candidate interview recording failed:', error);
      return res.status(503).json({ error: 'Unable to submit your interview video response.' });
    }
  });

  router.get('/candidate/claims', allowAuthenticationLookup, requireCandidate, async (req, res) => {
    try {
      const [claims] = await withCandidateLookup(req.candidate, () => pool.query(`SELECT id, case_number AS "caseNumber",
        source_type AS "sourceType", destination, office,
        post_reference_number AS "postReferenceNumber", post_job_title AS "postJobTitle",
        description, attachments, status, submitted_at AS "submittedAt"
        FROM recruitment_candidate_claims
        WHERE candidate_id = ?
        ORDER BY submitted_at DESC`, [req.candidate.id]));
      return res.json({ claims });
    } catch (error) {
      console.error('GET recruitment candidate claims failed:', error);
      return res.status(503).json({ error: 'Unable to load your claims.' });
    }
  });

  router.post('/candidate/claims', allowAuthenticationLookup, requireCandidate, receiveClaimFiles, async (req, res) => {
    const destination = typeof req.body?.destination === 'string' ? req.body.destination.trim() : '';
    const office = typeof req.body?.office === 'string' ? req.body.office.trim() : '';
    const sourceType = typeof req.body?.sourceType === 'string' ? req.body.sourceType.trim() : '';
    const sourceApplicationId = typeof req.body?.sourceRecordId === 'string' ? req.body.sourceRecordId.trim() : '';
    const postReferenceNumber = typeof req.body?.postReferenceNumber === 'string' ? req.body.postReferenceNumber.trim() : '';
    const postJobTitle = typeof req.body?.postJobTitle === 'string' ? req.body.postJobTitle.trim() : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    const files = req.files || [];
    const removeFiles = () => Promise.all(files.map((file) => fs.promises.rm(file.path, { force: true })));

    if (!['application_decision', 'examination_mark', 'other'].includes(destination)
      || !office || office.length > 180
      || !['job_application', 'job_examination'].includes(sourceType)
      || (destination === 'application_decision' && sourceType !== 'job_application')
      || (destination === 'examination_mark' && sourceType !== 'job_examination')
      || (sourceApplicationId && !/^[0-9a-f-]{36}$/i.test(sourceApplicationId))
      || postReferenceNumber.length > 80
      || postJobTitle.length > 180
      || description.length < 10 || description.length > 10000) {
      await removeFiles();
      return res.status(400).json({ error: 'Complete the claim destination, office, source, record details and a description of at least 10 characters.' });
    }
    try {
      let linkedApplication = null;
      if (sourceApplicationId) {
        const [applications] = await pool.query(`SELECT application.id,
          application.school_id AS "schoolId",
          position.reference_code AS "referenceCode", position.title AS "positionTitle"
          FROM recruitment_applications application
          JOIN recruitment_positions position ON position.id = application.position_id
          WHERE application.id = ?
            AND LOWER(application.email) = ?
          LIMIT 1`, [sourceApplicationId, req.candidate.email.toLowerCase()]);
        if (!applications.length) {
          await removeFiles();
          return res.status(404).json({ error: 'The selected application record could not be found in your account.' });
        }
        linkedApplication = applications[0];
      }
      if (sourceType === 'job_examination' && !linkedApplication) {
        await removeFiles();
        return res.status(400).json({ error: 'Select the application connected to the examination claim.' });
      }
      if (sourceType === 'job_examination') {
        await withCandidateLookup(req.candidate, () => pool.query(`UPDATE recruitment_exam_attempts
          SET status = 'expired', submitted_at = NOW()
          WHERE application_id = ? AND candidate_id = ?
            AND status = 'in_progress' AND expires_at <= NOW()`, [linkedApplication.id, req.candidate.id]));
        const [completedAttempts] = await withCandidateLookup(req.candidate, () => pool.query(`SELECT id
          FROM recruitment_exam_attempts
          WHERE application_id = ? AND candidate_id = ? AND status IN ('submitted', 'expired')
          LIMIT 1`, [linkedApplication.id, req.candidate.id]));
        if (!completedAttempts.length) {
          await removeFiles();
          return res.status(409).json({ error: 'An examination claim can be filed only after an examination attempt is closed.' });
        }
      }
      const finalReference = linkedApplication?.referenceCode || postReferenceNumber;
      const finalTitle = linkedApplication?.positionTitle || postJobTitle;
      if (!finalReference || !finalTitle) {
        await removeFiles();
        return res.status(400).json({ error: 'Enter the reference number and job title for the record in your claim.' });
      }
      const caseNumber = `CLM-${crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
      const attachments = files.map((file) => ({
        id: file.filename,
        originalName: path.basename(file.originalname).slice(0, 180),
        mimeType: file.mimetype,
        size: file.size,
      }));
      const [result] = await withCandidateLookup(req.candidate, () => pool.query(`INSERT INTO recruitment_candidate_claims (
        case_number, candidate_id, school_id, source_type, source_application_id, destination,
        office, post_reference_number, post_job_title, description, attachments
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::JSONB)`, [
        caseNumber,
        req.candidate.id,
        linkedApplication?.schoolId || null,
        sourceType,
        linkedApplication?.id || null,
        destination,
        office,
        finalReference,
        finalTitle,
        description,
        JSON.stringify(attachments),
      ]));
      return res.status(201).json({
        claim: {
          id: result.insertId,
          caseNumber,
          sourceType,
          destination,
          office,
          postReferenceNumber: finalReference,
          postJobTitle: finalTitle,
          description,
          attachments,
          status: 'submitted',
          submittedAt: new Date().toISOString(),
        },
      });
    } catch (error) {
      await removeFiles();
      console.error('POST recruitment candidate claim failed:', error);
      return res.status(503).json({ error: 'Unable to submit your claim. Please try again.' });
    }
  });

  router.get('/candidate/claims/:id/attachments/:attachmentId', allowAuthenticationLookup, requireCandidate, async (req, res) => {
    try {
      const [claims] = await withCandidateLookup(req.candidate, () => pool.query('SELECT attachments FROM recruitment_candidate_claims WHERE id = ? AND candidate_id = ? LIMIT 1', [req.params.id, req.candidate.id]));
      if (!claims.length) return res.status(404).json({ error: 'Claim not found.' });
      const attachment = (claims[0].attachments || []).find((file) => file.id === req.params.attachmentId);
      if (!attachment || path.basename(attachment.id) !== attachment.id) return res.status(404).json({ error: 'Supporting document not found.' });
      const attachmentPath = path.join(claimDirectory, attachment.id);
      if (!fs.existsSync(attachmentPath)) return res.status(404).json({ error: 'Supporting document is no longer available.' });
      return res.download(attachmentPath, attachment.originalName);
    } catch (error) {
      console.error('GET recruitment candidate claim attachment failed:', error);
      return res.status(503).json({ error: 'Unable to download the supporting document.' });
    }
  });

  router.post('/candidate/register', allowAuthenticationLookup, async (req, res) => {
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const nationalId = typeof req.body?.nationalId === 'string' ? req.body.nationalId.trim().toUpperCase() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const phoneInput = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const phone = phoneInput.replace(/\D/g, '');
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!fullName || fullName.length > 160
      || !/^(?:\d{16}|[A-Z0-9-]{6,24})$/.test(nationalId)
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 190
      || !/^\+?[0-9()\s.-]{7,40}$/.test(phoneInput) || phone.length < 7 || phone.length > 20
      || password.length > 200 || !isStrongCandidatePassword(password)) {
      return res.status(400).json({ error: 'Enter your full name, valid ID or passport, phone, email, and a strong password with at least 8 characters and three character types.' });
    }
    try {
      if (!jwtSecret) return res.status(503).json({ error: 'Candidate registration is not configured.' });
      const passwordHash = await bcrypt.hash(password, 12);
      const [result] = await pool.query(`INSERT INTO recruitment_candidate_accounts (email, phone, national_id, full_name, password_hash)
        VALUES (?, ?, ?, ?, ?)`, [email, phone, nationalId, fullName, passwordHash]);
      const candidate = { id: result.insertId, email, fullName, phone, nationalId };
      const authToken = createCandidateToken(candidate);
      const candidateUrl = new URL('/', String(frontendOrigin || 'http://localhost:5173').replace(/\/+$/, ''));
      candidateUrl.searchParams.set('public', 'recruitment');
      candidateUrl.searchParams.set('candidate', 'login');
      const logoPath = path.join(__dirname, '..', 'frontend', 'public', 'inoni-logo.png');
      const safeUrl = escapeEmailHtml(candidateUrl.toString());
      const safeName = escapeEmailHtml(fullName);
      const subject = 'Welcome to INONI E-Recruitment';
      const text = `Dear ${fullName},\n\nYour INONI E-Recruitment candidate account has been registered successfully. Sign in to your Candidate Login portal to see your applications and recruitment updates:\n${candidateUrl.toString()}\n\nThank you,\nINONI Education System`;
      const html = `<div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;color:#17333d"><div style="padding:20px 0;border-bottom:3px solid #1455a5">${fs.existsSync(logoPath) ? '<img src="cid:inoni-logo" alt="INONI Education System" style="display:block;max-width:240px;max-height:80px;object-fit:contain">' : '<strong style="font-size:24px;color:#1455a5">INONI Education System</strong>'}</div><h2 style="color:#1455a5">Candidate registration successful</h2><p>Dear ${safeName},</p><p>Your candidate account has been registered successfully on the <strong>INONI E-Recruitment System</strong>.</p><p>Sign in to your Candidate Login portal to view your applications and get more information about recruitment updates.</p><p style="margin:28px 0"><a href="${safeUrl}" style="display:inline-block;background:#1455a5;color:#fff;padding:13px 22px;border-radius:9px;text-decoration:none;font-weight:bold">Sign in to Candidate Login</a></p><p>If the button does not open, copy and paste this link into your browser:<br><a href="${safeUrl}" style="color:#1455a5">${safeUrl}</a></p><p>Thank you,<br><strong>INONI Education System</strong></p></div>`;
      let emailSent = false;
      try {
        const emailResult = await sendEmail({
          to: email,
          subject,
          text,
          html,
          attachments: fs.existsSync(logoPath) ? [{ filename: 'inoni-logo.png', path: logoPath, cid: 'inoni-logo' }] : [],
        });
        emailSent = Boolean(emailResult);
        if (!emailSent) console.error('[FKAMS recruitment email] Candidate registration confirmation was not sent; check SMTP configuration.');
      } catch (emailError) {
        console.error('[FKAMS recruitment email] Candidate registration confirmation failed:', emailError);
      }
      let whatsappSent = false;
      if (typeof sendWhatsAppNotification === 'function') {
        try {
          const whatsappResult = await sendWhatsAppNotification({
            to: phone,
            name: fullName,
            message: `Your INONI E-Recruitment candidate account is registered. Sign in with your email address to view your applications and recruitment updates: ${candidateUrl.toString()}`,
          });
          whatsappSent = Boolean(whatsappResult?.sent);
        } catch (whatsappError) {
          console.error('[FKAMS recruitment WhatsApp] Candidate registration confirmation failed:', whatsappError);
        }
      }
      return res.status(201).json({
        candidate: {
          id: candidate.id,
          fullName,
          email,
          phone,
          nationalId,
        },
        authToken,
        emailSent,
        whatsappSent,
        message: 'Candidate account created successfully.',
      });
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'A candidate account already exists for this email or ID. Please sign in instead.' });
      console.error('POST recruitment candidate registration failed:', error);
      return res.status(503).json({ error: 'Unable to create the candidate account.' });
    }
  });

  router.post('/candidate/login', allowAuthenticationLookup, async (req, res) => {
    const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!identifier || identifier.length > 190 || password.length < 8 || password.length > 200) {
      return res.status(400).json({ error: 'Enter your candidate email or phone number and password.' });
    }
    const now = Date.now();
    const phoneIdentifier = identifier.includes('@') ? '' : identifier.replace(/\D/g, '');
    const attemptKey = identifier.includes('@') ? identifier : phoneIdentifier;
    const attempt = candidateLoginAttempts.get(attemptKey) || { count: 0, resetAt: now + 15 * 60 * 1000 };
    if (now > attempt.resetAt) {
      attempt.count = 0;
      attempt.resetAt = now + 15 * 60 * 1000;
    }
    if (attempt.count >= 10) return res.status(429).json({ error: 'Too many candidate login attempts. Try again later.' });
    try {
      const [accounts] = await pool.query(`SELECT id, email, national_id AS "nationalId",
        full_name AS "fullName", password_hash AS "passwordHash"
        FROM recruitment_candidate_accounts
        WHERE LOWER(email) = ? OR phone = ? LIMIT 2`, [identifier, phoneIdentifier]);
      if (accounts.length !== 1 || !(await bcrypt.compare(password, accounts[0].passwordHash))) {
        attempt.count += 1;
        candidateLoginAttempts.set(attemptKey, attempt);
        return res.status(401).json({ error: 'Candidate account or password was not recognized.' });
      }
      candidateLoginAttempts.delete(attemptKey);
      return res.json({
        authToken: createCandidateToken({
          ...accounts[0],
          nationalId: accounts[0].nationalId,
        }),
        candidate: {
          id: accounts[0].id,
          fullName: accounts[0].fullName,
          email: accounts[0].email,
        },
        message: 'Signed in successfully.',
      });
    } catch (error) {
      console.error('POST recruitment candidate login failed:', error);
      return res.status(503).json({ error: 'Unable to sign in to Candidate Login.' });
    }
  });

  router.post('/candidate/reset-password', allowAuthenticationLookup, async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const nationalId = typeof req.body?.nationalIdReset === 'string' ? req.body.nationalIdReset.trim().toUpperCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 190
      || !/^(?:\d{16}|[A-Z0-9-]{6,24})$/.test(nationalId)
      || password.length > 200 || !isStrongCandidatePassword(password)) {
      return res.status(400).json({ error: 'Enter your registered email and ID/passport, and choose a strong password with at least 8 characters and three character types.' });
    }
    try {
      const passwordHash = await bcrypt.hash(password, 12);
      const [result] = await pool.query(`UPDATE recruitment_candidate_accounts SET password_hash = ?, updated_at = NOW()
        WHERE LOWER(email) = ? AND national_id = ?`, [passwordHash, email, nationalId]);
      if (!result.affectedRows) return res.status(404).json({ error: 'No candidate account exists for this email.' });
      return res.json({ message: 'Candidate password updated. You can now sign in.' });
    } catch (error) {
      console.error('POST recruitment candidate password reset failed:', error);
      return res.status(503).json({ error: 'Unable to reset the candidate password.' });
    }
  });

  const cleanupExamRecordings = async () => {
    await runWithSchoolContext({ platformAdmin: true }, async () => {
      const [expiredRecordings] = await pool.query(`SELECT attempt.id, attempt.recording_path AS "recordingPath"
        FROM recruitment_exam_attempts attempt
        JOIN recruitment_positions position ON position.id = attempt.position_id
        WHERE attempt.recording_path IS NOT NULL
          AND (position.status = 'closed' OR position.deadline < CURRENT_DATE)`);
      for (const { id, recordingPath } of expiredRecordings) {
        const safePath = path.resolve(examRecordingDirectory, path.basename(recordingPath));
        if (!safePath.startsWith(`${path.resolve(examRecordingDirectory)}${path.sep}`)) {
          console.error('Refusing to remove an exam recording outside the private recording directory.');
          continue;
        }
        await fs.promises.rm(safePath, { force: true });
        await pool.query(`UPDATE recruitment_exam_attempts
          SET recording_path = NULL, recording_mime_type = NULL, recording_size = NULL
          WHERE id = ? AND recording_path = ?`, [id, recordingPath]);
      }
    });
  };
  const examRecordingCleanupTimer = setInterval(() => {
    cleanupExamRecordings().catch((error) => console.error('Recruitment exam recording cleanup failed:', error));
  }, 60 * 60 * 1000);
  examRecordingCleanupTimer.unref();
  setImmediate(() => {
    cleanupExamRecordings().catch((error) => console.error('Recruitment exam recording cleanup failed:', error));
  });

  return router;
}

module.exports = { createRecruitmentRouter };
