import { DEFAULT_PRICING, formatMoney } from '@studio-cafe/shared';
/**
 * Menu -> Item detail -> Bag, against the in-browser mocks.
 * Checks that every screen shows the same numbers from the same store.
 */
import { calculateTotals } from '@studio-cafe/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useCartStore } from '@/features/cart/cart.store';
import CartPage from '@/features/cart/pages/CartPage';
import ItemDetailPage from './pages/ItemDetailPage';
import MenuPage from './pages/MenuPage';

const SLOW = { timeout: 3000 };

function renderApp(path = '/menu?table=04') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/menu" element={<MenuPage />} />
        <Route path="/menu/:itemId" element={<ItemDetailPage />} />
        <Route path="/cart" element={<CartPage />} />
        <Route path="/checkout" element={<p>Checkout screen</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const cartBarCount = () => screen.getByTestId('cart-bar-count').textContent;
const cartBarSubtotal = () => screen.getByTestId('cart-bar-subtotal').textContent;
const bagBadge = () => screen.queryByTestId('bag-count')?.textContent ?? null;

beforeEach(() => {
  window.localStorage.clear();
  useCartStore.setState({ items: [], fulfillment: 'DINE_IN', pricing: DEFAULT_PRICING, syncing: false });
});

// Let in-flight cart requests finish, so they can't write into the next test's cart.
afterEach(async () => {
  await waitFor(() => expect(useCartStore.getState().syncing).toBe(false), SLOW);
});

describe('Menu screen', () => {
  it('lists categories in order with their item counts', async () => {
    renderApp();
    const tabs = await screen.findAllByRole('tab', {}, SLOW);
    expect(tabs.map((t) => t.textContent)).toEqual(['Starters4', 'Mains4', 'Drinks3', 'Dessert2']);
    expect(screen.getByText('Table 04')).toBeTruthy();
  });

  it('shows sold-out dishes disabled', async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(await screen.findByRole('tab', { name: /Mains/ }, SLOW));
    const button = (await screen.findByRole('button', { name: 'Dry-Aged Ribeye 300g is sold out' }, SLOW)) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it('quick add updates the cart bar (Subtotal only) and the Bag badge with the sum of quantities', async () => {
    const user = userEvent.setup();
    renderApp('/menu?category=mains');

    const addFries = await screen.findByRole('button', { name: 'Add Smoked Sea Salt Fries to cart' }, SLOW);
    await user.click(addFries);
    await waitFor(() => expect(cartBarCount()).toBe('1 item'));
    expect(cartBarSubtotal()).toBe('UGX 12,000');
    expect(bagBadge()).toBe('1');

    await waitFor(() => expect((addFries as HTMLButtonElement).disabled).toBe(false));
    await user.click(addFries);
    await waitFor(() => expect(cartBarCount()).toBe('2 items'));
    expect(cartBarSubtotal()).toBe('UGX 24,000');
    expect(bagBadge()).toBe('2');
    // The menu bar is labelled "Subtotal" and never shows tax, fees or a grand total.
    expect(screen.getByText('Subtotal')).toBeTruthy();
    expect(screen.queryByText(/\btax\b|\bfees?\b/i)).toBeNull(); // whole words: "Give feedback" in the footer is fine
    expect(screen.queryByText(/^total$/i)).toBeNull();
    expect(useCartStore.getState().items).toHaveLength(1);
  });

  it('dishes with options open the detail page; the chosen option sets the price', async () => {
    const user = userEvent.setup();
    renderApp('/menu?category=mains&table=04');

    await user.click(await screen.findByRole('button', { name: 'Choose options for Smoked Wagyu Burger' }, SLOW));
    expect(await screen.findByRole('heading', { name: 'Smoked Wagyu Burger' }, SLOW)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Add to cart · UGX 28,000/ })).toBeTruthy();

    await user.click(screen.getByRole('radio', { name: /Double Patty \(350g\)/ }));
    await user.click(screen.getByRole('button', { name: 'Increase quantity Smoked Wagyu Burger' }));
    await user.type(screen.getByRole('textbox', { name: /Special instructions/ }), 'No pickles');
    await user.click(screen.getByRole('button', { name: /Add to cart · UGX 72,000/ }));

    // Back on the menu, in the dish's category, with a toast.
    expect(await screen.findByText('Added 2 × Smoked Wagyu Burger', {}, SLOW)).toBeTruthy();
    expect((await screen.findByRole('tab', { name: /Mains/ }, SLOW)).getAttribute('aria-selected')).toBe('true');
    expect(cartBarSubtotal()).toBe('UGX 72,000');
    expect(useCartStore.getState().items[0]).toMatchObject({
      portionOptionName: 'Double Patty (350g)',
      notes: 'No pickles',
      quantity: 2,
    });
  });
});

describe('Bag screen', () => {
  it('shows the same subtotal as the menu bar, plus tax and the right fee per fulfillment type', async () => {
    const user = userEvent.setup();
    renderApp('/menu?category=drinks');

    await user.click(await screen.findByRole('button', { name: 'Add Sparkling Mineral to cart' }, SLOW));
    await waitFor(() => expect(cartBarCount()).toBe('1 item'));
    const menuSubtotal = cartBarSubtotal();

    await user.click(screen.getByRole('link', { name: /View cart/ }));
    const summary = await screen.findByRole('region', { name: 'Order summary' }, SLOW);
    const expected = calculateTotals([{ unitPriceCents: 5_000, quantity: 1 }], 'DINE_IN');

    expect(within(summary).getByText('Subtotal (1 item)').nextSibling?.textContent).toBe(menuSubtotal);
    expect(within(summary).getByText('VAT (18%)').nextSibling?.textContent).toBe('UGX 900');
    expect(within(summary).getByText('Service fee').nextSibling?.textContent).toBe('UGX 3,000');
    expect(screen.getByTestId('cart-total').textContent).toBe(formatMoney(expected.totalCents));

    await user.click(screen.getByRole('radio', { name: /Delivery/ }));
    expect(within(summary).getByText('Delivery fee').nextSibling?.textContent).toBe('UGX 5,000');

    // Quantity changes update the bag and the badge together.
    // The stepper is disabled until the new line is saved. Saving swaps the row for a new
    // element (its key changes), so look the button up again rather than holding the old one.
    const increase = () => screen.getByRole('button', { name: 'Increase quantity Sparkling Mineral' }) as HTMLButtonElement;
    await waitFor(() => expect(increase().disabled).toBe(false), SLOW);
    await user.click(increase());
    await waitFor(() => expect(within(summary).getByText('Subtotal (2 items)').nextSibling?.textContent).toBe('UGX 10,000'));
    expect(bagBadge()).toBe('2');
    expect(screen.getByRole('button', { name: /Go to checkout · UGX 16,800/ })).toBeTruthy();
  });

  it('shows an empty state', async () => {
    renderApp('/cart');
    expect(await screen.findByText('Your cart is empty')).toBeTruthy();
  });
});
