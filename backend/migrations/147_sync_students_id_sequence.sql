DO $migration$
DECLARE
  maximum_id BIGINT;
  sequence_value BIGINT;
  sequence_name TEXT;
BEGIN
  LOCK TABLE public.students IN ACCESS EXCLUSIVE MODE;
  SELECT COALESCE(MAX(id), 0) INTO maximum_id FROM public.students;
  sequence_name := pg_get_serial_sequence('public.students', 'id');

  IF sequence_name IS NULL THEN
    RAISE EXCEPTION 'The students.id column must have an owned sequence.';
  END IF;

  EXECUTE format('SELECT last_value FROM %s', sequence_name::REGCLASS)
    INTO sequence_value;

  IF sequence_value <= maximum_id THEN
    PERFORM setval(sequence_name, maximum_id + 1, FALSE);
  END IF;
END
$migration$;
