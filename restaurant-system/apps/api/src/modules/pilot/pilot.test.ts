/**
 * Go-live Part 4: pilot mode (cap, allowed tables, banner), pause ordering (new orders only), pilot feedback,
 * the pilot health card, the owner's daily summary and the data-integrity check.
 */
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from '../../test/fakePrisma.js';
import { diner, dinerOwner, OPEN, orderInput } from '../../test/helpers.js';

vi.mock('../../utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('../../utils/prisma.js')>('../../utils/prisma.js');
  return { ...actual, prisma: (await import('../../test/fakePrisma.js')).fake.prisma };
});

const { createApp } = await import('../../app.js');
const { env } = await import('../../config/env.js');
const cart = await import('../cart/cart.service.js');
const orders = await import('../orders/orders.service.js');
const payments = await import('../payments/payments.service.js');
const pilot = await import('./pilot.service.js');
const { findIntegrityProblems } = await import('./integrity.js');
const { clearSettingsCache } = await import('../settings/settings.service.js');
const app = createApp();

const ADMIN_ID = '00000000-0000-4000-8000-0000000000ad';
const asAdmin = `Bearer ${jwt.sign({ sub: ADMIN_ID, role: 'ADMIN' }, env.JWT_SECRET)}`;
const settings = () => fake.db.restaurantSettings[0];
const set = (patch: Record<string, unknown>) => {
  Object.assign(settings(), patch);
  clearSettingsCache();
};

let n = 0;
async function place(table = '4', owner = dinerOwner) {
  await cart.addItem(owner, { menuItemId: fake.ids.item('cold-brew-tonic'), quantity: 1 }, 'DINE_IN');
  return orders.createOrder(owner, orderInput({ tableNumber: table, idempotencyKey: `pilot-${++n}` }), OPEN);
}

beforeEach(() => {
  fake.reset();
  fake.setClock(OPEN);
  clearSettingsCache();
  pilot.resetPilotAlerts();
});

describe('pause ordering', () => {
  it('blocks new orders with the reason and return time, but existing orders still pay and move through the kitchen', async () => {
    const existing = await place();
    set({ orderingPaused: true, orderingPausedReason: 'Power cut in the kitchen', orderingPausedUntil: new Date('2026-11-24T14:30:00Z') });

    await expect(place()).rejects.toMatchObject({
      status: 503,
      code: 'ORDERING_PAUSED',
      message: "We've paused new orders for a moment. Power cut in the kitchen. We expect to be back around 14:30.",
    });
    // The existing order is unaffected: it can be paid and accepted.
    const paid = await payments.payOrder(diner, existing.orderId, { provider: 'PAY_AT_COUNTER' });
    expect(paid.order.status).toBe('CONFIRMED');

    const info = (await request(app).get('/api/restaurant')).body;
    expect(info).toMatchObject({ orderingPaused: true, orderingPausedReason: 'Power cut in the kitchen', orderingPausedUntil: '2026-11-24T14:30:00.000Z' });
  });

  it('the admin switch pauses instantly and turning it off clears the reason', async () => {
    const on = await request(app).patch('/api/admin/settings').set('Authorization', asAdmin).send({ orderingPaused: true, orderingPausedReason: 'Internet down', orderingPausedUntil: '2026-11-24T15:00:00Z' });
    expect(on.body).toMatchObject({ orderingPaused: true, orderingPausedReason: 'Internet down' });
    await expect(place()).rejects.toMatchObject({ code: 'ORDERING_PAUSED' });
    const off = await request(app).patch('/api/admin/settings').set('Authorization', asAdmin).send({ orderingPaused: false });
    expect(off.body).toMatchObject({ orderingPaused: false, orderingPausedReason: null, orderingPausedUntil: null });
    await expect(place()).resolves.toMatchObject({ created: true });
    expect(fake.db.adminAuditLog.some((a) => a.action === 'settings.update')).toBe(true);
  });
});

describe('pilot mode', () => {
  it('caps active orders: the next order gets a friendly "very busy" message', async () => {
    set({ pilotMode: true, pilotMaxActiveOrders: 2 });
    await place();
    await place();
    await expect(place()).rejects.toMatchObject({ status: 503, code: 'PILOT_BUSY', message: "We're very busy right now. Please try again in a few minutes." });
    // When the kitchen completes one, ordering opens again.
    fake.db.order[0].status = 'COMPLETED';
    await expect(place()).resolves.toMatchObject({ created: true });
  });

  it('expired unpaid orders do not count towards the cap', async () => {
    set({ pilotMode: true, pilotMaxActiveOrders: 1 });
    await place();
    fake.db.order[0].paymentExpiresAt = new Date(OPEN.getTime() - 60_000);
    await expect(place()).resolves.toMatchObject({ created: true });
  });

  it('restricts dine-in to the allowed tables (empty = all)', async () => {
    set({ pilotMode: true, pilotAllowedTables: [1, 2, 3] });
    await expect(place('7')).rejects.toMatchObject({ code: 'TABLE_NOT_IN_PILOT' });
    await expect(place('2')).resolves.toMatchObject({ created: true });
    set({ pilotAllowedTables: [] });
    await expect(place('7')).resolves.toMatchObject({ created: true });
  });

  it('no cap and no table rule when pilot mode is off', async () => {
    set({ pilotMode: false, pilotMaxActiveOrders: 1, pilotAllowedTables: [1] });
    await place('9');
    await expect(place('9')).resolves.toMatchObject({ created: true });
  });

  it('GET /restaurant exposes the banner only as data; the admin can edit the pilot settings', async () => {
    const res = await request(app).patch('/api/admin/settings').set('Authorization', asAdmin).send({ pilotMode: true, pilotMaxActiveOrders: 10, pilotAllowedTables: [3, 1, 3], pilotBannerText: 'Early access: thank you!' });
    expect(res.body).toMatchObject({ pilotMode: true, pilotMaxActiveOrders: 10, pilotAllowedTables: [1, 3], pilotBannerText: 'Early access: thank you!' });
    expect((await request(app).get('/api/restaurant')).body).toMatchObject({ pilotMode: true, pilotBannerText: 'Early access: thank you!' });
  });
});

describe('pilot feedback', () => {
  it('is stored in contact_messages as pilot_feedback (phone optional) and listed for the admin', async () => {
    const res = await request(app).post('/api/contact/feedback').send({ message: 'The QR code at table 3 was hard to scan', orderPublicId: '#sc-8001' });
    expect(res.status).toBe(201);
    expect(fake.db.contactMessage[0]).toMatchObject({ type: 'pilot_feedback', phone: null, orderPublicId: 'SC-8001' });
    await request(app).post('/api/contact/feedback').send({ message: 'Loved it', phone: '+256 772 123 456' });
    expect(fake.db.contactMessage[1].phone).toBe('+256772123456');
    expect((await request(app).post('/api/contact/feedback').send({ message: 'x' })).status).toBe(400);

    const list = await request(app).get('/api/admin/messages?type=pilot_feedback&status=all').set('Authorization', asAdmin);
    expect(list.body.rows).toHaveLength(2);
    expect(list.body.rows[0]).toMatchObject({ type: 'pilot_feedback' });
  });
});

describe('pilot health and the daily summary', () => {
  async function busyDay() {
    const a = await place();
    await payments.payOrder(diner, a.orderId, { provider: 'CARD', card: { token: 'tok_visa_4242_x' } });
    const b = await place();
    await payments.payOrder(diner, b.orderId, { provider: 'CARD', card: { token: 'tok_fail' } }); // a failed attempt
    await payments.payOrder(diner, b.orderId, { provider: 'PAY_AT_COUNTER' });
    const first = fake.db.order.find((o) => o.id === a.orderId)!;
    Object.assign(first, { status: 'READY', readyAt: new Date(first.confirmedAt.getTime() + 12 * 60_000) });
    fake.db.menuItem.find((i) => i.name === 'Olive Oil Cake')!.isAvailable = false;
    fake.db.smsLog.push({ id: 's1', toMasked: '•••• 0000', template: 'OTP', status: 'FAILED', provider: 'test', attempts: 3, createdAt: OPEN });
    fake.db.contactMessage.push({ id: 'f1', name: 'Pilot feedback', phone: null, message: 'slow', type: 'pilot_feedback', orderPublicId: null, createdAt: OPEN, handledAt: null });
  }

  it('pilot health: orders, payment success rate, confirm-to-ready time, waits over 15 min, failed SMS, open feedback', async () => {
    await busyDay();
    const health = await pilot.getPilotHealth(new Date(OPEN.getTime() + 20 * 60_000));
    expect(health).toMatchObject({
      ordersToday: 2,
      paymentSuccessRate: 50, // 1 paid card, 1 declined card
      paymentAttempts: 2,
      averageConfirmToReadyMinutes: 12,
      waitingOver15Minutes: 1, // the counter order, confirmed 20 min ago and not ready
      failedSmsToday: 1,
      openFeedback: 1,
    });
    const res = await request(app).get('/api/admin/pilot-health').set('Authorization', asAdmin);
    expect(res.status).toBe(200);
  });

  it('the daily summary lists orders, sales, payment failures, prep time, sold-out items and top 3 dishes', async () => {
    await busyDay();
    const summary = await pilot.buildDailySummary(new Date(OPEN.getTime() + 8 * 3_600_000));
    expect(summary).toMatchObject({ orders: 2, paymentFailures: 1, averagePrepMinutes: 12, soldOutItems: ['Dry-Aged Ribeye 300g', 'Olive Oil Cake'], topDishes: [{ name: 'Cold Brew Tonic', quantity: 2 }] });
    expect(summary.salesCents).toBe(fake.db.order[0].totalCents); // the card payment (the counter one is not completed yet)
    expect(summary.text).toContain('Orders: 2');
    expect(summary.text).toContain('Payment failures: 1');
    expect(summary.text).toContain('Sold out now: Dry-Aged Ribeye 300g, Olive Oil Cake'); // the ribeye is sold out in the seed data
    expect(summary.text).toContain('Top dishes: Cold Brew Tonic (2)');
    expect(summary.sms.length).toBeLessThanOrEqual(200);
  });

  it('is scheduled at closing time + 15 minutes in the restaurant time zone', () => {
    const at = (iso: string) => pilot.msUntilNextSummary({ closesAt: '22:00', timeZone: 'Africa/Kampala' }, new Date(iso)) / 60_000;
    expect(at('2026-11-24T18:00:00Z')).toBe(75); // 21:00 local -> 22:15 local
    expect(at('2026-11-24T19:20:00Z')).toBe(24 * 60 - 5); // 22:20 local -> tomorrow 22:15
  });
});

describe('data-integrity check', () => {
  it('finds each seeded problem and nothing on clean data', async () => {
    const clean = await place();
    await payments.payOrder(diner, clean.orderId, { provider: 'PAY_AT_COUNTER' });
    expect((await findIntegrityProblems(OPEN)).problems).toEqual([]);

    const o = (id: string) => fake.db.order.find((x) => x.id === id)!;
    const wrongTotal = await place();
    o(wrongTotal.orderId).totalCents += 500;

    const paidNotConfirmed = await place();
    fake.db.payment.push({ id: 'p-x', orderId: paidNotConfirmed.orderId, provider: 'CARD', status: 'PAID', amountCents: 1, transactionRef: 'SC-X-1', paidAt: OPEN, createdAt: OPEN, refundRequired: false });
    o(paidNotConfirmed.orderId).status = 'CANCELLED';

    const stuck = await place();
    o(stuck.orderId).paymentExpiresAt = new Date(OPEN.getTime() - 30 * 60_000);

    const noPayment = await place();
    Object.assign(o(noPayment.orderId), { status: 'COMPLETED', confirmedAt: OPEN });

    const twice = await place();
    Object.assign(o(twice.orderId), { status: 'CONFIRMED', confirmedAt: OPEN });
    fake.db.payment.push({ id: 'p-a', orderId: twice.orderId, provider: 'CARD', status: 'PAID', amountCents: 1, transactionRef: 'SC-T-1', paidAt: OPEN, createdAt: OPEN, refundRequired: false });
    fake.db.payment.push({ id: 'p-b', orderId: twice.orderId, provider: 'CARD', status: 'FAILED', amountCents: 1, transactionRef: 'SC-T-2', paidAt: null, createdAt: OPEN, refundRequired: true });

    const report = await findIntegrityProblems(OPEN);
    expect(report.problems.map((p) => p.kind).sort()).toEqual(['completed_no_payment', 'duplicate_payment', 'paid_not_confirmed', 'stuck_pending', 'total_mismatch']);
    expect(report.problems.find((p) => p.kind === 'total_mismatch')?.order).toBe(`#${o(wrongTotal.orderId).publicId}`);
  });
});
