/** /admin/messages: contact form messages (contact_messages) with "Mark as handled". */
import { Check, Phone, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button } from '@/components/ui';
import { shortDateTime } from '../adminText';
import { EmptyState, ErrorBanner, errorMessage, FilterSelect, LoadingRows, PageHeader, Pagination, Panel, useAsync } from '../components/AdminUi';
import { adminApi } from '../services/adminApi';

type Status = 'new' | 'handled' | 'all';

export default function MessagesPage() {
  const [status, setStatus] = useState<Status>('new');
  const [page, setPage] = useState(1);
  const list = useAsync(() => adminApi.messages({ status, page, pageSize: 20 }), [status, page]);
  const [error, setError] = useState<string | null>(null);
  const rows = list.data?.rows ?? [];

  async function toggle(id: string, handled: boolean) {
    setError(null);
    try {
      await adminApi.setMessageHandled(id, handled);
      void list.reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <>
      <PageHeader title="Messages" description="From the contact form on the website. Reply by phone or WhatsApp, then mark the message as handled." />
      {(list.error || error) && <ErrorBanner message={(list.error || error)!} onRetry={list.error ? () => void list.reload() : undefined} />}
      <Panel>
        <div className="border-b border-border p-3">
          <FilterSelect
            label="Show"
            value={status}
            onChange={(v) => (setStatus(v as Status), setPage(1))}
            options={[
              { value: 'new', label: 'New' },
              { value: 'handled', label: 'Handled' },
              { value: 'all', label: 'All' },
            ]}
          />
        </div>
        {!list.data && list.loading ? (
          <LoadingRows label="Loading messages" />
        ) : rows.length === 0 ? (
          <EmptyState title={status === 'new' ? 'No new messages' : 'No messages'}>{status === 'new' ? 'Everything has been handled.' : undefined}</EmptyState>
        ) : (
          <ul className="divide-y divide-border" data-testid="messages">
            {rows.map((m) => (
              <li key={m.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-4">
                <div className="min-w-0 max-w-2xl">
                  <p className="font-semibold text-ink">
                    {m.type === 'pilot_feedback' && <span className="mr-2 rounded-full bg-orange-100 px-2 py-0.5 text-xs font-semibold text-ink">Pilot feedback</span>}
                    {m.name} <span className="font-normal text-ink-soft">· {shortDateTime(m.createdAt)}</span>
                    {m.orderPublicId && <span className="font-normal text-ink-soft"> · order #{m.orderPublicId}</span>}
                  </p>
                  {m.phone ? (
                    <a href={`tel:${m.phone}`} className="inline-flex min-h-[32px] items-center gap-1 text-sm text-ink underline decoration-border-strong underline-offset-4">
                      <Phone className="h-3.5 w-3.5" aria-hidden="true" /> {m.phone}
                    </a>
                  ) : (
                    <p className="text-sm text-ink-soft">No phone number left</p>
                  )}
                  <p className="mt-1 whitespace-pre-line text-[15px] text-ink">{m.message}</p>
                </div>
                <div className="flex items-center gap-2">
                  {m.handledAt && <Badge variant="success">Handled</Badge>}
                  {m.handledAt ? (
                    <Button variant="ghost" size="compact" leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />} onClick={() => void toggle(m.id, false)}>
                      Reopen
                    </Button>
                  ) : (
                    <Button size="compact" leftIcon={<Check className="h-4 w-4" aria-hidden="true" />} onClick={() => void toggle(m.id, true)}>
                      Mark as handled
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {list.data && <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />}
      </Panel>
    </>
  );
}
