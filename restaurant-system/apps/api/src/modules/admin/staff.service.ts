/**
 * Staff accounts (users with role KITCHEN, RIDER or ADMIN).
 *
 * Rules:
 * - Accounts are never deleted, only deactivated; deactivated users can't sign in (and their
 *   existing sessions stop working: see middleware/auth.ts).
 * - An admin can't deactivate or demote themselves, and the last active admin can't be removed.
 * - Passwords are stored as bcrypt hashes. New accounts and resets get a random temporary password
 *   that is returned once and never stored in plain text.
 */
import { randomInt } from 'node:crypto';
import { passwordProblem, type AdminStaffRow, type StaffCreateInput, type StaffPasswordResult, type StaffRole } from '@studio-cafe/shared';
import bcrypt from 'bcryptjs';
import { forgetUser } from '../../middleware/auth.js';
import { HttpError } from '../../utils/httpError.js';
import { isUniqueViolation, prisma } from '../../utils/prisma.js';
import { isUuid } from '../menu/menu.service.js';
import { audit } from './audit.service.js';

export const BCRYPT_ROUNDS = 12;
const STAFF = ['KITCHEN', 'RIDER', 'ADMIN'] as const;

const select = { id: true, fullName: true, email: true, phone: true, role: true, isActive: true, createdAt: true, lastSignInAt: true } as const;
type StaffRecord = { id: string; fullName: string | null; email: string | null; phone: string | null; role: string; isActive: boolean; createdAt: Date; lastSignInAt: Date | null };

const toRow = (u: StaffRecord): AdminStaffRow => ({
  ...u,
  role: u.role as AdminStaffRow['role'],
  createdAt: u.createdAt.toISOString(),
  lastSignInAt: u.lastSignInAt?.toISOString() ?? null,
});

export async function listStaff(): Promise<AdminStaffRow[]> {
  const rows = await prisma.user.findMany({ where: { role: { in: [...STAFF] } }, orderBy: [{ role: 'asc' }, { createdAt: 'asc' }], select });
  return rows.map(toRow);
}

/** 14 characters from an unambiguous alphabet (no 0/O, 1/l/I), always with letters and digits. */
export function generateTemporaryPassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const all = letters + digits;
  for (;;) {
    let out = '';
    for (let i = 0; i < 14; i++) out += all[randomInt(all.length)];
    if (!passwordProblem(out)) return out;
  }
}

async function hash(password: string): Promise<string> {
  const problem = passwordProblem(password);
  if (problem) throw new HttpError(400, problem, 'WEAK_PASSWORD', { field: 'password' });
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

async function findStaff(id: string) {
  const user = isUuid(id) ? await prisma.user.findUnique({ where: { id }, select }) : null;
  if (!user || !(STAFF as readonly string[]).includes(user.role)) throw new HttpError(404, "We couldn't find that staff member.", 'NOT_FOUND');
  return user;
}

export async function createStaff(input: StaffCreateInput & { password?: string }): Promise<StaffPasswordResult> {
  const temporaryPassword = input.password ?? generateTemporaryPassword();
  const passwordHash = await hash(temporaryPassword);
  let user: StaffRecord;
  try {
    user = await prisma.user.create({
      data: { fullName: input.fullName, email: input.email.toLowerCase(), role: input.role, passwordHash, isActive: true, mustChangePassword: true },
      select,
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, 'Someone already uses that email address.', 'DUPLICATE_EMAIL', { field: 'email' });
    throw error;
  }
  await audit({ action: 'staff.create', entity: 'user', entityId: user.id, after: { fullName: user.fullName, email: user.email, role: user.role } });
  return { staff: toRow(user), temporaryPassword };
}

export async function resetStaffPassword(id: string): Promise<StaffPasswordResult> {
  const user = await findStaff(id);
  const temporaryPassword = generateTemporaryPassword();
  await prisma.user.update({ where: { id }, data: { passwordHash: await hash(temporaryPassword), mustChangePassword: true, failedLoginCount: 0, lockedUntil: null } });
  forgetUser(id);
  await audit({ action: 'staff.reset_password', entity: 'user', entityId: id });
  return { staff: toRow(user), temporaryPassword };
}

async function activeAdmins(): Promise<number> {
  return prisma.user.count({ where: { role: 'ADMIN', isActive: true } });
}

/** Change role and/or active status, with the self and last-admin protections. */
export async function updateStaff(actorId: string, id: string, patch: { role?: StaffRole; isActive?: boolean; fullName?: string }): Promise<AdminStaffRow> {
  const user = await findStaff(id);
  const demoting = patch.role !== undefined && patch.role !== 'ADMIN' && user.role === 'ADMIN';
  const deactivating = patch.isActive === false && user.isActive;
  if (id === actorId && (demoting || deactivating)) {
    throw new HttpError(400, deactivating ? "You can't deactivate your own account." : "You can't remove your own admin role.", 'SELF_CHANGE');
  }
  if (user.role === 'ADMIN' && user.isActive && (demoting || deactivating) && (await activeAdmins()) <= 1) {
    throw new HttpError(409, 'This is the last active admin. Make someone else an admin first.', 'LAST_ADMIN');
  }
  const updated = await prisma.user.update({ where: { id }, data: patch, select });
  forgetUser(id); // the new role / status applies to their next request
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const key of Object.keys(patch) as (keyof typeof patch)[]) {
    if (patch[key] !== undefined && patch[key] !== user[key]) {
      before[key] = user[key];
      after[key] = patch[key];
    }
  }
  const action = deactivating ? 'staff.deactivate' : patch.isActive === true && !user.isActive ? 'staff.reactivate' : patch.role && patch.role !== user.role ? 'staff.role_change' : 'staff.update';
  if (Object.keys(after).length) await audit({ action, entity: 'user', entityId: id, before, after });
  return toRow(updated);
}
