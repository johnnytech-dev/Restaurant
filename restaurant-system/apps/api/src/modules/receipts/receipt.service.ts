/**
 * Receipt delivery: an SMS (sms.service) and, when the customer's account has an email address, a
 * brand-styled email, each with a signed link to /orders/:id/receipt?token=… (valid 30 days).
 * Sent automatically when payment confirms the order and again when it is COMPLETED, and on request
 * from the receipt screen (3 per hour per order).
 */
import { maskNumber, type OrderView } from '@studio-cafe/shared';
import { webOrigin } from '../../config/env.js';
import { HttpError } from '../../utils/httpError.js';
import { logger } from '../../utils/logger.js';
import { prisma } from '../../utils/prisma.js';
import { createRateLimiter } from '../../utils/rateLimit.js';
import type { Viewer } from '../../utils/requestOwner.js';
import { sendEmail } from '../notifications/email.service.js';
import { sendSms } from '../notifications/sms.service.js';
import { smsText } from '../notifications/smsTemplates.js';
import { getOrderRecordForViewer, orderInclude, orderWhere, toOrderView } from '../orders/orders.service.js';
import { getSettings } from '../settings/settings.service.js';
import { renderReceiptEmail, type ReceiptEmailInput } from './receiptEmail.js';
import { createReceiptToken, verifyReceiptToken } from './receiptToken.js';

export const RESENDS_PER_HOUR = 3;
const resendLimiter = createRateLimiter({ limit: RESENDS_PER_HOUR, windowMs: 60 * 60 * 1000 });
/** Tests: forget resend counts. */
export const resetReceiptLimits = () => resendLimiter.reset();

export function receiptUrl(orderId: string, now: Date = new Date()): string {
  return `${webOrigin()}/orders/${orderId}/receipt?token=${createReceiptToken(orderId, now)}`;
}

/** "ama@example.com" -> "a***@example.com" */
export function maskEmail(email: string): string {
  const [user, domain] = email.split('@');
  return domain ? `${user.slice(0, 1)}***@${domain}` : '***';
}

export interface DeliveryResult {
  sms: string | null;
  email: string | null;
}

/** Sends the receipt by SMS and (if known) email. Returns masked destinations. */
export async function deliverReceipt(orderId: string, reason: ReceiptEmailInput['reason'], now: Date = new Date()): Promise<DeliveryResult> {
  const [order, settings] = await Promise.all([
    prisma.order.findUnique({ where: { id: orderId }, include: { ...orderInclude, user: { select: { email: true } } } }),
    getSettings(),
  ]);
  if (!order) throw new HttpError(404, "We couldn't find that order.", 'NOT_FOUND');
  const view = toOrderView(order, settings);
  const link = receiptUrl(order.id, now);
  const result: DeliveryResult = { sms: null, email: null };

  if (order.contactPhone) {
    const sent = await sendSms(order.contactPhone, smsText.receiptLink(settings.name, order.publicId, link), 'RECEIPT_LINK');
    if (sent.ok) result.sms = maskNumber(order.contactPhone);
  }
  const email = order.user?.email;
  if (email) {
    const message = renderReceiptEmail({ restaurantName: settings.name, address: settings.address, logoUrl: `${webOrigin()}/icon-192.png`, order: view, receiptUrl: link, reason, currency: settings.currency, taxLabel: settings.taxLabel });
    await sendEmail({ to: email, ...message });
    result.email = maskEmail(email);
  }
  return result;
}

/** After a status change: receipt on CONFIRMED (payment confirmed) and COMPLETED. Fire-and-forget. */
export function deliverReceiptForStatus(order: { id: string; publicId: string; status: string }): void {
  if (order.status !== 'CONFIRMED' && order.status !== 'COMPLETED') return;
  void deliverReceipt(order.id, order.status).catch((error) => logger.error('receipt delivery failed', { order: order.publicId, error: String(error) }));
}

/** POST /orders/:id/send-receipt: owner or staff, 3 per hour per order. */
export async function resendReceipt(viewer: Viewer, ref: string): Promise<DeliveryResult> {
  const order = await getOrderRecordForViewer(viewer, ref);
  if (order.status === 'PENDING_PAYMENT') throw new HttpError(409, 'Your receipt is ready once the order is paid.', 'NOT_PAID');
  const wait = resendLimiter.hit(order.id);
  if (wait > 0) {
    throw new HttpError(429, `You can send the receipt ${RESENDS_PER_HOUR} times an hour. Try again in ${Math.ceil(wait / 60)} min.`, 'RATE_LIMITED', { retryAfterSec: wait });
  }
  return deliverReceipt(order.id, 'RESEND');
}

/**
 * GET /orders/:id?token=…: read-only receipt for whoever holds a valid link (guests included).
 * A bad or someone else's token looks like a missing order; an expired one says so.
 */
export async function getOrderWithReceiptToken(ref: string, token: string, now: Date = new Date()): Promise<OrderView> {
  const where = orderWhere(ref);
  const order = where ? await prisma.order.findUnique({ where, include: orderInclude }) : null;
  const check = order ? verifyReceiptToken(token, order.id, now) : null;
  if (!order || !check || (!check.ok && check.reason !== 'expired')) throw new HttpError(404, "We couldn't find that order.", 'NOT_FOUND');
  if (!check.ok) throw new HttpError(410, 'This receipt link has expired. Sign in to see your orders, or ask us to send it again.', 'RECEIPT_LINK_EXPIRED');
  const view = toOrderView(order, await getSettings());
  // The link may be forwarded: show the phone number masked.
  return { ...view, contactPhone: maskNumber(view.contactPhone) };
}
