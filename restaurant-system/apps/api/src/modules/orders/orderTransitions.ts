/**
 * The only way an order's status changes.
 *
 * The database does the real work (migrations/0_init): trigger trg_orders_status_guard rejects illegal
 * transitions and stamps confirmed_at / preparing_at / ready_at / completed_at / cancelled_at, and
 * trg_orders_log_update writes order_status_events. The actor is passed to that trigger with
 * SET LOCAL app.current_user_id (set_config(..., true)), so this must run inside a transaction.
 * The shared state machine is checked first only to give a friendly error before the round trip.
 */
import { assertTransition, InvalidTransitionError, type OrderStatus } from '@studio-cafe/shared';
import type { Prisma } from '@prisma/client';
import { HttpError } from '../../utils/httpError.js';
import { errorText } from '../../utils/prisma.js';

/** Tells the audit trigger who is acting for the rest of this transaction ('' = system). */
export async function setActor(tx: Prisma.TransactionClient, actorUserId: string | null): Promise<void> {
  await tx.$executeRaw`SELECT set_config('app.current_user_id', ${actorUserId ?? ''}, true)`;
}

export async function changeStatus(
  tx: Prisma.TransactionClient,
  order: { id: string; status: OrderStatus },
  to: OrderStatus,
  actorUserId: string | null,
  extra: Prisma.OrderUpdateManyMutationInput = {},
): Promise<void> {
  try {
    assertTransition(order.status, to);
  } catch (error) {
    if (error instanceof InvalidTransitionError) {
      throw new HttpError(409, error.message, 'INVALID_STATUS_TRANSITION', { from: error.from, to: error.to });
    }
    throw error;
  }

  await setActor(tx, actorUserId);
  let updated: { count: number };
  try {
    // Only update if nobody changed the order since we read it (two tablets, double taps).
    updated = await tx.order.updateMany({ where: { id: order.id, status: order.status }, data: { status: to, ...extra } });
  } catch (error) {
    if (/Invalid order status transition/i.test(errorText(error))) {
      throw new HttpError(409, `Cannot move an order from ${order.status} to ${to}`, 'INVALID_STATUS_TRANSITION');
    }
    throw error;
  }
  if (updated.count === 0) throw new HttpError(409, 'This order was just updated. Refresh and try again.', 'ORDER_CHANGED');
}
