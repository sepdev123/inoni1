CREATE TABLE IF NOT EXISTS academic_year_archives (
  id INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  academic_year_id INT UNSIGNED NOT NULL UNIQUE,
  archive_name VARCHAR(100) NOT NULL,
  archive_status ENUM('ready', 'preview', 'active') NOT NULL DEFAULT 'ready',
  archive_note VARCHAR(500) NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (academic_year_id) REFERENCES academic_years(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
