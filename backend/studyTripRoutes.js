const express = require('express');
const fs = require('node:fs');

const MANAGER_ROLES = ['admin', 'school_admin', 'school_director', 'dos'];

function positiveInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function uploadedFiles(files = {}) {
  return Object.values(files).flat().filter(Boolean);
}

function removeUploadedFiles(files = {}) {
  uploadedFiles(files).forEach((file) => fs.rmSync(file.path, { force: true }));
}

function withUpload(upload, fields) {
  const middleware = upload.fields(fields);
  return (req, res, next) => middleware(req, res, (error) => {
    if (error) removeUploadedFiles(req.files);
    next(error);
  });
}

function mediaUrl(file) {
  return file ? `/uploads/${file.filename}` : null;
}

function createStudyTripRouter({ pool, requireAuth, authorize, upload, runWithSchoolContext }) {
  const router = express.Router();

  router.use(requireAuth, (req, res, next) => {
    const schoolId = positiveInteger(req.user.schoolId ?? req.user.school_id);
    if (!schoolId) return next();
    return runWithSchoolContext({
      schoolId,
      userId: positiveInteger(req.user.sub),
      authenticated: true,
      platformAdmin: false,
    }, next);
  });

  router.get('/classes', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = positiveInteger(req.user.schoolId ?? req.user.school_id);
    if (!schoolId) return res.status(403).json({ error: 'Assign this account to a school to manage study trips.' });
    const [classes] = await pool.query(`
      SELECT DISTINCT class_name AS name
      FROM students
      WHERE school_id = ? AND status = 'active' AND NULLIF(TRIM(class_name), '') IS NOT NULL
      ORDER BY class_name`, [schoolId]);
    res.json({ classes });
  });

  router.get('/students', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = positiveInteger(req.user.schoolId ?? req.user.school_id);
    const className = String(req.query.className || '').trim();
    if (!schoolId) return res.status(403).json({ error: 'Assign this account to a school to manage study trips.' });
    if (!className || className.length > 100) return res.status(400).json({ error: 'Choose a valid class.' });
    const [students] = await pool.query(`
      SELECT id, full_name AS fullName, admission_number AS admissionNumber
      FROM students
      WHERE school_id = ? AND class_name = ? AND status = 'active'
      ORDER BY full_name`, [schoolId, className]);
    res.json({ students });
  });

  router.get('/', authorize(...MANAGER_ROLES, 'parent'), async (req, res) => {
    const schoolId = positiveInteger(req.user.schoolId ?? req.user.school_id);
    if (!schoolId) return res.status(403).json({ error: 'Assign this account to a school to view study trips.' });
    const [trips] = await pool.query(`
      SELECT t.id, t.title, t.location, t.starts_at AS startsAt, t.description,
        t.image_url AS imageUrl, t.video_url AS videoUrl, t.trip_cost AS tripCost,
        t.class_name AS className, t.created_at AS createdAt,
        u.full_name AS createdBy
      FROM study_trips t
      JOIN users u ON u.id = t.created_by
      WHERE t.school_id = ?
      ORDER BY t.starts_at DESC, t.id DESC`, [schoolId]);
    if (!trips.length) return res.json({ trips: [] });

    const tripIds = trips.map((trip) => trip.id);
    const participantParams = [schoolId, tripIds];
    let participantParentFilter = '';
    if (req.user.role === 'parent') {
      participantParentFilter = ' AND EXISTS (SELECT 1 FROM parent_students ps WHERE ps.school_id = tp.school_id AND ps.student_id = tp.student_id AND ps.parent_id = ?)';
      participantParams.push(req.user.sub);
    }
    const [comments, participants, evidence, images] = await Promise.all([
      pool.query(`
        SELECT c.id, c.trip_id AS tripId, c.comment, c.created_at AS createdAt,
          p.full_name AS parentName
        FROM study_trip_comments c
        JOIN users p ON p.id = c.parent_id
        WHERE c.school_id = ? AND c.trip_id IN (?)
        ORDER BY c.created_at, c.id`, [schoolId, tripIds]),
      pool.query(`
        SELECT tp.trip_id AS tripId, s.id AS studentId, s.full_name AS studentName,
          s.admission_number AS admissionNumber, s.class_name AS className
        FROM study_trip_participants tp
        JOIN students s ON s.id = tp.student_id AND s.school_id = tp.school_id
        WHERE tp.school_id = ? AND tp.trip_id IN (?)${participantParentFilter}
        ORDER BY s.full_name`, participantParams),
      pool.query(`
        SELECT id, trip_id AS tripId, title, description, video_url AS videoUrl,
          created_at AS createdAt
        FROM study_trip_evidence
        WHERE school_id = ? AND trip_id IN (?)
        ORDER BY created_at DESC, id DESC`, [schoolId, tripIds]),
      pool.query(`
        SELECT image_url AS imageUrl, evidence_id AS evidenceId
        FROM study_trip_evidence_images
        WHERE school_id = ? AND evidence_id IN (
          SELECT id FROM study_trip_evidence WHERE school_id = ? AND trip_id IN (?)
        )
        ORDER BY position, id`, [schoolId, schoolId, tripIds]),
    ]);
    const [commentRows] = comments;
    const [participantRows] = participants;
    const [evidenceRows] = evidence;
    const [imageRows] = images;
    const commentsByTrip = new Map();
    const participantsByTrip = new Map();
    const evidenceByTrip = new Map();
    const imagesByEvidence = new Map();
    for (const comment of commentRows) {
      const list = commentsByTrip.get(comment.tripId) || [];
      list.push(comment);
      commentsByTrip.set(comment.tripId, list);
    }
    for (const participant of participantRows) {
      const list = participantsByTrip.get(participant.tripId) || [];
      list.push(participant);
      participantsByTrip.set(participant.tripId, list);
    }
    for (const image of imageRows) {
      const list = imagesByEvidence.get(image.evidenceId) || [];
      list.push(image.imageUrl);
      imagesByEvidence.set(image.evidenceId, list);
    }
    for (const item of evidenceRows) {
      item.images = imagesByEvidence.get(item.id) || [];
      const list = evidenceByTrip.get(item.tripId) || [];
      list.push(item);
      evidenceByTrip.set(item.tripId, list);
    }
    res.json({
      trips: trips.map((trip) => ({
        ...trip,
        comments: commentsByTrip.get(trip.id) || [],
        participants: participantsByTrip.get(trip.id) || [],
        evidence: evidenceByTrip.get(trip.id) || [],
      })),
    });
  });

  router.post('/', authorize(...MANAGER_ROLES), withUpload(upload, [
    { name: 'image', maxCount: 1 },
    { name: 'video', maxCount: 1 },
  ]), async (req, res) => {
    const schoolId = positiveInteger(req.user.schoolId ?? req.user.school_id);
    const files = req.files || {};
    const title = String(req.body?.title || '').trim();
    const location = String(req.body?.location || '').trim();
    const startsAt = String(req.body?.startsAt || '').trim();
    const description = String(req.body?.description || '').trim();
    const className = String(req.body?.className || '').trim();
    const tripCost = Number(req.body?.tripCost);
    if (!schoolId) {
      removeUploadedFiles(files);
      return res.status(403).json({ error: 'Assign this account to a school to create a trip.' });
    }
    if (!title || title.length > 180 || !location || location.length > 240
      || !description || description.length > 10000 || !className || className.length > 100
      || !Number.isFinite(Date.parse(startsAt)) || !Number.isFinite(tripCost) || tripCost < 0) {
      removeUploadedFiles(files);
      return res.status(400).json({ error: 'Enter the trip title, location, valid date/time, description, class, and a non-negative cost.' });
    }
    if (files.image?.[0] && !files.image[0].mimetype.startsWith('image/')) {
      removeUploadedFiles(files);
      return res.status(400).json({ error: 'The trip cover upload must be an image.' });
    }
    if (files.video?.[0] && !files.video[0].mimetype.startsWith('video/')) {
      removeUploadedFiles(files);
      return res.status(400).json({ error: 'The trip cover upload must be a video.' });
    }
    try {
      const [matchingClasses] = await pool.query(`
        SELECT 1 FROM students
        WHERE school_id = ? AND class_name = ? AND status = 'active'
        LIMIT 1`, [schoolId, className]);
      if (!matchingClasses.length) {
        removeUploadedFiles(files);
        return res.status(400).json({ error: 'Choose a class that has active students in this school.' });
      }
      const [result] = await pool.query(`
        INSERT INTO study_trips
          (school_id, title, location, starts_at, description, image_url, video_url, trip_cost, class_name, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        RETURNING id`,
      [schoolId, title, location, startsAt, description, mediaUrl(files.image?.[0]),
        mediaUrl(files.video?.[0]), tripCost, className, req.user.sub]);
      res.status(201).json({ id: result.insertId, message: 'Study trip published for parents.' });
    } catch (error) {
      removeUploadedFiles(files);
      throw error;
    }
  });

  router.post('/:tripId/comments', authorize('parent'), async (req, res) => {
    const schoolId = positiveInteger(req.user.schoolId ?? req.user.school_id);
    const tripId = positiveInteger(req.params.tripId);
    const comment = String(req.body?.comment || '').trim();
    if (!schoolId) return res.status(403).json({ error: 'Assign this account to a school to comment on a trip.' });
    if (!tripId || !comment || comment.length > 2000) {
      return res.status(400).json({ error: 'Write a comment of 1 to 2,000 characters.' });
    }
    const [trips] = await pool.query(
      'SELECT id FROM study_trips WHERE id = ? AND school_id = ? LIMIT 1',
      [tripId, schoolId],
    );
    if (!trips.length) return res.status(404).json({ error: 'Study trip not found.' });
    const [children] = await pool.query(
      'SELECT student_id FROM parent_students WHERE parent_id = ? AND school_id = ? LIMIT 1',
      [req.user.sub, schoolId],
    );
    if (!children.length) return res.status(403).json({ error: 'A linked student is required to comment on school trips.' });
    await pool.query(`
      INSERT INTO study_trip_comments (school_id, trip_id, parent_id, comment)
      VALUES (?, ?, ?, ?)
      RETURNING id`, [schoolId, tripId, req.user.sub, comment]);
    res.status(201).json({ message: 'Your comment was shared with the school.' });
  });

  router.put('/:tripId/participants', authorize(...MANAGER_ROLES), async (req, res) => {
    const schoolId = positiveInteger(req.user.schoolId ?? req.user.school_id);
    const tripId = positiveInteger(req.params.tripId);
    const studentIds = Array.isArray(req.body?.studentIds)
      ? [...new Set(req.body.studentIds.map(positiveInteger).filter(Boolean))]
      : [];
    if (!schoolId) return res.status(403).json({ error: 'Assign this account to a school to select trip participants.' });
    if (!tripId || !studentIds.length || studentIds.length > 500) {
      return res.status(400).json({ error: 'Select at least one student for this trip.' });
    }
    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [[trip]] = await connection.query(
        "SELECT id, class_name AS className, starts_at::date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Kigali')::date AS selectionOpen FROM study_trips WHERE id = ? AND school_id = ? FOR UPDATE",
        [tripId, schoolId],
      );
      if (!trip) {
        await connection.rollback();
        return res.status(404).json({ error: 'Study trip not found.' });
      }
      if (!trip.selectionOpen) {
        await connection.rollback();
        return res.status(409).json({ error: 'Participants can only be changed on or before the trip date.' });
      }
      const [students] = await connection.query(`
        SELECT id FROM students
        WHERE school_id = ? AND class_name = ? AND status = 'active' AND id IN (?)
        FOR UPDATE`, [schoolId, trip.className, studentIds]);
      if (students.length !== studentIds.length) {
        await connection.rollback();
        return res.status(400).json({ error: 'Every selected student must be active and belong to this trip’s class.' });
      }
      await connection.query(
        'DELETE FROM study_trip_participants WHERE school_id = ? AND trip_id = ?',
        [schoolId, tripId],
      );
      for (const studentId of studentIds) {
        await connection.query(`
          INSERT INTO study_trip_participants (school_id, trip_id, student_id, added_by)
          VALUES (?, ?, ?, ?)
          RETURNING student_id`, [schoolId, tripId, studentId, req.user.sub]);
      }
      await connection.commit();
      res.json({ message: `${studentIds.length} student(s) selected for this study trip.` });
    } catch (error) {
      if (connection) await connection.rollback();
      throw error;
    } finally {
      connection?.release();
    }
  });

  router.post('/:tripId/evidence', authorize(...MANAGER_ROLES), withUpload(upload, [
    { name: 'images', maxCount: 10 },
    { name: 'video', maxCount: 1 },
  ]), async (req, res) => {
    const schoolId = positiveInteger(req.user.schoolId ?? req.user.school_id);
    const tripId = positiveInteger(req.params.tripId);
    const files = req.files || {};
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const images = files.images || [];
    const video = files.video?.[0];
    if (!schoolId) {
      removeUploadedFiles(files);
      return res.status(403).json({ error: 'Assign this account to a school to add trip evidence.' });
    }
    if (!tripId || !title || title.length > 180 || !description || description.length > 10000
      || (!images.length && !video)) {
      removeUploadedFiles(files);
      return res.status(400).json({ error: 'Enter an evidence title and description, and upload at least one photo or video.' });
    }
    if (images.some((file) => !file.mimetype.startsWith('image/')) || (video && !video.mimetype.startsWith('video/'))) {
      removeUploadedFiles(files);
      return res.status(400).json({ error: 'Evidence photos must be images and the video upload must be a video.' });
    }
    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [[trip]] = await connection.query(
        "SELECT id, starts_at <= (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Kigali') AS evidenceOpen FROM study_trips WHERE id = ? AND school_id = ? FOR UPDATE",
        [tripId, schoolId],
      );
      if (!trip) {
        await connection.rollback();
        removeUploadedFiles(files);
        return res.status(404).json({ error: 'Study trip not found.' });
      }
      if (!trip.evidenceOpen) {
        await connection.rollback();
        removeUploadedFiles(files);
        return res.status(409).json({ error: 'Trip evidence can be added after the scheduled trip time.' });
      }
      const [result] = await connection.query(`
        INSERT INTO study_trip_evidence (school_id, trip_id, title, description, video_url, created_by)
        VALUES (?, ?, ?, ?, ?, ?)
        RETURNING id`, [schoolId, tripId, title, description, mediaUrl(video), req.user.sub]);
      for (const [position, image] of images.entries()) {
        await connection.query(`
          INSERT INTO study_trip_evidence_images (school_id, evidence_id, image_url, position)
          VALUES (?, ?, ?, ?)
          RETURNING id`, [schoolId, result.insertId, mediaUrl(image), position]);
      }
      await connection.commit();
      res.status(201).json({ message: 'Trip evidence was added to the study trip report.' });
    } catch (error) {
      if (connection) await connection.rollback();
      removeUploadedFiles(files);
      throw error;
    } finally {
      connection?.release();
    }
  });

  return router;
}

module.exports = { createStudyTripRouter };
