const fs = require('node:fs/promises');
const path = require('node:path');

const BATCH_SIZE = 100;

function resolveLocalUploadPath(fileUrl, uploadDirectory) {
    if (typeof fileUrl !== 'string' || !fileUrl.trim()) return null;
    let filename;
    try {
        const pathname = new URL(fileUrl, 'http://localhost').pathname;
        if (!pathname.startsWith('/uploads/')) return null;
        filename = decodeURIComponent(pathname.slice('/uploads/'.length));
    } catch {
        return null;
    }
    if (!filename || filename === '.' || filename === '..' || filename.includes('/') || filename.includes('\\')) return null;
    const root = path.resolve(uploadDirectory);
    const resolved = path.resolve(root, filename);
    return path.dirname(resolved) === root ? resolved : null;
}

async function purgeRejectedApplications(pool, uploadDirectory) {
    if (!pool || !uploadDirectory) throw new TypeError('A database pool and uploads directory are required.');

    let deletedCount = 0;
    while (true) {
        const [applications] = await pool.query(`SELECT id, applicant_photo_key AS applicantPhotoKey, report_key AS reportKey
            FROM applications
            WHERE status = 'rejected'
              AND rejected_at < CURRENT_TIMESTAMP - INTERVAL '10 days'
            ORDER BY rejected_at, id
            LIMIT ${BATCH_SIZE}`);
        if (!applications.length) return deletedCount;

        const applicationIds = [];
        for (const application of applications) {
            for (const fileUrl of [application.applicantPhotoKey, application.reportKey]) {
                const filePath = resolveLocalUploadPath(fileUrl, uploadDirectory);
                if (filePath) await fs.rm(filePath, { force: true });
            }
            applicationIds.push(application.id);
        }

        const [result] = await pool.query(`DELETE FROM applications
            WHERE id IN (?)
              AND status = 'rejected'
              AND rejected_at < CURRENT_TIMESTAMP - INTERVAL '10 days'`, [applicationIds]);
        const affectedRows = Number(result.affectedRows || 0);
        if (!affectedRows) return deletedCount;
        deletedCount += affectedRows;
    }
}

module.exports = { purgeRejectedApplications, resolveLocalUploadPath };
