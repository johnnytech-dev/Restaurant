/** Building blocks for the admin screens, in the Studio Cafe style (ink, white, orange accents). */
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, ChevronLeft, ChevronRight, Inbox, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Button, Spinner } from '@/components/ui';
import { fieldStyles } from '@/components/ui/Input';
import { ApiError } from '@/lib/apiClient';
import { cn } from '@/lib/cn';

/** A readable message for any error from the API (never a stack trace or SQL). */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'Something went wrong. Please try again.';
}

/** Loads data, exposes loading/error and a reload() that keeps the old data on screen while refreshing. */
export function useAsync<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);

  const reload = useCallback(async () => {
    const id = ++latest.current;
    setLoading(true);
    try {
      const next = await run();
      if (id === latest.current) {
        setData(next);
        setError(null);
      }
    } catch (e) {
      if (id === latest.current) setError(errorMessage(e));
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, [run]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, setData, error, loading, reload };
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold text-ink">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-[15px] text-ink-soft">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({ label, value, hint, icon, tone = 'default' }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; tone?: 'default' | 'warn' }) {
  return (
    <div className={cn('rounded border bg-white p-4', tone === 'warn' ? 'border-orange-500' : 'border-border')}>
      <div className="flex items-center justify-between gap-2 text-sm font-medium text-ink-soft">
        {label}
        {icon && <span className="text-ink">{icon}</span>}
      </div>
      <div className="mt-2 text-2xl font-semibold tabular-nums text-ink">{value}</div>
      {hint && <div className="mt-1 text-xs text-ink-soft">{hint}</div>}
    </div>
  );
}

export function Panel({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('rounded border border-border bg-white', className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          {title && <h2 className="text-base font-semibold text-ink">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** On/off switch (role="switch"). */
export function Switch({ checked, onChange, label, disabled, showLabel = false }: { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean; showLabel?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={showLabel ? undefined : label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn('inline-flex min-h-[40px] items-center gap-2 text-sm font-medium text-ink disabled:cursor-not-allowed disabled:opacity-50')}
    >
      <span className={cn('relative inline-flex h-6 w-11 shrink-0 rounded-full border border-border-strong transition-colors duration-fast', checked ? 'bg-orange-500' : 'bg-white')}>
        <span className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-ink transition-[left] duration-fast', checked ? 'left-[22px]' : 'left-0.5')} />
      </span>
      {showLabel && label}
    </button>
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return <p className="px-4 py-3 text-sm text-ink-soft">{total} {total === 1 ? 'result' : 'results'}</p>;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-ink-soft">
      <span>
        {from}–{to} of {total}
      </span>
      <div className="flex items-center gap-2">
        <Button variant="outline" className="min-h-[40px] px-3" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </Button>
        <span className="tabular-nums text-ink">
          Page {page} of {pages}
        </span>
        <Button variant="outline" className="min-h-[40px] px-3" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <Inbox className="h-8 w-8 text-ink-soft" aria-hidden="true" strokeWidth={1.5} />
      <p className="mt-3 font-semibold text-ink">{title}</p>
      {children && <p className="mt-1 max-w-sm text-sm text-ink-soft">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function LoadingRows({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex justify-center py-12 text-ink-soft">
      <Spinner size={24} label={label} />
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded border border-danger-600 bg-danger-50 px-4 py-3 text-sm text-danger-600">
      <span className="flex items-center gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" /> {message}
      </span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="font-semibold underline">
          Try again
        </button>
      )}
    </div>
  );
}

const openDialogs: string[] = [];

/** Centered dialog (bottom sheet on phones). Escape and the backdrop close it unless busy. */
export function Modal({
  open,
  title,
  description,
  onClose,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  title: string;
  description?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'md' | 'lg';
}) {
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    openDialogs.push(titleId);
    // Escape closes only the topmost dialog (e.g. a confirmation above the dish form).
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && openDialogs[openDialogs.length - 1] === titleId && onClose();
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      openDialogs.splice(openDialogs.indexOf(titleId), 1);
    };
  }, [open, onClose, titleId]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <motion.div className="absolute inset-0 bg-ink/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} aria-hidden="true" />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className={cn('relative flex max-h-[92dvh] w-full flex-col rounded-t-[16px] bg-white shadow-lg sm:rounded', size === 'lg' ? 'sm:max-w-3xl' : 'sm:max-w-lg')}
            initial={{ y: 30, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 30, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div>
                <h2 id={titleId} className="text-lg font-semibold text-ink">
                  {title}
                </h2>
                {description && <div className="mt-0.5 text-sm text-ink-soft">{description}</div>}
              </div>
              <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 flex h-10 w-10 items-center justify-center rounded hover:bg-orange-100">
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
            {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-border px-5 py-3 pb-[calc(12px+env(safe-area-inset-bottom))]">{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/** Confirmation dialog for destructive actions. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  danger,
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy} autoFocus>
            Cancel
          </Button>
          <Button onClick={onConfirm} loading={busy} className={danger ? '!border-danger-600 !bg-danger-600 !text-white hover:!bg-danger-600' : undefined}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-2 text-[15px] text-ink-soft">{children}</div>
    </Modal>
  );
}

export function SelectField({ label, options, className, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label: string; options: { value: string; label: string }[] }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className={fieldStyles.label}>
        {label}
      </label>
      <select id={id} {...props} className={cn('mt-2 h-12 w-full rounded border border-border bg-white px-3 text-base text-ink hover:border-border-strong focus:border-ink focus:outline-none focus:ring-4 focus:ring-orange-100')}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function TextAreaField({ label, hint, error, className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string; error?: string }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className={fieldStyles.label}>
        {label}
      </label>
      {hint && <p className={fieldStyles.hint}>{hint}</p>}
      <textarea
        id={id}
        aria-invalid={error ? true : undefined}
        {...props}
        className={cn(
          'mt-2 min-h-[96px] w-full rounded border bg-white px-4 py-3 text-base text-ink placeholder:text-ink-muted focus:outline-none',
          error ? 'border-danger-600' : 'border-border hover:border-border-strong focus:border-ink focus:ring-4 focus:ring-orange-100',
        )}
      />
      {error && <p className="mt-2 text-sm text-danger-600">{error}</p>}
    </div>
  );
}

/** Small search box used above admin tables. */
export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return (
    <label className="flex h-11 min-w-[220px] flex-1 items-center gap-2 rounded border border-border bg-white px-3 focus-within:border-ink">
      <span className="sr-only">{placeholder}</span>
      <svg viewBox="0 0 24 24" className="h-4 w-4 text-ink-soft" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="h-full flex-1 bg-transparent text-[15px] focus:outline-none" />
    </label>
  );
}

/** Small inline select for table filters. */
export function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: { value: string; label: string }[] }) {
  return (
    <label className="flex h-11 items-center gap-2 rounded border border-border bg-white pl-3 text-sm text-ink-soft focus-within:border-ink">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)} className="h-full min-w-[44px] rounded bg-transparent pr-2 font-medium text-ink focus:outline-none">
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Debounced value, for search boxes. */
export function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

export const tableStyles = {
  table: 'w-full min-w-[720px] border-collapse text-left text-sm',
  th: 'border-b border-border bg-surface px-4 py-3 eyebrow',
  td: 'border-b border-border px-4 py-3 align-middle text-ink',
};
