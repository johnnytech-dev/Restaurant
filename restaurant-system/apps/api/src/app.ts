/** Builds the Express app: global middleware, module routers and error handling. */
import cookieParser from 'cookie-parser';
import express from 'express';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { adminRoutes } from './modules/admin/admin.routes.js';
import { UPLOAD_ROOT } from './modules/admin/imageStorage.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { cartRoutes } from './modules/cart/cart.routes.js';
import { contactRoutes } from './modules/contact/contact.routes.js';
import { kitchenRoutes } from './modules/kitchen/kitchen.routes.js';
import { menuRoutes } from './modules/menu/menu.routes.js';
import { orderRoutes } from './modules/orders/orders.routes.js';
import { paymentRoutes, webhookRoute } from './modules/payments/payments.routes.js';
import { ratingsRoutes } from './modules/ratings/ratings.routes.js';
import { restaurantRoutes } from './modules/restaurant/restaurant.routes.js';
import { userRoutes } from './modules/users/users.routes.js';
import { riderRoutes } from './modules/rider/rider.routes.js';
import { healthCheck } from './utils/health.js';
import { requestLogger } from './utils/logger.js';
import { metricsRoute } from './utils/metrics.js';
import { cronDaily, cronTick, lazyExpiry } from './utils/cron.js';
import { authRateLimit, corsMiddleware, csrfOriginCheck, globalRateLimit, paymentsRateLimit, securityHeaders } from './middleware/security.js';

/**
 * rateLimits: per-IP limits (see middleware/security.ts). Off by default in unit tests, which send hundreds
 * of requests from one address; the rate-limit tests turn them on.
 */
export function createApp(options: { rateLimits?: boolean } = {}) {
  const app = express();
  const rateLimits = options.rateLimits ?? env.NODE_ENV !== 'test';

  app.disable('x-powered-by');
  // Behind Render's proxy: req.ip is the client's address (rate limits, logs), not the proxy's.
  if (!env.TRUST_PROXY && env.VERCEL) app.set('trust proxy', 1); // behind Vercel's edge
  if (env.TRUST_PROXY) app.set('trust proxy', /^d+$/.test(env.TRUST_PROXY) ? Number(env.TRUST_PROXY) : env.TRUST_PROXY === 'true' ? true : env.TRUST_PROXY);
  app.use(requestLogger); // request ID + one JSON log line per request
  app.use(securityHeaders);

  // Uptime checks: { status, db: 'up' | 'down', time }, 503 when the database is down.
  app.get('/health', healthCheck);
  app.get('/api/health', healthCheck);
  // Prometheus metrics, only with METRICS_TOKEN (Bearer).
  app.get('/metrics', metricsRoute);
  // Scheduled jobs as HTTP endpoints (Vercel Cron / an external scheduler), only with CRON_SECRET (Bearer).
  app.get('/api/cron/tick', cronTick);
  app.get('/api/cron/daily', cronDaily);
  app.use(corsMiddleware);

  // Payment webhooks need the raw body for signature checks, so they are mounted before the JSON parser
  // (and before the rate limits: the provider's servers retry from shared IPs).
  app.post('/api/payments/webhook', express.raw({ type: '*/*', limit: '100kb' }), webhookRoute);

  if (rateLimits) app.use('/api', globalRateLimit);
  app.use(csrfOriginCheck);
  // Serverless (Vercel): no timers run between requests, so unpaid orders are also expired lazily here.
  if (env.VERCEL) app.use('/api', lazyExpiry);

  // Uploaded menu photos: read-only files with random names, never executed or listed.
  app.use(
    '/api/uploads',
    express.static(UPLOAD_ROOT, {
      index: false,
      dotfiles: 'deny',
      maxAge: '30d',
      immutable: true,
      setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
    }),
  );

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser(env.JWT_SECRET)); // signed cookies (guest cart / session id)

  if (rateLimits) {
    app.use('/api/auth', authRateLimit);
    app.use('/api/payments', paymentsRateLimit);
  }
  app.use('/api/auth', authRoutes);
  app.use('/api/restaurant', restaurantRoutes);
  app.use('/api/contact', contactRoutes);
  app.use('/api/ratings', ratingsRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/menu', menuRoutes);
  app.use('/api/cart', cartRoutes);
  app.use('/api/orders', orderRoutes);
  app.use('/api/payments', paymentRoutes);
  app.use('/api/kitchen', kitchenRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/rider', riderRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
