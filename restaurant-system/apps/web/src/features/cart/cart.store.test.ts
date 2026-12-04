import { DEFAULT_PRICING } from '@studio-cafe/shared';
import { calculateTotals, CATALOG, type CatalogItem } from '@studio-cafe/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { computeCartTotals, useCartStore, type AddToCartInput } from './cart.store';
import { MOCK_CART_STORAGE_KEY } from './services/cartService.mock';

const dish = (id: string) => CATALOG.find((i) => i.id === id) as CatalogItem;

function addInput(id: string, extra: Partial<AddToCartInput> = {}): AddToCartInput {
  const item = dish(id);
  const option = item.options.find((o) => o.id === extra.portionOptionId) ?? item.options.find((o) => o.isDefault);
  return {
    menuItemId: item.id,
    portionOptionId: option?.id ?? null,
    quantity: 1,
    ...extra,
    preview: {
      name: item.name,
      imageUrl: null,
      category: item.category,
      unitPriceCents: item.priceCents + (option?.priceDeltaCents ?? 0),
      portionOptionName: option?.name ?? null,
    },
  };
}

const state = () => useCartStore.getState();

beforeEach(() => {
  window.localStorage.clear();
  useCartStore.setState({ items: [], fulfillment: 'DINE_IN', pricing: DEFAULT_PRICING, syncing: false });
});

describe('cart store', () => {
  it('merges identical adds into one line; item count is the sum of quantities', async () => {
    await state().add(addInput('cold-brew-tonic'));
    await state().add(addInput('cold-brew-tonic'));
    await state().add(addInput('smoked-wagyu-burger'));

    expect(state().items).toHaveLength(2);
    const totals = computeCartTotals(state().items, 'DINE_IN');
    expect(totals.itemCount).toBe(3); // 2 coffees + 1 burger
    expect(totals.subtotalCents).toBe(2 * 8_000 + 28_000);
  });

  it('keeps the same dish with a different option or note as separate lines', async () => {
    await state().add(addInput('smoked-wagyu-burger'));
    await state().add(addInput('smoked-wagyu-burger', { portionOptionId: 'smoked-wagyu-burger--double' }));
    await state().add(addInput('smoked-wagyu-burger', { notes: 'no onions' }));
    await state().add(addInput('smoked-wagyu-burger', { notes: '  no   onions ' })); // same note, normalized

    expect(state().items.map((l) => [l.portionOptionName, l.notes, l.quantity])).toEqual([
      ['Regular (200g)', '', 1],
      ['Double Patty (350g)', '', 1],
      ['Regular (200g)', 'no onions', 2],
    ]);
  });

  it('totals match calculateTotals for every fulfillment type', async () => {
    await state().add(addInput('smoked-wagyu-burger', { portionOptionId: 'smoked-wagyu-burger--truffle', quantity: 2 }));
    await state().add(addInput('sparkling-mineral'));
    const lines = state().items.map((l) => ({ unitPriceCents: l.unitPriceCents, quantity: l.quantity }));

    for (const type of ['DINE_IN', 'PICKUP', 'DELIVERY'] as const) {
      expect(computeCartTotals(state().items, type)).toEqual(calculateTotals(lines, type, DEFAULT_PRICING));
    }
    expect(computeCartTotals(state().items, 'DINE_IN').subtotalCents).toBe(2 * (28_000 + 12_000) + 5_000);
  });

  it('shows an add immediately, then swaps in the saved line', async () => {
    const pending = state().add(addInput('heirloom-burrata'));
    expect(state().items[0]).toMatchObject({ name: 'Heirloom Burrata', quantity: 1 });
    expect(state().items[0].id.startsWith('temp-')).toBe(true);

    await pending;
    expect(state().items[0].id.startsWith('temp-')).toBe(false);
  });

  it('a reload while an add is in flight does not drop the add', async () => {
    const adding = state().add(addInput('heirloom-burrata'));
    await state().load(); // e.g. opening the Bag right after tapping add
    await adding;

    expect(state().items).toHaveLength(1);
    expect(state().items[0].id.startsWith('temp-')).toBe(false); // the saved line, not the optimistic one
  });

  it('rolls back a rejected add (sold-out dish)', async () => {
    await expect(state().add(addInput('dry-aged-ribeye'))).rejects.toMatchObject({ code: 'ITEM_UNAVAILABLE' });
    expect(state().items).toEqual([]);
  });

  it('updates quantity, and 0 removes the line', async () => {
    await state().add(addInput('sparkling-mineral'));
    const id = state().items[0].id;

    await state().updateQuantity(id, 3);
    expect(state().items[0]).toMatchObject({ quantity: 3, lineTotalCents: 15_000 });

    await state().updateQuantity(id, 0);
    expect(state().items).toEqual([]);
  });

  it('survives a refresh: the bag is persisted and the mock server keeps it too', async () => {
    await state().add(addInput('nitro-cold-brew-reserve', { quantity: 2 }));

    const persisted = JSON.parse(window.localStorage.getItem('studio-cafe.cart') ?? '{}');
    expect(persisted.state.items[0]).toMatchObject({ menuItemId: 'nitro-cold-brew-reserve', quantity: 2 });

    // Simulate a reload: empty in-memory state, then sync from the (mock) server.
    useCartStore.setState({ items: [] });
    await state().load();
    expect(state().items[0]).toMatchObject({ menuItemId: 'nitro-cold-brew-reserve', quantity: 2 });
    expect(window.localStorage.getItem(MOCK_CART_STORAGE_KEY)).toContain('nitro-cold-brew-reserve');
  });
});
