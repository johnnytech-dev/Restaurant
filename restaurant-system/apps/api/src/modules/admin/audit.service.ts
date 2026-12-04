/**
 * Admin audit log (admin_audit_log): who changed what, with the row before and after.
 *
 * The acting admin travels with the request (AsyncLocalStorage, set by auditContext on /api/admin),
 * so services call audit(...) without passing the user through every function.
 * Never stores password hashes or temporary passwords: those keys are stripped.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { AdminAuditEntry } from '@studio-cafe/shared';
import type { Prisma } from '@prisma/client';
import type { RequestHandler } from 'express';
import { logger } from '../../utils/logger.js';
import { prisma } from '../../utils/prisma.js';

const actor = new AsyncLocalStorage<{ userId: string | null }>();

/** Middleware: remembers the signed-in admin for audit entries written during this request. */
export const auditContext: RequestHandler = (req, _res, next) => {
  actor.run({ userId: req.user?.id ?? null }, next);
};

/** Runs fn as the given user (tests, scripts). */
export const runAs = <T>(userId: string | null, fn: () => Promise<T>) => actor.run({ userId }, fn);

const SECRET = /password|hash|token|secret/i;

function clean(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  return JSON.parse(
    JSON.stringify(value, (key, v) => {
      if (key && SECRET.test(key)) return undefined;
      if (typeof v === 'bigint') return String(v);
      return v;
    }),
  ) as Prisma.InputJsonValue;
}

export interface AuditInput {
  action: string;
  entity: string;
  entityId?: string | number | null;
  before?: unknown;
  after?: unknown;
}

/**
 * Writes one audit entry. Called after the change succeeded. A failure here is logged, never thrown:
 * the admin's change has already been saved.
 */
export async function audit(entry: AuditInput, tx: Pick<typeof prisma, 'adminAuditLog'> = prisma): Promise<void> {
  try {
    await tx.adminAuditLog.create({
      data: {
        userId: actor.getStore()?.userId ?? null,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId == null ? null : String(entry.entityId),
        before: clean(entry.before),
        after: clean(entry.after),
      },
    });
  } catch (error) {
    logger.error('audit write failed', { action: entry.action, entity: entry.entity, error: String(error) });
  }
}

/** Only the fields that changed, for a compact before/after. */
export function changedFields<T extends Record<string, unknown>>(before: T, after: Partial<T>): { before: Partial<T>; after: Partial<T> } {
  const b: Partial<T> = {};
  const a: Partial<T> = {};
  for (const key of Object.keys(after) as (keyof T)[]) {
    if (after[key] === undefined) continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      b[key] = before[key];
      a[key] = after[key];
    }
  }
  return { before: b, after: a };
}

export async function listAudit(limit = 20): Promise<AdminAuditEntry[]> {
  const rows = await prisma.adminAuditLog.findMany({
    orderBy: { createdAt: 'desc' },
    take: Math.min(Math.max(limit, 1), 100),
    include: { user: { select: { fullName: true, email: true } } },
  });
  return rows.map((r) => ({
    id: String(r.id),
    action: r.action,
    entity: r.entity,
    entityId: r.entityId,
    before: (r.before ?? null) as Record<string, unknown> | null,
    after: (r.after ?? null) as Record<string, unknown> | null,
    userName: r.user?.fullName ?? r.user?.email ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}
