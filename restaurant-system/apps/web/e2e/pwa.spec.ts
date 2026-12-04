/**
 * Installable app on a production build (vite preview, mock API): manifest, service worker,
 * offline app shell and banner, and that nothing private ends up in the caches.
 * Runs in the "pwa" project (see playwright.config.ts).
 */
import { expect, test } from '@playwright/test';

import { BRAND } from '@studio-cafe/shared';
test('manifest is installable: name, start_url, standalone, theme and icons', async ({ request }) => {
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ name: BRAND.name, short_name: BRAND.shortName, start_url: '/menu', display: 'standalone', theme_color: '#FFB26B', background_color: '#FFFFFF' });
  expect(manifest.icons.map((i: { sizes: string; purpose?: string }) => `${i.sizes}${i.purpose ? ` ${i.purpose}` : ''}`)).toEqual(['192x192', '512x512', '512x512 maskable']);
  for (const icon of manifest.icons) expect((await request.get(icon.src)).ok()).toBe(true);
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
