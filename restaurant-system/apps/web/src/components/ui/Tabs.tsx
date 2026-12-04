import { motion } from 'framer-motion';
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface TabOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
  /** Small number shown after the label, e.g. items in a category. */
  count?: number;
}

interface TabsProps<T extends string> {
  options: readonly TabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Prefix for the tab and panel element ids. Must be unique on the page. */
  idPrefix: string;
  'aria-label': string;
  /** "segmented": equal-width boxed control. "scroll": horizontally scrolling chips. */
  variant?: 'segmented' | 'scroll';
  className?: string;
}

export const getTabId = (prefix: string, value: string) => `${prefix}-tab-${value}`;
export const getTabPanelId = (prefix: string) => `${prefix}-panel`;

/**
 * Segmented control following the WAI-ARIA tabs pattern: arrow keys, Home and End
 * move between tabs, and only the active tab is in the Tab order.
 * Render the panel yourself with id={getTabPanelId(prefix)} and role="tabpanel".
 */
export function Tabs<T extends string>({
  options,
  value,
  onChange,
  idPrefix,
  variant = 'segmented',
  className,
  ...rest
}: TabsProps<T>) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const scroll = variant === 'scroll';

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const count = options.length;
    const current = options.findIndex((option) => option.value === value);
    let next: number;

    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        next = (current + 1) % count;
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        next = (current - 1 + count) % count;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = count - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    onChange(options[next].value);
    tabRefs.current[next]?.focus();
    tabRefs.current[next]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  return (
    <div
      role="tablist"
      aria-label={rest['aria-label']}
      aria-orientation="horizontal"
      onKeyDown={handleKeyDown}
      className={cn(
        scroll
          ? 'flex gap-2 overflow-x-auto p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
          : 'grid gap-1 rounded-full bg-fill p-1',
        className,
      )}
      style={scroll ? undefined : { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            type="button"
            role="tab"
            id={getTabId(idPrefix, option.value)}
            aria-selected={selected}
            aria-controls={getTabPanelId(idPrefix)}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={cn(
              'relative flex min-h-tap items-center justify-center px-3 text-[15px] font-medium transition-colors duration-fast ease-brand',
              scroll ? 'shrink-0 rounded-full border border-border bg-white px-4' : 'rounded-full',
              selected ? 'text-ink' : 'text-ink-soft [@media(hover:hover)]:hover:text-ink',
            )}
          >
            {selected && (
              <motion.span
                layoutId={`${idPrefix}-indicator`}
                aria-hidden="true"
                className={cn(
                  'absolute',
                  scroll ? '-inset-px rounded-full border border-orange-400 bg-orange-100' : 'inset-0 rounded-full bg-white shadow-md ring-1 ring-border',
                )}
                transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              />
            )}
            <span className="relative flex items-center gap-2 whitespace-nowrap">
              {option.icon}
              {option.label}
              {option.count !== undefined && (
                <span className={cn('text-xs tabular-nums', selected ? 'text-ink-soft' : 'text-ink-muted')}>{option.count}</span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
