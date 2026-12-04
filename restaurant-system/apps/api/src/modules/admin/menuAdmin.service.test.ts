import { ugxToCents } from '@studio-cafe/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from '../../test/fakePrisma.js';
import { dinerOwner, OPEN, orderInput } from '../../test/helpers.js';

vi.mock('../../utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('../../utils/prisma.js')>('../../utils/prisma.js');
  return { ...actual, prisma: (await import('../../test/fakePrisma.js')).fake.prisma };
});
const emitted: { event: string; payload: unknown }[] = [];
vi.mock('../notifications/notify.js', () => ({
  notifyMenuChanged: (payload: unknown) => emitted.push({ event: 'menu:changed', payload }),
  notifyMenuAvailability: (payload: unknown) => emitted.push({ event: 'menu:availability', payload }),
  notifyOrderStatus: () => undefined,
  notifyPaymentUpdated: () => undefined,
  notifyStaffRequest: () => undefined,
}));

const admin = await import('./menuAdmin.service.js');
const menu = await import('../menu/menu.service.js');
const cart = await import('../cart/cart.service.js');
const orders = await import('../orders/orders.service.js');
const { clearSettingsCache } = await import('../settings/settings.service.js');

const mains = () => fake.ids.item('category:mains');
const burgerId = () => fake.ids.item('smoked-wagyu-burger');

const newDish = (over: Record<string, unknown> = {}) => ({
  name: 'Rolex Deluxe',
  description: 'Chapati rolled with eggs, tomato and cabbage',
  categoryId: mains(),
  priceCents: ugxToCents(15_000),
  imageUrl: null,
  prepTimeMin: 10,
  isVegan: false,
  isGlutenFree: false,
  isAvailable: true,
  stationLabel: 'Grill',
  sortOrder: 9,
  ...over,
});

beforeEach(() => {
  fake.reset();
  fake.setClock(OPEN);
  clearSettingsCache();
  emitted.length = 0;
});

describe('dishes', () => {
  it('lists every dish with search, filters, sort and paging', async () => {
    fake.db.menuItem.find((m) => m.name === 'Olive Oil Cake')!.isActive = false;
    const all = await admin.listItems({ pageSize: 100 });
    expect(all.total).toBe(13);
    expect(all.rows[0]).toMatchObject({ categoryName: 'Starters', stationLabel: 'Kitchen' });

    expect((await admin.listItems({ search: 'WAGYU' })).rows.map((r) => r.name).sort()).toEqual(['Charred Wagyu Sando', 'Smoked Wagyu Burger']);
    expect((await admin.listItems({ status: 'sold_out' })).rows.map((r) => r.name)).toEqual(['Dry-Aged Ribeye 300g']);
    expect((await admin.listItems({ status: 'archived' })).rows.map((r) => r.name)).toEqual(['Olive Oil Cake']);
    expect((await admin.listItems({ categoryId: fake.ids.item('category:drinks') })).total).toBe(3);

    const byPrice = await admin.listItems({ sort: 'price', order: 'desc', page: 1, pageSize: 2 });
    expect(byPrice).toMatchObject({ total: 13, page: 1, pageSize: 2 });
    expect(byPrice.rows.map((r) => r.priceCents)).toEqual([ugxToCents(48_000), ugxToCents(32_000)]);
    expect((await admin.listItems({ sort: 'price', order: 'desc', page: 7, pageSize: 2 })).rows).toHaveLength(1);
  });

  it('creates a dish in integer cents; it shows on the customer menu right away', async () => {
    const created = await admin.createItem(newDish());
    expect(created).toMatchObject({ name: 'Rolex Deluxe', priceCents: 15_000, categorySlug: 'mains', isActive: true, usage: { orderItems: 0, cartItems: 0 } });
    expect(emitted).toEqual([{ event: 'menu:changed', payload: { menuItemId: created.id } }]);

    const customer = await menu.listItems('mains');
    expect(customer.find((i) => i.id === created.id)).toMatchObject({ priceCents: 15_000, categoryName: 'Mains' });
    expect(JSON.stringify(customer)).not.toContain('Grill'); // station label stays internal
  });

  it('rejects a duplicate name in the same category and an unknown category', async () => {
    await expect(admin.createItem(newDish({ name: 'Smoked Wagyu Burger' }))).rejects.toMatchObject({ status: 409, code: 'DUPLICATE_NAME' });
    await expect(admin.createItem(newDish({ categoryId: '00000000-0000-4000-8000-000000000000' }))).rejects.toMatchObject({ code: 'INVALID_CATEGORY' });
  });

  it('edits a dish in place: same id, new price for new orders, old receipts keep theirs', async () => {
    await cart.addItem(dinerOwner, { menuItemId: burgerId(), quantity: 1 }, 'DINE_IN');
    const { orderId } = await orders.createOrder(dinerOwner, orderInput(), OPEN);

    const updated = await admin.updateItem(burgerId(), { priceCents: ugxToCents(25_000), categoryId: fake.ids.item('category:starters'), name: 'Wagyu Burger' });
    expect(updated).toMatchObject({ id: burgerId(), priceCents: 25_000, categorySlug: 'starters', optionCount: 3 });
    expect(fake.db.orderItem.find((i) => i.orderId === orderId)).toMatchObject({ itemName: 'Smoked Wagyu Burger', unitPriceCents: 28_000 });
    expect((await menu.getItem(burgerId())).priceCents).toBe(25_000);
    expect((await cart.getCart(dinerOwner, 'DINE_IN')).items[0].unitPriceCents).toBe(25_000); // bag re-prices
  });

  it('sold-out toggle from the admin also sends menu:availability, and the backend refuses the dish', async () => {
    await admin.updateItem(burgerId(), { isAvailable: false });
    expect(emitted.map((e) => e.event)).toEqual(['menu:availability', 'menu:changed']);
    expect((await menu.getItem(burgerId())).isAvailable).toBe(false);
    await expect(cart.addItem(dinerOwner, { menuItemId: burgerId(), quantity: 1 }, 'DINE_IN')).rejects.toMatchObject({ code: 'ITEM_UNAVAILABLE' });
  });

  it('the kitchen sold-out toggle is what the admin list shows', async () => {
    await menu.setAvailability(burgerId(), false);
    expect((await admin.getItem(burgerId())).isAvailable).toBe(false);
  });

  it('archive hides the dish from diners and blocks ordering it; restore brings it back', async () => {
    await cart.addItem(dinerOwner, { menuItemId: burgerId(), quantity: 1 }, 'DINE_IN');
    await admin.updateItem(burgerId(), { isActive: false });
    expect((await menu.listItems()).some((i) => i.id === burgerId())).toBe(false);
    await expect(menu.getItem(burgerId())).rejects.toMatchObject({ status: 404 });
    expect((await cart.getCart(dinerOwner, 'DINE_IN')).items[0].isAvailable).toBe(false);
    await expect(orders.createOrder(dinerOwner, orderInput(), OPEN)).rejects.toMatchObject({ code: 'ITEM_UNAVAILABLE' });

    await admin.updateItem(burgerId(), { isActive: true });
    expect((await menu.getItem(burgerId())).id).toBe(burgerId());
  });

  it('permanent delete: blocked by order history or open bags, allowed for an unused dish', async () => {
    await cart.addItem(dinerOwner, { menuItemId: burgerId(), quantity: 1 }, 'DINE_IN');
    await expect(admin.deleteItem(burgerId())).rejects.toMatchObject({ status: 409, code: 'IN_CARTS' });
    await orders.createOrder(dinerOwner, orderInput(), OPEN);
    await expect(admin.deleteItem(burgerId())).rejects.toMatchObject({ code: 'IN_ORDER_HISTORY', details: { orderItems: 1 } });
    expect(fake.db.orderItem).toHaveLength(1);

    const unused = await admin.createItem(newDish());
    await admin.createOption(unused.id, { groupName: 'Size', name: 'Large', priceDeltaCents: 0, isDefault: true, sortOrder: 0 });
    await admin.deleteItem(unused.id);
    expect(fake.db.menuItem.some((m) => m.id === unused.id)).toBe(false);
    expect(fake.db.menuItemOption.some((o) => o.menuItemId === unused.id)).toBe(false);
  });
});

describe('options', () => {
  it('adds groups and options; keeps exactly one default per group', async () => {
    const id = (await admin.createItem(newDish())).id;
    let item = await admin.createOption(id, { groupName: 'Portion', name: 'Regular', priceDeltaCents: 0, isDefault: false, sortOrder: 0 });
    expect(item.options).toEqual([expect.objectContaining({ name: 'Regular', isDefault: true })]); // first in a group becomes default

    item = await admin.createOption(id, { groupName: 'Portion', name: 'Double', priceDeltaCents: ugxToCents(6_000), isDefault: true, sortOrder: 1 });
    expect(item.options.map((o) => [o.name, o.priceDeltaCents, o.isDefault])).toEqual([
      ['Regular', 0, false],
      ['Double', 6_000, true],
    ]);

    const regular = item.options.find((o) => o.name === 'Regular')!;
    item = await admin.updateOption(id, regular.id, { isDefault: true, name: 'Regular (200g)' });
    expect(item.options.filter((o) => o.isDefault).map((o) => o.name)).toEqual(['Regular (200g)']);

    await expect(admin.updateOption(id, regular.id, { isDefault: false })).rejects.toMatchObject({ code: 'DEFAULT_REQUIRED' });
    await expect(admin.createOption(id, { groupName: 'Portion', name: 'Double', priceDeltaCents: 0, isDefault: false, sortOrder: 2 })).rejects.toMatchObject({ code: 'DUPLICATE_OPTION' });
  });

  it('deleting the default promotes the next option; options of another dish are refused', async () => {
    const burger = await admin.getItem(burgerId());
    const regular = burger.options.find((o) => o.isDefault)!;
    const after = await admin.deleteOption(burgerId(), regular.id);
    expect(after.options.filter((o) => o.isDefault)).toHaveLength(1);

    const tonicOption = fake.ids.option('cold-brew-tonic--ethiopian');
    await expect(admin.updateOption(burgerId(), tonicOption, { name: 'Hijack' })).rejects.toMatchObject({ status: 404 });
    await expect(admin.deleteOption(burgerId(), tonicOption)).rejects.toMatchObject({ status: 404 });
  });

  it('the customer price is base + option delta from the database', async () => {
    const burger = await admin.getItem(burgerId());
    const double = burger.options.find((o) => o.name === 'Double Patty (350g)')!;
    await admin.updateOption(burgerId(), double.id, { priceDeltaCents: ugxToCents(7_000) });
    const { cart: view } = await cart.addItem(dinerOwner, { menuItemId: burgerId(), portionOptionId: double.id, quantity: 1 }, 'DINE_IN');
    expect(view.items[0].unitPriceCents).toBe(28_000 + 7_000);
  });
});

describe('categories', () => {
  it('creates, renames, reorders and deactivates; counts dishes', async () => {
    const created = await admin.createCategory({ name: 'Hot Drinks', slug: 'hot-drinks', sortOrder: 5, isActive: true });
    expect(created).toMatchObject({ slug: 'hot-drinks', itemCount: 0, activeItemCount: 0 });
    await admin.createItem(newDish({ categoryId: created.id, name: 'Masala Chai' }));

    const renamed = await admin.updateCategory(created.id, { name: 'Hot drinks & tea', slug: 'hot-drinks-tea', sortOrder: 0 });
    expect(renamed).toMatchObject({ name: 'Hot drinks & tea', itemCount: 1 });
    expect((await menu.listCategories())[0]).toMatchObject({ id: 'hot-drinks-tea', itemCount: 1 });

    await admin.updateCategory(created.id, { isActive: false });
    expect((await menu.listCategories()).some((c) => c.id === 'hot-drinks-tea')).toBe(false);
    expect((await menu.listItems()).some((i) => i.name === 'Masala Chai')).toBe(false);
    expect((await admin.listCategories('tea')).map((c) => c.name)).toEqual(['Hot drinks & tea']);
  });

  it('rejects duplicate names and slugs, and never deletes a category with dishes', async () => {
    await expect(admin.createCategory({ name: 'Mains', slug: 'mains-2', sortOrder: 0, isActive: true })).rejects.toMatchObject({ code: 'DUPLICATE_NAME' });
    await expect(admin.createCategory({ name: 'Mains 2', slug: 'mains', sortOrder: 0, isActive: true })).rejects.toMatchObject({ code: 'DUPLICATE_SLUG' });
    await expect(admin.deleteCategory(mains())).rejects.toMatchObject({ status: 409, code: 'CATEGORY_IN_USE', details: { itemCount: 4 } });

    const empty = await admin.createCategory({ name: 'Brunch', slug: 'brunch', sortOrder: 9, isActive: true });
    await admin.deleteCategory(empty.id);
    expect(fake.db.menuCategory.some((c) => c.id === empty.id)).toBe(false);
  });

  it('a dish in a deactivated category cannot be ordered even if it is still in a bag', async () => {
    await cart.addItem(dinerOwner, { menuItemId: burgerId(), quantity: 1 }, 'DINE_IN');
    await admin.updateCategory(mains(), { isActive: false });
    await expect(orders.createOrder(dinerOwner, orderInput(), OPEN)).rejects.toMatchObject({ code: 'ITEM_UNAVAILABLE' });
  });
});
