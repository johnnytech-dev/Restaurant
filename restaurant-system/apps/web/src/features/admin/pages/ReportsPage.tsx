/** /admin/reports: money collected per day (PAID payments) and best-selling dishes, from the database. */
import { useState } from 'react';
import { SegmentedControl } from '@/components/ui';
import { formatCents } from '@/lib/format';
import { EmptyState, ErrorBanner, LoadingRows, PageHeader, Panel, StatCard, tableStyles, useAsync } from '../components/AdminUi';
import { adminApi } from '../services/adminApi';

const RANGES = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
];
const dayLabel = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

export default function ReportsPage() {
  const [days, setDays] = useState('7');
  const report = useAsync(() => adminApi.sales(Number(days)), [days]);
  const data = report.data;
  const max = data ? Math.max(1, ...data.days.map((d) => d.revenueCents)) : 1;

  return (
    <>
      <PageHeader
        title="Reports & Analytics"
        description="Money collected (paid payments) per day, in the restaurant's time zone. Pay-at-counter orders count once they are marked paid."
        actions={<SegmentedControl name="report-range" legend="Report range" hideLegend value={days} onChange={setDays} options={RANGES} />}
      />
      {report.error && <ErrorBanner message={report.error} onRetry={() => void report.reload()} />}
      {!data ? (
        report.loading && <LoadingRows label="Loading report" />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatCard label="Revenue collected" value={formatCents(data.totals.revenueCents)} hint={`Last ${days} days`} />
            <StatCard label="Paid orders" value={data.totals.orders} />
            <StatCard label="Average order" value={formatCents(data.totals.averageOrderCents)} />
          </div>
          <Panel title="Revenue by day">
            {data.totals.orders === 0 ? (
              <EmptyState title="No paid orders in this period" />
            ) : (
              <ul className="space-y-2 p-4">
                {data.days.map((d) => (
                  <li key={d.date} className="grid grid-cols-[110px_1fr_auto] items-center gap-3 text-sm">
                    <span className="text-ink-soft">{dayLabel(d.date)}</span>
                    <span className="h-3 overflow-hidden rounded-full bg-fill" aria-hidden="true">
                      <span className="block h-full rounded-full bg-orange-500" style={{ width: `${Math.round((d.revenueCents / max) * 100)}%` }} />
                    </span>
                    <span className="tabular-nums text-ink">
                      {formatCents(d.revenueCents)} <span className="text-ink-soft">· {d.orders}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Best-selling dishes">
            {data.topItems.length === 0 ? (
              <EmptyState title="No dishes sold in this period" />
            ) : (
              <div className="overflow-x-auto">
                <table className={`${tableStyles.table} !min-w-[480px]`}>
                  <thead>
                    <tr>
                      <th className={tableStyles.th}>Dish</th>
                      <th className={`${tableStyles.th} text-right`}>Sold</th>
                      <th className={`${tableStyles.th} text-right`}>Sales</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.topItems.map((t) => (
                      <tr key={t.name}>
                        <td className={`${tableStyles.td} font-semibold`}>{t.name}</td>
                        <td className={`${tableStyles.td} text-right tabular-nums`}>{t.quantity}</td>
                        <td className={`${tableStyles.td} text-right tabular-nums`}>{formatCents(t.revenueCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      )}
    </>
  );
}
