/**
 * Authorization audit: EVERY API route is called as anonymous, customer, kitchen, rider and admin, and the
 * expected access is asserted (401 for no session where one is required, 403 for the wrong role, and
 * anything but 401/403 where access is allowed). The route list is read from the route files, so a new
 * route that isn't classified below fails this test: nothing can be added "open" by accident.
 * Also: customers only ever see their own orders, carts and receipts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from './test/fakePrisma.js';
import { OPEN, orderInput } from './test/helpers.js';

vi.mock('./utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('./utils/prisma.js')>('./utils/prisma.js');
  return { ...actual, prisma: (await import('./test/fakePrisma.js')).fake.prisma };
});

const { createApp } = await import('./app.js');
const { env } = await import('./config/env.js');
const { clearSettingsCache } = await import('./modules/settings/settings.service.js');
const app = createApp();

type Role = 'CUSTOMER' | 'KITCHEN' | 'RIDER' | 'ADMIN';
const ROLES: Role[] = ['CUSTOMER', 'KITCHEN', 'RIDER', 'ADMIN'];
/** public: anyone. session: any signed-in user. Role list: only those roles. */
type Access = 'public' | 'session' | Role[];

const ID = '00000000-0000-4000-8000-000000000001';
const STAFF: Role[] = ['KITCHEN', 'ADMIN'];

/** Every route, by mount path + route path (as written in the route files). */
const EXPECTED: Record<string, Access> = {
  // auth
  'POST /api/auth/otp/send': 'public',
  'POST /api/auth/otp/resend': 'public',
  'POST /api/auth/otp/verify': 'public',
  'POST /api/auth/login': 'public',
  'POST /api/auth/change-password': 'session',
  // public reads
  'GET /api/restaurant/': 'public',
  'GET /api/ratings/summary': 'public',
  'POST /api/contact/': 'public',
  'POST /api/contact/feedback': 'public',
  'GET /api/menu/categories': 'public',
  'GET /api/menu/items': 'public',
  'GET /api/menu/items/:id': 'public',
  'GET /api/menu/status': 'public',
  'PATCH /api/menu/items/:id/availability': STAFF,
  // guest or signed in (owner checks inside)
  'GET /api/cart/': 'public',
  'POST /api/cart/items': 'public',
  'PATCH /api/cart/items/:id': 'public',
  'DELETE /api/cart/items/:id': 'public',
  'PUT /api/cart/table': 'public',
  'POST /api/cart/merge': 'session',
  'POST /api/orders/': 'public',
  'GET /api/orders/': 'public',
  'GET /api/orders/:id': 'public',
  'POST /api/orders/:id/cancel': 'public',
  'POST /api/orders/:id/rating': 'public',
  'POST /api/orders/:id/call-staff': 'public',
  'POST /api/orders/:id/reorder': 'public',
  'POST /api/orders/:id/send-receipt': 'public',
  'PATCH /api/orders/:id/status': ['KITCHEN', 'RIDER', 'ADMIN'],
  'POST /api/payments/:orderId/pay': 'public',
  'GET /api/payments/:orderId/status': 'public',
  'POST /api/payments/:orderId/cancel': 'public',
  'GET /api/users/me/addresses': 'session',
  // staff
  'GET /api/kitchen/orders': STAFF,
  'POST /api/kitchen/staff-requests/:id/resolve': STAFF,
  'GET /api/rider/orders': ['RIDER', 'ADMIN'],
};
// Every admin route is ADMIN only.
const ADMIN_ROUTES = [
  'GET /overview', 'GET /stats', 'GET /attention', 'GET /audit', 'GET /menu/items', 'GET /menu/items/:id', 'POST /menu/items', 'PATCH /menu/items/:id',
  'DELETE /menu/items/:id', 'POST /menu/items/:id/options', 'PATCH /menu/items/:id/options/:optionId', 'DELETE /menu/items/:id/options/:optionId',
  'PUT /categories/order', 'GET /categories', 'POST /categories', 'PATCH /categories/:id', 'DELETE /categories/:id', 'POST /uploads/menu-photo', 'POST /uploads/menu-image',
  'GET /orders', 'GET /orders.csv', 'GET /orders/:id', 'POST /orders/:id/cancel', 'POST /orders/:id/mark-paid', 'POST /orders/:id/refund-flag',
  'POST /orders/:id/payments/:paymentId/mark-refunded', 'GET /payments', 'GET /customers', 'GET /staff', 'POST /staff', 'PATCH /staff/:id',
  'POST /staff/:id/reset-password', 'GET /messages', 'PATCH /messages/:id', 'GET /settings', 'PATCH /settings', 'GET /reports/sales', 'GET /pilot-health',
];
for (const r of ADMIN_ROUTES) {
  const [method, path] = r.split(' ');
  EXPECTED[`${method} /api/admin${path}`] = ['ADMIN'];
}

/** Routes declared in the code: app.ts mount paths x route files. */
function declaredRoutes(): string[] {
  const src = dirname(fileURLToPath(import.meta.url));
  const appSource = readFileSync(join(src, 'app.ts'), 'utf8');
  const mounts = Object.fromEntries([...appSource.matchAll(/app\.use\('(\/api\/[a-z]+)',\s*(\w+)\)/g)].map((m) => [m[2], m[1]]));
  const routes: string[] = [];
  const modules = join(src, 'modules');
  for (const dir of readdirSync(modules, { withFileTypes: true }).filter((d) => d.isDirectory())) {
    for (const file of readdirSync(join(modules, dir.name)).filter((f) => f.endsWith('.routes.ts'))) {
      const text = readFileSync(join(modules, dir.name, file), 'utf8');
      for (const m of text.matchAll(/(\w+Routes)\.(get|post|patch|put|delete)\(\s*'([^']+)'/g)) {
        const mount = mounts[m[1]];
        if (mount) routes.push(`${m[2].toUpperCase()} ${mount}${m[3]}`);
      }
    }
  }
  return routes;
}

const token = (role: Role) => jwt.sign({ sub: `00000000-0000-4000-8000-00000000000${ROLES.indexOf(role) + 2}`, role }, env.JWT_SECRET, { expiresIn: '1h' });
const call = (route: string, role: Role | null) => {
  const [method, path] = route.split(' ');
  const url = path.replace(/:[a-zA-Z]+/g, ID);
  const req = request(app)[method.toLowerCase() as 'get' | 'post' | 'patch' | 'put' | 'delete'](url);
  if (role) req.set('Authorization', `Bearer ${token(role)}`);
  return method === 'GET' || method === 'DELETE' ? req : req.send({});
};

beforeEach(() => {
  fake.reset();
  fake.setClock(OPEN);
  clearSettingsCache();
});

describe('authorization audit: every route x every role', () => {
  it('every route in the code is classified (no route can be added without deciding who may call it)', () => {
    const declared = declaredRoutes();
    expect(declared.length).toBeGreaterThan(60);
    const unclassified = declared.filter((r) => !(r in EXPECTED));
    expect(unclassified, 'add these routes to EXPECTED in authorization.test.ts').toEqual([]);
    const stale = Object.keys(EXPECTED).filter((r) => !declared.includes(r));
    expect(stale, 'routes in EXPECTED that no longer exist').toEqual([]);
  });

  for (const [route, access] of Object.entries(EXPECTED)) {
    it(`${route}: ${Array.isArray(access) ? access.join('/') : access}`, async () => {
      const anon = await call(route, null);
      if (access === 'public') expect([401, 403], `anonymous got ${anon.status}`).not.toContain(anon.status);
      else expect(anon.status, 'anonymous').toBe(401);

      for (const role of ROLES) {
        const res = await call(route, role);
        const allowed = access === 'public' || access === 'session' || access.includes(role);
        if (allowed) expect([401, 403], `${role} got ${res.status}: ${JSON.stringify(res.body).slice(0, 120)}`).not.toContain(res.status);
        else expect(res.status, `${role} must be refused`).toBe(403);
      }
    });
  }

  it('non-API endpoints: /health is public; /metrics is closed unless METRICS_TOKEN is set; webhook needs a signature', async () => {
    expect((await request(app).get('/health')).status).not.toBe(401);
    expect((await request(app).get('/metrics')).status).toBe(404);
    expect((await request(app).post('/api/payments/webhook').set('Content-Type', 'application/json').send('{}')).status).toBe(401);
  });
});

describe('customers only see their own orders, carts and receipts', () => {
  const asUser = (n: number) => `Bearer ${jwt.sign({ sub: `00000000-0000-4000-8000-0000000001${n}0`, role: 'CUSTOMER' }, env.JWT_SECRET, { expiresIn: '1h' })}`;

  it("another customer's order, receipt, payment and cancel all look like a missing order", async () => {
    const alice = asUser(1);
    const bob = asUser(2);
    const add = await request(app).post('/api/cart/items').set('Authorization', alice).send({ menuItemId: fake.ids.item('cold-brew-tonic'), quantity: 1 });
    expect(add.status).toBe(201);
    vi.useFakeTimers({ toFake: ['Date'], now: OPEN });
    try {
      const created = await request(app).post('/api/orders').set('Authorization', alice).send(orderInput({ contactPhone: '+256772123456' }));
      expect(created.status).toBe(201);
      const id = created.body.orderId as string;

      expect((await request(app).get(`/api/orders/${id}`).set('Authorization', alice)).status).toBe(200);
      for (const [method, path] of [
        ['get', `/api/orders/${id}`],
        ['post', `/api/orders/${id}/cancel`],
        ['post', `/api/orders/${id}/send-receipt`],
        ['get', `/api/payments/${id}/status`],
        ['post', `/api/payments/${id}/pay`],
      ] as const) {
        const res = await request(app)[method](path).set('Authorization', bob).send(method === 'post' ? { provider: 'PAY_AT_COUNTER' } : undefined);
        expect(res.status, `${method} ${path}`).toBe(404);
      }
      // A guest (no session, no cookie) can't read it either, nor fetch the receipt without its signed token.
      expect((await request(app).get(`/api/orders/${id}`)).status).toBe(404);
      expect((await request(app).get(`/api/orders/${id}?token=forged`)).status).toBe(404);
      // Bob's own order list and cart are empty.
      expect((await request(app).get('/api/orders').set('Authorization', bob)).body).toEqual([]);
      expect((await request(app).get('/api/cart').set('Authorization', bob)).body.items).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});
