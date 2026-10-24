ALTER TABLE public.budget_notifications
  ADD COLUMN IF NOT EXISTS notification_id BIGINT REFERENCES public.budget_notifications(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  ADD COLUMN IF NOT EXISTS last_attempt_at TIMESTAMP;

CREATE UNIQUE INDEX IF NOT EXISTS idx_budget_notification_channel_delivery
  ON public.budget_notifications (notification_id, channel)
  WHERE notification_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_budget_notification_delivery_queue
  ON public.budget_notifications (channel, status, last_attempt_at, id)
  WHERE notification_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.fkams_reject_budget_history_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $budget_history_immutable$
BEGIN
  RAISE EXCEPTION 'Financial history records are append-only.';
END
$budget_history_immutable$;

DROP TRIGGER IF EXISTS fkams_budget_audit_immutable ON public.budget_audit_events;
CREATE TRIGGER fkams_budget_audit_immutable
  BEFORE UPDATE OR DELETE ON public.budget_audit_events
  FOR EACH ROW EXECUTE FUNCTION public.fkams_reject_budget_history_mutation();

DROP TRIGGER IF EXISTS fkams_budget_approval_immutable ON public.budget_approvals;
CREATE TRIGGER fkams_budget_approval_immutable
  BEFORE UPDATE OR DELETE ON public.budget_approvals
  FOR EACH ROW EXECUTE FUNCTION public.fkams_reject_budget_history_mutation();

DROP TRIGGER IF EXISTS fkams_budget_expense_approval_immutable ON public.budget_expense_approvals;
CREATE TRIGGER fkams_budget_expense_approval_immutable
  BEFORE UPDATE OR DELETE ON public.budget_expense_approvals
  FOR EACH ROW EXECUTE FUNCTION public.fkams_reject_budget_history_mutation();

DROP TRIGGER IF EXISTS fkams_budget_revision_approval_immutable ON public.budget_revision_approvals;
CREATE TRIGGER fkams_budget_revision_approval_immutable
  BEFORE UPDATE OR DELETE ON public.budget_revision_approvals
  FOR EACH ROW EXECUTE FUNCTION public.fkams_reject_budget_history_mutation();

DROP TRIGGER IF EXISTS fkams_budget_payment_immutable ON public.budget_expense_payments;
CREATE TRIGGER fkams_budget_payment_immutable
  BEFORE UPDATE OR DELETE ON public.budget_expense_payments
  FOR EACH ROW EXECUTE FUNCTION public.fkams_reject_budget_history_mutation();

DROP TRIGGER IF EXISTS fkams_budget_payment_reversal_immutable ON public.budget_payment_reversals;
CREATE TRIGGER fkams_budget_payment_reversal_immutable
  BEFORE UPDATE OR DELETE ON public.budget_payment_reversals
  FOR EACH ROW EXECUTE FUNCTION public.fkams_reject_budget_history_mutation();
