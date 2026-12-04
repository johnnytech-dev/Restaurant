/**
 * Admin menu management on the existing tables: menu_categories, menu_items, menu_item_options.
 * Every rule is enforced here (and by the database constraints), never only in the browser.
 *
 * After each change, diners' menus are told to refetch (menu:changed), and sold-out toggles also
 * send menu:availability, so the kitchen screen, the admin dashboard and diners stay in sync.
 */
import { isAllergenCode } from '@studio-cafe/shared';
import type {
  AdminCategory,
  AdminCategoryInput,
  AdminMenuItem,
  AdminMenuItemDetail,
  AdminMenuItemInput,
  AdminMenuOption,
  AdminMenuQuery,
  AdminOptionInput,
  Page,
} from '@studio-cafe/shared';
import { Prisma } from '@prisma/client';
import { HttpError } from '../../utils/httpError.js';
import { isUniqueViolation, prisma } from '../../utils/prisma.js';
import { isUuid } from '../menu/menu.service.js';
import { notifyMenuAvailability, notifyMenuChanged } from '../notifications/notify.js';
import { audit, changedFields } from './audit.service.js';
import { imageStorage } from './imageStorage.js';

const itemNotFound = () => new HttpError(404, "We couldn't find that dish.", 'NOT_FOUND');
const categoryNotFound = () => new HttpError(404, "We couldn't find that category.", 'NOT_FOUND');
const optionNotFound = () => new HttpError(404, "That option doesn't belong to this dish.", 'NOT_FOUND');

/** Which unique constraint a P2002 came from (Prisma puts columns or the index name in meta.target). */
function uniqueTarget(error: unknown): string {
  const target = (error as { meta?: { target?: unknown } })?.meta?.target;
  return `${Array.isArray(target) ? target.join(',') : String(target ?? '')} ${(error as Error)?.message ?? ''}`.toLowerCase();
}

const isForeignKeyViolation = (error: unknown) =>
  (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') || (error as { code?: string })?.code === 'P2003';

// ---------------------------------------------------------------------------
// Dishes
// ---------------------------------------------------------------------------

const itemInclude = {
  category: { select: { id: true, slug: true, name: true, sortOrder: true } },
  _count: { select: { options: true } },
  allergens: { select: { allergen: { select: { code: true } } } },
} as const;

type ItemRow = Prisma.MenuItemGetPayload<{ include: typeof itemInclude }>;

function toAdminItem(row: ItemRow): AdminMenuItem {
  return {
    id: row.id,
    categoryId: row.categoryId,
    categorySlug: row.category.slug,
    categoryName: row.category.name,
    name: row.name,
    description: row.description,
    priceCents: row.priceCents,
    imageUrl: row.imageUrl,
    prepTimeMin: row.prepTimeMin,
    isAvailable: row.isAvailable,
    isActive: row.isActive,
    isVegan: row.isVegan,
    isGlutenFree: row.isGlutenFree,
    stationLabel: row.stationLabel,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    optionCount: row._count.options,
    allergenCodes: row.allergens.map((a) => a.allergen.code).sort(),
  };
}

function toAdminOption(row: { id: string; groupName: string; name: string; priceDeltaCents: number; isDefault: boolean; sortOrder: number }): AdminMenuOption {
  return { id: row.id, groupName: row.groupName, name: row.name, priceDeltaCents: row.priceDeltaCents, isDefault: row.isDefault, sortOrder: row.sortOrder };
}

/** Every dish, including sold-out and archived ones, filtered, sorted and paged. */
export async function listItems(query: AdminMenuQuery): Promise<Page<AdminMenuItem>> {
  const { search, categoryId, status = 'all', sort = 'category', order = 'asc', page = 1, pageSize = 20 } = query;
  if (categoryId && !isUuid(categoryId)) throw categoryNotFound();

  const where: Prisma.MenuItemWhereInput = {
    ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
    ...(categoryId ? { categoryId } : {}),
    ...(status === 'available' ? { isActive: true, isAvailable: true } : {}),
    ...(status === 'sold_out' ? { isActive: true, isAvailable: false } : {}),
    ...(status === 'archived' ? { isActive: false } : {}),
  };
  // A restaurant menu is a few hundred rows at most: filter in SQL, sort and page in memory so
  // "category" can sort by the category's own display order.
  const rows = await prisma.menuItem.findMany({ where, include: itemInclude });
  const dir = order === 'desc' ? -1 : 1;
  const byName = (a: ItemRow, b: ItemRow) => a.name.localeCompare(b.name);
  const compare: Record<string, (a: ItemRow, b: ItemRow) => number> = {
    name: byName,
    price: (a, b) => a.priceCents - b.priceCents || byName(a, b),
    createdAt: (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || byName(a, b),
    category: (a, b) => a.category.sortOrder - b.category.sortOrder || a.sortOrder - b.sortOrder || byName(a, b),
  };
  rows.sort((a, b) => compare[sort](a, b) * dir);
  const start = (page - 1) * pageSize;
  return { rows: rows.slice(start, start + pageSize).map(toAdminItem), total: rows.length, page, pageSize };
}

async function findItemRow(id: string) {
  if (!isUuid(id)) throw itemNotFound();
  const row = await prisma.menuItem.findUnique({ where: { id }, include: itemInclude });
  if (!row) throw itemNotFound();
  return row;
}

export async function getItem(id: string): Promise<AdminMenuItemDetail> {
  const row = await findItemRow(id);
  const [options, orderItems, cartItems] = await Promise.all([
    prisma.menuItemOption.findMany({ where: { menuItemId: id }, orderBy: [{ groupName: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }] }),
    prisma.orderItem.count({ where: { menuItemId: id } }),
    prisma.cartItem.count({ where: { menuItemId: id } }),
  ]);
  return { ...toAdminItem(row), options: options.map(toAdminOption), usage: { orderItems, cartItems } };
}

async function assertCategory(categoryId: string) {
  if (!isUuid(categoryId) || !(await prisma.menuCategory.findUnique({ where: { id: categoryId }, select: { id: true } }))) {
    throw new HttpError(400, 'Choose a category that exists.', 'INVALID_CATEGORY');
  }
}

function duplicateDish(name: string) {
  return new HttpError(409, `There is already a dish called "${name}" in that category.`, 'DUPLICATE_NAME', { field: 'name' });
}

/** Replaces a dish's allergens (menu_item_allergens) with the given codes. Unknown codes are rejected. */
async function setAllergens(menuItemId: string, codes: string[]) {
  const unique = [...new Set(codes)];
  const bad = unique.filter((c) => !isAllergenCode(c));
  if (bad.length) throw new HttpError(400, `Unknown allergen: ${bad.join(', ')}`, 'VALIDATION_ERROR', { field: 'allergenCodes' });
  const rows = unique.length ? await prisma.allergen.findMany({ where: { code: { in: unique } }, select: { id: true } }) : [];
  await prisma.$transaction(async (tx) => {
    await tx.menuItemAllergen.deleteMany({ where: { menuItemId } });
    for (const row of rows) await tx.menuItemAllergen.create({ data: { menuItemId, allergenId: row.id } });
  });
}

/** What the audit log keeps for a dish (no timestamps or counts). */
const auditDish = (item: AdminMenuItem) => {
  const { createdAt: _c, updatedAt: _u, optionCount: _o, categorySlug: _s, ...rest } = item;
  return rest;
};

export async function createItem({ allergenCodes, ...input }: AdminMenuItemInput): Promise<AdminMenuItemDetail> {
  await assertCategory(input.categoryId);
  let id: string;
  try {
    ({ id } = await prisma.menuItem.create({ data: input, select: { id: true } }));
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicateDish(input.name);
    throw error;
  }
  if (allergenCodes) await setAllergens(id, allergenCodes);
  notifyMenuChanged({ menuItemId: id });
  const created = await getItem(id);
  await audit({ action: 'menu_item.create', entity: 'menu_item', entityId: id, after: auditDish(created) });
  return created;
}

/** Partial update. The id and its relationships (options, cart lines, order history) are kept. */
export async function updateItem(id: string, { allergenCodes, ...input }: Partial<AdminMenuItemInput> & { isActive?: boolean }): Promise<AdminMenuItemDetail> {
  const before = await findItemRow(id);
  const beforeView = toAdminItem(before);
  if (input.categoryId && input.categoryId !== before.categoryId) await assertCategory(input.categoryId);
  try {
    await prisma.menuItem.update({ where: { id }, data: input });
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicateDish(input.name ?? before.name);
    throw error;
  }
  if (input.imageUrl !== undefined && before.imageUrl && input.imageUrl !== before.imageUrl) await removeImageIfUnused(before.imageUrl);
  if (allergenCodes) await setAllergens(id, allergenCodes);
  if (input.isAvailable !== undefined && input.isAvailable !== before.isAvailable) notifyMenuAvailability({ menuItemId: id, isAvailable: input.isAvailable });
  notifyMenuChanged({ menuItemId: id });
  const updated = await getItem(id);
  const diff = changedFields(auditDish(beforeView) as Record<string, unknown>, auditDish(updated) as Record<string, unknown>);
  if (Object.keys(diff.after).length) {
    // Price changes get their own action so they're easy to find. Orders keep their own price snapshots.
    const action = 'priceCents' in diff.after ? 'menu_item.price_change' : input.isActive === false ? 'menu_item.archive' : input.isActive === true ? 'menu_item.restore' : 'menu_item.update';
    // The dish name is always included, so the log reads "Changed a price: Smoked Wagyu Burger".
    await audit({ action, entity: 'menu_item', entityId: id, before: { name: before.name, ...diff.before }, after: { name: updated.name, ...diff.after } });
  }
  return updated;
}

/**
 * Permanent delete, only when nothing points at the dish:
 * - order_items: we refuse (the FK would set menu_item_id to NULL and cut the receipt's link to the dish).
 * - cart_items: the FK is ON DELETE RESTRICT, so open bags block it.
 * Archiving (is_active = false) is the normal way to take a dish off the menu.
 */
export async function deleteItem(id: string): Promise<void> {
  const row = await findItemRow(id);
  const [orderItems, cartItems] = await Promise.all([
    prisma.orderItem.count({ where: { menuItemId: id } }),
    prisma.cartItem.count({ where: { menuItemId: id } }),
  ]);
  if (orderItems > 0) {
    throw new HttpError(409, `${row.name} appears in ${orderItems} past order line(s), so it can't be deleted. Archive it instead.`, 'IN_ORDER_HISTORY', { orderItems });
  }
  if (cartItems > 0) {
    throw new HttpError(409, `${row.name} is in ${cartItems} customer bag(s) right now, so it can't be deleted. Archive it instead.`, 'IN_CARTS', { cartItems });
  }
  try {
    await prisma.menuItem.delete({ where: { id } }); // menu_item_options cascade
  } catch (error) {
    if (isForeignKeyViolation(error)) throw new HttpError(409, `${row.name} is still referenced, so it can't be deleted. Archive it instead.`, 'IN_USE');
    throw error;
  }
  if (row.imageUrl) await removeImageIfUnused(row.imageUrl);
  notifyMenuChanged({ menuItemId: id });
  await audit({ action: 'menu_item.delete', entity: 'menu_item', entityId: id, before: auditDish(toAdminItem(row)) });
}

/** Deletes an uploaded photo once no dish uses it any more. */
async function removeImageIfUnused(url: string) {
  if ((await prisma.menuItem.count({ where: { imageUrl: url } })) === 0) await imageStorage.remove(url);
}

// ---------------------------------------------------------------------------
// Options (menu_item_options). One default per group is a partial unique index in the
// database, so the old default is cleared in the same transaction before the new one is set.
// ---------------------------------------------------------------------------

function optionConflict(error: unknown, name: string): HttpError {
  return uniqueTarget(error).includes('default')
    ? new HttpError(409, 'Another option in that group was just made the default. Refresh and try again.', 'DEFAULT_CONFLICT')
    : new HttpError(409, `"${name}" already exists in that option group.`, 'DUPLICATE_OPTION', { field: 'name' });
}

async function findOption(menuItemId: string, optionId: string) {
  if (!isUuid(optionId)) throw optionNotFound();
  const option = await prisma.menuItemOption.findFirst({ where: { id: optionId, menuItemId } });
  if (!option) throw optionNotFound();
  return option;
}

export async function createOption(menuItemId: string, input: AdminOptionInput): Promise<AdminMenuItemDetail> {
  await findItemRow(menuItemId);
  try {
    await prisma.$transaction(async (tx) => {
      // The first option in a new group becomes its default, so diners always get a sensible choice.
      const groupSize = await tx.menuItemOption.count({ where: { menuItemId, groupName: input.groupName } });
      const isDefault = input.isDefault || groupSize === 0;
      if (isDefault) await tx.menuItemOption.updateMany({ where: { menuItemId, groupName: input.groupName, isDefault: true }, data: { isDefault: false } });
      await tx.menuItemOption.create({ data: { ...input, isDefault, menuItemId } });
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw optionConflict(error, input.name);
    throw error;
  }
  notifyMenuChanged({ menuItemId });
  await audit({ action: 'menu_option.create', entity: 'menu_item', entityId: menuItemId, after: input });
  return getItem(menuItemId);
}

export async function updateOption(menuItemId: string, optionId: string, input: Partial<AdminOptionInput>): Promise<AdminMenuItemDetail> {
  await findItemRow(menuItemId);
  const before = await findOption(menuItemId, optionId);
  const groupName = input.groupName ?? before.groupName;
  const isDefault = input.isDefault ?? before.isDefault;
  if (before.isDefault && input.isDefault === false) {
    const others = await prisma.menuItemOption.count({ where: { menuItemId, groupName: before.groupName, id: { not: optionId } } });
    if (others > 0 && groupName === before.groupName) {
      throw new HttpError(400, 'Each group needs a default. Make another option the default instead.', 'DEFAULT_REQUIRED');
    }
  }
  try {
    await prisma.$transaction(async (tx) => {
      if (isDefault) {
        await tx.menuItemOption.updateMany({ where: { menuItemId, groupName, isDefault: true, id: { not: optionId } }, data: { isDefault: false } });
      }
      await tx.menuItemOption.update({ where: { id: optionId }, data: { ...input, isDefault } });
      if (before.isDefault && groupName !== before.groupName) await promoteDefault(tx, menuItemId, before.groupName);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw optionConflict(error, input.name ?? before.name);
    throw error;
  }
  notifyMenuChanged({ menuItemId });
  const { id: _i, menuItemId: _m, ...beforeOption } = before;
  await audit({ action: 'menu_option.update', entity: 'menu_item', entityId: menuItemId, ...changedFields(beforeOption as Record<string, unknown>, { ...input, isDefault }) });
  return getItem(menuItemId);
}

/**
 * Deletes an option. Bag lines that chose it are removed by the database (fk_cart_item_option
 * ON DELETE CASCADE); receipts keep the option name, which order_items stores as text.
 */
export async function deleteOption(menuItemId: string, optionId: string): Promise<AdminMenuItemDetail> {
  await findItemRow(menuItemId);
  const option = await findOption(menuItemId, optionId);
  await prisma.$transaction(async (tx) => {
    await tx.menuItemOption.delete({ where: { id: optionId } });
    if (option.isDefault) await promoteDefault(tx, menuItemId, option.groupName);
  });
  notifyMenuChanged({ menuItemId });
  await audit({ action: 'menu_option.delete', entity: 'menu_item', entityId: menuItemId, before: { groupName: option.groupName, name: option.name, priceDeltaCents: option.priceDeltaCents, isDefault: option.isDefault } });
  return getItem(menuItemId);
}

/** Makes the first remaining option of a group its default, if the group has none. */
async function promoteDefault(tx: Prisma.TransactionClient, menuItemId: string, groupName: string) {
  const rest = await tx.menuItemOption.findMany({ where: { menuItemId, groupName }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] });
  if (rest.length > 0 && !rest.some((o) => o.isDefault)) await tx.menuItemOption.update({ where: { id: rest[0].id }, data: { isDefault: true } });
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export async function listCategories(search?: string): Promise<AdminCategory[]> {
  const rows = await prisma.menuCategory.findMany({
    where: search ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { slug: { contains: search, mode: 'insensitive' } }] } : {},
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    include: { _count: { select: { items: true } } },
  });
  const active = await prisma.menuItem.findMany({ where: { isActive: true }, select: { categoryId: true } });
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    sortOrder: c.sortOrder,
    isActive: c.isActive,
    itemCount: c._count.items,
    activeItemCount: active.filter((i) => i.categoryId === c.id).length,
  }));
}

function categoryConflict(error: unknown, input: Partial<AdminCategoryInput>): HttpError {
  return uniqueTarget(error).includes('slug')
    ? new HttpError(409, `The slug "${input.slug}" is already used by another category.`, 'DUPLICATE_SLUG', { field: 'slug' })
    : new HttpError(409, `There is already a category called "${input.name}".`, 'DUPLICATE_NAME', { field: 'name' });
}

async function getCategory(id: string): Promise<AdminCategory> {
  const category = (await listCategories()).find((c) => c.id === id);
  if (!category) throw categoryNotFound();
  return category;
}

export async function createCategory(input: AdminCategoryInput): Promise<AdminCategory> {
  let id: string;
  try {
    ({ id } = await prisma.menuCategory.create({ data: input, select: { id: true } }));
  } catch (error) {
    if (isUniqueViolation(error)) throw categoryConflict(error, input);
    throw error;
  }
  notifyMenuChanged({ menuItemId: null });
  await audit({ action: 'category.create', entity: 'category', entityId: id, after: input });
  return getCategory(id);
}

export async function updateCategory(id: string, input: Partial<AdminCategoryInput>): Promise<AdminCategory> {
  const existing = isUuid(id) ? await prisma.menuCategory.findUnique({ where: { id } }) : null;
  if (!existing) throw categoryNotFound();
  try {
    await prisma.menuCategory.update({ where: { id }, data: input });
  } catch (error) {
    if (isUniqueViolation(error)) throw categoryConflict(error, input);
    throw error;
  }
  notifyMenuChanged({ menuItemId: null });
  const { id: _i, ...beforeCategory } = existing;
  await audit({ action: 'category.update', entity: 'category', entityId: id, ...changedFields(beforeCategory as Record<string, unknown>, input) });
  return getCategory(id);
}

/**
 * Sets the display order of all categories at once (drag and drop): ids in the new order.
 * Every existing category must be listed exactly once.
 */
export async function reorderCategories(ids: string[]): Promise<AdminCategory[]> {
  const current = await prisma.menuCategory.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { id: true, sortOrder: true } });
  const known = new Set(current.map((c) => c.id));
  if (ids.length !== current.length || new Set(ids).size !== ids.length || ids.some((i) => !known.has(i))) {
    throw new HttpError(400, 'The category list changed. Refresh and try again.', 'CATEGORIES_CHANGED');
  }
  await prisma.$transaction(async (tx) => {
    for (const [index, id] of ids.entries()) await tx.menuCategory.update({ where: { id }, data: { sortOrder: index + 1 } });
  });
  notifyMenuChanged({ menuItemId: null });
  await audit({ action: 'category.reorder', entity: 'category', before: { order: current.map((c) => c.id) }, after: { order: ids } });
  return listCategories();
}

/** Only empty categories can be deleted (menu_items.category_id is ON DELETE RESTRICT). */
export async function deleteCategory(id: string): Promise<void> {
  const category = await getCategory(id);
  if (category.itemCount > 0) {
    throw new HttpError(
      409,
      `${category.name} still has ${category.itemCount} dish(es), including archived ones, so it can't be deleted. Deactivate it to hide it from the menu instead.`,
      'CATEGORY_IN_USE',
      { itemCount: category.itemCount },
    );
  }
  try {
    await prisma.menuCategory.delete({ where: { id } });
  } catch (error) {
    if (isForeignKeyViolation(error)) throw new HttpError(409, `${category.name} still has dishes. Deactivate it instead.`, 'CATEGORY_IN_USE');
    throw error;
  }
  notifyMenuChanged({ menuItemId: null });
  await audit({ action: 'category.delete', entity: 'category', entityId: id, before: { name: category.name, slug: category.slug } });
}
