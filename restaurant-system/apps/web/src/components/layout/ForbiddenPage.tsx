import { Link } from 'react-router-dom';
import { EmptyIllustration } from '@/components/ui';
import { paths } from '@/lib/paths';
import { Seo } from '@/lib/seo';

import { t } from '@/i18n';
const linkBase =
  'inline-flex min-h-[44px] items-center rounded-button px-5 text-[15px] font-semibold text-ink shadow-sm transition-colors duration-fast ease-brand';

/** 403: signed in, but this screen is for a different role (e.g. a diner opening /kitchen). */
export function ForbiddenPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-surface px-5">
      <Seo title={t('forbiddenPage.noAccess')} noindex />
      <div className="w-full max-w-md rounded-sheet border border-border bg-white px-6 py-10 text-center shadow-md">
        <EmptyIllustration variant="forbidden" className="mx-auto" />
        <p className="eyebrow mt-5">{t('forbiddenPage.error403')}</p>
        <h1 className="mt-1.5 text-h2 font-semibold text-ink">{t('forbiddenPage.youDonTHaveAccess')}</h1>
        <p className="mt-2 text-body text-ink-soft">{t('forbiddenPage.thisScreenIsForRestaurant')}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link to={paths.menu} className={`${linkBase} bg-orange-500 [@media(hover:hover)]:hover:bg-orange-400`}>
            {t('forbiddenPage.goToTheMenu')}</Link>
          <Link to={paths.login} className={`${linkBase} border border-border-strong bg-white [@media(hover:hover)]:hover:bg-surface`}>
            {t('forbiddenPage.staffSignIn')}</Link>
        </div>
      </div>
    </main>
  );
}
