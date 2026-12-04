/**
 * Diner tab bar: Menu, Bag, Orders. Shown on the Menu, Bag and Orders screens only
 * (AppShell showBottomNav). The Bag badge is the sum of quantities and bounces when it goes up.
 */
import { motion } from 'framer-motion';
import { Receipt, ShoppingBag, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NavLink, useSearchParams } from 'react-router-dom';
import { useCartItemCount } from '@/features/cart/cart.store';
import { cn } from '@/lib/cn';
import { formatItemCount } from '@/lib/format';
import { paths, withTable } from '@/lib/paths';
import { parseTableParam } from '@/lib/table';

import { t } from '@/i18n';
interface Tab {
  to: string;
  label: string;
  icon: LucideIcon;
  showCount?: boolean;
}

const TABS: Tab[] = [
  { to: paths.menu, label: 'Menu', icon: UtensilsCrossed },
  { to: paths.cart, label: 'Cart', icon: ShoppingBag, showCount: true },
  { to: paths.orders, label: 'Orders', icon: Receipt },
];

export const BOTTOM_NAV_HEIGHT_PX = 64;

function CountBadge({ count }: { count: number }) {
  const previous = useRef(count);
  const [bounce, setBounce] = useState(0);

  useEffect(() => {
    if (count > previous.current) setBounce((n) => n + 1);
    previous.current = count;
  }, [count]);

  if (count === 0) return null;
  return (
    <motion.span
      key={bounce}
      data-testid="bag-count"
      aria-hidden="true"
      initial={false}
      animate={bounce > 0 ? { scale: [1, 1.35, 1] } : undefined}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className="absolute -right-2.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-orange-500 px-1 text-[11px] font-bold leading-none text-ink ring-2 ring-white"
    >
      {count > 99 ? '99+' : count}
    </motion.span>
  );
}

export function BottomNav() {
  const count = useCartItemCount();
  const [searchParams] = useSearchParams();
  const table = parseTableParam(searchParams.get('table'));

  return (
    <nav
      aria-label={t('bottomNav.main')}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur print:hidden"
    >
      <ul className="mx-auto grid max-w-md grid-cols-3" style={{ height: BOTTOM_NAV_HEIGHT_PX }}>
        {TABS.map(({ to, label, icon: Icon, showCount }) => (
          <li key={to} className="flex">
            <NavLink
              to={withTable(to, table)}
              aria-label={showCount && count > 0 ? `${label}, ${formatItemCount(count)}` : undefined}
              className={({ isActive }) =>
                cn(
                  'relative flex flex-1 flex-col items-center justify-center gap-1 text-xs transition-colors duration-fast ease-brand',
                  isActive ? 'font-semibold text-ink' : 'font-medium text-ink-muted [@media(hover:hover)]:hover:text-ink',
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.span
                      layoutId="bottom-nav-indicator"
                      aria-hidden="true"
                      className="absolute inset-x-8 top-0 h-[3px] rounded-b-full bg-orange-500"
                      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                    />
                  )}
                  <span className="relative">
                    <Icon className={cn('h-6 w-6', isActive && 'text-orange-700')} strokeWidth={isActive ? 2.25 : 1.75} aria-hidden="true" />
                    {showCount && <CountBadge count={count} />}
                  </span>
                  <span>{label}</span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
