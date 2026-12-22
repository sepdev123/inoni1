function quoteIdentifier(identifier) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) {
    throw new Error('Invalid database identifier while processing a school deletion.');
  }
  return `"${identifier}"`;
}

function archiveTable(schema, table) {
  return `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`;
}

async function insertArchiveRecords(connection, recordsTable, schoolId, sourceTable, rows) {
  for (let offset = 0; offset < rows.length; offset += 100) {
    const batch = rows.slice(offset, offset + 100);
    const values = [];
    const placeholders = batch.map((recordData) => {
      const start = values.length;
      values.push(schoolId, sourceTable, JSON.stringify(recordData));
      return `($${start + 1}, $${start + 2}, $${start + 3}::jsonb)`;
    });
    await connection.query(`INSERT INTO ${recordsTable}
      (school_id, source_table, record_data) VALUES ${placeholders.join(', ')}`, values);
  }
}

async function archiveSourceRows({
  sourcePool,
  archiveConnection,
  recordsTable,
  schoolId,
  sourceTable,
  selectSql,
  values,
}) {
  const pageSize = 500;
  let offset = 0;
  let recordCount = 0;
  while (true) {
    const [rows] = await sourcePool.query(`${selectSql} LIMIT ? OFFSET ?`, [...values, pageSize, offset]);
    if (!rows.length) break;
    await insertArchiveRecords(archiveConnection, recordsTable, schoolId, sourceTable, rows);
    recordCount += rows.length;
    if (rows.length < pageSize) break;
    offset += rows.length;
  }
  return recordCount;
}

async function archiveSchoolForDeletion({
  sourcePool,
  archivePool,
  archiveSchema,
  schoolId,
  requestedBy,
  requestedAt,
  deleteAfter,
  previousStatus,
}) {
  if (!archivePool || archivePool === sourcePool) {
    throw new Error('A separate archive database must be configured before a school can be deleted.');
  }
  const [schoolScopedTables] = await sourcePool.query(`
    SELECT column_info.table_name AS "tableName"
    FROM information_schema.columns column_info
    JOIN information_schema.tables table_info
      ON table_info.table_schema = column_info.table_schema
      AND table_info.table_name = column_info.table_name
    WHERE column_info.table_schema = 'public' AND column_info.column_name = 'school_id'
      AND table_info.table_type = 'BASE TABLE'
    ORDER BY column_info.table_name
  `);
  const tableNames = [...new Set(schoolScopedTables.map((column) => column.tableName))]
    .filter((tableName) => ![
      'schools', 'school_deletion_otp_challenges', 'audit_sessions', 'otp_challenges',
    ].includes(tableName));
  const [primaryKeyRows] = await sourcePool.query(`
    SELECT constraint_info.table_name AS "tableName", key_info.column_name AS "columnName"
    FROM information_schema.table_constraints constraint_info
    JOIN information_schema.key_column_usage key_info
      ON key_info.constraint_name = constraint_info.constraint_name
      AND key_info.table_schema = constraint_info.table_schema
      AND key_info.table_name = constraint_info.table_name
    WHERE constraint_info.table_schema = 'public' AND constraint_info.constraint_type = 'PRIMARY KEY'
    ORDER BY constraint_info.table_name, key_info.ordinal_position
  `);
  const primaryKeys = new Map();
  for (const key of primaryKeyRows) {
    if (!primaryKeys.has(key.tableName)) primaryKeys.set(key.tableName, []);
    primaryKeys.get(key.tableName).push(key.columnName);
  }
  const connection = await archivePool.getConnection();
  const metadataTable = archiveTable(archiveSchema, 'school_deletion_archives');
  const recordsTable = archiveTable(archiveSchema, 'school_deletion_archive_records');
  try {
    await connection.beginTransaction();
    await connection.query(`INSERT INTO ${metadataTable}
      (school_id, requested_by, requested_at, delete_after, previous_status, record_count)
      VALUES (?, ?, ?, ?, ?, 0)
      ON CONFLICT (school_id) DO UPDATE SET requested_by = EXCLUDED.requested_by,
        requested_at = EXCLUDED.requested_at, delete_after = EXCLUDED.delete_after,
        previous_status = EXCLUDED.previous_status, record_count = EXCLUDED.record_count`,
    [schoolId, requestedBy, requestedAt, deleteAfter, previousStatus]);
    await connection.query(`DELETE FROM ${recordsTable} WHERE school_id = ?`, [schoolId]);

    let recordCount = await archiveSourceRows({
      sourcePool, archiveConnection: connection, recordsTable, schoolId,
      sourceTable: 'schools',
      selectSql: 'SELECT * FROM public.schools WHERE id = ?',
      values: [schoolId],
    });
    for (const tableName of tableNames) {
      const primaryKeyColumns = (primaryKeys.get(tableName) || []).map(quoteIdentifier);
      const orderBy = primaryKeyColumns.length ? ` ORDER BY ${primaryKeyColumns.join(', ')}` : '';
      recordCount += await archiveSourceRows({
        sourcePool, archiveConnection: connection, recordsTable, schoolId,
        sourceTable: tableName,
        selectSql: `SELECT * FROM public.${quoteIdentifier(tableName)} WHERE school_id = ?${orderBy}`,
        values: [schoolId],
      });
    }
    for (const tableName of ['audit_sessions', 'otp_challenges']) {
      recordCount += await archiveSourceRows({
        sourcePool, archiveConnection: connection, recordsTable, schoolId,
        sourceTable: tableName,
        selectSql: `SELECT * FROM public.${quoteIdentifier(tableName)}
          WHERE user_id IN (SELECT id FROM public.users WHERE school_id = ?)`,
        values: [schoolId],
      });
    }
    await connection.query(`UPDATE ${metadataTable} SET record_count = ? WHERE school_id = ?`, [recordCount, schoolId]);
    await connection.commit();
    return recordCount;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function removeSchoolArchive(archivePool, archiveSchema, schoolId) {
  const connection = await archivePool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query(`DELETE FROM ${archiveTable(archiveSchema, 'school_deletion_archive_records')} WHERE school_id = ?`, [schoolId]);
    await connection.query(`DELETE FROM ${archiveTable(archiveSchema, 'school_deletion_archives')} WHERE school_id = ?`, [schoolId]);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

function getDeletionOrder(tableNames, foreignKeys) {
  const tables = new Set(tableNames);
  const childrenByParent = new Map();
  for (const { tableName, referencedTable } of foreignKeys) {
    if (!tables.has(tableName) || !tables.has(referencedTable) || tableName === referencedTable) continue;
    if (!childrenByParent.has(referencedTable)) childrenByParent.set(referencedTable, []);
    childrenByParent.get(referencedTable).push(tableName);
  }

  const ordered = [];
  const visiting = new Set();
  const visited = new Set();
  function visit(tableName) {
    if (visited.has(tableName)) return;
    if (visiting.has(tableName)) throw new Error('A foreign-key cycle prevents safe school data deletion.');
    visiting.add(tableName);
    for (const child of childrenByParent.get(tableName) || []) visit(child);
    visiting.delete(tableName);
    visited.add(tableName);
    ordered.push(tableName);
  }
  [...tables].sort().forEach(visit);
  return ordered;
}

async function purgeSchoolData(pool, schoolId) {
  const [columnRows] = await pool.query(`
    SELECT DISTINCT column_info.table_name AS "tableName"
    FROM information_schema.columns column_info
    JOIN information_schema.tables table_info
      ON table_info.table_schema = column_info.table_schema
      AND table_info.table_name = column_info.table_name
    WHERE column_info.table_schema = 'public' AND column_info.column_name = 'school_id'
      AND table_info.table_type = 'BASE TABLE'
  `);
  const scopedTables = columnRows.map((row) => row.tableName)
    .filter((tableName) => tableName !== 'schools');
  const [foreignKeys] = await pool.query(`
    SELECT child.relname AS "tableName", parent.relname AS "referencedTable"
    FROM pg_constraint constraint_row
    JOIN pg_class child ON child.oid = constraint_row.conrelid
    JOIN pg_namespace child_schema ON child_schema.oid = child.relnamespace
    JOIN pg_class parent ON parent.oid = constraint_row.confrelid
    JOIN pg_namespace parent_schema ON parent_schema.oid = parent.relnamespace
    WHERE constraint_row.contype = 'f'
      AND child_schema.nspname = 'public' AND parent_schema.nspname = 'public'
  `);
  const deletableTables = [...scopedTables, 'audit_sessions', 'otp_challenges', 'schools'];
  const deletionOrder = getDeletionOrder(deletableTables, foreignKeys);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[school]] = await connection.query(`SELECT id FROM public.schools
      WHERE id = ? AND status = 'deleting' AND deletion_due_at <= CURRENT_TIMESTAMP
      FOR UPDATE`, [schoolId]);
    if (!school) {
      await connection.rollback();
      return false;
    }
    for (const tableName of deletionOrder) {
      const table = quoteIdentifier(tableName);
      if (tableName === 'schools') {
        const [result] = await connection.query(`DELETE FROM public.${table}
          WHERE id = ? AND status = 'deleting' AND deletion_due_at <= CURRENT_TIMESTAMP`, [schoolId]);
        if (!result.affectedRows) throw new Error('School deletion was cancelled before the purge completed.');
      } else if (tableName === 'users') {
        await connection.query(`UPDATE public.${table} SET school_id = NULL
          WHERE school_id = ? AND role = 'super_admin'`, [schoolId]);
        await connection.query(`DELETE FROM public.${table}
          WHERE school_id = ? AND role <> 'super_admin'`, [schoolId]);
      } else if (tableName === 'audit_sessions' || tableName === 'otp_challenges') {
        await connection.query(`DELETE FROM public.${table}
          WHERE user_id IN (SELECT id FROM public.users WHERE school_id = ?)`, [schoolId]);
      } else {
        await connection.query(`DELETE FROM public.${table} WHERE school_id = ?`, [schoolId]);
      }
    }
    await connection.commit();
    return true;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function processExpiredSchoolDeletions({ pool, archivePool, archiveSchema, now = new Date() }) {
  if (!archivePool || archivePool === pool) return { processed: 0, errors: ['A separate archive database is not configured.'] };
  const [schools] = await pool.query(`SELECT id FROM public.schools
    WHERE status = 'deleting' AND deletion_due_at <= ? ORDER BY deletion_due_at`, [now]);
  let processed = 0;
  const errors = [];
  for (const school of schools) {
    const schoolId = Number(school.id);
    try {
      if (!await purgeSchoolData(pool, schoolId)) continue;
      await removeSchoolArchive(archivePool, archiveSchema, schoolId);
      processed += 1;
    } catch (error) {
      errors.push(`School ${schoolId}: ${error.message}`);
    }
  }
  const [expiredArchives] = await archivePool.query(`SELECT school_id AS "schoolId"
    FROM ${archiveTable(archiveSchema, 'school_deletion_archives')}
    WHERE delete_after <= ?`, [now]);
  const pendingIds = new Set(schools.map((school) => Number(school.id)));
  for (const archive of expiredArchives) {
    const schoolId = Number(archive.schoolId);
    if (pendingIds.has(schoolId)) continue;
    const [[school]] = await pool.query('SELECT status FROM public.schools WHERE id = ?', [schoolId]);
    if (school?.status === 'deleting') continue;
    try {
      await removeSchoolArchive(archivePool, archiveSchema, schoolId);
    } catch (error) {
      errors.push(`Archive for school ${schoolId}: ${error.message}`);
    }
  }
  return { processed, errors };
}

module.exports = {
  archiveSchoolForDeletion,
  getDeletionOrder,
  processExpiredSchoolDeletions,
  purgeSchoolData,
  removeSchoolArchive,
};
