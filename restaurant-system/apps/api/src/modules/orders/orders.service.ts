/**
 * Orders (orders, order_items, order_status_events, staff_requests). Rules:
 * - The server is the source of truth: the bag is re-read and re-priced from the database, totals come
 *   from calculateTotals() with the tax/fees in restaurant_settings. The database double-checks the
 *   math (ck_orders_total_math, ck_orders_fee_by_type).
 * - order_items is an immutable snapshot (trigger trg_order_items_no_update).
 * - public_id ("SC-8001") comes from order_public_id_seq; status history and timestamps from triggers.
 * - A new order is PENDING_PAYMENT with payment_expires_at = now + payment_timeout_minutes. The bag is
 *   cleared only when payment succeeds. Kitchens never see unpaid orders.
 */
import {
  calculateTotals,
  computeMenuStatus,
  estimateReadyAt,
  formatOrderNumber,
  MAX_ORDER_RATING,
  splitFees,
  unitPriceCents,
  type CreateOrderInput,
  type CreateOrderResult,
  type OrderListItem,
  type OrderStatus,
  type OrderView,
  type CurrencyConfig,
  type PaymentView,
  type Role,
  type ReorderResult,
} from '@studio-cafe/shared';
import type { Prisma } from '@prisma/client';
import { HttpError } from '../../utils/httpError.js';
import { isUniqueViolation, prisma } from '../../utils/prisma.js';
import { isStaff, type CartOwner, type Viewer } from '../../utils/requestOwner.js';
import { findCart, addItem as addCartItem } from '../cart/cart.service.js';
import { isUuid } from '../menu/menu.service.js';
import { notifyOrderStatus, notifyStaffRequest } from '../notifications/notify.js';
import { logger } from '../../utils/logger.js';
import { getGateway } from '../payments/gateway.js';
import { getSettings, pricingOf } from '../settings/settings.service.js';
import { changeStatus, setActor } from './orderTransitions.js';
import { metric } from '../../utils/metrics.js';
import { assertOrderingAllowed } from '../pilot/pilot.service.js';

export const orderInclude = {
  items: { orderBy: [{ itemName: 'asc' }, { id: 'asc' }] },
  payments: { orderBy: { createdAt: 'desc' } },
  events: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.OrderInclude;

export type OrderRecord = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;
type PaymentRecord = OrderRecord['payments'][number];

const iso = (date: Date | null | undefined) => (date ? date.toISOString() : null);
/** orders.table_number is an integer; diners see "04". */
export const tableLabel = (n: number | null) => (n === null ? null : String(n).padStart(2, '0'));

export function toPaymentView(payment: PaymentRecord): PaymentView {
  return {
    id: payment.id,
    provider: payment.provider,
    status: payment.status,
    amountCents: payment.amountCents,
    transactionRef: payment.transactionRef,
    cardBrand: payment.cardBrand,
    cardLast4: payment.cardLast4,
    mobileProvider: payment.mobileProvider,
    mobileNumberMasked: payment.mobileNumberMasked,
    paidAt: iso(payment.paidAt),
    failureReason: payment.failureReason,
    updatedAt: payment.updatedAt.toISOString(),
  };
}

/** The payment that best describes the order: a settled one if any, else the latest attempt. */
export function currentPayment(payments: PaymentRecord[]): PaymentRecord | null {
  return payments.find((p) => p.status === 'PAID' || p.status === 'UNPAID_AT_COUNTER' || p.status === 'REFUNDED') ?? payments[0] ?? null;
}

/** Customer-facing view. Internal fields (station_label, guest_token, idempotency_key) are left out. */
export function toOrderView(order: OrderRecord, settings: { timeZone: string; taxRateBps: number; taxLabel?: string; currency?: CurrencyConfig }): OrderView {
  const prepTimes = order.items.map((i) => i.prepTimeMin ?? 0).filter((n) => n > 0);
  const payment = currentPayment(order.payments);
  return {
    id: order.id,
    publicId: order.publicId,
    status: order.status,
    fulfillmentType: order.fulfillmentType,
    tableNumber: tableLabel(order.tableNumber),
    deliveryAddress:
      order.fulfillmentType === 'DELIVERY' && order.deliveryLine1 && order.deliveryCity
        ? {
            line1: order.deliveryLine1,
            city: order.deliveryCity,
            ...(order.deliveryLine2 ? { line2: order.deliveryLine2 } : {}),
            ...(order.deliveryNotes ? { notes: order.deliveryNotes } : {}),
          }
        : null,
    contactPhone: order.contactPhone,
    itemCount: order.items.reduce((n, item) => n + item.quantity, 0),
    subtotalCents: order.subtotalCents,
    taxCents: order.taxCents,
    serviceFeeCents: order.serviceFeeCents,
    deliveryFeeCents: order.deliveryFeeCents,
    totalCents: order.totalCents,
    taxIncluded: order.taxIncluded,
    items: order.items.map((item) => ({
      id: item.id,
      menuItemId: item.menuItemId,
      name: item.itemName,
      optionName: item.optionName,
      notes: item.notes ?? '',
      quantity: item.quantity,
      unitPriceCents: item.unitPriceCents,
      lineTotalCents: item.lineTotalCents ?? item.unitPriceCents * item.quantity,
    })),
    payment: payment ? toPaymentView(payment) : null,
    createdAt: order.createdAt.toISOString(),
    confirmedAt: iso(order.confirmedAt),
    preparingAt: iso(order.preparingAt),
    readyAt: iso(order.readyAt),
    completedAt: iso(order.completedAt),
    cancelledAt: iso(order.cancelledAt),
    paymentDueBy: order.status === 'PENDING_PAYMENT' ? iso(order.paymentExpiresAt) : null,
    prepTimeMaxMin: prepTimes.length ? Math.max(...prepTimes) : 0,
    estimatedReadyAt: iso(estimateReadyAt(order.confirmedAt, prepTimes)),
    timeline: order.events.map((e) => ({ status: e.toStatus, at: e.createdAt.toISOString() })),
    customerRating: order.customerRating,
    ratingComment: order.ratingComment,
    timeZone: settings.timeZone,
    taxRateBps: settings.taxRateBps,
    taxLabel: settings.taxLabel ?? 'VAT',
    currency: settings.currency,
  };
}

const notFound = () => new HttpError(404, "We couldn't find that order.", 'NOT_FOUND');

/** Orders are addressed by id (uuid) or by public number ("SC-8001"). */
export function orderWhere(ref: string): Prisma.OrderWhereUniqueInput | null {
  if (/^[A-Z]{2}-\d{1,12}$/.test(ref)) return { publicId: ref };
  return isUuid(ref) ? { id: ref } : null;
}

export function viewerOwns(viewer: Viewer, order: { userId: string | null; guestToken: string | null }): boolean {
  return viewer.userId
    ? order.userId === viewer.userId
    : Boolean(viewer.guestToken) && order.userId === null && order.guestToken === viewer.guestToken;
}

/** Loads an order the viewer may see: their own (account or guest token), or any order for staff. */
export async function getOrderRecordForViewer(viewer: Viewer, ref: string, { ownerOnly = false } = {}): Promise<OrderRecord> {
  const where = orderWhere(ref);
  const order = where ? await prisma.order.findUnique({ where, include: orderInclude }) : null;
  // Someone else's order looks exactly like a missing one.
  if (!order || !(viewerOwns(viewer, order) || (!ownerOnly && isStaff(viewer)))) throw notFound();
  return order;
}

/**
 * Order again: adds each line of a past order to the current cart at TODAY'S prices and options.
 * Dishes that are sold out, archived, or whose option no longer exists are skipped with a reason.
 */
export async function reorder(viewer: Viewer, owner: CartOwner, ref: string): Promise<ReorderResult> {
  const order = await getOrderRecordForViewer(viewer, ref, { ownerOnly: true });
  let added = 0;
  const skipped: ReorderResult['skipped'] = [];
  for (const line of order.items) {
    const item = line.menuItemId
      ? await prisma.menuItem.findFirst({ where: { id: line.menuItemId, isActive: true, category: { isActive: true } }, include: { options: true } })
      : null;
    if (!item) {
      skipped.push({ name: line.itemName, reason: 'no longer on the menu' });
      continue;
    }
    if (!item.isAvailable) {
      skipped.push({ name: item.name, reason: 'sold out' });
      continue;
    }
    const option = line.optionName ? item.options.find((o) => o.name === line.optionName) : null;
    if (line.optionName && !option) {
      skipped.push({ name: `${item.name} (${line.optionName})`, reason: 'that option is no longer available' });
      continue;
    }
    try {
      await addCartItem(owner, { menuItemId: item.id, portionOptionId: option?.id ?? null, quantity: line.quantity, notes: line.notes ?? undefined }, 'DINE_IN');
      added += line.quantity;
    } catch (error) {
      if (error instanceof HttpError && (error.code === 'QUANTITY_LIMIT' || error.code === 'ITEM_UNAVAILABLE')) {
        skipped.push({ name: item.name, reason: error.code === 'QUANTITY_LIMIT' ? 'your cart already has the most allowed' : 'sold out' });
      } else throw error;
    }
  }
  return { added, skipped };
}

export async function getOrder(viewer: Viewer, ref: string): Promise<OrderView> {
  const [order, settings] = await Promise.all([getOrderRecordForViewer(viewer, ref), getSettings()]);
  return toOrderView(order, settings);
}

export async function listOrders(viewer: Viewer): Promise<OrderListItem[]> {
  const where = viewer.userId ? { userId: viewer.userId } : viewer.guestToken ? { guestToken: viewer.guestToken, userId: null } : null;
  if (!where) return [];
  const [orders, settings] = await Promise.all([
    prisma.order.findMany({ where, include: { items: { select: { quantity: true } } }, orderBy: { createdAt: 'desc' }, take: 50 }),
    getSettings(),
  ]);
  return orders.map((order) => ({
    id: order.id,
    publicId: order.publicId,
    status: order.status,
    fulfillmentType: order.fulfillmentType,
    tableNumber: tableLabel(order.tableNumber),
    itemCount: order.items.reduce((n, item) => n + item.quantity, 0),
    totalCents: order.totalCents,
    createdAt: order.createdAt.toISOString(),
    timeZone: settings.timeZone,
  }));
}

function toResult(order: {
  id: string;
  publicId: string;
  subtotalCents: number;
  taxCents: number;
  serviceFeeCents: number;
  deliveryFeeCents: number;
  totalCents: number;
  taxIncluded?: boolean;
  items: { quantity: number }[];
}): CreateOrderResult {
  return {
    orderId: order.id,
    publicId: order.publicId,
    totals: {
      itemCount: order.items.reduce((n, i) => n + i.quantity, 0),
      subtotalCents: order.subtotalCents,
      taxCents: order.taxCents,
      serviceFeeCents: order.serviceFeeCents,
      deliveryFeeCents: order.deliveryFeeCents,
      totalCents: order.totalCents,
      taxIncluded: order.taxIncluded ?? false,
    },
  };
}

/**
 * Places an order from the owner's bag. The same idempotencyKey returns the original order
 * ({ created: false }) instead of creating a duplicate.
 */
export async function createOrder(owner: CartOwner, input: CreateOrderInput, now: Date = new Date()): Promise<CreateOrderResult & { created: boolean }> {
  const userId = 'userId' in owner ? owner.userId : null;
  const guestToken = 'userId' in owner ? null : (owner.guestToken ?? null);

  if (!userId && input.fulfillmentType !== 'DINE_IN') throw new HttpError(401, 'Sign in to order for pickup or delivery.', 'SIGN_IN_REQUIRED');
  if (!userId && !guestToken) throw new HttpError(400, 'Your bag is empty.', 'EMPTY_CART');

  const findExisting = () => prisma.order.findUnique({ where: { idempotencyKey: input.idempotencyKey }, include: { items: true } });
  const existing = await findExisting();
  if (existing) {
    if (!viewerOwns({ userId: userId ?? undefined, guestToken: guestToken ?? undefined }, existing)) {
      throw new HttpError(409, 'This checkout was already used. Please try again.', 'IDEMPOTENCY_CONFLICT');
    }
    return { ...toResult(existing), created: false };
  }

  const settings = await getSettings();
  const table = input.fulfillmentType === 'DINE_IN' ? Number(input.tableNumber) : null;
  if (table !== null && (!Number.isInteger(table) || table < 1 || table > settings.tableCount)) {
    throw new HttpError(400, `Enter a table number from 1 to ${settings.tableCount}.`, 'INVALID_TABLE', { tableCount: settings.tableCount });
  }
  const status = computeMenuStatus(now, { opensAt: settings.opensAt, closesAt: settings.closesAt, timeZone: settings.timeZone });
  if (!status.isOpen) {
    throw new HttpError(409, `We're closed right now (${status.label.replace('Closed · ', '')}).`, 'RESTAURANT_CLOSED', { opensAt: status.opensAt });
  }
  if (input.fulfillmentType === 'DELIVERY' && !settings.deliveryEnabled) {
    throw new HttpError(409, "We're not delivering right now. Choose pickup or dine-in instead.", 'DELIVERY_UNAVAILABLE');
  }
  // Pause ordering, pilot tables and the pilot active-order cap (new orders only).
  await assertOrderingAllowed(settings, input, now);

  const cart = await findCart(owner);
  const lines = cart
    ? await prisma.cartItem.findMany({ where: { cartId: cart.id }, include: { menuItem: { include: { category: { select: { isActive: true } } } }, option: true }, orderBy: { createdAt: 'asc' } })
    : [];
  if (!cart || lines.length === 0) throw new HttpError(400, 'Your bag is empty.', 'EMPTY_CART');

  // Sold out, archived, or in a category that was switched off: never orderable, whatever the client sent.
  const soldOut = lines.find((line) => !line.menuItem.isAvailable || !line.menuItem.isActive || !line.menuItem.category.isActive);
  if (soldOut) {
    throw new HttpError(409, `${soldOut.menuItem.name} is sold out right now. Remove it from your bag to continue.`, 'ITEM_UNAVAILABLE', {
      itemId: soldOut.menuItemId,
      name: soldOut.menuItem.name,
    });
  }

  const priced = lines.map((line) => ({ line, unitPriceCents: unitPriceCents(line.menuItem.priceCents, line.option?.priceDeltaCents ?? 0) }));
  const changed = priced.filter(({ line, unitPriceCents: current }) => current !== line.unitPriceCents);
  if (changed.length > 0) {
    for (const { line, unitPriceCents: current } of changed) {
      await prisma.cartItem.update({ where: { id: line.id }, data: { unitPriceCents: current } });
    }
    throw new HttpError(409, 'Some prices changed. Please check your bag before ordering.', 'PRICE_CHANGED', {
      items: changed.map(({ line, unitPriceCents: current }) => ({
        itemId: line.menuItemId,
        name: line.menuItem.name,
        oldUnitPriceCents: line.unitPriceCents,
        newUnitPriceCents: current,
      })),
    });
  }

  const totals = calculateTotals(
    priced.map(({ line, unitPriceCents: price }) => ({ unitPriceCents: price, quantity: line.quantity })),
    input.fulfillmentType,
    pricingOf(settings),
  );
  const fees = splitFees(totals);
  const address = input.fulfillmentType === 'DELIVERY' ? input.deliveryAddress : undefined;

  try {
    const order = await prisma.$transaction(async (tx) => {
      await setActor(tx, userId); // recorded on the PENDING_PAYMENT status event
      const created = await tx.order.create({
        data: {
          userId,
          guestToken,
          idempotencyKey: input.idempotencyKey,
          fulfillmentType: input.fulfillmentType,
          tableNumber: table,
          deliveryLine1: address?.line1 ?? null,
          deliveryLine2: address?.line2 || null,
          deliveryCity: address?.city ?? null,
          deliveryNotes: address?.notes || null,
          contactPhone: input.contactPhone,
          subtotalCents: totals.subtotalCents,
          taxCents: totals.taxCents,
          serviceFeeCents: fees.serviceFeeCents,
          deliveryFeeCents: fees.deliveryFeeCents,
          totalCents: totals.totalCents,
          taxIncluded: totals.taxIncluded,
          paymentExpiresAt: new Date(now.getTime() + settings.paymentTimeoutMinutes * 60_000),
        },
      });
      await tx.orderItem.createMany({
        data: priced.map(({ line, unitPriceCents: price }) => ({
          orderId: created.id,
          menuItemId: line.menuItemId,
          itemName: line.menuItem.name,
          optionName: line.option?.name ?? null,
          unitPriceCents: price,
          quantity: line.quantity,
          notes: line.notes || null,
          stationLabel: line.menuItem.stationLabel,
          prepTimeMin: line.menuItem.prepTimeMin,
        })),
      });
      if (userId && address && input.saveAddress) {
        const duplicate = await tx.userAddress.findFirst({ where: { userId, line1: address.line1, city: address.city } });
        if (!duplicate) {
          const hasDefault = await tx.userAddress.findFirst({ where: { userId, isDefault: true }, select: { id: true } });
          await tx.userAddress.create({
            data: { userId, line1: address.line1, line2: address.line2 || null, city: address.city, notes: address.notes || null, isDefault: !hasDefault },
          });
        }
      }
      return tx.order.findUniqueOrThrow({ where: { id: created.id }, include: { items: true } });
    });
    metric('order_created', { fulfillment: order.fulfillmentType });
    return { ...toResult(order), created: true };
  } catch (error) {
    // Two identical requests raced: the other one won, return its order.
    if (isUniqueViolation(error)) {
      const winner = await findExisting();
      if (winner) return { ...toResult(winner), created: false };
    }
    throw error;
  }
}

/** After a commit: tell the customer and kitchen about the order's new status (socket + SMS). */
export async function announceStatus(orderId: string): Promise<void> {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) return;
  notifyOrderStatus(order);
  // Receipt by SMS / email on payment confirmation and on completion (imported lazily: receipts import this module).
  if (order.status === 'CONFIRMED' || order.status === 'COMPLETED') {
    void import('../receipts/receipt.service.js').then((m) => m.deliverReceiptForStatus(order));
  }
}

/** Diners can cancel until the kitchen starts (PENDING_PAYMENT or CONFIRMED). A paid order is refunded. */
export async function cancelOrder(viewer: Viewer, ref: string): Promise<OrderView> {
  const order = await getOrderRecordForViewer(viewer, ref, { ownerOnly: true });
  if (order.status !== 'PENDING_PAYMENT' && order.status !== 'CONFIRMED') {
    throw new HttpError(
      409,
      order.status === 'CANCELLED' ? 'This order is already cancelled.' : 'The kitchen has started this order. Please ask a member of staff.',
      'CANCEL_NOT_ALLOWED',
    );
  }
  if (order.payments.some((p) => p.status === 'PENDING' && p.provider === 'MOBILE_MONEY')) {
    throw new HttpError(409, 'A payment is still waiting for approval on your phone.', 'PAYMENT_IN_PROGRESS');
  }
  await cancelWithRefund(order, viewer.userId ?? null);
  await announceStatus(order.id);
  return getOrder(viewer, order.id);
}

export async function cancelWithRefund(order: OrderRecord, actorUserId: string | null, extra: { cancelReason?: string } = {}) {
  const paid = order.payments.find((p) => p.status === 'PAID');
  const refund = paid?.transactionRef
    ? await getGateway().refund({ reference: paid.transactionRef, providerTransactionId: paid.providerTransactionId, amountMinor: paid.amountCents })
    : null;
  await prisma.$transaction(async (tx) => {
    await changeStatus(tx, order, 'CANCELLED', actorUserId, extra.cancelReason ? { cancelReason: extra.cancelReason } : {});
    if (paid && refund?.ok) {
      await tx.payment.update({ where: { id: paid.id }, data: { status: 'REFUNDED', refundedAt: new Date(), refundReason: extra.cancelReason ?? 'Order cancelled.' } });
    } else if (paid && refund) {
      // No automatic refund with this gateway yet (record-only): staff refunds by hand, then marks it refunded.
      await tx.payment.update({ where: { id: paid.id }, data: { refundRequired: true } });
      await tx.order.updateMany({ where: { id: order.id, refundFlaggedAt: null }, data: { refundFlaggedAt: new Date(), refundNote: 'Cancelled after payment: refund needed.' } });
    }
    await tx.payment.updateMany({ where: { orderId: order.id, status: { in: ['PENDING', 'UNPAID_AT_COUNTER'] } }, data: { status: 'FAILED', failureReason: 'Order cancelled.' } });
  });
}

/**
 * Staff status changes. KITCHEN and ADMIN run the kitchen flow (accept, ready, complete, recall,
 * cancel before preparing). RIDER may only complete delivery orders.
 */
export async function updateOrderStatusByStaff(actor: { id: string; role: Role }, ref: string, to: OrderStatus): Promise<OrderView> {
  const where = orderWhere(ref);
  const order = where ? await prisma.order.findUnique({ where, include: orderInclude }) : null;
  // Unpaid orders don't exist as far as staff screens are concerned.
  if (!order || order.status === 'PENDING_PAYMENT') throw notFound();
  if (actor.role === 'CUSTOMER') throw new HttpError(403, 'You do not have access to this', 'FORBIDDEN');
  if (actor.role === 'RIDER' && !(to === 'COMPLETED' && order.fulfillmentType === 'DELIVERY')) {
    throw new HttpError(403, 'Riders can only mark delivery orders as delivered.', 'FORBIDDEN');
  }

  if (to === 'CANCELLED') {
    await cancelWithRefund(order, actor.id);
  } else {
    const recall = order.status === 'READY' && to === 'PREPARING';
    await prisma.$transaction((tx) => changeStatus(tx, order, to, actor.id, recall ? { readyAt: null } : {}));
  }
  await announceStatus(order.id);
  const [fresh, settings] = await Promise.all([prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude }), getSettings()]);
  return toOrderView(fresh, settings);
}

/** "Call for staff" from a dine-in table: stored in staff_requests and pushed to the kitchen. */
export async function callStaff(viewer: Viewer, ref: string): Promise<void> {
  const order = await getOrderRecordForViewer(viewer, ref, { ownerOnly: true });
  if (order.fulfillmentType !== 'DINE_IN' || order.tableNumber === null || !['CONFIRMED', 'PREPARING', 'READY'].includes(order.status)) {
    throw new HttpError(409, 'Staff calls are for dine-in orders in progress.', 'NOT_ALLOWED');
  }
  const open = await prisma.staffRequest.findFirst({ where: { orderId: order.id, resolvedAt: null } });
  const request = open ?? (await prisma.staffRequest.create({ data: { orderId: order.id, tableNumber: order.tableNumber } }));
  notifyStaffRequest({
    id: request.id,
    orderId: order.id,
    publicId: order.publicId,
    tableNumber: tableLabel(request.tableNumber),
    at: request.createdAt.toISOString(),
  });
}

export async function resolveStaffRequest(actorUserId: string, requestId: string): Promise<void> {
  if (!isUuid(requestId)) throw new HttpError(404, 'Request not found', 'NOT_FOUND');
  const updated = await prisma.staffRequest.updateMany({ where: { id: requestId, resolvedAt: null }, data: { resolvedAt: new Date(), resolvedBy: actorUserId } });
  if (updated.count === 0 && !(await prisma.staffRequest.findUnique({ where: { id: requestId } }))) {
    throw new HttpError(404, 'Request not found', 'NOT_FOUND');
  }
}

export async function rateOrder(viewer: Viewer, ref: string, input: { rating: number; comment?: string }): Promise<OrderView> {
  const order = await getOrderRecordForViewer(viewer, ref, { ownerOnly: true });
  if (order.status !== 'COMPLETED') throw new HttpError(409, 'You can rate an order once it has been completed.', 'NOT_COMPLETED');
  if (order.customerRating !== null) throw new HttpError(409, 'You already rated this order.', 'ALREADY_RATED');
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > MAX_ORDER_RATING) {
    throw new HttpError(400, `Rating must be 1 to ${MAX_ORDER_RATING}.`, 'VALIDATION_ERROR');
  }
  await prisma.order.update({
    where: { id: order.id },
    data: { customerRating: input.rating, ratingComment: input.comment?.trim() || null, ratedAt: new Date() },
  });
  return getOrder(viewer, order.id);
}

/**
 * Scheduled job: cancel orders whose payment_expires_at has passed. Returns their numbers.
 * Only if no successful payment exists: pending online payments are verified with the provider first
 * (a payment that went through confirms the order instead).
 */
export async function expireUnpaidOrders(now: Date = new Date()): Promise<string[]> {
  const stale = await prisma.order.findMany({ where: { status: 'PENDING_PAYMENT', paymentExpiresAt: { lt: now } }, include: orderInclude });
  const expired: string[] = [];
  const { hasSuccessfulPayment } = await import('../payments/payments.service.js');
  for (const order of stale) {
    try {
      if (order.payments.some((p) => p.status === 'PENDING') && (await hasSuccessfulPayment(order.id))) continue;
      const current = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
      if (current.status !== 'PENDING_PAYMENT') continue;
      await prisma.$transaction(async (tx) => {
        await changeStatus(tx, order, 'CANCELLED', null);
        await tx.payment.updateMany({ where: { orderId: order.id, status: 'PENDING' }, data: { status: 'FAILED', failureReason: "This order wasn't paid in time." } });
      });
      await announceStatus(order.id);
      expired.push(order.publicId);
    } catch (error) {
      logger.error('could not expire order', { order: formatOrderNumber(order.publicId), error: String(error) });
    }
  }
  return expired;
}
