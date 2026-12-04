import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';

import { t } from '@/i18n';
const STEPS = ['Details', 'Payment'] as const;

/** Slim two-step progress for Checkout (1) and Payment (2). The current step is orange. */
export function CheckoutProgress({ step }: { step: 1 | 2 }) {
  return (
    <nav aria-label={t('checkoutProgress.checkoutProgress')} className="mb-6">
      <ol className="flex items-center gap-3" aria-hidden="true">
        {STEPS.map((label, index) => {
          const n = index + 1;
          const done = n < step;
          const current = n === step;
          return (
            <li key={label} className="flex flex-1 items-center gap-3">
              <span
                className={cn(
                  'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums transition-colors duration-base ease-brand',
                  done && 'bg-orange-500 text-ink',
                  current && 'bg-orange-500 text-ink ring-4 ring-orange-100',
                  !done && !current && 'border border-border-strong bg-white text-ink-muted',
                )}
              >
                {done ? <Check className="h-3.5 w-3.5" strokeWidth={2.75} /> : n}
              </span>
              <span className={cn('text-small', current ? 'font-semibold text-ink' : done ? 'text-ink-soft' : 'text-ink-muted')}>{label}</span>
              {n < STEPS.length && (
                <span className="h-0.5 flex-1 overflow-hidden rounded-full bg-border">
                  <span className={cn('block h-full bg-orange-500 transition-[width] duration-slow ease-brand', done ? 'w-full' : 'w-1/3')} />
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-xs text-ink-muted">
        <span>{`Step ${step} of ${STEPS.length}`}</span> · {STEPS[step - 1]}
      </p>
    </nav>
  );
}
