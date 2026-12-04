/**
 * POST /contact (public): the contact form. Stored in contact_messages for staff to answer.
 * Validated with zod; at most 5 messages per hour per IP address.
 */
import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { HttpError } from '../../utils/httpError.js';
import { prisma } from '../../utils/prisma.js';
import { createRateLimiter } from '../../utils/rateLimit.js';

export const CONTACT_LIMIT_PER_HOUR = 5;
export const contactLimiter = createRateLimiter({ limit: CONTACT_LIMIT_PER_HOUR, windowMs: 60 * 60_000 });

const contactBody = z.object({
  name: z.string().trim().min(2, 'Enter your name').max(80, 'Use 80 characters or fewer'),
  phone: z
    .string()
    .trim()
    .transform((v) => v.replace(/[\s()-]/g, ''))
    .pipe(z.string().regex(/^\+?[0-9]{7,15}$/, 'Enter a phone number we can call back, e.g. +256 700 000000')),
  message: z.string().trim().min(10, 'Tell us a little more (at least 10 characters)').max(2000, 'Use 2000 characters or fewer'),
});

export const contactRoutes = Router();

/** Pilot feedback ("Give feedback" in the footer and on receipts): short message, optional phone and order. */
const feedbackBody = z.object({
  message: z.string().trim().min(3, 'Tell us a little more').max(1000, 'Use 1000 characters or fewer'),
  phone: z
    .string()
    .trim()
    .transform((v) => v.replace(/[\s()-]/g, ''))
    .pipe(z.string().regex(/^(\+?[0-9]{7,15})?$/, 'Enter a phone number we can call back, or leave it empty'))
    .optional()
    .transform((v) => v || null),
  orderPublicId: z
    .string()
    .trim()
    .regex(/^#?[A-Za-z]{2}-\d{1,12}$/, 'Invalid order number')
    .transform((v) => v.replace(/^#/, '').toUpperCase())
    .optional(),
});

contactRoutes.post(
  '/feedback',
  (req, _res, next) => {
    const wait = contactLimiter.hit(`feedback:${req.ip ?? 'unknown'}`);
    if (wait > 0) throw new HttpError(429, "You've sent several messages already. Thank you! Please try again later.", 'RATE_LIMITED', { retryAfterSec: wait });
    next();
  },
  validate(feedbackBody),
  async (req, res) => {
    const { message, phone, orderPublicId } = req.body as z.infer<typeof feedbackBody>;
    const saved = await prisma.contactMessage.create({
      data: { type: 'pilot_feedback', name: 'Pilot feedback', phone, message, orderPublicId: orderPublicId ?? null },
      select: { id: true, createdAt: true },
    });
    res.status(201).json({ id: saved.id, receivedAt: saved.createdAt.toISOString() });
  },
);

contactRoutes.post(
  '/',
  (req, _res, next) => {
    const wait = contactLimiter.hit(req.ip ?? 'unknown');
    if (wait > 0) {
      throw new HttpError(429, "You've sent several messages already. Please try again later, or call us.", 'RATE_LIMITED', { retryAfterSec: wait });
    }
    next();
  },
  validate(contactBody),
  async (req, res) => {
    const { name, phone, message } = req.body as z.infer<typeof contactBody>;
    const saved = await prisma.contactMessage.create({ data: { name, phone, message }, select: { id: true, createdAt: true } });
    res.status(201).json({ id: saved.id, receivedAt: saved.createdAt.toISOString() });
  },
);
