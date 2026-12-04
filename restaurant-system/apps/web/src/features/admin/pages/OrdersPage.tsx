/**
 * /admin/orders: search and filter every order (status, fulfillment, payment, dates, order number or
 * phone), sort, 25 per page, CSV export. A row opens a drawer with items, totals, payments, the status
 * timeline, the customer's contact details and admin actions (cancel with reason, mark paid, refund flag).
 */
import { FulfillmentType, getStatusLabel, OrderStatus, PaymentStatus, SOCKET_EVENTS, type AdminOrderDetail, type AdminOrderQuery, type AdminOrderSort } from '@studio-cafe/shared';
import { ArrowDown, ArrowUp, Download, Phone, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge, Button } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatCents } from '@/lib/format';
import { useSocketEvent } from '@/lib/socket';
import { FULFILLMENT_LABEL, PAYMENT_METHOD_LABEL, PAYMENT_STATUS_LABEL, shortDateTime, STATUS_LABEL } from '../adminText';
import { EmptyState, ErrorBanner, errorMessage, FilterSelect, LoadingRows, Modal, PageHeader, Pagination, Panel, SearchBox, tableStyles, TextAreaField, useAsync, useDebounced } from '../components/AdminUi';
import { adminApi } from '../services/adminApi';

const PAGE_SIZE = 25;

function SortHeader({ label, sort, current, order, onSort }: { label: string; sort: AdminOrderSort; current: AdminOrderSort; order: 'asc' | 'desc'; onSort: (s: AdminOrderSort) => void }) {
  const active = sort === current;
  return (
    <th scope="col" className={tableStyles.th} aria-sort={active ? (order === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => onSort(sort)} className="inline-flex min-h-[32px] items-center gap-1 uppercase hover:text-ink">
        {label}
        {active && (order === 'asc' ? <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />)}
      </button>
    </th>
  );
}

export default function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Omit<AdminOrderQuery, 'search'>>({ sort: 'createdAt', order: 'desc', page: 1 });
  const term = useDebounced(search.trim());
  const query: AdminOrderQuery = { ...filters, search: term || undefined, pageSize: PAGE_SIZE };
  const list = useAsync(() => adminApi.ordersPage(query), [JSON.stringify(query)]);
  useSocketEvent(SOCKET_EVENTS.ORDER_STATUS, () => void list.reload());
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const openId = params.get('open');
  const rows = list.data?.rows ?? [];

  const set = (patch: Partial<AdminOrderQuery>) => setFilters((f) => ({ ...f, ...patch, page: patch.page ?? 1 }));
  const onSort = (sort: AdminOrderSort) => set({ sort, order: filters.sort === sort && filters.order === 'desc' ? 'asc' : 'desc' });
  const open = (id: string | null) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (id) next.set('open', id);
        else next.delete('open');
        return next;
      },
      { replace: true },
    );

  async function exportCsv() {
    setExporting(true);
    setExportError(null);
    try {
      await adminApi.downloadOrdersCsv(query);
    } catch (e) {
      setExportError(errorMessage(e));
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Orders"
        description="Every order. Filter, search, sort and export. Status changes from the kitchen appear live."
        actions={
          <Button variant="outline" leftIcon={<Download className="h-4 w-4" aria-hidden="true" />} loading={exporting} onClick={() => void exportCsv()}>
            Export CSV
          </Button>
        }
      />
      {(list.error || exportError) && <ErrorBanner message={(list.error || exportError)!} onRetry={list.error ? () => void list.reload() : undefined} />}
      <Panel>
        <div className="flex flex-wrap items-end gap-2 border-b border-border p-3">
          <SearchBox value={search} onChange={(v) => (setSearch(v), set({}))} placeholder="Order number or phone" />
          <FilterSelect label="Status" value={filters.status ?? ''} onChange={(v) => set({ status: (v || undefined) as OrderStatus })} options={[{ value: '', label: 'All' }, ...Object.values(OrderStatus).map((s) => ({ value: s, label: STATUS_LABEL[s] }))]} />
          <FilterSelect label="Fulfillment" value={filters.fulfillment ?? ''} onChange={(v) => set({ fulfillment: (v || undefined) as FulfillmentType })} options={[{ value: '', label: 'All' }, ...Object.values(FulfillmentType).map((s) => ({ value: s, label: FULFILLMENT_LABEL[s] }))]} />
          <FilterSelect label="Payment" value={filters.paymentStatus ?? ''} onChange={(v) => set({ paymentStatus: (v || undefined) as PaymentStatus })} options={[{ value: '', label: 'All' }, ...Object.values(PaymentStatus).map((s) => ({ value: s, label: PAYMENT_STATUS_LABEL[s] }))]} />
          <label className="text-xs font-medium text-ink-soft">
            From
            <input type="date" value={filters.from ?? ''} onChange={(e) => set({ from: e.target.value || undefined })} className="mt-1 block min-h-[40px] rounded border border-border-strong px-2 text-sm text-ink" />
          </label>
          <label className="text-xs font-medium text-ink-soft">
            To
            <input type="date" value={filters.to ?? ''} onChange={(e) => set({ to: e.target.value || undefined })} className="mt-1 block min-h-[40px] rounded border border-border-strong px-2 text-sm text-ink" />
          </label>
        </div>
        {!list.data && list.loading ? (
          <LoadingRows label="Loading orders" />
        ) : rows.length === 0 ? (
          <EmptyState title="No orders found">Try another search, filter or date.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableStyles.table}>
              <thead>
                <tr>
                  <th scope="col" className={tableStyles.th}>
                    Order
                  </th>
                  <SortHeader label="Placed" sort="createdAt" current={filters.sort ?? 'createdAt'} order={filters.order ?? 'desc'} onSort={onSort} />
                  <th scope="col" className={tableStyles.th}>
                    Customer
                  </th>
                  <th scope="col" className={tableStyles.th}>
                    Type
                  </th>
                  <SortHeader label="Status" sort="status" current={filters.sort ?? 'createdAt'} order={filters.order ?? 'desc'} onSort={onSort} />
                  <th scope="col" className={tableStyles.th}>
                    Payment
                  </th>
                  <SortHeader label="Total" sort="total" current={filters.sort ?? 'createdAt'} order={filters.order ?? 'desc'} onSort={onSort} />
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.id} className="cursor-pointer hover:bg-surface" onClick={() => open(o.id)}>
                    <td className={`${tableStyles.td} font-semibold`}>
                      <button type="button" className="underline decoration-border-strong underline-offset-4 hover:decoration-orange-600" onClick={(e) => (e.stopPropagation(), open(o.id))}>
                        #{o.publicId}
                      </button>
                    </td>
                    <td className={`${tableStyles.td} whitespace-nowrap text-ink-soft`}>{shortDateTime(o.createdAt)}</td>
                    <td className={tableStyles.td}>
                      {o.customerName || 'Guest'}
                      <span className="block text-xs text-ink-soft">{o.contactPhone}</span>
                    </td>
                    <td className={tableStyles.td}>{o.fulfillmentType === 'DINE_IN' && o.tableNumber ? `Dine-in · T${String(o.tableNumber).padStart(2, '0')}` : FULFILLMENT_LABEL[o.fulfillmentType]}</td>
                    <td className={tableStyles.td}>
                      <Badge variant={o.status === 'CANCELLED' ? 'neutral' : o.status === 'COMPLETED' ? 'ink' : 'orange'}>{getStatusLabel(o.status, o.fulfillmentType)}</Badge>
                    </td>
                    <td className={`${tableStyles.td} text-ink-soft`}>{o.paymentStatus ? `${PAYMENT_METHOD_LABEL[o.paymentProvider!] ?? ''} · ${PAYMENT_STATUS_LABEL[o.paymentStatus]}` : 'Not paid'}</td>
                    <td className={`${tableStyles.td} whitespace-nowrap text-right tabular-nums`}>{formatCents(o.totalCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.data && <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={(page) => set({ page })} />}
      </Panel>
      <OrderDrawer id={openId} onClose={() => open(null)} onChanged={() => void list.reload()} />
    </>
  );
}

/** Slide-over with the order's full record and admin actions. */
export function OrderDrawer({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const [order, setOrder] = useState<AdminOrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<'cancel' | 'refund' | 'markRefunded' | null>(null);
  const [refundPaymentId, setRefundPaymentId] = useState<string | null>(null);
  const [text, setText] = useState('');

  useEffect(() => {
    setOrder(null);
    setError(null);
    if (!id) return;
    adminApi.order(id).then(setOrder, (e) => setError(errorMessage(e)));
  }, [id]);
  useEffect(() => {
    if (!id) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !dialog && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [id, dialog, onClose]);

  async function run(action: () => Promise<AdminOrderDetail>) {
    setBusy(true);
    setError(null);
    try {
      setOrder(await action());
      setDialog(null);
      setText('');
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!id) return null;
  const tz = order?.timeZone;
  return (
    <div className="fixed inset-0 z-40">
      <div className="absolute inset-0 bg-ink/30" onClick={onClose} aria-hidden="true" />
      <aside role="dialog" aria-modal="true" aria-label={order ? `Order #${order.publicId}` : 'Order'} className="absolute inset-y-0 right-0 flex w-full max-w-lg flex-col bg-white shadow-lg" data-testid="order-drawer">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="text-lg font-semibold text-ink">{order ? `Order #${order.publicId}` : 'Order'}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded hover:bg-orange-100">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-4 text-sm">
          {error && <ErrorBanner message={error} />}
          {!order ? (
            !error && <LoadingRows label="Loading order" />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={order.status === 'CANCELLED' ? 'neutral' : order.status === 'COMPLETED' ? 'ink' : 'orange'}>{STATUS_LABEL[order.status]}</Badge>
                <span className="text-ink-soft">
                  {FULFILLMENT_LABEL[order.fulfillmentType]}
                  {order.tableNumber ? ` · Table ${String(order.tableNumber).padStart(2, '0')}` : ''} · {shortDateTime(order.createdAt, tz)}
                </span>
              </div>
              {order.cancelReason && <p className="rounded bg-surface px-3 py-2 text-ink">Cancelled: {order.cancelReason}</p>}
              {order.refundFlaggedAt && (
                <p className="rounded border border-orange-500 bg-orange-50 px-3 py-2 text-ink">
                  Refund flagged {shortDateTime(order.refundFlaggedAt, tz)}
                  {order.refundNote ? `: ${order.refundNote}` : ''}
                </p>
              )}

              <section>
                <h3 className="eyebrow">Customer</h3>
                <p className="mt-1 text-ink">
                  {order.customer.name ?? 'Guest'}
                  {order.customer.isGuest && <span className="text-ink-soft"> (guest)</span>}
                </p>
                <a href={`tel:${order.customer.phone}`} className="mt-1 inline-flex min-h-[36px] items-center gap-1.5 font-medium text-ink underline decoration-border-strong underline-offset-4">
                  <Phone className="h-4 w-4" aria-hidden="true" /> {order.customer.phone}
                </a>
                {order.customer.email && <p className="text-ink-soft">{order.customer.email}</p>}
                {order.deliveryAddress && (
                  <p className="mt-1 text-ink">
                    {order.deliveryAddress.line1}
                    {order.deliveryAddress.line2 ? `, ${order.deliveryAddress.line2}` : ''}, {order.deliveryAddress.city}
                    {order.deliveryAddress.notes && <span className="block text-ink-soft">Note: {order.deliveryAddress.notes}</span>}
                  </p>
                )}
              </section>

              <section>
                <h3 className="eyebrow">Items</h3>
                <ul className="mt-2 divide-y divide-border">
                  {order.items.map((i) => (
                    <li key={i.id} className="flex justify-between gap-3 py-2">
                      <span className="text-ink">
                        {i.quantity} × {i.name}
                        {i.optionName && <span className="block text-xs text-ink-soft">{i.optionName}</span>}
                        {i.notes && <span className="block text-xs font-semibold text-ink">Note: {i.notes}</span>}
                      </span>
                      <span className="tabular-nums text-ink">{formatCents(i.lineTotalCents)}</span>
                    </li>
                  ))}
                </ul>
                <dl className="mt-2 space-y-1 border-t border-border pt-2 tabular-nums">
                  {(
                    [
                      ['Subtotal', order.totals.subtotalCents],
                      ['Service fee', order.totals.serviceFeeCents],
                      ['Delivery fee', order.totals.deliveryFeeCents],
                      ['Tax', order.totals.taxCents],
                    ] as const
                  )
                    .filter(([label, v]) => v > 0 || label === 'Subtotal' || label === 'Tax')
                    .map(([label, v]) => (
                      <div key={label} className="flex justify-between text-ink-soft">
                        <dt>{label}</dt>
                        <dd>{formatCents(v)}</dd>
                      </div>
                    ))}
                  <div className="flex justify-between font-semibold text-ink">
                    <dt>Total</dt>
                    <dd>{formatCents(order.totals.totalCents)}</dd>
                  </div>
                </dl>
              </section>

              <section>
                <h3 className="eyebrow">Payments</h3>
                {order.payments.length === 0 ? (
                  <p className="mt-1 text-ink-soft">No payment yet.</p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {order.payments.map((p) => (
                      <li key={p.id} className="rounded border border-border px-3 py-2">
                        <div className="flex justify-between gap-2">
                          <span className="font-medium text-ink">{PAYMENT_METHOD_LABEL[p.provider]}</span>
                          <span className="text-ink">{PAYMENT_STATUS_LABEL[p.status]}</span>
                        </div>
                        <div className="text-xs text-ink-soft">
                          {formatCents(p.amountCents)}
                          {p.cardBrand ? ` · ${p.cardBrand} •••• ${p.cardLast4}` : ''}
                          {p.mobileNumberMasked ? ` · ${p.mobileNumberMasked}` : ''}
                          {p.transactionRef ? ` · ${p.transactionRef}` : ''}
                          {p.paidAt ? ` · paid ${shortDateTime(p.paidAt, tz)}` : ''}
                        </div>
                        {p.failureReason && p.status !== 'PAID' && <p className="mt-1 text-xs text-ink-soft">{p.failureReason}</p>}
                        {p.refundReason && <p className="mt-1 text-xs text-ink-soft">Refunded: {p.refundReason}</p>}
                        {p.refundRequired && p.status !== 'REFUNDED' && (
                          <p className="mt-1 text-xs font-semibold text-danger-600" data-testid="refund-required">
                            Refund needed: money was taken but can't be kept for this order.
                          </p>
                        )}
                        {(p.status === 'PAID' || p.refundRequired) && p.status !== 'REFUNDED' && (p.provider === 'CARD' || p.provider === 'MOBILE_MONEY') && (
                          <Button
                            size="compact"
                            variant="outline"
                            className="mt-2"
                            onClick={() => {
                              setRefundPaymentId(p.id);
                              setDialog('markRefunded');
                            }}
                          >
                            Mark refunded
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section>
                <h3 className="eyebrow">Timeline</h3>
                <ol className="mt-2 space-y-2 border-l-2 border-border pl-4">
                  {order.timeline.map((t, i) => (
                    <li key={i}>
                      <span className="font-medium text-ink">{STATUS_LABEL[t.to]}</span>
                      <span className="block text-xs text-ink-soft">
                        {shortDateTime(t.at, tz)}
                        {t.actor ? ` · ${t.actor}` : ''}
                      </span>
                    </li>
                  ))}
                </ol>
              </section>

              {order.rating !== null && (
                <section>
                  <h3 className="eyebrow">Rating</h3>
                  <p className="mt-1 text-ink">
                    {order.rating} / 5{order.ratingComment ? `: “${order.ratingComment}”` : ''}
                  </p>
                </section>
              )}
            </>
          )}
        </div>
        {order && (order.can.cancel || order.can.markPaid || order.can.flagRefund) && (
          <div className="flex flex-wrap gap-2 border-t border-border px-5 py-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
            {order.can.markPaid && (
              <Button loading={busy && !dialog} onClick={() => void run(() => adminApi.markPaid(order.id))}>
                Mark as paid
              </Button>
            )}
            {order.can.flagRefund && (
              <Button variant="outline" onClick={() => setDialog('refund')}>
                Flag refund
              </Button>
            )}
            {order.can.cancel && (
              <Button variant="danger" onClick={() => setDialog('cancel')}>
                Cancel order
              </Button>
            )}
          </div>
        )}
      </aside>

      <Modal
        open={dialog !== null}
        title={dialog === 'cancel' ? `Cancel order #${order?.publicId}?` : dialog === 'markRefunded' ? `Mark a payment refunded for #${order?.publicId}` : `Flag a refund for #${order?.publicId}`}
        description={
          dialog === 'cancel'
            ? 'The customer is told. A paid order is flagged for a refund (refunds are made in the payment provider dashboard for now).'
            : dialog === 'markRefunded'
              ? 'Refund the money first (payment provider dashboard, or cash), then record it here. This does not move any money.'
              : 'This records that a refund is owed or was given. It does not move any money.'
        }
        onClose={() => !busy && setDialog(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setDialog(null)} disabled={busy}>
              Back
            </Button>
            <Button
              variant={dialog === 'cancel' ? 'danger' : 'primary'}
              loading={busy}
              disabled={(dialog === 'cancel' || dialog === 'markRefunded') && text.trim().length < 3}
              onClick={() =>
                order &&
                void run(() =>
                  dialog === 'cancel'
                    ? adminApi.cancelOrder(order.id, text.trim())
                    : dialog === 'markRefunded' && refundPaymentId
                      ? adminApi.markRefunded(order.id, refundPaymentId, text.trim())
                      : adminApi.flagRefund(order.id, text.trim()),
                )
              }
            >
              {dialog === 'cancel' ? 'Cancel order' : dialog === 'markRefunded' ? 'Mark refunded' : 'Flag refund'}
            </Button>
          </>
        }
      >
        <TextAreaField label={dialog === 'cancel' || dialog === 'markRefunded' ? 'Reason (required)' : 'Note (optional)'} value={text} onChange={(e) => setText(e.target.value)} maxLength={300} rows={3} className={cn('w-full')} />
      </Modal>
    </div>
  );
}
