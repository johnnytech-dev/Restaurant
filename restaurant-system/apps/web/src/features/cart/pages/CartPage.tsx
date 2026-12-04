import type { CartLine } from '@studio-cafe/shared';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { BOTTOM_NAV_HEIGHT_PX } from '@/components/layout/BottomNav';
import { Alert, Button, EmptyState, Toast } from '@/components/ui';
import { getAuthErrorMessage as getErrorMessage } from '@/features/auth/services/authService';
import { FulfillmentSelector } from '@/features/checkout/components/FulfillmentSelector';
import { menuHref } from '@/features/menu/pages/MenuPage';
import { formatCents } from '@/lib/format';
import { paths, withTable } from '@/lib/paths';
import { parseTableParam } from '@/lib/table';
import type { CartRouteState } from '@/features/orders/useReorder';
import { useCartStore, useCartTotals } from '../cart.store';
import { CartLineItem } from '../components/CartLineItem';
import { CartSummary } from '../components/CartSummary';

import { t } from '@/i18n';
/** /cart: the bag. Lines, fulfillment choice, and the full totals (tax and fees appear from here on). */
export default function CartPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const table = parseTableParam(searchParams.get('table'));
  const highlight = searchParams.get('highlight');

  const items = useCartStore((s) => s.items);
  const fulfillment = useCartStore((s) => s.fulfillment);
  const setFulfillment = useCartStore((s) => s.setFulfillment);
  const updateQuantity = useCartStore((s) => s.updateQuantity);
  const remove = useCartStore((s) => s.remove);
  const addToCart = useCartStore((s) => s.add);
  const load = useCartStore((s) => s.load);
  const totals = useCartTotals();
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<CartLine | null>(null);
  const location = useLocation();
  const [arrival] = useState(() => location.state as CartRouteState | null);
  const [arrivalToast, setArrivalToast] = useState<string | null>(arrival?.toast ?? null);

  // Consume a one-off toast from router state (e.g. after "Order again") so it doesn't reappear on refresh.
  useEffect(() => {
    if (arrival?.toast) navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-sync on arrival so prices and sold-out flags are current.
  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<void>) {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(getErrorMessage(e));
    }
  }

  const unavailableCount = items.filter((l) => !l.isAvailable).length;
  const canCheckout = totals.itemCount > 0 && unavailableCount === 0;

  /** Remove with a 5-second Undo: the line is put back with the same dish, option, note and quantity. */
  function removeWithUndo(line: CartLine) {
    void run(async () => {
      await remove(line.id);
      setUndo(line);
    });
  }

  function undoRemove() {
    const line = undo;
    setUndo(null);
    if (!line) return;
    void run(() =>
      addToCart({
        menuItemId: line.menuItemId,
        portionOptionId: line.portionOptionId,
        quantity: line.quantity,
        notes: line.notes,
        preview: {
          name: line.name,
          imageUrl: line.imageUrl,
          category: line.category,
          prepTimeMin: line.prepTimeMin,
          unitPriceCents: line.unitPriceCents,
          portionOptionName: line.portionOptionName,
        },
      }),
    );
  }

  return (
    <AppShell
      seo={{ title: 'Your cart', noindex: true }}
      title={t('cartPage.yourCart')}
      topBar={{ backTo: menuHref(table), backLabel: 'Back to menu' }}
      showBottomNav
      contentClassName={items.length > 0 ? 'pb-48' : undefined}
    >
      <div className="mx-auto max-w-xl">
        {items.length === 0 ? (
          <EmptyState
            variant="cart"
            title={t('cartPage.yourCartIsEmpty')}
            className="py-16"
            action={
              <Button size="lg" onClick={() => navigate(menuHref(table))}>
                {t('cartPage.browseTheMenu')}</Button>
            }
          >
            {t('cartPage.addADishFromThe')}</EmptyState>
        ) : (
          <>
            <h1 className="sr-only">{t('cartPage.yourCart')}</h1>
            {error && <Alert className="mt-4">{error}</Alert>}

            <div>
              <FulfillmentSelector value={fulfillment} onChange={setFulfillment} table={table} />
            </div>

            <ul className="mt-6 space-y-3" aria-label={t('cartPage.itemsInYourCart')}>
              <AnimatePresence initial={false}>
                {items.map((line) => (
                  <motion.li
                    key={line.id}
                    layout="position"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0, marginTop: 0 }}
                    transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                    className="overflow-hidden"
                  >
                    <CartLineItem
                      line={line}
                      highlighted={highlight === line.menuItemId}
                      onQuantityChange={(quantity) => void run(() => updateQuantity(line.id, quantity))}
                      onRemove={() => removeWithUndo(line)}
                    />
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>

            <Link
              to={menuHref(table)}
              className="mt-3 inline-flex min-h-tap items-center gap-1.5 rounded-input px-1 text-small font-semibold text-ink transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:text-orange-800"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('cartPage.addMoreItems')}</Link>

            <CartSummary totals={totals} className="mt-4" />

            {unavailableCount > 0 && (
              <p className="mt-3 rounded-card bg-warning-bg px-4 py-3 text-small text-warning" role="note">
                {t('cartPage.removeSoldOut')}{unavailableCount === 1 ? 'item' : 'items'}{t('cartPage.toContinue')}</p>
            )}
          </>
        )}
      </div>

      {items.length > 0 && (
        <div className="fixed inset-x-0 z-20 px-4" style={{ bottom: `calc(${BOTTOM_NAV_HEIGHT_PX + 12}px + env(safe-area-inset-bottom))` }}>
          <div className="mx-auto max-w-md">
            <Button size="lg" shimmer fullWidth disabled={!canCheckout} className="shadow-lg" onClick={() => navigate(withTable(paths.checkout, table))}>
              {t('cartPage.goToCheckout')}{formatCents(totals.totalCents)}
            </Button>
          </div>
        </div>
      )}

      {!undo && <Toast message={arrivalToast} tone={arrival?.toastTone ?? 'success'} durationMs={7000} onDismiss={() => setArrivalToast(null)} />}
      <Toast
        message={undo ? `${undo.name} removed` : null}
        tone="info"
        durationMs={5000}
        action={{ label: 'Undo', onClick: undoRemove }}
        onDismiss={() => setUndo(null)}
      />
    </AppShell>
  );
}
