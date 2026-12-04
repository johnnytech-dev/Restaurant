/**
 * /admin: the dashboard. Date range (restaurant time zone), KPI cards, charts, "Needs attention",
 * the latest admin changes, and today's overview. Numbers come from GET /admin/stats (SQL, cached 30 s);
 * live order events refresh it.
 */
import { SOCKET_EVENTS, type AdminStats } from '@studio-cafe/shared';
import { Activity, AlertTriangle, Bell, ChefHat, Clock, CreditCard, Hourglass, MessageSquare, ReceiptText, ShoppingBag, Star, Truck, Wallet } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useRestaurantInfo } from '@/features/restaurant/restaurantService';
import { cn } from '@/lib/cn';
import { formatCents } from '@/lib/format';
import { paths } from '@/lib/paths';
import { useSocketEvent } from '@/lib/socket';
import { describeAudit, PAYMENT_METHOD_LABEL, presetRange, shortDateTime, STATUS_LABEL, type RangePreset } from '../adminText';
import { ErrorBanner, LoadingRows, PageHeader, Panel, StatCard, useAsync } from '../components/AdminUi';
import { BarList, ColumnChart } from '../components/Charts';
import { adminApi } from '../services/adminApi';
import { TodayOverview } from './OverviewPage';

const PRESETS: { id: RangePreset; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: 'custom', label: 'Custom' },
];

/** Compact axis money: "UGX 1.2M", "UGX 450K". */
const shortMoney = (cents: number) => {
  const ugx = cents / 100;
  if (ugx >= 1_000_000) return `${(ugx / 1_000_000).toFixed(ugx >= 10_000_000 ? 0 : 1)}M`;
  if (ugx >= 1_000) return `${Math.round(ugx / 1_000)}K`;
  return String(Math.round(ugx));
};

function RangePicker({ preset, from, to, onChange }: { preset: RangePreset; from: string; to: string; onChange: (p: RangePreset, from?: string, to?: string) => void }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div role="group" aria-label="Date range" className="inline-flex flex-wrap rounded border border-border-strong bg-white p-0.5">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={preset === p.id}
            onClick={() => onChange(p.id)}
            className={cn('min-h-[40px] rounded px-3 text-sm font-medium', preset === p.id ? 'bg-ink text-white' : 'text-ink hover:bg-fill')}
          >
            {p.label}
          </button>
        ))}
      </div>
      {preset === 'custom' && (
        <div className="flex items-end gap-2">
          <label className="text-xs font-medium text-ink-soft">
            From
            <input type="date" value={from} max={to} onChange={(e) => e.target.value && onChange('custom', e.target.value, to)} className="mt-1 block min-h-[40px] rounded border border-border-strong px-2 text-sm text-ink" />
          </label>
          <label className="text-xs font-medium text-ink-soft">
            To
            <input type="date" value={to} min={from} onChange={(e) => e.target.value && onChange('custom', from, e.target.value)} className="mt-1 block min-h-[40px] rounded border border-border-strong px-2 text-sm text-ink" />
          </label>
        </div>
      )}
    </div>
  );
}

function Kpis({ stats }: { stats: AdminStats }) {
  const k = stats.kpis;
  const icon = (Icon: typeof Clock) => <Icon className="h-5 w-5" aria-hidden="true" strokeWidth={1.75} />;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="kpis">
      <StatCard label="Total sales" value={formatCents(k.salesCents)} icon={icon(Wallet)} hint="Completed and paid orders" />
      <StatCard label="Orders" value={k.orders} icon={icon(ShoppingBag)} hint="Confirmed in this period" />
      <StatCard label="Average order" value={formatCents(k.averageOrderCents)} icon={icon(ReceiptText)} hint="Per completed, paid order" />
      <StatCard
        label="By fulfillment"
        value={<span className="text-lg">{`${k.byFulfillment.DINE_IN} · ${k.byFulfillment.PICKUP} · ${k.byFulfillment.DELIVERY}`}</span>}
        icon={icon(Truck)}
        hint="Dine-in · Pickup · Delivery"
      />
      <StatCard label="Unpaid at counter" value={formatCents(k.unpaidAtCounterCents)} icon={icon(CreditCard)} tone={k.unpaidAtCounterCents > 0 ? 'warn' : 'default'} hint="Still to collect" />
      <StatCard label="Average prep time" value={k.averagePrepMinutes === null ? '—' : `${k.averagePrepMinutes} min`} icon={icon(ChefHat)} hint="Confirmed to ready" />
      <StatCard label="Average rating" value={k.averageRating === null ? '—' : `${k.averageRating.toFixed(1)} / 5`} icon={icon(Star)} hint={`${k.ratingCount} ${k.ratingCount === 1 ? 'rating' : 'ratings'}`} />
      <StatCard label="Live orders" value={Object.values(stats.liveByStatus).reduce((a, b) => a + (b ?? 0), 0)} icon={icon(Hourglass)} hint="Not finished yet, right now" />
    </div>
  );
}

/** "Pilot health": today's orders, payment success, confirm-to-ready time, long waits, failed SMS, open feedback. */
function PilotHealthCard() {
  const health = useAsync(() => adminApi.pilotHealth(), []);
  useSocketEvent(SOCKET_EVENTS.ORDER_STATUS, () => void health.reload());
  useEffect(() => {
    const t = window.setInterval(() => void health.reload(), 60_000);
    return () => window.clearInterval(t);
  }, [health]);
  const h = health.data;
  if (!h) return health.error ? <ErrorBanner message={health.error} onRetry={() => void health.reload()} /> : null;
  const rate = h.paymentSuccessRate;
  return (
    <Panel
      title={
        <span className="flex flex-wrap items-center gap-2">
          <Activity className="h-4 w-4" aria-hidden="true" /> Pilot health
          {h.orderingPaused && <span className="rounded-full bg-ink px-2 py-0.5 text-xs font-semibold text-white">Ordering paused</span>}
          {h.pilotMode && <span className="rounded-full bg-orange-100 px-2 py-0.5 text-xs font-semibold text-ink">Pilot mode · {h.activeOrders}/{h.maxActiveOrders} active</span>}
        </span>
      }
    >
      <div className="grid gap-3 p-4 sm:grid-cols-3 xl:grid-cols-6" data-testid="pilot-health">
        <StatCard label="Orders today" value={h.ordersToday} />
        <StatCard label="Payment success" value={rate == null ? '–' : `${rate}%`} hint={`${h.paymentAttempts} online attempts`} tone={rate != null && rate < 95 ? 'warn' : 'default'} />
        <StatCard label="Confirmed to ready" value={h.averageConfirmToReadyMinutes == null ? '–' : `${h.averageConfirmToReadyMinutes} min`} hint="Average today" />
        <StatCard label="Waiting over 15 min" value={h.waitingOver15Minutes} tone={h.waitingOver15Minutes ? 'warn' : 'default'} />
        <StatCard label="Failed SMS today" value={h.failedSmsToday} tone={h.failedSmsToday ? 'warn' : 'default'} />
        <StatCard label="Open feedback" value={<Link to={paths.adminMessages} className="underline decoration-border-strong underline-offset-4">{h.openFeedback}</Link>} />
      </div>
    </Panel>
  );
}

function Attention() {
  const attention = useAsync(() => adminApi.attention(), []);
  useSocketEvent(SOCKET_EVENTS.ORDER_STATUS, () => void attention.reload());
  useSocketEvent(SOCKET_EVENTS.STAFF_REQUEST, () => void attention.reload());
  useEffect(() => {
    const t = window.setInterval(() => void attention.reload(), 60_000);
    return () => window.clearInterval(t);
  }, [attention]);
  const a = attention.data;
  const items = a
    ? [
        ...a.pendingPayment.map((o) => ({ key: `p${o.id}`, icon: Hourglass, text: `#${o.publicId} waiting for payment for ${o.minutes} min (${formatCents(o.totalCents)})`, to: `${paths.adminOrders}?open=${o.id}` })),
        ...a.slowPreparing.map((o) => ({ key: `s${o.id}`, icon: ChefHat, text: `#${o.publicId} preparing for ${o.minutes} min${o.tableNumber ? ` (table ${String(o.tableNumber).padStart(2, '0')})` : ''}`, to: `${paths.adminOrders}?open=${o.id}` })),
        ...a.openStaffRequests.map((r) => ({ key: `r${r.id}`, icon: Bell, text: `Table ${r.tableNumber ? String(r.tableNumber).padStart(2, '0') : '?'} called for staff ${r.minutes} min ago (#${r.publicId})`, to: paths.kitchen })),
        ...(a.newMessages ? [{ key: 'm', icon: MessageSquare, text: `${a.newMessages} new contact ${a.newMessages === 1 ? 'message' : 'messages'}`, to: paths.adminMessages }] : []),
      ]
    : [];
  return (
    <Panel title={<span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-warning" aria-hidden="true" /> Needs attention</span>}>
      {attention.error && <ErrorBanner message={attention.error} onRetry={() => void attention.reload()} />}
      {!a ? (
        attention.loading && <LoadingRows label="Loading" />
      ) : items.length === 0 ? (
        <p className="px-4 py-6 text-sm text-ink-soft">All clear. Nothing is waiting.</p>
      ) : (
        <ul className="divide-y divide-border" data-testid="attention">
          {items.map(({ key, icon: Icon, text, to }) => (
            <li key={key}>
              <Link to={to} className="flex min-h-[48px] items-center gap-3 px-4 py-2 text-sm text-ink hover:bg-surface">
                <Icon className="h-4 w-4 shrink-0 text-ink-soft" aria-hidden="true" />
                {text}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function LatestChanges({ timeZone }: { timeZone?: string }) {
  const audit = useAsync(() => adminApi.audit(8), []);
  return (
    <Panel title="Latest changes">
      {audit.error && <ErrorBanner message={audit.error} onRetry={() => void audit.reload()} />}
      {!audit.data ? (
        audit.loading && <LoadingRows label="Loading" />
      ) : audit.data.length === 0 ? (
        <p className="px-4 py-6 text-sm text-ink-soft">No admin changes yet.</p>
      ) : (
        <ul className="divide-y divide-border text-sm">
          {audit.data.map((e) => {
            const name = (e.after?.name ?? e.before?.name) as string | undefined;
            const price = e.after?.priceCents !== undefined && e.before?.priceCents !== undefined ? ` (${formatCents(Number(e.before.priceCents))} → ${formatCents(Number(e.after.priceCents))})` : '';
            return (
              <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 py-2.5">
                <span className="text-ink">
                  {describeAudit(e.action)}
                  {name ? `: ${name}` : e.entity === 'order' && e.entityId ? `: #${e.entityId}` : ''}
                  {price}
                </span>
                <span className="text-xs text-ink-soft">
                  {e.userName ?? 'System'} · {shortDateTime(e.createdAt, timeZone)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

export default function DashboardPage() {
  const info = useRestaurantInfo();
  const timeZone = info?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [preset, setPreset] = useState<RangePreset>('today');
  const [custom, setCustom] = useState(() => presetRange('7d', timeZone));
  const range = useMemo(() => (preset === 'custom' ? custom : presetRange(preset, timeZone)), [preset, custom, timeZone]);
  const stats = useAsync(() => adminApi.stats(range.from, range.to), [range.from, range.to]);
  const [dishSort, setDishSort] = useState<'quantity' | 'revenue'>('quantity');
  useSocketEvent(SOCKET_EVENTS.ORDER_STATUS, () => void stats.reload());

  const s = stats.data;
  const dishes = s ? [...s.topDishes].sort((a, b) => (dishSort === 'quantity' ? b.quantity - a.quantity : b.revenueCents - a.revenueCents)).slice(0, 10) : [];
  const methodTotal = s ? s.paymentMethods.reduce((n, m) => n + m.count, 0) : 0;

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={s ? `${s.from === s.to ? s.from : `${s.from} to ${s.to}`} · ${s.timeZone.replace('_', ' ')} time` : 'Sales and orders at a glance.'}
        actions={
          <RangePicker
            preset={preset}
            from={custom.from}
            to={custom.to}
            onChange={(p, from, to) => {
              setPreset(p);
              if (p === 'custom' && from && to) setCustom({ from, to });
            }}
          />
        }
      />
      {stats.error && <ErrorBanner message={stats.error} onRetry={() => void stats.reload()} />}
      <div className="space-y-6">
        {s ? <Kpis stats={s} /> : stats.loading && <LoadingRows label="Loading numbers" />}

        {s && (
          <div className="grid gap-6 xl:grid-cols-2">
            <Panel title={s.bucket === 'hour' ? 'Sales by hour' : 'Sales by day'} className="xl:col-span-2">
              <div className="p-4">
                <ColumnChart
                  title={s.bucket === 'hour' ? 'Sales by hour' : 'Sales by day'}
                  formatAxis={shortMoney}
                  data={s.sales.map((p) => ({ label: p.label, value: p.salesCents, detail: `${formatCents(p.salesCents)} · ${p.orders} ${p.orders === 1 ? 'order' : 'orders'}` }))}
                />
              </div>
            </Panel>
            <Panel title="Orders by status (live)">
              <div className="p-4">
                <BarList
                  title="Orders by status right now"
                  emptyText="No orders in progress."
                  valueHeader="Orders"
                  items={(['PENDING_PAYMENT', 'CONFIRMED', 'PREPARING', 'READY'] as const).map((st) => ({ key: STATUS_LABEL[st], label: STATUS_LABEL[st], value: s.liveByStatus[st] ?? 0, valueLabel: String(s.liveByStatus[st] ?? 0) }))}
                />
              </div>
            </Panel>
            <Panel title="Payment methods">
              <div className="p-4">
                <BarList
                  title="Payment methods"
                  emptyText="No payments in this period."
                  valueHeader="Payments"
                  items={s.paymentMethods.map((m) => ({
                    key: PAYMENT_METHOD_LABEL[m.method],
                    label: PAYMENT_METHOD_LABEL[m.method],
                    value: m.count,
                    valueLabel: `${m.count} · ${Math.round((m.count / Math.max(1, methodTotal)) * 100)}%`,
                    detail: `${m.count} payments · ${formatCents(m.amountCents)}`,
                  }))}
                />
              </div>
            </Panel>
            <Panel
              title="Best-selling dishes"
              className="xl:col-span-2"
              actions={
                <div role="group" aria-label="Rank dishes by" className="inline-flex rounded border border-border-strong p-0.5">
                  {(['quantity', 'revenue'] as const).map((k) => (
                    <button key={k} type="button" aria-pressed={dishSort === k} onClick={() => setDishSort(k)} className={cn('min-h-[36px] rounded px-3 text-sm font-medium', dishSort === k ? 'bg-ink text-white' : 'text-ink hover:bg-fill')}>
                      {k === 'quantity' ? 'Quantity' : 'Revenue'}
                    </button>
                  ))}
                </div>
              }
            >
              <div className="p-4">
                <BarList
                  title={`Top 10 dishes by ${dishSort}`}
                  emptyText="No dishes sold in this period."
                  valueHeader={dishSort === 'quantity' ? 'Sold' : 'Revenue'}
                  items={dishes.map((d) => ({
                    key: d.name,
                    label: d.name,
                    value: dishSort === 'quantity' ? d.quantity : d.revenueCents,
                    valueLabel: dishSort === 'quantity' ? `${d.quantity} sold` : formatCents(d.revenueCents),
                    detail: `${d.quantity} sold · ${formatCents(d.revenueCents)}`,
                  }))}
                />
              </div>
            </Panel>
          </div>
        )}

        <PilotHealthCard />

        <div className="grid gap-6 xl:grid-cols-2">
          <Attention />
          <LatestChanges timeZone={timeZone} />
        </div>

        <section aria-labelledby="today-heading">
          <h2 id="today-heading" className="mb-3 text-lg font-semibold text-ink">
            Today at a glance
          </h2>
          <TodayOverview />
        </section>
      </div>
    </>
  );
}
