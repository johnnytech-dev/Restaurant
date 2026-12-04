import type { CartTotals } from '@studio-cafe/shared';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatCents, formatItemCount } from '@/lib/format';
import { taxLineLabel, useCurrencyStore } from '@/lib/currency';
import { useCartStore } from '../cart.store';

import { t } from '@/i18n';
/** Subtotal, tax, fee and total on the warm surface. All numbers come straight from calculateTotals(). */
export function CartSummary({ totals, className, showTitle = true }: { totals: CartTotals; className?: string; showTitle?: boolean }) {
  const taxRateBps = useCartStore((s) => s.pricing.taxRateBps);
  const taxLabel = useCurrencyStore((s) => s.taxLabel);
  const rows: [string, number][] = [
    [`Subtotal (${formatItemCount(totals.itemCount)})`, totals.subtotalCents],
    // "VAT (18%)" added on top, or "VAT included (18%)" when menu prices already include it.
    [taxLineLabel(taxRateBps, totals.taxIncluded, taxLabel), totals.taxCents],
    [totals.feeLabel, totals.feeCents],
  ];

  return (
    <section aria-labelledby="order-summary-title" className={cn('rounded-card bg-surface p-4 sm:p-5', className)}>
      <h2 id="order-summary-title" className={showTitle ? 'text-h3 font-semibold text-ink' : 'sr-only'}>
        {t('cartSummary.orderSummary')}</h2>
      <dl className={cn('space-y-2.5 text-[15px]', showTitle && 'mt-4')}>
        {rows.map(([label, cents]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="text-ink-soft">{label}</dt>
            <dd className="tabular-nums text-ink">{formatCents(cents)}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-4 border-t border-border-strong/60 pt-3">
          <dt className="text-h3 font-semibold text-ink">{t('cartSummary.total')}</dt>
          <dd className="text-h2 font-semibold tabular-nums text-ink" data-testid="cart-total">
            {formatCents(totals.totalCents)}
          </dd>
        </div>
      </dl>
      <details className="group mt-3 text-small text-ink-soft">
        <summary className="inline-flex min-h-[36px] cursor-pointer list-none items-center gap-1 rounded-input font-medium text-ink-soft [@media(hover:hover)]:hover:text-ink [&::-webkit-details-marker]:hidden">
          {t('cartSummary.orderDetails')}<ChevronDown className="h-4 w-4 transition-transform duration-fast ease-brand group-open:rotate-180" aria-hidden="true" />
        </summary>
        <p className="mt-1 max-w-prose">
          {totals.taxIncluded
            ? t('cartSummary.taxIncludedNote', { label: taxLabel, pct: taxRateBps / 100 })
            : t('cartSummary.taxAddedNote', { label: taxLabel, pct: taxRateBps / 100 })}{totals.feeLabel === 'Delivery fee' ? t('cartSummary.theDeliveryFeeCoversGetting') : t('cartSummary.theServiceFeeAppliesTo')}{t('cartSummary.soldOutItemsAreNever')}</p>
      </details>
    </section>
  );
}
