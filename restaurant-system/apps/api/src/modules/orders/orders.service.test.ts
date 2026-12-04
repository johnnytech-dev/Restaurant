import { calculateTotals } from '@studio-cafe/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from '../../test/fakePrisma.js';
import { CLOSED, diner, dinerOwner, guestToken, kitchenStaff, OPEN, orderInput, otherDiner } from '../../test/helpers.js';

vi.mock('../../utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('../../utils/prisma.js')>('../../utils/prisma.js');
  return { ...actual, prisma: (await import('../../test/fakePrisma.js')).fake.prisma };
});

const cart = await import('../cart/cart.service.js');
const orders = await import('./orders.service.js');
const { clearSettingsCache } = await import('../settings/settings.service.js');

const item = (slug: string) => fake.ids.item(slug);

beforeEach(() => {
  fake.reset();
  fake.setClock(OPEN);
  clearSettingsCache();
});

async function fillBag(owner: Parameters<typeof cart.addItem>[0] = dinerOwner) {
  await cart.addItem(owner, { menuItemId: item('smoked-wagyu-burger'), portionOptionId: fake.ids.option('smoked-wagyu-burger--double'), quantity: 2, notes: 'no pickles' }, 'DINE_IN');
  return cart.addItem(owner, { menuItemId: item('cold-brew-tonic'), quantity: 1 }, 'DINE_IN');
}

describe('createOrder', () => {
  it('creates the order and its item snapshot with server totals; the DB numbers it and logs PENDING_PAYMENT', async () => {
    await fillBag();
    const result = await orders.createOrder(dinerOwner, orderInput(), OPEN);
    const expected = calculateTotals([{ unitPriceCents: 36_000, quantity: 2 }, { unitPriceCents: 8_000, quantity: 1 }], 'DINE_IN');
    expect(result).toMatchObject({ created: true, publicId: 'SC-8001', totals: { itemCount: 3, totalCents: expected.totalCents, serviceFeeCents: 3_000 } });

    const row = fake.db.order[0];
    expect(row).toMatchObject({ tableNumber: 4, status: 'PENDING_PAYMENT', userId: diner.userId, guestToken: null });
    expect(row.paymentExpiresAt.getTime() - OPEN.getTime()).toBe(15 * 60_000);
    expect(fake.db.orderItem.map((i) => [i.itemName, i.optionName, i.quantity, i.lineTotalCents, i.notes, i.stationLabel])).toEqual([
      ['Smoked Wagyu Burger', 'Double Patty (350g)', 2, 72_000, 'no pickles', 'Grill'],
      ['Cold Brew Tonic', 'House blend', 1, 8_000, null, 'Bar'],
    ]);
    expect(fake.db.orderStatusEvent).toEqual([expect.objectContaining({ fromStatus: null, toStatus: 'PENDING_PAYMENT', actorUserId: diner.userId })]);
    expect(fake.db.payment).toEqual([]); // payments are created when the diner pays
    const view = await orders.getOrder(diner, result.publicId);
    expect(view).toMatchObject({ tableNumber: '04', taxRateBps: 1800, timeline: [{ status: 'PENDING_PAYMENT' }] });
    expect(JSON.stringify(view)).not.toContain('station');
  });

  it('keeps the bag until payment, and an idempotent retry returns the same order', async () => {
    await fillBag();
    const input = orderInput();
    const first = await orders.createOrder(dinerOwner, input, OPEN);
    expect((await cart.getCart(dinerOwner, 'DINE_IN')).items).toHaveLength(2);
    expect(await orders.createOrder(dinerOwner, input, OPEN)).toEqual({ ...first, created: false });
    expect(fake.db.order).toHaveLength(1);
    await expect(orders.createOrder({ guestToken: guestToken(5) }, input, OPEN)).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('stores delivery addresses in columns and saves them to user_addresses on request', async () => {
    await fillBag();
    fake.db.user.push({ id: diner.userId, phone: '+15550192834', role: 'CUSTOMER', isActive: true });
    const address = { line1: '12 Rue Cler', line2: 'Apt 3', city: 'Paris', notes: 'Gate 2' };
    const { orderId } = await orders.createOrder(dinerOwner, orderInput({ fulfillmentType: 'DELIVERY', tableNumber: undefined, deliveryAddress: address, saveAddress: true }), OPEN);
    expect(fake.db.order[0]).toMatchObject({ deliveryLine1: '12 Rue Cler', deliveryLine2: 'Apt 3', deliveryCity: 'Paris', deliveryNotes: 'Gate 2', serviceFeeCents: 0, deliveryFeeCents: 5_000 });
    expect(fake.db.userAddress).toEqual([expect.objectContaining({ userId: diner.userId, line1: '12 Rue Cler', isDefault: true })]);
    expect((await orders.getOrder(diner, orderId)).deliveryAddress).toEqual(address);
  });

  it.each([
    ['closed', () => orders.createOrder(dinerOwner, orderInput(), CLOSED), 'RESTAURANT_CLOSED'],
    ['table 0', () => orders.createOrder(dinerOwner, orderInput({ tableNumber: '0' }), OPEN), 'INVALID_TABLE'],
    ['table above table_count', () => orders.createOrder(dinerOwner, orderInput({ tableNumber: '21' }), OPEN), 'INVALID_TABLE'],
  ])('rejects: %s', async (_n, run, code) => {
    await fillBag();
    await expect(run()).rejects.toMatchObject({ code });
    expect(fake.db.order).toHaveLength(0);
  });

  it('rejects delivery when delivery_enabled is off, an empty bag, a sold-out dish and a changed price', async () => {
    fake.db.restaurantSettings[0].deliveryEnabled = false;
    clearSettingsCache();
    await expect(orders.createOrder(dinerOwner, orderInput(), OPEN)).rejects.toMatchObject({ code: 'EMPTY_CART' });
    await fillBag();
    await expect(
      orders.createOrder(dinerOwner, orderInput({ fulfillmentType: 'DELIVERY', tableNumber: undefined, deliveryAddress: { line1: '1 Main St', city: 'Paris' } }), OPEN),
    ).rejects.toMatchObject({ code: 'DELIVERY_UNAVAILABLE' });

    fake.db.menuItem.find((m) => m.name === 'Cold Brew Tonic')!.priceCents = 8_500;
    await expect(orders.createOrder(dinerOwner, orderInput(), OPEN)).rejects.toMatchObject({ code: 'PRICE_CHANGED' });
    fake.db.menuItem.find((m) => m.name === 'Cold Brew Tonic')!.isAvailable = false;
    await expect(orders.createOrder(dinerOwner, orderInput(), OPEN)).rejects.toMatchObject({ code: 'ITEM_UNAVAILABLE', details: { itemId: item('cold-brew-tonic') } });
  });

  it('guests order dine-in only, and only they can see their orders', async () => {
    const guest = { guestToken: guestToken(1) };
    await cart.addItem(guest, { menuItemId: item('sparkling-mineral'), quantity: 1 }, 'DINE_IN');
    await expect(orders.createOrder(guest, orderInput({ fulfillmentType: 'PICKUP', tableNumber: undefined }), OPEN)).rejects.toMatchObject({ code: 'SIGN_IN_REQUIRED' });
    const { orderId } = await orders.createOrder(guest, orderInput(), OPEN);
    expect(fake.db.order[0]).toMatchObject({ guestToken: guestToken(1), userId: null });
    expect((await orders.listOrders({ guestToken: guestToken(1) })).map((o) => o.id)).toEqual([orderId]);
    await expect(orders.getOrder({ guestToken: guestToken(2) }, orderId)).rejects.toMatchObject({ status: 404 });
    await expect(orders.getOrder(otherDiner, orderId)).rejects.toMatchObject({ status: 404 });
    expect((await orders.getOrder(kitchenStaff, orderId)).id).toBe(orderId);
  });
});

describe('status, cancel, rating, staff requests, expiry', () => {
  async function paidOrder() {
    await fillBag();
    const { orderId } = await orders.createOrder(dinerOwner, orderInput(), OPEN);
    fake.db.order[0].status = 'CONFIRMED'; // as if paid
    return orderId;
  }

  it('staff changes go through the status trigger, which stamps times and logs the actor', async () => {
    const id = await paidOrder();
    const actor = { id: kitchenStaff.userId, role: 'KITCHEN' as const };
    await orders.updateOrderStatusByStaff(actor, id, 'PREPARING');
    await orders.updateOrderStatusByStaff(actor, id, 'READY');
    const recalled = await orders.updateOrderStatusByStaff(actor, id, 'PREPARING');
    expect(recalled).toMatchObject({ status: 'PREPARING', readyAt: null });
    expect(fake.db.orderStatusEvent.slice(1).map((e) => [e.fromStatus, e.toStatus, e.actorUserId])).toEqual([
      ['CONFIRMED', 'PREPARING', kitchenStaff.userId],
      ['PREPARING', 'READY', kitchenStaff.userId],
      ['READY', 'PREPARING', kitchenStaff.userId],
    ]);
    await expect(orders.updateOrderStatusByStaff(actor, id, 'COMPLETED')).rejects.toMatchObject({ code: 'INVALID_STATUS_TRANSITION' });
    await expect(orders.updateOrderStatusByStaff({ id: 'r', role: 'RIDER' }, id, 'READY')).rejects.toMatchObject({ status: 403 });
  });

  it('diners can cancel until the kitchen starts', async () => {
    const id = await paidOrder();
    expect((await orders.cancelOrder(diner, id)).status).toBe('CANCELLED');
    expect(fake.db.order[0].cancelledAt).toBeTruthy();
  });

  it('a completed order can be rated once, by its owner', async () => {
    const id = await paidOrder();
    await expect(orders.rateOrder(diner, id, { rating: 5 })).rejects.toMatchObject({ code: 'NOT_COMPLETED' });
    fake.db.order[0].status = 'COMPLETED';
    expect(await orders.rateOrder(diner, id, { rating: 4, comment: ' Lovely ' })).toMatchObject({ customerRating: 4, ratingComment: 'Lovely' });
    expect(fake.db.order[0].ratedAt).toBeInstanceOf(Date);
    await expect(orders.rateOrder(diner, id, { rating: 5 })).rejects.toMatchObject({ code: 'ALREADY_RATED' });
  });

  it('call for staff writes one open staff_requests row', async () => {
    const id = await paidOrder();
    await orders.callStaff(diner, id);
    await orders.callStaff(diner, id);
    expect(fake.db.staffRequest).toEqual([expect.objectContaining({ orderId: id, tableNumber: 4, resolvedAt: null })]);
    await orders.resolveStaffRequest(kitchenStaff.userId, fake.db.staffRequest[0].id);
    expect(fake.db.staffRequest[0]).toMatchObject({ resolvedBy: kitchenStaff.userId });
  });

  it('cancels orders whose payment_expires_at has passed', async () => {
    await fillBag();
    const { publicId } = await orders.createOrder(dinerOwner, orderInput(), OPEN);
    expect(await orders.expireUnpaidOrders(new Date(OPEN.getTime() + 14 * 60_000))).toEqual([]);
    expect(await orders.expireUnpaidOrders(new Date(OPEN.getTime() + 16 * 60_000))).toEqual([publicId]);
    expect(fake.db.order[0].status).toBe('CANCELLED');
  });
});
