-- Allergens: the 12 tracked allergens and which dishes contain them.
-- Additive only: two new tables. Safe to run more than once (IF NOT EXISTS / ON CONFLICT DO NOTHING).

CREATE TABLE IF NOT EXISTS allergens (
  id    smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code  text NOT NULL UNIQUE CHECK (code ~ '^[a-z_]+$'),
  name  text NOT NULL
);

CREATE TABLE IF NOT EXISTS menu_item_allergens (
  menu_item_id uuid     NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  allergen_id  smallint NOT NULL REFERENCES allergens(id)  ON DELETE CASCADE,
  PRIMARY KEY (menu_item_id, allergen_id)
);
CREATE INDEX IF NOT EXISTS ix_menu_item_allergens_allergen ON menu_item_allergens (allergen_id);

INSERT INTO allergens (code, name) VALUES
  ('gluten', 'Gluten'),
  ('dairy', 'Dairy'),
  ('eggs', 'Eggs'),
  ('peanuts', 'Peanuts'),
  ('tree_nuts', 'Tree nuts'),
  ('soy', 'Soy'),
  ('fish', 'Fish'),
  ('shellfish', 'Shellfish'),
  ('sesame', 'Sesame'),
  ('mustard', 'Mustard'),
  ('celery', 'Celery'),
  ('sulphites', 'Sulphites')
ON CONFLICT (code) DO NOTHING;

-- Starting values for the seeded dishes, matched by dish name.
-- TO BE CONFIRMED BY THE KITCHEN: these come from the dish descriptions and are not a verified
-- allergen declaration. Review them (and add any new dishes) before relying on them.
INSERT INTO menu_item_allergens (menu_item_id, allergen_id)
SELECT m.id, a.id
FROM (VALUES
  ('Truffle Ricotta Bruschetta', 'gluten'),
  ('Truffle Ricotta Bruschetta', 'dairy'),
  ('Heirloom Tomato Carpaccio', 'sulphites'),
  ('Charred Broccolini Bites', 'sesame'),
  ('Heirloom Burrata', 'dairy'),
  ('Smoked Wagyu Burger', 'gluten'),
  ('Smoked Wagyu Burger', 'dairy'),
  ('Smoked Wagyu Burger', 'eggs'),
  ('Smoked Wagyu Burger', 'sesame'),
  ('Smoked Wagyu Burger', 'mustard'),
  ('Charred Wagyu Sando', 'gluten'),
  ('Charred Wagyu Sando', 'dairy'),
  ('Charred Wagyu Sando', 'eggs'),
  ('Charred Wagyu Sando', 'soy'),
  ('Dry-Aged Ribeye 300g', 'celery'),
  ('Dry-Aged Ribeye 300g', 'sulphites'),
  ('Olive Oil Cake', 'gluten'),
  ('Olive Oil Cake', 'eggs'),
  ('Olive Oil Cake', 'dairy'),
  ('Dark Chocolate Pot de Creme', 'dairy'),
  ('Dark Chocolate Pot de Creme', 'eggs'),
  ('Dark Chocolate Pot de Creme', 'soy')
) AS v(dish, code)
JOIN menu_items m ON m.name = v.dish
JOIN allergens a ON a.code = v.code
ON CONFLICT DO NOTHING;
