import { formatOrderNumber, getNextKitchenAction, type KitchenOrder, type OrderStatus } from '@studio-cafe/shared';
import { motion } from 'framer-motion';
import { NotebookPen, Printer } from 'lucide-react';
import { Button } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatTimer } from '@/lib/format';
import { isNewTicket, TIMER_TONE_CLASSES, timerTone } from '../timer';

interface OrderCardProps {
  order: KitchenOrder;
  now: number;
  busy?: boolean;
  /** Fades the card (completed orders kept on screen briefly). */
  faded?: boolean;
  onAdvance: (order: KitchenOrder, to: OrderStatus) => void;
  onRecall: (order: KitchenOrder) => void;
  /** Prints this ticket (80 mm thermal layout). */
  onPrint?: (order: KitchenOrder) => void;
}

/** "Dine-in · T08", "Pickup", "Delivery" */
function fulfillmentTag(order: KitchenOrder): string {
  if (order.fulfillmentType === 'DINE_IN') return order.tableNumber ? `Dine-in · T${order.tableNumber}` : 'Dine-in';
  return order.fulfillmentType === 'PICKUP' ? 'Pickup' : 'Delivery';
}

const chip = 'inline-flex h-7 items-center rounded-full px-3 text-small font-semibold';

/** One kitchen ticket, readable from 1-2 meters. 60px actions for wet hands and gloves. */
export function OrderCard({ order, now, busy, faded, onAdvance, onRecall, onPrint }: OrderCardProps) {
  const action = getNextKitchenAction(order.status, order.fulfillmentType);
  const elapsed = order.confirmedAt ? now - new Date(order.confirmedAt).getTime() : 0;
  const tone = timerTone(elapsed);
  const fresh = isNewTicket(elapsed) && order.status === 'CONFIRMED';
  const label = formatOrderNumber(order.publicId);

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: -16 }}
      animate={{ opacity: faded ? 0.55 : 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: 0.3 } }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      aria-label={`Order ${label}`}
      className="relative overflow-hidden rounded-card border border-k-border bg-k-card p-5 text-k-text shadow-md"
    >
      {/* New-ticket flash: an orange wash that fades out (works on both kitchen themes). */}
      <motion.span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-orange-500"
        initial={{ opacity: 0.85 }}
        animate={{ opacity: 0 }}
        transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
      />
      <header className="relative flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[28px] font-bold leading-none tabular-nums">{label}</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            <span className={cn(chip, 'border border-k-border text-k-text')}>{fulfillmentTag(order)}</span>
            {order.payAtCounter && (
              <span className={cn(chip, 'bg-k-text text-k-bg')}>{order.fulfillmentType === 'DELIVERY' ? 'Cash on delivery' : 'Pay at counter'}</span>
            )}
            {fresh && <span className={cn(chip, 'bg-orange-500 text-ink')}>New</span>}
          </div>
          {onPrint && (
            <button
              type="button"
              onClick={() => onPrint(order)}
              aria-label={`Print ticket ${label}`}
              className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-button border border-k-border px-3 text-base font-semibold text-k-text [@media(hover:hover)]:hover:bg-k-bg"
            >
              <Printer className="h-5 w-5" aria-hidden="true" /> Print ticket
            </button>
          )}
        </div>
        {order.status !== 'COMPLETED' && (
          <span
            data-testid="ticket-timer"
            data-tone={tone}
            className={cn('rounded-button px-3.5 py-2 font-mono text-[26px] font-bold leading-none tabular-nums transition-colors duration-slow ease-brand', TIMER_TONE_CLASSES[tone])}
          >
            <span className="sr-only">Waiting </span>
            {formatTimer(elapsed)}
          </span>
        )}
      </header>

      <ul className="relative mt-4 space-y-3 border-t border-k-border pt-4">
        {order.items.map((item) => (
          <li key={item.id} className="grid grid-cols-[3rem_1fr] items-baseline gap-x-3">
            <span className="text-right text-[20px] font-bold tabular-nums">{item.quantity}x</span>
            <span className="text-[19px] font-semibold leading-snug">
              {item.name}
              {item.stationLabel && <span className="ml-2 align-middle text-xs font-medium text-k-soft">· {item.stationLabel}</span>}
            </span>
            {item.optionName && <span className="col-start-2 text-base text-k-soft">{item.optionName}</span>}
            {item.notes && (
              <span className="col-start-2 mt-1.5 flex items-start gap-2 rounded-input bg-orange-500 px-3 py-2 text-base font-semibold text-ink">
                <NotebookPen className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="sr-only">Note: </span>
                {item.notes}
              </span>
            )}
          </li>
        ))}
      </ul>

      {order.status !== 'COMPLETED' && (
        <div className="relative mt-5 flex gap-2">
          {action && (
            <Button className="min-h-[60px] flex-1 text-lg" loading={busy} onClick={() => onAdvance(order, action.to)}>
              {action.label}
            </Button>
          )}
          {order.status === 'READY' && (
            <Button
              variant="secondary"
              className="min-h-[60px] !border-k-border !bg-transparent !text-k-text !shadow-none"
              disabled={busy}
              onClick={() => onRecall(order)}
              aria-label={`Recall ${label}`}
            >
              Recall
            </Button>
          )}
        </div>
      )}
    </motion.article>
  );
}
