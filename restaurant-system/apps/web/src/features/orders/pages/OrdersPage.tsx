/** /orders: the diner's orders. Active ones are pinned at the top on a warm tint with a pulsing dot. */
import { formatOrderNumber, isFinalStatus, type OrderListItem } from '@studio-cafe/shared';
import { ChevronRight, RefreshCw, RotateCcw } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { Alert, Button, EmptyState, ErrorState, Skeleton, Spinner } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatCents, formatDateTime, formatItemCount } from '@/lib/format';
import { paths, withTable } from '@/lib/paths';
import { parseTableParam } from '@/lib/table';
import { OrderStatusBadge, STATUS_BAR } from '../components/OrderStatusBadge';
import { useOrders } from '../hooks';
import { useReorder } from '../useReorder';

import { t } from '@/i18n';
function OrderRow({ order, table, onReorder, reordering }: { order: OrderListItem; table: string | null; onReorder?: (id: string) => void; reordering?: boolean }) {
  const active = !isFinalStatus(order.status);
  const href = order.status === 'PENDING_PAYMENT' ? paths.payment(order.id) : paths.orderTracking(order.id);
  return (
    <li>
      <Link
        to={withTable(href, table)}
        className={cn(
          'relative flex items-center gap-3 overflow-hidden rounded-card border py-4 pl-5 pr-4 shadow-sm transition-[transform,box-shadow,border-color] duration-base ease-brand',
          '[@media(hover:hover)]:hover:-translate-y-0.5 [@media(hover:hover)]:hover:shadow-md',
          active ? 'border-orange-200 bg-orange-50' : 'border-border bg-white [@media(hover:hover)]:hover:border-border-strong',
        )}
      >
        <span aria-hidden="true" className={cn('absolute inset-y-0 left-0 w-1', STATUS_BAR[order.status])} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {active && (
              <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-orange-400 opacity-75 motion-reduce:animate-none" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-orange-600" />
              </span>
            )}
            <span className="text-[15px] font-semibold tabular-nums text-ink">{formatOrderNumber(order.publicId)}</span>
            <OrderStatusBadge status={order.status} fulfillmentType={order.fulfillmentType} />
          </div>
          <p className="mt-1.5 text-small text-ink-soft">{formatDateTime(order.createdAt, order.timeZone)}</p>
          <p className="text-small text-ink-soft">
            {formatItemCount(order.itemCount)} · <span className="font-semibold tabular-nums text-ink">{formatCents(order.totalCents)}</span>
          </p>
        </div>
        <ChevronRight className="h-5 w-5 shrink-0 text-ink-muted" aria-hidden="true" />
      </Link>
      {onReorder && (
        <div className="mt-2 flex justify-end">
          <Button
            variant="secondary"
            size="compact"
            loading={reordering}
            leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
            onClick={() => onReorder(order.id)}
            aria-label={`Order again: ${formatOrderNumber(order.publicId)}`}
          >
            {t('ordersPage.orderAgain')}</Button>
        </div>
      )}
    </li>
  );
}

export default function OrdersPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const table = parseTableParam(searchParams.get('table'));
  const { orders, error, offline, refresh } = useOrders();
  const again = useReorder(table);

  const active = orders?.filter((o) => !isFinalStatus(o.status)) ?? [];
  const past = orders?.filter((o) => isFinalStatus(o.status)) ?? [];

  return (
    <AppShell seo={{ title: 'Your orders', noindex: true }} title={t('ordersPage.orders')} showBottomNav>
      <div className="mx-auto max-w-xl">
        <h1 className="text-h1 font-semibold text-ink">{t('ordersPage.orders')}</h1>
        {offline && <Alert className="mt-4">{t('ordersPage.youReOfflineRetrying')}</Alert>}
        {error && !orders && (
          <ErrorState
            variant="offline"
            title={t('ordersPage.weCouldnTLoadYour')}
            action={
              <Button variant="secondary" leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />} onClick={() => void refresh()}>
                {t('ordersPage.tryAgain')}</Button>
            }
          >
            {error.message}
          </ErrorState>
        )}
        {error && orders && <Alert className="mt-4">{error.message}</Alert>}
        {again.error && <Alert className="mt-4">{again.error}</Alert>}

        {!orders && !error ? (
          <div className="mt-5 space-y-3" aria-busy="true">
            <span className="sr-only">
              <Spinner label={t('ordersPage.loadingYourOrders')} />
            </span>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-[104px] w-full rounded-card" />
            ))}
          </div>
        ) : orders && orders.length === 0 ? (
          <EmptyState
            variant="orders"
            title={t('ordersPage.noOrdersYet')}
            className="py-16"
            action={
              <Button size="lg" onClick={() => navigate(withTable(paths.menu, table))}>
                {t('ordersPage.browseMenu')}</Button>
            }
          >
            {t('ordersPage.yourOrdersWillAppearHere')}</EmptyState>
        ) : (
          <>
            {active.length > 0 && (
              <section aria-labelledby="active-orders" className="mt-6">
                <h2 id="active-orders" className="eyebrow">
                  {t('ordersPage.active')}</h2>
                <ul className="mt-3 space-y-3">
                  {active.map((o) => (
                    <OrderRow key={o.id} order={o} table={table} />
                  ))}
                </ul>
              </section>
            )}
            {past.length > 0 && (
              <section aria-labelledby="past-orders" className="mt-8">
                <h2 id="past-orders" className="eyebrow">
                  {t('ordersPage.past')}</h2>
                <ul className="mt-3 space-y-3">
                  {past.map((o) => (
                    <OrderRow key={o.id} order={o} table={table} onReorder={(id) => void again.reorder(id)} reordering={again.pendingId === o.id} />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
