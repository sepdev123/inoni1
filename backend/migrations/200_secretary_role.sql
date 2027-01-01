CREATE TABLE IF NOT EXISTS secretary_visitors (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL,
  visitor_name VARCHAR(180) NOT NULL,
  phone VARCHAR(30),
  organisation VARCHAR(180),
  reason TEXT,
  person_to_visit VARCHAR(180),
  arrival_time TIMESTAMP,
  departure_time TIMESTAMP,
  received BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  sensitive_notes TEXT,
  created_by INTEGER NOT NULL,
  updated_by INTEGER,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS secretary_correspondence (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL,
  direction VARCHAR(20) NOT NULL,
  reference_number VARCHAR(100),
  event_date TIMESTAMP,
  sender VARCHAR(180),
  recipient VARCHAR(180),
  subject VARCHAR(255),
  category VARCHAR(100),
  responsible_person VARCHAR(180),
  response_deadline TIMESTAMP,
  status VARCHAR(40) NOT NULL DEFAULT 'Pending',
  confidential BOOLEAN NOT NULL DEFAULT FALSE,
  attachment_url TEXT,
  notes TEXT,
  created_by INTEGER NOT NULL,
  updated_by INTEGER,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS secretary_documents (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL,
  title VARCHAR(255) NOT NULL,
  category VARCHAR(100),
  reference_number VARCHAR(100),
  owner_person VARCHAR(180),
  document_date TIMESTAMP,
  expiry_date TIMESTAMP,
  confidentiality VARCHAR(40) NOT NULL DEFAULT 'Internal',
  tags TEXT,
  storage_url TEXT,
  version_number INTEGER NOT NULL DEFAULT 1,
  archive_status VARCHAR(20) NOT NULL DEFAULT 'Active',
  archived_at TIMESTAMP,
  archived_by INTEGER,
  created_by INTEGER NOT NULL,
  updated_by INTEGER,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS secretary_meetings (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL,
  title VARCHAR(255) NOT NULL,
  meeting_date TIMESTAMP,
  venue VARCHAR(180),
  organiser VARCHAR(180),
  invitees TEXT,
  agenda TEXT,
  attendance TEXT,
  minutes TEXT,
  decisions TEXT,
  status VARCHAR(40) NOT NULL DEFAULT 'Planned',
  submitted_for_review BOOLEAN NOT NULL DEFAULT FALSE,
  reviewed_by INTEGER,
  review_comments TEXT,
  created_by INTEGER NOT NULL,
  updated_by INTEGER,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS secretary_meeting_actions (
  id BIGSERIAL PRIMARY KEY,
  meeting_id BIGINT NOT NULL,
  school_id BIGINT NOT NULL,
  action_title TEXT NOT NULL,
  responsible_person VARCHAR(180),
  due_date TIMESTAMP,
  status VARCHAR(40) NOT NULL DEFAULT 'Pending',
  completed_at TIMESTAMP,
  created_by INTEGER NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS secretary_communications (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL,
  subject VARCHAR(255) NOT NULL,
  content TEXT,
  intended_audience VARCHAR(100),
  channel VARCHAR(40),
  sender VARCHAR(180),
  delivery_status VARCHAR(40) NOT NULL DEFAULT 'Prepared',
  approval_required BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(40) NOT NULL DEFAULT 'Draft',
  approved_by INTEGER,
  approved_at TIMESTAMP,
  sent_at TIMESTAMP,
  created_by INTEGER NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS secretary_communication_deliveries (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL,
  communication_id BIGINT NOT NULL,
  recipient_id INTEGER NOT NULL,
  channel VARCHAR(40) NOT NULL,
  status VARCHAR(40) NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 1,
  provider_reference TEXT,
  delivered_at TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (communication_id, recipient_id, channel)
);

CREATE TABLE IF NOT EXISTS secretary_tasks (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  category VARCHAR(100),
  due_date TIMESTAMP,
  status VARCHAR(40) NOT NULL DEFAULT 'Not Started',
  delay_reason TEXT,
  revised_due_date TIMESTAMP,
  completed_at TIMESTAMP,
  assigned_to INTEGER,
  created_by INTEGER NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS secretary_checklist_items (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL,
  checklist_date DATE NOT NULL,
  task_title VARCHAR(255) NOT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'Not Started',
  note TEXT,
  attachment_url TEXT,
  created_by INTEGER NOT NULL,
  updated_by INTEGER,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS secretary_reports (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL,
  report_type VARCHAR(20) NOT NULL,
  reporting_period_start DATE,
  reporting_period_end DATE,
  content TEXT,
  status VARCHAR(40) NOT NULL DEFAULT 'Draft',
  submitted_at TIMESTAMP,
  reviewer_id INTEGER,
  reviewed_at TIMESTAMP,
  reviewer_comments TEXT,
  created_by INTEGER NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS secretary_report_status_history (
  id BIGSERIAL PRIMARY KEY,
  report_id BIGINT NOT NULL,
  school_id BIGINT NOT NULL,
  old_status VARCHAR(40),
  new_status VARCHAR(40) NOT NULL,
  changed_by INTEGER NOT NULL,
  comments TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS secretary_evaluations (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL,
  secretary_id INTEGER NOT NULL,
  evaluation_month DATE NOT NULL,
  total_score NUMERIC(5,2) NOT NULL DEFAULT 0,
  comments TEXT,
  status VARCHAR(40) NOT NULL DEFAULT 'Submitted',
  evaluated_by INTEGER NOT NULL,
  corrected_by INTEGER,
  correction_reason TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS secretary_evaluation_scores (
  id BIGSERIAL PRIMARY KEY,
  evaluation_id BIGINT NOT NULL,
  school_id BIGINT NOT NULL,
  criterion VARCHAR(100) NOT NULL,
  max_score NUMERIC(5,2) NOT NULL,
  score NUMERIC(5,2) NOT NULL DEFAULT 0,
  comments TEXT,
  evidence_reference TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS secretary_evaluation_month_unique
  ON public.secretary_evaluations (school_id, secretary_id, evaluation_month);

CREATE TABLE IF NOT EXISTS secretary_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL,
  actor_id INTEGER NOT NULL,
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id BIGINT,
  details TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS secretary_evaluation_audit (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL,
  evaluation_id BIGINT NOT NULL,
  editor_id INTEGER NOT NULL,
  reason TEXT NOT NULL,
  previous_scores JSONB NOT NULL,
  updated_scores JSONB NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

ALTER TABLE public.secretary_evaluation_scores ADD COLUMN IF NOT EXISTS school_id BIGINT;
UPDATE public.secretary_evaluation_scores scores
SET school_id = evaluations.school_id
FROM public.secretary_evaluations evaluations
WHERE scores.evaluation_id = evaluations.id AND scores.school_id IS NULL;
ALTER TABLE public.secretary_evaluation_scores ALTER COLUMN school_id SET NOT NULL;

CREATE TABLE IF NOT EXISTS secretary_private_files (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL,
  filename VARCHAR(180) NOT NULL UNIQUE,
  original_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id BIGINT,
  confidentiality VARCHAR(40) NOT NULL DEFAULT 'Internal',
  uploaded_by INTEGER NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS secretary_student_support (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL,
  student_id BIGINT,
  document_title VARCHAR(255) NOT NULL,
  storage_url TEXT,
  missing_items TEXT,
  permitted_contact_fields TEXT,
  correction_status VARCHAR(40) NOT NULL DEFAULT 'Pending',
  routed_to INTEGER,
  correction_notes TEXT,
  created_by INTEGER NOT NULL,
  updated_by INTEGER,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS secretary_staff_support (
  id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL,
  staff_user_id INTEGER,
  document_title VARCHAR(255) NOT NULL,
  document_type VARCHAR(100),
  storage_url TEXT,
  missing_items TEXT,
  expiry_date TIMESTAMP,
  archive_status VARCHAR(20) NOT NULL DEFAULT 'Active',
  created_by INTEGER NOT NULL,
  updated_by INTEGER,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

DO $migration$
DECLARE
  app_table TEXT;
BEGIN
  FOREACH app_table IN ARRAY ARRAY[
    'secretary_visitors','secretary_correspondence','secretary_documents','secretary_meetings',
    'secretary_meeting_actions','secretary_communications','secretary_communication_deliveries','secretary_tasks','secretary_checklist_items',
    'secretary_reports','secretary_report_status_history','secretary_evaluations',
    'secretary_evaluation_scores','secretary_audit_logs','secretary_evaluation_audit','secretary_private_files','secretary_student_support','secretary_staff_support'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', app_table);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', app_table);
    EXECUTE format('DROP POLICY IF EXISTS fkams_school_scope ON public.%I', app_table);
    EXECUTE format(
      'CREATE POLICY fkams_school_scope ON public.%I FOR ALL USING (current_setting(''fkams.platform_admin'', true) = ''true'' OR school_id = NULLIF(current_setting(''fkams.school_id'', true), '''')::BIGINT) WITH CHECK (current_setting(''fkams.platform_admin'', true) = ''true'' OR school_id = NULLIF(current_setting(''fkams.school_id'', true), '''')::BIGINT)',
      app_table
    );
  END LOOP;
END
$migration$;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO fkams_school_isolation_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO fkams_school_isolation_runtime;
