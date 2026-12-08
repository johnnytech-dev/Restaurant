/**
 * Install the app (PWA) from anywhere in the UI: the footer and account-menu "Install app" buttons.
 *
 * Wraps the install state in src/pwa/pwa.ts, which listens for the browser's events at startup:
 * - beforeinstallprompt (Chrome and Edge on Android and desktop): kept, with preventDefault, so we
 *   choose when to show the dialog;
 * - appinstalled: the install UI hides itself;
 * - display-mode: standalone: inside the installed app, nothing is shown.
 *
 * iOS Safari has no install dialog: `mode` is 'ios' and the UI shows "Tap Share, then Add to Home Screen".
 */
import { useCallback } from 'react';
import { availableInstall, isStandalone, promptInstall, usePwaStore, type InstallMode } from '@/pwa/pwa';

export interface InstallPrompt {
  /** 'native' (the browser's dialog), 'ios' (manual steps), or null (installed, or not installable here). */
  mode: InstallMode;
  canInstall: boolean;
  /** Running as the installed app. */
  standalone: boolean;
  /** Shows the browser's dialog ('native' only). `source` is reported with the analytics event. */
  install: (source: string) => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

export function useInstallPrompt(): InstallPrompt {
  const installEvent = usePwaStore((s) => s.installEvent);
  const installed = usePwaStore((s) => s.installed);
  usePwaStore((s) => s.tick); // re-check when display-mode changes
  const mode = availableInstall({ installEvent, installed });
  const install = useCallback((source: string) => promptInstall(source), []);
  return { mode, canInstall: mode !== null, standalone: isStandalone(), install };
}
