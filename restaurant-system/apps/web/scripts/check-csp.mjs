#!/usr/bin/env node
/**
 * The site's Content-Security-Policy (vercel.json at the repo root) has no 'unsafe-inline'. The two inline bits in
 * index.html (the font stylesheet's onload="this.media='all'" and the first-paint brand bar's style="…")
 * are allowed by their SHA-256 hashes ('unsafe-hashes'). This checks the hashes in the root vercel.json match the
 * built dist/index.html, so a change to index.html can't silently break fonts or the first paint.
 *   node apps/web/scripts/check-csp.mjs          check (CI)
 *   node apps/web/scripts/check-csp.mjs --write  update vercel.json
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(web, 'dist', 'index.html'), 'utf8');
const configPath = join(web, '..', '..', 'vercel.json'); // repo-root vercel.json
const config = JSON.parse(readFileSync(configPath, 'utf8'));

const hash = (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const handlers = [...html.matchAll(/\son[a-z]+="([^"]*)"/g)].map((m) => hash(decode(m[1])));
const styles = [...html.matchAll(/\sstyle="([^"]*)"/g)].map((m) => hash(decode(m[1])));
if (/<script(?![^>]*\bsrc=)(?![^>]*type="application\/ld\+json")[^>]*>/.test(html)) {
  console.error('index.html has an inline <script>: move it to a file (CSP allows no inline scripts).');
  process.exit(1);
}

const header = config.headers.find((h) => h.source === '/(.*)').headers.find((h) => h.key === 'Content-Security-Policy');
const directives = Object.fromEntries(header.value.split(';').map((d) => d.trim()).filter(Boolean).map((d) => [d.split(/\s+/)[0], d.split(/\s+/).slice(1)]));
const withHashes = (list, hashes) => [...list.filter((t) => !t.startsWith("'sha256-")), ...new Set(hashes)];

if (process.argv.includes('--write')) {
  directives['script-src'] = withHashes(directives['script-src'], handlers);
  directives['style-src'] = withHashes(directives['style-src'], styles);
  header.value = Object.entries(directives).map(([k, v]) => [k, ...v].join(' ')).join('; ');
  writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
  console.log('vercel.json CSP hashes updated.');
} else {
  const missing = [...handlers.filter((h) => !directives['script-src'].includes(h)), ...styles.filter((h) => !directives['style-src'].includes(h))];
  if (missing.length) {
    console.error(`CSP is missing hashes for inline code in index.html: ${missing.join(' ')}\nRun: node apps/web/scripts/check-csp.mjs --write`);
    process.exit(1);
  }
  console.log(`CSP check passed (${handlers.length} handler, ${styles.length} style hash${styles.length === 1 ? '' : 'es'}).`);
}
