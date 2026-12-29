CREATE TABLE IF NOT EXISTS kitovu_ussd_sessions (
  session_id VARCHAR(128) PRIMARY KEY,
  msisdn VARCHAR(32),
  state JSONB NOT NULL DEFAULT '{}'::JSONB,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '15 minutes',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS kitovu_ussd_sessions_expires_idx
  ON kitovu_ussd_sessions (expires_at);
