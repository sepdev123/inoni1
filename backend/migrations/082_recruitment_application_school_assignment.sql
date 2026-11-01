CREATE OR REPLACE FUNCTION public.fkams_assign_school_id()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $function$
DECLARE
  context_school_id INTEGER;
BEGIN
  context_school_id := NULLIF(current_setting('fkams.school_id', true), '')::INTEGER;

  IF TG_TABLE_NAME = 'recruitment_applications' THEN
    SELECT school_id INTO context_school_id
    FROM public.recruitment_positions
    WHERE id = NEW.position_id;
    IF context_school_id IS NULL THEN
      RAISE EXCEPTION 'A valid recruitment position is required to assign an application to a school.';
    END IF;
    NEW.school_id := context_school_id;
    RETURN NEW;
  END IF;

  IF current_setting('fkams.platform_admin', true) = 'true' THEN
    IF NEW.school_id IS NULL THEN
      SELECT id INTO context_school_id FROM public.schools
      WHERE school_code = 'DEFAULT' OR school_name = 'Forever King Academy'
      ORDER BY CASE WHEN school_code = 'DEFAULT' THEN 0 ELSE 1 END, id LIMIT 1;
      NEW.school_id := context_school_id;
    END IF;
    RETURN NEW;
  END IF;

  IF context_school_id IS NULL THEN
    IF current_setting('fkams.authenticated', true) = 'true' THEN
      RAISE EXCEPTION 'Authenticated users must belong to a school before writing school data.';
    END IF;
    SELECT id INTO context_school_id FROM public.schools
    WHERE school_code = 'DEFAULT' OR school_name = 'Forever King Academy'
    ORDER BY CASE WHEN school_code = 'DEFAULT' THEN 0 ELSE 1 END, id LIMIT 1;
  END IF;
  IF context_school_id IS NULL THEN
    RAISE EXCEPTION 'A school must exist before school data can be written.';
  END IF;
  NEW.school_id := context_school_id;
  RETURN NEW;
END
$function$;

DO $repair$
BEGIN
  PERFORM set_config('fkams.platform_admin', 'true', true);
  UPDATE public.recruitment_applications AS application
  SET school_id = position.school_id
  FROM public.recruitment_positions AS position
  WHERE position.id = application.position_id
    AND application.school_id <> position.school_id;
END
$repair$;
