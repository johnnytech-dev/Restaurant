/** Table QR codes, allergens, order again and the ratings summary. */
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from '../test/fakePrisma.js';
import { diner, dinerOwner, OPEN, orderInput, otherDiner } from '../test/helpers.js';

vi.mock('../utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('../utils/prisma.js')>('../utils/prisma.js');
  return { ...actual, prisma: (await import('../test/fakePrisma.js')).fake.prisma };
});

const { createApp } = await import('../app.js');
const cart = await import('./cart/cart.service.js');
const orders = await import('./orders/orders.service.js');
const menu = await import('./menu/menu.service.js');
const ratings = await import('./ratings/ratings.service.js');
const { clearSettingsCache } = await import('./settings/settings.service.js');
const app = createApp();
const item = (slug: string) => fake.ids.item(slug);

beforeEach(() => {
  fake.reset();
  fake.setClock(OPEN);
  clearSettingsCache();
});

describe('table QR codes (PUT /api/cart/table)', () => {
  it('saves a valid table on the cart and in a signed cookie; GET /cart returns it', async () => {
    const agent = request.agent(app);
    const res = await agent.put('/api/cart/table').send({ table: 4 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ tableNumber: 4 });
    expect(String(res.headers['set-cookie'])).toMatch(/studio_cafe_table=s%3A4\./); // signed
    expect(fake.db.cart).toEqual([expect.objectContaining({ tableNumber: 4, userId: null, guestToken: expect.any(String) })]);
    expect((await agent.get('/api/cart')).body.tableNumber).toBe(4);
  });

  it('rejects tables outside 1..table_count and non-integers', async () => {
    for (const table of [0, 21, -3]) {
      const res = await request(app).put('/api/cart/table').send({ table });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_TABLE');
    }
    expect((await request(app).put('/api/cart/table').send({ table: 2.5 })).status).toBe(400);
    expect(fake.db.cart).toEqual([]);
  });

  it('null clears the table', async () => {
    const agent = request.agent(app);
    await agent.put('/api/cart/table').send({ table: 7 });
    expect((await agent.put('/api/cart/table').send({ table: null })).body).toEqual({ tableNumber: null });
    expect(fake.db.cart[0].tableNumber).toBeNull();
    expect((await agent.get('/api/cart')).body.tableNumber).toBeNull();
  });

  it('a signed-in diner keeps the table on their own cart', async () => {
    expect(await cart.setTable(dinerOwner, 12, 20)).toBe(12);
    expect((await cart.getCart(dinerOwner, 'DINE_IN')).tableNumber).toBe(12);
  });
});

describe('allergens', () => {
  it('menu items list their allergens (via menu_item_allergens), sorted by name', async () => {
    const burger = await menu.getItem(item('smoked-wagyu-burger'));
    expect(burger.allergens).toEqual([
      { code: 'dairy', name: 'Dairy' },
      { code: 'eggs', name: 'Eggs' },
      { code: 'gluten', name: 'Gluten' },
      { code: 'mustard', name: 'Mustard' },
      { code: 'sesame', name: 'Sesame' },
    ]);
    const list = await menu.listItems('drinks');
    expect(list.every((i) => Array.isArray(i.allergens))).toBe(true);
    expect(list.find((i) => i.name === 'Cold Brew Tonic')?.allergens).toEqual([]);
  });

  it('deleting a dish removes its allergen rows (ON DELETE CASCADE)', async () => {
    const id = item('heirloom-burrata');
    expect(fake.db.menuItemAllergen.some((r) => r.menuItemId === id)).toBe(true);
    fake.db.cartItem.length = 0;
    await fake.prisma.menuItem.delete({ where: { id } });
    expect(fake.db.menuItemAllergen.some((r) => r.menuItemId === id)).toBe(false);
  });
});

describe('order again', () => {
  async function completedOrder() {
    await cart.addItem(dinerOwner, { menuItemId: item('smoked-wagyu-burger'), portionOptionId: fake.ids.option('smoked-wagyu-burger--double'), quantity: 2, notes: 'no pickles' }, 'DINE_IN');
    await cart.addItem(dinerOwner, { menuItemId: item('cold-brew-tonic'), quantity: 1 }, 'DINE_IN');
    await cart.addItem(dinerOwner, { menuItemId: item('heirloom-burrata'), quantity: 1 }, 'DINE_IN');
    const { orderId } = await orders.createOrder(dinerOwner, orderInput(), OPEN);
    Object.assign(fake.db.order[0], { status: 'COMPLETED' });
    fake.db.cartItem.length = 0; // the cart was emptied by payment
    return orderId;
  }

  it('adds the dishes at today’s prices and options, skipping sold-out ones', async () => {
    const id = await completedOrder();
    fake.db.menuItem.find((m) => m.name === 'Smoked Wagyu Burger')!.priceCents = 32_000; // price went up
    fake.db.menuItem.find((m) => m.name === 'Heirloom Burrata')!.isAvailable = false; // sold out today

    const result = await orders.reorder(diner, dinerOwner, id);
    expect(result).toEqual({ added: 3, skipped: [{ name: 'Heirloom Burrata', reason: 'sold out' }] });

    const view = await cart.getCart(dinerOwner, 'DINE_IN');
    expect(view.items.map((l) => [l.name, l.portionOptionName, l.quantity, l.unitPriceCents, l.notes])).toEqual([
      // order lines come back sorted by name (order_items has no position column)
      ['Cold Brew Tonic', 'House blend', 1, 8_000, ''],
      ['Smoked Wagyu Burger', 'Double Patty (350g)', 2, 32_000 + 8_000, 'no pickles'],
    ]);
  });

  it('skips dishes taken off the menu or whose option no longer exists', async () => {
    const id = await completedOrder();
    fake.db.menuItem.find((m) => m.name === 'Cold Brew Tonic')!.isActive = false;
    fake.db.menuItemOption.find((o) => o.name === 'Double Patty (350g)')!.name = 'Double (360g)';
    const result = await orders.reorder(diner, dinerOwner, id);
    expect(result.skipped).toEqual([
      { name: 'Cold Brew Tonic', reason: 'no longer on the menu' },
      { name: 'Smoked Wagyu Burger (Double Patty (350g))', reason: 'that option is no longer available' },
    ]);
    expect(result.added).toBe(1);
  });

  it('only the owner can reorder (others get 404), over HTTP too', async () => {
    const id = await completedOrder();
    await expect(orders.reorder(otherDiner, { userId: otherDiner.userId }, id)).rejects.toMatchObject({ status: 404 });
    expect((await request(app).post(`/api/orders/${id}/reorder`)).status).toBe(404);
  });
});

describe('ratings summary (GET /api/ratings/summary)', () => {
  function rate(n: number, rating: number, comment: string | null, fullName: string | null = null) {
    const userId = fullName ? `user-${n}` : null;
    if (fullName) fake.db.user.push({ id: userId, fullName, phone: `+25670000000${n}`, role: 'CUSTOMER', isActive: true });
    fake.db.order.push({ id: `o-${n}`, publicId: `SC-${9000 + n}`, userId, customerRating: rating, ratingComment: comment, ratedAt: new Date(Date.UTC(2026, 10, n)), createdAt: new Date(Date.UTC(2026, 10, n)) });
  }

  it('hides the average and comments below 5 ratings', async () => {
    for (let n = 1; n <= 4; n++) rate(n, 5, 'Lovely');
    expect(await ratings.getRatingsSummary()).toEqual({ average: null, count: 4, recent: [] });
  });

  it('from 5 ratings: one-decimal average, newest 4+ star comments, first names only, no phone numbers', async () => {
    rate(1, 3, 'Fine');
    rate(2, 4, 'Great burger, call me on +256 700 123 456 or ama@example.com', 'Ama Mensah');
    rate(3, 5, null, 'kofi annan');
    rate(4, 5, 'x'.repeat(300));
    rate(5, 2, 'Too slow');
    rate(6, 5, '  Best   fries  ');
    const summary = await ratings.getRatingsSummary();
    expect(summary.average).toBe(4); // (3+4+5+5+2+5)/6 = 4.0
    expect(summary.count).toBe(6);
    expect(summary.recent.map((r) => [r.rating, r.firstName])).toEqual([
      [5, 'Guest'],
      [5, 'Guest'],
      [5, 'Kofi'],
      [4, 'Ama'],
    ]);
    expect(summary.recent[0].comment).toBe('Best fries');
    expect(summary.recent[1].comment).toHaveLength(160);
    expect(summary.recent[3].comment).toBe('Great burger, call me on … or …');
    expect(JSON.stringify(summary)).not.toMatch(/Mensah|annan|\+256|@example/);

    const res = await request(app).get('/api/ratings/summary');
    expect(res.status).toBe(200);
    expect(res.body.average).toBe(4);
  });
});
