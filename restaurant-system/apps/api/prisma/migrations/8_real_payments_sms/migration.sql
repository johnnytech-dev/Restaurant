-- Go-live Part 2: real payment gateway (Flutterwave) and SMS provider (Africa's Talking).
-- Additive only: new nullable/defaulted columns, one new table, indexes. Safe to run more than once.

-- 1. Payments: which gateway handled the attempt, the provider's own transaction id (used for verify),
--    and record-only refunds (an admin marks a payment refunded with a reason; no money moves here).
ALTER TABLE payments ADD COLUMN IF NOT EXISTS gateway text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS provider_transaction_id text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS refund_required boolean NOT NULL DEFAULT false;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS refund_reason text CHECK (refund_reason IS NULL OR char_length(refund_reason) <= 300);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS refunded_at timestamptz;

-- The reconciliation job looks for PENDING payments older than a few minutes.
CREATE INDEX IF NOT EXISTS ix_payments_pending ON payments (created_at) WHERE status = 'PENDING';

-- 2. SMS log (also the dead-letter log): one row per message. Numbers are masked; codes are never stored.
CREATE TABLE IF NOT EXISTS sms_log (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  to_masked           text        NOT NULL,
  template            text        NOT NULL CHECK (template IN ('OTP', 'ORDER_CONFIRMED', 'ORDER_READY', 'RECEIPT_LINK', 'OTHER')),
  status              text        NOT NULL CHECK (status IN ('SENT', 'FAILED', 'BLOCKED_BUDGET')),
  provider            text        NOT NULL,
  provider_message_id text,
  attempts            smallint    NOT NULL DEFAULT 1 CHECK (attempts BETWEEN 0 AND 10),
  error               text,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_sms_log_created ON sms_log (created_at DESC);
