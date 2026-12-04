/**
 * Menu search and filters, kept in the URL so a filtered menu survives refresh, back and sharing:
 *   ?q=burger&vegan=1&gf=1&avail=1&no=gluten,dairy
 * Search matches dish names and descriptions (case- and accent-insensitive). A search looks across
 * every category; without one, the list is the selected category. Filters apply on top of either.
 */
import { isAllergenCode, type AllergenCode, type MenuItemSummary } from '@studio-cafe/shared';

export interface MenuFilters {
  q: string;
  vegan: boolean;
  glutenFree: boolean;
  availableNow: boolean;
  /** Hide dishes containing any of these allergens. */
  exclude: AllergenCode[];
}

export const EMPTY_FILTERS: MenuFilters = { q: '', vegan: false, glutenFree: false, availableNow: false, exclude: [] };
const FILTER_KEYS = ['q', 'vegan', 'gf', 'avail', 'no'] as const;

export function readFilters(params: URLSearchParams): MenuFilters {
  const exclude = (params.get('no') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(isAllergenCode);
  return {
    q: (params.get('q') ?? '').slice(0, 80),
    vegan: params.get('vegan') === '1',
    glutenFree: params.get('gf') === '1',
    availableNow: params.get('avail') === '1',
    exclude: [...new Set(exclude)],
  };
}

/** Returns new params with the filters written in (others, like ?table= and ?category=, are kept). */
export function writeFilters(params: URLSearchParams, filters: Partial<MenuFilters>): URLSearchParams {
  const next = new URLSearchParams(params);
  const merged = { ...readFilters(params), ...filters };
  FILTER_KEYS.forEach((key) => next.delete(key));
  if (merged.q.trim()) next.set('q', merged.q);
  if (merged.vegan) next.set('vegan', '1');
  if (merged.glutenFree) next.set('gf', '1');
  if (merged.availableNow) next.set('avail', '1');
  if (merged.exclude.length) next.set('no', merged.exclude.join(','));
  return next;
}

export function clearFilters(params: URLSearchParams): URLSearchParams {
  return writeFilters(params, EMPTY_FILTERS);
}

/** True when a chip or allergen filter is on (the search box is counted separately). */
export const hasChipFilters = (f: MenuFilters) => f.vegan || f.glutenFree || f.availableNow || f.exclude.length > 0;
export const hasAnyFilter = (f: MenuFilters) => hasChipFilters(f) || f.q.trim() !== '';

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function matchesSearch(item: Pick<MenuItemSummary, 'name' | 'description'>, q: string): boolean {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = fold(`${item.name} ${item.description}`);
  return words.every((w) => text.includes(w));
}

/** The dishes to show: search across all categories, or the active category, then the filters. */
export function applyFilters(items: readonly MenuItemSummary[], filters: MenuFilters, category: string): MenuItemSummary[] {
  const searching = filters.q.trim() !== '';
  return items.filter(
    (item) =>
      (searching ? matchesSearch(item, filters.q) : item.category === category) &&
      (!filters.vegan || item.isVegan) &&
      (!filters.glutenFree || item.isGlutenFree) &&
      (!filters.availableNow || item.isAvailable) &&
      (!filters.exclude.length || !(item.allergens ?? []).some((a) => (filters.exclude as string[]).includes(a.code))),
  );
}

export const dishCount = (n: number) => (n === 1 ? '1 dish' : `${n} dishes`);
