const express = require('express');
const multer = require('multer');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MANAGERS = ['admin', 'school_admin', 'school_director', 'dos', 'librarian'];
const DIGITAL_UPLOADERS = ['admin', 'school_admin', 'school_director', 'dos', 'teacher', 'librarian'];
const STAFF_TYPES = ['teacher', 'librarian', 'accountant', 'school_admin', 'school_director', 'dos', 'admin'];

function positiveInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function validDate(value) {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

function requiredText(value, label, max) {
  return typeof value === 'string' && value.trim() && value.trim().length <= max
    ? null
    : `${label} is required and must be at most ${max} characters.`;
}

function createLibraryRouter({ pool, requireAuth, authorize, uploadDirectory }) {
  const router = express.Router();
  const privateDirectory = path.join(path.dirname(uploadDirectory), 'private-digital-library');
  fs.mkdirSync(privateDirectory, { recursive: true });
  const digitalUpload = multer({
    storage: multer.diskStorage({
      destination: privateDirectory,
      filename: (_req, _file, callback) => callback(null, `${crypto.randomUUID()}.pdf`),
    }),
    limits: { fileSize: 20 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, callback) => {
      const allowed = file.mimetype === 'application/pdf' && path.extname(file.originalname).toLowerCase() === '.pdf';
      callback(allowed ? null : Object.assign(new Error('Upload a PDF book.'), { statusCode: 400 }), allowed);
    },
  });

  async function audit(req, action, entityType, entityId, details = {}) {
    await pool.query(
      `INSERT INTO library_audit_logs (school_id, user_id, action, entity_type, entity_id, details)
       SELECT COALESCE(NULLIF(current_setting('fkams.school_id', true), '')::INTEGER, ?), ?, ?, ?, ?, ?`,
      [req.user.schoolId ?? req.user.school_id ?? null, req.user.sub, action, entityType, entityId || null, JSON.stringify(details)],
    );
  }

  async function ensureMember(userId) {
    await pool.query(
      `INSERT INTO library_members (school_id, user_id, membership_number, member_type)
       SELECT u.school_id, u.id, 'MEM-' || u.id, u.role
       FROM users u
       WHERE u.id = ? AND u.role IN ('student', 'teacher', 'parent', 'librarian', 'accountant', 'school_admin', 'school_director', 'dos', 'admin')
       ON CONFLICT (school_id, user_id) DO NOTHING`,
      [userId],
    );
    const [members] = await pool.query('SELECT id FROM library_members WHERE user_id = ? LIMIT 1', [userId]);
    return members[0] || null;
  }

  async function settings(schoolId) {
    const [rows] = await pool.query('SELECT * FROM library_settings WHERE school_id = ? LIMIT 1', [schoolId]);
    return rows[0] || null;
  }

  router.get('/dashboard', requireAuth, async (req, res) => {
    const role = req.user.role;
    if (!MANAGERS.includes(role) && !['teacher', 'student', 'parent', 'accountant'].includes(role)) {
      return res.status(403).json({ error: 'You do not have permission to view the library dashboard.' });
    }
    const manager = MANAGERS.includes(role);
    let member = null;
    if (!manager) member = await ensureMember(req.user.sub);
    const schoolId = req.user.schoolId;
    const [stats] = await pool.query(`
      SELECT
        COUNT(DISTINCT b.id) AS totalBooks,
        COALESCE(SUM(b.quantity), 0) AS totalCopies,
        COALESCE(SUM(b.available_quantity), 0) AS availableCopies,
        COALESCE(SUM(b.quantity - b.available_quantity), 0) AS borrowedCopies
      FROM library_books b WHERE b.archived = FALSE
    `);
    const [counts] = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM library_loans WHERE returned_at IS NULL AND due_at < CURRENT_DATE) AS overdueLoans,
        (SELECT COUNT(*) FROM library_reservations WHERE status IN ('pending', 'ready')) AS activeReservations,
        (SELECT COUNT(*) FROM library_members) AS members,
        (SELECT COUNT(*) FROM library_loans WHERE returned_at = CURRENT_DATE) AS returnedToday,
        (SELECT COUNT(*) FROM library_loans WHERE issued_at = CURRENT_DATE) AS borrowedToday,
        (SELECT COALESCE(SUM(f.amount - f.waived_amount - COALESCE(p.paid, 0)), 0)
         FROM library_fines f LEFT JOIN
           (SELECT fine_id, SUM(amount) AS paid FROM library_fine_payments GROUP BY fine_id) p ON p.fine_id = f.id
         WHERE f.member_id IS NOT NULL) AS outstandingFines
    `);
    const [topBooks] = await pool.query(`
      SELECT b.id, b.title, COUNT(l.id) AS borrowCount
      FROM library_books b LEFT JOIN library_loans l ON l.book_id = b.id
      WHERE b.archived = FALSE GROUP BY b.id, b.title ORDER BY COUNT(l.id) DESC, b.title LIMIT 5
    `);
    const [recentLoans] = await pool.query(`
      SELECT l.id, l.issued_at AS issuedAt, l.due_at AS dueAt, l.status,
        b.title, u.full_name AS memberName
      FROM library_loans l JOIN library_books b ON b.id = l.book_id
      LEFT JOIN library_members m ON m.id = l.member_id LEFT JOIN users u ON u.id = m.user_id
      ORDER BY l.issued_at DESC, l.id DESC LIMIT 8
    `);
    const [monthly] = await pool.query(`
      SELECT to_char(date_trunc('month', issued_at), 'YYYY-MM') AS month, COUNT(*) AS total
      FROM library_loans WHERE issued_at >= CURRENT_DATE - INTERVAL '11 months'
      GROUP BY date_trunc('month', issued_at) ORDER BY date_trunc('month', issued_at)
    `);
    const [categoryCounts] = await pool.query(`
      SELECT COALESCE(c.name, b.subject, 'Uncategorized') AS category, COUNT(*) AS total
      FROM library_books b LEFT JOIN library_categories c ON c.id = b.category_id
      WHERE b.archived = FALSE GROUP BY COALESCE(c.name, b.subject, 'Uncategorized')
      ORDER BY total DESC LIMIT 8
    `);
    const memberSummary = member ? await pool.query(
      `SELECT COUNT(*) AS activeLoans FROM library_loans WHERE member_id = ? AND returned_at IS NULL`,
      [member.id],
    ) : null;
    res.json({
      stats: { ...stats[0], ...counts[0], ...(memberSummary ? { myActiveLoans: memberSummary[0][0]?.activeLoans || 0 } : {}) },
      topBooks, recentLoans, monthly, categories: categoryCounts,
      memberId: member?.id || null, schoolId,
    });
  });

  router.get('/books', requireAuth, async (req, res) => {
    const search = String(req.query.search || '').trim().slice(0, 120);
    const categoryId = positiveInteger(req.query.categoryId);
    const [books] = await pool.query(`
      SELECT b.id, b.isbn, b.title, b.subtitle, b.author, b.publisher, b.publication_year AS publicationYear,
        b.edition, b.subject, b.category_id AS categoryId, c.name AS category, b.language,
        b.description, b.cover_image_key AS coverImage, b.quantity, b.available_quantity AS availableQuantity,
        b.shelf, b.rack_number AS rackNumber, b.location, b.purchased_on AS purchasedOn,
        b.purchase_price AS purchasePrice, b.book_condition AS condition, b.archived,
        (SELECT COUNT(*) FROM library_book_copies cp WHERE cp.book_id = b.id) AS trackedCopies
      FROM library_books b LEFT JOIN library_categories c ON c.id = b.category_id
      WHERE b.archived = FALSE AND (? = '' OR b.title ILIKE '%' || ? || '%' OR b.isbn ILIKE '%' || ? || '%' OR b.author ILIKE '%' || ? || '%' OR COALESCE(c.name, b.subject, '') ILIKE '%' || ? || '%')
        AND (?::INTEGER IS NULL OR b.category_id = ?::INTEGER)
      ORDER BY b.title LIMIT 500`,
      [search, search, search, search, search, categoryId, categoryId],
    );
    res.json({ books });
  });

  router.post('/books', requireAuth, authorize(...MANAGERS), async (req, res) => {
    const error = requiredText(req.body?.title, 'Book title', 180) || requiredText(req.body?.author, 'Author', 140);
    if (error) return res.status(400).json({ error });
    const quantity = Number(req.body.quantity || 0);
    if (!Number.isInteger(quantity) || quantity < 0) return res.status(400).json({ error: 'Copy count must be a non-negative whole number.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [result] = await connection.query(`
      INSERT INTO library_books
        (isbn, title, subtitle, author, publisher, publication_year, edition, subject, category_id,
         language, description, quantity, available_quantity, shelf, rack_number, location,
         purchased_on, purchase_price, book_condition, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.body.isbn?.trim() || null, req.body.title.trim(), req.body.subtitle?.trim() || null,
        req.body.author.trim(), req.body.publisher?.trim() || null, req.body.publicationYear || null,
        req.body.edition?.trim() || null, req.body.subject?.trim() || null,
        positiveInteger(req.body.categoryId), req.body.language?.trim() || null,
        req.body.description?.trim() || null, quantity, quantity, req.body.shelf?.trim() || null,
        req.body.rackNumber?.trim() || null, req.body.location?.trim() || null,
        req.body.purchasedOn || null, req.body.purchasePrice || null,
        req.body.condition || 'good', req.user.sub,
      ],
      );
      if (quantity > 0) {
        await connection.query(`
          INSERT INTO library_book_copies (school_id, book_id, copy_code, shelf, rack_number)
          SELECT ?, ?, 'BK-' || ? || '-' || series.copy_number, ?, ?
          FROM generate_series(1, ?) AS series(copy_number)
        `, [req.user.schoolId, result.insertId, result.insertId, req.body.shelf?.trim() || null, req.body.rackNumber?.trim() || null, quantity]);
      }
      await connection.commit();
      await audit(req, 'book_created', 'book', result.insertId);
      res.status(201).json({ id: result.insertId, message: 'Book added.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.patch('/books/:id', requireAuth, authorize(...MANAGERS), async (req, res) => {
    const id = positiveInteger(req.params.id);
    const error = requiredText(req.body?.title, 'Book title', 180) || requiredText(req.body?.author, 'Author', 140);
    if (!id || error) return res.status(400).json({ error: error || 'A valid book id is required.' });
    const [result] = await pool.query(`
      UPDATE library_books SET isbn = ?, title = ?, subtitle = ?, author = ?, publisher = ?,
        publication_year = ?, edition = ?, subject = ?, category_id = ?, language = ?,
        description = ?, shelf = ?, rack_number = ?, location = ?, purchased_on = ?,
        purchase_price = ?, book_condition = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND archived = FALSE`,
      [
        req.body.isbn?.trim() || null, req.body.title.trim(), req.body.subtitle?.trim() || null,
        req.body.author.trim(), req.body.publisher?.trim() || null, req.body.publicationYear || null,
        req.body.edition?.trim() || null, req.body.subject?.trim() || null,
        positiveInteger(req.body.categoryId), req.body.language?.trim() || null,
        req.body.description?.trim() || null, req.body.shelf?.trim() || null,
        req.body.rackNumber?.trim() || null, req.body.location?.trim() || null,
        req.body.purchasedOn || null, req.body.purchasePrice || null,
        req.body.condition || 'good', id,
      ],
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Book not found.' });
    await audit(req, 'book_updated', 'book', id);
    res.json({ message: 'Book updated.' });
  });

  router.delete('/books/:id', requireAuth, authorize(...MANAGERS), async (req, res) => {
    const id = positiveInteger(req.params.id);
    if (!id) return res.status(400).json({ error: 'A valid book id is required.' });
    const [active] = await pool.query('SELECT COUNT(*) AS total FROM library_loans WHERE book_id = ? AND returned_at IS NULL', [id]);
    if (Number(active[0]?.total || 0) > 0) return res.status(409).json({ error: 'This book has active loans. Return or resolve them before archiving it.' });
    const [result] = await pool.query('UPDATE library_books SET archived = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Book not found.' });
    await audit(req, 'book_archived', 'book', id);
    res.json({ message: 'Book archived.' });
  });

  router.get('/categories', requireAuth, async (_req, res) => {
    const [categories] = await pool.query(`
      SELECT c.id, c.name, c.description, COUNT(b.id) AS bookCount
      FROM library_categories c LEFT JOIN library_books b ON b.category_id = c.id AND b.archived = FALSE
      GROUP BY c.id, c.name, c.description ORDER BY c.name
    `);
    res.json({ categories });
  });

  router.post('/categories', requireAuth, authorize(...MANAGERS), async (req, res) => {
    const error = requiredText(req.body?.name, 'Category name', 120);
    if (error) return res.status(400).json({ error });
    const [result] = await pool.query('INSERT INTO library_categories (school_id, name, description) VALUES (?, ?, ?)', [req.user.schoolId, req.body.name.trim(), req.body.description?.trim() || null]);
    await audit(req, 'category_created', 'category', result.insertId);
    res.status(201).json({ id: result.insertId, message: 'Category added.' });
  });

  router.patch('/categories/:id', requireAuth, authorize(...MANAGERS), async (req, res) => {
    const id = positiveInteger(req.params.id);
    const error = requiredText(req.body?.name, 'Category name', 120);
    if (!id || error) return res.status(400).json({ error: error || 'A valid category id is required.' });
    const [result] = await pool.query('UPDATE library_categories SET name = ?, description = ? WHERE id = ?', [req.body.name.trim(), req.body.description?.trim() || null, id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Category not found.' });
    await audit(req, 'category_updated', 'category', id);
    res.json({ message: 'Category updated.' });
  });

  router.delete('/categories/:id', requireAuth, authorize(...MANAGERS), async (req, res) => {
    const id = positiveInteger(req.params.id);
    if (!id) return res.status(400).json({ error: 'A valid category id is required.' });
    const [result] = await pool.query('DELETE FROM library_categories WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Category not found.' });
    await audit(req, 'category_deleted', 'category', id);
    res.json({ message: 'Category deleted. Books in this category are now uncategorized.' });
  });

  router.get('/copies', requireAuth, authorize(...MANAGERS), async (_req, res) => {
    const [copies] = await pool.query(`
      SELECT c.id, c.book_id AS bookId, c.copy_code AS copyCode, c.barcode, c.condition,
        c.status, c.shelf, c.rack_number AS rackNumber, b.title
      FROM library_book_copies c JOIN library_books b ON b.id = c.book_id
      ORDER BY b.title, c.copy_code
    `);
    res.json({ copies });
  });

  router.post('/copies', requireAuth, authorize(...MANAGERS), async (req, res) => {
    const bookId = positiveInteger(req.body?.bookId);
    if (!bookId) return res.status(400).json({ error: 'Choose a valid book.' });
    const [bookRows] = await pool.query('SELECT id FROM library_books WHERE id = ? AND archived = FALSE LIMIT 1', [bookId]);
    if (!bookRows[0]) return res.status(404).json({ error: 'Book not found.' });
    const copyCode = String(req.body.copyCode || '').trim() || `CP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [result] = await connection.query(
        'INSERT INTO library_book_copies (school_id, book_id, copy_code, barcode, condition, shelf, rack_number) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [req.user.schoolId, bookId, copyCode, req.body.barcode?.trim() || null, req.body.condition || 'good', req.body.shelf?.trim() || null, req.body.rackNumber?.trim() || null],
      );
      await connection.query('UPDATE library_books SET quantity = quantity + 1, available_quantity = available_quantity + 1 WHERE id = ?', [bookId]);
      await connection.commit();
      await audit(req, 'copy_added', 'copy', result.insertId);
      res.status(201).json({ id: result.insertId, message: 'Book copy added.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.get('/members', requireAuth, authorize(...MANAGERS, 'teacher', 'student', 'parent'), async (req, res) => {
    const search = String(req.query.search || '').trim().slice(0, 100);
    if (['student', 'teacher', 'parent'].includes(req.user.role)) await ensureMember(req.user.sub);
    else {
      await pool.query(`
        INSERT INTO library_members (school_id, user_id, membership_number, member_type)
        SELECT u.school_id, u.id, 'MEM-' || u.id, u.role
        FROM users u
        WHERE u.role IN ('student', 'teacher', 'librarian', 'accountant', 'school_admin', 'school_director', 'dos', 'admin')
        ON CONFLICT (school_id, user_id) DO NOTHING
      `);
    }
    const ownOnly = ['student', 'teacher', 'parent'].includes(req.user.role);
    const [members] = await pool.query(`
      SELECT m.id, m.user_id AS userId, m.membership_number AS membershipNumber,
        m.member_type AS memberType, m.borrowing_limit AS borrowingLimit,
        m.borrowing_enabled AS borrowingEnabled, u.full_name AS fullName, u.email, u.phone,
        s.admission_number AS memberNumber, cl.name AS className,
        (SELECT COUNT(*) FROM library_loans l WHERE l.member_id = m.id AND l.returned_at IS NULL) AS activeLoans,
        (SELECT COUNT(*) FROM library_loans l WHERE l.member_id = m.id AND l.returned_at IS NULL AND l.due_at < CURRENT_DATE) AS overdueLoans
      FROM library_members m JOIN users u ON u.id = m.user_id
      LEFT JOIN students s ON s.user_id = u.id
      LEFT JOIN student_classes sc ON sc.student_id = s.id
      LEFT JOIN classes cl ON cl.id = sc.class_id
      WHERE (? = FALSE OR m.user_id = ?)
        AND (? = '' OR u.full_name ILIKE '%' || ? || '%' OR m.membership_number ILIKE '%' || ? || '%' OR COALESCE(s.admission_number, '') ILIKE '%' || ? || '%')
      ORDER BY u.full_name LIMIT 300`,
      [ownOnly, req.user.sub, search, search, search, search],
    );
    res.json({ members });
  });

  router.patch('/members/:id', requireAuth, authorize(...MANAGERS), async (req, res) => {
    const id = positiveInteger(req.params.id);
    const borrowingLimit = Number(req.body?.borrowingLimit);
    const borrowingEnabled = req.body?.borrowingEnabled;
    if (!id || !Number.isInteger(borrowingLimit) || borrowingLimit < 0 || typeof borrowingEnabled !== 'boolean') {
      return res.status(400).json({ error: 'Provide a valid borrowing limit and enabled status.' });
    }
    const [result] = await pool.query(
      'UPDATE library_members SET borrowing_limit = ?, borrowing_enabled = ? WHERE id = ?',
      [borrowingLimit, borrowingEnabled, id],
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Library member not found.' });
    await audit(req, 'member_updated', 'member', id, { borrowingLimit, borrowingEnabled });
    res.json({ message: 'Library membership updated.' });
  });

  router.get('/loans', requireAuth, async (req, res) => {
    if (!MANAGERS.includes(req.user.role) && !['teacher', 'student', 'parent'].includes(req.user.role)) return res.status(403).json({ error: 'You do not have permission to view library loans.' });
    const parentOnly = req.user.role === 'parent';
    const currentMember = ['teacher', 'student'].includes(req.user.role) ? await ensureMember(req.user.sub) : null;
    const ownOnly = Boolean(currentMember);
    const search = String(req.query.search || '').trim().slice(0, 100);
    const [loans] = await pool.query(`
      SELECT l.id, 'LN-' || l.id AS loanCode, l.book_id AS bookId, l.copy_id AS copyId,
        l.member_id AS memberId, l.student_id AS studentId, l.issued_at AS issuedAt,
        l.due_at AS dueAt, l.returned_at AS returnedAt, l.status, l.renewal_count AS renewalCount,
        l.notes, l.return_condition AS returnCondition, l.damage_note AS damageNote,
        b.title, b.author, c.copy_code AS copyCode, c.barcode,
        u.full_name AS memberName, u.full_name AS studentName, m.membership_number AS membershipNumber,
        l.due_at < CURRENT_DATE AND l.returned_at IS NULL AS isOverdue
      FROM library_loans l JOIN library_books b ON b.id = l.book_id
      LEFT JOIN library_book_copies c ON c.id = l.copy_id
      LEFT JOIN library_members m ON m.id = l.member_id LEFT JOIN users u ON u.id = m.user_id
      WHERE (? = FALSE OR l.member_id = ?)
        AND (? = FALSE OR l.student_id IN (SELECT student_id FROM parent_students WHERE parent_id = ?))
        AND (? = '' OR b.title ILIKE '%' || ? || '%' OR COALESCE(c.copy_code, '') ILIKE '%' || ? || '%' OR COALESCE(u.full_name, '') ILIKE '%' || ? || '%' OR CAST(l.id AS TEXT) ILIKE '%' || ? || '%')
      ORDER BY l.issued_at DESC, l.id DESC LIMIT 500`,
      [ownOnly, currentMember?.id || 0, parentOnly, req.user.sub, search, search, search, search, search],
    );
    res.json({ loans });
  });

  router.post('/loans', requireAuth, authorize(...MANAGERS), async (req, res) => {
    let memberId = positiveInteger(req.body?.memberId);
    let copyId = positiveInteger(req.body?.copyId);
    const legacyStudentId = positiveInteger(req.body?.studentId);
    const legacyBookId = positiveInteger(req.body?.bookId);
    if (!memberId && legacyStudentId) {
      const [students] = await pool.query('SELECT user_id FROM students WHERE id = ? LIMIT 1', [legacyStudentId]);
      if (students[0]?.user_id) {
        await ensureMember(students[0].user_id);
        const [members] = await pool.query('SELECT id FROM library_members WHERE user_id = ? LIMIT 1', [students[0].user_id]);
        memberId = positiveInteger(members[0]?.id);
      }
    }
    if (!copyId && legacyBookId) {
      const [copies] = await pool.query(
        "SELECT id FROM library_book_copies WHERE book_id = ? AND status = 'available' ORDER BY id LIMIT 1",
        [legacyBookId],
      );
      copyId = positiveInteger(copies[0]?.id);
    }
    if (!memberId || !copyId) return res.status(400).json({ error: 'Select a member and available copy.' });
    const config = await settings(req.user.schoolId);
    if (!config) return res.status(503).json({ error: 'Library settings are unavailable.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [members] = await connection.query('SELECT * FROM library_members WHERE id = ? FOR UPDATE', [memberId]);
      if (!members[0] || !members[0].borrowing_enabled) {
        await connection.rollback();
        return res.status(409).json({ error: 'This member is not eligible to borrow books.' });
      }
      const [active] = await connection.query('SELECT COUNT(*) AS total FROM library_loans WHERE member_id = ? AND returned_at IS NULL', [memberId]);
      if (Number(active[0]?.total || 0) >= Number(members[0].borrowing_limit)) {
        await connection.rollback();
        return res.status(409).json({ error: 'This member has reached their borrowing limit.' });
      }
      const [copies] = await connection.query('SELECT * FROM library_book_copies WHERE id = ? FOR UPDATE', [copyId]);
      if (!copies[0] || copies[0].status !== 'available') {
        await connection.rollback();
        return res.status(409).json({ error: 'This book copy is not available.' });
      }
      const [readyReservations] = await connection.query(`
        SELECT id, member_id FROM library_reservations
        WHERE book_id = ? AND status = 'ready' AND expires_at > CURRENT_TIMESTAMP
        ORDER BY reserved_at, id FOR UPDATE
      `, [copies[0].book_id]);
      if (readyReservations[0] && Number(readyReservations[0].member_id) !== memberId) {
        await connection.rollback();
        return res.status(409).json({ error: 'This book is being held for another member reservation.' });
      }
      const issuedAt = req.body.issuedAt || new Date().toISOString().slice(0, 10);
      const dueAt = req.body.dueAt || new Date(Date.now() + Number(config.loan_days) * 86400000).toISOString().slice(0, 10);
      if (!validDate(issuedAt) || !validDate(dueAt) || dueAt < issuedAt) {
        await connection.rollback();
        return res.status(400).json({ error: 'Enter valid issue and due dates; the due date cannot precede the issue date.' });
      }
      const [students] = await connection.query('SELECT id FROM students WHERE user_id = ? LIMIT 1', [members[0].user_id]);
      const [result] = await connection.query(
        `INSERT INTO library_loans (book_id, student_id, member_id, copy_id, issued_at, due_at, issued_by, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'borrowed', ?)`,
        [copies[0].book_id, students[0]?.id || null, memberId, copyId, issuedAt, dueAt, req.user.sub, req.body.notes?.trim() || null],
      );
      await connection.query("UPDATE library_book_copies SET status = 'borrowed' WHERE id = ?", [copyId]);
      await connection.query('UPDATE library_books SET available_quantity = GREATEST(available_quantity - 1, 0) WHERE id = ?', [copies[0].book_id]);
      if (readyReservations[0]) {
        await connection.query(
          "UPDATE library_reservations SET status = 'fulfilled', fulfilled_at = CURRENT_TIMESTAMP WHERE id = ?",
          [readyReservations[0].id],
        );
      }
      await connection.commit();
      await audit(req, 'book_borrowed', 'loan', result.insertId, { memberId, copyId });
      res.status(201).json({ id: result.insertId, loanCode: `LN-${result.insertId}`, message: 'Book borrowed.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  const returnLoan = async (req, res) => {
    const id = positiveInteger(req.params.id);
    if (!id) return res.status(400).json({ error: 'A valid loan id is required.' });
    const condition = req.body.condition || 'good';
    const damageNote = req.body.damageNote;
    if (!['good', 'damaged', 'lost'].includes(condition)
      || (req.body.returnedAt && !validDate(req.body.returnedAt))
      || (damageNote !== undefined && (typeof damageNote !== 'string' || damageNote.length > 1000))) {
      return res.status(400).json({ error: 'Enter a valid return date, condition, and damage note.' });
    }
    const config = await settings(req.user.schoolId);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.query('SELECT * FROM library_loans WHERE id = ? FOR UPDATE', [id]);
      const loan = rows[0];
      if (!loan || loan.returned_at) {
        await connection.rollback();
        return res.status(409).json({ error: 'This loan is not active.' });
      }
      const returnDate = req.body.returnedAt || new Date().toISOString().slice(0, 10);
      const dueDate = new Date(`${String(loan.due_at).slice(0, 10)}T00:00:00Z`);
      const returned = new Date(`${returnDate}T00:00:00Z`);
      const daysLate = Math.max(0, Math.floor((returned - dueDate) / 86400000) - Number(config?.grace_period_days || 0));
      const overdueAmount = Math.min(daysLate * Number(config?.fine_per_day || 0), Number(config?.maximum_fine || 0) || Infinity);
      const lost = condition === 'lost';
      const damaged = condition === 'damaged';
      const fineAmount = overdueAmount + (lost || damaged ? Number(config?.lost_damage_charge || 0) : 0);
      await connection.query(
        `UPDATE library_loans SET returned_at = ?, status = ?, return_condition = ?, damage_note = ?
         WHERE id = ?`,
        [returnDate, lost ? 'lost' : 'returned', condition, damageNote?.trim() || null, id],
      );
      if (loan.copy_id) {
        await connection.query('UPDATE library_book_copies SET status = ?, condition = ? WHERE id = ?', [lost ? 'lost' : condition === 'damaged' ? 'damaged' : 'available', condition, loan.copy_id]);
      }
      if (!lost) await connection.query('UPDATE library_books SET available_quantity = available_quantity + 1 WHERE id = ?', [loan.book_id]);
      if (fineAmount > 0 && loan.member_id) {
        await connection.query(
          'INSERT INTO library_fines (school_id, loan_id, member_id, reason, amount, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [req.user.schoolId, id, loan.member_id, daysLate ? (lost ? 'overdue_and_lost' : damaged ? 'overdue_and_damage' : 'overdue') : lost ? 'lost' : 'damage', fineAmount, damageNote?.trim() || null, req.user.sub],
        );
      }
      if (!lost) {
        const [waiting] = await connection.query(`
          SELECT id FROM library_reservations
          WHERE book_id = ? AND status = 'pending'
          ORDER BY reserved_at, id
          LIMIT 1 FOR UPDATE SKIP LOCKED
        `, [loan.book_id]);
        if (waiting[0]) {
          await connection.query(
            "UPDATE library_reservations SET status = 'ready', expires_at = CURRENT_TIMESTAMP + (? * INTERVAL '1 day') WHERE id = ?",
            [Number(config?.reservation_days || 3), waiting[0].id],
          );
        }
      }
      await connection.commit();
      await audit(req, lost ? 'book_marked_lost' : 'book_returned', 'loan', id, { fineAmount, condition });
      res.json({ message: lost ? 'Book marked as lost.' : 'Book returned.', fineAmount });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  };
  router.post('/loans/:id/return', requireAuth, authorize(...MANAGERS), returnLoan);
  router.patch('/loans/:id/return', requireAuth, authorize(...MANAGERS), returnLoan);

  router.post('/loans/:id/renew', requireAuth, async (req, res) => {
    if (!MANAGERS.includes(req.user.role) && !['teacher', 'student'].includes(req.user.role)) return res.status(403).json({ error: 'You do not have permission to renew this loan.' });
    const id = positiveInteger(req.params.id);
    const member = ['teacher', 'student'].includes(req.user.role) ? await ensureMember(req.user.sub) : null;
    const config = await settings(req.user.schoolId);
    const [rows] = await pool.query(
      `SELECT l.* FROM library_loans l
       WHERE l.id = ? AND l.returned_at IS NULL AND (? = FALSE OR l.member_id = ?) LIMIT 1`,
      [id, Boolean(member), member?.id || 0],
    );
    const loan = rows[0];
    if (!loan) return res.status(404).json({ error: 'Active loan not found.' });
    if (Number(loan.renewal_count) >= Number(config?.max_renewals || 0)) return res.status(409).json({ error: 'Maximum renewals reached.' });
    const [reservations] = await pool.query("SELECT COUNT(*) AS total FROM library_reservations WHERE book_id = ? AND status IN ('pending', 'ready')", [loan.book_id]);
    if (Number(reservations[0]?.total || 0)) return res.status(409).json({ error: 'This book has an active reservation and cannot be renewed.' });
    await pool.query("UPDATE library_loans SET due_at = due_at + (? * INTERVAL '1 day'), renewal_count = renewal_count + 1 WHERE id = ?", [Number(config.loan_days), id]);
    await audit(req, 'loan_renewed', 'loan', id);
    res.json({ message: 'Loan renewed.' });
  });

  router.get('/reservations', requireAuth, async (req, res) => {
    if (!MANAGERS.includes(req.user.role) && !['teacher', 'student', 'parent'].includes(req.user.role)) return res.status(403).json({ error: 'You do not have permission to view reservations.' });
    const member = ['teacher', 'student', 'parent'].includes(req.user.role) ? await ensureMember(req.user.sub) : null;
    const [reservations] = await pool.query(`
      SELECT r.id, r.book_id AS bookId, r.member_id AS memberId, r.status,
        r.reserved_at AS reservedAt, r.expires_at AS expiresAt, b.title,
        u.full_name AS memberName, m.membership_number AS membershipNumber
      FROM library_reservations r JOIN library_books b ON b.id = r.book_id
      JOIN library_members m ON m.id = r.member_id JOIN users u ON u.id = m.user_id
      WHERE (? = FALSE OR r.member_id = ?) ORDER BY r.reserved_at
    `, [Boolean(member), member?.id || 0]);
    res.json({ reservations });
  });

  router.post('/reservations', requireAuth, authorize(...MANAGERS, 'teacher', 'student', 'parent'), async (req, res) => {
    const bookId = positiveInteger(req.body?.bookId);
    const member = MANAGERS.includes(req.user.role) && positiveInteger(req.body?.memberId)
      ? { id: positiveInteger(req.body.memberId) }
      : ['teacher', 'student', 'parent'].includes(req.user.role) ? await ensureMember(req.user.sub) : null;
    if (!bookId || !member) return res.status(400).json({ error: 'Choose a book and library member.' });
    const [books] = await pool.query('SELECT id, available_quantity FROM library_books WHERE id = ? AND archived = FALSE LIMIT 1', [bookId]);
    if (!books[0]) return res.status(404).json({ error: 'Book not found.' });
    if (Number(books[0].available_quantity) > 0) return res.status(409).json({ error: 'This book is available; reserve a book only when all copies are borrowed.' });
    const [active] = await pool.query("SELECT id FROM library_reservations WHERE book_id = ? AND member_id = ? AND status IN ('pending', 'ready') LIMIT 1", [bookId, member.id]);
    if (active[0]) return res.status(409).json({ error: 'This member already has an active reservation for the book.' });
    const config = await settings(req.user.schoolId);
    const [result] = await pool.query(
      "INSERT INTO library_reservations (school_id, book_id, member_id, expires_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP + (? * INTERVAL '1 day'))",
      [req.user.schoolId, bookId, member.id, Number(config?.reservation_days || 3)],
    );
    await audit(req, 'reservation_created', 'reservation', result.insertId, { bookId, memberId: member.id });
    res.status(201).json({ id: result.insertId, message: 'Book reserved.' });
  });

  router.patch('/reservations/:id/cancel', requireAuth, async (req, res) => {
    const id = positiveInteger(req.params.id);
    const member = ['teacher', 'student', 'parent'].includes(req.user.role) ? await ensureMember(req.user.sub) : null;
    const [result] = await pool.query(
      "UPDATE library_reservations SET status = 'cancelled' WHERE id = ? AND status IN ('pending', 'ready') AND (? = FALSE OR member_id = ?)",
      [id, !member, member?.id || 0],
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Active reservation not found.' });
    await audit(req, 'reservation_cancelled', 'reservation', id);
    res.json({ message: 'Reservation cancelled.' });
  });

  router.get('/fines', requireAuth, async (req, res) => {
    if (!MANAGERS.includes(req.user.role) && !['teacher', 'student', 'parent', 'accountant'].includes(req.user.role)) return res.status(403).json({ error: 'You do not have permission to view library fines.' });
    const member = ['teacher', 'student', 'parent'].includes(req.user.role) ? await ensureMember(req.user.sub) : null;
    const ownOnly = Boolean(member);
    const [fines] = await pool.query(`
      SELECT f.id, f.loan_id AS loanId, f.member_id AS memberId, f.reason, f.amount,
        f.waived_amount AS waivedAmount, f.note, f.created_at AS createdAt,
        u.full_name AS memberName, b.title,
        COALESCE((SELECT SUM(p.amount) FROM library_fine_payments p WHERE p.fine_id = f.id), 0) AS paidAmount,
        GREATEST(f.amount - f.waived_amount - COALESCE((SELECT SUM(p.amount) FROM library_fine_payments p WHERE p.fine_id = f.id), 0), 0) AS balance
      FROM library_fines f JOIN library_members m ON m.id = f.member_id
      JOIN users u ON u.id = m.user_id JOIN library_loans l ON l.id = f.loan_id
      JOIN library_books b ON b.id = l.book_id
      WHERE (? = FALSE OR f.member_id = ?) ORDER BY f.created_at DESC LIMIT 500
    `, [ownOnly, member?.id || 0]);
    res.json({ fines });
  });

  router.post('/fines/:id/payments', requireAuth, authorize(...MANAGERS, 'accountant'), async (req, res) => {
    const id = positiveInteger(req.params.id);
    const amount = Number(req.body?.amount);
    const method = String(req.body?.method || '').trim();
    if (!id || !Number.isFinite(amount) || amount <= 0 || !method || method.length > 40) return res.status(400).json({ error: 'Fine, positive payment amount, and method are required.' });
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [fines] = await connection.query(
        'SELECT amount, waived_amount FROM library_fines WHERE id = ? FOR UPDATE',
        [id],
      );
      if (!fines[0]) {
        await connection.rollback();
        return res.status(404).json({ error: 'Fine not found.' });
      }
      const [payments] = await connection.query(
        'SELECT COALESCE(SUM(amount), 0) AS paid FROM library_fine_payments WHERE fine_id = ?',
        [id],
      );
      const balance = Math.max(0, Number(fines[0].amount) - Number(fines[0].waived_amount) - Number(payments[0].paid));
      if (amount > balance) {
        await connection.rollback();
        return res.status(409).json({ error: 'Payment exceeds the outstanding fine balance.' });
      }
      const [result] = await connection.query(
        'INSERT INTO library_fine_payments (school_id, fine_id, amount, method, reference_number, received_by, note) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [req.user.schoolId, id, amount, method, req.body.referenceNumber?.trim() || null, req.user.sub, req.body.note?.trim() || null],
      );
      await connection.commit();
      await audit(req, 'fine_payment_recorded', 'fine_payment', result.insertId, { fineId: id, amount, method });
      res.status(201).json({ id: result.insertId, message: 'Fine payment recorded.' });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  });

  router.get('/settings', requireAuth, authorize(...MANAGERS), async (req, res) => {
    res.json({ settings: await settings(req.user.schoolId) });
  });

  router.put('/settings', requireAuth, authorize('admin', 'school_admin', 'school_director', 'dos'), async (req, res) => {
    const data = req.body || {};
    const integerFields = ['loanDays', 'studentBorrowingLimit', 'teacherBorrowingLimit', 'maxRenewals', 'gracePeriodDays', 'reservationDays'];
    if (integerFields.some((key) => !Number.isInteger(Number(data[key])) || Number(data[key]) < 0)
      || ['finePerDay', 'maximumFine', 'lostDamageCharge'].some((key) => !Number.isFinite(Number(data[key])) || Number(data[key]) < 0)
      || requiredText(data.libraryName, 'Library name', 160)
      || requiredText(data.openingHours, 'Opening hours', 180)) {
      return res.status(400).json({ error: 'Enter valid library name, hours, non-negative loan limits, durations, and fine rules.' });
    }
    await pool.query(`
      INSERT INTO library_settings
        (school_id, library_name, opening_hours, loan_days, student_borrowing_limit,
         teacher_borrowing_limit, max_renewals, fine_per_day, grace_period_days,
         maximum_fine, reservation_days, lost_damage_charge, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT (school_id) DO UPDATE SET
        library_name = EXCLUDED.library_name, opening_hours = EXCLUDED.opening_hours,
        loan_days = EXCLUDED.loan_days, student_borrowing_limit = EXCLUDED.student_borrowing_limit,
        teacher_borrowing_limit = EXCLUDED.teacher_borrowing_limit, max_renewals = EXCLUDED.max_renewals,
        fine_per_day = EXCLUDED.fine_per_day, grace_period_days = EXCLUDED.grace_period_days,
        maximum_fine = EXCLUDED.maximum_fine, reservation_days = EXCLUDED.reservation_days,
        lost_damage_charge = EXCLUDED.lost_damage_charge, updated_by = EXCLUDED.updated_by,
        updated_at = CURRENT_TIMESTAMP`,
      [req.user.schoolId, data.libraryName.trim(), data.openingHours.trim(), Number(data.loanDays), Number(data.studentBorrowingLimit), Number(data.teacherBorrowingLimit), Number(data.maxRenewals), Number(data.finePerDay), Number(data.gracePeriodDays), Number(data.maximumFine), Number(data.reservationDays), Number(data.lostDamageCharge), req.user.sub],
    );
    await audit(req, 'settings_updated', 'settings', req.user.schoolId);
    res.json({ message: 'Library settings updated.' });
  });

  router.get('/digital-books', requireAuth, async (_req, res) => {
    const [books] = await pool.query(
      `SELECT id, title, author, subject, digital_file_name AS fileName
       FROM library_books WHERE digital_file_key IS NOT NULL AND archived = FALSE ORDER BY title`,
    );
    res.json({ books });
  });

  router.post('/digital-books', requireAuth, authorize(...DIGITAL_UPLOADERS), digitalUpload.single('file'), async (req, res) => {
    const error = requiredText(req.body?.title, 'Book title', 180) || requiredText(req.body?.author, 'Author', 140);
    const subjectError = req.body?.subject && (typeof req.body.subject !== 'string' || req.body.subject.length > 100);
    if (!req.file) return res.status(400).json({ error: 'Choose a PDF book to upload.' });
    if (error || subjectError) {
      await fs.promises.rm(req.file.path, { force: true });
      return res.status(400).json({ error: error || 'Subject must be at most 100 characters.' });
    }
    try {
      const handle = await fs.promises.open(req.file.path, 'r');
      const signature = Buffer.alloc(5);
      const { bytesRead } = await handle.read(signature, 0, signature.length, 0);
      await handle.close();
      if (bytesRead !== 5 || signature.toString('ascii') !== '%PDF-') {
        await fs.promises.rm(req.file.path, { force: true });
        return res.status(400).json({ error: 'The selected file is not a valid PDF.' });
      }
      const [result] = await pool.query(`
        INSERT INTO library_books
          (title, author, subject, quantity, available_quantity, created_by, digital_file_key, digital_file_name)
        VALUES (?, ?, ?, 0, 0, ?, ?, ?)`,
      [req.body.title.trim(), req.body.author.trim(), req.body.subject?.trim() || null, req.user.sub, path.basename(req.file.filename), path.basename(req.file.originalname).slice(0, 255)]);
      await audit(req, 'digital_resource_uploaded', 'book', result.insertId);
      res.status(201).json({ id: result.insertId, message: 'Digital book uploaded.' });
    } catch (error) {
      await fs.promises.rm(req.file.path, { force: true });
      throw error;
    }
  });

  router.get('/digital-books/:id/file', requireAuth, async (req, res) => {
    const id = positiveInteger(req.params.id);
    const [rows] = await pool.query('SELECT digital_file_key AS fileKey FROM library_books WHERE id = ? AND archived = FALSE LIMIT 1', [id]);
    if (!rows[0] || !/^[a-f0-9-]{36}\.pdf$/i.test(rows[0].fileKey || '')) return res.status(404).json({ error: 'Digital book not found.' });
    const filePath = path.join(privateDirectory, rows[0].fileKey);
    try {
      await fs.promises.access(filePath, fs.constants.R_OK);
    } catch (error) {
      if (error.code === 'ENOENT') return res.status(404).json({ error: 'The digital book file is unavailable.' });
      throw error;
    }
    await audit(req, 'digital_resource_accessed', 'book', id);
    res.type('application/pdf').download(filePath, `digital-book-${id}.pdf`);
  });

  router.get('/reports', requireAuth, authorize(...MANAGERS, 'accountant'), async (_req, res) => {
    const [loans] = await pool.query(`
      SELECT l.id, 'LN-' || l.id AS loanCode, b.title, u.full_name AS memberName,
        l.issued_at AS issuedAt, l.due_at AS dueAt, l.returned_at AS returnedAt, l.status
      FROM library_loans l JOIN library_books b ON b.id = l.book_id
      LEFT JOIN library_members m ON m.id = l.member_id LEFT JOIN users u ON u.id = m.user_id
      ORDER BY l.issued_at DESC LIMIT 1000
    `);
    const [activity] = await pool.query(`
      SELECT a.id, a.action, a.entity_type AS entityType, a.entity_id AS entityId,
        a.details, a.created_at AS createdAt, u.full_name AS actor
      FROM library_audit_logs a LEFT JOIN users u ON u.id = a.user_id
      ORDER BY a.created_at DESC LIMIT 100
    `);
    res.json({ loans, activity });
  });

  return router;
}

module.exports = { createLibraryRouter };
