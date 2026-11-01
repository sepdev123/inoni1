DO $rename_default_school$
DECLARE
  default_school RECORD;
  regular_school_code TEXT;
  code_suffix INTEGER;
BEGIN
  FOR default_school IN
    SELECT id FROM public.schools WHERE school_code = 'DEFAULT'
  LOOP
    regular_school_code := 'FOREVER-KING-ACADEMY-' || default_school.id;
    code_suffix := 1;
    WHILE EXISTS (
      SELECT 1 FROM public.schools
      WHERE school_code = regular_school_code AND id <> default_school.id
    ) LOOP
      regular_school_code := 'FOREVER-KING-ACADEMY-' || default_school.id || '-' || code_suffix;
      code_suffix := code_suffix + 1;
    END LOOP;

    UPDATE public.schools
    SET school_name = 'Forever King Academy',
        school_code = regular_school_code,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = default_school.id;
  END LOOP;
END
$rename_default_school$;
