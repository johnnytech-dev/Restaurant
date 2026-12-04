/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  /** "false" uses the real API for auth, menu and cart. Anything else (or unset) uses in-browser mocks. */
  readonly VITE_USE_MOCK_API?: string;
  /** "false" stops mock orders from moving through the kitchen by themselves. */
  readonly VITE_MOCK_AUTO_ADVANCE?: string;
  /** "true" lets the mock accept orders outside opening hours. */
  readonly VITE_MOCK_ALWAYS_OPEN?: string;
  /** @deprecated Older name for VITE_USE_MOCK_API, still honoured. */
  readonly VITE_MOCK_AUTH?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
