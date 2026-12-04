/**
 * Go-live Part 2 on the website: hosted card checkout (the card form is not shown and no card data is sent),
 * the mobile money approval link, the tracking page waiting for server-side verification, the admin
 * TEST MODE ribbon and record-only refunds.
 */
import { DEFAULT_PRICING, formatPublicId, ORDER_NUMBER_START, type AdminOrderDetail, type OrderView, type RestaurantInfo } from '@studio-cafe/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useRoutes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSession } from '@/features/auth/hooks/useAuth';
import PaymentPage from '@/features/checkout/pages/PaymentPage';
import OrderTrackingPage from '@/features/orders/pages/OrderTrackingPage';
import { MOCK_ORDERS_STORAGE_KEY } from '@/features/orders/services/orders.mock';
import { paymentApi } from '@/features/orders/services/orders.service';
import { restaurantApi } from '@/features/restaurant/restaurantService';
import { routes } from '@/routes';

const redirect = vi.hoisted(() => ({ redirectTo: vi.fn() }));
vi.mock('@/lib/redirect', () => redirect);

const admin = vi.hoisted(() => ({
  overview: vi.fn(),
  stats: vi.fn(),
  attention: vi.fn(),
  audit: vi.fn(),
  ordersPage: vi.fn(),
  order: vi.fn(),
  markRefunded: vi.fn(),
}));
vi.mock('@/features/admin/services/adminApi', () => ({ adminApi: admin }));

const info = (over: Partial<RestaurantInfo> = {}): RestaurantInfo =>
  ({
    name: 'Studio Cafe', address: '', tableCount: 20, allowCashOnDelivery: false, deliveryAvailable: true, deliveryUntil: null, status: { isOpen: true },
    timeZone: 'Africa/Kampala', ...DEFAULT_PRICING, currency: { code: 'UGX', symbol: 'UGX', decimals: 0, locale: 'en-UG' }, enabledMobileProviders: ['MTN', 'AIRTEL'],
    ...over,
  }) as unknown as RestaurantInfo;

const now = new Date().toISOString();
function seedOrder(payment: Partial<OrderView['payment']> = {}) {
  const order = {
    id: 'order-1', publicId: formatPublicId(ORDER_NUMBER_START), idempotencyKey: 'k', status: 'PENDING_PAYMENT', fulfillmentType: 'DINE_IN', tableNumber: '04',
    deliveryAddress: null, contactPhone: '+256772123456', subtotalCents: 8_000, taxCents: 1_440, serviceFeeCents: 3_000, deliveryFeeCents: 0, totalCents: 12_440,
    items: [{ id: 'l', menuItemId: 'cold-brew-tonic', name: 'Cold Brew Tonic', optionName: null, notes: '', quantity: 1, unitPriceCents: 8_000, prepTimeMin: 3, stationLabel: null }],
    payment: { id: 'p', provider: null, status: 'PENDING', amountCents: 12_440, transactionRef: null, cardBrand: null, cardLast4: null, mobileProvider: null, mobileNumberMasked: null, paidAt: null, failureReason: null, updatedAt: now, ...payment },
    createdAt: now, confirmedAt: null, preparingAt: null, readyAt: null, completedAt: null, cancelledAt: null, timeline: [{ status: 'PENDING_PAYMENT', at: now }],
    customerRating: null, ratingComment: null, autoAdvance: false,
  };
  window.localStorage.setItem(MOCK_ORDERS_STORAGE_KEY, JSON.stringify({ lastNumber: ORDER_NUMBER_START, orders: [order] }));
  return order;
}

beforeEach(() => {
  vi.clearAllMocks();
  restaurantApi.clearCache?.();
});
afterEach(() => {
  vi.restoreAllMocks();
  setSession(null);
});

const renderPayment = () =>
  render(
    <MemoryRouter initialEntries={['/payment/order-1']}>
      <Routes>
        <Route path="/payment/:orderId" element={<PaymentPage />} />
      </Routes>
    </MemoryRouter>,
  );

describe('card: hosted checkout (Flutterwave)', () => {
  it('shows no card form, sends only { provider: CARD, checkout: hosted }, and goes to the provider page', async () => {
    const user = userEvent.setup();
    seedOrder();
    vi.spyOn(restaurantApi, 'get').mockResolvedValue(info({ cardCheckout: 'hosted' }));
    const pay = vi.spyOn(paymentApi, 'pay').mockResolvedValue({ status: 'REDIRECT', redirectUrl: 'https://checkout.flutterwave.com/v3/hosted/pay/flwlnk-x', failureReason: null, order: {} as OrderView });
    renderPayment();
    await user.click(await screen.findByRole('radio', { name: /Card/ }, { timeout: 4000 }));
    expect(await screen.findByTestId('hosted-card-note')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Card number' })).toBeNull();
    await user.click(screen.getByRole('button', { name: /Pay now/ }));
    await waitFor(() => expect(pay).toHaveBeenCalledWith('order-1', { provider: 'CARD', checkout: 'hosted' }));
    expect(JSON.stringify(pay.mock.calls)).not.toMatch(/number|cvc|expiry|\d{12,}/i);
    expect(redirect.redirectTo).toHaveBeenCalledWith('https://checkout.flutterwave.com/v3/hosted/pay/flwlnk-x');
  });
});

describe('mobile money', () => {
  it('shows the provider approval page link while waiting, when the provider returns one', async () => {
    const user = userEvent.setup();
    seedOrder();
    vi.spyOn(restaurantApi, 'get').mockResolvedValue(info({ cardCheckout: 'hosted' }));
    const order = { ...seedOrder(), payment: { ...seedOrder().payment, provider: 'MOBILE_MONEY', mobileProvider: 'MTN' } } as unknown as OrderView;
    vi.spyOn(paymentApi, 'pay').mockResolvedValue({ status: 'PENDING_CUSTOMER_APPROVAL', authorizationUrl: 'https://ravemodal.example/captcha/verify/ug', failureReason: null, order });
    vi.spyOn(paymentApi, 'status').mockResolvedValue({ orderStatus: 'PENDING_PAYMENT', payment: order.payment });
    renderPayment();
    await user.click(await screen.findByRole('radio', { name: /Mobile money/ }, { timeout: 4000 }));
    await user.type(screen.getByRole('textbox', { name: /Mobile money number/ }), '772123456');
    await user.click(screen.getByRole('button', { name: /Pay now/ }));
    const link = await screen.findByRole('link', { name: 'Open the approval page' });
    expect(link.getAttribute('href')).toBe('https://ravemodal.example/captcha/verify/ug');
    expect(link.getAttribute('rel')).toContain('noopener');
  });
});

describe('back from checkout', () => {
  it('the tracking page waits for the server to verify the payment instead of offering "Pay now"', async () => {
    seedOrder({ provider: 'CARD', transactionRef: 'SC-8001-1' });
    const status = vi.spyOn(paymentApi, 'status').mockResolvedValue({ orderStatus: 'PENDING_PAYMENT', payment: null });
    render(
      <MemoryRouter initialEntries={['/orders/order-1?status=successful&tx_ref=SC-8001-1&transaction_id=1']}>
        <Routes>
          <Route path="/orders/:orderId" element={<OrderTrackingPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId('confirming-payment', {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByText('Confirming your payment…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pay now' })).toBeNull();
    await waitFor(() => expect(status).toHaveBeenCalledWith('order-1'), { timeout: 5000 });
  });
});

describe('admin', () => {
  const detail: AdminOrderDetail = {
    id: 'o1', publicId: 'SC-8001', status: 'CANCELLED', fulfillmentType: 'DINE_IN', tableNumber: 4, deliveryAddress: null,
    customer: { name: null, phone: '+256772123456', email: null, isGuest: true },
    items: [{ id: 'i1', name: 'Cold Brew Tonic', optionName: null, notes: '', quantity: 1, unitPriceCents: 8_000, lineTotalCents: 8_000 }],
    totals: { subtotalCents: 8_000, taxCents: 1_440, serviceFeeCents: 3_000, deliveryFeeCents: 0, totalCents: 12_440 },
    payments: [{ id: 'p1', orderPublicId: 'SC-8001', provider: 'MOBILE_MONEY', status: 'PAID', amountCents: 12_440, transactionRef: 'SC-8001-1', cardBrand: null, cardLast4: null, mobileProvider: 'MTN', mobileNumberMasked: '•••• 3456', paidAt: now, refundRequired: true, createdAt: now }],
    timeline: [{ from: null, to: 'PENDING_PAYMENT', at: now, actor: null }],
    cancelReason: null, refundFlaggedAt: now, refundNote: 'Paid after the order was cancelled.', rating: null, ratingComment: null, createdAt: now, timeZone: 'Africa/Kampala',
    can: { cancel: false, markPaid: false, flagRefund: false },
  };

  function App({ path }: { path: string }) {
    const Routed = () => useRoutes(routes);
    return (
      <MemoryRouter initialEntries={[path]}>
        <Routed />
      </MemoryRouter>
    );
  }

  beforeEach(() => {
    setSession({ token: 't', user: { id: 'a1', fullName: 'Ada Admin', role: 'ADMIN' } });
    admin.ordersPage.mockResolvedValue({ rows: [{ id: 'o1', publicId: 'SC-8001', status: 'CANCELLED', fulfillmentType: 'DINE_IN', tableNumber: 4, customerName: null, contactPhone: '+256772123456', itemCount: 1, totalCents: 12_440, paymentStatus: 'PAID', paymentProvider: 'MOBILE_MONEY', createdAt: now }], total: 1, page: 1, pageSize: 25 });
    admin.order.mockResolvedValue(detail);
  });

  it('shows a TEST MODE ribbon when payments run on sandbox keys', async () => {
    vi.spyOn(restaurantApi, 'get').mockResolvedValue(info({ paymentTestMode: true }));
    render(<App path="/admin/orders" />);
    expect((await screen.findByTestId('test-mode-ribbon')).textContent).toMatch(/^TEST MODE/);
  });

  it('no ribbon in live mode', async () => {
    vi.spyOn(restaurantApi, 'get').mockResolvedValue(info({ paymentTestMode: false }));
    render(<App path="/admin/orders" />);
    await screen.findByRole('button', { name: '#SC-8001' });
    expect(screen.queryByTestId('test-mode-ribbon')).toBeNull();
  });

  it('a payment that needs a refund is highlighted; "Mark refunded" records it with a reason (no money moves)', async () => {
    const user = userEvent.setup();
    vi.spyOn(restaurantApi, 'get').mockResolvedValue(info());
    admin.markRefunded.mockResolvedValue({ ...detail, payments: [{ ...detail.payments[0], status: 'REFUNDED', refundRequired: false, refundReason: 'Refunded in Flutterwave' }] });
    render(<App path="/admin/orders" />);
    await user.click(await screen.findByRole('button', { name: '#SC-8001' }));
    const drawer = await screen.findByTestId('order-drawer');
    expect(await within(drawer).findByTestId('refund-required')).toBeTruthy();
    await user.click(within(drawer).getByRole('button', { name: 'Mark refunded' }));
    const dialog = await screen.findByRole('dialog', { name: /Mark a payment refunded/ });
    const confirm = within(dialog).getByRole('button', { name: 'Mark refunded' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    await user.type(within(dialog).getByLabelText('Reason (required)'), 'Refunded in Flutterwave');
    await user.click(confirm);
    await waitFor(() => expect(admin.markRefunded).toHaveBeenCalledWith('o1', 'p1', 'Refunded in Flutterwave'));
    expect(await within(drawer).findByText('Refunded: Refunded in Flutterwave')).toBeTruthy();
  });
});
