-- One-time data migration: photos for the 13 seeded dishes (files in apps/web/public/images/menu, see CREDITS.md).
-- image_url stores the 960w WebP; the web app derives the 480w file from it for small screens.
-- Only dishes WITHOUT a photo are touched, so images uploaded in the admin dashboard are never replaced.
-- No schema change, no deletes.

UPDATE menu_items AS m
SET image_url = v.url
FROM (VALUES
  ('Truffle Ricotta Bruschetta', '/images/menu/truffle-ricotta-bruschetta-960.webp'),
  ('Heirloom Tomato Carpaccio', '/images/menu/heirloom-tomato-carpaccio-960.webp'),
  ('Charred Broccolini Bites', '/images/menu/charred-broccolini-bites-960.webp'),
  ('Heirloom Burrata', '/images/menu/heirloom-burrata-960.webp'),
  ('Smoked Wagyu Burger', '/images/menu/smoked-wagyu-burger-960.webp'),
  ('Charred Wagyu Sando', '/images/menu/charred-wagyu-sando-960.webp'),
  ('Dry-Aged Ribeye 300g', '/images/menu/dry-aged-ribeye-960.webp'),
  ('Smoked Sea Salt Fries', '/images/menu/smoked-sea-salt-fries-960.webp'),
  ('Cold Brew Tonic', '/images/menu/cold-brew-tonic-960.webp'),
  ('Sparkling Mineral', '/images/menu/sparkling-mineral-960.webp'),
  ('Nitro Cold Brew Reserve', '/images/menu/nitro-cold-brew-reserve-960.webp'),
  ('Olive Oil Cake', '/images/menu/olive-oil-cake-960.webp'),
  ('Dark Chocolate Pot de Creme', '/images/menu/dark-chocolate-pot-de-creme-960.webp')
) AS v(name, url)
WHERE m.name = v.name AND m.image_url IS NULL;
