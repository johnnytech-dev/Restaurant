/**
 * The restaurant's currency and tax presentation, loaded once from GET /restaurant
 * (restaurant_settings.currency_*, locale, tax_label, prices_include_tax) and used by every formatter.
 * Until it loads, the defaults match the database defaults (UGX, 0 decimals, en-UG, VAT on top).
 */
import { DEFAULT_CURRENCY_CONFIG, MobileProvider, type CurrencyConfig } from '@studio-cafe/shared';
import { Fragment, useEffect, type ReactNode } from 'react';
import { create } from 'zustand';
import { restaurantApi } from '@/features/restaurant/restaurantService';

export interface CurrencySettings {
  currency: CurrencyConfig;
  taxLabel: string;
  pricesIncludeTax: boolean;
  taxRateBps: number;
  defaultPhoneCountryCode: string;
  enabledMobileProviders: MobileProvider[];
}

export const DEFAULT_CURRENCY_SETTINGS: CurrencySettings = {
  currency: DEFAULT_CURRENCY_CONFIG,
  taxLabel: 'VAT',
  pricesIncludeTax: false,
  taxRateBps: 1800,
  defaultPhoneCountryCode: '+256',
  enabledMobileProviders: [MobileProvider.MTN, MobileProvider.AIRTEL],
};

export const useCurrencyStore = create<CurrencySettings>(() => DEFAULT_CURRENCY_SETTINGS);

/** Current settings for non-React code (formatters). */
export const currencySettings = () => useCurrencyStore.getState();

export function useCurrency(): CurrencySettings {
  return useCurrencyStore();
}

/** "VAT (18%)" or "VAT included (18%)". */
export function taxLineLabel(rateBps: number, included: boolean, label = currencySettings().taxLabel): string {
  const pct = `${Number((rateBps / 100).toFixed(2))}%`;
  return included ? `${label} included (${pct})` : `${label} (${pct})`;
}

/**
 * Loads the settings once and re-renders the app if they differ from the defaults (a key change),
 * so every formatted amount and date uses the restaurant's currency and locale.
 */
export function CurrencyProvider({ children }: { children: ReactNode }) {
  const settings = useCurrencyStore();
  useEffect(() => {
    let live = true;
    restaurantApi.get().then(
      (info) => {
        if (!live) return;
        useCurrencyStore.setState({
          currency: info.currency ?? DEFAULT_CURRENCY_CONFIG,
          taxLabel: info.taxLabel ?? 'VAT',
          pricesIncludeTax: info.pricesIncludeTax ?? false,
          taxRateBps: info.taxRateBps,
          defaultPhoneCountryCode: info.defaultPhoneCountryCode ?? '+256',
          enabledMobileProviders: info.enabledMobileProviders ?? DEFAULT_CURRENCY_SETTINGS.enabledMobileProviders,
        });
      },
      () => undefined, // offline: keep the defaults
    );
    return () => {
      live = false;
    };
  }, []);
  const key = `${settings.currency.code}|${settings.currency.decimals}|${settings.currency.locale}|${settings.currency.symbol}`;
  return <Fragment key={key}>{children}</Fragment>;
}
