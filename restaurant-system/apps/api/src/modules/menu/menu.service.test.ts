import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from '../../test/fakePrisma.js';

vi.mock('../../utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('../../utils/prisma.js')>('../../utils/prisma.js');
  return { ...actual, prisma: (await import('../../test/fakePrisma.js')).fake.prisma };
});

const menu = await import('./menu.service.js');
const { clearSettingsCache } = await import('../settings/settings.service.js');

beforeEach(() => {
  fake.reset();
  clearSettingsCache();
});

describe('menu', () => {
  it('lists active categories in order with counts of active dishes', async () => {
    expect(await menu.listCategories()).toEqual([
      { id: 'starters', name: 'Starters', itemCount: 4 },
      { id: 'mains', name: 'Mains', itemCount: 4 },
      { id: 'drinks', name: 'Drinks', itemCount: 3 },
      { id: 'dessert', name: 'Dessert', itemCount: 2 },
    ]);
  });

  it('hides inactive dishes and categories, keeps sold-out dishes', async () => {
    fake.db.menuItem.find((m) => m.name === 'Heirloom Burrata')!.isActive = false;
    fake.db.menuCategory.find((c) => c.slug === 'dessert')!.isActive = false;
    const items = await menu.listItems();
    expect(items.map((i) => i.name)).not.toContain('Heirloom Burrata');
    expect(items.some((i) => i.category === 'dessert')).toBe(false);
    expect(items.find((i) => i.name === 'Dry-Aged Ribeye 300g')).toMatchObject({ isAvailable: false, priceCents: 48_000 });
    expect((await menu.listCategories()).map((c) => c.id)).toEqual(['starters', 'mains', 'drinks']);
  });

  it('filters by category slug and rejects unknown ones', async () => {
    expect((await menu.listItems('drinks')).map((i) => i.name)).toEqual(['Cold Brew Tonic', 'Sparkling Mineral', 'Nitro Cold Brew Reserve']);
    await expect(menu.listItems('brunch')).rejects.toMatchObject({ code: 'INVALID_CATEGORY' });
  });

  it('groups options and never exposes station_label', async () => {
    const burger = await menu.getItem(fake.ids.item('smoked-wagyu-burger'));
    expect(burger.optionGroups[0]).toMatchObject({ name: 'Portion size' });
    expect(burger.optionGroups[0].options.map((o) => [o.name, o.priceDeltaCents, o.isDefault])).toEqual([
      ['Regular (200g)', 0, true],
      ['Double Patty (350g)', 8_000, false],
      ['Wagyu Truffle Edition', 12_000, false],
    ]);
    expect(JSON.stringify(burger)).not.toContain('station');
  });

  it('404s for unknown or malformed ids', async () => {
    await expect(menu.getItem('nope')).rejects.toMatchObject({ status: 404 });
    await expect(menu.getItem('00000000-0000-4000-8000-000000000000')).rejects.toMatchObject({ status: 404 });
  });

  it('reads opening hours from restaurant_settings', async () => {
    expect(await menu.getStatus(new Date('2026-11-24T12:00:00Z'))).toMatchObject({ isOpen: true, label: 'Open now · until 10:00 PM' });
    expect((await menu.getStatus(new Date('2026-11-24T22:00:00Z'))).isOpen).toBe(false);
  });

  it('toggles availability', async () => {
    const id = fake.ids.item('heirloom-burrata');
    expect(await menu.setAvailability(id, false)).toMatchObject({ id, isAvailable: false });
    await expect(menu.setAvailability('nope', false)).rejects.toMatchObject({ status: 404 });
  });
});
