/**
 * /orders/:orderId: live order status. Everything comes from the saved Order and its status events.
 * Updates arrive over the socket (polling every 5s when not live); READY triggers a toast and a vibration.
 * Back from the provider's hosted checkout (?status=…&tx_ref=… is ignored: the browser's word proves nothing),
 * the page asks our API every 3s, which verifies the payment with the provider, until it is confirmed.
 */
import { formatOrderNumber, getStatusLabel } from '@studio-cafe/shared';
import { BellRing, Clock, LifeBuoy, ReceiptText, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { Alert, Button, Card, ConfirmSheet, EmptyState, ErrorState, Skeleton, Stepper, SuccessCheck, Toast } from '@/components/ui';
import { toAuthError as toApiError } from '@/features/auth/services/authService';
import type { TrackingRouteState } from '@/features/checkout/pages/PaymentPage';
import { formatDateTime } from '@/lib/format';
import { paths, withTable } from '@/lib/paths';
import { parseTableParam } from '@/lib/table';
import { isConnected } from '@/lib/socket';
import { OrderItemsList } from '../components/OrderItemsList';
import { useOrder } from '../hooks';
import { buildTrackingSteps, describeFulfillment, estimateText } from '../orderText';
import { orderApi, paymentApi } from '../services/orders.service';
import { usePolling } from '@/lib/usePolling';

import { t } from '@/i18n';
/** Friendly headline per status (the status label is the fallback). */
const HEADLINE: Partial<Record<string, string>> = {
  PENDING_PAYMENT: 'Waiting for payment',
  CONFIRMED: "We've got your order",
  PREPARING: 'Your order is being prepared',
  READY: 'Your order is ready',
  CANCELLED: 'This order was cancelled',
  COMPLETED: 'Enjoy your meal',
};

export function LivePill({ live }: { live: boolean }) {
  return (
    <span
      className={`inline-flex h-7 items-center gap-2 rounded-full px-3 text-xs font-semibold ${live ? 'bg-success-bg text-success' : 'bg-fill text-ink-soft'}`}
      aria-live="polite"
    >
      <span className="relative flex h-2 w-2" aria-hidden="true">
        {live && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-50 motion-reduce:animate-none" />}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${live ? 'bg-success' : 'bg-ink-muted'}`} />
      </span>
      {live ? t('orderTrackingPage.live') : t('orderTrackingPage.reconnecting')}
    </span>
  );
}

function TrackingSkeleton() {
  return (
    <div className="mx-auto max-w-xl space-y-4" aria-hidden="true">
      <Skeleton className="h-7 w-24 rounded-full" />
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-9 w-3/4" />
      <Skeleton className="h-56 w-full rounded-card" />
      <Skeleton className="h-32 w-full rounded-card" />
    </div>
  );
}

export default function OrderTrackingPage() {
  const { orderId = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const table = parseTableParam(searchParams.get('table'));
  const { order, setOrder, error, offline, connection, refresh } = useOrder(orderId);
  const [toast, setToast] = useState<string | null>((location.state as TrackingRouteState | null)?.toast ?? null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const previousStatus = useRef<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // READY: toast + vibration (once per change).
  useEffect(() => {
    if (!order) return;
    if (previousStatus.current && previousStatus.current !== order.status && order.status === 'READY') {
      setToast(getStatusLabel('READY', order.fulfillmentType));
      navigator.vibrate?.([120, 60, 120]);
    }
    previousStatus.current = order.status;
  }, [order]);

  const backTo = withTable(paths.orders, table);
  const topBar = {
    backTo,
    backLabel: 'Back to orders',
    right: (
      <button type="button" onClick={() => void refresh()} aria-label={t('orderTrackingPage.refresh')} className="flex h-11 w-11 items-center justify-center rounded-full text-ink transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:bg-fill">
        <RefreshCw className="h-5 w-5" aria-hidden="true" />
      </button>
    ),
  };

  if (!order) {
    return (
      <AppShell seo={{ title: 'Order status', noindex: true }} title={t('orderTrackingPage.orderStatus')} topBar={topBar}>
        {error ? (
          error.code === 'NOT_FOUND' ? (
            <EmptyState variant="notFound" title={t('orderTrackingPage.weCouldnTFindThat')}>
              {t('orderTrackingPage.itMayBelongToAnother')}</EmptyState>
          ) : (
            <ErrorState variant="offline" title={t('orderTrackingPage.weCouldnTLoadThis')}>
              {error.message}
            </ErrorState>
          )
        ) : (
          <TrackingSkeleton />
        )}
      </AppShell>
    );
  }

  const estimate = estimateText(order, now);
  const confirmingPayment = order.status === 'PENDING_PAYMENT' && order.payment?.status === 'PENDING' && (order.payment.provider === 'CARD' || order.payment.provider === 'MOBILE_MONEY');
  const canCancel = order.status === 'CONFIRMED';
  const canCallStaff = order.fulfillmentType === 'DINE_IN' && ['CONFIRMED', 'PREPARING', 'READY'].includes(order.status);

  async function cancel() {
    setBusy(true);
    try {
      setOrder(await orderApi.cancel(order!.id));
      setConfirmCancel(false);
    } catch (e) {
      setActionError(toApiError(e).message);
    } finally {
      setBusy(false);
    }
  }

  async function callStaff() {
    try {
      await orderApi.callStaff(order!.id);
      setToast('Staff is on the way');
    } catch (e) {
      setActionError(toApiError(e).message);
    }
  }

  return (
    <AppShell seo={{ title: 'Order status', noindex: true }} title={t('orderTrackingPage.orderStatus')} topBar={topBar}>
      <div className="mx-auto max-w-xl space-y-5">
        {offline && <Alert>{t('orderTrackingPage.youReOfflineRetrying')}</Alert>}
        <header>
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-small font-semibold tabular-nums text-ink-soft">{t('orderTrackingPage.order')}{formatOrderNumber(order.publicId)}</h1>
            <LivePill live={isConnected(connection) && !offline} />
          </div>
          <p className="mt-2 text-h1 font-semibold text-ink" aria-live="polite">
            {HEADLINE[order.status] ?? getStatusLabel(order.status, order.fulfillmentType)}
          </p>
          <div className="mt-3 flex flex-wrap gap-2 text-small">
            {estimate && (
              <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-orange-100 px-3 font-medium tabular-nums text-ink">
                <Clock className="h-4 w-4" aria-hidden="true" />
                {estimate}
              </span>
            )}
            <span className="inline-flex h-8 items-center rounded-full bg-surface px-3 text-ink-soft">{describeFulfillment(order)}</span>
          </div>
        </header>

        {actionError && <Alert>{actionError}</Alert>}

        {confirmingPayment && <ConfirmingPayment orderId={order.id} onSettled={() => void refresh()} />}

        {order.status === 'PENDING_PAYMENT' && !confirmingPayment && (
          <Card>
            <p className="text-[15px] text-ink">{t('orderTrackingPage.thisOrderIsWaitingFor')}</p>
            <Button className="mt-3" onClick={() => navigate(withTable(paths.payment(order.id), table))}>
              {t('orderTrackingPage.payNow')}</Button>
          </Card>
        )}

        {order.status === 'CANCELLED' && (
          <Alert title={t('orderTrackingPage.orderCancelled')}>{order.cancelledAt ? `Cancelled ${formatDateTime(order.cancelledAt, order.timeZone)}.` : null}</Alert>
        )}

        {order.status === 'COMPLETED' ? (
          <Card className="flex flex-col items-center py-10 text-center sm:py-10" aria-live="polite">
            <SuccessCheck size={72} durationMs={600} />
            <h2 className="mt-4 font-serif text-h1 font-semibold text-ink">{getStatusLabel('COMPLETED', order.fulfillmentType)}</h2>
            {order.completedAt && <p className="mt-1 text-small tabular-nums text-ink-soft">{formatDateTime(order.completedAt, order.timeZone)}</p>}
            <Button size="lg" className="mt-6" onClick={() => navigate(withTable(paths.receipt(order.id), table))}>
              {order.customerRating ? t('orderTrackingPage.viewReceipt') : t('orderTrackingPage.rateYourOrder')}
            </Button>
          </Card>
        ) : (
          order.status !== 'PENDING_PAYMENT' &&
          order.status !== 'CANCELLED' && (
            <Card aria-live="polite">
              <Stepper label={t('orderTrackingPage.orderProgress')} steps={buildTrackingSteps(order)} />
            </Card>
          )
        )}

        <section aria-labelledby="ticket-summary" className="rounded-card bg-surface p-4 sm:p-5">
          <h2 id="ticket-summary" className="mb-3 text-h3 font-semibold text-ink">
            {t('orderTrackingPage.yourOrder')}</h2>
          <OrderItemsList items={order.items} showPrices={false} />
        </section>

        <div className="grid gap-2 sm:grid-cols-2">
          {canCallStaff && (
            <Button variant="secondary" fullWidth leftIcon={<BellRing className="h-4 w-4" aria-hidden="true" />} onClick={() => void callStaff()}>
              {t('orderTrackingPage.callForStaff')}</Button>
          )}
          {order.status !== 'PENDING_PAYMENT' && (
            <Link
              to={withTable(paths.receipt(order.id), table)}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-button border border-border-strong bg-white px-5 text-[15px] font-semibold text-ink shadow-sm transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:bg-surface"
            >
              <ReceiptText className="h-4 w-4" aria-hidden="true" />
              {t('orderTrackingPage.viewReceipt')}</Link>
          )}
          {canCancel && (
            <Button type="button" variant="ghost" className="text-ink-soft sm:col-span-2" onClick={() => setConfirmCancel(true)}>
              {t('orderTrackingPage.cancelOrder')}</Button>
          )}
        </div>
      </div>

      <p className="mx-auto mt-6 max-w-xl text-center text-small text-ink-soft">
        <Link
          to={`${paths.contact}?order=${encodeURIComponent(order.publicId)}`}
          className="inline-flex min-h-[44px] items-center gap-1.5 font-semibold text-ink underline decoration-border-strong underline-offset-4 hover:decoration-orange-600"
        >
          <LifeBuoy className="h-4 w-4" aria-hidden="true" />{t('orderTrackingPage.needHelpWithYourOrder')}</Link>
      </p>

      <ConfirmSheet
        open={confirmCancel}
        title={t('orderTrackingPage.cancelThisOrder')}
        confirmLabel={t('orderTrackingPage.cancelOrder')}
        busy={busy}
        onConfirm={() => void cancel()}
        onCancel={() => setConfirmCancel(false)}
      >
        {order.payment?.status === 'PAID' ? t('orderTrackingPage.theKitchenHasnTStarted') : t('orderTrackingPage.theKitchenHasnTStarted2')}
      </ConfirmSheet>
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}

/** Waiting for the server to verify a card / mobile money payment with the provider. */
function ConfirmingPayment({ orderId, onSettled }: { orderId: string; onSettled: () => void }) {
  usePolling(
    async () => {
      try {
        const { orderStatus, payment } = await paymentApi.status(orderId);
        if (orderStatus !== 'PENDING_PAYMENT' || payment?.status !== 'PENDING') onSettled();
      } catch {
        // keep waiting; the next check retries
      }
    },
    3000,
    true,
  );
  return (
    <Card aria-live="polite" data-testid="confirming-payment">
      <p className="text-[15px] font-semibold text-ink">{t('orderTrackingPage.confirmingPayment')}</p>
      <p className="mt-1 text-small text-ink-soft">{t('orderTrackingPage.confirmingPaymentHint')}</p>
    </Card>
  );
}
