/**
 * Which caching strategy the service worker uses for a request. Pure, so it is unit-tested.
 *
 * - Never cached ("network-only"): any non-GET request, anything with an Authorization header,
 *   /api/orders, /payments, /cart, /auth, /users, /admin, /kitchen, /contact, receipt links (?token=),
 *   Socket.IO, other origins, and every API path not on the public allowlist below.
 * - Public API data (menu, restaurant info, ratings summary): network-first, cache only as an offline fallback.
 * - Menu photos: stale-while-revalidate.
 * - Page navigations: the app shell (index.html) from the precache when the network is down. The shell
 *   is the same static file for every route and holds no customer data.
 * - Google Fonts (stylesheet and font files): stale-while-revalidate in a small font cache.
 * - Page navigations: never for /api/* or file URLs (those go straight to the network).
 * - Build assets (JS, CSS, icons): precached, cache-first.
 */
export type Strategy = 'network-only' | 'network-first' | 'stale-while-revalidate' | 'font' | 'app-shell' | 'cache-first';

/** Font hosts the page loads from (index.html); the only other origins whose responses are kept. */
export const FONT_ORIGINS = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];
/** A last path segment with an extension ("/report.pdf", "/robots.txt") is a file, not an app route. */
const FILE_PATH = /\/[^/]+\.[a-z0-9]{1,8}$/i;

export interface RequestInfo {
  method: string;
  url: string;
  /** Request.mode: "navigate" for page loads. */
  mode?: string;
  hasAuthorization?: boolean;
}

/** Private API areas: never cached, whatever the method. */
export const PRIVATE_API = /^\/api\/(orders|payments|cart|auth|users|admin|kitchen|contact)(\/|$)/;
/** Public, non-personal API data that may be kept for offline browsing. */
export const PUBLIC_API = /^\/api\/(menu\/(categories|items|status)(\/|$)|menu\/items\/[^/]+$|restaurant$|ratings\/summary$)/;
const IMAGES = /^\/(images\/menu\/|api\/uploads\/)/;

export function strategyFor(req: RequestInfo, origin: string): Strategy {
  if (req.method.toUpperCase() !== 'GET') return 'network-only';
  if (req.hasAuthorization) return 'network-only';
  let url: URL;
  try {
    url = new URL(req.url, origin);
  } catch {
    return 'network-only';
  }
  if (url.origin !== origin) return FONT_ORIGINS.includes(url.origin) ? 'font' : 'network-only';
  const path = url.pathname;
  if (url.searchParams.has('token')) return path.startsWith('/api/') || req.mode !== 'navigate' ? 'network-only' : 'app-shell';
  if (path.startsWith('/socket.io')) return 'network-only';
  if (IMAGES.test(path)) return 'stale-while-revalidate';
  if (path.startsWith('/api/')) {
    if (PRIVATE_API.test(path)) return 'network-only';
    return PUBLIC_API.test(path) ? 'network-first' : 'network-only';
  }
  if (req.mode === 'navigate') return FILE_PATH.test(path) ? 'network-only' : 'app-shell';
  if (path === '/sw.js' || path === '/robots.txt' || path === '/sitemap.xml') return 'network-only';
  return 'cache-first';
}

/**
 * A response we're willing to store: OK, same-origin/basic, and not marked private or no-store.
 * allowCrossOrigin (fonts only): also CORS responses, and opaque ones (the font stylesheet is loaded without CORS).
 */
export function isCacheable(res: { ok: boolean; status?: number; type?: string; headers: { get(name: string): string | null } }, allowCrossOrigin = false): boolean {
  if (allowCrossOrigin && res.type === 'opaque') return true; // status and headers are hidden; a fixed font URL
  if (!res.ok) return false;
  if (res.type && res.type !== 'basic' && res.type !== 'default' && !(allowCrossOrigin && res.type === 'cors')) return false;
  const cc = res.headers.get('cache-control') ?? '';
  return !/no-store|private/i.test(cc) && !res.headers.get('set-cookie');
}
