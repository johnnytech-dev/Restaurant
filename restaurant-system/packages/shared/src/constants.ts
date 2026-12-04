import { BRAND } from './brand.js';

/** Kept for existing imports; the brand lives in brand.ts. */
export const BRAND_NAME = BRAND.name;

/**
 * Order numbers are the prefix plus a sequential number starting at 8001, shown as "#SC-8001".
 * Orders placed before the rename keep their original number (the database never rewrites them).
 */
export const ORDER_PUBLIC_ID_PREFIX = BRAND.orderPrefix;
export const ORDER_NUMBER_START = 8001;

export function formatPublicId(sequence: number): string {
  return `${ORDER_PUBLIC_ID_PREFIX}-${sequence}`;
}

/** "SC-8001" -> "#SC-8001" */
export function formatOrderNumber(publicId: string): string {
  return `#${publicId}`;
}

export const MAX_ORDER_RATING = 5;
export const MAX_RATING_COMMENT_LENGTH = 500;

export { CURRENCY as DEFAULT_CURRENCY } from './money.js';

// ---------------------------------------------------------------------------
// Money. Every amount is an integer in minor units: for UGX, 1 = UGX 1 (see money.ts).
// The live values are in restaurant_settings; these are the defaults and the mock/test values.
// ---------------------------------------------------------------------------

/** Tax (VAT) in basis points: 1800 = 18%. PLACEHOLDER: confirm the rate with the restaurant's accountant. */
export const TAX_RATE_BPS = 1800;
/** Flat fee for dine-in and pickup orders: UGX 3,000 (restaurant_settings.service_fee_cents). */
export const SERVICE_FEE_CENTS = 3_000;
/** Delivery fee: UGX 5,000 (restaurant_settings.delivery_fee_cents). */
export const DEFAULT_DELIVERY_FEE_CENTS = 5_000;

// ---------------------------------------------------------------------------
// Cart limits
// ---------------------------------------------------------------------------

export const MAX_LINE_QUANTITY = 20;
export const MAX_NOTES_LENGTH = 200;

// ---------------------------------------------------------------------------
// Phone sign-in
// ---------------------------------------------------------------------------

export const OTP_LENGTH = 6;
/** How long a code stays valid. */
export const OTP_TTL_SECONDS = 300;
/** Minimum wait between two codes for the same phone. */
export const OTP_RESEND_COOLDOWN_SECONDS = 30;
/** Wrong guesses allowed per code before it is locked. */
export const OTP_MAX_ATTEMPTS = 5;
/** Codes that can be sent to one phone in a rolling hour. */
export const OTP_MAX_SENDS_PER_HOUR = 5;
