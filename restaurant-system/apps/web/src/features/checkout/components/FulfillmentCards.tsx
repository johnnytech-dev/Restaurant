import type { FulfillmentType } from '@studio-cafe/shared';
import { Bike, Check, ShoppingBag, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface FulfillmentCardOption {
  value: FulfillmentType;
  disabled?: boolean;
  /** One line under the title; replaces the default when given (e.g. "Available until 21:00"). */
  description?: string;
}

const META: Record<FulfillmentType, { label: string; icon: LucideIcon; description: string }> = {
  DINE_IN: { label: 'Dine-in', icon: UtensilsCrossed, description: 'We bring it to your table' },
  PICKUP: { label: 'Pickup', icon: ShoppingBag, description: 'Collect at the counter' },
  DELIVERY: { label: 'Delivery', icon: Bike, description: 'Straight to your door' },
};

/** Dine-in / Pickup / Delivery as three large selectable cards (a native radio group). */
export function FulfillmentCards({
  name,
  legend,
  value,
  onChange,
  options,
}: {
  name: string;
  legend: string;
  value: FulfillmentType;
  onChange: (value: FulfillmentType) => void;
  options: FulfillmentCardOption[];
}) {
  return (
    <fieldset>
      <legend className="sr-only">{legend}</legend>
      <div className="grid gap-2 sm:grid-cols-3 sm:gap-3">
        {options.map(({ value: option, disabled, description }) => {
          const { label, icon: Icon, description: fallback } = META[option];
          const selected = option === value;
          return (
            <label
              key={option}
              className={cn(
                'relative flex cursor-pointer items-center gap-3 rounded-card border bg-white p-4 transition-[background-color,border-color,box-shadow] duration-fast ease-brand sm:flex-col sm:items-start sm:gap-2',
                selected ? 'border-orange-500 bg-orange-50' : 'border-border [@media(hover:hover)]:hover:border-border-strong [@media(hover:hover)]:hover:shadow-sm',
                disabled && 'cursor-not-allowed border-border bg-disabled-bg [@media(hover:hover)]:hover:border-border [@media(hover:hover)]:hover:shadow-none',
                'has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink',
              )}
            >
              <input type="radio" name={name} value={option} checked={selected} disabled={disabled} onChange={() => onChange(option)} className="sr-only" />
              <span
                aria-hidden="true"
                className={cn(
                  'flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors duration-fast ease-brand',
                  selected ? 'bg-orange-500 text-ink' : disabled ? 'bg-fill text-disabled' : 'bg-surface text-ink',
                )}
              >
                <Icon className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn('block text-[15px] font-semibold', disabled ? 'text-ink-soft' : 'text-ink')}>{label}</span>
                <span className="block text-small text-ink-soft">{description ?? fallback}</span>
              </span>
              {selected && (
                <span aria-hidden="true" className="absolute right-3 top-3 flex h-5 w-5 animate-pop items-center justify-center rounded-full bg-orange-500 text-ink">
                  <Check className="h-3 w-3" strokeWidth={3} />
                </span>
              )}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
