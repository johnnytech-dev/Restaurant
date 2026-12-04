/**
 * Empty and error states: a simple line illustration in orange and warm greys, a short title,
 * one helpful sentence and at most one button. Illustrations are decorative (aria-hidden).
 */
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type EmptyStateVariant = 'cart' | 'orders' | 'search' | 'offline' | 'notFound' | 'forbidden' | 'soldOut' | 'closed';

const stroke = { fill: 'none', strokeWidth: 1.75, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const ACCENT = 'var(--color-orange-600)';
const LINE = 'var(--color-border-strong)';
const INK = 'var(--color-ink-muted)';

/** Each drawing sits on a soft orange-50 disc, 96px wide. */
const ART: Record<EmptyStateVariant, ReactNode> = {
  cart: (
    <>
      <path d="M30 40h36l-4 30a4 4 0 0 1-4 3.5H38a4 4 0 0 1-4-3.5z" stroke={INK} {...stroke} />
      <path d="M40 40v-4a8 8 0 0 1 16 0v4" stroke={ACCENT} {...stroke} />
      <path d="M41 55h14" stroke={LINE} {...stroke} />
    </>
  ),
  orders: (
    <>
      <rect x="32" y="26" width="32" height="44" rx="4" stroke={INK} {...stroke} />
      <path d="M39 38h18M39 46h18M39 54h10" stroke={LINE} {...stroke} />
      <circle cx="60" cy="64" r="8" fill="var(--color-orange-50)" stroke={ACCENT} strokeWidth={1.75} />
      <path d="M57 64l2 2 4-4" stroke={ACCENT} {...stroke} />
    </>
  ),
  search: (
    <>
      <circle cx="44" cy="44" r="14" stroke={INK} {...stroke} />
      <path d="M54 54l12 12" stroke={ACCENT} {...stroke} />
      <path d="M39 44h10" stroke={LINE} {...stroke} />
    </>
  ),
  offline: (
    <>
      <path d="M26 44a32 32 0 0 1 44 0M33 51a22 22 0 0 1 30 0M40 58a12 12 0 0 1 16 0" stroke={INK} {...stroke} />
      <circle cx="48" cy="66" r="2.5" fill={INK} />
      <path d="M30 30l36 40" stroke={ACCENT} {...stroke} />
    </>
  ),
  notFound: (
    <>
      <path d="M28 66c4-18 36-18 40 0" stroke={INK} {...stroke} />
      <path d="M26 66h44" stroke={LINE} {...stroke} />
      <circle cx="48" cy="40" r="10" stroke={ACCENT} {...stroke} />
      <path d="M45 37.5a3 3 0 1 1 3 4v2M48 47v.5" stroke={ACCENT} {...stroke} />
    </>
  ),
  forbidden: (
    <>
      <rect x="34" y="44" width="28" height="22" rx="4" stroke={INK} {...stroke} />
      <path d="M40 44v-6a8 8 0 0 1 16 0v6" stroke={ACCENT} {...stroke} />
      <path d="M48 52v6" stroke={LINE} {...stroke} />
    </>
  ),
  soldOut: (
    <>
      <path d="M26 58h44" stroke={INK} {...stroke} />
      <path d="M30 58a18 18 0 0 1 36 0" stroke={INK} {...stroke} />
      <path d="M48 36v4" stroke={LINE} {...stroke} />
      <path d="M34 66l28-28" stroke={ACCENT} {...stroke} />
    </>
  ),
  closed: (
    <>
      <circle cx="48" cy="48" r="18" stroke={INK} {...stroke} />
      <path d="M48 38v10l6 4" stroke={ACCENT} {...stroke} />
    </>
  ),
};

export function EmptyIllustration({ variant, className }: { variant: EmptyStateVariant; className?: string }) {
  return (
    <svg viewBox="0 0 96 96" width="96" height="96" aria-hidden="true" className={className}>
      <circle cx="48" cy="48" r="44" fill="var(--color-orange-50)" />
      {ART[variant]}
    </svg>
  );
}

interface EmptyStateProps {
  variant: EmptyStateVariant;
  title: string;
  /** One helpful sentence. */
  children?: ReactNode;
  /** One button or link. */
  action?: ReactNode;
  className?: string;
}

/** Nothing to show yet (empty bag, no orders, no search results, sold out, closed). */
export function EmptyState({ variant, title, children, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-12 text-center', className)}>
      <EmptyIllustration variant={variant} />
      <h2 className="mt-4 text-h3 font-semibold text-ink">{title}</h2>
      {children && <p className="mt-1.5 max-w-sm text-body text-ink-soft">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/** Something went wrong (offline, 404, 403). Announced to screen readers. */
export function ErrorState(props: EmptyStateProps) {
  return (
    <div role="alert">
      <EmptyState {...props} />
    </div>
  );
}
