import { DEFAULT_PRICING } from '@studio-cafe/shared';
/**
 * Checkout -> Payment -> Tracking -> Kitchen -> Receipt against the in-browser mocks.
 * Same numbers on every screen, real formatted times, nothing reaches the kitchen before payment.
 */
import { CATALOG, type CatalogItem } from '@studio-cafe/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setSession } from '@/features/auth/hooks/useAuth';
import { computeCartTotals, useCartStore, type AddToCartInput } from '@/features/cart/cart.store';
import KitchenQueuePage from '@/features/kitchen/pages/KitchenQueuePage';
import OrderTrackingPage from '@/features/orders/pages/OrderTrackingPage';
import ReceiptPage from '@/features/orders/pages/ReceiptPage';
import { mockOrdersApi } from '@/features/orders/services/orders.mock';
import { formatCents } from '@/lib/format';
import CheckoutPage from './pages/CheckoutPage';
import PaymentPage from './pages/PaymentPage';

const SLOW = { timeout: 4000 };

function addInput(id: string, extra: Partial<AddToCartInput> = {}): AddToCartInput {
  const item = CATALOG.find((i) => i.id === id) as CatalogItem;
  const option = item.options.find((o) => o.isDefault);
  return {
    menuItemId: item.id,
    portionOptionId: option?.id ?? null,
    quantity: 1,
    ...extra,
    preview: { name: item.name, imageUrl: null, category: item.category, unitPriceCents: item.priceCents + (option?.priceDeltaCents ?? 0), portionOptionName: option?.name ?? null },
  };
}

async function fillBag() {
  await useCartStore.getState().add(addInput('cold-brew-tonic', { quantity: 2, notes: 'no ice' }));
  await useCartStore.getState().add(addInput('truffle-ricotta-bruschetta'));
  const { items, pricing } = useCartStore.getState();
  return computeCartTotals(items, 'DINE_IN', pricing);
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/cart" element={<p>Bag screen</p>} />
        <Route path="/login" element={<p>Login screen</p>} />
        <Route path="/menu" element={<p>Menu screen</p>} />
        <Route path="/checkout" element={<CheckoutPage />} />
        <Route path="/payment/:orderId" element={<PaymentPage />} />
        <Route path="/orders/:orderId" element={<OrderTrackingPage />} />
        <Route path="/orders/:orderId/receipt" element={<ReceiptPage />} />
        <Route path="/kitchen" element={<KitchenQueuePage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const customer = { token: 'mock-token', user: { id: 'u1', fullName: 'Ama Mensah', role: 'CUSTOMER' as const, phone: '+15550192834' } };

async function payByCard(user: ReturnType<typeof userEvent.setup>, number: string) {
  await user.click(await screen.findByRole('radio', { name: /^Card/ }, SLOW));
  await user.type(screen.getByRole('textbox', { name: 'Card number' }), number);
  await user.type(screen.getByRole('textbox', { name: 'Expiry (MM/YY)' }), '1230');
  await user.type(screen.getByRole('textbox', { name: 'CVC' }), '123');
  await user.type(screen.getByRole('textbox', { name: 'Name on card' }), 'Ama Mensah');
  await user.click(screen.getByRole('button', { name: /^Pay now/ }));
}

beforeEach(() => {
  window.localStorage.clear();
  useCartStore.setState({ items: [], fulfillment: 'DINE_IN', fulfillmentChosen: false, pricing: DEFAULT_PRICING, syncing: false });
  setSession(customer);
});
afterEach(() => setSession(null));

describe('happy path: dine-in, card, kitchen, receipt', () => {
  it('shows the same total everywhere and real times, then lets the diner rate', async () => {
    const user = userEvent.setup();
    const totals = await fillBag();
    const total = formatCents(totals.totalCents);
    const view = renderAt('/checkout?table=04');

    // Checkout
    expect(await screen.findByText('Table 04')).toBeTruthy();
    expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    expect((screen.getByRole('radio', { name: /Dine-in/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText('2x')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: `Continue to payment · ${total}` }));

    // Payment: Pay is disabled until the card is valid; the bag stays until payment succeeds.
    expect(await screen.findByText('Total to pay', {}, SLOW)).toBeTruthy();
    expect(screen.getByText(/Order #SC-8001 · Table 04 · Dine-in/)).toBeTruthy();
    expect(useCartStore.getState().items).toHaveLength(2);
    await user.click(screen.getByRole('radio', { name: /^Card/ }));
    expect((screen.getByRole('button', { name: `Pay now · ${total}` }) as HTMLButtonElement).disabled).toBe(true);
    await payByCard(user, '4242424242424242');

    // Tracking
    expect(await screen.findByRole('heading', { name: 'Order #SC-8001' }, SLOW)).toBeTruthy();
    expect(useCartStore.getState().items).toEqual([]);
    const progress = screen.getByRole('list', { name: 'Order progress' });
    expect(within(progress).getByText(/^Ticket received at \d{1,2}:\d{2}$/)).toBeTruthy();
    expect(within(progress).getByText(/^Ready for table service/)).toBeTruthy();
    expect(screen.getByText(/^Estimated ready in \d+-\d+ min$/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Call for staff/ })).toBeTruthy();
    expect(screen.getByText('Live')).toBeTruthy();

    // Kitchen moves it along
    const { id } = await mockOrdersApi.get('SC-8001');
    for (const status of ['PREPARING', 'READY', 'COMPLETED'] as const) await mockOrdersApi.setStatus(id, status);
    view.unmount();

    // Receipt
    renderAt(`/orders/${id}/receipt`);
    expect(await screen.findByRole('heading', { name: 'Order complete' }, SLOW)).toBeTruthy();
    const receipt = screen.getByRole('article', { name: 'Receipt' });
    expect(within(receipt).getByText('#SC-8001')).toBeTruthy();
    expect(within(receipt).getByText('Table 04 · Dine-in')).toBeTruthy();
    expect(within(receipt).getByText('Visa ending in 4242')).toBeTruthy();
    expect(within(receipt).getByText('Total paid')).toBeTruthy();
    expect(within(receipt).getByTestId('order-total').textContent).toBe(total);
    expect(within(receipt).getByText('2 x UGX 8,000')).toBeTruthy();
    expect(receipt.textContent).toMatch(/\d{1,2} [A-Z][a-z]{2} \d{4} · \d{1,2}:\d{2}/); // en-UG: "24 Nov 2026 · 16:42"
    expect(receipt.textContent).not.toMatch(/\b(1[3-9]|2[0-3]):\d{2} (AM|PM)/);

    expect((screen.getByRole('button', { name: 'Submit rating' }) as HTMLButtonElement).disabled).toBe(true); // nothing prefilled
    await user.click(screen.getByRole('radio', { name: '4 out of 5: Very good' }));
    expect(screen.getByText('Very good')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Submit rating' }));
    expect(await screen.findByText('Thanks for your feedback', {}, SLOW)).toBeTruthy();
  }, 10_000); // walks every screen, including the 600ms payment success animation
});

describe('payment outcomes', () => {
  async function placeOrder(fulfillmentType: 'DINE_IN' | 'DELIVERY' = 'DINE_IN') {
    await fillBag();
    return mockOrdersApi.create({
      fulfillmentType,
      tableNumber: fulfillmentType === 'DINE_IN' ? '4' : undefined,
      deliveryAddress: fulfillmentType === 'DELIVERY' ? { line1: '12 Rue Cler', city: 'Paris' } : undefined,
      contactPhone: '+15550192834',
      idempotencyKey: crypto.randomUUID(),
    });
  }

  it('a declined card offers Try again and Use another method, and the order stays unpaid', async () => {
    const user = userEvent.setup();
    const { orderId } = await placeOrder();
    renderAt(`/payment/${orderId}`);
    await payByCard(user, '4000000000000002');
    expect(await screen.findByText(/Your card was declined/, {}, SLOW)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use another method' })).toBeTruthy();
    expect((await mockOrdersApi.get(orderId)).status).toBe('PENDING_PAYMENT');
  });

  it('pay at counter is offered for dine-in and hidden for delivery', async () => {
    const { orderId } = await placeOrder();
    const view = renderAt(`/payment/${orderId}`);
    expect(await screen.findByRole('radio', { name: /Pay at counter/ }, SLOW)).toBeTruthy();
    view.unmount();

    const delivery = await placeOrder('DELIVERY');
    renderAt(`/payment/${delivery.orderId}`);
    await screen.findByText('Total to pay', {}, SLOW);
    expect(screen.queryByRole('radio', { name: /Pay at counter|Cash on delivery/ })).toBeNull();
  });

  it('mobile money waits for approval on the phone with a 2 minute countdown', async () => {
    const user = userEvent.setup();
    const { orderId } = await placeOrder();
    renderAt(`/payment/${orderId}`);
    await user.click(await screen.findByRole('radio', { name: /Mobile money/ }, SLOW));
    await user.click(screen.getByRole('radio', { name: 'MTN MoMo' }));
    await user.click(screen.getByRole('button', { name: /^Pay now/ }));
    expect(await screen.findByRole('heading', { name: 'Approve the payment on your phone' }, SLOW)).toBeTruthy();
    expect(screen.getByText(/^0[12]:\d{2}$/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });
});

describe('kitchen', () => {
  it('never shows unpaid orders; Accept order moves a ticket to Preparing', async () => {
    const user = userEvent.setup();
    await fillBag();
    const { orderId } = await mockOrdersApi.create({ fulfillmentType: 'DINE_IN', tableNumber: '8', contactPhone: '+15550192834', idempotencyKey: 'k1' });
    setSession({ token: 'mock-token', user: { id: 'k', fullName: 'Luc Moreau', role: 'KITCHEN' } });
    const view = renderAt('/kitchen');
    expect(await screen.findByText('0 active orders', {}, SLOW)).toBeTruthy();
    view.unmount();

    await mockOrdersApi.pay(orderId, { provider: 'PAY_AT_COUNTER' });
    renderAt('/kitchen');
    const card = await screen.findByRole('article', { name: 'Order #SC-8001' }, SLOW);
    expect(within(screen.getByRole('region', { name: /New orders/ })).getByRole('article')).toBe(card);
    expect(screen.getByText('1 active order')).toBeTruthy();
    expect(within(card).getByText('Dine-in · T08')).toBeTruthy();
    expect(within(card).getByText('Pay at counter')).toBeTruthy();
    expect(within(card).getByText('no ice').textContent).toBe('Note: no ice');

    await user.click(within(card).getByRole('button', { name: 'Accept order' }));
    await waitFor(() => expect(within(screen.getByRole('region', { name: /Preparing/ })).queryByRole('article', { name: 'Order #SC-8001' })).toBeTruthy());
    expect((await mockOrdersApi.get(orderId)).status).toBe('PREPARING');
  });
});

describe('checkout guards', () => {
  it('a guest without a table is sent to sign in', async () => {
    setSession(null);
    await fillBag();
    renderAt('/checkout');
    expect(await screen.findByText('Login screen')).toBeTruthy();
  });

  it('an empty bag goes back to the bag', async () => {
    renderAt('/checkout');
    expect(await screen.findByText('Bag screen')).toBeTruthy();
  });

  it('shows inline errors for a bad table and phone', async () => {
    const user = userEvent.setup();
    await fillBag();
    renderAt('/checkout?table=04');
    await user.click(await screen.findByRole('button', { name: 'Change' }));
    const table = screen.getByRole('textbox', { name: /Table number/ });
    await user.clear(table);
    await user.type(table, '99');
    await user.clear(screen.getByRole('textbox', { name: /Contact phone/ }));
    await user.click(screen.getByRole('button', { name: /Continue to payment/ }));
    expect(await screen.findByText('Choose a table from 1 to 20')).toBeTruthy();
    expect(screen.getByText('Enter a contact phone')).toBeTruthy();
  });
});
