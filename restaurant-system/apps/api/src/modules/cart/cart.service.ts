/**
 * Carts (carts, cart_items). Rules:
 * - A cart belongs to a user OR a guest token (ck_cart_single_owner), never both.
 * - Prices ALWAYS come from the database (menu_items.price_cents + menu_item_options.price_delta_cents).
 * - The same dish + option + note is one line (expression index uq_cart_items_line): adding it again
 *   raises the quantity. Empty notes are stored as NULL so they compare equal.
 * - Totals come from calculateTotals() with the tax rate and fees in restaurant_settings.
 */
import {
  buildLineKey,
  calculateTotals,
  MAX_LINE_QUANTITY,
  normalizeNotes,
  unitPriceCents,
  type AddCartItemInput,
  type CartLine,
  type CartResponse,
  type FulfillmentType,
} from '@studio-cafe/shared';
import { HttpError } from '../../utils/httpError.js';
import { isUniqueViolation, prisma } from '../../utils/prisma.js';
import type { CartOwner } from '../../utils/requestOwner.js';
import { isUuid } from '../menu/menu.service.js';
import { getSettings, pricingOf } from '../settings/settings.service.js';

export type { CartOwner };

interface CartRecord {
  id: string;
  userId: string | null;
  guestToken: string | null;
  tableNumber?: number | null;
}

const quantityLimitError = () =>
  new HttpError(400, `You can add up to ${MAX_LINE_QUANTITY} of one item.`, 'QUANTITY_LIMIT', { max: MAX_LINE_QUANTITY });
const lineNotFound = () => new HttpError(404, 'That item is no longer in your bag.', 'NOT_FOUND');
const dishNotFound = () => new HttpError(404, "We couldn't find that dish.", 'NOT_FOUND');

export async function findCart(owner: CartOwner): Promise<CartRecord | null> {
  if ('userId' in owner) return prisma.cart.findUnique({ where: { userId: owner.userId } });
  if (!owner.guestToken) return null;
  return prisma.cart.findUnique({ where: { guestToken: owner.guestToken } });
}

async function getOrCreateCart(owner: CartOwner): Promise<CartRecord> {
  const existing = await findCart(owner);
  if (existing) return existing;
  if (!('userId' in owner) && !owner.guestToken) throw new HttpError(400, 'Missing guest session.', 'NO_SESSION');
  try {
    return await prisma.cart.create({ data: 'userId' in owner ? { userId: owner.userId } : { guestToken: owner.guestToken! } });
  } catch (error) {
    if (isUniqueViolation(error)) return (await findCart(owner))!; // created by a parallel request
    throw error;
  }
}

/** Looks up the dish and option and returns the server-side unit price. */
async function resolvePricing(menuItemId: string, optionId: string | null | undefined) {
  if (!isUuid(menuItemId) || (optionId && !isUuid(optionId))) throw dishNotFound();
  const item = await prisma.menuItem.findFirst({
    where: { id: menuItemId, isActive: true, category: { isActive: true } },
    include: { options: true },
  });
  if (!item) throw dishNotFound();
  if (!item.isAvailable) throw new HttpError(409, `${item.name} is sold out right now.`, 'ITEM_UNAVAILABLE', { itemId: item.id });

  const option = optionId ? (item.options.find((o) => o.id === optionId) ?? null) : (item.options.find((o) => o.isDefault) ?? null);
  if (optionId && !option) throw new HttpError(400, "That option isn't available for this dish.", 'INVALID_OPTION');
  return { item, option, unitPriceCents: unitPriceCents(item.priceCents, option?.priceDeltaCents ?? 0) };
}

/** Builds the response from current menu prices and refreshes stale price snapshots. */
export async function buildCartView(cartId: string | null, fulfillment: FulfillmentType): Promise<CartResponse> {
  const pricing = pricingOf(await getSettings());
  const rows = cartId
    ? await prisma.cartItem.findMany({
        where: { cartId },
        include: { menuItem: { include: { category: { select: { slug: true, isActive: true } } } }, option: true },
        orderBy: { createdAt: 'asc' },
      })
    : [];

  const items: CartLine[] = [];
  for (const row of rows) {
    const current = unitPriceCents(row.menuItem.priceCents, row.option?.priceDeltaCents ?? 0);
    if (current !== row.unitPriceCents) {
      await prisma.cartItem.update({ where: { id: row.id }, data: { unitPriceCents: current } });
    }
    items.push({
      id: row.id,
      lineKey: buildLineKey(row.menuItemId, row.optionId, row.notes),
      menuItemId: row.menuItemId,
      name: row.menuItem.name,
      imageUrl: row.menuItem.imageUrl,
      category: row.menuItem.category.slug,
      prepTimeMin: row.menuItem.prepTimeMin,
      portionOptionId: row.optionId,
      portionOptionName: row.option?.name ?? null,
      notes: row.notes ?? '',
      quantity: row.quantity,
      unitPriceCents: current,
      lineTotalCents: current * row.quantity,
      isAvailable: row.menuItem.isAvailable && row.menuItem.isActive && row.menuItem.category.isActive,
    });
  }

  // Sold-out lines stay visible but are not charged.
  const totals = calculateTotals(items.filter((l) => l.isAvailable), fulfillment, pricing);
  return { items, totals, pricing };
}

export async function getCart(owner: CartOwner, fulfillment: FulfillmentType): Promise<CartResponse> {
  const cart = await findCart(owner);
  return { ...(await buildCartView(cart?.id ?? null, fulfillment)), tableNumber: cart?.tableNumber ?? null };
}

/**
 * Saves the dine-in table from a table QR code on the cart (carts.table_number), or clears it with null.
 * The number must be between 1 and restaurant_settings.table_count.
 */
export async function setTable(owner: CartOwner, table: number | null, tableCount: number): Promise<number | null> {
  if (table !== null && (!Number.isInteger(table) || table < 1 || table > tableCount)) {
    throw new HttpError(400, `There is no table ${table}. Tables are numbered 1 to ${tableCount}.`, 'INVALID_TABLE', { tableCount });
  }
  if (table === null) {
    const existing = await findCart(owner);
    if (existing) await prisma.cart.update({ where: { id: existing.id }, data: { tableNumber: null } });
    return null;
  }
  const cart = await getOrCreateCart(owner);
  await prisma.cart.update({ where: { id: cart.id }, data: { tableNumber: table } });
  return table;
}

/** Finds the line this dish/option/note would merge into. */
function findLine(cartId: string, menuItemId: string, optionId: string | null, notes: string | null) {
  return prisma.cartItem.findFirst({ where: { cartId, menuItemId, optionId, notes } });
}

export async function addItem(
  owner: CartOwner,
  input: AddCartItemInput,
  fulfillment: FulfillmentType,
): Promise<{ cartId: string; cart: CartResponse }> {
  const { item, option, unitPriceCents: price } = await resolvePricing(input.menuItemId, input.portionOptionId);
  const cart = await getOrCreateCart(owner);
  const notes = normalizeNotes(input.notes) || null;
  const optionId = option?.id ?? null;

  for (let attempt = 0; attempt < 2; attempt++) {
    const existing = await findLine(cart.id, item.id, optionId, notes);
    if (existing) {
      if (existing.quantity + input.quantity > MAX_LINE_QUANTITY) throw quantityLimitError();
      await prisma.cartItem.update({ where: { id: existing.id }, data: { quantity: { increment: input.quantity }, unitPriceCents: price } });
      break;
    }
    try {
      await prisma.cartItem.create({
        data: { cartId: cart.id, menuItemId: item.id, optionId, notes, quantity: input.quantity, unitPriceCents: price },
      });
      break;
    } catch (error) {
      if (!isUniqueViolation(error) || attempt === 1) throw error; // a parallel add created the line: merge into it
    }
  }
  return { cartId: cart.id, cart: await buildCartView(cart.id, fulfillment) };
}

/** Sets a line's quantity; 0 removes it. Raising the quantity of a sold-out dish is refused. */
export async function updateQuantity(owner: CartOwner, lineId: string, quantity: number, fulfillment: FulfillmentType): Promise<CartResponse> {
  if (quantity > MAX_LINE_QUANTITY) throw quantityLimitError();
  const cart = await findCart(owner);
  if (!cart || !isUuid(lineId)) throw lineNotFound();
  const line = await prisma.cartItem.findFirst({ where: { id: lineId, cartId: cart.id }, include: { menuItem: true } });
  if (!line) throw lineNotFound();

  if (quantity === 0) {
    await prisma.cartItem.delete({ where: { id: line.id } });
  } else {
    if (quantity > line.quantity && !line.menuItem.isAvailable) {
      throw new HttpError(409, `${line.menuItem.name} is sold out right now.`, 'ITEM_UNAVAILABLE', { itemId: line.menuItemId });
    }
    await prisma.cartItem.update({ where: { id: line.id }, data: { quantity } });
  }
  return buildCartView(cart.id, fulfillment);
}

export async function removeItem(owner: CartOwner, lineId: string, fulfillment: FulfillmentType): Promise<CartResponse> {
  return updateQuantity(owner, lineId, 0, fulfillment);
}

/** Empties a cart (after an order is paid). */
export async function clearCart(cartId: string): Promise<void> {
  await prisma.cartItem.deleteMany({ where: { cartId } });
}

/**
 * After sign-in: moves the guest cart's lines into the user's cart (matching lines add up, max 20)
 * and attaches the guest's orders to the account. The guest cart is deleted.
 */
export async function mergeGuestCart(userId: string, guestToken: string | undefined, fulfillment: FulfillmentType): Promise<CartResponse> {
  const userCart = await prisma.$transaction(async (tx) => {
    const target = (await tx.cart.findUnique({ where: { userId } })) ?? (await tx.cart.create({ data: { userId } }));
    if (!guestToken) return target;

    const guest = await tx.cart.findUnique({ where: { guestToken } });
    if (guest) {
      const lines = await tx.cartItem.findMany({ where: { cartId: guest.id }, orderBy: { createdAt: 'asc' } });
      for (const line of lines) {
        const existing = await tx.cartItem.findFirst({
          where: { cartId: target.id, menuItemId: line.menuItemId, optionId: line.optionId, notes: line.notes },
        });
        if (existing) {
          await tx.cartItem.update({ where: { id: existing.id }, data: { quantity: Math.min(existing.quantity + line.quantity, MAX_LINE_QUANTITY) } });
        } else {
          await tx.cartItem.create({
            data: { cartId: target.id, menuItemId: line.menuItemId, optionId: line.optionId, notes: line.notes, quantity: line.quantity, unitPriceCents: line.unitPriceCents },
          });
        }
      }
      await tx.cart.delete({ where: { id: guest.id } }); // cascades its lines
    }
    // Orders placed as a guest move to the account too, so they show in the Orders tab.
    await tx.order.updateMany({ where: { guestToken, userId: null }, data: { userId } });
    return target;
  });
  return buildCartView(userCart.id, fulfillment);
}
