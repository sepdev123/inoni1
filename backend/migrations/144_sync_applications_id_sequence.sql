DO $migration$
DECLARE
  maximum_id BIGINT;
  sequence_value BIGINT;
  sequence_name TEXT;
BEGIN
  LOCK TABLE public.applications IN ACCESS EXCLUSIVE MODE;
  SELECT COALESCE(MAX(id), 0) INTO maximum_id FROM public.applications;
  sequence_name := pg_get_serial_sequence('public.applications', 'id');

  IF sequence_name IS NULL THEN
    RAISE EXCEPTION 'The applications.id column must have an owned sequence.';
  END IF;

  EXECUTE format('SELECT last_value FROM %s', sequence_name::REGCLASS)
    INTO sequence_value;

  IF sequence_value <= maximum_id THEN
    PERFORM setval(sequence_name, maximum_id + 1, FALSE);
  END IF;
END
$migration$;