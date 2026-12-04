/**
 * Small, dismissible "Add Studio Cafe to your home screen" card. Android: the native install dialog.
 * iOS Safari: the Share > Add to Home Screen steps. Hidden for 30 days after "Not now".
 */
import { Share, SquarePlus, X } from 'lucide-react';
import { Button } from '@/components/ui';
import { cn } from '@/lib/cn';
import { dismissInstall, promptInstall, useInstallMode } from './pwa';

import { t } from '@/i18n';
export function InstallCard({ className }: { className?: string }) {
  const mode = useInstallMode();
  if (!mode) return null;
  return (
    <section aria-labelledby="install-title" data-testid="install-card" className={cn('relative flex items-start gap-3 rounded-card border border-orange-200 bg-orange-50 p-4 pr-12 print:hidden', className)}>
      <img src="/icon-192.png" alt="" width={40} height={40} className="h-10 w-10 shrink-0 rounded-[10px]" />
      <div className="min-w-0">
        <h2 id="install-title" className="text-[15px] font-semibold text-ink">
          {t('installCard.addBrandNameToYour')}</h2>
        {mode === 'native' ? (
          <>
            <p className="mt-0.5 text-small text-ink-soft">{t('installCard.openTheMenuInOne')}</p>
            <Button size="compact" className="mt-3" onClick={() => void promptInstall()}>
              {t('installCard.addToHomeScreen')}</Button>
          </>
        ) : (
          <p className="mt-0.5 text-small text-ink-soft">
            {t('installCard.tap')}<Share className="inline h-4 w-4 align-[-3px]" aria-label={t('installCard.share')} />{t('installCard.shareThen')}{' '}
            <SquarePlus className="inline h-4 w-4 align-[-3px]" aria-hidden="true" /> <strong className="font-semibold text-ink">{t('installCard.addToHomeScreen2')}</strong>.
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={() => dismissInstall()}
        aria-label={t('installCard.notNow')}
        className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full text-ink-soft [@media(hover:hover)]:hover:bg-white [@media(hover:hover)]:hover:text-ink"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </section>
  );
}
