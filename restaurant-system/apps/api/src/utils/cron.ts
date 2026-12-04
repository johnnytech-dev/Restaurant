/**
 * The API's scheduled jobs as HTTP endpoints, for hosts without a long-running process (Vercel):
 *   GET /api/cron/tick    cancel unpaid orders past their deadline + verify pending online payments
 *                         (call every 1–5 minutes; Vercel Hobby crons run only daily, so use an external
 *                         scheduler such as cron-job.org, see docs/DEPLOY_VERCEL.md)
 *   GET /api/cron/daily   the owner's daily summary + data-integrity report
 * Both need "Authorization: Bearer <CRON_SECRET>" (Vercel Cron sends it automatically when CRON_SECRET is
 * set). Without CRON_SECRET they answer 404. On a normal server (server.ts) the same jobs run on timers.
 *
 * lazyExpiry: on Vercel, at most once a minute per function instance, cancels expired unpaid orders before
 * handling an API request (a cheap query), so the site stays correct even if the external tick is late.
 */
import { timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { env } from '../config/env.js';
import { expireUnpaidOrders } from '../modules/orders/orders.service.js';
import { reconcilePendingPayments } from '../modules/payments/payments.service.js';
import { sendDailySummary } from '../modules/pilot/pilot.service.js';
import { logger } from './logger.js';

function authorized(header: string | undefined): boolean {
  if (!env.CRON_SECRET) return false;
  const sent = Buffer.from((header ?? '').replace(/^Bearer /, ''));
  const expected = Buffer.from(env.CRON_SECRET);
  return sent.length === expected.length && timingSafeEqual(sent, expected);
}

const guard =
  (job: () => Promise<Record<string, unknown>>): RequestHandler =>
  async (req, res) => {
    if (!env.CRON_SECRET) return void res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
    if (!authorized(req.headers.authorization)) return void res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Missing or wrong cron secret' } });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, ...(await job()) });
  };

export const cronTick = guard(async () => {
  const expired = await expireUnpaidOrders();
  const reconciled = await reconcilePendingPayments();
  if (expired.length || reconciled.settled) logger.info('cron tick', { expired: expired.length, ...reconciled });
  return { expired: expired.length, ...reconciled };
});

export const cronDaily = guard(async () => {
  const r = await sendDailySummary();
  return { email: r.email, sms: r.sms, orders: r.summary.orders, problems: r.summary.integrity.problems.length };
});

const LAZY_EVERY_MS = 60_000;
let lastLazyRun = 0;
export const lazyExpiry: RequestHandler = async (_req, _res, next) => {
  const now = Date.now();
  if (now - lastLazyRun > LAZY_EVERY_MS) {
    lastLazyRun = now;
    try {
      await expireUnpaidOrders();
    } catch (error) {
      logger.warn('lazy expiry failed', { error: String((error as Error).message) });
    }
  }
  next();
};
