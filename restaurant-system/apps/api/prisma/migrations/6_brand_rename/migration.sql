-- Brand rename: "Atelier Bistro" -> "Studio Cafe" (see packages/shared/src/brand.ts).
-- Safe to run more than once: each statement only changes rows that still have the old values.
-- History is kept: orders placed before the rename keep their original order number.

-- 1. The restaurant's name (only if it is still the old default; a name you set yourself is kept).
UPDATE restaurant_settings SET name = 'Studio Cafe' WHERE name = 'Atelier Bistro';
ALTER TABLE restaurant_settings ALTER COLUMN name SET DEFAULT 'Studio Cafe';

-- Other settings text that mentions the old name.
UPDATE restaurant_settings SET address = replace(address, 'Atelier Bistro', 'Studio Cafe') WHERE address LIKE '%Atelier Bistro%';
UPDATE restaurant_settings SET opening_hours_text = replace(opening_hours_text, 'Atelier Bistro', 'Studio Cafe') WHERE opening_hours_text LIKE '%Atelier Bistro%';
UPDATE restaurant_settings SET contact_email = replace(contact_email, '@atelierbistro.', '@studiocafe.') WHERE contact_email LIKE '%@atelierbistro.%';

-- 2. New order numbers start with "SC-". The same sequence continues, so numbers never repeat.
ALTER TABLE orders ALTER COLUMN public_id SET DEFAULT ('SC-' || nextval('order_public_id_seq')::text);

-- 3. Demo staff accounts move to the new email domain (skipped if the new address already exists).
UPDATE users u
SET email = replace(u.email::text, '@atelier.test', '@studiocafe.test')
WHERE u.email::text LIKE '%@atelier.test'
  AND NOT EXISTS (SELECT 1 FROM users other WHERE other.email = replace(u.email::text, '@atelier.test', '@studiocafe.test'));
