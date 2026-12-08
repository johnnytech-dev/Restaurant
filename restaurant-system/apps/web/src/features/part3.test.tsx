/**
 * Part 3: service worker caching rules, offline banner and disabled payment, offline cart edits,
 * the language switch, analytics consent and privacy, the install card and web error tracking.
 */
import { DEFAULT_PRICING, ORDER_NUMBER_START, formatPublicId } from '@studio-cafe/shared';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { useCartStore } from '@/features/cart/cart.store';
import { cartApi } from '@/features/cart/services/cartService';
import PaymentPage from '@/features/checkout/pages/PaymentPage';
import { MOCK_ORDERS_STORAGE_KEY } from '@/features/orders/services/orders.mock';
import { changeLanguage, EXAMPLE_LANGUAGES, getLanguage, LANGUAGE_KEY, PRODUCTION_LANGUAGES, resources, t } from '@/i18n';
import { configureAnalytics, CONSENT_KEY, sanitizePath, sanitizeProps, setConsent, track, trackPageView, useAnalyticsStore } from '@/lib/analytics';
import { ApiError } from '@/lib/apiClient';
import { captureException, configureErrorTracking, setOrderTag } from '@/lib/errorTracking';
import { formatCents } from '@/lib/format';
import { setOnline, useOnlineStore } from '@/lib/online';
import { ConnectionBanner } from '@/pwa/AppChrome';
import { ConsentBanner } from '@/pwa/ConsentBanner';
import { InstallCard } from '@/pwa/InstallCard';
import { COMPLETED_KEY, DISMISSED_KEY, installMode, usePwaStore, VISITS_KEY } from '@/pwa/pwa';
import { isCacheable, strategyFor } from '@/pwa/swRoutes';

import { BRAND } from '@studio-cafe/shared';
const ORIGIN = 'https://studio-cafe.example';

beforeEach(() => {
  setOnline(true);
  changeLanguage('en');
  useCartStore.setState({ items: [], pending: [], fulfillment: 'DINE_IN', pricing: DEFAULT_PRICING, syncing: false });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  configureAnalytics({ provider: 'none', transport: null });
  useAnalyticsStore.setState({ consent: null });
});

// ---------------------------------------------------------------- service worker
describe('service worker caching rules', () => {
  const get = (url: string, extra: Partial<{ mode: string; hasAuthorization: boolean }> = {}) => strategyFor({ method: 'GET', url, ...extra }, ORIGIN);

  it('never caches private routes, POSTs, authorized requests or receipt links', () => {
    for (const url of ['/api/orders', '/api/orders/SC-8001', '/api/payments/1/status', '/api/cart', '/api/cart/items', '/api/auth/me', '/api/users/me/addresses', '/api/admin/overview', '/api/kitchen/orders']) {
      expect(get(url), url).toBe('network-only');
    }
    expect(get('/api/orders/1?token=abc')).toBe('network-only');
    expect(get('/api/menu/items', { hasAuthorization: true })).toBe('network-only');
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) expect(strategyFor({ method, url: '/api/menu/items' }, ORIGIN)).toBe('network-only');
    expect(get('/api/something-new')).toBe('network-only'); // only allowlisted public API data is ever cached
    expect(get('https://other.example/app.js')).toBe('network-only');
    expect(get('/socket.io/?EIO=4')).toBe('network-only');
  });

  it('network-first for public menu data, stale-while-revalidate for photos, app shell for pages', () => {
    expect(get('/api/menu/items')).toBe('network-first');
    expect(get('/api/menu/items/smoked-wagyu-burger')).toBe('network-first');
    expect(get('/api/menu/categories')).toBe('network-first');
    expect(get('/api/restaurant')).toBe('network-first');
    expect(get('/api/ratings/summary')).toBe('network-first');
    expect(get('/images/menu/smoked-wagyu-burger-480.webp')).toBe('stale-while-revalidate');
    expect(get('/api/uploads/menu/abc.webp')).toBe('stale-while-revalidate');
    expect(get('/orders/123', { mode: 'navigate' })).toBe('app-shell');
    expect(get('/assets/index-abc.js')).toBe('cache-first');
  });

  it('refuses to store private, no-store or cookie-setting responses', () => {
    const res = (headers: Record<string, string>, ok = true) => ({ ok, type: 'basic', headers: new Headers(headers) });
    expect(isCacheable(res({}))).toBe(true);
    expect(isCacheable(res({ 'cache-control': 'private, no-store' }))).toBe(false);
    expect(isCacheable(res({ 'cache-control': 'no-store' }))).toBe(false);
    expect(isCacheable(res({}, false))).toBe(false);
    // Cross-origin responses: only in the font cache.
    expect(isCacheable({ ok: true, type: 'cors', headers: new Headers() })).toBe(false);
    expect(isCacheable({ ok: true, type: 'cors', headers: new Headers() }, true)).toBe(true);
    expect(isCacheable({ ok: false, type: 'opaque', headers: new Headers() })).toBe(false);
    expect(isCacheable({ ok: false, type: 'opaque', headers: new Headers() }, true)).toBe(true);
  });

  it('fonts are kept (stale-while-revalidate); file URLs and /api never fall back to the app shell', () => {
    expect(get('https://fonts.googleapis.com/css2?family=Inter')).toBe('font');
    expect(get('https://fonts.gstatic.com/s/inter/v13/a.woff2')).toBe('font');
    expect(get('/menu', { mode: 'navigate' })).toBe('app-shell');
    expect(get('/menu?table=04', { mode: 'navigate' })).toBe('app-shell');
    expect(get('/report.pdf', { mode: 'navigate' })).toBe('network-only');
    expect(get('/api/orders', { mode: 'navigate' })).toBe('network-only');
    for (const url of ['/admin', '/kitchen', '/rider', '/cart', '/orders/SC-8001']) expect(get(url, { mode: 'navigate' }), url).toBe('app-shell'); // static index.html only, no data
  });

  it('the worker itself: private API calls are left to the network and nothing is stored', async () => {
    const listeners: Record<string, (e: unknown) => void> = {};
    vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: (e: unknown) => void) => {
      listeners[type] = fn;
    }) as typeof window.addEventListener);
    const stored: string[] = [];
    const cache = { put: vi.fn(async (req: Request) => void stored.push(new URL(req.url).pathname)), keys: async () => [], delete: async () => true, addAll: async () => undefined };
    vi.stubGlobal('caches', { open: async () => cache, match: async () => undefined, keys: async () => [], delete: async () => true });
    vi.stubGlobal('__SW_VERSION__', 'test');
    vi.stubGlobal('__PRECACHE__', ['/index.html']);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })));
    vi.resetModules();
    await import('@/pwa/sw');

    const dispatch = async (url: string, method = 'GET') => {
      const respondWith = vi.fn();
      listeners.fetch({ request: new Request(new URL(url, window.location.origin), { method }), respondWith });
      if (respondWith.mock.calls[0]) await respondWith.mock.calls[0][0];
      await new Promise((r) => setTimeout(r, 0));
      return respondWith.mock.calls.length > 0;
    };
    expect(await dispatch('/api/orders/SC-8001')).toBe(false);
    expect(await dispatch('/api/cart')).toBe(false);
    expect(await dispatch('/api/payments/1/pay', 'POST')).toBe(false);
    expect(await dispatch('/api/auth/me')).toBe(false);
    expect(stored).toEqual([]);
    expect(await dispatch('/api/menu/items')).toBe(true);
    expect(stored).toEqual(['/api/menu/items']);
  });
});

// ---------------------------------------------------------------- offline
function seedUnpaidOrder() {
  const now = new Date().toISOString();
  const order = {
    id: 'order-unpaid',
    publicId: formatPublicId(ORDER_NUMBER_START),
    idempotencyKey: 'k',
    status: 'PENDING_PAYMENT',
    fulfillmentType: 'DINE_IN',
    tableNumber: '04',
    deliveryAddress: null,
    contactPhone: '+256700000001',
    subtotalCents: 600_000,
    taxCents: 0,
    serviceFeeCents: 0,
    deliveryFeeCents: 0,
    totalCents: 600_000,
    items: [{ id: 'l', menuItemId: 'cold-brew-tonic', name: 'Cold Brew Tonic', optionName: null, notes: '', quantity: 1, unitPriceCents: 600_000, prepTimeMin: 3, stationLabel: null }],
    payment: { id: 'p', provider: null, status: 'PENDING', amountCents: 600_000, transactionRef: null, cardBrand: null, cardLast4: null, mobileProvider: null, mobileNumberMasked: null, paidAt: null, failureReason: null, updatedAt: now },
    createdAt: now,
    confirmedAt: null,
    preparingAt: null,
    readyAt: null,
    completedAt: null,
    cancelledAt: null,
    timeline: [{ status: 'PENDING_PAYMENT', at: now }],
    customerRating: null,
    ratingComment: null,
    autoAdvance: false,
  };
  window.localStorage.setItem(MOCK_ORDERS_STORAGE_KEY, JSON.stringify({ lastNumber: ORDER_NUMBER_START, orders: [order] }));
}

describe('offline', () => {
  it('shows "You\'re offline. Reconnecting…" as soon as the connection drops, and hides it on recovery', async () => {
    render(<ConnectionBanner />);
    expect(screen.queryByTestId('offline-banner')).toBeNull();
    act(() => void window.dispatchEvent(new Event('offline')));
    expect(screen.getByTestId('offline-banner').textContent).toBe("You're offline. Reconnecting…"); // immediately, well within 2 s
    act(() => void window.dispatchEvent(new Event('online')));
    expect(screen.queryByTestId('offline-banner')).toBeNull();
  });

  it('disables Place order / Pay with a reason while offline', async () => {
    const user = userEvent.setup();
    seedUnpaidOrder();
    render(
      <MemoryRouter initialEntries={['/payment/order-unpaid']}>
        <Routes>
          <Route path="/payment/:orderId" element={<PaymentPage />} />
        </Routes>
      </MemoryRouter>,
    );
    await user.click(await screen.findByRole('radio', { name: /Pay at counter/ }, { timeout: 4000 }));
    const button = () => screen.getByRole('button', { name: 'Place order' }) as HTMLButtonElement;
    await waitFor(() => expect(button().disabled).toBe(false));

    act(() => setOnline(false));
    expect(button().disabled).toBe(true);
    expect(screen.getByTestId('offline-pay-reason').textContent).toContain("You're offline. Reconnect to pay and place your order.");
    act(() => setOnline(true));
    expect(button().disabled).toBe(false);
    expect(screen.queryByTestId('offline-pay-reason')).toBeNull();
  });

  it('keeps cart edits made offline and sends them when the connection returns', async () => {
    const offline = new ApiError(0, 'We could not connect.', 'NETWORK_ERROR');
    const add = vi.spyOn(cartApi, 'add').mockRejectedValueOnce(offline);
    act(() => setOnline(false));
    await useCartStore.getState().add({
      menuItemId: 'cold-brew-tonic',
      quantity: 2,
      preview: { name: 'Cold Brew Tonic', imageUrl: null, category: 'drinks', unitPriceCents: 600_000, portionOptionName: null },
    });
    expect(useCartStore.getState().items.map((l) => [l.name, l.quantity])).toEqual([['Cold Brew Tonic', 2]]); // still in the bag
    expect(useCartStore.getState().pending).toHaveLength(1);

    act(() => setOnline(true)); // reconnect: the queued add is replayed
    await waitFor(() => expect(useCartStore.getState().pending).toHaveLength(0), { timeout: 4000 });
    expect(add).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(useCartStore.getState().items.map((l) => [l.menuItemId, l.quantity])).toEqual([['cold-brew-tonic', 2]]));
  });

  it('a real error (not a lost connection) still rolls back', async () => {
    vi.spyOn(cartApi, 'add').mockRejectedValueOnce(new ApiError(409, 'Sold out', 'ITEM_UNAVAILABLE'));
    await expect(
      useCartStore.getState().add({ menuItemId: 'x', quantity: 1, preview: { name: 'X', imageUrl: null, category: 'mains', unitPriceCents: 1, portionOptionName: null } }),
    ).rejects.toThrow('Sold out');
    expect(useCartStore.getState().pending).toEqual([]);
  });
});

// ---------------------------------------------------------------- language
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? sourceFiles(p) : /\.tsx?$/.test(f) && !/\.test\./.test(f) ? [p] : [];
  });
}

describe('language switch', () => {
  it('persists the choice per device and falls back to English for missing keys', async () => {
    const user = userEvent.setup();
    render(<LanguageSwitcher />);
    expect([...(screen.getByTestId('language-select') as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['English', 'Luganda', 'Kiswahili']);
    await user.selectOptions(screen.getByLabelText('Language'), 'sw');
    expect(getLanguage()).toBe('sw');
    expect(window.localStorage.getItem(LANGUAGE_KEY)).toBe('sw');
    expect(document.documentElement.lang).toBe('sw');
    expect(t('landingPage.viewTheMenu')).toBe('Tazama menyu');
    expect(t('cartPage.goToCheckout')).toBe(resources.en['cartPage.goToCheckout']); // not translated yet: English

    // A fresh page load reads the saved language.
    vi.resetModules();
    const reloaded = await import('@/i18n');
    expect(reloaded.getLanguage()).toBe('sw');
  });

  it('formats money with Intl for other languages and keeps English output unchanged', () => {
    changeLanguage('en');
    expect(formatCents(28_000)).toBe('UGX 28,000');
    changeLanguage('sw');
    expect(formatCents(28_000)).toMatch(/UGX\s?28[,.\s]000/);
  });

  it('every key in en.json exists in production locales (example locales only warn)', () => {
    const keys = Object.keys(resources.en);
    for (const lang of PRODUCTION_LANGUAGES) {
      const missing = keys.filter((k) => !(k in resources[lang]));
      expect(missing, `missing in ${lang}.json`).toEqual([]);
    }
    for (const lang of EXAMPLE_LANGUAGES) {
      const missing = keys.filter((k) => !(k in resources[lang]));
      if (missing.length) console.warn(`[i18n] ${lang}.json is an example locale: ${missing.length} of ${keys.length} keys fall back to English.`);
      const unknown = Object.keys(resources[lang]).filter((k) => !(k in resources.en));
      expect(unknown, `${lang}.json has keys that en.json doesn't`).toEqual([]);
    }
  });

  it('every t("…") key used in the code exists in en.json', () => {
    const used = new Set<string>();
    for (const file of sourceFiles(path.resolve(__dirname, '..'))) {
      const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''); // ignore comments
      for (const m of code.matchAll(/\bt\('([a-zA-Z0-9]+\.[a-zA-Z0-9_]+)'/g)) used.add(m[1]);
    }
    expect([...used].filter((k) => !(k in resources.en))).toEqual([]);
    expect(used.size).toBeGreaterThan(300);
  });
});

// ---------------------------------------------------------------- analytics
describe('analytics', () => {
  it('sends nothing before consent (GA4), page views and events after Accept, nothing after Decline', async () => {
    const sent: unknown[][] = [];
    configureAnalytics({ provider: 'ga4', id: 'G-TEST', transport: (...a) => void sent.push(a) });
    useAnalyticsStore.setState({ consent: null });
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ConsentBanner />
      </MemoryRouter>,
    );
    trackPageView('/menu');
    track('add_to_cart', { item_id: 'cold-brew-tonic', quantity: 1 });
    expect(sent).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Accept' }));
    expect(window.localStorage.getItem(CONSENT_KEY)).toBe('granted');
    expect(screen.queryByTestId('consent-banner')).toBeNull();
    trackPageView('/orders/3f2c9a1e-1234-4abc-8def-0123456789ab/receipt?token=secret');
    track('add_to_cart', { item_id: 'cold-brew-tonic', quantity: 1, value_cents: 600_000 });
    expect(sent).toEqual([
      ['pageview', '/orders/:id/receipt', {}],
      ['event', 'add_to_cart', { item_id: 'cold-brew-tonic', quantity: 1, value_cents: 600_000 }],
    ]);

    setConsent('denied');
    track('order_completed', { fulfillment: 'DINE_IN' });
    expect(sent).toHaveLength(2);
  });

  it('never includes names, phone numbers, emails or card data', () => {
    const props = sanitizeProps('payment_failed', {
      method: 'CARD',
      reason: 'declined',
      name: 'Ama Mensah',
      phone: '+256700000000',
      email: 'ama@example.com',
      card: '4242 4242 4242 4242',
    });
    expect(props).toEqual({ method: 'CARD', reason: 'declined' });
    // Allowed keys still drop values that look personal.
    expect(sanitizeProps('add_to_cart', { item_id: 'ama@example.com', quantity: 1 })).toEqual({ quantity: 1 });
    expect(sanitizeProps('qr_table_scanned', { table: '+256 700 000 000' })).toEqual({});
    expect(sanitizePath('/orders/SC-8001/receipt?token=x#y')).toBe('/orders/:order/receipt');
  });
});

// ---------------------------------------------------------------- install card
describe('install prompt', () => {
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
  const ANDROID = 'Mozilla/5.0 (Linux; Android 15) Chrome/131 Mobile';

  it('appears after a completed order or a second visit; iOS gets the Share steps, Android the native prompt', () => {
    expect(installMode({ installEvent: null }, Date.now(), IPHONE)).toBeNull(); // first visit, no order yet
    window.localStorage.setItem(VISITS_KEY, '2');
    expect(installMode({ installEvent: null }, Date.now(), IPHONE)).toBe('ios');
    expect(installMode({ installEvent: null }, Date.now(), ANDROID)).toBeNull(); // no prompt from the browser yet
    expect(installMode({ installEvent: {} as never }, Date.now(), ANDROID)).toBe('native');
    window.localStorage.removeItem(VISITS_KEY);
    window.localStorage.setItem(COMPLETED_KEY, '1');
    expect(installMode({ installEvent: null }, Date.now(), IPHONE)).toBe('ios');
  });

  it('"Not now" hides it for 30 days', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(COMPLETED_KEY, '1');
    usePwaStore.setState({ installEvent: { prompt: async () => undefined, userChoice: Promise.resolve({ outcome: 'accepted' }) } as never });
    render(<InstallCard />);
    expect(screen.getByRole('heading', { name: `Install ${BRAND.name} for faster ordering` })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByTestId('install-card')).toBeNull();
    const dismissedAt = Number(window.localStorage.getItem(DISMISSED_KEY));
    expect(installMode({ installEvent: {} as never }, dismissedAt + 29 * 86_400_000)).toBeNull();
    expect(installMode({ installEvent: {} as never }, dismissedAt + 31 * 86_400_000)).toBe('native');
    usePwaStore.setState({ installEvent: null });
  });
});

// ---------------------------------------------------------------- error tracking
describe('web error tracking', () => {
  it('is off without VITE_SENTRY_DSN; with it, sends the order number and role tags but no personal data', () => {
    const bodies: string[] = [];
    configureErrorTracking({ dsn: undefined, transport: (_u, b) => void bodies.push(b) });
    captureException(new Error('x'));
    expect(bodies).toEqual([]);

    configureErrorTracking({ dsn: 'https://pk@o1.ingest.sentry.io/7', transport: (_u, b) => void bodies.push(b) });
    setOrderTag('SC-8001');
    captureException(new Error('Payment failed for +256 700 000 000 (ama@example.com)'));
    const event = JSON.parse(bodies[0].split('\n')[2]);
    expect(event.tags).toEqual({ role: 'GUEST', order: 'SC-8001' });
    expect(bodies[0]).not.toMatch(/700 000 000|ama@example\.com/);
    setOrderTag(null);
    configureErrorTracking({ dsn: undefined });
  });
});

// keep the online store import used (offline banner reads it)
void useOnlineStore;
