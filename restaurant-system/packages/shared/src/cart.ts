/** Cart types and line identity rules shared by the API, the web store and the web mock. */
import type { CartTotals, PricingConfig } from './pricing.js';

/** Trims and collapses whitespace so "no onions " and "no  onions" count as the same note. */
export function normalizeNotes(notes: string | null | undefined): string {
  return (notes ?? '').trim().replace(/\s+/g, ' ');
}

/**
 * Identity of a cart line. The same dish with the same option and the same note merges
 * into one line (quantity goes up); anything different becomes a separate line.
 * Notes are last, so a "|" inside a note can't make two different lines collide.
 */
export function buildLineKey(menuItemId: string, portionOptionId: string | null | undefined, notes?: string | null): string {
  return [menuItemId, portionOptionId ?? '', normalizeNotes(notes)].join('|');
}

export interface CartLine {
  id: string;
  lineKey: string;
  menuItemId: string;
  name: string;
  imageUrl: string | null;
  category: string;
  /** For pickup and delivery time estimates at checkout. */
  prepTimeMin: number;
  portionOptionId: string | null;
  portionOptionName: string | null;
  notes: string;
  quantity: number;
  /** Current price per unit (dish + option), in cents. */
  unitPriceCents: number;
  lineTotalCents: number;
  /** false when the dish sold out after it was added. Such lines are left out of the totals. */
  isAvailable: boolean;
}

export interface CartResponse {
  items: CartLine[];
  totals: CartTotals;
  /** The tax rate and fees the server used (from restaurant_settings), so the web app computes identical totals. */
  pricing: PricingConfig;
  /** Dine-in table saved on the cart (from a table QR code), or null. */
  tableNumber?: number | null;
}

export interface AddCartItemInput {
  menuItemId: string;
  portionOptionId?: string | null;
  quantity: number;
  notes?: string;
}
