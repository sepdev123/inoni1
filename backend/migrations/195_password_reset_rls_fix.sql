DO $$
DECLARE
  default_school_id INTEGER;
BEGIN
  SELECT id INTO default_school_id FROM public.schools ORDER BY id LIMIT 1;
  IF default_school_id IS NULL THEN
    RETURN;
  END IF;

  DROP POLICY IF EXISTS fkams_school_scope ON public.users;
  EXECUTE format(
    'CREATE POLICY fkams_school_scope ON public.users
      USING (
        current_setting(''fkams.platform_admin'', true) = ''true''
        OR current_setting(''fkams.auth_lookup'', true) = ''true''
        OR (
          current_setting(''fkams.password_reset'', true) = ''true''
          AND id = NULLIF(current_setting(''fkams.user_id'', true), '''')::INTEGER
        )
        OR school_id = COALESCE(
          NULLIF(current_setting(''fkams.school_id'', true), '''')::INTEGER,
          CASE WHEN current_setting(''fkams.authenticated'', true) = ''true'' THEN -1 ELSE %s END
        )
      )
      WITH CHECK (
        current_setting(''fkams.platform_admin'', true) = ''true''
        OR (
          current_setting(''fkams.password_reset'', true) = ''true''
          AND id = NULLIF(current_setting(''fkams.user_id'', true), '''')::INTEGER
        )
        OR school_id = COALESCE(
          NULLIF(current_setting(''fkams.school_id'', true), '''')::INTEGER,
          CASE WHEN current_setting(''fkams.authenticated'', true) = ''true'' THEN -1 ELSE %s END
        )
      )',
    default_school_id,
    default_school_id
  );
END $$;
