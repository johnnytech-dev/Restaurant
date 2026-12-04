/**
 * Display helpers. Money is stored and passed around as integers in the currency's minor units
 * (for UGX, 1 = UGX 1); it becomes a currency string only here, at display time, in the restaurant's
 * currency and locale (GET /restaurant, see lib/currency.tsx). Dates and times use the same locale:
 * en-UG shows a 24-hour clock ("16:42"), en-US a 12-hour one ("4:42 PM"), never "16:42 PM".
 */
import { formatMoney } from '@studio-cafe/shared';
import { getLanguage, intlLocale } from '@/i18n';
import { currencySettings } from './currency';

/** English uses the restaurant's locale (e.g. en-UG); other languages use theirs. */
const isEnglish = () => getLanguage() === 'en';
const locale = () => (isEnglish() ? currencySettings().currency.locale : intlLocale());

/** Minor units -> "UGX 28,000" (the restaurant's currency). Integer input only. */
export function formatCents(cents: number): string {
  if (!Number.isInteger(cents)) throw new RangeError(`formatCents expects integer minor units, got ${cents}`);
  return formatMoney(cents, { ...currencySettings().currency, locale: locale() });
}

/** Option price deltas: 8000 -> "+UGX 8,000", 0 -> "Included". */
export function formatPriceDelta(cents: number): string {
  return cents === 0 ? 'Included' : `${cents > 0 ? '+' : '−'}${formatCents(Math.abs(cents))}`;
}

/** 1 -> "1 item", 3 -> "3 items" */
export function formatItemCount(count: number): string {
  return `${count} ${count === 1 ? 'item' : 'items'}`;
}

// Some ICU versions put a narrow no-break space before AM/PM; keep it a plain space.
const tidy = (text: string) => text.replace(/[  ]/g, ' ');

/** "16:42" (en-UG) or "4:42 PM" (en-US) in the given IANA time zone (the restaurant's, from the order). */
export function formatTime(date: Date | string, timeZone?: string): string {
  const loc = locale();
  // 24-hour locales read best with two-digit hours ("07:05", "00:07"); 12-hour ones without ("7:05 AM").
  const cycle = new Intl.DateTimeFormat(loc, { hour: 'numeric' }).resolvedOptions().hourCycle;
  const hour = cycle === 'h23' || cycle === 'h24' ? '2-digit' : 'numeric';
  return tidy(new Intl.DateTimeFormat(loc, { hour, minute: '2-digit', timeZone }).format(new Date(date)));
}

/** "24 Nov 2026" (en-UG) or "Nov 24, 2026" (en-US) in the given time zone. */
export function formatDate(date: Date | string, timeZone?: string): string {
  return new Intl.DateTimeFormat(locale(), { month: 'short', day: 'numeric', year: 'numeric', timeZone }).format(new Date(date));
}

/** "24 Nov 2026 · 16:42" in the given time zone. */
export function formatDateTime(date: Date | string, timeZone?: string): string {
  return `${formatDate(date, timeZone)} · ${formatTime(date, timeZone)}`;
}

/** 24-hour clock with seconds for the kitchen display: "13:42:05". */
export function formatClock24(date: Date | string, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZone }).format(
    new Date(date),
  );
}

/** Elapsed time as mm:ss ("07:05"); minutes keep counting past 59 ("75:03"). */
export function formatTimer(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Whole minutes since a time: "Just now", "1 min", "12 min". */
export function formatElapsed(since: Date | string, now: Date = new Date()): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(since).getTime()) / 60_000));
  return minutes < 1 ? 'Just now' : `${minutes} min`;
}

/** Formats a prep time in minutes, e.g. "15 min". */
export function formatPrepTime(minutes: number): string {
  return `${Math.max(0, Math.round(minutes))} min`;
}

/** Minutes elapsed since a time, for kitchen tickets, e.g. "Just now" or "12 min ago". */
export function formatMinutesAgo(date: Date | string, now: Date = new Date()): string {
  const minutes = Math.floor((now.getTime() - new Date(date).getTime()) / 60_000);
  return minutes < 1 ? 'Just now' : `${minutes} min ago`;
}
