import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';

export type StepState = 'done' | 'current' | 'upcoming';

export interface StepItem {
  key: string;
  label: string;
  /** Smaller line under the label, e.g. "Ticket received at 1:42 PM". */
  detail?: string | null;
  state: StepState;
}

/**
 * Vertical status stepper. Done steps are filled orange with a check, the current step has a
 * pulsing orange ring, upcoming steps are grey. The connecting line fills orange as steps complete.
 */
export function Stepper({ steps, label }: { steps: StepItem[]; label: string }) {
  return (
    <ol aria-label={label}>
      {steps.map((step, index) => {
        const last = index === steps.length - 1;
        return (
          <li key={step.key} className="relative flex gap-3 pb-6 last:pb-0" aria-current={step.state === 'current' ? 'step' : undefined}>
            {!last && (
              <span aria-hidden="true" className="absolute left-[13px] top-7 h-[calc(100%-28px)] w-0.5 overflow-hidden bg-border">
                <motion.span
                  className="block w-full origin-top bg-orange-600"
                  initial={false}
                  animate={{ height: step.state === 'done' ? '100%' : '0%' }}
                  transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                />
              </span>
            )}
            <span aria-hidden="true" className="relative z-10 flex h-7 w-7 shrink-0 items-center justify-center">
              {step.state === 'current' && (
                <span className="absolute -inset-1 animate-ping rounded-full bg-orange-400/40 motion-reduce:animate-none" />
              )}
              <span
                className={cn(
                  'relative flex h-7 w-7 items-center justify-center rounded-full border transition-colors duration-base ease-brand',
                  step.state === 'done' && 'border-orange-500 bg-orange-500 text-ink',
                  step.state === 'current' && 'border-orange-500 bg-orange-50 text-orange-800',
                  step.state === 'upcoming' && 'border-border-strong bg-white text-ink-muted',
                )}
              >
                {step.state === 'done' ? <Check className="h-4 w-4" strokeWidth={2.75} /> : <span className="h-2 w-2 rounded-full bg-current" />}
              </span>
            </span>
            <div className="min-w-0 pt-0.5">
              <p className={cn('text-[15px] leading-snug', step.state === 'upcoming' ? 'text-ink-muted' : 'text-ink', step.state === 'current' && 'font-semibold')}>
                {step.label}
                <span className="sr-only">{step.state === 'done' ? ' (done)' : step.state === 'current' ? ' (current step)' : ''}</span>
              </p>
              {step.detail && <p className="text-small tabular-nums text-ink-muted">{step.detail}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
