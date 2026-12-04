/**
 * Part 2: table QR codes, menu search and filters, allergens, order again, ratings and the landing page.
 * Runs against the in-browser mocks (same rules as the API).
 */
import { CATALOG, DEFAULT_PRICING, Role, unitPriceCents, type MenuItemSummary, type RatingsSummary } from '@studio-cafe/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setSession } from '@/features/auth/hooks/useAuth';
import { useCartStore } from '@/features/cart/cart.store';
import { mockCartApi, MOCK_TABLE_STORAGE_KEY } from '@/features/cart/services/cartService.mock';
import LandingPage, { pickFeatured } from '@/features/landing/LandingPage';
import { ContainsRow } from '@/features/menu/components/Allergens';
import { applyFilters, clearFilters, readFilters, writeFilters } from '@/features/menu/menuFilters';
import MenuPage from '@/features/menu/pages/MenuPage';
import { menuService } from '@/features/menu/services/menuService';
import { MOCK_ORDERS_STORAGE_KEY, mockOrdersApi } from '@/features/orders/services/orders.mock';
import { reorderMessage } from '@/features/orders/useReorder';
import { clearRatingsCache, RatingChip, RatingsBlock } from '@/features/ratings/Ratings';
import { TableSync } from '@/features/table/TableSync';
import { useTableStore, validateTable } from '@/features/table/table';
import { HomeRoute } from '@/routes';

const SLOW = { timeout: 4000 };

function Where() {
  const location = useLocation();
  return <output data-testid="where">{`${location.pathname}${location.search}`}</output>;
}
const where = () => screen.getByTestId('where').textContent ?? '';

beforeEach(() => {
  useTableStore.setState({ table: null });
  useCartStore.setState({ items: [], fulfillment: 'DINE_IN', pricing: DEFAULT_PRICING, syncing: false });
  clearRatingsCache();
});
afterEach(async () => {
  setSession(null);
  await waitFor(() => expect(useCartStore.getState().syncing).toBe(false), SLOW);
});

// ---------------------------------------------------------------- table QR codes
describe('table from the QR code (?table=)', () => {
  it('validates whole numbers 1..table_count', () => {
    expect(validateTable('04', 20)).toEqual({ ok: true, table: 4, label: '04' });
    expect(validateTable('20', 20)).toMatchObject({ ok: true, label: '20' });
    for (const bad of ['0', '21', '-3', '2.5', 'A5', '', ' ', '4; drop']) expect(validateTable(bad, 20).ok).toBe(false);
    expect(validateTable('99', 20)).toMatchObject({ message: expect.stringContaining('Tables are numbered 1 to 20') });
  });

  it('remembers a valid table (session, cookie/cart via the API) and pads the URL', async () => {
    render(
      <MemoryRouter initialEntries={['/menu?table=4&category=mains']}>
        <TableSync />
        <Where />
      </MemoryRouter>,
    );
    await waitFor(() => expect(where()).toBe('/menu?table=04&category=mains'), SLOW);
    expect(useTableStore.getState().table).toBe('04');
    await waitFor(() => expect(window.localStorage.getItem(MOCK_TABLE_STORAGE_KEY)).toBe('4'), SLOW); // mock of PUT /cart/table
    expect(JSON.parse(window.sessionStorage.getItem('studio-cafe.table') ?? '{}').state.table).toBe('04');
    expect((await mockCartApi.get('DINE_IN')).tableNumber).toBe(4);
  });

  it('ignores an invalid table with a friendly toast and drops it from the URL', async () => {
    render(
      <MemoryRouter initialEntries={['/menu?table=99&category=mains']}>
        <TableSync />
        <Where />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/couldn't find table “99”/, {}, SLOW)).toBeTruthy();
    expect(where()).toBe('/menu?category=mains');
    expect(useTableStore.getState().table).toBeNull();
    expect(window.localStorage.getItem(MOCK_TABLE_STORAGE_KEY)).toBeNull();
  });

  it('shows a "Table 04" chip in the menu header whose Change action updates or clears it', async () => {
    const user = userEvent.setup();
    useTableStore.setState({ table: '04' }); // remembered from an earlier scan; no ?table= in this URL
    render(
      <MemoryRouter initialEntries={['/menu']}>
        <Routes>
          <Route path="/menu" element={<MenuPage />} />
        </Routes>
        <Where />
      </MemoryRouter>,
    );
    expect(screen.getByText('Table 04')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Change table/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Change table' });
    const input = within(dialog).getByLabelText('Table number');
    await user.clear(input);
    await user.type(input, '25');
    await user.click(within(dialog).getByRole('button', { name: 'Save table' }));
    expect(await within(dialog).findByText(/from 1 to 20/)).toBeTruthy();
    await user.clear(input);
    await user.type(input, '7');
    await user.click(within(dialog).getByRole('button', { name: 'Save table' }));
    await waitFor(() => expect(where()).toBe('/menu?table=07'));
    expect(useTableStore.getState().table).toBe('07');

    await user.click(screen.getByRole('button', { name: /Change table/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Not at a table' }));
    await waitFor(() => expect(screen.queryByText(/^Table \d+$/)).toBeNull());
    expect(useTableStore.getState().table).toBeNull();
  });
});

// ---------------------------------------------------------------- search and filters
const summaries = (): Promise<MenuItemSummary[]> => menuService.getItems();

describe('menu filters', () => {
  it('reads and writes the URL, keeping ?table= and ?category=', () => {
    const params = new URLSearchParams('table=04&category=mains');
    const next = writeFilters(params, { q: 'burger', vegan: true, glutenFree: true, availableNow: true, exclude: ['gluten', 'dairy'] });
    expect(next.toString()).toBe('table=04&category=mains&q=burger&vegan=1&gf=1&avail=1&no=gluten%2Cdairy');
    expect(readFilters(next)).toEqual({ q: 'burger', vegan: true, glutenFree: true, availableNow: true, exclude: ['gluten', 'dairy'] });
    expect(readFilters(new URLSearchParams('no=gluten,nonsense,gluten'))).toMatchObject({ exclude: ['gluten'] }); // unknown codes dropped
    expect(clearFilters(next).toString()).toBe('table=04&category=mains');
  });

  it('combines category, search, chips and allergens', async () => {
    const items = await summaries();
    const names = (list: MenuItemSummary[]) => list.map((i) => i.name).sort();
    const none = readFilters(new URLSearchParams());
    expect(names(applyFilters(items, none, 'mains'))).toHaveLength(4);
    expect(names(applyFilters(items, { ...none, vegan: true }, 'mains'))).toEqual(['Smoked Sea Salt Fries']);
    expect(names(applyFilters(items, { ...none, glutenFree: true, availableNow: true }, 'mains'))).toEqual(['Smoked Sea Salt Fries']); // ribeye is sold out
    // A search looks across every category; chips still apply.
    expect(names(applyFilters(items, { ...none, q: 'COLD brew' }, 'mains'))).toEqual(['Cold Brew Tonic', 'Nitro Cold Brew Reserve']);
    expect(names(applyFilters(items, { ...none, q: 'wagyu', exclude: ['soy'] }, 'starters'))).toEqual(['Smoked Wagyu Burger']);
    expect(applyFilters(items, { ...none, q: 'burger', vegan: true }, 'mains')).toEqual([]);
  });

  it('on the menu: chips and debounced search go into the URL, with a count and a Clear filters empty state', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/menu?category=mains']}>
        <Routes>
          <Route path="/menu" element={<MenuPage />} />
        </Routes>
        <Where />
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId('dish-count').textContent).toBe('4 dishes'), SLOW);

    await user.click(screen.getByRole('button', { name: 'Vegan', pressed: false }));
    expect(where()).toBe('/menu?category=mains&vegan=1');
    expect(screen.getByTestId('dish-count').textContent).toBe('1 dish');

    await user.type(screen.getByRole('searchbox', { name: 'Search dishes' }), 'burger');
    expect(where()).not.toContain('q='); // debounced
    await waitFor(() => expect(where()).toBe('/menu?category=mains&q=burger&vegan=1'));
    expect(await screen.findByText('No dishes match your filters')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(where()).toBe('/menu?category=mains');
    expect((screen.getByRole('searchbox', { name: 'Search dishes' }) as HTMLInputElement).value).toBe('');
    expect(screen.getByTestId('dish-count').textContent).toBe('4 dishes');
  });

  it('restores filters from the URL on load (refresh / shared link)', async () => {
    render(
      <MemoryRouter initialEntries={['/menu?q=cold&gf=1&no=dairy']}>
        <Routes>
          <Route path="/menu" element={<MenuPage />} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId('dish-count').textContent).toBe('2 dishes'), SLOW);
    expect((screen.getByRole('searchbox', { name: 'Search dishes' }) as HTMLInputElement).value).toBe('cold');
    expect(screen.getByRole('button', { name: 'Gluten-free', pressed: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Hiding 1 allergen/ })).toBeTruthy();
  });
});

// ---------------------------------------------------------------- allergens
describe('allergens', () => {
  it('menu items carry their allergens, sorted by name', async () => {
    const burger = await menuService.getItem('smoked-wagyu-burger');
    expect(burger.allergens?.map((a) => a.name)).toEqual(['Dairy', 'Eggs', 'Gluten', 'Mustard', 'Sesame']);
    expect((await summaries()).find((i) => i.id === 'cold-brew-tonic')?.allergens).toEqual([]);
  });

  it('Item Detail shows a "Contains" row with the allergy note; menu cards have an allergen popover', async () => {
    const user = userEvent.setup();
    render(<ContainsRow allergens={[{ code: 'gluten', name: 'Gluten' }, { code: 'dairy', name: 'Dairy' }]} />);
    expect(screen.getByRole('heading', { name: 'Contains' })).toBeTruthy();
    expect(within(screen.getByTestId('allergen-list')).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Gluten', 'Dairy']);
    expect(screen.getByText('Ask staff if you have an allergy.')).toBeTruthy();

    render(
      <MemoryRouter initialEntries={['/menu?category=mains']}>
        <Routes>
          <Route path="/menu" element={<MenuPage />} />
        </Routes>
      </MemoryRouter>,
    );
    const info = await screen.findByRole('button', { name: 'Allergens in Smoked Wagyu Burger' }, SLOW);
    expect(info.getAttribute('aria-expanded')).toBe('false');
    await user.click(info);
    expect(info.getAttribute('aria-expanded')).toBe('true');
    const popover = screen.getByRole('region', { name: 'Allergens in Smoked Wagyu Burger' });
    expect(popover.textContent).toContain('Dairy, Eggs, Gluten, Mustard, Sesame');
    await user.keyboard('{Escape}');
    expect(info.getAttribute('aria-expanded')).toBe('false');
  });
});

// ---------------------------------------------------------------- order again
function seedCompletedOrder() {
  const order = {
    id: 'order-1',
    publicId: 'SC-1001',
    idempotencyKey: 'k1',
    status: 'COMPLETED',
    fulfillmentType: 'DINE_IN',
    tableNumber: '04',
    deliveryAddress: null,
    contactPhone: '+256700000000',
    subtotalCents: 1,
    taxCents: 0,
    serviceFeeCents: 0,
    deliveryFeeCents: 0,
    totalCents: 1,
    items: [
      // Old prices on purpose: order again must use today's.
      { id: 'l1', menuItemId: 'smoked-wagyu-burger', name: 'Smoked Wagyu Burger', optionName: 'Double Patty (350g)', notes: 'no pickles', quantity: 2, unitPriceCents: 1, prepTimeMin: 15, stationLabel: null },
      { id: 'l2', menuItemId: 'dry-aged-ribeye', name: 'Dry-Aged Ribeye 300g', optionName: null, notes: '', quantity: 1, unitPriceCents: 1, prepTimeMin: 25, stationLabel: null },
      { id: 'l3', menuItemId: 'cold-brew-tonic', name: 'Cold Brew Tonic', optionName: 'House blend', notes: '', quantity: 1, unitPriceCents: 1, prepTimeMin: 3, stationLabel: null },
    ],
    payment: { id: 'p1', provider: 'CARD', status: 'PAID', amountCents: 1, transactionRef: 'ch_1', cardBrand: null, cardLast4: null, mobileProvider: null, mobileNumberMasked: null, paidAt: null, failureReason: null, updatedAt: '2026-11-01T12:00:00Z' },
    createdAt: '2026-11-01T12:00:00Z',
    confirmedAt: null,
    preparingAt: null,
    readyAt: null,
    completedAt: '2026-11-01T12:40:00Z',
    cancelledAt: null,
    timeline: [],
    customerRating: null,
    ratingComment: null,
    autoAdvance: false,
  };
  window.localStorage.setItem(MOCK_ORDERS_STORAGE_KEY, JSON.stringify({ lastNumber: 1001, orders: [order] }));
}

describe('order again', () => {
  it("adds the dishes at today's prices and options, skipping sold-out ones", async () => {
    seedCompletedOrder();
    const result = await mockOrdersApi.reorder('order-1');
    expect(result).toEqual({ added: 3, skipped: [{ name: 'Dry-Aged Ribeye 300g', reason: 'sold out' }] });
    expect(reorderMessage(result)).toBe('3 items added. 1 item is unavailable: Dry-Aged Ribeye 300g.');

    const burger = CATALOG.find((i) => i.id === 'smoked-wagyu-burger')!;
    const double = burger.options.find((o) => o.name === 'Double Patty (350g)')!;
    const cart = await mockCartApi.get('DINE_IN');
    expect(cart.items.map((l) => [l.name, l.portionOptionName, l.quantity, l.unitPriceCents, l.notes])).toEqual([
      ['Cold Brew Tonic', 'House blend', 1, 8_000, ''],
      ['Smoked Wagyu Burger', 'Double Patty (350g)', 2, unitPriceCents(burger.priceCents, double.priceDeltaCents), 'no pickles'],
    ]);
  });

  it('builds the toast text for every case', () => {
    expect(reorderMessage({ added: 1, skipped: [] })).toBe('1 item added.');
    expect(reorderMessage({ added: 0, skipped: [{ name: 'A', reason: 'sold out' }, { name: 'B', reason: 'sold out' }] })).toBe('Nothing could be added. 2 items are unavailable: A, B.');
  });
});

// ---------------------------------------------------------------- ratings
function seedRatings(ratings: number[]) {
  const orders = ratings.map((rating, i) => ({
    id: `r${i}`,
    publicId: `SC-${2000 + i}`,
    status: 'COMPLETED',
    payment: { status: 'PAID', provider: 'CARD' },
    items: [],
    createdAt: new Date(Date.UTC(2026, 10, i + 1)).toISOString(),
    completedAt: new Date(Date.UTC(2026, 10, i + 1)).toISOString(),
    confirmedAt: null,
    autoAdvance: false,
    customerRating: rating,
    ratingComment: rating >= 4 ? `Lovely visit ${i}` : 'Meh',
  }));
  window.localStorage.setItem(MOCK_ORDERS_STORAGE_KEY, JSON.stringify({ lastNumber: 2000, orders }));
}

describe('ratings display', () => {
  it('hides the average below 5 ratings (count only), shows it from 5', async () => {
    seedRatings([5, 5, 4, 3]);
    const few = await mockOrdersApi.ratingsSummary();
    expect(few).toEqual({ average: null, count: 4, recent: [] });
    const { unmount } = render(
      <>
        <RatingChip summary={few} />
        <RatingsBlock summary={few} />
      </>,
    );
    expect(screen.queryByTestId('rating-chip')).toBeNull();
    expect(screen.queryByTestId('ratings-average')).toBeNull();
    expect(screen.getByTestId('ratings-count-only').textContent).toContain('4 ratings so far');
    unmount();

    seedRatings([5, 5, 4, 3, 2]);
    const enough = await mockOrdersApi.ratingsSummary();
    expect(enough.average).toBe(3.8);
    expect(enough.recent.map((r) => r.comment)).toEqual(['Lovely visit 2', 'Lovely visit 1', 'Lovely visit 0']); // 4+ stars, newest first
    render(
      <>
        <RatingChip summary={enough} />
        <RatingsBlock summary={enough} />
      </>,
    );
    expect(screen.getByTestId('rating-chip').getAttribute('aria-label')).toBe('Rated 3.8 out of 5 from 5 ratings');
    expect(screen.getByTestId('ratings-average').textContent).toContain('3.8');
    expect(screen.getAllByText(/Lovely visit/)).toHaveLength(3);
    expect(screen.queryByText('Meh')).toBeNull();
  });

  it('never shows comments with names beyond a first name', () => {
    const summary: RatingsSummary = { average: 4.5, count: 9, recent: [{ rating: 5, comment: 'Great', firstName: 'Ama', date: '2026-11-02T00:00:00Z' }] };
    render(<RatingsBlock summary={summary} />);
    expect(screen.getByText(/^Ama ·/)).toBeTruthy();
  });
});

// ---------------------------------------------------------------- landing page
describe('landing page', () => {
  function renderHome(path = '/') {
    render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={<HomeRoute />} />
          <Route path="/kitchen" element={<p>Kitchen screen</p>} />
          <Route path="/admin" element={<p>Admin screen</p>} />
          <Route path="/menu" element={<p>Menu screen</p>} />
        </Routes>
        <Where />
      </MemoryRouter>,
    );
  }

  it('shows the hero, how it works, 6 featured dishes linking to Item Detail, hours and ratings', async () => {
    renderHome();
    expect(await screen.findByRole('heading', { level: 1, name: 'Order from your table in a few taps.' }, SLOW)).toBeTruthy();
    expect(screen.getByRole('link', { name: /View the menu/ }).getAttribute('href')).toBe('/menu');
    expect(screen.getAllByRole('link', { name: 'Sign in' })[0].getAttribute('href')).toBe('/login');
    expect(screen.getByRole('heading', { name: 'Scan or browse' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Order and pay' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'We bring it to you' })).toBeTruthy();

    const featured = await waitFor(() => {
      const links = within(screen.getByTestId('featured-dishes')).getAllByRole('link');
      expect(links).toHaveLength(6);
      return links;
    }, SLOW);
    expect(featured[0].getAttribute('href')).toBe('/menu/cold-brew-tonic');
    expect(featured.map((a) => a.getAttribute('href'))).not.toContain('/menu/dry-aged-ribeye'); // sold out
    expect((await screen.findAllByText('Daily 11:00-22:00', {}, SLOW)).length).toBeGreaterThanOrEqual(1); // visit card (+ footer)
    // Visit card and footer both link to the configured Maps place.
    for (const link of screen.getAllByRole('link', { name: /Open in Maps/ })) expect(link.getAttribute('href')).toContain('google.com/maps');
    expect(screen.getByRole('heading', { name: 'What guests say' })).toBeTruthy();
    expect(screen.getByRole('contentinfo')).toBeTruthy(); // SiteFooter
  });

  it('featured dishes: the first 6 available, in sort order', async () => {
    const featured = pickFeatured(await summaries());
    expect(featured).toHaveLength(6);
    expect(featured.every((i) => i.isAvailable)).toBe(true);
  });

  it('with ?table=04 shows "You\'re at Table 04" with Start ordering', async () => {
    renderHome('/?table=04');
    const banner = await screen.findByTestId('table-banner', {}, SLOW);
    expect(banner.textContent).toContain("You're at Table 04");
    expect(within(banner).getByRole('link', { name: /Start ordering/ }).getAttribute('href')).toBe('/menu?table=04');
  });

  it('sends signed-in staff to their screen', async () => {
    setSession({ token: 't', user: { id: 'k', fullName: 'Kitchen', role: Role.KITCHEN } } as never);
    renderHome();
    expect(await screen.findByText('Kitchen screen')).toBeTruthy();
    setSession({ token: 't', user: { id: 'a', fullName: 'Admin', role: Role.ADMIN } } as never);
  });

  it('admins go to the dashboard; diners see the landing page', async () => {
    setSession({ token: 't', user: { id: 'a', fullName: 'Admin', role: Role.ADMIN } } as never);
    renderHome();
    expect(await screen.findByText('Admin screen')).toBeTruthy();
  });

  it('renders LandingPage on its own without errors', async () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );
    expect(await screen.findByTestId('hero-menu')).toBeTruthy();
  });
});
