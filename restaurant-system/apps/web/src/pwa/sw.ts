/**
 * Service worker (built to /sw.js by pwa.plugin.ts, production builds only).
 * Hand-written because vite-plugin-pwa / Workbox could not be installed (npm registry unreachable);
 * it follows the same strategies (see swRoutes.ts for what is and isn't cached).
 *
 * Updates: a new worker waits until the page asks it to take over ("New version available. Refresh").
 */
import { isCacheable, strategyFor } from './swRoutes';

declare const __SW_VERSION__: string;
declare const __PRECACHE__: string[];

/* Minimal worker typings (the web app's tsconfig uses the DOM lib, not "webworker"). */
interface ExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}
interface FetchEvent extends ExtendableEvent {
  request: Request;
  respondWith(response: Promise<Response> | Response): void;
}
interface WorkerScope {
  location: Location;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
  addEventListener(type: 'install' | 'activate', listener: (event: ExtendableEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: FetchEvent) => void): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
}

const PRECACHE = `studio-cafe-precache-${__SW_VERSION__}`;
const IMAGES = 'studio-cafe-images-v1';
const API = 'studio-cafe-api-v1';
const FONTS = 'studio-cafe-fonts-v1';
const MAX_IMAGES = 80;
const MAX_FONTS = 20;
const MAX_API = 40;
const API_TIMEOUT_MS = 4000;

const scope = self as unknown as WorkerScope;
const origin = scope.location.origin;

async function trim(cacheName: string, max: number) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((k) => cache.delete(k)));
}

async function put(cacheName: string, request: Request, response: Response, max: number) {
  if (!isCacheable(response, cacheName === FONTS)) return;
  const cache = await caches.open(cacheName);
  await cache.put(request, response);
  void trim(cacheName, max);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

async function networkFirst(request: Request): Promise<Response> {
  try {
    const response = await withTimeout(fetch(request), API_TIMEOUT_MS);
    void put(API, request, response.clone(), MAX_API);
    return response;
  } catch (error) {
    const cached = await caches.match(request, { cacheName: API, ignoreVary: true });
    if (cached) return cached;
    throw error;
  }
}

async function staleWhileRevalidate(request: Request, cacheName = IMAGES, max = MAX_IMAGES): Promise<Response> {
  const cached = await caches.match(request, { cacheName, ignoreVary: true });
  const network = fetch(request).then((response) => {
    void put(cacheName, request, response.clone(), max);
    return response;
  });
  if (cached) {
    network.catch(() => undefined);
    return cached;
  }
  return network;
}

async function appShell(request: Request): Promise<Response> {
  try {
    return await fetch(request);
  } catch {
    const shell = await caches.match('/index.html', { cacheName: PRECACHE, ignoreVary: true });
    if (shell) return shell;
    // Nothing cached yet (first visit cut short): a small branded "You're offline" page with Try again.
    const offline = await caches.match('/offline.html', { cacheName: PRECACHE, ignoreVary: true });
    if (offline) return offline;
    throw new Error('offline and no app shell cached');
  }
}

async function cacheFirst(request: Request): Promise<Response> {
  // ignoreVary: build files are static, and module scripts carry an Origin header the precache request didn't.
  const cached = await caches.match(request, { cacheName: PRECACHE, ignoreVary: true });
  return cached ?? fetch(request);
}

scope.addEventListener('install', (event) => {
  event.waitUntil(caches.open(PRECACHE).then((cache) => cache.addAll(__PRECACHE__)));
});

scope.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([PRECACHE, IMAGES, API, FONTS]);
      // Caches are per site, so anything not current is ours and stale (older versions, or names from before the rename).
      for (const name of await caches.keys()) if (!keep.has(name)) await caches.delete(name);
      await scope.clients.claim();
    })(),
  );
});

scope.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type === 'SKIP_WAITING') void scope.skipWaiting();
});

scope.addEventListener('fetch', (event) => {
  const { request } = event;
  const strategy = strategyFor({ method: request.method, url: request.url, mode: request.mode, hasAuthorization: request.headers.has('authorization') }, origin);
  if (strategy === 'network-only') return; // the browser handles it; nothing is stored
  if (strategy === 'network-first') event.respondWith(networkFirst(request));
  else if (strategy === 'stale-while-revalidate') event.respondWith(staleWhileRevalidate(request));
  else if (strategy === 'font') event.respondWith(staleWhileRevalidate(request, FONTS, MAX_FONTS));
  else if (strategy === 'app-shell') event.respondWith(appShell(request));
  else event.respondWith(cacheFirst(request));
});
