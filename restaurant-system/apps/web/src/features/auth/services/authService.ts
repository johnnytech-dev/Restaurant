/**
 * Auth API calls.
 *
 * Phone OTP calls hit the real API (POST /auth/otp/send, /auth/otp/resend, /auth/otp/verify)
 * when VITE_USE_MOCK_API=false. Otherwise (the default, so the app runs without a database)
 * they use the in-memory mock in authService.mock.ts, which follows the same rules and error codes.
 *
 * Email login uses POST /auth/login on the real API, or a mock (see loginWithEmail).
 */
import { BRAND } from '@studio-cafe/shared';
import { Role, type AuthSession, type OtpSendResponse } from '@studio-cafe/shared';
import { apiClient, ApiError } from '@/lib/apiClient';
import { USE_MOCK_API } from '@/lib/config';
import { AuthServiceError } from './authErrors';
import * as mock from './authService.mock';

export { AuthServiceError };

const USE_MOCK_AUTH = USE_MOCK_API;

const MOCK_DELAY_MS = 600;
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Texts a one-time code to a phone number in E.164 format. */
export function sendOtp(phone: string): Promise<OtpSendResponse> {
  return USE_MOCK_AUTH ? mock.sendOtp(phone) : apiClient.post<OtpSendResponse>('/auth/otp/send', { phone });
}

/** Texts a fresh code, replacing the previous one. Subject to the resend cooldown. */
export function resendOtp(phone: string): Promise<OtpSendResponse> {
  return USE_MOCK_AUTH ? mock.sendOtp(phone) : apiClient.post<OtpSendResponse>('/auth/otp/resend', { phone });
}

/** Checks the code and signs the diner in. */
export function verifyOtp(phone: string, code: string, rememberDevice: boolean): Promise<AuthSession> {
  return USE_MOCK_AUTH
    ? mock.verifyOtp(phone, code)
    : apiClient.post<AuthSession>('/auth/otp/verify', { phone, code, rememberDevice });
}

/**
 * Signs in with email and password (POST /auth/login). Staff use this for the kitchen screen.
 * Mock mode:
 * - Fails for any email starting with "fail@".
 * - Emails starting with "kitchen@", "rider@" or "admin@" get that role; everyone else is a CUSTOMER.
 */
export async function loginWithEmail(email: string, password: string): Promise<AuthSession> {
  if (!USE_MOCK_AUTH) return apiClient.post<AuthSession>('/auth/login', { email, password });
  await delay(MOCK_DELAY_MS);
  const normalized = email.trim().toLowerCase();
  if (normalized.startsWith('fail@') || password.length === 0) {
    throw new AuthServiceError('That email and password don’t match. Please try again.', 'INVALID_CREDENTIALS');
  }

  const localPart = normalized.split('@')[0].toUpperCase();
  const role = (Object.values(Role) as string[]).includes(localPart) ? (localPart as Role) : Role.CUSTOMER;

  return {
    token: 'mock-token',
    user: { id: 'mock-user', fullName: `${BRAND.shortName} Guest`, role, email: normalized },
  };
}

export interface NormalizedAuthError {
  code?: string;
  message: string;
  details?: Record<string, unknown>;
}

/** Turns any thrown value into { code, message, details } with a message that is safe to show diners. */
export function toAuthError(error: unknown): NormalizedAuthError {
  if (error instanceof AuthServiceError || error instanceof ApiError) {
    return { code: error.code, message: error.message, details: error.details };
  }
  return { message: 'Something went wrong. Please try again.' };
}

export function getAuthErrorMessage(error: unknown): string {
  return toAuthError(error).message;
}
