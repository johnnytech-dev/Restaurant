/**
 * Payment gateway interface. The rest of the API talks only to `getGateway()`, so a provider can be
 * swapped (PAYMENT_GATEWAY) without touching order or payment logic. To add Pesapal later: write a
 * PesapalGateway implementing PaymentGateway and add one `case` in createGateway(); nothing else changes.
 *
 * Rules every gateway follows:
 * - Card data never reaches our API. Token gateways (mock) receive a browser-made token; hosted gateways
 *   (Flutterwave) send the diner to the provider's own checkout page.
 * - Our reference for each attempt is "<publicId>-<attempt>" (e.g. "SC-8001-1"), sent to the provider
 *   as its transaction reference, so a retry is a distinct transaction.
 * - getStatus() asks the provider's verify API. It is the ONLY input that can make a payment PAID
 *   (payments.service checks status, amount, currency and reference). Webhook bodies and browser
 *   redirects are only hints to go and ask.
 */
import type { CurrencyConfig, MobileProvider } from '@studio-cafe/shared';
import { env } from '../../config/env.js';
import { FlutterwaveGateway } from './flutterwaveGateway.js';
import { MockGateway } from './mockGateway.js';

export type GatewayName = 'mock' | 'flutterwave';

/** Who is paying. Flutterwave requires an email address (payments.service guarantees one for it). */
export interface CheckoutCustomer {
  email: string | null;
  phone: string | null;
  name: string | null;
}

/** Token flow (mock): charge a card token made in the browser. */
export interface ChargeInput {
  token: string;
  amountMinor: number;
  currency: CurrencyConfig;
  reference: string;
}

export interface ChargeResult {
  status: 'PAID' | 'FAILED';
  providerTransactionId: string | null;
  /** Friendly reason for a decline, safe to show diners. */
  failureReason: string | null;
}

/** Hosted flow (Flutterwave): the diner pays on the provider's page and comes back to redirectUrl. */
export interface HostedCheckoutInput {
  reference: string;
  amountMinor: number;
  currency: CurrencyConfig;
  customer: CheckoutCustomer;
  redirectUrl: string;
  /** Shown on the provider's page, e.g. the restaurant name. */
  title: string;
}

export interface MobilePaymentInput {
  reference: string;
  provider: MobileProvider;
  /** E.164, e.g. +256772123456. Never stored in full. */
  phone: string;
  amountMinor: number;
  currency: CurrencyConfig;
  customer: CheckoutCustomer;
}

export interface MobilePaymentStart {
  status: 'PENDING' | 'FAILED';
  /** Some providers return a confirmation page for the diner to open (Flutterwave Uganda: meta.authorization.redirect). */
  authorizationUrl: string | null;
  providerTransactionId: string | null;
  failureReason: string | null;
}

/** What the provider's verify API says about one of our references. */
export interface VerifiedTransaction {
  /** false: the provider has no transaction with this reference (yet). */
  found: boolean;
  status: 'PAID' | 'FAILED' | 'PENDING';
  reference: string | null;
  amountMinor: number | null;
  currency: string | null;
  providerTransactionId: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  failureReason: string | null;
}

/** The parts of a webhook we use: an id to make delivery idempotent and the transaction to verify. */
export interface WebhookNotice {
  eventId: string;
  reference: string | null;
  providerTransactionId: string | null;
}

export type WebhookHeaders = Record<string, string | undefined>;

export interface PaymentGateway {
  readonly name: GatewayName;
  /** "token": the browser tokenizes the card (mock). "hosted": redirect to the provider's checkout. */
  readonly cardFlow: 'token' | 'hosted';
  createCharge(input: ChargeInput): Promise<ChargeResult>;
  createHostedCheckout(input: HostedCheckoutInput): Promise<{ checkoutUrl: string }>;
  /** Sends an approval request to the diner's phone. Settles later via webhook, polling or reconciliation. */
  requestMobilePayment(input: MobilePaymentInput): Promise<MobilePaymentStart>;
  /** Server-side verification against the provider. Never trusts anything the browser said. */
  getStatus(reference: string, providerTransactionId: string | null, currency: CurrencyConfig): Promise<VerifiedTransaction>;
  /** ok: false means "not refunded automatically": staff refunds by hand and marks it in the admin. */
  refund(input: { reference: string; providerTransactionId: string | null; amountMinor: number }): Promise<{ ok: boolean }>;
  /** Checks the provider's signature or secret over the exact raw request. */
  verifyWebhook(rawBody: Buffer, headers: WebhookHeaders): boolean;
  /** null: an event we don't act on (acknowledged with 200 and ignored). */
  parseWebhook(rawBody: Buffer): WebhookNotice | null;
}

/** Raised for provider errors (network, 5xx, bad response). The message is safe to log, never to show raw keys. */
export class GatewayError extends Error {
  constructor(
    message: string,
    readonly retryable = true,
  ) {
    super(message);
    this.name = 'GatewayError';
  }
}

/** Minor units -> the provider's decimal amount (UGX: 28000 -> 28000; USD: 1250 -> 12.5). */
export const toMajor = (amountMinor: number, decimals: number): number => amountMinor / 10 ** decimals;
/** The provider's decimal amount -> minor units, rounded to the smallest unit. */
export const toMinor = (amount: number, decimals: number): number => Math.round(amount * 10 ** decimals);

/** "SC-8001" + 2 -> "SC-8001-2" */
export const attemptReference = (publicId: string, attempt: number): string => `${publicId}-${attempt}`;

/** Diner-safe messages for common failures, from a provider's free-text reason. */
export function friendlyFailure(reason: string | null | undefined): string {
  const text = (reason ?? '').toLowerCase();
  if (/insufficient|not enough|low balance|nsf/.test(text)) return "There isn't enough money on that account. Top up or use another method.";
  if (/pin/.test(text)) return 'The PIN was not accepted. Try again or use another method.';
  if (/timeout|timed out|expired|no response/.test(text)) return "We didn't get an approval in time. Try again or use another method.";
  if (/cancel|abandon|rejected by (the )?(user|customer)/.test(text)) return 'The payment was cancelled.';
  if (/declin|do not honou?r|not permitted|restricted|blocked/.test(text)) return 'Your card or account declined the payment. Try another method.';
  return 'The payment did not go through. Try again or use another method.';
}

function createGateway(): PaymentGateway {
  switch (env.PAYMENT_GATEWAY) {
    case 'flutterwave':
      return new FlutterwaveGateway({
        baseUrl: env.PAYMENT_BASE_URL ?? 'https://api.flutterwave.com/v3',
        secretKey: env.PAYMENT_SECRET_KEY ?? '',
        webhookSecret: env.PAYMENT_WEBHOOK_SECRET,
      });
    case 'mock':
      return new MockGateway({ chargeDelayMs: env.NODE_ENV === 'test' ? 0 : 1200 });
  }
}

let current: PaymentGateway | null = null;
/** The configured gateway (created on first use). */
export function getGateway(): PaymentGateway {
  current ??= createGateway();
  return current;
}
/** Tests: run the payment logic against another gateway (e.g. Flutterwave with recorded fixtures). */
export function setGatewayForTests(next: PaymentGateway | null): void {
  current = next;
}
