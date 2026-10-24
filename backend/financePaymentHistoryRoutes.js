const express = require('express');
const fs = require('node:fs/promises');
const path = require('node:path');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const { createReportSnapshot, loadReportImages } = require('./financePaymentCategoryChangeRoutes');

const STAFF_ROLES = ['admin', 'super_admin', 'accountant'];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_REPORT_ROWS = 5000;
const MAX_SINGLE_PAGE_ROWS = 12;
const CATEGORY_ORDER = ['School Fees', 'School Feeding', 'Transport', 'School Uniform', 'School Material'];

function validDate(value) {
  const date = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function formatReportPeriodDate(value) {
  const isoDate = value instanceof Date
    ? (Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10))
    : String(value || '').slice(0, 10);
  if (!validDate(isoDate)) return 'Date unavailable';
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}

function reportRows(report) {
  const rows = typeof report.paymentRows === 'string'
    ? JSON.parse(report.paymentRows)
    : report.paymentRows;
  return Array.isArray(rows) ? rows : [];
}

function reportFinanceSummary(report) {
  const value = typeof report.financeSummary === 'string'
    ? JSON.parse(report.financeSummary)
    : report.financeSummary;
  if (Array.isArray(value)) return { categories: value, totals: {}, academicYear: null };
  return {
    categories: Array.isArray(value?.categories) ? value.categories : [],
    totals: value?.totals || {},
    academicYear: value?.academicYear || null,
    parentName: value?.parentName || null,
    parentPhone: value?.parentPhone || null,
    parentEmail: value?.parentEmail || null,
  };
}

async function loadHistoryReportImages(report, appUrl, schoolLogoDirectory) {
  const images = await loadReportImages({
    logoUrl: report.logoUrl,
    reportSnapshot: { photoKey: report.photoKey },
  }, appUrl, schoolLogoDirectory);
  if (!images.schoolLogo && report.schoolCode === 'DEFAULT') {
    const defaultLogoPath = path.resolve(
      schoolLogoDirectory, '..', '..', '..', 'frontend', 'public', 'forever.jpg',
    );
    try {
      images.schoolLogo = await fs.readFile(defaultLogoPath);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return images;
}

function collectPdf(doc, report, appUrl, schoolLogoDirectory, qrCode) {
  return loadHistoryReportImages(report, appUrl, schoolLogoDirectory)
    .then(({ schoolLogo, studentPhoto }) => new Promise((resolve, reject) => {
      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('error', reject);
      doc.on('end', () => resolve(Buffer.concat(chunks)));

      const pageWidth = 595.28;
      const pageHeight = 841.89;
      const margin = 34;
      const contentWidth = pageWidth - margin * 2;
      const rows = reportRows(report);
      if (rows.length > MAX_SINGLE_PAGE_ROWS) {
        reject(new Error(`This one-page report supports up to ${MAX_SINGLE_PAGE_ROWS} records. Narrow the date range and try again.`));
        return;
      }
      const money = (value) => {
        const amount = Number(value);
        return Number.isFinite(amount)
          ? amount.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
          : '—';
      };
      const formatDate = (value) => {
        const date = new Date(value);
        return Number.isNaN(date.getTime())
          ? 'Date unavailable'
          : date.toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });
      };
      const formatRecordDate = (value) => {
        const date = new Date(value);
        return Number.isNaN(date.getTime())
          ? 'Date unavailable'
          : `${date.toLocaleDateString('en-GB')}\n${date.toLocaleTimeString('en-GB', {
            hour: '2-digit', minute: '2-digit',
          })}`;
      };
      const drawBand = (title, x, y, width, color = '#c8e5fa') => {
        doc.roundedRect(x, y, width, 15, 3).fill(color);
        doc.fillColor('#123d73').font('Helvetica-Bold').fontSize(7.2)
          .text(title.toUpperCase(), x + 8, y + 4, { width: width - 16, lineBreak: false });
      };
      const drawCell = (x, y, width, height, value, options = {}) => {
        doc.rect(x, y, width, height).fillAndStroke(options.fill || '#ffffff', '#d8e3ed');
        doc.fillColor(options.color || '#263445')
          .font(options.bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(options.fontSize || 6.2)
          .text(String(value ?? '—'), x + 4, options.top ? y + 3
            : y + Math.max(3, (height - (options.fontSize || 6.2)) / 2 - 1), {
            width: width - 8, height: height - 4, ellipsis: true,
            align: options.align || 'left',
          });
      };
      const amountCents = (row) => Math.round(Number(row.amount || 0) * 100);
      const paidRows = rows.filter((row) => row.status === 'paid');
      const paidCents = paidRows.reduce((sum, row) => sum + amountCents(row), 0);
      const statusCount = (status) => rows.filter((row) => row.status === status).length;

      doc.rect(0, 0, pageWidth, pageHeight).fill('#ffffff');
      doc.rect(0, 0, pageWidth, 5).fill('#16823b');
      doc.roundedRect(margin, 22, 54, 54, 8).fill('#eff6fb');
      if (schoolLogo) doc.image(schoolLogo, margin + 3, 25, { fit: [48, 48], align: 'center', valign: 'center' });
      else doc.fillColor('#175365').font('Helvetica-Bold').fontSize(14)
        .text(String(report.schoolName || 'S').slice(0, 2).toUpperCase(), margin, 42, { width: 54, align: 'center' });
      doc.fillColor('#123d73').font('Helvetica-Bold').fontSize(13)
        .text(report.schoolName || 'School', margin + 66, 25, { width: 250, height: 18, ellipsis: true });
      doc.fillColor('#475569').font('Helvetica').fontSize(6.5)
        .text(report.schoolAddress || 'School address not available', margin + 66, 46, { width: 255, height: 10, ellipsis: true })
        .text([report.schoolPhone, report.schoolEmail].filter(Boolean).join(' · ') || 'School contact not available',
          margin + 66, 58, { width: 255, height: 10, ellipsis: true });
      doc.roundedRect(365, 22, 196, 43, 6).fill('#123d73');
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(10.5)
        .text('PAYMENT HISTORY REPORT', 371, 31, { width: 184, align: 'center', lineBreak: false });
      doc.fontSize(6.2).text('OFFICIAL STUDENT PAYMENT RECORD', 371, 47, {
        width: 184, align: 'center', lineBreak: false,
      });
      doc.fillColor('#34465b').font('Helvetica-Bold').fontSize(6.3)
        .text(`Report No: ${report.reportCode}`, 365, 72, { width: 196, align: 'right', lineBreak: false })
        .font('Helvetica').text(`Generated On: ${formatDate(report.createdAt)}`, 365, 83, {
          width: 196, align: 'right', lineBreak: false,
        });

      drawBand('Student information', margin, 101, contentWidth);
      doc.roundedRect(margin, 119, contentWidth, 81, 4).fillAndStroke('#ffffff', '#d6e3ef');
      if (studentPhoto) doc.image(studentPhoto, margin + 8, 124, { fit: [62, 70], align: 'center', valign: 'center' });
      else {
        doc.roundedRect(margin + 8, 124, 62, 70, 4).fill('#e8f1f8');
        doc.fillColor('#175365').font('Helvetica-Bold').fontSize(18)
          .text(String(report.studentName || 'S').split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase(),
            margin + 8, 148, { width: 62, align: 'center' });
      }
      const leftFields = [
        ['Student Name', report.studentName],
        ['Admission No.', report.admissionNumber],
        ['Class', report.className],
        ['Parent Name', report.financeSummary?.parentName],
        ['Phone', report.financeSummary?.parentPhone],
        ['Email', report.financeSummary?.parentEmail],
      ];
      const rightFields = [
        ['Report Period', `${formatReportPeriodDate(report.startDate)} to ${formatReportPeriodDate(report.endDate)}`],
        ['Generated On', formatDate(report.createdAt)],
        ['Report No.', report.reportCode],
        ['Generated By', [report.requestedByName, report.requestedByRole].filter(Boolean).join(' · ')],
        ['Email Sent To', report.recipientEmail],
        ['School', report.schoolName],
      ];
      [leftFields, rightFields].forEach((fields, column) => fields.forEach(([label, value], index) => {
        const x = margin + 83 + column * 218;
        const y = 127 + index * 11;
        doc.fillColor('#475569').font('Helvetica').fontSize(6.1)
          .text(`${label}:`, x, y, { width: 64, lineBreak: false });
        doc.fillColor('#172b46').font(index === 0 && column === 0 ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(6.3).text(String(value || 'Not available in records'), x + 66, y, {
            width: 145, lineBreak: false, ellipsis: true,
          });
      }));

      drawBand('Payment history records', margin, 208, contentWidth);
      const tableX = margin;
      const tableY = 226;
      const headers = ['DATE & TIME', 'CATEGORY', 'AMOUNT\n(RWF)', 'PAYER / REFERENCE', 'PAYMENT METHOD', 'PROCESSED BY'];
      const widths = [71, 77, 66, 102, 91, contentWidth - 407];
      const headerHeight = 24;
      let x = tableX;
      headers.forEach((header, index) => {
        drawCell(x, tableY, widths[index], headerHeight, header, {
          fill: '#edf5fb', bold: true, fontSize: 6.1, align: 'center',
        });
        x += widths[index];
      });
      const rowHeight = rows.length ? Math.min(30, Math.max(20, Math.floor(258 / rows.length))) : 26;
      rows.forEach((row, rowIndex) => {
        const y = tableY + headerHeight + rowHeight * rowIndex;
        const channel = ({ web: 'Web · Mobile Money', ussd: 'USSD', manual: 'Manual' })[row.channel]
          || row.channel || 'Manual';
        const payerReference = [row.payerName, row.reference].filter(Boolean).join(' · ') || '—';
        const processedBy = [row.status, row.cancelledBy ? `Cancelled by ${row.cancelledBy}` : row.recordedBy]
          .filter(Boolean).join(' · ');
        const values = [
          formatRecordDate(row.paidAt), row.category, money(row.amount), payerReference,
          channel, processedBy,
        ];
        let cellX = tableX;
        values.forEach((value, index) => {
          drawCell(cellX, y, widths[index], rowHeight, value, {
            fill: rowIndex % 2 ? '#f8fbfe' : '#ffffff',
            bold: index === 2,
            color: row.status === 'paid' && index === 5 ? '#166534'
              : row.status === 'cancelled' && index === 5 ? '#b91c1c' : '#263445',
            fontSize: 6.2,
            top: index === 0,
            align: index === 2 ? 'right' : 'left',
          });
          cellX += widths[index];
        });
      });
      if (!rows.length) {
        drawCell(tableX, tableY + headerHeight, contentWidth, 25,
          'No payment records were found for this student during the selected period.',
          { color: '#64748b', align: 'center', fontSize: 7 });
      }

      const tableBottom = tableY + headerHeight + rowHeight * Math.max(rows.length, 1);
      const periodTotalY = tableBottom + 5;
      drawCell(margin, periodTotalY, contentWidth, 19,
        `TOTAL PAID DURING SELECTED PERIOD:  ${money(paidCents / 100)} RWF`,
        { fill: '#dceefb', color: '#123d73', bold: true, fontSize: 7.2, align: 'right' });

      const summaryY = periodTotalY + 25;
      const financeSnapshot = reportFinanceSummary(report);
      const hasFinanceSnapshot = financeSnapshot.categories.length > 0;
      drawBand(`Student payment summary · ${financeSnapshot.academicYear || 'finance settings'}`, margin, summaryY, contentWidth);
      const summaryTableY = summaryY + 18;
      const summaryByLabel = new Map(financeSnapshot.categories.map((item) => [item.label, item]));
      const summaryRows = CATEGORY_ORDER.map((category) => {
        const value = summaryByLabel.get(category);
        return value || {
          label: category,
          expected: hasFinanceSnapshot ? '0' : '—',
          paid: hasFinanceSnapshot ? '0' : '—',
          remaining: hasFinanceSnapshot ? '0' : '—',
          status: hasFinanceSnapshot ? 'Not configured' : 'Not recorded',
        };
      });
      const leftWidth = 345;
      const summaryWidths = [109, 92, 82, 82, contentWidth - 365];
      const summaryHeaders = ['CATEGORY', 'REQUIRED', 'PAID', 'REMAINING', 'STATUS'];
      let summaryX = margin;
      summaryHeaders.forEach((header, index) => {
        drawCell(summaryX, summaryTableY, summaryWidths[index], 17, header, {
          fill: '#edf5fb', bold: true, fontSize: 5.7, align: 'center',
        });
        summaryX += summaryWidths[index];
      });
      summaryRows.forEach((item, rowIndex) => {
        const values = [
          item.label, money(item.expected), money(item.paid), money(item.remaining), item.status,
        ];
        const y = summaryTableY + 17 + rowIndex * 16;
        let cellX = margin;
        values.forEach((value, column) => {
          drawCell(cellX, y, summaryWidths[column], 16, value, {
            fill: rowIndex % 2 ? '#f8fbfe' : '#ffffff',
            bold: column === 4,
            color: column === 4 && value === 'Paid' ? '#166534'
              : column === 4 && value === 'Outstanding' ? '#b91c1c' : '#263445',
            fontSize: 5.8,
            align: column === 0 ? 'left' : 'center',
          });
          cellX += summaryWidths[column];
        });
      });
      const totals = financeSnapshot.totals;
      const totalY = summaryTableY + 17 + summaryRows.length * 16;
      const totalValues = [
        'TOTAL',
        hasFinanceSnapshot ? money(totals.expected) : '—',
        hasFinanceSnapshot ? money(totals.paid) : '—',
        hasFinanceSnapshot ? money(totals.remaining) : '—',
        '—',
      ];
      let totalX = margin;
      totalValues.forEach((value, index) => {
        drawCell(totalX, totalY, summaryWidths[index], 18, value, {
          fill: '#dceefb', bold: true, fontSize: 6, align: index === 0 ? 'left' : 'center',
        });
        totalX += summaryWidths[index];
      });

      const statsX = margin + leftWidth + 14;
      const statsWidth = contentWidth - leftWidth - 14;
      doc.roundedRect(statsX, summaryTableY, statsWidth, 83, 4).fillAndStroke('#f7fafc', '#d6e3ef');
      doc.fillColor('#123d73').font('Helvetica-Bold').fontSize(7)
        .text('RECORD STATUS', statsX + 10, summaryTableY + 8);
      const stats = [
        ['Paid records', statusCount('paid'), '#166534'],
        ['Pending attempts', statusCount('pending'), '#a16207'],
        ['Cancelled records', statusCount('cancelled'), '#b91c1c'],
        ['Other attempts', rows.length - statusCount('paid') - statusCount('pending') - statusCount('cancelled'), '#475569'],
      ];
      stats.forEach(([label, count, color], index) => {
        const x = statsX + 9 + (index % 2) * 77;
        const y = summaryTableY + 25 + Math.floor(index / 2) * 25;
        doc.fillColor('#475569').font('Helvetica').fontSize(5.4)
          .text(label, x, y, { width: 70, lineBreak: false, ellipsis: true });
        doc.fillColor(color).font('Helvetica-Bold').fontSize(8)
          .text(String(count), x, y + 8, { width: 70, lineBreak: false });
      });

      const summaryBottomY = Math.max(totalY + 18, summaryTableY + 83);
      const footerY = Math.max(690, summaryBottomY + 14);
      doc.moveTo(margin, footerY).lineTo(pageWidth - margin, footerY).lineWidth(1).strokeColor('#cbd8e4').stroke();
      doc.fillColor('#123d73').font('Helvetica-Bold').fontSize(6.5)
        .text('REQUEST INFORMATION', margin, footerY + 9, { width: 350 });
      doc.fillColor('#475569').font('Helvetica').fontSize(6.2)
        .text(`Prepared by: ${report.requestedByName || 'Not recorded'} (${report.requestedByRole || 'staff'})`,
          margin, footerY + 23, { width: 360, lineBreak: false, ellipsis: true })
        .text(`Email recipient: ${report.recipientEmail || 'Not provided'}`,
          margin, footerY + 36, { width: 360, lineBreak: false, ellipsis: true,
        })
        .text(`Generated from the school finance system · ${formatDate(report.createdAt)}`,
          margin, footerY + 49, { width: 370, lineBreak: false, ellipsis: true });
      doc.image(qrCode, 486, footerY + 4, { fit: [42, 42] });
      doc.fillColor('#123d73').font('Helvetica-Bold').fontSize(5.5)
        .text('SCAN TO VERIFY', 473, footerY + 48, { width: 68, align: 'center', lineBreak: false });
      doc.fillColor('#475569').font('Helvetica').fontSize(5.2)
        .text(`Code: ${report.reportCode || '—'}`, 457, footerY + 57, { width: 100, align: 'center', lineBreak: false });
      doc.moveTo(0, 817).lineTo(pageWidth, 817).lineWidth(3).strokeColor('#16823b').stroke();
      doc.rect(0, 820, pageWidth, 21).fill('#123d73');
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(5.5)
        .text(report.schoolName || 'School finance system', margin, 827, { width: 220, lineBreak: false })
        .font('Helvetica').text('Computer-generated payment history · © FKAMS', 270, 827, {
          width: 257, align: 'right', lineBreak: false,
        });
      doc.end();
    }));
}

async function buildPaymentHistoryPdf(report, appUrl, schoolLogoDirectory) {
  const rows = reportRows(report);
  if (rows.length > MAX_SINGLE_PAGE_ROWS) {
    throw new Error(`This one-page report supports up to ${MAX_SINGLE_PAGE_ROWS} records. Narrow the date range and try again.`);
  }
  const qrCode = await QRCode.toBuffer(String(report.reportCode || 'PAYMENT-HISTORY'), {
    width: 120, margin: 1, errorCorrectionLevel: 'M',
  });
  const doc = new PDFDocument({
    size: 'A4', layout: 'portrait', margins: 0,
    info: { Title: `Payment history ${report.reportCode}` },
  });
  return collectPdf(doc, report, appUrl, schoolLogoDirectory, qrCode);
}

function createFinancePaymentHistoryRouter({
  pool,
  requireAuth,
  authorize,
  getEffectiveSchoolId,
  isPlatformAdminRole,
  sendPermissionEmail,
  publicAppUrl,
  schoolLogoDirectory,
}) {
  const router = express.Router();
  const appUrl = String(publicAppUrl || '').replace(/\/+$/, '');
  router.use(requireAuth);

  function schoolFor(req, res) {
    const schoolId = getEffectiveSchoolId(req.user);
    if (!isPlatformAdminRole(req.user.role) && !schoolId) {
      res.status(403).json({ error: 'Your account must be assigned to a school.' });
      return undefined;
    }
    return schoolId;
  }

  function accessFilter(req, schoolId, reportAlias = 'report') {
    if (req.user.role === 'parent') {
      return {
        sql: `EXISTS (
          SELECT 1 FROM parent_students link
          WHERE link.parent_id = ? AND link.student_id = ${reportAlias}.student_id
            AND link.school_id = ${reportAlias}.school_id
        )${schoolId ? ` AND ${reportAlias}.school_id = ?` : ''}`,
        values: schoolId ? [req.user.sub, schoolId] : [req.user.sub],
      };
    }
    return schoolId
      ? { sql: `${reportAlias}.school_id = ?`, values: [schoolId] }
      : { sql: '', values: [] };
  }

  async function selectReport(req, reportId, schoolId) {
    const filter = accessFilter(req, schoolId);
    const values = [reportId, ...filter.values];
    const [rows] = await pool.query(`
      SELECT report.id, report.report_code AS "reportCode",
        report.school_id AS "schoolId", report.student_id AS "studentId",
        report.requested_by AS "requestedBy",
        report.requested_by_role AS "requestedByRole",
        report.recipient_email AS "recipientEmail",
        report.start_date AS "startDate", report.end_date AS "endDate",
        report.payment_rows AS "paymentRows", report.finance_summary AS "financeSummary",
        report.total_paid::text AS "totalPaid",
        report.email_sent_at AS "emailSentAt", report.email_error AS "emailError",
        report.created_at AS "createdAt",
        student.full_name AS "studentName",
        student.admission_number AS "admissionNumber",
        student.class_name AS "className",
        COALESCE(NULLIF(student.photo_key, ''), student_user.photo_key) AS "photoKey",
        school.school_name AS "schoolName", school.school_code AS "schoolCode",
        school.logo_url AS "logoUrl",
        school.phone AS "schoolPhone", school.email AS "schoolEmail",
        school.address AS "schoolAddress", actor.full_name AS "requestedByName"
      FROM finance_payment_history_reports report
      JOIN students student ON student.id = report.student_id
      LEFT JOIN users student_user ON student_user.id = student.user_id
      JOIN schools school ON school.id = report.school_id
      JOIN users actor ON actor.id = report.requested_by
      WHERE report.id = ? ${filter.sql ? `AND ${filter.sql}` : ''}
      LIMIT 1`, values);
    const report = rows[0] || null;
    if (report) {
      const financeSnapshot = reportFinanceSummary(report);
      report.financeSummary = financeSnapshot;
    }
    return report;
  }

  router.get('/students', authorize(...STAFF_ROLES, 'parent'), async (req, res) => {
    const schoolId = schoolFor(req, res);
    if (!schoolId && !isPlatformAdminRole(req.user.role)) return;
    const search = String(req.query.search || '').trim().slice(0, 100);
    const values = [];
    const conditions = ['TRUE'];
    let parentJoin = '';
    if (req.user.role === 'parent') {
      parentJoin = 'JOIN parent_students link ON link.student_id = student.id AND link.parent_id = ? AND link.school_id = student.school_id';
      values.push(req.user.sub);
      if (schoolId) {
        conditions.push('student.school_id = ?');
        values.push(schoolId);
      }
    } else if (schoolId) {
      conditions.push('student.school_id = ?');
      values.push(schoolId);
    }
    if (search) {
      conditions.push('(student.full_name ILIKE ? OR student.admission_number ILIKE ?)');
      values.push(`%${search}%`, `%${search}%`);
    }
    const parentUserJoin = req.user.role === 'parent'
      ? 'LEFT JOIN users parent ON parent.id = link.parent_id AND parent.role = \'parent\''
      : `LEFT JOIN users parent ON parent.id = (
          SELECT parent_link.parent_id FROM parent_students parent_link
          WHERE parent_link.student_id = student.id
          ORDER BY parent_link.parent_id LIMIT 1
        ) AND parent.role = 'parent'`;
    const [students] = await pool.query(`
      SELECT DISTINCT student.id, student.full_name AS "fullName",
        student.admission_number AS "admissionNumber", student.class_name AS "className",
        student.school_id AS "schoolId", school.school_name AS "schoolName",
        COALESCE(NULLIF(student.photo_key, ''), student_user.photo_key) AS "photoKey",
        parent.email AS "parentEmail"
      FROM students student
      JOIN schools school ON school.id = student.school_id
      ${parentJoin}
      LEFT JOIN users student_user ON student_user.id = student.user_id
      ${parentUserJoin}
      WHERE ${conditions.join(' AND ')}
      ORDER BY student.full_name, student.id
      LIMIT 100`, values);
    return res.json({ students });
  });

  router.get('/reports', authorize(...STAFF_ROLES, 'parent'), async (req, res) => {
    const schoolId = schoolFor(req, res);
    if (!schoolId && !isPlatformAdminRole(req.user.role)) return;
    const filter = accessFilter(req, schoolId);
    const values = filter.values;
    const [countRows] = await pool.query(`
      SELECT COUNT(*)::INTEGER AS total
      FROM finance_payment_history_reports report
      ${filter.sql ? `WHERE ${filter.sql}` : ''}`, values);
    const pageSize = 100;
    const pageValue = Number(req.query.page);
    const total = Number(countRows[0]?.total || 0);
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    const page = Number.isSafeInteger(pageValue) && pageValue > 0
      ? Math.min(pageValue, pageCount)
      : 1;
    const [reports] = await pool.query(`
      SELECT report.id, report.report_code AS "reportCode",
        report.school_id AS "schoolId", report.student_id AS "studentId",
        report.recipient_email AS "recipientEmail",
        report.start_date AS "startDate", report.end_date AS "endDate",
        report.total_paid::text AS "totalPaid",
        report.payment_rows AS "paymentRows",
        report.email_sent_at AS "emailSentAt", report.email_error AS "emailError",
        report.created_at AS "createdAt",
        student.full_name AS "studentName",
        student.admission_number AS "admissionNumber",
        school.school_name AS "schoolName", actor.full_name AS "requestedByName",
        actor.role AS "requestedByRole",
        (SELECT COUNT(*) FROM finance_payment_history_report_shares share
         WHERE share.report_id = report.id) AS "shareCount"
      FROM finance_payment_history_reports report
      JOIN students student ON student.id = report.student_id
      JOIN schools school ON school.id = report.school_id
      JOIN users actor ON actor.id = report.requested_by
      ${filter.sql ? `WHERE ${filter.sql}` : ''}
      ORDER BY report.created_at DESC, report.id DESC
      LIMIT ${pageSize} OFFSET ?`, [...values, (page - 1) * pageSize]);
    return res.json({ reports, total, page, pageSize });
  });

  router.post('/reports', authorize(...STAFF_ROLES, 'parent'), async (req, res) => {
    const schoolId = schoolFor(req, res);
    if (!schoolId && !isPlatformAdminRole(req.user.role)) return;
    const studentId = Number(req.body?.studentId);
    const startDate = String(req.body?.startDate || '');
    const endDate = String(req.body?.endDate || '');
    const recipientEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!Number.isSafeInteger(studentId) || studentId <= 0 || !validDate(startDate)
      || !validDate(endDate) || endDate < startDate
      || (recipientEmail && !EMAIL_PATTERN.test(recipientEmail))) {
      return res.status(400).json({ error: 'Choose a student, a valid optional email, and a valid start/end date range.' });
    }
    const studentValues = [studentId];
    let studentScope = '';
    if (req.user.role === 'parent') {
      studentScope = `AND EXISTS (
        SELECT 1 FROM parent_students link
        WHERE link.parent_id = ? AND link.student_id = student.id
          AND link.school_id = student.school_id
      )`;
      studentValues.push(req.user.sub);
      if (schoolId) {
        studentScope += ' AND student.school_id = ?';
        studentValues.push(schoolId);
      }
    } else if (schoolId) {
      studentScope = 'AND student.school_id = ?';
      studentValues.push(schoolId);
    }
    const [[student]] = await pool.query(`
      SELECT student.id, student.school_id AS "schoolId"
      FROM students student
      WHERE student.id = ? ${studentScope}
      LIMIT 1`, studentValues);
    if (!student) return res.status(404).json({ error: 'Student was not found in your school or linked parent account.' });

    const [paymentRows] = await pool.query(`
      WITH finance_payments AS (
        SELECT 'School Fees' AS category, payment.amount, payment.reference,
          payment.paid_at AS "paidAt", student.id AS "studentId",
          student.school_id AS "schoolId", 'fees' AS "paymentTable",
          payment.id::TEXT AS "paymentId"
        FROM fees payment
        JOIN students student ON student.id = payment.student_id
        WHERE student.id = ? AND student.school_id = ?
          AND payment.paid_at >= ?::date
          AND payment.paid_at < (?::date + INTERVAL '1 day')
        UNION ALL
        SELECT 'School Feeding', payment.amount, payment.reference,
          payment.paid_at, payment.student_id, payment.school_id,
          'feeding_finance_payments', payment.id::TEXT
        FROM feeding_finance_payments payment
        WHERE payment.student_id = ? AND payment.school_id = ?
          AND payment.paid_at >= ?::date
          AND payment.paid_at < (?::date + INTERVAL '1 day')
        UNION ALL
        SELECT 'Transport', payment.amount, payment.reference,
          payment.paid_at, payment.student_id, payment.school_id,
          'transport_finance_payments', payment.id::TEXT
        FROM transport_finance_payments payment
        WHERE payment.student_id = ? AND payment.school_id = ?
          AND payment.paid_at >= ?::date
          AND payment.paid_at < (?::date + INTERVAL '1 day')
        UNION ALL
        SELECT 'School Uniform', payment.amount, payment.reference,
          payment.paid_at, payment.student_id, payment.school_id,
          'uniform_finance_payments', payment.id::TEXT
        FROM uniform_finance_payments payment
        WHERE payment.student_id = ? AND payment.school_id = ?
          AND payment.paid_at >= ?::date
          AND payment.paid_at < (?::date + INTERVAL '1 day')
        UNION ALL
        SELECT 'School Material', payment.amount, payment.reference,
          payment.paid_at, payment.student_id, payment.school_id,
          'material_finance_payments', payment.id::TEXT
        FROM material_finance_payments payment
        WHERE payment.student_id = ? AND payment.school_id = ?
          AND payment.paid_at >= ?::date
          AND payment.paid_at < (?::date + INTERVAL '1 day')
      ),
      recorded_payments AS (
        SELECT payment.category, payment.amount, payment.reference,
          payment."paidAt", payment."paymentTable", payment."paymentId",
          COALESCE(event.channel, 'manual') AS channel,
          COALESCE(event.actor_name, 'School finance') AS "recordedBy",
          payer.full_name AS "payerName", payer.phone AS "payerPhone",
          'paid' AS status, NULL::TEXT AS "cancelledBy"
        FROM finance_payments payment
        LEFT JOIN LATERAL (
          SELECT audit.channel, audit.actor_name, audit.event_type
          FROM platform_finance_payment_events audit
          WHERE audit.payment_table = payment."paymentTable"
            AND audit.payment_id = payment."paymentId"
          ORDER BY audit.occurred_at DESC, audit.id DESC LIMIT 1
        ) event ON TRUE
        LEFT JOIN LATERAL (
          SELECT parent.full_name, mobile.phone_number AS phone
          FROM mobile_payment_transactions mobile
          LEFT JOIN users parent ON parent.id = mobile.parent_id
          WHERE payment.reference LIKE 'AT-%'
            AND mobile.id::TEXT = SUBSTRING(payment.reference FROM 4)
          LIMIT 1
        ) payer ON TRUE
        WHERE event.event_type IS DISTINCT FROM 'cancelled'
      ),
      attempts AS (
        SELECT CASE attempt.category
            WHEN 'school-fees' THEN 'School Fees'
            WHEN 'school-feeding' THEN 'School Feeding'
            WHEN 'transport' THEN 'Transport'
            WHEN 'school-uniform' THEN 'School Uniform'
            WHEN 'school-material' THEN 'School Material'
          END AS category,
          attempt.amount, attempt.payment_reference AS reference,
          COALESCE(attempt.completed_at, attempt.initiated_at) AS "paidAt",
          'mobile_payment_transactions' AS "paymentTable",
          attempt.id::TEXT AS "paymentId", attempt.channel,
          'Mobile payment provider' AS "recordedBy",
          payer.full_name AS "payerName", attempt.phone_number AS "payerPhone",
          attempt.status, NULL::TEXT AS "cancelledBy"
        FROM mobile_payment_transactions attempt
        LEFT JOIN users payer ON payer.id = attempt.parent_id
        WHERE attempt.student_id = ? AND attempt.school_id = ?
          AND attempt.status <> 'successful'
          AND COALESCE(attempt.completed_at, attempt.initiated_at) >= ?::date
          AND COALESCE(attempt.completed_at, attempt.initiated_at) < (?::date + INTERVAL '1 day')
      ),
      cancellations AS (
        SELECT CASE event.category
            WHEN 'school-fees' THEN 'School Fees'
            WHEN 'school-feeding' THEN 'School Feeding'
            WHEN 'transport' THEN 'Transport'
            WHEN 'school-uniform' THEN 'School Uniform'
            WHEN 'school-material' THEN 'School Material'
          END AS category,
          event.amount, event.reference, event.occurred_at AS "paidAt",
          event.payment_table AS "paymentTable", event.payment_id AS "paymentId",
          event.channel, event.actor_name AS "recordedBy",
          NULL::TEXT AS "payerName", NULL::TEXT AS "payerPhone",
          'cancelled' AS status, event.actor_name AS "cancelledBy"
        FROM platform_finance_payment_events event
        WHERE event.student_id = ? AND event.school_id = ?
          AND event.event_type = 'cancelled'
          AND event.payment_table IN (
            'fees', 'feeding_finance_payments', 'transport_finance_payments',
            'uniform_finance_payments', 'material_finance_payments'
          )
          AND event.occurred_at >= ?::date
          AND event.occurred_at < (?::date + INTERVAL '1 day')
      )
      SELECT category, amount::text AS amount, reference, "paidAt",
        channel, status, "recordedBy", "payerName", "payerPhone", "cancelledBy"
      FROM (
        SELECT * FROM recorded_payments
        UNION ALL
        SELECT * FROM attempts
        UNION ALL
        SELECT * FROM cancellations
      ) history
      ORDER BY "paidAt" DESC
      LIMIT ${MAX_REPORT_ROWS + 1}`,
    [
      studentId, student.schoolId, startDate, endDate,
      studentId, student.schoolId, startDate, endDate,
      studentId, student.schoolId, startDate, endDate,
      studentId, student.schoolId, startDate, endDate,
      studentId, student.schoolId, startDate, endDate,
      studentId, student.schoolId, startDate, endDate,
      studentId, student.schoolId, startDate, endDate,
    ]);
    if (paymentRows.length > MAX_REPORT_ROWS) {
      return res.status(400).json({ error: 'This date range contains too many payment records. Narrow the date range and try again.' });
    }
    if (paymentRows.length > MAX_SINGLE_PAGE_ROWS) {
      return res.status(400).json({
        error: `This one-page report supports up to ${MAX_SINGLE_PAGE_ROWS} records. Narrow the date range and try again.`,
      });
    }

    const financeSnapshot = await createReportSnapshot(pool, studentId, student.schoolId);
    const totalPaidCents = paymentRows
      .filter((payment) => payment.status === 'paid')
      .reduce((total, payment) => total + Math.round(Number(payment.amount || 0) * 100), 0);
    const totalPaid = (totalPaidCents / 100).toFixed(2);
    const reportCode = `PH-${require('node:crypto').randomBytes(12).toString('hex').toUpperCase()}`;
    const [created] = await pool.query(`
      INSERT INTO finance_payment_history_reports (
        report_code, school_id, student_id, requested_by, requested_by_role,
        recipient_email, start_date, end_date, payment_rows, finance_summary, total_paid
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?)`,
    [
      reportCode, student.schoolId, studentId, req.user.sub, req.user.role,
      recipientEmail || null, startDate, endDate, JSON.stringify(paymentRows),
      JSON.stringify({
        academicYear: financeSnapshot.academicYear,
        categories: financeSnapshot.financeSummary,
        totals: financeSnapshot.totals,
        parentName: financeSnapshot.parentName,
        parentPhone: financeSnapshot.profileParentPhone,
        parentEmail: financeSnapshot.profileParentEmail,
      }),
      totalPaid,
    ]);
    const report = await selectReport(req, created.insertId, schoolId);
    const pdf = await buildPaymentHistoryPdf(report, appUrl, schoolLogoDirectory);
    let sent = false;
    let deliveryError = '';
    if (recipientEmail) {
      try {
        sent = Boolean(await sendPermissionEmail({
          to: recipientEmail,
          subject: `Payment history · ${report.reportCode}`,
          text: `Payment history for ${report.studentName}, ${startDate} to ${endDate}.`,
          html: `<p>Attached is the payment history for ${report.studentName} from ${startDate} to ${endDate}.</p>`,
          attachments: [{ filename: `${report.reportCode}.pdf`, content: pdf, contentType: 'application/pdf' }],
          schoolName: report.schoolName,
        }));
        if (!sent) deliveryError = 'The report was saved, but the email service did not send the message.';
      } catch (error) {
        deliveryError = `The report was saved, but email delivery failed: ${error.message}`;
      }
    }
    await pool.query(`
      UPDATE finance_payment_history_reports
      SET email_sent_at = CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE NULL END,
        email_error = ?
      WHERE id = ? AND school_id = ?`,
    [sent, deliveryError || null, created.insertId, report.schoolId]);
    return res.status(201).json({
      report: { id: created.insertId, reportCode, recipientEmail, sent },
      message: sent ? 'Payment history was created and emailed.'
        : deliveryError || 'Payment history was saved. No email was sent because no recipient was provided.',
    });
  });

  router.get('/reports/:reportId', authorize(...STAFF_ROLES, 'parent'), async (req, res) => {
    const schoolId = schoolFor(req, res);
    if (!schoolId && !isPlatformAdminRole(req.user.role)) return;
    const reportId = Number(req.params.reportId);
    if (!Number.isSafeInteger(reportId) || reportId <= 0) return res.status(400).json({ error: 'Choose a valid payment history report.' });
    const report = await selectReport(req, reportId, schoolId);
    if (!report) return res.status(404).json({ error: 'Payment history report not found.' });
    const [shares] = await pool.query(`
      SELECT share.recipient_email AS "recipientEmail",
        share.created_at AS "sharedAt", actor.full_name AS "sharedByName"
      FROM finance_payment_history_report_shares share
      JOIN users actor ON actor.id = share.shared_by
      WHERE share.report_id = ? AND share.school_id = ?
      ORDER BY share.created_at DESC`, [reportId, report.schoolId]);
    return res.json({ report: { ...report, paymentRows: reportRows(report) }, shares });
  });

  router.get('/reports/:reportId/pdf', authorize(...STAFF_ROLES, 'parent'), async (req, res) => {
    const schoolId = schoolFor(req, res);
    if (!schoolId && !isPlatformAdminRole(req.user.role)) return;
    const reportId = Number(req.params.reportId);
    if (!Number.isSafeInteger(reportId) || reportId <= 0) return res.status(400).json({ error: 'Choose a valid payment history report.' });
    const report = await selectReport(req, reportId, schoolId);
    if (!report) return res.status(404).json({ error: 'Payment history report not found.' });
    if (reportRows(report).length > MAX_SINGLE_PAGE_ROWS) {
      return res.status(422).json({
        error: `This saved report has more than ${MAX_SINGLE_PAGE_ROWS} records and cannot fit on one page. Create a new report with a shorter date range.`,
      });
    }
    const pdf = await buildPaymentHistoryPdf(report, appUrl, schoolLogoDirectory);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download === 'true' ? 'attachment' : 'inline'}; filename="${report.reportCode}.pdf"`);
    return res.send(pdf);
  });

  router.post('/reports/:reportId/share', authorize(...STAFF_ROLES, 'parent'), async (req, res) => {
    const schoolId = schoolFor(req, res);
    if (!schoolId && !isPlatformAdminRole(req.user.role)) return;
    const reportId = Number(req.params.reportId);
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!Number.isSafeInteger(reportId) || reportId <= 0 || !EMAIL_PATTERN.test(email)) {
      return res.status(400).json({ error: 'Choose a valid report and email address.' });
    }
    const report = await selectReport(req, reportId, schoolId);
    if (!report) return res.status(404).json({ error: 'Payment history report not found.' });
    if (reportRows(report).length > MAX_SINGLE_PAGE_ROWS) {
      return res.status(422).json({
        error: `This saved report has more than ${MAX_SINGLE_PAGE_ROWS} records and cannot fit on one page. Create a new report with a shorter date range.`,
      });
    }
    const pdf = await buildPaymentHistoryPdf(report, appUrl, schoolLogoDirectory);
    let sent = false;
    try {
      sent = Boolean(await sendPermissionEmail({
        to: email,
        subject: `Payment history · ${report.reportCode}`,
        text: `Payment history for ${report.studentName}, ${report.startDate} to ${report.endDate}.`,
        html: `<p>Attached is the payment history for ${report.studentName} from ${report.startDate} to ${report.endDate}.</p>`,
        attachments: [{ filename: `${report.reportCode}.pdf`, content: pdf, contentType: 'application/pdf' }],
        schoolName: report.schoolName,
      }));
    } catch (error) {
      return res.status(502).json({ error: `Email delivery failed: ${error.message}` });
    }
    if (!sent) return res.status(503).json({ error: 'The email service did not send the report.' });
    await pool.query(`
      INSERT INTO finance_payment_history_report_shares
        (report_id, school_id, shared_by, recipient_email)
      VALUES (?, ?, ?, ?)`, [reportId, report.schoolId, req.user.sub, email]);
    return res.json({ message: 'Payment history was shared by email.', recipientEmail: email });
  });

  return router;
}

module.exports = {
  createFinancePaymentHistoryRouter,
  buildPaymentHistoryPdf,
  formatReportPeriodDate,
  validDate,
};
