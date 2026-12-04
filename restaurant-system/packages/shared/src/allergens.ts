/** The 12 allergens tracked per dish (table allergens, migration 4_allergens). Same codes and names as the database. */
export const ALLERGENS = [
  { code: 'gluten', name: 'Gluten' },
  { code: 'dairy', name: 'Dairy' },
  { code: 'eggs', name: 'Eggs' },
  { code: 'peanuts', name: 'Peanuts' },
  { code: 'tree_nuts', name: 'Tree nuts' },
  { code: 'soy', name: 'Soy' },
  { code: 'fish', name: 'Fish' },
  { code: 'shellfish', name: 'Shellfish' },
  { code: 'sesame', name: 'Sesame' },
  { code: 'mustard', name: 'Mustard' },
  { code: 'celery', name: 'Celery' },
  { code: 'sulphites', name: 'Sulphites' },
] as const;

export type AllergenCode = (typeof ALLERGENS)[number]['code'];

export interface Allergen {
  code: string;
  name: string;
}

export const isAllergenCode = (value: string): value is AllergenCode => ALLERGENS.some((a) => a.code === value);

/** GET /ratings/summary */
export interface RatingsSummary {
  /** One decimal, or null when there are fewer than RATINGS_MIN_COUNT ratings (too small a sample to show). */
  average: number | null;
  count: number;
  /** Up to 5 recent ratings of 4 stars or more (only when average is shown). Never a full name or phone number. */
  recent: { rating: number; comment: string | null; firstName: string; date: string }[];
}

export const RATINGS_MIN_COUNT = 5;

/** POST /orders/:id/reorder */
export interface ReorderResult {
  /** Number of items added (sum of quantities). */
  added: number;
  skipped: { name: string; reason: string }[];
}
