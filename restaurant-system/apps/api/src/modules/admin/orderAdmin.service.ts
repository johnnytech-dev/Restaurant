/**
 * Admin orders: filtered list (status, fulfillment, payment status, local date range, order number or
 * phone), detail with payments and the status timeline, CSV export, and admin actions:
 * cancel with a reason, mark a counter payment as paid, and flag a refund.
 *
 * Refund flag is a record only (who, when, note). Card refunds through a real gateway are not
 * implemented yet: TODO(payments) when a real gateway is connected.
 */
import type { AdminOrderDetail, AdminOrderQuery, AdminOrderRow, AdminPaymentRow, Page } from '@studio-cafe/shared';
import type { Prisma } from '@prisma/client';
import { HttpError } from '../../utils/httpError.js';
import { prisma } from '../../utils/prisma.js';
import { addDaysToKey, startOfLocalDate } from '../../utils/timeZone.js';
import { announceStatus, cancelWithRefund, orderInclude, orderWhere } from '../orders/orders.service.js';
import { notifyPaymentUpdated } from '../notifications/notify.js';
import { getSettings } from '../settings/settings.service.js';
import { audit } from './audit.service.js';

export const ADMIN_ORDERS_PAGE_SIZE = 25;
export const CSV_MAX_ROWS = 5000;

const notFound = () => new HttpError(404, "We couldn't find that order.", 'NOT_FOUND');

export async function ordersWhere(q: AdminOrderQuery): Promise<Prisma.OrderWhereInput> {
  const { timeZone } = await getSettings();
  const search = q.search?.trim();
  const digits = search?.replace(/\D/g, '') ?? '';
  const and: Prisma.OrderWhereInput[] = [];
  if (q.status) and.push({ status: q.status });
  if (q.fulfillment) and.push({ fulfillmentType: q.fulfillment });
  if (q.paymentStatus) and.push({ payments: { some: { status: q.paymentStatus } } });
  if (q.from) and.push({ createdAt: { gte: startOfLocalDate(q.from, timeZone) } });
  if (q.to) and.push({ createdAt: { lt: startOfLocalDate(addDaysToKey(q.to, 1), timeZone) } });
  if (search) {
    and.push({
      OR: [
        { publicId: { contains: search.toUpperCase().replace(/^#/, ''), mode: 'insensitive' } },
        ...(digits.length >= 3 ? [{ contactPhone: { contains: digits } }] : []),
      ],
    });
  }
  return and.length ? { AND: and } : {};
}

const listInclude = {
  user: { select: { fullName: true } },
  items: { select: { quantity: true } },
  payments: { select: { status: true, provider: true, createdAt: true }, orderBy: { createdAt: 'desc' } },
} satisfies Prisma.OrderInclude;
type ListRow = Prisma.OrderGetPayload<{ include: typeof listInclude }>;

const toRow = (o: ListRow): AdminOrderRow => ({
  id: o.id,
  publicId: o.publicId,
  status: o.status,
  fulfillmentType: o.fulfillmentType,
  tableNumber: o.tableNumber,
  customerName: o.user?.fullName ?? null,
  contactPhone: o.contactPhone,
  itemCount: o.items.reduce((n, i) => n + i.quantity, 0),
  totalCents: o.totalCents,
  paymentStatus: o.payments[0]?.status ?? null,
  paymentProvider: o.payments[0]?.provider ?? null,
  createdAt: o.createdAt.toISOString(),
});

function orderBy(q: AdminOrderQuery): Prisma.OrderOrderByWithRelationInput[] {
  const dir = q.order === 'asc' ? 'asc' : 'desc';
  if (q.sort === 'total') return [{ totalCents: dir }, { createdAt: 'desc' }];
  if (q.sort === 'status') return [{ status: dir }, { createdAt: 'desc' }];
  return [{ createdAt: dir }];
}

export async function listAdminOrders(q: AdminOrderQuery): Promise<Page<AdminOrderRow>> {
  const page = q.page ?? 1;
  const pageSize = q.pageSize ?? ADMIN_ORDERS_PAGE_SIZE;
  const where = await ordersWhere(q);
  const [total, rows] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({ where, orderBy: orderBy(q), skip: (page - 1) * pageSize, take: pageSize, include: listInclude }),
  ]);
  return { total, page, pageSize, rows: rows.map(toRow) };
}

// ---------------------------------------------------------------- CSV

/** Quotes a CSV cell, and neutralises values a spreadsheet would run as a formula (=, +, -, @). */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text;
}

export async function exportOrdersCsv(q: AdminOrderQuery): Promise<string> {
  const { timeZone, currency } = await getSettings();
  const rows = await prisma.order.findMany({ where: await ordersWhere(q), orderBy: orderBy(q), take: CSV_MAX_ROWS, include: listInclude });
  const local = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  // Amounts are raw integers in the currency's minor units (UGX: shillings), with the currency code, for spreadsheets.
  const header = ['Order', 'Created (local time)', 'Status', 'Fulfillment', 'Table', 'Customer', 'Phone', 'Items', 'Total', 'Currency', 'Payment status', 'Payment method'];
  const lines = rows.map((o) => {
    const r = toRow(o);
    return [
      r.publicId,
      local.format(o.createdAt).replace(',', ''),
      r.status,
      r.fulfillmentType,
      r.tableNumber ?? '',
      r.customerName ?? '',
      r.contactPhone,
      r.itemCount,
      r.totalCents,
      currency.code,
      r.paymentStatus ?? '',
      r.paymentProvider ?? '',
    ]
      .map(csvCell)
      .join(',');
  });
  // BOM so Excel opens UTF-8 names correctly.
  return `﻿${[header.join(','), ...lines].join('\r\n')}\r\n`;
}

// ---------------------------------------------------------------- detail and actions

const detailInclude = {
  ...orderInclude,
  user: { select: { fullName: true, email: true } },
  events: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: { actor: { select: { fullName: true, email: true, role: true } } } },
} satisfies Prisma.OrderInclude;

const toPayment = (p: Prisma.PaymentGetPayload<object>, publicId: string): AdminPaymentRow => ({
  id: p.id,
  orderPublicId: publicId,
  provider: p.provider,
  status: p.status,
  amountCents: p.amountCents,
  transactionRef: p.transactionRef,
  cardBrand: p.cardBrand,
  cardLast4: p.cardLast4,
  mobileProvider: p.mobileProvider,
  mobileNumberMasked: p.mobileNumberMasked,
  paidAt: p.paidAt?.toISOString() ?? null,
  failureReason: p.failureReason,
  refundRequired: p.refundRequired,
  refundReason: p.refundReason,
  refundedAt: p.refundedAt?.toISOString() ?? null,
  createdAt: p.createdAt.toISOString(),
});

async function loadOrder(ref: string) {
  const where = orderWhere(ref);
  const order = where ? await prisma.order.findUnique({ where, include: detailInclude }) : null;
  if (!order) throw notFound();
  return order;
}

export async function getAdminOrder(ref: string): Promise<AdminOrderDetail> {
  const [order, { timeZone }] = await Promise.all([loadOrder(ref), getSettings()]);
  const paid = order.payments.some((p) => p.status === 'PAID');
  const counter = order.payments.find((p) => p.status === 'UNPAID_AT_COUNTER');
  return {
    id: order.id,
    publicId: order.publicId,
    status: order.status,
    fulfillmentType: order.fulfillmentType,
    tableNumber: order.tableNumber,
    deliveryAddress: order.deliveryLine1 ? { line1: order.deliveryLine1, line2: order.deliveryLine2, city: order.deliveryCity ?? '', notes: order.deliveryNotes } : null,
    customer: { name: order.user?.fullName ?? null, phone: order.contactPhone, email: order.user?.email ?? null, isGuest: !order.userId },
    items: order.items.map((i) => ({
      id: i.id,
      name: i.itemName,
      optionName: i.optionName,
      notes: i.notes,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      lineTotalCents: i.lineTotalCents ?? i.unitPriceCents * i.quantity,
    })),
    totals: {
      subtotalCents: order.subtotalCents,
      taxCents: order.taxCents,
      serviceFeeCents: order.serviceFeeCents,
      deliveryFeeCents: order.deliveryFeeCents,
      totalCents: order.totalCents,
    },
    payments: order.payments.map((p) => toPayment(p, order.publicId)),
    timeline: order.events.map((e) => ({
      from: e.fromStatus,
      to: e.toStatus,
      at: e.createdAt.toISOString(),
      actor: e.actor ? `${e.actor.fullName ?? e.actor.email ?? 'Staff'} (${e.actor.role.toLowerCase()})` : null,
    })),
    cancelReason: order.cancelReason,
    refundFlaggedAt: order.refundFlaggedAt?.toISOString() ?? null,
    refundNote: order.refundNote,
    rating: order.customerRating,
    ratingComment: order.ratingComment,
    createdAt: order.createdAt.toISOString(),
    timeZone,
    can: {
      cancel: order.status === 'PENDING_PAYMENT' || order.status === 'CONFIRMED',
      markPaid: Boolean(counter) && order.status !== 'CANCELLED',
      flagRefund: paid && !order.refundFlaggedAt,
    },
  };
}

/** Cancel with a reason (only before the kitchen starts, like everywhere else). A card payment is refunded by the gateway. */
export async function adminCancelOrder(actorId: string, ref: string, reason: string): Promise<AdminOrderDetail> {
  const order = await loadOrder(ref);
  if (order.status !== 'PENDING_PAYMENT' && order.status !== 'CONFIRMED') {
    throw new HttpError(409, 'Only orders that are unpaid or not yet started can be cancelled.', 'CANCEL_NOT_ALLOWED');
  }
  await cancelWithRefund(order, actorId, { cancelReason: reason });
  await announceStatus(order.id);
  await audit({ action: 'order.cancel', entity: 'order', entityId: order.publicId, before: { status: order.status }, after: { status: 'CANCELLED', cancelReason: reason } });
  return getAdminOrder(order.id);
}

/** Counter / cash payment collected: UNPAID_AT_COUNTER -> PAID. */
export async function markOrderPaid(ref: string): Promise<AdminOrderDetail> {
  const order = await loadOrder(ref);
  const counter = order.payments.find((p) => p.status === 'UNPAID_AT_COUNTER');
  if (!counter || order.status === 'CANCELLED') throw new HttpError(409, 'This order has no counter payment waiting to be collected.', 'NOT_COUNTER_PAYMENT');
  const updated = await prisma.payment.updateMany({ where: { id: counter.id, status: 'UNPAID_AT_COUNTER' }, data: { status: 'PAID', paidAt: new Date() } });
  if (updated.count === 0) throw new HttpError(409, 'This payment was just updated. Refresh and try again.', 'PAYMENT_CHANGED');
  notifyPaymentUpdated(order);
  await audit({ action: 'order.mark_paid', entity: 'order', entityId: order.publicId, before: { payment: 'UNPAID_AT_COUNTER' }, after: { payment: 'PAID', amountCents: counter.amountCents, provider: counter.provider } });
  return getAdminOrder(order.id);
}

/** Records that a refund is owed or was given outside the app. Does not move money. */
export async function flagRefund(ref: string, note: string): Promise<AdminOrderDetail> {
  const order = await loadOrder(ref);
  if (!order.payments.some((p) => p.status === 'PAID')) throw new HttpError(409, 'Only paid orders can be flagged for a refund.', 'NOT_PAID');
  if (order.refundFlaggedAt) throw new HttpError(409, 'This order is already flagged for a refund.', 'ALREADY_FLAGGED');
  await prisma.order.update({ where: { id: order.id }, data: { refundFlaggedAt: new Date(), refundNote: note || null } });
  await audit({ action: 'order.refund_flag', entity: 'order', entityId: order.publicId, after: { refundNote: note || null } });
  return getAdminOrder(order.id);
}
