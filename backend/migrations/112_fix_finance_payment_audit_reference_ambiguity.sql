CREATE OR REPLACE FUNCTION public.fkams_audit_finance_payment()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  payment_row JSONB;
  payment_school_id INTEGER;
  payment_student_id INTEGER;
  payment_amount NUMERIC(12,2);
  payment_reference_value VARCHAR(120);
  payment_id_value VARCHAR(80);
  actor_id_value INTEGER;
  actor_name_value VARCHAR(120);
  actor_role_value VARCHAR(40);
  payment_channel VARCHAR(24);
BEGIN
  payment_row := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  payment_id_value := payment_row->>'id';
  payment_school_id := NULLIF(payment_row->>'school_id', '')::INTEGER;
  payment_student_id := NULLIF(payment_row->>'student_id', '')::INTEGER;
  payment_amount := NULLIF(payment_row->>'amount', '')::NUMERIC;
  payment_reference_value := LEFT(payment_row->>'reference', 120);
  payment_channel := CASE WHEN payment_reference_value LIKE 'AT-%' THEN (
    SELECT mobile_txn.channel
    FROM public.mobile_payment_transactions AS mobile_txn
    WHERE mobile_txn.id::TEXT = SUBSTRING(payment_reference_value FROM 4)
    LIMIT 1
  ) ELSE 'manual' END;
  payment_channel := COALESCE(payment_channel, 'web');

  IF payment_school_id IS NULL AND payment_student_id IS NOT NULL THEN
    SELECT student.school_id INTO payment_school_id
    FROM public.students AS student
    WHERE student.id = payment_student_id
    LIMIT 1;
  END IF;

  IF payment_channel IN ('web', 'ussd') THEN
    actor_name_value := 'Africa''s Talking';
    actor_role_value := 'payment_provider';
  ELSE
    actor_id_value := NULLIF(current_setting('fkams.user_id', true), '')::INTEGER;
    IF actor_id_value IS NOT NULL THEN
      SELECT app_user.full_name, app_user.role INTO actor_name_value, actor_role_value
      FROM public.users AS app_user
      WHERE app_user.id = actor_id_value
      LIMIT 1;
    END IF;
  END IF;

  INSERT INTO public.platform_finance_payment_events (
    school_id, student_id, category, payment_table, payment_id,
    amount, reference, event_type, channel, actor_id, actor_name, actor_role
  ) VALUES (
    payment_school_id, payment_student_id, TG_ARGV[0], TG_TABLE_NAME, payment_id_value,
    payment_amount, payment_reference_value,
    CASE WHEN TG_OP = 'DELETE' THEN 'cancelled' ELSE 'recorded' END,
    payment_channel, actor_id_value, actor_name_value, actor_role_value
  );

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
