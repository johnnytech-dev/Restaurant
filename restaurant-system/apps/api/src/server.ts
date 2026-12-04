/**
 * Entry point: HTTP server, Socket.IO, and the scheduled jobs (cancel unpaid orders, reconcile pending payments).
 * Graceful shutdown on SIGTERM / SIGINT (Render sends SIGTERM on every deploy): stop the jobs, stop accepting
 * connections, let in-flight requests finish, close sockets (and Redis), then the database pool. Forced exit
 * after 10 seconds.
 */
import { createServer } from 'node:http';
import { captureException } from './utils/errorTracking.js';
import { logger } from './utils/logger.js';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { attachSocket, closeSocket } from './modules/notifications/socket.js';
import { prisma } from './utils/prisma.js';
import { expireUnpaidOrders } from './modules/orders/orders.service.js';
import { getGateway } from './modules/payments/gateway.js';
import { reconcilePendingPayments } from './modules/payments/payments.service.js';
import { scheduleDailySummary } from './modules/pilot/pilot.service.js';

process.on('unhandledRejection', (reason) => {
  logger.error('unhandled rejection', { error: String(reason) });
  captureException(reason);
});

const app = createApp();
const server = createServer(app);

attachSocket(server);

// Every minute: cancel unpaid orders whose payment_expires_at has passed.
const EXPIRE_EVERY_MS = 60_000;
const expireTimer = setInterval(() => {
  expireUnpaidOrders()
    .then((expired) => expired.length && logger.info('cancelled unpaid orders', { orders: expired }))
    .catch((error) => logger.error('expireUnpaidOrders failed', { error: String(error) }));
}, EXPIRE_EVERY_MS).unref();

// Every 5 minutes: PENDING card / mobile money payments older than 3 minutes are verified with the provider
// (lost webhooks, diners who closed the app mid-payment).
const RECONCILE_EVERY_MS = 5 * 60_000;
const reconcileTimer = setInterval(() => {
  reconcilePendingPayments()
    .then((r) => r.settled && logger.info('reconciled payments', r))
    .catch((error) => logger.error('reconcilePendingPayments failed', { error: String(error) }));
}, RECONCILE_EVERY_MS).unref();

// Every day at closing time + 15 minutes: owner's summary and data-integrity report (OWNER_EMAIL / OWNER_PHONE).
const dailySummary = scheduleDailySummary();

server.listen(env.PORT, () => {
  logger.info('payments', { gateway: getGateway().name, mode: env.PAYMENT_ENV, sms: env.SMS_PROVIDER });
  logger.info('api listening', { url: `http://localhost:${env.PORT}` });
});

const SHUTDOWN_TIMEOUT_MS = 10_000;
let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('shutting down', { signal });
  const force = setTimeout(() => {
    logger.error('shutdown timed out; exiting');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  force.unref();
  clearInterval(expireTimer);
  clearInterval(reconcileTimer);
  dailySummary.stop();
  try {
    // Stop new connections; keep-alive connections are closed once idle.
    const closed = new Promise<void>((resolve) => server.close(() => resolve()));
    server.closeIdleConnections();
    await closeSocket();
    await closed;
    await prisma.$disconnect();
    logger.info('shutdown complete');
    process.exit(0);
  } catch (error) {
    logger.error('shutdown failed', { error: String(error) });
    process.exit(1);
  }
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
