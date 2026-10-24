ALTER TABLE public.teacher_plan_appeals
  ADD COLUMN IF NOT EXISTS score_at_submission DECIMAL(5,2) NULL;
