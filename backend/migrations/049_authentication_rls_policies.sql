ALTER TABLE public.otp_challenges ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fkams_auth_lookup ON public.otp_challenges;
CREATE POLICY fkams_auth_lookup ON public.otp_challenges
  FOR ALL
  USING (
    current_setting('fkams.platform_admin', true) = 'true'
    OR current_setting('fkams.auth_lookup', true) = 'true'
    OR EXISTS (
      SELECT 1
      FROM public.users u
      WHERE u.id = otp_challenges.user_id
        AND u.school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    )
  )
  WITH CHECK (
    current_setting('fkams.platform_admin', true) = 'true'
    OR current_setting('fkams.auth_lookup', true) = 'true'
    OR EXISTS (
      SELECT 1
      FROM public.users u
      WHERE u.id = otp_challenges.user_id
        AND u.school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    )
  );

ALTER TABLE public.school_signup_challenges ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fkams_auth_lookup ON public.school_signup_challenges;
CREATE POLICY fkams_auth_lookup ON public.school_signup_challenges
  FOR ALL
  USING (
    current_setting('fkams.platform_admin', true) = 'true'
    OR current_setting('fkams.auth_lookup', true) = 'true'
  )
  WITH CHECK (
    current_setting('fkams.platform_admin', true) = 'true'
    OR current_setting('fkams.auth_lookup', true) = 'true'
  );

ALTER TABLE public.audit_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fkams_auth_lookup ON public.audit_sessions;
CREATE POLICY fkams_auth_lookup ON public.audit_sessions
  FOR ALL
  USING (
    current_setting('fkams.platform_admin', true) = 'true'
    OR current_setting('fkams.auth_lookup', true) = 'true'
    OR EXISTS (
      SELECT 1
      FROM public.users u
      WHERE u.id = audit_sessions.user_id
        AND u.school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    )
  )
  WITH CHECK (
    current_setting('fkams.platform_admin', true) = 'true'
    OR current_setting('fkams.auth_lookup', true) = 'true'
    OR EXISTS (
      SELECT 1
      FROM public.users u
      WHERE u.id = audit_sessions.user_id
        AND u.school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    )
  );
