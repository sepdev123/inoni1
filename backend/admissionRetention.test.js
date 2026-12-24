const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { purgeRejectedApplications, resolveLocalUploadPath } = require('./admissionRetention');

test('purges only expired rejected applications and their safe local uploads', async (t) => {
    const uploadDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'fkams-admissions-'));
    t.after(() => fs.rm(uploadDirectory, { recursive: true, force: true }));
    await fs.writeFile(path.join(uploadDirectory, 'photo.jpg'), 'photo');
    await fs.writeFile(path.join(uploadDirectory, 'keep.txt'), 'keep');
    const queries = [];
    let selectedExpiredApplication = false;
    const pool = {
        async query(sql, params) {
            queries.push({ sql, params });
            if (sql.trimStart().startsWith('SELECT')) {
                if (selectedExpiredApplication) return [[], {}];
                selectedExpiredApplication = true;
                return [[{
                    id: 27,
                    applicantPhotoKey: 'https://school.example/uploads/photo.jpg',
                    reportKey: '/uploads/%2e%2e/keep.txt',
                }], {}];
            }
            return [{ affectedRows: 1 }, []];
        },
    };

    const deleted = await purgeRejectedApplications(pool, uploadDirectory);

    assert.equal(deleted, 1);
    assert.equal(queries.length, 3);
    assert.match(queries[0].sql, /status = 'rejected'/);
    assert.match(queries[0].sql, /rejected_at < CURRENT_TIMESTAMP - INTERVAL '10 days'/);
    assert.deepEqual(queries[1].params, [[27]]);
    await assert.rejects(fs.access(path.join(uploadDirectory, 'photo.jpg')));
    await assert.doesNotReject(fs.access(path.join(uploadDirectory, 'keep.txt')));
});

test('stops retrying when a deletion makes no progress', async () => {
    let queryCount = 0;
    const pool = {
        async query(sql) {
            queryCount += 1;
            if (sql.trimStart().startsWith('SELECT')) {
                return [[{ id: 27, applicantPhotoKey: null, reportKey: null }], {}];
            }
            return [{ affectedRows: 0 }, []];
        },
    };

    const deleted = await purgeRejectedApplications(pool, path.join(os.tmpdir(), 'fkams-admissions-uploads'));

    assert.equal(deleted, 0);
    assert.equal(queryCount, 2);
});

test('resolves uploads only when the URL contains one safe filename', () => {
    const uploadDirectory = path.join(os.tmpdir(), 'fkams-admissions-uploads');
    assert.equal(resolveLocalUploadPath('/uploads/student.png', uploadDirectory), path.join(uploadDirectory, 'student.png'));
    assert.equal(resolveLocalUploadPath('/uploads/%2e%2e/secret.txt', uploadDirectory), null);
    assert.equal(resolveLocalUploadPath('/private/secret.txt', uploadDirectory), null);
});
