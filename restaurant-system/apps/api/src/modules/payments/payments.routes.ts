/**
 * Payment endpoints.
 *   POST /payments/:orderId/pay      { provider: CARD | MOBILE_MONEY | PAY_AT_COUNTER | CASH_ON_DELIVERY, card?: { token } | checkout?: "hosted", mobile?: { provider, phone } }
 *   GET  /payments/:orderId/status   payment + order status (polls the provider for mobile money)
 *   POST /payments/:orderId/cancel   stop waiting for a mobile money approval
 *   POST /payments/webhook           provider callback (raw body, mounted separately in app.ts)
 */
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { phoneSchema } from '../../utils/phone.js';
import { optionalAuthenticate } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { viewerOf } from '../../utils/requestOwner.js';
import { cancelPendingPayment, getPaymentStatus, handleWebhook, payOrder } from './payments.service.js';

const e164 = phoneSchema('Enter the mobile money number, e.g. +256 772 123 456');

// .strict(): a request carrying card numbers or a CVC is rejected outright. Only gateway tokens (mock) or
// a request for the provider's hosted checkout (Flutterwave) are accepted.
const cardToken = z.object({ provider: z.literal('CARD'), card: z.object({ token: z.string().regex(/^tok_[A-Za-z0-9_]{2,120}$/, 'Invalid card token') }).strict() }).strict();
const cardHosted = z.object({ provider: z.literal('CARD'), checkout: z.literal('hosted') }).strict();
export const payBody = z.union([
  cardToken,
  cardHosted,
  z.object({ provider: z.literal('MOBILE_MONEY'), mobile: z.object({ provider: z.enum(['MPESA', 'MTN', 'AIRTEL']), phone: e164 }) }),
  z.object({ provider: z.literal('PAY_AT_COUNTER') }),
  z.object({ provider: z.literal('CASH_ON_DELIVERY') }),
]);

const orderParams = z.object({ orderId: z.string().trim().min(1).max(100) });

const pay: RequestHandler = async (req, res) => {
  const { orderId } = orderParams.parse(req.params);
  res.json(await payOrder(viewerOf(req), orderId, req.body));
};

const status: RequestHandler = async (req, res) => {
  const { orderId } = orderParams.parse(req.params);
  res.json(await getPaymentStatus(viewerOf(req), orderId));
};

const cancel: RequestHandler = async (req, res) => {
  const { orderId } = orderParams.parse(req.params);
  res.json(await cancelPendingPayment(viewerOf(req), orderId));
};

export const paymentRoutes = Router();
paymentRoutes.use(optionalAuthenticate);
paymentRoutes.post('/:orderId/pay', validate(payBody), pay);
paymentRoutes.get('/:orderId/status', status);
paymentRoutes.post('/:orderId/cancel', cancel);

/**
 * Mounted before express.json() so the signature is checked against the exact raw bytes.
 * Answers 200 (Flutterwave treats anything else, even 3xx, as a failure), also for redelivered events.
 */
export const webhookRoute: RequestHandler = async (req, res) => {
  const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  const result = await handleWebhook(body, {
    'x-signature': req.header('x-signature') ?? undefined,
    'verif-hash': req.header('verif-hash') ?? undefined,
  });
  res.status(200).json({ received: true, duplicate: result.duplicate });
};
