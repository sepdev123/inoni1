UPDATE public.school_budgets budget
SET status = 'active',
    approved_amount = budget.planned_amount,
    updated_at = CURRENT_TIMESTAMP
WHERE budget.status = 'pending_director'
  AND EXISTS (
    SELECT 1
    FROM public.budget_approvals approval
    WHERE approval.school_id = budget.school_id
      AND approval.budget_id = budget.id
      AND approval.budget_version = budget.version
      AND approval.approver_role = 'accountant'
      AND approval.decision = 'approved'
  )
  AND EXISTS (
    SELECT 1
    FROM public.budget_approvals approval
    WHERE approval.school_id = budget.school_id
      AND approval.budget_id = budget.id
      AND approval.budget_version = budget.version
      AND approval.approver_role = 'school_admin'
      AND approval.decision = 'approved'
  );
