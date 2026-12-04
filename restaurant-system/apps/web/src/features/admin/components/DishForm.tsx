/**
 * Add / edit dish. Prices are typed in whole shillings (UGX) and converted once, with integer
 * math, to the cents stored in menu_items.price_cents (parseUgxInput). The server validates again.
 */
import {
  ALLERGENS,
  MAX_PRICE_UGX,
  ugxToCents,
  centsToWholeUgx,
  parseUgxInput,
  type AdminCategory,
  type AdminMenuItemDetail,
  type AdminMenuItemInput,
} from '@studio-cafe/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { Button, Checkbox, Input } from '@/components/ui';
import { ApiError } from '@/lib/apiClient';
import { formatCents } from '@/lib/format';
import { adminApi } from '../services/adminApi';
import { ConfirmDialog, errorMessage, Modal, SelectField, Switch, TextAreaField } from './AdminUi';
import { ImageUpload } from './ImageUpload';
import { OptionsEditor } from './OptionsEditor';

interface FormState {
  name: string;
  description: string;
  categoryId: string;
  price: string;
  imageUrl: string | null;
  prepTime: string;
  isVegan: boolean;
  isGlutenFree: boolean;
  isAvailable: boolean;
  stationLabel: string;
  sortOrder: string;
  allergenCodes: string[];
}

type Errors = Partial<Record<keyof FormState, string>>;

const groupDigits = (n: number) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');

function toForm(item: AdminMenuItemDetail | null, defaultCategory: string): FormState {
  return {
    name: item?.name ?? '',
    description: item?.description ?? '',
    categoryId: item?.categoryId ?? defaultCategory,
    price: item ? groupDigits(centsToWholeUgx(item.priceCents)) : '',
    imageUrl: item?.imageUrl ?? null,
    prepTime: item ? String(item.prepTimeMin) : '10',
    isVegan: item?.isVegan ?? false,
    isGlutenFree: item?.isGlutenFree ?? false,
    isAvailable: item?.isAvailable ?? true,
    stationLabel: item?.stationLabel ?? '',
    sortOrder: item ? String(item.sortOrder) : '0',
    allergenCodes: item?.allergenCodes ?? [],
  };
}

/** Same rules as the API's itemBody (apps/api/src/modules/admin/admin.routes.ts). */
export const dishInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().max(1000),
  categoryId: z.string().min(1),
  priceCents: z.number().int().min(0).max(ugxToCents(MAX_PRICE_UGX)),
  imageUrl: z.string().max(2048).nullable(),
  prepTimeMin: z.number().int().min(1).max(240),
  isVegan: z.boolean(),
  isGlutenFree: z.boolean(),
  isAvailable: z.boolean(),
  stationLabel: z.string().max(40).nullable(),
  sortOrder: z.number().int().min(0).max(10_000),
  allergenCodes: z.array(z.enum(ALLERGENS.map((a) => a.code) as [string, ...string[]])),
});

export function validateDish(form: FormState): { errors: Errors; input: AdminMenuItemInput | null } {
  const errors: Errors = {};
  const name = form.name.trim();
  if (name.length < 2) errors.name = 'Enter the dish name.';
  if (!form.categoryId) errors.categoryId = 'Choose a category.';
  const priceCents = parseUgxInput(form.price);
  if (priceCents === null) errors.price = 'Enter the price in whole shillings, e.g. 22,000.';
  const prep = /^\d{1,3}$/.test(form.prepTime.trim()) ? Number(form.prepTime) : NaN;
  if (!(prep >= 1 && prep <= 240)) errors.prepTime = 'Enter minutes between 1 and 240.';
  const sort = /^\d{1,5}$/.test(form.sortOrder.trim()) ? Number(form.sortOrder) : NaN;
  if (!(sort >= 0 && sort <= 10_000)) errors.sortOrder = 'Enter a number from 0 to 10000.';
  if (Object.keys(errors).length) return { errors, input: null };
  const input: AdminMenuItemInput = {
      name,
      description: form.description.trim(),
      categoryId: form.categoryId,
      priceCents: priceCents!,
      imageUrl: form.imageUrl,
      prepTimeMin: prep,
      isVegan: form.isVegan,
      isGlutenFree: form.isGlutenFree,
      isAvailable: form.isAvailable,
      stationLabel: form.stationLabel.trim() || null,
      sortOrder: sort,
      allergenCodes: form.allergenCodes,
  };
  const checked = dishInputSchema.safeParse(input);
  if (!checked.success) {
    const map: Record<string, keyof FormState> = { priceCents: 'price', prepTimeMin: 'prepTime' };
    for (const issue of checked.error.issues) {
      const key = String(issue.path[0]);
      errors[map[key] ?? (key as keyof FormState)] ??= key === 'priceCents' ? 'That price is too high.' : 'Check this field.';
    }
    return { errors, input: null };
  }
  return { errors, input };
}

/** Maps a server validation error onto the form fields. */
function serverErrors(error: unknown): Errors {
  if (!(error instanceof ApiError)) return {};
  const fields = (error.details?.fields ?? {}) as Record<string, string[] | undefined>;
  const map: Record<string, keyof FormState> = { priceCents: 'price', prepTimeMin: 'prepTime' };
  const out: Errors = {};
  for (const [key, messages] of Object.entries(fields)) if (messages?.[0]) out[map[key] ?? (key as keyof FormState)] = messages[0];
  if (error.details?.field === 'name') out.name = error.message;
  return out;
}

export function DishForm({
  open,
  item,
  categories,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** null = add a new dish */
  item: AdminMenuItemDetail | null;
  categories: AdminCategory[];
  onClose: () => void;
  onSaved: (item: AdminMenuItemDetail, message: string) => void;
}) {
  const [current, setCurrent] = useState<AdminMenuItemDetail | null>(item);
  const [form, setForm] = useState<FormState>(() => toForm(item, categories[0]?.id ?? ''));
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  /** A price change waiting for confirmation. */
  const [pending, setPending] = useState<AdminMenuItemInput | null>(null);

  useEffect(() => {
    if (!open) return;
    setCurrent(item);
    setForm(toForm(item, categories[0]?.id ?? ''));
    setErrors({});
    setFailure(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item?.id]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const { errors: found, input } = validateDish(form);
    setErrors(found);
    if (!input) return;
    // Changing an existing dish's price: show what will change first.
    if (current && input.priceCents !== current.priceCents && pending === null) {
      setPending(input);
      return;
    }
    await save(input);
  }

  async function save(input: AdminMenuItemInput) {
    setPending(null);
    setSaving(true);
    setFailure(null);
    try {
      const saved = current ? await adminApi.updateItem(current.id, input) : await adminApi.createItem(input);
      setCurrent(saved);
      setForm(toForm(saved, saved.categoryId));
      onSaved(saved, current ? `${saved.name} saved.` : `${saved.name} added to the menu.`);
    } catch (e) {
      const fieldErrors = serverErrors(e);
      setErrors(fieldErrors);
      if (!Object.keys(fieldErrors).length) setFailure(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  const price = parseUgxInput(form.price);
  const categoryOptions = categories.map((c) => ({ value: c.id, label: c.isActive ? c.name : `${c.name} (inactive)` }));

  return (
    <Modal
      open={open}
      onClose={saving || uploading ? () => undefined : onClose}
      size="lg"
      title={current ? `Edit ${current.name}` : 'Add new dish'}
      description={current ? 'Changes are saved to the menu straight away. Past receipts keep the price they were sold at.' : 'The dish appears on the customer menu as soon as you save it.'}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving || uploading}>
            {current ? 'Close' : 'Cancel'}
          </Button>
          <Button type="submit" form="dish-form" loading={saving} disabled={uploading}>
            {current ? 'Save changes' : 'Add dish'}
          </Button>
        </>
      }
    >
      <form id="dish-form" onSubmit={submit} noValidate className="space-y-5">
        {failure && (
          <p role="alert" className="rounded border border-danger-600 bg-danger-50 px-3 py-2 text-sm text-danger-600">
            {failure}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Dish name" value={form.name} onChange={(e) => set('name', e.target.value)} error={errors.name} maxLength={120} required containerClassName="sm:col-span-2" />
          <TextAreaField label="Description" value={form.description} onChange={(e) => set('description', e.target.value)} maxLength={1000} className="sm:col-span-2" hint="Shown to diners under the dish name." />
          <div>
            <SelectField label="Category" value={form.categoryId} onChange={(e) => set('categoryId', e.target.value)} options={[{ value: '', label: 'Choose a category' }, ...categoryOptions]} />
            {errors.categoryId && <p className="mt-2 text-sm text-danger-600">{errors.categoryId}</p>}
          </div>
          <Input
            label="Price (UGX)"
            inputMode="numeric"
            value={form.price}
            onChange={(e) => set('price', e.target.value)}
            error={errors.price}
            hint={price !== null && form.price.trim() ? `Diners see ${formatCents(price)}` : 'Whole shillings, e.g. 22,000'}
            placeholder="22,000"
          />
          <Input label="Preparation time (minutes)" inputMode="numeric" value={form.prepTime} onChange={(e) => set('prepTime', e.target.value)} error={errors.prepTime} />
          <Input label="Kitchen station" value={form.stationLabel} onChange={(e) => set('stationLabel', e.target.value)} hint="Kitchen only, e.g. Grill or Bar. Never shown to diners." maxLength={40} />
          <Input label="Display order" inputMode="numeric" value={form.sortOrder} onChange={(e) => set('sortOrder', e.target.value)} error={errors.sortOrder} hint="Lower numbers show first in the category." />
        </div>

        <ImageUpload value={form.imageUrl} onChange={(url) => set('imageUrl', url)} onBusyChange={setUploading} />

        <fieldset className="rounded border border-border px-4 py-3">
          <legend className="px-1 text-sm font-medium text-ink">Allergens</legend>
          <p className="text-xs text-ink-soft">Shown to diners as "Contains". Confirm with the kitchen.</p>
          <div className="mt-2 grid grid-cols-2 gap-x-4 sm:grid-cols-3">
            {ALLERGENS.map((a) => (
              <Checkbox
                key={a.code}
                label={a.name}
                checked={form.allergenCodes.includes(a.code)}
                onChange={(e) => set('allergenCodes', e.target.checked ? [...form.allergenCodes, a.code] : form.allergenCodes.filter((c) => c !== a.code))}
              />
            ))}
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded border border-border px-4 py-2">
          <Checkbox label="Vegan" checked={form.isVegan} onChange={(e) => set('isVegan', e.target.checked)} />
          <Checkbox label="Gluten-free" checked={form.isGlutenFree} onChange={(e) => set('isGlutenFree', e.target.checked)} />
          <Switch label={form.isAvailable ? 'Available' : 'Sold out'} showLabel checked={form.isAvailable} onChange={(v) => set('isAvailable', v)} />
        </div>
        <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
      </form>

      <ConfirmDialog
        open={pending !== null}
        title="Change the price?"
        confirmLabel="Change price"
        busy={saving}
        onConfirm={() => pending && void save(pending)}
        onClose={() => setPending(null)}
      >
        {current && pending && (
          <span className="block space-y-2" data-testid="price-change-summary">
            <span className="block">
              {current.name}: <strong className="tabular-nums">{formatCents(current.priceCents)}</strong> → <strong className="tabular-nums">{formatCents(pending.priceCents)}</strong>
            </span>
            <span className="block">New orders use the new price right away. Orders already placed and their receipts keep the price they were sold at.</span>
            {current.usage.cartItems > 0 && (
              <span className="block">
                {current.usage.cartItems} open {current.usage.cartItems === 1 ? 'bag has' : 'bags have'} this dish and will show the new price at checkout.
              </span>
            )}
          </span>
        )}
      </ConfirmDialog>

      {current ? (
        <OptionsEditor item={current} onChange={(next) => setCurrent(next)} />
      ) : (
        <p className="mt-6 rounded bg-surface px-4 py-3 text-sm text-ink-soft">Save the dish first, then add options such as portion sizes.</p>
      )}
    </Modal>
  );
}
