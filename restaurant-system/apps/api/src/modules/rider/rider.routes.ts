/** /api/rider/*: RIDER and ADMIN. Marking delivered uses PATCH /api/orders/:id/status (RIDER: delivery -> COMPLETED only). */
import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/requireRole.js';
import { listRiderOrders } from './rider.service.js';

export const riderRoutes = Router();
riderRoutes.use(authenticate, requireRole('RIDER', 'ADMIN'));
riderRoutes.get('/orders', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(await listRiderOrders());
});
