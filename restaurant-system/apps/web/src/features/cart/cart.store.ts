/**
 * THE cart. Every screen that shows cart numbers (menu cart bar, bottom-nav badge,
 * cart page, and later checkout, payment and receipt) reads from this store, and every
 * total comes from calculateTotals() in @studio-cafe/shared, the same function the API uses.
 *
 * - Optimistic: changes show immediately, then the server's answer replaces local state.
 *   If a request fails, the change is rolled back and the cart is re-synced.
 * - Persisted to localStorage, so the bag survives a refresh.
 */
import {
  buildLineKey,
  calculateTotals,
  DEFAULT_PRICING,
  normalizeNotes,
  type AddCartItemInput,
  type CartLine,
  type CartResponse,
  type CartTotals,
  type FulfillmentType,
  type PricingConfig,
} from '@studio-cafe/shared';
import { useMemo } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { ApiError } from '@/lib/apiClient';
import { useOnlineStore } from '@/lib/online';
import { cartApi } from './services/cartService';
import { track } from '@/lib/analytics';

/** What the UI already knows about the dish, used to draw the optimistic line. */
export interface CartLinePreview {
  name: string;
  imageUrl: string | null;
  category: string;
  prepTimeMin?: number;
  unitPriceCents: number;
  portionOptionName: string | null;
}

export interface AddToCartInput extends AddCartItemInput {
  preview: CartLinePreview;
}

/** A change made while offline, replayed in order when the connection returns. */
export type PendingCartOp =
  | { kind: 'add'; input: AddCartItemInput }
  | { kind: 'update'; lineId: string; quantity: number }
  | { kind: 'remove'; lineId: string };

const isNetworkError = (error: unknown) => error instanceof ApiError && error.code === 'NETWORK_ERROR';

interface CartState {
  /** Offline changes waiting to be sent (kept across refreshes). */
  pending: PendingCartOp[];
  /** Sends queued offline changes, then re-reads the cart. Called automatically on reconnect. */
  flushPending(): Promise<void>;
  items: CartLine[];
  fulfillment: FulfillmentType;
  /** True once the diner picked a fulfillment type themselves (checkout won't override it). */
  fulfillmentChosen: boolean;
  /** Tax rate and fees from restaurant_settings, as last reported by the server. */
  pricing: PricingConfig;
  /** True while a request is in flight. */
  syncing: boolean;

  setFulfillment(fulfillment: FulfillmentType, options?: { chosen?: boolean }): void;
  /** Re-reads the cart from the server (or mock). */
  load(): Promise<void>;
  add(input: AddToCartInput): Promise<void>;
  updateQuantity(lineId: string, quantity: number): Promise<void>;
  remove(lineId: string): Promise<void>;
  /** Clears the local bag (e.g. after an order is placed). Does not call the API. */
  clear(): void;
  /** After sign-in: folds the guest cart into the account's cart on the server. */
  mergeAfterLogin(): Promise<void>;
}

const TEMP_PREFIX = 'temp-';
export const isPendingLine = (line: CartLine) => line.id.startsWith(TEMP_PREFIX);

const withQuantity = (line: CartLine, quantity: number): CartLine => ({
  ...line,
  quantity,
  lineTotalCents: line.unitPriceCents * quantity,
});

// Ordering rules, so a slow response can never undo a newer change:
// - only the newest mutation's response is applied;
// - load() never runs over an in-flight mutation (that mutation's response is fresher), and
//   its result is dropped if a mutation started while it was loading.
let latestMutation = 0;
let mutationsInFlight = 0;

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => {
      async function sync(optimistic: CartLine[] | null, request: () => Promise<CartResponse>, op?: PendingCartOp) {
        const previous = get().items;
        const id = ++latestMutation;
        mutationsInFlight += 1;
        set({ syncing: true, ...(optimistic ? { items: optimistic } : {}) });
        try {
          const response = await request();
          mutationsInFlight -= 1;
          if (id === latestMutation) {
            set({ items: response.items, pricing: response.pricing, syncing: mutationsInFlight > 0 });
          }
        } catch (error) {
          mutationsInFlight -= 1;
          // Offline: keep the change on screen and send it when the connection returns.
          if (op && isNetworkError(error)) {
            set((state) => ({ pending: [...state.pending, op], syncing: mutationsInFlight > 0 }));
            return;
          }
          if (id === latestMutation) {
            set({ items: previous, syncing: mutationsInFlight > 0 });
            void get().load(); // re-sync in the background
          }
          throw error;
        }
      }

      return {
        pending: [],
        flushPending: async () => {
          while (get().pending.length) {
            const [op, ...rest] = get().pending;
            try {
              const f = get().fulfillment;
              if (op.kind === 'add') await cartApi.add(op.input, f);
              else if (op.kind === 'update') await cartApi.update(op.lineId, op.quantity, f);
              else await cartApi.remove(op.lineId, f);
            } catch (error) {
              if (isNetworkError(error)) return; // still offline: try again on the next reconnect
              // Rejected now (e.g. sold out meanwhile): drop it; the reload below shows the real cart.
            }
            set({ pending: rest });
          }
          await get().load();
        },
        items: [],
        fulfillment: 'DINE_IN',
        fulfillmentChosen: false,
        pricing: DEFAULT_PRICING,
        syncing: false,

        setFulfillment: (fulfillment, options = {}) =>
          set({ fulfillment, ...(options.chosen === false ? {} : { fulfillmentChosen: true }) }),

        load: async () => {
          if (mutationsInFlight > 0) return; // the pending mutation will bring the fresh cart
          if (get().pending.length) return; // offline changes go first (flushPending reloads after)
          const startedAfter = latestMutation;
          try {
            const response = await cartApi.get(get().fulfillment);
            if (latestMutation === startedAfter && mutationsInFlight === 0) {
              set({ items: response.items, pricing: response.pricing });
            }
          } catch {
            // Offline or server error: keep the persisted bag.
          }
        },

        add: async ({ preview, ...input }) => {
          track('add_to_cart', { item_id: input.menuItemId, quantity: input.quantity, value_cents: preview.unitPriceCents * input.quantity });
          const notes = normalizeNotes(input.notes);
          const key = buildLineKey(input.menuItemId, input.portionOptionId ?? null, notes);
          const items = get().items;
          const existing = items.find((l) => l.lineKey === key);
          const optimistic = existing
            ? items.map((l) => (l === existing ? withQuantity(l, l.quantity + input.quantity) : l))
            : [
                ...items,
                {
                  id: `${TEMP_PREFIX}${key}`,
                  lineKey: key,
                  menuItemId: input.menuItemId,
                  name: preview.name,
                  imageUrl: preview.imageUrl,
                  category: preview.category,
                  prepTimeMin: preview.prepTimeMin ?? 0,
                  portionOptionId: input.portionOptionId ?? null,
                  portionOptionName: preview.portionOptionName,
                  notes,
                  quantity: input.quantity,
                  unitPriceCents: preview.unitPriceCents,
                  lineTotalCents: preview.unitPriceCents * input.quantity,
                  isAvailable: true,
                },
              ];
          await sync(optimistic, () => cartApi.add({ ...input, notes }, get().fulfillment), { kind: 'add', input: { ...input, notes } });
        },

        updateQuantity: async (lineId, quantity) => {
          if (lineId.startsWith(TEMP_PREFIX)) return; // not saved yet
          const items = get().items;
          const optimistic =
            quantity === 0
              ? items.filter((l) => l.id !== lineId)
              : items.map((l) => (l.id === lineId ? withQuantity(l, quantity) : l));
          await sync(optimistic, () => cartApi.update(lineId, quantity, get().fulfillment), { kind: 'update', lineId, quantity });
        },

        remove: async (lineId) => {
          if (lineId.startsWith(TEMP_PREFIX)) return;
          await sync(
            get().items.filter((l) => l.id !== lineId),
            () => cartApi.remove(lineId, get().fulfillment),
            { kind: 'remove', lineId },
          );
        },

        clear: () => set({ items: [] }),

        mergeAfterLogin: async () => {
          await sync(null, () => cartApi.merge(get().fulfillment));
        },
      };
    },
    {
      name: 'studio-cafe.cart',
      storage: createJSONStorage(() => window.localStorage),
      partialize: (state) => ({
        items: state.items,
        fulfillment: state.fulfillment,
        fulfillmentChosen: state.fulfillmentChosen,
        pricing: state.pricing,
        pending: state.pending,
      }),
    },
  ),
);

/** Totals for the current bag. Sold-out lines are shown but not charged. */
export function computeCartTotals(
  items: readonly CartLine[],
  fulfillment: FulfillmentType,
  pricing: PricingConfig = DEFAULT_PRICING,
): CartTotals {
  return calculateTotals(
    items.filter((l) => l.isAvailable),
    fulfillment,
    pricing,
  );
}

/** Live totals for a fulfillment type (defaults to the one chosen in the bag). */
export function useCartTotals(fulfillment?: FulfillmentType): CartTotals {
  const items = useCartStore((s) => s.items);
  const chosen = useCartStore((s) => s.fulfillment);
  const pricing = useCartStore((s) => s.pricing);
  const type = fulfillment ?? chosen;
  return useMemo(() => computeCartTotals(items, type, pricing), [items, type, pricing]);
}

/** Sum of quantities of orderable lines: 2 coffees + 1 burger = 3. */
export function useCartItemCount(): number {
  return useCartTotals().itemCount;
}

/** Subtotal only (no tax or fees), for the menu's cart bar. */
export function useCartSubtotalCents(): number {
  return useCartTotals().subtotalCents;
}

// Back online: send the changes made while offline.
useOnlineStore.subscribe((state, previous) => {
  if (state.online && !previous.online && useCartStore.getState().pending.length) void useCartStore.getState().flushPending();
});
