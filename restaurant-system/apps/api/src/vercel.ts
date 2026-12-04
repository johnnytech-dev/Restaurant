/**
 * Vercel entry: the whole Express API as one serverless function (api/index.mjs at the repo root re-exports
 * this). Differences from server.ts:
 * - No Socket.IO: the website runs in polling mode (VITE_REALTIME=polling) and refreshes every few seconds.
 * - No timers: scheduled jobs run through /api/cron/* (and expiry also lazily, see utils/cron.ts).
 * - Requests arrive through the rewrites in vercel.json: /api/:path* -> /api?__p=api/:path*. The original path
 *   is restored here, so Express routes exactly as on a normal server.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from './app.js';

const app = createApp();

/** Restores the original URL (/api/menu/items?category=x) from the rewrite's __p parameter. */
export function originalUrl(url: string): string {
  const parsed = new URL(url, 'http://local');
  const path = parsed.searchParams.get('__p');
  if (path === null) return url;
  parsed.searchParams.delete('__p');
  const query = parsed.searchParams.toString();
  return `/${path.replace(/^\/+/, '')}${query ? `?${query}` : ''}`;
}

export default function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  req.url = originalUrl(req.url ?? '/');
  // Vercel's Node helpers may define a lazy req.body getter; Express's parsers (and the raw-body webhook
  // signature check) must read the stream themselves, so make body a plain writable property.
  try {
    Object.defineProperty(req, 'body', { value: undefined, writable: true, configurable: true, enumerable: true });
  } catch {
    // not configurable: set NODEJS_HELPERS=0 in the Vercel project (docs/DEPLOY_VERCEL.md)
  }
  return app(req as never, res as never);
}
