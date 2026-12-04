/**
 * Admin dashboard screens with the admin API stubbed (the real endpoints are covered by the API's
 * route and service tests, and by scripts/verify-db.ts against Neon).
 */
import type { AdminCategory, AdminMenuItem, AdminMenuItemDetail, AdminMenuItemInput, AdminOverview, Page } from '@studio-cafe/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useRoutes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSession } from '@/features/auth/hooks/useAuth';
import { ApiError } from '@/lib/apiClient';
import { routes } from '@/routes';
import { validateImageFile } from './components/ImageUpload';

const category: AdminCategory = { id: 'c-mains', name: 'Mains', slug: 'mains', sortOrder: 1, isActive: true, itemCount: 1, activeItemCount: 1 };
const burger: AdminMenuItem = {
  id: 'i-burger',
  categoryId: 'c-mains',
  categorySlug: 'mains',
  categoryName: 'Mains',
  name: 'Smoked Wagyu Burger',
  description: 'Prime wagyu',
  priceCents: 28_000,
  imageUrl: null,
  prepTimeMin: 18,
  isAvailable: true,
  isActive: true,
  isVegan: false,
  isGlutenFree: false,
  stationLabel: 'Grill',
  sortOrder: 1,
  createdAt: '2026-11-20T10:00:00Z',
  updatedAt: '2026-11-20T10:00:00Z',
  optionCount: 0,
  allergenCodes: [],
};
const detail = (item: AdminMenuItem): AdminMenuItemDetail => ({ ...item, options: [], usage: { orderItems: 0, cartItems: 0 } });

const api = vi.hoisted(() => ({
  overview: vi.fn(),
  listItems: vi.fn(),
  listCategories: vi.fn(),
  getItem: vi.fn(),
  createItem: vi.fn(),
  updateItem: vi.fn(),
  deleteItem: vi.fn(),
  setAvailability: vi.fn(),
}));
vi.mock('./services/adminApi', () => ({ adminApi: api }));

const page = (rows: AdminMenuItem[]): Page<AdminMenuItem> => ({ rows, total: rows.length, page: 1, pageSize: 15 });
const overview: AdminOverview = {
  menu: { totalItems: 13, activeItems: 12, soldOutItems: 1, archivedItems: 1, categories: 4 },
  today: { orders: 5, revenueCents: 123_456, inProgress: 2, awaitingPayment: 1, completed: 3, cancelled: 0 },
  timeZone: 'Africa/Kampala',
  generatedAt: '2026-11-25T09:00:00Z',
};

function App({ path }: { path: string }) {
  return (
    <MemoryRouter initialEntries={[path]}>
      <RoutesElement />
    </MemoryRouter>
  );
}
function RoutesElement() {
  return useRoutes(routes);
}

const admin = { token: 't', user: { id: 'a1', fullName: 'Ada Admin', role: 'ADMIN' as const } };

beforeEach(() => {
  vi.clearAllMocks();
  api.overview.mockResolvedValue(overview);
  api.listCategories.mockResolvedValue([category]);
  api.listItems.mockResolvedValue(page([burger]));
  api.getItem.mockResolvedValue(detail(burger));
  api.setAvailability.mockResolvedValue({});
  setSession(admin);
});
afterEach(() => setSession(null));

describe('access', () => {
  it('customers and kitchen staff get the 403 page, not the dashboard', async () => {
    for (const role of ['CUSTOMER', 'KITCHEN'] as const) {
      setSession({ token: 't', user: { id: 'u', fullName: 'X', role } });
      const { unmount } = render(<App path="/admin/menu" />);
      expect(await screen.findByRole('heading', { name: /have access to this page/ })).toBeTruthy();
      expect(screen.queryByRole('navigation', { name: 'Admin' })).toBeNull();
      expect(api.listItems).not.toHaveBeenCalled();
      unmount();
    }
  });

  it('admins get the sidebar and live overview numbers from the API', async () => {
    render(<App path="/admin" />);
    const nav = await screen.findByRole('navigation', { name: 'Admin' }, { timeout: 4000 }); // lazy route; slower under full-suite load
    // Part 4 sidebar: Dashboard, Orders, Menu, QR codes, Staff, Settings; older pages under "More".
    for (const label of ['Dashboard', 'Orders', 'Menu', 'QR codes', 'Staff', 'Settings', 'Messages', 'Categories', 'Payments', 'Customers', 'Reports']) {
      expect(within(nav).getByRole('link', { name: label })).toBeTruthy();
    }
    expect(screen.getAllByRole('button', { name: 'Logout' }).length).toBeGreaterThan(0);
    expect(await screen.findByText('UGX 123,456', {}, { timeout: 10_000 })).toBeTruthy();
    expect(screen.getByText("Today's orders").parentElement?.textContent).toContain('5');
  });
});

describe('menu management', () => {
  it('lists dishes in UGX and toggles sold out through the shared availability endpoint', async () => {
    const user = userEvent.setup();
    render(<App path="/admin/menu" />);
    const row = (await screen.findAllByText('Smoked Wagyu Burger', {}, { timeout: 4000 }))[0].closest('tr')!;
    expect(within(row).getByText('UGX 28,000')).toBeTruthy();
    await user.click(within(row).getByRole('switch', { name: 'Smoked Wagyu Burger available' }));
    await waitFor(() => expect(api.setAvailability).toHaveBeenCalledWith('i-burger', false));
    expect(await within(row).findByText('Sold out', {}, { timeout: 4000 })).toBeTruthy();
  });

  it('adds a dish: validates, converts UGX to integer cents, and shows a success toast', async () => {
    const user = userEvent.setup();
    api.createItem.mockImplementation(async (input: AdminMenuItemInput) => detail({ ...burger, ...input, id: 'i-new', categoryName: 'Mains', categorySlug: 'mains' }));
    render(<App path="/admin/menu" />);
    await user.click(await screen.findByRole('button', { name: 'Add new dish' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add new dish' });

    await user.click(within(dialog).getByRole('button', { name: 'Add dish' }));
    expect(within(dialog).getByText('Enter the dish name.')).toBeTruthy();
    expect(api.createItem).not.toHaveBeenCalled();

    await user.type(within(dialog).getByLabelText('Dish name'), 'Rolex Deluxe');
    await user.type(within(dialog).getByLabelText(/Price \(UGX\)/), '22.5');
    await user.click(within(dialog).getByRole('button', { name: 'Add dish' }));
    expect(within(dialog).getByText(/whole shillings/)).toBeTruthy();

    await user.clear(within(dialog).getByLabelText(/Price \(UGX\)/));
    await user.type(within(dialog).getByLabelText(/Price \(UGX\)/), '15,000');
    expect(within(dialog).getByText('Diners see UGX 15,000')).toBeTruthy();
    await user.click(within(dialog).getByLabelText('Vegan'));
    await user.click(within(dialog).getByRole('button', { name: 'Add dish' }));

    await waitFor(() => expect(api.createItem).toHaveBeenCalledTimes(1));
    expect(api.createItem.mock.calls[0][0]).toMatchObject({ name: 'Rolex Deluxe', categoryId: 'c-mains', priceCents: 15_000, prepTimeMin: 10, isVegan: true, isAvailable: true });
    expect(await screen.findByText('Rolex Deluxe added to the menu.')).toBeTruthy();
    expect(within(dialog).getByRole('heading', { name: 'Options' })).toBeTruthy(); // options editor unlocks after saving
  });

  it('archives with a confirmation, and explains a blocked permanent delete', async () => {
    const user = userEvent.setup();
    api.updateItem.mockResolvedValue(detail({ ...burger, isActive: false }));
    api.deleteItem.mockRejectedValue(new ApiError(409, 'Smoked Wagyu Burger appears in 3 past order line(s), so it can\'t be deleted. Archive it instead.', 'IN_ORDER_HISTORY'));
    render(<App path="/admin/menu" />);
    await screen.findAllByText('Smoked Wagyu Burger');

    await user.click(screen.getAllByRole('button', { name: 'Archive Smoked Wagyu Burger' })[0]);
    const archive = await screen.findByRole('dialog', { name: /Archive Smoked Wagyu Burger/ });
    expect(within(archive).getByText(/order history are kept/)).toBeTruthy();
    await user.click(within(archive).getByRole('button', { name: 'Archive dish' }));
    expect(api.updateItem).toHaveBeenCalledWith('i-burger', { isActive: false });

    await user.click(screen.getAllByRole('button', { name: 'Delete Smoked Wagyu Burger permanently' })[0]);
    const del = await screen.findByRole('dialog', { name: /Delete Smoked Wagyu Burger permanently/ });
    expect(within(del).getByText(/blocked if the dish appears on any past order/)).toBeTruthy();
    await user.click(within(del).getByRole('button', { name: 'Delete permanently' }));
    expect(await screen.findByText(/appears in 3 past order line/)).toBeTruthy();
  });
});

describe('image checks in the browser', () => {
  it('accepts JPG, PNG and WebP up to 5 MB', () => {
    const file = (type: string, size: number) => new File([new Uint8Array(size)], 'x', { type });
    expect(validateImageFile(file('image/jpeg', 1000))).toBeNull();
    expect(validateImageFile(file('image/png', 1000))).toBeNull();
    expect(validateImageFile(file('image/webp', 1000))).toBeNull();
    expect(validateImageFile(file('image/gif', 1000))).toMatch(/JPG, PNG or WebP/);
    expect(validateImageFile(file('image/png', 5 * 1024 * 1024 + 1))).toMatch(/limit is 5 MB/);
  });
});
