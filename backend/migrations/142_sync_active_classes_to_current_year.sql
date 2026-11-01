UPDATE public.classes AS class
SET academic_year = current_year.name
FROM (
  SELECT name
  FROM public.academic_years
  WHERE status = 'active' AND is_current = TRUE
  ORDER BY start_date DESC
  LIMIT 1
) AS current_year
WHERE class.is_active = TRUE
  AND class.academic_year <> current_year.name;