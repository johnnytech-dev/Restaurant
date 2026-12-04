/**
 * Safe pilot launch:
 * - assertOrderingAllowed(): "Pause ordering" (emergencies), the pilot active-order cap (the kitchen is alerted
 *   when a customer is turned away) and the pilot dine-in table allowlist. Checked when an order is placed;
 *   orders already placed are never affected.
 * - getPilotHealth(): the admin dashboard's "Pilot health" card.
 * - buildDailySummary() / sendDailySummary(): the owner's end-of-day report (OWNER_EMAIL / OWNER_PHONE),
 *   sent at closing time + 15 minutes, together with the data-integrity check.
 */
import { formatMoney, SOCKET_EVENTS, type AdminPilotHealth, type CreateOrderInput, type KitchenBusyEvent } from '@studio-cafe/shared';
import { env } from '../../config/env.js';
import { HttpError } from '../../utils/httpError.js';
import { logger } from '../../utils/logger.js';
import { prisma } from '../../utils/prisma.js';
import { startOfDayInZone } from '../../utils/timeZone.js';
import { sendEmail } from '../notifications/email.service.js';
import { getIo } from '../notifications/socket.js';
import { sendSms } from '../notifications/sms.service.js';
import { getSettings, type Settings } from '../settings/settings.service.js';
import { findIntegrityProblems, type IntegrityReport } from './integrity.js';

export const PILOT_BUSY_MESSAGE = "We're very busy right now. Please try again in a few minutes.";
export const ACTIVE_STATUSES = ['CONFIRMED', 'PREPARING', 'READY'] as const;
const BUSY_ALERT_EVERY_MS = 5 * 60_000;
let lastBusyAlert = 0;

/** Orders the kitchen has to deal with now: confirmed, preparing, ready, plus unpaid ones that haven't expired. */
export async function countActiveOrders(now: Date = new Date()): Promise<number> {
  return prisma.order.count({
    where: { OR: [{ status: { in: [...ACTIVE_STATUSES] } }, { status: 'PENDING_PAYMENT', paymentExpiresAt: { gt: now } }] },
  });
}

function pausedMessage(settings: Settings): string {
  const reason = settings.orderingPausedReason ? ` ${settings.orderingPausedReason.replace(/\.?$/, '.')}` : '';
  const until = settings.orderingPausedUntil
    ? ` We expect to be back around ${new Intl.DateTimeFormat(settings.currency.locale, { hour: '2-digit', minute: '2-digit', timeZone: settings.timeZone }).format(settings.orderingPausedUntil)}.`
    : '';
  return `We've paused new orders for a moment.${reason}${until}`;
}

/** Throws a friendly HttpError when a NEW order can't be accepted right now. */
export async function assertOrderingAllowed(settings: Settings, input: Pick<CreateOrderInput, 'fulfillmentType' | 'tableNumber'>, now: Date = new Date()): Promise<void> {
  if (settings.orderingPaused) {
    throw new HttpError(503, pausedMessage(settings), 'ORDERING_PAUSED', {
      reason: settings.orderingPausedReason,
      until: settings.orderingPausedUntil?.toISOString() ?? null,
    });
  }
  if (!settings.pilotMode) return;

  if (input.fulfillmentType === 'DINE_IN' && settings.pilotAllowedTables.length > 0) {
    const table = Number(input.tableNumber);
    if (!settings.pilotAllowedTables.includes(table)) {
      throw new HttpError(409, "This table isn't taking app orders yet during our early access. Please order at the counter.", 'TABLE_NOT_IN_PILOT', {
        allowedTables: settings.pilotAllowedTables,
      });
    }
  }

  const active = await countActiveOrders(now);
  if (active >= settings.pilotMaxActiveOrders) {
    logger.warn('pilot order cap reached', { active, max: settings.pilotMaxActiveOrders });
    if (now.getTime() - lastBusyAlert > BUSY_ALERT_EVERY_MS) {
      lastBusyAlert = now.getTime();
      const event: KitchenBusyEvent = { activeOrders: active, maxActiveOrders: settings.pilotMaxActiveOrders };
      getIo()?.to('kitchen').emit(SOCKET_EVENTS.KITCHEN_BUSY, event);
    }
    throw new HttpError(503, PILOT_BUSY_MESSAGE, 'PILOT_BUSY', { activeOrders: active, maxActiveOrders: settings.pilotMaxActiveOrders });
  }
}

/** Tests */
export function resetPilotAlerts(): void {
  lastBusyAlert = 0;
}

export type PilotHealth = AdminPilotHealth;

export async function getPilotHealth(now: Date = new Date()): Promise<PilotHealth> {
  const settings = await getSettings();
  const start = startOfDayInZone(now, settings.timeZone);
  const [orders, payments, waiting, failedSms, openFeedback, active] = await Promise.all([
    prisma.order.findMany({ where: { createdAt: { gte: start }, status: { not: 'PENDING_PAYMENT' } }, select: { confirmedAt: true, readyAt: true, status: true } }),
    prisma.payment.findMany({ where: { createdAt: { gte: start }, provider: { in: ['CARD', 'MOBILE_MONEY'] }, status: { in: ['PAID', 'FAILED', 'REFUNDED'] } }, select: { status: true } }),
    prisma.order.count({ where: { status: { in: ['CONFIRMED', 'PREPARING'] }, confirmedAt: { lt: new Date(now.getTime() - 15 * 60_000) } } }),
    prisma.smsLog.count({ where: { createdAt: { gte: start }, status: 'FAILED' } }),
    prisma.contactMessage.count({ where: { type: 'pilot_feedback', handledAt: null } }),
    countActiveOrders(now),
  ]);
  const succeeded = payments.filter((p) => p.status !== 'FAILED').length;
  const prep = orders.filter((o) => o.confirmedAt && o.readyAt).map((o) => (o.readyAt!.getTime() - o.confirmedAt!.getTime()) / 60_000);
  return {
    ordersToday: orders.filter((o) => o.status !== 'CANCELLED' || o.confirmedAt).length,
    paymentSuccessRate: payments.length ? Math.round((succeeded / payments.length) * 1000) / 10 : null,
    paymentAttempts: payments.length,
    averageConfirmToReadyMinutes: prep.length ? Math.round((prep.reduce((a, b) => a + b, 0) / prep.length) * 10) / 10 : null,
    waitingOver15Minutes: waiting,
    failedSmsToday: failedSms,
    openFeedback,
    pilotMode: settings.pilotMode,
    orderingPaused: settings.orderingPaused,
    activeOrders: active,
    maxActiveOrders: settings.pilotMaxActiveOrders,
    generatedAt: now.toISOString(),
  };
}

export interface DailySummary {
  date: string;
  orders: number;
  salesCents: number;
  paymentFailures: number;
  averagePrepMinutes: number | null;
  soldOutItems: string[];
  topDishes: { name: string; quantity: number }[];
  integrity: IntegrityReport;
  text: string;
  sms: string;
}

/** Today's numbers for the owner (restaurant time zone). */
export async function buildDailySummary(now: Date = new Date()): Promise<DailySummary> {
  const settings = await getSettings();
  const start = startOfDayInZone(now, settings.timeZone);
  const [orders, paidPayments, failed, soldOut, items, integrity] = await Promise.all([
    prisma.order.findMany({ where: { confirmedAt: { gte: start }, status: { not: 'CANCELLED' } }, select: { id: true, confirmedAt: true, readyAt: true } }),
    prisma.payment.findMany({ where: { status: 'PAID', paidAt: { gte: start } }, select: { amountCents: true } }),
    prisma.payment.count({ where: { status: 'FAILED', createdAt: { gte: start }, provider: { in: ['CARD', 'MOBILE_MONEY'] } } }),
    prisma.menuItem.findMany({ where: { isAvailable: false, isActive: true }, select: { name: true }, orderBy: { name: 'asc' } }),
    prisma.orderItem.findMany({ where: { order: { confirmedAt: { gte: start }, status: { not: 'CANCELLED' } } }, select: { itemName: true, quantity: true } }),
    findIntegrityProblems(now),
  ]);
  const counterPaid = await prisma.payment.findMany({ where: { status: 'UNPAID_AT_COUNTER', order: { confirmedAt: { gte: start }, status: 'COMPLETED' } }, select: { amountCents: true } });
  const salesCents = [...paidPayments, ...counterPaid].reduce((sum, p) => sum + p.amountCents, 0);
  const prep = orders.filter((o) => o.confirmedAt && o.readyAt).map((o) => (o.readyAt!.getTime() - o.confirmedAt!.getTime()) / 60_000);
  const averagePrepMinutes = prep.length ? Math.round((prep.reduce((a, b) => a + b, 0) / prep.length) * 10) / 10 : null;
  const tally = new Map<string, number>();
  for (const i of items) tally.set(i.itemName, (tally.get(i.itemName) ?? 0) + i.quantity);
  const topDishes = [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([name, quantity]) => ({ name, quantity }));
  const date = new Intl.DateTimeFormat(settings.currency.locale, { dateStyle: 'medium', timeZone: settings.timeZone }).format(now);
  const money = (n: number) => formatMoney(n, settings.currency);

  const text = [
    `${settings.name}: daily summary for ${date}`,
    '',
    `Orders: ${orders.length}`,
    `Sales: ${money(salesCents)}`,
    `Payment failures: ${failed}`,
    `Average prep time (confirmed to ready): ${averagePrepMinutes == null ? 'n/a' : `${averagePrepMinutes} min`}`,
    `Sold out now: ${soldOut.length ? soldOut.map((s) => s.name).join(', ') : 'none'}`,
    `Top dishes: ${topDishes.length ? topDishes.map((d) => `${d.name} (${d.quantity})`).join(', ') : 'none'}`,
    '',
    integrity.problems.length
      ? `Data check: ${integrity.problems.length} problem(s) to look at:\n${integrity.problems.map((p) => `- ${p.kind}: ${p.detail}`).join('\n')}`
      : 'Data check: no problems found.',
  ].join('\n');
  const sms = `${settings.name} ${date}: ${orders.length} orders, ${money(salesCents)}, ${failed} payment failures, prep ${averagePrepMinutes ?? '-'} min.${integrity.problems.length ? ` ${integrity.problems.length} data issue(s): see email.` : ''}`;
  return { date, orders: orders.length, salesCents, paymentFailures: failed, averagePrepMinutes, soldOutItems: soldOut.map((s) => s.name), topDishes, integrity, text, sms };
}

/** Sends the summary to OWNER_EMAIL and/or OWNER_PHONE. Returns where it went. */
export async function sendDailySummary(now: Date = new Date()): Promise<{ email: boolean; sms: boolean; summary: DailySummary }> {
  const summary = await buildDailySummary(now);
  let email = false;
  let sms = false;
  if (env.OWNER_EMAIL) {
    try {
      const escaped = summary.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      await sendEmail({ to: env.OWNER_EMAIL, subject: summary.text.split('\n')[0], text: summary.text, html: `<pre style="font:14px/1.5 system-ui,sans-serif;white-space:pre-wrap">${escaped}</pre>` });
      email = true;
    } catch (error) {
      logger.error('daily summary email failed', { error: String((error as Error).message) });
    }
  }
  if (env.OWNER_PHONE) sms = (await sendSms(env.OWNER_PHONE, summary.sms, 'OTHER', now)).ok;
  if (!env.OWNER_EMAIL && !env.OWNER_PHONE) logger.info('daily summary (no OWNER_EMAIL / OWNER_PHONE set)', { orders: summary.orders, problems: summary.integrity.problems.length });
  return { email, sms, summary };
}

/** Milliseconds until the next closing time + 15 minutes in the restaurant's time zone. */
export function msUntilNextSummary(settings: Pick<Settings, 'closesAt' | 'timeZone'>, now: Date = new Date()): number {
  const [h, m] = settings.closesAt.split(':').map(Number);
  const targetMinutes = (h * 60 + m + 15) % (24 * 60);
  const dayStart = startOfDayInZone(now, settings.timeZone);
  let target = new Date(dayStart.getTime() + targetMinutes * 60_000);
  if (target.getTime() <= now.getTime()) target = new Date(startOfDayInZone(new Date(now.getTime() + 24 * 3_600_000), settings.timeZone).getTime() + targetMinutes * 60_000);
  return target.getTime() - now.getTime();
}

/** Server job: every day at closing time + 15 minutes. */
export function scheduleDailySummary(): { stop: () => void } {
  let timer: NodeJS.Timeout | null = null;
  const plan = async () => {
    const settings = await getSettings().catch(() => null);
    const delay = settings ? msUntilNextSummary(settings) : 60 * 60_000;
    timer = setTimeout(() => {
      sendDailySummary()
        .then((r) => logger.info('daily summary sent', { email: r.email, sms: r.sms, problems: r.summary.integrity.problems.length }))
        .catch((error) => logger.error('daily summary failed', { error: String(error) }))
        .finally(() => void plan());
    }, delay);
    timer.unref();
  };
  void plan();
  return { stop: () => timer && clearTimeout(timer) };
}
