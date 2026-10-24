DROP POLICY IF EXISTS fkams_recruitment_applications ON public.recruitment_applications;
CREATE POLICY fkams_recruitment_applications ON public.recruitment_applications
  FOR ALL
  USING (
    current_setting('fkams.platform_admin', true) = 'true'
    OR (
      current_setting('fkams.authenticated', true) = 'true'
      AND school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    )
    OR current_setting('fkams.auth_lookup', true) = 'true'
  )
  WITH CHECK (
    current_setting('fkams.platform_admin', true) = 'true'
    OR (
      current_setting('fkams.authenticated', true) = 'true'
      AND school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    )
    OR current_setting('fkams.auth_lookup', true) = 'true'
  );
