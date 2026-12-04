import { motion } from 'framer-motion';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  disabled?: boolean;
}

interface SegmentedControlProps<T extends string> {
  name: string;
  legend: string;
  /** Hide the legend visually (it is still read by screen readers). */
  hideLegend?: boolean;
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

/**
 * Equal-width options as a native radio group (arrow keys move between them).
 * A pill track on the warm fill; the selected option is a white pill with soft elevation that slides between options.
 */
export function SegmentedControl<T extends string>({ name, legend, hideLegend, options, value, onChange, className }: SegmentedControlProps<T>) {
  return (
    <fieldset className={className}>
      <legend className={cn('text-small font-medium text-ink', hideLegend && 'sr-only')}>{legend}</legend>
      <div
        className={cn('grid gap-1 rounded-full bg-fill p-1', !hideLegend && 'mt-2')}
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        {options.map(({ value: option, label, icon: Icon, disabled }) => {
          const selected = option === value;
          return (
            <label
              key={option}
              className={cn(
                'relative flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 text-small font-semibold transition-colors duration-fast ease-brand',
                selected ? 'text-ink' : 'text-ink-soft [@media(hover:hover)]:hover:text-ink',
                disabled && 'cursor-not-allowed text-disabled [@media(hover:hover)]:hover:text-disabled',
                'has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink',
              )}
            >
              <input
                type="radio"
                name={name}
                value={option}
                checked={selected}
                disabled={disabled}
                onChange={() => onChange(option)}
                className="sr-only"
              />
              {selected && (
                <motion.span
                  layoutId={`${name}-segment`}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full bg-white shadow-md ring-1 ring-border"
                  transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                />
              )}
              <span className="relative flex items-center gap-1.5">
                {Icon && <Icon className="h-4 w-4" aria-hidden="true" />}
                {label}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
