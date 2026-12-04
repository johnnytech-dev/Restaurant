/**
 * Order endpoints. Diners (signed in or guest cookie) place, view, cancel and rate their orders;
 * staff move them through the kitchen with PATCH /orders/:id/status. :id is the order id or "SC-8001".
 */
import { Router } from 'express';
import { authenticate, optionalAuthenticate } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/requireRole.js';
import { validate } from '../../middleware/validate.js';
import {
  callStaff,
  cancelOrder,
  createOrder,
  createOrderBody,
  getOrder,
  listOrders,
  rateOrder,
  rateOrderBody,
  reorder,
  sendReceipt,
  statusBody,
  updateStatus,
} from './orders.controller.js';

export const orderRoutes = Router();

orderRoutes.patch('/:id/status', authenticate, requireRole('KITCHEN', 'RIDER', 'ADMIN'), validate(statusBody), updateStatus);

orderRoutes.use(optionalAuthenticate);
orderRoutes.post('/', validate(createOrderBody), createOrder);
orderRoutes.get('/', listOrders);
orderRoutes.get('/:id', getOrder);
orderRoutes.post('/:id/cancel', cancelOrder);
orderRoutes.post('/:id/rating', validate(rateOrderBody), rateOrder);
orderRoutes.post('/:id/call-staff', callStaff);
orderRoutes.post('/:id/reorder', reorder); // order again (owner only)
orderRoutes.post('/:id/send-receipt', sendReceipt); // resend receipt (owner or staff, 3/hour)
