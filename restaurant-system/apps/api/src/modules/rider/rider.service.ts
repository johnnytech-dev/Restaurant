/** Riders: READY delivery orders to take out, and "Mark delivered" (READY -> COMPLETED, delivery only). */
import type { RiderOrder } from '@studio-cafe/shared';
import { prisma } from '../../utils/prisma.js';

export async function listRiderOrders(): Promise<RiderOrder[]> {
  const rows = await prisma.order.findMany({
    where: { status: 'READY', fulfillmentType: 'DELIVERY' },
    orderBy: { readyAt: 'asc' },
    include: {
      user: { select: { fullName: true } },
      items: { orderBy: [{ itemName: 'asc' }, { id: 'asc' }] },
      payments: { select: { status: true, provider: true, amountCents: true } },
    },
  });
  return rows.map((o) => {
    const cash = o.payments.find((p) => p.status === 'UNPAID_AT_COUNTER' && p.provider === 'CASH_ON_DELIVERY');
    return {
      id: o.id,
      publicId: o.publicId,
      readyAt: o.readyAt?.toISOString() ?? null,
      contactPhone: o.contactPhone,
      customerName: o.user?.fullName ?? null,
      address: { line1: o.deliveryLine1 ?? '', line2: o.deliveryLine2, city: o.deliveryCity ?? '', notes: o.deliveryNotes },
      items: o.items.map((i) => ({ name: i.itemName, quantity: i.quantity, optionName: i.optionName, notes: i.notes })),
      totalCents: o.totalCents,
      collectCents: cash?.amountCents ?? 0,
    };
  });
}
