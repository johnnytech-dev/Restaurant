/**
 * Mounted once (App). When a URL carries ?table= (from a table's QR code), checks it against the
 * restaurant's table count, remembers a valid table (session + signed cookie + cart) and normalises
 * the URL to the padded label; an invalid value shows a friendly toast and is dropped from the URL.
 */
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Toast } from '@/components/ui';
import { restaurantApi } from '@/features/restaurant/restaurantService';
import { rememberTable, validateTable } from './table';
import { track } from '@/lib/analytics';

/** Used when restaurant info can't be loaded (offline): the server validates again at checkout. */
const FALLBACK_TABLE_COUNT = 99;

export function TableSync() {
  const [searchParams, setSearchParams] = useSearchParams();
  const raw = searchParams.get('table');
  const handled = useRef<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (raw === null || raw === handled.current) return;
    handled.current = raw;
    let cancelled = false;
    restaurantApi
      .get()
      .then((info) => info.tableCount, () => FALLBACK_TABLE_COUNT)
      .then((tableCount) => {
        if (cancelled) return;
        const check = validateTable(raw, tableCount);
        if (check.ok) {
          void rememberTable(check.table);
          track('qr_table_scanned', { table: check.table });
          if (raw === check.label) return;
          handled.current = check.label;
        } else {
          setToast(check.message);
        }
        setSearchParams(
          (current) => {
            const next = new URLSearchParams(current);
            if (check.ok) next.set('table', check.label);
            else next.delete('table');
            return next;
          },
          { replace: true },
        );
      });
    return () => {
      cancelled = true;
      if (handled.current === raw) handled.current = null; // let a re-mount handle it again
    };
  }, [raw, setSearchParams]);

  return <Toast message={toast} tone="warning" durationMs={6000} onDismiss={() => setToast(null)} />;
}
