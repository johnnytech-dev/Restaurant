import { calculateTotals } from '@studio-cafe/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from '../../test/fakePrisma.js';
import { guestToken } from '../../test/helpers.js';

vi.mock('../../utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('../../utils/prisma.js')>('../../utils/prisma.js');
  return { ...actual, prisma: (await import('../../test/fakePrisma.js')).fake.prisma };
});

const cart = await import('./cart.service.js');
const { clearSettingsCache } = await import('../settings/settings.service.js');

const user = { userId: '11111111-1111-4111-8111-111111111111' };
const item = (slug: string) => fake.ids.item(slug);

beforeEach(() => {
  fake.reset();
  clearSettingsCache();
});

describe('addItem', () => {
  it('prices from the database, using the default option, and reports the pricing used', async () => {
    const { cart: view } = await cart.addItem(user, { menuItemId: item('smoked-wagyu-burger'), quantity: 1 }, 'DINE_IN');
    expect(view.items[0]).toMatchObject({ portionOptionName: 'Regular (200g)', unitPriceCents: 28_000, category: 'mains', prepTimeMin: 18 });
    expect(view.pricing).toEqual({ taxRateBps: 1800, serviceFeeCents: 3_000, deliveryFeeCents: 5_000, pricesIncludeTax: false });
  });

  it('adds the option price delta and ignores client prices', async () => {
    const input = { menuItemId: item('smoked-wagyu-burger'), portionOptionId: fake.ids.option('smoked-wagyu-burger--double'), quantity: 2, unitPriceCents: 1 } as never;
    const { cart: view } = await cart.addItem(user, input, 'DINE_IN');
    expect(view.items[0]).toMatchObject({ unitPriceCents: 36_000, lineTotalCents: 72_000 });
  });

  it('merges identical lines (uq_cart_items_line); different notes or options are separate', async () => {
    await cart.addItem(user, { menuItemId: item('cold-brew-tonic'), quantity: 1, notes: 'extra ice' }, 'DINE_IN');
    await cart.addItem(user, { menuItemId: item('cold-brew-tonic'), quantity: 2, notes: '  extra   ice ' }, 'DINE_IN');
    await cart.addItem(user, { menuItemId: item('cold-brew-tonic'), quantity: 1 }, 'DINE_IN');
    const { cart: view } = await cart.addItem(user, { menuItemId: item('cold-brew-tonic'), portionOptionId: fake.ids.option('cold-brew-tonic--ethiopian'), quantity: 1 }, 'DINE_IN');
    expect(view.items.map((l) => [l.notes, l.portionOptionName, l.quantity])).toEqual([
      ['extra ice', 'House blend', 3],
      ['', 'House blend', 1],
      ['', 'Single Origin Ethiopian', 1],
    ]);
    expect(fake.db.cartItem.find((r) => r.notes === null)).toBeTruthy(); // empty notes stored as NULL
  });

  it.each([
    ['sold out', 'dry-aged-ribeye', 'ITEM_UNAVAILABLE'],
    ['unknown', null, 'NOT_FOUND'],
  ])('rejects a %s dish', async (_n, slug, code) => {
    const id = slug ? item(slug) : '00000000-0000-4000-8000-000000000000';
    await expect(cart.addItem(user, { menuItemId: id, quantity: 1 }, 'DINE_IN')).rejects.toMatchObject({ code });
  });

  it('rejects an option from another dish and more than 20 of a line', async () => {
    await expect(
      cart.addItem(user, { menuItemId: item('sparkling-mineral'), portionOptionId: fake.ids.option('smoked-wagyu-burger--double'), quantity: 1 }, 'DINE_IN'),
    ).rejects.toMatchObject({ code: 'INVALID_OPTION' });
    await cart.addItem(user, { menuItemId: item('sparkling-mineral'), quantity: 15 }, 'DINE_IN');
    await expect(cart.addItem(user, { menuItemId: item('sparkling-mineral'), quantity: 6 }, 'DINE_IN')).rejects.toMatchObject({ code: 'QUANTITY_LIMIT' });
  });
});

describe('totals and ownership', () => {
  it('uses restaurant_settings for tax and fees, and leaves out dishes that sold out', async () => {
    Object.assign(fake.db.restaurantSettings[0], { taxRateBps: 1000, serviceFeeCents: 2_500, deliveryFeeCents: 4_500 });
    clearSettingsCache();
    await cart.addItem(user, { menuItemId: item('charred-wagyu-sando'), quantity: 1 }, 'DINE_IN');
    await cart.addItem(user, { menuItemId: item('cold-brew-tonic'), quantity: 2 }, 'DINE_IN');
    fake.db.menuItem.find((m) => m.name === 'Charred Wagyu Sando')!.isAvailable = false;

    const view = await cart.getCart(user, 'DELIVERY');
    expect(view.totals).toEqual(calculateTotals([{ unitPriceCents: 8_000, quantity: 2 }], 'DELIVERY', { taxRateBps: 1000, serviceFeeCents: 2_500, deliveryFeeCents: 4_500 }));
  });

  it('guest carts are keyed by guest_token; one guest cannot see another’s', async () => {
    await cart.addItem({ guestToken: guestToken(1) }, { menuItemId: item('sparkling-mineral'), quantity: 1 }, 'DINE_IN');
    expect((await cart.getCart({ guestToken: guestToken(1) }, 'DINE_IN')).items).toHaveLength(1);
    expect((await cart.getCart({ guestToken: guestToken(2) }, 'DINE_IN')).items).toEqual([]);
    expect(fake.db.cart[0]).toMatchObject({ userId: null, guestToken: guestToken(1) });
  });

  it("can't change another cart's lines", async () => {
    const { cart: view } = await cart.addItem(user, { menuItemId: item('sparkling-mineral'), quantity: 1 }, 'DINE_IN');
    await expect(cart.removeItem({ guestToken: guestToken(9) }, view.items[0].id, 'DINE_IN')).rejects.toMatchObject({ status: 404 });
    expect((await cart.updateQuantity(user, view.items[0].id, 0, 'DINE_IN')).items).toEqual([]);
  });

  it('merges a guest cart into the user cart on sign-in', async () => {
    await cart.addItem(user, { menuItemId: item('cold-brew-tonic'), quantity: 1 }, 'DINE_IN');
    await cart.addItem({ guestToken: guestToken(3) }, { menuItemId: item('cold-brew-tonic'), quantity: 2 }, 'DINE_IN');
    await cart.addItem({ guestToken: guestToken(3) }, { menuItemId: item('heirloom-burrata'), quantity: 1 }, 'DINE_IN');
    const merged = await cart.mergeGuestCart(user.userId, guestToken(3), 'DINE_IN');
    expect(merged.items.map((l) => [l.name, l.quantity])).toEqual([
      ['Cold Brew Tonic', 3],
      ['Heirloom Burrata', 1],
    ]);
    expect(fake.db.cart.some((c) => c.guestToken === guestToken(3))).toBe(false);
  });
});
