/**
 * Who is making a request: a signed-in user (Bearer token) or a guest. A guest is identified by a
 * random token in a signed, httpOnly cookie. The same token is carts.guest_token and orders.guest_token.
 */
import { randomBytes } from 'node:crypto';
import type { Role } from '@studio-cafe/shared';
import type { CookieOptions, Request, Response } from 'express';
import { env } from '../config/env.js';

export const GUEST_COOKIE = 'studio_cafe_guest';

export const guestCookieOptions: CookieOptions = {
  signed: true,
  httpOnly: true,
  sameSite: 'lax',
  secure: env.NODE_ENV === 'production',
  path: '/api',
  maxAge: 30 * 24 * 60 * 60 * 1000,
};

/** Signed cookie holding the dine-in table from a QR code (the cart keeps it too). */
export const TABLE_COOKIE = 'studio_cafe_table';
export const tableCookieOptions: CookieOptions = { ...guestCookieOptions, maxAge: 12 * 60 * 60 * 1000 };

export function tableOf(req: Request): number | null {
  const value: unknown = req.signedCookies?.[TABLE_COOKIE];
  return typeof value === 'string' && /^[1-9][0-9]{0,2}$/.test(value) ? Number(value) : null;
}

export type CartOwner = { userId: string } | { guestToken?: string };

export interface Viewer {
  userId?: string;
  role?: Role;
  guestToken?: string;
}

export function guestTokenOf(req: Request): string | undefined {
  // cookie-parser sets the value to false when the signature doesn't match.
  const value: unknown = req.signedCookies?.[GUEST_COOKIE];
  return typeof value === 'string' && /^[A-Za-z0-9_-]{20,100}$/.test(value) ? value : undefined;
}

/** The guest token for this request, issuing a new cookie if the guest doesn't have one yet. */
export function ensureGuestToken(req: Request, res: Response): string {
  const existing = guestTokenOf(req);
  if (existing) return existing;
  const token = randomBytes(24).toString('base64url');
  res.cookie(GUEST_COOKIE, token, guestCookieOptions);
  // Make it visible to the rest of this request too.
  req.signedCookies = { ...(req.signedCookies ?? {}), [GUEST_COOKIE]: token };
  return token;
}

export function cartOwnerOf(req: Request): CartOwner {
  return req.user ? { userId: req.user.id } : { guestToken: guestTokenOf(req) };
}

export function viewerOf(req: Request): Viewer {
  return req.user ? { userId: req.user.id, role: req.user.role } : { guestToken: guestTokenOf(req) };
}

export const isStaff = (viewer: Viewer) => viewer.role === 'KITCHEN' || viewer.role === 'ADMIN';
