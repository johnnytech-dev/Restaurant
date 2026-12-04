/**
 * /admin/qr: printable table QR codes for tables 1..table_count (lib/qr.ts). Each tile: the code,
 * "Table 04", the restaurant name and "Scan to order". 6 per A4 page, or one large per page.
 * "Download PDF" opens the print dialog (choose "Save as PDF"); the print stylesheet hides everything else.
 */
import { Copy, Download, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui';
import { useRestaurantInfo } from '@/features/restaurant/restaurantService';
import { cn } from '@/lib/cn';
import { qrSvg, tableUrl } from '@/lib/qr';
import { ErrorBanner, LoadingRows, PageHeader, Panel, SelectField, useAsync } from '../components/AdminUi';
import { adminApi } from '../services/adminApi';

import { BRAND } from '@studio-cafe/shared';
type Layout = 'six' | 'one';

/** Where the QR codes point: VITE_SITE_URL in production, else this site. */
export function siteOrigin(): string {
  const configured = (import.meta.env.VITE_SITE_URL as string | undefined)?.trim();
  return configured && /^https?:\/\//.test(configured) ? configured.replace(/\/+$/, '') : window.location.origin;
}

function Tile({ table, name, origin, large }: { table: number; name: string; origin: string; large?: boolean }) {
  const label = `Table ${String(table).padStart(2, '0')}`;
  const svg = useMemo(() => qrSvg(tableUrl(origin, table), { title: label }), [origin, table, label]);
  return (
    <div className={cn('qr-tile flex flex-col items-center justify-center rounded-[12px] border border-border bg-white text-center', large ? 'gap-6 p-10' : 'gap-2 p-4')} data-testid="qr-tile">
      <p className={cn('font-serif font-semibold text-ink', large ? 'text-3xl' : 'text-base')}>{name}</p>
      <div className={cn('aspect-square', large ? 'w-[110mm] max-w-full' : 'w-[52mm] max-w-full')} dangerouslySetInnerHTML={{ __html: svg }} />
      <p className={cn('font-semibold tabular-nums text-ink', large ? 'text-5xl' : 'text-2xl')}>{label}</p>
      <p className={cn('text-ink-soft', large ? 'text-xl' : 'text-sm')}>Scan to order</p>
    </div>
  );
}

export default function QrCodesPage() {
  const info = useRestaurantInfo();
  const settings = useAsync(() => adminApi.settings(), []);
  const tableCount = settings.data?.tableCount ?? info?.tableCount ?? 0;
  const name = settings.data?.name ?? info?.name ?? BRAND.name;
  const [layout, setLayout] = useState<Layout>('six');
  const [preview, setPreview] = useState(1);
  const [copied, setCopied] = useState(false);
  const origin = siteOrigin();
  const tables = Array.from({ length: tableCount }, (_, i) => i + 1);
  const pages = layout === 'six' ? Array.from({ length: Math.ceil(tables.length / 6) }, (_, i) => tables.slice(i * 6, i * 6 + 6)) : tables.map((t) => [t]);
  const link = tableUrl(origin, preview);

  return (
    <>
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 10mm; }
          body * { visibility: hidden; }
          .qr-print, .qr-print * { visibility: visible; }
          .qr-print { position: absolute; inset: 0; }
          .qr-page { break-after: page; page-break-after: always; }
          .qr-page:last-child { break-after: auto; page-break-after: auto; }
          .qr-tile { break-inside: avoid; }
        }
      `}</style>
      <div className="print:hidden">
        <PageHeader
          title="QR codes"
          description={`One code per table, from Table 01 to Table ${String(tableCount).padStart(2, '0')}. Each opens ${origin}/menu?table=NN. Change the number of tables in Settings.`}
          actions={
            <>
              <Button variant="outline" leftIcon={<Printer className="h-4 w-4" aria-hidden="true" />} onClick={() => window.print()} disabled={!tableCount}>
                Print
              </Button>
              <Button leftIcon={<Download className="h-4 w-4" aria-hidden="true" />} onClick={() => window.print()} disabled={!tableCount}>
                Download PDF
              </Button>
            </>
          }
        />
        {settings.error && !info && <ErrorBanner message={settings.error} onRetry={() => void settings.reload()} />}
        <div className="mb-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <Panel title="Single table">
            <div className="flex flex-wrap items-start gap-6 p-4">
              <div className="w-56">
                {tableCount > 0 && <Tile table={Math.min(preview, tableCount)} name={name} origin={origin} />}
              </div>
              <div className="min-w-0 flex-1 space-y-3">
                <SelectField label="Table" value={String(preview)} onChange={(e) => (setPreview(Number(e.target.value)), setCopied(false))} options={tables.map((t) => ({ value: String(t), label: `Table ${String(t).padStart(2, '0')}` }))} />
                <p className="break-all rounded bg-surface px-3 py-2 font-mono text-sm text-ink" data-testid="qr-link">
                  {link}
                </p>
                <Button
                  variant="outline"
                  leftIcon={<Copy className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => undefined)}
                >
                  {copied ? 'Link copied' : 'Copy link'}
                </Button>
                {/^https?:\/\/localhost/.test(origin) && (
                  <p className="text-sm text-ink-soft">These codes point to localhost. Set VITE_SITE_URL to your real address before printing.</p>
                )}
              </div>
            </div>
          </Panel>
          <Panel title="Print layout">
            <fieldset className="space-y-2 p-4">
              <legend className="sr-only">Print layout</legend>
              {(
                [
                  ['six', '6 per A4 page', 'Cut out and stand on each table'],
                  ['one', 'One per page', 'Large, for a wall or a table stand'],
                ] as const
              ).map(([value, label, hint]) => (
                <label key={value} className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded border border-border p-3 has-[:checked]:border-orange-500 has-[:checked]:bg-orange-50">
                  <input type="radio" name="layout" value={value} checked={layout === value} onChange={() => setLayout(value)} className="mt-1 accent-orange-600" />
                  <span>
                    <span className="block font-medium text-ink">{label}</span>
                    <span className="block text-sm text-ink-soft">{hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          </Panel>
        </div>
      </div>

      {!tableCount && !settings.error ? (
        <LoadingRows label="Loading tables" />
      ) : (
        <div className="qr-print space-y-6 print:space-y-0" data-testid="qr-sheet">
          {pages.map((group, i) => (
            <section key={i} className="qr-page rounded border border-dashed border-border-strong bg-white p-4 print:rounded-none print:border-0 print:p-0" aria-label={`Page ${i + 1}`}>
              <div className={cn('grid gap-4', layout === 'six' ? 'grid-cols-1 sm:grid-cols-2 print:grid-cols-2 print:gap-[6mm]' : 'grid-cols-1')}>
                {group.map((t) => (
                  <Tile key={t} table={t} name={name} origin={origin} large={layout === 'one'} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
