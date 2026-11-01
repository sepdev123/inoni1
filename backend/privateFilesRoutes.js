const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const multer = require('multer');
const sanitizeHtml = require('sanitize-html');

const MAX_CONTENT_LENGTH = 800_000;
const MAX_FILE_SIZE = 20 * 1024 * 1024;
const FILE_TYPES = {
  '.pdf': ['application/pdf'],
  '.doc': ['application/msword', 'application/octet-stream'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/zip', 'application/octet-stream'],
  '.rtf': ['application/rtf', 'text/rtf', 'application/octet-stream'],
  '.txt': ['text/plain', 'application/octet-stream'],
  '.png': ['image/png'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.webp': ['image/webp'],
};

function safeHtml(value) {
  return sanitizeHtml(String(value || ''), {
    allowedTags: [
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'div', 'span', 'br', 'hr',
      'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup', 'blockquote',
      'ul', 'ol', 'li', 'a', 'img', 'table', 'thead', 'tbody', 'tr', 'th',
      'td', 'header', 'footer', 'section',
    ],
    allowedAttributes: {
      '*': ['style', 'class'],
      a: ['href', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height', 'style'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan'],
    },
    allowedStyles: {
      '*': {
        'font-family': [/^[a-zA-Z0-9 ,'"-]{1,80}$/],
        'font-size': [/^\d{1,3}(px|pt|em|rem|%)$/],
        color: [/^#[0-9a-fA-F]{3,8}$/, /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/],
        'background-color': [/^#[0-9a-fA-F]{3,8}$/, /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/],
        'text-align': [/^(left|right|center|justify)$/],
        'margin-left': [/^\d{1,3}(px|pt|em|rem|%)$/],
        width: [/^\d{1,4}(px|pt|em|rem|%)$/],
        height: [/^\d{1,4}(px|pt|em|rem|%)$/],
        'max-width': [/^\d{1,4}(px|pt|em|rem|%)$/],
        border: [/^[\w# .-]{1,40}$/],
        padding: [/^\d{1,3}(px|pt|em|rem)(\s+\d{1,3}(px|pt|em|rem)){0,3}$/],
        'border-collapse': [/^(collapse|separate)$/],
        'page-break-before': [/^always$/],
        'break-before': [/^page$/],
      },
    },
    allowedSchemes: ['https', 'mailto'],
    allowedSchemesByTag: { img: ['data'] },
    transformTags: {
      a: sanitizeHtml.simpleTransform('a', { target: '_blank', rel: 'noopener noreferrer' }),
      img: (_tagName, attribs) => {
        if (/^data:image\/(jpeg|png|webp);base64,/i.test(attribs.src || '')) return { tagName: 'img', attribs };
        const safeAttribs = { ...attribs };
        delete safeAttribs.src;
        return { tagName: 'img', attribs: safeAttribs };
      },
    },
  });
}

function createPrivateFilesRouter({
  pool,
  requireAuth,
  runWithSchoolContext,
  uploadDirectory,
  startUpgradeCheckout,
}) {
  const router = express.Router();
  const privateDirectory = path.join(uploadDirectory, '..', 'private-file-uploads');
  fs.mkdirSync(privateDirectory, { recursive: true });
  const upload = multer({
    storage: multer.diskStorage({
      destination: privateDirectory,
      filename: (_req, file, callback) => {
        const extension = path.extname(file.originalname || '').toLowerCase();
        callback(null, `${crypto.randomUUID()}${extension}`);
      },
    }),
    limits: { fileSize: MAX_FILE_SIZE, files: 1 },
    fileFilter: (_req, file, callback) => {
      const extension = path.extname(file.originalname || '').toLowerCase();
      const allowed = FILE_TYPES[extension]?.includes(file.mimetype);
      callback(allowed ? null : Object.assign(new Error('Choose a supported PDF, Word, RTF, text, PNG, JPG, or WebP file.'), { statusCode: 400 }), allowed);
    },
  });

  const userId = (req) => Number(req.user.sub);
  const schoolId = (req) => {
    const value = req.user.schoolId ?? req.user.school_id;
    return value == null || value === '' ? null : Number(value);
  };
  const adminOnly = (req, res, next) => req.user.role === 'super_admin'
    ? next()
    : res.status(403).json({ error: 'Super Admin access is required.' });
  const readSettings = async () => runWithSchoolContext({ platformAdmin: true }, async () => {
    const [rows] = await pool.query(`SELECT free_upload_limit AS "freeUploadLimit",
      upgrade_price_rwf AS "upgradePriceRwf", upgrade_upload_credits AS "upgradeUploadCredits"
      FROM private_file_settings WHERE id = 1`);
    if (!rows[0]) throw new Error('Private Files settings are not initialized.');
    return rows[0];
  });
  const ensureAccount = async (req) => {
    const id = userId(req);
    const school = schoolId(req);
    const settings = await readSettings();
    const [inserted] = await pool.query(`INSERT INTO private_file_accounts (user_id, school_id, upload_allowance)
      VALUES (?, ?, ?) ON CONFLICT (user_id) DO NOTHING RETURNING user_id`,
    [id, school, settings.freeUploadLimit]);
    if (inserted.affectedRows && Number(settings.freeUploadLimit) > 0) {
      await pool.query(`INSERT INTO private_file_credit_events (user_id, school_id, event_type, upload_credits)
        VALUES (?, ?, 'initial', ?)`, [id, school, settings.freeUploadLimit]);
    }
    const [[account]] = await pool.query(`SELECT upload_allowance AS "uploadAllowance",
      free_uploads_used AS "freeUploadsUsed", paid_upload_credits AS "paidUploadCredits"
      FROM private_file_accounts WHERE user_id = ?`, [id]);
    if (!account) throw new Error('Private Files account could not be initialized.');
    return { ...account, settings };
  };
  const validId = (value) => /^\d{1,18}$/.test(String(value || ''));
  const getOwnedFile = async (req, id) => {
    const [rows] = await pool.query(`SELECT id, owner_id AS "ownerId", title, file_kind AS "fileKind",
      content_html AS "contentHtml", stored_name AS "storedName",
      original_filename AS "originalFilename", mime_type AS "mimeType",
      file_size AS "fileSize", page_settings AS "pageSettings",
      share_expires_at AS "shareExpiresAt", created_at AS "createdAt", updated_at AS "updatedAt"
      FROM private_files WHERE id = ? AND owner_id = ?`, [id, userId(req)]);
    return rows[0];
  };
  const privateFilePath = (storedName) => {
    if (!/^[0-9a-f-]{36}\.(pdf|doc|docx|rtf|txt|png|jpg|jpeg|webp)$/i.test(storedName || '')) return null;
    return path.join(privateDirectory, storedName);
  };

  router.get('/settings', requireAuth, async (req, res) => {
    const account = await ensureAccount(req);
    res.json({
      freeUploadLimit: account.settings.freeUploadLimit,
      upgradePriceRwf: account.settings.upgradePriceRwf,
      upgradeUploadCredits: account.settings.upgradeUploadCredits,
      uploadsRemaining: Number(account.uploadAllowance),
    });
  });

  router.get('/documents', requireAuth, async (req, res) => {
    await ensureAccount(req);
    const [documents] = await pool.query(`SELECT id, title, file_kind AS "fileKind",
      original_filename AS "originalFilename", mime_type AS "mimeType", file_size AS "fileSize",
      share_expires_at AS "shareExpiresAt", created_at AS "createdAt", updated_at AS "updatedAt"
      FROM private_files WHERE owner_id = ? ORDER BY updated_at DESC, id DESC`,
    [userId(req)]);
    res.json({ documents });
  });

  router.get('/stats', requireAuth, async (req, res) => {
    const account = await ensureAccount(req);
    const [[summary]] = await pool.query(`SELECT COUNT(*)::INTEGER AS "documentCount",
      COUNT(*) FILTER (WHERE file_kind = 'upload')::INTEGER AS "uploadCount",
      COUNT(*) FILTER (WHERE file_kind = 'note')::INTEGER AS "noteCount"
      FROM private_files WHERE owner_id = ?`, [userId(req)]);
    res.json({ ...summary, uploadsRemaining: Number(account.uploadAllowance) });
  });

  router.post('/notes', requireAuth, async (req, res) => {
    const title = String(req.body?.title || '').trim();
    const content = String(req.body?.contentHtml || '');
    const allowedSettings = req.body?.pageSettings && typeof req.body.pageSettings === 'object' ? req.body.pageSettings : {};
    if (!title || title.length > 180 || !content.trim() || Buffer.byteLength(content, 'utf8') > MAX_CONTENT_LENGTH) {
      return res.status(400).json({ error: 'A title up to 180 characters and note content up to 800 KB are required.' });
    }
    const pageSettings = {
      margin: ['narrow', 'normal', 'wide'].includes(allowedSettings.margin) ? allowedSettings.margin : 'normal',
      background: /^#[0-9a-fA-F]{6}$/.test(allowedSettings.background || '') ? allowedSettings.background : '#ffffff',
    };
    const [result] = await pool.query(`INSERT INTO private_files
      (owner_id, school_id, title, file_kind, content_html, page_settings)
      VALUES (?, ?, ?, 'note', ?, ?::jsonb) RETURNING id`,
    [userId(req), schoolId(req), title, safeHtml(content), JSON.stringify(pageSettings)]);
    res.status(201).json({ id: result.insertId, message: 'Note saved to Private Files.' });
  });

  router.put('/notes/:id', requireAuth, async (req, res) => {
    if (!validId(req.params.id)) return res.status(404).json({ error: 'Document not found.' });
    const title = String(req.body?.title || '').trim();
    const content = String(req.body?.contentHtml || '');
    if (!title || title.length > 180 || !content.trim() || Buffer.byteLength(content, 'utf8') > MAX_CONTENT_LENGTH) {
      return res.status(400).json({ error: 'A title up to 180 characters and note content up to 800 KB are required.' });
    }
    const sourceSettings = req.body?.pageSettings && typeof req.body.pageSettings === 'object' ? req.body.pageSettings : {};
    const pageSettings = {
      margin: ['narrow', 'normal', 'wide'].includes(sourceSettings.margin) ? sourceSettings.margin : 'normal',
      background: /^#[0-9a-fA-F]{6}$/.test(sourceSettings.background || '') ? sourceSettings.background : '#ffffff',
    };
    const [result] = await pool.query(`UPDATE private_files SET title = ?, content_html = ?,
      page_settings = ?::jsonb, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND owner_id = ? AND file_kind = 'note'`,
    [title, safeHtml(content), JSON.stringify(pageSettings), req.params.id, userId(req)]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Note not found.' });
    res.json({ message: 'Note updated.' });
  });

  router.get('/documents/:id', requireAuth, async (req, res) => {
    if (!validId(req.params.id)) return res.status(404).json({ error: 'Document not found.' });
    const file = await getOwnedFile(req, req.params.id);
    if (!file) return res.status(404).json({ error: 'Document not found.' });
    res.json({ document: { ...file, contentHtml: file.fileKind === 'note' ? safeHtml(file.contentHtml) : undefined } });
  });

  router.post('/upload', requireAuth, (req, res, next) => upload.single('file')(req, res, (error) => {
    if (error) return res.status(error.statusCode || 400).json({ error: error.message || 'The file could not be uploaded.' });
    return next();
  }), async (req, res) => {
    const file = req.file;
    const title = String(req.body?.title || file?.originalname || '').trim().slice(0, 180);
    if (!file || !title) {
      if (file) fs.rmSync(file.path, { force: true });
      return res.status(400).json({ error: 'Choose a file and provide its title.' });
    }
    try {
      await ensureAccount(req);
    } catch (error) {
      fs.rmSync(file.path, { force: true });
      throw error;
    }
    const extension = path.extname(file.originalname || '').toLowerCase();
    const header = Buffer.alloc(16);
    try {
      const handle = await fs.promises.open(file.path, 'r');
      try {
        await handle.read(header, 0, header.length, 0);
      } finally {
        await handle.close();
      }
    } catch (error) {
      fs.rmSync(file.path, { force: true });
      throw error;
    }
    const signatureValid = extension === '.pdf' ? header.subarray(0, 5).toString() === '%PDF-'
      : extension === '.png' ? header.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : ['.jpg', '.jpeg'].includes(extension) ? header.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
          : extension === '.webp' ? header.subarray(0, 4).toString() === 'RIFF' && header.subarray(8, 12).toString() === 'WEBP'
            : extension === '.docx' ? header.subarray(0, 2).toString() === 'PK'
              : extension === '.doc' ? header.subarray(0, 8).equals(Buffer.from([208, 207, 17, 224, 161, 177, 26, 225]))
                : extension === '.rtf' ? header.toString().startsWith('{\\rtf')
                  : extension === '.txt' ? !header.includes(0)
                    : false;
    if (!signatureValid) {
      fs.rmSync(file.path, { force: true });
      return res.status(400).json({ error: 'The file contents do not match its file type.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [accounts] = await connection.query(`SELECT upload_allowance AS "uploadAllowance",
        free_uploads_used AS "freeUploadsUsed", paid_upload_credits AS "paidUploadCredits"
        FROM private_file_accounts WHERE user_id = ? FOR UPDATE`, [userId(req)]);
      const currentSettings = await runWithSchoolContext({ platformAdmin: true }, async () => {
        const [[settings]] = await connection.query(`SELECT free_upload_limit AS "freeUploadLimit"
          FROM private_file_settings WHERE id = 1`);
        return settings;
      });
      if (!accounts.length) {
        await connection.rollback();
        fs.rmSync(file.path, { force: true });
        return res.status(409).json({ error: 'Private Files quota is not ready. Refresh and try again.' });
      }
      const useFreeCredit = Number(accounts[0].freeUploadsUsed) < Number(currentSettings.freeUploadLimit);
      if (Number(accounts[0].uploadAllowance) < 1
        || (!useFreeCredit && Number(accounts[0].paidUploadCredits) < 1)) {
        await connection.rollback();
        fs.rmSync(file.path, { force: true });
        return res.status(402).json({ error: 'Your upload allowance is used. Purchase more upload credits to continue.' });
      }
      const [result] = await connection.query(`INSERT INTO private_files
        (owner_id, school_id, title, file_kind, stored_name, original_filename, mime_type, file_size)
        VALUES (?, ?, ?, 'upload', ?, ?, ?, ?) RETURNING id`,
      [userId(req), schoolId(req), title, path.basename(file.filename), path.basename(file.originalname.replace(/\\/g, '/')), file.mimetype, file.size]);
      await connection.query(`UPDATE private_file_accounts
        SET upload_allowance = upload_allowance - 1,
          free_uploads_used = free_uploads_used + ?,
          paid_upload_credits = paid_upload_credits - ?,
          updated_at = CURRENT_TIMESTAMP WHERE user_id = ?`,
      [useFreeCredit ? 1 : 0, useFreeCredit ? 0 : 1, userId(req)]);
      await connection.commit();
      res.status(201).json({ id: result.insertId, message: 'File securely uploaded.' });
    } catch (error) {
      await connection.rollback();
      fs.rmSync(file.path, { force: true });
      throw error;
    } finally {
      connection.release();
    }
  });

  router.get('/documents/:id/file', requireAuth, async (req, res) => {
    if (!validId(req.params.id)) return res.status(404).json({ error: 'Document not found.' });
    const file = await getOwnedFile(req, req.params.id);
    const filePath = file?.fileKind === 'upload' ? privateFilePath(file.storedName) : null;
    if (!filePath || !fs.existsSync(filePath)) return res.status(404).json({ error: 'Uploaded file not found.' });
    const inline = req.query.inline === 'true' && ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(file.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!inline) res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.type(file.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(path.basename(file.originalFilename))}"`);
    return res.sendFile(filePath);
  });

  router.delete('/documents/:id', requireAuth, async (req, res) => {
    if (!validId(req.params.id)) return res.status(404).json({ error: 'Document not found.' });
    const file = await getOwnedFile(req, req.params.id);
    if (!file) return res.status(404).json({ error: 'Document not found.' });
    const [result] = await pool.query('DELETE FROM private_files WHERE id = ? AND owner_id = ?', [req.params.id, userId(req)]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Document not found.' });
    const filePath = privateFilePath(file.storedName);
    if (filePath) await fs.promises.rm(filePath, { force: true });
    res.json({ message: 'Document deleted.' });
  });

  router.post('/documents/:id/share', requireAuth, async (req, res) => {
    if (!validId(req.params.id)) return res.status(404).json({ error: 'Document not found.' });
    const file = await getOwnedFile(req, req.params.id);
    if (!file) return res.status(404).json({ error: 'Document not found.' });
    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const [result, updatedRows] = await pool.query(`UPDATE private_files SET share_token_hash = ?,
      share_expires_at = CURRENT_TIMESTAMP + INTERVAL '7 days', updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND owner_id = ? RETURNING share_expires_at AS "shareExpiresAt"`,
    [tokenHash, req.params.id, userId(req)]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Document not found.' });
    res.json({
      url: `/api/private-files/shared/${token}`,
      expiresAt: updatedRows[0].shareExpiresAt,
      message: 'A private share link, valid for seven days, was created.',
    });
  });

  router.delete('/documents/:id/share', requireAuth, async (req, res) => {
    if (!validId(req.params.id)) return res.status(404).json({ error: 'Document not found.' });
    const [result] = await pool.query(`UPDATE private_files SET share_token_hash = NULL,
      share_expires_at = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND owner_id = ?`, [req.params.id, userId(req)]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Document not found.' });
    res.json({ message: 'Share link revoked.' });
  });

  router.get('/shared/:token', async (req, res) => {
    if (!/^[0-9a-f]{64}$/i.test(req.params.token)) return res.status(404).send('This share link is invalid or expired.');
    const hash = crypto.createHash('sha256').update(req.params.token).digest('hex');
    const [rows] = await runWithSchoolContext({ platformAdmin: true }, () => pool.query(`SELECT title,
      file_kind AS "fileKind", content_html AS "contentHtml", stored_name AS "storedName",
      original_filename AS "originalFilename", share_expires_at AS "shareExpiresAt"
      FROM private_files WHERE share_token_hash = ? AND share_expires_at > CURRENT_TIMESTAMP`,
    [hash]));
    const file = rows[0];
    if (!file) return res.status(404).send('This share link is invalid or expired.');
    const title = file.title.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
    const content = file.fileKind === 'note'
      ? safeHtml(file.contentHtml)
      : `<p><a href="/api/private-files/shared/${req.params.token}/download">Download ${title}</a></p>`;
    res.set({
      'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
    }).type('html').send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><style>body{font:16px Arial,sans-serif;background:#f1f5f9;color:#1e293b;margin:0;padding:24px}.page{max-width:850px;min-height:80vh;margin:auto;padding:48px;background:white;box-shadow:0 10px 40px #0f172a18}img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #94a3b8;padding:8px}@media(max-width:600px){.page{padding:20px}}</style></head><body><main class="page"><h1>${title}</h1>${content}</main></body></html>`);
  });

  router.get('/shared/:token/download', async (req, res) => {
    if (!/^[0-9a-f]{64}$/i.test(req.params.token)) return res.status(404).json({ error: 'This share link is invalid or expired.' });
    const hash = crypto.createHash('sha256').update(req.params.token).digest('hex');
    const [rows] = await runWithSchoolContext({ platformAdmin: true }, () => pool.query(`SELECT stored_name AS "storedName",
      original_filename AS "originalFilename", mime_type AS "mimeType"
      FROM private_files WHERE share_token_hash = ? AND file_kind = 'upload'
        AND share_expires_at > CURRENT_TIMESTAMP`, [hash]));
    const file = rows[0];
    const filePath = file ? privateFilePath(file.storedName) : null;
    if (!filePath || !fs.existsSync(filePath)) return res.status(404).json({ error: 'This shared file is no longer available.' });
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type(file.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(path.basename(file.originalFilename))}"`);
    return res.sendFile(filePath);
  });

  router.post('/upgrade/checkout', requireAuth, async (req, res) => {
    if (typeof startUpgradeCheckout !== 'function') {
      return res.status(503).json({ error: 'Mobile money checkout is unavailable.' });
    }
    const phoneNumber = String(req.body?.phoneNumber || '').trim();
    if (!/^\+?250\d{9}$/.test(phoneNumber)) {
      return res.status(400).json({ error: 'Enter a Rwanda mobile-money number using 250 followed by nine digits.' });
    }
    const settings = await readSettings();
    const paymentSchoolId = schoolId(req);
    return startUpgradeCheckout({ req, res, phoneNumber, amount: Number(settings.upgradePriceRwf), schoolId: paymentSchoolId });
  });

  router.get('/upgrade/transactions/:id', requireAuth, async (req, res) => {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(404).json({ error: 'Payment transaction not found.' });
    const [rows] = await pool.query(`SELECT id, amount, currency,
      CASE WHEN status = 'pending' AND initiated_at < CURRENT_TIMESTAMP - INTERVAL '10 minutes'
        THEN 'review_required' ELSE status END AS status,
      COALESCE(provider_description, CASE
        WHEN status = 'pending' AND initiated_at < CURRENT_TIMESTAMP - INTERVAL '10 minutes'
          THEN 'The provider has not confirmed this payment yet. Credits are not added until a verified callback arrives.'
        ELSE NULL END) AS description,
      initiated_at AS "initiatedAt", completed_at AS "completedAt"
      FROM mobile_payment_transactions
      WHERE id = ?::UUID AND category = 'private-files-upgrade' AND document_owner_id = ?`,
    [req.params.id, userId(req)]);
    if (!rows.length) return res.status(404).json({ error: 'Payment transaction not found.' });
    res.json({ transaction: rows[0] });
  });

  router.get('/admin/overview', requireAuth, adminOnly, async (_req, res) => {
    const data = await runWithSchoolContext({ platformAdmin: true }, async () => {
      const settings = await readSettings();
      const [[summary]] = await pool.query(`SELECT COUNT(*)::INTEGER AS "activeUsers",
        COALESCE(SUM(upload_allowance), 0)::INTEGER AS "uploadsRemaining",
        (SELECT COUNT(*)::INTEGER FROM private_files) AS "documentCount",
        (SELECT COUNT(*)::INTEGER FROM private_files WHERE file_kind = 'upload') AS "uploadCount",
        COALESCE((SELECT SUM(amount) FROM mobile_payment_transactions
          WHERE category = 'private-files-upgrade' AND status = 'successful'), 0) AS income
        FROM private_file_accounts`);
      const [schools] = await pool.query(`SELECT s.id AS "schoolId", s.school_name AS "schoolName",
        COALESCE(a."payingUsers", 0)::INTEGER AS "payingUsers",
        COALESCE(f."documentCount", 0)::INTEGER AS "documentCount",
        COALESCE(p.income, 0) AS income
        FROM schools s
        LEFT JOIN (
          SELECT school_id, COUNT(DISTINCT document_owner_id)::INTEGER AS "payingUsers"
          FROM mobile_payment_transactions
          WHERE category = 'private-files-upgrade' AND status = 'successful'
          GROUP BY school_id
        ) a ON a.school_id = s.id
        LEFT JOIN (
          SELECT school_id, COUNT(*)::INTEGER AS "documentCount"
          FROM private_files GROUP BY school_id
        ) f ON f.school_id = s.id
        LEFT JOIN (
          SELECT school_id, SUM(amount) AS income
          FROM mobile_payment_transactions
          WHERE category = 'private-files-upgrade' AND status = 'successful'
          GROUP BY school_id
        ) p ON p.school_id = s.id
        ORDER BY income DESC, "documentCount" DESC`);
      const [buyers] = await pool.query(`SELECT u.id AS "userId", u.full_name AS "userName",
        s.school_name AS "schoolName", COUNT(p.id)::INTEGER AS "purchaseCount",
        COALESCE(SUM(p.amount), 0) AS income
        FROM users u JOIN mobile_payment_transactions p ON p.document_owner_id = u.id
        LEFT JOIN schools s ON s.id = p.school_id
        WHERE p.category = 'private-files-upgrade' AND p.status = 'successful'
        GROUP BY u.id, u.full_name, s.school_name ORDER BY income DESC, "purchaseCount" DESC LIMIT 100`);
      const [incomeByMonth] = await pool.query(`SELECT to_char(date_trunc('month', completed_at), 'Mon YYYY') AS month,
        SUM(amount) AS income
        FROM mobile_payment_transactions
        WHERE category = 'private-files-upgrade' AND status = 'successful'
          AND completed_at >= date_trunc('month', CURRENT_DATE) - INTERVAL '11 months'
        GROUP BY date_trunc('month', completed_at)
        ORDER BY date_trunc('month', completed_at)`);
      const [recent] = await pool.query(`SELECT p.id, p.amount, p.status, p.completed_at AS "completedAt",
        u.full_name AS "userName", s.school_name AS "schoolName"
        FROM mobile_payment_transactions p
        LEFT JOIN users u ON u.id = p.document_owner_id
        LEFT JOIN schools s ON s.id = p.school_id
        WHERE p.category = 'private-files-upgrade'
        ORDER BY p.initiated_at DESC LIMIT 100`);
      return { settings, summary, schools, buyers, incomeByMonth, recent };
    });
    res.json(data);
  });

  router.patch('/admin/settings', requireAuth, adminOnly, async (req, res) => {
    const freeUploadLimit = Number(req.body?.freeUploadLimit);
    const upgradePriceRwf = Number(req.body?.upgradePriceRwf);
    const upgradeUploadCredits = Number(req.body?.upgradeUploadCredits);
    if (![freeUploadLimit, upgradePriceRwf, upgradeUploadCredits].every(Number.isSafeInteger)
      || freeUploadLimit < 0 || freeUploadLimit > 10000
      || upgradePriceRwf < 1 || upgradePriceRwf > 10000000
      || upgradeUploadCredits < 1 || upgradeUploadCredits > 10000) {
      return res.status(400).json({ error: 'Enter valid free upload, RWF price, and upload credit values.' });
    }
    await runWithSchoolContext({ platformAdmin: true }, async () => {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const [previousRows] = await connection.query(`SELECT free_upload_limit AS "freeUploadLimit",
          upgrade_price_rwf AS "upgradePriceRwf", upgrade_upload_credits AS "upgradeUploadCredits"
          FROM private_file_settings WHERE id = 1 FOR UPDATE`);
        await connection.query(`UPDATE private_file_settings
          SET free_upload_limit = ?, upgrade_price_rwf = ?, upgrade_upload_credits = ?,
            updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1`,
        [freeUploadLimit, upgradePriceRwf, upgradeUploadCredits, userId(req)]);
        await connection.query(`UPDATE private_file_accounts
          SET upload_allowance = GREATEST(0, ? - free_uploads_used) + paid_upload_credits,
            updated_at = CURRENT_TIMESTAMP`,
        [freeUploadLimit]);
        await connection.query(`INSERT INTO platform_admin_audit_logs
          (actor_id, actor_role, action, resource_type, resource_id, metadata)
          VALUES (?, ?, 'private_file_settings_updated', 'private_file_settings', '1', ?::jsonb)`,
        [userId(req), req.user.role, JSON.stringify({
          before: previousRows[0],
          after: { freeUploadLimit, upgradePriceRwf, upgradeUploadCredits },
        })]);
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    });
    res.json({ message: 'Private Files settings updated.' });
  });

  return router;
}

module.exports = { createPrivateFilesRouter, safeHtml };
