CREATE TABLE IF NOT EXISTS teacher_plans (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  school_id INT UNSIGNED NULL,
  teacher_id INT UNSIGNED NOT NULL,
  class_id INT UNSIGNED NOT NULL,
  subject_id INT UNSIGNED NOT NULL,
  academic_year VARCHAR(20) NOT NULL,
  pass_percentage TINYINT UNSIGNED NOT NULL DEFAULT 50,
  guidelines_title VARCHAR(180) NULL,
  guidelines TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY teacher_plan_assignment_year (teacher_id, class_id, subject_id, academic_year),
  FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
  FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS teacher_plan_units (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  school_id INT UNSIGNED NULL,
  plan_id INT UNSIGNED NOT NULL,
  title VARCHAR(180) NOT NULL,
  starts_on DATE NULL,
  ends_on DATE NULL,
  unit_order SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  completed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (plan_id) REFERENCES teacher_plans(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS teacher_plan_subtopics (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  school_id INT UNSIGNED NULL,
  unit_id INT UNSIGNED NOT NULL,
  title VARCHAR(180) NOT NULL,
  subtopic_order SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  completed_at DATETIME NULL,
  score DECIMAL(5,2) NULL,
  score_note TEXT NULL,
  scored_by INT UNSIGNED NULL,
  scored_at DATETIME NULL,
  FOREIGN KEY (unit_id) REFERENCES teacher_plan_units(id) ON DELETE CASCADE,
  FOREIGN KEY (scored_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS teacher_plan_tests (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  school_id INT UNSIGNED NULL,
  unit_id INT UNSIGNED NOT NULL,
  test_id INT UNSIGNED NULL,
  title VARCHAR(180) NOT NULL,
  starts_at DATETIME NULL,
  ends_at DATETIME NULL,
  test_order SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (unit_id) REFERENCES teacher_plan_units(id) ON DELETE CASCADE,
  FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS teacher_plan_appeals (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  school_id INT UNSIGNED NULL,
  plan_id INT UNSIGNED NOT NULL,
  unit_id INT UNSIGNED NULL,
  subtopic_id INT UNSIGNED NULL,
  teacher_id INT UNSIGNED NOT NULL,
  title VARCHAR(180) NOT NULL,
  reason TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  review_note TEXT NULL,
  reviewed_by INT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (plan_id) REFERENCES teacher_plans(id) ON DELETE CASCADE,
  FOREIGN KEY (unit_id) REFERENCES teacher_plan_units(id) ON DELETE SET NULL,
  FOREIGN KEY (subtopic_id) REFERENCES teacher_plan_subtopics(id) ON DELETE SET NULL,
  FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
);

DO $teacher_plan_rls$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'teacher_plans',
    'teacher_plan_units',
    'teacher_plan_subtopics',
    'teacher_plan_tests',
    'teacher_plan_appeals'
  ] LOOP
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (school_id)', 'idx_teacher_plan_school_' || table_name, table_name);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS fkams_school_scope ON public.%I', table_name);
    EXECUTE format(
      'CREATE POLICY fkams_school_scope ON public.%I USING (current_setting(''fkams.platform_admin'', true) = ''true'' OR school_id = NULLIF(current_setting(''fkams.school_id'', true), '''')::INTEGER) WITH CHECK (current_setting(''fkams.platform_admin'', true) = ''true'' OR school_id = NULLIF(current_setting(''fkams.school_id'', true), '''')::INTEGER)',
      table_name
    );
    EXECUTE format('DROP TRIGGER IF EXISTS fkams_assign_school_id ON public.%I', table_name);
    EXECUTE format(
      'CREATE TRIGGER fkams_assign_school_id BEFORE INSERT OR UPDATE OF school_id ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fkams_assign_school_id()',
      table_name
    );
  END LOOP;
END
$teacher_plan_rls$;
