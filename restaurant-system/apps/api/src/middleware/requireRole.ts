/** Allows the request only if req.user has one of the given roles. Use after `authenticate`. */
import type { Role } from '@studio-cafe/shared';
import type { RequestHandler } from 'express';
import { HttpError } from '../utils/httpError.js';

export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) throw new HttpError(401, 'Please sign in', 'UNAUTHENTICATED');
    if (!roles.includes(req.user.role)) throw new HttpError(403, 'You do not have access to this', 'FORBIDDEN');
    next();
  };
