/**
 * Public site: static pages fit 375 and 1280 widths and pass axe (WCAG 2.2 AA); SEO files and tags.
 * Runs in the w375 and w1280 projects (see playwright.config.ts).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { BRAND } from '@studio-cafe/shared';
const AXE_CACHE = path.join(os.tmpdir(), 'axe-core-4.10.2.min.js');
async function axeSource(): Promise<string> {
  if (existsSync(AXE_CACHE)) return readFileSync(AXE_CACHE, 'utf8');
  const text = await (await fetch('https://cdn.jsdelivr.net/npm/axe-core@4.10.2/axe.min.js')).text();
  writeFileSync(AXE_CACHE, text);
  return text;
}

async function check(page: Page, url: string, heading: RegExp) {
  await page.goto(url);
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  await page.waitForLoadState('networkidle');
  const problems: string[] = [];
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (overflow > 1) problems.push(`${url}: horizontal overflow of ${overflow}px`);
  await page.addScriptTag({ content: await axeSource() });
  const violations = await page.evaluate(async () => {
    // @ts-expect-error injected global
    const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
    return r.violations.map((v: { id: string; nodes: { target: string[] }[] }) => `${v.id} → ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
  });
  for (const v of violations) problems.push(`${url}: axe ${v}`);
  return problems;
}

test('static pages fit the viewport and pass axe', async ({ page }, testInfo) => {
  const problems: string[] = [];
  for (const [url, heading] of [
    ['/terms', /Terms of service/],
    ['/privacy', /Privacy policy/],
    ['/refunds', /Refund policy/],
    ['/contact?order=SC-8001', /Contact us/],
    ['/faq', /Frequently asked questions/],
    ['/closed', /We're (open|closed)/],
    ['/no-such-page', /Page not found/],
  ] as const) {
    problems.push(...(await check(page, url, heading)));
  }
  expect(problems.join('\n'), `Problems at ${testInfo.project.use.viewport?.width}px`).toBe('');
});

test('SEO: titles, noindex on private screens, JSON-LD, robots.txt and sitemap.xml', async ({ page, request }) => {
  await page.goto('/faq');
  await expect(page).toHaveTitle(`FAQ | ${BRAND.name}`);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index, follow');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/faq$/);

  await page.goto('/cart');
  await expect(page).toHaveTitle(`Your cart | ${BRAND.name}`);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');

  await page.goto('/menu');
  await expect(page).toHaveTitle(`Menu | ${BRAND.name}`);
  const jsonLd = await page.locator('script[type="application/ld+json"]').first().textContent();
  expect(JSON.parse(jsonLd ?? '{}')).toMatchObject({ '@type': 'Restaurant', name: BRAND.name, menu: expect.stringMatching(/\/menu$/) });

  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain('Disallow: /checkout');
  expect(robots).toMatch(/Sitemap: https?:\/\/\S+\/sitemap\.xml/);
  const sitemap = await (await request.get('/sitemap.xml')).text();
  for (const p of ['/menu', '/terms', '/privacy', '/refunds', '/contact', '/faq']) expect(sitemap).toContain(`${p}</loc>`);
  expect(sitemap).not.toContain('/cart');
});

test('footer: phone, WhatsApp and hours from settings; fits 320/375/768/1280 and passes axe', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'w375', 'one run covers all four widths');
  test.setTimeout(180_000);
  const problems: string[] = [];
  for (const width of [320, 375, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/contact');
    const footer = page.getByTestId('site-footer');
    await footer.scrollIntoViewIfNeeded();
    await expect(footer.getByTestId('footer-phone')).toHaveText('+256 709 477 864');
    await expect(footer.getByTestId('footer-phone')).toHaveAttribute('href', 'tel:+256709477864');
    await expect(footer.getByTestId('footer-whatsapp')).toHaveAttribute('href', `https://wa.me/256709477864?text=${encodeURIComponent(`Hello ${BRAND.name}, `)}`);
    await expect(footer.getByTestId('footer-hours')).toContainText('Daily 11:00-22:00');
    await expect(footer.getByTestId('footer-copyright')).toHaveText(`© ${new Date().getFullYear()} ${BRAND.name}. All rights reserved.`);
    await expect(footer).not.toContainText('Update with your restaurant address');
    await expect(footer.getByTestId('footer-address')).toContainText('Plot 1469 Ggaba Road, Kampala');
    const maps = footer.getByRole('link', { name: /Open in Maps/ });
    await expect(maps).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\/place\//);
    await expect(maps).toHaveAttribute('target', '_blank');
    await expect(maps).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(footer.getByTestId('footer-email')).toHaveAttribute('href', 'mailto:onyangojohnsteven@gmail.com');
    await expect(footer.getByTestId('footer-social')).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 1) problems.push(`${width}px: horizontal overflow of ${overflow}px`);
    await page.addScriptTag({ content: await axeSource() });
    const violations = await page.evaluate(async () => {
      // @ts-expect-error injected global
      const r = await window.axe.run('[data-testid="site-footer"]', { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
      return r.violations.map((v: { id: string; nodes: { target: string[] }[] }) => `${v.id} → ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
    });
    problems.push(...violations.map((v: string) => `${width}px: axe ${v}`));
    await footer.screenshot({ path: testInfo.outputPath(`footer-${width}.png`) });
  }
  expect(problems.join('\n')).toBe('');
});
