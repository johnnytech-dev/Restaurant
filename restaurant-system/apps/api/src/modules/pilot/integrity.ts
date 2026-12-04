/**
 * Data-integrity check (daily with the owner's summary, and on demand: npm run integrity).
 * Read-only: it never changes data, it only reports. Looks at the last `days` days (default 7):
 *   - total_mismatch       order total != items + fees (+ tax when added on top), or subtotal != sum of lines
 *   - paid_not_confirmed   a PAID payment whose order was never confirmed (still unpaid, or cancelled)
 *   - stuck_pending        PENDING_PAYMENT more than 5 minutes past its payment deadline (the expiry job should
 *                          have cancelled or confirmed it)
 *   - completed_no_payment a COMPLETED order with no payment record at all
 *   - completed_unpaid     a COMPLETED order still marked "pay at counter" (money not recorded as collected)
 *   - duplicate_payment    an order with more than one successful payment (or one flagged "refund needed")
 */
import { formatOrderNumber } from '@studio-cafe/shared';
import { prisma } from '../../utils/prisma.js';

export type IntegrityKind = 'total_mismatch' | 'paid_not_confirmed' | 'stuck_pending' | 'completed_no_payment' | 'completed_unpaid' | 'duplicate_payment';

export interface IntegrityProblem {
  kind: IntegrityKind;
  order: string;
  detail: string;
}

export interface IntegrityReport {
  checkedSince: string;
  ordersChecked: number;
  problems: IntegrityProblem[];
}

const STUCK_GRACE_MS = 5 * 60_000;
const MAX_ORDERS = 5000;

export async function findIntegrityProblems(now: Date = new Date(), days = 7): Promise<IntegrityReport> {
  const since = new Date(now.getTime() - days * 24 * 3_600_000);
  const orders = await prisma.order.findMany({
    where: { createdAt: { gte: since } },
    include: { items: true, payments: true },
    orderBy: { createdAt: 'asc' },
    take: MAX_ORDERS,
  });
  const problems: IntegrityProblem[] = [];
  const add = (kind: IntegrityKind, publicId: string, detail: string) => problems.push({ kind, order: formatOrderNumber(publicId), detail });

  for (const o of orders) {
    const lines = o.items.reduce((sum, i) => sum + (i.lineTotalCents ?? i.unitPriceCents * i.quantity), 0);
    const expectedTotal = o.subtotalCents + o.serviceFeeCents + o.deliveryFeeCents + (o.taxIncluded ? 0 : o.taxCents);
    if (lines !== o.subtotalCents) add('total_mismatch', o.publicId, `subtotal ${o.subtotalCents} but items add up to ${lines}`);
    if (expectedTotal !== o.totalCents) add('total_mismatch', o.publicId, `total ${o.totalCents} but subtotal + fees${o.taxIncluded ? '' : ' + tax'} = ${expectedTotal}`);

    const paid = o.payments.filter((p) => p.status === 'PAID');
    if (paid.length && !o.confirmedAt) add('paid_not_confirmed', o.publicId, `${paid.length} PAID payment(s) (${paid.map((p) => p.transactionRef ?? p.id).join(', ')}) but the order is ${o.status}`);

    if (o.status === 'PENDING_PAYMENT' && o.paymentExpiresAt && o.paymentExpiresAt.getTime() < now.getTime() - STUCK_GRACE_MS) {
      add('stuck_pending', o.publicId, `still waiting for payment ${Math.round((now.getTime() - o.paymentExpiresAt.getTime()) / 60_000)} min after its deadline`);
    }

    if (o.status === 'COMPLETED') {
      if (o.payments.length === 0) add('completed_no_payment', o.publicId, 'completed without any payment record');
      else if (!paid.length && o.payments.some((p) => p.status === 'UNPAID_AT_COUNTER')) add('completed_unpaid', o.publicId, 'completed but still marked "pay at counter"; mark it paid in Admin > Orders if the money was taken');
    }

    const settledOrFlagged = o.payments.filter((p) => p.status === 'PAID' || (p.refundRequired && p.status !== 'REFUNDED'));
    if (settledOrFlagged.length > 1) add('duplicate_payment', o.publicId, `${settledOrFlagged.length} successful payments: ${settledOrFlagged.map((p) => p.transactionRef ?? p.id).join(', ')}`);
  }
  return { checkedSince: since.toISOString(), ordersChecked: orders.length, problems };
}
