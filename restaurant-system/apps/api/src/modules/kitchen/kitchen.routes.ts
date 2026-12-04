/**
 * Kitchen endpoints, KITCHEN or ADMIN only.
 *   GET  /kitchen/orders                          the board (+ open staff requests)
 *   POST /kitchen/staff-requests/:id/resolve      mark a "Call for staff" request handled
 * Status changes go through PATCH /orders/:id/status.
 */
import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/requireRole.js';
import { resolveStaffRequest } from '../orders/orders.service.js';
import { getKitchenBoard } from './kitchen.service.js';

const requestParams = z.object({ id: z.string().trim().min(1).max(100) });

export const kitchenRoutes = Router();

kitchenRoutes.use(authenticate, requireRole('KITCHEN', 'ADMIN'));
kitchenRoutes.get('/orders', async (_req, res) => {
  res.json(await getKitchenBoard());
});
kitchenRoutes.post('/staff-requests/:id/resolve', async (req, res) => {
  await resolveStaffRequest(req.user!.id, requestParams.parse(req.params).id);
  res.status(204).end();
});
