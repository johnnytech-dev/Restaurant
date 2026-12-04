/** /admin/categories: menu_categories. Categories with dishes can't be deleted, only deactivated. */
import { SLUG_PATTERN, slugify, type AdminCategory, type AdminCategoryInput } from '@studio-cafe/shared';
import { ArrowDown, ArrowUp, GripVertical, Pencil, Plus, Trash2 } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { cn } from '@/lib/cn';
import { Badge, Button, Input, Toast } from '@/components/ui';
import { ApiError } from '@/lib/apiClient';
import {
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  errorMessage,
  LoadingRows,
  Modal,
  PageHeader,
  Panel,
  SearchBox,
  Switch,
  tableStyles,
  useAsync,
  useDebounced,
} from '../components/AdminUi';
import { adminApi } from '../services/adminApi';
import { MenuTabs } from '../components/MenuTabs';

type Errors = Partial<Record<'name' | 'slug' | 'sortOrder', string>>;

function CategoryForm({ open, category, nextOrder, onClose, onSaved }: { open: boolean; category: AdminCategory | null; nextOrder: number; onClose: () => void; onSaved: (c: AdminCategory, message: string) => void }) {
  const [name, setName] = useState(category?.name ?? '');
  const [slug, setSlug] = useState(category?.slug ?? '');
  const [slugTouched, setSlugTouched] = useState(Boolean(category));
  const [sortOrder, setSortOrder] = useState(String(category?.sortOrder ?? nextOrder));
  const [isActive, setIsActive] = useState(category?.isActive ?? true);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found: Errors = {};
    if (name.trim().length < 2) found.name = 'Enter a category name.';
    if (!SLUG_PATTERN.test(slug)) found.slug = 'Use lowercase letters, numbers and single hyphens, e.g. hot-drinks.';
    if (!/^\d{1,5}$/.test(sortOrder)) found.sortOrder = 'Enter a whole number.';
    setErrors(found);
    if (Object.keys(found).length) return;
    const input: AdminCategoryInput = { name: name.trim(), slug, sortOrder: Number(sortOrder), isActive };
    setBusy(true);
    setFailure(null);
    try {
      const saved = category ? await adminApi.updateCategory(category.id, input) : await adminApi.createCategory(input);
      onSaved(saved, category ? `${saved.name} saved.` : `${saved.name} added.`);
    } catch (e) {
      const field = e instanceof ApiError ? (e.details?.field as keyof Errors | undefined) : undefined;
      if (field) setErrors({ [field]: (e as ApiError).message });
      else setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      title={category ? `Edit ${category.name}` : 'Add category'}
      description="Categories are the tabs diners see on the menu."
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="category-form" loading={busy}>
            {category ? 'Save changes' : 'Add category'}
          </Button>
        </>
      }
    >
      <form id="category-form" onSubmit={submit} noValidate className="space-y-4">
        {failure && (
          <p role="alert" className="rounded border border-danger-600 bg-danger-50 px-3 py-2 text-sm text-danger-600">
            {failure}
          </p>
        )}
        <Input
          label="Name"
          value={name}
          maxLength={60}
          error={errors.name}
          onChange={(e) => {
            setName(e.target.value);
            if (!slugTouched) setSlug(slugify(e.target.value));
          }}
        />
        <Input
          label="Slug"
          value={slug}
          maxLength={60}
          error={errors.slug}
          hint="Used in menu links, e.g. /menu?category=hot-drinks."
          onChange={(e) => {
            setSlugTouched(true);
            setSlug(e.target.value.toLowerCase());
          }}
        />
        <Input label="Display order" inputMode="numeric" value={sortOrder} error={errors.sortOrder} hint="Lower numbers come first." onChange={(e) => setSortOrder(e.target.value)} />
        <Switch label={isActive ? 'Active: shown on the menu' : 'Inactive: hidden from the menu'} showLabel checked={isActive} onChange={setIsActive} />
      </form>
    </Modal>
  );
}

export default function CategoriesPage() {
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim());
  const list = useAsync(() => adminApi.listCategories(term || undefined), [term]);
  const [form, setForm] = useState<{ category: AdminCategory | null } | null>(null);
  const [confirm, setConfirm] = useState<AdminCategory | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  const dragId = useRef<string | null>(null);

  const rows = list.data ?? [];
  const nextOrder = rows.reduce((max, c) => Math.max(max, c.sortOrder), 0) + 1;

  async function toggleActive(category: AdminCategory, isActive: boolean) {
    setBusyId(category.id);
    setActionError(null);
    try {
      await adminApi.updateCategory(category.id, { isActive });
      setToast(isActive ? `${category.name} is shown on the menu.` : `${category.name} is hidden from the menu.`);
      void list.reload();
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  async function remove(category: AdminCategory) {
    setBusyId(category.id);
    try {
      await adminApi.deleteCategory(category.id);
      setToast(`${category.name} deleted.`);
      setConfirm(null);
      void list.reload();
    } catch (e) {
      setConfirm(null);
      setActionError(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  /** Moves a category to a new position (drag and drop, or the up/down buttons) and saves the whole order. */
  async function move(id: string, to: number) {
    const current = list.data ?? [];
    const from = current.findIndex((c) => c.id === id);
    if (from < 0 || to < 0 || to >= current.length || from === to) return;
    const next = [...current];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    list.setData(next);
    setReordering(true);
    try {
      list.setData(await adminApi.reorderCategories(next.map((c) => c.id)));
      setToast(`${moved.name} moved to position ${to + 1}.`);
    } catch (e) {
      setActionError(errorMessage(e));
      void list.reload();
    } finally {
      setReordering(false);
    }
  }

  return (
    <>
      <MenuTabs />
      <PageHeader
        title="Categories"
        description="Group dishes into the tabs diners browse. Inactive categories, and their dishes, are hidden from the customer menu."
        actions={
          <Button onClick={() => setForm({ category: null })} leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}>
            Add category
          </Button>
        }
      />
      {actionError && <ErrorBanner message={actionError} />}
      {list.error && <ErrorBanner message={list.error} onRetry={() => void list.reload()} />}
      <Panel>
        <div className="border-b border-border p-3">
          <SearchBox value={search} onChange={setSearch} placeholder="Search categories" />
        </div>
        {!list.data && list.loading ? (
          <LoadingRows label="Loading categories" />
        ) : rows.length === 0 ? (
          <EmptyState title={term ? 'No categories match' : 'No categories yet'}>{term ? 'Try another search.' : 'Add a category such as Starters or Mains.'}</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className={`${tableStyles.table} !min-w-[600px]`}>
              <thead>
                <tr>
                  <th className={tableStyles.th}>Order</th>
                  <th className={tableStyles.th}>Name</th>
                  <th className={tableStyles.th}>Slug</th>
                  <th className={`${tableStyles.th} text-right`}>Dishes</th>
                  <th className={tableStyles.th}>Active</th>
                  <th className={`${tableStyles.th} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c, index) => (
                  <tr
                    key={c.id}
                    draggable={!term}
                    onDragStart={(e) => {
                      dragId.current = c.id;
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragOver={(e) => !term && e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragId.current && dragId.current !== c.id) void move(dragId.current, index);
                      dragId.current = null;
                    }}
                    className={cn(!term && 'cursor-grab')}
                    data-testid="category-row"
                  >
                    <td className={`${tableStyles.td} whitespace-nowrap text-ink-soft`}>
                      <span className="flex items-center gap-1">
                        <GripVertical className="h-4 w-4" aria-hidden="true" />
                        <span className="w-5 tabular-nums">{index + 1}</span>
                        <button type="button" disabled={Boolean(term) || index === 0 || reordering} onClick={() => void move(c.id, index - 1)} aria-label={`Move ${c.name} up`} className="flex h-9 w-9 items-center justify-center rounded hover:bg-fill disabled:opacity-30">
                          <ArrowUp className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button type="button" disabled={Boolean(term) || index === rows.length - 1 || reordering} onClick={() => void move(c.id, index + 1)} aria-label={`Move ${c.name} down`} className="flex h-9 w-9 items-center justify-center rounded hover:bg-fill disabled:opacity-30">
                          <ArrowDown className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </span>
                    </td>
                    <td className={tableStyles.td}>
                      <span className="font-semibold">{c.name}</span> {!c.isActive && <Badge className="ml-1">Hidden</Badge>}
                    </td>
                    <td className={`${tableStyles.td} font-mono text-xs text-ink-soft`}>{c.slug}</td>
                    <td className={`${tableStyles.td} text-right tabular-nums`}>
                      {c.activeItemCount}
                      {c.itemCount > c.activeItemCount && <span className="block text-xs text-ink-soft">+{c.itemCount - c.activeItemCount} archived</span>}
                    </td>
                    <td className={tableStyles.td}>
                      <Switch label={`${c.name} active`} checked={c.isActive} disabled={busyId === c.id} onChange={(v) => void toggleActive(c, v)} />
                    </td>
                    <td className={tableStyles.td}>
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" className="min-h-[40px] px-3" onClick={() => setForm({ category: c })} leftIcon={<Pencil className="h-4 w-4" aria-hidden="true" />}>
                          Edit
                        </Button>
                        <button type="button" onClick={() => setConfirm(c)} aria-label={`Delete ${c.name}`} className="flex h-10 w-10 items-center justify-center rounded text-danger-600 hover:bg-danger-50">
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {form && (
        <CategoryForm
          key={form.category?.id ?? 'new'}
          open
          category={form.category}
          nextOrder={nextOrder}
          onClose={() => setForm(null)}
          onSaved={(_c, message) => {
            setForm(null);
            setToast(message);
            void list.reload();
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm && confirm.itemCount > 0 ? `${confirm.name} still has dishes` : `Delete ${confirm?.name ?? ''}?`}
        confirmLabel={confirm && confirm.itemCount > 0 ? 'Deactivate instead' : 'Delete category'}
        danger={!confirm || confirm.itemCount === 0}
        busy={busyId === confirm?.id}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (!confirm) return;
          if (confirm.itemCount > 0) void toggleActive(confirm, false).then(() => setConfirm(null));
          else void remove(confirm);
        }}
      >
        {confirm && confirm.itemCount > 0 ? (
          <p>
            {confirm.name} has {confirm.itemCount} dish{confirm.itemCount === 1 ? '' : 'es'} (including archived ones), and every dish must belong to a category, so it can't be deleted. Deactivate it to hide it, and its dishes, from the customer menu.
          </p>
        ) : (
          <p>This category has no dishes. Deleting it can't be undone.</p>
        )}
      </ConfirmDialog>

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </>
  );
}
