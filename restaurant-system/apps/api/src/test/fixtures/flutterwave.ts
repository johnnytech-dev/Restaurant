/**
 * Recorded-style Flutterwave v3 responses, shaped like the examples in developer.flutterwave.com
 * (Checkout, Uganda mobile money, verify, verify_by_reference, webhooks; read 2026-12-04), plus a small
 * fake fetch that serves them and records every request our gateway makes.
 */
export const FLW_BASE = 'https://api.flutterwave.com/v3';
/** Fake test key, assembled at runtime so secret scanners don't mistake it for a real one. */
export const FLW_TEST_SECRET = ['FLW', 'SECK_TEST-', '0'.repeat(16), '-X'].join('');
export const FLW_WEBHOOK_HASH = 'test-secret-hash-2026-studio';

export const hostedLink = () => ({
  status: 'success',
  message: 'Hosted Link',
  data: { link: 'https://checkout.flutterwave.com/v3/hosted/pay/flwlnk-01jtestlink' },
});

export const ugandaChargeInitiated = () => ({
  status: 'success',
  message: 'Charge initiated',
  meta: { authorization: { redirect: 'https://ravemodal-dev.herokuapp.com/captcha/verify/test:ug', mode: 'redirect' } },
});

export const notFound = () => ({ status: 'error', message: 'No transaction was found for this id', data: null });

export function transaction(over: {
  id?: number;
  tx_ref: string;
  status: 'successful' | 'failed' | 'pending';
  amount: number;
  currency?: string;
  payment_type?: string;
  processor_response?: string;
  card?: { first_6digits: string; last_4digits: string; type: string } | null;
}) {
  return {
    status: 'success',
    message: 'Transaction fetched successfully',
    data: {
      id: over.id ?? 4975363,
      tx_ref: over.tx_ref,
      flw_ref: 'FLW-MOCK-ugtest',
      device_fingerprint: 'N/A',
      amount: over.amount,
      currency: over.currency ?? 'UGX',
      charged_amount: over.amount,
      app_fee: 45,
      merchant_fee: 0,
      processor_response: over.processor_response ?? (over.status === 'successful' ? 'Approved' : 'Transaction in progress'),
      auth_model: over.card ? 'VBVSECURECODE' : 'MOBILEMONEY',
      ip: '::ffff:10.0.0.1',
      narration: 'Studio Cafe',
      status: over.status,
      payment_type: over.payment_type ?? (over.card ? 'card' : 'mobilemoneyug'),
      created_at: '2026-11-24T13:43:00.000Z',
      account_id: 20937,
      card: over.card ?? undefined,
      meta: null,
      amount_settled: over.amount - 45,
      customer: { id: 1, name: 'Anonymous customer', phone_number: 'N/A', email: 'hello@example.com', created_at: '2026-11-24T13:43:00.000Z' },
    },
  };
}

/** charge.completed webhook body, as Flutterwave posts it. */
export function chargeCompleted(over: { id?: number; tx_ref: string; status: 'successful' | 'failed'; amount: number; currency?: string }) {
  return {
    event: 'charge.completed',
    data: {
      id: over.id ?? 4975363,
      tx_ref: over.tx_ref,
      flw_ref: 'FLW-MOCK-ugtest',
      amount: over.amount,
      currency: over.currency ?? 'UGX',
      charged_amount: over.amount,
      app_fee: 45,
      status: over.status,
      payment_type: 'mobilemoneyug',
      processor_response: over.status === 'successful' ? 'Approved' : 'Declined',
      auth_model: 'MOBILEMONEY',
      customer: { id: 1, email: 'hello@example.com' },
    },
  };
}

export interface RecordedRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

/** Fake fetch: route(method, url) -> [httpStatus, json]. Records every call. */
export function fakeFetch(route: (method: string, url: string, body: unknown) => [number, unknown]) {
  const calls: RecordedRequest[] = [];
  const impl = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const raw = typeof init?.body === 'string' ? init.body : undefined;
    const body = raw === undefined ? undefined : raw.startsWith('{') ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
    calls.push({ method, url, headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>)), body });
    const [status, json] = route(method, url, body);
    return new Response(json === undefined ? '' : JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  return { impl, calls };
}
