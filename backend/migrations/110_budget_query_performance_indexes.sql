CREATE INDEX IF NOT EXISTS idx_school_budgets_school_created
  ON public.school_budgets (school_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_budget_expenses_school_created
  ON public.budget_expenses (school_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_budget_expense_payments_expense_school
  ON public.budget_expense_payments (expense_id, school_id, paid_at DESC);

CREATE INDEX IF NOT EXISTS idx_budget_notifications_school_created
  ON public.budget_notifications (school_id, created_at DESC, id DESC);