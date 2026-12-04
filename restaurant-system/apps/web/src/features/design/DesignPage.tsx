/**
 * /design (development builds only): the Studio Cafe design system on one page.
 * Colors, type scale, buttons, inputs, cards, badges, toasts, skeletons, empty states,
 * steppers and the order timeline. Built from src/styles/tokens.ts.
 */
import { Bike, ShoppingBag, UtensilsCrossed } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  Input,
  QuantityStepper,
  SegmentedControl,
  Skeleton,
  SkeletonCard,
  StarRating,
  Stepper,
  SuccessCheck,
  Tabs,
  Toast,
  type EmptyStateVariant,
  type ToastTone,
} from '@/components/ui';
import { cn } from '@/lib/cn';
import { colors, fontSize, radius, shadow, textPairs } from '@/styles/tokens';

import { BRAND } from '@studio-cafe/shared';
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-border py-10">
      <h2 className="text-h2 font-semibold text-ink">{title}</h2>
      <div className="mt-6">{children}</div>
    </section>
  );
}

function Swatch({ name, hex }: { name: string; hex: string }) {
  return (
    <div className="overflow-hidden rounded-card border border-border bg-white shadow-sm">
      <div className="h-16" style={{ background: hex }} />
      <div className="px-3 py-2">
        <p className="text-small font-medium text-ink">{name}</p>
        <p className="text-xs tabular-nums text-ink-muted">{hex}</p>
      </div>
    </div>
  );
}

function flatColors(): [string, string][] {
  const out: [string, string][] = [];
  for (const [group, value] of Object.entries(colors)) {
    if (typeof value === 'string') out.push([group, value]);
    else for (const [k, v] of Object.entries(value)) out.push([k === 'DEFAULT' ? group : `${group}-${k}`, v]);
  }
  return out;
}

const EMPTY: { variant: EmptyStateVariant; title: string; body: string }[] = [
  { variant: 'cart', title: 'Your cart is empty', body: 'Add a dish from the menu to get started.' },
  { variant: 'orders', title: 'No orders yet', body: 'Your orders will appear here once you place one.' },
  { variant: 'search', title: 'No dishes found', body: 'Try a different word or clear the search.' },
  { variant: 'offline', title: "You're offline", body: "We'll reconnect as soon as your connection is back." },
  { variant: 'notFound', title: 'Page not found', body: "The link may be old, or the page has moved." },
  { variant: 'forbidden', title: "You don't have access", body: 'Sign in with an account that can open this page.' },
  { variant: 'soldOut', title: 'Sold out for now', body: 'The kitchen has run out of this dish. Try something else.' },
  { variant: 'closed', title: "We're closed right now", body: 'We open again at 11:00. You can still browse the menu.' },
];

/** Written out in full so Tailwind can see every class. */
const TYPE_CLASS: Record<keyof typeof fontSize, string> = {
  display: 'text-display',
  h1: 'text-h1',
  h2: 'text-h2',
  h3: 'text-h3',
  body: 'text-body',
  small: 'text-small',
  eyebrow: 'text-eyebrow',
};

export default function DesignPage() {
  const [segment, setSegment] = useState<'phone' | 'email'>('phone');
  const [tab, setTab] = useState('mains');
  const [qty, setQty] = useState(2);
  const [rating, setRating] = useState(4);
  const [selected, setSelected] = useState('dine');
  const [toast, setToast] = useState<{ message: string; tone: ToastTone; undo?: boolean } | null>(null);
  const [loading, setLoading] = useState(false);

  return (
    <div className="min-h-dvh bg-surface">
      <header className="border-b border-border bg-white">
        <div className="mx-auto max-w-6xl px-6 py-8">
          <p className="eyebrow">Development only</p>
          <h1 className="mt-2 font-serif text-display font-semibold text-ink">{BRAND.name} design system</h1>
          <p className="mt-2 max-w-2xl text-body text-ink-soft">Warm, refined and calm. Orange is the single accent. Every value comes from src/styles/tokens.ts.</p>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 pb-24">
        <Section title="Colors">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {flatColors().map(([name, hex]) => (
              <Swatch key={name} name={name} hex={hex} />
            ))}
          </div>
          <details className="mt-6 rounded-card border border-border bg-white p-4 text-small text-ink-soft">
            <summary className="cursor-pointer font-medium text-ink">Checked text pairs ({textPairs.length})</summary>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {textPairs.map((p) => (
                <li key={p.label} className="flex items-center gap-3">
                  <span className="rounded-input border border-border px-2 py-1 text-small font-semibold" style={{ color: p.fg, background: p.bg }}>
                    Aa
                  </span>
                  {p.label}
                  {p.large ? ' (large text only)' : ''}
                </li>
              ))}
            </ul>
          </details>
        </Section>

        <Section title="Type scale">
          <div className="space-y-4">
            {(Object.keys(fontSize) as (keyof typeof fontSize)[]).map((key) => (
              <div key={key} className="flex flex-wrap items-baseline gap-4">
                <span className="w-20 text-xs tabular-nums text-ink-muted">{key}</span>
                <span className={cn(TYPE_CLASS[key], key === 'eyebrow' ? 'font-semibold uppercase text-ink-muted' : key === 'body' || key === 'small' ? 'text-ink' : 'font-semibold text-ink')}>
                  {key === 'eyebrow' ? 'Tonight’s specials' : 'Smoked wagyu burger, UGX 22,000'}
                </span>
              </div>
            ))}
            <div className="flex flex-wrap items-baseline gap-4">
              <span className="w-20 text-xs text-ink-muted">serif</span>
              <span className="font-serif text-display font-semibold text-ink">Order complete</span>
            </div>
          </div>
        </Section>

        <Section title="Radius, elevation and motion">
          <div className="flex flex-wrap gap-4">
            {Object.entries(radius).map(([k, v]) => (
              <div key={k} className="flex h-20 w-28 items-end border border-border-strong bg-white p-2 text-xs text-ink-soft" style={{ borderRadius: v }}>
                {k} {v}
              </div>
            ))}
            {Object.entries(shadow).map(([k, v]) => (
              <div key={k} className="flex h-20 w-28 items-end rounded-card bg-white p-2 text-xs text-ink-soft" style={{ boxShadow: v }}>
                shadow {k}
              </div>
            ))}
          </div>
        </Section>

        <Section title="Buttons">
          <div className="flex flex-wrap items-center gap-3">
            <Button size="lg" shimmer>
              Place order
            </Button>
            <Button>Add to cart</Button>
            <Button variant="secondary">View receipt</Button>
            <Button variant="ghost">Remove</Button>
            <Button variant="danger">Cancel order</Button>
            <Button size="compact" variant="secondary">
              Compact
            </Button>
            <Button disabled>Disabled</Button>
            <Button
              loading={loading}
              onClick={() => {
                setLoading(true);
                window.setTimeout(() => setLoading(false), 1500);
              }}
            >
              Continue to payment
            </Button>
          </div>
        </Section>

        <Section title="Inputs and choices">
          <div className="grid gap-6 md:grid-cols-2">
            <Input label="Full name" placeholder="Ama Mensah" hint="As it should appear on your order." autoComplete="name" />
            <Input label="Table number" defaultValue="99" error="Choose a table between 1 and 20." inputMode="numeric" />
            <SegmentedControl
              name="design-segment"
              legend="Sign in with"
              value={segment}
              onChange={setSegment}
              options={[
                { value: 'phone', label: 'Phone' },
                { value: 'email', label: 'Email' },
              ]}
            />
            <div>
              <p className="text-small font-medium text-ink">Category tabs</p>
              <Tabs
                variant="scroll"
                idPrefix="design-tabs"
                aria-label="Categories"
                className="mt-2"
                value={tab}
                onChange={setTab}
                options={[
                  { value: 'starters', label: 'Starters', count: 4 },
                  { value: 'mains', label: 'Mains', count: 4 },
                  { value: 'drinks', label: 'Drinks', count: 3 },
                  { value: 'dessert', label: 'Dessert', count: 2 },
                ]}
              />
            </div>
            <div className="flex flex-wrap items-center gap-6">
              <QuantityStepper value={qty} onChange={setQty} itemName="Cold Brew Tonic" onRemove={() => setQty(1)} />
              <QuantityStepper value={qty} onChange={setQty} size="lg" />
              <Checkbox label="Save this address" defaultChecked />
            </div>
            <StarRating value={rating} onChange={setRating} />
          </div>
        </Section>

        <Section title="Cards and badges">
          <div className="grid gap-4 md:grid-cols-3">
            {[
              { id: 'dine', icon: UtensilsCrossed, title: 'Dine-in', body: 'We bring it to your table.' },
              { id: 'pickup', icon: ShoppingBag, title: 'Pickup', body: 'Ready in about 20 minutes.' },
              { id: 'delivery', icon: Bike, title: 'Delivery', body: 'To your door until 22:00.' },
            ].map(({ id, icon: Icon, title, body }) => (
              <button key={id} type="button" onClick={() => setSelected(id)} className="text-left" aria-pressed={selected === id}>
                <Card selected={selected === id}>
                  <Icon className="h-6 w-6 text-ink" aria-hidden="true" />
                  <p className="mt-3 text-h3 font-semibold text-ink">{title}</p>
                  <p className="mt-1 text-small text-ink-soft">{body}</p>
                </Card>
              </button>
            ))}
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            <Badge variant="vegan" />
            <Badge variant="gf" />
            <Badge variant="soldOut" />
            <Badge variant="new" />
            <Badge variant="success" dot>
              Ready
            </Badge>
            <Badge variant="warning" dot>
              Preparing
            </Badge>
            <Badge variant="info" dot>
              Confirmed
            </Badge>
            <Badge variant="danger" dot>
              Cancelled
            </Badge>
            <Badge variant="orange">Dine-in · T08</Badge>
            <Badge>Pickup</Badge>
          </div>
          <Alert title="Payment failed" className="mt-6">
            Your card was declined. Try another card or method.
          </Alert>
        </Section>

        <Section title="Toasts">
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => setToast({ message: 'Added to cart', tone: 'success' })}>
              Success
            </Button>
            <Button variant="secondary" onClick={() => setToast({ message: 'Cold Brew Tonic removed', tone: 'info', undo: true })}>
              With undo
            </Button>
            <Button variant="secondary" onClick={() => setToast({ message: 'Connection lost. Retrying…', tone: 'warning' })}>
              Warning
            </Button>
            <Button variant="secondary" onClick={() => setToast({ message: "Couldn't update the order", tone: 'danger' })}>
              Error
            </Button>
          </div>
        </Section>

        <Section title="Skeletons">
          <div className="grid gap-4 md:grid-cols-2">
            <SkeletonCard />
            <SkeletonCard />
            <div className="space-y-2 rounded-card border border-border bg-white p-4">
              <Skeleton className="aspect-[4/3] w-full rounded-card" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-3/4" />
            </div>
          </div>
        </Section>

        <Section title="Order timeline">
          <div className="grid gap-8 md:grid-cols-2">
            <Card>
              <Stepper
                label="Order status"
                steps={[
                  { key: 'confirmed', label: 'Order confirmed', detail: '13:42', state: 'done' },
                  { key: 'preparing', label: 'Being prepared', detail: '13:45', state: 'current' },
                  { key: 'ready', label: 'Ready to serve', state: 'upcoming' },
                  { key: 'served', label: 'Served', state: 'upcoming' },
                ]}
              />
            </Card>
            <Card className="flex flex-col items-center justify-center gap-3 text-center">
              <SuccessCheck size={72} durationMs={600} />
              <p className="font-serif text-h1 font-semibold text-ink">Order complete</p>
              <p className="text-small text-ink-soft">Total paid UGX 48,600</p>
            </Card>
          </div>
        </Section>

        <Section title="Empty and error states">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {EMPTY.map((e) => (
              <Card key={e.variant} className="p-0 sm:p-0">
                <EmptyState variant={e.variant} title={e.title} action={<Button variant="secondary" size="compact">Back to menu</Button>}>
                  {e.body}
                </EmptyState>
              </Card>
            ))}
          </div>
        </Section>
      </main>

      <Toast
        message={toast?.message ?? null}
        tone={toast?.tone}
        action={toast?.undo ? { label: 'Undo', onClick: () => undefined } : undefined}
        durationMs={toast?.undo ? 5000 : 2500}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
}
