-- =====================================================================
-- ATELIER BISTRO - PostgreSQL schema for Neon
-- Run the whole file in the Neon SQL Editor on a fresh database.
-- Sections: 0 Extensions | 1 Enums | 2 Helper functions | 3 Tables
--           4 Order triggers | 5 Indexes | 6 Seed data
-- Money is always stored as integer cents. Timestamps are timestamptz.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- 0. EXTENSIONS
-- ---------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS citext;     -- case-insensitive email

-- ---------------------------------------------------------------------
-- 1. ENUMS
-- ---------------------------------------------------------------------
CREATE TYPE user_role         AS ENUM ('CUSTOMER', 'KITCHEN', 'RIDER', 'ADMIN');
CREATE TYPE fulfillment_type  AS ENUM ('DINE_IN', 'PICKUP', 'DELIVERY');
CREATE TYPE order_status      AS ENUM ('PENDING_PAYMENT', 'CONFIRMED', 'PREPARING',
                                       'READY', 'COMPLETED', 'CANCELLED');
CREATE TYPE payment_provider  AS ENUM ('CARD', 'MOBILE_MONEY', 'PAY_AT_COUNTER', 'CASH_ON_DELIVERY');
CREATE TYPE payment_status    AS ENUM ('PENDING', 'PAID', 'FAILED',
                                       'UNPAID_AT_COUNTER',  -- cash still due (counter or on delivery)
                                       'REFUNDED');
CREATE TYPE mobile_provider   AS ENUM ('MPESA', 'MTN', 'AIRTEL');

-- ---------------------------------------------------------------------
-- 2. HELPER FUNCTIONS
-- ---------------------------------------------------------------------
CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------
-- 3. TABLES
-- ---------------------------------------------------------------------

-- 3.1 Restaurant settings (exactly one row) ----------------------------
CREATE TABLE restaurant_settings (
  id                        smallint PRIMARY KEY DEFAULT 1,
  name                      text        NOT NULL DEFAULT 'Atelier Bistro',
  address                   text        NOT NULL DEFAULT '',
  timezone                  text        NOT NULL DEFAULT 'Africa/Kampala',
  opening_time              time        NOT NULL DEFAULT '11:00',
  closing_time              time        NOT NULL DEFAULT '22:00',
  tax_rate_bps              integer     NOT NULL DEFAULT 800  CHECK (tax_rate_bps BETWEEN 0 AND 10000), -- 800 = 8%
  service_fee_cents         integer     NOT NULL DEFAULT 300  CHECK (service_fee_cents >= 0),
  delivery_fee_cents        integer     NOT NULL DEFAULT 300  CHECK (delivery_fee_cents >= 0),
  table_count               integer     NOT NULL DEFAULT 20   CHECK (table_count > 0),
  delivery_enabled          boolean     NOT NULL DEFAULT true,
  allow_cash_on_delivery    boolean     NOT NULL DEFAULT false,
  payment_timeout_minutes   integer     NOT NULL DEFAULT 15   CHECK (payment_timeout_minutes > 0),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_settings_single_row CHECK (id = 1)
);

-- 3.2 Users -------------------------------------------------------------
CREATE TABLE users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name      text,
  phone          text UNIQUE,
  email          citext UNIQUE,
  password_hash  text,
  role           user_role   NOT NULL DEFAULT 'CUSTOMER',
  is_active      boolean     NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_users_phone_e164     CHECK (phone IS NULL OR phone ~ '^\+[1-9][0-9]{6,14}$'),
  CONSTRAINT ck_users_has_contact    CHECK (phone IS NOT NULL OR email IS NOT NULL),
  -- staff sign in with email + password, customers with phone OTP
  CONSTRAINT ck_users_staff_login    CHECK (role = 'CUSTOMER' OR (email IS NOT NULL AND password_hash IS NOT NULL))
);

-- 3.3 Saved delivery addresses (normalized, replaces a JSON column) -----
CREATE TABLE user_addresses (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label       text,
  line1       text        NOT NULL,
  line2       text,
  city        text        NOT NULL,
  notes       text,
  is_default  boolean     NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_user_addresses_one_default ON user_addresses (user_id) WHERE is_default;

-- 3.4 One-time passcodes (hash only, never the code) --------------------
CREATE TABLE otp_codes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone        text        NOT NULL CHECK (phone ~ '^\+[1-9][0-9]{6,14}$'),
  code_hash    text        NOT NULL,
  expires_at   timestamptz NOT NULL,
  attempts     smallint    NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  consumed_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_otp_expiry_after_create CHECK (expires_at > created_at)
);

-- 3.5 Menu ---------------------------------------------------------------
CREATE TABLE menu_categories (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text    NOT NULL UNIQUE,
  slug        text    NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  sort_order  integer NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true
);

CREATE TABLE menu_items (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id    uuid        NOT NULL REFERENCES menu_categories(id) ON DELETE RESTRICT,
  name           text        NOT NULL,
  description    text        NOT NULL DEFAULT '',
  price_cents    integer     NOT NULL CHECK (price_cents >= 0),
  image_url      text,
  prep_time_min  integer     NOT NULL CHECK (prep_time_min > 0),
  is_available   boolean     NOT NULL DEFAULT true,   -- toggled by kitchen (Sold out)
  is_active      boolean     NOT NULL DEFAULT true,   -- soft delete by admin
  is_vegan       boolean     NOT NULL DEFAULT false,
  is_gluten_free boolean     NOT NULL DEFAULT false,
  station_label  text,                                -- internal only, never sent to customers
  sort_order     integer     NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_menu_items_category_name UNIQUE (category_id, name)
);

CREATE TABLE menu_item_options (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_item_id      uuid    NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  group_name        text    NOT NULL DEFAULT 'Portion size',
  name              text    NOT NULL,
  price_delta_cents integer NOT NULL DEFAULT 0 CHECK (price_delta_cents >= 0),
  is_default        boolean NOT NULL DEFAULT false,
  sort_order        integer NOT NULL DEFAULT 0,
  CONSTRAINT uq_option_name_per_group UNIQUE (menu_item_id, group_name, name),
  -- lets child tables prove an option really belongs to the given item
  CONSTRAINT uq_option_id_item UNIQUE (id, menu_item_id)
);
CREATE UNIQUE INDEX uq_option_one_default_per_group
  ON menu_item_options (menu_item_id, group_name) WHERE is_default;

-- 3.6 Carts --------------------------------------------------------------
-- One cart per signed-in user OR one per anonymous guest cookie token.
CREATE TABLE carts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  guest_token  text UNIQUE,
  table_number integer CHECK (table_number > 0),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_cart_single_owner CHECK ((user_id IS NULL) <> (guest_token IS NULL))
);

CREATE TABLE cart_items (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id          uuid        NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  menu_item_id     uuid        NOT NULL REFERENCES menu_items(id) ON DELETE RESTRICT,
  option_id        uuid,
  unit_price_cents integer     NOT NULL CHECK (unit_price_cents >= 0),  -- base + option delta, set by server
  quantity         integer     NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  notes            varchar(200),
  created_at       timestamptz NOT NULL DEFAULT now(),
  -- option must belong to the same menu item (skipped when option_id is NULL)
  CONSTRAINT fk_cart_item_option FOREIGN KEY (option_id, menu_item_id)
    REFERENCES menu_item_options (id, menu_item_id) ON DELETE CASCADE
);
-- Same dish + option + notes merges into one line; anything different is a separate line.
CREATE UNIQUE INDEX uq_cart_items_line ON cart_items (
  cart_id, menu_item_id,
  COALESCE(option_id, '00000000-0000-0000-0000-000000000000'::uuid),
  COALESCE(notes, '')
);

-- 3.7 Orders ---------------------------------------------------------------
CREATE SEQUENCE order_public_id_seq START 8001;

CREATE TABLE orders (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  public_id            text NOT NULL UNIQUE DEFAULT ('AB-' || nextval('order_public_id_seq')::text),
  user_id              uuid REFERENCES users(id) ON DELETE SET NULL,
  guest_token          text,
  fulfillment_type     fulfillment_type NOT NULL,
  table_number         integer CHECK (table_number > 0),
  delivery_line1       text,
  delivery_line2       text,
  delivery_city        text,
  delivery_notes       text,
  contact_phone        text NOT NULL CHECK (contact_phone ~ '^\+[1-9][0-9]{6,14}$'),

  subtotal_cents       integer NOT NULL CHECK (subtotal_cents >= 0),
  tax_cents            integer NOT NULL CHECK (tax_cents >= 0),
  service_fee_cents    integer NOT NULL DEFAULT 0 CHECK (service_fee_cents >= 0),
  delivery_fee_cents   integer NOT NULL DEFAULT 0 CHECK (delivery_fee_cents >= 0),
  total_cents          integer NOT NULL CHECK (total_cents >= 0),

  status               order_status NOT NULL DEFAULT 'PENDING_PAYMENT',
  payment_expires_at   timestamptz,          -- auto-cancel unpaid orders after this time
  confirmed_at         timestamptz,
  preparing_at         timestamptz,
  ready_at             timestamptz,
  completed_at         timestamptz,
  cancelled_at         timestamptz,

  customer_rating      smallint CHECK (customer_rating BETWEEN 1 AND 5),
  rating_comment       text,
  rated_at             timestamptz,

  idempotency_key      text UNIQUE,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ck_orders_owner          CHECK (user_id IS NOT NULL OR guest_token IS NOT NULL),
  CONSTRAINT ck_orders_dine_in_table  CHECK (fulfillment_type <> 'DINE_IN' OR table_number IS NOT NULL),
  CONSTRAINT ck_orders_delivery_addr  CHECK (fulfillment_type <> 'DELIVERY'
                                             OR (delivery_line1 IS NOT NULL AND delivery_city IS NOT NULL)),
  -- service fee for dine-in/pickup, delivery fee for delivery, never both
  CONSTRAINT ck_orders_fee_by_type    CHECK ((fulfillment_type = 'DELIVERY' AND service_fee_cents = 0)
                                             OR (fulfillment_type <> 'DELIVERY' AND delivery_fee_cents = 0)),
  CONSTRAINT ck_orders_total_math     CHECK (total_cents = subtotal_cents + tax_cents
                                                         + service_fee_cents + delivery_fee_cents),
  CONSTRAINT ck_orders_rating_done    CHECK (customer_rating IS NULL OR status = 'COMPLETED')
);

-- Immutable snapshot of what was bought
CREATE TABLE order_items (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id          uuid    NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id      uuid    REFERENCES menu_items(id) ON DELETE SET NULL,  -- keep history if dish is removed
  item_name         text    NOT NULL,
  option_name       text,
  unit_price_cents  integer NOT NULL CHECK (unit_price_cents >= 0),        -- base + option delta at purchase time
  quantity          integer NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  line_total_cents  integer GENERATED ALWAYS AS (unit_price_cents * quantity) STORED,
  notes             varchar(200),
  station_label     text,                                                  -- snapshot for kitchen routing
  prep_time_min     integer CHECK (prep_time_min > 0)
);

-- 3.8 Payments ---------------------------------------------------------------
CREATE TABLE payments (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id              uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  provider              payment_provider NOT NULL,
  status                payment_status   NOT NULL DEFAULT 'PENDING',
  transaction_ref       text UNIQUE,
  amount_cents          integer NOT NULL CHECK (amount_cents >= 0),
  card_brand            text,
  card_last4            char(4) CHECK (card_last4 ~ '^[0-9]{4}$'),
  mobile_provider       mobile_provider,
  mobile_number_masked  text,
  failure_reason        text,
  paid_at               timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_payments_card_fields   CHECK (provider = 'CARD' OR (card_brand IS NULL AND card_last4 IS NULL)),
  CONSTRAINT ck_payments_mobile_fields CHECK (provider = 'MOBILE_MONEY'
                                              OR (mobile_provider IS NULL AND mobile_number_masked IS NULL)),
  CONSTRAINT ck_payments_paid_has_time CHECK (status <> 'PAID' OR paid_at IS NOT NULL)
);
-- Only one settled payment per order (failed attempts and retries are allowed)
CREATE UNIQUE INDEX uq_payments_one_settled_per_order
  ON payments (order_id) WHERE status IN ('PAID', 'UNPAID_AT_COUNTER');

-- Gateway webhook log (makes the webhook idempotent)
CREATE TABLE payment_webhook_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider      text        NOT NULL,
  event_id      text        NOT NULL,
  payload       jsonb       NOT NULL,
  received_at   timestamptz NOT NULL DEFAULT now(),
  processed_at  timestamptz,
  CONSTRAINT uq_webhook_event UNIQUE (provider, event_id)
);

-- 3.9 Order status history (audit trail + tracking screen times) -----------
CREATE TABLE order_status_events (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id       uuid         NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status    order_status,
  to_status      order_status NOT NULL,
  actor_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at     timestamptz  NOT NULL DEFAULT now()
);

-- 3.10 "Call for staff" requests from dine-in customers --------------------
CREATE TABLE staff_requests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id     uuid    NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  table_number integer NOT NULL CHECK (table_number > 0),
  created_at   timestamptz NOT NULL DEFAULT now(),
  resolved_at  timestamptz,
  resolved_by  uuid REFERENCES users(id) ON DELETE SET NULL
);

-- ---------------------------------------------------------------------
-- 4. TRIGGERS
-- ---------------------------------------------------------------------

-- 4.1 updated_at on every table that has the column
CREATE TRIGGER trg_settings_updated BEFORE UPDATE ON restaurant_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_users_updated    BEFORE UPDATE ON users               FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_items_updated    BEFORE UPDATE ON menu_items          FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_carts_updated    BEFORE UPDATE ON carts               FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_orders_updated   BEFORE UPDATE ON orders              FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_payments_updated BEFORE UPDATE ON payments            FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 4.2 Order state machine: blocks illegal transitions, stamps the time columns
--     PENDING_PAYMENT -> CONFIRMED | CANCELLED
--     CONFIRMED       -> PREPARING | CANCELLED
--     PREPARING       -> READY
--     READY           -> COMPLETED | PREPARING   (PREPARING = kitchen "Recall")
CREATE FUNCTION orders_status_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
         (OLD.status = 'PENDING_PAYMENT' AND NEW.status IN ('CONFIRMED', 'CANCELLED'))
      OR (OLD.status = 'CONFIRMED'       AND NEW.status IN ('PREPARING', 'CANCELLED'))
      OR (OLD.status = 'PREPARING'       AND NEW.status = 'READY')
      OR (OLD.status = 'READY'           AND NEW.status IN ('COMPLETED', 'PREPARING'))
    ) THEN
      RAISE EXCEPTION 'Invalid order status transition: % -> %', OLD.status, NEW.status
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.status = 'CONFIRMED' THEN NEW.confirmed_at := COALESCE(NEW.confirmed_at, now()); END IF;
    IF NEW.status = 'PREPARING' THEN NEW.preparing_at := COALESCE(NEW.preparing_at, now()); END IF;
    IF NEW.status = 'READY'     THEN NEW.ready_at     := COALESCE(NEW.ready_at, now());     END IF;
    IF NEW.status = 'COMPLETED' THEN NEW.completed_at := COALESCE(NEW.completed_at, now()); END IF;
    IF NEW.status = 'CANCELLED' THEN NEW.cancelled_at := COALESCE(NEW.cancelled_at, now()); END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_orders_status_guard
  BEFORE UPDATE OF status ON orders
  FOR EACH ROW EXECUTE FUNCTION orders_status_guard();

-- 4.3 Auto-write the audit trail. To record who made the change, the API can run
--     SET LOCAL app.current_user_id = '<uuid>';   inside its transaction.
CREATE FUNCTION orders_log_status() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO order_status_events (order_id, from_status, to_status, actor_user_id)
  VALUES (
    NEW.id,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END,
    NEW.status,
    NULLIF(current_setting('app.current_user_id', true), '')::uuid
  );
  RETURN NEW;
END $$;

CREATE TRIGGER trg_orders_log_insert AFTER INSERT ON orders
  FOR EACH ROW EXECUTE FUNCTION orders_log_status();
CREATE TRIGGER trg_orders_log_update AFTER UPDATE OF status ON orders
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION orders_log_status();

-- 4.4 Order items are an immutable snapshot
CREATE FUNCTION order_items_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'order_items rows are immutable' USING ERRCODE = 'check_violation';
END $$;

CREATE TRIGGER trg_order_items_no_update BEFORE UPDATE ON order_items
  FOR EACH ROW EXECUTE FUNCTION order_items_immutable();

-- ---------------------------------------------------------------------
-- 5. INDEXES (foreign keys and common queries)
-- ---------------------------------------------------------------------
CREATE INDEX ix_otp_phone_created      ON otp_codes (phone, created_at DESC);
CREATE INDEX ix_user_addresses_user    ON user_addresses (user_id);
CREATE INDEX ix_menu_items_category    ON menu_items (category_id, sort_order) WHERE is_active;
CREATE INDEX ix_menu_options_item      ON menu_item_options (menu_item_id, sort_order);
CREATE INDEX ix_cart_items_cart        ON cart_items (cart_id);
CREATE INDEX ix_cart_items_menu_item   ON cart_items (menu_item_id);
CREATE INDEX ix_orders_user_created    ON orders (user_id, created_at DESC);
CREATE INDEX ix_orders_guest           ON orders (guest_token) WHERE guest_token IS NOT NULL;
CREATE INDEX ix_orders_kitchen_active  ON orders (status, confirmed_at)
  WHERE status IN ('CONFIRMED', 'PREPARING', 'READY');
CREATE INDEX ix_orders_unpaid_expiry   ON orders (payment_expires_at) WHERE status = 'PENDING_PAYMENT';
CREATE INDEX ix_order_items_order      ON order_items (order_id);
CREATE INDEX ix_order_items_menu_item  ON order_items (menu_item_id);
CREATE INDEX ix_payments_order         ON payments (order_id);
CREATE INDEX ix_status_events_order    ON order_status_events (order_id, created_at);
CREATE INDEX ix_staff_requests_open    ON staff_requests (created_at) WHERE resolved_at IS NULL;

-- ---------------------------------------------------------------------
-- 6. SEED DATA
-- ---------------------------------------------------------------------
INSERT INTO restaurant_settings (id, address) VALUES (1, 'Update with your restaurant address, Kampala');

INSERT INTO menu_categories (name, slug, sort_order) VALUES
  ('Starters', 'starters', 1),
  ('Mains',    'mains',    2),
  ('Drinks',   'drinks',   3),
  ('Dessert',  'dessert',  4);

INSERT INTO menu_items
  (category_id, name, description, price_cents, prep_time_min, is_vegan, is_gluten_free, is_available, station_label, sort_order)
SELECT c.id, v.name, v.description, v.price, v.prep, v.vegan, v.gf, v.available, v.station, v.sort
FROM (VALUES
  ('starters','Truffle Ricotta Bruschetta','Charred sourdough, house ricotta, black summer truffle',1400,12,false,false,true,'Kitchen',1),
  ('starters','Heirloom Tomato Carpaccio','Aged balsamic reduction, crisp capers, Maldon sea salt',1300,8,true,true,true,'Kitchen',2),
  ('starters','Charred Broccolini Bites','Toasted sesame crunch, spicy preserved lemon',1100,10,false,true,true,'Kitchen',3),
  ('starters','Heirloom Burrata','Fresh burrata, heirloom tomato, basil oil',1500,8,false,true,true,'Kitchen',4),
  ('mains','Smoked Wagyu Burger','Prime ground wagyu chuck, 24-month aged cheddar, caramelized shallots, house-made dill pickles, toasted artisanal brioche',2200,18,false,false,true,'Grill',1),
  ('mains','Charred Wagyu Sando','Charred wagyu, artisanal milk bread',2600,15,false,false,true,'Grill',2),
  ('mains','Dry-Aged Ribeye 300g','Charred broccolini, bone marrow jus, smoked salt',3800,25,false,true,false,'Grill',3),
  ('mains','Smoked Sea Salt Fries','Hand-cut fries, smoked sea salt',1000,10,true,true,true,'Kitchen',4),
  ('drinks','Cold Brew Tonic','Cold brew over tonic with citrus',600,3,true,true,true,'Bar',1),
  ('drinks','Sparkling Mineral','Chilled sparkling mineral water',400,1,true,true,true,'Bar',2),
  ('drinks','Nitro Cold Brew Reserve','Nitrogen-infused cold brew',1200,3,true,true,true,'Bar',3),
  ('dessert','Olive Oil Cake','Citrus glaze, whipped mascarpone',900,6,false,false,true,'Kitchen',1),
  ('dessert','Dark Chocolate Pot de Creme','70% dark chocolate, sea salt',1000,5,false,true,true,'Kitchen',2)
) AS v(cat, name, description, price, prep, vegan, gf, available, station, sort)
JOIN menu_categories c ON c.slug = v.cat;

INSERT INTO menu_item_options (menu_item_id, group_name, name, price_delta_cents, is_default, sort_order)
SELECT i.id, v.grp, v.opt, v.delta, v.is_default, v.sort
FROM (VALUES
  ('Smoked Wagyu Burger','Portion size','Regular (200g)',0,true,1),
  ('Smoked Wagyu Burger','Portion size','Double Patty (350g)',600,false,2),
  ('Smoked Wagyu Burger','Portion size','Wagyu Truffle Edition',900,false,3),
  ('Cold Brew Tonic','Coffee beans','House blend',0,true,1),
  ('Cold Brew Tonic','Coffee beans','Single Origin Ethiopian',0,false,2)
) AS v(item, grp, opt, delta, is_default, sort)
JOIN menu_items i ON i.name = v.item;

-- Staff accounts. Replace the placeholder hashes with real bcrypt hashes
-- (generate them in your API seed script). A placeholder can never match a password.
INSERT INTO users (full_name, email, password_hash, role) VALUES
  ('Restaurant Admin', 'admin@atelier.test',   'REPLACE_WITH_BCRYPT_HASH', 'ADMIN'),
  ('Kitchen Staff',    'kitchen@atelier.test', 'REPLACE_WITH_BCRYPT_HASH', 'KITCHEN'),
  ('Delivery Rider',   'rider@atelier.test',   'REPLACE_WITH_BCRYPT_HASH', 'RIDER');

COMMIT;