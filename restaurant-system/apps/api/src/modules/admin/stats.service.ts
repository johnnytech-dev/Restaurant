/**
 * Dashboard numbers (GET /admin/stats?from=&to=), computed in SQL with grouped queries over indexed
 * columns (ix_orders_created, ix_orders_status_created, ix_payments_paid_at, ix_orders_kitchen_active).
 * Ranges are whole local days in the restaurant's time zone. Results are cached for 30 seconds.
 * Money is integer cents.
 *
 * Definitions:
 * - Sales: total of COMPLETED orders (completed in the range) that have a PAID payment.
 * - Orders: orders confirmed in the range (paid, or accepted to pay at the counter).
 * - Unpaid at counter: UNPAID_AT_COUNTER payments of orders confirmed in the range and not cancelled.
 * - Prep time: confirmed -> ready, for orders confirmed in the range that reached READY.
 */
import type { AdminAttention, AdminStats, OrderStatus, PaymentMethod } from '@studio-cafe/shared';
import { Prisma } from '@prisma/client';
import { HttpError } from '../../utils/httpError.js';
import { prisma } from '../../utils/prisma.js';
import { addDaysToKey, dateKeyInZone, startOfLocalDate } from '../../utils/timeZone.js';
import { getSettings } from '../settings/settings.service.js';

type Db = Pick<typeof prisma, '$queryRaw'>;

export const STATS_CACHE_MS = 30_000;
export const MAX_RANGE_DAYS = 366;
const cache = new Map<string, { at: number; value: AdminStats }>();
export const clearStatsCache = () => cache.clear();

const KEY = /^\d{4}-\d{2}-\d{2}$/;
const n = (v: unknown) => (typeof v === 'bigint' ? Number(v) : typeof v === 'number' ? v : v == null ? 0 : Number(v));

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

export async function getStats(range: { from?: string; to?: string }, now: Date = new Date(), db: Db = prisma, timeZoneOverride?: string): Promise<AdminStats> {
  const timeZone = timeZoneOverride ?? (await getSettings()).timeZone;
  const today = dateKeyInZone(now, timeZone);
  const from = range.from ?? today;
  const to = range.to ?? from;
  if (!KEY.test(from) || !KEY.test(to)) throw new HttpError(400, 'Use dates like 2026-11-24.', 'VALIDATION_ERROR');
  const days = daysBetween(from, to);
  if (days < 1) throw new HttpError(400, 'The start date must be on or before the end date.', 'VALIDATION_ERROR');
  if (days > MAX_RANGE_DAYS) throw new HttpError(400, 'Choose a range of one year or less.', 'VALIDATION_ERROR');

  const cacheKey = `${from}|${to}|${timeZone}`;
  const hit = cache.get(cacheKey);
  if (hit && now.getTime() - hit.at < STATS_CACHE_MS && db === prisma) return hit.value;

  const start = startOfLocalDate(from, timeZone);
  const end = startOfLocalDate(addDaysToKey(to, 1), timeZone);
  const bucket: AdminStats['bucket'] = days === 1 ? 'hour' : 'day';
  const fmt = bucket === 'hour' ? 'HH24' : 'YYYY-MM-DD';

  const [kpiRows, salesRows, bucketRows, liveRows, dishRows, methodRows] = await Promise.all([
    db.$queryRaw<
      { orders: bigint; dine_in: bigint; pickup: bigint; delivery: bigint; unpaid_counter: bigint | null; prep_seconds: number | null; avg_rating: number | null; rating_count: bigint }[]
    >(Prisma.sql`
      SELECT
        count(*) FILTER (WHERE o.confirmed_at >= ${start} AND o.confirmed_at < ${end})                                   AS orders,
        count(*) FILTER (WHERE o.confirmed_at >= ${start} AND o.confirmed_at < ${end} AND o.fulfillment_type = 'DINE_IN')  AS dine_in,
        count(*) FILTER (WHERE o.confirmed_at >= ${start} AND o.confirmed_at < ${end} AND o.fulfillment_type = 'PICKUP')   AS pickup,
        count(*) FILTER (WHERE o.confirmed_at >= ${start} AND o.confirmed_at < ${end} AND o.fulfillment_type = 'DELIVERY') AS delivery,
        (SELECT coalesce(sum(p.amount_cents), 0) FROM payments p JOIN orders o2 ON o2.id = p.order_id
          WHERE p.status = 'UNPAID_AT_COUNTER' AND o2.status <> 'CANCELLED' AND o2.confirmed_at >= ${start} AND o2.confirmed_at < ${end}) AS unpaid_counter,
        avg(extract(epoch FROM o.ready_at - o.confirmed_at)) FILTER (
          WHERE o.ready_at IS NOT NULL AND o.confirmed_at >= ${start} AND o.confirmed_at < ${end})::float8               AS prep_seconds,
        avg(o.customer_rating) FILTER (WHERE o.rated_at >= ${start} AND o.rated_at < ${end})::float8                    AS avg_rating,
        count(o.customer_rating) FILTER (WHERE o.rated_at >= ${start} AND o.rated_at < ${end})                          AS rating_count
      FROM orders o
      WHERE (o.confirmed_at >= ${start} AND o.confirmed_at < ${end}) OR (o.rated_at >= ${start} AND o.rated_at < ${end})`),
    db.$queryRaw<{ sales: bigint | null; orders: bigint }[]>(Prisma.sql`
      SELECT coalesce(sum(o.total_cents), 0) AS sales, count(*) AS orders
      FROM orders o
      WHERE o.status = 'COMPLETED' AND o.completed_at >= ${start} AND o.completed_at < ${end}
        AND EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status = 'PAID')`),
    db.$queryRaw<{ label: string; sales: bigint; orders: bigint }[]>(Prisma.sql`
      SELECT to_char(o.completed_at AT TIME ZONE ${timeZone}, ${fmt}) AS label, sum(o.total_cents) AS sales, count(*) AS orders
      FROM orders o
      WHERE o.status = 'COMPLETED' AND o.completed_at >= ${start} AND o.completed_at < ${end}
        AND EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status = 'PAID')
      GROUP BY 1`),
    db.$queryRaw<{ status: OrderStatus; count: bigint }[]>(Prisma.sql`
      SELECT o.status::text AS status, count(*) AS count FROM orders o
      WHERE o.status IN ('PENDING_PAYMENT', 'CONFIRMED', 'PREPARING', 'READY')
      GROUP BY o.status`),
    db.$queryRaw<{ name: string; quantity: bigint; revenue: bigint }[]>(Prisma.sql`
      SELECT oi.item_name AS name, sum(oi.quantity) AS quantity, sum(oi.line_total_cents) AS revenue
      FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.confirmed_at >= ${start} AND o.confirmed_at < ${end} AND o.status <> 'CANCELLED'
      GROUP BY oi.item_name
      ORDER BY quantity DESC, revenue DESC, name
      LIMIT 50`),
    db.$queryRaw<{ method: PaymentMethod; count: bigint; amount: bigint }[]>(Prisma.sql`
      SELECT p.provider::text AS method, count(*) AS count, sum(p.amount_cents) AS amount
      FROM payments p JOIN orders o ON o.id = p.order_id
      WHERE p.status IN ('PAID', 'UNPAID_AT_COUNTER') AND o.status <> 'CANCELLED' AND o.confirmed_at >= ${start} AND o.confirmed_at < ${end}
      GROUP BY p.provider
      ORDER BY count DESC`),
  ]);

  const k = kpiRows[0];
  const sales = salesRows[0];
  const salesCents = n(sales?.sales);
  const completedPaid = n(sales?.orders);

  // Fill every hour / day of the range, so the chart has no gaps.
  const byLabel = new Map(bucketRows.map((r) => [r.label, r]));
  const labels =
    bucket === 'hour' ? Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')) : Array.from({ length: days }, (_, i) => addDaysToKey(from, i));
  const salesSeries = labels.map((label) => ({
    label: bucket === 'hour' ? `${label}:00` : label,
    salesCents: n(byLabel.get(label)?.sales),
    orders: n(byLabel.get(label)?.orders),
  }));

  const value: AdminStats = {
    from,
    to,
    timeZone,
    bucket,
    kpis: {
      salesCents,
      orders: n(k?.orders),
      averageOrderCents: completedPaid ? Math.round(salesCents / completedPaid / 100) * 100 : 0,
      byFulfillment: { DINE_IN: n(k?.dine_in), PICKUP: n(k?.pickup), DELIVERY: n(k?.delivery) },
      unpaidAtCounterCents: n(k?.unpaid_counter),
      averagePrepMinutes: k?.prep_seconds == null ? null : Math.round((Number(k.prep_seconds) / 60) * 10) / 10,
      averageRating: k?.avg_rating == null || !n(k.rating_count) ? null : Math.round(Number(k.avg_rating) * 10) / 10,
      ratingCount: n(k?.rating_count),
    },
    sales: salesSeries,
    liveByStatus: Object.fromEntries(liveRows.map((r) => [r.status, n(r.count)])),
    topDishes: dishRows.map((r) => ({ name: r.name, quantity: n(r.quantity), revenueCents: n(r.revenue) })),
    paymentMethods: methodRows.map((r) => ({ method: r.method, count: n(r.count), amountCents: n(r.amount) })),
    generatedAt: now.toISOString(),
  };
  if (db === prisma) cache.set(cacheKey, { at: now.getTime(), value });
  return value;
}

// ---------------------------------------------------------------- needs attention

export const PENDING_PAYMENT_ALERT_MIN = 10;
export const PREPARING_ALERT_MIN = 20;

const minutesSince = (date: Date, now: Date) => Math.floor((now.getTime() - date.getTime()) / 60_000);

export async function getAttention(now: Date = new Date()): Promise<AdminAttention> {
  const [pending, preparing, requests, newMessages] = await Promise.all([
    prisma.order.findMany({
      where: { status: 'PENDING_PAYMENT', createdAt: { lt: new Date(now.getTime() - PENDING_PAYMENT_ALERT_MIN * 60_000) } },
      orderBy: { createdAt: 'asc' },
      take: 20,
      select: { id: true, publicId: true, createdAt: true, totalCents: true },
    }),
    prisma.order.findMany({
      where: { status: 'PREPARING', preparingAt: { lt: new Date(now.getTime() - PREPARING_ALERT_MIN * 60_000) } },
      orderBy: { preparingAt: 'asc' },
      take: 20,
      select: { id: true, publicId: true, preparingAt: true, tableNumber: true },
    }),
    prisma.staffRequest.findMany({
      where: { resolvedAt: null },
      orderBy: { createdAt: 'asc' },
      take: 20,
      include: { order: { select: { publicId: true } } },
    }),
    prisma.contactMessage.count({ where: { handledAt: null } }),
  ]);
  return {
    pendingPayment: pending.map((o) => ({ id: o.id, publicId: o.publicId, minutes: minutesSince(o.createdAt, now), totalCents: o.totalCents })),
    slowPreparing: preparing.map((o) => ({ id: o.id, publicId: o.publicId, minutes: minutesSince(o.preparingAt!, now), tableNumber: o.tableNumber })),
    openStaffRequests: requests.map((r) => ({ id: r.id, publicId: r.order.publicId, tableNumber: r.tableNumber, minutes: minutesSince(r.createdAt, now) })),
    newMessages,
  };
}
