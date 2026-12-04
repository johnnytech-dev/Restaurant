/**
 * Card helpers for the payment form, plus a MOCK gateway tokenizer.
 *
 * In production the card fields should come from the payment provider's SDK (Stripe Elements,
 * Flutterwave inline, …) so the number and CVC go straight to the provider. tokenizeCard() stands in
 * for that SDK: it returns a token, and only the token is sent to POST /payments/:orderId/pay.
 * Card data is never stored or logged.
 */

export type CardBrand = 'visa' | 'mastercard' | 'amex' | 'discover' | 'card';

export const BRAND_LABELS: Record<CardBrand, string> = {
  visa: 'VISA',
  mastercard: 'Mastercard',
  amex: 'Amex',
  discover: 'Discover',
  card: 'Card',
};

/** Test card that the mock gateway declines (tokenizes to "tok_fail"). */
export const DECLINED_TEST_CARD = '4000000000000002';

export const digitsOnly = (value: string) => value.replace(/\D/g, '');

export function detectBrand(number: string): CardBrand {
  const d = digitsOnly(number);
  if (/^4/.test(d)) return 'visa';
  if (/^(5[1-5]|2[2-7])/.test(d)) return 'mastercard';
  if (/^3[47]/.test(d)) return 'amex';
  if (/^6(011|5)/.test(d)) return 'discover';
  return 'card';
}

export function luhnValid(number: string): boolean {
  const d = digitsOnly(number);
  if (d.length < 12 || d.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

/** Groups digits as the diner types: 4-4-4-4 (Amex 4-6-5). */
export function formatCardNumber(value: string): string {
  const d = digitsOnly(value).slice(0, 19);
  if (detectBrand(d) === 'amex') return [d.slice(0, 4), d.slice(4, 10), d.slice(10, 15)].filter(Boolean).join(' ');
  return d.replace(/(\d{4})(?=\d)/g, '$1 ');
}

/** "1230" -> "12/30" */
export function formatExpiry(value: string): string {
  const d = digitsOnly(value).slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
}

export interface CardInput {
  number: string;
  expiry: string;
  cvc: string;
  name: string;
}

export type CardErrors = Partial<Record<keyof CardInput, string>>;

export function validateCard(card: CardInput, now: Date = new Date()): CardErrors {
  const errors: CardErrors = {};
  if (!digitsOnly(card.number)) errors.number = 'Enter your card number';
  else if (!luhnValid(card.number)) errors.number = 'Check your card number';

  const match = /^(\d{2})\/(\d{2})$/.exec(card.expiry.trim());
  const month = match ? Number(match[1]) : 0;
  if (!match || month < 1 || month > 12) {
    errors.expiry = 'Enter the expiry date as MM/YY';
  } else if (new Date(2000 + Number(match[2]), month, 1) <= now) {
    errors.expiry = 'This card has expired';
  }

  if (!/^\d{3,4}$/.test(card.cvc.trim())) errors.cvc = 'Enter the 3 or 4 digit security code';
  if (card.name.trim().length < 2) errors.name = 'Enter the name on the card';
  return errors;
}

export const isCardValid = (card: CardInput, now?: Date) => Object.keys(validateCard(card, now)).length === 0;

/** MOCK: stands in for the provider's tokenizer. Returns tok_<brand>_<last4>_<nonce>, or tok_fail for the decline test card. */
export async function tokenizeCard(card: CardInput): Promise<{ token: string; brand: CardBrand; last4: string }> {
  await new Promise((resolve) => setTimeout(resolve, import.meta.env.MODE === 'test' ? 0 : 200));
  const digits = digitsOnly(card.number);
  const brand = detectBrand(digits);
  const last4 = digits.slice(-4);
  if (digits === DECLINED_TEST_CARD) return { token: 'tok_fail', brand, last4 };
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
  return { token: `tok_${brand}_${last4}_${nonce}`, brand, last4 };
}
