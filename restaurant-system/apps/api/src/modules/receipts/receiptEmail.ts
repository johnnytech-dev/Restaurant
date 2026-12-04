/**
 * Receipt email: brand-styled HTML (table layout and inline styles, which email clients need)
 * and a plain-text fallback. Every value from the database is HTML-escaped.
 */
import { DEFAULT_CURRENCY_CONFIG, formatMoney as formatAmount, formatOrderNumber, type CurrencyConfig, type OrderView } from '@studio-cafe/shared';

export interface ReceiptEmailInput {
  restaurantName: string;
  address: string | null;
  /** Absolute URL of the logo (an image on the website). */
  logoUrl: string;
  order: Pick<
    OrderView,
    'publicId' | 'status' | 'fulfillmentType' | 'tableNumber' | 'items' | 'subtotalCents' | 'taxCents' | 'serviceFeeCents' | 'deliveryFeeCents' | 'totalCents' | 'createdAt' | 'timeZone'
  > & { taxIncluded?: boolean };
  /** The restaurant's currency (amounts are minor units). Default UGX. */
  currency?: CurrencyConfig;
  /** Tax name, e.g. "VAT". */
  taxLabel?: string;
  receiptUrl: string;
  /** Why we're sending it: payment confirmed, order completed, or a resend from the receipt screen. */
  reason: 'CONFIRMED' | 'COMPLETED' | 'RESEND';
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const INK = '#141414';
const SOFT = '#5C5A55';
const BORDER = '#ECE8E1';
const ORANGE = '#FFB26B';
const SURFACE = '#FAF7F2';

const FULFILLMENT: Record<string, string> = { DINE_IN: 'Dine-in', PICKUP: 'Pickup', DELIVERY: 'Delivery' };

function heading(reason: ReceiptEmailInput['reason']): string {
  return reason === 'COMPLETED' ? 'Thanks for dining with us' : reason === 'CONFIRMED' ? 'Your order is confirmed' : 'Your receipt';
}

function dateText(iso: string, timeZone: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(iso));
  } catch {
    return new Date(iso).toISOString();
  }
}

/** Totals rows shared by both versions (fees only when charged). */
function totals(input: ReceiptEmailInput, money: (n: number) => string): [string, string][] {
  const { order } = input;
  const label = input.taxLabel ?? 'VAT';
  const rows: [string, string][] = [['Subtotal', money(order.subtotalCents)]];
  if (order.serviceFeeCents) rows.push(['Service fee', money(order.serviceFeeCents)]);
  if (order.deliveryFeeCents) rows.push(['Delivery fee', money(order.deliveryFeeCents)]);
  rows.push([order.taxIncluded ? `${label} included` : label, money(order.taxCents)]);
  return rows;
}

export function renderReceiptEmail(input: ReceiptEmailInput): { subject: string; html: string; text: string } {
  const { order, restaurantName } = input;
  const currency = input.currency ?? DEFAULT_CURRENCY_CONFIG;
  const money = (n: number) => formatAmount(n, currency);
  const number = formatOrderNumber(order.publicId);
  const subject = `${restaurantName} receipt ${number}`;
  const where = `${FULFILLMENT[order.fulfillmentType] ?? order.fulfillmentType}${order.tableNumber ? ` · Table ${order.tableNumber}` : ''}`;
  const when = dateText(order.createdAt, order.timeZone, currency.locale);

  const itemRows = order.items
    .map((item) => {
      const detail = [item.optionName, item.notes].filter(Boolean).map((s) => esc(s as string)).join(' · ');
      return `<tr>
  <td style="padding:10px 0;border-bottom:1px solid ${BORDER};font-size:15px;color:${INK};">${item.quantity} × ${esc(item.name)}${detail ? `<br><span style="font-size:13px;color:${SOFT};">${detail}</span>` : ''}</td>
  <td align="right" style="padding:10px 0;border-bottom:1px solid ${BORDER};font-size:15px;color:${INK};white-space:nowrap;">${esc(money(item.lineTotalCents))}</td>
</tr>`;
    })
    .join('\n');
  const totalRows = totals(input, money)
    .map(([label, value]) => `<tr><td style="padding:4px 0;font-size:14px;color:${SOFT};">${label}</td><td align="right" style="padding:4px 0;font-size:14px;color:${SOFT};">${esc(value)}</td></tr>`)
    .join('\n');

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${SURFACE};font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<span style="display:none;max-height:0;overflow:hidden;">${esc(heading(input.reason))}: ${esc(number)}, ${esc(money(order.totalCents))}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${SURFACE};padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border:1px solid ${BORDER};border-radius:16px;">
<tr><td style="padding:28px 28px 8px;">
  <img src="${esc(input.logoUrl)}" width="40" height="40" alt="" style="display:block;border:0;border-radius:10px;">
  <p style="margin:16px 0 0;font-family:Georgia,'Playfair Display',serif;font-size:24px;line-height:1.25;color:${INK};">${esc(heading(input.reason))}</p>
  <p style="margin:6px 0 0;font-size:14px;color:${SOFT};">${esc(restaurantName)} · Order <strong style="color:${INK};">${esc(number)}</strong></p>
  <p style="margin:4px 0 0;font-size:14px;color:${SOFT};">${esc(where)} · ${esc(when)}</p>
</td></tr>
<tr><td style="padding:16px 28px 0;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${itemRows}
  </table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;">
${totalRows}
    <tr><td style="padding:10px 0 0;font-size:17px;font-weight:700;color:${INK};border-top:1px solid ${BORDER};">Total</td><td align="right" style="padding:10px 0 0;font-size:17px;font-weight:700;color:${INK};border-top:1px solid ${BORDER};">${esc(money(order.totalCents))}</td></tr>
  </table>
</td></tr>
<tr><td style="padding:24px 28px 28px;">
  <a href="${esc(input.receiptUrl)}" style="display:inline-block;background:${ORANGE};color:${INK};font-weight:600;font-size:15px;text-decoration:none;padding:13px 22px;border-radius:12px;">View your receipt</a>
  <p style="margin:14px 0 0;font-size:12px;color:${SOFT};">The link works for 30 days. If the button doesn't work, copy this address:<br><span style="word-break:break-all;">${esc(input.receiptUrl)}</span></p>
</td></tr>
</table>
<p style="margin:16px 0 0;font-size:12px;color:${SOFT};">${esc(restaurantName)}${input.address ? ` · ${esc(input.address)}` : ''}</p>
</td></tr>
</table>
</body>
</html>`;

  const text = [
    `${heading(input.reason)}`,
    `${restaurantName} · Order ${number}`,
    `${where} · ${when}`,
    '',
    ...order.items.map((i) => `${i.quantity} x ${i.name}${i.optionName ? ` (${i.optionName})` : ''}  ${money(i.lineTotalCents)}`),
    '',
    ...totals(input, money).map(([label, value]) => `${label}: ${value}`),
    `Total: ${money(order.totalCents)}`,
    '',
    `View your receipt (valid 30 days): ${input.receiptUrl}`,
    '',
    `${restaurantName}${input.address ? `, ${input.address}` : ''}`,
  ].join('\n');

  return { subject, html, text };
}
