DO $migration$
DECLARE
  max_user_id BIGINT;
  sequence_last_value BIGINT;
BEGIN
  LOCK TABLE public.users IN ACCESS EXCLUSIVE MODE;
  SELECT COALESCE(MAX(id), 0) INTO max_user_id FROM public.users;
  SELECT last_value INTO sequence_last_value FROM public.users_id_seq;

  IF sequence_last_value <= max_user_id THEN
    PERFORM setval(
      pg_get_serial_sequence('public.users', 'id'),
      max_user_id + 1,
      false
    );
  END IF;
END
$migration$;
