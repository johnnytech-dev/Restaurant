/**
 * restaurant_settings (one row, id = 1): opening hours, time zone, tax rate, fees, tables,
 * delivery and cash-on-delivery switches, payment timeout. Read from the database and cached briefly.
 */
import { computeMenuStatus, MobileProvider, type CurrencyConfig, type PricingConfig, type RestaurantInfo } from '@studio-cafe/shared';
import type { RestaurantSettings as Row } from '@prisma/client';
import { env } from '../../config/env.js';
import { HttpError } from '../../utils/httpError.js';
import { prisma } from '../../utils/prisma.js';

export interface Settings {
  name: string;
  address: string;
  timeZone: string;
  /** "HH:MM" */
  opensAt: string;
  closesAt: string;
  taxRateBps: number;
  serviceFeeCents: number;
  deliveryFeeCents: number;
  tableCount: number;
  deliveryEnabled: boolean;
  allowCashOnDelivery: boolean;
  paymentTimeoutMinutes: number;
  contactPhone: string | null;
  whatsappNumber: string | null;
  contactEmail: string | null;
  instagramUrl: string | null;
  facebookUrl: string | null;
  tiktokUrl: string | null;
  googleMapsUrl: string | null;
  latitude: number | null;
  longitude: number | null;
  openingHoursText: string | null;
  /** Currency of every amount (minor units; UGX has 0 decimals). */
  currency: CurrencyConfig;
  pricesIncludeTax: boolean;
  taxLabel: string;
  defaultPhoneCountryCode: string;
  enabledMobileProviders: MobileProvider[];
  pilotMode: boolean;
  pilotMaxActiveOrders: number;
  pilotAllowedTables: number[];
  pilotBannerText: string;
  orderingPaused: boolean;
  orderingPausedReason: string | null;
  orderingPausedUntil: Date | null;
}

const CACHE_MS = 30_000;
let cached: { at: number; value: Settings } | null = null;

const blankToNull = (value: string | null | undefined) => (value && value.trim() ? value.trim() : null);

/** Postgres `time` columns arrive as 1970-01-01THH:MM:SSZ; keep "HH:MM". */
const hhmm = (time: Date) => time.toISOString().slice(11, 16);

export function toSettings(row: Row): Settings {
  return {
    name: row.name,
    address: row.address,
    timeZone: row.timezone,
    opensAt: hhmm(row.openingTime),
    closesAt: hhmm(row.closingTime),
    taxRateBps: row.taxRateBps,
    serviceFeeCents: row.serviceFeeCents,
    deliveryFeeCents: row.deliveryFeeCents,
    tableCount: row.tableCount,
    deliveryEnabled: row.deliveryEnabled,
    allowCashOnDelivery: row.allowCashOnDelivery,
    paymentTimeoutMinutes: env.ORDER_PAYMENT_TIMEOUT_MINUTES ?? row.paymentTimeoutMinutes,
    contactPhone: blankToNull(row.contactPhone),
    whatsappNumber: blankToNull(row.whatsappNumber),
    contactEmail: blankToNull(row.contactEmail),
    instagramUrl: blankToNull(row.instagramUrl),
    facebookUrl: blankToNull(row.facebookUrl),
    tiktokUrl: blankToNull(row.tiktokUrl),
    googleMapsUrl: blankToNull(row.googleMapsUrl),
    latitude: row.latitude == null ? null : Number(row.latitude),
    longitude: row.longitude == null ? null : Number(row.longitude),
    openingHoursText: blankToNull(row.openingHoursText),
    currency: { code: row.currencyCode, symbol: row.currencySymbol, decimals: row.currencyDecimals, locale: row.locale },
    pricesIncludeTax: row.pricesIncludeTax,
    taxLabel: row.taxLabel,
    defaultPhoneCountryCode: row.defaultPhoneCountryCode,
    enabledMobileProviders: (row.enabledMobileProviders ?? []).filter((p): p is MobileProvider => p in MobileProvider),
    pilotMode: row.pilotMode ?? false,
    pilotMaxActiveOrders: row.pilotMaxActiveOrders ?? 15,
    pilotAllowedTables: row.pilotAllowedTables ?? [],
    pilotBannerText: row.pilotBannerText ?? "We're in early access. Thank you for helping us improve.",
    orderingPaused: row.orderingPaused ?? false,
    orderingPausedReason: blankToNull(row.orderingPausedReason),
    orderingPausedUntil: row.orderingPausedUntil ?? null,
  };
}

export async function getSettings({ fresh = false } = {}): Promise<Settings> {
  if (!fresh && cached && Date.now() - cached.at < CACHE_MS) return cached.value;
  const row = await prisma.restaurantSettings.findUnique({ where: { id: 1 } });
  if (!row) throw new HttpError(503, 'The restaurant is not set up yet.', 'SETTINGS_MISSING');
  cached = { at: Date.now(), value: toSettings(row) };
  return cached.value;
}

/** Tests and admin edits: forget the cached row. */
export function clearSettingsCache(): void {
  cached = null;
}

export function pricingOf(settings: Settings): PricingConfig {
  return {
    taxRateBps: settings.taxRateBps,
    serviceFeeCents: settings.serviceFeeCents,
    deliveryFeeCents: settings.deliveryFeeCents,
    pricesIncludeTax: settings.pricesIncludeTax,
  };
}

export function restaurantInfo(settings: Settings, now: Date = new Date()): RestaurantInfo {
  const status = computeMenuStatus(now, { opensAt: settings.opensAt, closesAt: settings.closesAt, timeZone: settings.timeZone });
  return {
    name: settings.name,
    address: settings.address,
    tableCount: settings.tableCount,
    allowCashOnDelivery: settings.allowCashOnDelivery,
    deliveryAvailable: settings.deliveryEnabled && status.isOpen,
    deliveryUntil: settings.closesAt,
    deliveryFeeCents: settings.deliveryFeeCents,
    serviceFeeCents: settings.serviceFeeCents,
    taxRateBps: settings.taxRateBps,
    pricesIncludeTax: settings.pricesIncludeTax,
    taxLabel: settings.taxLabel,
    currency: settings.currency,
    defaultPhoneCountryCode: settings.defaultPhoneCountryCode,
    enabledMobileProviders: settings.enabledMobileProviders,
    status,
    timeZone: settings.timeZone,
    deliveryEnabled: settings.deliveryEnabled,
    openingHoursText: settings.openingHoursText ?? `Daily ${settings.opensAt}–${settings.closesAt}`,
    contact: {
      phone: settings.contactPhone,
      whatsapp: settings.whatsappNumber,
      email: settings.contactEmail,
      mapsUrl: settings.googleMapsUrl,
      latitude: settings.latitude,
      longitude: settings.longitude,
    },
    social: { instagram: settings.instagramUrl, facebook: settings.facebookUrl, tiktok: settings.tiktokUrl },
    pilotMode: settings.pilotMode,
    pilotBannerText: settings.pilotBannerText,
    orderingPaused: settings.orderingPaused,
    orderingPausedReason: settings.orderingPaused ? settings.orderingPausedReason : null,
    orderingPausedUntil: settings.orderingPaused && settings.orderingPausedUntil ? settings.orderingPausedUntil.toISOString() : null,
  };
}
