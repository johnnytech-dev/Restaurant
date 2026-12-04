import { Leaf, Sparkles, WheatOff } from 'lucide-react';
import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type BadgeVariant = 'neutral' | 'orange' | 'ink' | 'vegan' | 'gf' | 'soldOut' | 'new' | 'success' | 'warning' | 'danger' | 'info';

const styles: Record<BadgeVariant, string> = {
  neutral: 'border-border bg-white text-ink-soft',
  orange: 'border-orange-200 bg-orange-50 text-orange-800',
  ink: 'border-ink bg-ink text-white',
  vegan: 'border-success/20 bg-success-bg text-success',
  gf: 'border-warning/20 bg-warning-bg text-warning',
  soldOut: 'border-transparent bg-disabled-bg text-ink-soft',
  new: 'border-orange-200 bg-orange-100 text-ink',
  success: 'border-transparent bg-success-bg text-success',
  warning: 'border-transparent bg-warning-bg text-warning',
  danger: 'border-transparent bg-danger-bg text-danger',
  info: 'border-transparent bg-info-bg text-info',
};

const presets: Partial<Record<BadgeVariant, { icon: ReactNode; label: string }>> = {
  vegan: { icon: <Leaf className="h-3 w-3" aria-hidden="true" />, label: 'Vegan' },
  gf: { icon: <WheatOff className="h-3 w-3" aria-hidden="true" />, label: 'Gluten-free' },
  soldOut: { icon: null, label: 'Sold out' },
  new: { icon: <Sparkles className="h-3 w-3" aria-hidden="true" />, label: 'New' },
};

interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  /** Status dot before the text. The dot's color comes from the variant; the text carries the meaning. */
  dot?: boolean;
}

/** 24px pill with 12px text. vegan, gf, soldOut and new bring their own text and icon; others render children. */
export function Badge({ variant = 'neutral', dot = false, className, children, ...props }: BadgeProps) {
  const preset = presets[variant];
  return (
    <span
      className={cn('inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 text-xs font-medium leading-none', styles[variant], className)}
      {...props}
    >
      {dot && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />}
      {preset?.icon}
      {children ?? preset?.label}
    </span>
  );
}

/** Vegan / Gluten-free badges for a dish, in a consistent order. */
export function DietaryBadges({ isVegan, isGlutenFree, className }: { isVegan: boolean; isGlutenFree: boolean; className?: string }) {
  if (!isVegan && !isGlutenFree) return null;
  return (
    <span className={cn('flex flex-wrap gap-1.5', className)}>
      {isVegan && <Badge variant="vegan" />}
      {isGlutenFree && <Badge variant="gf" />}
    </span>
  );
}
