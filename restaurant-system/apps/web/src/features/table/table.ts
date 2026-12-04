/**
 * The diner's table, from the QR code on it ({WEB_ORIGIN}/menu?table=04).
 *
 * - validateTable() accepts whole numbers 1..table_count only (same rule as PUT /cart/table).
 * - The table lives in a per-tab session store (cleared when the tab closes) and, through
 *   cartApi.setTable(), in the API's signed guest cookie and on the cart record.
 * - useCurrentTable() is what screens read: the ?table= in the URL if there is one, else the stored table.
 */
import { useSearchParams } from 'react-router-dom';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { cartApi } from '@/features/cart/services/cartService';
import { parseTableParam } from '@/lib/table';

/** Table labels are shown zero-padded, like the printed cards: 4 -> "04". */
export const formatTable = (table: number): string => String(table).padStart(2, '0');

export type TableCheck = { ok: true; table: number; label: string } | { ok: false; message: string };

export function validateTable(raw: string | null | undefined, tableCount: number): TableCheck {
  const value = (raw ?? '').trim();
  const table = /^\d{1,3}$/.test(value) ? Number(value) : NaN;
  if (Number.isInteger(table) && table >= 1 && table <= tableCount) return { ok: true, table, label: formatTable(table) };
  const shown = value.length > 12 ? `${value.slice(0, 12)}…` : value;
  return {
    ok: false,
    message: shown
      ? `We couldn't find table “${shown}”. Tables are numbered 1 to ${tableCount}, so please ask a member of staff.`
      : `That table code didn't work. Please ask a member of staff.`,
  };
}

interface TableState {
  /** Zero-padded label, e.g. "04", or null when the diner isn't at a table. */
  table: string | null;
  setTable(table: number | null): void;
}

export const useTableStore = create<TableState>()(
  persist(
    (set) => ({
      table: null,
      setTable: (table) => set({ table: table === null ? null : formatTable(table) }),
    }),
    { name: 'studio-cafe.table', storage: createJSONStorage(() => window.sessionStorage) },
  ),
);

/** Saves a table locally and on the server (cookie + cart). Server errors are not fatal: the local copy still prefills checkout. */
export async function rememberTable(table: number | null): Promise<void> {
  useTableStore.getState().setTable(table);
  try {
    await cartApi.setTable(table);
  } catch {
    // Offline or the API rejected it; checkout validates the table again when the order is placed.
  }
}

/** The table for this screen: ?table= in the URL first, else the one remembered for this tab. */
export function useCurrentTable(): string | null {
  const [searchParams] = useSearchParams();
  const stored = useTableStore((s) => s.table);
  return parseTableParam(searchParams.get('table')) ?? stored;
}
