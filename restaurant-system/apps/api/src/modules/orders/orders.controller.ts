/** HTTP layer for orders. */
import { MAX_ORDER_RATING, MAX_RATING_COMMENT_LENGTH } from '@studio-cafe/shared';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { phoneSchema } from '../../utils/phone.js';
import { cartOwnerOf, viewerOf } from '../../utils/requestOwner.js';
import * as receipts from '../receipts/receipt.service.js';
import * as ordersService from './orders.service.js';

// E.164, or a Ugandan local number ("0772 123 456"), normalized to E.164.
const e164 = phoneSchema();

const deliveryAddress = z.object({
  line1: z.string().trim().min(3, 'Enter a street address').max(120),
  line2: z.string().trim().max(120).optional(),
  city: z.string().trim().min(2, 'Enter a city').max(80),
  notes: z.string().trim().max(200).optional(),
});

export const createOrderBody = z
  .object({
    fulfillmentType: z.enum(['DINE_IN', 'PICKUP', 'DELIVERY']),
    tableNumber: z.string().trim().regex(/^\d{1,3}$/, 'Table numbers are numbers only').optional(),
    deliveryAddress: deliveryAddress.optional(),
    saveAddress: z.boolean().optional(),
    contactPhone: e164,
    idempotencyKey: z.string().trim().min(8).max(100),
  })
  .superRefine((body, ctx) => {
    if (body.fulfillmentType === 'DINE_IN' && !body.tableNumber) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tableNumber'], message: 'Enter your table number' });
    }
    if (body.fulfillmentType === 'DELIVERY' && !body.deliveryAddress) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['deliveryAddress'], message: 'Enter a delivery address' });
    }
  });

export const rateOrderBody = z.object({
  rating: z.number().int().min(1).max(MAX_ORDER_RATING),
  comment: z.string().max(MAX_RATING_COMMENT_LENGTH).optional(),
});

export const statusBody = z.object({ status: z.enum(['PREPARING', 'READY', 'COMPLETED', 'CANCELLED']) });

const idParams = z.object({ id: z.string().trim().min(1).max(100) });

/** POST /orders -> 201 { orderId, publicId, totals }, or 200 with the same order on an idempotent retry. */
export const createOrder: RequestHandler = async (req, res) => {
  const { created, ...result } = await ordersService.createOrder(cartOwnerOf(req), req.body);
  res.status(created ? 201 : 200).json(result);
};

export const listOrders: RequestHandler = async (req, res) => {
  res.json(await ordersService.listOrders(viewerOf(req)));
};

export const getOrder: RequestHandler = async (req, res) => {
  const { id } = idParams.parse(req.params);
  // ?token= from a receipt link: read-only access without signing in (guests).
  const token = typeof req.query.token === 'string' ? req.query.token : null;
  if (token) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(await receipts.getOrderWithReceiptToken(id, token));
    return;
  }
  res.json(await ordersService.getOrder(viewerOf(req), id));
};

/** POST /orders/:id/send-receipt: resend the receipt by SMS (and email if known). 3 per hour per order. */
export const sendReceipt: RequestHandler = async (req, res) => {
  res.json(await receipts.resendReceipt(viewerOf(req), idParams.parse(req.params).id));
};

export const cancelOrder: RequestHandler = async (req, res) => {
  res.json(await ordersService.cancelOrder(viewerOf(req), idParams.parse(req.params).id));
};

export const rateOrder: RequestHandler = async (req, res) => {
  res.json(await ordersService.rateOrder(viewerOf(req), idParams.parse(req.params).id, req.body));
};

/** POST /orders/:id/reorder (owner only): adds the order's dishes to the cart at today's prices. */
export const reorder: RequestHandler = async (req, res) => {
  res.json(await ordersService.reorder(viewerOf(req), cartOwnerOf(req), idParams.parse(req.params).id));
};

export const callStaff: RequestHandler = async (req, res) => {
  await ordersService.callStaff(viewerOf(req), idParams.parse(req.params).id);
  res.status(202).json({ ok: true });
};

/** PATCH /orders/:id/status (staff). */
export const updateStatus: RequestHandler = async (req, res) => {
  res.json(await ordersService.updateOrderStatusByStaff(req.user!, idParams.parse(req.params).id, req.body.status));
};
