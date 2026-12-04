/**
 * /api/admin/*: ADMIN only. Every route below runs after authenticate + requireRole('ADMIN'),
 * so customers, kitchen staff and riders get 403 and signed-out visitors 401.
 * Kitchen staff keep their own sold-out toggle at PATCH /api/menu/items/:id/availability.
 * Express 5 forwards rejected promises from async handlers to the error handler.
 */
import {
  ADMIN_ORDER_SORTS,
  ALLERGENS,
  FulfillmentType,
  STAFF_ROLES,
  ADMIN_MENU_SORTS,
  ADMIN_MENU_STATUS_FILTERS,
  MAX_PRICE_UGX,
  MENU_IMAGE_MAX_BYTES,
  MENU_IMAGE_TYPES,
  addressProblem,
  emailProblem,
  mapsUrlProblem,
  MobileProvider,
  normalizePhone,
  socialUrlProblem,
  OrderStatus,
  PaymentStatus,
  SLUG_PATTERN,
  ugxToCents,
} from '@studio-cafe/shared';
import express, { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/requireRole.js';
import { validate } from '../../middleware/validate.js';
import * as data from './adminData.service.js';
import { auditContext, listAudit } from './audit.service.js';
import * as inbox from './inbox.service.js';
import * as orders from './orderAdmin.service.js';
import * as staff from './staff.service.js';
import { getAttention, getStats } from './stats.service.js';
import { BUNDLED_IMAGE_URL, LOCAL_IMAGE_URL, saveMenuImage, saveMenuPhotoSet } from './imageStorage.js';
import * as menu from './menuAdmin.service.js';
import { HttpError } from '../../utils/httpError.js';
import { markPaymentRefunded } from '../payments/payments.service.js';
import { getPilotHealth } from '../pilot/pilot.service.js';

const MAX_CENTS = ugxToCents(MAX_PRICE_UGX);
const text = (max: number) => z.string().trim().max(max);
const cents = z.number().int('Use whole shillings').min(0).max(MAX_CENTS);
const sortOrder = z.number().int().min(0).max(10_000);

/** Photos from our own upload endpoint, the bundled menu photos, or an https link to an image host. */
const imageUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((v) => LOCAL_IMAGE_URL.test(v) || BUNDLED_IMAGE_URL.test(v) || /^https:\/\/[^\s]+$/.test(v), 'Upload an image, or use an https:// image link')
  .nullable();

const itemBody = z.object({
  name: text(120).min(2, 'Dish name is required'),
  description: text(1000).default(''),
  categoryId: z.string().uuid('Choose a category'),
  priceCents: cents,
  imageUrl: imageUrl.default(null),
  prepTimeMin: z.number().int().min(1, 'Preparation time must be at least 1 minute').max(240),
  isVegan: z.boolean().default(false),
  isGlutenFree: z.boolean().default(false),
  isAvailable: z.boolean().default(true),
  stationLabel: text(40)
    .nullable()
    .default(null)
    .transform((v) => v || null),
  sortOrder: sortOrder.default(0),
  allergenCodes: z.array(z.enum(ALLERGENS.map((a) => a.code) as [string, ...string[]])).max(ALLERGENS.length).optional(),
});
const itemPatch = itemBody.partial().extend({ isActive: z.boolean().optional() });

const optionBody = z.object({
  groupName: text(60).min(1, 'Group name is required'),
  name: text(80).min(1, 'Option name is required'),
  priceDeltaCents: cents.default(0),
  isDefault: z.boolean().default(false),
  sortOrder: sortOrder.default(0),
});

const categoryBody = z.object({
  name: text(60).min(2, 'Category name is required'),
  slug: text(60).regex(SLUG_PATTERN, 'Use lowercase letters, numbers and single hyphens, e.g. hot-drinks'),
  sortOrder: sortOrder.default(0),
  isActive: z.boolean().default(true),
});

/**
 * Optional public contact values checked by the shared rules (packages/shared/src/contactRules.ts):
 * empty = not set (null); otherwise the rule's message is the validation error.
 */
const ruled = (check: (value: string) => string | null) =>
  z
    .string()
    .trim()
    .max(500)
    .nullable()
    .transform((v, ctx) => {
      if (!v) return null;
      const problem = check(v);
      if (problem) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
        return z.NEVER;
      }
      return v;
    });
/** Ugandan (0709 477 864) or international (+…) numbers, stored as E.164 (+256709477864). Empty = not set. */
const phone = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (!v) return null;
    const e164 = normalizePhone(v, '+256');
    if (!e164) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a Ugandan number (e.g. 0709 477 864) or an international one starting with +' });
      return z.NEVER;
    }
    return e164;
  })
  .nullable();
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)');
const settingsPatch = z
  .object({
    name: text(80).min(2),
    address: text(200).superRefine((v, ctx) => {
      const problem = addressProblem(v);
      if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
    }),
    timezone: z.string().refine((tz) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, 'Unknown time zone'),
    openingTime: hhmm,
    closingTime: hhmm,
    taxRateBps: z.number().int().min(0).max(10_000),
    serviceFeeCents: cents,
    deliveryFeeCents: cents,
    tableCount: z.number().int().min(1).max(500),
    deliveryEnabled: z.boolean(),
    allowCashOnDelivery: z.boolean(),
    paymentTimeoutMinutes: z.number().int().min(1).max(240),
    contactPhone: phone,
    whatsappNumber: phone,
    contactEmail: ruled(emailProblem),
    instagramUrl: ruled((v) => socialUrlProblem('instagram', v)),
    facebookUrl: ruled((v) => socialUrlProblem('facebook', v)),
    tiktokUrl: ruled((v) => socialUrlProblem('tiktok', v)),
    googleMapsUrl: ruled(mapsUrlProblem),
    latitude: z.number().min(-90).max(90).nullable(),
    longitude: z.number().min(-180).max(180).nullable(),
    openingHoursText: text(120).min(3).nullable(),
    currencyCode: z.string().regex(/^[A-Z]{3}$/, 'Use a 3-letter ISO code, e.g. UGX'),
    currencySymbol: text(8).min(1),
    currencyDecimals: z.number().int().min(0).max(3),
    pricesIncludeTax: z.boolean(),
    taxLabel: text(20).min(1),
    defaultPhoneCountryCode: z.string().regex(/^\+[1-9][0-9]{0,3}$/, 'Use a country code such as +256'),
    locale: z.string().regex(/^[a-z]{2,3}(-[A-Z]{2})?$/, 'Use a locale such as en-UG'),
    enabledMobileProviders: z.array(z.nativeEnum(MobileProvider)).min(1, 'Keep at least one mobile money network').max(3),
    pilotMode: z.boolean(),
    pilotMaxActiveOrders: z.number().int().min(1, 'At least 1').max(500),
    pilotAllowedTables: z.array(z.number().int().min(1).max(500)).max(500).transform((t) => [...new Set(t)].sort((a, b) => a - b)),
    pilotBannerText: text(200).min(3),
    orderingPaused: z.boolean(),
    orderingPausedReason: text(200).nullable(),
    orderingPausedUntil: z.string().datetime({ offset: true }).nullable(),
  })
  .partial();

const pageQuery = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};
const search = z.string().trim().max(100).optional().transform((v) => v || undefined);

const menuQuery = z.object({
  search,
  categoryId: z.string().uuid().optional(),
  status: z.enum(ADMIN_MENU_STATUS_FILTERS).default('all'),
  sort: z.enum(ADMIN_MENU_SORTS).default('category'),
  order: z.enum(['asc', 'desc']).default('asc'),
  ...pageQuery,
});
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional();
const ordersQuery = z.object({
  status: z.nativeEnum(OrderStatus).optional(),
  fulfillment: z.nativeEnum(FulfillmentType).optional(),
  paymentStatus: z.nativeEnum(PaymentStatus).optional(),
  from: dateKey,
  to: dateKey,
  search,
  sort: z.enum(ADMIN_ORDER_SORTS).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
const statsQuery = z.object({ from: dateKey, to: dateKey });
const reason = (label: string, min: number) => z.string().trim().min(min, `Enter ${label}`).max(300);
const staffCreate = z.object({
  fullName: text(80).min(2, 'Enter a name'),
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(120),
  role: z.enum(STAFF_ROLES),
});
const staffPatch = z.object({ fullName: text(80).min(2).optional(), role: z.enum(STAFF_ROLES).optional(), isActive: z.boolean().optional() });
const paymentsQuery = z.object({ status: z.nativeEnum(PaymentStatus).optional(), ...pageQuery });
const customersQuery = z.object({ search, ...pageQuery });
const salesQuery = z.object({ days: z.coerce.number().int().min(1).max(90).default(7) });

/** A path parameter as a short string (the services check it is a real UUID). */
const id = (req: { params: Record<string, unknown> }, key = 'id') => z.string().trim().min(1).max(100).parse(req.params[key]);

export const adminRoutes = Router();
adminRoutes.use(authenticate, requireRole('ADMIN'), auditContext);

// Overview and dashboard
adminRoutes.get('/overview', async (_req, res) => void res.json(await data.getOverview()));
adminRoutes.get('/stats', async (req, res) => void res.json(await getStats(statsQuery.parse(req.query))));
adminRoutes.get('/attention', async (_req, res) => void res.json(await getAttention()));
adminRoutes.get('/audit', async (req, res) => void res.json(await listAudit(z.coerce.number().int().min(1).max(100).default(20).parse(req.query.limit))));

// Dishes
adminRoutes.get('/menu/items', async (req, res) => void res.json(await menu.listItems(menuQuery.parse(req.query))));
adminRoutes.get('/menu/items/:id', async (req, res) => void res.json(await menu.getItem(id(req))));
adminRoutes.post('/menu/items', validate(itemBody), async (req, res) => void res.status(201).json(await menu.createItem(req.body)));
adminRoutes.patch('/menu/items/:id', validate(itemPatch), async (req, res) => void res.json(await menu.updateItem(id(req), req.body)));
adminRoutes.delete('/menu/items/:id', async (req, res) => {
  await menu.deleteItem(id(req));
  res.status(204).end();
});

// Options of a dish
adminRoutes.post('/menu/items/:id/options', validate(optionBody), async (req, res) => void res.status(201).json(await menu.createOption(id(req), req.body)));
adminRoutes.patch('/menu/items/:id/options/:optionId', validate(optionBody.partial()), async (req, res) => void res.json(await menu.updateOption(id(req), id(req, 'optionId'), req.body)));
adminRoutes.delete('/menu/items/:id/options/:optionId', async (req, res) => void res.json(await menu.deleteOption(id(req), id(req, 'optionId'))));

// Categories
adminRoutes.put('/categories/order', validate(z.object({ ids: z.array(z.string().uuid()).min(1).max(200) })), async (req, res) => void res.json(await menu.reorderCategories(req.body.ids)));
adminRoutes.get('/categories', async (req, res) => void res.json(await menu.listCategories(search.parse(req.query.search))));
adminRoutes.post('/categories', validate(categoryBody), async (req, res) => void res.status(201).json(await menu.createCategory(req.body)));
adminRoutes.patch('/categories/:id', validate(categoryBody.partial()), async (req, res) => void res.json(await menu.updateCategory(id(req), req.body)));
adminRoutes.delete('/categories/:id', async (req, res) => {
  await menu.deleteCategory(id(req));
  res.status(204).end();
});

// Photo upload: raw image bytes with Content-Type image/jpeg|png|webp, 5 MB max.
adminRoutes.post(
  '/uploads/menu-image',
  express.raw({ type: [...MENU_IMAGE_TYPES, 'image/jpg'], limit: MENU_IMAGE_MAX_BYTES }),
  async (req, res) => void res.status(201).json({ url: await saveMenuImage(req.body, req.headers['content-type']) }),
);

// Cropped photo: 960x720 and 480x360 WebP made in the browser, sent as base64 JSON.
adminRoutes.post('/uploads/menu-photo', express.json({ limit: '15mb' }), async (req, res) => void res.status(201).json({ url: await saveMenuPhotoSet(req.body ?? {}) }));

// Orders
adminRoutes.get('/orders', async (req, res) => void res.json(await orders.listAdminOrders(ordersQuery.parse(req.query))));
adminRoutes.get('/orders.csv', async (req, res) => {
  const csv = await orders.exportOrdersCsv(ordersQuery.parse(req.query));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="orders-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(csv);
});
adminRoutes.get('/orders/:id', async (req, res) => void res.json(await orders.getAdminOrder(id(req))));
adminRoutes.post('/orders/:id/cancel', validate(z.object({ reason: reason('a reason', 3) })), async (req, res) =>
  void res.json(await orders.adminCancelOrder(req.user!.id, id(req), req.body.reason)),
);
adminRoutes.post('/orders/:id/mark-paid', async (req, res) => void res.json(await orders.markOrderPaid(id(req))));
adminRoutes.post('/orders/:id/refund-flag', validate(z.object({ note: z.string().trim().max(300).default('') })), async (req, res) =>
  void res.json(await orders.flagRefund(id(req), req.body.note)),
);

// Record-only refund: staff refunded by hand (provider dashboard or cash) and records it with a reason.
adminRoutes.post('/orders/:id/payments/:paymentId/mark-refunded', validate(z.object({ reason: reason('a reason', 3) })), async (req, res) => {
  const paymentId = z.string().uuid().parse(req.params.paymentId);
  const order = await orders.getAdminOrder(id(req));
  if (!order.payments.some((p) => p.id === paymentId)) throw new HttpError(404, 'Payment not found', 'NOT_FOUND');
  await markPaymentRefunded(paymentId, req.body.reason);
  res.json(await orders.getAdminOrder(id(req)));
});

// Pilot health card on the dashboard
adminRoutes.get('/pilot-health', async (_req, res) => void res.json(await getPilotHealth()));

// Read-only lists
adminRoutes.get('/payments', async (req, res) => void res.json(await data.listPayments(paymentsQuery.parse(req.query))));
adminRoutes.get('/customers', async (req, res) => void res.json(await data.listCustomers(customersQuery.parse(req.query))));

// Staff
adminRoutes.get('/staff', async (_req, res) => void res.json(await data.listStaff()));
adminRoutes.post('/staff', validate(staffCreate), async (req, res) => void res.status(201).json(await staff.createStaff(req.body)));
adminRoutes.patch('/staff/:id', validate(staffPatch), async (req, res) => void res.json(await staff.updateStaff(req.user!.id, id(req), req.body)));
adminRoutes.post('/staff/:id/reset-password', async (req, res) => void res.json(await staff.resetStaffPassword(id(req))));

// Contact messages
adminRoutes.get('/messages', async (req, res) =>
  void res.json(
    await inbox.listMessages(
      z.object({ status: z.enum(['new', 'handled', 'all']).default('new'), type: z.enum(['all', 'contact', 'pilot_feedback']).default('all'), ...pageQuery }).parse(req.query),
    ),
  ),
);
adminRoutes.patch('/messages/:id', validate(z.object({ handled: z.boolean() })), async (req, res) => void res.json(await inbox.setHandled(id(req), req.body.handled)));

// Settings and reports
adminRoutes.get('/settings', async (_req, res) => void res.json(await data.getAdminSettings()));
adminRoutes.patch('/settings', validate(settingsPatch), async (req, res) => void res.json(await data.updateAdminSettings(req.body)));
adminRoutes.get('/reports/sales', async (req, res) => void res.json(await data.getSalesReport(salesQuery.parse(req.query).days)));
