import { cn } from '@/lib/cn';

interface SoldOutToggleProps {
  name: string;
  isAvailable: boolean;
  busy?: boolean;
  onChange: (isAvailable: boolean) => void;
}

/** A large switch per dish (56px row): on = available, off = sold out for every diner. */
export function SoldOutToggle({ name, isAvailable, busy, onChange }: SoldOutToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isAvailable}
      aria-label={`${name} available`}
      disabled={busy}
      onClick={() => onChange(!isAvailable)}
      className="flex min-h-[56px] w-full items-center justify-between gap-3 rounded-input px-3 py-2 text-left transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:bg-k-surface disabled:cursor-wait disabled:opacity-70"
    >
      <span className={cn('text-[17px] font-medium', isAvailable ? 'text-k-text' : 'text-k-soft')}>{name}</span>
      <span className="flex shrink-0 items-center gap-3">
        <span className={cn('text-small font-semibold', isAvailable ? 'text-k-text' : 'text-k-soft')}>{isAvailable ? 'Available' : 'Sold out'}</span>
        <span
          aria-hidden="true"
          className={cn('relative h-8 w-14 rounded-full transition-colors duration-fast ease-brand', isAvailable ? 'bg-orange-500' : 'bg-k-border')}
        >
          <span
            className={cn(
              'absolute top-1 h-6 w-6 rounded-full shadow-sm transition-transform duration-fast ease-brand',
              isAvailable ? 'translate-x-7 bg-ink' : 'translate-x-1 bg-white',
            )}
          />
        </span>
      </span>
    </button>
  );
}
