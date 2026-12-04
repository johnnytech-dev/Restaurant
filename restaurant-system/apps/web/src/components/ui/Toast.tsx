import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Info, XCircle, type LucideIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { cn } from '@/lib/cn';

export type ToastTone = 'success' | 'info' | 'warning' | 'danger';

interface ToastProps {
  /** Text to show; null hides the toast. */
  message: string | null;
  onDismiss: () => void;
  durationMs?: number;
  /** Icon and color of the status mark. Defaults to success. */
  tone?: ToastTone;
  /** Optional action, e.g. { label: 'Undo', onClick }. */
  action?: { label: string; onClick: () => void };
}

const TONES: Record<ToastTone, { icon: LucideIcon; className: string }> = {
  success: { icon: CheckCircle2, className: 'text-success' },
  info: { icon: Info, className: 'text-info' },
  warning: { icon: AlertTriangle, className: 'text-warning' },
  danger: { icon: XCircle, className: 'text-danger' },
};

/** White card just below the top bar (clear of the bottom nav and cart bar) with a status icon and a progress bar; announced politely. */
export function Toast({ message, onDismiss, durationMs = 2500, tone = 'success', action }: ToastProps) {
  // Keep the latest callback without restarting the timer on every parent render.
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    if (!message) return;
    const id = window.setTimeout(() => onDismissRef.current(), durationMs);
    return () => window.clearTimeout(id);
  }, [message, durationMs]);

  const { icon: Icon, className } = TONES[tone];

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-[calc(68px+env(safe-area-inset-top))] z-50 flex justify-center px-4">
      <AnimatePresence>
        {message && (
          <motion.div
            key={message}
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-auto relative flex max-w-md items-center gap-3 overflow-hidden rounded-card border border-border bg-white py-3 pl-4 pr-3 text-small font-medium text-ink shadow-lg"
          >
            <Icon className={cn('h-5 w-5 shrink-0', className)} aria-hidden="true" />
            <span className="min-w-0 flex-1">{message}</span>
            {action && (
              <button
                type="button"
                onClick={() => {
                  action.onClick();
                  onDismissRef.current();
                }}
                className="min-h-[36px] shrink-0 rounded-input px-3 font-semibold text-orange-800 transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:bg-orange-50"
              >
                {action.label}
              </button>
            )}
            <span
              aria-hidden="true"
              className="toast-progress absolute inset-x-0 bottom-0 h-0.5 origin-left bg-orange-400"
              style={{ animation: `toast-progress ${durationMs}ms linear forwards` }}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
