/** Writes a sample receipt email (HTML and text) to stdout, for checking the template by eye. */
import { BRAND } from '@studio-cafe/shared';
import { renderReceiptEmail } from '../../modules/receipts/receiptEmail.js';

const email = renderReceiptEmail({
  restaurantName: BRAND.name,
  address: 'Kampala',
  logoUrl: 'http://localhost:5195/icon-192.png',
  receiptUrl: 'https://studiocafe.com/orders/1/receipt?token=example',
  reason: 'CONFIRMED',
  order: {
    publicId: 'SC-8001', status: 'CONFIRMED', fulfillmentType: 'DINE_IN', tableNumber: '04', createdAt: '2026-12-04T09:30:00Z', timeZone: 'Africa/Kampala',
    items: [{ id: '1', menuItemId: null, name: 'Smoked Sea Salt Fries', optionName: null, notes: '', quantity: 2, unitPriceCents: 1_000_000, lineTotalCents: 2_000_000 }],
    subtotalCents: 2_000_000, serviceFeeCents: 0, deliveryFeeCents: 0, taxCents: 160_000, totalCents: 2_160_000,
  },
});
process.stdout.write(JSON.stringify(email));
