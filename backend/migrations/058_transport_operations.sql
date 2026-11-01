ALTER TABLE transport_routes ADD COLUMN IF NOT EXISTS school_id INTEGER;
ALTER TABLE transport_routes ADD COLUMN IF NOT EXISTS fare NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE transport_routes ADD COLUMN IF NOT EXISTS current_latitude NUMERIC(10,7);
ALTER TABLE transport_routes ADD COLUMN IF NOT EXISTS current_longitude NUMERIC(10,7);
ALTER TABLE transport_routes ADD COLUMN IF NOT EXISTS location_updated_at TIMESTAMP;
ALTER TABLE transport_routes ADD COLUMN IF NOT EXISTS trip_started_at TIMESTAMP;
ALTER TABLE transport_routes ALTER COLUMN driver_name DROP NOT NULL;
ALTER TABLE transport_routes ALTER COLUMN driver_phone DROP NOT NULL;

UPDATE transport_routes r
SET school_id = COALESCE(
  (SELECT MIN(s.school_id)
   FROM student_transport st
   JOIN students s ON s.id = st.student_id
   WHERE st.route_id = r.id),
  (SELECT id FROM schools
   WHERE school_code = 'DEFAULT' OR school_name = 'Forever King Academy'
   ORDER BY CASE WHEN school_code = 'DEFAULT' THEN 0 ELSE 1 END, id LIMIT 1)
)
WHERE r.school_id IS NULL;

ALTER TABLE transport_routes ALTER COLUMN school_id SET NOT NULL;
ALTER TABLE transport_routes DROP CONSTRAINT IF EXISTS transport_routes_bus_number_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_transport_routes_school_bus
  ON transport_routes (school_id, bus_number);
CREATE INDEX IF NOT EXISTS idx_transport_routes_school ON transport_routes (school_id);

ALTER TABLE student_transport ADD COLUMN IF NOT EXISTS school_id INTEGER;
UPDATE student_transport st
SET school_id = s.school_id
FROM students s
WHERE s.id = st.student_id AND st.school_id IS NULL;
ALTER TABLE student_transport ALTER COLUMN school_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_student_transport_school_route ON student_transport (school_id, route_id);

DO $$
DECLARE
  legacy_route RECORD;
  target_school RECORD;
  cloned_route_id INTEGER;
BEGIN
  FOR legacy_route IN
    SELECT id, name, bus_number, driver_name, driver_phone, capacity, is_active,
      school_id, fare, current_latitude, current_longitude, location_updated_at, trip_started_at
    FROM transport_routes
  LOOP
    FOR target_school IN
      SELECT DISTINCT school_id FROM student_transport
      WHERE route_id = legacy_route.id AND school_id <> legacy_route.school_id
    LOOP
      INSERT INTO transport_routes
        (name, bus_number, driver_name, driver_phone, capacity, is_active, school_id,
         fare, current_latitude, current_longitude, location_updated_at, trip_started_at)
      VALUES
        (legacy_route.name, legacy_route.bus_number, legacy_route.driver_name,
         legacy_route.driver_phone, legacy_route.capacity, legacy_route.is_active,
         target_school.school_id, legacy_route.fare, legacy_route.current_latitude,
         legacy_route.current_longitude, legacy_route.location_updated_at, legacy_route.trip_started_at)
      RETURNING id INTO cloned_route_id;

      UPDATE student_transport SET route_id = cloned_route_id
      WHERE route_id = legacy_route.id AND school_id = target_school.school_id;
    END LOOP;
  END LOOP;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_transport_routes_school') THEN
    ALTER TABLE transport_routes
      ADD CONSTRAINT fk_transport_routes_school
      FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_student_transport_school') THEN
    ALTER TABLE student_transport
      ADD CONSTRAINT fk_student_transport_school
      FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE;
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS transport_daily_status (
  school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  service_date DATE NOT NULL DEFAULT CURRENT_DATE,
  morning_status VARCHAR(20) NOT NULL DEFAULT 'not_reported'
    CHECK (morning_status IN ('not_reported', 'on_bus', 'not_using')),
  trip_status VARCHAR(20) NOT NULL DEFAULT 'waiting'
    CHECK (trip_status IN ('waiting', 'on_road', 'gethome')),
  route_id INTEGER NULL REFERENCES transport_routes(id) ON DELETE SET NULL,
  updated_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (school_id, student_id, service_date)
);

CREATE INDEX IF NOT EXISTS idx_transport_daily_school_date_status
  ON transport_daily_status (school_id, service_date, morning_status, trip_status);
CREATE INDEX IF NOT EXISTS idx_transport_daily_route_date
  ON transport_daily_status (school_id, route_id, service_date);

ALTER TABLE transport_routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE transport_routes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fkams_transport_routes_school ON transport_routes;
CREATE POLICY fkams_transport_routes_school ON transport_routes
  FOR ALL
  USING (
    school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    OR current_setting('fkams.platform_admin', true) = 'true'
  )
  WITH CHECK (
    school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    OR current_setting('fkams.platform_admin', true) = 'true'
  );

ALTER TABLE student_transport ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_transport FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fkams_student_transport_school ON student_transport;
CREATE POLICY fkams_student_transport_school ON student_transport
  FOR ALL
  USING (
    school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    OR current_setting('fkams.platform_admin', true) = 'true'
  )
  WITH CHECK (
    school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    OR current_setting('fkams.platform_admin', true) = 'true'
  );

ALTER TABLE transport_daily_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE transport_daily_status FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fkams_transport_daily_school ON transport_daily_status;
CREATE POLICY fkams_transport_daily_school ON transport_daily_status
  FOR ALL
  USING (
    school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    OR current_setting('fkams.platform_admin', true) = 'true'
  )
  WITH CHECK (
    school_id = NULLIF(current_setting('fkams.school_id', true), '')::INTEGER
    OR current_setting('fkams.platform_admin', true) = 'true'
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON transport_routes TO fkams_school_isolation_runtime;
GRANT USAGE, SELECT ON SEQUENCE transport_routes_id_seq TO fkams_school_isolation_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON student_transport TO fkams_school_isolation_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON transport_daily_status TO fkams_school_isolation_runtime;
