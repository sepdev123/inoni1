const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const multer = require('multer');

function createSecretaryRouter({ pool, requireAuth, authorize, getEffectiveSchoolId, privateUploadDirectory, sendNotificationToUser }) {
  const router = express.Router();
  const secretaryRoles = ['secretary', 'school_admin', 'school_director', 'super_admin'];
  fs.mkdirSync(privateUploadDirectory, { recursive: true });
  const documentUpload = multer({
    storage: multer.diskStorage({
      destination: privateUploadDirectory,
      filename: (_req, file, callback) => {
        const extension = path.extname(file.originalname || '').slice(0, 10).toLowerCase();
        callback(null, `${crypto.randomUUID()}${extension || '.bin'}`);
      },
    }),
    limits: { fileSize: 25 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, callback) => {
      const allowedMimeTypes = [
        'application/pdf', 'text/plain', 'image/jpeg', 'image/png', 'image/webp',
        'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ];
      callback(allowedMimeTypes.includes(file.mimetype)
        ? null
        : Object.assign(new Error('Upload a PDF, image, text, Word, or spreadsheet document.'), { statusCode: 400 }),
      allowedMimeTypes.includes(file.mimetype));
    },
  });

  router.use(requireAuth);
  router.use(authorize(...secretaryRoles));

  function schoolId(req) {
    const id = getEffectiveSchoolId(req.user);
    if (!id) throw Object.assign(new Error('This account is not assigned to a school.'), { statusCode: 403 });
    return id;
  }

  async function audit(req, action, entityType, entityId, details = '') {
    await pool.query(
      'INSERT INTO secretary_audit_logs (school_id, actor_id, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?)',
      [schoolId(req), req.user.sub, action, entityType, entityId, details],
    );
  }

  function isHeadteacher(req) {
    return req.user.role === 'school_admin';
  }

  async function registerUploadedFile(req, file, entityType, entityId, confidentiality = 'Internal') {
    if (!file) return null;
    await pool.query(
      'INSERT INTO secretary_private_files (school_id,filename,original_name,mime_type,entity_type,entity_id,confidentiality,uploaded_by) VALUES (?,?,?,?,?,?,?,?)',
      [schoolId(req), file.filename, file.originalname, file.mimetype, entityType, entityId, confidentiality, req.user.sub],
    );
    return `/api/secretary/files/${encodeURIComponent(file.filename)}`;
  }

  async function notifyHeadteacher(sid, title, message) {
    const [reviewers] = await pool.query(
      "SELECT id FROM users WHERE school_id=? AND role='school_admin' AND is_active=TRUE",
      [sid],
    );
    for (const reviewer of reviewers) {
      await pool.query(
        'INSERT INTO notifications (recipient_id,channel,title,message) VALUES (?,\'in_app\',?,?)',
        [reviewer.id, title, message],
      );
    }
  }

  router.get('/dashboard', async (req, res) => {
    const sid = schoolId(req);
    const [[counts]] = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM secretary_tasks WHERE school_id = ? AND status <> 'Completed') AS openTasks,
        (SELECT COUNT(*) FROM secretary_tasks WHERE school_id = ? AND COALESCE(revised_due_date, due_date) < NOW() AND status <> 'Completed') AS overdueTasks,
        (SELECT COUNT(*) FROM secretary_visitors WHERE school_id = ? AND departure_time IS NULL) AS currentVisitors,
        (SELECT COUNT(*) FROM secretary_correspondence WHERE school_id = ? AND status NOT IN ('Closed','Completed')) AS correspondence,
        (SELECT COUNT(*) FROM secretary_meetings WHERE school_id = ? AND meeting_date >= NOW()) AS upcomingMeetings,
        (SELECT COUNT(*) FROM secretary_documents WHERE school_id = ? AND archive_status = 'Active') AS documents,
        (SELECT COUNT(*) FROM secretary_reports WHERE school_id = ? AND status = 'Submitted') AS submittedReports,
        (SELECT COUNT(*) FROM secretary_tasks WHERE school_id = ? AND status <> 'Completed' AND COALESCE(revised_due_date, due_date) IS NOT NULL AND COALESCE(revised_due_date, due_date) >= NOW() AND COALESCE(revised_due_date, due_date) <= NOW() + INTERVAL '7 days') AS dueSoon
    `, [sid, sid, sid, sid, sid, sid, sid, sid]);

    const [tasks] = await pool.query(
      "SELECT id, title, category, due_date AS \"dueDate\", status, revised_due_date AS \"revisedDueDate\", (status <> 'Completed' AND COALESCE(revised_due_date, due_date) < NOW()) AS \"isOverdue\" FROM secretary_tasks WHERE school_id = ? AND status <> 'Completed' ORDER BY COALESCE(revised_due_date, due_date) ASC NULLS LAST LIMIT 12",
      [sid],
    );
    const [visitors] = await pool.query(
      "SELECT id, visitor_name AS \"visitorName\", organisation, person_to_visit AS \"personToVisit\", arrival_time AS \"arrivalTime\", departure_time AS \"departureTime\", received FROM secretary_visitors WHERE school_id = ? ORDER BY created_at DESC LIMIT 10",
      [sid],
    );
    res.json({ counts: Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value || 0)])), tasks, visitors });
  });

  router.get('/files/:filename', async (req, res) => {
    const sid = schoolId(req);
    const filename = String(req.params.filename || '');
    if (!/^[0-9a-f-]{36}\.[a-z0-9]{1,10}$/i.test(filename)) return res.status(404).json({ error: 'File not found.' });
    const [rows] = await pool.query(
      'SELECT filename,original_name,mime_type,confidentiality,uploaded_by FROM secretary_private_files WHERE school_id=? AND filename=?',
      [sid, filename],
    );
    const file = rows[0];
    if (!file) return res.status(404).json({ error: 'File not found.' });
    if (!['Public', 'Internal'].includes(file.confidentiality)
      && !isHeadteacher(req)
      && Number(file.uploaded_by) !== Number(req.user.sub)) {
      return res.status(403).json({ error: 'You do not have permission to access this file.' });
    }
    const filePath = path.join(privateUploadDirectory, file.filename);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Stored file is missing.' });
    await audit(req, 'ACCESS', 'private-file', null, file.filename);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', file.mime_type);
    res.download(filePath, path.basename(file.original_name), (error) => {
      if (error && !res.headersSent) res.status(error.statusCode || 500).json({ error: 'Unable to download the file.' });
    });
  });

  router.get('/visitors', async (req, res) => {
    const sid = schoolId(req);
    const search = String(req.query.search || '').trim();
    const values = [sid];
    let clause = ' WHERE school_id = ?';
    if (search) { clause += ' AND (visitor_name ILIKE ? OR organisation ILIKE ? OR phone ILIKE ?)'; values.push(`%${search}%`, `%${search}%`, `%${search}%`); }
    const [rows] = await pool.query(`SELECT id, visitor_name AS "visitorName", phone, organisation, reason, person_to_visit AS "personToVisit", arrival_time AS "arrivalTime", departure_time AS "departureTime", received, notes, sensitive_notes AS "sensitiveNotes", created_at AS "createdAt" FROM secretary_visitors${clause} ORDER BY created_at DESC`, values);
    res.json({ visitors: rows.map((row) => ({ ...row, sensitiveNotes: isHeadteacher(req) ? row.sensitiveNotes : undefined })) });
  });
  router.post('/visitors', async (req, res) => {
    const sid = schoolId(req);
    if (!String(req.body.visitorName || '').trim()) return res.status(400).json({ error: 'Visitor name is required.' });
    const [result] = await pool.query(
      'INSERT INTO secretary_visitors (school_id, visitor_name, phone, organisation, reason, person_to_visit, arrival_time, departure_time, received, notes, sensitive_notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [sid, req.body.visitorName.trim(), req.body.phone || null, req.body.organisation || null, req.body.reason || null, req.body.personToVisit || null, req.body.arrivalTime || null, req.body.departureTime || null, Boolean(req.body.received), req.body.notes || null, isHeadteacher(req) ? (req.body.sensitiveNotes || null) : null, req.user.sub],
    );
    await audit(req, 'CREATE', 'visitor', result.insertId, req.body.visitorName);
    res.status(201).json({ id: result.insertId, message: 'Visitor record created.' });
  });
  router.patch('/visitors/:id', async (req, res) => {
    const sid = schoolId(req);
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid visitor id.' });
    const [current] = await pool.query('SELECT id FROM secretary_visitors WHERE id = ? AND school_id = ?', [id, sid]);
    if (!current.length) return res.status(404).json({ error: 'Visitor record not found.' });
    if (isHeadteacher(req)) {
      await pool.query(
        'UPDATE secretary_visitors SET visitor_name=?, phone=?, organisation=?, reason=?, person_to_visit=?, arrival_time=?, departure_time=?, received=?, notes=?, sensitive_notes=?, updated_by=?, updated_at=NOW() WHERE id=? AND school_id=?',
        [req.body.visitorName, req.body.phone || null, req.body.organisation || null, req.body.reason || null, req.body.personToVisit || null, req.body.arrivalTime || null, req.body.departureTime || null, Boolean(req.body.received), req.body.notes || null, req.body.sensitiveNotes || null, req.user.sub, id, sid],
      );
    } else {
      await pool.query(
        'UPDATE secretary_visitors SET visitor_name=?, phone=?, organisation=?, reason=?, person_to_visit=?, arrival_time=?, departure_time=?, received=?, notes=?, updated_by=?, updated_at=NOW() WHERE id=? AND school_id=?',
        [req.body.visitorName, req.body.phone || null, req.body.organisation || null, req.body.reason || null, req.body.personToVisit || null, req.body.arrivalTime || null, req.body.departureTime || null, Boolean(req.body.received), req.body.notes || null, req.user.sub, id, sid],
      );
    }
    await audit(req, 'UPDATE', 'visitor', id);
    res.json({ message: 'Visitor record updated.' });
  });

  router.get('/correspondence', async (req, res) => {
    const sid = schoolId(req);
    const [rows] = await pool.query(
      'SELECT id,direction,reference_number AS "referenceNumber",event_date AS "eventDate",sender,recipient,subject,category,responsible_person AS "responsiblePerson",response_deadline AS "responseDeadline",status,confidential,attachment_url AS "attachmentUrl",notes,created_at AS "createdAt" FROM secretary_correspondence WHERE school_id=? AND (confidential=FALSE OR created_by=? OR ?) ORDER BY created_at DESC',
      [sid, req.user.sub, isHeadteacher(req)],
    );
    res.json({ correspondence: rows });
  });
  router.post('/correspondence', documentUpload.single('file'), async (req, res) => {
    const sid = schoolId(req);
    if (!String(req.body.subject || '').trim()) {
      if (req.file) fs.rmSync(req.file.path, { force: true });
      return res.status(400).json({ error: 'Subject is required.' });
    }
    const confidential = req.body.confidential === 'true' || req.body.confidential === true;
    try {
      const [result] = await pool.query(
        'INSERT INTO secretary_correspondence (school_id,direction,reference_number,event_date,sender,recipient,subject,category,responsible_person,response_deadline,status,confidential,notes,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        [sid, req.body.direction || 'Incoming', req.body.referenceNumber || null, req.body.eventDate || null, req.body.sender || null, req.body.recipient || null, req.body.subject.trim(), req.body.category || null, req.body.responsiblePerson || null, req.body.responseDeadline || null, req.body.status || 'Pending', confidential, req.body.notes || null, req.user.sub],
      );
      const attachmentUrl = await registerUploadedFile(req, req.file, 'correspondence', result.insertId, confidential ? 'Confidential' : 'Internal');
      if (attachmentUrl) await pool.query('UPDATE secretary_correspondence SET attachment_url=? WHERE id=? AND school_id=?', [attachmentUrl, result.insertId, sid]);
      await audit(req, req.file ? 'UPLOAD' : 'CREATE', 'correspondence', result.insertId);
      res.status(201).json({ id: result.insertId, attachmentUrl, message: 'Correspondence registered.' });
    } catch (error) {
      if (req.file) fs.rmSync(req.file.path, { force: true });
      throw error;
    }
  });
  router.patch('/correspondence/:id', async (req, res) => {
    const sid = schoolId(req); const id = Number(req.params.id);
    const [current] = await pool.query('SELECT id FROM secretary_correspondence WHERE id=? AND school_id=?', [id, sid]);
    if (!current.length) return res.status(404).json({ error: 'Correspondence not found.' });
    await pool.query('UPDATE secretary_correspondence SET direction=?,reference_number=?,event_date=?,sender=?,recipient=?,subject=?,category=?,responsible_person=?,response_deadline=?,status=?,confidential=?,attachment_url=?,notes=?,updated_by=?,updated_at=NOW() WHERE id=? AND school_id=?',
      [req.body.direction, req.body.referenceNumber || null, req.body.eventDate || null, req.body.sender || null, req.body.recipient || null, req.body.subject, req.body.category || null, req.body.responsiblePerson || null, req.body.responseDeadline || null, req.body.status || 'Pending', Boolean(req.body.confidential), req.body.attachmentUrl || null, req.body.notes || null, req.user.sub, id, sid]);
    await audit(req, 'UPDATE', 'correspondence', id);
    res.json({ message: 'Correspondence updated.' });
  });

  router.get('/documents', async (req, res) => {
    const sid = schoolId(req);
    const [rows] = await pool.query(
      "SELECT id,title,category,reference_number AS \"referenceNumber\",owner_person AS \"ownerPerson\",document_date AS \"documentDate\",expiry_date AS \"expiryDate\",confidentiality,tags,storage_url AS \"storageUrl\",version_number AS \"versionNumber\",archive_status AS \"archiveStatus\",archived_at AS \"archivedAt\",created_at AS \"createdAt\" FROM secretary_documents WHERE school_id=? AND (confidentiality IN ('Public','Internal') OR created_by=? OR ?) ORDER BY created_at DESC",
      [sid, req.user.sub, isHeadteacher(req)],
    );
    res.json({ documents: rows });
  });
  router.post('/documents', documentUpload.single('file'), async (req, res) => {
    const sid = schoolId(req);
    if (!String(req.body.title || '').trim()) {
      if (req.file) fs.rmSync(req.file.path, { force: true });
      return res.status(400).json({ error: 'Document title is required.' });
    }
    const confidentiality = ['Public', 'Internal', 'Confidential', 'Restricted'].includes(req.body.confidentiality)
      ? req.body.confidentiality
      : 'Internal';
    try {
      const [result] = await pool.query('INSERT INTO secretary_documents (school_id,title,category,reference_number,owner_person,document_date,expiry_date,confidentiality,tags,created_by) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [sid, req.body.title.trim(), req.body.category || null, req.body.referenceNumber || null, req.body.ownerPerson || null, req.body.documentDate || null, req.body.expiryDate || null, confidentiality, req.body.tags || null, req.user.sub]);
      const storageUrl = await registerUploadedFile(req, req.file, 'document', result.insertId, confidentiality);
      if (storageUrl) await pool.query('UPDATE secretary_documents SET storage_url=? WHERE id=? AND school_id=?', [storageUrl, result.insertId, sid]);
      await audit(req, req.file ? 'UPLOAD' : 'CREATE', 'document', result.insertId);
      res.status(201).json({ id: result.insertId, storageUrl, message: 'Document uploaded and classified.' });
    } catch (error) {
      if (req.file) fs.rmSync(req.file.path, { force: true });
      throw error;
    }
  });
  router.patch('/documents/:id/archive', async (req, res) => {
    const sid = schoolId(req); const id = Number(req.params.id);
    const archive = req.body.archive !== false;
    const [current] = await pool.query('SELECT id, archive_status FROM secretary_documents WHERE id=? AND school_id=?', [id, sid]);
    if (!current.length) return res.status(404).json({ error: 'Document not found.' });
    await pool.query(
      archive
        ? 'UPDATE secretary_documents SET archive_status=\'Archived\', archived_at=NOW(), archived_by=?, updated_by=?, updated_at=NOW() WHERE id=? AND school_id=?'
        : 'UPDATE secretary_documents SET archive_status=\'Active\', archived_at=NULL, archived_by=NULL, updated_by=?, updated_at=NOW() WHERE id=? AND school_id=?',
      archive ? [req.user.sub, req.user.sub, id, sid] : [req.user.sub, id, sid],
    );
    await audit(req, archive ? 'ARCHIVE' : 'RESTORE', 'document', id);
    res.json({ message: archive ? 'Document archived.' : 'Document restored.' });
  });

  router.get('/meetings', async (req, res) => {
    const sid = schoolId(req);
    const [rows] = await pool.query('SELECT id,title,meeting_date AS "meetingDate",venue,organiser,invitees,agenda,attendance,minutes,decisions,status,submitted_for_review AS "submittedForReview",reviewed_by AS "reviewedBy",review_comments AS "reviewComments",created_at AS "createdAt" FROM secretary_meetings WHERE school_id=? ORDER BY meeting_date DESC', [sid]);
    const [actions] = await pool.query('SELECT id,meeting_id AS "meetingId",action_title AS "actionTitle",responsible_person AS "responsiblePerson",due_date AS "dueDate",status,completed_at AS "completedAt" FROM secretary_meeting_actions WHERE school_id=? ORDER BY due_date ASC NULLS LAST', [sid]);
    res.json({ meetings: rows, actions });
  });
  router.post('/meetings', async (req, res) => {
    const sid = schoolId(req);
    if (!String(req.body.title || '').trim()) return res.status(400).json({ error: 'Meeting title is required.' });
    const [result] = await pool.query('INSERT INTO secretary_meetings (school_id,title,meeting_date,venue,organiser,invitees,agenda,attendance,minutes,decisions,status,submitted_for_review,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [sid, req.body.title.trim(), req.body.meetingDate || null, req.body.venue || null, req.body.organiser || null, req.body.invitees || null, req.body.agenda || null, req.body.attendance || null, req.body.minutes || null, req.body.decisions || null, req.body.status || 'Planned', Boolean(req.body.submittedForReview), req.user.sub]);
    if (Array.isArray(req.body.actions)) {
      for (const action of req.body.actions) {
        await pool.query('INSERT INTO secretary_meeting_actions (meeting_id,school_id,action_title,responsible_person,due_date,status,created_by) VALUES (?,?,?,?,?,?,?)',
          [result.insertId, sid, action.actionTitle, action.responsiblePerson || null, action.dueDate || null, action.status || 'Pending', req.user.sub]);
      }
    }
    await audit(req, 'CREATE', 'meeting', result.insertId);
    res.status(201).json({ id: result.insertId, message: 'Meeting record created.' });
  });
  router.patch('/meetings/:id', async (req, res) => {
    const sid = schoolId(req);
    const id = Number(req.params.id);
    const [current] = await pool.query('SELECT id FROM secretary_meetings WHERE id=? AND school_id=?', [id, sid]);
    if (!current.length) return res.status(404).json({ error: 'Meeting not found.' });
    await pool.query(
      'UPDATE secretary_meetings SET title=?,meeting_date=?,venue=?,organiser=?,invitees=?,agenda=?,attendance=?,minutes=?,decisions=?,status=?,submitted_for_review=?,updated_by=?,updated_at=NOW() WHERE id=? AND school_id=?',
      [req.body.title, req.body.meetingDate || null, req.body.venue || null, req.body.organiser || null, req.body.invitees || null, req.body.agenda || null, req.body.attendance || null, req.body.minutes || null, req.body.decisions || null, req.body.status || 'Planned', Boolean(req.body.submittedForReview), req.user.sub, id, sid],
    );
    await audit(req, 'UPDATE', 'meeting', id);
    res.json({ message: 'Meeting minutes and details updated.' });
  });
  router.post('/meetings/:id/actions', async (req, res) => {
    const sid = schoolId(req);
    const meetingId = Number(req.params.id);
    if (!Number.isSafeInteger(meetingId) || meetingId < 1) return res.status(400).json({ error: 'Invalid meeting id.' });
    if (!String(req.body.actionTitle || '').trim()) return res.status(400).json({ error: 'Action item title is required.' });
    const [meetings] = await pool.query('SELECT id FROM secretary_meetings WHERE id=? AND school_id=?', [meetingId, sid]);
    if (!meetings.length) return res.status(404).json({ error: 'Meeting not found.' });
    const [result] = await pool.query(
      'INSERT INTO secretary_meeting_actions (meeting_id,school_id,action_title,responsible_person,due_date,status,created_by) VALUES (?,?,?,?,?,?,?)',
      [meetingId, sid, req.body.actionTitle.trim(), req.body.responsiblePerson || null, req.body.dueDate || null, 'Pending', req.user.sub],
    );
    await audit(req, 'CREATE', 'meeting-action', result.insertId);
    res.status(201).json({ id: result.insertId, message: 'Meeting action added.' });
  });
  router.patch('/meetings/:id/actions/:actionId', async (req, res) => {
    const sid = schoolId(req); const actionId = Number(req.params.actionId);
    await pool.query(
      req.body.status === 'Completed'
        ? "UPDATE secretary_meeting_actions SET action_title=?,responsible_person=?,due_date=?,status=?,completed_at=NOW() WHERE id=? AND school_id=?"
        : "UPDATE secretary_meeting_actions SET action_title=?,responsible_person=?,due_date=?,status=?,completed_at=NULL WHERE id=? AND school_id=?",
      [req.body.actionTitle, req.body.responsiblePerson || null, req.body.dueDate || null, req.body.status || 'Pending', actionId, sid],
    );
    await audit(req, 'UPDATE', 'meeting-action', actionId);
    res.json({ message: 'Meeting action updated.' });
  });

  router.get('/communications', async (req, res) => {
    const sid = schoolId(req);
    const [rows] = await pool.query('SELECT id,subject,content,intended_audience AS "intendedAudience",channel,sender,delivery_status AS "deliveryStatus",approval_required AS "approvalRequired",status,created_by AS "createdBy",approved_by AS "approvedBy",approved_at AS "approvedAt",sent_at AS "sentAt",created_at AS "createdAt" FROM secretary_communications WHERE school_id=? ORDER BY created_at DESC', [sid]);
    res.json({ communications: rows });
  });
  router.post('/communications', async (req, res) => {
    const sid = schoolId(req);
    if (!String(req.body.subject || '').trim()) return res.status(400).json({ error: 'Communication subject is required.' });
    if (!['Staff', 'Parents', 'Students', 'All'].includes(req.body.intendedAudience)) {
      return res.status(400).json({ error: 'Choose a supported communication audience.' });
    }
    if (!['Internal', 'Email', 'WhatsApp'].includes(req.body.channel)) {
      return res.status(400).json({ error: 'Choose Internal, Email, or WhatsApp as the channel.' });
    }
    const approvalRequired = Boolean(req.body.approvalRequired);
    const [result] = await pool.query('INSERT INTO secretary_communications (school_id,subject,content,intended_audience,channel,sender,delivery_status,approval_required,status,created_by) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [sid, req.body.subject.trim(), req.body.content || null, req.body.intendedAudience || null, req.body.channel || null, req.body.sender || req.user.name, 'Prepared', approvalRequired, approvalRequired ? 'Awaiting Approval' : 'Draft', req.user.sub]);
    await audit(req, 'CREATE', 'communication', result.insertId);
    res.status(201).json({ id: result.insertId, message: 'Communication record prepared.' });
  });
  router.patch('/communications/:id/approve', async (req, res) => {
    if (!isHeadteacher(req)) return res.status(403).json({ error: 'Only the Headteacher or authorised management can approve communications.' });
    const sid = schoolId(req); const id = Number(req.params.id);
    const [current] = await pool.query('SELECT id,approval_required AS "approvalRequired",status FROM secretary_communications WHERE id=? AND school_id=?', [id, sid]);
    if (!current.length) return res.status(404).json({ error: 'Communication not found.' });
    if (!current[0].approvalRequired || current[0].status !== 'Awaiting Approval') {
      return res.status(409).json({ error: 'This communication is not awaiting approval.' });
    }
    await pool.query('UPDATE secretary_communications SET status=\'Approved\',approved_by=?,approved_at=NOW(),updated_at=NOW() WHERE id=? AND school_id=?', [req.user.sub, id, sid]);
    await audit(req, 'APPROVE', 'communication', id);
    res.json({ message: 'Communication approved.' });
  });
  router.patch('/communications/:id/send', async (req, res) => {
    const sid = schoolId(req); const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid communication id.' });
    const [rows] = await pool.query(
      'SELECT id,subject,content,intended_audience AS "intendedAudience",channel,approval_required AS "approvalRequired",status,created_by AS "createdBy" FROM secretary_communications WHERE id=? AND school_id=?',
      [id, sid],
    );
    const communication = rows[0];
    if (!communication) return res.status(404).json({ error: 'Communication not found.' });
    if (communication.approvalRequired && communication.status !== 'Approved') {
      return res.status(409).json({ error: 'Headteacher approval is required before sending this communication.' });
    }
    if (!isHeadteacher(req) && Number(communication.createdBy) !== Number(req.user.sub)) {
      return res.status(403).json({ error: 'You can only send a communication you prepared.' });
    }
    const channel = String(communication.channel || '');
    if (!['Internal', 'Email', 'WhatsApp'].includes(channel)) {
      return res.status(400).json({ error: 'Select Internal, Email, or WhatsApp; those are the currently connected channels.' });
    }
    if (channel !== 'Internal' && typeof sendNotificationToUser !== 'function') {
      return res.status(503).json({ error: 'The selected delivery service is not configured.' });
    }
    const audienceRole = {
      Parents: 'parent',
      Students: 'student',
    }[communication.intendedAudience];
    const [recipients] = await pool.query(
      `SELECT id,full_name AS "fullName",email,phone FROM users WHERE school_id=? AND is_active=TRUE AND role <> 'super_admin'${audienceRole ? ' AND role=?' : communication.intendedAudience === 'Staff' ? " AND role IN ('school_admin','dos','teacher','doctor','doc','accountant','librarian','secretary','security_guard','director_of_discipline')" : ''}`,
      audienceRole ? [sid, audienceRole] : [sid],
    );
    if (!recipients.length) return res.status(409).json({ error: 'No active recipients match this communication audience.' });
    const results = await Promise.all(recipients.map(async (recipient) => {
      const [previous] = await pool.query(
        'SELECT status FROM secretary_communication_deliveries WHERE school_id=? AND communication_id=? AND recipient_id=? AND channel=?',
        [sid, id, recipient.id, channel],
      );
      if (previous[0]?.status === 'Delivered') return true;
      let delivered = false;
      try {
        if (channel === 'Internal') {
          await pool.query(
            'INSERT INTO notifications (recipient_id,channel,title,message,sent_at) VALUES (?,\'in_app\',?,?,NOW())',
            [recipient.id, communication.subject, communication.content || ''],
          );
          delivered = true;
        } else {
          const delivery = await sendNotificationToUser({
            recipientId: recipient.id,
            user: recipient,
            title: communication.subject,
            message: communication.content || '',
            context: 'FKAMS Secretary communication',
            channels: [channel.toLowerCase()],
          });
          delivered = delivery?.[channel.toLowerCase()] === 'sent';
        }
      } catch (error) {
        console.error(`[FKAMS Secretary] Communication ${id} delivery to user ${recipient.id} failed: ${error.message}`);
      }
      await pool.query(
        `INSERT INTO secretary_communication_deliveries (school_id,communication_id,recipient_id,channel,status,delivered_at)
         VALUES (?,?,?,?,?,${delivered ? 'NOW()' : 'NULL'})
         ON CONFLICT (communication_id,recipient_id,channel) DO UPDATE SET
           status=EXCLUDED.status,
           attempt_count=secretary_communication_deliveries.attempt_count+1,
           delivered_at=EXCLUDED.delivered_at,
           updated_at=NOW()`,
        [sid, id, recipient.id, channel, delivered ? 'Delivered' : 'Not Delivered'],
      );
      return delivered;
    }));
    const deliveredCount = results.filter(Boolean).length;
    const deliveryStatus = deliveredCount === recipients.length ? 'Delivered' : deliveredCount ? 'Partially Delivered' : 'Not Delivered';
    const status = deliveredCount === recipients.length ? 'Sent' : 'Delivery Failed';
    await pool.query(
      deliveredCount === recipients.length
        ? 'UPDATE secretary_communications SET status=?,delivery_status=?,sent_at=NOW(),updated_at=NOW() WHERE id=? AND school_id=?'
        : 'UPDATE secretary_communications SET status=?,delivery_status=?,updated_at=NOW() WHERE id=? AND school_id=?',
      [status, deliveryStatus, id, sid],
    );
    await audit(req, 'SEND', 'communication', id, `${deliveryStatus}: ${deliveredCount}/${recipients.length}`);
    res.json({ deliveredCount, recipientCount: recipients.length, deliveryStatus, message: `${deliveryStatus} to ${deliveredCount} of ${recipients.length} recipients.` });
  });

  router.get('/tasks', async (req, res) => {
    const sid = schoolId(req);
    const [rows] = await pool.query('SELECT id,title,description,category,due_date AS "dueDate",status,delay_reason AS "delayReason",revised_due_date AS "revisedDueDate",completed_at AS "completedAt",assigned_to AS "assignedTo",created_at AS "createdAt",(status <> \'Completed\' AND COALESCE(revised_due_date,due_date) < NOW()) AS "isOverdue" FROM secretary_tasks WHERE school_id=? ORDER BY COALESCE(revised_due_date,due_date) ASC NULLS LAST', [sid]);
    res.json({ tasks: rows });
  });
  router.post('/tasks', async (req, res) => {
    const sid = schoolId(req);
    if (!String(req.body.title || '').trim()) return res.status(400).json({ error: 'Task title is required.' });
    const validStatuses = ['Not Started', 'In Progress', 'Completed'];
    const status = validStatuses.includes(req.body.status) ? req.body.status : 'Not Started';
    const isOverdue = req.body.dueDate && new Date(req.body.dueDate).getTime() < Date.now() && status !== 'Completed';
    if (isOverdue && (!String(req.body.delayReason || '').trim() || !req.body.revisedDueDate)) {
      return res.status(400).json({ error: 'An overdue task requires a delay reason and revised due date.' });
    }
    if (req.body.assignedTo) {
      const [assignees] = await pool.query(
        "SELECT id FROM users WHERE id=? AND school_id=? AND role IN ('secretary','school_admin') AND is_active=TRUE",
        [Number(req.body.assignedTo), sid],
      );
      if (!assignees.length) return res.status(400).json({ error: 'Choose an active Secretary or Headteacher in this school.' });
    }
    const [result] = await pool.query('INSERT INTO secretary_tasks (school_id,title,description,category,due_date,status,delay_reason,revised_due_date,assigned_to,created_by) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [sid, req.body.title.trim(), req.body.description || null, req.body.category || null, req.body.dueDate || null, status, req.body.delayReason || null, req.body.revisedDueDate || null, req.body.assignedTo || null, req.user.sub]);
    await audit(req, 'CREATE', 'task', result.insertId);
    if (isOverdue) await notifyHeadteacher(sid, 'Secretary task overdue', 'A Secretary task is overdue and needs follow-up.');
    res.status(201).json({ id: result.insertId, message: 'Task created.' });
  });
  router.patch('/tasks/:id', async (req, res) => {
    const sid = schoolId(req); const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid task id.' });
    const [current] = await pool.query('SELECT id FROM secretary_tasks WHERE id=? AND school_id=?', [id, sid]);
    if (!current.length) return res.status(404).json({ error: 'Task not found.' });
    if (!['Not Started', 'In Progress', 'Completed'].includes(req.body.status)) {
      return res.status(400).json({ error: 'Invalid task status.' });
    }
    const isOverdue = req.body.dueDate && new Date(req.body.dueDate).getTime() < Date.now() && req.body.status !== 'Completed';
    if (isOverdue && (!String(req.body.delayReason || '').trim() || !req.body.revisedDueDate)) {
      return res.status(400).json({ error: 'An overdue task requires a delay reason and revised due date.' });
    }
    if (req.body.assignedTo) {
      const [assignees] = await pool.query(
        "SELECT id FROM users WHERE id=? AND school_id=? AND role IN ('secretary','school_admin') AND is_active=TRUE",
        [Number(req.body.assignedTo), sid],
      );
      if (!assignees.length) return res.status(400).json({ error: 'Choose an active Secretary or Headteacher in this school.' });
    }
    await pool.query(
      req.body.status === 'Completed'
        ? "UPDATE secretary_tasks SET title=?,description=?,category=?,due_date=?,status=?,delay_reason=?,revised_due_date=?,completed_at=NOW(),assigned_to=?,updated_at=NOW() WHERE id=? AND school_id=?"
        : "UPDATE secretary_tasks SET title=?,description=?,category=?,due_date=?,status=?,delay_reason=?,revised_due_date=?,completed_at=NULL,assigned_to=?,updated_at=NOW() WHERE id=? AND school_id=?",
      [req.body.title, req.body.description || null, req.body.category || null, req.body.dueDate || null, req.body.status || 'Not Started', req.body.delayReason || null, req.body.revisedDueDate || null, req.body.assignedTo || null, id, sid],
    );
    await audit(req, 'UPDATE', 'task', id);
    if (isOverdue) await notifyHeadteacher(sid, 'Secretary task overdue', 'A Secretary task is overdue and needs follow-up.');
    res.json({ message: 'Task updated.' });
  });

  router.get('/checklist', async (req, res) => {
    const sid = schoolId(req); const date = String(req.query.date || new Date().toISOString().slice(0, 10));
    const [rows] = await pool.query('SELECT id,checklist_date AS "checklistDate",task_title AS "taskTitle",status,note,attachment_url AS "attachmentUrl" FROM secretary_checklist_items WHERE school_id=? AND checklist_date=?::date ORDER BY id', [sid, date]);
    res.json({ checklist: rows, date });
  });
  router.put('/checklist', async (req, res) => {
    const sid = schoolId(req); const date = req.body.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return res.status(400).json({ error: 'Valid checklist date is required.' });
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    await pool.query('DELETE FROM secretary_checklist_items WHERE school_id=? AND checklist_date=?::date', [sid, date]);
    for (const item of items) {
      await pool.query('INSERT INTO secretary_checklist_items (school_id,checklist_date,task_title,status,note,attachment_url,created_by,updated_by) VALUES (?::bigint,?::date,?,?,?,?,?,?)',
        [sid, date, item.taskTitle, item.status || 'Not Started', item.note || null, item.attachmentUrl || null, req.user.sub, req.user.sub]);
    }
    await audit(req, 'UPDATE', 'daily-checklist', null, date);
    res.json({ message: 'Daily checklist saved.' });
  });

  router.get('/reports', async (req, res) => {
    const sid = schoolId(req);
    const ownReportsOnly = req.user.role === 'secretary' ? ' AND r.created_by=?' : '';
    const values = req.user.role === 'secretary' ? [sid, req.user.sub] : [sid];
    const [rows] = await pool.query(`SELECT r.id,r.report_type AS "reportType",r.reporting_period_start AS "periodStart",r.reporting_period_end AS "periodEnd",r.content,r.status,r.submitted_at AS "submittedAt",r.reviewer_id AS "reviewerId",r.reviewed_at AS "reviewedAt",r.reviewer_comments AS "reviewerComments",r.created_by AS "createdBy",r.created_at AS "createdAt",u.full_name AS "creatorName" FROM secretary_reports r LEFT JOIN users u ON u.id=r.created_by WHERE r.school_id=?${ownReportsOnly} ORDER BY r.created_at DESC`, values);
    const [history] = await pool.query(
      `SELECT h.report_id AS "reportId",h.old_status AS "oldStatus",h.new_status AS "newStatus",h.comments,h.created_at AS "createdAt",u.full_name AS "changedBy" FROM secretary_report_status_history h LEFT JOIN users u ON u.id=h.changed_by WHERE h.school_id=?${req.user.role === 'secretary' ? ' AND h.report_id IN (SELECT id FROM secretary_reports WHERE created_by=?)' : ''} ORDER BY h.created_at DESC`,
      values,
    );
    res.json({ reports: rows, history });
  });
  router.patch('/reports/:id', async (req, res) => {
    if (req.user.role !== 'secretary') return res.status(403).json({ error: 'Only the Secretary can correct report content.' });
    const sid = schoolId(req);
    const id = Number(req.params.id);
    const [rows] = await pool.query('SELECT id,status,created_by AS "createdBy" FROM secretary_reports WHERE id=? AND school_id=?', [id, sid]);
    if (!rows.length) return res.status(404).json({ error: 'Report not found.' });
    const report = rows[0];
    if (Number(report.createdBy) !== Number(req.user.sub)) {
      return res.status(403).json({ error: 'You can only edit your own report.' });
    }
    if (!['Draft', 'Returned for Correction'].includes(report.status)) {
      return res.status(409).json({ error: 'Submitted or approved reports cannot be edited.' });
    }
    await pool.query(
      'UPDATE secretary_reports SET report_type=?,reporting_period_start=?,reporting_period_end=?,content=?,status=?,updated_at=NOW() WHERE id=? AND school_id=?',
      [req.body.reportType || 'Daily', req.body.periodStart || null, req.body.periodEnd || null, req.body.content || null, report.status, id, sid],
    );
    await audit(req, 'UPDATE', 'report', id);
    res.json({ message: 'Report updated.' });
  });
  async function changeReportStatus(req, reportId, newStatus, comments) {
    const sid = schoolId(req);
    const [oldRows] = await pool.query('SELECT id,status,created_by AS "createdBy" FROM secretary_reports WHERE id=? AND school_id=?', [reportId, sid]);
    if (!oldRows.length) throw Object.assign(new Error('Report not found.'), { statusCode: 404 });
    const old = oldRows[0];
    if (newStatus === 'Submitted' && req.user.role === 'secretary' && Number(old.createdBy) !== Number(req.user.sub)) {
      throw Object.assign(new Error('You can only submit your own report.'), { statusCode: 403 });
    }
    await pool.query(
      newStatus === 'Submitted'
        ? 'UPDATE secretary_reports SET status=?,submitted_at=NOW(),reviewer_id=NULL,reviewed_at=NULL,reviewer_comments=?,updated_at=NOW() WHERE id=? AND school_id=?'
        : ['Under Review','Approved','Returned for Correction'].includes(newStatus)
          ? 'UPDATE secretary_reports SET status=?,submitted_at=COALESCE(submitted_at,NOW()),reviewer_id=?,reviewed_at=NOW(),reviewer_comments=?,updated_at=NOW() WHERE id=? AND school_id=?'
          : 'UPDATE secretary_reports SET status=?,submitted_at=NULL,reviewer_id=NULL,reviewed_at=NULL,reviewer_comments=?,updated_at=NOW() WHERE id=? AND school_id=?',
      newStatus === 'Submitted'
        ? [newStatus, comments || null, reportId, sid]
        : ['Under Review','Approved','Returned for Correction'].includes(newStatus)
          ? [newStatus, req.user.sub, comments || null, reportId, sid]
          : [newStatus, comments || null, reportId, sid],
    );
    await pool.query('INSERT INTO secretary_report_status_history (report_id,school_id,old_status,new_status,changed_by,comments) VALUES (?,?,?,?,?,?)',
      [reportId, sid, old.status, newStatus, req.user.sub, comments || null]);
    await audit(req, 'STATUS_CHANGE', 'report', reportId, `${old.status} -> ${newStatus}`);
  }
  router.post('/reports', async (req, res) => {
    if (req.user.role !== 'secretary') return res.status(403).json({ error: 'Only a Secretary can create and submit Secretary reports.' });
    const sid = schoolId(req);
    const reportType = ['Daily', 'Monthly'].includes(req.body.reportType) ? req.body.reportType : 'Daily';
    const [result] = await pool.query('INSERT INTO secretary_reports (school_id,report_type,reporting_period_start,reporting_period_end,content,status,created_by) VALUES (?,?,?,?,?,\'Draft\',?)',
      [sid, reportType, req.body.periodStart || null, req.body.periodEnd || null, req.body.content || null, req.user.sub]);
    await pool.query('INSERT INTO secretary_report_status_history (report_id,school_id,new_status,changed_by) VALUES (?,?,\'Draft\',?)', [result.insertId, sid, req.user.sub]);
    await audit(req, 'CREATE', 'report', result.insertId);
    res.status(201).json({ id: result.insertId, message: 'Report saved as draft.' });
  });
  router.patch('/reports/:id/status', async (req, res) => {
    const id = Number(req.params.id);
    const status = String(req.body.status || '');
    if (!['Submitted','Under Review','Returned for Correction','Approved'].includes(status)) return res.status(400).json({ error: 'Invalid report status.' });
    if (status === 'Submitted' && req.user.role !== 'secretary') return res.status(403).json({ error: 'Only a Secretary can submit or resubmit a report.' });
    if (['Under Review','Approved','Returned for Correction'].includes(status) && !isHeadteacher(req)) return res.status(403).json({ error: 'Only the Headteacher can review or approve reports.' });
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid report id.' });
    const [existing] = await pool.query('SELECT id,status,created_by AS "createdBy" FROM secretary_reports WHERE id=? AND school_id=?', [id, schoolId(req)]);
    if (!existing.length) return res.status(404).json({ error: 'Report not found.' });
    const allowedTransitions = {
      Draft: ['Submitted'],
      Submitted: ['Under Review', 'Approved', 'Returned for Correction'],
      'Under Review': ['Approved', 'Returned for Correction'],
      'Returned for Correction': ['Submitted'],
      Approved: [],
    };
    if (!allowedTransitions[existing[0].status]?.includes(status)) {
      return res.status(409).json({ error: `A report cannot move from ${existing[0].status} to ${status}.` });
    }
    await changeReportStatus(req, id, status, req.body.comments || null);
    if (status === 'Submitted') {
      await notifyHeadteacher(schoolId(req), 'Secretary report submitted', 'A Secretary report is awaiting Headteacher review.');
    } else if (status === 'Returned for Correction') {
      await pool.query(
        'INSERT INTO notifications (recipient_id,channel,title,message) VALUES (?,\'in_app\',?,?)',
        [existing[0].createdBy, 'Secretary report returned', 'Your report was returned for correction. Review the Headteacher comments.'],
      );
    }
    res.json({ message: `Report status changed to ${status}.` });
  });

  router.get('/student-support', async (req, res) => {
    const sid = schoolId(req);
    const [rows] = await pool.query('SELECT id,student_id AS "studentId",document_title AS "documentTitle",storage_url AS "storageUrl",missing_items AS "missingItems",permitted_contact_fields AS "permittedContactFields",correction_status AS "correctionStatus",routed_to AS "routedTo",correction_notes AS "correctionNotes",created_by AS "createdBy",created_at AS "createdAt" FROM secretary_student_support WHERE school_id=? ORDER BY created_at DESC', [sid]);
    res.json({ records: rows });
  });
  router.post('/student-support', documentUpload.single('file'), async (req, res) => {
    const sid = schoolId(req);
    if (!String(req.body.documentTitle || '').trim()) {
      if (req.file) fs.rmSync(req.file.path, { force: true });
      return res.status(400).json({ error: 'Document title is required.' });
    }
    if (req.body.studentId) {
      const [students] = await pool.query('SELECT id FROM students WHERE id=? AND school_id=?', [Number(req.body.studentId), sid]);
      if (!students.length) {
        if (req.file) fs.rmSync(req.file.path, { force: true });
        return res.status(400).json({ error: 'Choose a student in this school.' });
      }
    }
    try {
      const [result] = await pool.query(
        'INSERT INTO secretary_student_support (school_id,student_id,document_title,missing_items,permitted_contact_fields,correction_status,routed_to,correction_notes,created_by) VALUES (?,?,?,?,?,?,?,?,?)',
        [sid, req.body.studentId || null, req.body.documentTitle.trim(), req.body.missingItems || null, req.body.permittedContactFields || null, req.body.correctionStatus || 'Pending', req.body.routedTo || null, req.body.correctionNotes || null, req.user.sub],
      );
      const storageUrl = await registerUploadedFile(req, req.file, 'student-support', result.insertId);
      if (storageUrl) await pool.query('UPDATE secretary_student_support SET storage_url=? WHERE id=? AND school_id=?', [storageUrl, result.insertId, sid]);
      await audit(req, req.file ? 'UPLOAD' : 'CREATE', 'student-support', result.insertId);
      res.status(201).json({ id: result.insertId, storageUrl, message: 'Student administrative support record created.' });
    } catch (error) {
      if (req.file) fs.rmSync(req.file.path, { force: true });
      throw error;
    }
  });
  router.patch('/student-support/:id', async (req, res) => {
    const sid = schoolId(req);
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid student support record id.' });
    if (!['Pending', 'In Progress', 'Completed', 'Routed'].includes(req.body.correctionStatus)) {
      return res.status(400).json({ error: 'Choose a valid correction status.' });
    }
    if (!String(req.body.documentTitle || '').trim()) return res.status(400).json({ error: 'Document title is required.' });
    if (req.body.studentId) {
      const [students] = await pool.query('SELECT id FROM students WHERE id=? AND school_id=?', [Number(req.body.studentId), sid]);
      if (!students.length) return res.status(400).json({ error: 'Choose a student in this school.' });
    }
    const [rows] = await pool.query('SELECT id,created_by AS "createdBy" FROM secretary_student_support WHERE id=? AND school_id=?', [id, sid]);
    if (!rows.length) return res.status(404).json({ error: 'Student support record not found.' });
    if (!isHeadteacher(req) && Number(rows[0].createdBy) !== Number(req.user.sub)) {
      return res.status(403).json({ error: 'You can only update student support records you created.' });
    }
    await pool.query(
      'UPDATE secretary_student_support SET student_id=?,document_title=?,missing_items=?,permitted_contact_fields=?,correction_status=?,routed_to=?,correction_notes=?,updated_by=?,updated_at=NOW() WHERE id=? AND school_id=?',
      [req.body.studentId || null, req.body.documentTitle.trim(), req.body.missingItems || null, req.body.permittedContactFields || null, req.body.correctionStatus, req.body.routedTo || null, req.body.correctionNotes || null, req.user.sub, id, sid],
    );
    await audit(req, 'UPDATE', 'student-support', id);
    res.json({ message: 'Student support record updated.' });
  });
  router.get('/staff-support', async (req, res) => {
    const sid = schoolId(req);
    const [rows] = await pool.query(
      'SELECT id,staff_user_id AS "staffUserId",document_title AS "documentTitle",document_type AS "documentType",storage_url AS "storageUrl",missing_items AS "missingItems",expiry_date AS "expiryDate",archive_status AS "archiveStatus",created_by AS "createdBy",created_at AS "createdAt" FROM secretary_staff_support WHERE school_id=? AND (created_by=? OR ?) ORDER BY created_at DESC',
      [sid, req.user.sub, isHeadteacher(req)],
    );
    res.json({ records: rows });
  });
  router.post('/staff-support', documentUpload.single('file'), async (req, res) => {
    const sid = schoolId(req);
    if (!String(req.body.documentTitle || '').trim()) {
      if (req.file) fs.rmSync(req.file.path, { force: true });
      return res.status(400).json({ error: 'Document title is required.' });
    }
    if (/salary|payroll|bank|account number|salary decision/i.test(`${req.body.documentType || ''} ${req.body.documentTitle}`)) {
      if (req.file) fs.rmSync(req.file.path, { force: true });
      return res.status(403).json({ error: 'Salary, payroll, bank, and confidential personnel files are outside the Secretary default access.' });
    }
    if (req.body.staffUserId) {
      const [staff] = await pool.query(
        "SELECT id FROM users WHERE id=? AND school_id=? AND role IN ('teacher','doctor','doc','dos','accountant','librarian','security_guard','secretary')",
        [Number(req.body.staffUserId), sid],
      );
      if (!staff.length) {
        if (req.file) fs.rmSync(req.file.path, { force: true });
        return res.status(400).json({ error: 'Choose a staff account in this school.' });
      }
    }
    try {
      const [result] = await pool.query(
        'INSERT INTO secretary_staff_support (school_id,staff_user_id,document_title,document_type,missing_items,expiry_date,created_by) VALUES (?,?,?,?,?,?,?)',
        [sid, req.body.staffUserId || null, req.body.documentTitle.trim(), req.body.documentType || null, req.body.missingItems || null, req.body.expiryDate || null, req.user.sub],
      );
      const storageUrl = await registerUploadedFile(req, req.file, 'staff-support', result.insertId, 'Confidential');
      if (storageUrl) await pool.query('UPDATE secretary_staff_support SET storage_url=? WHERE id=? AND school_id=?', [storageUrl, result.insertId, sid]);
      await audit(req, req.file ? 'UPLOAD' : 'CREATE', 'staff-support', result.insertId);
      res.status(201).json({ id: result.insertId, storageUrl, message: 'Staff administrative support record created.' });
    } catch (error) {
      if (req.file) fs.rmSync(req.file.path, { force: true });
      throw error;
    }
  });
  router.patch('/staff-support/:id/archive', async (req, res) => {
    const sid = schoolId(req);
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid staff support record id.' });
    const [rows] = await pool.query('SELECT id,created_by AS "createdBy" FROM secretary_staff_support WHERE id=? AND school_id=?', [id, sid]);
    if (!rows.length) return res.status(404).json({ error: 'Staff support record not found.' });
    if (!isHeadteacher(req) && Number(rows[0].createdBy) !== Number(req.user.sub)) {
      return res.status(403).json({ error: 'You can only archive staff support records you created.' });
    }
    const archive = req.body.archive !== false;
    await pool.query('UPDATE secretary_staff_support SET archive_status=?,updated_by=?,updated_at=NOW() WHERE id=? AND school_id=?',
      [archive ? 'Archived' : 'Active', req.user.sub, id, sid]);
    await audit(req, archive ? 'ARCHIVE' : 'RESTORE', 'staff-support', id);
    res.json({ message: archive ? 'Staff support record archived.' : 'Staff support record restored.' });
  });

  router.get('/export/:module.csv', async (req, res) => {
    const sid = schoolId(req);
    const allowedModules = {
      visitors: ['secretary_visitors', 'id,visitor_name,organisation,reason,person_to_visit,arrival_time,departure_time,received,created_at'],
      correspondence: ['secretary_correspondence', 'id,direction,reference_number,sender,recipient,subject,category,status,response_deadline,created_at', ' AND (confidential=FALSE OR created_by=? OR ?)'],
      documents: ['secretary_documents', 'id,title,category,reference_number,owner_person,document_date,expiry_date,confidentiality,archive_status,created_at', " AND (confidentiality IN ('Public','Internal') OR created_by=? OR ?)"],
      meetings: ['secretary_meetings', 'id,title,meeting_date,venue,organiser,status,submitted_for_review,created_at'],
      communications: ['secretary_communications', 'id,subject,intended_audience,channel,sender,delivery_status,status,created_at'],
      reports: ['secretary_reports', 'id,report_type,reporting_period_start,reporting_period_end,status,submitted_at,reviewer_comments,created_at'],
    };
    const selected = allowedModules[req.params.module];
    if (!selected) return res.status(404).json({ error: 'Export module not found.' });
    const values = [sid];
    if (selected[2]) values.push(req.user.sub, isHeadteacher(req));
    const [rows] = await pool.query(`SELECT ${selected[1]} FROM ${selected[0]} WHERE school_id=?${selected[2] || ''} ORDER BY id DESC`, values);
    const columns = selected[1].split(',');
    const quote = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const csv = [columns.join(','), ...rows.map((row) => columns.map((column) => quote(row[column])).join(','))].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="secretary-${req.params.module}.csv"`);
    res.send(csv);
  });

  router.get('/evaluations', async (req, res) => {
    const sid = schoolId(req);
    let clause = ' WHERE e.school_id=?';
    const values = [sid];
    if (req.user.role === 'secretary') { clause += ' AND e.secretary_id=?'; values.push(req.user.sub); }
    const [rows] = await pool.query(`SELECT e.id,e.secretary_id AS "secretaryId",u.full_name AS "secretaryName",e.evaluation_month AS "evaluationMonth",e.total_score AS "totalScore",e.comments,e.status,e.corrected_by AS "correctedBy",e.correction_reason AS "correctionReason",e.created_at AS "createdAt",e.updated_at AS "updatedAt" FROM secretary_evaluations e LEFT JOIN users u ON u.id=e.secretary_id${clause} ORDER BY e.evaluation_month DESC,e.created_at DESC`, values);
    const [scoreRows] = await pool.query(
      `SELECT id,evaluation_id AS "evaluationId",criterion,max_score AS "maxScore",score,comments,evidence_reference AS "evidenceReference" FROM secretary_evaluation_scores WHERE school_id=?${req.user.role === 'secretary' ? ' AND evaluation_id IN (SELECT id FROM secretary_evaluations WHERE secretary_id=?)' : ''} ORDER BY id`,
      req.user.role === 'secretary' ? [sid, req.user.sub] : [sid],
    );
    const scoresByEvaluation = new Map();
    for (const score of scoreRows) {
      const current = scoresByEvaluation.get(Number(score.evaluationId)) || [];
      current.push(score);
      scoresByEvaluation.set(Number(score.evaluationId), current);
    }
    res.json({ evaluations: rows.map((row) => ({ ...row, scores: scoresByEvaluation.get(Number(row.id)) || [] })) });
  });
  router.get('/secretaries', async (req, res) => {
    if (!isHeadteacher(req)) return res.status(403).json({ error: 'Only the Headteacher can view the Secretary evaluation list.' });
    const [rows] = await pool.query(
      "SELECT id,full_name AS \"fullName\",email FROM users WHERE school_id=? AND role='secretary' AND is_active=TRUE ORDER BY full_name",
      [schoolId(req)],
    );
    res.json({ secretaries: rows });
  });
  router.post('/evaluations', async (req, res) => {
    if (!isHeadteacher(req)) return res.status(403).json({ error: 'Only the Headteacher can evaluate the Secretary.' });
    const sid = schoolId(req);
    const secretaryId = Number(req.body.secretaryId);
    if (!Number.isSafeInteger(secretaryId) || secretaryId < 1) return res.status(400).json({ error: 'Secretary account is required.' });
    if (!/^\d{4}-\d{2}$/.test(String(req.body.evaluationMonth || ''))) {
      return res.status(400).json({ error: 'Evaluation month must use YYYY-MM format.' });
    }
    const [secretaries] = await pool.query(
      "SELECT id FROM users WHERE id=? AND school_id=? AND role='secretary' AND is_active=TRUE",
      [secretaryId, sid],
    );
    if (!secretaries.length) return res.status(400).json({ error: 'Choose an active Secretary in this school.' });
    const rubric = [
      ['Document management and filing', 20],
      ['Communication management', 15],
      ['Visitor management', 10],
      ['Meeting management', 10],
      ['Student and staff records support', 15],
      ['Daily and monthly reporting', 15],
      ['Professional conduct, accuracy and confidentiality', 15],
    ];
    const supplied = Array.isArray(req.body.scores) ? req.body.scores : [];
    if (supplied.length !== rubric.length || rubric.some(([criterion]) => !supplied.some((item) => item.criterion === criterion))) {
      return res.status(400).json({ error: 'Submit a score for every evaluation criterion.' });
    }
    const normalized = rubric.map(([criterion, max]) => {
      const found = supplied.find((item) => item.criterion === criterion);
      const score = Number(found?.score);
      if (!Number.isFinite(score) || score < 0 || score > max) {
        throw Object.assign(new Error(`Score for ${criterion} must be between 0 and ${max}.`), { statusCode: 400 });
      }
      return { criterion, max, score, comments: found?.comments || '', evidenceReference: found?.evidenceReference || '' };
    });
    const total = normalized.reduce((sum, item) => sum + item.score, 0);
    const evaluationMonth = `${req.body.evaluationMonth}-01`;
    const [existing] = await pool.query(
      'SELECT id FROM secretary_evaluations WHERE school_id=? AND secretary_id=? AND evaluation_month=?::date',
      [sid, secretaryId, evaluationMonth],
    );
    if (existing.length) return res.status(409).json({ error: 'An evaluation already exists for this Secretary and month. Use correction to update it.' });
    const connection = await pool.getConnection();
    let result;
    try {
      await connection.beginTransaction();
      [result] = await connection.query('INSERT INTO secretary_evaluations (school_id,secretary_id,evaluation_month,total_score,comments,status,evaluated_by) VALUES (?,?,?::date,?,?,?,?)',
        [sid, secretaryId, evaluationMonth, total, req.body.comments || null, 'Submitted', req.user.sub]);
      for (const item of normalized) {
        await connection.query('INSERT INTO secretary_evaluation_scores (evaluation_id,school_id,criterion,max_score,score,comments,evidence_reference) VALUES (?,?,?,?,?,?,?)',
          [result.insertId, sid, item.criterion, item.max, item.score, item.comments, item.evidenceReference]);
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    await audit(req, 'CREATE', 'evaluation', result.insertId);
    res.status(201).json({ id: result.insertId, totalScore: total, message: 'Monthly evaluation submitted.' });
  });
  router.patch('/evaluations/:id/correct', async (req, res) => {
    if (!isHeadteacher(req)) return res.status(403).json({ error: 'Only the Headteacher can correct evaluations.' });
    const sid = schoolId(req); const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid evaluation id.' });
    if (!String(req.body.reason || '').trim()) return res.status(400).json({ error: 'Correction reason is required.' });
    const [evaluations] = await pool.query('SELECT id FROM secretary_evaluations WHERE id=? AND school_id=?', [id, sid]);
    if (!evaluations.length) return res.status(404).json({ error: 'Evaluation not found.' });
    const rubric = [
      ['Document management and filing', 20],
      ['Communication management', 15],
      ['Visitor management', 10],
      ['Meeting management', 10],
      ['Student and staff records support', 15],
      ['Daily and monthly reporting', 15],
      ['Professional conduct, accuracy and confidentiality', 15],
    ];
    const supplied = Array.isArray(req.body.scores) ? req.body.scores : [];
    if (supplied.length !== rubric.length || rubric.some(([criterion]) => !supplied.some((item) => item.criterion === criterion))) {
      return res.status(400).json({ error: 'Submit a score for every evaluation criterion.' });
    }
    const normalized = rubric.map(([criterion, max]) => {
      const item = supplied.find((score) => score.criterion === criterion);
      const score = Number(item.score);
      if (!Number.isFinite(score) || score < 0 || score > max) {
        throw Object.assign(new Error(`Score for ${criterion} must be between 0 and ${max}.`), { statusCode: 400 });
      }
      return { criterion, max, score, comments: item.comments || '', evidenceReference: item.evidenceReference || '' };
    });
    const [previousScores] = await pool.query('SELECT criterion,max_score AS "maxScore",score,comments,evidence_reference AS "evidenceReference" FROM secretary_evaluation_scores WHERE evaluation_id=? AND school_id=? ORDER BY id', [id, sid]);
    const total = normalized.reduce((sum, item) => sum + item.score, 0);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query('DELETE FROM secretary_evaluation_scores WHERE evaluation_id=? AND school_id=?', [id, sid]);
      for (const item of normalized) {
        await connection.query('INSERT INTO secretary_evaluation_scores (evaluation_id,school_id,criterion,max_score,score,comments,evidence_reference) VALUES (?,?,?,?,?,?,?)',
          [id, sid, item.criterion, item.max, item.score, item.comments, item.evidenceReference]);
      }
      await connection.query('UPDATE secretary_evaluations SET total_score=?,corrected_by=?,correction_reason=?,updated_at=NOW() WHERE id=? AND school_id=?', [total, req.user.sub, req.body.reason.trim(), id, sid]);
      await connection.query(
        'INSERT INTO secretary_evaluation_audit (school_id,evaluation_id,editor_id,reason,previous_scores,updated_scores) VALUES (?,?,?,? ,?::jsonb,?::jsonb)',
        [sid, id, req.user.sub, req.body.reason.trim(), JSON.stringify(previousScores), JSON.stringify(normalized)],
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    await audit(req, 'CORRECT', 'evaluation', id, req.body.reason.trim());
    res.json({ totalScore: total, message: 'Evaluation scores corrected and change audited.' });
  });

  return router;
}

module.exports = { createSecretaryRouter };
