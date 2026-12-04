/** Plain-language descriptions of orders and payments, built only from saved order data. */
import { getStatusLabel, type OrderStatus, type OrderView, type PaymentView } from '@studio-cafe/shared';
import type { StepItem } from '@/components/ui';
import { formatTime } from '@/lib/format';

const MOBILE_SHORT: Record<string, string> = { MPESA: 'M-Pesa', MTN: 'MTN', AIRTEL: 'Airtel' };

/** "Table 04 · Dine-in", "Pickup", "Delivery to 12 Rue Cler" */
export function describeFulfillment(order: Pick<OrderView, 'fulfillmentType' | 'tableNumber' | 'deliveryAddress'>): string {
  switch (order.fulfillmentType) {
    case 'DINE_IN':
      return order.tableNumber ? `Table ${order.tableNumber} · Dine-in` : 'Dine-in';
    case 'PICKUP':
      return 'Pickup';
    case 'DELIVERY':
      return order.deliveryAddress ? `Delivery to ${order.deliveryAddress.line1}` : 'Delivery';
  }
}

/** "Visa ending in 4291", "Mobile money (MTN) ending 5521", "Pay at counter - unpaid" */
export function describePaymentMethod(payment: PaymentView | null, fulfillmentType?: OrderView['fulfillmentType']): string {
  if (!payment?.provider) return 'Not paid yet';
  switch (payment.provider) {
    case 'CARD':
      return payment.cardLast4 ? `${payment.cardBrand ?? 'Card'} ending in ${payment.cardLast4}` : 'Card';
    case 'MOBILE_MONEY': {
      const provider = payment.mobileProvider ? ` (${MOBILE_SHORT[payment.mobileProvider] ?? payment.mobileProvider})` : '';
      const last4 = payment.mobileNumberMasked?.replace(/\D/g, '').slice(-4);
      return `Mobile money${provider}${last4 ? ` ending ${last4}` : ''}`;
    }
    case 'PAY_AT_COUNTER': {
      const method = fulfillmentType === 'DELIVERY' ? 'Cash on delivery' : 'Pay at counter';
      return payment.status === 'UNPAID_AT_COUNTER' ? `${method} - unpaid` : method;
    }
    case 'CASH_ON_DELIVERY':
      return payment.status === 'UNPAID_AT_COUNTER' ? 'Cash on delivery - unpaid' : 'Cash on delivery';
  }
}

export function describePaymentStatus(payment: PaymentView | null): string {
  switch (payment?.status) {
    case 'PAID':
      return 'Paid';
    case 'PENDING':
      return payment.provider === 'MOBILE_MONEY' ? 'Waiting for approval' : 'Not paid yet';
    case 'FAILED':
      return 'Failed';
    case 'UNPAID_AT_COUNTER':
      return 'Due at the counter';
    case 'REFUNDED':
      return 'Refunded';
    default:
      return 'Not paid yet';
  }
}

const TRACKED: OrderStatus[] = ['CONFIRMED', 'PREPARING', 'READY', 'COMPLETED'];

/** When the order last reached a status, from the OrderStatusEvent timeline. */
export function reachedAt(order: Pick<OrderView, 'timeline'>, status: OrderStatus): string | null {
  return [...order.timeline].reverse().find((t) => t.status === status)?.at ?? null;
}

/** The 4 tracking steps for an order, with labels for its fulfillment type and real times. */
export function buildTrackingSteps(order: Pick<OrderView, 'status' | 'fulfillmentType' | 'timeline' | 'timeZone'>): StepItem[] {
  const current = order.status === 'COMPLETED' ? TRACKED.length : TRACKED.indexOf(order.status);
  return TRACKED.map((status, index) => {
    const at = reachedAt(order, status);
    const time = at ? formatTime(at, order.timeZone) : null;
    const state = index < current || order.status === 'COMPLETED' ? 'done' : index === current ? 'current' : 'upcoming';
    const detail =
      state === 'upcoming' || !time
        ? null
        : status === 'CONFIRMED'
          ? `Ticket received at ${time}`
          : status === 'PREPARING'
            ? `Started at ${time}`
            : time;
    return { key: status, label: getStatusLabel(status, order.fulfillmentType), detail, state };
  });
}

/** "Estimated ready in 15-20 min", or null once the order is ready, finished or unpaid. */
export function estimateText(order: Pick<OrderView, 'status' | 'estimatedReadyAt' | 'prepTimeMaxMin'>, now: Date = new Date()): string | null {
  if (order.status !== 'CONFIRMED' && order.status !== 'PREPARING') return null;
  const remaining = order.estimatedReadyAt
    ? Math.max(1, Math.ceil((new Date(order.estimatedReadyAt).getTime() - now.getTime()) / 60_000))
    : Math.max(1, order.prepTimeMaxMin);
  return `Estimated ready in ${remaining}-${remaining + 5} min`;
}
