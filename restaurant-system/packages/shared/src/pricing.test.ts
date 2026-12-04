import { describe, expect, it } from 'vitest';
import { centsToWholeUgx, formatMoney, parseUgxInput, ugxToCents, type CurrencyConfig } from './money.js';
import { isAcceptedPhone, normalizePhone, ugandaNetwork } from './phone.js';
import { calculateTax, calculateTotals, DEFAULT_PRICING, lineTotalCents, unitPriceCents } from './pricing.js';

// Amounts are integers in the currency's minor units. UGX has 0 decimals: UGX 28,000 = 28_000.
const USD: CurrencyConfig = { code: 'USD', symbol: 'USD', decimals: 2, locale: 'en-US' };

describe('money (minor units)', () => {
  it('UGX: one minor unit is one shilling', () => {
    expect(ugxToCents(28_000)).toBe(28_000);
    expect(centsToWholeUgx(28_000)).toBe(28_000);
    expect(() => ugxToCents(1.5)).toThrow(RangeError);
    expect(() => ugxToCents(-1)).toThrow(RangeError);
  });

  it('parses what an admin types', () => {
    expect(parseUgxInput('28,000')).toBe(28_000);
    expect(parseUgxInput(' UGX 28 000 ')).toBe(28_000);
    expect(parseUgxInput('0')).toBe(0);
    for (const bad of ['', '22.5', '-100', 'abc', '10000001', '1e5']) expect(parseUgxInput(bad)).toBeNull();
  });

  it('formats UGX with grouping and no decimals, and USD with 2 decimals', () => {
    expect(formatMoney(28_000)).toBe('UGX 28,000');
    expect(formatMoney(0)).toBe('UGX 0');
    expect(formatMoney(1_234_567)).toBe('UGX 1,234,567');
    expect(formatMoney(1250, USD)).toBe('USD 12.50');
    expect(formatMoney(5, USD)).toBe('USD 0.05');
    expect(formatMoney(1250, { ...USD, symbol: '$' })).toBe('$12.50');
    expect(() => formatMoney(1.5)).toThrow(RangeError);
  });
});

describe('calculateTax (integer math, half up to one minor unit)', () => {
  it('added on top: rate x subtotal', () => {
    expect(calculateTax(28_000, 1800)).toBe(5_040); // 18% of UGX 28,000
    expect(calculateTax(0, 1800)).toBe(0);
    expect(calculateTax(10_000, 0)).toBe(0);
  });

  it('rounds half up to a whole shilling (UGX) or a cent (USD)', () => {
    expect(calculateTax(25, 1800)).toBe(5); // 4.5 -> 5
    expect(calculateTax(24, 1800)).toBe(4); // 4.32 -> 4
    expect(calculateTax(1999, 825)).toBe(165); // USD 19.99 x 8.25% = 1.649175 -> 1.65
    expect(calculateTax(1, 5000)).toBe(1); // 0.5 -> 1
  });

  it('included in the price: rate / (1 + rate)', () => {
    expect(calculateTax(11_800, 1800, true)).toBe(1_800); // UGX 11,800 incl. 18% = 10,000 + 1,800
    expect(calculateTax(28_000, 1800, true)).toBe(4_271); // 4271.19 -> 4271
    expect(calculateTax(59, 1800, true)).toBe(9); // 9.0 exactly
    expect(calculateTax(1180, 1800, true)).toBe(180); // USD 11.80 incl. -> 1.80
  });
});

describe('calculateTotals', () => {
  const burger = { unitPriceCents: unitPriceCents(28_000), quantity: 1 };
  const doubleBurger = { unitPriceCents: unitPriceCents(28_000, 8_000), quantity: 2 }; // portion add-on
  const coldBrew = { unitPriceCents: 8_000, quantity: 1 };

  it('defaults: 18% tax on top (placeholder), UGX 3,000 service fee, UGX 5,000 delivery fee', () => {
    expect(DEFAULT_PRICING).toEqual({ taxRateBps: 1800, serviceFeeCents: 3_000, deliveryFeeCents: 5_000, pricesIncludeTax: false });
  });

  it.each([
    ['DINE_IN', 3_000, 'Service fee'],
    ['PICKUP', 3_000, 'Service fee'],
    ['DELIVERY', 5_000, 'Delivery fee'],
  ] as const)('%s, tax on top: subtotal + tax + fee', (type, fee, label) => {
    const t = calculateTotals([burger, coldBrew], type, DEFAULT_PRICING);
    expect(t).toEqual({ fulfillmentType: type, itemCount: 2, subtotalCents: 36_000, taxCents: 6_480, taxIncluded: false, feeCents: fee, feeLabel: label, totalCents: 36_000 + 6_480 + fee });
  });

  it.each([
    ['DINE_IN', 3_000],
    ['PICKUP', 3_000],
    ['DELIVERY', 5_000],
  ] as const)('%s, prices include tax: tax shown, total = subtotal + fee', (type, fee) => {
    const t = calculateTotals([burger, coldBrew], type, { ...DEFAULT_PRICING, pricesIncludeTax: true });
    expect(t.taxIncluded).toBe(true);
    expect(t.taxCents).toBe(5_492); // 36,000 x 18 / 118 = 5491.5 -> 5492
    expect(t.totalCents).toBe(36_000 + fee);
  });

  it('portion add-ons are part of the unit price; tax is on the whole subtotal, not per line', () => {
    const t = calculateTotals([doubleBurger, coldBrew], 'DINE_IN', DEFAULT_PRICING);
    expect(lineTotalCents(doubleBurger)).toBe(72_000);
    expect(t.subtotalCents).toBe(80_000);
    expect(t.taxCents).toBe(14_400);
    expect(t.totalCents).toBe(80_000 + 14_400 + 3_000);
    // Per-line rounding would differ for odd amounts; whole-subtotal rounding is used.
    const odd = calculateTotals([{ unitPriceCents: 25, quantity: 1 }, { unitPriceCents: 25, quantity: 1 }], 'PICKUP', { ...DEFAULT_PRICING, serviceFeeCents: 0 });
    expect(odd.taxCents).toBe(9); // 50 x 18% = 9 (per line would be 5 + 5 = 10)
  });

  it('works in a 2-decimal currency (USD cents) with both tax modes', () => {
    const items = [{ unitPriceCents: 1250, quantity: 2 }, { unitPriceCents: 399, quantity: 1 }]; // $25.00 + $3.99
    const onTop = calculateTotals(items, 'PICKUP', { taxRateBps: 825, serviceFeeCents: 150, deliveryFeeCents: 500, pricesIncludeTax: false });
    expect(onTop.subtotalCents).toBe(2899);
    expect(onTop.taxCents).toBe(239); // 2.391675 -> 2.39
    expect(onTop.totalCents).toBe(2899 + 239 + 150);
    expect(formatMoney(onTop.totalCents, USD)).toBe('USD 32.88');
    const included = calculateTotals(items, 'DELIVERY', { taxRateBps: 825, serviceFeeCents: 150, deliveryFeeCents: 500, pricesIncludeTax: true });
    expect(included.taxCents).toBe(221); // 28.99 x 8.25 / 108.25 = 2.2094 -> 2.21
    expect(included.totalCents).toBe(2899 + 500);
  });

  it('an empty cart has no fee, no tax and a zero total', () => {
    const t = calculateTotals([], 'DELIVERY', DEFAULT_PRICING);
    expect(t).toMatchObject({ itemCount: 0, subtotalCents: 0, taxCents: 0, feeCents: 0, totalCents: 0 });
  });

  it('rejects fractional or negative amounts', () => {
    expect(() => calculateTotals([{ unitPriceCents: 1.5, quantity: 1 }], 'PICKUP')).toThrow(RangeError);
    expect(() => calculateTotals([{ unitPriceCents: 100, quantity: -1 }], 'PICKUP')).toThrow(RangeError);
  });
});

describe('Ugandan phone numbers', () => {
  it('normalizes local forms to +256', () => {
    for (const input of ['0772 123 456', '0772123456', '772123456', '256772123456', '+256 772-123-456', '00256772123456']) {
      expect(normalizePhone(input), input).toBe('+256772123456');
    }
    expect(normalizePhone('+1 555 019 2834')).toBe('+15550192834');
    expect(normalizePhone('hello')).toBeNull();
  });

  it('knows MTN and Airtel prefixes and accepts other countries in E.164', () => {
    expect(ugandaNetwork('+256772123456')).toBe('MTN');
    expect(ugandaNetwork('+256761234567')).toBe('MTN');
    expect(ugandaNetwork('+256701234567')).toBe('AIRTEL');
    expect(ugandaNetwork('+256751234567')).toBe('AIRTEL');
    expect(ugandaNetwork('+256414123456')).toBeNull(); // landline
    expect(isAcceptedPhone('+256772123456')).toBe(true);
    expect(isAcceptedPhone('+256414123456')).toBe(false); // can't get SMS or mobile money
    expect(isAcceptedPhone('+15550192834')).toBe(true);
    expect(isAcceptedPhone('0772123456')).toBe(false); // not normalized
  });
});
