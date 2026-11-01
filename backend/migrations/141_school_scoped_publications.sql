ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS school_id INTEGER REFERENCES public.schools(id) ON DELETE CASCADE;

UPDATE public.documents AS d
SET school_id = u.school_id
FROM public.users AS u
WHERE d.uploaded_by = u.id
  AND d.school_id IS NULL
  AND u.school_id IS NOT NULL;

UPDATE public.notices AS n
SET school_id = u.school_id
FROM public.users AS u
WHERE n.published_by = u.id
  AND n.school_id IS NULL
  AND u.school_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_documents_school_publications
  ON public.documents (school_id, visibility, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notices_school_publications
  ON public.notices (school_id, audience, published_at DESC);
