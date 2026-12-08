/**
 * Service worker registration, the update flow and the install prompt.
 *
 * - Registers /sw.js in production builds only (dev and tests run without a worker).
 * - When a new version is waiting: useUpdateAvailable() turns true; applyUpdate() activates it and reloads.
 * - Install prompt: Android's beforeinstallprompt is kept for later; iOS gets manual
 *   "Share > Add to Home Screen" steps. Shown after the first completed order or on a second visit,
 *   never in the installed app, and not again for 30 days after "Not now".
 */
import { create } from 'zustand';
import { track } from '@/lib/analytics';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PwaState {
  waiting: ServiceWorker | null;
  installEvent: BeforeInstallPromptEvent | null;
  /** The app was installed from this page (appinstalled) or is running installed (standalone). */
  installed: boolean;
  /** Bumped when install eligibility may have changed (visit counted, order completed, dismissed). */
  tick: number;
}

export const usePwaStore = create<PwaState>(() => ({ waiting: null, installEvent: null, installed: false, tick: 0 }));
const bump = () => usePwaStore.setState((s) => ({ tick: s.tick + 1 }));

export const VISITS_KEY = 'studio-cafe.visits';
export const COMPLETED_KEY = 'studio-cafe.completedOrder';
export const DISMISSED_KEY = 'studio-cafe.installDismissedAt';
const VISIT_SESSION_KEY = 'studio-cafe.visitCounted';
export const DISMISS_DAYS = 30;

/** localStorage that never throws (private mode, storage disabled, quota). */
const storage = {
  get(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // not remembered; the prompt may show again
    }
  },
};

// ---------------------------------------------------------------- service worker

let updateRequested = false;
let reloading = false;

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        const watch = (worker: ServiceWorker | null) => {
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            // "installed" while a worker already controls the page = an update is ready.
            if (worker.state === 'installed' && navigator.serviceWorker.controller) usePwaStore.setState({ waiting: worker });
          });
        };
        if (registration.waiting && navigator.serviceWorker.controller) usePwaStore.setState({ waiting: registration.waiting });
        registration.addEventListener('updatefound', () => watch(registration.installing));
        // Look for a new version every 30 minutes while the app stays open.
        window.setInterval(() => void registration.update().catch(() => undefined), 30 * 60_000);
      })
      .catch(() => undefined);
    // Reload only when the customer asked for the update. (The first install also changes the
    // controller, via clients.claim(), and must not reload the page.)
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!updateRequested || reloading) return;
      reloading = true;
      window.location.reload();
    });
  });
}

/** "Refresh" on the update toast: the waiting worker takes over and the page reloads (controllerchange). */
export function applyUpdate(): void {
  const waiting = usePwaStore.getState().waiting;
  if (!waiting) return;
  updateRequested = true;
  waiting.postMessage({ type: 'SKIP_WAITING' });
}

export const useUpdateAvailable = () => usePwaStore((s) => s.waiting !== null);

// ---------------------------------------------------------------- install prompt

/** Call once at startup: counts this visit and listens for Android's install prompt. */
export function initInstallPrompt(): void {
  try {
    if (!window.sessionStorage.getItem(VISIT_SESSION_KEY)) {
      window.sessionStorage.setItem(VISIT_SESSION_KEY, '1');
      window.localStorage.setItem(VISITS_KEY, String(Number(window.localStorage.getItem(VISITS_KEY) ?? 0) + 1));
    }
  } catch {
    // storage unavailable (private mode): no prompt
  }
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault(); // we show our own card instead of the mini-infobar
    usePwaStore.setState({ installEvent: event as BeforeInstallPromptEvent });
  });
  window.addEventListener('appinstalled', () => {
    usePwaStore.setState({ installEvent: null, installed: true });
    track('pwa_installed');
  });
  // Opening the installed app (or leaving it) switches display-mode: hide or show the install UI.
  window.matchMedia?.('(display-mode: standalone)').addEventListener?.('change', bump);
  if (isStandalone()) document.documentElement.dataset.displayMode = 'standalone';
}

/** Remember the first completed order (makes the install card eligible). */
export function markOrderCompleted(): void {
  if (storage.get(COMPLETED_KEY)) return;
  storage.set(COMPLETED_KEY, '1');
  bump();
}

/** "Not now" on the install card (or a cancelled browser dialog): hidden for DISMISS_DAYS. */
export function dismissInstall(now = Date.now(), source = 'card'): void {
  storage.set(DISMISSED_KEY, String(now));
  track('pwa_install_dismissed', { source });
  bump();
}

export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches === true || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export const isIos = (ua = navigator.userAgent) => /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);

export type InstallMode = 'native' | 'ios' | null;

/** Whether to show the card, and which kind. */
export function installMode(state: Pick<PwaState, 'installEvent'> & { installed?: boolean }, now = Date.now(), ua = navigator.userAgent): InstallMode {
  const available = availableInstall(state, ua);
  if (!available) return null;
  const dismissedAt = Number(storage.get(DISMISSED_KEY) ?? 0);
  if (dismissedAt && now - dismissedAt < DISMISS_DAYS * 24 * 60 * 60 * 1000) return null;
  const eligible = storage.get(COMPLETED_KEY) === '1' || Number(storage.get(VISITS_KEY) ?? 0) >= 2;
  return eligible ? available : null;
}

/**
 * Whether this browser can install the app right now, whatever the card's rules: the "Install app"
 * buttons (footer, account menu) use this. Null in the installed app.
 */
export function availableInstall(state: Pick<PwaState, 'installEvent'> & { installed?: boolean }, ua = navigator.userAgent): InstallMode {
  if (state.installed || isStandalone()) return null;
  if (state.installEvent) return 'native';
  return isIos(ua) ? 'ios' : null;
}

export function useInstallMode(): InstallMode {
  const installEvent = usePwaStore((s) => s.installEvent);
  const installed = usePwaStore((s) => s.installed);
  usePwaStore((s) => s.tick); // re-check after dismiss / completed order
  return installMode({ installEvent, installed });
}

/** Android and desktop Chrome/Edge: show the browser's install dialog. Resolves with the choice. */
export async function promptInstall(source = 'card'): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const event = usePwaStore.getState().installEvent;
  if (!event) return 'unavailable';
  track('pwa_install_prompted', { source });
  try {
    await event.prompt();
  } catch {
    return 'unavailable'; // a prompt event can be used once
  }
  const choice = await event.userChoice.catch(() => null);
  usePwaStore.setState({ installEvent: null });
  if (choice?.outcome === 'dismissed') {
    dismissInstall(Date.now(), source);
    return 'dismissed';
  }
  return 'accepted';
}
