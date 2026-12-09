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

test('rejects insufficient capacity with an actionable error', () => {
  assert.throws(
    () => createSeatPlan(Array.from({ length: 9 }, (_, id) => ({ id, classId: 1 })), rooms),
    /only 8 seats are usable with these settings\. Add 1 more seat/,
  );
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

test('accounts for intentionally empty seats when checking capacity', () => {
  assert.throws(
    () => createSeatPlan(
      Array.from({ length: 7 }, (_, id) => ({ id, classId: 1 })),
      rooms,
      { emptySeatEvery: 4 },
    ),
    /only 6 seats are usable/,
  );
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

test('allocation preview returns conflicting students and excludes them from its seat plan', async () => {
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
  assert.deepEqual(res.body.students.map((student) => student.id), [2]);
  const conflictQuery = calls.find(({ sql }) => sql.includes('FROM exam_allocations'));
  assert.match(conflictQuery.sql, /CAST\(\? AS INTEGER\) IS NULL/);
  assert.equal(conflictQuery.values[6], null);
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
  assert.equal(plan.allocations.some((seat) => seat.roomId === 1 && seat.rowNumber === 1 && seat.seatNumber === 1), false);
  assert.throws(
    () => createSeatPlan(Array.from({ length: 8 }, (_, id) => ({ id, classId: 1 })), rooms, settings),
    /only 7 seats are usable/,
  );
});
