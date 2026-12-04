/**
 * /checkout (step 1 of 2): how to get the order, a contact phone, and the summary.
 * "Continue to payment" creates the order (PENDING_PAYMENT) and opens /payment/:orderId.
 * Guards: an empty bag goes back to /cart; a guest without a table goes to /login?returnTo=/checkout.
 */
import { estimateMinutes, formatClockTime, type DeliveryAddress, type FulfillmentType } from '@studio-cafe/shared';
import { AnimatePresence, motion } from 'framer-motion';
import { Clock, Lock, MapPin, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { Alert, Button, Card, Checkbox, Input, PhoneField } from '@/components/ui';
import { COUNTRY_CODES, DEFAULT_COUNTRY, splitE164 } from '@/features/auth/countryCodes';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { toAuthError as toApiError } from '@/features/auth/services/authService';
import { useCartStore, useCartTotals } from '@/features/cart/cart.store';
import { CartSummary } from '@/features/cart/components/CartSummary';
import { DishThumb } from '@/features/menu/components/DishThumb';
import { cn } from '@/lib/cn';
import { addressApi, orderApi } from '@/features/orders/services/orders.service';
import { useRestaurantInfo } from '@/features/restaurant/restaurantService';
import { formatCents } from '@/lib/format';
import { paths, withTable } from '@/lib/paths';
import { parseTableParam } from '@/lib/table';
import { OFFLINE_PAY_REASON, useOnline } from '@/lib/online';
import { useTableStore } from '@/features/table/table';
import { validateCheckout, type CheckoutField } from '../checkout.schema';
import { CheckoutProgress } from '../components/CheckoutProgress';
import { FulfillmentCards } from '../components/FulfillmentCards';
import { track } from '@/lib/analytics';

import { t } from '@/i18n';
const panel = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -8 },
  transition: { duration: 0.2, ease: [0.22, 1, 0.36, 1] },
} as const;

export default function CheckoutPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const storedTable = useTableStore((s) => s.table);
  // ?table= from the QR code, else the table remembered for this tab (TableSync).
  const table = parseTableParam(searchParams.get('table')) ?? storedTable;
  const knownTable = table && /^\d{1,3}$/.test(table) ? table : null;
  const { user } = useAuth();
  const online = useOnline();
  const info = useRestaurantInfo();

  const items = useCartStore((s) => s.items);
  const fulfillment = useCartStore((s) => s.fulfillment);
  const fulfillmentChosen = useCartStore((s) => s.fulfillmentChosen);
  const setFulfillment = useCartStore((s) => s.setFulfillment);
  const load = useCartStore((s) => s.load);
  const totals = useCartTotals();

  const prefill = user?.phone ? splitE164(user.phone) : null;
  const [tableNumber, setTableNumber] = useState(knownTable ?? '');
  const [editingTable, setEditingTable] = useState(!knownTable);
  const [line1, setLine1] = useState('');
  const [line2, setLine2] = useState('');
  const [city, setCity] = useState('');
  const [saveAddress, setSaveAddress] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState<DeliveryAddress[]>([]);
  const [countryIso, setCountryIso] = useState(prefill?.country.iso ?? DEFAULT_COUNTRY.iso);
  const [nationalNumber, setNationalNumber] = useState(prefill?.nationalNumber ?? '');
  const [errors, setErrors] = useState<Partial<Record<CheckoutField, string>>>({});
  const [apiError, setApiError] = useState<{ code?: string; message: string; itemId?: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const fieldRefs = useRef<Partial<Record<CheckoutField, HTMLInputElement | null>>>({});

  useEffect(() => {
    void load();
    addressApi.list().then(setSavedAddresses, () => undefined);
    const { items: lines, fulfillment: f } = useCartStore.getState();
    track('checkout_started', { item_count: lines.reduce((n, l) => n + l.quantity, 0), value_cents: lines.reduce((n, l) => n + l.lineTotalCents, 0), fulfillment: f });
  }, [load]);

  // Default: Dine-in when a table is known, otherwise Pickup. Guests can only dine in.
  useEffect(() => {
    if (!user) setFulfillment('DINE_IN', { chosen: false });
    else if (!fulfillmentChosen) setFulfillment(knownTable ? 'DINE_IN' : 'PICKUP', { chosen: false });
  }, [user, fulfillmentChosen, knownTable, setFulfillment]);

  // Delivery switched off for the hour while it was selected.
  useEffect(() => {
    if (info && !info.deliveryAvailable && fulfillment === 'DELIVERY') setFulfillment('PICKUP');
  }, [info, fulfillment, setFulfillment]);

  if (items.length === 0 && !submitting) return <Navigate to={withTable(paths.cart, table)} replace />;
  if (!user && !knownTable) {
    return <Navigate to={`${paths.login}?returnTo=${encodeURIComponent(withTable(paths.checkout, table))}`} replace />;
  }

  const closed = info ? !info.status.isOpen : false;
  const prepTimes = items.map((l) => l.prepTimeMin);
  const clearError = (field: CheckoutField) => errors[field] && setErrors((e) => ({ ...e, [field]: undefined }));
  const blocked = closed || totals.itemCount === 0 || items.some((l) => !l.isAvailable);

  function chooseFulfillment(next: FulfillmentType) {
    setFulfillment(next);
    setErrors({});
    setIdempotencyKey(crypto.randomUUID()); // a different order now
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || blocked || !info || !online) return;
    setApiError(null);
    const dialCode = (COUNTRY_CODES.find((c) => c.iso === countryIso) ?? DEFAULT_COUNTRY).dialCode;
    const { input, errors: found } = validateCheckout(
      { fulfillmentType: fulfillment, tableNumber, line1, line2, city, saveAddress, dialCode, nationalNumber },
      { tableCount: info.tableCount },
    );
    setErrors(found);
    if (!input) {
      if (found.tableNumber) setEditingTable(true);
      const first = (['tableNumber', 'line1', 'city', 'phone'] as const).find((f) => found[f]);
      if (first) window.setTimeout(() => fieldRefs.current[first]?.focus(), 0);
      return;
    }

    setSubmitting(true);
    try {
      const result = await orderApi.create({ ...input, idempotencyKey });
      navigate(withTable(paths.payment(result.orderId), table));
    } catch (err) {
      const error = toApiError(err);
      if (error.code === 'EMPTY_CART') return navigate(withTable(paths.cart, table), { replace: true });
      if (error.code === 'ITEM_UNAVAILABLE' || error.code === 'PRICE_CHANGED') await load();
      if (error.code === 'INVALID_TABLE') {
        setEditingTable(true);
        setErrors({ tableNumber: error.message });
      }
      setApiError({ code: error.code, message: error.message, itemId: error.details?.itemId as string | undefined });
      setIdempotencyKey(crypto.randomUUID());
      setSubmitting(false);
    }
  }

  const guest = !user;
  const deliveryNote = info && !info.deliveryAvailable ? `Delivery is available until ${formatClockTime(info.deliveryUntil)}.` : null;

  return (
    <AppShell seo={{ title: 'Checkout', noindex: true }} title={t('checkoutPage.checkout')} topBar={{ backTo: withTable(paths.cart, table), backLabel: 'Back to your cart' }} contentClassName="pb-40 lg:pb-12">
      <form noValidate onSubmit={handleSubmit} className="mx-auto max-w-xl lg:max-w-5xl" aria-label={t('checkoutPage.checkout')}>
        <h1 className="sr-only">{t('checkoutPage.checkout')}</h1>
        <CheckoutProgress step={1} />

        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-8">
          <div className="space-y-5">
            {closed && info && <Alert title={t('checkoutPage.weReClosedRightNow')}>{info.status.label}{t('checkoutPage.youCanOrderWhenWe')}</Alert>}
            {apiError && apiError.code !== 'RESTAURANT_CLOSED' && (
              <Alert>
                {apiError.message}{' '}
                {apiError.code === 'ITEM_UNAVAILABLE' && (
                  <Link
                    to={`${paths.cart}?highlight=${encodeURIComponent(apiError.itemId ?? '')}${table ? `&table=${table}` : ''}`}
                    className="font-semibold underline underline-offset-4"
                  >
                    {t('checkoutPage.reviewYourCart')}</Link>
                )}
              </Alert>
            )}
            {apiError?.code === 'RESTAURANT_CLOSED' && <Alert title={t('checkoutPage.weReClosedRightNow')}>{apiError.message}</Alert>}

            <Card className="space-y-4">
              <h2 id="fulfillment-label" className="text-h3 font-semibold text-ink">
                {t('checkoutPage.howDoYouWantYour')}</h2>
              <FulfillmentCards
                name="fulfillment"
                legend={t('checkoutPage.howDoYouWantYour')}
                value={fulfillment}
                onChange={chooseFulfillment}
                options={[
                  { value: 'DINE_IN' },
                  { value: 'PICKUP', disabled: guest, description: guest ? 'Sign in to order for pickup' : undefined },
                  {
                    value: 'DELIVERY',
                    disabled: guest || (info ? !info.deliveryAvailable : false),
                    description: guest ? 'Sign in to order for delivery' : info && !info.deliveryAvailable ? 'Not available right now' : undefined,
                  },
                ]}
              />
              {guest && (
                <p className="text-small text-ink-soft">
                  <Link
                    to={`${paths.login}?returnTo=${encodeURIComponent(withTable(paths.checkout, table))}`}
                    className="font-semibold text-ink underline decoration-border-strong underline-offset-4 [@media(hover:hover)]:hover:decoration-orange-600"
                  >
                    {t('checkoutPage.signIn')}</Link>{' '}
                  {t('checkoutPage.toOrderForPickupOr')}</p>
              )}
              {!guest && deliveryNote && <p className="text-small text-ink-soft">{deliveryNote}</p>}

              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={fulfillment} {...panel}>
                  {fulfillment === 'DINE_IN' &&
                    (editingTable ? (
                      <Input
                        ref={(el) => {
                          fieldRefs.current.tableNumber = el;
                        }}
                        label={t('checkoutPage.tableNumber')}
                        hint={t('checkoutPage.weLlBringYourOrder')}
                        name="tableNumber"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={3}
                        value={tableNumber}
                        error={errors.tableNumber}
                        onChange={(e) => {
                          setTableNumber(e.target.value.replace(/\D/g, ''));
                          clearError('tableNumber');
                        }}
                      />
                    ) : (
                      <div className="flex items-center justify-between gap-3 rounded-card bg-surface px-4 py-3">
                        <div>
                          <p className="text-xs text-ink-soft">{t('checkoutPage.tableNumber')}</p>
                          <p className="text-[15px] font-semibold tabular-nums text-ink">{t('checkoutPage.table')}{tableNumber}</p>
                        </div>
                        <Button type="button" variant="ghost" size="compact" onClick={() => setEditingTable(true)}>
                          {t('checkoutPage.change')}</Button>
                      </div>
                    ))}

                  {fulfillment === 'PICKUP' && info && (
                    <div className="flex gap-3 rounded-card bg-surface p-4">
                      <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-orange-700" aria-hidden="true" />
                      <div className="text-[15px]">
                        <p className="font-semibold text-ink">{info.name}</p>
                        {info.address && <p className="text-ink-soft">{info.address}</p>}
                        <TimeChip>{t('checkoutPage.readyInAbout')}{estimateMinutes(prepTimes, 'PICKUP')}{t('checkoutPage.min')}</TimeChip>
                      </div>
                    </div>
                  )}

                  {fulfillment === 'DELIVERY' && (
                    <div className="space-y-4">
                      {savedAddresses.length > 0 && (
                        <fieldset>
                          <legend className="text-small font-medium text-ink">{t('checkoutPage.savedAddresses')}</legend>
                          <div className="mt-2 space-y-2">
                            {savedAddresses.map((a) => (
                              <button
                                key={`${a.line1}|${a.city}`}
                                type="button"
                                onClick={() => {
                                  setLine1(a.line1);
                                  setLine2(a.line2 ?? '');
                                  setCity(a.city);
                                  setErrors({});
                                }}
                                className="flex min-h-tap w-full items-center gap-2 rounded-input border border-border bg-white px-3 text-left text-small text-ink transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:border-border-strong [@media(hover:hover)]:hover:bg-surface"
                              >
                                <MapPin className="h-4 w-4 shrink-0 text-ink-soft" aria-hidden="true" />
                                {[a.line1, a.line2, a.city].filter(Boolean).join(', ')}
                              </button>
                            ))}
                          </div>
                        </fieldset>
                      )}
                      <Input
                        ref={(el) => {
                          fieldRefs.current.line1 = el;
                        }}
                        label={t('checkoutPage.streetAddress')}
                        name="address-line1"
                        autoComplete="address-line1"
                        value={line1}
                        error={errors.line1}
                        onChange={(e) => {
                          setLine1(e.target.value);
                          clearError('line1');
                        }}
                      />
                      <Input label={t('checkoutPage.apartmentOrNotesOptional')} name="address-line2" autoComplete="address-line2" value={line2} onChange={(e) => setLine2(e.target.value)} />
                      <Input
                        ref={(el) => {
                          fieldRefs.current.city = el;
                        }}
                        label={t('checkoutPage.city')}
                        name="address-level2"
                        autoComplete="address-level2"
                        value={city}
                        error={errors.city}
                        onChange={(e) => {
                          setCity(e.target.value);
                          clearError('city');
                        }}
                      />
                      <Checkbox label={t('checkoutPage.saveThisAddress')} checked={saveAddress} onChange={(e) => setSaveAddress(e.target.checked)} />
                      <TimeChip>{t('checkoutPage.arrivesInAbout')}{estimateMinutes(prepTimes, 'DELIVERY')}{t('checkoutPage.min')}</TimeChip>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </Card>

            <Card className="space-y-4">
              <h2 className="text-h3 font-semibold text-ink">{t('checkoutPage.contact')}</h2>
              <PhoneField
                label={t('checkoutPage.contactPhone')}
                hint={t('checkoutPage.weLlTextYouUpdates')}
                countryIso={countryIso}
                onCountryChange={setCountryIso}
                nationalNumber={nationalNumber}
                onNumberChange={(value) => {
                  setNationalNumber(value);
                  clearError('phone');
                }}
                error={errors.phone}
                inputRef={(el) => {
                  fieldRefs.current.phone = el;
                }}
              />
            </Card>
          </div>

          <div className="mt-5 space-y-4 lg:sticky lg:top-20 lg:mt-0">
            <section aria-labelledby="checkout-summary" className="rounded-card border border-border bg-white p-4 shadow-sm sm:p-5">
              <div className="flex items-baseline justify-between">
                <h2 id="checkout-summary" className="text-h3 font-semibold text-ink">
                  {t('checkoutPage.orderSummary')}</h2>
                <Link
                  to={withTable(paths.cart, table)}
                  className="inline-flex min-h-tap items-center rounded-input px-1 text-small font-semibold text-ink underline decoration-border-strong underline-offset-4 [@media(hover:hover)]:hover:decoration-orange-600"
                >
                  {t('checkoutPage.editCart')}</Link>
              </div>
              <ul className="mt-2 space-y-3">
                {items.map((line) => (
                  <li key={line.id} className="flex items-center gap-3">
                    <DishThumb name={line.name} imageUrl={line.imageUrl} category={line.category} sizes="48px" className={cn('h-12 w-12 shrink-0 rounded-input', !line.isAvailable && 'opacity-60 grayscale')} iconClassName="h-5 w-5" />
                    <span className={cn('min-w-0 flex-1 text-[15px]', line.isAvailable ? 'text-ink' : 'text-ink-muted')}>
                      <span className="font-semibold tabular-nums">{line.quantity}x</span> {line.name}
                      {line.portionOptionName && <span className="block truncate text-small text-ink-soft">{line.portionOptionName}</span>}
                      {!line.isAvailable && <span className="block text-small">{t('checkoutPage.soldOut')}</span>}
                    </span>
                    <span className="shrink-0 text-[15px] tabular-nums text-ink">{formatCents(line.lineTotalCents)}</span>
                  </li>
                ))}
              </ul>
              <CartSummary totals={totals} showTitle={false} className="-mx-4 -mb-4 mt-4 rounded-t-none sm:-mx-5 sm:-mb-5" />
            </section>

            <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-white/95 px-5 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3 shadow-[0_-4px_12px_rgba(20,14,8,0.06)] lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none">
              <div className="mx-auto max-w-xl lg:max-w-none">
                <Button type="submit" size="lg" shimmer fullWidth loading={submitting} disabled={blocked || !info || !online}>
                  {t('checkoutPage.continueToPayment')}{formatCents(totals.totalCents)}
                </Button>
                {!online && (
                  <p role="status" data-testid="offline-pay-reason" className="mt-2 flex items-center justify-center gap-1.5 text-small font-medium text-ink">
                    <WifiOff className="h-4 w-4" aria-hidden="true" /> {OFFLINE_PAY_REASON}
                  </p>
                )}
                <p className="mt-2 flex items-center justify-center gap-1.5 text-xs text-ink-soft">
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />{t('checkoutPage.securePayment')}</p>
              </div>
            </div>
          </div>
        </div>
      </form>
    </AppShell>
  );
}

/** Quiet estimated-time chip. */
function TimeChip({ children }: { children: ReactNode }) {
  return (
    <span className="mt-2 inline-flex h-7 items-center gap-1.5 rounded-full bg-white px-3 text-xs font-medium tabular-nums text-ink-soft ring-1 ring-inset ring-border">
      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
      {children}
    </span>
  );
}
