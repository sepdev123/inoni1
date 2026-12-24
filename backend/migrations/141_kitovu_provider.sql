ALTER TABLE public.mobile_payment_transactions
  ADD COLUMN IF NOT EXISTS provider_external_id VARCHAR(20);

CREATE UNIQUE INDEX IF NOT EXISTS uq_mobile_payment_transactions_provider_external_id
  ON public.mobile_payment_transactions(provider_external_id)
  WHERE provider_external_id IS NOT NULL;

ALTER TABLE public.school_settlement_accounts
  ADD COLUMN IF NOT EXISTS payout_rail VARCHAR(20),
  ADD COLUMN IF NOT EXISTS payout_account_identifier VARCHAR(600);
