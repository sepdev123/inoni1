ALTER TABLE public.teacher_plan_units
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE public.teacher_plan_subtopics
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE public.teacher_plan_tests
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE public.budget_notifications
  DROP CONSTRAINT IF EXISTS budget_notifications_status_check;

ALTER TABLE public.budget_notifications
  ADD CONSTRAINT budget_notifications_status_check
  CHECK (status IN ('queued', 'sending', 'sent', 'delivered', 'failed'));
