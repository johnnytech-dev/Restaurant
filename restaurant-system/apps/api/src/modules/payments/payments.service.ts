/**
 * Paying for an order (payments, payment_webhook_events). Rules:
 * - One payments row per attempt, created BEFORE the provider is called, with the reference
 *   "<publicId>-<attempt>" (e.g. "SC-8001-2"). Failed attempts stay as FAILED. The database allows at most
 *   one settled (PAID / UNPAID_AT_COUNTER) payment per order (uq_payments_one_settled_per_order), and
 *   transaction_ref is unique, so a double tap can't start two attempts with the same reference.
 * - The amount is always the saved order's total_cents. The client never sends an amount.
 * - ONLY server-side verification makes a payment PAID: the gateway's verify API must say "successful",
 *   for our reference, for exactly the order total, in the restaurant's currency. Webhooks, polling, the
 *   reconciliation job and the browser's return from checkout are all just triggers to verify.
 *   Mismatches are logged and never confirm the order.
 * - Pay at counter: dine-in and pickup. Cash on delivery: delivery, if allow_cash_on_delivery.
 *   Both confirm the order now and leave the payment UNPAID_AT_COUNTER.
 * - On confirmation the bag is cleared, the kitchen and customer are notified, and an SMS goes out.
 * - Money that arrives for an order that can't take it (cancelled, or already paid) is refunded through
 *   the gateway when it can; otherwise the payment is marked refund_required and the order is flagged.
 */
import { BRAND, formatOrderNumber, maskNumber, MOBILE_PROVIDER_LABELS, UGANDA_DIAL_CODE, ugandaNetwork, type PayRequest, type PayResponse, type PaymentStatusResponse } from '@studio-cafe/shared';
import type { Payment, Prisma } from '@prisma/client';
import { env, webOrigin } from '../../config/env.js';
import { HttpError } from '../../utils/httpError.js';
import { logger } from '../../utils/logger.js';
import { isUniqueViolation, prisma } from '../../utils/prisma.js';
import type { Viewer } from '../../utils/requestOwner.js';
import { audit } from '../admin/audit.service.js';
import { notifyPaymentUpdated } from '../notifications/notify.js';
import { announceStatus, getOrder, getOrderRecordForViewer, type OrderRecord } from '../orders/orders.service.js';
import { changeStatus } from '../orders/orderTransitions.js';
import { getSettings, type Settings } from '../settings/settings.service.js';
import { attemptReference, GatewayError, getGateway, type CheckoutCustomer, type VerifiedTransaction, type WebhookHeaders } from './gateway.js';
import { metric } from '../../utils/metrics.js';

const alreadyPaid = () => new HttpError(409, 'This order is already paid.', 'ALREADY_PAID');
const inProgress = () => new HttpError(409, 'A payment is already being started for this order. Wait a moment.', 'PAYMENT_IN_PROGRESS');
const providerDown = () => new HttpError(502, "We couldn't reach the payment provider. Try again in a moment or use another method.", 'PAYMENT_PROVIDER_ERROR');

/** Diner-facing reason when the provider's answer doesn't match the order. */
export const UNVERIFIED_REASON = "We couldn't confirm this payment. Our team will check it and contact you.";

/** Pending payments older than this are checked against the provider by the reconciliation job. */
export const RECONCILE_AFTER_MS = 3 * 60_000;

/** PENDING_PAYMENT -> CONFIRMED (the status trigger stamps confirmed_at and logs the event), then empty the bag. */
async function confirmOrder(
  tx: Prisma.TransactionClient,
  order: { id: string; status: OrderRecord['status']; userId: string | null; guestToken: string | null },
  actorUserId: string | null,
) {
  await changeStatus(tx, order, 'CONFIRMED', actorUserId);
  const cart = order.userId
    ? await tx.cart.findUnique({ where: { userId: order.userId } })
    : order.guestToken
      ? await tx.cart.findUnique({ where: { guestToken: order.guestToken } })
      : null;
  if (cart) await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
}

function assertPayable(order: OrderRecord) {
  if (order.status === 'CANCELLED') {
    throw new HttpError(410, "This order was cancelled because it wasn't paid in time. Your bag is still saved.", 'ORDER_EXPIRED');
  }
  if (order.status !== 'PENDING_PAYMENT') throw alreadyPaid();
  if (order.payments.some((p) => p.status === 'PENDING' && p.provider === 'MOBILE_MONEY')) {
    throw new HttpError(409, 'A payment is already waiting for approval on your phone.', 'PAYMENT_IN_PROGRESS');
  }
}

/** Next "<publicId>-<n>" for this order. A concurrent request computing the same n hits the unique index. */
const nextReference = (order: OrderRecord) => attemptReference(order.publicId, order.payments.length + 1);

/** Flutterwave requires an email: the diner's, else the restaurant's contact address. */
async function customerFor(order: OrderRecord, settings: Settings, phone: string | null): Promise<CheckoutCustomer> {
  const user = order.userId ? await prisma.user.findUnique({ where: { id: order.userId }, select: { email: true, fullName: true, phone: true } }) : null;
  const email = user?.email ?? settings.contactEmail;
  if (!email && getGateway().name !== 'mock') {
    logger.error('payment needs an email address: set Contact email in Admin > Restaurant Settings', { order: formatOrderNumber(order.publicId) });
    throw new HttpError(503, 'Online payment is not available right now. Please pay at the counter or try again later.', 'PAYMENT_NOT_CONFIGURED');
  }
  return { email, name: user?.fullName ?? null, phone: phone ?? user?.phone ?? order.contactPhone ?? null };
}

/** Creates the attempt row first, so every provider call has a unique reference on record. */
async function startAttempt(order: OrderRecord, data: Omit<Prisma.PaymentUncheckedCreateInput, 'orderId' | 'transactionRef' | 'amountCents'>): Promise<Payment> {
  try {
    return await prisma.payment.create({
      data: { ...data, orderId: order.id, transactionRef: nextReference(order), amountCents: order.totalCents, gateway: getGateway().name },
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw inProgress(); // double tap: the other request owns this attempt number
    throw error;
  }
}

export async function payOrder(viewer: Viewer, ref: string, request: PayRequest, now: Date = new Date()): Promise<PayResponse> {
  const order = await getOrderRecordForViewer(viewer, ref, { ownerOnly: true });
  assertPayable(order);
  const settings = await getSettings();
  const actor = viewer.userId ?? null;
  const gateway = getGateway();

  // Pre-launch: no online payments yet (no provider account); pay at the counter or cash on delivery.
  if (env.PRELAUNCH && (request.provider === 'CARD' || request.provider === 'MOBILE_MONEY')) {
    throw new HttpError(400, 'Online payment opens soon. Please choose pay at the counter.', 'ONLINE_PAYMENT_UNAVAILABLE');
  }

  try {
    if (request.provider === 'CARD') {
      if (gateway.cardFlow === 'hosted') {
        if (!('checkout' in request)) throw new HttpError(400, 'Card payments open the secure checkout page. Refresh and try again.', 'VALIDATION_ERROR');
        const customer = await customerFor(order, settings, null);
        const payment = await startAttempt(order, { provider: 'CARD', status: 'PENDING' });
        try {
          const { checkoutUrl } = await gateway.createHostedCheckout({
            reference: payment.transactionRef!,
            amountMinor: payment.amountCents,
            currency: settings.currency,
            customer,
            redirectUrl: `${webOrigin()}/orders/${order.id}`,
            title: settings.name || BRAND.name,
          });
          notifyPaymentUpdated(order);
          return { status: 'REDIRECT', redirectUrl: checkoutUrl, failureReason: null, order: await getOrder(viewer, order.id) };
        } catch (error) {
          await prisma.payment.update({ where: { id: payment.id }, data: { status: 'FAILED', failureReason: 'The checkout page could not be opened.' } });
          if (error instanceof GatewayError) {
            logger.error('hosted checkout failed', { order: formatOrderNumber(order.publicId), error: error.message });
            throw providerDown();
          }
          throw error;
        }
      }

      if (!('card' in request)) throw new HttpError(400, 'Card details are missing.', 'VALIDATION_ERROR');
      const payment = await startAttempt(order, { provider: 'CARD', status: 'PENDING' });
      const result = await gateway.createCharge({ token: request.card.token, amountMinor: payment.amountCents, currency: settings.currency, reference: payment.transactionRef! });
      await prisma.payment.update({ where: { id: payment.id }, data: { providerTransactionId: result.providerTransactionId } });
      // The charge response is a hint; the verify API decides.
      const outcome = await verifyAndSettle(payment.id, { source: 'charge', now, actor });
      const status = outcome === 'PAID' ? 'PAID' : 'FAILED';
      const fresh = await getOrder(viewer, order.id);
      return { status, failureReason: status === 'PAID' ? null : (fresh.payment?.failureReason ?? result.failureReason), order: fresh };
    }

    if (request.provider === 'MOBILE_MONEY') {
      // Only networks switched on in Admin > Settings (default MTN and Airtel); a Ugandan number must be on that network.
      if (!settings.enabledMobileProviders.includes(request.mobile.provider)) {
        throw new HttpError(400, 'That mobile money network is not available. Choose another payment method.', 'METHOD_NOT_ALLOWED');
      }
      const network = ugandaNetwork(request.mobile.phone);
      if (request.mobile.phone.startsWith(UGANDA_DIAL_CODE) && network !== request.mobile.provider) {
        throw new HttpError(400, `That number isn't on ${MOBILE_PROVIDER_LABELS[request.mobile.provider]}. Check the number or choose the other network.`, 'WRONG_NETWORK', { field: 'phone' });
      }
      const customer = await customerFor(order, settings, request.mobile.phone);
      const payment = await startAttempt(order, {
        provider: 'MOBILE_MONEY',
        status: 'PENDING',
        mobileProvider: request.mobile.provider,
        mobileNumberMasked: maskNumber(request.mobile.phone), // the full number is never stored
      });
      let started;
      try {
        started = await gateway.requestMobilePayment({
          reference: payment.transactionRef!,
          provider: request.mobile.provider,
          phone: request.mobile.phone,
          amountMinor: payment.amountCents,
          currency: settings.currency,
          customer,
        });
      } catch (error) {
        // Marked FAILED for the diner; if the provider did get it and the diner approves, its webhook re-verifies it.
        if (error instanceof GatewayError) {
          logger.error('mobile money request failed', { order: formatOrderNumber(order.publicId), reference: payment.transactionRef, error: error.message });
          await prisma.payment.update({ where: { id: payment.id }, data: { status: 'FAILED', failureReason: "We couldn't reach the payment provider." } });
          throw providerDown();
        }
        throw error;
      }
      if (started.status === 'FAILED') {
        await prisma.payment.update({ where: { id: payment.id }, data: { status: 'FAILED', failureReason: started.failureReason } });
        metric('payment_failed', { method: 'MOBILE_MONEY', gateway: gateway.name });
        notifyPaymentUpdated(order);
        return { status: 'FAILED', failureReason: started.failureReason, order: await getOrder(viewer, order.id) };
      }
      if (started.providerTransactionId) await prisma.payment.update({ where: { id: payment.id }, data: { providerTransactionId: started.providerTransactionId } });
      notifyPaymentUpdated(order);
      return { status: 'PENDING_CUSTOMER_APPROVAL', failureReason: null, authorizationUrl: started.authorizationUrl, order: await getOrder(viewer, order.id) };
    }

    // PAY_AT_COUNTER (dine-in, pickup) or CASH_ON_DELIVERY (delivery, when allowed)
    const allowed =
      request.provider === 'PAY_AT_COUNTER'
        ? order.fulfillmentType !== 'DELIVERY'
        : order.fulfillmentType === 'DELIVERY' && settings.allowCashOnDelivery;
    if (!allowed) {
      throw new HttpError(
        400,
        request.provider === 'PAY_AT_COUNTER' ? 'Pay at counter is not available for delivery orders.' : 'Cash on delivery is not available.',
        'METHOD_NOT_ALLOWED',
      );
    }
    await prisma.$transaction(async (tx) => {
      await tx.payment.create({ data: { orderId: order.id, provider: request.provider, status: 'UNPAID_AT_COUNTER', amountCents: order.totalCents } });
      await confirmOrder(tx, order, actor);
    });
    notifyPaymentUpdated(order);
    await announceStatus(order.id);
    return { status: 'UNPAID_AT_COUNTER', failureReason: null, order: await getOrder(viewer, order.id) };
  } catch (error) {
    // uq_payments_one_settled_per_order: another request already settled this order.
    if (isUniqueViolation(error)) throw alreadyPaid();
    throw error;
  }
}

/** Why a "successful" provider answer can't be trusted for this payment, or null when it matches. */
export function verificationProblem(payment: Pick<Payment, 'transactionRef' | 'amountCents'>, orderTotal: number, currencyCode: string, v: VerifiedTransaction): string | null {
  if (v.reference !== payment.transactionRef) return 'reference mismatch';
  if (v.currency !== currencyCode) return 'currency mismatch';
  if (v.amountMinor !== payment.amountCents || v.amountMinor !== orderTotal) return 'amount mismatch';
  return null;
}

type Source = 'charge' | 'webhook' | 'poll' | 'reconcile' | 'expiry' | 'return';

/**
 * Asks the provider about one payment and applies the answer exactly once. Returns the payment's status
 * afterwards. Safe to call any number of times, from any trigger, in any order.
 */
export async function verifyAndSettle(paymentId: string, opts: { source: Source; now?: Date; actor?: string | null }): Promise<Payment['status']> {
  const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
  if (!payment.transactionRef || payment.status === 'PAID' || payment.status === 'REFUNDED' || payment.status === 'UNPAID_AT_COUNTER') return payment.status;
  // A FAILED attempt is only re-checked when a provider event or the job asks: money may still have moved
  // (e.g. the diner approved after cancelling on our screen).
  if (payment.status === 'FAILED' && opts.source !== 'webhook' && opts.source !== 'reconcile') return payment.status;

  const settings = await getSettings();
  const v = await getGateway().getStatus(payment.transactionRef, payment.providerTransactionId, settings.currency);
  if (!v.found || v.status === 'PENDING') return payment.status;

  if (v.status === 'FAILED') {
    if (payment.status === 'PENDING') await settlePayment(payment.id, { status: 'FAILED', failureReason: v.failureReason ?? undefined }, opts.now);
    return 'FAILED';
  }

  const order = await prisma.order.findUniqueOrThrow({ where: { id: payment.orderId } });
  const problem = verificationProblem(payment, order.totalCents, settings.currency.code, v);
  if (problem) {
    logger.warn('payment verification mismatch', {
      order: formatOrderNumber(order.publicId),
      reference: payment.transactionRef,
      problem,
      expected: { amount: payment.amountCents, currency: settings.currency.code },
      provider: { amount: v.amountMinor, currency: v.currency, reference: v.reference },
      source: opts.source,
    });
    await prisma.payment.updateMany({
      where: { id: payment.id, status: { in: ['PENDING', 'FAILED'] } },
      data: { status: 'FAILED', failureReason: UNVERIFIED_REASON, refundRequired: true, providerTransactionId: v.providerTransactionId },
    });
    metric('payment_verification_mismatch', { gateway: getGateway().name });
    await audit({ action: 'payment.verification_mismatch', entity: 'order', entityId: order.publicId, after: { reference: payment.transactionRef, problem, providerAmount: v.amountMinor, providerCurrency: v.currency } });
    notifyPaymentUpdated(order);
    return 'FAILED';
  }

  await settlePayment(payment.id, { status: 'PAID', verified: v }, opts.now);
  return (await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status;
}

/**
 * Applies an outcome to a payment exactly once. PAID requires a verified provider answer.
 * A verified PAID may also arrive for an attempt we had marked FAILED (cancelled on our screen, timed out).
 * If the order can't take the money (cancelled, or another payment already settled it), it is refunded
 * through the gateway, or marked refund_required and the order flagged for staff.
 */
export async function settlePayment(
  paymentId: string,
  outcome: { status: 'FAILED'; failureReason?: string } | { status: 'PAID'; verified: VerifiedTransaction },
  now: Date = new Date(),
): Promise<void> {
  const gateway = getGateway();
  const result = await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const order = await tx.order.findUniqueOrThrow({ where: { id: payment.orderId } });

    if (outcome.status === 'FAILED') {
      const updated = await tx.payment.updateMany({
        where: { id: paymentId, status: 'PENDING' },
        data: { status: 'FAILED', failureReason: outcome.failureReason ?? 'The payment did not go through.' },
      });
      if (updated.count) metric('payment_failed', { method: payment.provider, gateway: gateway.name });
      return updated.count ? { order, paid: false } : null;
    }

    const v = outcome.verified;
    const cardFields = payment.provider === 'CARD' ? { cardBrand: v.cardBrand, cardLast4: v.cardLast4 } : {};
    const otherSettled = await tx.payment.findFirst({ where: { orderId: order.id, id: { not: payment.id }, status: { in: ['PAID', 'UNPAID_AT_COUNTER'] } } });
    if (order.status === 'PENDING_PAYMENT' || (order.status === 'CANCELLED' && !otherSettled)) {
      const updated = await tx.payment.updateMany({
        where: { id: paymentId, status: { in: ['PENDING', 'FAILED'] } },
        data: { status: 'PAID', paidAt: now, failureReason: null, providerTransactionId: v.providerTransactionId, ...cardFields },
      });
      if (!updated.count) return null; // already settled
      if (order.status === 'PENDING_PAYMENT') {
        await confirmOrder(tx, order, null);
        metric('payment_succeeded', { method: payment.provider, gateway: gateway.name }, { confirmSeconds: (now.getTime() - order.createdAt.getTime()) / 1000 });
        return { order, paid: true };
      }
      return { order, paid: false, refund: { reason: 'Paid after the order was cancelled.' } };
    }
    // The order is already paid or under way: this is a second payment for it.
    const updated = await tx.payment.updateMany({
      where: { id: paymentId, status: { in: ['PENDING', 'FAILED'] } },
      data: { status: 'FAILED', failureReason: 'This order was already paid. This payment will be refunded.', providerTransactionId: v.providerTransactionId, refundRequired: true, ...cardFields },
    });
    if (!updated.count) return null;
    return { order, paid: false, duplicate: true, refund: { reason: 'Second payment for an order that was already paid.' } };
  });
  if (!result) return;

  if ('refund' in result && result.refund) {
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const refund = await gateway.refund({ reference: payment.transactionRef!, providerTransactionId: payment.providerTransactionId, amountMinor: payment.amountCents });
    if (refund.ok) {
      await prisma.payment.update({ where: { id: paymentId }, data: { status: 'REFUNDED', refundRequired: false, refundedAt: new Date(), refundReason: result.refund.reason } });
    } else {
      await prisma.payment.update({ where: { id: paymentId }, data: { refundRequired: true } });
      await prisma.order.updateMany({ where: { id: result.order.id, refundFlaggedAt: null }, data: { refundFlaggedAt: new Date(), refundNote: result.refund.reason } });
      logger.warn('payment needs a manual refund', { order: formatOrderNumber(result.order.publicId), reference: payment.transactionRef });
      await audit({ action: 'payment.refund_required', entity: 'order', entityId: result.order.publicId, after: { reference: payment.transactionRef, reason: result.refund.reason } });
    }
  }
  notifyPaymentUpdated(result.order);
  if (result.paid) await announceStatus(result.order.id);
}

/** GET /payments/:orderId/status. Verifies any pending online payment with the provider. */
export async function getPaymentStatus(viewer: Viewer, ref: string): Promise<PaymentStatusResponse> {
  const order = await getOrderRecordForViewer(viewer, ref);
  for (const pending of order.payments.filter((p) => p.status === 'PENDING' && (p.provider === 'MOBILE_MONEY' || p.provider === 'CARD'))) {
    try {
      await verifyAndSettle(pending.id, { source: 'poll' });
    } catch (error) {
      // The provider is unreachable: keep waiting; the next poll or the reconciliation job retries.
      logger.warn('payment status check failed', { order: formatOrderNumber(order.publicId), error: String((error as Error).message) });
    }
  }
  const fresh = await getOrder(viewer, order.id);
  return { orderStatus: fresh.status, payment: fresh.payment };
}

/** The diner gave up waiting for a mobile money approval (or the 2-minute window ran out). */
export async function cancelPendingPayment(viewer: Viewer, ref: string): Promise<PaymentStatusResponse> {
  const order = await getOrderRecordForViewer(viewer, ref, { ownerOnly: true });
  const pending = order.payments.find((p) => p.status === 'PENDING' && p.provider === 'MOBILE_MONEY');
  if (pending) {
    // If the diner approved at the last second, keep that payment.
    try {
      if ((await verifyAndSettle(pending.id, { source: 'poll' })) === 'PAID') return getPaymentStatus(viewer, order.id);
    } catch {
      // provider unreachable: cancel locally; a later webhook or reconciliation still catches a payment
    }
    await settlePayment(pending.id, { status: 'FAILED', failureReason: 'You cancelled the payment request.' });
  }
  return getPaymentStatus(viewer, order.id);
}

/**
 * POST /payments/webhook. Verifies the signature (401 if wrong), logs the event in payment_webhook_events
 * (unique per provider + event id) and verifies the transaction with the provider's API. Always answers
 * quickly with 200 for a genuine event, also for duplicates and for events we can't process right now
 * (the reconciliation job picks those up), so the provider doesn't retry needlessly.
 */
export async function handleWebhook(rawBody: Buffer, headers: WebhookHeaders): Promise<{ duplicate: boolean; ignored?: boolean }> {
  const gateway = getGateway();
  if (!gateway.verifyWebhook(rawBody, headers)) {
    logger.warn('webhook rejected: bad signature', { gateway: gateway.name });
    metric('webhook_signature_failed', { gateway: gateway.name });
    throw new HttpError(401, 'Invalid webhook signature', 'INVALID_SIGNATURE');
  }
  let notice;
  try {
    notice = gateway.parseWebhook(rawBody);
  } catch {
    throw new HttpError(400, 'Webhook body must be JSON', 'VALIDATION_ERROR');
  }
  if (!notice) return { duplicate: false, ignored: true };

  const provider = gateway.name;
  const eventId = notice.eventId.slice(0, 200);
  // INSERT … ON CONFLICT DO NOTHING on uq_webhook_event: a redelivery never raises an error.
  // Only the fields we use are stored (no customer details from the provider's payload).
  await prisma.paymentWebhookEvent.createMany({
    data: [{ provider, eventId, payload: { reference: notice.reference, providerTransactionId: notice.providerTransactionId } as Prisma.InputJsonValue }],
    skipDuplicates: true,
  });
  const logged = await prisma.paymentWebhookEvent.findUniqueOrThrow({ where: { provider_eventId: { provider, eventId } } });
  if (logged.processedAt) return { duplicate: true };

  const payment = notice.reference ? await prisma.payment.findUnique({ where: { transactionRef: notice.reference } }) : null;
  if (!payment) {
    logger.warn('webhook for an unknown reference', { gateway: provider, reference: notice.reference });
    await prisma.paymentWebhookEvent.update({ where: { id: logged.id }, data: { processedAt: new Date() } });
    return { duplicate: false, ignored: true };
  }
  if (notice.providerTransactionId && !payment.providerTransactionId) {
    await prisma.payment.update({ where: { id: payment.id }, data: { providerTransactionId: notice.providerTransactionId } });
  }
  try {
    await verifyAndSettle(payment.id, { source: 'webhook' });
    await prisma.paymentWebhookEvent.update({ where: { id: logged.id }, data: { processedAt: new Date() } });
  } catch (error) {
    // Left unprocessed: a redelivery retries it, and the reconciliation job checks the payment anyway.
    logger.error('webhook processing failed', { gateway: provider, reference: notice.reference, error: String((error as Error).message) });
    metric('webhook_processing_failed', { gateway: provider });
  }
  return { duplicate: false };
}

/**
 * Scheduled every 5 minutes: PENDING online payments older than 3 minutes are checked against the provider
 * (the diner closed the app, a webhook was lost). Returns how many changed.
 */
export async function reconcilePendingPayments(now: Date = new Date()): Promise<{ checked: number; settled: number }> {
  const stale = await prisma.payment.findMany({
    where: { status: 'PENDING', provider: { in: ['CARD', 'MOBILE_MONEY'] }, createdAt: { lt: new Date(now.getTime() - RECONCILE_AFTER_MS) } },
    orderBy: { createdAt: 'asc' },
    take: 100,
  });
  let settled = 0;
  for (const payment of stale) {
    try {
      const status = await verifyAndSettle(payment.id, { source: 'reconcile', now });
      if (status !== 'PENDING') settled++;
    } catch (error) {
      logger.warn('reconcile check failed', { reference: payment.transactionRef, error: String((error as Error).message) });
    }
  }
  return { checked: stale.length, settled };
}

/** Before an unpaid order is auto-cancelled: one last check, so a successful payment is never cancelled. */
export async function hasSuccessfulPayment(orderId: string): Promise<boolean> {
  const payments = await prisma.payment.findMany({ where: { orderId } });
  for (const p of payments.filter((x) => x.status === 'PENDING' && (x.provider === 'CARD' || x.provider === 'MOBILE_MONEY'))) {
    try {
      await verifyAndSettle(p.id, { source: 'expiry' });
    } catch (error) {
      // Can't reach the provider: don't cancel yet; the next run tries again.
      logger.warn('expiry check failed', { reference: p.transactionRef, error: String((error as Error).message) });
      return true;
    }
  }
  const after = await prisma.payment.findMany({ where: { orderId, status: { in: ['PAID', 'UNPAID_AT_COUNTER'] } } });
  return after.length > 0;
}

/** Admin: record that a payment was refunded by hand (in the provider's dashboard or in cash). No money moves here. */
export async function markPaymentRefunded(paymentId: string, reason: string, now: Date = new Date()): Promise<Payment> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new HttpError(404, 'Payment not found', 'NOT_FOUND');
  if (payment.status === 'REFUNDED') throw new HttpError(409, 'This payment is already marked as refunded.', 'ALREADY_REFUNDED');
  if (payment.status !== 'PAID' && !payment.refundRequired) throw new HttpError(409, 'Only a paid payment can be marked as refunded.', 'NOT_PAID');
  const updated = await prisma.payment.update({ where: { id: paymentId }, data: { status: 'REFUNDED', refundRequired: false, refundReason: reason, refundedAt: now } });
  const order = await prisma.order.findUniqueOrThrow({ where: { id: payment.orderId } });
  await audit({ action: 'payment.mark_refunded', entity: 'order', entityId: order.publicId, before: { status: payment.status }, after: { status: 'REFUNDED', reference: payment.transactionRef, reason } });
  notifyPaymentUpdated(order);
  return updated;
}

/** For GET /restaurant and the admin ribbon. */
export const paymentMode = () => ({
  cardCheckout: getGateway().cardFlow,
  paymentTestMode: env.PAYMENT_ENV === 'sandbox' && !env.PRELAUNCH,
  prelaunch: env.PRELAUNCH,
  onlinePaymentsEnabled: !env.PRELAUNCH,
});
