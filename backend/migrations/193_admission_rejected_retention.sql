ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;

UPDATE public.applications
SET rejected_at = CURRENT_TIMESTAMP
WHERE status = 'rejected' AND rejected_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_applications_rejected_retention
  ON public.applications (rejected_at)
  WHERE status = 'rejected' AND rejected_at IS NOT NULL;
