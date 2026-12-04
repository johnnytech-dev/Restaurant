-- Go-live for Uganda: currency settings, tax mode, local defaults and placeholder prices.
--
-- Money stays integer, in the currency's MINOR UNITS. For UGX (0 decimals) one minor unit is one
-- shilling. Until now amounts were stored as 100 units per shilling; step 1 converts them, exactly once.
-- Column names still say "cents": read them as minor units.

-- 1. Convert stored amounts from 100-per-shilling to 1-per-shilling. Runs only on the first apply:
--    the currency_decimals column it is guarded by is added right after, in this migration.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'restaurant_settings' AND column_name = 'currency_decimals'
  ) THEN
    ALTER TABLE orders DROP CONSTRAINT IF EXISTS ck_orders_total_math;
    -- order_items rows are immutable by design (trigger); allow this one conversion.
    ALTER TABLE order_items DISABLE TRIGGER trg_order_items_no_update;
    UPDATE menu_items          SET price_cents = price_cents / 100;
    UPDATE menu_item_options   SET price_delta_cents = price_delta_cents / 100;
    UPDATE restaurant_settings SET service_fee_cents = service_fee_cents / 100, delivery_fee_cents = delivery_fee_cents / 100;
    UPDATE order_items         SET unit_price_cents = unit_price_cents / 100;
    UPDATE orders              SET subtotal_cents = subtotal_cents / 100, tax_cents = tax_cents / 100,
                                   service_fee_cents = service_fee_cents / 100, delivery_fee_cents = delivery_fee_cents / 100,
                                   total_cents = total_cents / 100;
    UPDATE payments            SET amount_cents = amount_cents / 100;
    ALTER TABLE order_items ENABLE TRIGGER trg_order_items_no_update;
  END IF;
END $$;

-- 2. Currency, tax presentation and local defaults (shown in GET /restaurant, editable in Admin > Settings).
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS currency_code text NOT NULL DEFAULT 'UGX' CHECK (currency_code ~ '^[A-Z]{3}$');
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS currency_symbol text NOT NULL DEFAULT 'UGX' CHECK (char_length(currency_symbol) BETWEEN 1 AND 8);
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS currency_decimals smallint NOT NULL DEFAULT 0 CHECK (currency_decimals BETWEEN 0 AND 3);
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS prices_include_tax boolean NOT NULL DEFAULT false;
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS tax_label text NOT NULL DEFAULT 'VAT' CHECK (char_length(tax_label) BETWEEN 1 AND 20);
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS default_phone_country_code text NOT NULL DEFAULT '+256' CHECK (default_phone_country_code ~ '^\+[1-9][0-9]{0,3}$');
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS locale text NOT NULL DEFAULT 'en-UG' CHECK (locale ~ '^[a-z]{2,3}(-[A-Z]{2})?$');
ALTER TABLE restaurant_settings ADD COLUMN IF NOT EXISTS enabled_mobile_providers text[] NOT NULL DEFAULT ARRAY['MTN', 'AIRTEL']::text[]
  CHECK (enabled_mobile_providers <@ ARRAY['MTN', 'AIRTEL', 'MPESA']::text[]);

-- 3. Orders remember which tax mode they were priced with, so the total check matches it.
--    Existing orders were all priced with tax added on top (false), so they stay valid.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tax_included boolean NOT NULL DEFAULT false;
ALTER TABLE orders DROP CONSTRAINT IF EXISTS ck_orders_total_math;
ALTER TABLE orders ADD CONSTRAINT ck_orders_total_math CHECK (
  total_cents = subtotal_cents + service_fee_cents + delivery_fee_cents + CASE WHEN tax_included THEN 0 ELSE tax_cents END
);

-- 4. Defaults for a fresh database, in minor units: 18% tax (PLACEHOLDER), UGX 3,000 service fee, UGX 5,000 delivery fee.
ALTER TABLE restaurant_settings ALTER COLUMN tax_rate_bps SET DEFAULT 1800;
ALTER TABLE restaurant_settings ALTER COLUMN service_fee_cents SET DEFAULT 3000;
ALTER TABLE restaurant_settings ALTER COLUMN delivery_fee_cents SET DEFAULT 5000;

-- 5. Placeholder prices for go-live (the owner edits them in Admin > Menu). Matched by dish name.
UPDATE restaurant_settings SET tax_rate_bps = 1800, service_fee_cents = 3000, delivery_fee_cents = 5000 WHERE id = 1;
UPDATE menu_items m SET price_cents = v.price
FROM (VALUES
  ('Truffle Ricotta Bruschetta', 18000), ('Heirloom Tomato Carpaccio', 16000), ('Charred Broccolini Bites', 14000), ('Heirloom Burrata', 19000),
  ('Smoked Wagyu Burger', 28000), ('Charred Wagyu Sando', 32000), ('Dry-Aged Ribeye 300g', 48000), ('Smoked Sea Salt Fries', 12000),
  ('Cold Brew Tonic', 8000), ('Sparkling Mineral', 5000), ('Nitro Cold Brew Reserve', 15000),
  ('Olive Oil Cake', 11000), ('Dark Chocolate Pot de Creme', 12000)
) AS v(name, price)
WHERE m.name = v.name;
UPDATE menu_item_options o SET price_delta_cents = v.delta
FROM menu_items m, (VALUES ('Double Patty (350g)', 8000), ('Wagyu Truffle Edition', 12000)) AS v(option_name, delta)
WHERE o.menu_item_id = m.id AND m.name = 'Smoked Wagyu Burger' AND o.name = v.option_name;
