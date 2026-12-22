ALTER TABLE users ADD COLUMN IF NOT EXISTS employee_number VARCHAR(40);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_employee_number
  ON users(employee_number)
  WHERE employee_number IS NOT NULL;

CREATE SEQUENCE IF NOT EXISTS users_employee_number_seq;

WITH existing_max AS (
  SELECT COALESCE(MAX((regexp_replace(employee_number, '[^0-9]', '', 'g'))::BIGINT), 0) AS max_number
  FROM users
  WHERE employee_number LIKE 'NPS %'
),
ordered AS (
  SELECT u.id, existing_max.max_number + ROW_NUMBER() OVER (ORDER BY u.id) AS rn
  FROM users u CROSS JOIN existing_max
  WHERE u.employee_number IS NULL
     OR u.employee_number NOT LIKE 'NPS %'
)
UPDATE users u
SET employee_number = 'NPS ' || LPAD(ordered.rn::text, 7, '0')
FROM ordered
WHERE u.id = ordered.id;

DO $$
DECLARE
  max_number BIGINT;
BEGIN
  SELECT COALESCE(MAX((regexp_replace(employee_number, '[^0-9]', '', 'g'))::BIGINT), 0)
  INTO max_number
  FROM users
  WHERE employee_number LIKE 'NPS %';
  PERFORM setval('users_employee_number_seq', GREATEST(max_number, 1), max_number > 0);
END $$;

CREATE OR REPLACE FUNCTION assign_user_employee_number()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.employee_number IS NULL OR BTRIM(NEW.employee_number) = '' THEN
    NEW.employee_number := 'NPS ' || LPAD(nextval('users_employee_number_seq')::text, 7, '0');
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS users_assign_employee_number ON users;
CREATE TRIGGER users_assign_employee_number
  BEFORE INSERT ON users
  FOR EACH ROW EXECUTE FUNCTION assign_user_employee_number();

UPDATE teacher_profiles tp
SET employee_number = u.employee_number
FROM users u
WHERE tp.user_id = u.id
  AND u.employee_number IS NOT NULL;
