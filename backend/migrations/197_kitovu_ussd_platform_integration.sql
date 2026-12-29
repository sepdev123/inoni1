ALTER TABLE public.mobile_payment_transactions
  ADD COLUMN IF NOT EXISTS ussd_provider VARCHAR(32);

CREATE INDEX IF NOT EXISTS idx_mobile_payment_kitovu_ussd_school_fees
  ON public.mobile_payment_transactions (initiated_at DESC)
  WHERE channel = 'ussd'
    AND category = 'school-fees'
    AND ussd_provider = 'kitovu';

INSERT INTO public.platform_settings (setting_key, setting_value)
VALUES ('kitovu_ussd_enabled', 'false'::JSONB)
ON CONFLICT (setting_key) DO NOTHING;
