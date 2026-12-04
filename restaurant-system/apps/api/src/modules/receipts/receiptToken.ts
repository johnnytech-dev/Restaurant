/**
 * Signed receipt links: /orders/:id/receipt?token=… lets a guest open their receipt without signing in.
 * token = base64url(orderId.expiresAtSeconds) + "." + base64url(HMAC-SHA256(payload, RECEIPT_LINK_SECRET)).
 * Valid for 30 days, for that one order, read-only (GET only).
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../../config/env.js';

export const RECEIPT_LINK_DAYS = 30;

/** RECEIPT_LINK_SECRET, or (development/test only) a key derived from JWT_SECRET. Production refuses to start without it. */
function secret(): string {
  return env.RECEIPT_LINK_SECRET ?? createHash('sha256').update(`receipt-link:${env.JWT_SECRET}`).digest('hex');
}

const sign = (payload: string, key = secret()) => createHmac('sha256', key).update(payload).digest('base64url');

export function createReceiptToken(orderId: string, now: Date = new Date(), days = RECEIPT_LINK_DAYS): string {
  const expires = Math.floor(now.getTime() / 1000) + days * 24 * 60 * 60;
  const payload = Buffer.from(`${orderId}.${expires}`).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export type ReceiptTokenCheck = { ok: true } | { ok: false; reason: 'invalid' | 'expired' | 'wrong_order' };

export function verifyReceiptToken(token: string, orderId: string, now: Date = new Date()): ReceiptTokenCheck {
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra !== undefined || token.length > 300) return { ok: false, reason: 'invalid' };
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, reason: 'invalid' };
  const [id, expires] = Buffer.from(payload, 'base64url').toString().split('.');
  if (!id || !/^\d+$/.test(expires ?? '')) return { ok: false, reason: 'invalid' };
  if (id !== orderId) return { ok: false, reason: 'wrong_order' };
  if (Number(expires) * 1000 < now.getTime()) return { ok: false, reason: 'expired' };
  return { ok: true };
}
