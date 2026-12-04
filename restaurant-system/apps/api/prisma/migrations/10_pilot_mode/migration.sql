-- Go-live Part 4: pilot mode, pause ordering, pilot feedback. Additive only; safe to run more than once.

-- 1. Pilot mode: banner, active-order cap, optional dine-in table allowlist (empty = all tables).
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS pilot_mode boolean NOT NULL DEFAULT false;
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS pilot_max_active_orders integer NOT NULL DEFAULT 15 CHECK (pilot_max_active_orders BETWEEN 1 AND 500);
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS pilot_allowed_tables integer[] NOT NULL DEFAULT '{}'::integer[];
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS pilot_banner_text text NOT NULL DEFAULT 'We''re in early access. Thank you for helping us improve.'
  CHECK (char_length(pilot_banner_text) BETWEEN 1 AND 200);

-- 2. Pause ordering (emergencies): blocks NEW orders only; orders already placed continue.
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS ordering_paused boolean NOT NULL DEFAULT false;
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS ordering_paused_reason text CHECK (ordering_paused_reason IS NULL OR char_length(ordering_paused_reason) <= 200);
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS ordering_paused_until timestamptz;

-- 3. Feedback during the pilot goes to contact_messages with type = 'pilot_feedback'. Phone is optional for it.
ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS type text NOT NULL DEFAULT 'contact' CHECK (type IN ('contact', 'pilot_feedback'));
ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS order_public_id text CHECK (order_public_id IS NULL OR order_public_id ~ '^[A-Z]{2}-[0-9]{1,12}$');
ALTER TABLE contact_messages ALTER COLUMN phone DROP NOT NULL;
CREATE INDEX IF NOT EXISTS ix_contact_messages_open ON contact_messages (created_at DESC) WHERE handled_at IS NULL;
