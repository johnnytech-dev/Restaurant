import type { OrderItemView } from '@studio-cafe/shared';
import { cn } from '@/lib/cn';
import { formatCents } from '@/lib/format';

import { t } from '@/i18n';
/** Saved order lines: "2x Cold Brew Tonic  UGX 12,000", option in quiet text, "2 x UGX 6,000" in small text. */
export function OrderItemsList({ items, className, showPrices = true }: { items: OrderItemView[]; className?: string; showPrices?: boolean }) {
  return (
    <ul className={cn('divide-y divide-border', className)}>
      {items.map((item) => (
        <li key={item.id} className="flex justify-between gap-4 py-3 first:pt-0 last:pb-0">
          <div className="min-w-0">
            <p className="text-[15px] text-ink">
              <span className="font-semibold tabular-nums">{item.quantity}x</span> {item.name}
            </p>
            {item.optionName && <p className="text-small text-ink-soft">{item.optionName}</p>}
            {item.notes && (
              <p className="text-small text-ink-soft">
                <span className="font-medium text-ink">{t('orderItemsList.note')}</span> {item.notes}
              </p>
            )}
            {showPrices && item.quantity > 1 && (
              <p className="text-xs tabular-nums text-ink-soft">
                {item.quantity} x {formatCents(item.unitPriceCents)}
              </p>
            )}
          </div>
          {showPrices && <p className="shrink-0 text-[15px] tabular-nums text-ink">{formatCents(item.lineTotalCents)}</p>}
        </li>
      ))}
    </ul>
  );
}
