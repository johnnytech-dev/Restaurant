/**
 * GET /restaurant (public, read-only): name, address, hours and open/closed status, delivery on/off,
 * contact details and social links, plus the fees checkout shows. Never returns internal settings
 * such as the payment timeout or staff data.
 */
import { Router } from 'express';
import { paymentMode } from '../payments/payments.service.js';
import { getSettings, restaurantInfo } from '../settings/settings.service.js';

export const restaurantRoutes = Router();

restaurantRoutes.get('/', async (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=15'); // short: "Pause ordering" should show quickly
  res.json({ ...restaurantInfo(await getSettings()), ...paymentMode() });
});
