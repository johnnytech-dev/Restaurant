/**
 * Kitchen tickets for 80 mm thermal printers, using the browser's print dialog and a print stylesheet
 * (no drivers). On screen nothing shows; when printing, only the tickets do, one per page, 72 mm wide.
 */
import { formatOrderNumber, type KitchenOrder } from '@studio-cafe/shared';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatClock24 } from '@/lib/format';

const STYLE = `
.kitchen-print { display: none; }
@media print {
  @page { size: 80mm auto; margin: 3mm 4mm; }
  body.printing-tickets > *:not(.kitchen-print) { display: none !important; }
  body.printing-tickets .kitchen-print { display: block; }
  .kitchen-ticket { width: 72mm; color: #000; background: #fff; font: 12pt/1.35 ui-monospace, Menlo, Consolas, monospace; break-after: page; page-break-after: always; }
  .kitchen-ticket:last-child { break-after: auto; page-break-after: auto; }
}
`;

function fulfillment(order: KitchenOrder): string {
  if (order.fulfillmentType === 'DINE_IN') return order.tableNumber ? `DINE-IN  TABLE ${String(order.tableNumber).padStart(2, '0')}` : 'DINE-IN';
  return order.fulfillmentType === 'PICKUP' ? 'PICKUP' : `DELIVERY${order.deliveryCity ? `  ${order.deliveryCity.toUpperCase()}` : ''}`;
}

export function Ticket({ order, timeZone, printedAt }: { order: KitchenOrder; timeZone?: string; printedAt: Date }) {
  return (
    <article className="kitchen-ticket" data-testid="kitchen-ticket" aria-label={`Ticket ${formatOrderNumber(order.publicId)}`}>
      <p style={{ fontSize: '20pt', fontWeight: 700, margin: 0 }}>{formatOrderNumber(order.publicId)}</p>
      <p style={{ fontSize: '13pt', fontWeight: 700, margin: '1mm 0 0' }}>{fulfillment(order)}</p>
      {order.payAtCounter && <p style={{ margin: '1mm 0 0' }}>{order.fulfillmentType === 'DELIVERY' ? 'CASH ON DELIVERY' : 'PAY AT COUNTER'}</p>}
      <p style={{ margin: '1mm 0 0' }}>Confirmed {order.confirmedAt ? formatClock24(order.confirmedAt, timeZone).slice(0, 5) : '--:--'}</p>
      <hr style={{ border: 0, borderTop: '1px dashed #000', margin: '2mm 0' }} />
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {order.items.map((item) => (
          <li key={item.id} style={{ margin: '0 0 2mm' }}>
            <span style={{ fontSize: '14pt', fontWeight: 700 }}>
              {item.quantity} x {item.name}
            </span>
            {item.optionName && <div>  {item.optionName}</div>}
            {item.notes && <div style={{ fontWeight: 700 }}>  NOTE: {item.notes}</div>}
            {item.stationLabel && <div>  [{item.stationLabel}]</div>}
          </li>
        ))}
      </ul>
      <hr style={{ border: 0, borderTop: '1px dashed #000', margin: '2mm 0' }} />
      <p style={{ margin: 0 }}>Printed {formatClock24(printedAt, timeZone).slice(0, 5)}</p>
    </article>
  );
}

/** Returns print(orders) and the element to render (a portal with the tickets, shown only in print). */
export function useTicketPrinter(timeZone?: string) {
  const [orders, setOrders] = useState<KitchenOrder[] | null>(null);
  const [printedAt, setPrintedAt] = useState(() => new Date());

  useEffect(() => {
    if (!orders?.length) return;
    document.body.classList.add('printing-tickets');
    const done = () => {
      document.body.classList.remove('printing-tickets');
      setOrders(null);
    };
    window.addEventListener('afterprint', done, { once: true });
    // Let React paint the tickets before the dialog opens.
    const id = window.setTimeout(() => window.print(), 50);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('afterprint', done);
    };
  }, [orders]);

  const print = useCallback((next: KitchenOrder[]) => {
    if (!next.length) return;
    setPrintedAt(new Date());
    setOrders(next);
  }, []);

  const element = createPortal(
    <div className="kitchen-print" aria-hidden={orders ? undefined : true}>
      <style>{STYLE}</style>
      {orders?.map((o) => <Ticket key={o.id} order={o} timeZone={timeZone} printedAt={printedAt} />)}
    </div>,
    document.body,
  );
  return { print, element, printing: Boolean(orders) };
}
