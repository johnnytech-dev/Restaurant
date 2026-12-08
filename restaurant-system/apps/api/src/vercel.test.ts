/**
 * Vercel deployment: the serverless entry restores the original URL from the rewrite, the API accepts its own
 * deployment URLs as origins (same domain as the site), and the cron endpoints need CRON_SECRET.
 */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('./utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('./utils/prisma.js')>('./utils/prisma.js');
  return { ...actual, prisma: (await import('./test/fakePrisma.js')).fake.prisma };
});

const CRON = 'cron-secret-for-tests-0123456789abcdef';
let handler: (req: never, res: never) => unknown;
let originalUrl: (url: string) => string;

beforeAll(async () => {
  Object.assign(process.env, { VERCEL: '1', VERCEL_URL: 'studio-cafe-git-abc.vercel.app', VERCEL_PROJECT_PRODUCTION_URL: 'studio-cafe.vercel.app', CRON_SECRET: CRON });
  delete process.env.CORS_ORIGIN;
  vi.resetModules();
  ({ default: handler, originalUrl } = await import('./vercel.js'));
});

afterAll(() => {
  for (const key of ['VERCEL', 'VERCEL_URL', 'VERCEL_PROJECT_PRODUCTION_URL', 'CRON_SECRET', 'WEB_ORIGIN', 'CORS_ORIGIN']) delete process.env[key];
  vi.resetModules();
});

describe('Vercel entry', () => {
  it('restores the original path and query from the rewrite', () => {
    expect(originalUrl('/api?__p=api/menu/items&category=mains')).toBe('/api/menu/items?category=mains');
    expect(originalUrl('/api?__p=health')).toBe('/health');
    expect(originalUrl('/api/menu/items?category=mains')).toBe('/api/menu/items?category=mains'); // already original
  });

  it('serves the API through the function (rewritten URLs), including /health', async () => {
    const restaurant = await request(handler).get('/api?__p=api/restaurant');
    expect(restaurant.status).toBe(200);
    expect(restaurant.body.name).toBeTruthy();
    expect((await request(handler).get('/api?__p=health')).status).not.toBe(404);
  });

  it('accepts the deployment’s own domain as the site origin (same domain), refuses others', async () => {
    const items = (await request(handler).get('/api?__p=api/menu/items')).body as { id: string; isAvailable: boolean; hasOptions: boolean }[];
    const body = { menuItemId: items.find((i) => i.isAvailable && !i.hasOptions)!.id, quantity: 1 };
    const own = await request(handler).post('/api?__p=api/cart/items').set('Origin', 'https://studio-cafe.vercel.app').send(body);
    expect(own.status).toBe(201);
    expect((await request(handler).post('/api?__p=api/cart/items').set('Origin', 'https://studio-cafe-git-abc.vercel.app').send(body)).status).toBe(201);
    expect((await request(handler).post('/api?__p=api/cart/items').set('Origin', 'https://evil.example').send(body)).status).toBe(403);
  });

  it('cron endpoints need the CRON_SECRET bearer token', async () => {
    expect((await request(handler).get('/api?__p=api/cron/tick')).status).toBe(401);
    const tick = await request(handler).get('/api?__p=api/cron/tick').set('Authorization', `Bearer ${CRON}`);
    expect(tick.status).toBe(200);
    expect(tick.body).toMatchObject({ ok: true, expired: 0 });
    const daily = await request(handler).get('/api?__p=api/cron/daily').set('Authorization', `Bearer ${CRON}`);
    expect(daily.body).toMatchObject({ ok: true });
  });
});
