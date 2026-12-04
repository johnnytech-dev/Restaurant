/**
 * Structured JSON logs (one line per event) with request IDs. Never logs request bodies, query strings,
 * card data, OTP codes, passwords or tokens: anything under a sensitive key is replaced with "[redacted]".
 * Silent in tests.
 */
import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import { env } from '../config/env.js';

type Level = 'debug' | 'info' | 'warn' | 'error';

const SENSITIVE_KEY = /pass(word)?|otp|^code$|token|secret|authorization|cookie|card|cvc|cvv|pan|pin|number|phone|email|signature/i;
const MAX_DEPTH = 4;

/** Deep copy with sensitive keys replaced. Safe for logs and error reports. */
export function redact(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[…]';
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  if (value instanceof Error) return { name: value.name, message: value.message };
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) out[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : redact(v, depth + 1);
  return out;
}

/** The path without its query string (query strings can hold receipt tokens). */
export const pathOnly = (url: string): string => url.split('?')[0];

export interface LogSink {
  write(line: string): void;
}
let sink: LogSink = { write: (line) => process.stdout.write(`${line}\n`) };
/** Tests: capture log lines. */
export function setLogSink(next: LogSink | null) {
  sink = next ?? { write: (line) => process.stdout.write(`${line}\n`) };
}

function log(level: Level, msg: string, fields: Record<string, unknown> = {}) {
  if (env.NODE_ENV === 'test' && !testCapture) return;
  sink.write(JSON.stringify({ level, time: new Date().toISOString(), msg, ...(redact(fields) as object) }));
}
let testCapture = false;
export const captureLogsInTests = (on: boolean) => {
  testCapture = on;
};

export const logger = {
  debug: (msg: string, fields?: Record<string, unknown>) => env.NODE_ENV === 'development' && log('debug', msg, fields),
  info: (msg: string, fields?: Record<string, unknown>) => log('info', msg, fields),
  warn: (msg: string, fields?: Record<string, unknown>) => log('warn', msg, fields),
  error: (msg: string, fields?: Record<string, unknown>) => log('error', msg, fields),
};

declare module 'express-serve-static-core' {
  interface Request {
    /** Request ID: from a trusted-looking X-Request-Id header, or a new UUID. Echoed in the response. */
    id: string;
  }
}

const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

/** Assigns a request ID and writes one "request" log line when the response finishes. */
export const requestLogger: RequestHandler = (req, res, next) => {
  const incoming = req.get('x-request-id');
  req.id = incoming && REQUEST_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader('X-Request-Id', req.id);
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
    const level: Level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
    log(level, 'request', {
      requestId: req.id,
      method: req.method,
      path: pathOnly(req.originalUrl),
      status: res.statusCode,
      durationMs: Math.round(durationMs * 10) / 10,
      role: req.user?.role ?? 'GUEST',
    });
  });
  next();
};
