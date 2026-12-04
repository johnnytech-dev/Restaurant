/**
 * Kitchen board: CONFIRMED (new), PREPARING and READY orders, orders completed in the last few
 * minutes, open staff_requests, and today's average ticket time. PENDING_PAYMENT never appears.
 */
import { estimateReadyAt, KITCHEN_COMPLETED_VISIBLE_MINUTES, type KitchenBoard, type KitchenOrder } from '@studio-cafe/shared';
import { prisma } from '../../utils/prisma.js';
import { tableLabel } from '../orders/orders.service.js';
import { getSettings } from '../settings/settings.service.js';

const iso = (date: Date | null) => (date ? date.toISOString() : null);

/** Midnight today in the restaurant's time zone, as a UTC Date. */
function startOfRestaurantDay(now: Date, timeZone: string): Date {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return new Date(now.getTime() - (((get('hour') % 24) * 3600 + get('minute') * 60 + get('second')) * 1000 + now.getMilliseconds()));
}

export async function getKitchenBoard(now: Date = new Date()): Promise<KitchenBoard> {
  const settings = await getSettings();
  const include = { items: { orderBy: [{ itemName: 'asc' as const }, { id: 'asc' as const }] }, payments: true };
  const [active, recent, today, requests] = await Promise.all([
    prisma.order.findMany({ where: { status: { in: ['CONFIRMED', 'PREPARING', 'READY'] } }, include, orderBy: { confirmedAt: 'asc' } }),
    prisma.order.findMany({
      where: { status: 'COMPLETED', completedAt: { gte: new Date(now.getTime() - KITCHEN_COMPLETED_VISIBLE_MINUTES * 60_000) } },
      include,
      orderBy: { completedAt: 'desc' },
    }),
    prisma.order.findMany({
      where: { status: 'COMPLETED', completedAt: { gte: startOfRestaurantDay(now, settings.timeZone) } },
      select: { confirmedAt: true, completedAt: true },
    }),
    prisma.staffRequest.findMany({ where: { resolvedAt: null }, include: { order: { select: { publicId: true } } }, orderBy: { createdAt: 'asc' } }),
  ]);

  const toKitchen = (order: (typeof active)[number]): KitchenOrder => ({
    id: order.id,
    publicId: order.publicId,
    status: order.status,
    fulfillmentType: order.fulfillmentType,
    tableNumber: tableLabel(order.tableNumber),
    deliveryCity: order.deliveryCity,
    itemCount: order.items.reduce((n, item) => n + item.quantity, 0),
    items: order.items.map((item) => ({
      id: item.id,
      name: item.itemName,
      optionName: item.optionName,
      notes: item.notes ?? '',
      quantity: item.quantity,
      stationLabel: item.stationLabel,
    })),
    confirmedAt: iso(order.confirmedAt),
    preparingAt: iso(order.preparingAt),
    readyAt: iso(order.readyAt),
    completedAt: iso(order.completedAt),
    estimatedReadyAt: iso(estimateReadyAt(order.confirmedAt, order.items.map((i) => i.prepTimeMin ?? 0).filter((n) => n > 0))),
    payAtCounter: order.payments.some((p) => p.status === 'UNPAID_AT_COUNTER'),
  });

  const minutes = today
    .filter((o) => o.confirmedAt && o.completedAt)
    .map((o) => (o.completedAt!.getTime() - o.confirmedAt!.getTime()) / 60_000);

  return {
    new: active.filter((o) => o.status === 'CONFIRMED').map(toKitchen),
    preparing: active.filter((o) => o.status === 'PREPARING').map(toKitchen),
    ready: active.filter((o) => o.status === 'READY').map(toKitchen),
    completed: recent.map(toKitchen),
    staffRequests: requests.map((r) => ({
      id: r.id,
      orderId: r.orderId,
      publicId: r.order.publicId,
      tableNumber: tableLabel(r.tableNumber),
      at: r.createdAt.toISOString(),
    })),
    stats: {
      completedToday: minutes.length,
      averageTicketMinutes: minutes.length ? Math.round(minutes.reduce((a, b) => a + b, 0) / minutes.length) : null,
    },
    serverTime: now.toISOString(),
  };
}
