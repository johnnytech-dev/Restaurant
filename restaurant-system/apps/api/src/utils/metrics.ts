/**
 * Business metrics. Each event is one JSON log line ({"msg":"metric","name":"payment_failed",...}) that a
 * log tool can count and alert on (docs/ALERTS.md), plus an in-process counter served by GET /metrics in
 * Prometheus text format (only when METRICS_TOKEN is set; Bearer token). Labels never carry personal or
 * payment data: only names like the payment method or the gateway.
 */
import { timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { env } from '../config/env.js';
import { logger } from './logger.js';

export type MetricName =
  | 'order_created'
  | 'payment_succeeded'
  | 'payment_failed'
  | 'payment_verification_mismatch'
  | 'webhook_signature_failed'
  | 'webhook_processing_failed'
  | 'sms_sent'
  | 'sms_failed'
  | 'sms_blocked_budget'
  | 'db_error'
  | 'auth_lockout';

type Labels = Record<string, string>;
const counters = new Map<string, number>();
let confirmSum = 0;
let confirmCount = 0;

const key = (name: string, labels: Labels) => {
  const parts = Object.entries(labels)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}="${v.replace(/["\\\n]/g, '_')}"`);
  return parts.length ? `${name}{${parts.join(',')}}` : name;
};

/** Counts one event and logs it. `confirmSeconds`: order placed -> payment confirmed. */
export function metric(name: MetricName, labels: Labels = {}, extra: { confirmSeconds?: number } = {}): void {
  const k = key(`studio_cafe_${name}_total`, labels);
  counters.set(k, (counters.get(k) ?? 0) + 1);
  if (extra.confirmSeconds !== undefined && Number.isFinite(extra.confirmSeconds)) {
    confirmSum += extra.confirmSeconds;
    confirmCount++;
  }
  logger.info('metric', { name, ...labels, ...(extra.confirmSeconds !== undefined ? { confirm_seconds: Math.round(extra.confirmSeconds) } : {}) });
}

export function metricsText(): string {
  const lines: string[] = [];
  const names = new Set([...counters.keys()].map((k) => k.split('{')[0]));
  for (const name of [...names].sort()) {
    lines.push(`# TYPE ${name} counter`);
    for (const [k, v] of counters) if (k.split('{')[0] === name) lines.push(`${k} ${v}`);
  }
  lines.push('# TYPE studio_cafe_confirm_seconds summary', `studio_cafe_confirm_seconds_sum ${confirmSum}`, `studio_cafe_confirm_seconds_count ${confirmCount}`);
  lines.push('# TYPE studio_cafe_process_uptime_seconds gauge', `studio_cafe_process_uptime_seconds ${Math.round(process.uptime())}`);
  return `${lines.join('\n')}\n`;
}

/** Tests */
export function resetMetrics(): void {
  counters.clear();
  confirmSum = 0;
  confirmCount = 0;
}

/** GET /metrics: 404 unless METRICS_TOKEN is set; then requires Authorization: Bearer <METRICS_TOKEN>. */
export const metricsRoute: RequestHandler = (req, res) => {
  const token = env.METRICS_TOKEN;
  if (!token) return void res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
  const sent = Buffer.from((req.headers.authorization ?? '').replace(/^Bearer /, ''));
  const expected = Buffer.from(token);
  if (sent.length !== expected.length || !timingSafeEqual(sent, expected)) {
    return void res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Missing or wrong metrics token' } });
  }
  res.setHeader('Cache-Control', 'no-store');
  res.type('text/plain; version=0.0.4').send(metricsText());
};
