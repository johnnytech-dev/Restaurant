import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from '../../test/fakePrisma.js';
import { diner, dinerOwner, kitchenStaff, OPEN, orderInput } from '../../test/helpers.js';

vi.mock('../../utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('../../utils/prisma.js')>('../../utils/prisma.js');
  return { ...actual, prisma: (await import('../../test/fakePrisma.js')).fake.prisma };
});

const cart = await import('../cart/cart.service.js');
const orders = await import('../orders/orders.service.js');
const payments = await import('../payments/payments.service.js');
const kitchen = await import('./kitchen.service.js');
const { clearSettingsCache } = await import('../settings/settings.service.js');

const actor = { id: kitchenStaff.userId, role: 'KITCHEN' as const };
const at = (min: number) => new Date(OPEN.getTime() + min * 60_000);

async function placeOrder(paid = true) {
  await cart.addItem(dinerOwner, { menuItemId: fake.ids.item('smoked-wagyu-burger'), quantity: 1, notes: 'medium rare' }, 'DINE_IN');
  const { orderId } = await orders.createOrder(dinerOwner, orderInput(), OPEN);
  if (paid) await payments.payOrder(diner, orderId, { provider: 'PAY_AT_COUNTER' });
  return orderId;
}

beforeEach(() => {
  fake.reset();
  fake.setClock(OPEN);
  clearSettingsCache();
});

describe('kitchen board', () => {
  it('never shows unpaid orders', async () => {
    await placeOrder(false);
    const board = await kitchen.getKitchenBoard(OPEN);
    expect([...board.new, ...board.preparing, ...board.ready]).toEqual([]);
  });

  it('shows paid orders with notes, station labels, the pay-at-counter flag and staff requests', async () => {
    const id = await placeOrder();
    await orders.callStaff(diner, id);
    const board = await kitchen.getKitchenBoard(at(1));
    expect(board.new[0]).toMatchObject({ id, tableNumber: '04', payAtCounter: true });
    expect(board.new[0].items[0]).toMatchObject({ name: 'Smoked Wagyu Burger', notes: 'medium rare', stationLabel: 'Grill', optionName: 'Regular (200g)' });
    expect(board.staffRequests).toEqual([expect.objectContaining({ orderId: id, tableNumber: '04' })]);
  });

  it('moves orders through the columns, keeps completed ones 10 minutes, averages ticket times', async () => {
    const id = await placeOrder();
    fake.setClock(at(2));
    await orders.updateOrderStatusByStaff(actor, id, 'PREPARING');
    fake.setClock(at(15));
    await orders.updateOrderStatusByStaff(actor, id, 'READY');
    fake.setClock(at(20));
    await orders.updateOrderStatusByStaff(actor, id, 'COMPLETED');

    const soon = await kitchen.getKitchenBoard(at(25));
    expect(soon.completed.map((o) => o.id)).toEqual([id]);
    expect(soon.stats).toEqual({ completedToday: 1, averageTicketMinutes: 20 });
    expect((await kitchen.getKitchenBoard(at(31))).completed).toEqual([]);
  });

  it('cannot touch unpaid orders', async () => {
    const id = await placeOrder(false);
    await expect(orders.updateOrderStatusByStaff(actor, id, 'PREPARING')).rejects.toMatchObject({ status: 404 });
  });
});
