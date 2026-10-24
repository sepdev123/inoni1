const test = require('node:test');
const assert = require('node:assert/strict');
const { createSeatPlan, interleaveClasses } = require('./examAllocationRoutes');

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
