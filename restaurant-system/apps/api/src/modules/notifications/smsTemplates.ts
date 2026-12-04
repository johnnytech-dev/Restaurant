/**
 * SMS texts. Plain GSM-7 characters only (no curly quotes, no emoji) so each fits one 160-character segment.
 * The restaurant name comes from settings / BRAND, never hardcoded.
 */
import { formatOrderNumber } from '@studio-cafe/shared';

export type SmsTemplate = 'OTP' | 'ORDER_CONFIRMED' | 'ORDER_READY' | 'RECEIPT_LINK' | 'OTHER';

export const SMS_SEGMENT = 160;

export const smsText = {
  /** "Studio Cafe code: 123456. Expires in 5 min. Never share this code." */
  otp: (brand: string, code: string, minutes: number) => `${brand} code: ${code}. Expires in ${minutes} min. Never share this code.`,
  /** Links are long; keep the rest short so the whole text stays in one segment where possible. */
  receiptLink: (brand: string, publicId: string, link: string) => `${brand}: your receipt for order ${formatOrderNumber(publicId)}: ${link}`,
  /** Order confirmed / ready: status text depends on fulfillment ("ready for pickup", "on its way"). */
  orderStatus: (brand: string, publicId: string, status: string) => `${brand}: your order ${formatOrderNumber(publicId)} is ${status}.`,
};
