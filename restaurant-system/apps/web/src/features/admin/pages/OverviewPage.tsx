/** /admin: live numbers from the database (GET /api/admin/overview). Nothing here is estimated. */
import { SOCKET_EVENTS } from '@studio-cafe/shared';
import { CheckCircle2, Clock, CreditCard, Layers, ListChecks, ShoppingBag, UtensilsCrossed, XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatCents } from '@/lib/format';
import { paths } from '@/lib/paths';
import { useSocketEvent } from '@/lib/socket';
import { ErrorBanner, LoadingRows, PageHeader, Panel, StatCard, useAsync } from '../components/AdminUi';
import { adminApi } from '../services/adminApi';

/** The original overview page (kept for /admin/reports links and the tests). */
export default function OverviewPage() {
  return <TodayOverview showHeader />;
}

/** Today's orders, revenue and menu counts (GET /admin/overview). Used on the Dashboard too. */
export function TodayOverview({ showHeader = false }: { showHeader?: boolean }) {
  const overview = useAsync(() => adminApi.overview(), []);
  const reload = () => void overview.reload();
  useSocketEvent(SOCKET_EVENTS.MENU_CHANGED, reload);
  useSocketEvent(SOCKET_EVENTS.MENU_AVAILABILITY, reload);
  useSocketEvent(SOCKET_EVENTS.ORDER_STATUS, reload);

  const data = overview.data;
  const icon = (Icon: typeof Clock) => <Icon className="h-5 w-5" aria-hidden="true" strokeWidth={1.75} />;

  return (
    <>
      {showHeader && <PageHeader
        title="Overview"
        description={data ? `Today in ${data.timeZone.replace('_', ' ')}. Updated ${new Date(data.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : 'Today at a glance.'}
      />}
      {overview.error && <ErrorBanner message={overview.error} onRetry={reload} />}
      {!data ? (
        overview.loading && <LoadingRows label="Loading overview" />
      ) : (
        <div className="space-y-8">
          <section aria-labelledby="today-title">
            <h2 id="today-title" className="mb-3 eyebrow">
              Orders today
            </h2>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="Today's orders" value={data.today.orders} icon={icon(ShoppingBag)} hint="Placed and confirmed today" />
              <StatCard label="Today's revenue" value={formatCents(data.today.revenueCents)} icon={icon(CreditCard)} hint="Payments collected today" />
              <StatCard label="Pending orders" value={data.today.inProgress} icon={icon(Clock)} hint={`${data.today.awaitingPayment} more waiting for payment`} tone={data.today.inProgress > 0 ? 'warn' : 'default'} />
              <StatCard label="Completed orders" value={data.today.completed} icon={icon(CheckCircle2)} hint={data.today.cancelled ? `${data.today.cancelled} cancelled today` : 'None cancelled today'} />
            </div>
          </section>

          <section aria-labelledby="menu-title">
            <h2 id="menu-title" className="mb-3 eyebrow">
              Menu
            </h2>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="Total menu items" value={data.menu.totalItems} icon={icon(UtensilsCrossed)} hint={`${data.menu.archivedItems} archived`} />
              <StatCard label="Active menu items" value={data.menu.activeItems} icon={icon(ListChecks)} hint="Shown to diners" />
              <StatCard label="Sold-out items" value={data.menu.soldOutItems} icon={icon(XCircle)} tone={data.menu.soldOutItems > 0 ? 'warn' : 'default'} hint="Visible but can't be ordered" />
              <StatCard label="Total categories" value={data.menu.categories} icon={icon(Layers)} />
            </div>
          </section>

          <Panel title="Quick actions">
            <div className="flex flex-wrap gap-2 p-4">
              {[
                { to: paths.adminMenu, label: 'Manage dishes' },
                { to: paths.adminCategories, label: 'Manage categories' },
                { to: paths.adminOrders, label: 'View orders' },
                { to: paths.kitchen, label: 'Open kitchen display' },
              ].map((l) => (
                <Link key={l.to} to={l.to} className="inline-flex min-h-[44px] items-center rounded border border-border-strong bg-white px-4 text-[15px] font-semibold text-ink hover:bg-orange-100">
                  {l.label}
                </Link>
              ))}
            </div>
          </Panel>
        </div>
      )}
    </>
  );
}
