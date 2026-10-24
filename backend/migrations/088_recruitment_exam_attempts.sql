ALTER TABLE public.recruitment_positions
  ADD COLUMN IF NOT EXISTS exam_duration_minutes INTEGER NOT NULL DEFAULT 60
    CHECK (exam_duration_minutes BETWEEN 5 AND 180);

ALTER TABLE public.recruitment_test_questions
  ADD COLUMN IF NOT EXISTS correct_option_index INTEGER;
ALTER TABLE public.recruitment_test_questions
  DROP CONSTRAINT IF EXISTS recruitment_test_questions_correct_option_index_check;
ALTER TABLE public.recruitment_test_questions
  ADD CONSTRAINT recruitment_test_questions_correct_option_index_check
  CHECK (
    correct_option_index IS NULL
    OR (
      question_type = 'multiple_choice'
      AND correct_option_index >= 0
      AND correct_option_index < jsonb_array_length(options)
    )
  );

ALTER TABLE public.recruitment_candidate_claims
  ADD COLUMN IF NOT EXISTS school_id INTEGER;

UPDATE public.recruitment_candidate_claims claim
SET school_id = application.school_id
FROM public.recruitment_applications application
WHERE claim.source_application_id = application.id
  AND claim.school_id IS NULL;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'recruitment_candidate_claims_school_id_fkey'
      AND conrelid = 'public.recruitment_candidate_claims'::regclass
  ) THEN
    ALTER TABLE public.recruitment_candidate_claims
      ADD CONSTRAINT recruitment_candidate_claims_school_id_fkey
      FOREIGN KEY (school_id) REFERENCES public.schools(id) ON DELETE CASCADE;
  END IF;
END
$migration$;

ALTER TABLE public.recruitment_candidate_claims
  DROP CONSTRAINT IF EXISTS recruitment_candidate_claims_status_check;

ALTER TABLE public.recruitment_candidate_claims
  ADD CONSTRAINT recruitment_candidate_claims_status_check
  CHECK (status IN ('submitted', 'under_review', 'approved', 'resolved', 'rejected'));

CREATE TABLE IF NOT EXISTS public.recruitment_exam_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES public.recruitment_applications(id) ON DELETE CASCADE,
  position_id BIGINT NOT NULL REFERENCES public.recruitment_positions(id) ON DELETE CASCADE,
  school_id INTEGER NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  candidate_id UUID NOT NULL REFERENCES public.recruitment_candidate_accounts(id) ON DELETE CASCADE,
  attempt_number SMALLINT NOT NULL CHECK (attempt_number > 0),
  retake_claim_id UUID UNIQUE REFERENCES public.recruitment_candidate_claims(id) ON DELETE SET NULL,
  questions_snapshot JSONB NOT NULL CHECK (jsonb_typeof(questions_snapshot) = 'array'),
  answer_data JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (jsonb_typeof(answer_data) = 'object'),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  submitted_at TIMESTAMPTZ,
  status VARCHAR(20) NOT NULL DEFAULT 'in_progress'
    CHECK (status IN ('in_progress', 'submitted', 'expired')),
  auto_score NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (auto_score >= 0),
  written_questions_count INTEGER NOT NULL DEFAULT 0 CHECK (written_questions_count >= 0),
  recording_path VARCHAR(500),
  recording_mime_type VARCHAR(80),
  recording_size BIGINT CHECK (recording_size IS NULL OR recording_size > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (application_id, attempt_number)
);

CREATE INDEX IF NOT EXISTS idx_recruitment_exam_attempts_candidate
  ON public.recruitment_exam_attempts (candidate_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_recruitment_exam_attempts_school
  ON public.recruitment_exam_attempts (school_id, submitted_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_recruitment_exam_attempts_one_active
  ON public.recruitment_exam_attempts (application_id)
  WHERE status = 'in_progress';

ALTER TABLE public.recruitment_exam_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recruitment_exam_attempts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fkams_recruitment_exam_attempts ON public.recruitment_exam_attempts;
CREATE POLICY fkams_recruitment_exam_attempts ON public.recruitment_exam_attempts
  FOR ALL
  USING (
    current_setting('fkams.platform_admin', true) = 'true'
    OR (
      current_setting('fkams.authenticated', true) = 'true'
      AND school_id IS NOT NULL
      AND school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    )
    OR (
      current_setting('fkams.auth_lookup', true) = 'true'
      AND candidate_id::TEXT = current_setting('fkams.candidate_id', true)
    )
  )
  WITH CHECK (
    current_setting('fkams.platform_admin', true) = 'true'
    OR (
      current_setting('fkams.authenticated', true) = 'true'
      AND school_id IS NOT NULL
      AND school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    )
    OR (
      current_setting('fkams.auth_lookup', true) = 'true'
      AND candidate_id::TEXT = current_setting('fkams.candidate_id', true)
    )
  );

DROP POLICY IF EXISTS fkams_recruitment_candidate_claims ON public.recruitment_candidate_claims;
CREATE POLICY fkams_recruitment_candidate_claims ON public.recruitment_candidate_claims
  FOR ALL
  USING (
    current_setting('fkams.platform_admin', true) = 'true'
    OR (
      current_setting('fkams.authenticated', true) = 'true'
      AND school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    )
    OR (
      current_setting('fkams.auth_lookup', true) = 'true'
      AND candidate_id::TEXT = current_setting('fkams.candidate_id', true)
    )
  )
  WITH CHECK (
    current_setting('fkams.platform_admin', true) = 'true'
    OR (
      current_setting('fkams.authenticated', true) = 'true'
      AND school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    )
    OR (
      current_setting('fkams.auth_lookup', true) = 'true'
      AND candidate_id::TEXT = current_setting('fkams.candidate_id', true)
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.recruitment_exam_attempts TO fkams_school_isolation_runtime;
