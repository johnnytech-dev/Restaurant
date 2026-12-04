/**
 * HTTP hardening for the API:
 * - Security headers (what helmet would set, written out so there is no extra dependency): a strict CSP for
 *   JSON responses (default-src 'none'), HSTS, nosniff, no framing, referrer policy, cross-origin policies and a
 *   Permissions-Policy that turns off device features the API never needs.
 * - CORS limited to CORS_ORIGIN (comma-separated list), with credentials.
 * - CSRF: browsers send an Origin (or Referer) header with cross-site writes. A state-changing request
 *   (POST, PUT, PATCH, DELETE) whose Origin/Referer isn't an allowed origin is refused with 403. Together with
 *   SameSite=Lax cookies this covers the cookie-authenticated guest cart and orders. Bearer-token requests
 *   can't be forged cross-site at all. Requests with neither header (curl, server-to-server) carry no
 *   browser cookies to abuse and pass. Payment webhooks are exempt (server to server, signature checked).
 * - Rate limits per client IP (needs TRUST_PROXY behind a proxy): a global ceiling, and stricter ones on
 *   /api/auth and /api/payments (OTP sends and /api/contact keep their own limits).
 */
import cors from 'cors';
import type { RequestHandler } from 'express';
import { env } from '../config/env.js';
import { HttpError } from '../utils/httpError.js';
import { createRateLimiter } from '../utils/rateLimit.js';

/** Allowed browser origins (CORS and the CSRF check). */
export const allowedOrigins = (): string[] => {
  const list = env.CORS_ORIGIN.split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  // On Vercel the site is served from the same deployment: its own URLs (production, branch, this deployment).
  if (env.VERCEL) for (const host of [env.VERCEL_PROJECT_PRODUCTION_URL, env.VERCEL_BRANCH_URL, env.VERCEL_URL]) if (host) list.push(`https://${host}`);
  return [...new Set(list)];
};

export const corsMiddleware = cors({
  origin: (origin, callback) => callback(null, !origin || allowedOrigins().includes(origin)),
  credentials: true,
  maxAge: 600,
});

const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  // Menu photos under /api/uploads are shown by the website on another subdomain of the same site.
  'Cross-Origin-Resource-Policy': 'same-site',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'X-DNS-Prefetch-Control': 'off',
  'X-Permitted-Cross-Domain-Policies': 'none',
  'Origin-Agent-Cluster': '?1',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
};

export const securityHeaders: RequestHandler = (_req, res, next) => {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
  next();
};

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const originOf = (url: string): string | null => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

/** Refuses cross-site state-changing requests (see the file comment). */
export const csrfOriginCheck: RequestHandler = (req, _res, next) => {
  if (!UNSAFE.has(req.method) || req.path === '/api/payments/webhook') return next();
  const origin = req.headers.origin ?? (req.headers.referer ? originOf(req.headers.referer) : undefined);
  if (origin && origin !== 'null' && !allowedOrigins().includes(origin)) {
    throw new HttpError(403, 'This request came from another website and was blocked.', 'CSRF_ORIGIN');
  }
  if (origin === 'null') throw new HttpError(403, 'This request came from another website and was blocked.', 'CSRF_ORIGIN');
  next();
};

/** Requests per minute per IP. Generous on purpose: guests on the cafe Wi-Fi share one public IP. */
export const RATE_LIMITS = { global: 1200, auth: 60, payments: 60 } as const;
const limiters = {
  global: createRateLimiter({ limit: RATE_LIMITS.global, windowMs: 60_000 }),
  auth: createRateLimiter({ limit: RATE_LIMITS.auth, windowMs: 60_000 }),
  payments: createRateLimiter({ limit: RATE_LIMITS.payments, windowMs: 60_000 }),
};
export const resetRateLimits = () => Object.values(limiters).forEach((l) => l.reset());

function limit(name: keyof typeof limiters): RequestHandler {
  return (req, res, next) => {
    const wait = limiters[name].hit(`${name}:${req.ip ?? 'unknown'}`);
    if (wait > 0) {
      res.setHeader('Retry-After', String(wait));
      throw new HttpError(429, 'Too many requests. Please wait a moment and try again.', 'RATE_LIMITED', { retryAfterSec: wait });
    }
    next();
  };
}
export const globalRateLimit = limit('global');
export const authRateLimit = limit('auth');
export const paymentsRateLimit = limit('payments');
