import type { FulfillmentType, OrderStatus, OrderTimelineEntry, PaymentView } from '@studio-cafe/shared';
import { describe, expect, it } from 'vitest';
import { formatDateTime, formatTime } from '@/lib/format';
import { buildTrackingSteps, describeFulfillment, describePaymentMethod, estimateText } from './orderText';

const TZ = 'America/New_York';
const timeline = (...entries: [OrderStatus, string][]): OrderTimelineEntry[] => entries.map(([status, at]) => ({ status, at }));

describe('tracking steps', () => {
  it.each<[FulfillmentType, string[]]>([
    ['DINE_IN', ['Order confirmed', 'Preparing in the kitchen', 'Ready for table service', 'Served']],
    ['PICKUP', ['Order confirmed', 'Preparing in the kitchen', 'Ready for pickup', 'Picked up']],
    ['DELIVERY', ['Order confirmed', 'Preparing in the kitchen', 'Out for delivery', 'Delivered']],
  ])('%s has exactly 4 steps with its own labels', (fulfillmentType, labels) => {
    const steps = buildTrackingSteps({ status: 'CONFIRMED', fulfillmentType, timeline: [], timeZone: TZ });
    expect(steps.map((s) => s.label)).toEqual(labels);
  });

  it('marks done / current / upcoming and uses the real event times', () => {
    const steps = buildTrackingSteps({
      status: 'PREPARING',
      fulfillmentType: 'DINE_IN',
      timeZone: TZ,
      timeline: timeline(['PENDING_PAYMENT', '2026-11-24T18:40:00Z'], ['CONFIRMED', '2026-11-24T18:42:00Z'], ['PREPARING', '2026-11-24T18:45:00Z']),
    });
    expect(steps.map((s) => s.state)).toEqual(['done', 'current', 'upcoming', 'upcoming']);
    expect(steps[0].detail).toBe('Ticket received at 13:42');
    expect(steps[1].detail).toBe('Started at 13:45');
    expect(steps[2].detail).toBeNull();
  });

  it('a completed order has every step done', () => {
    const steps = buildTrackingSteps({ status: 'COMPLETED', fulfillmentType: 'PICKUP', timeline: [], timeZone: TZ });
    expect(steps.every((s) => s.state === 'done')).toBe(true);
  });
});

describe('receipt formatting', () => {
  it('uses the restaurant locale clock in its time zone: 24-hour for en-UG, never "13:42 PM"', () => {
    expect(formatDateTime('2026-11-24T18:42:00Z', TZ)).toBe('24 Nov 2026 · 13:42');
    expect(formatTime('2026-11-24T05:07:00Z', TZ)).toBe('00:07');
    for (let hour = 0; hour < 24; hour++) {
      const text = formatTime(new Date(Date.UTC(2026, 10, 24, hour, 42)), TZ);
      expect(text).toMatch(/^([01]\d|2[0-3]):42$/);
    }
  });

  const payment = (patch: Partial<PaymentView>): PaymentView => ({
    id: 'p',
    provider: 'CARD',
    status: 'PAID',
    amountCents: 100,
    transactionRef: null,
    cardBrand: null,
    cardLast4: null,
    mobileProvider: null,
    mobileNumberMasked: null,
    paidAt: null,
    failureReason: null,
    updatedAt: '',
    ...patch,
  });

  it('describes the real payment record only', () => {
    expect(describePaymentMethod(payment({ cardBrand: 'Visa', cardLast4: '4291' }))).toBe('Visa ending in 4291');
    expect(describePaymentMethod(payment({ provider: 'MOBILE_MONEY', mobileProvider: 'MTN', mobileNumberMasked: '•••• 5521' }))).toBe('Mobile money (MTN) ending 5521');
    expect(describePaymentMethod(payment({ provider: 'PAY_AT_COUNTER', status: 'UNPAID_AT_COUNTER' }))).toBe('Pay at counter - unpaid');
    expect(describePaymentMethod(payment({ provider: 'CARD', cardLast4: null }))).toBe('Card');
    expect(describePaymentMethod(null)).toBe('Not paid yet');
  });

  it('describes fulfillment', () => {
    expect(describeFulfillment({ fulfillmentType: 'DINE_IN', tableNumber: '04', deliveryAddress: null })).toBe('Table 04 · Dine-in');
    expect(describeFulfillment({ fulfillmentType: 'DELIVERY', tableNumber: null, deliveryAddress: { line1: '12 Rue Cler', city: 'Paris' } })).toBe('Delivery to 12 Rue Cler');
  });

  it('shows an estimate range until the order is ready', () => {
    const now = new Date('2026-11-24T18:45:00Z');
    expect(estimateText({ status: 'PREPARING', estimatedReadyAt: '2026-11-24T19:00:00Z', prepTimeMaxMin: 18 }, now)).toBe('Estimated ready in 15-20 min');
    expect(estimateText({ status: 'READY', estimatedReadyAt: '2026-11-24T19:00:00Z', prepTimeMaxMin: 18 }, now)).toBeNull();
  });
});

describe('locale-driven clock', () => {
  it('a 12-hour locale (en-US) shows AM/PM, still never "13:42 PM"', async () => {
    const { useCurrencyStore, DEFAULT_CURRENCY_SETTINGS } = await import('@/lib/currency');
    useCurrencyStore.setState({ currency: { ...DEFAULT_CURRENCY_SETTINGS.currency, locale: 'en-US' } });
    try {
      expect(formatTime('2026-11-24T18:42:00Z', TZ)).toBe('1:42 PM');
      for (let hour = 0; hour < 24; hour++) expect(formatTime(new Date(Date.UTC(2026, 10, 24, hour, 42)), TZ)).toMatch(/^(1[0-2]|[1-9]):42 (AM|PM)$/);
    } finally {
      useCurrencyStore.setState(DEFAULT_CURRENCY_SETTINGS);
    }
  });
});
