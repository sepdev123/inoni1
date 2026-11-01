DO $migration$
DECLARE
  max_class_id BIGINT;
  sequence_last_value BIGINT;
  sequence_name TEXT;
BEGIN
  LOCK TABLE public.classes IN ACCESS EXCLUSIVE MODE;
  SELECT COALESCE(MAX(id), 0) INTO max_class_id FROM public.classes;
  sequence_name := pg_get_serial_sequence('public.classes', 'id');

  IF sequence_name IS NULL THEN
    RAISE EXCEPTION 'The classes.id column must have an owned sequence.';
  END IF;

  EXECUTE format('SELECT last_value FROM %s', sequence_name::regclass)
    INTO sequence_last_value;

  IF sequence_last_value <= max_class_id THEN
    PERFORM setval(sequence_name, max_class_id + 1, false);
  END IF;
END
$migration$;
