/** Vitest setup: jsdom gaps and per-test cleanup. */
import { cleanup, configure } from '@testing-library/react';

// findBy* / waitFor: allow for a busy machine running every test file in parallel (default 1 s).
configure({ asyncUtilTimeout: 5000 });
import { afterEach } from 'vitest';

// Newer Node versions ship their own Web Storage global, which can leave jsdom's
// window.localStorage undefined. Fall back to a simple in-memory Storage.
function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, String(value)),
  };
}

for (const name of ['localStorage', 'sessionStorage'] as const) {
  let usable = false;
  try {
    usable = typeof window[name]?.getItem === 'function';
  } catch {
    usable = false;
  }
  if (!usable) {
    Object.defineProperty(window, name, { configurable: true, value: createMemoryStorage() });
  }
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

// jsdom has no matchMedia; Framer Motion reads it for reduced-motion support.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}
