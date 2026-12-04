/**
 * Customer ratings (GET /ratings/summary). The average only appears once there are at least
 * RATINGS_MIN_COUNT ratings (the API returns average: null before that); comments shown are 4-5 stars,
 * with first names only.
 */
import { RATINGS_MIN_COUNT, type RatingsSummary } from '@studio-cafe/shared';
import { Star } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ratingsApi } from '@/features/orders/services/orders.service';
import { cn } from '@/lib/cn';

import { t } from '@/i18n';
let cached: Promise<RatingsSummary> | null = null;

/** One request per page load (the API caches for 5 minutes anyway). */
export function useRatingsSummary(): RatingsSummary | null {
  const [summary, setSummary] = useState<RatingsSummary | null>(null);
  useEffect(() => {
    cached ??= ratingsApi.summary().catch((error) => {
      cached = null;
      throw error;
    });
    let live = true;
    cached.then((s) => live && setSummary(s), () => undefined);
    return () => {
      live = false;
    };
  }, []);
  return summary;
}

/** Tests: forget the cached summary. */
export const clearRatingsCache = () => {
  cached = null;
};

export const ratingCountText = (count: number) => (count === 1 ? '1 rating' : `${count} ratings`);

export function Stars({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-0.5', className)} aria-hidden="true">
      {[1, 2, 3, 4, 5].map((star) => (
        <Star key={star} className={cn('h-4 w-4', star <= Math.round(value) ? 'fill-orange-500 text-orange-500' : 'fill-transparent text-border-strong')} />
      ))}
    </span>
  );
}

/** Small chip for the menu header: "★ 4.6 (128)". Hidden until there are enough ratings. */
export function RatingChip({ summary, className }: { summary: RatingsSummary | null; className?: string }) {
  if (!summary || summary.average === null) return null;
  return (
    <span
      className={cn('inline-flex h-7 items-center gap-1 rounded-full border border-border bg-white px-2.5 text-xs font-semibold tabular-nums text-ink', className)}
      aria-label={`Rated ${summary.average.toFixed(1)} out of 5 from ${ratingCountText(summary.count)}`}
      data-testid="rating-chip"
    >
      <Star className="h-3.5 w-3.5 fill-orange-500 text-orange-500" aria-hidden="true" />
      {summary.average.toFixed(1)}
      <span className="font-normal text-ink-soft">({summary.count})</span>
    </span>
  );
}

const dateText = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** Landing page block: average and count (or count only), plus recent kind words. */
export function RatingsBlock({ summary }: { summary: RatingsSummary | null }) {
  if (!summary) return <div className="h-40 animate-pulse rounded-card bg-surface" aria-hidden="true" />;
  if (summary.count === 0) {
    return <p className="text-body text-ink-soft">{t('ratings.noRatingsYetAfterYour')}</p>;
  }
  return (
    <div>
      {summary.average !== null ? (
        <p className="flex flex-wrap items-center gap-3" data-testid="ratings-average">
          <span className="font-serif text-[44px] font-semibold leading-none tabular-nums text-ink">{summary.average.toFixed(1)}</span>
          <span>
            <Stars value={summary.average} />
            <span className="mt-1 block text-small text-ink-soft">
              <span className="sr-only">{summary.average.toFixed(1)}{t('ratings.outOf5')}</span>
              {t('ratings.from')}{ratingCountText(summary.count)}
            </span>
          </span>
        </p>
      ) : (
        <p className="text-body text-ink-soft" data-testid="ratings-count-only">
          {ratingCountText(summary.count)}{t('ratings.soFarWeLlShow')}{RATINGS_MIN_COUNT}{t('ratings.guestsHaveRatedUs')}</p>
      )}
      {summary.recent.some((r) => r.comment) && (
        <ul className="mt-6 grid gap-3 md:grid-cols-2">
          {summary.recent
            .filter((r) => r.comment)
            .slice(0, 4)
            .map((r, i) => (
              <li key={i} className="rounded-card border border-border bg-white p-4 shadow-sm">
                <Stars value={r.rating} />
                <span className="sr-only">{r.rating}{t('ratings.outOf52')}</span>
                <blockquote className="mt-2 text-body text-ink">“{r.comment}”</blockquote>
                <p className="mt-2 text-xs text-ink-soft">
                  {r.firstName} · {dateText(r.date)}
                </p>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}
