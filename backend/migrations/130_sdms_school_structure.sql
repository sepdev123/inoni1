CREATE TABLE IF NOT EXISTS sdms (
  id BIGSERIAL PRIMARY KEY,
  school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  entry_type VARCHAR(20) NOT NULL CHECK (entry_type IN ('school', 'class')),
  school_type VARCHAR(20) NULL CHECK (school_type IN ('private', 'public', 'hybrid')),
  category_code VARCHAR(40) NULL,
  category_name VARCHAR(100) NULL,
  program_code VARCHAR(40) NULL,
  program_name VARCHAR(180) NULL,
  level_code VARCHAR(20) NULL,
  class_id INTEGER NULL REFERENCES classes(id) ON DELETE CASCADE,
  class_name VARCHAR(100) NULL,
  base_class VARCHAR(100) NULL,
  suffix VARCHAR(5) NULL,
  room_group VARCHAR(120) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'rejected')),
  configuration JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    (entry_type = 'school' AND class_id IS NULL)
    OR (entry_type = 'class' AND class_id IS NOT NULL AND class_name IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sdms_school_config
  ON sdms (school_id) WHERE entry_type = 'school';
CREATE UNIQUE INDEX IF NOT EXISTS idx_sdms_school_class
  ON sdms (school_id, class_id) WHERE entry_type = 'class';
CREATE INDEX IF NOT EXISTS idx_sdms_school_category
  ON sdms (school_id, category_code, program_code, level_code);

INSERT INTO sdms (school_id, entry_type, category_code, category_name, level_code, class_id, class_name, base_class, status)
SELECT c.school_id, 'class', 'other', 'Other classes', c.name, c.id, c.name, c.name, 'active'
FROM classes c
WHERE c.school_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM sdms d WHERE d.class_id = c.id AND d.entry_type = 'class');

ALTER TABLE subjects
  ADD COLUMN IF NOT EXISTS report_max_score NUMERIC(6, 2) NOT NULL DEFAULT 100;
