/**
 * "Order again": POST /orders/:id/reorder adds the order's dishes to the cart at today's prices,
 * then we open the cart with a toast saying what was added and what wasn't.
 */
import type { ReorderResult } from '@studio-cafe/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getAuthErrorMessage as getErrorMessage } from '@/features/auth/services/authService';
import { useCartStore } from '@/features/cart/cart.store';
import { paths, withTable } from '@/lib/paths';
import { orderApi } from './services/orders.service';
import { track } from '@/lib/analytics';

/** Router state the cart page reads to show a toast on arrival. */
export interface CartRouteState {
  toast?: string;
  toastTone?: 'success' | 'warning';
}

const items = (n: number) => (n === 1 ? '1 item' : `${n} items`);

/** "3 items added. 1 item is unavailable: Dry-Aged Ribeye 300g." */
export function reorderMessage(result: ReorderResult): string {
  const added = result.added > 0 ? `${items(result.added)} added.` : 'Nothing could be added.';
  if (!result.skipped.length) return added;
  const n = result.skipped.length;
  const names = result.skipped.map((s) => s.name).join(', ');
  return `${added} ${items(n)} ${n === 1 ? 'is' : 'are'} unavailable: ${names}.`;
}

export function useReorder(table: string | null) {
  const navigate = useNavigate();
  const load = useCartStore((s) => s.load);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reorder(orderId: string) {
    setError(null);
    setPendingId(orderId);
    try {
      const result = await orderApi.reorder(orderId);
      track('reorder_clicked', { added: result.added, skipped: result.skipped.length });
      if (result.added === 0) {
        setError(`${reorderMessage(result)} Have a look at today's menu instead.`);
        return;
      }
      await load();
      const state: CartRouteState = { toast: reorderMessage(result), toastTone: result.skipped.length ? 'warning' : 'success' };
      navigate(withTable(paths.cart, table), { state });
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setPendingId(null);
    }
  }

  return { reorder, pendingId, error };
}
