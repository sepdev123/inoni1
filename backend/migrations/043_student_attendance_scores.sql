ALTER TABLE students
  ADD COLUMN IF NOT EXISTS attendance_score SMALLINT NOT NULL DEFAULT 100;

ALTER TABLE attendance
  ADD COLUMN IF NOT EXISTS score_after SMALLINT NOT NULL DEFAULT 100;

WITH scored AS (
  SELECT id,
         CASE WHEN status = 'late' THEN 2 WHEN status = 'absent' THEN 3 ELSE 0 END AS deduction,
         GREATEST(0, 100 - SUM(CASE WHEN status = 'late' THEN 2 WHEN status = 'absent' THEN 3 ELSE 0 END)
           OVER (PARTITION BY student_id ORDER BY attendance_date, id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)) AS score_after
  FROM attendance
)
UPDATE attendance a
SET score_deduction = scored.deduction,
    score_after = scored.score_after
FROM scored
WHERE a.id = scored.id;

UPDATE students s
SET attendance_score = COALESCE(
  (SELECT a.score_after FROM attendance a WHERE a.student_id = s.id ORDER BY a.attendance_date DESC, a.id DESC LIMIT 1),
  100
);
