const express = require('express');
const crypto = require('node:crypto');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');

const MANAGER_ROLES = new Set(['dos', 'school_admin', 'school_director']);

function positiveInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function uniquePositiveIntegers(values) {
  if (!Array.isArray(values)) return null;
  const result = [...new Set(values.map(positiveInteger))];
  return result.length === values.length && result.every(Boolean) ? result : null;
}

function isPngSignature(value) {
  if (typeof value !== 'string' || value.length > 160000 || !value.startsWith('data:image/png;base64,')) return false;
  const bytes = Buffer.from(value.slice('data:image/png;base64,'.length), 'base64');
  return bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
}

function interleaveClasses(students) {
  const byClass = new Map();
  for (const student of students) {
    const bucket = byClass.get(student.classId) || [];
    bucket.push(student);
    byClass.set(student.classId, bucket);
  }
  const queues = [...byClass.entries()]
    .sort(([left], [right]) => left - right)
    .map(([, queue]) => queue);
  const result = [];
  while (queues.some((queue) => queue.length)) {
    for (const queue of queues) {
      if (queue.length) result.push(queue.shift());
    }
  }
  return result;
}

function seededShuffle(items, seed) {
  let state = Number(seed) >>> 0;
  if (!state) state = 1;
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const swap = state % (index + 1);
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

function seatIsBlocked(roomId, rowNumber, seatNumber, settings) {
  const explicit = Array.isArray(settings.blockedSeats) && settings.blockedSeats.some((seat) => (
    Number(seat.roomId) === Number(roomId)
    && Number(seat.rowNumber) === Number(rowNumber)
    && Number(seat.seatNumber) === Number(seatNumber)
  ));
  if (explicit) return true;
  const emptySeatEvery = Math.max(0, Math.min(10, Number(settings.emptySeatEvery) || 0));
  if (!emptySeatEvery) return false;
  const index = (rowNumber - 1) * Number(settings.seatsPerRow || 1) + seatNumber;
  return index % emptySeatEvery === 0;
}

function createSeatPlan(students, rooms, settings = {}, requestedSeed = null) {
  if (!rooms.length) throw Object.assign(new Error('Select at least one active examination room.'), { statusCode: 400 });
  const totalStudents = students.length;
  const emptySeatEvery = Math.max(0, Math.min(10, Number(settings.emptySeatEvery) || 0));
  const capacityAfterEmptySeats = (room) => {
    let capacity = 0;
    for (let index = 0; index < room.capacity; index += 1) {
      const rowNumber = Math.floor(index / room.seatsPerRow) + 1;
      const seatNumber = (index % room.seatsPerRow) + 1;
      const explicit = Array.isArray(settings.blockedSeats) && settings.blockedSeats.some((seat) => (
        Number(seat.roomId) === Number(room.id)
        && Number(seat.rowNumber) === rowNumber
        && Number(seat.seatNumber) === seatNumber
      ));
      const recurring = emptySeatEvery > 0 && (index + 1) % emptySeatEvery === 0;
      if (!explicit && !recurring) capacity += 1;
    }
    return capacity;
  };
  const usableCapacity = rooms.reduce((total, room) => total + capacityAfterEmptySeats(room), 0);
  const totalCapacity = rooms.reduce((total, room) => total + room.capacity, 0);

  const seed = settings.randomizationEnabled
    ? (Number.isSafeInteger(Number(requestedSeed)) && Number(requestedSeed) !== 0
      ? Number(requestedSeed) >>> 0
      : crypto.randomInt(1, 0x7fffffff))
    : null;
  const mixesClasses = settings.mixClasses !== false;
  let orderedStudents;
  if (settings.priorityAccessibility) {
    students = [...students].sort((left, right) => {
      const leftPriority = left.accessibilityNeeds ? 0 : 1;
      const rightPriority = right.accessibilityNeeds ? 0 : 1;
      return leftPriority - rightPriority;
    });
  }
  if (seed === null) {
    orderedStudents = mixesClasses
      ? interleaveClasses(students)
      : [...students].sort((left, right) => left.classId - right.classId || left.id - right.id);
  } else if (mixesClasses) {
    const classGroups = new Map();
    for (const student of students) {
      const group = classGroups.get(student.classId) || [];
      group.push(student);
      classGroups.set(student.classId, group);
    }
    const randomizedGroups = [...classGroups.entries()].sort(([left], [right]) => left - right)
      .map(([classId, group], index) => seededShuffle(group, seed + classId + index));
    const queues = randomizedGroups;
    orderedStudents = [];
    while (queues.some((queue) => queue.length)) {
      for (const queue of queues) {
        if (queue.length) orderedStudents.push(queue.shift());
      }
    }
  } else {
    orderedStudents = seededShuffle(students, seed);
  }
  const allocatableStudents = orderedStudents.slice(0, usableCapacity);
  const unallocatedStudents = orderedStudents.slice(usableCapacity);
  const perRoom = rooms.map((room) => ({ room, students: [] }));
  const availableRooms = () => perRoom.filter(({ room, students: assigned }) => assigned.length < capacityAfterEmptySeats(room));
  if (settings.keepClassesTogether) {
    const classGroups = new Map();
    for (const student of allocatableStudents) {
      const queue = classGroups.get(student.classId) || [];
      queue.push(student);
      classGroups.set(student.classId, queue);
    }
    for (const queue of classGroups.values()) {
      while (queue.length) {
        const available = availableRooms();
        const destination = available
          .filter(({ room, students: assigned }) => capacityAfterEmptySeats(room) - assigned.length >= queue.length)
          .sort((left, right) => {
            const leftGroup = left.students.some((student) => student.classId === queue[0].classId) ? 0 : left.students.length ? 2 : 1;
            const rightGroup = right.students.some((student) => student.classId === queue[0].classId) ? 0 : right.students.length ? 2 : 1;
            return leftGroup - rightGroup
              || (capacityAfterEmptySeats(left.room) - left.students.length)
                - (capacityAfterEmptySeats(right.room) - right.students.length)
              || left.room.id - right.room.id;
          })[0]
          || available.sort((left, right) => (
            capacityAfterEmptySeats(right.room) - right.students.length
            - capacityAfterEmptySeats(left.room) + left.students.length
          ) || left.room.id - right.room.id)[0];
        if (!destination) throw new Error('The selected rooms do not have enough capacity.');
        const remaining = capacityAfterEmptySeats(destination.room) - destination.students.length;
        destination.students.push(...queue.splice(0, remaining));
      }
    }
  } else {
    for (const student of allocatableStudents) {
      const available = availableRooms();
      const destination = settings.spreadAcrossRooms === false
        ? available[0]
        : available.sort((left, right) => left.students.length - right.students.length || left.room.id - right.room.id)[0];
      if (!destination) throw new Error('The selected rooms do not have enough capacity.');
      destination.students.push(student);
    }
  }

  const allocations = [];
  let separationLimitations = 0;
  for (const { room, students: assigned } of perRoom) {
    const seats = [];
    for (let row = 1; row <= room.numberOfRows && seats.length < room.capacity; row += 1) {
      for (let seat = 1; seat <= room.seatsPerRow && seats.length < room.capacity; seat += 1) {
        seats.push({ rowNumber: row, seatNumber: seat });
      }
    }
    const usableSeats = seats.filter((seat) => !seatIsBlocked(room.id, seat.rowNumber, seat.seatNumber, {
      ...settings,
      seatsPerRow: room.seatsPerRow,
    }));
    if (usableSeats.length < assigned.length) {
      throw Object.assign(
        new Error(`Leaving seats empty reduces ${room.roomName} to ${usableSeats.length} usable seats, but ${assigned.length} students are assigned there.`),
        { statusCode: 409 },
      );
    }
    const pending = [...assigned];
    const seated = [];
    while (pending.length) {
      const student = pending.shift();
      const minGap = settings.separateSameClass
        ? Math.max(1, Math.min(8, Number(settings.minimumSameClassGap) || 1))
        : 0;
      const candidateIndex = usableSeats.findIndex((seat) => !seated.some((placed) => (
        placed.student.classId === student.classId
        && placed.seat.rowNumber === seat.rowNumber
        && Math.abs(placed.seat.seatNumber - seat.seatNumber) <= minGap
      )));
      const seatIndex = candidateIndex < 0 ? 0 : candidateIndex;
      if (candidateIndex < 0 && minGap > 0) separationLimitations += 1;
      const [seat] = usableSeats.splice(seatIndex, 1);
      seated.push({ student, seat });
      allocations.push({
        studentId: student.id,
        classId: student.classId,
        roomId: room.id,
        rowNumber: seat.rowNumber,
        seatNumber: seat.seatNumber,
        seatLabel: `R${seat.rowNumber}-S${seat.seatNumber}`,
      });
    }
  }
  return {
    allocations,
    unallocatedStudents,
    seed,
    totalStudents,
    totalCapacity,
    usableCapacity,
    separationLimitations,
  };
}

function createExamAllocationRouter({ pool, requireAuth, authorize, sendEmail }) {
  const router = express.Router();
  router.get('/student/allocations', requireAuth, authorize('school_admin', 'dos', 'teacher', 'student'), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const [allocations] = await pool.query(`
      SELECT es.id AS "sessionId", es.exam_name AS "examName",
        es.academic_year AS "academicYear", es.term, es.exam_date AS "examDate",
        es.start_time AS "startTime", es.end_time AS "endTime", es.exam_shift AS "examShift",
        COALESCE(es.subject_label, subject.name, 'Examination') AS "subjectName",
        es.status AS "sessionStatus",
        (es.timetable_published_at IS NOT NULL) AS "timetablePublished",
        r.room_name AS "roomName", r.room_code AS "roomCode", r.location,
        a.row_number AS "rowNumber", a.seat_number AS "seatNumber",
        a.seat_label AS "seatLabel", c.name AS "className"
      FROM students s
      JOIN student_classes sc ON sc.student_id = s.id AND sc.school_id = s.school_id
      JOIN examination_session_classes esc ON esc.class_id = sc.class_id AND esc.school_id = sc.school_id
      JOIN examination_sessions es ON es.id = esc.examination_session_id AND es.school_id = esc.school_id
      LEFT JOIN exam_allocations a ON a.student_id = s.id AND a.school_id = s.school_id
        AND a.examination_session_id = es.id
      LEFT JOIN examination_rooms r ON r.id = a.room_id AND r.school_id = a.school_id
      LEFT JOIN subjects subject ON subject.id = es.subject_id AND subject.school_id = es.school_id
      JOIN classes c ON c.id = sc.class_id AND c.school_id = sc.school_id
      WHERE s.school_id = ? AND s.user_id = ? AND es.timetable_published_at IS NOT NULL
      ORDER BY es.exam_date, es.start_time`, [schoolId, req.user.sub]);
    res.json({ allocations });
  });
  router.get('/parent/allocations', requireAuth, authorize('parent'), async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const [allocations] = await pool.query(`
      SELECT s.id AS "studentId", s.full_name AS "studentName",
        es.id AS "sessionId", es.exam_name AS "examName",
        es.academic_year AS "academicYear", es.term, es.exam_date AS "examDate",
        es.start_time AS "startTime", es.end_time AS "endTime", es.exam_shift AS "examShift",
        COALESCE(es.subject_label, subject.name, 'Examination') AS "subjectName",
        es.status AS "sessionStatus",
        (es.timetable_published_at IS NOT NULL) AS "timetablePublished",
        r.room_name AS "roomName", r.room_code AS "roomCode", r.location,
        a.row_number AS "rowNumber", a.seat_number AS "seatNumber",
        a.seat_label AS "seatLabel",
        c.name AS "className"
      FROM parent_students ps
      JOIN students s ON s.id = ps.student_id AND s.school_id = ps.school_id
      JOIN student_classes sc ON sc.student_id = s.id AND sc.school_id = s.school_id
      JOIN examination_session_classes esc ON esc.class_id = sc.class_id AND esc.school_id = sc.school_id
      JOIN examination_sessions es ON es.id = esc.examination_session_id AND es.school_id = esc.school_id
      JOIN classes c ON c.id = esc.class_id AND c.school_id = esc.school_id
      LEFT JOIN exam_allocations a ON a.student_id = s.id AND a.school_id = s.school_id
        AND a.examination_session_id = es.id
      LEFT JOIN examination_rooms r ON r.id = a.room_id AND r.school_id = a.school_id
      LEFT JOIN subjects subject ON subject.id = es.subject_id AND subject.school_id = es.school_id
      WHERE ps.school_id = ? AND ps.parent_id = ? AND es.timetable_published_at IS NOT NULL
      ORDER BY s.full_name, es.exam_date, es.start_time`,
    [schoolId, req.user.sub]);
    res.json({ allocations });
  });
  router.use(requireAuth, authorize('school_admin', 'dos', 'teacher'));

  function schoolIdFor(req, res) {
    const schoolId = positiveInteger(req.user?.schoolId ?? req.user?.school_id);
    if (!schoolId) {
      res.status(403).json({ error: 'This account must be assigned to a school to use exam allocation.' });
      return null;
    }
    return schoolId;
  }

  function requireManager(req, res) {
    if (!MANAGER_ROLES.has(req.user?.role)) {
      res.status(403).json({ error: 'Only the DOS can manage examination allocations.' });
      return false;
    }
    return true;
  }

  function validSessionId(req, res) {
    const sessionId = positiveInteger(req.params.id);
    if (!sessionId) {
      res.status(400).json({ error: 'A valid examination session is required.' });
      return null;
    }
    return sessionId;
  }

  async function insertAudit(connection, schoolId, sessionId, action, userId, details) {
    await connection.query(
      'INSERT INTO exam_allocation_audit_logs (school_id, examination_session_id, action, performed_by, details) VALUES (?, ?, ?, ?, ?::jsonb)',
      [schoolId, sessionId, action, userId, JSON.stringify(details || {})],
    );
  }

  async function getSession(connection, schoolId, sessionId, lock = false) {
    const [rows] = await connection.query(
      `SELECT id, exam_name AS "examName", academic_year AS "academicYear", term,
        exam_date AS "examDate", start_time AS "startTime", end_time AS "endTime",
        subject_id AS "subjectId", subject_label AS "subjectLabel",
        subject_ids AS "subjectIds", exam_shift AS "examShift",
        timetable_published_at AS "timetablePublishedAt", status
       FROM examination_sessions
       WHERE school_id = ? AND id = ?${lock ? ' FOR UPDATE' : ''}`,
      [schoolId, sessionId],
    );
    return rows[0] || null;
  }

  async function getParticipatingStudents(connection, schoolId, sessionId) {
    const [students] = await connection.query(`
      SELECT DISTINCT ON (s.id) s.id, s.full_name AS "fullName",
        s.admission_number AS "admissionNumber", s.accessibility_needs AS "accessibilityNeeds",
        c.id AS "classId", c.name AS "className"
      FROM examination_session_classes esc
      JOIN classes c ON c.id = esc.class_id AND c.school_id = esc.school_id AND c.is_active = TRUE
      JOIN student_classes sc ON sc.class_id = c.id AND sc.school_id = esc.school_id
      JOIN students s ON s.id = sc.student_id AND s.school_id = esc.school_id AND s.status = 'active'
      WHERE esc.school_id = ? AND esc.examination_session_id = ?
      ORDER BY s.id, c.id`,
      [schoolId, sessionId],
    );
    return students;
  }

  async function findExamConflicts(connection, schoolId, session, students) {
    if (!students.length) return [];
    const [conflicts] = await connection.query(`
      SELECT DISTINCT s.id AS "studentId", s.full_name AS "fullName", es.exam_name AS "examName"
      FROM exam_allocations a
      JOIN examination_sessions es ON es.id = a.examination_session_id AND es.school_id = a.school_id
      JOIN students s ON s.id = a.student_id AND s.school_id = a.school_id
      WHERE a.school_id = ? AND a.student_id IN (?)
        AND es.id <> ? AND es.exam_date = ?
        AND es.start_time < ? AND es.end_time > ?
        AND (CAST(? AS INTEGER) IS NULL OR es.subject_id IS NULL OR es.subject_id = ?)
        AND es.status IN ('allocated', 'published', 'completed')`,
    [schoolId, students.map((student) => student.id), session.id, session.examDate,
      session.endTime, session.startTime, session.subjectId, session.subjectId]);
    return conflicts.map((conflict) => ({
      studentId: Number(conflict.studentId),
      fullName: conflict.fullName,
      examName: conflict.examName,
    }));
  }

  async function buildAllocationPreview(connection, schoolId, sessionId, seed) {
    const session = await getSession(connection, schoolId, sessionId);
    if (!session) throw Object.assign(new Error('Examination session not found.'), { statusCode: 404 });
    const [rooms] = await connection.query(`
      SELECT r.id, r.room_name AS "roomName", r.room_code AS "roomCode", r.location,
        r.capacity, r.number_of_rows AS "numberOfRows", r.seats_per_row AS "seatsPerRow"
      FROM examination_session_rooms esr
      JOIN examination_rooms r ON r.id = esr.room_id AND r.school_id = esr.school_id
      WHERE esr.school_id = ? AND esr.examination_session_id = ?
        AND r.is_active = TRUE AND r.is_broken = FALSE
      ORDER BY r.id`, [schoolId, sessionId]);
    const students = await getParticipatingStudents(connection, schoolId, sessionId);
    const [settingRows] = await connection.query(
      'SELECT settings_json AS settings FROM exam_allocation_settings WHERE school_id = ? AND examination_session_id = ?',
      [schoolId, sessionId],
    );
    const settings = settingRows[0]?.settings || {};
    const conflictStudents = await findExamConflicts(connection, schoolId, session, students);
    const conflictStudentIds = new Set(conflictStudents.map((conflict) => conflict.studentId));
    const eligibleStudents = students.filter((student) => !conflictStudentIds.has(Number(student.id)));
    const plan = createSeatPlan(eligibleStudents, rooms, settings, seed);
    const classByStudent = new Map(students.map((student) => [student.id, student]));
    const previewStudents = plan.allocations.map((allocation) => {
      const student = classByStudent.get(allocation.studentId);
      const room = rooms.find((candidate) => candidate.id === allocation.roomId);
      return {
        ...student,
        ...allocation,
        roomName: room?.roomName,
        allocationId: null,
        isPreview: true,
      };
    });
    const previewRooms = rooms.map((room) => {
      const occupiedSeats = plan.allocations.filter((allocation) => allocation.roomId === room.id).length;
      return { ...room, occupiedSeats, emptySeats: room.capacity - occupiedSeats };
    });
    return {
      session,
      rooms: previewRooms,
      students: previewStudents,
      settings,
      conflicts: conflictStudents,
      conflictStudentIds: [...conflictStudentIds],
      unallocatedStudents: plan.unallocatedStudents,
      preview: {
        totalStudents: students.length,
        allocatedStudents: plan.allocations.length,
        unallocatedStudents: plan.unallocatedStudents.length,
        conflictStudents: conflictStudents.length,
        totalCapacity: plan.totalCapacity,
        usableCapacity: plan.usableCapacity,
        randomizationSeed: plan.seed,
        separationLimitations: plan.separationLimitations,
      },
    };
  }

  async function readSessionBundle(schoolId, sessionId) {
    const connection = await pool.getConnection();
    try {
      const session = await getSession(connection, schoolId, sessionId);
      if (!session) return null;
      const [classes] = await connection.query(`
          SELECT c.id, c.name, c.academic_year AS "academicYear"
          FROM examination_session_classes esc
          JOIN classes c ON c.id = esc.class_id AND c.school_id = esc.school_id
          WHERE esc.school_id = ? AND esc.examination_session_id = ? ORDER BY c.name`, [schoolId, sessionId]);
      const [rooms] = await connection.query(`
          SELECT r.id, r.room_name AS "roomName", r.room_code AS "roomCode", r.location,
            r.capacity, r.number_of_rows AS "numberOfRows", r.seats_per_row AS "seatsPerRow",
            r.is_active AS "isActive", r.is_broken AS "isBroken"
          FROM examination_session_rooms esr
          JOIN examination_rooms r ON r.id = esr.room_id AND r.school_id = esr.school_id
          WHERE esr.school_id = ? AND esr.examination_session_id = ? ORDER BY r.room_name`, [schoolId, sessionId]);
      const [settings] = await connection.query(
        'SELECT settings_json AS settings FROM exam_allocation_settings WHERE school_id = ? AND examination_session_id = ?',
        [schoolId, sessionId],
      );
      const [invigilators] = await connection.query(`
          SELECT esi.teacher_id AS "teacherId", u.full_name AS "fullName",
            esi.room_id AS "roomId", r.room_name AS "roomName"
          FROM examination_session_invigilators esi
          JOIN users u ON u.id = esi.teacher_id AND u.school_id = esi.school_id
          LEFT JOIN examination_rooms r ON r.id = esi.room_id AND r.school_id = esi.school_id
          WHERE esi.school_id = ? AND esi.examination_session_id = ?
          ORDER BY u.full_name`, [schoolId, sessionId]);
      const [students] = await connection.query(`
          SELECT DISTINCT ON (s.id) s.id, s.full_name AS "fullName",
            s.admission_number AS "admissionNumber", c.id AS "classId", c.name AS "className",
            s.accessibility_needs AS "accessibilityNeeds",
            a.id AS "allocationId", a.room_id AS "roomId", r.room_name AS "roomName",
            a.row_number AS "rowNumber", a.seat_number AS "seatNumber", a.seat_label AS "seatLabel",
            a.status AS "allocationStatus"
          FROM examination_session_classes esc
          JOIN classes c ON c.id = esc.class_id AND c.school_id = esc.school_id AND c.is_active = TRUE
          JOIN student_classes sc ON sc.class_id = c.id AND sc.school_id = esc.school_id
          JOIN students s ON s.id = sc.student_id AND s.school_id = esc.school_id AND s.status = 'active'
          LEFT JOIN exam_allocations a ON a.school_id = s.school_id
            AND a.examination_session_id = esc.examination_session_id AND a.student_id = s.id
          LEFT JOIN examination_rooms r ON r.id = a.room_id AND r.school_id = a.school_id
          WHERE esc.school_id = ? AND esc.examination_session_id = ?
          ORDER BY s.id, c.id`, [schoolId, sessionId]);
      return { session, classes, rooms, settings: settings[0]?.settings || {}, invigilators, students };
    } finally {
      connection.release();
    }
  }

  router.get('/dashboard', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const [sessions] = await pool.query(`
      SELECT es.id, es.exam_name AS "examName", es.academic_year AS "academicYear",
        es.term, es.exam_date AS "examDate", es.start_time AS "startTime",
        es.end_time AS "endTime", es.exam_shift AS "examShift",
        es.subject_id AS "subjectId", es.subject_label AS "subjectLabel",
        es.subject_ids AS "subjectIds",
        (es.timetable_published_at IS NOT NULL) AS "timetablePublished",
        es.status,
        ARRAY(SELECT esc.class_id FROM examination_session_classes esc
          WHERE esc.school_id = es.school_id AND esc.examination_session_id = es.id) AS "classIds",
        ARRAY(SELECT esr.room_id FROM examination_session_rooms esr
          WHERE esr.school_id = es.school_id AND esr.examination_session_id = es.id) AS "roomIds",
        COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'teacherId', esi.teacher_id, 'roomId', esi.room_id
        )) FROM examination_session_invigilators esi
          WHERE esi.school_id = es.school_id AND esi.examination_session_id = es.id), '[]'::jsonb) AS invigilators,
        COUNT(DISTINCT esc.class_id) AS "classCount",
        COUNT(DISTINCT er.id) AS "roomCount",
        COUNT(DISTINCT a.student_id) AS "allocatedCount"
      FROM examination_sessions es
      LEFT JOIN examination_session_classes esc
        ON esc.school_id = es.school_id AND esc.examination_session_id = es.id
      LEFT JOIN examination_session_rooms esr
        ON esr.school_id = es.school_id AND esr.examination_session_id = es.id
      LEFT JOIN examination_rooms er ON er.id = esr.room_id AND er.school_id = es.school_id
      LEFT JOIN exam_allocations a ON a.school_id = es.school_id AND a.examination_session_id = es.id
      WHERE es.school_id = ?
      GROUP BY es.id ORDER BY es.exam_date DESC, es.id DESC`, [schoolId]);
    const sessionId = positiveInteger(req.query.sessionId) || sessions[0]?.id;
    const [[classes], [rooms], [activities], [rawStats], [subjects], [staff]] = await Promise.all([
      pool.query('SELECT id, name, academic_year AS "academicYear" FROM classes WHERE school_id = ? AND is_active = TRUE ORDER BY name', [schoolId]),
      pool.query(`
        SELECT r.id, r.room_name AS "roomName", r.room_code AS "roomCode", r.location,
          r.capacity, r.number_of_rows AS "numberOfRows", r.seats_per_row AS "seatsPerRow",
          r.is_active AS "isActive", r.is_broken AS "isBroken",
          COALESCE((SELECT COUNT(*) FROM exam_allocations a WHERE a.school_id = r.school_id
            AND a.room_id = r.id AND a.examination_session_id = ?), 0) AS "occupiedSeats"
        FROM examination_rooms r WHERE r.school_id = ? ORDER BY r.is_active DESC, r.room_name`, [sessionId || null, schoolId]),
      pool.query(`
        SELECT action, details, created_at AS "createdAt"
        FROM exam_allocation_audit_logs WHERE school_id = ?
        ORDER BY created_at DESC LIMIT 8`, [schoolId]),
      sessionId ? pool.query(`
        SELECT
          (SELECT COUNT(DISTINCT s.id)
           FROM examination_session_classes esc
           JOIN student_classes sc ON sc.class_id = esc.class_id AND sc.school_id = esc.school_id
           JOIN students s ON s.id = sc.student_id AND s.school_id = esc.school_id AND s.status = 'active'
           WHERE esc.school_id = ? AND esc.examination_session_id = ?) AS "selectedStudents",
          (SELECT COUNT(*) FROM exam_allocations
           WHERE school_id = ? AND examination_session_id = ?) AS "allocatedStudents",
          (SELECT COALESCE(SUM(r.capacity), 0)
           FROM examination_session_rooms esr
           JOIN examination_rooms r ON r.id = esr.room_id AND r.school_id = esr.school_id
           WHERE esr.school_id = ? AND esr.examination_session_id = ? AND r.is_active = TRUE) AS "totalAvailableSeats"`,
      [schoolId, sessionId, schoolId, sessionId, schoolId, sessionId])
        : Promise.resolve([[]]),
      pool.query('SELECT id, name FROM subjects WHERE school_id = ? ORDER BY name', [schoolId]),
      pool.query("SELECT id, full_name AS \"fullName\", role FROM users WHERE school_id = ? AND is_active = TRUE AND role IN ('teacher','dos','school_admin') ORDER BY full_name", [schoolId]),
    ]);
    const stats = rawStats[0] || { selectedStudents: 0, allocatedStudents: 0, totalAvailableSeats: 0 };
    const sessionBundle = sessionId ? await readSessionBundle(schoolId, sessionId) : null;
    const unallocatedStudents = (sessionBundle?.students || []).filter((student) => !student.allocationId);
    res.json({
      sessions,
      classes,
      rooms,
      activities,
      subjects,
      staff,
      currentSession: sessionBundle,
      stats: {
        ...stats,
        unallocatedStudents: unallocatedStudents.length,
        occupancyRate: Number(stats.totalAvailableSeats)
          ? Math.round((Number(stats.allocatedStudents) / Number(stats.totalAvailableSeats)) * 100)
          : 0,
      },
    });
  });

  router.get('/sessions/:id/students', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const sessionId = validSessionId(req, res);
    if (!schoolId || !sessionId) return;
    const bundle = await readSessionBundle(schoolId, sessionId);
    if (!bundle) return res.status(404).json({ error: 'Examination session not found.' });
    res.json({ students: bundle.students });
  });

  router.get('/sessions/:id/allocations', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const sessionId = validSessionId(req, res);
    if (!schoolId || !sessionId) return;
    const bundle = await readSessionBundle(schoolId, sessionId);
    if (!bundle) return res.status(404).json({ error: 'Examination session not found.' });
    res.json(bundle);
  });

  router.get('/sessions/:id/preview', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const sessionId = validSessionId(req, res);
    if (!schoolId || !sessionId) return;
    const connection = await pool.getConnection();
    try {
      const preview = await buildAllocationPreview(connection, schoolId, sessionId, req.query.seed);
      res.json(preview);
    } finally {
      connection.release();
    }
  });

  router.get('/sessions/:id/reports', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const sessionId = validSessionId(req, res);
    if (!schoolId || !sessionId) return;
    const reportType = String(req.query.type || 'allocations');
    const supportedReports = new Set(['allocations', 'room-attendance', 'unallocated', 'classes', 'capacity']);
    if (!supportedReports.has(reportType)) {
      return res.status(400).json({ error: 'Choose allocations, room-attendance, unallocated, classes or capacity.' });
    }
    const bundle = await readSessionBundle(schoolId, sessionId);
    if (!bundle) return res.status(404).json({ error: 'Examination session not found.' });
    const allStudents = bundle.students;
    let rows;
    let title;
    let columns;
    if (reportType === 'unallocated') {
      rows = allStudents.filter((student) => !student.allocationId);
      title = 'Students without seats';
      columns = ['admissionNumber', 'fullName', 'className'];
    } else if (reportType === 'room-attendance') {
      const roomId = positiveInteger(req.query.roomId);
      rows = allStudents.filter((student) => student.allocationId && (!roomId || Number(student.roomId) === roomId));
      title = 'Room attendance list';
      columns = ['admissionNumber', 'fullName', 'className', 'roomName', 'rowNumber', 'seatNumber', 'seatLabel'];
    } else if (reportType === 'classes') {
      rows = bundle.classes.map((classItem) => {
        const classStudents = allStudents.filter((student) => Number(student.classId) === Number(classItem.id));
        return {
          classId: classItem.id,
          className: classItem.name,
          totalStudents: classStudents.length,
          allocatedStudents: classStudents.filter((student) => student.allocationId).length,
          unallocatedStudents: classStudents.filter((student) => !student.allocationId).length,
        };
      });
      title = 'Class allocation summary';
      columns = ['className', 'totalStudents', 'allocatedStudents', 'unallocatedStudents'];
    } else if (reportType === 'capacity') {
      rows = bundle.rooms.map((room) => {
        const occupied = allStudents.filter((student) => Number(student.roomId) === Number(room.id)).length;
        return { ...room, occupiedSeats: occupied, emptySeats: Math.max(room.capacity - occupied, 0) };
      });
      title = 'Room capacity';
      columns = ['roomName', 'roomCode', 'capacity', 'occupiedSeats', 'emptySeats'];
    } else {
      rows = allStudents.filter((student) => student.allocationId);
      title = 'Student seating allocations';
      columns = ['admissionNumber', 'fullName', 'className', 'roomName', 'rowNumber', 'seatNumber', 'seatLabel', 'allocationStatus'];
    }
    const roomId = reportType === 'room-attendance' ? positiveInteger(req.query.roomId) : null;
    if (reportType === 'room-attendance' && req.query.roomId && !roomId) {
      return res.status(400).json({ error: 'Choose a valid examination room.' });
    }
    res.json({
      reportType,
      title,
      columns,
      generatedAt: new Date().toISOString(),
      session: bundle.session,
      rooms: bundle.rooms,
      rows,
    });
  });

  router.get('/sessions/:id/report.pdf', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const sessionId = validSessionId(req, res);
    if (!schoolId || !sessionId) return;
    const bundle = await readSessionBundle(schoolId, sessionId);
    if (!bundle) return res.status(404).json({ error: 'Examination session not found.' });
    const [[school]] = await pool.query(
      'SELECT school_name AS "schoolName", report_accent_color AS "accentColor", logo_url AS "logoUrl" FROM schools WHERE id = ?',
      [schoolId],
    );

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="exam-allocation-${sessionId}.pdf"`);
    const doc = new PDFDocument({ size: 'A4', margin: 36, bufferPages: true });
    doc.pipe(res);
    const accent = school?.accentColor || '#0f6a8a';
    doc.rect(36, 36, 523, 58).fill(accent);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(16)
      .text(school?.schoolName || 'INONI Education System', 52, 52);
    doc.fontSize(10).text('EXAMINATION ALLOCATION REPORT', 52, 74);
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(14)
      .text(bundle.session.examName, 36, 112);
    doc.font('Helvetica').fontSize(9)
      .text(`${bundle.session.academicYear} · ${bundle.session.term} · ${String(bundle.session.examDate).slice(0, 10)} · ${String(bundle.session.startTime).slice(0, 5)}-${String(bundle.session.endTime).slice(0, 5)}`, 36, 132);

    let y = 160;
    doc.font('Helvetica-Bold').fontSize(10).fillColor(accent).text('Student allocations', 36, y);
    y += 18;
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#334155');
    doc.text('Student', 36, y, { width: 170 });
    doc.text('Class', 206, y, { width: 90 });
    doc.text('Room', 296, y, { width: 130 });
    doc.text('Seat', 426, y, { width: 133 });
    y += 14;
    const allocated = bundle.students.filter((student) => student.allocationId);
    doc.font('Helvetica').fontSize(8).fillColor('#0f172a');
    for (const student of allocated.sort((left, right) => left.fullName.localeCompare(right.fullName))) {
      if (y > 720) {
        doc.addPage();
        y = 36;
      }
      doc.text(student.fullName || '—', 36, y, { width: 170 });
      doc.text(student.className || '—', 206, y, { width: 90 });
      doc.text(student.roomName || '—', 296, y, { width: 130 });
      doc.text(student.seatLabel || '—', 426, y, { width: 133 });
      y += 18;
    }
    if (!allocated.length) {
      doc.text('No seating allocation has been saved.', 36, y);
    }
    const verifyUrl = `${process.env.REPORT_VERIFY_BASE_URL || 'http://localhost:4000'}/api/exam-allocation/sessions/${sessionId}/allocations`;
    const qr = await QRCode.toDataURL(verifyUrl, { margin: 1, width: 110 });
    doc.image(qr, 468, 735, { fit: [72, 72] });
    doc.fontSize(7).fillColor('#64748b').text(`Verified allocation: ${sessionId}`, 36, 760);
    doc.end();
  });

  router.post('/rooms/import', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId || !requireManager(req, res)) return;
    if (!Array.isArray(req.body?.rooms) || !req.body.rooms.length || req.body.rooms.length > 500) {
      return res.status(400).json({ error: 'Provide between 1 and 500 room records.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      let imported = 0;
      for (const item of req.body.rooms) {
        const roomName = String(item.roomName || '').trim();
        const roomCode = String(item.roomCode || '').trim().toUpperCase();
        const numberOfRows = positiveInteger(item.numberOfRows);
        const seatsPerRow = positiveInteger(item.seatsPerRow);
        if (!roomName || roomName.length > 120 || !roomCode || roomCode.length > 40 || !numberOfRows || !seatsPerRow) {
          await connection.rollback();
          return res.status(400).json({ error: 'CSV rows require roomName, roomCode, numberOfRows and seatsPerRow.' });
        }
        await connection.query(`
          INSERT INTO examination_rooms
            (school_id, room_name, room_code, location, capacity, number_of_rows, seats_per_row)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [schoolId, roomName, roomCode, String(item.location || '').trim() || null,
          numberOfRows * seatsPerRow, numberOfRows, seatsPerRow]);
        imported += 1;
      }
      await connection.commit();
      res.status(201).json({ imported, message: `${imported} rooms imported.` });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23505') return res.status(409).json({ error: 'A room name or room code in this import already exists.' });
      throw error;
    } finally {
      connection.release();
    }
  });

  router.get('/rooms', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const [rooms] = await pool.query(`
      SELECT r.id, r.room_name AS "roomName", r.room_code AS "roomCode", r.location,
        r.capacity, r.number_of_rows AS "numberOfRows", r.seats_per_row AS "seatsPerRow",
        r.description, r.is_active AS "isActive", r.is_broken AS "isBroken", r.created_at AS "createdAt"
      FROM examination_rooms r WHERE r.school_id = ? ORDER BY r.is_active DESC, r.room_name`, [schoolId]);
    res.json({ rooms });
  });

  router.post('/rooms', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId || !requireManager(req, res)) return;
    const roomName = String(req.body?.roomName || '').trim();
    const roomCode = String(req.body?.roomCode || '').trim().toUpperCase();
    const requestedCapacity = req.body?.capacity == null ? null : positiveInteger(req.body.capacity);
    const numberOfRows = positiveInteger(req.body?.numberOfRows);
    const seatsPerRow = positiveInteger(req.body?.seatsPerRow);
    if (!roomName || roomName.length > 120 || !roomCode || roomCode.length > 40
      || !numberOfRows || !seatsPerRow || (requestedCapacity && requestedCapacity !== numberOfRows * seatsPerRow)) {
      return res.status(400).json({ error: 'Enter a room name, unique code and row layout. Capacity is calculated automatically.' });
    }
    const capacity = numberOfRows * seatsPerRow;
    try {
      const [result] = await pool.query(`
        INSERT INTO examination_rooms (school_id, room_name, room_code, location, capacity,
          number_of_rows, seats_per_row, description)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [schoolId, roomName, roomCode, String(req.body.location || '').trim() || null, capacity,
        numberOfRows, seatsPerRow, String(req.body.description || '').trim() || null]);
      res.status(201).json({ id: result.insertId, message: 'Examination room created.' });
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'A room with this name or code already exists.' });
      throw error;
    }
  });

  router.put('/rooms/:id', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const roomId = positiveInteger(req.params.id);
    if (!schoolId || !requireManager(req, res)) return;
    const roomName = String(req.body?.roomName || '').trim();
    const roomCode = String(req.body?.roomCode || '').trim().toUpperCase();
    const requestedCapacity = req.body?.capacity == null ? null : positiveInteger(req.body.capacity);
    const numberOfRows = positiveInteger(req.body?.numberOfRows);
    const seatsPerRow = positiveInteger(req.body?.seatsPerRow);
    if (!roomId || !roomName || roomName.length > 120 || !roomCode || roomCode.length > 40
      || !numberOfRows || !seatsPerRow || (requestedCapacity && requestedCapacity !== numberOfRows * seatsPerRow)) {
      return res.status(400).json({ error: 'Enter a room name, unique code and row layout. Capacity is calculated automatically.' });
    }
    const capacity = numberOfRows * seatsPerRow;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[seatUsage]] = await connection.query(`
        SELECT COUNT(*) AS count, COALESCE(MAX(row_number), 0) AS "maxRow",
          COALESCE(MAX(seat_number), 0) AS "maxSeat"
        FROM exam_allocations WHERE school_id = ? AND room_id = ?`,
      [schoolId, roomId]);
      if (!seatUsage || Number(seatUsage.count) > capacity
        || Number(seatUsage.maxRow) > numberOfRows || Number(seatUsage.maxSeat) > seatsPerRow) {
        await connection.rollback();
        return res.status(409).json({ error: 'The updated room layout cannot fit its existing allocated seats. Reset or move those allocations first.' });
      }
      const [result] = await connection.query(`
        UPDATE examination_rooms SET room_name = ?, room_code = ?, location = ?, capacity = ?,
          number_of_rows = ?, seats_per_row = ?, description = ?, updated_at = CURRENT_TIMESTAMP
        WHERE school_id = ? AND id = ?`,
      [roomName, roomCode, String(req.body.location || '').trim() || null, capacity,
        numberOfRows, seatsPerRow, String(req.body.description || '').trim() || null, schoolId, roomId]);
      if (!result.affectedRows) {
        await connection.rollback();
        return res.status(404).json({ error: 'Examination room not found.' });
      }
      await connection.commit();
      res.json({ message: 'Examination room updated.' });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23505') return res.status(409).json({ error: 'A room with this name or code already exists.' });
      throw error;
    } finally {
      connection.release();
    }
  });

  router.delete('/rooms/:id', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const roomId = positiveInteger(req.params.id);
    if (!schoolId || !requireManager(req, res)) return;
    if (!roomId) return res.status(400).json({ error: 'Choose a valid examination room.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rooms] = await connection.query(
        'SELECT id FROM examination_rooms WHERE school_id = ? AND id = ? FOR UPDATE',
        [schoolId, roomId],
      );
      if (!rooms.length) {
        await connection.rollback();
        return res.status(404).json({ error: 'Examination room not found.' });
      }
      const [references] = await connection.query(`
        SELECT
          (SELECT COUNT(*) FROM examination_session_rooms
           WHERE school_id = ? AND room_id = ?) AS "sessionCount",
          (SELECT COUNT(*) FROM exam_allocations
           WHERE school_id = ? AND room_id = ?) AS "allocationCount"`,
      [schoolId, roomId, schoolId, roomId]);
      if (Number(references[0]?.sessionCount) || Number(references[0]?.allocationCount)) {
        await connection.rollback();
        return res.status(409).json({
          error: 'This room is used by examination sessions or has student allocations. Remove it from all sessions and allocations before deleting; you can deactivate it instead.',
        });
      }
      await connection.query(
        'DELETE FROM examination_rooms WHERE school_id = ? AND id = ? RETURNING id',
        [schoolId, roomId],
      );
      await connection.commit();
      res.json({ message: 'Examination room deleted.' });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23503') {
        return res.status(409).json({
          error: 'This room is referenced by an examination session or allocation and cannot be deleted. Deactivate it instead.',
        });
      }
      throw error;
    } finally {
      connection.release();
    }
  });

  router.patch('/rooms/:id/status', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const roomId = positiveInteger(req.params.id);
    if (!schoolId || !requireManager(req, res)) return;
    if (!roomId || (typeof req.body?.isActive !== 'boolean' && typeof req.body?.isBroken !== 'boolean')) {
      return res.status(400).json({ error: 'Choose whether this room should be active or broken.' });
    }
    const updates = [];
    const values = [];
    if (typeof req.body.isActive === 'boolean') { updates.push('is_active = ?'); values.push(req.body.isActive); }
    if (typeof req.body.isBroken === 'boolean') { updates.push('is_broken = ?'); values.push(req.body.isBroken); }
    values.push(schoolId, roomId);
    const [result] = await pool.query(`
      UPDATE examination_rooms SET ${updates.join(', ')}, updated_at = CURRENT_TIMESTAMP
      WHERE school_id = ? AND id = ?`, values);
    if (!result.affectedRows) return res.status(404).json({ error: 'Examination room not found.' });
    res.json({ message: req.body.isActive ? 'Room activated.' : 'Room deactivated.' });
  });

  async function saveSessionLinks(connection, schoolId, sessionId, classIds, roomIds) {
    const [classCount] = await connection.query(
      'SELECT COUNT(*) AS count FROM classes WHERE school_id = ? AND is_active = TRUE AND id = ANY(?::INTEGER[])',
      [schoolId, classIds],
    );
    let roomCount;
    if (roomIds.length) {
      [roomCount] = await connection.query(
        'SELECT COUNT(*) AS count FROM examination_rooms WHERE school_id = ? AND is_active = TRUE AND is_broken = FALSE AND id = ANY(?::BIGINT[])',
        [schoolId, roomIds],
      );
    } else {
      roomCount = [{ count: 0 }];
    }
    if (Number(classCount[0]?.count) !== classIds.length) throw Object.assign(new Error('One or more selected classes are unavailable.'), { statusCode: 400 });
    if (Number(roomCount[0]?.count) !== roomIds.length) throw Object.assign(new Error('One or more selected rooms are inactive or unavailable.'), { statusCode: 400 });
    await connection.query('DELETE FROM examination_session_classes WHERE school_id = ? AND examination_session_id = ?', [schoolId, sessionId]);
    await connection.query('DELETE FROM examination_session_rooms WHERE school_id = ? AND examination_session_id = ?', [schoolId, sessionId]);
    for (const classId of classIds) {
      await connection.query(
        'INSERT INTO examination_session_classes (examination_session_id, class_id, school_id) VALUES (?, ?, ?) RETURNING examination_session_id',
        [sessionId, classId, schoolId],
      );
    }
    for (const roomId of roomIds) {
      await connection.query(
        'INSERT INTO examination_session_rooms (examination_session_id, room_id, school_id) VALUES (?, ?, ?) RETURNING examination_session_id',
        [sessionId, roomId, schoolId],
      );
    }
  }

  async function saveInvigilators(connection, schoolId, sessionId, invigilators) {
    const teacherIds = (invigilators || []).map((invigilator) => Number(invigilator.teacherId));
    if (new Set(teacherIds).size !== teacherIds.length) {
      throw Object.assign(new Error('An invigilator can only be assigned once per examination.'), { statusCode: 400 });
    }
    const session = await getSession(connection, schoolId, sessionId);
    const [selectedRooms] = await connection.query(`
      SELECT room_id AS "roomId" FROM examination_session_rooms
      WHERE school_id = ? AND examination_session_id = ? ORDER BY room_id`,
    [schoolId, sessionId]);
    let assignments = invigilators || [];
    if (assignments.length && assignments.every((item) => !item.roomId)) {
      if (selectedRooms.length && assignments.length < selectedRooms.length) {
        throw Object.assign(new Error('Select at least one invigilator for every examination room.'), { statusCode: 400 });
      }
      if (!selectedRooms.length) {
        throw Object.assign(new Error('Select examination rooms before assigning invigilators.'), { statusCode: 400 });
      }
      assignments = assignments.map((item, index) => ({
        ...item,
        roomId: Number(selectedRooms[index % selectedRooms.length].roomId),
      }));
    } else if (assignments.length) {
      const assignedRoomIds = new Set(assignments.map((item) => Number(item.roomId)));
      if (selectedRooms.some((room) => !assignedRoomIds.has(Number(room.roomId)))) {
        throw Object.assign(new Error('Assign at least one invigilator to every selected room.'), { statusCode: 400 });
      }
    }
    await connection.query(
      'DELETE FROM examination_session_invigilators WHERE school_id = ? AND examination_session_id = ?',
      [schoolId, sessionId],
    );
    for (const invigilator of assignments) {
      const [teacher] = await connection.query(
        "SELECT id FROM users WHERE school_id = ? AND id = ? AND is_active = TRUE AND role IN ('teacher','dos','school_admin')",
        [schoolId, invigilator.teacherId],
      );
      if (!teacher.length) throw Object.assign(new Error('One or more invigilators are unavailable.'), { statusCode: 400 });
      if (invigilator.roomId) {
        const [room] = await connection.query(
          'SELECT id FROM examination_rooms WHERE school_id = ? AND id = ? AND is_active = TRUE AND is_broken = FALSE',
          [schoolId, invigilator.roomId],
        );
        if (!room.length) throw Object.assign(new Error('One or more invigilator rooms are unavailable.'), { statusCode: 400 });
      }
      const [overlaps] = await connection.query(`
        SELECT 1 FROM examination_session_invigilators esi
        JOIN examination_sessions other ON other.id = esi.examination_session_id AND other.school_id = esi.school_id
        WHERE esi.school_id = ? AND esi.teacher_id = ? AND other.id <> ?
          AND other.exam_date = ? AND other.start_time < ? AND other.end_time > ?
        LIMIT 1`,
      [schoolId, invigilator.teacherId, sessionId, session.examDate, session.endTime, session.startTime]);
      if (overlaps.length) {
        throw Object.assign(new Error('An invigilator is already assigned to an overlapping examination.'), { statusCode: 409 });
      }
      const sessionSubjectIds = Array.isArray(session.subjectIds)
        ? session.subjectIds.map(Number)
        : (session.subjectId ? [Number(session.subjectId)] : []);
      if (!sessionSubjectIds.length && session.subjectId) sessionSubjectIds.push(Number(session.subjectId));
      if (sessionSubjectIds.length) {
        const [teachesSubject] = await connection.query(`
          SELECT 1 FROM teacher_assignments ta
          JOIN examination_session_classes esc
            ON esc.class_id = ta.class_id AND esc.school_id = ta.school_id
          WHERE ta.school_id = ? AND ta.teacher_id = ? AND ta.subject_id = ANY(?::INTEGER[])
            AND esc.examination_session_id = ?
          LIMIT 1`,
        [schoolId, invigilator.teacherId, sessionSubjectIds, sessionId]);
        if (teachesSubject.length) {
          throw Object.assign(new Error('A teacher cannot invigilate a subject they teach to a participating class.'), { statusCode: 400 });
        }
      }
      await connection.query(`
        INSERT INTO examination_session_invigilators
          (examination_session_id, teacher_id, room_id, school_id)
        VALUES (?, ?, ?, ?)`,
      [sessionId, invigilator.teacherId, invigilator.roomId, schoolId]);
    }
  }

  function parseSessionInput(body) {
    const examName = String(body?.examName || '').trim();
    const academicYear = String(body?.academicYear || '').trim();
    const term = String(body?.term || '').trim();
    const examDate = String(body?.examDate || '').trim();
    const startTime = String(body?.startTime || '').trim();
    const endTime = String(body?.endTime || '').trim();
    const parsedDate = new Date(`${examDate}T00:00:00Z`);
    const startParts = startTime.split(':').map(Number);
    const endParts = endTime.split(':').map(Number);
    if (!examName || examName.length > 160 || !academicYear || academicYear.length > 30
      || !term || term.length > 60 || !/^\d{4}-\d{2}-\d{2}$/.test(examDate)
      || Number.isNaN(parsedDate.valueOf()) || parsedDate.toISOString().slice(0, 10) !== examDate
      || !/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)
      || startParts[0] > 23 || endParts[0] > 23 || startParts[1] > 59 || endParts[1] > 59
      || endTime <= startTime) {
      return { error: 'Enter an examination name, academic year, term, date, and a valid start/end time.' };
    }
    const classIds = uniquePositiveIntegers(body.classIds);
    const roomIds = uniquePositiveIntegers(body.roomIds);
    const subjectId = body.subjectId ? positiveInteger(body.subjectId) : null;
    const subjectIds = body.subjectIds === undefined
      ? (subjectId ? [subjectId] : [])
      : uniquePositiveIntegers(body.subjectIds);
    const subjectLabel = String(body.subjectLabel || '').trim();
    const subjectMode = body.subjectMode === 'only' || body.subjectMode === 'combined' ? body.subjectMode : null;
    const examShift = body.examShift === 'morning' || body.examShift === 'afternoon'
      ? body.examShift
      : (startTime < '12:00' ? 'morning' : 'afternoon');
    const invigilators = Array.isArray(body.invigilators)
      ? body.invigilators.map((item) => ({
          teacherId: positiveInteger(item.teacherId),
          roomId: item.roomId ? positiveInteger(item.roomId) : null,
        })).filter((item) => item.teacherId)
      : [];
    if (body.subjectId && !subjectId) return { error: 'Choose a valid examination subject.' };
    if (!subjectIds || subjectIds.length > 12 || subjectIds.some((id) => !id)) {
      return { error: 'Choose up to 12 valid timetable subjects.' };
    }
    if ((subjectMode === 'only' && subjectIds.length !== 1)
      || (subjectMode === 'combined' && subjectIds.length < 2)) {
      return { error: subjectMode === 'only' ? 'Choose exactly one subject.' : 'Choose at least two subjects to combine.' };
    }
    if (subjectIds.length > 1 && (!subjectLabel || subjectLabel.length > 180)) {
      return { error: 'Give a combined examination a label of up to 180 characters.' };
    }
    if (body.subjectLabel && subjectLabel.length > 180) return { error: 'The subject label must be at most 180 characters.' };
    const assignedRoomCount = invigilators.filter((item) => item.roomId).length;
    if (assignedRoomCount > 0 && assignedRoomCount !== invigilators.length) {
      return { error: 'Either assign every invigilator to a room or let the system distribute them automatically.' };
    }
    if (!classIds || !classIds.length || !roomIds) {
      return { error: 'Select at least one class and provide a valid list of rooms.' };
    }
    return {
      values: {
        examName, academicYear, term, examDate, startTime, endTime, classIds, roomIds,
        subjectId: subjectIds.length === 1 ? subjectIds[0] : null,
        subjectIds, subjectLabel: subjectLabel || null, examShift, invigilators,
      },
    };
  }

  async function validateTimetableSubjects(connection, schoolId, classIds, subjectIds) {
    if (!subjectIds.length) return;
    const [entries] = await connection.query(`
      SELECT DISTINCT t.class_id AS "classId", t.subject_id AS "subjectId"
      FROM timetable_entries t
      JOIN classes c ON c.id = t.class_id AND c.school_id = ?
      JOIN subjects s ON s.id = t.subject_id AND s.school_id = c.school_id
      WHERE t.class_id = ANY(?::INTEGER[]) AND t.subject_id = ANY(?::INTEGER[])`,
    [schoolId, classIds, subjectIds]);
    const available = new Set(entries.map((entry) => `${entry.classId}:${entry.subjectId}`));
    if (classIds.some((classId) => subjectIds.some((subjectId) => !available.has(`${classId}:${subjectId}`)))) {
      throw Object.assign(new Error('Every selected subject must appear in the timetable of every participating class.'), { statusCode: 400 });
    }
  }

  async function validateClassScheduleNoOverlap(connection, schoolId, classIds, examDate, startTime, endTime, excludedSessionId = null) {
    const excludeCurrent = excludedSessionId ? 'AND es.id <> ?' : '';
    const values = [schoolId, classIds, examDate, endTime, startTime];
    if (excludedSessionId) values.push(excludedSessionId);
    const [overlaps] = await connection.query(`
      SELECT DISTINCT c.name AS "className", es.exam_name AS "examName",
        es.start_time AS "startTime", es.end_time AS "endTime"
      FROM examination_sessions es
      JOIN examination_session_classes esc
        ON esc.school_id = es.school_id AND esc.examination_session_id = es.id
      JOIN classes c ON c.id = esc.class_id AND c.school_id = esc.school_id
      WHERE es.school_id = ? AND esc.class_id = ANY(?::INTEGER[])
        AND es.exam_date = ? AND es.start_time < ? AND es.end_time > ?
        ${excludeCurrent}`,
    values);
    if (overlaps.length) {
      throw Object.assign(new Error(`The examination overlaps another scheduled paper for ${overlaps.map((item) => item.className).join(', ')}.`), { statusCode: 409 });
    }
  }

  async function checkTimetableCoverage(connection, schoolId, examName, academicYear, term) {
    const [entries] = await connection.query(`
      SELECT DISTINCT t.class_id AS "classId", c.name AS "className",
        s.id AS "subjectId", s.name AS "subjectName"
      FROM timetable_entries t
      JOIN classes c ON c.id = t.class_id AND c.school_id = ? AND c.is_active = TRUE
      JOIN subjects s ON s.id = t.subject_id AND s.school_id = c.school_id
      ORDER BY c.name, s.name`, [schoolId]);
    const [scheduled] = await connection.query(`
      SELECT esc.class_id AS "classId", es.subject_id AS "subjectId", es.subject_ids AS "subjectIds"
      FROM examination_sessions es
      JOIN examination_session_classes esc
        ON esc.school_id = es.school_id AND esc.examination_session_id = es.id
      WHERE es.school_id = ? AND es.exam_name = ? AND es.academic_year = ? AND es.term = ?`,
    [schoolId, examName, academicYear, term]);
    const [excluded] = await connection.query(`
      SELECT class_id AS "classId", subject_id AS "subjectId"
      FROM exam_timetable_exclusions
      WHERE school_id = ? AND exam_name = ? AND academic_year = ? AND term = ?`,
    [schoolId, examName, academicYear, term]);
    const covered = new Set();
    for (const item of scheduled) {
      if (item.subjectId) covered.add(`${item.classId}:${item.subjectId}`);
      const subjectIds = Array.isArray(item.subjectIds)
        ? item.subjectIds
        : (typeof item.subjectIds === 'string' ? JSON.parse(item.subjectIds) : []);
      for (const subjectId of subjectIds) covered.add(`${item.classId}:${subjectId}`);
    }
    for (const item of excluded) covered.add(`${item.classId}:${item.subjectId}`);
    const missingSubjects = entries.filter((entry) => !covered.has(`${entry.classId}:${entry.subjectId}`));
    return { missingSubjects, complete: missingSubjects.length === 0 };
  }

  router.get('/sessions', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId) return;
    const [sessions] = await pool.query(`
      SELECT es.id, es.exam_name AS "examName", es.academic_year AS "academicYear",
        es.term, es.exam_date AS "examDate", es.start_time AS "startTime",
        es.end_time AS "endTime", es.exam_shift AS "examShift",
        es.subject_id AS "subjectId", es.subject_label AS "subjectLabel",
        es.subject_ids AS "subjectIds",
        (es.timetable_published_at IS NOT NULL) AS "timetablePublished",
        es.status,
        ARRAY(SELECT esc.class_id FROM examination_session_classes esc
          WHERE esc.school_id = es.school_id AND esc.examination_session_id = es.id) AS "classIds",
        ARRAY(SELECT esr.room_id FROM examination_session_rooms esr
          WHERE esr.school_id = es.school_id AND esr.examination_session_id = es.id) AS "roomIds",
        COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'teacherId', esi.teacher_id, 'roomId', esi.room_id
        )) FROM examination_session_invigilators esi
          WHERE esi.school_id = es.school_id AND esi.examination_session_id = es.id), '[]'::jsonb) AS invigilators
      FROM examination_sessions es WHERE es.school_id = ?
      ORDER BY es.exam_date DESC, es.id DESC`, [schoolId]);
    res.json({ sessions });
  });

  router.get('/timetable-subjects', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId || !requireManager(req, res)) return;
    const classIds = uniquePositiveIntegers(String(req.query.classIds || '').split(',').filter(Boolean));
    if (!classIds || !classIds.length) return res.status(400).json({ error: 'Select at least one class.' });
    const [classes] = await pool.query(
      'SELECT id, name FROM classes WHERE school_id = ? AND is_active = TRUE AND id = ANY(?::INTEGER[]) ORDER BY name',
      [schoolId, classIds],
    );
    if (classes.length !== classIds.length) return res.status(400).json({ error: 'One or more selected classes are unavailable.' });
    const [entries] = await pool.query(`
      SELECT DISTINCT t.class_id AS "classId", c.name AS "className",
        s.id AS "subjectId", s.name AS "subjectName"
      FROM timetable_entries t
      JOIN classes c ON c.id = t.class_id AND c.school_id = ?
      JOIN subjects s ON s.id = t.subject_id AND s.school_id = c.school_id
      WHERE t.class_id = ANY(?::INTEGER[])
      ORDER BY c.name, s.name`, [schoolId, classIds]);
    const classCount = classes.length;
    const subjectCounts = new Map();
    for (const entry of entries) {
      const current = subjectCounts.get(Number(entry.subjectId)) || { ...entry, classIds: new Set() };
      current.classIds.add(Number(entry.classId));
      subjectCounts.set(Number(entry.subjectId), current);
    }
    res.json({
      subjects: [...subjectCounts.values()].map((item) => ({
        subjectId: Number(item.subjectId),
        subjectName: item.subjectName,
        classIds: [...item.classIds],
        availableForAllClasses: item.classIds.size === classCount,
      })),
      classes,
    });
  });

  router.get('/timetable-check', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId || !requireManager(req, res)) return;
    const examName = String(req.query.examName || '').trim();
    const academicYear = String(req.query.academicYear || '').trim();
    const term = String(req.query.term || '').trim();
    if (!examName || examName.length > 160 || !academicYear || academicYear.length > 30 || !term || term.length > 60) {
      return res.status(400).json({ error: 'Provide the examination name, academic year, and term to check timetable coverage.' });
    }
    const coverage = await checkTimetableCoverage(pool, schoolId, examName, academicYear, term);
    res.json(coverage);
  });

  router.post('/timetable-exclusions', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId || !requireManager(req, res)) return;
    const examName = String(req.body?.examName || '').trim();
    const academicYear = String(req.body?.academicYear || '').trim();
    const term = String(req.body?.term || '').trim();
    const classId = positiveInteger(req.body?.classId);
    const subjectId = positiveInteger(req.body?.subjectId);
    if (!examName || examName.length > 160 || !academicYear || academicYear.length > 30
      || !term || term.length > 60 || !classId || !subjectId) {
      return res.status(400).json({ error: 'Provide a valid exam, class, and timetable subject.' });
    }
    const [entry] = await pool.query(`
      SELECT 1 FROM timetable_entries t
      JOIN classes c ON c.id = t.class_id AND c.school_id = ?
      JOIN subjects s ON s.id = t.subject_id AND s.school_id = c.school_id
      WHERE t.class_id = ? AND t.subject_id = ? LIMIT 1`,
    [schoolId, classId, subjectId]);
    if (!entry.length) return res.status(400).json({ error: 'The subject is not on this class timetable.' });
    await pool.query(`
      INSERT INTO exam_timetable_exclusions
        (school_id, exam_name, academic_year, term, class_id, subject_id, excluded_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (school_id, exam_name, academic_year, term, class_id, subject_id) DO NOTHING`,
    [schoolId, examName, academicYear, term, classId, subjectId, req.user.sub]);
    res.status(201).json({ message: 'This class subject is marked as not examined.' });
  });

  router.post('/sessions', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    if (!schoolId || !requireManager(req, res)) return;
    const parsed = parseSessionInput(req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const { examName, academicYear, term, examDate, startTime, endTime, classIds, roomIds, subjectId, subjectIds, subjectLabel, examShift, invigilators } = parsed.values;
      await validateTimetableSubjects(connection, schoolId, classIds, subjectIds);
      await validateClassScheduleNoOverlap(connection, schoolId, classIds, examDate, startTime, endTime);
      const [result] = await connection.query(`
        INSERT INTO examination_sessions (school_id, exam_name, academic_year, term, exam_date,
          start_time, end_time, subject_id, subject_label, subject_ids, exam_shift, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?)`,
      [schoolId, examName, academicYear, term, examDate, startTime, endTime, subjectId,
        subjectLabel, JSON.stringify(subjectIds), examShift, req.user.sub]);
      await saveSessionLinks(connection, schoolId, result.insertId, classIds, roomIds);
      await saveInvigilators(connection, schoolId, result.insertId, invigilators);
      await connection.query(`
        INSERT INTO exam_allocation_settings (examination_session_id, school_id, updated_by)
        VALUES (?, ?, ?) ON CONFLICT (examination_session_id) DO NOTHING
        RETURNING examination_session_id`,
      [result.insertId, schoolId, req.user.sub]);
      await insertAudit(connection, schoolId, result.insertId, 'session_created', req.user.sub, { examName });
      await connection.commit();
      res.status(201).json({ id: result.insertId, message: 'Examination session created.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.put('/sessions/:id', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const sessionId = validSessionId(req, res);
    if (!schoolId || !sessionId || !requireManager(req, res)) return;
    const parsed = parseSessionInput(req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const session = await getSession(connection, schoolId, sessionId, true);
      if (!session) {
        await connection.rollback();
        return res.status(404).json({ error: 'Examination session not found.' });
      }
      if (session.status !== 'draft') {
        await connection.rollback();
        return res.status(409).json({ error: 'Reset the current allocation before changing the examination session.' });
      }
      const { examName, academicYear, term, examDate, startTime, endTime, classIds, roomIds, subjectId, subjectIds, subjectLabel, examShift, invigilators } = parsed.values;
      await validateTimetableSubjects(connection, schoolId, classIds, subjectIds);
      await validateClassScheduleNoOverlap(connection, schoolId, classIds, examDate, startTime, endTime, sessionId);
      await connection.query(`
        UPDATE examination_sessions SET exam_name = ?, academic_year = ?, term = ?,
          exam_date = ?, start_time = ?, end_time = ?, subject_id = ?, subject_label = ?,
          subject_ids = ?::jsonb, exam_shift = ?, timetable_published_at = NULL,
          updated_at = CURRENT_TIMESTAMP
        WHERE school_id = ? AND id = ?`,
      [examName, academicYear, term, examDate, startTime, endTime, subjectId, subjectLabel,
        JSON.stringify(subjectIds), examShift, schoolId, sessionId]);
      await saveSessionLinks(connection, schoolId, sessionId, classIds, roomIds);
      await saveInvigilators(connection, schoolId, sessionId, invigilators);
      await insertAudit(connection, schoolId, sessionId, 'session_updated', req.user.sub, {});
      await connection.commit();
      res.json({ message: 'Examination session updated.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.put('/sessions/:id/settings', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const sessionId = validSessionId(req, res);
    if (!schoolId || !sessionId || !requireManager(req, res)) return;
    const settings = req.body?.settings;
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
      return res.status(400).json({ error: 'Provide valid allocation settings.' });
    }
    const normalized = {
      distributionMode: settings.distributionMode === 'keep-together' ? 'keep-together' : 'mix',
      mixClasses: settings.distributionMode ? settings.distributionMode === 'mix' : settings.mixClasses !== false,
      spreadAcrossRooms: settings.spreadAcrossRooms !== false,
      keepClassesTogether: settings.distributionMode ? settings.distributionMode === 'keep-together' : Boolean(settings.keepClassesTogether),
      separateSameClass: Boolean(settings.separateSameClass),
      minimumSameClassGap: Math.max(0, Math.min(8, Number(settings.minimumSameClassGap) || 0)),
      emptySeatEvery: Math.max(0, Math.min(10, Number(settings.emptySeatEvery) || 0)),
      randomizationEnabled: Boolean(settings.randomizationEnabled),
      priorityAccessibility: Boolean(settings.priorityAccessibility),
      blockedSeats: Array.isArray(settings.blockedSeats) ? settings.blockedSeats : [],
    };
    if (normalized.blockedSeats.length > 200 || normalized.blockedSeats.some((seat) => (
      !positiveInteger(seat.roomId) || !positiveInteger(seat.rowNumber) || !positiveInteger(seat.seatNumber)
    ))) {
      return res.status(400).json({ error: 'Provide up to 200 valid room/row/seat exclusions.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const session = await getSession(connection, schoolId, sessionId, true);
      if (!session) {
        await connection.rollback();
        return res.status(404).json({ error: 'Examination session not found.' });
      }
      if (session.status !== 'draft') {
        await connection.rollback();
        return res.status(409).json({ error: 'Reset the current allocation before changing its settings.' });
      }
      const [sessionRooms] = await connection.query(`
        SELECT r.id, r.number_of_rows AS "numberOfRows", r.seats_per_row AS "seatsPerRow", r.capacity
        FROM examination_session_rooms esr
        JOIN examination_rooms r ON r.id = esr.room_id AND r.school_id = esr.school_id
        WHERE esr.school_id = ? AND esr.examination_session_id = ?`,
      [schoolId, sessionId]);
      const roomsById = new Map(sessionRooms.map((room) => [Number(room.id), room]));
      const seenBlockedSeats = new Set();
      for (const seat of normalized.blockedSeats) {
        const room = roomsById.get(Number(seat.roomId));
        const seatKey = `${seat.roomId}:${seat.rowNumber}:${seat.seatNumber}`;
        if (!room || seat.rowNumber > room.numberOfRows || seat.seatNumber > room.seatsPerRow
          || ((seat.rowNumber - 1) * room.seatsPerRow + seat.seatNumber) > room.capacity
          || seenBlockedSeats.has(seatKey)) {
          await connection.rollback();
          return res.status(400).json({ error: 'Every excluded seat must be unique and inside an active room selected for this examination.' });
        }
        seenBlockedSeats.add(seatKey);
      }
      await connection.query(`
        INSERT INTO exam_allocation_settings (examination_session_id, school_id, settings_json, updated_by)
        VALUES (?, ?, ?::jsonb, ?)
        ON CONFLICT (examination_session_id) DO UPDATE
        SET settings_json = EXCLUDED.settings_json, updated_by = EXCLUDED.updated_by,
            updated_at = CURRENT_TIMESTAMP
        RETURNING examination_session_id`,
      [sessionId, schoolId, JSON.stringify(normalized), req.user.sub]);
      await insertAudit(connection, schoolId, sessionId, 'settings_updated', req.user.sub, {});
      await connection.commit();
      res.json({ message: 'Allocation settings saved.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/sessions/:id/clone-settings', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const sessionId = validSessionId(req, res);
    const sourceSessionId = positiveInteger(req.body?.sourceSessionId);
    if (!schoolId || !sessionId || !sourceSessionId || !requireManager(req, res)) return;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [source] = await connection.query(
        'SELECT settings_json AS settings FROM exam_allocation_settings WHERE school_id = ? AND examination_session_id = ?',
        [schoolId, sourceSessionId],
      );
      if (!source.length) {
        await connection.rollback();
        return res.status(404).json({ error: 'The previous examination settings were not found.' });
      }
      await connection.query(`
        INSERT INTO exam_allocation_settings (examination_session_id, school_id, settings_json, updated_by)
        VALUES (?, ?, ?::jsonb, ?)
        ON CONFLICT (examination_session_id) DO UPDATE
        SET settings_json = EXCLUDED.settings_json, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP`,
      [sessionId, schoolId, JSON.stringify(source[0].settings), req.user.sub]);
      await insertAudit(connection, schoolId, sessionId, 'settings_updated', req.user.sub, {
        clonedFromSessionId: sourceSessionId,
      });
      await connection.commit();
      res.json({ message: 'Previous examination settings copied.', settings: source[0].settings });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/sessions/:id/generate', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const sessionId = validSessionId(req, res);
    if (!schoolId || !sessionId || !requireManager(req, res)) return;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const session = await getSession(connection, schoolId, sessionId, true);
      if (!session) {
        await connection.rollback();
        return res.status(404).json({ error: 'Examination session not found.' });
      }
      if (['published', 'completed'].includes(session.status)) {
        await connection.rollback();
        return res.status(409).json({ error: 'Published allocations cannot be overwritten.' });
      }
      if (session.status === 'allocated' && req.body?.replaceExisting !== true) {
        await connection.rollback();
        return res.status(409).json({ error: 'This session already has a draft allocation. Confirm that you want to replace it.' });
      }
      const generated = await buildAllocationPreview(connection, schoolId, sessionId, req.body?.seed);
      const plan = {
        allocations: generated.students,
        ...generated.preview,
      };
      await connection.query('DELETE FROM exam_allocations WHERE school_id = ? AND examination_session_id = ?', [schoolId, sessionId]);
      for (const allocation of plan.allocations) {
        await connection.query(`
          INSERT INTO exam_allocations (school_id, examination_session_id, student_id, room_id,
            row_number, seat_number, seat_label, status, allocated_by)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'allocated', ?)`,
        [schoolId, sessionId, allocation.studentId, allocation.roomId, allocation.rowNumber, allocation.seatNumber, allocation.seatLabel, req.user.sub]);
      }
      await connection.query(`
        UPDATE examination_sessions SET status = 'allocated', updated_at = CURRENT_TIMESTAMP
        WHERE school_id = ? AND id = ?`, [schoolId, sessionId]);
      await insertAudit(connection, schoolId, sessionId, 'allocation_generated', req.user.sub, {
        students: plan.totalStudents,
        allocatedStudents: plan.allocatedStudents,
        unallocatedStudents: plan.unallocatedStudents,
        conflictStudents: plan.conflictStudents,
        capacity: plan.totalCapacity,
        seed: plan.seed,
        separationLimitations: plan.separationLimitations,
      });
      await connection.commit();
      res.json({
        message: 'Student seating allocation generated.',
        totalStudents: plan.totalStudents,
        allocatedStudents: plan.allocatedStudents,
        unallocatedStudents: plan.unallocatedStudents,
        conflictStudents: plan.conflictStudents,
        unallocatedStudentDetails: generated.unallocatedStudents,
        conflicts: generated.conflicts,
        totalCapacity: plan.totalCapacity,
        randomizationSeed: plan.seed,
        separationLimitations: plan.separationLimitations,
      });
    } catch (error) {
      await connection.rollback();
      if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
      throw error;
    } finally {
      connection.release();
    }
  });

  router.patch('/allocations/:id/seat', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const allocationId = positiveInteger(req.params.id);
    if (!schoolId || !requireManager(req, res)) return;
    const roomId = positiveInteger(req.body?.roomId);
    const rowNumber = positiveInteger(req.body?.rowNumber);
    const seatNumber = positiveInteger(req.body?.seatNumber);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!allocationId || !roomId || !rowNumber || !seatNumber) {
      return res.status(400).json({ error: 'Choose a valid room, row and seat.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query(`
        SELECT a.id, a.examination_session_id AS "sessionId", es.status AS "sessionStatus"
        FROM exam_allocations a JOIN examination_sessions es
          ON es.id = a.examination_session_id AND es.school_id = a.school_id
        WHERE a.school_id = ? AND a.id = ? AND es.status IN ('allocated','published') FOR UPDATE`,
      [schoolId, allocationId]);
      const allocation = rows[0];
      if (!allocation) {
        await connection.rollback();
        return res.status(404).json({ error: 'Editable allocation not found.' });
      }
      const [seatRooms] = await connection.query(`
        SELECT r.id, r.seats_per_row AS "seatsPerRow" FROM examination_session_rooms esr
        JOIN examination_rooms r ON r.id = esr.room_id AND r.school_id = esr.school_id
        WHERE esr.school_id = ? AND esr.examination_session_id = ?
          AND r.id = ? AND r.is_active = TRUE AND r.is_broken = FALSE
          AND ? <= r.number_of_rows AND ? <= r.seats_per_row
          AND ((? - 1) * r.seats_per_row + ?) <= r.capacity`,
      [schoolId, allocation.sessionId, roomId, rowNumber, seatNumber, rowNumber, seatNumber]);
      if (!seatRooms.length) {
        await connection.rollback();
        return res.status(400).json({ error: 'That seat is outside the selected active rooms or its capacity.' });
      }
      const [settingRows] = await connection.query(
        'SELECT settings_json AS settings FROM exam_allocation_settings WHERE school_id = ? AND examination_session_id = ?',
        [schoolId, allocation.sessionId],
      );
      const [physicalSeats] = await connection.query(`
        SELECT is_blocked AS "isBlocked", is_broken AS "isBroken"
        FROM exam_room_seats
        WHERE school_id = ? AND room_id = ? AND row_number = ? AND seat_number = ?`,
      [schoolId, roomId, rowNumber, seatNumber]);
      const physicalSeat = physicalSeats[0];
      if (seatIsBlocked(roomId, rowNumber, seatNumber, {
        ...(settingRows[0]?.settings || {}),
        seatsPerRow: seatRooms[0].seatsPerRow,
      })
        || physicalSeat?.isBlocked || physicalSeat?.isBroken) {
        await connection.rollback();
        return res.status(400).json({ error: 'That seat is blocked, broken or reserved by allocation settings.' });
      }
      if (allocation.sessionStatus === 'published' && reason.length < 3) {
        await connection.rollback();
        return res.status(400).json({ error: 'Enter a reason for changing a published seat.' });
      }
      await connection.query(`
        UPDATE exam_allocations SET room_id = ?, row_number = ?, seat_number = ?, seat_label = ?
        WHERE school_id = ? AND id = ?`,
      [roomId, rowNumber, seatNumber, `R${rowNumber}-S${seatNumber}`, schoolId, allocationId]);
      await insertAudit(connection, schoolId, allocation.sessionId, 'seat_adjusted', req.user.sub, { allocationId, roomId, rowNumber, seatNumber, reason: reason || null });
      await connection.commit();
      res.json({ message: 'Student seat updated.' });
    } catch (error) {
      await connection.rollback();
      if (error.code === '23505') return res.status(409).json({ error: 'That seat is already assigned to another student.' });
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/sessions/:id/timetable/publish', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const sessionId = validSessionId(req, res);
    if (!schoolId || !sessionId || !requireManager(req, res)) return;
    const connection = await pool.getConnection();
    let recipients = [];
    let session;
    let timetableRows = [];
    try {
      await connection.beginTransaction();
      session = await getSession(connection, schoolId, sessionId, true);
      if (!session) {
        await connection.rollback();
        return res.status(404).json({ error: 'Examination session not found.' });
      }
      if (session.status === 'completed') {
        await connection.rollback();
        return res.status(409).json({ error: 'A completed examination timetable cannot be published.' });
      }
      const [toPublish] = await connection.query(`
        SELECT id FROM examination_sessions
        WHERE school_id = ? AND exam_name = ? AND academic_year = ? AND term = ?
          AND timetable_published_at IS NULL AND status <> 'completed'
        ORDER BY exam_date, start_time, id`,
      [schoolId, session.examName, session.academicYear, session.term]);
      if (!toPublish.length) {
        await connection.rollback();
        return res.status(409).json({ error: 'This examination timetable is already published.' });
      }
      const sessionIds = toPublish.map((item) => Number(item.id));
      const [uncoveredRooms] = await connection.query(`
        SELECT esr.examination_session_id AS "sessionId", r.room_name AS "roomName"
        FROM examination_session_rooms esr
        JOIN examination_rooms r ON r.id = esr.room_id AND r.school_id = esr.school_id
        LEFT JOIN examination_session_invigilators esi
          ON esi.school_id = esr.school_id AND esi.examination_session_id = esr.examination_session_id
          AND esi.room_id = esr.room_id
        WHERE esr.school_id = ? AND esr.examination_session_id = ANY(?::BIGINT[])
        GROUP BY esr.examination_session_id, r.id
        HAVING COUNT(esi.teacher_id) = 0`,
      [schoolId, sessionIds]);
      if (uncoveredRooms.length) {
        await connection.rollback();
        return res.status(409).json({
          error: 'Assign at least one invigilator to every selected room before publishing.',
          roomsWithoutInvigilators: uncoveredRooms,
        });
      }
      const coverage = await checkTimetableCoverage(
        connection, schoolId, session.examName, session.academicYear, session.term,
      );
      if (!coverage.complete) {
        await connection.rollback();
        return res.status(409).json({
          error: 'Schedule or explicitly exclude every subject on the school timetable before publishing.',
          missingSubjects: coverage.missingSubjects,
        });
      }
      const [invigilatorAssignments] = await connection.query(`
        SELECT u.id, u.full_name AS "fullName", u.email,
          es.subject_label AS "subjectLabel", es.exam_date AS "examDate",
          es.exam_shift AS "examShift", es.start_time AS "startTime",
          es.end_time AS "endTime", r.room_name AS "roomName"
        FROM examination_session_invigilators esi
        JOIN users u ON u.id = esi.teacher_id AND u.school_id = esi.school_id AND u.is_active = TRUE
        JOIN examination_sessions es
          ON es.id = esi.examination_session_id AND es.school_id = esi.school_id
        LEFT JOIN examination_rooms r ON r.id = esi.room_id AND r.school_id = esi.school_id
        WHERE esi.school_id = ? AND esi.examination_session_id = ANY(?::BIGINT[])
        ORDER BY u.id, es.exam_date, es.start_time`,
      [schoolId, sessionIds]);
      const recipientsById = new Map();
      for (const assignment of invigilatorAssignments) {
        const recipient = recipientsById.get(Number(assignment.id)) || {
          id: Number(assignment.id),
          fullName: assignment.fullName,
          email: assignment.email,
          assignments: [],
        };
        recipient.assignments.push(assignment);
        recipientsById.set(recipient.id, recipient);
      }
      recipients = [...recipientsById.values()];
      timetableRows = toPublish;
      await connection.query(`
        UPDATE examination_sessions SET timetable_published_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE school_id = ? AND id = ANY(?::BIGINT[])`, [schoolId, sessionIds]);
      const message = `${session.examName} timetable is published. Sign in to view your assigned rooms and examination times.`;
      for (const recipient of recipients) {
        await connection.query(`
          INSERT INTO notifications (recipient_id, channel, title, message, sent_at)
          VALUES (?, 'in_app', ?, ?, CURRENT_TIMESTAMP)`,
        [recipient.id, 'Examination invigilation assignment', message]);
      }
      for (const row of toPublish) {
        await insertAudit(connection, schoolId, Number(row.id), 'timetable_published', req.user.sub, {
          invigilatorCount: recipients.length,
        });
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    let emailFailedCount = 0;
    for (const recipient of recipients) {
      if (!recipient.email || typeof sendEmail !== 'function') {
        emailFailedCount += 1;
        continue;
      }
      try {
        const delivery = await sendEmail({
          to: recipient.email,
          subject: `Examination invigilation: ${session.examName}`,
          text: `Hello ${recipient.fullName},\n\nThe ${session.examName} timetable is published. Your room assignments:\n${recipient.assignments.map((item) => `${item.subjectLabel || 'Examination'} — ${item.examDate} (${item.examShift}), ${item.startTime}-${item.endTime}${item.roomName ? `, ${item.roomName}` : ''}`).join('\n')}\n\nSign in to the school system to view the full timetable and manage room attendance.`,
        });
        if (!delivery) emailFailedCount += 1;
      } catch {
        emailFailedCount += 1;
      }
    }
    res.json({
      message: 'Examination timetable published.',
      notifiedInvigilatorCount: recipients.length,
      publishedSessionCount: timetableRows.length,
      emailFailedCount,
    });
  });

  router.get('/sessions/:id/attendance', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const sessionId = validSessionId(req, res);
    if (!schoolId || !sessionId) return;
    const [sessionRows] = await pool.query(`
      SELECT id, exam_name AS "examName", exam_date AS "examDate",
        start_time AS "startTime", end_time AS "endTime", exam_shift AS "examShift",
        status, timetable_published_at AS "timetablePublishedAt"
      FROM examination_sessions WHERE school_id = ? AND id = ?`, [schoolId, sessionId]);
    const session = sessionRows[0];
    if (!session) return res.status(404).json({ error: 'Examination session not found.' });
    const isManager = MANAGER_ROLES.has(req.user?.role);
    if (!isManager) {
      const [assignments] = await pool.query(`
        SELECT 1 FROM examination_session_invigilators
        WHERE school_id = ? AND examination_session_id = ? AND teacher_id = ? LIMIT 1`,
      [schoolId, sessionId, req.user.sub]);
      if (!assignments.length) return res.status(403).json({ error: 'You are not assigned to this examination.' });
    }
    const [rooms] = await pool.query(`
      SELECT DISTINCT r.id, r.room_name AS "roomName", r.room_code AS "roomCode"
      FROM examination_session_rooms esr
      JOIN examination_rooms r ON r.id = esr.room_id AND r.school_id = esr.school_id
      LEFT JOIN examination_session_invigilators esi
        ON esi.school_id = esr.school_id AND esi.examination_session_id = esr.examination_session_id
        AND esi.room_id = r.id
      WHERE esr.school_id = ? AND esr.examination_session_id = ?
        AND (? = TRUE OR esi.teacher_id = ?)
      ORDER BY r.room_name`, [schoolId, sessionId, isManager, req.user.sub]);
    const [students] = await pool.query(`
      SELECT DISTINCT ON (a.room_id, a.student_id)
        a.room_id AS "roomId", a.student_id AS "studentId",
        s.full_name AS "fullName", s.admission_number AS "admissionNumber",
        c.name AS "className", a.seat_label AS "seatLabel", attendance.status
      FROM exam_allocations a
      JOIN students s ON s.id = a.student_id AND s.school_id = a.school_id
      JOIN student_classes sc ON sc.student_id = s.id AND sc.school_id = s.school_id
      JOIN examination_session_classes esc ON esc.class_id = sc.class_id
        AND esc.school_id = sc.school_id AND esc.examination_session_id = a.examination_session_id
      JOIN classes c ON c.id = esc.class_id AND c.school_id = esc.school_id
      LEFT JOIN exam_room_attendance attendance
        ON attendance.school_id = a.school_id
        AND attendance.examination_session_id = a.examination_session_id
        AND attendance.room_id = a.room_id AND attendance.student_id = a.student_id
      WHERE a.school_id = ? AND a.examination_session_id = ?
        AND (? = TRUE OR EXISTS (
          SELECT 1 FROM examination_session_invigilators esi
          WHERE esi.school_id = a.school_id AND esi.examination_session_id = a.examination_session_id
            AND esi.room_id = a.room_id AND esi.teacher_id = ?
        ))
      ORDER BY a.room_id, a.student_id, c.name`,
    [schoolId, sessionId, isManager, req.user.sub]);
    const [signatures] = await pool.query(`
      SELECT room_id AS "roomId", invigilator_id AS "invigilatorId",
        signature_data AS "signatureData", signed_at AS "signedAt"
      FROM exam_room_signatures
      WHERE school_id = ? AND examination_session_id = ?`,
    [schoolId, sessionId]);
    const [myAssignments] = await pool.query(`
      SELECT room_id AS "roomId" FROM examination_session_invigilators
      WHERE school_id = ? AND examination_session_id = ? AND teacher_id = ?`,
    [schoolId, sessionId, req.user.sub]);
    const assignedRoomIds = new Set(myAssignments.map((item) => Number(item.roomId)));
    res.json({
      session,
      rooms: rooms.map((room) => ({
        ...room,
        assignedToMe: assignedRoomIds.has(Number(room.id)),
        students: students.filter((student) => Number(student.roomId) === Number(room.id)),
        signatures: signatures.filter((signature) => Number(signature.roomId) === Number(room.id)),
      })),
    });
  });

  router.put('/sessions/:id/attendance', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const sessionId = validSessionId(req, res);
    if (!schoolId || !sessionId) return;
    const roomId = positiveInteger(req.body?.roomId);
    const signatureData = String(req.body?.signatureData || '');
    const attendanceRows = req.body?.students;
    if (!roomId || !Array.isArray(attendanceRows) || !attendanceRows.length || !isPngSignature(signatureData)) {
      return res.status(400).json({ error: 'Provide a room, a complete attendance list, and a valid PNG signature.' });
    }
    const studentIds = attendanceRows.map((item) => positiveInteger(item.studentId));
    if (studentIds.some((id) => !id) || new Set(studentIds).size !== studentIds.length
      || attendanceRows.some((item) => !['present', 'absent'].includes(item.status))) {
      return res.status(400).json({ error: 'Attendance must contain unique allocated students marked present or absent.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const session = await getSession(connection, schoolId, sessionId, true);
      if (!session) {
        await connection.rollback();
        return res.status(404).json({ error: 'Examination session not found.' });
      }
      if (!['published', 'completed'].includes(session.status)) {
        await connection.rollback();
        return res.status(409).json({ error: 'Publish the seating plan before taking room attendance.' });
      }
      const [assignment] = await connection.query(`
        SELECT 1 FROM examination_session_invigilators
        WHERE school_id = ? AND examination_session_id = ? AND room_id = ? AND teacher_id = ?
        LIMIT 1`, [schoolId, sessionId, roomId, req.user.sub]);
      if (!assignment.length) {
        await connection.rollback();
        return res.status(403).json({ error: 'Only an invigilator assigned to this room can sign and record its attendance.' });
      }
      const [roster] = await connection.query(`
        SELECT student_id AS "studentId" FROM exam_allocations
        WHERE school_id = ? AND examination_session_id = ? AND room_id = ?`,
      [schoolId, sessionId, roomId]);
      const rosterIds = new Set(roster.map((item) => Number(item.studentId)));
      if (rosterIds.size !== studentIds.length || studentIds.some((id) => !rosterIds.has(id))) {
        await connection.rollback();
        return res.status(400).json({ error: 'Attendance must include every student allocated to this room and no others.' });
      }
      for (const item of attendanceRows) {
        await connection.query(`
          INSERT INTO exam_room_attendance
            (school_id, examination_session_id, room_id, student_id, status, recorded_by)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT (examination_session_id, room_id, student_id) DO UPDATE
          SET status = EXCLUDED.status, recorded_by = EXCLUDED.recorded_by,
              recorded_at = CURRENT_TIMESTAMP`,
        [schoolId, sessionId, roomId, Number(item.studentId), item.status, req.user.sub]);
      }
      await connection.query(`
        INSERT INTO exam_room_signatures
          (school_id, examination_session_id, room_id, invigilator_id, signature_data)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (examination_session_id, room_id, invigilator_id) DO UPDATE
        SET signature_data = EXCLUDED.signature_data, signed_at = CURRENT_TIMESTAMP`,
      [schoolId, sessionId, roomId, req.user.sub, signatureData]);
      await insertAudit(connection, schoolId, sessionId, 'room_attendance_saved', req.user.sub, {
        roomId, presentCount: attendanceRows.filter((item) => item.status === 'present').length,
        absentCount: attendanceRows.filter((item) => item.status === 'absent').length,
      });
      await connection.commit();
      res.json({ message: 'Room attendance and invigilator signature saved.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/sessions/:id/publish', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const sessionId = validSessionId(req, res);
    if (!schoolId || !sessionId || !requireManager(req, res)) return;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const session = await getSession(connection, schoolId, sessionId, true);
      if (!session) {
        await connection.rollback();
        return res.status(404).json({ error: 'Examination session not found.' });
      }
      if (session.status !== 'allocated') {
        await connection.rollback();
        return res.status(409).json({ error: 'Generate an allocation before publishing it.' });
      }
      const students = await getParticipatingStudents(connection, schoolId, sessionId);
      const conflicts = await findExamConflicts(connection, schoolId, session, students);
      const [allocationRows] = await connection.query(
        'SELECT student_id AS "studentId" FROM exam_allocations WHERE school_id = ? AND examination_session_id = ?',
        [schoolId, sessionId],
      );
      const allocatedStudentIds = new Set(allocationRows.map((allocation) => Number(allocation.studentId)));
      const unallocatedStudents = students.filter((student) => !allocatedStudentIds.has(Number(student.id)));
      if (unallocatedStudents.length || conflicts.length) {
        await connection.rollback();
        return res.status(409).json({
          error: 'Resolve examination conflicts and allocate every participating student before publishing.',
          unallocatedCount: unallocatedStudents.length,
          unallocatedStudents,
          conflictCount: conflicts.length,
          conflicts,
        });
      }
      await connection.query(`
        UPDATE exam_allocations SET status = 'published'
        WHERE school_id = ? AND examination_session_id = ?`, [schoolId, sessionId]);
      await connection.query(`
        UPDATE examination_sessions SET status = 'published', updated_at = CURRENT_TIMESTAMP
        WHERE school_id = ? AND id = ?`, [schoolId, sessionId]);
      await insertAudit(connection, schoolId, sessionId, 'allocation_published', req.user.sub, {});
      await connection.commit();
      res.json({ message: 'Examination seating allocation published.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.patch('/sessions/:id/status', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const sessionId = validSessionId(req, res);
    if (!schoolId || !sessionId || !requireManager(req, res)) return;
    if (req.body?.status !== 'completed') {
      return res.status(400).json({ error: 'The only supported session status change is marking a published examination completed.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const session = await getSession(connection, schoolId, sessionId, true);
      if (!session) {
        await connection.rollback();
        return res.status(404).json({ error: 'Examination session not found.' });
      }
      if (session.status !== 'published') {
        await connection.rollback();
        return res.status(409).json({ error: 'Only a published examination can be marked completed.' });
      }
      await connection.query(`
        UPDATE examination_sessions SET status = 'completed', updated_at = CURRENT_TIMESTAMP
        WHERE school_id = ? AND id = ?`, [schoolId, sessionId]);
      await insertAudit(connection, schoolId, sessionId, 'session_completed', req.user.sub, {});
      await connection.commit();
      res.json({ message: 'Examination session marked completed.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.post('/sessions/:id/reset', async (req, res) => {
    const schoolId = schoolIdFor(req, res);
    const sessionId = validSessionId(req, res);
    if (!schoolId || !sessionId || !requireManager(req, res)) return;
    if (req.body?.confirmation !== true) return res.status(400).json({ error: 'Confirm that you want to reset this session allocation.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const session = await getSession(connection, schoolId, sessionId, true);
      if (!session) {
        await connection.rollback();
        return res.status(404).json({ error: 'Examination session not found.' });
      }
      await connection.query('DELETE FROM exam_allocations WHERE school_id = ? AND examination_session_id = ?', [schoolId, sessionId]);
      await connection.query(`
        UPDATE examination_sessions SET status = 'draft', updated_at = CURRENT_TIMESTAMP
        WHERE school_id = ? AND id = ?`, [schoolId, sessionId]);
      await insertAudit(connection, schoolId, sessionId, 'allocation_reset', req.user.sub, { previousStatus: session.status });
      await connection.commit();
      res.json({ message: 'Allocation reset. The session is now a draft.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  return router;
}

module.exports = { createExamAllocationRouter, createSeatPlan, interleaveClasses };
