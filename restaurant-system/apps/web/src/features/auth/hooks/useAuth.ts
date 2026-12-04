/**
 * Client-side session store. "Keep me signed in" saves the session in localStorage;
 * otherwise it lives in sessionStorage and ends when the browser tab closes.
 */
import type { AuthSession } from '@studio-cafe/shared';
import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'studio-cafe.session';
const listeners = new Set<() => void>();

function readStoredSession(): AuthSession | null {
  if (typeof window === 'undefined') return null;
  for (const storage of [window.localStorage, window.sessionStorage]) {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw) as AuthSession;
    } catch {
      // Ignore unreadable storage (private mode, corrupted value).
    }
  }
  return null;
}

let currentSession: AuthSession | null = readStoredSession();

export function getSession(): AuthSession | null {
  return currentSession;
}

export function setSession(session: AuthSession | null, options: { remember?: boolean } = {}): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.sessionStorage.removeItem(STORAGE_KEY);
    if (session) {
      (options.remember ? window.localStorage : window.sessionStorage).setItem(STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Storage can be unavailable; the in-memory session still works for this visit.
  }
  currentSession = session;
  listeners.forEach((listener) => listener());
}

/** Runs `listener` whenever someone signs in or out. Returns an unsubscribe function. */
export function onSessionChange(listener: () => void): () => void {
  return subscribe(listener);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAuth() {
  const session = useSyncExternalStore(subscribe, getSession, getSession);

  return {
    session,
    user: session?.user ?? null,
    isAuthenticated: session !== null,
    signIn: setSession,
    signOut: () => setSession(null),
  };
}
