/**
 * Menu endpoints. Reads are public; the sold-out toggle is KITCHEN or ADMIN only.
 * Creating and editing dishes is ADMIN only, under /api/admin (modules/admin).
 */
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/requireRole.js';
import { validate } from '../../middleware/validate.js';
import { getCategories, getItem, getItems, getStatus } from './menu.controller.js';
import { setAvailability } from './menu.service.js';

const availabilityBody = z.object({ isAvailable: z.boolean() });
const itemParams = z.object({ id: z.string().trim().min(1).max(100) });

const updateAvailability: RequestHandler = async (req, res) => {
  res.json(await setAvailability(itemParams.parse(req.params).id, req.body.isAvailable));
};

export const menuRoutes = Router();

menuRoutes.get('/categories', getCategories); // [{ id, name, itemCount }] in display order
menuRoutes.get('/items', getItems); // ?category=starters
menuRoutes.get('/items/:id', getItem); // item + optionGroups, 404 NOT_FOUND
menuRoutes.get('/status', getStatus); // { isOpen, opensAt, closesAt, timeZone, label }
menuRoutes.patch('/items/:id/availability', authenticate, requireRole('KITCHEN', 'ADMIN'), validate(availabilityBody), updateAvailability);
