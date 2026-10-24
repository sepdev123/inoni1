CREATE TABLE IF NOT EXISTS public.mobile_payment_transactions (
  id UUID PRIMARY KEY,
  school_id INTEGER NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  parent_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  student_id INTEGER NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  category VARCHAR(40) NOT NULL
    CHECK (category IN ('school-fees', 'school-feeding', 'transport', 'school-uniform', 'school-material')),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  currency VARCHAR(3) NOT NULL DEFAULT 'RWF',
  phone_number VARCHAR(20) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'successful', 'failed', 'review_required')),
  provider_transaction_id VARCHAR(120) UNIQUE,
  provider_status VARCHAR(60),
  provider_description VARCHAR(500),
  payment_reference VARCHAR(120) UNIQUE,
  initiated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_mobile_payment_transactions_parent
  ON public.mobile_payment_transactions (school_id, parent_id, initiated_at DESC);
CREATE INDEX IF NOT EXISTS idx_mobile_payment_transactions_student
  ON public.mobile_payment_transactions (school_id, student_id, initiated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mobile_payment_transactions_pending_category
  ON public.mobile_payment_transactions (school_id, student_id, category)
  WHERE status = 'pending';

ALTER TABLE public.mobile_payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mobile_payment_transactions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fkams_mobile_payment_school ON public.mobile_payment_transactions;
CREATE POLICY fkams_mobile_payment_school ON public.mobile_payment_transactions
  FOR ALL
  USING (
    school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    OR current_setting('fkams.platform_admin', true) = 'true'
  )
  WITH CHECK (
    school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    OR current_setting('fkams.platform_admin', true) = 'true'
  );

CREATE TRIGGER fkams_assign_school_id
  BEFORE INSERT OR UPDATE OF school_id ON public.mobile_payment_transactions
  FOR EACH ROW EXECUTE FUNCTION public.fkams_assign_school_id();

GRANT SELECT, INSERT, UPDATE ON public.mobile_payment_transactions TO fkams_school_isolation_runtime;
