ALTER TABLE public.school_settlements
  DROP CONSTRAINT IF EXISTS school_settlements_status_check;

ALTER TABLE public.school_settlements
  ADD CONSTRAINT school_settlements_status_check
  CHECK (status IN ('pending', 'submitting', 'succeeded', 'failed'));

ALTER TABLE public.school_settlements
  ADD COLUMN IF NOT EXISTS provider_external_id VARCHAR(20),
  ADD COLUMN IF NOT EXISTS provider_transaction_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS uq_school_settlements_provider_external_id
  ON public.school_settlements(provider_external_id)
  WHERE provider_external_id IS NOT NULL;
