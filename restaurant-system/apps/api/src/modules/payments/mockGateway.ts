/**
 * Development and test gateway (PAYMENT_GATEWAY=mock). It keeps its own "provider side" ledger in memory
 * so the real rules apply: a payment is PAID only when getStatus() (the "verify API") says so.
 *
 * Card (token flow): approves any token except "tok_fail" (declined), after a 1.2s delay. Tokens from the
 *       web app's mock tokenizer look like tok_<brand>_<last4>_<nonce>; brand and last 4 are read from them.
 * Mobile money: approved 5 seconds after the request (as if the diner confirmed on their phone);
 *       the number 0000000000 is declined.
 * Webhooks: HMAC-SHA256 of the raw body with PAYMENT_WEBHOOK_SECRET, hex, in the X-Signature header.
 *       Body: { eventId, transactionRef }. Like a real provider's, it only says "go and verify".
 * Tests can change the ledger with simulate() (e.g. "the diner approved", "the provider charged a different amount").
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { CurrencyConfig } from '@studio-cafe/shared';
import { env } from '../../config/env.js';
import type {
  ChargeInput,
  ChargeResult,
  HostedCheckoutInput,
  MobilePaymentInput,
  MobilePaymentStart,
  PaymentGateway,
  VerifiedTransaction,
  WebhookHeaders,
  WebhookNotice,
} from './gateway.js';

export const MOBILE_APPROVAL_DELAY_MS = 5000;
export const DECLINED_TOKEN = 'tok_fail';
export const DECLINED_MOBILE_NUMBER = '0000000000';

const BRANDS: Record<string, string> = { visa: 'Visa', mastercard: 'Mastercard', amex: 'American Express', discover: 'Discover' };
const TOKEN = /^tok_([a-z]+)_(\d{4})_[A-Za-z0-9]+$/;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function signWebhook(rawBody: Buffer | string): string {
  return createHmac('sha256', env.PAYMENT_WEBHOOK_SECRET).update(rawBody).digest('hex');
}

interface LedgerEntry {
  kind: 'card' | 'mobile' | 'hosted';
  id: string;
  createdAt: number;
  amountMinor: number;
  currency: string;
  phone?: string;
  /** Fixed outcome; otherwise mobile money is PENDING until MOBILE_APPROVAL_DELAY_MS has passed. */
  outcome?: { status: 'PAID' | 'FAILED' | 'PENDING'; failureReason?: string };
  cardBrand?: string | null;
  cardLast4?: string | null;
}

export class MockGateway implements PaymentGateway {
  readonly name = 'mock' as const;
  readonly cardFlow = 'token' as const;
  private readonly ledger = new Map<string, LedgerEntry>();

  constructor(private readonly options: { chargeDelayMs: number }) {}

  async createCharge({ token, reference, amountMinor, currency }: ChargeInput): Promise<ChargeResult> {
    if (this.options.chargeDelayMs) await sleep(this.options.chargeDelayMs);
    const id = `mock_${randomBytes(6).toString('hex')}`;
    const match = TOKEN.exec(token);
    const declined = token === DECLINED_TOKEN;
    this.ledger.set(reference, {
      kind: 'card',
      id,
      createdAt: Date.now(),
      amountMinor,
      currency: currency.code,
      outcome: declined ? { status: 'FAILED', failureReason: 'Your card was declined. Try another card or method.' } : { status: 'PAID' },
      cardBrand: match ? (BRANDS[match[1]] ?? 'Card') : null,
      cardLast4: match ? match[2] : null,
    });
    return declined
      ? { status: 'FAILED', providerTransactionId: id, failureReason: 'Your card was declined. Try another card or method.' }
      : { status: 'PAID', providerTransactionId: id, failureReason: null };
  }

  async createHostedCheckout({ reference, amountMinor, currency, redirectUrl }: HostedCheckoutInput): Promise<{ checkoutUrl: string }> {
    this.ledger.set(reference, { kind: 'hosted', id: `mock_${randomBytes(6).toString('hex')}`, createdAt: Date.now(), amountMinor, currency: currency.code, outcome: { status: 'PENDING' } });
    return { checkoutUrl: `${redirectUrl}${redirectUrl.includes('?') ? '&' : '?'}mock_checkout=${encodeURIComponent(reference)}` };
  }

  async requestMobilePayment({ reference, phone, amountMinor, currency }: MobilePaymentInput): Promise<MobilePaymentStart> {
    const id = `mock_${randomBytes(6).toString('hex')}`;
    this.ledger.set(reference, { kind: 'mobile', id, createdAt: Date.now(), amountMinor, currency: currency.code, phone });
    return { status: 'PENDING', authorizationUrl: null, providerTransactionId: id, failureReason: null };
  }

  async getStatus(reference: string, _providerTransactionId: string | null, _currency: CurrencyConfig): Promise<VerifiedTransaction> {
    const entry = this.ledger.get(reference);
    const base = { found: false, status: 'PENDING' as const, reference, amountMinor: null, currency: null, providerTransactionId: null, cardBrand: null, cardLast4: null, failureReason: null };
    if (!entry) return base;
    let outcome = entry.outcome;
    if (!outcome && entry.kind === 'mobile') {
      if (entry.phone?.replace(/\D/g, '').endsWith(DECLINED_MOBILE_NUMBER)) outcome = { status: 'FAILED', failureReason: 'The payment was declined on your phone.' };
      else outcome = Date.now() - entry.createdAt >= MOBILE_APPROVAL_DELAY_MS ? { status: 'PAID' } : { status: 'PENDING' };
    }
    return {
      found: true,
      status: outcome?.status ?? 'PENDING',
      reference,
      amountMinor: entry.amountMinor,
      currency: entry.currency,
      providerTransactionId: entry.id,
      cardBrand: entry.cardBrand ?? null,
      cardLast4: entry.cardLast4 ?? null,
      failureReason: outcome?.failureReason ?? null,
    };
  }

  async refund(): Promise<{ ok: boolean }> {
    return { ok: true };
  }

  verifyWebhook(rawBody: Buffer, headers: WebhookHeaders): boolean {
    const signature = headers['x-signature'];
    if (!signature || !/^[a-f0-9]{64}$/i.test(signature)) return false;
    const expected = Buffer.from(signWebhook(rawBody), 'hex');
    const received = Buffer.from(signature, 'hex');
    return expected.length === received.length && timingSafeEqual(expected, received);
  }

  parseWebhook(rawBody: Buffer): WebhookNotice | null {
    const body = JSON.parse(rawBody.toString('utf8')) as { eventId?: unknown; transactionRef?: unknown };
    if (typeof body?.eventId !== 'string' || typeof body.transactionRef !== 'string') return null;
    return { eventId: body.eventId, reference: body.transactionRef, providerTransactionId: null };
  }

  /** Tests and local demos: change what the "provider" reports for a reference. */
  simulate(reference: string, change: Partial<Pick<LedgerEntry, 'amountMinor' | 'currency'>> & { status?: 'PAID' | 'FAILED' | 'PENDING'; failureReason?: string }): void {
    const entry = this.ledger.get(reference);
    if (!entry) throw new Error(`mock gateway: unknown reference ${reference}`);
    if (change.amountMinor !== undefined) entry.amountMinor = change.amountMinor;
    if (change.currency !== undefined) entry.currency = change.currency;
    if (change.status) entry.outcome = { status: change.status, failureReason: change.failureReason };
  }
}
