/**
 * Automatic migration handler for FKAMS
 * Runs pending migrations at server startup
 */

const fs = require('fs');
const path = require('path');
const { normalizeSql } = require('./db');

function splitStatements(sql) {
    const filtered = sql
        .split(/\r?\n/)
        .filter(line => !line.trim().startsWith('--'))
        .join('\n');

    const statements = [];
    let current = '';
    let state = 'normal';
    let quote = null;
    let dollarTag = null;

    for (let index = 0; index < filtered.length; index += 1) {
        const char = filtered[index];
        const next = filtered[index + 1];

        if (state === 'single') {
            current += char;
            if (char === "'" && filtered[index - 1] !== '\\') state = 'normal';
            continue;
        }

        if (state === 'double') {
            current += char;
            if (char === '"' && filtered[index - 1] !== '\\') state = 'normal';
            continue;
        }

        if (state === 'dollar') {
            if (filtered.startsWith(dollarTag, index)) {
                current += dollarTag;
                index += dollarTag.length - 1;
                state = 'normal';
                dollarTag = null;
                continue;
            }
            current += char;
            continue;
        }

        if (state === 'normal') {
            if (char === "'") {
                current += char;
                state = 'single';
                continue;
            }
            if (char === '"') {
                current += char;
                state = 'double';
                continue;
            }
            if (char === '$') {
                const match = filtered.slice(index).match(/^\$[A-Za-z_][A-Za-z0-9_]*\$/) || filtered.slice(index).match(/^\$\$/);
                if (match) {
                    dollarTag = match[0];
                    current += dollarTag;
                    index += dollarTag.length - 1;
                    state = 'dollar';
                    continue;
                }
            }
            if (char === ';') {
                const statement = current.trim();
                if (statement && !/^(SET|PREPARE|EXECUTE|DEALLOCATE)\b/i.test(statement)) {
                    statements.push(normalizeSql(statement));
                }
                current = '';
                continue;
            }
            current += char;
        }
    }

    const trailing = current.trim();
    if (trailing && !/^(SET|PREPARE|EXECUTE|DEALLOCATE)\b/i.test(trailing)) {
        statements.push(normalizeSql(trailing));
    }

    return statements;
}

function isIgnorableMigrationError(error) {
    return error.code === '42P07' || error.code === '42701' || error.code === '42710'
        || error.code === 'ER_TABLE_EXISTS_ERROR' || error.code === 'ER_DUP_FIELDNAME'
        || error.code === 'ER_DUP_KEYNAME' || error.code === 'ER_FK_DUP_NAME'
        || /already exists|duplicate/i.test(error.message);
}

async function runPendingMigrations(pool) {
    const migrationLock = await pool.getConnection();
    try {
        const [lockRow] = await migrationLock.query("SELECT pg_try_advisory_lock(hashtext('fkams'), hashtext('migrations')) AS acquired");
        if (!lockRow?.acquired) {
            console.log('  → Pending migrations are already running in another process; skipping duplicate startup migration.');
            return;
        }
        console.log('🔄 Checking for pending migrations...');

        const migrationsDir = path.join(__dirname, 'migrations');
        const migrationFiles = fs.readdirSync(migrationsDir)
            .filter(f => /^\d+_.*\.sql$/.test(f))
            .sort();

        await pool.query('CREATE EXTENSION IF NOT EXISTS pgcrypto');
        const baseSchema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf-8');
        const baseStatements = splitStatements(baseSchema).map(statement => statement.replace(/CREATE TABLE(?! IF NOT EXISTS)/gi, 'CREATE TABLE IF NOT EXISTS'));
        const baseConnection = await pool.getConnection();
        try {
            for (const statement of baseStatements) {
                try { await baseConnection.query(statement); } catch (error) {
                    if (!isIgnorableMigrationError(error)) throw error;
                }
            }
            console.log('  ✓ schema.sql');
        } finally {
            baseConnection.release();
        }

        for (const file of migrationFiles) {
            const migrationPath = path.join(migrationsDir, file);
            const sql = fs.readFileSync(migrationPath, 'utf-8');
            const statements = splitStatements(sql);
            console.log(`  → ${file}`);

            const connection = await pool.getConnection();
            try {
                for (const statement of statements) {
                    try {
                        await connection.query(statement);
                    } catch (err) {
                        // Allow "already exists" errors - they're not failures
                        if (isIgnorableMigrationError(err)) {
                            // Silently skip
                            continue;
                        }
                        // Re-throw other errors
                        throw err;
                    }
                }
                console.log(`  ✓ ${file}`);
            } catch (error) {
                console.error(`  ✗ ${file}: ${error.message}`);
                throw error;
            } finally {
                connection.release();
            }
        }

        console.log('✅ Migrations complete\n');
    } finally {
        try { await migrationLock.query("SELECT pg_advisory_unlock(hashtext('fkams'), hashtext('migrations'))"); }
        finally { migrationLock.release(); }
    }
}

module.exports = { runPendingMigrations };
