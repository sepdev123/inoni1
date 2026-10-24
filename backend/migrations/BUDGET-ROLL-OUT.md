# Budget module database rollout

Budget migrations run automatically when the backend starts. They must be
rolled out only after a verified database backup; startup migrations execute
individual statements rather than wrapping the complete migration set in one
transaction.

## Before deployment

1. Schedule a maintenance window and confirm there is enough disk space for a
   full database dump.
2. Create a PostgreSQL custom-format backup using the deployment's normal
   database connection method. For example:

   ```powershell
   pg_dump --format=custom --file="fkams-before-budget.dump" --dbname="<database connection string>"
   ```

   Do not put credentials in this document, shell history, or source control.
3. Verify the dump can be listed:

   ```powershell
   pg_restore --list "fkams-before-budget.dump"
   ```

4. Restore the dump into a separate, empty staging database and verify the
   application can read its existing school, user, finance, and academic
   calendar records. Do not use a production database as the restore target.
5. Apply and test the budget migrations in staging before allowing the
   production backend to start.
6. Set `PUBLIC_API_URL` to the canonical HTTPS backend origin, then verify that
   budget and expense PDF downloads contain working QR links to the authorized
   verification route and that CSV/XLSX reports match the selected filters.

## Production rollout

1. Take a fresh backup immediately before deployment and retain it according
   to the school's backup policy.
2. Deploy the reviewed application and migration files.
3. Start one backend instance first so it runs the pending migrations.
4. Check backend startup logs for migration errors. Do not start additional
   instances or allow budget writes until migration completion is confirmed.
5. Verify the Budget API, existing finance modules, budget and expense PDF
   downloads, QR verification links, and filtered CSV/XLSX reports with a
   least-privileged test account before reopening normal use.
6. Record the deployed application revision, migration version, backup
   location, and verification results in the deployment record.

## Recovery

Do not roll back budget tables by dropping them or deleting financial rows.
The migrations add financial records, delivery metadata, and append-only
history protections; destructive schema rollback could erase audit evidence.

If a migration or release must be reverted, stop budget writes and first
preserve a fresh copy of the affected database. Prefer a reviewed forward-fix
that preserves new and existing records. If restoration is necessary, restore
the pre-deployment backup into a separate database, validate it, and switch
the application to that restored database using the deployment's approved
database cutover procedure. Keep the post-deployment database available for
forensic reconciliation; do not overwrite it before approval.

Migrations 105–109 use idempotent column/index creation and replaceable
functions/triggers where practical, but this is not a substitute for the
backup and staging checks above. Migration 108 adds separately configured
financial years; existing budgets are left unassigned rather than assuming
their academic years were also financial years. Migration 109 links existing
feeding expense records to budgets without copying them into a second ledger.
