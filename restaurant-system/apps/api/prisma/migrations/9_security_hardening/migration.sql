-- Go-live Part 3: security hardening. Additive only (new columns with defaults); safe to run more than once.

-- Staff sign-in lockout: 5 failed password attempts within 15 minutes lock the account for 15 minutes.
ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_count smallint NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0);
ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_window_start timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until timestamptz;

-- First admin from db:seed:prod, and staff given a temporary password: must choose a new one at first sign-in.
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;
