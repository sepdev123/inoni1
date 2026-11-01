DROP POLICY IF EXISTS fkams_school_public_read ON public.schools;

CREATE POLICY fkams_school_public_read ON public.schools
  FOR SELECT
  USING (
    status = 'active'
    OR current_setting('fkams.platform_admin', true) = 'true'
  );