CREATE TABLE IF NOT EXISTS public.money_tracking_settings (
  school_id INTEGER NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  category VARCHAR(40) NOT NULL
    CHECK (category IN ('school-fees', 'school-feeding', 'transport', 'school-material')),
  threshold_type VARCHAR(20) NOT NULL
    CHECK (threshold_type IN ('amount', 'percentage')),
  threshold_value NUMERIC(12,2) NOT NULL CHECK (threshold_value > 0),
  updated_by INTEGER NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (school_id, category),
  CHECK (threshold_type <> 'percentage' OR threshold_value <= 100)
);

ALTER TABLE public.money_tracking_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.money_tracking_settings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fkams_money_tracking_school ON public.money_tracking_settings;
CREATE POLICY fkams_money_tracking_school ON public.money_tracking_settings
  FOR ALL
  USING (
    school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    OR current_setting('fkams.platform_admin', true) = 'true'
  )
  WITH CHECK (
    school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    OR current_setting('fkams.platform_admin', true) = 'true'
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.money_tracking_settings TO fkams_school_isolation_runtime;
