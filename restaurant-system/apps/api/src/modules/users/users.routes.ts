/**
 * Users. GET /users/me/addresses lists the signed-in user's saved delivery addresses
 * (user_addresses, default first). Addresses are saved at checkout ("Save this address").
 * TODO(users): GET /me, profile updates, address edits, and admin staff management.
 */
import type { DeliveryAddress } from '@studio-cafe/shared';
import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { prisma } from '../../utils/prisma.js';

export const userRoutes = Router();

userRoutes.get('/me/addresses', authenticate, async (req, res) => {
  const rows = await prisma.userAddress.findMany({
    where: { userId: req.user!.id },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    select: { line1: true, line2: true, city: true, notes: true },
  });
  const addresses: DeliveryAddress[] = rows.map((r) => ({
    line1: r.line1,
    city: r.city,
    ...(r.line2 ? { line2: r.line2 } : {}),
    ...(r.notes ? { notes: r.notes } : {}),
  }));
  res.json(addresses);
});
