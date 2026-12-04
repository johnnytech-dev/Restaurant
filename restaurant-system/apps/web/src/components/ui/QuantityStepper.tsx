import { Minus, Plus, Trash2 } from 'lucide-react';
import { cn } from '@/lib/cn';

interface QuantityStepperProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  /** Used in the button labels, e.g. "Decrease Cold Brew Tonic". */
  itemName?: string;
  /** At the minimum, show a trash button that calls this instead of a disabled minus. */
  onRemove?: () => void;
  disabled?: boolean;
  size?: 'md' | 'lg';
  className?: string;
}

// 44px hit area (48px for lg) around a 36px circle that carries the hover and press styles.
const buttonClass =
  'group flex items-center justify-center text-ink disabled:cursor-not-allowed disabled:text-disabled';
const circleClass =
  'flex h-9 w-9 items-center justify-center rounded-full transition-[background-color,transform] duration-fast ease-brand [@media(hover:hover)]:group-hover:group-enabled:bg-fill group-active:group-enabled:scale-95 group-active:group-enabled:bg-border';

/** Pill-shaped − 2 + control: 36px circular buttons inside 44px tap targets, tabular number. */
export function QuantityStepper({
  value,
  onChange,
  min = 1,
  max = 20,
  itemName,
  onRemove,
  disabled = false,
  size = 'md',
  className,
}: QuantityStepperProps) {
  const target = size === 'lg' ? 'h-12 w-12' : 'h-11 w-11';
  const suffix = itemName ? ` ${itemName}` : '';
  const showRemove = onRemove && value <= min;

  return (
    <div
      role="group"
      aria-label={`Quantity${suffix}`}
      className={cn('inline-flex items-center rounded-full border border-border-strong bg-white', className)}
    >
      {showRemove ? (
        <button type="button" className={cn(buttonClass, target)} onClick={onRemove} disabled={disabled} aria-label={`Remove${suffix}`}>
          <span className={circleClass}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </span>
        </button>
      ) : (
        <button
          type="button"
          className={cn(buttonClass, target)}
          onClick={() => onChange(value - 1)}
          disabled={disabled || value <= min}
          aria-label={`Decrease quantity${suffix}`}
        >
          <span className={circleClass}>
            <Minus className="h-4 w-4" aria-hidden="true" />
          </span>
        </button>
      )}
      <output aria-live="polite" className="min-w-[2ch] px-0.5 text-center text-base font-semibold tabular-nums">
        {value}
      </output>
      <button
        type="button"
        className={cn(buttonClass, target)}
        onClick={() => onChange(value + 1)}
        disabled={disabled || value >= max}
        aria-label={`Increase quantity${suffix}`}
      >
        <span className={circleClass}>
          <Plus className="h-4 w-4" aria-hidden="true" />
        </span>
      </button>
    </div>
  );
}
