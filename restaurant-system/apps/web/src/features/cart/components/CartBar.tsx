import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { BOTTOM_NAV_HEIGHT_PX } from '@/components/layout/BottomNav';
import { formatCents, formatItemCount } from '@/lib/format';
import { useCartTotals } from '../cart.store';

import { t } from '@/i18n';
/**
 * Floating bar above the bottom nav on the Menu (phones and tablets; desktop has the mini-cart).
 * Shows the item count and the SUBTOTAL only; tax and fees first appear on the Bag page.
 */
export function CartBar({ href }: { href: string }) {
  const { itemCount, subtotalCents } = useCartTotals();

  return (
    <AnimatePresence>
      {itemCount > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          className="fixed inset-x-0 z-20 px-4 lg:hidden"
          style={{ bottom: `calc(${BOTTOM_NAV_HEIGHT_PX + 12}px + env(safe-area-inset-bottom))` }}
        >
          <Link
            to={href}
            className="mx-auto flex min-h-[60px] max-w-md items-center gap-3 rounded-card bg-ink px-4 text-white shadow-lg transition-transform duration-fast ease-brand active:scale-[0.98] motion-reduce:active:scale-100"
          >
            <motion.span
              key={itemCount}
              initial={{ scale: 0.8 }}
              animate={{ scale: 1 }}
              transition={{ type: 'spring', stiffness: 600, damping: 20 }}
              aria-hidden="true"
              className="flex h-8 min-w-8 items-center justify-center rounded-full bg-orange-500 px-2 text-small font-semibold tabular-nums text-ink"
            >
              {itemCount > 99 ? '99+' : itemCount}
            </motion.span>
            <span className="flex flex-1 flex-col leading-tight">
              <span className="text-[15px] font-semibold">{t('cartBar.viewCart')}</span>
              <span className="text-xs text-white/75" data-testid="cart-bar-count">
                {formatItemCount(itemCount)}
              </span>
            </span>
            <span className="flex items-center gap-2">
              <span className="sr-only">{t('cartBar.subtotal')}</span>
              <span className="text-[15px] font-semibold tabular-nums" data-testid="cart-bar-subtotal">
                {formatCents(subtotalCents)}
              </span>
              <ArrowRight className="h-4 w-4 text-orange-400" aria-hidden="true" />
            </span>
          </Link>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
