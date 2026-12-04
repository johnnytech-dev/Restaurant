/**
 * Landing page (/) at 375, 768 and 1280: no horizontal overflow, hero in place with no layout shift,
 * keyboard reachable, axe (WCAG 2.2 AA) clean; plus the QR table flow and menu filters in a real browser.
 * Runs in the w375, w768 and w1280 projects (see playwright.config.ts).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const AXE_CACHE = path.join(os.tmpdir(), 'axe-core-4.10.2.min.js');
async function axeSource(): Promise<string> {
  if (existsSync(AXE_CACHE)) return readFileSync(AXE_CACHE, 'utf8');
  const text = await (await fetch('https://cdn.jsdelivr.net/npm/axe-core@4.10.2/axe.min.js')).text();
  writeFileSync(AXE_CACHE, text);
  return text;
}

test('landing page fits, has no layout shift, works by keyboard and passes axe', async ({ page }, testInfo) => {
  const width = testInfo.project.use.viewport?.width ?? 0;
  // Record layout shifts from the very first paint.
  await page.addInitScript(() => {
    (window as unknown as { __cls: number }).__cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
        if (!entry.hadRecentInput) (window as unknown as { __cls: number }).__cls += entry.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Order from your table in a few taps.' })).toBeVisible();
  await expect(page.getByTestId('featured-dishes').getByRole('link')).toHaveCount(6);
  await page.waitForLoadState('networkidle');

  const problems: string[] = [];
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (overflow > 1) problems.push(`horizontal overflow of ${overflow}px`);

  // Hero photo: eager, high priority, real dimensions.
  const hero = page.locator('section[aria-labelledby="hero-title"] img');
  await expect(hero).toHaveAttribute('fetchpriority', 'high');
  await expect(hero).toHaveAttribute('loading', 'eager');
  expect(await hero.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);

  const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
  if (cls > 0.1) problems.push(`cumulative layout shift ${cls.toFixed(3)} (budget 0.1)`);

  // Primary action is reachable by keyboard.
  let reached = false;
  for (let i = 0; i < 12 && !reached; i++) {
    await page.keyboard.press('Tab');
    reached = await page.evaluate(() => document.activeElement?.textContent?.includes('View the menu') ?? false);
  }
  if (!reached) problems.push('"View the menu" not reachable with Tab');

  await page.addScriptTag({ content: await axeSource() });
  const violations = await page.evaluate(async () => {
    // @ts-expect-error injected global
    const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
    return r.violations.map((v: { id: string; nodes: { target: string[] }[] }) => `${v.id} → ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
  });
  problems.push(...violations.map((v: string) => `axe ${v}`));

  await page.screenshot({ path: testInfo.outputPath(`landing-${width}.png`), fullPage: true });
  expect(problems.join('\n'), `Problems at ${width}px`).toBe('');
});

test('QR code: /?table=4 remembers Table 04 across the menu; a bad table is ignored', async ({ page }) => {
  await page.goto('/?table=4');
  await expect(page.getByTestId('table-banner')).toContainText("You're at Table 04");
  await expect(page).toHaveURL(/\?table=04$/);
  await page.getByRole('link', { name: /Start ordering/ }).click();
  await expect(page).toHaveURL(/\/menu\?table=04/);
  await expect(page.getByText('Table 04', { exact: true })).toBeVisible();

  // The table survives a URL without ?table= (session), so the menu chip still shows it.
  await page.goto('/menu');
  await expect(page.getByText('Table 04', { exact: true })).toBeVisible();

  await page.goto('/menu?table=0');
  await expect(page.getByText(/couldn't find table “0”/)).toBeVisible();
  await expect(page).toHaveURL(/\/menu$/);
});

test('menu filters persist in the URL across a reload', async ({ page }) => {
  await page.goto('/menu?category=mains');
  await expect(page.getByTestId('dish-count')).toHaveText('4 dishes');
  await page.getByRole('button', { name: 'Gluten-free' }).click();
  await page.getByRole('button', { name: 'Available now' }).click();
  await expect(page).toHaveURL(/gf=1&avail=1/);
  await expect(page.getByTestId('dish-count')).toHaveText('1 dish');
  await page.reload();
  await expect(page.getByTestId('dish-count')).toHaveText('1 dish');
  await expect(page.getByRole('button', { name: 'Gluten-free' })).toHaveAttribute('aria-pressed', 'true');
});
