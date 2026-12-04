/**
 * HTTP layer for auth: request bodies are validated by `validate(...)` in auth.routes.ts,
 * then these handlers call otp.service / auth.service and shape the response.
 */
import { MIN_PASSWORD_LENGTH, OTP_LENGTH, OtpErrorCode } from '@studio-cafe/shared';
import { HttpError } from '../../utils/httpError.js';
import { createRateLimiter } from '../../utils/rateLimit.js';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { phoneSchema } from '../../utils/phone.js';
import { createSession, findOrCreateUserByPhone, loginWithEmail, changePassword } from './auth.service.js';
import * as otpService from './otp.service.js';

// E.164, or a Ugandan local number ("0772 123 456"), normalized to E.164.
const e164 = phoneSchema();

export const sendOtpBody = z.object({ phone: e164 });

export const verifyOtpBody = z.object({
  phone: e164,
  code: z.string().regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), `Code must be ${OTP_LENGTH} digits`),
  rememberDevice: z.boolean().optional().default(false),
});

export const loginBody = z.object({
  email: z.string().trim().email('Enter a valid email address').max(200),
  password: z.string().min(1, 'Enter your password').max(200),
  rememberDevice: z.boolean().optional().default(false),
});

/** Per IP, on top of the per-phone limits in otp.service (30s cooldown, 5 an hour): SMS cost control. */
export const OTP_SENDS_PER_IP_PER_HOUR = 30; // generous: guests on the cafe Wi-Fi share one IP
export const otpIpLimiter = createRateLimiter({ limit: OTP_SENDS_PER_IP_PER_HOUR, windowMs: 60 * 60_000 });

/** POST /auth/otp/send and /auth/otp/resend -> 202 OtpSendResponse */
export const sendOtp: RequestHandler = async (req, res) => {
  const wait = otpIpLimiter.hit(req.ip ?? 'unknown');
  if (wait > 0) throw new HttpError(429, 'Too many codes requested from this network. Please try again later.', OtpErrorCode.SEND_LIMIT, { retryAfterSec: wait });
  const { phone } = req.body as z.infer<typeof sendOtpBody>;
  const result = await otpService.sendOtp(phone);
  res.status(202).json(result);
};

/** POST /auth/otp/verify -> 200 AuthSession */
export const verifyOtp: RequestHandler = async (req, res) => {
  const { phone, code, rememberDevice } = req.body as z.infer<typeof verifyOtpBody>;
  await otpService.verifyOtp(phone, code);
  const user = await findOrCreateUserByPhone(phone);
  res.json(createSession(user, { rememberDevice }));
};

export const changePasswordBody = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password').max(200),
    newPassword: z.string().min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters`).max(200),
  })
  .strict();

/** POST /auth/change-password -> 200 AuthSession (a fresh session without the "must change" flag) */
export const changePasswordHandler: RequestHandler = async (req, res) => {
  const { currentPassword, newPassword } = req.body as z.infer<typeof changePasswordBody>;
  const user = await changePassword(req.user!.id, currentPassword, newPassword);
  res.json(createSession(user));
};

/** POST /auth/login -> 200 AuthSession */
export const login: RequestHandler = async (req, res) => {
  const { email, password, rememberDevice } = req.body as z.infer<typeof loginBody>;
  const user = await loginWithEmail(email, password);
  res.json(createSession(user, { rememberDevice }));
};
