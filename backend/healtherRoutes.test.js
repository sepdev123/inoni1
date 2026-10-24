const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const express = require('express');
const { createStudentsHealthRouter } = require('./healtherRoutes');

test('students health API enforces role and school authorization', async (t) => {
  const queryLog = [];
  const deliveries = { email: [], whatsapp: [] };
  const medicationState = {
    inventory: new Map([
      [61, { id: 61, name: 'Paracetamol', quantity: 10, expiresOn: '2027-01-01' }],
      [62, { id: 62, name: 'Ibuprofen', quantity: 12, expiresOn: '2027-01-01' }],
    ]),
    records: [],
    incidents: [],
    movements: [],
    commits: 0,
    rollbacks: 0,
  };
  const fakePool = {
    async query(sql, params = []) {
      queryLog.push({ sql, params });
      if (sql.includes('SELECT id FROM students WHERE id =')) {
        return [params[0] === 12 && params[1] === 5 ? [{ id: 12 }] : [], {}];
      }
      if (sql.includes("SELECT id FROM users WHERE id = ? AND school_id = ? AND role = 'doctor'")) {
        return [params[0] === 27 && params[1] === 5 ? [{ id: 27 }] : [], {}];
      }
      if (sql.includes('SELECT COUNT(*) AS total FROM students s WHERE s.school_id = ?')) {
        return [[{ total: 1 }], {}];
      }
      if (sql.includes('FROM students s WHERE s.school_id = ?')) {
        return [[{ id: 12, fullName: 'Example Student', className: 'P4', hasHealthRecord: false }], {}];
      }
      if (sql.includes('INSERT INTO health_incidents')) return [{ insertId: 31, affectedRows: 1 }, []];
      if (sql.includes('INSERT INTO health_audit_logs')) return [{ insertId: 32, affectedRows: 1 }, []];
      if (sql.includes('SELECT id FROM health_incidents')) return [params[0] === 31 ? [{ id: 31 }] : [], {}];
      if (sql.includes('SELECT ps.parent_id')) {
        return params[0] === 91 ? [[{ parent_id: 91, parentName: 'Example Parent', email: 'parent@example.com', phone: '+250788000000', studentName: 'Example Student' }], {}] : [[], {}];
      }
      if (sql.includes('SELECT id, delivery_status AS "deliveryStatus", email_status')) return [[], {}];
      if (sql.includes('UPDATE health_notifications SET email_status')) return [{ affectedRows: 1 }, []];
      throw new Error(`Unexpected test query: ${sql}`);
    },
    async getConnection() {
      return {
        async beginTransaction() {},
        async commit() { medicationState.commits += 1; },
        async rollback() { medicationState.rollbacks += 1; },
        release() {},
        async query(sql, params = []) {
          if (sql.includes('INSERT INTO notifications')) return [{ insertId: 71 }, []];
          if (sql.includes('INSERT INTO health_notifications')) return [{ insertId: 81 }, []];
          if (sql.includes('SELECT id, name, quantity')) {
            const batch = medicationState.inventory.get(params[0]);
            return [batch ? [{ ...batch }] : [], {}];
          }
          if (sql.includes('INSERT INTO medication_records')) {
            const insertId = 91 + medicationState.records.length;
            medicationState.records.push({ id: insertId, params });
            return [{ insertId }, []];
          }
          if (sql.includes('INSERT INTO health_incidents')) {
            const insertId = 501 + medicationState.incidents.length;
            medicationState.incidents.push({ id: insertId, params });
            return [{ insertId }, []];
          }
          if (sql.includes('UPDATE medicine_inventory')) {
            const batch = medicationState.inventory.get(params[1]);
            batch.quantity -= params[0];
            return [{ affectedRows: 1 }, []];
          }
          if (sql.includes('INSERT INTO medicine_stock_movements')) {
            medicationState.movements.push(params);
            return [{ insertId: 92 + medicationState.movements.length }, []];
          }
          throw new Error(`Unexpected test connection query: ${sql}`);
        },
      };
    },
  };
  const privateRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fkams-health-test-'));
  const app = express();
  app.use(express.json());
  app.use('/api/students-health', createStudentsHealthRouter({
    pool: fakePool,
    uploadDirectory: path.join(privateRoot, 'uploads'),
    getEffectiveSchoolId: (user) => user.schoolId,
    emailConfigured: true,
    whatsappConfigured: true,
    sendHealthEmail: async (delivery) => {
      deliveries.email.push(delivery);
      if (delivery.text.includes('force email failure')) throw new Error('SMTP unavailable');
    },
    sendWhatsAppNotification: async (delivery) => {
      deliveries.whatsapp.push(delivery);
      if (delivery.message.includes('force WhatsApp failure')) throw new Error('WhatsApp unavailable');
      return { sent: true };
    },
    requireAuth: (req, _res, next) => {
      req.user = { sub: 27, role: req.header('x-role') || 'doctor', schoolId: 5 };
      next();
    },
  }));
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/students-health`;
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    fs.rmSync(privateRoot, { recursive: true, force: true });
  });

  const denied = await fetch(`${baseUrl}/students`, { headers: { 'x-role': 'teacher' } });
  assert.equal(denied.status, 403);
  assert.equal(queryLog.length, 0);

  const rosterResponse = await fetch(`${baseUrl}/students?page=1&pageSize=25`);
  assert.equal(rosterResponse.status, 200);
  const roster = await rosterResponse.json();
  assert.equal(roster.total, 1);
  assert.equal(roster.students[0].id, 12);
  assert.ok(queryLog.some(({ params }) => params.includes(5)), 'student roster queries must be scoped to the health worker school');

  const invalidIncident = await fetch(`${baseUrl}/incidents`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ studentId: 12, category: 'Fever', observations: 'Reported fever', incidentAt: 'invalid', severity: 'low' }),
  });
  assert.equal(invalidIncident.status, 400);

  const crossSchoolIncident = await fetch(`${baseUrl}/incidents`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ studentId: 99, category: 'Fever', observations: 'Reported fever', incidentAt: '2026-10-13T10:00:00Z', severity: 'low' }),
  });
  assert.equal(crossSchoolIncident.status, 404);

  const invalidFollowupLink = await fetch(`${baseUrl}/followups`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ studentId: 12, incidentId: 'not-an-id', followUpDate: '2026-10-14', reason: 'Recheck' }),
  });
  assert.equal(invalidFollowupLink.status, 400);

  const invalidMedicineBatch = await fetch(`${baseUrl}/medications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      studentId: 12,
      medicineItemId: 'not-an-id',
      medicationName: 'Medication',
      authorizedDosage: 'As prescribed',
      authorizationReference: 'AUTH-1',
      administeredAt: '2026-10-13T10:00:00Z',
      status: 'given',
    }),
  });
  assert.equal(invalidMedicineBatch.status, 400);

  const unsupportedDosageUnit = await fetch(`${baseUrl}/medications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      studentId: 12,
      medicineItemId: 61,
      authorizedDosage: '500',
      dosageUnit: 'invented-unit',
      frequency: 'As documented by the prescriber',
      authorizedBy: 27,
      authorizationReference: 'RX-HEALTH-1',
      administeredAt: '2026-10-13T10:00:00Z',
      quantity: 1,
      status: 'given',
    }),
  });
  assert.equal(unsupportedDosageUnit.status, 400);

  const createdMedication = await fetch(`${baseUrl}/medications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      studentId: 12,
      medicineItemId: 61,
      authorizedDosage: '500',
      dosageUnit: 'mg',
      frequency: 'As documented by the prescriber',
      authorizedBy: 27,
      authorizationReference: 'RX-HEALTH-1',
      administeredAt: '2026-10-13T10:00:00Z',
      quantity: 1,
      status: 'given',
    }),
  });
  assert.equal(createdMedication.status, 201);
  assert.equal((await createdMedication.json()).id, 91);
  assert.equal(medicationState.inventory.get(61).quantity, 9);

  const createdMultipleMedications = await fetch(`${baseUrl}/medications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      studentId: 12,
      medicines: [
        { medicineItemId: 61, quantityUsed: 2 },
        { medicineItemId: 62, quantityUsed: 3 },
      ],
      authorizedDosage: 'As prescribed',
      dosageUnit: 'mg',
      frequency: 'As documented by the prescriber',
      authorizedBy: 27,
      authorizationReference: 'RX-HEALTH-2',
      administeredAt: '2026-10-13T10:00:00Z',
      status: 'given',
    }),
  });
  assert.equal(createdMultipleMedications.status, 201);
  assert.deepEqual((await createdMultipleMedications.json()).ids, [92, 93]);
  assert.equal(medicationState.inventory.get(61).quantity, 7);
  assert.equal(medicationState.inventory.get(62).quantity, 9);
  assert.deepEqual(medicationState.movements.slice(-2).map((movement) => [movement[1], movement[2]]), [[61, 2], [62, 3]]);

  const recordsBeforeInsufficientStock = medicationState.records.length;
  const movementsBeforeInsufficientStock = medicationState.movements.length;
  const rollbacksBeforeInsufficientStock = medicationState.rollbacks;
  const insufficientStockMedication = await fetch(`${baseUrl}/medications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      studentId: 12,
      medicines: [
        { medicineItemId: 61, quantityUsed: 1 },
        { medicineItemId: 62, quantityUsed: 10 },
      ],
      authorizedDosage: 'As prescribed',
      dosageUnit: 'mg',
      frequency: 'As documented by the prescriber',
      authorizedBy: 27,
      authorizationReference: 'RX-HEALTH-3',
      administeredAt: '2026-10-13T10:00:00Z',
      status: 'given',
    }),
  });
  assert.equal(insufficientStockMedication.status, 409);
  assert.equal(medicationState.inventory.get(61).quantity, 7);
  assert.equal(medicationState.inventory.get(62).quantity, 9);
  assert.equal(medicationState.records.length, recordsBeforeInsufficientStock);
  assert.equal(medicationState.movements.length, movementsBeforeInsufficientStock);
  assert.equal(medicationState.rollbacks, rollbacksBeforeInsufficientStock + 1);

  const medicationInsert = queryLog.find(({ sql }) => sql.includes("SELECT id FROM users WHERE id = ? AND school_id = ? AND role = 'doctor'"));
  assert.deepEqual(medicationInsert.params, [27, 5]);

  const createdIncident = await fetch(`${baseUrl}/incidents`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ studentId: 12, category: 'Fever', observations: 'Reported fever', incidentAt: '2026-10-13T10:00:00Z', severity: 'moderate' }),
  });
  assert.equal(createdIncident.status, 201);
  assert.equal((await createdIncident.json()).id, 31);
  assert.equal(queryLog.filter(({ sql }) => sql.includes('INSERT INTO health_audit_logs')).length, 4);

  const incidentWithMedicine = await fetch(`${baseUrl}/incidents`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      studentId: 12,
      incidentAt: '2026-10-13T10:00:00Z',
      category: 'Headache',
      observations: 'Student reported a headache.',
      severity: 'low',
      medicineGiven: true,
      medicines: [{ medicineItemId: 62, quantityUsed: 2 }],
      authorizedDosage: 'As prescribed',
      dosageUnit: 'tablet',
      frequency: 'As documented by the prescriber',
      authorizedBy: 27,
      authorizationReference: 'RX-INCIDENT-1',
    }),
  });
  assert.equal(incidentWithMedicine.status, 201);
  assert.equal((await incidentWithMedicine.json()).id, 501);
  assert.equal(medicationState.inventory.get(62).quantity, 7);
  const linkedMedication = medicationState.records.at(-1);
  assert.equal(linkedMedication.params[3], 501, 'medication must be linked to its incident');
  assert.equal(linkedMedication.params[10], 2, 'incident medication must save its own quantity');
  const recordsBeforeIncidentInsufficientStock = medicationState.records.length;
  const incidentsBeforeInsufficientStock = medicationState.incidents.length;
  const stockBeforeIncidentInsufficientStock = medicationState.inventory.get(61).quantity;
  const insufficientIncidentMedicine = await fetch(`${baseUrl}/incidents`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      studentId: 12,
      incidentAt: '2026-10-13T10:00:00Z',
      category: 'Fever',
      observations: 'Student reported fever.',
      severity: 'moderate',
      medicineGiven: true,
      medicines: [{ medicineItemId: 61, quantityUsed: 8 }],
      authorizedDosage: 'As prescribed',
      dosageUnit: 'mg',
      frequency: 'As documented by the prescriber',
      authorizedBy: 27,
      authorizationReference: 'RX-INCIDENT-2',
    }),
  });
  assert.equal(insufficientIncidentMedicine.status, 409);
  assert.equal(medicationState.records.length, recordsBeforeIncidentInsufficientStock);
  assert.equal(medicationState.incidents.length, incidentsBeforeInsufficientStock);
  assert.equal(medicationState.inventory.get(61).quantity, stockBeforeIncidentInsufficientStock);

  const unrelatedParentNotice = await fetch(`${baseUrl}/notifications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ studentId: 12, parentId: 90, incidentId: 31 }),
  });
  assert.equal(unrelatedParentNotice.status, 404);

  const parentNotice = await fetch(`${baseUrl}/notifications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'Idempotency-Key': 'health-message-test' },
    body: JSON.stringify({ studentId: 12, parentId: 91, incidentId: 31, message: 'Please contact the school health office.' }),
  });
  assert.equal(parentNotice.status, 201);
  const sentNotice = await parentNotice.json();
  assert.deepEqual(sentNotice.deliveries, { inApp: 'sent', email: 'sent', whatsapp: 'sent' });
  assert.equal(deliveries.email[0].to, 'parent@example.com');
  assert.match(deliveries.email[0].text, /Please contact the school health office/);
  assert.equal(deliveries.whatsapp[0].to, '+250788000000');
  assert.equal(queryLog.filter(({ sql }) => sql.includes('UPDATE health_notifications SET email_status')).length, 1);

  const partialNotice = await fetch(`${baseUrl}/notifications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ studentId: 12, parentId: 91, incidentId: 31, message: 'force email failure and force WhatsApp failure' }),
  });
  assert.equal(partialNotice.status, 201);
  const partialDelivery = await partialNotice.json();
  assert.deepEqual(partialDelivery.deliveries, { inApp: 'sent', email: 'failed', whatsapp: 'failed' });
});
