import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Spinner } from './Spinner';

/** "outline" is the original name of "secondary"; both render the same. */
type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
type ButtonSize = 'compact' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  /** compact 36px (desktop only), md 44px (default), lg 52px (main calls to action). */
  size?: ButtonSize;
  /** Shows a spinner, keeps the button's width, and disables it. */
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  fullWidth?: boolean;
  /** One subtle shimmer, for the main checkout calls to action only. */
  shimmer?: boolean;
}

const base =
  'relative inline-flex select-none items-center justify-center gap-2 overflow-hidden rounded-button font-semibold leading-none ' +
  'transition-[transform,background-color,border-color,color,box-shadow] duration-fast ease-brand ' +
  'active:scale-[0.98] motion-reduce:active:scale-100 ' +
  'disabled:cursor-not-allowed disabled:active:scale-100';

const sizes: Record<ButtonSize, string> = {
  compact: 'min-h-[36px] px-3 text-small',
  md: 'min-h-[44px] px-5 text-[15px]',
  lg: 'min-h-[52px] px-6 text-base',
};

const variants: Record<ButtonVariant, string> = {
  // Ink text on orange, never white.
  primary: 'bg-orange-500 text-ink shadow-sm [@media(hover:hover)]:hover:bg-orange-400 active:bg-orange-600',
  secondary: 'border border-border-strong bg-white text-ink shadow-sm [@media(hover:hover)]:hover:border-ink-muted [@media(hover:hover)]:hover:bg-surface active:bg-fill',
  outline: 'border border-border-strong bg-white text-ink shadow-sm [@media(hover:hover)]:hover:border-ink-muted [@media(hover:hover)]:hover:bg-surface active:bg-fill',
  ghost: 'text-ink [@media(hover:hover)]:hover:bg-fill active:bg-border',
  danger: 'bg-danger-bg text-danger [@media(hover:hover)]:hover:bg-danger/15 active:bg-danger/20',
};

/** The button look for a link (e.g. <Link className={buttonClassName('primary', 'lg')}>), so navigation stays a real link. */
export function buttonClassName(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', className?: string): string {
  return cn(base, sizes[size], variants[variant], className);
}

/** Flat warm grey, whatever the variant. */
const disabledStyle = '!border-transparent !bg-disabled-bg !text-disabled !shadow-none';

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading = false, leftIcon, rightIcon, fullWidth, shimmer = false, disabled, className, children, ...props },
  ref,
) {
  const isDisabled = disabled || loading;

  return (
    <button
      ref={ref}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={cn(base, sizes[size], variants[variant], fullWidth && 'w-full', disabled && !loading && disabledStyle, className)}
      {...props}
    >
      {shimmer && variant === 'primary' && !isDisabled && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -translate-x-full animate-shimmer bg-[linear-gradient(110deg,transparent_30%,rgba(255,245,235,0.6)_50%,transparent_70%)]"
        />
      )}
      {/* The label stays in place (transparent) while loading, so the button keeps its width and accessible name. */}
      <span className={cn('relative inline-flex items-center gap-2', loading && 'opacity-0')}>
        {leftIcon}
        <span>{children}</span>
        {rightIcon}
      </span>
      {loading && (
        <span className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
          <Spinner size={18} />
        </span>
      )}
    </button>
  );
});
