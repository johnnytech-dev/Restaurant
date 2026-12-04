/**
 * Dashboard charts as plain SVG / HTML (recharts could not be installed: npm registry unreachable).
 * Single-series bars in orange-700 (#C2630F: passes the chart colour checks on white, 3:1+ contrast),
 * thin bars with 4px rounded ends on the baseline, recessive grid, one axis, hover tooltips, and a
 * table view for every chart so nothing depends on seeing the bars.
 */
import { useId, useState, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

const BAR = '#C2630F';
const BAR_HOVER = '#9A4D0A';

export interface ChartPoint {
  label: string;
  value: number;
  /** Shown in the tooltip and the table, e.g. "UGX 50,000 · 3 orders". */
  detail: string;
}

/** "Nice" upper bound for the axis: 1, 2, 2.5 or 5 x 10^n at or above max. */
export function niceMax(max: number): number {
  if (max <= 0) return 1;
  const exp = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 2.5, 5, 10]) if (step * exp >= max) return step * exp;
  return 10 * exp;
}

function TableView({ caption, rows, head }: { caption: string; rows: [string, string][]; head: [string, string] }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="inline-flex min-h-[36px] cursor-pointer items-center font-medium text-ink-soft hover:text-ink">View as table</summary>
      <div className="max-h-64 overflow-auto rounded border border-border">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="bg-surface text-ink-soft">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">
                {head[0]}
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                {head[1]}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([a, b]) => (
              <tr key={a} className="border-t border-border">
                <td className="px-3 py-1.5 text-ink">{a}</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-ink">{b}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Vertical columns over time (sales per hour or per day). */
export function ColumnChart({
  data,
  title,
  formatAxis,
  emptyText = 'No sales in this period yet.',
}: {
  data: ChartPoint[];
  title: string;
  formatAxis: (value: number) => string;
  emptyText?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const id = useId();
  const W = 640;
  const H = 220;
  const pad = { top: 12, right: 8, bottom: 26, left: 56 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const slot = plotW / Math.max(1, data.length);
  const barW = Math.max(2, Math.min(28, slot * 0.62));
  const every = Math.ceil(data.length / 8); // at most ~8 x labels
  const y = (v: number) => pad.top + plotH - (v / max) * plotH;
  const empty = data.every((d) => d.value === 0);

  return (
    <figure className="relative" aria-labelledby={`${id}-t`}>
      <figcaption id={`${id}-t`} className="sr-only">
        {title}
      </figcaption>
      {empty && <p className="absolute inset-x-0 top-1/3 text-center text-sm text-ink-soft">{emptyText}</p>}
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${title}. ${empty ? emptyText : 'Use View as table for the numbers.'}`}>
        {(empty ? [] : [0, 0.5, 1]).map((f) => (
          <g key={f}>
            <line x1={pad.left} x2={W - pad.right} y1={y(max * f)} y2={y(max * f)} stroke="#ECE8E1" strokeWidth={1} />
            <text x={pad.left - 8} y={y(max * f)} dy="0.32em" textAnchor="end" className="fill-ink-soft text-[11px] tabular-nums">
              {formatAxis(max * f)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = pad.left + slot * i + slot / 2;
          const h = Math.max(0, (d.value / max) * plotH);
          const r = Math.min(4, barW / 2, h);
          const top = pad.top + plotH - h;
          return (
            <g key={d.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              {/* Hit area: the whole column, bigger than the bar. */}
              <rect x={pad.left + slot * i} y={pad.top} width={slot} height={plotH} fill="transparent" />
              {h > 0 && (
                <path
                  d={`M${cx - barW / 2},${pad.top + plotH} V${top + r} Q${cx - barW / 2},${top} ${cx - barW / 2 + r},${top} H${cx + barW / 2 - r} Q${cx + barW / 2},${top} ${cx + barW / 2},${top + r} V${pad.top + plotH} Z`}
                  fill={hover === i ? BAR_HOVER : BAR}
                />
              )}
              {i % every === 0 && (
                <text x={cx} y={H - 8} textAnchor="middle" className="fill-ink-soft text-[11px] tabular-nums">
                  {d.label.length === 10 ? d.label.slice(5) : d.label}
                </text>
              )}
            </g>
          );
        })}
        <line x1={pad.left} x2={W - pad.right} y1={pad.top + plotH} y2={pad.top + plotH} stroke="#C9C3B8" strokeWidth={1} />
      </svg>
      {hover !== null && data[hover] && (
        <div
          role="status"
          className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded border border-border bg-white px-3 py-2 text-xs shadow-md"
          style={{ left: `${((pad.left + slot * hover + slot / 2) / W) * 100}%` }}
        >
          <div className="font-semibold text-ink">{data[hover].label}</div>
          <div className="tabular-nums text-ink-soft">{data[hover].detail}</div>
        </div>
      )}
      <TableView caption={title} head={['Period', 'Value']} rows={data.map((d) => [d.label, d.detail])} />
    </figure>
  );
}

/** Horizontal bars with the value written at the end (best sellers, statuses, payment methods). */
export function BarList({
  items,
  title,
  emptyText,
  valueHeader = 'Value',
}: {
  items: { label: ReactNode; key: string; value: number; valueLabel: string; detail?: string }[];
  title: string;
  emptyText: string;
  valueHeader?: string;
}) {
  const max = Math.max(0, ...items.map((i) => i.value));
  if (!items.length || max === 0) return <p className="py-6 text-center text-sm text-ink-soft">{emptyText}</p>;
  return (
    <figure aria-label={title}>
      <ul className="space-y-2.5">
        {items.map((item) => (
          <li key={item.key} title={item.detail} className="group">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate text-ink">{item.label}</span>
              <span className="shrink-0 tabular-nums font-medium text-ink">{item.valueLabel}</span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-surface" aria-hidden="true">
              <div
                className={cn('h-2 rounded-full transition-[width] duration-base group-hover:brightness-90')}
                style={{ width: `${Math.max(2, (item.value / max) * 100)}%`, background: BAR }}
              />
            </div>
          </li>
        ))}
      </ul>
      <TableView caption={title} head={['Item', valueHeader]} rows={items.map((i) => [i.key, i.detail ?? i.valueLabel])} />
    </figure>
  );
}
