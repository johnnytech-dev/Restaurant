/** Part 3: /health, structured logs, error tracking, receipt links, receipt email and resend limits. */
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from '../test/fakePrisma.js';
import { diner, dinerOwner, OPEN, orderInput } from '../test/helpers.js';

import { BRAND } from '@studio-cafe/shared';
vi.mock('../utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('../utils/prisma.js')>('../utils/prisma.js');
  return { ...actual, prisma: (await import('../test/fakePrisma.js')).fake.prisma };
});

const { createApp } = await import('../app.js');
const cart = await import('./cart/cart.service.js');
const orders = await import('./orders/orders.service.js');
const receipts = await import('./receipts/receipt.service.js');
const { createReceiptToken, verifyReceiptToken } = await import('./receipts/receiptToken.js');
const { renderReceiptEmail } = await import('./receipts/receiptEmail.js');
const { setEmailProvider } = await import('./notifications/email.service.js');
const { clearSettingsCache } = await import('./settings/settings.service.js');
const logger = await import('../utils/logger.js');
const tracking = await import('../utils/errorTracking.js');
const app = createApp();

const sent: { to: string; subject: string; html: string; text: string }[] = [];

beforeEach(() => {
  fake.reset();
  fake.setClock(OPEN);
  fake.setDbDown(false);
  clearSettingsCache();
  receipts.resetReceiptLimits();
  sent.length = 0;
  setEmailProvider({ name: 'capture', send: async (m) => void sent.push(m) });
});
afterEach(() => {
  setEmailProvider(null);
  logger.setLogSink(null);
  logger.captureLogsInTests(false);
});

async function paidOrder({ email }: { email?: string } = {}) {
  if (email) fake.db.user.push({ id: diner.userId, fullName: 'Ama Mensah', phone: '+15550192834', email, role: 'CUSTOMER', isActive: true });
  await cart.addItem(dinerOwner, { menuItemId: fake.ids.item('smoked-wagyu-burger'), quantity: 2 }, 'DINE_IN');
  await cart.addItem(dinerOwner, { menuItemId: fake.ids.item('cold-brew-tonic'), quantity: 1 }, 'DINE_IN');
  const { orderId } = await orders.createOrder(dinerOwner, orderInput(), OPEN);
  Object.assign(fake.db.order[0], { status: 'CONFIRMED' });
  return orderId;
}

describe('GET /health', () => {
  it('reports the database up', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', db: 'up' });
    expect(new Date(res.body.time).toString()).not.toBe('Invalid Date');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('reports the database down with 503 (also at /api/health)', async () => {
    fake.setDbDown(true);
    for (const path of ['/health', '/api/health']) {
      const res = await request(app).get(path);
      expect(res.status).toBe(503);
      expect(res.body).toMatchObject({ status: 'degraded', db: 'down' });
    }
  });
});

describe('structured logging', () => {
  it('writes one JSON line per request with a request id, without the query string', async () => {
    const lines: string[] = [];
    logger.captureLogsInTests(true);
    logger.setLogSink({ write: (l) => lines.push(l) });
    const res = await request(app).get('/api/orders/SC-1?token=secret-token-value').set('X-Request-Id', 'req-12345678');
    expect(res.headers['x-request-id']).toBe('req-12345678');
    const entry = JSON.parse(lines.find((l) => l.includes('"request"'))!);
    expect(entry).toMatchObject({ level: 'warn', msg: 'request', requestId: 'req-12345678', method: 'GET', path: '/api/orders/SC-1', status: 404 });
    expect(lines.join('\n')).not.toContain('secret-token-value');
    // A made-up request id is replaced with a fresh UUID.
    expect((await request(app).get('/health').set('X-Request-Id', 'bad id!')).headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('redacts card data, OTP codes, tokens, phones and emails', () => {
    const out = logger.redact({ otp: '123456', code: '654321', card: { number: '4242424242424242', cvc: '123' }, token: 'abc', phone: '+256700000000', email: 'a@b.c', status: 'PAID', nested: { password: 'x', ok: 1 } });
    expect(out).toEqual({ otp: '[redacted]', code: '[redacted]', card: '[redacted]', token: '[redacted]', phone: '[redacted]', email: '[redacted]', status: 'PAID', nested: { password: '[redacted]', ok: 1 } });
  });
});

describe('error tracking (Sentry)', () => {
  const fakeReq = (originalUrl: string, body: unknown, params: Record<string, string> = {}) =>
    ({ method: 'POST', originalUrl, body, params, id: 'req-1', user: { id: 'u', role: 'CUSTOMER' } }) as never;

  it('is off without SENTRY_DSN', () => {
    expect(tracking.captureException(new Error('x'))).toBeNull();
  });

  it('never sends bodies for /payments and /auth; tags the order number and role only', () => {
    const calls: string[] = [];
    tracking.setTransport(async (_url, init) => void calls.push(init.body));
    const dsn = tracking.parseDsn('https://publickey@o1.ingest.sentry.io/42')!;
    expect(dsn).toMatchObject({ key: 'publickey', host: 'o1.ingest.sentry.io', projectId: '42' });

    const pay = tracking.captureException(new Error('gateway down'), fakeReq('/api/payments/SC-8001/pay?x=1', { provider: 'CARD', card: { token: 'tok_visa_4242' } }, { orderId: 'SC-8001' }), dsn)!;
    expect(pay.request).toEqual({ method: 'POST', url: '/api/payments/SC-8001/pay' });
    expect(pay.tags).toEqual({ role: 'CUSTOMER', request_id: 'req-1', order: 'SC-8001' });
    const auth = tracking.captureException(new Error('x'), fakeReq('/api/auth/verify-otp', { phone: '+256700000000', code: '123456' }), dsn)!;
    expect(auth.request?.data).toBeUndefined();
    const other = tracking.captureException(new Error('x'), fakeReq('/api/orders', { contactPhone: '+256700000000', fulfillmentType: 'PICKUP' }), dsn)!;
    expect(other.request?.data).toEqual({ contactPhone: '[redacted]', fulfillmentType: 'PICKUP' });
    expect(calls.join('\n')).not.toMatch(/tok_visa|123456|\+256700000000/);
  });
});

describe('receipt links (?token=)', () => {
  it('a valid token opens the receipt read-only, without signing in, with the phone masked', async () => {
    const id = await paidOrder();
    const res = await request(app).get(`/api/orders/${id}?token=${createReceiptToken(id)}`);
    expect(res.status).toBe(200);
    expect(res.body.publicId).toBe(fake.db.order[0].publicId);
    expect(res.body.contactPhone).not.toBe('+15550192834');
    expect(res.body.contactPhone).toMatch(/2834$/);
    expect(res.headers['cache-control']).toBe('private, no-store');
    // Read-only: the token does not let a stranger cancel, rate, reorder or resend.
    for (const action of ['cancel', 'rating', 'reorder', 'send-receipt']) {
      expect((await request(app).post(`/api/orders/${id}/${action}?token=${createReceiptToken(id)}`).send({ rating: 5 })).status).toBe(404);
    }
  });

  it('an expired token gets 410; a tampered or other-order token looks like a missing order', async () => {
    const id = await paidOrder();
    const old = createReceiptToken(id, new Date(Date.now() - 31 * 24 * 60 * 60 * 1000));
    expect(verifyReceiptToken(old, id)).toEqual({ ok: false, reason: 'expired' });
    const expired = await request(app).get(`/api/orders/${id}?token=${old}`);
    expect(expired.status).toBe(410);
    expect(expired.body.error.code).toBe('RECEIPT_LINK_EXPIRED');

    const good = createReceiptToken(id);
    const [payload, sig] = good.split('.');
    const tampered = `${payload}.${sig.slice(0, -2)}${sig.endsWith('AA') ? 'BB' : 'AA'}`;
    expect(verifyReceiptToken(tampered, id)).toEqual({ ok: false, reason: 'invalid' });
    expect((await request(app).get(`/api/orders/${id}?token=${tampered}`)).status).toBe(404);
    // Swap the payload to another order id but keep the signature: rejected.
    const forged = `${Buffer.from(`00000000-0000-4000-8000-000000000000.${9999999999}`).toString('base64url')}.${sig}`;
    expect(verifyReceiptToken(forged, id).ok).toBe(false);
    expect(verifyReceiptToken(createReceiptToken('other-order'), id)).toEqual({ ok: false, reason: 'wrong_order' });
    expect((await request(app).get(`/api/orders/${id}?token=garbage`)).status).toBe(404);
  });
});

describe('receipt email', () => {
  it('renders the items, totals, order number and link (HTML escaped) plus a plain-text version', () => {
    const email = renderReceiptEmail({
      restaurantName: BRAND.name,
      address: '12 Market Street',
      logoUrl: 'https://example.com/icon-192.png',
      receiptUrl: 'https://example.com/orders/1/receipt?token=t',
      reason: 'CONFIRMED',
      order: {
        publicId: 'SC-8001',
        status: 'CONFIRMED',
        fulfillmentType: 'DINE_IN',
        tableNumber: '04',
        createdAt: '2026-11-24T13:42:00Z',
        timeZone: 'Africa/Kampala',
        items: [
          { id: '1', menuItemId: null, name: 'Burger <b>&</b> fries', optionName: 'Double Patty (350g)', notes: '', quantity: 2, unitPriceCents: 36_000, lineTotalCents: 72_000 },
          { id: '2', menuItemId: null, name: 'Cold Brew Tonic', optionName: null, notes: '', quantity: 1, unitPriceCents: 8_000, lineTotalCents: 8_000 },
        ],
        subtotalCents: 80_000,
        serviceFeeCents: 0,
        deliveryFeeCents: 0,
        taxCents: 14_400,
        totalCents: 94_400,
      },
    });
    expect(email.subject).toBe(`${BRAND.name} receipt #SC-8001`);
    expect(email.html).toContain('Burger &lt;b&gt;&amp;&lt;/b&gt; fries');
    expect(email.html).not.toContain('<b>&</b>');
    for (const amount of ['UGX 72,000', 'UGX 8,000', 'UGX 80,000', 'UGX 14,400', 'UGX 94,400']) expect(email.html).toContain(amount);
    expect(email.text).toContain('VAT: UGX 14,400'); // tax label from settings (default VAT)
    expect(email.html).toContain('#SC-8001');
    expect(email.html).toContain('href="https://example.com/orders/1/receipt?token=t"');
    expect(email.html).not.toContain('Service fee'); // zero fees are left out
    expect(email.text).toContain('2 x Burger <b>&</b> fries (Double Patty (350g))  UGX 72,000');
    expect(email.text).toContain('Total: UGX 94,400');
    expect(email.text).toContain('Dine-in · Table 04');
  });

  it('is sent with a signed link when the customer has an email; SMS goes to the order phone', async () => {
    const id = await paidOrder({ email: 'ama@example.com' });
    const result = await receipts.deliverReceipt(id, 'CONFIRMED');
    expect(result).toEqual({ sms: expect.stringMatching(/2834$/), email: 'a***@example.com' });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('ama@example.com');
    const link = /href="([^"]+receipt\?token=[^"]+)"/.exec(sent[0].html)![1];
    const token = new URL(link.replace(/&amp;/g, '&')).searchParams.get('token')!;
    expect(verifyReceiptToken(token, id)).toEqual({ ok: true });
    const view = await orders.getOrder(diner, id);
    expect(sent[0].text).toContain(`Total: UGX ${view.totalCents.toLocaleString('en-US')}`);
  });

  it('no email address: SMS only', async () => {
    const id = await paidOrder();
    expect((await receipts.deliverReceipt(id, 'COMPLETED')).email).toBeNull();
    expect(sent).toHaveLength(0);
  });

  it('"Send receipt" is limited to 3 per hour per order, owner only', async () => {
    const id = await paidOrder({ email: 'ama@example.com' });
    for (let i = 0; i < 3; i++) await receipts.resendReceipt(diner, id);
    await expect(receipts.resendReceipt(diner, id)).rejects.toMatchObject({ status: 429, code: 'RATE_LIMITED' });
    expect(sent).toHaveLength(3);
    await expect(receipts.resendReceipt({ userId: 'someone-else', role: 'CUSTOMER' }, id)).rejects.toMatchObject({ status: 404 });
  });
});
