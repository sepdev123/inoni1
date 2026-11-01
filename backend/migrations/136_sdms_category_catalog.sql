CREATE TABLE IF NOT EXISTS public.sdms_category_catalog (
  category_code VARCHAR(40) PRIMARY KEY,
  category_name VARCHAR(100) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sdms_category_catalog_name
  ON public.sdms_category_catalog (LOWER(category_name));

INSERT INTO public.sdms_category_catalog (category_code, category_name)
VALUES
  ('nursery', 'Nursery'),
  ('lower_primary', 'Lower Primary'),
  ('upper_primary', 'Upper Primary'),
  ('olevel', 'O Level'),
  ('alevel', 'A Level'),
  ('tvet', 'TVET'),
  ('ttc', 'TTC')
ON CONFLICT (category_code) DO NOTHING;

ALTER TABLE public.sdms_category_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sdms_category_catalog FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fkams_platform_admin_only ON public.sdms_category_catalog;
CREATE POLICY fkams_platform_admin_only ON public.sdms_category_catalog
  FOR ALL
  USING (current_setting('fkams.platform_admin', true) = 'true')
  WITH CHECK (current_setting('fkams.platform_admin', true) = 'true');

GRANT SELECT, INSERT, UPDATE ON public.sdms_category_catalog TO fkams_school_isolation_runtime;
