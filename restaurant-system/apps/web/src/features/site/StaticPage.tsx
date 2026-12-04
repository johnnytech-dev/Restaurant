/**
 * Layout for the public information pages (/terms, /privacy, /refunds, /contact, /faq, /closed, 404):
 * slim brand header, a readable ~70-character text column, and the site footer on every screen size.
 */
import { ArrowLeft, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { cn } from '@/lib/cn';
import { paths } from '@/lib/paths';

import { BRAND } from '@studio-cafe/shared';
interface StaticPageProps {
  title: string;
  /** One-line intro under the title. */
  lead?: ReactNode;
  /** Small label above the title, e.g. "Legal". */
  eyebrow?: string;
  /** Development-only banner, e.g. for legal templates. Never shown in production builds. */
  devTodo?: string;
  /** Wider content (contact page with cards). */
  wide?: boolean;
  children: ReactNode;
}

export function StaticPage({ title, lead, eyebrow, devTodo, wide = false, children }: StaticPageProps) {
  return (
    <div className="flex min-h-dvh flex-col bg-page">
      <header className="border-b border-border bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to={paths.menu} className="flex items-center gap-2.5 rounded-input" aria-label={`${BRAND.name}, back to the menu`}>
            <img src="/logo-mark.svg" alt="" width={36} height={36} className="h-9 w-9" />
            <span className="font-serif text-h3 font-semibold text-ink">{BRAND.name}</span>
          </Link>
          <Link
            to={paths.menu}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-button px-3 text-small font-semibold text-ink transition-colors duration-fast ease-brand hover:bg-fill"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Menu
          </Link>
        </div>
      </header>

      <main className="flex-1 px-5 pb-16 pt-10 sm:px-6">
        <div className={cn('mx-auto', wide ? 'max-w-4xl' : 'max-w-[70ch]')}>
          {import.meta.env.DEV && devTodo && (
            <p role="note" className="mb-6 flex items-start gap-2 rounded-card border border-warning/30 bg-warning-bg px-4 py-3 text-small font-medium text-warning">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                <span className="font-semibold">TODO (dev only):</span> {devTodo}
              </span>
            </p>
          )}
          {eyebrow && <p className="eyebrow">{eyebrow}</p>}
          <h1 className="mt-1.5 text-h1 font-semibold text-ink">{title}</h1>
          {lead && <div className="mt-3 text-body text-ink-soft">{lead}</div>}
          <div className="mt-8">{children}</div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}

/** Long-form text styles for the legal pages (headings, paragraphs, lists) without a typography plugin. */
export const proseClass =
  'text-body text-ink [&_h2]:mt-10 [&_h2]:text-h2 [&_h2]:font-semibold [&_h2]:text-ink [&_h3]:mt-6 [&_h3]:text-h3 [&_h3]:font-semibold ' +
  '[&_p]:mt-3 [&_p]:leading-relaxed [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-6 [&_li]:leading-relaxed ' +
  '[&_a]:font-medium [&_a]:underline [&_a]:decoration-border-strong [&_a]:underline-offset-4 hover:[&_a]:decoration-orange-600';
