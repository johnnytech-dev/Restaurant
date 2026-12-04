/// <reference types="vitest/config" />
import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { pwaPlugin } from './pwa.plugin';
import { seoPlugin } from './seo.plugin';

const envDir = fileURLToPath(new URL('../../', import.meta.url));

/**
 * APP_ENV=production (staging and production deploys): the build refuses mock mode, and emits hidden source maps
 * (not referenced by the bundle) that CI uploads to Sentry and then deletes before publishing.
 */
function productionGuard(mode: string) {
  // On Vercel the site address defaults to the project's production domain (set VITE_SITE_URL for a custom one).
  if (!process.env.VITE_SITE_URL && process.env.VERCEL_PROJECT_PRODUCTION_URL) process.env.VITE_SITE_URL = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  const vars = { ...loadEnv(mode, envDir, 'VITE_'), ...process.env };
  if (process.env.APP_ENV !== 'production' || mode !== 'production') return;
  const problems: string[] = [];
  if (vars.VITE_USE_MOCK_API === 'true') problems.push('VITE_USE_MOCK_API=true (the site would use demo data, not the API)');
  if (vars.VITE_MOCK_AUTH === 'true') problems.push('VITE_MOCK_AUTH=true');
  // Unset = the API is on the same domain under /api (Vercel); when set it must be https.
  if (vars.VITE_API_URL && !vars.VITE_API_URL.startsWith('https://')) problems.push('VITE_API_URL must be the https address of the API (or unset when the API is on the same domain)');
  if (!vars.VITE_SITE_URL?.startsWith('https://')) problems.push('VITE_SITE_URL must be the https address of the site');
  if (problems.length) throw new Error(['Refusing a production build:', ...problems.map((p) => `  - ${p}`)].join('\n'));
}

export default defineConfig(({ mode }) => {
  productionGuard(mode);
  return {
  plugins: [react(), seoPlugin(loadEnv(mode, envDir, 'VITE_').VITE_SITE_URL), pwaPlugin()],
  // Read VITE_* variables from the repo-root .env shared with the API.
  envDir,
  build: { sourcemap: process.env.APP_ENV === 'production' ? ('hidden' as const) : false },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    // API_PROXY_TARGET lets the end-to-end tests point the dev server at their own API.
    proxy: {
      '/api': process.env.API_PROXY_TARGET ?? 'http://localhost:4000',
      '/socket.io': { target: process.env.API_PROXY_TARGET ?? 'http://localhost:4000', ws: true },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    // Tests always use the in-browser mocks, whatever the local .env says.
    env: { VITE_USE_MOCK_API: 'true', VITE_MOCK_ALWAYS_OPEN: 'true', VITE_MOCK_AUTO_ADVANCE: 'false' },
    exclude: ['e2e/**', 'node_modules/**'],
    // The first test in a file pays for lazy page imports; under a full parallel run that can pass 5s.
    testTimeout: 15_000,
  },
  };
});
