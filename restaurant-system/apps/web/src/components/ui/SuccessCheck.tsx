import { cn } from '@/lib/cn';

/**
 * Soft green circle with a checkmark that draws itself (CSS stroke animation, see globals.css).
 * Under reduced motion the global rule shortens it to an instant, finished check.
 */
export function SuccessCheck({ size = 64, durationMs = 400, className }: { size?: number; durationMs?: number; className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn('flex items-center justify-center rounded-full bg-success-bg text-success', className)}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 24 24" width={size * 0.55} height={size * 0.55} fill="none">
        <path
          d="M5 12.5l4.5 4.5L19 7.5"
          stroke="currentColor"
          strokeWidth={2.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ strokeDasharray: 24, strokeDashoffset: 24, animation: `studio-cafe-draw ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1) forwards` }}
        />
      </svg>
    </div>
  );
}
