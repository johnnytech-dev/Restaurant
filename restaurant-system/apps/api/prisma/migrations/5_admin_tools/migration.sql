-- Admin tools (Part 4): audit log, staff last sign-in, admin order actions, indexes for the dashboard.
-- Additive only: one new table, nullable columns and indexes. Safe to run more than once.

-- Every admin change (menu, categories, settings, staff, orders, messages) is recorded here.
CREATE TABLE IF NOT EXISTS admin_audit_log (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  action     text NOT NULL CHECK (action ~ '^[a-z_]+(\.[a-z_]+)*$'),
  entity     text NOT NULL CHECK (char_length(entity) <= 40),
  entity_id  text CHECK (char_length(entity_id) <= 100),
  before     jsonb,
  after      jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_admin_audit_created ON admin_audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS ix_admin_audit_entity  ON admin_audit_log (entity, entity_id);

-- Shown on the Staff page.
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_sign_in_at timestamptz;

-- Admin order actions: why an order was cancelled, and a refund flag (record only: the money is
-- returned outside the app until a real payment gateway is connected).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancel_reason     text CHECK (char_length(cancel_reason) <= 300);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS refund_flagged_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS refund_note       text CHECK (char_length(refund_note) <= 300);

-- Dashboard and order list queries (date ranges, status filters, collected money).
CREATE INDEX IF NOT EXISTS ix_orders_created        ON orders (created_at DESC);
CREATE INDEX IF NOT EXISTS ix_orders_status_created ON orders (status, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_payments_paid_at      ON payments (paid_at) WHERE status = 'PAID';
