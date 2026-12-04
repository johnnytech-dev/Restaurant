/**
 * Auth business logic over the users table: email/password login (staff), find-or-create customers
 * after OTP verification, and session JWTs ({ sub: userId, role }). Password hashes never leave here.
 */
import type { AuthSession, Role } from '@studio-cafe/shared';
import type { User } from '@prisma/client';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { HttpError } from '../../utils/httpError.js';
import { metric } from '../../utils/metrics.js';
import { logger } from '../../utils/logger.js';
import { prisma } from '../../utils/prisma.js';
import { forgetUser } from '../../middleware/auth.js';

/** Staff lockout: this many failed passwords within the window lock the account for LOCK_MS. */
export const LOCKOUT = { maxFailures: 5, windowMs: 15 * 60_000, lockMs: 15 * 60_000 } as const;

const SESSION_TTL = { remembered: '30d', default: '12h' } as const;

// Compared against when the email is unknown, so response time doesn't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('timing-equalizer-not-a-password', 10);
const isBcryptHash = (hash: string | null): hash is string => !!hash && /^\$2[aby]\$\d{2}\$/.test(hash);

const invalidCredentials = () =>
  new HttpError(401, 'That email and password don’t match. Please try again.', 'INVALID_CREDENTIALS');

/** Phone sign-in creates the customer on first use; the name is collected later. */
export async function findOrCreateUserByPhone(phone: string): Promise<User> {
  const user = await prisma.user.upsert({ where: { phone }, update: {}, create: { phone } });
  if (!user.isActive) throw new HttpError(403, 'This account is disabled.', 'ACCOUNT_DISABLED');
  return user;
}

/**
 * Email/password sign-in. 5 wrong passwords within 15 minutes lock the account for 15 minutes. A locked
 * account gets the same generic answer as a wrong password (nothing reveals whether an email exists or is
 * locked); the lock is recorded in the admin audit log.
 */
export async function loginWithEmail(email: string, password: string, now: Date = new Date()): Promise<User> {
  const user = await prisma.user.findUnique({ where: { email: email.trim() } }); // email is citext
  const locked = Boolean(user?.lockedUntil && user.lockedUntil > now);
  // Seed placeholders ("REPLACE_WITH_BCRYPT_HASH") are not bcrypt hashes and can never match.
  const hash = !locked && isBcryptHash(user?.passwordHash ?? null) ? user!.passwordHash! : DUMMY_HASH;
  const ok = await bcrypt.compare(password, hash);
  if (!user || locked || hash === DUMMY_HASH || !ok) {
    if (user && !locked) await recordFailedLogin(user, now);
    throw invalidCredentials();
  }
  if (!user.isActive) throw new HttpError(403, 'This account is disabled.', 'ACCOUNT_DISABLED');
  if (user.failedLoginCount || user.lockedUntil) {
    await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, failedLoginWindowStart: null, lockedUntil: null } });
  }
  return user;
}

async function recordFailedLogin(user: User, now: Date): Promise<void> {
  const fresh = !user.failedLoginWindowStart || now.getTime() - user.failedLoginWindowStart.getTime() > LOCKOUT.windowMs;
  const count = fresh ? 1 : user.failedLoginCount + 1;
  if (count >= LOCKOUT.maxFailures) {
    await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, failedLoginWindowStart: null, lockedUntil: new Date(now.getTime() + LOCKOUT.lockMs) } });
    metric('auth_lockout', { role: user.role });
    logger.warn('account locked after failed sign-ins', { userId: user.id, minutes: LOCKOUT.lockMs / 60_000 });
    const { audit } = await import('../admin/audit.service.js');
    await audit({ action: 'auth.lockout', entity: 'user', entityId: user.id, after: { lockedMinutes: LOCKOUT.lockMs / 60_000 } });
  } else {
    await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: count, failedLoginWindowStart: fresh ? now : user.failedLoginWindowStart } });
  }
}

/** Signed-in user sets a new password (required first for mustChangePassword accounts). */
export async function changePassword(userId: string, currentPassword: string, newPassword: string): Promise<User> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !isBcryptHash(user.passwordHash)) throw new HttpError(400, 'This account signs in with a phone code and has no password.', 'NO_PASSWORD');
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) throw new HttpError(400, 'Your current password is not correct.', 'WRONG_PASSWORD', { field: 'currentPassword' });
  if (currentPassword === newPassword) throw new HttpError(400, 'Choose a password different from the current one.', 'SAME_PASSWORD', { field: 'newPassword' });
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: await bcrypt.hash(newPassword, 12), mustChangePassword: false, failedLoginCount: 0, lockedUntil: null },
  });
  forgetUser(userId);
  return updated;
}

export function createSession(user: User, options: { rememberDevice?: boolean } = {}): AuthSession {
  // Shown on the admin Staff page. Best effort: a failed write never blocks sign-in.
  void Promise.resolve()
    .then(() => prisma.user.update({ where: { id: user.id }, data: { lastSignInAt: new Date() } }))
    .catch(() => undefined);
  const token = jwt.sign({ sub: user.id, role: user.role }, env.JWT_SECRET, {
    expiresIn: options.rememberDevice ? SESSION_TTL.remembered : SESSION_TTL.default,
  });
  return {
    token,
    user: {
      id: user.id,
      fullName: user.fullName ?? '',
      role: user.role as Role,
      phone: user.phone ?? undefined,
      email: user.email ?? undefined,
      ...(user.mustChangePassword ? { mustChangePassword: true } : {}),
    },
  };
}
