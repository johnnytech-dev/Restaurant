/**
 * Privacy-friendly analytics wrapper. Provider from VITE_ANALYTICS_PROVIDER (none | plausible | ga4)
 * and VITE_ANALYTICS_ID (Plausible domain or GA4 measurement id).
 *
 * - Nothing loads or is sent until the visitor accepts the consent banner (stored per device).
 * - Only known events with allowlisted properties are sent; values that look like a phone number,
 *   email or card number are dropped, and page URLs lose their query strings and ids.
 * - Never sends names, phone numbers, emails or card data.
 */
import { create } from 'zustand';

export type AnalyticsProvider = 'none' | 'plausible' | 'ga4';

export const ANALYTICS_EVENTS = {
  menu_item_viewed: ['item_id', 'category'],
  add_to_cart: ['item_id', 'quantity', 'value_cents'],
  checkout_started: ['item_count', 'value_cents', 'fulfillment'],
  payment_method_selected: ['method'],
  payment_succeeded: ['method', 'value_cents'],
  payment_failed: ['method', 'reason'],
  order_completed: ['fulfillment', 'value_cents'],
  rating_submitted: ['rating'],
  reorder_clicked: ['added', 'skipped'],
  qr_table_scanned: ['table'],
  /** Installable app: the browser's install dialog was shown (source: card, footer, account). */
  pwa_install_prompted: ['source'],
  pwa_installed: [],
  /** The install card was closed, or the browser dialog was cancelled. */
  pwa_install_dismissed: ['source'],
} as const;
export type AnalyticsEvent = keyof typeof ANALYTICS_EVENTS;
type Props = Record<string, string | number | boolean>;

export type Consent = 'granted' | 'denied' | null;
export const CONSENT_KEY = 'studio-cafe.analyticsConsent';

function readConsent(): Consent {
  try {
    const v = window.localStorage.getItem(CONSENT_KEY);
    return v === 'granted' || v === 'denied' ? v : null;
  } catch {
    return null;
  }
}

interface AnalyticsState {
  provider: AnalyticsProvider;
  id: string;
  consent: Consent;
}

const envProvider = (import.meta.env.VITE_ANALYTICS_PROVIDER ?? 'none') as string;
export const useAnalyticsStore = create<AnalyticsState>(() => ({
  provider: envProvider === 'plausible' || envProvider === 'ga4' ? envProvider : 'none',
  id: (import.meta.env.VITE_ANALYTICS_ID ?? '') as string,
  consent: typeof window === 'undefined' ? null : readConsent(),
}));

/** What actually leaves the browser. Replaced in tests. */
export type AnalyticsTransport = (kind: 'pageview' | 'event', name: string, props: Props) => void;

let loaded = false;
const defaultTransport: AnalyticsTransport = (kind, name, props) => {
  const { provider, id } = useAnalyticsStore.getState();
  const w = window as unknown as { plausible?: (...a: unknown[]) => void; gtag?: (...a: unknown[]) => void };
  if (provider === 'plausible') {
    if (kind === 'pageview') w.plausible?.('pageview', { u: `${window.location.origin}${name}` });
    else w.plausible?.(name, { props });
  } else if (provider === 'ga4') {
    if (kind === 'pageview') w.gtag?.('event', 'page_view', { page_path: name, page_location: `${window.location.origin}${name}` });
    else w.gtag?.('event', name, props);
  }
  void id;
};
let transport: AnalyticsTransport = defaultTransport;

/** Tests: configure the provider and capture what would be sent. */
export function configureAnalytics(options: { provider: AnalyticsProvider; id?: string; transport?: AnalyticsTransport | null }) {
  useAnalyticsStore.setState({ provider: options.provider, id: options.id ?? 'test' });
  transport = options.transport ?? defaultTransport;
  loaded = false;
}

const enabled = () => {
  const { provider, consent } = useAnalyticsStore.getState();
  return provider !== 'none' && consent === 'granted';
};

/** Loads the provider's script (after consent only). */
function load() {
  if (loaded || !enabled() || transport !== defaultTransport) {
    if (enabled()) loaded = true;
    return;
  }
  loaded = true;
  const { provider, id } = useAnalyticsStore.getState();
  const script = document.createElement('script');
  script.async = true;
  if (provider === 'plausible') {
    script.src = 'https://plausible.io/js/script.manual.js';
    script.dataset.domain = id;
    const w = window as unknown as { plausible?: { q?: unknown[] } & ((...a: unknown[]) => void) };
    w.plausible =
      w.plausible ??
      Object.assign((...args: unknown[]) => ((w.plausible!.q = w.plausible!.q ?? []).push(args)), { q: [] as unknown[] });
  } else {
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
    const w = window as unknown as { dataLayer: unknown[]; gtag: (...a: unknown[]) => void };
    w.dataLayer = w.dataLayer ?? [];
    // eslint-disable-next-line prefer-rest-params
    w.gtag = function gtag() {
      // GA4 reads the arguments object itself.
      // eslint-disable-next-line prefer-rest-params
      w.dataLayer.push(arguments);
    };
    w.gtag('js', new Date());
    w.gtag('config', id, { send_page_view: false, anonymize_ip: true, allow_google_signals: false, allow_ad_personalization_signals: false });
  }
  document.head.appendChild(script);
}

export function setConsent(consent: 'granted' | 'denied') {
  try {
    window.localStorage.setItem(CONSENT_KEY, consent);
  } catch {
    // remembered for this page only
  }
  useAnalyticsStore.setState({ consent });
  if (consent === 'granted') load();
}

const LOOKS_PERSONAL = /@|\d[\d\s()+-]{6,}\d/; // emails, phone and card numbers
const SAFE_STRING = /^[A-Za-z0-9 _\-.:/]{1,60}$/;

/** Keeps only the event's allowlisted properties with safe values. Exported for tests. */
export function sanitizeProps(event: AnalyticsEvent, props: Record<string, unknown> = {}): Props {
  const out: Props = {};
  for (const key of ANALYTICS_EVENTS[event] as readonly string[]) {
    const value = props[key];
    if (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e12) out[key] = value;
    else if (typeof value === 'boolean') out[key] = value;
    else if (typeof value === 'string' && SAFE_STRING.test(value) && !LOOKS_PERSONAL.test(value)) out[key] = value;
  }
  return out;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
/** "/orders/3f2c…/receipt?token=…" -> "/orders/:id/receipt". Exported for tests. */
export const sanitizePath = (path: string) => path.split(/[?#]/)[0].replace(UUID, ':id').replace(/\/[A-Z]{2}-\d+/gi, '/:order');

export function trackPageView(path: string) {
  if (!enabled()) return;
  load();
  transport('pageview', sanitizePath(path), {});
}

export function track(event: AnalyticsEvent, props?: Record<string, unknown>) {
  if (!enabled()) return;
  load();
  transport('event', event, sanitizeProps(event, props));
}

export const useConsentNeeded = () => useAnalyticsStore((s) => s.provider !== 'none' && s.consent === null);
