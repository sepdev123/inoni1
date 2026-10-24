ALTER TABLE public.mobile_payment_transactions
  ALTER COLUMN parent_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS public_status_token_hash VARCHAR(64);

ALTER TABLE public.feeding_finance_payments
  ALTER COLUMN recorded_by DROP NOT NULL;
ALTER TABLE public.transport_finance_payments
  ALTER COLUMN recorded_by DROP NOT NULL;
ALTER TABLE public.uniform_finance_payments
  ALTER COLUMN recorded_by DROP NOT NULL;
ALTER TABLE public.material_finance_payments
  ALTER COLUMN recorded_by DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_mobile_payment_public_status_token
  ON public.mobile_payment_transactions (id, school_id, public_status_token_hash)
  WHERE parent_id IS NULL;
