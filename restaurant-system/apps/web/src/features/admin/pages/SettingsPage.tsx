/**
 * /admin/settings: restaurant_settings (one row). Fees are typed in whole shillings and stored as
 * cents; the tax rate is typed as a percentage and stored in basis points. New orders use the new
 * values; existing orders and receipts keep what they were charged.
 */
import { addressProblem, calculateTotals, CONTACT_EXAMPLES, emailProblem, mapsUrlProblem, MOBILE_PROVIDER_LABELS, socialUrlProblem, type MobileProvider, type PricingOptions, type RestaurantInfo } from '@studio-cafe/shared';
import { Checkbox } from '@/components/ui';
import { cn } from '@/lib/cn';
import { formatCents } from '@/lib/format';
import { centsToWholeUgx, parseUgxInput, type AdminSettings, type AdminSettingsInput } from '@studio-cafe/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { Button, Input, Toast } from '@/components/ui';
import { ErrorBanner, errorMessage, LoadingRows, PageHeader, Panel, Switch, useAsync } from '../components/AdminUi';
import { adminApi } from '../services/adminApi';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { useRestaurantInfo } from '@/features/restaurant/restaurantService';
import { toE164 } from '@/lib/contact';
import { PausePanel } from '../components/PausePanel';

const groupDigits = (n: number) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** 800 bps -> "8"; 825 -> "8.25" (string math, no floats). */
const bpsToPercent = (bps: number) => `${Math.floor(bps / 100)}${bps % 100 ? `.${String(bps % 100).padStart(2, '0').replace(/0$/, '')}` : ''}`;
function percentToBps(text: string): number | null {
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  const bps = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return bps <= 10_000 ? bps : null;
}

interface Form {
  name: string;
  address: string;
  timezone: string;
  openingTime: string;
  closingTime: string;
  taxPercent: string;
  serviceFee: string;
  deliveryFee: string;
  tableCount: string;
  paymentTimeoutMinutes: string;
  deliveryEnabled: boolean;
  allowCashOnDelivery: boolean;
  contactPhone: string;
  whatsappNumber: string;
  contactEmail: string;
  instagramUrl: string;
  facebookUrl: string;
  tiktokUrl: string;
  googleMapsUrl: string;
  openingHoursText: string;
  latitude: string;
  longitude: string;
  taxLabel: string;
  pricesIncludeTax: boolean;
  enabledMobileProviders: MobileProvider[];
  pilotMode: boolean;
  pilotMaxActiveOrders: string;
  /** "1, 2, 5" (empty = all tables) */
  pilotAllowedTables: string;
  pilotBannerText: string;
}

const toForm = (s: AdminSettings): Form => ({
  name: s.name,
  address: s.address,
  timezone: s.timezone,
  openingTime: s.openingTime,
  closingTime: s.closingTime,
  taxPercent: bpsToPercent(s.taxRateBps),
  serviceFee: groupDigits(centsToWholeUgx(s.serviceFeeCents)),
  deliveryFee: groupDigits(centsToWholeUgx(s.deliveryFeeCents)),
  tableCount: String(s.tableCount),
  paymentTimeoutMinutes: String(s.paymentTimeoutMinutes),
  deliveryEnabled: s.deliveryEnabled,
  allowCashOnDelivery: s.allowCashOnDelivery,
  contactPhone: s.contactPhone ?? '',
  whatsappNumber: s.whatsappNumber ?? '',
  contactEmail: s.contactEmail ?? '',
  instagramUrl: s.instagramUrl ?? '',
  facebookUrl: s.facebookUrl ?? '',
  tiktokUrl: s.tiktokUrl ?? '',
  googleMapsUrl: s.googleMapsUrl ?? '',
  openingHoursText: s.openingHoursText ?? '',
  latitude: s.latitude == null ? '' : String(s.latitude),
  longitude: s.longitude == null ? '' : String(s.longitude),
  taxLabel: s.taxLabel,
  pricesIncludeTax: s.pricesIncludeTax,
  enabledMobileProviders: s.enabledMobileProviders,
  pilotMode: s.pilotMode,
  pilotMaxActiveOrders: String(s.pilotMaxActiveOrders),
  pilotAllowedTables: s.pilotAllowedTables.join(', '),
  pilotBannerText: s.pilotBannerText,
});

/** Empty text means "not set" (hidden on the website). */
const orNull = (v: string) => (v.trim() ? v.trim() : null);
const coord = (v: string, max: number) => {
  if (!v.trim()) return null;
  const n = Number(v);
  return Number.isFinite(n) && Math.abs(n) <= max ? n : undefined;
};

/** A sample order (2 x UGX 28,000 + 1 x UGX 8,000) priced with the saved settings and with the edited ones. */
const SAMPLE = [
  { unitPriceCents: 28_000, quantity: 2 },
  { unitPriceCents: 8_000, quantity: 1 },
];
function TotalsPreview({ before, after }: { before: PricingOptions | null; after: { pricesIncludeTax: boolean; taxRateBps: number | null; serviceFeeCents: number | null; deliveryFeeCents: number | null } }) {
  if (!before || after.taxRateBps === null || after.serviceFeeCents === null || after.deliveryFeeCents === null) return null;
  const next = after as PricingOptions;
  const rows = (['DINE_IN', 'DELIVERY'] as const).map((type) => {
    const a = calculateTotals(SAMPLE, type, before);
    const b = calculateTotals(SAMPLE, type, next);
    return { type, a, b };
  });
  return (
    <Panel title="Preview: a sample order">
      <div className="overflow-x-auto p-4" data-testid="totals-preview" tabIndex={0} role="region" aria-label="Sample order preview">
        <p className="mb-3 text-sm text-ink-soft">2 × {formatCents(28_000)} + 1 × {formatCents(8_000)}. Orders already placed never change.</p>
        <table className="w-full min-w-[420px] text-left text-sm">
          <thead className="text-ink-soft">
            <tr>
              <th scope="col" className="py-1 font-medium">Order type</th>
              <th scope="col" className="py-1 text-right font-medium">Now</th>
              <th scope="col" className="py-1 text-right font-medium">With your changes</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ type, a, b }) => (
              <tr key={type} className="border-t border-border">
                <th scope="row" className="py-2 font-medium text-ink">{type === 'DINE_IN' ? 'Dine-in / pickup' : 'Delivery'}</th>
                <td className="py-2 text-right tabular-nums text-ink">{formatCents(a.totalCents)}</td>
                <td className={cn('py-2 text-right tabular-nums', a.totalCents !== b.totalCents ? 'font-semibold text-ink' : 'text-ink')}>
                  {formatCents(b.totalCents)}
                  {a.totalCents !== b.totalCents && <span className="block text-xs font-normal text-ink-soft">{b.totalCents > a.totalCents ? '+' : '−'}{formatCents(Math.abs(b.totalCents - a.totalCents))}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export default function SettingsPage() {
  const settings = useAsync(() => adminApi.settings(), []);
  const siteInfo = useRestaurantInfo();
  const [form, setForm] = useState<Form | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (settings.data) setForm(toForm(settings.data));
  }, [settings.data]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => (f ? { ...f, [key]: value } : f));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const previewInfo: RestaurantInfo | null =
    form && siteInfo
      ? {
          ...siteInfo,
          name: form.name.trim() || siteInfo.name,
          address: form.address.trim(),
          openingHoursText: form.openingHoursText.trim() || null,
          enabledMobileProviders: form.enabledMobileProviders,
          contact: {
            ...siteInfo.contact!,
            phone: toE164(form.contactPhone),
            whatsapp: toE164(form.whatsappNumber),
            email: form.contactEmail.trim() && !emailProblem(form.contactEmail) ? form.contactEmail.trim() : null,
            mapsUrl: form.googleMapsUrl.trim() && !mapsUrlProblem(form.googleMapsUrl) ? form.googleMapsUrl.trim() : null,
          },
          social: {
            instagram: form.instagramUrl.trim() && !socialUrlProblem('instagram', form.instagramUrl) ? form.instagramUrl.trim() : null,
            facebook: form.facebookUrl.trim() && !socialUrlProblem('facebook', form.facebookUrl) ? form.facebookUrl.trim() : null,
            tiktok: form.tiktokUrl.trim() && !socialUrlProblem('tiktok', form.tiktokUrl) ? form.tiktokUrl.trim() : null,
          },
        }
      : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!form) return;
    const found: typeof errors = {};
    const taxRateBps = percentToBps(form.taxPercent);
    const serviceFeeCents = parseUgxInput(form.serviceFee);
    const deliveryFeeCents = parseUgxInput(form.deliveryFee);
    const int = (v: string, min: number, max: number) => (/^\d{1,4}$/.test(v) && Number(v) >= min && Number(v) <= max ? Number(v) : null);
    const tableCount = int(form.tableCount, 1, 500);
    const paymentTimeoutMinutes = int(form.paymentTimeoutMinutes, 1, 240);
    if (form.name.trim().length < 2) found.name = 'Enter the restaurant name.';
    if (taxRateBps === null) found.taxPercent = 'Enter a percentage such as 18 or 12.5.';
    if (!form.taxLabel.trim() || form.taxLabel.trim().length > 20) found.taxLabel = 'Up to 20 characters, e.g. VAT.';
    if (!form.enabledMobileProviders.length) found.enabledMobileProviders = 'Keep at least one mobile money network.';
    if (serviceFeeCents === null) found.serviceFee = 'Whole shillings, e.g. 3,000.';
    if (deliveryFeeCents === null) found.deliveryFee = 'Whole shillings, e.g. 3,000.';
    if (tableCount === null) found.tableCount = 'Between 1 and 500.';
    if (paymentTimeoutMinutes === null) found.paymentTimeoutMinutes = 'Between 1 and 240 minutes.';
    if (!/^\d{2}:\d{2}$/.test(form.openingTime)) found.openingTime = 'Use HH:MM.';
    if (!/^\d{2}:\d{2}$/.test(form.closingTime)) found.closingTime = 'Use HH:MM.';
    const latitude = coord(form.latitude, 90);
    const longitude = coord(form.longitude, 180);
    if (latitude === undefined) found.latitude = 'A number between -90 and 90.';
    if (longitude === undefined) found.longitude = 'A number between -180 and 180.';
    for (const key of ['contactPhone', 'whatsappNumber'] as const) {
      if (form[key].trim() && !toE164(form[key])) found[key] = 'Enter a Ugandan number (e.g. 0709 477 864) or an international one starting with +.';
    }
    // Same rules as the API (packages/shared/src/contactRules.ts).
    const contactChecks: [keyof Form, string | null][] = [
      ['address', addressProblem(form.address)],
      ['contactEmail', emailProblem(form.contactEmail)],
      ['instagramUrl', socialUrlProblem('instagram', form.instagramUrl)],
      ['facebookUrl', socialUrlProblem('facebook', form.facebookUrl)],
      ['tiktokUrl', socialUrlProblem('tiktok', form.tiktokUrl)],
      ['googleMapsUrl', mapsUrlProblem(form.googleMapsUrl)],
    ];
    for (const [key, problem] of contactChecks) if (problem) found[key] = problem;
    const pilotMaxActiveOrders = int(form.pilotMaxActiveOrders, 1, 500);
    if (pilotMaxActiveOrders === null) found.pilotMaxActiveOrders = 'Between 1 and 500.';
    const tableParts = form.pilotAllowedTables.split(/[\s,]+/).filter(Boolean);
    const pilotAllowedTables = tableParts.map(Number);
    if (tableParts.some((t) => !/^\d{1,3}$/.test(t)) || pilotAllowedTables.some((t) => t < 1 || t > (tableCount ?? 500))) {
      found.pilotAllowedTables = `Table numbers from 1 to ${tableCount ?? 500}, separated by commas. Leave empty for all tables.`;
    }
    if (form.pilotBannerText.trim().length < 3) found.pilotBannerText = 'Write a short message.';
    setErrors(found);
    if (Object.keys(found).length) return;

    const input: AdminSettingsInput = {
      name: form.name.trim(),
      address: form.address.trim(),
      timezone: form.timezone.trim(),
      openingTime: form.openingTime,
      closingTime: form.closingTime,
      taxRateBps: taxRateBps!,
      serviceFeeCents: serviceFeeCents!,
      deliveryFeeCents: deliveryFeeCents!,
      tableCount: tableCount!,
      paymentTimeoutMinutes: paymentTimeoutMinutes!,
      deliveryEnabled: form.deliveryEnabled,
      allowCashOnDelivery: form.allowCashOnDelivery,
      contactPhone: toE164(form.contactPhone),
      whatsappNumber: toE164(form.whatsappNumber),
      contactEmail: orNull(form.contactEmail),
      instagramUrl: orNull(form.instagramUrl),
      facebookUrl: orNull(form.facebookUrl),
      tiktokUrl: orNull(form.tiktokUrl),
      googleMapsUrl: orNull(form.googleMapsUrl),
      openingHoursText: orNull(form.openingHoursText),
      latitude: latitude ?? null,
      longitude: longitude ?? null,
      taxLabel: form.taxLabel.trim(),
      pricesIncludeTax: form.pricesIncludeTax,
      enabledMobileProviders: form.enabledMobileProviders,
      pilotMode: form.pilotMode,
      pilotMaxActiveOrders: pilotMaxActiveOrders!,
      pilotAllowedTables,
      pilotBannerText: form.pilotBannerText.trim(),
      // Saved by the "Pause ordering" panel on its own: kept as they are.
      orderingPaused: settings.data!.orderingPaused,
      orderingPausedReason: settings.data!.orderingPausedReason,
      orderingPausedUntil: settings.data!.orderingPausedUntil,
      // Not edited here (yet): kept as loaded.
      currencyCode: settings.data!.currencyCode,
      currencySymbol: settings.data!.currencySymbol,
      currencyDecimals: settings.data!.currencyDecimals,
      defaultPhoneCountryCode: settings.data!.defaultPhoneCountryCode,
      locale: settings.data!.locale,
    };
    setBusy(true);
    setFailure(null);
    try {
      settings.setData(await adminApi.updateSettings(input));
      setToast('Settings saved. New orders use them from now on.');
    } catch (e) {
      setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Restaurant Settings" description="Opening hours, tax, fees and ordering options. Existing orders and receipts keep the amounts they were charged." />
      {settings.error && <ErrorBanner message={settings.error} onRetry={() => void settings.reload()} />}
      {failure && <ErrorBanner message={failure} />}
      {!form ? (
        settings.loading && <LoadingRows label="Loading settings" />
      ) : (
        <div className="space-y-6">
        <PausePanel
          settings={settings.data!}
          onSaved={(saved, message) => {
            settings.setData(saved);
            setToast(message);
          }}
        />
        <form onSubmit={submit} noValidate className="space-y-6">
          <Panel title="Restaurant">
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              <Input label="Name" value={form.name} onChange={(e) => set('name', e.target.value)} error={errors.name} />
              <div className="sm:col-span-2">
                <Input label="Address" value={form.address} onChange={(e) => set('address', e.target.value)} placeholder={CONTACT_EXAMPLES.address} error={errors.address} maxLength={200} autoComplete="street-address" hint="Plot or building, street, area, city. Shown in the website footer, on the contact page and to diners choosing pickup." />
                {!form.address.trim() && (
                  <p role="note" data-testid="address-missing" className="mt-2 rounded border border-warning bg-warning-bg px-3 py-2 text-sm text-ink">
                    Add your address so customers can find you.
                  </p>
                )}
              </div>
              <Input label="Time zone" value={form.timezone} onChange={(e) => set('timezone', e.target.value)} hint="IANA name, e.g. Africa/Kampala." />
              <Input label="Number of tables" inputMode="numeric" value={form.tableCount} onChange={(e) => set('tableCount', e.target.value)} error={errors.tableCount} />
              <Input label="Opens at" type="time" value={form.openingTime} onChange={(e) => set('openingTime', e.target.value)} error={errors.openingTime} />
              <Input label="Closes at" type="time" value={form.closingTime} onChange={(e) => set('closingTime', e.target.value)} error={errors.closingTime} />
            </div>
          </Panel>
          <Panel title="Pricing">
            {import.meta.env.DEV && (
              <p role="note" className="mx-4 mt-4 rounded border border-orange-500 bg-orange-50 px-3 py-2 text-sm text-ink" data-testid="tax-confirm-note">
                Confirm the tax rate and whether prices include tax with your accountant.
              </p>
            )}
            <div className="grid gap-4 p-4 sm:grid-cols-3">
              <Input label="Tax rate (%)" inputMode="decimal" value={form.taxPercent} onChange={(e) => set('taxPercent', e.target.value)} error={errors.taxPercent} />
              <Input label="Tax name on receipts" value={form.taxLabel} onChange={(e) => set('taxLabel', e.target.value)} error={errors.taxLabel} hint="For example VAT." maxLength={20} />
              <div className="flex items-end pb-2">
                <Switch label="Menu prices already include tax" showLabel checked={form.pricesIncludeTax} onChange={(v) => set('pricesIncludeTax', v)} />
              </div>
              <Input label="Service fee (UGX)" inputMode="numeric" value={form.serviceFee} onChange={(e) => set('serviceFee', e.target.value)} error={errors.serviceFee} hint="Dine-in and pickup." />
              <Input label="Delivery fee (UGX)" inputMode="numeric" value={form.deliveryFee} onChange={(e) => set('deliveryFee', e.target.value)} error={errors.deliveryFee} />
            </div>
          </Panel>
          <Panel title="Pilot (early access)">
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Switch label="Pilot mode: show the early-access banner and limit orders" showLabel checked={form.pilotMode} onChange={(v) => set('pilotMode', v)} />
              </div>
              <Input label="Most active orders at once" inputMode="numeric" value={form.pilotMaxActiveOrders} onChange={(e) => set('pilotMaxActiveOrders', e.target.value)} error={errors.pilotMaxActiveOrders} hint="When reached, new customers are asked to try again in a few minutes and the kitchen is alerted." />
              <Input label="Dine-in tables in the pilot" value={form.pilotAllowedTables} onChange={(e) => set('pilotAllowedTables', e.target.value)} error={errors.pilotAllowedTables} hint="For example 1, 2, 3, 4. Leave empty for all tables." />
              <div className="sm:col-span-2">
                <Input label="Banner text" value={form.pilotBannerText} maxLength={200} onChange={(e) => set('pilotBannerText', e.target.value)} error={errors.pilotBannerText} />
              </div>
              <p className="text-sm text-ink-soft sm:col-span-2">To stop delivery during the pilot, switch off delivery under Ordering.</p>
            </div>
          </Panel>
          <Panel title="Money and phones">
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              <p className="text-sm text-ink-soft">
                Currency: <strong className="text-ink">{settings.data?.currencyCode}</strong> ({settings.data?.currencyDecimals} decimals), locale {settings.data?.locale}, phone numbers default to {settings.data?.defaultPhoneCountryCode}.
              </p>
              <fieldset>
                <legend className="text-sm font-medium text-ink">Mobile money networks at checkout</legend>
                <div className="mt-2 flex flex-wrap gap-x-6">
                  {(['MTN', 'AIRTEL', 'MPESA'] as const).map((p) => (
                    <Checkbox
                      key={p}
                      label={MOBILE_PROVIDER_LABELS[p]}
                      checked={form.enabledMobileProviders.includes(p)}
                      onChange={(e) => set('enabledMobileProviders', e.target.checked ? [...form.enabledMobileProviders, p] : form.enabledMobileProviders.filter((x) => x !== p))}
                    />
                  ))}
                </div>
                {errors.enabledMobileProviders && <p className="mt-1 text-sm text-danger-600">{errors.enabledMobileProviders}</p>}
              </fieldset>
            </div>
          </Panel>
          <TotalsPreview
            before={settings.data ? { taxRateBps: settings.data.taxRateBps, serviceFeeCents: settings.data.serviceFeeCents, deliveryFeeCents: settings.data.deliveryFeeCents, pricesIncludeTax: settings.data.pricesIncludeTax } : null}
            after={{ pricesIncludeTax: form.pricesIncludeTax, taxRateBps: percentToBps(form.taxPercent), serviceFeeCents: parseUgxInput(form.serviceFee), deliveryFeeCents: parseUgxInput(form.deliveryFee) }}
          />
          <Panel title="Ordering">
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              <Switch label="Accept delivery orders" showLabel checked={form.deliveryEnabled} onChange={(v) => set('deliveryEnabled', v)} />
              <Switch label="Allow cash on delivery" showLabel checked={form.allowCashOnDelivery} onChange={(v) => set('allowCashOnDelivery', v)} />
              <Input label="Payment time limit (minutes)" inputMode="numeric" value={form.paymentTimeoutMinutes} onChange={(e) => set('paymentTimeoutMinutes', e.target.value)} error={errors.paymentTimeoutMinutes} hint="Unpaid orders are cancelled after this." />
            </div>
          </Panel>
          <Panel title="Contact and social">
            <p className="px-4 pt-4 text-small text-ink-soft">Shown in the website footer, the contact page and search results. Leave a field empty to hide it.</p>
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              <Input label="Phone" type="tel" inputMode="tel" autoComplete="off" placeholder="+256 700 000000" value={form.contactPhone} onChange={(e) => set('contactPhone', e.target.value)} error={errors.contactPhone} />
              <Input label="WhatsApp number" type="tel" inputMode="tel" autoComplete="off" placeholder="+256 700 000000" value={form.whatsappNumber} onChange={(e) => set('whatsappNumber', e.target.value)} error={errors.whatsappNumber} />
              <Input label="Email" type="email" inputMode="email" autoComplete="off" placeholder={CONTACT_EXAMPLES.email} value={form.contactEmail} onChange={(e) => set('contactEmail', e.target.value)} error={errors.contactEmail} hint="Customers can email you from the footer and contact page." />
              <Input label="Opening hours text" placeholder="Daily 11:00-22:00" value={form.openingHoursText} onChange={(e) => set('openingHoursText', e.target.value)} hint="How your hours read on the website." />
              <Input label="Instagram link" type="url" inputMode="url" placeholder={CONTACT_EXAMPLES.instagram} value={form.instagramUrl} onChange={(e) => set('instagramUrl', e.target.value)} error={errors.instagramUrl} hint="Open your profile, copy the address from the browser." />
              <Input label="Facebook link" type="url" inputMode="url" placeholder={CONTACT_EXAMPLES.facebook} value={form.facebookUrl} onChange={(e) => set('facebookUrl', e.target.value)} error={errors.facebookUrl} hint="Your Facebook page, not a personal profile." />
              <Input label="TikTok link" type="url" inputMode="url" placeholder={CONTACT_EXAMPLES.tiktok} value={form.tiktokUrl} onChange={(e) => set('tiktokUrl', e.target.value)} error={errors.tiktokUrl} hint="Starts with https://www.tiktok.com/@" />
              <Input label="Google Maps link" type="url" inputMode="url" placeholder={CONTACT_EXAMPLES.maps} value={form.googleMapsUrl} onChange={(e) => set('googleMapsUrl', e.target.value)} error={errors.googleMapsUrl} hint="Google Maps app: find your place (or long-press to drop a pin on your door), tap Share, then Copy link." />
              <Input label="Latitude" inputMode="decimal" placeholder="0.3476" value={form.latitude} onChange={(e) => set('latitude', e.target.value)} error={errors.latitude} hint="Optional. Used for search results." />
              <Input label="Longitude" inputMode="decimal" placeholder="32.5825" value={form.longitude} onChange={(e) => set('longitude', e.target.value)} error={errors.longitude} />
            </div>
            {previewInfo && (
              <div className="border-t border-border p-4">
                <p className="mb-2 text-sm font-medium text-ink">Footer preview (updates as you type; saved changes appear on the site within a minute)</p>
                <div className="overflow-hidden rounded border border-border" data-testid="footer-preview" {...({ inert: "" } as object)}>
                  <SiteFooter info={previewInfo} preview />
                </div>
              </div>
            )}
          </Panel>
          <div className="flex justify-end">
            <Button type="submit" loading={busy}>
              Save settings
            </Button>
          </div>
        </form>
        </div>
      )}
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </>
  );
}
