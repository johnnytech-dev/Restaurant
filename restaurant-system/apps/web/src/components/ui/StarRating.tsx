import { motion } from 'framer-motion';
import { Star } from 'lucide-react';
import { cn } from '@/lib/cn';

export const RATING_LABELS = ['Poor', 'Fair', 'Good', 'Very good', 'Excellent'] as const;

interface StarRatingProps {
  /** 0 = nothing chosen yet (never prefilled). */
  value: number;
  onChange: (value: number) => void;
  name?: string;
  legend?: string;
  disabled?: boolean;
}

/** Five stars as a radio group: tap or use the arrow keys. Stars fill one by one. */
export function StarRating({ value, onChange, name = 'rating', legend = 'Rating', disabled }: StarRatingProps) {
  return (
    <fieldset disabled={disabled}>
      <legend className="sr-only">{legend}</legend>
      <div className="flex items-center gap-1">
        {RATING_LABELS.map((label, index) => {
          const star = index + 1;
          const filled = star <= value;
          return (
            <label
              key={star}
              className="flex h-14 w-14 cursor-pointer items-center justify-center rounded-full transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:bg-orange-50 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink"
            >
              <input
                type="radio"
                name={name}
                value={star}
                checked={value === star}
                onChange={() => onChange(star)}
                className="sr-only"
                aria-label={`${star} out of 5: ${label}`}
              />
              <motion.span
                aria-hidden="true"
                initial={false}
                animate={filled ? { scale: [1, 1.25, 1] } : { scale: 1 }}
                transition={{ type: 'spring', stiffness: 520, damping: 18, delay: filled ? index * 0.04 : 0 }}
              >
                <Star className={cn('h-10 w-10 transition-colors duration-fast ease-brand', filled ? 'fill-orange-500 text-orange-600' : 'text-border-strong')} strokeWidth={1.75} />
              </motion.span>
            </label>
          );
        })}
      </div>
      <p className="mt-1 h-5 text-small font-semibold text-ink" aria-live="polite">
        {value ? RATING_LABELS[value - 1] : ''}
      </p>
    </fieldset>
  );
}
