ALTER TABLE public.budget_notifications
  DROP CONSTRAINT IF EXISTS budget_notifications_status_check;

ALTER TABLE public.budget_notifications
  ADD CONSTRAINT budget_notifications_status_check
  CHECK (status IN ('queued', 'sending', 'sent', 'delivered', 'failed'));
