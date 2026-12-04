/**
 * Allergen display: icon chips for Item Detail ("Contains"), and a small info button on menu cards
 * that opens a popover listing the dish's allergens. Allergen data is to be confirmed by the kitchen,
 * so both always say to ask staff.
 */
import type { Allergen } from '@studio-cafe/shared';
import { Bean, CircleDot, Egg, Fish, Info, Leaf, Milk, Nut, Shell, Soup, Wheat, Wine, X, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { cn } from '@/lib/cn';

import { t } from '@/i18n';
export const ALLERGEN_ICONS: Record<string, LucideIcon> = {
  gluten: Wheat,
  dairy: Milk,
  eggs: Egg,
  peanuts: Nut,
  tree_nuts: Nut,
  soy: Bean,
  fish: Fish,
  shellfish: Shell,
  sesame: CircleDot,
  mustard: Soup,
  celery: Leaf,
  sulphites: Wine,
};

export const ALLERGY_NOTE = 'Ask staff if you have an allergy.';

export function AllergenChip({ allergen }: { allergen: Allergen }) {
  const Icon = ALLERGEN_ICONS[allergen.code] ?? Info;
  return (
    <li className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-white px-2.5 text-xs font-medium text-ink">
      <Icon className="h-3.5 w-3.5 text-ink-soft" aria-hidden="true" />
      {allergen.name}
    </li>
  );
}

/** Item Detail: "Contains" row with icon chips and the allergy note. */
export function ContainsRow({ allergens, className }: { allergens: Allergen[] | undefined; className?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={className}>
      <h2 id={id} className="text-small font-semibold text-ink">
        {t('allergens.contains')}</h2>
      {allergens && allergens.length > 0 ? (
        <ul className="mt-2 flex flex-wrap gap-1.5" data-testid="allergen-list">
          {allergens.map((a) => (
            <AllergenChip key={a.code} allergen={a} />
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-small text-ink-soft">{t('allergens.noCommonAllergensRecorded')}</p>
      )}
      <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-soft">
        <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {ALLERGY_NOTE}
      </p>
    </section>
  );
}

/** Menu card: an info button (above the card's stretched link) that toggles an allergen popover. */
export function AllergenInfoButton({ dishName, allergens }: { dishName: string; allergens: Allergen[] | undefined }) {
  const [open, setOpen] = useState(false);
  const popoverId = useId();
  const wrapper = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onPointer = (e: PointerEvent) => !wrapper.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  if (!allergens) return null;
  return (
    <span ref={wrapper} className="relative z-20 inline-flex">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={popoverId}
        aria-label={`Allergens in ${dishName}`}
        className="-m-2 flex h-9 w-9 items-center justify-center rounded-full text-ink-soft transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:bg-fill [@media(hover:hover)]:hover:text-ink"
      >
        <Info className="h-4 w-4" aria-hidden="true" />
      </button>
      <span
        id={popoverId}
        role="region"
        aria-label={`Allergens in ${dishName}`}
        hidden={!open}
        className={cn('absolute bottom-full left-1/2 mb-2 w-60 -translate-x-1/2 rounded-card border border-border bg-white p-3 text-left shadow-lg', !open && 'hidden')}
      >
        <span className="flex items-start justify-between gap-2">
          <span className="text-small font-semibold text-ink">{t('allergens.allergens')}</span>
          <button type="button" onClick={() => setOpen(false)} aria-label={t('allergens.closeAllergens')} className="-m-1 rounded-full p-1 text-ink-soft [@media(hover:hover)]:hover:text-ink">
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </span>
        <span className="mt-1 block text-small text-ink-soft">{allergens.length ? allergens.map((a) => a.name).join(', ') : t('allergens.noCommonAllergensRecorded')}</span>
        <span className="mt-2 block text-xs text-ink-soft">{ALLERGY_NOTE}</span>
      </span>
    </span>
  );
}
