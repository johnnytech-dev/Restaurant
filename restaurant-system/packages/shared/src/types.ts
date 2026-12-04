/**
 * Domain types shared by the web app and the API.
 * Each enum is a const object (usable at runtime) plus a matching union type.
 * Keep these in sync with the enums in apps/api/prisma/schema.prisma.
 */

export const Role = {
  CUSTOMER: 'CUSTOMER',
  KITCHEN: 'KITCHEN',
  RIDER: 'RIDER',
  ADMIN: 'ADMIN',
} as const;
export type Role = (typeof Role)[keyof typeof Role];

/** Delivery orders use READY for "Out for delivery" (see getStatusLabel). */
export const OrderStatus = {
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  CONFIRMED: 'CONFIRMED',
  PREPARING: 'PREPARING',
  READY: 'READY',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
} as const;
export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];

export const PaymentStatus = {
  PENDING: 'PENDING',
  PAID: 'PAID',
  FAILED: 'FAILED',
  UNPAID_AT_COUNTER: 'UNPAID_AT_COUNTER',
  REFUNDED: 'REFUNDED',
} as const;
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

export const MobileProvider = {
  MPESA: 'MPESA',
  MTN: 'MTN',
  AIRTEL: 'AIRTEL',
} as const;
export type MobileProvider = (typeof MobileProvider)[keyof typeof MobileProvider];

export const MOBILE_PROVIDER_LABELS: Record<MobileProvider, string> = {
  MPESA: 'M-Pesa',
  MTN: 'MTN Mobile Money',
  AIRTEL: 'Airtel Money',
};

export const FulfillmentType = {
  DINE_IN: 'DINE_IN',
  PICKUP: 'PICKUP',
  DELIVERY: 'DELIVERY',
} as const;
export type FulfillmentType = (typeof FulfillmentType)[keyof typeof FulfillmentType];

export const PaymentMethod = {
  CARD: 'CARD',
  MOBILE_MONEY: 'MOBILE_MONEY',
  PAY_AT_COUNTER: 'PAY_AT_COUNTER',
  CASH_ON_DELIVERY: 'CASH_ON_DELIVERY',
} as const;
export type PaymentMethod = (typeof PaymentMethod)[keyof typeof PaymentMethod];

/** The signed-in user as returned by the auth endpoints. */
export interface AuthUser {
  id: string;
  fullName: string;
  role: Role;
  phone?: string;
  email?: string;
  /** Staff with a temporary password (first admin, password reset) must choose a new one before anything else. */
  mustChangePassword?: boolean;
}

/** POST /auth/change-password */
export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

/** Minimum length for staff passwords chosen by the user. */
export const MIN_PASSWORD_LENGTH = 12;

/** Response body of POST /auth/login and POST /auth/otp/verify. */
export interface AuthSession {
  token: string;
  user: AuthUser;
}

/** Response body of POST /auth/otp/send and POST /auth/otp/resend. */
export interface OtpSendResponse {
  /** Seconds until the new code expires. */
  expiresInSec: number;
  /** Seconds until another code can be requested. */
  resendInSec: number;
}

/**
 * Error codes returned by the OTP endpoints in { error: { code, details } }.
 * - OTP_INVALID: wrong code. details.attemptsRemaining
 * - OTP_EXPIRED: no active code (expired, used, or replaced by a newer one)
 * - OTP_LOCKED: too many wrong tries; a new code is needed
 * - OTP_RESEND_TOO_SOON: cooldown not over. details.retryAfterSec
 * - OTP_SEND_LIMIT: too many codes this hour. details.retryAfterSec
 */
export const OtpErrorCode = {
  INVALID: 'OTP_INVALID',
  EXPIRED: 'OTP_EXPIRED',
  LOCKED: 'OTP_LOCKED',
  RESEND_TOO_SOON: 'OTP_RESEND_TOO_SOON',
  SEND_LIMIT: 'OTP_SEND_LIMIT',
  /** The SMS provider failed after retries (or the daily SMS budget is used up). */
  SEND_FAILED: 'OTP_SEND_FAILED',
} as const;
export type OtpErrorCode = (typeof OtpErrorCode)[keyof typeof OtpErrorCode];
