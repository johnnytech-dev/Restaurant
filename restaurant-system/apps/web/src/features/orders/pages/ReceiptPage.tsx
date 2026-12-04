/**
 * /orders/:orderId/receipt: printable receipt built only from the saved Order and Payment records
 * (snapshot lines, stored totals, real times in the restaurant's time zone), plus rating once completed.
 */
import { BRAND_NAME, formatOrderNumber } from '@studio-cafe/shared';
import { MessageSquare, Printer, RefreshCw, RotateCcw, Share2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { Alert, Button, EmptyState, ErrorState, Skeleton, Spinner, StarRating, SuccessCheck, Toast } from '@/components/ui';
import { toAuthError as toApiError } from '@/features/auth/services/authService';
import { formatDateTime } from '@/lib/format';
import { paths, withTable } from '@/lib/paths';
import { parseTableParam } from '@/lib/table';
import { OrderItemsList } from '../components/OrderItemsList';
import { OrderTotals } from '../components/OrderTotals';
import { useOrder } from '../hooks';
import { describeFulfillment, describePaymentMethod, describePaymentStatus } from '../orderText';
import { orderApi } from '../services/orders.service';
import { useReorder } from '../useReorder';
import { track } from '@/lib/analytics';
import { InstallCard } from '@/pwa/InstallCard';

import { t } from '@/i18n';
import { FeedbackSheet } from '@/features/pilot/FeedbackSheet';
export default function ReceiptPage() {
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const { orderId = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const table = parseTableParam(searchParams.get('table'));
  const again = useReorder(table);
  // ?token= from the SMS / email link: read-only receipt without signing in (guests).
  const token = searchParams.get('token');
  const readOnly = Boolean(token);
  const { order, setOrder, error, refresh } = useOrder(orderId, token);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [rateError, setRateError] = useState<string | null>(null);
  const [rating_busy, setRatingBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const backTo = withTable(paths.orderTracking(orderId), table);

  if (order?.status === 'PENDING_PAYMENT') return <Navigate to={withTable(paths.payment(order.id), table)} replace />;

  async function submitRating(event: FormEvent) {
    event.preventDefault();
    if (!order || !rating) return;
    setRatingBusy(true);
    setRateError(null);
    try {
      setOrder(await orderApi.rate(order.id, rating, comment));
      track('rating_submitted', { rating });
    } catch (e) {
      setRateError(toApiError(e).message);
    } finally {
      setRatingBusy(false);
    }
  }

  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: `${BRAND_NAME} receipt`, url });
      else {
        await navigator.clipboard.writeText(url);
        setToast('Link copied');
      }
    } catch {
      // the diner closed the share sheet
    }
  }

  async function sendReceipt() {
    if (!order) return;
    setSending(true);
    setSendError(null);
    try {
      const sent = await orderApi.sendReceipt(order.id);
      setToast(sent.email ? `Receipt sent to ${sent.sms ?? 'your phone'} and ${sent.email}` : `Receipt sent to ${sent.sms ?? 'your phone'}`);
    } catch (e) {
      setSendError(toApiError(e).message);
    } finally {
      setSending(false);
    }
  }

  const unpaid = order?.payment?.status === 'UNPAID_AT_COUNTER';
  const when = order ? (order.completedAt ?? order.confirmedAt ?? order.createdAt) : null;

  return (
    <AppShell seo={{ title: 'Receipt', noindex: true }} title={t('receiptPage.receipt')} topBar={{ backTo, backLabel: 'Back to your order' }}>
      <div className="-mx-5 -mt-4 min-h-[calc(100dvh-56px)] bg-surface px-5 pb-10 pt-6 sm:-mx-6 sm:px-6 print:m-0 print:bg-white print:p-0">
        <div className="mx-auto max-w-md">
          {error &&
            (error.code === 'NOT_FOUND' ? (
              <EmptyState variant="notFound" title={t('receiptPage.weCouldnTFindThat')}>
                {t('receiptPage.itMayBelongToAnother')}</EmptyState>
            ) : error.code === 'RECEIPT_LINK_EXPIRED' ? (
              <EmptyState variant="notFound" title={t('receiptPage.thisReceiptLinkHasExpired')}>
                {t('receiptPage.receiptLinksWorkFor30')}</EmptyState>
            ) : (
              <ErrorState
                variant="offline"
                title={t('receiptPage.weCouldnTLoadYour')}
                action={
                  <Button variant="secondary" leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />} onClick={() => void refresh()}>
                    {t('receiptPage.tryAgain')}</Button>
                }
              >
                {error.message}
              </ErrorState>
            ))}
          {!order && !error && (
            <div className="space-y-4" aria-busy="true">
              <span className="sr-only">
                <Spinner label={t('receiptPage.loadingReceipt')} />
              </span>
              <Skeleton className="mx-auto h-16 w-16 rounded-full" />
              <Skeleton className="mx-auto h-8 w-48" />
              <Skeleton className="h-96 w-full rounded-card" />
            </div>
          )}

          {order && (
            <>
              <header className="flex flex-col items-center text-center print:hidden">
                <SuccessCheck size={72} durationMs={600} />
                <h1 className="mt-4 font-serif text-h1 font-semibold text-ink">
                  {order.status === 'COMPLETED' ? t('receiptPage.orderComplete') : order.status === 'CANCELLED' ? t('receiptPage.orderCancelled') : t('receiptPage.orderConfirmed')}
                </h1>
                <p className="mt-1 text-body text-ink-soft">{t('receiptPage.thankYouForDiningWith')}</p>
              </header>

              {/* Paper ticket: scalloped edges come from a CSS mask, so the shadow is a drop-shadow on the wrapper. */}
              <div className="ticket-shadow mt-6 [filter:drop-shadow(0_4px_12px_rgba(20,14,8,0.08))] print:mt-0">
                <article aria-label={t('receiptPage.receipt')} className="ticket-edges relative bg-white px-6 pb-9 pt-10 print:px-0 print:py-0">
                  <p className="text-center font-serif text-h2 font-semibold text-ink">{BRAND_NAME}</p>
                  <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-b border-dashed border-border-strong pb-4 text-small">
                    <dt className="text-ink-soft">{t('receiptPage.order')}</dt>
                    <dd className="text-right font-semibold tabular-nums text-ink">{formatOrderNumber(order.publicId)}</dd>
                    <dt className="text-ink-soft">{t('receiptPage.date')}</dt>
                    <dd className="text-right tabular-nums text-ink">{when ? formatDateTime(when, order.timeZone) : null}</dd>
                    <dt className="text-ink-soft">{t('receiptPage.orderType')}</dt>
                    <dd className="text-right text-ink">{describeFulfillment(order)}</dd>
                  </dl>

                  <div className="border-b border-dashed border-border-strong py-4">
                    <OrderItemsList items={order.items} />
                  </div>

                  <OrderTotals order={order} totalLabel={unpaid ? 'Total due' : 'Total paid'} className="border-b border-dashed border-border-strong py-4" />

                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 pt-4 text-small">
                    <dt className="text-ink-soft">{t('receiptPage.payment')}</dt>
                    <dd className="text-right text-ink">{describePaymentMethod(order.payment, order.fulfillmentType)}</dd>
                    <dt className="text-ink-soft">{t('receiptPage.status')}</dt>
                    <dd className="text-right text-ink">{describePaymentStatus(order.payment)}</dd>
                    {order.payment?.paidAt && (
                      <>
                        <dt className="text-ink-soft">{t('receiptPage.paid')}</dt>
                        <dd className="text-right tabular-nums text-ink">{formatDateTime(order.payment.paidAt, order.timeZone)}</dd>
                      </>
                    )}
                  </dl>
                  {unpaid && <p className="mt-4 rounded-input bg-warning-bg px-3 py-2 text-small text-warning">{t('receiptPage.paymentIsDueAtThe')}</p>}
                  <p className="mt-6 text-center text-xs text-ink-muted">{t('receiptPage.thankYou')}{BRAND_NAME}</p>
                </article>
              </div>

              {order.status === 'COMPLETED' && !readOnly && (
                <section aria-labelledby="rate-title" className="mt-6 rounded-card border border-border bg-white p-5 text-center shadow-sm print:hidden">
                  {order.customerRating ? (
                    <p className="text-[15px] font-semibold text-ink" role="status">
                      {t('receiptPage.thanksForYourFeedback')}</p>
                  ) : (
                    <form onSubmit={submitRating} noValidate>
                      <h2 id="rate-title" className="text-h3 font-semibold text-ink">
                        {t('receiptPage.rateYourExperience')}</h2>
                      <div className="mt-2 flex justify-center">
                        <StarRating value={rating} onChange={setRating} legend={t('receiptPage.rateYourExperience')} />
                      </div>
                      <label htmlFor="rating-comment" className="mt-3 block text-left text-small font-medium text-ink">
                        {t('receiptPage.comment')}<span className="font-normal text-ink-soft">{t('receiptPage.optional')}</span>
                      </label>
                      <textarea
                        id="rating-comment"
                        value={comment}
                        onChange={(e) => setComment(e.target.value.slice(0, 500))}
                        rows={2}
                        className="mt-2 w-full resize-none rounded-input border border-border-strong bg-white p-3 text-base text-ink transition-[border-color,box-shadow] duration-fast ease-brand focus:border-ink focus:shadow-focus focus:outline-none"
                      />
                      {rateError && <Alert className="mt-3 text-left">{rateError}</Alert>}
                      <Button type="submit" variant="secondary" fullWidth className="mt-3" disabled={!rating} loading={rating_busy}>
                        {t('receiptPage.submitRating')}</Button>
                    </form>
                  )}
                </section>
              )}

              <div className="mt-6 space-y-2 print:hidden">
                {again.error && <Alert>{again.error}</Alert>}
                <Button size="lg" fullWidth onClick={() => navigate(withTable(paths.menu, table))}>
                  {t('receiptPage.backToMenu')}</Button>
                {order.status === 'COMPLETED' && !readOnly && (
                  <Button
                    variant="secondary"
                    fullWidth
                    loading={again.pendingId === order.id}
                    leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => void again.reorder(order.id)}
                  >
                    {t('receiptPage.orderAgain')}</Button>
                )}
                <Button variant="secondary" fullWidth leftIcon={<Printer className="h-4 w-4" aria-hidden="true" />} onClick={() => window.print()}>
                  {t('receiptPage.downloadPdf')}</Button>
                <Button variant="ghost" fullWidth leftIcon={<Share2 className="h-4 w-4" aria-hidden="true" />} onClick={() => void share()}>
                  {t('receiptPage.shareReceipt')}</Button>
                {!readOnly && (
                  <Button variant="ghost" fullWidth loading={sending} leftIcon={<MessageSquare className="h-4 w-4" aria-hidden="true" />} onClick={() => void sendReceipt()}>
                    {t('receiptPage.sendReceipt')}</Button>
                )}
                {sendError && <Alert>{sendError}</Alert>}
                <Button variant="ghost" fullWidth onClick={() => setFeedbackOpen(true)}>
                  Give feedback
                </Button>
                <FeedbackSheet open={feedbackOpen} onClose={() => setFeedbackOpen(false)} orderPublicId={order.publicId} />
                <InstallCard className="mt-4" />
              </div>
            </>
          )}
        </div>
      </div>
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
