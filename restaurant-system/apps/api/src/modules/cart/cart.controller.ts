/**
 * HTTP layer for the cart. Works for signed-in users (Bearer token) and guests (signed, httpOnly
 * `studio_cafe_guest` cookie holding carts.guest_token).
 */
import { MAX_LINE_QUANTITY, MAX_NOTES_LENGTH } from '@studio-cafe/shared';
import type { Request, RequestHandler } from 'express';
import { z } from 'zod';
import { HttpError } from '../../utils/httpError.js';
import { getSettings } from '../settings/settings.service.js';
import { cartOwnerOf, ensureGuestToken, GUEST_COOKIE, guestCookieOptions, guestTokenOf, TABLE_COOKIE, tableCookieOptions, tableOf } from '../../utils/requestOwner.js';
import * as cartService from './cart.service.js';

export const fulfillmentQuery = z.object({
  fulfillment: z.enum(['DINE_IN', 'PICKUP', 'DELIVERY']).default('DINE_IN'),
});

const lineParams = z.object({ id: z.string().trim().min(1).max(100) });

// Unknown keys (e.g. a price sent by the client) are stripped and ignored.
export const addItemBody = z.object({
  menuItemId: z.string().trim().min(1).max(100),
  portionOptionId: z.string().trim().min(1).max(100).nullish(),
  quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
  notes: z.string().max(MAX_NOTES_LENGTH, `Notes can be up to ${MAX_NOTES_LENGTH} characters`).optional(),
});

export const updateItemBody = z.object({
  quantity: z.number().int().min(0).max(MAX_LINE_QUANTITY),
});

function fulfillmentOf(req: Request) {
  return fulfillmentQuery.parse(req.query).fulfillment;
}

/** GET /cart?fulfillment= (tableNumber falls back to the table cookie when the cart has none). */
export const getCart: RequestHandler = async (req, res) => {
  const cart = await cartService.getCart(cartOwnerOf(req), fulfillmentOf(req));
  res.json({ ...cart, tableNumber: cart.tableNumber ?? tableOf(req) });
};

export const tableBody = z.object({ table: z.number().int().nullable() });

/** PUT /cart/table { table: 4 | null }: from a table QR code. Validated against restaurant_settings.table_count. */
export const setTable: RequestHandler = async (req, res) => {
  const { table } = req.body as z.infer<typeof tableBody>;
  const owner = req.user ? cartOwnerOf(req) : { guestToken: table === null ? guestTokenOf(req) : ensureGuestToken(req, res) };
  const saved = await cartService.setTable(owner, table, (await getSettings()).tableCount);
  if (saved === null) res.clearCookie(TABLE_COOKIE, { path: tableCookieOptions.path });
  else res.cookie(TABLE_COOKIE, String(saved), tableCookieOptions);
  res.json({ tableNumber: saved });
};

/** POST /cart/items. A guest's first add issues their guest cookie. */
export const addItem: RequestHandler = async (req, res) => {
  const owner = req.user ? { userId: req.user.id } : { guestToken: ensureGuestToken(req, res) };
  const { cart } = await cartService.addItem(owner, req.body, fulfillmentOf(req));
  res.status(201).json(cart);
};

/** PATCH /cart/items/:id { quantity } (0 removes) */
export const updateItem: RequestHandler = async (req, res) => {
  const { id } = lineParams.parse(req.params);
  res.json(await cartService.updateQuantity(cartOwnerOf(req), id, req.body.quantity, fulfillmentOf(req)));
};

/** DELETE /cart/items/:id */
export const removeItem: RequestHandler = async (req, res) => {
  const { id } = lineParams.parse(req.params);
  res.json(await cartService.removeItem(cartOwnerOf(req), id, fulfillmentOf(req)));
};

/** POST /cart/merge: signed-in only. Folds the guest's cart and orders into the account. */
export const mergeCart: RequestHandler = async (req, res) => {
  if (!req.user) throw new HttpError(401, 'Please sign in', 'UNAUTHENTICATED');
  const cart = await cartService.mergeGuestCart(req.user.id, guestTokenOf(req), fulfillmentOf(req));
  res.clearCookie(GUEST_COOKIE, { path: guestCookieOptions.path });
  res.json(cart);
};
