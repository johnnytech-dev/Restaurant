import { CheckCircle2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Monogram } from '@/features/auth/components/AuthLayout';
import { paths } from '@/lib/paths';
import { Seo } from '@/lib/seo';

import { t } from '@/i18n';
/** Placeholder for staff screens that are scaffolded but not built yet (the rider screen). */
export function StaffPlaceholder({ title, todo, children }: { title: string; todo: string[]; children?: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-surface px-4 py-10">
      <Seo title={title} noindex />
      <div className="w-full max-w-lg rounded-sheet border border-border bg-white p-6 shadow-md sm:p-8">
        <Monogram />
        <p className="eyebrow mt-5">{t('staffPlaceholder.comingSoon')}</p>
        <h1 className="mt-1.5 text-h1 font-semibold text-ink">{title}</h1>
        {children}
        <h2 className="mt-6 text-h3 font-semibold text-ink">{t('staffPlaceholder.whatThisScreenWillDo')}</h2>
        <ul className="mt-3 space-y-2.5">
          {todo.map((item) => (
            <li key={item} className="flex items-start gap-2.5 text-body text-ink-soft">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-orange-700" aria-hidden="true" />
              {item}
            </li>
          ))}
        </ul>
        <Link
          to={paths.login}
          className="mt-8 flex min-h-[44px] w-full items-center justify-center rounded-button border border-border-strong bg-white px-5 text-[15px] font-semibold text-ink shadow-sm transition-colors duration-fast ease-brand hover:bg-surface"
        >
          {t('staffPlaceholder.backToSignIn')}</Link>
      </div>
    </main>
  );
}
