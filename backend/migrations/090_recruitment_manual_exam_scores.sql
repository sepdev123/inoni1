ALTER TABLE public.recruitment_exam_attempts
  ADD COLUMN IF NOT EXISTS manual_score_data JSONB NOT NULL DEFAULT '{}'::JSONB
    CHECK (jsonb_typeof(manual_score_data) = 'object');
