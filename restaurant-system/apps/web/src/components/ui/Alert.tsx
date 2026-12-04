import { AlertCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/** Page-level error message, announced to screen readers as soon as it appears. */
export function Alert({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <div role="alert" className={cn('flex gap-3 rounded-card border border-danger/20 bg-danger-bg p-4 text-small text-ink', className)}>
      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden="true" />
      <div>
        {title && <p className="font-semibold">{title}</p>}
        <p className={title ? 'mt-0.5' : undefined}>{children}</p>
      </div>
    </div>
  );
}
