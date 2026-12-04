/** Stands in for src/utils/prisma.ts in the end-to-end server: the in-memory fake database. */
import { fake } from '../fakePrisma.js';

export { errorText, isUniqueViolation } from '../../utils/prisma.js';
export const prisma = fake.prisma;
export const baseClient = fake.prisma;
export function withTransactionScope<T>(_tx: unknown, fn: () => Promise<T>): Promise<T> {
  return fn();
}
export { fake };
