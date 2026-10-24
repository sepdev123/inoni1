DO $migration$
DECLARE
  max_record_id BIGINT;
BEGIN
  LOCK TABLE public.behavior_records IN ACCESS EXCLUSIVE MODE;
  SELECT COALESCE(MAX(id), 0) INTO max_record_id FROM public.behavior_records;
  PERFORM setval(
    pg_get_serial_sequence('public.behavior_records', 'id'),
    max_record_id + 1,
    false
  );
END
$migration$;
