/**
 * Pre-launch mode (PRELAUNCH=true): production can start without payment/SMS/storage providers, but online
 * payments are refused (no fake "paid" orders), pay at counter works, and the public info says so.
 */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('./utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('./utils/prisma.js')>('./utils/prisma.js');
  return { ...actual, prisma: (await import('./test/fakePrisma.js')).fake.prisma };
});

let app: ReturnType<typeof import('./app.js').createApp>;
let env: typeof import('./config/env.js');
let fake: typeof import('./test/fakePrisma.js').fake;
let payments: typeof import('./modules/payments/payments.service.js');
let orders: typeof import('./modules/orders/orders.service.js');
let cart: typeof import('./modules/cart/cart.service.js');

beforeAll(async () => {
  process.env.PRELAUNCH = 'true';
  vi.resetModules();
  env = await import('./config/env.js');
  ({ fake } = await import('./test/fakePrisma.js'));
  payments = await import('./modules/payments/payments.service.js');
  orders = await import('./modules/orders/orders.service.js');
  cart = await import('./modules/cart/cart.service.js');
  app = (await import('./app.js')).createApp();
  fake.reset();
});

afterAll(() => {
  delete process.env.PRELAUNCH;
  vi.resetModules();
});

describe('pre-launch mode', () => {
  it('production may start with the mock gateway, console SMS and local storage; secrets and https still required', () => {
    const base = {
      ...env.env,
      NODE_ENV: 'production' as const,
      PRELAUNCH: true,
      DATABASE_URL: 'postgresql://u:p@ep-x-pooler.neon.tech/neondb?sslmode=require',
      DIRECT_URL: 'postgresql://u:p@ep-x.neon.tech/neondb?sslmode=require',
      JWT_SECRET: 'k3J9vQ2xLm8RtY7wN4pZ6sB1cD5fG0hJkLmNoPqRsT',
      RECEIPT_LINK_SECRET: 'Zx9Cv8Bn7Mm6Lk5Jh4Gf3Ds2Aq1Wp0OiUyTrEwQaSd',
      PAYMENT_GATEWAY: 'mock' as const,
      SMS_PROVIDER: 'console' as const,
      STORAGE_PROVIDER: 'local' as const,
      EMAIL_PROVIDER: 'console' as const,
      WEB_ORIGIN: 'https://restaurant.vercel.app',
      CORS_ORIGIN: 'https://restaurant.vercel.app',
      VERCEL: '1',
      METRICS_TOKEN: undefined,
      CRON_SECRET: undefined,
    };
    expect(env.productionProblems(base)).toEqual([]);
    expect(env.productionProblems({ ...base, JWT_SECRET: 'short' })).toContain('JWT_SECRET must be at least 32 characters (it has 5)');
    expect(env.productionProblems({ ...base, WEB_ORIGIN: 'http://x.example' })).toContain('WEB_ORIGIN must be an https:// address');
    expect(env.productionProblems({ ...base, PRELAUNCH: false })).toContain('PAYMENT_GATEWAY=mock is for development; use flutterwave (or set PRELAUNCH=true until your accounts are ready)');
  });

  it('refuses card and mobile money; pay at counter works; GET /restaurant reports pre-launch', async () => {
    const owner = { userId: '00000000-0000-4000-8000-0000000000c1' };
    const viewer = { ...owner, role: 'CUSTOMER' as const };
    await cart.addItem(owner, { menuItemId: fake.ids.item('cold-brew-tonic'), quantity: 1 }, 'DINE_IN');
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-24T13:42:00Z') });
    try {
      const { orderId } = await orders.createOrder(owner, { fulfillmentType: 'DINE_IN', tableNumber: '4', contactPhone: '+256772123456', idempotencyKey: 'prelaunch-key-1' }, new Date());
      await expect(payments.payOrder(viewer, orderId, { provider: 'CARD', card: { token: 'tok_visa_4242_x' } })).rejects.toMatchObject({ code: 'ONLINE_PAYMENT_UNAVAILABLE' });
      await expect(payments.payOrder(viewer, orderId, { provider: 'MOBILE_MONEY', mobile: { provider: 'MTN', phone: '+256772123456' } })).rejects.toMatchObject({ code: 'ONLINE_PAYMENT_UNAVAILABLE' });
      expect(fake.db.payment).toHaveLength(0);
      expect((await payments.payOrder(viewer, orderId, { provider: 'PAY_AT_COUNTER' })).status).toBe('UNPAID_AT_COUNTER');
    } finally {
      vi.useRealTimers();
    }
    expect((await request(app).get('/api/restaurant')).body).toMatchObject({ prelaunch: true, onlinePaymentsEnabled: false, paymentTestMode: false });
  });
});
