import { MAX_LINE_QUANTITY, type CartLine } from '@studio-cafe/shared';
import { Badge, QuantityStepper } from '@/components/ui';
import { DishThumb } from '@/features/menu/components/DishThumb';
import { cn } from '@/lib/cn';
import { formatCents } from '@/lib/format';
import { isPendingLine } from '../cart.store';

import { t } from '@/i18n';
interface CartLineItemProps {
  line: CartLine;
  onQuantityChange: (quantity: number) => void;
  onRemove: () => void;
  /** Draws attention to this line (e.g. it sold out during checkout). */
  highlighted?: boolean;
}

/** One bag line as a card: photo, dish, option and note, stepper, Remove, and the line total. */
export function CartLineItem({ line, onQuantityChange, onRemove, highlighted }: CartLineItemProps) {
  const pending = isPendingLine(line);
  const unavailable = !line.isAvailable;

  return (
    <div
      className={cn(
        'flex gap-3 rounded-card border bg-white p-3 shadow-sm transition-[border-color,box-shadow] duration-base ease-brand sm:gap-4 sm:p-4',
        highlighted ? 'border-orange-500 shadow-md' : 'border-border',
      )}
    >
      <DishThumb
        name={line.name}
        imageUrl={line.imageUrl}
        category={line.category}
        sizes="64px"
        className={cn('h-16 w-16 shrink-0 rounded-input', unavailable && 'opacity-60 grayscale')}
        iconClassName="h-6 w-6"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p className={cn('text-[15px] font-semibold leading-snug', unavailable ? 'text-ink-soft' : 'text-ink')}>{line.name}</p>
          <p className={cn('shrink-0 text-[15px] font-semibold tabular-nums', unavailable ? 'text-ink-muted' : 'text-ink')}>
            {unavailable ? <span className="sr-only">{t('cartLineItem.notCharged')}</span> : null}
            {formatCents(line.lineTotalCents)}
          </p>
        </div>
        {line.portionOptionName && <p className="mt-0.5 text-small text-ink-soft">{line.portionOptionName}</p>}
        {line.notes && (
          <p className="mt-0.5 line-clamp-2 text-small italic text-ink-soft">
            <span className="sr-only">{t('cartLineItem.note')}</span>“{line.notes}”
          </p>
        )}
        {line.quantity > 1 && !unavailable && <p className="mt-0.5 text-xs tabular-nums text-ink-muted">{formatCents(line.unitPriceCents)}{t('cartLineItem.each')}</p>}

        <div className="mt-3 flex items-center justify-between gap-2">
          {unavailable ? (
            <span className="flex items-center gap-2 text-small text-ink-soft">
              <Badge variant="soldOut" />{t('cartLineItem.noLongerAvailable')}</span>
          ) : (
            <QuantityStepper value={line.quantity} onChange={onQuantityChange} min={1} max={MAX_LINE_QUANTITY} itemName={line.name} disabled={pending} />
          )}
          <button
            type="button"
            onClick={onRemove}
            disabled={pending}
            className="inline-flex min-h-[44px] items-center rounded-input px-3 text-small font-semibold text-ink-soft transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:bg-fill [@media(hover:hover)]:hover:text-ink disabled:cursor-not-allowed disabled:text-disabled"
          >
            {t('cartLineItem.remove')}<span className="sr-only"> {line.name}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
