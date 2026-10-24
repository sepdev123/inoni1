ALTER TABLE public.recruitment_applications
  DROP CONSTRAINT IF EXISTS recruitment_applications_status_check;

ALTER TABLE public.recruitment_applications
  ADD CONSTRAINT recruitment_applications_status_check
  CHECK (status IN ('submitted', 'reviewing', 'reviewed', 'shortlisted', 'rejected', 'hired'));
