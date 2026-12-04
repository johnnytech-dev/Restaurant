/**
 * The ONE place order money is calculated. Used by the API (cart, checkout, orders)
 * and by the web app (cart bar, cart page, checkout, receipt), so every screen
 * shows exactly the same numbers. All amounts are integers in the currency's minor units
 * (shillings for UGX); field names still say "cents" for historical reasons.
 *
 * Tax modes (restaurant_settings.prices_include_tax):
 * - false (default): tax is added on top. total = subtotal + tax + fee.
 * - true: menu prices already include tax. The tax inside them is shown ("VAT included") but not added:
 *   tax = subtotal x rate / (1 + rate), total = subtotal + fee.
 * Tax is always rounded half up to one minor unit, with integer math only.
 */
import { DEFAULT_DELIVERY_FEE_CENTS, SERVICE_FEE_CENTS, TAX_RATE_BPS } from './constants.js';
import type { FulfillmentType } from './types.js';

export interface PricedItem {
  /** Price of one unit including the chosen option, in cents. */
  unitPriceCents: number;
  quantity: number;
}

export interface CartTotals {
  fulfillmentType: FulfillmentType;
  /** Sum of quantities: 2 coffees + 1 burger = 3. */
  itemCount: number;
  subtotalCents: number;
  /** Tax on the subtotal, rounded half up to one minor unit (added on top, or already included). */
  taxCents: number;
  /** true when menu prices already include the tax (it is shown, not added). */
  taxIncluded: boolean;
  /** Service fee (dine-in, pickup) or delivery fee (delivery). 0 for an empty cart. */
  feeCents: number;
  feeLabel: 'Service fee' | 'Delivery fee';
  totalCents: number;
}

/** Values from restaurant_settings. Defaults: 18% tax added on top (placeholder), UGX 3,000 service fee, UGX 5,000 delivery fee. */
export interface PricingOptions {
  taxRateBps?: number;
  serviceFeeCents?: number;
  deliveryFeeCents?: number;
  /** restaurant_settings.prices_include_tax. Default false (tax added on top). */
  pricesIncludeTax?: boolean;
}

export type PricingConfig = Required<PricingOptions>;

export const DEFAULT_PRICING: PricingConfig = {
  taxRateBps: TAX_RATE_BPS,
  serviceFeeCents: SERVICE_FEE_CENTS,
  deliveryFeeCents: DEFAULT_DELIVERY_FEE_CENTS,
  pricesIncludeTax: false,
};

function assertCents(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer number of cents, got ${value}`);
  }
}

/** Unit price for a dish plus its selected option delta. */
export function unitPriceCents(basePriceCents: number, optionDeltaCents = 0): number {
  const value = basePriceCents + optionDeltaCents;
  assertCents(value, 'Unit price');
  return value;
}

export function lineTotalCents(item: PricedItem): number {
  return item.unitPriceCents * item.quantity;
}

/**
 * Tax on a subtotal, rounded half up to one minor unit (a whole shilling for UGX, a cent for USD),
 * using integer math only.
 * - Added on top:   round(subtotal x bps / 10000)
 * - Included:       round(subtotal x bps / (10000 + bps))   (the tax already inside the prices)
 */
export function calculateTax(subtotalCents: number, taxRateBps: number = TAX_RATE_BPS, pricesIncludeTax = false): number {
  assertCents(subtotalCents, 'Subtotal');
  assertCents(taxRateBps, 'Tax rate');
  const divisor = pricesIncludeTax ? 10_000 + taxRateBps : 10_000;
  // Half up: floor((2 x n + d) / (2 x d)) keeps everything an integer.
  return Math.floor((2 * subtotalCents * taxRateBps + divisor) / (2 * divisor));
}

export function calculateTotals(
  items: readonly PricedItem[],
  fulfillmentType: FulfillmentType,
  options: PricingOptions = {},
): CartTotals {
  let itemCount = 0;
  let subtotalCents = 0;

  for (const item of items) {
    assertCents(item.unitPriceCents, 'unitPriceCents');
    if (!Number.isInteger(item.quantity) || item.quantity < 0) {
      throw new RangeError(`quantity must be a non-negative integer, got ${item.quantity}`);
    }
    itemCount += item.quantity;
    subtotalCents += lineTotalCents(item);
  }

  const isDelivery = fulfillmentType === 'DELIVERY';
  const deliveryFeeCents = options.deliveryFeeCents ?? DEFAULT_DELIVERY_FEE_CENTS;
  const serviceFeeCents = options.serviceFeeCents ?? SERVICE_FEE_CENTS;
  assertCents(deliveryFeeCents, 'Delivery fee');
  assertCents(serviceFeeCents, 'Service fee');

  const taxIncluded = options.pricesIncludeTax ?? false;
  const taxCents = calculateTax(subtotalCents, options.taxRateBps ?? TAX_RATE_BPS, taxIncluded);
  const feeCents = itemCount === 0 ? 0 : isDelivery ? deliveryFeeCents : serviceFeeCents;

  return {
    fulfillmentType,
    itemCount,
    subtotalCents,
    taxCents,
    taxIncluded,
    feeCents,
    feeLabel: isDelivery ? 'Delivery fee' : 'Service fee',
    totalCents: subtotalCents + (taxIncluded ? 0 : taxCents) + feeCents,
  };
}
