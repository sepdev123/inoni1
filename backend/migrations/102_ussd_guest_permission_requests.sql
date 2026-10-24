ALTER TABLE public.permission_requests
  ALTER COLUMN requester_id DROP NOT NULL;

ALTER TABLE public.permission_requests
  ADD COLUMN IF NOT EXISTS requester_phone VARCHAR(32);
