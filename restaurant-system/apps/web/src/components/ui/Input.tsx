import { AlertCircle } from 'lucide-react';
import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

/** Shared field styles so composite controls (e.g. the phone field) match Input. */
export const fieldStyles = {
  label: 'block text-small font-medium text-ink',
  hint: 'mt-1 text-[13px] leading-snug text-ink-soft',
  control:
    'flex h-12 items-stretch rounded-input border bg-white transition-[border-color,box-shadow] duration-fast ease-brand',
  // Soft border; on focus an ink border plus a 3px orange ring at 35% opacity.
  controlIdle:
    'border-border-strong [@media(hover:hover)]:hover:border-ink-muted focus-within:border-ink focus-within:shadow-focus',
  controlError:
    'border-danger focus-within:border-danger focus-within:shadow-[0_0_0_3px_rgba(179,38,30,0.2)]',
  input:
    'h-full w-full min-w-0 bg-transparent px-4 text-base text-ink placeholder:text-ink-muted focus:outline-none',
};

export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="mt-1.5 flex items-start gap-1.5 text-[13px] leading-snug text-danger">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string;
  /** Content inside the right edge of the field, e.g. a show/hide password button. */
  endAdornment?: ReactNode;
  containerClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, endAdornment, id, containerClassName, className, 'aria-describedby': ariaDescribedBy, ...props },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const describedBy = [hint && hintId, error && errorId, ariaDescribedBy].filter(Boolean).join(' ') || undefined;

  return (
    <div className={containerClassName}>
      <label htmlFor={inputId} className={fieldStyles.label}>
        {label}
      </label>
      {hint && (
        <p id={hintId} className={fieldStyles.hint}>
          {hint}
        </p>
      )}
      <div className={cn('relative mt-2', fieldStyles.control, error ? fieldStyles.controlError : fieldStyles.controlIdle)}>
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(fieldStyles.input, endAdornment ? 'pr-12' : undefined, className)}
          {...props}
        />
        {endAdornment && <div className="absolute inset-y-0 right-0 flex items-center pr-0.5">{endAdornment}</div>}
      </div>
      {error && <FieldError id={errorId}>{error}</FieldError>}
    </div>
  );
});
