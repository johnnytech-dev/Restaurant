/**
 * Error tracking for the website with Sentry, enabled by VITE_SENTRY_DSN (off when empty).
 * A minimal client for Sentry's envelope endpoint, written in-house because @sentry/react could not be
 * installed (npm registry unreachable); swap it in later behind captureException().
 *
 * Sent: error type, message and stack, the page path (no query string), and two tags: the signed-in
 * role and the order number being viewed. Never names, phone numbers, emails, tokens or card data.
 */
import { getSession } from '@/features/auth/hooks/useAuth';
import { sanitizePath } from './analytics';

interface Dsn {
  protocol: string;
  key: string;
  host: string;
  projectId: string;
}

export function parseDsn(dsn: string | undefined): Dsn | null {
  const match = dsn ? /^(https?):\/\/([^@:]+)(?::[^@]*)?@([^/]+)\/(?:.*\/)?(\d+)$/.exec(dsn.trim()) : null;
  return match ? { protocol: match[1], key: match[2], host: match[3], projectId: match[4] } : null;
}

let dsn = parseDsn(import.meta.env.VITE_SENTRY_DSN as string | undefined);
let orderTag: string | null = null;
type Transport = (url: string, body: string) => void;
let transport: Transport = (url, body) => {
  void fetch(url, { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'text/plain;charset=UTF-8' } }).catch(() => undefined);
};

/** Tests: set the DSN and capture what would be sent. */
export function configureErrorTracking(options: { dsn?: string; transport?: Transport }) {
  dsn = parseDsn(options.dsn);
  if (options.transport) transport = options.transport;
}

/** The order number on screen (e.g. "SC-8001"), attached to errors as a tag. */
export function setOrderTag(publicId: string | null) {
  orderTag = publicId && /^[A-Z]{2}-\d+$/i.test(publicId) ? publicId.toUpperCase() : null;
}

const scrub = (text: string) => text.replace(/[?&](token|code|otp)=[^&\s]+/gi, '').replace(/\+?\d[\d\s()-]{7,}\d/g, '[number]').replace(/[^\s@]+@[^\s@]+/g, '[email]');

/**
 * Stack lines -> Sentry frames (oldest first), so the uploaded source maps can show the original
 * TypeScript. Chrome/Edge: "at fn (https://site/assets/index-abc.js:1:2345)"; Firefox/Safari: "fn@https://…:1:2345".
 * File URLs keep only origin + path (no query strings).
 */
export function parseFrames(stack: string | undefined): { filename: string; abs_path: string; function: string; lineno: number; colno: number; in_app: boolean }[] {
  if (!stack) return [];
  const frames = [];
  for (const line of stack.split('\n').slice(0, 50)) {
    const m = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/.exec(line) ?? /^\s*(.*?)@(.+?):(\d+):(\d+)\s*$/.exec(line);
    if (!m) continue;
    const url = m[2].split('?')[0];
    frames.push({ filename: url, abs_path: url, function: scrub(m[1] || '?').slice(0, 200), lineno: Number(m[3]), colno: Number(m[4]), in_app: url.includes('/assets/') || url.includes('/src/') });
  }
  return frames.reverse();
}

export function buildEvent(error: unknown) {
  const err = error instanceof Error ? error : new Error(String(error));
  const tags: Record<string, string> = { role: getSession()?.user.role ?? 'GUEST' };
  if (orderTag) tags.order = orderTag;
  const frames = parseFrames(err.stack);
  const release = import.meta.env.VITE_SENTRY_RELEASE as string | undefined;
  return {
    event_id: crypto.randomUUID().replace(/-/g, ''),
    timestamp: Date.now() / 1000,
    platform: 'javascript',
    level: 'error',
    environment: (import.meta.env.VITE_SENTRY_ENVIRONMENT as string | undefined) ?? import.meta.env.MODE,
    ...(release ? { release } : {}),
    request: { url: `${window.location.origin}${sanitizePath(window.location.pathname)}` },
    exception: { values: [{ type: err.name, value: scrub(err.message).slice(0, 500), stacktrace: frames.length ? { frames } : undefined }] },
    tags,
  };
}

/** Reports an error (no-op without VITE_SENTRY_DSN). Never throws. */
export function captureException(error: unknown): void {
  if (!dsn) return;
  try {
    const event = buildEvent(error);
    // The key goes in the query string so the request is a "simple" CORS request.
    const url = `${dsn.protocol}://${dsn.host}/api/${dsn.projectId}/envelope/?sentry_version=7&sentry_key=${dsn.key}&sentry_client=studio-cafe-web%2F1.0`;
    transport(url, `${JSON.stringify({ event_id: event.event_id, sent_at: new Date().toISOString() })}\n${JSON.stringify({ type: 'event' })}\n${JSON.stringify(event)}`);
  } catch {
    // never let error reporting break the page
  }
}

/** Uncaught errors and rejected promises. Call once at startup. */
export function initErrorTracking() {
  window.addEventListener('error', (e) => captureException(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => captureException(e.reason));
}
