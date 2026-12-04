/** Shared setup for the service tests (fake database: restaurant_settings in UTC, open 11:00-22:00). */
import { randomUUID } from 'node:crypto';
import type { CreateOrderInput } from '@studio-cafe/shared';

export const OPEN = new Date('2026-11-24T13:42:00Z');
export const CLOSED = new Date('2026-11-24T09:00:00Z');

export const diner = { userId: randomUUID(), role: 'CUSTOMER' as const };
export const dinerOwner = { userId: diner.userId };
export const otherDiner = { userId: randomUUID(), role: 'CUSTOMER' as const };
export const kitchenStaff = { userId: randomUUID(), role: 'KITCHEN' as const };
export const guestToken = (n = 1) => `guest_token_${String(n).padStart(20, '0')}`;

let keyCounter = 0;

export function orderInput(overrides: Partial<CreateOrderInput> = {}): CreateOrderInput {
  return {
    fulfillmentType: 'DINE_IN',
    tableNumber: '4',
    contactPhone: '+15550192834',
    idempotencyKey: `test-key-${++keyCounter}-${randomUUID()}`,
    ...overrides,
  };
}
