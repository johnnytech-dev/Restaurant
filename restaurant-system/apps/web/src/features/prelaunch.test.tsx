/** Pre-launch mode on the website: only pay at the counter is offered, and the site says so. */
import { formatPublicId, ORDER_NUMBER_START, type RestaurantInfo } from '@studio-cafe/shared';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SiteFooter } from '@/components/layout/SiteFooter';
import PaymentPage from '@/features/checkout/pages/PaymentPage';
import { MOCK_ORDERS_STORAGE_KEY } from '@/features/orders/services/orders.mock';
import { PilotBanner } from '@/features/pilot/PilotBanner';
import { restaurantApi } from '@/features/restaurant/restaurantService';

const info = {
  name: 'Studio Cafe', address: '', tableCount: 20, allowCashOnDelivery: false, deliveryAvailable: true, deliveryUntil: '22:00',
  deliveryFeeCents: 5_000, serviceFeeCents: 3_000, taxRateBps: 1800, enabledMobileProviders: ['MTN', 'AIRTEL'],
  status: { isOpen: true, opensAt: '11:00', closesAt: '22:00', timeZone: 'Africa/Kampala', label: 'Open now' }, timeZone: 'Africa/Kampala',
  deliveryEnabled: true, openingHoursText: 'Daily 11:00-22:00',
  contact: { phone: '+256709477864', whatsapp: null, email: null, mapsUrl: null, latitude: null, longitude: null },
  social: { instagram: null, facebook: null, tiktok: null },
  prelaunch: true, onlinePaymentsEnabled: false,
} as unknown as RestaurantInfo;

beforeEach(() => {
  window.localStorage.clear();
  restaurantApi.clearCache();
  vi.spyOn(restaurantApi, 'get').mockResolvedValue(info);
});
afterEach(() => vi.restoreAllMocks());

describe('pre-launch mode', () => {
  it('payment page offers only pay at the counter, with a note', async () => {
    const now = new Date().toISOString();
    window.localStorage.setItem(MOCK_ORDERS_STORAGE_KEY, JSON.stringify({ lastNumber: ORDER_NUMBER_START, orders: [{
      id: 'order-1', publicId: formatPublicId(ORDER_NUMBER_START), idempotencyKey: 'k', status: 'PENDING_PAYMENT', fulfillmentType: 'DINE_IN', tableNumber: '04',
      deliveryAddress: null, contactPhone: '+256772123456', subtotalCents: 8_000, taxCents: 1_440, serviceFeeCents: 3_000, deliveryFeeCents: 0, totalCents: 12_440,
      items: [{ id: 'l', menuItemId: 'cold-brew-tonic', name: 'Cold Brew Tonic', optionName: null, notes: '', quantity: 1, unitPriceCents: 8_000, prepTimeMin: 3, stationLabel: null }],
      payment: { id: 'p', provider: null, status: 'PENDING', amountCents: 12_440, transactionRef: null, cardBrand: null, cardLast4: null, mobileProvider: null, mobileNumberMasked: null, paidAt: null, failureReason: null, updatedAt: now },
      createdAt: now, confirmedAt: null, preparingAt: null, readyAt: null, completedAt: null, cancelledAt: null, timeline: [{ status: 'PENDING_PAYMENT', at: now }],
      customerRating: null, ratingComment: null, autoAdvance: false,
    }] }));
    render(
      <MemoryRouter initialEntries={['/payment/order-1']}>
        <Routes>
          <Route path="/payment/:orderId" element={<PaymentPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect((await screen.findByTestId('online-payments-off', {}, { timeout: 4000 })).textContent).toContain('pay at the counter');
    expect(screen.queryByRole('radio', { name: /Card/ })).toBeNull();
    expect(screen.queryByRole('radio', { name: /Mobile money/ })).toBeNull();
    expect(screen.getByRole('radio', { name: /Pay at counter/i })).toBeTruthy();
  });

  it('the site shows a pre-launch notice and the footer does not claim card or mobile money', async () => {
    render(
      <MemoryRouter>
        <PilotBanner />
        <SiteFooter info={info} />
      </MemoryRouter>,
    );
    expect((await screen.findByTestId('prelaunch-banner')).textContent).toContain('Online payment opens soon');
    expect(screen.getByTestId('footer-payments').textContent).toBe('Pay at the counter · online payment opens soon');
  });
});
