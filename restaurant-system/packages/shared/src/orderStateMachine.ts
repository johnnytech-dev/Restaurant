/**
 * Order status state machine, shared by the API (which enforces it) and the web app
 * (which uses it to decide which actions and labels to show).
 *
 *   PENDING_PAYMENT -> CONFIRMED | CANCELLED
 *   CONFIRMED       -> PREPARING | CANCELLED
 *   PREPARING       -> READY
 *   READY           -> COMPLETED | PREPARING   (PREPARING = kitchen "Recall", e.g. marked ready by mistake)
 *
 * Any other transition throws InvalidTransitionError.
 */
import type { FulfillmentType, OrderStatus } from './types.js';

export const ORDER_STATUS_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  PENDING_PAYMENT: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY'],
  READY: ['COMPLETED', 'PREPARING'],
  COMPLETED: [],
  CANCELLED: [],
};

export class InvalidTransitionError extends Error {
  constructor(
    public readonly from: OrderStatus,
    public readonly to: OrderStatus,
  ) {
    super(`Cannot move an order from ${from} to ${to}`);
    this.name = 'InvalidTransitionError';
  }
}

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_STATUS_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}

/** Statuses the kitchen works on. PENDING_PAYMENT never reaches the kitchen. */
export const KITCHEN_STATUSES: readonly OrderStatus[] = ['CONFIRMED', 'PREPARING', 'READY'];

export function isFinalStatus(status: OrderStatus): boolean {
  return status === 'COMPLETED' || status === 'CANCELLED';
}

/** The Order column that records when each status was reached. */
export const STATUS_TIMESTAMP_FIELD = {
  CONFIRMED: 'confirmedAt',
  PREPARING: 'preparingAt',
  READY: 'readyAt',
  COMPLETED: 'completedAt',
  CANCELLED: 'cancelledAt',
} as const satisfies Partial<Record<OrderStatus, string>>;

/** Diner-facing label for a status. READY and COMPLETED depend on how the order is fulfilled. */
export function getStatusLabel(status: OrderStatus, fulfillmentType: FulfillmentType): string {
  switch (status) {
    case 'PENDING_PAYMENT':
      return 'Waiting for payment';
    case 'CONFIRMED':
      return 'Order confirmed';
    case 'PREPARING':
      return 'Preparing in the kitchen';
    case 'READY':
      return fulfillmentType === 'DINE_IN'
        ? 'Ready for table service'
        : fulfillmentType === 'PICKUP'
          ? 'Ready for pickup'
          : 'Out for delivery';
    case 'COMPLETED':
      return fulfillmentType === 'DINE_IN' ? 'Served' : fulfillmentType === 'PICKUP' ? 'Picked up' : 'Delivered';
    case 'CANCELLED':
      return 'Cancelled';
  }
}

/** The kitchen's next forward step for an order, with its button label. */
export function getNextKitchenAction(
  status: OrderStatus,
  fulfillmentType: FulfillmentType,
): { to: OrderStatus; label: string } | null {
  switch (status) {
    case 'CONFIRMED':
      return { to: 'PREPARING', label: 'Accept order' };
    case 'PREPARING':
      return { to: 'READY', label: 'Mark ready' };
    case 'READY':
      // No rider app yet: the kitchen completes delivery orders when the rider collects them.
      return { to: 'COMPLETED', label: fulfillmentType === 'DELIVERY' ? 'Handed to rider' : 'Complete' };
    default:
      return null;
  }
}

/** Short text for SMS updates: "Studio Cafe: your order #SC-8001 is {text}." */
export function getSmsStatusText(status: OrderStatus, fulfillmentType: FulfillmentType): string {
  if (status === 'CONFIRMED') return 'confirmed';
  const label = getStatusLabel(status, fulfillmentType);
  return label.charAt(0).toLowerCase() + label.slice(1);
}
