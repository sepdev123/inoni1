DROP INDEX IF EXISTS public.classes__name;

CREATE UNIQUE INDEX IF NOT EXISTS school_class_name
  ON public.classes (school_id, name);
