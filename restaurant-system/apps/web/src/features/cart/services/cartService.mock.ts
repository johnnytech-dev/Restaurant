/**
 * In-browser mock of the /cart API. Same rules as apps/api/src/modules/cart/cart.service.ts:
 * prices from the catalog (never from the caller), identical lines merge by lineKey,
 * sold-out dishes are rejected, totals come from calculateTotals(). Persists in localStorage.
 */
import {
  buildLineKey,
  calculateTotals,
  DEFAULT_PRICING,
  MAX_LINE_QUANTITY,
  normalizeNotes,
  unitPriceCents,
  type AddCartItemInput,
  type CartLine,
  type CartResponse,
  type FulfillmentType,
} from '@studio-cafe/shared';
import { ApiError } from '@/lib/apiClient';
import { findCatalogItem } from '@/features/menu/services/menuService';

export const MOCK_CART_STORAGE_KEY = 'studio-cafe.mockCart';
export const MOCK_TABLE_STORAGE_KEY = 'studio-cafe.mockTable';
const MOCK_TABLE_COUNT = 20; // matches restaurant_settings.table_count in the mock restaurant info

function readTable(): number | null {
  const value = Number(window.localStorage.getItem(MOCK_TABLE_STORAGE_KEY));
  return Number.isInteger(value) && value > 0 ? value : null;
}
const MOCK_DELAY_MS = 200;
const delay = () => new Promise<void>((resolve) => setTimeout(resolve, MOCK_DELAY_MS));

interface StoredLine {
  id: string;
  menuItemId: string;
  portionOptionId: string | null;
  notes: string;
  quantity: number;
}

function read(): StoredLine[] {
  try {
    return JSON.parse(window.localStorage.getItem(MOCK_CART_STORAGE_KEY) ?? '[]') as StoredLine[];
  } catch {
    return [];
  }
}

function write(lines: StoredLine[]) {
  window.localStorage.setItem(MOCK_CART_STORAGE_KEY, JSON.stringify(lines));
}

function view(fulfillment: FulfillmentType): CartResponse {
  const items: CartLine[] = [];
  for (const line of read()) {
    const item = findCatalogItem(line.menuItemId);
    if (!item) continue; // dish removed from the menu
    const option = item.options.find((o) => o.id === line.portionOptionId) ?? null;
    const price = unitPriceCents(item.priceCents, option?.priceDeltaCents ?? 0);
    items.push({
      id: line.id,
      lineKey: buildLineKey(line.menuItemId, line.portionOptionId, line.notes),
      menuItemId: item.id,
      name: item.name,
      imageUrl: item.imageUrl,
      category: item.category,
      prepTimeMin: item.prepTimeMin,
      portionOptionId: option?.id ?? null,
      portionOptionName: option?.name ?? null,
      notes: line.notes,
      quantity: line.quantity,
      unitPriceCents: price,
      lineTotalCents: price * line.quantity,
      isAvailable: item.isAvailable,
    });
  }
  const totals = calculateTotals(
    items.filter((l) => l.isAvailable),
    fulfillment,
    DEFAULT_PRICING,
  );
  return { items, totals, pricing: DEFAULT_PRICING, tableNumber: readTable() };
}

const quantityLimit = () => new ApiError(400, `You can add up to ${MAX_LINE_QUANTITY} of one item.`, 'QUANTITY_LIMIT');

export const mockCartApi = {
  async get(fulfillment: FulfillmentType): Promise<CartResponse> {
    await delay();
    return view(fulfillment);
  },

  async add(input: AddCartItemInput, fulfillment: FulfillmentType): Promise<CartResponse> {
    await delay();
    const item = findCatalogItem(input.menuItemId);
    if (!item) throw new ApiError(404, "We couldn't find that dish.", 'NOT_FOUND');
    if (!item.isAvailable) throw new ApiError(409, `${item.name} is sold out right now.`, 'ITEM_UNAVAILABLE');

    const option = input.portionOptionId
      ? item.options.find((o) => o.id === input.portionOptionId)
      : item.options.find((o) => o.isDefault);
    if (input.portionOptionId && !option) {
      throw new ApiError(400, "That option isn't available for this dish.", 'INVALID_OPTION');
    }

    const notes = normalizeNotes(input.notes);
    const optionId = option?.id ?? null;
    const key = buildLineKey(item.id, optionId, notes);
    const lines = read();
    const existing = lines.find((l) => buildLineKey(l.menuItemId, l.portionOptionId, l.notes) === key);
    if (existing) {
      if (existing.quantity + input.quantity > MAX_LINE_QUANTITY) throw quantityLimit();
      existing.quantity += input.quantity;
    } else {
      lines.push({ id: crypto.randomUUID(), menuItemId: item.id, portionOptionId: optionId, notes, quantity: input.quantity });
    }
    write(lines);
    return view(fulfillment);
  },

  async update(lineId: string, quantity: number, fulfillment: FulfillmentType): Promise<CartResponse> {
    await delay();
    if (quantity > MAX_LINE_QUANTITY) throw quantityLimit();
    const lines = read();
    const line = lines.find((l) => l.id === lineId);
    if (!line) throw new ApiError(404, 'That item is no longer in your cart.', 'NOT_FOUND');
    if (quantity > line.quantity && !findCatalogItem(line.menuItemId)?.isAvailable) {
      throw new ApiError(409, 'That dish is sold out right now.', 'ITEM_UNAVAILABLE');
    }
    write(quantity === 0 ? lines.filter((l) => l.id !== lineId) : lines.map((l) => (l.id === lineId ? { ...l, quantity } : l)));
    return view(fulfillment);
  },

  async remove(lineId: string, fulfillment: FulfillmentType): Promise<CartResponse> {
    return mockCartApi.update(lineId, 0, fulfillment);
  },

  /** In mock mode there is one cart per browser, so there is nothing to merge. */
  async merge(fulfillment: FulfillmentType): Promise<CartResponse> {
    await delay();
    return view(fulfillment);
  },

  async setTable(table: number | null): Promise<{ tableNumber: number | null }> {
    await delay();
    if (table === null) {
      window.localStorage.removeItem(MOCK_TABLE_STORAGE_KEY);
      return { tableNumber: null };
    }
    if (!Number.isInteger(table) || table < 1 || table > MOCK_TABLE_COUNT) {
      throw new ApiError(400, `There is no table ${table}. Tables are numbered 1 to ${MOCK_TABLE_COUNT}.`, 'INVALID_TABLE');
    }
    window.localStorage.setItem(MOCK_TABLE_STORAGE_KEY, String(table));
    return { tableNumber: table };
  },

  /** Empties the mock cart (tests, and after an order is placed). */
  reset() {
    write([]);
  },
};
