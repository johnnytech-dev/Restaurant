import { MAX_LINE_QUANTITY, MAX_NOTES_LENGTH, SOCKET_EVENTS, unitPriceCents, type MenuChangedEvent, type MenuItemDetail } from '@studio-cafe/shared';
import { useSocketEvent } from '@/lib/socket';
import { ArrowLeft, Ban, Check, Clock, Leaf, RefreshCw, WheatOff } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { Alert, Badge, Button, DietaryBadges, EmptyState, ErrorState, QuantityStepper, Skeleton } from '@/components/ui';
import { AnimatedMoney } from '@/components/ui/AnimatedMoney';
import { cn } from '@/lib/cn';
import { useCartStore } from '@/features/cart/cart.store';
import { toAuthError as toApiError } from '@/features/auth/services/authService';
import { formatCents, formatPrepTime, formatPriceDelta } from '@/lib/format';
import { parseTableParam } from '@/lib/table';
import { ContainsRow } from '../components/Allergens';
import { DishThumb } from '../components/DishThumb';
import { menuService } from '../services/menuService';
import { menuHref, type MenuRouteState } from './MenuPage';
import { track } from '@/lib/analytics';

import { t } from '@/i18n';
import { BRAND } from '@studio-cafe/shared';
/** /menu/:itemId: dish details, options, notes, quantity and "Add to cart". */
export default function ItemDetailPage() {
  const { itemId = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const table = parseTableParam(searchParams.get('table'));
  const notesId = useId();
  const notesCountId = useId();

  const [item, setItem] = useState<MenuItemDetail | null>(null);
  const [loadError, setLoadError] = useState<{ code?: string; message: string } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [selected, setSelected] = useState<Record<string, string>>({}); // group name -> option id
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [soldOutNow, setSoldOutNow] = useState(false);
  const addToCart = useCartStore((s) => s.add);

  useEffect(() => {
    let cancelled = false;
    setItem(null);
    setLoadError(null);
    menuService
      .getItem(itemId)
      .then((detail) => {
        if (cancelled) return;
        setItem(detail);
        track('menu_item_viewed', { item_id: detail.id, category: detail.category });
        // Preselect each group's default (or first) option.
        setSelected(
          Object.fromEntries(
            detail.optionGroups.map((g) => [g.name, (g.options.find((o) => o.isDefault) ?? g.options[0])?.id ?? '']),
          ),
        );
      })
      .catch((error) => !cancelled && setLoadError(toApiError(error)));
    return () => {
      cancelled = true;
    };
  }, [itemId, reloadKey]);

  // The admin changed this dish (price, photo, options, archived): refresh it in place.
  useSocketEvent<MenuChangedEvent>(SOCKET_EVENTS.MENU_CHANGED, (event) => {
    if (!itemId || (event.menuItemId && event.menuItemId !== itemId)) return;
    menuService.getItem(itemId).then(setItem, () => setReloadKey((k) => k + 1));
  });

  const backHref = menuHref(table, item?.category);
  const categoryName = item?.categoryName ?? 'Menu';

  if (loadError || !item) {
    return (
      <AppShell seo={{ title: 'Menu' }} title={t('itemDetailPage.menu')} topBar={{ backTo: menuHref(table), backLabel: 'Back to menu' }}>
        {!loadError ? (
          <div className="mx-auto max-w-xl lg:grid lg:max-w-5xl lg:grid-cols-2 lg:gap-12" aria-busy="true">
            <span className="sr-only" role="status">{t('itemDetailPage.loadingDish')}</span>
            <Skeleton className="-mx-5 -mt-4 aspect-[16/9] rounded-none sm:mx-0 sm:mt-0 sm:rounded-card lg:aspect-[4/3]" />
            <div className="space-y-3 pt-6 lg:pt-0">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-8 w-3/4" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="mt-6 h-14 w-full rounded-card" />
              <Skeleton className="h-14 w-full rounded-card" />
            </div>
          </div>
        ) : loadError.code === 'NOT_FOUND' ? (
          <EmptyState
            variant="notFound"
            title={t('itemDetailPage.weCouldnTFindThat')}
            action={
              <Link to={menuHref(table)} className="inline-flex min-h-[44px] items-center rounded-button border border-border-strong bg-white px-5 text-[15px] font-semibold text-ink shadow-sm [@media(hover:hover)]:hover:bg-surface">
                {t('itemDetailPage.backToTheMenu')}</Link>
            }
          >
            {t('itemDetailPage.itMayHaveBeenTaken')}</EmptyState>
        ) : (
          <ErrorState
            variant="offline"
            title={t('itemDetailPage.weCouldnTLoadThis')}
            action={
              <Button variant="secondary" leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />} onClick={() => setReloadKey((k) => k + 1)}>
                {t('itemDetailPage.tryAgain')}</Button>
            }
          >
            {loadError.message}
          </ErrorState>
        )}
      </AppShell>
    );
  }

  // The cart stores one option per line (portionOptionId); dishes have at most one option group.
  const group = item.optionGroups[0];
  const option = group?.options.find((o) => o.id === selected[group.name]) ?? null;
  const unitCents = unitPriceCents(item.priceCents, option?.priceDeltaCents ?? 0);
  const soldOut = !item.isAvailable || soldOutNow;

  async function handleAdd() {
    if (!item || soldOut) return;
    setAdding(true);
    setAddError(null);
    try {
      await addToCart({
        menuItemId: item.id,
        portionOptionId: option?.id ?? null,
        quantity,
        notes,
        preview: {
          name: item.name,
          imageUrl: item.imageUrl,
          category: item.category,
          unitPriceCents: unitCents,
          portionOptionName: option?.name ?? null,
        },
      });
      const state: MenuRouteState = { toast: quantity > 1 ? `Added ${quantity} × ${item.name}` : `Added ${item.name}` };
      navigate(backHref, { state });
    } catch (error) {
      const { code, message } = toApiError(error);
      if (code === 'ITEM_UNAVAILABLE') setSoldOutNow(true);
      setAddError(message);
      setAdding(false);
    }
  }

  return (
    <AppShell
      seo={{ title: item.name, description: item.description || `${item.name} at ${BRAND.name}.`, path: `/menu/${item.id}` }}
      title={categoryName}
      topBar={{ backTo: backHref, backLabel: 'Back to menu', className: 'hidden sm:block' }}
      contentClassName="pb-36 lg:pb-12"
    >
      <article className="mx-auto max-w-xl lg:grid lg:max-w-5xl lg:grid-cols-2 lg:items-start lg:gap-12">
        {/* Photo: edge to edge on phones with a floating back button. */}
        <div className="relative -mx-5 -mt-4 sm:mx-0 sm:mt-0 lg:sticky lg:top-20">
          <DishThumb
            name={item.name}
            imageUrl={item.imageUrl}
            category={item.category}
            priority
            sizes="(min-width: 1024px) 480px, (min-width: 640px) 576px, 100vw"
            className={cn('aspect-[16/9] w-full rounded-none sm:rounded-card lg:aspect-[4/3]', soldOut && 'opacity-60 grayscale')}
            iconClassName="h-16 w-16"
          />
          {(soldOut || item.isVegan || item.isGlutenFree) && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap gap-1.5 bg-gradient-to-t from-ink/55 to-transparent p-4 pt-12 sm:rounded-b-card">
              {soldOut && <Badge variant="soldOut" className="shadow-sm" />}
              <DietaryBadges isVegan={item.isVegan} isGlutenFree={item.isGlutenFree} />
            </div>
          )}
          <Link
            to={backHref}
            aria-label={t('itemDetailPage.backToMenu')}
            className="absolute left-4 top-[calc(12px+env(safe-area-inset-top))] flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-ink shadow-md backdrop-blur transition-transform duration-fast ease-brand active:scale-95 sm:hidden"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </Link>
        </div>

        <div className="pt-5 sm:pt-6 lg:pt-0">
          <p className="eyebrow">{categoryName}</p>
          <div className="mt-1.5 flex items-start justify-between gap-4">
            <h1 className="text-h1 font-semibold text-ink">{item.name}</h1>
            <p className={cn('shrink-0 pt-1 text-h3 font-semibold tabular-nums', soldOut ? 'text-ink-soft' : 'text-ink')}>{formatCents(item.priceCents)}</p>
          </div>
          {item.description && <p className="mt-3 text-body text-ink-soft">{item.description}</p>}

          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-small text-ink-soft" aria-label={t('itemDetailPage.aboutThisDish')}>
            {soldOut ? (
              <li className="inline-flex items-center gap-1.5">
                <Ban className="h-4 w-4" aria-hidden="true" />{t('itemDetailPage.soldOutRightNow')}</li>
            ) : (
              <li className="inline-flex items-center gap-1.5">
                <Clock className="h-4 w-4" aria-hidden="true" />{t('itemDetailPage.readyInAbout')}{formatPrepTime(item.prepTimeMin)}
              </li>
            )}
            {item.isVegan && (
              <li className="inline-flex items-center gap-1.5">
                <Leaf className="h-4 w-4 text-success" aria-hidden="true" />{t('itemDetailPage.vegan')}</li>
            )}
            {item.isGlutenFree && (
              <li className="inline-flex items-center gap-1.5">
                <WheatOff className="h-4 w-4 text-warning" aria-hidden="true" />{t('itemDetailPage.glutenFree')}</li>
            )}
          </ul>

          {item.allergens && <ContainsRow allergens={item.allergens} className="mt-5 rounded-card bg-surface px-4 py-3" />}

          {item.optionGroups.map((g) => (
            <fieldset key={g.name} className="mt-8" disabled={soldOut}>
              <legend className="flex w-full items-baseline justify-between text-h3 font-semibold text-ink">
                {g.name}
                <span className="text-xs font-medium text-ink-soft">{t('itemDetailPage.choose1')}</span>
              </legend>
              <div className="mt-3 space-y-2">
                {g.options.map((o) => (
                  <label
                    key={o.id}
                    className={cn(
                      'group flex min-h-[56px] cursor-pointer items-center gap-3 rounded-card border border-border bg-white px-4 transition-[background-color,border-color] duration-fast ease-brand',
                      '[@media(hover:hover)]:hover:border-border-strong has-[:checked]:border-orange-500 has-[:checked]:bg-orange-50',
                      'has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink',
                      'has-[:disabled]:cursor-not-allowed has-[:disabled]:bg-disabled-bg',
                    )}
                  >
                    <input
                      type="radio"
                      name={`option-${g.name}`}
                      value={o.id}
                      checked={selected[g.name] === o.id}
                      onChange={() => setSelected((prev) => ({ ...prev, [g.name]: o.id }))}
                      className="sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-border-strong bg-white transition-colors duration-fast ease-brand group-has-[:checked]:border-orange-500 group-has-[:checked]:bg-orange-500"
                    >
                      <Check className="h-3 w-3 scale-0 text-ink transition-transform duration-fast ease-brand group-has-[:checked]:scale-100" strokeWidth={3} />
                    </span>
                    <span className="flex-1 text-[15px] font-medium text-ink">{o.name}</span>
                    <span className="text-small tabular-nums text-ink-soft">{formatPriceDelta(o.priceDeltaCents)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}

          <div className="mt-8">
            <label htmlFor={notesId} className="text-h3 font-semibold text-ink">
              {t('itemDetailPage.specialInstructions')}<span className="text-small font-normal text-ink-soft">{t('itemDetailPage.optional')}</span>
            </label>
            <textarea
              id={notesId}
              value={notes}
              onChange={(e) => setNotes(e.target.value.slice(0, MAX_NOTES_LENGTH))}
              maxLength={MAX_NOTES_LENGTH}
              rows={3}
              disabled={soldOut}
              aria-describedby={notesCountId}
              placeholder={t('itemDetailPage.eGNoOnionsSauce')}
              className="mt-2 w-full resize-none rounded-input border border-border-strong bg-white p-3 text-base text-ink placeholder:text-ink-muted transition-[border-color,box-shadow] duration-fast ease-brand [@media(hover:hover)]:hover:border-ink-muted focus:border-ink focus:shadow-focus focus:outline-none disabled:cursor-not-allowed disabled:bg-disabled-bg"
            />
            <p
              id={notesCountId}
              className={cn('mt-1 text-right text-xs tabular-nums', notes.length >= MAX_NOTES_LENGTH - 20 ? 'font-medium text-warning' : 'text-ink-muted')}
            >
              {notes.length}/{MAX_NOTES_LENGTH}
            </p>
          </div>

          <div className="mt-4 flex items-center justify-between">
            <span className="text-h3 font-semibold text-ink">{t('itemDetailPage.quantity')}</span>
            <QuantityStepper size="lg" value={quantity} onChange={setQuantity} min={1} max={MAX_LINE_QUANTITY} itemName={item.name} disabled={soldOut} />
          </div>

          {addError && <Alert className="mt-5">{addError}</Alert>}

          {/* Add bar: sticky at the bottom on phones and tablets, inline on desktop. */}
          <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-white/95 px-5 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3 shadow-[0_-4px_12px_rgba(20,14,8,0.06)] lg:static lg:mt-8 lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none">
            <div className="mx-auto max-w-xl lg:max-w-none">
              <Button size="lg" fullWidth loading={adding} disabled={soldOut} onClick={() => void handleAdd()}>
                {soldOut ? (
                  'Sold out'
                ) : (
                  <>
                    {t('itemDetailPage.addToCart')}<AnimatedMoney cents={unitCents * quantity} />
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      </article>
    </AppShell>
  );
}
