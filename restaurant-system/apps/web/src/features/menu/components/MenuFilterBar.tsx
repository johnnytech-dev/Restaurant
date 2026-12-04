/**
 * Search box (debounced 200 ms into ?q=), Vegan / Gluten-free / Available now chips, a
 * "Hide dishes containing…" allergen picker, and the result count. All state lives in the URL.
 */
import { ALLERGENS, type AllergenCode } from '@studio-cafe/shared';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { forwardRef, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { dishCount, type MenuFilters } from '../menuFilters';
import { ALLERGEN_ICONS } from './Allergens';

import { t } from '@/i18n';
export const SEARCH_DEBOUNCE_MS = 200;

interface MenuFilterBarProps {
  filters: MenuFilters;
  onChange: (patch: Partial<MenuFilters>) => void;
  /** Number of dishes shown, or null while loading. */
  count: number | null;
}

export const MenuFilterBar = forwardRef<HTMLInputElement, MenuFilterBarProps>(function MenuFilterBar({ filters, onChange, count }, searchRef) {
  const [text, setText] = useState(filters.q);
  const lastSent = useRef(filters.q);

  // URL changed from outside (Clear filters, back button): show it in the box.
  useEffect(() => {
    if (filters.q !== lastSent.current) {
      lastSent.current = filters.q;
      setText(filters.q);
    }
  }, [filters.q]);

  // Debounce typing into the URL.
  useEffect(() => {
    if (text === lastSent.current) return;
    const id = window.setTimeout(() => {
      lastSent.current = text;
      onChange({ q: text });
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [text, onChange]);

  return (
    <div className="space-y-3">
      <label id="menu-search" className="flex h-12 items-center gap-2 rounded-input border border-border-strong bg-white px-3 focus-within:border-ink focus-within:shadow-focus">
        <Search className="h-4 w-4 shrink-0 text-ink-soft" aria-hidden="true" />
        <span className="sr-only">{t('menuFilterBar.searchDishes')}</span>
        <input
          ref={searchRef}
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('menuFilterBar.searchDishes')}
          enterKeyHint="search"
          maxLength={80}
          className="h-full min-w-0 flex-1 bg-transparent text-base text-ink placeholder:text-ink-muted focus:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        {text && (
          <button
            type="button"
            onClick={() => {
              setText('');
              lastSent.current = '';
              onChange({ q: '' });
            }}
            aria-label={t('menuFilterBar.clearSearch')}
            className="-mr-1 flex h-9 w-9 items-center justify-center rounded-full text-ink-soft [@media(hover:hover)]:hover:bg-fill [@media(hover:hover)]:hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </label>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('menuFilterBar.filters')}>
        <FilterChip pressed={filters.vegan} onClick={() => onChange({ vegan: !filters.vegan })}>
          {t('menuFilterBar.vegan')}</FilterChip>
        <FilterChip pressed={filters.glutenFree} onClick={() => onChange({ glutenFree: !filters.glutenFree })}>
          {t('menuFilterBar.glutenFree')}</FilterChip>
        <FilterChip pressed={filters.availableNow} onClick={() => onChange({ availableNow: !filters.availableNow })}>
          {t('menuFilterBar.availableNow')}</FilterChip>
        <AllergenPicker value={filters.exclude} onChange={(exclude) => onChange({ exclude })} />
        <p className="ml-auto text-small tabular-nums text-ink-soft" aria-live="polite" data-testid="dish-count">
          {count === null ? '' : dishCount(count)}
        </p>
      </div>
    </div>
  );
});

function FilterChip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3.5 text-small font-medium transition-colors duration-fast ease-brand',
        pressed ? 'border-ink bg-ink text-white' : 'border-border-strong bg-white text-ink [@media(hover:hover)]:hover:border-ink',
      )}
    >
      {pressed && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
      {children}
    </button>
  );
}

function AllergenPicker({ value, onChange }: { value: AllergenCode[]; onChange: (next: AllergenCode[]) => void }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const wrapper = useRef<HTMLDivElement>(null);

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

  const toggle = (code: AllergenCode) => onChange(value.includes(code) ? value.filter((c) => c !== code) : [...value, code]);
  const active = value.length > 0;

  return (
    <div ref={wrapper} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        className={cn(
          'inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3.5 text-small font-medium transition-colors duration-fast ease-brand',
          active ? 'border-ink bg-ink text-white' : 'border-border-strong bg-white text-ink [@media(hover:hover)]:hover:border-ink',
        )}
      >
        {active ? `Hiding ${value.length} allergen${value.length === 1 ? '' : 's'}` : t('menuFilterBar.hideAllergens')}
        <ChevronDown className={cn('h-3.5 w-3.5 transition-transform duration-fast', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && (
        <fieldset id={panelId} className="absolute left-0 z-30 mt-2 w-64 rounded-card border border-border bg-white p-3 shadow-lg">
          <legend className="sr-only">{t('menuFilterBar.hideDishesContaining')}</legend>
          <p aria-hidden="true" className="px-1 text-small font-semibold text-ink">
            {t('menuFilterBar.hideDishesContaining2')}</p>
          <ul className="mt-2 grid grid-cols-2 gap-1">
            {ALLERGENS.map((a) => {
              const Icon = ALLERGEN_ICONS[a.code];
              const checked = value.includes(a.code);
              return (
                <li key={a.code}>
                  <label className="flex min-h-[36px] cursor-pointer items-center gap-2 rounded-input px-1.5 text-small text-ink [@media(hover:hover)]:hover:bg-surface">
                    <input type="checkbox" checked={checked} onChange={() => toggle(a.code)} className="h-4 w-4 accent-orange-600" />
                    {Icon && <Icon className="h-3.5 w-3.5 text-ink-soft" aria-hidden="true" />}
                    {a.name}
                  </label>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 px-1 text-xs text-ink-soft">{t('menuFilterBar.allergenInfoIsAGuide')}</p>
          {active && (
            <button type="button" onClick={() => onChange([])} className="mt-2 min-h-[36px] px-1 text-small font-semibold text-ink underline decoration-border-strong underline-offset-4">
              {t('menuFilterBar.showAllAgain')}</button>
          )}
        </fieldset>
      )}
    </div>
  );
}
