/**
 * Contact links and display text, built from the restaurant's public settings (GET /restaurant), so a phone
 * number is never typed twice. Used by the footer, the Contact page (the target of "Need help with your
 * order?"), the landing page and the legal pages. Every builder returns null when the value isn't set.
 */
import { BRAND, computeMenuStatus, normalizePhone, type RestaurantInfo } from '@studio-cafe/shared';

/**
 * "+256709477864", "0709477864", "0709 477 864", "256709477864" -> "+256 709 477 864".
 * Other international numbers keep their country code and are grouped in threes from the right.
 */
export function formatPhoneDisplay(phone: string | null | undefined): string {
  if (!phone?.trim()) return '';
  const e164 = toE164(phone);
  if (!e164) return phone.trim();
  const ug = /^\+256(\d{3})(\d{3})(\d{3})$/.exec(e164);
  if (ug) return `+256 ${ug[1]} ${ug[2]} ${ug[3]}`;
  const us = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  if (us) return `+1 ${us[1]} ${us[2]} ${us[3]}`;
  const m = /^\+(\d{1,3})(\d+)$/.exec(e164)!;
  const rest = m[2].replace(/(\d)(?=(\d{3})+$)/g, '$1 ');
  return `+${m[1]} ${rest}`;
}

/** Any common way of writing a Ugandan or international number -> E.164, or null when it isn't one. */
export function toE164(phone: string | null | undefined): string | null {
  if (!phone?.trim()) return null;
  const e164 = normalizePhone(phone, '+256');
  return e164 && /^\+[1-9]\d{6,14}$/.test(e164) ? e164 : null;
}

/** tel:+256709477864 */
export function telHref(phone: string | null | undefined): string | null {
  const e164 = toE164(phone);
  return e164 ? `tel:${e164}` : null;
}

/** The default WhatsApp greeting: "Hello Studio Cafe, " (brand name from brand.ts). */
export const whatsappGreeting = (name: string = BRAND.name) => `Hello ${name}, `;

/** https://wa.me/256709477864?text=… (digits only, no plus), with a prefilled message. */
export function whatsappHref(number: string | null | undefined, message: string = whatsappGreeting()): string | null {
  const e164 = toE164(number);
  if (!e164) return null;
  return `https://wa.me/${e164.slice(1)}${message ? `?text=${encodeURIComponent(message)}` : ''}`;
}

/** mailto: link, only for something that looks like an email address. */
export function mailtoHref(email: string | null | undefined): string | null {
  const clean = email?.trim();
  return clean && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) ? `mailto:${clean}` : null;
}

/** The Google Maps link the owner configured (only that: no guessed searches). */
export function configuredMapsHref(info: RestaurantInfo | null | undefined): string | null {
  const url = info?.contact?.mapsUrl?.trim();
  return url && /^https:\/\//.test(url) ? url : null;
}

/** The configured Google Maps link, else a maps search for the coordinates or the address (Contact page, landing). */
export function mapsHref(info: RestaurantInfo | null | undefined): string | null {
  if (!info) return null;
  const configured = configuredMapsHref(info);
  if (configured) return configured;
  const { latitude, longitude } = info.contact ?? {};
  if (latitude != null && longitude != null) return `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
  if (info.address?.trim()) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${info.name}, ${info.address}`)}`;
  return null;
}

/** The address customers may see: empty, or setup placeholder text, counts as "not set". */
export function publicAddress(info: RestaurantInfo | null | undefined): string | null {
  const address = info?.address?.trim();
  if (!address || /^update with your restaurant address/i.test(address)) return null;
  return address;
}

/** "Daily 11:00-22:00", falling back to the hours built from the opening and closing settings. */
export function hoursText(info: RestaurantInfo | null | undefined): string | null {
  if (!info) return null;
  return info.openingHoursText?.trim() || `Daily ${info.status.opensAt}–${info.status.closesAt}`;
}

/** Live open/closed pill text in the restaurant's time zone: "Open now" or "Closed, opens 11:00". */
export function openStatus(info: RestaurantInfo | null | undefined, now: Date = new Date()): { isOpen: boolean; text: string } | null {
  if (!info?.status) return null;
  const status = computeMenuStatus(now, { opensAt: info.status.opensAt, closesAt: info.status.closesAt, timeZone: info.status.timeZone ?? info.timeZone });
  return status.isOpen ? { isOpen: true, text: 'Open now' } : { isOpen: false, text: `Closed, opens ${status.opensAt}` };
}
