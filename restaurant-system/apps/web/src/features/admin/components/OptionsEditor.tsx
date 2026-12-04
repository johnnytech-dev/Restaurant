/**
 * Options for one dish (menu_item_options), grouped by group_name, e.g. "Portion size".
 * Extra prices are whole shillings, stored as price_delta_cents. The server keeps exactly one
 * default per group and checks that every option belongs to this dish.
 */
import { centsToWholeUgx, parseUgxInput, type AdminMenuItemDetail, type AdminMenuOption } from '@studio-cafe/shared';
import { Plus, Star, Trash2 } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui';
import { formatCents } from '@/lib/format';
import { adminApi } from '../services/adminApi';
import { ConfirmDialog, errorMessage } from './AdminUi';

const groupDigits = (n: number) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const inputCls = 'h-10 w-full rounded border border-border bg-white px-3 text-[15px] text-ink focus:border-ink focus:outline-none focus:ring-4 focus:ring-orange-100';

function OptionRow({ item, option, onChange }: { item: AdminMenuItemDetail; option: AdminMenuOption; onChange: (next: AdminMenuItemDetail) => void }) {
  const [name, setName] = useState(option.name);
  const [price, setPrice] = useState(groupDigits(centsToWholeUgx(option.priceDeltaCents)));
  const [sort, setSort] = useState(String(option.sortOrder));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    setName(option.name);
    setPrice(groupDigits(centsToWholeUgx(option.priceDeltaCents)));
    setSort(String(option.sortOrder));
  }, [option]);

  const priceCents = parseUgxInput(price);
  const sortOrder = /^\d{1,5}$/.test(sort) ? Number(sort) : null;
  const dirty = name.trim() !== option.name || priceCents !== option.priceDeltaCents || sortOrder !== option.sortOrder;

  async function run(fn: () => Promise<AdminMenuItemDetail>) {
    setBusy(true);
    setError(null);
    try {
      onChange(await fn());
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function save() {
    if (!name.trim()) return setError('Enter a name.');
    if (priceCents === null) return setError('Enter the extra price in whole shillings (0 for none).');
    if (sortOrder === null) return setError('Order must be a whole number.');
    void run(() => adminApi.updateOption(item.id, option.id, { name: name.trim(), priceDeltaCents: priceCents, sortOrder }));
  }

  return (
    <li className="border-b border-border py-3 last:border-b-0">
      <div className="grid grid-cols-[1fr_auto] items-center gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_72px_auto]">
        <input aria-label="Option name" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} maxLength={80} />
        <input aria-label="Extra price (UGX)" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} className={`${inputCls} hidden sm:block`} />
        <input aria-label="Display order" inputMode="numeric" value={sort} onChange={(e) => setSort(e.target.value)} className={`${inputCls} hidden sm:block`} />
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={busy || option.isDefault}
            onClick={() => void run(() => adminApi.updateOption(item.id, option.id, { isDefault: true }))}
            aria-pressed={option.isDefault}
            title={option.isDefault ? 'Default option' : 'Make default'}
            className="flex h-10 items-center gap-1 rounded px-2 text-sm font-medium text-ink hover:bg-orange-100 disabled:cursor-default disabled:hover:bg-transparent"
          >
            <Star className={option.isDefault ? 'h-4 w-4 fill-orange-500 text-ink' : 'h-4 w-4 text-ink-soft'} aria-hidden="true" />
            <span className="hidden md:inline">{option.isDefault ? 'Default' : 'Make default'}</span>
          </button>
          <Button variant="outline" className="min-h-[40px] px-3" disabled={!dirty || busy} onClick={save}>
            Save
          </Button>
          <button type="button" onClick={() => setConfirm(true)} disabled={busy} aria-label={`Delete ${option.name}`} className="flex h-10 w-10 items-center justify-center rounded text-danger-600 hover:bg-danger-50">
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {/* Phones: price and order on their own row */}
        <div className="col-span-2 grid grid-cols-2 gap-2 sm:hidden">
          <input aria-label="Extra price (UGX)" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} className={inputCls} />
          <input aria-label="Display order" inputMode="numeric" value={sort} onChange={(e) => setSort(e.target.value)} className={inputCls} />
        </div>
      </div>
      <p className="mt-1 text-xs text-ink-soft">
        Diners pay {formatCents(item.priceCents + (priceCents ?? option.priceDeltaCents))}
        {option.priceDeltaCents > 0 ? ` (+${formatCents(option.priceDeltaCents)})` : ' (no extra charge)'}
      </p>
      {error && (
        <p role="alert" className="mt-1 text-sm text-danger-600">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={confirm}
        title={`Delete "${option.name}"?`}
        confirmLabel="Delete option"
        danger
        busy={busy}
        onClose={() => setConfirm(false)}
        onConfirm={() => void run(() => adminApi.deleteOption(item.id, option.id)).then((ok) => ok && setConfirm(false))}
      >
        <p>Bags that chose this option lose that line. Past receipts keep the option name they were sold with.</p>
        {option.isDefault && <p>Another option in “{option.groupName}” becomes the default.</p>}
      </ConfirmDialog>
    </li>
  );
}

export function OptionsEditor({ item, onChange }: { item: AdminMenuItemDetail; onChange: (next: AdminMenuItemDetail) => void }) {
  const listId = useId();
  const groups = [...new Set(item.options.map((o) => o.groupName))];
  const [group, setGroup] = useState(groups[0] ?? 'Portion size');
  const [name, setName] = useState('');
  const [price, setPrice] = useState('0');
  const [isDefault, setIsDefault] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add(event: FormEvent) {
    event.preventDefault();
    const priceCents = parseUgxInput(price);
    if (!group.trim() || !name.trim()) return setError('Enter a group and an option name.');
    if (priceCents === null) return setError('Enter the extra price in whole shillings (0 for none).');
    setBusy(true);
    setError(null);
    try {
      const sortOrder = item.options.filter((o) => o.groupName === group.trim()).length;
      onChange(await adminApi.createOption(item.id, { groupName: group.trim(), name: name.trim(), priceDeltaCents: priceCents, isDefault, sortOrder }));
      setName('');
      setPrice('0');
      setIsDefault(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="options-title" className="mt-8 border-t border-border pt-5">
      <h3 id="options-title" className="text-base font-semibold text-ink">
        Options
      </h3>
      <p className="mt-1 text-sm text-ink-soft">Choices such as portion size. Each group has one default, which is what diners get if they don't choose.</p>

      {groups.length === 0 ? (
        <p className="mt-3 text-sm text-ink-soft">This dish has no options. Diners add it straight to their cart.</p>
      ) : (
        groups.map((g) => (
          <div key={g} className="mt-4 rounded border border-border px-4">
            <div className="flex items-center justify-between border-b border-border py-2">
              <h4 className="text-sm font-semibold text-ink">{g}</h4>
              <span className="hidden text-xs text-ink-soft sm:block">Name · extra price (UGX) · order</span>
            </div>
            <ul>
              {item.options
                .filter((o) => o.groupName === g)
                .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
                .map((o) => (
                  <OptionRow key={o.id} item={item} option={o} onChange={onChange} />
                ))}
            </ul>
          </div>
        ))
      )}

      <form onSubmit={add} className="mt-4 rounded border border-dashed border-ink/30 p-4">
        <p className="text-sm font-semibold text-ink">Add an option</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_140px_auto]">
          <label className="text-sm text-ink-soft">
            Group
            <input list={listId} value={group} onChange={(e) => setGroup(e.target.value)} className={`${inputCls} mt-1`} maxLength={60} placeholder="Portion size" />
            <datalist id={listId}>
              {groups.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </label>
          <label className="text-sm text-ink-soft">
            Option name
            <input value={name} onChange={(e) => setName(e.target.value)} className={`${inputCls} mt-1`} maxLength={80} placeholder="Double Patty (350g)" />
          </label>
          <label className="text-sm text-ink-soft">
            Extra price (UGX)
            <input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} className={`${inputCls} mt-1`} />
          </label>
          <div className="flex items-end">
            <Button type="submit" loading={busy} className="min-h-[40px] w-full" leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}>
              Add
            </Button>
          </div>
        </div>
        <label className="mt-2 flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} className="h-4 w-4 accent-orange-500" /> Make this the default for the group
        </label>
        {error && (
          <p role="alert" className="mt-2 text-sm text-danger-600">
            {error}
          </p>
        )}
      </form>
    </section>
  );
}
