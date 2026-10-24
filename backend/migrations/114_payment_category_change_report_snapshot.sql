ALTER TABLE public.payment_category_changes
  ADD COLUMN IF NOT EXISTS report_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb;
