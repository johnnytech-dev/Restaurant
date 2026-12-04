/**
 * Money, in one place. Every amount is an integer in the currency's MINOR UNITS (its smallest unit).
 * For UGX (0 decimals) one minor unit is one shilling: UGX 28,000 is stored as 28000.
 * For a 2-decimal currency such as USD, one minor unit is one cent: USD 12.50 is stored as 1250.
 *
 * Column and field names still say "cents" (price_cents, priceCents, total_cents, ...) for historical
 * reasons: read them as "minor units". Only integer arithmetic is used; there is no floating-point money.
 */

export interface CurrencyConfig {
  /** ISO 4217 code, e.g. "UGX". */
  code: string;
  /** What is shown before the amount, e.g. "UGX" or "$". */
  symbol: string;
  /** Digits after the decimal point: 0 for UGX, 2 for USD. */
  decimals: number;
  /** Intl locale for numbers and dates, e.g. "en-UG". */
  locale: string;
}

/** The restaurant's currency until GET /restaurant says otherwise (restaurant_settings.currency_*). */
export const DEFAULT_CURRENCY_CONFIG: CurrencyConfig = { code: 'UGX', symbol: 'UGX', decimals: 0, locale: 'en-UG' };

export const CURRENCY = DEFAULT_CURRENCY_CONFIG.code;

/** Minor units per major unit: 1 for UGX, 100 for USD. */
export const minorPerUnit = (decimals: number = DEFAULT_CURRENCY_CONFIG.decimals): number => 10 ** decimals;

/**
 * Minor units per shilling (UGX has 0 decimals, so 1). Kept under its old name for existing imports;
 * before the go-live change it was 100.
 */
export const CENTS_PER_UNIT = minorPerUnit();

/** Largest price an admin can enter: UGX 10,000,000 (fits easily in a Postgres integer). */
export const MAX_PRICE_UGX = 10_000_000;

/** Whole shillings -> stored minor units. With UGX (0 decimals) they are the same number. */
export function ugxToCents(ugx: number): number {
  if (!Number.isSafeInteger(ugx) || ugx < 0) throw new RangeError(`Expected whole shillings, got ${ugx}`);
  return ugx * CENTS_PER_UNIT;
}

/** Stored minor units -> whole shillings (any sub-unit remainder dropped). */
export function centsToWholeUgx(cents: number): number {
  if (!Number.isSafeInteger(cents)) throw new RangeError(`Expected integer minor units, got ${cents}`);
  return (cents - (cents % CENTS_PER_UNIT)) / CENTS_PER_UNIT;
}

/**
 * Parses what an admin typed as a UGX amount ("28,000", "28 000", "UGX 28000") into stored minor units.
 * Whole shillings only. Returns null for anything else (letters, decimals, negatives, too large).
 */
export function parseUgxInput(text: string): number | null {
  const cleaned = text.trim().replace(/^UGX\s*/i, '').replace(/[,\s]/g, '');
  if (!/^\d{1,9}$/.test(cleaned)) return null;
  const ugx = Number(cleaned);
  if (ugx > MAX_PRICE_UGX) return null;
  return ugxToCents(ugx);
}

const formatters = new Map<string, Intl.NumberFormat>();

/**
 * 28000 -> "UGX 28,000" (UGX); 1250 -> "USD 12.50" with { code: 'USD', decimals: 2 }.
 * Uses Intl.NumberFormat with the currency's locale; spaces are plain spaces so text stays copyable.
 */
export function formatMoney(amountMinor: number, currency: CurrencyConfig = DEFAULT_CURRENCY_CONFIG): string {
  if (!Number.isSafeInteger(amountMinor)) throw new RangeError(`formatMoney expects integer minor units, got ${amountMinor}`);
  const key = `${currency.locale}|${currency.code}|${currency.decimals}`;
  let nf = formatters.get(key);
  if (!nf) {
    nf = new Intl.NumberFormat(currency.locale, {
      style: 'currency',
      currency: currency.code,
      currencyDisplay: 'code',
      minimumFractionDigits: currency.decimals,
      maximumFractionDigits: currency.decimals,
    });
    formatters.set(key, nf);
  }
  const text = nf.format(amountMinor / minorPerUnit(currency.decimals)).replace(/[  ]/g, ' ');
  return currency.symbol && currency.symbol !== currency.code ? text.replace(currency.code, currency.symbol).replace(`${currency.symbol} `, currency.symbol) : text;
}
