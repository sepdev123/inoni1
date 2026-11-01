CREATE TABLE IF NOT EXISTS schools (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  school_name VARCHAR(180) NOT NULL,
  school_code VARCHAR(40) NOT NULL UNIQUE,
  registration_number VARCHAR(80) NULL UNIQUE,
  province VARCHAR(80) NULL,
  district VARCHAR(80) NULL,
  sector VARCHAR(80) NULL,
  phone VARCHAR(30) NULL,
  email VARCHAR(190) NULL,
  address TEXT NULL,
  status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO schools (school_name, school_code, status)
SELECT 'Forever King Academy', 'FOREVER-KING-ACADEMY', 'active'
WHERE NOT EXISTS (
  SELECT 1 FROM schools
  WHERE school_code = 'DEFAULT' OR school_name = 'Forever King Academy'
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS school_id INT UNSIGNED NULL;
ALTER TABLE classes ADD COLUMN IF NOT EXISTS school_id INT UNSIGNED NULL;
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS school_id INT UNSIGNED NULL;
ALTER TABLE students ADD COLUMN IF NOT EXISTS school_id INT UNSIGNED NULL;
ALTER TABLE student_classes ADD COLUMN IF NOT EXISTS school_id INT UNSIGNED NULL;
ALTER TABLE teacher_assignments ADD COLUMN IF NOT EXISTS school_id INT UNSIGNED NULL;
ALTER TABLE parent_students ADD COLUMN IF NOT EXISTS school_id INT UNSIGNED NULL;
ALTER TABLE applications ADD COLUMN IF NOT EXISTS school_id INT UNSIGNED NULL;
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS school_id INT UNSIGNED NULL;
ALTER TABLE fees ADD COLUMN IF NOT EXISTS school_id INT UNSIGNED NULL;
ALTER TABLE notices ADD COLUMN IF NOT EXISTS school_id INT UNSIGNED NULL;
ALTER TABLE tests ADD COLUMN IF NOT EXISTS school_id INT UNSIGNED NULL;

UPDATE users SET school_id = (SELECT id FROM schools WHERE school_code = 'DEFAULT' OR school_name = 'Forever King Academy' ORDER BY CASE WHEN school_code = 'DEFAULT' THEN 0 ELSE 1 END, id LIMIT 1) WHERE school_id IS NULL;
UPDATE classes SET school_id = (SELECT id FROM schools WHERE school_code = 'DEFAULT' OR school_name = 'Forever King Academy' ORDER BY CASE WHEN school_code = 'DEFAULT' THEN 0 ELSE 1 END, id LIMIT 1) WHERE school_id IS NULL;
UPDATE subjects SET school_id = (SELECT id FROM schools WHERE school_code = 'DEFAULT' OR school_name = 'Forever King Academy' ORDER BY CASE WHEN school_code = 'DEFAULT' THEN 0 ELSE 1 END, id LIMIT 1) WHERE school_id IS NULL;
UPDATE students SET school_id = (SELECT id FROM schools WHERE school_code = 'DEFAULT' OR school_name = 'Forever King Academy' ORDER BY CASE WHEN school_code = 'DEFAULT' THEN 0 ELSE 1 END, id LIMIT 1) WHERE school_id IS NULL;
UPDATE student_classes SET school_id = (SELECT id FROM schools WHERE school_code = 'DEFAULT' OR school_name = 'Forever King Academy' ORDER BY CASE WHEN school_code = 'DEFAULT' THEN 0 ELSE 1 END, id LIMIT 1) WHERE school_id IS NULL;
UPDATE teacher_assignments SET school_id = (SELECT id FROM schools WHERE school_code = 'DEFAULT' OR school_name = 'Forever King Academy' ORDER BY CASE WHEN school_code = 'DEFAULT' THEN 0 ELSE 1 END, id LIMIT 1) WHERE school_id IS NULL;
UPDATE parent_students SET school_id = (SELECT id FROM schools WHERE school_code = 'DEFAULT' OR school_name = 'Forever King Academy' ORDER BY CASE WHEN school_code = 'DEFAULT' THEN 0 ELSE 1 END, id LIMIT 1) WHERE school_id IS NULL;
UPDATE applications SET school_id = (SELECT id FROM schools WHERE school_code = 'DEFAULT' OR school_name = 'Forever King Academy' ORDER BY CASE WHEN school_code = 'DEFAULT' THEN 0 ELSE 1 END, id LIMIT 1) WHERE school_id IS NULL;
UPDATE attendance SET school_id = (SELECT id FROM schools WHERE school_code = 'DEFAULT' OR school_name = 'Forever King Academy' ORDER BY CASE WHEN school_code = 'DEFAULT' THEN 0 ELSE 1 END, id LIMIT 1) WHERE school_id IS NULL;
UPDATE fees SET school_id = (SELECT id FROM schools WHERE school_code = 'DEFAULT' OR school_name = 'Forever King Academy' ORDER BY CASE WHEN school_code = 'DEFAULT' THEN 0 ELSE 1 END, id LIMIT 1) WHERE school_id IS NULL;
UPDATE notices SET school_id = (SELECT id FROM schools WHERE school_code = 'DEFAULT' OR school_name = 'Forever King Academy' ORDER BY CASE WHEN school_code = 'DEFAULT' THEN 0 ELSE 1 END, id LIMIT 1) WHERE school_id IS NULL;
UPDATE tests SET school_id = (SELECT id FROM schools WHERE school_code = 'DEFAULT' OR school_name = 'Forever King Academy' ORDER BY CASE WHEN school_code = 'DEFAULT' THEN 0 ELSE 1 END, id LIMIT 1) WHERE school_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_users_school ON users (school_id);
CREATE INDEX IF NOT EXISTS idx_classes_school ON classes (school_id);
CREATE INDEX IF NOT EXISTS idx_subjects_school ON subjects (school_id);
CREATE INDEX IF NOT EXISTS idx_students_school ON students (school_id);
CREATE INDEX IF NOT EXISTS idx_student_classes_school ON student_classes (school_id);
CREATE INDEX IF NOT EXISTS idx_teacher_assignments_school ON teacher_assignments (school_id);
CREATE INDEX IF NOT EXISTS idx_parent_students_school ON parent_students (school_id);
CREATE INDEX IF NOT EXISTS idx_applications_school ON applications (school_id);
CREATE INDEX IF NOT EXISTS idx_attendance_school ON attendance (school_id);
CREATE INDEX IF NOT EXISTS idx_fees_school ON fees (school_id);
CREATE INDEX IF NOT EXISTS idx_notices_school ON notices (school_id);
CREATE INDEX IF NOT EXISTS idx_tests_school ON tests (school_id);

ALTER TABLE users ADD CONSTRAINT fk_users_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE SET NULL;
ALTER TABLE classes ADD CONSTRAINT fk_classes_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE;
ALTER TABLE subjects ADD CONSTRAINT fk_subjects_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE;
ALTER TABLE students ADD CONSTRAINT fk_students_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE SET NULL;
ALTER TABLE student_classes ADD CONSTRAINT fk_student_classes_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE;
ALTER TABLE teacher_assignments ADD CONSTRAINT fk_teacher_assignments_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE;
ALTER TABLE parent_students ADD CONSTRAINT fk_parent_students_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE;
ALTER TABLE applications ADD CONSTRAINT fk_applications_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE SET NULL;
ALTER TABLE attendance ADD CONSTRAINT fk_attendance_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE;
ALTER TABLE fees ADD CONSTRAINT fk_fees_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE;
ALTER TABLE notices ADD CONSTRAINT fk_notices_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE;
ALTER TABLE tests ADD CONSTRAINT fk_tests_school FOREIGN KEY (school_id) REFERENCES schools(id) ON DELETE CASCADE;
