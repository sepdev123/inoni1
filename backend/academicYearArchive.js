function quoteIdentifier(identifier) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) {
        throw new Error('Invalid database identifier in archive source schema.');
    }
    return `"${identifier}"`;
}

function archiveTable(schema, table) {
    return `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`;
}

function archiveColumnType(column) {
    if (column.data_type === 'ARRAY') {
        const elementType = {
            _int2: 'SMALLINT', _int4: 'INTEGER', _int8: 'BIGINT', _bool: 'BOOLEAN',
            _text: 'TEXT', _varchar: 'VARCHAR(255)', _uuid: 'UUID', _jsonb: 'JSONB',
        }[column.udt_name] || 'TEXT';
        return `${elementType}[]`;
    }
    if (column.data_type === 'character varying') return `VARCHAR(${column.character_maximum_length || 255})`;
    if (column.data_type === 'character') return `CHAR(${column.character_maximum_length || 1})`;
    if (column.data_type === 'numeric' && column.numeric_precision) {
        return `NUMERIC(${column.numeric_precision}, ${column.numeric_scale || 0})`;
    }
    if (column.data_type === 'USER-DEFINED') return 'VARCHAR(255)';
    const supportedTypes = new Set([
        'smallint', 'integer', 'bigint', 'boolean', 'date', 'text', 'numeric', 'real',
        'double precision', 'timestamp without time zone', 'timestamp with time zone',
        'time without time zone', 'time with time zone', 'uuid', 'json', 'jsonb',
        'bytea', 'interval',
    ]);
    return supportedTypes.has(column.data_type) ? column.data_type : 'TEXT';
}

async function ensureRelationalArchiveTable(archiveConnection, schema, tableName, columns) {
    const table = archiveTable(schema, tableName);
    const definitions = columns.map((column) => (
        `${quoteIdentifier(column.column_name)} ${archiveColumnType(column)}${column.is_nullable === 'NO' ? ' NOT NULL' : ''}`
    ));
    await archiveConnection.query(`CREATE TABLE IF NOT EXISTS ${table} (${definitions.join(', ')})`);
    for (const column of columns) {
        await archiveConnection.query(
            `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${quoteIdentifier(column.column_name)} ${archiveColumnType(column)}`,
        );
    }
}

async function replaceRelationalArchiveRows({ archiveConnection, schema, tableName, columns, rows, filter }) {
    const table = archiveTable(schema, tableName);
    const columnNames = columns.map((column) => quoteIdentifier(column.column_name));
    await archiveConnection.query(`DELETE FROM ${table} WHERE ${filter.clause}`, filter.values);
    const batchSize = Math.max(1, Math.min(100, Math.floor(30000 / Math.max(columns.length, 1))));
    for (let offset = 0; offset < rows.length; offset += batchSize) {
        const batch = rows.slice(offset, offset + batchSize);
        const values = [];
        const placeholders = batch.map((row) => {
            const start = values.length;
            for (const column of columns) values.push(row[column.column_name] ?? null);
            return `(${columns.map((_column, index) => `$${start + index + 1}`).join(', ')})`;
        });
        await archiveConnection.query(
            `INSERT INTO ${table} (${columnNames.join(', ')}) VALUES ${placeholders.join(', ')}`,
            values,
        );
    }
}

function getArchiveFilter(columns, year, studentIds) {
    if (columns.has('academic_year_id')) return { clause: '"academic_year_id" = ?', values: [year.id] };
    if (columns.has('academic_year')) return { clause: '"academic_year" = ?', values: [year.name] };
    if (columns.has('school_year')) return { clause: '"school_year" = ?', values: [year.name] };
    const dateColumn = ['attendance_date', 'paid_at', 'payment_date', 'transaction_date', 'event_date', 'due_date', 'date', 'created_at']
        .find((column) => columns.has(column));
    if (columns.has('student_id') && studentIds.length && dateColumn && year.start_date && year.end_date) {
        return {
            clause: `"student_id" IN (?) AND "${dateColumn}" >= ?::date AND "${dateColumn}" < ?::date + INTERVAL '1 day'`,
            values: [studentIds, year.start_date, year.end_date],
        };
    }
    if (columns.has('student_id') && studentIds.length) {
        return { clause: '"student_id" IN (?)', values: [studentIds] };
    }
    return null;
}

async function archiveAcademicYearSnapshot({ sourceConnection, archiveConnection, schema = 'inoni', year, studentIds = [], studentsSnapshot = [] }) {
    const recordsTable = archiveTable(schema, 'academic_year_archive_records');
    await archiveConnection.query(`CREATE TABLE IF NOT EXISTS ${recordsTable} (
        id BIGSERIAL PRIMARY KEY,
        academic_year_id BIGINT NOT NULL,
        academic_year_name VARCHAR(100) NOT NULL,
        school_id BIGINT NULL,
        source_table VARCHAR(128) NOT NULL,
        record_data JSONB NOT NULL,
        archived_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
    await archiveConnection.query(`CREATE INDEX IF NOT EXISTS academic_year_archive_records_lookup ON ${recordsTable} (academic_year_id, school_id, source_table, id)`);

    await archiveConnection.query(`DELETE FROM ${recordsTable} WHERE academic_year_id = ?`, [year.id]);

    const [columnRows] = await sourceConnection.query(`
        SELECT table_name, column_name, data_type, udt_name, character_maximum_length,
            numeric_precision, numeric_scale, is_nullable
        FROM information_schema.columns
        WHERE table_schema = 'public'
        ORDER BY table_name, ordinal_position
    `);
    const tableColumns = new Map();
    for (const row of columnRows) {
        if (row.table_name === 'academic_year_archive_records' || row.table_name === 'academic_year_archives') continue;
        if (!tableColumns.has(row.table_name)) tableColumns.set(row.table_name, []);
        tableColumns.get(row.table_name).push(row);
    }

    const selectedRows = [];
    const studentSchoolById = new Map(studentsSnapshot.map((student) => [Number(student.id), student.school_id ?? null]));
    for (const [tableName, columnDefinitions] of tableColumns) {
        const columns = new Set(columnDefinitions.map((column) => column.column_name));
        let filter = getArchiveFilter(columns, year, studentIds);
        if (tableName === 'academic_years') {
            filter = { clause: '"id" = ?', values: [year.id] };
        }
        if (!filter) continue;

        const [sourceRows] = tableName === 'students' && Array.isArray(studentsSnapshot)
            ? [studentsSnapshot]
            : await sourceConnection.query(
                `SELECT * FROM ${quoteIdentifier(tableName)} WHERE ${filter.clause}`,
                filter.values,
            );
        const rows = tableName === 'academic_years'
            ? sourceRows.map((row) => ({ ...row, status: 'closed', is_current: false }))
            : sourceRows;
        await ensureRelationalArchiveTable(archiveConnection, schema, tableName, columnDefinitions);
        await replaceRelationalArchiveRows({
            archiveConnection,
            schema,
            tableName,
            columns: columnDefinitions,
            rows,
            filter,
        });
        for (const row of rows) {
            const record = { ...row };
            selectedRows.push({
                tableName,
                record,
                schoolId: record.school_id ?? studentSchoolById.get(Number(record.student_id)) ?? null,
            });
        }
    }

    for (let offset = 0; offset < selectedRows.length; offset += 100) {
        const batch = selectedRows.slice(offset, offset + 100);
        const values = [];
        const placeholders = batch.map(({ tableName, record, schoolId }) => {
            values.push(year.id, year.name, schoolId, tableName, JSON.stringify(record));
            const start = values.length - 4;
            return `($${start + 1}, $${start + 2}, $${start + 3}, $${start + 4}, $${start + 5}::jsonb)`;
        });
        await archiveConnection.query(
            `INSERT INTO ${recordsTable} (academic_year_id, academic_year_name, school_id, source_table, record_data) VALUES ${placeholders.join(', ')}`,
            values,
        );
    }

    return {
        tableCount: new Set(selectedRows.map((row) => row.tableName)).size,
        recordCount: selectedRows.length,
    };
}

module.exports = { archiveAcademicYearSnapshot };
