CREATE TABLE IF NOT EXISTS public.recruitment_candidate_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_number VARCHAR(32) NOT NULL UNIQUE,
  candidate_id UUID NOT NULL REFERENCES public.recruitment_candidate_accounts(id) ON DELETE CASCADE,
  source_type VARCHAR(32) NOT NULL CHECK (source_type IN ('job_application', 'job_examination')),
  source_application_id UUID REFERENCES public.recruitment_applications(id) ON DELETE SET NULL,
  destination VARCHAR(40) NOT NULL CHECK (destination IN ('application_decision', 'examination_mark', 'other')),
  office VARCHAR(180) NOT NULL,
  post_reference_number VARCHAR(80) NOT NULL,
  post_job_title VARCHAR(180) NOT NULL,
  description TEXT NOT NULL CHECK (char_length(description) BETWEEN 10 AND 10000),
  attachments JSONB NOT NULL DEFAULT '[]'::JSONB CHECK (jsonb_typeof(attachments) = 'array'),
  status VARCHAR(24) NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'under_review', 'resolved', 'rejected')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_recruitment_candidate_claims_owner
  ON public.recruitment_candidate_claims (candidate_id, submitted_at DESC);

ALTER TABLE public.recruitment_candidate_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recruitment_candidate_claims FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fkams_recruitment_candidate_claims ON public.recruitment_candidate_claims;
CREATE POLICY fkams_recruitment_candidate_claims ON public.recruitment_candidate_claims
  FOR ALL
  USING (
    current_setting('fkams.platform_admin', true) = 'true'
    OR current_setting('fkams.auth_lookup', true) = 'true'
  )
  WITH CHECK (
    current_setting('fkams.platform_admin', true) = 'true'
    OR current_setting('fkams.auth_lookup', true) = 'true'
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.recruitment_candidate_claims TO fkams_school_isolation_runtime;
