const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');
const { convertSql, normalizeSql, watchClientErrors, wrapClient, buildArchivePoolConfig, resolveArchiveDatabaseSchema } = require('./db');
const { runWithSchoolContext } = require('./schoolContext');

test('preserves PostgreSQL VALUES expressions outside conflict updates', () => {
  const sql = 'INSERT INTO private_file_settings (id) VALUES (1)';

  assert.equal(normalizeSql(sql), sql);
});

test('converts MySQL VALUES(column) references only in duplicate-key updates', () => {
  const sql = 'INSERT INTO settings (id, value) VALUES (1, 2) ON DUPLICATE KEY UPDATE value = VALUES(value)';

  assert.equal(
    convertSql(sql),
    'INSERT INTO settings (id, value) VALUES (1, 2) ON CONFLICT DO UPDATE SET value = EXCLUDED.value'
  );
});

test('archive pool honors its dedicated database URL over the live database URL', () => {
  const previousArchiveUrl = process.env.ARCHIVE_DATABASE_URL;
  const previousDatabaseUrl = process.env.DATABASE_URL;
  const previousPoolSize = process.env.DB_POOL_SIZE;
  process.env.ARCHIVE_DATABASE_URL = 'postgresql://archive.example:5432/inoni';
  process.env.DATABASE_URL = 'postgresql://live.example:5432/postgres';
  delete process.env.DB_POOL_SIZE;
  try {
    const config = buildArchivePoolConfig();
    assert.equal(config.connectionString, process.env.ARCHIVE_DATABASE_URL);
    assert.equal(config.max, 5);
  } finally {
    if (previousArchiveUrl === undefined) delete process.env.ARCHIVE_DATABASE_URL;
    else process.env.ARCHIVE_DATABASE_URL = previousArchiveUrl;
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
    if (previousPoolSize === undefined) delete process.env.DB_POOL_SIZE;
    else process.env.DB_POOL_SIZE = previousPoolSize;
  }
});

test('Supabase archive uses postgres database and inoni schema without live credentials', () => {
  const keys = ['ARCHIVE_DATABASE_URL', 'ARCHIVE_DB_HOST', 'ARCHIVE_DB_PORT', 'ARCHIVE_DB_USER', 'ARCHIVE_DB_PASSWORD', 'ARCHIVE_DB_DATABASE', 'ARCHIVE_DB_SCHEMA', 'DB_PASSWORD'];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  delete process.env.ARCHIVE_DATABASE_URL;
  process.env.ARCHIVE_DB_HOST = 'db.archive.example.supabase.co';
  process.env.ARCHIVE_DB_PORT = '5432';
  process.env.ARCHIVE_DB_USER = 'postgres';
  process.env.ARCHIVE_DB_DATABASE = 'postgres';
  process.env.ARCHIVE_DB_SCHEMA = 'inoni';
  delete process.env.ARCHIVE_DB_PASSWORD;
  process.env.DB_PASSWORD = 'live-only-test-secret';
  try {
    const config = buildArchivePoolConfig();
    assert.equal(config.host, 'db.archive.example.supabase.co');
    assert.equal(config.database, 'postgres');
    assert.equal(config.password, undefined);
    assert.equal(resolveArchiveDatabaseSchema(), 'inoni');
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('checked-out PostgreSQL client errors are logged and handled', () => {
  const client = new EventEmitter();
  const originalConsoleError = console.error;
  const messages = [];
  console.error = (message) => messages.push(message);
  try {
    const unwatch = watchClientErrors(client);
    client.emit('error', Object.assign(new Error('Connection terminated unexpectedly'), { code: '08006' }));

    assert.equal(messages.length, 1);
    assert.match(messages[0], /Checked-out PostgreSQL client error \(08006\)/);
    assert.match(messages[0], /Connection terminated unexpectedly/);

    unwatch();
    assert.equal(client.listenerCount('error'), 0);
  } finally {
    console.error = originalConsoleError;
  }
});

test('wrapped PostgreSQL client removes its error listener before pool release', () => {
  const client = new EventEmitter();
  let releaseCount = 0;
  client.query = async () => ({ command: 'SELECT', rowCount: 1, rows: [{ value: 1 }] });
  client.release = () => { releaseCount += 1; };

  const wrapped = wrapClient(client, () => false);
  assert.equal(client.listenerCount('error'), 1);
  wrapped.release();

  assert.equal(releaseCount, 1);
  assert.equal(client.listenerCount('error'), 0);
});

test('wrapped client sets transaction isolation in BEGIN before any scoped query', async () => {
  const client = new EventEmitter();
  const statements = [];
  client.query = async (sql) => {
    statements.push(sql);
    return { command: 'SELECT', rowCount: 1, rows: [] };
  };
  const wrapped = wrapClient(client, () => false);
  try {
    await wrapped.beginTransaction('REPEATABLE READ');
    await wrapped.query('SELECT 1');
    assert.match(statements[0], /^BEGIN ISOLATION LEVEL REPEATABLE READ$/);
    assert.match(statements[1], /^SELECT set_config/);
    assert.equal(statements.includes('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ'), false);
    await assert.rejects(wrapped.beginTransaction('READ UNCOMMITTED'), /Unsupported transaction isolation level/);
  } finally {
    wrapped.release();
  }
});

test('password-reset scope is passed to PostgreSQL for only the selected account', async () => {
  const client = new EventEmitter();
  const queries = [];
  client.query = async (sql, values) => {
    queries.push({ sql, values });
    return { command: 'UPDATE', rowCount: 1, rows: [] };
  };

  const wrapped = wrapClient(client, () => false);
  try {
    await runWithSchoolContext({ passwordReset: true, userId: 42 }, () => (
      wrapped.query('UPDATE users SET password_hash = ? WHERE id = ?', ['hash', 42])
    ));

    const contextQuery = queries.find(({ sql }) => /^SELECT set_config/.test(sql));
    assert.ok(contextQuery);
    assert.equal(contextQuery.values[2], 'false');
    assert.equal(contextQuery.values[4], '42');
    assert.equal(contextQuery.values[9], 'true');
    assert.match(queries.at(-1).sql, /^UPDATE users SET password_hash/);
  } finally {
    wrapped.release();
  }
});

test('insert without an id column can fall back without aborting its transaction', async () => {
  const client = new EventEmitter();
  const statements = [];
  client.query = async (sql) => {
    statements.push(sql);
    if (/^INSERT INTO class_subjects.*RETURNING id$/i.test(sql)) {
      throw Object.assign(new Error('column "id" does not exist'), { code: '42703' });
    }
    if (/^INSERT INTO class_subjects/i.test(sql)) return { command: 'INSERT', rowCount: 1, rows: [] };
    return { command: 'SELECT', rowCount: 1, rows: [] };
  };

  const wrapped = wrapClient(client, () => false);
  try {
    await wrapped.beginTransaction();
    const [result] = await wrapped.query('INSERT INTO class_subjects (class_id, subject_id) VALUES (?, ?)', [1, 2]);
    await wrapped.commit();

    assert.equal(result.affectedRows, 1);
    assert.ok(statements.includes('ROLLBACK TO SAVEPOINT fkams_insert_returning_id'));
    assert.ok(statements.includes('INSERT INTO class_subjects (class_id, subject_id) VALUES ($1, $2)'));
  } finally {
    wrapped.release();
  }
});

test('closed-year context allows reads and rejects database writes before execution', async () => {
  const client = new EventEmitter();
  const executedStatements = [];
  client.query = async (sql) => {
    executedStatements.push(sql);
    return { command: 'SELECT', rowCount: 1, rows: [{ value: 1 }] };
  };
  const wrapped = wrapClient(client, () => false);
  try {
    await runWithSchoolContext({ readOnlyAcademicYear: true, academicYearName: '2025/2026' }, async () => {
      await wrapped.query('SELECT * FROM students WHERE academic_year = ?', ['2025/2026']);
      await assert.rejects(
        wrapped.query('UPDATE students SET class_name = ? WHERE id = ?', ['Level 4', 9]),
        (error) => error.code === '25006' && error.statusCode === 409,
      );
      await assert.rejects(
        wrapped.query('INSERT INTO grades (student_id) VALUES (?)', [9]),
        (error) => error.code === '25006' && error.statusCode === 409,
      );
    });
    assert.equal(executedStatements.filter((sql) => /^UPDATE|^INSERT/.test(sql)).length, 0);
  } finally {
    wrapped.release();
  }
});
