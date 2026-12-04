import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyIllustration } from '@/components/ui';
import { formatCents, formatItemCount } from '@/lib/format';
import { useCartStore, useCartTotals } from '../cart.store';

import { t } from '@/i18n';
/** Desktop menu sidebar: what's in the bag so far, the subtotal, and a link to review it. */
export function MiniCart({ href }: { href: string }) {
  const items = useCartStore((s) => s.items);
  const { itemCount, subtotalCents } = useCartTotals();

  return (
    <aside aria-labelledby="mini-cart-title" className="rounded-card border border-border bg-white p-5 shadow-sm">
      <h2 id="mini-cart-title" className="text-h3 font-semibold text-ink">
        {t('miniCart.yourOrder')}</h2>
      {itemCount === 0 ? (
        <div className="flex flex-col items-center py-6 text-center">
          <EmptyIllustration variant="cart" className="h-16 w-16" />
          <p className="mt-3 text-small text-ink-soft">{t('miniCart.yourCartIsEmptyAdd')}</p>
        </div>
      ) : (
        <>
          <ul className="mt-4 space-y-3">
            {items.map((line) => (
              <li key={line.id} className="flex items-start justify-between gap-3 text-small">
                <span className="min-w-0">
                  <span className="font-medium text-ink">
                    <span className="tabular-nums text-ink-soft">{line.quantity}×</span> {line.name}
                  </span>
                  {line.portionOptionName && <span className="block truncate text-xs text-ink-soft">{line.portionOptionName}</span>}
                </span>
                <span className={line.isAvailable ? 'shrink-0 tabular-nums text-ink' : 'shrink-0 tabular-nums text-ink-muted'}>
                  {line.isAvailable ? formatCents(line.lineTotalCents) : t('miniCart.soldOut')}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex items-baseline justify-between border-t border-border pt-4">
            <span className="text-small text-ink-soft">{t('miniCart.subtotal')}{formatItemCount(itemCount)}</span>
            <span className="text-base font-semibold tabular-nums text-ink">{formatCents(subtotalCents)}</span>
          </div>
          <Link
            to={href}
            className="mt-4 flex min-h-[44px] items-center justify-center gap-2 rounded-button bg-orange-500 px-5 text-[15px] font-semibold text-ink shadow-sm transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:bg-orange-400 active:bg-orange-600"
          >
            {t('miniCart.reviewOrder')}<ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </>
      )}
    </aside>
  );
}
