/** Part 4: admin role guards, menu manager, uploads, staff rules, audit log, orders admin + CSV, inbox, rider. */
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { existsSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from '../test/fakePrisma.js';
import { dinerOwner, OPEN, orderInput } from '../test/helpers.js';

vi.mock('../utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('../utils/prisma.js')>('../utils/prisma.js');
  return { ...actual, prisma: (await import('../test/fakePrisma.js')).fake.prisma };
});

const { createApp } = await import('../app.js');
const { adminRoutes } = await import('./admin/admin.routes.js');
const cart = await import('./cart/cart.service.js');
const orders = await import('./orders/orders.service.js');
const staff = await import('./admin/staff.service.js');
const auth = await import('./auth/auth.service.js');
const stats = await import('./admin/stats.service.js');
const { csvCell } = await import('./admin/orderAdmin.service.js');
const { signV4, s3Storage } = await import('./admin/objectStorage.js');
const { webpSize } = await import('./admin/imageStorage.js');
const { clearSettingsCache } = await import('./settings/settings.service.js');
const app = createApp();

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ADMIN_ID = '11111111-1111-4111-8111-222222222222';
const RIDER_ID = '11111111-1111-4111-8111-333333333333';
const bearer = (sub: string, role: string) => `Bearer ${jwt.sign({ sub, role }, process.env.JWT_SECRET!)}`;
const asAdmin = bearer(ADMIN_ID, 'ADMIN');
const asRider = bearer(RIDER_ID, 'RIDER');
const audits = () => fake.db.adminAuditLog.map((a) => a.action);

function seedStaff() {
  fake.db.user.push(
    { id: ADMIN_ID, fullName: 'Grace Admin', email: 'grace@example.com', phone: null, passwordHash: null, role: 'ADMIN', isActive: true, lastSignInAt: null, createdAt: new Date(), updatedAt: new Date() },
    { id: RIDER_ID, fullName: 'Ronald Rider', email: 'ronald@example.com', phone: null, passwordHash: null, role: 'RIDER', isActive: true, lastSignInAt: null, createdAt: new Date(), updatedAt: new Date() },
  );
}

beforeEach(() => {
  fake.reset();
  fake.setClock(OPEN);
  clearSettingsCache();
  stats.clearStatsCache();
  seedStaff();
});

/** A minimal WebP header (VP8X) with the given canvas size: enough for the size check. */
function webp(width: number, height: number): Buffer {
  const b = Buffer.alloc(30);
  b.write('RIFF', 0, 'ascii');
  b.writeUInt32LE(22, 4);
  b.write('WEBP', 8, 'ascii');
  b.write('VP8X', 12, 'ascii');
  b.writeUInt32LE(10, 16);
  b.writeUIntLE(width - 1, 24, 3);
  b.writeUIntLE(height - 1, 27, 3);
  return b;
}

// ---------------------------------------------------------------- role guards
describe('admin role guards', () => {
  const routes = (adminRoutes.stack as { route?: { path: string; methods: Record<string, boolean> } }[])
    .filter((l) => l.route)
    .flatMap((l) => Object.keys(l.route!.methods).map((m) => [m.toUpperCase(), `/api/admin${l.route!.path.replace(/:(\w+)/g, '00000000-0000-4000-8000-000000000000')}`] as const));

  it('covers every admin endpoint', () => {
    expect(routes.length).toBeGreaterThan(30);
    expect(routes.map(([, p]) => p)).toEqual(expect.arrayContaining(['/api/admin/stats', '/api/admin/orders.csv', '/api/admin/staff', '/api/admin/messages']));
  });

  it('signed-out: 401; customer, kitchen and rider: 403, on every endpoint', async () => {
    for (const [method, url] of routes) {
      const call = () => request(app)[method.toLowerCase() as 'get'](url).send({});
      expect((await call()).status, `${method} ${url} signed out`).toBe(401);
      for (const role of ['CUSTOMER', 'KITCHEN', 'RIDER']) {
        const res = await request(app)[method.toLowerCase() as 'get'](url).set('Authorization', bearer('22222222-2222-4222-8222-222222222222', role)).send({});
        expect(res.status, `${method} ${url} as ${role}`).toBe(403);
      }
    }
  });

  it('rider endpoints: riders and admins only', async () => {
    expect((await request(app).get('/api/rider/orders')).status).toBe(401);
    expect((await request(app).get('/api/rider/orders').set('Authorization', bearer('22222222-2222-4222-8222-222222222222', 'KITCHEN'))).status).toBe(403);
    expect((await request(app).get('/api/rider/orders').set('Authorization', asRider)).status).toBe(200);
    expect((await request(app).get('/api/rider/orders').set('Authorization', asAdmin)).status).toBe(200);
  });
});

// ---------------------------------------------------------------- menu manager
describe('menu manager', () => {
  const categoryId = () => fake.db.menuCategory.find((c) => c.slug === 'mains')!.id;

  it('creates a dish with allergens, options get a default per group, and every change is audited', async () => {
    const created = await request(app)
      .post('/api/admin/menu/items')
      .set('Authorization', asAdmin)
      .send({ name: 'Rolex Deluxe', description: 'Chapati, eggs, greens', categoryId: categoryId(), priceCents: 15_000, prepTimeMin: 10, allergenCodes: ['eggs', 'gluten'] });
    expect(created.status).toBe(201);
    expect(created.body.allergenCodes).toEqual(['eggs', 'gluten']);
    const id = created.body.id;

    const first = await request(app).post(`/api/admin/menu/items/${id}/options`).set('Authorization', asAdmin).send({ groupName: 'Size', name: 'Regular', priceDeltaCents: 0 });
    expect(first.body.options).toEqual([expect.objectContaining({ name: 'Regular', isDefault: true })]); // first in a group = default
    const second = await request(app).post(`/api/admin/menu/items/${id}/options`).set('Authorization', asAdmin).send({ groupName: 'Size', name: 'Large', priceDeltaCents: 4_000, isDefault: true });
    expect(second.body.options.map((o: { name: string; isDefault: boolean }) => [o.name, o.isDefault])).toEqual([
      ['Large', true],
      ['Regular', false],
    ]);
    const unknown = await request(app).patch(`/api/admin/menu/items/${id}`).set('Authorization', asAdmin).send({ allergenCodes: ['plutonium'] });
    expect(unknown.status).toBe(400);

    expect(audits()).toEqual(['menu_item.create', 'menu_option.create', 'menu_option.create']);
    expect(fake.db.adminAuditLog[0]).toMatchObject({ userId: ADMIN_ID, entity: 'menu_item', entityId: id, after: expect.objectContaining({ name: 'Rolex Deluxe', priceCents: 15_000, allergenCodes: ['eggs', 'gluten'] }) });
  });

  it('a price change is audited and never changes existing orders', async () => {
    const burger = fake.ids.item('smoked-wagyu-burger');
    await cart.addItem(dinerOwner, { menuItemId: burger, quantity: 1 }, 'DINE_IN');
    const { orderId } = await orders.createOrder(dinerOwner, orderInput(), OPEN);
    const oldUnit = fake.db.orderItem.find((i) => i.orderId === orderId)!.unitPriceCents;

    const res = await request(app).patch(`/api/admin/menu/items/${burger}`).set('Authorization', asAdmin).send({ priceCents: oldUnit + 3_000 });
    expect(res.status).toBe(200);
    expect(fake.db.adminAuditLog.at(-1)).toMatchObject({ action: 'menu_item.price_change', before: { priceCents: oldUnit }, after: { priceCents: oldUnit + 3_000 } });
    expect(fake.db.orderItem.find((i) => i.orderId === orderId)!.unitPriceCents).toBe(oldUnit); // snapshot unchanged
    await cart.addItem({ userId: 'someone-new' }, { menuItemId: burger, quantity: 1 }, 'DINE_IN');
    const fresh = await cart.getCart({ userId: 'someone-new' }, 'DINE_IN');
    expect(fresh.items[0].unitPriceCents).toBe(oldUnit + 3_000); // new orders use the new price
  });

  it('dishes in past orders are archived, not deleted', async () => {
    const burger = fake.ids.item('smoked-wagyu-burger');
    await cart.addItem(dinerOwner, { menuItemId: burger, quantity: 1 }, 'DINE_IN');
    await orders.createOrder(dinerOwner, orderInput(), OPEN);
    fake.db.cartItem.length = 0;
    const del = await request(app).delete(`/api/admin/menu/items/${burger}`).set('Authorization', asAdmin);
    expect(del.status).toBe(409);
    expect(del.body.error.code).toBe('IN_ORDER_HISTORY');
    const archive = await request(app).patch(`/api/admin/menu/items/${burger}`).set('Authorization', asAdmin).send({ isActive: false });
    expect(archive.body.isActive).toBe(false);
    expect(audits()).toContain('menu_item.archive');
  });

  it('reorders categories (keyboard or drag and drop send the full order)', async () => {
    const ids = fake.db.menuCategory.map((c) => c.id).reverse();
    const res = await request(app).put('/api/admin/categories/order').set('Authorization', asAdmin).send({ ids });
    expect(res.status).toBe(200);
    expect(res.body.map((c: { id: string }) => c.id)).toEqual(ids);
    expect((await request(app).put('/api/admin/categories/order').set('Authorization', asAdmin).send({ ids: ids.slice(1) })).body.error.code).toBe('CATEGORIES_CHANGED');
    expect(audits()).toEqual(['category.reorder']);
  });
});

// ---------------------------------------------------------------- uploads
describe('photo upload validation', () => {
  const send = (body: object) => request(app).post('/api/admin/uploads/menu-photo').set('Authorization', asAdmin).send(body);

  it('stores a 960x720 + 480x360 WebP pair', async () => {
    const res = await send({ large: webp(960, 720).toString('base64'), small: webp(480, 360).toString('base64') });
    expect(res.status).toBe(201);
    expect(res.body.url).toMatch(/^\/api\/uploads\/menu\/[0-9a-f-]{36}-960\.webp$/);
    const file = path.join(process.env.UPLOAD_DIR!, res.body.url.replace('/api/uploads/', ''));
    expect(existsSync(file)).toBe(true);
    expect(existsSync(file.replace('-960.webp', '-480.webp'))).toBe(true);
  });

  it('rejects wrong sizes, non-WebP files, garbage and files over 5 MB', async () => {
    expect((await send({ large: webp(1000, 750).toString('base64'), small: webp(480, 360).toString('base64') })).body.error.code).toBe('INVALID_IMAGE_SIZE');
    expect((await send({ large: webp(960, 960).toString('base64'), small: webp(480, 360).toString('base64') })).status).toBe(400); // not 4:3
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(30).fill(0)]);
    expect((await send({ large: png.toString('base64'), small: webp(480, 360).toString('base64') })).status).toBe(415);
    expect((await send({ large: 'not base64!', small: '' })).status).toBe(400);
    const huge = Buffer.concat([webp(960, 720), Buffer.alloc(5 * 1024 * 1024)]);
    expect((await send({ large: huge.toString('base64'), small: webp(480, 360).toString('base64') })).status).toBe(413);
    expect(webpSize(webp(480, 360))).toEqual({ width: 480, height: 360 });
  });

  it('S3 storage signs requests with AWS Signature V4 (AWS documentation example)', async () => {
    const authorization = signV4({
      method: 'GET',
      url: 'https://examplebucket.s3.amazonaws.com/test.txt',
      headers: { range: 'bytes=0-9', 'x-amz-content-sha256': 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'x-amz-date': '20130524T000000Z' },
      payloadHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      accessKey: 'AKIAIOSFODNN7EXAMPLE',
      secretKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      region: 'us-east-1',
      amzDate: '20130524T000000Z',
    });
    expect(authorization).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
    );
    const calls: { url: string; method: string; headers: Record<string, string> }[] = [];
    const store = s3Storage(
      { endpoint: 'https://acc.r2.cloudflarestorage.com', bucket: 'menu-photos', accessKey: 'k', secretKey: 's', region: 'auto', publicUrl: 'https://cdn.example.com' },
      async (url, init) => (calls.push({ url, method: init.method, headers: init.headers }), { ok: true, status: 200 }),
    );
    const url = await store.put('menu/3f2c9a1e-1234-4abc-8def-0123456789ab-960.webp', Buffer.from('x'), 'image/webp');
    expect(url).toBe('https://cdn.example.com/menu/3f2c9a1e-1234-4abc-8def-0123456789ab-960.webp');
    expect(calls[0]).toMatchObject({ method: 'PUT', url: 'https://acc.r2.cloudflarestorage.com/menu-photos/menu/3f2c9a1e-1234-4abc-8def-0123456789ab-960.webp' });
    expect(calls[0].headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=k\/\d{8}\/auto\/s3\/aws4_request/);
    await store.remove('https://elsewhere.example.com/x.webp'); // not ours: ignored
    expect(calls).toHaveLength(1);
  });
});

// ---------------------------------------------------------------- staff
describe('staff accounts', () => {
  it('creates staff with a strong temporary password shown once (stored hashed); they can sign in', async () => {
    const res = await request(app).post('/api/admin/staff').set('Authorization', asAdmin).send({ fullName: 'Kato Kitchen', email: 'Kato@Example.com', role: 'KITCHEN' });
    expect(res.status).toBe(201);
    const { temporaryPassword, staff: row } = res.body;
    expect(temporaryPassword).toMatch(/^[A-Za-z0-9]{14}$/);
    const stored = fake.db.user.find((u) => u.id === row.id)!;
    expect(stored.email).toBe('kato@example.com');
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(stored.passwordHash).not.toContain(temporaryPassword);
    expect(JSON.stringify(fake.db.adminAuditLog)).not.toContain(temporaryPassword);
    expect((await auth.loginWithEmail('kato@example.com', temporaryPassword)).id).toBe(row.id);
    expect((await request(app).get('/api/admin/staff').set('Authorization', asAdmin)).body.map((s: { email: string }) => s.email)).toContain('kato@example.com');
    expect((await request(app).post('/api/admin/staff').set('Authorization', asAdmin).send({ fullName: 'Again', email: 'kato@example.com', role: 'RIDER' })).body.error.code).toBe('DUPLICATE_EMAIL');
  });

  it('reset password replaces the old one; weak passwords are refused', async () => {
    const { staff: row, temporaryPassword } = await staff.createStaff({ fullName: 'Rita Rider', email: 'rita@example.com', role: 'RIDER' });
    const reset = await request(app).post(`/api/admin/staff/${row.id}/reset-password`).set('Authorization', asAdmin);
    expect(reset.body.temporaryPassword).not.toBe(temporaryPassword);
    await expect(auth.loginWithEmail('rita@example.com', temporaryPassword)).rejects.toMatchObject({ status: 401 });
    expect((await auth.loginWithEmail('rita@example.com', reset.body.temporaryPassword)).id).toBe(row.id);
    await expect(staff.createStaff({ fullName: 'Weak', email: 'weak@example.com', role: 'RIDER', password: 'short1' })).rejects.toMatchObject({ code: 'WEAK_PASSWORD' });
    await expect(staff.createStaff({ fullName: 'Weak', email: 'weak@example.com', role: 'RIDER', password: 'password12345' })).rejects.toMatchObject({ code: 'WEAK_PASSWORD' });
  });

  it('an admin cannot deactivate or demote themselves; the last active admin stays', async () => {
    const self = await request(app).patch(`/api/admin/staff/${ADMIN_ID}`).set('Authorization', asAdmin).send({ isActive: false });
    expect(self.body.error.code).toBe('SELF_CHANGE');
    expect((await request(app).patch(`/api/admin/staff/${ADMIN_ID}`).set('Authorization', asAdmin).send({ role: 'KITCHEN' })).body.error.code).toBe('SELF_CHANGE');
    // Someone other than an active admin (e.g. a script) still can't remove the last admin.
    await expect(staff.updateStaff(RIDER_ID, ADMIN_ID, { isActive: false })).rejects.toMatchObject({ code: 'LAST_ADMIN' });
    await expect(staff.updateStaff(RIDER_ID, ADMIN_ID, { role: 'RIDER' })).rejects.toMatchObject({ code: 'LAST_ADMIN' });
    // With a second admin, demoting the other one is fine.
    fake.db.user.push({ id: OTHER_ADMIN_ID, fullName: 'Ola', email: 'ola@example.com', role: 'ADMIN', isActive: true, passwordHash: null, phone: null, lastSignInAt: null, createdAt: new Date(), updatedAt: new Date() });
    const demote = await request(app).patch(`/api/admin/staff/${OTHER_ADMIN_ID}`).set('Authorization', asAdmin).send({ role: 'KITCHEN' });
    expect(demote.body.role).toBe('KITCHEN');
    expect(fake.db.adminAuditLog.at(-1)).toMatchObject({ action: 'staff.role_change', before: { role: 'ADMIN' }, after: { role: 'KITCHEN' } });
  });

  it('deactivated staff cannot sign in, and their open session stops working', async () => {
    const { staff: row, temporaryPassword } = await staff.createStaff({ fullName: 'Rita Rider', email: 'rita@example.com', role: 'RIDER' });
    const token = bearer(row.id, 'RIDER');
    // A temporary password must be changed before anything else.
    expect((await request(app).get('/api/rider/orders').set('Authorization', token)).body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect((await request(app).post('/api/auth/change-password').set('Authorization', token).send({ currentPassword: temporaryPassword, newPassword: 'a-new-long-password-2026' })).status).toBe(200);
    expect((await request(app).get('/api/rider/orders').set('Authorization', token)).status).toBe(200);
    expect((await request(app).patch(`/api/admin/staff/${row.id}`).set('Authorization', asAdmin).send({ isActive: false })).body.isActive).toBe(false);
    await expect(auth.loginWithEmail('rita@example.com', 'a-new-long-password-2026')).rejects.toMatchObject({ code: 'ACCOUNT_DISABLED' });
    const res = await request(app).get('/api/rider/orders').set('Authorization', token);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('ACCOUNT_DISABLED');
    expect(audits()).toContain('staff.deactivate');
  });

  it('records the last sign-in', async () => {
    const { staff: row } = await staff.createStaff({ fullName: 'Kato', email: 'kato@example.com', role: 'KITCHEN' });
    auth.createSession(fake.db.user.find((u) => u.id === row.id) as never);
    await vi.waitFor(() => expect(fake.db.user.find((u) => u.id === row.id)!.lastSignInAt).toBeInstanceOf(Date));
  });
});

// ---------------------------------------------------------------- settings audit
describe('settings', () => {
  it('changes take effect immediately and are audited with before/after', async () => {
    const res = await request(app).patch('/api/admin/settings').set('Authorization', asAdmin).send({ serviceFeeCents: 2_500, tableCount: 30 });
    expect(res.body).toMatchObject({ serviceFeeCents: 2_500, tableCount: 30 });
    expect((await request(app).get('/api/restaurant')).body.tableCount).toBe(30); // no redeploy
    expect(fake.db.adminAuditLog.at(-1)).toMatchObject({ action: 'settings.update', userId: ADMIN_ID, before: { tableCount: 20 }, after: { serviceFeeCents: 2_500, tableCount: 30 } });
    expect((await request(app).patch('/api/admin/settings').set('Authorization', asAdmin).send({ taxRateBps: 20_000 })).status).toBe(400);
    const latest = await request(app).get('/api/admin/audit?limit=5').set('Authorization', asAdmin);
    expect(latest.body[0]).toMatchObject({ action: 'settings.update', userName: 'Grace Admin' });
  });
});

// ---------------------------------------------------------------- orders admin
async function placedOrder(overrides = {}) {
  await cart.addItem(dinerOwner, { menuItemId: fake.ids.item('cold-brew-tonic'), quantity: 2 }, 'DINE_IN');
  const { orderId } = await orders.createOrder(dinerOwner, orderInput(overrides), OPEN);
  fake.db.cartItem.length = 0;
  return fake.db.order.find((o) => o.id === orderId)!;
}

describe('orders admin', () => {
  it('filters, searches by order number or phone, sorts and pages by 25', async () => {
    const a = await placedOrder();
    const b = await placedOrder({ contactPhone: '+256772000111' });
    b.status = 'CONFIRMED';
    const all = await request(app).get('/api/admin/orders').set('Authorization', asAdmin);
    expect(all.body).toMatchObject({ total: 2, pageSize: 25 });
    expect((await request(app).get('/api/admin/orders?status=CONFIRMED').set('Authorization', asAdmin)).body.rows.map((r: { id: string }) => r.id)).toEqual([b.id]);
    expect((await request(app).get(`/api/admin/orders?search=${a.publicId.toLowerCase()}`).set('Authorization', asAdmin)).body.total).toBe(1);
    expect((await request(app).get('/api/admin/orders?search=772000').set('Authorization', asAdmin)).body.rows[0].id).toBe(b.id);
    expect((await request(app).get('/api/admin/orders?fulfillment=DELIVERY').set('Authorization', asAdmin)).body.total).toBe(0);
    const ranged = await request(app).get('/api/admin/orders?from=2026-11-24&to=2026-11-24').set('Authorization', asAdmin);
    expect(ranged.body, JSON.stringify(ranged.body)).toMatchObject({ total: 2 });
    expect((await request(app).get('/api/admin/orders?from=2026-11-25').set('Authorization', asAdmin)).body.total).toBe(0);
    expect((await request(app).get('/api/admin/orders?sort=total&order=asc').set('Authorization', asAdmin)).status).toBe(200);
  });

  it('exports CSV with the same filters, safe from spreadsheet formulas', async () => {
    const a = await placedOrder();
    fake.db.user.push({ id: dinerOwner.userId, fullName: '=HYPERLINK("http://evil")', role: 'CUSTOMER', isActive: true, phone: null, email: null });
    const res = await request(app).get('/api/admin/orders.csv').set('Authorization', asAdmin);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="orders-\d{4}-\d{2}-\d{2}\.csv"/);
    const lines = res.text.replace(/^﻿/, '').trim().split('\r\n');
    expect(lines[0]).toBe('Order,Created (local time),Status,Fulfillment,Table,Customer,Phone,Items,Total,Currency,Payment status,Payment method');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(a.publicId);
    expect(lines[1]).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(lines[1]).toContain(',2,'); // items
    expect(csvCell('+256700')).toBe("'+256700");
    expect((await request(app).get('/api/admin/orders.csv?status=COMPLETED').set('Authorization', asAdmin)).text.trim().split('\r\n')).toHaveLength(1);
  });

  it('detail shows the timeline; cancel needs a reason and only before the kitchen starts', async () => {
    const order = await placedOrder();
    order.status = 'CONFIRMED';
    order.confirmedAt = OPEN;
    expect((await request(app).post(`/api/admin/orders/${order.id}/cancel`).set('Authorization', asAdmin).send({ reason: '' })).status).toBe(400);
    const res = await request(app).post(`/api/admin/orders/${order.publicId}/cancel`).set('Authorization', asAdmin).send({ reason: 'Customer left' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'CANCELLED', cancelReason: 'Customer left', can: { cancel: false } });
    expect(res.body.timeline.at(-1)).toMatchObject({ to: 'CANCELLED' });
    expect(fake.db.adminAuditLog.at(-1)).toMatchObject({ action: 'order.cancel', entityId: order.publicId });

    const cooking = await placedOrder();
    cooking.status = 'PREPARING';
    expect((await request(app).post(`/api/admin/orders/${cooking.id}/cancel`).set('Authorization', asAdmin).send({ reason: 'Too late' })).body.error.code).toBe('CANCEL_NOT_ALLOWED');
  });

  it('marks a counter payment as paid; a refund flag needs a paid order and is a record only', async () => {
    const order = await placedOrder();
    order.status = 'CONFIRMED';
    fake.db.payment.push({ id: 'p-1', orderId: order.id, provider: 'PAY_AT_COUNTER', status: 'UNPAID_AT_COUNTER', amountCents: order.totalCents, paidAt: null, createdAt: OPEN, updatedAt: OPEN });
    expect((await request(app).post(`/api/admin/orders/${order.id}/refund-flag`).set('Authorization', asAdmin).send({ note: 'x' })).body.error.code).toBe('NOT_PAID');
    const paid = await request(app).post(`/api/admin/orders/${order.id}/mark-paid`).set('Authorization', asAdmin);
    expect(paid.body.payments[0]).toMatchObject({ status: 'PAID' });
    expect(paid.body.can).toEqual({ cancel: true, markPaid: false, flagRefund: true });
    const flagged = await request(app).post(`/api/admin/orders/${order.id}/refund-flag`).set('Authorization', asAdmin).send({ note: 'Cold food, refunded in cash' });
    expect(flagged.body).toMatchObject({ refundNote: 'Cold food, refunded in cash', refundFlaggedAt: expect.any(String) });
    expect(fake.db.payment.find((p) => p.id === 'p-1')!.status).toBe('PAID'); // no money moved
    expect(audits()).toEqual(['order.mark_paid', 'order.refund_flag']);
  });
});

// ---------------------------------------------------------------- dashboard bits
describe('dashboard', () => {
  it('validates the date range (the SQL itself is checked in stats.sql.test.ts)', async () => {
    expect((await request(app).get('/api/admin/stats?from=2026-11-25&to=2026-11-24').set('Authorization', asAdmin)).status).toBe(400);
    expect((await request(app).get('/api/admin/stats?from=2024-01-01&to=2026-11-24').set('Authorization', asAdmin)).status).toBe(400);
    expect((await request(app).get('/api/admin/stats?from=24-11-2026').set('Authorization', asAdmin)).status).toBe(400);
  });

  it('needs attention: unpaid for long, slow in the kitchen, staff calls, new messages', async () => {
    const unpaid = await placedOrder();
    unpaid.createdAt = new Date(OPEN.getTime() - 15 * 60_000);
    const slow = await placedOrder();
    Object.assign(slow, { status: 'PREPARING', preparingAt: new Date(OPEN.getTime() - 25 * 60_000) });
    fake.db.staffRequest.push({ id: 'sr-1', orderId: slow.id, tableNumber: 4, createdAt: new Date(OPEN.getTime() - 3 * 60_000), resolvedAt: null });
    fake.db.contactMessage.push({ id: '33333333-3333-4333-8333-333333333333', name: 'Ama', phone: '+256700000000', message: 'Hi', createdAt: OPEN, handledAt: null });
    vi.useFakeTimers({ now: OPEN, toFake: ['Date'] });
    try {
      const res = await request(app).get('/api/admin/attention').set('Authorization', asAdmin);
      expect(res.body.pendingPayment.map((o: { id: string }) => o.id)).toEqual([unpaid.id]);
      expect(res.body.slowPreparing).toEqual([expect.objectContaining({ id: slow.id, minutes: 25 })]);
      expect(res.body.openStaffRequests).toEqual([expect.objectContaining({ tableNumber: 4, minutes: 3 })]);
      expect(res.body.newMessages).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('contact inbox: list new messages and mark one handled', async () => {
    const id = '33333333-3333-4333-8333-333333333333';
    fake.db.contactMessage.push({ id, name: 'Ama', phone: '+256700000000', message: 'Do you cater?', createdAt: OPEN, handledAt: null });
    expect((await request(app).get('/api/admin/messages').set('Authorization', asAdmin)).body.total).toBe(1);
    const res = await request(app).patch(`/api/admin/messages/${id}`).set('Authorization', asAdmin).send({ handled: true });
    expect(res.body.handledAt).toEqual(expect.any(String));
    expect((await request(app).get('/api/admin/messages').set('Authorization', asAdmin)).body.total).toBe(0);
    expect((await request(app).get('/api/admin/messages?status=handled').set('Authorization', asAdmin)).body.total).toBe(1);
    expect(audits()).toEqual(['message.handled']);
  });
});

// ---------------------------------------------------------------- rider
describe('rider flow', () => {
  it('lists READY delivery orders with address and phone; the rider marks one delivered', async () => {
    const delivery = await placedOrder({ fulfillmentType: 'DELIVERY', tableNumber: undefined, deliveryAddress: { line1: '5 Kampala Road', city: 'Kampala', notes: 'Blue gate' } });
    Object.assign(delivery, { status: 'READY', readyAt: OPEN });
    const dineIn = await placedOrder();
    Object.assign(dineIn, { status: 'READY', readyAt: OPEN });

    const list = await request(app).get('/api/rider/orders').set('Authorization', asRider);
    expect(list.body).toEqual([
      expect.objectContaining({ id: delivery.id, contactPhone: '+15550192834', address: { line1: '5 Kampala Road', line2: null, city: 'Kampala', notes: 'Blue gate' }, items: [expect.objectContaining({ name: 'Cold Brew Tonic', quantity: 2 })] }),
    ]);
    expect((await request(app).patch(`/api/orders/${dineIn.id}/status`).set('Authorization', asRider).send({ status: 'COMPLETED' })).status).toBe(403);
    const done = await request(app).patch(`/api/orders/${delivery.id}/status`).set('Authorization', asRider).send({ status: 'COMPLETED' });
    expect(done.body.status).toBe('COMPLETED');
    expect((await request(app).get('/api/rider/orders').set('Authorization', asRider)).body).toEqual([]);
  });
});

void bcrypt;

// ---------------------------------------------------------------- brand rename
describe('brand rename', () => {
  it('new orders get the SC- prefix; orders from before the rename keep their number and still open', async () => {
    const { BRAND, PUBLIC_ID_PATTERN } = await import('@studio-cafe/shared');
    const fresh = await placedOrder();
    expect(fresh.publicId).toMatch(new RegExp(`^${BRAND.orderPrefix}-[0-9]+$`));
    // Any earlier two-letter prefix (history is never rewritten) is still found by number.
    const legacy = await placedOrder();
    legacy.publicId = 'XY-7001';
    expect(PUBLIC_ID_PATTERN.test('XY-7001')).toBe(true);
    const res = await request(app).get('/api/admin/orders/XY-7001').set('Authorization', asAdmin);
    expect(res.status).toBe(200);
    expect(res.body.publicId).toBe('XY-7001');
  });

  it('the SMS sender ID defaults to the brand compact name, within the 11-character limit', async () => {
    const { smsSenderId } = await import('./notifications/sms.service.js');
    expect(smsSenderId()).toBe('StudioCafe');
    expect(smsSenderId()).toMatch(/^[A-Za-z0-9]{1,11}$/);
  });
});
