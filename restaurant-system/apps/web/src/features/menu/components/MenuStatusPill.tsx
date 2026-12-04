import type { MenuStatus } from '@studio-cafe/shared';
import { Skeleton } from '@/components/ui';
import { cn } from '@/lib/cn';

/** "Open until 22:00" (green dot) or "Opens at 11:00" (grey dot), in the restaurant's local time. */
export function MenuStatusPill({ status, className }: { status: MenuStatus | null; className?: string }) {
  if (!status) return <Skeleton className={cn('h-7 w-36 rounded-full', className)} />;
  const open = status.isOpen;
  return (
    <span
      title={status.label}
      className={cn(
        'inline-flex h-7 items-center gap-2 whitespace-nowrap rounded-full px-3 text-xs font-medium',
        open ? 'bg-success-bg text-success' : 'bg-fill text-ink-soft',
        className,
      )}
    >
      <span aria-hidden="true" className={cn('h-2 w-2 rounded-full', open ? 'bg-success' : 'bg-ink-muted')} />
      <span className="tabular-nums">{open ? `Open until ${status.closesAt}` : `Opens at ${status.opensAt}`}</span>
    </span>
  );
}
