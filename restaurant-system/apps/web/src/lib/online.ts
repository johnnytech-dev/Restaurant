/**
 * Connection state for the whole app. Goes offline immediately on the browser's "offline" event
 * (or when an API call can't reach the server) and back online on "online" or the next successful call.
 */
import { create } from 'zustand';

interface OnlineState {
  online: boolean;
}

export const useOnlineStore = create<OnlineState>(() => ({ online: typeof navigator === 'undefined' ? true : navigator.onLine !== false }));

export const setOnline = (online: boolean) => {
  if (useOnlineStore.getState().online !== online) useOnlineStore.setState({ online });
};

if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => setOnline(false));
  window.addEventListener('online', () => setOnline(true));
}

export const useOnline = () => useOnlineStore((s) => s.online);
export const isOnline = () => useOnlineStore.getState().online;

/** Shown next to Pay / Place order while offline. */
export const OFFLINE_PAY_REASON = "You're offline. Reconnect to pay and place your order.";
