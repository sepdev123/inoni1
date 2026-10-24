ALTER TABLE schools ADD COLUMN IF NOT EXISTS contact_person VARCHAR(120) NULL;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS logo_url TEXT NULL;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS about_text TEXT NULL;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS youtube_url TEXT NULL;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS instagram_url TEXT NULL;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS facebook_url TEXT NULL;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS tiktok_url TEXT NULL;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS photo_one_url TEXT NULL;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS photo_two_url TEXT NULL;

CREATE TABLE IF NOT EXISTS school_signup_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(190) NOT NULL,
  code_hash CHAR(64) NOT NULL,
  registration_data JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts SMALLINT NOT NULL DEFAULT 0,
  verified_at TIMESTAMP NULL,
  consumed_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_school_signup_email_created
  ON school_signup_challenges (LOWER(email), created_at DESC);
