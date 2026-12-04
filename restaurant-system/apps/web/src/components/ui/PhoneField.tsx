import { ChevronDown } from 'lucide-react';
import { useId, type Ref } from 'react';
import { FieldError, fieldStyles } from './Input';
import { cn } from '@/lib/cn';
import { COUNTRY_CODES, DEFAULT_COUNTRY } from '@/features/auth/countryCodes';

interface PhoneFieldProps {
  label: string;
  hint?: string;
  countryIso: string;
  onCountryChange: (iso: string) => void;
  nationalNumber: string;
  onNumberChange: (value: string) => void;
  error?: string | null;
  inputRef?: Ref<HTMLInputElement>;
  autoFocus?: boolean;
  name?: string;
  /** "tel-national" for your own number; "off" for someone else's (e.g. a mobile money wallet). */
  autoComplete?: string;
}

/** Country code select + number input in one bordered field. Used by Login, Checkout and Payment. */
export function PhoneField({
  label,
  hint,
  countryIso,
  onCountryChange,
  nationalNumber,
  onNumberChange,
  error,
  inputRef,
  autoFocus,
  name = 'phone',
  autoComplete = 'tel-national',
}: PhoneFieldProps) {
  const id = useId();
  const numberId = `${id}-number`;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const country = COUNTRY_CODES.find((c) => c.iso === countryIso) ?? DEFAULT_COUNTRY;
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div>
      <label htmlFor={numberId} className={fieldStyles.label}>
        {label}
      </label>
      {hint && (
        <p id={hintId} className={fieldStyles.hint}>
          {hint}
        </p>
      )}

      <div className={cn('mt-2', fieldStyles.control, error ? fieldStyles.controlError : fieldStyles.controlIdle)}>
        <div className="relative flex shrink-0 items-center border-r border-border">
          <select
            aria-label="Country code"
            autoComplete={autoComplete === 'off' ? 'off' : 'tel-country-code'}
            value={countryIso}
            onChange={(e) => onCountryChange(e.target.value)}
            className="h-full cursor-pointer appearance-none rounded-l-[9px] bg-transparent pl-3 pr-8 text-base font-medium text-ink focus:outline-none focus-visible:bg-orange-100"
          >
            {COUNTRY_CODES.map((c) => (
              <option key={c.iso} value={c.iso} aria-label={`${c.name} ${c.dialCode}`}>
                {c.iso} {c.dialCode}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 h-4 w-4 text-ink-soft" aria-hidden="true" />
        </div>

        <input
          ref={inputRef}
          id={numberId}
          name={name}
          type="tel"
          inputMode="tel"
          autoComplete={autoComplete}
          placeholder={country.example}
          autoFocus={autoFocus}
          value={nationalNumber}
          onChange={(e) => onNumberChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(fieldStyles.input, 'px-3')}
        />
      </div>
      {error && <FieldError id={errorId}>{error}</FieldError>}
    </div>
  );
}
