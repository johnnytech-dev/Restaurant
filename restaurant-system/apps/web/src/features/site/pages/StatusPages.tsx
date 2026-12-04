/** Brand-styled status pages: 404, 500 (used by the error boundary) and "We're closed". */
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState } from '@/components/ui';
import { hoursText } from '@/lib/contact';
import { useRestaurantInfo } from '@/features/restaurant/restaurantService';
import { paths } from '@/lib/paths';
import { Seo } from '@/lib/seo';
import { StaticPage } from '../StaticPage';

import { t } from '@/i18n';
const menuButton =
  'inline-flex min-h-[52px] items-center justify-center rounded-button bg-orange-500 px-6 text-base font-semibold text-ink shadow-sm transition-colors duration-fast ease-brand hover:bg-orange-400';

export function NotFoundPage() {
  return (
    <StaticPage title={t('statusPages.pageNotFound')} eyebrow="Error 404">
      <Seo title={t('statusPages.pageNotFound')} noindex />
      <EmptyState
        variant="notFound"
        title={t('statusPages.weCouldnTFindThat')}
        className="rounded-card border border-border bg-white shadow-sm"
        action={
          <Link to={paths.menu} className={menuButton}>
            {t('statusPages.backToTheMenu')}</Link>
        }
      >
        {t('statusPages.theLinkMayBeOld')}</EmptyState>
    </StaticPage>
  );
}

/** Shown by the error boundary. Kept free of data fetching so it can't fail itself. */
export function ServerErrorPage({ onRetry }: { onRetry?: () => void }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-surface px-4">
      <div className="w-full max-w-md rounded-sheet border border-border bg-white shadow-md">
        <ErrorState
          variant="offline"
          title={t('statusPages.somethingWentWrong')}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {onRetry && (
                <button type="button" onClick={onRetry} className="inline-flex min-h-[52px] items-center rounded-button border border-border-strong bg-white px-6 text-base font-semibold text-ink shadow-sm hover:bg-surface">
                  {t('statusPages.tryAgain')}</button>
              )}
              <a href={paths.menu} className={menuButton}>
                {t('statusPages.backToTheMenu')}</a>
            </div>
          }
        >
          {t('statusPages.sorryThisPageHitA')}</ErrorState>
        <p className="border-t border-border px-6 py-3 text-center text-xs text-ink-soft">{t('statusPages.error500')}</p>
      </div>
    </main>
  );
}

export function ClosedPage() {
  const info = useRestaurantInfo();
  const status = info?.status;
  const open = status?.isOpen;
  return (
    <StaticPage title={open ? t('statusPages.weReOpen') : t('statusPages.weReClosedRightNow')} eyebrow="Opening hours">
      <Seo title={t('statusPages.openingHours')} description={t('statusPages.whenBrandNameIsOpen')} path={paths.closed} />
      <EmptyState
        variant="closed"
        title={open ? `Open now until ${status?.closesAt}` : status ? `We open again at ${status.opensAt}` : t('statusPages.checkingOurHours')}
        className="rounded-card border border-border bg-white shadow-sm"
        action={
          <Link to={paths.menu} className={menuButton}>
            {open ? t('statusPages.orderNow') : t('statusPages.browseTheMenu')}
          </Link>
        }
      >
        {hoursText(info) ? `Our hours: ${hoursText(info)}. ` : ''}
        {open ? t('statusPages.theKitchenIsTakingOrders') : t('statusPages.youCanStillBrowseThe')}
      </EmptyState>
    </StaticPage>
  );
}
