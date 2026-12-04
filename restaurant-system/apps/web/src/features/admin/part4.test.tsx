/**
 * Part 4 screens with the admin API stubbed: client role guards, dashboard, orders (drawer, CSV),
 * staff rules, QR sheet, dish price confirmation, photo crop maths, settings preview, kitchen tickets
 * and the rider flow (mock mode).
 */
import type { AdminMenuItem, AdminOrderDetail, AdminSettings, AdminStaffRow, AdminStats, KitchenOrder } from '@studio-cafe/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useRoutes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSession } from '@/features/auth/hooks/useAuth';
import { Ticket, useTicketPrinter } from '@/features/kitchen/components/PrintTickets';
import { MOCK_ORDERS_STORAGE_KEY } from '@/features/orders/services/orders.mock';
import RiderOrdersPage from '@/features/rider/pages/RiderOrdersPage';
import { tableUrl } from '@/lib/qr';
import { routes } from '@/routes';
import { cropRect } from './components/PhotoCrop';
import { niceMax } from './components/Charts';
import { presetRange } from './adminText';

import { BRAND } from '@studio-cafe/shared';
const api = vi.hoisted(() => ({
  overview: vi.fn(),
  stats: vi.fn(),
  attention: vi.fn(),
  pilotHealth: vi.fn(),
  audit: vi.fn(),
  ordersPage: vi.fn(),
  order: vi.fn(),
  cancelOrder: vi.fn(),
  markPaid: vi.fn(),
  flagRefund: vi.fn(),
  downloadOrdersCsv: vi.fn(),
  staff: vi.fn(),
  createStaff: vi.fn(),
  updateStaff: vi.fn(),
  resetStaffPassword: vi.fn(),
  settings: vi.fn(),
  updateSettings: vi.fn(),
  listItems: vi.fn(),
  listCategories: vi.fn(),
  getItem: vi.fn(),
  updateItem: vi.fn(),
  messages: vi.fn(),
  setMessageHandled: vi.fn(),
}));
vi.mock('./services/adminApi', () => ({ adminApi: api }));

function App({ path }: { path: string }) {
  return (
    <MemoryRouter initialEntries={[path]}>
      <Routed />
    </MemoryRouter>
  );
}
function Routed() {
  return useRoutes(routes);
}

const ADMIN = { token: 't', user: { id: 'a1', fullName: 'Ada Admin', role: 'ADMIN' as const } };

const settings: AdminSettings = {
  name: BRAND.name, address: '12 Market Street', timezone: 'Africa/Kampala', openingTime: '11:00', closingTime: '22:00', taxRateBps: 800,
  serviceFeeCents: 0, deliveryFeeCents: 5_000, tableCount: 20, deliveryEnabled: true, allowCashOnDelivery: false, paymentTimeoutMinutes: 15,
  contactPhone: null, whatsappNumber: null, contactEmail: null, instagramUrl: null, facebookUrl: null, tiktokUrl: null, googleMapsUrl: null,
  latitude: null, longitude: null, openingHoursText: null, updatedAt: '2026-11-24T10:00:00Z',
  currencyCode: 'UGX', currencySymbol: 'UGX', currencyDecimals: 0, pricesIncludeTax: false, taxLabel: 'VAT', defaultPhoneCountryCode: '+256', locale: 'en-UG', enabledMobileProviders: ['MTN', 'AIRTEL'],
  pilotMode: false, pilotMaxActiveOrders: 15, pilotAllowedTables: [], pilotBannerText: "We're in early access. Thank you for helping us improve.", orderingPaused: false, orderingPausedReason: null, orderingPausedUntil: null,
};

const stats: AdminStats = {
  from: '2026-11-24', to: '2026-11-24', timeZone: 'Africa/Kampala', bucket: 'hour',
  kpis: { salesCents: 80_000, orders: 4, averageOrderCents: 40_000, byFulfillment: { DINE_IN: 2, PICKUP: 1, DELIVERY: 1 }, unpaidAtCounterCents: 14_000, averagePrepMinutes: 16, averageRating: 4, ratingCount: 2 },
  sales: Array.from({ length: 24 }, (_, h) => ({ label: `${String(h).padStart(2, '0')}:00`, salesCents: h === 10 ? 50_000 : h === 13 ? 30_000 : 0, orders: h === 10 || h === 13 ? 1 : 0 })),
  liveByStatus: { PREPARING: 1, PENDING_PAYMENT: 1 },
  topDishes: [
    { name: 'Cold Brew Tonic', quantity: 6, revenueCents: 48_000 },
    { name: 'Smoked Wagyu Burger', quantity: 2, revenueCents: 56_000 },
  ],
  paymentMethods: [{ method: 'CARD', count: 1, amountCents: 50_000 }],
  generatedAt: '2026-11-24T12:00:00Z',
};

const staffRows: AdminStaffRow[] = [
  { id: 'a1', fullName: 'Ada Admin', email: 'ada@example.com', phone: null, role: 'ADMIN', isActive: true, createdAt: '2026-11-01T00:00:00Z', lastSignInAt: '2026-11-24T08:00:00Z' },
  { id: 'k1', fullName: 'Kato Kitchen', email: 'kato@example.com', phone: null, role: 'KITCHEN', isActive: true, createdAt: '2026-11-01T00:00:00Z', lastSignInAt: null },
];

const orderDetail: AdminOrderDetail = {
  id: 'o1', publicId: 'SC-8001', status: 'CONFIRMED', fulfillmentType: 'DINE_IN', tableNumber: 4, deliveryAddress: null,
  customer: { name: null, phone: '+256700000000', email: null, isGuest: true },
  items: [{ id: 'i1', name: 'Cold Brew Tonic', optionName: null, notes: 'no ice', quantity: 2, unitPriceCents: 8_000, lineTotalCents: 16_000 }],
  totals: { subtotalCents: 16_000, taxCents: 2_880, serviceFeeCents: 0, deliveryFeeCents: 0, totalCents: 18_880 },
  payments: [{ id: 'p1', orderPublicId: 'SC-8001', provider: 'PAY_AT_COUNTER', status: 'UNPAID_AT_COUNTER', amountCents: 18_880, transactionRef: null, cardBrand: null, cardLast4: null, mobileProvider: null, mobileNumberMasked: null, paidAt: null, createdAt: '2026-11-24T10:00:00Z' }],
  timeline: [
    { from: null, to: 'PENDING_PAYMENT', at: '2026-11-24T10:00:00Z', actor: null },
    { from: 'PENDING_PAYMENT', to: 'CONFIRMED', at: '2026-11-24T10:01:00Z', actor: null },
  ],
  cancelReason: null, refundFlaggedAt: null, refundNote: null, rating: null, ratingComment: null, createdAt: '2026-11-24T10:00:00Z', timeZone: 'Africa/Kampala',
  can: { cancel: true, markPaid: true, flagRefund: false },
};

beforeEach(() => {
  vi.clearAllMocks();
  setSession(ADMIN);
  api.overview.mockResolvedValue({ menu: { totalItems: 13, activeItems: 12, soldOutItems: 1, archivedItems: 1, categories: 4 }, today: { orders: 5, revenueCents: 1, inProgress: 0, awaitingPayment: 0, completed: 0, cancelled: 0 }, timeZone: 'Africa/Kampala', generatedAt: '2026-11-24T12:00:00Z' });
  api.stats.mockResolvedValue(stats);
  api.attention.mockResolvedValue({ pendingPayment: [{ id: 'o9', publicId: 'SC-8009', minutes: 14, totalCents: 7_000 }], slowPreparing: [], openStaffRequests: [], newMessages: 2 });
  api.audit.mockResolvedValue([{ id: '1', action: 'menu_item.price_change', entity: 'menu_item', entityId: 'x', before: { name: 'Cold Brew Tonic', priceCents: 6_000 }, after: { name: 'Cold Brew Tonic', priceCents: 7_000 }, userName: 'Ada Admin', createdAt: '2026-11-24T09:00:00Z' }]);
  api.ordersPage.mockResolvedValue({ rows: [{ id: 'o1', publicId: 'SC-8001', status: 'CONFIRMED', fulfillmentType: 'DINE_IN', tableNumber: 4, customerName: null, contactPhone: '+256700000000', itemCount: 2, totalCents: 1_296_000, paymentStatus: 'UNPAID_AT_COUNTER', paymentProvider: 'PAY_AT_COUNTER', createdAt: '2026-11-24T10:00:00Z' }], total: 1, page: 1, pageSize: 25 });
  api.order.mockResolvedValue(orderDetail);
  api.staff.mockResolvedValue(staffRows);
  api.settings.mockResolvedValue(settings);
});
afterEach(() => setSession(null));

describe('client role guards', () => {
  const adminPaths = ['/admin', '/admin/orders', '/admin/menu', '/admin/categories', '/admin/qr', '/admin/staff', '/admin/settings', '/admin/messages', '/admin/payments', '/admin/customers', '/admin/reports'];

  it('customers, kitchen staff and riders get the 403 page on every admin route; no admin data is requested', async () => {
    for (const role of ['CUSTOMER', 'KITCHEN', 'RIDER'] as const) {
      setSession({ token: 't', user: { id: 'u', fullName: 'X', role } });
      for (const path of adminPaths) {
        const { unmount } = render(<App path={path} />);
        expect(await screen.findByRole('heading', { name: /have access to this page/ }), `${role} ${path}`).toBeTruthy();
        unmount();
      }
    }
    expect(api.stats).not.toHaveBeenCalled();
    expect(api.staff).not.toHaveBeenCalled();
  });

  it('signed out: sent to sign in', async () => {
    setSession(null);
    render(<App path="/admin/staff" />);
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeTruthy();
  });
});

describe('dashboard', () => {
  it('shows KPI cards, charts with table views, needs attention and the latest changes', async () => {
    render(<App path="/admin" />);
    const kpis = await screen.findByTestId('kpis');
    expect(within(kpis).getByText('UGX 80,000')).toBeTruthy(); // total sales
    expect(within(kpis).getByText('UGX 40,000')).toBeTruthy(); // average order
    expect(within(kpis).getByText('2 · 1 · 1')).toBeTruthy();
    expect(within(kpis).getByText('16 min')).toBeTruthy();
    expect(within(kpis).getByText('4.0 / 5')).toBeTruthy();
    expect(screen.getByRole('img', { name: /Sales by hour/ })).toBeTruthy();
    expect(screen.getByText('10:00').closest('table') ?? screen.getAllByText('UGX 50,000 · 1 order').length).toBeTruthy();
    expect(screen.getAllByText('Cold Brew Tonic').length).toBeGreaterThan(0);
    const attention = await screen.findByTestId('attention');
    expect(attention.textContent).toContain('#SC-8009 waiting for payment for 14 min');
    expect(attention.textContent).toContain('2 new contact messages');
    expect(await screen.findByText(/Changed a price: Cold Brew Tonic \(UGX 6,000 → UGX 7,000\)/)).toBeTruthy();
    expect(api.stats).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
  });

  it('date presets use the restaurant time zone', () => {
    const now = new Date('2026-11-24T22:30:00Z'); // 01:30 on the 25th in Kampala
    expect(presetRange('today', 'Africa/Kampala', now)).toEqual({ from: '2026-11-25', to: '2026-11-25' });
    expect(presetRange('yesterday', 'Africa/Kampala', now)).toEqual({ from: '2026-11-24', to: '2026-11-24' });
    expect(presetRange('7d', 'Africa/Kampala', now)).toEqual({ from: '2026-11-19', to: '2026-11-25' });
    expect(niceMax(8_300_000)).toBe(10_000_000);
  });
});

describe('orders', () => {
  it('opens the drawer, marks a counter payment paid, needs a reason to cancel, and exports CSV with the filters', async () => {
    const user = userEvent.setup();
    api.markPaid.mockResolvedValue({ ...orderDetail, payments: [{ ...orderDetail.payments[0], status: 'PAID' }], can: { cancel: true, markPaid: false, flagRefund: true } });
    api.cancelOrder.mockResolvedValue({ ...orderDetail, status: 'CANCELLED', cancelReason: 'Customer left', can: { cancel: false, markPaid: false, flagRefund: true } });
    render(<App path="/admin/orders" />);
    await user.click(await screen.findByRole('button', { name: '#SC-8001' }));
    const drawer = await screen.findByTestId('order-drawer');
    expect(await within(drawer).findByText('Note: no ice')).toBeTruthy();
    expect(within(drawer).getAllByText('Confirmed').length).toBeGreaterThan(0); // timeline

    await user.click(within(drawer).getByRole('button', { name: 'Mark as paid' }));
    await waitFor(() => expect(api.markPaid).toHaveBeenCalledWith('o1'));
    expect(await within(drawer).findByRole('button', { name: 'Flag refund' })).toBeTruthy();

    await user.click(within(drawer).getByRole('button', { name: 'Cancel order' }));
    const dialog = await screen.findByRole('dialog', { name: /Cancel order #SC-8001/ });
    const confirm = within(dialog).getByRole('button', { name: 'Cancel order' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    await user.type(within(dialog).getByLabelText('Reason (required)'), 'Customer left');
    await user.click(confirm);
    await waitFor(() => expect(api.cancelOrder).toHaveBeenCalledWith('o1', 'Customer left'));
    expect(await within(drawer).findByText('Cancelled: Customer left')).toBeTruthy();

    await user.click(within(drawer).getByRole('button', { name: 'Close' }));
    await user.selectOptions(screen.getByLabelText('Status'), 'COMPLETED');
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(api.downloadOrdersCsv).toHaveBeenCalledWith(expect.objectContaining({ status: 'COMPLETED', pageSize: 25 })));
  });
});

describe('staff', () => {
  it('shows the temporary password once; your own account cannot be deactivated', async () => {
    const user = userEvent.setup();
    api.createStaff.mockResolvedValue({ staff: { ...staffRows[1], id: 'r1', fullName: 'Rita', email: 'rita@example.com', role: 'RIDER' }, temporaryPassword: 'Xk7pQ2mN9wRt4s' });
    render(<App path="/admin/staff" />);
    const own = await screen.findByRole('row', { name: /Ada Admin/ });
    expect((within(own).getByRole('button', { name: 'Deactivate' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(own).getByLabelText(/Role for/) as HTMLSelectElement).disabled).toBe(true);
    expect(within(screen.getByRole('row', { name: /Kato Kitchen/ })).getByText('Never')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Add staff' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add staff' });
    await user.type(within(dialog).getByLabelText('Full name'), 'Rita');
    await user.type(within(dialog).getByLabelText('Email'), 'rita@example.com');
    await user.selectOptions(within(dialog).getByLabelText('Role'), 'RIDER');
    await user.click(within(dialog).getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(api.createStaff).toHaveBeenCalledWith({ fullName: 'Rita', email: 'rita@example.com', role: 'RIDER' }));
    expect((await screen.findByTestId('temporary-password')).textContent).toBe('Xk7pQ2mN9wRt4s');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByTestId('temporary-password')).toBeNull());
  });
});

describe('QR codes', () => {
  it('renders a tile for every table, 6 per page or one per page, with the right link', async () => {
    const user = userEvent.setup();
    render(<App path="/admin/qr" />);
    const sheet = await screen.findByTestId('qr-sheet');
    await waitFor(() => expect(within(sheet).getAllByTestId('qr-tile')).toHaveLength(20));
    expect(within(sheet).getAllByRole('region')).toHaveLength(4); // 20 tables / 6 per page
    const tile = within(sheet).getAllByTestId('qr-tile')[3];
    expect(tile.textContent).toContain('Table 04');
    expect(tile.textContent).toContain(BRAND.name);
    expect(tile.textContent).toContain('Scan to order');
    expect(tile.querySelector('svg[aria-label="Table 04"]')).toBeTruthy();
    expect(screen.getByTestId('qr-link').textContent).toBe(tableUrl(window.location.origin, 1));
    await user.click(screen.getByRole('radio', { name: /One per page/ }));
    expect(within(sheet).getAllByRole('region')).toHaveLength(20);
  });
});

describe('menu manager', () => {
  const burger: AdminMenuItem = {
    id: 'i-burger', categoryId: 'c-mains', categorySlug: 'mains', categoryName: 'Mains', name: 'Smoked Wagyu Burger', description: '', priceCents: 22_000, imageUrl: null,
    prepTimeMin: 18, isAvailable: true, isActive: true, isVegan: false, isGlutenFree: false, stationLabel: null, sortOrder: 1, createdAt: '2026-11-20T10:00:00Z', updatedAt: '2026-11-20T10:00:00Z',
    optionCount: 0, allergenCodes: ['gluten'],
  };

  it('a price change asks for confirmation with a summary; allergens are saved', async () => {
    const user = userEvent.setup();
    api.listCategories.mockResolvedValue([{ id: 'c-mains', name: 'Mains', slug: 'mains', sortOrder: 1, isActive: true, itemCount: 1, activeItemCount: 1 }]);
    api.listItems.mockResolvedValue({ rows: [burger], total: 1, page: 1, pageSize: 15 });
    api.getItem.mockResolvedValue({ ...burger, options: [], usage: { orderItems: 3, cartItems: 2 } });
    api.updateItem.mockImplementation(async (_id: string, patch: Partial<AdminMenuItem>) => ({ ...burger, ...patch, options: [], usage: { orderItems: 3, cartItems: 2 } }));
    render(<App path="/admin/menu" />);
    const row = (await screen.findAllByText('Smoked Wagyu Burger'))[0].closest('tr')!;
    await user.click(within(row).getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Smoked Wagyu Burger' });
    expect((within(dialog).getByLabelText('Gluten') as HTMLInputElement).checked).toBe(true);
    await user.click(within(dialog).getByLabelText('Eggs'));
    const price = within(dialog).getByLabelText(/Price \(UGX\)/);
    await user.clear(price);
    await user.type(price, '25,000');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    const summary = await screen.findByTestId('price-change-summary');
    expect(summary.textContent).toContain('UGX 22,000 → UGX 25,000');
    expect(summary.textContent).toContain('keep the price they were sold at');
    expect(summary.textContent).toContain('2 open bags');
    expect(api.updateItem).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Change price' }));
    await waitFor(() => expect(api.updateItem).toHaveBeenCalledWith('i-burger', expect.objectContaining({ priceCents: 25_000, allergenCodes: ['gluten', 'eggs'] })));
  });

  it('crop maths keep a 4:3 window inside the photo', () => {
    expect(cropRect(4000, 3000, { zoom: 1, cx: 0.5, cy: 0.5 })).toEqual({ sx: 0, sy: 0, sw: 4000, sh: 3000 });
    expect(cropRect(3000, 3000, { zoom: 1, cx: 0.5, cy: 0.5 })).toEqual({ sx: 0, sy: 375, sw: 3000, sh: 2250 }); // square photo: top and bottom trimmed
    expect(cropRect(4000, 3000, { zoom: 2, cx: 1, cy: 0 })).toEqual({ sx: 2000, sy: 0, sw: 2000, sh: 1500 }); // clamped to the corner
  });
});

describe('settings', () => {
  it('previews how a sample order total changes before saving', async () => {
    const user = userEvent.setup();
    render(<App path="/admin/settings" />);
    const fee = await screen.findByLabelText('Service fee (UGX)');
    await user.clear(fee);
    await user.type(fee, '2,000');
    const preview = screen.getByTestId('totals-preview');
    // 50,000 subtotal + 8% tax = 54,000 now; + 2,000 service fee = 56,000.
    const dineIn = within(preview).getByRole('row', { name: /Dine-in/ });
    expect(dineIn.textContent).toContain('UGX 69,120'); // 2 x 28,000 + 8,000 = 64,000 + 8% (this fixture) = 69,120
    expect(dineIn.textContent).toContain('UGX 71,120');
    expect(dineIn.textContent).toContain('+UGX 2,000');
  });
});

describe('kitchen tickets', () => {
  const order: KitchenOrder = {
    id: 'k1', publicId: 'SC-8001', status: 'CONFIRMED', fulfillmentType: 'DINE_IN', tableNumber: '04', deliveryCity: null, itemCount: 3,
    items: [
      { id: '1', name: 'Smoked Wagyu Burger', optionName: 'Double Patty (350g)', notes: 'no pickles', quantity: 2, stationLabel: 'GRILL' },
      { id: '2', name: 'Cold Brew Tonic', optionName: null, notes: '', quantity: 1, stationLabel: 'BAR' },
    ],
    confirmedAt: '2026-11-24T10:05:00Z', preparingAt: null, readyAt: null, completedAt: null, estimatedReadyAt: null, payAtCounter: true,
  };

  it('prints order id, fulfillment and table, quantities, bold notes and the time on an 80 mm layout', () => {
    render(<Ticket order={order} timeZone="Africa/Kampala" printedAt={new Date('2026-11-24T10:06:00Z')} />);
    const ticket = screen.getByTestId('kitchen-ticket');
    expect(ticket.textContent).toContain('#SC-8001');
    expect(ticket.textContent).toContain('DINE-IN  TABLE 04');
    expect(ticket.textContent).toContain('PAY AT COUNTER');
    expect(ticket.textContent).toContain('2 x Smoked Wagyu Burger');
    expect(ticket.textContent).toContain('Confirmed 13:05');
    const note = screen.getByText(/NOTE: no pickles/);
    expect(note.style.fontWeight).toBe('700');
    expect(screen.queryByText(/NOTE: $/)).toBeNull(); // no empty note line
  });

  it('"Print" opens the print dialog with only the tickets', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    function Harness() {
      const t = useTicketPrinter('Africa/Kampala');
      return (
        <>
          <button type="button" onClick={() => t.print([order, { ...order, id: 'k2', publicId: 'SC-8002' }])}>
            Print all new
          </button>
          {t.element}
        </>
      );
    }
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Print all new' }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(document.body.classList.contains('printing-tickets')).toBe(true);
    expect(screen.getAllByTestId('kitchen-ticket')).toHaveLength(2);
    window.dispatchEvent(new Event('afterprint'));
    await waitFor(() => expect(document.body.classList.contains('printing-tickets')).toBe(false));
  });
});

describe('rider', () => {
  it('lists ready delivery orders with address and phone, and marks one delivered', async () => {
    setSession({ token: 't', user: { id: 'r1', fullName: 'Ronald', role: 'RIDER' } });
    const now = new Date().toISOString();
    const base = {
      idempotencyKey: 'k', contactPhone: '+256700000001', subtotalCents: 600_000, taxCents: 0, serviceFeeCents: 0, deliveryFeeCents: 0, totalCents: 600_000,
      items: [{ id: 'l', menuItemId: 'cold-brew-tonic', name: 'Cold Brew Tonic', optionName: null, notes: '', quantity: 2, unitPriceCents: 300_000, prepTimeMin: 3, stationLabel: null }],
      payment: { id: 'p', provider: 'CARD', status: 'PAID', amountCents: 600_000, transactionRef: null, cardBrand: null, cardLast4: null, mobileProvider: null, mobileNumberMasked: null, paidAt: now, failureReason: null, updatedAt: now },
      createdAt: now, confirmedAt: now, preparingAt: now, readyAt: now, completedAt: null, cancelledAt: null, timeline: [], customerRating: null, ratingComment: null, autoAdvance: false,
    };
    window.localStorage.setItem(
      MOCK_ORDERS_STORAGE_KEY,
      JSON.stringify({
        lastNumber: 8002,
        orders: [
          { ...base, id: 'd1', publicId: 'SC-8001', status: 'READY', fulfillmentType: 'DELIVERY', tableNumber: null, deliveryAddress: { line1: '5 Kampala Road', city: 'Kampala', notes: 'Blue gate' } },
          { ...base, id: 'd2', publicId: 'SC-8002', status: 'READY', fulfillmentType: 'DINE_IN', tableNumber: '04', deliveryAddress: null },
        ],
      }),
    );
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/rider']}>
        <Routes>
          <Route path="/rider" element={<RiderOrdersPage />} />
        </Routes>
      </MemoryRouter>,
    );
    const card = await screen.findByTestId('delivery-card');
    expect(screen.getAllByTestId('delivery-card')).toHaveLength(1); // dine-in orders are not for riders
    expect(card.textContent).toContain('5 Kampala Road, Kampala');
    expect(card.textContent).toContain('Note: Blue gate');
    expect(within(card).getByRole('link', { name: /Call customer/ }).getAttribute('href')).toBe('tel:+256700000001');
    await user.click(within(card).getByRole('button', { name: 'Mark delivered' }));
    await user.click(await screen.findByRole('button', { name: 'Delivered' }));
    expect(await screen.findByText('Nothing to deliver')).toBeTruthy();
    const saved = JSON.parse(window.localStorage.getItem(MOCK_ORDERS_STORAGE_KEY)!).orders.find((o: { id: string }) => o.id === 'd1');
    expect(saved.status).toBe('COMPLETED');
  });
});
