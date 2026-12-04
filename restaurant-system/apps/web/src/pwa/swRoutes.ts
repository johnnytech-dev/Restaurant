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
 * - Build assets (JS, CSS, fonts, icons): precached, cache-first.
 */
export type Strategy = 'network-only' | 'network-first' | 'stale-while-revalidate' | 'app-shell' | 'cache-first';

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
  if (url.origin !== origin) return 'network-only';
  const path = url.pathname;
  if (url.searchParams.has('token')) return path.startsWith('/api/') || req.mode !== 'navigate' ? 'network-only' : 'app-shell';
  if (path.startsWith('/socket.io')) return 'network-only';
  if (IMAGES.test(path)) return 'stale-while-revalidate';
  if (path.startsWith('/api/')) {
    if (PRIVATE_API.test(path)) return 'network-only';
    return PUBLIC_API.test(path) ? 'network-first' : 'network-only';
  }
  if (req.mode === 'navigate') return 'app-shell';
  if (path === '/sw.js' || path === '/robots.txt' || path === '/sitemap.xml') return 'network-only';
  return 'cache-first';
}

/** A response we're willing to store: OK, same-origin/basic, and not marked private or no-store. */
export function isCacheable(res: { ok: boolean; type?: string; headers: { get(name: string): string | null } }): boolean {
  if (!res.ok || (res.type && res.type !== 'basic' && res.type !== 'default')) return false;
  const cc = res.headers.get('cache-control') ?? '';
  return !/no-store|private/i.test(cc) && !res.headers.get('set-cookie');
}
