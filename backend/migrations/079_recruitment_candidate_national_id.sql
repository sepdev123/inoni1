ALTER TABLE public.recruitment_candidate_accounts
  ADD COLUMN IF NOT EXISTS national_id VARCHAR(24);

CREATE UNIQUE INDEX IF NOT EXISTS idx_recruitment_candidate_accounts_national_id
  ON public.recruitment_candidate_accounts (national_id)
  WHERE national_id IS NOT NULL;
