/**
 * Go-live Part 1 (Uganda) on the website: UGX formatting from the restaurant settings, VAT on top or
 * included, Ugandan phone numbers, MTN and Airtel by default, and the dev-only tax note.
 */
import { calculateTotals, DEFAULT_PRICING, formatMoney, ORDER_NUMBER_START, formatPublicId } from '@studio-cafe/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { phoneProblem, toE164 } from '@/features/auth/auth.schema';
import { DEFAULT_COUNTRY } from '@/features/auth/countryCodes';
import { CartSummary } from '@/features/cart/components/CartSummary';
import { useCartStore } from '@/features/cart/cart.store';
import PaymentPage from '@/features/checkout/pages/PaymentPage';
import { MOCK_ORDERS_STORAGE_KEY } from '@/features/orders/services/orders.mock';
import { DEFAULT_CURRENCY_SETTINGS, taxLineLabel, useCurrencyStore } from '@/lib/currency';
import { formatCents } from '@/lib/format';

beforeEach(() => {
  useCurrencyStore.setState(DEFAULT_CURRENCY_SETTINGS);
  useCartStore.setState({ items: [], fulfillment: 'DINE_IN', pricing: DEFAULT_PRICING, syncing: false });
});
afterEach(() => useCurrencyStore.setState(DEFAULT_CURRENCY_SETTINGS));

describe('money on screen', () => {
  it('formats UGX with no decimals and thousands separators, from the restaurant currency', () => {
    expect(formatCents(28_000)).toBe('UGX 28,000');
    expect(formatCents(1_234_567)).toBe('UGX 1,234,567');
    useCurrencyStore.setState({ currency: { code: 'USD', symbol: '$', decimals: 2, locale: 'en-US' } });
    expect(formatCents(1250)).toBe('$12.50'); // a 2-decimal currency, if the settings ever change
  });

  it('labels tax "VAT (18%)" when added on top and "VAT included (18%)" when prices include it', () => {
    expect(taxLineLabel(1800, false)).toBe('VAT (18%)');
    expect(taxLineLabel(1800, true)).toBe('VAT included (18%)');
    expect(taxLineLabel(1250, false, 'Tax')).toBe('Tax (12.5%)');
  });

  it('the bag shows both tax modes with the totals from calculateTotals', () => {
    const items = [{ unitPriceCents: 28_000, quantity: 1 }, { unitPriceCents: 8_000, quantity: 1 }];
    const onTop = calculateTotals(items, 'DINE_IN', DEFAULT_PRICING);
    const { unmount } = render(<CartSummary totals={onTop} />);
    expect(screen.getByText('VAT (18%)').nextSibling?.textContent).toBe('UGX 6,480');
    expect(screen.getByTestId('cart-total').textContent).toBe('UGX 45,480');
    unmount();

    const included = calculateTotals(items, 'DINE_IN', { ...DEFAULT_PRICING, pricesIncludeTax: true });
    render(<CartSummary totals={included} />);
    expect(screen.getByText('VAT included (18%)').nextSibling?.textContent).toBe('UGX 5,492');
    expect(screen.getByTestId('cart-total').textContent).toBe(formatMoney(36_000 + 3_000)); // not added
    expect(screen.getByText(/Prices include VAT \(18%\)/)).toBeTruthy();
  });
});

describe('Ugandan phone numbers', () => {
  it('defaults to +256 and normalizes "07XX..." to "+2567XX..."', () => {
    expect(DEFAULT_COUNTRY).toMatchObject({ iso: 'UG', dialCode: '+256', example: '7XX XXX XXX' });
    expect(toE164('+256', '0772 123 456')).toBe('+256772123456');
    expect(toE164('+256', '772123456')).toBe('+256772123456');
    expect(phoneProblem('+256', '0772 123 456')).toBeNull(); // MTN
    expect(phoneProblem('+256', '0701 234 567')).toBeNull(); // Airtel
    expect(phoneProblem('+256', '0414 123 456')).toBe('Enter an MTN or Airtel mobile number, e.g. 772 123 456'); // landline
    expect(phoneProblem('+256', '12')).toBe('Enter a mobile number, e.g. 772 123 456');
    expect(phoneProblem('+1', '555 019 2834')).toBeNull(); // other countries: valid E.164
  });
});

describe('mobile money', () => {
  it('offers MTN Mobile Money and Airtel Money by default; M-Pesa is hidden unless enabled', async () => {
    const user = userEvent.setup();
    const now = new Date().toISOString();
    window.localStorage.setItem(
      MOCK_ORDERS_STORAGE_KEY,
      JSON.stringify({
        lastNumber: ORDER_NUMBER_START,
        orders: [
          {
            id: 'order-1', publicId: formatPublicId(ORDER_NUMBER_START), idempotencyKey: 'k', status: 'PENDING_PAYMENT', fulfillmentType: 'DINE_IN', tableNumber: '04',
            deliveryAddress: null, contactPhone: '+256772123456', subtotalCents: 8_000, taxCents: 1_440, serviceFeeCents: 3_000, deliveryFeeCents: 0, totalCents: 12_440,
            items: [{ id: 'l', menuItemId: 'cold-brew-tonic', name: 'Cold Brew Tonic', optionName: null, notes: '', quantity: 1, unitPriceCents: 8_000, prepTimeMin: 3, stationLabel: null }],
            payment: { id: 'p', provider: null, status: 'PENDING', amountCents: 12_440, transactionRef: null, cardBrand: null, cardLast4: null, mobileProvider: null, mobileNumberMasked: null, paidAt: null, failureReason: null, updatedAt: now },
            createdAt: now, confirmedAt: null, preparingAt: null, readyAt: null, completedAt: null, cancelledAt: null, timeline: [{ status: 'PENDING_PAYMENT', at: now }],
            customerRating: null, ratingComment: null, autoAdvance: false,
          },
        ],
      }),
    );
    render(
      <MemoryRouter initialEntries={['/payment/order-1']}>
        <Routes>
          <Route path="/payment/:orderId" element={<PaymentPage />} />
        </Routes>
      </MemoryRouter>,
    );
    await user.click(await screen.findByRole('radio', { name: /Mobile money/ }, { timeout: 4000 }));
    const networks = screen.getByRole('radiogroup', { name: /provider/i });
    expect(within(networks).getAllByRole('radio').map((r) => (r as HTMLInputElement).value)).toEqual(['MTN', 'AIRTEL']);
    expect((within(networks).getByRole('radio', { name: /MTN/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getAllByText('UGX 12,440', { exact: false }).length).toBeGreaterThan(0);
  });
});

describe('admin settings', () => {
  it('shows "Confirm the tax rate and whether prices include tax with your accountant." in development', async () => {
    expect(import.meta.env.DEV).toBe(true);
    const source = await import('@/features/admin/pages/SettingsPage?raw');
    expect(source.default).toContain('Confirm the tax rate and whether prices include tax with your accountant.');
    expect(source.default).toContain('import.meta.env.DEV &&');
  });
});
