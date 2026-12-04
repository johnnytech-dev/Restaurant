import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from '../../test/fakePrisma.js';
import { diner, dinerOwner, OPEN, orderInput } from '../../test/helpers.js';

vi.mock('../../utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('../../utils/prisma.js')>('../../utils/prisma.js');
  return { ...actual, prisma: (await import('../../test/fakePrisma.js')).fake.prisma };
});

const cart = await import('../cart/cart.service.js');
const orders = await import('../orders/orders.service.js');
const payments = await import('./payments.service.js');
const { clearSettingsCache } = await import('../settings/settings.service.js');
const { MOBILE_APPROVAL_DELAY_MS, MockGateway, signWebhook } = await import('./mockGateway.js');
const { getGateway } = await import('./gateway.js');
/** The mock "provider": tests use it to say what its verify API reports. */
const mock = () => getGateway() as InstanceType<typeof MockGateway>;
const signed = (body: Buffer) => ({ 'x-signature': signWebhook(body) });

async function placeOrder(input = orderInput()) {
  await cart.addItem(dinerOwner, { menuItemId: fake.ids.item('charred-wagyu-sando'), quantity: 1 }, 'DINE_IN');
  return orders.createOrder(dinerOwner, input, OPEN);
}

beforeEach(() => {
  fake.reset();
  fake.setClock(OPEN);
  clearSettingsCache();
});
afterEach(() => vi.useRealTimers());

describe('card', () => {
  it('a successful charge creates a PAID payment, confirms the order (trigger) and clears the bag', async () => {
    const { orderId, totals } = await placeOrder();
    const result = await payments.payOrder(diner, orderId, { provider: 'CARD', card: { token: 'tok_visa_4291_abc' } });
    expect(result.status).toBe('PAID');
    expect(fake.db.payment).toEqual([expect.objectContaining({ provider: 'CARD', status: 'PAID', amountCents: totals.totalCents, cardBrand: 'Visa', cardLast4: '4291' })]);
    expect(result.order).toMatchObject({ status: 'CONFIRMED', payment: { cardLast4: '4291' } });
    expect(fake.db.order[0].confirmedAt).toBeTruthy();
    expect((await cart.getCart(dinerOwner, 'DINE_IN')).items).toEqual([]);
  });

  it('a decline is kept as a FAILED attempt; retrying with another method adds a new row', async () => {
    const { orderId } = await placeOrder();
    expect(await payments.payOrder(diner, orderId, { provider: 'CARD', card: { token: 'tok_fail' } })).toMatchObject({ status: 'FAILED', order: { status: 'PENDING_PAYMENT' } });
    expect((await cart.getCart(dinerOwner, 'DINE_IN')).items).toHaveLength(1);
    const retry = await payments.payOrder(diner, orderId, { provider: 'PAY_AT_COUNTER' });
    expect(retry.order).toMatchObject({ status: 'CONFIRMED', payment: { provider: 'PAY_AT_COUNTER', status: 'UNPAID_AT_COUNTER' } });
    expect(fake.db.payment.map((p) => p.status)).toEqual(['FAILED', 'UNPAID_AT_COUNTER']);
    await expect(payments.payOrder(diner, orderId, { provider: 'CARD', card: { token: 'tok_visa_4242_a' } })).rejects.toMatchObject({ code: 'ALREADY_PAID' });
  });
});

describe('cash', () => {
  const delivery = () => orderInput({ fulfillmentType: 'DELIVERY', tableNumber: undefined, deliveryAddress: { line1: '1 Main St', city: 'Paris' } });

  it('pay at counter is not allowed for delivery; cash on delivery only when allow_cash_on_delivery', async () => {
    const { orderId } = await placeOrder(delivery());
    await expect(payments.payOrder(diner, orderId, { provider: 'PAY_AT_COUNTER' })).rejects.toMatchObject({ code: 'METHOD_NOT_ALLOWED' });
    await expect(payments.payOrder(diner, orderId, { provider: 'CASH_ON_DELIVERY' })).rejects.toMatchObject({ code: 'METHOD_NOT_ALLOWED' });
    fake.db.restaurantSettings[0].allowCashOnDelivery = true;
    clearSettingsCache();
    const ok = await payments.payOrder(diner, orderId, { provider: 'CASH_ON_DELIVERY' });
    expect(ok.order).toMatchObject({ status: 'CONFIRMED', payment: { provider: 'CASH_ON_DELIVERY', status: 'UNPAID_AT_COUNTER' } });
  });
});

describe('mobile money and webhooks', () => {
  it('waits for approval, then confirms', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(OPEN);
    const { orderId } = await placeOrder();
    const started = await payments.payOrder(diner, orderId, { provider: 'MOBILE_MONEY', mobile: { provider: 'MTN', phone: '+256772123456' } });
    expect(started.status).toBe('PENDING_CUSTOMER_APPROVAL');
    expect(fake.db.payment[0]).toMatchObject({ mobileProvider: 'MTN', mobileNumberMasked: '•••• 3456', status: 'PENDING' });
    expect(JSON.stringify(fake.db.payment)).not.toContain('772123456');
    await expect(payments.payOrder(diner, orderId, { provider: 'PAY_AT_COUNTER' })).rejects.toMatchObject({ code: 'PAYMENT_IN_PROGRESS' });

    vi.setSystemTime(new Date(OPEN.getTime() + MOBILE_APPROVAL_DELAY_MS));
    expect(await payments.getPaymentStatus(diner, orderId)).toMatchObject({ orderStatus: 'CONFIRMED', payment: { status: 'PAID' } });
  });

  it('webhooks are verified, logged in payment_webhook_events and processed once', async () => {
    const { orderId } = await placeOrder();
    await payments.payOrder(diner, orderId, { provider: 'MOBILE_MONEY', mobile: { provider: 'AIRTEL', phone: '+256701234567' } });
    const ref = fake.db.payment[0].transactionRef;
    expect(ref).toBe('SC-8001-1'); // "<publicId>-<attempt>"
    const body = Buffer.from(JSON.stringify({ eventId: 'evt_1', transactionRef: ref }));
    mock().simulate(ref!, { status: 'PAID' }); // the diner approved on the phone

    await expect(payments.handleWebhook(body, { 'x-signature': 'f'.repeat(64) })).rejects.toMatchObject({ status: 401 });
    expect(await payments.handleWebhook(body, signed(body))).toEqual({ duplicate: false });
    expect(await payments.handleWebhook(body, signed(body))).toEqual({ duplicate: true });

    expect(fake.db.paymentWebhookEvent).toEqual([expect.objectContaining({ provider: 'mock', eventId: 'evt_1', processedAt: expect.any(Date) })]);
    expect(fake.db.payment[0].status).toBe('PAID');
    expect(fake.db.orderStatusEvent.filter((e) => e.toStatus === 'CONFIRMED')).toHaveLength(1);
  });

  it('a payment that lands after the order expired is refunded', async () => {
    const { orderId } = await placeOrder();
    await payments.payOrder(diner, orderId, { provider: 'MOBILE_MONEY', mobile: { provider: 'AIRTEL', phone: '+256701234567' } });
    fake.db.order[0].status = 'CANCELLED';
    const body = Buffer.from(JSON.stringify({ eventId: 'evt_2', transactionRef: fake.db.payment[0].transactionRef }));
    mock().simulate(fake.db.payment[0].transactionRef!, { status: 'PAID' });
    await payments.handleWebhook(body, signed(body));
    expect(fake.db.payment[0].status).toBe('REFUNDED');
  });
});

describe('mobile money networks (Uganda)', () => {
  it('offers MTN and Airtel by default; M-Pesa only when enabled; the number must be on the chosen network', async () => {
    const { orderId } = await placeOrder();
    await expect(payments.payOrder(diner, orderId, { provider: 'MOBILE_MONEY', mobile: { provider: 'MPESA', phone: '+254712345678' } })).rejects.toMatchObject({ code: 'METHOD_NOT_ALLOWED' });
    await expect(payments.payOrder(diner, orderId, { provider: 'MOBILE_MONEY', mobile: { provider: 'MTN', phone: '+256701234567' } })).rejects.toMatchObject({ code: 'WRONG_NETWORK' }); // Airtel number
    Object.assign(fake.db.restaurantSettings[0], { enabledMobileProviders: ['MTN', 'AIRTEL', 'MPESA'] });
    clearSettingsCache();
    expect((await payments.payOrder(diner, orderId, { provider: 'MOBILE_MONEY', mobile: { provider: 'MPESA', phone: '+254712345678' } })).status).toBe('PENDING_CUSTOMER_APPROVAL');
  });
});
