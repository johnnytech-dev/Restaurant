/**
 * Full stack (real API on an in-memory database, the site in real-API mode; see playwright.config.ts):
 * an admin changes a dish price; a new order uses the new price, while an earlier receipt keeps the old one.
 */
import { expect, test, type Page } from '@playwright/test';

/** Guest at table 04 orders the fries and pays by card; returns the order id from the URL. */
async function orderFries(page: Page, price: string): Promise<string> {
  await page.goto('/menu?table=04&category=mains');
  await page.getByRole('button', { name: 'Add Smoked Sea Salt Fries to cart' }).click();
  await expect(page.getByTestId('cart-bar-subtotal')).toHaveText(price);
  await page.getByRole('link', { name: /View cart/ }).click();
  await page.getByRole('button', { name: /Go to checkout/ }).click();
  await expect(page.getByText('Table 04', { exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Contact phone' }).fill('772123456');
  const total = (await page.getByTestId('cart-total').textContent())!.trim();
  await page.getByRole('button', { name: `Continue to payment · ${total}` }).click();
  await expect(page.getByText('Total to pay')).toBeVisible();
  await page.getByText('Card', { exact: true }).click();
  await page.getByRole('textbox', { name: 'Card number' }).fill('4242 4242 4242 4242');
  await page.getByRole('textbox', { name: 'Expiry (MM/YY)' }).fill('12/30');
  await page.getByRole('textbox', { name: 'CVC' }).fill('123');
  await page.getByRole('textbox', { name: 'Name on card' }).fill('Ama Mensah');
  await page.getByRole('button', { name: `Pay now · ${total}` }).click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}/, { timeout: 15_000 });
  return /\/orders\/([0-9a-f-]{36})/.exec(page.url())![1];
}

async function receiptLine(page: Page, orderId: string) {
  await page.goto(`/orders/${orderId}/receipt`);
  const receipt = page.getByRole('article', { name: 'Receipt' });
  await expect(receipt).toBeVisible();
  return receipt;
}

test('admin edits a price: new orders use it, an old receipt is unchanged', async ({ browser }) => {
  const customerContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const customer = await customerContext.newPage();

  // 1. An order at today's price, UGX 12,000.
  const firstOrder = await orderFries(customer, 'UGX 12,000');
  const before = await receiptLine(customer, firstOrder);
  await expect(before.getByText('Smoked Sea Salt Fries')).toBeVisible();
  await expect(before.getByText('UGX 12,000').first()).toBeVisible();

  // 2. The admin raises the price to UGX 14,000 (with the confirmation summary).
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await admin.goto('/login');
  await admin.getByRole('tab', { name: 'Email' }).click();
  await admin.getByRole('textbox', { name: 'Email' }).fill('admin@studiocafe.test');
  await admin.getByLabel('Password', { exact: true }).fill('e2e-admin-pass-2026');
  await admin.getByRole('button', { name: 'Sign in' }).click();
  await expect(admin).toHaveURL(/\/admin$/);
  await admin.goto('/admin/menu');
  const row = admin.getByRole('row', { name: /Smoked Sea Salt Fries/ });
  await row.getByRole('button', { name: 'Edit' }).click();
  const dialog = admin.getByRole('dialog', { name: 'Edit Smoked Sea Salt Fries' });
  await dialog.getByLabel(/Price \(UGX\)/).fill('14,000');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(admin.getByTestId('price-change-summary')).toContainText('UGX 12,000 → UGX 14,000');
  await admin.getByRole('button', { name: 'Change price' }).click();
  await expect(admin.getByText('Smoked Sea Salt Fries saved.')).toBeVisible();

  // The change is in the audit log on the dashboard.
  await admin.goto('/admin');
  await expect(admin.getByText(/Changed a price: Smoked Sea Salt Fries \(UGX 12,000 → UGX 14,000\)/)).toBeVisible();

  // 3. A new order uses UGX 14,000 ...
  const secondOrder = await orderFries(customer, 'UGX 14,000');
  const after = await receiptLine(customer, secondOrder);
  await expect(after.getByText('UGX 14,000').first()).toBeVisible();

  // ... and the first receipt still says UGX 12,000.
  const old = await receiptLine(customer, firstOrder);
  await expect(old.getByText('UGX 12,000').first()).toBeVisible();
  await expect(old.getByText('UGX 14,000')).toHaveCount(0);

  await customerContext.close();
  await adminContext.close();
});

test('admin pages fit phone, tablet and laptop widths and pass axe', async ({ browser }, testInfo) => {
  test.setTimeout(300_000); // 8 pages x 3 widths, each with an axe scan
  const { existsSync, readFileSync, writeFileSync } = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const cache = path.join(os.tmpdir(), 'axe-core-4.10.2.min.js');
  const axe = existsSync(cache) ? readFileSync(cache, 'utf8') : await (await fetch('https://cdn.jsdelivr.net/npm/axe-core@4.10.2/axe.min.js')).text();
  if (!existsSync(cache)) writeFileSync(cache, axe);

  const problems: string[] = [];
  for (const width of [390, 768, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    await page.goto('/login');
    await page.getByRole('tab', { name: 'Email' }).click();
    await page.getByRole('textbox', { name: 'Email' }).fill('admin@studiocafe.test');
    await page.getByLabel('Password', { exact: true }).fill('e2e-admin-pass-2026');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/admin$/);
    for (const [url, heading] of [
      ['/admin', 'Dashboard'],
      ['/admin/orders', 'Orders'],
      ['/admin/menu', 'Menu Management'],
      ['/admin/categories', 'Categories'],
      ['/admin/qr', 'QR codes'],
      ['/admin/staff', 'Staff'],
      ['/admin/settings', 'Restaurant Settings'],
      ['/admin/messages', 'Messages'],
    ] as const) {
      await page.goto(url);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (overflow > 1) problems.push(`${width}px ${url}: horizontal overflow ${overflow}px`);
      await page.addScriptTag({ content: axe });
      const violations = await page.evaluate(async () => {
        // @ts-expect-error injected global
        const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
        return r.violations.map((v: { id: string; nodes: { target: string[] }[] }) => `${v.id} → ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
      });
      problems.push(...violations.map((v: string) => `${width}px ${url}: axe ${v}`));
      await page.screenshot({ path: testInfo.outputPath(`admin-${width}${url.replace(/\//g, '-')}.png`), fullPage: true });
    }
    await context.close();
  }
  expect(problems.join('\n')).toBe('');
});

test('admin pauses ordering: customers see why and cannot order; existing orders continue; resume reopens', async ({ browser }) => {
  test.setTimeout(180_000);
  // An order placed before the pause.
  const customerContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const customer = await customerContext.newPage();
  const existing = await orderFries(customer, 'UGX 14,000');

  // Admin: Settings > Pause ordering, with a reason.
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await admin.goto('/login');
  await admin.getByRole('tab', { name: 'Email' }).click();
  await admin.getByRole('textbox', { name: 'Email' }).fill('admin@studiocafe.test');
  await admin.getByLabel('Password', { exact: true }).fill('e2e-admin-pass-2026');
  await admin.getByRole('button', { name: 'Sign in' }).click();
  await expect(admin).toHaveURL(/\/admin$/);
  await admin.goto('/admin/settings');
  await admin.getByLabel('Reason customers will see').fill('Power cut in the kitchen');
  await admin.getByTestId('pause-ordering').click();
  await expect(admin.getByTestId('pause-panel').getByRole('status')).toContainText('New orders are paused');

  // Customer (fresh page): the notice shows the reason, and a new order is refused with it.
  const fresh = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const guest = await fresh.newPage();
  await guest.goto('/menu?table=04&category=mains');
  await expect(guest.getByTestId('ordering-paused')).toContainText('Power cut in the kitchen');
  await guest.getByRole('button', { name: 'Add Smoked Sea Salt Fries to cart' }).click();
  await guest.getByRole('link', { name: /View cart/ }).click();
  await guest.getByRole('button', { name: /Go to checkout/ }).click();
  await guest.getByRole('textbox', { name: 'Contact phone' }).fill('772123456');
  await guest.getByRole('button', { name: /Continue to payment/ }).click();
  await expect(guest.getByText(/paused new orders/).first()).toBeVisible();
  await expect(guest).toHaveURL(/\/checkout/);

  // The order placed before the pause is still there and still on its way.
  await customer.goto(`/orders/${existing}`);
  await expect(customer.getByRole('heading', { level: 1 })).toContainText('#SC-');

  // Resume: the notice goes away and ordering works again.
  await admin.getByTestId('resume-ordering').click();
  await expect(admin.getByTestId('pause-ordering')).toBeVisible();
  const after = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const again = await after.newPage();
  await again.goto('/menu?table=04&category=mains');
  await expect(again.getByRole('button', { name: 'Add Smoked Sea Salt Fries to cart' })).toBeVisible();
  await expect(again.getByTestId('ordering-paused')).toHaveCount(0);

  for (const c of [customerContext, adminContext, fresh, after]) await c.close();
});
