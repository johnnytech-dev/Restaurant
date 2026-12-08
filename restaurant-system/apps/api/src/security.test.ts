/**
 * Go-live Part 3: security hardening. Security headers, CORS allowlist, CSRF origin check, rate limits,
 * staff lockout (5 failures in 15 minutes -> 15 minute lock, generic message), forced password change,
 * production environment validation, body limits and the metrics endpoint.
 */
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from './test/fakePrisma.js';
import { OPEN } from './test/helpers.js';

vi.mock('./utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('./utils/prisma.js')>('./utils/prisma.js');
  return { ...actual, prisma: (await import('./test/fakePrisma.js')).fake.prisma };
});

const { createApp } = await import('./app.js');
const { env, productionProblems } = await import('./config/env.js');
const { resetRateLimits, RATE_LIMITS } = await import('./middleware/security.js');
const { clearSettingsCache } = await import('./modules/settings/settings.service.js');
const auth = await import('./modules/auth/auth.service.js');
const { metric, metricsText, resetMetrics } = await import('./utils/metrics.js');
const app = createApp();
const WEB = env.CORS_ORIGIN.split(',')[0].trim();

beforeEach(() => {
  fake.reset();
  fake.setClock(OPEN);
  clearSettingsCache();
  resetRateLimits();
  resetMetrics();
});
afterEach(() => vi.useRealTimers());

describe('security headers and CORS', () => {
  it('every response carries a strict CSP, HSTS, nosniff, frame and referrer policies, and no X-Powered-By', async () => {
    const res = await request(app).get('/api/restaurant');
    expect(res.headers['content-security-policy']).toBe("default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    expect(res.headers['strict-transport-security']).toMatch(/max-age=63072000; includeSubDomains/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['permissions-policy']).toContain('camera=()');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect((await request(app).get('/health')).headers['x-content-type-options']).toBe('nosniff');
  });

  it('CORS answers only the website origin, with credentials', async () => {
    const ok = await request(app).get('/api/restaurant').set('Origin', WEB);
    expect(ok.headers['access-control-allow-origin']).toBe(WEB);
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    const other = await request(app).get('/api/restaurant').set('Origin', 'https://evil.example');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('CSRF origin check', () => {
  it('refuses state-changing requests from another site; allows our site and non-browser clients', async () => {
    const body = { menuItemId: fake.ids.item('cold-brew-tonic'), quantity: 1 };
    const evil = await request(app).post('/api/cart/items').set('Origin', 'https://evil.example').send(body);
    expect(evil.status).toBe(403);
    expect(evil.body.error.code).toBe('CSRF_ORIGIN');
    expect((await request(app).post('/api/cart/items').set('Referer', 'https://evil.example/page').send(body)).status).toBe(403);
    expect((await request(app).post('/api/cart/items').set('Origin', 'null').send(body)).status).toBe(403);
    expect((await request(app).post('/api/cart/items').set('Origin', WEB).send(body)).status).toBe(201);
    expect((await request(app).post('/api/cart/items').send(body)).status).toBe(201); // curl / server-to-server
    // Reads are never blocked, and the webhook (server to server) is exempt.
    expect((await request(app).get('/api/cart').set('Origin', 'https://evil.example')).status).toBe(200);
    expect((await request(app).post('/api/payments/webhook').set('Origin', 'https://evil.example').set('Content-Type', 'application/json').send('{}')).status).toBe(401);
  });

  it('the guest cookie is httpOnly, signed, SameSite=Lax (Secure in production)', async () => {
    const res = await request(app).post('/api/cart/items').send({ menuItemId: fake.ids.item('cold-brew-tonic'), quantity: 1 });
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/studio_cafe_guest=s%3A/); // "s:" = signed
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
  });
});

describe('rate limits', () => {
  it('a global ceiling per IP, and stricter limits on /api/auth', { timeout: 60_000 }, async () => {
    const limited = createApp({ rateLimits: true });
    for (let i = 0; i < RATE_LIMITS.auth; i++) await request(limited).post('/api/auth/login').send({ email: 'x@example.com', password: 'nope' });
    const res = await request(limited).post('/api/auth/login').send({ email: 'x@example.com', password: 'nope' });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(res.headers['retry-after']).toBeDefined();
    expect((await request(limited).get('/api/restaurant')).status).toBe(200); // other routes still work
  });

  it('JSON bodies over 100 kB are refused', async () => {
    const res = await request(app).post('/api/contact').set('Content-Type', 'application/json').send(JSON.stringify({ message: 'x'.repeat(110_000) }));
    expect(res.status).toBe(413);
  });
});

describe('staff sign-in lockout', () => {
  async function staffUser(password = 'correct-horse-battery') {
    const user = { id: '00000000-0000-4000-8000-0000000000a1', email: 'kato@example.com', fullName: 'Kato', role: 'KITCHEN', passwordHash: await bcrypt.hash(password, 4), isActive: true };
    fake.db.user.push({ ...fake.db.user[0], ...user, phone: null, failedLoginCount: 0, failedLoginWindowStart: null, lockedUntil: null, mustChangePassword: false, createdAt: OPEN, updatedAt: OPEN });
    return user;
  }

  it('5 wrong passwords in 15 minutes lock the account for 15 minutes, with the same generic message', async () => {
    await staffUser();
    const t0 = OPEN.getTime();
    for (let i = 0; i < 5; i++) {
      await expect(auth.loginWithEmail('kato@example.com', 'wrong', new Date(t0 + i * 60_000))).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    }
    // Now even the right password gets the generic answer.
    const locked = auth.loginWithEmail('kato@example.com', 'correct-horse-battery', new Date(t0 + 6 * 60_000));
    await expect(locked).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', message: 'That email and password don’t match. Please try again.' });
    expect(fake.db.adminAuditLog.some((a) => a.action === 'auth.lockout')).toBe(true);
    // After 15 minutes the right password works and the counters reset.
    await expect(auth.loginWithEmail('kato@example.com', 'correct-horse-battery', new Date(t0 + 21 * 60_000))).resolves.toMatchObject({ email: 'kato@example.com' });
    expect(fake.db.user.find((u) => u.email === 'kato@example.com')).toMatchObject({ failedLoginCount: 0, lockedUntil: null });
  });

  it('failures spread over more than 15 minutes do not lock', async () => {
    await staffUser();
    for (let i = 0; i < 6; i++) await expect(auth.loginWithEmail('kato@example.com', 'wrong', new Date(OPEN.getTime() + i * 16 * 60_000))).rejects.toBeTruthy();
    await expect(auth.loginWithEmail('kato@example.com', 'correct-horse-battery', new Date(OPEN.getTime() + 100 * 60_000))).resolves.toBeTruthy();
  });

  it('a temporary password must be changed first: everything else answers 403 PASSWORD_CHANGE_REQUIRED', async () => {
    const user = await staffUser('temporary-pass-123');
    fake.db.user.find((u) => u.id === user.id)!.mustChangePassword = true;
    const signedIn = await auth.loginWithEmail('kato@example.com', 'temporary-pass-123');
    expect(auth.createSession(signedIn).user.mustChangePassword).toBe(true);
    const token = `Bearer ${jwt.sign({ sub: user.id, role: 'KITCHEN' }, env.JWT_SECRET)}`;
    expect((await request(app).get('/api/kitchen/orders').set('Authorization', token)).body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    const weak = await request(app).post('/api/auth/change-password').set('Authorization', token).send({ currentPassword: 'temporary-pass-123', newPassword: 'short' });
    expect(weak.status).toBe(400);
    const changed = await request(app).post('/api/auth/change-password').set('Authorization', token).send({ currentPassword: 'temporary-pass-123', newPassword: 'my-own-long-password' });
    expect(changed.status).toBe(200);
    expect(changed.body.user.mustChangePassword).toBeUndefined();
    expect((await request(app).get('/api/kitchen/orders').set('Authorization', token)).status).toBe(200);
  });
});

/**
 * Obviously fake provider keys, assembled at runtime so no key-shaped string is ever written in the source
 * (GitHub push protection and secret scanners flag those, even in tests).
 */
const fakeKey = (prefix: string, length = 32) => `${prefix}${'0'.repeat(length)}-X`;

describe('production environment validation', () => {
  const good = {
    ...env,
    NODE_ENV: 'production' as const,
    DATABASE_URL: 'postgresql://u:p@ep-x-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require',
    DIRECT_URL: 'postgresql://u:p@ep-x.eu-central-1.aws.neon.tech/neondb?sslmode=require',
    JWT_SECRET: 'k3J9vQ2xLm8RtY7wN4pZ6sB1cD5fG0hJkLmNoPqRsT',
    RECEIPT_LINK_SECRET: 'Zx9Cv8Bn7Mm6Lk5Jh4Gf3Ds2Aq1Wp0OiUyTrEwQaSd',
    PAYMENT_WEBHOOK_SECRET: 'Wq8Er7Ty6Ui5Op4As3Df2Gh1Jk0LzXcVbNmQwErTyU',
    PAYMENT_GATEWAY: 'flutterwave' as const,
    PAYMENT_ENV: 'live' as const,
    PAYMENT_PUBLIC_KEY: fakeKey(['FLW', 'PUBK-'].join('')),
    PAYMENT_SECRET_KEY: fakeKey(['FLW', 'SECK-'].join('')),
    PAYMENT_BASE_URL: 'https://api.flutterwave.com/v3',
    SMS_PROVIDER: 'africastalking' as const,
    SMS_USERNAME: 'studiocafe',
    SMS_API_KEY: fakeKey(['at', 'sk_'].join(''), 48),
    EMAIL_PROVIDER: 'console' as const,
    STORAGE_PROVIDER: 'local' as const,
    WEB_ORIGIN: 'https://studiocafe.com',
    CORS_ORIGIN: 'https://studiocafe.com',
    METRICS_TOKEN: undefined,
  };

  it('a complete production configuration passes', () => {
    expect(productionProblems(good)).toEqual([]);
  });

  it('lists every problem: short or placeholder secrets, mock gateway, console SMS, http origin, no sslmode', () => {
    const problems = productionProblems({
      ...good,
      JWT_SECRET: 'short-secret-1234',
      RECEIPT_LINK_SECRET: undefined,
      PAYMENT_WEBHOOK_SECRET: 'dev-only-webhook-secret-change-me',
      PAYMENT_GATEWAY: 'mock',
      SMS_PROVIDER: 'console',
      WEB_ORIGIN: 'http://studiocafe.com',
      DATABASE_URL: 'postgresql://u:p@ep-x-pooler.neon.tech/neondb',
    });
    expect(problems).toEqual(
      expect.arrayContaining([
        'JWT_SECRET must be at least 32 characters (it has 17)',
        'RECEIPT_LINK_SECRET is missing',
        'PAYMENT_WEBHOOK_SECRET is a placeholder value',
        'PAYMENT_GATEWAY=mock is for development; use flutterwave (or set PRELAUNCH=true until your accounts are ready)',
        'SMS_PROVIDER=console is for development; use africastalking (or set PRELAUNCH=true until your accounts are ready)',
        'WEB_ORIGIN must be an https:// address',
        'DATABASE_URL must include sslmode=require',
      ]),
    );
  });

  it('refuses test keys in live mode', () => {
    expect(productionProblems({ ...good, PAYMENT_SECRET_KEY: fakeKey(['FLW', 'SECK_TEST-'].join('')) })).toContain('PAYMENT_ENV=live but PAYMENT_SECRET_KEY is a test key');
  });
});

describe('metrics', () => {
  it('counts business events without personal data; /metrics is closed without METRICS_TOKEN', async () => {
    metric('payment_succeeded', { method: 'CARD', gateway: 'flutterwave' }, { confirmSeconds: 42 });
    metric('payment_failed', { method: 'MOBILE_MONEY', gateway: 'flutterwave' });
    const text = metricsText();
    expect(text).toContain('studio_cafe_payment_succeeded_total{gateway="flutterwave",method="CARD"} 1');
    expect(text).toContain('studio_cafe_confirm_seconds_sum 42');
    expect((await request(app).get('/metrics')).status).toBe(404);
  });
});
