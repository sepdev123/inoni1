require('dotenv').config();
const { Pool } = require('pg');
const { buildArchivePoolConfig, resolveArchiveDatabaseSchema } = require('./db');

async function checkArchiveDatabase() {
    if (!process.env.ARCHIVE_DATABASE_URL && !process.env.ARCHIVE_DB_PASSWORD) {
        throw new Error('ARCHIVE_DB_PASSWORD or ARCHIVE_DATABASE_URL must be configured locally.');
    }

    const config = buildArchivePoolConfig();
    const pool = new Pool(config);
    try {
        const schema = resolveArchiveDatabaseSchema();
        if (process.argv.includes('--init')) {
            const quotedSchema = `"${schema}"`;
            await pool.query(`CREATE SCHEMA IF NOT EXISTS ${quotedSchema}`);
            await pool.query(`CREATE TABLE IF NOT EXISTS ${quotedSchema}."academic_year_archives" (
                id BIGSERIAL PRIMARY KEY,
                academic_year_id BIGINT NOT NULL UNIQUE,
                archive_name VARCHAR(100) NOT NULL,
                archive_status VARCHAR(20) NOT NULL DEFAULT 'ready',
                archive_note TEXT NULL,
                created_by BIGINT NOT NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
            )`);
            await pool.query(`CREATE TABLE IF NOT EXISTS ${quotedSchema}."academic_year_archive_records" (
                id BIGSERIAL PRIMARY KEY,
                academic_year_id BIGINT NOT NULL,
                academic_year_name VARCHAR(100) NOT NULL,
                school_id BIGINT NULL,
                source_table VARCHAR(128) NOT NULL,
                record_data JSONB NOT NULL,
                archived_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
            )`);
            await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS academic_year_archives_year_key ON ${quotedSchema}."academic_year_archives" (academic_year_id)`);
            await pool.query(`CREATE INDEX IF NOT EXISTS academic_year_archive_records_lookup ON ${quotedSchema}."academic_year_archive_records" (academic_year_id, school_id, source_table, id)`);
        }
        const result = await pool.query(`
            SELECT current_database() AS database,
                EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = $1) AS schema_exists,
                (SELECT COUNT(*) FROM information_schema.tables
                 WHERE table_schema = $1 AND table_name IN ('academic_year_archives', 'academic_year_archive_records')) AS archive_table_count
        `, [schema]);
        const status = result.rows[0];
        console.log(JSON.stringify({
            ok: status.schema_exists && Number(status.archive_table_count) === 2,
            host: config.host || 'connection URL configured',
            database: status.database,
            schema,
            schemaExists: status.schema_exists,
            archiveTableCount: Number(status.archive_table_count),
        }));
        if (!status.schema_exists || Number(status.archive_table_count) !== 2) process.exitCode = 1;
    } finally {
        await pool.end();
    }
}

checkArchiveDatabase().catch((error) => {
    const messages = {
        ENOTFOUND: 'Archive hostname did not resolve. Verify the archive project host in Supabase Connect.',
        '28P01': 'Archive database rejected authentication. Verify its locally configured password.',
        XX000: 'Supabase pooler did not recognize the project, region, or username. Copy the Session pooler settings from the archive project.',
        ETIMEDOUT: 'Archive database connection timed out. Check network access and the Supabase endpoint.',
        ECONNREFUSED: 'Archive database refused the connection. Check its host, port, and project status.',
    };
    console.error(JSON.stringify({
        ok: false,
        code: error.code || null,
        message: messages[error.code] || (error.code ? 'Archive connection failed. Check its Supabase connection settings.' : error.message),
    }));
    process.exitCode = 1;
});
