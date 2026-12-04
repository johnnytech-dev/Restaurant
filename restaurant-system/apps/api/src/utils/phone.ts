/**
 * Phone input for the API: accepts E.164 ("+256772123456") and Ugandan local forms ("0772 123 456",
 * "772123456"), normalizes to E.164, and requires Ugandan numbers to be on a known mobile network.
 */
import { isAcceptedPhone, normalizePhone } from '@studio-cafe/shared';
import { z } from 'zod';

export const phoneSchema = (message = 'Enter a mobile number, e.g. +256 772 123 456') =>
  z
    .string()
    .trim()
    .max(32)
    .transform((value) => normalizePhone(value) ?? value)
    .refine(isAcceptedPhone, message);
