import type { MenuItemSummary } from '@studio-cafe/shared';
import { AnimatePresence, motion } from 'framer-motion';
import { Search, X } from 'lucide-react';
import { useState } from 'react';
import { Spinner } from '@/components/ui';
import { SoldOutToggle } from './SoldOutToggle';

interface SoldOutManagerProps {
  open: boolean;
  items: MenuItemSummary[] | null;
  busyId: string | null;
  onToggle: (item: MenuItemSummary, isAvailable: boolean) => void;
  onClose: () => void;
}

/** Full-height side sheet: search every dish and switch it between Available and Sold out. */
/** Categories in the order the menu lists them (the API returns dishes in category order). */
function categoriesOf(items: MenuItemSummary[]) {
  const seen = new Map<string, { id: string; name: string }>();
  for (const item of items) if (!seen.has(item.category)) seen.set(item.category, { id: item.category, name: item.categoryName });
  return [...seen.values()];
}

export function SoldOutManager({ open, items, busyId, onToggle, onClose }: SoldOutManagerProps) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const visible = items?.filter((i) => !q || i.name.toLowerCase().includes(q)) ?? [];

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="fixed inset-0 z-30 bg-ink/50" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} aria-hidden="true" />
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="sold-out-title"
            className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-k-border bg-k-card text-k-text shadow-lg"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
          >
            <div className="flex items-center justify-between border-b border-k-border px-5 py-3">
              <h2 id="sold-out-title" className="text-h2 font-semibold">
                Sold-out items
              </h2>
              <button type="button" autoFocus onClick={onClose} aria-label="Close" className="flex h-14 w-14 items-center justify-center rounded-full transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:bg-k-surface">
                <X className="h-6 w-6" aria-hidden="true" />
              </button>
            </div>
            <div className="border-b border-k-border p-4">
              <label className="flex h-14 items-center gap-2 rounded-input border border-k-border bg-k-bg px-4 focus-within:border-orange-500 focus-within:shadow-focus">
                <Search className="h-5 w-5 text-k-soft" aria-hidden="true" />
                <span className="sr-only">Search dishes</span>
                <input value={query} onChange={(e) => setQuery(e.target.value)} type="search" placeholder="Search dishes" className="h-full flex-1 bg-transparent text-[17px] text-k-text placeholder:text-k-soft focus:outline-none" />
              </label>
            </div>
            <div className="flex-1 overflow-y-auto p-2">
              {!items ? (
                <div className="flex justify-center py-10 text-k-soft">
                  <Spinner size={24} label="Loading dishes" />
                </div>
              ) : visible.length === 0 ? (
                <p className="p-4 text-base text-k-soft">No dishes match “{query}”.</p>
              ) : (
                categoriesOf(visible).map((category) => {
                  const group = visible.filter((i) => i.category === category.id);
                  if (!group.length) return null;
                  return (
                    <section key={category.id} className="mb-3">
                      <h3 className="px-3 pb-1 pt-3 text-small font-semibold text-k-soft">{category.name}</h3>
                      {group.map((item) => (
                        <SoldOutToggle
                          key={item.id}
                          name={item.name}
                          isAvailable={item.isAvailable}
                          busy={busyId === item.id}
                          onChange={(available) => onToggle(item, available)}
                        />
                      ))}
                    </section>
                  );
                })
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
