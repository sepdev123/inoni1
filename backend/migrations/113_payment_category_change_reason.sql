ALTER TABLE public.payment_category_changes
  ADD COLUMN IF NOT EXISTS reason TEXT NOT NULL DEFAULT '';
