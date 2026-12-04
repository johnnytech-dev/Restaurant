/** HTTP-level checks: role guards, error shape, and card data never being accepted. */
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from './test/fakePrisma.js';

vi.mock('./utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('./utils/prisma.js')>('./utils/prisma.js');
  return { ...actual, prisma: (await import('./test/fakePrisma.js')).fake.prisma };
});

const { createApp } = await import('./app.js');
const app = createApp();
const token = (role: string) => `Bearer ${jwt.sign({ sub: '22222222-2222-4222-8222-222222222222', role }, process.env.JWT_SECRET!)}`;

beforeEach(() => fake.reset());

describe('role guards', () => {
  it('a CUSTOMER cannot read the kitchen board', async () => {
    const res = await request(app).get('/api/kitchen/orders').set('Authorization', token('CUSTOMER'));
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: { code: 'FORBIDDEN', message: expect.any(String) } });
  });

  it('signed-out visitors get 401; KITCHEN and ADMIN get the board', async () => {
    expect((await request(app).get('/api/kitchen/orders')).status).toBe(401);
    for (const role of ['KITCHEN', 'ADMIN']) {
      const res = await request(app).get('/api/kitchen/orders').set('Authorization', token(role));
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ new: [], preparing: [], ready: [], completed: [], staffRequests: [] });
    }
  });

  it('customers cannot change order status or toggle availability', async () => {
    const status = await request(app).patch('/api/orders/SC-8001/status').set('Authorization', token('CUSTOMER')).send({ status: 'READY' });
    expect(status.status).toBe(403);
    const toggle = await request(app).patch('/api/menu/items/heirloom-burrata/availability').set('Authorization', token('CUSTOMER')).send({ isAvailable: false });
    expect(toggle.status).toBe(403);
  });

  it('kitchen staff can toggle availability', async () => {
    const id = fake.ids.item('heirloom-burrata');
    const res = await request(app).patch(`/api/menu/items/${id}/availability`).set('Authorization', token('KITCHEN')).send({ isAvailable: false });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, isAvailable: false });
  });
});

describe('payments', () => {
  it('rejects a request that carries a card number or CVC', async () => {
    const res = await request(app)
      .post('/api/payments/some-order/pay')
      .send({ provider: 'CARD', card: { token: 'tok_visa_4242_a', number: '4242424242424242', cvc: '123' } });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects an unsigned webhook', async () => {
    const res = await request(app).post('/api/payments/webhook').set('Content-Type', 'application/json').send('{"transactionRef":"x","status":"PAID"}');
    expect(res.status).toBe(401);
  });
});

describe('admin API', () => {
  const ADMIN_ENDPOINTS: [string, string][] = [
    ['get', '/api/admin/overview'],
    ['get', '/api/admin/menu/items'],
    ['post', '/api/admin/menu/items'],
    ['patch', '/api/admin/menu/items/x'],
    ['delete', '/api/admin/menu/items/x'],
    ['post', '/api/admin/menu/items/x/options'],
    ['get', '/api/admin/categories'],
    ['post', '/api/admin/categories'],
    ['delete', '/api/admin/categories/x'],
    ['post', '/api/admin/uploads/menu-image'],
    ['get', '/api/admin/orders'],
    ['get', '/api/admin/customers'],
    ['patch', '/api/admin/settings'],
  ];
  const call = (method: string, url: string) => (request(app) as unknown as Record<string, (u: string) => request.Test>)[method](url);

  it('signed-out visitors get 401; CUSTOMER, KITCHEN and RIDER get 403 on every admin endpoint', async () => {
    for (const [method, url] of ADMIN_ENDPOINTS) {
      expect((await call(method, url)).status, `${method} ${url}`).toBe(401);
      for (const role of ['CUSTOMER', 'KITCHEN', 'RIDER']) {
        const res = await call(method, url).set('Authorization', token(role)).send({});
        expect(res.status, `${role} ${method} ${url}`).toBe(403);
      }
    }
  });

  it('ADMIN can read the overview and the full menu', async () => {
    const overview = await request(app).get('/api/admin/overview').set('Authorization', token('ADMIN'));
    expect(overview.status).toBe(200);
    expect(overview.body.menu).toMatchObject({ totalItems: 13, soldOutItems: 1, categories: 4 });
    const items = await request(app).get('/api/admin/menu/items?status=sold_out').set('Authorization', token('ADMIN'));
    expect(items.body).toMatchObject({ total: 1, rows: [{ name: 'Dry-Aged Ribeye 300g' }] });
  });

  it('validates dish input: whole-number cents, a real category, a safe image URL', async () => {
    const base = { name: 'Test dish', categoryId: fake.ids.item('category:mains'), priceCents: 15_000, prepTimeMin: 10 };
    const post = (body: object) => request(app).post('/api/admin/menu/items').set('Authorization', token('ADMIN')).send(body);
    expect((await post({ ...base, priceCents: 15.5 })).status).toBe(400);
    expect((await post({ ...base, priceCents: -1 })).status).toBe(400);
    expect((await post({ ...base, prepTimeMin: 0 })).status).toBe(400);
    expect((await post({ ...base, imageUrl: 'javascript:alert(1)' })).status).toBe(400);
    expect((await post({ ...base, imageUrl: '/etc/passwd' })).status).toBe(400);
    const ok = await post(base);
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ name: 'Test dish', priceCents: 15_000, isActive: true, stationLabel: null });
  });

  it('kitchen staff can mark a dish sold out but cannot change its price', async () => {
    const id = fake.ids.item('heirloom-burrata');
    const toggle = await request(app).patch(`/api/menu/items/${id}/availability`).set('Authorization', token('KITCHEN')).send({ isAvailable: false });
    expect(toggle.status).toBe(200);
    const price = await request(app).patch(`/api/admin/menu/items/${id}`).set('Authorization', token('KITCHEN')).send({ priceCents: 1 });
    expect(price.status).toBe(403);
    const admin = await request(app).get(`/api/admin/menu/items/${id}`).set('Authorization', token('ADMIN'));
    expect(admin.body).toMatchObject({ isAvailable: false, priceCents: 19_000 }) // burrata, unchanged by the kitchen;
  });

  it('accepts real PNG/JPEG/WebP uploads, serves them, and rejects disguised or oversized files', async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
    const upload = (type: string, body: Buffer) =>
      request(app).post('/api/admin/uploads/menu-image').set('Authorization', token('ADMIN')).set('Content-Type', type).send(body);

    const ok = await upload('image/png', png);
    expect(ok.status).toBe(201);
    expect(ok.body.url).toMatch(/^\/api\/uploads\/menu\/[0-9a-f-]{36}\.png$/);
    const served = await request(app).get(ok.body.url);
    expect(served.status).toBe(200);
    expect(served.headers['x-content-type-options']).toBe('nosniff');

    expect((await upload('image/jpeg', png)).status).toBe(415); // declared type doesn't match the bytes
    expect((await upload('image/png', Buffer.from('<?php echo 1; ?>'))).status).toBe(415);
    expect((await upload('application/pdf', png)).status).toBe(400); // not parsed as an image at all
    expect((await upload('image/png', Buffer.alloc(5 * 1024 * 1024 + 1))).status).toBe(413);
  });
});

describe('orders', () => {
  it('validates table, address and phone', async () => {
    const res = await request(app).post('/api/orders').send({ fulfillmentType: 'DELIVERY', contactPhone: '555', idempotencyKey: 'abcdefgh12' });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.details.fields)).toEqual(expect.arrayContaining(['contactPhone', 'deliveryAddress']));
  });
});
