/**
 * Builds the service worker (src/pwa/sw.ts) into dist/sw.js on production builds, with the list of
 * files to precache (the app shell: index.html, JS, CSS, fonts, icons, manifest) and a version
 * derived from those files, so every deploy installs a new worker and shows "New version available".
 * Menu photos are not precached; the worker caches them as they're viewed.
 */
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import type { Plugin } from 'vite';

const PUBLIC_SHELL = ['/manifest.webmanifest', '/offline.html', '/offline.css', '/icon-maskable-512.png', '/apple-touch-icon.png', '/favicon.ico', '/favicon-32.png', '/icon-192.png', '/icon-512.png', '/logo-mark.svg', '/logo.svg'];
const SKIP = /\.(map|txt|xml)$|^sw\.js$/;

export function pwaPlugin(): Plugin {
  return {
    name: 'studio-cafe-pwa',
    apply: 'build',
    enforce: 'post',
    async generateBundle(_options, bundle) {
      const files = Object.keys(bundle)
        .filter((name) => !SKIP.test(name))
        .map((name) => `/${name}`)
        .sort();
      const precache = [...new Set([...files, ...PUBLIC_SHELL])];
      const hash = createHash('sha256');
      for (const name of files) {
        const item = bundle[name.slice(1)];
        hash.update(name).update(item.type === 'chunk' ? item.code : typeof item.source === 'string' ? item.source : Buffer.from(item.source));
      }
      const version = hash.digest('hex').slice(0, 12);

      const result = await build({
        entryPoints: [fileURLToPath(new URL('./src/pwa/sw.ts', import.meta.url))],
        bundle: true,
        write: false,
        minify: true,
        format: 'iife',
        target: 'es2019',
        define: { __SW_VERSION__: JSON.stringify(version), __PRECACHE__: JSON.stringify(precache) },
      });
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: result.outputFiles[0].text });
    },
  };
}
