import { motion, useAnimationControls } from 'framer-motion';
import { useEffect, useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { cn } from '@/lib/cn';

export interface OtpInputProps {
  /** Number of digit boxes. */
  length?: number;
  /**
   * Current value. Position i is box i; an empty box in the middle is stored as a space,
   * so "12 4" means boxes 1, 2 and 4 are filled. A complete value is exactly `length` digits.
   */
  value: string;
  onChange: (value: string) => void;
  /** Called with the full code whenever an edit leaves every box filled. */
  onComplete?: (code: string) => void;
  /** Error message (or true). Turns the boxes red and shakes them once per new message. */
  error?: string | boolean;
  disabled?: boolean;
  /** Focus the first empty box on mount and whenever the input becomes enabled again. */
  autoFocus?: boolean;
  'aria-describedby'?: string;
  'aria-label'?: string;
}

const isDigit = (char: string) => /^\d$/.test(char);

function toSlots(value: string, length: number): string[] {
  return Array.from({ length }, (_, i) => (isDigit(value[i] ?? '') ? value[i] : ''));
}

function fromSlots(slots: string[]): string {
  return slots
    .map((slot) => slot || ' ')
    .join('')
    .trimEnd();
}

/**
 * One-time code input: one box per digit.
 * Typing advances, Backspace clears then steps back, arrows/Home/End move, pasting or
 * SMS autofill (autocomplete="one-time-code" and the WebOTP API) fills every box.
 */
export function OtpInput({
  length = 6,
  value,
  onChange,
  onComplete,
  error,
  disabled = false,
  autoFocus = true,
  'aria-describedby': ariaDescribedBy,
  'aria-label': ariaLabel = 'Verification code',
}: OtpInputProps) {
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  const slots = toSlots(value, length);
  const hasError = Boolean(error);
  const errorKey = typeof error === 'string' ? error : hasError ? 'error' : '';
  const shake = useAnimationControls();

  function focusBox(index: number) {
    const el = inputs.current[Math.max(0, Math.min(length - 1, index))];
    el?.focus();
    el?.select();
  }

  function commit(next: string[]) {
    onChange(fromSlots(next));
    if (next.every((slot) => slot !== '')) onComplete?.(next.join(''));
  }

  /** Writes digits starting at `index`; a full-length code always fills from the first box. */
  function fillFrom(index: number, digits: string) {
    if (digits.length >= length) {
      commit(digits.slice(0, length).split(''));
      focusBox(length - 1);
      return;
    }
    const next = [...slots];
    let i = index;
    for (const digit of digits) {
      if (i >= length) break;
      next[i++] = digit;
    }
    commit(next);
    focusBox(Math.min(i, length - 1));
  }

  function handleChange(index: number, raw: string) {
    const digits = raw.replace(/\D/g, '');
    if (!digits) {
      if (raw === '') {
        const next = [...slots];
        next[index] = '';
        commit(next);
      }
      return; // non-digit input is ignored
    }
    // Typed into a box that already had a digit and wasn't selected: keep only the new one.
    if (digits.length === 2 && slots[index]) {
      fillFrom(index, digits[0] === slots[index] ? digits[1] : digits[0]);
      return;
    }
    fillFrom(index, digits);
  }

  function handleKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    const { key } = event;

    if (key === 'Backspace') {
      event.preventDefault();
      const next = [...slots];
      if (slots[index]) {
        next[index] = '';
        commit(next);
      } else if (index > 0) {
        next[index - 1] = '';
        commit(next);
        focusBox(index - 1);
      }
    } else if (key === 'Delete') {
      event.preventDefault();
      const next = [...slots];
      next[index] = '';
      commit(next);
    } else if (key === 'ArrowLeft') {
      event.preventDefault();
      focusBox(index - 1);
    } else if (key === 'ArrowRight') {
      event.preventDefault();
      focusBox(index + 1);
    } else if (key === 'Home') {
      event.preventDefault();
      focusBox(0);
    } else if (key === 'End') {
      event.preventDefault();
      focusBox(length - 1);
    } else if (isDigit(key) && slots[index] === key) {
      // Same digit as before: the browser fires no change event, so advance manually.
      event.preventDefault();
      focusBox(index + 1);
    } else if (key.length === 1 && !isDigit(key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault(); // digits only
    }
  }

  function handlePaste(index: number, event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    const digits = event.clipboardData.getData('text').replace(/\D/g, '');
    if (digits) fillFrom(digits.length >= length ? 0 : index, digits);
  }

  // Focus the first empty box on mount and after being re-enabled (e.g. after a wrong code).
  useEffect(() => {
    if (!autoFocus || disabled) return;
    const firstEmpty = slots.findIndex((slot) => !slot);
    focusBox(firstEmpty === -1 ? length - 1 : firstEmpty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled]);

  // Shake once per new error message. Skipped automatically under reduced motion (MotionConfig).
  useEffect(() => {
    if (errorKey) void shake.start({ x: [0, -8, 8, -6, 6, -3, 0], transition: { duration: 0.4, ease: [0.22, 1, 0.36, 1] } });
  }, [errorKey, shake]);

  // Android Chrome: read the code straight from the SMS (WebOTP). The SMS must end with
  // "@<your-domain> #<code>" for this to trigger; otherwise it is a harmless no-op.
  useEffect(() => {
    if (disabled || typeof window === 'undefined' || !('OTPCredential' in window)) return;
    const controller = new AbortController();
    const request = { otp: { transport: ['sms'] }, signal: controller.signal } as CredentialRequestOptions;
    (navigator.credentials.get(request) as Promise<(Credential & { code?: string }) | null>)
      .then((credential) => {
        const digits = credential?.code?.replace(/\D/g, '') ?? '';
        if (digits.length >= length) fillFrom(0, digits);
      })
      .catch(() => {
        /* aborted or unsupported */
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled]);

  return (
    <motion.div
      role="group"
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      animate={shake}
      className="flex justify-center gap-2 min-[400px]:gap-2.5"
    >
      {slots.map((digit, index) => (
        <input
          key={index}
          ref={(el) => {
            inputs.current[index] = el;
          }}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          name={index === 0 ? 'one-time-code' : undefined}
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          aria-label={`Digit ${index + 1} of ${length}`}
          aria-invalid={hasError || undefined}
          aria-describedby={ariaDescribedBy}
          value={digit}
          disabled={disabled}
          onChange={(e) => handleChange(index, e.target.value)}
          onKeyDown={(e) => handleKeyDown(index, e)}
          onPaste={(e) => handlePaste(index, e)}
          onFocus={(e) => e.target.select()}
          className={cn(
            // 48x56 on small phones, 56x64 from 400px: soft border, orange focus ring.
            'h-14 w-12 shrink-0 rounded-input border text-center text-h2 tabular-nums text-ink caret-orange-700 min-[400px]:h-16 min-[400px]:w-14',
            'transition-[border-color,box-shadow,background-color] duration-fast ease-brand',
            'focus:border-ink focus:shadow-focus focus:outline-none',
            'disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-ink-soft',
            digit ? 'font-semibold' : 'font-normal',
            hasError ? 'border-danger bg-danger-bg' : digit ? 'border-orange-400 bg-orange-50' : 'border-border-strong bg-white',
            // Gentle pulse while the full code is being checked.
            disabled && digit && !hasError && 'animate-pulse border-orange-400',
          )}
        />
      ))}
    </motion.div>
  );
}
