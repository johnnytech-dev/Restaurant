/**
 * Flutterwave (v3 API) gateway, selected with PAYMENT_GATEWAY=flutterwave.
 * Written against developer.flutterwave.com as read on 2026-12-04:
 *
 * - Auth: `Authorization: Bearer <secret key>`. Test and live use the same host; test keys contain "_TEST".
 * - Card: hosted checkout. POST /payments { tx_ref, amount, currency, redirect_url, customer{email, name,
 *   phonenumber}, customizations{title}, payment_options } -> data.link. The diner enters the card on
 *   Flutterwave's page; our server never sees card numbers. Flutterwave then redirects to redirect_url
 *   with ?status&tx_ref&transaction_id, which we treat only as a hint to verify.
 * - Mobile money Uganda: POST /charges?type=mobile_money_uganda { tx_ref, amount, currency: "UGX", email,
 *   phone_number, network: "MTN" | "AIRTEL", fullname } -> meta.authorization { mode: "redirect", redirect }.
 *   The documented response has no data object, so later lookups go by tx_ref.
 * - Verify: GET /transactions/{id}/verify, or GET /transactions/verify_by_reference?tx_ref=… when we have
 *   no Flutterwave id yet. data.status is "successful" | "failed" | "pending".
 * - Webhooks: Flutterwave sends the "Secret hash" set in the dashboard in the `verif-hash` header (a shared
 *   secret, not an HMAC). Body { event: "charge.completed", data: { id, tx_ref, status, … } }. No event id is
 *   documented; the docs suggest `${event}:${data.id}:${data.status}` for de-duplication. Must answer 200.
 * - Refunds: POST /transactions/{id}/refund exists but is NOT used yet (record-only refunds, see refund()).
 */
import { timingSafeEqual } from 'node:crypto';
import type { CurrencyConfig } from '@studio-cafe/shared';
import {
  friendlyFailure,
  GatewayError,
  toMajor,
  toMinor,
  type ChargeResult,
  type HostedCheckoutInput,
  type MobilePaymentInput,
  type MobilePaymentStart,
  type PaymentGateway,
  type VerifiedTransaction,
  type WebhookHeaders,
  type WebhookNotice,
} from './gateway.js';

export interface FlutterwaveConfig {
  baseUrl: string;
  secretKey: string;
  webhookSecret: string;
  /** Injected in tests (recorded fixtures). */
  fetch?: typeof fetch;
  timeoutMs?: number;
}

interface FlwResponse<T> {
  status?: string;
  message?: string;
  data?: T | null;
  meta?: { authorization?: { mode?: string; redirect?: string; redirect_url?: string } };
}

interface FlwTransaction {
  id?: number | string;
  tx_ref?: string;
  status?: string;
  amount?: number;
  currency?: string;
  processor_response?: string;
  payment_type?: string;
  card?: { type?: string; last_4digits?: string } | null;
}

const CARD_BRANDS: Record<string, string> = { VISA: 'Visa', MASTERCARD: 'Mastercard', 'AMERICAN EXPRESS': 'American Express', VERVE: 'Verve' };

/** +256772123456 -> 256772123456 (international digits; check the expected format in the sandbox). */
const providerPhone = (e164: string) => e164.replace(/\D/g, '');

export class FlutterwaveGateway implements PaymentGateway {
  readonly name = 'flutterwave' as const;
  readonly cardFlow = 'hosted' as const;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: FlutterwaveConfig) {
    this.fetchImpl = config.fetch ?? globalThis.fetch;
  }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ httpStatus: number; json: FlwResponse<T> }> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.config.baseUrl.replace(/\/+$/, '')}${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.config.secretKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.config.timeoutMs ?? 15_000),
      });
    } catch (error) {
      throw new GatewayError(`flutterwave ${method} ${path.split('?')[0]}: ${(error as Error).name}`);
    }
    let json: FlwResponse<T> = {};
    try {
      json = (await res.json()) as FlwResponse<T>;
    } catch {
      // empty or non-JSON body (e.g. a 502 page)
    }
    if (res.status >= 500) throw new GatewayError(`flutterwave ${method} ${path.split('?')[0]}: HTTP ${res.status}`);
    if (res.status === 401 || res.status === 403) throw new GatewayError(`flutterwave rejected the secret key (HTTP ${res.status})`, false);
    return { httpStatus: res.status, json };
  }

  async createCharge(): Promise<ChargeResult> {
    throw new GatewayError('Flutterwave cards use hosted checkout (createHostedCheckout)', false);
  }

  async createHostedCheckout(input: HostedCheckoutInput): Promise<{ checkoutUrl: string }> {
    if (!input.customer.email) throw new GatewayError('flutterwave needs a customer email', false);
    const { json } = await this.call<{ link?: string }>('POST', '/payments', {
      tx_ref: input.reference,
      amount: toMajor(input.amountMinor, input.currency.decimals),
      currency: input.currency.code,
      redirect_url: input.redirectUrl,
      payment_options: 'card',
      customer: { email: input.customer.email, name: input.customer.name ?? undefined, phonenumber: input.customer.phone ?? undefined },
      customizations: { title: input.title },
    });
    const link = json.data?.link;
    if (json.status !== 'success' || !link || !/^https:\/\//.test(link)) {
      throw new GatewayError(`flutterwave checkout not created: ${json.message ?? 'no link'}`, false);
    }
    return { checkoutUrl: link };
  }

  async requestMobilePayment(input: MobilePaymentInput): Promise<MobilePaymentStart> {
    if (input.provider !== 'MTN' && input.provider !== 'AIRTEL') {
      return { status: 'FAILED', authorizationUrl: null, providerTransactionId: null, failureReason: 'That mobile money network is not available. Choose another payment method.' };
    }
    if (!input.customer.email) throw new GatewayError('flutterwave needs a customer email', false);
    const { json } = await this.call<FlwTransaction>('POST', '/charges?type=mobile_money_uganda', {
      tx_ref: input.reference,
      amount: toMajor(input.amountMinor, input.currency.decimals),
      currency: input.currency.code,
      email: input.customer.email,
      phone_number: providerPhone(input.phone),
      network: input.provider,
      fullname: input.customer.name ?? undefined,
    });
    if (json.status !== 'success') {
      return { status: 'FAILED', authorizationUrl: null, providerTransactionId: null, failureReason: friendlyFailure(json.message) };
    }
    const auth = json.meta?.authorization;
    const url = auth?.redirect ?? auth?.redirect_url ?? null;
    return {
      status: 'PENDING',
      authorizationUrl: url && /^https:\/\//.test(url) ? url : null,
      providerTransactionId: json.data?.id != null ? String(json.data.id) : null,
      failureReason: null,
    };
  }

  async getStatus(reference: string, providerTransactionId: string | null, currency: CurrencyConfig): Promise<VerifiedTransaction> {
    const path = providerTransactionId
      ? `/transactions/${encodeURIComponent(providerTransactionId)}/verify`
      : `/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`;
    const { json } = await this.call<FlwTransaction>('GET', path);
    const data = json.data;
    if (json.status !== 'success' || !data) {
      // "No transaction was found for this id": the diner hasn't paid (or opened checkout) yet.
      return { found: false, status: 'PENDING', reference, amountMinor: null, currency: null, providerTransactionId, cardBrand: null, cardLast4: null, failureReason: null };
    }
    const status = data.status === 'successful' ? 'PAID' : data.status === 'failed' || data.status === 'cancelled' ? 'FAILED' : 'PENDING';
    // Amounts come back in major units; compare in the currency they were charged in.
    const decimals = data.currency === currency.code ? currency.decimals : currencyDecimals(data.currency);
    return {
      found: true,
      status,
      reference: data.tx_ref ?? null,
      amountMinor: typeof data.amount === 'number' ? toMinor(data.amount, decimals) : null,
      currency: data.currency ?? null,
      providerTransactionId: data.id != null ? String(data.id) : providerTransactionId,
      cardBrand: data.card?.type ? (CARD_BRANDS[data.card.type.toUpperCase()] ?? 'Card') : null,
      cardLast4: data.card?.last_4digits && /^\d{4}$/.test(data.card.last_4digits) ? data.card.last_4digits : null,
      failureReason: status === 'FAILED' ? friendlyFailure(data.processor_response) : null,
    };
  }

  async refund(): Promise<{ ok: boolean }> {
    // TODO(refunds): call POST /transactions/{providerTransactionId}/refund { amount, comments } and track the
    // refund webhook. Until then refunds are record-only: staff refunds in the Flutterwave dashboard and marks
    // the payment refunded in Admin > Orders (with a reason).
    return { ok: false };
  }

  verifyWebhook(_rawBody: Buffer, headers: WebhookHeaders): boolean {
    const received = headers['verif-hash'];
    if (!received || !this.config.webhookSecret) return false;
    const a = Buffer.from(received);
    const b = Buffer.from(this.config.webhookSecret);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  parseWebhook(rawBody: Buffer): WebhookNotice | null {
    const body = JSON.parse(rawBody.toString('utf8')) as { event?: string; data?: FlwTransaction };
    const data = body?.data;
    // Only charge events carry a transaction to verify (refund and transfer events are ignored for now).
    if (!body?.event?.startsWith('charge.') || !data?.tx_ref) return null;
    return {
      eventId: `${body.event}:${data.id ?? data.tx_ref}:${data.status ?? 'unknown'}`,
      reference: data.tx_ref,
      providerTransactionId: data.id != null ? String(data.id) : null,
    };
  }
}

function currencyDecimals(code: string | undefined): number {
  if (!code) return 0;
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}
