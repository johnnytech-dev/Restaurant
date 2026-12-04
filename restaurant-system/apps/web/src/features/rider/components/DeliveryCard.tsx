/** One delivery: order number, address with notes, tap-to-call phone, items, cash to collect, "Mark delivered". */
import { formatOrderNumber, type RiderOrder } from '@studio-cafe/shared';
import { Banknote, CheckCircle2, MapPin, Phone } from 'lucide-react';
import { Button } from '@/components/ui';
import { formatCents, formatTime } from '@/lib/format';

export function DeliveryCard({ order, timeZone, busy, onDelivered }: { order: RiderOrder; timeZone?: string; busy?: boolean; onDelivered: () => void }) {
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${order.address.line1}, ${order.address.city}`)}`;
  return (
    <article className="rounded-card border border-border bg-white p-4 shadow-sm" aria-label={`Delivery ${formatOrderNumber(order.publicId)}`} data-testid="delivery-card">
      <header className="flex items-baseline justify-between gap-3">
        <p className="text-xl font-semibold tabular-nums text-ink">{formatOrderNumber(order.publicId)}</p>
        {order.readyAt && <p className="text-small text-ink-soft">Ready {formatTime(order.readyAt, timeZone)}</p>}
      </header>
      <a href={maps} target="_blank" rel="noopener noreferrer" className="mt-3 flex items-start gap-2 text-body text-ink underline decoration-border-strong underline-offset-4">
        <MapPin className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          {order.address.line1}
          {order.address.line2 ? `, ${order.address.line2}` : ''}, {order.address.city}
          <span className="sr-only"> (opens map)</span>
        </span>
      </a>
      {order.address.notes && <p className="mt-1 pl-6 text-small font-semibold text-ink">Note: {order.address.notes}</p>}
      <a href={`tel:${order.contactPhone}`} className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-button border border-border-strong px-4 text-body font-semibold text-ink">
        <Phone className="h-4 w-4" aria-hidden="true" /> Call {order.customerName ?? 'customer'} · {order.contactPhone}
      </a>
      <ul className="mt-3 space-y-1 border-t border-border pt-3 text-small text-ink">
        {order.items.map((i, n) => (
          <li key={n}>
            {i.quantity} × {i.name}
            {i.optionName ? <span className="text-ink-soft"> · {i.optionName}</span> : null}
            {i.notes && <span className="block font-semibold">Note: {i.notes}</span>}
          </li>
        ))}
      </ul>
      <p className="mt-3 flex items-center gap-2 text-body font-semibold text-ink">
        <Banknote className="h-4 w-4" aria-hidden="true" />
        {order.collectCents ? `Collect ${formatCents(order.collectCents)} in cash` : `Paid · ${formatCents(order.totalCents)}`}
      </p>
      <Button size="lg" fullWidth className="mt-4" loading={busy} leftIcon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />} onClick={onDelivered}>
        Mark delivered
      </Button>
    </article>
  );
}
