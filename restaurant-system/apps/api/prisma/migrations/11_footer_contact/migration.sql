-- Footer contact details. Safe to run more than once: columns are added only if missing, values are filled only
-- where nothing has been entered yet, and the address is cleared only while it still holds the setup placeholder.

-- 1. Contact columns (already added by 3_contact_and_social on existing databases; no-ops there).
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS contact_phone      text;
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS whatsapp_number    text;
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS contact_email      text;
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS instagram_url      text;
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS facebook_url       text;
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS tiktok_url         text;
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS google_maps_url    text;
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS opening_hours_text text;

-- 2. Phone, WhatsApp and hours (only where still empty, so an admin's later edits are never overwritten).
UPDATE restaurant_settings SET contact_phone = '+256709477864'
 WHERE id = 1 AND (contact_phone IS NULL OR btrim(contact_phone) = '');
UPDATE restaurant_settings SET whatsapp_number = '+256709477864'
 WHERE id = 1 AND (whatsapp_number IS NULL OR btrim(whatsapp_number) = '');
UPDATE restaurant_settings SET opening_hours_text = 'Daily 11:00-22:00'
 WHERE id = 1 AND (opening_hours_text IS NULL OR btrim(opening_hours_text) = '' OR opening_hours_text = 'Mon–Sun 11:00–22:00');

-- 3. Never show setup placeholder text to customers: clear the address while it is still the placeholder.
UPDATE restaurant_settings SET address = ''
 WHERE address ILIKE 'Update with your restaurant address%';
ALTER TABLE restaurant_settings ALTER COLUMN address SET DEFAULT '';
