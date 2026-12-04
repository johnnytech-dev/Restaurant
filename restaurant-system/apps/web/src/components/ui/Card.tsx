import type { HTMLAttributes } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** Selected look: orange-50 background, orange-500 border and a check in the corner. */
  selected?: boolean;
}

/** White surface with a hairline border and soft elevation (menu items, summaries, tickets). */
export function Card({ className, selected = false, children, ...props }: CardProps) {
  return (
    <div
      className={cn(
        'relative rounded-card border bg-white p-4 shadow-sm transition-[background-color,border-color,box-shadow] duration-base ease-brand sm:p-5',
        selected ? 'border-orange-500 bg-orange-50' : 'border-border',
        className,
      )}
      {...props}
    >
      {selected && (
        <span aria-hidden="true" className="absolute right-3 top-3 flex h-6 w-6 animate-pop items-center justify-center rounded-full bg-orange-500 text-ink">
          <Check className="h-3.5 w-3.5 stroke-[2.5]" />
        </span>
      )}
      {children}
    </div>
  );
}
