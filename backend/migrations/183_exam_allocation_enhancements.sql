ALTER TABLE examination_sessions
  ADD COLUMN IF NOT EXISTS subject_id INTEGER NULL;

ALTER TABLE examination_rooms
  ADD COLUMN IF NOT EXISTS is_broken BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE students
  ADD COLUMN IF NOT EXISTS accessibility_needs TEXT NULL;

CREATE TABLE IF NOT EXISTS examination_session_invigilators (
  examination_session_id BIGINT NOT NULL REFERENCES examination_sessions(id) ON DELETE CASCADE,
  teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_id BIGINT NULL REFERENCES examination_rooms(id) ON DELETE CASCADE,
  school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  PRIMARY KEY (examination_session_id, teacher_id, room_id)
);

CREATE TABLE IF NOT EXISTS exam_room_seats (
  school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  room_id BIGINT NOT NULL REFERENCES examination_rooms(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL CHECK (row_number > 0),
  seat_number INTEGER NOT NULL CHECK (seat_number > 0),
  is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  is_broken BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (school_id, room_id, row_number, seat_number)
);

ALTER TABLE examination_session_invigilators ENABLE ROW LEVEL SECURITY;
ALTER TABLE examination_session_invigilators FORCE ROW LEVEL SECURITY;
ALTER TABLE exam_room_seats ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_room_seats FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname='public'
      AND tablename='examination_session_invigilators'
      AND policyname='examination_session_invigilators_school_isolation'
  ) THEN
    CREATE POLICY examination_session_invigilators_school_isolation
      ON examination_session_invigilators
      USING (current_setting('fkams.platform_admin', true) = 'true'
        OR school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER)
      WITH CHECK (current_setting('fkams.platform_admin', true) = 'true'
        OR school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname='public'
      AND tablename='exam_room_seats'
      AND policyname='exam_room_seats_school_isolation'
  ) THEN
    CREATE POLICY exam_room_seats_school_isolation
      ON exam_room_seats
      USING (current_setting('fkams.platform_admin', true) = 'true'
        OR school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER)
      WITH CHECK (current_setting('fkams.platform_admin', true) = 'true'
        OR school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER);
  END IF;
END $$;
