/** Go-live Part 1 (Uganda): minor units, VAT modes end to end, local phone numbers, currency settings, SMS text. */
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from '../test/fakePrisma.js';
import { dinerOwner, OPEN, orderInput } from '../test/helpers.js';

vi.mock('../utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('../utils/prisma.js')>('../utils/prisma.js');
  return { ...actual, prisma: (await import('../test/fakePrisma.js')).fake.prisma };
});
const smsSent: { to: string; body: string }[] = [];
vi.mock('./notifications/sms.service.js', () => ({
  sendSms: async (to: string, body: string) => {
    smsSent.push({ to, body });
    return { ok: true, status: 'SENT' };
  },
  smsSenderId: () => 'StudioCafe',
}));

const { createApp } = await import('../app.js');
const cart = await import('./cart/cart.service.js');
const orders = await import('./orders/orders.service.js');
const receipts = await import('./receipts/receipt.service.js');
const { clearSettingsCache } = await import('./settings/settings.service.js');
const app = createApp();
const item = (slug: string) => fake.ids.item(slug);

beforeEach(() => {
  fake.reset();
  fake.setClock(OPEN);
  clearSettingsCache();
  smsSent.length = 0;
});

async function burgerAndColdBrew() {
  await cart.addItem(dinerOwner, { menuItemId: item('smoked-wagyu-burger'), quantity: 1 }, 'DINE_IN'); // UGX 28,000
  await cart.addItem(dinerOwner, { menuItemId: item('cold-brew-tonic'), quantity: 1 }, 'DINE_IN'); // UGX 8,000
}

describe('VAT modes, end to end (orders and the database total check)', () => {
  it('tax added on top (default): 18% placeholder on UGX 36,000 + UGX 3,000 service fee', async () => {
    await burgerAndColdBrew();
    const { orderId, totals } = await orders.createOrder(dinerOwner, orderInput(), OPEN);
    expect(totals).toMatchObject({ subtotalCents: 36_000, taxCents: 6_480, serviceFeeCents: 3_000, totalCents: 45_480, taxIncluded: false });
    expect(fake.db.order.find((o) => o.id === orderId)).toMatchObject({ taxIncluded: false, totalCents: 45_480 });
  });

  it('prices include tax: VAT shown, not added; the order records the mode so the total check passes', async () => {
    Object.assign(fake.db.restaurantSettings[0], { pricesIncludeTax: true });
    clearSettingsCache();
    await burgerAndColdBrew();
    const { orderId, totals } = await orders.createOrder(dinerOwner, orderInput(), OPEN);
    expect(totals).toMatchObject({ subtotalCents: 36_000, taxCents: 5_492, totalCents: 39_000, taxIncluded: true });
    expect(fake.db.order.find((o) => o.id === orderId)).toMatchObject({ taxIncluded: true, totalCents: 39_000 });
    const view = await orders.getOrder({ userId: dinerOwner.userId, role: 'CUSTOMER' }, orderId);
    expect(view).toMatchObject({ taxIncluded: true, taxLabel: 'VAT', currency: { code: 'UGX', decimals: 0, locale: 'en-UG' } });
  });

  it('the database rejects a total that ignores the tax mode', async () => {
    await expect(
      fake.prisma.order.create({ data: { fulfillmentType: 'PICKUP', contactPhone: '+256772123456', subtotalCents: 100, taxCents: 18, totalCents: 100, taxIncluded: false } }),
    ).rejects.toThrow(/ck_orders_total_math/);
    await expect(fake.prisma.order.create({ data: { fulfillmentType: 'PICKUP', contactPhone: '+256772123456', subtotalCents: 100, taxCents: 15, totalCents: 100, taxIncluded: true } })).resolves.toBeTruthy();
  });
});

describe('Ugandan phone numbers in the API', () => {
  it('accepts local forms and stores E.164', async () => {
    await burgerAndColdBrew();
    vi.useFakeTimers({ toFake: ['Date'], now: OPEN }); // during opening hours
    try {
      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${(await import('jsonwebtoken')).default.sign({ sub: dinerOwner.userId, role: 'CUSTOMER' }, process.env.JWT_SECRET!)}`)
        .send({ ...orderInput(), contactPhone: '0772 123 456' });
      expect(res.status).toBe(201);
      expect(fake.db.order[0].contactPhone).toBe('+256772123456');
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses Ugandan numbers that are not mobile (no SMS or mobile money)', async () => {
    const res = await request(app).post('/api/auth/otp/send').send({ phone: '0414 123 456' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('restaurant settings for the website', () => {
  it('GET /restaurant exposes currency, VAT label and mode, phone code and mobile money networks', async () => {
    const res = await request(app).get('/api/restaurant');
    expect(res.body).toMatchObject({
      currency: { code: 'UGX', symbol: 'UGX', decimals: 0, locale: 'en-UG' },
      taxRateBps: 1800,
      taxLabel: 'VAT',
      pricesIncludeTax: false,
      serviceFeeCents: 3_000,
      deliveryFeeCents: 5_000,
      defaultPhoneCountryCode: '+256',
      enabledMobileProviders: ['MTN', 'AIRTEL'],
    });
  });
});

describe('receipt SMS', () => {
  it('names the restaurant and the order number, with the receipt link', async () => {
    await burgerAndColdBrew();
    const { orderId, publicId } = await orders.createOrder(dinerOwner, orderInput({ contactPhone: '+256772123456' }), OPEN);
    Object.assign(fake.db.order[0], { status: 'CONFIRMED' });
    await receipts.deliverReceipt(orderId, 'CONFIRMED');
    expect(smsSent).toHaveLength(1);
    expect(smsSent[0].to).toBe('+256772123456');
    expect(smsSent[0].body).toMatch(new RegExp(`^Studio Cafe: your receipt for order #${publicId}: http\\S+/orders/${orderId}/receipt\\?token=`));
  });
});
