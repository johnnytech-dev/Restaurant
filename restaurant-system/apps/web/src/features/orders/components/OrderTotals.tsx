import type { OrderView } from '@studio-cafe/shared';
import { cn } from '@/lib/cn';
import { taxLineLabel } from '@/lib/currency';
import { formatCents, formatItemCount } from '@/lib/format';

type Totals = Pick<OrderView, 'itemCount' | 'subtotalCents' | 'taxCents' | 'serviceFeeCents' | 'deliveryFeeCents' | 'totalCents' | 'taxRateBps' | 'taxIncluded' | 'taxLabel'>;

/** Totals exactly as saved on the order (never recomputed on the client). */
export function OrderTotals({ order, totalLabel = 'Total', className }: { order: Totals; totalLabel?: string; className?: string }) {
  const rows: [string, number][] = [
    [`Subtotal (${formatItemCount(order.itemCount)})`, order.subtotalCents],
    [taxLineLabel(order.taxRateBps, order.taxIncluded ?? false, order.taxLabel), order.taxCents],
  ];
  if (order.deliveryFeeCents > 0) rows.push(['Delivery fee', order.deliveryFeeCents]);
  else rows.push(['Service fee', order.serviceFeeCents]);

  return (
    <dl className={cn('space-y-2 text-[15px]', className)}>
      {rows.map(([label, cents]) => (
        <div key={label} className="flex justify-between gap-4">
          <dt className="text-ink-soft">{label}</dt>
          <dd className="tabular-nums text-ink">{formatCents(cents)}</dd>
        </div>
      ))}
      <div className="flex items-baseline justify-between gap-4 border-t border-border pt-3" aria-live="polite">
        <dt className="text-h3 font-semibold text-ink">{totalLabel}</dt>
        <dd className="font-serif text-h1 font-semibold tabular-nums text-ink" data-testid="order-total">
          {formatCents(order.totalCents)}
        </dd>
      </div>
    </dl>
  );
}
