ALTER TABLE applications
  ADD COLUMN IF NOT EXISTS guardian_type VARCHAR(30),
  ADD COLUMN IF NOT EXISTS mother_email VARCHAR(190),
  ADD COLUMN IF NOT EXISTS father_email VARCHAR(190),
  ADD COLUMN IF NOT EXISTS guardian_name VARCHAR(120),
  ADD COLUMN IF NOT EXISTS guardian_email VARCHAR(190),
  ADD COLUMN IF NOT EXISTS guardian_phone VARCHAR(30),
  ADD COLUMN IF NOT EXISTS primary_parent_role VARCHAR(30);

ALTER TABLE parent_students
  ADD COLUMN IF NOT EXISTS is_primary BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE parent_profiles
  ADD COLUMN IF NOT EXISTS national_id VARCHAR(40);

CREATE UNIQUE INDEX IF NOT EXISTS parent_profiles_national_id_uidx
  ON parent_profiles(national_id)
  WHERE national_id IS NOT NULL;
