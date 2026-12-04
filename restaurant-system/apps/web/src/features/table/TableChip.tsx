/**
 * "Table 04 · Change" chip for the menu header. Change opens a small dialog to type another
 * table number, or to say the diner isn't at a table (clears it everywhere).
 */
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Input } from '@/components/ui';
import { useRestaurantInfo } from '@/features/restaurant/restaurantService';
import { rememberTable, useCurrentTable, validateTable } from './table';

import { t } from '@/i18n';
export function TableChip() {
  const table = useCurrentTable();
  const [open, setOpen] = useState(false);
  if (!table) return null;
  return (
    <>
      <span className="flex items-center whitespace-nowrap rounded-full bg-orange-100 pl-2.5 text-xs font-semibold tabular-nums text-ink">
        <span>{t('tableChip.table')}{table}</span>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Change table (now Table ${table})`}
          className="ml-1 min-h-[32px] rounded-full px-2 text-xs font-semibold text-ink underline decoration-orange-700 underline-offset-2 [@media(hover:hover)]:hover:decoration-orange-700"
        >
          {t('tableChip.change')}</button>
      </span>
      <ChangeTableDialog open={open} current={table} onClose={() => setOpen(false)} />
    </>
  );
}

function ChangeTableDialog({ open, current, onClose }: { open: boolean; current: string; onClose: () => void }) {
  const titleId = useId();
  const info = useRestaurantInfo();
  const [, setSearchParams] = useSearchParams();
  const [value, setValue] = useState(current);
  const [error, setError] = useState<string | undefined>();
  const tableCount = info?.tableCount ?? 99;

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Reset the field each time the dialog opens (not on every parent render).
  useEffect(() => {
    if (!open) return;
    setValue(String(Number(current) || ''));
    setError(undefined);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCloseRef.current();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function apply(table: number | null, label: string | null) {
    void rememberTable(table);
    setSearchParams(
      (params) => {
        const next = new URLSearchParams(params);
        if (label) next.set('table', label);
        else next.delete('table');
        return next;
      },
      { replace: true },
    );
    onClose();
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const check = validateTable(value, tableCount);
    if (!check.ok) {
      setError(`Enter a table number from 1 to ${tableCount}.`);
      return;
    }
    apply(check.table, check.label);
  }

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
          <motion.div className="absolute inset-0 bg-ink/35 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} aria-hidden="true" />
          <motion.form
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            onSubmit={handleSubmit}
            noValidate
            className="relative w-full max-w-md rounded-t-sheet bg-white p-6 pb-[calc(24px+env(safe-area-inset-bottom))] shadow-lg sm:rounded-sheet"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            <h2 id={titleId} className="text-h3 font-semibold text-ink">
              {t('tableChip.changeTable')}</h2>
            <p className="mt-1.5 text-body text-ink-soft">{t('tableChip.theNumberIsOnThe')}</p>
            <Input
              containerClassName="mt-4"
              label={t('tableChip.tableNumber')}
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              value={value}
              onChange={(e) => {
                setValue(e.target.value.replace(/\D/g, '').slice(0, 3));
                setError(undefined);
              }}
              error={error}
            />
            <div className="mt-5 grid grid-cols-2 gap-3">
              <Button type="button" variant="secondary" onClick={() => apply(null, null)}>
                {t('tableChip.notAtATable')}</Button>
              <Button type="submit">{t('tableChip.saveTable')}</Button>
            </div>
          </motion.form>
        </div>
      )}
    </AnimatePresence>
  );
}
