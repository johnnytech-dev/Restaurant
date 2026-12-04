/**
 * The Prisma client (Neon pooled connection, DATABASE_URL).
 *
 * `prisma` is a thin proxy: inside `withTransactionScope(tx, fn)` every call (including
 * `prisma.$transaction`) runs on that one transaction. Services don't need to know; it lets
 * scripts/verify-db.ts run real service code against Neon inside a transaction it then rolls back.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma, PrismaClient } from '@prisma/client';

export const baseClient = new PrismaClient();

const scope = new AsyncLocalStorage<Prisma.TransactionClient>();

export function withTransactionScope<T>(tx: Prisma.TransactionClient, fn: () => Promise<T>): Promise<T> {
  return scope.run(tx, fn);
}

export const prisma = new Proxy(baseClient, {
  get(target, prop, receiver) {
    const tx = scope.getStore();
    if (!tx) return Reflect.get(target, prop, receiver);
    if (prop === '$transaction') {
      // Already inside a transaction: run nested work on the same one.
      return (arg: unknown) => (typeof arg === 'function' ? (arg as (t: Prisma.TransactionClient) => unknown)(tx) : Promise.all(arg as Promise<unknown>[]));
    }
    return Reflect.get(tx as object, prop);
  },
}) as PrismaClient;

/** Postgres error helpers. Prisma wraps trigger/constraint errors in different classes. */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError
    ? error.code === 'P2002'
    : (error as { code?: string } | null)?.code === 'P2002';
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
