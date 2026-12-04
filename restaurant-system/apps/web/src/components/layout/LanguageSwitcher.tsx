/** Language selector (globe + native language names). The choice is saved on this device. */
import { Globe } from 'lucide-react';
import { useId } from 'react';
import { changeLanguage, LANGUAGES, t, useLanguage, type Language } from '@/i18n';
import { cn } from '@/lib/cn';

export function LanguageSwitcher({ className, compact = false }: { className?: string; compact?: boolean }) {
  const language = useLanguage();
  const id = useId();
  return (
    <span className={cn('relative inline-flex items-center', className)}>
      <label htmlFor={id} className="sr-only">
        {t('language.label')}
      </label>
      <Globe className="pointer-events-none absolute left-2.5 h-4 w-4 text-ink-soft" aria-hidden="true" />
      <select
        id={id}
        value={language}
        onChange={(e) => changeLanguage(e.target.value as Language)}
        data-testid="language-select"
        className={cn(
          'min-h-[44px] cursor-pointer appearance-none rounded-full bg-transparent pl-8 pr-3 text-small font-medium text-ink transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:bg-fill focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink',
          compact && 'max-w-[112px] truncate',
        )}
      >
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code} lang={l.code}>
            {l.nativeName}
          </option>
        ))}
      </select>
    </span>
  );
}
