/** Small, non-blocking analytics consent banner (bottom left on desktop, above the bottom nav on phones). */
import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui';
import { setConsent, trackPageView, useConsentNeeded } from '@/lib/analytics';
import { paths } from '@/lib/paths';

import { t } from '@/i18n';
export function ConsentBanner() {
  const needed = useConsentNeeded();
  if (!needed) return null;
  return (
    <section
      aria-label={t('consentBanner.cookieConsent')}
      data-testid="consent-banner"
      className="fixed inset-x-3 bottom-[calc(84px+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md rounded-card border border-border bg-white p-4 shadow-lg sm:left-4 sm:right-auto sm:mx-0 lg:bottom-4 print:hidden"
    >
      <p className="text-small text-ink">
        {t('consentBanner.weDLikeToCount')}{' '}
        <Link to={paths.privacy} className="font-semibold underline decoration-border-strong underline-offset-2">
          {t('consentBanner.privacyPolicy')}</Link>
      </p>
      <div className="mt-3 flex gap-2">
        <Button size="compact" onClick={() => setConsent('granted')}>
          {t('consentBanner.accept')}</Button>
        <Button size="compact" variant="secondary" onClick={() => setConsent('denied')}>
          {t('consentBanner.decline')}</Button>
      </div>
    </section>
  );
}

/** Sends a page view on every route change (only once consent is given). */
export function PageViewTracker() {
  const { pathname } = useLocation();
  useEffect(() => trackPageView(pathname), [pathname]);
  return null;
}
