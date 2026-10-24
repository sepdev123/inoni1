DROP POLICY IF EXISTS fkams_recruitment_test_questions ON public.recruitment_test_questions;
CREATE POLICY fkams_recruitment_test_questions ON public.recruitment_test_questions
  FOR ALL
  USING (
    current_setting('fkams.platform_admin', true) = 'true'
    OR (
      current_setting('fkams.authenticated', true) = 'true'
      AND school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    )
    OR (
      current_setting('fkams.auth_lookup', true) = 'true'
      AND EXISTS (
        SELECT 1
        FROM public.recruitment_applications application
        WHERE application.position_id = recruitment_test_questions.position_id
          AND application.school_id = recruitment_test_questions.school_id
          AND LOWER(application.email) = LOWER(current_setting('fkams.candidate_email', true))
      )
    )
  )
  WITH CHECK (
    current_setting('fkams.platform_admin', true) = 'true'
    OR (
      current_setting('fkams.authenticated', true) = 'true'
      AND school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    )
  );

DROP POLICY IF EXISTS fkams_recruitment_interviews ON public.recruitment_interviews;
CREATE POLICY fkams_recruitment_interviews ON public.recruitment_interviews
  FOR ALL
  USING (
    current_setting('fkams.platform_admin', true) = 'true'
    OR (
      current_setting('fkams.authenticated', true) = 'true'
      AND school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    )
    OR (
      current_setting('fkams.auth_lookup', true) = 'true'
      AND EXISTS (
        SELECT 1
        FROM public.recruitment_applications application
        WHERE application.id = recruitment_interviews.application_id
          AND LOWER(application.email) = LOWER(current_setting('fkams.candidate_email', true))
      )
    )
  )
  WITH CHECK (
    current_setting('fkams.platform_admin', true) = 'true'
    OR (
      current_setting('fkams.authenticated', true) = 'true'
      AND school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    )
  );

DROP POLICY IF EXISTS fkams_recruitment_positions ON public.recruitment_positions;
CREATE POLICY fkams_recruitment_positions ON public.recruitment_positions
  FOR ALL
  USING (
    current_setting('fkams.platform_admin', true) = 'true'
    OR (
      current_setting('fkams.auth_lookup', true) = 'true'
      AND status = 'published'
      AND deadline >= CURRENT_DATE
    )
    OR (
      current_setting('fkams.auth_lookup', true) = 'true'
      AND EXISTS (
        SELECT 1
        FROM public.recruitment_applications application
        WHERE application.position_id = recruitment_positions.id
          AND application.school_id = recruitment_positions.school_id
          AND LOWER(application.email) = LOWER(current_setting('fkams.candidate_email', true))
      )
    )
    OR (
      current_setting('fkams.authenticated', true) = 'true'
      AND school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    )
  )
  WITH CHECK (
    current_setting('fkams.platform_admin', true) = 'true'
    OR (
      current_setting('fkams.authenticated', true) = 'true'
      AND school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    )
  );

DROP POLICY IF EXISTS fkams_candidate_recruitment_school_read ON public.schools;
CREATE POLICY fkams_candidate_recruitment_school_read ON public.schools
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.recruitment_applications application
      WHERE application.school_id = schools.id
        AND LOWER(application.email) = LOWER(current_setting('fkams.candidate_email', true))
        AND current_setting('fkams.auth_lookup', true) = 'true'
    )
  );
