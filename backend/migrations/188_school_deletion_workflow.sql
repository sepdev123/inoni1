ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS deletion_requested_at TIMESTAMP NULL,
  ADD COLUMN IF NOT EXISTS deletion_due_at TIMESTAMP NULL,
  ADD COLUMN IF NOT EXISTS deletion_requested_by INTEGER NULL REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS deletion_previous_status VARCHAR(40) NULL;

CREATE TABLE IF NOT EXISTS public.school_deletion_otp_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id INTEGER NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  code_hash CHAR(64) NOT NULL,
  attempts SMALLINT NOT NULL DEFAULT 0,
  expires_at TIMESTAMP NOT NULL,
  verified_at TIMESTAMP NULL,
  consumed_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_school_deletion_otp_user_created
  ON public.school_deletion_otp_challenges (user_id, created_at DESC);

ALTER TABLE public.school_deletion_otp_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_deletion_otp_challenges FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fkams_school_deletion_otp_platform_admin
  ON public.school_deletion_otp_challenges;
CREATE POLICY fkams_school_deletion_otp_platform_admin
  ON public.school_deletion_otp_challenges
  FOR ALL
  USING (current_setting('fkams.platform_admin', true) = 'true')
  WITH CHECK (current_setting('fkams.platform_admin', true) = 'true');
