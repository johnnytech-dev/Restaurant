import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

/**
 * Warm grey placeholder with a slow shimmer. Give it the shape of the real content
 * (e.g. className="h-24 w-24 rounded-card"). Under reduced motion it stays still.
 */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-skeleton rounded-input bg-[length:200%_100%] bg-[linear-gradient(90deg,theme(colors.fill)_0%,theme(colors.surface)_50%,theme(colors.fill)_100%)]',
        className,
      )}
      {...props}
    />
  );
}

/** A dish card in loading state: photo, two text lines and a price, laid out like the real card. */
export function SkeletonCard({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn('flex gap-4 rounded-card border border-border bg-white p-4 shadow-sm', className)}>
      <Skeleton className="h-24 w-24 shrink-0 rounded-card" />
      <div className="flex flex-1 flex-col gap-2 py-1">
        <Skeleton className="h-4 w-3/5" />
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-4/5" />
        <Skeleton className="mt-auto h-4 w-16" />
      </div>
    </div>
  );
}
