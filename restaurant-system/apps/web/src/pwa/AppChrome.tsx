/**
 * App-wide overlays: the offline banner, the "New version available" toast, and (from analytics)
 * the consent banner. Mounted once in App.
 */
import { WifiOff } from 'lucide-react';
import { Toast } from '@/components/ui';
import { useOnline } from '@/lib/online';
import { applyUpdate, useUpdateAvailable } from './pwa';

import { t } from '@/i18n';
/** "You're offline. Reconnecting…" pinned to the top while the connection is down. */
export function ConnectionBanner() {
  const online = useOnline();
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex justify-center print:hidden">
      {!online && (
        <p data-testid="offline-banner" className="pointer-events-auto mt-[calc(8px+env(safe-area-inset-top))] flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-small font-medium text-white shadow-lg">
          <WifiOff className="h-4 w-4" aria-hidden="true" />
          {t('appChrome.youReOfflineReconnecting')}</p>
      )}
    </div>
  );
}

export function UpdateToast() {
  const available = useUpdateAvailable();
  return (
    <Toast
      message={available ? t('appChrome.newVersionAvailable') : null}
      tone="info"
      durationMs={24 * 60 * 60 * 1000}
      action={{ label: 'Refresh', onClick: applyUpdate }}
      onDismiss={() => undefined}
    />
  );
}
