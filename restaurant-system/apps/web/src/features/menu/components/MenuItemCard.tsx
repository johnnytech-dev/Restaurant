import type { MenuItemSummary } from '@studio-cafe/shared';
import { Ban, Clock, Plus, SlidersHorizontal } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, DietaryBadges, Skeleton, Spinner } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatCents, formatPrepTime } from '@/lib/format';
import { AllergenInfoButton } from './Allergens';
import { DishThumb } from './DishThumb';

interface MenuItemCardProps {
  item: MenuItemSummary;
  /** Link to the dish's detail page. */
  href: string;
  adding?: boolean;
  /** Quick add, or (for dishes with options) open the detail page. */
  onQuickAdd: (item: MenuItemSummary) => void;
  /** First cards on screen: load the photo eagerly (largest contentful paint). */
  priority?: boolean;
}

/**
 * Image-led dish card. Phones: horizontal, photo on the left. From 640px: vertical with a 4:3 photo.
 * The whole card opens the dish; the round button quick-adds one (or opens options).
 */
export function MenuItemCard({ item, href, adding = false, onQuickAdd, priority = false }: MenuItemCardProps) {
  const soldOut = !item.isAvailable;
  const { hasOptions } = item;

  return (
    <article
      className={cn(
        'group relative isolate flex h-full gap-4 rounded-card border border-border bg-white p-3 shadow-sm sm:flex-col sm:gap-0 sm:p-0',
        'transition-[transform,box-shadow,border-color] duration-base ease-brand',
        !soldOut && 'motion-reduce:!translate-y-0 [@media(hover:hover)]:hover:-translate-y-0.5 [@media(hover:hover)]:hover:border-border-strong [@media(hover:hover)]:hover:shadow-md',
      )}
    >
      <div className="relative shrink-0 sm:overflow-hidden sm:rounded-t-card">
        <DishThumb
          name={item.name}
          imageUrl={item.imageUrl}
          category={item.category}
          priority={priority}
          className={cn('h-[104px] w-[104px] sm:aspect-[4/3] sm:h-auto sm:w-full sm:rounded-none', soldOut && 'opacity-60 grayscale')}
          imgClassName={soldOut ? undefined : '[@media(hover:hover)]:group-hover:scale-[1.03] motion-reduce:!scale-100'}
        />
        {soldOut && <Badge variant="soldOut" className="absolute left-2 top-2 shadow-sm sm:left-3 sm:top-3" />}
      </div>

      <div className="flex min-w-0 flex-1 flex-col sm:p-4">
        <h3 className={cn('text-[16px] font-semibold leading-snug sm:text-[17px]', soldOut ? 'text-ink-soft' : 'text-ink')}>
          {/* Stretched link: the whole card is clickable, the add button sits above it. */}
          <Link
            to={href}
            className="after:absolute after:inset-0 after:rounded-card focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ink"
          >
            {item.name}
          </Link>
        </h3>
        <p className="mt-1 line-clamp-2 text-small text-ink-soft">{item.description}</p>

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {!soldOut && (
            <span className="inline-flex items-center gap-1 text-xs text-ink-soft">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              {formatPrepTime(item.prepTimeMin)}
            </span>
          )}
          <DietaryBadges isVegan={item.isVegan} isGlutenFree={item.isGlutenFree} />
          <AllergenInfoButton dishName={item.name} allergens={item.allergens} />
        </div>

        <div className="mt-auto flex items-end justify-between gap-3 pt-3">
          <p className={cn('text-base font-semibold tabular-nums', soldOut ? 'text-ink-soft' : 'text-ink')}>{formatCents(item.priceCents)}</p>
          <button
            type="button"
            onClick={() => onQuickAdd(item)}
            disabled={soldOut || adding}
            aria-label={soldOut ? `${item.name} is sold out` : hasOptions ? `Choose options for ${item.name}` : `Add ${item.name} to cart`}
            className={cn(
              'relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-[transform,background-color,box-shadow] duration-fast ease-brand',
              'active:scale-90 motion-reduce:active:scale-100',
              soldOut
                ? 'cursor-not-allowed bg-disabled-bg text-disabled'
                : 'bg-orange-500 text-ink shadow-sm [@media(hover:hover)]:hover:bg-orange-400 [@media(hover:hover)]:hover:shadow-md active:bg-orange-600',
            )}
          >
            {adding ? (
              <Spinner size={16} />
            ) : soldOut ? (
              <Ban className="h-5 w-5" aria-hidden="true" />
            ) : hasOptions ? (
              <SlidersHorizontal className="h-[18px] w-[18px]" aria-hidden="true" />
            ) : (
              <Plus className="h-5 w-5" strokeWidth={2.25} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </article>
  );
}

/** Loading placeholder with the same shape as the real card at each breakpoint. */
export function MenuItemCardSkeleton() {
  return (
    <div className="flex gap-4 rounded-card border border-border bg-white p-3 shadow-sm sm:flex-col sm:gap-0 sm:p-0" aria-hidden="true">
      <Skeleton className="h-[104px] w-[104px] shrink-0 rounded-card sm:aspect-[4/3] sm:h-auto sm:w-full sm:rounded-none sm:rounded-t-card" />
      <div className="flex flex-1 flex-col gap-2 py-1 sm:p-4">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-4/5" />
        <div className="mt-auto flex items-center justify-between pt-2">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-11 w-11 rounded-full" />
        </div>
      </div>
    </div>
  );
}
