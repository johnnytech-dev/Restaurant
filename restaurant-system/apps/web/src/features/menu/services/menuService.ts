/**
 * Menu API calls. In mock mode (VITE_USE_MOCK_API, the default) they read the shared
 * CATALOG, the same data the database is seeded with, and follow the API's rules.
 */
import {
  ALLERGENS,
  CATALOG,
  computeMenuStatus,
  isMenuCategoryId,
  MENU_CATEGORIES,
  type CatalogItem,
  type MenuCategory,
  type MenuItemDetail,
  type MenuItemSummary,
  type MenuOptionGroup,
  type MenuStatus,
} from '@studio-cafe/shared';
import { apiClient, ApiError } from '@/lib/apiClient';
import { USE_MOCK_API } from '@/lib/config';

const MOCK_DELAY_MS = 250;
const delay = () => new Promise<void>((resolve) => setTimeout(resolve, MOCK_DELAY_MS));

// ---- Mock sold-out toggles (set from the kitchen screen in mock mode) ----
const AVAILABILITY_KEY = 'studio-cafe.mockAvailability';

function availabilityOverrides(): Record<string, boolean> {
  try {
    return JSON.parse(window.localStorage.getItem(AVAILABILITY_KEY) ?? '{}') as Record<string, boolean>;
  } catch {
    return {};
  }
}

export function setMockAvailability(id: string, isAvailable: boolean): void {
  window.localStorage.setItem(AVAILABILITY_KEY, JSON.stringify({ ...availabilityOverrides(), [id]: isAvailable }));
}

/** The catalog with the kitchen's sold-out toggles applied. */
export function mockCatalog(): CatalogItem[] {
  const overrides = availabilityOverrides();
  return CATALOG.map((item) => (item.id in overrides ? { ...item, isAvailable: overrides[item.id] } : item));
}

function toSummary(item: CatalogItem): MenuItemSummary {
  return {
    id: item.id,
    category: item.category,
    categoryName: MENU_CATEGORIES.find((c) => c.id === item.category)?.name ?? item.category,
    name: item.name,
    description: item.description,
    priceCents: item.priceCents,
    prepTimeMin: item.prepTimeMin,
    imageUrl: item.imageUrl,
    isAvailable: item.isAvailable,
    isVegan: item.isVegan,
    isGlutenFree: item.isGlutenFree,
    hasOptions: item.options.length > 0,
    allergens: ALLERGENS.filter((a) => item.allergens?.includes(a.code))
      .map((a) => ({ code: a.code, name: a.name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

const mock = {
  async getCategories(): Promise<MenuCategory[]> {
    await delay();
    return MENU_CATEGORIES.map((c) => ({
      id: c.id,
      name: c.name,
      itemCount: CATALOG.filter((item) => item.category === c.id).length,
    }));
  },
  async getItems(category?: string): Promise<MenuItemSummary[]> {
    await delay();
    if (category && !isMenuCategoryId(category)) throw new ApiError(400, `Unknown category "${category}"`, 'INVALID_CATEGORY');
    // Same order as the API: sort_order, then name.
    return mockCatalog()
      .filter((item) => !category || item.category === category)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
      .map(toSummary);
  },
  async getItem(id: string): Promise<MenuItemDetail> {
    await delay();
    const item = findCatalogItem(id);
    if (!item) throw new ApiError(404, "We couldn't find that dish.", 'NOT_FOUND');
    const groups = new Map<string, MenuOptionGroup>();
    for (const option of [...item.options].sort((a, b) => a.sortOrder - b.sortOrder)) {
      const group = groups.get(option.group) ?? { name: option.group, options: [] };
      group.options.push({ id: option.id, name: option.name, priceDeltaCents: option.priceDeltaCents, isDefault: option.isDefault });
      groups.set(option.group, group);
    }
    return { ...toSummary(item), optionGroups: [...groups.values()] };
  },
  async getStatus(): Promise<MenuStatus> {
    await delay();
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return computeMenuStatus(new Date(), { opensAt: '11:00', closesAt: '22:00', timeZone });
  },
};

const api = {
  getCategories: () => apiClient.get<MenuCategory[]>('/menu/categories'),
  getItems: (category?: string) =>
    apiClient.get<MenuItemSummary[]>(category ? `/menu/items?category=${encodeURIComponent(category)}` : '/menu/items'),
  getItem: (id: string) => apiClient.get<MenuItemDetail>(`/menu/items/${encodeURIComponent(id)}`),
  getStatus: () => apiClient.get<MenuStatus>('/menu/status'),
};

export const menuService = USE_MOCK_API ? mock : api;

/** Lookup used by the mocks: the catalog entry for a dish id, with sold-out toggles applied. */
export function findCatalogItem(id: string): CatalogItem | undefined {
  return mockCatalog().find((item) => item.id === id);
}
