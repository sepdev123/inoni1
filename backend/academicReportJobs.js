const crypto = require('node:crypto');
const { Queue, Worker } = require('bullmq');
const IORedis = require('ioredis');
const puppeteer = require('puppeteer');
const QRCode = require('qrcode');
const { PutObjectCommand } = require('@aws-sdk/client-s3');
const { createS3Client } = require('./gradingRoutes');
const { runWithSchoolContext } = require('./schoolContext');
const { TERM_LABELS } = require('./gradingRoutes');
const { buildSubjectReportRows } = require('./gradingLogic');

const QUEUE_NAME = 'academic-report-cards';

function createAcademicReportJobs(pool) {
    const bucket = process.env.REPORTS_S3_BUCKET;
    const redisUrl = process.env.REDIS_URL;
    const s3 = createS3Client();
    const qrSecret = process.env.REPORT_QR_SECRET;
    const validQrSecret = qrSecret && qrSecret.length >= 32 && !/^replace-|^your-/i.test(qrSecret);
    const validS3Endpoint = process.env.REPORTS_S3_ENDPOINT
        && !/your-s3-compatible-endpoint/i.test(process.env.REPORTS_S3_ENDPOINT);
    if (!redisUrl || !bucket || !s3 || !validQrSecret || !validS3Endpoint || !process.env.REPORT_VERIFY_BASE_URL) {
        console.warn('[FKAMS academic reports] PDF queue is disabled; configure REDIS_URL, REPORTS_S3_BUCKET, REPORTS_S3_ENDPOINT, REPORT_QR_SECRET, and REPORT_VERIFY_BASE_URL.');
        return { queue: null, worker: null, close: async () => {} };
    }

    const queueConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
    const workerConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
    const queue = new Queue(QUEUE_NAME, { connection: queueConnection });
    const worker = new Worker(QUEUE_NAME, async (job) => {
        return runWithSchoolContext({ schoolId: job.data.schoolId, authenticated: true }, () => generateClassReports({
            pool, s3, bucket, qrSecret, jobData: job.data,
        }));
    }, { connection: workerConnection, concurrency: Number(process.env.REPORT_WORKER_CONCURRENCY || 2) });

    worker.on('failed', (job, error) => {
        console.error(`[FKAMS academic reports] Job ${job?.id || 'unknown'} failed: ${error.message}`);
    });
    worker.on('error', (error) => {
        console.error(`[FKAMS academic reports] Worker error: ${error.message}`);
    });

    return {
        queue,
        worker,
        close: async () => {
            await worker.close();
            await queue.close();
            await queueConnection.quit();
            await workerConnection.quit();
        },
    };
}

async function generateClassReports({ pool, s3, bucket, qrSecret, jobData }) {
    const { schoolId, classId, academicYearId, term } = jobData;
    if (!Number.isSafeInteger(Number(schoolId)) || !Number.isSafeInteger(Number(classId))
        || !Number.isSafeInteger(Number(academicYearId)) || (term !== 'ANNUAL' && !TERM_LABELS[term])) {
        throw new Error('Report job has an invalid school, class, academic year, or term.');
    }
    const resultTable = term === 'ANNUAL' ? 'annual_results' : 'term_results';
    const [contextRows] = await pool.query(`SELECT c.id AS classId, c.name AS className, ay.name AS academicYear,
            sch.school_name AS schoolName, sch.logo_url AS logoUrl,
            sch.report_accent_color AS accentColor, sch.registration_number AS registrationNumber,
            sch.address, sch.phone, sch.email, sch.province, sch.district, sch.sector
        FROM classes c
        JOIN academic_years ay ON ay.id = ? AND ay.school_id = c.school_id
        JOIN schools sch ON sch.id = c.school_id
        WHERE c.id = ? AND c.school_id = ? AND ay.name = c.academic_year`,
    [academicYearId, classId, schoolId]);
    if (!contextRows[0]) throw new Error('Report class, school, or academic year is unavailable.');
    const context = contextRows[0];
    const resultTermClause = term === 'ANNUAL' ? '' : 'AND r.term = ?';
    const values = term === 'ANNUAL'
        ? [schoolId, classId, academicYearId]
        : [schoolId, classId, academicYearId, term];
    const resultColumns = term === 'ANNUAL'
        ? 'r.annual_average AS resultAverage, r.annual_rank AS resultRank, r.outcome, r.created_at AS processedAt'
        : 'r.average AS resultAverage, r.rank AS resultRank, r.total_marks AS totalMarks, r.approved_by AS approvedBy, r.approved_at AS approvedAt';
    const [students] = await pool.query(`SELECT s.id, s.full_name AS fullName, s.admission_number AS admissionNumber,
            COALESCE(NULLIF(s.photo_key, ''), NULLIF(su.photo_key, '')) AS photoKey,
            ${resultColumns}
        FROM ${resultTable} r
        JOIN students s ON s.id = r.student_id AND s.school_id = r.school_id
        LEFT JOIN users su ON su.id = s.user_id AND su.school_id = s.school_id
        WHERE r.school_id = ? AND r.class_id = ? AND r.academic_year_id = ?
          ${term === 'ANNUAL' ? '' : `AND r.status = 'ACTIVE' ${resultTermClause}`}
        ORDER BY s.full_name`, values);
    if (!students.length) throw new Error('No approved student results were found to generate.');

    const resultAverageColumn = term === 'ANNUAL' ? 'annual_average' : 'average';
    const resultTermFilter = term === 'ANNUAL' ? '' : 'AND term = ?';
    const summaryValues = term === 'ANNUAL'
        ? [schoolId, classId, academicYearId]
        : [schoolId, classId, academicYearId, term];
    const [[classSummary]] = await pool.query(`SELECT AVG(${resultAverageColumn}) AS classAverage, COUNT(*) AS classSize
        FROM ${resultTable}
        WHERE school_id = ? AND class_id = ? AND academic_year_id = ? ${resultTermFilter}`,
    summaryValues);

    const browser = await puppeteer.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });
    try {
        for (const student of students) {
            const reportData = await loadStudentReportData(pool, { schoolId, classId, academicYearId, student, term });
            reportData.classSummary = {
                classAverage: Number(classSummary.classAverage),
                classSize: Number(classSummary.classSize),
            };
            if (term !== 'ANNUAL' && student.approvedBy) {
                const [[approver]] = await pool.query(`SELECT full_name AS approvedByName
                    FROM users WHERE id = ? AND school_id = ?`, [student.approvedBy, schoolId]);
                reportData.approvedByName = approver?.approvedByName || null;
            }
            const hash = crypto.createHmac('sha256', qrSecret)
                .update(`${schoolId}:${student.id}:${academicYearId}:${term}`)
                .digest('hex');
            const verifyBase = String(process.env.REPORT_VERIFY_BASE_URL || '').replace(/\/+$/, '');
            const verifyUrl = `${verifyBase}/api/grading/verify/${hash}`;
            const qrDataUrl = await QRCode.toDataURL(verifyUrl, { errorCorrectionLevel: 'Q', margin: 1, width: 140 });
            const page = await browser.newPage();
            await page.setContent(buildReportHtml({ context, student, reportData, term, verifyUrl, qrDataUrl }), { waitUntil: 'networkidle0' });
            const pdf = await page.pdf({ format: 'A4', printBackground: true, margin: { top: '14mm', right: '12mm', bottom: '14mm', left: '12mm' } });
            await page.close();

            const objectKey = `schools/${schoolId}/years/${academicYearId}/reports/${student.id}-${term.toLowerCase()}.pdf`;
            await s3.send(new PutObjectCommand({
                Bucket: bucket,
                Key: objectKey,
                Body: pdf,
                ContentType: 'application/pdf',
                ServerSideEncryption: process.env.REPORTS_S3_ENCRYPTION || undefined,
                Metadata: { schoolid: String(schoolId), studentid: String(student.id), term, verificationhash: hash },
            }));
            await pool.query(`INSERT INTO academic_report_cards
                    (school_id, student_id, class_id, academic_year_id, term, object_key, verification_hash, generated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT (school_id, student_id, academic_year_id, term)
                DO UPDATE SET object_key = EXCLUDED.object_key,
                    verification_hash = EXCLUDED.verification_hash, generated_at = CURRENT_TIMESTAMP`,
            [schoolId, student.id, classId, academicYearId, term, objectKey, hash]);
        }
    } finally {
        await browser.close();
    }
    return { generated: students.length, schoolId, classId, academicYearId, term };
}

async function loadStudentReportData(pool, { schoolId, classId, academicYearId, student, term }) {
    const [terms] = await pool.query(`SELECT term, average, rank, total_marks AS totalMarks
        FROM term_results WHERE school_id = ? AND student_id = ? AND class_id = ?
          AND academic_year_id = ? AND status = 'ACTIVE' ORDER BY term`,
    [schoolId, student.id, classId, academicYearId]);
    const [[annual]] = await pool.query(`SELECT term1_avg AS term1Average, term2_avg AS term2Average,
            term3_avg AS term3Average, annual_average AS annualAverage,
            annual_rank AS annualRank, outcome, created_at AS processedAt
        FROM annual_results WHERE school_id = ? AND student_id = ? AND class_id = ? AND academic_year_id = ?`,
    [schoolId, student.id, classId, academicYearId]);
    const [assessmentRows] = await pool.query(`SELECT sub.id AS subjectId, sub.name AS subject,
            sub.coefficient AS coefficient, a.term, a.type AS assessmentType,
            a.max_marks AS maxMarks, a.weight_percentage AS weightPercentage,
            sm.marks_obtained AS marksObtained
        FROM assessments a
        JOIN subjects sub ON sub.id = a.subject_id AND sub.school_id = a.school_id
        JOIN student_marks sm ON sm.assessment_id = a.id AND sm.student_id = ? AND sm.school_id = a.school_id
        JOIN term_results tr ON tr.school_id = a.school_id AND tr.class_id = a.class_id
            AND tr.academic_year_id = a.academic_year_id AND tr.term = a.term
            AND tr.student_id = sm.student_id AND tr.status = 'ACTIVE'
        WHERE a.school_id = ? AND a.class_id = ? AND a.academic_year_id = ?
        ORDER BY sub.name, a.term, a.type, a.id`, [student.id, schoolId, classId, academicYearId]);
    return {
        terms,
        annual: annual || null,
        subjects: buildSubjectReportRows(assessmentRows),
        resultAverage: Number(student.resultAverage),
        resultRank: Number(student.resultRank),
        totalMarks: student.totalMarks == null ? null : Number(student.totalMarks),
        outcome: student.outcome || null,
        approvedAt: student.approvedAt || annual?.processedAt || null,
    };
}

function buildReportHtml({ context, student, reportData, term, verifyUrl, qrDataUrl }) {
    const accent = /^#[0-9a-f]{6}$/i.test(context.accentColor || '') ? context.accentColor : '#0758ad';
    const gold = '#f2c94c';
    const title = term === 'ANNUAL' ? 'ANNUAL REPORT CARD' : `${TERM_LABELS[term] || term} REPORT CARD`;
    const termNames = ['TERM_1', 'TERM_2', 'TERM_3'];
    const terms = termNames.map((termName) => {
        const result = reportData.terms.find((row) => row.term === termName);
        return `<div class="term"><span>${escapeHtml(TERM_LABELS[termName])}</span><b>${formatPercent(result?.average)}</b></div>`;
    }).join('');
    const selectedSubjects = reportData.subjects.filter((subject) => term === 'ANNUAL' || subject.term === term);
    const matrix = buildTermMatrix(selectedSubjects);
    const annualMatrix = buildAnnualMatrix(reportData.subjects, termNames);
    const annualTerms = termNames.map((termName, index) => buildAnnualTermCard({
        termName,
        subjects: reportData.subjects.filter((subject) => subject.term === termName),
        result: reportData.terms.find((row) => row.term === termName),
        cardColor: ['#0b67c2', '#138c48', '#7145c7'][index],
    })).join('');
    const annualRows = getAnnualSubjectRows(reportData.subjects, termNames);
    const subjectAverageList = annualRows.map((subject, index) => `<div class="subject-legend">
        <i style="background:${['#0866d3', '#138c48', '#f59e0b', '#7442cc', '#0891b2', '#dc5798'][index % 6]}"></i>
        <span>${escapeHtml(subject.subject)}</span><b>${formatPercent(subject.annualAverage)}</b></div>`).join('');
    const termResult = reportData.terms.find((row) => row.term === term);
    const rank = term === 'ANNUAL' ? reportData.annual?.annualRank : termResult?.rank;
    const average = term === 'ANNUAL' ? reportData.annual?.annualAverage : termResult?.average;
    const outcome = reportData.annual?.outcome;
    const status = term === 'ANNUAL' ? 'Annual results processed' : 'Term approved';
    const approvedAt = reportData.approvedAt ? dateLabel(reportData.approvedAt) : '';
    const trajectoryRows = termNames.map((name, index) => {
        const result = reportData.terms.find((row) => row.term === name);
        return { x: 70 + index * 180, average: result ? Number(result.average) : null };
    });
    const trajectoryLines = trajectoryRows.slice(0, -1).map((point, index) => {
        const nextPoint = trajectoryRows[index + 1];
        if (point.average == null || nextPoint.average == null) return '';
        const y = 126 - point.average * 0.9;
        const nextY = 126 - nextPoint.average * 0.9;
        return `<line x1="${point.x}" y1="${y}" x2="${nextPoint.x}" y2="${nextY}" stroke="${accent}" stroke-width="4" stroke-linecap="round"/>`;
    }).join('');
    const trajectoryMarks = trajectoryRows.map((point, index) => `${point.average == null ? '' : `<circle cx="${point.x}" cy="${126 - point.average * 0.9}" r="4" fill="${accent}"/>`}
        <text x="${point.x}" y="148" text-anchor="middle" font-size="11">${TERM_LABELS[termNames[index]]}</text>`).join('');
    const annualPerformance = `<div class="annual-overview">
        <div class="trend-panel"><b>Term performance trend</b><svg class="chart" viewBox="0 0 450 160" role="img" aria-label="Annual performance by term">
            <path d="M70 20 V126 H430" fill="none" stroke="#9bb6c3" stroke-width="1"/>${trajectoryLines}${trajectoryMarks}
        </svg></div>
        <div class="subjects-panel"><b>Subject performance</b><div class="subject-overview">
            <svg class="donut" viewBox="0 0 120 120" role="img" aria-label="Annual average ${escapeHtml(formatPercent(reportData.annual?.annualAverage))}">
                <circle cx="60" cy="60" r="44" fill="none" stroke="#e5eaf0" stroke-width="14"/>
                <circle cx="60" cy="60" r="44" fill="none" stroke="${accent}" stroke-width="14"
                    stroke-dasharray="${Math.max(0, Math.min(100, Number(reportData.annual?.annualAverage) || 0)) * 2.7646} 276.46"
                    transform="rotate(-90 60 60)"/>
                <text x="60" y="58" text-anchor="middle" font-size="15" font-weight="700">${escapeHtml(formatPercent(reportData.annual?.annualAverage))}</text>
                <text x="60" y="74" text-anchor="middle" font-size="8">Annual avg.</text>
            </svg><div class="subject-legend-list">${subjectAverageList || '<span class="small">No approved subject results.</span>'}</div>
        </div></div></div>`;
    const logoUrl = resolveReportAssetUrl(context.logoUrl);
    const logo = logoUrl ? `<img class="logo" src="${escapeHtml(logoUrl)}" alt="School logo">` : '';
    const studentPhotoUrl = resolveReportAssetUrl(student.photoKey);
    const studentPhoto = studentPhotoUrl
        ? `<img class="student-photo" src="${escapeHtml(studentPhotoUrl)}" alt="Student photo">`
        : '';
    const schoolLocation = [context.address, context.sector, context.district, context.province].filter(Boolean).join(' · ');
    const schoolContacts = [context.phone, context.email].filter(Boolean).join(' · ');
    const schoolRegistration = context.registrationNumber
        ? `<span>Registration: ${escapeHtml(context.registrationNumber)}</span>`
        : '';
    const approvalDetails = term === 'ANNUAL'
        ? `${status}${approvedAt ? ` · ${escapeHtml(approvedAt)}` : ''}`
        : `${status}${reportData.approvedByName ? ` by ${escapeHtml(reportData.approvedByName)}` : ''}${approvedAt ? ` · ${escapeHtml(approvedAt)}` : ''}`;
    const outcomeLabel = outcome === 'PROMOTED' ? 'PROMOTED' : outcome === 'RETAINED' ? 'RETAINED' : 'Pending';
    const resultAverage = formatPercent(average);
    const classAverage = formatPercent(reportData.classSummary?.classAverage);
    const rankDisplay = rank == null ? '—' : `${rank} / ${reportData.classSummary?.classSize || '—'}`;
    const annualAverage = formatPercent(reportData.annual?.annualAverage);
    const generatedAt = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date());
    return `<!doctype html><html><head><meta charset="utf-8"><style>
        *{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#172b4d;font-size:10px;margin:0}
        .sheet{border:1px solid #cbd5e1;position:relative;overflow:hidden;padding:18px 22px 14px;min-height:265mm}
        .top{height:8px;background:linear-gradient(90deg,${accent} 0 72%,${gold} 72%);margin:-18px -22px 12px}
        header{display:flex;align-items:center;gap:14px;border-bottom:2px solid ${accent};padding:4px 0 10px}
        .logo{width:62px;height:62px;object-fit:contain}h1{font-size:20px;margin:0;color:${accent}}.school-meta{display:flex;gap:4px 12px;flex-wrap:wrap;margin-top:5px;color:#526477;font-size:9px}
        .report-title{text-align:center;background:${accent};color:#fff;font-size:12px;font-weight:bold;letter-spacing:.5px;padding:7px;margin:10px 0 8px}
        .identity{display:grid;grid-template-columns:1fr 1fr;gap:6px 14px;padding:8px 10px;background:#f4f7fb;border-left:3px solid ${gold}}
        .identity-layout{display:flex;align-items:stretch;gap:9px}.student-photo{width:62px;height:70px;object-fit:cover;border:1px solid #aac6d8;border-radius:4px}.identity{flex:1}
        .stats{display:grid;grid-template-columns:repeat(3,1fr);margin:10px 0;border:1px solid #d5deea}
        .stat{text-align:center;padding:7px;border-right:1px solid #d5deea}.stat:last-child{border:0}.stat span,.stat b{display:block}.stat span{font-size:8px;color:#526477;text-transform:uppercase}.stat b{font-size:14px;margin-top:3px;color:${accent}}
        h2{font-size:10px;background:#eaf0f6;color:${accent};padding:6px 8px;margin:10px 0 5px}
        .summary{display:flex;gap:6px}.term{flex:1;background:#f4f7fb;padding:6px;text-align:center;border-bottom:2px solid ${gold}}.term span,.term b{display:block}.term span{font-size:8px;color:#526477}.term b{font-size:12px;margin-top:3px;color:${accent}}
        table{width:100%;border-collapse:collapse;font-size:9px}th,td{border:1px solid #cbd5e1;padding:5px 6px;text-align:center}th{background:#f1f5f9;color:#1e3558}td:first-child,th:first-child{text-align:left}
        .annual{display:flex;justify-content:space-between;gap:8px;margin-top:6px;padding:8px 10px;background:#f4f7fb;border-left:3px solid ${gold}}
        .annual-terms{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin-top:6px}
        .term-card{border:1px solid #d5deea;border-radius:4px;overflow:hidden}.term-card h3{margin:0;padding:5px;text-align:center;color:#fff;font-size:10px}
        .term-card table{font-size:7px}.term-card th,.term-card td{padding:3px 2px}.term-card .term-total{text-align:center;background:#f1f5f9;font-weight:bold;padding:4px;font-size:8px}
        .annual-overview{display:grid;grid-template-columns:1fr 1.15fr;gap:8px;border:1px solid #d5deea;border-radius:4px;padding:7px}
        .trend-panel,.subjects-panel{text-align:center;font-size:8px}.trend-panel{border-right:1px solid #d5deea;padding-right:6px}.subjects-panel{padding-left:4px}
        .subject-overview{display:flex;align-items:center;justify-content:center;gap:6px;margin-top:2px}.donut{width:88px;height:88px;flex:none}
        .subject-legend-list{flex:1;text-align:left}.subject-legend{display:grid;grid-template-columns:7px 1fr auto;align-items:center;gap:3px;margin:2px 0;font-size:7px}
        .subject-legend i{width:6px;height:6px;border-radius:50%}.subject-legend span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.subject-legend b{font-size:7px}
        .chart{width:100%;height:92px}.qr{display:flex;align-items:center;gap:10px;margin-top:8px;border-top:1px solid #cbd5e1;padding-top:8px}.qr img{width:72px;height:72px}
        .small{font-size:8px;color:#526477;overflow-wrap:anywhere}.signatures{display:grid;grid-template-columns:1fr 1fr;gap:50px;text-align:center;margin-top:10px}
        .signature{border-top:1px solid #526477;padding-top:4px;font-size:8px}.footer{display:flex;justify-content:space-between;margin-top:8px;color:#526477;font-size:8px}
        @page{size:A4;margin:12mm} @media print{body{print-color-adjust:exact;-webkit-print-color-adjust:exact}.sheet{border:0;min-height:0}}
    </style></head><body>
        <main class="sheet"><div class="top"></div><header>${logo}<div><h1>${escapeHtml(context.schoolName)}</h1>
            <div class="school-meta">${schoolRegistration}${schoolLocation ? `<span>${escapeHtml(schoolLocation)}</span>` : ''}${schoolContacts ? `<span>${escapeHtml(schoolContacts)}</span>` : ''}</div>
        </div></header>
        <div class="report-title">STUDENT REPORT CARD · ${escapeHtml(context.academicYear)} · ${escapeHtml(title)}</div>
        <div class="identity-layout">${studentPhoto}<div class="identity"><div><b>Student name:</b> ${escapeHtml(student.fullName)}</div><div><b>Period:</b> ${escapeHtml(term === 'ANNUAL' ? 'Annual' : TERM_LABELS[term])}</div>
            <div><b>Class:</b> ${escapeHtml(context.className)}</div><div><b>Admission no.:</b> ${escapeHtml(student.admissionNumber || '—')}</div></div></div>
        <div class="stats"><div class="stat"><span>${term === 'ANNUAL' ? 'Annual average' : 'Student average'}</span><b>${resultAverage}</b></div>
            <div class="stat"><span>Class average</span><b>${classAverage}</b></div><div class="stat"><span>Class rank</span><b>${rankDisplay}</b></div></div>
        <div class="small"><b>Status:</b> ${approvalDetails}</div>
        ${term === 'ANNUAL' ? `<h2>Term-by-term subject results · weighted percentages</h2>
        <div class="annual-terms">${annualTerms}</div>
        <h2>Annual subject summary</h2>
        <table><thead><tr><th>Subject</th><th>Term 1</th><th>Term 2</th><th>Term 3</th><th>Annual average</th><th>Coefficient</th></tr></thead>
            <tbody>${annualMatrix || '<tr><td colspan="6">No approved subject marks are available for this academic year.</td></tr>'}</tbody></table>`
        : `<h2>Term-by-term summary</h2><div class="summary">${terms}</div>
        <h2>Subject assessment matrix · weighted percentages</h2>
        <table><thead><tr><th>Subject</th><th>CAT 1</th><th>CAT 2</th><th>Exam</th><th>Total / 100</th><th>Coefficient</th></tr></thead>
            <tbody>${matrix || '<tr><td colspan="6">No approved subject marks are available for this period.</td></tr>'}</tbody></table>`}
        <h2>Annual aggregate</h2><div class="annual"><span>Annual average: <b>${annualAverage}</b></span>
            <span>Outcome: <b>${escapeHtml(outcomeLabel)}</b></span><span>Annual rank: <b>${reportData.annual?.annualRank == null ? 'Pending' : `${reportData.annual.annualRank} / ${reportData.classSummary?.classSize || '—'}`}</b></span>
            <span>Class average: <b>${classAverage}</b></span></div>
        ${term === 'ANNUAL' ? `<h2>Performance overview</h2>${annualPerformance}` : `<h2>Performance by term</h2><svg class="chart" viewBox="0 0 450 160" role="img" aria-label="Student average by term">
            <path d="M70 20 V126 H430" fill="none" stroke="#9bb6c3" stroke-width="1"/>${trajectoryLines}${trajectoryMarks}
        </svg>`}
        <div class="qr"><img src="${qrDataUrl}" alt="Report verification QR code"><div><b>Authenticity verification</b>
            <p class="small">Scan this code to verify the report using the school system.</p><p class="small">${escapeHtml(verifyUrl)}</p></div></div>
        <div class="signatures"><div class="signature">Class teacher signature</div><div class="signature">Head teacher signature</div></div>
        <div class="footer"><span>${escapeHtml(context.schoolName)} · ${escapeHtml(context.academicYear)}</span><span>Generated ${escapeHtml(generatedAt)}</span></div></main>
    </body></html>`;
}

function buildTermMatrix(subjects) {
    return subjects.map((subject) => `<tr><td>${escapeHtml(subject.subject)}</td>
        <td>${formatPercent(subject.CAT1)}</td><td>${formatPercent(subject.CAT2)}</td>
        <td>${formatPercent(subject.EXAM)}</td><td><b>${formatPercent(subject.average)}</b></td>
        <td>${Number(subject.coefficient).toFixed(2)}</td></tr>`).join('');
}

function buildAnnualMatrix(subjects, termNames) {
    return getAnnualSubjectRows(subjects, termNames).map((subject) => `<tr><td>${escapeHtml(subject.subject)}</td>
        ${termNames.map((termName) => `<td>${formatPercent(subject.terms[termName])}</td>`).join('')}
        <td><b>${formatPercent(subject.annualAverage)}</b></td><td>${Number(subject.coefficient).toFixed(2)}</td></tr>`).join('');
}

function getAnnualSubjectRows(subjects, termNames) {
    const bySubject = new Map();
    for (const row of subjects) {
        let subject = bySubject.get(row.subjectId);
        if (!subject) {
            subject = { subjectId: row.subjectId, subject: row.subject, coefficient: row.coefficient, terms: {} };
            bySubject.set(row.subjectId, subject);
        }
        subject.terms[row.term] = Number(row.average);
    }
    return [...bySubject.values()].map((subject) => {
        const averages = termNames.map((termName) => subject.terms[termName]).filter(Number.isFinite);
        return {
            ...subject,
            annualAverage: averages.length
                ? averages.reduce((total, value) => total + value, 0) / averages.length
                : null,
        };
    });
}

function buildAnnualTermCard({ termName, subjects, result, cardColor }) {
    const rows = subjects.map((subject) => `<tr><td>${escapeHtml(subject.subject)}</td>
        <td>${formatPercent(subject.CAT1)}</td><td>${formatPercent(subject.CAT2)}</td>
        <td>${formatPercent(subject.EXAM)}</td><td><b>${formatPercent(subject.average)}</b></td></tr>`).join('');
    return `<section class="term-card"><h3 style="background:${cardColor}">${escapeHtml(TERM_LABELS[termName])}</h3>
        <table><thead><tr><th>Subject</th><th>CAT1</th><th>CAT2</th><th>Exam</th><th>Total</th></tr></thead>
            <tbody>${rows || '<tr><td colspan="5">No approved results</td></tr>'}</tbody></table>
        <div class="term-total">Term average: ${formatPercent(result?.average)}</div></section>`;
}

function resolveReportAssetUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    const asset = value.trim();
    let baseUrl;
    try {
        baseUrl = new URL(process.env.REPORT_VERIFY_BASE_URL);
    } catch {
        return null;
    }
    if (!['http:', 'https:'].includes(baseUrl.protocol)) return null;

    if (/^https?:\/\//i.test(asset)) {
        try {
            const imageUrl = new URL(asset);
            return imageUrl.origin === baseUrl.origin ? imageUrl.href : null;
        } catch {
            return null;
        }
    }
    if (!/^(?:\/)?uploads\/[a-z0-9._/-]+$/i.test(asset)) return null;
    return new URL(asset.replace(/^\/+/, ''), `${baseUrl.origin}/`).href;
}

function formatPercent(value) {
    return value == null || !Number.isFinite(Number(value)) ? '—' : `${Number(value).toFixed(2)}%`;
}

function dateLabel(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(date);
}

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character]);
}

module.exports = { createAcademicReportJobs, buildReportHtml, generateClassReports, loadStudentReportData };
