/**
 * "Install app" button for the site footer and the account menu.
 *
 * - Chrome / Edge (Android and desktop): opens the browser's install dialog.
 * - iOS Safari: shows a toast with the steps ("Tap Share, then Add to Home Screen").
 * - Hidden in the installed app, after installing, and where the browser can't install.
 *
 * The dismissible Menu card ("Install Studio Cafe for faster ordering") is src/pwa/InstallCard.tsx.
 */
import { Download } from 'lucide-react';
import { useState } from 'react';
import { Button, Toast, type ButtonProps } from '@/components/ui';
import { useInstallPrompt } from '@/hooks/useInstallPrompt';
import { t } from '@/i18n';

interface InstallPromptProps {
  /** Where the button is (analytics): "footer", "account". */
  source: string;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  className?: string;
  /** "menuitem" inside a role="menu" list. */
  role?: 'menuitem';
  /** Called after the button was used (e.g. to close the menu it sits in). */
  onDone?: () => void;
}

export function InstallPrompt({ source, variant = 'secondary', size = 'compact', className, role, onDone }: InstallPromptProps) {
  const { mode, install } = useInstallPrompt();
  const [iosHelp, setIosHelp] = useState<string | null>(null);
  if (!mode && !iosHelp) return null;

  return (
    <>
      {mode && (
        <Button
          type="button"
          variant={variant}
          size={size}
          className={className}
          role={role}
          data-install-source={source}
          onClick={() => {
            if (mode === 'ios') {
              setIosHelp(t('installPrompt.iosSteps')); // keep the menu open so the steps stay visible
              return;
            }
            void install(source);
            onDone?.();
          }}
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          {t('installPrompt.installApp')}
        </Button>
      )}
      <Toast message={iosHelp} tone="info" durationMs={8000} onDismiss={() => setIosHelp(null)} />
    </>
  );
}
