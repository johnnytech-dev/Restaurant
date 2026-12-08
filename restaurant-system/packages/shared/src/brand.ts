/**
 * The brand, in one place. Every screen, email, SMS, ticket, file name and storage key reads it from
 * here (or the restaurant's own name from GET /restaurant, restaurant_settings.name). Never type the
 * brand name directly in a component.
 */
export const BRAND = {
  /** Shown everywhere the restaurant is named (the live name comes from restaurant_settings.name). */
  name: 'Studio Cafe',
  /** Short label for the guest account and password rules. */
  shortName: 'Studio',
  /** Installed-app label under the home-screen icon (manifest short_name, at most 12 characters). */
  appName: 'Studio Cafe',
  /** Letters in the logo tile. */
  monogram: 'SC',
  /** URLs, cache names, storage keys: "studio-cafe". */
  slug: 'studio-cafe',
  /** Cookies and other snake_case names: "studio_cafe". */
  snakeSlug: 'studio_cafe',
  /** SMS sender ID and other places without spaces (max 11 characters for an SMS sender). */
  compactName: 'StudioCafe',
  /** Order numbers: "SC-8001", shown as "#SC-8001". */
  orderPrefix: 'SC',
  /** Demo staff accounts: kitchen@studiocafe.test. */
  emailDomain: 'studiocafe.test',
  tagline: 'Seasonal plates, small-batch brews and good company, from the counter to your table.',
} as const;

export type Brand = typeof BRAND;

/** Order numbers from any era: the current "SC-8001", and orders from before the rename, which keep their original two-letter prefix (history is never rewritten). */
export const PUBLIC_ID_PATTERN = /^[A-Z]{2}-\d{1,12}$/;
