ALTER TABLE public.ai_knowledge_gaps
  DROP CONSTRAINT IF EXISTS ai_knowledge_gaps_status_check;

ALTER TABLE public.ai_knowledge_gaps
  ADD CONSTRAINT ai_knowledge_gaps_status_check
  CHECK (status IN ('pending', 'approved', 'rejected', 'learned'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_knowledge_gaps_learned_question
  ON public.ai_knowledge_gaps (school_id, LOWER(question))
  WHERE status = 'learned';

CREATE INDEX IF NOT EXISTS idx_ai_knowledge_gaps_school_learned_created
  ON public.ai_knowledge_gaps (school_id, created_at DESC)
  WHERE status = 'learned';

GRANT DELETE ON public.ai_knowledge_gaps TO fkams_school_isolation_runtime;
