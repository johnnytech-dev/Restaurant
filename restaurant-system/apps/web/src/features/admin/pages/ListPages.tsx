/** Read-only admin lists from the database: orders, payments, customers and staff. */
import { getStatusLabel, OrderStatus, PaymentStatus, SOCKET_EVENTS } from '@studio-cafe/shared';
import { useState } from 'react';
import { Badge } from '@/components/ui';
import { formatCents } from '@/lib/format';
import { useSocketEvent } from '@/lib/socket';
import { EmptyState, ErrorBanner, FilterSelect, LoadingRows, PageHeader, Pagination, Panel, SearchBox, tableStyles, useAsync, useDebounced } from '../components/AdminUi';
import { adminApi } from '../services/adminApi';

const PAGE_SIZE = 20;
const when = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className={tableStyles.table}>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`${tableStyles.th} ${i === head.length - 1 && /total|amount|orders/i.test(h) ? 'text-right' : ''}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function OrdersPage() {
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const term = useDebounced(search.trim());
  const list = useAsync(() => adminApi.orders({ status: (status || undefined) as OrderStatus | undefined, search: term || undefined, page, pageSize: PAGE_SIZE }), [status, term, page]);
  useSocketEvent(SOCKET_EVENTS.ORDER_STATUS, () => void list.reload());
  const rows = list.data?.rows ?? [];

  return (
    <>
      <PageHeader title="Orders" description="Every order, newest first. Status changes from the kitchen appear here live." />
      {list.error && <ErrorBanner message={list.error} onRetry={() => void list.reload()} />}
      <Panel>
        <div className="flex flex-wrap gap-2 border-b border-border p-3">
          <SearchBox value={search} onChange={(v) => (setSearch(v), setPage(1))} placeholder="Search by order number or phone" />
          <FilterSelect label="Status" value={status} onChange={(v) => (setStatus(v), setPage(1))} options={[{ value: '', label: 'All' }, ...Object.values(OrderStatus).map((s) => ({ value: s, label: titleCase(s) }))]} />
        </div>
        {!list.data && list.loading ? (
          <LoadingRows label="Loading orders" />
        ) : rows.length === 0 ? (
          <EmptyState title="No orders found">{term || status ? 'Try another search or status.' : 'Orders appear here as soon as diners place them.'}</EmptyState>
        ) : (
          <Table head={['Order', 'Placed', 'Customer', 'Type', 'Items', 'Status', 'Payment', 'Total']}>
            {rows.map((o) => (
              <tr key={o.id}>
                <td className={`${tableStyles.td} font-semibold`}>#{o.publicId}</td>
                <td className={`${tableStyles.td} whitespace-nowrap text-ink-soft`}>{when.format(new Date(o.createdAt))}</td>
                <td className={tableStyles.td}>
                  {o.customerName || 'Guest'}
                  <span className="block text-xs text-ink-soft">{o.contactPhone}</span>
                </td>
                <td className={tableStyles.td}>{o.fulfillmentType === 'DINE_IN' ? `Dine-in${o.tableNumber ? ` · T${o.tableNumber}` : ''}` : titleCase(o.fulfillmentType)}</td>
                <td className={`${tableStyles.td} tabular-nums`}>{o.itemCount}</td>
                <td className={tableStyles.td}>
                  <Badge variant={o.status === 'CANCELLED' ? 'neutral' : o.status === 'COMPLETED' ? 'ink' : 'orange'}>{getStatusLabel(o.status, o.fulfillmentType)}</Badge>
                </td>
                <td className={`${tableStyles.td} text-ink-soft`}>{o.paymentStatus ? `${titleCase(o.paymentProvider ?? '')} · ${titleCase(o.paymentStatus)}` : 'Not paid'}</td>
                <td className={`${tableStyles.td} whitespace-nowrap text-right tabular-nums`}>{formatCents(o.totalCents)}</td>
              </tr>
            ))}
          </Table>
        )}
        {list.data && <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />}
      </Panel>
    </>
  );
}

export function PaymentsPage() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const list = useAsync(() => adminApi.payments({ status: (status || undefined) as PaymentStatus | undefined, page, pageSize: PAGE_SIZE }), [status, page]);
  const rows = list.data?.rows ?? [];
  return (
    <>
      <PageHeader title="Payments" description="Every payment attempt. Card numbers are never stored, and mobile numbers are masked." />
      {list.error && <ErrorBanner message={list.error} onRetry={() => void list.reload()} />}
      <Panel>
        <div className="flex flex-wrap gap-2 border-b border-border p-3">
          <FilterSelect label="Status" value={status} onChange={(v) => (setStatus(v), setPage(1))} options={[{ value: '', label: 'All' }, ...Object.values(PaymentStatus).map((s) => ({ value: s, label: titleCase(s) }))]} />
        </div>
        {!list.data && list.loading ? (
          <LoadingRows label="Loading payments" />
        ) : rows.length === 0 ? (
          <EmptyState title="No payments yet">Payments appear here when diners pay for an order.</EmptyState>
        ) : (
          <Table head={['Created', 'Order', 'Method', 'Status', 'Reference', 'Amount']}>
            {rows.map((p) => (
              <tr key={p.id}>
                <td className={`${tableStyles.td} whitespace-nowrap text-ink-soft`}>{when.format(new Date(p.createdAt))}</td>
                <td className={`${tableStyles.td} font-semibold`}>#{p.orderPublicId}</td>
                <td className={tableStyles.td}>
                  {titleCase(p.provider)}
                  <span className="block text-xs text-ink-soft">
                    {p.cardLast4 ? `${p.cardBrand ?? 'Card'} •••• ${p.cardLast4}` : p.mobileNumberMasked ? `${p.mobileProvider} ${p.mobileNumberMasked}` : ''}
                  </span>
                </td>
                <td className={tableStyles.td}>
                  <Badge variant={p.status === 'PAID' ? 'ink' : p.status === 'FAILED' ? 'neutral' : 'orange'}>{titleCase(p.status)}</Badge>
                </td>
                <td className={`${tableStyles.td} font-mono text-xs text-ink-soft`}>{p.transactionRef ?? '—'}</td>
                <td className={`${tableStyles.td} whitespace-nowrap text-right tabular-nums`}>{formatCents(p.amountCents)}</td>
              </tr>
            ))}
          </Table>
        )}
        {list.data && <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />}
      </Panel>
    </>
  );
}

export function CustomersPage() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const term = useDebounced(search.trim());
  const list = useAsync(() => adminApi.customers({ search: term || undefined, page, pageSize: PAGE_SIZE }), [term, page]);
  const rows = list.data?.rows ?? [];
  return (
    <>
      <PageHeader title="Customers" description="Diners with an account. Guests who order without signing in are not listed." />
      {list.error && <ErrorBanner message={list.error} onRetry={() => void list.reload()} />}
      <Panel>
        <div className="border-b border-border p-3">
          <SearchBox value={search} onChange={(v) => (setSearch(v), setPage(1))} placeholder="Search by name, phone or email" />
        </div>
        {!list.data && list.loading ? (
          <LoadingRows label="Loading customers" />
        ) : rows.length === 0 ? (
          <EmptyState title={term ? 'No customers match' : 'No customers yet'}>{term ? 'Try another search.' : 'Customers appear here after they sign in with their phone.'}</EmptyState>
        ) : (
          <Table head={['Name', 'Phone', 'Email', 'Joined', 'Status', 'Orders']}>
            {rows.map((u) => (
              <tr key={u.id}>
                <td className={`${tableStyles.td} font-semibold`}>{u.fullName || '—'}</td>
                <td className={tableStyles.td}>{u.phone ?? '—'}</td>
                <td className={`${tableStyles.td} text-ink-soft`}>{u.email ?? '—'}</td>
                <td className={`${tableStyles.td} whitespace-nowrap text-ink-soft`}>{day.format(new Date(u.createdAt))}</td>
                <td className={tableStyles.td}>{u.isActive ? <Badge variant="orange">Active</Badge> : <Badge>Disabled</Badge>}</td>
                <td className={`${tableStyles.td} text-right tabular-nums`}>{u.orderCount}</td>
              </tr>
            ))}
          </Table>
        )}
        {list.data && <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />}
      </Panel>
    </>
  );
}

export function StaffPage() {
  const list = useAsync(() => adminApi.staff(), []);
  const rows = list.data ?? [];
  return (
    <>
      <PageHeader title="Staff Management" description="Kitchen, rider and admin accounts. Staff sign in with their email and password." />
      {list.error && <ErrorBanner message={list.error} onRetry={() => void list.reload()} />}
      <Panel>
        {!list.data && list.loading ? (
          <LoadingRows label="Loading staff" />
        ) : rows.length === 0 ? (
          <EmptyState title="No staff accounts" />
        ) : (
          <Table head={['Name', 'Role', 'Email', 'Phone', 'Since', 'Status']}>
            {rows.map((u) => (
              <tr key={u.id}>
                <td className={`${tableStyles.td} font-semibold`}>{u.fullName || '—'}</td>
                <td className={tableStyles.td}>
                  <Badge variant={u.role === 'ADMIN' ? 'ink' : 'orange'}>{titleCase(u.role)}</Badge>
                </td>
                <td className={tableStyles.td}>{u.email ?? '—'}</td>
                <td className={`${tableStyles.td} text-ink-soft`}>{u.phone ?? '—'}</td>
                <td className={`${tableStyles.td} whitespace-nowrap text-ink-soft`}>{day.format(new Date(u.createdAt))}</td>
                <td className={tableStyles.td}>{u.isActive ? 'Active' : 'Disabled'}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </>
  );
}
