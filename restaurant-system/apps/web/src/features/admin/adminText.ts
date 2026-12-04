/** Labels and date helpers shared by the admin screens. */
import type { FulfillmentType, OrderStatus, PaymentMethod, PaymentStatus } from '@studio-cafe/shared';

export const STATUS_LABEL: Record<OrderStatus, string> = {
  PENDING_PAYMENT: 'Waiting for payment',
  CONFIRMED: 'Confirmed',
  PREPARING: 'Preparing',
  READY: 'Ready',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

export const FULFILLMENT_LABEL: Record<FulfillmentType, string> = { DINE_IN: 'Dine-in', PICKUP: 'Pickup', DELIVERY: 'Delivery' };

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  CARD: 'Card',
  MOBILE_MONEY: 'Mobile money',
  PAY_AT_COUNTER: 'Pay at counter',
  CASH_ON_DELIVERY: 'Cash on delivery',
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  PENDING: 'Pending',
  PAID: 'Paid',
  FAILED: 'Failed',
  REFUNDED: 'Refunded',
  UNPAID_AT_COUNTER: 'Unpaid (counter)',
};

/** "2026-11-24" for the calendar day of `date` in the time zone. */
export function dateKey(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function addDays(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export type RangePreset = 'today' | 'yesterday' | '7d' | '30d' | 'custom';

/** The from/to days for a preset, in the restaurant's time zone. */
export function presetRange(preset: Exclude<RangePreset, 'custom'>, timeZone: string, now = new Date()): { from: string; to: string } {
  const today = dateKey(now, timeZone);
  if (preset === 'today') return { from: today, to: today };
  if (preset === 'yesterday') return { from: addDays(today, -1), to: addDays(today, -1) };
  return { from: addDays(today, preset === '7d' ? -6 : -29), to: today };
}

/** "Nov 24, 10:42" in the restaurant's time zone. */
export function shortDateTime(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(new Date(iso));
}

/** "price change on Menu item" style sentence for an audit entry. */
export function describeAudit(action: string): string {
  const map: Record<string, string> = {
    'menu_item.create': 'Added a dish',
    'menu_item.update': 'Edited a dish',
    'menu_item.price_change': 'Changed a price',
    'menu_item.archive': 'Archived a dish',
    'menu_item.restore': 'Restored a dish',
    'menu_item.delete': 'Deleted a dish',
    'menu_option.create': 'Added an option',
    'menu_option.update': 'Edited an option',
    'menu_option.delete': 'Removed an option',
    'category.create': 'Added a category',
    'category.update': 'Edited a category',
    'category.reorder': 'Reordered categories',
    'category.delete': 'Deleted a category',
    'settings.update': 'Changed restaurant settings',
    'staff.create': 'Added a staff account',
    'staff.update': 'Edited a staff account',
    'staff.role_change': 'Changed a staff role',
    'staff.deactivate': 'Deactivated a staff account',
    'staff.reactivate': 'Reactivated a staff account',
    'staff.reset_password': 'Reset a staff password',
    'order.cancel': 'Cancelled an order',
    'order.mark_paid': 'Marked an order paid',
    'order.refund_flag': 'Flagged a refund',
    'message.handled': 'Handled a message',
    'message.reopened': 'Reopened a message',
  };
  return map[action] ?? action;
}
