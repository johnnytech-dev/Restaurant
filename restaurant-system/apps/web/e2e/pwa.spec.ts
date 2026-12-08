/**
 * Installable app on a production build (vite preview, mock API): manifest, service worker,
 * offline app shell and banner, and that nothing private ends up in the caches.
 * Runs in the "pwa" project (see playwright.config.ts).
 */
import { expect, test } from '@playwright/test';

import { BRAND } from '@studio-cafe/shared';
/** Width and height from a PNG's IHDR chunk. */
const pngSize = (body: Buffer) => `${body.readUInt32BE(16)}x${body.readUInt32BE(20)}`;

test('manifest is installable: name, start_url, standalone, theme, icons and shortcuts', async ({ request }) => {
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({
    id: '/',
    name: BRAND.name,
    short_name: BRAND.appName,
    start_url: '/menu?source=pwa',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait-primary',
    theme_color: '#FFB26B',
    background_color: '#FFFFFF',
    lang: 'en',
    categories: ['food', 'lifestyle'],
  });
  expect(manifest.icons.map((i: { sizes: string; purpose?: string }) => `${i.sizes} ${i.purpose}`)).toEqual(['192x192 any', '512x512 any', '512x512 maskable']);
  // Every icon exists, is a PNG and has the size it claims.
  for (const icon of manifest.icons) {
    const res = await request.get(icon.src);
    expect(res.ok(), icon.src).toBe(true);
    expect(icon.type).toBe('image/png');
    expect(pngSize(await res.body()), icon.src).toBe(icon.sizes);
  }
  expect(manifest.shortcuts.map((s: { name: string; url: string }) => `${s.name} ${s.url}`)).toEqual(['Menu /menu', 'My orders /orders', 'Cart /cart']);
  // The other icons the page links to.
  for (const [src, size] of [['/apple-touch-icon.png', '180x180'], ['/favicon-32.png', '32x32']] as const) {
    const res = await request.get(src);
    expect(pngSize(await res.body()), src).toBe(size);
  }
  expect((await request.get('/favicon.ico')).ok()).toBe(true);
});

test('Chrome finds no installability errors and the page has the install meta tags', async ({ page }) => {
  await page.goto('/menu');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = (await cdp.send('Page.getInstallabilityErrors')) as { installabilityErrors: { errorId: string }[] };
  expect(installabilityErrors.map((e) => e.errorId)).toEqual([]);
  const { errors: manifestErrors } = (await cdp.send('Page.getAppManifest')) as { errors: { message: string; critical: number }[] };
  expect(manifestErrors.filter((e) => e.critical)).toEqual([]);
  const meta = (name: string) => page.locator(`meta[name="${name}"]`).getAttribute('content');
  expect(await meta('apple-mobile-web-app-capable')).toBe('yes');
  expect(await meta('mobile-web-app-capable')).toBe('yes');
  expect(await meta('apple-mobile-web-app-title')).toBe(BRAND.name);
  expect(await meta('theme-color')).toBe('#FFB26B');
  expect(await meta('viewport')).toContain('viewport-fit=cover');
  expect(await page.locator('link[rel="manifest"]').getAttribute('href')).toBe('/manifest.webmanifest');
});

test('service worker: precaches the shell, works offline, never caches private data', async ({ page, context }) => {
  await page.goto('/menu');
  await expect(page.getByRole('heading', { level: 1, name: 'Menu' })).toBeAttached();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload(); // now controlled by the worker
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await expect(page.getByTestId('dish-count')).toHaveText(/\d+ dishes/);
  // Menu photos are cached as they're shown (stale-while-revalidate).
  await expect
    .poll(() => page.evaluate(async () => (await (await caches.open('studio-cafe-images-v1')).keys()).length), { timeout: 15_000 })
    .toBeGreaterThan(0);

  // Offline: banner within 2 s, the app shell still loads, the cached menu still browses.
  await context.setOffline(true);
  await expect(page.getByTestId('offline-banner')).toBeVisible({ timeout: 2000 });
  await expect(page.getByTestId('offline-banner')).toHaveText("You're offline. Reconnecting…");
  await page.goto('/menu?category=mains');
  await expect(page.getByRole('heading', { level: 1, name: 'Menu' })).toBeAttached();
  await expect(page.getByTestId('offline-banner')).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByTestId('offline-banner')).toBeHidden();

  // No cached request is a private route.
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) urls.push(new URL(req.url).pathname + new URL(req.url).search);
    return urls;
  });
  expect(cached.length).toBeGreaterThan(50);
  expect(cached.filter((u) => /^\/api\/(orders|payments|cart|auth|users|admin|kitchen)|token=/.test(u))).toEqual([]);
});

test('cart, orders and payments are never answered from a cache', async ({ page, context }) => {
  await page.goto('/menu');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

  const PRIVATE = ['/api/cart', '/api/orders', '/api/orders/SC-8001', '/api/payments/1/status', '/api/auth/me'];
  const fromWorker: string[] = [];
  page.on('response', (res) => {
    const path = new URL(res.url()).pathname;
    if (PRIVATE.includes(path) && res.fromServiceWorker()) fromWorker.push(path);
  });
  // Online: the worker leaves them to the network (it never calls respondWith for them).
  await page.evaluate(async (urls) => {
    for (const url of urls) await fetch(url, { credentials: 'include' }).catch(() => undefined);
  }, PRIVATE);
  expect(fromWorker).toEqual([]);

  // Offline: they fail instead of coming back from a cache.
  await context.setOffline(true);
  const offline = await page.evaluate(async (urls) => {
    const out: Record<string, string> = {};
    for (const url of urls) out[url] = await fetch(url).then((r) => `served ${r.status}`, () => 'failed');
    return out;
  }, PRIVATE);
  await context.setOffline(false);
  for (const url of PRIVATE) expect(offline[url], url).toBe('failed');

  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) urls.push(new URL(req.url).pathname);
    return urls;
  });
  expect(cached.filter((u) => /^\/api\/(cart|orders|payments|auth|admin|kitchen|users)/.test(u))).toEqual([]);
});

test('offline with nothing cached for the page: the branded offline page with Try again', async ({ page, context }) => {
  await page.goto('/menu');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  // Simulate a shell that never made it into the cache.
  await page.evaluate(async () => {
    for (const name of await caches.keys()) if (name.includes('precache')) await (await caches.open(name)).delete('/index.html');
  });
  await context.setOffline(true);
  await page.goto('/orders');
  await expect(page.getByRole('heading', { name: "You're offline" })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Try again' })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole('link', { name: 'Try again' }).click();
  await expect(page).toHaveURL(/\/orders$/);
  await expect(page.getByRole('heading', { name: "You're offline" })).toBeHidden();
});
