/**
 * Phone numbers for Uganda (and any other country in E.164 format).
 *
 * Ugandan mobile numbers: +256 7X XXX XXXX (9 digits after +256). Network prefixes (CONFIRM before launch,
 * numbering plans change): MTN 76, 77, 78; Airtel 70, 74, 75.
 * Local formats are normalized: "0772 123 456" / "772123456" / "256772123456" -> "+256772123456".
 */
export const UGANDA_DIAL_CODE = '+256';

export const UGANDA_MOBILE_PREFIXES = {
  MTN: ['76', '77', '78'],
  AIRTEL: ['70', '74', '75'],
} as const;

/** Generic E.164: + then 8 to 15 digits, no leading zero. */
export const E164_PATTERN = /^\+[1-9]\d{7,14}$/;

/** "+256772123456" -> "MTN" | "AIRTEL" | null (not a known Ugandan mobile network). */
export function ugandaNetwork(e164: string): 'MTN' | 'AIRTEL' | null {
  const m = /^\+2567(\d)\d{7}$/.exec(e164);
  if (!m) return null;
  const prefix = `7${m[1]}`;
  if ((UGANDA_MOBILE_PREFIXES.MTN as readonly string[]).includes(prefix)) return 'MTN';
  if ((UGANDA_MOBILE_PREFIXES.AIRTEL as readonly string[]).includes(prefix)) return 'AIRTEL';
  return null;
}

export const isUgandaMobile = (e164: string) => ugandaNetwork(e164) !== null;

/**
 * Normalizes what someone typed into E.164. Ugandan local forms become +256...; anything already in
 * "+..." form is kept (spaces, dashes and brackets removed). Returns null when it can't be a phone number.
 */
export function normalizePhone(input: string, defaultDialCode: string = UGANDA_DIAL_CODE): string | null {
  const raw = input.trim();
  if (!raw) return null;
  const digits = raw.replace(/[^\d+]/g, '');
  let e164: string;
  if (digits.startsWith('+')) e164 = `+${digits.slice(1).replace(/\+/g, '')}`;
  else if (digits.startsWith('00')) e164 = `+${digits.slice(2)}`;
  else if (defaultDialCode === UGANDA_DIAL_CODE && /^256\d{9}$/.test(digits)) e164 = `+${digits}`;
  else if (digits.startsWith('0')) e164 = `${defaultDialCode}${digits.slice(1)}`;
  else e164 = `${defaultDialCode}${digits}`;
  return E164_PATTERN.test(e164) ? e164 : null;
}

/**
 * A phone number we accept: valid E.164, and when it is a Ugandan number (+256) it must be a mobile
 * number on a known network (customers get SMS and mobile money on it).
 */
export function isAcceptedPhone(e164: string): boolean {
  if (!E164_PATTERN.test(e164)) return false;
  return e164.startsWith(UGANDA_DIAL_CODE) ? isUgandaMobile(e164) : true;
}
