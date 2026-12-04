/** Menu types returned by the customer endpoints, and the opening-hours calculation. */
import type { Allergen } from './allergens.js';

/** The seeded categories (used by mock mode and as a fallback). Live categories come from the API. */
export const MENU_CATEGORIES = [
  { id: 'starters', name: 'Starters' },
  { id: 'mains', name: 'Mains' },
  { id: 'drinks', name: 'Drinks' },
  { id: 'dessert', name: 'Dessert' },
] as const;

/** A category slug, e.g. "starters". Admins can add categories, so this is any slug. */
export type MenuCategoryId = string;

/** True for one of the seeded category slugs (mock mode). */
export function isMenuCategoryId(value: string): value is MenuCategoryId {
  return MENU_CATEGORIES.some((c) => c.id === value);
}

export interface MenuCategory {
  id: MenuCategoryId;
  name: string;
  itemCount: number;
}

/** A dish as shown to diners. Internal fields (e.g. kitchen station) are never included. */
export interface MenuItemSummary {
  id: string;
  category: MenuCategoryId;
  /** Display name of the category, e.g. "Mains". */
  categoryName: string;
  name: string;
  description: string;
  priceCents: number;
  prepTimeMin: number;
  imageUrl: string | null;
  isAvailable: boolean;
  isVegan: boolean;
  isGlutenFree: boolean;
  /** True when the dish has choices (e.g. portion size), so it can't be quick-added. */
  hasOptions: boolean;
  /** Allergens in the dish (to be confirmed by the kitchen). Empty when none are recorded. */
  allergens?: Allergen[];
}

export interface MenuItemOption {
  id: string;
  name: string;
  priceDeltaCents: number;
  isDefault: boolean;
}

export interface MenuOptionGroup {
  name: string;
  options: MenuItemOption[];
}

export interface MenuItemDetail extends MenuItemSummary {
  optionGroups: MenuOptionGroup[];
}

export interface MenuStatus {
  isOpen: boolean;
  /** "HH:MM", 24-hour, in the restaurant's time zone. */
  opensAt: string;
  closesAt: string;
  timeZone: string;
  /** Diner-facing text, e.g. "Open now · until 10:00 PM". */
  label: string;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** "22:00" -> "10:00 PM" */
export function formatClockTime(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
}

/**
 * Open or closed right now, in the restaurant's time zone.
 * Handles hours that cross midnight (e.g. 18:00 to 02:00); equal times mean open all day.
 */
export function computeMenuStatus(
  now: Date,
  hours: { opensAt: string; closesAt: string; timeZone: string },
): MenuStatus {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: hours.timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  const current = hour * 60 + minute;

  const open = toMinutes(hours.opensAt);
  const close = toMinutes(hours.closesAt);
  const isOpen =
    open === close ? true : open < close ? current >= open && current < close : current >= open || current < close;

  return {
    isOpen,
    opensAt: hours.opensAt,
    closesAt: hours.closesAt,
    timeZone: hours.timeZone,
    label: isOpen ? `Open now · until ${formatClockTime(hours.closesAt)}` : `Closed · opens at ${formatClockTime(hours.opensAt)}`,
  };
}
