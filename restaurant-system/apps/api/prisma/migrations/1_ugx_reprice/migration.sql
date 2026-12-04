-- One-time data migration: reprice the seed data for Uganda shillings.
--
-- Storage convention (unchanged): *_cents columns hold integer cents, 100 = UGX 1.
-- The original seed values were written as if 2200 meant "22,000", so under that
-- convention the dishes would show as UGX 22. This multiplies the seeded amounts by 1000:
--   Smoked Wagyu Burger  2200      -> 2200000  (UGX 22,000)
--   Double Patty delta    600      ->  600000  (+UGX 6,000)
--   service/delivery fee  300      ->  300000  (UGX 3,000)
--
-- No schema change, no deletes. Only amounts below 100000 cents (UGX 1,000) are touched,
-- so a value that was already entered in shillings is never multiplied twice.
-- order_items / payments / orders are deliberately NOT touched: receipts keep their history.

UPDATE menu_items
SET price_cents = price_cents * 1000
WHERE price_cents > 0 AND price_cents < 100000;

UPDATE menu_item_options
SET price_delta_cents = price_delta_cents * 1000
WHERE price_delta_cents > 0 AND price_delta_cents < 100000;

UPDATE restaurant_settings
SET service_fee_cents  = CASE WHEN service_fee_cents  > 0 AND service_fee_cents  < 100000 THEN service_fee_cents  * 1000 ELSE service_fee_cents  END,
    delivery_fee_cents = CASE WHEN delivery_fee_cents > 0 AND delivery_fee_cents < 100000 THEN delivery_fee_cents * 1000 ELSE delivery_fee_cents END
WHERE id = 1;
