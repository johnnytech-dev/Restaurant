/** Restaurant facts: address, hours, open/closed, delivery, fees, contact details and social links (GET /restaurant). */
import { computeMenuStatus, DEFAULT_CURRENCY_CONFIG, DEFAULT_PRICING, MobileProvider, type RestaurantInfo } from '@studio-cafe/shared';
import { useEffect, useState } from 'react';
import { apiClient } from '@/lib/apiClient';
import { MOCK_ALWAYS_OPEN, USE_MOCK_API } from '@/lib/config';

import { BRAND } from '@studio-cafe/shared';
/** Mirrors the seeded restaurant_settings row (20 tables, open 11:00-22:00, delivery until close, UGX, 18% VAT on top). */
function mockInfo(now = new Date()): RestaurantInfo {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const status = MOCK_ALWAYS_OPEN
    ? { ...computeMenuStatus(now, { opensAt: '00:00', closesAt: '00:00', timeZone }), opensAt: '11:00', closesAt: '22:00' }
    : computeMenuStatus(now, { opensAt: '11:00', closesAt: '22:00', timeZone });
  return {
    name: BRAND.name,
    address: 'Plot 1469 Ggaba Road, Kampala',
    tableCount: 20,
    allowCashOnDelivery: false,
    deliveryAvailable: MOCK_ALWAYS_OPEN || status.isOpen,
    deliveryUntil: '22:00',
    ...DEFAULT_PRICING,
    taxLabel: 'VAT',
    currency: DEFAULT_CURRENCY_CONFIG,
    defaultPhoneCountryCode: '+256',
    enabledMobileProviders: [MobileProvider.MTN, MobileProvider.AIRTEL],
    status,
    timeZone,
    deliveryEnabled: true,
    openingHoursText: 'Daily 11:00-22:00',
    // Same as the real settings (migrations 11–13): address, phone, WhatsApp, email and Maps link set; socials not yet.
    contact: {
      phone: '+256709477864',
      whatsapp: '+256709477864',
      email: 'onyangojohnsteven@gmail.com',
      mapsUrl: 'https://www.google.com/maps/place/Cavendish+University+Uganda/@0.3012101,32.5909108,17z/data=!3m1!4b1!4m6!3m5!1s0x177dbc67ddc9e6ad:0x8814787937ee280!8m2!3d0.3012047!4d32.5934857!16s%2Fm%2F0hhrqq7',
      latitude: 0.301205,
      longitude: 32.593486,
    },
    social: { instagram: null, facebook: null, tiktok: null },
  };
}

const fetchInfo = (): Promise<RestaurantInfo> => (USE_MOCK_API ? Promise.resolve(mockInfo()) : apiClient.get<RestaurantInfo>('/restaurant'));

/** One request shared by everything on screen (footer, pages, JSON-LD), refreshed after 60 s like the API's cache header. */
let cache: { at: number; promise: Promise<RestaurantInfo> } | null = null;
const CACHE_MS = 60_000;

export const restaurantApi = {
  get: (): Promise<RestaurantInfo> => {
    if (!cache || Date.now() - cache.at > CACHE_MS) {
      const promise = fetchInfo();
      cache = { at: Date.now(), promise };
      promise.catch(() => {
        if (cache?.promise === promise) cache = null; // retry next time
      });
    }
    return cache.promise;
  },
  /** Tests: forget the cached value. */
  clearCache: () => {
    cache = null;
  },
};

export function useRestaurantInfo(): RestaurantInfo | null {
  const [info, setInfo] = useState<RestaurantInfo | null>(null);
  useEffect(() => {
    restaurantApi.get().then(setInfo, () => undefined);
  }, []);
  return info;
}
