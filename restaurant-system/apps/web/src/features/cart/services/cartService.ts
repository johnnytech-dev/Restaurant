/**
 * Cart API calls: the real /cart endpoints, or the in-browser mock when VITE_USE_MOCK_API is on.
 * Guests are identified by an httpOnly cookie the API sets, so requests include credentials.
 */
import type { AddCartItemInput, CartResponse, FulfillmentType } from '@studio-cafe/shared';
import { apiClient } from '@/lib/apiClient';
import { USE_MOCK_API } from '@/lib/config';
import { mockCartApi } from './cartService.mock';

export interface CartApi {
  get(fulfillment: FulfillmentType): Promise<CartResponse>;
  add(input: AddCartItemInput, fulfillment: FulfillmentType): Promise<CartResponse>;
  update(lineId: string, quantity: number, fulfillment: FulfillmentType): Promise<CartResponse>;
  remove(lineId: string, fulfillment: FulfillmentType): Promise<CartResponse>;
  merge(fulfillment: FulfillmentType): Promise<CartResponse>;
  /** Saves the diner's table (from the QR code) on the cart and a signed cookie; null clears it. */
  setTable(table: number | null): Promise<{ tableNumber: number | null }>;
}

const q = (fulfillment: FulfillmentType) => `fulfillment=${fulfillment}`;
const line = (id: string) => `/cart/items/${encodeURIComponent(id)}`;

const httpCartApi: CartApi = {
  get: (f) => apiClient.get(`/cart?${q(f)}`),
  add: (input, f) => apiClient.post(`/cart/items?${q(f)}`, input),
  update: (id, quantity, f) => apiClient.patch(`${line(id)}?${q(f)}`, { quantity }),
  remove: (id, f) => apiClient.delete(`${line(id)}?${q(f)}`),
  merge: (f) => apiClient.post(`/cart/merge?${q(f)}`),
  setTable: (table) => apiClient.put('/cart/table', { table }),
};

export const cartApi: CartApi = USE_MOCK_API ? mockCartApi : httpCartApi;
