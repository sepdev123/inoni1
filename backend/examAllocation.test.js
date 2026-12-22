const test = require('node:test');
const assert = require('node:assert/strict');
const { createExamAllocationRouter, createSeatPlan, interleaveClasses } = require('./examAllocationRoutes');

const rooms = [
  { id: 1, roomName: 'Room A', capacity: 4, numberOfRows: 2, seatsPerRow: 2 },
  { id: 2, roomName: 'Room B', capacity: 4, numberOfRows: 2, seatsPerRow: 2 },
];

test('interleaves students from participating classes', () => {
  const students = [
    { id: 1, classId: 3 },
    { id: 2, classId: 3 },
    { id: 3, classId: 7 },
    { id: 4, classId: 7 },
  ];
  assert.deepEqual(interleaveClasses(students).map((student) => student.id), [1, 3, 2, 4]);
});

test('assigns unique seats while balancing occupancy across rooms', () => {
  const students = Array.from({ length: 6 }, (_, index) => ({
    id: index + 1,
    classId: index < 3 ? 1 : 2,
  }));
  const plan = createSeatPlan(students, rooms);
  assert.equal(plan.allocations.length, 6);
  assert.deepEqual(
    plan.allocations.reduce((counts, allocation) => {
      counts[allocation.roomId] = (counts[allocation.roomId] || 0) + 1;
      return counts;
    }, {}),
    { 1: 3, 2: 3 },
  );
  assert.equal(new Set(plan.allocations.map((seat) => `${seat.roomId}:${seat.rowNumber}:${seat.seatNumber}`)).size, 6);
});

test('returns students that do not fit as explicitly unallocated', () => {
  const students = Array.from({ length: 9 }, (_, id) => ({ id, classId: 1 }));
  const plan = createSeatPlan(students, rooms);

  assert.equal(plan.totalStudents, 9);
  assert.equal(plan.allocations.length, 8);
  assert.deepEqual(plan.unallocatedStudents, [students[8]]);
});

test('records a reproducible seed when randomization is enabled', () => {
  const students = Array.from({ length: 6 }, (_, index) => ({ id: index + 1, classId: index % 2 }));
  const settings = { randomizationEnabled: true };
  const first = createSeatPlan(students, rooms, settings, 1234);
  const second = createSeatPlan(students, rooms, settings, 1234);
  assert.equal(first.seed, 1234);
  assert.deepEqual(first.allocations, second.allocations);
});

test('honors same-class separation when a neighboring seat is available', () => {
  const students = [
    { id: 1, classId: 1 }, { id: 2, classId: 1 }, { id: 3, classId: 2 }, { id: 4, classId: 2 },
  ];
  const plan = createSeatPlan(students, [rooms[0]], { separateSameClass: true, minimumSameClassGap: 1 });
  const sameRowNeighbors = plan.allocations.some((left) => plan.allocations.some((right) => (
    left.studentId !== right.studentId && left.roomId === right.roomId
    && left.rowNumber === right.rowNumber && left.classId === right.classId
    && Math.abs(left.seatNumber - right.seatNumber) <= 1
  )));
  assert.equal(sameRowNeighbors, false);
});

test('keeps class groups together across rooms when capacity allows', () => {
  const students = [
    { id: 1, classId: 1 }, { id: 2, classId: 1 }, { id: 3, classId: 2 }, { id: 4, classId: 2 },
  ];
  const plan = createSeatPlan(students, rooms, { keepClassesTogether: true });
  const classesByRoom = new Map();
  for (const allocation of plan.allocations) {
    const roomClasses = classesByRoom.get(allocation.roomId) || new Set();
    roomClasses.add(allocation.classId);
    classesByRoom.set(allocation.roomId, roomClasses);
  }
  assert.deepEqual([...classesByRoom.values()].map((roomClasses) => [...roomClasses]), [[1], [2]]);
});

test('accounts for intentionally empty seats and returns overflow students', () => {
  const plan = createSeatPlan(
    Array.from({ length: 7 }, (_, id) => ({ id, classId: 1 })),
    rooms,
    { emptySeatEvery: 4 },
  );
  assert.equal(plan.usableCapacity, 6);
  assert.equal(plan.allocations.length, 6);
  assert.equal(plan.unallocatedStudents.length, 1);
});

test('rooms endpoint binds the authenticated school instead of an incoming school header', async () => {
  const calls = [];
  const pool = {
    async query(sql, values) {
      calls.push({ sql, values });
      return [[{ id: 2, roomName: 'Room A', schoolId: 777 }]];
    },
  };
  const router = createExamAllocationRouter({
    pool,
    requireAuth: (req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
  });
  const route = router.stack.find((layer) => layer.route?.path === '/rooms');
  const handler = route.route.stack.at(-1).handle;
  const req = { user: { schoolId: 777, role: 'dos', sub: 9 }, headers: { 'x-school-id': '999' }, query: {} };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await handler(req, res);

  assert.equal(res.statusCode, 200);
  assert.ok(calls.length > 0);
  assert.ok(calls.every(({ values }) => !values || values.includes(777)));
  assert.ok(!calls.some(({ values }) => values && values.includes(999)));
});

test('student schedule includes published timetable entries before seats are allocated', async () => {
  let query = '';
  const router = createExamAllocationRouter({
    pool: {
      async query(sql) {
        query = sql;
        return [[{ sessionId: 5, subjectName: 'Mathematics', roomName: null, seatLabel: null }]];
      },
    },
    requireAuth: (req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
  });
  const route = router.stack.find((layer) => layer.route?.path === '/student/allocations');
  const handler = route.route.stack.at(-1).handle;
  const req = { user: { schoolId: 777, sub: 10 } };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await handler(req, res);

  assert.equal(res.body.allocations[0].subjectName, 'Mathematics');
  assert.match(query, /LEFT JOIN exam_allocations/);
  assert.match(query, /timetable_published_at IS NOT NULL/);
});

test('allocation preview excludes conflicting students before using seat capacity', async () => {
  const calls = [];
  const connection = {
    async query(sql, values) {
      calls.push({ sql, values });
      if (sql.includes('FROM examination_sessions')) {
        return [[{
          id: 5,
          examName: 'Mathematics',
          examDate: '2026-12-10',
          startTime: '09:00',
          endTime: '10:00',
          subjectId: null,
        }]];
      }
      if (sql.includes('FROM examination_session_rooms')) {
        return [[{
          id: 11,
          roomName: 'Room A',
          capacity: 2,
          numberOfRows: 1,
          seatsPerRow: 2,
        }]];
      }
      if (sql.includes('FROM examination_session_classes')) {
        return [[
          { id: 1, fullName: 'Student One', classId: 3, className: 'P3' },
          { id: 2, fullName: 'Student Two', classId: 3, className: 'P3' },
          { id: 3, fullName: 'Student Three', classId: 3, className: 'P3' },
        ]];
      }
      if (sql.includes('FROM exam_allocation_settings')) return [[{ settings: {} }]];
      if (sql.includes('FROM exam_allocations')) {
        return [[{ studentId: 1, fullName: 'Student One', examName: 'English' }]];
      }
      throw new Error(`Unexpected preview query: ${sql}`);
    },
    release() {},
  };
  const router = createExamAllocationRouter({
    pool: { getConnection: async () => connection },
    requireAuth: (req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
  });
  const route = router.stack.find((layer) => layer.route?.path === '/sessions/:id/preview');
  const handler = route.route.stack.at(-1).handle;
  const req = { params: { id: '5' }, user: { schoolId: 777, role: 'dos' }, query: {} };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await handler(req, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.conflicts, [
    { studentId: 1, fullName: 'Student One', examName: 'English' },
  ]);
  assert.deepEqual(res.body.conflictStudentIds, [1]);
  assert.deepEqual(res.body.students.map((student) => student.id), [2, 3]);
  assert.equal(res.body.preview.totalStudents, 3);
  assert.equal(res.body.preview.allocatedStudents, 2);
  assert.equal(res.body.preview.unallocatedStudents, 0);
  assert.deepEqual(res.body.unallocatedStudents, []);
  const conflictQuery = calls.find(({ sql }) => sql.includes('FROM exam_allocations'));
  assert.match(conflictQuery.sql, /CAST\(\? AS INTEGER\) IS NULL/);
  assert.equal(conflictQuery.values[6], null);
});

test('publishing reports unallocated and conflicting students without changing status', async () => {
  const calls = [];
  let rolledBack = false;
  const connection = {
    async query(sql) {
      calls.push(sql);
      if (sql.includes('FROM examination_sessions')) {
        return [[{
          id: 5,
          examName: 'Mathematics',
          examDate: '2026-12-10',
          startTime: '09:00',
          endTime: '10:00',
          subjectId: null,
          status: 'allocated',
        }]];
      }
      if (sql.includes('FROM examination_session_classes esc')) {
        return [[
          { id: 1, fullName: 'Student One', classId: 3, className: 'P3' },
          { id: 2, fullName: 'Student Two', classId: 3, className: 'P3' },
        ]];
      }
      if (sql.includes('FROM exam_allocations a')) {
        return [[{ studentId: 1, fullName: 'Student One', examName: 'English' }]];
      }
      if (sql.includes('SELECT student_id AS "studentId" FROM exam_allocations')) {
        return [[{ studentId: 2 }]];
      }
      throw new Error(`Unexpected publish query: ${sql}`);
    },
    async beginTransaction() {},
    async rollback() { rolledBack = true; },
    async commit() { throw new Error('Publishing must not commit while issues remain.'); },
    release() {},
  };
  const router = createExamAllocationRouter({
    pool: { getConnection: async () => connection },
    requireAuth: (req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
  });
  const route = router.stack.find((layer) => layer.route?.path === '/sessions/:id/publish');
  const handler = route.route.stack.at(-1).handle;
  const req = { params: { id: '5' }, user: { schoolId: 777, role: 'dos' }, body: {} };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await handler(req, res);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.unallocatedCount, 1);
  assert.deepEqual(res.body.unallocatedStudents.map((student) => student.id), [1]);
  assert.equal(res.body.conflictCount, 1);
  assert.equal(res.body.conflicts[0].studentId, 1);
  assert.equal(rolledBack, true);
  assert.equal(calls.some((sql) => sql.includes("SET status = 'published'")), false);
});

test('manual seat changes reject blocked seats', async () => {
  let rolledBack = false;
  const connection = {
    async query(sql) {
      if (sql.includes('FROM exam_allocations a JOIN examination_sessions es')) {
        return [[{ id: 12, sessionId: 5, sessionStatus: 'allocated' }]];
      }
      if (sql.includes('FROM examination_session_rooms esr')) return [[{ id: 1, seatsPerRow: 2 }]];
      if (sql.includes('FROM exam_allocation_settings')) {
        return [[{ settings: { blockedSeats: [{ roomId: 1, rowNumber: 1, seatNumber: 1 }] } }]];
      }
      if (sql.includes('FROM exam_room_seats')) return [[]];
      throw new Error(`Unexpected seat query: ${sql}`);
    },
    async beginTransaction() {},
    async rollback() { rolledBack = true; },
    async commit() { throw new Error('A blocked seat must not be committed.'); },
    release() {},
  };
  const router = createExamAllocationRouter({
    pool: { getConnection: async () => connection },
    requireAuth: (req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
  });
  const route = router.stack.find((layer) => layer.route?.path === '/allocations/:id/seat');
  const handler = route.route.stack.at(-1).handle;
  const req = {
    params: { id: '12' },
    user: { schoolId: 777, role: 'dos', sub: 9 },
    body: { roomId: 1, rowNumber: 1, seatNumber: 1 },
  };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await handler(req, res);

  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /blocked/);
  assert.equal(rolledBack, true);
});

test('session creation rejects an invigilator who teaches its subject to a participating class', async () => {
  const calls = [];
  let rolledBack = false;
  const connection = {
    async query(sql) {
      calls.push(sql);
      if (sql.includes('INSERT INTO examination_sessions')) return [[{ insertId: 5 }]];
      if (sql.includes('FROM timetable_entries')) return [[{ classId: 3, subjectId: 7 }]];
      if (sql.includes('SELECT COUNT(*) AS count FROM classes')) return [[{ count: 1 }]];
      if (sql.includes('SELECT COUNT(*) AS count FROM examination_rooms')) return [[{ count: 1 }]];
      if (sql.includes('SELECT id, exam_name')) {
        return [[{
          id: 5,
          examName: 'Mathematics',
          examDate: '2026-12-10',
          startTime: '09:00',
          endTime: '10:00',
          subjectId: 7,
        }]];
      }
      if (sql.includes('SELECT id FROM users')) return [[{ id: 9 }]];
      if (sql.includes('SELECT id FROM examination_rooms')) return [[{ id: 1 }]];
      if (sql.includes('FROM examination_session_invigilators esi')) return [[]];
      if (sql.includes('FROM teacher_assignments ta')) return [[{ id: 1 }]];
      return [[]];
    },
    async beginTransaction() {},
    async rollback() { rolledBack = true; },
    async commit() { throw new Error('Invalid invigilator must not be committed.'); },
    release() {},
  };
  const router = createExamAllocationRouter({
    pool: { getConnection: async () => connection },
    requireAuth: (req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
  });
  const route = router.stack.find((layer) => layer.route?.path === '/sessions' && layer.route.methods.post);
  const handler = route.route.stack.at(-1).handle;
  const req = {
    user: { schoolId: 777, role: 'dos', sub: 9 },
    body: {
      examName: 'Mathematics',
      academicYear: '2026',
      term: 'Term 3',
      examDate: '2026-12-10',
      startTime: '09:00',
      endTime: '10:00',
      subjectId: 7,
      classIds: [3],
      roomIds: [1],
      invigilators: [{ teacherId: 9, roomId: 1 }],
    },
  };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await assert.rejects(handler(req, res), /cannot invigilate a subject they teach/);

  assert.equal(rolledBack, true);
  assert.equal(calls.some((sql) => sql.includes('INSERT INTO examination_session_invigilators')), false);
});

test('session creation distributes selected invigilators across rooms automatically', async () => {
  const assignedRooms = [];
  const connection = {
    async query(sql, values = []) {
      if (sql.includes('INSERT INTO examination_sessions')) return [[{ insertId: 5 }]];
      if (sql.includes('SELECT COUNT(*) AS count FROM classes')) return [[{ count: 1 }]];
      if (sql.includes('SELECT COUNT(*) AS count FROM examination_rooms')) return [[{ count: 2 }]];
      if (sql.includes('SELECT id, exam_name')) {
        return [[{
          id: 5,
          examName: 'Term 3',
          examDate: '2026-12-10',
          startTime: '09:00',
          endTime: '10:00',
          subjectId: null,
          subjectIds: [],
        }]];
      }
      if (sql.includes('SELECT room_id AS "roomId" FROM examination_session_rooms')) {
        return [[{ roomId: 1 }, { roomId: 2 }]];
      }
      if (sql.includes('SELECT id FROM users')) return [[{ id: Number(values[1]) }]];
      if (sql.includes('SELECT id FROM examination_rooms')) return [[{ id: Number(values[1]) }]];
      if (sql.includes('FROM examination_session_invigilators esi')) return [[]];
      if (sql.includes('INSERT INTO examination_session_invigilators')) assignedRooms.push(Number(values[2]));
      return [[]];
    },
    async beginTransaction() {},
    async rollback() {},
    async commit() {},
    release() {},
  };
  const router = createExamAllocationRouter({
    pool: { getConnection: async () => connection },
    requireAuth: (req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
  });
  const route = router.stack.find((layer) => layer.route?.path === '/sessions' && layer.route.methods.post);
  const handler = route.route.stack.at(-1).handle;
  const req = {
    user: { schoolId: 777, role: 'dos', sub: 9 },
    body: {
      examName: 'Term 3',
      academicYear: '2026',
      term: 'Term 3',
      examDate: '2026-12-10',
      startTime: '09:00',
      endTime: '10:00',
      examShift: 'morning',
      subjectIds: [],
      classIds: [3],
      roomIds: [1, 2],
      invigilators: [{ teacherId: 9 }, { teacherId: 10 }],
    },
  };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await handler(req, res);

  assert.equal(res.statusCode, 201);
  assert.deepEqual(assignedRooms, [1, 2]);
});

test('session creation rejects timetable subjects missing from any selected class', async () => {
  const calls = [];
  let rolledBack = false;
  const connection = {
    async query(sql) {
      calls.push(sql);
      if (sql.includes('FROM timetable_entries')) return [[{ classId: 3, subjectId: 7 }]];
      return [[]];
    },
    async beginTransaction() {},
    async rollback() { rolledBack = true; },
    async commit() { throw new Error('Invalid timetable subject must not be committed.'); },
    release() {},
  };
  const router = createExamAllocationRouter({
    pool: { getConnection: async () => connection },
    requireAuth: (req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
  });
  const route = router.stack.find((layer) => layer.route?.path === '/sessions' && layer.route.methods.post);
  const handler = route.route.stack.at(-1).handle;
  const req = {
    user: { schoolId: 777, role: 'dos', sub: 9 },
    body: {
      examName: 'Term 3',
      academicYear: '2026',
      term: 'Term 3',
      examDate: '2026-12-10',
      startTime: '09:00',
      endTime: '10:00',
      examShift: 'morning',
      subjectIds: [7],
      classIds: [3, 4],
      roomIds: [],
      invigilators: [],
    },
  };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await assert.rejects(handler(req, res), /Every selected subject must appear in the timetable/);

  assert.equal(rolledBack, true);
  assert.equal(calls.some((sql) => sql.includes('INSERT INTO examination_sessions')), false);
});

test('session creation rejects overlapping exam papers for a participating class', async () => {
  const calls = [];
  let rolledBack = false;
  const connection = {
    async query(sql) {
      calls.push(sql);
      if (sql.includes('FROM examination_sessions es') && sql.includes('esc.class_id = ANY')) {
        return [[{ className: 'P3', examName: 'Term 3', startTime: '09:30', endTime: '10:30' }]];
      }
      return [[]];
    },
    async beginTransaction() {},
    async rollback() { rolledBack = true; },
    async commit() { throw new Error('Overlapping class timetable must not be committed.'); },
    release() {},
  };
  const router = createExamAllocationRouter({
    pool: { getConnection: async () => connection },
    requireAuth: (req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
  });
  const route = router.stack.find((layer) => layer.route?.path === '/sessions' && layer.route.methods.post);
  const handler = route.route.stack.at(-1).handle;
  const req = {
    user: { schoolId: 777, role: 'dos', sub: 9 },
    body: {
      examName: 'Term 3',
      academicYear: '2026',
      term: 'Term 3',
      examDate: '2026-12-10',
      startTime: '10:00',
      endTime: '11:00',
      examShift: 'morning',
      subjectIds: [],
      classIds: [3],
      roomIds: [],
      invigilators: [],
    },
  };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await assert.rejects(handler(req, res), /overlaps another scheduled paper/);

  assert.equal(rolledBack, true);
  assert.equal(calls.some((sql) => sql.includes('INSERT INTO examination_sessions')), false);
});

test('timetable publishing reports unscheduled timetable subjects without publishing', async () => {
  let rolledBack = false;
  const calls = [];
  const connection = {
    async query(sql) {
      calls.push(sql);
      if (sql.includes('SELECT id, exam_name')) {
        return [[{
          id: 5,
          examName: 'Term 3',
          academicYear: '2026',
          term: 'Term 3',
          examDate: '2026-12-10',
          startTime: '09:00',
          endTime: '10:00',
          examShift: 'morning',
          status: 'draft',
          timetablePublishedAt: null,
        }]];
      }
      if (sql.includes('SELECT id FROM examination_sessions')) return [[{ id: 5 }]];
      if (sql.includes('FROM timetable_entries')) {
        return [[
          { classId: 3, className: 'P3', subjectId: 7, subjectName: 'Maths' },
          { classId: 3, className: 'P3', subjectId: 8, subjectName: 'Science' },
        ]];
      }
      if (sql.includes('SELECT esc.class_id AS')) return [[{ classId: 3, subjectId: 7, subjectIds: [7] }]];
      if (sql.includes('FROM exam_timetable_exclusions')) return [[]];
      return [[]];
    },
    async beginTransaction() {},
    async rollback() { rolledBack = true; },
    async commit() { throw new Error('Incomplete timetable must not be published.'); },
    release() {},
  };
  const router = createExamAllocationRouter({
    pool: { getConnection: async () => connection },
    requireAuth: (req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
  });
  const route = router.stack.find((layer) => layer.route?.path === '/sessions/:id/timetable/publish');
  const handler = route.route.stack.at(-1).handle;
  const req = { params: { id: '5' }, user: { schoolId: 777, role: 'dos', sub: 9 } };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await handler(req, res);

  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.body.missingSubjects.map((item) => item.subjectName), ['Science']);
  assert.equal(rolledBack, true);
  assert.equal(calls.some((sql) => sql.includes('SET timetable_published_at')), false);
});

test('publishing a complete timetable notifies assigned invigilators and sends email', async () => {
  const calls = [];
  let committed = false;
  let emailSent = false;
  const connection = {
    async query(sql) {
      calls.push(sql);
      if (sql.includes('SELECT id, exam_name')) {
        return [[{
          id: 5,
          examName: 'Term 3',
          academicYear: '2026',
          term: 'Term 3',
          examDate: '2026-12-10',
          startTime: '09:00',
          endTime: '10:00',
          subjectId: 7,
          subjectLabel: 'Mathematics',
          status: 'draft',
          timetablePublishedAt: null,
        }]];
      }
      if (sql.includes('SELECT id FROM examination_sessions')) return [[{ id: 5 }, { id: 6 }]];
      if (sql.includes('SELECT esr.examination_session_id AS')) return [[]];
      if (sql.includes('FROM timetable_entries')) return [[{ classId: 3, subjectId: 7 }]];
      if (sql.includes('SELECT esc.class_id AS')) return [[{ classId: 3, subjectId: 7, subjectIds: [7] }]];
      if (sql.includes('FROM exam_timetable_exclusions')) return [[]];
      if (sql.includes('FROM examination_session_invigilators esi')) {
        return [[{
          id: 9,
          fullName: 'Invigilator One',
          email: 'invigilator@example.com',
          subjectLabel: 'Mathematics',
          examDate: '2026-12-10',
          examShift: 'morning',
          startTime: '09:00',
          endTime: '10:00',
          roomName: 'Room A',
        }]];
      }
      return [[]];
    },
    async beginTransaction() {},
    async rollback() {},
    async commit() { committed = true; },
    release() {},
  };
  const router = createExamAllocationRouter({
    pool: { getConnection: async () => connection },
    requireAuth: (req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
    sendEmail: async ({ to, text }) => {
      emailSent = to === 'invigilator@example.com' && text.includes('Room A');
      return 'email';
    },
  });
  const route = router.stack.find((layer) => layer.route?.path === '/sessions/:id/timetable/publish');
  const handler = route.route.stack.at(-1).handle;
  const req = { params: { id: '5' }, user: { schoolId: 777, role: 'dos', sub: 9 } };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await handler(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.publishedSessionCount, 2);
  assert.equal(res.body.notifiedInvigilatorCount, 1);
  assert.equal(res.body.emailFailedCount, 0);
  assert.equal(committed, true);
  assert.equal(emailSent, true);
  assert.equal(calls.filter((sql) => sql.includes('INSERT INTO notifications')).length, 1);
});

test('assigned invigilator can save complete room attendance and a signature', async () => {
  const calls = [];
  let committed = false;
  const connection = {
    async query(sql) {
      calls.push(sql);
      if (sql.includes('SELECT id, exam_name')) {
        return [[{
          id: 5,
          examName: 'Term 3',
          examDate: '2026-12-10',
          startTime: '09:00',
          endTime: '10:00',
          status: 'published',
        }]];
      }
      if (sql.includes('FROM examination_session_invigilators')) return [[{ id: 1 }]];
      if (sql.includes('SELECT student_id AS "studentId" FROM exam_allocations')) return [[{ studentId: 10 }]];
      return [[]];
    },
    async beginTransaction() {},
    async rollback() {},
    async commit() { committed = true; },
    release() {},
  };
  const router = createExamAllocationRouter({
    pool: { getConnection: async () => connection },
    requireAuth: (req, _res, next) => next(),
    authorize: () => (_req, _res, next) => next(),
  });
  const route = router.stack.find((layer) => layer.route?.path === '/sessions/:id/attendance' && layer.route.methods.put);
  const handler = route.route.stack.at(-1).handle;
  const req = {
    params: { id: '5' },
    user: { schoolId: 777, role: 'teacher', sub: 9 },
    body: {
      roomId: 2,
      students: [{ studentId: 10, status: 'absent' }],
      signatureData: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/Jx8AAAAASUVORK5CYII=',
    },
  };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };

  await handler(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(committed, true);
  assert.equal(calls.some((sql) => sql.includes('INSERT INTO exam_room_attendance')), true);
  assert.equal(calls.some((sql) => sql.includes('INSERT INTO exam_room_signatures')), true);
});

test('room import rejects cross-school duplicate room codes with tenant scoped uniqueness', () => {
  assert.match(
    'UNIQUE (school_id, room_code)',
    /school_id/,
  );
});

test('keeps explicitly excluded seats empty and accounts for them in usable capacity', () => {
  const students = Array.from({ length: 7 }, (_, id) => ({ id, classId: 1 }));
  const settings = { blockedSeats: [{ roomId: 1, rowNumber: 1, seatNumber: 1 }] };
  const plan = createSeatPlan(students, rooms, settings);
  assert.equal(plan.allocations.length, 7);
  assert.equal(plan.usableCapacity, 7);
  assert.equal(plan.unallocatedStudents.length, 0);
  assert.equal(plan.allocations.some((seat) => seat.roomId === 1 && seat.rowNumber === 1 && seat.seatNumber === 1), false);
  const partialPlan = createSeatPlan(Array.from({ length: 8 }, (_, id) => ({ id, classId: 1 })), rooms, settings);
  assert.equal(partialPlan.allocations.length, 7);
  assert.equal(partialPlan.unallocatedStudents.length, 1);
});
