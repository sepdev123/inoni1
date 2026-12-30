ALTER TABLE schools
  ADD COLUMN IF NOT EXISTS public_school_id VARCHAR(20);

CREATE SEQUENCE IF NOT EXISTS schools_public_school_id_seq;

WITH existing_ids AS (
  SELECT COALESCE(MAX(SUBSTRING(public_school_id FROM 4)::BIGINT), 0) AS max_id
  FROM schools
  WHERE public_school_id ~ '^NPS[0-9]+$'
),
numbered_schools AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY id) AS row_number
  FROM schools
  WHERE public_school_id IS NULL
)
UPDATE schools AS school
SET public_school_id = 'NPS' || RIGHT(
  '000000' || (existing_ids.max_id + numbered_schools.row_number)::TEXT,
  GREATEST(6, LENGTH((existing_ids.max_id + numbered_schools.row_number)::TEXT))
)
FROM existing_ids, numbered_schools
WHERE school.id = numbered_schools.id;

SELECT setval(
  'schools_public_school_id_seq',
  COALESCE(MAX(SUBSTRING(public_school_id FROM 4)::BIGINT), 1),
  COUNT(*) > 0
)
FROM schools;

CREATE OR REPLACE FUNCTION next_public_school_id()
RETURNS VARCHAR(20)
LANGUAGE plpgsql
AS $$
DECLARE
  school_number BIGINT;
BEGIN
  school_number := nextval('schools_public_school_id_seq');
  RETURN 'NPS' || LPAD(school_number::TEXT, GREATEST(6, LENGTH(school_number::TEXT)), '0');
END;
$$;

ALTER TABLE schools
  ALTER COLUMN public_school_id SET DEFAULT next_public_school_id(),
  ALTER COLUMN public_school_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS schools_public_school_id_unique
  ON schools (public_school_id);
