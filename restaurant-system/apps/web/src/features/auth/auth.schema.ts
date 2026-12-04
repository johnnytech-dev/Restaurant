/** Zod schemas for the login forms. */
import { isAcceptedPhone, UGANDA_DIAL_CODE } from '@studio-cafe/shared';
import { z, type ZodError } from 'zod';

/** E.164: "+" then 8 to 15 digits, no leading zero in the country code. */
export const E164_REGEX = /^\+[1-9]\d{7,14}$/;

/**
 * Combines a dial code and a locally typed number into E.164.
 * Strips spaces and punctuation and a leading trunk "0" (e.g. UK "07700..." -> "+447700...").
 * If the diner typed a full international number starting with "+", that wins.
 */
export function toE164(dialCode: string, nationalNumber: string): string {
  const trimmed = nationalNumber.trim();
  if (trimmed.startsWith('+')) return `+${trimmed.replace(/\D/g, '')}`;
  return `${dialCode}${trimmed.replace(/\D/g, '').replace(/^0+/, '')}`;
}

/**
 * Why a phone number can't be used, or null when it's fine. Ugandan numbers (+256) must be mobile
 * numbers on MTN or Airtel (for SMS and mobile money); other countries need valid E.164.
 */
export function phoneProblem(dialCode: string, nationalNumber: string): string | null {
  const e164 = toE164(dialCode, nationalNumber);
  if (!E164_REGEX.test(e164)) return dialCode === UGANDA_DIAL_CODE ? 'Enter a mobile number, e.g. 772 123 456' : 'Enter a valid phone number';
  if (!isAcceptedPhone(e164)) return 'Enter an MTN or Airtel mobile number, e.g. 772 123 456';
  return null;
}

export const phoneLoginSchema = z
  .object({
    dialCode: z.string().regex(/^\+[1-9]\d{0,3}$/, 'Choose a country code'),
    nationalNumber: z
      .string()
      .trim()
      .min(1, 'Enter your phone number')
      .regex(/^\+?[\d\s().-]+$/, 'Use numbers only'),
    rememberDevice: z.boolean(),
  })
  .superRefine((value, ctx) => {
    const problem = phoneProblem(value.dialCode, value.nationalNumber);
    if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['nationalNumber'], message: problem });
  })
  .transform((value) => ({
    phone: toE164(value.dialCode, value.nationalNumber),
    rememberDevice: value.rememberDevice,
  }));

export type PhoneLoginInput = z.input<typeof phoneLoginSchema>;
export type PhoneLoginValues = z.output<typeof phoneLoginSchema>;

export const emailLoginSchema = z.object({
  email: z.string().trim().min(1, 'Enter your email address').email('Enter a valid email, like name@example.com'),
  password: z.string().min(1, 'Enter your password'),
});

export type EmailLoginValues = z.infer<typeof emailLoginSchema>;

/** First error message per top-level field, for inline display. */
export function getFieldErrors(error: ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? '');
    if (key && !result[key]) result[key] = issue.message;
  }
  return result;
}
