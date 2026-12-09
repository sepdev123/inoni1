
nshakako muri budget uremamo ama subsidebar  akora neza yibyo bintu byose  kandi byose bikora neza kuburyo budget iraba yuzuye

Act as a senior software architect, senior full-stack developer, database engineer, financial systems analyst, UI/UX designer, and QA engineer.

I already have an existing School Management System.(inoni) Your task is to upgrade and implement a complete, reliable, professional Budget Management Module inside my existing project.

This is not a request for a simple dashboard or a frontend prototype. Build a complete, working financial management module that integrates with the existing database, backend, authentication, school finance modules, and user roles.

Work step by step. Inspect the actual project before changing code. Implement each feature, connect it to real data, test it, fix errors, and then continue to the next phase.

Do not stop after presenting a plan. Continue implementation until all achievable requirements are implemented and verified.

# PHASE 1: INSPECT THE EXISTING SYSTEM

Before coding, inspect the entire relevant project structure.

Identify:

- Frontend framework and installed UI libraries.
- Backend framework and API structure.
- Database engine, schema, migrations, and relationships.
- Existing authentication and authorization.
- Existing sidebar, navigation, routes, and page layouts.
- Existing color palette, fonts, typography, icons, and component styles.
- Existing school logo, school name, address, contact information, and document templates.
- Existing academic years, school terms, and academic calendars.
- Existing School Fees, School Feeding, Transport, School Materials, School Uniform, Procurement, Inventory, Payroll, and other finance modules.
- Existing email, WhatsApp, notification, PDF, and file-upload integrations.
- Existing audit logs and approval workflows.

Do not assume that a particular table, endpoint, framework, or integration exists.

Reuse the existing implementations whenever possible. Do not create duplicate financial records or replace working modules unnecessarily.

Before making database changes, create or document a safe backup procedure. Use reversible migrations and preserve existing records.

# PHASE 2: BUILD THE COMPLETE BUDGET SIDEBAR

Create a main sidebar item named **Budget**, using an appropriate financial icon.

The sidebar must follow the existing application's design system and color palette. Do not invent an unrelated theme.

Implement:

- Expandable and collapsible main navigation.
- Nested sub-navigation.
- Appropriate icons for each item.
- Active route and active parent highlighting.
- Responsive desktop, tablet, and mobile layouts.
- Searchable navigation if consistent with the existing application.
- Correct breadcrumbs and page headings.
- Role-based visibility.
- Permission checks on the backend.
- Working links for every submenu.
- Loading, empty, error, and success states.
- No dead buttons or placeholder pages.

Organize the sidebar using these groups.

## A. Dashboard

- Budget Dashboard
- Financial Overview
- Budget vs Actual
- Budget Utilization
- Financial Alerts

## B. Budget Planning

- All Budgets
- Create Budget
- Annual Budgets
- Term Budgets
- Quarterly Budgets
- Monthly Budgets
- Budget Allocations
- Budget Evaluations
- Budget Revisions
- Financial Periods

## C. Income and Finance Sources

- Income Overview
- School Fees
- Feeding Income
- Transport Income
- School Materials Income
- School Uniform Income
- Donations and Grants
- Other Income
- Income Transactions
- Outstanding Income
- Income Reports

## D. Expense Management

- Expense Overview
- Create Expense
- All Expenses
- Pending Expenses
- Approved Expenses
- Partially Paid Expenses
- Paid Expenses
- Rejected Expenses
- Cancelled Expenses
- Expense Categories
- Suppliers and Beneficiaries
- Expense Documents
- Expense Reports

## E. Budget Approvals

- Approval Dashboard
- Pending Budget Approvals
- Pending Expense Approvals
- Budget Revision Approvals
- Approval History
- Rejected Requests

## F. Payments

- Payment Overview
- Record Payment
- Payment History
- Partial Payments
- Unpaid Approved Expenses
- Reversed Payments
- Payment Reports

## G. Monitoring

- Budget vs Actual
- Available Budget
- Remaining Balance
- Finance Category Performance
- Department Budgets
- Budget Overruns
- Budget Commitments
- Financial Alerts
- Budget Evaluation History

## H. Financial Reports

- Financial Summary
- Annual Budget Report
- Term Budget Report
- Monthly Budget Report
- Income Report
- Expense Report
- Budget Variance Report
- Finance Category Report
- Cash Flow Report
- Outstanding Payments
- Audit Report

## I. Settings

- Budget Settings
- Financial Years
- Academic Years and Terms
- Finance Categories
- Approval Rules
- Budget Limits
- Notification Settings
- Document Settings
- Permissions
- Audit Logs

Each submenu must open a real page with the correct functionality. Reuse shared pages and filtered views where appropriate rather than creating unnecessary duplicate implementations.

# PHASE 3: PROFESSIONAL DESIGN AND VISUALIZATION

## 3.1 Match the existing school design

Inspect the existing application and reuse its exact primary colors, secondary colors, background colors, typography, button styles, card styles, sidebar styles, and icon system.

The Budget module must look like a natural part of the existing School Management System.

Use a clean, modern, professional finance dashboard with:

- Clear spacing and visual hierarchy.
- Attractive financial summary cards.
- Readable tables.
- Consistent status indicators.
- Subtle borders and shadows.
- Responsive charts.
- Useful tooltips.
- Clear confirmation dialogs.
- Consistent date and RWF currency formatting.

Do not redesign unrelated application pages.

## 3.2 Dashboard summary cards

Display the following cards using real database data:

1. Total Planned Budget.
2. Total Approved Budget.
3. Total Paid Expenses.
4. Total Outstanding Approved Expenses.
5. Total Committed Amount.
6. Available Budget.
7. Total Income Received.
8. Outstanding Income.
9. Total Remaining Budget.
10. Pending Budget Approvals.
11. Pending Expense Approvals.
12. Budget Overruns.

Every card must have a meaningful title, amount, relevant icon, and an appropriate comparison or status indicator.

Clicking a card should navigate to the relevant filtered records page.

Support filtering by academic year, school term, financial year, month, department, finance category, and approval status.

## 3.3 Pie charts and graphs

Implement interactive charts using the charting library already installed in the project. If none exists, select a suitable compatible library.

Include:

### Pie Chart 1: Budget Allocation by Finance Category

Display how the approved school budget is distributed across:

- School Fees-related expenditure.
- Feeding.
- Transport.
- School Materials.
- School Uniform.
- Salaries.
- Administration.
- Other approved categories.

Use the actual configured categories. Do not assume school fees are an expense; distinguish school-fee revenue from expenditure funded by that revenue.

Each chart segment must show the category, amount, and percentage. Clicking a segment should open the related budget records.

### Pie Chart 2: Expense Distribution

Show actual paid expenses by category for the selected period.

### Pie Chart 3: Budget Status

Show the proportion of budgets that are:

- Draft.
- Pending approval.
- Approved.
- Rejected.
- Completed or closed.

Use valid status definitions from the database.

### Graph 1: Monthly Budget vs Actual Expenses

Display monthly approved allocations, actual paid expenses, and remaining amounts.

### Graph 2: Income vs Expenses

Compare actual income received with actual expenses paid over time.

### Graph 3: Finance Category Performance

Show planned amounts, approved budgets, actual expenses, and variance for each category.

### Graph 4: Academic Term Comparison

Compare the selected academic term with previous terms where data exists.

All charts must respond to filters, use real backend data, show useful tooltips, and display proper empty states when no records exist.

Never insert fake chart values into production.

# PHASE 4: CONNECT BUDGET TO ALL EXISTING SCHOOL FINANCE MODULES

This is one of the most important requirements.

The Budget module must connect to the existing school finance modules rather than operate as a disconnected financial system.

## 4.1 Finance category selection

When creating a budget, provide a required Finance Category selector.

The user must select an existing finance category, such as:

- School Fees.
- School Feeding.
- Transport.
- School Materials.
- School Uniform.
- Salaries.
- Maintenance.
- Administration.
- Other configured categories.

Load available categories and related financial data from the existing database.

When a category is selected, automatically display the relevant existing financial information, including where available:

- Academic year.
- School term.
- Total expected income.
- Total actual income received.
- Outstanding income.
- Existing approved budget.
- Actual expenses.
- Unpaid approved expenses.
- Current available balance.
- Previous budget performance.
- Existing allocations.

Do not ask users to manually re-enter information that already exists in another module.

## 4.2 School Fees integration

Integrate with the existing School Fees module.

Display:

- Expected school-fee income.
- Amount invoiced.
- Actual amount collected.
- Outstanding school fees.
- Refunds.
- Historical collection trends.
- Budget allocations funded by school-fee income.
- Related expenses and remaining available funding.

Only count actual collected payments as received income.

Unpaid school-fee invoices must not be treated as money already received.

Do not duplicate school-fee transactions.

## 4.3 School Feeding integration

Integrate with the existing Feeding module.

Display:

- Feeding income received.
- Planned feeding costs.
- Approved feeding budget.
- Food purchase costs.
- Supplier invoices.
- Actual payments.
- Feeding-related stock movements where available.
- Outstanding supplier balances.
- Actual expenses versus planned feeding budget.
- Remaining feeding budget.

Use the existing feeding records and financial transactions.

Do not count stock consumption as a second cash expense when the purchase was already recorded.

## 4.4 Transport integration

Connect to the existing Transport module.

Display:

- Transport income.
- Fuel expenses.
- Vehicle maintenance.
- Vehicle operating expenses.
- Transport-related payments.
- Approved transport budget.
- Actual transport costs.
- Remaining transport budget.

Do not duplicate existing transport income or expenses.

## 4.5 School Materials integration

Connect to the existing School Materials, Procurement, or Inventory modules.

Display the planned materials budget, approved purchases, supplier invoices, payments, stock purchases, and remaining available allocation.

Do not count a purchase order, stock receipt, supplier invoice, and payment as four separate expenses.

## 4.6 School Uniform integration

Connect to the existing School Uniform module.

Display uniform-related income, purchase costs, approved expenses, payments, and available budget where applicable.

## 4.7 Integration rules

For each existing module:

1. Identify its actual database tables and transaction IDs.
2. Define a safe integration service.
3. Link the original transaction to its budget category.
4. Prevent duplicate recording.
5. Update budget summaries when a valid financial event occurs.
6. Maintain a traceable reference to the source transaction.
7. Preserve the original source module's records.

If a required finance module does not exist, clearly document that limitation and implement only the integration functionality that can be safely supported.

# PHASE 5: CREATE BUDGETS WITH A COMPLETE FORM

Create a professional Create Budget form.

Include:

- Budget title.
- Automatically generated unique budget reference.
- Finance category.
- Department.
- Academic year.
- Academic term, when applicable.
- Budget duration.
- Start date.
- End date.
- Planned amount.
- Proposed allocation by category, if applicable.
- Funding source.
- Budget description.
- Risk and contingency allowance.
- Supporting documents.
- Created by.
- Creation timestamp.
- Current approval status.

## 5.1 Budget duration

Allow users to select:

- Annual Budget.
- Term Budget.
- Quarterly Budget.
- Monthly Budget.
- Custom Period, where authorized.

For annual and term budgets, link the selected period to the existing academic calendar.

Automatically select the relevant academic year and term dates where the academic calendar provides them.

If a financial year differs from the academic year, maintain both periods explicitly rather than assuming they are identical.

For custom periods, validate the selected start and end dates.

Use the current server date for the creation timestamp. Do not let ordinary users change the record creation date.

Display the start date and end date clearly on the budget record and official document.

## 5.2 Automatically calculate the budget evaluation

When the user selects a finance category and enters the proposed amount, automatically calculate and display:

- Relevant financial source balance.
- Expected income.
- Actual income received.
- Existing approved budget.
- Existing commitments.
- Actual expenses paid.
- Outstanding approved expenses.
- Proposed new budget.
- Available funding after the proposed allocation.
- Percentage of available funding being allocated.
- Remaining contingency.
- Potential funding shortfall.
- Previous-period performance.

The calculation must use the selected finance category, school, academic year, term, and relevant period.

Do not compare unrelated categories or financial periods.

## 5.3 Prevent duplicate budgets

Before saving, check whether the same school already has an overlapping active budget for the same category, financial period, and funding scope.

If a matching budget exists, explain the conflict and allow the authorized user to revise the existing budget or request a legitimate amendment.

Do not silently create duplicate active budgets.

# PHASE 6: BUDGET EVALUATION, FUNDING LIMITS, AND THE 85% RULE

Implement a strict, transparent budget evaluation process.

First distinguish between:

- Forecast income.
- Actual collected income.
- Existing approved allocations.
- Existing commitments.
- Actual paid expenses.
- Unpaid approved obligations.
- Available funds.

Do not use expected or unpaid income as if it were cash already available.

## 6.1 Funding availability check

Calculate the available funding according to the school's configured funding rules.

For a cash-based funding limit, a suitable baseline is:

Available Funding = Actual Eligible Funds Received - Existing Protected Obligations - Existing Allocations Not Already Deducted - Proposed Allocation.

Define the exact calculation based on the existing accounting structure. Do not deduct the same commitment or allocation twice.

If the proposed budget exceeds the eligible available funding:

- Block submission.
- Display the available amount.
- Display the requested amount.
- Display the shortfall.
- Ask the user to revise the budget or complete a new evaluation after correcting the funding source.
- Save an evaluation record for traceability.

Do not allow the user to bypass a funding shortfall merely by clicking Confirm.

If the school uses an approved future-funding model, support it only through a separately configured and authorized funding policy with a clear disclosure of the funding assumptions.

## 6.2 The 85% contingency rule

If the proposed allocation consumes more than 85% of the eligible funding amount, show a prominent warning.

Display:

- Total eligible funding.
- Proposed allocation.
- Percentage allocated.
- Remaining amount.
- Contingency amount.
- Risks associated with unexpected expenses.

Ask the user to review and confirm that they have considered emergencies and unforeseen expenses.

The user may proceed only if the budget still satisfies the hard funding limits and all required approvals.

The 85% threshold is a warning and confirmation rule, not permission to exceed available funds.

Make the threshold configurable by an authorized administrator.

Store the evaluation results, threshold used, warning shown, confirmation, user, and timestamp.

# PHASE 7: BUDGET APPROVAL WORKFLOW

A budget must not become active merely because someone created it.

Implement this workflow:

Draft → Evaluation → Submitted → Pending Approvals → Fully Approved → Active.

Rejected budgets return to the appropriate editable state according to the configured rules.

## 7.1 Required budget approvals

Require approval from all three authorized roles:

1. Accountant / Finance.
2. School Administrator.
3. School Director.

Inspect the existing user roles and map these responsibilities to the actual roles already in the system.

If the school uses a combined role, configure the approval responsibilities explicitly. Do not silently treat one approval as approval by three different people.

Each required approver must approve the same budget version.

Store:

- Approver identity.
- Role.
- Decision.
- Date and time.
- Comments.
- Budget version.
- Relevant evaluation.
- Supporting evidence.

The budget becomes Active only when all required approvals have been completed for the current version.

If one approver rejects the budget, stop the approval workflow and record the reason.

Prevent unauthorized users from approving budgets and enforce separation of duties where required.

## 7.2 Pending budget display

In the All Budgets page, clearly display the status:

- Draft.
- Evaluation Required.
- Pending Accountant Approval.
- Pending Administrator Approval.
- Pending Director Approval.
- Approved.
- Active.
- Rejected.
- Revision Pending.
- Suspended.
- Completed.
- Archived.

Only use statuses that are supported by the actual workflow.

Show the names of the users who have approved and those who are still pending.

# PHASE 8: EDITING AN APPROVED BUDGET

An approved or active budget must not be edited directly without a controlled revision process.

When an authorized user clicks Edit on an active budget:

1. Open a budget revision request.
2. Preserve the current approved version.
3. Record the proposed changes.
4. Require the user to provide a mandatory reason.
5. Require supporting documents where applicable.
6. Recalculate funding availability.
7. Repeat the budget evaluation.
8. Compare old and new amounts.
9. Show the financial impact of the revision.
10. Require Accountant, School Administrator, and School Director approval of the same proposed revision.

Only after all three required approvals are complete may the new version replace the current active version.

If any required approver rejects the revision, keep the previous approved budget active.

Do not erase previous amounts, approval records, supporting documents, or revision history.

## 8.1 Notifications for revisions

When a revision is submitted, send notifications to the required approvers through the existing notification system.

When a revision is approved, rejected, or returned for correction, notify the requester and relevant authorized users.

Include:

- Budget reference.
- Previous amount.
- Proposed amount.
- Reason for revision.
- Requested by.
- Current approval status.
- Date and time.
- Secure link to the relevant record.

Support email and WhatsApp notifications if those integrations are available and properly configured.

If WhatsApp or email credentials are missing, implement a notification adapter and a visible delivery status. Do not claim a message was delivered when it was not.

Record delivery attempts and failures, and allow authorized retry where appropriate.

# PHASE 9: CREATE EXPENSES LINKED TO BUDGETS

Every expense must be associated with an existing, eligible budget.

The expense form must include:

- Expense reference.
- Budget reference.
- Finance category.
- Department.
- Expense title.
- Detailed description.
- Supplier or beneficiary.
- Quantity, unit cost, and total amount where applicable.
- Expense date.
- Request date.
- Requested amount.
- Approved amount.
- Amount paid.
- Remaining payable amount.
- Payment method and reference where applicable.
- Supporting documents.
- Invoice or receipt.
- Created by.
- Approval status.
- Payment status.
- Approval history.

When the user selects a budget, automatically display:

- Budget title and reference.
- Finance category.
- Academic year and term.
- Approved budget amount.
- Previous actual expenses.
- Existing commitments.
- Remaining available budget.
- Current budget utilization.
- Proposed expense amount.
- Remaining balance after the proposed expense.

Do not allow the expense to be assigned to an unrelated finance category.

## 9.1 Expense approval

Every new expense must be approved by an authorized School Administrator before it can be paid.

Map the School Administrator role to the existing role structure.

Enforce the following workflow:

Draft → Submitted → Pending Administrator Approval → Approved or Rejected → Partially Paid or Paid.

An approved expense is not automatically paid.

Only authorized users may record payments, and all completed payments must have transaction references and an audit trail.

If the existing system requires additional approval for payments, preserve that rule.

## 9.2 Prevent expenses that exceed available budget

Calculate the available budget on the backend before accepting an expense request.

If the expense exceeds the available balance:

- Block submission by default.
- Display the remaining balance.
- Display the proposed expense amount.
- Display the exact shortfall.
- Explain that the budget must be revised and fully approved before proceeding.

Do not automatically increase the budget to accommodate an expense.

If an authorized exception policy exists, follow it explicitly and record the exception, reason, approvals, and audit trail.

# PHASE 10: COMPARE EVERY EXPENSE WITH ITS BUDGET

Create a dedicated Budget vs Expense comparison system.

For each budget and expense, display:

- Budget reference.
- Expense reference.
- Finance category.
- Budgeted amount.
- Actual expense amount.
- Approved expense amount.
- Paid amount.
- Outstanding amount.
- Variance.
- Variance percentage.
- Status.
- Created by.
- Approved by.
- Payment history.
- Supporting documents.

For actual expenditure comparisons, use the same accounting basis and period on both sides.

Calculate:

Expense Variance = Budgeted Amount - Actual Expense Amount.

Expense Variance Percentage = (Budgeted Amount - Actual Expense Amount) / Budgeted Amount × 100.

Handle zero budgets safely.

If actual expenditure is lower than the budgeted amount, display the favorable or underspending variance.

If actual expenditure is higher than the budgeted amount, display an unfavorable variance and trigger the relevant warning.

Do not describe all underspending as profit. Actual financial profit or loss must be calculated from the relevant income and expenses, with the correct accounting period.

Provide an expandable detail view explaining how each figure was calculated and which transactions contributed to the result.

# PHASE 11: COMPLETE BUDGET RECORDS TABLE

Create a professional, searchable, filterable table for all budgets.

Include columns for:

- Budget Reference.
- Budget Title.
- Finance Category.
- Academic Year.
- Academic Term.
- Duration.
- Planned Amount.
- Approved Amount.
- Actual Expenses.
- Paid Expenses.
- Outstanding Commitments.
- Remaining Available Budget.
- Utilization Percentage.
- Created By.
- Approval Status.
- Created Date.
- Last Updated.
- Actions.

Use responsive tables and pagination.

Add filters for academic year, term, duration, finance category, department, approval status, and date range.

Use RWF formatting consistently.

# PHASE 12: ACTION ICONS ON EVERY RECORD

Every budget and expense record must have an Actions column.

Provide the following actions when permitted:

## 12.1 Eye icon — View

When the user clicks the eye icon, open a complete detail page or well-designed detail drawer.

Display all relevant information, including:

- All record fields.
- Budget or expense reference.
- Finance category.
- Amounts and calculations.
- Academic year and term.
- Start date and end date.
- Created by.
- Approved by.
- Current status.
- Approval history.
- Payment history.
- All supporting documents.
- Revision history.
- Created timestamp.
- Last updated timestamp.
- Evaluation warnings.
- Comments and reasons.
- Relevant related finance transactions.

Show actual user names and roles from the database. Never fabricate the identity of a person who created, approved, or paid for a transaction.

## 12.2 Download and Print icon

Provide a dedicated document actions icon or dropdown.

When clicked, show functional options:

- View Official Document.
- Download PDF.
- Print Document.
- Download Supporting Documents, when authorized.

Do not merely open an empty dropdown.

## 12.3 Edit icon

Allow editing only according to the record status and user permissions.

Draft budgets may be edited by authorized users.

Active budgets must use the approved revision workflow described above.

Expenses already approved or paid must not be silently altered. Use an authorized correction or reversal workflow with a reason and audit history.

## 12.4 Additional actions

Where appropriate, include:

- Approval History.
- Download Attachments.
- View Related Transactions.
- Copy Reference Number.
- Revision History.

Use confirmation dialogs for sensitive actions.

Hide actions the user is not permitted to perform, and enforce the same restrictions on the backend.

# PHASE 13: OFFICIAL BUDGET AND EXPENSE DOCUMENTS

Generate official PDF documents for budgets, expense requests, approvals, and payment records.

Use the existing school's real branding.

Each document should include, where applicable:

- School logo.
- Official school name.
- School address and contact information, if configured.
- Document title.
- Unique reference number.
- Academic year and term.
- Finance category.
- Budget duration.
- Start and end dates.
- Amounts and financial calculations.
- Description and purpose.
- Created by.
- Approval decisions and approver identities.
- Payment information.
- Supporting document references.
- Creation and approval timestamps.
- Last revision timestamp.
- Reason for revision, if applicable.
- Official footer.
- Page numbers.

Do not invent a school logo, signature, stamp, or official identity.

## 13.1 QR code and document verification

Where supported, include a QR code that opens a secure document-verification page.

The QR code should contain a secure verification URL or non-sensitive reference, not passwords, private financial information, or secret tokens.

The verification page should confirm the document reference, document type, version, and verification status according to the user's access permissions.

Prevent unauthorized users from changing the document version or verification record.

## 13.2 Download and print behavior

When a user downloads or prints a budget or expense document, generate it from the actual saved record.

The document must include the correct school branding, amounts, reference, approval status, dates, and supporting information.

Record the authorized document generation event where required by the school's audit policy.

Display the actual user who created or approved the record separately from the person who generated the download or printed the document.

Do not label a person as the creator of a transaction simply because that person downloaded or printed it.

For printing, create a print-friendly document layout that preserves the school's branding and financial details.

Support multiple pages and prevent important table columns from being cut off.

# PHASE 14: AUDIT TRAIL

Implement a comprehensive audit trail for all important budget and expense actions.

Record:

- Record ID and reference.
- School ID where applicable.
- Action performed.
- Previous values.
- New values.
- User identity and role.
- Timestamp.
- Reason for changes.
- Approval decision.
- Supporting document references.
- Relevant transaction ID.
- Notification status when relevant.

Track:

- Budget creation.
- Budget submissions.
- Evaluations.
- Approvals and rejections.
- Budget revisions.
- Expense creation.
- Expense approval.
- Payments.
- Payment reversals.
- Document generation where required.
- Changes to settings and permissions.

Use append-only audit records with restricted access.

Ordinary users must not be able to rewrite or erase financial history.

# PHASE 15: BUDGET AND EXPENSE STATUS DESIGN

Use consistent, readable status indicators.

Examples:

- Draft.
- Evaluation Required.
- Pending Approval.
- Approved.
- Active.
- Revision Pending.
- Rejected.
- Suspended.
- Completed.
- Archived.
- Partially Paid.
- Paid.
- Over Budget.

Use colors consistent with the existing system's design palette.

Color must not be the only way to communicate a status. Include text labels and accessible contrast.

Keep budget approval status separate from expense payment status.

# PHASE 16: REPORTS AND FINANCIAL ANALYSIS

Implement complete reports with real filters and database calculations.

Include:

- Budget versus Actual.
- Budget Remaining.
- Expense Variance.
- Income versus Expenses.
- School Fees Financial Report.
- Feeding Financial Report.
- Transport Financial Report.
- School Materials Financial Report.
- School Uniform Financial Report.
- Annual Budget Report.
- Academic Term Budget Report.
- Monthly Financial Report.
- Approval History.
- Revision History.
- Payment History.
- Outstanding Expenses.
- Budget Overruns.
- Audit Reports.

Allow PDF, Excel, and CSV export where supported by the existing project.

Make exported values match the dashboard and detail pages.

# PHASE 17: DATABASE, SECURITY, AND FINANCIAL INTEGRITY

Inspect the existing database before designing or modifying tables.

Use the existing database engine and ORM or query layer.

Add or extend tables only where necessary, such as:

- Budgets.
- Budget categories and allocations.
- Budget evaluations.
- Budget revisions.
- Budget approvals.
- Expense requests.
- Expense approvals.
- Expense payments.
- Supporting document metadata.
- Audit events.
- Notification events.

Use appropriate primary keys, foreign keys, indexes, unique constraints, exact monetary types, timestamps, and transaction boundaries.

Implement:

- Server-side validation.
- Role-based access control.
- School-level data isolation.
- Secure document upload and download.
- Atomic financial updates.
- Concurrency protection.
- Duplicate payment prevention.
- Immutable payment history.
- Safe migration and rollback procedures.

Do not use floating-point arithmetic for stored financial values when exact decimal or integer minor-unit calculations are appropriate.

Do not trust amounts calculated by the frontend. Recalculate and validate all important financial values on the backend.

# PHASE 18: EMAIL, WHATSAPP, AND IN-APP NOTIFICATIONS

Integrate notifications with the existing notification infrastructure.

Notify the relevant users when:

- A budget is submitted.
- A budget requires approval.
- A budget is rejected.
- All budget approvals are completed.
- A budget becomes active.
- An expense is submitted.
- An expense is approved or rejected.
- A budget revision is requested.
- A budget revision is approved or rejected.
- A budget is approaching its limit.
- A budget exceeds its configured threshold.
- A payment is recorded or reversed.

Use configured email and WhatsApp providers only.

Keep notification delivery asynchronous where appropriate. Store the notification event, recipient, status, attempt time, and failure reason.

Do not expose private financial details in unauthorized notifications.

Do not claim that an email or WhatsApp message was sent or delivered unless the integration confirms the relevant status.

# PHASE 19: STEP-BY-STEP IMPLEMENTATION PLAN

Work through the following phases in order.

### Step 1: Project audit
Inspect the actual project, identify existing modules, document dependencies, and propose safe integration points.

### Step 2: Data model and financial rules
Define the database relationships, finance categories, budget calculations, funding rules, approval responsibilities, and transaction safeguards.

### Step 3: Sidebar and navigation
Build the complete Budget sidebar, nested submenus, routes, active states, permissions, and page layouts.

### Step 4: Budget dashboard
Implement real financial summary cards, pie charts, graphs, filters, and drill-down navigation.

### Step 5: Budget creation and evaluation
Implement the complete budget form, finance category selection, academic periods, funding calculations, duplicate prevention, and the 85% warning rule.

### Step 6: Approval workflows
Implement Accountant, School Administrator, and School Director approvals for budgets, and School Administrator approval for expenses.

### Step 7: Expenses and payments
Implement linked expenses, approval controls, partial payments, payment history, budget comparisons, and financial safeguards.

### Step 8: Existing finance integrations
Connect School Fees, Feeding, Transport, School Materials, School Uniform, and other existing finance modules.

### Step 9: Documents and record actions
Implement the eye/view action, download and print actions, edit or revision workflows, supporting documents, school branding, and QR verification where supported.

### Step 10: Notifications and audit
Implement approval notifications, revision alerts, audit history, and delivery-status tracking.

### Step 11: Reports
Implement all required financial reports, filters, exports, and consistent calculations.

### Step 12: Testing
Test all navigation, forms, actions, APIs, database changes, financial calculations, role restrictions, approvals, payment operations, exports, and notification behavior.

### Step 13: Final verification
Run the available build, lint, and test commands. Fix any errors found. Verify that the complete workflow works with real database records.

After each step, briefly report:
- What was implemented.
- Which files were changed.
- What was tested.
- What remains.

Then continue to the next step without waiting for me unnecessarily, unless you encounter a genuine blocker requiring my decision or credentials.

# FINAL ACCEPTANCE CRITERIA

The task is complete only when:

1. The Budget sidebar and its submenus are fully functional.
2. The design matches the existing application's colors and components.
3. The dashboard contains working pie charts and graphs backed by real data.
4. Budget creation is linked to the correct finance category and academic period.
5. Funding availability is evaluated before budget submission.
6. The 85% warning and hard funding-limit rules work correctly.
7. Budgets require all configured approvals before becoming active.
8. Expenses must link to eligible budgets and require authorized administrator approval.
9. Every expense can be compared with its budget.
10. Every record shows its real creator, approvers, timestamps, documents, and history.
11. View, download, print, and edit actions work according to permissions.
12. Approved budget revisions require all required approvals before activation.
13. Email and WhatsApp notifications accurately reflect delivery status.
14. Existing school finance modules are integrated without double-counting transactions.
15. Reports and exports match the underlying financial records.
16. Security, auditability, and financial integrity are enforced on the backend.
17. The application builds and runs successfully, and the tested workflows pass.

Start by inspecting my existing project. Then implement this system step by step as a senior software development expert.

Do not replace the existing project with a new application. Do not stop at the design, navigation, or database schema. Build and verify the actual working features using the project's existing technology stack.

Never claim that a feature is complete or tested unless you have implemented and verified it.

(urasabwa kujya ushyiramo amacard ahoakenewe kandi amezeneza  akagaragara neza   hejuru ,kandi nahakenewe chart ugakoresha ayuruziga ahobiringobwa ndetse nahagaze  kugirango ajye agaragaza ibintuneza ,ugakora design yaburi page ikaba imezeneza , kandi ugakora system idafite akajagariki ,isaneza ,kandi ntushyiremo ibisobanturo bidakenewe  ukoreshe ibifite umumaro gusa ,kandi system ibe ifite security ,ikindi ibe iri responsive

kandi kuri buri table hazajya haba hariho action iroho akajijo ka view Iyo ukanzeho uhita ubona byose  nibitagaragaye muritable  kandi bikaza biri kuri page imezeneza ifite design itiho logo ya system +name of system   na page ifite amabara neza ya system kandi hasi hari qrcode    byose bimezeneza ,harinakandi kantu kadesign kagaragaza download  kuburyo ushobora guhta ukora download pdf imezeneza igararaza ibyo byose nkuko wakoze view ukabibona ,hakazaho nindi design ya share imezeneza kuburyo umuntu ashobora guhita akora share yiyo pdf imezeneza   igaragara Iyo record neza
)
