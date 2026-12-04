/**
 * Menu reads for diners, from menu_categories, menu_items and menu_item_options.
 * Only active categories and dishes are shown (is_active); sold-out dishes (is_available = false)
 * are included so the UI can show them disabled. Explicit `select`s keep station_label out.
 */
import type {
  MenuCategory,
  MenuCategoryId,
  MenuItemDetail,
  MenuItemSummary,
  MenuOptionGroup,
  MenuStatus,
} from '@studio-cafe/shared';
import { computeMenuStatus } from '@studio-cafe/shared';
import { HttpError } from '../../utils/httpError.js';
import { prisma } from '../../utils/prisma.js';
import { notifyMenuAvailability } from '../notifications/notify.js';
import { getSettings } from '../settings/settings.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: string) => UUID.test(value);

const summarySelect = {
  id: true,
  name: true,
  description: true,
  priceCents: true,
  prepTimeMin: true,
  imageUrl: true,
  isAvailable: true,
  isVegan: true,
  isGlutenFree: true,
  sortOrder: true,
  category: { select: { slug: true, name: true, sortOrder: true } },
  options: { select: { id: true } },
  allergens: { select: { allergen: { select: { code: true, name: true } } } },
} as const;

interface SummaryRow {
  id: string;
  name: string;
  description: string;
  priceCents: number;
  prepTimeMin: number;
  imageUrl: string | null;
  isAvailable: boolean;
  isVegan: boolean;
  isGlutenFree: boolean;
  sortOrder: number;
  category: { slug: string; name: string; sortOrder: number };
  options: { id: string }[];
  allergens: { allergen: { code: string; name: string } }[];
}

function toSummary(row: SummaryRow): MenuItemSummary {
  return {
    id: row.id,
    category: row.category.slug as MenuCategoryId,
    categoryName: row.category.name,
    name: row.name,
    description: row.description,
    priceCents: row.priceCents,
    prepTimeMin: row.prepTimeMin,
    imageUrl: row.imageUrl,
    isAvailable: row.isAvailable,
    isVegan: row.isVegan,
    isGlutenFree: row.isGlutenFree,
    hasOptions: row.options.length > 0,
    allergens: row.allergens.map((a) => a.allergen).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** Active categories in display order, each with its count of active dishes. */
export async function listCategories(): Promise<MenuCategory[]> {
  const rows = await prisma.menuCategory.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: 'asc' },
    select: { slug: true, name: true, _count: { select: { items: { where: { isActive: true } } } } },
  });
  return rows.map((c) => ({ id: c.slug as MenuCategoryId, name: c.name, itemCount: c._count.items }));
}

/** Active dishes (optionally one category by slug), in category then dish order. */
export async function listItems(categorySlug?: string): Promise<MenuItemSummary[]> {
  if (categorySlug !== undefined) {
    const exists = await prisma.menuCategory.findFirst({ where: { slug: categorySlug, isActive: true }, select: { id: true } });
    if (!exists) throw new HttpError(400, `Unknown category "${categorySlug}"`, 'INVALID_CATEGORY');
  }
  const rows: SummaryRow[] = await prisma.menuItem.findMany({
    where: { isActive: true, category: { isActive: true, ...(categorySlug ? { slug: categorySlug } : {}) } },
    select: summarySelect,
  });
  return rows
    .sort((a, b) => a.category.sortOrder - b.category.sortOrder || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map(toSummary);
}

export async function getItem(id: string): Promise<MenuItemDetail> {
  const notFound = new HttpError(404, "We couldn't find that dish.", 'NOT_FOUND');
  if (!isUuid(id)) throw notFound;
  const row = await prisma.menuItem.findFirst({
    where: { id, isActive: true, category: { isActive: true } },
    select: {
      ...summarySelect,
      options: {
        select: { id: true, groupName: true, name: true, priceDeltaCents: true, isDefault: true, sortOrder: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      },
    },
  });
  if (!row) throw notFound;

  const groups = new Map<string, MenuOptionGroup>();
  for (const option of row.options) {
    const group = groups.get(option.groupName) ?? { name: option.groupName, options: [] };
    group.options.push({ id: option.id, name: option.name, priceDeltaCents: option.priceDeltaCents, isDefault: option.isDefault });
    groups.set(option.groupName, group);
  }
  return { ...toSummary(row), optionGroups: [...groups.values()] };
}

/** Sold-out toggle (kitchen). Diners' menus update live through the menu:availability event. */
export async function setAvailability(id: string, isAvailable: boolean): Promise<MenuItemSummary> {
  if (!isUuid(id) || !(await prisma.menuItem.findUnique({ where: { id }, select: { id: true } }))) {
    throw new HttpError(404, "We couldn't find that dish.", 'NOT_FOUND');
  }
  await prisma.menuItem.update({ where: { id }, data: { isAvailable } });
  notifyMenuAvailability({ menuItemId: id, isAvailable });
  return toSummary(await prisma.menuItem.findUniqueOrThrow({ where: { id }, select: summarySelect }));
}

export async function getStatus(now: Date = new Date()): Promise<MenuStatus> {
  const s = await getSettings();
  return computeMenuStatus(now, { opensAt: s.opensAt, closesAt: s.closesAt, timeZone: s.timeZone });
}
