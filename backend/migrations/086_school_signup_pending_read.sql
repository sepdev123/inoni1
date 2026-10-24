DROP POLICY IF EXISTS fkams_school_signup_pending_read ON public.schools;
CREATE POLICY fkams_school_signup_pending_read ON public.schools
  FOR SELECT
  USING (
    status = 'pending'
    AND LOWER(email) = LOWER(NULLIF(current_setting('fkams.school_signup_email', true), ''))
  );
