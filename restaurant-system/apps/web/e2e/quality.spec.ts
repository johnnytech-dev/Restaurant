/**
 * Responsive and accessibility audit. Runs once per viewport project (375 … 1920, see playwright.config.ts).
 * Walks every screen (sign-in, OTP, menu, dish, cart, checkout, payment, tracking, orders, receipt, 403,
 * kitchen, admin, rider) and checks:
 *   - no horizontal overflow at that width (the kitchen display is checked from 1024px, its target size);
 *   - on the phone (390) and laptop (1280) projects: axe-core, WCAG 2.0/2.1/2.2 A and AA rules, zero violations.
 * axe-core is downloaded once from jsDelivr (no extra npm dependency) and injected into each page.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BRAND } from '@studio-cafe/shared';
import { expect, test, type Page } from '@playwright/test';

const AXE_VERSION = '4.10.2';
const AXE_CACHE = path.join(os.tmpdir(), `axe-core-${AXE_VERSION}.min.js`);
const AXE_PROJECTS = new Set(['w390', 'w1280']);

async function axeSource(): Promise<string> {
  if (existsSync(AXE_CACHE)) return readFileSync(AXE_CACHE, 'utf8');
  const res = await fetch(`https://cdn.jsdelivr.net/npm/axe-core@${AXE_VERSION}/axe.min.js`);
  if (!res.ok) throw new Error(`Could not download axe-core (${res.status})`);
  const text = await res.text();
  writeFileSync(AXE_CACHE, text);
  return text;
}

interface Finding {
  screen: string;
  problem: string;
}

function makeAuditor(projectName: string, width: number) {
  const findings: Finding[] = [];
  const scans: { screen: string; rulesPassed: number }[] = [];
  const runAxe = AXE_PROJECTS.has(projectName);
  return {
    findings,
    scans,
    async audit(page: Page, screen: string, opts: { minWidthForOverflow?: number } = {}) {
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(400); // let entrance animations settle
      if (width >= (opts.minWidthForOverflow ?? 0)) {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (overflow > 1) findings.push({ screen, problem: `horizontal overflow of ${overflow}px` });
      }
      if (!runAxe) return;
      await page.addScriptTag({ content: await axeSource() });
      const result = await page.evaluate(async () => {
        // @ts-expect-error injected global
        const r = await window.axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
        });
        return {
          passes: r.passes.length as number,
          violations: r.violations.map((v: { id: string; help: string; nodes: { target: string[] }[] }) => ({
            id: v.id,
            help: v.help,
            targets: v.nodes.slice(0, 4).map((n) => n.target.join(' ')),
          })),
        };
      });
      // Proof that axe really checked this screen: a scan with no passing rules means nothing ran.
      if (result.passes === 0) findings.push({ screen, problem: 'axe did not run' });
      scans.push({ screen, rulesPassed: result.passes });
      for (const v of result.violations) findings.push({ screen, problem: `axe ${v.id}: ${v.help} → ${v.targets.join(' | ')}` });
    },
  };
}

async function signIn(page: Page, email: string, landing: RegExp) {
  await page.goto('/login');
  await page.getByRole('tab', { name: 'Email' }).click();
  await page.getByRole('textbox', { name: 'Email' }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('kitchen-demo-2026');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(landing);
}

test('every screen fits the viewport and passes axe (WCAG 2.2 AA)', async ({ browser }, testInfo) => {
  test.setTimeout(240_000);
  const viewport = testInfo.project.use.viewport ?? { width: 1280, height: 800 };
  const { audit, findings, scans } = makeAuditor(testInfo.project.name, viewport.width);

  // ---- Customer ----
  const customerContext = await browser.newContext({ viewport, baseURL: testInfo.project.use.baseURL });
  const page = await customerContext.newPage();

  await page.goto('/login?table=04');
  await audit(page, 'login');
  await page.getByRole('textbox', { name: 'Phone number' }).fill('772123456');
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
  await audit(page, 'verify code');
  await page.getByRole('textbox', { name: 'Digit 1 of 6' }).pressSequentially('123456');
  await expect(page).toHaveURL(/\/menu\?table=04/);
  await audit(page, 'menu');

  await page.goto('/menu/smoked-wagyu-burger?table=04');
  await expect(page.getByRole('heading', { name: 'Smoked Wagyu Burger' })).toBeVisible();
  await audit(page, 'dish detail');

  await page.goto('/menu?table=04&category=mains');
  const add = page.getByRole('button', { name: 'Add Smoked Sea Salt Fries to cart' });
  await add.click();
  await expect(page.getByTestId('cart-bar-count')).toHaveText('1 item');
  await expect(add).toBeEnabled(); // the add has been saved, so a reload keeps it
  await page.waitForLoadState('networkidle');
  await page.goto('/cart?table=04');
  await audit(page, 'cart');

  await page.goto('/checkout?table=04');
  await expect(page.getByText('Step 1 of 2')).toBeVisible();
  await audit(page, 'checkout');
  await page.getByRole('button', { name: /^Continue to payment/ }).click();
  await expect(page.getByText('Total to pay')).toBeVisible();
  await audit(page, 'payment');
  await page.getByRole('radio', { name: /^Card/ }).check({ force: true });
  await page.getByRole('textbox', { name: 'Card number' }).fill('4242424242424242');
  await page.getByRole('textbox', { name: 'Expiry (MM/YY)' }).fill('1230');
  await page.getByRole('textbox', { name: 'CVC' }).fill('123');
  await page.getByRole('textbox', { name: 'Name on card' }).fill('Ama Mensah');
  await audit(page, 'payment with card form');
  await page.getByRole('button', { name: /^Pay now/ }).click();
  await expect(page.getByRole('heading', { name: new RegExp(`^Order #${BRAND.orderPrefix}-`) })).toBeVisible({ timeout: 15_000 });
  await audit(page, 'order tracking');
  const orderPath = new URL(page.url()).pathname;

  await page.goto('/orders?table=04');
  await audit(page, 'orders');
  await page.goto(`${orderPath}/receipt?table=04`);
  await expect(page.getByRole('article', { name: 'Receipt' })).toBeVisible();
  await audit(page, 'receipt');

  await page.goto('/kitchen');
  await expect(page.getByRole('heading', { name: /have access to this page/ })).toBeVisible();
  await audit(page, '403');
  await customerContext.close();

  // ---- Staff ----
  for (const [email, landing, screen, minWidth] of [
    ['kitchen@studiocafe.test', /\/kitchen$/, 'kitchen display', 1024],
    ['admin@studiocafe.test', /\/admin$/, 'admin overview', 0],
    // Riders land on the menu after sign-in (existing routing); the audit opens their screen directly.
    ['rider@studiocafe.test', /\/menu/, 'rider placeholder', 0],
  ] as const) {
    const ctx = await browser.newContext({ viewport, baseURL: testInfo.project.use.baseURL });
    const staff = await ctx.newPage();
    await signIn(staff, email, landing);
    if (screen === 'rider placeholder') await staff.goto('/rider');
    await audit(staff, screen, { minWidthForOverflow: minWidth });
    if (screen === 'kitchen display') {
      await staff.getByRole('button', { name: 'Sold-out items' }).click();
      await expect(staff.getByRole('dialog', { name: 'Sold-out items' })).toBeVisible();
      await audit(staff, 'kitchen sold-out manager', { minWidthForOverflow: minWidth });
    }
    if (screen === 'admin overview') {
      await staff.goto('/admin/menu');
      await audit(staff, 'admin menu');
    }
    await ctx.close();
  }

  if (scans.length) {
    const summary = scans.map((x) => `${x.screen} (${x.rulesPassed} rules passed)`).join(', ');
    console.log(`[${testInfo.project.name}] axe scanned ${scans.length} screens: ${summary}`);
  }
  const report = findings.map((f) => `${f.screen}: ${f.problem}`).join('\n');
  expect(report, `Problems at ${viewport.width}px`).toBe('');
});
