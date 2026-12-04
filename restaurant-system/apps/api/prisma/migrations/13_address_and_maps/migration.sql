-- Address, Google Maps link and coordinates from the owner. Safe to run more than once: each value is filled only
-- while it is empty (or still the setup placeholder), so later edits in Admin > Settings are never overwritten.
UPDATE restaurant_settings SET address = 'Plot 1469 Ggaba Road, Kampala'
 WHERE id = 1 AND (btrim(address) = '' OR address ILIKE 'Update with your restaurant address%');
-- Google Maps place link (tracking parameters ?entry=…&g_ep=… removed; it opens the same place).
UPDATE restaurant_settings
   SET google_maps_url = 'https://www.google.com/maps/place/Cavendish+University+Uganda/@0.3012101,32.5909108,17z/data=!3m1!4b1!4m6!3m5!1s0x177dbc67ddc9e6ad:0x8814787937ee280!8m2!3d0.3012047!4d32.5934857!16s%2Fm%2F0hhrqq7'
 WHERE id = 1 AND (google_maps_url IS NULL OR btrim(google_maps_url) = '');
-- Coordinates of that place (from the link: !3d0.3012047!4d32.5934857), used for search results.
UPDATE restaurant_settings SET latitude = 0.301205, longitude = 32.593486
 WHERE id = 1 AND latitude IS NULL AND longitude IS NULL;
