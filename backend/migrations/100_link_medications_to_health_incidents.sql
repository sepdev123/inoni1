ALTER TABLE medication_records
  ADD COLUMN IF NOT EXISTS incident_id BIGINT NULL REFERENCES health_incidents(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS medication_records_incident_idx
  ON medication_records (school_id, incident_id, created_at DESC)
  WHERE incident_id IS NOT NULL;
