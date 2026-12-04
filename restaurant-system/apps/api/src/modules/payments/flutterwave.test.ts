/**
 * Go-live Part 2: the payment logic against the Flutterwave gateway, with recorded-style provider responses
 * (src/test/fixtures/flutterwave.ts). Covers: hosted card checkout (no card data on our side), Uganda mobile
 * money, server-side verification as the only way to PAID, webhooks (signature, replay, out of order,
 * after cancellation), polling, reconciliation and the expiry job.
 */
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from '../../test/fakePrisma.js';
import { diner, dinerOwner, OPEN, orderInput } from '../../test/helpers.js';
import {
  chargeCompleted,
  fakeFetch,
  FLW_BASE,
  FLW_TEST_SECRET,
  FLW_WEBHOOK_HASH,
  hostedLink,
  notFound,
  transaction,
  ugandaChargeInitiated,
} from '../../test/fixtures/flutterwave.js';

vi.mock('../../utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('../../utils/prisma.js')>('../../utils/prisma.js');
  return { ...actual, prisma: (await import('../../test/fakePrisma.js')).fake.prisma };
});

const { createApp } = await import('../../app.js');
const cart = await import('../cart/cart.service.js');
const orders = await import('../orders/orders.service.js');
const payments = await import('./payments.service.js');
const { clearSettingsCache } = await import('../settings/settings.service.js');
const { FlutterwaveGateway } = await import('./flutterwaveGateway.js');
const { setGatewayForTests } = await import('./gateway.js');
const app = createApp();

/** What "Flutterwave" knows, by tx_ref. Tests set it to play the provider's side. */
let provider: Map<string, ReturnType<typeof transaction>>;
let api: ReturnType<typeof fakeFetch>;

function useFlutterwave() {
  provider = new Map();
  api = fakeFetch((method, url) => {
    if (method === 'POST' && url === `${FLW_BASE}/payments`) return [200, hostedLink()];
    if (method === 'POST' && url === `${FLW_BASE}/charges?type=mobile_money_uganda`) return [200, ugandaChargeInitiated()];
    const byRef = /\/transactions\/verify_by_reference\?tx_ref=(.+)$/.exec(url);
    if (method === 'GET' && byRef) return provider.has(decodeURIComponent(byRef[1])) ? [200, provider.get(decodeURIComponent(byRef[1]))] : [400, notFound()];
    const byId = /\/transactions\/(\d+)\/verify$/.exec(url);
    if (method === 'GET' && byId) {
      const found = [...provider.values()].find((t) => String(t.data.id) === byId[1]);
      return found ? [200, found] : [400, notFound()];
    }
    return [404, { status: 'error', message: 'unexpected call in test' }];
  });
  setGatewayForTests(new FlutterwaveGateway({ baseUrl: FLW_BASE, secretKey: FLW_TEST_SECRET, webhookSecret: FLW_WEBHOOK_HASH, fetch: api.impl }));
}

beforeEach(() => {
  fake.reset();
  fake.setClock(OPEN);
  fake.db.restaurantSettings[0].contactEmail = 'hello@example.com'; // Flutterwave needs an email; guests use the restaurant's
  clearSettingsCache();
  useFlutterwave();
});
afterAll(() => setGatewayForTests(null));

async function placeOrder() {
  await cart.addItem(dinerOwner, { menuItemId: fake.ids.item('charred-wagyu-sando'), quantity: 1 }, 'DINE_IN'); // UGX 32,000
  return orders.createOrder(dinerOwner, orderInput(), OPEN);
}
const payByMtn = (orderId: string) => payments.payOrder(diner, orderId, { provider: 'MOBILE_MONEY', mobile: { provider: 'MTN', phone: '+256772123456' } });
const webhook = (body: unknown, hash = FLW_WEBHOOK_HASH) => {
  const raw = Buffer.from(JSON.stringify(body));
  return payments.handleWebhook(raw, { 'verif-hash': hash });
};
const order = () => fake.db.order[0];
const confirmations = () => fake.db.orderStatusEvent.filter((e) => e.toStatus === 'CONFIRMED').length;

describe('card: hosted checkout', () => {
  it('returns the Flutterwave checkout link; our API and the provider request never carry card data', async () => {
    const { orderId, totals } = await placeOrder();
    const result = await payments.payOrder(diner, orderId, { provider: 'CARD', checkout: 'hosted' });
    expect(result).toMatchObject({ status: 'REDIRECT', redirectUrl: 'https://checkout.flutterwave.com/v3/hosted/pay/flwlnk-01jtestlink' });
    expect(fake.db.payment[0]).toMatchObject({ provider: 'CARD', status: 'PENDING', transactionRef: 'SC-8001-1', gateway: 'flutterwave', amountCents: totals.totalCents });

    const call = api.calls[0];
    expect(call).toMatchObject({ method: 'POST', url: `${FLW_BASE}/payments`, headers: { Authorization: `Bearer ${FLW_TEST_SECRET}` } });
    expect(call.body).toMatchObject({ tx_ref: 'SC-8001-1', amount: totals.totalCents, currency: 'UGX', payment_options: 'card', customer: { email: 'hello@example.com' } });
    expect((call.body as { redirect_url: string }).redirect_url).toMatch(new RegExp(`/orders/${orderId}$`));
    expect(JSON.stringify(api.calls)).not.toMatch(/card_number|cvv|"cvc"|expiry/i);

    // The browser comes back to /orders/:id and polls; only the verify API can confirm.
    expect((await payments.getPaymentStatus(diner, orderId)).orderStatus).toBe('PENDING_PAYMENT'); // not found yet
    provider.set('SC-8001-1', transaction({ tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents, card: { first_6digits: '553188', last_4digits: '2950', type: 'MASTERCARD' } }));
    const after = await payments.getPaymentStatus(diner, orderId);
    expect(after).toMatchObject({ orderStatus: 'CONFIRMED', payment: { status: 'PAID', cardBrand: 'Mastercard', cardLast4: '2950' } });
  });

  it('the pay endpoint rejects card numbers and a token is refused when the gateway is hosted', async () => {
    const res = await request(app).post('/api/payments/x/pay').send({ provider: 'CARD', checkout: 'hosted', number: '5531886652142950' });
    expect(res.status).toBe(400);
    const { orderId } = await placeOrder();
    await expect(payments.payOrder(diner, orderId, { provider: 'CARD', card: { token: 'tok_visa_4242_a' } })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('a retry is a new attempt with a new reference; a double tap cannot reuse one', async () => {
    const { orderId } = await placeOrder();
    await payments.payOrder(diner, orderId, { provider: 'CARD', checkout: 'hosted' });
    await payments.payOrder(diner, orderId, { provider: 'CARD', checkout: 'hosted' });
    expect(fake.db.payment.map((p) => p.transactionRef)).toEqual(['SC-8001-1', 'SC-8001-2']);
    const [a, b] = await Promise.allSettled([
      payments.payOrder(diner, orderId, { provider: 'CARD', checkout: 'hosted' }),
      payments.payOrder(diner, orderId, { provider: 'CARD', checkout: 'hosted' }),
    ]);
    expect([a.status, b.status].sort()).toEqual(['fulfilled', 'rejected']);
    expect((a.status === 'rejected' ? a : (b as PromiseRejectedResult)).reason).toMatchObject({ code: 'PAYMENT_IN_PROGRESS' });
  });
});

describe('mobile money (MTN / Airtel Uganda)', () => {
  it('starts the charge, returns the confirmation page, then polling confirms when Flutterwave verifies', async () => {
    const { orderId, totals } = await placeOrder();
    const started = await payByMtn(orderId);
    expect(started).toMatchObject({ status: 'PENDING_CUSTOMER_APPROVAL', authorizationUrl: expect.stringMatching(/^https:\/\//) });
    expect(api.calls[0]).toMatchObject({ url: `${FLW_BASE}/charges?type=mobile_money_uganda`, body: { tx_ref: 'SC-8001-1', amount: totals.totalCents, currency: 'UGX', network: 'MTN', phone_number: '256772123456', email: 'hello@example.com' } });
    expect(JSON.stringify(fake.db.payment)).not.toContain('772123456');

    provider.set('SC-8001-1', transaction({ tx_ref: 'SC-8001-1', status: 'pending', amount: totals.totalCents }));
    expect(await payments.getPaymentStatus(diner, orderId)).toMatchObject({ orderStatus: 'PENDING_PAYMENT', payment: { status: 'PENDING' } });
    provider.set('SC-8001-1', transaction({ tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents }));
    expect(await payments.getPaymentStatus(diner, orderId)).toMatchObject({ orderStatus: 'CONFIRMED', payment: { status: 'PAID' } });
  });

  it('a decline (insufficient funds) fails the attempt with a clear message; the diner can try again', async () => {
    const { orderId, totals } = await placeOrder();
    await payByMtn(orderId);
    provider.set('SC-8001-1', transaction({ tx_ref: 'SC-8001-1', status: 'failed', amount: totals.totalCents, processor_response: 'Insufficient funds in customer wallet' }));
    const status = await payments.getPaymentStatus(diner, orderId);
    expect(status).toMatchObject({ orderStatus: 'PENDING_PAYMENT', payment: { status: 'FAILED', failureReason: "There isn't enough money on that account. Top up or use another method." } });
    expect((await payByMtn(orderId)).status).toBe('PENDING_CUSTOMER_APPROVAL');
    expect(fake.db.payment.find((p) => p.status === 'PENDING')?.transactionRef).toBe('SC-8001-2');
  });

  it('wrong PIN and timeout map to friendly reasons', async () => {
    const { friendlyFailure } = await import('./gateway.js');
    expect(friendlyFailure('Incorrect PIN')).toBe('The PIN was not accepted. Try again or use another method.');
    expect(friendlyFailure('Transaction timed out')).toBe("We didn't get an approval in time. Try again or use another method.");
    expect(friendlyFailure('DO NOT HONOUR')).toBe('Your card or account declined the payment. Try another method.');
  });

  it('cancel on our screen, then the diner approves anyway: the verified payment still confirms the order', async () => {
    const { orderId, totals } = await placeOrder();
    await payByMtn(orderId);
    await payments.cancelPendingPayment(diner, orderId);
    expect(fake.db.payment[0].status).toBe('FAILED');
    provider.set('SC-8001-1', transaction({ tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents }));
    await webhook(chargeCompleted({ tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents }));
    expect(fake.db.payment[0].status).toBe('PAID');
    expect(order().status).toBe('CONFIRMED');
  });
});

describe('webhooks', () => {
  it('a valid webhook is verified with the provider API before anything is confirmed', async () => {
    const { orderId, totals } = await placeOrder();
    await payByMtn(orderId);
    provider.set('SC-8001-1', transaction({ id: 777, tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents }));
    expect(await webhook(chargeCompleted({ id: 777, tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents }))).toEqual({ duplicate: false });
    expect(api.calls.at(-1)?.url).toBe(`${FLW_BASE}/transactions/777/verify`);
    expect(fake.db.payment[0]).toMatchObject({ status: 'PAID', providerTransactionId: '777' });
    expect(order().status).toBe('CONFIRMED');
    expect(fake.db.paymentWebhookEvent).toEqual([expect.objectContaining({ provider: 'flutterwave', eventId: 'charge.completed:777:successful', processedAt: expect.any(Date) })]);
  });

  it('a bad signature is rejected (401) and changes nothing', async () => {
    const { orderId } = await placeOrder();
    await payByMtn(orderId);
    await expect(webhook(chargeCompleted({ tx_ref: 'SC-8001-1', status: 'successful', amount: 1 }), 'wrong-hash')).rejects.toMatchObject({ status: 401 });
    const res = await request(app).post('/api/payments/webhook').set('Content-Type', 'application/json').send(JSON.stringify(chargeCompleted({ tx_ref: 'SC-8001-1', status: 'successful', amount: 1 })));
    expect(res.status).toBe(401);
    expect(fake.db.paymentWebhookEvent).toHaveLength(0);
    expect(fake.db.payment[0].status).toBe('PENDING');
  });

  it('answers 200 over HTTP, and a replayed webhook is acknowledged without being processed twice', async () => {
    const { orderId, totals } = await placeOrder();
    await payByMtn(orderId);
    provider.set('SC-8001-1', transaction({ tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents }));
    const body = JSON.stringify(chargeCompleted({ tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents }));
    const send = () => request(app).post('/api/payments/webhook').set('Content-Type', 'application/json').set('verif-hash', FLW_WEBHOOK_HASH).send(body);
    expect((await send()).body).toEqual({ received: true, duplicate: false });
    const replay = await send();
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual({ received: true, duplicate: true });
    expect(confirmations()).toBe(1);
  });

  it('the webhook body alone never confirms: Flutterwave still says pending, so the payment stays pending', async () => {
    const { orderId, totals } = await placeOrder();
    await payByMtn(orderId);
    provider.set('SC-8001-1', transaction({ tx_ref: 'SC-8001-1', status: 'pending', amount: totals.totalCents }));
    await webhook(chargeCompleted({ tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents }));
    expect(fake.db.payment[0].status).toBe('PENDING');
    expect(order().status).toBe('PENDING_PAYMENT');
  });

  it('out of order: a late "failed" event after a successful one is re-verified and changes nothing', async () => {
    const { orderId, totals } = await placeOrder();
    await payByMtn(orderId);
    provider.set('SC-8001-1', transaction({ tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents }));
    await webhook(chargeCompleted({ tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents }));
    await webhook(chargeCompleted({ tx_ref: 'SC-8001-1', status: 'failed', amount: totals.totalCents }));
    expect(fake.db.payment[0].status).toBe('PAID');
    expect(confirmations()).toBe(1);
  });

  it('amount mismatch: logged, payment marked for review and refund, order NOT confirmed', async () => {
    const { orderId, totals } = await placeOrder();
    await payByMtn(orderId);
    provider.set('SC-8001-1', transaction({ tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents - 1000 }));
    await webhook(chargeCompleted({ tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents }));
    expect(fake.db.payment[0]).toMatchObject({ status: 'FAILED', refundRequired: true, failureReason: payments.UNVERIFIED_REASON });
    expect(order().status).toBe('PENDING_PAYMENT');
    expect(fake.db.adminAuditLog).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'payment.verification_mismatch', after: expect.objectContaining({ problem: 'amount mismatch' }) })]));
  });

  it('wrong currency: same amount in USD is rejected', async () => {
    const { orderId, totals } = await placeOrder();
    await payByMtn(orderId);
    provider.set('SC-8001-1', transaction({ tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents, currency: 'USD' }));
    await webhook(chargeCompleted({ tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents, currency: 'USD' }));
    expect(fake.db.payment[0]).toMatchObject({ status: 'FAILED', refundRequired: true });
    expect(order().status).toBe('PENDING_PAYMENT');
  });

  it('late webhook after the order was cancelled: kept as paid, flagged for a manual refund (no auto refund yet)', async () => {
    const { orderId, totals } = await placeOrder();
    await payByMtn(orderId);
    await orders.expireUnpaidOrders(new Date(OPEN.getTime() + 60 * 60_000)); // provider still "not found": order cancelled
    expect(order().status).toBe('CANCELLED');
    provider.set('SC-8001-1', transaction({ tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents }));
    await webhook(chargeCompleted({ tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents }));
    expect(fake.db.payment[0]).toMatchObject({ status: 'PAID', refundRequired: true });
    expect(order()).toMatchObject({ status: 'CANCELLED', refundFlaggedAt: expect.any(Date) });

    // Admin refunds in the Flutterwave dashboard, then records it here.
    await payments.markPaymentRefunded(fake.db.payment[0].id, 'Refunded in Flutterwave dashboard');
    expect(fake.db.payment[0]).toMatchObject({ status: 'REFUNDED', refundRequired: false, refundReason: 'Refunded in Flutterwave dashboard' });
  });

  it('a second successful payment for an already-paid order is never PAID twice: it is marked for refund', async () => {
    const { orderId, totals } = await placeOrder();
    await payments.payOrder(diner, orderId, { provider: 'CARD', checkout: 'hosted' });
    await payments.payOrder(diner, orderId, { provider: 'CARD', checkout: 'hosted' });
    for (const ref of ['SC-8001-1', 'SC-8001-2']) provider.set(ref, transaction({ id: ref.endsWith('1') ? 1 : 2, tx_ref: ref, status: 'successful', amount: totals.totalCents }));
    await webhook(chargeCompleted({ id: 1, tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents }));
    await webhook(chargeCompleted({ id: 2, tx_ref: 'SC-8001-2', status: 'successful', amount: totals.totalCents }));
    expect(fake.db.payment.map((p) => [p.transactionRef, p.status, p.refundRequired])).toEqual([
      ['SC-8001-1', 'PAID', false],
      ['SC-8001-2', 'FAILED', true],
    ]);
  });
});

describe('reconciliation and expiry', () => {
  it('every 5 minutes: PENDING payments older than 3 minutes are verified; newer ones are left alone', async () => {
    const { orderId, totals } = await placeOrder();
    await payByMtn(orderId);
    provider.set('SC-8001-1', transaction({ tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents }));
    expect(await payments.reconcilePendingPayments(new Date(OPEN.getTime() + 2 * 60_000))).toEqual({ checked: 0, settled: 0 });
    expect(await payments.reconcilePendingPayments(new Date(OPEN.getTime() + 4 * 60_000))).toEqual({ checked: 1, settled: 1 });
    expect(order().status).toBe('CONFIRMED');
  });

  it('the expiry job never cancels an order whose payment went through (closed the app mid-payment)', async () => {
    const { orderId, totals } = await placeOrder();
    await payByMtn(orderId);
    provider.set('SC-8001-1', transaction({ tx_ref: 'SC-8001-1', status: 'successful', amount: totals.totalCents }));
    expect(await orders.expireUnpaidOrders(new Date(OPEN.getTime() + 60 * 60_000))).toEqual([]);
    expect(order().status).toBe('CONFIRMED');
  });

  it('if Flutterwave is unreachable, the expiry job waits instead of cancelling', async () => {
    const { orderId } = await placeOrder();
    await payByMtn(orderId);
    setGatewayForTests(new FlutterwaveGateway({ baseUrl: FLW_BASE, secretKey: FLW_TEST_SECRET, webhookSecret: FLW_WEBHOOK_HASH, fetch: (async () => new Response('', { status: 502 })) as typeof fetch }));
    expect(await orders.expireUnpaidOrders(new Date(OPEN.getTime() + 60 * 60_000))).toEqual([]);
    expect(order().status).toBe('PENDING_PAYMENT');
  });
});

describe('configuration', () => {
  it('refuses to start live without keys, and flags sandbox mode for the admin ribbon', async () => {
    const { missingPaymentKeys } = await import('../../config/env.js');
    const base = { PAYMENT_GATEWAY: 'flutterwave', PAYMENT_WEBHOOK_SECRET: 'dev-only-webhook-secret-change-me' } as Parameters<typeof missingPaymentKeys>[0];
    expect(missingPaymentKeys(base)).toEqual(['PAYMENT_PUBLIC_KEY', 'PAYMENT_SECRET_KEY', 'PAYMENT_BASE_URL', 'PAYMENT_WEBHOOK_SECRET']);
    expect(missingPaymentKeys({ ...base, PAYMENT_GATEWAY: 'mock' })).toEqual([]);
    const res = await request(app).get('/api/restaurant');
    expect(res.body).toMatchObject({ cardCheckout: 'hosted', paymentTestMode: true });
  });
});
