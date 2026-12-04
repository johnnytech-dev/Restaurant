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

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PwaState {
  waiting: ServiceWorker | null;
  installEvent: BeforeInstallPromptEvent | null;
  /** Bumped when install eligibility may have changed (visit counted, order completed, dismissed). */
  tick: number;
}

export const usePwaStore = create<PwaState>(() => ({ waiting: null, installEvent: null, tick: 0 }));
const bump = () => usePwaStore.setState((s) => ({ tick: s.tick + 1 }));

export const VISITS_KEY = 'studio-cafe.visits';
export const COMPLETED_KEY = 'studio-cafe.completedOrder';
export const DISMISSED_KEY = 'studio-cafe.installDismissedAt';
const VISIT_SESSION_KEY = 'studio-cafe.visitCounted';
export const DISMISS_DAYS = 30;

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
  window.addEventListener('appinstalled', () => usePwaStore.setState({ installEvent: null }));
}

/** Remember the first completed order (makes the install card eligible). */
export function markOrderCompleted(): void {
  if (window.localStorage.getItem(COMPLETED_KEY)) return;
  window.localStorage.setItem(COMPLETED_KEY, '1');
  bump();
}

export function dismissInstall(now = Date.now()): void {
  window.localStorage.setItem(DISMISSED_KEY, String(now));
  bump();
}

export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches === true || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export const isIos = (ua = navigator.userAgent) => /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);

export type InstallMode = 'native' | 'ios' | null;

/** Whether to show the card, and which kind. */
export function installMode(state: Pick<PwaState, 'installEvent'>, now = Date.now(), ua = navigator.userAgent): InstallMode {
  if (isStandalone()) return null;
  const dismissedAt = Number(window.localStorage.getItem(DISMISSED_KEY) ?? 0);
  if (dismissedAt && now - dismissedAt < DISMISS_DAYS * 24 * 60 * 60 * 1000) return null;
  const eligible = window.localStorage.getItem(COMPLETED_KEY) === '1' || Number(window.localStorage.getItem(VISITS_KEY) ?? 0) >= 2;
  if (!eligible) return null;
  if (state.installEvent) return 'native';
  return isIos(ua) ? 'ios' : null;
}

export function useInstallMode(): InstallMode {
  const installEvent = usePwaStore((s) => s.installEvent);
  usePwaStore((s) => s.tick); // re-check after dismiss / completed order
  return installMode({ installEvent });
}

/** Android: show the browser's install dialog. */
export async function promptInstall(): Promise<void> {
  const event = usePwaStore.getState().installEvent;
  if (!event) return;
  await event.prompt();
  const choice = await event.userChoice.catch(() => null);
  usePwaStore.setState({ installEvent: null });
  if (choice?.outcome === 'dismissed') dismissInstall();
}
