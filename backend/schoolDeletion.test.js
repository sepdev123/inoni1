const test = require('node:test');
const assert = require('node:assert/strict');
const {
  archiveSchoolForDeletion,
  getDeletionOrder,
  purgeSchoolData,
  processExpiredSchoolDeletions,
} = require('./schoolDeletion');

test('school archive copies its profile and school-scoped records to the archive database', async () => {
  const archivedQueries = [];
  const sourcePool = {
    async query(sql) {
      if (sql.includes('information_schema.columns')) {
        return [[{ tableName: 'classes' }, { tableName: 'users' }], []];
      }
      if (sql.includes('information_schema.table_constraints')) {
        return [[{ tableName: 'classes', columnName: 'id' }, { tableName: 'users', columnName: 'id' }], []];
      }
      if (sql.includes('FROM public.schools')) return [[{ id: 8, school_name: 'School Eight' }], []];
      if (sql.includes('public."classes"')) return [[{ id: 2, school_id: 8, name: 'P1' }], []];
      if (sql.includes('public."users"')) return [[{ id: 3, school_id: 8, role: 'teacher' }], []];
      if (sql.includes('public."audit_sessions"')) return [[{ id: 'session', user_id: 3 }], []];
      if (sql.includes('public."otp_challenges"')) return [[{ id: 'otp', user_id: 3 }], []];
      throw new Error(`Unexpected source query: ${sql}`);
    },
  };
  const connection = {
    async beginTransaction() {},
    async query(sql, values = []) {
      archivedQueries.push({ sql, values });
      return [{ affectedRows: 1 }, []];
    },
    async commit() {},
    async rollback() {},
    release() {},
  };
  const archivePool = { async getConnection() { return connection; } };

  const recordCount = await archiveSchoolForDeletion({
    sourcePool,
    archivePool,
    archiveSchema: 'archive',
    schoolId: 8,
    requestedBy: 1,
    requestedAt: new Date('2026-01-01T00:00:00.000Z'),
    deleteAfter: new Date('2026-01-08T00:00:00.000Z'),
    previousStatus: 'active',
  });

  assert.equal(recordCount, 5);
  const recordInserts = archivedQueries.filter(({ sql }) => sql.includes('INSERT INTO') && sql.includes('school_deletion_archive_records'));
  assert.equal(recordInserts.reduce((count, insert) => count + insert.values.length, 0), 15);
  const schoolInsert = recordInserts.find(({ values }) => values[1] === 'schools');
  assert.equal(schoolInsert.values[0], 8);
  assert.deepEqual(JSON.parse(schoolInsert.values[2]), { id: 8, school_name: 'School Eight' });
  assert.ok(archivedQueries.some(({ sql }) => sql.includes('school_deletion_archives')));
});

test('deletion ordering removes dependent rows before their referenced rows', () => {
  assert.deepEqual(getDeletionOrder(
    ['schools', 'users', 'audit_sessions'],
    [
      { tableName: 'users', referencedTable: 'schools' },
      { tableName: 'audit_sessions', referencedTable: 'users' },
    ],
  ), ['audit_sessions', 'users', 'schools']);
});

test('deletion ordering refuses a foreign-key cycle rather than partially deleting data', () => {
  assert.throws(() => getDeletionOrder(
    ['left_table', 'right_table'],
    [
      { tableName: 'left_table', referencedTable: 'right_table' },
      { tableName: 'right_table', referencedTable: 'left_table' },
    ],
  ), /foreign-key cycle/);
});

test('purge skips school data when the school is no longer eligible for deletion', async () => {
  const connectionQueries = [];
  const connection = {
    async beginTransaction() {},
    async query(sql) {
      connectionQueries.push(sql);
      if (sql.includes('SELECT id FROM public.schools')) return [[], []];
      return [{ affectedRows: 1 }, []];
    },
    async rollback() {},
    async commit() {},
    release() {},
  };
  const pool = {
    async query(sql) {
      if (sql.includes('information_schema.columns')) return [[{ tableName: 'users' }], []];
      if (sql.includes('FROM pg_constraint')) return [[], []];
      throw new Error(`Unexpected purge metadata query: ${sql}`);
    },
    async getConnection() { return connection; },
  };

  assert.equal(await purgeSchoolData(pool, 8), false);
  assert.ok(!connectionQueries.some((sql) => sql.startsWith('DELETE FROM')));
});

test('expired schools are not purged without a separate archive database', async () => {
  const pool = { async query() { throw new Error('The primary database must not be queried.'); } };
  const result = await processExpiredSchoolDeletions({ pool, archivePool: pool });

  assert.equal(result.processed, 0);
  assert.match(result.errors[0], /archive database/);
});

test('expired school deletion purges dependent data and removes the archive', async () => {
  const primaryQueries = [];
  const archiveQueries = [];
  const primaryConnection = {
    async beginTransaction() {},
    async query(sql) {
      primaryQueries.push(sql);
      if (sql.includes('SELECT id FROM public.schools')) return [[{ id: 8 }], []];
      return [{ affectedRows: 1 }, []];
    },
    async commit() {},
    async rollback() {},
    release() {},
  };
  const pool = {
    async query(sql) {
      if (sql.includes('WHERE status = \'deleting\' AND deletion_due_at <= ?')) return [[{ id: 8 }], []];
      if (sql.includes('information_schema.columns')) return [[{ tableName: 'users' }], []];
      if (sql.includes('FROM pg_constraint')) return [[
        { tableName: 'users', referencedTable: 'schools' },
        { tableName: 'audit_sessions', referencedTable: 'users' },
        { tableName: 'otp_challenges', referencedTable: 'users' },
      ], []];
      throw new Error(`Unexpected purge query: ${sql}`);
    },
    async getConnection() { return primaryConnection; },
  };
  const archiveConnection = {
    async beginTransaction() {},
    async query(sql) {
      archiveQueries.push(sql);
      return [{ affectedRows: 1 }, []];
    },
    async commit() {},
    async rollback() {},
    release() {},
  };
  const archivePool = {
    async getConnection() { return archiveConnection; },
    async query(sql) {
      if (sql.includes('FROM "archive"."school_deletion_archives"')) return [[], []];
      throw new Error(`Unexpected archive query: ${sql}`);
    },
  };

  const result = await processExpiredSchoolDeletions({
    pool,
    archivePool,
    archiveSchema: 'archive',
    now: new Date('2026-01-09T00:00:00.000Z'),
  });

  assert.deepEqual(result, { processed: 1, errors: [] });
  assert.deepEqual(
    primaryQueries.filter((sql) => sql.startsWith('DELETE FROM public.'))
      .map((sql) => sql.match(/^DELETE FROM public\."?([^"\s]+)/)[1]),
    ['audit_sessions', 'otp_challenges', 'users', 'schools'],
  );
  assert.ok(primaryQueries.some((sql) => sql.includes(`UPDATE public."users" SET school_id = NULL`)
    && sql.includes(`role = 'super_admin'`)));
  assert.ok(primaryQueries.some((sql) => sql.includes(`DELETE FROM public."users"`)
    && sql.includes(`role <> 'super_admin'`)));
  assert.ok(archiveQueries.some((sql) => sql.includes('DELETE FROM "archive"."school_deletion_archive_records"')));
  assert.ok(archiveQueries.some((sql) => sql.includes('DELETE FROM "archive"."school_deletion_archives"')));
});
