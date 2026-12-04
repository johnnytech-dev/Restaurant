/**
 * End-to-end tests (Playwright). By default they run against a dedicated Vite dev server in mock mode
 * (in-browser API, mock payment gateway), so no database is needed. Customer and kitchen run as two
 * tabs in one browser context, sharing the mock data and live events.
 *
 * To run against the real API instead: start Postgres + `npm run dev` with VITE_USE_MOCK_API=false,
 * seed the database, then `E2E_BASE_URL=http://localhost:5173 npm run test:e2e`.
 */
import { defineConfig, devices } from '@playwright/test';

const PORT = 5180;
/** Production build (vite preview) for the service worker spec: dev servers don't run the worker. */
const PREVIEW_PORT = 5181;
/** Full stack: the real API on an in-memory database (apps/api/src/test/e2e/server.ts) + the site in real-API mode. */
const FULLSTACK_WEB_PORT = 5182;
const FULLSTACK_API_PORT = 4100;
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

/** Viewports for the responsive projects: phones, tablet, laptops, desktop. */
const RESPONSIVE: [number, number][] = [
  [375, 812],
  [390, 844],
  [768, 1024],
  [1024, 768],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
];

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  // One worker: every project shares one Vite dev server, which compiles lazy pages on first request.
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    viewport: { width: 1280, height: 800 },
  },
  projects: [
    // Installable app: service worker, offline app shell, manifest (production build, mock API).
    { name: 'pwa', testMatch: /pwa.spec/, use: { ...devices['Pixel 7'], baseURL: `http://localhost:${PREVIEW_PORT}` } },
    // Admin edits a price against the real API (in-memory database, never Neon).
    { name: 'fullstack', testMatch: /fullstack.spec/, use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${FULLSTACK_WEB_PORT}` } },
    // End-to-end happy path (customer on a phone-sized tab, kitchen on desktop).
    { name: 'chromium', testMatch: /happy-path/, use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    // Responsive + accessibility audit at each target width (axe runs at 390 and 1280).
    ...RESPONSIVE.map(([width, height]) => ({
      name: `w${width}`,
      // The public-site spec runs at one phone and one laptop width; the landing spec also at the tablet width.
      testMatch: width === 375 || width === 1280 ? /(quality|site|landing).spec/ : width === 768 ? /(quality|landing).spec/ : /quality/,
      use: { ...devices['Desktop Chrome'], viewport: { width, height }, isMobile: false, hasTouch: width < 1024 },
    })),
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        {
          command: 'npx tsx src/test/e2e/server.ts',
          cwd: '../api',
          url: `http://localhost:${FULLSTACK_API_PORT}/health`,
          reuseExistingServer: false,
          timeout: 120_000,
          env: { E2E_API_PORT: String(FULLSTACK_API_PORT), CORS_ORIGIN: `http://localhost:${FULLSTACK_WEB_PORT}` },
        },
        {
          command: `npx vite --port ${FULLSTACK_WEB_PORT} --strictPort`,
          url: `http://localhost:${FULLSTACK_WEB_PORT}`,
          reuseExistingServer: false,
          timeout: 120_000,
          env: { VITE_USE_MOCK_API: 'false', VITE_MOCK_ALWAYS_OPEN: 'false', API_PROXY_TARGET: `http://localhost:${FULLSTACK_API_PORT}` },
        },
        {
          command: `npx vite build --outDir dist-e2e --emptyOutDir && npx vite preview --outDir dist-e2e --port ${PREVIEW_PORT} --strictPort`,
          url: `http://localhost:${PREVIEW_PORT}`,
          reuseExistingServer: false,
          timeout: 180_000,
          env: { VITE_USE_MOCK_API: 'true', VITE_MOCK_ALWAYS_OPEN: 'true', VITE_MOCK_AUTO_ADVANCE: 'false' },
        },
        {
          command: `npx vite --port ${PORT} --strictPort`,
          url: baseURL,
          reuseExistingServer: false,
          timeout: 120_000,
          env: { VITE_USE_MOCK_API: 'true', VITE_MOCK_ALWAYS_OPEN: 'true', VITE_MOCK_AUTO_ADVANCE: 'false' },
        },
      ],
});
