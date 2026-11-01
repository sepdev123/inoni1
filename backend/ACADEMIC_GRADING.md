# Full-year grading and report cards

## Lifecycle

1. Select the school's academic year and a class. A class is available only for the academic year whose name matches `classes.academic_year`.
2. Select a subject assigned to the teacher for that class. DOS can maintain the subject coefficient before a term is approved.
3. Create the term's CAT 1, CAT 2, and/or exam assessments. The assessment weights for every class subject must total exactly 100%.
4. Enter student marks in the gradebook. Values are upserted by school, student, and assessment. The browser debounces typing for 1.5 seconds, saves on cell exit, and keeps the latest unsynchronized value per student/assessment in IndexedDB.
5. DOS approves each term after every active student has a mark for every assessment. Approval writes `DRAFT` term results and transitions them to `ACTIVE` in one database transaction. Active term results and marks are locked.
6. After Term 3 is active, DOS processes annual results. Every active enrolled student must have an active result for each of the three terms.
7. Term and annual report cards are queued for PDF generation. PDFs are stored privately in S3-compatible storage, can be verified by QR hash, and can be streamed as a class ZIP.

Existing records in the legacy `grades` table are not assigned to a term or year. They remain visible as historical marks and do not enter new term or annual calculations.

## Calculation rules

- Subject term average: `SUM((marks_obtained / max_marks) * weight_percentage) / SUM(weight_percentage) * 100`.
- Term total: `SUM(subject_average * subject_coefficient)`.
- Term average: `term_total / SUM(subject_coefficients)`, rounded to two decimal places.
- Term ranking: PostgreSQL `DENSE_RANK()` partitioned by class, ordered by weighted total descending.
- Annual average: `(term1_average + term2_average + term3_average) / 3`, rounded to two decimal places.
- Annual ranking: `DENSE_RANK()` partitioned by class, ordered by annual average descending.
- Annual outcome: `PROMOTED` at or above the school's `pass_mark_threshold`; otherwise `RETAINED`. The migration initializes the threshold at 50%.

## Report-card contents

Approved term PDFs show the school's saved name, logo, accent color, address/contact details, academic year, student identity/photo when available, class identity, term average, class average, class rank, approval information, and subject assessment percentages. CAT 1, CAT 2, and exam values are normalized against each assessment's own maximum mark and combined using the configured assessment weights; the displayed subject total is the same weighted percentage used by grading. Annual PDFs present Term 1, Term 2, and Term 3 subject matrices side by side, followed by a subject-by-subject annual summary, annual/class averages, annual rank, promotion outcome, a term trend, and a subject-performance overview. Both formats include a QR verification link and unsigned signature spaces.

The current system does not define letter-grade bands, teacher remarks, principal comments, a designated class-teacher record, or signature images/names. Reports therefore do not invent those values: contact fields and student photos are shown only when saved, and marks display weighted percentages. Signature spaces remain blank for signing. Add school-approved grading bands and saved comments/roles before those fields are printed.

## Tenant and authorization boundaries

All grading records carry `school_id`; database row-level security scopes the new tables, and composite foreign keys prevent assessments, marks, and results from referencing a class, subject, student, or academic year in another school. Teacher APIs and Socket.IO saves check the exact teacher/class/subject/school assignment. DOS-only APIs approve terms, process annual results, and change school settings. Student and parent report access checks the linked student identity.

## Main endpoints

The routes are mounted at `/api/grading`:

- `GET /years`, `GET /classes`, and `GET /years/:yearId/classes/:classId/subjects`
- `GET /results-dashboard?academicYearId=&term=&classId=` (DOS/admin; school-scoped approved-result summaries, trends, class comparisons, and class ranking)
- Teacher dashboard results use the assigned-class and assigned-subject gradebook APIs only; teacher ranking and annual averages are calculated from that subject's approved marks.
- `GET /gradebook?classId=&subjectId=&academicYearId=&term=`
- `POST /assessments`, `POST /marks`, and `PUT /subjects/:subjectId/coefficient`
- `POST /approve-term`, `GET /term-results`
- `PUT /settings`, `POST /process-annual-results`, `GET /annual-results`
- `GET /report-card/:studentId?academicYearId=`
- `POST /reports/generate`, `GET /reports/download.zip`
- `GET /reports/:studentId/:yearId/:term/download`
- Public QR verification: `GET /verify/:hash`

The authenticated Socket.IO event is `save_mark`; `join_gradebook` authorizes and subscribes to a school's class/subject room. The HTTP `POST /marks` endpoint is available as a secure fallback for clients that do not use Socket.IO.

## PDF worker configuration

The BullMQ worker is disabled until all required settings are provided in `backend/.env`:

- `REDIS_URL`
- `REPORTS_S3_ENDPOINT`, `REPORTS_S3_REGION`, and `REPORTS_S3_BUCKET`
- `REPORTS_S3_ACCESS_KEY_ID` and `REPORTS_S3_SECRET_ACCESS_KEY` (or an AWS-compatible workload identity)
- `REPORT_QR_SECRET` (at least 32 random characters; do not use a placeholder)
- `REPORT_VERIFY_BASE_URL` (the publicly reachable backend origin)

Optional settings are `REPORTS_S3_FORCE_PATH_STYLE`, `REPORTS_S3_ENCRYPTION`, and `REPORT_WORKER_CONCURRENCY`. Keep the bucket private. The worker stores keys as `schools/{school_id}/years/{academic_year_id}/reports/{student_id}-{term}.pdf`; the API only returns short-lived signed downloads.

Configure Redis and S3 before production. When the worker is disabled, term/annual approval still completes, but the response explicitly reports that PDFs were not queued; DOS can queue generation later once the worker is configured.

## Database and validation

Migration `182_academic_year_grading.sql` is applied by the existing startup migration runner. Run backend checks with `npm test`; run the frontend production build with `npm run build` in `frontend`.
