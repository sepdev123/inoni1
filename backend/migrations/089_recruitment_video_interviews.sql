ALTER TABLE public.recruitment_interviews
  ADD COLUMN IF NOT EXISTS video_question TEXT,
  ADD COLUMN IF NOT EXISTS meeting_url VARCHAR(1000),
  ADD COLUMN IF NOT EXISTS recording_path VARCHAR(500),
  ADD COLUMN IF NOT EXISTS recording_mime_type VARCHAR(100),
  ADD COLUMN IF NOT EXISTS recording_size BIGINT,
  ADD COLUMN IF NOT EXISTS recording_submitted_at TIMESTAMPTZ;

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
    OR (
      current_setting('fkams.auth_lookup', true) = 'true'
      AND status = 'scheduled'
      AND EXISTS (
        SELECT 1
        FROM public.recruitment_applications application
        WHERE application.id = recruitment_interviews.application_id
          AND LOWER(application.email) = LOWER(current_setting('fkams.candidate_email', true))
      )
    )
  );
