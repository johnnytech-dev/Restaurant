/**
 * Translations. English is the default and the source of every string (locales/en.json); Luganda (lg)
 * and Swahili (sw) are example locales with only a few keys so far, falling back to English.
 *
 * The API mirrors react-i18next (t(key, vars), useTranslation(), i18n.changeLanguage) so the real
 * library can replace this file once it can be installed (the npm registry was unreachable).
 * - Keys: "namespace.key" (namespace = screen), values with {{var}} placeholders; plurals as key_one / key_other.
 * - The choice is saved per device (localStorage) and sets <html lang>.
 * - Menu dish names and descriptions come from the database and are not translated.
 */
import { BRAND } from '@studio-cafe/shared';
import { useSyncExternalStore } from 'react';
import en from './locales/en.json';
import lg from './locales/lg.json';
import sw from './locales/sw.json';

export const LANGUAGES = [
  { code: 'en', nativeName: 'English', intl: 'en-US' },
  { code: 'lg', nativeName: 'Luganda', intl: 'lg-UG' },
  { code: 'sw', nativeName: 'Kiswahili', intl: 'sw-UG' },
] as const;
export type Language = (typeof LANGUAGES)[number]['code'];

/** Locales shipped as complete translations. A key missing from one of these fails the i18n test. */
export const PRODUCTION_LANGUAGES: readonly Language[] = ['en'];
/** Example locales: missing keys are allowed (they fall back to English) and only warned about. */
export const EXAMPLE_LANGUAGES: readonly Language[] = ['lg', 'sw'];

type Resource = Record<string, string>;
export const resources: Record<Language, Resource> = { en, lg, sw };

export const LANGUAGE_KEY = 'studio-cafe.lang';
const isLanguage = (v: unknown): v is Language => LANGUAGES.some((l) => l.code === v);

function initial(): Language {
  try {
    const stored = window.localStorage.getItem(LANGUAGE_KEY);
    if (isLanguage(stored)) return stored;
  } catch {
    // storage unavailable
  }
  return 'en';
}

let language: Language = typeof window === 'undefined' ? 'en' : initial();
const listeners = new Set<() => void>();
if (typeof document !== 'undefined') document.documentElement.lang = language;

export function getLanguage(): Language {
  return language;
}

export function changeLanguage(next: Language): void {
  if (!isLanguage(next) || next === language) return;
  language = next;
  try {
    window.localStorage.setItem(LANGUAGE_KEY, next);
  } catch {
    // this page only
  }
  document.documentElement.lang = next;
  listeners.forEach((l) => l());
}

/** Locale for Intl (money, dates, times) in the selected language. */
export const intlLocale = (lang: Language = language) => LANGUAGES.find((l) => l.code === lang)!.intl;

function lookup(key: string, lang: Language): string | undefined {
  return resources[lang][key] ?? (lang === 'en' ? undefined : resources.en[key]);
}

/** Translate: t('menu.title'), t('cart.items', { count: 3 }). Unknown keys return the key itself. */
export function t(key: string, vars?: Record<string, string | number>): string {
  let text: string | undefined;
  if (vars && typeof vars.count === 'number') {
    const form = new Intl.PluralRules(intlLocale()).select(vars.count);
    text = lookup(`${key}_${form}`, language) ?? lookup(`${key}_other`, language);
  }
  text ??= lookup(key, language) ?? key;
  // {{brand}} is always available, from packages/shared/src/brand.ts (the name is never typed in a translation).
  const values: Record<string, string | number> = { brand: BRAND.name, ...vars };
  return text.includes('{{') ? text.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, name: string) => (name in values ? String(values[name]) : m)) : text;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const i18n = {
  get language() {
    return language;
  },
  changeLanguage,
};

/** Re-renders on language change. Same shape as react-i18next's hook. */
export function useTranslation() {
  const lang = useSyncExternalStore(subscribe, getLanguage, getLanguage);
  return { t, i18n, language: lang };
}

export const useLanguage = () => useSyncExternalStore(subscribe, getLanguage, getLanguage);
