DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'users'
      AND column_name = 'role'
      AND data_type = 'USER-DEFINED'
  ) THEN
    ALTER TABLE users ALTER COLUMN role TYPE VARCHAR(40);
  END IF;
END $$;

UPDATE users SET role = 'super_admin' WHERE role = 'super_admin';
UPDATE users SET role = 'school_director' WHERE role = 'school_director';
UPDATE users SET role = 'school_admin' WHERE role = 'school_admin';
