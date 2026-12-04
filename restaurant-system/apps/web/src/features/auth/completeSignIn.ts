/**
 * Runs after any successful sign-in (OTP or email): merges the guest bag into the account's bag,
 * then continues to where the diner was headed (returnTo). Without a returnTo, kitchen staff go to
 * /kitchen, admins to /admin, and everyone else to the menu.
 */
import type { NavigateFunction } from 'react-router-dom';
import { useCartStore } from '@/features/cart/cart.store';
import { paths, withTable } from '@/lib/paths';
import { getSession } from './hooks/useAuth';

/** Only same-site paths are allowed, so a crafted link can't redirect off-site. */
export function safeReturnTo(value: unknown): string | null {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : null;
}

export function homeFor(role: string | undefined, table?: string | null): string {
  if (role === 'KITCHEN') return paths.kitchen;
  if (role === 'ADMIN') return paths.admin;
  return withTable(paths.menu, table);
}

export async function completeSignIn(
  navigate: NavigateFunction,
  { returnTo, table }: { returnTo?: string | null; table?: string | null },
): Promise<void> {
  try {
    await useCartStore.getState().mergeAfterLogin();
  } catch {
    // A merge failure must not block sign-in; the bag re-syncs on the next load.
  }
  navigate(safeReturnTo(returnTo) ?? homeFor(getSession()?.user.role, table), { replace: true });
}
