# FKAMS Backend

Node.js + Express + PostgreSQL API for Forever King Academy Management System. The production database is hosted on Supabase.

## Setup

1. Install dependencies:

```powershell
npm install
```

2. Configure Supabase PostgreSQL in `.env`:

```env
DB_HOST=aws-1-eu-west-1.pooler.supabase.com
DB_PORT=5432
DB_USER=postgres.project-ref
DB_PASSWORD=your-supabase-password
DB_NAME=postgres
DB_SSL=true
DB_POOL_SIZE=5
```

The pool limit is per backend process. Keep the combined pool sizes of all running instances below your Supabase Session pooler's client limit. The backend uses SSL for Supabase. Do not commit `.env`; rotate any database password that has been exposed.

3. Create the database and tables:

```powershell
node generate-postgres-schema.js
psql "$env:DATABASE_URL" -f schema.postgres.sql
```

For a newly created Supabase database, the API also applies the base schema and numbered migrations at startup. The generated schema file is useful for a first manual import or inspection.

After the base schema, apply later migrations in order when importing manually:

```powershell
node generate-postgres-schema.js
psql "$env:DATABASE_URL" -f schema.postgres.sql
```

Migration `048_enforce_school_isolation.sql` enables PostgreSQL row-level security for school-owned tables and creates the restricted `fkams_school_isolation_runtime` role used by API queries. It also permits public reads of active school profiles while limiting school changes to platform administrators and the verified signup flow. Migration `049_authentication_rls_policies.sql` grants the runtime role policy-controlled access to OTP challenges, school signup challenges, and audit sessions so login and verification continue to work when those tables already have row-level security enabled. The database account configured for the API must be allowed to create/grant the runtime role during migrations; startup verifies it can switch to the restricted role and will not start if tenant isolation cannot be enabled. The migrations only create the restricted role and grant it to the configured database account; they do not alter existing database roles. The legacy `DEFAULT` school remains available; authenticated school accounts are restricted to their assigned school, while platform administrators retain cross-school access.

3. Copy `.env.example` to `.env` and set a long random `JWT_SECRET` plus the Supabase credentials.

For public applications, configure Gmail SMTP in `backend/.env`. Use a Google App Password, not the normal Gmail password:

```powershell
Copy-Item .env.example .env
```

Then edit these values in `.env`:

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-gmail-address@gmail.com
SMTP_PASSWORD=your-16-character-google-app-password
SMTP_FROM=your-gmail-address@gmail.com
```

The Gmail account must have two-step verification enabled before an App Password can be created. Restart `npm start` after changing `.env`. If an application provides an email address, SMTP must be working or its confirmation cannot be delivered and the application is not saved. Phone-only application confirmations require WhatsApp to be enabled and connected.

Outbound FKAMS emails use a shared teal/navy HTML layout with the message photo and INONI logo embedded inline. The organization name appears below the logo, followed by the school name (`SCHOOL_NAME`, default `Forever King Academy`). The photo is also sent above WhatsApp messages; its file is `backend/assets/fkams-message-photo.png`, and the logo is `frontend/public/inoni-logo.png`. In-app alerts and school announcements are relayed to the same selected recipients by email and WhatsApp where contact details and delivery services are available. SMTP and WhatsApp delivery still require valid recipient contacts and working service configuration (`WHATSAPP_ENABLED=true` with an authenticated WhatsApp client). Messages that contain sign-in verification codes, temporary passwords, application review codes, or recruitment tracking codes remain email-only for account security.

4. Create the default administrator account:

```powershell
npm run seed:admin
```

Set `ADMIN_USERNAME`, `ADMIN_EMAIL`, and a strong `ADMIN_PASSWORD` in the local `.env` file before seeding. The password is stored as a bcrypt hash. Use an email inbox that can receive login OTPs when configuring an email OTP provider; do not commit `.env` or share its password.

5. Start the API:

```powershell
npm start
```

The API listens on `http://localhost:4000` by default.

## Exam timetables and room attendance

Exam Allocation stays within the signed-in user's school; there is no cross-school exam setup. Managers create one schedule entry per class/subject, select morning or afternoon, and can combine timetable subjects under a custom label. Subjects must exist in the participating classes' `timetable_entries`. Before publishing, the timetable check identifies school timetable subjects without an exam date; they must be scheduled or explicitly marked as not examined. Publishing exposes the full exam group to students and parents and sends assigned, school-based invigilators in-app and email notifications.

Invigilators are existing school staff accounts. The system distributes them across selected rooms and rejects duplicate or overlapping assignments. Room attendance is available after seating allocations exist; only an invigilator assigned to that room can submit all students' present/absent marks and a drawn PNG signature. Migration `189_exam_timetable_attendance.sql` adds the schedule metadata and tenant-isolated attendance, signature, and timetable-exclusion records. Apply it through the normal startup migration runner or after the base schema when importing manually.

## Super Admin school deletion

Super Admins can request deletion of any school, including the default school, by confirming an email OTP. A separate archive database must be configured and available. The school is archived and marked for deletion after a 7-day grace period; school accounts are blocked during that period, and Super Admins can restore the school's previous status before the deadline. After the deadline, the scheduled purge removes the school's data and archive while preserving Super Admin accounts by clearing their `school_id`.

## School settlement management

Super Admins can open **School Settlement Management** to review school collection balances, set daily/weekly/14-day/monthly cadence and contract fee percentages, review encrypted payout-account references, prepare settlement records, and reconcile pending/failed/completed transfers. School Directors and School Admins can submit a new/changed account through **Settlement Account & Reports**; accountants can view the approved account and school settlement report. Super Admin approval is required before a requested account becomes active, and approval deactivates the school's previous active account. Migration `139_school_settlements.sql` is applied at startup. Set a separate random secret of at least 32 characters as `SETTLEMENT_ACCOUNT_ENCRYPTION_KEY` in `backend/.env`; provider-issued account references are encrypted with AES-256-GCM before storage. Only masked account details are returned to dashboards. Never submit/store a full bank or wallet number as a provider reference.

This module does **not** initiate payouts or run an automatic scheduler. A prepared settlement reserves recorded School Fees against duplicate inclusion, but remains pending until Super Admin records an externally verified bank/provider result and reference. Only then is it reported as successful and in-app/email/WhatsApp notifications are attempted for the school's director, admins, accountants and Super Admins. The existing Africa's Talking integration is Mobile Checkout for collection, not a configured school payout API. An UrubutoPay staging base URL alone is also not a payout contract: its authenticated bank/wallet endpoints, callback verification and idempotency rules must be supplied and validated before enabling the **Pay** action. Until then the dashboard keeps Pay disabled and requires manual transfer reconciliation. Test the contracted provider in its sandbox before any production payout.

## Payroll and KitovuPay UAT payout tests

Payroll runs are calculated as drafts, then must be approved by a director/admin before payment actions are available. Migration `194_payroll_kitovu_uat_payouts.sql` stores each employee's selected payout rail and append-only UAT payout attempts; apply it through the normal migration runner before opening the payroll screens. Configure KitovuPay's **UAT** credentials only in `backend/.env`:

```env
KITOVUPAY_API_KEY=your-uat-api-key
KITOVUPAY_API_SECRET=your-uat-api-secret
KITOVUPAY_GATEWAY_BASE_URL=https://gateway.uat.kitovupay.com
KITOVUPAY_CALLBACK_URL=https://your-public-api.example.com/api/kitovupay/callback
KITOVUPAY_CALLBACK_SECRET=generate-a-long-random-secret
PAYROLL_BANK_ENCRYPTION_KEY=generate-a-different-long-random-secret
```

The payroll payout endpoint rejects any gateway host other than the exact KitovuPay UAT hostname. The backend builds its callback at `/api/payroll/kitovu-callback` and adds the configured callback token. Keep the public API reachable over HTTPS and configure the provider callback accordingly. Never put provider credentials or callback secrets in the frontend or commit them. Configure a separate `PAYROLL_BANK_ENCRYPTION_KEY` before saving payout accounts. If existing payout accounts were encrypted using the `JWT_SECRET` fallback, changing the encryption key makes those saved accounts unreadable; re-enter each account before changing keys.

An accountant may submit a UAT request for one employee on an approved run once its scheduled pay date arrives. Select each employee's Bank of Kigali, MTN Mobile Money, or Airtel Money rail and enter the matching account/phone. UAT submissions are per employee; pending or ambiguous results must be checked before retrying. An `approved_uat` result is only a provider sandbox result: it is **not** a salary payment, does not update payroll to `paid`, and must not be presented as a real transfer. Recording a separate payment remains a manual action and requires an externally verified transfer/payment reference. The bank CSV export is available only when all employees in the run use Bank of Kigali. UAT test requests should use test staff/accounts only; production credentials and real employee payouts are not supported by this workflow.

## Parent Mobile Money payments

Parent accounts can use the **Payment** sidebar item to check a linked student's unpaid School Fees, School Feeding, Transport, School Uniform, or School Material balance and request an Africa's Talking Mobile Checkout. Visitors can also select **Pay our school** from the portal or a school's public page and pay without signing in, using only the student's admission number; the school is identified automatically, or inherited from the public school page. If an admission number matches active students at multiple schools, the public checkout asks the visitor to open the school's payment page. Public checkout status access uses a random token whose hash is stored with the transaction; completed anonymous checkouts are written to the same school finance ledgers as parent checkouts. Migration `070_public_mobile_payments.sql` allows the anonymous payer/recorder fields to remain empty rather than attributing the payment to a parent or staff account. Set these backend-only values in `backend/.env`:

```env
AFRICASTALKING_USERNAME=sandbox
AFRICASTALKING_API_KEY=your-africas-talking-api-key
AFRICASTALKING_PRODUCT_NAME=your-africas-talking-payment-product
AFRICASTALKING_CALLBACK_SECRET=generate-a-long-random-secret
AFRICASTALKING_CALLBACK_URL=https://your-public-api.example.com/api/mobile-payments/callback?token=generate-a-long-random-secret
AFRICASTALKING_USSD_TOKEN=generate-a-different-long-random-secret
AFRICASTALKING_USSD_SERVICE_CODE=*384*111123#
```

The callback URL must be publicly reachable over HTTPS, and its `token` must exactly match `AFRICASTALKING_CALLBACK_SECRET`. Configure that callback URL on the Africa's Talking payment product so successful and failed checkout results are sent to `/api/mobile-payments/callback`; the checkout request itself does not take a callback URL field. For localhost development, expose the backend through an HTTPS tunnel and use that public URL; Africa's Talking cannot call `localhost`. The checkout starts in the sandbox when the username is `sandbox`. If checkout reports a DNS resolution failure, verify that the backend server can resolve and reach `payments.sandbox.africastalking.com`; the code marks that attempt failed because no request was sent, while timeouts and other ambiguous network errors stay pending to avoid duplicate charges. Do not switch sandbox requests to the production host to work around DNS. Confirm that the Africa's Talking payment product and sandbox support RWF before sending real or test requests; do not silently convert school balances to another currency. Never put the API key or callback secret in frontend settings or commit real values. Successful callbacks are matched to the pending checkout and written to the selected finance payment ledger only after amount and currency checks; repeated callbacks do not create duplicate payment entries. Public and parent checkouts accept a whole RWF amount up to 100,000,000, so payers can make partial payments or prepay; amounts recorded above current charges remain as a credit because balances are calculated from total charges less total payments and are applied to future charges in that category. The checkout page displays that credit. USSD asks the caller to enter the amount after the admission number and also permits advance payments. Only one pending checkout per student and payment category is allowed. Restart the backend after updating `.env`.

## Student Pocket Money

The public **Pay our school** checkout and parent payment page also offer **Student Pocket Money**. The payer enters the student's admission number, a Mobile Money phone number and a whole RWF amount, reviews the matched student's name and school, and confirms. Wallet deposits are posted only after the Africa's Talking callback confirms the exact amount and RWF currency. The verified callback uses the same credentials and HTTPS callback configuration described above; do not collect or store the payer's Mobile Money PIN.

Migration `101_student_pocket_money.sql` creates the tenant-isolated wallet settings, withdrawal requests and append-only ledger. The **Student Pocket Money** sidebar is available to parents, students, accountants and Headteachers. Parents can see linked children's deposits, withdrawals and balances, choose which wallet information a student can view, and set a monthly withdrawal limit (leave it blank for no limit). An accountant or Headteacher may record cash withdrawals; a request that exceeds the remaining monthly limit waits for parent approval, and the accountant must confirm the cash handover after approval before the balance is debited. Repeated payment callbacks and withdrawal confirmations cannot post the same ledger entry twice. Reports default to the latest seven days and can be narrowed by date; school access is restricted to the current tenant. USSD parents can also deposit pocket money through **Pay school → Make a payment → Student pocket money**, using a linked student's admission number and their registered phone.

## Super Admin finance monitoring

The Super Admin sidebar's **Finance** section provides an overview and a separate report for School Fees, School Feeding, Transport, School Uniform, and School Material. Reports combine school payment ledgers with Africa's Talking checkout attempts and include school, student/admission number, linked parent or recorded mobile payer, amount, channel, status, reference, and available recording/cancellation actor details. Summary cards show today's, current week's, and all-time completed collections; school totals and activity can be filtered and paginated.

Migration `071_platform_finance_audit.sql` records finance payment insertions and removals from the time it is applied, including the acting authenticated user when available. Older deletions cannot be reconstructed. Older school-fee records and manual records without a linked payer do not contain enough information to identify the exact parent; the report labels linked parent contacts or missing payer data rather than treating them as confirmed payers. Africa's Talking checkout callbacks do not identify a human who cancelled a request, so those records are labeled as provider-reported cancellations without inventing a person.

The **Money Tracking** Finance sub-sidebar is available to Headteachers, school directors and accountants. Migration `103_money_tracking.sql` stores one threshold per school for School Fees, School Feeding, Transport, and School Material. Thresholds can be a minimum paid amount in RWF or a minimum percentage of the total charges assigned to each student; students below a configured threshold appear in the report and charts. The dashboard includes an above/below-threshold category comparison, overall pie chart, 30-day payment trend, and category collection chart. The student list is searchable by student name, admission number, class, category, or linked parent name/phone; it is sorted by highest remaining balance and paginated at 30 student/category records per page. Rows include linked parent names and phone numbers. **Download** exports the full list as CSV using the active search filter and the same remaining-balance sort, not only the current page. Saving threshold settings or sending **Send reminders** records an in-app notification for each linked parent/student currently below the saved thresholds and attempts delivery by email and WhatsApp. Signed-in parent accounts see unread payment reminders in a prominent top banner, polled every 15 seconds; opening the banner marks it read and navigates directly to the internal Payment page, while its close button dismisses it for the current app session. The reminder includes the student's overall paid and remaining totals and links to the school's public payment page. `FRONTEND_ORIGIN` must be the public frontend URL in production so that reminder links work; configure email/WhatsApp delivery as described in the corresponding environment settings. Reminders are not sent simply by opening the dashboard.

Migration `104_school_fee_settings.sql` persists the School Fees class amount configured by an administrator/accountant for each academic year. The parent **Predictable fees** card uses the current-year class amount where configured, otherwise the latest saved class amount (so an existing setting continues to show when a new academic year begins); where no class amount exists, it falls back to the child's invoiced total. Fee settings are only returned for classes attended by that parent’s linked children.

On the parent **My Children’s Meals** page, the School Feeding section shows expected feeding fees, paid, outstanding and future-use amounts for the selected child or all linked children. Expected fees use the current-year student setting first, then the current-year class setting, then the latest saved setting, and finally the child’s invoice total. The per-child table follows the same calculation, and children with no configured fee or invoice are identified rather than presented with a misleading zero balance.

School finance managers also see a Finance Dashboard donut chart across these four categories: **Paid** is recorded payments, **Overdue** is the unpaid balance of invoices past their due date, and **Planned** is the remaining expected amount not yet overdue. The chart is school-scoped and does not expose school-wide totals to parent/student accounts. School-fee invoices are scoped through their linked students because that invoice table does not store a school ID. Advance payments remain included in the paid total; the chart caps that slice at expected charges and calls out any credit separately.

The Africa's Talking USSD callback is served as plain text at `POST /` (and `POST /api/ussd`). Configure the callback URL as `https://your-public-api.example.com/api/ussd?token=<AFRICASTALKING_USSD_TOKEN>` and set the service code in `AFRICASTALKING_USSD_SERVICE_CODE` to the code registered with Africa's Talking. The server accepts the service code with or without the final `#`, since providers may omit the USSD terminator in callback data, but other differences are logged as a service-code mismatch. Generate a URL-safe token (for example, 32 random bytes encoded as hexadecimal), set that exact value as `AFRICASTALKING_USSD_TOKEN` in `backend/.env`, and put the same value after `?token=` in the Africa's Talking callback URL; do not include angle brackets. Keep this token separate from the Mobile Checkout callback secret and restart the backend after changing it. A successful `POST /api/ussd` in the ngrok inspector only confirms that the request reached the app: the USSD message **“This service is unavailable”** means the token is missing/short on the server or the callback URL token does not match. Check the backend log for a token-safe diagnostic; it never prints the token itself. Callers no longer need a linked parent account or the parent's registered phone number: the student admission number is used to locate records, and any payment PIN prompt is sent to the phone number making that USSD call. This means anyone who knows an admission number can access that student's USSD information; share admission numbers carefully. Permission requests from unlinked callers are stored as USSD guest requests with the caller phone number and sent to the school's administrators for review; migration `102_ussd_guest_permission_requests.sql` enables this. The menu supports English and Kinyarwanda, fee/payment history and checkout, student pocket-money top-ups, attendance, permission requests/status, marks, meetings, and homework assigned/overdue. Payment requests use the existing Africa's Talking Mobile Checkout configuration above and settle through its existing verified callback. Homework completion is not tracked by the current data model, so the USSD menu reports assigned/overdue work without claiming completion status.

The KitovuPay USSD callback is `POST /api/kitovu-ussd` and receives KitovuPay JSON payloads. In Super Admin, open **API Integration → Overview** and turn the API on; when no callback authorization value has been saved, the dashboard asks for the exact `Authorization` header value Kitovu assigned (for example `Bearer <secret>`). The value is encrypted in `platform_settings` using a key derived from `JWT_SECRET`; the plaintext is never returned to the dashboard. If `JWT_SECRET` is rotated, re-enter Kitovu's authorization value. `KITOVUPAY_USSD_AUTH` remains available as a backend-environment fallback. Give Kitovu `https://your-public-api.example.com/api/kitovu-ussd` as the callback URL for the existing School menu item (option 3) under `*743#`; this integration does not use a separate USSD extension. Configure the system-wide Merchant ID in **Super Admin → API Integration → Merchant ID**; only an active Super Admin can change it, changes require typing `UPDATE`, are encrypted at rest, and are audited. Kitovu must send that value in the request's `schoolId` field. Until it is configured, the existing per-school `schoolId` lookup remains active for compatibility. Once configured, Inoni searches active schools by admission number; if the number matches students in multiple schools, validation returns `valid: false` rather than guessing. When the subscriber selects School, Kitovu forwards the session to this callback. The subscriber enters the student's admission number; the student's name is displayed, but the school-fee balance and future credit are shown only when the calling MSISDN matches either the student's registered parent phone or an active linked parent's phone. Keep those contact records up to date. Other callers may continue to pay using that admission number, but see no balance; the Mobile Money prompt is sent to the phone making the call. The callback binds each session to its originating phone and stores only the minimal student fields needed for checkout. Payment uses the existing KitovuPay checkout and verified school-fee ledger callback. The student-validation response derives its required `webhookUrl` from `KITOVUPAY_CALLBACK_URL` and `KITOVUPAY_CALLBACK_SECRET`; it returns an HTTPS Inoni callback URL rather than a third-party preview URL. The existing `POST /api/kitovupay/callback` verifies that token and reconciles the transaction with KitovuPay before recording the payment. Configure both callback variables in `backend/.env`, keep the callback secret at least 32 characters, use the public HTTPS URL for this school, and ensure KitovuPay's callback payload includes the `externalId` and `status` expected by the receiver. The callback exposes only school-fee balance and payment actions and does not expose the other Africa's Talking USSD menus. KitovuPay also sends `eventType=cleanup` when the session ends. Migration `197_kitovu_ussd_platform_integration.sql` adds the default-OFF control and tags Kitovu-originated fee transactions. Authorization and enable/disable changes apply without a backend restart.

To deliver OTPs by email, configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and optionally `SMTP_FROM`/`SMTP_SECURE` in `.env`. Without SMTP settings, development OTPs are printed in the backend console.

## Public school portal

The root frontend page is the school portal. Visitors can look up an existing public school with its registered email, or add a school. New-school setup verifies the contact email by OTP, then saves the school name and location, contact details, logo, two public photos, About Us text, and optional social links. The final setup step creates a School Director account using the verified email and a password entered twice. Directors can sign in with that email/password and complete the existing email OTP login flow. The OTP expires while on email verification; once verified, the school profile and director-account setup stay valid until completed or a new registration challenge is requested for that email.

Configure working SMTP delivery before accepting registrations in production. School images are stored under `backend/uploads/schools`; mount that directory on persistent storage in deployments with ephemeral filesystems. Set `PUBLIC_API_URL` to the public backend origin (without `/api`) so image links work outside local development.

Rwanda location options are adapted from [Open Admin Data's Rwanda Administrative Divisions](https://github.com/open-admin-data/rwanda-administrative-divisions), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The local selector data contains province, district, and sector names.

## Deploy on Render

Create a Render Web Service for this repository with:

- Root Directory: `backend`
- Build Command: `npm install`
- Start Command: `npm start`
- Health Check Path: `/api/health`

Set these in the Render service's Environment tab. Do not put production secrets in the repository:

```env
NODE_ENV=production
FRONTEND_ORIGIN=https://inoni.rw
JWT_SECRET=generate-a-long-random-secret
DB_HOST=your-supabase-pooler-host
DB_PORT=5432
DB_USER=your-supabase-project-user
DB_PASSWORD=your-supabase-database-password
DB_NAME=postgres
DB_SSL=true
OTP_PROVIDER=smtp
OTP_CHANNEL=email
PUBLIC_API_URL=https://inoni.rw
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-gmail-address
SMTP_PASSWORD=your-google-app-password
SMTP_FROM=your-gmail-address
ADMIN_EMAIL=your-real-admin-inbox
```

Render supplies `PORT` automatically. `VITE_API_BASE_URL` belongs to the frontend service, not this backend. `ADMIN_EMAIL` must be a real inbox because admin login requires an email OTP; the development placeholder `admin@fkams.local` cannot receive mail. Update the existing admin's email in Supabase or run `npm run seed:admin` with `ADMIN_EMAIL` set. If `/api/health` is healthy but login returns `503`, check `JWT_SECRET` and the backend logs for `[FKAMS SMTP]`; an OTP delivery failure now reports an OTP/SMTP-specific message instead of incorrectly reporting a database connection failure.

The production frontend domain is `https://inoni.rw`. Set the frontend deployment's `VITE_API_BASE_URL` to `https://inoni.rw/api` when the domain routes `/api/*` to this backend; when frontend and backend are deployed separately, use the backend's public HTTPS URL instead and set `PUBLIC_API_URL` to that backend URL.

Admission decisions notify the parent using the submitted phone number or email. Configure the same SMTP settings for email delivery. For SMS delivery, configure `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_FROM`; without a provider, the notification is printed in the backend console. Approved applicants receive their generated admission number as the student login username and a generated temporary password.

## Main routes

### Performance

The frontend loads route-level screens on demand and does not delay initial rendering with a fixed splash timer. Migration `051_low_latency_query_indexes.sql` adds concurrent composite indexes for tenant-scoped date reports and recipient notification history; index creation does not block regular writes.

### AI support and forecasts

Run the Python AI Engine on port `8001` and set `AI_ENGINE_URL` for the backend if it is hosted elsewhere. The AI Engine uses the configured local Ollama model for curriculum-grounded generation and math explanations; it never sends school data to OpenAI or Gemini. Generated assessment questions require teacher review. The AI page can save reviewed questions to the local training bank; this is retrieval/training data, not fine-tuning model weights. Attendance and cashflow analytics run in the engine using local rules and do not require Ollama. Saving an attendance roster triggers analysis; the AI page can also rerun it. Attendance checks the previous 30 days, skips fewer than five observed days, and uses 20%/35% absence thresholds for advisory check-in/prompt-support alerts; behavior records are not used. New alerts are sent once per month to linked parents, assigned teachers, and school leadership. Cashflow forecasts use the average from the last three months with recorded transactions and require at least three such months. These are not validated predictions or a bank-balance forecast. Student identifiers stay in the backend. Access is restricted to the current school, assigned students, or a parent's linked children. Migration `052_attendance_risk_alerts.sql` stores the per-recipient monthly deduplication key.

- `GET /api/health` - API/database health
- `POST /api/public/schools/lookup` - find an active school from a registered email
- `GET /api/public/schools/:schoolCode` - load its public client-view profile
- `POST /api/public/schools/signup/request-otp`, `POST /api/public/schools/signup/resend-otp`, `POST /api/public/schools/signup/verify-otp` - verify a new school contact email
- `POST /api/public/schools/signup/complete` - create the public school profile and upload its logo and two photos
- `POST /api/auth/login` - username/email and password verification; returns an OTP challenge for configured roles
- `POST /api/auth/verify-otp` - verify the six-digit OTP and receive a JWT
- `POST /api/auth/resend-otp` - request a new OTP with throttling
- `POST /api/auth/forgot-password`, `POST /api/auth/verify-reset-otp`, `POST /api/auth/reset-password` - two-minute password recovery OTP flow
- `GET /api/dashboard` - admin/DOS/accountant metrics
- `/api/platform-admin/*` - Super Admin-only platform dashboard, school approvals and profiles, user directory, platform reports, in-app announcements, audit history, and platform settings. Access is checked against the active Super Admin account on each request.
- `POST /api/users` - school-scoped user creation; School Directors and Headteachers can create the same school roles, including Headteacher accounts. DOS cannot create Headteacher accounts, and school-scoped roles cannot create Super Admin or School Director accounts.
- `GET|POST /api/students` - role-scoped student records
- `GET /api/students/qr/:token` - secure QR identity lookup
- `POST /api/applications` - public admission application
- `GET /api/applications` - admin/DOS application review
- `PATCH /api/applications/:id/status` - approve/reject with comment

### Students Health

The Doctor / health worker sidebar includes Students Health for the assigned school. Migration `097_students_health_management.sql` is applied automatically at backend startup and creates school-isolated health profiles, incidents, visits, medication records, follow-ups, referrals, medicine batches and movements, in-app parent notifications, settings, audit logs and private attachments. No new environment variables are required.

All `/api/students-health/*` routes require an authenticated `doctor` role and a school assignment; they also scope student lookups and writes to that school. The module reuses existing student and parent relationships. Parent health messages are recorded in the parent's FKAMS inbox and sent through configured SMTP email and WhatsApp services; each channel's delivery status is shown to the health worker. Email requires a valid parent email and configured SMTP credentials; WhatsApp requires a linked parent phone number and `WHATSAPP_ENABLED=true` with a signed-in WhatsApp client. Migration `098_students_health_notification_channels.sql` stores email and WhatsApp delivery states. External messages should not include diagnoses or highly sensitive medical details. Medical attachments (PDF/JPG/PNG, up to 5 MB) are stored outside the public uploads directory and served only through authenticated school-scoped routes. Medicine administration requires an authorization reference, prevents negative stock, and cannot use expired batches. The system stores observations and does not diagnose or prescribe.

Health routes include dashboard, student records and profiles, incidents, visits, medication records, inventory and stock movements, referrals, follow-ups, parent notifications, aggregate reports and settings. Medication records require one or more medicine batches from the school's active inventory, dosage and unit, frequency as documented by the prescriber, an active school Doctor as authorizer, and an authorization reference; each given medicine requires its own quantity used and administration time. All selected quantities are validated and deducted in one transaction, so an insufficient batch prevents every record and stock change in that submission. Health incidents can also include optional administered medicines, saved as linked medication records and displayed on the incident list; incident, medication, and stock changes commit or roll back together. Migrations `099_health_medication_prescription_details.sql` and `100_link_medications_to_health_incidents.sql` add prescription details and incident linkage. Reports support date/class filters and CSV/print output; PDF export is not implemented. Visit records are currently create/list only, while incidents expose status/resolution updates rather than full edit/delete. Run focused API authorization and school-isolation tests with `node --test healtherRoutes.test.js` from `backend`.

The Super Admin platform is isolated in `frontend/src/pages/super-admin`. Migration `050_super_admin_platform.sql` adds platform settings and read-only-in-the-panel administrative audit records, plus school registration metadata. New public school signups enter `pending` status and cannot sign in or open a public client profile until an authorized Super Admin approves them. Platform announcements are recorded in-app and relayed to the selected school administrators by email and WhatsApp when those channels are configured.
- Approving an application atomically creates the student user, temporary password, admission number and QR token.
- `POST /api/students` - DOS/admin registration for students who did not apply
- `POST /api/teachers/register` - DOS/admin teacher registration with automatic QR token
- `GET /api/student/profile` - student read-only profile and QR data
- `PATCH /api/student/profile/photo` - student-only photo update
- `PATCH /api/dos/students/:id/profile` - DOS/admin full student profile update
- `GET|POST /api/attendance` - role-scoped attendance
- `GET|POST /api/classes` - class management
- `GET|POST /api/subjects` - subject management
- `POST /api/teacher-assignments` - assign teacher, class and subject
- `GET|POST /api/tests` - tests visible by role/assignment
- `POST /api/tests/:id/questions` - choice, fill and match questions
- `POST /api/tests/:id/attempts` - student starts one attempt
- `POST /api/test-attempts/:id/submit` - server-side timed submission/grading
- `GET|POST /api/grades` - role-scoped academic grades
- `GET|POST /api/notices` - school notices
- `GET|POST /api/timetable` - class timetable
- `GET /api/teachers` and `POST /api/teachers/:id/profile` - teacher contracts and profiles
- `POST /api/staff-attendance` - staff attendance
- `GET|POST /api/finance/invoices` - fee invoices, scoped to parents/students
- `GET|POST /api/finance/payments` - fee payments and history
- `GET|POST /api/finance/expenses` - expenses
- `GET|POST /api/finance/budgets` - budgets
- `/api/budget-management/*` - school-scoped financial years, funding categories, non-persistent live evaluation previews, saved budget evaluations and evaluation history, approval workflows, revision history, payment history, source-expense links, audit history, notifications, and financial reports. The Budget page and API are restricted to `admin`, `school_admin`, `school_director`, and `accountant`; platform-wide `super_admin` and `dos` roles cannot manage school budgets. The configured contingency threshold also triggers one-time budget-utilization alerts when approved expenses or linked source costs reach/exceed the threshold or exceed the approved budget. Academic periods are validated against the school calendar; financial-year assignments remain independent. Existing transport, materials, and uniform finance ledgers record student invoices/payments (income), not supplier or operating costs; record those outflows as approved expenses against their active Budget category instead of importing revenue as an expense. Feeding cash expenses and general Finance expenses can be linked once to an active budget; exact date/amount/description duplicates in Budget or Feeding are blocked for general Finance links, and linked source records are counted once. School-fee refunds are recorded against the original fee payment with a unique reference, reason, date and audit event; cumulative refunds cannot exceed the payment. A refund correction is an append-only, audited reversal; reports net refunds and reversals on their respective transaction dates. Migrations `184_budget_finance_expense_links.sql`, `185_budget_school_fee_refunds.sql`, and `186_budget_school_fee_refund_reversals.sql` create the related school-scoped records. Budgets, expenses, approved/rejected revisions, and individual payment receipts have official PDF downloads with QR-linked, school-scoped verification; financial reports can be downloaded as PDF, CSV, or a multi-sheet XLSX workbook. Configure `PUBLIC_API_URL` to the canonical backend origin so PDF verification QR codes point to the deployed API.
- Budget approvals remain a separate sequence: Accountant, Headteacher, then School Director. A Director may manage expenses and other Headteacher-level budget functions, but cannot approve the Headteacher stage; one person cannot complete multiple approval stages.
- `/api/transport/*` - school-scoped bus management, daily parent travel choices, capacity-aware automatic/manual assignments, GPS, trip/arrival status, and parent email/WhatsApp notifications
- `GET|POST /api/inventory` - store inventory
- `GET|POST /api/assets` - asset register
- `/api/library/*` - school-scoped library dashboard, catalog, categories, copies/inventory, memberships, loans/returns/renewals, reservations, fines/payments, digital PDF resources, reports and settings. The library router applies role checks and school RLS; teachers can upload PDFs and signed-in school users can download them.
- `/api/feeding/*` - school-scoped feeding management for daily meal records, meal plans, food items and stock movements, suppliers, expenses, dashboard metrics, and filtered reports. Admin, school director, DoS, and accountant can manage records; teachers can record meals for assigned classes; parents can view their linked children's recorded meals.
- `GET|POST /api/documents` - document metadata and secure visibility
- `GET /api/publications` - public announcements and documents for the website
- `GET /api/news` and `POST /api/news` - public news and event posts
- `GET /api/curriculum` and `POST /api/curriculum` - public curriculum managed by Admin/DOS
- `GET|POST /api/homework` - teacher homework and role-scoped viewing

Migration `095_library_module.sql` extends the existing library catalogue and loans with school-scoped categories, copy inventory, memberships, reservations, fines/payments, settings and audit history. Legacy book quantities and active student loans are migrated into copy and membership records.

### School transport

Migration `058_transport_operations.sql` adds school-scoped buses, fares, driver/GPS details, and a date-specific student transport status. Admin and DoS accounts can add buses, mark each student's morning choice, assign riders within bus capacity, start trips, update GPS coordinates, and view on-road/home totals. Parents can report whether a child is using transport, follow the driver's bus and phone, and confirm arrival in the parent portal or through the signed, expiring link sent by the school's Ask action. Daily transport statuses are stored separately by school and service date.

### Study trips

Migration `059_study_trips.sql` adds school-scoped study trip announcements, parent comments, class participant lists, and post-trip evidence reports. Admin and DoS can publish a trip with its location, date/time, description, class, cost, cover image, and optional video; review parent comments; select students from the trip's class on or before the trip date; and add evidence once the scheduled trip time has passed. Evidence supports up to ten photos and one video per report item. Parents can view school trips, see comments and reports, and post comments from the Study Trip sidebar page. Uploaded media is served from `/uploads` and requires persistent backend storage in deployments with ephemeral filesystems.

- `GET /api/study-trips` - school trips, parent comments, participant lists, and evidence reports
- `GET /api/study-trips/classes` and `GET /api/study-trips/students?className=...` - manager class and student selectors
- `POST /api/study-trips` - publish a multipart trip announcement with optional image/video
- `POST /api/study-trips/:tripId/comments` - add a parent comment
- `PUT /api/study-trips/:tripId/participants` - replace the trip's selected student list
- `POST /api/study-trips/:tripId/evidence` - add a post-trip report with photos and/or video

Study trip media accepts JPG, PNG, WebP, MP4, WebM, or MOV files (100 MB maximum per file). Configure `PUBLIC_API_URL` with the public backend origin so media links work for remote parents.

### Feeding management

Migration `060_feeding_management.sql` adds school-scoped food catalogue, stock transactions, meal plans, suppliers, and expenses, and assigns existing feeding records and stock to the default school before enforcing tenant access. The Feeding sidebar is available to administrators, DoS, accountants, teachers, and parents; teachers are limited to assigned classes and parents see meal history only for linked children and school meal plans. Daily records are upserted per student, date, and meal. Stock movements are audited and cannot reduce available quantities below zero.

The `/api/feeding` router provides dashboard and report summaries; daily roster and record CRUD; meal-plan CRUD; food-item and supplier CRUD; stock-in/stock-out operations; transaction history with atomic `PUT`/`DELETE` operations; and expense CRUD. Stock balances and totals are calculated from the transaction ledger grouped by unit (stock in minus stock out), and are shown in both Food Stock and the Feeding dashboard. Food item total cost is calculated as quantity multiplied by unit cost. The Expenses, Dashboard, and Reports views share the same `Africa/Kigali`-based today's, current Monday-to-Sunday week's, current month's, and all-time stock-usage costs, calculated from non-adjustment stock-out quantity multiplied by the unit cost recorded for each operation. Reports additionally show stock usage for their selected date range (and selected food item, when filtered), plus recorded expense payments and their average daily cost for that date range. Supply paid and total cost of all food items sum the recorded cost of all non-adjustment stock-in operations. Stock adjustments remain visible in operation history but are excluded from purchase and usage costs. Per-food summaries include stock in/out, current stock, recorded supply/used cost, remaining value, and a `STOCK END` state only when current stock is zero. Date-filtered operation history returns range totals by unit and cost, plus the running balance after each operation. Stock-in-generated purchase expenses are linked to their source stock operation so editing or deleting that operation updates its expense in the same database transaction. Edits/deletions that would create a negative point-in-time stock balance are rejected. The month-view control filters expense payments and stock operations to the selected calendar month. Stock threshold settings may be inverted so the operations table can flag minimum stock greater than maximum stock in red and a valid maximum-over-minimum range in blue.

Migration `062_link_feeding_supply_expenses.sql` links auto-generated supply payment records to their stock-in operation, safely backfills unambiguous existing pairs, and adds school/date indexes for operation history and summaries.

Administrators and accountants can create or update a full Monday-to-Sunday timetable with `POST /api/feeding/meal-plans/week`; each saved day/meal is stored in `feeding_meal_plans` and displayed in the selected-week table for both roles. A weekly timetable can be updated until Sunday ends in `Africa/Kigali`; afterwards weekly and individual meal-plan create/update/delete requests are rejected, and completed plans automatically appear read-only in Feeding Reports. `GET /api/feeding/parent?from=YYYY-MM-DD&to=YYYY-MM-DD` returns a parent's linked children, their recorded meals, and school meal plans for the selected date range. Reports accept date ranges and filters for meal, class, food item, and supplier. Migration `061_allow_stock_threshold_warnings.sql` permits inverted minimum/maximum thresholds so the UI can highlight them.

- `GET /api/notifications` and `PATCH /api/notifications/:id/read` - parent/user notifications
- `GET|POST /api/behavior` - behavior records
- `GET /api/students/:id/report` - consolidated student report

## E-recruitment candidate accounts

Anyone can create a Candidate Login account using a name, ID/passport, phone number, email, and password; no application tracking code is required. Candidate sign-in accepts the registered email or phone number. Candidate password recovery requires the account email and ID/passport. After sign-in, the dashboard finds applications using the account email used on the application form, so the candidate sees their applications and related recruitment activity without a tracking code. Registration sends a branded welcome email with a direct Candidate Login link when SMTP is configured. When staff moves an application into `reviewing`, `reviewed`, or `shortlisted`, the applicant is emailed a status update and a Candidate Login link. Migrations `077_recruitment_candidate_accounts.sql` and `078_recruitment_reviewed_status.sql` create the candidate account store and permit the `reviewed` status; `079_recruitment_candidate_national_id.sql` adds and uniquely indexes the candidate ID/passport number.

Candidate claims are available through `GET /api/recruitment/candidate/claims` and multipart `POST /api/recruitment/candidate/claims`, both requiring the candidate JWT. Examination claims must be linked to an application with a closed exam attempt. Staff review claims using `GET /api/recruitment/manage/claims` and `PATCH /api/recruitment/manage/claims/:id`; only approving a claim about a completed exam authorizes one retake, and an approved claim cannot be reused. Candidate claims and their attachments are scoped to the authenticated candidate; attachment downloads use `GET /api/recruitment/candidate/claims/:id/attachments/:attachmentId`. Migration `080_recruitment_candidate_claims.sql` creates the claims store, and `088_recruitment_exam_attempts.sql` adds school-scoped claim review and retake authorization.

`GET /api/recruitment/candidate/examinations` returns examination cards for applications submitted with the signed-in candidate account's email. Candidates check attempt state with `GET /api/recruitment/candidate/examinations/:applicationId/attempt`, start or resume with `POST /api/recruitment/candidate/examinations/:applicationId/start`, autosave answers with `PUT /api/recruitment/candidate/examinations/:applicationId/answers`, and submit answers plus a WebM/MP4 camera recording with `POST /api/recruitment/candidate/examinations/:applicationId/submit`. The server controls the configured 5–180 minute timer, snapshots questions and private answer keys, automatically grades keyed multiple-choice questions, and locks the attempt after submission or expiry. Written answers are retained for staff review. Candidate recording requires explicit camera permission and HTTPS outside localhost; the browser warns before leaving an active attempt. Camera recordings are stored outside public uploads, served only through the authenticated staff endpoint `GET /api/recruitment/manage/exam-attempts/:id/recording`, and deleted after the position closes or its application deadline passes. Keep the private recording directory on persistent, access-restricted storage in production. A browser exam cannot guarantee prevention of screenshots, external devices, or all copying.

Recruitment staff configure duration through `PATCH /api/recruitment/manage/positions/:id/exam-settings`, add questions through `POST /api/recruitment/manage/positions/:id/test-questions`, and select the correct option for multiple-choice questions for automatic grading. `GET /api/recruitment/manage/exam-attempts?positionId=<id>` provides school-scoped submissions and written responses. Migration `088_recruitment_exam_attempts.sql` creates protected attempt storage, RLS policies, correct-answer keys, position duration, and claim review state. Candidate interviews continue to be returned by `GET /api/recruitment/candidate/interviews`; migrations `084_recruitment_candidate_email_link.sql` and `085_recruitment_application_rls_recursion.sql` align application access with the candidate account email.

Public application submissions are assigned to the school that owns the selected position, so the matching school's recruitment staff can see and manage them under row-level security. Migration `082_recruitment_application_school_assignment.sql` corrects historical applications whose school was incorrectly assigned to the default school. Migration `083_recruitment_candidate_related_records.sql` lets candidates access the position and school details required to display exams and interviews for their own applications, including closed positions. Migration `084_recruitment_candidate_email_link.sql` aligns the candidate's application, examination, and interview access with the application email. Migration `085_recruitment_application_rls_recursion.sql` removes a cross-table policy check that caused recursive row-level security failures when candidates submitted applications. Migration `086_school_signup_pending_read.sql` allows only a verified school signup session to read back its own pending school record during profile creation. Migration `087_sync_users_id_sequence.sql` aligns the director account ID sequence with existing user records so school registration can create the account.

## OTP login

Every non-student account must sign in with its email and password, then verify an OTP. Students sign in with their admission number and password without a login OTP. OTP delivery uses email by default (`OTP_CHANNEL=email`) or phone when `OTP_CHANNEL=sms` is configured.

For local development, `OTP_PROVIDER=console` prints the code in the backend terminal and never returns it in the HTTP response. A real email/SMS adapter must replace this provider before production; do not expose OTP codes through the frontend or API response.

## Teacher plans

The teacher sidebar provides a plan dashboard, academic-year planning, performance charts, and reclamation tracking. Plans are tied to an assigned class, subject, and the class academic year. Migration `116_teacher_plans.sql` creates the plan, unit, subtopic, test-link, and reclamation tables with school-level row security.

- Teachers create and update plans through `/api/teacher/plans`; planned tests can be linked to saved assessments using `/api/teacher/plan-tests/:id/link`.
- Completed subtopics are marked through `/api/teacher/plan-subtopics/:id/completion`. DOS and school administrators record a score from 0 to 10 through `/api/teacher/plan-subtopics/:id/score`.
- The dashboard computes four teacher-performance components, each out of 10: unit completion, DOS subtopic scores, prepared tests, and on-time subtopic completion. The total is normalized to a percentage.
- Teachers can download a branded PDF from `/api/teacher/plans/:id/pdf` and submit score reclamations through `/api/teacher/plan-appeals`. DOS and school administrators review those submissions.

## Security behavior

- Passwords are stored as bcrypt hashes; plain passwords are never persisted.
- JWTs expire after eight hours and protected routes require `Authorization: Bearer <token>`.
- OTP codes are hashed, expire after five minutes by default, are single-use, and allow only five verification attempts.
- Role middleware blocks unauthorized modules.
- Teacher access is limited to assigned class/subject students.
- Parents can access only linked children; students can access only their own records.
- Test expiry is checked on the API, so changing the browser clock cannot extend a test.
- SQL values use parameterized queries.
- Helmet, restricted CORS, JSON size limits and login attempt throttling are enabled.

Automatic backups should be configured at the infrastructure level, for example with a scheduled `pg_dump` job and encrypted off-site storage. Do not commit `.env` or database backups.

The document endpoint stores metadata and a `storageKey`; connect that key to private object storage (or a protected file service) before production. The schema intentionally keeps file bytes outside PostgreSQL.
