/**
 * One-time codes for phone sign-in.
 *
 * - Codes are 6 random digits, stored only as an HMAC (keyed with JWT_SECRET), valid for 5 minutes.
 * - A new code can be sent once every 30 seconds and at most 5 times per hour per phone.
 *   Sending a new code replaces any older active one.
 * - Each code allows 5 tries. A try is reserved atomically *before* comparing,
 *   so parallel requests can't get extra guesses.
 */
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import {
  OTP_LENGTH,
  OTP_MAX_ATTEMPTS,
  OTP_MAX_SENDS_PER_HOUR,
  OTP_RESEND_COOLDOWN_SECONDS,
  OTP_TTL_SECONDS,
  OtpErrorCode,
  type OtpSendResponse,
} from '@studio-cafe/shared';
import { env } from '../../config/env.js';
import { HttpError } from '../../utils/httpError.js';
import { prisma } from '../../utils/prisma.js';
import { sendSms } from '../notifications/sms.service.js';
import { smsText } from '../notifications/smsTemplates.js';

import { BRAND } from '@studio-cafe/shared';
const HOUR_MS = 60 * 60 * 1000;

function hashCode(phone: string, code: string): string {
  return createHmac('sha256', env.JWT_SECRET).update(`${phone}:${code}`).digest('hex');
}

function hashesMatch(a: string, b: string): boolean {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}

function generateCode(): string {
  return randomInt(0, 10 ** OTP_LENGTH)
    .toString()
    .padStart(OTP_LENGTH, '0');
}

/** Creates and texts a new code. Used by both /otp/send and /otp/resend. */
/** Shown when the SMS provider failed after retries, or the daily SMS budget is used up. */
export const OTP_SEND_FAILED_MESSAGE = "We couldn't send the code. Try again or use email sign-in.";

export async function sendOtp(phone: string): Promise<OtpSendResponse> {
  const now = Date.now();

  const latest = await prisma.otpCode.findFirst({ where: { phone }, orderBy: { createdAt: 'desc' } });
  if (latest) {
    const waitMs = latest.createdAt.getTime() + OTP_RESEND_COOLDOWN_SECONDS * 1000 - now;
    if (waitMs > 0) {
      throw new HttpError(429, 'Please wait a moment before asking for a new code.', OtpErrorCode.RESEND_TOO_SOON, {
        retryAfterSec: Math.ceil(waitMs / 1000),
      });
    }
  }

  const recent = await prisma.otpCode.findMany({
    where: { phone, createdAt: { gte: new Date(now - HOUR_MS) } },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true },
  });
  if (recent.length >= OTP_MAX_SENDS_PER_HOUR) {
    const retryAfterSec = Math.ceil((recent[0].createdAt.getTime() + HOUR_MS - now) / 1000);
    throw new HttpError(429, 'Too many codes requested. Please try again later.', OtpErrorCode.SEND_LIMIT, {
      retryAfterSec,
    });
  }

  const code = generateCode();
  await prisma.$transaction([
    prisma.otpCode.updateMany({ where: { phone, consumedAt: null }, data: { consumedAt: new Date(now) } }),
    prisma.otpCode.create({
      data: { phone, codeHash: hashCode(phone, code), expiresAt: new Date(now + OTP_TTL_SECONDS * 1000) },
    }),
  ]);

  // The code is only in the text sent; sms_log keeps the masked number and template name, never the code.
  const sent = await sendSms(phone, smsText.otp(BRAND.name, code, Math.round(OTP_TTL_SECONDS / 60)), 'OTP');
  if (!sent.ok) {
    throw new HttpError(503, OTP_SEND_FAILED_MESSAGE, OtpErrorCode.SEND_FAILED);
  }

  return { expiresInSec: OTP_TTL_SECONDS, resendInSec: OTP_RESEND_COOLDOWN_SECONDS };
}

/** Checks a code. Resolves when it is correct (and marks it used); throws an OTP_* HttpError otherwise. */
export async function verifyOtp(phone: string, code: string): Promise<void> {
  const now = new Date();
  const otp = await prisma.otpCode.findFirst({
    where: { phone, consumedAt: null },
    orderBy: { createdAt: 'desc' },
  });

  if (!otp || otp.expiresAt <= now) {
    throw new HttpError(410, 'This code has expired. Request a new one.', OtpErrorCode.EXPIRED);
  }

  // Reserve one try atomically; fails if the code is already out of tries.
  const reserved = await prisma.otpCode.updateMany({
    where: { id: otp.id, consumedAt: null, attempts: { lt: OTP_MAX_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  });
  if (reserved.count === 0) {
    throw new HttpError(429, 'Too many tries. Request a new code.', OtpErrorCode.LOCKED);
  }
  const attemptsUsed = otp.attempts + 1;

  if (!hashesMatch(otp.codeHash, hashCode(phone, code))) {
    const attemptsRemaining = Math.max(0, OTP_MAX_ATTEMPTS - attemptsUsed);
    if (attemptsRemaining === 0) {
      throw new HttpError(429, 'Too many tries. Request a new code.', OtpErrorCode.LOCKED);
    }
    throw new HttpError(400, "That code isn't right. Try again.", OtpErrorCode.INVALID, { attemptsRemaining });
  }

  // Mark used. If another request consumed it first, treat it as no longer valid.
  const consumed = await prisma.otpCode.updateMany({
    where: { id: otp.id, consumedAt: null },
    data: { consumedAt: now },
  });
  if (consumed.count === 0) {
    throw new HttpError(410, 'This code has expired. Request a new one.', OtpErrorCode.EXPIRED);
  }
}
