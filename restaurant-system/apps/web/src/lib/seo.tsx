/**
 * Per-page <head>: title ("{Page} | Studio Cafe"), description, canonical URL, robots (noindex for
 * private screens), Open Graph / Twitter text, and optional JSON-LD. Restores the defaults on unmount.
 *
 * This is a small in-house equivalent of react-helmet-async (the npm registry was unreachable when it was
 * added). Every page goes through <Seo>, so switching to Helmet later only changes this file.
 */
import type { RestaurantInfo } from '@studio-cafe/shared';
import { useEffect } from 'react';

import { BRAND } from '@studio-cafe/shared';
export const SITE_NAME = BRAND.name;
export const DEFAULT_TITLE = `${SITE_NAME} | Seasonal plates, order online`;
export const DEFAULT_DESCRIPTION =
  `Order from ${BRAND.name} at your table, for pickup or delivery. Seasonal plates, small-batch brews and live order tracking.`;

/** Public origin for canonical links: VITE_SITE_URL when set, otherwise the current origin. */
export function siteUrl(): string {
  const configured = (import.meta.env.VITE_SITE_URL as string | undefined)?.replace(/\/+$/, '');
  return configured || (typeof window === 'undefined' ? '' : window.location.origin);
}

export const pageTitle = (title?: string) => (title ? `${title} | ${SITE_NAME}` : DEFAULT_TITLE);

interface SeoProps {
  /** Page name, e.g. "Menu". Omit for the home title. */
  title?: string;
  description?: string;
  /** Path for the canonical URL, e.g. "/menu". Defaults to the current path. */
  path?: string;
  /** Keep this page out of search results (cart, checkout, orders, kitchen, admin…). */
  noindex?: boolean;
  /** Structured data, e.g. the Restaurant schema. */
  jsonLd?: Record<string, unknown> | null;
}

function upsert(selector: string, create: () => HTMLElement, apply: (el: HTMLElement) => void) {
  let el = document.head.querySelector<HTMLElement>(selector);
  if (!el) {
    el = create();
    document.head.appendChild(el);
  }
  apply(el);
}

const meta = (attr: 'name' | 'property', key: string, content: string) =>
  upsert(
    `meta[${attr}="${key}"]`,
    () => document.createElement('meta'),
    (el) => {
      el.setAttribute(attr, key);
      el.setAttribute('content', content);
    },
  );

export function Seo({ title, description = DEFAULT_DESCRIPTION, path, noindex = false, jsonLd }: SeoProps) {
  const fullTitle = pageTitle(title);
  const json = jsonLd ? JSON.stringify(jsonLd) : '';

  useEffect(() => {
    const url = `${siteUrl()}${path ?? window.location.pathname}`;
    document.title = fullTitle;
    meta('name', 'description', description);
    meta('name', 'robots', noindex ? 'noindex, nofollow' : 'index, follow');
    meta('property', 'og:title', fullTitle);
    meta('property', 'og:description', description);
    meta('property', 'og:url', url);
    meta('name', 'twitter:title', fullTitle);
    meta('name', 'twitter:description', description);
    upsert(
      'link[rel="canonical"]',
      () => Object.assign(document.createElement('link'), { rel: 'canonical' }),
      (el) => el.setAttribute('href', url),
    );

    let script: HTMLScriptElement | null = null;
    if (json) {
      script = document.createElement('script');
      script.type = 'application/ld+json';
      script.dataset.seo = 'jsonld';
      script.textContent = json;
      document.head.appendChild(script);
    }
    return () => {
      script?.remove();
      document.title = DEFAULT_TITLE;
      meta('name', 'robots', 'index, follow');
      meta('name', 'description', DEFAULT_DESCRIPTION);
    };
  }, [fullTitle, description, path, noindex, json]);

  return null;
}

const ALL_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** schema.org Restaurant, filled from GET /restaurant. Fields that aren't configured are left out. */
export function restaurantJsonLd(info: RestaurantInfo): Record<string, unknown> {
  const base = siteUrl();
  const social = info.social ? [info.social.instagram, info.social.facebook, info.social.tiktok].filter(Boolean) : [];
  const contact = info.contact;
  return {
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    name: info.name,
    url: `${base}/`,
    image: `${base}/og-image.png`,
    logo: `${base}/icon-512.png`,
    menu: `${base}/menu`,
    hasMenu: `${base}/menu`,
    ...(info.address ? { address: { '@type': 'PostalAddress', streetAddress: info.address } } : {}),
    ...(contact?.phone ? { telephone: contact.phone } : {}),
    ...(contact?.email ? { email: contact.email } : {}),
    ...(contact?.latitude != null && contact.longitude != null
      ? { geo: { '@type': 'GeoCoordinates', latitude: contact.latitude, longitude: contact.longitude } }
      : {}),
    ...(contact?.mapsUrl ? { hasMap: contact.mapsUrl } : {}),
    openingHoursSpecification: [{ '@type': 'OpeningHoursSpecification', dayOfWeek: ALL_DAYS, opens: info.status.opensAt, closes: info.status.closesAt }],
    acceptsReservations: false,
    currenciesAccepted: 'UGX',
    ...(social.length ? { sameAs: social } : {}),
  };
}
