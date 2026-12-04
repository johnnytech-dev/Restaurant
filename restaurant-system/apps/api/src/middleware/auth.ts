/** Verifies the Bearer JWT and attaches { id, role } to req.user. */
import type { Role } from '@studio-cafe/shared';
import type { Request, RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { HttpError } from '../utils/httpError.js';
import { prisma } from '../utils/prisma.js';

export interface RequestUser {
  id: string;
  role: Role;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: RequestUser;
    }
  }
}

function readToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  return header?.startsWith('Bearer ') ? header.slice(7) : undefined;
}

function verify(token: string): RequestUser {
  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as { sub: string; role: Role };
    return { id: payload.sub, role: payload.role };
  } catch {
    throw new HttpError(401, 'Your session has expired. Please sign in again.', 'UNAUTHENTICATED');
  }
}

/**
 * A token stays valid until it expires, so every request also checks the account: a deactivated user
 * is signed out, and a changed role (e.g. an admin demoted to kitchen) applies right away.
 * Looked up at most every 30 s per user; staff changes clear the entry immediately (forgetUser).
 */
const ACCOUNT_CACHE_MS = 30_000;
const accounts = new Map<string, { at: number; isActive: boolean; role: Role; mustChangePassword: boolean } | null>();

export function forgetUser(userId: string) {
  accounts.delete(userId);
}

/** The only request a "must change password" account may make. */
const PASSWORD_CHANGE_PATH = '/api/auth/change-password';

async function current(user: RequestUser, req: Request): Promise<RequestUser> {
  let entry = accounts.get(user.id);
  if (entry === undefined || (entry && Date.now() - entry.at > ACCOUNT_CACHE_MS)) {
    const row = await prisma.user.findUnique({ where: { id: user.id }, select: { isActive: true, role: true, mustChangePassword: true } }).catch(() => null);
    entry = row ? { at: Date.now(), isActive: row.isActive, role: row.role as Role, mustChangePassword: Boolean(row.mustChangePassword) } : null;
    if (row) accounts.set(user.id, entry);
  }
  if (!entry) return user; // unknown here (e.g. not created yet): the signed token is trusted
  if (!entry.isActive) throw new HttpError(401, 'This account is disabled. Ask an admin for help.', 'ACCOUNT_DISABLED');
  if (entry.mustChangePassword && req.originalUrl.split('?')[0] !== PASSWORD_CHANGE_PATH) {
    throw new HttpError(403, 'Choose a new password before continuing.', 'PASSWORD_CHANGE_REQUIRED');
  }
  return { id: user.id, role: entry.role };
}

/** Requires a valid session. */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const token = readToken(req);
  if (!token) throw new HttpError(401, 'Please sign in', 'UNAUTHENTICATED');
  req.user = await current(verify(token), req);
  next();
};

/** Attaches req.user when a token is sent; guests pass through. An invalid token is still a 401. */
export const optionalAuthenticate: RequestHandler = async (req, _res, next) => {
  const token = readToken(req);
  if (token) req.user = await current(verify(token), req);
  next();
};
