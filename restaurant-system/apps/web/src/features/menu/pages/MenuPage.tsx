import {
  type MenuCategory,
  type MenuCategoryId,
  type MenuItemSummary,
  type MenuStatus,
  SOCKET_EVENTS,
  type MenuAvailabilityEvent,
  type MenuChangedEvent,
} from '@studio-cafe/shared';
import { useSocketEvent } from '@/lib/socket';
import { Clock, RefreshCw, Search } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { Alert, Button, EmptyState, ErrorState, Skeleton, Toast } from '@/components/ui';
import { CartBar } from '@/features/cart/components/CartBar';
import { MiniCart } from '@/features/cart/components/MiniCart';
import { useCartStore } from '@/features/cart/cart.store';
import { getAuthErrorMessage as getErrorMessage } from '@/features/auth/services/authService';
import { useRestaurantInfo } from '@/features/restaurant/restaurantService';
import { cn } from '@/lib/cn';
import { restaurantJsonLd } from '@/lib/seo';
import { paths, withTable } from '@/lib/paths';
import { RatingChip, useRatingsSummary } from '@/features/ratings/Ratings';
import { TableChip } from '@/features/table/TableChip';
import { useCurrentTable } from '@/features/table/table';
import { CategoryTabs, categoryPanelId, categoryTabId } from '../components/CategoryTabs';
import { MenuItemCard, MenuItemCardSkeleton } from '../components/MenuItemCard';
import { MenuFilterBar } from '../components/MenuFilterBar';
import { MenuStatusPill } from '../components/MenuStatusPill';
import { applyFilters, clearFilters, hasAnyFilter, readFilters, writeFilters, type MenuFilters } from '../menuFilters';
import { menuService } from '../services/menuService';
import { InstallCard } from '@/pwa/InstallCard';

import { t } from '@/i18n';
import { BRAND } from '@studio-cafe/shared';
/** Router state other screens can pass to show a toast on arrival, e.g. after adding a dish. */
export interface MenuRouteState {
  toast?: string;
}

/** Builds a /menu URL that keeps ?table= and selects a category. */
export function menuHref(table: string | null | undefined, category?: string): string {
  const params = new URLSearchParams();
  if (table) params.set('table', table);
  if (category) params.set('category', category);
  const query = params.toString();
  return query ? `${paths.menu}?${query}` : paths.menu;
}

export default function MenuPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const table = useCurrentTable();
  const categoryParam = searchParams.get('category') ?? '';

  const [categories, setCategories] = useState<MenuCategory[] | null>(null);
  const [items, setItems] = useState<MenuItemSummary[] | null>(null);
  const [status, setStatus] = useState<MenuStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>((location.state as MenuRouteState | null)?.toast ?? null);
  const addToCart = useCartStore((s) => s.add);
  const info = useRestaurantInfo();
  const ratings = useRatingsSummary();
  // Search and filters are client-side over the dishes already loaded, and live in the URL (?q=&vegan=1&gf=1&avail=1&no=).
  const filters = readFilters(searchParams);
  const searchInput = useRef<HTMLInputElement>(null);
  const updateFilters = useCallback(
    (patch: Partial<MenuFilters>) => setSearchParams((current) => writeFilters(current, patch), { replace: true }),
    [setSearchParams],
  );
  const resetFilters = () => setSearchParams((current) => clearFilters(current), { replace: true });

  // The kitchen marked a dish sold out (or back in stock): update the list without a reload.
  useSocketEvent<MenuAvailabilityEvent>(SOCKET_EVENTS.MENU_AVAILABILITY, (e) =>
    setItems((list) => list?.map((i) => (i.id === e.menuItemId ? { ...i, isAvailable: e.isAvailable } : i)) ?? null),
  );

  // The admin added, edited, re-priced, archived or re-photographed something: refetch quietly.
  useSocketEvent<MenuChangedEvent>(SOCKET_EVENTS.MENU_CHANGED, () => setReloadKey((k) => k + 1));

  // Consume a one-off toast from router state so it doesn't reappear on refresh.
  useEffect(() => {
    if ((location.state as MenuRouteState | null)?.toast) {
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    Promise.all([menuService.getCategories(), menuService.getItems()])
      .then(([nextCategories, nextItems]) => {
        if (cancelled) return;
        setCategories(nextCategories);
        setItems(nextItems);
      })
      .catch((error) => !cancelled && setLoadError(getErrorMessage(error)));
    menuService
      .getStatus()
      .then((next) => !cancelled && setStatus(next))
      .catch(() => undefined); // the pill just stays hidden
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const active: MenuCategoryId = categories?.some((c) => c.id === categoryParam) ? categoryParam : (categories?.[0]?.id ?? '');
  const activeName = categories?.find((c) => c.id === active)?.name ?? '';

  function selectCategory(id: MenuCategoryId) {
    // Picking a category ends a search (filter chips stay on).
    setSearchParams(
      (current) => {
        const next = writeFilters(current, { q: '' });
        next.set('category', id);
        return next;
      },
      { replace: true },
    );
  }

  const detailHref = (id: string) => withTable(paths.menuItem(id), table);

  async function handleQuickAdd(item: MenuItemSummary) {
    if (item.hasOptions) {
      navigate(detailHref(item.id));
      return;
    }
    setActionError(null);
    setAddingId(item.id);
    try {
      await addToCart({
        menuItemId: item.id,
        portionOptionId: null,
        quantity: 1,
        preview: {
          name: item.name,
          imageUrl: item.imageUrl,
          category: item.category,
          unitPriceCents: item.priceCents,
          prepTimeMin: item.prepTimeMin,
          portionOptionName: null,
        },
      });
      setToast(`Added ${item.name}`);
    } catch (error) {
      setActionError(getErrorMessage(error));
    } finally {
      setAddingId(null);
    }
  }

  const query = filters.q.trim();
  const filtering = hasAnyFilter(filters);
  const results = applyFilters(items ?? [], filters, active);

  return (
    <AppShell
      seo={{
        title: 'Menu',
        description: `Browse the ${BRAND.name} menu: starters, mains, drinks and desserts. Order at your table, for pickup or delivery.`,
        path: paths.menu,
        jsonLd: info ? restaurantJsonLd(info) : null,
      }}
      title={<span className="font-serif text-lg font-semibold">{t('menuPage.brandName')}</span>}
      topBar={{
        right: (
          <span className="flex items-center gap-1">
            <TableChip />
            <button
              type="button"
              onClick={() => {
                searchInput.current?.focus();
                searchInput.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
              }}
              aria-controls="menu-search"
              aria-label={t('menuPage.searchTheMenu')}
              className="flex h-11 w-11 items-center justify-center rounded-full text-ink transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:bg-fill"
            >
              <Search className="h-5 w-5" aria-hidden="true" />
            </button>
          </span>
        ),
      }}
      showBottomNav
      contentClassName="pb-44 lg:max-w-6xl"
    >
      {/* Desktop hero band */}
      <section aria-label={t('menuPage.aboutTheRestaurant')} className="mb-8 hidden items-end justify-between gap-6 rounded-card bg-surface px-8 py-7 lg:flex">
        <div>
          <p className="eyebrow !text-ink-soft">{t('menuPage.seasonalKitchen')}</p>
          <h2 className="mt-2 font-serif text-display font-semibold text-ink">{t('menuPage.brandName')}</h2>
          <p className="mt-2 max-w-lg text-body text-ink-soft">{t('menuPage.seasonalPlatesSmallBatchBrews')}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <MenuStatusPill status={status} />
          {status && (
            <p className="flex items-center gap-1.5 text-small tabular-nums text-ink-soft">
              <Clock className="h-4 w-4" aria-hidden="true" />{t('menuPage.openDaily')}{status.opensAt}–{status.closesAt}
            </p>
          )}
        </div>
      </section>

      <div className="lg:grid lg:grid-cols-[200px_minmax(0,1fr)_280px] lg:items-start lg:gap-8">
        {/* Desktop category sidebar */}
        <nav aria-label={t('menuPage.categories')} className="sticky top-20 hidden lg:block">
          <p className="eyebrow px-3">{t('menuPage.categories')}</p>
          <ul className="mt-2 space-y-0.5">
            {(categories ?? []).map((c) => {
              const current = c.id === active && !query;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => selectCategory(c.id)}
                    aria-current={current ? 'true' : undefined}
                    className={cn(
                      'flex min-h-[44px] w-full items-center justify-between rounded-input px-3 text-left text-[15px] transition-colors duration-fast ease-brand',
                      current ? 'bg-orange-50 font-semibold text-ink shadow-[inset_3px_0_0_theme(colors.orange.500)]' : 'text-ink-soft [@media(hover:hover)]:hover:bg-surface [@media(hover:hover)]:hover:text-ink',
                    )}
                  >
                    {c.name}
                    <span className="text-xs tabular-nums text-ink-muted">{c.itemCount}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="min-w-0">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-h1 font-semibold text-ink lg:sr-only">{t('menuPage.menu')}</h1>
            <span className="flex items-center gap-2">
              <MenuStatusPill status={status} className="lg:hidden" />
              <RatingChip summary={ratings} />
            </span>
            <p aria-hidden="true" className="hidden text-h2 font-semibold text-ink lg:block">
              {query ? t('menuPage.searchResults') : activeName}
            </p>
          </header>

          <div className="mt-4">
            <MenuFilterBar ref={searchInput} filters={filters} onChange={updateFilters} count={items ? results.length : null} />
          </div>

          {status && !status.isOpen && (
            <p className="mt-4 flex items-start gap-2 rounded-card bg-surface px-4 py-3 text-small text-ink-soft">
              <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {t('menuPage.weReClosedRightNow')}{status.opensAt}{t('menuPage.youCanStillBrowseAnd')}{' '}
                <Link to={paths.closed} className="font-semibold text-ink underline decoration-border-strong underline-offset-4 hover:decoration-orange-600">
                  {t('menuPage.openingHours')}</Link>
              </span>
            </p>
          )}

          <InstallCard className="mt-4" />

          {actionError && <Alert className="mt-4">{actionError}</Alert>}

          {loadError ? (
            <ErrorState
              variant="offline"
              title={t('menuPage.weCouldnTLoadThe')}
              action={
                <Button variant="secondary" leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />} onClick={() => setReloadKey((k) => k + 1)}>
                  {t('menuPage.tryAgain')}</Button>
              }
            >
              {loadError}
            </ErrorState>
          ) : (
            <>
              <div className={cn('sticky top-14 z-10 -mx-5 mt-4 bg-white/95 px-5 py-2 sm:-mx-6 sm:px-6 lg:hidden', query && 'hidden')}>
                {categories ? (
                  <CategoryTabs categories={categories} value={active} onChange={selectCategory} />
                ) : (
                  <div className="flex gap-2" aria-hidden="true">
                    {[96, 80, 80, 92].map((w) => (
                      <Skeleton key={w} className="h-11 rounded-full" style={{ width: w }} />
                    ))}
                  </div>
                )}
              </div>

              <section
                id={categoryPanelId}
                role={categories && !query ? 'tabpanel' : undefined}
                aria-labelledby={categories && !query ? categoryTabId(active) : undefined}
                aria-busy={!items}
                aria-live={query ? 'polite' : undefined}
                className="mt-3 lg:mt-4"
              >
                <h2 className="sr-only">{query ? `Dishes matching “${query}”` : activeName}</h2>
                {!items ? (
                  <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
                    {Array.from({ length: 4 }, (_, i) => (
                      <MenuItemCardSkeleton key={i} />
                    ))}
                  </div>
                ) : results.length === 0 ? (
                  filtering ? (
                    <EmptyState
                      variant="search"
                      title={t('menuPage.noDishesMatchYourFilters')}
                      action={
                        <Button variant="secondary" onClick={resetFilters}>
                          {t('menuPage.clearFilters')}</Button>
                      }
                    >
                      {query ? `Nothing matches “${query}” with these filters. Try another word or fewer filters.` : t('menuPage.tryFewerFiltersOrAnother')}
                    </EmptyState>
                  ) : (
                    <EmptyState variant="soldOut" title={t('menuPage.nothingHereYet')}>
                      {t('menuPage.checkBackSoonOrTry')}</EmptyState>
                  )
                ) : (
                  <ul className="grid gap-3 sm:grid-cols-2 sm:gap-4">
                    {results.map((item, index) => (
                      <li key={item.id}>
                        <MenuItemCard item={item} href={detailHref(item.id)} adding={addingId === item.id} onQuickAdd={handleQuickAdd} priority={index < 2} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>

        {/* Desktop mini-cart */}
        <div className="sticky top-20 hidden lg:block">
          <MiniCart href={withTable(paths.cart, table)} />
        </div>
      </div>

      <CartBar href={withTable(paths.cart, table)} />
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
