/**
 * /payment/:orderId (step 2 of 2). The amount is the saved order's total.
 * Card: with a hosted gateway (Flutterwave) the diner is sent to the provider's checkout page and comes back to
 * /orders/:id, which waits for the server to verify the payment; with the mock gateway the card is tokenized in
 * the browser. Card numbers never reach our API either way. Mobile money: approve on the phone (2 min).
 * Pay at counter: dine-in and pickup only. Already paid -> tracking. Expired -> back to the bag.
 */
import {
  formatOrderNumber,
  MOBILE_PROVIDER_LABELS,
  MobileProvider,
  SOCKET_EVENTS,
  type OrderView,
  type PaymentMethod,
  type PayRequest,
} from '@studio-cafe/shared';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, CreditCard, Lock, Smartphone, Store, type LucideIcon, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { Alert, Button, CardField, PhoneField, Skeleton, Spinner, SuccessCheck } from '@/components/ui';
import { phoneProblem, toE164 } from '@/features/auth/auth.schema';
import { COUNTRY_CODES, DEFAULT_COUNTRY, splitE164 } from '@/features/auth/countryCodes';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { toAuthError as toApiError } from '@/features/auth/services/authService';
import { useCartStore } from '@/features/cart/cart.store';
import { describeFulfillment } from '@/features/orders/orderText';
import { orderApi, paymentApi } from '@/features/orders/services/orders.service';
import { useRestaurantInfo } from '@/features/restaurant/restaurantService';
import { cn } from '@/lib/cn';
import { formatCents } from '@/lib/format';
import { paths, withTable } from '@/lib/paths';
import { useSocketEvent } from '@/lib/socket';
import { parseTableParam } from '@/lib/table';
import { OFFLINE_PAY_REASON, useOnline } from '@/lib/online';
import { formatMmSs, useCountdown } from '@/lib/useCountdown';
import { usePolling } from '@/lib/usePolling';
import { CheckoutProgress } from '../components/CheckoutProgress';
import { isCardValid, tokenizeCard, validateCard, type CardInput } from '../services/cardTokenizer';
import { track } from '@/lib/analytics';
import { redirectTo } from '@/lib/redirect';

import { t } from '@/i18n';
const APPROVAL_WINDOW_MS = 2 * 60_000;
const EMPTY_CARD: CardInput = { number: '', expiry: '', cvc: '', name: '' };

export interface TrackingRouteState {
  toast?: string;
}

type Failure = { kind: 'declined' | 'network' | 'error'; message: string } | null;

function MethodCard({
  method,
  selected,
  onSelect,
  icon: Icon,
  title,
  hint,
  badges = [],
  children,
}: {
  method: PaymentMethod;
  selected: boolean;
  onSelect: () => void;
  icon: LucideIcon;
  title: string;
  hint: string;
  /** Simple monochrome network badges, e.g. ["Visa", "Mastercard"]. */
  badges?: string[];
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(
        'overflow-hidden rounded-card border bg-white shadow-sm transition-[background-color,border-color,box-shadow] duration-fast ease-brand',
        selected ? 'border-orange-500' : 'border-border [@media(hover:hover)]:hover:border-border-strong',
      )}
    >
      <label
        className={cn(
          'flex min-h-[64px] cursor-pointer items-center gap-3 px-4 py-3 transition-colors duration-fast ease-brand',
          selected && 'bg-orange-50',
          'has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-ink',
        )}
      >
        <input type="radio" name="payment-method" value={method} checked={selected} onChange={onSelect} className="sr-only" />
        <span aria-hidden="true" className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full', selected ? 'bg-orange-500 text-ink' : 'bg-surface text-ink')}>
          <Icon className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-ink">{title}</span>
          <span className="block text-small text-ink-soft">{hint}</span>
        </span>
        {badges.length > 0 && (
          <span aria-hidden="true" className="hidden flex-wrap justify-end gap-1 min-[420px]:flex">
            {badges.map((b) => (
              <span key={b} className="rounded-[6px] border border-border-strong bg-white px-1.5 py-0.5 text-[11px] font-semibold tracking-wide text-ink-soft">
                {b}
              </span>
            ))}
          </span>
        )}
        <span
          aria-hidden="true"
          className={cn(
            'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-fast ease-brand',
            selected ? 'border-orange-500 bg-orange-500' : 'border-border-strong bg-white',
          )}
        >
          {selected && <Check className="h-3 w-3 animate-pop text-ink" strokeWidth={3} />}
        </span>
      </label>
      <AnimatePresence initial={false}>
        {selected && children && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="border-t border-orange-200 bg-white px-4 py-5">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Ring that empties as the approval window runs out. */
function CountdownRing({ secondsLeft, totalSeconds }: { secondsLeft: number; totalSeconds: number }) {
  const r = 34;
  const circumference = 2 * Math.PI * r;
  const fraction = Math.max(0, Math.min(1, secondsLeft / totalSeconds));
  return (
    <div className="relative h-20 w-20">
      <svg viewBox="0 0 80 80" className="h-20 w-20 -rotate-90" aria-hidden="true">
        <circle cx="40" cy="40" r={r} fill="none" stroke="var(--color-fill)" strokeWidth="6" />
        <circle
          cx="40"
          cy="40"
          r={r}
          fill="none"
          stroke="var(--color-orange-500)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - fraction)}
          style={{ transition: 'stroke-dashoffset 1s linear' }}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-base font-semibold tabular-nums text-ink" aria-label={`${secondsLeft} seconds left`}>
        {formatMmSs(secondsLeft)}
      </span>
    </div>
  );
}

export default function PaymentPage() {
  const { orderId = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const table = parseTableParam(searchParams.get('table'));
  const online = useOnline();
  const { user } = useAuth();
  const info = useRestaurantInfo();

  const [order, setOrder] = useState<OrderView | null>(null);
  const [loadError, setLoadError] = useState<{ code?: string; message: string } | null>(null);
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [card, setCard] = useState<CardInput>(EMPTY_CARD);
  const [touched, setTouched] = useState<Partial<Record<keyof CardInput, boolean>>>({});
  const prefill = user?.phone ? splitE164(user.phone) : null;
  // Networks switched on in Admin > Settings (default MTN and Airtel); MTN first.
  const enabledProviders = (info?.enabledMobileProviders ?? [MobileProvider.MTN, MobileProvider.AIRTEL]).filter((p) => p in MobileProvider);
  const [provider, setProvider] = useState<MobileProvider>(MobileProvider.MTN);
  const activeProvider = enabledProviders.includes(provider) ? provider : (enabledProviders[0] ?? MobileProvider.MTN);
  const [walletCountry, setWalletCountry] = useState(prefill?.country.iso ?? DEFAULT_COUNTRY.iso);
  const [walletNumber, setWalletNumber] = useState(prefill?.nationalNumber ?? '');
  const [processing, setProcessing] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);
  const [waitingSince, setWaitingSince] = useState<number | null>(null);
  const [authorizationUrl, setAuthorizationUrl] = useState<string | null>(null);
  // Hosted checkout (Flutterwave): no card form here; the card is typed on the provider's page.
  const hostedCard = info?.cardCheckout === 'hosted';
  // Pre-launch (no payment provider yet): only pay at the counter / cash on delivery.
  const onlinePayments = info?.onlinePaymentsEnabled !== false;
  const [success, setSuccess] = useState(false);
  const secondsLeft = useCountdown(waitingSince ? waitingSince + APPROVAL_WINDOW_MS : 0);

  const tracking = withTable(paths.orderTracking(orderId), table);

  // Analytics (only after consent; no personal data): method chosen, failures.
  useEffect(() => {
    if (method) track('payment_method_selected', { method });
  }, [method]);
  useEffect(() => {
    if (failure) track('payment_failed', { method: method ?? 'unknown', reason: failure.kind });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failure]);

  const finish = useCallback(
    (toast: string) => {
      track('payment_succeeded', { method: method ?? 'unknown', value_cents: order?.totalCents });
      useCartStore.getState().clear();
      setSuccess(true);
      // The success check draws for 600ms, then we route.
      window.setTimeout(() => navigate(tracking, { replace: true, state: { toast } satisfies TrackingRouteState }), 750);
    },
    [navigate, tracking, method, order?.totalCents],
  );

  useEffect(() => {
    orderApi.get(orderId).then(
      (loaded) => {
        setOrder(loaded);
        if (loaded.payment?.status === 'PENDING' && loaded.payment.provider === 'MOBILE_MONEY') {
          setMethod('MOBILE_MONEY');
          setWaitingSince(new Date(loaded.payment.updatedAt).getTime());
        }
      },
      (e) => setLoadError(toApiError(e)),
    );
  }, [orderId]);

  const checkApproval = useCallback(async () => {
    if (!waitingSince) return;
    try {
      const { orderStatus, payment } = await paymentApi.status(orderId);
      if (payment?.status === 'PAID' || orderStatus === 'CONFIRMED') finish('Payment received. Your order is confirmed.');
      else if (payment?.status === 'FAILED') {
        setWaitingSince(null);
        setFailure({ kind: 'declined', message: payment.failureReason ?? 'The payment did not go through.' });
      }
    } catch {
      // keep waiting; the next check retries
    }
  }, [orderId, waitingSince, finish]);

  usePolling(checkApproval, 2000, Boolean(waitingSince) && !success);
  useSocketEvent(SOCKET_EVENTS.PAYMENT_UPDATED, () => void checkApproval());
  useEffect(() => {
    // Compare against the clock, not secondsLeft: the countdown is still 0 on the render that starts waiting.
    if (waitingSince && secondsLeft === 0 && Date.now() >= waitingSince + APPROVAL_WINDOW_MS) {
      void paymentApi.cancel(orderId).catch(() => undefined);
      setWaitingSince(null);
      setFailure({ kind: 'declined', message: "We didn't get an approval in time. Try again or use another method." });
    }
  }, [secondsLeft, waitingSince, orderId]);

  if (loadError) {
    return (
      <AppShell seo={{ title: 'Payment', noindex: true }} footer={false} title={t('paymentPage.payment')} topBar={{ backTo: withTable(paths.checkout, table), backLabel: 'Back to checkout' }}>
        <div className="mx-auto max-w-xl py-10">
          <Alert>{loadError.code === 'NOT_FOUND' ? t('paymentPage.weCouldnTFindThat') : loadError.message}</Alert>
        </div>
      </AppShell>
    );
  }
  if (!order) {
    return (
      <AppShell seo={{ title: 'Payment', noindex: true }} footer={false} title={t('paymentPage.payment')}>
        <div className="mx-auto max-w-xl space-y-4 pt-2" aria-busy="true">
          <span className="sr-only">
            <Spinner label={t('paymentPage.loadingYourOrder')} />
          </span>
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-28 w-full rounded-card" />
          <Skeleton className="h-16 w-full rounded-card" />
          <Skeleton className="h-16 w-full rounded-card" />
        </div>
      </AppShell>
    );
  }
  if (!success && order.status !== 'PENDING_PAYMENT' && order.status !== 'CANCELLED') return <Navigate to={tracking} replace />;

  const expired = order.status === 'CANCELLED';
  const counterAllowed = order.fulfillmentType !== 'DELIVERY' || Boolean(info?.allowCashOnDelivery);
  const dialCode = (COUNTRY_CODES.find((c) => c.iso === walletCountry) ?? DEFAULT_COUNTRY).dialCode;
  const walletPhone = toE164(dialCode, walletNumber);
  const valid =
    method === 'CARD' ? hostedCard || isCardValid(card) : method === 'MOBILE_MONEY' ? !phoneProblem(dialCode, walletNumber) : method === 'PAY_AT_COUNTER' ? counterAllowed : false;
  const cardErrors = Object.fromEntries(Object.entries(validateCard(card)).filter(([field]) => touched[field as keyof CardInput]));
  const total = formatCents(order.totalCents);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!order || !method || !valid || processing || !online) return;
    setFailure(null);
    setProcessing(true);
    try {
      let request: PayRequest;
      if (method === 'CARD') request = hostedCard ? { provider: 'CARD', checkout: 'hosted' } : { provider: 'CARD', card: { token: (await tokenizeCard(card)).token } };
      else if (method === 'MOBILE_MONEY') request = { provider: 'MOBILE_MONEY', mobile: { provider: activeProvider, phone: walletPhone } };
      else request = { provider: order.fulfillmentType === 'DELIVERY' ? 'CASH_ON_DELIVERY' : 'PAY_AT_COUNTER' };

      const result = await paymentApi.pay(order.id, request);
      setOrder(result.order);
      if (result.status === 'PAID') return finish('Payment received. Your order is confirmed.');
      if (result.status === 'UNPAID_AT_COUNTER') return finish('Order placed. Please pay at the counter.');
      if (result.status === 'REDIRECT' && result.redirectUrl) {
        // Leave for the provider's secure page; it sends the diner back to /orders/:id.
        redirectTo(result.redirectUrl);
        return;
      }
      if (result.status === 'PENDING_CUSTOMER_APPROVAL') {
        setAuthorizationUrl(result.authorizationUrl ?? null);
        setWaitingSince(Date.now());
      }
      else setFailure({ kind: 'declined', message: result.failureReason ?? 'The payment did not go through.' });
    } catch (e) {
      const error = toApiError(e);
      if (error.code === 'ALREADY_PAID') return navigate(tracking, { replace: true });
      if (error.code === 'ORDER_EXPIRED') setOrder({ ...order, status: 'CANCELLED' });
      setFailure({ kind: error.code === 'NETWORK_ERROR' ? 'network' : 'error', message: error.message });
    } finally {
      setProcessing(false);
    }
  }

  async function cancelWaiting() {
    try {
      await paymentApi.cancel(order!.id);
    } catch {
      // the server keeps it pending; polling will settle it
    }
    setWaitingSince(null);
  }

  return (
    <AppShell seo={{ title: 'Payment', noindex: true }} footer={false} title={t('paymentPage.payment')} topBar={{ backTo: withTable(paths.checkout, table), backLabel: 'Back to checkout' }} contentClassName="pb-36">
      <div className="mx-auto max-w-xl">
        <h1 className="sr-only">{t('paymentPage.payment')}</h1>
        <CheckoutProgress step={2} />

        <section className="rounded-card border border-border bg-white p-5 shadow-sm" aria-label={t('paymentPage.totalToPay')}>
          <p className="eyebrow">{t('paymentPage.totalToPay')}</p>
          <p className="mt-1 text-display font-semibold tabular-nums text-ink">{total}</p>
          <p className="mt-2 text-small tabular-nums text-ink-soft">
            {t('paymentPage.order')}{formatOrderNumber(order.publicId)} · {describeFulfillment(order)}
          </p>
        </section>

        <div className="mt-5">
          {expired ? (
            <div className="space-y-3">
              <Alert title={t('paymentPage.thisOrderExpired')}>{t('paymentPage.itWasnTPaidWithin')}</Alert>
              <Button size="lg" fullWidth onClick={() => navigate(withTable(paths.cart, table))}>
                {t('paymentPage.backToYourCart')}</Button>
            </div>
          ) : success ? (
            <div className="flex flex-col items-center rounded-card bg-surface py-12" role="status">
              <SuccessCheck size={80} durationMs={600} />
              <p className="mt-5 font-serif text-h1 font-semibold text-ink">{t('paymentPage.orderConfirmed')}</p>
              <p className="mt-1 text-small text-ink-soft">{t('paymentPage.takingYouToYourOrder')}</p>
            </div>
          ) : waitingSince ? (
            <section className="flex flex-col items-center rounded-card border border-border bg-white px-6 py-8 text-center shadow-sm" aria-live="polite">
              <div className="relative flex h-20 w-20 items-center justify-center" aria-hidden="true">
                <span className="absolute inset-0 animate-ping rounded-full bg-orange-200/60 motion-reduce:animate-none" />
                <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-orange-100 text-ink">
                  <Smartphone className="h-7 w-7" />
                </span>
              </div>
              <h2 className="mt-5 text-h3 font-semibold text-ink">{t('paymentPage.approveThePaymentOnYour')}</h2>
              <p className="mt-1.5 max-w-sm text-body text-ink-soft">
                {MOBILE_PROVIDER_LABELS[order.payment?.mobileProvider ?? activeProvider]}{t('paymentPage.willAskYouToConfirm')}{total}.
              </p>
              <div className="mt-6">
                <CountdownRing secondsLeft={secondsLeft} totalSeconds={APPROVAL_WINDOW_MS / 1000} />
              </div>
              {authorizationUrl && (
                <p className="mt-5 max-w-sm text-small text-ink-soft">
                  {t('paymentPage.approvalPageHint')}{' '}
                  <a href={authorizationUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline decoration-border-strong underline-offset-2">
                    {t('paymentPage.openApprovalPage')}
                  </a>
                </p>
              )}
              <span className="sr-only">
                <Spinner label={t('paymentPage.waitingForApproval')} />
              </span>
              <Button variant="secondary" className="mt-6" onClick={() => void cancelWaiting()}>
                {t('paymentPage.cancel')}</Button>
            </section>
          ) : (
            <form id="payment-form" noValidate onSubmit={submit} className="space-y-3" aria-label={t('paymentPage.paymentMethod')}>
              {failure && (
                <Alert title={failure.kind === 'declined' ? t('paymentPage.paymentDidnTGoThrough') : failure.kind === 'network' ? t('paymentPage.connectionProblem') : undefined}>
                  {failure.message}
                  <span className="mt-3 flex flex-wrap gap-2">
                    <Button type="button" variant="secondary" size="compact" onClick={() => void submit()} disabled={!valid}>
                      {t('paymentPage.tryAgain')}</Button>
                    {failure.kind !== 'network' && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="compact"
                        onClick={() => {
                          setFailure(null);
                          setMethod(null);
                        }}
                      >
                        {t('paymentPage.useAnotherMethod')}</Button>
                    )}
                  </span>
                </Alert>
              )}

              <fieldset className="space-y-3" disabled={processing}>
                <legend className="mb-3 text-h3 font-semibold text-ink">{t('paymentPage.paymentMethod')}</legend>
                {!onlinePayments && (
                  <p role="note" data-testid="online-payments-off" className="rounded-card border border-border bg-surface px-4 py-3 text-small text-ink">
                    {counterAllowed
                      ? 'Online payment (card and mobile money) opens soon. For now, please pay at the counter.'
                      : 'Online payment opens soon. Delivery orders can’t be paid yet: please choose pickup or dine-in.'}
                  </p>
                )}
                {onlinePayments && (
                <>
                <MethodCard method="CARD" selected={method === 'CARD'} onSelect={() => setMethod('CARD')} icon={CreditCard} title={t('paymentPage.card')} hint={t('paymentPage.visaOrMastercard')} badges={['Visa', 'Mastercard']}>
                  {hostedCard ? (
                    <p className="flex items-start gap-2 text-small text-ink-soft" data-testid="hosted-card-note">
                      <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      {t('paymentPage.hostedCardNote')}
                    </p>
                  ) : (
                    <CardField value={card} onChange={setCard} errors={cardErrors} onBlurField={(f) => setTouched((t) => ({ ...t, [f]: true }))} />
                  )}
                </MethodCard>
                <MethodCard
                  method="MOBILE_MONEY"
                  selected={method === 'MOBILE_MONEY'}
                  onSelect={() => setMethod('MOBILE_MONEY')}
                  icon={Smartphone}
                  title={t('paymentPage.mobileMoney')}
                  hint={t('paymentPage.mobileMoneyHint')}
                  badges={enabledProviders.map((p) => (p === 'MPESA' ? 'M-Pesa' : p === 'AIRTEL' ? 'Airtel' : 'MTN'))}
                >
                  <div className="space-y-4">
                    <div role="radiogroup" aria-label={t('paymentPage.mobileMoneyProvider')} className="flex flex-wrap gap-2">
                      {enabledProviders.map((p) => (
                        <label
                          key={p}
                          className="flex min-h-tap cursor-pointer items-center gap-1.5 rounded-full border border-border-strong bg-white px-4 text-small font-semibold text-ink transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:bg-surface has-[:checked]:border-orange-500 has-[:checked]:bg-orange-50 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink"
                        >
                          <input type="radio" name="mobile-provider" value={p} checked={activeProvider === p} onChange={() => setProvider(p)} className="peer sr-only" />
                          <Check className="hidden h-3.5 w-3.5 peer-checked:block" strokeWidth={2.75} aria-hidden="true" />
                          {p === 'MTN' ? t('paymentPage.mtnMomo') : MOBILE_PROVIDER_LABELS[p]}
                        </label>
                      ))}
                    </div>
                    <PhoneField
                      label={t('paymentPage.mobileMoneyNumber')}
                      name="mobile-money-number"
                      countryIso={walletCountry}
                      onCountryChange={setWalletCountry}
                      nationalNumber={walletNumber}
                      onNumberChange={setWalletNumber}
                    />
                  </div>
                </MethodCard>
                </>
                )}
                {counterAllowed && (
                  <MethodCard
                    method="PAY_AT_COUNTER"
                    selected={method === 'PAY_AT_COUNTER'}
                    onSelect={() => setMethod('PAY_AT_COUNTER')}
                    icon={Store}
                    title={order.fulfillmentType === 'DELIVERY' ? t('paymentPage.cashOnDelivery') : t('paymentPage.payAtCounter')}
                    hint={order.fulfillmentType === 'DELIVERY' ? t('paymentPage.payTheRiderWhenYour') : t('paymentPage.payTheCashierWhenYou')}
                  />
                )}
              </fieldset>

              <p className="flex items-center justify-center gap-1.5 pt-2 text-xs text-ink-soft">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />{t('paymentPage.paymentsAreEncryptedNoExtra')}</p>
            </form>
          )}
        </div>
      </div>

      {!expired && !waitingSince && !success && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-white/95 px-5 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3 shadow-[0_-4px_12px_rgba(20,14,8,0.06)]">
          <div className="mx-auto max-w-xl">
            <Button type="submit" form="payment-form" size="lg" shimmer fullWidth loading={processing} disabled={!valid || !online}>
              {method === 'PAY_AT_COUNTER' ? t('paymentPage.placeOrder') : `Pay now · ${total}`}
            </Button>
            {!online && (
              <p role="status" data-testid="offline-pay-reason" className="mt-2 flex items-center justify-center gap-1.5 text-small font-medium text-ink">
                <WifiOff className="h-4 w-4" aria-hidden="true" /> {OFFLINE_PAY_REASON}
              </p>
            )}
            <p className="mt-2 text-center text-xs text-ink-soft">
              {t('paymentPage.byPlacingYourOrderYou')}{' '}
              <Link to={paths.terms} className="font-medium text-ink underline decoration-border-strong underline-offset-2">
                {t('paymentPage.terms')}</Link>{' '}
              and{' '}
              <Link to={paths.privacy} className="font-medium text-ink underline decoration-border-strong underline-offset-2">
                {t('paymentPage.privacyPolicy')}</Link>
              .
            </p>
          </div>
        </div>
      )}
    </AppShell>
  );
}
