CREATE TABLE IF NOT EXISTS public.recruitment_candidate_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(190) NOT NULL UNIQUE,
  phone VARCHAR(40),
  national_id VARCHAR(24) NOT NULL,
  full_name VARCHAR(160) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_recruitment_candidate_accounts_phone
  ON public.recruitment_candidate_accounts (phone);

ALTER TABLE public.recruitment_candidate_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recruitment_candidate_accounts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fkams_recruitment_candidate_accounts ON public.recruitment_candidate_accounts;
CREATE POLICY fkams_recruitment_candidate_accounts ON public.recruitment_candidate_accounts
  FOR ALL
  USING (
    current_setting('fkams.platform_admin', true) = 'true'
    OR current_setting('fkams.auth_lookup', true) = 'true'
  )
  WITH CHECK (
    current_setting('fkams.platform_admin', true) = 'true'
    OR current_setting('fkams.auth_lookup', true) = 'true'
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.recruitment_candidate_accounts TO fkams_school_isolation_runtime;
