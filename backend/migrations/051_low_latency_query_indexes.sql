CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_attendance_school_date
  ON public.attendance (school_id, attendance_date);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_notifications_recipient_created
  ON public.notifications (recipient_id, created_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_fees_school_paid_at
  ON public.fees (school_id, paid_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_grades_school_created_at
  ON public.grades (school_id, created_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_behavior_school_created_at
  ON public.behavior_records (school_id, created_at DESC);
