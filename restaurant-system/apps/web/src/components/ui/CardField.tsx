import {
  BRAND_LABELS,
  detectBrand,
  digitsOnly,
  formatCardNumber,
  formatExpiry,
  type CardErrors,
  type CardInput,
  validateCard,
} from '@/features/checkout/services/cardTokenizer';
import { CheckCircle2, Lock } from 'lucide-react';
import { Input } from './Input';

/** Green tick shown inside a field once its value is complete and valid. */
const Tick = ({ label }: { label: string }) => (
  <span className="mr-3 flex items-center text-success">
    <CheckCircle2 className="h-5 w-5 animate-pop" aria-hidden="true" />
    <span className="sr-only">{label} looks good</span>
  </span>
);

interface CardFieldProps {
  value: CardInput;
  onChange: (value: CardInput) => void;
  /** Errors to show (usually only for fields the diner has left). */
  errors: CardErrors;
  onBlurField?: (field: keyof CardInput) => void;
  disabled?: boolean;
}

/**
 * Card number (formatted, brand badge), expiry (MM/YY), CVC and name on card. Empty by default.
 * Values only go to the gateway's tokenizer; our API receives a token, never the number or CVC.
 */
export function CardField({ value, onChange, errors, onBlurField, disabled }: CardFieldProps) {
  const brand = detectBrand(value.number);
  const set = (patch: Partial<CardInput>) => onChange({ ...value, ...patch });
  // Inline validation: a tick appears as soon as a field is complete and valid (errors still wait for blur).
  const problems = validateCard(value);
  const ok = (field: keyof CardInput) => Boolean(value[field].trim()) && !problems[field] && !errors[field];

  return (
    <div className="space-y-4">
      <Input
        label="Card number"
        name="cc-number"
        autoComplete="cc-number"
        inputMode="numeric"
        placeholder="1234 5678 9012 3456"
        value={value.number}
        error={errors.number}
        disabled={disabled}
        onBlur={() => onBlurField?.('number')}
        onChange={(e) => set({ number: formatCardNumber(e.target.value) })}
        endAdornment={
          digitsOnly(value.number).length >= 1 && (brand !== 'card' || ok('number')) ? (
            <span className="flex items-center">
              {brand !== 'card' && (
                <span className="mr-2 rounded-[6px] border border-border-strong bg-surface px-1.5 py-0.5 text-[11px] font-semibold tracking-wide text-ink-soft" aria-label={`Card type: ${BRAND_LABELS[brand]}`}>
                  {BRAND_LABELS[brand]}
                </span>
              )}
              {ok('number') ? <Tick label="Card number" /> : <span className="mr-1" />}
            </span>
          ) : undefined
        }
      />
      <div className="grid grid-cols-2 gap-3">
        <Input
          label="Expiry (MM/YY)"
          name="cc-exp"
          autoComplete="cc-exp"
          inputMode="numeric"
          placeholder="MM/YY"
          maxLength={5}
          value={value.expiry}
          error={errors.expiry}
          disabled={disabled}
          onBlur={() => onBlurField?.('expiry')}
          onChange={(e) => set({ expiry: formatExpiry(e.target.value) })}
          endAdornment={ok('expiry') ? <Tick label="Expiry" /> : undefined}
        />
        <Input
          label="CVC"
          name="cc-csc"
          autoComplete="cc-csc"
          inputMode="numeric"
          placeholder={brand === 'amex' ? '4 digits' : '3 digits'}
          maxLength={4}
          value={value.cvc}
          error={errors.cvc}
          disabled={disabled}
          onBlur={() => onBlurField?.('cvc')}
          onChange={(e) => set({ cvc: digitsOnly(e.target.value).slice(0, 4) })}
          endAdornment={ok('cvc') ? <Tick label="CVC" /> : undefined}
        />
      </div>
      <Input
        label="Name on card"
        name="cc-name"
        autoComplete="cc-name"
        value={value.name}
        error={errors.name}
        disabled={disabled}
        onBlur={() => onBlurField?.('name')}
        onChange={(e) => set({ name: e.target.value })}
        endAdornment={ok('name') ? <Tick label="Name on card" /> : undefined}
      />
      <p className="flex items-center gap-1.5 text-xs text-ink-soft">
        <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Secure payment. Card details go straight to the payment provider.
      </p>
    </div>
  );
}
