ALTER TABLE medication_records
  ADD COLUMN IF NOT EXISTS dosage_unit VARCHAR(40) NULL
  CHECK (dosage_unit IS NULL OR dosage_unit IN ('mg','mcg','g','mL','L','tablet','capsule','drop','puff','unit','other'));

ALTER TABLE medication_records
  ADD COLUMN IF NOT EXISTS frequency VARCHAR(120) NULL;

ALTER TABLE medication_records
  ADD COLUMN IF NOT EXISTS authorized_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL;
