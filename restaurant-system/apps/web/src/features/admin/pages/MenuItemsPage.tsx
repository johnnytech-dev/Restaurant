/**
 * /admin/menu: every dish in menu_items (including sold-out and archived), with search, filters,
 * sorting and paging done by the API. Sold-out toggles use the same endpoint as the kitchen and
 * both screens update live (menu:availability / menu:changed).
 */
import {
  SOCKET_EVENTS,
  type AdminMenuItem,
  type AdminMenuItemDetail,
  type AdminMenuSort,
  type AdminMenuStatusFilter,
} from '@studio-cafe/shared';
import { Archive, ArchiveRestore, Pencil, Plus, Trash2 } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Badge, Button, DietaryBadges, Toast } from '@/components/ui';
import { DishThumb } from '@/features/menu/components/DishThumb';
import { ApiError } from '@/lib/apiClient';
import { formatCents } from '@/lib/format';
import { useSocketEvent } from '@/lib/socket';
import {
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  errorMessage,
  FilterSelect,
  LoadingRows,
  PageHeader,
  Pagination,
  Panel,
  SearchBox,
  Switch,
  tableStyles,
  useAsync,
  useDebounced,
} from '../components/AdminUi';
import { DishForm } from '../components/DishForm';
import { adminApi } from '../services/adminApi';
import { MenuTabs } from '../components/MenuTabs';

const PAGE_SIZE = 15;
const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function StatusBadge({ item }: { item: AdminMenuItem }) {
  if (!item.isActive) return <Badge variant="neutral">Archived</Badge>;
  if (!item.isAvailable) return <Badge variant="soldOut" />;
  return <Badge variant="orange">Available</Badge>;
}

export default function MenuItemsPage() {
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState<AdminMenuStatusFilter>('all');
  const [sort, setSort] = useState<`${AdminMenuSort}:${'asc' | 'desc'}`>('category:asc');
  const [page, setPage] = useState(1);
  const term = useDebounced(search.trim());
  const [sortKey, order] = sort.split(':') as [AdminMenuSort, 'asc' | 'desc'];

  const categories = useAsync(() => adminApi.listCategories(), []);
  const list = useAsync(
    () => adminApi.listItems({ search: term || undefined, categoryId: categoryId || undefined, status, sort: sortKey, order, page, pageSize: PAGE_SIZE }),
    [term, categoryId, status, sortKey, order, page],
  );

  const [editing, setEditing] = useState<AdminMenuItemDetail | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'archive' | 'delete'; item: AdminMenuItem } | null>(null);

  // Kitchen sold-out toggles, and edits from another admin tab, show up here without a reload.
  const { reload, setData } = list;
  useSocketEvent<{ menuItemId: string; isAvailable: boolean }>(SOCKET_EVENTS.MENU_AVAILABILITY, (e) =>
    setData((page) => (page ? { ...page, rows: page.rows.map((r) => (r.id === e.menuItemId ? { ...r, isAvailable: e.isAvailable } : r)) } : page)),
  );
  useSocketEvent(SOCKET_EVENTS.MENU_CHANGED, () => void reload());

  const resetPage = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    setPage(1);
  };

  async function openEditor(item: AdminMenuItem | null) {
    setActionError(null);
    if (!item) {
      setEditing(null);
      setFormOpen(true);
      return;
    }
    setBusyId(item.id);
    try {
      setEditing(await adminApi.getItem(item.id));
      setFormOpen(true);
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  const onSaved = useCallback(
    (item: AdminMenuItemDetail, message: string) => {
      setEditing(item);
      setToast(message);
      void reload();
      void categories.reload();
    },
    [reload, categories],
  );

  async function toggleAvailability(item: AdminMenuItem, isAvailable: boolean) {
    setBusyId(item.id);
    setActionError(null);
    setData((p) => (p ? { ...p, rows: p.rows.map((r) => (r.id === item.id ? { ...r, isAvailable } : r)) } : p));
    try {
      await adminApi.setAvailability(item.id, isAvailable);
      setToast(isAvailable ? `${item.name} is available again.` : `${item.name} marked sold out.`);
    } catch (e) {
      setData((p) => (p ? { ...p, rows: p.rows.map((r) => (r.id === item.id ? { ...r, isAvailable: !isAvailable } : r)) } : p));
      setActionError(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  async function setActive(item: AdminMenuItem, isActive: boolean) {
    setBusyId(item.id);
    setActionError(null);
    try {
      await adminApi.updateItem(item.id, { isActive });
      setToast(isActive ? `${item.name} is back on the menu.` : `${item.name} archived. It is hidden from diners.`);
      setConfirm(null);
      void reload();
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  async function remove(item: AdminMenuItem) {
    setBusyId(item.id);
    setActionError(null);
    try {
      await adminApi.deleteItem(item.id);
      setToast(`${item.name} deleted.`);
      setConfirm(null);
      void reload();
      void categories.reload();
    } catch (e) {
      setConfirm(null);
      setActionError(e instanceof ApiError && e.status === 409 ? e.message : errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  const rows = list.data?.rows ?? [];
  const noCategories = categories.data?.length === 0;

  const actions = (item: AdminMenuItem) => (
    <div className="flex items-center justify-end gap-1">
      <Button variant="ghost" className="min-h-[40px] px-3" loading={busyId === item.id && formOpen === false} onClick={() => void openEditor(item)} leftIcon={<Pencil className="h-4 w-4" aria-hidden="true" />}>
        Edit
      </Button>
      {item.isActive ? (
        <button type="button" onClick={() => setConfirm({ kind: 'archive', item })} title="Archive (remove from menu)" aria-label={`Archive ${item.name}`} className="flex h-10 w-10 items-center justify-center rounded hover:bg-orange-100">
          <Archive className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : (
        <button type="button" onClick={() => void setActive(item, true)} title="Restore to menu" aria-label={`Restore ${item.name}`} className="flex h-10 w-10 items-center justify-center rounded hover:bg-orange-100">
          <ArchiveRestore className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
      <button type="button" onClick={() => setConfirm({ kind: 'delete', item })} title="Delete permanently" aria-label={`Delete ${item.name} permanently`} className="flex h-10 w-10 items-center justify-center rounded text-danger-600 hover:bg-danger-50">
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );

  return (
    <>
      <MenuTabs />
      <PageHeader
        title="Menu Management"
        description="Every dish on the menu. Changes are saved to the database and show on the customer menu straight away."
        actions={
          <Button onClick={() => void openEditor(null)} disabled={!categories.data || noCategories} leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}>
            Add new dish
          </Button>
        }
      />
      {noCategories && <ErrorBanner message="Create a category first: every dish needs one." />}
      {actionError && <ErrorBanner message={actionError} />}
      {list.error && <ErrorBanner message={list.error} onRetry={() => void reload()} />}

      <Panel>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <SearchBox value={search} onChange={resetPage(setSearch)} placeholder="Search dishes by name" />
          <FilterSelect
            label="Category"
            value={categoryId}
            onChange={resetPage(setCategoryId)}
            options={[{ value: '', label: 'All' }, ...(categories.data ?? []).map((c) => ({ value: c.id, label: c.name }))]}
          />
          <FilterSelect
            label="Status"
            value={status}
            onChange={resetPage((v: string) => setStatus(v as AdminMenuStatusFilter))}
            options={[
              { value: 'all', label: 'All' },
              { value: 'available', label: 'Available' },
              { value: 'sold_out', label: 'Sold out' },
              { value: 'archived', label: 'Archived' },
            ]}
          />
          <FilterSelect
            label="Sort"
            value={sort}
            onChange={resetPage((v: string) => setSort(v as typeof sort))}
            options={[
              { value: 'category:asc', label: 'Category' },
              { value: 'name:asc', label: 'Name A–Z' },
              { value: 'name:desc', label: 'Name Z–A' },
              { value: 'price:asc', label: 'Price: low to high' },
              { value: 'price:desc', label: 'Price: high to low' },
              { value: 'createdAt:desc', label: 'Newest first' },
              { value: 'createdAt:asc', label: 'Oldest first' },
            ]}
          />
        </div>

        {!list.data && list.loading ? (
          <LoadingRows label="Loading dishes" />
        ) : rows.length === 0 ? (
          <EmptyState title={term || categoryId || status !== 'all' ? 'No dishes match these filters' : 'No dishes yet'}>
            {term || categoryId || status !== 'all' ? 'Try another search or clear the filters.' : 'Add your first dish to start the menu.'}
          </EmptyState>
        ) : (
          <>
            {/* Tablets and desktop */}
            <div className="hidden overflow-x-auto md:block">
              <table className={tableStyles.table}>
                <thead>
                  <tr>
                    <th className={tableStyles.th}>Dish</th>
                    <th className={tableStyles.th}>Category</th>
                    <th className={`${tableStyles.th} text-right`}>Price</th>
                    <th className={`${tableStyles.th} text-right`}>Prep</th>
                    <th className={tableStyles.th}>Status</th>
                    <th className={tableStyles.th}>Available</th>
                    <th className={tableStyles.th}>Added</th>
                    <th className={`${tableStyles.th} text-right`}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((item) => (
                    <tr key={item.id} className={item.isActive ? undefined : 'bg-surface text-ink-soft'}>
                      <td className={tableStyles.td}>
                        <div className="flex items-center gap-3">
                          <DishThumb name={item.name} imageUrl={item.imageUrl} category={item.categorySlug} className="h-12 w-16 shrink-0" iconClassName="h-5 w-5" />
                          <div className="min-w-0">
                            <p className="font-semibold text-ink">{item.name}</p>
                            <p className="line-clamp-1 max-w-xs text-xs text-ink-soft">{item.description || 'No description'}</p>
                            <DietaryBadges isVegan={item.isVegan} isGlutenFree={item.isGlutenFree} className="mt-1" />
                          </div>
                        </div>
                      </td>
                      <td className={tableStyles.td}>{item.categoryName}</td>
                      <td className={`${tableStyles.td} whitespace-nowrap text-right tabular-nums`}>
                        {formatCents(item.priceCents)}
                        {item.optionCount > 0 && <span className="block text-xs text-ink-soft">{item.optionCount} options</span>}
                      </td>
                      <td className={`${tableStyles.td} whitespace-nowrap text-right tabular-nums`}>{item.prepTimeMin} min</td>
                      <td className={tableStyles.td}>
                        <StatusBadge item={item} />
                      </td>
                      <td className={tableStyles.td}>
                        <Switch label={`${item.name} available`} checked={item.isAvailable} disabled={busyId === item.id} onChange={(v) => void toggleAvailability(item, v)} />
                      </td>
                      <td className={`${tableStyles.td} whitespace-nowrap text-ink-soft`}>{dateFormat.format(new Date(item.createdAt))}</td>
                      <td className={tableStyles.td}>{actions(item)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Phones */}
            <ul className="divide-y divide-border md:hidden">
              {rows.map((item) => (
                <li key={item.id} className="p-4">
                  <div className="flex gap-3">
                    <DishThumb name={item.name} imageUrl={item.imageUrl} category={item.categorySlug} className="h-16 w-20 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold text-ink">{item.name}</p>
                        <StatusBadge item={item} />
                      </div>
                      <p className="text-sm text-ink-soft">
                        {item.categoryName} · {formatCents(item.priceCents)} · {item.prepTimeMin} min
                      </p>
                      <DietaryBadges isVegan={item.isVegan} isGlutenFree={item.isGlutenFree} className="mt-1" />
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <Switch label={item.isAvailable ? 'Available' : 'Sold out'} showLabel checked={item.isAvailable} disabled={busyId === item.id} onChange={(v) => void toggleAvailability(item, v)} />
                    {actions(item)}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
        {list.data && <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />}
      </Panel>

      {categories.data && (
        <DishForm open={formOpen} item={editing} categories={categories.data} onClose={() => setFormOpen(false)} onSaved={onSaved} />
      )}

      <ConfirmDialog
        open={confirm?.kind === 'archive'}
        title={`Archive ${confirm?.item.name ?? ''}?`}
        confirmLabel="Archive dish"
        busy={busyId === confirm?.item.id}
        onClose={() => setConfirm(null)}
        onConfirm={() => confirm && void setActive(confirm.item, false)}
      >
        <p>The dish disappears from the customer menu and can no longer be ordered. Its record, photos and order history are kept.</p>
        <p>You can restore it at any time from the Archived filter.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirm?.kind === 'delete'}
        title={`Delete ${confirm?.item.name ?? ''} permanently?`}
        confirmLabel="Delete permanently"
        danger
        busy={busyId === confirm?.item.id}
        onClose={() => setConfirm(null)}
        onConfirm={() => confirm && void remove(confirm.item)}
      >
        <p>This removes the dish and its options from the database. It can't be undone.</p>
        <p>
          It is blocked if the dish appears on any past order or is in a customer's cart. Order history is never deleted. For normal use, <strong className="text-ink">archive</strong> the dish instead.
        </p>
      </ConfirmDialog>

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </>
  );
}
