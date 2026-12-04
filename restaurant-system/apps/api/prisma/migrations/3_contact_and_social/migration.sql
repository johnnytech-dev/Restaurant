-- Contact details, social links and opening-hours text for the public site, plus the contact form inbox.
-- Additive only: new nullable columns and one new table. Nothing is renamed, dropped or rewritten.

ALTER TABLE restaurant_settings
  ADD COLUMN IF NOT EXISTS contact_phone      text,
  ADD COLUMN IF NOT EXISTS whatsapp_number    text,
  ADD COLUMN IF NOT EXISTS contact_email      text,
  ADD COLUMN IF NOT EXISTS instagram_url      text,
  ADD COLUMN IF NOT EXISTS facebook_url       text,
  ADD COLUMN IF NOT EXISTS tiktok_url         text,
  ADD COLUMN IF NOT EXISTS google_maps_url    text,
  ADD COLUMN IF NOT EXISTS latitude           numeric(9, 6),
  ADD COLUMN IF NOT EXISTS longitude          numeric(9, 6),
  ADD COLUMN IF NOT EXISTS opening_hours_text text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_settings_latitude') THEN
    ALTER TABLE restaurant_settings ADD CONSTRAINT ck_settings_latitude CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_settings_longitude') THEN
    ALTER TABLE restaurant_settings ADD CONSTRAINT ck_settings_longitude CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180);
  END IF;
END $$;

-- Messages from the public contact form (POST /api/contact). handled_at is set by staff when answered.
CREATE TABLE IF NOT EXISTS contact_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  phone       text        NOT NULL CHECK (char_length(phone) BETWEEN 7 AND 20),
  message     text        NOT NULL CHECK (char_length(message) BETWEEN 1 AND 2000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  handled_at  timestamptz
);
CREATE INDEX IF NOT EXISTS ix_contact_messages_open ON contact_messages (created_at DESC) WHERE handled_at IS NULL;
