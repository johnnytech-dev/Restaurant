/**
 * Error tracking with Sentry, enabled by SENTRY_DSN (off when empty).
 *
 * A minimal client for Sentry's envelope endpoint, written in-house because @sentry/node could not be
 * installed (npm registry unreachable). captureException() is the only call sites use, so swapping in
 * @sentry/node later is a one-file change.
 *
 * Privacy: request bodies are never sent for /payments and /auth; elsewhere they go through redact().
 * Query strings, cookies and headers are not sent. Tags carry only the order number and the role.
 */
import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { env } from '../config/env.js';
import { logger, pathOnly, redact } from './logger.js';

interface Dsn {
  key: string;
  host: string;
  projectId: string;
  protocol: string;
}

export function parseDsn(dsn: string | undefined): Dsn | null {
  if (!dsn) return null;
  const match = /^(https?):\/\/([^@:]+)(?::[^@]*)?@([^/]+)\/(?:.*\/)?(\d+)$/.exec(dsn.trim());
  return match ? { protocol: match[1], key: match[2], host: match[3], projectId: match[4] } : null;
}

const SCRUB_BODY = /^\/api\/(payments|auth)(\/|$)/;
const PUBLIC_ID = /^[A-Z]{2}-\d+$/i;

export interface ErrorEvent {
  event_id: string;
  timestamp: number;
  platform: 'node';
  level: 'error';
  environment: string;
  /** The deployed git commit (SENTRY_RELEASE, else Render's RENDER_GIT_COMMIT). */
  release?: string;
  exception: { values: { type: string; value: string; stacktrace?: { frames: { filename?: string; function?: string; lineno?: number }[] } }[] };
  tags: Record<string, string>;
  request?: { method: string; url: string; data?: unknown };
}

/** Builds the event Sentry receives. Exported for tests. */
export function buildEvent(error: unknown, req?: Request): ErrorEvent {
  const err = error instanceof Error ? error : new Error(String(error));
  const frames = (err.stack ?? '')
    .split('\n')
    .slice(1, 30)
    .map((line) => /at (?:(.+?) )?\(?(.+?):(\d+):\d+\)?$/.exec(line.trim()))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ function: m[1], filename: m[2], lineno: Number(m[3]) }))
    .reverse();
  const tags: Record<string, string> = {};
  if (req) {
    tags.role = req.user?.role ?? 'GUEST';
    if (req.id) tags.request_id = req.id;
    const ref = typeof req.params?.id === 'string' ? req.params.id : typeof req.params?.orderId === 'string' ? req.params.orderId : null;
    if (ref && PUBLIC_ID.test(ref)) tags.order = ref.toUpperCase();
  }
  const path = req ? pathOnly(req.originalUrl) : '';
  return {
    event_id: randomUUID().replace(/-/g, ''),
    timestamp: Date.now() / 1000,
    platform: 'node',
    level: 'error',
    environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV,
    ...(env.SENTRY_RELEASE ?? env.RENDER_GIT_COMMIT ? { release: env.SENTRY_RELEASE ?? env.RENDER_GIT_COMMIT } : {}),
    exception: { values: [{ type: err.name, value: err.message.slice(0, 500), stacktrace: frames.length ? { frames } : undefined }] },
    tags,
    request: req
      ? { method: req.method, url: path, ...(SCRUB_BODY.test(path) || req.body === undefined ? {} : { data: redact(req.body) }) }
      : undefined,
  };
}

type Transport = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<unknown>;
let transport: Transport = (url, init) => fetch(url, init);
/** Tests: replace the HTTP call. */
export const setTransport = (next: Transport) => {
  transport = next;
};

/** Reports an error to Sentry (no-op without SENTRY_DSN). Never throws. Returns the event, or null when disabled. */
export function captureException(error: unknown, req?: Request, dsn = parseDsn(env.SENTRY_DSN)): ErrorEvent | null {
  if (!dsn) return null;
  const event = buildEvent(error, req);
  const header = JSON.stringify({ event_id: event.event_id, sent_at: new Date().toISOString() });
  const body = `${header}\n${JSON.stringify({ type: 'event' })}\n${JSON.stringify(event)}`;
  void transport(`${dsn.protocol}://${dsn.host}/api/${dsn.projectId}/envelope/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-sentry-envelope',
      'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=studio-cafe-api/1.0, sentry_key=${dsn.key}`,
    },
    body,
  }).catch((e) => logger.warn('sentry delivery failed', { error: String(e) }));
  return event;
}
