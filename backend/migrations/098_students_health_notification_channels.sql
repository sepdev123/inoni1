ALTER TABLE health_notifications
  ADD COLUMN IF NOT EXISTS email_status VARCHAR(20) NOT NULL DEFAULT 'not_configured'
  CHECK (email_status IN ('pending','sent','failed','not_configured'));

ALTER TABLE health_notifications
  ADD COLUMN IF NOT EXISTS whatsapp_status VARCHAR(20) NOT NULL DEFAULT 'not_configured'
  CHECK (whatsapp_status IN ('pending','sent','failed','not_configured'));
