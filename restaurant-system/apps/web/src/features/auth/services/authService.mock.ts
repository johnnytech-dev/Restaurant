/**
 * In-memory mock of the OTP endpoints, mirroring apps/api/src/modules/auth/otp.service.ts:
 * same expiry, cooldown, attempt limit and error codes. State resets on page reload.
 *
 * - The code is always 123456 (also logged to the browser console).
 * - Sending fails for any number ending in "0000", to preview the error alert.
 */
import {
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_SECONDS,
  OTP_TTL_SECONDS,
  OtpErrorCode,
  Role,
  type AuthSession,
  type OtpSendResponse,
} from '@studio-cafe/shared';
import { AuthServiceError } from './authErrors';

export const MOCK_OTP_CODE = '123456';
const MOCK_DELAY_MS = 600;

interface MockOtp {
  sentAt: number;
  expiresAt: number;
  attempts: number;
  consumed: boolean;
}

const codes = new Map<string, MockOtp>();
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function sendOtp(phone: string): Promise<OtpSendResponse> {
  await delay(MOCK_DELAY_MS);
  if (phone.endsWith('0000')) {
    throw new AuthServiceError("We couldn't send a code to this number. Check it and try again.", 'OTP_SEND_FAILED');
  }

  const now = Date.now();
  const previous = codes.get(phone);
  if (previous) {
    const waitMs = previous.sentAt + OTP_RESEND_COOLDOWN_SECONDS * 1000 - now;
    if (waitMs > 0) {
      throw new AuthServiceError('Please wait a moment before asking for a new code.', OtpErrorCode.RESEND_TOO_SOON, {
        retryAfterSec: Math.ceil(waitMs / 1000),
      });
    }
  }

  codes.set(phone, { sentAt: now, expiresAt: now + OTP_TTL_SECONDS * 1000, attempts: 0, consumed: false });
  console.info(`[mock auth] Code for ${phone}: ${MOCK_OTP_CODE}`);
  return { expiresInSec: OTP_TTL_SECONDS, resendInSec: OTP_RESEND_COOLDOWN_SECONDS };
}

export async function verifyOtp(phone: string, code: string): Promise<AuthSession> {
  await delay(MOCK_DELAY_MS);
  const otp = codes.get(phone);

  if (!otp || otp.consumed || otp.expiresAt <= Date.now()) {
    throw new AuthServiceError('This code has expired. Request a new one.', OtpErrorCode.EXPIRED);
  }
  if (otp.attempts >= OTP_MAX_ATTEMPTS) {
    throw new AuthServiceError('Too many tries. Request a new code.', OtpErrorCode.LOCKED);
  }

  otp.attempts += 1;
  if (code !== MOCK_OTP_CODE) {
    const attemptsRemaining = OTP_MAX_ATTEMPTS - otp.attempts;
    if (attemptsRemaining <= 0) {
      throw new AuthServiceError('Too many tries. Request a new code.', OtpErrorCode.LOCKED);
    }
    throw new AuthServiceError("That code isn't right. Try again.", OtpErrorCode.INVALID, { attemptsRemaining });
  }

  otp.consumed = true;
  return {
    token: 'mock-token',
    user: { id: 'mock-user', fullName: '', role: Role.CUSTOMER, phone },
  };
}
