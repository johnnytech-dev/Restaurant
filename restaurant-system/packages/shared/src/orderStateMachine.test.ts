import { describe, expect, it } from 'vitest';
import {
  assertTransition,
  canTransition,
  getNextKitchenAction,
  getSmsStatusText,
  getStatusLabel,
  InvalidTransitionError,
  ORDER_STATUS_TRANSITIONS,
} from './orderStateMachine.js';
import { OrderStatus, type FulfillmentType } from './types.js';

const ALL = Object.values(OrderStatus);

const VALID: [OrderStatus, OrderStatus][] = [
  ['PENDING_PAYMENT', 'CONFIRMED'],
  ['PENDING_PAYMENT', 'CANCELLED'],
  ['CONFIRMED', 'PREPARING'],
  ['CONFIRMED', 'CANCELLED'],
  ['PREPARING', 'READY'],
  ['READY', 'COMPLETED'],
  ['READY', 'PREPARING'], // kitchen "Recall"
];

const isValid = (from: OrderStatus, to: OrderStatus) => VALID.some(([f, t]) => f === from && t === to);
const INVALID = ALL.flatMap((from) => ALL.map((to) => [from, to] as [OrderStatus, OrderStatus])).filter(
  ([from, to]) => !isValid(from, to),
);

describe('order state machine', () => {
  it.each(VALID)('allows %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
    expect(() => assertTransition(from, to)).not.toThrow();
  });

  it.each(INVALID)('rejects %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
    expect(() => assertTransition(from, to)).toThrow(InvalidTransitionError);
  });

  it('covers all 36 status pairs', () => {
    expect(VALID.length + INVALID.length).toBe(ALL.length * ALL.length);
  });

  it('has no way out of COMPLETED or CANCELLED, and paid work cannot be cancelled once preparing', () => {
    expect(ORDER_STATUS_TRANSITIONS.COMPLETED).toEqual([]);
    expect(ORDER_STATUS_TRANSITIONS.CANCELLED).toEqual([]);
    expect(canTransition('PREPARING', 'CANCELLED')).toBe(false);
  });

  it('says what went wrong', () => {
    expect(() => assertTransition('COMPLETED', 'PREPARING')).toThrow('Cannot move an order from COMPLETED to PREPARING');
  });
});

describe('getStatusLabel', () => {
  const cases: [OrderStatus, FulfillmentType, string][] = [
    ['CONFIRMED', 'DINE_IN', 'Order confirmed'],
    ['PREPARING', 'PICKUP', 'Preparing in the kitchen'],
    ['READY', 'DINE_IN', 'Ready for table service'],
    ['READY', 'PICKUP', 'Ready for pickup'],
    ['READY', 'DELIVERY', 'Out for delivery'],
    ['COMPLETED', 'DINE_IN', 'Served'],
    ['COMPLETED', 'PICKUP', 'Picked up'],
    ['COMPLETED', 'DELIVERY', 'Delivered'],
    ['PENDING_PAYMENT', 'DELIVERY', 'Waiting for payment'],
    ['CANCELLED', 'PICKUP', 'Cancelled'],
  ];

  it.each(cases)('%s for %s is "%s"', (status, type, label) => {
    expect(getStatusLabel(status, type)).toBe(label);
  });

  it('builds SMS text', () => {
    expect(getSmsStatusText('CONFIRMED', 'DINE_IN')).toBe('confirmed');
    expect(getSmsStatusText('READY', 'PICKUP')).toBe('ready for pickup');
    expect(getSmsStatusText('READY', 'DELIVERY')).toBe('out for delivery');
  });
});

describe('getNextKitchenAction', () => {
  it('walks CONFIRMED -> PREPARING -> READY -> COMPLETED, and every step is a valid transition', () => {
    let status: OrderStatus = 'CONFIRMED';
    const labels: string[] = [];
    for (let action = getNextKitchenAction(status, 'PICKUP'); action; action = getNextKitchenAction(status, 'PICKUP')) {
      expect(canTransition(status, action.to)).toBe(true);
      labels.push(action.label);
      status = action.to;
    }
    expect(labels).toEqual(['Accept order', 'Mark ready', 'Complete']);
    expect(status).toBe('COMPLETED');
  });

  it('delivery orders are handed to the rider', () => {
    expect(getNextKitchenAction('READY', 'DELIVERY')?.label).toBe('Handed to rider');
  });

  it('has nothing to do for unpaid or finished orders', () => {
    expect(getNextKitchenAction('PENDING_PAYMENT', 'DINE_IN')).toBeNull();
    expect(getNextKitchenAction('COMPLETED', 'DINE_IN')).toBeNull();
    expect(getNextKitchenAction('CANCELLED', 'DINE_IN')).toBeNull();
  });
});
