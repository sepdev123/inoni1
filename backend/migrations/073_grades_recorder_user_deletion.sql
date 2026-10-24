ALTER TABLE public.grades
  ALTER COLUMN recorded_by DROP NOT NULL;

DO $$
DECLARE
  recorder_fk RECORD;
BEGIN
  FOR recorder_fk IN
    SELECT DISTINCT constraint_row.conname, constraint_row.confdeltype
    FROM pg_constraint AS constraint_row
    JOIN unnest(constraint_row.conkey) AS key_column(attnum) ON TRUE
    JOIN pg_attribute AS column_row
      ON column_row.attrelid = constraint_row.conrelid
      AND column_row.attnum = key_column.attnum
    WHERE constraint_row.contype = 'f'
      AND constraint_row.conrelid = 'public.grades'::regclass
      AND constraint_row.confrelid = 'public.users'::regclass
      AND column_row.attname = 'recorded_by'
  LOOP
    IF recorder_fk.confdeltype <> 'n' THEN
      EXECUTE format('ALTER TABLE public.grades DROP CONSTRAINT %I', recorder_fk.conname);
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint AS constraint_row
    JOIN unnest(constraint_row.conkey) AS key_column(attnum) ON TRUE
    JOIN pg_attribute AS column_row
      ON column_row.attrelid = constraint_row.conrelid
      AND column_row.attnum = key_column.attnum
    WHERE constraint_row.contype = 'f'
      AND constraint_row.conrelid = 'public.grades'::regclass
      AND constraint_row.confrelid = 'public.users'::regclass
      AND constraint_row.confdeltype = 'n'
      AND column_row.attname = 'recorded_by'
  ) THEN
    ALTER TABLE public.grades
      ADD CONSTRAINT fk_grades_recorded_by_user
      FOREIGN KEY (recorded_by) REFERENCES public.users(id) ON DELETE SET NULL;
  END IF;
END $$;
