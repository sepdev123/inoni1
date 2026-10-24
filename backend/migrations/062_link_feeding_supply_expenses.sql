ALTER TABLE public.feeding_expenses
  ADD COLUMN IF NOT EXISTS stock_transaction_id BIGINT
  REFERENCES public.feeding_stock_transactions(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_feeding_expenses_stock_transaction
  ON public.feeding_expenses (stock_transaction_id)
  WHERE stock_transaction_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_feeding_stock_transactions_school_date
  ON public.feeding_stock_transactions (school_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_feeding_stock_transactions_school_type_date
  ON public.feeding_stock_transactions (school_id, transaction_type, occurred_at DESC);

WITH candidates AS (
  SELECT expense.id AS expense_id, tx.id AS transaction_id,
    ROW_NUMBER() OVER (
      PARTITION BY tx.id
      ORDER BY ABS(EXTRACT(EPOCH FROM (expense.created_at - tx.created_at))), expense.id
    ) AS transaction_rank,
    COUNT(*) OVER (PARTITION BY tx.id) AS transaction_matches,
    ROW_NUMBER() OVER (
      PARTITION BY expense.id
      ORDER BY ABS(EXTRACT(EPOCH FROM (expense.created_at - tx.created_at))), tx.id
    ) AS expense_rank,
    COUNT(*) OVER (PARTITION BY expense.id) AS expense_matches
  FROM public.feeding_expenses expense
  JOIN public.feeding_stock_transactions tx
    ON tx.school_id = expense.school_id
    AND tx.transaction_type = 'in'
    AND tx.reason <> 'Stock adjustment'
    AND tx.occurred_at = expense.expense_date
    AND expense.amount = tx.quantity * tx.unit_cost
    AND expense.recorded_by = tx.recorded_by
    AND expense.supplier_id IS NOT DISTINCT FROM tx.supplier_id
    AND (
      expense.description = 'Food purchase: ' || tx.reason
      OR expense.description = 'Opening stock: ' || (
        SELECT item.food_name FROM public.feeding_food_items item
        WHERE item.id = tx.food_item_id
      )
    )
  WHERE expense.stock_transaction_id IS NULL
    AND expense.category = 'Food Purchase'
)
UPDATE public.feeding_expenses expense
SET stock_transaction_id = candidates.transaction_id
FROM candidates
WHERE expense.id = candidates.expense_id
  AND candidates.transaction_rank = 1
  AND candidates.expense_rank = 1
  AND candidates.transaction_matches = 1
  AND candidates.expense_matches = 1;
