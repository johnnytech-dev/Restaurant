/**
 * Launch-readiness check: a customer logs in, adds an in-stock item, completes a verified payment,
 * the ticket appears on the kitchen screen right away, and the order moves to Completed on handover.
 * Then the customer sees it served and rates it on the receipt.
 */
import { expect, test, type Page } from '@playwright/test';

async function signInByPhone(page: Page) {
  await page.goto('/login?table=04');
  await page.getByRole('textbox', { name: 'Phone number' }).fill('772123456');
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Digit 1 of 6' }).pressSequentially('123456'); // mock code; auto-submits
  await expect(page).toHaveURL(/\/menu\?table=04/);
}

async function signInKitchen(page: Page) {
  await page.goto('/login');
  await page.getByRole('tab', { name: 'Email' }).click();
  await page.getByRole('textbox', { name: 'Email' }).fill('kitchen@studiocafe.test');
  await page.getByLabel('Password', { exact: true }).fill('kitchen-demo-2026');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/kitchen$/);
  await expect(page.getByRole('heading', { name: /^Kitchen · / })).toBeVisible();
}

test('customer orders and pays; kitchen accepts, readies and completes; customer rates', async ({ context }) => {
  const kitchen = await context.newPage();
  await signInKitchen(kitchen);
  await expect(kitchen.getByText('0 active orders')).toBeVisible();

  const customer = await context.newPage();
  await customer.setViewportSize({ width: 390, height: 844 });
  await signInByPhone(customer);

  // Add an in-stock item
  await customer.getByRole('tab', { name: /Mains/ }).click();
  await customer.getByRole('button', { name: 'Add Smoked Sea Salt Fries to cart' }).click();
  await expect(customer.getByTestId('cart-bar-subtotal')).toHaveText('UGX 12,000');
  await customer.getByRole('link', { name: /View cart/ }).click();

  // Bag -> checkout (dine-in, table from the QR code)
  await customer.getByRole('button', { name: /Go to checkout/ }).click();
  await expect(customer.getByText('Table 04', { exact: true })).toBeVisible();
  const total = (await customer.getByTestId('cart-total').textContent())!.trim();
  await customer.getByRole('button', { name: `Continue to payment · ${total}` }).click();

  // Payment by card (mock gateway approves)
  await expect(customer.getByText('Total to pay')).toBeVisible();
  await customer.getByText('Card', { exact: true }).click();
  await customer.getByRole('textbox', { name: 'Card number' }).fill('4242 4242 4242 4242');
  await customer.getByRole('textbox', { name: 'Expiry (MM/YY)' }).fill('12/30');
  await customer.getByRole('textbox', { name: 'CVC' }).fill('123');
  await customer.getByRole('textbox', { name: 'Name on card' }).fill('Ama Mensah');
  await customer.getByRole('button', { name: `Pay now · ${total}` }).click();
  await expect(customer.getByRole('heading', { name: 'Order #SC-8001' })).toBeVisible();
  await expect(customer.getByText(/^Ticket received at ([01]\d|2[0-3]):\d{2}$/)).toBeVisible();

  // The ticket appears on the kitchen screen without a reload
  const ticket = kitchen.getByRole('article', { name: 'Order #SC-8001' });
  await expect(kitchen.getByRole('region', { name: /New orders/ }).getByRole('article', { name: 'Order #SC-8001' })).toBeVisible();
  await expect(ticket.getByText('Dine-in · T04')).toBeVisible();
  await expect(kitchen.getByText('1 active order')).toBeVisible();

  await ticket.getByRole('button', { name: 'Accept order' }).click();
  await expect(kitchen.getByRole('region', { name: /Preparing/ }).getByRole('article', { name: 'Order #SC-8001' })).toBeVisible();
  await expect(customer.getByText('Started at', { exact: false })).toBeVisible();

  await ticket.getByRole('button', { name: 'Mark ready' }).click();
  await expect(kitchen.getByRole('region', { name: /3\. Ready/ }).getByRole('article', { name: 'Order #SC-8001' })).toBeVisible();

  await ticket.getByRole('button', { name: 'Complete' }).click();
  await expect(kitchen.getByText('0 active orders')).toBeVisible();

  // Customer sees it completed and rates it
  await expect(customer.getByRole('heading', { name: 'Served' })).toBeVisible();
  await customer.getByRole('button', { name: 'Rate your order' }).click();
  await expect(customer.getByRole('heading', { name: 'Order complete' })).toBeVisible();
  const receipt = customer.getByRole('article', { name: 'Receipt' });
  await expect(receipt.getByText('Visa ending in 4242')).toBeVisible();
  await expect(receipt.getByTestId('order-total')).toHaveText(total);
  await customer.getByRole('radio', { name: '5 out of 5: Excellent' }).check({ force: true });
  await customer.getByRole('button', { name: 'Submit rating' }).click();
  await expect(customer.getByText('Thanks for your feedback')).toBeVisible();
});
